const {createHash,createHmac,timingSafeEqual}=require('node:crypto');
const {hasDeviceFingerprint}=require('./device-access');
const {collegeDate,INTERVAL_MS}=require('./survey-reminders');
const SITE='https://teamsyncv11.vercel.app';
const hash=s=>createHash('sha256').update(s).digest('hex');
const key=()=>JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT).private_key;
const tag=(d,k)=>createHmac('sha256',k).update('teamsync-push-v1:'+JSON.stringify([d.member,d.platform,d.fingerprint,d.token])).digest();
const store=db=>db.collection('teamSyncPushDevices');
const screen=type=>(type==='survey'||type==='close-day')?'surveys':type==='roadmap'?'roadmap':type==='message'||type==='digest'?'announce':'tasks';
const clean=(s,n)=>String(s||'').replace(/[\u0000-\u001f]+/g,' ').slice(0,n);
async function register(db,{member,platform,secret,token},remove=false,k=key()){
  const fingerprint=hash(secret),ref=store(db).doc(hash([member,platform,fingerprint].join(':')));
  if(remove){await ref.delete();return true;}
  if(typeof token!=='string'||!/^[a-zA-Z0-9_:\-.=]{30,4096}$/.test(token))return false;
  const payload={member,platform,fingerprint,token};
  await ref.set({member,payload,proof:tag(payload,k).toString('hex')});
  return true;
}
async function devices(db,auth,member,k=key()){
  const snap=await store(db).where('member','==',member).limit(30).get();
  const selected=await Promise.all(snap.docs.map(async doc=>{
    const {payload,proof}=doc.data();
    if(payload?.member!==member||typeof proof!=='string'||!/^[a-f0-9]{64}$/.test(proof)||!timingSafeEqual(tag(payload,k),Buffer.from(proof,'hex')))return null;
    if(!await hasDeviceFingerprint(auth,payload))return null;
    return {...payload,ref:doc.ref};
  }));
  return [...new Map(selected.filter(Boolean).map(x=>[x.token,x])).values()];
}
async function deliver(db,auth,messaging,member,a){
  const result={sent:0,failed:0,missing:0,duplicate:0};
  const list=await devices(db,auth,member);
  if(!list.length){result.missing++;return result;}
  await Promise.all(list.map(async target=>{
    const ref=db.collection('teamSyncPushReceipts').doc(hash([member,target.fingerprint,a.key].join(':')));
    const now=Date.now();
    if(!await db.runTransaction(async tx=>{
      const old=(await tx.get(ref)).data();
      if(old?.sent||now-(old?.attempt||0)<60000)return false;
      tx.set(ref,{attempt:now,deleteAfter:new Date(now+7*86400000)});
      return true;
    })){result.duplicate++;return;}
    const data={member,type:a.type,screen:screen(a.type),title:clean(a.title,100)||'TeamSync',body:clean(a.body,220)||'Open TeamSync to see the update.',alertKey:a.notificationKey||a.key};
    const link=SITE+'/?open='+data.screen;
    try{
      await messaging.send(target.platform==='android'?
        {token:target.token,data,android:{priority:a.type==='digest'?'normal':'high',ttl:a.ttl||INTERVAL_MS}}:
        {token:target.token,data,webpush:{headers:{TTL:String(Math.ceil((a.ttl||INTERVAL_MS)/1000))},notification:{title:data.title,body:data.body,tag:data.alertKey},fcmOptions:{link}}});
      await ref.set({sent:true},{merge:true});result.sent++;
    }catch(e){
      if(e.code==='messaging/registration-token-not-registered'){
        await db.runTransaction(async tx=>{const current=(await tx.get(target.ref)).data();if(current?.payload?.token===target.token)tx.delete(target.ref);});
      }else console.warn('notification send failed',e.code||e.name);
      result.failed++;
    }
  }));
  return result;
}
const ids=values=>[...new Set(values.map(String).filter(x=>/^\d{1,20}$/.test(x)))];
const doc=async(db,c,id)=>(await db.collection(c).doc(id).get()).data();
async function resolveEvent(db,sender,role,type,id,mode,now=Date.now()){
  if(typeof id!=='string'||!(/^\d{1,20}(?:\.\d{1,18})?$/.test(id)||(type==='survey'&&/^\d{4}-\d{2}-\d{2}$/.test(id))))return null;
  const col={message:'messages',task:'dailyTasks',roadmap:'roadmaps',survey:'dailySurveys'}[type];
  if(!['messages','dailyTasks','roadmaps','dailySurveys'].includes(col))return null;
  const row=await doc(db,col,id);
  if(!row)return null;
  const recent=t=>Number(t)>now-10*60000&&Number(t)<now+60000;
  let recipients=[],title,body,key;
  if(type==='message'&&String(row.uid)===sender&&recent(row.id)){
    const roster=await db.collection('members').get();
    recipients=roster.docs.map(d=>d.id);
    title='Team chat · '+row.uname;body=row.text;key='message-'+id;
  }else if(type==='roadmap'&&String(row.byId)===sender&&recent(row.id)){
    recipients=[row.forId];title='New roadmap';body=row.title;key='roadmap-'+id;
  }else if(type==='survey'&&!row.reminders&&role==='manager'&&String(row.createdBy)===sender&&row.state==='active'&&recent(row.createdAt)){
    recipients=(row.roster||[]).map(x=>x.id);title='Daily survey published';body=row.title;key='survey-published-'+id;
  }else if(type==='task'){
    const reviewer=['manager','captain'].includes(role)||String(row.tlId)===sender||String(row.helpRecipient)===sender;
    if(mode==='help'&&String(row.memberId)===sender&&row.helpRequest&&!row.helpReply&&recent(row.helpAt)){
      recipients=[row.helpRecipient];title='A member needs help';body=row.helpRequest;key='help-'+id+'-'+row.helpAt;
    }else if(mode==='reply'&&reviewer&&row.helpReply&&recent(row.helpReplyAt)){
      recipients=[row.memberId];title='Your team lead replied';body=row.helpReply;key='help-reply-'+id+'-'+row.helpReplyAt;
    }else if(mode==='assignment'&&reviewer&&recent(row.id)){
      recipients=[row.memberId];title='New task assignment';body=row.text;key='task-'+id;
    }
  }
  return key?{type,title,body,key,...(type==='survey'?{notificationKey:'survey-'+id}:{}),recipients:ids(recipients).filter(x=>x!==sender)}:null;
}
async function scheduled(db,auth,messaging,now=Date.now()){
  const {memberActivity,recentTeamChat}=require('./team-notifications');
  const all=await store(db).select('member').get(), members=ids(all.docs.map(d=>d.data().member));
  if(!members.length)return {sent:0,failed:0,members:0};
  const day=collegeDate(now),survey=await doc(db,'dailySurveys',day),chat=await recentTeamChat(db,now);
  const assigned=new Set(survey?.state==='active'?(survey.roster||[]).map(m=>String(m.id)):[]);
  let sent=0,failed=0;
  for(const member of members){
    try{
      const alerts=(await memberActivity(db,member,now,chat)).filter(a=>/^(due|digest)-/.test(a.key));
      if(!survey?.reminders&&assigned.has(member)&&!(await doc(db,'surveyCompletions',day+'_'+encodeURIComponent(member)))?.completed){
        alerts.push({type:'survey',title:'Daily survey reminder',body:survey.title,key:'survey-reminder-'+day+'-'+Math.floor(now/INTERVAL_MS),notificationKey:'survey-'+day});
      }
      for(const a of alerts){
        const result=await deliver(db,auth,messaging,member,{...a,type:a.type||(a.key.startsWith('digest-')?'digest':'task')});
        sent+=result.sent;failed+=result.failed;
      }
    }catch(e){console.warn('scheduled notification member failed',e.code||e.name);failed++;}
  }
  return {sent,failed,members:members.length};
}
module.exports={register,devices,deliver,resolveEvent,scheduled};

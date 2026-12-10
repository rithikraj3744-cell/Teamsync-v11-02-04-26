const test=require('node:test');
const assert=require('node:assert/strict');
const {issue,deviceAccess,releaseDevice}=require('../lib/device-access');
const {register,devices,deliver,resolveEvent,scheduled}=require('../lib/push-devices');
const {memberActivity,pendingSurvey}=require('../lib/team-notifications');
const {collegeDate}=require('../lib/survey-reminders');
process.env.FIREBASE_SERVICE_ACCOUNT=JSON.stringify({private_key:'fixture-not-a-real-key'});
const now=Date.now();
const roster=[{id:11,role:'member'},{id:12,role:'member'},{id:13,role:'captain'}];
function fixture(){
 const rows=new Map(roster.map(x=>['members/'+x.id,x]));
 const snap=id=>({id:id.split('/').at(-1),exists:rows.has(id),data:()=>rows.get(id),ref:ref(id)});
 const ref=id=>({id,async set(v){rows.set(id,{...rows.get(id),...v});},async get(){return snap(id);},async delete(){rows.delete(id);}});
 const db={collection:c=>{
  const query={doc:i=>ref(c+'/'+i),async get(){return {docs:[...rows.keys()].filter(k=>k.startsWith(c+'/')).map(snap)};},
    where:(field,op,value)=>({limit(){return this;},async get(){const {docs}=await query.get();return {docs:docs.filter(d=>op==='in'?value.includes(d.data()[field]):op==='>='?d.data()[field]>=value:d.data()[field]===value)};} }),select(){return query;}};
  return query;},async runTransaction(fn){return fn({get:r=>r.get(),set:(r,v)=>r.set(v),delete:r=>r.delete()});}};
 const en=new Map(),auth={async getUser(id){if(!en.has(id))throw {code:'auth/user-not-found'};return en.get(id);},async createUser(row){en.set(row.uid,row);return row;},async deleteUser(id){en.delete(id);}};
 const registerFake=async(member,platform,letter)=>{
  const input={member,platform,secret:letter.repeat(64),token:letter.repeat(80)};
  input.code=await issue(auth,member);
  assert.ok(await deviceAccess(auth,input,true));assert.ok(await register(db,input));
  return input;
 };
 return {db,auth,rows,registerFake};
}
test('ordinary chat reaches all other roster members; reply goes through same pipeline; no spoofed or stale event',async()=>{
 const {db,rows}=fixture();const id=String(now);
 rows.set('messages/'+id,{id:now,uid:11,uname:'Sender',text:'Ordinary message'});
 assert.deepEqual((await resolveEvent(db,'11','member','message',id,undefined,now)).recipients,['12','13']);
 assert.equal(await resolveEvent(db,'12','member','message',id,undefined,now),null);
 assert.equal(await resolveEvent(db,'11','member','message',id,undefined,now+620000),null);
 rows.set('roadmaps/'+id,{id:now,byId:13,forId:12,title:'Roadmap'});
 assert.deepEqual((await resolveEvent(db,'13','captain','roadmap',id,undefined,now)).recipients,['12']);
 rows.set('dailyTasks/'+id,{id:now,memberId:12,tlId:13,helpRecipient:'13',helpAt:now,helpRequest:'Help',text:'Assignment'});
 assert.deepEqual((await resolveEvent(db,'13','captain','task',id,'assignment',now)).recipients,['12']);
 assert.deepEqual((await resolveEvent(db,'12','member','task',id,'help',now)).recipients,['13']);
 rows.get('dailyTasks/'+id).helpReply='Reply';rows.get('dailyTasks/'+id).helpReplyAt=now;
 assert.deepEqual((await resolveEvent(db,'13','captain','task',id,'reply',now)).recipients,['12']);
 const day=collegeDate(now);
 rows.set('dailySurveys/'+day,{state:'active',title:'Daily survey',createdAt:now,createdBy:'13',roster:[{id:'12'}]});
 const surveyEvent=await resolveEvent(db,'13','captain','survey',day,undefined,now);
 assert.deepEqual(surveyEvent.recipients,['12']);
 assert.equal(surveyEvent.notificationKey,'survey-'+day);
 assert.equal((await pendingSurvey(db,'12',now)).date,day);
 rows.set('surveyCompletions/'+day+'_12',{completed:true});
 assert.equal(await pendingSurvey(db,'12',now),null);
 assert.ok((await memberActivity(db,'12',now,[rows.get('messages/'+id)])).some(x=>x.screen==='roadmap'));
});
test('member can receive on two browsers and Android; retries and released devices cannot redeliver',async()=>{
 const {db,auth,registerFake}=fixture();await registerFake('12','android','a');await registerFake('12','web','b');await registerFake('12','web','c');
 assert.equal((await devices(db,auth,'12')).length,3);
 const payloads=[], messaging={async send(p){payloads.push(p);}};
 const alert={type:'message',title:'Team chat',body:'Test message',key:'message-100'};
 assert.equal((await deliver(db,auth,messaging,'12',alert)).sent,3);
 assert.equal(payloads.filter(x=>x.android?.priority==='high'&&x.data.screen==='announce'&&x.data.member==='12').length,1);
 assert.equal(payloads.filter(x=>x.webpush?.fcmOptions.link.endsWith('?open=announce')).length,2);
 assert.equal((await deliver(db,auth,messaging,'12',alert)).duplicate,3);
 await releaseDevice(auth,'12','android');
 assert.equal((await deliver(db,auth,messaging,'12',{...alert,key:'message-101'})).sent,2);
});
test('scheduled reminder skips completed surveys and unassigned members',async()=>{
 const {db,auth,rows,registerFake}=fixture();
 await registerFake('12','android','a');await registerFake('13','android','b');
 const day=collegeDate(now);
 rows.set('dailySurveys/'+day,{state:'active',title:'Survey',roster:[{id:'12'}]});
 const payloads=[],messaging={async send(p){payloads.push(p);}};
 assert.equal((await scheduled(db,auth,messaging,now)).sent,1);
 assert.equal(payloads[0].data.member,'12');
 assert.equal(payloads[0].data.screen,'surveys');
 rows.set('surveyCompletions/'+day+'_12',{completed:true});
 assert.equal((await scheduled(db,auth,messaging,now+1800000)).sent,0);
});

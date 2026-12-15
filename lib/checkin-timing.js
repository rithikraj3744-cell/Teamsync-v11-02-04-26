const {collegeDate}=require('./survey-reminders');
const {closeDayWindow,key:closeKey,completionKey}=require('./close-day');
const KINDS=['survey','close-day'];
const MIN=60000;
const PS_URL='https://play.google.com/store/apps/details?id=com.ps_student';
const records=db=>db.collection('dailySurveys');
const plans=db=>db.collection('teamSyncSurveySchedules');
const recordKey=(date,kind)=>kind==='close-day'?closeKey(date):date;
const planKey=(date,kind)=>date+'_'+kind;
const active=(doc)=>doc?.state==='active';
const fail=(status,error)=>({status,error});
function clockOn(date,value){
  if(typeof value!=='string'||!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value))return NaN;
  return Date.parse(date+'T'+value+':00+05:30');
}
function rosterFrom(snap){
  return snap.docs.map(d=>{const m=d.data();return {id:d.id,name:m.name||'',roll:m.roll||'',dept:m.dept||''};});
}
function validateTiming(date,kind,body,previous,now){
  const isClose=kind==='close-day';
  const wasActive=active(previous);
  const originalPublish=previous?.publishAt||previous?.createdAt;
  const publishAt=wasActive&&Number.isFinite(originalPublish)?originalPublish:
    body.publishTime ? clockOn(date,body.publishTime) : (date===collegeDate(now)?now:NaN);
  const deadline=clockOn(date,body.deadlineTime);
  const start=body.reminderStart?clockOn(date,body.reminderStart):publishAt;
  const end=body.reminderEnd?clockOn(date,body.reminderEnd):deadline;
  const interval=Number(body.reminderInterval);
  if(![publishAt,deadline,start,end].every(Number.isFinite))return fail(400,'Enter valid IST times. For another date, set a publish time.');
  if(!(publishAt<deadline&&publishAt-MIN<start&&start<end&&end<=deadline))return fail(400,'Publish before the deadline. Reminders must start after publication and stop by the deadline.');
  if(!Number.isInteger(interval)||interval<5||interval>180||interval%5!==0)return fail(400,'Choose a reminder interval from 5 to 180 minutes in steps of 5.');
  const title=isClose?'PCDP Close Day':String(body.title||previous?.title||'').trim();
  if(!title||title.length>120)return fail(400,'Enter a survey title (up to 120 characters).');
  return {title,url:PS_URL,publishAt,deadline,reminders:{start,end,interval},kind,date};
}
const preferenceRef=(db,kind)=>plans(db).doc('defaults-'+kind);
function defaultTiming(kind){
  return {title:kind==='close-day'?'PCDP Close Day':'Daily Survey',deadlineTime:kind==='close-day'?'17:30':'22:00',reminderStop:'',interval:kind==='close-day'?10:30};
}
function checkedPreferences(kind,body){
  const def=defaultTiming(kind);
  const title=kind==='close-day'?def.title:String(body.title??def.title).trim();
  const deadlineTime=String(body.deadlineTime??def.deadlineTime);
  const reminderStop=String(body.reminderStop??'');
  const interval=Number(body.interval);
  const day='2000-01-01', deadline=clockOn(day,deadlineTime), stop=reminderStop?clockOn(day,reminderStop):deadline;
  if(!title||title.length>120)return fail(400,'Use a title of 1–120 characters.');
  if(!Number.isFinite(deadline)||!Number.isFinite(stop)||stop>deadline)return fail(400,'Choose valid IST times. Reminders must stop by the deadline.');
  if(!Number.isInteger(interval)||interval<5||interval>180||interval%5!==0)return fail(400,'Reminder interval must be 5–180 minutes, in steps of 5.');
  return {title,deadlineTime,reminderStop,interval};
}
function manualFields(kind,date,prefs,started){
  const deadline=clockOn(date,prefs.deadlineTime);
  return {kind,date,title:prefs.title,url:PS_URL,deadline,reminders:{start:started,end:clockOn(date,prefs.reminderStop||prefs.deadlineTime),interval:prefs.interval}};
}
async function saveDefaults(db,actor,kind,date,body,now){
  if(!KINDS.includes(kind))return fail(400,'Invalid check-in type.');
  const prefs=checkedPreferences(kind,body);
  if(prefs.status)return prefs;
  const rr=records(db).doc(recordKey(date,kind));
  return db.runTransaction(async tx=>{
    const old=date===collegeDate(now)?(await tx.get(rr)).data():null;
    tx.set(preferenceRef(db,kind),{...prefs,updatedAt:now,updatedBy:actor});
    if(active(old)){
      const originalStart=old.publishAt||old.createdAt||old.reminders?.start||now;
      tx.set(rr,{...manualFields(kind,date,prefs,originalStart),publishAt:old.publishAt||old.createdAt||originalStart,updatedAt:now,updatedBy:actor},{merge:true});
    }
    return {saved:true,preferences:prefs};
  });
}
async function publishNow(db,actor,kind,date,now){
  if(!KINDS.includes(kind))return fail(400,'Invalid check-in type.');
  if(date>collegeDate(now))return fail(400,'Choose today or a past date. Publish starts reminders immediately.');
  const rr=records(db).doc(recordKey(date,kind)), draft=plans(db).doc(planKey(date,kind));
  const roster=rosterFrom(await db.collection('members').get());
  return db.runTransaction(async tx=>{
    const old=(await tx.get(rr)).data(), priorPlan=(await tx.get(draft)).data();
    const saved=(await tx.get(preferenceRef(db,kind))).data();
    if(active(old))return fail(409,'Already published for this date.');
    const prefs={...defaultTiming(kind),...saved};
    const item={...manualFields(kind,date,prefs,now),state:'active',publishAt:now,createdAt:now,createdBy:actor,roster};
    tx.set(rr,item);
    if(priorPlan?.state==='scheduled')tx.set(draft,{state:'published',publishedAt:now},{merge:true});
    return {saved:true,state:'active',notificationsOpen:!!reminderSlot(item,date,kind,now)};
  });
}

async function managerTiming(db,actor,date,body,now){
  if(body.action==='survey-save-defaults')return saveDefaults(db,actor,body.kind,date,body,now);
  if(body.action==='survey-publish-now')return publishNow(db,actor,body.kind,date,now);
  if(body.action==='survey-timing'){
    const items=await Promise.all(KINDS.map(k=>plans(db).doc(planKey(date,k)).get()));
    const prefs=await Promise.all(KINDS.map(k=>preferenceRef(db,k).get()));
    return {scheduled:Object.fromEntries(KINDS.map((k,i)=>[k,items[i].data()?.state==='scheduled'?items[i].data():null])),
      preferences:Object.fromEntries(KINDS.map((k,i)=>[k,{...defaultTiming(k),...prefs[i].data()}]))};
  }
  const kind=body.kind;
  if(!KINDS.includes(kind))return fail(400,'Invalid check-in type.');
  const rr=records(db).doc(recordKey(date,kind)), pr=plans(db).doc(planKey(date,kind));
  const roster=rosterFrom(await db.collection('members').get());
  return db.runTransaction(async tx=>{
    const previous=(await tx.get(rr)).data();
    const priorPlan=(await tx.get(pr)).data();
    const t=validateTiming(date,kind,body,previous,now);
    if(t.status)return t;
    if(active(previous)){
      tx.set(rr,{...t,updatedAt:now,updatedBy:actor},{merge:true});
      if(priorPlan?.state==='scheduled')tx.set(pr,{state:'cancelled',updatedAt:now},{merge:true});
      return {saved:true,state:'active'};
    }
    if(t.publishAt>now){
      tx.set(pr,{...t,state:'scheduled',createdBy:actor,updatedAt:now});
      return {saved:true,state:'scheduled'};
    }
    tx.set(rr,{...t,state:'active',createdAt:now,createdBy:actor,roster});
    if(priorPlan?.state==='scheduled')tx.set(pr,{state:'published',publishedAt:now},{merge:true});
    return {saved:true,state:'active'};
  });
}
async function promoteScheduled(db,date,kind,now){
  const ref=plans(db).doc(planKey(date,kind));
  const wanted=(await ref.get()).data();
  if(wanted?.state!=='scheduled'||wanted.publishAt>now)return false;
  const rr=records(db).doc(recordKey(date,kind));
  const roster=rosterFrom(await db.collection('members').get());
  return db.runTransaction(async tx=>{
    const current=(await tx.get(ref)).data();
    const already=(await tx.get(rr)).data();
    if(current?.state!=='scheduled'||current.publishAt>now)return false;
    if(active(already)){tx.set(ref,{state:'cancelled',updatedAt:now},{merge:true});return false;}
    if(current.deadline<=now){tx.set(ref,{state:'expired',updatedAt:now},{merge:true});return false;}
    const {state,updatedAt,...schedule}=current;
    tx.set(rr,{...schedule,state:'active',createdAt:now,roster});
    tx.set(ref,{state:'published',publishedAt:now},{merge:true});
    return true;
  });
}
function reminderSlot(row,date,kind,now){
  if(!active(row))return null;
  let schedule=row.reminders;
  if(!schedule&&kind==='close-day'){const {start,end}=closeDayWindow(date);schedule={start,end,interval:10};}
  if(!schedule||!Number.isInteger(schedule.interval)||schedule.interval<5||!Number.isFinite(schedule.start)||!Number.isFinite(schedule.end))return null;
  const until=Math.min(schedule.end,row.deadline||schedule.end);
  const span=schedule.interval*MIN;
  if(now<Math.max(schedule.start,row.publishAt||0)||now>=until)return null;
  const index=Math.floor((now-schedule.start)/span), slotStart=schedule.start+index*span;
  return {key:kind+'-timing-'+date+'-'+Math.floor(slotStart/(5*MIN)),ttl:Math.min(until,slotStart+span)-now};
}
async function deliverCheckin(db,auth,messaging,date,kind,now=Date.now(),send=require('./push-devices').deliver){
  const summary={sent:0,failed:0,missing:0,duplicate:0,eligible:0};
  const row=(await records(db).doc(recordKey(date,kind)).get()).data();
  const slot=reminderSlot(row,date,kind,now);
  if(!slot)return summary;
  const close=kind==='close-day';
  const members=[...new Set((row.roster||[]).map(m=>String(m.id)).filter(id=>/^\d{1,20}$/.test(id)))];
  const deadline=new Date(row.deadline||closeDayWindow(date).end).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'});
  for(let i=0;i<members.length;i+=8)await Promise.all(members.slice(i,i+8).map(async id=>{
    try{
      const c=(await db.collection('surveyCompletions').doc(close?completionKey(date,id):date+'_'+id).get()).data();
      if(close?c?.closeDayCompleted:c?.completed)return;
      summary.eligible++;
      const r=await send(db,auth,messaging,id,{...slot,type:kind,title:close?'PCDP Close Day reminder':'Daily Survey reminder',
        body:(close?'Complete Close Day in PCDP, then confirm in TeamSync.':row.title+'. Submit in PCDP, then confirm in TeamSync.')+' Due '+deadline+' IST.'});
      for(const k of ['sent','failed','missing','duplicate'])summary[k]+=r[k]||0;
    }catch(e){console.warn('Check-in notification delivery failed',e.code||e.name);summary.failed++;}
  }));
  return summary;
}
async function sendTimingReminders(db,auth,messaging,now=Date.now(),send=require('./push-devices').deliver){
  const date=collegeDate(now), summary={published:0,sent:0,failed:0,missing:0,duplicate:0,eligible:0};
  for(const kind of KINDS){
    if(await promoteScheduled(db,date,kind,now))summary.published++;
    const result=await deliverCheckin(db,auth,messaging,date,kind,now,send);
    for(const k of ['sent','failed','missing','duplicate','eligible'])summary[k]+=result[k];
  }
  return summary;
}
module.exports={managerTiming,validateTiming,promoteScheduled,reminderSlot,sendTimingReminders,deliverCheckin};

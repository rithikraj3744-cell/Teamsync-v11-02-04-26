const {key:closeDayKey,completionKey,closeDayWindow}=require('./close-day');
const LEADERS = new Set(['manager','captain','vice','team_leader']);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clock = value => new Date(value).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'});
const cell = value => '"' + String(value??'').replace(/^(?:\s*[=+@\-]|[\t\r\n])/,"'$&").replace(/"/g,'""') + '"';
const fail = (status,error) => ({status,error});
function surveyCSV(date,survey,records,now,closeDay){
  const map=new Map(), closeDays=new Map();
  for(const r of records)(r.recordType==='close-day'?closeDays:map).set(String(r.memberId),r);
  const rows=[['Date','Name','Roll number','Department','Survey status','Survey reported at (IST)','PCDP Close Day','PCDP Close Day reported at (IST)','Source']];
  const surveyIds=new Set((survey?.roster||[]).map(m=>String(m.id)));
  const closeIds=new Set((closeDay?.roster||[]).map(m=>String(m.id)));
  const roster=new Map([...(survey?.roster||[]),...(closeDay?.roster||[])].map(m=>[String(m.id),m]));
  for(const [id,m] of roster){
    const r=map.get(String(m.id)), closeDay=closeDays.get(String(m.id));
    rows.push([date,m.name,m.roll,m.dept,surveyIds.has(id)?(r?.completed?(r.completedAt>survey.deadline?'Completed late':'Completed'):(now>survey.deadline?'Overdue':'Pending')):'Not assigned',r?.completed&&r.completedAt?clock(r.completedAt):'',closeIds.has(id)?(closeDay?.closeDayCompleted?'Completed':'Pending'):'Not assigned',closeIds.has(id)&&closeDay?.closeDayCompleted&&closeDay.closeDayCompletedAt?clock(closeDay.closeDayCompletedAt):'','Self-reported']);
  }
  return '\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n';
}
async function surveyAction(db, actor, body, now=Date.now()){
  const {action,date}=body;
  const parsed=typeof date==='string'&&DATE.test(date)?new Date(date+'T00:00:00Z'):null;
  if(!parsed||!Number.isFinite(+parsed)||parsed.toISOString().slice(0,10)!==date)return fail(400,'Invalid survey date.');
  const profile=await db.collection('members').doc(actor).get();
  if(!profile.exists)return fail(403,'Member not found.');
  const role=profile.data().role;
  const ref=db.collection('dailySurveys').doc(date);
  const closeRef=db.collection('dailySurveys').doc(closeDayKey(date));
  const completions=db.collection('surveyCompletions');
  if(['survey-timing','survey-save-timing','survey-save-defaults','survey-publish-now'].includes(action)){
    if(role!=='manager')return fail(403,'Team Manager permission required.');
    return require('./checkin-timing').managerTiming(db,actor,date,body,now);
  }
  if(action==='survey-export'){
    if(!LEADERS.has(role))return fail(403,'Team leadership permission required to export CSV.');
    const [surveyDoc,closeDoc]=await Promise.all([ref.get(),closeRef.get()]);
    const survey=surveyDoc.data()?.state==='active'?surveyDoc.data():null;
    const closeDay=closeDoc.data()?.state==='active'?closeDoc.data():null;
    if(!survey&&!closeDay)return fail(404,'No published survey or Close Day for this date.');
    const reports=await completions.where('date','==',date).get();
    return {csv:surveyCSV(date,survey,reports.docs.map(d=>d.data()),now,closeDay)};
  }
  if(['survey-publish','survey-none','survey-publish-close-day'].includes(action)){
    if(role!=='manager')return fail(403,'Team Manager permission required.');
    if(action==='survey-none'){
      const draft=db.collection('teamSyncSurveySchedules').doc(date+'_survey');
      await db.runTransaction(async tx=>{
        tx.set(ref,{date,state:'none',updatedAt:now,updatedBy:actor},{merge:true});
        tx.set(draft,{state:'cancelled',updatedAt:now},{merge:true});
      });return {saved:true};
    }
    const isCloseDay=action==='survey-publish-close-day';
    const title=isCloseDay?'PCDP Close Day':(typeof body.title==='string'?body.title.trim():'');
    let url;try{url=new URL(isCloseDay?'https://play.google.com/store/apps/details?id=com.ps_student':body.url);}catch{}
    const deadline=isCloseDay?closeDayWindow(date).end:body.deadline;
    if(!title||title.length>120||url?.protocol!=='https:'||url.href.length>2048||!Number.isSafeInteger(deadline)||
      deadline<Date.parse(date+'T00:00:00+05:30')||deadline>=Date.parse(date+'T00:00:00+05:30')+86400000)return fail(400,'Enter a title, HTTPS link and valid deadline.');
    const roster=(await db.collection('members').get()).docs.map(d=>{
      const m=d.data();return {id:d.id,name:m.name||'',roll:m.roll||'',dept:m.dept||''};
    });
    const target=isCloseDay?closeRef:ref;
    return db.runTransaction(async tx=>{
      const prev=await tx.get(target);
      if(prev.exists&&prev.data().state!=='none')return fail(409,isCloseDay?'Close Day is already published for this date.':'A survey already exists for this date.');
      tx.set(target,{state:'active',date,title,url:url.href,deadline,createdAt:now,createdBy:actor,roster});
      return {saved:true};
    });
  }
  if(action!=='survey-complete'&&action!=='survey-close-day')return fail(400,'Unknown survey action.');
  if(typeof body.completed!=='boolean')return fail(400,'Select a completion status.');
  return db.runTransaction(async tx=>{
    const isCloseDay=action==='survey-close-day';
    const survey=(await tx.get(isCloseDay?closeRef:ref)).data();
    if(survey?.state!=='active'||!survey.roster?.some(m=>String(m.id)===actor))return fail(403,'This check-in is not available for your profile.');
    const report=completions.doc(isCloseDay?completionKey(date,actor):date+'_'+encodeURIComponent(actor));
    const snapshot=await tx.get(report), previous=snapshot.data();
    const key=action==='survey-close-day'?'closeDayCompleted':'completed';
    const time=key+'At';
    if(previous?.[key]!==body.completed)tx.set(report,{
      date,memberId:actor,...(isCloseDay?{recordType:'close-day'}:{}),[key]:body.completed,[time]:body.completed?now:null,updatedAt:now,source:'self-reported'
    },{merge:true});
    return {saved:true};
  });
}
module.exports={surveyAction,surveyCSV};


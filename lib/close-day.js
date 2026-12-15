const {collegeDate}=require('./survey-reminders');
const INTERVAL=10*60*1000;
const key=(date)=>date+'_close_day';
const completionKey=(date,member)=>date+'_'+encodeURIComponent(member)+'_close_day';
function closeDayWindow(date){
  return {start:Date.parse(date+'T16:30:00+05:30'),end:Date.parse(date+'T17:30:00+05:30')};
}
function currentCloseDaySlot(now){
  const date=collegeDate(now),{start,end}=closeDayWindow(date);
  if(now<start||now>=end)return null;
  return {date,index:Math.floor((now-start)/INTERVAL),end};
}
async function sendCloseDayReminders(db,auth,messaging,now=Date.now(),send=require('./push-devices').deliver){
  const slot=currentCloseDaySlot(now);
  const result={sent:0,failed:0,missing:0,duplicate:0,eligible:0,slot:slot?.index??null};
  if(!slot)return result;
  const ref=db.collection('dailySurveys').doc(key(slot.date)),close=(await ref.get()).data();
  if(close?.state!=='active')return result;
  const members=[...new Set((close.roster||[]).map(m=>String(m.id)).filter(id=>/^\d{1,20}$/.test(id)))];
  for(let i=0;i<members.length;i+=8){
    await Promise.all(members.slice(i,i+8).map(async member=>{
      try{
        const completion=(await db.collection('surveyCompletions').doc(completionKey(slot.date,member)).get()).data();
        if(completion?.closeDayCompleted)return;
        result.eligible++;
        const stats=await send(db,auth,messaging,member,{
          type:'close-day',title:'PCDP Close Day reminder',body:'Complete Close Day in the PCDP app and confirm it in TeamSync by 5:30 PM IST.',
          key:'close-day-'+slot.date+'-'+slot.index,ttl:Math.min(INTERVAL,slot.end-now)
        });
        for(const k of ['sent','failed','missing','duplicate'])result[k]+=stats[k]||0;
      }catch(e){console.warn('Close Day reminder delivery failed',e.code||e.name);result.failed++;}
    }));
  }
  return result;
}
module.exports={key,completionKey,closeDayWindow,currentCloseDaySlot,sendCloseDayReminders};

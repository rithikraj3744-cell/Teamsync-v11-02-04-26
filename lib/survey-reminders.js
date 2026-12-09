// Runs server-side only. The ledger prevents overlapping jobs from sending twice.
const INTERVAL_MS = 30 * 60 * 1000;
function collegeDate(now){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));}
async function runSurveyReminders({db,messaging,now=Date.now(),portalURL}){
  const date=collegeDate(now),surveyRef=db.collection('dailySurveys').doc(date);
  const snapshot=await surveyRef.get();
  if(!snapshot.exists||snapshot.data().state!=='active')return {sent:0,skipped:'no active survey'};
  let sent=0,failed=0,missingTokens=0;
  for(const member of snapshot.data().roster||[]){
    const memberId=String(member.id),tokenDoc=await db.collection('fcmTokens').doc(memberId).get();
    if(!tokenDoc.exists||!tokenDoc.data().token){missingTokens++;continue;}
    const receiptRef=db.collection('surveyCompletions').doc(date+'_'+encodeURIComponent(memberId));
    const ledgerRef=db.collection('surveyReminderLedger').doc(date+'_'+encodeURIComponent(memberId));
    const claim=await db.runTransaction(async tx=>{
      const [survey,receipt,ledger]=await Promise.all([tx.get(surveyRef),tx.get(receiptRef),tx.get(ledgerRef)]);
      if(!survey.exists||survey.data().state!=='active')return null;
      if(!(survey.data().roster||[]).some(m=>String(m.id)===memberId))return null;
      if(receipt.exists&&receipt.data().completed)return null;
      if(ledger.exists&&now-ledger.data().lastAttemptAt<INTERVAL_MS)return null;
      tx.set(ledgerRef,{date,memberId,lastAttemptAt:now,status:'sending'});
      return survey.data();
    });
    if(!claim)continue;
    try{
      await messaging.send({token:tokenDoc.data().token,notification:{title:'Daily survey reminder',body:`${claim.title}: please complete the college survey and mark yourself complete in TeamSync.`},data:{type:'survey',date},webpush:{fcmOptions:{link:portalURL},headers:{TTL:'1800'},notification:{tag:'survey-'+date}},android:{ttl:INTERVAL_MS,notification:{tag:'survey-'+date}}});
      await ledgerRef.set({status:'sent',sentAt:now},{merge:true});sent++;
    }catch(error){
      await ledgerRef.set({status:'failed',errorCode:error.code||'unknown'},{merge:true});failed++;
      // A failed delivery is retried at the next interval, never in a tight loop.
    }
  }
  return {sent,failed,missingTokens};
}
module.exports={runSurveyReminders,collegeDate,INTERVAL_MS};

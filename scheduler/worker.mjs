const url='https://teamsyncv11.vercel.app/api/survey-reminders?mode=close-day';
export async function runCheckins(secret,fetcher=fetch){
  if(typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret))throw new Error('Scheduler secret not configured');
  const r=await fetcher(url,{headers:{Authorization:'Bearer '+secret},redirect:'manual',signal:AbortSignal.timeout(45000)});
  if(r.status>=300&&r.status<400)throw new Error('TeamSync check-in redirect refused: HTTP '+r.status);
  if(!r.ok)throw new Error('TeamSync check-in HTTP '+r.status);
  const result=await r.json();
  const summary=Object.fromEntries(['published','sent','failed','missing','duplicate','eligible'].map(k=>{
    if(!Number.isInteger(result[k])||result[k]<0)throw new Error('Unexpected check-in response');
    return [k,result[k]];
  }));
  console.info('TeamSync scheduled check-ins',summary);
  if(summary.failed)throw new Error('TeamSync reported '+summary.failed+' failed delivery attempts');
  return summary;
}
export default {scheduled(_controller,env,ctx){ctx.waitUntil(runCheckins(env.TEAMSYNC_CHECKIN_SCHEDULER_SECRET));}};

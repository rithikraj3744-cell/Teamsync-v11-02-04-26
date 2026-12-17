const {timingSafeEqual}=require('node:crypto');
const {scheduled}=require('../lib/push-devices');
const {sendTimingReminders}=require('../lib/checkin-timing');
const {trustedSchedule}=require('../lib/schedule-identity');
function matchesSchedulerSecret(received,secret){
  if(typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret))return false;
  const expected=Buffer.from('Bearer '+secret);
  return received.length===expected.length&&timingSafeEqual(received,expected);
}
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
  const closeDay=req.query?.mode==='close-day';
  const identity=closeDay?await trustedSchedule(req.headers.authorization):null;
  if(identity==='workflow_dispatch'||identity==='push')return res.status(200).json({verified:true,sent:0});
  const expected=process.env.CRON_SECRET&&Buffer.from('Bearer '+process.env.CRON_SECRET);
  const received=Buffer.from(req.headers.authorization||'');
  const external=closeDay&&matchesSchedulerSecret(received,process.env.TEAMSYNC_CHECKIN_SCHEDULER_SECRET);
  if(closeDay ? identity!=='schedule'&&!external : (!expected||received.length!==expected.length||!timingSafeEqual(received,expected)))return res.status(401).json({error:'Unauthorized'});
  if(external&&req.query?.probe==='1')return res.status(200).json({verified:true,sent:0});
  try{
    const admin=require('../lib/firebase-services');

    const result=await (closeDay?sendTimingReminders:scheduled)(admin.firestore(),admin.auth(),admin.messaging());
    console.info('scheduled team notifications',JSON.stringify(result));
    return res.status(200).json(result);
  }catch(error){console.error('Team reminder job failed',error.code||error.name);return res.status(500).json({error:'Team reminder job failed'});}
};

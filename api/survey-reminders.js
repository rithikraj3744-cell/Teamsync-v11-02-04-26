const {timingSafeEqual}=require('node:crypto');
const {scheduled}=require('../lib/push-devices');
const {sendCloseDayReminders}=require('../lib/close-day');
const {trustedSchedule}=require('../lib/schedule-identity');
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
  const closeDay=req.query?.mode==='close-day';
  const identity=closeDay?await trustedSchedule(req.headers.authorization):null;
  if(identity==='workflow_dispatch'||identity==='push')return res.status(200).json({verified:true,sent:0});
  const expected=process.env.CRON_SECRET&&Buffer.from('Bearer '+process.env.CRON_SECRET);
  const received=Buffer.from(req.headers.authorization||'');
  if(closeDay ? identity!=='schedule' : (!expected||received.length!==expected.length||!timingSafeEqual(received,expected)))return res.status(401).json({error:'Unauthorized'});
  try{
    const admin=require('firebase-admin');
    if(!admin.apps.length)admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))});
    const result=await (closeDay?sendCloseDayReminders:scheduled)(admin.firestore(),admin.auth(),admin.messaging());
    console.info('scheduled team notifications',JSON.stringify(result));
    return res.status(200).json(result);
  }catch(error){console.error('Team reminder job failed',error.code||error.name);return res.status(500).json({error:'Team reminder job failed'});}
};

const {timingSafeEqual}=require('node:crypto');
const {runSurveyReminders}=require('../lib/survey-reminders');
module.exports=async (req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
  const expected=process.env.CRON_SECRET&&Buffer.from('Bearer '+process.env.CRON_SECRET);
  const received=Buffer.from(req.headers.authorization||'');
  if(!expected||received.length!==expected.length||!timingSafeEqual(received,expected))return res.status(401).json({error:'Unauthorized'});
  try{
    const admin=require('firebase-admin');
    if(!admin.apps.length)admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))});
    const portalURL=process.env.PORTAL_URL;
    if(!portalURL||new URL(portalURL).protocol!=='https:')throw new Error('PORTAL_URL must be an HTTPS URL');
    const result=await runSurveyReminders({db:admin.firestore(),messaging:admin.messaging(),portalURL});
    const {sendScheduledActivity}=require('../lib/team-notifications');
    const activitySent=await sendScheduledActivity(admin.firestore(),admin.messaging(),portalURL);
    return res.status(200).json({...result,activitySent});
  }catch(error){console.error('Survey reminders failed',error);return res.status(500).json({error:'Survey reminder job failed'});}
};

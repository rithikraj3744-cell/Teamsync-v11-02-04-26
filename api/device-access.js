const admin=require('../lib/firebase-services');
const {issue,deviceAccess,enrollmentStatus,releaseDevice}=require('../lib/device-access');
module.exports=async(req,res)=>{
  const origin=req.headers.origin;
  if(origin==='https://localhost') res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Vary','Origin');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
  res.setHeader('Cache-Control','no-store');
  if(req.method==='OPTIONS')return res.status(204).end();
  if(req.method!=='POST')return res.status(405).end();
  try {

    const {action,member,platform,secret,code,target,targetPlatform}=req.body||{};
    if(!['enroll','resume','data-session','issue','reset','activity','register-notifications','unregister-notifications','enrollment-status','release-device','survey-publish','survey-none','survey-complete','survey-close-day','survey-publish-close-day','survey-export','survey-timing','survey-save-timing','survey-save-defaults','survey-publish-now'].includes(action)||typeof member!=='string'||typeof secret!=='string')return res.status(400).end();
    const auth=admin.auth();
    if(action==='data-session'){
      const session=await require('../lib/data-session').openDataSession(auth,admin.firestore(),{member,platform,secret});
      return session ? res.json(session) : res.status(403).json({error:'Device enrollment is not active.'});
    }
    if(!await deviceAccess(auth,{member,platform,secret,code},action==='enroll'))return res.status(403).json({error:'Enrollment is invalid or already used on this platform. Ask your team manager.'});
    if(action.startsWith('survey-')){
      if(['survey-publish','survey-publish-close-day','survey-none','survey-timing','survey-save-timing','survey-save-defaults','survey-publish-now'].includes(action)&&member!=='1785208893127')return res.status(403).json({error:'Team Manager permission required.'});
      const result=await require('../lib/survey-status').surveyAction(admin.firestore(),member,req.body);
      if(result.status)return res.status(result.status).json({error:result.error});
      if(action==='survey-publish-now'&&result.notificationsOpen){
        const {waitUntil}=require('@vercel/functions');
        const send=require('../lib/checkin-timing').deliverCheckin(admin.firestore(),auth,admin.messaging(),req.body.date,req.body.kind)
          .catch(error=>console.warn('Initial check-in notification failed',error.code||error.name));
        waitUntil(send);
      }
      return res.json(result);
    }
    if(action==='register-notifications'||action==='unregister-notifications'){
      const db=admin.firestore();
      if(!(await db.collection('members').doc(member).get()).exists)return res.status(403).json({error:'Member not found.'});
      const {register}=require('../lib/push-devices');
      if(!await register(db,{member,platform,secret,token:req.body.token},action==='unregister-notifications'))return res.status(400).json({error:'Invalid notification token.'});
      return res.json({registered:action==='register-notifications'});
    }
    if(action==='activity'){
      const {memberActivity,recentTeamChat,pendingSurvey}=require('../lib/team-notifications');
      const db=admin.firestore(),now=Date.now();
      const [alerts,survey]=await Promise.all([recentTeamChat(db,now).then(chat=>memberActivity(db,member,now,chat)),pendingSurvey(db,member,now)]); return res.json({alerts,survey});
    }
    if(['issue','reset','enrollment-status','release-device'].includes(action)){
      const managers=['1785208893127']; // RITHIKRAJ A, verified against the team roster.
      if(!managers.includes(member))return res.status(403).json({error:'Team manager permission required.'});
      const manager=await admin.firestore().collection('members').doc(member).get();
      if(manager.data()?.role!=='manager')return res.status(403).json({error:'Team manager permission required.'});
      if(typeof target!=='string'||!/^\d{1,20}$/.test(target))return res.status(400).end();
      const doc=await admin.firestore().collection('members').doc(String(target)).get();
      if(!doc.exists)return res.status(404).json({error:'Member not found.'});
      if(action==='enrollment-status')return res.json(await enrollmentStatus(auth,target));
      if(action==='release-device'){
        if(!['web','android'].includes(targetPlatform))return res.status(400).json({error:'Choose Web or Android.'});
        const released=await releaseDevice(auth,target,targetPlatform);
        return res.json({released,...await enrollmentStatus(auth,target)});
      }
      const newCode=await issue(auth,target,action==='reset');
      return res.json({code:newCode,...await enrollmentStatus(auth,target)});
    }
    return res.json({member});
  }catch(e){console.error('device-access',e.code||e.name);return res.status(503).json({error:'Device sign-in is unavailable. Try again later.'});}
};

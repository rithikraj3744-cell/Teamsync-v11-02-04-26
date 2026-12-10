const {deviceAccess}=require('../lib/device-access');
const {resolveEvent,deliver}=require('../lib/push-devices');
module.exports=async(req,res)=>{
  if(req.headers.origin==='https://localhost')res.setHeader('Access-Control-Allow-Origin','https://localhost');
  res.setHeader('Vary','Origin');
  res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  res.setHeader('Cache-Control','no-store');
  if(req.method==='OPTIONS')return res.status(204).end();
  if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
  const {member,platform,secret,type,id,mode}=req.body||{};
  if(typeof member!=='string'||typeof secret!=='string')return res.status(403).json({error:'Enrolled device required.'});
  try{
    const admin=require('firebase-admin');
    if(!admin.apps.length)admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))});
    const db=admin.firestore(),auth=admin.auth();
    if(!await deviceAccess(auth,{member,platform,secret},false))return res.status(403).json({error:'Enrolled device required.'});
    const sender=(await db.collection('members').doc(member).get()).data();
    if(!sender)return res.status(403).json({error:'Member not found.'});
    const event=await resolveEvent(db,member,sender.role,type,id,mode);
    if(!event)return res.status(404).json({error:'Notification event unavailable.'});
    const summary={sent:0,failed:0,missing:0,duplicate:0};
    for(let i=0;i<event.recipients.length;i+=8){
      const results=await Promise.all(event.recipients.slice(i,i+8).map(recipient=>deliver(db,auth,admin.messaging(),recipient,event)));
      for(const result of results)for(const k of Object.keys(summary))summary[k]+=result[k];
    }
    return res.json(summary);
  }catch(e){console.warn('notification event failed',e.code||e.name);return res.status(503).json({error:'Notification service unavailable.'});}
};

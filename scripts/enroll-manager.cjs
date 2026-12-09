const admin=require('firebase-admin');
const {issue}=require('../lib/device-access');
(async()=>{
  const id='1785208893127';
  if(!/^\d{1,20}$/.test(id))throw Error('Provide the team manager member ID.');
  admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))});
  const doc=await admin.firestore().collection('members').doc(id).get();
  if(!doc.exists||doc.data().role!=='manager')throw Error('Choose a team manager from the roster.');
  console.log(await issue(admin.auth(),id,process.argv.includes('--reset')));
})().catch(e=>{console.error(e.message);process.exitCode=1;});

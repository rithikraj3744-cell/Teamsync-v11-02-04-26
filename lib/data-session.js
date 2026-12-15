const {createHash}=require('node:crypto');
const {deviceAccess}=require('./device-access');
const LEASE_MS=5*60*1000;

// Called only on the isolated migration branch. No role is taken from a client or an untrusted profile.
async function openDataSession(auth,db,device,now=Date.now()){
  if(!await deviceAccess(auth,device,false))return null;
  const {member,platform,secret}=device;
  if(!(await db.collection('members').doc(member).get()).exists)return null;
  const uid='ts-data-'+createHash('sha256').update(JSON.stringify([member,platform,secret])).digest('hex');
  const expiresAt=now+LEASE_MS;
  const token=await auth.createCustomToken(uid,{tsMember:member,tsLease:expiresAt});
  return {token,expiresAt};
}
module.exports={openDataSession,LEASE_MS};

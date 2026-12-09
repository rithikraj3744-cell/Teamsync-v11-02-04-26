const {createHash, randomBytes} = require('node:crypto');
const hash = value => createHash('sha256').update(value).digest('hex');
const newCode = () => randomBytes(16).toString('hex');
const ROOT = id => 'ts-account-' + id;
const slot = (id, generation, platform) => 'ts-device-' + hash([id,generation,platform].join(':'));

async function lookup(auth, uid) {
  try { return await auth.getUser(uid); }
  catch (e) { if(e.code === 'auth/user-not-found') return null; throw e; }
}
// Only the Admin SDK can change these enrollment records. Firestore profile edits
// cannot create a manager or change a device credential.
async function issue(auth,id,reset=false) {
  let root = await lookup(auth,ROOT(id));
  if(!root) {
    try { root=await auth.createUser({uid:ROOT(id),displayName:newCode(),disabled:true}); }
    catch(e){ if(e.code!=='auth/uid-already-exists') throw e; root=await auth.getUser(ROOT(id)); }
  } else if(reset) root=await auth.updateUser(ROOT(id),{displayName:newCode()});
  return root.displayName;
}
async function deviceAccess(auth,{member,platform,secret,code},enroll) {
  if(!/^\d{1,20}$/.test(member)||!['web','android'].includes(platform)||!/^\w{64}$/.test(secret)) return false;
  const root=await lookup(auth,ROOT(member));
  if(!root) return false;
  const uid=slot(member,root.displayName,platform),fingerprint=hash(secret);
  if(enroll && code===root.displayName) {
    try {await auth.createUser({uid,displayName:fingerprint,disabled:true});}
    catch(e){if(e.code!=='auth/uid-already-exists') throw e;}
  }
  const record=await lookup(auth,uid);
  return record?.displayName===fingerprint;
}
module.exports={issue,deviceAccess};

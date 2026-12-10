const {createHash, randomBytes} = require('node:crypto');
const hash = value => createHash('sha256').update(value).digest('hex');
const newCode = () => randomBytes(16).toString('hex');
const ROOT = id => 'ts-account-' + id;
const slot = (id, generation, platform) => 'ts-device-' + hash([id,generation,platform].join(':'));

// Slot one keeps the same UID as before, so existing registrations remain valid.
const slotNames = platform => platform==='web' ? ['web','web-2'] : ['android'];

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
  const uids=slotNames(platform).map(label=>slot(member,root.displayName,label));
  const fingerprint=hash(secret);
  const records=await Promise.all(uids.map(uid=>lookup(auth,uid)));
  if(records.some(record=>record?.displayName===fingerprint))return true;
  if(!enroll||code!==root.displayName)return false;
  for(let i=0;i<uids.length;i++){
    if(records[i])continue;
    const uid=uids[i];
    try {await auth.createUser({uid,displayName:fingerprint,disabled:true});return true;}
    catch(e){
      if(e.code!=='auth/uid-already-exists')throw e;
      // In a concurrent retry, the other request may have enrolled this device.
      if((await lookup(auth,uid))?.displayName===fingerprint)return true;
    }
  }
  return false;
}

async function enrollmentStatus(auth,id) {
  const root=await lookup(auth,ROOT(id));
  if(!root)return {issued:false,web:false,webCount:0,android:false};
  const [web,web2,android]=await Promise.all(['web','web-2','android'].map(p=>lookup(auth,slot(id,root.displayName,p))));
  const webCount=Number(!!web)+Number(!!web2);
  return {issued:true,web:webCount>0,webCount,android:!!android};
}

async function releaseDevice(auth,id,platform) {
  if(!['web','android'].includes(platform))throw new TypeError('Invalid platform');
  const root=await lookup(auth,ROOT(id));
  if(!root)return false;
  const released=await Promise.all(slotNames(platform).map(async label=>{
    try {await auth.deleteUser(slot(id,root.displayName,label));return true;}
    catch(e){if(e.code==='auth/user-not-found')return false;throw e;}
  }));
  return released.some(Boolean);
}

async function hasDeviceFingerprint(auth,{member,platform,fingerprint}) {
  if(!/^\d{1,20}$/.test(member)||!['web','android'].includes(platform)||!/^[a-f0-9]{64}$/.test(fingerprint))return false;
  const root=await lookup(auth,ROOT(member)); if(!root)return false;
  const records=await Promise.all(slotNames(platform).map(label=>lookup(auth,slot(member,root.displayName,label))));
  return records.some(record=>record?.displayName===fingerprint);
}
module.exports={issue,deviceAccess,enrollmentStatus,releaseDevice,hasDeviceFingerprint};

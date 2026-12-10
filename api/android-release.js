const admin=require('firebase-admin');
const {createHash,createHmac,createCipheriv,createDecipheriv,randomBytes,timingSafeEqual}=require('node:crypto');
const {Readable}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const {deviceAccess}=require('../lib/device-access');
const {verifyApk}=require('../lib/android-apk');
const SITE='https://teamsyncv11.vercel.app', ORIGIN='https://localhost';
const OWNER='1785208893127', BLOCK=512*1024, LIMIT=12*1024*1024;
const HEX=/^[a-f0-9]{64}$/;
const number=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const mac=(key,b)=>createHmac('sha256',key).update(b).digest();
const aad=(id,i)=>Buffer.from(id+':'+i);
const url=v=>SITE+'/api/android-release?download='+v;
function seal(key,id,i,b){
  const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(aad(id,i));
  const out=Buffer.concat([c.update(b),c.final()]);return Buffer.concat([iv,c.getAuthTag(),out]);
}
function unseal(key,id,i,b){
  const c=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));c.setAAD(aad(id,i));c.setAuthTag(b.subarray(12,28));
  return Buffer.concat([c.update(b.subarray(28)),c.final()]);
}
function sign(key,release){
  const data=JSON.stringify(release);return {data,tag:mac(key,data).toString('hex')};
}
function checked(key,snapshot){
  if(!snapshot.exists)return null;
  const {data,tag}=snapshot.data()||{};
  if(typeof data!=='string'||typeof tag!=='string'||!HEX.test(tag)||!timingSafeEqual(mac(key,data),Buffer.from(tag,'hex')))throw Error('release-integrity');
  return JSON.parse(data);
}
function publicRelease(r){if(!r)return null;const {versionCode,versionName,notes,sha256}=r;return {versionCode,versionName,notes,sha256,downloadUrl:url(versionCode)};}
function chunkRef(db,id,i){return db.collection('teamSyncApkChunks').doc(id+'-'+i);}
async function getChunks(key,db,id,size){
  const refs=Array.from({length:Math.ceil(size/BLOCK)},(_,i)=>chunkRef(db,id,i));
  const docs=await db.getAll(...refs);
  const chunks=docs.map((d,i)=>{
    if(!d.exists||!Buffer.isBuffer(d.get('bytes')))throw Error('missing-chunk');
    const part=unseal(key,id,i,d.get('bytes'));
    if(part.length!==Math.min(BLOCK,size-i*BLOCK))throw Error('chunk-size');
    return part;
  });
  const sha=createHash('sha256');chunks.forEach(part=>sha.update(part));
  if(sha.digest('hex')!==id)throw Error('apk-hash');
  return chunks;
}
function handler(services, bootstrapVersion=15){
  return async(req,res)=>{
    const origin=req.headers.origin;
    if(origin===ORIGIN)res.setHeader('Access-Control-Allow-Origin',ORIGIN);
    res.setHeader('Vary','Origin');
    res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Content-Type');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    const fail=(code,error)=>res.status(code).json({error});
    if(req.method==='OPTIONS')return res.status(origin===ORIGIN?204:403).end();
    if(!['GET','POST'].includes(req.method))return fail(405,'Method not allowed.');
    if(req.method==='POST'&&origin!==ORIGIN)return fail(403,'Open TeamSync on Android to publish updates.');
    const body=req.body||{};
    if(req.method==='POST'&&(body.member!==OWNER||typeof body.secret!=='string'||!HEX.test(body.secret)))return fail(403,'Project owner permission required.');
    try{
      const {auth,db,key}=services(), releases=db.collection('teamSyncApkReleases'), latest=releases.doc('latest');
      if(req.method==='GET'){
        const value=req.query?.download;
        if(value===undefined)return res.json({release:publicRelease(checked(key,await latest.get()))});
        if(typeof value!=='string'||!/^[1-9]\d{0,9}$/.test(value)||!number(Number(value),1,2100000000))return fail(404,'APK release not found.');
        const r=checked(key,await releases.doc('v'+value).get());
        if(!r||String(r.versionCode)!==value)return fail(404,'APK release not found.');
        const chunks=await getChunks(key,db,r.sha256,r.size);
        res.setHeader('Content-Type','application/vnd.android.package-archive');
        res.setHeader('Content-Disposition','attachment; filename="TeamSync-'+r.versionName+'.apk"');
        res.setHeader('Content-Length',r.size);
        return await pipeline(Readable.from(chunks),res);
      }
      if(!await deviceAccess(auth,{member:OWNER,platform:'android',secret:body.secret},false)|| (await db.collection('members').doc(OWNER).get()).data()?.role!=='manager')return fail(403,'Project owner permission required. Sign in on the registered Android app.');
      const {action,sha256,size,index,data}=body;
      if(typeof sha256!=='string'||!HEX.test(sha256)||!number(size,1,LIMIT))return fail(400,'Invalid APK upload.');
      if(action==='chunk'){
        if(!number(index,0,Math.ceil(size/BLOCK)-1)||typeof data!=='string'||data.length>4*Math.ceil(BLOCK/3))return fail(400,'Invalid APK chunk.');
        const bytes=Buffer.from(data,'base64');
        if(bytes.length!==Math.min(BLOCK,size-index*BLOCK)||bytes.toString('base64')!==data)return fail(400,'Invalid APK chunk.');
        const ref=chunkRef(db,sha256,index);
        try{await ref.create({bytes:seal(key,sha256,index,bytes)});}
        catch(e){
          if(e.code!==6&&e.code!=='already-exists')throw e;
          const old=(await ref.get()).get('bytes');
          if(!Buffer.isBuffer(old)||!unseal(key,sha256,index,old).equals(bytes))return fail(409,'Uploaded bytes do not match the existing APK.');
        }
        return res.json({received:index});
      }
      if(action!=='publish'||typeof body.notes!=='string'||body.notes.length>800)return fail(400,'Invalid release notes or action.');
      let bytes;
      try{bytes=Buffer.concat(await getChunks(key,db,sha256,size),size);}
      catch{return fail(422,'The upload is incomplete. Select the APK and try again.');}
      let apk;
      try{apk=verifyApk(bytes);}
      catch(e){return fail(422,e.message);}
      if(apk.versionCode<=bootstrapVersion)return fail(409,'Future APKs need a version code newer than 1.10.3 (15).');
      const release={...apk,sha256,size,notes:body.notes.trim(),publishedAt:Date.now()};
      const outcome=await db.runTransaction(async tx=>{
        const current=checked(key,await tx.get(latest));
        if(current&&current.versionCode>=release.versionCode)return current.versionCode===release.versionCode&&current.sha256===sha256?current:null;
        const signed=sign(key,release);
        tx.create(releases.doc('v'+release.versionCode),signed);
        tx.set(latest,signed);
        return release;
      });
      if(!outcome)return fail(409,'Build the APK with a version code higher than the published release.');
      return res.json({release:publicRelease(outcome)});
    }catch(e){
      console.error('android-release',e.code||e.name);
      if(!res.headersSent&&!res.destroyed)return fail(503,'The Android release service is unavailable. Try again.');
      if(!res.destroyed)res.destroy();
    }
  };
}
module.exports=handler(()=>{
  const credentials=JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  if(!admin.apps.length)admin.initializeApp({credential:admin.credential.cert(credentials)});
  const key=mac(Buffer.from(process.env.ANDROID_RELEASE_SECRET||credentials.private_key),'teamsync-android-release-storage-v1');
  return {auth:admin.auth(),db:admin.firestore(),key};
});
module.exports.createHandler=handler;

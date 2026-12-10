const test=require('node:test'), assert=require('node:assert/strict');
const Module=require('node:module'), fs=require('node:fs'), http=require('node:http');
const {createHash}=require('node:crypto');
const load=Module._load;
Module._load=function(name,...args){return name==='firebase-admin'?{}:load.call(this,name,...args);};
const {createHandler}=require('../api/android-release');
Module._load=load;
const {verifyApk}=require('../lib/android-apk');
const OWNER='1785208893127',secret='ab'.repeat(32),gen='ab'.repeat(16);
const hash=b=>createHash('sha256').update(b).digest('hex');
const fixture=process.env.TEAMSYNC_TEST_APK;
function system(role='manager',floor=15){
  const docs=new Map([['members/'+OWNER,{role}]]);
  const snap=id=>({exists:docs.has(id),data:()=>docs.get(id),get:k=>docs.get(id)?.[k]});
  const doc=id=>({id,get:async()=>snap(id),create:async v=>{if(docs.has(id))throw Object.assign(Error(),{code:6});docs.set(id,v);}});
  const db={collection:p=>({doc:k=>doc(p+'/'+k)}),getAll:async(...refs)=>refs.map(r=>snap(r.id)),
    runTransaction:async fn=>fn({get:d=>d.get(),create:(d,v)=>d.create(v),set:(d,v)=>docs.set(d.id,v)})};
  const auth={getUser:async uid=>{
    if(uid==='ts-account-'+OWNER)return {displayName:gen};
    if(uid==='ts-device-'+hash([OWNER,gen,'android'].join(':')))return {displayName:hash(secret)};
    throw Object.assign(Error(),{code:'auth/user-not-found'});
  }};
  const handler=createHandler(()=>({auth,db,key:Buffer.alloc(32,1)}),floor);
  const s=http.createServer(async(req,res)=>{
    res.status=n=>{res.statusCode=n;return res;};
    res.json=o=>{res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(o));};
    req.query=Object.fromEntries(new URL(req.url,'http://localhost').searchParams);
    if(req.method==='POST'){let b='';for await(const chunk of req)b+=chunk;req.body=JSON.parse(b);}
    await handler(req,res);
  });
  return {s,docs};
}
async function start(s,t){await new Promise(r=>s.listen(0,'127.0.0.1',r));t.after(()=>s.close());return 'http://127.0.0.1:'+s.address().port;}
const post=(u,body,origin='https://localhost')=>fetch(u,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({member:OWNER,secret,...body})});
test('manifest defaults empty and only the enrolled Android owner can publish',async t=>{
  const {s,docs}=system(),u=await start(s,t);
  assert.deepEqual(await (await fetch(u)).json(),{release:null});
  assert.equal((await fetch(u+'?download=15')).status,404);
  assert.equal((await post(u,{},'https://teamsyncv11.vercel.app')).status,403);
  assert.equal((await post(u,{member:'123'})).status,403);
  assert.equal((await post(u,{secret:'aa'.repeat(32)})).status,403);
  docs.set('members/'+OWNER,{role:'member'});
  assert.equal((await post(u,{})).status,403);
});
test('unsigned or altered APKs are rejected',()=>{
  assert.throws(()=>verifyApk(Buffer.from('not an apk')));
  if(fixture){const b=fs.readFileSync(fixture);assert.ok(verifyApk(b).versionCode);b[128]^=1;assert.throws(()=>verifyApk(b));}
});
test('real signed APK goes from stage to download; draft, changed bytes and manual version forgery do not publish',{skip:!fixture},async t=>{
  const bytes=fs.readFileSync(fixture), expected=verifyApk(bytes);
  const {s}=system('manager',expected.versionCode-1), u=await start(s,t);
  const sha256=hash(bytes), size=bytes.length, block=512*1024;
  const pub=(notes='New build')=>post(u,{action:'publish',sha256,size,notes,versionCode:9999});
  assert.equal((await pub()).status,422);
  for(let index=0;index<Math.ceil(size/block);index++){
    const data=bytes.subarray(index*block,(index+1)*block).toString('base64');
    assert.equal((await post(u,{action:'chunk',sha256,size,index,data})).status,200);
  }
  assert.deepEqual(await (await fetch(u)).json(),{release:null});
  const result=await pub();assert.equal(result.status,200);
  const {release}=await result.json();
  assert.equal(release.versionCode,expected.versionCode);
  assert.equal(release.versionName,expected.versionName);
  assert.equal(release.sha256,sha256);
  assert.equal(release.notes,'New build');
  const retry=await pub('A retry cannot change the release');
  assert.equal((await retry.json()).release.notes,'New build');
  const first=Buffer.from(bytes.subarray(0,block));first[128]^=1;
  assert.equal((await post(u,{action:'chunk',sha256,size,index:0,data:first.toString('base64')})).status,409);
  const apk=await fetch(u+'?download='+expected.versionCode);
  assert.equal(apk.headers.get('content-type'),'application/vnd.android.package-archive');
  assert.equal(hash(Buffer.from(await apk.arrayBuffer())),sha256);
});

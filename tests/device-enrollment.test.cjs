const test=require('node:test'), assert=require('node:assert/strict'), Module=require('node:module');
const {issue,deviceAccess,enrollmentStatus,releaseDevice}=require('../lib/device-access');
const mgr='1785208893127', member='1234', other='5678';
function mockAuth(){
  const db=new Map();
  const err=code=>Object.assign(Error(code),{code});
  return {async getUser(id){if(!db.has(id))throw err('auth/user-not-found');return db.get(id);},
  async createUser(u){if(db.has(u.uid))throw err('auth/uid-already-exists');db.set(u.uid,u);return u;},
  async updateUser(id,fields){const u={...db.get(id),...fields};db.set(id,u);return u;},
  async deleteUser(id){if(!db.delete(id))throw err('auth/user-not-found');}};
}
function device(member,platform,secret,code){return {member,platform,secret:secret.repeat(64),code};}
test('release one platform and preserve the other and other members',async()=>{
  const auth=mockAuth();
  assert.deepEqual(await enrollmentStatus(auth,member),{issued:false,web:false,webCount:0,android:false});
  const code=await issue(auth,member), web=device(member,'web','a',code), android=device(member,'android','b',code);
  const peer=device(other,'web','c',await issue(auth,other));
  for(const d of [web,android,peer])assert.equal(await deviceAccess(auth,d,true),true);
  assert.equal(await releaseDevice(auth,member,'web'),true);
  assert.equal(await releaseDevice(auth,member,'web'),false);
  assert.deepEqual(await enrollmentStatus(auth,member),{issued:true,web:false,webCount:0,android:true});
  assert.equal(await deviceAccess(auth,web,false),false);
  assert.equal(await deviceAccess(auth,android,false),true);
  assert.equal(await deviceAccess(auth,peer,false),true);
  assert.equal(await deviceAccess(auth,device(member,'web','d',code),true),true);
  const next=await issue(auth,member,true);
  assert.notEqual(code,next);
  assert.deepEqual(await enrollmentStatus(auth,member),{issued:true,web:false,webCount:0,android:false});
  assert.equal(await deviceAccess(auth,web,true),false);
});
test('API restricts device and status actions to enrolled manager',async()=>{
  const auth=mockAuth();
  let role='manager';
  const admin={apps:[{}],auth:()=>auth,firestore:()=>({collection:()=>({doc:(id)=>({get:async()=>({exists:id!==other,data:()=>({role:id===mgr?role:'member'})})})})})};
  const original=Module._load;
  Module._load=function(s,...a){return s==='firebase-admin'?admin:original.call(this,s,...a);};
  let handler;try{handler=require('../api/device-access');}finally{Module._load=original;}
  async function req(body){let status=200,result;const res={setHeader(){},status(s){status=s;return this;},json(x){result=x;return this;},end(){}};await handler({headers:{},method:'POST',body},res);return {status,result};}
  const managerDevice=device(mgr,'web','f',await issue(auth,mgr)), memberDevice=device(member,'web','a',await issue(auth,member));
  for(const d of [managerDevice,memberDevice])await deviceAccess(auth,d,true);
  const op={target:member,action:'enrollment-status'};
  assert.equal((await req({...memberDevice,...op})).status,403);
  assert.equal((await req({...managerDevice,...op,secret:'e'.repeat(64)})).status,403);
  role='member'; assert.equal((await req({...managerDevice,...op})).status,403); role='manager';
  assert.equal((await req({...managerDevice,...op,target:other})).status,404);
  assert.deepEqual((await req({...managerDevice,...op})).result,{issued:true,web:true,webCount:1,android:false});
  assert.equal((await req({...managerDevice,...op,action:'release-device',targetPlatform:'all'})).status,400);
  assert.deepEqual((await req({...managerDevice,...op,action:'release-device',targetPlatform:'web'})).result,{released:true,issued:true,web:false,webCount:0,android:false});
});
test('manager UI exposes only scoped enrollment actions',()=>{
 const vm=require('node:vm'),fs=require('node:fs');
 const ctx={document:{addEventListener(){}},CU:{role:'member'},members:[{id:123,name:'Example',roll:'123'}],surveyEsc:x=>x};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync('device-login.js','utf8'),ctx);
 assert.equal(ctx.enrollmentPanel(),'');
 ctx.CU.role='manager';
 for(const label of ['Check devices','Release both Web slots','Release Android only','Rotate code'])assert.ok(ctx.enrollmentPanel().includes(label));
});

test('two web profiles can coexist without changing the first web slot or Android capacity',async()=>{
  const auth=mockAuth(),code=await issue(auth,member);
  const phone=device(member,'web','a',code),laptop=device(member,'web','b',code),third=device(member,'web','c',code);
  const apk=device(member,'android','d',code);
  assert.equal(await deviceAccess(auth,phone,true),true);
  const legacy=require('node:crypto').createHash('sha256').update([member,code,'web'].join(':')).digest('hex');
  assert.ok(await auth.getUser('ts-device-'+legacy));
  assert.equal(await deviceAccess(auth,{...laptop,code:'wrong'},true),false);
  assert.deepEqual(await Promise.all([deviceAccess(auth,laptop,true),deviceAccess(auth,laptop,true)]),[true,true]);
  assert.equal(await deviceAccess(auth,third,true),false);
  assert.equal(await deviceAccess(auth,phone,false),true);
  assert.equal(await deviceAccess(auth,laptop,false),true);
  assert.equal(await deviceAccess(auth,apk,true),true);
  assert.equal(await deviceAccess(auth,device(member,'android','e',code),true),false);
  assert.deepEqual(await enrollmentStatus(auth,member),{issued:true,web:true,webCount:2,android:true});
  assert.equal(await releaseDevice(auth,member,'web'),true);
  assert.equal(await deviceAccess(auth,phone,false),false);
  assert.equal(await deviceAccess(auth,laptop,false),false);
  assert.equal(await deviceAccess(auth,apk,false),true);
});
test('concurrent web enrollments never exceed the two-slot limit',async()=>{
  const auth=mockAuth(),code=await issue(auth,member);
  const devices=['a','b','c','d','e'].map(x=>device(member,'web',x,code));
  const results=await Promise.all(devices.map(d=>deviceAccess(auth,d,true)));
  assert.equal(results.filter(Boolean).length,2);
  assert.equal((await enrollmentStatus(auth,member)).webCount,2);
});

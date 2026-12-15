const test=require('node:test'),assert=require('node:assert/strict');
const {deviceAccess,issue,releaseDevice}=require('../lib/device-access');
const {openDataSession,LEASE_MS}=require('../lib/data-session');
function fixture(){
  const users=new Map(),minted=[];
  const auth={
    async getUser(uid){if(!users.has(uid))throw Object.assign(Error(),{code:'auth/user-not-found'});return users.get(uid)},
    async createUser(record){users.set(record.uid,record);return record},
    async deleteUser(uid){await this.getUser(uid);users.delete(uid)},
    async createCustomToken(uid,claims){minted.push({uid,claims});return 'mock-token'}
  };
  const db={collection(name){assert.equal(name,'members');return {doc(id){return {get:async()=>({exists:id==='42'})}}}}};
  return {auth,db,minted};
}
test('only a registered device for an existing member receives a bounded unprivileged lease',async()=>{
 const {auth,db,minted}=fixture();
 const device={member:'42',platform:'web',secret:'a'.repeat(64),role:'manager'};
 const code=await issue(auth,'42');
 assert.equal(await openDataSession(auth,db,{...device,code}),null,'Enrollment is separate');
 assert.equal(await deviceAccess(auth,{...device,code},true),true);
 assert.equal(await openDataSession(auth,db,{...device,platform:'android'}),null);
 const result=await openDataSession(auth,db,device,2000);
 assert.deepEqual(result,{token:'mock-token',expiresAt:2000+LEASE_MS});
 assert.deepEqual(minted[0].claims,{tsMember:'42',tsLease:2000+LEASE_MS});
 assert.doesNotMatch(minted[0].uid,new RegExp(device.secret));
 await releaseDevice(auth,'42','web');
 assert.equal(await openDataSession(auth,db,device),null);
 assert.equal(minted.length,1);
});

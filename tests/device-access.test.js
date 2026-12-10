const {test}=require('node:test');
const assert=require('node:assert/strict');
const {issue,deviceAccess}=require('../lib/device-access');
function directory(){
 const records=new Map();
 return {async createUser(r){if(records.has(r.uid))throw {code:'auth/uid-already-exists'};records.set(r.uid,r);return r;},
 async updateUser(id,value){Object.assign(records.get(id),value);return records.get(id);},
 async getUser(id){if(!records.has(id))throw {code:'auth/user-not-found'};return records.get(id);}};
}
test('two web enrollments and one Android enrollment, remembered devices and isolated manager reset',async()=>{
 const db=directory(), first={member:'101',platform:'web',secret:'a'.repeat(64)},second={...first,member:'102'};
 first.code=await issue(db,'101');second.code=await issue(db,'102');
 assert.equal(await deviceAccess(db,first,true),true);
 assert.equal(await deviceAccess(db,{...first,code:undefined},false),true);
 const secondWeb={...first,secret:'c'.repeat(64)};
 assert.equal(await deviceAccess(db,secondWeb,true),true);
 assert.equal(await deviceAccess(db,{...first,secret:'f'.repeat(64)},true),false);
 const phone={...first,platform:'android',secret:'d'.repeat(64)};
 assert.equal(await deviceAccess(db,phone,true),true);
 assert.equal(await deviceAccess(db,second,true),true);
 const next=await issue(db,'101',true);
 for (const old of [first,secondWeb,phone])assert.equal(await deviceAccess(db,old,true),false);
 assert.equal(await deviceAccess(db,second,false),true);
 assert.equal(await deviceAccess(db,{...first,secret:'e'.repeat(64),code:next},true),true);
});

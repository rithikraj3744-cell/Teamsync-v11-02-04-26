const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const app=fs.readFileSync(require.resolve('../app.js'),'utf8');
const init=app.split('let captainSetupReady=false;')[1].split('/*')[0];
function fixture(opts={}){
 const ids={}; for(const id of ['setup-screen','login-screen','app-shell','net-loading','net-title','net-detail','net-retry','login-err'])ids[id]={style:{},dataset:{},remove(){this.removed=true;}};
 const state={reloads:0,login:0,cleared:0,restored:0,query:[]};
 const docs=opts.docs??[{id:'42',data:()=>({id:42,role:'member',name:'Member'})}];
 const firebase={apps:[{}],firestore(){}};
 const env={document:{getElementById:id=>ids[id]},window:{firebase:opts.noSdk?undefined:firebase,TEAMSYNC_ALLOW_CAPTAIN_SETUP:opts.allowSetup},
  firebase,localStorage:{getItem:()=>opts.known?'1':null,setItem(){}},navigator:{onLine:opts.online!==false},console:{warn(){}},
  setTimeout:opts.fastTimeout?(cb=>setTimeout(cb,8)):setTimeout,clearTimeout,
  db:()=>({collection:()=>({get:async arg=>{state.query.push(arg);if(opts.getRoster)return opts.getRoster();return {docs,metadata:{fromCache:!!opts.cached}};}})}),
  savedDevice:()=>opts.device??null,reloadData:async roster=>{state.reloads++;state.roster=roster;},
  restoreDevice:async()=>{state.restored++;if(opts.restoreError)throw opts.restoreError;return !!opts.device;},
  clearRevokedDevice:()=>state.cleared++,showLogin:()=>state.login++};
 return {start:()=>vm.runInNewContext('let __fsErrors;let captainSetupReady=false;'+init+'\ninit()',env),ids,state,env};
}
test('unavailable Firebase shows Retry without clearing enrollment or opening signup',async()=>{
 const f=fixture({noSdk:true,device:{member:'42'},allowSetup:true});await f.start();
 assert.equal(f.ids['setup-screen'].style.display,'none');
 assert.equal(f.ids['net-retry'].hidden,false);
 assert.equal(f.state.query.length,0);assert.equal(f.state.cleared,0);
});
test('a false offline flag still attempts the server, and Retry stays hidden while waiting',async()=>{
 let resolveRoster;
 const f=fixture({online:false,device:{member:'42'},getRoster:()=>new Promise(resolve=>{resolveRoster=resolve;})});
 const started=f.start();
 assert.equal(f.ids['net-retry'].hidden,true);
 assert.equal(f.state.query[0].source,'server');
 resolveRoster({docs:[{id:'42',data:()=>({id:42,role:'member'})}]});
 await started;
 assert.equal(f.ids['net-loading'].removed,true);
 assert.equal(f.state.restored,1);
});
test('slow or cached-empty roster shows retry, not signup or login',async()=>{
 for(const o of [{getRoster:()=>new Promise(()=>{}),fastTimeout:true},{cached:true,docs:[]}]){
  const f=fixture({...o,allowSetup:true});await f.start();
  assert.equal(f.ids['setup-screen'].style.display,'none');
  assert.equal(f.ids['net-retry'].hidden,false);
  assert.equal(f.state.query[0].source,'server');
  assert.equal(f.state.login,0);
 }
});
test('existing member logs in online even with no captain in current roster',async()=>{
 const f=fixture({device:{member:'42'}});await f.start();
 assert.equal(f.state.restored,1);assert.equal(f.state.roster[0].role,'member');
 assert.equal(f.ids['net-loading'].removed,true);assert.equal(f.ids['setup-screen'].style.display,'none');
});
test('a real network failure during device verification preserves enrollment, while a real rejection goes to login',async()=>{
 const poor=fixture({device:{member:'42'},restoreError:Error('network')});await poor.start();
 assert.equal(poor.ids['net-retry'].hidden,false);assert.equal(poor.state.cleared,0);
 const revoked=fixture({device:{member:'42'},restoreError:Object.assign(Error('revoked'),{status:403})});await revoked.start();
 assert.equal(revoked.state.login,1);assert.equal(revoked.state.cleared,1);
});
test('only explicitly enabled blank teams can see first-run captain setup',async()=>{
 for(const [o,want] of [[{allowSetup:true},'flex'],[{allowSetup:true,known:true},'none'],[{allowSetup:true,device:{member:'42'}},'none'],[{},'none']]){
  const f=fixture({...o,docs:[]});await f.start();assert.equal(f.ids['setup-screen'].style.display,want);
 }
});

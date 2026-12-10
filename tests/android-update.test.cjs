const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const code=readFileSync(require('node:path').join(__dirname,'../android-update.js'),'utf8');
const endpoint='https://teamsyncv11.vercel.app/api/android-release';
function fixture({platform='android',current=15,release=null,offline=false}={}){
  const nodes=new Map(), opens=[];
  let fetches=0, interval, ts=100000;
  const make=()=>({children:[],style:{},handlers:{},append(...xs){this.children.push(...xs);for(const x of xs)if(x.id)nodes.set(x.id,x);},setAttribute(){},addEventListener(k,f){this.handlers[k]=f;}});
  const doc={body:make(),hidden:false,createElement:make,getElementById:id=>nodes.get(id),addEventListener(){}};
  const native={getBuildInfo:async()=>({versionCode:current}),openDownload:async data=>opens.push(data.url)};
  vm.runInNewContext(code,{window:{Capacitor:{getPlatform:()=>platform,Plugins:{AppUpdate:native}}},
    document:doc,AbortController,clearTimeout,setTimeout,
    Date:{now:()=>ts},
    setInterval(fn){interval=fn;},
    fetch:async url=>{fetches++;assert.equal(url,endpoint);if(offline)throw Error('offline');return {ok:true,json:async()=>({release})};}});
  return {banner:()=>nodes.get('android-update-banner'),opens,fetches:()=>fetches,refresh:async next=>{release=next;ts+=60000;await interval();}};
}
const prepared=(code=16,extra={})=>({versionCode:code,versionName:'1.10.4',notes:'Daily survey improvements',sha256:'a'.repeat(64),downloadUrl:endpoint+'?download='+code,...extra});
const settle=()=>new Promise(setImmediate);
test('web does not call the Android release API or insert its interface',async()=>{
  const x=fixture({platform:'web',release:prepared()});await settle();
  assert.equal(x.fetches(),0);assert.equal(x.banner(),undefined);
});
test('current, absent, invalid and unavailable releases stay hidden',async()=>{
  for(const opts of [{release:prepared(15)},{release:null},{offline:true},{release:prepared(16,{downloadUrl:'https://other.example/file.apk'})},{release:prepared(16,{sha256:'bad'})}]){
    const x=fixture(opts);await settle();assert.equal(x.banner().hidden,true);assert.deepEqual(x.opens,[]);
  }
});
test('newer valid release opens the supported download only after deliberate click',async()=>{
  const x=fixture({release:prepared()});await settle();
  const n=x.banner();assert.equal(n.hidden,false);
  assert.equal(n.children[0].textContent,'Update available: TeamSync 1.10.4');
  assert.equal(n.children[1].textContent,'Daily survey improvements');
  assert.deepEqual(x.opens,[]);
  await n.children[3].children[0].handlers.click();
  assert.deepEqual(x.opens,[endpoint+'?download=16']);
  assert.match(n.children[2].textContent,/Keep the existing app installed/);
  n.children[3].children[1].handlers.click();assert.equal(n.hidden,true);
  await x.refresh(prepared());assert.equal(n.hidden,true);
  await x.refresh(prepared(17));assert.equal(n.hidden,false);
});

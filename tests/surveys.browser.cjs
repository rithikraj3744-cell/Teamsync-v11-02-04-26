const { chromium } = require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try {
 const page=await browser.newPage({viewport:{width:1440,height:1100}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 let authorized=true;
 await page.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.hostname!=='teamsync.test')return r.fulfill({body:''});
   if(u.pathname==='/api/device-access')return r.fulfill({status:authorized?200:403,contentType:'application/json',body:JSON.stringify(authorized?{member:'2'}:{error:'Enrollment reset'})});
   const file=path.resolve(__dirname,'..','.'+(u.pathname==='/'?'/index.html':u.pathname));
   if(!fs.existsSync(file))return r.fulfill({status:404,body:''});
   let body=fs.readFileSync(file,'utf8');
   if(file.endsWith('app.js'))body=body.replace("document.addEventListener('DOMContentLoaded', init);",'');
   await r.fulfill({body,contentType:file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});
 });
 await page.goto('https://teamsync.test/');
 await page.evaluate(()=>{
   members=['captain','member','manager'].map((role,i)=>({id:i+1,name:['Captain One','Member Two','Manager Three'][i],role,roll:'R'+i,dept:'Information Technology'}));
   window.fixture=new Map();window.listeners=new Set();
   const snap=k=>({exists:fixture.has(k),data:()=>fixture.get(k)});
   const watch=(fn,read)=>{const tick=()=>fn(read());listeners.add(tick);queueMicrotask(tick);return ()=>listeners.delete(tick);};
   const ref=k=>({get:async()=>snap(k),set:async(v,o)=>{fixture.set(k,o?.merge?{...fixture.get(k),...v}:v);listeners.forEach(t=>t());},onSnapshot:fn=>watch(fn,()=>snap(k))});
   const query=(n,f,v)=>({onSnapshot:fn=>watch(fn,()=>({docs:[...fixture].filter(([k,d])=>k.startsWith(n+'/')&&(!f||d[f]===v)).map(([k])=>snap(k))}))});
   _firestore={collection:n=>({doc:id=>ref(n+'/'+id),where:(f,op,v)=>query(n,f,v),...query(n)}),runTransaction:fn=>fn({get:r=>r.get(),set:(r,d)=>r.set(d)})};
   const date=surveyToday();fixture.set('dailySurveys/'+date,{state:'active',date,title:'Daily college survey',url:'https://example.com',deadline:Date.now()+3600000,roster:members});
   reloadData=async()=>{};document.getElementById('setup-screen').style.display='none';showLogin();
 });
 await page.locator('#mlb-2').click();await page.locator('#login-code').fill('a'.repeat(32));await page.getByRole('button',{name:/^Sign In/}).click();
 await page.waitForFunction(()=>CU?.id===2&&!savedDevice().pending);
 await page.evaluate(()=>{const now=Date.now();dailyTasks=[{id:now,memberId:2,status:'verified',text:'Reviewed slides',verifiedMs:now}];roadmaps=[{id:now,forId:2,title:'Prepare demo'}];leetcodeStats=[{memberId:2,easy:3,medium:1,lastSynced:new Date().toISOString()}];goTo('reports');createWeeklyDraft()});
 assert.match(await page.locator('#rep-draft').inputValue(),/Reviewed slides/);assert.match(await page.locator('#rep-draft').inputValue(),/Prepare demo/);assert.match(await page.locator('#rep-draft').inputValue(),/4 problems solved in total/);
 await page.locator('#rep-draft').fill('Reviewed slides. Blocker: waiting for feedback.');await page.evaluate(()=>submitReport());assert.match(await page.evaluate(()=>reports.at(-1).content),/waiting for feedback/);
 await page.evaluate(()=>goTo('surveys'));await page.getByRole('heading',{name:'Member status'}).waitFor();
 assert.equal(await page.locator('.survey-table tbody tr').count(),3);
 assert.equal(await page.getByRole('button',{name:'Mark as no survey',exact:true}).count(),0);
 await page.getByRole('button',{name:'Survey notifications, one pending survey'}).click();
 await page.getByRole('button',{name:'View today’s survey',exact:true}).click();
 const counts=await page.evaluate(()=>{
   const before=Date.now,original=toast,start=inboxSession.lastReminder;let count=0;
   try{toast=()=>count++;Date.now=()=>start+surveyReminderInterval-1;surveyInboxTick();const early=count;Date.now=()=>start+surveyReminderInterval;surveyInboxTick();surveyInboxTick();return [early,count];}finally{toast=original;Date.now=before;}
 });assert.deepEqual(counts,[0,1]);
 await page.getByRole('button',{name:'I have completed the survey'}).click();await page.getByRole('button',{name:'Undo my completion'}).waitFor();
 assert.equal(await page.locator('#survey-bell-dot').isVisible(),false);
 await page.getByRole('button',{name:'Undo my completion'}).click();await page.getByRole('button',{name:'I have completed the survey'}).waitFor();
 await page.locator('#survey-search').fill('Manager');assert.equal(await page.locator('.survey-table tbody tr').count(),1);
 await page.locator('#survey-search').fill('');await page.locator('#survey-filter').selectOption('pending');assert.equal(await page.locator('.survey-table tbody tr').count(),3);
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.evaluate(()=>{CU=members[2];renderSurveys();});assert.equal(await page.getByRole('button',{name:'Mark as no survey',exact:true}).count(),0);
 await page.evaluate(()=>{CU=members[0];renderSurveys();});await page.getByRole('button',{name:'Mark as no survey',exact:true}).click();
 await page.getByRole('heading',{name:'No college survey today',exact:true}).waitFor();await page.getByRole('button',{name:'Publish survey',exact:true}).click();
 await page.getByRole('heading',{name:'Member status'}).waitFor();await page.evaluate(()=>changeSurveyDate('2020-01-01'));
 await page.getByRole('heading',{name:'No survey published for this day',exact:true}).waitFor();
 await page.evaluate(()=>doLogout());assert.equal(await page.locator('#login-member-grid .member-login-btn').count(),1);
 await page.evaluate(()=>restoreDevice());assert.equal(await page.evaluate(()=>CU.id),2);
 const nativeCalls=await page.evaluate(async()=>{const calls=[];window.Capacitor={isNativePlatform:()=>true,Plugins:{SurveyNotifications:{consumeTap:async()=>({opened:true}),enable:async({member})=>calls.push(member),disable:async()=>calls.push('logout'),dismiss:async()=>{}}}};await enableSurveyNotifications();await doLogout();delete window.Capacitor;return calls;});assert.deepEqual(nativeCalls,['2','logout']);
 await page.evaluate(()=>restoreDevice());authorized=false;await page.evaluate(()=>checkCurrentDevice());
 assert.equal(await page.evaluate(()=>CU===null&&savedDevice()===null),true);assert.deepEqual(errors,[]);
 console.log('Browser checks passed for enrollment, persistent binding, reset, Android bridge, survey roles, reminders, history, search and mobile layout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});


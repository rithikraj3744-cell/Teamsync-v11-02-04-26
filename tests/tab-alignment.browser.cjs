const fs=require('fs'),p=require('path'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{const page=await b.newPage();await page.route('**/*',r=>r.abort());
const staticHtml=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'');
await page.setContent(staticHtml);
for(const f of ['styles.css','portal.css','workspace.css'])await page.addStyleTag({path:p.resolve(f)});
await page.addScriptTag({path:p.resolve('app.js')});
await page.evaluate(()=>{
 document.getElementById('net-loading').style.display='none';document.getElementById('app-shell').style.display='block';
 CU={id:41,name:'Sample member with a long display name',role:'member',dept:'IT',roll:'DEMO100',year:'2nd Year'};
 members=[CU,{...CU,id:42,name:'Second team member with a longer display name'}];
 const date=todayKey();domains=[{id:19,name:'Mobile Development with a longer project name',tlId:42,memberIds:[41],psName:'Sample project'}];
 dailyTasks=[{id:1,memberId:41,memberName:CU.name,domainId:19,text:'Prepare the TeamSync tasks overview with a long example title',assignedDate:date,dueDate:tomorrowKey(),status:'pending',assignedBy:'Sample Lead'}];
 messages=[{id:1,uid:41,uname:CU.name,time:'7:30 PM',text:'Sample long value '+ 'abcdefghijklmnopqrstuvwxyz'.repeat(9),pinned:false}];
 window.reloadData=async()=>{};window.processCarryOvers=async()=>{};
 buildNav();renderAnnounce();renderDepts();
});
await page.evaluate(()=>renderTasks());
for(const width of [320,390,768,1280]){
 await page.setViewportSize({width,height:850});
 for(const id of ['tasks','announce','depts']){
  await page.evaluate(i=>{document.querySelectorAll('.screen').forEach(e=>e.classList.toggle('active',e.id==='sc-'+i));},id);
  const stats=await page.evaluate(id=>{
   const root=document.getElementById('sc-'+id), els=root.querySelectorAll(id==='tasks'?'.task-stat-grid,.dt-task-item,.dt-domain-header':id==='announce'?'.chat-layout,.mbody,.cfoot,.msgcard':'.dg,.mr');
   return {missing:[...root.querySelectorAll('use')].map(x=>x.getAttribute('href')).filter(h=>!document.getElementById(h.slice(1))),bad:[...els].filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.className),title:root.querySelector('h2 use')?.getAttribute('href'),cols:getComputedStyle(document.querySelector('.task-stat-grid')).gridTemplateColumns.split(' ').length};
  },id);
  assert.deepEqual(stats.missing,[],'Missing icon in '+id);
  assert.deepEqual(stats.bad,[],width+'px overflow in '+id);
  assert.equal(stats.title,'#ui-'+({tasks:'list-checks',announce:'messages-square',depts:'network'}[id]));
  if(id==='tasks')assert.equal(stats.cols,width<=630?2:4);
 }
}
console.log('Task, chat and department icons and alignment passed at 320, 390, 768 and 1280 px.');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
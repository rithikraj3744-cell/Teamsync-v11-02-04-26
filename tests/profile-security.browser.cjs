const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{const p=await b.newPage();
await p.setContent('<div id="modal-member"><div id="modal-member-body"></div></div><div id="profile-body"></div>');
await p.addScriptTag({content:fs.readFileSync('app.js','utf8')});
const values=await p.evaluate(()=>{
 const harmless='<em data-fixture="literal">R&D</em>';
 window.enrollmentPanel=()=>''; window.performanceCardHTML=()=>'';window.buildMemberHistory=()=>'';window.hasElevatedAccess=()=>false;
 CU={id:41,role:'member',name:'Profile check',dept:'IT',email:harmless,dream:harmless,targetRole:harmless,dreamWhy:harmless,skills:[harmless],courses:[{name:harmless,status:'ongoing'}],projectList:[harmless]};
 members=[CU];openMemberDetail(CU.id);renderProfile();
 return {literal:harmless,injected:document.querySelectorAll('[data-fixture]').length,details:document.getElementById('modal-member-body').textContent,course:document.querySelector('#p-crows input').value,project:document.querySelector('#p-proj-list input').value,skills:document.querySelector('#p-sw .tc').textContent};
});
assert.equal(values.injected,0);assert.ok(values.details.includes(values.literal));assert.ok(values.skills.includes(values.literal));assert.equal(values.project,values.literal);assert.equal(values.course,values.literal);
console.log('Member details and profile editor preserve inert HTML-shaped input as text.');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1;});
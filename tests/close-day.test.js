const test=require('node:test'), assert=require('node:assert/strict');
const {generateKeyPairSync,sign}=require('node:crypto');
const {trustedSchedule}=require('../lib/schedule-identity');
const {currentCloseDaySlot,sendCloseDayReminders}=require('../lib/close-day');
const nowAt=time=>Date.parse('2026-12-16T'+time+'+05:30');
test('IST window permits exactly six ten-minute reminder slots',()=>{
  assert.equal(currentCloseDaySlot(nowAt('16:29:59')),null);
  for(let i=0;i<6;i++){
    const h=i<3?'16':'17', m=['30','40','50','00','10','20'][i];
    assert.equal(currentCloseDaySlot(nowAt(h+':'+m+':00')).index,i);
  }
  assert.equal(currentCloseDaySlot(nowAt('17:30:00')),null);
});
test('One published roster is checked, completed members are skipped and notification keys are stable',async()=>{
 const rows=new Map([['dailySurveys/2026-12-16_close_day',{state:'active',roster:[{id:'1'},{id:'2'},{id:'2'}]}],['surveyCompletions/2026-12-16_1_close_day',{closeDayCompleted:true}]]);
 const db={collection:c=>({doc:id=>({get:async()=>({data:()=>rows.get(c+'/'+id)})})})};
 const delivered=[];
 const push=async(db,auth,msg,id,a)=>{delivered.push({id,...a});return {sent:1};};
 assert.equal((await sendCloseDayReminders(db,null,null,nowAt('16:29:00'),push)).sent,0);
 assert.equal((await sendCloseDayReminders(db,null,null,nowAt('16:31:00'),push)).sent,1);
 assert.equal(delivered[0].id,'2');
 assert.equal(delivered[0].key,'close-day-2026-12-16-0');
 assert.equal((await sendCloseDayReminders(db,null,null,nowAt('17:29:00'),push)).sent,1);
 assert.equal(delivered[1].ttl,60000);
 rows.set('surveyCompletions/2026-12-16_2_close_day',{closeDayCompleted:true});
 assert.equal((await sendCloseDayReminders(db,null,null,nowAt('17:29:00'),push)).sent,0);
});
test('Schedule authorizes only the expected repository, workflow, audience and events',async()=>{
  const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const jwk={...publicKey.export({format:'jwk'}),kid:'test'};
  const options={now:100000,fetchKeys:async()=>({ok:true,json:async()=>({keys:[jwk]})})};
  const repo='rithikraj3744-cell/Teamsync-v11-02-04-26';
  const claims={iat:99999,exp:100100,iss:'https://token.actions.githubusercontent.com',aud:'https://teamsyncv11.vercel.app/api/survey-reminders?mode=close-day',repository:repo,repository_id:'1199436723',ref:'refs/heads/main',workflow_ref:repo+'/.github/workflows/close-day.yml@refs/heads/main',event_name:'schedule'};
  const token=(payload)=>{const p=[{alg:'RS256',kid:'test'},payload].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');return 'Bearer '+p+'.'+sign('RSA-SHA256',Buffer.from(p),privateKey).toString('base64url');};
  assert.equal(await trustedSchedule(token(claims),options),'schedule');
  assert.equal(await trustedSchedule(token({...claims,event_name:'workflow_dispatch'}),options),'workflow_dispatch');
  for(const changes of [{repository_id:'0'},{aud:'different'},{event_name:'pull_request'},{ref:'refs/heads/other'},{exp:1}]) assert.equal(await trustedSchedule(token({...claims,...changes}),options),null);
  assert.equal(await trustedSchedule('',options),null);
});

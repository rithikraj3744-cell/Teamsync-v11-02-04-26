const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runSurveyReminders,collegeDate,INTERVAL_MS}=require('../lib/survey-reminders');
function fixture(){
 const now=Date.parse('2026-12-09T10:00:00+05:30'), date=collegeDate(now),data=new Map();
 data.set('dailySurveys/'+date,{state:'active',deadline:now+4*INTERVAL_MS,title:'Daily survey',roster:[{id:'1'},{id:'2'},{id:'3'}]});
 for(const id of ['1','2'])data.set('fcmTokens/'+id,{token:'token-'+id});
 data.set('surveyCompletions/'+date+'_2',{completed:true});
 const ref=key=>({get:async()=>({exists:data.has(key),data:()=>data.get(key)}),set:async(value,options)=>data.set(key,options?.merge?{...data.get(key),...value}:value)});
 const db={collection:name=>({doc:id=>ref(name+'/'+id)}),runTransaction:fn=>fn({get:r=>r.get(),set:(r,d)=>r.set(d)})};
 const deliveries=[];const messaging={send:async msg=>deliveries.push(msg)};
 return {now,date,data,db,messaging,deliveries,portalURL:'https://example.com'};
}
test('pending members only; completed and missing tokens are skipped',async()=>{const f=fixture();const r=await runSurveyReminders(f);assert.equal(r.sent,1);assert.equal(r.missingTokens,1);assert.equal(f.deliveries[0].token,'token-1');});
test('repeated invocation is suppressed until 30 minutes',async()=>{const f=fixture();await runSurveyReminders(f);assert.equal((await runSurveyReminders({...f,now:f.now+INTERVAL_MS-1})).sent,0);assert.equal((await runSurveyReminders({...f,now:f.now+INTERVAL_MS})).sent,1);});
test('completion stops later reminders',async()=>{const f=fixture();await runSurveyReminders(f);f.data.set('surveyCompletions/'+f.date+'_1',{completed:true});assert.equal((await runSurveyReminders({...f,now:f.now+INTERVAL_MS})).sent,0);});
test('no-survey and unpublished days never notify',async()=>{for(const state of ['none','missing']){const f=fixture();const key='dailySurveys/'+f.date;if(state==='missing')f.data.delete(key);else if(state==='expired')f.data.get(key).deadline=f.now;else f.data.get(key).state='none';assert.equal((await runSurveyReminders(f)).sent,0);}});
test('failed push retries on next interval',async()=>{const f=fixture();f.messaging.send=async()=>{throw {code:'messaging/unavailable'}};assert.equal((await runSurveyReminders(f)).failed,1);assert.equal((await runSurveyReminders(f)).failed,0);assert.equal((await runSurveyReminders({...f,now:f.now+INTERVAL_MS})).failed,1);});
test('college date crosses midnight at IST rather than UTC',()=>assert.equal(collegeDate(Date.parse('2026-12-08T19:00:00Z')),'2026-12-09'));
test('scheduler rejects missing credentials',async()=>{const handler=require('../api/survey-reminders');let status;const res={setHeader(){},status(v){status=v;return this},json(){}};await handler({method:'GET',headers:{}},res);assert.equal(status,401);});

test('overdue members still receive reminders until they complete',async()=>{const f=fixture();f.data.get('dailySurveys/'+f.date).deadline=f.now-1;assert.equal((await runSurveyReminders(f)).sent,1);});

const test=require('node:test'),assert=require('node:assert/strict');
const {surveyAction}=require('../lib/survey-status');
const {validateTiming,managerTiming,promoteScheduled,reminderSlot,sendTimingReminders}=require('../lib/checkin-timing');
const date='2026-12-16', at=t=>Date.parse(date+'T'+t+':00+05:30');
const close={action:'survey-save-timing',kind:'close-day',publishTime:'16:30',deadlineTime:'17:30',reminderStart:'16:30',reminderEnd:'17:30',reminderInterval:10,date};
function fixture(){
 const rows=new Map([['members/1',{role:'manager',name:'Manager'}],['members/2',{role:'member',name:'Member'}]]);
 const snap=k=>({id:k.split('/').at(-1),exists:rows.has(k),data:()=>rows.get(k)});
 const refs=k=>({get:async()=>snap(k),set:async(v,o)=>rows.set(k,o?.merge?{...rows.get(k),...v}:v)});
 const db={collection:c=>({doc:id=>refs(c+'/'+id),get:async()=>({docs:[...rows.keys()].filter(k=>k.startsWith(c+'/')).map(snap)})}),
 runTransaction:cb=>cb({get:r=>r.get(),set:(r,v,o)=>r.set(v,o)})};
 return {db,rows};
}
test('Team Manager alone can configure either schedule; nothing is published ahead of time',async()=>{
 const {db,rows}=fixture();
 for(const action of ['survey-timing','survey-save-timing'])assert.equal((await surveyAction(db,'2',{...close,action},at('15:30'))).status,403);
 const result=await surveyAction(db,'1',close,at('15:30'));
 assert.deepEqual(result,{saved:true,state:'scheduled'});
 assert.equal(rows.has('dailySurveys/'+date+'_close_day'),false);
 assert.equal((await surveyAction(db,'1',{action:'survey-timing',date},at('15:31'))).scheduled['close-day'].publishAt,at('16:30'));
 assert.equal(await promoteScheduled(db,date,'close-day',at('16:29')),false);
 assert.equal(await promoteScheduled(db,date,'close-day',at('16:30')),true);
 assert.equal(await promoteScheduled(db,date,'close-day',at('16:31')),false);
 const row=rows.get('dailySurveys/'+date+'_close_day');
 assert.equal(row.deadline,at('17:30'));assert.equal(row.roster.length,2);
 rows.set('surveyCompletions/'+date+'_2_close_day',{closeDayCompleted:true});
 assert.deepEqual(await managerTiming(db,'1',date,{...close,deadlineTime:'18:00',reminderEnd:'17:55'},at('17:00')),{saved:true,state:'active'});
 assert.equal(rows.get('dailySurveys/'+date+'_close_day').deadline,at('18:00'));
 assert.equal(rows.get('surveyCompletions/'+date+'_2_close_day').closeDayCompleted,true);
});
test('Default survey deadline is supported and invalid reminder timing is rejected',()=>{
 const survey={...close,kind:'survey',title:'Daily survey',publishTime:'16:00',deadlineTime:'22:00',reminderStart:'',reminderEnd:'',reminderInterval:30};
 assert.match(validateTiming(date,'survey',survey,null,at('15:00')).url,/com\.ps_student/);
 assert.deepEqual(validateTiming(date,'survey',survey,null,at('15:00')).reminders,{start:at('16:00'),end:at('22:00'),interval:30});
 for(const changes of [{reminderInterval:3},{reminderStart:'15:55'},{reminderEnd:'22:05'},{deadlineTime:'25:00'}])
  assert.equal(validateTiming(date,'survey',{...survey,...changes},null,at('15:00')).status,400);
});
test('Scheduled sends respect configured windows, interval keys and per-member completion',async()=>{
 const {db,rows}=fixture();
 await managerTiming(db,'1',date,close,at('15:00'));
 rows.set('surveyCompletions/'+date+'_2_close_day',{closeDayCompleted:true});
 const sent=[];
 const push=async(_db,_auth,_messaging,id,a)=>{sent.push({id,key:a.key,ttl:a.ttl});return {sent:1};};
 assert.equal((await sendTimingReminders(db,null,null,at('16:29'),push)).sent,0);
 assert.equal((await sendTimingReminders(db,null,null,at('16:30'),push)).published,1);
 const row=rows.get('dailySurveys/'+date+'_close_day');
 assert.equal(reminderSlot(row,date,'close-day',at('16:30')).key,reminderSlot(row,date,'close-day',at('16:35')).key);
 assert.notEqual(reminderSlot(row,date,'close-day',at('16:30')).key,reminderSlot(row,date,'close-day',at('16:40')).key);
 assert.equal((await sendTimingReminders(db,null,null,at('17:30'),push)).sent,0);
 assert.deepEqual(sent.map(r=>r.id),['1']);
 assert.equal(sent[0].ttl,600000);
});

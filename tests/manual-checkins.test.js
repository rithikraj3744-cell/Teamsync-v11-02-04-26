const test=require('node:test'),assert=require('node:assert/strict');
const {surveyAction}=require('../lib/survey-status');
const {deliverCheckin,reminderSlot}=require('../lib/checkin-timing');
function fixture(){
 const rows=new Map([['members/1',{role:'manager',name:'Manager'}],['members/2',{role:'member',name:'Member'}]]);
 const snap=k=>({id:k.split('/').at(-1),exists:rows.has(k),data:()=>rows.get(k)});
 const ref=k=>({get:async()=>snap(k),set:async(v,o)=>rows.set(k,o?.merge?{...rows.get(k),...v}:v)});
 const db={collection:c=>({doc:id=>ref(c+'/'+id),get:async()=>({docs:[...rows.keys()].filter(k=>k.startsWith(c+'/')).map(snap)})}),
 runTransaction:cb=>cb({get:r=>r.get(),set:(r,v,o)=>r.set(v,o)})};
 return {db,rows};
}
const d='2026-12-16', tomorrow='2026-12-17';
const at=(date,hhmm)=>Date.parse(date+'T'+hhmm+':00+05:30');
test('Manager defaults persist across days without publishing; both Publish actions open reminders immediately',async()=>{
 const {db,rows}=fixture();
 const save={action:'survey-save-defaults',kind:'close-day',date:d,deadlineTime:'19:30',reminderStop:'19:20',interval:15};
 for(const action of ['survey-save-defaults','survey-publish-now'])assert.equal((await surveyAction(db,'2',{...save,action},at(d,'18:00'))).status,403);
 assert.deepEqual(await surveyAction(db,'1',save,at(d,'18:00')),{saved:true,preferences:{title:'PCDP Close Day',deadlineTime:'19:30',reminderStop:'19:20',interval:15}});
 assert.equal(rows.has('dailySurveys/'+d+'_close_day'),false);
 const next=await surveyAction(db,'1',{action:'survey-timing',date:tomorrow},at(d,'18:00'));
 assert.equal(next.preferences['close-day'].deadlineTime,'19:30');
 assert.equal(next.preferences.survey.deadlineTime,'22:00');
 assert.equal((await surveyAction(db,'1',{action:'survey-publish-now',kind:'close-day',date:tomorrow},at(d,'18:01'))).status,400);
 const publish={action:'survey-publish-now',kind:'close-day',date:tomorrow};
 const now=at(tomorrow,'17:05');
 assert.deepEqual(await surveyAction(db,'1',publish,now),{saved:true,state:'active',notificationsOpen:true});
 const checkin=rows.get('dailySurveys/'+tomorrow+'_close_day');
 assert.equal(checkin.reminders.start,now);
 assert.equal(checkin.deadline,at(tomorrow,'19:30'));
 assert.equal(checkin.reminders.end,at(tomorrow,'19:20'));
 assert.equal(checkin.reminders.interval,15);
 assert.equal((await surveyAction(db,'1',publish,now+1000)).status,409);
 const hit=[];
 rows.set('surveyCompletions/'+tomorrow+'_1_close_day',{closeDayCompleted:true});
 await deliverCheckin(db,null,null,tomorrow,'close-day',now,async(...args)=>{hit.push(args.slice(3));return {sent:1};});
 assert.equal(hit.length,1);assert.equal(hit[0][0],'2');
 assert.equal(hit[0][1].key,reminderSlot(checkin,tomorrow,'close-day',at(tomorrow,'17:10')).key);
 assert.equal((await surveyAction(db,'1',{...publish,kind:'survey'},at(tomorrow,'16:00'))).notificationsOpen,true);
 assert.equal(rows.get('dailySurveys/'+tomorrow).deadline,at(tomorrow,'22:00'));
});
test('Publishing after the reminder stop still opens reporting, without sending late reminders',async()=>{
 const {db,rows}=fixture();
 const result=await surveyAction(db,'1',{action:'survey-publish-now',kind:'close-day',date:d},at(d,'18:01'));
 assert.deepEqual(result,{saved:true,state:'active',notificationsOpen:false});
 assert.equal(rows.get('dailySurveys/'+d+'_close_day').deadline,at(d,'17:30'));
 assert.equal((await deliverCheckin(db,null,null,d,'close-day',at(d,'18:02'),()=>{throw Error('should not send');})).sent,0);
});

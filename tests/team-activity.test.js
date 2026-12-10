const test=require('node:test'),assert=require('node:assert/strict');
const {teamActivity}=require('../team-activity');
test('only outstanding personal assignments get deadline alerts, routine chat is grouped by college day',()=>{
 const now=Date.parse('2026-12-10T19:00:00+05:30');
 const task={memberId:2,status:'pending',id:now-11*60000,dueDate:'2026-12-10',text:'Review slides'};
 const chat=[{uid:1,id:now-500,text:'Please review',mentions:[2]},{uid:1,id:now-86400000,text:'Team update'}];
 assert.deepEqual(teamActivity('2',[{...task,id:now-90000}],[],now).map(a=>a.key),['task-'+(now-90000)]);
 const alerts=teamActivity('2',[task,{...task,status:'submitted'},{...task,memberId:1}],chat,now);
 assert.deepEqual(alerts.map(a=>a.key),['due-'+task.id,'message-'+chat[0].id,'digest-2026-12-10']);
 assert.equal(teamActivity('2',[{...task,dueDate:'2026-12-11'}],[],now)[0].title,'New task assignment');
});

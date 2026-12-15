const test=require('node:test'),assert=require('node:assert/strict');
const {surveyAction}=require('../lib/survey-status');
const date='2026-12-15', now=Date.parse(date+'T18:00:00+05:30');
function fixture(){
 const rows=new Map([['1','manager'],['2','captain'],['3','member'],['4','team_leader'],['5','strategist'],['6','vice']].map(([id,role])=>['members/'+id,{id,role,name:id==='3'?'  =SUM(1,2)':'Person '+id,roll:'R'+id,dept:'IT'}]));
 const snap=k=>({id:k.split('/').at(-1),exists:rows.has(k),data:()=>rows.get(k)});
 const ref=k=>({get:async()=>snap(k),set:async(v,o)=>rows.set(k,o?.merge?{...rows.get(k),...v}:v)});
 const docs=(c,filter=()=>true)=>({docs:[...rows.keys()].filter(k=>k.startsWith(c+'/')&&filter(rows.get(k))).map(snap)});
 const db={collection:c=>({doc:id=>ref(c+'/'+id),get:async()=>docs(c),where:(f,_,v)=>({get:async()=>docs(c,row=>row[f]===v)})}),runTransaction:cb=>cb({get:r=>r.get(),set:(r,v,o)=>r.set(v,o)})};
 return {rows, action:(id,action,extra={})=>surveyAction(db,id,{date,action,...extra},now)};
}
test('Only the Team Manager can publish and mark no survey',async()=>{
 const {rows,action}=fixture(), input={title:'Daily survey',url:'https://ps.bitsathy.ac.in/dashboard',deadline:now+3600000};
 for(const id of ['2','3','4','5','6']){
   assert.equal((await action(id,'survey-publish',input)).status,403);
   assert.equal((await action(id,'survey-none')).status,403);
 }
 assert.equal((await action('1','survey-publish',{...input,date:'2026-02-30'})).status,400);
 assert.deepEqual(await action('1','survey-publish',input),{saved:true});
 assert.equal(rows.get('dailySurveys/'+date).roster.length,6);
 assert.equal((await action('1','survey-publish',input)).status,409);
 assert.deepEqual(await action('1','survey-none'),{saved:true});
});
test('Close Day stays independent of survey completion; CSV is leader-only',async()=>{
 const {rows,action}=fixture();
 await action('1','survey-publish',{title:'Test',url:'https://example.test',deadline:now+3600000});
 assert.equal((await action('3','survey-close-day',{completed:true})).status,403);
 assert.equal((await action('2','survey-publish-close-day')).status,403);
 assert.deepEqual(await action('1','survey-publish-close-day'),{saved:true});
 assert.equal(rows.get('dailySurveys/'+date+'_close_day').deadline,Date.parse(date+'T17:30:00+05:30'));
 assert.deepEqual(await action('3','survey-close-day',{completed:true,memberId:'2'}),{saved:true});
 assert.equal(rows.get('surveyCompletions/'+date+'_3_close_day').closeDayCompleted,true);
 assert.equal(rows.has('surveyCompletions/'+date+'_2_close_day'),false);
 assert.equal(rows.has('surveyCompletions/'+date+'_3'),false);
 assert.match((await action('1','survey-export')).csv,/"Completed","[^"]+:/);
 await action('3','survey-complete',{completed:true});
 await action('3','survey-complete',{completed:false});
 assert.equal(rows.get('surveyCompletions/'+date+'_3_close_day').closeDayCompleted,true);
 for(const id of ['3','5']) assert.equal((await action(id,'survey-export')).status,403);
 for(const id of ['1','2','4','6']){
   const {csv}=await action(id,'survey-export');
   assert.match(csv,/PCDP Close Day/);assert.match(csv,/"Completed"/);assert.match(csv,/ "'|"'  =SUM/);
 }
 await action('3','survey-close-day',{completed:false});
 assert.equal(rows.get('surveyCompletions/'+date+'_3_close_day').closeDayCompletedAt,null);
});


const {teamActivity}=require('../team-activity');
const rows=snapshot=>snapshot.docs.map(doc=>doc.data());
async function recentTeamChat(db,now){
  return rows(await db.collection('messages').where('id','>=',now-2*86400000).get());
}
async function memberActivity(db,member,now,chat){
  const ids=[String(member)];
  if(Number.isSafeInteger(Number(member)))ids.push(Number(member));
  const tasks=rows(await db.collection('dailyTasks').where('memberId','in',ids).get());
  const requests=rows(await db.collection('dailyTasks').where('helpRecipient','==',String(member)).get());
  const roadmaps=rows(await db.collection('roadmaps').where('forId','in',ids).get());
  return teamActivity(member,[...new Map([...tasks,...requests].map(t=>[String(t.id),t])).values()],chat,now,roadmaps);
}
async function pendingSurvey(db,member,now){
  const date=require('./survey-reminders').collegeDate(now);
  const survey=(await db.collection('dailySurveys').doc(date).get()).data();
  if(survey?.state!=='active'||survey.reminders||!(survey.roster||[]).some(x=>String(x.id)===String(member)))return null;
  const completion=(await db.collection('surveyCompletions').doc(date+'_'+encodeURIComponent(member)).get()).data();
  return completion?.completed?null:{date,title:String(survey.title||'Daily survey')};
}
module.exports={memberActivity,recentTeamChat,pendingSurvey};

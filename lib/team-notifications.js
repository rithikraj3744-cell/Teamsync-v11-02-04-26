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
  return teamActivity(member,[...new Map([...tasks,...requests].map(t=>[String(t.id),t])).values()],chat,now);
}
async function sendScheduledActivity(db,messaging,portalURL){
  const now=Date.now();
  const tokens=await db.collection('fcmTokens').get();
  const chat=await recentTeamChat(db,now);
  let sent=0;
  for(const doc of tokens.docs){
    const token=doc.data().token;
    if(!token)continue;
    const alerts=await memberActivity(db,doc.id,now,chat);
    for(const a of alerts.filter(a=>/^(due|digest)-/.test(a.key))){
      const ref=db.collection('activityReceipts').doc(doc.id+'_'+a.key);
      const claimed=await db.runTransaction(async tx=>{
        const receipt=await tx.get(ref);
        if(receipt.exists && (receipt.data().sent || now-receipt.data().attempt<600000))return false;
        tx.set(ref,{attempt:now});return true;
      });
      if(!claimed)continue;
      await messaging.send({token,notification:{title:a.title,body:a.body},data:{type:a.screen},webpush:{fcmOptions:{link:portalURL+'/?open='+a.screen},notification:{tag:a.key}}});
      await ref.set({sent:true},{merge:true});sent++;
    }
  }
  return sent;
}
module.exports={memberActivity,recentTeamChat,sendScheduledActivity};

/* Numeric message and assignment IDs are creation timestamps in this project. */
function teamActivity(member, tasks, chat, now = Date.now(), roadmaps = []) {
  const recent = now - 86400000;
  const alerts = [];
  const me = String(member);
  for (const task of tasks) {
    if (['pending','overdue_pending'].includes(task.status) && String(task.helpRecipient)===me && task.helpRequest && !task.helpReply){
      alerts.push({key:'help-'+task.id+'-'+task.helpAt,title:task.memberName+' needs help',body:task.helpRequest,screen:'tasks'});
    }
    if(String(task.memberId)===me && task.helpReply && task.helpReplyAt>=recent){
      alerts.push({key:'help-reply-'+task.id+'-'+task.helpReplyAt,title:'Your lead replied',body:task.helpReply,screen:'tasks'});
    }
    if (String(task.memberId) !== me || task.status !== 'pending') continue;
    const due = Date.parse(task.dueDate + 'T20:00:00+05:30');
    if (due > now && due - now <= 2 * 3600000 && +task.id <= now-10*60000) {
      alerts.push({key:'due-' + task.id, title:'Task due by 8 PM IST', body:task.text, screen:'tasks'});
    } else if (+task.id >= recent) {
      alerts.push({key:'task-' + task.id, title:'New task assignment', body:task.text, screen:'tasks'});
    }
  }
  const day = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
  const midnight = Date.parse(day+'T00:00:00+05:30');
  let routine = 0;
  for (const msg of chat) {
    if (String(msg.uid) === me) continue;
    const direct = (msg.mentions || []).some(id=>String(id)===me) || String(msg.replyMember)===me;
    if (+msg.id >= (direct?recent:Math.max(recent,midnight))) alerts.push({key:'message-'+msg.id,title:'Team chat · '+msg.uname,body:msg.text,screen:'announce',createdAt:Number(msg.id)});
    if (!direct && +msg.id >= midnight-86400000 && +msg.id < midnight) routine++;
  }
  if (routine) alerts.push({key:'digest-'+day,title:'Daily team digest',body:routine+' team chat update'+(routine===1?'':'s')+' yesterday.',screen:'announce'});
  for(const rm of roadmaps)if(String(rm.forId)===me&&+rm.id>=recent){alerts.push({key:'roadmap-'+rm.id,title:'New roadmap',body:rm.title,screen:'roadmap',createdAt:Number(rm.id)});}
  return alerts;
}
if(typeof module!=='undefined') module.exports={teamActivity};

// Today's reminder stays live even when the member is viewing survey history.
const surveyReminderInterval = 30 * 60 * 1000;
let inboxSession = null;
let inboxTimer = null;

function openSurveyInbox() {
  void refreshSurveyPermission();
  paintTeamActivity();
  surveyInboxTick();
  document.getElementById('survey-inbox').showModal();
}

function paintInbox(text, pending = false) {
  const view = document.getElementById('inbox-view-survey');
  if (!pending && !view.hidden) androidSurveyPlugin()?.dismiss().catch(console.warn);
  view.hidden = !pending;
  if (inboxSession) inboxSession.surveyNotice = text;
  refreshInboxStatus();
}

function refreshInboxStatus(alerts = CU && inboxSession ? currentTeamActivity() : []) {
  const surveyNotice = inboxSession?.surveyNotice;
  const pending = !document.getElementById('inbox-view-survey').hidden;
  const count = alerts.length + Number(pending);
  const status = document.getElementById('survey-inbox-status');
  status.textContent = pending ? surveyNotice : alerts.length ? '' : (
    surveyNotice === undefined ? 'Checking for notifications…' :
    inboxSession?.failed ? 'Could not check for all notifications. Refresh to try again.' :
    'No new notifications.'
  );
  status.hidden = !status.textContent;
  document.getElementById('survey-bell-dot').hidden = !count;
  document.getElementById('survey-bell').setAttribute('aria-label', count
    ? 'Team notifications, ' + count + (count === 1 ? ' update' : ' updates') : 'Team notifications');
}

function stopSurveyInbox() {
  const previous = inboxSession;
  inboxSession = null;
  previous?.subscriptions.forEach(unsubscribe => unsubscribe());
  clearInterval(inboxTimer);
  document.removeEventListener('visibilitychange', surveyInboxTick);
  document.getElementById('survey-inbox').close();
  paintInbox();
}

function startSurveyInbox() {
  stopSurveyInbox();
  if (!CU) return;
  const member = String(CU.id);
  const day = surveyToday();
  const session = { member, day, survey: undefined, completed: undefined, subscriptions: [], lastReminder: 0 };
  inboxSession = session;
  function watch(reference, update) {
    const unsubscribe = reference.onSnapshot(snapshot => {
      if (inboxSession !== session) return;
      update(snapshot.exists ? snapshot.data() : null);
      surveyInboxTick();
    }, () => {
      if (inboxSession !== session) return;
      session.failed = true;
      paintInbox('');
    });
    session.subscriptions.push(unsubscribe);
  }
  watch(db().collection('dailySurveys').doc(day), value => { session.survey = value; });
  watch(db().collection('surveyCompletions').doc(day + '_' + encodeURIComponent(member)), value => {
    session.completed = Boolean(value?.completed);
  });
  session.subscriptions.push(db().collection('dailySurveys').doc(day+'_close_day').onSnapshot(snap=>{
    if(inboxSession!==session)return;
    session.closeDay=snap.data();surveyInboxTick();
  },()=>{}));
  session.subscriptions.push(db().collection('surveyCompletions').doc(day+'_'+encodeURIComponent(member)+'_close_day').onSnapshot(snap=>{
    if(inboxSession!==session)return;
    session.closeDone=!!snap.data()?.closeDayCompleted;surveyInboxTick();
  },()=>{}));
  session.taskGroups=new Map();
  session.notified=new Set();
  try {session.notified=new Set(JSON.parse(localStorage.getItem('team-alerts.'+member)) || []);} catch {}
  for(const id of new Set([member,Number(member)])){
    session.subscriptions.push(db().collection('dailyTasks').where('memberId','==',id).onSnapshot(snap=>{
      if(session!==inboxSession)return;
      session.taskGroups.set(id,snap.docs.map(d=>d.data()));
      updateTeamAlerts();
    },console.warn));
  }
  session.subscriptions.push(db().collection('dailyTasks').where('helpRecipient','==',member).onSnapshot(snap=>{
    if(session!==inboxSession)return;
    session.taskGroups.set('help',snap.docs.map(d=>d.data()));
    updateTeamAlerts();
  },console.warn));
  inboxTimer = setInterval(()=>{surveyInboxTick();updateTeamAlerts();}, 15000);
  document.addEventListener('visibilitychange', surveyInboxTick);
}

function visibleTimingReminder(session,kind,item,schedule){
  if(document.hidden||androidSurveyPlugin()||item?.state!=='active'||!item.roster?.some(m=>String(m.id)===session.member)||!schedule)return;
  const now=Date.now(),start=schedule.start,end=Math.min(schedule.end,item.deadline||schedule.end);
  if(!Number.isFinite(start)||!Number.isFinite(end)||!Number.isInteger(schedule.interval)||schedule.interval<5||now<start||now>=end)return;
  const slot=Math.floor((now-start)/(schedule.interval*60000));
  const key='teamsync.timing.'+session.member+'.'+kind, value=session.day+'.'+schedule.start+'.'+slot;
  session.visibleSlots||={};
  if(session.visibleSlots[kind]===value)return;
  try{if(localStorage.getItem(key)===value)return;localStorage.setItem(key,value);}catch{}
  session.visibleSlots[kind]=value;
  toast(kind==='close-day'?'PCDP Close Day reminder. Open Surveys to check in.':'Survey reminder: '+item.title+'. Open Surveys to check in.');
}
function surveyInboxTick() {
  const session = inboxSession;
  if (!CU || !session || String(CU.id) !== session.member) return;
  if (surveyToday() !== session.day) return startSurveyInbox();
  if(session.closeDone===false&&session.closeDay){
    const fallback={start:Date.parse(session.day+'T16:30:00+05:30'),end:Date.parse(session.day+'T17:30:00+05:30'),interval:10};
    visibleTimingReminder(session,'close-day',session.closeDay,session.closeDay.reminders||fallback);
  }
  if (session.failed || session.survey === undefined || session.completed === undefined) return;
  const survey = session.survey;
  if (survey?.state !== 'active') return paintInbox('');
  if (!survey.roster?.some(member => String(member.id) === session.member)) {
    return paintInbox('');
  }
  if (session.completed) return paintInbox('');
  paintInbox(`${survey.title} is waiting for your completion. Due at ${surveyTime(survey.deadline)} IST.`, true);
  if(survey.reminders){visibleTimingReminder(session,'survey',survey,survey.reminders);return;}
  if (document.hidden) return;

  const key = 'teamsync.surveyReminder.' + session.member;
  let lastReminder = session.lastReminder;
  try {
    const previous = JSON.parse(localStorage.getItem(key));
    if (previous?.day === session.day) lastReminder = Math.max(lastReminder, previous.time);
  } catch { /* In private browsing, use the timestamp for this session. */ }
  const now = Date.now();
  if (now - lastReminder < surveyReminderInterval) return;
  session.lastReminder = now;
  try { localStorage.setItem(key, JSON.stringify({day: session.day, time: now})); } catch {}
  if(!androidSurveyPlugin())toast('Survey reminder: ' + survey.title + '. Open the notification bell to check in.');
}
function currentTeamActivity(){
  const groups=inboxSession?.taskGroups;
  return teamActivity(CU.id,groups?.size ? [...new Map([...groups.values()].flat().map(t=>[String(t.id),t])).values()] : dailyTasks,messages,Date.now(),roadmaps);
}
function updateTeamAlerts(){
  const session=inboxSession;
  if(!CU || !session?.notified)return;
  const alerts=currentTeamActivity();
  refreshInboxStatus(alerts);
  if(document.hidden)return;
  const fresh=[...new Map(alerts.filter(a=>!session.notified.has(a.key)).map(a=>[a.key,a])).values()];
  if(fresh.length) {
    for(const a of fresh)session.notified.add(a.key);
    try {localStorage.setItem('team-alerts.'+session.member,JSON.stringify([...session.notified].slice(-400)));}catch{}
    if(!androidSurveyPlugin())toast(fresh.length===1?fresh[0].title+' · '+fresh[0].body:fresh.length+' new team updates. Open the notification bell.');
  }
  if(document.getElementById('survey-inbox').open)paintTeamActivity(alerts);
}
function paintTeamActivity(alerts = CU ? currentTeamActivity() : []) {
  const host=document.getElementById('team-alerts');
  host.replaceChildren();
  if(!CU)return;
  refreshInboxStatus(alerts);
  for(const a of alerts){
    const button=document.createElement('button');
    button.className='btn btn-s';
    button.textContent=a.title+' · '+a.body;
    button.onclick=()=>{document.getElementById('survey-inbox').close();goTo(a.screen)};
    host.append(button);
  }
}

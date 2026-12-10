// Today's reminder stays live even when the member is viewing survey history.
const surveyReminderInterval = 30 * 60 * 1000;
let inboxSession = null;
let inboxTimer = null;

function openSurveyInbox() {
  paintTeamActivity();
  surveyInboxTick();
  document.getElementById('survey-inbox').showModal();
}

function paintInbox(text, pending = false) {
  document.getElementById('survey-inbox-status').textContent = text;
  const dot = document.getElementById('survey-bell-dot');
  if (!pending && !dot.hidden) androidSurveyPlugin()?.dismiss().catch(console.warn);
  dot.hidden = !pending;
  document.getElementById('inbox-view-survey').hidden = !pending;
  document.getElementById('survey-bell').setAttribute('aria-label', pending
    ? 'Survey notifications, one pending survey' : 'Survey notifications');
}

function stopSurveyInbox() {
  const previous = inboxSession;
  inboxSession = null;
  previous?.subscriptions.forEach(unsubscribe => unsubscribe());
  clearInterval(inboxTimer);
  document.removeEventListener('visibilitychange', surveyInboxTick);
  document.getElementById('survey-inbox').close();
  paintInbox('Checking today’s survey…');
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
      paintInbox('Survey reminders could not sync. Refresh the portal to reconnect.');
    });
    session.subscriptions.push(unsubscribe);
  }
  watch(db().collection('dailySurveys').doc(day), value => { session.survey = value; });
  watch(db().collection('surveyCompletions').doc(day + '_' + encodeURIComponent(member)), value => {
    session.completed = Boolean(value?.completed);
  });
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

function surveyInboxTick() {
  const session = inboxSession;
  if (!CU || !session || String(CU.id) !== session.member) return;
  if (surveyToday() !== session.day) return startSurveyInbox();
  if (session.failed || session.survey === undefined || session.completed === undefined) return;
  const survey = session.survey;
  if (survey?.state !== 'active') return paintInbox('There is no active survey today.');
  if (!survey.roster?.some(member => String(member.id) === session.member)) {
    return paintInbox('You have no assigned survey today.');
  }
  if (session.completed) return paintInbox('You marked today’s survey complete.');
  paintInbox(`${survey.title} is waiting for your completion. Due at ${surveyTime(survey.deadline)} IST.`, true);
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
  toast('Survey reminder: ' + survey.title + '. Open the notification bell to check in.');
}
function currentTeamActivity(){
  const groups=inboxSession?.taskGroups;
  return teamActivity(CU.id,groups?.size ? [...new Map([...groups.values()].flat().map(t=>[String(t.id),t])).values()] : dailyTasks,messages);
}
function updateTeamAlerts(){
  const session=inboxSession;
  if(!CU || !session?.notified || document.hidden)return;
  const alerts=currentTeamActivity();
  const fresh=alerts.filter(a=>!session.notified.has(a.key));
  if(fresh.length) {
    for(const a of fresh)session.notified.add(a.key);
    try {localStorage.setItem('team-alerts.'+session.member,JSON.stringify([...session.notified].slice(-400)));}catch{}
    toast(fresh.length===1?fresh[0].title+' · '+fresh[0].body:fresh.length+' new team updates. Open the notification bell.');
  }
  if(document.getElementById('survey-inbox').open)paintTeamActivity();
}
function paintTeamActivity() {
  const host=document.getElementById('team-alerts');
  host.replaceChildren();
  if(!CU)return;
  for(const a of currentTeamActivity()){
    const button=document.createElement('button');
    button.className='btn btn-s';
    button.textContent=a.title+' · '+a.body;
    button.onclick=()=>{document.getElementById('survey-inbox').close();goTo(a.screen)};
    host.append(button);
  }
}

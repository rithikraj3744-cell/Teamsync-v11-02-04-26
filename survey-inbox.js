// Today's reminder stays live even when the member is viewing survey history.
const surveyReminderInterval = 30 * 60 * 1000;
let inboxSession = null;
let inboxTimer = null;

function openSurveyInbox() {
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
  inboxTimer = setInterval(surveyInboxTick, 15000);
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

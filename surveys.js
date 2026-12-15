/* Daily survey tracking. Dates and deadlines use the college timezone (IST).
   Reports are self-declared, never inferred from opening the external portal. */
let surveyDay = surveyToday(), surveyRecords = [], surveyCurrent = null, surveyCloseDay = null;
let surveyUnsubs = [], surveyReady = false, surveyError = '', surveyBusy = false;
let surveySearch = '', surveyFilter = 'all', surveyTimer = null;
function surveyToday(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function surveyEsc(value){return String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function surveyManager(){return !!CU && CU.role==='manager';}
function surveyCanExport(){return !!CU&&['manager','captain','vice','team_leader'].includes(CU.role);}
function surveyCloseDayRecord(id){return surveyRecords.find(r=>String(r.memberId)===String(id)&&r.closeDayCompleted===true);}
async function surveyRequest(action,extra={}){
  const device=savedDevice();
  if(!device||device.member!==String(CU?.id))throw Error('Sign in on your enrolled device.');
  return accessRequest(action,device,{date:surveyDay,...extra});
}
function surveyRoster(){return surveyCurrent?.roster || [];}
function surveyRecord(id){return surveyRecords.find(r=>String(r.memberId)===String(id) && r.completed);}
function surveyStatus(id){const r=surveyRecord(id);return r ? (r.completedAt > surveyCurrent.deadline ? 'late':'complete') : (Date.now()>surveyCurrent.deadline?'overdue':'pending');}
function surveyDateLabel(day){return new Date(day+'T12:00:00+05:30').toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'long',year:'numeric'});}
function surveyTime(ms){return new Date(ms).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'});}
function stopSurveySync(){surveyUnsubs.forEach(fn=>fn());surveyUnsubs=[];clearInterval(surveyTimer);surveyTimer=null;surveyCurrent=null;surveyCloseDay=null;surveyRecords=[];surveyReady=false;}
function startSurveySync(){
  stopSurveySync(); surveyTimingPlans={}; void loadSurveyTiming(); surveyError=''; const loaded=new Set();
  const refresh=key=>{loaded.add(key);surveyReady=loaded.size===3;updateSurveyViews();};
  const fail=()=>{surveyError='Survey data could not be loaded. Check your connection and Firebase permissions, then retry.';surveyReady=false;updateSurveyViews();};
  try{
    surveyUnsubs.push(db().collection('dailySurveys').doc(surveyDay).onSnapshot(s=>{surveyCurrent=s.exists?s.data():null;refresh('survey');},fail));
    surveyUnsubs.push(db().collection('dailySurveys').doc(surveyDay+'_close_day').onSnapshot(s=>{surveyCloseDay=s.exists?s.data():null;refresh('close-day');},fail));
    surveyUnsubs.push(db().collection('surveyCompletions').where('date','==',surveyDay).onSnapshot(s=>{surveyRecords=s.docs.map(d=>d.data());refresh('records');},fail));
  }catch(e){fail();}
  surveyTimer=setInterval(updateSurveyViews,60000);
  updateSurveyViews();
}
function updateSurveyViews(){
  if(!CU)return;
  if(document.getElementById('sc-surveys')?.classList.contains('active')) renderSurveys();
  renderSurveyDashboard();
}
function changeSurveyDate(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return;surveyDay=value;surveySearch='';surveyFilter='all';startSurveySync();}
function renderSurveyDashboard(){
  const el=document.getElementById('survey-dashboard');if(!el||!CU)return;
  const today=surveyDay===surveyToday();
  const count=surveyRoster().filter(m=>surveyRecord(m.id)).length;
  const status=!today||!surveyReady?"View today's status":surveyCurrent?.state==='active'?count+'/'+surveyRoster().length+' survey completed':surveyCurrent?.state==='none'?'No college survey today':'No survey published yet';
  const close=today&&surveyReady&&surveyCloseDay?.state==='active'?' · PCDP Close Day: '+(surveyCloseDay.roster||[]).filter(m=>surveyCloseDayRecord(m.id)).length+'/'+(surveyCloseDay.roster||[]).length+' completed':'';
  el.innerHTML=`<div class="pd-card overview-survey"><div><h4>Daily survey</h4><p>${status}${close}</p></div><button class="btn btn-s btn-sm" onclick="changeSurveyDate(surveyToday());goTo('surveys')" aria-label="Open today's survey">Open survey</button></div>`;
}
let pcdpQrOpen=false;
const PCDP_STORE_URL='https://play.google.com/store/apps/details?id=com.ps_student';
function pcdpOpenLink(){
  return /Android/i.test(navigator.userAgent)
    ? 'intent://open#Intent;scheme=psapp;package=com.ps_student;S.browser_fallback_url='+encodeURIComponent(PCDP_STORE_URL)+';end'
    : PCDP_STORE_URL;
}
function togglePcdpQr(button){
  const panel=document.getElementById('pcdp-qr-panel');
  if(!panel)return;
  pcdpQrOpen=panel.hidden;
  panel.hidden=!pcdpQrOpen;
  button.setAttribute('aria-expanded',String(pcdpQrOpen));
}
async function openPcdpApp(){
  const launcher=window.Capacitor?.Plugins?.PcdpApp;
  if(!launcher?.open){toast('PCDP could not open. Update TeamSync or open PCDP from your home screen.');return;}
  try { await launcher.open(); }
  catch { toast('PCDP could not open. Open PCDP from your home screen or Google Play.'); }
}
let surveyTimingPlans={}, surveyTimingOpen=new Set(), timingFetchId=0;
function timingClock(value){
  return Number.isFinite(value)?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value)):'';
}
async function loadSurveyTiming(refresh=true){
  const id=++timingFetchId;
  if(!surveyManager())return;
  try{
    const {scheduled}=await surveyRequest('survey-timing');
    if(id!==timingFetchId)return;
    surveyTimingPlans=scheduled||{};
    if(refresh&&surveyReady)renderSurveys();
  }catch{ /* The active settings remain visible if the timing service is briefly offline. */ }
}
function managerTimingPanel(){
  if(!surveyManager())return '';
  const forms=[['survey','Daily Survey',surveyCurrent],['close-day','Close Day',surveyCloseDay]].map(([kind,label,published])=>{
    const current=published?.state==='active'?published:null, draft=surveyTimingPlans[kind], source=current||draft;
    const isClose=kind==='close-day';
    const schedule=source?.reminders;
    const dateId=kind+'-timing';
    const publishTime=timingClock(source?.publishAt||current?.createdAt)||(isClose?'16:30':'');
    const deadline=timingClock(source?.deadline)||(isClose?'17:30':'22:00');
    const start=timingClock(schedule?.start)||(isClose?'16:30':'');
    const end=timingClock(schedule?.end)||(isClose?'17:30':'');
    const interval=schedule?.interval||(isClose?10:30);
    const open=surveyTimingOpen.has(kind)?'open':'';
    const state=current?'Published':draft?'Scheduled for '+surveyTime(draft.publishAt)+' IST':'Not published';
    return `<details class="survey-timing-form" data-timing-kind="${kind}" ${open} ontoggle="if(this.open)surveyTimingOpen.add(this.dataset.timingKind);else surveyTimingOpen.delete(this.dataset.timingKind);"><summary><strong>${label} timing</strong><span>${state}</span></summary>
    <form onsubmit="saveManagerTiming(event,'${kind}')">
      ${isClose?'':`<div class="survey-form-grid timing-title-grid">
      <div class="field"><label for="${dateId}-title">Survey title</label><input name="title" data-survey-draft id="${dateId}-title" required maxlength="120" value="${surveyEsc(source?.title||'Daily college survey')}"></div>
      <div class="field"><label for="${dateId}-url">College survey link</label><input name="url" data-survey-draft id="${dateId}-url" type="url" required value="${surveyEsc(source?.url||'https://ps.bitsathy.ac.in/dashboard')}"></div></div>`}
      <div class="survey-form-grid timing-time-grid">
        <div class="field"><label for="${dateId}-publish">Publish time (IST)</label><input id="${dateId}-publish" data-survey-draft name="publishTime" type="time" value="${publishTime}" ${current?'readonly':''}><small>${current?'Already published':'Blank means publish now for today.'}</small></div>
        <div class="field"><label for="${dateId}-deadline">Deadline (IST)</label><input id="${dateId}-deadline" data-survey-draft name="deadlineTime" type="time" value="${deadline}" required></div>
        <div class="field"><label for="${dateId}-start">Reminders start (IST)</label><input id="${dateId}-start" data-survey-draft name="reminderStart" type="time" value="${start}"><small>Blank follows publish time.</small></div>
        <div class="field"><label for="${dateId}-end">Reminders stop (IST)</label><input id="${dateId}-end" data-survey-draft name="reminderEnd" type="time" value="${end}"><small>Blank follows deadline.</small></div>
        <div class="field"><label for="${dateId}-interval">Reminder interval (minutes)</label><input id="${dateId}-interval" data-survey-draft name="reminderInterval" type="number" min="5" max="180" step="5" value="${interval}" required></div>
      </div>
      <div class="survey-actions"><button type="submit" class="btn btn-p" ${surveyBusy?'disabled':''}>${current?'Save '+label+' timing':draft?'Update '+label+' schedule':'Publish or schedule '+label}</button>
      ${!isClose&&!current?`<button type="button" class="btn btn-s" onclick="markNoSurvey()" ${surveyBusy?'disabled':''}>No college survey today</button>`:''}</div>
    </form></details>`;
  });
  return `<section class="survey-timing-settings" aria-label="Team Manager timing settings"><h3>Team Manager timing</h3><p>Schedules use IST. Reminders stop after completion or at the stop time.</p>${forms.join('')}</section>`;
}
async function saveManagerTiming(event,kind){
  event.preventDefault();
  if(!surveyManager()||!surveyReady||surveyBusy)return;
  const form=event.currentTarget, fields=Object.fromEntries(new FormData(form));
  fields.reminderInterval=Number(fields.reminderInterval);
  surveyBusy=true;
  try{
    const {state}=await surveyRequest('survey-save-timing',{kind,...fields});
    form.querySelectorAll('[data-survey-draft]').forEach(i=>i.removeAttribute('data-survey-draft'));
    await loadSurveyTiming(false);
    toast(state==='scheduled'?'Timing saved. This will publish automatically.':'Timing saved.');
  }catch(e){toast(e.message||'Could not save timing.');}
  finally{surveyBusy=false;renderSurveys();}
}
function checkinReminderText(item,legacy){
  const r=item?.reminders;
  return r?`Reminders every ${r.interval} min · ${surveyTime(r.start)}–${surveyTime(r.end)} IST`:legacy;
}
function closeDayChart(roster,done,deadline){
  const pct=roster.length?Math.round(100*done/roster.length):0;
  return `<div class="survey-hero close-day-progress"><div><span class="survey-eyebrow">TEAM PROGRESS</span><h3>Close Day completion</h3><p>${deadline?'Deadline '+surveyTime(deadline)+' IST':'Default deadline 5:30 PM IST'}</p></div><div class="survey-progress"><strong>${pct}<small>%</small></strong><span>team completion</span><progress max="100" value="${pct}" aria-label="Close Day completion">${pct}%</progress><span>${done} of ${roster.length} members</span></div></div>
  <div class="survey-stats close-day-stats"><div><span>Team members</span><strong>${roster.length}</strong></div><div><span>Completed</span><strong class="survey-success">${done}</strong></div><div><span>Pending</span><strong class="survey-warning">${roster.length-done}</strong></div><div><span>Deadline</span><strong class="survey-clock">${deadline?surveyTime(deadline):'5:30 PM'}</strong><small>India Standard Time</small></div></div>`;
}
function renderCloseDayCard(){
  const active=surveyCloseDay?.state==='active', roster=active?(surveyCloseDay.roster||[]):[];
  const done=roster.filter(m=>surveyCloseDayRecord(m.id)).length;
  return `<section class="survey-close-card" aria-labelledby="close-day-title">
    <header class="survey-close-head"><div><span class="survey-eyebrow">PCDP APP</span><h3 id="close-day-title">Close Day</h3><p>${surveyEsc(checkinReminderText(surveyCloseDay,'4:30–5:30 PM IST · Reminders every 10 minutes until completed.'))}</p></div></header>
    ${active?`${closeDayChart(roster,done,surveyCloseDay.deadline)}<p>Complete Close Day in the PCDP app, then confirm here. TeamSync does not verify PCDP submissions.</p>
    <details ${surveyManager()?'open':''}><summary><strong>${done} Completed · ${roster.length-done} Pending</strong> · View Close Day member status</summary>
    <div class="survey-table-wrap"><table class="survey-table"><thead><tr><th scope="col">Member</th><th scope="col">Close Day</th><th scope="col">Completed at (IST)</th></tr></thead><tbody>${roster.map(m=>{const r=surveyCloseDayRecord(m.id);return `<tr><td>${surveyEsc(m.name)}${String(m.id)===String(CU.id)?' (you)':''}</td><td><span class="survey-badge ${r?'complete':'pending'}">${r?'Completed':'Pending'}</span></td><td>${r?.closeDayCompletedAt?surveyTime(r.closeDayCompletedAt):'–'}</td></tr>`;}).join('')}</tbody></table></div></details>`:'<p>Close Day has not been published for this date.</p>'}
  </section>`;
}
function renderCompletionPanel(){
  if(!surveyReady||surveyError)return '';
  const id=String(CU.id);
  const surveyActive=surveyCurrent?.state==='active';
  const closeActive=surveyCloseDay?.state==='active';
  const actions=[
    {name:'Daily survey',active:surveyActive,record:surveyRecord(id),assigned:surveyActive&&surveyRoster().some(m=>String(m.id)===id),call:'false',confirm:'I have completed the survey',undo:'Undo my completion'},
    {name:'PCDP Close Day',active:closeActive,record:surveyCloseDayRecord(id),assigned:closeActive&&(surveyCloseDay.roster||[]).some(m=>String(m.id)===id),call:'true',confirm:'I completed Close Day in PCDP',undo:'Undo Close Day confirmation'}
  ];
  return `<section class="survey-completion" aria-labelledby="survey-completion-title">
    <header><h3 id="survey-completion-title">Your completion</h3><span>${surveyDateLabel(surveyDay)}</span></header>
    <div class="survey-completion-grid">${actions.map(a=>`<div class="survey-completion-item">
      <h4>${a.name}</h4><span class="survey-badge ${a.record&&a.assigned?'complete':'pending'}">${!a.active?'Not published':!a.assigned?'Not assigned':a.record?'Completed':'Pending'}</span>
      ${a.assigned?`<button type="button" class="btn ${a.record?'btn-s':'btn-p'}" ${surveyBusy?'disabled':''} onclick="setSurveyCompletion(${!a.record},${a.call})">${a.record?a.undo:a.confirm}</button>`:''}
    </div>`).join('')}</div>
  </section>`;
}
function renderSurveyTools(){
  const ready=surveyReady&&!surveyError;
  const surveyActive=surveyCurrent?.state==='active';
  const closeActive=surveyCloseDay?.state==='active';
  const url=surveyActive?surveySafeURL(surveyCurrent.url):null;
  const androidWeb=/Android/i.test(navigator.userAgent), showQr=!isNativeApp()&&!androidWeb;
  const pcdp=isNativeApp()
    ? '<button type="button" class="btn btn-s" onclick="openPcdpApp()">Open PCDP App</button>'
    : showQr?`<button type="button" class="btn btn-s" aria-controls="pcdp-qr-panel" aria-expanded="${pcdpQrOpen}" onclick="togglePcdpQr(this)">Open on phone</button>`
    : `<a class="btn btn-s" href="${surveyEsc(pcdpOpenLink())}">Open PCDP App</a>`;
  const csv=surveyCanExport()&&(surveyActive||closeActive)
    ? '<button type="button" class="btn btn-p" onclick="exportSurveyCSV()" title="Includes Daily Survey and Close Day">Export CSV</button>':'';
  return `<section class="survey-workspace-tools" aria-labelledby="survey-tools-title">
    <div class="survey-tools-head"><h3 id="survey-tools-title">Survey &amp; Close Day controls</h3><span class="survey-note">All times in IST · Reported by members</span></div>
    <div class="survey-tools-row">
      <div class="survey-date"><label for="survey-date">Date</label><input id="survey-date" type="date" value="${surveyDay}" onchange="changeSurveyDate(this.value)"><button type="button" class="btn btn-s btn-sm" onclick="changeSurveyDate(surveyToday())">Today</button></div>
      ${ready?`<div class="survey-actions survey-shared-actions">
        ${url?`<a class="btn btn-s" href="${surveyEsc(url)}" target="_blank" rel="noopener noreferrer">Open college survey ↗</a>`:''}
        ${pcdp}
        <button type="button" class="btn btn-s" onclick="enableSurveyNotifications()">Enable notifications</button>
        ${surveyManager()&&surveyActive?'<button type="button" class="btn btn-s" onclick="markNoSurvey()">Mark as no survey</button>':''}
        ${csv}
      </div>`:''}
    </div>
    ${ready&&showQr?`<div id="pcdp-qr-panel" class="pcdp-qr-panel" ${pcdpQrOpen?'':'hidden'}><img src="pcdp-qr.svg" alt="QR code for opening PCDP on your phone" width="140" height="140"><div><strong>Scan with your Android phone</strong><p>Open the link from your camera, then tap Open PCDP App.</p><a href="pcdp.html">Open or copy the phone link</a></div></div>`:''}
    ${ready&&surveyActive?`<div class="survey-filters survey-shared-filters"><span>Daily Survey member filter</span><input id="survey-search" aria-label="Search members" placeholder="Search name or roll number" value="${surveyEsc(surveySearch)}" oninput="surveySearch=this.value;renderSurveys()"><select id="survey-filter" aria-label="Filter completion status" onchange="surveyFilter=this.value;renderSurveys()">${[['all','All members'],['pending','Pending / overdue'],['complete','Completed'],['late','Completed late']].map(([v,l])=>`<option value="${v}" ${surveyFilter===v?'selected':''}>${l}</option>`).join('')}</select></div>`:''}
  </section>`;
}

function renderSurveys(){
  const el=document.getElementById('survey-body');if(!el||!CU)return;
  // Preserve focus and in-progress manager inputs during realtime updates.
  const active=document.activeElement, focus=active?.id, caret=active?.selectionStart;
  const draft={};el.querySelectorAll('[data-survey-draft]').forEach(i=>{if(i.value!==i.defaultValue)draft[i.id]=i.value;});
  let html=renderCompletionPanel()+renderSurveyTools();
  if(surveyError) html+=`<div class="survey-empty" role="alert"><h3>Unable to sync surveys</h3><p>${surveyError}</p><button class="btn btn-p" onclick="startSurveySync()">Retry connection</button></div>`;
  else if(!surveyReady) html+='<div class="survey-empty"><h3>Loading survey status…</h3><p>Connecting to your team workspace.</p></div>';
  if(surveyReady&&!surveyError)html+=managerTimingPanel()+renderCloseDayCard();
  if(!surveyReady||surveyError){/* status shown above */}
  else if(!surveyCurrent || surveyCurrent.state==='none'){
    html+=`<div class="survey-empty"><div class="survey-empty-icon">▤</div><h3>${surveyCurrent?.state==='none'?'No college survey today':'No survey published for this day'}</h3><p>${surveyDateLabel(surveyDay)} · No Daily Survey reminders will be sent. Your Team Manager can publish a survey when available.</p></div>`;
  }else{
    const roster=surveyRoster(),done=roster.filter(m=>surveyRecord(m.id)).length,total=roster.length,pct=total?Math.round(done/total*100):0;
    const record=surveyRecord(CU.id),closed=Date.now()>surveyCurrent.deadline;
    html+=`<div class="survey-reminder-note"><span>◷ ${surveyEsc(checkinReminderText(surveyCurrent,'Reminders every 30 minutes until completion. No Daily Survey reminders on no-survey days.'))}</span></div><div class="survey-hero"><div><span class="survey-eyebrow">${surveyDateLabel(surveyDay)}</span><h3>${surveyEsc(surveyCurrent.title)}</h3><p>${closed?'Deadline passed':'Due today'.replace('today',surveyDay===surveyToday()?'today':surveyDateLabel(surveyDay))} · ${surveyTime(surveyCurrent.deadline)} IST</p><p class="survey-disclaimer">${record?'Your completion is recorded. ':''}Opening the link does not mark you complete. Status is self-reported.</p></div><div class="survey-progress"><strong>${pct}<small>%</small></strong><span>team completion</span><progress max="100" value="${pct}" aria-label="Team survey completion">${pct}%</progress><span>${done} of ${total} members</span></div></div>
      <div class="survey-stats"><div><span>Team members</span><strong>${total}</strong><small>Included when published</small></div><div><span>Completed</span><strong class="survey-success">${done}</strong><small>Including late reports</small></div><div><span>${closed?'Overdue':'Pending'}</span><strong class="survey-warning">${total-done}</strong><small>${closed?'No completion reported':'Awaiting completion'}</small></div><div><span>Deadline</span><strong class="survey-clock">${surveyTime(surveyCurrent.deadline)}</strong><small>India Standard Time</small></div></div>
      <div class="survey-members"><div class="survey-list-head"><div><h3>Member status</h3><p>See who has checked in and who still needs to submit.</p></div></div><div class="survey-table-wrap"><table class="survey-table"><thead><tr><th scope="col">Member</th><th scope="col">Department</th><th scope="col">Status</th><th scope="col">Reported at (IST)</th></tr></thead><tbody>`;
    const rows=roster.filter(m=>`${m.name} ${m.roll}`.toLowerCase().includes(surveySearch.toLowerCase())).filter(m=>surveyFilter==='all'||(surveyFilter==='pending'?!surveyRecord(m.id):surveyFilter==='complete'?!!surveyRecord(m.id):surveyStatus(m.id)==='late'));
    html+=rows.map(m=>{const r=surveyRecord(m.id),status=surveyStatus(m.id);return `<tr><td><div class="survey-person"><span class="survey-avatar">${surveyEsc(ini(m.name))}</span><div><strong>${surveyEsc(m.name)}${String(m.id)===String(CU.id)?' <small>(you)</small>':''}</strong><small>${surveyEsc(m.roll||'No roll number')}</small></div></div></td><td>${surveyEsc(ds(m.dept))}</td><td><span class="survey-badge ${status}">${{complete:'✓ Completed',late:'✓ Completed late',pending:'○ Pending',overdue:'! Overdue'}[status]}</span></td><td>${r?surveyTime(r.completedAt):'—'}</td></tr>`;}).join('')||'<tr><td colspan="4" class="survey-no-results">No members match this search or filter.</td></tr>';
    html+='</tbody></table></div></div>';
  }
  el.innerHTML=html;
  Object.entries(draft).forEach(([id,value])=>{const i=document.getElementById(id);if(i)i.value=value;});
  if(focus&&el.querySelector('#'+focus)){const input=document.getElementById(focus);input.focus({preventScroll:true});if(input.type==='text'&&caret!=null)input.setSelectionRange(caret,caret);}
}
function surveySafeURL(value){try{const u=new URL(value);return u.protocol==='https:'?u.href:null;}catch{return null;}}
async function publishSurvey(event){
  event.preventDefault();if(!surveyManager()||surveyBusy||!surveyReady)return;
  const title=document.getElementById('survey-title').value.trim(),url=surveySafeURL(document.getElementById('survey-link').value);
  const deadline=new Date(surveyDay+'T'+document.getElementById('survey-deadline').value+':00+05:30').getTime();
  if(!title||!url||!Number.isFinite(deadline))return toast('Enter a title, HTTPS link and valid deadline.');
  if(!members.length)return toast('Add team members before publishing.');
  surveyBusy=true;renderSurveys();
  try{
    const date=surveyDay;
    await surveyRequest('survey-publish',{title,url,deadline});
    toast('Daily survey published.');
    void sendPushNotification({type:'survey',extra:{date}});
  }catch(e){toast(e.message||'Could not publish. Check your connection and permissions.');}
  finally{surveyBusy=false;renderSurveys();}
}
async function setSurveyCompletion(completed,closeDay=false){
  const target=closeDay?surveyCloseDay:surveyCurrent;
  if(!CU||!surveyReady||target?.state!=='active'||surveyBusy||!target.roster?.some(m=>String(m.id)===String(CU.id)))return;
  surveyBusy=true;renderSurveys();
  try{
    await surveyRequest(closeDay?'survey-close-day':'survey-complete',{completed});
    toast(closeDay?(completed?'PCDP Close Day confirmed.':'PCDP Close Day confirmation removed.'):(completed?'Your completion has been recorded.':'Your status is pending again.'));
  }catch(e){toast(e.message||'Status was not saved. Check your connection and try again.');}
  finally{surveyBusy=false;renderSurveys();}
}
let exportingSurvey=false;
async function exportSurveyCSV(){
  if(!surveyCanExport()||!surveyReady||(surveyCurrent?.state!=='active'&&surveyCloseDay?.state!=='active')||exportingSurvey)return;
  const fileName='survey-status-'+surveyDay+'.csv',mimeType='text/csv';
  exportingSurvey=true;
  try{
    const {csv}=await surveyRequest('survey-export');
    if(typeof csv!=='string')throw Error('No CSV was returned. Try again.');
    const blob=new Blob([csv],{type:mimeType+';charset=utf-8'});
    if(isNativeApp()){
      const downloader=window.Capacitor.Plugins?.Downloader;
      if(!downloader?.saveFile)throw Error('Update TeamSync to export CSV on Android.');
      const data=await new Promise((resolve,reject)=>{
        const reader=new FileReader();reader.onerror=()=>reject(Error('Could not prepare the CSV.'));
        reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.readAsDataURL(blob);
      });
      await downloader.saveFile({fileName,mimeType,data});
      toast('CSV saved.');
    }else{
      const url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download=fileName;document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
  }catch(e){if(e?.message!=='Save cancelled')toast(e.message||'Could not export the CSV.');}
  finally{exportingSurvey=false;}
}

async function markNoSurvey(){
  if(!surveyManager()||surveyBusy||!surveyReady)return;
  surveyBusy=true;renderSurveys();
  try{await surveyRequest('survey-none');toast('No survey today. Reminders are disabled for this date.');}
  catch(e){toast('Could not save. Please try again.');}
  finally{surveyBusy=false;renderSurveys();}
}
async function enableSurveyNotifications(showStatus=true){
  if(!CU)return;
  if(isNativeApp()){await initPushNotifications(showStatus);return;}
  if(!('Notification' in window)||!('serviceWorker' in navigator)){toast('Push notifications are not supported in this browser.');return;}
  if(!window.TEAMSYNC_WEB_PUSH_KEY){toast('In-app reminders are on. Browser push has not been configured for this portal.');return;}
  try{
    const permission=Notification.permission==='granted'?'granted':showStatus?await Notification.requestPermission():Notification.permission;
    if(permission!=='granted'){toast('Notifications are blocked. Enable them in your browser site settings.');return;}
    const registration=await navigator.serviceWorker.register('firebase-messaging-sw.js');
    const token=await firebase.messaging().getToken({vapidKey:window.TEAMSYNC_WEB_PUSH_KEY,serviceWorkerRegistration:registration});
    if(!token)throw new Error('No token');
    if(!await saveFcmToken(token))throw new Error('Token registration failed');if(showStatus)toast('Notifications enabled on this device.');
  }catch(e){if(showStatus)toast('Could not enable notifications. Check browser and site notification settings.');}
}
// Foreground delivery uses the same push subscription, without duplicate alerts.
document.addEventListener('DOMContentLoaded',()=>{
  try{firebase.messaging().onMessage(payload=>{
    if(CU && payload.data?.type==='survey') surveyInboxTick();
  });}catch(e){/* Messaging is unavailable on unsupported browsers. */}
});

const DEVICE_KEY='teamsync.device.v1';
let deviceCheckTimer;
function savedDevice(){try{return JSON.parse(localStorage.getItem(DEVICE_KEY)||'null');}catch{return null;}}
async function accessRequest(action,device,extra={}){
  const endpoint=isNativeApp()?'https://teamsyncv11.vercel.app/api/device-access':'/api/device-access';
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),8000);
  let response,data;
  try{response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...device,action,...extra}),signal:controller.signal});
    data=await response.json().catch(()=>({}));
  }finally{clearTimeout(timer);}
  if(!response.ok){const error=new Error(data.error||'Device sign-in service is unavailable.');error.status=response.status;throw error;}
  return data;
}
async function restoreDevice(){
  const device=savedDevice();
  if(!device)return false;
  await accessRequest('resume',device);
  const member=members.find(m=>String(m.id)===device.member);
  if(!member)throw Object.assign(Error('This member is no longer in the roster.'),{status:403});
  if(device.pending){delete device.pending;localStorage.setItem(DEVICE_KEY,JSON.stringify(device));}
  CU=member;
  document.getElementById('login-screen').style.display='none';
  launchApp(sessionStorage.getItem('tsync_tab')||'dash');
  return true;
}
function clearRevokedDevice(){
  localStorage.removeItem(DEVICE_KEY);
  sessionStorage.removeItem('tsync_tab');
}
async function enrollDevice(){
  const old=savedDevice();
  if(old && !old.pending)return restoreDevice();
  if(!selectedLoginId)throw Error('Select your member profile.');
  const code=document.getElementById('login-code').value.trim();
  if(!/^[a-f0-9]{32}$/.test(code))throw Error('Paste the enrollment code from your team manager.');
  const member=String(selectedLoginId);
  const secret=old?.pending && old.member===member ? old.secret :
    Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
  const device={member,secret,platform:isNativeApp()?'android':'web'};
  localStorage.setItem(DEVICE_KEY,JSON.stringify({...device,pending:true}));
  await accessRequest('enroll',device,{code});
  localStorage.setItem(DEVICE_KEY,JSON.stringify(device));
  await restoreDevice();
}
async function checkCurrentDevice(){
  if(!CU)return;
  const device=savedDevice();if(!device)return;
  try{await accessRequest('resume',device);}
  catch(e){if(e.status===403 && savedDevice()?.secret===device.secret){clearRevokedDevice();await doLogout();}}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkCurrentDevice();});
function enrollmentPanel(){
  if(CU.role!=='manager')return '';
  return '<div class="card"><h3>Member device enrollment</h3><p>Check which device is registered. If a member changed browsers or reinstalled the app, release the affected platform. Rotate the code if it was lost or exposed.</p><label for="enroll-member">Member</label><select id="enroll-member" onchange="clearEnrollmentFeedback()">'+members.map(m=>'<option value="'+Number(m.id)+'">'+surveyEsc(m.name)+' · '+surveyEsc(m.roll)+'</option>').join('')+'</select><p id="enroll-status" aria-live="polite"></p><div class="act"><button class="btn btn-s" onclick="manageEnrollment(\'enrollment-status\')">Check devices</button><button class="btn btn-s" onclick="manageEnrollment(\'issue\')">Get enrollment code</button><button class="btn btn-s" onclick="manageEnrollment(\'release-device\',\'web\')">Release both Web slots</button><button class="btn btn-s" onclick="manageEnrollment(\'release-device\',\'android\')">Release Android only</button><button class="btn btn-d" onclick="manageEnrollment(\'reset\')">Rotate code &amp; reset both</button></div><output id="enroll-result" aria-live="polite"></output></div>';
}
function clearEnrollmentFeedback(){
  document.getElementById('enroll-status').textContent='';
  document.getElementById('enroll-result').textContent='';
}
let enrollmentActionBusy=false;
async function manageEnrollment(action,targetPlatform){
  if(enrollmentActionBusy)return;
  const input=document.getElementById('enroll-member'),target=input.value;
  if(!target)return;
  const memberLabel=input.selectedOptions[0].textContent;
  const platformLabel=targetPlatform==='web'?'Web':'Android';
  if(action==='reset'&&!confirm('Rotate the code for '+memberLabel+'? Both devices must enroll again with the new code.'))return;
  const releasePrompt=targetPlatform==='web'?'Release both Web slots for '+memberLabel+'? All registered browsers must enroll again. Their Android app is not affected.':'Release Android for '+memberLabel+'? Their registered browsers are not affected.';
  if(action==='release-device'&&!confirm(releasePrompt+' Their existing code can enroll a replacement.'))return;
  const status=document.getElementById('enroll-status'),result=document.getElementById('enroll-result');
  clearEnrollmentFeedback();
  enrollmentActionBusy=true;
  input.disabled=true;
  try{
    const data=await accessRequest(action,savedDevice(),{target,...(targetPlatform?{targetPlatform}:{})});
    status.textContent=!data.issued?'No enrollment code issued yet.':
      'Web: '+(Number.isInteger(data.webCount)?data.webCount+' of 2 browsers registered':(data.web?'Registered':'Not registered'))+' · Android: '+(data.android?'Registered':'Not registered');
    if(data.code)result.textContent='Share privately with '+memberLabel+': '+data.code;
    else if(action==='release-device')result.textContent=platformLabel+(data.released?' released. The member can enroll again with their existing code.':' was not registered.');
  }catch(e){result.textContent=e.message;}
  finally{input.disabled=false;enrollmentActionBusy=false;}
}

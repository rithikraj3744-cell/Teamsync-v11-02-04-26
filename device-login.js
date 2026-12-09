const DEVICE_KEY='teamsync.device.v1';
let deviceCheckTimer;
function savedDevice(){return JSON.parse(localStorage.getItem(DEVICE_KEY)||'null');}
async function accessRequest(action,device,extra={}){
  const endpoint=isNativeApp()?'https://teamsyncv11.vercel.app/api/device-access':'/api/device-access';
  const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...device,action,...extra})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){const error=new Error(data.error||'Device sign-in service is unavailable.');error.status=response.status;throw error;}
  return data;
}
async function restoreDevice(){
  const device=savedDevice();
  if(!device)return false;
  await accessRequest('resume',device);
  const member=members.find(m=>String(m.id)===device.member);
  if(!member)throw Error('This member is no longer in the roster.');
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
  return '<div class="card"><h3>Member device enrollment</h3><label for="enroll-member">Member</label><select id="enroll-member">'+members.map(m=>'<option value="'+Number(m.id)+'">'+surveyEsc(m.name)+' · '+surveyEsc(m.roll)+'</option>').join('')+'</select><div class="act"><button class="btn btn-s" onclick="manageEnrollment(false)">Get enrollment code</button><button class="btn btn-d" onclick="manageEnrollment(true)">Reset this member</button></div><output id="enroll-result" aria-live="polite"></output></div>';
}
async function manageEnrollment(reset){
  const input=document.getElementById('enroll-member'),target=input.value,output=document.getElementById('enroll-result');
  if(reset&&!confirm('Reset device access for '+input.selectedOptions[0].text+'? Their web and Android devices will need to enroll again.'))return;
  try{const data=await accessRequest(reset?'reset':'issue',savedDevice(),{target});output.textContent='Share privately with '+members.find(m=>String(m.id)===target).name+': '+data.code;}
  catch(e){output.textContent=e.message;}
}

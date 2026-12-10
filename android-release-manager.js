(() => {
  if (!window.Capacitor?.isNativePlatform?.() || window.Capacitor.getPlatform()!=='android') return;
  const owner='1785208893127', endpoint='https://teamsyncv11.vercel.app/api/android-release';
  const block=512*1024, limit=12*1024*1024;
  const make=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e;};
  function session(){
    const device=typeof savedDevice==='function'?savedDevice():null;
    return typeof CU!=='undefined'&&CU?.role==='manager'&&String(CU.id)===owner&&device?.platform==='android'&&device.member===owner&&!device.pending?device:null;
  }
  const base64=b=>{
    let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s);
  };
  async function request(device,payload){
    const current=session();
    if(!current||current.secret!==device.secret)throw Error('Sign in again to publish.');
    const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({member:device.member,secret:device.secret,...payload}),signal:AbortSignal.timeout(50000)});
    const data=await r.json().catch(()=>({}));
    if(!r.ok)throw Error(data.error||'Release service unavailable. Try again.');
    return data;
  }
  let busy=false;
  function render(){
    const anchor=document.getElementById('enroll-member')?.closest('.card'), existing=document.getElementById('ts-app-updates');
    const device=session();
    if(!anchor||!device){if(existing)existing.remove();return;}
    if(existing)return;
    const card=make('div');card.className='card';card.id='ts-app-updates';
    card.append(make('h3','App Updates'),make('p','Publish a newer signed TeamSync APK. Members will see it when they open the Android app.'));
    const current=make('p','Checking the latest release…');
    const f=make('form'), label=make('label','Signed APK'), pick=make('input');
    pick.type='file';pick.id='ts-release-apk';pick.required=true;
    label.htmlFor=pick.id;pick.accept='application/vnd.android.package-archive,.apk';
    const notesLabel=make('label','Release notes (optional)'), notes=make('textarea');
    notes.id='ts-release-notes';notesLabel.htmlFor=notes.id;notes.maxLength=800;notes.rows=3;
    const submit=make('button','Publish Update');submit.type='submit';submit.className='btn btn-p';submit.disabled=busy;
    const status=make('p');status.setAttribute('role','status');
    const act=make('div');act.className='act';act.append(submit);
    const f1=make('div'),f2=make('div');f1.className=f2.className='field';f1.append(label,pick);f2.append(notesLabel,notes);
    f.append(f1,f2,act,status);card.append(current,f);anchor.after(card);
    fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(12000)}).then(r=>{if(!r.ok)throw Error();return r.json();})
      .then(({release})=>{current.textContent=release?'Published: '+release.versionName+' (build '+release.versionCode+')':'No update published yet.';})
      .catch(()=>{current.textContent='Could not check latest release.';});
    f.addEventListener('submit',async e=>{
      e.preventDefault();
      const file=pick.files?.[0], me=session();
      if(busy||!file||!me)return;
      if(!/\.apk$/i.test(file.name)||!file.size||file.size>limit){status.textContent='Choose a .apk file no larger than 12 MB.';return;}
      if(!confirm('Publish '+file.name+' to all TeamSync Android members?'))return;
      busy=true;pick.disabled=notes.disabled=submit.disabled=true;
      try{
        status.textContent='Checking the APK…';
        const bytes=new Uint8Array(await file.arrayBuffer());
        const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
        const count=Math.ceil(bytes.length/block), body={sha256,size:bytes.length};
        for(let index=0;index<count;index++){
          status.textContent='Uploading '+(index+1)+' of '+count+'…';
          await request(me,{action:'chunk',...body,index,data:base64(bytes.subarray(index*block,(index+1)*block))});
        }
        status.textContent='Verifying signature and publishing…';
        const {release}=await request(me,{action:'publish',...body,notes:notes.value});
        current.textContent='Published: '+release.versionName+' (build '+release.versionCode+')';
        status.textContent='Published. Members will see this update next time they open TeamSync.';
        f.reset();
      }catch(error){status.textContent=error.message||'Could not publish. Try again.';}
      finally{busy=false;pick.disabled=notes.disabled=submit.disabled=false;const b=document.querySelector('#ts-app-updates button');if(b)b.disabled=false;}
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
  function mount(){new MutationObserver(render).observe(document.body,{subtree:true,childList:true});render();}
})();

const {createPublicKey,verify}=require('node:crypto');
const ISS='https://token.actions.githubusercontent.com';
const AUD='https://teamsyncv11.vercel.app/api/survey-reminders?mode=close-day';
const REPO='rithikraj3744-cell/Teamsync-v11-02-04-26';
const WORKFLOW=REPO+'/.github/workflows/close-day.yml@refs/heads/main';
async function trustedSchedule(header,{fetchKeys=()=>fetch(ISS+'/.well-known/jwks',{signal:AbortSignal.timeout(3500)}),now=Math.floor(Date.now()/1000)}={}){
  const m=/^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(header||'');
  if(!m||header.length>18000)return null;
  try{
    const h=JSON.parse(Buffer.from(m[1],'base64url')),p=JSON.parse(Buffer.from(m[2],'base64url'));
    if(h.alg!=='RS256'||typeof h.kid!=='string'||p.iss!==ISS||p.aud!==AUD||p.repository!==REPO||p.repository_id!=='1199436723'||
      p.workflow_ref!==WORKFLOW||p.ref!=='refs/heads/main'||!['schedule','workflow_dispatch','push'].includes(p.event_name)||
      !Number.isInteger(p.iat)||!Number.isInteger(p.exp)||p.iat>now+30||p.iat<now-600||p.exp<=now||
      (p.nbf!==undefined&&(!Number.isInteger(p.nbf)||p.nbf>now+30)))return null;
    const response=await fetchKeys();if(!response.ok)return null;
    const {keys}=await response.json(),jwk=keys?.find(k=>k.kid===h.kid&&k.kty==='RSA'&&(!k.use||k.use==='sig'));
    if(!jwk||!verify('RSA-SHA256',Buffer.from(m[1]+'.'+m[2]),createPublicKey({key:jwk,format:'jwk'}),Buffer.from(m[3],'base64url')))return null;
    return p.event_name;
  }catch{return null;}
}
module.exports={trustedSchedule};

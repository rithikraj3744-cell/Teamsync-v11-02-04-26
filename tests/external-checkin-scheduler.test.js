const {test}=require('node:test');
const assert=require('node:assert/strict');
const handler=require('../api/survey-reminders');
test('scheduler probe requires the dedicated secret and does not send',async()=>{
 const key='TEAMSYNC_CHECKIN_SCHEDULER_SECRET', old=process.env[key], secret='d'.repeat(64);
 process.env[key]=secret;
 const probe=async(authorization,query={mode:'close-day',probe:'1'})=>{
  const out={};
  await handler({method:'GET',headers:{authorization},query},{
   setHeader(){},status(s){out.status=s;return this},json(b){out.body=b}
  });
  return out;
 };
 try{
  assert.equal((await probe('Bearer wrong')).status,401);
  assert.equal((await probe(undefined)).status,401);
  assert.equal((await probe('Bearer '+secret,{probe:'1'})).status,401);
  assert.deepEqual(await probe('Bearer '+secret),{status:200,body:{verified:true,sent:0}});
 }finally{if(old===undefined)delete process.env[key];else process.env[key]=old;}
});
test('scheduler worker authenticates, validates counts, and surfaces failures',async()=>{
 const {runCheckins}=await import('../scheduler/worker.mjs');
 const secret='c'.repeat(64), counts={published:0,sent:1,failed:0,missing:0,duplicate:0,eligible:1};
 const response=async(url,options)=>{
  assert.equal(new URL(url).searchParams.get('mode'),'close-day');
  assert.equal(options.redirect,'manual');
  assert.equal(options.headers.Authorization,'Bearer '+secret);
  return new Response(JSON.stringify(counts));
 };
 assert.deepEqual(await runCheckins(secret,response),counts);
 counts.failed=1;
 await assert.rejects(runCheckins(secret,response),/failed delivery/);
 await assert.rejects(runCheckins('bad',response),/not configured/);
 await assert.rejects(runCheckins(secret,async()=>new Response('',{status:401})),/401/);
 await assert.rejects(runCheckins(secret,async()=>Response.redirect('https://example.com',302)),/redirect refused/);
});

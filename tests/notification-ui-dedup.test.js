const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../survey-inbox.js'),'utf8');
const code=source.slice(source.indexOf('function updateTeamAlerts()'),source.indexOf('function paintTeamActivity('));
test('Android uses its system banner only; browser toasts once for repeated copies',()=>{
 for(const native of [true,false]){
  const banners=[],rows=[{key:'message-42',title:'Team chat',body:'Hello'},{key:'message-42',title:'Team chat',body:'Hello'}];
  const session={member:'1',notified:new Set()};
  const env={CU:{id:1},inboxSession:session,document:{hidden:false,getElementById:()=>({open:false})},refreshInboxStatus(){}, currentTeamActivity:()=>rows,
    localStorage:{setItem(){}},androidSurveyPlugin:()=>native?{}:null,toast:t=>banners.push(t)};
  vm.runInNewContext(code+'\nupdateTeamAlerts();updateTeamAlerts()',env);
  assert.equal(session.notified.size,1);assert.equal(banners.length,native?0:1);
  if(!native)assert.equal(banners[0],'Team chat · Hello');
 }
});

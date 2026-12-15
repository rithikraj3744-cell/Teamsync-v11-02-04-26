const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.setContent('<header id="survey-header-export" hidden></header><div id="survey-dashboard"></div><div id="survey-body"></div>');
    await page.evaluate(()=>{
      const roster=['manager','captain','member','team_leader','strategist','vice'].map((role,i)=>({id:i+1,role,name:'Test '+role}));
      Object.assign(window,{CU:roster[2],roster,ini:s=>s[0],ds:s=>s,toast:s=>window.lastToast=s,savedDevice:()=>({member:String(CU.id),platform:'android'}),isNativeApp:()=>window.native===true});
    });
    for(const file of ['styles.css','portal.css','workspace.css'])await page.addStyleTag({path:require('node:path').resolve(file)});
    await page.addScriptTag({path:require('node:path').resolve('surveys.js')});
    await page.evaluate(()=>{
      surveyReady=true;
      surveyCurrent={state:'active',url:'https://example.test',title:'Demo survey',deadline:Date.now()+3600000,roster};
      surveyCloseDay={state:'active',roster};
      window.calls=[];
      window.accessRequest=async(action,device,input)=>{
        calls.push({action,device,input});
        if(action==='survey-close-day'){
          surveyRecords=[{memberId:device.member,closeDayCompleted:input.completed,closeDayCompletedAt:Date.now()}];
          return {saved:true};
        }
        if(action==='survey-export')return {csv:'\uFEFFName,PS Close Day\r\n"மணி",Confirmed\r\n'};
        throw Error(action);
      };
      renderSurveys();
    });
    assert.equal(await page.getByRole('button',{name:'Export CSV'}).count(),0);
    const desktop=page.getByRole('button',{name:'Open on phone'});
    await desktop.click();
    assert.equal(await desktop.getAttribute('aria-expanded'),'true');
    assert.equal(await page.getByRole('img',{name:/QR code/}).getAttribute('src'),'pcdp-qr.svg');
    await desktop.click();
    await page.evaluate(()=>{Object.defineProperty(navigator,'userAgent',{configurable:true,value:'Android Chrome'});renderSurveys()});
    assert.match(await page.getByRole('link',{name:'Open PCDP App'}).getAttribute('href'),/^intent:\/\/open.*scheme=psapp;package=com\.ps_student;.*browser_fallback_url=/);
    for(const width of [320,390,1280]){
      await page.setViewportSize({width,height:844});
      const fits=await page.evaluate(()=>[...document.querySelectorAll('.survey-close-head,.survey-actions,.survey-close-card')].every(e=>e.scrollWidth<=e.clientWidth+1));
      assert.equal(fits,true,'Close Day card must fit at '+width);
    }
    assert.equal(await page.getByRole('button',{name:'Mark as no survey'}).count(),0);
    assert.equal(await page.getByRole('region',{name:'Team Manager timing settings'}).count(),0);
    const panel=page.getByRole('region',{name:'Your completion'});
    assert.equal(await page.locator('#survey-body > :first-child').getAttribute('aria-label'),'Open PCDP');
    assert.equal(await page.getByRole('region',{name:'Open PCDP',exact:true}).getByRole('link',{name:'Open PCDP App'}).count(),1);
    assert.match(await panel.textContent(),/Your completion/);
    assert.equal(await page.getByRole('link',{name:/open college survey/i}).count(),0);
    assert.equal(await page.getByLabel('College survey link').count(),0);
    assert.equal(await panel.getByRole('button',{name:'I have completed the survey'}).count(),1);
    assert.equal(await panel.getByRole('button',{name:'I completed Close Day in PCDP'}).count(),1);
    assert.equal(await page.getByRole('button',{name:'I completed Close Day in PCDP'}).count(),1);
    assert.equal(await panel.getByText('Pending',{exact:true}).count(),2);
    await page.getByRole('button',{name:'I completed Close Day in PCDP'}).click();
    await page.getByRole('button',{name:'Undo Close Day confirmation'}).waitFor();
    assert.equal(await panel.getByText('Completed',{exact:true}).count(),1);
    assert.equal(await panel.getByText('Pending',{exact:true}).count(),1);
    assert.equal(await page.locator('.close-day-stats .survey-success').innerText(),'1');
    assert.equal(await page.locator('.close-day-stats .survey-warning').innerText(),'5');
    assert.equal(await page.getByRole('progressbar',{name:'Close Day completion'}).getAttribute('value'),'17');
    assert.equal(await page.getByRole('button',{name:'I have completed the survey'}).count(),1);
    const closeHeaders=await page.getByRole('region',{name:'Close Day member status'}).getByRole('columnheader').allTextContents();
    const surveyHeaders=await page.getByRole('region',{name:'Daily Survey member status'}).getByRole('columnheader').allTextContents();
    assert.deepEqual(closeHeaders,surveyHeaders);
    assert.deepEqual(closeHeaders,['Member','Department','Status','Reported at (IST)']);
    assert.equal(await page.getByRole('region',{name:'Survey & Close Day controls'}).count(),0);
    await page.evaluate(()=>exportSurveyCSV());
    assert.deepEqual(await page.evaluate(()=>calls.map(x=>x.action)),['survey-close-day']);
    await page.evaluate(()=>{CU=roster[0];timingAvailable=true;renderSurveys();});
    assert.equal(await page.locator('#survey-header-export').getByRole('button',{name:'Export CSV'}).count(),1);
    assert.equal(await page.getByRole('region',{name:'Close Day',exact:true}).getByRole('button',{name:'Export CSV'}).count(),0);
    assert.equal(await page.evaluate(()=>document.querySelector('.survey-manager-publish').getBoundingClientRect().top<document.querySelector('.survey-completion').getBoundingClientRect().top),true);
    await page.evaluate(()=>{window.oldCloseDay=surveyCloseDay;window.oldSurvey=surveyCurrent;surveyCloseDay=null;surveyCurrent=null;renderSurveys();});
    assert.equal(await page.getByRole('region',{name:'Team Manager publish'}).getByRole('button',{name:'Publish Close Day',exact:true}).count(),1);
    assert.equal(await page.getByRole('region',{name:'Team Manager publish'}).getByRole('button',{name:'Publish Survey',exact:true}).count(),1);
    await page.getByText('Close Day timing',{exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Save Close Day timing'}).count(),1);
    assert.equal(await page.locator('#close-day-timing-deadline').inputValue(),'17:30');
    assert.equal(await page.locator('#close-day-timing-interval').inputValue(),'10');
    for(const width of [320,390,560,768,1280]){
      await page.setViewportSize({width,height:844});
      const geometry=await page.locator('.survey-timing-form[open]').evaluate(form=>{
        const grid=form.querySelector('.timing-time-grid');
        const fields=[...grid.querySelectorAll('input')].map(input=>{
          const {top,left,right,height}=input.getBoundingClientRect();
          return {top,left,right,height};
        });
        return {fields,box:grid.getBoundingClientRect().toJSON(),
          stacked:getComputedStyle(grid).gridTemplateColumns.split(' ').length===1,
          overflow:form.scrollWidth>form.clientWidth+1};
      });
      assert.equal(geometry.overflow,false,'Timing form overflow at '+width);
      assert.equal(geometry.stacked,width<768,'Responsive timing layout at '+width);
      assert.ok(geometry.fields.every(e=>e.height===44&&e.left>=geometry.box.left-1&&e.right<=geometry.box.right+1));
      if(geometry.stacked)assert.ok(geometry.fields.every((e,i,a)=>!i||(e.left===a[0].left&&e.top>a[i-1].top)));
      else assert.ok(geometry.fields.every(e=>e.top===geometry.fields[0].top));
    }
    await page.setViewportSize({width:390,height:844});

    await page.getByText('Daily Survey timing',{exact:true}).click();
    assert.equal(await page.locator('#survey-timing-deadline').inputValue(),'22:00');
    assert.equal(await page.locator('#survey-timing-interval').inputValue(),'30');
    await page.evaluate(()=>{surveyCloseDay=oldCloseDay;surveyCurrent=oldSurvey;});
    await page.evaluate(()=>{
      CU=roster[3];native=true;
      window.Capacitor={Plugins:{SurveyNotifications:{permissionStatus:async()=>({granted:true})},PcdpApp:{open:async()=>{window.pcdpOpened=true;}},Downloader:{saveFile:async args=>{window.saved=args;}}}};
      renderSurveys();
    });
    await page.evaluate(async()=>{await refreshSurveyPermission();renderSurveys();});
    assert.equal(await page.getByRole('button',{name:'Enable notifications',exact:true}).count(),0);
    await page.getByRole('button',{name:'Open PCDP App'}).click();
    await page.waitForFunction(()=>window.pcdpOpened);
    await page.getByRole('button',{name:'Export CSV'}).click();
    await page.waitForFunction(()=>window.saved);
    const saved=await page.evaluate(()=>window.saved);
    assert.match(saved.fileName,/^survey-status-\d{4}-\d{2}-\d{2}\.csv$/);
    assert.equal(saved.mimeType,'text/csv');
    assert.match(Buffer.from(saved.data,'base64').toString('utf8'),/மணி/);
    await page.evaluate(()=>{native=false;});
    const download=page.waitForEvent('download');
    await page.getByRole('button',{name:'Export CSV'}).click();
    assert.equal((await download).suggestedFilename(),saved.fileName);
    console.log('Mobile viewport: Close Day independent, role visibility, native CSV bridge UTF-8, and browser CSV all passed.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});


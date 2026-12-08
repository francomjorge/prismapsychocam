const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});

 try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 const jpeg=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=160;c.height=120;const x=c.getContext('2d');const g=x.createLinearGradient(0,0,160,120);g.addColorStop(0,'#365946');g.addColorStop(1,'#dbc486');x.fillStyle=g;x.fillRect(0,0,160,120);return c.toDataURL('image/jpeg',.9).split(',')[1];}),'base64');
 let streamRequests=0,modelRequests=[],diagnostics=0,snapshots=0,runtimeRequests=0,failInitial=true;
 fs.writeFileSync('/tmp/prisma-ui-jpeg.jpg',jpeg);
 let failVideo=true,prepareRequests=0;
 await page.route('**/api/video/start',r=>{prepareRequests++;assert.equal(r.request().method(),'POST');if(failVideo){failVideo=false;return r.fulfill({json:{ready:false,phase:'camera_init_error',initResult:259,captureResult:259}});}return r.fulfill({json:{ready:true,phase:'camera_prepared',initMs:42,initResult:0,captureMs:19,captureResult:0,bytes:jpeg.length,width:160,height:120,streamPort:8767}});});
 await page.route('**/stream',r=>{streamRequests++;assert.equal(new URL(r.request().url()).port,'8767');assert.equal(prepareRequests,2);return r.continue();});
 await page.route('**/lab/ui/dreamnet.mjs',r=>{runtimeRequests++;return r.continue();});
 await page.route('**/lab/models/**',r=>{modelRequests.push(r.request().url().split('/').pop());if(failInitial){failInitial=false;return r.fulfill({status:503,body:'initial failure test'});}return r.continue();});
 await page.route('**/api/diagnostics',r=>{diagnostics++;return r.fulfill({json:{jpeg_quality:18,capture_wait_ms:15,stream_send_ms:9,preview_fps:0,video_attempts:1,video_phase:'camera_init_error',video_init_result:259}});});
 await page.route('**/api/frame.jpg',r=>{snapshots++;return r.fulfill({contentType:'image/jpeg',body:jpeg});});
 await page.goto('http://127.0.0.1:8767/prisma-psycho-cam');
 assert.equal(await page.locator('#bootDebug').isChecked(),true);assert.equal(await page.locator('body').evaluate(e=>getComputedStyle(e).color),'rgb(215, 198, 162)');assert.ok(await page.locator('#bootBox').evaluate(e=>e.getBoundingClientRect().right<=innerWidth));assert.equal(await page.locator('#bootStart').isDisabled(),true);assert.equal(await page.locator('#bootVideo').isDisabled(),true);
 await page.waitForTimeout(1000);assert.equal(runtimeRequests,0);assert.equal(streamRequests,0);assert.equal(modelRequests.length,0);assert.equal(diagnostics,0);
 await page.locator('#bootInit').click();
 await page.waitForFunction(()=>document.querySelector('#boot').dataset.phase==='failed',{},{timeout:30000});assert.match(await page.locator('#logText').inputValue(),/ERROR/);
 await page.locator('#bootInit').click();
 await page.waitForFunction(()=>document.querySelector('#boot').dataset.phase==='loaded',{},{timeout:90000});
 assert.equal(await page.locator('#bootVideo').isEnabled(),true);assert.equal(await page.locator('#bootStart').isDisabled(),true);
 assert.equal(streamRequests,0);assert.equal(diagnostics,0);assert.match(await page.locator('#logText').inputValue(),/CARGA LISTA/);
 await page.locator('#bootVideo').click();await page.waitForFunction(()=>document.querySelector('#logText').value.includes('ESP VIDEO'),{},{timeout:30000});assert.match(await page.locator('#logText').inputValue(),/OV5640 camera_init_error/);assert.equal(streamRequests,0);assert.equal(diagnostics,1);assert.equal(await page.locator('#bootStart').isDisabled(),true);
 await page.locator('#bootVideo').click();await page.waitForFunction(()=>document.querySelector('#boot').dataset.phase==='video-ready',{},{timeout:60000});
 assert.equal(streamRequests,1);assert.match(await page.locator('#logText').inputValue(),/VIDEO LISTO/);
 await page.locator('#bootStart').click();assert.equal(await page.locator('#boot').isHidden(),true);
 await page.waitForFunction(()=>document.querySelector('#runtimeText').value.includes('Primer frame PSYCHO'),{},{timeout:60000});
 assert.equal(streamRequests,1,'PSYCHO must reuse video connection');
 await page.locator('#liveDebug').uncheck();const frozen=await page.locator('#runtimeText').inputValue();await page.waitForTimeout(3000);assert.equal(await page.locator('#runtimeText').inputValue(),frozen);assert.equal(diagnostics,1);assert.equal(snapshots,0);
 await page.locator('#logClose').click();
 await page.locator('#stage').dispatchEvent('pointermove');await page.locator('#settings').click();
 await page.locator('#model').selectOption('four');await page.waitForFunction(()=>document.querySelectorAll('#modelControls input').length===4,{},{timeout:90000});
 await page.locator('#stylePreset').selectOption('1');assert.equal(await page.locator('#modelControls input').nth(1).evaluate(el=>el.value),await page.locator('#modelControls input').nth(1).evaluate(el=>el.max));
 await page.locator('#model').selectOption('eyeballs');await page.waitForFunction(()=>document.querySelectorAll('#modelControls input').length===1,{},{timeout:90000});
 await page.locator('#model').selectOption('pandas');await page.waitForFunction(()=>!document.querySelector('#model').disabled&&document.querySelector('#model').value==='pandas',{},{timeout:90000});
 assert.equal(streamRequests,1);assert.ok(modelRequests.includes('four.dnw')&&modelRequests.includes('eyeballs.dnw'));assert.equal(snapshots,0);assert.equal(errors.length,0,errors.join('\n'));
 console.log('UI_PASS staged idle/load/video/psycho, one live MJPEG connection, no polling/fallback, debug freeze, three original model controls');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

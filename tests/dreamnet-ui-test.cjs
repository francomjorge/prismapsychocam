const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 // Create a real JPEG in the browser, then serve it via the same snapshot API as firmware.
 const jpeg=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=160;c.height=120;const x=c.getContext('2d');const g=x.createLinearGradient(0,0,160,120);g.addColorStop(0,'#365946');g.addColorStop(1,'#dbc486');x.fillStyle=g;x.fillRect(0,0,160,120);for(let i=0;i<20;i++){x.fillStyle=i%2?'#2d302c':'#b88a66';x.beginPath();x.ellipse(10+i*13%140,10+i*29%100,5+i%8,3+i%5,0,0,7);x.fill();}return c.toDataURL('image/jpeg',.9).split(',')[1];}),'base64');
 let requests=0,modelRequests=[],quality=10,streamRequests=0;
 await page.route('**/lab/models/**',r=>{modelRequests.push(r.request().url().split('/').pop());return r.continue();});
 const multipart=Buffer.concat([0,1,2].flatMap(()=>[Buffer.from('\r\n--prismapcamera\r\nContent-Type: image/jpeg\r\nContent-Length: '+jpeg.length+'\r\n\r\n'),jpeg]));
 await page.route('http://127.0.0.1:81/stream',r=>{streamRequests++;return r.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'multipart/x-mixed-replace;boundary=prismapcamera'},body:multipart});});
 await page.route('**/api/diagnostics',r=>r.fulfill({json:{jpeg_quality:quality,capture_wait_ms:15,stream_send_ms:9,snapshot_capture_ms:12,snapshot_send_ms:8,preview_fps:0}}));
 await page.route('**/api/camera',r=>{quality=r.request().postDataJSON().value;return r.fulfill({json:{quality}});});
 await page.route('**/api/frame.jpg',async r=>{requests++;await new Promise(res=>setTimeout(res,100));try{await r.fulfill({contentType:'image/jpeg',body:jpeg});}catch{}});
 await page.goto('http://127.0.0.1:8767/lab/ui/dream.html');
 await page.waitForFunction(()=>document.querySelector('#modelControls input')&&document.querySelector('#hint').hidden,{},{timeout:90000});
 assert.equal(await page.locator('#model').inputValue(),'pandas');assert.equal(await page.locator('#autoPerf').inputValue(),'auto');
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('JPEG'));assert.ok(requests>0);assert.ok(streamRequests>0);assert.ok(modelRequests.includes('pandas.dnw'));
 await page.locator('#stage').dispatchEvent('pointermove');await page.locator('#settings').click();
 await page.waitForFunction(()=>!document.querySelector('#quality').disabled);
 await page.locator('#quality').selectOption('18');await page.waitForFunction(()=>document.querySelector('#quality').value==='18'&&!document.querySelector('#quality').disabled);assert.equal(quality,18);
 await page.locator('#transport').selectOption('jpeg');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('JPEG'));
 await page.locator('#transport').selectOption('auto');
 const capture=page.locator('#advanced input').first();await capture.evaluate(el=>{el.value='64';el.dispatchEvent(new Event('input'));});
 await page.locator('#model').selectOption('four');await page.waitForFunction(()=>document.querySelectorAll('#modelControls input').length===4,{},{timeout:90000});
 assert.equal(await page.locator('#autoPerf').inputValue(),'manual');await page.locator('#stylePreset').selectOption('1');assert.equal(await page.locator('#modelControls input').nth(1).evaluate(el=>el.value),await page.locator('#modelControls input').nth(1).evaluate(el=>el.max));assert.equal(await page.locator('#modelControls input').first().evaluate(el=>el.value),await page.locator('#modelControls input').first().evaluate(el=>el.min));
 await page.locator('#modelControls input').nth(1).evaluate(el=>{el.value=el.max;el.dispatchEvent(new Event('input'));});
 await page.locator('#ab').click();assert.equal(await page.locator('#ab').getAttribute('aria-pressed'),'true');
 await page.locator('#ab').click();assert.equal(await page.locator('#ab').getAttribute('aria-pressed'),'false');
 await page.locator('#model').selectOption('eyeballs');await page.waitForFunction(()=>document.querySelectorAll('#modelControls input').length===1,{},{timeout:90000});
 await page.locator('#model').selectOption('pandas');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('pandas'),{},{timeout:90000});
 assert.ok(modelRequests.includes('four.dnw')&&modelRequests.includes('eyeballs.dnw'));
 // A rejected model request must not kill the active Pandas session.
 await page.route('**/lab/models/**/four.dnw',r=>r.fulfill({status:503,body:'test failure'}));
 await page.locator('#model').selectOption('four');await page.waitForFunction(()=>!document.querySelector('#model').disabled&&document.querySelector('#model').value==='pandas',{},{timeout:90000});
 // The actual browser lifecycle should retain the model and release/reopen the source.
 const beforeSuspend=requests;
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
 await page.waitForTimeout(350);
 const atSuspend=requests;await page.waitForTimeout(350);assert.equal(requests,atSuspend,'snapshot requests continued after pagehide');
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
 await page.waitForFunction(()=>document.querySelector('#hint').hidden,{},{timeout:90000});
 assert.ok(requests>beforeSuspend,'camera did not resume');
 assert.equal(await page.locator('#model').inputValue(),'pandas');
 assert.equal(errors.length,0,errors.join('\n'));
 console.log('UI_PASS original three models, MJPEG multipart + JPEG fallback, transport, JPEG quality, sliders, single-style preset, adaptive/manual controls, A/B, failed-load recovery, pagehide/pageshow; stream requests='+streamRequests+'; snapshot requests='+requests);
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

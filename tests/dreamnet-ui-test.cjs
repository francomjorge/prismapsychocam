const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 const jpeg=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=160;c.height=120;const x=c.getContext('2d');x.fillStyle='#365946';x.fillRect(0,0,160,120);x.fillStyle='#dbc486';x.fillRect(40,20,80,80);return c.toDataURL('image/jpeg',.9).split(',')[1];}),'base64');
 fs.writeFileSync('/tmp/prisma-ui-jpeg.jpg',jpeg);
 let streams=0,models=[],diag=0,snapshots=0,modules=0;
 await page.route('http://127.0.0.1:81/stream',r=>{streams++;return r.continue({url:'http://127.0.0.1:8767/stream'});});
 await page.route('**/lab/ui/dreamnet.mjs',r=>{modules++;return r.continue();});
 await page.route('**/lab/models/**',r=>{models.push(r.request().url().split('/').pop());return r.continue();});
 await page.route('**/api/diagnostics',r=>{diag++;return r.fulfill({json:{jpeg_quality:10,capture_wait_ms:10,stream_send_ms:9,preview_fps:0}});});
 await page.route('**/api/frame.jpg',r=>{snapshots++;return r.fulfill({contentType:'image/jpeg',body:jpeg});});
 await page.goto('http://127.0.0.1:8767/prisma-psycho-cam');
 assert.equal(await page.locator('#bootDebug').isChecked(),true);
 assert.equal(await page.locator('#bootVideo').isDisabled(),true);assert.equal(await page.locator('#bootPsycho').isDisabled(),true);
 await page.waitForTimeout(500);assert.equal(modules,0);assert.equal(streams,0);assert.equal(diag,0);
 await page.locator('#bootLoad').click();
 await page.waitForFunction(()=>!document.querySelector('#bootVideo').disabled,{},{timeout:90000});
 assert.equal(streams,0);assert.equal(diag,0);assert.match(await page.locator('#bootLog').inputValue(),/CARGA LISTA/);
 await page.locator('#bootVideo').click();await page.waitForFunction(()=>!document.querySelector('#bootPsycho').disabled,{},{timeout:60000});
 assert.equal(streams,1);assert.match(await page.locator('#bootLog').inputValue(),/VIDEO LISTO/);
 await page.locator('#bootPsycho').click();assert.equal(await page.locator('#boot').isHidden(),true);
 await page.waitForFunction(()=>document.querySelector('#bootLog').value.includes('PRIMER FRAME PSYCHO'),{},{timeout:60000});
 assert.equal(streams,1);assert.equal(diag,0);assert.equal(snapshots,0);
 await page.locator('#stage').dispatchEvent('pointermove');await page.locator('#settings').click();
 await page.locator('#runtimeDebug').uncheck();const before=diag;await page.waitForTimeout(4000);assert.equal(diag,before);
 await page.locator('#advanced input').first().evaluate(el=>{el.value='64';el.dispatchEvent(new Event('input'));});
 await page.locator('#model').selectOption('four');await page.waitForFunction(()=>document.querySelectorAll('#modelControls input').length===4,{},{timeout:90000});
 await page.locator('#model').selectOption('eyeballs');await page.waitForFunction(()=>document.querySelectorAll('#modelControls input').length===1,{},{timeout:90000});
 await page.locator('#model').selectOption('pandas');await page.waitForFunction(()=>!document.querySelector('#model').disabled&&document.querySelector('#model').value==='pandas',{},{timeout:90000});
 assert.ok(models.includes('pandas.dnw')&&models.includes('four.dnw')&&models.includes('eyeballs.dnw'));
 assert.equal(snapshots,0);assert.equal(errors.length,0,errors.join('\n'));
 console.log('UI_PASS 004B original model controls, manual gates, single MJPEG, no HTTP polling or snapshot fallback');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

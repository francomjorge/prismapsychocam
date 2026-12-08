import test from 'node:test';
import assert from 'node:assert/strict';
import {assess,recommend,percentile,band} from '../browser/core/assessment.mjs';
const row=(size,outFps,rxFps=20,gapP95=65,invalid=0)=>assess({processor:'model',size,octaves:1,outFps,rxFps,gapP95,invalid,received:60,completed:Math.round(outFps*3)});
test('thresholds distinguish actual source, output, gaps and invalid frames',()=>{assert.equal(row(96,19).status,'green');assert.equal(row(96,14).status,'yellow');assert.equal(row(192,5.1,18.8,195).status,'red');assert.equal(row(96,19,20,65,2).status,'red');assert.equal(band(null,18,10),'unknown');});
test('largest green is recommended, never extrapolated or untested',()=>{assert.equal(recommend([row(64,20),row(96,19),row(128,14),row(192,5)]).size,96);});
test('fallback preserves fastest usable measured result and labels low performance',()=>{const result=recommend([row(64,8),row(96,7.9),row(128,5)]);assert.equal(result.size,96);assert.equal(result.status,'red');assert.equal(recommend([]),null);});
test('p95 is measured from actual samples and unavailable for empty arrays',()=>{assert.equal(percentile([1,2,3,100],.95),100);assert.equal(percentile([],.95),null);});

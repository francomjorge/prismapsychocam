import test from 'node:test';
import assert from 'node:assert/strict';
import {createBootLog} from '../browser/core/boot-log.mjs';
test('startup logs always retained, live capture is opt-in',()=>{let time=0;const l=createBootLog({clock:()=>time,limit:3});l.setPhase('initializing');l.write('INFO','boot');time=100;l.write('OK','warmup');l.setPhase('running');assert.equal(l.write('PERF','off'),false);assert.match(l.text(),/warmup/);l.setLive(true);assert.equal(l.write('PERF','on'),true);l.write('WARN','last');l.write('PERF','new');l.write('WARN','newest');assert.equal(l.count,5);assert.match(l.text(),/boot/);assert.doesNotMatch(l.text(),/\[PERF\] on/);l.setLive(false);assert.equal(l.write('PERF','off again'),false);});

import test from 'node:test';
import assert from 'node:assert/strict';
import {nextSize} from '../browser/core/adaptive.mjs';
test('observed Four overload reduces inference to 80 or 96 without changing model',()=>{let size=nextSize({size:192,gpuMs:193.5,rxFps:18.8,outFps:5.1,ceiling:192});assert.ok(size>=64&&size<=96);});
test('no upscale until stable',()=>{assert.equal(nextSize({size:96,gpuMs:20,rxFps:20,outFps:20,stable:2}),96);assert.equal(nextSize({size:96,gpuMs:20,rxFps:20,outFps:20,stable:3}),112);});
test('slow network does not demand impossible FPS',()=>assert.equal(nextSize({size:128,gpuMs:55,rxFps:10,outFps:10}),128));
test('no GPU timer uses output rate and respects floor',()=>{assert.equal(nextSize({size:128,gpuMs:null,rxFps:20,outFps:7}),112);assert.equal(nextSize({size:64,gpuMs:500,rxFps:20,outFps:2}),64);});

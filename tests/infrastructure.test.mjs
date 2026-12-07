import test from 'node:test';
import assert from 'node:assert/strict';
import {createLatestFrameQueue} from '../browser/core/latest-frame.mjs';
import {createSupervisor} from '../browser/core/supervisor.mjs';
import {validateParameters} from '../browser/core/parameters.mjs';
import {createRegistry} from '../browser/core/registry.mjs';
import original from '../browser/engines/original/index.mjs';
test('latest frame replaces and releases pending frame',()=>{
 const released=[];const q=createLatestFrameQueue(f=>released.push(f.sequence));
 q.submit({sequence:1,receivedAt:0});q.submit({sequence:2,receivedAt:1});
 assert.deepEqual(released,[1]);assert.equal(q.dropped,1);assert.equal(q.take().sequence,2);assert.equal(q.take(),null);
});
test('parameter range validation',()=>{
 const schema=[{id:'strength',type:'number',min:0,max:1,default:.5}];
 assert.equal(validateParameters(schema).strength,.5);
 assert.throws(()=>validateParameters(schema,{strength:2}));
});
test('engine failure falls back to original',async()=>{
 const r=createRegistry();r.register(original);r.register({id:'broken',apiVersion:1,parameters:[],create:()=>({process(){throw Error('failure')},reset(){},dispose(){}})});
 const errors=[];const s=createSupervisor(r,{},e=>errors.push(e));
 await s.select('broken');const frame={sequence:1,receivedAt:0};
 assert.equal(await s.process(frame),frame);assert.equal(s.id,'original');assert.equal(errors.length,1);await s.dispose();
});

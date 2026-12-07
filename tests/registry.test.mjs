import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../browser/core/registry.mjs';
import {registry} from '../browser/engines/index.mjs';
test('original returns the same frame without processing', () => {
  const frame = {sequence: 1};
  const engine = registry.get('original').create();
  assert.equal(engine.process(frame), frame);
  engine.reset(); engine.dispose();
});
test('reject duplicate and invalid descriptors', () => {
  const r = createRegistry();
  const d = registry.get('original');
  r.register(d);
  assert.throws(() => r.register(d));
  assert.throws(() => r.register({id:'bad',apiVersion:2}));
});

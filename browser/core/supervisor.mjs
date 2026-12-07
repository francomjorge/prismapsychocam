import {validateParameters} from './parameters.mjs';
// Serialized calls only. Frames remain caller-owned; engines must not close input.
export function createSupervisor(registry, context = {}, report = () => {}) {
  let active = null, id = null, params = {};
  async function select(next, values = {}) {
    const d = registry.get(next);
    if (!d) throw new Error('Unknown engine: ' + next);
    const validated = validateParameters(d.parameters, values);
    const instance = await d.create(context);
    if (!instance || ['process','reset','dispose'].some(k => typeof instance[k] !== 'function')) {
      await instance?.dispose?.(); throw new TypeError('Invalid engine instance');
    }
    const previous = active;
    active = instance; id = next; params = validated;
    try { await previous?.dispose(); } catch (error) { report({stage:'dispose',error}); }
  }
  return {
    select,
    async process(frame) {
      if (!active) return frame;
      try {
        const output = await active.process(frame, params);
        if (!output || output.sequence !== frame.sequence) throw new Error('Invalid output sequence');
        return output;
      } catch (error) {
        report({stage:'process',engine:id,error});
        try { await select('original'); } catch (fallbackError) { report({stage:'fallback',error:fallbackError}); }
        return frame;
      }
    },
    setParameters(values) { if (id) params = validateParameters(registry.get(id).parameters, values); },
    async reset() { await active?.reset(); },
    async dispose() { const previous = active; active = null; id = null; await previous?.dispose(); },
    get id() { return id; }
  };
}

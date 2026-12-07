export function createRegistry() {
  const engines = new Map();
  return Object.freeze({
    register(descriptor) {
      if (!descriptor || descriptor.apiVersion !== 1 ||
          typeof descriptor.id !== 'string' ||
          !/^[a-z][a-z0-9-]*$/.test(descriptor.id) ||
          typeof descriptor.create !== 'function') {
        throw new TypeError('Invalid engine descriptor');
      }
      if (engines.has(descriptor.id)) throw new Error('Duplicate engine: ' + descriptor.id);
      engines.set(descriptor.id, Object.freeze({...descriptor}));
    },
    get(id) { return engines.get(id); },
    list() { return [...engines.values()]; }
  });
}

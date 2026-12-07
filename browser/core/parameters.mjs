export function validateParameters(schema = [], values = {}) {
  const out = {};
  for (const p of schema) {
    const value = Object.hasOwn(values, p.id) ? values[p.id] : p.default;
    if (p.type === 'number') {
      if (!Number.isFinite(value) || value < p.min || value > p.max) throw new RangeError(p.id);
    } else if (p.type === 'boolean') {
      if (typeof value !== 'boolean') throw new TypeError(p.id);
    } else if (p.type === 'enum') {
      if (!p.options.includes(value)) throw new RangeError(p.id);
    } else throw new TypeError('Unsupported parameter: ' + p.id);
    out[p.id] = value;
  }
  return out;
}

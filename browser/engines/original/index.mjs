export default Object.freeze({
  id: 'original',
  apiVersion: 1,
  label: 'Original',
  parameters: [],
  create() {
    return {
      process(frame) { return frame; },
      reset() {},
      dispose() {}
    };
  }
});

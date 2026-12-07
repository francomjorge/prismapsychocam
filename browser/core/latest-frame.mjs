// Queue owns submitted frames until taken. Ownership transfers to consumer on take.
export function createLatestFrameQueue(release = () => {}) {
  let pending = null, dropped = 0;
  return {
    submit(frame) {
      if (!frame || !Number.isSafeInteger(frame.sequence) || !Number.isFinite(frame.receivedAt)) throw new TypeError('Invalid frame');
      if (pending) { release(pending); dropped++; }
      pending = frame;
    },
    take() { const frame = pending; pending = null; return frame; },
    clear() { if (pending) release(pending); pending = null; },
    get dropped() { return dropped; }
  };
}

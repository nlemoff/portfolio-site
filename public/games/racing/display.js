// Keep all effects through the first two changes in resolution.
const detail = [
  { scale: 1,   shadow: 2048, quality: 0 },
  { scale: .85, shadow: 2048, quality: 0 },
  { scale: .70, shadow: 2048, quality: 0 },
  { scale: .65, shadow: 1536, quality: 1 },
  { scale: .60, shadow: 1024, quality: 2 },
  { scale: .55, shadow: 768,  quality: 3 },
];

export function createAutoResolution() {
  let level = 0, elapsedMs = 0, draws = 0, busyFrames = 0, fastSeconds = 0;
  let lastOverload = false;
  function reset() {
    lastOverload = false;
    level = elapsedMs = draws = busyFrames = fastSeconds = 0;
  }
  function sample(intervalMs, workMs, skipped) {
    elapsedMs += Math.min(100, intervalMs);
    if (!skipped) draws++;
    if (skipped || workMs > 1000 / 60) busyFrames++;
    if (elapsedMs < 1000) return false;
    // A display can limit the refresh rate even when the CPU and GPU have time to spare.
    const averageMs = elapsedMs / Math.max(1, draws);
    const overloaded = averageMs > 20 && busyFrames >= Math.max(2, draws * .1);
    fastSeconds = averageMs < 17.6 || !busyFrames ? fastSeconds + 1 : 0;
    elapsedMs = draws = busyFrames = 0;
    // A buffer resize can cost a frame. Confirm a brief slowdown before the resize.
    // Keep the immediate response below 40 fps.
    const reduce = overloaded && (lastOverload || averageMs >= 25);
    lastOverload = overloaded;
    if (reduce && level < detail.length - 1) level++;
    else if (fastSeconds >= 4 && level > 0) level--;
    else return false;
    fastSeconds = 0;
    return true;
  }
  return { get current() { return detail[level]; }, sample, reset };
}

// The HDR color and depth buffers must support the same sample count.
export function sceneSamples(gl) {
  const counts = format => gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) ?? [];
  const color = counts(gl.RGBA16F), depth = counts(gl.DEPTH_COMPONENT24);
  const supports = n => color.includes(n) && depth.includes(n);
  const two = supports(2), four = supports(4);
  return (width, height, conditions = {}) => {
    // At 4K, wet reflections under the floodlights can delay the next steering frame.
    const wetNight = conditions.handling === 'damp' && conditions.lighting === 'floodlights';
    if (two && (!four || (wetNight && width * height > 4250000))) return 2;
    return four ? 4 : 0;
  };
}

// Keep the GPU close to the current steering input. Never wait on the main thread.
export function frameQueue(gl) {
  const pending = [];
  function full() {
    while (pending.length) {
      const status = gl.clientWaitSync(pending[0], 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) break;
      gl.deleteSync(pending.shift());
    }
    // The browser can report two pending frames while the GPU has time for a third.
    return pending.length >= 3;
  }
  function submit() {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) pending.push(sync);
  }
  function reset() {
    for (const sync of pending) gl.deleteSync(sync);
    pending.length = 0;
  }
  return { full, submit, reset };
}

// One row per tire. Each texel holds a short line in track coordinates and its expiration time.
// Keep the lap an integer number of rows long so the last line meets the first at the finish.
export function waterPaths(length) {
  const width = 1024;
  const segments = width * Math.ceil(length / (.25 * width));
  const density = segments / length;
  const data = new Float32Array(4 * width * 4);
  const previous = Array(4).fill(null);
  const wrap = x => (x + segments) % segments;

  function clear() {
    data.fill(0);
    previous.fill(null);
  }

  function contact(wheel, point, expires) {
    const last = previous[wheel];
    previous[wheel] = point;
    if (!last || !point) return false;
    const start = last.s * density;
    let end = point.s * density;
    // The pit lane has a separate, open interval after the closed circuit.
    const inPit = point.s > length;
    if (inPit !== (last.s > length)) return false;
    if (!inPit) {
      if (end - start > segments / 2) end -= segments;
      if (start - end > segments / 2) end += segments;
    }
    const ds = end - start;
    // A replay seek or a reset must not draw a stripe across the circuit.
    if (!ds || Math.abs(ds) > 5 * density || Math.abs(point.d - last.d) > Math.abs(ds) / density) return false;
    const slope = (point.d - last.d) / ds;
    const first = ds > 0 ? Math.floor(start) : Math.ceil(end);
    const stop = ds > 0 ? Math.floor(end) : Math.ceil(start);
    for (let i = first; i < stop; i++) {
      const segment = inPit ? i : wrap(i);
      const offset = 4 * (wheel * width + segment % width);
      // The absolute segment number rejects old marks after the circular buffer wraps.
      data[offset] = segment;
      data[offset + 1] = last.d + slope * (i - start);
      data[offset + 2] = slope;
      data[offset + 3] = expires;
    }
    return stop > first;
  }

  return { data, width, density, clear, contact };
}

// Position samples keep the original [x, y, heading] format.
// Each optional motion sample uses 12 bytes for the car and 4 bytes per wheel.
const stride = 28;
const maxSamples = 4096;
const mix = (a, b, t) => a + (b - a) * t;
const quantize = (x, min, max) => Math.max(min, Math.min(max, Math.round(x)));

// Keep the state from the start of the physics step. A line crossing can split that step.
export function copySample(out, car) {
  out.x = car.x;
  out.y = car.y;
  out.psi = car.psi;
  out.delta = car.delta;
  out.thr = car.thr;
  out.brk = car.brk;
  out.vx = car.vx;
  out.vy = car.vy;
  out.ax = car.ax;
  out.ay = car.ay;
  out.r = car.r;
  out.rev = car.rev;
  for (let i = 0; i < 4; i++) {
    out.w[i] = car.w[i];
    out.Fz[i] = car.Fz[i];
    out.slip[i] = car.slip[i];
    out.kerb[i] = car.kerb[i];
    out.off[i] = car.off[i];
  }
}

export function recordDistance(trace, from, to, elapsed, step, a, b, spacing, length) {
  if (to <= from || to - from > 20) return;
  while (trace.k < trace.t.length) {
    const k = trace.k, distance = Math.min(length, k * spacing);
    // After a reverse crossing the car can move forward just behind the
    // start line. Record a sample only when this step crosses its distance.
    if (distance < from || distance > to) break;
    const f = (distance - from) / (to - from);
    trace.t[k] = Math.max(0, elapsed - (1 - f) * step);
    trace.spd[k] = Math.hypot(mix(a.vx, b.vx, f), mix(a.vy, b.vy, f)) * 3.6;
    trace.thr[k] = mix(a.thr, b.thr, f);
    trace.brk[k] = mix(a.brk, b.brk, f);
    trace.k++;
  }
}

// The last interval can be shorter than the other intervals.
export function valueAtDistance(values, distance, spacing, length) {
  const d = Math.min(length, Math.max(0, distance));
  const i = Math.min(values.length - 2, Math.floor(d / spacing));
  const start = i * spacing;
  return mix(values[i], values[i + 1], (d - start) / Math.min(spacing, length - start));
}

function encodeMotion(data, offset, a, b, t) {
  const state = t < .5 ? a : b;
  data.setInt16(offset, quantize(mix(a.delta, b.delta, t) * 32767, -32767, 32767));
  data.setUint8(offset + 2, quantize(mix(a.thr, b.thr, t) * 255, 0, 255));
  data.setUint8(offset + 3, quantize(mix(a.brk, b.brk, t) * 255, 0, 255));
  data.setInt16(offset + 4, quantize(mix(a.vx, b.vx, t) * 256, -32768, 32767));
  data.setInt16(offset + 6, quantize(mix(a.vy, b.vy, t) * 256, -32768, 32767));
  data.setInt8(offset + 8, quantize(mix(a.ax, b.ax, t) * 4, -128, 127));
  data.setInt8(offset + 9, quantize(mix(a.ay, b.ay, t) * 4, -128, 127));
  data.setInt8(offset + 10, quantize(mix(a.r, b.r, t) * 32, -128, 127));
  data.setUint8(offset + 11, state.rev ? 1 : 0);
  for (let i = 0; i < 4; i++) {
    const wheel = offset + 12 + 4 * i;
    data.setInt16(wheel, quantize(mix(a.w[i], b.w[i], t) * 32, -32768, 32767));
    data.setUint8(wheel + 2, quantize(mix(a.Fz[i], b.Fz[i], t) / 16, 0, 255));
    const slip = quantize(mix(a.slip[i], b.slip[i], t) * 16, 0, 63);
    // The saved format has one bit per surface. Record the surface under most of the tread.
    const surface = state.off[i] >= .5 ? 64 : state.kerb[i] >= .5 ? 128 : 0;
    data.setUint8(wheel + 3, slip | surface);
  }
}

export function lapRecorder() {
  const d = [];
  const bytes = new Uint8Array(maxSamples * stride);
  const data = new DataView(bytes.buffer);
  let dt = .05;

  function append(a, b, t) {
    // Bound memory on very long laps. Keep the start line and every other sample.
    if (d.length === maxSamples * 3) {
      for (let i = 1; i < maxSamples / 2; i++) {
        d.copyWithin(3 * i, 6 * i, 6 * i + 3);
        bytes.copyWithin(stride * i, 2 * stride * i, (2 * i + 1) * stride);
      }
      d.length /= 2;
      dt *= 2;
    }
    encodeMotion(data, d.length / 3 * stride, a, b, t);
    d.push(mix(a.x, b.x, t), mix(a.y, b.y, t), mix(a.psi, b.psi, t));
  }

  // A physics step is shorter than a sample interval.
  function sample(a, b, elapsed, step) {
    const next = d.length / 3 * dt;
    if (next <= elapsed + 1e-9) append(a, b, Math.min(1, Math.max(0, 1 + (next - elapsed) / step)));
  }

  function finish(a, b, elapsed, step, duration) {
    if (d.length / 3 * dt < duration - 1e-9) sample(a, b, elapsed, step);
    if ((d.length / 3 - 1) * dt < duration - 1e-9) append(a, b, 1 + (duration - elapsed) / step);
    const size = d.length / 3 * stride;
    let binary = '';
    for (let i = 0; i < size; i += 8192) {
      binary += String.fromCharCode(...bytes.subarray(i, Math.min(size, i + 8192)));
    }
    return { dt, duration, d: d.map(v => +v.toFixed(3)), motion: btoa(binary) };
  }

  return { d, sample, finish };
}

export function readMotion(ghost) {
  const size = ghost.d.length / 3 * stride;
  if (typeof ghost.motion !== 'string' || ghost.motion.length !== 4 * Math.ceil(size / 3)) return null;
  let binary;
  try {
    binary = atob(ghost.motion);
  } catch {
    return null;
  }
  if (binary.length !== size) return null;
  const data = new DataView(Uint8Array.from(binary, c => c.charCodeAt(0)).buffer);
  return (car, frame, t) => {
    const a = frame * stride, b = a + stride;
    const state = t < .5 ? a : b;
    car.delta = mix(data.getInt16(a), data.getInt16(b), t) / 32767;
    car.thr = mix(data.getUint8(a + 2), data.getUint8(b + 2), t) / 255;
    car.brk = mix(data.getUint8(a + 3), data.getUint8(b + 3), t) / 255;
    car.vx = mix(data.getInt16(a + 4), data.getInt16(b + 4), t) / 256;
    car.vy = mix(data.getInt16(a + 6), data.getInt16(b + 6), t) / 256;
    car.ax = mix(data.getInt8(a + 8), data.getInt8(b + 8), t) / 4;
    car.ay = mix(data.getInt8(a + 9), data.getInt8(b + 9), t) / 4;
    car.r = mix(data.getInt8(a + 10), data.getInt8(b + 10), t) / 32;
    car.rev = data.getUint8(state + 11) === 1;
    for (let i = 0; i < 4; i++) {
      const wheel = 12 + 4 * i;
      car.w[i] = mix(data.getInt16(a + wheel), data.getInt16(b + wheel), t) / 32;
      car.Fz[i] = mix(data.getUint8(a + wheel + 2), data.getUint8(b + wheel + 2), t) * 16;
      car.slip[i] = mix(data.getUint8(a + wheel + 3) & 63, data.getUint8(b + wheel + 3) & 63, t) / 16;
      const flags = data.getUint8(state + wheel + 3);
      car.off[i] = (flags >> 6) & 1;
      car.kerb[i] = flags >> 7;
    }
  };
}

// Export the original replay samples. The finish line can fall between two regular samples.
export function lapCsv(ghost) {
  if (!ghost?.d || ghost.d.length < 6 || ghost.d.length % 3 || !(ghost.dt > 0)) return null;
  const read = readMotion(ghost);
  if (!read || !Number.isFinite(ghost.duration)) return null;
  const columns = [
    'time_s', 'x_m', 'y_m', 'heading_deg', 'speed_kmh', 'steer_deg', 'throttle_pct', 'brake_pct',
    'longitudinal_m_s2', 'lateral_m_s2', 'yaw_deg_s', 'reverse',
  ];
  for (const tire of ['fl', 'fr', 'rl', 'rr']) {
    columns.push(tire + '_wheel_rad_s', tire + '_load_n', tire + '_slip_index', tire + '_surface');
  }
  const lines = [columns.join(',')];
  const car = { w: [], Fz: [], slip: [], kerb: [], off: [] };
  const degrees = radians => (radians * 180 / Math.PI).toFixed(2);
  const last = ghost.d.length / 3 - 1;
  for (let i = 0; i <= last; i++) {
    if (i === last) read(car, last - 1, 1);
    else read(car, i, 0);
    const seconds = i === last ? ghost.duration : i * ghost.dt;
    const row = [
      seconds.toFixed(6), ghost.d[3 * i], ghost.d[3 * i + 1], degrees(ghost.d[3 * i + 2]),
      (Math.hypot(car.vx, car.vy) * 3.6).toFixed(2), degrees(car.delta),
      (car.thr * 100).toFixed(1), (car.brk * 100).toFixed(1),
      car.ax, car.ay, degrees(car.r), Number(car.rev),
    ];
    for (let j = 0; j < 4; j++) {
      const surface = car.off[j] ? 'grass' : car.kerb[j] ? 'curb' : 'pavement';
      row.push(car.w[j], car.Fz[j], car.slip[j], surface);
    }
    lines.push(row.join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

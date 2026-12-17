import { CubicBezierCurve, Vector2 } from 'three';
import { DELTA_MAX } from './driveline.js';
import { tireLoads } from './road.js';
import { readMotion } from './telemetry.js';

// Keep the speed profile outside the saved ghost format.
const demoProfiles = new WeakMap();

// Match the position, speed, and direction at each point of the simulated lap.
export function demoLap({ X, Y, N, v, tAt, lap }) {
  const points = Array.from(X, (x, i) => new Vector2(x, Y[i]));
  const velocity = points.map((p, i) => {
    const before = p.clone().sub(points[(i + N - 1) % N]).normalize();
    const after = points[(i + 1) % N].clone().sub(p).normalize();
    return before.add(after).setLength(v[i]);
  });
  const path = new CubicBezierCurve();
  const frames = Math.ceil(lap / .05), dt = lap / frames;
  const d = new Float64Array((frames + 1) * 3);
  const distance = new Float64Array(N + 1);
  let frame = 0, heading = 0;
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, duration = tAt[i + 1] - tAt[i];
    distance[i + 1] = distance[i] + (v[i] + v[j]) * duration / 2;
    // A cubic Bézier curve has an endpoint derivative of three times its control arm.
    path.v0 = points[i];
    path.v1.copy(points[i]).addScaledVector(velocity[i], duration / 3);
    path.v2.copy(points[j]).addScaledVector(velocity[j], -duration / 3);
    path.v3 = points[j];
    const lastFrame = i === N - 1 ? frames : Math.floor(tAt[i + 1] / dt);
    for (; frame <= lastFrame; frame++) {
      const u = Math.min(1, (frame * dt - tAt[i]) / duration);
      const position = path.getPoint(u), tangent = path.getTangent(u);
      const angle = tangent.angle() - heading;
      heading += Math.atan2(Math.sin(angle), Math.cos(angle));
      d.set([position.x, position.y, heading], frame * 3);
    }
  }
  // The line has short segments at tight bends. Average their headings across the lap seam.
  const turn = d.at(-1) - d[2];
  let before = d.at(-4) - turn;
  for (let i = 2; i < d.length - 3; i += 3) {
    const current = d[i];
    d[i] = .25 * (before + 2 * current + d[i + 3]);
    before = current;
  }
  d[d.length - 1] = d[2] + turn;
  const trace = { dt, d };
  // The next lap calculation reuses the speed array.
  demoProfiles.set(trace, { tAt, v: v.slice(), distance });
  return trace;
}

// A lap can end between two samples. Older ghosts end at their last whole interval.
function lapDuration(ghost) {
  const { d, dt, duration } = ghost;
  const last = d.length / 3 - 1;
  return Number.isFinite(duration) && duration > (last - 1) * dt && duration <= last * dt + 1e-9 ? duration : last * dt;
}

function frameAt(ghost, seconds, duration) {
  const { dt } = ghost, last = ghost.d.length / 3 - 2;
  const frame = Math.min(Math.floor(seconds / dt), last);
  const tail = duration - last * dt;
  const step = frame === last ? tail : dt;
  const next = frame === last - 1 ? tail : dt;
  const t = Math.min(1, (seconds - frame * dt) / step);
  // Express the centered tangents in units of this interval. The last interval can be short.
  return { frame, t, step, from: step / (dt + step), to: step / (step + next) };
}

// Cubic Hermite interpolation keeps velocity continuous between samples. Hold a stopped car still.
function interpolate(values, i, stride, { t, from, to }) {
  const a = values[i], b = values[i + stride], delta = b - a;
  if (delta === 0 || t <= 0) return a;
  if (t === 1) return b;
  const before = values[i - stride], after = values[i + 2 * stride];
  const start = before === undefined ? delta : before === a ? 0 : (b - before) * from;
  const end = after === undefined ? delta : after === b ? 0 : (after - a) * to;
  return a + t * delta + t * (1 - t) * ((1 - t) * (start - delta) + t * (delta - end));
}

function position(ghost, sample) {
  const i = sample.frame * 3;
  const value = j => interpolate(ghost.d, j, 3, sample);
  return { x: value(i), y: value(i + 1), psi: value(i + 2) };
}

export function ghostAt(ghost, seconds) {
  if (!ghost || !(ghost.dt > 0) || !ghost.d || ghost.d.length < 6) return null;
  const duration = lapDuration(ghost);
  if (!(seconds >= 0 && seconds <= duration)) return null;
  return position(ghost, frameAt(ghost, seconds, duration));
}

// Integrate the signed wheel speeds once. A seek must give the same wheel angles as continuous playback.
function wheelAngles(ghost, vehicle, duration, motion) {
  const { d, dt } = ghost;
  const count = d.length / 3;
  const angles = new Float64Array(count * 4);
  const speeds = motion && new Float32Array(count * 4);
  if (motion) {
    const state = { w: [], Fz: [], slip: [], off: [], kerb: [] };
    for (let i = 0; i < count; i++) {
      motion(state, Math.min(i, count - 2), i === count - 1 ? 1 : 0);
      speeds.set(state.w, i * 4);
    }
  }
  for (let i = 1; i < count; i++) {
    const a = 3 * (i - 1), b = a + 3;
    const step = i === count - 1 ? duration - (i - 1) * dt : dt;
    const dx = d[b] - d[a], dy = d[b + 1] - d[a + 1];
    const heading = .5 * (d[b + 2] + d[a + 2]);
    const forward = dx * Math.cos(heading) + dy * Math.sin(heading);
    const turn = .5 * vehicle.tw * (d[b + 2] - d[a + 2]);
    for (let j = 0; j < 4; j++) {
      const k = 4 * i + j;
      const rotation = speeds ? .5 * step * (speeds[k - 4] + speeds[k])
        : (forward + (j % 2 ? turn : -turn)) / vehicle.rw;
      angles[k] = angles[k - 4] - rotation;
    }
  }
  return (car, sample) => {
    const { frame, t, step } = sample;
    for (let j = 0; j < 4; j++) {
      const k = frame * 4 + j;
      car.spin[j] = speeds ? angles[k] - .5 * step * t * (speeds[k] + car.w[j])
        : interpolate(angles, k, 4, sample);
    }
  };
}

// The lap solver uses constant acceleration between consecutive speed samples.
// A centered position estimate can apply the brakes before the car reaches a braking zone.
function demoMotion(car, { tAt, v, distance }, seconds, vehicle, initialHeading) {
  let i = 0, end = v.length;
  while (end - i > 1) {
    const mid = (i + end) >> 1;
    if (tAt[mid] <= seconds) i = mid;
    else end = mid;
  }
  const next = (i + 1) % v.length;
  car.ax = (v[next] - v[i]) / (tAt[i + 1] - tAt[i]);
  car.vx = v[i] + car.ax * (seconds - tAt[i]);
  car.vy = 0;
  car.ay = car.vx * car.r;
  // Integrate speed along the road. Each side travels a different distance through a turn.
  const travel = distance[i] + (v[i] + car.vx) * (seconds - tAt[i]) / 2;
  const turn = vehicle.tw * (car.psi - initialHeading) / 2;
  for (let j = 0; j < 4; j++) car.spin[j] = -(travel + (j % 2 ? turn : -turn)) / vehicle.rw;
}

// Older laps have only positions. A wider interval reduces noise from millimeter rounding.
function estimateMotion(car, ghost, seconds, duration, vehicle, road, air) {
  const half = Math.min(duration / 2, Math.max(.1, ghost.dt));
  const center = Math.max(half, Math.min(seconds, duration - half));
  const a = ghostAt(ghost, Math.max(0, center - half));
  const b = ghostAt(ghost, Math.min(duration, center + half));
  car.r = (b.psi - a.psi) / (2 * half);
  const profile = demoProfiles.get(ghost);
  if (profile) demoMotion(car, profile, seconds, vehicle, ghost.d[2]);
  else {
    const middle = ghostAt(ghost, center);
    const c = Math.cos(car.psi), s = Math.sin(car.psi);
    const ax = (b.x + a.x - 2 * middle.x) / (half * half);
    const ay = (b.y + a.y - 2 * middle.y) / (half * half);
    const dx = (b.x - a.x) / (2 * half) + (seconds - center) * ax;
    const dy = (b.y - a.y) / (2 * half) + (seconds - center) * ay;
    car.vx = dx * c + dy * s;
    car.vy = dy * c - dx * s;
    car.ax = ax * c + ay * s;
    car.ay = ay * c - ax * s;
  }
  car.rev = car.vx < -.5;
  const slope = road?.sample(car, vehicle.g);
  car.ax -= slope?.gravityX ?? 0;
  car.ay -= slope?.gravityY ?? 0;
  const speed = Math.hypot(car.vx, car.vy);
  const pressure = air * speed * speed;
  // Match the load transfer of a live lap when a recording lacks wheel loads.
  const drag = road && speed > .05 ? pressure * vehicle.CdA / (vehicle.m * speed) : 0;
  car.tireAx = car.ax + drag * car.vx;
  car.tireAy = car.ay + drag * car.vy;
  // Infer the pedal force and steering from the signed direction of travel.
  const direction = car.rev ? -1 : 1;
  const drive = vehicle.m * (direction * car.ax) + pressure * vehicle.CdA;
  const available = Math.min(vehicle.Tmax * vehicle.G * vehicle.eta / vehicle.rw, vehicle.Pmech * vehicle.eta / Math.max(speed, 1));
  car.thr = Math.min(1, Math.max(0, drive / available));
  car.brk = Math.min(1, Math.max(0, -drive * vehicle.rw / vehicle.Tbw));
  const angle = Math.atan(vehicle.L * (direction * car.r) / Math.max(1, Math.abs(car.vx)));
  car.delta = Math.max(-DELTA_MAX, Math.min(DELTA_MAX, angle));
  for (let i = 0; i < 4; i++) {
    const wheelSpeed = car.vx + (i % 2 ? 1 : -1) * car.r * vehicle.tw / 2;
    car.w[i] = wheelSpeed / vehicle.rw;
  }
  tireLoads(car, vehicle, vehicle.m * (slope?.normal ?? vehicle.g), pressure * vehicle.ClA);
}

// Each replay has its own car. A seek must project the new position on the complete circuit.
export function createReplay(ghost, vehicle, project, { road, air }) {
  const zeros = () => [0, 0, 0, 0];
  const car = { w: zeros(), spin: zeros(), Fz: zeros(), off: zeros(), slip: zeros(), kerb: zeros(), idx: -1 };
  const duration = lapDuration(ghost);
  const motion = readMotion(ghost);
  const rotate = motion || !demoProfiles.has(ghost) ? wheelAngles(ghost, vehicle, duration, motion) : null;
  let lastTime = -Infinity;
  function update(seconds) {
    if (!(seconds >= 0 && seconds <= duration)) return false;
    const sample = frameAt(ghost, seconds, duration);
    Object.assign(car, position(ghost, sample));
    const hint = Math.abs(seconds - lastTime) > .25 ? -1 : car.idx;
    const { idx, s, d, pit } = project(car.x, car.y, hint, 12);
    car.pit = pit;
    car.idx = idx;
    car.s = s;
    car.d = d;
    if (motion) motion(car, sample.frame, sample.t);
    else estimateMotion(car, ghost, seconds, duration, vehicle, road, air);
    rotate?.(car, sample);
    car.rpm = Math.abs(car.w[2] + car.w[3]) * vehicle.G * 15 / Math.PI;
    lastTime = seconds;
    return true;
  }
  return { car, duration, update };
}

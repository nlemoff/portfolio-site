// A test driver that steers along the racing line and presses only the pedal that the guide asks for.
import { createModel } from '../../art/racing_tables.mjs';
import { readGuidance } from '../../public/games/racing/guidance.js';
import { envelopes, lineOffsets } from '../../public/games/racing/tables.js';

const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
const step = 1 / 240;

export function setup({ track, car, layout = 'mapped', handling = 'simulation', assist = true }) {
  const model = createModel({ envelopes, lineOffsets });
  Object.assign(model.prefs, { layout, handling, assist });
  model.loadLayout(track);
  model.applyCar(car);
  model.buildLap();
  return model;
}

// An on/off key gives full pressure with ABS. Without it, the game applies the key gradually.
function keyPedals({ car, VP, prefs, motorForce }, action, speed) {
  const power = action === 'power', brake = action === 'brake';
  if (prefs.assist) return { thr: Number(power), brake: Number(brake) };
  return {
    thr: power ? Math.min(1, car.thr + step / .3, VP.keyDriveForce / Math.max(1, motorForce(speed))) : 0,
    brake: brake ? Math.min(1, car.brk + 3 * step, VP.keyBrakeDecel * VP.m * VP.rw / VP.Tbw) : 0,
  };
}

// A foot follows the planned effort at the car. The line shows that effort as a color and a width.
function footPedals({ car, VP, PEAK, envFor, envAt }, cue, speed) {
  if (!cue.plan) return { thr: Number(cue.action === 'power') * .4, brake: 0 };
  const { distance, effort, count } = cue.plan;
  let n = 0;
  while (n < count - 1 && distance[n + 1] < .1 * speed) n++;
  const pedal = effort[n];
  // Without assists a driver feels the start of wheelspin or a locked wheel, and eases off.
  const thr = Math.max(...car.kap) > .9 * PEAK.k ? .3 : 1, held = Math.min(...car.kap) < -PEAK.k ? .3 : 1;
  const force = envAt(envFor(VP.id).brk, speed) * VP.m - .581 * VP.CdA * speed ** 2;
  return { thr: thr * Math.max(0, pedal), brake: held * clamp(-pedal * force * VP.rw / VP.Tbw, 0, 1) };
}

// Drive one flying lap. `delay` is the time from a change of the cue to the pedal.
export function followGuide(model, { delay = .2, analog = false } = {}) {
  const { car, track, line, VP } = model, { N } = line, limits = model.envFor(VP.id).lat;
  const runUp = 120, first = N - Math.round(runUp / track.ds);
  model.placeCar(first, 0);
  Object.assign(car, {
    x: line.X[first], y: line.Y[first], vx: line.v[first] * .85,
    psi: Math.atan2(line.Y[first + 1] - line.Y[first], line.X[first + 1] - line.X[first]),
  });
  model.syncWheels();
  const queue = [], result = { time: NaN, slide: 0, coasting: 0, trailBraking: 0, changes: 0, problem: '' };
  let near = first, driven = 0, last = car.s, start = 0, cue, shown;
  for (let t = 0; t < 200; t += step) {
    const speed = Math.max(1, Math.hypot(car.vx, car.vy));
    let gap = Infinity;
    for (let q = -4, from = near; q <= 8; q++) {
      const j = (from + q + N) % N, d = Math.hypot(line.X[j] - car.x, line.Y[j] - car.y);
      if (d < gap) [gap, near] = [d, j];
    }
    // Aim at a point on the line. Keep the front tires at their best slip angle.
    let j = near, reach = 0;
    while (reach < Math.max(3.2, .28 * speed)) {
      reach += line.len[j];
      j = (j + 1) % N;
    }
    const cos = Math.cos(car.psi), sin = Math.sin(car.psi), dx = line.X[j] - car.x, dy = line.Y[j] - car.y;
    const grip = model.envAt(limits, speed), most = grip / speed ** 2;
    const bend = clamp(2 * (dy * cos - dx * sin) / (dx * dx + dy * dy), -most, most);
    const travel = Math.atan2(car.vy + VP.a * car.r, Math.max(1, car.vx)), slip = 1.05 * model.PEAK.a;
    const delta = clamp(Math.atan(VP.L * bend) + .0016 * bend * speed ** 2 + (.08 + .5 / speed) * (bend * speed - car.r), travel - slip, travel + slip);

    cue = readGuidance(line, car, t, cue, analog);
    // The plan buffer changes on the next frame. An analog driver reads it now and needs no queue.
    queue.push(cue);
    const seen = queue.length > delay / step ? queue.shift() : queue[0];
    const pedals = analog ? footPedals(model, cue, speed) : keyPedals(model, seen.action, speed);
    model.physStep(step, { delta, ...pedals }, false);

    let ds = car.s - last;
    if (ds < -track.L / 2) ds += track.L;
    if (ds > track.L / 2) ds -= track.L;
    last = car.s;
    if (driven < runUp && driven + ds >= runUp) start = t;
    driven += ds;
    const slide = Math.abs(Math.atan2(car.vy, Math.max(1, car.vx))) * 180 / Math.PI;
    if (driven >= runUp) {
      result.slide = Math.max(result.slide, slide);
      if (!pedals.thr && !pedals.brake) result.coasting += step;
      if (pedals.brake > .05 && Math.abs(car.ay) > .42 * grip) result.trailBraking += step;
      if (shown && shown !== seen.action) result.changes++;
      shown = seen.action;
    }
    if (gap > 5 || slide > 40 || car.impact > 0) {
      result.problem = `${gap.toFixed(1)} m from the line, ${slide.toFixed(0)} degrees of slide at sample ${near}`;
      break;
    }
    if (driven >= runUp + track.L) {
      result.time = t - start;
      break;
    }
  }
  return result;
}

// Find the fastest path through each mapped circuit. Run node art/racing_lines.mjs [track], then node art/racing_tables.mjs.
// optimizeLine() in index.html gives the path with the least curvature. That path is about 2% slower than the best
// one, because it ignores where the car brakes and accelerates. This search starts there and lowers the lap time.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createModel } from './racing_tables.mjs';
import { mappedTracks } from '../public/games/racing/courses.js';
import { envelopes } from '../public/games/racing/tables.js';

const file = new URL('racing_lines.json', import.meta.url);
const cars = ['sn3', 'sn4', 'sn5'];
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
// A cubic B-spline. Its smooth shape keeps small steering corrections out of the path.
const spline = x => x < 1 ? (4 - 6 * x * x + 3 * x ** 3) / 6 : x < 2 ? (2 - x) ** 3 / 6 : 0;

// The driver keeps 4% in reserve and blends the brakes with the steering.
const limit = { grip: .96, brakeShare: f => (1 - f ** 1.6) ** (1 / 1.6) };

export function search(track, { spacing = [24, 12, 6], bend = 30, wiggle = 1000, log = () => {} } = {}) {
  const lineOffsets = {}, model = createModel({ lineOffsets, envelopes });
  Object.assign(model.prefs, { layout: 'mapped', handling: 'simulation', assist: true });
  model.loadLayout(track);
  const key = model.track.key, start = model.buildRacingLine().n;
  const { N } = model.track, { left, right } = model.lineLimits();
  const lap = { v: new Float64Array(N), phase: new Uint8Array(N) };

  const calm = model.track.K.map(k => Math.exp(-((k / .012) ** 2)));

  function measure(n) {
    lineOffsets[key] = n;
    const line = model.line = model.buildRacingLine();
    let time = 0, cost = 0;
    for (const car of cars) {
      model.applyCar(car);
      time += model.lapSim(lap, model.envFor(car), limit) / cars.length;
    }
    const { kap, len } = line;
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N, v = lap.v[i];
      // Limit how fast the cornering load can change. The lap estimate has no such limit.
      const jerk = Math.abs(kap[j] * lap.v[j] ** 2 - kap[i] * v * v) / len[i] * v;
      cost += 2e-4 * Math.max(0, jerk - 35) ** 2 * len[i] / v;
      // Keep the path straight between corners. A steering correction there gains nothing.
      cost += (bend + wiggle * calm[i]) * (kap[j] - kap[i]) ** 2 / len[i] + .02 * kap[i] ** 2 * len[i];
    }
    return { time, total: time + cost };
  }

  let n = Float64Array.from(start), best = measure(n);
  const before = best.time;
  for (const gap of spacing) {
    const count = Math.round(N / gap), step = new Float64Array(count).fill(.3);
    for (let sweep = 0; sweep < 14; sweep++) {
      const previous = best.total;
      for (let c = 0; c < count; c++) {
        if (step[c] < .01) continue;
        const center = c * N / count;
        let better = false;
        for (const direction of [1, -1]) {
          const next = Float64Array.from(n);
          for (let q = Math.ceil(center - 2 * gap); q <= center + 2 * gap; q++) {
            const i = (q % N + N) % N;
            next[i] = clamp(n[i] + direction * step[c] * 1.5 * spline(Math.abs(q - center) / gap), right[i], left[i]);
          }
          const result = measure(next);
          if (result.total >= best.total - 1e-5) continue;
          best = result;
          n = next;
          better = true;
          break;
        }
        step[c] = better ? Math.min(1, step[c] * 1.5) : step[c] * .45;
      }
      if (previous - best.total < .002) break;
    }
    log(`${key} spacing ${gap}: ${before.toFixed(2)} s to ${best.time.toFixed(2)} s`);
  }
  return { key, start, n, before, after: best.time };
}

// Drive the new path with every car and mode. Where a driver loses the car, move the path halfway back to the
// starting path. Stop when every lap that was clean before is clean again.
export function repair({ key, start, n }, track, log = () => {}) {
  const lineOffsets = {}, model = createModel({ lineOffsets, envelopes });
  model.prefs.layout = 'mapped';
  model.loadLayout(track);
  const { N } = model.track;
  function failures(path) {
    const failed = new Map();
    for (const handling of ['simulation', 'damp', 'original']) for (const assist of [true, false]) for (const car of cars) {
      Object.assign(model.prefs, { handling, assist });
      model.applyCar(car);
      lineOffsets[key] = path;
      const line = model.buildLap();
      for (const mode of ['wheel', 'keys']) {
        const { bad } = model.driveLap(line, model.envFor(car), mode);
        if (bad.length) failed.set([handling, assist, car, mode].join(' '), bad[0]);
      }
    }
    return failed;
  }
  const known = failures(start);
  let path = Float64Array.from(n);
  for (let round = 0; round < 12; round++) {
    const failed = [...failures(path)].filter(([lap]) => !known.has(lap));
    log(`${key} round ${round}: ${failed.map(([lap, at]) => lap + ' at ' + at).join(', ') || 'clean'}`);
    if (!failed.length) return path;
    const weight = new Float64Array(N);
    for (const [, at] of failed) for (let q = -45; q <= 30; q++) {
      const i = ((at + q) % N + N) % N, t = clamp(Math.min((q + 45) / 20, (30 - q) / 20), 0, 1);
      weight[i] = Math.max(weight[i], t * t * (3 - 2 * t));
    }
    path = path.map((offset, i) => offset + .5 * weight[i] * (start[i] - offset));
  }
  throw new Error(key + ': the path still has corners that the test driver cannot hold.');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const tracks = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(mappedTracks);
  for (const track of tracks) {
    const found = search(track, { log: console.log });
    const path = repair(found, track, console.log);
    // Read the file again so that searches for different tracks can run at the same time.
    let lines = {};
    try { lines = JSON.parse(readFileSync(file, 'utf8')); } catch { /* The first run creates the file. */ }
    lines[found.key] = Array.from(path, offset => Math.round(offset * 1000) / 1000);
    writeFileSync(file, JSON.stringify(lines).replaceAll('],', '],\n') + '\n');
  }
}

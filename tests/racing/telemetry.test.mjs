import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copySample, lapCsv, lapRecorder, readMotion, recordDistance, valueAtDistance } from '../../public/games/racing/telemetry.js';

function state(x) {
  return {
    x, y: -x, psi: x / 50, delta: .15, thr: .6, brk: 0, rev: false,
    vx: 20, vy: .5, ax: 2, ay: -7, r: .5,
    w: [100, 101, 97, 104], Fz: [960, 704, 928, 528],
    slip: [.5, 1.5, .25, 0], off: [0, 1, 0, 0], kerb: [1, 0, 0, 0],
  };
}

test('Position and motion use the same instant at the line and at the first sample', () => {
  const before = state(-.04), after = state(.04);
  before.thr = 1;
  before.w[0] = 80;
  const recording = lapRecorder();
  recording.sample(before, after, .002, .004);
  const a = state(.96), b = state(1.04);
  b.brk = .4;
  b.delta = -.35;
  const ghost = recording.finish(a, b, .052, .004, .051);
  assert.deepEqual(ghost.d.slice(0, 2), [0, 0]);
  assert.equal(ghost.d[3], 1);
  assert.equal(ghost.d[6], 1.02);
  assert.equal(ghost.duration, .051);
  const read = readMotion(ghost), car = state(0);
  read(car, 0, 0);
  assert.equal(car.thr, .8);
  assert.equal(car.w[0], 90);
  read(car, 1, 0);
  assert.equal(car.brk, .2);
  assert.ok(Math.abs(car.delta + .1) < 1 / 32767);
  read(car, 1, 1);
  assert.ok(Math.abs(car.brk - .3) < .002);
});

test('The CSV keeps the last partial interval and the order of the four tires', () => {
  const recording = lapRecorder();
  recording.sample(state(-.04), state(.04), .002, .004);
  const final = state(1.04);
  final.rev = true;
  final.brk = .8;
  const ghost = recording.finish(state(.96), final, .052, .004, .051);
  const [labels, ...rows] = lapCsv(ghost).trim().split('\r\n').map(line => line.split(','));
  assert.ok(rows.every(row => row.length === labels.length));
  const column = name => rows.map(row => row[labels.indexOf(name)]);
  assert.deepEqual(column('time_s').map(Number), [0, .05, .051]);
  assert.deepEqual(column('x_m').map(Number), [0, 1, 1.02]);
  assert.deepEqual(column('reverse').map(Number), [0, 1, 1]);
  assert.deepEqual(column('brake_pct').map(Number), [0, 40, 60]);
  assert.equal(column('fl_surface')[0], 'curb');
  assert.equal(column('fr_surface')[0], 'grass');
  assert.deepEqual(['fl', 'fr', 'rl', 'rr'].map(tire => Number(column(tire + '_load_n')[0])), final.Fz);
  assert.equal(Number(column('rr_wheel_rad_s')[0]), final.w[3]);
  assert.equal(Number(column('fl_slip_index')[0]), .5);
  assert.equal(lapCsv({ ...ghost, motion: null }), null);
});

test('A motion sample retains separate tire loads, lockup, surface, and reverse gear', () => {
  const a = state(0), b = state(-.2), before = state(0);
  a.rev = b.rev = true;
  a.w[2] = b.w[2] = 0;
  a.vx = b.vx = -4;
  copySample(before, a);
  a.w.fill(0);
  const recording = lapRecorder();
  recording.sample(before, before, 0, .004);
  const ghost = recording.finish(b, b, .05, .004, .05);
  const restored = state(0);
  readMotion(ghost)(restored, 0, .5);
  for (const field of ['vx', 'vy', 'rev', 'r', 'ax', 'ay', 'thr', 'brk', 'Fz', 'w', 'slip', 'off', 'kerb']) {
    assert.deepEqual(restored[field], b[field], field);
  }
  assert.equal(ghost.d.length, 6);
});

test('A small tread overlap does not change the recorded surface for the entire tire', () => {
  const a = state(0);
  a.off = [.1, .9, 0, .5];
  a.kerb = [0, .1, .6, .5];
  const recording = lapRecorder();
  recording.sample(a, a, 0, .004);
  const ghost = recording.finish(a, a, .05, .004, .05);
  const restored = state(0);
  readMotion(ghost)(restored, 0, .5);
  assert.deepEqual(restored.off, [0, 1, 0, 1]);
  assert.deepEqual(restored.kerb, [0, 0, 1, 0]);
});

test('A missing or damaged motion track leaves the position trace available', () => {
  const d = [1, 0, 0, 2, 0, 0];
  for (const motion of [undefined, null, '', 'broken', '!'.repeat(76), 'A'.repeat(76)]) {
    assert.equal(readMotion({ d, motion }), null);
  }
});

test('A long lap reduces the sample rate without shifting the timestamps', () => {
  const recording = lapRecorder();
  const car = state(0);
  for (let i = 0; i < 10_000; i++) {
    car.x = i;
    car.w[0] = i % 150;
    recording.sample(car, car, i * .05, .004);
  }
  car.x = 10_000;
  const ghost = recording.finish(car, car, 500, .004, 500);
  assert.equal(ghost.dt, .2);
  assert.equal(ghost.d.length, 2501 * 3);
  assert.equal(ghost.d.at(-3), 10_000);
  const read = readMotion(ghost);
  for (const index of [0, 1, 503, 1025, 2499]) {
    assert.equal(ghost.d[index * 3], 4 * index);
    read(car, index, 0);
    assert.equal(car.w[0], 4 * index % 150);
  }
});

test('Distance samples interpolate pedals and speed at the actual crossing', () => {
  const trace = { k: 0, t: [0, 0, 0], spd: [], thr: [], brk: [] };
  const a = state(0), b = state(0);
  a.thr = a.vy = b.vy = 0;
  b.vx = 30;
  recordDistance(trace, -.04, .04, .002, .004, a, b, 4, 7);
  recordDistance(trace, 3.9, 4.1, .202, .004, a, b, 4, 7);
  recordDistance(trace, 6.9, 7.1, .352, .004, a, b, 4, 7);
  assert.ok(Math.abs(trace.t[0]) < 1e-12);
  for (const [i, time] of [0, .2, .35].entries()) {
    assert.ok(Math.abs(trace.t[i] - time) < 1e-9);
    assert.ok(Math.abs(trace.spd[i] - 90) < 1e-9);
    assert.ok(Math.abs(trace.thr[i] - .3) < 1e-9);
  }
});

test('Driving forward after a reverse crossing leaves the rest of the lap unrecorded', () => {
  const trace = { k: 0, t: Array(488).fill(-1), spd: [], thr: [], brk: [] };
  const a = state(0);
  const step = (from, to, time) => recordDistance(trace, from, to, time, .004, a, a, 4, 1945);
  step(-.01, .01, .002);
  step(.01, 1944.99, .6);
  step(1944.98, 1944.99, .93);
  step(1944.99, .01, .94);
  assert.equal(trace.k, 1);
  assert.equal(trace.t[25], -1);
  step(3.99, 4.01, 2.002);
  assert.equal(trace.k, 2);
  assert.ok(Math.abs(trace.t[1] - 2) < 1e-9);
});

test('The review and live delta reach the finish time on a short final interval', () => {
  const times = [0, .2, .4, .5];
  for (const [distance, time] of [[-1, 0], [2, .1], [8, .4], [9, .45], [10, .5], [12, .5]]) {
    assert.equal(valueAtDistance(times, distance, 4, 10), time);
  }
  assert.equal(valueAtDistance(times, 12, 4, 12), .5);
});

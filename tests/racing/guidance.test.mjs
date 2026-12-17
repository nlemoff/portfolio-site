import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createModel } from '../../art/racing_tables.mjs';
import { mappedTracks } from '../../public/games/racing/courses.js';
import { readGuidance } from '../../public/games/racing/guidance.js';
import { envelopes, lineOffsets } from '../../public/games/racing/tables.js';

function setup(track, layout, handling = 'simulation', assist = false) {
  const model = createModel({ envelopes, lineOffsets });
  Object.assign(model.prefs, { layout, handling, assist });
  model.loadLayout(track);
  model.applyCar('sn5');
  return { line: model.buildLap(), car: model.car };
}

function spa(handling, assist) {
  return setup('spa', 'legacy', handling, assist);
}

function setPosition({ line, car }, index, kmh) {
  const next = (index + 1) % line.N;
  const psi = Math.atan2(line.Y[next] - line.Y[index], line.X[next] - line.X[index]);
  Object.assign(car, { idx: index, x: line.X[index], y: line.Y[index], vx: kmh / 3.6, psi });
}

test('The first Spa brake cue depends on the actual approach speed of the SN5', () => {
  const run = spa();
  const { line, car } = run;
  setPosition(run, 28, 111);
  const approach = readGuidance(line, car, 0);
  assert.equal(approach.action, 'power');
  assert.ok(approach.bar > 15 && approach.bar < 40);
  assert.ok(approach.target > 70 && approach.target < 90);
  for (const [kmh, action] of [[112, 'brake'], [90, 'coast'], [60, 'power']]) {
    setPosition(run, 45, kmh);
    const cue = readGuidance(line, car, 1);
    assert.equal(cue.action, action, kmh + ' km/h');
    assert.equal(cue.target, approach.target);
    if (action !== 'coast') assert.equal(cue.bar, -1);
  }
});

test('The line leaves more room to slow down on damp pavement and with ABS off', () => {
  const dry = spa().line.guide, damp = spa('damp').line.guide, abs = spa('simulation', true).line.guide;
  assert.ok(damp.turn[68] < dry.turn[68]);
  assert.ok(damp.brake[40] < dry.brake[40]);
  assert.ok(dry.brake[40] < abs.brake[40]);
});

test('The mapped line leaves space for a correction on entry and still reaches the apex', () => {
  const model = createModel({ envelopes, lineOffsets });
  model.prefs.layout = 'mapped';
  for (const [id, track] of Object.entries(mappedTracks)) {
    model.loadLayout(id);
    const { n } = model.buildRacingLine();
    const { K } = model.track;
    let closestApex = Infinity;
    for (let i = 0; i < n.length; i++) {
      const gap = track.halfW - Math.abs(n[i]);
      const insideCurvature = Math.sign(n[i]) * K[i];
      if (insideCurvature <= .01) assert.ok(gap >= 1.65, id + ' at sample ' + i);
      if (insideCurvature > .06) closestApex = Math.min(closestApex, gap);
    }
    assert.ok(closestApex < 1.3, id);
  }
});

test('The mapped Spa guide uses the approach speed to La Source', () => {
  const run = setup('spa', 'mapped');
  setPosition(run, 3, 118);
  const entry = readGuidance(run.line, run.car, 0);
  assert.equal(entry.action, 'power');
  assert.ok(entry.bar > 30 && entry.bar < 48);
  assert.ok(entry.target >= 28 && entry.target <= 34);
  setPosition(run, 39, 94);
  const slow = readGuidance(run.line, run.car, 1);
  assert.equal(slow.action, 'brake');
  assert.equal(slow.target, entry.target);
});

test('The SN5 can coast into the Michigan hairpin without a second brake request', () => {
  const run = setup('michigan', 'mapped');
  // The inside front wheel can lock if the driver brakes again at turn-in.
  for (const index of [181, 182, 183]) {
    setPosition(run, index, 25.8);
    assert.equal(readGuidance(run.line, run.car, 0).action, 'coast', 'sample ' + index);
  }
  setPosition(run, 181, 28);
  assert.equal(readGuidance(run.line, run.car, 0).action, 'brake');
});

test('A fast kink at Donington does not hide the slower turn that requires the brakes', () => {
  const run = setup('donington', 'mapped');
  setPosition(run, 360, 118);
  const { bar } = readGuidance(run.line, run.car, 0);
  assert.ok(bar > 20 && bar < 30);
  for (const index of [367, 370, 376]) {
    setPosition(run, index, 125);
    const cue = readGuidance(run.line, run.car, 0);
    assert.equal(cue.target, Math.floor(run.line.guide.turn[407] * 3.6));
    if (index === 370) assert.equal(cue.action, 'brake');
  }
});

test('The guide omits the next faster apex while the driver must still brake at Spa', () => {
  const run = setup('spa', 'mapped');
  setPosition(run, 692, 58);
  assert.ok(readGuidance(run.line, run.car, 0).target > 65);
  setPosition(run, 692, 65);
  const cue = readGuidance(run.line, run.car, 0);
  assert.equal(cue.action, 'brake');
  assert.equal(cue.target, 0);
});

test('A steering correction at launch does not exhaust the available tire grip', () => {
  const run = setup('spa', 'mapped');
  const { line, car } = run;
  setPosition(run, line.N - 17, 1.4);
  const launch = readGuidance(line, car, 0);
  assert.equal(launch.action, 'power');
  car.ay = 1.5;
  assert.equal(readGuidance(line, car, .4, launch).action, 'power');
  car.kap[3] = .4;
  assert.equal(readGuidance(line, car, .5, launch).reason, 'Wheelspin');
});

test('The guide waits for lateral load to fall before it calls for power on exit', () => {
  const run = setup('spa', 'mapped');
  const { line, car } = run;
  setPosition(run, 64, 32);
  assert.equal(readGuidance(line, car, 0).action, 'power');
  for (const direction of [-1, 1]) {
    car.ay = 13 * direction;
    const loaded = readGuidance(line, car, 0);
    assert.equal(loaded.action, 'coast');
    car.ay = 2 * direction;
    assert.equal(readGuidance(line, car, .4, loaded).action, 'power');
  }
});

test('A slow car with spinning rear wheels gets a coast cue without any change to its controls', () => {
  const run = spa();
  const { line, car } = run;
  setPosition(run, 68, 8);
  car.thr = 1;
  car.kap[2] = car.kap[3] = 13;
  const before = structuredClone(car);
  const slide = readGuidance(line, car, 0);
  assert.equal(slide.action, 'coast');
  assert.equal(slide.reason, 'Wheelspin');
  assert.deepEqual(car, before);
  car.kap.fill(0);
  assert.equal(readGuidance(line, car, .05, slide).action, 'coast');
  assert.equal(readGuidance(line, car, .35, slide).action, 'power');
});

test('The guide cancels a forward brake marker if the car loses grip or direction', () => {
  const run = setup('spa', 'mapped');
  setPosition(run, 3, 118);
  const { car, line } = run;
  const approach = readGuidance(line, car, 0);
  assert.equal(approach.action, 'power');
  assert.ok(approach.target && approach.bar > 0);
  for (const [reason, change] of [
    ['Wrong way', { psi: car.psi + Math.PI }],
    ['Reverse', { rev: true, vx: -2 }],
    ['Lockup', { kap: [-.92, 0, 0, 0] }],
    ['Grass', { off: [0, 0, 1, 0] }],
    ['Slide', { vy: 8 }],
  ]) {
    const cue = readGuidance(line, { ...car, ...change }, .1, approach);
    assert.equal(cue.action, 'coast', reason);
    assert.equal(cue.reason, reason);
    assert.equal(cue.target, 0);
    assert.equal(cue.bar, -1);
  }
});

test('A driver can move off the grass after the rear wheels regain grip', () => {
  const run = setup('spa', 'mapped');
  setPosition(run, 78, 8);
  const { car, line } = run;
  car.off.fill(1);
  car.kap[2] = 3;
  assert.equal(readGuidance(line, car, 0).reason, 'Wheelspin');
  car.kap.fill(0);
  assert.equal(readGuidance(line, car, .5).reason, 'Grass');
  car.vx = 0;
  assert.equal(readGuidance(line, car, 1).action, 'power');
});

test('The guide interpolates across the start line even when the nearest track sample changes', () => {
  const { line, car } = spa();
  const last = line.N - 1;
  car.x = (line.X[last] + line.X[0]) / 2;
  car.y = (line.Y[last] + line.Y[0]) / 2;
  const expected = line.guide.arc[last] + line.len[last] / 2;
  for (const idx of [0, 1, last]) {
    car.idx = idx;
    const { position } = readGuidance(line, car, 0);
    assert.ok(Math.abs(position - expected) < 1e-6);
  }
});

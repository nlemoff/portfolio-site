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
  assert.ok(approach.brakeIn > 25 && approach.brakeIn < 50);
  assert.ok(approach.target > 70 && approach.target < 90);
  for (const [kmh, action] of [[125, 'brake'], [112, 'coast'], [60, 'power']]) {
    setPosition(run, 45, kmh);
    const cue = readGuidance(line, car, 1);
    assert.equal(cue.action, action, kmh + ' km/h');
    assert.equal(cue.target, approach.target);
  }
  // A faster car reaches its brake point sooner.
  setPosition(run, 28, 90);
  assert.ok(readGuidance(line, car, 2).brakeIn > approach.brakeIn);
});

test('The line leaves more room to slow down on damp pavement and for an on/off key', () => {
  const dry = spa().line.guide.targets, damp = spa('damp').line.guide.targets;
  for (const pedals of ['analog', 'keys']) {
    assert.ok(damp[pedals][68] < dry[pedals][68]);
    assert.ok(damp[pedals][40] < dry[pedals][40]);
  }
  assert.ok(dry.keys.every((speed, i) => speed <= dry.analog[i] + 1e-6));
});

test('A brake pedal follows the turn-in but a brake key comes up before it', () => {
  const run = setup('spa', 'mapped');
  setPosition(run, 39, 94);
  const foot = readGuidance(run.line, run.car, 0, undefined, true);
  const { plan } = foot, early = plan.effort[2];
  assert.ok(early < -.4);
  // The planned pressure falls in steps on the way to the apex.
  const pressure = Array.from(plan.effort.slice(0, plan.count));
  const release = pressure.findIndex(effort => effort > -.05);
  const light = pressure.slice(2, release).filter(effort => effort > -.45 && effort < -.05);
  assert.ok(light.length >= 3, light.length + ' samples of light pressure');
  // Both laps reach a similar speed at the apex.
  const key = readGuidance(run.line, run.car, 0);
  assert.ok(Math.abs(foot.target - key.target) <= 3);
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
  setPosition(run, 3, 100);
  const entry = readGuidance(run.line, run.car, 0);
  assert.ok(entry.brakeIn > 40 && entry.brakeIn < 75);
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
  setPosition(run, 181, 34);
  assert.equal(readGuidance(run.line, run.car, 0).action, 'brake');
});

test('The wet Michigan guide avoids a short throttle request before the next brake point', () => {
  const run = setup('michigan', 'mapped', 'damp');
  setPosition(run, 57, 29);
  const { line, car } = run;
  let cue = readGuidance(line, car, 1);
  assert.ok(cue.brakeIn > 0 && cue.brakeIn < 2 * car.vx);
  setPosition(run, 58, 60);
  cue = readGuidance(line, car, 1, { action: 'coast', since: 0 });
  assert.ok(cue.brakeIn < .8 * car.vx);
  assert.notEqual(cue.action, 'power');
  setPosition(run, 57, 14);
  assert.equal(readGuidance(line, car, 2).action, 'power');
});

test('A fast kink at Donington does not hide the slower turn that requires the brakes', () => {
  const run = setup('donington', 'mapped');
  setPosition(run, 360, 118);
  const { brakeIn } = readGuidance(run.line, run.car, 0);
  assert.ok(brakeIn > 20 && brakeIn < 45);
  const slowest = Math.min(...run.line.guide.targets.keys.slice(380, 430)) * 3.6;
  for (const index of [367, 370, 376]) {
    setPosition(run, index, 125);
    const cue = readGuidance(run.line, run.car, 0);
    assert.ok(Math.abs(cue.target - slowest) <= 1, `${cue.target} and ${slowest}`);
    assert.equal(cue.action, index === 376 ? 'brake' : 'coast');
  }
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
  assert.ok(approach.target && approach.brakeIn > 0 && approach.plan);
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
    assert.equal(cue.brakeIn, -1);
    assert.equal(cue.plan, null);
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

test('The guide does not switch pedals repeatedly at the grass recovery speed', () => {
  const { line, car } = setup('michigan', 'mapped', 'damp');
  setPosition({ line, car }, 4, 0);
  car.off[2] = 1;
  let cue;
  const actions = [0, 1.95, 2.05, 1.98, 2.1, 4.1, 3.9, 2.1, 1.95].map((speed, i) => {
    car.vx = speed;
    cue = readGuidance(line, car, i * .5, cue);
    assert.equal(cue.reason, 'Grass');
    assert.equal(cue.brakeIn, -1);
    assert.equal(cue.target, 0);
    return cue.action;
  });
  assert.deepEqual(actions, ['power', 'power', 'power', 'power', 'power', 'coast', 'coast', 'coast', 'power']);
});

test('The guide waits for a spin to stop before it suggests a slow turn or a change to Drive', () => {
  const run = setup('michigan', 'mapped', 'damp');
  setPosition(run, 4, 0);
  const { car, line } = run;
  car.psi += Math.PI;
  car.r = 3;
  const spin = readGuidance(line, car, 0);
  assert.equal(spin.action, 'coast');
  car.r = 0;
  const turn = readGuidance(line, car, .5, spin);
  assert.equal(turn.reason, 'Wrong way');
  assert.equal(turn.action, 'power');
  car.rev = true;
  const drive = readGuidance(line, car, 1, turn);
  assert.equal(drive.reason, 'Reverse');
  assert.equal(drive.action, 'power');
  assert.equal(drive.brakeIn, -1);
  assert.equal(drive.target, 0);
});

test('The guide asks for a slow turn until the car points along the track', () => {
  const run = setup('michigan', 'mapped', 'damp');
  setPosition(run, 4, 0);
  const { line, car } = run;
  const forward = car.psi;
  car.psi += 1.4;
  const turn = readGuidance(line, car, 0);
  assert.equal(turn.reason, 'Across track');
  assert.equal(turn.action, 'power');
  car.vx = 2;
  const roll = readGuidance(line, car, .5, turn);
  assert.equal(roll.action, 'coast');
  assert.equal(roll.brakeIn, -1);
  assert.equal(roll.target, 0);
  car.psi = forward;
  assert.equal(readGuidance(line, car, 1, roll).action, 'power');
});

test('The racing line through the Michigan hairpin does not trigger a spin warning', () => {
  const run = setup('michigan', 'mapped', 'damp');
  const { line, car } = run;
  setPosition(run, 70, 19);
  // At 141 m the nearest road tangent turns farther than the path through the cones.
  car.idx = 71;
  car.x = (line.X[70] + line.X[71]) / 2;
  car.y = (line.Y[70] + line.Y[71]) / 2;
  car.psi += 15 * Math.PI / 180;
  assert.equal(readGuidance(line, car, 0).reason, undefined);
  car.psi += Math.PI;
  assert.equal(readGuidance(line, car, 1).reason, 'Wrong way');
});

test('A tight turn can make the inside tire scrub without excessive axle slip', () => {
  const run = setup('michigan', 'mapped', 'damp');
  setPosition(run, 4, 7);
  const { line, car } = run;
  for (const direction of [-1, 1]) {
    car.r = direction * .8;
    car.vy = line.guide.rearOffset * car.r;
    const inside = direction > 0 ? 2 : 3;
    const outside = direction > 0 ? 3 : 2;
    car.kap[inside] = .35;
    car.kap[outside] = .02;
    assert.equal(readGuidance(line, car, 0).action, 'power');
    car.kap[outside] = .28;
    assert.equal(readGuidance(line, car, 0).reason, 'Wheelspin');
    car.kap[inside] = .02;
    car.kap[outside] = .35;
    assert.equal(readGuidance(line, car, 0).reason, 'Wheelspin');
  }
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

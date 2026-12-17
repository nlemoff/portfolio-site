import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createModel } from '../../art/racing_tables.mjs';
import { readGuidance } from '../../public/games/racing/guidance.js';
import { envelopes, lineOffsets } from '../../public/games/racing/tables.js';

function spa(handling = 'simulation', assist = false) {
  const model = createModel({ envelopes, lineOffsets });
  Object.assign(model.prefs, { handling, assist });
  model.loadLayout('spa');
  model.applyCar('sn5');
  return { line: model.buildLap(), car: model.car };
}

function setPosition({ line, car }, index, kmh) {
  Object.assign(car, { idx: index, x: line.X[index], y: line.Y[index], vx: kmh / 3.6 });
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

test('A slow car with spinning rear wheels gets a coast cue without any change to its controls', () => {
  const run = spa();
  const { line, car } = run;
  setPosition(run, 68, 8);
  car.thr = 1;
  car.kap[2] = car.kap[3] = 13;
  const before = structuredClone(car);
  const slide = readGuidance(line, car, 0);
  assert.equal(slide.action, 'coast');
  assert.deepEqual(car, before);
  car.kap.fill(0);
  assert.equal(readGuidance(line, car, .05, slide).action, 'coast');
  assert.equal(readGuidance(line, car, .35, slide).action, 'power');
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

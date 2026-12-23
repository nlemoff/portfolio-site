import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createModel } from '../../art/racing_tables.mjs';
import { envelopes, lineOffsets } from '../../public/games/racing/tables.js';
import { followGuide, setup } from './guide-driver.mjs';

const tracks = ['ridge', 'michigan', 'spa', 'monza', 'donington'];
const cars = ['sn3', 'sn4', 'sn5'];
const saved = JSON.parse(readFileSync(new URL('../../art/racing_lines.json', import.meta.url), 'utf8'));

// Count the changes of steering direction. A bend of less than 5 degrees is too small to see.
function bends({ kap, len, N }) {
  const turns = [];
  for (let i = 0, last = 0; i < N; i++) {
    if (Math.abs(kap[i]) < .0025) continue;
    if (kap[i] * last > 0) turns[turns.length - 1] += kap[i] * len[i];
    else turns.push(kap[i] * len[i]);
    last = kap[i];
  }
  const large = turns.filter(turn => Math.abs(turn) > 5 * Math.PI / 180);
  return large.filter((turn, i) => turn * large.at(i - 1) < 0).length;
}

// The driver steers along the line and presses only the pedal that the guide asks for.
for (const handling of ['simulation', 'damp']) {
  test(`A driver who obeys the ${handling} guide completes a quick lap with every car on every circuit`, () => {
    for (const track of tracks) for (const car of cars) for (const assist of [true, false]) {
      const model = setup({ track, car, handling, assist }), ideal = model.line.lap;
      const name = [track, car, assist ? 'ABS' : 'no ABS'].join(' ');
      for (const delay of [.1, .3]) {
        const keys = followGuide(model, { delay });
        assert.equal(keys.problem, '', `${name}, keys after ${delay} s`);
        assert.ok(keys.time < ideal * 1.23, `${name}: ${keys.time.toFixed(1)} s, ideal ${ideal.toFixed(1)} s`);
      }
      const pedals = followGuide(model, { analog: true });
      assert.equal(pedals.problem, '', name + ', pedals');
      assert.ok(pedals.time < ideal * 1.08, `${name}: ${pedals.time.toFixed(1)} s, ideal ${ideal.toFixed(1)} s`);
      assert.ok(pedals.trailBraking > 1, `${name}: ${pedals.trailBraking.toFixed(1)} s of trail braking`);
    }
  });
}

test('The saved line is faster than the path with the least curvature and adds no bends', () => {
  assert.deepEqual(Object.keys(saved).sort(), ['donington-mapped', 'monza-mapped', 'spa-mapped']);
  for (const [key, path] of Object.entries(saved)) {
    const track = key.split('-')[0];
    const least = createModel({ envelopes });
    Object.assign(least.prefs, { layout: 'mapped', handling: 'simulation', assist: true });
    least.loadLayout(track);
    const start = least.buildRacingLine();
    for (const car of cars) {
      least.applyCar(car);
      const before = least.buildLap().lap, line = setup({ track, car }).line;
      assert.ok(line.lap < before - .5, `${key} ${car}: ${before.toFixed(2)} s to ${line.lap.toFixed(2)} s`);
      assert.ok(bends(line) <= bends(start), `${key}: ${bends(start)} to ${bends(line)} bends`);
    }
    // The table stores the path that the search saved.
    assert.ok(path.every((offset, i) => Math.abs(offset - lineOffsets[key][i]) < 2e-3), key + ' differs from tables.js');
  }
});

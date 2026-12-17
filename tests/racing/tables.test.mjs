import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createModel, tableHeader } from '../../art/racing_tables.mjs';
import { envelopes, lineOffsets } from '../../public/games/racing/tables.js';

test('The racing tables match the current vehicle model and circuit data', () => {
  const file = new URL('../../public/games/racing/tables.js', import.meta.url);
  const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  const start = text.indexOf('export const lineOffsets');
  assert.ok(start > 0);
  assert.equal(text.slice(0, start), tableHeader(text.slice(start)), 'Run node art/racing_tables.mjs to update the tables.');
});

test('A change to the circuit sample count triggers a new racing line', () => {
  const model = createModel({ lineOffsets: { michigan: Float64Array.of(0) } });
  model.loadLayout('michigan');
  const { n } = model.buildRacingLine();
  assert.equal(n.length, model.track.N);
  assert.ok(n.every((value, i) => Math.abs(value - lineOffsets.michigan[i]) < 1e-6));
});

test('The flat road simulation reproduces an envelope without a saved table', () => {
  const model = createModel();
  const result = model.envFor('sn3');
  const saved = envelopes['sn3:a:original'];
  assert.ok(Math.abs(result.t75 - saved.t75) < 1e-8);
  for (const name of ['acc', 'brk', 'brkL', 'lat']) {
    assert.equal(result[name].length, saved[name].length);
    assert.ok(result[name].every((value, i) => Math.abs(value - saved[name][i]) < 1e-8), name);
  }
});

test('Each circuit uses its saved racing line', () => {
  const model = createModel({ lineOffsets });
  const mapped = ['spa-mapped', 'monza-mapped', 'donington-mapped'];
  assert.deepEqual(Object.keys(lineOffsets), [...model.TRACK_IDS, ...mapped]);
  for (const track of Object.keys(lineOffsets)) {
    model.prefs.layout = mapped.includes(track) ? 'mapped' : 'legacy';
    model.loadLayout(track.split('-')[0]);
    assert.equal(model.track.key, track);
    const line = model.buildRacingLine();
    assert.ok(line.n === lineOffsets[track], track);
    assert.equal(line.n.length, line.N);
    assert.ok(line.kap.every(Number.isFinite));
  }
});

test('Each vehicle, assist setting, and handling mode uses a distinct saved envelope', () => {
  const model = createModel({ envelopes });
  const used = new Set();
  for (const handling of Object.keys(model.recordPrefix)) {
    for (const assist of [true, false]) {
      Object.assign(model.prefs, { handling, assist });
      for (const id of model.CAR_IDS) {
        model.applyCar(id);
        const envelope = model.envFor(id);
        assert.ok(envelope === envelopes[id + (assist ? ':a:' : ':r:') + handling]);
        assert.ok(!used.has(envelope));
        used.add(envelope);
        assert.ok(Number.isFinite(envelope.t75) && envelope.t75 > 0);
        for (const name of ['acc', 'brk', 'brkL', 'lat']) {
          assert.equal(envelope[name].length, envelope.nb);
          assert.ok(envelope[name].every(Number.isFinite));
        }
      }
    }
  }
  assert.equal(used.size, Object.keys(envelopes).length);
});

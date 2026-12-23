import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waterPaths } from '../../public/games/racing/water-paths.js';

function read(paths, wheel, s, time) {
  const at = s * paths.density, segment = Math.floor(at);
  const base = 4 * (wheel * paths.width + segment % paths.width);
  const [index, d, slope, end] = paths.data.subarray(base, base + 4);
  return segment !== index || end <= time ? null : d + slope * (at - segment);
}

test('The water film recovers independently behind each tire', () => {
  const paths = waterPaths(8192);
  assert.equal(paths.data.byteLength, 65536);
  for (let wheel = 0; wheel < 4; wheel++) {
    assert.equal(paths.contact(wheel, { s: 20, d: wheel }, 1), false);
    assert.ok(paths.contact(wheel, { s: 22, d: wheel + .5 }, 2 + wheel));
  }
  for (let wheel = 0; wheel < 4; wheel++) {
    assert.equal(read(paths, wheel, 21.5, 1.9 + wheel), wheel + .375);
    assert.equal(read(paths, wheel, 21.5, 2 + wheel), null);
  }
});

test('A trail crosses the finish line in both directions', () => {
  for (const sign of [-1, 1]) {
    const paths = waterPaths(1024);
    const a = { s: 1023.5, d: -.25 }, b = { s: .5, d: .25 };
    paths.contact(1, sign > 0 ? a : b, 3);
    paths.contact(1, sign > 0 ? b : a, 3);
    assert.equal(read(paths, 1, 1023.75, 1), -.125);
    assert.equal(read(paths, 1, .25, 1), .125);
    assert.equal(read(paths, 1, 256.25, 1), null);
  }
});

test('The pit lane has its own tire trails past the lap boundary', () => {
  const paths = waterPaths(1024);
  paths.contact(0, { s: 1023, d: 0 }, 3);
  assert.equal(paths.contact(0, { s: 1026, d: 0 }, 3), false);
  assert.ok(paths.contact(0, { s: 1028, d: 1 }, 3));
  assert.equal(read(paths, 0, 1027, 1), .5);
  assert.equal(read(paths, 0, 3, 1), null);
  assert.equal(paths.contact(0, { s: 5, d: 1 }, 3), false);
});

test('A tire leaves no trail across a gap, a replay seek, or a reset', () => {
  const paths = waterPaths(1024);
  paths.contact(0, { s: 10, d: 1 }, 3);
  paths.contact(0, null, 3);
  assert.equal(paths.contact(0, { s: 11, d: 1 }, 3), false);
  assert.equal(paths.contact(0, { s: 22, d: 1 }, 3), false);
  assert.equal(paths.contact(0, { s: 22, d: 1 }, 3), false);
  assert.ok(paths.contact(0, { s: 23, d: 1 }, 3));
  assert.equal(read(paths, 0, 10.5, 1), null);
  assert.equal(read(paths, 0, 20, 1), null);
  assert.equal(read(paths, 0, 22.5, 1), 1);
  paths.clear();
  assert.equal(read(paths, 0, 22.5, 1), null);
  assert.equal(paths.contact(0, { s: 24, d: 1 }, 3), false);
});

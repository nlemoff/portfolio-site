import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crowdMix } from '../../public/games/racing/sound.js';

const right = { x: 0, y: 0, z: 1 };
const stand = {
  center: { x: 0, y: 4, z: -22 }, direction: { x: 1, y: 0, z: 0 },
  level: 1, halfLength: 48,
};

test('The crowd stays to the left until the camera turns', () => {
  const eye = { x: 0, y: 1, z: 0 };
  const mix = crowdMix(eye, right, stand);
  assert.ok(mix.pan < -.6 && mix.level > .55);
  assert.deepEqual(crowdMix({ ...eye, x: 48 }, right, stand), mix);
  const reverse = crowdMix(eye, { ...right, z: -1 }, stand);
  assert.equal(reverse.pan, -mix.pan);
  assert.equal(reverse.level, mix.level);
  const far = crowdMix({ ...eye, x: 130 }, right, stand);
  assert.ok(far.level < mix.level / 2 && far.pan > mix.pan);
});

test('The crowd becomes silent outside the venue and has a finite level inside the stand', () => {
  const eye = { x: 250, y: 1, z: 0 };
  assert.equal(crowdMix(eye, right, stand).level, 0);
  assert.deepEqual(crowdMix(eye, right), { pan: 0, level: 0 });
  const center = crowdMix(stand.center, right, stand);
  assert.equal(center.pan, 0);
  assert.ok(Number.isFinite(center.level));
});

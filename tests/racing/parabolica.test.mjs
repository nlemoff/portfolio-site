import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group } from '../../public/games/vendor/three.module.min.js';
import { parabolica } from '../../public/games/racing/parabolica.js';

test('The Parabolica stand has a deck under every seat on a slope', () => {
  const group = new Group(), parts = [];
  const ground = (x, z) => .082 * x - .023 * z - group.position.y;
  function box(color, center, size) {
    assert.ok(size.every(d => d > 0));
    parts.push({ center, size });
  }
  parabolica({ group, box, beam() {}, ground });
  for (let row = 0; row < 7; row++) {
    const level = 1.285 + row * .46, back = -.785 - row * 1.01;
    const deck = parts.find(({ center, size }) => center[2] === back && size[0] >= 36);
    assert.ok(deck);
    assert.ok(Math.abs(deck.center[1] + deck.size[1] / 2 - level) < 1e-10);
    for (const x of [-18, 18]) assert.ok(level - ground(x, back) > .83);
  }
  const pads = parts.filter(({ size }) => size[0] === .53 && size[2] === .53);
  assert.equal(pads.length, 39);
  for (const { center: [x, y, z], size } of pads) {
    assert.ok(Math.abs(y - ground(x, z)) < size[1] / 2);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDriverMotion } from '../../public/games/racing/driver-motion.js';

const straight = {
  N: 40, ds: 1, TX: Array(40).fill(1), TY: Array(40).fill(0),
};
const car = { s: 0, vx: 20, vy: 0, delta: 0, r: 0, ax: 0, ay: 0 };

function corner(direction) {
  // The tangent returns to the start direction before the finish line.
  const angles = straight.TX.map((_, i) => direction * Math.max(0, Math.min(i - 4, 36 - i)) * .06);
  return { ...straight, TX: angles.map(Math.cos), TY: angles.map(Math.sin) };
}

test('The driver can see a bend across the finish line before the steering input', () => {
  const atLine = { ...car, s: 39.5 };
  const left = createDriverMotion().update(corner(1), atLine, 0);
  const right = createDriverMotion().update(corner(-1), atLine, 0);
  assert.ok(left.yaw > .08 && left.yaw < .12);
  assert.equal(left.yaw, -right.yaw);
  assert.equal(createDriverMotion().update(straight, car, 0).yaw, 0);
});

test('A stopped or reversing car cannot pull the view toward the next corner', () => {
  for (const vx of [0, -4]) {
    const head = createDriverMotion().update(corner(1), { ...car, vx, r: 2 }, 3);
    assert.equal(head.yaw, 0);
  }
});

test('The head stays still in a paused replay and forgets the previous pose after a seek', () => {
  const motion = createDriverMotion();
  const state = { ...motion.update(corner(1), { ...car, ax: -12, ay: 10, r: 1 }, 1) };
  assert.ok(state.pitch < 0 && state.roll < 0 && state.sway > 0);
  assert.deepEqual(motion.update(straight, car, 1), state);
  motion.reset();
  assert.deepEqual(motion.update(straight, car, 1.03), { yaw: 0, roll: 0, pitch: 0, sway: 0 });
});

test('The driver responds to the same steering step at 30 Hz and 120 Hz', () => {
  function sample(hz) {
    const motion = createDriverMotion();
    motion.update(straight, car, 0);
    const bend = corner(-1);
    for (let i = 1; i <= hz / 10; i++) motion.update(bend, { ...car, r: -1 }, i / hz);
    return motion.update(bend, car, .1).yaw;
  }
  assert.ok(Math.abs(sample(120) - sample(30)) < 1e-9);
});

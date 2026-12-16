import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planReplay } from '../../public/games/racing/director.js';

function path(duration, yawRate = 0) {
  const d = [], dt = .05;
  let x = 0, y = 0;
  for (let i = 0; i <= duration / dt; i++) {
    const a = i * dt * yawRate;
    d.push(x, y, Math.atan2(Math.sin(a), Math.cos(a)));
    x += 30 * dt * Math.cos(a);
    y += 30 * dt * Math.sin(a);
  }
  return { d, dt };
}

test('A short recording uses one camera, including the last frame', () => {
  const shot = planReplay(path(.3), .29);
  assert.equal(shot(.29), shot(0));
  assert.equal(shot(.29).end, .29);
});

test('The broadcast camera follows the turn and returns to the same shot after a seek', () => {
  const bend = planReplay(path(39, .76), 39);
  const straight = planReplay(path(39), 39);
  assert.equal(bend(5).view, 'Aerial');
  assert.equal(straight(5).view, 'Trackside');
  const pass = straight(5);
  assert.ok(pass.station.x > 30 * pass.start && pass.station.x < 30 * pass.end);
  assert.equal(straight(39).end, 39);
  assert.equal(straight(5), pass);
  assert.deepEqual(straight(5), planReplay(path(39), 39)(5));
  for (const shotAt of [straight, bend]) {
    let last;
    for (let t = 0; t < 39;) {
      const shot = shotAt(t);
      assert.notEqual(shot.view, last);
      assert.ok(shot.end - t >= 2.4 && shot.end - t < 7.5);
      assert.equal(shot.start, t);
      last = shot.view;
      t = shot.end;
    }
  }
});

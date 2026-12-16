import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aperturePoint, sensorPoint, shutterTime } from '../../public/games/racing/photo.js';

test('A tracked exposure samples every time interval once and keeps the selected instant at its center', () => {
  for (const count of [16, 64]) {
    const seconds = 1 / 125;
    const times = Array.from({ length: count }, (_, i) => shutterTime(i, count, seconds));
    for (let i = 0; i < count; i += 2) assert.equal(times[i], -times[i + 1]);
    times.sort((a, b) => a - b);
    for (let i = 0; i < count; i++) {
      assert.ok(Math.abs(times[i] - ((i + .5) / count - .5) * seconds) < 1e-12);
    }
  }
});

test('Each exposure samples the full pixel in opposite pairs', () => {
  for (const count of [16, 64]) {
    const side = Math.sqrt(count);
    const cells = new Set(), rows = new Set(), columns = new Set();
    for (let i = 0; i < count; i++) {
      const [x, y] = sensorPoint(i, count);
      assert.ok(Math.abs(x) < .5 && Math.abs(y) < .5);
      assert.deepEqual(sensorPoint(i ^ 1, count), [-x, -y]);
      const cellX = Math.floor((x + .5) * side), cellY = Math.floor((y + .5) * side);
      cells.add(cellX + side * cellY);
      rows.add(Math.floor((y + .5) * count));
      columns.add(Math.floor((x + .5) * count));
    }
    assert.equal(cells.size, count);
    assert.equal(rows.size, count);
    assert.equal(columns.size, count);
  }
});

test('The lens samples cover the aperture evenly and keep the focus point in the center', () => {
  for (const count of [16, 64]) {
    let x = 0, y = 0, secondMoment = 0;
    // A 50 mm lens at f/2 has a 25 mm aperture.
    const radius = .0125;
    for (let i = 0; i < count; i++) {
      const [a, b] = aperturePoint(i, count, 50, 2);
      x += a;
      y += b;
      const distance = Math.hypot(a, b);
      assert.ok(distance < radius);
      secondMoment += distance ** 2;
    }
    assert.ok(Math.hypot(x, y) < 1e-12);
    assert.ok(Math.abs(secondMoment / count - radius ** 2 / 2) < 1e-12);
  }
});

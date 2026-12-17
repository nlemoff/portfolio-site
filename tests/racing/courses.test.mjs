import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createModel } from '../../art/racing_tables.mjs';
import { mappedTracks } from '../../public/games/racing/courses.js';

function course(id) {
  const model = createModel();
  model.prefs.layout = 'mapped';
  model.loadLayout(id);
  return model.track;
}

test('The three scaled routes retain their lap lengths, grades, and pit sides', () => {
  // The heights use the same scale as the lap. Grades are dimensionless.
  for (const [id, length, relief, low, high, side] of [
    ['spa', 1945, 28.38, -.072, .152, -1],
    ['monza', 1722, 3.73, -.025, .017, -1],
    ['donington', 1780, 15.94, -.081, .072, 1],
  ]) {
    const { N, L, X, Y, H, HD, pit, startM, sectors } = course(id);
    assert.equal(L, length);
    let distance = 0;
    for (let k = 0; k < N; k++) {
      const next = (k + 1) % N;
      const chord = Math.hypot(X[next] - X[k], Y[next] - Y[k]);
      assert.ok(Math.abs(chord - L / N) < .01);
      distance += chord;
    }
    assert.ok(Math.abs(distance - length) < .02);
    assert.ok(Math.abs(Math.max(...H) - Math.min(...H) - relief) < .05, id);
    assert.ok(Math.abs(Math.min(...HD) - low) < .003, id);
    assert.ok(Math.abs(Math.max(...HD) - high) < .003, id);
    assert.ok(0 < startM && startM < sectors[0] && sectors[0] < sectors[1] && sectors[1] < L);
    assert.equal(pit.side, side);
  }
});

test('The timing line precedes La Source, the Rettifilo chicane, and the Craner descent', () => {
  const spa = course('spa'), monza = course('monza'), donington = course('donington');
  const at = (track, meters) => Math.round(meters / track.ds);
  assert.ok(spa.K[at(spa, 110)] < -.12);
  assert.ok(spa.HD[at(spa, 152)] < -.06);
  assert.ok(spa.HD[at(spa, 328)] > .14);
  assert.ok(monza.K[at(monza, 274)] < -.11);
  assert.ok(monza.K[at(monza, 290)] > .12);
  assert.ok(donington.K[at(donington, 202)] < -.05);
  assert.ok(donington.HD[at(donington, 418)] < -.075);
});

test('Each pit lane joins the circuit at road height and has its own timing line', () => {
  for (const id of Object.keys(mappedTracks)) {
    const track = course(id), { pit } = track;
    for (const [k, row] of [[pit.start, pit.rows[0]], [pit.end, pit.rows.at(-1)]]) {
      assert.ok(Math.hypot(row.x - track.X[k], row.y - track.Y[k], row.h - track.H[k]) < .001);
    }
    const gate = pit.rows.find(row => row.s >= pit.finish);
    assert.ok(gate.separate && gate.main < 2);
    assert.ok(pit.side * (gate.y - track.Y[0]) > 9);
    assert.ok(pit.entry < pit.finish && pit.finish < pit.exit);
    assert.equal(pit.project(track.X[0], track.Y[0]), null);
    let previous = -Infinity;
    for (const row of pit.rows) {
      const at = pit.project(row.x, row.y);
      assert.ok(Math.abs(at.s - row.s) < .001 && Math.abs(at.d) < .001);
      assert.ok(Math.abs(at.grade) < .08);
      assert.ok(at.main >= previous, id + ' at ' + row.s);
      previous = at.main;
    }
  }
});

test('Both pit gates are open and neither lane crosses a collision rail', () => {
  for (const id of Object.keys(mappedTracks)) {
    const { X, Y, N, pit, edges } = course(id);
    const points = [...pit.rows];
    for (let i = 0; i < N; i++) points.push({ x: X[i], y: Y[i] });
    for (const point of points) {
      for (const { a, b } of edges.nearbyRails(point)) {
        const dx = b.x - a.x, dy = b.y - a.y;
        const u = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
        const t = Math.min(1, Math.max(0, u));
        const gap = Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
        assert.ok(gap > 1.65, id + ' clearance ' + gap);
      }
    }
  }
});

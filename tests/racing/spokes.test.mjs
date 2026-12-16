import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitSpoke } from '../../public/games/racing/spokes.js';

// Measure a full exposure from the actual spoke outline, independent of the angular solver.
function covers({ outline, bevel }, x, y) {
  let inside = false;
  for (let i = 0; i < outline.length; i++) {
    const [a, b] = outline[i], [c, d] = outline[(i + 1) % outline.length];
    const dx = c - a, dy = d - b;
    if ((b > y) !== (d > y) && x < a + dx * (y - b) / dy) inside = !inside;
    const t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)));
    if ((x - a - t * dx) ** 2 + (y - b - t * dy) ** 2 <= bevel ** 2) return true;
  }
  return inside;
}

for (const [radius, count] of [[.127, 8], [.165, 7]]) {
  test('The shutter preserves the gaps between ' + count + ' split spokes', () => {
    const profile = splitSpoke(radius, count);
    for (const r of [.046, .052, .063, .072, .08, .09, .1, radius - .017]) {
      const [inner, outer] = profile.windowAt(r);
      let hits = 0;
      const samples = 2048;
      for (let i = 0; i < samples; i++) {
        const angle = Math.PI * (i + .5) / (count * samples);
        if (covers(profile, r * Math.sin(angle), r * Math.cos(angle))) hits++;
      }
      const error = Math.abs(hits / samples - 2 * (outer - inner));
      assert.ok(error < .01, 'Coverage error at ' + r + ' m was ' + error);
    }
  });
}

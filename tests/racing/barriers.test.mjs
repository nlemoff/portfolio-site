import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createModel } from '../../art/racing_tables.mjs';
import { readGuidance } from '../../public/games/racing/guidance.js';
import { envelopes, lineOffsets } from '../../public/games/racing/tables.js';

const coast = { delta: 0, thr: 0, brake: 0 };

// Place the car in the coordinate system of a panel, including the join across the start line.
function approach(model, side, angle, distance, speed) {
  const { track, car } = model;
  model.placeCar(0);
  const normal = Math.atan2(track.NY[0] * side, track.NX[0] * side);
  const nx = Math.cos(normal), ny = Math.sin(normal);
  const width = track.edges.wallAt(0, side);
  Object.assign(car, {
    x: track.X[0] + nx * (width - distance), y: track.Y[0] + ny * (width - distance),
    psi: normal + angle, vx: speed, vy: 0, impact: 0, rev: speed < 0,
  });
  model.syncWheels();
  return {
    nx, ny,
    gap: () => width - (car.x - track.X[0]) * nx - (car.y - track.Y[0]) * ny,
  };
}

test('The front and rear wings stop at the pit wall on both sides of every circuit', () => {
  const model = createModel();
  const { car, VP } = model;
  for (const track of model.TRACK_IDS) {
    model.loadLayout(track);
    for (const id of model.CAR_IDS) {
      model.applyCar(id);
      for (const side of [-1, 1]) for (const sign of [-1, 1]) {
        const wall = approach(model, side, sign === 1 ? 0 : Math.PI, 2.8, sign * 18);
        const reach = sign === 1 ? VP.a + VP.rw + .684 : VP.b + VP.rw + .252;
        for (let i = 0; i < 60 && !car.impact; i++) model.physStep(1 / 240, coast);
        const label = [track, id, side, sign].join(' ');
        assert.ok(car.impact > 1.5 && sign * car.vx < 0, label);
        assert.ok(wall.gap() >= reach && wall.gap() < reach + .17, label);
        assert.ok(Math.abs(Math.abs(car.d) + wall.gap() - model.track.edges.wallAt(0, side)) < .002, label);
      }
    }
  }
});

test('An angled strike deflects the car along the wall in each handling mode', () => {
  const model = createModel();
  model.loadLayout('ridge');
  const { car, VP } = model;
  for (const handling of ['original', 'simulation', 'damp']) {
    model.prefs.handling = handling;
    model.applyCar('sn5');
    const angle = .78, wall = approach(model, 1, angle, 2.02, 40);
    for (let i = 0; i < 20 && !car.impact; i++) model.physStep(1 / 240, coast);
    const gap = (VP.a + VP.rw + .684) * Math.cos(angle) + .702 * Math.sin(angle);
    assert.ok(wall.gap() >= gap);
    assert.ok(car.impact > 20 && Math.hypot(car.vx, car.vy) < 40);
    const before = wall.gap();
    car.impact = 0;
    model.physStep(1 / 240, coast);
    assert.ok(wall.gap() > before);
    assert.equal(car.impact, 0);
  }
});

test('The car can run close and parallel to a wall without an invisible collision', () => {
  const model = createModel();
  model.loadLayout('ridge');
  const { car } = model;
  const wall = approach(model, -1, Math.PI / 2, .86, 20);
  for (let i = 0; i < 50; i++) model.physStep(1 / 240, coast);
  assert.ok(Math.abs(wall.gap() - .86) < .01);
  assert.equal(car.impact, 0);
});

test('The guide calls for reverse only when a barrier blocks the front of the car', () => {
  const model = createModel({ envelopes, lineOffsets });
  Object.assign(model.prefs, { handling: 'damp', assist: false });
  model.loadLayout('michigan');
  model.applyCar('sn5');
  const { car, VP } = model;
  const line = model.buildLap();
  const nose = VP.a + VP.rw + .684;
  for (const side of [-1, 1]) {
    approach(model, side, 0, nose + .1, 0);
    const start = structuredClone(car);
    const cue = readGuidance(line, car, 0);
    assert.equal(cue.reason, 'Wall ahead');
    assert.equal(cue.action, 'brake');
    assert.equal(cue.brakeIn, -1);
    assert.deepEqual(car, start);
    for (const [angle, gap] of [[0, nose + 1], [Math.PI / 2, .86], [Math.PI, 1.5]]) {
      approach(model, side, angle, gap, 0);
      assert.notEqual(readGuidance(line, car, 0).reason, 'Wall ahead');
    }
  }
});

test('The photo camera keeps its clearance at full extension beside the Monza pit wall', () => {
  const model = createModel();
  model.loadLayout('monza');
  const { car, track } = model;
  const { nx, ny } = approach(model, 1, 0, 7.22, 0);
  const x = car.x + 6.9 * nx, y = car.y + 6.9 * ny;
  const rails = track.edges.nearbyRails(car);
  assert.ok(rails.some(({ a }) => Math.hypot(a.x - x, a.y - y) < .5));
});

test('A front wing corner hits the short joint across a fold in Michigan', () => {
  const model = createModel();
  model.loadLayout('michigan');
  model.applyCar('sn4');
  const { track, car, VP } = model;
  const k = 237, samples = track.edges.samples[1];
  assert.equal(samples[samples.indexOf(k) + 1], 241);
  const distance = track.edges.wallAt(k, 1);
  const x = track.X[k] + track.NX[k] * distance;
  const y = track.Y[k] + track.NY[k] * distance;
  for (const offset of [-.616, .616]) {
    model.placeCar(k, 0);
    Object.assign(car, { x: x + offset, y: y + 2.6, psi: -Math.PI / 2, vx: 38, impact: 0 });
    model.syncWheels();
    for (let i = 0; i < 15 && !car.impact; i++) model.physStep(1 / 240, coast);
    const clearance = car.y - y - (VP.a + VP.rw + .684);
    assert.ok(clearance > 0 && clearance < .025);
    assert.ok(car.vx < 0 && car.impact > 36);
    assert.ok(Math.abs(car.vy) < .01);
  }
});

test('The rear tire clears the inside rail in a slide at the Spa hairpin', () => {
  const model = createModel();
  model.loadLayout('spa');
  model.prefs.handling = 'simulation';
  model.applyCar('sn3');
  const { track, car } = model;
  const point = k => {
    const offset = track.edges.wallAt(k, -1);
    return { x: track.X[k] - offset * track.NX[k], y: track.Y[k] - offset * track.NY[k] };
  };
  const a = point(757), b = point(763);
  const psi = Math.atan2(b.y - a.y, b.x - a.x);
  const nx = -Math.sin(psi), ny = Math.cos(psi);
  model.placeCar(758);
  Object.assign(car, {
    x: a.x + .935 * nx + .105 * ny, y: a.y + .935 * ny - .105 * nx, psi, vx: 15, vy: -3.8,
  });
  model.syncWheels();
  for (let i = 0; i < 20 && !car.impact; i++) model.physStep(1 / 240, coast);
  assert.ok(car.impact > 3 && car.vy > 0);
  // The upper sidewall reaches 784.1 mm from the center of the SN3 during this slide.
  const gap = (car.x - a.x) * nx + (car.y - a.y) * ny;
  assert.ok(gap >= .785 && gap < .8);
});

test('A single displacement across the wall cannot put the car outside it', () => {
  const model = createModel();
  model.loadLayout('ridge');
  const { car, VP, track } = model;
  const wall = approach(model, 1, 0, 2, 42);
  const dx = 4 * wall.nx, dy = 4 * wall.ny;
  car.x += dx;
  car.y += dy;
  track.edges.resolve(car, VP, dx, dy);
  assert.ok(wall.gap() >= VP.a + VP.rw + .684);
  assert.ok(car.vx < 0 && car.impact > 41);
});

test('The rail panels follow each circuit without a fold or a crossing', () => {
  const model = createModel();
  const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  for (const id of model.TRACK_IDS) {
    model.loadLayout(id);
    const { X, Y, NX, NY, edges } = model.track;
    for (const side of [-1, 1]) {
      const points = edges.samples[side].map(k => {
        const offset = side * edges.wallAt(k, side);
        return { k, x: X[k] + offset * NX[k], y: Y[k] + offset * NY[k] };
      });
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        const label = [id, side, a.k, b.k].join(' ');
        // The steel cap projects 141 mm beyond the face of the rail.
        const dx = b.x - a.x + side * .141 * (NX[b.k] - NX[a.k]);
        const dy = b.y - a.y + side * .141 * (NY[b.k] - NY[a.k]);
        assert.ok(dx * (X[b.k] - X[a.k]) + dy * (Y[b.k] - Y[a.k]) > 0, label);
        for (const { a: c, b: d } of edges.nearbyRails(a)) {
          assert.ok(cross(a, b, c) * cross(a, b, d) >= 0 || cross(c, d, a) * cross(c, d, b) >= 0, label);
        }
      }
    }
  }
});

test('A shallow scrape along a jointed rail does not stop the car like a head-on crash', () => {
  const model = createModel({ envelopes, lineOffsets });
  model.prefs.layout = 'mapped';
  model.loadLayout('spa');
  const { car, track } = model, { N, X, Y, NX, NY, TX, TY, K } = track;
  let contacts = 0;
  for (const [id, degrees, speed, steer] of [['sn5', 8, 28, .15], ['sn5', 8, 20, .08], ['sn3', 12, 28, .15]]) {
    model.applyCar(id);
    for (let i = 0; i < N; i++) for (const side of [-1, 1]) {
      // Use the straight rails. In a tight corner the same heading can be a real head-on hit.
      if (track.pit?.side === side && track.pit.open[i]) continue;
      if (Array.from({ length: 19 }, (_, q) => Math.abs(K[(i + q - 3 + N) % N])).some(bend => bend > .006)) continue;
      model.placeCar(i);
      const offset = side * (track.edges.wallAt(i, side) - 1.5);
      const into = side * Math.sign(TX[i] * NY[i] - TY[i] * NX[i]);
      Object.assign(car, {
        x: X[i] + offset * NX[i], y: Y[i] + offset * NY[i],
        psi: car.psi + into * degrees * Math.PI / 180, vx: speed, impact: 0,
      });
      model.syncWheels();
      // Hit the rail, then steer away from it.
      let hit = false;
      for (let step = 0; step < 90; step++) {
        const before = Math.hypot(car.vx, car.vy);
        model.physStep(1 / 240, { delta: hit ? -into * steer : 0, thr: 0, brake: 0 });
        if (!car.impact) continue;
        hit = true;
        contacts++;
        const after = Math.hypot(car.vx, car.vy);
        assert.ok(after > before / 2, `${id}, sample ${i}, side ${side}: ${before.toFixed(1)} to ${after.toFixed(1)} m/s`);
        car.impact = 0;
      }
    }
  }
  assert.ok(contacts > 1000, String(contacts));
});

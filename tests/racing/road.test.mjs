import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createModel } from '../../art/racing_tables.mjs';
import { curbProfile, grassHeight, pavedHeight, roadProfile, shoulderScale, surfaceHeight, tireLoads, tireSurface } from '../../public/games/racing/road.js';

const g = 9.81;
function straight(grades) {
  const N = grades.length;
  return roadProfile({ N, ds: 2, HD: grades, TX: Array(N).fill(1), TY: Array(N).fill(0) });
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `Expected ${expected}, got ${actual}`);
}

test('The road resolves gravity along the slope and across the car', () => {
  const grade = .12;
  const profile = straight([grade, grade, grade]);
  const view = profile.sample({ s: 1, psi: Math.PI / 2, vx: 25, vy: 0 }, g);
  const angle = Math.atan(grade);
  near(view.normal, g * Math.cos(angle));
  near(view.gravityX, 0);
  near(view.gravityY, g * Math.sin(angle));
});

test('Speed along the road changes the load in dips and on crests', () => {
  // The grade changes by 2 percent over 4 meters. The vertical radius is 200 meters.
  const profile = straight([0, .01, 0, -.01]);
  const car = { s: 0, psi: 0, vx: 30, vy: 0 };
  near(profile.sample(car, g).normal, g + 30 ** 2 / 200);
  car.s = 4;
  near(profile.sample(car, g).normal, g - 30 ** 2 / 200);
  car.vx = -30;
  near(profile.sample(car, g).normal, g - 30 ** 2 / 200);
  car.psi = Math.PI / 2;
  near(profile.sample(car, g).normal, g);
});

test('The load stays continuous across the start line', () => {
  const profile = straight([0, .01, 0, -.01]);
  const car = { s: 0, psi: 0, vx: 22, vy: 4 };
  const before = { ...profile.sample({ ...car, s: -1 }, g) };
  assert.deepEqual(profile.sample({ ...car, s: 7 }, g), before);
  const line = { ...profile.sample(car, g) };
  assert.deepEqual(profile.sample({ ...car, s: 8 }, g), line);
});

const vehicle = { front: .52, m: 300, h: .27, L: 1.55, tw: 1.22, aeroF: .4, lltF: .55 };
test('Aerodynamic and inertial forces use the specified axle shares', () => {
  const car = { ax: 5, ay: 9, Fz: [] };
  tireLoads(car, vehicle, 3000, 1000);
  const [fl, fr, rl, rr] = car.Fz;
  near(fl + fr, 3000 * .52 + 1000 * .4 - 300 * 5 * .27 / 1.55);
  near(fl + fr + rl + rr, 4000);
  near((fr - fl + rr - rl) / 2, 300 * 9 * .27 / 1.22);
  near((fr - fl) / (rr - rl), .55 / .45);
});

test('An unloaded tire cannot add vertical force', () => {
  const car = { ax: -16, ay: 14, Fz: [] };
  tireLoads(car, vehicle, 2300, 500);
  assert.equal(car.Fz[2], 0);
  assert.ok(car.Fz.every(value => value >= 0));
  near(car.Fz.reduce((sum, value) => sum + value), 2800);
  tireLoads(car, vehicle, -500, 100);
  assert.deepEqual(car.Fz, [0, 0, 0, 0]);
});

test('Both ends of each curb follow the painted ramps and the raised apron', () => {
  for (const width of [.75, 1.25]) {
    const circuit = {
      track: { N: 6, kerb: [0, 1, 1, 1, 1, 0], K: [0, 0, 0, 0, 0, 0] },
      halfWidth: 4, kerbWidth: width, curb: curbProfile(width), trackH: () => 3, wallAt: () => 12,
    };
    function height(i0, t, across) {
      return surfaceHeight(circuit, { d: -(4 + across * width), s: 0, i0, t });
    }
    near(height(0, .99, .46), height(0, 0, .46));
    assert.ok(height(0, .99, .46) < 3.02);
    near(height(1, 0, .46), 3.026);
    near(height(1, .5, .46), 3.0495);
    near(height(2, .2, .46), 3.073);
    near(height(3, .5, .46), 3.0495);
    near(height(3, 1, .46), 3.026);
    near(height(2, .4, 1), 3.023);
    near(height(2, .4, 1 + .4 / width), 3.015);
  }
});

test('A wheel follows the visible triangle when the centerline projection stops at a bend', () => {
  function mesh(vertices, faces) {
    const position = { array: new Float32Array(vertices) };
    const index = { array: new Uint16Array(faces) };
    return { geometry: { attributes: { position }, index } };
  }
  const surfaces = {
    Asphalt: mesh([-6,1,1, -6,1,5, -2,1,1, -2,1,5], [0,1,2, 1,3,2]),
    Curb: mesh([-5,1.125,1, -6,1.25,5, -2,1.375,1], [0,1,2]),
    // The renderer hides this folded triangle because its front face points down.
    Apron: mesh([-6,2,1, -6,2,5, -2,2,1], [0,2,1]),
  };
  const circuit = { scene: { getObjectByName: name => surfaces[name] }, halfWidth: 4, trackH: () => 1 };
  const projection = { s: 0, d: 0, i0: 0, t: 0 };
  near(surfaceHeight(circuit, projection, -4.5, -2), 1.21875);
  near(surfaceHeight(circuit, projection, -2.5, -4), 1);
  near(surfaceHeight(circuit, projection, -2.5, 4), 1.02);
});

test('The first surface wins a tie at a cell boundary', () => {
  const index = { array: new Uint16Array([0,1,2, 1,3,2]) };
  function strip(start, end) {
    const position = { array: new Float32Array([-8,start,0, -8,end,4, -4,start,0, -4,end,4]) };
    return { geometry: { attributes: { position }, index } };
  }
  const meshes = { Asphalt: strip(1, 1), Curb: strip(2, 1), Apron: strip(2, 1) };
  const scene = { getObjectByName: name => meshes[name] };
  assert.equal(tireSurface(scene, -4, -4), 'road');
  assert.equal(tireSurface(scene, -4, -2), 'curb');
  assert.equal(pavedHeight(scene, -4, -2), 1.5);
  assert.equal(tireSurface(scene, -3.999, -2), null);
});

test('The tire uses the visible surface where the apron covers the grass', () => {
  function triangle(x, height, width = 1) {
    const position = { array: new Float32Array([x,height,0, x,height,1, x+width,height,0]) };
    return { geometry: { attributes: { position }, index: { array: new Uint16Array([0,1,2]) } } };
  }
  const meshes = {
    Asphalt: triangle(-2, .02, 3), Shoulder: triangle(-3, .01),
    Curb: triangle(0, .07), Apron: triangle(1, .02), Verge: triangle(1, 0, 3),
  };
  const scene = { getObjectByName: name => meshes[name] };
  assert.equal(tireSurface(scene, -2.75, -.1), 'road');
  assert.equal(tireSurface(scene, -1.75, -.1), 'road');
  assert.equal(tireSurface(scene, .25, -.1), 'curb');
  assert.equal(tireSurface(scene, 1.25, -.1), 'apron');
  assert.equal(tireSurface(scene, 2.25, -.1), 'grass');
  assert.equal(tireSurface(scene, 1.25, .1), null);
  assert.ok(Math.abs(pavedHeight(scene, .25, -.1) - .07) < 1e-6);
  assert.ok(Math.abs(pavedHeight(scene, 1.25, -.1) - .02) < 1e-6);
  assert.equal(pavedHeight(scene, 2.25, -.1), null);
  assert.equal(pavedHeight(scene, 1.25, .1), null);
  assert.equal(grassHeight(scene, 2.25, -.1), 0);
  assert.equal(grassHeight(scene, 1.25, -.1), null);
  assert.equal(grassHeight(scene, 1.25, .1), null);
});

test('The shoulder tapers on both approaches to each tight Michigan bend', () => {
  const model = createModel();
  model.loadLayout('michigan');
  const { track } = model;
  const circuit = { track, halfWidth: 2.5, kerbWidth: .625, wallAt: track.edges.wallAt };
  for (const [side, start, end] of [[-1, 69, 70], [1, 183, 184]]) {
    const scale = shoulderScale(circuit, side);
    for (const [apex, step] of [[start, -1], [end, 1]]) {
      const adjacent = scale[apex + step];
      assert.ok(scale[apex] < adjacent && adjacent < scale[apex + 2 * step]);
      assert.ok(adjacent - scale[apex] < .15);
    }
  }
});

test('The outer strip stays inside the narrow apron at Spa', () => {
  const track = { N: 2, kerb: [1, 1], K: [0, 0] };
  const circuit = { track, halfWidth: 4, kerbWidth: 1, curb: curbProfile(1), trackH: () => 0, wallAt: () => 5.4 };
  const height = d => surfaceHeight(circuit, { s: 0, d, i0: 0, t: 0 });
  near(height(5), .023);
  near(height(5.02), .019);
  near(height(5.04), .015);
  near(height(5.06), .0125);
});

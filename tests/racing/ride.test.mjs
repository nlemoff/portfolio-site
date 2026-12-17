import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Vector3 } from '../../public/games/vendor/three.module.min.js';
import { createLivePose, createRide, sampleWheel } from '../../public/games/racing/ride.js';

test('An uneven display interval keeps the chassis and wheels together between physics steps', () => {
  const step = 1 / 240;
  const car = { x: 0, y: 0, psi: 0, delta: 0, spin: [0, 0, 0, 0], w: [150, 150, 150, 150] };
  const pose = createLivePose(car, step);
  const previous = { w: car.w };
  let elapsed = 0, remainder = 0;
  for (let i = 0; i < 144; i++) {
    const interval = 1 / 144 + (i % 2 ? .001 : -.001);
    elapsed += interval;
    remainder += interval;
    while (remainder >= step) {
      Object.assign(previous, car);
      car.x += 30 * step;
      pose.advance(previous);
      remainder -= step;
    }
    const frame = pose.sample(previous, remainder);
    assert.ok(Math.abs(frame.x - 30 * (elapsed - step)) < 1e-10);
    assert.ok(Math.abs(frame.x + .2 * frame.spin[0]) < 1e-10);
  }
});

test('A wheel can stop or reverse during a step without a render changing its angle', () => {
  const step = 1 / 240;
  const previous = { x: 4, y: 3, psi: 2, delta: .1, w: [60, 60, -60, 0] };
  const car = { x: 4.1, y: 3.1, psi: 2.01, delta: .11, spin: [0, 0, 0, 0], w: [0, -60, -60, 0] };
  const pose = createLivePose(car, step);
  pose.advance(previous);
  const actual = structuredClone(car);
  const frame = pose.sample(previous, step / 2);
  assert.deepEqual(frame.spin, [-.09375, -.0625, .125, 0]);
  assert.equal(frame.x, 4.05);
  assert.equal(frame.psi, 2.005);
  assert.equal(frame.delta, car.delta);
  assert.deepEqual(pose.sample(previous, 0).spin, [0, 0, 0, 0]);
  assert.deepEqual(pose.sample(previous, step).spin, [-.125, 0, .25, 0]);
  assert.deepEqual(car, actual);
});

const vehicle = {
  id: 'sn5', m: 316.6, L: 1.55, a: .74245, b: .80755, tw: 1.208, h: .2585, rw: .2032,
  kwF: 32.13, kwR: 19.49, kF: 310.8, kR: 269.8, rcF: .04, rcR: .04,
};

function flatRoad() {
  const ride = createRide(vehicle);
  const car = { x: 0, y: 0, psi: 0, vx: 20, vy: 0, r: 0, idx: 0, d: 0 };
  const circuit = { halfWidth: 4, project: () => ({ s: 0, d: 0 }), trackH: () => 0 };
  const wheels = Array.from({ length: 4 }, () => ({ height: .02, asphalt: .02 }));
  const body = {
    position: {},
    rotation: { set(x, y, z) { this.x = x; this.z = z; } },
  };
  const model = { g: { rotation: { x: 0, z: 0 } }, body, wheels };
  function brake(t, force) {
    body.position.y = -.005 * force;
    body.rotation.z = -.008 * force;
    body.rotation.x = 0;
    ride.update(model, car, circuit, t);
    return { height: body.position.y, pitch: body.rotation.z };
  }
  return { ride, brake };
}

test('A brake step compresses the front springs over time and settles at the static load', () => {
  const { brake } = flatRoad();
  brake(0, 0);
  const initial = brake(1 / 60, 1);
  assert.ok(initial.pitch < 0 && initial.pitch > -.004);
  for (let frame = 2; frame < 120; frame++) brake(frame / 60, 1);
  const end = brake(2, 1);
  assert.ok(Math.abs(end.height + .005) < 1e-7);
  assert.ok(Math.abs(end.pitch + .008) < 1e-7);
});

test('The front wing clears an uphill bend when brake dive makes the body almost level', () => {
  const grade = .016;
  const circuit = { halfWidth: 4, project: (x, y) => ({ s: x, d: y }), trackH: s => grade * s };
  const car = { x: 0, y: 0, psi: 0, vx: 14, vy: 0, r: .2, idx: 0, d: 0 };
  const g = new Group(), body = new Group();
  g.add(body);
  g.position.y = .02;
  g.rotation.set(0, 0, Math.atan(grade), 'YZX');
  body.position.y = -.006;
  body.rotation.set(-.008, 0, -.018);
  const wheels = [vehicle.a, vehicle.a, -vehicle.b, -vehicle.b].map((x, i) => {
    const height = circuit.trackH(x) + .02;
    const steer = new Group();
    steer.position.y = vehicle.rw;
    return { x, z: (i % 2 - .5) * vehicle.tw, height, asphalt: height, deflection: 0, steer };
  });
  createRide(vehicle).update({ g, body, wheels }, car, circuit, 0);
  const tip = body.localToWorld(new Vector3(vehicle.a + vehicle.rw + .684, .04, -.702));
  assert.ok(tip.y - circuit.trackH(tip.x) - .02 > .003);
});

test('A linear change in load has the same response at 30, 60, and 120 Hz', () => {
  function sample(rate) {
    const { brake } = flatRoad();
    const steps = rate / 10;
    for (let i = 0; i < steps; i++) brake(i / rate, i / steps);
    return brake(.1, 1);
  }
  const reference = sample(120);
  for (const rate of [30, 60]) {
    const result = sample(rate);
    assert.ok(Math.abs(result.height - reference.height) < 1e-9);
    assert.ok(Math.abs(result.pitch - reference.pitch) < 1e-9);
  }
});

test('Pause holds the suspension and a small replay seek discards the preceding motion', () => {
  const { brake, ride } = flatRoad();
  brake(0, 0);
  const pose = brake(.02, 1);
  assert.deepEqual(brake(.02, 1), pose);
  ride.reset();
  assert.deepEqual(brake(.03, 0), flatRoad().brake(.03, 0));
});

test('The suspension follows the cross slope on the inside of a hairpin', () => {
  const track = { N: 2, X: [0, 2], Y: [0, 0], TX: [1, 1], TY: [0, 0], H: [0, -.12], kerb: [0, 0] };
  const circuit = {
    scene: { getObjectByName: () => null }, track, trackH: s => -.06 * s,
    halfWidth: 4, kerbWidth: 1, crossSlope: { '-1': [-.06, .06] },
  };
  function reference(x, d) {
    const wheel = {};
    sampleWheel(wheel, circuit, { i0: 0, s: x, d, t: x / 2 }, x, d);
    return wheel.asphalt;
  }
  // The right edge stays level while the centerline descends by 12 cm.
  assert.ok(Math.abs(reference(0, -5) - reference(2, -5)) < 1e-9);
  assert.ok(Math.abs(reference(0, -4) - reference(2, -4) - .12) < 1e-9);
  assert.ok(Math.abs(reference(0, 5) - reference(2, 5) - .12) < 1e-9);
});

test('The floor lift on a bank keeps the wing inside the car footprint', () => {
  const grade = .2;
  const circuit = {
    halfWidth: 4, project: (x, y) => ({ s: x - y, d: 0 }),
    trackH: s => grade * s + (s > 2 ? .18 : 0),
  };
  const car = { x: 0, y: 0, psi: 0, vx: 10, vy: 0, r: 0, idx: 0, d: 4 };
  const g = new Group(), body = new Group();
  g.add(body);
  g.position.y = .02;
  g.rotation.set(-Math.atan(grade), 0, Math.atan(grade), 'YZX');
  const wheels = [vehicle.a, vehicle.a, -vehicle.b, -vehicle.b].map((x, i) => {
    const z = (i % 2 - .5) * vehicle.tw;
    const height = circuit.trackH(x + z) + .02;
    const steer = new Group();
    steer.position.y = vehicle.rw;
    return { x, z, height, asphalt: height, deflection: 0, steer };
  });
  const ride = createRide(vehicle);
  ride.update({ g, body, wheels }, car, circuit, 0);
  const center = body.getWorldPosition(new Vector3());
  assert.ok(center.y > .14);
  assert.ok(Math.hypot(center.x, center.z) < 1e-9);

  g.rotation.set(0, 0, 0);
  body.position.y = 0;
  circuit.trackH = () => 0;
  for (const wheel of wheels) wheel.height = wheel.asphalt = .02;
  ride.reset();
  ride.update({ g, body, wheels }, car, circuit, 1);
  assert.equal(Math.hypot(body.position.x, body.position.z), 0);
});

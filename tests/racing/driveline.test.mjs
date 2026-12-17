import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDriveline, frontWheelAngle } from '../../public/games/racing/driveline.js';

test('The SN5 steering linkage gives the inside wheel a larger angle in either direction', () => {
  const sn5 = { splitSteering: true };
  const degree = Math.PI / 180;
  for (const [mean, inner, outer] of [[10, 10.201, 9.799], [20, 20.824, 19.176]]) {
    for (const turn of [-1, 1]) {
      const angle = mean * degree * turn;
      const inside = turn === 1 ? 0 : 1;
      assert.ok(Math.abs(frontWheelAngle(sn5, angle, inside) / degree - turn * inner) < .01);
      assert.ok(Math.abs(frontWheelAngle(sn5, angle, 1 - inside) / degree - turn * outer) < .01);
      assert.equal(frontWheelAngle({ splitSteering: false }, angle, inside), angle);
    }
  }
});

test('Both SN5 front wheels turn progressively up to the steering stop', () => {
  const limit = 38 * Math.PI / 180;
  for (const index of [0, 1]) {
    let last = -Infinity;
    for (let i = -380; i <= 380; i++) {
      const angle = frontWheelAngle({ splitSteering: true }, i * limit / 380, index);
      assert.ok(angle > last && Math.abs(angle) <= limit);
      last = angle;
    }
  }
});

const dt = 1 / 240;
const vehicle = { rw: .2, G: 3, bias: .55, m: 300, Iz: 89, Pmech: Infinity, eta: 1 };
const wheelInertia = .18, motorInertia = .0383;
const rearInertia = wheelInertia + motorInertia * vehicle.G ** 2 / 2;

function fixture(overrides = {}) {
  const four = value => Array(4).fill(value);
  const car = {
    w: four(100), vx: 20, vy: 0, r: 0, Fz: four(750), abs: four(1),
    Fl: four(0), Ft: four(0), util: four(0), off: four(false),
  };
  const drive = createDriveline({
    car, vehicle, wheelInertia, motorInertia, resistance: 0,
    wheelX: [.8, .8, -.8, -.8], wheelY: [.6, -.6, .6, -.6],
    differential: { pre: 10, lockOn: .58, lockOff: .43 },
    ...overrides,
  });
  function contact(stiffness = 0) {
    for (let i = 0; i < 4; i++) drive.contact(i, 1, 0, 1000, stiffness);
  }
  return { car, drive, contact };
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `Expected ${expected}, got ${actual}`);
}

test('The rear brakes decelerate the wheels and the motor in both directions', () => {
  const torque = 400;
  for (const sign of [-1, 1]) {
    const { car, drive, contact } = fixture();
    car.w.fill(sign * 100);
    car.vx *= sign;
    contact();
    drive.advance(dt, 0, torque, 0, 0, 0);
    for (const w of car.w.slice(0, 2)) near(w, sign * (100 - dt * torque * vehicle.bias / (2 * wheelInertia)));
    for (const w of car.w.slice(2)) near(w, sign * (100 - dt * torque * (1 - vehicle.bias) / (2 * rearInertia)));
  }
});

test('The motor cannot add more energy than its power limit during rapid wheelspin', () => {
  const motor = { ...vehicle, Pmech: 50_000, eta: .95 };
  const { car, drive, contact } = fixture({ vehicle: motor });
  const before = car.w[2];
  const available = motor.Pmech * motor.eta;
  contact();
  const result = drive.advance(dt, available / before, 0, 0, 0, 0);
  const after = car.w[2];
  const energy = rearInertia * (after ** 2 - before ** 2);
  assert.ok(energy <= available * dt);
  assert.ok(energy > available * dt * .999);
  near(energy, result.driveTorque * (before + after) * .5 * dt);
});

test('Brakes can stop one rear wheel without reversing it or locking the other wheel', () => {
  const { car, drive, contact } = fixture();
  car.w = [.1, -.1, .1, 30];
  car.abs[3] = .2;
  contact();
  drive.advance(dt, 0, 400, 0, 0, 0);
  assert.deepEqual(car.w.slice(0, 3), [0, 0, 0]);
  assert.ok(car.w[3] > 0 && car.w[3] < 30);
});

test('The chassis receives the full contact impulse from the tires', () => {
  const { car, drive, contact } = fixture();
  car.w = [101, 101, 99, 99];
  car.Fl = [180, 180, -140, -140];
  const before = [...car.w];
  contact(dt * vehicle.rw ** 2 * 18000 / car.vx);
  const force = drive.advance(dt, 0, 0, 80, 0, 0);
  const wheelImpulse = car.w.reduce((sum, w, i) =>
    sum + (i < 2 ? wheelInertia : rearInertia) * (w - before[i]), 0);
  near(force.x * dt + wheelImpulse / vehicle.rw, 0);
  near(force.x, car.Fl.reduce((sum, value) => sum + value));
  near(force.yaw, 0);
});

test('Motor torque respects the grip that remains after a lateral tire force', () => {
  const { car, drive, contact } = fixture();
  car.Ft[2] = car.Ft[3] = 800;
  contact(.4);
  const force = drive.advance(dt, 2500, 0, 0, 1600, -1280);
  near(force.x, 1200);
  near(force.y, 1600);
  near(force.yaw, -1280 + .6 * (car.Fl[1] - car.Fl[0]));
  near(car.Fl[2], 600);
  near(car.Fl[3], 600);
  near(car.util[2], 1);
  near(car.util[3], 1);
});

test('A rear tire can leave its grip limit when the opposite tire slips', () => {
  const { car, drive } = fixture({
    vehicle: { ...vehicle, rw: .25, G: 4, bias: 0 }, wheelInertia: .2, motorInertia: .05,
    differential: { pre: 0, lockOn: 0, lockOff: 0 },
  });
  car.w.fill(40);
  car.vx = 10;
  const grip = [1000, 1000, 192, 288];
  for (let i = 0; i < 4; i++) drive.contact(i, 1, 0, grip[i], .4);
  drive.advance(dt, 0, 480, 0, 0, 0);
  // With the left tire at its limit, the axle equations reduce to
  // 2L + R = -4 and L + (2 + stiffness)R = -5 for the two speed changes.
  const stiffness = 2 / -Math.expm1(-2) - 1;
  const right = -6 / (3 + 2 * stiffness);
  near(car.Fl[2], -grip[2]);
  near(car.Fl[3], .2 * stiffness * right / (dt * .25));
  near(car.w[3], 40 + right);
  near(car.w[2], 40 + (-4 - right) / 2);
});

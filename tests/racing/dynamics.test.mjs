import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createModel } from '../../art/racing_tables.mjs';

const dt = 1 / 240;

function rollingStart(id, speed, handling = 'simulation') {
  const model = createModel();
  Object.assign(model.prefs, { handling, assist: false });
  model.applyCar(id);
  model.car.vx = speed;
  model.syncWheels();
  return model;
}

test('Only forces at the pavement shift weight between the axles on a level road', () => {
  for (const handling of ['simulation', 'damp']) {
    const { car, VP, physStep } = rollingStart('sn5', 32, handling);
    let tireForce = 0;
    const toe = .3 * Math.PI / 180;
    for (let i = 0; i < 80; i++) {
      const speed = car.vx;
      physStep(dt, { delta: 0, thr: 0, brake: i < 40 ? 0 : .25 }, true);
      const downforce = .5 * 1.162 * speed ** 2 * VP.ClA;
      const expected = VP.m * VP.g * VP.front + downforce * VP.aeroF - tireForce * VP.h / VP.L;
      assert.ok(Math.abs(car.Fz[0] + car.Fz[1] - expected) < 1e-6, handling + ' step ' + i);
      const force = car.Fl[0] + car.Fl[1] + (car.Fl[2] + car.Fl[3]) * Math.cos(toe)
        + (car.Ft[2] - car.Ft[3]) * Math.sin(toe);
      tireForce += (force - tireForce) * dt / .06;
    }
    assert.ok(car.vx < 31);
  }
});

test('The SN3 settles after a short turn with the pedals released', () => {
  for (const sign of [-1, 1]) {
    const { car, physStep } = rollingStart('sn3', 30);
    let peak = 0;
    for (let i = 0; i < 336; i++) {
      const time = i * dt;
      const angle = sign * .075 * Math.max(0, Math.min(1, time / .2, (.55 - time) / .2));
      physStep(dt, { delta: angle, thr: 0, brake: 0 }, true);
      peak = Math.max(peak, Math.abs(Math.atan2(car.vy, car.vx)));
    }
    assert.ok(peak < .15, 'Peak sideslip in radians was ' + peak);
    assert.ok(Math.abs(car.r) < .01);
    assert.ok(sign * car.psi > .15);
  }
});

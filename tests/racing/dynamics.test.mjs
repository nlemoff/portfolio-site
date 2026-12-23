import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createModel } from '../../art/racing_tables.mjs';
import { envelopes } from '../../public/games/racing/tables.js';

const dt = 1 / 240;

function rollingStart(id, speed, handling = 'simulation') {
  const model = createModel();
  Object.assign(model.prefs, { handling, assist: false });
  model.applyCar(id);
  model.car.vx = speed;
  model.syncWheels();
  return model;
}

test('A straight launch in Michigan keeps the car on the pavement until the timing line', () => {
  for (const handling of ['original', 'simulation', 'damp']) {
    const model = rollingStart('sn5', 0, handling);
    model.loadLayout('michigan');
    model.placeCar(model.track.gridK);
    const { car, physStep } = model;
    const start = car.s;
    for (let i = 0; i < 8 / dt && car.s >= start; i++) {
      physStep(dt, { delta: 0, thr: .4, brake: 0 });
      assert.ok(Math.abs(car.d) < .1, handling + ' offset ' + car.d);
      assert.ok(!car.off.some(Boolean));
    }
    assert.ok(car.s < 1, handling + ' did not cross the line');
  }
});

test('Negligible brake pressure cannot change the force on a tire that slides sideways', () => {
  for (const handling of ['simulation', 'damp']) {
    const slide = brake => {
      const { car, physStep } = rollingStart('sn5', 0, handling);
      car.vy = 12;
      physStep(dt, { delta: .25, thr: 0, brake, brakeOnly: true }, true);
      return car;
    };
    const free = slide(0), braked = slide(1e-10);
    for (let i = 0; i < 4; i++) {
      assert.ok(free.Ft[i] < 0);
      assert.ok(Math.abs(free.Ft[i] - braked.Ft[i]) < 1e-4, handling + ' wheel ' + i);
    }
  }
});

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

test('The SN5 can spin its wheels on grass and regain grip after throttle release', () => {
  const { car, VP, physStep } = rollingStart('sn5', .35);
  car.off.fill(1);
  let peak = 0;
  for (let i = 0; i < 240; i++) {
    const energy = car.energy;
    physStep(dt, { delta: 0, thr: i < 217 ? 1 : 0, brake: 0 }, true);
    peak = Math.max(peak, (car.energy - energy) / dt);
  }
  assert.ok(peak <= VP.Pmax + .001 && peak > VP.Pmax * .99);
  assert.ok(car.rpm > 5000 && car.vx * 3.6 < 10);
  assert.equal(car.thr, 0);
  for (let i = 0; i < 240; i++) physStep(dt, { delta: 0, thr: 0, brake: 0 }, true);
  assert.ok(Math.max(...car.kap.map(Math.abs)) < .1);
  assert.ok(car.rpm < 1000);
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

test('ABS controls wheel slip while the driver increases pedal pressure', () => {
  for (const handling of ['simulation', 'damp']) {
    for (const id of ['sn3', 'sn4', 'sn5']) {
      const { car, prefs, physStep, PEAK } = rollingStart(id, 11, handling);
      prefs.assist = true;
      let peak = 0;
      for (let i = 0; i < 240 && car.vx > 3; i++) {
        physStep(dt, { delta: 0, thr: 0, brake: 1 }, true);
        peak = Math.max(peak, -Math.min(...car.kap));
      }
      assert.ok(peak > .7 * PEAK.k && peak < 1.5 * PEAK.k, id + ' ' + handling + ' slip ' + peak);
      assert.ok(car.vx <= 3, id + ' ' + handling);
    }
  }
});

test('A tire that crosses the pavement edge loses grip across the tread', () => {
  for (const [id, width] of [['sn3', .1778], ['sn4', .18542], ['sn5', .18542]]) {
    const model = rollingStart(id, 0);
    model.prefs.layout = 'mapped';
    model.loadLayout('spa');
    const { track, car, VP, physStep, placeCar } = model;
    const nx = track.NX[0], ny = track.NY[0];
    const across = (x, y) => (x - track.X[0]) * nx + (y - track.Y[0]) * ny;
    track.surfaceAt = (x, y) => across(x, y) > 4.35 ? 'grass' : 'road';
    for (const mm of [-120, -40, 0, 40, 120]) {
      placeCar(0);
      const d = 4.35 - VP.tw / 2 + mm / 1000;
      car.x += d * nx;
      car.y += d * ny;
      physStep(dt, { delta: 0, thr: 0, brake: 1 }, false);
      const grass = Math.min(1, Math.max(0, .5 + mm / (1000 * width)));
      assert.ok(Math.abs(car.off[2] - grass) < .005, id + ' at ' + mm + ' mm');
      assert.equal(car.off[3], 0);
    }
  }
});

test('A tire that has half its tread on grass retains part of the pavement grip', () => {
  for (const handling of ['simulation', 'damp']) {
    const [road, edge, grass] = [0, .5, 1].map(share => {
      const { car, physStep } = rollingStart('sn5', 18, handling);
      car.off.fill(share);
      car.alr.fill(.12);
      physStep(dt, { delta: 0, thr: 0, brake: 0 }, true);
      return { force: Math.abs(car.Ft[0]), speed: car.w[0] };
    });
    assert.ok(road.force > grass.force, handling);
    assert.ok(Math.abs(edge.force - (road.force + grass.force) / 2) < 1e-6, handling);
    assert.ok(road.speed > edge.speed && edge.speed > grass.speed, handling);
  }
});

test('The driver aid can stop each car without brake lock on level pavement with ABS off', () => {
  for (const handling of ['simulation', 'damp']) {
    for (const id of ['sn3', 'sn4', 'sn5']) {
      const { car, physStep, virtualDriver, PEAK } = rollingStart(id, 100 / 3.6, handling);
      const envelope = envelopes[id + ':r:' + handling];
      const pedal = { digital: true, thr: 0, brake: 1, steer: 0 };
      for (let i = 0; i < 960 && car.vx > 1; i++) {
        physStep(dt, virtualDriver(dt, pedal, envelope), true);
        assert.ok(Math.min(...car.kap) > -PEAK.k, handling + ' ' + id + ' step ' + i);
      }
      assert.ok(car.vx <= 1);
      assert.ok(car.x < (handling === 'damp' ? 36 : 30));
    }
  }
});

test('The driver aid leaves traction for a damp start and raw throttle can still spin the tires', () => {
  for (const id of ['sn3', 'sn4', 'sn5']) {
    function launch(aided) {
      const { car, physStep, virtualDriver, PEAK } = rollingStart(id, 0, 'damp');
      const envelope = envelopes[id + ':r:damp'];
      const pedal = { digital: true, thr: 1, brake: 0, steer: 0 };
      let peak = 0;
      for (let i = 0; i < 480; i++) {
        const input = aided ? virtualDriver(dt, pedal, envelope) : { delta: 0, thr: 1, brake: 0 };
        physStep(dt, input, true);
        peak = Math.max(peak, car.kap[2], car.kap[3]);
      }
      return { slip: peak / PEAK.k, speed: car.vx };
    }
    const raw = launch(false), aided = launch(true);
    assert.ok(raw.slip > 1 && aided.slip < 1, id + ' rear slip ' + aided.slip);
    assert.ok(aided.speed > raw.speed, id);
  }
});

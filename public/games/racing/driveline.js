// Rolling resistance on grass is six times the value on pavement.
export function rollingForce(coefficient, load, grass) {
  return coefficient * load * (1 + 5 * grass);
}

// A brake can stop its wheel. It cannot push the wheel into reverse.
function afterBrake(momentum, limit) {
  return momentum > limit ? momentum - limit : momentum < -limit ? momentum + limit : 0;
}

// The motor resists the average wheel speed. The differential resists the speed difference.
function rearAxle(w, left, right, rotor, lockLimit) {
  const a = left.inertia + rotor, d = right.inertia + rotor;
  const brakeL = left.brake, brakeR = right.brake;
  let p = left.momentum, q = right.momentum;
  const locked = afterBrake(p + q, brakeL + brakeR) / (a + d + 2 * rotor);
  // At rest, each brake can supply any impulse up to its limit. Use the smallest transfer.
  const lock = locked
    ? (a + rotor) * locked - p + Math.sign(locked) * brakeL
    : Math.max(-p - brakeL, q - brakeR, Math.min(0, -p + brakeL, q + brakeR));
  if (Math.abs(lock) <= lockLimit) {
    w[2] = w[3] = locked;
    return;
  }
  const transfer = Math.sign(lock) * lockLimit;
  p += transfer;
  q -= transfer;
  // Test each brake with its own wheel stationary before solving both wheel speeds.
  const speedL = afterBrake(p, brakeL) / a, speedR = afterBrake(q, brakeR) / d;
  const signL = Math.sign(afterBrake(p - rotor * speedR, brakeL));
  const signR = Math.sign(afterBrake(q - rotor * speedL, brakeR));
  if (!signL || !signR) {
    w[2] = signL ? speedL : 0;
    w[3] = signR ? speedR : 0;
    return;
  }
  p -= signL * brakeL;
  q -= signR * brakeR;
  const determinant = a * d - rotor * rotor;
  w[2] = (d * p - rotor * q) / determinant;
  w[3] = (a * q - rotor * p) / determinant;
}

// Reuse the contact data at 240 Hz. The selected vehicle supplies the current dimensions.
export function createDriveline({ car, vehicle, wheelX, wheelY, wheelInertia, motorInertia, differential, resistance }) {
  const wheels = Array.from({ length: 4 }, () => ({
    cos: 1, sin: 0, grip: 0, limit: 0, stiffness: 0, uncappedStiffness: 0, reference: 0, force: 0,
    inertia: 0, momentum: 0, brake: 0, initialSpeed: 0,
  }));
  const loads = { x: 0, y: 0, yaw: 0, driveTorque: 0 };

  function contact(i, cos, sin, grip, stiffness) {
    const tire = wheels[i];
    tire.cos = cos;
    tire.sin = sin;
    tire.grip = grip;
    tire.limit = Math.sqrt(Math.max(0, grip * grip - car.Ft[i] * car.Ft[i]));
    // Match the exponential slip decay of a free wheel with the same local tire stiffness.
    tire.uncappedStiffness = stiffness > 0 ? stiffness / -Math.expm1(-stiffness / wheelInertia) - wheelInertia : 0;
  }

  function solveWheels(dt, driveTorque) {
    const { rw, G } = vehicle;
    const { w } = car;
    const rotor = motorInertia * G * G / 4;
    const axle = rotor * (wheels[2].initialSpeed + wheels[3].initialSpeed) + dt * driveTorque / 2;
    const ramp = driveTorque >= 0 ? differential.lockOn : differential.lockOff;
    const lockLimit = dt * (differential.pre + ramp * Math.abs(driveTorque)) / 2;
    for (let i = 0; i < 4; i++) {
      const tire = wheels[i];
      tire.force = car.Fl[i];
      tire.stiffness = tire.uncappedStiffness;
      tire.inertia = wheelInertia + tire.stiffness;
      tire.momentum = wheelInertia * tire.initialSpeed + tire.stiffness * tire.reference - dt * rw * tire.force + (i < 2 ? 0 : axle);
    }

    // A rear tire can leave its grip limit when the other wheel changes speed.
    for (let pass = 0; pass <= 4; pass++) {
      for (let i = 0; i < 2; i++) {
        const tire = wheels[i];
        w[i] = afterBrake(tire.momentum, tire.brake) / tire.inertia;
      }
      rearAxle(w, wheels[2], wheels[3], rotor, lockLimit);
      let limitsChanged = false;
      for (let i = 0; i < 4; i++) {
        const tire = wheels[i];
        if (!tire.stiffness) {
          if (i < 2 || !tire.uncappedStiffness) continue;
          const demand = car.Fl[i] + tire.uncappedStiffness * (w[i] - tire.reference) / (dt * rw);
          if (Math.sign(tire.force) * demand >= tire.limit) continue;
          tire.momentum += tire.uncappedStiffness * tire.reference + dt * rw * (tire.force - car.Fl[i]);
          tire.stiffness = tire.uncappedStiffness;
          tire.inertia = wheelInertia + tire.stiffness;
          tire.force = car.Fl[i];
          limitsChanged = true;
          continue;
        }
        const force = tire.force + tire.stiffness * (w[i] - tire.reference) / (dt * rw);
        if (Math.abs(force) <= tire.limit) continue;
        const limited = Math.sign(force) * tire.limit;
        tire.momentum -= tire.stiffness * tire.reference + dt * rw * (limited - tire.force);
        tire.inertia = wheelInertia;
        tire.stiffness = 0;
        tire.force = limited;
        limitsChanged = true;
      }
      if (!limitsChanged) break;
    }
  }

  function advance(dt, driveTorque, brakeTorque, fx, fy, yaw) {
    const { rw, bias, m, Iz } = vehicle;
    const { w, r, vx, vy } = car;
    const dvx = dt * (fx / m + r * vy), dvy = dt * (fy / m - r * vx), dr = dt * yaw / Iz;
    for (let i = 0; i < 4; i++) {
      const tire = wheels[i];
      // Predict the local change in road speed from translation and yaw.
      const dv = (dvx - dr * wheelY[i]) * tire.cos + (dvy + dr * wheelX[i]) * tire.sin;
      tire.initialSpeed = w[i];
      tire.reference = w[i] + dv / rw;
      const brake = brakeTorque * (i < 2 ? bias : 1 - bias) / 2 * car.abs[i];
      const rolling = rollingForce(resistance, car.Fz[i], car.off[i]) * rw;
      tire.brake = dt * (brake + rolling);
    }
    const initialSpeed = (w[2] + w[3]) / 2;
    solveWheels(dt, driveTorque);
    // A spinning axle can gain substantial speed in one step. Limit the work
    // at the mean shaft speed, then solve again with the corrected impulse.
    const meanSpeed = initialSpeed / 2 + (w[2] + w[3]) / 4;
    const power = vehicle.Pmech * vehicle.eta;
    if (driveTorque > 0 && driveTorque * meanSpeed > power) {
      driveTorque = power / meanSpeed;
      solveWheels(dt, driveTorque);
    }
    loads.driveTorque = driveTorque;
    // Apply the equal and opposite contact impulse to the chassis.
    for (let i = 0; i < 4; i++) {
      const tire = wheels[i];
      const force = tire.force + tire.stiffness * (w[i] - tire.reference) / (dt * rw);
      const change = force - car.Fl[i], dx = change * tire.cos, dy = change * tire.sin;
      fx += dx;
      fy += dy;
      yaw += wheelX[i] * dy - wheelY[i] * dx;
      car.Fl[i] = force;
      car.util[i] = tire.grip > 0 ? Math.hypot(force, car.Ft[i]) / tire.grip : 0;
    }
    loads.x = fx;
    loads.y = fy;
    loads.yaw = yaw;
    return loads;
  }

  return { contact, advance };
}

// FEBSim specifies a 38 degree steering limit at the road wheels.
export const DELTA_MAX = 38 * Math.PI / 180;

// Fit the difference between the front tire angles to Berkeley's SN5 steering joints.
// The gradual stop above 30 degrees keeps the inner wheel within the 38 degree limit.
export function frontWheelAngle(vehicle, delta, index) {
  if (!vehicle.splitSteering) return delta;
  const travel = Math.max(0, Math.abs(delta) - Math.PI / 6);
  const mean = delta - Math.sign(delta) * 2.48 * travel * travel;
  const square = mean * mean;
  const offset = square * (.114 + .036 * square);
  return index === 0 ? mean + offset : mean - offset;
}

import { surfaceHeight } from './road.js';

// Draw between the last two complete physics steps. A collision must limit the visible path too.
// Use the current steering angle and pedal inputs. Interpolate the chassis position and wheel rotation.
export function createLivePose(car, step) {
  const frame = Object.create(car);
  frame.spin = [0, 0, 0, 0];
  function advance(previous) {
    for (let i = 0; i < 4; i++) car.spin[i] -= .5 * step * (previous.w[i] + car.w[i]);
  }
  function sample(previous, remainder) {
    const t = remainder / step;
    frame.x = previous.x + t * (car.x - previous.x);
    frame.y = previous.y + t * (car.y - previous.y);
    frame.psi = previous.psi + t * (car.psi - previous.psi);
    for (let i = 0; i < 4; i++) {
      const speed = previous.w[i] + t * (car.w[i] - previous.w[i]);
      frame.spin[i] = car.spin[i] + .5 * (step - remainder) * (speed + car.w[i]);
    }
    return frame;
  }
  return { advance, sample };
}

// Interpolate between the two transverse sections of the road. A projection onto
// the centerline can jump between segments on the outside of a steep turn.
function asphaltHeight(circuit, p, x, y) {
  if (p.pit) return surfaceHeight(circuit, p, x, y);
  if (!circuit.scene) return circuit.trackH(p.s) + .02;
  const { N, X, Y, TX, TY, H } = circuit.track;
  const i = p.i0, j = (i + 1) % N;
  const a = (x - X[i]) * TX[i] + (y - Y[i]) * TY[i];
  const b = (X[j] - x) * TX[j] + (Y[j] - y) * TY[j];
  const t = a + b > 1e-6 ? Math.max(0, Math.min(1, a / (a + b))) : p.t;
  const height = H[i] + t * (H[j] - H[i]) + .02;
  // The suspension follows the same cross slope as the curb and apron.
  const slope = circuit.crossSlope?.[p.d < 0 ? -1 : 1];
  if (!slope || (!slope[i] && !slope[j])) return height;
  const rise = k => {
    const width = Math.abs((x - X[k]) * TY[k] - (y - Y[k]) * TX[k]);
    return slope[k] * Math.min(circuit.kerbWidth, Math.max(0, width - circuit.halfWidth));
  };
  return height + (1 - t) * rise(i) + t * rise(j);
}

export function sampleWheel(wheel, circuit, p, x, y) {
  wheel.projection = p;
  wheel.worldX = x;
  wheel.worldY = y;
  wheel.asphalt = asphaltHeight(circuit, p, x, y);
  wheel.height = surfaceHeight(circuit, p, x, y);
}

// Correct the wheel contacts after the wheel plane tilts.
function seatVehicle({ g, body, wheels }, circuit, car, radius) {
  body.position.x = body.position.z = 0;
  if (Math.abs(g.rotation.x) + Math.abs(g.rotation.z) < 1e-6) return;
  g.updateMatrix();
  const a = g.matrix.elements;
  // The floor check uses world height. Express world up in the frame of the tilted car.
  const height = body.position.y;
  body.position.set(a[1] * height, a[5] * height, a[9] * height);
  for (const w of wheels) {
    const x = a[0] * w.x + a[8] * w.z + a[12];
    const y = a[1] * w.x + a[9] * w.z + a[13];
    const z = a[2] * w.x + a[10] * w.z + a[14];
    let travel = w.steer.position.y - radius + w.deflection;
    for (let n = 0; n < 2; n++) {
      const px = x + a[4] * travel, py = -z - a[6] * travel;
      const p = circuit.project(px, py, car.idx, 3);
      w.projection = p;
      w.height = surfaceHeight(circuit, p, px, py);
      const correction = (w.height - y) / a[5] - travel;
      travel += correction;
      if (Math.abs(correction) < .000005) break;
    }
    w.steer.position.y = radius - w.deflection + travel;
  }
}

// Exact solution for one damped mode with linear road and load inputs.
// The damper transmits less of a sharp impact above the relief speed.
function mode(stiffness, damping, relief) {
  const frequency = Math.sqrt(stiffness);
  const decay = frequency * damping;
  const oscillation = frequency * Math.sqrt(1 - damping * damping);
  let x, velocity, lastRoad, lastLoad;
  return (road, load, dt) => {
    if (dt === 0) return x;
    if (dt < 0) {
      x = road + load;
      velocity = 0;
    } else {
      const rate = (road - lastRoad) / dt;
      const speed = rate + (load - lastLoad) / dt;
      const lag = 2 * damping / frequency * (speed - rate / Math.hypot(1, rate / relief));
      const offset = x - lastRoad - lastLoad + lag;
      const relative = velocity - speed;
      const factor = Math.exp(-decay * dt);
      const c = factor * Math.cos(oscillation * dt);
      const s = factor * Math.sin(oscillation * dt) / oscillation;
      x = road + load - lag + c * offset + s * (relative + decay * offset);
      velocity = speed + c * relative - s * (stiffness * offset + decay * relative);
    }
    lastRoad = road;
    lastLoad = load;
    return x;
  };
}

// The wing reaches the curb before the front tires. Check the low edges of the
// car and a short distance ahead. Release the extra height as the suspension rises.
function floorStop(v, road) {
  const lead = v.a + v.rw + .684, trailing = lead - (v.id === 'sn3' ? .474 : .543);
  const width = v.id === 'sn3' ? .294 : v.id === 'sn4' ? .422 : .466;
  const rear = -v.b - v.rw - (v.id === 'sn3' ? .052 : .126);
  const edges = [];
  for (const side of [-1, 1]) {
    const add = (x, y, z, steps = 0) => edges.push({ x, y, z: side * z, steps });
    add(lead, .04, .702, 4);
    for (let i = 1; i <= 4; i++) add(lead + (trailing - lead) * i / 4, .04, .702);
    add(.426, .051, width, 2);
    for (const x of [.12, -.17, -.44]) add(x, .051, width);
    add(-.417, .046, .377, 2);
    add(-.57, .046, .377);
    add(-.73, .049, .377);
    add(-.893, .039, .362, 3);
    add((rear - .893) / 2, .039, .362);
    add(rear, .039, .362);
    add(rear, .039, .083);
  }
  let last = 0, lastHeight = 0;
  return (pose, car, circuit, dt) => {
    if (dt === 0) return last;
    if (dt < 0) last = 0;
    // An uphill grade can cancel brake dive in world space. Check the tilt relative to the road too.
    if (!pose.nearEdge && last < .0001 && Math.abs(pose.pitch) < .01 && Math.abs(pose.roll) < .015 &&
        Math.abs(pose.pitch - road.pitch) < .01 && Math.abs(pose.roll - road.roll) < .015) {
      last = 0;
      return 0;
    }
    const { height, pitch, roll, yaw, base } = pose;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const dx = car.vx * c - car.vy * s, dy = car.vx * s + car.vy * c;
    let lift = 0;
    for (const { x, y, z, steps } of edges) {
      if (!pose.nearEdge && y > .04) continue;
      const along = x * cp - (y * cr - z * sr) * sp, across = y * sr + z * cr;
      const px = pose.x + along * c + across * s, py = pose.y + along * s - across * c;
      const minimum = base + height + x * sp + (y * cr - z * sr) * cp - .0035;
      const p = circuit.project(px, py, car.idx, 5);
      lift = Math.max(lift, surfaceHeight(circuit, p, px, py) - minimum);
      if (!steps || !pose.nearEdge) continue;
      const ground = asphaltHeight(circuit, p, px, py);
      for (let k = 1; k <= steps; k++) {
        const u = px + k / 60 * (dx - car.r * (py - pose.y));
        const w = py + k / 60 * (dy + car.r * (px - pose.x));
        const q = circuit.project(u, w, car.idx, 6);
        const rise = surfaceHeight(circuit, q, u, w) - asphaltHeight(circuit, q, u, w);
        lift = Math.max(lift, (ground + rise - minimum) * (1 - k / (steps + 1)));
      }
    }
    if (dt > 0) lift = Math.max(lift, last * Math.exp(-10 * dt) - Math.max(0, height - lastHeight));
    lastHeight = height;
    last = lift;
    return lift;
  };
}

export function createRide(VP) {
  const { m, L, a, b, tw, h, kwF, kwR, kF, kR, rcF, rcR, rw } = VP;
  // Estimate inertias from the footprint and the distance to the roll axis.
  const radius = Math.sqrt(L * L / 12 + h * h);
  const arm = h - (b * rcF + a * rcR) / L;
  const rollInertia = m * (tw * tw / 12 + arm * arm);
  // Damping ratios and the damper relief speed are visual estimates.
  const relief = .145;
  const bank = mode((kF + kR) * 180 / Math.PI / rollInertia, .71, 2 * relief / tw);
  // Diagonalize the coupled heave and pitch stiffness. Each axle has two springs.
  const scale = 2000 / m;
  const bounce = scale * (kwF + kwR);
  const pitch = scale * (a * a * kwF + b * b * kwR) / (radius * radius);
  const cross = scale * (a * kwF - b * kwR) / radius;
  const gap = Math.hypot(pitch - bounce, 2 * cross);
  const angle = .5 * Math.atan2(2 * cross, pitch - bounce);
  const c = Math.cos(angle), s = Math.sin(angle);
  const low = mode((bounce + pitch - gap) / 2, .68, relief);
  const high = mode((bounce + pitch + gap) / 2, .73, relief);
  const ground = {}, reference = {}, pose = {};
  const stop = floorStop(VP, reference);
  const contacts = new Float64Array(4), asphalt = new Float64Array(4);
  const previous = {};
  function plane(out, heights) {
    const front = (heights[0] + heights[1]) / 2;
    const rear = (heights[2] + heights[3]) / 2;
    out.y = (front * b + rear * a) / L;
    out.pitch = Math.atan((front - rear) / L);
    out.roll = Math.atan((heights[0] + heights[2] - heights[1] - heights[3]) / (2 * tw));
  }
  function reset() {
    previous.time = undefined;
  }
  function update(model, car, circuit, time) {
    const { body, wheels } = model;
    const elapsed = time - previous.time;
    const dt = elapsed >= 0 && elapsed <= .075 ? elapsed : -1;
    const heave = body.position.y, tilt = body.rotation.z * radius, lean = body.rotation.x;
    pose.nearEdge = Math.abs(car.d) > circuit.halfWidth - 1.95;
    // A low frame rate can skip the raised section of a curb.
    const steps = pose.nearEdge && dt > 0 ? Math.max(1, Math.ceil(120 * dt - 1e-8)) : 1;
    let lift;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, step = dt / steps;
      let load = heave, moment = tilt, roll = lean;
      if (i === steps) {
        pose.x = car.x;
        pose.y = car.y;
        pose.yaw = car.psi;
        for (let j = 0; j < 4; j++) {
          const w = wheels[j];
          contacts[j] = w.height;
          asphalt[j] = w.asphalt;
          w.lastX = w.worldX;
          w.lastY = w.worldY;
        }
      } else {
        const yaw = car.psi - previous.yaw;
        pose.x = previous.x + (car.x - previous.x) * t;
        pose.y = previous.y + (car.y - previous.y) * t;
        pose.yaw = previous.yaw + t * Math.atan2(Math.sin(yaw), Math.cos(yaw));
        for (let j = 0; j < 4; j++) {
          const w = wheels[j];
          const x = w.lastX + (w.worldX - w.lastX) * t;
          const y = w.lastY + (w.worldY - w.lastY) * t;
          const p = circuit.project(x, y, car.idx, 5);
          contacts[j] = surfaceHeight(circuit, p, x, y);
          asphalt[j] = asphaltHeight(circuit, p, x, y);
        }
        load = previous.heave + (heave - previous.heave) * t;
        moment = previous.tilt + (tilt - previous.tilt) * t;
        roll = previous.lean + (lean - previous.lean) * t;
      }
      // The simulation already includes gravity and the normal force over a crest.
      plane(ground, contacts);
      plane(reference, asphalt);
      const rise = ground.y - reference.y;
      const slope = (ground.pitch - reference.pitch) * radius;
      const x = low(c * rise - s * slope, c * load - s * moment, step);
      const z = high(s * rise + c * slope, s * load + c * moment, step);
      pose.base = reference.y;
      pose.height = c * x + s * z;
      pose.pitch = reference.pitch + (c * z - s * x) / radius;
      pose.roll = reference.roll + bank(ground.roll - reference.roll, roll, step);
      lift = stop(pose, car, circuit, step);
    }
    previous.x = car.x;
    previous.y = car.y;
    previous.yaw = car.psi;
    previous.time = time;
    previous.heave = heave;
    previous.tilt = tilt;
    previous.lean = lean;
    body.position.y = pose.base - ground.y + pose.height + lift;
    body.rotation.set(pose.roll - ground.roll, 0, pose.pitch - ground.pitch);
    seatVehicle(model, circuit, car, rw);
  }
  return { update, reset, get roadHeight() { return reference.y - .02; } };
}

import * as THREE from 'three';
import { surfaceHeight } from './road.js';

const gravity = 9.81;
const friction = .61 * gravity;
const turnAcceleration = 18;

function arc(time, speed, acceleration) {
  return Math.max(0, time * (speed - .5 * acceleration * time));
}

// Test the full step in car coordinates. At speed the wing can pass a cone in one frame.
function entryTime(x, y, dx, dy, rear, lead, half) {
  const a = (rear - x) / (dx || 1e-10), b = (lead - x) / (dx || 1e-10);
  const c = (-half - y) / (dy || 1e-10), d = (half - y) / (dy || 1e-10);
  const entry = Math.max(0, Math.min(a, b), Math.min(c, d));
  return entry <= Math.min(1, Math.max(a, b), Math.max(c, d)) ? entry : Infinity;
}

function contact(x, y, dx, dy, vehicle) {
  const { a, b, rw, tw } = vehicle;
  // The wing clears the foot and contacts the barrel. A tire can catch the wider foot.
  const front = a + rw + .684;
  const half = .5 * tw + .28;
  return Math.min(
    entryTime(x, y, dx, dy, front - .65, front + .114, .816),
    entryTime(x, y, dx, dy, a - .30, a + .30, half),
    entryTime(x, y, dx, dy, -b - .30, -b + .30, half),
    entryTime(x, y, dx, dy, -b, a, .54));
}

// The cone receives motion from the car. It cannot change the lap or the vehicle.
export function createConeMotion(circuit, vehicle) {
  const cones = circuit.scene.getObjectByName('Course cones');
  if (!cones) return null;
  const home = cones.instanceMatrix.array.slice();
  const struck = new Uint8Array(cones.count), hits = [];
  const matrix = new THREE.Matrix4(), roll = new THREE.Matrix4(), axis = new THREE.Vector3();
  const vertex = new THREE.Vector3(), positions = cones.geometry.attributes.position;
  const rim = [];
  for (let i = 0; i < positions.count; i++) {
    const h = positions.getY(i);
    if (h < .03 || h > .673) rim.push(i);
  }
  let lastX, lastY, lastCos, lastSin, lastTime, shown, playback;

  function strike(i, time, speed, angle, across) {
    const k = i * 16, x = home[k + 12], y = -home[k + 14];
    const ux = Math.cos(angle), uy = Math.sin(angle);
    const { idx } = circuit.project(x, y, -1, 0);
    const slide = Math.min(5.9, speed * .38);
    let travel = slide * slide / (2 * friction);
    // Stop the foot before the tipped cone crosses a rail.
    for (let d = .2; d < travel + .2; d += .2) {
      const p = circuit.project(x + ux * d, y + uy * d, idx, 5);
      if (Math.abs(p.d) + .78 > circuit.wallAt(p.idx, Math.sign(p.d))) {
        travel = d - .2;
        break;
      }
    }
    hits.push({ i, time, x, y, idx, ux, uy, slide, travel, yaw: Math.atan2(home[k + 8], home[k]),
      across, rise: Math.min(1.55, .065 * speed), turn: Math.min(11, .45 * speed) });
    struck[i] = 1;
  }

  function sample(x, y, psi, time) {
    const c = Math.cos(psi), s = Math.sin(psi), dt = time - lastTime;
    const dx = x - lastX, dy = y - lastY, distance = Math.hypot(dx, dy);
    if (dt > 0 && dt < .26 && distance > .0001 && distance < 70 * dt) {
      for (let i = 0; i < cones.count; i++) {
        const k = i * 16, a = home[k + 12] - x, b = -home[k + 14] - y;
        if (struck[i] || Math.abs(a) > distance + 2.2 || Math.abs(b) > distance + 2.2) continue;
        const front = (a + dx) * lastCos + (b + dy) * lastSin;
        const left = (b + dy) * lastCos - (a + dx) * lastSin;
        const along = a * c + b * s - front, across = b * c - a * s - left;
        const u = contact(front, left, along, across, vehicle);
        if (u === Infinity) continue;
        const side = left + u * across;
        const push = side * distance * 1.65;
        strike(i, lastTime + dt * u, distance / dt, Math.atan2(dy + push * c, dx - push * s), side);
      }
    }
    lastX = x; lastY = y; lastCos = c; lastSin = s; lastTime = time;
  }

  function pose(hit, age) {
    const { i, idx, ux, uy, slide, travel, turn, rise } = hit;
    const distance = Math.min(travel, arc(Math.min(age, slide / friction), slide, friction));
    const x = hit.x + ux * distance, y = hit.y + uy * distance;
    const yaw = hit.yaw + hit.across * 1.1 * distance;
    const ground = circuit.project(x, y, idx, 5);
    // When the cone lies on its side, the rounded foot and the lip both support it.
    const relative = Math.atan2(uy, ux) - yaw;
    const radius = .139 * (Math.abs(Math.cos(relative)) + Math.abs(Math.sin(relative))) + .036;
    const rest = Math.PI / 2 + Math.atan2(radius - .02, .652);
    const impact = Math.sqrt(turn * turn + 2 * turnAcceleration * rest);
    const fall = (impact - turn) / turnAcceleration;
    const rebound = arc(age - fall, .19 * impact, turnAcceleration);
    let angle = age < fall ? age * (turn + .5 * turnAcceleration * age) : rest - rebound;
    const hop = arc(age, rise, gravity) + arc(age - 2 * rise / gravity, .24 * rise, gravity);
    // The two ends can be on different sides of a raised curb.
    for (let pass = 0; pass < 2; pass++) {
      roll.makeRotationAxis(axis.set(-uy, 0, -ux), angle);
      matrix.makeRotationY(yaw).premultiply(roll).setPosition(x, 0, -y);
      let foot = -Infinity, lip = -Infinity;
      for (const j of rim) {
        vertex.fromBufferAttribute(positions, j).applyMatrix4(matrix);
        const height = surfaceHeight(circuit, ground, vertex.x, -vertex.z) - vertex.y;
        if (positions.getY(j) < .03) foot = Math.max(foot, height);
        else lip = Math.max(lip, height);
      }
      matrix.elements[13] = Math.max(foot, lip) + hop;
      const tilt = (foot - lip) / .68 - rebound;
      if (age < fall || Math.abs(tilt) < .005) break;
      angle += tilt;
    }
    cones.setMatrixAt(i, matrix);
  }

  function update(car, time) {
    if (shown === time) return;
    if (!playback) sample(car.x, car.y, car.psi, time);
    let dirty = false, contactSide;
    for (const hit of hits) {
      const age = time - hit.time, previous = shown - hit.time;
      if (age < 0 && previous < 0 || age >= 1.1 && previous >= 1.1) continue;
      if (age >= 0 && previous < 0 && time - shown <= .1) contactSide = hit.across;
      if (age <= 0) cones.setMatrixAt(hit.i, matrix.fromArray(home, hit.i * 16));
      else pose(hit, age);
      dirty = true;
    }
    if (dirty) cones.instanceMatrix.needsUpdate = true;
    shown = time;
    return contactSide;
  }

  // Record each first contact once. A seek can then evaluate the pose at any time.
  function reset(trace, duration) {
    if (hits.length) {
      cones.instanceMatrix.array.set(home);
      cones.instanceMatrix.needsUpdate = true;
    }
    hits.length = 0;
    struck.fill(0);
    lastTime = shown = -Infinity;
    playback = !!trace;
    if (!trace) return;
    const { d, dt } = trace;
    for (let i = 0; i < d.length; i += 3) {
      sample(d[i], d[i + 1], d[i + 2], i + 3 === d.length ? duration : dt * (i / 3));
    }
  }
  reset();
  return { update, reset };
}

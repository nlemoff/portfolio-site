import * as THREE from 'three';
import { railSamples } from './circuit.js';

const { clamp, lerp, degToRad } = THREE.MathUtils;
export const raceCameras = ['Near', 'Far', 'Onboard', 'Driver'];
export const replayCameras = ['Orbit', 'Trackside', 'Wheel', ...raceCameras];

export function cameraView(G) {
  if (G.photo) return 'Photo';
  return G.mode === 'replay' ? G.shot?.view ?? replayCameras[G.replayCam ?? 0] : raceCameras[G.camMode];
}

// The lens focuses on a plane perpendicular to the optical axis, even at the edge of the frame.
export function focusOnCar(camera, car, x, y) {
  const ray = new THREE.Raycaster();
  ray.setFromCamera({ x, y }, camera);
  const parts = [];
  car.g.traverseVisible(part => {
    if (part.isMesh && part.material.visible && part.material.opacity > .05) parts.push(part);
  });
  const [hit] = ray.intersectObjects(parts, false);
  return hit ? -hit.point.applyMatrix4(camera.matrixWorldInverse).z : null;
}

// A hairpin can put distant parts of the lap beside the car. Index the visible
// rails by position. Include the reach of the far camera and its clearance.
function indexRails(track, wallAt) {
  const cells = new Map(), reach = 7;
  const cell = x => Math.floor(x / 12);
  const key = (x, y) => x * 8192 + y;
  for (const side of [-1, 1]) {
    const points = railSamples(track, side, wallAt).map(i => {
      const offset = side * wallAt(i, side);
      return { x: track.X[i] + offset * track.NX[i], y: track.Y[i] + offset * track.NY[i] };
    });
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      const segment = { a, b };
      for (let x = cell(Math.min(a.x, b.x) - reach); x <= cell(Math.max(a.x, b.x) + reach); x++) {
        for (let y = cell(Math.min(a.y, b.y) - reach); y <= cell(Math.max(a.y, b.y) + reach); y++) {
          const id = key(x, y);
          if (!cells.has(id)) cells.set(id, []);
          cells.get(id).push(segment);
        }
      }
    }
  }
  return car => cells.get(key(cell(car.x), cell(car.y))) ?? [];
}

// Project the rail onto the ray from the car to the camera. Keep half a meter
// clear of the rail face and its round end caps. The next segment covers end B.
function wallClearance(segments, car, dx, dy) {
  const radius = .5;
  let distance = Infinity;
  for (const { a, b } of segments) {
    const x = a.x - car.x, y = a.y - car.y;
    const along = x * dx + y * dy, across = x * dy - y * dx;
    if (along >= 0 && Math.abs(across) < radius) {
      distance = Math.min(distance, along - Math.sqrt(radius * radius - across * across));
    }
    const u = (b.x - a.x) * dx + (b.y - a.y) * dy;
    const v = (b.x - a.x) * dy - (b.y - a.y) * dx;
    if (Math.abs(v) < 1e-6) continue;
    const intersection = along - across * u / v;
    if (intersection < 0) continue;
    const lengthSq = u * u + v * v;
    const entry = Math.max(0, intersection - radius * Math.sqrt(lengthSq) / Math.abs(v));
    const foot = (entry - along) * u - across * v;
    if (foot >= 0 && foot <= lengthSq) distance = Math.min(distance, entry);
  }
  return Math.max(0, distance);
}

export function createRaceCamera(camera, track, wallAt, project, trackH) {
  const target = new THREE.Vector3();
  const nearbyRails = indexRails(track, wallAt);
  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  let mode, speed = 0, surge = 0, sway = 0, turn = 0;
  let extension = 0, grade = 0;
  let stationEnd = 0;

  function photograph(car, model, lens) {
    const azimuth = car.psi + lens.angle;
    const dx = Math.cos(azimuth), dy = Math.sin(azimuth);
    const range = Math.min(lens.radius * Math.cos(lens.elevation), wallClearance(nearbyRails(car), car, dx, dy));
    const x = car.x + dx * range, y = car.y + dy * range;
    target.copy(model.g.position);
    target.y += .6;
    const rise = Math.sqrt(Math.max(0, lens.radius * lens.radius - range * range));
    const height = lens.elevation < 0 && range > lens.radius * .99 ? -rise : rise;
    const road = project(x, y, car.idx, 10);
    camera.position.set(x, Math.max(trackH(road.s) + .18, target.y + height), -y);
    camera.lookAt(target);
    // Move the aim in the image plane without moving the camera through a barrier.
    if (lens.panX || lens.panY) {
      const depth = camera.position.distanceTo(target);
      camera.rotateY(-Math.atan2(lens.panX, depth));
      camera.rotateX(Math.atan2(lens.panY, Math.hypot(lens.panX, depth)));
    }
    // Use a 36 mm sensor. Keep enough height for the wings on ultrawide screens.
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(18 / (lens.mm * Math.min(1.9, camera.aspect))));
    camera.near = .08;
    camera.updateProjectionMatrix();
  }

  function chase(G, car, ground, reset, dt, bump) {
    const far = mode === 'Far';
    const slip = Math.atan2(car.vy, Math.max(5, Math.abs(car.vx)));
    const heading = car.psi + clamp(slip * .53, -.21, .21);
    // Smooth the angle around the car. A filter on the world position adds a speed-dependent gap.
    const error = heading - G.camYaw;
    const yawLag = Math.atan2(Math.sin(error), Math.cos(error)) * Math.exp(-dt * 11);
    G.camYaw = heading - (reset ? 0 : clamp(yawLag, -.46, .46));
    const dx = -Math.cos(G.camYaw), dy = -Math.sin(G.camYaw);
    const distance = (far ? 5.85 : 3.84) + .22 * speed + .12 * surge;
    const height = (far ? 2.72 : 1.69) - .065 * surge;
    const clearance = wallClearance(nearbyRails(car), car, dx, dy);
    // Fold the camera up over the car at a barrier. Ease it back down once there is room.
    extension = Math.min(clearance, reset ? distance : lerp(extension, distance, 1 - Math.exp(-dt * 7)));
    const lift = Math.sqrt(height * height + distance * distance - extension * extension);
    const x = car.x + dx * extension, y = car.y + dy * extension;
    const road = project(x, y, car.idx, 8);
    const rise = clamp(trackH(road.s) - ground, -.16 * extension, .16 * extension);
    grade = reset ? rise : lerp(grade, rise, 1 - Math.exp(-dt * 15));
    camera.position.set(x, ground + lift + grade + bump * .045, -y);

    // Hold the car below center. Leave space for the next turn, including on steep grades.
    const fraction = (far ? .26 : .28) * clamp(camera.aspect / .82, .58, 1);
    const offset = Math.atan(fraction * Math.tan(degToRad(camera.fov) * .5));
    const pitch = offset - Math.atan2(camera.position.y - ground - .47, extension);
    camera.rotation.set(pitch, G.camYaw - Math.PI / 2 + turn * .128, -.009 * sway, 'YXZ');
  }

  // Show both sides of the recorded car. Lift the camera over a rail in a tight turn.
  function orbit(G, car, model, dt) {
    const time = reducedMotion?.matches ? 0 : G.t;
    const angle = car.psi + .64 + time * .24 + .16 * Math.sin(time * .57);
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const distance = 4.85 + .34 * Math.sin(time * .66);
    const limit = wallClearance(nearbyRails(car), car, dx, dy);
    extension = Math.min(limit, G.camInit ? lerp(extension, distance, 1 - Math.exp(-dt * 6)) : distance);
    const x = car.x + dx * extension, y = car.y + dy * extension;
    const road = project(x, y, car.idx, 8);
    const height = 1.33 - .68 * Math.cos(time * .54);
    const lift = Math.sqrt(height * height + distance * distance - extension * extension);
    camera.position.set(x, trackH(road.s) + lift, -y);
    target.copy(model.g.position);
    target.y += .59;
    camera.lookAt(target);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.max(1.28, 2.58 / camera.aspect) / distance));
    camera.near = .1;
    camera.updateProjectionMatrix();
    G.camInit = true;
  }

  // Follow the road from above. The camera follows the centerline through a slide or a spin.
  function aerial(G, car, model) {
    const { X, Y, H, NX, NY, ds, N } = track;
    const time = reducedMotion?.matches ? 0 : G.t;
    const phase = time * .34;
    const sample = (car.s - 12 - 2.5 * Math.sin(phase)) / ds;
    const t = sample - Math.floor(sample), a = (Math.floor(sample) % N + N) % N, b = (a + 1) % N;
    const side = 3.05 * Math.cos(phase);
    const x = lerp(X[a], X[b], t) + side * lerp(NX[a], NX[b], t);
    const y = lerp(Y[a], Y[b], t) + side * lerp(NY[a], NY[b], t);
    const height = 13.9 + 2.7 * Math.cos(.71 * phase);
    camera.position.set(x, Math.max(model.g.position.y, lerp(H[a], H[b], t)) + height, -y);
    target.copy(model.g.position);
    target.y += .47;
    const range = camera.position.distanceTo(target);
    camera.lookAt(target);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((7 + .08 * range) / (range * Math.min(1.78, camera.aspect))));
    // Leave space ahead of the car.
    camera.rotateX(Math.atan(.22 * Math.tan(degToRad(camera.fov) / 2)));
    camera.near = .15;
    camera.updateProjectionMatrix();
    G.camInit = true;
  }

  // Pan from a fixed station beside the road. Shorten the shot at a tight bend.
  function trackside(G, car, model) {
    const station = G.shot?.station;
    const cut = !G.camInit || (!station && G.t >= stationEnd);
    if (cut && station) {
      const { NX, NY, X, Y, H } = track;
      const { idx, d } = project(station.x, station.y, -1, 0);
      const side = Math.abs(station.turn) > .07 ? -Math.sign(station.turn) : d > 0 ? -1 : 1;
      const offset = side * Math.min(8.5, wallAt(idx, side) - 1.4);
      const height = 1.23 + 3.4 * Math.min(1, Math.abs(station.turn));
      camera.position.set(X[idx] + offset * NX[idx], H[idx] + height, -Y[idx] - offset * NY[idx]);
      G.camInit = true;
    } else if (cut) {
      const speed = Math.max(Math.abs(car.vx), 5);
      const { TX, TY, NX, NY, X, Y, H, N, ds } = track;
      let count = 1, k = (car.idx + 1) % N;
      while (count * ds < Math.min(44, speed * 1.24)) {
        if (TX[k] * TX[car.idx] + TY[k] * TY[car.idx] < .68) break;
        count++;
        k = (car.idx + count) % N;
      }
      const bend = TY[k] * TX[car.idx] - TX[k] * TY[car.idx];
      const side = Math.abs(bend) > .14 ? -Math.sign(bend) : car.d > 0 ? -1 : 1;
      const offset = side * Math.min(7.5, wallAt(k, side) - 1.3);
      camera.position.set(X[k] + offset * NX[k], H[k] + 1.32 + 2.4 * Math.abs(bend), -Y[k] - offset * NY[k]);
      stationEnd = G.t + count * ds / speed + 1.01;
      G.camInit = true;
    }
    target.copy(model.g.position);
    target.y += .57;
    const distance = camera.position.distanceTo(target);
    const radius = (1.93 + .088 * distance) / Math.min(1.78, camera.aspect);
    camera.lookAt(target);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(radius / distance));
    camera.near = .1;
    camera.updateProjectionMatrix();
    return cut;
  }

  function onboard(body, bump, head) {
    body.updateWorldMatrix(true, false);
    if (mode === 'Wheel') {
      camera.position.set(.065, .585, -.485);
      target.set(1.88, .24, -.56);
    } else if (mode === 'Onboard') {
      camera.position.set(-.32, 1.27, 0);
      target.set(6, .45 + bump * .033, 0);
    } else {
      // Let the eyes lead the steering without losing sight of the wheel.
      const gaze = head && !reducedMotion?.matches ? head.yaw : 0;
      const lean = reducedMotion?.matches ? 0 : .013 * sway - .035 * gaze;
      camera.position.set(-.09 - .016 * surge, .87 + .011 * bump, lean);
      target.set(4, .30 + .03 * surge, reducedMotion?.matches ? 0 : -.18 * turn - .77 * gaze);
    }
    camera.position.applyMatrix4(body.matrixWorld);
    camera.lookAt(target.applyMatrix4(body.matrixWorld));
    const roll = body.parent.rotation.x + body.rotation.x;
    camera.rotateZ(-roll * (mode === 'Driver' ? .32 : 1));
  }

  return function updateRaceCamera(G, car, car3, dt, head) {
    const view = cameraView(G);
    const reset = !G.camInit || view !== mode;
    mode = view;
    if (mode === 'Photo') return photograph(car, car3, G.photo);
    if (mode === 'Orbit') return orbit(G, car, car3, dt);
    if (mode === 'Aerial') return aerial(G, car, car3);
    if (mode === 'Trackside') return trackside(G, car, car3);
    if (!G.camInit) G.shake = 0;
    G.camInit = true;
    const response = reset ? 1 : 1 - Math.exp(-dt * 9);
    speed = lerp(speed, Math.min(Math.hypot(car.vx, car.vy) / 40, 1), response);
    surge = lerp(surge, clamp(car.ax / 12, -1, 1), response);
    sway = lerp(sway, clamp(car.ay / 16, -1, 1), response);
    const yawRate = clamp(car.r, -1.15, 1.15) * clamp(car.vx / 6, 0, 1);
    const chaseView = mode === 'Near' || mode === 'Far';
    let panResponse = response;
    if (chaseView && G.mode === 'racing' && !reset && !reducedMotion?.matches && turn * yawRate < 0) {
      // Clear the old look angle faster in a change of direction. Split the frame at center
      // so the new turn has the usual camera speed at every refresh rate.
      const toCenter = Math.log1p(Math.abs(turn / yawRate)) / 15;
      panResponse = 1 - Math.exp(-9 * dt - 6 * Math.min(dt, toCenter));
    }
    turn = lerp(turn, yawRate, panResponse);
    const vibration = .57 * Math.sin(G.t * 37) + .43 * Math.sin(G.t * 53);
    const bump = reducedMotion?.matches ? 0 : vibration * (.055 * speed + G.shake);
    G.shake *= Math.exp(-dt * 6);

    const vertical = mode === 'Driver' ? 73 + 4 * speed : mode === 'Wheel' || mode === 'Onboard' ? 68 + 6 * speed : 55 + 7 * speed;
    // In portrait, widen the vertical view so the wheels and next turn stay in the frame.
    const fov = camera.aspect >= .82 ? vertical :
      THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(degToRad(vertical) / 2) * Math.min(1.75, .82 / camera.aspect)));
    const near = mode === 'Driver' || mode === 'Wheel' ? .03 : .1;
    if (camera.fov !== fov || camera.near !== near) {
      camera.fov = fov;
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    if (chaseView) chase(G, car, car3.ride?.roadHeight ?? trackH(car.s), reset, dt, bump);
    else onboard(car3.body, bump, head);
    G.camPos.copy(camera.position);
  };
}

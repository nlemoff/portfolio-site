const limit = (value, maximum) => Math.max(-maximum, Math.min(value, maximum));

// Compare the road ahead with its current direction. A change of line must not pull the view sideways.
function bend(track, s, speed) {
  const { N, ds, TX, TY } = track;
  const here = (s / ds + N) % N;
  const ahead = (here + Math.min(22, speed * .52) / ds) % N;
  const i = Math.floor(here), j = Math.floor(ahead);
  const from = axis => axis[i] + (axis[(i + 1) % N] - axis[i]) * (here - i);
  const to = axis => axis[j] + (axis[(j + 1) % N] - axis[j]) * (ahead - j);
  const x = from(TX), y = from(TY), u = to(TX), v = to(TY);
  return Math.atan2(x * v - y * u, x * u + y * v);
}

export function createDriverMotion() {
  const head = { yaw: 0, pitch: 0, roll: 0, sway: 0 };
  let previous;
  function reset() {
    previous = undefined;
  }
  function update(track, car, seconds) {
    if (seconds === previous) return head;
    const dt = previous === undefined ? 0 : seconds - previous;
    previous = seconds;
    // A replay seek has no continuous motion from the preceding frame.
    const response = dt > 0 && dt < .15 ? 1 - Math.exp(-11 * dt) : 1;
    const speed = Math.max(0, car.vx);
    const travel = Math.min(1, speed / 9);
    const steering = limit(car.delta * .73, .23);
    const rotation = limit(car.r, 1.5);
    const slip = Math.atan2(car.vy, Math.max(5, speed));
    const preview = limit(bend(track, car.s, speed), .68);
    // A driver looks toward the apex before turn-in. Follow the car during a slide.
    const grip = Math.max(0, 1 - Math.abs(slip) / .28);
    const look = .28 * preview * grip + .095 * rotation + .23 * limit(slip, .25);
    const yaw = steering + travel * (limit(look, .285) - steering);
    const lateral = limit(car.ay / 16, 1);
    head.yaw += (yaw - head.yaw) * response;
    head.roll += (-.031 * lateral - .075 * yaw - head.roll) * response;
    head.pitch += (.033 * limit(car.ax / 13, 1) - head.pitch) * response;
    head.sway += (.011 * lateral - head.sway) * response;
    return head;
  }
  return { update, reset };
}

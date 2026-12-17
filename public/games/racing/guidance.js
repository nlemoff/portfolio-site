// All speeds are in m/s. The guide only reads the car state. It never sets a pedal or steering angle.
const reactionTime = .42;
const brakeMargin = .7;
const turnShare = .80;
const driveShare = .55;

function curvature({ X, Y, N, len, kap }, i) {
  // The average over six segments can hide the tightest part of a hairpin.
  const a = (i + N - 1) % N, b = (i + 1) % N;
  const dx = X[i] - X[a], dy = Y[i] - Y[a], ex = X[b] - X[i], ey = Y[b] - Y[i];
  const chord = Math.hypot(dx + ex, dy + ey);
  const local = 2 * Math.abs(dx * ey - dy * ex) / Math.max(1e-9, len[a] * len[i] * chord);
  return Math.max(Math.abs(kap[i]), local);
}

// Calculate the speed that allows the driver to coast for the specified time
// before brake pressure takes effect. Include drag and grade along the path.
function coastLimit(i, seconds, speed, distance, coast) {
  let limit = speed[i], remaining = limit * seconds, loss = 0;
  for (let count = 0; count < speed.length && remaining > 0; count++) {
    const j = (i + 1) % speed.length, ds = Math.min(distance[i], remaining);
    if (ds <= 0) {
      i = j;
      continue;
    }
    loss += 2 * coast(speed[i], i) * ds;
    const square = speed[i] ** 2 + (speed[j] ** 2 - speed[i] ** 2) * ds / distance[i];
    limit = Math.min(limit, Math.sqrt(Math.max(1, square + loss)));
    remaining -= ds;
    i = j;
  }
  return limit;
}

// The simulated lap estimates the limit of the car. The guide leaves room for
// changes in wheel load, a steering correction, and the time to move a foot.
export function buildGuidance(line, { track, vehicle, slipFloor, top, lateral, braking, coast, distanceAt, acceleration, cornerDragFactor }) {
  const { N, len } = line;
  const bend = new Float64Array(N), distance = new Float64Array(N), arc = new Float64Array(N + 1);
  const turn = new Float64Array(N), drive = new Float64Array(N), speed = new Float64Array(N);
  const brake = new Float64Array(N), release = new Float64Array(N), power = new Float64Array(N);
  const lateralUse = (v, i) => v * v * bend[i] / lateral(v, i);
  function cornerSpeed(i, share) {
    if (lateralUse(top, i) <= share) return top;
    let low = 0, high = top;
    for (let step = 0; step < 17; step++) {
      const mid = (low + high) / 2;
      if (lateralUse(mid, i) <= share) low = mid;
      else high = mid;
    }
    return low;
  }

  let slowest = 0;
  for (let i = 0; i < N; i++) {
    arc[i + 1] = arc[i] + len[i];
    distance[i] = distanceAt(i);
    bend[i] = curvature(line, i);
    turn[i] = cornerSpeed(i, turnShare);
    drive[i] = cornerSpeed(i, driveShare);
    if (turn[i] < turn[slowest]) slowest = i;
  }
  // Work back from the tightest corner across the start line. Finish the
  // main brake application before lateral transfer unloads the inside tires.
  speed[slowest] = turn[slowest];
  for (let n = 0; n < N; n++) {
    const j = (slowest + N - n) % N, i = (j + N - 1) % N;
    const v = speed[j], share = Math.min(1, Math.max(0, (.42 - lateralUse(v, i)) / .26));
    const decel = share * braking(v, i) + coast(v, i);
    speed[i] = Math.min(turn[i], Math.sqrt(Math.max(1, v * v + 2 * distance[i] * decel)));
  }
  for (let i = 0; i < N; i++) {
    // Lateral slip also slows the car during the driver's reaction time.
    // Estimate that loss before a new brake request. Keep the same apex speed.
    const v = speed[i];
    const cornerDrag = v * v * bend[i] * lateralUse(v, i) * cornerDragFactor;
    brake[i] = coastLimit(i, reactionTime, speed, distance, coast) + brakeMargin + reactionTime * cornerDrag;
    release[i] = coastLimit(i, reactionTime + .95, speed, distance, coast);
    power[i] = Math.min(drive[i], coastLimit(i, reactionTime + .35, speed, distance, coast));
    // Do not call for power in a short gap between two turns.
    let j = i, ahead = distance[i];
    while (ahead < turn[i] * reactionTime && (j + 1) % N !== i) {
      j = (j + 1) % N;
      if (ahead > drive[j] * reactionTime) break;
      power[i] = Math.min(power[i], drive[j]);
      ahead += distance[j];
    }
  }
  return {
    brake, release, power, turn, approach: speed, arc, top, lateral, acceleration,
    track, rearOffset: vehicle.b, halfTrack: vehicle.tw / 2, slipFloor,
    blockedAhead: car => track.edges.blockedAhead(car, vehicle),
  };
}

function positionOnLine({ X, Y, N, len }, car) {
  // The line has a different length from the centerline, particularly at an apex.
  let nearest = Infinity, index = 0, fraction = 0;
  for (let offset = -6; offset <= 6; offset++) {
    const i = ((car.idx + offset) % N + N) % N, j = (i + 1) % N;
    const dx = X[j] - X[i], dy = Y[j] - Y[i], x = car.x - X[i], y = car.y - Y[i];
    const t = Math.min(1, Math.max(0, (x * dx + y * dy) / Math.max(1e-9, len[i] ** 2)));
    const squared = (x - dx * t) ** 2 + (y - dy * t) ** 2;
    if (squared < nearest) {
      nearest = squared;
      index = i;
      fraction = t;
    }
  }
  return { index, fraction };
}

// Keep one speed label through the approach. A short change in curvature
// inside a turn must not send the label to another corner.
function preview(line, i, fraction, speed) {
  const { N, len, guide: { brake, turn, approach, top } } = line;
  const range = Math.min(135, 12 + 3.2 * speed);
  let distance = -fraction * len[i], bar = -1, apex = top;
  for (let count = 0; count < N && distance < range; count++) {
    const j = (i + 1) % N;
    if (bar < 0 && brake[i] >= speed && brake[j] < speed) {
      bar = distance + len[i] * (brake[i] - speed) / (brake[i] - brake[j]);
    }
    // Skip a kink if the next corner already requires a lower speed here.
    if (approach[i] === turn[i] && turn[i] < turn[(i + N - 1) % N] && turn[i] <= turn[j]) {
      apex = Math.min(apex, turn[i]);
    }
    if (turn[j] > apex + 2) break;
    distance += len[i];
    i = j;
  }
  return { bar, target: apex < top ? Math.floor(apex * 3.6) : 0 };
}

// The inside wheel follows a shorter path. A locked differential can make it
// scrub at low speed. Keep the full warning for the outside tire and the axle mean.
function driveSlip({ halfTrack, slipFloor }, car) {
  const direction = car.rev ? -1 : 1;
  const left = direction * car.kap[2], right = direction * car.kap[3];
  const scrub = direction * car.r * halfTrack / Math.max(slipFloor, Math.abs(car.vx));
  return Math.max(left - Math.max(0, scrub), right + Math.min(0, scrub), (left + right) / 2);
}

function recoveryReason(line, i, car, speed, previous) {
  const { guide, X, Y, len, N } = line;
  // Wait for the driven wheels to regain grip before a second press.
  const threshold = previous?.reason === 'Wheelspin' ? .12 : .30;
  if (driveSlip(guide, car) > threshold) return 'Wheelspin';
  // A car can still rotate when its center is nearly stationary.
  // Use the lateral velocity at the rear axle to distinguish a slide from a tight turn.
  const lateral = car.vy - guide.rearOffset * car.r;
  if (Math.abs(lateral) > .22 * Math.max(speed, 2)) return 'Slide';
  if (speed < 2 && guide.blockedAhead(car)) return 'Wall ahead';
  if (car.rev) return 'Reverse';
  if (speed > 2 && Math.min(...car.kap) < -.5) return 'Lockup';
  // At a hairpin the racing line can turn earlier or later than the road.
  // A car can follow either path without a spin.
  const { TX, TY } = guide.track;
  const dx = Math.cos(car.psi), dy = Math.sin(car.psi), j = (i + 1) % N;
  const road = dx * TX[car.idx] + dy * TY[car.idx];
  const path = len[i] > 0 ? (dx * (X[j] - X[i]) + dy * (Y[j] - Y[i])) / len[i] : road;
  const alignment = Math.max(road, path);
  if (alignment < 0) return 'Wrong way';
  const turning = previous?.reason === 'Wrong way' || previous?.reason === 'Across track';
  if (alignment < (turning ? .85 : Math.SQRT1_2)) return 'Across track';
  if (car.vx < -2) return 'Slide';
  return car.off.some(Boolean) ? 'Grass' : '';
}

export function readGuidance(line, car, time, previous) {
  const { N, len, guide } = line;
  const { index: i, fraction } = positionOnLine(line, car);
  const j = (i + 1) % N;
  const at = array => array[i] + (array[j] - array[i]) * fraction;
  const speed = Math.hypot(car.vx, car.vy);
  const position = guide.arc[i] + fraction * len[i];
  // The forward speed profile applies only while the tires follow the road.
  const reason = recoveryReason(line, i, car, speed, previous);
  if (reason) {
    // Separate the start and release speeds. A single threshold alternates
    // between power and coast several times a second at the pavement edge.
    const continuing = previous?.reason === reason && previous.action === 'power';
    let limit = 0;
    if (reason === 'Reverse') limit = .5;
    if (reason === 'Grass') limit = continuing ? 4 : 2;
    if (reason === 'Wrong way' || reason === 'Across track') limit = continuing ? 1.7 : .9;
    let action = speed < limit ? 'power' : 'coast';
    // The brake control selects reverse after the car stops.
    if (reason === 'Wall ahead' && (car.rev || speed < .5)) action = 'brake';
    const since = previous?.reason === reason && previous.action === action ? previous.since : time;
    return { action, reason, since, position, speed, margin: 0, target: 0, bar: -1 };
  }
  const elapsed = previous ? time - previous.since : Infinity;
  const brake = at(guide.brake);
  // Allow for the remaining deceleration as brake pressure falls.
  const release = at(guide.release) + Math.min(2, Math.max(0, -.12 * car.ax));
  const braking = previous?.action === 'brake';
  // Allow for power during the time to release the throttle. Separate the
  // thresholds for a new press and a held key to prevent rapid changes.
  const limit = at(guide.power);
  const margin = Math.min(.17 * limit, Math.max(.4, .24 * guide.acceleration(speed)));
  const driving = previous?.action === 'power';
  const power = limit - margin - (driving ? 0 : Math.min(1.3, .08 * limit));
  let action = 'coast';
  if (braking ? speed > release : speed > brake) action = 'brake';
  else if (speed < power) {
    // The driver can still turn hard after the line straightens. Use the same
    // lateral limits as the speed profile. Ignore brief changes during a press.
    const available = guide.lateral(speed, i) * (driving ? turnShare : driveShare);
    if (Math.abs(car.ay) <= available || (driving && elapsed < .28)) action = 'power';
  }
  if (elapsed < .28) {
    if (braking && speed > release - 1.4) action = 'brake';
    if (previous.action === 'coast' && speed < brake + 1.3) action = 'coast';
  }
  const { bar, target } = preview(line, i, fraction, speed);
  // Avoid a short throttle request between brake applications in the same turn.
  if (previous?.action === 'coast' && action === 'power' && bar >= 0 && bar < speed * 2) action = 'coast';
  const since = action === previous?.action ? previous.since : time;
  // On exit, finish the current brake request before the next faster apex appears.
  const nextFaster = action === 'brake' && target >= Math.floor(speed * 3.6);
  return { action, since, position, speed, margin, target: nextFaster ? 0 : target, bar: action === 'brake' ? -1 : bar };
}

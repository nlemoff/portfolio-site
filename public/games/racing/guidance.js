// All speeds are in m/s. The guide only reads the car state. It never sets a pedal or steering angle.
// Pedal effort runs from -1 (full brakes) through 0 (pedals off) to 1 (full throttle).
export const previewRange = 150;
const easing = -.45;

// `targets` holds two laps of the same line with some grip in reserve. `analog` suits pedals and triggers: the
// driver brakes late and eases off through the turn-in. `keys` suits an on/off key: it brakes earlier and lets
// go sooner, because a full brake key in the middle of a turn spins the car.
export function buildGuidance(line, { track, vehicle, slipFloor, targets, lateral, braking, power, coast }) {
  const { N, len } = line, arc = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) arc[i + 1] = arc[i] + len[i];
  return {
    targets, arc, lateral, braking, power, coast,
    track, rearOffset: vehicle.b, halfTrack: vehicle.tw / 2, slipFloor,
    blockedAhead: car => track.edges.blockedAhead(car, vehicle),
    // The effort at each point ahead of the car. One buffer serves all frames.
    plan: { count: 0, index: new Uint16Array(N), distance: new Float32Array(N), effort: new Float32Array(N) },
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

// Drive the line ahead of the car on paper. Start at the car's present speed and find the pedal that reaches the
// target speed at each point. A car that is too fast brakes earlier. A slower car has longer to accelerate.
function planAhead(line, target, start, fraction, speed) {
  const { N, len, guide } = line, { plan } = guide, { index, distance, effort } = plan;
  let i = start, d = -fraction * len[i], v = speed, count = 0;
  while (d < previewRange && count < N) {
    const j = (i + 1) % N, ds = Math.max(.05, len[i]);
    const coast = guide.coast(v, i), change = (target[j] ** 2 - v * v) / (2 * ds);
    let a, pedal;
    if (change < -coast) {
      const limit = Math.max(coast + 1, guide.braking(v, i));
      a = Math.max(change, -limit);
      pedal = (a + coast) / (limit - coast);
    } else {
      const limit = Math.max(.1 - coast, guide.power(v, i));
      a = Math.min(change, limit);
      pedal = Math.min(1, (a + coast) / (limit + coast));
    }
    index[count] = i;
    distance[count] = d;
    effort[count++] = pedal;
    v = Math.sqrt(Math.max(1, v * v + 2 * a * ds));
    d += ds;
    i = j;
  }
  plan.count = count;
  // Average three segments. The plan can alternate between pedals at a single sample.
  let before = effort[0];
  for (let n = 0; n < count; n++) {
    const here = effort[n], next = effort[Math.min(count - 1, n + 1)];
    effort[n] = (before + here + next) / 3;
    before = here;
  }
  return plan;
}

// The pedal takes effect after the driver reads the cue and moves a foot.
function pedalAhead({ count, distance, effort }, speed) {
  const near = .15 * speed, far = .30 * speed;
  let sum = 0, samples = 0;
  for (let n = 0; n < count && distance[n] <= far; n++) {
    const end = n + 1 < count ? distance[n + 1] : far;
    if (end < near) continue;
    sum += effort[n];
    samples++;
  }
  return samples ? sum / samples : effort[0];
}

function nextBrakeZone({ count, distance, effort }) {
  for (let n = 1; n < count; n++) {
    if (distance[n] > 0 && effort[n - 1] >= -.15 && effort[n] < -.15) return distance[n];
  }
  return -1;
}

// Find the slowest point of the next turn. A small kink before it does not count.
function apexSpeed({ N, len }, target, start) {
  let slowest = 0;
  for (let i = start, d = 0; d < previewRange; i = (i + 1) % N) {
    if (slowest && target[i] > slowest + 2) break;
    if (target[i] < target[(i + N - 1) % N] && target[i] <= target[(i + 1) % N] && !(target[i] > slowest && slowest)) slowest = target[i];
    d += len[i];
  }
  return Math.round(slowest * 3.6);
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

export function readGuidance(line, car, time, previous, analog = false) {
  const { N, len, guide } = line;
  const { index: i, fraction } = positionOnLine(line, car);
  const speed = Math.hypot(car.vx, car.vy);
  const position = guide.arc[i] + fraction * len[i];
  // The forward plan applies only while the tires follow the road.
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
    return { action, reason, since, position, speed, target: 0, brakeIn: -1, plan: null };
  }
  const target = guide.targets[analog ? 'analog' : 'keys'];
  const plan = planAhead(line, target, i, fraction, Math.max(1, speed));
  const pedal = pedalAhead(plan, speed), brakeIn = nextBrakeZone(plan);
  const last = previous?.action ?? 'coast';
  // Separate the effort for a new press and a held pedal to prevent rapid changes.
  let action = 'coast';
  if (pedal < (last === 'brake' ? -.05 : -.15)) action = 'brake';
  else if (pedal > (last === 'power' ? .12 : .35)) {
    // The car can still turn hard after the line straightens. Wait for the lateral load to fall.
    const share = last === 'power' ? .92 : .80;
    // Avoid a short throttle request between two brake applications.
    const short = last === 'coast' && brakeIn >= 0 && brakeIn < .8 * speed;
    if (Math.abs(car.ay) <= share * guide.lateral(speed, i) && !short) action = 'power';
  }
  if (previous && time - previous.since < .2) action = last;
  const since = action === last && previous ? previous.since : time;
  return { action, ease: analog && action === 'brake' && pedal > easing, since, position, speed, target: apexSpeed(line, target, i), brakeIn, plan };
}

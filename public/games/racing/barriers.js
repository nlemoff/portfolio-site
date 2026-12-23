import { frontWheelAngle } from './driveline.js';
import { pitBoundaries } from './pits.js';

// The road, banks, camera, and collision solver use the same finite rail segments.
export function createTrackEdges(track) {
  const { X, Y, H, N } = track;
  const cell = 40, cells = new Map();
  const key = (x, y) => x * 8192 + y;
  for (let i = 0; i < N; i += 2) {
    const id = key(Math.floor(X[i] / cell), Math.floor(Y[i] / cell));
    if (!cells.has(id)) cells.set(id, []);
    cells.get(id).push(i);
  }

  // Adjacent terrain vertices use the same 25 cells. Keep the search order for ties.
  const neighborhoods = new Map();
  function neighborhood(cx, cy) {
    const id = key(cx, cy);
    const cached = neighborhoods.get(id);
    if (cached) return cached;
    const points = [];
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
      const bucket = cells.get(key(cx + dx, cy + dy));
      if (bucket) points.push(...bucket);
    }
    neighborhoods.set(id, points);
    return points;
  }

  function nearest(x, y) {
    let distance = Infinity, index = -1;
    for (const i of neighborhood(Math.floor(x / cell), Math.floor(y / cell))) {
      const d = (x - X[i]) ** 2 + (y - Y[i]) ** 2;
      if (d < distance) { distance = d; index = i; }
    }
    return { d: Math.sqrt(distance), h: index < 0 ? 0 : H[index], index };
  }

  const { bankAt, wallAt, samples } = bankProfiles(track, nearest);
  if (track.pit) track.pit.boundaries = pitBoundaries(track, wallAt);
  const nearbyRails = indexRails(track, wallAt, samples);
  const { resolve, blockedAhead } = barrierContacts(track, nearbyRails);
  return { nearest, wallAt, bankAt, samples, nearbyRails, resolve, blockedAhead };
}

// The banks of a hairpin can have different elevations. Give the upper bank room for a retaining wall.
function bankProfiles(t, nearest) {
  const banks = {}, rails = {}, samples = {};
  // Allow a 40 cm reduction from the narrowest original width.
  const minimumWidth = Math.min(...t.WL, ...t.WR) - .4;
  for (const side of [-1, 1]) {
    const widths = side === 1 ? t.WL : t.WR;
    const bank = new Float32Array(t.N), rail = new Float32Array(t.N);
    const folded = railFolds(t, side, widths);
    samples[side] = [];
    banks[side] = bank;
    rails[side] = rail;
    for (let i = 0; i < t.N; i++) {
      const wall = widths[i], nx = side * t.NX[i], ny = side * t.NY[i];
      const outer = wall + 6;
      const { index } = nearest(t.X[i] + nx * outer, t.Y[i] + ny * outer);
      // Leave room for the 141 mm steel cap at both ends of a fold.
      const joint = folded[(i + t.N - 1) % t.N] || folded[(i + 1) % t.N];
      let limit = outer, width = wall - (joint ? .15 : 0);
      // Check nearby samples because the nearest point changes across the slope.
      for (let q = -4; q <= 4; q++) {
        const j = (index + q + t.N) % t.N;
        const dx = t.X[j] - t.X[i], dy = t.Y[j] - t.Y[i];
        const across = dx * nx + dy * ny;
        if (across <= 0) continue;
        const middle = (dx * dx + dy * dy) / (2 * across);
        const rise = t.H[i] - t.H[j];
        if (Math.abs(rise) > .12) width = Math.min(width, Math.max(middle - .55, wall - .4));
        // Each side of the bend needs space for the rail and its posts.
        width = Math.min(width, middle - .25);
        limit = Math.min(limit, middle - (rise > .12 ? .45 : 0));
      }
      // Span the apex if the rail cannot fit between the curb and the opposite bank.
      if (!folded[i] && width >= minimumWidth) samples[side].push(i);
      rail[i] = Math.max(minimumWidth, width);
      const divider = t.pit?.side === side && t.pit.separator[i];
      bank[i] = divider ? rail[i] + .8 : Math.max(limit, rail[i] + .1);
    }
  }
  return {
    samples,
    wallAt: (k, side) => rails[side][(k + t.N) % t.N],
    bankAt: (k, side) => banks[side][k],
  };
}

// On tight turns an offset curve can double back across the road. Join the rail across each fold.
function railFolds(t, side, widths) {
  const folded = new Uint8Array(t.N);
  for (let i = 0; i < t.N; i++) {
    const j = (i + 1) % t.N;
    const dx = t.X[j] - t.X[i], dy = t.Y[j] - t.Y[i];
    const a = side * widths[i], b = side * widths[j];
    const railX = dx + b * t.NX[j] - a * t.NX[i];
    const railY = dy + b * t.NY[j] - a * t.NY[i];
    if (railX * dx + railY * dy <= 0) folded[i] = folded[j] = 1;
  }
  return folded;
}

// A hairpin can put distant parts of the lap beside the car. Index the rails by position.
function indexRails(track, wallAt, samples) {
  const cells = new Map();
  const reach = 6.9 + .5; // Maximum photo distance plus lens clearance.
  const cell = x => Math.floor(x / 12);
  const key = (x, y) => x * 8192 + y;
  function add(a, b) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-7) return;
    const segment = {
      a, b, nx: (a.y - b.y) / length, ny: (b.x - a.x) / length,
      minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
      minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y),
    };
    for (let x = cell(segment.minX - reach); x <= cell(segment.maxX + reach); x++) {
      for (let y = cell(segment.minY - reach); y <= cell(segment.maxY + reach); y++) {
        const id = key(x, y);
        if (!cells.has(id)) cells.set(id, []);
        cells.get(id).push(segment);
      }
    }
  }
  for (const side of [-1, 1]) {
    const points = samples[side].map(i => {
      const offset = side * wallAt(i, side);
      return { x: track.X[i] + offset * track.NX[i], y: track.Y[i] + offset * track.NY[i] };
    });
    for (let i = 0; i < points.length; i++) {
      if (track.pit?.side === side && track.pit.open[samples[side][i]]) continue;
      add(points[i], points[(i + 1) % points.length]);
    }
  }
  for (const { points } of track.pit?.boundaries ?? []) {
    for (let i = 1; i < points.length; i++) add(points[i - 1], points[i]);
  }
  const empty = [];
  return car => cells.get(key(cell(car.x), cell(car.y))) ?? empty;
}

// Test the car in its own coordinate system. The front plate, tires and narrower
// rear wing form a convex footprint. Allow for body roll and the 1 cm rail fit.
function barrierContacts(track, nearbyRails) {
  const clearance = .018;
  let front, back, axle, width, rearWidth;
  let enter, leave, depth, hitX, hitY, moveX, moveY;

  // The car can overlap a finite rail only while all projection intervals overlap.
  // Keep the first contact, even if the whole car would cross the rail in one step.
  function plane(nx, ny, gap) {
    const approach = nx * moveX + ny * moveY;
    if (approach > 0) {
      const time = 1 - gap / approach;
      if (time >= 0 && time > enter) {
        enter = time;
        depth = gap;
        hitX = nx;
        hitY = ny;
      }
    } else if (approach < 0) {
      leave = Math.min(leave, 1 - gap / approach);
    } else if (gap < 0) return false;
    // Rotation can put a corner in contact before the translation begins.
    // Choose the shortest correction when there is no entry during this step.
    if (enter < 0 && gap < depth) {
      depth = gap;
      hitX = nx;
      hitY = ny;
    }
    return enter <= leave;
  }

  function contact(segment, car, cos, sin) {
    const x = segment.a.x - car.x, y = segment.a.y - car.y;
    const u = segment.b.x - car.x, v = segment.b.y - car.y;
    const ax = cos * x + sin * y, ay = cos * y - sin * x;
    const bx = cos * u + sin * v, by = cos * v - sin * u;
    enter = -Infinity;
    leave = 1;
    depth = Infinity;
    if (!plane(1, 0, front - Math.min(ax, bx)) || !plane(-1, 0, back + Math.max(ax, bx)) ||
        !plane(0, 1, width - Math.min(ay, by)) || !plane(0, -1, width + Math.max(ay, by))) return false;
    const bevel = (width - rearWidth) / (back - axle);
    const scale = 1 / Math.sqrt(1 + bevel * bevel);
    const edge = width + bevel * axle;
    if (!plane(-bevel * scale, scale, (edge - Math.min(ay - bevel * ax, by - bevel * bx)) * scale) ||
        !plane(-bevel * scale, -scale, (edge + Math.max(ay + bevel * ax, by + bevel * bx)) * scale)) return false;
    const nx = cos * segment.nx + sin * segment.ny, ny = cos * segment.ny - sin * segment.nx;
    const side = Math.abs(ny);
    const distance = nx * ax + ny * ay;
    const high = Math.max(nx * front + side * width, -nx * axle + side * width, -nx * back + side * rearWidth);
    const low = Math.max(-nx * front + side * width, nx * axle + side * width, nx * back + side * rearWidth);
    if (!plane(nx, ny, high - distance) || !plane(-nx, -ny, low + distance) || leave < 0 || depth <= 1e-8) return false;
    // The rail continues past the end of a segment. A shallow scrape at a joint must push along the rail,
    // not against the nose of the car.
    const overlap = Math.min(high - distance, low + distance);
    if (Math.abs(hitX * nx + hitY * ny) < .999 && overlap > 0 && overlap < .03) {
      const direction = high - distance < low + distance ? 1 : -1;
      depth = overlap;
      hitX = direction * nx;
      hitY = direction * ny;
    }
    return true;
  }

  function dimensions(car, vehicle, cos, sin) {
    const { a, b, rw, tw, id } = vehicle;
    const slope = track.HD[car.idx];
    const pitch = slope * (cos * track.TX[car.idx] + sin * track.TY[car.idx]);
    const roll = slope * (cos * track.TY[car.idx] - sin * track.TX[car.idx]);
    front = a + rw + .684 + clearance + .23 * Math.max(0, -pitch);
    axle = b + rw + clearance;
    // The rear plate ends 252 mm behind the tire. Allow another 24 mm for suspension travel.
    back = axle + .276 + Math.max(0, pitch);
    rearWidth = (id === 'sn5' ? .505 : .493) + .04 + Math.abs(roll);
    const steering = Math.max(Math.abs(frontWheelAngle(vehicle, car.delta, 0)), Math.abs(frontWheelAngle(vehicle, car.delta, 1)));
    const pivot = id === 'sn3' ? .082 : .086;
    const tire = tw / 2 - pivot + (pivot + .1) * Math.cos(steering) + rw * Math.sin(steering);
    // On the inside of a turn, the bank can tilt the upper sidewall toward the rail.
    // Limit the extra tilt to the value at half the turn radius. Allow 5 mm for sidewall flex.
    const k = car.idx;
    const offset = (car.x - track.X[k]) * track.NX[k] + (car.y - track.Y[k]) * track.NY[k];
    const bank = Math.max(0, Math.min(1, 2 * offset * track.K[k]));
    width = Math.max(.702, tire, rearWidth) + clearance + .005 + rw * (Math.abs(roll) + 3 * bank * Math.abs(slope));
  }

  // Test the first half meter of a restart with the same footprint as a collision.
  function blockedAhead(car, vehicle) {
    const cos = Math.cos(car.psi), sin = Math.sin(car.psi);
    dimensions(car, vehicle, cos, sin);
    moveX = .5;
    moveY = 0;
    const end = { x: car.x + moveX * cos, y: car.y + moveX * sin };
    for (const segment of nearbyRails(car)) {
      if (contact(segment, end, cos, sin) && hitX > 0) return true;
    }
    return false;
  }

  function resolve(car, vehicle, dx, dy) {
    const segments = nearbyRails(car);
    if (!segments.length) return;
    // The farthest wing tip is less than two meters from the center.
    const west = Math.min(car.x, car.x - dx) - 2, east = Math.max(car.x, car.x - dx) + 2;
    const south = Math.min(car.y, car.y - dy) - 2, north = Math.max(car.y, car.y - dy) + 2;
    let cos, sin;
    for (let pass = 0; pass < 4; pass++) {
      let push = 0, nx = 0, ny = 0, first = 1;
      for (const segment of segments) {
        if (segment.minX > east || segment.maxX < west || segment.minY > north || segment.maxY < south) continue;
        if (cos === undefined) {
          cos = Math.cos(car.psi);
          sin = Math.sin(car.psi);
          dimensions(car, vehicle, cos, sin);
          moveX = cos * dx + sin * dy;
          moveY = cos * dy - sin * dx;
        }
        if (!contact(segment, car, cos, sin)) continue;
        const time = Math.max(0, enter);
        if (time < first || (time === first && depth > push)) {
          first = time;
          push = depth;
          nx = hitX;
          ny = hitY;
        }
      }
      if (!push) return;
      // Separate before the wheel and lap projections. A joint can touch two panels.
      car.x -= (cos * nx - sin * ny) * (push + .0001);
      car.y -= (cos * ny + sin * nx) * (push + .0001);
      moveX = moveY = 0;
      const speed = car.vx * nx + car.vy * ny;
      if (speed > 0) {
        const friction = Math.max(.35, 1 - speed * .05);
        car.vx = (car.vx - speed * nx) * friction - .3 * speed * nx;
        car.vy = (car.vy - speed * ny) * friction - .3 * speed * ny;
        car.r *= .5;
        if (speed > 1.5) car.impact = Math.max(car.impact, speed);
      }
    }
  }
  return { resolve, blockedAhead };
}

// The circuit uses horizontal distances. The car measures speed along the road.
export function roadProfile(track) {
  const { N, ds, HD, TX, TY } = track;
  const curvature = new Float64Array(N), cosine = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    const second = (HD[(k + 1) % N] - HD[(k + N - 1) % N]) / (2 * ds);
    cosine[k] = 1 / Math.sqrt(1 + HD[k] * HD[k]);
    curvature[k] = second * cosine[k] ** 3;
  }

  // Reuse one sample for each step. The lateral axis points to the left of the car.
  const road = { x: 0, y: 0, cosine: 1, gravityX: 0, gravityY: 0, normal: 0 };
  function sample(car, g) {
    const f = car.s / ds;
    const i = Math.floor(f), a = (i + N) % N, b = (a + 1) % N, t = f - i;
    const x = car.pit ? car.pit.ny : TX[a] + (TX[b] - TX[a]) * t;
    const y = car.pit ? -car.pit.nx : TY[a] + (TY[b] - TY[a]) * t;
    const norm = 1 / Math.sqrt(x * x + y * y);
    road.x = x * norm;
    road.y = y * norm;
    const c = Math.cos(car.psi), s = Math.sin(car.psi);
    const alongX = road.x * c + road.y * s, alongY = road.y * c - road.x * s;
    const speed = car.vx * alongX + car.vy * alongY;
    const grade = car.pit?.grade ?? HD[a] + (HD[b] - HD[a]) * t;
    road.cosine = 1 / Math.sqrt(1 + grade * grade);
    const gravity = -g * grade * road.cosine;
    road.gravityX = gravity * alongX;
    road.gravityY = gravity * alongY;
    // A dip increases the normal force. A crest decreases it.
    road.normal = g * road.cosine + speed * speed * (car.pit?.curvature ?? curvature[a] + (curvature[b] - curvature[a]) * t);
    return road;
  }
  return { sample, cosine, curvature };
}

// Keep the total load when a tire lifts. A tire cannot pull the car toward the road.
export function tireLoads(car, vehicle, weight, downforce) {
  const { m, h, L, tw, aeroF, lltF } = vehicle;
  const { tireAx = car.ax, tireAy = car.ay } = car;
  const total = Math.max(0, weight + downforce);
  const front = Math.min(total, Math.max(0, weight * vehicle.front + downforce * aeroF - m * tireAx * h / L));
  const rear = total - front;
  const transfer = m * tireAy * h / tw;
  const loads = car.Fz;
  loads[0] = Math.min(front, Math.max(0, front / 2 - transfer * lltF));
  loads[1] = front - loads[0];
  loads[2] = Math.min(rear, Math.max(0, rear / 2 - transfer * (1 - lltF)));
  loads[3] = rear - loads[2];
}

// The mesh and the wheel contacts share the same cross section.
// Each row gives the offset in meters, base height, raised height, and paint shade.
export function curbProfile(width) {
  return [
    [-.15, .025, 0, .65],
    [.08 * width, .026, .25 * .047, .87],
    [.46 * width, .026, .047, 1],
    [.94 * width, .027, .32 * .047, .83],
    [width, .023, 0, .54],
  ];
}

export function curbRamp(track, i) {
  const { kerb, N } = track;
  return kerb[(i + N - 1) % N] && kerb[(i + 1) % N] ? 1 : 0;
}

export function apronWidth(circuit, i, side) {
  const { track, trackId, halfWidth, kerbWidth, wallAt } = circuit;
  const turn = Math.min(1, Math.max(0, (-side * track.K[i] - .003) / .028));
  const outside = turn * turn * (3 - 2 * turn);
  return Math.min(wallAt(i, side) - halfWidth - kerbWidth - .32, .56 + outside * (trackId === 'spa' ? 1.55 : .74));
}

// The apron can be narrower than the nominal 16 cm edge strip.
export function apronInset(width) {
  return Math.min(.16, width * .5);
}

// At a hairpin, the normals of two consecutive sections can meet inside the apron.
// Taper only the painted shoulder. The road width stays the same.
export function shoulderScale(circuit, side) {
  const { track: { N, X, Y, TX, TY }, halfWidth, kerbWidth } = circuit;
  const scale = new Float32Array(N).fill(1);
  function limit(i, radius, step) {
    const width = kerbWidth + apronWidth(circuit, i, side);
    if (radius >= halfWidth + width + .06) return;
    const minimum = Math.max(.1, (radius - halfWidth - .06) / width);
    scale[i] = Math.min(scale[i], minimum);
    // Taper over four meters of the inside road edge. Its length can differ from the centerline.
    let distance = 0, a = i;
    for (let k = 1; k < N; k++) {
      const b = (a + step + N) % N;
      const dx = X[b] - X[a] - side * halfWidth * (TY[b] - TY[a]);
      const dy = Y[b] - Y[a] + side * halfWidth * (TX[b] - TX[a]);
      distance += Math.hypot(dx, dy);
      const t = distance / 4;
      if (t >= 1) break;
      scale[b] = Math.min(scale[b], minimum + (1 - minimum) * t * t * (3 - 2 * t));
      a = b;
    }
  }
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const turn = side * (TX[i] * TY[j] - TY[i] * TX[j]);
    if (turn <= 0) continue;
    const dx = X[j] - X[i], dy = Y[j] - Y[i];
    limit(i, (dx * TX[j] + dy * TY[j]) / turn, -1);
    limit(j, (dx * TX[i] + dy * TY[i]) / turn, 1);
  }
  return scale;
}

// The visual road curves between the straight segments used by the simulation.
// Index the final triangles once per scene. Reuse the vertex buffers for all four wheels.
const wheelSurfaces = new WeakMap();
const cellSize = 4;
const cellKey = (x, z) => x * 4096 + z;

function addWheelSurface(cells, layer) {
  const { p, index } = layer;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
    const left = Math.floor(Math.min(p[a], p[b], p[c]) / cellSize);
    const right = Math.floor(Math.max(p[a], p[b], p[c]) / cellSize);
    const near = Math.floor(Math.min(p[a + 2], p[b + 2], p[c + 2]) / cellSize);
    const far = Math.floor(Math.max(p[a + 2], p[b + 2], p[c + 2]) / cellSize);
    for (let x = left; x <= right; x++) for (let z = near; z <= far; z++) {
      const key = cellKey(x, z);
      const ranges = cells.get(key);
      // Store each layer and its index range [start, end) in face order.
      if (!ranges) {
        cells.set(key, [layer, i, i + 3]);
        continue;
      }
      const last = ranges.length - 3;
      if (ranges[last] === layer && ranges[last + 2] === i) ranges[last + 2] += 3;
      else ranges.push(layer, i, i + 3);
    }
  }
}

function indexWheelSurfaces(scene) {
  const cells = new Map();
  const materials = { Asphalt: 'road', 'Pit lane': 'road', Shoulder: 'road', Curb: 'curb', Apron: 'apron', Verge: 'grass' };
  for (const [name, surface] of Object.entries(materials)) {
    const geometry = scene.getObjectByName(name)?.geometry;
    if (!geometry) continue;
    const p = geometry.attributes.position.array, index = geometry.index.array;
    addWheelSurface(cells, { p, index, surface });
  }
  return { cells, height: -Infinity, surface: null };
}

// Reuse one result per scene. Both tire grip and wheel height use the uppermost face.
function wheelContact(scene, x, z) {
  let contact = wheelSurfaces.get(scene);
  if (!contact) {
    contact = indexWheelSurfaces(scene);
    wheelSurfaces.set(scene, contact);
  }
  contact.height = -Infinity;
  contact.surface = null;
  const ranges = contact.cells.get(cellKey(Math.floor(x / cellSize), Math.floor(z / cellSize)));
  if (!ranges) return contact;
  for (let i = 0; i < ranges.length; i += 3) {
    const { p, index, surface } = ranges[i];
    for (let j = ranges[i + 1]; j < ranges[i + 2]; j += 3) {
      const a = index[j] * 3, b = index[j + 1] * 3, c = index[j + 2] * 3;
      const dx = x - p[a], dz = z - p[a + 2];
      const cx = p[c] - p[a], cz = p[c + 2] - p[a + 2];
      const u = dz * cx - dx * cz;
      if (u < 0) continue;
      const bx = p[b] - p[a], bz = p[b + 2] - p[a + 2];
      const v = dx * bz - dz * bx;
      if (v < 0) continue;
      const area = bz * cx - bx * cz;
      if (area <= 0 || u + v > area) continue;
      const base = p[a + 1];
      const height = base + ((p[b + 1] - base) * u + (p[c + 1] - base) * v) / area;
      if (height > contact.height) {
        contact.height = height;
        contact.surface = surface;
      }
    }
  }
  return contact;
}

export function tireSurface(scene, x, y) {
  return wheelContact(scene, x, -y).surface;
}

export function pavedHeight(scene, x, y) {
  const { surface, height } = wheelContact(scene, x, -y);
  return surface && surface !== 'grass' ? height : null;
}

export function grassHeight(scene, x, y) {
  const { surface, height } = wheelContact(scene, x, -y);
  return surface === 'grass' ? height : null;
}

export function surfaceHeight(circuit, projection, x, y) {
  if (circuit.scene && x !== undefined && y !== undefined) {
    const height = wheelContact(circuit.scene, x, -y).height;
    if (height > -Infinity) return height;
  }
  if (projection.pit) return projection.pit.h + .02;
  const { track, halfWidth, kerbWidth, trackH, curb } = circuit;
  const { s, d, i0, t } = projection;
  const h = trackH(s);
  let offset = Math.abs(d) - halfWidth;
  if (offset < -.15) return h + .02;
  const i1 = (i0 + 1) % track.N;
  const side = Math.sign(d), scale = circuit.scales?.[side];
  if (scale && offset > 0) offset /= (1 - t) * scale[i0] + t * scale[i1];
  if (track.kerb[i0] && track.kerb[i1]) {
    const lift = (1 - t) * curbRamp(track, i0) + t * curbRamp(track, i1);
    for (let row = 1; row < curb.length; row++) {
      const [right, top, rise] = curb[row];
      if (offset > right) continue;
      const [left, bottom, start] = curb[row - 1];
      const u = (offset - left) / (right - left);
      return h + (1 - u) * (bottom + start * lift) + u * (top + rise * lift);
    }
    const width = (1 - t) * apronWidth(circuit, i0, side) + t * apronWidth(circuit, i1, side);
    const edge = offset - kerbWidth;
    const inset = apronInset(width);
    if (edge < width - inset) return h + .023 - .008 * edge / (width - inset);
    if (edge <= width) return h + .01 + .005 * (width - edge) / inset;
  }
  if (offset <= 0) return h + .02;
  if (offset <= .35) return h + .02 - .011 * offset / .35;
  const verge = offset - .35;
  return h + .009 - .009 * Math.min(1, verge / .48) - .025 * Math.min(1, Math.max(0, verge - .48) / 6);
}

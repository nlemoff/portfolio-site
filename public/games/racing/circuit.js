import * as THREE from 'three';
import { terrainGrid, updateIndexedNormals } from './geometry.js';
import { canvasTex, randomSequence } from './graphics.js';
import { apronInset, apronWidth, curbProfile, curbRamp, shoulderScale } from './road.js';

const clamp = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;

const finish = {
  ridge:     { curb: [0xc52b38, 0xebe7db], apron: 0x4b786a, turf: [1.15, .92, 1.83] },
  michigan:  { curb: [0xe66723, 0xeeeae1], apron: 0x868582, turf: [.9, .86, 1.74] },
  spa:       { curb: [0xc82d30, 0xf6c431], apron: 0x3d7961, turf: [.67, .87, 2.58] },
  monza:     { curb: [0xc53730, 0xeee9df, 0x18805a, 0xeee9df], apron: 0x28735a, turf: [1.01, .91, 1.82] },
  donington: { curb: [0xc72e37, 0xedecea], apron: 0x4680a1, turf: [.85, 1.02, 2.33] },
};

// Build the ground in the same coordinates as the centerline. Positive distance is to the left.
export function terrainQueries(track, trackId) {
  const { X, Y, H, N, TX, TY, NX, NY } = track;
  const { nearest, wallAt, bankAt } = track.edges;
  const relief = { ridge: .66, michigan: .035, monza: .32, donington: .51, spa: 1.21 }[trackId];
  function height(x, y, near = nearest(x, y)) {
    if (near.d <= 18) return near.h - .26;
    if (track.terrainHeight) return mix(near.h - .26, track.terrainHeight(x, y), smooth(near.d, 19, 50));
    const r = Math.hypot(x, y);
    const foothills = 9 * Math.sin(.015 * x + 1.3) * Math.cos(.018 * y) + 5 * Math.sin(.039 * x - .023 * y);
    let peaks = 0;
    if (r > 360) {
      const angle = Math.atan2(y, x);
      peaks = 12 + 6 * Math.sin(angle * 5 + 1) + 5 * Math.sin(angle * 13) + 2 * Math.sin(angle * 29);
    }
    const hills = relief * (12 + foothills + smooth(r, 360, 585) * peaks);
    return mix(near.h - .26, hills, smooth(near.d, 18, 79));
  }

  function at(k, d, h = 0) {
    k = (k % N + N) % N;
    return { x: X[k] + NX[k] * d, y: Y[k] + NY[k] * d, h: H[k] + h, yaw: Math.atan2(TY[k], TX[k]), k };
  }
  // Concentrate the vertices near the circuit. The outer hills need fewer samples.
  const spacing = 3;
  function axis(points) {
    const inner = Math.ceil((Math.max(Math.max(...points), -Math.min(...points)) + 54) / spacing);
    const horizon = track.extent ? track.extent + 260 : 720;
    const outer = 15, half = inner + Math.ceil((horizon - inner * spacing) / outer);
    return {
      count: 2 * half, inner,
      meters(i) {
        const d = Math.abs(i - half);
        return Math.sign(i - half) * (Math.min(d, inner) * spacing + Math.max(0, d - inner) * outer);
      },
      index(meters) {
        const d = Math.abs(meters);
        const cells = Math.min(d / spacing, inner) + Math.max(0, d - inner * spacing) / outer;
        return half + Math.sign(meters) * Math.min(cells, half);
      },
    };
  }
  const east = axis(X), south = axis(Y), row = east.count + 1;
  const terrain = terrainGrid(east.count, south.count);
  const { position } = terrain.attributes;
  const heights = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const x = east.meters(i % row), y = -south.meters(Math.floor(i / row)), n = nearest(x, y);
    const detail = .47 * Math.cos(x * .3 - y * .14) + .32 * Math.cos(y * .24 - x * .12);
    position.setXYZ(i, x, height(x, y, n) + mix(-1.5, detail, smooth(n.d, 14, 32)), -y);
  }
  // Round the crest where the nearest segment switches to a different level of a hairpin.
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < position.count; i++) heights[i] = position.getY(i);
    for (let i = row; i < heights.length - row; i++) {
      if (i % row === 0 || i % row === east.count) continue;
      const average = .25 * (heights[i - 1] + heights[i + 1] + heights[i - row] + heights[i + row]);
      const blend = average > heights[i] ? .31 : .69;
      position.setY(i, mix(heights[i], average, blend));
    }
  }
  // The hillside at Ridge rises through the two buildings on the start straight.
  // Cut the terrain one grid cell past each foundation. The road profile stays unchanged.
  if (trackId === 'ridge') {
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i) - X[0], y = -position.getZ(i) - Y[0];
      const along = x * TX[0] + y * TY[0], across = x * NX[0] + y * NY[0];
      if (Math.abs(along) > 57 + spacing || Math.abs(across) > 32 + spacing) continue;
      const grade = H[0] + along * track.HD[0];
      position.setY(i, Math.min(position.getY(i), grade - .18));
    }
  }
  if (track.pit) {
    // Pit garages can be several meters below the circuit at the same station.
    const pit = track.pit;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = -position.getZ(i);
      const place = pit.building(x, y, spacing);
      const lane = pit.project(x, y, spacing + 2);
      if (!place && !lane) continue;
      const base = place === 'garage' ? pit.heightAtForward(x - X[0]) : lane?.h ?? nearest(x, y).h;
      position.setY(i, Math.min(position.getY(i), base - .55));
    }
  }
  function groundHeight(x, y) {
    const u = east.index(x), v = south.index(-y);
    const i = Math.min(east.count - 1, Math.floor(u)), j = Math.min(south.count - 1, Math.floor(v));
    const a = j * row + i, du = u - i, dv = v - j;
    const b = position.getY(a + 1), c = position.getY(a + row);
    if (du + dv <= 1) return position.getY(a) * (1 - du - dv) + b * du + c * dv;
    return position.getY(a + row + 1) * (du + dv - 1) + b * (1 - dv) + c * (1 - du);
  }
  // A grid cell can span both levels of a hairpin. Keep the ground below the lower verge.
  for (let i = 0; i < N; i++) {
    for (const side of [-1, 1]) {
      const wall = side > 0 ? track.WL[i] : track.WR[i];
      for (let d = wall; d > 0; d -= spacing / 3) {
        const x = X[i] + side * d * NX[i], y = Y[i] + side * d * NY[i];
        const ceiling = H[i] - .3;
        if (groundHeight(x, y) <= ceiling) continue;
        const a = Math.floor(east.index(x)) + row * Math.floor(south.index(-y));
        for (const k of [a, a + 1, a + row, a + row + 1]) position.setY(k, Math.min(position.getY(k), ceiling));
      }
    }
  }

  // Read the final vertices after the track banks and paddock have changed the ground.
  function createHillTest() {
    // The low hills at these tracks hide too few objects to justify a test per frame.
    if (trackId === 'michigan' || trackId === 'monza') return null;
    const span = 2, reach = spacing * span;
    const floor = heights, peak = new Float32Array(position.count);
    const drop = .5;
    const grades = new Float32Array(position.count);
    const radiusScale = new Float32Array(position.count);
    const left = east.count / 2 - east.inner, right = east.count / 2 + east.inner;
    const top = south.count / 2 - south.inner, bottom = south.count / 2 + south.inner;
    for (let k = 0; k < position.count - row; k++) {
      if (k % row === east.count) continue;
      const a = position.getY(k), b = position.getY(k + 1);
      const c = position.getY(k + row), d = position.getY(k + row + 1);
      grades[k] = Math.max((a - b) ** 2 + (a - c) ** 2, (d - b) ** 2 + (d - c) ** 2);
      floor[k] = Math.min(a, b, c, d);
      // Each adjacent cell shares a corner. Its floor cannot exceed this cell's highest corner.
      peak[k] = Math.max(a, b, c, d);
    }
    // Both triangles in each nearby cell bound the change in terrain height.
    // On a slope of grade g, the vertical clearance for a sphere is its radius times sqrt(1 + g²).
    for (let j = top; j < bottom; j++) for (let i = left; i < right; i++) {
      let maximum = 0;
      for (let z = j - span; z <= j + span; z++) for (let x = i - span; x <= i + span; x++) {
        maximum = Math.max(maximum, grades[z * row + x]);
      }
      radiusScale[j * row + i] = Math.sqrt(1 + maximum / (spacing * spacing));
    }
    function aboveGround(eye, radius) {
      if (radius >= spacing) return false;
      const i = Math.floor(east.index(eye.x)), j = Math.floor(south.index(eye.z));
      if (i < 1 || j < 1 || i >= east.count - 1 || j >= south.count - 1) return false;
      for (let z = j - 1; z <= j + 2; z++) for (let x = i - 1; x <= i + 2; x++) {
        if (position.getY(z * row + x) >= eye.y - radius) return false;
      }
      return true;
    }
    // Each slice through the rays to a sphere is a smaller sphere. Allow for moving limbs and branches.
    function hides(eye, bounds, driving, clearAt, offset) {
      // Each sample moves by (1 - t) times the eye displacement. A move of one cell can reach only adjacent cells.
      if (driving && clearAt && Math.abs(eye.x - clearAt[offset]) <= spacing &&
          Math.abs(eye.z - clearAt[offset + 2]) <= spacing && eye.y >= clearAt[offset + 1]) return false;
      let cacheable = driving && !!clearAt;
      const { center, radius } = bounds;
      const x = eye.x / spacing + east.count / 2, z = eye.z / spacing + south.count / 2;
      const dx = (center.x - eye.x) / spacing, dz = (center.z - eye.z) / spacing;
      const extent = radius + .3, rise = center.y - eye.y;
      // The first hill can lie between the camera and the first quarter of a long sight line.
      const step = driving ? 1 / 16 : 1 / 8, last = driving ? .75 : .625;
      for (let t = driving ? step : .25; t <= last && t * extent < reach; t += step) {
        const i = Math.floor(x + t * dx), j = Math.floor(z + t * dz);
        if (i < left || i >= right || j < top || j >= bottom) {
          cacheable = false;
          continue;
        }
        const k = j * row + i;
        // The radius scale is at least one. A sample can fall no farther than the eye.
        if (peak[k] <= eye.y + t * (rise + extent) - drop) continue;
        cacheable = false;
        if (floor[k] > eye.y + t * (rise + extent * radiusScale[k]) + .2) return true;
      }
      if (cacheable) {
        clearAt[offset] = eye.x;
        clearAt[offset + 1] = eye.y - drop;
        clearAt[offset + 2] = eye.z;
      }
      return false;
    }
    return { aboveGround, hides };
  }
  return { track, nearest, height, at, groundHeight, createHillTest, terrain, wallAt, bankAt };
}

function grassPatch(x, y) {
  return .5 + .25 * Math.sin(x * .072 + Math.cos(y * .05) * 2) + .25 * Math.sin(y * .14 - .5);
}

function ground({ scene, surfaces, land, trackId }) {
  const geometry = land.terrain;
  const [r, g, b] = finish[trackId].turf;
  const { position, uv } = geometry.attributes;
  const colors = new Float32Array(3 * position.count), tint = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = -position.getZ(i);
    uv.setXY(i, x / 4, y / 4);
    const patch = grassPatch(x, y);
    const dry = smooth(patch, .24, .82);
    tint.setRGB(r * (.74 + .69 * dry), g * (.76 + .24 * patch), b * (.98 + .25 * dry));
    tint.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  updateIndexedNormals(geometry);
  const turf = new THREE.MeshLambertMaterial({ map: surfaces.grass, vertexColors: true });
  // The rock beds follow the same dip on both sides of a bend.
  turf.onBeforeCompile = shader => {
    shader.uniforms.stone = { value: surfaces.stone };
    shader.uniforms.meadow = { value: surfaces.meadow };
    shader.vertexShader = 'varying vec3 bank, slope;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', `#include <begin_vertex>
        vec2 fold = sin(mat2(.23, -.14, .17, .31) * position.xz + vec2(.19, -.12) * position.y);
        bank.xz = position.xz + 1.26 * fold + vec2(.22, -.14) * position.y;
        bank.y = position.y + dot(position.xz, vec2(.11, -.074)) + dot(fold, vec2(.54, -.36));
        slope = normal;
      `);
    shader.fragmentShader = 'uniform sampler2D stone, meadow; varying vec3 bank, slope;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
        vec3 n = normalize(slope);
        // The scan stores lightness, vegetation cover, and elevation. Mix two scales on the banks.
        vec3 plot = texture2D(meadow, mat2(.021, -.012, .012, .021) * bank.xz).rgb;
        vec3 field = texture2D(meadow, bank.xz / 15. + .18 * plot.gb).rgb;
        vec3 cover = mix(plot, field, .64) - .5;
        float bare = 1. - smoothstep(-.32, .035, cover.g + .24 * cover.b);
        vec3 stems = mix(vec3(.77, .81, .89), vec3(1.37, 1.13, 1.03), smoothstep(-.24, .26, cover.b));
        diffuseColor.rgb *= stems * (1. + .97 * cover.r);
        vec3 gravel = texture2D(stone, mat2(.33, -.17, .17, .33) * bank.xz).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, gravel * vec3(1.09, 1.24, .93), bare * .53);
        float chips = smoothstep(.035, .22, gravel.g);
        float grade = n.y + .065 * (.38 - chips) + .08 * (diffuseColor.g - .18) + .21 * cover.g;
        // Loose stone collects below the cut. Grass covers the shallow parts of the slope.
        float loose = 1. - smoothstep(.675, .906, grade);
        diffuseColor.rgb = mix(diffuseColor.rgb * (.97 + .08 * chips), gravel, loose * .56);
        float side = smoothstep(.16, .84, n.x * n.x / max(.01, dot(n.xz, n.xz)));
        vec3 bed = bank * vec3(.073, .158, .079);
        vec3 rock = mix(texture2D(stone, bed.yx).rgb, texture2D(stone, bed.yz).rgb, side);
        rock = mix(rock, gravel, .19);
        rock = mix(rock, vec3(dot(rock, vec3(.21, .72, .07))), .22);
        diffuseColor.rgb = mix(diffuseColor.rgb, rock, 1. - smoothstep(.57, .84, grade));
      `);
  };
  const mesh = new THREE.Mesh(geometry, turf);
  mesh.name = 'Terrain';
  mesh.receiveShadow = true;
  scene.add(mesh);
}

// Use the same arc for pavement, curb, apron, and shoulder. Keep the original physics samples.
function pavementArcs({ N, TX, TY, ds }) {
  const arcs = [];
  for (let i = 0; i < N; i++) {
    const j = (i + N - 1) % N;
    const angle = Math.atan2(TX[j] * TY[i] - TY[j] * TX[i], TX[j] * TX[i] + TY[j] * TY[i]);
    // The midpoint of a circular arc is half a chord times tan(angle / 4) from the chord.
    const bend = 2 * Math.tan(angle / 4);
    const steps = Math.ceil(Math.sqrt(Math.abs(bend) * ds / (4 * .006)));
    if (steps > 1) arcs[i] = { bend, steps };
  }
  return arcs;
}

function insertRows(values, size, steps) {
  const start = values.length - 2 * size;
  for (let step = 2; step <= steps; step++) {
    for (let j = 0; j < size; j++) values.push(values[start + size + j]);
  }
  for (let step = 1; step < steps; step++) {
    for (let j = 0; j < size; j++) {
      const k = start + j;
      values[k + step * size] = mix(values[k], values[k + steps * size], step / steps);
    }
  }
}

// The far bank can extend past the center of a tight turn. A downward face
// would distort the light on its upper neighbor when their normals combine.
function upperFaces(p, indices) {
  let end = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2];
    const area = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[c + 2] - p[a + 2]) * (p[b] - p[a]);
    if (area <= 0) continue;
    indices[end++] = indices[i];
    indices[end++] = indices[i + 1];
    indices[end++] = indices[i + 2];
  }
  indices.length = end;
  return indices;
}

function strip({ arcs, rubber, curvedColumns = Infinity, faces } = {}) {
  const positions = [], uvs = [], colors = [], normals = [], indices = [];
  const groove = rubber ? [] : null;
  let end;
  function vertex(x, y, z, u, v, color, normal) {
    positions.push(x, y, z);
    uvs.push(u, v);
    if (color) colors.push(color.r, color.g, color.b);
    if (normal) normals.push(normal.x, normal.y, normal.z);
  }
  function point(track, i, width, height, u, v, color, normal) {
    end = i;
    vertex(track.X[i] + width * track.NX[i], track.H[i] + height, -(track.Y[i] + width * track.NY[i]), u, v, color, normal);
    if (groove) groove.push(width - rubber.offset[i], rubber.strength[i]);
  }
  function connect(count, side = 1, spans = count - 1, arc = arcs?.[end]) {
    const base = positions.length / 3 - 2 * count;
    const steps = arc?.steps ?? 1;
    if (arc) {
      insertRows(positions, 3 * count, steps);
      insertRows(uvs, 2 * count, steps);
      if (colors.length) insertRows(colors, 3 * count, steps);
      if (normals.length) insertRows(normals, 3 * count, steps);
      if (groove) insertRows(groove, 2 * count, steps);
      const span = 3 * count * steps;
      for (let step = 1; step < steps; step++) {
        const t = step / steps, weight = t * (1 - t);
        for (let j = 0; j < Math.min(count, curvedColumns); j++) {
          const a = (base + j) * 3, b = a + span, p = a + step * 3 * count;
          const dx = positions[b] - positions[a], dz = positions[b + 2] - positions[a + 2];
          if (arc.bend !== undefined) {
            const bow = arc.bend * weight;
            positions[p] -= dz * bow;
            positions[p + 2] += dx * bow;
          } else {
            // A tapered panel needs a cubic curve with the road tangent at each end.
            const length = Math.hypot(dx, dz);
            positions[p] += weight * ((2 * t - 1) * dx + length * mix(arc.x0, -arc.x1, t));
            positions[p + 2] += weight * ((2 * t - 1) * dz + length * mix(arc.z0, -arc.z1, t));
          }
        }
      }
    }
    for (let step = 0; step < steps; step++) for (let j = 0; j < spans; j++) {
      const a = base + step * count + j, b = a + count;
      if (side > 0) indices.push(a, a + 1, b, a + 1, b + 1, b);
      else indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  function geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    if (colors.length) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    if (groove) g.setAttribute('groove', new THREE.Float32BufferAttribute(groove, 2));
    g.setIndex(faces ? faces(g.attributes.position.array, indices) : indices);
    if (normals.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    else updateIndexedNormals(g);
    return g;
  }
  function cap(count, side) {
    const base = positions.length / 3 - count;
    for (let i = 1; i < count - 1; i++) {
      if (side > 0) indices.push(base, base + i, base + i + 1);
      else indices.push(base, base + i + 1, base + i);
    }
  }
  return { vertex, point, connect, cap, geometry };
}

// Pack the stone grain and broad stains into two channels of the wear map.
// The red channel stays white until we draw the seams and rubber.
function asphaltGrain(c, w, h, random) {
  const cols = 16, rows = 32, step = 16;
  const stains = Float32Array.from({ length: (cols + 1) * rows }, () => random() * 255);
  const image = c.createImageData(cols * step, rows * step);
  const { data, width, height } = image;
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / step) * (cols + 1), v = y % step / step;
    for (let x = 0; x < width; x++) {
      const a = row + Math.floor(x / step), b = (a + cols + 1) % stains.length;
      const u = x % step / step, p = (y * width + x) * 4;
      data[p] = data[p + 3] = 255;
      data[p + 1] = random() * 255;
      data[p + 2] = mix(mix(stains[a], stains[a + 1], u), mix(stains[b], stains[b + 1], u), v);
    }
  }
  c.putImageData(image, 0, 0);
  c.drawImage(c.canvas, 0, 0, width, height, 0, 0, w, h);
}

// The left part of the map follows the paving lanes. The right part follows the tires on the racing line.
function asphaltWear(halfWidth, length) {
  const random = randomSequence(length + 771);
  const map = canvasTex(1024, 1024, (c, w, h) => {
    const road = w * .75;
    asphaltGrain(c, w, h, random);
    const lanes = Math.max(2, Math.round(2 * halfWidth / 3.7));
    const laneWidth = road / lanes;
    c.strokeStyle = c.fillStyle = '#181614';
    for (let i = 1; i < lanes; i++) {
      const seam = laneWidth * i;
      c.globalAlpha = .025 + random() * .05;
      c.fillRect(seam, 0, laneWidth, h);
      c.beginPath();
      c.moveTo(seam, 0);
      for (let y = 8; y < h; y += 8) {
        c.lineTo(seam + Math.sin(y * Math.PI / 128) * 1.7 + random() - .5, y);
      }
      c.lineTo(seam, h);
      c.globalAlpha = .14;
      c.lineWidth = 4 + random() * 4;
      c.stroke();
      c.globalAlpha = .38;
      c.lineWidth = 1.6;
      c.stroke();
    }
    // Short tar repairs and loose rubber collect near the outside edges.
    for (const side of [-1, 1]) {
      const edge = side > 0 ? 0 : road;
      for (let j = 0; j < 3; j++) {
        let y = 120 + j * 305 + random() * 90;
        c.beginPath();
        c.moveTo(edge, y);
        const reach = 35 + random() * 170;
        for (let x = 0; x < reach; x += 5) {
          y += (random() - .45) * 6;
          c.lineTo(edge + side * x, y);
        }
        c.lineWidth = .8 + random() * 2;
        c.globalAlpha = .21 + random() * .36;
        c.stroke();
      }
      for (let j = 0; j < 1600; j++) {
        c.globalAlpha = .2 + random() * .55;
        c.fillRect(edge + side * (6 + random() ** 2 * 120), random() * h, .8 + random() * 3, .6 + random() * 1.8);
      }
      const tire = (w + road) * .5 + side * 39;
      for (let j = 0; j < 230; j++) {
        const x = tire + (random() + random() - 1) * 49;
        const start = random() * h, size = 13 + random() * 380;
        c.lineWidth = .5 + random() ** 2 * 8;
        c.globalAlpha = .05 + random() * .18;
        const drift = (random() - .5) * 19;
        c.beginPath();
        for (const y of [start, start - h]) {
          c.moveTo(x, y);
          c.quadraticCurveTo(x + drift, y + size * .55, x + drift * .5, y + size);
        }
        c.stroke();
      }
    }
    // A driver who locks a wheel leaves a short, dark trail among the older tire marks.
    for (let j = 0; j < 7; j++) {
      const center = (w + road) * .5 + (random() - .5) * 79;
      const start = 35 + random() * 675, size = 76 + random() * 204;
      const drift = (random() - .5) * 47;
      for (const side of [-1, 1]) {
        const x = center + side * 39;
        const scuff = c.createLinearGradient(0, start, 0, start + size);
        scuff.addColorStop(0, 'transparent');
        scuff.addColorStop(.22, '#1b1715');
        scuff.addColorStop(1, 'transparent');
        c.strokeStyle = scuff;
        c.globalAlpha = .18 + random() * .32;
        c.beginPath();
        c.moveTo(x, start);
        c.quadraticCurveTo(x + drift * .24, start + size * .6, x + drift, start + size);
        c.lineWidth = 10 + random() * 4;
        c.stroke();
        c.lineWidth = 2.5;
        c.stroke();
      }
    }
  }, true);
  map.colorSpace = THREE.NoColorSpace;
  return map;
}

function tireWear({ track: t, line, halfWidth }) {
  const strength = new Float32Array(t.N);
  const curvature = line.kap ?? t.K, effort = line.brk;
  for (let i = 0; i < t.N; i++) {
    const turn = smooth(Math.abs(curvature[i]), .003, .034);
    const brake = effort ? (effort[(i + t.N - 2) % t.N] + 2 * effort[i] + effort[(i + 2) % t.N]) * .25 : 0;
    strength[i] = .56 + .36 * turn + .55 * brake + .05 * Math.sin(i * .23);
  }
  return { offset: line.n, strength, map: asphaltWear(halfWidth, t.L) };
}

// The main groove follows the racing line. Wider approaches leave lighter marks across the edge paint.
const rubberShader = `
  uniform sampler2D wearMap;
  uniform float lapLength;
  float rubberAt(vec2 groove, float s) {
    float v = s * floor(lapLength / 53.) / lapLength;
    float x = abs(groove.x);
    float tracks = texture2D(wearMap, vec2(.875 + .0625 * clamp(groove.x, -1.9, 1.9), v)).r;
    float mainPath = (1. - smoothstep(.75, 2., x)) * (.13 + 1.14 * (1. - tracks));
    float offset = x - 1.24 + .16 * sin(6.2831853 * v);
    float scuffs = 1. - texture2D(wearMap, vec2(.875 + .0625 * min(offset, 1.9), v + .37)).r;
    float edge = smoothstep(.8, 1.55, x) * (1. - smoothstep(2., 2.95, x));
    return groove.y * (mainPath + edge * scuffs * .61);
  }
`;

function asphaltMaterial(surfaces, width, track, wear) {
  const { L: length, pit, startM = 0 } = track;
  // The first UV coordinate is the lateral distance in meters. The second is the lap distance.
  const tile = Math.round(length / 3.7) / length;
  surfaces.asphalt.repeat.set(tile, tile);
  surfaces.normal.repeat.set(tile, tile);
  const material = new THREE.MeshStandardMaterial({
    map: surfaces.asphalt, normalMap: surfaces.normal, normalScale: new THREE.Vector2(1.65, 1.65), vertexColors: true,
  });
  material.addEventListener('dispose', () => wear.dispose());
  if (pit) material.defines.PIT_LANE = 1;
  material.customProgramCacheKey = () => 'asphalt';
  material.onBeforeCompile = shader => {
    shader.uniforms.wearMap = { value: wear };
    shader.uniforms.width = { value: width };
    shader.uniforms.lapLength = { value: length };
    shader.uniforms.gridLength = { value: startM - track.gridK * track.ds + 3 };
    if (pit) {
      shader.uniforms.pitLines = { value: new THREE.Vector4(pit.entry, pit.exit, pit.finish, startM) };
      shader.uniforms.pitGates = { value: new THREE.Vector4(
        pit.start * track.ds, pit.end * track.ds, pit.side, pit.paintedEntry ? 1 : 0,
      ) };
    }
    shader.vertexShader = 'attribute vec2 groove; varying vec4 road;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n road = vec4(uv, groove);'
    );
    shader.fragmentShader = rubberShader + `
      varying vec4 road;
      uniform float width, gridLength;
      #ifdef PIT_LANE
        uniform vec4 pitLines, pitGates;
      #endif
      float paint(float d, float size, float filterWidth) {
        float coverage = 1. - smoothstep(abs(size - filterWidth), size + filterWidth, abs(d));
        return coverage * min(1., size / filterWidth);
      }
    ` + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      float x = road.x, s = road.y, before = lapLength - s;
      vec2 aa = max(fwidth(road.xy) * .65, vec2(.001));
      float grit = diffuseColor.g * 15.5;
      float wearV = s * floor(lapLength / 39.) / lapLength;
      vec3 surface = texture2D(wearMap, vec2(.375 + .373 * x / width, wearV)).rgb;
      float grain = surface.g - .5, stain = surface.b - .5;
      float tread = rubberAt(road.zw, s);
      float margin = width - abs(x);
      float dust = 1. - smoothstep(.0, .58, margin + .19 * grain + .23 * stain);
      diffuseColor.rgb *= mix(vec3(1.1, 1., .96), vec3(.74, .60, .46), dust);
      diffuseColor.rgb *= surface.r * (1. + .31 * grain + .23 * stain + .27 * (grit - 1.));
      diffuseColor.rgb *= 1. - min(.74, .79 * tread);
      float line = paint(margin - .205 + .012 * grain, .078, aa.x);
      float gridMark = 0.;
      float start = min(s, before);
      if (start < 1.2) {
        float checker = mod(floor(x / .32) + floor((s < before ? s : -before) / .32), 2.);
        checker = mix(checker, .5, smoothstep(.065, .27, max(aa.x, aa.y)));
        float checks = paint(start, .64, aa.y);
        diffuseColor.rgb *= 1. - .74 * checks;
        line = max(line, max(checker * checks, paint(start - .73, .041, aa.y)));
      }
      #ifdef PIT_LANE
        if (s > lapLength + 1.) {
          float at = s - lapLength - 2.;
          float limit = min(abs(at - pitLines.x), abs(at - pitLines.y));
          line = max(paint(abs(x) - 1.78, .065, aa.x), paint(limit, .12, aa.y));
          float bay = abs(mod(at - pitLines.z, 8.) - 4.);
          if (at > pitLines.x && at < pitLines.y) {
            gridMark = paint(x - 2.03, .051, aa.x);
          }
          if (at > pitLines.x && at < pitLines.y && x > 2.1) {
            gridMark = max(gridMark, paint(bay, .044, aa.y));
          }
          // Monza has a green island between the pit entry and the straight.
          float island = pitGates.w * (1. - smoothstep(-1.95, -1.81, x));
          island *= 1. - smoothstep(pitLines.x - 10., pitLines.x - 5., at);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.025,.29,.15), island * (.76 + .25 * grain));
        } else {
          if (x * pitGates.z > width - .5) {
            float entry = s - pitGates.x;
            float merge = s - pitGates.y;
            if (entry > -12. && entry < 6. && pitGates.w > .5) {
              line *= paint(mod(entry, 3.) - 1.5, .89, aa.y);
            }
            if (merge > -8. && merge < 8.) {
              line *= paint(mod(merge, 4.) - 2., 1.17, aa.y);
            }
          }
          before = mod(before + pitLines.w, lapLength);
          line = max(line, paint(min(before, lapLength - before), .11, aa.y));
        }
      #endif
      // Alternating two-car grid slots. Fade the paint at the edges and let the grain show through.
      if (before > 1. && before < gridLength && margin > .38) {
        float u = abs(x) - width * .46;
        float v = mod(before + (x < 0. ? 4. : 0.), 8.) - 4.;
        float front = paint(v, .045, aa.y) * paint(u, .99, aa.x);
        float sides = paint(abs(u) - .94, .042, aa.x) * paint(v - .4, .405, aa.y);
        float rear = paint(v - 2.85, .036, aa.y) * paint(u, .29, aa.x);
        gridMark = paint(v - .47, .026, aa.y) * paint(abs(u) - 1.09, .13, aa.x);
        line = max(line, max(max(front, sides), rear));
      }
      float wear = clamp(.79 + (grit - .96) * .95 + .31 * grain + .18 * stain
        - .47 * (1. - surface.r) - .23 * tread, .08, .98);
      float coverage = line * wear;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.69,.68,.61), coverage);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.85,.47,.045), gridMark * wear);
    `).replace('#include <lights_fragment_maps>', `
      #include <lights_fragment_maps>
      // Aggregate scatters skylight in all directions. Keep its color close to neutral.
      iblIrradiance = mix(iblIrradiance, vec3(dot(iblIrradiance, vec3(.2126,.7152,.0722))), .48);
    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor = clamp(.76 - .19 * tread + .14 * grain + .11 * stain + .09 * (grit - 1.) + .06 * line, .54, .93);
    `);
  };
  return material;
}

// Use the same contact shading on all surfaces. The fields use the actual axle positions and track width.
function receiveContact(material, contact) {
  const prepare = material.onBeforeCompile;
  const key = material.customProgramCacheKey() + ':contact';
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader, renderer) => {
    prepare.call(material, shader, renderer);
    shader.uniforms.carPose = { value: contact.pose };
    shader.uniforms.axles = { value: contact.axles };
    shader.uniforms.frontTire = { value: contact.front };
    shader.vertexShader = 'uniform vec4 carPose; varying vec2 beneath;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', `
        #include <begin_vertex>
        vec2 toCar = position.xz - carPose.xy;
        beneath = vec2(dot(toCar, carPose.zw), dot(toCar, vec2(-carPose.w, carPose.z)));
      `);
    shader.fragmentShader = 'uniform vec3 axles; uniform vec4 frontTire; varying vec2 beneath;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
        if (abs(beneath.x) < 2.3 && abs(beneath.y) < 1.21) {
          vec2 p = vec2(beneath.x, abs(beneath.y));
          vec2 wheel = abs(p - vec2(-axles.y, axles.z));
          if (p.x > 0.) {
            vec2 delta = beneath - vec2(axles.x, 0.) - sign(beneath.y) * frontTire.xy;
            wheel = abs(vec2(dot(delta, frontTire.zw), dot(delta, vec2(-frontTire.w, frontTire.z))));
          }
          float distanceToTire = length(max(vec2(0.), wheel - vec2(.025, .058)));
          float middle = (axles.x - axles.y) * .5;
          vec2 body = max(vec2(0.), abs(p - vec2(middle, 0.)) - vec2(.82, .17));
          float floorShade = 1. - smoothstep(.025, .58, length(body));
          vec2 wing = max(vec2(0.), abs(p - vec2(axles.x + .42, 0.)) - vec2(.1, .51));
          floorShade = max(floorShade, .63 * (1. - smoothstep(0., .39, length(wing))));
          float tireShade = .58 * (1. - smoothstep(.01, .33, distanceToTire)) + .41 * (1. - smoothstep(.026, .09, distanceToTire));
          outgoingLight *= (1. - .88 * floorShade) * (1. - tireShade);
        }
        #include <opaque_fragment>
      `);
  };
  return material;
}

function pavement({ scene, track: t, halfWidth, rubber, surfaces, contact, arcs, pitVerge }) {
  const road = strip({ arcs, rubber });
  // On a steep bend, a diagonal across the full width cuts through the road surface.
  const spans = Math.ceil(2 * halfWidth);
  const tint = new THREE.Color();
  for (let k = 0; k <= t.N; k++) {
    const i = k % t.N;
    for (let column = 0; column <= spans; column++) {
      const d = halfWidth * (1 - 2 * column / spans);
      const age = .065 * Math.sin(.09 * t.X[i] + .057 * t.Y[i] + d * .17)
        + .052 * Math.sin(.13 * t.Y[i] - .21 * t.X[i] + d * .57);
      road.point(t, i, d, .02, d, k * t.ds, tint.setRGB(1 + 1.2 * age, 1 + age, 1 + .76 * age));
    }
    if (k) road.connect(spans + 1);
  }
  const geometry = road.geometry();
  const asphalt = asphaltMaterial(surfaces, halfWidth, t, rubber.map);
  const mesh = new THREE.Mesh(geometry, receiveContact(asphalt, contact));
  mesh.name = 'Asphalt';
  mesh.receiveShadow = true;
  mesh.renderOrder = -2;
  scene.add(mesh);
  if (t.pit) {
    const lane = new THREE.Mesh(pitPavement(t, geometry, spans, pitVerge), mesh.material);
    lane.name = 'Pit lane';
    lane.receiveShadow = true;
    lane.renderOrder = -2;
    scene.add(lane);
  }
}

// Each junction follows the exact outer vertices of the asphalt. The two
// edges have different lengths and sample counts on the inside of a turn.
function pitPavement(t, road, spans, pitVerge) {
  const { pit } = t, { side, rows, boundaries } = pit;
  const inner = boundaries[1].points;
  // Continue the asphalt under the garage sill. The doors follow a straight
  // facade, while the pit lane curves past the ends of the building.
  const outer = boundaries[0].points.map((p, i) => {
    if (!rows[i].apron) return p;
    const d = side * .5 * rows[i].apron;
    return { x: p.x + d * rows[i].nx, y: p.y + d * rows[i].ny, h: p.h };
  });
  const first = rows.findIndex(row => row.separate);
  const last = rows.findLastIndex(row => row.separate);
  const lane = strip({ faces: upperFaces });
  const tint = new THREE.Color();
  const groove = [];
  const width = 8;
  function section(a, b, index) {
    const k = Math.min(rows.length - 2, Math.floor(index)), u = index - k;
    const from = rows[k], to = rows[k + 1];
    const s = mix(from.s, to.s, u);
    const x = mix(from.x, to.x, u), y = mix(from.y, to.y, u);
    const nx = mix(from.nx, to.nx, u), ny = mix(from.ny, to.ny, u);
    // Continue the grass to the edge of the lane where the rail flares
    // away from the asphalt. The road shoulder is 35 cm wide.
    if (index <= first || index >= last) {
      const inner = side * ((a.x - x) * nx + (a.y - y) * ny);
      const outer = side * ((b.x - x) * nx + (b.y - y) * ny);
      const paved = Math.max(3.25, inner + .35);
      const edge = outer > paved ? interpolate(a, b, (paved - inner) / (outer - inner)) : b;
      pitVerge.push({ edge, rail: b, start: index === 0 || index === last });
      b = edge;
    }
    for (let j = 0; j <= width; j++) {
      const px = mix(a.x, b.x, j / width), py = mix(a.y, b.y, j / width);
      const d = side * ((px - x) * nx + (py - y) * ny);
      const shade = .92 + .09 * Math.sin(.13 * s - .22 * d);
      // Reserve the interval after the lap for the pit stripes and water paths.
      lane.vertex(px, mix(a.h, b.h, j / width) + .02, -py, d, t.L + 2 + s, tint.setScalar(shade));
      groove.push(d, .36);
    }
    if (index > 0) lane.connect(width + 1, -side);
  }
  function roadEdge(start, end) {
    const { position, uv } = road.attributes;
    const points = [];
    for (let i = side > 0 ? 0 : spans; i < position.count; i += spans + 1) {
      const s = uv.getY(i);
      if (s >= start * t.ds - .001 && s <= end * t.ds + .001) {
        points.push({ x: position.getX(i), y: -position.getZ(i), h: position.getY(i) - .02 });
      }
    }
    return points;
  }
  function join(points, start, end) {
    const distances = [0];
    for (let j = 1; j < points.length; j++) {
      const a = points[j - 1], b = points[j];
      distances.push(distances[j - 1] + Math.hypot(a.x - b.x, a.y - b.y));
    }
    const scale = (end - start) / distances.at(-1);
    const at = distances.map(d => start + d * scale);
    let j = 1;
    for (let i = start; i <= end; i++) {
      if (i === start && i > 0) continue;
      while (at[j] < i - .00001) {
        const k = Math.floor(at[j]);
        section(points[j], interpolate(outer[k], outer[k + 1], at[j] - k), at[j]);
        j++;
      }
      const a = interpolate(points[j - 1], points[j], (i - at[j - 1]) / (at[j] - at[j - 1]));
      section(a, outer[i], i);
      if (at[j] <= i + .00001) j++;
    }
  }
  function interpolate(a, b, f) {
    return { x: mix(a.x, b.x, f), y: mix(a.y, b.y, f), h: mix(a.h, b.h, f) };
  }
  join([...roadEdge(pit.start, pit.first), inner[0], inner[1]], 0, first);
  for (let i = first + 1; i <= last; i++) section(inner[1 + i - first], outer[i], i);
  join([inner.at(-2), inner.at(-1), ...roadEdge(pit.last, pit.end)], last, rows.length - 1);
  const geometry = lane.geometry();
  geometry.setAttribute('groove', new THREE.Float32BufferAttribute(groove, 2));
  return geometry;
}

// Let tire scuffs cross the joints between the painted curb panels.
const concretePanels = 10;
function concretePaint() {
  return canvasTex(256, 192 * concretePanels, (c, w, h) => {
    const random = randomSequence(7321);
    c.fillStyle = '#f0f0f0';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#221e18';
    for (let i = 0; i < 9 * concretePanels; i++) {
      const x = w * random(), y = h * random(), drift = random() * 70 - 35;
      const size = 12 + random() ** 2 * 290;
      c.lineWidth = .7 + random() ** 2 * 12;
      c.globalAlpha = .02 + random() * .09;
      c.beginPath();
      for (const start of [y, y - h]) {
        c.moveTo(x, start);
        c.quadraticCurveTo(x + drift * .27, start + size * .46, x + drift, start + size);
      }
      c.stroke();
    }
    for (let j = 0; j < concretePanels; j++) {
      const y = j * h / concretePanels;
      c.globalAlpha = 1;
      c.fillStyle = 'rgba(21,19,17,.74)';
      c.fillRect(0, y, w, 2);
      c.fillStyle = '#fff';
      c.fillRect(0, y + 2, w, 1);
      c.fillStyle = '#494339';
      for (let i = 0; i < 160; i++) {
        c.globalAlpha = .1 + random() * .45;
        c.fillRect(random() * w, y + random() ** 3 * 13, 1 + random() * 5, 1 + random() * 2);
      }
    }
  }, true);
}

function concreteMaterial(track, rubber, paint) {
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true, map: concretePaint(), bumpMap: paint, bumpScale: .0021,
  });
  material.customProgramCacheKey = () => 'concrete';
  material.onBeforeCompile = shader => {
    shader.uniforms.wearMap = { value: rubber.map };
    shader.uniforms.lapLength = { value: track.L };
    shader.uniforms.panelLength = { value: concretePanels * track.ds };
    shader.vertexShader = 'attribute vec2 groove; varying vec3 path; uniform float panelLength;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        path = vec3(groove, uv.y * panelLength);
        // Keep the aggregate independent of the joints. Change its phase on each panel.
        vBumpMapUv = vec2(uv.x + .078 * path.z, .53 * path.z);
      `);
    shader.fragmentShader = rubberShader + 'varying vec3 path;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        float finish = texture2D(bumpMap, vBumpMapUv).r;
        float chip = 1. - smoothstep(.67, .81, finish);
        vec3 stone = vec3(.26, .243, .21) * sampledDiffuseColor.rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, stone, chip) * (.13 + .98 * finish);
        float tread = rubberAt(path.xy, path.z);
        diffuseColor.rgb *= 1. - min(.76, 1.03 * tread);
      `);
  };
  return material;
}

function vergeMaterial(surfaces) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, map: surfaces.grass });
  material.onBeforeCompile = shader => {
    // The separate blades use the same light and contact shadows as the ground.
    if (shader.instancing) return;
    shader.uniforms.soil = { value: surfaces.dirt };
    shader.uniforms.meadow = { value: surfaces.meadow };
    shader.vertexShader = 'attribute vec3 shoulder; varying vec3 bareGround;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n bareGround = shoulder;');
    shader.fragmentShader = 'uniform sampler2D soil, meadow; varying vec3 bareGround;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
        // Use the field scan for light, grass cover and height at a second scale.
        vec3 field = texture2D(meadow, mat2(.31, -.19, .19, .31) * vMapUv).rgb - .5;
        vec3 dirt = texture2D(soil, mat2(1.57, .91, -.91, 1.57) * vMapUv).rgb;
        // The mower follows the road. The dirt follows the edge of the apron.
        float footprint = min(1., fwidth(bareGround.x));
        float lane = abs(fract(.28 * bareGround.z + .07 * field.b) - .5);
        float cut = (smoothstep(.18, .32, lane) - .5) * (1. - footprint);
        float cover = field.g + .25 * field.b;
        float edge = bareGround.x + clamp(.36 * cover + .19 * field.r + diffuseColor.g - .15 * diffuse.g, -.24, .22);
        float width = bareGround.y;
        float feather = .035 + .5 * footprint;
        float exposed = 1. - smoothstep(-feather, width + feather, edge);
        float thin = 1. - smoothstep(-.46, -.13, cover);
        float worn = max(thin, 1. - smoothstep(.42 * width, 2.1 * width, edge));
        diffuseColor.rgb *= (1. + .84 * field.r + .14 * cut) * mix(vec3(1.), vec3(1.32, .91, .93), worn);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * dirt * (.95 + .68 * field.r), max(exposed, .21 * thin));
      `);
  };
  return material;
}

// At a tight bend the rail can skip several road samples. The verge must follow it even on level ground.
function bankSections(circuit, side) {
  const { track, land, halfWidth, kerbWidth, scales } = circuit;
  const { N, X, Y, H, NX, NY } = track;
  const samples = track.edges.samples[side];
  let bank;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i], b = samples[(i + 1) % samples.length];
    const count = (b - a + N) % N;
    if (count <= 1) continue;
    bank ??= { X: X.slice(), Y: Y.slice(), H: H.slice(), NX, NY, crossSlope: new Float32Array(N) };
    const start = land.at(a, side * land.wallAt(a, side)), end = land.at(b, side * land.wallAt(b, side));
    // The apron can turn through a hairpin in a fraction of the centerline distance.
    // Spread the height change along the apron edge. Keep the asphalt level across the track.
    const points = [];
    let length = 0;
    for (let j = 0; j <= count; j++) {
      const k = (a + j) % N;
      const width = (kerbWidth + apronWidth(circuit, k, side)) * scales[side][k];
      const p = land.at(k, side * (halfWidth + width));
      if (j) length += Math.hypot(p.x - points[j - 1].x, p.y - points[j - 1].y);
      points.push({ x: p.x, y: p.y, width, length });
    }
    for (let j = 1; j < count; j++) {
      const k = (a + j) % N, u = j / count, d = side * land.wallAt(k, side);
      bank.X[k] = mix(start.x, end.x, u) - d * NX[k];
      bank.Y[k] = mix(start.y, end.y, u) - d * NY[k];
      bank.H[k] = mix(start.h, end.h, u);
      if (length && points[j].width > 0) {
        const height = mix(start.h, end.h, points[j].length / length);
        bank.crossSlope[k] = (height - H[k]) / points[j].width;
      }
    }
  }
  return bank ?? track;
}

// The narrow breaks between curbs have a drain in the concrete shoulder.
// Use the existing shoulder for tire contact. Only the grate sits above it.
function addDrain(grates, track, i, halfWidth, side) {
  const { ds, N, X, Y, H, NX, NY } = track;
  const iron = new THREE.Color(0x525354), lip = new THREE.Color(0x898781);
  const shadow = new THREE.Color(0x1a1e20);
  function row(along, left, right, lift, color) {
    const j = (i + (along < 0 ? N - 1 : 1)) % N;
    const t = Math.abs(along) / ds;
    for (const d of [left, right]) {
      const width = side * (halfWidth + d);
      const x = mix(X[i] + width * NX[i], X[j] + width * NX[j], t);
      const z = -mix(Y[i] + width * NY[i], Y[j] + width * NY[j], t);
      const h = mix(H[i], H[j], t) + mix(.02, .009, d / .35);
      grates.vertex(x, h + lift, z, along, d, color);
    }
  }
  function plate(a, b, inner, outer, lift, color) {
    row(a, inner, outer, lift, color);
    row(b, inner, outer, lift, color);
    grates.connect(2, -side);
  }
  plate(-.56, .56, .032, .318, .001, shadow);
  for (const start of [-.55, 0]) {
    for (const d of [.04, .165, .29]) plate(start, start + .544, d, d + .02, .004, iron);
    for (let slot = 0; slot < 14; slot++) {
      const x = start + slot * .04;
      for (const d of [.06, .185]) {
        row(x, d, d + .105, .001, shadow);
        row(x + .004, d, d + .105, .004, lip);
        grates.connect(2, -side);
        row(x + .024, d, d + .105, .004, iron);
        grates.connect(2, -side);
      }
    }
  }
}

function edges(circuit) {
  const { scene, track: t, trackId, halfWidth, kerbWidth, wallAt, surfaces, contact, land } = circuit;
  // Keep the outer edge of the shoulder flush with the original verge.
  const { arcs, rubber } = circuit;
  const verge = strip({ faces: upperFaces }), curb = strip({ arcs, rubber }), runoff = strip({ arcs, rubber });
  const soil = [];
  const shoulder = strip({ arcs, rubber, curvedColumns: 1 }), retaining = strip({ rubber });
  let hasWall = false, grates;
  const palette = finish[trackId].curb.map(color => new THREE.Color(color));
  const [r, g, b] = finish[trackId].turf;
  const stone = new THREE.Color('#999789'), apron = new THREE.Color(finish[trackId].apron);
  const grass = new THREE.Color(), tint = new THREE.Color();
  for (const side of [-1, 1]) {
    const outerBank = bankSections(circuit, side);
    const slope = outerBank.crossSlope;
    if (slope) circuit.crossSlope[side] = slope;
    const riseAt = (i, width) => slope ? slope[i] * Math.max(0, width - halfWidth) : 0;
    const scales = circuit.scales[side];
    let previous;
    for (let k = 0; k <= t.N; k++) {
      const i = k % t.N, wall = wallAt(i, side);
      const gate = t.pit?.side === side && k > 0 && t.pit.open[k - 1];
      const edge = halfWidth + .35 * scales[i];
      const shade = .96 + .07 * Math.sin(i * .4) + .09 * Math.sin(i * .095);
      // Keep a continuous strip of worn earth across one or two missing curb samples.
      const previousCurb = t.kerb[(i + t.N - 1) % t.N];
      const nextCurb = t.kerb[(i + 1) % t.N];
      const drain = !t.kerb[i] && previousCurb && (nextCurb || t.kerb[(i + 2) % t.N]);
      const gap = drain || (nextCurb && t.kerb[(i + t.N - 2) % t.N]);
      if (drain && !gate && k < t.N) addDrain(grates ??= strip(), t, i, halfWidth, side);
      const paved = t.kerb[i] || gap ? halfWidth + (kerbWidth + apronWidth(circuit, i, side)) * scales[i] : edge;
      const traffic = smooth(side * rubber.offset[i], halfWidth * .31, halfWidth - .78);
      const wear = (.11 + .43 * traffic) * (1 + .32 * Math.sin(i * .49 + side) + .24 * Math.sin(i * 1.3));
      const bank = land.bankAt(i, side);
      const toe = land.groundHeight(t.X[i] + side * bank * t.NX[i], t.Y[i] + side * bank * t.NY[i]);
      const lip = Math.min(bank - .045, wall + 3);
      const bottom = Math.min(-.2, toe - t.H[i] - .5);
      const steep = bottom < -1.2 && -bottom > 1.25 * (bank - lip);
      // Limit the recess to the height change over half a section on the grade.
      const grade = Math.min(.075, .5 * t.ds * Math.abs(t.HD[i]));
      const recess = t.kerb[i] ? grade * smooth(side * t.K[i], .095, .158) : 0;
      const grassEdge = edge + .48 * scales[i];
      // At the hairpin, place the grass 4 mm below the outer edge of the apron.
      const seam = slope?.[i] && t.kerb[i] ? [paved, .006, 1] : [Math.max(grassEdge + .04, wall - .6), -.025 - recess, 1];
      const vergeRows = [[edge, .009, .59], [grassEdge, -recess, .98], seam,
        [wall + .04, -.035, .42], [lip, -.07, .88], [bank, bottom, .74]];
      for (const [d, h, light] of vergeRows) {
        const row = d > wall ? outerBank : t;
        const x = row.X[i] + side * d * row.NX[i], y = row.Y[i] + side * d * row.NY[i];
        const patch = grassPatch(x, y) + .14 * Math.sin(x * .37 - y * .22);
        const dry = smooth(patch, .28, .86);
        grass.setRGB(r * (.75 + .54 * dry), g * (.84 - .06 * dry), b * (1.08 + .21 * dry));
        grass.multiplyScalar(shade * light);
        verge.point(row, i, side * d, d > wall ? h : h + riseAt(i, d), x / 4, y / 4, grass);
        soil.push(d - paved, wear, d - halfWidth);
      }
      // Map the material in vertical meters where a bank needs a retaining wall.
      const section = { i, u: k * t.ds / 3, lip, bank, bottom, steep };
      if (k && !gate && (steep || previous.steep)) {
        verge.connect(vergeRows.length, -side, 4);
        for (const row of [previous, section]) {
          const y = outerBank.H[row.i], textureHeight = 3 * concretePanels;
          retaining.point(outerBank, row.i, side * row.lip, -.07, row.u, (y - .07) / textureHeight, tint.setScalar(.52));
          retaining.point(outerBank, row.i, side * (row.lip + .045), -.25, row.u, (y - .25) / textureHeight, tint.setScalar(.34));
          retaining.point(outerBank, row.i, side * row.bank, row.bottom, row.u, (y + row.bottom) / textureHeight, tint.setScalar(.14));
        }
        retaining.connect(3, -side);
        hasWall = true;
      } else if (k && !gate) verge.connect(vergeRows.length, -side);
      previous = section;
      for (const d of [halfWidth, edge]) {
        const dirt = d === edge ? .51 + .14 * Math.sin(i * .73 + side) : .91;
        tint.copy(stone).multiplyScalar(dirt * shade);
        shoulder.point(t, i, side * d, d === edge ? .009 + riseAt(i, d) : .02, d / 2, k / concretePanels, tint);
      }
      if (gate) continue;
      if (k) shoulder.connect(2, -side);
      if (!k || !t.kerb[k - 1] || !t.kerb[i]) continue;
      const color = palette[(k - 1) % palette.length];
      for (const sample of [k - 1, k]) {
        const j = sample % t.N, v = sample / concretePanels;
        const lift = curbRamp(t, j);
        const apex = smooth(side * t.K[j], .003, .041);
        const wear = .98 - apex * .21 + .08 * Math.sin(j * 2.17);
        for (const [d, base, rise, light] of circuit.curb) {
          const height = base + rise * lift;
          const offset = d < 0 ? d : d / kerbWidth;
          const exposed = .038 + apex * (offset < .5 ? .24 : .08);
          tint.copy(color).lerp(stone, exposed).multiplyScalar(light * wear);
          const width = halfWidth + (d > 0 ? d * scales[j] : d);
          curb.point(t, j, side * width, height + riseAt(j, width), (offset + .15) / 1.15, v, tint);
        }
        const inner = halfWidth + kerbWidth * scales[j];
        const width = apronWidth(circuit, j, side);
        const outer = inner + width * scales[j];
        const inset = outer - apronInset(width) * scales[j];
        runoff.point(t, j, side * inner, .023 + riseAt(j, inner), 0, v, tint.copy(apron).multiplyScalar(.71 * wear));
        runoff.point(t, j, side * inset, .015 + riseAt(j, inset), .6, v, apron);
        runoff.point(t, j, side * outer, .01 + riseAt(j, outer), .67, v, tint.copy(apron).lerp(stone, .17).multiplyScalar(.52));
      }
      const arc = scales[k - 1] < 1 || scales[i] < 1
        ? { steps: 12, x0: t.TX[k - 1], z0: -t.TY[k - 1], x1: t.TX[i], z1: -t.TY[i] }
        : arcs[i];
      curb.connect(5, -side, 4, arc);
      runoff.connect(3, -side, 2, arc);
    }
  }
  // Keep the junctions in the same material and draw as the track verge.
  const stride = soil.length / (3 * 2 * (t.N + 1));
  for (const { edge, rail, start } of circuit.pitVerge) {
    const width = Math.hypot(rail.x - edge.x, rail.y - edge.y);
    for (const f of [0, .18, .82, 1]) {
      const x = mix(edge.x, rail.x, f), y = mix(edge.y, rail.y, f);
      const h = mix(edge.h, rail.h, f) + .02 - Math.min(width * .04, .055) * f;
      const dry = smooth(grassPatch(x, y), .28, .86);
      grass.setRGB(r * (.75 + .54 * dry), g * (.84 - .06 * dry), b * (1.08 + .21 * dry));
      grass.multiplyScalar(f === 1 ? .46 : f === 0 ? .6 : .96);
      verge.vertex(x, h, -y, x / 4, y / 4, grass);
      soil.push(f * width, .14, f * width + .35);
    }
    if (!start) verge.connect(4, -t.pit.side);
  }
  const concrete = receiveContact(concreteMaterial(t, rubber, surfaces.paint), contact);
  const turf = receiveContact(vergeMaterial(surfaces), contact);
  const parts = [[verge, turf, 'Verge'], [shoulder, concrete, 'Shoulder'], [runoff, concrete, 'Apron'], [curb, concrete, 'Curb']];
  if (hasWall) parts.push([retaining, concrete, 'Retaining wall']);
  if (grates) parts.push([grates, new THREE.MeshLambertMaterial({ vertexColors: true }), 'Drain grates']);
  for (const [part, material, name] of parts) {
    const mesh = new THREE.Mesh(part.geometry(), material);
    if (part === verge) {
      mesh.geometry.setAttribute('shoulder', new THREE.Float32BufferAttribute(soil, 3));
      mesh.geometry.userData.sectionSize = stride;
    }
    mesh.name = name;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

export function* buildCircuit(options) {
  ground(options);
  yield;
  options.crossSlope = {};
  options.curb = curbProfile(options.kerbWidth);
  options.scales = { '-1': shoulderScale(options, -1), '1': shoulderScale(options, 1) };
  const contact = { pose: new THREE.Vector4(), axles: new THREE.Vector3(), front: new THREE.Vector4() };
  const paved = { ...options, contact, arcs: pavementArcs(options.track), rubber: tireWear(options), pitVerge: [] };
  pavement(paved);
  edges(paved);
  yield;
  barriers(options);
  return (root, car, wheel) => {
    contact.pose.set(root.position.x, root.position.z, Math.cos(root.rotation.y), -Math.sin(root.rotation.y));
    contact.axles.set(car.a, car.b, car.tw * .5);
    const steer = wheel.steer.rotation.y;
    contact.front.set(wheel.x - car.a, wheel.z, Math.cos(steer), -Math.sin(steer));
  };
}

function catchFence() {
  return canvasTex(512, 512, (c, w, h) => {
    c.strokeStyle = '#253039';
    c.lineWidth = 1.25;
    c.beginPath();
    for (let i = -w; i < w; i += w / 24) {
      c.moveTo(i, 0); c.lineTo(i + w, h);
      c.moveTo(i, h); c.lineTo(i + w, 0);
    }
    c.stroke();
    // The top cable follows the tip of the arm. The next cable follows the bend.
    for (const [height, size] of [[0, 6], [.23, 4], [.48, 2.5], [.73, 2.5], [.98, 3]]) {
      const y = Math.round(height * h);
      c.fillStyle = '#2d343e';
      c.fillRect(0, y, w, size);
      c.fillStyle = '#a4aaaf';
      c.fillRect(0, y, w, size > 3 ? 1.5 : .75);
    }
  }, true);
}

// Each module follows the same offset curve as the collision rail. Roll the top and end edges
// behind the contact face so the blocks never narrow the road.
function wallBlocks(height, { length, radius, scanSize, depth = .45 }) {
  const mesh = strip();
  const corner = radius * (1 - Math.SQRT1_2);
  // Depth, height, vertical texture coordinate and occlusion.
  const shape = [
    [0, -.065, .01, .69],
    [0, height - radius, .94, 1],
    [corner, height - corner, .962, 1],
    [radius, height, .985, 1],
    [depth - radius, height, .61, .98],
    [depth - corner, height - corner, .59, .98],
    [depth, height - radius, .57, .96],
    [depth, -.25, .01, .53],
  ];
  const base = new THREE.Vector3(), outward = new THREE.Vector3(), point = new THREE.Vector3();
  const tint = new THREE.Color();
  let block = 0;
  function row(u, bevel, shade, color) {
    for (const [offset, y, v, light] of shape) {
      const inset = bevel * (1 - 2 * offset / depth);
      point.copy(base).addScaledVector(outward, offset + inset);
      point.y += y - Math.max(0, y) * bevel / height;
      tint.copy(color).multiplyScalar(shade * light);
      const wrap = offset + (offset < depth / 2 ? y : 2 * height - y);
      mesh.vertex(point.x, point.y, point.z, u, scanSize ? .23 + wrap / scanSize : v, tint);
    }
  }
  function add(start, end, side, color, first, last) {
    const count = Math.max(1, Math.round(start.length / length));
    const size = start.length / count;
    // Keep the recess at a join within the clearance of the front wing.
    const bevel = Math.min(radius * .67, size * .15);
    const offsets = [0, .29 * bevel, bevel, size - bevel, size - .29 * bevel, size];
    const inset = [bevel, .29 * bevel, 0, 0, .29 * bevel, bevel];
    for (let i = 0; i < count; i++, block++) {
      const shade = .92 + .06 * Math.sin(7.78 * block);
      for (let j = 0; j < offsets.length; j++) {
        const t = (i + offsets[j] / size) / count;
        base.lerpVectors(start.base, end.base, t);
        outward.lerpVectors(start.normal, end.normal, t).normalize();
        const terminal = (first && i === 0 && j === 0) || (last && i === count - 1 && j === offsets.length - 1);
        // The padding texture contains four panels. The concrete scan uses meters.
        const u = scanSize ? (start.distance + i * size + offsets[j]) / scanSize : (block + offsets[j] / size) / 4;
        row(u, inset[j], shade, color);
        if (j > 0) mesh.connect(shape.length, -side);
        if (terminal) mesh.cap(shape.length, j === 0 ? side : -side);
      }
    }
  }
  return { add, geometry: mesh.geometry };
}

export function wallMaterial(map, bumpScale) {
  // Red stores height and green stores roughness. Blue holds the measured variation in brightness.
  const material = new THREE.MeshStandardMaterial({
    map, bumpMap: map, bumpScale, roughnessMap: map, vertexColors: true, side: THREE.DoubleSide,
  });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      diffuseColor.rgb *= 2. * texture2D(map, vMapUv).b;
    `);
  };
  return material;
}

function coneGeometry() {
  const vertices = [], normals = [], uvs = [], indices = [];
  // The foot has four rounded corners. Keep more segments on the broad part of the barrel.
  // Height, radius, texture coordinate, normal angle above horizontal, segments, corner offset.
  const profile = [
    [-.012, .033, .008, -.18, 16, .139], [.022, .036, .036, .14, 16, .139],
    [.034, .026, .061, 1.26, 16, .139], [.034, .123, .077, 1.57, 16],
    [.044, .114, .094, .22, 24], [.632, .025, .885, .15, 24],
    [.643, .020, .900, .28, 12], [.664, .022, .922, -.03, 12],
    [.674, .020, .934, .92, 12], [.675, .014, .942, 2.12, 12],
    [.587, .021, .994, 3.25, 12]
  ];
  let previous = 0;
  for (const [height, radius, v, tilt, count, corner] of profile) {
    const start = vertices.length / 3;
    for (let i = 0; i <= count; i++) {
      const quadrant = Math.floor(i / 4) * Math.PI / 2;
      const angle = corner ? quadrant + i % 4 * Math.PI / 6 : i / count * 2 * Math.PI + Math.PI / 16;
      const x = Math.sin(angle), z = Math.cos(angle);
      const cx = corner ? corner * Math.sign(Math.sin(quadrant + Math.PI / 4)) : 0;
      const cz = corner ? corner * Math.sign(Math.cos(quadrant + Math.PI / 4)) : 0;
      vertices.push(cx + radius * x, height, cz + radius * z);
      normals.push(x * Math.cos(tilt), Math.sin(tilt), z * Math.cos(tilt));
      uvs.push(.02 + .96 * i / count, v);
    }
    const steps = Math.max(previous, count);
    for (let i = 0; previous && i < steps; i++) {
      const a = start - previous - 1 + Math.round(i * previous / steps);
      const b = start - previous - 1 + Math.round((i + 1) * previous / steps);
      const c = start + Math.round(i * count / steps);
      const d = start + Math.round((i + 1) * count / steps);
      if (a !== b) indices.push(a, b, c);
      if (c !== d) indices.push(b, d, c);
    }
    previous = count;
  }
  // A corner of the foot can extend beyond the edge of a raised apron.
  for (let i = 1; i < 15; i++) indices.push(0, i + 1, i);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

function coneWrap() {
  const random = randomSequence(419);
  return canvasTex(1024, 512, (c, w, h) => {
    const width = w / 4;
    for (const [frame, orange] of ['#ff4216', '#d85827', '#ff5521', '#f64d1d'].entries()) {
      c.save();
      c.translate(frame * width, 0);
      c.beginPath();
      c.rect(0, 0, width, h);
      c.clip();
      c.fillStyle = orange;
      c.fillRect(0, 0, width, h);
      const bands = [[[108, 99], [235, 66]], [[100, 95], [223, 70]], [[120, 88], [247, 63]], []];
      for (const [y, height] of bands[frame]) {
        c.fillStyle = '#aa3917';
        c.fillRect(0, y - 1, width, height + 4);
        c.fillStyle = ['#eeeae3', '#cbc4bb', '#e6e1d8'][frame];
        c.fillRect(0, y, width, height);
        c.fillStyle = '#ff8352';
        c.fillRect(0, y + height + 6, width, 2);
        if (frame !== 1) continue;
        // Flakes of the reflective tape leave the plastic visible at the edge.
        for (let i = 0; i < 5; i++) {
          const x = random() * width, depth = random() * 25 + 4;
          c.fillStyle = orange;
          for (let j = 0; j < depth; j++) {
            const size = (depth - j) * .28 + random() * 4;
            c.fillRect(x + random() * 3 - size / 2, y + height + 2 - j, size, 1.4);
          }
        }
      }
      const wear = [.13, .35, .2, .15][frame];
      for (let i = 0; i < 55; i++) {
        const x = random() * width, y = 50 + random() * 410;
        const slope = random() - .5;
        c.fillStyle = i % 4 ? '#231910' : '#ffdcbc';
        for (let j = 0; j < 28; j++) {
          const dy = (random() - .5) * 36;
          c.globalAlpha = wear * random();
          c.fillRect(x + slope * dy + random() * 10, y + dy, .5 + 2 * random(), .5 + 3 * random());
        }
      }
      c.fillStyle = '#34281e';
      for (let i = 0; i < 2000; i++) {
        c.globalAlpha = wear * random();
        c.fillRect(width * random(), 50 + random() * 407, 1 + 2 * random(), 1.5);
      }
      c.globalAlpha = 1;
      for (const [y, height, color] of [[0, 28, '#341710'], [30, 2, '#ff8752'], [49, 2, '#bb3016'],
        [457, 10, '#c73a18'], [467, 6, '#161719'], [473, 39, '#303032'], [498, 14, '#1c1d20']]) {
        c.fillStyle = color;
        c.fillRect(0, y, width, height);
      }
      c.restore();
    }
  });
}

function courseCones(scene, positions) {
  const geometry = coneGeometry();
  const frames = new Uint8Array(positions.length);
  geometry.setAttribute('coneFrame', new THREE.InstancedBufferAttribute(frames, 1));
  const material = new THREE.MeshStandardMaterial({ map: coneWrap(), roughness: .64 });
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float coneFrame;\n' + shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n  vMapUv.x = (vMapUv.x + coneFrame) * .25;');
  };
  const cones = new THREE.InstancedMesh(geometry, material, positions.length);
  const random = randomSequence(971);
  const matrix = new THREE.Matrix4();
  positions.forEach(([x, y, z], i) => {
    const style = random();
    frames[i] = style < .42 ? 0 : style < .7 ? 1 : style < .90 ? 2 : 3;
    cones.setMatrixAt(i, matrix.makeRotationY(random() * 2 * Math.PI).setPosition(x, y, z));
  });
  cones.name = 'Course cones';
  cones.castShadow = cones.receiveShadow = true;
  scene.add(cones);
}

function barrierSections(t, side, wallAt, trackId) {
  const outside = i => -side * t.K[(i + t.N) % t.N] > 1 / 70;
  const sections = t.edges.samples[side].map(k => {
    const pitSide = t.pit?.side === side;
    const open = pitSide && t.pit.open[k];
    const start = pitSide ? !!t.pit.separator[k] : Math.min(k, t.N - k) * t.ds < 72;
    let fence = start;
    for (let i = k - 4; !fence && i <= k + 4; i++) fence = outside(i);
    const normal = new THREE.Vector3(side * t.NX[k], 0, -side * t.NY[k]);
    const width = wallAt(k, side);
    const base = new THREE.Vector3(t.X[k], t.H[k], -t.Y[k]).addScaledVector(normal, width);
    return { k, start, open, wall: open || start || outside(k), fence: !open && trackId !== 'michigan' && fence, base, normal, width };
  });
  let distance = 0;
  for (let i = 0; i < sections.length; i++) {
    const a = sections[i], b = sections[(i + 1) % sections.length];
    // Two adjacent turns can leave one open panel between their fences.
    if (!a.open && b.fence && sections[(i + sections.length - 1) % sections.length].fence) a.fence = true;
    a.distance = distance;
    a.length = a.base.distanceTo(b.base);
    distance += a.length;
  }
  // A folded steel panel cannot turn a square corner. Wrap both sides of a hairpin tip in padding.
  for (let i = 0; i < sections.length; i++) {
    const a = sections[(i + sections.length - 1) % sections.length];
    const b = sections[i], c = sections[(i + 1) % sections.length];
    // End the wire before a pit gate. On a tight return, two anchor posts
    // need 33 cm of setback and 7 cm of clearance each.
    if (t.pit && (a.open || c.open || b.length < 2 * (.33 + .07))) b.fence = false;
    const dx = (b.base.x - a.base.x) / a.length, dz = (b.base.z - a.base.z) / a.length;
    const ex = (c.base.x - b.base.x) / b.length, ez = (c.base.z - b.base.z) / b.length;
    if (dx * ex + dz * ez > .15 || side * (dx * ez - dz * ex) >= 0) continue;
    a.wall = b.wall = true;
    if (t.pit) a.fence = b.fence = false;
    b.normal.set(side * (dz + ez), 0, -side * (dx + ex)).normalize();
  }
  return { sections, repeats: Math.round(distance / 4) / distance };
}

// The outside rail can be much longer than the centerline. Space the posts along each
// continuous run and put a full-height post at both ends of the wire.
function barrierSupports(sections, railHeight, posts) {
  const up = new THREE.Vector3(0, 1, 0), beam = new THREE.Object3D();
  function support(a, b, width) {
    const axis = b.clone().sub(a);
    beam.position.lerpVectors(a, b, .5);
    beam.scale.set(width, axis.length(), width);
    beam.quaternion.setFromUnitVectors(up, axis.normalize());
    beam.updateMatrix();
    posts.push(beam.matrix.clone());
  }

  const count = sections.length;
  const at = i => sections[i % count];
  const first = sections.findIndex((a, i) => a.fence && !at(i + count - 1).fence);
  const closed = first < 0;
  const start = Math.max(0, first);
  for (let i = start; i < start + count;) {
    const fence = at(i).fence;
    let end = i, length = 0;
    while (end < start + count && at(end).fence === fence) length += at(end++).length;
    const bays = Math.ceil(length / 4.2);
    // The fence supplies both end posts for the adjacent bare rail.
    const firstPost = closed || fence ? 0 : 1;
    const lastPost = !closed && fence ? bays : bays - 1;
    let offset = 0, previous;
    for (let n = firstPost; n <= lastPost; n++) {
      const distance = length * n / bays;
      while (i + 1 < end && offset + at(i).length < distance) offset += at(i++).length;
      const a = at(i), b = at(i + 1);
      if (!fence && a.wall) continue;
      const u = (distance - offset) / a.length;
      const base = a.base.clone().lerp(b.base, u);
      const normal = a.normal.clone().lerp(b.normal, u);
      const point = (d, h) => base.clone().addScaledVector(normal, d).setY(base.y + h);
      if (!fence) {
        support(point(.122, -.12), point(.122, railHeight - .006), .095);
        continue;
      }
      const anchor = !closed && (n === 0 || n === bays);
      support(point(.33, -.12), point(.33, 3.14), anchor ? .14 : .095);
      support(point(.33, 3.1), point(-.18, 3.75), anchor ? .10 : .072);
      if (!a.wall) support(point(.055, .64), point(.33, .64), .055);
      if (!closed && n === 1) support(previous.top, point(.33, 1.02), .062);
      if (!closed && n === bays) support(previous.foot, point(.33, 3.02), .062);
      previous = { top: point(.33, 3.02), foot: point(.33, 1.02) };
    }
    i = end;
  }
}

// Keep the rail within 1 cm of the boundary. A straight can use one span for several panels.
function railSpan(sections, start) {
  const a = sections[start], point = new THREE.Vector3();
  let end = start + 1;
  while (end + 1 < sections.length && !sections[end].wall) {
    const b = sections[end + 1], length = b.distance - a.distance;
    if (length > 24) break;
    for (let i = start + 1; i <= end; i++) {
      const p = sections[i];
      point.lerpVectors(a.base, b.base, (p.distance - a.distance) / length);
      if (point.distanceToSquared(p.base) > .0001) return end;
    }
    end++;
  }
  return end;
}

function steelRails(rails, sections, repeats, track, side, height) {
  // Each of the three steel panels has two folds. Its crests touch the collision boundary.
  const fold = (height - .08) / 6;
  const profile = [[0, .058, 0]];
  for (let j = 0; j < 6; j++) {
    for (const [v, depth, slope] of [[.10, .053, -.73], [.39, 0, -.53], [.61, 0, .53], [.90, .053, .73], [1, .058, 0]]) {
      profile.push([(j + v) / 6, depth, slope * .14 / fold]);
    }
  }
  const tangent = new THREE.Vector3(), normal = new THREE.Vector3(), tint = new THREE.Color();
  function edge(index) {
    const { k, width, distance } = sections[index];
    const previous = sections[(index + sections.length - 1) % sections.length];
    const next = sections[(index + 1) % sections.length];
    tangent.subVectors(next.base, previous.base);
    tangent.multiplyScalar(1 / Math.max(.001, Math.hypot(tangent.x, tangent.z)));
    const u = distance * repeats;
    const shade = .91 + .06 * Math.sin(k * .39);
    for (const [v, depth, slope] of profile) {
      // A shared tangent keeps the highlights continuous across panel joints and changes of grade.
      normal.set(-side * tangent.z - slope * tangent.y * tangent.x, slope,
        side * tangent.x - slope * tangent.y * tangent.z).normalize();
      rails.point(track, k, (width + depth) * side, mix(.08, height, v), u, v,
        tint.setScalar(shade * (.79 + .21 * v)), normal);
    }
    normal.set(-tangent.y * tangent.x, 1, -tangent.y * tangent.z).normalize();
    rails.point(track, k, (width + .141) * side, height, u, .92, tint.setScalar(shade), normal);
  }
  for (let i = 0; i < sections.length;) {
    if (sections[i].wall) { i++; continue; }
    const end = railSpan(sections, i);
    // Each span starts at the last row of the previous span unless a wall divides them.
    if (i === 0 || sections[i - 1].wall) edge(i);
    edge(end % sections.length);
    rails.connect(profile.length + 1, -side);
    i = end;
  }
}

function laneWalls(track, concrete, wall, sill) {
  for (const { side, points } of track.pit.boundaries) {
    const panels = points.map((p, i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
      const normal = new THREE.Vector3(a.y - b.y, 0, a.x - b.x).normalize().multiplyScalar(side);
      return { base: new THREE.Vector3(p.x, p.h, -p.y), normal };
    });
    let distance = 0;
    for (let i = 0; i + 1 < panels.length; i++) {
      const a = panels[i], b = panels[i + 1];
      a.length = a.base.distanceTo(b.base);
      a.distance = distance;
      const low = points[i].apron && points[i + 1].apron;
      const start = i === 0 || points[i].apron !== points[i - 1].apron || points[i].apron !== points[i + 1].apron;
      const end = i === panels.length - 2 || points[i].apron !== points[i + 1].apron || points[i + 1].apron !== points[i + 2].apron;
      (low ? sill : wall).add(a, b, side, concrete, start, end);
      distance += a.length;
    }
  }
}

function barriers({ scene, track: t, trackId, wallAt, halfWidth, kerbWidth, surfaces }) {
  const rails = strip(), fences = strip(), posts = [], cones = [];
  const colors = finish[trackId].curb.map(color => new THREE.Color(color));
  const concrete = new THREE.Color('#bec0be');
  const scale = trackId === 'michigan' ? .78 : 1, h = .91 * scale;
  const pit = wallBlocks(h, { length: 2, radius: .017, scanSize: 1.805 });
  const impact = wallBlocks(h, { length: 1, radius: .045, depth: .45 * scale });
  const wallColor = panel => panel.start ? concrete : colors[Math.floor(panel.k / 2) % colors.length];
  for (const side of [-1, 1]) {
    const { sections, repeats } = barrierSections(t, side, wallAt, trackId);
    barrierSupports(sections, h, posts);
    steelRails(rails, sections, repeats, t, side, h);
    for (let q = 0; q < sections.length; q++) {
      const panel = sections[q], previous = sections[(q + sections.length - 1) % sections.length];
      if (panel.open) continue;
      const { k, start, fence, wall, distance, length } = panel;
      const next = sections[(q + 1) % sections.length];
      if (trackId === 'michigan' && k % (t.kerb[k] ? 3 : 5) === 0) {
        const d = side * (halfWidth + kerbWidth + .43);
        cones.push([t.X[k] + d * t.NX[k], t.H[k] + (t.kerb[k] ? .013 : -.007), -(t.Y[k] + d * t.NY[k])]);
      }
      if (wall) {
        const blocks = start ? pit : impact;
        blocks.add(panel, next, side, wallColor(panel), !previous.wall || previous.start !== start, !next.wall || next.start !== start);
      }
      if (!fence) continue;
      for (const [i, u] of [[k, distance * repeats], [next.k, (distance + length) * repeats]]) {
        const d = wallAt(i, side);
        fences.point(t, i, (d + .33) * side, h - .02, u, 0);
        fences.point(t, i, (d + .33) * side, 3.1, u, .77);
        fences.point(t, i, (d - .18) * side, 3.75, u, 1);
      }
      fences.connect(3, -side);
    }
  }
  if (t.pit) {
    const sill = wallBlocks(.16, { length: 2, radius: .015, scanSize: 1.805, depth: .26 });
    laneWalls(t, concrete, pit, sill);
    add('Pit curb', sill, wallMaterial(surfaces.concrete, .0023), true);
  }
  function add(name, buffer, material, shadow) {
    const mesh = new THREE.Mesh(buffer.geometry(), material);
    mesh.name = name;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  // One texture stores relief, roughness, and metalness in the red, green, and blue channels.
  add('Guardrail', rails, new THREE.MeshStandardMaterial({
    map: surfaces.rail, bumpMap: surfaces.zinc, bumpScale: .009, roughnessMap: surfaces.zinc,
    metalnessMap: surfaces.zinc, metalness: 1, vertexColors: true, side: THREE.DoubleSide,
  }), true);
  add('Impact', impact, wallMaterial(surfaces.padding, .012), true);
  add('Pit wall', pit, wallMaterial(surfaces.concrete, .0023), true);
  if (trackId !== 'michigan') {
    const wire = new THREE.MeshBasicMaterial({ map: catchFence(), transparent: true, side: THREE.DoubleSide, depthWrite: false });
    wire.forceSinglePass = true;
    add('Fence', fences, wire, false);
  }
  if (cones.length) courseCones(scene, cones);
  const post = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial({ color: 0x555c63 }), posts.length);
  post.name = 'Fence posts';
  posts.forEach((matrix, i) => post.setMatrixAt(i, matrix));
  post.castShadow = true;
  scene.add(post);
}

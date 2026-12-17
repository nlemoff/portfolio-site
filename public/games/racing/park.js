import * as THREE from '../vendor/three.module.min.js';
import { randomSequence } from './graphics.js';
import { updateIndexedNormals } from './geometry.js';

// Dimensions in meters. The three arches end beside the circuit at the Old Hairpin.
const pitch = 6.84, radius = 2.8, spring = 1.6, depth = 2.1, end = 11.2;
const course = .32, parapet = 5.12, coping = 6.4;

function stonework(map, ground) {
  // One draw covers all the masonry. Allocate the usual span without temporary arrays of doubles.
  const capacity = 40960;
  let positions = new Float32Array(capacity * 3), colors = new Float32Array(positions.length);
  let uv = new Float32Array(capacity * 2), count = 0;
  function grow(data) {
    const copy = new Float32Array(2 * data.length);
    copy.set(data);
    return copy;
  }
  const random = randomSequence(1834);
  const stone = [1.2, 1.28, 1.67], brick = [1.04, .96, 1.06], mortar = [.49, .59, .78];
  const distance = (a, b) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
  const foot = Array.from({ length: 35 }, (_, i) => ground(i - 12, 0));
  function vertex(p, tint, light, u, v) {
    // Moisture darkens the stones at the foot of the wall.
    const moss = THREE.MathUtils.clamp(1 - (p[1] - foot[Math.round(p[0] + 12)]) * 1.4, 0, 1);
    const shade = light * (p[3] ?? 1) * (1 - .47 * moss);
    positions[3 * count] = p[0];
    positions[3 * count + 1] = p[1];
    positions[3 * count + 2] = p[2];
    colors[3 * count] = tint[0] * shade * (1 - .28 * moss);
    colors[3 * count + 1] = tint[1] * shade;
    colors[3 * count + 2] = tint[2] * shade * (1 - .19 * moss);
    uv[2 * count] = u;
    uv[2 * count + 1] = v;
    count++;
  }
  function face(a, b, c, d, color, light) {
    if (3 * count === positions.length) {
      positions = grow(positions);
      colors = grow(colors);
      uv = grow(uv);
    }
    // Each block samples a different part of a two-meter stone scan.
    const u = random(), v = random(), right = u + distance(a, b) / 2, top = v + distance(a, d) / 2;
    vertex(a, color, light, u, v);
    vertex(b, color, light, right, v);
    vertex(c, color, light, right, top);
    vertex(d, color, light, u, top);
  }
  function courseFace(a, b, c, d, light) {
    const width = Math.max(distance(a, b), distance(c, d));
    const count = Math.ceil(width / (1.02 + .3 * random()));
    const joint = .017 / width;
    const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    const topLeft = mix(a, d, .93), topRight = mix(b, c, .93);
    face(topLeft, topRight, c, d, mortar, light);
    let left = a, top = topLeft;
    for (let i = 1; i <= count; i++) {
      const f = i === count ? 1 : (i + .56 * (random() - .5)) / count;
      const right = mix(a, b, f), upper = mix(topLeft, topRight, f);
      const lip = mix(a, b, f - joint), upperLip = mix(topLeft, topRight, f - joint);
      const tone = random() < .16 ? brick : stone;
      face(left, lip, upperLip, top, tone, light * (.72 + .45 * random()));
      face(lip, right, upper, upperLip, mortar, light);
      left = right;
      top = upper;
    }
  }
  function mesh() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, count * 3), 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors.subarray(0, count * 3), 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv.subarray(0, count * 2), 2));
    const Index = count > 65535 ? Uint32Array : Uint16Array;
    const indices = new Index(count / 4 * 6);
    for (let i = 0, j = 0; i < count; i += 4) {
      indices[j++] = i;
      indices[j++] = i + 1;
      indices[j++] = i + 2;
      indices[j++] = i;
      indices[j++] = i + 2;
      indices[j++] = i + 3;
    }
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    updateIndexedNormals(geometry);
    const material = new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide });
    const result = new THREE.Mesh(geometry, material);
    result.castShadow = result.receiveShadow = true;
    return result;
  }
  return { face, courseFace, stone, brick, mortar, random, mesh };
}

function vault({ face, stone, mortar, brick, random }, center, base) {
  // Shade the barrel between its two openings. The arch ring projects beyond both walls.
  const tunnel = [[-depth - .07, .87], [-depth + .36, .53], [0, .22], [depth - .36, .53], [depth + .07, .87]];
  function soffit(x, y, u, v, color) {
    for (let i = 1; i < tunnel.length; i++) {
      const [z, a] = tunnel[i - 1], [w, b] = tunnel[i];
      face([x, y, z, a], [u, v, z, a], [u, v, w, b], [x, y, w, b], color, .85);
    }
  }
  for (const x of [center - radius, center + radius]) {
    for (let y = base; y < spring - .001; y += course) soffit(x, y, x, y + course, stone);
  }
  const blocks = 37;
  function point(angle, r, z) {
    return [center + Math.cos(angle) * r, spring + Math.sin(angle) * r, z];
  }
  for (let i = 0; i < blocks; i++) {
    const r = i === (blocks - 1) / 2 ? 3.36 : 3.25;
    const tint = random() < .36 ? brick : stone, light = .62 + random() * .49;
    const start = i * Math.PI / blocks, finish = (i + 1) * Math.PI / blocks;
    const angles = [start, (start + finish) / 2, finish - .006, finish];
    for (let j = 1; j < angles.length; j++) {
      const a = angles[j - 1], b = angles[j], tone = j === 3 ? mortar : tint;
      const p = point(a, radius, 0), q = point(b, radius, 0);
      soffit(p[0], p[1], q[0], q[1], tone);
      for (const side of [-1, 1]) {
        const z = side * (depth + .07);
        face(point(a, radius, z), point(b, radius, z), point(b, r, z), point(a, r, z), tone, light);
        face(point(a, r, z), point(b, r, z), point(b, r, side * depth), point(a, r, side * depth), stone, .89);
      }
    }
  }
}

function elevation({ face, courseFace, stone, mortar }, side, base) {
  const z = side * depth;
  // The projecting ring covers the chord between two successive courses.
  const opening = y => Math.sqrt(Math.max(0, 3.2 ** 2 - (y - spring) ** 2));
  for (let row = Math.round((base - spring) / course); row < 15; row++) {
    const y = spring + row * course, top = y + course;
    const shade = row >= 11 ? .6 : row === 10 ? .52 : .98;
    const a = row < 0 ? radius : opening(y), b = row < 0 ? radius : opening(top);
    let x = -end, u = -end;
    if (row < 10) {
      for (const center of [-pitch, 0, pitch]) {
        courseFace([x, y, z], [center - a, y, z], [center - b, top, z], [u, top, z], shade);
        x = center + a;
        u = center + b;
      }
    }
    courseFace([x, y, z], [end, y, z], [end, top, z], [u, top, z], shade);
  }
  // Carry both moldings around the pointed cutwaters.
  const outline = [-end];
  for (const x of [-pitch / 2, pitch / 2]) outline.push(x - .58, x, x + .58);
  outline.push(end);
  function edge(i, y, offset) {
    const projection = (i === 2 || i === 5) && offset >= 0 ? .84 : 0;
    return [outline[i], y, z + side * (projection + offset)];
  }
  for (let i = 1; i < outline.length; i++) {
    function strip(y, h, begin, finish, tone, light) {
      face(edge(i - 1, y, begin), edge(i, y, begin), edge(i, h, finish), edge(i - 1, h, finish), tone, light);
    }
    if (i !== 1 && i !== 4 && i !== 7) {
      for (let y = base; y < coping - .001; y += course) {
        courseFace(edge(i - 1, y, 0), edge(i, y, 0), edge(i, y + course, 0), edge(i - 1, y + course, 0), .8);
      }
    }
    strip(4.86, 4.92, 0, .16, mortar, .85);
    strip(4.92, 5.04, .16, .16, stone, .75);
    strip(5.04, parapet, .16, 0, stone, 1);
    strip(6.31, coping, 0, .14, mortar, .8);
    strip(coping, 6.51, .14, .14, stone, 1);
    strip(6.51, 6.57, .14, 0, stone, 1);
    strip(6.57, 6.57, 0, -.56, stone, .86);
    strip(6.57, parapet, -.56, -.56, stone, .52);
  }
}

// The date faces the approach to the middle arch.
function tablet({ face, stone }) {
  const z = -depth - .055;
  const left = -.59, right = .59, bottom = 5.53, top = 5.99;
  const corners = [[left, bottom, z], [right, bottom, z], [right, top, z], [left, top, z]];
  face(...corners, stone, 1.04);
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    face(a, b, [b[0] * 1.06, b[1], -depth], [a[0] * 1.06, a[1], -depth], stone, .72);
  }
  const groove = [.18, .2, .24];
  const glyphs = [
    [[1, 3], [2, 4], [2, 0]],
    [[1, 2], [0, 2.6], [0, 3.5], [1, 4], [2, 3.5], [2, 2.6], [1, 2], [0, 1.4], [0, .5], [1, 0], [2, .5], [2, 1.4], [1, 2]],
    [[0, 3.5], [1, 4], [2, 3.5], [2, 2.6], [1, 2], [2, 1.4], [2, .5], [1, 0], [0, .5]],
    [[2, 0], [2, 4], [0, 1.3], [2.5, 1.3]],
  ];
  for (const [digit, path] of glyphs.entries()) {
    const x = (digit - 1.5) * .24;
    for (let j = 1; j < path.length; j++) {
      const [a, b] = path[j - 1], [c, d] = path[j];
      const angle = Math.atan2(d - b, c - a);
      const point = (u, v, w) => [-x - (u - 1) * .066 + w * Math.sin(angle), 5.62 + v * .066 + w * Math.cos(angle), z - .012];
      face(point(a, b, -.014), point(c, d, -.014), point(c, d, .014), point(a, b, .014), groove, 1);
    }
  }
}

// The wing walls spread into the hillside and end at two tapered piers.
function wing(i, y, side, lip = 0) {
  const angle = i * .096;
  return [end + 8 * Math.sin(angle), y, side * (depth + 8 * (1 - Math.cos(angle)) + lip)];
}

function pier({ face, courseFace, stone }, side) {
  const [x, , z] = wing(11, 0, side, -.28);
  for (let i = 0; i < 4; i++) {
    function corner(n, height, r = .58 + (coping - height) * .056) {
      return [x + (n % 4 < 2 ? r : -r), height, z + (n === 1 || n === 2 ? r : -r)];
    }
    for (let row = 0; row < 20; row++) {
      const y = row * course;
      courseFace(corner(i, y), corner(i + 1, y), corner(i + 1, y + course), corner(i, y + course), .79);
    }
    face(corner(i, coping, .58), corner(i + 1, coping, .58), corner(i + 1, 6.48, .73), corner(i, 6.48, .73), stone, .56);
    face(corner(i, 6.48, .73), corner(i + 1, 6.48, .73), corner(i + 1, 6.65, .73), corner(i, 6.65, .73), stone, .78);
  }
  face([x - .73, 6.65, z - .73], [x + .73, 6.65, z - .73], [x + .73, 6.65, z + .73], [x - .73, 6.65, z + .73], stone, .94);
}

// The earth bank slopes from the two end piers down to the park.
function bank({ face, stone }, ground) {
  const [start, , edge] = wing(11, 0, 1, -.28);
  const grass = [.27, .63, .24], run = 4.2;
  let previous;
  for (let row = 0; row <= 8; row++) {
    const t = row / 8, x = start + run * t, width = edge + 3.2 * t;
    const left = ground(x, -width), center = ground(x, 0), right = ground(x, width);
    const points = Array.from({ length: 17 }, (_, i) => {
      const s = (i - 8) / 8;
      const side = THREE.MathUtils.smoothstep(Math.abs(s), .66, 1);
      const floor = THREE.MathUtils.lerp(center, s < 0 ? left : right, Math.abs(s));
      const y = THREE.MathUtils.lerp(parapet - .12, floor - .36, t + side * (1 - t));
      return [x, y, s * width, .98 - .36 * side];
    });
    if (row) {
      for (let i = 1; i < points.length; i++) {
        face(previous[i - 1], previous[i], points[i], points[i - 1], grass, .91);
      }
    }
    previous = points;
  }
  const floor = Math.min(ground(start + run, -1), ground(start + run, 1)) - .08;
  const steps = 20, rise = (parapet - floor) / steps;
  for (let i = 0; i < steps; i++) {
    const x = start + run * i / steps, next = x + run / steps, y = parapet - i * rise;
    face([x, y, -1], [x, y, 1], [next, y, 1], [next, y, -1], stone, .87);
    face([next, y, -1], [next, y, 1], [next, y - rise, 1], [next, y - rise, -1], stone, .49);
    for (const z of [-1, 1]) {
      face([x, y, z], [next, y, z], [next, y - .7, z], [x, y - .7, z], stone, .6);
    }
  }
}

// The far abutment flares into the bank. The cut end faces the track.
function abutments(work, box, base) {
  const { face, courseFace, stone, mortar } = work;
  const inner = depth - .56;
  for (let y = base; y < parapet - .001; y += course) {
    courseFace([-end, y, -depth], [-end, y, depth], [-end, y + course, depth], [-end, y + course, -depth], .73);
  }
  face([-end, parapet, -inner], [end, parapet, -inner], [end, parapet, inner], [-end, parapet, inner], mortar, .9);
  // An iron railing closes the path at the missing span.
  for (let i = -7; i <= 7; i++) box(0x31322c, [-end + .16, 5.76, i * .208], [.036, 1.29, .036]);
  for (const y of [5.26, 6.32]) box(0x383832, [-end + .16, y, 0], [.06, .065, 3.21]);
  for (const side of [-1, 1]) {
    const z = side * (depth + .025);
    face([-end, parapet, side * inner], [-end, parapet, z], [-end, 6.57, z], [-end, 6.57, side * inner], stone, .8);
    for (let j = -4; j <= 6; j++) {
      const y = j * .53;
      face([-end, y, z], [-end + .61, y + .6, z], [-end + .61, y + 1.13, z], [-end, y + .53, z],
        j % 2 ? [1.96, .196, .25] : [1.92, 2.64, 4.8], .91);
    }
    box(0x7f827b, [-end - .03, 1.53, z], [.09, 7.06, .09]);

    for (let i = 0; i < 11; i++) {
      const point = (y, lip) => wing(i, y, side, lip);
      const next = (y, lip) => wing(i + 1, y, side, lip);
      for (let y = 0; y < coping - .001; y += course) {
        courseFace(point(y), next(y), next(y + course), point(y + course), y < parapet ? .77 : .62);
      }
      face(point(coping), next(coping), next(6.57, .12), point(6.57, .12), stone, .91);
      face(point(6.57, .12), next(6.57, .12), next(6.57, -.56), point(6.57, -.56), stone, 1);
      face(point(6.57, -.56), next(6.57, -.56), next(parapet, -.56), point(parapet, -.56), stone, .48);
      face(point(parapet, -.56), next(parapet, -.56), [next(0)[0], parapet, 0], [point(0)[0], parapet, 0], mortar, .9);
    }
    pier(work, side);
  }
  const [x, , edge] = wing(11, 0, 1, -.28);
  for (let i = 0; i < 16; i++) {
    const y = i * course;
    courseFace([x, y, -edge], [x, y, edge], [x, y + course, edge], [x, y + course, -edge], .76);
  }
}

function ivy({ face, random }) {
  const green = [.17, .43, .08];
  for (let i = 0; i < 36; i++) {
    const root = 9.7 + 7.1 * random(), length = .36 + random() * (1.65 + 1.5 * Math.cos(root * 2.7));
    const wall = x => -depth - 8 + Math.sqrt(64 - Math.max(0, x - end) ** 2);
    let last = [root, 6.56, wall(root) + .09];
    for (let v = 0; v < length; v += .09) {
      const x = root + .28 * (random() - .5) + .18 * Math.sin(v * 3), y = 6.66 - v;
      const z = wall(x) - .17 - random() * .1, size = .064 + .079 * random();
      const a = [x, y, z], b = [x + .14 * (random() - .5), y - 1.65 * size, z - .06];
      face(last, [last[0] + .018, last[1], last[2]], [x + .018, y, z], a, green, .43);
      last = a;
      for (const side of [-1, 1]) {
        const lobe = [x + side * size, y - .37 * size, z - random() * .14];
        face(a, lobe, [x + side * .72 * size, y - size, z - .09], b, green, .32 + 1.3 * random());
      }
    }
  }
}

export function parkBridge({ group, ground, box }, masonry) {
  group.name = 'Starkey’s Bridge';
  const work = stonework(masonry, ground);
  const floor = Math.min(ground(-end, -depth), ground(-end, depth), ground(0, 0));
  const base = Math.floor(floor / course) * course - course;
  for (const x of [-pitch, 0, pitch]) vault(work, x, base);
  for (const side of [-1, 1]) elevation(work, side, base);
  abutments(work, box, base);
  ivy(work);
  tablet(work);
  bank(work, ground);
  group.add(work.mesh());
}

// The cloth dips between the ribs. All three covers share one mesh.
function parasols({ group, ground, box, beam }) {
  const positions = [], colors = [], indices = [];
  const tint = new THREE.Color();
  const ribs = 10, steps = 8;
  for (const [x, z, radius, color] of [[-17, -2.2, 1.63, 0xa31d30], [-5, -2.8, 1.48, 0x235281], [13, -2.1, 1.71, 0x264e4d]]) {
    const base = ground(x, z), peak = base + 2.86;
    box(0xc8c7bd, [x, base + 1.36, z], [.055, 3.14, .055]);
    for (let panel = 0; panel < ribs; panel++) {
      const angle = panel * Math.PI * 2 / ribs + x;
      const dx = radius * Math.cos(angle), dz = radius * Math.sin(angle);
      beam(0xa3a39b, [x, peak - .43, z], [x + dx * .76, peak - .323, z + dz * .76], .025);
      for (let j = 0; j <= steps; j++) {
        const u = j / steps, theta = angle + u * Math.PI * 2 / ribs;
        const fold = 4 * u * (1 - u);
        for (let i = 0; i <= steps; i++) {
          // The last strip hangs below the rim. The pole covers the inner ring.
          const t = Math.max(.014, Math.min(1, i / (steps - 1)));
          const hem = i === steps;
          const r = radius * t * (1 - .038 * fold) + (hem ? .009 : 0);
          const drop = .16 * t + .34 * t * t + .044 * t * fold + (hem ? .104 + .053 * fold : 0);
          const k = positions.length / 3;
          positions.push(x + r * Math.cos(theta), peak - drop, z + r * Math.sin(theta));
          tint.setHex(panel % 2 ? 0xf6efdd : color).multiplyScalar((hem ? .58 : 1) - .11 * fold);
          colors.push(tint.r, tint.g, tint.b);
          if (j && i) {
            const a = k - steps - 2;
            indices.push(a, k - 1, k, a, k, a + 1);
          }
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  updateIndexedNormals(geometry);
  const fabric = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  fabric.name = 'Spectator parasols';
  fabric.castShadow = fabric.receiveShadow = true;
  group.add(fabric);
}

export function viewingBank(parts) {
  const { group, ground, box, beam } = parts;
  group.name = 'Donington viewing bank';
  const random = randomSequence(191);
  const places = [];
  for (let x = -24; x <= 24; x += 2) {
    const y = ground(x, 1.8);
    box(0x887559, [x, y + .44, 1.8], [.115, 1.43, .115]);
    if (x === 24) break;
    const next = ground(x + 2, 1.8);
    for (const h of [.46, 1.05]) {
      beam(0xa18b6a, [x, y + h, 1.87], [x + 2, next + h, 1.87], .089);
      box(0x454641, [x, y + h, 1.92], [.047, .047, .018]);
    }
    if (random() < .21) continue;
    for (const dx of [.5, 1.5]) {
      const u = x + dx + (random() - .5) * .12, z = .59 + random() * .4;
      places.push([u, ground(u, z) - .025, z]);
    }
  }
  group.userData.places = places;
  parasols(parts);
}

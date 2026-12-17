import * as THREE from '../vendor/three.module.min.js';
import { randomSequence } from './graphics.js';

// The Formula Student course occupies the infield. The outer stand follows a shallow oval bend.
const radius = 510, centerZ = 322, bayAngle = .042;
const halfWidth = depth => (radius + depth) * Math.tan(bayAngle / 2);
const lower = { halfBays: 17, front: 0, height: 2.8, rows: 26, rise: .43 };
const upper = { halfBays: 14, front: 23, height: 16.3, rows: 28, rise: .52 };
const tread = .8;
const backFraction = 6 / 8;

// Filter the light and shade on the seat backs as an image. Thin geometric stripes shimmer at speed.
function bleachers() {
  const width = 480, height = upper.rows * 8;
  const pixels = new Uint8Array(width * height * 4);
  const random = randomSequence(271);
  const trim = [0x456080, 0x698299, 0x8193a3, 0xb5bec6, 0xc7cdd0, 0x9a9590];
  for (let row = 0; row < upper.rows; row++) {
    const band = row < 5 || (row >= 13 && row < 18);
    for (let seat = 0; seat < 40; seat++) {
      const aisle = seat >= 18 && seat < 22;
      const base = band ? 0 : 2;
      const seatColor = trim[base + Math.floor(random() * 4)];
      const wear = .92 + .08 * random();
      for (let y = 0; y < 8; y++) for (let x = 0; x < 12; x++) {
        const i = 4 * ((8 * row + y) * width + seat * 12 + x);
        const edge = Math.min(x, 11 - x);
        // The rolled lip catches the light above the recessed seat pan.
        const gap = edge === 0 || (edge === 1 && y === 5);
        let paint = seatColor, light = gap ? .25 : (.51 + .075 * y + .019 * edge) * wear;
        if (aisle || y >= 6) {
          paint = aisle ? 0xc9c1af : 0xa4acb2;
          light = aisle ? (y < 2 ? .49 : .95) : (y === 6 ? .72 : .37);
        }
        pixels[i] = (paint >> 16) * light;
        pixels[i + 1] = (paint >> 8 & 255) * light;
        pixels[i + 2] = (paint & 255) * light;
        pixels[i + 3] = 255;
      }
    }
  }
  const map = new THREE.DataTexture(pixels, width, height);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return new THREE.MeshLambertMaterial({ map });
}

// The risers fan out toward the rear. Adjacent bays share the same ends at every level.
function deck({ front, height, rows, rise }) {
  const positions = [], uv = [], indices = [];
  function strip(y, d, top, back, startRow, endRow) {
    const start = positions.length / 3;
    const a = halfWidth(d), b = halfWidth(back);
    positions.push(-a, y, -d, a, y, -d, b, top, -back, -b, top, -back);
    const v = startRow / upper.rows, w = endRow / upper.rows;
    uv.push(0, v, 1, v, 1, w, 0, w);
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  for (let i = 0; i < rows; i++) {
    const y = height + i * rise, d = front + i * tread;
    strip(y, d, y + rise, d, i, i + backFraction);
    strip(y + rise, d, y + rise, d + tread, i + backFraction, i + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function instances(group, name, geometry, material, parts) {
  const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
  const palette = new Map();
  mesh.name = name;
  parts.forEach(({ matrix, color }, i) => {
    mesh.setMatrixAt(i, matrix);
    if (!palette.has(color)) palette.set(color, new THREE.Color(color));
    mesh.setColorAt(i, palette.get(color));
  });
  group.add(mesh);
}

export function buildSpeedway({ scene, land }, clearings) {
  const group = new THREE.Group();
  group.name = 'Infield speedway';
  scene.add(group);
  const frame = [], windows = [], bottom = [], top = [];
  const steel = 0x555d62, silver = 0xb1b7bd, concrete = 0x8d8a82, white = 0xe4e3dc;
  const base = new THREE.Matrix4(), size = new THREE.Vector3(), angles = new THREE.Euler();

  // Each bay has its own tangent. Depth increases toward the back of the grandstand.
  function placement(x, y, depth, width, height, length, tilt = 0, roll = 0) {
    const matrix = new THREE.Matrix4();
    if (tilt || roll) matrix.makeRotationFromEuler(angles.set(tilt, 0, roll)).scale(size.set(width, height, length));
    else matrix.makeScale(width, height, length);
    return matrix.setPosition(x, y, -depth).premultiply(base);
  }
  function box(color, ...dimensions) {
    frame.push({ color, matrix: placement(...dimensions) });
  }
  function tier(spec, color, list, bay) {
    const { front, height, rise, rows } = spec;
    list.push({ matrix: base.clone(), color });
    const run = rows * tread, climb = rows * rise;
    const tilt = Math.atan2(climb, run), length = Math.hypot(run, climb);
    const mid = front + run / 2, y = height + climb / 2;
    const back = front + run, end = height + climb;
    const footing = new THREE.Vector3(-halfWidth(back), 0, -back).applyMatrix4(base);
    const ground = land.groundHeight(footing.x, -footing.z);
    box(steel, 0, y - .38, mid, halfWidth(mid) * 2, .52, length, tilt);
    box(silver, 0, y + 1.36, mid, .105, .105, length, tilt);
    for (const t of [.07, .5, .93]) {
      box(silver, 0, height + t * climb + .86, front + run * t, .098, 1.03, .098);
    }
    // Recessed tunnel with a shaded opening and a concrete lintel.
    const sill = height + 7 * rise, entrance = front + 7 * tread - .14;
    box(steel, 0, sill + 1.23, entrance + 1.82, 3.31, 2.46, 3.64);
    box(0x131b22, 0, sill + 1.13, entrance - .05, 2.9, 2.14, .14);
    box(white, 0, sill + 2.48, entrance + 1.66, 3.48, .26, 3.8);
    const span = halfWidth(back) * 2;
    box(steel, 0, end + .24, back, span, .56, .18);
    box(silver, 0, end + 1.13, back, span, .105, .11);
    const tower = end - ground;
    box(steel, -span / 2, ground + tower / 2, back, .47, tower + .6, .47);
    if (bay === spec.halfBays) box(steel, span / 2, ground + tower / 2, back, .47, tower + .6, .47);
    for (const side of [-1, 1]) {
      box(steel, side * 7.5, y - 1, mid, .42, .85, length, tilt);
      box(silver, side * 6.5, end + .72, back, .13, .89, .13);
      box(steel, 0, ground + tower / 2, back, Math.hypot(span, tower), .24, .24, 0, side * Math.atan2(tower, span));
    }
  }

  function pressBox(floors, section) {
    const depth = 44.5, width = halfWidth(depth) * 2;
    const roof = 32.6 + floors * 3.7;
    const paneWidth = width / 8;
    const glass = [0x34495a, 0x516573, 0x415869, 0x2f424e, 0x3f5667];
    const variation = randomSequence(982 + section);
    box(steel, 0, 31.2, depth + 5.4, width, 2.3, 12);
    box(white, 0, 32.31, depth + 5.4, width + .06, .54, 12.4);
    for (let i = 0; i < floors; i++) {
      const y = 34.45 + i * 3.7;
      box(0x1c2a37, 0, y, depth + 5.6, width, 3.7, 11.2);
      box(0x46515c, 0, y + 1.58, depth + 5.3, width + .05, .83, 12.1);
      box(silver, 0, y + 1.87, depth - .67, width, .16, .36);
      for (let j = -4; j < 4; j++) {
        const x = j * paneWidth;
        box(steel, x, y - .15, depth - .22, .132, 2.83, .29);
        windows.push({
          color: glass[Math.floor(variation() * glass.length)],
          matrix: placement(x + paneWidth / 2, y - .15, depth - .21, paneWidth - .13, 2.61, 1, -.065),
        });
      }
    }
    box(steel, 0, roof + .08, depth + 5.6, width + .08, .21, 13.2);
    box(silver, 0, roof + 1.26, depth, width, .11, .11);
    for (let i = -4; i < 4; i++) box(steel, i * paneWidth, roof + .72, depth, .12, 1.12, .12);
    box(silver, 2.4, roof + .88, depth + 6, 6, 1.53, 3.8);
    if (section % 2 === 0) {
      box(steel, -6, roof + 3.2, depth + 3, .22, 6.4, .22);
      for (const y of [4.8, 5.5]) box(silver, -6, roof + y, depth + 3, 2.25, .11, .11);
    }
    if (Math.abs(section) === 4) pressStairs(Math.sign(section), width, floors, roof);
  }
  function pressStairs(outward, width, floors, roof) {
    const x = outward * (width / 2 + 3.1);
    for (const z of [48, 52]) {
      for (const offset of [-3, 3]) {
        const foot = new THREE.Vector3(x + offset, 0, -z).applyMatrix4(base);
        const ground = land.groundHeight(foot.x, -foot.z) - .3;
        const top = roof + 1.2;
        box(steel, x + offset, (top + ground) / 2, z, .31, top - ground, .31);
      }
      for (let floor = 0; floor < 4; floor++) {
        const angle = floor % 2 ? -Math.PI / 4 : Math.PI / 4;
        box(steel, x, 7.4 + floor * 6, z, Math.hypot(6, 6), .21, .21, 0, angle);
      }
    }
    // Each flight ends at a landing. Leave the space above the treads open.
    const inside = x - outward * 2.68;
    box(steel, inside, 31.7, 46.5, 1.14, .28, 3.47, Math.atan2(1.74, 3));
    const run = 4.7, rise = 1.85, steps = 11;
    for (let i = 0; i <= floors * 2; i++) {
      const y = 32.6 + i * rise, side = i % 2 ? 1 : -1;
      const direction = -side * outward;
      box(steel, x - direction * 2.68, y, 50, 1.1, .26, 4.32);
      if (side === 1) box(silver, x + outward * 3, y + 1.2, 50, .1, .1, 4);
      if (i === floors * 2) break;
      const rail = 50 + side * 1.82;
      for (let j = 0; j < steps; j++) {
        const t = (j + .5) / steps;
        const stepX = x + direction * (t - .5) * run;
        box(steel, stepX, y + t * rise + .05, 50 + side, run / steps, rise / steps, 1.68);
        if (j % 5 === 0) box(silver, stepX, y + t * rise + .65, rail, .09, 1.1, .09);
      }
      box(silver, x, y + rise / 2 + 1.2, rail, Math.hypot(run, rise), .1, .1, 0, direction * Math.atan2(rise, run));
    }
  }
  function floodBank(height, depth) {
    for (const x of [-1.85, 1.85]) box(steel, x, height + 2.84, depth, .21, 6.4, .24);
    box(steel, 0, height + 5.82, depth, 6.06, 2.38, .58, .31);
    for (let row = -1; row <= 1; row++) {
      for (let lamp = -3; lamp <= 3; lamp++) {
        box(white, lamp * .83, height + 5.71 + row * .72, depth - .31 - row * .23, .68, .59, .17, .31);
      }
    }
  }

  // The scoring tower faces the oval. Its number panels stay dark during the infield event.
  function scoringTower() {
    const navy = 0x243a58, red = 0xb5423d;
    box(concrete, 0, .72, -21, 5.9, 4.2, 4.8);
    for (const x of [-1.75, 1.75]) box(steel, x, 16.4, -21, .48, 30, 1.37);
    box(navy, 0, 18.3, -21, 4.64, 24.4, 2.67);
    for (let row = 0; row < 12; row++) {
      const y = 8 + row * 1.64;
      box(0x161c21, 0, y, -21, 4.23, 1.43, 2.81);
      box(0x637280, 0, y + .76, -21, 4.38, .09, 2.95);
    }
    for (const y of [6.37, 27.11, 30.34]) box(white, 0, y, -21, 4.95, .25, 3);
    box(red, 0, 28.73, -21, 4.81, 2.83, 2.97);
    box(steel, 0, 30.76, -21, 5.43, .29, 3.55);
    box(silver, -.83, 33.2, -21, .16, 4.97, .16);
    box(red, -.83, 35.82, -21, .31, .36, .31);
  }

  const endAngle = (lower.halfBays + .5) * bayAngle;
  const cos = Math.cos(endAngle), sin = Math.sin(endAngle);
  clearings.push((x, y, crown) => {
    const north = centerZ + y;
    // Leave half a meter for the two end posts beyond the last rows.
    if (Math.abs(x) * cos - north * sin > crown + .5) return false;
    const distanceSq = x * x + north * north;
    return distanceSq >= (radius - 27 - crown) ** 2 && distanceSq <= (radius + 61 + crown) ** 2;
  });
  for (let i = -lower.halfBays; i <= lower.halfBays; i++) {
    const angle = bayAngle * i;
    base.makeRotationY(-angle).setPosition(radius * Math.sin(angle), 0, centerZ - radius * Math.cos(angle));
    if (i === -lower.halfBays) scoringTower();
    const fade = (i + lower.halfBays) % 3;
    tier(lower, [0xfff8ee, 0xcad4df, 0xe0e5eb][fade], bottom, i);
    const span = halfWidth(0) * 2;
    box(concrete, 0, .6, 0, span, 4.48, .7);
    box(0x293948, 0, 2.5, -.44, span, .58, .31);
    if (Math.abs(i) > upper.halfBays) continue;
    tier(upper, [0xb7c4d5, 0xe4e3dc, 0xd1d6df][fade], top, i);
    box(steel, 0, 15.42, 21.8, halfWidth(21.8) * 2, 1.82, 2.52);
    box(white, 0, 15.72, 20.45, halfWidth(20.45) * 2, .64, .24);
    if (Math.abs(i) <= 4) pressBox(Math.abs(i) <= 1 ? 3 : 2, i);
    else if (Math.abs(i) % 3 === 0) floodBank(30.86, 45.4);
  }

  const deckMaterial = bleachers();
  instances(group, 'Lower bleachers', deck(lower), deckMaterial, bottom);
  instances(group, 'Upper bleachers', deck(upper), deckMaterial, top);
  const cube = new THREE.BoxGeometry();
  instances(group, 'Raking beams and stairs', cube, new THREE.MeshLambertMaterial(), frame);
  instances(group, 'Press suites', new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({ metalness: .72, roughness: .24 }), windows);
}

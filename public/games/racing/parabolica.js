import * as THREE from '../vendor/three.module.min.js';
import { addFlag } from './flags.js';
import { canvasTex } from './graphics.js';

const name = 'Parabolica terrace';
const bays = 3, rows = 7, length = 12 * bays;
const last = rows - 1, end = length / 2;
const level = row => 1.285 + .46 * row;
const back = row => -.785 - row * 1.01;
const poles = [-15, 0, 15], poleZ = back(last) - .56;
const steel = 0x697174, edge = 0xc3c7c4, under = 0x353d41;
const colors = [0x08784e, 0xfff9e9, 0xc62034];

function rearStairs({ box, beam, ground }, side) {
  const landing = 6 * side, y = level(last), z = back(last) - 1.16;
  const start = landing + .65 * side, finish = landing + 7.65 * side;
  const bottom = ground(finish, z);
  const steps = Math.ceil((y - bottom) / .18);
  box(steel, [landing, y - .055, z], [1.3, .11, 1.3]);
  for (let i = 0; i < steps; i++) {
    const x = start + (finish - start) * (i + .5) / steps;
    box(edge, [x, y - (y - bottom) * (i + 1) / steps - .025, z], [7 / steps, .05, 1.29]);
  }
  for (const offset of [-.62, .62]) {
    const line = z + offset;
    beam(under, [start, y - .18, line], [finish, bottom - .18, line], .14);
    beam(edge, [start, y + .98, line], [finish, bottom + .98, line], .046);
    for (let i = 0; i <= 5; i++) {
      box(edge, [start + (finish - start) * i / 5, y - (y - bottom) * i / 5 + .4, line], [.047, 1.19, .047]);
    }
  }
  const corner = landing - .65 * side;
  box(edge, [corner, y + .98, z], [.046, .046, 1.3]);
  box(edge, [landing, y + .98, z - .62], [1.3, .046, .046]);
  for (const x of [start, corner]) {
    const base = ground(x, z - .62);
    box(steel, [x, (y + base + .9) / 2, z - .62], [.08, y - base + 1.1, .08]);
  }
}

// The steel frames rest on separate pads. All seats in one row share a level deck.
export function parabolica({ group, ground, box, beam }) {
  group.name = name;
  let rise = 0;
  for (let x = -end; x <= end; x += 3) {
    for (let row = 0; row < rows; row++) {
      rise = Math.max(rise, ground(x, back(row)) + .84 - level(row));
    }
  }
  group.position.y += rise;
  for (let x = -end; x <= end; x += 3) {
    for (const row of [0, 3, last]) {
      const z = back(row), floor = ground(x, z), height = level(row) - floor;
      box(0x999791, [x, floor - .095, z], [.53, .46, .53]);
      box(under, [x, floor + .15, z], [.26, .04, .26]);
      box(steel, [x, floor + height / 2, z], [.082, height - .22, .082]);
      if (x < end && row) {
        beam(steel, [x, floor + .18, z], [x + 3, level(row) - .2, z], .061);
        beam(steel, [x + 3, ground(x + 3, z) + .18, z], [x, level(row) - .2, z], .061);
      }
    }
    beam(under, [x, level(0) - .32, back(0) + .47], [x, level(last) + .1, back(last) - .47], .17);
    for (const row of [0, last]) {
      if (row && Math.abs(x) === 6) continue;
      const z = back(row) + (row ? -.49 : .49);
      box(edge, [x, level(row) + .5, z], [.048, 1.22, .048]);
    }
  }
  for (const side of [-1, 1]) rearStairs({ box, beam, ground }, side);
  for (const y of [.52, 1.08]) {
    box(edge, [0, level(0) + y, back(0) + .49], [length, .044, .044]);
    for (const [a, b] of [[-end, -6.65], [-5.35, 5.35], [6.65, end]]) {
      box(edge, [(a + b) / 2, level(last) + y, back(last) - .49], [b - a, .044, .044]);
    }
  }
  for (let row = 0; row < rows; row++) {
    const y = level(row), z = back(row);
    box(steel, [0, y - .055, z], [length, .11, 1.01]);
    box(under, [0, y - .26, z + .47], [length, .39, .045]);
    box(edge, [0, y - .021, z + .498], [length, .042, .029]);
    for (let bay = 0; bay < bays; bay++) {
      const x = (bay - (bays - 1) / 2) * 12;
      box(under, [x, y + .35, z], [10.26, .12, .16]);
      for (let k = -2; k <= 2; k++) box(steel, [x + k * 2.4, y + .17, z], [.074, .34, .115]);
      if (row < last && bay) box(edge, [x - 6, y + .2, z - .3], [1.15, .06, .41]);
    }
    for (const x of [-end, end]) box(edge, [x, y + .51, z], [.045, 1.16, .045]);
  }
  for (const x of [-end, end]) {
    for (const height of [.48, 1.06]) {
      beam(edge, [x, level(0) + height, back(0)], [x, level(last) + height, back(last)], .043);
    }
  }
  // The banner hangs from the front rail. Each span sags between its ties.
  const intervals = 72, columns = (intervals + 1) * colors.length;
  const cloth = new THREE.PlaneGeometry(length, 1.16, columns - 1, 8);
  const { position, uv } = cloth.attributes;
  const paint = new THREE.Float32BufferAttribute(new Float32Array(3 * position.count), 3);
  const tint = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    // The two extra columns separate the colors at the seams.
    const column = i % columns, stripe = Math.floor(column / (intervals + 1));
    const v = uv.getY(i), x = (column - stripe) * length / (intervals * colors.length) - end;
    const fold = Math.sin(x * 8 + .68 * v) + .48 * Math.sin(x * 14.8 - 1.2 * v);
    const sag = Math.abs(Math.sin(x * Math.PI / 3));
    position.setXYZ(i, x, 1.19 + 1.16 * v - .086 * sag, -.232 + .05 * sag + .025 * fold * (1 - v));
    tint.setHex(colors[stripe]).multiplyScalar((.85 + .15 * v) * (.97 + .035 * fold));
    paint.setXYZ(i, tint.r, tint.g, tint.b);
  }
  cloth.setAttribute('color', paint);
  cloth.computeVertexNormals();
  const banner = new THREE.Mesh(cloth, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  banner.receiveShadow = true;
  group.add(banner);
  for (const x of poles) box(edge, [x, level(last) + 1.82, poleZ], [.044, 3.78, .044]);
}

export function seatParabolica(scene, flags, spectators) {
  const group = scene.getObjectByName(name);
  const map = canvasTex(384, 216, (ctx, w, h) => {
    for (const [i, color] of colors.entries()) {
      ctx.fillStyle = '#' + color.toString(16).padStart(6, '0');
      ctx.fillRect(i * w / 3, 0, w / 3, h);
    }
    ctx.fillStyle = '#ede9d4';
    ctx.fillRect(0, 0, 7, h);
    ctx.strokeStyle = '#ffffff75';
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(9, 4, w - 13, h - 8);
  });
  const fabric = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  for (const x of poles) addFlag(group, flags, fabric, x, level(last) + 2.935, poleZ);
  spectators.stand(group, bays, { rows, shirts: [0xba1825, 0xd6202b, 0x91121c, 0xe3e0d8, 0x223046] });
}

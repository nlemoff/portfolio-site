import * as THREE from '../vendor/three.module.min.js';
import { canvasTex, randomSequence } from './graphics.js';
import { updateIndexedNormals } from './geometry.js';

// The oval curves across the road along local Z. The car approaches from negative X.
const bend = z => (z / 56) ** 2;
const deckHeight = x => 8.72 - .39 * x;
const opening = 17.4;

export function ovalDeck(ground, map) {
  const positions = [], colors = [], uv = [], triangles = [];
  function vertex(x, y, z, u, v, light) {
    positions.push(x + bend(z), y, z);
    colors.push(light, light, light);
    uv.push(u, v);
  }
  function quad() {
    const n = positions.length / 3;
    triangles.push(n - 4, n - 3, n - 2, n - 4, n - 2, n - 1);
  }

  // The profile runs clockwise from the high edge. Keep a hard normal at each change of slope.
  function sweep(start, end, profile, light) {
    const divisions = Math.ceil((end - start) / 2);
    for (let j = 0; j < profile.length; j++) {
      const [x, y, a] = profile[j], [right, h, b] = profile[(j + 1) % profile.length];
      const v = Math.hypot(right - x, h - y) / 3.6;
      for (let i = 0; i < divisions; i++) {
        const z = start + (end - start) * i / divisions, next = start + (end - start) * (i + 1) / divisions;
        vertex(x, y, z, z / 10.8, 1, light * a);
        vertex(x, y, next, next / 10.8, 1, light * a);
        vertex(right, h, next, next / 10.8, 1 - v, light * b);
        vertex(right, h, z, z / 10.8, 1 - v, light * b);
        quad();
      }
    }
    // The closed profiles are convex. The end faces share the same concrete scale as the portal.
    for (const z of [start, end]) {
      const n = positions.length / 3;
      for (const [x, y, shade] of profile) vertex(x, y, z, x / 10.8, y / 3.6, shade * light);
      for (let i = 2; i < profile.length; i++) {
        if (z === start) triangles.push(n, n + i - 1, n + i);
        else triangles.push(n, n + i, n + i - 1);
      }
    }
  }
  function band(start, end, x0, x1, top, base, shade) {
    sweep(start, end, [[x0, top, .8], [x1, top, .95], [x1, base, .68], [x0, base, .93]], shade);
  }
  sweep(-56, 56, [[-6.5, deckHeight(-6.5), 1], [6.5, deckHeight(6.5), 1],
    [6.5, 5.54, .88], [-6.5, 5.85, .57]], 1);
  for (const x of [-6.32, 6.32]) {
    const h = deckHeight(x);
    band(-56, 56, x - .23, x + .23, h + .22, h - .33, 1.12);
    band(-56, 56, x - .3, x + .3, h + .26, h + .18, 1.23);
  }
  // Deep transverse ribs cast shadows across the underside. The catch fence is 3.75 m high.
  for (let z = -16; z <= 16; z += 4) band(z - .16, z + .16, -6.2, 6.2, 5.88, 5.28, .72);
  for (const side of [-1, 1]) {
    for (let d = opening; d < 56; d += 4) {
      const far = Math.min(56, d + 4);
      const z = side * (far + d) / 2;
      const base = Math.min(ground(-6.5, z), ground(6.5, z)) - 1.4;
      const start = side === 1 ? d : -far, end = side === 1 ? far : -d;
      band(start, end, -6.44, 6.44, 5.88, base, .95 + .065 * Math.sin(d * 4));
      const offset = d === opening ? .25 : 0;
      const center = (d + offset) * side;
      band(center - .23, center + .23, -6.72, -6.38, 8.8, base, 1.01);
      band(center - .28, center + .28, -6.8, -6.42, 8.85, 8.66, 1.19);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(triangles);
  updateIndexedNormals(geometry);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    map, bumpMap: map, bumpScale: .007, roughness: .94, vertexColors: true,
  }));
  mesh.name = 'Banked oval';
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function enamel() {
  const map = canvasTex(2048, 160, (ctx, w, h) => {
    const random = randomSequence(1922);
    ctx.fillStyle = '#e7e1d3';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#193d32';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'italic 900 132px Arial, sans-serif';
    ctx.fillText('MONZA', w / 2, h * .56);
    for (const side of [-1, 1]) {
      ctx.fillStyle = side < 0 ? '#176947' : '#b22a26';
      ctx.beginPath();
      ctx.moveTo(w / 2 + side * 306, 64);
      ctx.lineTo(w / 2 + side * 982, 76);
      ctx.lineTo(w / 2 + side * 982, 84);
      ctx.lineTo(w / 2 + side * 298, 96);
      ctx.fill();
    }
    const shade = ctx.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, '#22180c74');
    shade.addColorStop(.11, '#271a0a0e');
    shade.addColorStop(.53, '#fff6e206');
    shade.addColorStop(1, '#22160026');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#492f091a';
    for (let i = 0; i < 900; i++) ctx.fillRect(random() * w, 0, 2, h * random() ** 6);
    for (let x = 0; x <= w; x += 256) {
      ctx.fillStyle = '#302a2042';
      ctx.fillRect(x, 0, 2, h);
      ctx.fillStyle = '#383731aa';
      for (const y of [8, h - 8]) for (const offset of [-6, 6]) ctx.fillRect(x + offset, y, 3, 3);
    }
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(35.6, 2.78), new THREE.MeshLambertMaterial({ map }));
  sign.rotation.y = -Math.PI / 2;
  sign.position.set(-6.93, 7.27, 0);
  sign.receiveShadow = true;
  return sign;
}

export function banking({ group, beam, box, ground }, map) {
  group.name = 'Monza flyover';
  group.add(ovalDeck(ground, map), enamel());
  const iron = 0x4c4842, zinc = 0x9a998c;
  for (const x of [-6.32, 6.32]) {
    const base = deckHeight(x) + .26;
    for (let z = -56; z <= 56; z += 2) {
      const center = bend(z) + x;
      box(iron, [center, base + .42, z], [.085, .86, .106]);
      box(iron, [center, base + .03, z], [.21, .06, .19]);
      if (z === 56) continue;
      for (const h of [.46, .79]) {
        beam(zinc, [center, base + h, z], [bend(z + 2) + x, base + h, z + 2], .097);
      }
    }
  }
  box(iron, [-6.69, 7.27, 0], [.44, 2.83, 35.8]);
  for (const h of [5.85, 8.69]) box(zinc, [-6.78, h, 0], [.47, .078, 35.9]);
}

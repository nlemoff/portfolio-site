import * as THREE from '../vendor/three.module.min.js';
import { batchParts, canvasTex, randomSequence } from './graphics.js';

const steel = 0x69757a, zinc = 0xb8c2c5, iron = 0x374046, slate = 0x202932;
const chord = 6.5, crown = 8.25, halfSpan = 16.4;

function fascia() {
  const map = canvasTex(2048, 240, (c, w, h) => {
    c.fillStyle = '#19272f';
    c.fillRect(0, 0, w, h);
    // The timing marks and the lettering share the same rake.
    c.save();
    c.transform(1, 0, -.18, 1, w / 2 + .09 * h, 0);
    c.fillStyle = c.strokeStyle = '#f6f5ec';
    c.textAlign = 'center';
    c.font = '900 208px Arial, sans-serif';
    c.lineWidth = 4;
    c.strokeText('ROGGIA', 0, 195, 950);
    c.fillText('ROGGIA', 0, 195, 950);
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side, 1);
      c.fillStyle = '#eeefe7';
      c.fillRect(530, 0, 92, h);
      c.fillStyle = side < 0 ? '#008059' : '#cc2732';
      c.fillRect(596, 0, 480, h);
      c.fillStyle = '#13253055';
      c.fillRect(615, 0, 9, h);
      c.fillStyle = '#fffff0b8';
      for (let i = 0; i < 31; i++) {
        const tick = i % 5 ? 28 : 61;
        c.fillRect(660 + i * 11, (h - tick) / 2, 3, tick);
      }
      c.restore();
    }
    c.restore();
    const shade = c.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, '#09121c94');
    shade.addColorStop(.09, '#c3d1d921');
    shade.addColorStop(.55, '#c3d1d900');
    shade.addColorStop(1, '#090f195e');
    c.fillStyle = shade;
    c.fillRect(0, 0, w, h);
    const random = randomSequence(241);
    c.fillStyle = '#81664018';
    for (let i = 0; i < 480; i++) c.fillRect(random() * w, 0, 2, random() ** 4 * h);
    for (let x = 0; x <= w; x += w / 8) {
      c.fillStyle = '#11171b66';
      c.fillRect(x, 0, 2, h);
      for (const u of [x - 12, x + 12]) for (const y of [12, h - 12]) {
        c.fillStyle = '#171e25';
        c.fillRect(u - 3, y - 3, 6, 7);
        c.fillStyle = '#b2bcc1';
        c.fillRect(u - 2, y - 3, 4, 4);
      }
    }
  });

  // Wrap the enamel around the rolled edge. The back faces the service walk.
  const panel = new THREE.Shape();
  panel.moveTo(-8.1, -.96).lineTo(8.1, -.96).quadraticCurveTo(8.2, -.96, 8.2, -.86);
  panel.lineTo(8.2, .86).quadraticCurveTo(8.2, .96, 8.1, .96);
  panel.lineTo(-8.1, .96).quadraticCurveTo(-8.2, .96, -8.2, .86);
  panel.lineTo(-8.2, -.86).quadraticCurveTo(-8.2, -.96, -8.1, -.96);
  const geometry = new THREE.ExtrudeGeometry(panel, {
    depth: .17, bevelSize: .035, bevelThickness: .035, bevelSegments: 4, curveSegments: 5,
  });
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    if (position.getZ(i) < 0) uv.setXY(i, .5, .025);
    else uv.setXY(i, position.getX(i) / 16.4 + .5, position.getY(i) / 1.92 + .5);
  }
  const sign = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map }));
  sign.name = 'Roggia fascia';
  sign.rotation.y = -Math.PI / 2;
  sign.position.set(-.84, (chord + crown) / 2, 0);
  sign.castShadow = sign.receiveShadow = true;
  return sign;
}

function tower({ box, beam, ground, mount }, side) {
  const z = side * (halfSpan + .7);
  const bottom = Math.min(-.12, ground(-1, z), ground(1, z)) - .6;
  box(0x96968e, [0, (bottom + .24) / 2, z], [2.24, .24 - bottom, 2.48]);
  box(0xbdbbb1, [0, .27, z], [2.29, .08, 2.51]);
  const nut = new THREE.CylinderGeometry(.035, .039, .057, 6);
  for (const x of [-.68, .68]) {
    for (const leg of [z - .7, z + .7]) {
      box(iron, [x, .34, leg], [.47, .067, .47]);
      box(steel, [x, (crown + .37) / 2, leg], [.18, crown - .37, .18]);
      for (const dx of [-.17, .17]) for (const dz of [-.17, .17]) mount(nut, x + dx, .4, leg + dz);
    }
    for (let i = 0; i < 4; i++) {
      const a = .41 + i * (chord - .41) / 4, b = .41 + (i + 1) * (chord - .41) / 4;
      const offset = i % 2 ? .7 : -.7;
      beam(zinc, [x, a, z + offset], [x, b, z - offset], .1);
      const face = z + .7 * Math.sign(x), start = i % 2 ? x : -x;
      beam(steel, [start, a, face], [-start, b, face], .085);
      box(steel, [0, b, face], [1.36, .11, .11]);
      box(steel, [x, b, z], [.134, .1, 1.46]);
    }
  }
}

function ladder({ box, mount }) {
  const z = 18.16;
  for (const x of [-.3, .3]) {
    box(zinc, [x, 4.04, z], [.063, 7.46, .084]);
    for (const y of [1.93, 3.46, 4.98, 6.5]) box(iron, [x, y, z - .18], [.062, .08, .39]);
  }
  for (let y = .59; y < 6.63; y += .3) box(steel, [0, y, z], [.6, .036, .045]);
  const hoop = new THREE.TorusGeometry(.43, .019, 6, 24, Math.PI).rotateX(Math.PI / 2);
  for (let y = 2.64; y < 7.7; y += 1.25) {
    mount(hoop, 0, y, z + .32);
    for (const x of [-.43, .43]) {
      box(iron, [x, y, z + .16], [.04, .04, .36]);
      box(iron, [x * .85, y, z], [.165, .04, .04]);
    }
  }
  for (const angle of [-1, 0, 1]) {
    box(steel, [.43 * Math.sin(angle), 5.14, z + .32 + .43 * Math.cos(angle)], [.035, 5.03, .035]);
  }
}

function truss({ box, beam }) {
  // The catwalk fits between the two Warren trusses. The ladder enters at the open end.
  box(iron, [0, 6.61, 0], [1.3, .08, 35.85]);
  for (const x of [-.68, .68]) {
    for (const y of [chord, crown]) box(zinc, [x, y, 0], [.17, .16, 35.94]);
    for (const y of [7.19, 7.71]) box(steel, [x, y, 0], [.05, .05, 35.8]);
    for (let i = -8; i < 8; i++) {
      const z = i * halfSpan / 8, end = (i + 1) * halfSpan / 8;
      beam(steel, [x, i % 2 ? crown : chord, z], [x, i % 2 ? chord : crown, end], .12);
      if (i > -8) box(steel, [x, 7.38, z], [.08, 1.74, .08]);
    }
  }
  for (const y of [7.19, 7.71]) box(steel, [0, y, -17.8], [1.36, .05, .05]);
  // Keep transverse braces below the deck to leave headroom on the walk.
  for (let i = -8; i <= 8; i++) {
    const z = i * halfSpan / 8;
    box(steel, [0, chord, z], [1.44, .14, .12]);
    const x = i % 2 ? -.68 : .68;
    if (i < 8) beam(iron, [x, chord, z], [-x, chord, z + halfSpan / 8], .094);
    if (Math.abs(i) <= 4) box(iron, [-.79, 7.38, z], [.12, 1.88, .092]);
  }
}

function sensors({ box, mount }) {
  box(iron, [.45, 6.44, 0], [.16, .12, 34.5]);
  const lens = new THREE.CylinderGeometry(.084, .103, .11, 24).rotateZ(Math.PI / 2 + .26);
  const lead = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(.45, 6.42, 0), new THREE.Vector3(.38, 6.06, 0),
    new THREE.Vector3(.15, 6.04, 0), new THREE.Vector3(-.03, 6.16, 0),
  ]), 12, .022, 6);
  for (const z of [-4.1, 0, 4.1]) {
    box(steel, [-.22, 6.34, z], [.13, .24, .15]);
    box(0xc3c5bd, [-.22, 6.18, z], [.48, .25, .29], [0, 0, .26]);
    box(slate, [-.45, 6.12, z], [.057, .218, .26], [0, 0, .26]);
    box(steel, [-.28, 6.31, z], [.69, .033, .32], [0, 0, .26]);
    mount(lens, -.51, 6.105, z);
    mount(lead, 0, 0, z);
  }
}

export function roggia({ group, box, beam, ground }) {
  group.name = 'Roggia timing gantry';
  const fittings = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0x26323c, roughness: .32, metalness: .58 });
  function mount(geometry, x, y, z) {
    const fitting = new THREE.Mesh(geometry, material);
    fitting.position.set(x, y, z);
    fitting.castShadow = fitting.receiveShadow = true;
    fittings.add(fitting);
  }
  for (const side of [-1, 1]) tower({ box, beam, ground, mount }, side);
  truss({ box, beam });
  ladder({ box, mount });
  sensors({ box, mount });
  batchParts(fittings);
  group.add(fascia(), fittings.children[0]);
}

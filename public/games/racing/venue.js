import * as THREE from 'three';
import { batchParts, canvasTex, randomSequence } from './graphics.js';

const navy = '#101c32', amber = '#ffc436', white = '#f8f7ef';

function label(width, height, text, bg = navy, fg = white) {
  return canvasTex(width, height, (c, w, h) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.fillStyle = fg;
    c.font = 'italic 900 ' + h * .68 + 'px Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, w / 2, h * .54, w * .91);
  });
}

function fascia(name) {
  const map = canvasTex(2048, 192, (c, w, h) => {
    c.fillStyle = navy;
    c.fillRect(0, 0, w, h);
    c.save();
    c.transform(1, 0, -.35, 1, 0, 0);
    for (let i = 0; i < 5; i++) {
      c.fillStyle = i === 4 ? amber : '#294772';
      c.fillRect(24 + i * 74, 0, 55, h);
      c.fillRect(w - 274 + i * 74, 0, 55, h);
    }
    c.restore();
    c.font = 'italic 900 130px Arial, sans-serif';
    c.fillStyle = white;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(name.toUpperCase(), w / 2, h * .535, w * .64);
    c.fillStyle = amber;
    c.fillRect(0, h - 8, w, 8);
  });
  return new THREE.MeshLambertMaterial({ map });
}

function construction(group) {
  const cube = new THREE.BoxGeometry();
  function box(m, w, h, depth, x, y, z) {
    const o = new THREE.Mesh(cube, m);
    o.position.set(x, y, z);
    o.scale.set(w, h, depth);
    o.castShadow = o.receiveShadow = true;
    group.add(o);
    return o;
  }
  function beam(m, a, b, thickness) {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b);
    const middle = p.clone().lerp(q, .5);
    const obj = box(m, thickness, thickness, p.distanceTo(q), middle.x, middle.y, middle.z);
    obj.lookAt(q);
  }
  function panel(m, w, h, x, y, z, yaw = 0) {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    o.position.set(x, y, z);
    o.rotation.y = yaw;
    group.add(o);
    return o;
  }
  return { box, beam, panel };
}

function finishBridge({ scene, halfWidth, land, name }, state, materials) {
  const { steel, black, stripe, aluminum } = materials;
  const bridge = new THREE.Group();
  const { box, beam, panel } = construction(bridge);
  const span = halfWidth + 2.55;
  const signage = fascia(name);
  for (const side of [-1, 1]) {
    const z = span * side;
    box(black, 1.2, 1.05, 1, 0, .49, z);
    box(stripe, 1.24, .21, 1.02, 0, .79, z);
    for (const x of [-.43, .43]) box(steel, .18, 6.86, .22, x, 3.44, z);
    for (let i = 0; i < 7; i++) {
      const x = i % 2 ? -.43 : .43;
      beam(aluminum, [x, i, z], [-x, i + 1, z], .11);
    }
    box(steel, .14, .15, 2 * span + .26, .46 * side, 5.3, 0);
    box(steel, .14, .15, 2 * span + .26, .46 * side, 6.81, 0);
    panel(signage, 2 * span + .25, 1.52, .59 * side, 6.08, 0, side * Math.PI / 2);
  }
  for (let i = -span; i < span; i += 1.45) {
    beam(aluminum, [-.42, 5.3, i], [.42, 5.3, Math.min(i + 1.45, span)], .09);
  }
  box(black, .68, .88, 4.1, -.2, 4.84, 0);
  state.offM = new THREE.MeshStandardMaterial({ color: 0x33120d, roughness: .48 });
  state.onM = new THREE.MeshBasicMaterial({ color: 0xff3922, toneMapped: false });
  const lens = new THREE.SphereGeometry(.146, 12, 8);
  for (let i = 0; i < 5; i++) {
    const pod = new THREE.Group();
    pod.position.set(-.56, 4.84, (i - 2) * .76);
    for (const dy of [-.2, .2]) {
      const lamp = new THREE.Mesh(lens, state.offM);
      lamp.position.y = dy;
      lamp.scale.x = .55;
      pod.add(lamp);
    }
    bridge.add(pod);
    state.lights.push(pod);
  }
  const a = land.at(0, 0);
  bridge.rotation.y = a.yaw;
  bridge.position.set(a.x, a.h, -a.y);
  batchParts(bridge);
  scene.add(bridge);
}

// Both buildings use a local front at z = 0. Match the foundation to the grade of the straight.
function foundation({ scene, track, land, halfWidth }, side, distance, length) {
  const a = land.at(0, side * distance);
  for (let x = -length / 2; x <= length / 2; x += 3) {
    for (let z = 0; z <= 15; z += 3) {
      const sample = land.nearest(a.x + Math.cos(a.yaw) * x - Math.sin(a.yaw) * z * side,
        a.y + Math.sin(a.yaw) * x + Math.cos(a.yaw) * z * side);
      if (sample.d < halfWidth + 2.5) return null;
    }
  }
  const group = new THREE.Group();
  group.position.set(a.x, a.h, -a.y);
  group.rotation.set(0, a.yaw + (side < 0 ? Math.PI : 0), Math.atan(track.HD[0]) * side, 'YXZ');
  scene.add(group);
  return group;
}

function grandstand(circuit, state, materials) {
  const length = 96, distance = circuit.halfWidth + 13;
  const group = foundation(circuit, 1, distance, length);
  if (!group) return;
  const { box, beam, panel } = construction(group);
  const { steel, black, stripe, aluminum, cement } = materials;
  const crowd = new THREE.MeshBasicMaterial({ map: circuit.surfaces.crowd, alphaTest: .42, color: 0xe9ebf2 });
  const brand = fascia('Formula Electric');
  box(cement, length + .4, 2.2, 14.5, 0, -.16, -6.6);
  box(steel, length, 8.7, .5, 0, 4.26, -12.6);
  const roof = box(black, length + 2.4, .23, 16, 0, 10.25, -6.2);
  roof.rotation.x = -.132;
  box(aluminum, length + 2.4, .64, .23, 0, 11.22, 1.76);
  box(stripe, length + 2.42, .12, .25, 0, 10.95, 1.76);
  for (let i = 0; i < 12; i++) {
    box(black, length, .45, 1.04, 0, 1.06 + .46 * i, -.54 - i * 1.01);
  }
  for (let section = 0; section < 8; section++) {
    const x = (section - 3.5) * 12;
    for (let row = 0; row < 3; row++) {
      const spectators = panel(crowd, 11.44, 3.74, x, 2.42 + row * 1.87, -1.12 - row * 4);
      spectators.rotation.x = -.54;
      if ((section + row) % 2) spectators.scale.x = -1;
    }
    panel(brand, 11.9, .95, x, .82, .71);
  }
  for (let i = -4; i <= 4; i++) {
    const x = i * 12;
    box(steel, .28, 11.7, .31, x, 5.85, -12.1);
    box(aluminum, .15, 10.65, .15, x, 5.33, .24);
    beam(aluminum, [x, 9.5, -12], [x, 10.8, 1.65], .16);
    beam(steel, [x, 11.7, -12], [x, 10.54, -4.9], .12);
    beam(steel, [x, 11.7, -12], [x, 11.48, 1.3], .076);
    beam(aluminum, [x, 10.55, -.12], [x, 8.3, .25], .09);
    beam(aluminum, [x, 10.62, -.12], [x + 1.2, 9.5, .22], .07);
    beam(aluminum, [x, 10.62, -.12], [x - 1.2, 9.5, .22], .07);
    if (Math.abs(i) === 4) continue;
    box(aluminum, .035, 3.7, .035, x, 13.13, 1.45);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.43, 10, 2), i % 2 ? materials.navyFlag : materials.goldFlag);
    flag.position.set(x + 1.25, 14.17, 1.45);
    flag.userData.moving = true;
    group.add(flag);
    state.flags.push(flag);
  }
  for (const y of [1.37, 1.75, 2.11]) box(aluminum, length, .041, .042, 0, y, .69);
  for (let x = -48; x <= 48; x += 2) box(steel, .045, 1.1, .044, x, 1.64, .68);

  // Preserve the small figure on the roof edge.
  const robe = new THREE.MeshLambertMaterial({ color: 0xedeae6 });
  for (const [r, h, y] of [[.32, 1.1, 12.12], [.17, .38, 12.75]]) {
    const part = new THREE.Mesh(new THREE.ConeGeometry(r, h, 9), robe);
    part.position.set(length / 2 - 2, y, 1.6);
    group.add(part);
  }
  box(new THREE.MeshLambertMaterial({ color: 0x8a1c1c }), .47, .08, .47, length / 2 - 2, 12.25, 1.6);
  batchParts(group);
}

function pitLane(circuit, materials) {
  const length = 112;
  const group = foundation(circuit, -1, circuit.halfWidth + 15, length);
  if (!group) return;
  const { box, beam, panel } = construction(group);
  const { steel, black, stripe, aluminum, cement } = materials;
  const wall = new THREE.MeshLambertMaterial({ color: 0xe3e4dc });
  const pad = new THREE.MeshLambertMaterial({ color: 0x787770 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x374f5e, metalness: .61, roughness: .145 });
  const pit = new THREE.MeshBasicMaterial({ map: circuit.surfaces.garage });
  const bays = new THREE.MeshLambertMaterial({ map: canvasTex(2048, 128, (c, w, h) => {
    for (let i = 0; i < 14; i++) {
      const x = w * i / 14;
      c.fillStyle = i === 7 ? amber : navy;
      c.fillRect(x, 0, w / 14 + 1, h);
      c.fillStyle = i === 7 ? navy : white;
      c.font = 'italic 900 86px Arial,sans-serif';
      c.textAlign = 'center';
      c.fillText(String(14 - i).padStart(2, '0'), x + w / 28, 94);
    }
  }) });
  const shutter = new THREE.MeshLambertMaterial({ map: canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#53606a'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < h; i += 8) {
      c.fillStyle = '#79858d'; c.fillRect(0, i, w, 2);
      c.fillStyle = '#30373d'; c.fillRect(0, i + 6, w, 2);
    }
    c.fillStyle = amber; c.fillRect(0, 115, w, 18);
  }) });
  box(pad, length + 1, .38, 6.8, 0, -.26, 2.78);
  box(wall, length, 6, 12, 0, 2.3, -6.2);
  box(black, length + .35, 1.08, 12.7, 0, 4.7, -5.6);
  box(stripe, length + .4, .17, 12.76, 0, 4.19, -5.6);
  for (let i = 0; i < 7; i++) {
    const x = i * 16 - 48;
    panel(pit, 15.9, 4.2, x, 2.02, -.06);
  }
  const random = randomSequence(11);
  for (let i = 0; i < 14; i++) {
    const x = i * 8 - 52;
    const sign = panel(bays, 1.14, .88, x - 2.9, 4.71, .77);
    const uv = sign.geometry.attributes.uv;
    for (let index = 0; index < uv.count; index++) uv.setX(index, (uv.getX(index) + i) / 14);
    if (i % 3 === 1 || i === 8) panel(shutter, 7.64, 4.08, x, 2, .05);
    box(aluminum, 5.15, .05, .2, x, 4.06, .56);
    box(wall, .38, 4.3, .9, x - 4, 2.09, .11);
    box(stripe, .4, .44, .94, x - 4, 1.2, .11);
    box(steel, .1, 1.07, .1, x - 3.9, 5.84, 1.02);
    box(steel, .1, 2.8, .14, x, 6.68, .15);
    if (random() > .61) box(steel, 3.9, 2.35, .15, x - 2, 6.83, .115);
  }
  box(wall, length + .43, .37, 13.62, 0, 5.31, -5.54);
  box(glass, length - .1, 2.8, 12.02, 0, 6.83, -6.0);
  box(wall, length + 1.15, .39, 14.4, 0, 8.33, -5.6);
  box(steel, length + 1.19, .16, 14.47, 0, 8.07, -5.6);
  for (let x = -56; x <= 56; x += 2) {
    box(aluminum, .065, 2.68, .13, x, 6.75, .04);
    box(steel, .036, .98, .04, x, 5.97, 1.02);
  }
  for (const y of [5.77, 6.05, 6.36]) box(steel, length, .035, .05, 0, y, 1.02);
  for (let x = -50; x <= 55; x += 8) {
    beam(aluminum, [x, 7.65, .13], [x, 8.12, 1.64], .075);
    if (x > 30) continue;
    box(aluminum, 3.7, .94, 2.65, x, 8.82, -7);
    for (let j = 0; j < 3; j++) box(black, .8, .53, .08, x - 1.2 + j * 1.15, 8.82, -5.65);
  }
  // The control room has a recessed band of glazing under the roof.
  box(wall, 11.9, 6.52, 10, 38, 11.53, -5);
  box(glass, 13.8, 2.79, 12, 38, 14, -4.96);
  box(steel, 14.06, .42, 12.25, 38, 12.61, -4.96);
  box(wall, 14.79, .36, 12.94, 38, 15.5, -4.96);
  for (let i = 0; i < 8; i++) box(aluminum, .093, 2.81, 12.08, 31.1 + i * 1.97, 14, -4.96);
  for (let i = 0; i < 5; i++) box(aluminum, .079, 4 + i * .81, .079, 33 + i * 1.4, 16, -3);
  panel(fascia('Berkeley'), 11.92, 1.49, 38, 11.6, .035);
  batchParts(group);
}

export function buildVenue(circuit) {
  const state = { lights: [], flags: [] };
  const color = value => new THREE.MeshLambertMaterial({ color: value });
  const materials = {
    steel: color(0x343c42), black: color(0x19212a), aluminum: color(0xb4bac0),
    stripe: color(amber), cement: color(0x9a9c96),
    navyFlag: new THREE.MeshLambertMaterial({ map: label(256, 128, 'FEB', navy, amber), side: THREE.DoubleSide }),
    goldFlag: new THREE.MeshLambertMaterial({ map: label(256, 128, 'FEB', amber, navy), side: THREE.DoubleSide }),
  };
  finishBridge(circuit, state, materials);
  grandstand(circuit, state, materials);
  pitLane(circuit, materials);
  return state;
}

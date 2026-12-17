import * as THREE from 'three';
import { wallMaterial } from './circuit.js';
import { addFlag } from './flags.js';
import { batchParts, canvasTex, randomSequence } from './graphics.js';
import { addGarageEquipment, addPaddockEquipment } from './garage.js';
import { buildMarshalPosts } from './marshal.js';
import { buildMichiganEvent } from './michigan-event.js';
import { seatParabolica } from './parabolica.js';
import { createSpectators } from './spectators.js';

const navy = '#101c32', amber = '#ffc436', white = '#f8f7ef';
const venueStyles = {
  ridge:     { base: navy,      stripe: amber,     trim: '#345885', sections: 8, towerX: 28 },
  spa:       { base: '#242b34', stripe: '#f7be20', trim: '#c32b34', sections: 8, towerX: 16 },
  monza:     { base: '#174939', stripe: '#cc2e38', trim: white,     sections: 9, towerX: -3 },
  donington: { base: '#203e66', stripe: '#c12437', trim: white,     sections: 6, towerX: -22 },
  michigan:  { base: navy,      stripe: amber,     trim: '#487bb3' },
};

// Front center in meters from the finish and lateral slope (© OpenStreetMap contributors, ODbL).
// Donington has no mapped grandstand along this straight. Place the seats opposite the pits.
const grandstandFront = {
  spa:       [58.7, -.0038],
  monza:     [150.345, .01383],
  donington: [60, 0],
};

function flagCloth(bg, fg) {
  const map = canvasTex(512, 288, (c, w, h) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.fillStyle = fg;
    c.fillRect(0, h - 26, w, 10);
    c.font = 'italic 900 184px Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('FEB', w / 2, h * .51, w * .91);
    c.fillStyle = '#ece8d5';
    c.fillRect(0, 0, 10, h);
    c.strokeStyle = '#ffffff60';
    c.setLineDash([4, 3]);
    c.strokeRect(14, 5, w - 19, h - 10);
  });
  return new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
}

function fascia(name, style, width = 1024) {
  const map = canvasTex(width, 128, (c, w, h) => {
    c.fillStyle = style.base;
    c.fillRect(0, 0, w, h);
    c.save();
    c.transform(1, 0, -.35, 1, 0, 0);
    for (let i = 0; i < 4; i++) {
      c.fillStyle = i === 3 ? style.stripe : style.trim;
      c.fillRect(22 + w * i * .043, 0, w * .032, h);
      c.fillRect(22 + w * (1 - .032 - i * .043), 0, w * .032, h);
    }
    c.restore();
    c.font = 'italic 900 96px Arial, sans-serif';
    c.fillStyle = white;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(name.toUpperCase(), w / 2, h * .535, w * .59);
    if (width > 1024) {
      for (const x of [w * .21, w * .73]) {
        for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
          if ((i + j) % 2 === 0) c.fillRect(x + i * 20, 23 + j * 20, 20, 20);
        }
      }
    }
    c.fillStyle = style.stripe;
    c.fillRect(0, h - 7, w, 7);
  });
  return new THREE.MeshLambertMaterial({ map });
}

function construction(group, fineMetal) {
  const cube = new THREE.BoxGeometry();
  const depthAxis = new THREE.Vector3(0, 0, 1);
  function box(m, w, h, depth, x, y, z) {
    const o = new THREE.Mesh(cube, m);
    o.position.set(x, y, z);
    o.scale.set(w, h, depth);
    // Thin poles and rails break into dots below the shadow map resolution.
    o.castShadow = m !== fineMetal;
    o.receiveShadow = true;
    group.add(o);
    return o;
  }
  function beam(m, a, b, thickness) {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b);
    const middle = p.clone().lerp(q, .5);
    const obj = box(m, thickness, thickness, p.distanceTo(q), middle.x, middle.y, middle.z);
    // Both ends are local to the building. Its parent already follows the track grade.
    obj.quaternion.setFromUnitVectors(depthAxis, q.sub(p).normalize());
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

function cropPanel(mesh, start, end, bottom = 0, top = 1) {
  const uv = mesh.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, start + uv.getX(i) * (end - start), bottom + uv.getY(i) * (top - bottom));
  }
}

// Give the long walls and the end walls the same panel spacing.
function tileFaces(mesh, tileWidth, tileHeight, segments = []) {
  mesh.geometry = new THREE.BoxGeometry(1, 1, 1, ...segments);
  const { normal, uv } = mesh.geometry.attributes;
  const { x, y, z } = mesh.scale;
  for (let i = 0; i < uv.count; i++) {
    const width = normal.getX(i) ? z : x;
    const height = normal.getY(i) ? z : y;
    uv.setXY(i, uv.getX(i) * width / tileWidth, uv.getY(i) * height / tileHeight);
  }
}

function startSignals(lit) {
  const map = canvasTex(128, 256, (c, w, h) => {
    c.fillStyle = '#11151a';
    c.fillRect(0, 0, w, h);
    for (const y of [64, 192]) {
      const lens = c.createRadialGradient(64, y, 2, 64, y, 64);
      lens.addColorStop(0, lit ? '#fff6b8' : '#501813');
      lens.addColorStop(.48, lit ? '#ff391f' : '#421717');
      lens.addColorStop(.79, lit ? '#ff1107' : '#200e0e');
      lens.addColorStop(.84, lit ? '#d32115' : '#4c5255');
      lens.addColorStop(1, '#11151a');
      c.fillStyle = lens;
      c.fillRect(0, y - 64, w, 128);
    }
  });
  const material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  if (lit) material.color.setScalar(3);
  return material;
}

function pitExitSignal({ scene, track }, { black }) {
  const { exit, rows, side } = track.pit;
  const row = rows.findLast(r => r.s <= exit - 1);
  const offset = -side * (row.inside + .29);
  const group = new THREE.Group();
  group.name = 'Pit exit signal';
  group.position.set(row.x + offset * row.nx, row.h, -row.y - offset * row.ny);
  group.rotation.y = Math.atan2(-row.ny, -row.nx) - side * .14;
  const { box, panel } = construction(group);
  box(black, .10, 2.55, .10, 0, 1.2, -.12);
  box(black, .38, .065, .3, 0, .94, -.12);
  box(black, .48, .90, .19, 0, 2.07, .026);
  const hood = new THREE.CylinderGeometry(.173, .184, .16, 36, 1, true, .38 * Math.PI, 1.24 * Math.PI);
  for (const y of [1.86, 2.28]) {
    const shade = new THREE.Mesh(hood, black);
    shade.position.set(0, y, .20);
    shade.rotation.x = Math.PI / 2;
    group.add(shade);
  }
  // The exit stays open during the time trial. Resolve the diode pattern at close range.
  const map = canvasTex(192, 384, c => {
    c.fillStyle = '#11161a';
    c.fillRect(0, 0, 192, 384);
    for (const y of [96, 288]) {
      c.fillStyle = '#384047';
      c.beginPath();
      c.arc(96, y, 80, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = y === 96 ? '#311313' : '#039e69';
      c.beginPath();
      c.arc(96, y, 73, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = y === 96 ? '#541e1c' : '#bdffe2';
      for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) {
        if (i * i + j * j > 70) continue;
        c.beginPath();
        c.arc(96 + i * 8, y + j * 8, 3.1, 0, Math.PI * 2);
        c.fill();
      }
    }
  });
  const lenses = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  lenses.color.setScalar(2.8);
  panel(lenses, .42, .84, 0, 2.07, .125);
  batchParts(group);
  scene.add(group);
}

function finishBridge({ scene, track, trackId, wallAt, land, name }, state, materials) {
  const { steel, black, stripe, aluminum, style } = materials;
  const bridge = new THREE.Group();
  bridge.name = 'Start gantry';
  const { box, beam, panel } = construction(bridge);
  const grid = track.pit ? track.startM / track.ds : 0;
  const k = Math.floor(grid);
  const atGrid = (a, b) => THREE.MathUtils.lerp(a, b, grid - k);
  const a = land.at(k, 0), b = land.at(k + 1, 0);
  bridge.position.set(atGrid(a.x, b.x), atGrid(a.h, b.h), -atGrid(a.y, b.y));
  bridge.rotation.y = track.pit ? Math.atan2(b.y - a.y, b.x - a.x) : a.yaw;
  function support(side) {
    const wall = atGrid(wallAt(k, side), wallAt(k + 1, side));
    return wall + (side === track.pit?.side ? .25 : 1.25);
  }
  // The adjacent return lane at Michigan leaves no room for a left upright.
  const cantilever = trackId === 'michigan';
  const right = support(-1), left = cantilever ? -6 : -support(1);
  const span = right - left, center = (right + left) / 2;
  const signage = fascia(name, style, cantilever ? 1024 : 2048);
  for (const z of cantilever ? [right] : [left, right]) {
    // Keep the full width of the foot on the pit divider.
    const width = -Math.sign(z) === track.pit?.side ? .44 : 1;
    const foot = bridge.localToWorld(new THREE.Vector3(0, 0, z));
    const depth = track.pit ? Math.max(0, foot.y - land.groundHeight(foot.x, -foot.z)) : 0;
    box(black, 1.2, 1.39 + depth, width, 0, .62 - depth / 2, z);
    box(stripe, 1.24, .21, width + .02, 0, 1.11, z);
    for (const x of [-.43, .43]) box(steel, .18, 8, .22, x, 4, z);
    for (let i = 0; i < 8; i++) {
      const x = i % 2 ? -.43 : .43;
      beam(aluminum, [x, i, z], [-x, i + 1, z], .11);
    }
  }
  const boardWidth = cantilever ? 12 : span + .25;
  const boardCenter = track.pit ? center : 0;
  box(steel, 1.04, 2.13, boardWidth, 0, 6.85, boardCenter);
  for (const side of [-1, 1]) {
    const x = .46 * side;
    box(steel, .16, .18, span + .3, x, 5.72, center);
    box(steel, .16, .18, span + .3, x, 7.98, center);
    if (cantilever) {
      box(steel, .18, 3.6, .21, x, 9.6, right);
      for (const z of [left, 6]) beam(steel, [x, 11.32, right], [x, 8, z], .085);
    }
    panel(signage, boardWidth, 2.17, .57 * side, 6.85, boardCenter, side * Math.PI / 2);
  }
  for (let z = left; z < right; z += 1.8) {
    const end = Math.min(z + 1.8, right);
    beam(aluminum, [-.46, 5.72, z], [.46, 5.72, end], .09);
    if (cantilever && z > 5) beam(aluminum, [0, 5.72, z], [0, 7.98, end], .12);
  }
  box(black, .72, 1.36, 4.68, -.14, 5, 0);
  for (const y of [4.39, 5.61]) box(steel, .14, .065, 4.68, .24, y, 0);
  for (let i = 0; i <= 5; i++) box(steel, .09, 1.2, .045, .24, 5, (i - 2.5) * .91);
  state.offM = startSignals(false);
  state.onM = startSignals(true);
  const lenses = new THREE.PlaneGeometry(.62, 1.2);
  for (let i = 0; i < 5; i++) {
    const pod = new THREE.Group();
    const z = (i - 2) * .9;
    pod.position.set(-.52, 5, z);
    pod.rotation.y = -Math.PI / 2;
    pod.add(new THREE.Mesh(lenses, state.offM));
    for (let j = 0; j < 4; j++) box(steel, .07, .035, .54, .23, 4.58 + .08 * j, z);
    for (const y of [5.62, 5]) box(steel, .23, .034, .67, -.61, y, z);
    bridge.add(pod);
    state.lights.push(pod);
  }
  batchParts(bridge);
  scene.add(bridge);
}

function buildingFront(track, side, [x0, d0, x1, d1], heightAt) {
  const h0 = heightAt(x0), h1 = heightAt(x1);
  const run = Math.hypot(x1 - x0, d1 - d0), rise = h1 - h0;
  return {
    x: track.X[0] + (x0 + x1) / 2, y: track.Y[0] + side * (d0 + d1) / 2, h: (h0 + h1) / 2,
    yaw: Math.atan2(side * (d1 - d0), x1 - x0), grade: rise / run, length: Math.hypot(run, rise),
  };
}

// Each building faces the track at local z = 0.
function foundation({ scene, track, land, halfWidth }, side, site, length, front, cement, back = 12) {
  const cos = Math.cos(site.yaw), sin = Math.sin(site.yaw);
  // Allow for the roof overhang on a grade. The Spa gallery extends 2.12 m behind the base.
  const end = length / 2 + (track.pit?.side === side ? .8 : 2);
  for (let i = 0; i < track.N; i++) {
    const dx = track.X[i] - site.x, dy = track.Y[i] - site.y;
    const x = dx * cos + dy * sin;
    const z = side * (dy * cos - dx * sin);
    const gap = Math.hypot(Math.max(0, Math.abs(x) - end), Math.max(0, -front - z, z - back - 2.2));
    if (gap < halfWidth + 2.5 + track.ds * .5) return null;
  }
  const group = new THREE.Group();
  group.position.set(site.x, site.h, -site.y);
  group.rotation.set(0, site.yaw + (side < 0 ? Math.PI : 0), Math.atan(site.grade ?? track.HD[0]) * side, 'YXZ');
  // The slope behind the pits can fall away from the straight.
  const corner = new THREE.Vector3();
  let depth = 1;
  for (let x = -length / 2; x <= length / 2; x += 4) {
    for (const z of [-back, 0, front]) {
      corner.set(x, 0, z).applyQuaternion(group.quaternion).add(group.position);
      depth = Math.max(depth, corner.y - land.groundHeight(corner.x, -corner.z) + .6);
    }
  }
  group.userData.foundationDepth = depth;
  const base = new THREE.Mesh(new THREE.BoxGeometry(length, depth, back + front), cement);
  base.position.set(0, -depth / 2 - .05, (front - back) / 2);
  base.receiveShadow = true;
  group.add(base);
  scene.add(group);
  return group;
}

function audience(group, length, height, level) {
  const center = group.localToWorld(new THREE.Vector3(0, height, -3));
  const direction = new THREE.Vector3(1, 0, 0).applyQuaternion(group.quaternion);
  return { center, direction, halfLength: length / 2, level };
}

function grandstand(circuit, state, materials) {
  const { steel, black, stripe, aluminum, cement, style } = materials;
  const { track, trackId, land, halfWidth } = circuit;
  const length = style.sections * 12, side = track.pit ? -track.pit.side : 1;
  let site;
  if (track.pit) {
    // Scale the center along the course. Preserve the seat spacing and the access aisle behind the rail.
    const [forward, slope] = grandstandFront[trackId];
    const center = forward * track.scale, half = length / 2;
    const front = [center - half, 18.5 - half * slope, center + half, 18.5 + half * slope];
    site = buildingFront(track, side, front, circuit.trackH);
  } else site = land.at(0, halfWidth + 13);
  const group = foundation(circuit, side, site, length, 2, cement);
  if (!group) return;
  group.name = 'Grandstand';
  state.audience = audience(group, length, 4.2, 1);
  const { box, beam, panel } = construction(group, aluminum);
  materials.spectators.stand(group, style.sections);
  const brand = fascia('Formula Electric', style);
  const university = fascia('Berkeley', style);
  const roofing = canvasTex(512, 128, (c, w, h) => {
    c.fillStyle = '#a9b4bb';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) {
      c.fillStyle = '#788793';
      c.fillRect(x, 0, 5, h);
      c.fillStyle = '#d0d5d6';
      c.fillRect(x + 5, 0, 2, h);
    }
    c.fillStyle = '#48545e';
    for (let y = 0; y < h; y += 32) c.fillRect(0, y, w, 2);
  }, true);
  roofing.repeat.x = style.sections;
  box(cement, length + .4, 2.2, 14.5, 0, -.16, -6.6);
  box(black, length, 9.29, .5, 0, 4.62, -12.6);
  circuit.scenery.addWall(group, length, 0, 9.25, -12.6);
  const roof = box(new THREE.MeshLambertMaterial({ map: roofing }), length + 2.4, .23, 16, 0, 10.25, -6.2);
  roof.rotation.x = -.132;
  box(aluminum, length + 2.4, .64, .23, 0, 11.22, 1.76);
  box(stripe, length + 2.42, .21, .25, 0, 10.99, 1.76);
  for (let i = 0; i < 12; i++) {
    box(black, length, .45, 1.04, 0, 1.06 + .46 * i, -.54 - i * 1.01);
  }
  for (let section = 0; section < style.sections; section++) {
    const x = section * 12 - length / 2 + 6;
    panel(section % 3 === 1 ? university : brand, 11.89, .87, x, 1.69, .76);
    for (let row = 0; row < 12; row++) {
      const y = 1.285 + row * .46, z = -.785 - row * 1.01;
      box(steel, 10.26, .12, .17, x, y + .35, z);
      for (let i = -2; i <= 2; i++) box(steel, .097, .315, .16, x + 2.41 * i, y + .15, z);
    }
  }
  for (let i = 0; i <= style.sections; i++) {
    const x = i * 12 - length / 2;
    box(steel, .28, 11.7, .31, x, 5.85, -12.1);
    box(aluminum, .16, 10.92, .16, x, 5.46, .24);
    box(steel, .23, .38, .26, x, 10.17, .24);
    beam(aluminum, [x, 9.24, -12], [x, 11.04, 1.65], .21);
    beam(steel, [x, 8.1, -12], [x, 10.42, 1.65], .14);
    beam(aluminum, [x, 10.42, 1.65], [x, 11.04, 1.65], .12);
    for (let j = 0; j < 5; j++) {
      const z = -12 + 2.73 * j;
      beam(aluminum, [x, 8.1 + .464 * j, z], [x, 9.6 + .36 * j, z + 2.73], .085);
    }
    beam(aluminum, [x, 11.7, -12], [x, 11.43, 1.72], .076);
    beam(steel, [x, 8.34, .24], [x, 9.64, -3.08], .14);
    if (i < style.sections) {
      for (const end of [x, x + 12]) beam(steel, [end, 9.15, -12.11], [x + 6, 6.58, -12.11], .11);
    }
    beam(aluminum, [x, 2.24, -.4], [x, 7.3, -11.51], .055);
    for (const row of [0, 3, 6, 9, 11]) {
      box(aluminum, .048, 1, .048, x, 1.75 + .46 * row, -.4 - 1.01 * row);
    }
    if (i === 0 || i === style.sections) continue;
    box(aluminum, .055, 3.7, .055, x, 13.13, 1.45);
    addFlag(group, state.flags, i % 2 ? materials.navyFlag : materials.goldFlag, x, 14.17, 1.45);
  }
  for (const [y, z] of [[9.34, -5], [10, -1.17], [10.42, 1.65]]) box(steel, length, .095, .096, 0, y, z);
  for (const y of [1.37, 1.75, 2.11]) box(aluminum, length, .041, .042, 0, y, .69);
  for (let x = -length / 2; x <= length / 2; x += 2) box(steel, .045, 1.1, .044, x, 1.64, .68);

  // Preserve the small figure on the roof edge.
  const robe = new THREE.MeshLambertMaterial({ color: 0xedeae6 });
  for (const [r, h, y] of [[.32, 1.1, 12.04], [.17, .38, 12.67]]) {
    const part = new THREE.Mesh(new THREE.ConeGeometry(r, h, 32), robe);
    part.position.set(length / 2 - 2, y, 1.6);
    group.add(part);
  }
  box(new THREE.MeshLambertMaterial({ color: 0x8a1c1c }), .47, .08, .47, length / 2 - 2, 12.17, 1.6);
  batchParts(group);
}

function createWindows(circuit, box, random, rooms = 16) {
  // Four panes share one room above each garage. The environment supplies the reflections.
  const evening = circuit.sky?.name === 'twilight';
  const glazing = canvasTex(rooms * 256, 128, (c, w, h) => {
    for (let room = 0; room < w; room += 256) {
      const tint = random(), detail = randomSequence(1 + Math.floor(tint * 1e6));
      const pillar = 91 + 62 * detail(), lights = detail() > .3, shade = Math.floor(detail() * 13);
      const lit = evening && lights;
      const interior = tint < .35 ? '#4d6067' : tint < .7 ? '#37505e' : '#64717a';
      const wall = c.createLinearGradient(0, 0, 0, h);
      wall.addColorStop(0, '#172833');
      wall.addColorStop(.45, lit ? (tint < .53 ? '#aa906d' : '#9da6a7') : interior);
      wall.addColorStop(1, '#152431');
      c.fillStyle = wall;
      c.fillRect(room, 0, 256, h);
      c.fillStyle = '#1c303a';
      c.fillRect(room + pillar, 18, 7, h);
      c.fillRect(room, h - 33, 256, 33);
      for (let x = room; x < room + 256; x += 64) {
        if (lights) {
          c.fillStyle = lit ? '#fffce8' : '#cfdfda';
          c.fillRect(x + 7, 26, 50, lit ? 3 : 2);
        }
        if (detail() < .6) {
          const center = x + 22 + detail() * 20;
          c.fillStyle = '#192633';
          c.fillRect(center - 14, 76, 28, 15);
          c.fillRect(center - 2, 90, 4, 6);
        }
        const slats = detail() < .36 ? 0 : Math.floor(shade + detail() * 6);
        c.fillStyle = '#51616a';
        c.fillRect(x, 0, 64, slats * 6);
        c.fillStyle = '#a4b1b6aa';
        for (let i = 0; i < slats; i++) c.fillRect(x, i * 6, 64, 2);
        c.fillStyle = '#07182199';
        c.fillRect(x, slats * 6, 64, 2);
        c.fillRect(x, 0, 3, h);
        c.fillRect(x + 61, 0, 3, h);
      }
    }
    const recess = c.createLinearGradient(0, 0, 0, h);
    recess.addColorStop(0, '#020710dc');
    recess.addColorStop(.26, '#02071000');
    recess.addColorStop(.7, '#02071000');
    recess.addColorStop(1, '#020710a6');
    c.fillStyle = recess;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#182833';
    for (const y of [17, h - 24]) c.fillRect(0, y, w, 2);
  }, true);
  const glass = new THREE.MeshStandardMaterial({ map: glazing, color: 0xb2bdc1, metalness: .44, roughness: .27 });
  if (evening) {
    glass.emissiveMap = glazing;
    glass.emissive.setRGB(1.04, .93, .78);
  }
  return function windows(w, h, depth, x, y, z) {
    tileFaces(box(glass, w, h, depth, x, y, z), rooms * 8, h);
  };
}

// The tension runs from the peak to the four reinforced corners.
function tentRoof(divisions) {
  const points = [], triangles = [], uv = [];
  const half = 3.11;
  const corners = [[-half, half], [half, half], [half, -half], [-half, -half]];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i], [bx, bz] = corners[(i + 1) % 4];
    const start = points.length / 3;
    points.push(0, 1.65, 0);
    uv.push(.5, 1 - 14 / 320);
    for (let row = 1; row <= divisions; row++) {
      const t = row / divisions;
      for (let col = 0; col <= row; col++) {
        const u = col / row, span = 4 * u * (1 - u);
        const sag = t * (1 - t) * (.24 + 1.04 * span);
        const fold = Math.sin(14 * u + 12 * t * (u - .5) + i) + .5 * Math.sin(11 * u - 5 * t);
        const crease = .13 * t * (1 - t) * span * fold;
        const drop = .032 * span * t ** 4;
        points.push(t * (ax + u * (bx - ax)), 1.65 * (1 - t) - sag + crease - drop, t * (az + u * (bz - az)));
        uv.push(.5 + (u - .5) * t * 496 / 512, 1 - (14 + 250 * t) / 320);
        if (col === row) continue;
        const k = start + row * (row + 1) / 2 + col;
        triangles.push(k - row, k, k + 1);
        if (col > 0) triangles.push(k - row - 1, k, k - row);
      }
    }
    // Give the hanging edge its own normals. Turn the hem back under the cloth.
    for (let col = 0; col <= divisions; col++) {
      const u = col / divisions, span = 4 * u * (1 - u);
      const x = ax + u * (bx - ax), z = az + u * (bz - az);
      const curl = span * (.027 + .018 * Math.sin(29 * u + i));
      const y = -.032 * span, drop = .26 + .013 * span * Math.cos(24 * u + i);
      const k = points.length / 3;
      for (const [depth, height, v] of [[0, 0, 264], [curl, drop - .025, 297], [curl + .016 * span, drop, 301]]) {
        points.push(x + (bz - az) * depth / 6.22, y - height, z - (bx - ax) * depth / 6.22);
        uv.push((8 + 496 * u) / 512, 1 - v / 320);
      }
      if (col) triangles.push(k - 3, k - 2, k, k, k - 2, k + 1, k - 2, k - 1, k + 1, k + 1, k - 1, k + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

// Each band contains one roof panel and its valance.
function tentFabric() {
  const map = canvasTex(512, 960, (c, w) => {
    for (const [i, color] of ['#20385c', '#eeede7', '#edb138'].entries()) {
      c.fillStyle = color;
      c.fillRect(0, 0, w, 320);
      const seam = c.createLinearGradient(250, 0, 262, 0);
      seam.addColorStop(0, '#ffffff00');
      seam.addColorStop(.39, '#ffffff22');
      seam.addColorStop(.52, '#09162528');
      seam.addColorStop(1, '#09162500');
      c.fillStyle = seam;
      c.fillRect(250, 14, 12, 250);
      for (const x of [8, 504]) {
        c.beginPath();
        c.moveTo(256, 14);
        c.lineTo(x, 264);
        c.lineTo(x, 304);
        c.strokeStyle = '#06112042';
        c.lineWidth = 7;
        c.stroke();
        c.strokeStyle = '#fff8e842';
        c.lineWidth = 3;
        c.stroke();
      }
      c.fillStyle = '#0716273b';
      c.fillRect(0, 262, w, 6);
      c.fillRect(0, 297, w, 7);
      c.fillStyle = i === 1 ? navy : white;
      c.fillRect(0, 289, w, 4);
      c.fillStyle = '#ffffff70';
      c.fillRect(0, 268, w, 1);
      c.fillRect(0, 295, w, 1);
      c.translate(0, 320);
    }
  });
  const fabric = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  return function cloth(geometry, color) {
    const mesh = new THREE.Mesh(geometry, fabric);
    cropPanel(mesh, 0, 1, (2 - color) / 3, (3 - color) / 3);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  };
}

// The four scissor trusses support the ribs. Offset the crossed bars at each hinge.
function tentFrame({ box, beam }, { aluminum, steel, black }, x) {
  const foot = new THREE.CylinderGeometry(.43, .5, 1, 8);
  box(steel, .15, .16, .15, x, 4.76, -3.3).geometry = foot;
  for (const side of [-1, 1]) {
    const u = x + side * 2.96, v = -3.3 + side * 2.96;
    box(aluminum, 5.92, .037, .076, x, 3.09, v);
    box(aluminum, .076, .037, 5.92, u, 3.09, -3.3);
    for (const z of [-.34, -6.26]) {
      box(black, .3, .13, .3, u, .105, z).geometry = foot;
      box(steel, .204, .032, .204, u, .186, z);
      box(aluminum, .057, 1.1, .057, u, .74, z);
      box(aluminum, .075, 1.89, .075, u, 2.19, z);
      for (const y of [1.26, 2.7, 3.08]) box(black, .115, .107, .115, u, y, z);
      beam(aluminum, [u, 3.08, z], [x, 4.71, -3.3], .047);
    }
    for (let j = -2; j < 2; j++) {
      const a = j * 1.48, b = a + 1.48;
      for (const d of [-1, 1]) {
        const low = d < 0 ? a : b, high = d < 0 ? b : a;
        beam(aluminum, [x + low, 2.7, v + d * .02], [x + high, 3.08, v + d * .02], .035);
        beam(aluminum, [u + d * .02, 2.7, low - 3.3], [u + d * .02, 3.08, high - 3.3], .035);
      }
      if (j > -2) {
        box(steel, .08, .077, .093, x + a, 2.7, v);
        box(steel, .093, .077, .08, u, 2.7, a - 3.3);
      }
    }
  }
}

// Keep soft contact at each weighted foot beyond the range of the shadow map.
function tentShade(group) {
  const axis = [-3.58, -3.27, -3.07, -2.85, -2.65, -2, 0, 2, 2.65, 2.85, 3.07, 3.27, 3.58];
  const n = axis.length;
  const geometry = new THREE.PlaneGeometry(1, 1, n - 1, n - 1).rotateX(-Math.PI / 2);
  const colors = [];
  for (const [j, z] of axis.entries()) for (const [i, x] of axis.entries()) {
    geometry.attributes.position.setXYZ(j * n + i, x, 0, z);
    const edge = Math.max(Math.abs(x), Math.abs(z));
    const foot = Math.hypot(Math.abs(x) - 2.96, Math.abs(z) - 2.96);
    const shade = .31 * (1 - THREE.MathUtils.smoothstep(edge, 1.6, 3.58));
    colors.push(.007, .009, .016, shade + .57 * (1 - THREE.MathUtils.smoothstep(foot, .13, .41)));
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetUnits: -1,
  });
  const shadows = new THREE.InstancedMesh(geometry, material, 6);
  group.add(shadows);
  return shadows;
}

// Ties hold the banner at the corners. The free edges sag between the ties.
function terraceBanner(group, { box, beam }, { aluminum, steel }, banner, x) {
  const geometry = new THREE.PlaneGeometry(5.68, .76, 24, 4);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i), v = uv.getY(i), slack = 4 * u * (1 - u);
    const ripple = .019 * Math.sin(28 * u + 2 * v + x) + .011 * Math.sin(52 * u - v);
    position.setY(i, position.getY(i) - slack * (.039 + .023 * v));
    position.setZ(i, slack * (.024 + ripple) + .018 * v * (1 - v));
  }
  geometry.computeVertexNormals();
  const cloth = new THREE.Mesh(geometry, banner);
  cloth.position.set(x, .7, -.276);
  cloth.castShadow = cloth.receiveShadow = true;
  group.add(cloth);
  for (const y of [.32, 1.08]) {
    box(steel, 5.92, .048, .048, x, y, -.34);
    for (const side of [-1, 1]) beam(aluminum, [x + 2.96 * side, y, -.34], [x + 2.825 * side, y, -.274], .024);
  }
}

function pennants(group, { box, beam }, steel, cloth, x) {
  const height = u => 2.91 - .14 * (1 - u * u);
  for (const side of [-1, 1]) box(steel, .09, .041, .125, x + 2.96 * side, 2.91, -.303);
  for (let i = 0; i < 9; i++) {
    const a = 2 * i / 9 - 1, b = a + 2 / 9;
    beam(steel, [x + a * 2.96, height(a), -.253], [x + b * 2.96, height(b), -.253], .014);
    const geometry = new THREE.BufferGeometry();
    const twist = .041 * Math.sin(2.1 * i + x);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
      -.15, 0, 0, .15, 0, 0, -.077, -.135, .027, .077, -.135, -.011, .04, -.276, twist,
    ], 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([.35, .6, .65, .6, .42, .45, .58, .45, .5, .3], 2));
    geometry.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3]);
    geometry.computeVertexNormals();
    const flag = cloth(geometry, (i + (x > 0 ? 1 : 0)) % 3);
    flag.position.set(x + (a + b) * 1.48, .5 * (height(a) + height(b)), -.253);
    flag.rotation.z = Math.atan2(height(b) - height(a), (b - a) * 2.96);
    group.add(flag);
  }
}

// The work light illuminates the two panels even when the canopy blocks the sun.
function workbench({ box, panel }, { black, steel, aluminum, stripe }, tools, lamp) {
  const board = new THREE.MeshStandardMaterial({
    map: tools, roughness: .55, metalness: .21, emissiveMap: tools, emissive: 0x898989,
  });
  return (x, floor, z) => {
    box(black, 2.43, .89, .66, x, floor + .445, z + .33);
    box(steel, 2.44, .79, .07, x, floor + 1.38, z + .04);
    box(aluminum, 2.49, .065, .77, x, floor + .928, z + .385);
    box(stripe, 2.46, .033, .018, x, floor + .866, z + .681);
    for (const side of [-1, 1]) {
      const middle = x + side * .594;
      const mounted = panel(board, 1.175, .588, middle, floor + 1.37, z + .079);
      cropPanel(mounted, 0, 1, side < 0 ? .5 : 0, side < 0 ? 1 : .5);
      box(steel, .038, 1.04, .065, x + side * 1.192, floor + 1.427, z + .063);
      box(black, 1.19, .49, .365, middle, floor + 1.99, z + .182);
      for (const edge of [-1, 1]) {
        const center = middle + edge * .293;
        box(steel, .577, .466, .035, center, floor + 1.99, z + .38);
        box(aluminum, .255, .022, .042, center, floor + 1.815, z + .41);
        for (let i = 0; i < 5; i++) {
          const y = floor + .192 + i * .145;
          box(steel, .57, .137, .032, center, y, z + .658);
          box(aluminum, .52, .018, .042, center, y + .048, z + .69);
        }
      }
      box(lamp, 1.083, .018, .074, middle, floor + 1.731, z + .305).castShadow = false;
    }
  };
}

// The short Michigan straight has room for an event paddock on the right.
function paddock(circuit, state, materials) {
  const group = foundation(circuit, -1, circuit.land.at(0, -circuit.halfWidth - 14), 60, 2, materials.cement);
  if (!group) return;
  group.name = 'Michigan paddock';
  state.audience = audience(group, 52, 1.6, .36);
  const { steel, aluminum, stripe, cement, style } = materials;
  const parts = construction(group, aluminum);
  const { box, panel } = parts;
  const cloth = tentFabric(), shadows = tentShade(group);
  const roof = tentRoof(14);
  group.updateMatrixWorld();
  const serviceAreas = [];
  const bench = workbench(parts, materials, circuit.surfaces.tools, new THREE.MeshBasicMaterial({ color: 0xfffce6 }));
  const banner = fascia('Berkeley', style);
  banner.side = THREE.DoubleSide;
  box(cement, 60, .36, 11, 0, -.14, -3.7);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = side * (10.5 + i * 6.6);
      const color = (i + (side > 0 ? 1 : 0)) % 3;
      const canopy = cloth(roof.clone(), color);
      canopy.rotation.y = (i + side) * Math.PI / 2;
      canopy.position.set(x, 3.17, -3.3);
      group.add(canopy);
      tentFrame(parts, materials, x);
      shadows.setMatrixAt(i + (side > 0 ? 3 : 0), new THREE.Matrix4().makeTranslation(x, .041, -3.3));
      if (i === 1) {
        serviceAreas.push(x);
        bench(x + .26 * side, .04, -5.93);
        materials.spectators.service(group, x, side);
      } else {
        // Stagger the seats for sight lines. Keep both rows seated at the far end.
        for (let row = 0; row < 2; row++) {
          const y = .35 + row * .49, z = -1.53 - row * 1.65;
          const center = x + side * (row ? .16 : -.16), rail = z - .08;
          box(steel, 5.58, y, 1.61, x, y / 2, z);
          box(aluminum, 4.78, .1, .177, center, y + .369, rail);
          for (const dx of [-2, 0, 2]) box(steel, .096, .33, .154, center + dx, y + .16, rail);
          materials.spectators.terrace(group.matrixWorld, center, y, rail, side > 0 && i === 2 ? 0 : row);
        }
        terraceBanner(group, parts, materials, banner, x);
        if (i === 2) pennants(group, parts, steel, cloth, x);
      }
    }
    box(aluminum, .09, 7.36, .09, side * 6.05, 3.68, -.42);
    addFlag(group, state.flags, side > 0 ? materials.navyFlag : materials.goldFlag, side * 6.05, 6.57, -.42);
  }
  addPaddockEquipment(group, circuit.track, serviceAreas);
  box(new THREE.MeshLambertMaterial({ color: white }), 11.4, 4.4, 5.7, 0, 2.21, -3.5);
  const windows = createWindows(circuit, box, randomSequence(circuit.track.N), 2);
  windows(12, 1.62, 6.1, 0, 3.53, -3.5);
  box(stripe, 12.1, .24, 6.34, 0, 4.45, -3.5);
  for (let i = -3; i <= 3; i++) box(aluminum, .08, 1.62, .12, 1.95 * i, 3.53, -.42);
  panel(fascia('Formula Electric', style), 11.34, 1.3, 0, 2.04, -.62);
  batchParts(group);
}

function precastConcrete() {
  const random = randomSequence(2943);
  const map = canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = '#d5d5d0';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) {
      c.fillStyle = random() < .5 ? '#403a3205' : '#fafaff08';
      c.fillRect(random() * w, 0, 1 + 6 * random(), random() * h);
    }
    for (let i = 0; i < 5000; i++) {
      c.fillStyle = random() < .5 ? '#39352a17' : '#ffffff36';
      c.fillRect(random() * w, random() * h, 1 + random(), 1);
    }
    for (const x of [0, w / 2]) {
      c.fillStyle = '#5b5d5e';
      c.fillRect(x, 0, 2, h);
      c.fillStyle = '#f1f0e9';
      c.fillRect(x + 2, 0, 2, h);
      for (const y of [28, h - 28]) for (const off of [24, w / 2 - 24]) {
        c.fillStyle = '#a1a299';
        c.beginPath();
        c.arc(x + off, y, 2.5, 0, 2 * Math.PI);
        c.fill();
      }
    }
  }, true);
  return new THREE.MeshLambertMaterial({ map });
}

const bayWidth = 8;

// Bake the loss of skylight into the static surfaces after the garage parts share one local frame.
function shadeGarages(group, wall, floor, length) {
  const { smoothstep } = THREE.MathUtils;
  for (const mesh of group.children) {
    if (mesh.material !== wall && mesh.material !== floor) continue;
    const isFloor = mesh.material === floor;
    mesh.name = isFloor ? 'Garage floors' : 'Garage cladding';
    mesh.material.vertexColors = true;
    const { position } = mesh.geometry.attributes;
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      const depth = Math.max(0, -z);
      const offset = Math.abs((x + length / 2) % bayWidth - bayWidth / 2);
      let light = 1, warmth = 0;
      if (y < 4.21 && depth < 7.49 && Math.abs(x) < length / 2 - .04) {
        const daylight = Math.exp(-.51 * depth);
        const clearance = isFloor ? 3.81 - offset : Math.min(y - .07, 4.16 - y);
        const edge = Math.min(clearance, 7.44 - depth);
        const contact = .49 + .51 * smoothstep(edge, 0, .85);
        // Each row of ceiling fixtures runs above one side of the service aisle.
        const lamp = 1 - smoothstep(Math.abs(offset - 1.85), .1, 2.2);
        light = contact * (.20 + .78 * daylight + .15 * lamp);
        warmth = .17 * (1 - daylight);
      }
      colors[3 * i] = light * (1 + warmth);
      colors[3 * i + 1] = light;
      colors[3 * i + 2] = light * (1 - warmth);
    }
    mesh.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
}

function serviceShelves(box, { steel, black, aluminum, stripe }, x, side, depth) {
  const rail = x + side * 3.43;
  for (const dx of [-.28, .28]) {
    for (const dz of [-.84, .84]) box(steel, .048, 2.12, .048, rail + dx, 1.13, depth + dz);
  }
  for (let row = 0; row < 4; row++) {
    const y = .23 + .53 * row;
    box(steel, .64, .048, 1.73, rail, y, depth);
    for (const dz of [-.405, .405]) {
      if (row === 3 && dz * side > 0) continue;
      const z = depth + dz;
      const h = (row + side) % 2 ? .31 : .23;
      box(black, .52, h, .75, rail, y + .024 + h / 2, z);
      box(row === 1 ? stripe : steel, .54, .046, .762, rail, y + h - .022, z);
      for (const latch of [-.23, .23]) box(aluminum, .021, .069, .057, rail - side * .27, y + h - .026, z + latch);
    }
  }
}

// The service crew stays on the garage floor and clear of the curb along the apron.
function garageCrew(group, spectators, openBays) {
  const crew = new THREE.Group();
  group.getWorldQuaternion(crew.quaternion);
  group.localToWorld(crew.position.set(0, .03, 2.7));
  for (const [i, { x, door }] of openBays.entries()) {
    if (door > .58) continue;
    const side = i % 2 ? 1 : -1;
    spectators.service(crew, x + side * 1.92, side);
  }
}

function pitLane(circuit, materials) {
  const { track, land, halfWidth } = circuit;
  const pitSide = track.pit?.side ?? -1;
  const site = track.pit
    ? buildingFront(track, pitSide, track.pit.garage, track.pit.heightAtForward)
    : land.at(0, -halfWidth - 15);
  const bayCount = track.pit ? Math.round(site.length / bayWidth) : 14;
  const length = bayCount * bayWidth, half = length / 2;
  const teamBay = Math.floor(bayCount / 2);
  // Shorten the rear offices beside the final turn at Donington. Keep the work area at full depth.
  const cutback = track.pit && circuit.trackId === 'donington' ? 2 : 0;
  const apron = track.pit ? 4.45 : 4.48;
  const group = foundation(circuit, pitSide, site, length, track.pit ? apron - .05 : 5, materials.cement, 12 - cutback);
  if (!group) return;
  group.name = 'Pit garages';
  const { steel, black, stripe, aluminum, cement, style } = materials;
  const parts = construction(group, aluminum);
  const { box, beam, panel } = parts;
  const wall = precastConcrete();
  // The bays share their panels and floors until the final batch receives its vertex colors.
  const panels = new Map();
  const bayFloor = new THREE.PlaneGeometry(7.64, 7.37, 24, 22);
  const cladding = (w, h, d, x, y, z) => {
    const mesh = box(wall, w, h, d, x, y, z);
    const key = `${w},${h},${d},${y < 4.2}`;
    if (panels.has(key)) mesh.geometry = panels.get(key);
    else {
      const segments = y < 4.2 ? [Math.ceil(w / .65), 8, Math.ceil(d / .6)] : [];
      tileFaces(mesh, 4, 2, segments);
      panels.set(key, mesh.geometry);
    }
  };
  const random = randomSequence(circuit.track.N + 3);
  const windows = createWindows(circuit, box, random);
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 2.1, 2.2) });
  const bench = workbench(parts, materials, circuit.surfaces.tools, lamp);
  const interior = wallMaterial(circuit.surfaces.concrete, .0017);
  interior.side = THREE.FrontSide;
  interior.roughness = .94;
  interior.color.setHex(0x888782);
  interior.polygonOffset = true;
  interior.polygonOffsetUnits = -1;
  const bays = new THREE.MeshLambertMaterial({ map: canvasTex(track.pit ? 144 * bayCount : 2048, 128, (c, w, h) => {
    const width = w / bayCount;
    for (let i = 0; i < bayCount; i++) {
      const x = width * i;
      c.fillStyle = i === teamBay ? amber : style.base;
      c.fillRect(x, 0, width + 1, h);
      c.fillStyle = i === teamBay ? navy : white;
      c.font = 'italic 900 94px Arial,sans-serif';
      c.textAlign = 'center';
      const number = pitSide > 0 ? i + 1 : bayCount - i;
      c.fillText(String(number).padStart(2, '0'), x + width / 2, 99);
    }
  }) });
  const shutter = new THREE.MeshLambertMaterial({ map: canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#53606a'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < h; i += 8) {
      c.fillStyle = '#79858d'; c.fillRect(0, i, w, 2);
      c.fillStyle = '#30373d'; c.fillRect(0, i + 6, w, 2);
    }
    c.fillStyle = style.stripe; c.fillRect(0, 115, w, 18);
    const edge = c.createLinearGradient(0, 0, w, 0);
    for (const [t, shade] of [[0, '#080c16ab'], [.09, '#080c1600'], [.83, '#080c1600'], [1, '#080c168d']]) edge.addColorStop(t, shade);
    c.fillStyle = edge; c.fillRect(0, 0, w, h);
    const lintel = c.createLinearGradient(0, 0, 0, h);
    lintel.addColorStop(0, '#080e17cf');
    lintel.addColorStop(.31, '#080e1700');
    lintel.addColorStop(.84, '#080e1700');
    lintel.addColorStop(1, '#080e1777');
    c.fillStyle = lintel;
    c.fillRect(0, 0, w, h);
  }) });
  box(cement, length + 1, .38, 7.6 + apron, 0, -.12, (apron - 7.6) / 2);
  box(stripe, length, .015, .12, 0, .078, apron - .23);
  const rearWall = -9.94 + cutback / 2;
  cladding(length, 6, 5 - cutback, 0, 2.3, rearWall);
  // The solid base, rear wall, upper windows and roof overlap at this section.
  const facade = { bottom: -group.userData.foundationDepth + .1, top: 8.45, z: -7.6, clearance: 13 };
  circuit.scenery.addWall(group, length, -.7, 5.3, rearWall, facade);
  if (circuit.trackId === 'spa') {
    // At Spa the rear exits open above a steep bank. A service gallery links the garages.
    box(cement, length, .23, 1.76, 0, -.055, -13.2);
    box(steel, length, .25, .12, 0, -.055, -14.06);
    for (const y of [.61, 1.18]) {
      box(steel, length, .07, .07, 0, y, -14.02);
      for (const end of [-half + .06, half - .06]) box(steel, .07, .07, 1.62, end, y, -13.24);
    }
    windows(length - .4, 1.18, .16, 0, 2.16, -12.49);
    box(steel, length, .11, .3, 0, 1.54, -12.52);
    box(black, length, .16, .5, 0, 2.82, -12.62);
    box(black, length, .41, .52, 0, 4.91, -12.62);
    box(stripe, length, .12, .54, 0, 4.71, -12.62);
    for (let x = -half; x <= half; x += 2) {
      box(steel, .065, 1.17, .065, x, .62, -14.02);
      if ((x + half) % bayWidth) {
        box(aluminum, .085, 1.22, .12, x, 2.16, -12.57);
        continue;
      }
      cladding(.39, 4.67, .47, x, 2.37, -12.6);
      beam(steel, [x, -1.28, -11.93], [x, -.13, -13.99], .17);
    }
    for (let i = 0; i < bayCount; i++) {
      const x = (i + .5) * bayWidth - half;
      if (i % 2) {
        box(black, 3.68, .73, .15, x, 3.74, -12.48);
        for (const y of [3.49, 3.71, 3.93]) box(steel, 3.57, .1, .18, x, y, -12.57);
      } else {
        const door = x + 2;
        box(black, 1.82, 2.71, .27, door, 1.415, -12.58);
        box(steel, 1.61, 2.57, .13, door, 1.34, -12.69);
        box(aluminum, .68, .09, .1, door + .29, 1.15, -12.79);
        cropPanel(panel(bays, .98, .73, door, 3.56, -12.48, Math.PI), i / bayCount, (i + 1) / bayCount);
      }
    }
  }
  box(black, length + .35, 1.08, 12.7 - cutback, 0, 4.7, -5.6 + cutback / 2);
  box(stripe, length + .4, .17, 12.76 - cutback, 0, 4.19, -5.6 + cutback / 2);
  box(steel, length + .45, .12, .33, 0, 4.05, .63);
  const openBays = [];
  for (let i = 0; i < bayCount; i++) {
    const x = (i + .5) * bayWidth - half;
    cropPanel(panel(bays, 1.27, .93, x - 2.9, 4.71, .8), i / bayCount, (i + 1) / bayCount);
    const door = i === teamBay || i === bayCount - 1 ? 0 : random();
    if (door < .72) {
      openBays.push({ x, door });
      // A passage and a workbench occupy opposite ends of the back wall.
      const side = i % 3 ? 1 : -1;
      bench(x + side * (1.26 + door), .07, -7.38);
      if (i % 2) serviceShelves(box, materials, x, side, -1.36);
      const exit = x - side * 1.97;
      box(black, 1.24, 2.42, .086, exit, 1.26, -7.38);
      box(steel, 1.11, 2.34, .052, exit, 1.24, -7.31);
      box(black, .83, .54, .052, exit, 1.74, -7.277);
      box(aluminum, .93, .047, .081, exit, 1.08, -7.24);
      box(stripe, 7.62, .115, .033, x, 2.65, -7.41);
      const floor = new THREE.Mesh(bayFloor, interior);
      floor.position.set(x, .071, -3.74);
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      group.add(floor);
      for (const dx of [-1.85, 1.85]) {
        box(steel, .092, .095, 7.39, x + dx, 4.075, -3.7);
        for (const z of [-.98, -3.32, -5.66]) {
          box(steel, 2.49, .086, .24, x + dx, 3.986, z);
          box(lamp, 2.42, .038, .21, x + dx, 3.926, z).castShadow = false;
        }
        const wallX = x + Math.sign(dx) * 3.782;
        box(steel, .072, .21, 7.38, wallX, .18, -3.71);
        box(stripe, .045, .098, 7.38, wallX, 2.65, -3.71);
      }
    }
    if (door > .52) {
      // An open roller shutter exposes only the lower part of its paint and slats.
      const drop = door >= .72 ? 4.1 : .65 + (door - .52) * 15;
      const roller = panel(shutter, 7.68, drop, x, 4.15 - drop / 2, .03);
      roller.castShadow = true;
      const uv = roller.geometry.attributes.uv;
      for (let j = 0; j < uv.count; j++) uv.setY(j, uv.getY(j) * drop / 4.1);
      box(steel, 7.68, .075, .1, x, 4.15 - drop, .04);
    }
    for (const dx of [-3.77, 3.77]) box(steel, .11, 4.03, .23, x + dx, 2.04, .073);
    cladding(.38, 4.3, 8, x - 4, 2.09, -3.44);
    box(aluminum, .09, .016, 3.3, x - 4, .078, 2.29);
    box(stripe, .4, .44, .94, x - 4, 1.2, .11);
    if (i % 2 === 1) {
      // Route the shutter controls down the column from the motor housing.
      box(steel, .065, 2.08, .07, x - 4, 3.01, .58);
      box(black, .22, .42, .14, x - 4, 1.85, .62);
      box(aluminum, .17, .32, .05, x - 4, 1.85, .69);
      box(stripe, .09, .09, .05, x - 4, 1.79, .73);
    }
  }
  if (bayCount % 2) {
    // The equipment model puts the team console 4 m to the right of its origin.
    // With an odd number of bays the team occupies the center of the building.
    const equipment = new THREE.Group();
    equipment.position.x = -bayWidth / 2;
    group.add(equipment);
    addGarageEquipment(equipment, openBays.map(({ x, door }) => ({ x: x + bayWidth / 2, door })), track);
  } else addGarageEquipment(group, openBays, track);
  cladding(.38, 4.3, 8, length / 2, 2.09, -3.44);
  cladding(length + .43, .37, 13.62 - cutback, 0, 5.31, -5.54 + cutback / 2);
  windows(length, 2.8, 12.02 - cutback, 0, 6.83, -6 + cutback / 2);
  cladding(length + 1.15, .39, 14.4 - cutback, 0, 8.33, -5.6 + cutback / 2);
  box(steel, length + 1.19, .16, 14.47 - cutback, 0, 8.07, -5.6 + cutback / 2);
  for (let x = -half; x <= half; x += 2) {
    box(aluminum, .065, 2.68, .13, x, 6.75, .04);
    box(steel, .046, .98, .045, x, 5.97, 1.02);
  }
  for (const side of [-1, 1]) {
    for (let z = -12 + cutback; z < 0; z += 2) box(aluminum, .12, 2.68, .075, side * half, 6.75, z);
  }
  for (const y of [5.77, 6.05, 6.42]) box(steel, length, .048, .055, 0, y, 1.02);
  const tower = style.towerX;
  for (let i = 0; i < bayCount; i++) {
    const x = (i + .75) * bayWidth - half;
    beam(aluminum, [x, 7.65, .07], [x, 8.05, 1.49], .075);
    if (Math.abs(x - tower) < 9 || i % 2) continue;
    box(aluminum, 3.7, .94, 2.65, x, 8.82, -7);
    for (let j = 0; j < 3; j++) box(black, .8, .53, .08, x - 1.2 + j * 1.15, 8.82, -5.65);
  }
  // The control room has a recessed band of glazing under the roof.
  cladding(11.9, 4.52, 10, tower, 10.53, -5);
  windows(13.8, 2.79, 12, tower, 14, -4.96);
  box(steel, 14.06, .42, 12.25, tower, 12.61, -4.96);
  cladding(14.79, .36, 12.94, tower, 15.5, -4.96);
  box(stripe, 14.82, .15, 12.98, tower, 15.28, -4.96);
  for (let i = 0; i < 5; i++) box(aluminum, .079, 4 + i * .81, .079, tower - 5 + i * 1.4, 16, -3);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) box(aluminum, .093, 2.81, .13, tower + (i - 3.5) * 1.97, 14, -4.96 + side * 6);
    for (let i = -2; i <= 2; i++) box(aluminum, .1, 2.81, .09, tower + side * 6.9, 14, -4.96 + i * 2);
    for (let j = 0; j < 6; j++) box(steel, .1, .12, 6.45, tower + side * 5.96, 9.22 + j * .2, -4.5);
  }
  panel(fascia('Berkeley', style), 11.92, 1.49, tower, 11.6, .065);
  if (track.pit) garageCrew(group, materials.spectators, openBays);
  else materials.spectators.pit(group, openBays);
  batchParts(group);
  shadeGarages(group, wall, interior, length);
}

export function* buildVenue(circuit) {
  const spectators = createSpectators(circuit);
  const state = { lights: [], flags: [], carPosition: spectators.carPosition };
  const color = value => new THREE.MeshLambertMaterial({ color: value });
  const style = venueStyles[circuit.trackId];
  const materials = {
    style, spectators,
    steel: new THREE.MeshStandardMaterial({ color: 0x46505b, metalness: .51, roughness: .46 }),
    aluminum: new THREE.MeshStandardMaterial({ color: 0xb9bec3, metalness: .62, roughness: .33 }),
    black: color(0x19212a),
    stripe: color(style.stripe), cement: color(0x9a9c96),
    navyFlag: flagCloth(navy, amber), goldFlag: flagCloth(amber, navy),
  };
  finishBridge(circuit, state, materials);
  if (circuit.trackId === 'michigan') {
    paddock(circuit, state, materials);
    yield;
    buildMichiganEvent(circuit, { roof: tentRoof(10), spectators });
  } else {
    grandstand(circuit, state, materials);
    yield;
    pitLane(circuit, materials);
    if (circuit.track.pit) pitExitSignal(circuit, materials);
    yield;
    buildMarshalPosts(circuit, spectators, style);
    if (circuit.trackId === 'monza') seatParabolica(circuit.scene, state.flags, spectators);
    if (circuit.trackId === 'donington') spectators.bank(circuit.scene.getObjectByName('Donington viewing bank'));
  }
  spectators.finish();
  return state;
}

import * as THREE from 'three';
import { canvasTex, randomSequence } from './graphics.js';
import { marshalClearings } from './marshal.js';
import { prepareMichiganEvent } from './michigan-event.js';
import { buildSpeedway } from './speedway.js';
import { banking } from './banking.js';
import { roggia } from './roggia.js';
import { parabolica } from './parabolica.js';
import { parkBridge, viewingBank } from './park.js';

const steel = 0x474f54, silver = 0xb7bec0, ivory = 0xefece0, iron = 0x212930;

// Each site batches its beams and panels. The camera can cull each site independently.
function structure(group, cube, material, draw) {
  const parts = [], part = new THREE.Object3D();
  const axis = new THREE.Vector3(0, 0, 1), delta = new THREE.Vector3();
  function add(color) {
    part.updateMatrix();
    parts.push({ color, matrix: part.matrix.clone() });
  }
  function box(finish, center, size, rotation = [0, 0, 0]) {
    part.position.fromArray(center);
    part.scale.fromArray(size);
    part.rotation.fromArray(rotation);
    add(finish);
  }
  function beam(color, start, end, width) {
    part.position.fromArray(start);
    delta.fromArray(end).sub(part.position);
    part.scale.set(width, width, delta.length());
    part.position.addScaledVector(delta, .5);
    part.quaternion.setFromUnitVectors(axis, delta.normalize());
    add(color);
  }
  draw({ group, box, beam });
  if (!parts.length) return;
  const tint = new THREE.Color(), mesh = new THREE.InstancedMesh(cube, material, parts.length);
  parts.forEach(({ color, matrix }, i) => {
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, tint.setHex(color));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
}

function balloon({ group, box, beam }, altitude, colors) {
  group.name = 'Hot air balloon';
  group.position.y = altitude;
  const map = canvasTex(512, 256, (ctx, w, h) => {
    // Sixteen fabric panels. The dark seams follow the ribs of the envelope.
    for (let i = 0; i < 16; i++) {
      const x = i * w / 16;
      ctx.fillStyle = colors[i % 2];
      ctx.fillRect(x, 0, w / 16, h);
      for (let row = 0; row < 2; row++) {
        ctx.fillStyle = (i + row) % 2 ? colors[2] : '#f3ead0';
        ctx.fillRect(x, 89 + row * 30, w / 16, 30);
      }
      const seam = ctx.createLinearGradient(x, 0, x + w / 16, 0);
      seam.addColorStop(0, '#180c0855');
      seam.addColorStop(.36, '#180c0800');
      seam.addColorStop(.82, '#180c0811');
      seam.addColorStop(1, '#180c0844');
      ctx.fillStyle = seam;
      ctx.fillRect(x, 0, w / 16, h);
    }
    ctx.fillStyle = '#281f1930';
    for (let y = 0; y < h; y += 15) ctx.fillRect(0, y, w, 1);
    const shade = ctx.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, '#51240563');
    shade.addColorStop(.13, '#fff6da12');
    shade.addColorStop(.68, '#4e110700');
    shade.addColorStop(1, '#33150bbb');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#332a26';
    ctx.fillRect(0, h - 9, w, 9);
  });
  const profile = [[1.1, 3], [1.7, 4.6], [4.9, 8.5], [7.7, 12.7], [9, 16.3], [9.2, 18.4],
    [8.8, 20.7], [7.5, 23], [5.6, 24.7], [3.1, 25.9], [1, 26.1], [0, 26.1]];
  const outline = new THREE.SplineCurve(profile.map(p => new THREE.Vector2(...p))).getSpacedPoints(22);
  const envelope = new THREE.LatheGeometry(outline, 80);
  const { position, uv, normal } = envelope.attributes;
  for (let i = 0; i < position.count; i++) {
    const r = 1 - .018 * Math.cos(uv.getX(i) * 32 * Math.PI);
    position.setX(i, position.getX(i) * r);
    position.setZ(i, position.getZ(i) * r);
    uv.setY(i, (position.getY(i) - 3) / 23.1);
  }
  envelope.computeVertexNormals();
  // The two edges share the same seam but have separate texture coordinates.
  const n = new THREE.Vector3(), other = new THREE.Vector3();
  for (let i = 0; i < outline.length; i++) {
    const j = position.count - outline.length + i;
    n.fromBufferAttribute(normal, i).add(other.fromBufferAttribute(normal, j)).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
    normal.setXYZ(j, n.x, n.y, n.z);
  }
  for (let i = outline.length - 1; i < position.count; i += outline.length) normal.setXYZ(i, 0, 1, 0);
  const silk = new THREE.MeshLambertMaterial({ map, emissiveMap: map, emissive: 0x846d5a });
  group.add(new THREE.Mesh(envelope, silk));
  box(0x95663b, [0, .56, 0], [1.5, 1.12, 1.15]);
  box(iron, [0, 1.14, 0], [1.55, .12, 1.2]);
  box(0x674528, [0, .1, 0], [1.54, .2, 1.18]);
  box(steel, [0, 2.42, 0], [1.38, .18, .94]);
  box(0xf8af50, [0, 2.73, 0], [.5, .46, .5]);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    beam(iron, [x * .63, 1.2, z * .45], [x * .91, 3.3, z * .73], .069);
    beam(iron, [x * .63, 1.2, z * .45], [x * .63, 2.42, z * .4], .066);
  }
}

// Keep each material in one mesh. Each face has its own texture coordinates.
function lodgePanels(group, material, faces) {
  const positions = [], coords = [], indices = [];
  for (const [corners, uv] of faces) {
    const start = positions.length / 3;
    for (const point of corners) positions.push(...point);
    coords.push(...uv);
    indices.push(start, start + 1, start + 2);
    if (corners.length === 4) indices.push(start, start + 2, start + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(coords, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
}

function lodgeRoof(group, roof) {
  const random = randomSequence(7845);
  const map = canvasTex(768, 320, (c, w, h) => {
    c.fillStyle = new THREE.Color(roof).getStyle();
    c.fillRect(0, 0, w, h);
    // Paint the folds into the sheet metal so that the mipmaps filter distant seams.
    for (let x = 0; x < w; x += 32) {
      c.fillStyle = random() < .5 ? '#231a1610' : '#efd8c00a';
      c.fillRect(x, 0, 32, h);
      c.fillStyle = '#1c151492';
      c.fillRect(x, 0, 3, h);
      c.fillStyle = '#ffe4c252';
      c.fillRect(x + 3, 0, 1.5, h);
    }
    for (let i = 0; i < 580; i++) {
      c.fillStyle = random() < .5 ? '#0b0b0b11' : '#ffefd608';
      c.fillRect(random() * w, random() * h, 1 + random(), random() * 128);
    }
    const edge = c.createLinearGradient(0, 0, 0, 288);
    edge.addColorStop(0, '#1b110dba');
    edge.addColorStop(.1, '#1b110d00');
    edge.addColorStop(.83, '#1b110d00');
    edge.addColorStop(1, '#1b110d66');
    c.fillStyle = edge;
    c.fillRect(0, 0, w, 288);
    c.fillStyle = '#523329';
    c.fillRect(0, 288, w, 32);
    c.fillStyle = '#251815';
    for (let x = 0; x < w; x += 24) c.fillRect(x, 288, 2, 32);
  });
  lodgePanels(group, new THREE.MeshLambertMaterial({ map }), roofFaces());
}

function roofFaces() {
  const faces = [];
  for (const side of [-1, 1]) {
    const x = 8.4 * side, z = 5.12 * side, end = 7.5 * side;
    faces.push([[[-x, 6.11, z], [x, 6.11, z], [x, 10.32, 0], [-x, 10.32, 0]], [0, .1, 1, .1, 1, 1, 0, 1]]);
    faces.push([[[x, 5.87, z], [-x, 5.87, z], [-x, 10.08, 0], [x, 10.08, 0]], [0, 0, 1, 0, 1, .08, 0, .08]]);
    faces.push([[[end, 6.79, side * 4], [end, 6.79, -side * 4], [end, 10.08, 0]], [0, 0, 1, 0, .5, .08]]);
  }
  return faces;
}

function lodgeGlass(random) {
  const map = canvasTex(768, 144, (c, w, h) => {
    for (let index = 0; index < 8; index++) {
      const x = index * w / 8;
      const tint = c.createLinearGradient(0, 0, 0, h);
      tint.addColorStop(0, '#1c252c');
      tint.addColorStop(.35, random() < .5 ? '#43545a' : '#303e46');
      tint.addColorStop(1, '#121b23');
      c.fillStyle = tint;
      c.fillRect(x, 0, 96, h);
      const blind = 2 * index + Math.floor(random() * 2);
      c.fillStyle = random() < .5 ? '#857768' : '#65706e';
      c.fillRect(x, 0, 96, blind * 8);
      c.fillStyle = '#d6c9af7f';
      for (let i = 0; i < blind; i++) c.fillRect(x, i * 8, 96, 3);
      c.fillStyle = '#10151da4';
      c.fillRect(x, 0, 96, 8);
      c.fillRect(x, blind * 8, 96, 4);
      for (const u of [0, 90]) c.fillRect(x + u, 0, 6, h);
    }
  });
  return new THREE.MeshStandardMaterial({ map, roughness: .27, metalness: .3 });
}

function lodgeWindows({ group, box, glazing, lintel }, wall, timber, random) {
  const material = glazing ?? lodgeGlass(random);
  const panes = [];
  let lastPane = 0;
  function pane(corners, index) {
    const left = index / 8, right = left + .125;
    panes.push([corners, [left, 0, right, 0, right, 1, left, 1]]);
  }
  // The glass sits 14 cm inside the wall. The jambs cast shadows across the frames.
  for (const [bottom, top] of [[.45, 2], [3.64, 4.28], [5.92, 6.79]]) {
    box(wall, [0, (top + bottom) / 2, 0], [15, top - bottom, 8]);
  }
  for (const side of [-1, 1]) {
    for (const end of [false, true]) {
      const face = end ? 7.5 : 4, span = end ? 3.76 : 7.5, last = end ? 2 : 6;
      const point = (u, y, d) => end ? [side * d, y, -side * u] : [side * u, y, side * d];
      const size = (w, h, d) => end ? [d, h, w] : [w, h, d];
      for (const y of [2.82, 5.1]) {
        let edge = -span;
        for (let u = -last; u <= last; u += 2) {
          if (!end && side > 0 && u === 0 && y < 4) continue;
          const start = u - .65;
          box(wall, point((edge + start) / 2, y, face - .12), size(start - edge, 1.64, .24));
          edge = u + .65;
          box(ivory, point(u, y, face - .22), size(1.32, 1.66, .12));
          const glass = (x, h) => point(u + x, y + h, face - .14);
          lastPane = (lastPane + 2 + Math.floor(random() * 5)) % 8;
          pane([glass(-.55, -.73), glass(.55, -.73), glass(.55, .73), glass(-.55, .73)], lastPane);
          box(ivory, point(u, y, face - .115), size(.055, 1.48, .095));
          if (lintel) {
            box(lintel, point(u, y + .91, face + .015), size(1.58, .18, .18));
            box(ivory, point(u, y + .28, face - .105), size(1.14, .058, .084));
          }
          box(timber, point(u, y - .83, face - .02), size(1.42, .09, .35));
        }
        box(wall, point((edge + span) / 2, y, face - .12), size(span - edge, 1.64, .24));
      }
    }
  }
  pane([[-.78, .73, 4.36], [.78, .73, 4.36], [.78, 2.55, 4.36], [-.78, 2.55, 4.36]], 0);
  lodgePanels(group, material, panes);
}

function lodgeBase({ box, ground }, stone) {
  // Step the masonry up the slope. Keep the cap below the first window sill.
  const cap = 0xb1a38d;
  for (let i = 0; i < 4; i++) {
    const z = (i - 1.5) * 2.1;
    const heights = [];
    for (const x of [-7.7, 0, 7.7]) {
      heights.push(ground(x, z - 1.05), ground(x, z + 1.05));
    }
    const low = Math.min(...heights) - .6;
    const high = Math.min(1.85, Math.max(.55, Math.ceil((Math.max(...heights) + .22) * 2) / 2));
    box(stone, [0, (high + low) / 2, z], [15.4, high - low, 2.1]);
    box(cap, [0, high, z], [15.53, .15, 2.1]);
    if (i !== 3) continue;
    // The low side of the cellar has enough headroom for windows.
    for (const x of [-5.8, -3.25, 3.25, 5.8]) {
      if (Math.max(ground(x - .85, 4.23), ground(x + .85, 4.23)) > high - 1.13) continue;
      const y = high - .57;
      box(iron, [x, y, 4.21], [1.49, .71, .09]);
      box(cap, [x, y - .37, 4.26], [1.7, .11, .21]);
      for (const dx of [-.25, .25]) box(steel, [x + dx, y, 4.27], [.06, .71, .08]);
    }
  }
}

const lodgeStone = 0x938779, lodgeBrick = 0x994e38;

function lodge(parts, wall, roof, length) {
  const { box, beam, group, ground, timber = 0x57382c, covering = lodgeRoof } = parts;
  group.scale.x = length / 15;
  const stone = lodgeStone;
  lodgeBase(parts, stone);
  box(timber, [0, 4.04, 0], [15.22, .22, 8.2]);
  covering(group, roof);
  lodgeWindows(parts, wall, timber, randomSequence(473 * length));
  for (const side of [-1, 1]) {
    box(iron, [0, 5.99, side * 5.1], [16.85, .26, .18]);
    box(timber, [0, 6.49, side * 4.07], [15.64, .43, .23]);
    for (let x = -7; x <= 7; x += 2) {
      box(timber, [x, 3.41, 4.06 * side], [.12, 5.82, .15]);
      beam(timber, [x, 5.37, side * 4], [x, 6.4, side * 4.56], .13);
    }
    for (const edge of [-1, 1]) {
      beam(timber, [side * 8.3, 10.2, 0], [side * 8.3, 5.99, edge * 5.12], .23);
      const x = side * 7.34, z = edge * 4.23, foot = ground(x, z) + .07;
      box(iron, [x, (5.88 + foot) / 2, z], [.105, 5.88 - foot, .11]);
      beam(iron, [x, 5.82, z], [x, 5.93, edge * 5.1], .105);
    }
    for (let i = 0; i < 5; i++) box(iron, [side * 7.51, 7.43 + i * .15, 0], [.1, .09, 1.15]);
  }
  const threshold = Math.max(.06, ground(-1.83, 5), ground(0, 5), ground(1.83, 5)) + .07;
  box(stone, [0, threshold - 1.61, 4.97], [3.65, 3.22, 1.95]);
  const rise = .2, tread = .205, landing = 6.03 - tread;
  let steps = 0;
  for (; steps < 10; steps++) {
    const top = threshold - (steps + 1) * rise, z = landing + (steps + 1) * tread;
    if (top < Math.min(ground(-1.3, z), ground(1.3, z)) - .12) break;
    box(stone, [0, top - .82, z], [2.6, 1.64, tread]);
  }
  box(timber, [0, 1.26, 4.24], [1.85, 3.06, .21]);
  box(ivory, [0, 1.36, 4.41], [.07, 2.77, .1]);
  box(roof, [0, 3.01, 5.01], [3.82, .24, 2.18], [.14, 0, 0]);
  for (const x of [-1.56, 1.56]) {
    box(timber, [x, (2.9 + threshold) / 2, 5.68], [.15, 2.9 - threshold, .15]);
    if (steps < 4) continue;
    const edge = Math.sign(x) * 1.22, rail = threshold + .9;
    beam(timber, [x, rail, 3.98], [x, rail, 5.68], .085);
    beam(timber, [x, rail, 5.68], [edge, rail, landing], .085);
    beam(timber, [edge, rail, landing], [edge, rail - steps * rise, landing + steps * tread], .085);
    for (const step of [Math.floor(steps / 2), steps]) {
      box(timber, [edge, rail - step * rise - .45, landing + step * tread], [.09, .9, .09]);
    }
  }
  box(timber, [0, 4, 4.53], [13.5, .22, 1.18]);
  for (let i = -4; i <= 4; i++) {
    const x = i * 1.65;
    box(timber, [x, 4.59, 5.01], [.1, 1.09, .1]);
    beam(timber, [x, 3.39, 4], [x, 3.91, 4.92], .11);
  }
  for (const y of [4.48, 4.73, 5.12]) box(timber, [0, y, 5.01], [13.47, .09, .12]);
  box(roof, [0, 10.28, 0], [16.88, .21, .33]);
  box(lodgeBrick, [4, 9, 1.75], [1.08, 4.6, .83]);
  // The flashing covers the joint between the chimney and the sloped roof.
  box(0x2c211f, [4, 8.89, 1.75], [1.66, .067, 1.64], [.688, 0, 0]);
  box(steel, [4, 8.95, 1.75], [1.39, .135, 1.37], [.688, 0, 0]);
  box(steel, [4, 11.35, 1.75], [1.26, .24, 1.04]);
}

// Keep the siding, stonework, glazed dormers and planted beds in one draw on Ridge.
function ridgeFinish() {
  const random = randomSequence(6571);
  const map = canvasTex(1024, 640, c => {
    // A board can span several window bays. Stagger the joints and darken the overlap.
    for (let y = 0; y < 320; y += 10) {
      for (let x = -180 * random(); x < 1024;) {
        const width = 134 + random() * 160;
        c.fillStyle = ['#b78961', '#c29669', '#ac7651', '#c18a59', '#b58055'][Math.floor(random() * 5)];
        c.fillRect(x, y, width + 1, 10);
        c.fillStyle = '#40231085';
        c.fillRect(x, y, 1.5, 10);
        c.fillRect(x, y, width, 1.5);
        c.fillStyle = '#fff6db59';
        c.fillRect(x, y + 2, width, .7);
        for (let i = 0; i < 12; i++) {
          c.fillStyle = random() < .5 ? '#30180730' : '#f7d7a51b';
          c.fillRect(x + random() * width, y + 2 + random() * 7, 9 + random() * 76, .7);
        }
        x += width;
      }
    }
    const shade = c.createLinearGradient(0, 0, 0, 320);
    for (const [v, a] of [[0, .84], [.2, 0], [.41, .05], [.45, .62], [.59, 0], [.81, 0], [1, .54]]) {
      shade.addColorStop(v, 'rgba(32,19,11,' + a + ')');
    }
    c.fillStyle = shade;
    c.fillRect(0, 0, 1024, 320);
    // Recess the mortar between uneven courses of fieldstone.
    c.fillStyle = '#4e463d';
    c.fillRect(0, 320, 1024, 128);
    for (let y = 320; y < 448; y += 16) {
      for (let x = -27 * random(); x < 1024;) {
        const width = 15 + random() * 32;
        c.fillStyle = ['#817468', '#a0947e', '#968779', '#706b60'][Math.floor(random() * 4)];
        c.beginPath();
        c.roundRect(x, y + 1, width - 1, 14, 1 + random() * 3);
        c.fill();
        c.fillStyle = '#fff2d667';
        c.fillRect(x + 3, y + 1, width - 8, 1.7);
        x += width;
      }
    }
    c.fillStyle = '#243d37';
    c.fillRect(0, 448, 512, 128);
    c.strokeStyle = '#d5ac61';
    c.lineWidth = 4;
    c.strokeRect(16, 467, 480, 90);
    c.fillStyle = '#fff2d9';
    c.font = 'bold 76px Georgia, serif';
    c.textAlign = 'center';
    c.fillText('RIDGE LODGE', 256, 539, 452);
    c.fillStyle = '#4e3025';
    c.fillRect(512, 448, 512, 128);
    for (let row = 0; row < 32; row++) for (let x = 512 - row % 2 * 7; x < 768; x += 14) {
      c.fillStyle = random() < .5 ? '#a1563b' : '#884b36';
      c.fillRect(Math.max(512, x), 448 + row * 4, x < 512 ? 6.5 : 13.5, 3.5);
    }
    c.save();
    c.beginPath();
    c.rect(768, 448, 256, 128);
    c.clip();
    c.fillStyle = '#2d3618';
    c.fillRect(768, 448, 256, 128);
    const leaves = ['#4a5b24', '#5b662c', '#9a9b46', '#a4a858', '#6d7e35'];
    for (let i = 0; i < 1050; i++) {
      c.fillStyle = leaves[Math.floor(random() * leaves.length)];
      c.beginPath();
      c.ellipse(768 + 256 * random(), 576 - i * .12, 2 + random() * 6, 1 + random() * 2, 3 * random(), 0, 6.29);
      c.fill();
    }
    const roots = c.createLinearGradient(0, 448, 0, 576);
    roots.addColorStop(0, '#1019080a');
    roots.addColorStop(.57, '#17200943');
    roots.addColorStop(1, '#131705df');
    c.fillStyle = roots;
    c.fillRect(768, 448, 256, 128);
    c.restore();
    const colors = ['#fff5c8', '#495963', '#976437', '#3e4521', '#43532a', '#788044', '#596532', '#798341',
      '#8e2232', '#ca3b34', '#ec8261', '#443324', '#6c452f', '#80543b', '#273334', '#7c3928'];
    colors.forEach((color, i) => {
      c.fillStyle = color;
      c.fillRect(i * 64, 576, 64, 64);
    });
    const glass = c.createLinearGradient(0, 576, 0, 640);
    glass.addColorStop(0, '#101214bf');
    glass.addColorStop(.34, '#e9e6c923');
    glass.addColorStop(1, '#161a1dd9');
    c.fillStyle = glass;
    c.fillRect(64, 576, 128, 64);
    for (const x of [70, 133, 164, 180]) c.fillRect(x, 576, 4, 64);
  });
  const light = new Uint8Array(16 * 10 * 4);
  light.set([255, 206, 129, 255], 0);
  light.set([38, 19, 7, 255], 8);
  const emissiveMap = new THREE.DataTexture(light, 16, 10);
  emissiveMap.needsUpdate = true;
  return new THREE.MeshLambertMaterial({ map, emissiveMap, emissive: 0xffffff });
}

function ridgeLodge(parts) {
  const { group, box, beam, ground } = parts;
  const faces = [], random = randomSequence(3215);
  const cedar = 0xcdad84, beamColor = 0x513228, roof = 0x704036;
  const { position, normal } = new THREE.BoxGeometry().attributes;
  function surface(corners, pixels) {
    faces.push([corners, pixels.flatMap(([u, v]) => [u / 1024, 1 - v / 640])]);
  }
  function solid(corners, color) {
    surface(corners, corners.map(() => [color * 64 + 32, 608]));
  }
  function skin(color, center, size, rotation) {
    if (color !== cedar && color !== lodgeStone && color !== lodgeBrick) return box(color, center, size, rotation);
    // Use building coordinates so the course lines meet on both sides of every window.
    for (let j = 0; j < position.count; j += 4) {
      const corners = [j + 2, j + 3, j + 1, j].map(i => [center[0] + size[0] * position.getX(i),
        center[1] + size[1] * position.getY(i), center[2] + size[2] * position.getZ(i)]);
      const pixels = corners.map(([x, y, z]) => {
        const u = normal.getX(j) ? z : x;
        if (color === cedar) return [512 + u * 63, 311 - (y - .45) * 47];
        if (color === lodgeStone) {
          const v = normal.getY(j) ? z - center[2] : y;
          return [512 + u * 49, THREE.MathUtils.clamp(394 - v * 43, 326, 442)];
        }
        return [466 + u * 64, 569 - (y - 6.7) * 24];
      });
      surface(corners, pixels);
    }
  }
  lodge({ ...parts, box: skin }, cedar, roof, 18);

  // The dormer cheeks and both roof slopes intersect the main roof behind the flashing.
  for (const x of [-4, 0]) {
    box(beamColor, [x, 7.49, 3.04], [2.13, 1.65, 2.1]);
    solid([[x - 1.07, 8.28, 4.09], [x + 1.07, 8.28, 4.09], [x, 9.45, 4.09]], 13);
    const u = x < 0 ? 68 : 132;
    surface([[x - .7, 7.06, 4.16], [x + .7, 7.06, 4.16], [x + .7, 8.1, 4.16], [x - .7, 8.1, 4.16]],
      [[u, 636], [u + 56, 636], [u + 56, 580], [u, 580]]);
    for (const y of [7.04, 8.12]) box(ivory, [x, y, 4.17], [1.53, .093, .16]);
    for (const dx of [-.72, 0, .72]) box(ivory, [x + dx, 7.58, 4.17], [.088, 1.08, .16]);
    box(ivory, [x, 7.76, 4.18], [1.44, .057, .15]);
    box(iron, [x, 6.96, 4.19], [1.82, .12, .39]);
    for (const side of [-1, 1]) {
      box(roof, [x + side * .65, 8.84, 2.68], [1.93, .16, 3.78], [0, 0, -side * .82]);
      beam(iron, [x, 9.66, .83], [x + side * 1.29, 8.28, 2.495], .09);
      beam(beamColor, [x, 9.49, 4.57], [x + side * 1.34, 8.06, 4.57], .16);
    }
    box(iron, [x, 9.54, 2.68], [.19, .15, 3.82]);
  }
  box(beamColor, [0, 4.66, 5.095], [4.52, .89, .112]);
  surface([[-2.2, 4.25, 5.23], [2.2, 4.25, 5.23], [2.2, 5.07, 5.23], [-2.2, 5.07, 5.23]],
    [[8, 564], [504, 564], [504, 460], [8, 460]]);
  for (const side of [-1, 1]) {
    const x = 1.19 * side;
    box(iron, [x, 2.18, 4.09], [.27, .58, .21]);
    solid([[x - .098, 1.99, 4.22], [x + .098, 1.99, 4.22], [x + .098, 2.37, 4.22], [x - .098, 2.37, 4.22]], 0);
    for (const y of [1.96, 2.41]) box(iron, [x, y, 4.18], [.32, .075, .27]);
    box(iron, [side * .094, 1.34, 4.44], [.046, .41, .092]);
    // A raised rim casts a shadow on each tapered chimney pot.
    const rim = (i, r, y) => [4 + side * .27 + r * .83 * Math.sin(i * Math.PI / 8), y, 1.75 + r * Math.cos(i * Math.PI / 8)];
    for (let i = 0; i < 16; i++) {
      solid([rim(i, .212, 11.45), rim(i + 1, .212, 11.45), rim(i + 1, .154, 11.93), rim(i, .154, 11.93)], 15);
      solid([rim(i, .18, 11.84), rim(i + 1, .18, 11.84), rim(i + 1, .18, 11.94), rim(i, .18, 11.94)], 13);
      solid([rim(i, .18, 11.94), rim(i + 1, .18, 11.94), [4 + side * .27, 11.925, 1.75]], 14);
    }
    for (let i = 0; i < 6; i++) {
      const u = side * .54, z = 6.67 + i * .55;
      const roll = Math.atan((ground(u + .52, z) - ground(u - .52, z)) / 1.04);
      const pitch = Math.atan((ground(u, z - .26) - ground(u, z + .26)) / .52);
      box(i % 2 ? 0x97897a : 0x867867, [u, ground(u, z) - .039, z], [1.054, .156, .536], [pitch, 0, roll]);
    }
  }

  function flowers(x, y, z, radius, height, tint) {
    const ring = [], top = [x + radius * .16, y + height, z];
    for (let i = 0; i < 5; i++) {
      const a = 1.257 * i + .35 * random();
      ring.push([x + Math.cos(a) * radius, y + height * (.36 + .42 * random()), z - Math.sin(a) * radius]);
    }
    for (let i = 0; i < 5; i++) {
      const a = ring[i], b = ring[(i + 1) % 5];
      solid([b, a, [x, y, z]], tint);
      solid([a, b, top], tint + 1 + Math.floor(random() * 2));
    }
  }

  // Root every clump below the soil. Wrap the leaf texture continuously around its crown.
  function shrub(x, y, z, radius, height) {
    const base = [], rim = [], top = [], tip = [x + .08, y + height, z];
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + random() * .28;
      const dx = radius * Math.cos(a), dz = radius * Math.sin(a);
      base.push([x + dx * .69, y, z - dz * .69]);
      rim.push([x + dx, y + height * (.38 + .27 * random()), z - dz]);
      top.push([x + .71 * dx, y + height * (.72 + .24 * random()), z - .71 * dz]);
    }
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8, u = 776 + 30 * i;
      function foliage(points) {
        const offsets = points.length === 3 ? [0, 30, 15] : [0, 30, 30, 0];
        surface(points, points.map((p, k) => [u + offsets[k], 566 - 111 * (p[1] - y) / height]));
      }
      foliage([base[i], base[j], rim[j], rim[i]]);
      foliage([rim[i], rim[j], top[j], top[i]]);
      foliage([top[i], top[j], tip]);
      const [a, h, b] = top[i], dx = a - x, dz = b - z;
      solid([top[i], [a + dz * .27, h + .04, b - dx * .27],
        [a + .5 * dx, h + .12 * random(), b + .5 * dz]], i % 2 ? 5 : 6);
    }
  }
  for (const side of [-1, 1]) {
    for (const center of [3.45, 5.56]) {
      const x = center * side;
      box(beamColor, [x, 4.45, 5.19], [1.87, .31, .38]);
      box(0x915839, [x, 4.57, 5.19], [1.93, .07, .42]);
      for (let i = -4; i <= 4; i++) {
        const u = x + i * .197;
        flowers(u, 4.48, 5.25, .183, .27 + .22 * random(), 3);
        flowers(u, 4.69 + .09 * random(), 5.35, .119, .18, 8);
      }
    }
    const x = 7.54 * side, z = 6.26;
    const floor = ground(x, z) + .58;
    skin(lodgeStone, [x, floor - .72, z], [3.81, 1.44, 1.49]);
    for (let i = -2; i <= 2; i++) box(0xb1a38d, [x + i * .78, floor, z], [.765, .125, 1.59]);
    box(0x49382b, [x, floor + .078, z], [3.57, .063, 1.29]);
    for (let i = -7; i <= 7; i++) {
      const u = x + i * .222 + .08 * random();
      const height = .68 + .58 * random() + .43 * Math.cos(i * .57 + side);
      shrub(u, floor + .062, z + (i % 2 ? .29 : -.32), .35 + .28 * random(), height);
    }
  }
  lodgePanels(group, ridgeFinish(), faces);
}

// All three houses use the same slate, tile, brick, and limestone atlas.
function ardennesAtlas() {
  const random = randomSequence(1297);
  const map = canvasTex(1024, 896, (c, w) => {
    function courses(top, bottom, width, height, colors) {
      // Group blocks by color. Each course shares one path for the highlights.
      const blocks = colors.slice(1).map(() => new Path2D());
      const lips = new Path2D();
      c.fillStyle = colors[0];
      c.fillRect(0, top, w, bottom - top);
      for (let y = top; y < bottom; y += height) {
        for (let x = -random() * width; x < w;) {
          const length = width * (.89 + .22 * random());
          const block = blocks[Math.floor(random() * blocks.length)];
          block.rect(x, y, length - 1, height - .9);
          x += length;
        }
        lips.rect(0, y + height - 2, w, .9);
      }
      blocks.forEach((block, i) => {
        c.fillStyle = colors[i + 1];
        c.fill(block);
      });
      c.fillStyle = '#f4eee42a';
      c.fill(lips);
      const shade = c.createLinearGradient(0, top, 0, bottom);
      for (const [v, alpha] of [[0, .66], [.18, .08], [.52, 0], [.93, .13], [1, .36]]) {
        shade.addColorStop(v, 'rgba(17,19,22,' + alpha + ')');
      }
      c.fillStyle = shade;
      c.fillRect(0, top, w, bottom - top);
    }
    courses(0, 192, 21, 6, ['#262b30', '#424852', '#555864', '#4b525b', '#5c6166']);
    courses(192, 384, 17, 8, ['#5d392b', '#a14c31', '#a95842', '#91432d', '#964231']);
    courses(384, 576, 16, 4, ['#956b59', '#a85946', '#bd6c50', '#ac5a42', '#8c4637']);
    courses(576, 736, 17, 5, ['#2f3944', '#616b75', '#505c62', '#636b72', '#565e67']);
    courses(736, 864, 27, 8, ['#575048', '#79746e', '#938d84', '#7e7c77', '#a4998d']);
    c.fillStyle = '#f1e4cb';
    c.fillRect(800, 736, 224, 128);
    c.fillStyle = '#b89a6b37';
    for (let i = 0; i < 530; i++) c.fillRect(800 + random() * 224, 736 + random() * 126, 3, 1.5);
    c.fillStyle = '#493327';
    c.fillRect(0, 864, 1024, 32);
    c.fillStyle = '#241d17';
    for (let x = 0; x < w; x += 15) c.fillRect(x, 864, 1.5, 32);
    const glass = c.createLinearGradient(0, 736, 0, 805);
    glass.addColorStop(0, '#16191e');
    glass.addColorStop(.33, '#63727a');
    glass.addColorStop(1, '#1e272a');
    c.fillStyle = glass;
    c.fillRect(800, 736, 105, 70);
    c.fillStyle = '#1a2818';
    c.fillRect(512, 864, 512, 32);
    const leaves = ['#25452b', '#475c2c', '#6e833c', '#b1ac6a', '#aa1830', '#d53528', '#fdc9a4'];
    for (let i = 0; i < 830; i++) {
      c.fillStyle = leaves[Math.floor(random() * (i < 650 ? 4 : 7))];
      c.fillRect(512 + 509 * random(), 864 + random() * (i < 650 ? 30 : 20), 2 + 9 * random(), 2 + 5 * random());
    }
    c.fillStyle = '#1c3932';
    c.fillRect(804, 808, 216, 52);
    c.strokeStyle = '#d4ac71';
    c.lineWidth = 1.5;
    c.strokeRect(809, 813, 206, 42);
    c.fillStyle = '#f8e6b5';
    c.font = 'bold 26px Georgia, serif';
    c.textAlign = 'center';
    c.fillText('LA SOURCE', 912, 843, 190);
  });
  return new THREE.MeshLambertMaterial({ map });
}

function ardennesHouses() {
  const finish = ardennesAtlas(), glazing = lodgeGlass(randomSequence(711));
  const { position, normal } = new THREE.BoxGeometry().attributes;
  return (kind, length, depth = 8) => parts => {
    const { group, box, beam } = parts;
    group.scale.z = depth / 8;
    const villa = kind === 'villa', inn = kind === 'inn', cottage = kind === 'cottage';
    const timber = villa ? 0xe1c8a5 : inn ? 0x274038 : 0x523124;
    const roof = cottage ? 0x873927 : 0x3b424a, lintel = inn ? 0xe4cfac : 0xcdc0aa;
    const faces = [], wall = 0xf2e6cd;
    function surface(points, pixels) {
      const uv = [];
      for (const [x, y] of pixels) uv.push(x / 1024, 1 - y / 896);
      faces.push([points, uv]);
    }
    function cover() {
      for (const [corners, uv] of roofFaces()) {
        const top = uv[1] === .1;
        const pixels = corners.map((_, i) => [4 + uv[2 * i] * (top ? 1016 : 500), top
          ? (cottage ? 396 : 204) - uv[2 * i + 1] * 200 : 891 - uv[2 * i + 1] * 240]);
        surface(corners, pixels);
      }
    }
    // The courses line up across the windows and turn at each corner.
    function masonry(color, center, size, rotation) {
      if (color !== wall && color !== lodgeStone && color !== lodgeBrick) return box(color, center, size, rotation);
      for (let j = 0; j < position.count; j += 4) {
        if (color === wall) {
          // The glass closes the openings. Omit interior faces and the hidden bed joints.
          if (normal.getY(j) && size[1] === 1.64) continue;
          if (center[0] * normal.getX(j) < 0 && size[0] < .25) continue;
          if (center[2] * normal.getZ(j) < 0 && size[2] < .25) continue;
        }
        const corners = [j + 2, j + 3, j + 1, j].map(i => [center[0] + size[0] * position.getX(i),
          center[1] + size[1] * position.getY(i), center[2] + size[2] * position.getZ(i)]);
        const pixels = corners.map(([x, y, z]) => {
          const u = normal.getX(j) ? z : x;
          if (color === lodgeStone) {
            const v = normal.getY(j) ? z - center[2] : y;
            return [400 + u * 48, THREE.MathUtils.clamp(789 - v * 21, 741, 859)];
          }
          if (color === lodgeBrick) return [512 + u * 60, 569 - (y - 6.7) * 28];
          if (inn) return [964 + u * 7, 803 - y * 9];
          return [512 + u * 62, villa ? 579 - y * 28 : 740 - y * 23];
        });
        surface(corners, pixels);
      }
    }
    // The dormer roof meets the main slope under the valley flashing.
    function dormer(x, half) {
      const rise = 1 + half * .43;
      const peak = 8.13 + rise, row = cottage ? 194 : 2;
      box(timber, [x, 7.43, 3.2], [half * 2, 1.63, 2.03]);
      surface([[x - half, 8.24, 4.215], [x + half, 8.24, 4.215], [x, peak, 4.215]],
        [[912, 799], [1016, 799], [966, 741]]);
      const glass = half - .23;
      surface([[x - glass, 6.99, 4.23], [x + glass, 6.99, 4.23], [x + glass, 8.08, 4.23], [x - glass, 8.08, 4.23]],
        [[807, 801], [896, 801], [896, 741], [807, 741]]);
      for (const y of [6.96, 7.73, 8.1]) box(ivory, [x, y, 4.27], [glass * 2 + .1, .074, .115]);
      const bays = 2 * Math.ceil(glass);
      for (let i = -bays; i <= bays; i += 2) box(ivory, [x + i / bays * glass, 7.53, 4.27], [.081, 1.2, .11]);
      box(lintel, [x, 6.88, 4.28], [half * 2, .12, .43]);
      for (const side of [-1, 1]) {
        const edge = x + side * (half + .24);
        const plane = [[x, peak, 4.57], [edge, 8.13, 4.57], [edge, 8.13, 0], [x, peak, 0]];
        const pixels = [[0, row], [0, row + 94], [275, row + 94], [275, row]];
        if (side < 0) { plane.reverse(); pixels.reverse(); }
        surface(plane, pixels);
        surface(plane.slice().reverse().map(([u, y, z]) => [u, y - .08, z]), [[9, 892], [154, 892], [154, 867], [9, 867]]);
        box(timber, [edge, 8.08, 3.61], [.12, .15, 2]);
        beam(timber, [x, peak, 4.56], [edge, 8.13, 4.56], .15);
        beam(iron, [x, peak + .07, (10.32 - peak) / .822], [edge, 8.2, 2.66], .08);
        beam(timber, [x, 8.25, 4.26], [x + side * half * .55, 8.28 + rise * .39, 4.26], .11);
      }
      box(timber, [x, 8.13 + rise / 2, 4.26], [.105, rise, .11]);
      box(steel, [x, peak, 2.38], [.18, .18, 4.48]);
    }

    // Each slate course follows the change of pitch below the lantern.
    function lantern() {
      const x = -5.65;
      box(timber, [x, 9.59, 0], [2.65, 1.31, 2.8]);
      for (const y of [11.18, 12.23]) box(steel, [x, y, 0], [1.5, .13, 1.65]);
      box(iron, [x, 11.48, 0], [1.2, 1.49, 1.36]);
      for (const side of [-1, 1]) {
        for (const z of [-.68, .68]) box(lintel, [x + side * .6, 11.6, z], [.12, 1.56, .13]);
        for (let i = 0; i < 6; i++) {
          box(0x47515c, [x, 11.25 + i * .16, side * .7], [1.11, .085, .105]);
          box(0x47515c, [x + side * .62, 11.25 + i * .16, 0], [.095, .085, 1.21]);
        }
      }
      const profile = [[1.65, 10.24], [1.31, 10.58], [.95, 10.99], [.8, 11.19], [.8, 12.24], [1.04, 12.31],
        [.75, 12.63], [.49, 13.11], [.23, 13.81], [.052, 14.65]];
      function corner(side, [radius, y]) {
        return [x + (side % 4 < 2 ? 1 : -1) * radius * .88, y, (side === 1 || side === 2 ? -1 : 1) * radius];
      }
      for (let i = 1; i < profile.length; i++) {
        if (i === 4) continue;
        for (let side = 0; side < 4; side++) {
          const a = corner(side, profile[i - 1]), b = corner(side + 1, profile[i - 1]);
          const c = corner(side + 1, profile[i]), d = corner(side, profile[i]);
          surface([a, b, c, d], [a, b, c, d].map((p, j) => [512 + (j === 1 || j === 2 ? 1 : -1) * 40 * Math.abs(p[2]), 600 - p[1] * 40]));
          beam(steel, a, d, .049);
        }
      }
      box(0xb99358, [x, 14.8, 0], [.076, .74, .076]);
    }

    // The geraniums overhang the steel boxes and cast a shadow on the wall.
    function planter(x, y, z, side) {
      const point = (u, v, depth) => [x + side * depth, y + v, z - side * u];
      box(iron, point(0, 0, .21), [.43, .21, 1.46]);
      box(lintel, point(0, .1, .23), [.46, .048, 1.52]);
      const row = (i, v, d) => {
        const span = (i - 5) / 5;
        return point(.79 * span, v + .053 * Math.cos(i * 3.6 + z) - .09 * span ** 4, d - .17 * span ** 6);
      };
      for (let i = 0; i < 10; i++) {
        const u = 531 + i * 47;
        const a = row(i, .37, .32), b = row(i + 1, .37, .32);
        surface([row(i, .03, .53), row(i + 1, .03, .53), b, a], [[u, 892], [u + 47, 892], [u + 47, 865], [u, 865]]);
        surface([a, b, row(i + 1, .07, .04), row(i, .07, .04)], [[u, 865], [u + 47, 865], [u + 47, 892], [u, 892]]);
      }
    }

    lodge({ ...parts, timber, lintel, glazing, covering: cover, box: masonry }, wall, roof, length);
    if (villa) {
      lantern();
      dormer(-.74, 1.12);
    } else if (inn) {
      dormer(0, 2.4);
      box(timber, [0, 4.67, 5.085], [5.17, 1.09, .16]);
      surface([[-2.49, 4.18, 5.19], [2.49, 4.18, 5.19], [2.49, 5.16, 5.19], [-2.49, 5.16, 5.19]],
        [[805, 859], [1019, 859], [1019, 809], [805, 809]]);
    } else {
      for (const x of [-4.8, -.96]) dormer(x, 1.17);
    }
    // The road approaches the short gable before it reaches the gallery.
    for (const side of [-1, 1]) {
      const x = 7.53 * side;
      box(iron, [7.49 * side, 7.73, 0], [.064, .82, 1.25]);
      for (const y of [7.31, 8.15]) box(lintel, [x, y, 0], [.22, .098, 1.48]);
      for (const z of [-.66, .66]) box(timber, [x, 7.73, z], [.15, .79, .094]);
      for (const y of [1.91, 4.11, 6.31]) box(lintel, [x, y, 0], [.15, .12, 8.26]);
      for (const z of [-3.72, 3.72]) {
        box(timber, [x, 4, z], [.16, 4.72, .31]);
        if (villa) {
          for (let i = 0; i < 8; i++) box(lintel, [x, 1.51 + i * .66, z], [.21, .29, .61]);
        }
      }
      for (const z of [-2, 0, 2]) {
        if (side < 0) planter(x, 4.14, z, side);
        for (const y of [2.82, 5.1]) {
          for (const offset of [-.69, .69]) box(lintel, [x, y, z + offset], [.13, 1.76, .103]);
          if (villa) box(lintel, [x + .056 * side, y + .95, z], [.13, .29, .24]);
        }
      }
    }
    lodgePanels(group, finish, faces);
  };
}

function stadiumLights({ box, beam }) {
  box(0x8a8d89, [0, .42, 0], [1.1, 2.9, 1.1]);
  // Taper each leg up to the service platform. Alternate the diagonal braces.
  for (let i = 0; i < 10; i++) {
    const r = .47 - i * .024, next = r - .024;
    const y = 1.8 + i * 1.83, top = y + 1.83;
    box(steel, [0, y, 0], [2 * r + .1, .085, 2 * r + .1]);
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      const foot = [a * r, y, b * r];
      beam(silver, foot, [a * next, top, b * next], .109);
      const diagonal = a * b === (i % 2 ? 1 : -1) ? -1 : 1;
      beam(steel, foot, [a * next * diagonal, top, -b * next * diagonal], .062);
    }
  }
  box(steel, [0, 20.1, 0], [6.4, .23, .77]);
  box(silver, [0, 20.09, .81], [5.82, .13, 1.02]);
  for (const side of [-1, 1]) {
    beam(steel, [0, 18.2, 0], [side * 2.78, 20.08, 0], .12);
    beam(steel, [side * 2.83, 20.08, 0], [side * 2.83, 23, -1.39], .15);
    beam(silver, [side * 2.83, 20.08, 1.18], [side * 2.83, 23, -1.39], .11);
  }
  for (let i = -2; i <= 2; i++) box(silver, [1.38 * i, 20.64, 1.24], [.066, 1.1, .066]);
  for (const y of [20.67, 21.19]) box(silver, [0, y, 1.24], [5.62, .069, .07]);
  for (let row = 0; row < 3; row++) {
    const y = 20.66 + row * .96, z = -.48 - row * .46;
    box(iron, [0, y, z], [6.47, .84, .4], [-.46, 0, 0]);
    box(silver, [0, y + .29, z - .42], [6.53, .065, .54], [-.46, 0, 0]);
    for (let i = -3; i <= 3; i++) {
      box(0xe7e6d8, [i * .92, y - .12, z - .23], [.73, .68, .16], [-.46, 0, 0]);
    }
  }
}

function radar({ group, box, beam }) {
  const red = 0xca452d;
  box(0x8d908d, [0, .02, 0], [8.5, 4.1, 8.5]);
  for (let i = 0; i < 5; i++) {
    const y = 1.9 + i * 3.4, paint = i % 2 ? ivory : red;
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        box(paint, [side * 3, y + 1.7, end * 3], [.29, 3.4, .29]);
        beam(paint, [side * 3, y, end * 3], [-side * 3, y + 3.4, end * 3], .16);
        beam(paint, [side * 3, y, end * 3], [side * 3, y + 3.4, -end * 3], .16);
      }
    }
    box(paint, [0, y, 0], [6.5, .23, 6.5]);
  }
  box(steel, [0, 19, 0], [8, .46, 8]);
  box(ivory, [0, 19.96, 0], [6.45, 1.58, 6.45]);
  box(steel, [0, 20.73, 0], [6.94, .16, 6.94]);
  for (const side of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      box(silver, [1.94 * i, 19.77, 3.88 * side], [.069, 1.16, .069]);
      if (Math.abs(i) < 2) box(silver, [3.88 * side, 19.77, 1.94 * i], [.069, 1.16, .069]);
    }
    for (const y of [19.76, 20.32]) {
      box(silver, [0, y, 3.88 * side], [7.83, .066, .066]);
      box(silver, [3.88 * side, y, 0], [.066, .066, 7.83]);
    }
    box(silver, [side * .32, 10.5, 3.47], [.087, 17, .087]);
  }
  for (let i = 0; i < 44; i++) box(steel, [0, 2.21 + i * .38, 3.47], [.67, .063, .068]);

  // Keep the normal smooth across each panel joint on the radome.
  const skin = canvasTex(128, 112, (c, w, h) => {
    c.fillStyle = '#bfc4c3';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#faf8ef';
    for (let y = 2; y < h - 1; y++) {
      const width = w * y / h - 2;
      c.fillRect((w - width) / 2, y, width, 1);
    }
  });
  const sphere = new THREE.IcosahedronGeometry(5.06, 11);
  const uv = sphere.attributes.uv;
  for (let i = 0; i < uv.count; i += 3) {
    uv.setXY(i, 0, 0);
    uv.setXY(i + 1, 1, 0);
    uv.setXY(i + 2, .5, 1);
  }
  const dome = new THREE.Mesh(sphere, new THREE.MeshStandardMaterial({ map: skin, roughness: .68 }));
  dome.position.y = 24.5;
  dome.castShadow = dome.receiveShadow = true;
  group.add(dome);
}

export function buildLandmarks({ scene, trackId, track, land, surfaces }) {
  const cube = new THREE.BoxGeometry();
  const material = new THREE.MeshLambertMaterial({ map: canvasTex(128, 128, (ctx, w, h) => {
    const random = randomSequence(273);
    ctx.fillStyle = '#f6f5f2';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#382b1c0e';
    for (let i = 0; i < w; i++) ctx.fillRect(random() * w, 0, 1, random() * h);
    ctx.fillStyle = '#2927241a';
    for (let i = 0; i < 1800; i++) ctx.fillRect(random() * w, random() * h, 1, 1);
  }) });
  const clearings = [];
  marshalClearings(trackId, land, clearings);
  land.inLandmark = (x, y, radius) => track.pit?.clearance(x, y, radius)
    || clearings.some(contains => contains(x, y, radius));
  // Keep the entire tree crown outside the footprint.
  function place({ x, y, h, yaw }, footprint, model) {
    const group = new THREE.Group();
    group.position.set(x, h, -y);
    group.rotation.y = yaw;
    if (footprint) {
      const cos = Math.cos(yaw), sin = Math.sin(yaw);
      clearings.push((a, b, r) => Math.abs((a - x) * cos + (b - y) * sin) < footprint[0] + r
        && Math.abs((b - y) * cos - (a - x) * sin) < footprint[1] + r);
    }
    function ground(localX, localZ) {
      const point = group.localToWorld(new THREE.Vector3(localX, 0, localZ));
      return land.groundHeight(point.x, -point.z) - point.y;
    }
    structure(group, cube, material, parts => model({ ...parts, ground }));
    scene.add(group);
  }
  // Positive offsets go left. A span across the road uses the road height.
  function site(sample, offset, footprint, model, turn = 0) {
    const { x, y, h, yaw } = land.at(sample, offset);
    place({ x, y, h: offset ? land.groundHeight(x, y) : h, yaw: yaw + turn }, footprint, model);
  }
  // Scale the distance from the finish line. Keep the road clearances and building dimensions in meters.
  const sample = meters => Math.round(meters * track.scale / track.ds);
  function mapped(meters, offset, yaw, footprint, model) {
    const { x, y } = land.at(sample(meters), offset);
    place({ x, y, h: land.groundHeight(x, y), yaw }, footprint, model);
  }
  if (trackId === 'ridge') {
    site(114, 37, [12, 10], ridgeLodge);
    site(125, 50, null, parts => balloon(parts, 44, ['#eba126', '#fcc857', '#152e50']));
    site(693, -70, null, parts => balloon(parts, 50, ['#c94229', '#df5b32', '#932b28']));
  } else if (trackId === 'michigan') {
    prepareMichiganEvent(land, clearings);
    buildSpeedway({ scene, land }, clearings);
    for (const k of [60, 108, 169, 222, 291, 449]) site(k, -28, [6, 4], stadiumLights);
  } else if (trackId === 'spa') {
    const house = ardennesHouses();
    if (track.pit) {
      mapped(390.5, 28, -.35, [12, 9], house('inn', 17));
      mapped(1052, -26, .75, [11, 8], house('villa', 12));
      // The small footprint keeps the steps on the steep bank above the chicane.
      mapped(6729, 27, -.53, [7, 6], house('cottage', 8, 4.4));
      return;
    }
    site(72, 30, [12, 9], house('inn', 17), -.24);
    site(359, 32, [11, 8], house('villa', 12), .56);
    site(845, 26, [11, 8], house('cottage', 15), -.35);
  } else if (trackId === 'monza') {
    if (track.pit) {
      site(sample(1874), 0, [5, 21], roggia);
      site(sample(3607.4), 0, [9, 57], parts => banking(parts, surfaces.venue), -.013);
      // Set the deck from the road height. The posts extend down to the lower ground.
      place({ ...land.at(sample(5103), 21), yaw: -3.12 }, [19, 10], parabolica);
      return;
    }
    site(241, 0, [5, 21], roggia);
    site(510, 0, [9, 57], parts => banking(parts, surfaces.venue), -.13);
    site(720, 21, [19, 10], parabolica, -.19);
  } else if (trackId === 'donington') {
    if (track.pit) {
      site(sample(450), 32, [8, 9], radar);
      mapped(1395, 31, -2.205, [23, 23], parts => parkBridge(parts, surfaces.venue));
      site(sample(1455), -35, [27, 16], viewingBank, Math.PI);
      return;
    }
    site(426, 35, [8, 9], radar);
    site(634, 29, [23, 23], parts => parkBridge(parts, surfaces.venue), 1.87);
    site(675, -40, null, viewingBank, Math.PI - .12);
  }
}

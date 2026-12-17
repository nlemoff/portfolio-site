import * as THREE from '../vendor/three.module.min.js';
import { canvasTex, randomSequence } from './graphics.js';
import { updateIndexedNormals } from './geometry.js';

const lots = [
  { x: -81, z: 54, yaw: Math.PI, height: .12, width: 120, depth: 30, paint: [364, 94, 6], stands: [-48, -40, -16, -8, 16, 32] },
  { x: -66, z: -57, yaw: 0, height: .22, width: 72, depth: 30, paint: [804, 282, 6], stands: [-24, -16, 8, 16] },
  { x: 117, z: -54, yaw: 0, height: .20, width: 96, depth: 30, paint: [292, 282, 6], stands: [-40, -32, -8, 0, 8, 32, 40] },
  { x: 219, z: -54, yaw: 0, height: .30, width: 48, depth: 30, paint: [876, 94, 6], stands: [-16, -8, 8, 16] },
];
const pad = { x: 271.5, z: 0, yaw: -Math.PI / 2, height: .22, width: 54, depth: 33, paint: [220, 510, 8] };
const slope = .004;
const mapWidth = 1024, mapHeight = 648;
const tentScale = index => [.77, .94, .86][index % 3];
const postOffset = index => 3.11 * tentScale(index) - .12;
const cartOffset = index => index % 4 ? -1.41 : 1.41;
const desk = { width: 2.4, depth: .68, center: .86, top: .78 };

// The boundaries follow the three-meter terrain grid beyond the rails.
function prepareLot({ terrain }, clearings, lot) {
  const { x, z, yaw, height, width, depth } = lot;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const across = (a, b) => (a - x) * sin + (b - z) * cos;
  const margin = (a, b) => Math.max(Math.abs((a - x) * cos - (b - z) * sin) - width / 2,
    Math.abs(across(a, b)) - depth / 2);
  clearings.push((a, b, r) => margin(a, -b) < r + 1);
  const points = terrain.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const a = points.getX(i), b = points.getZ(i);
    const d = margin(a, b);
    if (d >= 6) continue;
    const target = height - slope * across(a, b) - .058;
    points.setY(i, THREE.MathUtils.lerp(target, points.getY(i), THREE.MathUtils.smoothstep(d, 0, 6)));
  }
}

export function prepareMichiganEvent(land, clearings) {
  for (const lot of lots) prepareLot(land, clearings, lot);
  prepareLot(land, clearings, pad);
  updateIndexedNormals(land.terrain);
}

function placement({ x, z, height, yaw }) {
  const matrix = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, height, z);
  matrix.elements[9] = -slope;
  return matrix;
}

// The practice area follows the 2021 Formula SAE skidpad dimensions.
function markings() {
  const random = randomSequence(5521);
  return canvasTex(mapWidth, mapHeight, (c, w, h) => {
    c.fillStyle = '#908f89';
    c.fillRect(0, 0, w, h);
    function line(x, y, endX, endY) {
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(endX, endY);
      c.stroke();
    }
    function circle(x, radius, start = 0, end = Math.PI * 2) {
      c.beginPath();
      c.arc(x, 0, radius, start, end);
      c.stroke();
    }
    function concrete({ paint, width, depth }, color) {
      const [cx, cy, scale] = paint;
      c.save();
      c.translate(cx, cy);
      c.scale(scale, scale);
      c.beginPath();
      c.rect(-width / 2 - .5, -depth / 2 - .5, width + 1, depth + 1);
      c.clip();
      c.fillStyle = color;
      c.fillRect(-width / 2 - .5, -depth / 2 - .5, width + 1, depth + 1);
      for (let x = -width / 2 - 1; x < width / 2; x += 5) {
        for (let y = -depth / 2 - 2; y < depth / 2; y += 5) {
          c.fillStyle = random() < .6 ? '#34302a0c' : '#f4f6e80e';
          c.fillRect(x, y, 5, 5);
          c.lineWidth = .042;
          c.strokeStyle = '#393933aa';
          c.strokeRect(x, y, 5, 5);
        }
      }
      for (let i = 0; i < 2 * width; i++) {
        const x = (random() - .5) * width, y = (random() - .5) * depth;
        c.strokeStyle = i % 4 ? '#312a220d' : '#fffffb10';
        c.lineWidth = .06 + .13 * random();
        line(x, y, x + .2 * random(), y + 2 * random());
      }
    }
    // Keep soft shadows beyond the range of the live shadow map.
    function shade(x, z, width, depth, color) {
      c.save();
      c.translate(x, z);
      c.scale(width, depth);
      const gradient = c.createRadialGradient(0, 0, .24, 0, 0, 1);
      gradient.addColorStop(0, color);
      gradient.addColorStop(1, '#1b182000');
      c.fillStyle = gradient;
      c.fillRect(-1, -1, 2, 2);
      c.restore();
    }
    function tentShade(x, z, index) {
      const r = postOffset(index);
      shade(x, z, r * 1.66, r * 1.56, '#25263477');
      for (const dx of [-r, r]) for (const dz of [-r, r]) {
        shade(x + dx, z + dz, .45, .45, '#14151ed9');
      }
      if (index % 3) shade(x, z - r, r * 1.25, .55, '#22233186');
      if (index % 2) {
        for (const dx of [-.46, .46]) shade(x + dx, z, .65, .56, '#171725ad');
        for (const dx of [-.78, 0, .78]) shade(x + dx, z + desk.center, .97, .76, '#171725cd');
      } else {
        shade(x + cartOffset(index), z - .63, .87, .72, '#171725d9');
        for (const dx of [-.94, .94]) shade(x + dx, z + desk.center, .3, .56, '#171725bb');
      }
    }
    let team = 0;
    for (const lot of lots) {
      concrete(lot, '#999892');
      const half = lot.width / 2;
      c.strokeStyle = '#f0eedc';
      c.lineWidth = .15;
      for (let x = -60; x <= 60; x += 8) line(x, -13, x, 6.5);
      line(-half, -13, half, -13);
      c.strokeStyle = '#eac477';
      line(-half, 7.2, half, 7.2);
      line(-half, 13.6, half, 13.6);
      for (let x = -half + 2; x < half; x += 4) line(x, 10.3, x + 1.7, 10.3);
      for (const x of lot.stands) {
        // Rubber tracks turn from the traffic lane into the trailer spaces.
        const y = 8.6 + 3.6 * random(), dir = random() < .5 ? 1 : -1;
        const bend = x + (2 + 6 * random()) * dir, stop = -1 - 8 * random();
        c.strokeStyle = '#29282730';
        c.lineWidth = .17 + .12 * random();
        for (const side of [-.86, .86]) {
          c.beginPath();
          c.moveTo(x + 24 * dir, y + side);
          c.bezierCurveTo(bend, y + side, x + side * dir, y - 2, x + side * dir, stop);
          c.stroke();
        }
        tentShade(x, .95 + team % 3, team);
        if (team % 2 === 0) shade(x, -7.35, 2.12, 5.2, '#17151ea1');
        team++;
      }
      c.restore();
    }
    concrete(pad, '#868581');
    tentShade(-22.8, -9, team);
    tentShade(22.8, 8.75, team + 1);
    for (const sign of [-1, 1]) {
      const center = sign * 9.125;
      for (let i = 0; i < 36; i++) {
        const start = Math.PI * 2 * random(), shift = (random() - .5) * 1.02;
        const end = start + .65 + 4.8 * random();
        c.strokeStyle = '#1c1a1a21';
        c.lineWidth = .15 + .18 * random();
        for (const radius of [8.52, 9.73]) circle(center, radius + shift, start, end);
      }
      c.strokeStyle = '#f8f3dfc8';
      c.lineWidth = .11;
      circle(center, 7.48);
      const facing = sign > 0 ? 0 : Math.PI;
      circle(center, 10.78, facing - Math.PI * .75, facing + Math.PI * .75);
      for (const edge of [-1.6, 1.6]) line(edge, sign * 7.62, edge, sign * 15.3);
    }
    line(-1.53, 0, 1.53, 0);
    c.restore();
  });
}

function apron(surfaces) {
  const material = new THREE.MeshStandardMaterial({ map: markings(), normalMap: surfaces.normal,
    normalScale: new THREE.Vector2(.54, .54), roughness: .81 });
  // Reuse the asphalt scan at its original scale below the paint and rubber.
  material.onBeforeCompile = shader => {
    shader.uniforms.aggregate = { value: surfaces.asphalt };
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n vNormalMapUv = (normalMapTransform * vec3(position.xz, 1.)).xy;');
    shader.fragmentShader = 'uniform sampler2D aggregate;\n' + shader.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\n diffuseColor.rgb *= .65 + 6.2 * texture2D(aggregate, vNormalMapUv).rgb;');
  };
  const positions = [], uv = [], indices = [], point = new THREE.Vector3();
  function add(lot, matrix) {
    const w = lot.width / 2, d = lot.depth / 2, k = positions.length / 3;
    const [cx, cy, scale] = lot.paint;
    for (const y of [0, -.14]) {
      for (const [x, z] of [[-w, -d], [-w, d], [w, d], [w, -d]]) {
        point.set(x, y, z).applyMatrix4(matrix);
        positions.push(point.x, point.y, point.z);
        uv.push((cx + scale * x) / mapWidth, 1 - (cy + scale * z) / mapHeight);
      }
    }
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
    for (let i = 0; i < 4; i++) {
      const a = k + i, b = k + (i + 1) % 4;
      indices.push(a, a + 4, b, b, a + 4, b + 4);
    }
  }
  function mesh() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const object = new THREE.Mesh(geometry, material);
    object.name = 'Service aprons';
    object.receiveShadow = true;
    return object;
  }
  return { add, mesh };
}

// Pack the rigid parts and the fabric separately. Only the fabric needs UV coordinates.
function equipment(map = null) {
  const vertices = [], normals = [], colors = [], indices = [];
  const coordinates = [];
  const cube = new THREE.BoxGeometry(), part = new THREE.Object3D();
  const world = new THREE.Matrix4(), normalMatrix = new THREE.Matrix3(), tint = new THREE.Color();
  const point = new THREE.Vector3(), direction = new THREE.Vector3(), lengthAxis = new THREE.Vector3(0, 0, 1);
  let base;
  function add(geometry, color) {
    part.updateMatrix();
    world.multiplyMatrices(base, part.matrix);
    normalMatrix.getNormalMatrix(world);
    const start = vertices.length / 3;
    const { position, normal, uv, shade } = geometry.attributes;
    if (map) coordinates.push(...uv.array);
    tint.setHex(color);
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(world);
      vertices.push(point.x, point.y, point.z);
      point.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix);
      normals.push(point.x, point.y, point.z);
      const light = shade ? 255 * shade.getX(i) : 255;
      colors.push(Math.round(tint.r * light), Math.round(tint.g * light), Math.round(tint.b * light));
    }
    const index = geometry.index;
    for (let i = 0; i < (index?.count ?? position.count); i++) indices.push(start + (index ? index.getX(i) : i));
  }
  function place(geometry, color, center, size) {
    part.position.fromArray(center);
    part.scale.fromArray(size);
    part.quaternion.identity();
    add(geometry, color);
  }
  function box(color, center, size) {
    place(cube, color, center, size);
  }
  function beam(color, a, b, width) {
    part.position.fromArray(a);
    direction.fromArray(b).sub(part.position);
    part.position.addScaledVector(direction, .5);
    part.scale.set(width, width, direction.length());
    part.quaternion.setFromUnitVectors(lengthAxis, direction.normalize());
    add(cube, color);
  }
  function mesh() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.Uint8BufferAttribute(colors, 3, true));
    if (map) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(coordinates, 2));
    geometry.setIndex(indices);
    const material = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: map ? .88 : .66,
      metalness: map ? 0 : .09, side: THREE.DoubleSide });
    const object = new THREE.Mesh(geometry, material);
    object.name = map ? 'Canopy fabric' : 'Paddock equipment';
    object.castShadow = object.receiveShadow = true;
    return object;
  }
  return { place, box, beam, mesh, locate(matrix) { base = matrix; } };
}

const steel = 0x596067, alloy = 0xbac2c5, black = 0x242933, white = 0xe6e6e1;
const teams = [0x20416c, 0xeab339, 0x942e31, 0x3a6676, 0x353747];

function trailerParts() {
  const outline = new THREE.Shape();
  outline.moveTo(-1.18, .42).lineTo(-1.18, 2.68).quadraticCurveTo(-1.18, 2.91, -.95, 2.91);
  outline.lineTo(.95, 2.91).quadraticCurveTo(1.18, 2.91, 1.18, 2.68).lineTo(1.18, .42).closePath();
  const shell = new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false, curveSegments: 6 });
  const profile = [[.17, -.10], [.29, -.104], [.33, -.076], [.335, .076], [.29, .104], [.17, .10]];
  const tire = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 20).rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(.18, .18, .203, 20).rotateZ(Math.PI / 2);
  return { shell, tire, hub };
}

function trailer({ box, beam, place }, parts, x, color, index) {
  const length = 5.8 + (index % 3) * .65, z = -7.35;
  const door = z + length / 2, hitch = z - length / 2;
  place(parts.shell, index % 4 ? white : 0x39404b, [x, 0, hitch], [1, 1, length]);
  box(steel, [x, .37, z], [2.37, .14, length + .08]);
  box(alloy, [x, 2.95, z + .5], [.74, .12, .81]);
  box(black, [x, 1.57, door + .02], [2.19, 2.23, .05]);
  for (const side of [-1, 1]) {
    const edge = x + side * 1.19;
    box(color, [edge, 2.26, z], [.032, .28, length]);
    box(alloy, [edge, .55, z], [.034, .16, length]);
    for (let j = 1; j < 5; j++) box(0x939ca0, [edge, 1.45, hitch + length * j / 5], [.009, 1.62, .016]);
    for (const offset of [.14, .93]) {
      const center = [x + 1.2 * side, .335, z + offset];
      place(parts.tire, 0x202125, center, [1, 1, 1]);
      place(parts.hub, alloy, center, [1, 1, 1]);
    }
    box(steel, [x + 1.25 * side, .73, z + .54], [.27, .065, 1.63]);
    box(white, [x + side * .545, 1.57, door + .05], [1.065, 2.16, .035]);
    box(steel, [x + side * .25, 1.57, door + .09], [.034, 2.17, .038]);
    for (const y of [.74, 1.52, 2.37]) box(alloy, [x + side, y, door + .083], [.29, .06, .02]);
    box(0xca3927, [x + 1.13 * side, .68, door + .04], [.09, .23, .035]);
    beam(steel, [x + .98 * side, .36, hitch], [x, .36, hitch - 1.16], .084);
  }
  box(steel, [x, .19, hitch - 1], [.075, .38, .075]);
}

function tentWall() {
  const wall = new THREE.PlaneGeometry(1, 1, 24, 10);
  const { position, uv } = wall.attributes;
  const shade = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    // The top rail and the end posts hold the panel. The lower hem can move.
    const free = Math.sin(Math.PI * u) * (1 - v);
    const fold = Math.sin(31 * u - 3 * v) + .45 * Math.sin(56 * u + v);
    position.setZ(i, -free * (.085 + .045 * fold));
    position.setY(i, v - .5 + .007 * free * fold);
    // Daylight reaches the sides. The roof blocks most of the sky near the rail.
    shade[i] = (.81 - .46 * v) * (.68 + .32 * (2 * u - 1) ** 2);
  }
  wall.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  wall.computeVertexNormals();
  return wall;
}

// One piece wraps around both corners. The open back leaves room for the crew's legs.
function tableSkirt(heights) {
  const skirt = new THREE.PlaneGeometry(1, 1, 40, heights.length - 1);
  const { position, uv } = skirt.attributes;
  const shade = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const column = i % 41 - 20, y = heights[Math.floor(i / 41)];
    const side = Math.max(0, Math.abs(column) - 12) / 8;
    const drop = 1 - y / desk.top;
    const fold = Math.sin(1.31 * column + drop) + .51 * Math.cos(2.13 * column - drop);
    const flare = -.004 + drop * (.04 + .021 * fold);
    const x = THREE.MathUtils.clamp(column / 12, -1, 1) * (desk.width / 2 + flare);
    const z = (.5 - side) * desk.depth + flare;
    position.setXYZ(i, x, y + .009 * drop * fold, z);
    uv.setY(i, y / desk.top);
    shade[i] = .88 - .40 * drop ** 3 + .07 * fold;
  }
  skirt.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  skirt.computeVertexNormals();
  return skirt;
}

function worktable({ box, beam, place, fabric, skirt, hem, lid }, x, z, index) {
  const center = z + desk.center, top = desk.top;
  box(0xb3b2ab, [x, top - .03, center], [desk.width, .06, desk.depth]);
  for (const side of [-1, 1]) {
    const leg = x + .94 * side;
    for (const end of [-.25, .25]) beam(steel, [leg, 0, center + end], [leg, top - .05, center - end], .04);
  }
  if (index % 2) {
    fabric.place(skirt, teams[index % teams.length], [x, 0, center], [1, 1, 1]);
    fabric.place(hem, 0xbec9cc, [x, 0, center], [1, 1, 1]);
    const laptop = x + (index % 4 === 1 ? -.46 : .46);
    box(black, [laptop, top + .012, center - .08], [.37, .024, .25]);
    place(lid, 0x414954, [laptop, top + .136, center + .061], [1, 1, 1]);
  } else {
    const kit = x + .59 * Math.sign(cartOffset(index));
    box(black, [kit, top + .092, center], [.52, .184, .32]);
    box(teams[index % teams.length], [kit, top + .21, center], [.53, .06, .33]);
    for (const dx of [-.17, .17]) box(alloy, [kit + dx, top + .15, center + .17], [.04, .081, .016]);
  }
}

function canopy(tent, x, z, color, index) {
  const { box, beam, fabric, roof, wall } = tent;
  const scale = tentScale(index), r = postOffset(index);
  const eave = 2.62 + .08 * (index % 4);
  fabric.place(roof, color, [x, eave, z], [scale, scale, scale]);
  box(color, [x, eave + 1.65 * scale, z], [.14, .13, .14]);
  for (const side of [-1, 1]) {
    box(alloy, [x + side * r, eave - .09, z], [.044, .044, r * 2]);
    box(alloy, [x, eave - .09, z + side * r], [r * 2, .044, .044]);
    for (const end of [-1, 1]) {
      const u = x + side * r, v = z + end * r;
      box(alloy, [u, eave / 2, v], [.056, eave - .08, .056]);
      box(black, [u, .071, v], [.23, .142, .23]);
      box(steel, [u, .161, v], [.176, .038, .176]);
      box(steel, [u, eave - .65, v], [.09, .104, .09]);
      beam(alloy, [u, eave - .65, v], [u - side * .71, eave - .09, v], .038);
      beam(alloy, [u, eave - .65, v], [u, eave - .09, v - end * .71], .038);
      beam(alloy, [u, eave - .08, v], [x, eave + 1.65 * scale - .10, z], .043);
    }
  }
  worktable(tent, x, z, index);
  if (index % 2) {
    for (const dx of [-.46, .46]) {
      box(black, [x + dx, .393, z], [.46, .05, .41]);
      box(black, [x + dx, .64, z - .207], [.46, .46, .05]);
      for (const edge of [-.175, .175]) {
        beam(steel, [x + dx + edge, 0, z - .19], [x + dx + edge, .39, z + .17], .029);
        beam(steel, [x + dx + edge, 0, z + .19], [x + dx + edge, .39, z - .17], .029);
      }
    }
  } else {
    const cart = x + cartOffset(index);
    box(black, [cart, .53, z - .63], [.85, 1.06, .7]);
    box(alloy, [cart, 1.09, z - .63], [.89, .06, .72]);
    for (let row = 0; row < 5; row++) box(steel, [cart, .27 + row * .16, z - .27], [.77, .028, .04]);
  }
  if (index % 3) {
    fabric.place(wall, index % 2 ? white : color, [x, (eave - .04) / 2, z - r - .03], [2 * r, eave - .14, 1]);
  }
}

function practiceCones(scene, matrix) {
  const course = scene.getObjectByName('Course cones');
  if (!course) return;
  const cones = new THREE.InstancedMesh(course.geometry, course.material, 66);
  const part = new THREE.Matrix4(), random = randomSequence(647);
  let index = 0;
  function mark(x, z) {
    part.makeRotationY(random() * Math.PI * 2).setPosition(x, .011, z).premultiply(matrix);
    cones.setMatrixAt(index++, part);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8;
      mark(side * (9.125 + 7.625 * Math.cos(a)), 7.625 * Math.sin(a));
    }
    for (let i = -6; i <= 6; i++) {
      const a = i * Math.PI / 8;
      mark(side * (9.125 + 10.625 * Math.cos(a)), 10.625 * Math.sin(a));
    }
    for (const z of [-14.6, -11.2, 11.2, 14.6]) mark(side * 1.5, z);
  }
  cones.name = 'Practice cones';
  cones.castShadow = cones.receiveShadow = true;
  scene.add(cones);
}

export function buildMichiganEvent({ scene, surfaces }, venue) {
  const paving = apron(surfaces), kit = equipment(), parts = trailerParts();
  const fabric = equipment(surfaces.venue);
  const tent = { box: kit.box, beam: kit.beam, place: kit.place, fabric, roof: venue.roof, wall: tentWall(),
    skirt: tableSkirt([.75, .68, .46, .24, .093]), hem: tableSkirt([.093, .047]),
    lid: new THREE.BoxGeometry(.37, .235, .018).rotateX(.24) };
  function prepare(lot) {
    const base = placement(lot);
    paving.add(lot, base);
    kit.locate(base);
    fabric.locate(base);
    return base;
  }
  let team = 0;
  for (const lot of lots) {
    const base = prepare(lot);
    for (const x of lot.stands) {
      const color = teams[team % teams.length];
      const z = .95 + team % 3;
      canopy(tent, x, z, team % 3 === 1 ? white : color, team);
      if (team % 2) {
        venue.spectators.table(base, x - .46, z);
        venue.spectators.table(base, x + .46, z);
      }
      if (team % 2 === 0) trailer(kit, parts, x, color, team);
      team++;
    }
  }
  const base = prepare(pad);
  canopy(tent, -22.8, -9, white, team);
  venue.spectators.table(base, -23.26, -9);
  venue.spectators.table(base, -22.34, -9);
  canopy(tent, 22.8, 8.75, teams[0], team + 1);
  practiceCones(scene, base);
  scene.add(paving.mesh(), kit.mesh(), fabric.mesh());
}

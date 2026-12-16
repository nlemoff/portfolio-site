import * as THREE from 'three';
import { batchParts, canvasTex, randomSequence } from './graphics.js';
import { splitSpoke } from './spokes.js';

const turn = 2 * Math.PI;
const cabinetBase = [1.32, .66], rackBase = [1.09, .568], airCartBase = [.62, .57];

// The paint and the metal share one atlas. Each entry gives the tile, color, roughness, and metalness.
const finishes = {
  navy:   [0, 0, 1, '#152846', .33, .22],
  blue:   [1, 0, 1, '#174b8a', .32, .24],
  gold:   [2, 0, 1, '#ffb627', .34, .15],
  frame:  [3, 0, 1, '#303943', .41, .56],
  steel:  [4, 0, 1, '#808b94', .27, .78],
  alloy:  [5, 0, 1, '#c0c7ca', .30, .75],
  chrome: [6, 0, 1, '#dfdedd', .20, .86],
  brass:  [7, 0, 1, '#c49f58', .26, .74],
  black:  [0, 1, 1, '#14171a', .62, .04],
  rubber: [1, 1, 1, '#27292b', .72, .01],
  rim:    [2, 1, 1, '#49525e', .22, .74],
  white:  [3, 1, 1, '#edece1', .38, .15],
  hose:   [4, 1, 1, '#ee8222', .42, .05],
  red:    [5, 1, 1, '#c02720', .30, .11],
  label:  [6, 1, 2, '#162438', .41, .12],
  team:   [0, 2, 3, '#122343', .37, .16],
  vents:  [3, 2, 2, '#252e38', .50, .37],
  keys:   [5, 2, 2, '#191c21', .62, .01],
  dial:   [7, 2, 1, '#e2e3df', .30, .12],
};

function workshopFinish() {
  const properties = new Uint8Array(8 * 3 * 4);
  const map = canvasTex(768, 288, c => {
    const random = randomSequence(263);
    for (const [name, [x, y, w, color, rough, metal]] of Object.entries(finishes)) {
      c.save();
      c.translate(96 * x, 96 * y);
      c.fillStyle = color;
      c.fillRect(0, 0, 96 * w, 96);
      for (let i = 0; i < w; i++) {
        properties.set([0, rough * 255, metal * 255, 255], 4 * (8 * (2 - y) + x + i));
      }
      if (name === 'team' || name === 'label') {
        c.fillStyle = '#ffbd28';
        c.fillRect(0, 73, w * 96, 5);
        c.font = 'italic 900 47px Arial, sans-serif';
        c.fillStyle = '#f7f5eb';
        c.textAlign = 'center';
        c.fillText(name === 'team' ? 'BERKELEY' : 'FEB', w * 48, 62, w * 66);
        c.transform(1, 0, -.26, 1, 13, 0);
        for (const edge of [15, w * 96 - 35]) {
          c.fillStyle = '#366196';
          c.fillRect(edge, 18, 11, 50);
          c.fillStyle = '#ffbd28';
          c.fillRect(edge + 14, 18, 5, 50);
        }
      } else if (name === 'vents') {
        for (let j = 12; j < 86; j += 6) {
          c.fillStyle = '#10151b';
          c.fillRect(12, j, 168, 3);
          c.fillStyle = '#586673';
          c.fillRect(12, j + 3, 168, 1);
        }
      } else if (name === 'keys') {
        for (let j = 9; j < 85; j += 13) {
          for (let i = 10; i < 180; i += 10) {
            c.fillStyle = '#454c54';
            c.fillRect(i, j, 8, 10);
            c.fillStyle = '#9dabb3';
            c.fillRect(i + 2, j + 2, 2, 2);
          }
        }
        c.fillStyle = '#565e66';
        c.fillRect(40, 74, 59, 10);
      } else if (name === 'dial') {
        c.translate(48, 48);
        c.rotate(-2.4);
        for (let i = 0; i <= 24; i++) {
          c.fillStyle = i > 19 ? '#af2727' : '#12161c';
          c.fillRect(-1, -36, 2, i % 4 ? 5 : 11);
          c.rotate(.2);
        }
        c.rotate(-2.6);
        c.fillStyle = '#4c565e';
        c.font = 'bold 11px Arial, sans-serif';
        c.fillText('bar', -8, 17);
        c.rotate(.78);
        c.fillStyle = '#b3271b';
        c.fillRect(-2, -29, 4, 34);
      } else {
        // Brush the exposed metal along the long axis of the panel.
        for (let i = 0; i < 110; i++) {
          c.fillStyle = random() < .5 ? '#0e162514' : '#ffffff0c';
          const u = random() * 96;
          c.fillRect(u, 96 * random(), Math.min(96 - u, metal > .6 ? 48 : 2), .8);
        }
      }
      c.restore();
    }
  });
  const finish = new THREE.DataTexture(properties, 8, 3);
  finish.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map, metalnessMap: finish, roughnessMap: finish, metalness: 1, roughness: 1 });
}

// Keep the large faces flat. Only the rim of the sheet metal reflects a curved highlight.
function foldedPanel(size, radius) {
  const geometry = new THREE.BoxGeometry(3, 3, 3, 3, 3, 3);
  const { position, normal } = geometry.attributes;
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    n.set(Math.trunc(p.x), Math.trunc(p.y), Math.trunc(p.z)).normalize();
    p.set(Math.sign(p.x) * (size[0] / 2 - radius), Math.sign(p.y) * (size[1] / 2 - radius),
      Math.sign(p.z) * (size[2] / 2 - radius));
    p.addScaledVector(n, radius);
    position.setXYZ(i, p.x, p.y, p.z);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}

function lathe(profile, segments) {
  const points = profile.map(([r, z]) => new THREE.Vector2(r, z));
  return new THREE.LatheGeometry(points, segments).rotateX(Math.PI / 2);
}

function assembly(material) {
  const parts = new THREE.Group();
  const up = new THREE.Vector3(0, 1, 0);
  function mount(geometry, center) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...center);
    parts.add(mesh);
    return mesh;
  }
  function part(name, geometry, center) {
    const [x, y, width] = finishes[name];
    const { position, normal, uv } = geometry.attributes;
    const artwork = width > 1 || name === 'dial';
    for (let i = 0; i < uv.count; i++) {
      // Keep the grain at the same scale on a small bolt and a full panel.
      const a = Math.abs(normal.getX(i)) > .5 ? position.getZ(i) : position.getX(i);
      const b = Math.abs(normal.getY(i)) > .5 ? position.getZ(i) : position.getY(i);
      const u = artwork ? uv.getX(i) : .5 + .32 * a;
      const v = artwork ? uv.getY(i) : .5 + .32 * b;
      uv.setXY(i, (x + .09 + u * (width - .18)) / 8, (2 - y + .09 + v * .82) / 3);
    }
    return mount(geometry, center);
  }
  function box(name, size, center, bend = 0) {
    return part(name, bend ? foldedPanel(size, bend) : new THREE.BoxGeometry(...size), center);
  }
  function rod(name, r, start, end, segments = 12) {
    const a = new THREE.Vector3(...start), b = new THREE.Vector3(...end);
    const geometry = new THREE.CylinderGeometry(r, r, a.distanceTo(b), segments);
    const mesh = part(name, geometry, a.clone().lerp(b, .5).toArray());
    mesh.quaternion.setFromUnitVectors(up, b.sub(a).normalize());
  }
  function tube(name, radius, points, segments) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    part(name, new THREE.TubeGeometry(curve, segments, radius, 8), [0, 0, 0]);
  }
  function face(name, w, h, center, yaw = 0) {
    const plane = part(name, new THREE.PlaneGeometry(w, h), center);
    plane.rotation.y = yaw;
    return plane;
  }
  function geometry() {
    batchParts(parts);
    return parts.children[0].geometry;
  }
  return { part, mount, box, rod, tube, face, geometry };
}

function caster(material) {
  const model = assembly(material);
  const { part, box, rod } = model;
  part('rubber', lathe([[.017, -.017], [.036, -.017], [.047, -.012], [.047, .012],
    [.036, .017], [.017, .017]], 16), [0, .047, 0]);
  rod('alloy', .021, [0, .047, -.02], [0, .047, .02]);
  rod('steel', .008, [0, .047, -.03], [0, .047, .03], 6);
  for (const side of [-1, 1]) {
    box('steel', [.031, .072, .005], [.009, .071, side * .023]).rotation.z = -.34;
  }
  rod('steel', .028, [.019, .099, 0], [.019, .121, 0]);
  return model.geometry();
}

function casterPositions(width, depth) {
  const x = width / 2 - .082, z = depth / 2 - .062;
  return [[-x, -z], [-x, z], [x, -z], [x, z]];
}

function casterFrame(model, wheel, [width, depth]) {
  model.box('frame', [width, .04, depth], [0, .14, 0], .012);
  for (const [x, z] of casterPositions(width, depth)) {
    model.mount(wheel, [x, 0, z]).rotation.y = x > 0 ? .09 : -.31;
  }
}

function cabinet(material, wheel) {
  const model = assembly(material);
  const { box, face, tube } = model;
  casterFrame(model, wheel, cabinetBase);
  box('navy', [1.31, .83, .627], [0, .57, -.012], .025);
  box('black', [1.25, .76, .044], [0, .563, .303]);
  box('alloy', [1.35, .052, .705], [0, .995, 0], .012);
  box('rubber', [1.324, .013, .685], [0, 1.0255, 0]);
  for (const side of [-1, 1]) {
    const x = .64 * side;
    box('frame', [.042, .782, .082], [x, .571, .296], .01);
    box('chrome', [.012, .766, .005], [x, .571, .339]);
    face('team', .566, .113, [.657 * side, .674, 0], side * Math.PI / 2);
    face('vents', .424, .164, [.657 * side, .378, 0], side * Math.PI / 2);
    tube('alloy', .014, [[x, .86, -.224], [side * .734, .86, -.213], [side * .744, .86, -.15],
      [side * .744, .86, .15], [side * .734, .86, .213], [x, .86, .224]], 14);
  }
  let y = .205;
  for (const height of [.193, .145, .113, .093, .093, .093]) {
    box('navy', [.862, height - .009, .029], [-.18, y + height / 2, .337]);
    box('frame', [.853, .041, .018], [-.18, y + height - .031, .351]);
    box('alloy', [.851, .016, .042], [-.18, y + height - .014, .364]);
    box('white', [.081, .014, .005], [.153, y + height - .039, .362]);
    y += height;
  }
  box('blue', [.343, .724, .032], [.437, .569, .338], .009);
  box('gold', [1.223, .026, .03], [0, .946, .339]);
  face('label', .267, .126, [.436, .813, .356]);
  face('vents', .264, .183, [.437, .365, .356]);
  box('frame', [.045, .133, .021], [.304, .606, .36]);
  box('alloy', [.018, .094, .032], [.304, .606, .38]);
  return model.geometry();
}

const wheelColumns = [-.243, .243], wheelRows = [.508, 1.021];

function tireRack(material, wheel) {
  const model = assembly(material);
  const { box, rod, tube, face } = model;
  casterFrame(model, wheel, rackBase);
  for (const x of [-.513, .513]) {
    box('navy', [.044, 1.248, .057], [x, .78, -.167]);
    rod('alloy', .018, [x, .15, .23], [x, .898, -.164]);
    rod('steel', .021, [x, .15, -.23], [x, 1.17, -.173]);
    tube('steel', .016, [[x, 1.37, -.17], [x, 1.439, -.115], [x, 1.439, .121],
      [x, 1.407, .164], [x, 1.34, .158], [x, .815, -.157]], 28);
    for (const y of [.31, 1.23]) box('gold', [.046, .077, .06], [x, y, -.167]);
  }
  for (const y of wheelRows) {
    box('frame', [.998, .069, .052], [0, y, -.166]);
    for (const x of wheelColumns) {
      rod('alloy', .012, [x, y, -.166], [x, y, .143]);
      rod('brass', .024, [x, y, .122], [x, y, .146], 8);
    }
  }
  box('navy', [1.03, .155, .052], [0, 1.324, -.164], .012);
  face('team', .875, .14, [0, 1.324, -.136]);
  box('gold', [1.066, .051, .038], [0, .174, .264]);
  return model.geometry();
}

// The spares use the 16-inch slicks and 10-inch split-spoke rims of the SN4 and SN5.
function slick() {
  const map = canvasTex(1024, 256, (c, w, h) => {
    const random = randomSequence(7021);
    const band = c.createLinearGradient(0, 0, 0, h);
    for (const [t, color] of [[0, '#111114'], [.105, '#26262a'], [.21, '#1a1a1c'], [.32, '#393937'], [.5, '#303031']]) {
      band.addColorStop(t, color);
      band.addColorStop(1 - t, color);
    }
    c.fillStyle = band;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 920; i++) {
      const x = random() * w, y = 58 + 139 * random(), length = 10 + 79 * random();
      c.fillStyle = i % 3 ? '#090a0c31' : '#b3aca318';
      c.fillRect(x, y, length, .55 + random());
      if (x + length > w) c.fillRect(0, y, x + length - w, 1);
    }
    for (let i = 0; i < 2; i++) {
      for (const y of [7, 10, 50, 54]) {
        c.fillStyle = '#151518';
        c.fillRect(0, y, w, 1);
        c.fillStyle = '#373637';
        c.fillRect(0, y + 1, w, 1);
      }
      c.save();
      c.translate(0, 62);
      c.scale(1, -1);
      for (const x of [0, 512]) {
        c.fillStyle = '#d5cec0';
        c.font = 'italic 900 28px Arial, sans-serif';
        c.fillText('FEB', x + 41, 41);
        c.fillStyle = '#b8b3a8';
        c.font = 'bold 22px Arial, sans-serif';
        c.fillText('R20', x + 316, 40);
        c.fillStyle = '#484748';
        c.font = 'bold 12px Arial, sans-serif';
        c.fillText('16 × 7.5 – 10', x + 161, 35);
        c.fillStyle = '#e9e0b8';
        c.fillRect(x + 444, 21, 4, 21);
      }
      c.restore();
      c.translate(w, h);
      c.rotate(Math.PI);
    }
  }, true);
  const shoulder = [[.2032, 0, .5], [.2025, .071, .71], [.2, .086, .75], [.194, .094, .785],
    [.185, .097, .81], [.154, .098, .895], [.136, .092, .96], [.126, .086, 1]];
  const profile = shoulder.slice(1).reverse().map(([r, z, v]) => [r, -z, 1 - v]).concat(shoulder);
  const geometry = lathe(profile, 40);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getX(i), profile[i % profile.length][2]);
  geometry.normalizeNormals();
  const material = new THREE.MeshStandardMaterial({ map, roughness: .71, envMapIntensity: .76 });
  return { geometry, material };
}

function rim(material) {
  const model = assembly(material);
  const { part, rod } = model;
  const barrel = [[.119, -.09], [.134, -.09], [.135, .087], [.133, .091], [.123, .091],
    [.116, .083], [.115, -.083], [.119, -.09]];
  part('rim', lathe(barrel, 36), [0, 0, 0]);
  part('chrome', lathe([[.128, .0913], [.124, .0913], [.122, .09]], 36), [0, 0, 0]);
  const { outline, bevel } = splitSpoke(.127, 8);
  const spoke = new THREE.Shape(outline.map(p => new THREE.Vector2(...p)));
  const geometry = new THREE.ExtrudeGeometry(spoke, { depth: .014, bevelSegments: 1, bevelThickness: bevel, bevelSize: bevel });
  part('rim', geometry, [0, 0, .058]);
  for (let i = 1; i < 8; i++) model.mount(geometry, [0, 0, .058]).rotation.z = turn * i / 8;
  // Leave the center bore open for the carrier pin.
  part('steel', lathe([[.016, .031], [.042, .031], [.044, .07], [.04, .076],
    [.017, .076], [.016, .031]], 24), [0, 0, 0]);
  for (let i = 0; i < 4; i++) {
    const x = .029 * Math.cos(i * turn / 4), y = .029 * Math.sin(i * turn / 4);
    rod('black', .006, [x, y, .075], [x, y, .077], 8);
  }
  return model.geometry();
}

function inflationCart(material, wheel) {
  const model = assembly(material);
  const { box, part, rod, tube, face } = model;
  casterFrame(model, wheel, airCartBase);
  for (const x of [-.206, .206]) {
    rod('steel', .017, [x, .15, .189], [x, .74, -.162]);
    rod('frame', .019, [x, .15, -.163], [x, 1.22, -.163]);
  }
  tube('frame', .019, [[-.206, 1.21, -.163], [-.206, 1.27, -.163], [-.172, 1.33, -.191],
    [.172, 1.33, -.191], [.206, 1.27, -.163], [.206, 1.21, -.163]], 26);
  const tank = [[.014, 0], [.09, .016], [.127, .052], [.139, .113], [.139, .74], [.128, .804],
    [.096, .838], [.04, .861], [.033, .884]];
  part('blue', lathe(tank, 32), [0, .16, 0]).rotation.x = -Math.PI / 2;
  part('label', new THREE.CylinderGeometry(.141, .141, .105, 12, 1, true, -.84, 1.68), [0, .60, 0]);
  for (const y of [.32, .846]) {
    rod('alloy', .143, [0, y, 0], [0, y + .035, 0], 24);
    box('frame', [.431, .036, .064], [0, y + .017, -.151]);
  }
  rod('brass', .032, [0, 1.035, 0], [0, 1.147, 0]);
  rod('brass', .019, [-.12, 1.086, 0], [.13, 1.086, 0]);
  rod('red', .043, [-.134, 1.086, 0], [-.11, 1.086, 0], 16);
  rod('black', .07, [0, 1.185, -.02], [0, 1.185, .043], 24);
  rod('chrome', .064, [0, 1.185, .038], [0, 1.185, .05], 24);
  const glass = new THREE.CircleGeometry(.057, 24);
  part('dial', glass, [0, 1.185, .051]);
  // Wrap one continuous hose around the hook. The free end hangs beside the last turn.
  rod('steel', .018, [0, .938, .088], [0, .938, .288]);
  const path = [[.12, 1.086, 0], [.191, 1.07, .036], [.235, .93, .10], [.212, .82, .149]];
  for (let j = 0; j <= 32; j++) {
    const t = j / 8 + .25, r = .201 + .004 * Math.sin(5 * t);
    path.push([r * Math.sin(turn * t), .686 + .281 * Math.cos(turn * t), .173 + .026 * t]);
  }
  path.push([.222, .556, .283], [.234, .457, .283]);
  tube('hose', .011, path, 150);
  rod('brass', .015, [.234, .469, .283], [.234, .398, .283]);
  rod('steel', .01, [.234, .398, .283], [.234, .352, .283]);
  return model.geometry();
}

function workstation(material) {
  const model = assembly(material);
  const { box, rod, face, tube } = model;
  const screens = [];
  for (const side of [-1, 1]) {
    const x = side * .321, yaw = -.094 * side;
    box('frame', [.187, .016, .162], [x, 1.04, -.212], .006);
    rod('alloy', .021, [x, 1.047, -.211], [x, 1.507, -.211]);
    box('black', [.102, .104, .103], [x, 1.498, -.177]);
    box('rubber', [.63, .374, .055], [x, 1.494, -.108], .013).rotation.y = yaw;
    const screen = new THREE.PlaneGeometry(.602, .339);
    const uv = screen.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (side === 1 ? .5 : 0) + .5 * uv.getX(i));
    screen.rotateY(yaw);
    screen.translate(x, 1.5, -.078);
    screens.push(screen);
    box('alloy', [.056, .006, .004], [x, 1.318, -.079]).rotation.y = yaw;
    tube('black', .006, [[x - .092, 1.354, -.142], [x - .133, 1.191, -.183],
      [x - .027, 1.129, -.219], [x, 1.037, -.28]], 9);
  }
  box('black', [.447, .021, .165], [-.063, 1.043, .153], .009);
  face('keys', .426, .146, [-.063, 1.055, .153]).rotation.x = -Math.PI / 2;
  box('rubber', [.067, .035, .104], [.255, 1.05, .157], .017);
  return { geometry: model.geometry(), screens };
}

function socketSet(material) {
  const model = assembly(material);
  const { box, face, rod, part } = model;
  box('navy', [.59, .069, .344], [0, 1.0665, 0], .012);
  box('black', [.561, .011, .324], [0, 1.1, 0]);
  box('blue', [.59, .342, .044], [0, 1.258, -.202], .014).rotation.x = -.27;
  face('team', .468, .12, [0, 1.266, -.177]).rotation.x = -.27;
  for (const x of [-.198, .198]) {
    box('gold', [.053, .041, .012], [x, 1.079, .174]);
    box('steel', [.113, .022, .026], [x, 1.099, -.155]);
  }
  for (let i = 0; i < 8; i++) {
    const x = -.21 + .06 * i, r = .012 + .0016 * i, h = .033 + .003 * i;
    const socket = [[r, 0], [r, h - .002], [r - .002, h], [.004, h]];
    part('chrome', lathe(socket, 14), [x, 1.104, -.078]).rotation.x = -Math.PI / 2;
    part('black', new THREE.CircleGeometry(.64 * r, 6), [x, 1.105 + h, -.078]).rotation.x = -Math.PI / 2;
  }
  rod('alloy', .011, [-.186, 1.12, .064], [.137, 1.12, .064]);
  rod('red', .016, [.067, 1.12, .064], [.221, 1.12, .064]);
  rod('steel', .029, [-.187, 1.105, .064], [-.187, 1.138, .064], 16);
  rod('chrome', .01, [-.187, 1.138, .064], [-.187, 1.144, .064]);
  return model.geometry();
}

// The charts show the current track, so no live data or frame updates are necessary.
function displays(track) {
  const map = canvasTex(1024, 288, (c, w, h) => {
    c.fillStyle = '#091424';
    c.fillRect(0, 0, w, h);
    for (const x of [0, 512]) {
      c.fillStyle = '#254774';
      c.fillRect(x, 0, 512, 48);
      c.fillStyle = '#ffbb29';
      c.fillRect(x, 0, 98, 48);
      c.font = 'italic 900 32px Arial, sans-serif';
      c.fillStyle = '#102343';
      c.fillText('FEB', x + 15, 36);
      c.fillStyle = '#effaff';
      c.font = 'bold 22px Arial, sans-serif';
      c.fillText(x ? 'TRACK MAP' : 'CIRCUIT DATA', x + 118, 33);
      c.font = 'bold 20px monospace';
      c.fillText(x ? (track.L / 1000).toFixed(2) + ' km' : 'PROFILE', x + 405, 32);
      c.fillStyle = '#20334a';
      for (let i = 22; i < 500; i += 26) c.fillRect(x + i, 62, 1, 210);
      for (let i = 66; i < 274; i += 25) c.fillRect(x + 17, i, 478, 1);
    }
    function graph(data, y, label, color) {
      const peak = Math.max(.00001, Math.max(...data), -Math.min(...data));
      c.fillStyle = c.strokeStyle = color;
      c.font = 'bold 17px Arial, sans-serif';
      c.fillText(label, 21, y - 42);
      c.lineWidth = 3;
      c.beginPath();
      for (let i = 0; i < track.N; i++) c.lineTo(21 + 473 * i / track.N, y - 35 * data[i] / peak);
      c.stroke();
    }
    graph(track.K, 122, 'CURVATURE', '#77e7de');
    graph(track.HD, 230, 'GRADE', '#ffbf32');
    const left = Math.min(...track.X), right = Math.max(...track.X);
    const bottom = Math.min(...track.Y), top = Math.max(...track.Y);
    const scale = Math.min(448 / (right - left), 186 / (top - bottom));
    const x = i => 768 + (track.X[i] - (left + right) / 2) * scale;
    const y = i => 168 - (track.Y[i] - (top + bottom) / 2) * scale;
    let k = 0;
    for (const [i, end] of [...track.sectors, track.L].entries()) {
      c.lineWidth = 8;
      c.strokeStyle = ['#ffbf32', '#83dbff', '#69e3be'][i];
      c.beginPath();
      c.moveTo(x(k), y(k));
      while (k < track.N && k * track.ds < end) {
        k++;
        c.lineTo(x(k % track.N), y(k % track.N));
      }
      c.stroke();
    }
    c.fillStyle = '#ffffff';
    c.fillRect(x(0) - 7, y(0) - 7, 14, 14);
  });
  return new THREE.MeshStandardMaterial({
    map, color: 0x505760, roughness: .28, emissiveMap: map, emissive: 0xeff6fc,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
}

function contact() {
  const map = canvasTex(64, 64, c => {
    const shade = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    shade.addColorStop(0, '#070a11b0');
    shade.addColorStop(.5, '#070a1178');
    shade.addColorStop(1, '#070a1100');
    c.fillStyle = shade;
    c.fillRect(0, 0, 64, 64);
  });
  return new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetUnits: -1 });
}

function placement(x, y, z, yaw = 0) {
  return new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
}

function equipment(group, track, floor) {
  const finish = workshopFinish(), casterWheel = caster(finish);
  const rubber = slick(), reel = inflationCart(finish, casterWheel), tools = socketSet(finish);
  const station = workstation(finish), glass = displays(track);
  const chests = [], racks = [], wheels = [], shadows = [];
  const fittings = new THREE.Group();
  fittings.name = 'Garage accessories';
  function accessory(geometry, matrix, material = finish) {
    const part = new THREE.Mesh(geometry, material);
    part.applyMatrix4(matrix);
    part.castShadow = material === finish;
    part.receiveShadow = true;
    fittings.add(part);
  }
  function contactPatch(base, [w, d]) {
    const shade = (x, z, width, depth) => shadows.push(base.clone().multiply(placement(x, .004, z))
      .scale(new THREE.Vector3(width, 1, depth)));
    shade(0, 0, 1.48 * w, 1.72 * d);
    for (const [x, z] of casterPositions(w, d)) shade(x, z, .25, .14);
  }
  function chest(x, z, yaw) {
    const base = placement(x, floor, z, yaw);
    chests.push(base);
    contactPatch(base, cabinetBase);
    return base;
  }
  function consoleCart(x, z, yaw) {
    const base = chest(x, z, yaw);
    accessory(station.geometry, base);
    for (const screen of station.screens) accessory(screen, base, glass);
  }
  function rack(x, z, yaw) {
    const base = placement(x, floor, z, yaw);
    racks.push(base);
    contactPatch(base, rackBase);
    for (const dx of wheelColumns) {
      for (const y of wheelRows) wheels.push(base.clone().multiply(placement(dx, y, .045)));
    }
  }
  function service(x, z, yaw) {
    const base = placement(x, floor, z, yaw);
    accessory(reel, base);
    contactPatch(base, airCartBase);
  }
  function spares(x, z) {
    for (let i = 0; i < 2; i++) {
      wheels.push(placement(x + .012 * i, floor + .098 + .196 * i, z).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)));
    }
    shadows.push(placement(x, floor + .004, z).scale(new THREE.Vector3(.62, 1, .62)));
  }

  function toolCart(x, z, yaw) {
    const base = chest(x, z, yaw);
    const tray = x > 0 ? placement(.14, 0, 0, -.14) : placement(-.14, 0, 0, .14);
    accessory(tools, base.clone().multiply(tray));
  }
  function instances(name, matrices, geometry, material, castShadow = false) {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    mesh.name = name;
    for (const [i, matrix] of matrices.entries()) mesh.setMatrixAt(i, matrix);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = !material.isMeshBasicMaterial;
    group.add(mesh);
  }
  function install() {
    // The lettering and the spokes rotate together on each pin.
    const random = randomSequence(track.N + 721);
    for (const wheel of wheels) wheel.multiply(new THREE.Matrix4().makeRotationZ(random() * turn));
    instances('Tool cabinets', chests, cabinet(finish, casterWheel), finish, true);
    instances('Wheel racks', racks, tireRack(finish, casterWheel), finish);
    instances('Spare slicks', wheels, rubber.geometry, rubber.material, true);
    instances('Spare rims', wheels, rim(finish), finish);
    instances('Equipment contact shadows', shadows, new THREE.PlaneGeometry().rotateX(-Math.PI / 2), contact());
    batchParts(fittings);
    group.add(fittings);
  }
  return { chest, consoleCart, toolCart, rack, service, spares, install };
}

// Each open bay supplies its center and the shutter position from pitLane.
export function addGarageEquipment(group, openBays, track) {
  if (!openBays.length) return;
  const { chest, consoleCart, toolCart, rack, service, spares, install } = equipment(group, track, .07);
  // Leave the center of each bay open for the car and keep a clear path along the apron.
  for (const [i, { x, door }] of openBays.entries()) {
    if (x === 52) {
      consoleCart(x - 2.15, 1.54, .45);
      rack(x + 2.08, 1.85, .63);
    } else if (x === 4) {
      consoleCart(x + 2.18, 1.27, -.11);
      rack(x - 2.25, 1.34, .22);
    } else if (i === 0) {
      rack(x + 2.12, 1.04, -.46);
      chest(x - 3.24, -3.55, Math.PI / 2);
    } else {
      const side = i % 8 < 4 ? 1 : -1;
      const depth = 1.1 + .96 * door;
      if (i % 4 === 1) {
        service(x + side * 2.76, depth, side * (.19 + .36 * door));
        if (x > 0) spares(x + side * 1.98, depth + .247);
      } else if (i % 4 === 2) {
        if (door < .37) {
          consoleCart(x - side * 2.1, depth, .21 + door);
        } else {
          toolCart(x - side * 3.08, -4.06 + door, side * 1.34);
        }
      }
    }
  }

  install();
}

export function addPaddockEquipment(group, track, centers) {
  const { consoleCart, toolCart, rack, service, spares, install } = equipment(group, track, .04);
  for (const x of centers) {
    const side = Math.sign(x);
    consoleCart(x - side * 1.54, -1.85, .46 * side);
    rack(x + side * 1.88, -3.12, -.45 * side);
    toolCart(x - side * 1.97, -4.73, 1.1 * side);
    service(x + side * 1.77, -1.17, -.35 * side);
    spares(x + side * 1.26, -2.22);
  }
  install();
}

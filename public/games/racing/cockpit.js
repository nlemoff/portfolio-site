import * as THREE from 'three';
import { batchParts, canvasTex, randomSequence } from './graphics.js';

const TAU = 2 * Math.PI;
const sides = [-1, 1];
const up = new THREE.Vector3(0, 1, 0);

function group(parent, x = 0, y = 0, z = 0) {
  const part = new THREE.Group();
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}

function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const part = new THREE.Mesh(geometry, material);
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}

function rod(parent, material, start, end, radius, segments = 10) {
  const a = new THREE.Vector3(...start), b = new THREE.Vector3(...end);
  const axis = b.clone().sub(a);
  const part = mesh(parent, new THREE.CylinderGeometry(radius, radius, axis.length(), segments), material);
  part.position.lerpVectors(a, b, .5);
  part.quaternion.setFromUnitVectors(up, axis.normalize());
  return part;
}

function cord(parent, material, path, radius, segments = 12) {
  const curve = new THREE.CatmullRomCurve3(path.map(p => new THREE.Vector3(...p)));
  return mesh(parent, new THREE.TubeGeometry(curve, segments, radius, 7), material);
}

// The first tangent follows the profile. The second follows the circumference.
function surface(rows, columns, sample, closed = false) {
  const positions = [], uv = [], indices = [], stride = columns + 1;
  for (let row = 0; row <= rows; row++) {
    for (let col = 0; col <= columns; col++) {
      const u = col / columns;
      positions.push(...sample(row, u));
      uv.push(u, row / rows);
      if (row && col) {
        const a = (row - 1) * stride + col - 1, b = a + stride;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  if (closed) {
    const normals = geometry.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let i = 0; i < normals.count; i += stride) {
      a.fromBufferAttribute(normals, i).add(b.fromBufferAttribute(normals, i + columns)).normalize();
      normals.setXYZ(i, a.x, a.y, a.z);
      normals.setXYZ(i + columns, a.x, a.y, a.z);
    }
  }
  return geometry;
}

// Each horizontal section gives height, center along the chassis, depth radius and half width.
function shell(sections, segments = 32) {
  return surface(sections.length - 1, segments, (i, u) => {
    const [y, x, depth, width] = sections[i];
    return [x + depth * Math.cos(TAU * u), y, width * Math.sin(TAU * u)];
  }, true);
}

function sectionAt(profile, y) {
  let i = 1;
  while (profile[i][0] < y) i++;
  const a = profile[i - 1], b = profile[i], t = (y - a[0]) / (b[0] - a[0]);
  const at = j => a[j] + (b[j] - a[j]) * t;
  return [at(1), at(2), at(3)];
}

function textile(c, w, h) {
  const random = randomSequence(92);
  const image = c.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (y * w + x) * 4;
    const value = 205 + 35 * random() + ((x + 3 * y) % 4 === 1 ? 15 : -18);
    image.data[k] = image.data[k + 1] = image.data[k + 2] = value;
    image.data[k + 3] = 255;
  }
  c.putImageData(image, 0, 0);
}

function sleeves(c, w, h) {
  c.fillStyle = '#23262a';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#141619';
  c.fillRect(0, 0, w, 169);
  for (let x = 0; x < w; x += w / 3) {
    c.strokeStyle = '#44464c';
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(x, h);
    c.lineTo(x + 8, 180);
    c.lineTo(x + 36, 150);
    c.lineTo(x + 24, 0);
    c.stroke();
    c.strokeStyle = '#a1a2a0';
    c.setLineDash([4, 5]);
    c.lineWidth = 2;
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = '#deded6';
    c.beginPath();
    c.moveTo(x + 27, 128);
    c.lineTo(x + 122, 105);
    c.lineTo(x + 105, 131);
    c.lineTo(x + 32, 140);
    c.fill();
    c.fillStyle = '#ffb623';
    c.fillRect(x + 32, 146, 105, 6);
  }
  c.fillStyle = '#0f1114';
  for (const y of [2, 53, 58, 159, 172, 192]) c.fillRect(0, y, w, 4);
}

function harness(c, w, h) {
  const red = c.createLinearGradient(0, 0, w, 0);
  for (const [t, color] of [[0, '#42090c'], [.08, '#df2531'], [.5, '#b01318'], [.93, '#f43031'], [1, '#681116']]) red.addColorStop(t, color);
  c.fillStyle = red;
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#43070755';
  for (let y = 0; y < h; y += 4) c.fillRect(0, y, w, 1);
  c.fillStyle = '#141519';
  c.fillRect(14, 209, w - 28, 161);
  c.setLineDash([5, 6]);
  c.strokeStyle = '#f1c8b3';
  c.lineWidth = 2;
  c.strokeRect(9, 0, w - 18, h);
  c.translate(w / 2, 289);
  c.rotate(-Math.PI / 2);
  c.textAlign = 'center';
  c.fillStyle = '#edba38';
  c.font = 'italic 900 23px Arial, sans-serif';
  c.fillText('BERKELEY', 0, 0);
  c.fillStyle = '#efeee9';
  c.font = 'bold 13px Arial, sans-serif';
  c.fillText('FORMULA ELECTRIC', 0, 17);
}

function finishes(VP) {
  const finish = (color, roughness, metalness = 0, map = null) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, map });
  const fabric = canvasTex(256, 256, textile, true);
  return {
    suit: finish(VP.look.suit ?? 0x202329, .9, 0, fabric),
    sleeve: finish(0xffffff, .87, 0, canvasTex(512, 512, sleeves)),
    glove: finish(0x191a1d, .74, 0, fabric),
    seams: finish(0x56585b, .74, 0, fabric),
    cream: finish(0xf2f1e9, .78, 0, fabric),
    belts: finish(0xffffff, .7, 0, canvasTex(128, 512, harness)),
    shell: new THREE.MeshPhysicalMaterial({
      color: VP.look.helmet ?? 0xf4f2ec, roughness: .26, clearcoat: .78, clearcoatRoughness: .12,
    }),
    visor: finish(0x242b37, .09, .74),
    seal: finish(0x0d0e10, .56),
    alloy: finish(0xb8bbc0, .31, .85),
    black: finish(0x1a1f25, .35, .54),
    gold: finish(VP.look.accent, .31, .37),
    red: finish(0xe02a25, .34, .14),
    blue: finish(0x128acf, .34, .14),
  };
}

function buildHelmet(helmet, m) {
  const profile = [
    [-.139, .074, .004, .005], [-.134, .059, .085, .065], [-.123, .042, .115, .088],
    [-.101, .024, .139, .104], [-.080, .013, .149, .114], [-.058, .006, .149, .120],
    [-.025, .002, .144, .123], [.018, .001, .142, .125], [.052, -.002, .139, .121],
    [.077, -.009, .130, .112], [.099, -.013, .115, .099], [.119, -.016, .093, .080],
    [.134, -.018, .067, .059], [.143, -.018, .042, .037], [.147, -.018, .013, .012],
    [.148, -.018, 0, 0],
  ];
  mesh(helmet, shell(profile, 48), m.shell).castShadow = true;

  // Conform the visor, seal and vents to the same curved surface as the shell.
  function point(y, angle, offset) {
    const [x, depth, width] = sectionAt(profile, y);
    return [x + (depth + offset) * Math.cos(angle), y, (width + offset) * Math.sin(angle)];
  }
  function visor(material, offset, edge) {
    const lens = surface(7, 42, (i, u) => {
      const t = 2 * u - 1, angle = t * (1.363 + edge * 4);
      const top = .057 - .021 * t ** 6 + edge;
      const bottom = -.025 + .024 * t ** 4 - edge;
      const y = bottom + (top - bottom) * (i / 7);
      const crown = .009 * (1 - t ** 2) * Math.sin(Math.PI * i / 7);
      return point(y, angle, offset + crown);
    });
    mesh(helmet, lens, material);
  }
  visor(m.seal, .002, .006);
  visor(m.visor, .006, 0);
  for (const side of sides) {
    const z = side * .124;
    for (const [inset, radius, material] of [[.003, .017, m.seal], [.005, .013, m.alloy], [.006, .007, m.black]]) {
      rod(helmet, material, [.031, .017, z - side * .004], [.031, .017, z + side * inset], radius, 18);
    }
    for (const [a, b, y, dy] of [[.06, .25, -.046, .002], [.32, .64, -.042, .008],
      [.11, .35, -.084, .007], [.48, .98, -.067, .010], [.30, .57, .084, .004]]) {
      const vent = surface(1, 9, (i, t) => {
        const u = side > 0 ? t : 1 - t;
        const depth = .0024 * (1 - (2 * u - 1) ** 6);
        return point(y + dy * u + (2 * i - 1) * depth, side * (a + u * (b - a)), .0013);
      });
      mesh(helmet, vent, m.seal);
    }
  }
  for (const [y, depth, mat] of [[-.116, .004, m.seal], [-.108, .0015, m.alloy]]) {
    const seal = surface(1, 48, (i, u) => point(y + i * depth + .032 * (1 - Math.cos(TAU * u)), TAU * u, .0018), true);
    mesh(helmet, seal, mat);
  }
  batchParts(helmet);
}

function buildSeat(torso, m) {
  mesh(torso, shell([[.117, -.005, .15, .17], [.137, -.009, .25, .215], [.217, -.021, .27, .223],
    [.29, -.063, .175, .209], [.41, -.172, .10, .207], [.49, -.201, .071, .215],
    [.64, -.241, .055, .226], [.744, -.27, .036, .18], [.81, -.291, .024, .103],
    [.94, -.309, .025, .094], [.96, -.311, .015, .068], [.964, -.311, 0, 0]]), m.seal);
  const jacket = [[.164, .085, .098, .159], [.204, .052, .212, .183], [.286, .013, .178, .184],
    [.366, -.016, .143, .157], [.515, -.045, .132, .174], [.625, -.080, .129, .203],
    [.681, -.101, .123, .222], [.715, -.116, .105, .211], [.735, -.126, .085, .155],
    [.741, -.128, .069, .072]];
  mesh(torso, shell(jacket, 40), m.suit).castShadow = true;
  rod(torso, m.glove, [-.125, .68, 0], [-.155, .81, 0], .078, 24);
  cord(torso, m.glove, jacket.slice(3, -1).map(([y, x, depth]) => [x + depth, y, 0]), .004);

  function chest(y, z) {
    const [x, depth, width] = sectionAt(jacket, y);
    return [x + depth * Math.sqrt(1 - (z / width) ** 2) + .004, y, z];
  }

  for (const side of sides) {
    rod(torso, m.suit, [.074, .231, .102 * side], [.477, .348, .113 * side], .091, 14);
    const front = [[.344, .028], [.366, .035], [.441, .054], [.515, .073], [.572, .087],
      [.625, .097], [.681, .104], [.715, .109], [.733, .108]];
    const back = [[-.107, .744], [-.155, .743], [-.208, .724], [-.269, .675]];
    const ribbon = surface(front.length + back.length - 1, 5, (i, u) => {
      const offset = .048 * (u - .5);
      if (i < front.length) return chest(front[i][0], side * front[i][1] + offset);
      const [x, y] = back[i - front.length];
      return [x, y - side * .13 * offset, side * .108 + offset];
    });
    mesh(torso, ribbon, m.belts);
    for (const y of [.467, .482]) {
      const z = side * .061;
      rod(torso, m.alloy, chest(y, z - .026), chest(y, z + .026), .0035);
    }
    const shoulder = surface(12, 6, (i, u) => {
      const angle = side * (.67 + 1.54 * i / 12);
      const y = .703 + .027 * (side > 0 ? 1 - u : u);
      const [x, depth, width] = sectionAt(jacket, y);
      return [x + (depth + .007) * Math.cos(angle), y + .004, (width + .007) * Math.sin(angle)];
    });
    mesh(torso, shoulder, m.cream);
  }
  rod(torso, m.alloy, [.127, .347, 0], [.159, .355, 0], .033, 14);
  rod(torso, m.red, [.16, .355, 0], [.163, .356, 0], .024, 14);
  batchParts(torso);
}

function armGeometry(profile) {
  return surface(profile.length - 1, 16, (i, u) => {
    const [y, r] = profile[i], a = TAU * u;
    const radius = r * (1 + .032 * Math.cos(5 * a + 11 * y) + .046 * Math.sin(2 * a + 19 * y));
    return [radius * Math.cos(a), y + Math.sin(3 * a + 5 * y) * .016, radius * Math.sin(a)];
  }, true);
}

function buildArms(driver, m) {
  const upper = armGeometry([[-.14, .012], [-.12, .035], [-.045, .06], [.03, .066], [.17, .065],
    [.37, .059], [.41, .056], [.5, .059], [.74, .054], [.81, .048], [.87, .054], [.98, .051],
    [1.11, .032], [1.15, .002]]);
  const forearm = armGeometry([[-.13, .01], [-.1, .036], [.015, .051], [.075, .056], [.1, .051],
    [.17, .053], [.24, .051], [.31, .055], [.38, .050], [.43, .048], [.47, .05], [.56, .043],
    [.58, .046], [.62, .042], [.64, .047], [.70, .046], [.86, .038], [.88, .034], [.98, .034],
    [1.12, .031], [1.14, .006]]);
  return sides.map(sz => ({
    sz, up: mesh(driver, upper, m.suit), fo: mesh(driver, forearm, m.sleeve),
    shoulder: new THREE.Vector3(-.086, .673, sz * .17),
  }));
}

// The wheel faces the driver along -X. Distances on its drawing are in millimeters.
function facePlate(parent, material, outline, depth, x, bevel) {
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z / 1000, y / 1000)));
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 3,
  });
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const front = position.getZ(i) > depth;
    uv.setXY(i, .5 + position.getX(i) / .32, front ? .5 + position.getY(i) / .20 : .04);
  }
  geometry.rotateY(-Math.PI / 2);
  return mesh(parent, geometry, material, x, 0, 0);
}

function wheelSurface(c, w, h) {
  const random = randomSequence(251);
  // The weave repeats every four tows.
  const tile = document.createElement('canvas');
  tile.width = tile.height = 144;
  const ctx = tile.getContext('2d');
  const image = ctx.createImageData(tile.width, tile.height);
  for (let y = 0; y < tile.height; y++) for (let x = 0; x < tile.width; x++) {
    const i = (y * tile.width + x) * 4;
    const a = (x + y) / 9, b = (w + y - x) / 9;
    const over = (Math.floor(a) + Math.floor(b)) % 4 < 2;
    const weave = over ? a : b;
    const value = (over ? 32 : 16) + 17 * Math.sin(Math.PI * (weave % 1)) + 7 * random();
    image.data[i] = value;
    image.data[i + 1] = value + 1;
    image.data[i + 2] = value + 3;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  c.fillStyle = c.createPattern(tile, 'repeat');
  c.fillRect(0, 0, w, h);
  c.translate(w / 2, h / 2);
  c.scale(w / 320, h / 200);
  c.textAlign = 'center';
  c.shadowColor = '#000000fa';
  c.shadowBlur = 18;
  c.fillStyle = '#111215';
  c.fillRect(-70, -63, 140, 89);
  c.shadowBlur = 0;
  c.font = 'bold 5px Arial, sans-serif';
  for (const s of sides) {
    for (const [z, y, radius, label] of [[86, -45, 11, s < 0 ? 'RAD' : 'PIT'], [86, -11, 11, s < 0 ? 'MAP' : 'ACK'],
      [81, 23, 11, s < 0 ? 'TC' : 'LIM'], [48, 49, 16, s < 0 ? 'BIAS' : 'MODE']]) {
      const x = s * z;
      const shadow = c.createRadialGradient(x, y, radius * .78, x, y, radius * 1.55);
      shadow.addColorStop(0, '#000000eb');
      shadow.addColorStop(1, 'transparent');
      c.fillStyle = shadow;
      c.fillRect(x - 22, y - 24, 44, 48);
      c.strokeStyle = '#afb5bd';
      c.lineWidth = .7;
      c.beginPath();
      c.arc(x, y, radius, -.29 * Math.PI, 1.29 * Math.PI);
      c.stroke();
      c.fillStyle = '#f2f0e9';
      c.fillText(label, x, y - radius + 1);
      if (radius === 16) for (let i = 0; i < 11; i++) {
        const a = Math.PI * (-.25 + .15 * i);
        const dz = Math.cos(a), dy = Math.sin(a);
        c.beginPath();
        c.moveTo(x + 13.3 * dz, y + 13.3 * dy);
        c.lineTo(x + 16 * dz, y + 16 * dy);
        c.stroke();
      }
    }
  }
  c.fillStyle = '#f7b524';
  c.fillRect(-66, -73, 132, 1.7);
  c.fillRect(-4.5, -93, 9, 18);
  c.font = 'bold 4.7px Arial, sans-serif';
  c.fillStyle = '#e6e7e9';
  c.fillText('FORMULA ELECTRIC', 0, 44);
  c.font = 'bold 12px Georgia, serif';
  c.fillText('Berkeley', 0, 56);
}

function fitting(wheel, material, y, z, profile) {
  const geometry = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r / 1000, h / 1000)), 16);
  geometry.rotateZ(Math.PI / 2);
  return mesh(wheel, geometry, material, 0, y, z);
}

function button(wheel, m, y, z, cap) {
  fitting(wheel, m.seal, y, z, [[10, 11], [10, 16], [9.5, 17], [5.6, 17]]);
  fitting(wheel, m.alloy, y, z, [[9.5, 16], [9.2, 17.5], [8.5, 18.3], [7.4, 18.3], [7.1, 17]]);
  fitting(wheel, cap, y, z, [[6.7, 16], [6.7, 21.5], [6, 22.7], [4.8, 23.3], [0, 23.8]]);
}

function rotary(wheel, m, side) {
  const y = -.049, z = .048 * side;
  fitting(wheel, m.seal, y, z, [[13, 10], [13, 15], [11, 17], [6, 17]]);
  fitting(wheel, m.gold, y, z, [[12, 16], [12, 24], [11, 25], [6, 25]]);
  fitting(wheel, m.black, y, z, [[9.7, 23], [9.7, 27], [8.6, 28], [0, 28]]);
  const marker = mesh(wheel, new THREE.BoxGeometry(.002, .01, .0024), m.cream, -.029, y + .004, z + side * .002);
  marker.rotation.x = .43 * side;
  for (let i = 0; i < 12; i++) {
    const a = TAU * i / 12;
    const notch = mesh(wheel, new THREE.BoxGeometry(.008, .0018, .0012), m.black, -.021, y + .0115 * Math.cos(a), z + .0115 * Math.sin(a));
    notch.rotation.x = a;
  }
}

function buildWheel(wheel, m, VP) {
  const carbon = new THREE.MeshStandardMaterial({
    roughness: .38, metalness: .35, map: canvasTex(1024, 640, wheelSurface),
  });
  const sidePlate = [[0, 81], [68, 81], [103, 66], [134, 65], [139, 57], [130, 46], [105, 46],
    [99, -22], [122, -45], [135, -48], [134, -61], [72, -72], [38, -74], [0, -74]];
  const outline = [...sidePlate, ...sidePlate.slice(1, -1).reverse().map(([z, y]) => [-z, y])];
  facePlate(wheel, carbon, outline, .021, .011, .002);
  const screen = [[-66, 63], [66, 63], [70, 59], [70, -22], [66, -26], [-66, -26], [-70, -22], [-70, 59]];
  facePlate(wheel, m.seal, screen, .0065, -.0115, .0016);
  for (const side of sides) {
    const grip = [[.002, -.054, .108], [0, -.050, .131], [-.002, -.029, .135],
      [-.002, .009, .131], [-.002, .048, .134], [0, .058, .119], [0, .056, .099]];
    cord(wheel, m.glove, grip.map(([x, y, z]) => [x, y, side * z]), .016, 20);
    button(wheel, m, .045, side * .086, side < 0 ? m.blue : m.red);
    button(wheel, m, .011, side * .086, side < 0 ? m.gold : m.blue);
    button(wheel, m, -.023, side * .081, side < 0 ? m.red : m.cream);
    rotary(wheel, m, side);
    for (const [y, z] of [[.071, .066], [-.036, .067], [-.064, .025], [.066, .031]]) {
      rod(wheel, m.alloy, [-.011, y, side * z], [-.0144, y, side * z], .0034, 10);
      rod(wheel, m.seal, [-.0143, y, side * z], [-.0147, y, side * z], .0017, 6);
    }
  }
  const texture = canvasTex(512, 320, () => {});
  const display = mesh(wheel, new THREE.PlaneGeometry(.132, .0825),
    new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }), -.020, .0185, 0);
  display.rotation.y = -Math.PI / 2;
  return { texture, context: texture.image.getContext('2d'), last: -Infinity, rpmMax: VP.rpmMax };
}

function buildGlove(wheel, m, side) {
  const palm = [
    [-.079, -.023, .154, .030, .023], [-.064, -.017, .155, .035, .031],
    [-.052, -.009, .154, .040, .036], [-.037, -.005, .155, .046, .034],
    [-.024, -.003, .157, .048, .031], [-.012, -.002, .164, .048, .025],
    [.004, .000, .164, .046, .024], [.018, .002, .155, .043, .021],
    [.027, .001, .146, .032, .014], [.032, 0, .142, .004, .004],
  ];
  const hand = surface(palm.length - 1, 20, (i, u) => {
    const [x, y, z, ry, rz] = palm[i], a = TAU * u;
    return [x, y + ry * Math.sin(a), side * z + rz * Math.cos(a)];
  }, true);
  mesh(wheel, hand, m.glove);
  const seam = (mat, radius, points) => cord(wheel, mat, points.map(([x, y, z]) => [x, y, z * side]), radius);
  for (let finger = 0; finger < 4; finger++) {
    const y = .033 - finger * .021;
    const r = .0114 - finger * .0005;
    seam(m.glove, r, [[.004, y, .169], [.021, y, .153], [.027, y, .129],
      [.015, y + .001, .112], [-.001, y + .001, .111]]);
    seam(m.seams, .0012, [[-.018, y + r, .183], [.013, y + r, .169], [.033, y + r, .139]]);
  }
  seam(m.glove, .017, [[-.064, -.007, .147], [-.048, .011, .127], [-.035, .023, .106], [-.018, .039, .106]]);
  seam(m.cream, .0035, [[-.061, .021, .134], [-.044, .028, .115], [-.030, .037, .099], [-.021, .046, .099]]);
  seam(m.seams, .0022, [[-.069, .010, .156], [-.048, .029, .15], [-.022, .045, .165], [.004, .046, .169]]);
  seam(m.cream, .0041, [[-.068, .005, .176], [-.042, .029, .177], [-.017, .041, .179], [.007, .044, .172]]);
  seam(m.gold, .0021, [[-.071, -.005, .182], [-.044, .018, .185], [-.025, .031, .184]]);
  return group(wheel, -.067, -.018, side * .153);
}

export function buildCockpit(body, VP, ghostMaterial) {
  const driver = group(body);
  const helm = group(driver, -.15, .87);
  const suit = group(driver);
  const swheel = group(body, .325, .610);
  swheel.rotation.z = -.47;
  const sw = group(swheel);
  const parts = { driver, helm, swheel, sw, hands: [], arms: [], torso: [suit], dash: null, rack: VP.rack };
  if (ghostMaterial) {
    mesh(helm, new THREE.SphereGeometry(.135, 14, 10), ghostMaterial);
    mesh(suit, shell([[.22, .06, .153, .17], [.65, -.09, .132, .219],
      [.73, -.11, .083, .168], [.76, -.12, .06, .068]], 16), ghostMaterial);
    return parts;
  }

  const m = finishes(VP);
  buildHelmet(helm, m);
  buildSeat(suit, m);
  rod(swheel, m.black, [.01, 0, 0], [.24, 0, 0], .016);
  rod(swheel, m.alloy, [.011, 0, 0], [.045, 0, 0], .034, 18);
  rod(swheel, m.gold, [.045, 0, 0], [.063, 0, 0], .027, 18);
  parts.dash = buildWheel(sw, m, VP);
  parts.hands = sides.map(side => buildGlove(sw, m, side));
  parts.arms = buildArms(driver, m);
  batchParts(sw);
  updateDash(parts, 0, 0);
  poseDriver(parts, 0, true, false);
  return parts;
}

const wrist = new THREE.Vector3(), elbow = new THREE.Vector3(), reach = new THREE.Vector3();
const axis = new THREE.Vector3();

function fitSleeve(part, start, end) {
  part.position.copy(start);
  axis.subVectors(end, start);
  part.scale.y = axis.length();
  part.quaternion.setFromUnitVectors(up, axis.normalize());
}

export function poseDriver(car, delta, force, firstPerson) {
  if (car.ghost && !force) return;
  car.sw.rotation.x = -delta * car.rack;
  car.helm.rotation.y = THREE.MathUtils.clamp(delta * .73, -.23, .23);
  car.helm.rotation.x = -.23 * car.helm.rotation.y;
  car.swheel.updateMatrix();
  car.sw.updateMatrix();
  for (let i = 0; i < car.arms.length; i++) {
    const arm = car.arms[i];
    wrist.copy(car.hands[i].position).applyMatrix4(car.sw.matrix).applyMatrix4(car.swheel.matrix);
    reach.subVectors(wrist, arm.shoulder);
    const distance = reach.length();
    reach.normalize();
    // Intersect the two arm lengths. The elbow points down and away from the rib cage.
    const along = (distance * distance + .272 ** 2 - .236 ** 2) / (2 * distance);
    const bend = Math.sqrt(Math.max(0, .272 ** 2 - along ** 2));
    elbow.set(0, -1, arm.sz * .38);
    elbow.addScaledVector(reach, -reach.dot(elbow)).setLength(bend);
    elbow.add(arm.shoulder).addScaledVector(reach, along);
    arm.up.visible = !firstPerson || car.helm.visible;
    fitSleeve(arm.up, arm.shoulder, elbow);
    fitSleeve(arm.fo, elbow, wrist);
  }
}

export function updateDash(car, kmh, rpm, telemetry) {
  const dash = car.dash;
  if (!dash) return;
  const now = performance.now(), reverse = !!telemetry?.reverse;
  if (now - dash.last < 60 && reverse === dash.reverse) return;
  const speed = Math.round(kmh), motor = Math.round(rpm);
  const throttle = Math.round(THREE.MathUtils.clamp(telemetry?.throttle || 0, 0, 1) * 100);
  const brake = Math.round(THREE.MathUtils.clamp(telemetry?.brake || 0, 0, 1) * 100);
  if (speed === dash.speed && motor === dash.motor && reverse === dash.reverse &&
    throttle === dash.throttle && brake === dash.brake) return;
  Object.assign(dash, { speed, motor, reverse, throttle, brake, last: now });

  const c = dash.context;
  c.fillStyle = '#04090f';
  c.fillRect(0, 0, 512, 320);
  const count = Math.round(18 * motor / dash.rpmMax);
  for (let i = 0; i < 18; i++) {
    c.fillStyle = i >= count ? '#27313b' : i < 10 ? '#65ff99' : i < 15 ? '#ffbe19' : '#ff3039';
    c.fillRect(14 + i * 27, 11, 22, 27);
  }
  c.fillStyle = '#232e3a';
  c.fillRect(12, 52, 128, 193);
  c.textAlign = 'center';
  c.fillStyle = reverse ? '#ff5149' : '#ffbd2c';
  c.font = 'bold 143px Arial, sans-serif';
  c.fillText(reverse ? 'R' : 'D', 76, 196);
  c.fillStyle = '#f8fbff';
  c.font = 'bold 188px Arial, sans-serif';
  c.fillText(String(speed), 325, 192, 351);
  c.fillStyle = '#a3b5c7';
  c.font = 'bold 34px Arial, sans-serif';
  c.fillText('KM/H', 327, 237);
  c.fillStyle = '#a7dbff';
  c.font = 'bold 40px Arial, sans-serif';
  c.fillText(motor + ' RPM', 123, 299);
  c.fillStyle = '#1f2c38';
  c.fillRect(253, 262, 244, 17);
  c.fillRect(253, 287, 244, 17);
  c.fillStyle = '#59ff9c';
  c.fillRect(253, 262, 2.44 * throttle, 17);
  c.fillStyle = '#ff5043';
  c.fillRect(253, 287, 2.44 * brake, 17);
  dash.texture.needsUpdate = true;
}

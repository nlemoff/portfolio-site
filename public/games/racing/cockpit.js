import * as THREE from 'three';
import { wetClearcoat } from './wet-coat.js';
import * as glove from './assets/glove.js';
import { meshBytes, updateIndexedNormals } from './geometry.js';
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
  part.receiveShadow = !material.isMeshBasicMaterial;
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
  return mesh(parent, new THREE.TubeGeometry(curve, segments, radius, 12), material);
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
  updateIndexedNormals(geometry);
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

// Keep the original sections. Sample the curve halfway between each pair.
function roundSections(sections) {
  const curve = new THREE.CubicInterpolant(sections.map((_, i) => i), sections.flat(), sections[0].length);
  return Array.from({ length: sections.length * 2 - 1 }, (_, i) => Array.from(curve.evaluate(i / 2)));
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
  const { data } = image;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (y * w + x) * 4;
    const value = 205 + 35 * random() + ((x + 3 * y) % 4 === 1 ? 15 : -18);
    data[k] = data[k + 1] = data[k + 2] = value;
    data[k + 3] = 255;
  }
  c.putImageData(image, 0, 0);
}

function upperSleeve(c, w, h, weave) {
  c.fillStyle = '#21242a';
  c.fillRect(0, 0, w, h);
  c.translate(w / 2, 0);
  // The panel seams turn toward the armpit below each shoulder tab.
  for (const side of sides) {
    c.beginPath();
    c.moveTo(128 * side, 0);
    c.bezierCurveTo(147 * side, 210, 92 * side, 313, 121 * side, h);
    c.lineWidth = 8;
    c.strokeStyle = '#0f1116';
    c.stroke();
    c.lineWidth = 1.7;
    c.setLineDash([5, 3]);
    c.strokeStyle = '#77777c';
    c.stroke();
    c.setLineDash([]);
  }
  c.beginPath();
  c.moveTo(-20, 359);
  c.quadraticCurveTo(0, 351, 20, 359);
  c.lineTo(43, 487);
  c.lineTo(-43, 487);
  c.closePath();
  c.fillStyle = '#f2f2ed';
  c.fill();
  c.lineWidth = 3;
  c.strokeStyle = '#181a21';
  c.stroke();
  c.save();
  c.translate(0, 412);
  // The surface coordinates run from right to left on the front of the suit.
  c.scale(-1, 1);
  c.rotate(-Math.PI / 2);
  c.fillStyle = '#10131b';
  c.font = 'italic 900 17px Arial, sans-serif';
  c.textAlign = 'center';
  c.fillText('BERKELEY', 0, 6, 87);
  c.restore();
  c.globalCompositeOperation = 'multiply';
  c.fillStyle = c.createPattern(weave, 'repeat');
  c.fillRect(-w / 2, 0, w, h);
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
  c.scale(-1, 1);
  c.rotate(-Math.PI / 2);
  c.textAlign = 'center';
  c.fillStyle = '#edba38';
  c.font = 'italic 900 23px Arial, sans-serif';
  c.fillText('BERKELEY', 0, 0);
  c.fillStyle = '#efeee9';
  c.font = 'bold 13px Arial, sans-serif';
  c.fillText('FORMULA ELECTRIC', 0, 17);
}

function visorGlass(car) {
  // Preserve the motion mask behind the glass. The reflected light adds to the transmitted light.
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x10141a, roughness: .18, ior: 1.22, clearcoat: 1, clearcoatRoughness: .065,
    transparent: true, opacity: car === 'sn5' ? .72 : .27,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  glass.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float incidence = saturate(dot(geometryClearcoatNormal, geometryViewDir));
      diffuseColor.a = mix(diffuseColor.a, 1., pow(1. - incidence, 5.));
      #include <opaque_fragment>
    `);
  };
  return glass;
}

function finishes(VP, surfaces) {
  const finish = (color, roughness, metalness = 0, map = null) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, map });
  const fabric = canvasTex(256, 256, textile, true);
  return {
    suit: finish(VP.look.suit ?? 0x202329, .9, 0, fabric),
    upper: finish(0xffffff, .89, 0, canvasTex(512, 512, (c, w, h) => upperSleeve(c, w, h, fabric.image))),
    sleeve: new THREE.MeshStandardMaterial({
      color: surfaces.sleeve ? 0xffffff : 0x22252b, roughness: .88,
      map: surfaces.sleeve ?? fabric, bumpMap: surfaces.sleeveFolds ?? null, bumpScale: .00062,
    }),
    grip: finish(0x16171b, .84, 0, fabric),
    suede: new THREE.MeshStandardMaterial({
      color: 0x27282b, roughness: .86, map: fabric, bumpMap: fabric, bumpScale: .00038,
    }),
    cream: finish(0xf2f1e9, .78, 0, fabric),
    belts: finish(0xffffff, .7, 0, canvasTex(128, 512, harness)),
    shell: new THREE.MeshPhysicalMaterial({
      color: VP.look.helmet ?? 0xf4f2ec, roughness: .26, clearcoat: .78, clearcoatRoughness: .12,
    }),
    visor: visorGlass(VP.id),
    driver: finish(surfaces.driver ? 0xffffff : 0x090a0c, .83, 0, surfaces.driver),
    seal: finish(0x0d0e10, .56),
    alloy: finish(0xb8bbc0, .31, .85),
    black: finish(0x1a1f25, .35, .54),
    gold: finish(VP.look.accent, .31, .37),
    red: finish(0xe02a25, .34, .14),
    blue: finish(0x128acf, .34, .14),
  };
}

function helmetProfile() {
  return roundSections([
    [-.139, .074, .004, .005], [-.134, .059, .085, .065], [-.123, .042, .115, .088],
    [-.101, .024, .139, .104], [-.080, .013, .149, .114], [-.058, .006, .149, .120],
    [-.025, .002, .144, .123], [.018, .001, .142, .125], [.052, -.002, .139, .121],
    [.077, -.009, .130, .112], [.099, -.013, .115, .099], [.119, -.016, .093, .080],
    [.134, -.018, .067, .059], [.143, -.018, .042, .037], [.147, -.018, .013, .012],
    [.148, -.018, 0, 0],
  ]);
}

function openHelmet(profile, point) {
  const columns = 80, halfOpening = 15;
  const heights = profile.map(s => s[0]).filter(y => y < -.038 || y > .05);
  const bottom = heights.findIndex(y => y > 0);
  heights.splice(bottom, 0, -.032, -.011, .016, .043);
  const outer = surface(heights.length - 1, columns, (i, u) => {
    const angle = (u - .5) * TAU;
    const rise = .021 * Math.exp(-(((Math.abs(angle) - 1.21) / .32) ** 2));
    const y = heights[i] + rise * Math.max(0, 1 - Math.abs(i - bottom) / 3);
    return point(y, angle, 0);
  }, true);
  // Calculate the shell normals before we remove the panels inside the rubber seal.
  const indices = Array.from(outer.index.array);
  for (let i = bottom + 2; i >= bottom; i--) {
    indices.splice(6 * (i * columns + columns / 2 - halfOpening), 12 * halfOpening);
  }
  outer.setIndex(indices);
  return outer;
}

function eyePort(point) {
  // Trace a loop around the opening. Roll the lip of the seal back into the cheek pads.
  const sections = [
    [-.074, 1.52, -.047, .054], [-.041, 1.21, -.032, .038], [-.008, 1.064, -.027, .034],
    [.001, 1.062, -.027, .034], [.004, 1.087, -.029, .036], [.003, 1.34, -.041, .065],
    [.000, 1.35, -.042, .066],
  ];
  return surface(sections.length - 1, 144, (i, u) => {
    const [offset, width, bottom, top] = sections[i];
    const step = u * 144;
    const t = step <= 60 ? step / 30 - 1 : step <= 72 ? 1 : step <= 132 ? 1 - (step - 72) / 30 : -1;
    const v = step <= 60 ? 1 : step <= 72 ? (72 - step) / 12 : step <= 132 ? 0 : (step - 132) / 12;
    const angle = t * (width - .055 * (2 * v - 1) ** 6);
    const y = THREE.MathUtils.lerp(bottom + .022 * t ** 6, top - .004 * t ** 6, v);
    return point(y, angle, offset);
  }, true);
}

function driverHead() {
  // Map the pupils 63 mm apart. Model the bridge, orbital sockets and brows behind the visor.
  const rows = 32, columns = 64;
  const head = surface(rows, columns, (i, u) => {
    const y = (i / rows - .5) * .128;
    const angle = (u - .5) * 3.85;
    const z = .084 * Math.sin(angle);
    const eye = Math.abs(z) - .0315;
    const bridge = (.009 - .005 * Math.tanh(y / .014)) * Math.exp(-((z / .013) ** 2));
    const socket = Math.exp(-((eye / .021) ** 2));
    const brow = .004 * Math.exp(-(((y - .013) / .009) ** 2));
    const recess = .005 * Math.exp(-((y / .009) ** 2));
    const x = .008 + .093 * Math.cos(angle) + bridge + socket * (brow - recess);
    return [x, y + .005, z];
  });
  const { position, uv } = head.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, .509 - position.getZ(i) / .1296, .462 + (position.getY(i) - .005) / .0648);
  }
  return head;
}

// Use the race clock so a photo or a replay seek repeats the same part of each blink.
function blink(car, seconds) {
  const phase = seconds % 5.2 - 2.36 - 1.08 * Math.sin(2.4 * Math.floor(seconds / 5.2));
  if (phase <= 0 || phase >= .19) return 0;
  const effort = Math.max(Math.abs(car.delta) / .13, Math.abs(car.ay) / 8, -car.ax / 6, (car.brk ?? 0) / .4);
  const t = Math.max(0, Math.min(1, phase / .065, (.19 - phase) / .11, 2 - 2 * effort));
  return t * t * (3 - 2 * t);
}

function buildEyelids(helmet, skin) {
  if (!skin.map) return;
  // Fit each corner and the arch to the face mesh. Each section gives the distance from
  // the nose, both rim heights, and both depths in millimeters.
  const arch = roundSections([
    [14.43, .88, .88, 100.66, 100.66], [15.57, 2.27, .12, 99.46, 99.95],
    [19.11, 5.31, .12, 96.53, 97.32], [23.54, 7.84, -.26, 94.83, 94.77],
    [28.35, 8.85, -.89, 92.97, 92.58], [33.41, 8.85, -1.02, 90.65, 90.25],
    [38.47, 8.60, -.51, 88.14, 87.68], [42.78, 7.08, .75, 85.39, 85.11],
    [46.45, 4.68, 2.15, 82.76, 82.94], [49.36, 2.91, 2.91, 81.12, 81.12],
  ]);
  // The top lid rolls over the eye. A narrow wet edge catches light above the curve of the lashes.
  // Each row gives the open and closed fractions of the aperture, relief in millimeters, and skin tone.
  const rows = [
    [0, 0, -.24, .15], [.012, .08, .12, .20], [.024, .23, .15, .36],
    [.038, .46, .16, .53], [.053, .65, .17, .51], [.067, .79, .17, .41],
    [.076, .87, .18, .39], [.081, .896, .23, .74], [.095, .94, .25, .064],
    [.114, .965, .63, .028], [.120, .976, 1.16, .018],
    [1.01, .88, .13, .39], [1.02, .95, .20, .48], [1.04, 1.04, -.24, .52],
  ];
  const poses = [[], [], []], uv = [], colors = [], indices = [];
  for (const side of sides) for (let i = 0; i < arch.length; i++) {
    const [z, upper, lower, front, back] = arch[i];
    const height = upper - lower, taper = Math.min(1, height / 3);
    for (let j = 0; j < rows.length; j++) {
      const [open, closed, relief, tone] = rows[j];
      const index = colors.length / 3;
      for (let k = 0; k < poses.length; k++) {
        const t = open + (closed - open) * k / 2;
        const x = front + (back - front) * t + .28 * height * t * (1 - t) + taper * relief;
        poses[k].push(x * .001, (upper - height * t) * .001, side * z * .001);
      }
      // Use the skin below the eye. Avoid the iris and the lashes in the original texture.
      uv.push(.509 - side * THREE.MathUtils.lerp(31.5, z, .83) / 129.6, .29 - .071 * closed);
      colors.push(tone, tone, tone);
      // Leave the opening between the lash tips and the lower lid.
      if (!i || !j || j === 11) continue;
      const a = index - rows.length - 1, b = index - 1, c = a + 1;
      if (side > 0) indices.push(a, b, c, c, b, index);
      else indices.push(a, c, b, c, index, b);
    }
  }
  const [geometry, half, shut] = poses.map(points => {
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    shape.setIndex(indices);
    updateIndexedNormals(shape);
    return shape;
  });
  for (const key of ['position', 'normal']) {
    geometry.morphAttributes[key] = [half.attributes[key], shut.attributes[key]];
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const lids = mesh(helmet, geometry, new THREE.MeshStandardMaterial({
    map: skin.map, roughness: .91, vertexColors: true,
  }));
  lids.visible = false;
  return function updateBlink(car, seconds) {
    const amount = blink(car, seconds);
    lids.visible = amount > .01;
    lids.morphTargetInfluences[0] = 1 - Math.abs(1 - 2 * amount);
    lids.morphTargetInfluences[1] = Math.max(0, 2 * amount - 1);
  };
}

function buildHelmet(helmet, m) {
  const profile = helmetProfile();

  // Conform the visor, seal and vents to the same curved surface as the shell.
  function point(y, angle, offset) {
    const [x, depth, width] = sectionAt(profile, y);
    return [x + (depth + offset) * Math.cos(angle), y, (width + offset) * Math.sin(angle)];
  }
  mesh(helmet, openHelmet(profile, point), m.shell).castShadow = true;
  mesh(helmet, eyePort(point), m.seal);
  mesh(helmet, driverHead(), m.driver).castShadow = true;
  const lens = surface(16, 64, (i, u) => {
    const v = i / 16, t = 2 * u - 1;
    const angle = t * (1.326 - .11 * (2 * v - 1) ** 6);
    const y = THREE.MathUtils.lerp(-.035 + .026 * t ** 6, .047 - .004 * t ** 6, v);
    const crown = .005 * (1 - t ** 2) * Math.sin(Math.PI * v);
    return point(y, angle, .0065 + crown);
  });
  mesh(helmet, lens, m.visor);
  // The center intake follows the curve above the dark visor strip.
  mesh(helmet, surface(2, 12, (i, u) => {
    const height = .002 * (1 - (2 * u - 1) ** 2);
    return point(.09 + i * height, (u - .5) * .205, .001);
  }), m.seal);
  for (const side of sides) {
    const z = side * .124;
    for (const [inset, radius, material] of [[.006, .017, m.seal], [.008, .014, m.alloy], [.009, .008, m.black], [.010, .004, m.alloy]]) {
      rod(helmet, material, [.029, .036, z - side * .006], [.029, .036, z + side * inset], radius, 24);
    }
    rod(helmet, m.seal, [.046, .004, z - side * .008], [.046, .004, z + side * .005], .006, 16);
    for (const [a, b, y, dy] of [[.075, .27, -.054, .002], [.36, .56, -.050, .005],
      [.075, .34, -.084, .006], [1.68, 1.76, -.025, .016]]) {
      const vent = surface(1, 12, (i, t) => {
        const u = side > 0 ? t : 1 - t;
        const depth = .0021 * (1 - (2 * u - 1) ** 8);
        return point(y + dy * u + (2 * i - 1) * depth, side * (a + u * (b - a)), .0013);
      });
      mesh(helmet, vent, m.seal);
    }
    for (const [y, width, material] of [[-.092, .0024, m.alloy], [-.086, .0017, m.red], [-.079, .0011, m.seal]]) {
      const stripe = surface(1, 24, (i, t) => {
        const u = side > 0 ? t : 1 - t;
        const rise = .049 * u + .013 * u ** 3;
        return point(y + rise + (2 * i - 1) * width * Math.sin(Math.PI * u), side * (.55 + 1.64 * u), .001);
      });
      mesh(helmet, stripe, material);
    }
  }
  for (const [y, depth, mat] of [[-.116, .004, m.seal], [-.108, .0015, m.alloy]]) {
    const seal = surface(1, 64, (i, u) => point(y + i * depth + .032 * (1 - Math.cos(TAU * u)), TAU * u, .0018), true);
    mesh(helmet, seal, mat);
  }
  batchParts(helmet);
}

function buildSeat(torso, m) {
  mesh(torso, shell([[.117, -.005, .15, .17], [.137, -.009, .25, .215], [.217, -.021, .27, .223],
    [.29, -.063, .175, .209], [.41, -.172, .10, .207], [.49, -.201, .071, .215],
    [.64, -.241, .055, .226], [.744, -.27, .036, .18], [.78, -.308, .023, .123], [.81, -.318, .019, .103],
    [.89, -.318, .020, .094], [.94, -.317, .021, .094], [.96, -.314, .015, .068], [.964, -.311, 0, 0]]), m.seal);
  const jacket = roundSections([[.164, .085, .098, .159], [.204, .052, .212, .183], [.286, .013, .178, .184],
    [.366, -.030, .132, .145], [.435, -.044, .129, .139], [.515, -.052, .134, .158], [.625, -.080, .129, .203],
    [.681, -.101, .123, .222], [.715, -.116, .105, .211], [.735, -.126, .085, .155],
    [.741, -.128, .069, .072]]);
  mesh(torso, shell(jacket, 40), m.suit).castShadow = true;
  rod(torso, m.grip, [-.125, .68, 0], [-.155, .81, 0], .078, 24);
  cord(torso, m.grip, jacket.slice(6, -1).map(([y, x, depth]) => [x + depth, y, 0]), .004, 18);

  function chest(y, z) {
    const [x, depth, width] = sectionAt(jacket, y);
    return [x + depth * Math.sqrt(1 - (z / width) ** 2) + .004, y, z];
  }

  for (const side of sides) {
    const front = roundSections([[.344, .028], [.366, .035], [.441, .054], [.515, .073], [.572, .087],
      [.625, .097], [.681, .104], [.715, .109], [.733, .108]]);
    const back = roundSections([[-.107, .744], [-.155, .743], [-.208, .724], [-.269, .675]]);
    const ribbon = surface(front.length + back.length - 1, 5, (i, u) => {
      const offset = .052 * (u - .5);
      if (i < front.length) return chest(front[i][0], side * front[i][1] + offset);
      const [x, y] = back[i - front.length];
      return [x, y - side * .13 * offset, side * .108 + offset];
    });
    mesh(torso, ribbon, m.belts);
    const z = side * .062;
    for (const y of [.461, .472, .483]) {
      rod(torso, m.alloy, chest(y, z - .029), chest(y, z + .029), .003);
    }
    for (const edge of [z - .029, z + .029]) {
      rod(torso, m.alloy, chest(.461, edge), chest(.483, edge), .003);
    }
  }
  rod(torso, m.alloy, [.127, .347, 0], [.159, .355, 0], .033, 14);
  rod(torso, m.red, [.16, .355, 0], [.163, .356, 0], .024, 14);
  batchParts(torso);
}

function buildLegs(driver, m) {
  // Keep the knees visible below the wheel when the camera hides the upper body.
  const legs = group(driver);
  const cloth = m.sleeve.clone();
  cloth.color.multiplyScalar(.7);
  const profile = roundSections([
    [.043, .223, .091, .097], [.125, .247, .104, .102], [.214, .272, .101, .096],
    [.31, .301, .087, .086], [.355, .309, .09, .081], [.381, .323, .084, .083],
    [.391, .324, .079, .081], [.407, .329, .085, .083], [.435, .338, .084, .082],
    [.456, .342, .081, .081], [.475, .339, .077, .079], [.498, .331, .072, .078],
    [.518, .314, .073, .076], [.565, .274, .067, .072], [.63, .245, .068, .069],
    [.71, .219, .061, .059], [.819, .182, .049, .051], [.884, .173, .047, .046],
  ]);
  const columns = 44;
  for (const side of sides) {
    const shape = surface(profile.length - 1, columns, (i, u) => {
      const [x, y, height, width] = profile[i];
      const angle = TAU * (u - .5);
      const offset = .104 - .026 * THREE.MathUtils.smoothstep(x, .44, .88);
      return [x, y + height * Math.cos(angle), side * offset - width * Math.sin(angle)];
    }, true);
    const uv = shape.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const x = profile[Math.floor(i / (columns + 1))][0];
      uv.setY(i, .016 + .63 * x);
    }
    mesh(legs, shape, cloth).castShadow = true;
  }
  batchParts(legs);
}

const sleeveColumns = 40, upperLength = .310, forearmLength = .203;
const elbowSpan = upperLength * .25;
const sleeveJoin = elbowSpan / forearmLength;

function forearmGeometry() {
  const profile = roundSections([
    [-sleeveJoin, .053], [-.34, .053], [-.29, .052], [-.24, .049], [-.2, .051], [-.148, .050],
    [-.08, .049], [-.025, .051], [.027, .050], [.084, .051], [.14, .049], [.20, .048],
    [.256, .047], [.31, .049], [sleeveJoin, .046], [.43, .042], [.47, .046],
    [.536, .041], [.57, .043], [.602, .040], [.617, .039], [.628, .043], [.643, .044],
    [.669, .043], [.70, .043], [.78, .040], [.84, .038], [.863, .037], [.88, .034],
    [.903, .0345], [.93, .034], [.96, .031], [.988, .027], [1.032, .019], [1.08, 0],
  ]);
  const geometry = surface(profile.length - 1, sleeveColumns, (i, u) => {
    const [y, r] = profile[i], a = TAU * u;
    const loose = 1 - THREE.MathUtils.smoothstep(y, .52, .7);
    const gather = .046 * Math.sin(2 * a + 19 * y) + .021 * Math.sin(7 * a - y * 9);
    const ripple = .018 * Math.sin(4 * a + 42 * y + 2 * Math.cos(a * 3));
    const seam = THREE.MathUtils.smoothstep(y, -sleeveJoin, -.21);
    const radius = r * (1 + seam * (.025 * Math.cos(5 * a + 11 * y) + loose * (gather + ripple)));
    const fold = Math.sin(3 * a + 5 * y) * (.008 + .024 * loose) * THREE.MathUtils.smoothstep(y, sleeveJoin, .55);
    return [radius * Math.cos(a), y + fold, radius * Math.sin(a)];
  }, true);
  const { uv } = geometry.attributes;
  for (let i = 0; i < uv.count; i++) {
    const y = profile[Math.floor(i / (sleeveColumns + 1))][0];
    uv.setY(i, y < .6 ? .616 * (y + sleeveJoin) / (.6 + sleeveJoin) : (y + .17) / 1.25);
  }
  return geometry;
}

// Roll the sleeve along a circular arc that meets both straight sections at a tangent.
// Only the rows between the tangent points move. The wrist and the glove keep their fit.
function elbowFold(geometry) {
  const { position, normal } = geometry.attributes;
  const stride = sleeveColumns + 1;
  let count = 0;
  while (position.getY(count) < sleeveJoin - 1e-6) count += stride;
  const rest = position.array.slice(0, count * 3), normals = normal.array.slice(0, count * 3);
  for (const buffer of [position, normal]) buffer.setUsage(THREE.DynamicDrawUsage);
  const direction = new THREE.Vector3(), inverse = new THREE.Quaternion();
  return function bend(upper, lower) {
    inverse.copy(lower.quaternion).invert();
    direction.copy(up).applyQuaternion(upper.quaternion).applyQuaternion(inverse);
    const angle = Math.acos(THREE.MathUtils.clamp(direction.y, -1, 1 - 1e-8));
    direction.y = 0;
    direction.normalize().negate();
    const radius = elbowSpan / Math.tan(angle * .5);
    const { x, z } = direction;
    for (let row = 0; row < count; row += stride) {
      const theta = angle * .5 * (1 - rest[3 * row + 1] / sleeveJoin);
      const sin = Math.sin(theta), cos = Math.cos(theta);
      for (let i = row, j = 3 * row; i < row + stride; i++, j += 3) {
        const reach = radius - x * rest[j] - z * rest[j + 2];
        const shift = reach * (1 - cos);
        position.setXYZ(i, rest[j] + x * shift, (elbowSpan - reach * sin) / forearmLength, rest[j + 2] + z * shift);
        // Inner folds compress as the elbow closes. Scale the axial component by the inverse stretch.
        const along = normals[j + 1] * 2 * sleeveJoin / (reach * angle);
        const inward = x * normals[j] + z * normals[j + 2];
        const tilt = (cos - 1) * inward - sin * along;
        normal.setXYZ(i, normals[j] + x * tilt, forearmLength * (cos * along + sin * inward), normals[j + 2] + z * tilt);
      }
    }
    for (const buffer of [position, normal]) {
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, count * 3);
      buffer.needsUpdate = true;
    }
  };
}

function upperArmGeometry() {
  // The cap and the sleeve share a continuous surface. The elbow gathers the loose fabric.
  const profile = [
    [-.26, 0], [-.252, .024], [-.232, .041], [-.195, .055], [-.149, .064],
    [-.087, .069], [-.037, .071], [.016, .070], [.075, .068], [.126, .065],
    [.170, .063], [.214, .064], [.244, .062], [.283, .057], [.312, .061],
    [.345, .062], [.392, .060], [.431, .055], [.461, .058], [.492, .060],
    [.536, .057], [.568, .051], [.606, .055], [.641, .057], [.677, .055],
    [.711, .053], [.75, .053],
  ];
  const geometry = surface(profile.length - 1, sleeveColumns, (i, u) => {
    const [y, r] = profile[i], a = TAU * u;
    const fold = THREE.MathUtils.smoothstep(y, .04, .34) * (1 - THREE.MathUtils.smoothstep(y, .60, .75));
    const slope = .052 * Math.cos(a + 4 * y) + .038 * Math.sin(2 * a - 6 * y) + .012 * Math.cos(5 * a);
    const panel = .029 * Math.sin(3 * a + 8 * y) - .022 * Math.sin(4 * a - 4 * y);
    const radius = r * (1 + fold * (panel + .052 * Math.sin(5 * a + 17 * y)));
    return [radius * Math.cos(a), y + slope * fold, radius * Math.sin(a)];
  }, true);
  // Uneven ring spacing must not stretch the tabs or the seams.
  const { uv, position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) uv.setY(i, (position.getY(i) + .26) / 1.41);
  return geometry;
}

function buildArms(driver, m) {
  const upper = upperArmGeometry();
  return sides.map(sz => {
    const forearm = forearmGeometry();
    return {
      sz, up: mesh(driver, upper, m.upper), fo: mesh(driver, forearm, m.sleeve),
      shoulder: new THREE.Vector3(-.090, .687, sz * .165), bend: elbowFold(forearm),
    };
  });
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

function fittingGeometry(profile, segments = 36) {
  const geometry = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r / 1000, h / 1000)), segments);
  return geometry.rotateZ(Math.PI / 2);
}

function fitting(wheel, material, y, z, profile, segments) {
  return mesh(wheel, fittingGeometry(profile, segments), material, 0, y, z);
}

function wheelButtons(wheel, m) {
  const seal = fittingGeometry([[10.4, 11], [10.4, 14], [10, 14.7], [9.5, 16.3], [6.35, 16.3]]);
  const bezel = fittingGeometry([[9.65, 14.5], [9.8, 15.4], [9.8, 16.45], [9.45, 17.1],
    [8.9, 17.5], [8.6, 17.45], [8.3, 17.1], [8.3, 16.25]]);
  const ring = fittingGeometry([[8.3, 16], [8.25, 17.1], [8, 17.8], [7.1, 17.8], [6.88, 17.3], [6.88, 16]]);
  const top = fittingGeometry([[6.45, 15], [6.45, 20.1], [6.3, 21.2], [5.75, 21.85],
    [5.2, 22.05], [4.8, 22.08], [3.2, 21.85], [0, 21.6]]);
  return function button(y, z, cap) {
    mesh(wheel, seal, m.seal, 0, y, z);
    mesh(wheel, bezel, m.alloy, 0, y, z);
    mesh(wheel, ring, m.black, 0, y, z);
    mesh(wheel, top, cap, 0, y, z);
  };
}

function rotary(wheel, m, side) {
  const y = -.049, z = .048 * side;
  fitting(wheel, m.seal, y, z, [[13, 10], [13, 14.8], [12.4, 15.2], [10.75, 16.1], [6, 16.1]]);
  fitting(wheel, m.gold, y, z, [[12.1, 15.9], [12.45, 16.5], [12.45, 18.1], [11.7, 18.75], [6, 18.75]]);
  // Twenty flutes give a gloved finger purchase on the rim.
  const rim = fitting(wheel, m.black, y, z, [[10.2, 16], [11.9, 20.5], [11.9, 26],
    [11.65, 26.75], [10.8, 27.4], [9, 27.7], [0, 27.7]], 120);
  const { position } = rim.geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const dy = position.getY(i), dz = position.getZ(i);
    if (Math.hypot(dy, dz) < .0105) continue;
    const notch = 1 - .083 * (.5 + .5 * Math.cos(20 * Math.atan2(dy, dz)));
    position.setXYZ(i, position.getX(i), dy * notch, dz * notch);
  }
  updateIndexedNormals(rim.geometry);
  fitting(wheel, m.gold, y, z, [[8.65, 27.4], [8.65, 27.96], [8.25, 28.2], [7.95, 28.2], [7.8, 27.6]]);
  const marker = mesh(wheel, new THREE.BoxGeometry(.0013, .0087, .0023), m.cream, -.0286, y + .0046, z + side * .0021);
  marker.rotation.x = .43 * side;
}

function gripGeometry(curve) {
  const rings = 80, sides = 36;
  const tube = new THREE.TubeGeometry(curve, rings, .016, sides);
  const { normal, position } = tube.attributes;
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) {
    // Keep the full diameter inside the palm. Taper the return into the carbon plate.
    const center = curve.getPointAt(i / rings);
    const contact = THREE.MathUtils.smoothstep(Math.abs(center.z), .108, .134);
    const bend = THREE.MathUtils.smoothstep(Math.abs(center.y), .037, .055);
    const radius = .008 + .00765 * contact * (1 - .37 * bend);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      p.copy(center).addScaledVector(n.fromBufferAttribute(normal, k), radius);
      position.setXYZ(k, p.x, p.y, p.z);
    }
  }
  updateIndexedNormals(tube);
  return tube;
}

function buildWheel(wheel, m, VP, { wheelFace, wheelGrain }, helmet) {
  const carbon = new THREE.MeshPhysicalMaterial({
    color: wheelFace ? 0xffffff : 0x25272c, map: wheelFace ?? null, metalness: .16,
    clearcoat: .32, clearcoatRoughness: .28, roughness: .61, roughnessMap: wheelGrain ?? null,
    bumpMap: wheelGrain ?? null, bumpScale: .00017,
  });
  // Recess the plate under the padded return at the top of each grip.
  const sidePlate = [[0, 81], [68, 81], [103, 65], [116, 62], [127, 59], [131, 54], [128, 48], [105, 46],
    [99, -22], [122, -45], [135, -48], [134, -61], [72, -72], [38, -74], [0, -74]];
  const outline = [...sidePlate, ...sidePlate.slice(1, -1).reverse().map(([z, y]) => [-z, y])];
  facePlate(wheel, carbon, outline, .021, .011, .002);
  const screen = [[-66, 63], [66, 63], [70, 59], [70, -22], [66, -26], [-66, -26], [-70, -22], [-70, 59]];
  facePlate(wheel, m.seal, screen, .0065, -.0115, .0016);
  const button = wheelButtons(wheel, m);
  const washer = fittingGeometry([[4, 12.8], [4, 13.4], [3.7, 13.75], [2.3, 13.75]], 24);
  const screw = fittingGeometry([[3.5, 13.5], [3.5, 14.2], [3.05, 14.8], [1.55, 14.8], [1.2, 14.1]], 24);
  for (const side of sides) {
    const grip = [[.001, -.054, .107], [.001, -.053, .123], [0, -.048, .131], [-.002, -.029, .135],
      [-.002, .009, .131], [-.0015, .039, .133], [0, .048, .1325], [.002, .055, .124], [.001, .056, .099]];
    const curve = new THREE.CatmullRomCurve3(grip.map(([x, y, z]) => new THREE.Vector3(x, y, side * z)));
    mesh(wheel, gripGeometry(curve), m.suede);
    button(.045, side * .086, side < 0 ? m.blue : m.red);
    button(.011, side * .086, side < 0 ? m.gold : m.blue);
    button(-.023, side * .081, side < 0 ? m.red : m.cream);
    rotary(wheel, m, side);
    for (const [y, z] of [[.071, .066], [-.036, .067], [-.064, .025], [.071, .031]]) {
      mesh(wheel, washer, m.black, 0, y, side * z);
      mesh(wheel, screw, m.alloy, 0, y, side * z);
      rod(wheel, m.seal, [-.0135, y, side * z], [-.0147, y, side * z], .00172, 6);
    }
  }
  const texture = canvasTex(512, 320, () => {});
  // The screen emits light under a thin anti-reflective cover.
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x080d14, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 1.12,
    roughness: .32, specularIntensity: .09, clearcoat: .72, clearcoatRoughness: .115,
  });
  // The reflection maps omit the car. The helmet blocks part of the sky in the glass.
  glass.onBeforeCompile = shader => {
    shader.uniforms.helmetWorld = { value: helmet.matrixWorld };
    const direction = 'varying vec3 toHelmet;\n';
    shader.vertexShader = direction + 'uniform mat4 helmetWorld;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', `
        #include <project_vertex>
        toHelmet = (viewMatrix * helmetWorld[3]).xyz - mvPosition.xyz;
      `);
    // Limit glare after the local reflections. Keep the full display output.
    shader.fragmentShader = direction + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        vec3 displayLight = totalEmissiveRadiance;
        totalEmissiveRadiance = vec3(0.);
      `)
      .replace('#include <tonemapping_fragment>', `
        vec3 ray = reflect(-geometryViewDir, geometryClearcoatNormal);
        float gap = length(cross(ray, toHelmet));
        vec3 reflected = gl_FragColor.rgb * mix(.27, 1., smoothstep(.086, .153, gap));
        gl_FragColor.rgb = displayLight + reflected * (.029 / length(vec2(.029, max3(reflected))));
        #include <tonemapping_fragment>
      `);
  };
  const display = mesh(wheel, new THREE.PlaneGeometry(.132, .0825), glass, -.020, .0185, 0);
  display.rotation.y = -Math.PI / 2;
  const context = texture.image.getContext('2d');
  const shiftLights = canvasTex(512, 48 * 19, c => {
    // Cache one row per motor speed range. The halos do not change between updates.
    for (let count = 0; count <= 18; count++) {
      c.shadowBlur = 0;
      c.fillStyle = '#03060a';
      c.fillRect(0, count * 48, 512, 48);
      for (let i = 0; i < 18; i++) {
        const lit = i < count;
        const tint = i < 10 ? '#52ff93' : i < 15 ? '#ffbd11' : '#ff333e';
        c.fillStyle = lit ? tint : '#202a36';
        c.shadowColor = tint;
        c.shadowBlur = lit ? 9 : 0;
        c.beginPath();
        c.roundRect(15 + i * 27, 14 + count * 48, 22, 21, 3);
        c.fill();
        c.shadowBlur = 0;
        c.fillStyle = lit ? '#ffffff78' : '#ffffff0d';
        c.fillRect(18 + i * 27, 16 + count * 48, 16, 3);
      }
    }
  }).image;
  return { texture, context, shiftLights, last: -Infinity, rpmMax: VP.rpmMax };
}

const heel = new THREE.Vector3(-.36, -.94, .02).normalize();

// Bend only the fabric behind the heel. Three relative targets let each wrist follow its forearm.
function fitCuff(geometry) {
  const { position, normal } = geometry.attributes;
  const mask = new THREE.Vector3(-.56, -.83, .02).normalize();
  const p = new THREE.Vector3(), n = new THREE.Vector3(), dn = new THREE.Vector3();
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = [];
  geometry.morphAttributes.normal = [];
  for (let axis = 0; axis < 3; axis++) {
    const offset = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
    const tilt = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i);
      const depth = p.dot(mask);
      if (depth <= 0 || p.x >= .035) continue;
      // Ramp the strain over 7 mm. Its integral gives the displacement.
      const strain = Math.min(depth / .007, 1);
      offset.array[3 * i + axis] = strain * (depth - .0035 * strain);
      n.fromBufferAttribute(normal, i);
      dn.copy(n).multiplyScalar(mask.getComponent(axis)).addScaledVector(mask, -n.getComponent(axis));
      dn.multiplyScalar(strain);
      tilt.setXYZ(i, dn.x, dn.y, dn.z);
    }
    geometry.morphAttributes.position.push(offset);
    geometry.morphAttributes.normal.push(tilt);
  }
}

// The two hands share the fitted mesh. Its local origin is the wrist joint.
function buildGloves(wheel, { glove: map, gloveRelief: relief }) {
  const unpack = data => meshBytes(data).buffer;
  const geometry = new THREE.BufferGeometry();
  const position = Float32Array.from(new Int16Array(unpack(glove.position)), value => value / 100000);
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(unpack(glove.normal)), 3, true));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(unpack(glove.uv)), 2, true));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(unpack(glove.index)), 1));
  const pivot = new THREE.Vector3(-.062, -.022, .158);
  geometry.translate(-pivot.x, -pivot.y, -pivot.z);
  fitCuff(geometry);
  const material = new THREE.MeshStandardMaterial({
    color: map ? 0xffffff : 0x202530, map: map ?? null, roughness: .98,
    roughnessMap: relief ?? null, bumpMap: relief ?? null, bumpScale: .00052,
  });
  return sides.map(side => {
    const hand = mesh(wheel, geometry, material, pivot.x, pivot.y, pivot.z * side);
    hand.scale.z = side;
    return hand;
  });
}

export function buildCockpit(body, VP, ghostMaterial, surfaces = {}) {
  const driver = group(body);
  const helm = group(driver, -.15, .87);
  const suit = group(driver);
  const swheel = group(body, .325, .610);
  swheel.rotation.z = -.47;
  const sw = group(swheel);
  const parts = { driver, helm, swheel, sw, hands: [], arms: [], torso: [suit], dash: null, rack: VP.rack };
  if (ghostMaterial) {
    mesh(helm, shell(helmetProfile(), 48), ghostMaterial);
    mesh(suit, shell([[.22, .06, .153, .17], [.65, -.09, .132, .219],
      [.73, -.11, .083, .168], [.76, -.12, .06, .068]], 40), ghostMaterial);
    return parts;
  }

  const m = finishes(VP, surfaces);
  if (surfaces.rain) {
    wetClearcoat(m.shell);
    wetClearcoat(m.visor);
  }
  buildHelmet(helm, m);
  parts.updateBlink = buildEyelids(helm, m.driver);
  buildSeat(suit, m);
  buildLegs(driver, m);
  rod(swheel, m.black, [.01, 0, 0], [.24, 0, 0], .016);
  rod(swheel, m.alloy, [.011, 0, 0], [.045, 0, 0], .034, 18);
  rod(swheel, m.gold, [.045, 0, 0], [.063, 0, 0], .027, 18);
  parts.dash = buildWheel(sw, m, VP, surfaces, helm);
  parts.arms = buildArms(driver, m);
  batchParts(sw);
  parts.hands = buildGloves(sw, surfaces);
  updateDash(parts, 0, 0);
  poseDriver(parts, 0);
  return parts;
}

const wrist = new THREE.Vector3(), elbow = new THREE.Vector3(), reach = new THREE.Vector3();
const toWheel = new THREE.Quaternion();
const cuff = new THREE.Vector3();

const upperAxis = new THREE.Vector3(), lowerAxis = new THREE.Vector3();
function fitSleeve(arm) {
  arm.up.position.copy(arm.shoulder);
  arm.fo.position.copy(elbow);
  upperAxis.subVectors(elbow, arm.shoulder);
  lowerAxis.subVectors(wrist, elbow);
  arm.up.scale.y = upperAxis.length();
  arm.fo.scale.y = lowerAxis.length();
  upperAxis.normalize();
  lowerAxis.normalize();
  // Keep the shoulder tab on the outside. Rotate the cuff by four columns to align its two seams.
  arm.up.rotation.set(Math.asin(upperAxis.z), .43 * arm.sz, Math.atan2(-upperAxis.x, upperAxis.y), 'ZXY');
  arm.fo.quaternion.setFromUnitVectors(upperAxis, lowerAxis).multiply(arm.up.quaternion);
  arm.fo.rotateY(-arm.sz * 4 * TAU / sleeveColumns);
  arm.bend(arm.up, arm.fo);
}

export function poseDriver(car, delta, head) {
  if (car.ghost) return;
  const angle = delta * car.rack;
  if (head) {
    // The headrest limits rearward travel under acceleration.
    const travel = head.pitch > 0 ? .0015 * Math.tanh(90 * head.pitch) : .14 * head.pitch;
    car.helm.rotation.set(head.roll, head.yaw, head.pitch, 'YXZ');
    car.helm.position.set(-.15 - travel, .87, head.sway + .12 * head.roll - .021 * head.yaw);
  }
  // A paused camera can move while the arms keep the same pose.
  if (car.sw.userData.steering === angle) return;
  car.sw.userData.steering = angle;
  car.sw.rotation.x = -angle;
  car.swheel.updateMatrix();
  car.sw.updateMatrix();
  toWheel.copy(car.swheel.quaternion).multiply(car.sw.quaternion).invert();
  const travel = 1 - Math.cos(angle), lift = Math.sin(angle);
  // Bring the elbow forward past the harness. Ease it back as the forearms cross.
  const elbowX = travel * (.27 + .08 * THREE.MathUtils.smoothstep(travel, .65, 1.05)
    - .27 * THREE.MathUtils.smoothstep(travel, 1.65, 1.89));
  for (let i = 0; i < car.arms.length; i++) {
    const arm = car.arms[i];
    wrist.copy(car.hands[i].position).applyMatrix4(car.sw.matrix).applyMatrix4(car.swheel.matrix);
    reach.subVectors(wrist, arm.shoulder);
    const distance = reach.length();
    reach.normalize();
    // Keep both arm lengths fixed. As the wrists cross, raise the outer elbow above the inner forearm.
    const along = (distance * distance + upperLength ** 2 - forearmLength ** 2) / (2 * distance);
    const bend = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
    elbow.set(elbowX, -1, arm.sz * .20 * travel - .13 * lift);
    elbow.addScaledVector(reach, -reach.dot(elbow)).setLength(bend);
    elbow.add(arm.shoulder).addScaledVector(reach, along);
    fitSleeve(arm);
    cuff.subVectors(elbow, wrist).normalize().applyQuaternion(toWheel);
    cuff.z *= arm.sz;
    const flexibility = .60 + .20 * heel.dot(cuff);
    cuff.sub(heel).multiplyScalar(flexibility).toArray(car.hands[i].morphTargetInfluences);
  }
}

export function updateDash(car, kmh, rpm, telemetry) {
  const dash = car.dash;
  if (!dash) return;
  const now = telemetry?.timeMs ?? performance.now(), reverse = !!telemetry?.reverse;
  if (now < dash.last) dash.last = -Infinity;
  const speed = Math.round(kmh), motor = Math.round(rpm);
  const throttle = Math.round(THREE.MathUtils.clamp(telemetry?.throttle || 0, 0, 1) * 100);
  const brake = Math.round(THREE.MathUtils.clamp(telemetry?.brake || 0, 0, 1) * 100);
  // Show a press or release immediately, even if the speed stays constant.
  const pedalChanged = !!throttle !== !!dash.throttle || !!brake !== !!dash.brake;
  if (!pedalChanged && now - dash.last < 60 && speed === dash.speed && reverse === dash.reverse) return;
  if (speed === dash.speed && motor === dash.motor && reverse === dash.reverse &&
    throttle === dash.throttle && brake === dash.brake) return;
  Object.assign(dash, { speed, motor, reverse, throttle, brake, last: now });

  const c = dash.context;
  c.fillStyle = '#03060a';
  c.fillRect(0, 0, 512, 320);
  const count = Math.min(18, Math.round(18 * motor / dash.rpmMax));
  c.drawImage(dash.shiftLights, 0, count * 48, 512, 48, 0, 0, 512, 48);
  c.fillStyle = '#1f2b39';
  c.fillRect(14, 52, 130, 186);
  c.fillStyle = '#141e2a';
  c.fillRect(17, 55, 124, 180);
  c.textAlign = 'center';
  c.fillStyle = reverse ? '#ff5149' : '#ffbd2c';
  c.font = '700 148px "Barlow Condensed", Arial, sans-serif';
  c.fillText(reverse ? 'R' : 'D', 79, 196, 112);
  c.fillStyle = '#f8fbff';
  c.font = '700 198px "Barlow Condensed", Arial, sans-serif';
  c.fillText(String(speed), 325, 188, 340);
  c.fillStyle = '#a3b5c7';
  c.font = '700 33px Barlow, Arial, sans-serif';
  c.fillText('KM/H', 325, 232);
  c.fillStyle = '#a7d4f2';
  c.font = '700 49px "Barlow Condensed", Arial, sans-serif';
  c.fillText(motor + ' RPM', 110, 298, 194);
  c.font = '700 22px Barlow, Arial, sans-serif';
  for (const [label, input, color, y] of [['T', throttle, '#54ffa1', 257], ['B', brake, '#ff5246', 286]]) {
    c.fillStyle = '#a3b5c7';
    c.fillText(label, 235, y + 17);
    c.fillStyle = '#192533';
    c.fillRect(254, y, 244, 18);
    c.fillStyle = color;
    c.fillRect(254, y, 2.44 * input, 18);
    c.fillStyle = '#080d12ac';
    for (let i = 1; i < 10; i++) c.fillRect(254 + Math.round(24.4 * i), y, 2, 18);
  }
  dash.texture.needsUpdate = true;
}

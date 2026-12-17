import * as THREE from 'three';
import { batchParts, canvasTex, fixedParts, randomSequence } from './graphics.js';

// Each pair sets a centerline sample and the side of the road. Positive offsets go left.
const locations = {
  ridge:     [[100, -1], [375, 1], [675, 1]],
  spa:       [[259, 1], [350, -1], [813, 1]],
  monza:     [[89, -1], [352, 1], [721, -1]],
  donington: [[112, 1], [412, -1], [829, 1]],
};

// Approximate post locations from the FIA circuit maps and the Donington marshal guide.
// The first value is the distance in survey meters from the finish line.
const mappedSites = {
  spa: [
    [486, 1], [860, 1], [1510, -1], [1970, -1],
    [2686, -1], [3130, 1], [3550, -1], [3970, -1], [4515, -1], [4760, -1],
    [5540, 1], [6276, -1],
  ],
  monza: [
    [813, -1], [1356, 1], [1602, 1],
    [2034, 1], [2424, -1], [2983, -1], [3377, -1],
    [4008, 1], [4584, -1], [4918, -1], [5406, 1],
  ],
  donington: [
    [480, 1], [820, 1],
    [1210, 1], [1560, -1], [1870, 1], [2290, 1], [2510, 1],
    [2992, 1], [3334, 1], [3860, -1],
  ],
};

function sites(trackId, land) {
  const track = land.track;
  const positions = track?.pit ? mappedSites[trackId] : locations[trackId];
  const approach = track?.pit ? Math.round(24 / track.ds) : 12;
  return (positions ?? []).map(([position, side]) => {
    const k = track?.pit ? Math.round(position * track.scale / track.ds) : position;
    const p = land.at(k, side * (land.wallAt(k, side) + 4));
    // Face a car about 24 meters before the post. Keep the front pillars clear of the driver's view.
    const eye = land.at(k - approach, 0);
    return { ...p, side, yaw: Math.atan2(eye.x - p.x, p.y - eye.y) };
  });
}

export function marshalClearings(trackId, land, clearings) {
  for (const { x, y } of sites(trackId, land)) {
    clearings.push((a, b, r) => (a - x) ** 2 + (b - y) ** 2 < (2.7 + r) ** 2);
  }
}

// The paint, steel, cloth and lettering share one atlas. Each tile has its own surface finish.
const flagColors = ['yellow', 'blue', 'red', 'green'];
const finishes = {
  zinc:     [0, 0, 1, '#a5b1b7', .41, .64],
  frame:    [1, 0, 1, '#525c66', .5, .56],
  alloy:    [2, 0, 1, '#d4d7d6', .31, .71],
  base:     [3, 0, 1, null, .48, .17],
  stripe:   [4, 0, 1, null, .38, .13],
  trim:     [5, 0, 1, null, .42, .16],
  enamel:   [6, 0, 1, '#dfded4', .46, .17],
  lens:     [7, 0, 1, '#fff8df', .28, .05],
  oak:      [0, 1, 1, '#af8752', .68, 0],
  rubber:   [1, 1, 1, '#15191c', .73, .01],
  concrete: [2, 1, 1, '#898882', .85, 0],
  plastic:  [3, 1, 1, '#30353b', .42, .05],
  yellow:   [4, 1, 1, '#ffce14', .79, 0],
  red:      [5, 1, 1, '#e8302c', .81, 0],
  blue:     [6, 1, 1, '#1f73de', .81, 0],
  green:    [7, 1, 1, '#2ba465', .81, 0],
  deck:     [0, 2, 4, '#646869', .69, .38],
  radio:    [4, 2, 2, '#15191d', .42, .1],
  caution:  [6, 2, 2, '#e4ad37', .53, .09],
  sign:     [0, 3, 2, '#f2f1e8', .41, .16],
};

function plate(c, sector, style) {
  c.fillStyle = '#f2f1e8';
  c.fillRect(0, 0, 256, 128);
  c.strokeStyle = '#272e34';
  c.lineWidth = 3;
  c.strokeRect(25, 20, 206, 88);
  c.fillStyle = style.base;
  c.fillRect(28, 23, 111, 82);
  c.fillStyle = style.stripe;
  c.fillRect(28, 91, 111, 8);
  c.fillStyle = '#f4f3ee';
  c.textAlign = 'center';
  c.font = '900 23px Arial, sans-serif';
  c.fillText('MARSHAL', 84, 57, 96);
  c.font = 'bold 18px Arial, sans-serif';
  c.fillText('SECTOR', 84, 79, 90);
  c.fillStyle = '#13181e';
  c.font = '900 96px Arial, sans-serif';
  c.fillText(String(sector), 184, 98, 71);
}

function treadPlate(c, random) {
  for (let y = 7; y < 128; y += 6) {
    for (let x = 7; x < 510; x += 14) {
      c.save();
      c.translate(x, y);
      c.rotate((x + y) % 4 === 0 ? .47 : -.47);
      c.fillStyle = '#292b2d';
      c.fillRect(-4, 0, 8, 1.4);
      c.fillStyle = '#bfc2ba';
      c.fillRect(-4, -1, 8, 1.2);
      c.restore();
    }
  }
  for (let i = 0; i < 280; i++) {
    c.fillStyle = random() < .35 ? '#e3dcc139' : '#1d1c1845';
    c.fillRect(12 + random() * 432, 12 + random() * 104, random() * 54, .6 + random());
  }
}

function faceplate(c) {
  c.fillStyle = '#788b76';
  c.fillRect(34, 30, 114, 39);
  c.fillStyle = '#12191c';
  c.font = 'bold 26px monospace';
  c.fillText('CH 04', 46, 58);
  for (let y = 29; y <= 91; y += 8) {
    c.fillStyle = '#090b0d';
    c.fillRect(165, y, 59, 5);
    c.fillStyle = '#40454a';
    c.fillRect(165, y + 5, 59, 2);
  }
  for (let i = 0; i < 5; i++) {
    c.fillStyle = i === 0 ? '#e08426' : '#5e666a';
    c.fillRect(34 + i * 24, 80, 18, 17);
  }
}

function shelterMaterial(style) {
  const surface = new Uint8Array(8 * 4 * 4), emission = new Uint8Array(surface.length);
  const map = canvasTex(1024, 512, c => {
    const random = randomSequence(7134);
    for (const [name, [x, y, width, color, rough, metal]] of Object.entries(finishes)) {
      c.save();
      c.translate(x * 128, y * 128);
      const columns = name === 'sign' ? 6 : width;
      for (let i = 0; i < columns; i++) {
        const pixel = 4 * (8 * (3 - y) + x + i);
        surface.set([0, rough * 255, metal * 255, 255], pixel);
        if (name === 'lens') emission.fill(255, pixel, pixel + 4);
      }
      c.fillStyle = color ?? style[name];
      c.fillRect(0, 0, columns * 128, 128);
      if (name === 'sign') {
        for (let sector = 1; sector <= 3; sector++) {
          plate(c, sector, style);
          c.translate(256, 0);
        }
      } else if (flagColors.includes(name)) {
        c.fillStyle = '#1d101326';
        c.fillRect(0, 108, 128, 6);
        c.fillRect(58, 0, 5, 128);
        c.fillStyle = '#fffcee57';
        for (let i = 14; i < 116; i += 5) {
          c.fillRect(i, 109, 3, 1);
          c.fillRect(59, i, 1, 3);
        }
      } else if (name === 'deck') {
        treadPlate(c, random);
      } else if (name === 'radio') {
        faceplate(c);
      } else if (name === 'caution') {
        c.fillStyle = '#242424';
        for (let i = 0; i < 230; i += 46) {
          c.beginPath();
          c.moveTo(i + 24, 0);
          c.lineTo(i + 46, 0);
          c.lineTo(i + 22, 128);
          c.lineTo(i, 128);
          c.fill();
        }
      } else {
        const shade = c.createLinearGradient(0, 0, 0, 128);
        shade.addColorStop(0, '#1215184b');
        shade.addColorStop(.55, '#eac88900');
        shade.addColorStop(1, '#27190e44');
        c.fillStyle = shade;
        c.fillRect(0, 0, 128, 128);
        for (let i = 0; i < 280; i++) {
          c.fillStyle = random() < .47 ? '#110e0c23' : '#ffffff12';
          c.fillRect(random() * 126, random() * 110, 1 + random(), random() * (metal > .1 ? 16 : 4));
        }
      }
      c.restore();
    }
  });
  const finish = new THREE.DataTexture(surface, 8, 4);
  const emissiveMap = new THREE.DataTexture(emission, 8, 4);
  finish.needsUpdate = emissiveMap.needsUpdate = true;
  return new THREE.MeshStandardMaterial({
    map, roughnessMap: finish, roughness: 1, metalnessMap: finish, metalness: 1,
    emissiveMap, emissive: 0xffe8c4, emissiveIntensity: 1.3,
  });
}

const sides = [-1, 1];
const halfWidth = 1.26, halfDepth = .85;
const pitch = -Math.atan(.1);

function mapFinish(name, geometry, front) {
  const { uv, normal, position } = geometry.attributes;
  const cloth = flagColors.includes(name);
  for (let i = 0; i < uv.count; i++) {
    const [x, y, width] = finishes[front && normal.getZ(i) === 1 ? front : name];
    // Use the same grain scale on the roof and on a thin rail. Leave a border around the artwork.
    const label = width > 1 || cloth;
    const a = Math.abs(normal.getX(i)) > .5 ? position.getZ(i) : position.getX(i);
    const b = Math.abs(normal.getY(i)) > .5 ? position.getZ(i) : position.getY(i);
    const u = label ? .1 + uv.getX(i) * (width - .2) : .5 + .17 * a;
    const v = label ? .1 + .8 * uv.getY(i) : .5 + .17 * b;
    uv.setXY(i, (x + u) / 8, (3 - y + v) / 4);
  }
}

function shelterParts(material) {
  const { parts, part, box, rod } = fixedParts(material, mapFinish);
  function tube(name, radius, points, count) {
    const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    part(name, new THREE.TubeGeometry(path, count, radius, radius < .01 ? 6 : 10), [0, 0, 0]);
  }
  function cut() {
    return parts.children.reduce((count, p) => count + p.geometry.index.count, 0);
  }
  return { parts, part, box, rod, tube, cut };
}

function platform({ box, rod }) {
  box('frame', [2.74, 1.94, .14], [0, -.07, 0], 'deck').rotation.x = -Math.PI / 2;
  for (const end of sides) {
    const x = halfWidth * end;
    for (const face of sides) {
      const z = face * halfDepth;
      // Sink the concrete piers into the slope. The front lip is higher than the ground behind it.
      box('concrete', [.25, 2.37, .25], [x, -1.875, z]);
      box('frame', [.134, .584, .134], [x, -.411, z]);
      rod('zinc', .047, [x, 0, z], [x, 2.42 + .1 * z, z], 18);
    }
    box('base', [.036, .61, 1.68], [x, .386, 0]);
    rod('alloy', .032, [x, 1.036, -halfDepth], [x, 1.036, halfDepth]);
    for (const y of [.54, 1.036]) rod('zinc', .025, [x, y, -halfDepth], [.36 * end, y, -halfDepth]);
  }
  box('base', [2.52, .61, .036], [0, .386, halfDepth]);
  rod('alloy', .032, [-halfWidth, 1.036, halfDepth], [halfWidth, 1.036, halfDepth]);
  for (const side of [-1, 0, 1]) {
    const sign = side ? [1.30 * side, .528, 0] : [0, .528, .89];
    box('frame', [1.25, .73, .044], sign, 'sign').rotation.y = side * Math.PI / 2;
  }
}

function canopy({ box, rod }) {
  box('frame', [3.18, .072, 2.36], [0, 2.47, 0]).rotation.x = pitch;
  for (const side of sides) {
    const z = side * 1.155;
    box('base', [3.22, .16, .059], [0, 2.441 + .1 * z, z]);
    box('stripe', [3.23, .051, .066], [0, 2.386 + .1 * z, z]);
    box('base', [.052, .16, 2.286], [side * 1.573, 2.441, 0]).rotation.x = pitch;
    box('stripe', [.059, .051, 2.29], [side * 1.573, 2.386, 0]).rotation.x = pitch;
    box('frame', [3.08, .106, .078], [0, 2.383 + .085 * side, side * halfDepth]);
  }
  box('enamel', [1.01, .056, .116], [0, 2.383, .85]);
  rod('lens', .029, [-.47, 2.352, .85], [.47, 2.352, .85]);
  rod('frame', .015, [-1.26, 2.39, -.85], [-1.26, 3.26, -.85], 10);
}

// Wrap the signal flags around their staffs. The folds open toward the loose hem.
function foldedFlag(length, phase) {
  const cloth = new THREE.CylinderGeometry(1, 1, 1, 20, 6, true);
  const { position, uv } = cloth.attributes;
  for (let i = 0; i < position.count; i++) {
    const a = (uv.getX(i) * 2 - 1) * Math.PI, drop = 1 - uv.getY(i);
    const fold = Math.sin(4 * a + phase + 2.3 * drop + .4 * Math.sin(a + 5 * drop));
    const loose = .5 + .5 * Math.cos(a - .8 * Math.sin(phase) + .33 * drop);
    const radius = .019 + (.032 + .013 * fold + .044 * loose ** 7) * Math.sqrt(drop);
    const hem = (.084 - .15 * loose ** 3) * drop ** 4;
    position.setXYZ(i, Math.sin(a) * radius, -length * drop + hem, Math.cos(a) * radius);
  }
  cloth.computeVertexNormals();
  return cloth;
}

function flags({ box, part, rod }) {
  box('frame', [.65, .08, .15], [.863, .269, .677]);
  box('zinc', [.65, .064, .14], [.863, .844, .677]);
  for (const [i, name] of flagColors.entries()) {
    const x = .595 + i * .176, top = [1.83, 1.72, 1.795, 1.685][i];
    const lean = .036 * (i - 1.5);
    const shaft = y => [x + lean * (y - .844), y, .677];
    rod('oak', .017, shaft(.294), shaft(top + .03), 10);
    part(name, foldedFlag(top - .988, i * 1.84), shaft(top)).rotation.z = -Math.atan(lean);
  }
}

function bracing({ box, rod, tube }) {
  for (const end of sides) {
    const x = halfWidth * end;
    for (const face of sides) {
      const z = face * halfDepth;
      box('zinc', [.21, .041, .21], [x, -.689, z]);
      box('frame', [.17, .047, .17], [x, .023, z]);
      rod('frame', .028, [x, 1.91 + z * .1, z], [.799 * end, 2.37 + z * .1, z]);
      rod('frame', .028, [x, 1.91 + z * .1, z], [x, 2.37 + .04 * face, .397 * face]);
      rod('zinc', .024, [x, -.619, z], [.82 * end, -.101, z]);
      rod('zinc', .024, [x, -.619, z], [x, -.101, .41 * face]);
    }
    box('frame', [.084, .091, 2.246], [x, 2.399, 0]).rotation.x = pitch;
    rod('frame', .024, [x, 0, 0], [x, 1.036, 0]);
    for (const y of [.105, .666]) {
      box('zinc', [.05, .048, 1.701], [x, y, 0]);
    }
    box('stripe', [.043, .119, 1.7], [x, .066, 0]);
    box('trim', [.039, .091, 1.94], [1.369 * end, -.067, 0]);
    // The handles continue through the rear rail to the access ladder.
    const step = .36 * end;
    rod('zinc', .029, [step, -3.04, -1.16], [step, .86, -1.16]);
    rod('zinc', .029, [step, -.05, -.85], [step, .86, -.85]);
    tube('zinc', .029, [[step, .84, -1.16], [step, .98, -1.14], [step, 1.036, -1.05],
      [step, 1.036, -.896], [step, .983, -.85], [step, .84, -.85]], 15);
    box('frame', [.061, .079, .401], [step, -.082, -1.018]);
    rod('frame', .024, [.491 * end, 0, halfDepth], [.491 * end, 1.036, halfDepth]);
  }
  for (let i = 0; i < 11; i++) rod('zinc', .019, [-.36, -.085 - i * .28, -1.16], [.36, -.085 - i * .28, -1.16], 10);
  for (const y of [.105, .666]) box('zinc', [2.52, .048, .05], [0, y, halfDepth]);
  box('stripe', [2.52, .119, .043], [0, .066, halfDepth]);
  box('trim', [2.74, .091, .039], [0, -.067, .968]);
  box('alloy', [.638, .046, .235], [.863, .252, .738]);
  box('alloy', [.638, .031, .235], [.863, .829, .738]);
  rod('zinc', .049, [-1.54, 2.224, -1.21], [1.54, 2.224, -1.21], 16);
  tube('zinc', .042, [[1.26, 2.223, -1.21], [1.26, 2.1, -1.21], [1.26, 1.897, -.988],
    [1.26, 1.75, -.971], [1.26, -.3, -.971], [1.26, -.42, -1.154]], 22);
  for (const y of [.21, 1.65]) box('frame', [.09, .07, .19], [1.26, y, -.924]);
}

function radio({ box, rod }) {
  box('frame', [.59, .048, .374], [-1.026, 1.047, .686]);
  box('rubber', [.376, .182, .24], [-1.022, 1.162, .693]);
  box('plastic', [.402, .141, .254], [-1.022, 1.164, .693], 'radio').rotation.y = Math.PI;
  rod('rubber', .009, [-1.147, 1.241, .7], [-1.147, 1.71, .7]);
}

function microphone({ box, part, rod, tube }) {
  for (const x of [-.839, -1.205]) for (const y of [1.105, 1.221]) {
    rod('rubber', .027, [x, y, .566], [x, y, .82]);
  }
  for (const x of [-.862, -.915]) rod('plastic', .02, [x, 1.243, .658], [x, 1.294, .658]);
  rod('zinc', .025, [-1.147, 1.249, .7], [-1.147, 1.281, .7]);
  rod('rubber', .019, [-1.147, 1.28, .7], [-1.147, 1.346, .7]);
  box('frame', [.082, .085, .06], [-1.065, 1.175, .836]);
  const grip = [[.008, -.088], [.037, -.083], [.044, -.064], [.046, -.031], [.061, .017],
    [.061, .042], [.049, .064], [.032, .073], [.008, .075]].map(([r, y]) => new THREE.Vector2(r, y));
  part('plastic', new THREE.LatheGeometry(grip, 18).scale(1, 1, .61), [-1.065, 1.196, .876]);
  rod('rubber', .012, [-1.065, 1.087, .876], [-1.065, 1.273, .876]);
  box('red', [.018, .039, .026], [-1.122, 1.21, .876]);
  for (let i = 0; i < 5; i++) box('rubber', [.073, .008, .014], [-1.065, 1.242 - .012 * i, .907]);
  const cable = [[-1.065, 1.094, .876], [-1.047, 1.077, .938]];
  for (let i = 0; i <= 64; i++) {
    const a = i * Math.PI / 4;
    cable.push([-1.05 + .017 * Math.cos(a), 1.064 - i * .0032, .945 + .017 * Math.sin(a)]);
  }
  cable.push([-1.008, .791, .939], [-.896, .799, .922], [-.865, .926, .902], [-.852, 1.15, .811]);
  tube('rubber', .006, cable, 79);
}

function hardware({ box, rod, part }) {
  for (const end of sides) {
    const x = halfWidth * end;
    for (const face of sides) {
      const z = face * halfDepth;
      for (const u of [-.086, .086]) for (const v of [-.086, .086]) {
        rod('alloy', .013, [x + u, -.675, z + v], [x + u, -.648, z + v], 6);
      }
      for (const y of [.108, 1.035, 1.952 + z * .1]) {
        rod('frame', .057, [x, y - .042, z], [x, y + .042, z]);
      }
      for (const y of [.217, .839]) {
        rod('alloy', .016, [1.319 * end, y, .556 * face], [1.336 * end, y, .556 * face], 6);
      }
      for (const y of [.209, .573]) {
        rod('alloy', .012, [x + .008 * end, y, .745 * face], [x + .029 * end, y, .745 * face], 6);
      }
    }
    for (const y of [.217, .839]) rod('alloy', .016, [.556 * end, y, .908], [.556 * end, y, .927], 6);
    for (const u of [.714, .847, .98, 1.113]) {
      box('base', [.029, .491, .049], [u * end, .388, .854]);
    }
    for (let i = 0; i < 6; i++) {
      box('zinc', [.028, .026, 2.268], [(i + .5) * .258 * end, 2.51, 0]).rotation.x = pitch;
    }
    box('enamel', [.047, .073, .093], [.482 * end, 2.366, .85]);
  }
  for (const x of [-1.35, -.45, .45, 1.35]) {
    box('frame', [.044, .078, .112], [x, 2.242, -1.194]);
  }
  for (const i of flagColors.keys()) {
    const x = .595 + .176 * i;
    rod('rubber', .047, [x, .808, .677], [x, .887, .677]);
    rod('zinc', .039, [x, .27, .677], [x, .466, .677]);
  }
  rod('rubber', .033, [-1.26, 2.369, -.85], [-1.26, 2.56, -.85]);
  rod('alloy', .021, [-1.26, 3.238, -.85], [-1.26, 3.292, -.85]);
  part('caution', new THREE.PlaneGeometry(.684, .118), [0, -.076, -.972]).rotation.y = Math.PI;
}

// Put small hardware at the end of the index buffer. Mirrors can omit it without a second model.
function shelter(material) {
  const model = shelterParts(material);
  platform(model);
  canopy(model);
  flags(model);
  radio(model);
  const distant = model.cut();
  bracing(model);
  const middle = model.cut();
  microphone(model);
  hardware(model);
  batchParts(model.parts);
  const source = model.parts.children[0].geometry;
  source.computeBoundingSphere();
  const { position, normal, uv } = source.attributes;
  function levels(sector) {
    // Only the plate in the bottom row changes. All sectors share the other buffers.
    const coords = uv.clone();
    for (let i = 0; i < coords.count; i++) {
      if (coords.getY(i) < .25) coords.setX(i, coords.getX(i) + (sector - 1) / 4);
    }
    return [source.index.count, middle, distant].map((count, i) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', position);
      geometry.setAttribute('normal', normal);
      geometry.setAttribute('uv', coords);
      geometry.setIndex(source.index);
      geometry.setDrawRange(0, count);
      geometry.boundingSphere = source.boundingSphere;
      return [{ name: 'Marshal post ' + sector, geometry, material, castShadow: i < 2, receiveShadow: true }];
    });
  }
  return { levels, bounds: source.boundingSphere };
}

export function buildMarshalPosts({ trackId, track, land, scenery }, spectators, style) {
  const posts = sites(trackId, land);
  if (!posts.length) return;
  const model = shelter(shelterMaterial(style));
  const sectors = [[], [], []];
  for (const { x, y, h, yaw, side, k } of posts) {
    const sector = track.sectors.filter(s => k * track.ds >= s).length;
    const group = new THREE.Group();
    group.position.set(x, h + .91, -y);
    group.rotation.y = yaw;
    group.updateMatrixWorld();
    const matrix = group.matrixWorld;
    const bounds = model.bounds.clone().applyMatrix4(matrix);
    sectors[sector].push({ matrix, bounds, height: 3.5, color: new THREE.Color() });
    spectators.marshal(group, -.14, 0, .04, -.27 * side, side);
  }
  for (const [i, instances] of sectors.entries()) {
    if (instances.length) scenery.add(instances, model.levels(i + 1), [160, 60]);
  }
}

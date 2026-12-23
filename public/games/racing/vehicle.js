import * as THREE from 'three';
import { updateIndexedNormals } from './geometry.js';
import { wetClearcoat } from './wet-coat.js';
import { batchParts, disposeGroup } from './graphics.js';
import { solidSpokes, splitSpoke, sweepSpokes } from './spokes.js';
import { buildCockpit } from './cockpit.js';
import { applyCarOcclusion } from './occlusion.js';
import { enableInstanceFocus, finalDrive } from './transmission.js';
import { createRide, sampleWheel } from './ride.js';
import { surfaceHeight } from './road.js';
import { frontWheelAngle } from './driveline.js';
import {
  bodySkin, carbonSkin, floorShadow, shellWeave, sideWordmark, signalSkin, skinBounds, treadWear, tyreSkin, wingSkin, wingUv,
} from './livery.js';

export { LOOKS } from './livery.js';

const up = new THREE.Vector3(0, 1, 0);
const sides = [-1, 1];
const turn = 2 * Math.PI;
const point = xyz => new THREE.Vector3(...xyz);
const { clamp } = THREE.MathUtils;

function tireDeflection(load) {
  return clamp(load / 145000, .002, .012);
}

function shellFinish(VP, stripes) {
  const shell = new THREE.MeshPhysicalMaterial({
    map: bodySkin(VP, stripes), metalness: .29, roughness: VP.look.rough,
    clearcoat: .9, clearcoatRoughness: .10, envMapIntensity: 1.22, side: THREE.DoubleSide,
  });
  if (stripes) return shell;
  const { mask, bounds } = sideWordmark(VP);
  shell.wordmark = mask;
  shell.onBeforeCompile = shader => {
    shader.uniforms.wordmark = { value: mask };
    shader.uniforms.wordmarkBounds = { value: bounds };
    shader.uniforms.weaveScale = { value: [
      skinBounds.length / shellWeave.pitch, -2 * skinBounds.half / shellWeave.pitch, 1 / shellWeave.mask,
    ] };
    shader.fragmentShader = 'uniform sampler2D wordmark; uniform vec4 wordmarkBounds; uniform vec3 weaveScale;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', `
        #include <map_fragment>
        float across = .5 - vMapUv.y;
        vec2 panel = vec2((vMapUv.x - wordmarkBounds.x) * sign(across), abs(across) - wordmarkBounds.y);
        vec2 mark = panel * wordmarkBounds.zw;
        float ink = texture2D(wordmark, mark + .5).r * step(max(abs(mark.x), abs(mark.y)), .5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .991, .913), ink);
        // Carbon and paint share one opaque map. The wordmark covers the fibers.
        float laminate = saturate((1. - diffuseColor.a) * weaveScale.z) * (1. - ink);
        diffuseColor.a = 1.;
      `).replace('#include <clearcoat_normal_fragment_begin>', `
        #include <clearcoat_normal_fragment_begin>
        metalnessFactor = mix(metalnessFactor, .12, laminate);
        roughnessFactor = mix(roughnessFactor, max(.29, roughnessFactor), laminate);

        // Follow the four-tow repeat in the atlas. Fade the relief before a tow spans two pixels.
        vec2 cloth = (vMapUv - vec2(0., .5)) * weaveScale.xy;
        vec2 dx = dFdx(cloth), dy = dFdy(cloth);
        vec2 span = abs(dx) + abs(dy);
        float detail = laminate * (1. - smoothstep(.14, .45, max(span.x, span.y)));
        vec3 u = cross(-dFdy(vViewPosition), normal);
        vec3 v = cross(normal, -dFdx(vViewPosition));
        if (detail > 0.) {
          float warp = smoothstep(-.38, .38, sin(.5 * PI * (cloth.x - cloth.y - .5)));
          vec2 slope = sin(2. * PI * cloth) * vec2(warp, 1. - warp);
          // Limit the slope where the UVs narrow around the nose. The resin smooths the outer surface.
          vec3 a = u * dx.x + v * dy.x, b = u * dx.y + v * dy.y;
          float scale = inversesqrt(max(1.e-15, max(dot(a, a), dot(b, b))));
          vec3 relief = (a * slope.x + b * slope.y) * (detail * faceDirection * scale);
          normal = normalize(normal - .027 * relief);
          clearcoatNormal = normalize(clearcoatNormal - .0018 * relief);
        }
      `);
  };
  return shell;
}

function frontFinish(map) {
  const finish = new THREE.MeshPhysicalMaterial({
    map, metalness: .33, roughness: .29, envMapIntensity: .73,
    clearcoat: .44, clearcoatRoughness: .18, side: THREE.DoubleSide,
  });
  finish.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', `
      #include <lights_physical_fragment>
      // The center section has exposed carbon weave between the painted flaps.
      float paint = smoothstep(.028, .15, diffuseColor.r);
      material.clearcoat *= mix(.13, 1., paint);
      material.roughness = mix(.42, material.roughness, paint);
    `);
  };
  return finish;
}

function finishes(VP, ghost, stripes) {
  function finish(color, metalness, roughness, extra) {
    return ghost || new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  }
  const foil = ghost || new THREE.MeshPhysicalMaterial({
    map: wingSkin(VP), metalness: .18, roughness: .24,
    clearcoat: .88, clearcoatRoughness: .095, envMapIntensity: 1.18, side: THREE.DoubleSide,
  });
  return {
    ghost,
    shell: ghost || shellFinish(VP, stripes),
    foil,
    flap: VP.id === 'sn3' || ghost ? foil : frontFinish(foil.map),
    rubber: ghost || finish(0xffffff, .01, .71, { map: tyreSkin(VP), envMapIntensity: .76 }),
    rim: finish(0x373b42, .72, .21),
    steel: finish(0xb4bac3, .84, .23),
    fastener: finish(0xd4d4d0, .88, .18),
    carbon: ghost || finish(0xffffff, .22, .23, { map: carbonSkin() }),
    chassis: finish(0x292c31, .51, .22),
    spring: finish(0x51545a, .72, .2),
    black: finish(0x0b0c0e, .1, .74, { envMapIntensity: .55 }),
    bronze: finish(0xf5a630, .61, .27),
    cable: finish(0xd75112, .09, .48),
    red: finish(0x991418, .15, .3),
  };
}

function mesh(parent, geometry, material, xyz = [0, 0, 0]) {
  const part = new THREE.Mesh(geometry, material);
  part.position.set(...xyz);
  part.castShadow = part.receiveShadow = !material.transparent;
  parent.add(part);
  return part;
}

function box(parent, material, size, xyz) {
  return mesh(parent, new THREE.BoxGeometry(...size), material, xyz);
}

function rod(parent, material, start, end, radius, segments = 8) {
  const a = point(start), b = point(end), axis = b.clone().sub(a);
  const part = mesh(parent, new THREE.CylinderGeometry(radius, radius, axis.length(), segments), material);
  part.position.addVectors(a, b).multiplyScalar(.5);
  part.quaternion.setFromUnitVectors(up, axis.normalize());
  return part;
}

function hose(parent, material, path, radius, segments = 12, radial = 6) {
  const curve = new THREE.CatmullRomCurve3(path.map(point));
  return mesh(parent, new THREE.TubeGeometry(curve, segments, radius, radial), material);
}

function plate(parent, material, outline, z, depth, bevel = .001) {
  const shape = new THREE.Shape(outline.map(p => new THREE.Vector2(...p)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelSegments: 1,
    bevelEnabled: !!bevel, bevelThickness: bevel, bevelSize: bevel });
  return mesh(parent, geometry, material, [0, 0, z - depth / 2]);
}

function surface(position, uv, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  updateIndexedNormals(geometry);
  return geometry;
}

// The profile runs from the inner rim to the outer rim, along the wheel axis.
// One extra column closes the circumference without a texture seam.
function lathe(profile, segments, start = 0, arc = turn) {
  const xyz = [], uv = [], indices = [], n = profile.length;
  for (let i = 0; i <= segments; i++) {
    const angle = start + arc * i / segments;
    const s = Math.sin(angle), c = Math.cos(angle);
    for (let j = 0; j < n; j++) {
      const [r, z, v = j / (n - 1)] = profile[j];
      xyz.push(s * r, c * r, z);
      uv.push(i / segments, v);
      if (i < segments && j + 1 < n) {
        const k = i * n + j;
        indices.push(k, k + 1, k + n, k + 1, k + n + 1, k + n);
      }
    }
  }
  const geometry = surface(xyz, uv, indices), normal = geometry.attributes.normal;
  if (arc !== turn) return geometry;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let j = 0; j < n; j++) {
    const last = n * segments + j;
    a.fromBufferAttribute(normal, j).add(b.fromBufferAttribute(normal, last)).normalize();
    normal.setXYZ(j, a.x, a.y, a.z);
    normal.setXYZ(last, a.x, a.y, a.z);
  }
  return geometry;
}

// Each screw has a captive washer, a chamfered head, and a recessed socket.
const screwHead = lathe([[1.4,-.15], [1.4,.11], [1,.11], [.83,.54], [.42,.54], [.42,.1]], 8);
const outward = new THREE.Vector3(0,0,1);
function screw(parent, m, origin, axis, radius = .004) {
  const head = mesh(parent, screwHead, m.steel, origin);
  head.scale.setScalar(radius);
  head.quaternion.setFromUnitVectors(outward, axis);
  rod(parent, m.black, origin, point(origin).addScaledVector(axis, .13*radius).toArray(), .46*radius, 6);
}

// Each section gives the longitudinal position, half width, floor, and crown in meters.
// The cowl and the rear bulkhead stay in the same positions on all three cars.
function bodySections(VP, tip, subdivisions) {
  const sn3 = VP.id === 'sn3', sn5 = VP.id === 'sn5';
  const nose = sn3 ? [
    [.61, .267, .064, .614], [.85, .239, .073, .553], [1.09, .206, .088, .469],
    [1.28, .168, .114, .378], [tip - .051, .124, .171, .301], [tip - .015, .101, .198, .273],
    [tip, .071, .215, .249], [tip + .005, .001, .232, .233],
  ] : [
    [.61, .266, .064, .611], [.84, .236, .069, .545], [1.02, .207, .076, .468],
    [1.22, .174, .083, .365], [tip - .085, .15, sn5 ? .086 : .113, .301],
    [tip - .034, .135, sn5 ? .091 : .128, .273],
    [tip - .009, .115, sn5 ? .099 : .14, .245],
    // The two sides meet along a vertical line at the center of the rounded nose.
    [tip + .003, .082, sn5 ? .108 : .154, .226],
    [tip + .007, .04, sn5 ? .112 : .158, .221],
    [tip + .008, 0, sn5 ? .113 : .159, .22],
  ];
  const stations = [
    [-.315, .265, .066, .501], [-.22, .307, .061, .518], [0, .313, .059, .545],
    [.19, .308, .058, .585], [.32, .296, .059, .628], [.4, .287, .060, .644], ...nose,
  ];
  // Shared knots keep the upper and lower edges of the shell in register.
  const crown = new THREE.CatmullRomCurve3(stations.map(([x,w,,y]) => new THREE.Vector3(x,w,y)));
  const floor = new THREE.CatmullRomCurve3(stations.map(([x,w,y]) => new THREE.Vector3(x,w,y)));
  const sections = [];
  const samples = subdivisions * (stations.length - 1);
  for (let i = 0; i <= samples; i++) {
    const p = crown.getPoint(i / samples);
    sections.push([p.x, p.y, floor.getPoint(i / samples).z, p.z]);
  }
  return sections;
}

// The opening below the steering column tapers toward the pedals inside the nose.
function footwell(parent, frame, m, x) {
  const opening = new THREE.Path();
  opening.moveTo(-.176, .506);
  opening.lineTo(.176, .506);
  opening.absarc(.176, .466, .04, Math.PI / 2, 0, true);
  opening.lineTo(.216, .157);
  opening.absarc(.176, .157, .04, 0, -Math.PI / 2, true);
  opening.lineTo(-.176, .117);
  opening.absarc(-.176, .157, .04, -Math.PI / 2, -Math.PI, true);
  opening.lineTo(-.216, .466);
  opening.absarc(-.176, .466, .04, Math.PI, Math.PI / 2, true);
  frame.holes.push(opening);
  const ring = opening.getPoints(8);
  const xyz = [], uv = [], indices = [];
  for (let row = 0; row <= 8; row++) {
    const t = row / 8;
    let arc = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], k = row * ring.length + i;
      xyz.push(x + .575 * t, .117 + (p.y - .117) * (1 - .27 * t), p.x * (1 - .30 * t));
      if (i) arc += ring[i - 1].distanceTo(p);
      uv.push(.575 * t, arc);
      if (i && row) {
        const a = k - ring.length;
        indices.push(a - 1, k - 1, a, k - 1, k, a);
      }
    }
  }
  mesh(parent, surface(xyz, uv, indices), m.carbon);
  box(parent, m.black, [.005, .29, .307], [x + .575, .26, 0]);
  hose(parent, m.black, ring.map(p => [x - .002, p.y, p.x]), .004, 96, 12);
}

function monocoque(parent, VP, m, tip) {
  // Each point sets width, height, and distance from the center in the livery.
  const profile = [
    [0, 1, 0], [.34, .997, .088], [.54, .991, .137], [.646, .981, .164],
    [.716, .966, .183], [.764, .948, .197], [.878, .875, .243], [.915, .838, .262],
    [.949, .786, .292], [.968, .72, .329], [.993, .54, .429], [1, .321, .562],
    [.990, .201, .635], [.967, .104, .690], [.92, .041, .733], [.856, .008, .761],
    [.71, 0, .788], [0, 0, .817],
  ];
  if (VP.id === 'sn3') {
    profile.splice(1, 6, [.34,.999,.088], [.54,.996,.137], [.64,.993,.164],
      [.68,.987,.178], [.706,.974,.190], [.891,.863,.246]);
  }
  const subdivisions = 5;
  const sections = bodySections(VP, tip, subdivisions);
  const cowl = 5 * subdivisions, rim = 7;
  const coords = profile.slice(1).reverse().map(([w,y,d]) => [-w,y,-d]).concat(profile);
  const center = profile.length - 1, n = coords.length;
  const xyz = [], uv = [], indices = [], edge = [], rows = [];
  for (const [i, [x, w, low, high]] of sections.entries()) {
    rows.push({ x: Math.fround(x), start: indices.length });
    // Wrap the paint around the shoulder instead of compressing it into the last few millimeters.
    const along = VP.id !== 'sn3' && x > tip - .034 ? x + (.135 - w) * .8 : x;
    for (const [j, [z, y, dist]] of coords.entries()) {
      const h = low + (high - low) * y;
      xyz.push(x, h, w * z);
      uv.push((along - skinBounds.tail) / skinBounds.length, .5 - dist / (2 * skinBounds.half));
      if (i <= cowl && j === center + rim) edge.push([x, h, w * z]);
      if (i === sections.length - 1 || j === n - 1) continue;
      if (i < cowl && j >= center - rim && j < center + rim) continue;
      const k = i * n + j;
      indices.push(k, k + 1, k + n, k + n, k + 1, k + n + 1);
    }
  }
  const shell = surface(xyz, uv, indices);
  if (VP.id !== 'sn3') {
    // The center seam needs two UVs but only one reflection normal.
    const { normal } = shell.attributes;
    const end = normal.count - n;
    for (let i = 0; i <= center; i++) {
      const a = end + i, b = end + n - 1 - i;
      const x = normal.getX(a) + normal.getX(b), y = normal.getY(a) + normal.getY(b);
      const length = Math.hypot(x, y) || 1;
      normal.setXYZ(a, x / length, y / length, 0);
      normal.setXYZ(b, x / length, y / length, 0);
    }
  }
  const tub = { shell: mesh(parent, shell, m.shell), rows };
  for (const i of [0, cowl]) {
    const [x, w, low, high] = sections[i];
    const ring = i === 0 ? [...coords.slice(0, center - rim + 1), ...coords.slice(center + rim)] : coords;
    const frame = new THREE.Shape(ring.map(([z, y]) => new THREE.Vector2(-w * z, low + (high - low) * y)));
    if (i && !m.ghost) footwell(parent, frame, m, x);
    const face = new THREE.ShapeGeometry(frame, 8);
    face.rotateY(i ? -Math.PI / 2 : Math.PI / 2);
    mesh(parent, face, i ? m.carbon : m.black, [x, 0, 0]);
  }
  if (m.ghost) return tub;
  for (const s of sides) {
    hose(parent, m.carbon, edge.map(([x,y,z]) => [x, y, z * s]), .009, cowl, 10);
    rod(parent, m.chassis, [-.31, .421, .232*s], [.404, .531, .24*s], .014);
    rod(parent, m.chassis, [-.31, .12, .232*s], [.404, .531, .24*s], .012);
  }
  const lip = profile.slice(0, rim + 1).map(([z, y]) => [.401, .06 + .584 * y, .287 * z]);
  hose(parent, m.carbon, lip.slice(1).reverse().map(([x,y,z]) => [x,y,-z]).concat(lip), .007, 42, 10);
  return tub;
}

const rotorRadius = rim => Math.min(.104, rim - .035);

function buildWheel(VP, m, exposure) {
  const spin = new THREE.Group();
  const r = VP.rw, rim = VP.rim, h = VP.id === 'sn3' ? .091 : .097;
  const shoulder = [
    [r, 0, .50], [r - .0003, .59 * h, .668], [r - .0009, .783 * h, .719],
    [r - .0021, .865 * h, .746], [r - .0058, .944 * h, .771], [r - .012, .981 * h, .788],
    [r - .021, h, .81], [rim + .031, h * 1.013, .883], [rim + .016, .988 * h, .93],
    [rim + .009, .938 * h, .963], [rim - .003, .895 * h, 1],
  ];
  const bead = h * .895, outer = h * .94;
  const inside = shoulder.slice(1).reverse().map(([radius,z,v]) => [radius,-z,1-v]);
  const tire = lathe(inside.concat(shoulder), 72);
  if (!m.ghost) tire.setAttribute('exposure', exposure);
  mesh(spin, tire, m.rubber);
  const barrel = [
    [rim-.009, -outer], [rim+.004,-outer], [rim+.008,-bead], [rim+.008,outer-.002], [rim+.006,outer],
    [rim-.002,outer], [rim-.006,outer-.004], [rim-.008,outer-.015],
    [rim-.012,outer-.026], [rim-.012,-bead+.014], [rim-.009,-outer],
  ];
  mesh(spin, lathe(barrel, 64), m.rim);
  // The machined chamfer catches the sky inside the black rim.
  mesh(spin, lathe([[rim-.002,outer+.0003], [rim-.004,outer-.001], [rim-.005,outer-.0026]], 64), m.steel);
  const face = outer - .015, radius = rotorRadius(rim);
  if (m.ghost) {
    // Use the swept hub and rotor behind the rounded sidewall.
    rod(spin, m.ghost, [0,0,-.025], [0,0,face], radius, 48);
    rod(spin, m.ghost, [0,0,-.029], [0,0,face+.008], .038, 40);
    batchParts(spin);
    return spin;
  }
  // The split spokes flare to the barrel and leave clearance for the brake caliper.
  const spokes = VP.id === 'sn3' ? 7 : 8;
  const shape = splitSpoke(rim, spokes), solid = solidSpokes(m.rim, spokes);
  const spoke = plate(spin, solid, shape.outline, face - .011, .014, shape.bevel);
  const position = spoke.position.toArray();
  for (let i = 1; i < spokes; i++) {
    mesh(spin, spoke.geometry, solid, position).rotation.z = i * turn / spokes;
  }
  // Keep the stationary brake caliper and the metal rotor visible through the gaps.
  const swept = new THREE.MeshStandardMaterial({
    color: 0x383b42, roughness: .32, metalness: .65, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  sweepSpokes(swept, spokes);
  const rings = [
    [rim-.009, face-.004, .71], [rim-.016, face-.001, 1.46], [.10, face-.002, 1.06],
    [.084, face-.002, .92], [.075, face-.002, 1.1], [.072, face-.002, 1.23],
    [.066, face-.002, 1.06], [.059, face-.002, .86], [.052, face-.002, .94],
    [.046, face, 1.1], [.041, face+.009, .48], [.034, face+.010, 3.6], [.025, face+.009, .6],
  ];
  const disc = lathe(rings, 64);
  const windows = rings.map(([radius]) => shape.windowAt(radius));
  const opening = new THREE.BufferAttribute(new Float32Array(disc.attributes.position.count * 2), 2);
  for (let i = 0; i < opening.count; i++) opening.setXY(i, ...windows[i % rings.length]);
  disc.setAttribute('opening', opening);
  disc.setAttribute('exposure', exposure);
  mesh(spin, disc, swept);
  rod(spin, m.rim, [0,0,-.031], [0,0,face-.002], .046, 24);
  rod(spin, m.steel, [0,0,face-.004], [0,0,face+.005], .024, 22);
  rod(spin, m.rim, [0,0,face+.005], [0,0,face+.007], .019, 8);
  rod(spin, m.steel, [0,0,face+.007], [0,0,face+.009], .012, 16);
  for (let i = 0; i < 4; i++) {
    const x = .034 * Math.cos(i * turn / 4), y = .034 * Math.sin(i * turn / 4);
    rod(spin, m.steel, [x,y,face-.003], [x,y,face+.006], .007, 6);
    rod(spin, m.rim, [x,y,face+.006], [x,y,face+.008], .0035, 6);
  }
  mesh(spin, lathe([[.062,-.026], [radius-.001,-.026], [radius,-.025], [radius,-.02],
    [radius-.001,-.019], [.062,-.019], [.062,-.026]], 40), m.steel);
  for (let i = 0; i < 3; i++) box(spin, m.rim, [.018,.143,.01], [0,0,-.023]).rotation.z = i * turn / 6;
  batchParts(spin);
  spin.children.find(part => part.material === solid).geometry.setAttribute('exposure', exposure);
  return spin;
}

function instances(parent, geometry, material, count) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.receiveShadow = !material.transparent;
  parent.add(mesh);
  return mesh;
}

// Spread the loaded sidewall at the road. Keep the rim and the unloaded tread at their original size.
function tireMotion(material, surfaces) {
  material.treadWear = treadWear(material.map);
  material.onBeforeCompile = shader => {
    const varyings = 'varying vec2 tire; varying vec3 tireAxis; varying vec4 blurWeights;\n';
    shader.uniforms.treadWear = { value: material.treadWear };
    shader.uniforms.tireFilm = { get value() { return surfaces.water ? 1 : 0; } };
    shader.vertexShader = varyings + 'attribute vec2 exposure;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', `
        #include <begin_vertex>
        float height = (mat3(instanceMatrix) * position).y / length(position.xy);
        float wall = 1. - smoothstep(.39, .49, abs(uv.y - .5));
        transformed.z += sign(position.z) * exposure.y * .42 * wall * (1. - smoothstep(-1., -.78, height));
        tire = vec2(min(.26, exposure.x), smoothstep(-1., -.55, height));
        tireAxis = normalize(normalMatrix * instanceMatrix[2].xyz);
        vec3 blend = clamp(exposure.x * vec3(32., 16., 8.) - 1., 0., 1.);
        blurWeights = vec4(1. - blend.x, blend.x - blend.y, blend.y - blend.z, blend.z);
      `);
    shader.fragmentShader = varyings + 'uniform sampler2D treadWear; uniform float tireFilm;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>', `
        vec2 dx = dFdx(vMapUv), dy = dFdy(vMapUv);
        vec2 stepUV = vec2(.2 * tire.x, 0.);
        dx.x = dx.x < 0. ? min(dx.x, -stepUV.x) : max(dx.x, stepUV.x);
        vec4 rubber = textureGrad(map, vMapUv, dx, dy);
        float band = abs(vMapUv.y - .5);
        float tread = 1. - smoothstep(.205, .25, band);
        vec4 strips = texture2D(treadWear, vec2(vMapUv.x, 2. * vMapUv.y - .5));
        float filtered = dot(strips, blurWeights) * .125;
        float rolling = tread * smoothstep(.002, .03125, tire.x);
        float sheen = tireFilm * (1. - smoothstep(.23, .36, band));
        filtered = mix(filtered, .034, rolling * (.13 + .16 * sheen));
        rubber.rgb *= mix(1., filtered / max(.002, rubber.g), rolling) * (1. - .19 * sheen);
        // Filter along the arc of the lettering without blurring across the bead.
        float sidewall = smoothstep(.22, .31, band);
        if (sidewall > 0. && tire.x > .004) {
          vec4 blurred = textureGrad(map, vMapUv - 2. * stepUV, dx, dy)
                       + textureGrad(map, vMapUv - stepUV, dx, dy)
                       + textureGrad(map, vMapUv + stepUV, dx, dy)
                       + textureGrad(map, vMapUv + 2. * stepUV, dx, dy);
          rubber = mix(rubber, (rubber + blurred) * .2, sidewall);
        }
        diffuseColor *= rubber;
      `).replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor += tread * clamp(5. * (rubber.g - .034), -.09, .09) - .16 * sidewall;
        roughnessFactor -= sheen * (.081 + .045 * smoothstep(.08, .21, band));
      `).replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        // Project the slope of the wear marks onto the axle, independent of the camera angle.
        vec2 across = vec2(dx.y, dy.y);
        vec2 grain = vec2(dFdx(rubber.g), dFdy(rubber.g));
        float slope = dot(grain, across) / max(dot(across, across), 1.e-7);
        normal = normalize(normal - tireAxis * tread * clamp(.007 * slope, -.035, .035));
      `).replace('#include <opaque_fragment>', `
        outgoingLight *= mix(.37, 1., tire.y);
        #include <opaque_fragment>
      `);
  };
}

function wheelSet(g, VP, m) {
  const pivot = VP.id === 'sn3' ? .082 : .086;
  const upright = new THREE.Group(), wheels = [];
  if (!m.ghost) {
    const joint = .68 * VP.rim, radius = rotorRadius(VP.rim);
    box(upright, m.chassis, [.044, 2 * joint + .016, .025], [0,0,0]);
    rod(upright, m.chassis, [0,0,-.016], [0,0,pivot-.03], .037, 14);
    rod(upright, m.chassis, [0,0,0], [.054,0,-.018], .011);
    // The fixed caliper straddles the disc. Its bridge clears the outer edge of the rotor.
    const caliper = [[-.008,-.019],[-.002,-.03],[.009,-.032],[.017,-.023],
      [.017,.023],[.009,.032],[-.002,.03],[-.008,.019]].map(([x,y]) => [x-radius,y]);
    plate(upright, m.bronze, caliper, pivot-.035, .014);
    plate(upright, m.bronze, caliper, pivot-.011, .01);
    box(upright, m.chassis, [.008,.036,.035], [-radius-.0055,0,pivot-.023]);
    for (const y of [-.017, .017]) {
      rod(upright, m.chassis, [-.015,2*y,0], [.008-radius,y,pivot-.04], .008);
      rod(upright, m.chassis, [.008-radius,y,pivot-.007], [.008-radius,y,pivot-.003], .004, 6);
    }
    rod(upright, m.chassis, [-radius*.89,0,pivot-.04], [-.069,0,-.029], .005, 10);
    rod(upright, m.bronze, [-.069,0,-.022], [-.069,0,-.035], .008, 6);
    for (const y of [-joint, joint]) {
      rod(upright, m.bronze, [0,y-.011,0], [0,y+.011,0], .016);
      rod(upright, m.chassis, [0,y-.016,0], [0,y+.016,0], .008, 6);
    }
    batchParts(upright);
  }
  // The steering pivot is at the ball joints. Only the wheel, hub, and rotor spin about the axle.
  for (const x of [VP.a, -VP.b]) for (const side of sides) {
    const steer = new THREE.Group(), spin = new THREE.Group();
    steer.position.set(x, VP.rw, side * (VP.tw / 2 - pivot));
    spin.position.z = side * pivot;
    spin.scale.set(side, 1, side);
    steer.add(spin);
    g.add(steer);
    wheels.push({ steer, spin, side, mirror: new THREE.Vector3(1, side, side) });
  }
  // Each wheel supplies the turns per exposure and the compression in meters.
  const exposure = new THREE.InstancedBufferAttribute(new Float32Array(8), 2);
  function repeat(group) {
    return group.children.map(part => {
      part.updateMatrix();
      part.geometry.applyMatrix4(part.matrix);
      const set = instances(g, part.geometry, part.material, 4);
      set.castShadow = !m.ghost && (part.material === m.rubber || part.material === m.rim);
      return set;
    });
  }
  const fixed = repeat(upright), rotating = repeat(buildWheel(VP, m, exposure));
  const parts = fixed.concat(rotating), matrix = new THREE.Matrix4();
  function updateWheels(rates, exposureSeconds = 1 / 135) {
    for (let i = 0; i < 4; i++) {
      const { steer, spin, mirror } = wheels[i];
      steer.updateMatrix();
      spin.updateMatrix();
      matrix.copy(steer.matrix).scale(mirror);
      for (const part of fixed) part.setMatrixAt(i, matrix);
      matrix.multiplyMatrices(steer.matrix, spin.matrix);
      for (const part of rotating) part.setMatrixAt(i, matrix);
      exposure.setXY(i, rates ? Math.abs(rates[i]) * exposureSeconds / turn : 0, wheels[i].deflection ?? 0);
    }
    exposure.needsUpdate = true;
    for (const part of parts) part.instanceMatrix.needsUpdate = true;
  }
  updateWheels();
  return { wheels, updateWheels };
}

// A cosine distribution puts more samples at the nose of each inverted airfoil.
// The two surfaces meet at the leading and trailing edges. The upper flaps have an open center.
function foil(parent, m, panel, leading, trailing, halfSpan, gap = 0) {
  const front = panel.startsWith('front');
  const flap = front && !m.ghost;
  const dx = leading[0] - trailing[0], dy = trailing[1] - leading[1];
  const chord = Math.hypot(dx, dy), samples = 16;
  const spans = gap ? [[-halfSpan, -gap], [gap, halfSpan]] : [[-halfSpan, halfSpan]];
  for (const [start, end] of spans) {
    const stations = flap
      ? [start, start+.012, start+.035, start+.064, start+.099, (start+end)/2,
        end-.099, end-.064, end-.035, end-.012, end]
      : [start, start+.03, start+.08, (start+end)/2, end-.08, end-.03, end];
    const inner = Math.sign(end) * gap, cap = [];
    for (const side of sides) {
      const xyz = [], uv = [], indices = [];
      const rearFace = panel === 'rearUpper' && side < 0;
      const tex = rearFace ? 'rearFace' : panel;
      const underside = flap && side < 0;
      for (let i = 0; i <= samples; i++) {
        const t = .5 * (1 - Math.cos(i * Math.PI / samples));
        const thickness = (flap ? .68 : .59) * (.2969 * Math.sqrt(t) - .126*t - .3516*t*t + .2843*t**3 - .1036*t**4);
        const offset = -.065 * (4*t*(1-t)) + side * thickness;
        for (const [j, z] of stations.entries()) {
          const edge = Math.min(z - start, end - z);
          const lip = flap && halfSpan - Math.abs(z) < .10 ? .026 : .013;
          const upturn = front ? lip * Math.max(0, 1 - edge / .098) ** 2 : .004 * (z / halfSpan) ** 2;
          const u = .5 + (front ? -z : z) / (2 * halfSpan);
          const k = xyz.length / 3, next = k + stations.length;
          const x = leading[0] - dx*t + offset*dy, y = leading[1] + dy*t + offset*dx + upturn;
          xyz.push(x, y, z);
          if (underside) uv.push(z, chord*t);
          else uv.push(...wingUv(tex, u, 1 - t));
          if (flap && gap && z === inner) {
            if (underside) cap.push([x,y]);
            else if (i && i < samples) cap.unshift([x,y]);
          }
          if (i === samples || j === stations.length - 1) continue;
          if (side > 0) indices.push(k, next, k+1, next, next+1, k+1);
          else indices.push(k, k+1, next, next, k+1, next+1);
        }
      }
      mesh(parent, surface(xyz, uv, indices), underside ? m.carbon : front ? m.flap : m.foil);
    }
    if (cap.length) plate(parent, m.carbon, cap, inner, .003, .00045);
  }
}

function endplates(parent, m, panel, x, y, dx, dy, span, outline, bolts, inside) {
  const shape = outline.map(([u,v]) => [x - dx*u, y - dy*v]);
  function panelFace(name, material, offset) {
    const face = new THREE.ShapeGeometry(new THREE.Shape(shape.map(p => new THREE.Vector2(...p))));
    const { position, uv } = face.attributes;
    for (let i = 0; i < position.count; i++) {
      uv.setXY(i, ...wingUv(name, (x - position.getX(i)) / dx, (y - position.getY(i)) / dy));
    }
    mesh(parent, face, material, [0, 0, offset]);
  }
  for (const side of sides) {
    plate(parent, m.carbon, shape, side * span, .006);
    if (m.ghost) continue;
    panelFace(panel + (side < 0 ? 'Left' : 'Right'), m.foil, side * (span + .0044));
    if (inside) panelFace(inside, m.flap, side * (span - .0044));
    const axis = new THREE.Vector3(0,0,side);
    for (const [u,v] of bolts) {
      const a = x - dx*u, b = y - dy*v;
      screw(parent, m, [a,b,side*(span+.0045)], axis);
    }
  }
}

function frontWing(parent, VP, m, x) {
  const sn3 = VP.id === 'sn3', sn5 = VP.id === 'sn5';
  const span = .675, height = sn3 ? .187 : sn5 ? .226 : .253;
  foil(parent, m, 'frontMain', [x,.081], [x-.314,.092], span);
  foil(parent, m, 'frontMiddle', [x-.244,.101], [x-.414,sn3 ? .151 : .161], span, sn3 ? .287 : .273);
  if (!sn3) foil(parent, m, 'frontUpper', [x-.371,.163], [x-.498, height-.023], span, .294);
  const length = sn3 ? .462 : .531;
  const outline = sn3
    ? [[0,.26], [.025,.20], [.41,.09], [.62,.01], [.96,0], [1,.08], [1,1], [0,1]]
    : [[0,.54], [.016,.48], [.28,.33], [.74,.052], [.948,0], [1,0], [1,1], [0,1]];
  endplates(parent, m, 'front', x+.014, height, length, height-.04, span, outline,
    sn3 ? [[.073,.79],[.27,.81],[.626,.78],[.771,.745],[.837,.128],[.936,.19]]
      : [[.073,.71],[.27,.79],[.626,.51],[.76,.34],[.823,.225],[.927,.129]],
    VP.id === 'sn4' ? 'frontInside' : null);
  for (const s of sides) {
    box(parent, m.carbon, [length+.012, .006, .036], [x+.014-length/2,.043,(span+.009)*s]);
    const outer = [x-.108,.082,s*.205], inner = [x-.296,.091,s*.207], upper = [x-.468,.309,s*.177];
    const middle = [x-.312,.182,s*.197];
    for (const [a,b] of [[outer,inner], [outer,middle], [inner,middle], [middle,upper], [inner,upper]]) {
      rod(parent, m.bronze, a, b, sn3 ? .0048 : .006);
    }
    if (m.ghost) continue;
    if (!sn3) {
      const lip = outline.slice(1,6).map(([u,v]) => [x+.014-length*u, height-(height-.04)*v]);
      const band = lip.map(([a,b]) => [a,b+.002]).concat(lip.reverse().map(([a,b]) => [a,b-.002]));
      plate(parent, m.carbon, band, s * (span + .007), .032, .0007);
    }
    rod(parent, m.bronze, upper, [upper[0],upper[1],s*.143], .008);
    for (const [a,b,z] of [outer,inner,middle,upper]) {
      rod(parent, m.bronze, [a,b,z-.006], [a,b,z+.006], .011, 10);
      rod(parent, m.fastener, [a,b,z-.009], [a,b,z+.009], .005, 6);
    }
    if (sn5) {
      const tab = [[x-.247,.079], [x-.267,.078], [x-.421,.193], [x-.415,.196],
        [x-.397,.179], [x-.363,.154], [x-.265,.096]];
      plate(parent, m.chassis, tab, s * .294, .004, .0007);
      for (const [dx,y] of [[.258,.086], [.35,.146], [.408,.185]]) {
        rod(parent, m.steel, [x-dx,y,s*.29], [x-dx,y,s*.303], .005, 12);
      }
      const stay = [x-.421,height-.023,span*s];
      rod(parent, m.steel, upper, stay, .0016, 5);
      rod(parent, m.fastener, upper, point(upper).lerp(point(stay), .072).toArray(), .004, 6);
    }
    rod(parent, m.chassis, [x-.139,.076,.13*s], [x-.337,.166,.13*s], .008);
    for (let i = 0; i < 3; i++) {
      rod(parent, m.fastener, [x-.072,.068,s*(.25+.178*i)], [x-.072,.079,s*(.25+.178*i)], .005, 8);
    }
  }
}

function rollStay(axle, side) {
  return [[-.365,1.028,.123*side], [axle-.112,.416,.179*side]];
}

function rearSignal(parent, m) {
  if (m.ghost) {
    box(parent, m.ghost, [.068,.064,.118], [-.382,1.072,0]);
    return box(parent, m.ghost, [.007,.039,.095], [-.419,1.072,0]);
  }
  function panel(material, x, w, h, depth, corner) {
    const shape = [[-w+corner,-h],[w-corner,-h],[w,-h+corner],[w,h-corner],
      [w-corner,h],[-w+corner,h],[-w,h-corner],[-w,-h+corner]];
    const part = plate(parent, material, shape, 0, depth);
    const { position, uv } = part.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      uv.setXY(i, .5 + position.getX(i)/(2*w), .5 + position.getY(i)/(2*h));
    }
    part.geometry.translate(0,0,-depth/2).rotateY(-Math.PI/2);
    part.position.set(x,1.072,0);
    return part;
  }
  panel(m.black, -.382, .059, .032, .068, .008);
  panel(m.chassis, -.417, .05, .023, .004, .005);
  for (const side of sides) screw(parent, m, [-.417,1.072,.054*side], new THREE.Vector3(-1,0,0), .003);
  const map = signalSkin();
  const lens = new THREE.MeshStandardMaterial({ color: 0xb82b19, map, roughness: .21, metalness: .04,
    emissive: 0xff501c, emissiveMap: map, emissiveIntensity: 2 });
  return panel(lens, -.421, .047, .0195, .005, .003);
}

// Fit the clevis to the actual triangle. Its pin is perpendicular to the stay and the foil normal.
function wingStay(parent, m, foilFaces, anchor, x, z) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, -1, 0));
  const { point: seat, face } = ray.intersectObjects(foilFaces, false)[0];
  const normal = face.normal;
  const along = point(anchor).sub(seat).projectOnPlane(normal).normalize();
  const pin = new THREE.Vector3().crossVectors(along, normal);
  const frame = new THREE.Matrix4().makeBasis(along, normal, pin).setPosition(seat);
  const local = (u, v, w) => new THREE.Vector3(u, v, w).applyMatrix4(frame).toArray();

  // The foot overlaps the curved skin. Two cheeks hold the eye between the washers.
  rod(parent, m.chassis, local(0,-.001,0), local(0,.0025,0), .019, 18);
  const cheek = [[-.01,.002],[-.007,.018],[-.004,.021],[0,.022],[.004,.021],[.007,.018],[.01,.002]];
  for (const side of sides) {
    screw(parent, m, local(.0138*side,.0025,0), normal, .0027);
    plate(parent, m.steel, cheek, .0072*side, .003, .0004).applyMatrix4(frame);
  }
  const pivot = .0145;
  const pinPart = (material, half, radius, segments) =>
    rod(parent, material, local(0,pivot,-half), local(0,pivot,half), radius, segments);
  pinPart(m.chassis, .0053, .0075, 14);
  pinPart(m.chassis, .01, .0052, 12);
  pinPart(m.fastener, .012, .0039, 6);

  const eye = seat.clone().addScaledVector(normal, pivot);
  const direction = point(anchor).sub(eye).normalize();
  const at = distance => eye.clone().addScaledVector(direction, distance).toArray();
  rod(parent, m.chassis, at(.004), at(.02), .004, 10);
  rod(parent, m.steel, at(.019), at(.024), .0061, 6);
  rod(parent, m.bronze, at(.023), anchor, .005, 12);
}

// Hold the short brace clear of the roll tube. Both tubes run nearly parallel on SN4.
function wingClamp(parent, m, anchor, [top, bottom]) {
  const center = point(top).lerp(point(bottom), .1);
  const axis = point(bottom).sub(point(top)).normalize();
  const radial = point(anchor).sub(center).projectOnPlane(axis).normalize();
  const eye = center.clone().addScaledVector(radial, .023);
  const pin = new THREE.Vector3().crossVectors(axis, radial);
  const along = d => center.clone().addScaledVector(axis, d).toArray();
  const across = d => eye.clone().addScaledVector(pin, d).toArray();
  rod(parent, m.chassis, along(-.013), along(.013), .015, 16);
  for (const s of sides) rod(parent, m.steel, along(.009*s), along(.0115*s), .0155, 16);
  rod(parent, m.chassis, center.toArray(), eye.toArray(), .007, 10);
  rod(parent, m.chassis, across(-.007), across(.007), .0075, 12);
  rod(parent, m.fastener, across(-.009), across(.009), .0041, 6);
  rod(parent, m.bronze, eye.toArray(), anchor, .005, 12);
}

function rearWing(parent, VP, m) {
  const sn3 = VP.id === 'sn3', sn5 = VP.id === 'sn5';
  const lead = -VP.b + .115, trailing = -VP.b - VP.rw - .235;
  const chord = lead - trailing, span = sn5 ? .505 : .493;
  const h = sn3 ? 1.15 : sn5 ? 1.116 : 1.138;
  const base = sn3 ? .754 : .729;
  const firstFace = parent.children.length;
  foil(parent, m, 'rearMain', [lead,base], [lead-chord*.61,base+.075], span);
  const mainFaces = parent.children.slice(firstFace);
  foil(parent, m, 'rearMiddle', [lead-chord*.534,base+.082], [lead-chord*.826,h-.182], span);
  foil(parent, m, 'rearUpper', [lead-chord*.773,h-.175], [trailing,h-.014], span);
  const outline = sn3
    ? [[0,.232],[.022,.167],[.102,.102],[.45,.036],[.82,0],[.994,0],[1,.649],
      [.974,.754],[.919,.851],[.847,.916],[.727,.955],[.074,1],[.018,.965],[0,.908]]
    : [[0,.196],[.033,.108],[.145,.059],[.523,.009],[.966,0],[1,.032],[.997,.936],
      [.973,.969],[.917,1],[.147,.989],[.032,.944],[0,.893]];
  endplates(parent, m, 'rear', lead+.026, h, chord+.043, h-(sn3 ? .664 : .649), span, outline,
    [[.066,.827],[.235,.846],[.519,.792],[.61,.706],[.735,.543],[.823,sn3 ? .415 : .436],[.945,.055]]);
  const truss = sn3 ? m.bronze : m.chassis;
  for (const s of sides) {
    // The longer SN3 wing has a lower surface at both truss mounts.
    const mount = [-VP.b,base-(sn3 ? .018 : .012),.208*s];
    const rear = [lead-.24,base+(sn3 ? .01 : .024),.208*s];
    const frame = [-VP.b-.092,.42,.181*s], brace = [-.532,.46,.216*s];
    rod(parent, truss, frame, mount, .009);
    rod(parent, truss, frame, rear, .009);
    rod(parent, truss, brace, mount, .009);
    rod(parent, truss, mount, rear, .008);
    if (m.ghost) continue;
    const cantilever = [-.535,.892,.126*s];
    wingStay(parent, m, mainFaces, cantilever, lead-.045, .274*s);
    wingStay(parent, m, mainFaces, cantilever, lead-.165, .231*s);
    wingClamp(parent, m, cantilever, rollStay(-VP.b, s));
    const [x,y,z] = cantilever;
    rod(parent, m.chassis, [x,y,z-.009], [x,y,z+.009], .01, 12);
    rod(parent, m.bronze, cantilever, [-.535,.892,0], .0045);
    for (const [x,y,z] of [mount,rear,frame,cantilever]) {
      rod(parent, m.steel, [x,y,z-.014], [x,y,z+.014], .007, 6);
    }
  }
}

function hoopEquipment(parent, VP, m) {
  const forward = new THREE.Vector3(1, 0, 0);
  box(parent, m.chassis, [.048,.033,.044], [-.37,1.119,0]);
  box(parent, m.black, [.059,.045,.067], [-.37,1.152,0]);
  box(parent, m.chassis, [.008,.04,.062], [-.34,1.152,0]);
  rod(parent, m.black, [-.339,1.151,.011], [-.325,1.151,.011], .016, 32);
  const bezel = mesh(parent, new THREE.TorusGeometry(.0125,.0014,8,32), m.chassis, [-.324,1.151,.011]);
  bezel.rotation.y = Math.PI / 2;
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x091123, roughness: .1, metalness: .35, clearcoat: .96, clearcoatRoughness: .06,
  });
  const lens = new THREE.SphereGeometry(.029, 32, 8, 0, turn, 0, .42);
  mesh(parent, lens, glass, [-.352,1.151,.011]).rotation.z = -Math.PI / 2;
  for (const side of sides) screw(parent, m, [-.336,1.164,.025 * side], forward, .002);
  hose(parent, m.black, [[-.412,1.056,.03],[-.437,.99,.087],[-.379,.925,.148],
    [-.38,.76,.178],[-.367,.56,.204]], .004);
  if (VP.id === 'sn3') return;

  // The amber module sits to the driver's right under the roll hoop.
  const bracket = [[-.381,1.039],[-.334,1.039],[-.329,1.03],[-.329,1.003],[-.344,1.003],[-.38,1.018]];
  plate(parent, m.chassis, bracket, .085, .007);
  rod(parent, m.chassis, [-.364,1.03,.075], [-.364,1.03,.122], .007, 16);
  box(parent, m.black, [.022,.035,.069], [-.339,1.019,.055]);
  box(parent, m.bronze, [.005,.024,.053], [-.327,1.019,.055]);
  for (let i = -3; i <= 3; i++) {
    const z = .055 + .007 * i;
    rod(parent, m.cable, [-.325,1.01,z], [-.325,1.028,z], .0013);
  }
  for (const z of [.024,.086]) screw(parent, m, [-.328,1.019,z], forward, .0021);
  for (const side of sides) {
    const path = [[-.349,1.008,.043],[-.37,.972,.019],[-.38,.947,.08],
      [-.369,.93,.146],[-.366,.866,.158],[-.361,.793,.174]];
    hose(parent, m.black, path.map(([x,y,z], i) => [x, y + (i < 3 ? side * .004 : 0), z + side * .002]), .002, 24, 8);
  }
  for (const t of [.048,.205,.328]) {
    const at = v => [-.355 + .045*v, .952 - .434*v, .142 + .092*v];
    rod(parent, m.chassis, at(t), at(t+.012), .024, 20);
    box(parent, m.black, [.009,.007,.011], [-.377 + .045*t, .95 - .434*t, .142 + .092*t]);
  }
}

function rollStructure(parent, VP, m) {
  const hoop = [
    [-.299,.132,.237], [-.304,.457,.244], [-.319,.652,.213],
    [-.356,.952,.142], [-.363,1.052,.113], [-.37,1.109,.066],
  ];
  hose(parent, m.chassis, hoop.concat([[-.371,1.129,0]], hoop.slice().reverse()
    .map(([x,y,z]) => [x,y,-z])), .016, m.ghost ? 32 : 72, 10);
  const axle = -VP.b;
  for (const s of sides) {
    const low = [-.318,.103,.229*s], high = [-.306,.46,.238*s];
    const lower = [axle-.112,.119,.176*s], [top, upper] = rollStay(axle, s);
    const upright = [axle+.116,.459,.199*s];
    rod(parent, m.chassis, top, upper, .0125);
    for (const [a,b] of [[low,lower], [high,upright], [upright,upper], [lower,upper],
      [low,upright], [upright,lower], [high,low]]) rod(parent, m.chassis, a, b, .012);
    if (m.ghost) continue;
    rod(parent, m.black, [-.31,.518,.234*s], [-.355,.952,.142*s], .021, 12);
    for (const t of [.17,.36,.55,.74,.92]) {
      const section = v => [-.31-.045*v,.518+.434*v,(.234-.092*v)*s];
      rod(parent, m.chassis, section(t), section(t+.016), .022, 10);
    }
    rod(parent, m.steel, [-.357,.972,.134*s], [-.377,.972,.134*s], .012);
    rod(parent, m.chassis, [axle+.116,.119,.194*s], upright, .013);
    rod(parent, m.bronze, point(upright).lerp(point(upper), .44).toArray(), lower, .009);
    if (VP.id === 'sn5') {
      const jack = [axle-.283,.172,.151*s];
      rod(parent, m.bronze, upper, jack, .01);
      rod(parent, m.bronze, lower, jack, .01);
      rod(parent, m.bronze, [axle-.112,.277,.178*s], [axle-.211,.15,.161*s], .007);
    } else {
      rod(parent, m.chassis, upper, [axle-.112,.119,-.176*s], .008);
    }
    box(parent, m.black, [.068,.085,.032], [-.355,.521,.246*s]);
    rod(parent, m.red, [-.348,.543,.239*s], [-.348,.543,.272*s], .019, 12);
    hose(parent, m.black, [[-.348,.501,.241*s],[-.45,.457,.261*s],[-.581,.412,.256*s],[-.64,.258,.193*s]], .006);
  }
  if (!m.ghost && VP.id === 'sn5') {
    const jack = [[axle-.299,.16],[axle-.295,.155],[axle-.271,.155],[axle-.267,.16],
      [axle-.267,.184],[axle-.271,.188],[axle-.295,.188],[axle-.299,.184]];
    plate(parent, m.cable, jack, 0, .328);
    for (const side of sides) screw(parent, m, [axle-.3,.172,.15*side], new THREE.Vector3(-1,0,0));
  }
  for (const y of [.12,.416]) rod(parent, m.chassis, [axle-.112,y,-.178], [axle-.112,y,.178], .012);
  rod(parent, m.chassis, [-.354,.891,-.162], [-.354,.891,.162], .013);
  const tsal = rearSignal(parent, m);
  tsal.userData.moving = true;
  if (!m.ghost) hoopEquipment(parent, VP, m);
  return tsal;
}

function undertray(parent, VP, m) {
  const sn3 = VP.id === 'sn3';
  const half = sn3 ? .294 : VP.id === 'sn4' ? .422 : .466;
  const rear = -VP.b - VP.rw - (sn3 ? .052 : .126);
  const ramp = VP.id === 'sn4' ? -.766 : -.73;
  const base = box(parent, m.carbon, [.986,.014,2*half], [-.067,.058,0]);
  const shape = [[-.417,.061], [ramp,.068], [rear,.143], [rear,.128], [ramp,.053], [-.417,.046]];
  const diffuser = plate(parent, m.carbon, shape, 0, .755);
  if (m.ghost) return;
  const floor = m.carbon.clone();
  floor.roughness = .45;
  floor.envMapIntensity = .48;
  floor.side = THREE.DoubleSide;
  floor.aoMap = floorShadow(VP, rear, .426, Math.max(.755, 2*half));
  // All floor panels use the same carbon weave and shadow coordinates in the chassis frame.
  for (const panel of [base, diffuser]) {
    panel.material = floor;
    const { position, uv } = panel.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      uv.setXY(i, position.getX(i) + panel.position.x, position.getZ(i) + panel.position.z);
    }
  }
  for (const s of sides) {
    for (const z of [.083,.236,.362]) {
      plate(parent, m.carbon, [[-.624,.057], [ramp,.059], [rear+.002,.134],
        [rear+.002,.041], [-.893,.039]], z*s, .005);
    }
    if (!sn3) {
      plate(parent, m.carbon, [[.41,.062], [.31,.104], [-.293,.112], [-.537,.211], [-.554,.062]],
        s*(half-.008), .009);
      const xyz = [.412,.064,.281*s, .412,.066,half*s, -.538,.082,half*s, -.538,.081,.277*s];
      const uv = xyz.filter((_, i) => i % 3 !== 1);
      mesh(parent, surface(xyz, uv, [0,1,2,0,2,3]), floor);
    }
  }
}

const mountingPlate = lathe([[.019,-.005], [.019,.003], [.017,.005], [.012,.005], [.011,.001]], 12);

function linkIntersection({ shell, rows }, inner, outer) {
  const start = point(outer), axis = point(inner).sub(start);
  const length = axis.length();
  const ray = new THREE.Raycaster(start, axis.normalize());
  // The first hit must lie between the two ends of the link. Otherwise, test the full shell.
  const left = Math.min(inner[0], outer[0]), right = Math.max(inner[0], outer[0]);
  let first = 0, last = rows.length - 1;
  while (first + 1 < last && rows[first + 1].x < left) first++;
  while (last > first + 1 && rows[last - 1].x > right) last--;
  const geometry = shell.geometry;
  try {
    geometry.setDrawRange(rows[first].start, rows[last].start - rows[first].start);
    const hit = ray.intersectObject(shell, false)[0];
    if (hit && hit.distance <= length) return hit;
  } finally {
    geometry.setDrawRange(0, Infinity);
  }
  return ray.intersectObject(shell, false)[0];
}

// Fit both flanges to the shell before the chassis moves.
function shellMount(body, tub, m, inner, outer) {
  const hit = linkIntersection(tub, inner, outer);
  const center = hit.point, normal = hit.normal.normalize();
  const tangent = new THREE.Vector3().crossVectors(up, normal).normalize();
  const plate = mesh(body, mountingPlate, m.chassis, center.toArray());
  plate.scale.x = 1.65;
  plate.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    tangent, normal.clone().cross(tangent), normal));
  rod(body, m.black, center.clone().addScaledVector(normal, -.002).toArray(),
    center.clone().addScaledVector(normal, .002).toArray(), .013, 12);
  for (const sign of sides) {
    const bolt = center.clone().addScaledVector(tangent, .024*sign).addScaledVector(normal, .0049);
    screw(body, m, bolt.toArray(), normal, .0033);
  }
  return center;
}

// The fork stays on the frame. The link pivots about its cross pin as the wheel moves.
function rodEnd(body, m, base, wheel) {
  const line = point(wheel).sub(base).normalize();
  const axis = new THREE.Vector3().crossVectors(up, line).normalize();
  const pivot = base.clone().addScaledVector(line, .027);
  const offset = (p, d) => p.clone().addScaledVector(axis, d).toArray();
  for (const side of sides) {
    rod(body, m.chassis, offset(base, .011*side), offset(pivot, .011*side), .006);
  }
  rod(body, m.steel, offset(pivot,-.013), offset(pivot,.013), .011, 10);
  rod(body, m.chassis, offset(pivot,-.016), offset(pivot,.016), .0055, 6);
  return pivot.toArray();
}

// Intersect the moving eye with the sphere about the opposite end of a fixed link.
function linkAngle(axis, eye, offset, lengthSq, tangent) {
  const a = offset.dot(eye), b = offset.dot(tangent.crossVectors(axis, eye));
  const c = .5 * (lengthSq - offset.lengthSq() - eye.lengthSq());
  return Math.atan2(b, a) - Math.sign(b) * Math.acos(clamp(c / Math.hypot(a,b), -1, 1));
}

// Each ball joint follows a circle about the line through the two chassis pins.
function wishbone(a, b, ball, side) {
  const axis = b.clone().sub(a).normalize();
  const center = a.clone().addScaledVector(axis, ball.clone().sub(a).dot(axis));
  // The chassis pins run from aft to forward. Select the outward half of the circle.
  const radial = new THREE.Vector3().crossVectors(axis, up).normalize().multiplyScalar(side);
  const lift = up.clone().addScaledVector(axis, -axis.y).divideScalar(1 - axis.y * axis.y);
  const radiusSq = center.distanceToSquared(ball), liftSq = lift.lengthSq();
  return (height, out) => {
    const h = height - center.y;
    const reach = Math.sqrt(Math.max(0, radiusSq - h*h*liftSq));
    out.copy(center).addScaledVector(lift, h).addScaledVector(radial, reach);
  };
}

function followArms(body, wheel, [lower, upper], toe, radius, joint) {
  const { steer, spin, restPivot } = wheel;
  const low = new THREE.Vector3(), high = new THREE.Vector3(), normal = new THREE.Vector3();
  const tip = new THREE.Vector3(), offset = new THREE.Vector3(), cross = new THREE.Vector3();
  const yaw = new THREE.Quaternion();
  const contact = new THREE.Vector3();
  wheel.contact = contact;
  return (car, circuit) => {
    const m = body.matrix.elements, angle = steer.rotation.y;
    const s = Math.sin(angle), c = Math.cos(angle);
    let y = (steer.position.y - m[1]*restPivot.x - m[9]*restPivot.z - m[13]) / m[5], half = joint;
    let edge = false;
    // Correct the knuckle span and the tire contact together. These offsets are small near ride height.
    for (let i = 0; i < 16; i++) {
      lower(y - half, low);
      upper(y + half, high);
      normal.subVectors(high, low).normalize();
      const next = joint * normal.y;
      steer.position.lerpVectors(low, high, .5);
      if (toe) {
        // The rear toe link fixes the angle about the knuckle.
        steer.quaternion.setFromUnitVectors(up, normal);
        tip.copy(toe.arm).applyQuaternion(steer.quaternion);
        offset.subVectors(steer.position, toe.base);
        const toeAngle = linkAngle(normal, tip, offset, toe.lengthSq, cross);
        steer.quaternion.multiply(yaw.setFromAxisAngle(up, toeAngle)).premultiply(body.quaternion);
      } else {
        // Retain the exact projected steering angle when the wheel gains camber.
        normal.applyQuaternion(body.quaternion);
        steer.rotation.set(Math.atan2(s*normal.x + c*normal.z, normal.y),
          angle, -Math.asin(c*normal.x - s*normal.z), 'YXZ');
      }
      steer.position.applyMatrix4(body.matrix);
      tip.set(0, wheel.deflection - radius, spin.position.z).applyQuaternion(steer.quaternion)
        .add(steer.position).applyMatrix4(body.parent.matrix);
      // Use the first road sample until the hub approaches its final position.
      if (!edge && (i >= 2 || Math.abs(wheel.height - tip.y) < .00001)) {
        const p = circuit.project(tip.x, -tip.z, car.idx, 3);
        const height = surfaceHeight(circuit, p, tip.x, -tip.z);
        // The tread can span a curb step. If the center switches faces, keep the higher contact.
        edge = i >= 5 && Math.abs(height - contact.y) > .003 &&
          Math.hypot(tip.x - contact.x, tip.z - contact.z) < .025;
        if (!edge || height > contact.y) contact.set(tip.x, height, tip.z);
        wheel.height = contact.y;
      }
      let lift = wheel.height - tip.y;
      if (edge) {
        // The loaded tread is flat under the hub. Measure its clearance at the upper face.
        normal.copy(up).applyQuaternion(steer.quaternion).applyQuaternion(body.parent.quaternion);
        lift = offset.subVectors(contact, tip).dot(normal) / normal.y;
      }
      if (Math.abs(lift) < .000001 && Math.abs(next - half) < .0000001) break;
      // Near full extension, a small change in height can reverse the camber correction. Limit both steps.
      const weight = i >= 3 && y < radius * .5 ? .35 : 1;
      y += weight * lift;
      half += weight * (next - half);
    }
  };
}

// The spring and both seats share one draw. Store the axial distance each vertex must keep
// when the spring compresses. This keeps the wire round and the seats at their original thickness.
const springLength = .135;
function springAssembly() {
  const xyz = [], normal = [], tint = [], index = [], travel = [];
  function add(part, finish, follow) {
    const { position, normal: n } = part.attributes, first = xyz.length/3;
    const color = new THREE.Color(finish);
    for (let i = 0; i < position.count; i++) {
      xyz.push(position.getX(i), position.getY(i), position.getZ(i));
      normal.push(n.getX(i), n.getY(i), n.getZ(i));
      color.toArray(tint, tint.length);
      travel.push(0, position.getY(i)/springLength - follow(i), 0);
    }
    for (const i of part.index.array) index.push(first+i);
  }
  const path = new THREE.Curve(), steps = 132;
  const rise = t => t - .5 - Math.sin(turn*t)/turn;
  // A short, nearly closed turn bears against each seat. Leave clearance at full compression.
  path.getPoint = (t, dest = new THREE.Vector3()) => {
    const angle = 5.5*turn*t;
    const flat = .0025*(1-THREE.MathUtils.smoothstep(Math.min(t, 1-t), 0, .105));
    const height = .054*(t-.5) + (springLength-.069)*rise(t) + Math.sign(t-.5)*flat;
    return dest.set(.026*Math.cos(angle), height, .026*Math.sin(angle));
  };
  path.getPointAt = path.getPoint;
  path.getTangentAt = path.getTangent;
  const wire = new THREE.TubeGeometry(path, steps, .00455, 8);
  // The ground ends bear flat against the inner faces of the seats.
  const points = wire.attributes.position, stop = springLength/2 - .00367;
  for (let i = 0; i < points.count; i++) points.setY(i, clamp(points.getY(i), -stop, stop));
  add(wire, 0x46494e, i => rise(Math.floor(i/9)/steps));
  for (const t of [0, 1]) {
    const start = xyz.length/3, face = path.getTangent(t).multiplyScalar(2*t-1);
    for (let i = t*steps*9; i < t*steps*9+8; i++) {
      xyz.push(points.getX(i), points.getY(i), points.getZ(i));
      normal.push(face.x, face.y, face.z);
      tint.push(.054,.06,.067);
      travel.push(0, travel[i*3+1], 0);
    }
    for (let j = 1; j < 7; j++) index.push(start, start+j+t, start+j+1-t);
  }
  for (const side of sides) {
    const seat = lathe([[.0088,-.0037], [.0285,-.0037], [.031,-.0021], [.031,.0013],
      [.0297,.0031], [.023,.0031], [.021,.0048], [.0088,.0048]], 24);
    seat.rotateX(-side*Math.PI/2).translate(0, side*springLength/2, 0);
    add(seat, 0x9da3aa, () => side/2);
  }
  const thread = new THREE.Curve();
  thread.getPoint = (t, dest = new THREE.Vector3()) => {
    const angle = 3*turn*t;
    const radius = .0164 + .00155*Math.min(1, 36*t, 36*(1-t));
    return dest.set(radius*Math.cos(angle), springLength/2+.0195+.007*t, radius*Math.sin(angle));
  };
  add(new THREE.TubeGeometry(thread, 60, .00078, 6), 0x868b92, () => .5);
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  geometry.scale(1, 1/springLength, 1);
  const radial = geometry.attributes.normal.clone();
  for (let i = 0; i < radial.count; i++) radial.setY(i, 0);
  geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(travel, 3)];
  geometry.morphAttributes.normal = [radial];
  geometry.morphTargetsRelative = true;
  return geometry;
}

function socketFace(profile) {
  const face = lathe(profile, 18);
  const { position, normal } = face.attributes, n = profile.length;
  // Keep the round shoulder. The last two rings form the six flat sides of the socket.
  const inset = Math.cos(Math.PI/6)/Math.cos(Math.PI/18);
  for (let i = 0; i <= 18; i++) {
    const j = (i+1)*n;
    if (i%3) for (const k of [j-2, j-1]) {
      position.setXY(k, position.getX(k)*inset, position.getY(k)*inset);
    }
    normal.setXYZ(j-3, 0, 0, 1);
    normal.setXYZ(j-2, 0, 0, 1);
  }
  return face;
}

function damperBolt(body, m, origin, side) {
  const head = socketFace([[.012,-.0003], [.012,.001], [.0086,.0015], [.0086,.004],
    [.0077,.0049], [.0041,.0049], [.0041,.0003]]);
  mesh(body, head, m.steel, origin).rotation.y = side < 0 ? Math.PI : 0;
  rod(body, m.black, origin, [origin[0], origin[1], origin[2]+side*.0016], .0044, 6);
}

// The shoulder locates the rocker bearing. A steel washer and a socket head clamp the two faces.
function rockerBearing() {
  const profile = [[.0149,.016], [.016,.0186], [.0148,.0198], [.0117,.0198], [.0111,.0194],
    [.0108,.0206], [.0081,.021], [.0081,.0246], [.0072,.0255], [.0039,.0255], [.0039,.0224]];
  const colors = [0xe09b29,0xf5a630,0xffbf4b,0xbc7417,0x221e1a,0x9ba2a9,
    0x696e72,0xbec2c6,0xe2e3e3,0x84888d,0x131619];
  const n = profile.length, face = socketFace(profile);
  const { position, normal } = face.attributes;
  const color = new THREE.Color(), tint = [], index = [], xyz = [], normals = [];
  for (const side of sides) {
    const start = xyz.length/3;
    for (let i = 0; i < position.count; i++) {
      const row = i % n;
      xyz.push(position.getX(i), side*position.getZ(i), -side*position.getY(i));
      normals.push(normal.getX(i), side*normal.getZ(i), -side*normal.getY(i));
      color.setHex(colors[row]).toArray(tint, tint.length);
    }
    for (const i of face.index.array) index.push(start+i);
    const q = start+n-1;
    for (let j = 1; j < 5; j++) index.push(q, q+3*n*(j+1), q+3*n*j);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  return geometry;
}

function suspension(body, VP, m, wheels, tub) {
  const r = VP.rw, joint = .68 * VP.rim, sn5 = VP.id === 'sn5';
  const frontLeg = sn5 ? 1 : -1;
  const anchors = [], links = [], springs = [], shafts = [], brakeLines = [];
  const rockers = [], rockerPins = [], armMounts = [], racks = [];
  // A chassis mount and a wheel joint have different local coordinates. Resolve both in the car frame.
  function anchor(frame, xyz) {
    const local = point(xyz), position = local.clone().applyMatrix4(frame.matrix);
    anchors.push({ matrix: frame.matrix, local, position });
    return position;
  }
  function tube(a, b, radius, finish = m.chassis, start = 0, end = 1) {
    links.push({ a, b, radius, color: finish.color, start, end });
  }
  function damper(a, b, lower = .19, upper = .7, shaft = m.fastener) {
    // Each seat stays a fixed distance from its end of the damper.
    const length = a.distanceTo(b), span = length * (upper - lower);
    const foot = length * lower, head = length * (upper - 1);
    const fittings = [];
    function fitting(base, distance) {
      const position = new THREE.Vector3();
      fittings.push({ base, distance, position });
      return position;
    }
    const start = fitting(a, foot), end = fitting(b, head), collar = fitting(b, head + .014);
    springs.push({ a, b, start, end, fittings });
    tube(a, b, .009, shaft);
    tube(fitting(b, head - .64*span), fitting(b, -.012), .018);
    tube(fitting(b, head - .1*span), collar, .02, m.bronze);
    tube(fitting(a, foot - .09*span), start, .022, m.bronze);
    tube(collar, fitting(b, head + .019), .022, m.steel);
  }
  function rocker(base, hinge, pickup, tip, low) {
    const pivot = anchor(body, hinge), input = anchor(body, pickup), output = anchor(body, tip);
    rockers.push({ pivot, input, output, low, lengthSq: input.distanceToSquared(low) });
    tube(low, input, .008);
    tube(low, input, .011, m.steel, .9, .98);
    tube(input, pivot, .012, m.bronze);
    tube(pivot, output, .013, m.bronze);
    tube(output, input, .008, m.bronze);
    damper(anchor(body, base), output);
    for (const eye of [input, output]) {
      const a = new THREE.Vector3(), b = new THREE.Vector3();
      rockerPins.push({ eye, a, b });
      tube(a, b, .0157, m.bronze, .16, .84);
      tube(a, b, .007, m.steel, .1, .9);
    }
  }
  for (const wheel of wheels) {
    const { steer, side } = wheel;
    const { x, z } = steer.position, front = x > 0;
    const low = anchor(steer, [0, -joint, 0]), high = anchor(steer, [0, joint, 0]);
    // Set the link lengths at static load. The wheel transform supplies the live deflection.
    const sag = tireDeflection(VP.m * VP.g * (front ? VP.front : 1 - VP.front) / 2);
    low.y -= sag;
    high.y -= sag;
    const paths = [];
    const leg = front ? frontLeg : -frontLeg;
    let foot;
    for (const sign of sides) {
      const y = r + sign * joint;
      let pivot;
      for (const dir of sides) {
        const mount = [x + dir*(front ? .201 : .115), y - sign*.013, side*(front ? .192 : .178)];
        if (m.ghost) {
          rod(body, m.ghost, mount, [x,y,z], .009);
          continue;
        }
        const outer = [x,y,z];
        const base = front ? shellMount(body, tub, m, mount, outer)
          : point([mount[0],mount[1],side*(dir < 0 ? .178 : .196)]);
        const a = anchor(body, rodEnd(body, m, base, outer)), b = sign < 0 ? low : high;
        if (dir < 0) pivot = a;
        else paths.push(wishbone(pivot, a, b, side));
        tube(a, b, .009);
        tube(a, b, .012, m.steel, .022, .089);
        if (sign < 0 && dir === leg) {
          // The direct SN5 damper sits farther out on the lower arm than the pushrods.
          const fraction = front && sn5 ? .9 : .72;
          foot = new THREE.Vector3().lerpVectors(a, b, fraction);
          armMounts.push({ a, b, foot, fraction });
          tube(a, b, .015, m.steel, fraction-.045, fraction+.045);
        } else {
          tube(a, b, .010, m.steel, .89, .98);
        }
      }
    }
    if (m.ghost) continue;
    const rackTip = [x+.054,r,z-.018*side];
    const tip = [.054,0,-.018*side];
    const steeringArm = anchor(steer, tip);
    let rack;
    if (front) {
      const center = shellMount(body, tub, m, [x+.054,r,.17*side], rackTip);
      const base = anchor(body, center.toArray());
      const span = Math.abs(rackTip[2] - center.z) - .068;
      rack = new THREE.Vector3();
      racks.push({ base, rack, steeringArm, side, lengthSq: span*span + sag*sag });
      const at = d => [center.x,center.y,center.z + d*side];
      rod(body, m.chassis, at(0), at(.018), .014, 14);
      rod(body, m.steel, at(.015), at(.021), .015, 14);
    } else {
      // The rear toe link shares the forward frame post with the two wishbones.
      rack = anchor(body, rodEnd(body, m, point([x+.116,r,.196*side]), rackTip));
    }
    steeringArm.y -= sag;
    const toe = front ? null : { base: rack.clone(), arm: point(tip), lengthSq: rack.distanceToSquared(steeringArm) };
    wheel.restPivot = steer.position.clone();
    wheel.articulate = followArms(body, wheel, paths, toe, r, joint);
    tube(rack, steeringArm, .0075);
    if (front && sn5) {
      const top = [x-.117,.538,.264*side];
      damper(foot, anchor(body, top), .53, .88, m.chassis);
      shellMount(body, tub, m, [x-.117,.537,.196*side], top);
      rod(body, m.steel, top, [x-.117,.537,.196*side], .017, 16);
      rod(body, m.chassis, top, [x-.117,.538,.286*side], .014, 20);
      damperBolt(body, m, [x-.117,.538,.286*side], side);
      // A short hose connects the fixed reservoir to the top mount.
      const reservoir = [x-.043,.502,.287*side], cap = [x-.024,.43,.333*side];
      rod(body, m.bronze, reservoir, cap, .016, 18);
      rod(body, m.steel, reservoir, [x-.045,.51,.282*side], .017, 18);
      rod(body, m.chassis, cap, [x-.022,.422,.338*side], .017, 18);
      rod(body, m.steel, [x-.117,.538,.276*side], [x-.045,.51,.282*side], .009);
      rod(body, m.steel, [x-.045,.51,.282*side], [x-.047,.517,.278*side], .007, 8);
      hose(body, m.black, [top, [x-.105,.554,.27*side], [x-.082,.559,.281*side],
        [x-.063,.546,.284*side], [x-.047,.514,.278*side]], .004, 22, 8);
    } else if (front) {
      // The front rocker turns about a transverse pin. The two eyes move in opposite directions.
      const reach = .299 * side;
      const base = [x-.055, VP.id === 'sn3' ? .13 : .144, .339*side];
      const hinge = [x-.039,r+.12,reach];
      rocker(base, hinge, [x+.032,r+.112,reach], [x-.085,r+.112,reach], foot);
      for (const [u,v,w] of [base, hinge]) {
        shellMount(body, tub, m, [u,v,.195*side], [u,v,w]);
        rod(body, m.steel, [u,v,.195*side], [u,v,w], .012, 14);
        rod(body, m.chassis, [u,v,w-.012], [u,v,w+.012], .017, 16);
        damperBolt(body, m, [u,v,w+.012*side], side);
      }
    } else {
      // The SN5 rear damper runs across the car. The other two sit behind the rear wishbones.
      const reach = side * (sn5 ? .241 : .248);
      const base = sn5 ? [x+.063,.438,.022*side] : [x-.147,.143,.278*side];
      const hinge = sn5 ? [x-.005,.49,reach] : [x-.076,.423,reach];
      const pickup = sn5 ? [x-.154,.49,reach] : [x+.03,.43,reach];
      const tip = sn5 ? [x+.078,.543,reach] : [x-.146,.443,reach];
      rocker(base, hinge, pickup, tip, foot);
      // Locate the pivot support on the upper rail of the rear frame.
      const t = (hinge[0] - x + .112) / .228;
      const rail = [hinge[0],.416+.043*t,(.179+.020*t)*side];
      rod(body, m.steel, rail, hinge, .012);
      rod(body, m.chassis, [hinge[0],hinge[1],reach-.012], [hinge[0],hinge[1],reach+.012], .017, 16);
      damperBolt(body, m, [hinge[0],hinge[1],reach+.012*side], side);
      if (sn5) {
        const bracket = [x+.116,.414,.022*side];
        rod(body, m.steel, base, bracket, .011);
        rod(body, m.steel, bracket, [x+.116,.414,.198*side], .011);
      } else {
        rod(body, m.steel, base, [x-.112,VP.id === 'sn3' ? .135 : .162,.176*side], .011);
      }
    }
    if (front) tube(rack, steeringArm, .011, m.steel, .031, .148);
    const port = front ? [x-.16,r+.045,.274*side] : [x-.112,r+.055,.186*side];
    rod(body, m.steel, [port[0],port[1],port[2]-.031*side], port, .008, 10);
    brakeLines.push({ a: anchor(body, port), b: anchor(steer, [-.069,0,-.029*side]) });
    if (!front) {
      const a = anchor(body, [x,r,.209*side]), b = anchor(steer, [0,0,0]);
      shafts.push({ a, b });
      tube(a, b, .013);
      tube(a, b, .019, m.steel, .29, .33);
      tube(a, b, .019, m.steel, .67, .71);
      tube(a, b, .05, m.steel, 0, .028);
      tube(a, b, .05, m.steel, .972, 1);
    }
  }
  if (m.ghost) return;
  for (const { base, rack, steeringArm } of racks) {
    tube(base, rack, .009, m.fastener);
    tube(rack, steeringArm, .013, m.bronze, 0, .045);
  }

  // Each part type uses one draw call for all four corners.
  const tubes = instances(body.parent, new THREE.CylinderGeometry(1, 1, 1, 12),
    new THREE.MeshStandardMaterial({ metalness: .51, roughness: .31 }), links.length);
  tubes.name = 'Suspension links';
  links.forEach((link, i) => tubes.setColorAt(i, link.color));
  const finish = m.spring;
  finish.color.setHex(0xffffff);
  finish.vertexColors = true;
  const coils = instances(body.parent, springAssembly(), finish, 4);
  const seats = instances(body.parent, rockerBearing(), finish, rockerPins.length);
  const spring = { morphTargetInfluences: [0] };
  enableInstanceFocus(coils);
  // The ends of each brake hose follow the chassis port and the caliper fitting.
  const line = new THREE.CubicBezierCurve3(point([0,0,0]), point([-.03,.082,0]),
    point([-.02,.22,0]), point([0,.3,0]));
  const hoses = instances(body.parent, new THREE.TubeGeometry(line, 14, .0039, 6).scale(1, 1/.3, 1), m.black, 4);
  const boot = lathe([[.047,0],[.049,.014],[.046,.021],[.027,.029],[.041,.038],[.04,.044],
    [.022,.055],[.032,.06],[.032,.067],[.017,.079],[.017,.089]], 14).rotateX(-Math.PI/2);
  const boots = instances(body.parent, boot, m.black, 4);
  const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion();
  const axis = new THREE.Vector3(), position = new THREE.Vector3(), scale = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  function align(set, i, a, b, radius, center, length) {
    axis.subVectors(b, a);
    position.lerpVectors(a, b, center);
    scale.set(radius, length * axis.length(), radius);
    rotation.setFromUnitVectors(up, axis.normalize());
    set.setMatrixAt(i, matrix.compose(position, rotation, scale));
  }
  return function updateSuspension() {
    body.updateMatrix();
    for (const p of anchors) p.position.copy(p.local).applyMatrix4(p.matrix);
    for (const { a, b, foot, fraction } of armMounts) foot.lerpVectors(a, b, fraction);
    axis.set(0,0,1).transformDirection(body.matrix);
    for (const { base, rack, steeringArm, side, lengthSq } of racks) {
      // Intersect the rack axis with the sphere swept by the inner tie rod joint.
      position.subVectors(steeringArm, base);
      const along = position.dot(axis);
      const span = Math.sqrt(Math.max(0, lengthSq - position.lengthSq() + along*along));
      rack.copy(base).addScaledVector(axis, along - side*span);
    }
    for (const { pivot, input, output, low, lengthSq } of rockers) {
      // Rotate the rocker until the pushrod has its static length. Use the root nearest the rest angle.
      position.subVectors(pivot, low);
      input.sub(pivot);
      const angle = linkAngle(axis, input, position, lengthSq, tangent);
      rotation.setFromAxisAngle(axis, angle);
      input.applyQuaternion(rotation).add(pivot);
      output.sub(pivot).applyQuaternion(rotation).add(pivot);
    }
    for (let i = 0; i < rockerPins.length; i++) {
      const { eye, a, b } = rockerPins[i];
      a.copy(eye).addScaledVector(axis, -.026);
      b.copy(eye).addScaledVector(axis, .026);
      align(seats, i, a, b, 1, .5, 1/.052);
    }
    for (const { a, b, fittings } of springs) {
      axis.subVectors(b, a).normalize();
      for (const part of fittings) part.position.copy(part.base).addScaledVector(axis, part.distance);
    }
    for (let i = 0; i < links.length; i++) {
      const { a, b, radius, start, end } = links[i];
      align(tubes, i, a, b, radius, (start+end)*.5, end-start);
    }
    for (let i = 0; i < springs.length; i++) {
      const { start, end } = springs[i];
      align(coils, i, start, end, 1, .5, 1);
      spring.morphTargetInfluences[0] = springLength / start.distanceTo(end) - 1;
      coils.setMorphAt(i, spring);
      // Turn the bend forward to clear the vertical rear springs.
      align(hoses, i, brakeLines[i].a, brakeLines[i].b, i < 2 || sn5 ? 1 : -1, 0, 1);
    }
    for (let i = 0; i < shafts.length; i++) {
      const { a, b } = shafts[i];
      const inverseLength = 1 / a.distanceTo(b);
      align(boots, 2*i, a, b, 1, 0, inverseLength);
      align(boots, 2*i+1, b, a, 1, 0, inverseLength);
    }
    tubes.instanceMatrix.needsUpdate = coils.instanceMatrix.needsUpdate = boots.instanceMatrix.needsUpdate = true;
    coils.morphTexture.needsUpdate = true;
    seats.instanceMatrix.needsUpdate = hoses.instanceMatrix.needsUpdate = true;
  };
}

function chain(parent, VP, m, motor) {
  const axle = [-VP.b, VP.rw], z = .126;
  const radius = VP.id === 'sn3' ? .127 : .107;
  rod(parent, m.steel, [...motor,.042], [...motor,z+.007], .014, 24);
  // The low axle on SN4 and SN5 leaves less room above the diffuser.
  const cover = (VP.id === 'sn3' ? .93 : .75) * Math.PI, r = radius+.019;
  const guard = lathe([[r-.004,-.024], [r-.002,-.024], [r,-.022], [r,.022],
    [r-.002,.024], [r-.004,.024], [r-.004,-.024]], 48, -.085-cover, cover);
  mesh(parent, guard, m.steel, [...axle,z]);
  for (const sign of sides) {
    const y = axle[1] + sign * (r-.002) * Math.sin(.38);
    rod(parent, m.chassis, [axle[0]-(r-.002)*Math.cos(.38),y,z+.022], [axle[0]-.112,y,.177], .007);
    screw(parent, m, [axle[0]-.112,y,.19], outward);
  }
  return finalDrive(parent, axle, motor, z, VP.id);
}

function differential(parent, m, x, y) {
  rod(parent, m.chassis, [x,y,-.089], [x,y,.089], .061, 32);
  for (const side of sides) {
    const flange = lathe([[.059,.082],[.066,.084],[.068,.087],[.068,.096],
      [.066,.099],[.047,.099],[.044,.102],[.044,.106]], 28);
    if (side < 0) flange.rotateY(Math.PI);
    mesh(parent, flange, m.steel, [x,y,0]);
    rod(parent, m.black, [x,y,.079*side], [x,y,.084*side], .063, 28);
    const axis = new THREE.Vector3(0,0,side);
    for (let i = 0; i < 6; i++) {
      const angle = turn*i/6;
      screw(parent, m, [x+.057*Math.cos(angle), y+.057*Math.sin(angle), .099*side], axis, .004);
    }
    rod(parent, m.chassis, [x-.056,y+.024*side,-.084], [x-.056,y+.024*side,.084], .0038);
  }
  const plug = [x-.064,y,-.026];
  rod(parent, m.chassis, [x-.056,y,-.026], plug, .015, 12);
  screw(parent, m, plug, new THREE.Vector3(-1,0,0), .009);
}

function motorLead(parent, m, motor, side) {
  const terminal = [motor[0]-.048,.365,.067*side];
  box(parent, m.chassis, [.055,.052,.064], [terminal[0],.358,.051*side]);
  const cable = new THREE.CatmullRomCurve3([[-.399,.48,.157*side], [-.476,.527,.21*side],
    [-.565,.491,.17*side], [motor[0]-.047,.402,.11*side], terminal].map(point));
  mesh(parent, new THREE.TubeGeometry(cable, 24, .011, 8), m.cable);
  function sleeve(t, length, radius, finish) {
    const center = cable.getPoint(t), axis = cable.getTangent(t);
    rod(parent, finish, center.clone().addScaledVector(axis,-length/2).toArray(),
      center.addScaledVector(axis,length/2).toArray(), radius, 12);
  }
  sleeve(.08, .044, .017, m.chassis);
  sleeve(.156, .006, .0175, m.steel);
  sleeve(.5, .019, .014, m.black);
  sleeve(.5, .008, .015, m.steel);
  rod(parent, m.chassis, [-.565,.46,.212*side], cable.getPoint(.5).toArray(), .007);
  sleeve(.91, .038, .017, m.chassis);
  sleeve(.85, .006, .0175, m.steel);
}

function drive(parent, VP, m) {
  const x = -VP.b, y = VP.rw, motor = [x+.226,.268];
  box(parent, m.black, [.217,.302,.393], [-.422,.255,0]);
  box(parent, m.black, [.224,.094,.356], [-.48,.451,0]);
  rod(parent, m.steel, [...motor,-.099], [...motor,.048], .114, 24);
  if (m.ghost) {
    rod(parent, m.ghost, [x,y,-.126], [x,y,.13], .061, 16);
    return;
  }
  differential(parent, m, x, y);
  const updateChain = chain(parent, VP, m, motor);
  for (let k = 0; k < 6; k++) {
    const z = -.091 + .019*k;
    rod(parent, m.chassis, [...motor,z], [...motor,z+.009], .117, 24);
    box(parent, m.steel, [.162,.009,.005], [-.48,.5,z]);
  }
  for (const s of sides) {
    for (const u of [-.57,-.39]) screw(parent, m, [u,.498,.14*s], up);
    rod(parent, m.steel, [x,y,.105*s], [x,y,.21*s], .044, 16);
    rod(parent, m.bronze, [x,y,.152*s], [x,y,.17*s], .061, 20);
    rod(parent, m.chassis, [x,y,.171*s], [x,y,.174*s], .05, 20);
    for (const a of [[x+.056,.424,.165*s],[x+.062,.115,.165*s]]) {
      rod(parent, m.bronze, a, [x-.045,y,.165*s], .009);
      rod(parent, m.bronze, a, [x+.045,y,.165*s], .01);
      rod(parent, m.steel, a, [a[0],a[1],.207*s], .008, 6);
    }
    motorLead(parent, m, motor, s);
    hose(parent, m.black, [[-.41,.397,.2*s],[-.493,.375,.229*s],[-.543,.286,.221*s],
      [motor[0]-.105,.234,.17*s],[x,.35,.164*s]], .007);
  }
  // A compact cooling fan sits between the motor case and the left frame rail.
  const fx = motor[0]-.009, fy = motor[1]+.019;
  rod(parent, m.black, [fx,fy,-.11], [fx,fy,-.148], .092, 16);
  for (let i = 0; i < 9; i++) {
    const a = i * turn / 9;
    const blade = box(parent, m.chassis, [.063,.019,.009], [fx+.051*Math.cos(a),fy+.051*Math.sin(a),-.15]);
    blade.rotation.set(.39, 0, a+.32, 'ZXY');
  }
  rod(parent, m.steel, [fx,fy,-.149], [fx,fy,-.159], .033, 16);
  return updateChain;
}

function springTravel(left, right, staticLoad, rate) {
  const compression = ((left.load + right.load) / 2 - staticLoad) / (1000 * rate);
  return compression + (left.deflection + right.deflection) / 2 - tireDeflection(staticLoad);
}

export function updateRide(model, car, VP, circuit, time) {
  const { g, body, wheels } = model;
  const c = Math.cos(car.psi), s = Math.sin(car.psi);
  for (let i = 0; i < 4; i++) {
    const wheel = wheels[i], angle = i < 2 ? frontWheelAngle(VP, car.delta, i) : 0;
    // The contact patch moves around the steering pivot as the driver turns the wheel.
    const restPivot = wheel.restPivot ?? wheel.steer.position;
    wheel.steer.rotation.set(0, angle, 0);
    const x = wheel.x = restPivot.x + Math.sin(angle) * wheel.spin.position.z;
    const z = wheel.z = restPivot.z + Math.cos(angle) * wheel.spin.position.z;
    const worldX = car.x + x*c + z*s, worldY = car.y + x*s - z*c;
    const p = circuit.project(worldX, worldY, car.idx, 2);
    sampleWheel(wheel, circuit, p, worldX, worldY);
  }

  const front = (wheels[0].height + wheels[1].height) / 2;
  const rear = (wheels[2].height + wheels[3].height) / 2;
  const slope = (front - rear) / VP.L;
  const crossSlope = (wheels[0].height + wheels[2].height - wheels[1].height - wheels[3].height) / (2 * VP.tw);
  const base = (front * VP.b + rear * VP.a) / VP.L;
  g.position.set(car.x, base, -car.y);
  g.rotation.set(Math.atan(crossSlope), car.psi, Math.atan(slope), 'YZX');

  // Use the tire loads from the simulation. Limit chassis travel before the floor or front wing touches the road.
  const moving = Math.abs(car.vx) + Math.abs(car.vy) > .1;
  const staticFront = VP.m * VP.g * VP.front / 2;
  const staticRear = VP.m * VP.g * (1 - VP.front) / 2;
  for (let i = 0; i < 4; i++) {
    const wheel = wheels[i];
    wheel.load = moving ? car.Fz[i] : i < 2 ? staticFront : staticRear;
    wheel.deflection = tireDeflection(wheel.load);
    const plane = base + wheel.x * slope - wheel.z * crossSlope;
    wheel.steer.position.y = VP.rw + wheel.height - plane - wheel.deflection;
  }
  const frontTravel = springTravel(wheels[0], wheels[1], staticFront, VP.kwF);
  const rearTravel = springTravel(wheels[2], wheels[3], staticRear, VP.kwR);
  const roll = clamp(car.ay * VP.rollGrad, -.06, .06);
  const pitch = clamp((rearTravel - frontTravel) / VP.L, -.05, .05);
  const heave = clamp((VP.b * frontTravel + VP.a * rearTravel) / VP.L, -.03, .03);
  const frontDrop = .70 * Math.abs(roll) - (VP.a + VP.rw + .68) * pitch;
  const rearDrop = .38 * Math.abs(roll) + (VP.b + VP.rw + .13) * pitch;
  const travel = .035 / Math.max(.035, heave + Math.max(frontDrop, rearDrop));
  body.rotation.set(roll * travel, 0, pitch * travel);
  body.position.y = -heave * travel;
  model.ride?.update(model, car, circuit, time);
}

export function poseVehicle(model, car, VP, circuit, time) {
  const { g, body, wheels } = model;
  updateRide(model, car, VP, circuit, time);
  for (let i = 0; i < 4; i++) wheels[i].spin.rotation.z = car.spin[i];
  if (wheels[0].articulate) {
    g.updateMatrix();
    body.updateMatrix();
    for (const wheel of wheels) wheel.articulate(car, circuit);
  }
  model.updateWheels(car.w);
  model.updateChain?.((car.spin[2] + car.spin[3]) * .5);
  model.updateSuspension?.();
}

// Move only the visible model during a tracked exposure. Hold the suspension at the selected pose.
export function trackVehicle(model, car, updateShadow) {
  const { g, wheels } = model;
  const center = g.position.clone();
  const velocity = new THREE.Vector3(car.vx, 0, -car.vy).applyQuaternion(g.quaternion);
  const angles = wheels.map(wheel => wheel.spin.rotation.z);
  function pose(seconds, interval) {
    g.position.copy(center).addScaledVector(velocity, seconds);
    for (let i = 0; i < 4; i++) wheels[i].spin.rotation.z = angles[i] - car.w[i] * seconds;
    model.updateWheels(car.w, interval);
    model.updateChain?.((wheels[2].spin.rotation.z + wheels[3].spin.rotation.z) * .5);
    g.updateMatrixWorld();
    if (interval) updateShadow();
  }
  return { velocity, pose };
}

function ghostFinish() {
  const finish = new THREE.MeshPhongMaterial({
    color: 0x6aaace, emissive: 0x234560, specular: 0xc9eaff, shininess: 44,
    transparent: true, side: THREE.DoubleSide, forceSinglePass: true,
    opacity: .27, depthWrite: false, depthFunc: THREE.EqualDepth,
  });
  finish.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float edge = pow(1. - clamp(abs(dot(normal, normalize(vViewPosition))), 0., 1.), 2.);
      outgoingLight = mix(outgoingLight, vec3(.84, 1.53, 2.1), edge);
      diffuseColor.a *= .74 + edge;
      #include <opaque_fragment>
    `);
  };
  return finish;
}

// Draw only the nearest ghost surface. Without this pass, the overlapping parts
// hide the road. Reuse the geometry and the four wheel transforms.
function ghostDepth(group) {
  const depth = new THREE.MeshBasicMaterial({
    transparent: true, side: THREE.DoubleSide, forceSinglePass: true, colorWrite: false,
  });
  const parts = [];
  group.traverse(part => { if (part.isMesh) parts.push(part); });
  for (const part of parts) {
    const mask = part.isInstancedMesh
      ? new THREE.InstancedMesh(part.geometry, depth, part.count)
      : new THREE.Mesh(part.geometry, depth);
    if (part.isInstancedMesh) mask.instanceMatrix = part.instanceMatrix;
    mask.renderOrder = 3;
    part.renderOrder = 4;
    part.add(mask);
  }
}

export function* assembleCar(VP, ghost = false, stripes = false, surfaces = {}) {
  // Three.js applies the depth material only to a scene. Draw the car shadow without the circuit.
  const g = ghost ? new THREE.Group() : new THREE.Scene();
  const body = new THREE.Group();
  g.rotation.order = 'YZX';
  g.add(body);
  const ghostMaterial = ghost ? ghostFinish() : null;
  const m = finishes(VP, ghostMaterial, stripes);
  if (!ghost && surfaces.rain) wetClearcoat(m.shell);
  if (!ghost) tireMotion(m.rubber, surfaces);
  const front = VP.a + VP.rw + .664;
  const tub = monocoque(body, VP, m, front-.177);
  undertray(body, VP, m);
  const wheelParts = wheelSet(g, VP, m);
  yield;
  const updateSuspension = suspension(body, VP, m, wheelParts.wheels, tub);
  updateSuspension?.();
  const updateChain = drive(body, VP, m);
  yield;
  frontWing(body, VP, m, front);
  rearWing(body, VP, m);
  const tsal = rollStructure(body, VP, m);
  batchParts(body);
  const details = [m.steel, m.fastener, m.cable, m.red, tsal.material];
  for (const part of body.children) if (details.includes(part.material)) part.castShadow = false;
  yield;
  const cockpit = buildCockpit(body, VP, ghostMaterial, surfaces);
  if (ghost) ghostDepth(g);
  else applyCarOcclusion(body, cockpit.driver, VP.id);
  const ride = ghost ? null : createRide(VP);
  return { g, body, ...wheelParts, updateSuspension, updateChain, ride, tsal, ghost, ghostMaterial, ...cockpit };
}

// A ghost and an in-race paint change need a complete model in the current frame.
export function makeCar(...args) {
  const parts = assembleCar(...args);
  let step;
  do step = parts.next(); while (!step.done);
  return step.value;
}

export function disposeCar(car, surfaces = {}) {
  disposeGroup(car.g, { sharedTextures: Object.values(surfaces) });
}

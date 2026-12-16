import * as THREE from 'three';
import { batchParts } from './graphics.js';
import { buildCockpit } from './cockpit.js';
import { bodySkin, skinBounds, tyreSkin, wingSkin, wingUv } from './livery.js';

export { LOOKS } from './livery.js';

const up = new THREE.Vector3(0, 1, 0);
const sides = [-1, 1];
const turn = 2 * Math.PI;
const point = xyz => new THREE.Vector3(...xyz);

function finishes(VP, ghost, stripes) {
  function finish(color, metalness, roughness, extra) {
    return ghost || new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  }
  return {
    ghost,
    shell: ghost || new THREE.MeshPhysicalMaterial({
      map: bodySkin(VP, stripes), metalness: .29, roughness: VP.look.rough,
      clearcoat: .56, clearcoatRoughness: .15, side: THREE.DoubleSide,
    }),
    foil: ghost || finish(0xffffff, .27, .29, { map: wingSkin(VP), side: THREE.DoubleSide }),
    rubber: ghost || finish(0xffffff, .03, .84, { map: tyreSkin(VP), envMapIntensity: .62 }),
    rim: finish(0x141619, .66, .23),
    steel: finish(0x888e99, .84, .29),
    fastener: finish(0xd4d4d0, .88, .23),
    carbon: finish(0x17181e, .31, .39),
    chassis: finish(0x111317, .52, .29),
    black: finish(0x0b0c0e, .1, .74, { envMapIntensity: .55 }),
    bronze: finish(0xd98d29, .69, .27),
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
  geometry.computeVertexNormals();
  return geometry;
}

// The profile runs from the inner rim to the outer rim, along the wheel axis.
// One extra column closes the circumference without a texture seam.
function lathe(profile, segments) {
  const xyz = [], uv = [], indices = [], n = profile.length;
  for (let i = 0; i <= segments; i++) {
    const s = Math.sin(turn * i / segments), c = Math.cos(turn * i / segments);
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
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let j = 0; j < n; j++) {
    const last = n * segments + j;
    a.fromBufferAttribute(normal, j).add(b.fromBufferAttribute(normal, last)).normalize();
    normal.setXYZ(j, a.x, a.y, a.z);
    normal.setXYZ(last, a.x, a.y, a.z);
  }
  return geometry;
}

// Each section gives the longitudinal position, half width, floor, and crown in meters.
// The cowl and the rear bulkhead stay in the same positions on all three cars.
function bodySections(VP, tip) {
  const sn3 = VP.id === 'sn3', sn5 = VP.id === 'sn5';
  const nose = sn3 ? [
    [.61, .267, .064, .614], [.85, .239, .073, .553], [1.09, .206, .088, .469],
    [1.28, .168, .114, .378], [tip - .051, .124, .171, .301], [tip - .015, .101, .198, .273],
    [tip, .071, .215, .249], [tip + .005, .001, .232, .233],
  ] : [
    [.61, .266, .064, .611], [.84, .232, .070, .539], [1.02, .20, .081, .455],
    [1.22, .165, .093, .350], [tip - .071, sn5 ? .107 : .121, .112, .258],
    [tip - .019, sn5 ? .072 : .096, .128, .221], [tip, sn5 ? .042 : .063, .149, .199],
    [tip + .007, .001, .171, .172],
  ];
  const stations = [
    [-.315, .265, .066, .501], [-.22, .307, .061, .518], [0, .313, .059, .545],
    [.19, .308, .058, .585], [.32, .296, .059, .628], [.4, .287, .060, .644], ...nose,
  ];
  // Shared knots keep the upper and lower edges of the shell in register.
  const crown = new THREE.CatmullRomCurve3(stations.map(([x,w,,y]) => new THREE.Vector3(x,w,y)));
  const floor = new THREE.CatmullRomCurve3(stations.map(([x,w,y]) => new THREE.Vector3(x,w,y)));
  const sections = [];
  const samples = 3 * (stations.length - 1);
  for (let i = 0; i <= samples; i++) {
    const p = crown.getPoint(i / samples);
    sections.push([p.x, p.y, floor.getPoint(i / samples).z, p.z]);
  }
  return sections;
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
  const sections = bodySections(VP, tip);
  const rim = 7;
  const coords = profile.slice(1).reverse().map(([w,y,d]) => [-w,y,-d]).concat(profile);
  const center = profile.length - 1, n = coords.length;
  const xyz = [], uv = [], indices = [], edge = [];
  for (const [i, [x, w, low, high]] of sections.entries()) {
    for (const [j, [z, y, dist]] of coords.entries()) {
      const h = low + (high - low) * y;
      xyz.push(x, h, w * z);
      uv.push((x - skinBounds.tail) / skinBounds.length, .5 - dist / (2 * skinBounds.half));
      if (i < 16 && j === center + rim) edge.push([x, h, w * z]);
      if (i === sections.length - 1 || j === n - 1) continue;
      if (i < 15 && j >= center - rim && j < center + rim) continue;
      const k = i * n + j;
      indices.push(k, k + 1, k + n, k + n, k + 1, k + n + 1);
    }
  }
  mesh(parent, surface(xyz, uv, indices), m.shell);
  // The hood opening and the firewall close the tub behind the steering column.
  for (const i of [0, 15]) {
    const [x, w, low, high] = sections[i];
    const ring = i === 0 ? [...coords.slice(0, center - rim + 1), ...coords.slice(center + rim)] : coords;
    const face = new THREE.ShapeGeometry(new THREE.Shape(ring.map(([z, y]) =>
      new THREE.Vector2(-w * z, low + (high - low) * y))));
    face.rotateY(i ? -Math.PI / 2 : Math.PI / 2);
    mesh(parent, face, m.black, [x, 0, 0]);
  }
  if (m.ghost) return;
  for (const s of sides) {
    hose(parent, m.carbon, edge.map(([x,y,z]) => [x, y, z * s]), .009, 15);
    rod(parent, m.chassis, [-.31, .421, .232*s], [.404, .531, .24*s], .014);
    rod(parent, m.chassis, [-.31, .12, .232*s], [.404, .531, .24*s], .012);
  }
  const lip = profile.slice(0, rim + 1).map(([z, y]) => [.401, .06 + .584 * y, .287 * z]);
  hose(parent, m.carbon, lip.slice(1).reverse().map(([x,y,z]) => [x,y,-z]).concat(lip), .007, 22);
}

function buildWheel(VP, m) {
  const spin = new THREE.Group();
  const r = VP.rw, rim = VP.rim, h = VP.id === 'sn3' ? .091 : .097;
  const shoulder = [
    [r, 0, .50], [r - .0004, .56 * h, .668], [r - .0015, .742 * h, .719],
    [r - .0036, .851 * h, .746], [r - .0074, .935 * h, .771], [r - .014, .976 * h, .788],
    [r - .024, h, .81], [rim + .028, h * 1.013, .883], [rim + .014, .986 * h, .93],
    [rim + .007, .933 * h, .963], [rim - .003, .895 * h, 1],
  ];
  if (m.ghost) {
    mesh(spin, lathe([[rim,-h], [r-.01,-h], [r,-h*.8], [r,h*.8], [r-.01,h], [rim,h]], 24), m.ghost);
    rod(spin, m.ghost, [0,0,-h*.88], [0,0,h*.88], rim, 24);
    batchParts(spin);
    return spin;
  }
  const bead = h * .895, outer = h * .94;
  const inside = shoulder.slice(1).reverse().map(([radius,z,v]) => [radius,-z,1-v]);
  mesh(spin, lathe(inside.concat(shoulder), 56), m.rubber);
  const barrel = [
    [rim-.009, -outer], [rim+.004,-outer], [rim+.008,-bead], [rim+.005,-bead+.004],
    [rim-.001,bead-.004], [rim+.007,bead], [rim+.008,outer-.002], [rim+.006,outer],
    [rim-.002,outer], [rim-.006,outer-.004], [rim-.008,outer-.015],
    [rim-.012,outer-.026], [rim-.012,-bead+.014], [rim-.009,-outer],
  ];
  mesh(spin, lathe(barrel, 48), m.rim);
  const face = outer - .015;
  // The split spokes flare to the barrel and leave clearance for the brake caliper.
  const spokes = VP.id === 'sn3' ? 7 : 8;
  for (let i = 0; i < spokes; i++) {
    const angle = i * turn / spokes;
    const part = plate(spin, m.rim, [
      [-.013,.033], [-.010,.058], [-.032,rim-.014], [-.037,rim-.009],
      [-.017,rim-.01], [0,.072], [.017,rim-.01], [.037,rim-.009],
      [.032,rim-.014], [.010,.058], [.013,.033],
    ], face - .011, .014, .0014);
    part.rotation.z = angle;
  }
  rod(spin, m.rim, [0,0,-.031], [0,0,face-.002], .046, 24);
  rod(spin, m.steel, [0,0,face-.004], [0,0,face+.005], .024, 22);
  rod(spin, m.rim, [0,0,face+.005], [0,0,face+.007], .019, 8);
  rod(spin, m.steel, [0,0,face+.007], [0,0,face+.009], .012, 16);
  for (let i = 0; i < 4; i++) {
    const x = .034 * Math.cos(i * turn / 4), y = .034 * Math.sin(i * turn / 4);
    rod(spin, m.steel, [x,y,face-.003], [x,y,face+.006], .007, 6);
    rod(spin, m.rim, [x,y,face+.006], [x,y,face+.008], .0035, 6);
  }
  const radius = Math.min(.104, rim - .035);
  mesh(spin, lathe([[.062,-.026], [radius,-.026], [radius,-.019], [.062,-.019], [.062,-.026]], 36), m.steel);
  for (let i = 0; i < 6; i++) {
    const spoke = box(spin, m.rim, [.018,.067,.01], [0,0,-.023]);
    spoke.rotation.z = i * turn / 6;
    spoke.translateY(.038);
  }
  batchParts(spin);
  return spin;
}

function wheels(g, VP, m) {
  const wheel = buildWheel(VP, m), stations = [];
  for (const x of [VP.a, -VP.b]) {
    for (const s of sides) {
      const steer = new THREE.Group(), spin = wheel.clone();
      steer.position.set(x, VP.rw, s * VP.tw / 2);
      spin.scale.set(s, 1, s);
      steer.add(spin);
      g.add(steer);
      if (!m.ghost) {
        const bj = .71 * VP.rim;
        box(steer, m.chassis, [.044, 2 * bj + .022, .035], [0,0,-s*.069]);
        rod(steer, m.chassis, [0,0,-s*.09], [0,0,-s*.03], .037, 14);
        const radius = Math.min(.104, VP.rim - .035);
        const caliper = box(steer, m.bronze, [.026,.063,.038], [-radius*.89, .022, -s*.025]);
        caliper.rotation.z = -.23;
        batchParts(steer);
      }
      stations.push({ steer, spin });
    }
  }
  return stations;
}

// A cosine distribution puts more samples at the nose of each inverted airfoil.
// The two surfaces meet at the leading and trailing edges. The upper flaps have an open center.
function foil(parent, m, panel, leading, trailing, halfSpan, gap = 0) {
  const front = panel.startsWith('front');
  const dx = leading[0] - trailing[0], dy = trailing[1] - leading[1];
  const chord = Math.hypot(dx, dy), samples = m.ghost ? 7 : 16;
  const spans = gap ? [[-halfSpan, -gap], [gap, halfSpan]] : [[-halfSpan, halfSpan]];
  const xyz = [], uv = [], indices = [];
  for (const [start, end] of spans) {
    for (const side of sides) {
      const rearFace = panel === 'rearUpper' && side < 0;
      const tex = rearFace ? 'rearFace' : panel;
      const stations = front ? [start, start+.03, start+.08, end-.08, end-.03, end] : [start, end];
      for (let i = 0; i <= samples; i++) {
        const t = .5 * (1 - Math.cos(i * Math.PI / samples));
        const thickness = .59 * (.2969 * Math.sqrt(t) - .126*t - .3516*t*t + .2843*t**3 - .1036*t**4);
        const offset = -.065 * (4*t*(1-t)) + side * thickness;
        for (const [j, z] of stations.entries()) {
          const edge = Math.min(z - start, end - z);
          const upturn = front && edge < .08 ? .013 * (1 - edge / .08) ** 2 : 0;
          const u = .5 + (front ? -z : z) / (2 * halfSpan);
          const k = xyz.length / 3, next = k + stations.length;
          xyz.push(leading[0] - dx*t + offset*dy, leading[1] + dy*t + offset*dx + upturn, z);
          uv.push(...wingUv(tex, u, 1 - t));
          if (i === samples || j === stations.length - 1) continue;
          if (side > 0) indices.push(k, next, k+1, next, next+1, k+1);
          else indices.push(k, k+1, next, next, k+1, next+1);
        }
      }
    }
    if (gap && !m.ghost) {
      const inner = Math.sign(end) * gap;
      const high = trailing[1] + .014;
      const shape = [[leading[0]+.001,leading[1]+.014], [trailing[0], high],
        [trailing[0], high-.008], [leading[0]-.37*dx, leading[1]+.37*dy-.092*chord]];
      plate(parent, m.carbon, shape, inner, .004);
    }
  }
  mesh(parent, surface(xyz, uv, indices), m.foil);
}

function endplates(parent, m, panel, x, y, dx, dy, span, outline, bolts) {
  const shape = outline.map(([u,v]) => [x - dx*u, y - dy*v]);
  for (const side of sides) {
    plate(parent, m.carbon, shape, side * span, .006);
    if (m.ghost) continue;
    const face = new THREE.ShapeGeometry(new THREE.Shape(shape.map(p => new THREE.Vector2(...p))));
    const { position, uv } = face.attributes;
    const name = panel + (side < 0 ? 'Left' : 'Right');
    for (let i = 0; i < position.count; i++) {
      uv.setXY(i, ...wingUv(name, (x - position.getX(i)) / dx, (y - position.getY(i)) / dy));
    }
    mesh(parent, face, m.foil, [0, 0, side * (span + .0044)]);
    for (const [u,v] of bolts) {
      const a = x - dx*u, b = y - dy*v;
      rod(parent, m.fastener, [a,b,side*(span+.004)], [a,b,side*(span+.006)], .004, 8);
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
    [[.073,.79],[.27,.81],[.626,.72],[.771,.64],[.829,.29],[.936,.19]]);
  for (const s of sides) {
    box(parent, m.carbon, [length+.012, .006, .036], [x+.014-length/2,.043,(span+.009)*s]);
    const outer = [x-.128, .079, s*.211], inner = [x-.378,.089,s*.22], upper = [x-.438,.294,s*.191];
    const middle = [x-.385,.192,s*.207];
    for (const [a,b] of [[outer,inner], [outer,middle], [inner,middle], [middle,upper], [inner,upper]]) {
      rod(parent, m.bronze, a, b, sn3 ? .0048 : .006);
    }
    if (m.ghost) continue;
    for (const [a,b,z] of [outer,inner,middle,upper]) {
      rod(parent, m.fastener, [a,b,z-.007], [a,b,z+.007], .006, 6);
    }
    rod(parent, m.chassis, [x-.139,.076,.13*s], [x-.337,.166,.13*s], .008);
    for (let i = 0; i < 3; i++) {
      rod(parent, m.fastener, [x-.072,.068,s*(.25+.178*i)], [x-.072,.079,s*(.25+.178*i)], .005, 8);
    }
  }
}

function rearWing(parent, VP, m) {
  const sn3 = VP.id === 'sn3', sn5 = VP.id === 'sn5';
  const lead = -VP.b + .115, trailing = -VP.b - VP.rw - .235;
  const chord = lead - trailing, span = sn5 ? .505 : .493;
  const h = sn3 ? 1.15 : sn5 ? 1.116 : 1.138;
  const base = sn3 ? .754 : .729;
  foil(parent, m, 'rearMain', [lead,base], [lead-chord*.61,base+.075], span);
  foil(parent, m, 'rearMiddle', [lead-chord*.534,base+.082], [lead-chord*.826,h-.182], span);
  foil(parent, m, 'rearUpper', [lead-chord*.773,h-.175], [trailing,h-.014], span);
  const outline = sn3
    ? [[0,.232],[.022,.167],[.102,.102],[.45,.036],[.82,0],[.994,0],[1,.649],
      [.974,.754],[.919,.851],[.847,.916],[.727,.955],[.074,1],[.018,.965],[0,.908]]
    : [[0,.196],[.033,.108],[.145,.059],[.523,.009],[.966,0],[1,.032],[.997,.936],
      [.973,.969],[.917,1],[.147,.989],[.032,.944],[0,.893]];
  endplates(parent, m, 'rear', lead+.026, h, chord+.043, h-(sn3 ? .664 : .649), span, outline,
    [[.066,.827],[.235,.846],[.55,.751],[.616,.66],[.781,.487],[.835,.347],[.947,.128]]);
  const truss = sn3 ? m.bronze : m.chassis;
  for (const s of sides) {
    const mount = [-VP.b,base-.021,.208*s], rear = [lead-.24,base-.001,.208*s];
    const frame = [-VP.b-.092,.424,.192*s], brace = [-.532,.485,.206*s];
    rod(parent, truss, frame, mount, .009);
    rod(parent, truss, frame, rear, .009);
    rod(parent, truss, brace, mount, .009);
    rod(parent, truss, mount, rear, .008);
    if (m.ghost) continue;
    const cantilever = [-.535,.892,.126*s];
    rod(parent, m.bronze, cantilever, [lead-.045,base+.01,.274*s], .005);
    rod(parent, m.bronze, cantilever, [lead-.165,base+.017,.231*s], .005);
    rod(parent, m.bronze, cantilever, [-.397,.966,.133*s], .005);
    rod(parent, m.bronze, cantilever, [-.535,.892,0], .0045);
    for (const [x,y,z] of [mount,rear,frame,cantilever]) {
      rod(parent, m.steel, [x,y,z-.014], [x,y,z+.014], .007, 6);
    }
  }
}

function rollStructure(parent, VP, m) {
  const hoop = [
    [-.299,.132,.237], [-.304,.457,.244], [-.319,.652,.213],
    [-.356,.952,.142], [-.363,1.052,.113], [-.37,1.109,.066],
  ];
  hose(parent, m.chassis, hoop.concat([[-.371,1.129,0]], hoop.slice().reverse()
    .map(([x,y,z]) => [x,y,-z])), .016, 32, 10);
  const axle = -VP.b;
  for (const s of sides) {
    const low = [-.318,.103,.229*s], high = [-.306,.46,.238*s];
    const lower = [axle-.112,.119,.176*s], upper = [axle-.112,.416,.179*s];
    const upright = [axle+.116,.459,.199*s];
    rod(parent, m.chassis, [-.365,1.028,.123*s], upper, .0125);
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
    rod(parent, m.bronze, [axle+.016,.408,.181*s], lower, .009);
    rod(parent, m.chassis, upper, [axle-.112,.119,-.176*s], .008);
    box(parent, m.black, [.068,.085,.032], [-.355,.521,.246*s]);
    rod(parent, m.red, [-.348,.543,.239*s], [-.348,.543,.272*s], .019, 12);
    hose(parent, m.black, [[-.348,.501,.241*s],[-.45,.457,.261*s],[-.581,.412,.256*s],[-.64,.258,.193*s]], .006);
  }
  for (const y of [.12,.416]) rod(parent, m.chassis, [axle-.112,y,-.178], [axle-.112,y,.178], .012);
  rod(parent, m.chassis, [-.354,.891,-.162], [-.354,.891,.162], .013);
  const lens = m.ghost || new THREE.MeshStandardMaterial({ color: 0x9b1009, roughness: .26,
    metalness: .09, emissive: 0xff1804, emissiveIntensity: 2 });
  box(parent, m.black, [.068,.064,.118], [-.382,1.072,0]);
  const tsal = box(parent, lens, [.007,.039,.095], [-.419,1.072,0]);
  tsal.userData.moving = true;
  if (!m.ghost) {
    box(parent, m.chassis, [.048,.033,.044], [-.37,1.119,0]);
    box(parent, m.chassis, [.061,.045,.067], [-.37,1.152,0]);
    rod(parent, m.black, [-.346,1.151,.011], [-.323,1.151,.011], .016, 12);
    rod(parent, m.steel, [-.324,1.151,.011], [-.321,1.151,.011], .011, 12);
    for (let i = -2; i <= 2; i++) box(parent, m.red, [.003,.04,.0018], [-.423,1.072,i*.018]);
    hose(parent, m.black, [[-.412,1.056,.03],[-.437,.99,.087],[-.379,.925,.148],[-.38,.76,.178],[-.367,.56,.204]], .004);
  }
  return tsal;
}

function undertray(parent, VP, m) {
  const sn3 = VP.id === 'sn3';
  const half = sn3 ? .294 : VP.id === 'sn4' ? .422 : .466;
  const rear = -VP.b - VP.rw - (sn3 ? .052 : .126);
  box(parent, m.carbon, [.986,.014,2*half], [-.067,.058,0]);
  const shape = [[-.417,.061], [-.73,.068], [rear,.143], [rear,.128], [-.73,.053], [-.417,.046]];
  plate(parent, m.carbon, shape, 0, .755);
  if (m.ghost) return;
  for (const s of sides) {
    for (const z of [.083,.236,.362]) {
      plate(parent, m.carbon, [[-.624,.059], [rear,.14], [rear,.041], [-.893,.039]], z*s, .005);
    }
    if (!sn3) {
      plate(parent, m.carbon, [[.41,.062], [.31,.104], [-.293,.112], [-.537,.211], [-.554,.062]],
        s*(half-.008), .009);
      const xyz = [.412,.064,.281*s, .412,.066,half*s, -.538,.082,half*s, -.538,.081,.277*s];
      const uv = [[0,0],[0,1],[1,1],[1,0]].flatMap(([u,v]) => wingUv('floor', u, v));
      mesh(parent, surface(xyz, uv, [0,1,2,0,2,3]), m.foil);
    }
  }
}

function damper(parent, m, lower, upper) {
  const axis = point(upper).sub(point(lower)), length = axis.length();
  const at = t => point(lower).addScaledVector(axis, t).toArray();
  rod(parent, m.fastener, lower, upper, .009);
  rod(parent, m.chassis, at(.43), upper, .018, 12);
  rod(parent, m.bronze, at(.7), at(.83), .020, 12);
  for (const t of [.2,.8]) {
    rod(parent, m.steel, at(t-.023), at(t+.023), .031, 12);
    rod(parent, m.chassis, at(t-.01), at(t+.012), .032, 12);
  }
  const coil = new THREE.Curve();
  coil.getPoint = (t, dest = new THREE.Vector3()) =>
    dest.set(.026*Math.cos(6*turn*t), (.22+.56*t)*length, .026*Math.sin(6*turn*t));
  const spring = mesh(parent, new THREE.TubeGeometry(coil, 54, .0048, 5), m.chassis, lower);
  spring.quaternion.setFromUnitVectors(up, axis.normalize());
  for (const [x,y,z] of [upper,lower]) rod(parent, m.fastener, [x-.021,y,z], [x+.021,y,z], .009, 6);
}

function suspension(parent, VP, m) {
  const r = VP.rw, joint = .71 * VP.rim;
  for (const x of [VP.a, -VP.b]) {
    const front = x > 0;
    for (const side of sides) {
      const hubZ = (VP.tw/2 - .07) * side;
      const low = [x,r-joint,hubZ], high = [x,r+joint,hubZ];
      for (const [end, sign] of [[low,-1],[high,1]]) {
        for (const dir of sides) {
          const mount = [x + dir*(front ? .201 : .136), end[1] - sign*.013, side*(front ? .196 : .178)];
          rod(parent, m.chassis, mount, end, .009);
          if (m.ghost) continue;
          const to = point(end).lerp(point(mount), .118).toArray();
          rod(parent, m.steel, to, end, .010, 6);
        }
        if (!m.ghost) {
          rod(parent, m.bronze, [x,end[1]-.013,hubZ], [x,end[1]+.013,hubZ], .017);
          rod(parent, m.fastener, [x,end[1]-.019,hubZ], [x,end[1]+.019,hubZ], .008, 6);
        }
      }
      if (m.ghost) continue;
      const toe = x + (front ? .069 : -.074);
      rod(parent, m.chassis, [toe,r,.166*side], [toe,r+.013,hubZ], .0075);
      rod(parent, m.steel, [toe,r+.013,hubZ], [x,r,hubZ], .011);
      const bottom = [x,r-joint+.012,hubZ-.041*side];
      if (front && VP.id === 'sn5') {
        const top = [x-.117,.538,.257*side];
        damper(parent, m, bottom, top);
        rod(parent, m.steel, top, [x-.117,.537,.196*side], .017);
        rod(parent, m.steel, [x-.124,.486,.301*side], [x-.068,.435,.344*side], .016, 10);
        hose(parent, m.black, [top,[x-.072,.537,.294*side],[x-.124,.486,.301*side]], .004, 6);
      } else {
        const z = side * (front ? .278 : .221);
        const rocker = [x-.036,front ? r+.146 : .429,z];
        const hinge = [x-.09,rocker[1]-.031,z];
        rod(parent, m.chassis, bottom, rocker, .008);
        rod(parent, m.chassis, rocker, hinge, .019);
        rod(parent, m.fastener, rocker, [x-.036,rocker[1],.157*side], .012);
        damper(parent, m, [x-.13,front ? .126 : .143,z+.063*side], hinge);
      }
      hose(parent, m.black, [[x-.03,r+.027,hubZ],[x-.108,r+joint,.451*side],
        [x-.147,r+joint+.01,.31*side],[x-.141,r+.063,.186*side]], .0039, 9, 5);
    }
  }
}

function chain(parent, VP, m, motor) {
  const axle = [-VP.b, VP.rw], z = .126;
  const radius = VP.id === 'sn3' ? .127 : .107;
  const pinion = radius / VP.G;
  // The outer tangents connect two different pitch circles.
  const dx = motor[0]-axle[0], dy = motor[1]-axle[1];
  const angle = Math.atan2(dy, dx), arc = Math.acos((radius-pinion) / Math.hypot(dx,dy));
  const path = [];
  function wrap([x,y], r, start, end, steps) {
    for (let i = 0; i <= steps; i++) {
      const a = start + (end-start)*i/steps;
      path.push(new THREE.Vector3(x+r*Math.cos(a),y+r*Math.sin(a),z));
    }
  }
  wrap(axle, radius, angle+arc, angle+turn-arc, 24);
  wrap(motor, pinion, angle-arc, angle+arc, 8);
  const loop = new THREE.CurvePath();
  for (let i = 0; i < path.length; i++) loop.add(new THREE.LineCurve3(path[i], path[(i+1)%path.length]));
  const links = loop.getSpacedPoints(Math.round(loop.getLength()/.01587));
  for (let i = 0; i < links.length - 1; i++) {
    const a = links[i], b = links[i+1];
    const link = box(parent, m.steel, [a.distanceTo(b)+.001, .012, .015], a.clone().lerp(b,.5).toArray());
    link.rotation.z = Math.atan2(b.y-a.y,b.x-a.x);
    rod(parent, m.fastener, [a.x,a.y,z-.009], [a.x,a.y,z+.009], .0032, 5);
  }
  mesh(parent, lathe([[radius-.02,-.006], [radius,-.006], [radius,.006],
    [radius-.02,.006], [radius-.02,-.006]], 36), m.chassis, [...axle,z]);
  for (let i = 0; i < 10; i++) {
    const a = turn*i/10, center = radius*.59;
    const spoke = box(parent, m.chassis, [.65*radius,.014,.012],
      [axle[0]+center*Math.cos(a),axle[1]+center*Math.sin(a),z]);
    spoke.rotation.z = a;
    const x = axle[0]+.052*Math.cos(a), y = axle[1]+.052*Math.sin(a);
    rod(parent, m.fastener, [x,y,z-.009], [x,y,z+.009], .005, 6);
  }
  rod(parent, m.steel, [...motor,.042], [...motor,z+.01], pinion, 16);
  // The chain guard covers the exposed rear arc.
  const guard = new THREE.CylinderGeometry(radius+.019, radius+.019, .049, 22, 1, true, .085, Math.PI*.93);
  guard.rotateX(Math.PI/2).rotateZ(Math.PI);
  mesh(parent, guard, m.steel, [...axle,z]);
}

function drive(parent, VP, m) {
  const x = -VP.b, y = VP.rw, motor = [x+.226,.268];
  box(parent, m.black, [.217,.302,.393], [-.422,.255,0]);
  box(parent, m.carbon, [.224,.094,.356], [-.48,.451,0]);
  rod(parent, m.steel, [...motor,-.099], [...motor,.048], .114, 24);
  rod(parent, m.chassis, [x,y,-.126], [x,y,.13], .061, 16);
  if (m.ghost) return;
  chain(parent, VP, m, motor);
  for (let k = 0; k < 6; k++) {
    const z = -.091 + .019*k;
    rod(parent, m.chassis, [...motor,z], [...motor,z+.009], .117, 20);
    box(parent, m.steel, [.162,.009,.005], [-.48,.5,z]);
  }
  for (const s of sides) {
    // The inner and outer joints sit inside rubber bellows.
    const z = VP.tw / 2;
    rod(parent, m.chassis, [x,y,.115*s], [x,y,(z-.041)*s], .013, 10);
    const boot = [[.047,0],[.049,.014],[.046,.021],[.027,.029],[.041,.038],[.04,.044],
      [.022,.055],[.032,.06],[.032,.067],[.017,.079],[.017,.089]];
    for (const [offset, direction] of [[.209,1],[z-.107,-1]]) {
      mesh(parent, lathe(boot, 14), m.black, [x,y,offset*s]).scale.z = direction*s;
      rod(parent, m.steel, [x,y,offset*s], [x,y,(offset+.009*direction)*s], .05, 14);
      rod(parent, m.steel, [x,y,(offset+.079*direction)*s], [x,y,(offset+.087*direction)*s], .019, 10);
    }
    rod(parent, m.steel, [x,y,.105*s], [x,y,.21*s], .044, 16);
    rod(parent, m.bronze, [x,y,.152*s], [x,y,.17*s], .061, 20);
    rod(parent, m.chassis, [x,y,.171*s], [x,y,.174*s], .05, 20);
    for (const a of [[x+.056,.424,.165*s],[x+.062,.115,.165*s]]) {
      rod(parent, m.bronze, a, [x-.045,y,.165*s], .009);
      rod(parent, m.bronze, a, [x+.045,y,.165*s], .01);
      rod(parent, m.steel, a, [a[0],a[1],.207*s], .008, 6);
    }
    const cable = [[-.399,.48,.157*s],[-.476,.527,.212*s],[-.589,.459,.212*s],
      [motor[0]-.045,.388,.105*s],[motor[0],.32,.038*s]];
    hose(parent, m.cable, cable, .011, 14, 7);
    hose(parent, m.black, [[-.41,.397,.2*s],[-.493,.375,.229*s],[-.543,.286,.221*s],
      [motor[0]-.105,.234,.17*s],[x,.35,.164*s]], .007);
    rod(parent, m.chassis, cable[0], point(cable[0]).lerp(point(cable[1]), .39).toArray(), .019);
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
}

export function makeCar(VP, ghost = false, stripes = false) {
  const g = new THREE.Group(), body = new THREE.Group();
  g.rotation.order = 'YZX';
  g.add(body);
  const ghostMaterial = ghost ? new THREE.MeshBasicMaterial({
    color: 0x86b0e8, transparent: true, opacity: .27, depthWrite: false,
  }) : null;
  const m = finishes(VP, ghostMaterial, stripes);
  const front = VP.a + VP.rw + .664;
  monocoque(body, VP, m, front-.177);
  undertray(body, VP, m);
  suspension(body, VP, m);
  drive(body, VP, m);
  frontWing(body, VP, m, front);
  rearWing(body, VP, m);
  const tsal = rollStructure(body, VP, m);
  batchParts(body);
  const cockpit = buildCockpit(body, VP, ghostMaterial);
  return { g, body, wheels: wheels(g, VP, m), tsal, ghost, ...cockpit };
}

export function disposeCar(car) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  car.g.traverse(part => {
    if (part.geometry) geometries.add(part.geometry);
    if (part.material) materials.add(part.material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value?.isTexture) textures.add(value);
    }
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
  for (const geometry of geometries) geometry.dispose();
}

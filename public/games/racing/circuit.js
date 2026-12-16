import * as THREE from 'three';
import { canvasTex, randomSequence } from './graphics.js';

const clamp = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;

const kerbColors = {
  ridge: ['#cc2634', '#eeeae1'],
  michigan: ['#e85d1e', '#fcfbf7'],
  spa: ['#d82333', '#f7c734'],
  monza: ['#c92930', '#f4f1e5', '#14805b', '#f4f1e5'],
  donington: ['#d11f26', '#eeeee5'],
};

// Build the ground in the same coordinates as the centerline. Positive distance is to the left.
export function terrainQueries(track, trackId) {
  const { X, Y, H, N, TX, TY, NX, NY } = track;
  const cell = 40, cells = new Map();
  const key = (x, y) => x * 8192 + y;
  for (let i = 0; i < N; i += 2) {
    const id = key(Math.floor(X[i] / cell), Math.floor(Y[i] / cell));
    if (!cells.has(id)) cells.set(id, []);
    cells.get(id).push(i);
  }

  function nearest(x, y) {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    let distance = Infinity, index = -1;
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
      const bucket = cells.get(key(cx + dx, cy + dy));
      if (!bucket) continue;
      for (const i of bucket) {
        const d = (x - X[i]) ** 2 + (y - Y[i]) ** 2;
        if (d < distance) { distance = d; index = i; }
      }
    }
    return { d: Math.sqrt(distance), h: index < 0 ? 0 : H[index], index };
  }

  const relief = { ridge: .66, michigan: .035, monza: .32, donington: .51, spa: 1.21 }[trackId];
  function height(x, y, near = nearest(x, y)) {
    const r = Math.hypot(x, y), angle = Math.atan2(y, x);
    const foothills = 9 * Math.sin(.015 * x + 1.3) * Math.cos(.018 * y) + 5 * Math.sin(.039 * x - .023 * y);
    const peaks = 12 + 6 * Math.sin(angle * 5 + 1) + 5 * Math.sin(angle * 13) + 2 * Math.sin(angle * 29);
    const hills = relief * (12 + foothills + smooth(r, 360, 585) * peaks);
    return mix(near.h - .26, hills, smooth(near.d, 18, 79));
  }

  function at(k, d, h = 0) {
    k = (k % N + N) % N;
    return { x: X[k] + NX[k] * d, y: Y[k] + NY[k] * d, h: H[k] + h, yaw: Math.atan2(TY[k], TX[k]), k };
  }
  return { nearest, height, at };
}

function ground(scene, surfaces, land) {
  const geometry = new THREE.PlaneGeometry(1520, 1520, 144, 144);
  geometry.rotateX(-Math.PI / 2);
  const { position, uv } = geometry.attributes;
  const colors = [], tint = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = -position.getZ(i), n = land.nearest(x, y);
    // The verge ribbon covers the coarse terrain mesh on the slopes.
    position.setY(i, land.height(x, y, n) - 1.5 * (1 - smooth(n.d, 14, 32)));
    uv.setXY(i, x / 4, y / 4);
    const patch = .5 + .25 * Math.sin(x * .072 + Math.cos(y * .05) * 2) + .25 * Math.sin(y * .14 - .5);
    tint.setRGB(.87 + 1.02 * patch, .71 + .50 * patch, 1.11 + .68 * patch);
    colors.push(tint.r, tint.g, tint.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: surfaces.grass, vertexColors: true }));
  mesh.receiveShadow = true;
  scene.add(mesh);
}

// All cross sections share the same sample points. This prevents cracks on the tightest turns.
function strip() {
  const positions = [], uvs = [], colors = [], indices = [];
  function point(track, i, width, height, u, v, color) {
    positions.push(track.X[i] + width * track.NX[i], track.H[i] + height, -(track.Y[i] + width * track.NY[i]));
    uvs.push(u, v);
    if (color) colors.push(color.r, color.g, color.b);
  }
  function connect(count, side = 1) {
    const base = positions.length / 3 - 2 * count;
    for (let j = 0; j < count - 1; j++) {
      const a = base + j, b = a + count;
      if (side > 0) indices.push(a, a + 1, b, a + 1, b + 1, b);
      else indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  function geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    if (colors.length) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }
  return { point, connect, geometry };
}

function asphaltMaterial(surfaces, width, length, gridLength) {
  // The first UV coordinate is the lateral distance in meters. The second is the lap distance.
  const tile = Math.round(length / 3.7) / length;
  surfaces.asphalt.repeat.set(tile, tile);
  surfaces.normal.repeat.set(tile, tile);
  const material = new THREE.MeshStandardMaterial({
    map: surfaces.asphalt, normalMap: surfaces.normal, normalScale: new THREE.Vector2(1.4, 1.4), roughness: .72,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.width = { value: width };
    shader.uniforms.lapLength = { value: length };
    shader.uniforms.gridLength = { value: gridLength };
    shader.vertexShader = 'attribute float groove; varying vec3 road;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n road = vec3(uv, groove);'
    );
    shader.fragmentShader = `
      varying vec3 road;
      uniform float width, lapLength, gridLength;
      float paint(float d, float size, float filterWidth) {
        return 1. - smoothstep(size - filterWidth, size + filterWidth, abs(d));
      }
    ` + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      float x = road.x, s = road.y, before = lapLength - s;
      vec2 aa = max(fwidth(road.xy) * .65, vec2(.001));
      float grit = diffuseColor.g * 15.5;
      float mottling = texture2D(map, vMapUv * .22).g * 15.5;
      float wheel = abs(road.z + .085 * sin(s * .18));
      float rubber = .36 * paint(wheel, 1.43, .95) + .48 * paint(wheel - .63, .22, .28);
      float striation = texture2D(map, vec2(road.z * .32, s * .012)).r * 16.;
      float tread = clamp(rubber * striation, 0., 1.);
      float margin = width - abs(x);
      diffuseColor.rgb *= vec3(.92,.97,1.055) * (.67 + .39 * mottling) * (1. - .51 * tread);
      diffuseColor.rgb *= .65 + .35 * smoothstep(.0, .28, margin);
      float line = paint(margin - .205, .078, aa.x);
      float start = min(s, before);
      if (start < 1.2) {
        float checker = mod(floor(x / .32) + floor((s < before ? s : -before) / .32), 2.);
        float checks = paint(start, .64, aa.y);
        diffuseColor.rgb *= 1. - .74 * checks;
        line = max(line, max(checker * checks, paint(start - .73, .041, aa.y)));
      }
      // Alternating two-car grid slots. Fade the paint at the edges and let the grain show through.
      if (before > 1. && before < gridLength && margin > .38) {
        float u = abs(x) - width * .46;
        float v = mod(before + (x < 0. ? 4. : 0.), 8.) - 4.;
        float front = paint(v, .045, aa.y) * paint(u, .99, aa.x);
        float sides = paint(abs(u) - .94, .042, aa.x) * paint(v - .4, .405, aa.y);
        float rear = paint(v - 2.85, .036, aa.y) * paint(u, .29, aa.x);
        line = max(line, max(max(front, sides), rear));
      }
      float coverage = line * clamp(.80 + (grit - .9) * .7, .1, .99);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.69,.68,.61), coverage);
    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor = clamp(.70 - .20 * tread + .19 * (mottling - 1.) + .08 * line, .39, .88);
    `);
  };
  return material;
}

// Use the same contact shading on all surfaces. The fields use the actual axle positions and track width.
function receiveContact(material, contact) {
  const prepare = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prepare.call(material, shader, renderer);
    shader.uniforms.carPose = { value: contact.pose };
    shader.uniforms.axles = { value: contact.axles };
    shader.vertexShader = 'uniform vec4 carPose; varying vec2 beneath;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', `
        #include <begin_vertex>
        vec2 toCar = position.xz - carPose.xy;
        beneath = vec2(dot(toCar, carPose.zw), dot(toCar, vec2(-carPose.w, carPose.z)));
      `);
    shader.fragmentShader = 'uniform vec3 axles; varying vec2 beneath;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
        if (abs(beneath.x) < 2.3 && abs(beneath.y) < 1.21) {
          vec2 p = vec2(beneath.x, abs(beneath.y));
          float hub = min(abs(p.x - axles.x), abs(p.x + axles.y));
          vec2 wheel = vec2(hub, abs(p.y - axles.z));
          float distanceToTire = length(wheel * vec2(.83, 1.));
          float middle = (axles.x - axles.y) * .5;
          vec2 body = max(vec2(0.), abs(p - vec2(middle, 0.)) - vec2(.82, .17));
          float floorShade = 1. - smoothstep(.025, .58, length(body));
          vec2 wing = max(vec2(0.), abs(p - vec2(axles.x + .42, 0.)) - vec2(.1, .51));
          floorShade = max(floorShade, .63 * (1. - smoothstep(0., .39, length(wing))));
          float tireShade = .60 * (1. - smoothstep(.04, .39, distanceToTire)) + .38 * (1. - smoothstep(.066, .16, distanceToTire));
          outgoingLight *= (1. - .88 * floorShade) * (1. - tireShade);
        }
        #include <opaque_fragment>
      `);
  };
  return material;
}

function pavement({ scene, track: t, halfWidth, line, surfaces, contact }) {
  const road = strip(), groove = [];
  for (let k = 0; k <= t.N; k++) {
    const i = k % t.N;
    for (const d of [halfWidth, -halfWidth]) {
      road.point(t, i, d, .02, d, k * t.ds);
      groove.push(d - line.n[i]);
    }
    if (k) road.connect(2);
  }
  const geometry = road.geometry();
  geometry.setAttribute('groove', new THREE.Float32BufferAttribute(groove, 1));
  const asphalt = asphaltMaterial(surfaces, halfWidth, t.L, -t.gridK * t.ds + 3);
  const mesh = new THREE.Mesh(geometry, receiveContact(asphalt, contact));
  mesh.name = 'Asphalt';
  mesh.receiveShadow = true;
  mesh.renderOrder = -2;
  scene.add(mesh);
}

function edges({ scene, track: t, trackId, halfWidth, kerbWidth, wallAt, surfaces, contact }) {
  const verge = strip(), curb = strip(), shoulder = strip(), runoff = strip();
  const palette = kerbColors[trackId].map(color => new THREE.Color(color));
  const stone = new THREE.Color('#a8a395'), apron = new THREE.Color(trackId === 'monza' ? '#29765f' : '#517a6e');
  const grass = new THREE.Color();
  for (const side of [-1, 1]) {
    for (let k = 0; k <= t.N; k++) {
      const i = k % t.N, wall = wallAt(i, side);
      const edge = halfWidth + .32;
      const shade = .94 + .08 * Math.sin(k * .4) + .07 * Math.sin(k * .095);
      const vergeRows = [[edge, .009, .61], [edge + .4, .0, .96], [wall - .6, -.025, 1],
        [wall + .2, -.035, .49], [wall + 3, -.07, .84], [wall + 7, -1.55, .71]];
      for (const [d, h, light] of vergeRows) {
        const x = t.X[i] + side * d * t.NX[i], y = t.Y[i] + side * d * t.NY[i];
        const mowed = Math.floor(k / 3) % 2 ? .94 : 1;
        grass.setRGB(1.04 + .24 * Math.sin(k * .031), .88, 1.3).multiplyScalar(shade * light * mowed);
        verge.point(t, i, side * d, h, x / 4, y / 4, grass);
      }
      if (k) verge.connect(vergeRows.length, -side);
      for (const d of [halfWidth, edge]) {
        shoulder.point(t, i, side * d, d === edge ? .009 : .02, d / 2, k, stone);
      }
      if (k) shoulder.connect(2, -side);
      if (!k || !t.kerb[k - 1] || !t.kerb[i]) continue;
      const color = palette[(k - 1) % palette.length];
      for (const j of [k - 1, i]) {
        const end = !t.kerb[(j + t.N - 1) % t.N] || !t.kerb[(j + 1) % t.N];
        const lift = end ? .0 : .068;
        for (const [offset, height] of [[-.15,.024], [.08,.026 + .25 * lift], [.46,.026 + lift], [.94,.027 + .32 * lift], [1,.023]]) {
          const d = offset < 0 ? offset : offset * kerbWidth;
          curb.point(t, j, side * (halfWidth + d), height, d / 1.75, j, color);
        }
        const outer = Math.min(wallAt(j, side) - .32, halfWidth + kerbWidth + .78);
        runoff.point(t, j, side * (halfWidth + kerbWidth), .023, 0, j, apron);
        runoff.point(t, j, side * outer, .01, .5, j, apron);
      }
      curb.connect(5, -side);
      runoff.connect(2, -side);
    }
  }
  const paint = canvasTex(512, 512, (c, w, h) => {
    const random = randomSequence(7321);
    c.fillStyle = '#ebebe7';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 18000; i++) {
      c.fillStyle = 'rgba(47,39,38,' + random() * .37 + ')';
      c.fillRect(random() * w, random() * h, random() * 2, random() * 4);
    }
    c.fillStyle = 'rgba(21,19,17,.6)';
    c.fillRect(0, 0, w, 4);
    for (let i = 0; i < 48; i++) {
      c.fillStyle = 'rgba(14,12,11,' + random() * .1 + ')';
      c.fillRect(random() * w, random() * h, random() * 9, random() * h);
    }
  }, true);
  const concrete = receiveContact(new THREE.MeshLambertMaterial({ vertexColors: true, map: paint }), contact);
  const turf = receiveContact(new THREE.MeshLambertMaterial({ vertexColors: true, map: surfaces.grass }), contact);
  for (const [part, material] of [[verge, turf], [shoulder, concrete], [runoff, concrete], [curb, concrete]]) {
    const mesh = new THREE.Mesh(part.geometry(), material);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

export function buildCircuit(options) {
  ground(options.scene, options.surfaces, options.land);
  const contact = { pose: new THREE.Vector4(), axles: new THREE.Vector3() };
  pavement({ ...options, contact });
  edges({ ...options, contact });
  barriers(options);
  return (root, car) => {
    contact.pose.set(root.position.x, root.position.z, Math.cos(root.rotation.y), -Math.sin(root.rotation.y));
    contact.axles.set(car.a, car.b, car.tw * .5);
  };
}

function forestLayer(scene, texture, trees) {
  const geometry = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(1, 1);
  geometry.setAttribute('position', plane.attributes.position);
  geometry.setAttribute('normal', plane.attributes.normal);
  geometry.setAttribute('uv', plane.attributes.uv);
  geometry.setIndex(plane.index);
  geometry.setAttribute('root', new THREE.InstancedBufferAttribute(new Float32Array(trees.roots), 3));
  geometry.setAttribute('crown', new THREE.InstancedBufferAttribute(new Float32Array(trees.sizes), 3));
  geometry.setAttribute('color', new THREE.InstancedBufferAttribute(new Float32Array(trees.colors), 3));
  geometry.instanceCount = trees.roots.length / 3;
  // Each tree faces the observer about its trunk. The depth pass sees the same silhouette from the sun.
  function faceCamera(shader) {
    shader.vertexShader = 'attribute vec3 root, crown;\n' + shader.vertexShader
      .replace('#include <uv_vertex>', `
        #include <uv_vertex>
        float u = .5 + (uv.x - .5) * sign(crown.x) * .987;
        vMapUv.x = crown.z < 0. ? u : (crown.z + u) / 3.;
      `)
      .replace('#include <color_vertex>', `
        #include <color_vertex>
        #ifdef USE_COLOR
          vColor.rgb *= mix(vec3(.26,.31,.44), vec3(1.03,1.,.95), uv.y);
        #endif
      `)
      .replace('#include <begin_vertex>', `
        vec2 toEye = cameraPosition.xz - root.xz;
        vec3 right = normalize(vec3(toEye.y, 0., -toEye.x));
        vec3 transformed = root + right * (position.x * abs(crown.x));
        transformed.y += (position.y + .5) * crown.y;
      `);
  }
  const material = new THREE.MeshBasicMaterial({ map: texture, vertexColors: true, alphaTest: .39, alphaToCoverage: true });
  material.shadowSide = THREE.FrontSide;
  material.onBeforeCompile = faceCamera;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = texture.name;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ map: texture, alphaTest: .47, depthPacking: THREE.RGBADepthPacking });
  mesh.customDepthMaterial.onBeforeCompile = faceCamera;
  scene.add(mesh);
}

export function plantForest({ scene, land, track: t, trackId, surfaces, wallAt }) {
  const random = randomSequence(7635 + t.N);
  const leaves = () => ({ roots: [], sizes: [], colors: [] });
  const deciduous = leaves(), pine = leaves(), scrub = leaves();
  const pineShare = { ridge: .35, spa: .78, michigan: .09, monza: .19, donington: .15 }[trackId];
  const count = trackId === 'michigan' ? 700 : trackId === 'spa' ? 7450 : 4800;
  function tree(x, y, n, size, bush) {
    const evergreen = !bush && random() < pineShare;
    const group = bush ? scrub : evergreen ? pine : deciduous;
    const angle = random();
    const autumn = trackId === 'ridge' && !bush && angle < .26;
    const species = evergreen ? Math.floor(angle * 3) : autumn ? 2 : angle > .68 ? 1 : 0;
    const width = (bush ? 3.1 : evergreen ? .5 : .98) * size * (.81 + .32 * random());
    const darken = (.72 + .44 * random()) * (bush ? .63 : 1) * (evergreen ? 1.10 : .98);
    group.roots.push(x, land.height(x, y, n) - size * .14 - 1.3 * (1 - smooth(n.d, 14, 32)), -y);
    group.sizes.push(width * (random() > .5 ? 1 : -1), size, bush ? -1 : species);
    group.colors.push(darken * (.75 + .34 * random()), darken, darken * (1.04 + .31 * random()));
  }
  // Plant groups on the hills. Leave gaps where the driver can see the next part of the lap.
  for (let j = 0; j < count; j++) {
    const angle = random() * Math.PI * 2, distance = Math.sqrt(random()) * 491;
    const x = distance * Math.cos(angle), y = distance * Math.sin(angle) * .91;
    const n = land.nearest(x, y);
    if (n.d < 38) continue;
    const cluster = Math.sin(x / 46) + Math.cos(y / 57) + Math.sin((x + y) / 33);
    if (cluster < -.4 && random() < .76) continue;
    tree(x, y, n, 10 + random() * 14, false);
    if (n.d < 113 && random() < .68) tree(x + 1, y, n, 3.5 + random() * 3.2, true);
  }
  // At trackside, keep the trunks outside the run-off areas and clear of both pit buildings.
  for (const side of [-1, 1]) {
    for (let i = 0; i < t.N; i += 2) {
      const gap = Math.sin(i * .073 + 2 * side) + Math.sin(i * .026 + side);
      if (gap < -.63 || (trackId === 'michigan' && random() < .79)) continue;
      const d = wallAt(i, side) + 7 + random() * 24;
      const { x, y } = land.at(i, d * side);
      if (Math.abs(x - t.X[0]) < 80 && Math.abs(y - t.Y[0]) < 43) continue;
      const n = land.nearest(x, y);
      if (n.d < 18) continue;
      tree(x, y, n, 8 + random() * 12, false);
      const edge = land.at(i, (wallAt(i, side) + 5 + random() * 6) * side);
      const edgeNear = land.nearest(edge.x, edge.y);
      if (edgeNear.d > 16) tree(edge.x, edge.y, edgeNear, 2.5 + random() * 3.8, true);
    }
  }
  forestLayer(scene, surfaces.undergrowth, scrub);
  forestLayer(scene, surfaces.broadleaf, deciduous);
  forestLayer(scene, surfaces.conifers, pine);
}

function guardrail() {
  return canvasTex(1024, 192, (c, w, h) => {
    for (let i = 0; i < 3; i++) {
      const y = h / 3 * i;
      const steel = c.createLinearGradient(0, y, 0, y + h / 3);
      for (const [offset, color] of [[0,'#4c5258'], [.06,'#ebedf0'], [.18,'#bbc5cc'], [.47,'#79818a'],
        [.55,'#a3aab0'], [.83,'#dfe3e7'], [1,'#43474b']]) steel.addColorStop(offset, color);
      c.fillStyle = steel;
      c.fillRect(0, y, w, h / 3);
      for (let x = 12; x < w; x += w / 2) {
        for (const v of [16, 44]) {
          c.fillStyle = '#494d51';
          c.beginPath(); c.arc(x, y + v + 2, 4, 0, Math.PI * 2); c.fill();
          c.fillStyle = '#e5e8e9';
          c.beginPath(); c.arc(x, y + v, 3, 0, Math.PI * 2); c.fill();
        }
      }
    }
    const random = randomSequence(317);
    for (let i = 0; i < 9000; i++) {
      c.fillStyle = 'rgba(26,30,31,' + random() * .17 + ')';
      c.fillRect(random() * w, random() * h, 1, random() * 6);
    }
    c.fillStyle = '#50565c';
    c.fillRect(0, 0, 3, h);
  }, true);
}

function catchFence() {
  return canvasTex(512, 512, (c, w, h) => {
    c.strokeStyle = '#172129';
    c.lineWidth = 1.4;
    c.beginPath();
    for (let i = -w; i < w; i += w / 24) {
      c.moveTo(i, 0); c.lineTo(i + w, h);
      c.moveTo(i, h); c.lineTo(i + w, 0);
    }
    c.stroke();
    c.fillStyle = '#343b44';
    for (let i = 0; i < 4; i++) c.fillRect(0, i * h / 4, w, i === 0 ? 7 : 2.4);
  }, true);
}

function barrierWrap() {
  return canvasTex(512, 128, (c, w, h) => {
    const random = randomSequence(362);
    c.fillStyle = '#d7d7d7';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 128) {
      const edge = c.createLinearGradient(i, 0, i + 128, 0);
      for (const [x, color] of [[0,'#575757'], [.05,'#d9d9d9'], [.5,'#ffffff'], [.89,'#eeeeee'], [1,'#7b7b7b']]) {
        edge.addColorStop(x, color);
      }
      c.fillStyle = edge;
      c.fillRect(i, 0, 128, h);
      c.fillStyle = '#484848';
      for (const y of [8, h - 12]) c.fillRect(i + 55, y, 19, 4);
    }
    for (let i = 0; i < 240; i++) {
      c.fillStyle = 'rgba(10,10,10,' + random() * .15 + ')';
      c.fillRect(random() * w, h * (.34 + .6 * random()), 10 + random() * 75, 1 + random() * 2);
    }
    c.fillStyle = 'rgba(25,25,25,.56)';
    c.fillRect(0, h - 11, w, 11);
  }, true);
}

function barriers({ scene, track: t, trackId, wallAt }) {
  const rails = strip(), fences = strip(), impact = strip(), posts = [];
  const colors = kerbColors[trackId].map(color => new THREE.Color(color));
  const concrete = new THREE.Color('#ced0d1');
  const tint = new THREE.Color();
  const scale = trackId === 'michigan' ? .78 : 1;
  for (const side of [-1, 1]) {
    const outside = i => -side * t.K[(i + t.N) % t.N] > 1 / 70;
    for (let k = 0; k < t.N; k++) {
      const start = Math.min(k, t.N - k) * t.ds < 72;
      const fence = trackId !== 'michigan' && (start || outside(k) || outside(k + 4) || outside(k - 4));
      const pad = !start && outside(k);
      const end = (k + 1) % t.N;
      for (const [i, s] of [[k, k * t.ds], [end, (k + 1) * t.ds]]) {
        const d = wallAt(i, side);
        const h = .91 * scale;
        const u = s / 4;
        const wall = pad || start;
        if (wall) {
          const color = pad ? colors[Math.floor(k / 2) % colors.length] : concrete;
          impact.point(t, i, d * side, -.065, u, 0, color);
          impact.point(t, i, d * side, h, u, 1, color);
          impact.point(t, i, (d + .45) * side, h, u, .65, color);
          impact.point(t, i, (d + .45) * side, -.25, u, 0, tint.copy(color).multiplyScalar(.53));
        } else {
          rails.point(t, i, d * side, .08, u, 0);
          rails.point(t, i, d * side, h, u, 1);
          rails.point(t, i, (d + .12) * side, h, u, .94);
        }
        if (fence) {
          fences.point(t, i, (d + .33) * side, h - .02, u, 0);
          fences.point(t, i, (d + .33) * side, 3.1, u, .77);
          fences.point(t, i, (d - .18) * side, 3.75, u, 1);
        }
      }
      if (pad || start) impact.connect(4, -side);
      else rails.connect(3, -side);
      if (fence) fences.connect(3, -side);
      if (k % 2 === 0 || (fence && !outside(k + 1) && !start)) {
        const h = fence ? 3.15 : .88 * scale;
        const width = wallAt(k, side);
        const d = (width + (fence ? .33 : .12)) * side;
        posts.push([k, d, h / 2 - .06, .095, h + .12, .095, 0]);
        if (fence) posts.push([k, d - .255 * side, 3.41, .072, .86, .072, side * .67]);
      }
    }
  }
  function add(buffer, material, shadow) {
    const mesh = new THREE.Mesh(buffer.geometry(), material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  add(rails, new THREE.MeshLambertMaterial({ map: guardrail(), side: THREE.DoubleSide }), true);
  add(impact, new THREE.MeshLambertMaterial({ map: barrierWrap(), vertexColors: true, side: THREE.DoubleSide }), true);
  if (trackId !== 'michigan') {
    const wire = new THREE.MeshBasicMaterial({ map: catchFence(), transparent: true, side: THREE.DoubleSide, depthWrite: false });
    wire.forceSinglePass = true;
    add(fences, wire, false);
  }
  const post = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial({ color: 0x555c63 }), posts.length);
  const matrix = new THREE.Object3D();
  posts.forEach(([k, d, h, width, length, depth, bend], i) => {
    matrix.position.set(t.X[k] + d * t.NX[k], t.H[k] + h, -(t.Y[k] + d * t.NY[k]));
    matrix.rotation.set(bend, Math.atan2(t.TY[k], t.TX[k]), 0, 'YXZ');
    matrix.scale.set(width, length, depth);
    matrix.updateMatrix();
    post.setMatrixAt(i, matrix.matrix);
  });
  post.castShadow = true;
  scene.add(post);
}

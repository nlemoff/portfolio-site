import * as THREE from 'three';
import { prepareWind, randomSequence } from './graphics.js';
import { grassHeight } from './road.js';
import { uploadPlacements } from './scenery.js';

const { lerp, pingpong } = THREE.MathUtils;
const bladeRange = 24;
const rootDepth = .009;

// Three blades share each root. The outer blades bend more than the new central blade.
function tuft() {
  const random = randomSequence(13017);
  const positions = [], colors = [], normals = [], roots = [], triangles = [];
  const shoots = [];
  for (let blade = 0; blade < 27; blade++) {
    const shoot = Math.floor(blade / 3), direction = shoot * 2.4;
    const radius = .024 * Math.sqrt(shoot);
    const rootX = radius * Math.cos(direction), rootZ = radius * Math.sin(direction);
    const age = blade % 3, segments = age ? 2 : 3;
    if (age === 0) shoots.push(new THREE.Vector3(rootX, 0, rootZ));
    const angle = direction + age * 2.1 + random(), x = Math.cos(angle), z = Math.sin(angle);
    const length = .068 + random() * .053 - age * .008;
    const lean = .012 + age * .012 + random() * .024;
    const halfWidth = .0018 + random() * .0017;
    const straw = age === 2 ? random() : 0;
    const tint = .78 + random() * .42, base = positions.length / 3;
    for (let i = 0; i <= segments; i++) {
      const f = i / segments, spread = lean * f * f;
      const h = length * f - lean * .43 * f * f;
      const light = tint * (.68 + f * 1.18);
      for (let side = -1; side <= 1; side += 2) {
        if (i === segments && side === 1) break;
        const width = side * halfWidth * (1 - f * f);
        positions.push(rootX + x * spread + z * width, h, rootZ + z * spread - x * width);
        // A slight fold catches light down one side of the blade.
        const fold = side * .21 * (1 - f);
        normals.push(x * .27 + z * fold, .96, z * .27 - x * fold);
        colors.push(light * (.94 + .13 * f + .68 * straw), light * (1 - .09 * straw), light);
        roots.push(rootX, rootZ);
      }
      if (i === 0) continue;
      const a = base + 2 * (i - 1);
      triangles.push(a, a + 1, a + 2);
      if (i < segments) triangles.push(a + 1, a + 3, a + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(roots, 2));
  geometry.setIndex(triangles);
  return { geometry, shoots };
}

function grassMaterial(turf, windTime) {
  const material = new THREE.MeshLambertMaterial({ map: turf.map, vertexColors: true, side: THREE.DoubleSide });
  // Capture the ground shader before the renderer adds the shadow filter to each material.
  const prepareGround = turf.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prepareGround.call(turf, shader, renderer);
    prepareWind(shader, windTime);
    shader.vertexShader = shader.vertexShader.replaceAll('position.xz', 'grassRoot')
      .replace('#include <uv_vertex>', `
        float growth = 1. - smoothstep(13., ${bladeRange}., distance(instanceMatrix[3].xyz, cameraPosition));
        if (growth <= 0.) {
          gl_Position = vec4(2., 2., 2., 1.);
          return;
        }
        // Each shoot samples the four-meter turf tile at its root.
        vec2 grassRoot = (instanceMatrix * vec4(uv.x, 0., uv.y, 1.)).xz;
        vMapUv = grassRoot * vec2(.25, -.25);
      `)
      .replace('#include <begin_vertex>', `
        #include <begin_vertex>
        transformed.y *= growth;
        // Rotate about the root in the local plane of the verge. The tips bend more than the stems.
        vec2 flow = (vec3(.8, 0., -.6) * mat3(instanceMatrix)).xz;
        vec2 bend = flow * transformed.y * (1.1 + 1.5 * windAt(instanceMatrix[3].xyz));
        float along = dot(transformed.xz - uv, bend);
        transformed.xz += bend * (transformed.y - .5 * along);
        transformed.y -= along + .5 * transformed.y * dot(bend, bend);
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `
        // Average a three-centimeter area to suppress bright specks in the source texture.
        diffuseColor.rgb *= textureLod(map, vMapUv, 4.).rgb;
      `)
      .replace('#include <normal_fragment_begin>', `
        #include <normal_fragment_begin>
        normal *= faceDirection;
      `);
  };
  return material;
}

// Use the same triangles as the verge. The height changes at recessed curbs and near the rail.
function vergeSampler(geometry, stride) {
  const { position, color } = geometry.attributes;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const weights = new THREE.Vector3();
  function sample(i, j, k, root, tint, normal) {
    a.set(position.getX(i), 0, position.getZ(i));
    b.set(position.getX(j), 0, position.getZ(j));
    c.set(position.getX(k), 0, position.getZ(k));
    if (!THREE.Triangle.getBarycoord(root, a, b, c, weights) || Math.min(weights.x, weights.y, weights.z) < 0) return false;
    a.y = position.getY(i);
    b.y = position.getY(j);
    c.y = position.getY(k);
    root.y = a.y * weights.x + b.y * weights.y + c.y * weights.z;
    THREE.Triangle.getNormal(a, b, c, normal);
    if (normal.y < 0) normal.negate();
    a.fromBufferAttribute(color, i).multiplyScalar(weights.x);
    a.addScaledVector(b.fromBufferAttribute(color, j), weights.y);
    a.addScaledVector(c.fromBufferAttribute(color, k), weights.z);
    tint.setRGB(a.x, a.y, a.z);
    return true;
  }
  return (first, root, tint, normal) => {
    // The first three spans run from the shoulder to the rail.
    for (let j = first; j < first + 3; j++) {
      if (sample(j, j + 1, j + stride, root, tint, normal) ||
          sample(j + stride + 1, j + 1, j + stride, root, tint, normal)) return true;
    }
    return false;
  };
}

// The car, mirror, and paint reflections can see different sides of the same verge.
// Keep the roots in fixed patches. Send only the visible tufts to the GPU for each view.
function grassViews(scene, geometry, material, patches, roots, count) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = 'Grass';
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);
  const bounds = new THREE.Sphere(new THREE.Vector3(), .24);
  const matrix = new THREE.Matrix4(), color = new THREE.Color();
  const active = new Int32Array(count).fill(-1);
  function select(eye, frustum) {
    mesh.count = 0;
    if (!views.enabled) {
      mesh.visible = false;
      return;
    }
    let changed = false;
    for (const { first, end, left, right } of patches) {
      if (left.distanceToPoint(eye) >= bladeRange && right.distanceToPoint(eye) >= bladeRange) continue;
      for (let i = first; i < end; i++) {
        const offset = i * 19;
        bounds.center.fromArray(roots, offset + 12);
        if (bounds.center.distanceToSquared(eye) >= bladeRange * bladeRange || !frustum.intersectsSphere(bounds)) continue;
        const slot = mesh.count++;
        if (active[slot] === i) continue;
        active[slot] = i;
        mesh.setMatrixAt(slot, matrix.fromArray(roots, offset));
        mesh.setColorAt(slot, color.fromArray(roots, offset + 16));
        changed = true;
      }
    }
    mesh.visible = mesh.count > 0;
    if (changed) uploadPlacements(mesh.instanceMatrix, mesh.instanceColor, mesh.count);
  }
  const views = { enabled: true, select };
  return views;
}

// Each patch spans about 16 meters.
export function plantGrass(circuit) {
  const { scene, track, halfWidth, wallAt, windTime } = circuit;
  const { X, Y, NX, NY, N, ds, kerb, K } = track;
  const random = randomSequence(927 + N);
  const verge = scene.getObjectByName('Verge');
  const { shoulder } = verge.geometry.attributes;
  const stride = verge.geometry.userData.sectionSize;
  const sample = vergeSampler(verge.geometry, stride);
  // Leave a narrow gap for the worn soil along the actual apron or shoulder.
  const edge = row => halfWidth + shoulder.getZ(row) - shoulder.getX(row) + .12 + .34 * shoulder.getY(row);
  const { geometry, shoots } = tuft();
  const material = grassMaterial(verge.material, windTime);
  const up = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3();
  const color = new THREE.Color(), blade = new THREE.Object3D();
  const point = new THREE.Vector3();
  function unsupported(root) {
    point.copy(root).applyMatrix4(blade.matrix);
    const height = grassHeight(scene, point.x, -point.z);
    if (height === null) return true;
    const depth = height - point.y;
    return depth < 0 || depth > 2 * rootDepth;
  }
  const patches = [], samples = Math.ceil(15 / ds), perSide = 31;
  // Each entry contains the transform and the color at one root.
  const roots = new Float32Array(19 * N * perSide * 2);
  let count = 0;
  for (let first = 0; first < N; first += samples) {
    const end = Math.min(N, first + samples);
    const left = new THREE.Box3(), right = new THREE.Box3();
    const start = count;
    for (let i = first; i < end; i++) {
      const j = (i + 1) % N;
      // Below a 20-meter radius, the apron can cross the verge or two sides of a hairpin can overlap.
      const tight = kerb[i] && kerb[j] && Math.max(Math.abs(K[i]), Math.abs(K[j])) > 1 / 20;
      for (const side of [-1, 1]) {
        if (track.pit?.side === side && track.pit.open[i]) continue;
        const row = (i + (side > 0 ? N + 1 : 0)) * stride;
        const startEdge = edge(row), endEdge = edge(row + stride);
        const width = Math.min(wallAt(i, side) - startEdge, wallAt(j, side) - endEdge) - .25;
        if (width < .35) continue;
        for (let remaining = perSide; remaining > 0;) {
          const clump = Math.min(remaining, 1 + Math.floor(random() * 4));
          remaining -= clump;
          // Give each clump a separate interval along the road.
          const center = (remaining + clump * random()) / perSide, nearRail = random() < .17;
          const offset = nearRail ? width - random() * .4 : random() ** 2.32 * Math.min(width, 4.5);
          const spread = .1 + random() * .36;
          const growth = (nearRail ? 1.08 : .69) + .22 * random() + .14 * Math.sin((i + center) * .77 + side);
          for (let k = 0; k < clump; k++) {
            // Reflect outliers into the strip to avoid straight lines at the edges.
            const f = pingpong(center + spread * (random() - .5) / ds);
            const d = pingpong(offset + spread * (random() - .5), width);
            const a = (startEdge + d) * side, b = (endEdge + d) * side;
            const x = lerp(X[i] + NX[i] * a, X[j] + NX[j] * b, f);
            const y = lerp(Y[i] + NY[i] * a, Y[j] + NY[j] * b, f);
            blade.position.set(x, 0, -y);
            if (!sample(row, blade.position, color, normal)) continue;
            blade.position.y -= rootDepth;
            const span = .76 + .36 * random();
            blade.scale.set(span, growth * (.73 + .48 * random()), span);
            blade.quaternion.setFromUnitVectors(up, normal);
            blade.rotateY(random() * Math.PI * 2);
            blade.updateMatrix();
            color.multiplyScalar(.88 + random() * .27);
            if (tight && shoots.some(unsupported)) continue;
            (side > 0 ? left : right).expandByPoint(blade.position);
            blade.matrix.toArray(roots, count * 19);
            color.toArray(roots, count * 19 + 16);
            count++;
          }
        }
      }
    }
    patches.push({ first: start, end: count, left, right });
  }
  return grassViews(scene, geometry, material, patches, roots, count);
}

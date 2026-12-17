import * as THREE from 'three';
import { randomSequence } from './graphics.js';
import { pavedHeight } from './road.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

// A slick leaves fine lines where hot rubber sticks to the aggregate.
function rubber() {
  const width = 128, height = 512, random = randomSequence(2314);
  const coverage = new Uint8Array(width * height);
  for (let i = 0; i < width; i++) {
    const edge = Math.min(i, width - 1 - i);
    const density = .48 + .42 * random();
    let streak = random();
    for (let j = 0; j < height; j++) {
      if (random() < .032) streak = random();
      const feather = smoothstep(edge + 4 * (streak - .5), .5, 14);
      coverage[j * width + i] = 255 * density * feather * (.44 + .33 * streak + .23 * random());
    }
  }
  const texture = new THREE.DataTexture(coverage, width, height, THREE.RedFormat);
  texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function markMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { rubber: { value: rubber() } },
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    vertexShader: `
      attribute vec3 deposit;
      varying vec3 track;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        track = vec3(deposit.xy, deposit.z * (1. - smoothstep(38., 92., -p.z)));
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform sampler2D rubber;
      varying vec3 track;
      void main() {
        gl_FragColor = vec4(0., 0., 0., track.z * texture2D(rubber, track.xy).r);
      }`,
  });
}

// Keep one fixed buffer for the whole run. Each wheel can stop its trace independently.
export function createTireMarks(group) {
  const capacity = 6144;
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(capacity * 12), 3).setUsage(THREE.DynamicDrawUsage);
  const deposit = new THREE.BufferAttribute(new Float32Array(capacity * 12), 3).setUsage(THREE.DynamicDrawUsage);
  const indices = new Uint16Array(capacity * 6);
  for (let i = 0; i < capacity; i++) {
    const a = 4 * i;
    indices.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
  }
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setAttribute('position', position);
  geometry.setAttribute('deposit', deposit);
  const mesh = new THREE.Mesh(geometry, markMaterial());
  mesh.name = 'Tire marks';
  // Draw the rubber on the road before the transparent smoke above it.
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  group.add(mesh);
  let next = 0;
  const trails = Array.from({ length: 4 }, () => ({ active: false, edge: new Float32Array(6) }));
  const end = new Float32Array(6);

  function clear() {
    next = 0;
    mesh.visible = false;
    geometry.setDrawRange(0, 0);
    position.clearUpdateRanges();
    deposit.clearUpdateRanges();
    for (const trail of trails) trail.active = false;
  }
  clear();

  function section(scene, points, x, y, nx, ny) {
    const left = pavedHeight(scene, x + nx, y + ny);
    const right = pavedHeight(scene, x - nx, y - ny);
    if (left === null || right === null) return false;
    points[0] = x + nx;
    points[1] = left + .001;
    points[2] = -(y + ny);
    points[3] = x - nx;
    points[4] = right + .001;
    points[5] = -(y - ny);
    return true;
  }

  function write(vertex, edge, length, strength) {
    position.array.set(edge, vertex * 3);
    deposit.setXYZ(vertex, 0, length, strength);
    deposit.setXYZ(vertex + 1, 1, length, strength);
  }

  function contact(scene, i, wheel, slip) {
    const trail = trails[i], { worldX: x, worldY: y, load } = wheel;
    const pressure = Math.sqrt(clamp(load / 1000, 0, 1));
    const strength = pressure * (.18 * smoothstep(slip, .87, 1.12) + .66 * smoothstep(slip, 1.05, 2.4));
    if (!trail.active) {
      if (strength) Object.assign(trail, { x, y, strength: 0, active: true, length: i * .37 });
      return;
    }
    const dx = x - trail.x, dy = y - trail.y, length = Math.hypot(dx, dy);
    if (length < .05 && strength) return;
    if (length < .001 || length > 3 || (trail.strength && dx * trail.dx + dy * trail.dy <= 0)) {
      trail.active = false;
      return;
    }

    // Subdivide long frames so the ribbon follows a crest or the raised face of a curb.
    const spans = Math.ceil(length / (wheel.height > wheel.asphalt + .004 ? .075 : .31));
    const half = .078 + .028 * pressure, nx = -dy / length * half, ny = dx / length * half;
    if (!trail.strength && !section(scene, trail.edge, trail.x, trail.y, nx, ny)) {
      trail.active = false;
      return;
    }
    const start = trail.strength;
    for (let step = 1; step <= spans; step++) {
      const t = step / spans, vertex = next * 4;
      if (!section(scene, end, trail.x + t * dx, trail.y + t * dy, nx, ny)) {
        trail.active = false;
        return;
      }
      // Reuse both edge points at the join, even when steering or tire load changes.
      write(vertex, trail.edge, trail.length, trail.strength);
      trail.length += length / spans;
      trail.strength = lerp(start, strength, t);
      trail.edge.set(end);
      write(vertex + 2, trail.edge, trail.length, trail.strength);
      next = (next + 1) % capacity;
      geometry.drawRange.count = Math.min(capacity * 6, geometry.drawRange.count + 6);
      mesh.visible = true;
    }
    trail.x = x;
    trail.y = y;
    trail.dx = dx;
    trail.dy = dy;
    trail.active = strength > 0;
  }

  function update(scene, car, wheels, speed) {
    const first = next;
    for (let i = 0; i < wheels.length; i++) {
      if (speed > 3 && car.off[i] < .5) contact(scene, i, wheels[i], car.slip[i]);
      else trails[i].active = false;
    }
    if (next === first) return;
    for (const attribute of [position, deposit]) {
      if (next < first) attribute.addUpdateRange(first * 12, (capacity - first) * 12);
      const from = next < first ? 0 : first;
      if (next > from) attribute.addUpdateRange(from * 12, (next - from) * 12);
      attribute.needsUpdate = true;
    }
  }
  return { clear, update };
}

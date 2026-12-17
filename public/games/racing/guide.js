import * as THREE from 'three';
import { readGuidance } from './guidance.js';
import { pavedHeight } from './road.js';

const colors = {
  power: new THREE.Color('#42ed9b'),
  coast: new THREE.Color('#ffe572'),
  brake: new THREE.Color('#ff352d'),
};

function guideMaterial(length) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    uniforms: {
      lengthM: { value: length },
      repeats: { value: Math.round(length / 3) / length },
      origin: { value: 0 }, speed: { value: 0 }, margin: { value: 0 }, barAt: { value: -1 },
      power: { value: colors.power }, coast: { value: colors.coast }, brake: { value: colors.brake },
      action: { value: colors.coast }, cueRange: { value: 8 },
    },
    vertexShader: `
      attribute vec2 limits;
      varying vec2 path;
      varying vec2 speeds;
      void main() {
        path = uv;
        speeds = limits;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      uniform float lengthM, repeats, origin, speed, margin, barAt, cueRange;
      uniform vec3 power, coast, brake, action;
      varying vec2 path;
      varying vec2 speeds;
      void main() {
        float depth = 1. / gl_FragCoord.w;
        float x = abs(path.x);
        float edge = clamp(.6 * fwidth(path.x), .001, .07);
        float footprint = fwidth(path.y) * repeats;
        float aa = clamp(.6 * footprint + edge, .002, .24);
        float d = abs(fract(path.y * repeats + .86 * x) - .5);
        float arrow = 1. - smoothstep(.21 - aa, .21 + aa, d);
        // Merge distant chevrons into a continuous line to prevent flicker.
        arrow = mix(arrow, .64, smoothstep(.14, .52, footprint));
        float face = 1. - smoothstep(.255 - edge, .255 + edge, x);
        float rim = 1. - smoothstep(.29 - edge, .29 + edge, x);

        // The near arrows show the same command as the instruments. Farther
        // ahead, show what the current speed would require at each point.
        float ahead = mod(path.y - origin + .5 * lengthM, lengthM) - .5 * lengthM;
        vec3 forecast = mix(coast, power, smoothstep(0., .65, speeds.x - speed - margin));
        forecast = mix(forecast, brake, smoothstep(-.35, .35, speed - speeds.y));
        vec3 cue = mix(action, forecast, smoothstep(cueRange, cueRange + 3., ahead));
        vec3 ink = vec3(.005, .011, .022);
        vec3 color = mix(ink, cue, face);
        float alpha = (.17 + .73 * arrow) * rim;

        float blur = clamp(.46 * fwidth(path.y), .004, .25);
        float bar = barAt < 0. ? 0. : 1. - smoothstep(.21, .21 + 2. * blur, abs(ahead - barAt));
        vec3 paint = mix(vec3(1.), vec3(1., .026, .015), smoothstep(.68 - edge, .68 + edge, x));
        color = mix(color, paint, bar);
        alpha = max(alpha, .95 * bar);
        alpha *= smoothstep(1.2, 5., depth) * (1. - smoothstep(80., 135., depth));
        alpha *= smoothstep(-20., -10., ahead) * (1. - smoothstep(110., 150., ahead));
        gl_FragColor = vec4(color, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
}

// Sample the same road triangles as the tires. The center, both edges of
// the arrows, and the full brake bar must all follow the curved pavement.
const offsets = [.86, .30, 0, -.30, -.86];
const rowsPerSegment = 2;
function ribbon(scene, track, line) {
  const width = offsets.length, rows = line.N * rowsPerSegment;
  const count = (rows + 1) * width;
  const positions = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const uv = new THREE.BufferAttribute(new Float32Array(count * 2), 2);
  const indices = [];
  for (let row = 0; row <= rows; row++) {
    const k = Math.floor(row / rowsPerSegment) % line.N, next = (k + 1) % line.N;
    const t = (row % rowsPerSegment) / rowsPerSegment;
    const sample = values => THREE.MathUtils.lerp(values[k], values[next], t);
    const at = row === rows ? line.guide.arc[line.N] : line.guide.arc[k] + t * line.len[k];
    for (let col = 0; col < width; col++) {
      const i = row * width + col, offset = offsets[col];
      const x = sample(line.X) + sample(track.NX) * offset;
      const y = sample(line.Y) + sample(track.NY) * offset;
      const h = pavedHeight(scene, x, y) ?? sample(track.H) + .02;
      positions.setXYZ(i, x, h + .005, -y);
      uv.setXY(i, offset, at);
      if (row < rows && col + 1 < width) indices.push(i, i + 1, i + width, i + 1, i + width + 1, i + width);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('uv', uv);
  geometry.setAttribute('limits', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  geometry.setIndex(indices);
  return geometry;
}

export function createGuide(scene, track, line) {
  const geometry = ribbon(scene, track, line);
  const material = guideMaterial(line.guide.arc[line.N]);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Racing line';
  mesh.renderOrder = 2;
  mesh.visible = false;
  scene.add(mesh);

  let profile, previous;
  function show(visible) {
    mesh.visible = visible;
    previous = null;
    const u = material.uniforms;
    u.origin.value = u.speed.value = u.margin.value = 0;
    u.barAt.value = -1;
    u.action.value = colors.power;
    if (!visible || profile === line.guide) return;
    profile = line.guide;
    const limits = geometry.attributes.limits;
    for (let row = 0; row <= line.N * rowsPerSegment; row++) {
      const k = Math.floor(row / rowsPerSegment) % line.N, next = (k + 1) % line.N;
      const t = (row % rowsPerSegment) / rowsPerSegment;
      const power = THREE.MathUtils.lerp(profile.power[k], profile.power[next], t);
      const brake = THREE.MathUtils.lerp(profile.brake[k], profile.brake[next], t);
      for (let col = 0; col < offsets.length; col++) limits.setXY(row * offsets.length + col, power, brake);
    }
    limits.needsUpdate = true;
  }
  const point = new THREE.Vector3();
  function visibleRange(camera, cue, index) {
    // At the inside of a hairpin, all the near arrows can be outside the
    // windshield. Keep the current pedal cue through the first visible arrow.
    const near = Math.max(8, .38 * cue.speed);
    const { position, uv } = geometry.attributes;
    const length = line.guide.arc[line.N];
    const count = line.N * rowsPerSegment;
    camera.updateMatrixWorld();
    for (let step = -rowsPerSegment; step < count; step++) {
      const row = (index * rowsPerSegment + step + count) % count;
      const center = row * offsets.length + 2;
      let ahead = uv.getY(center) - cue.position;
      if (ahead < -length / 2) ahead += length;
      if (ahead > length / 2 || ahead < 2) continue;
      if (ahead > 40) break;
      point.fromBufferAttribute(position, center).project(camera);
      if (point.z < 1 && point.z > -1 && Math.abs(point.x) < .94 && point.y > -.35 && point.y < 1) {
        return Math.max(near, ahead + 4);
      }
    }
    return 44;
  }
  function update(car, time, camera) {
    mesh.visible = !car.pit;
    if (car.pit) {
      previous = null;
      return null;
    }
    const cue = readGuidance(line, car, time, previous);
    const u = material.uniforms;
    u.origin.value = cue.position;
    u.speed.value = cue.speed;
    u.margin.value = cue.margin;
    u.barAt.value = cue.bar;
    u.action.value = colors[cue.action];
    u.cueRange.value = cue.reason ? u.lengthM.value : visibleRange(camera, cue, car.idx);
    previous = cue;
    return cue;
  }
  return { show, update };
}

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
      origin: { value: 0 }, barAt: { value: -1 }, action: { value: colors.coast },
    },
    vertexShader: `
      varying vec2 path;
      void main() {
        path = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      uniform float lengthM, repeats, origin, barAt;
      uniform vec3 action;
      varying vec2 path;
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

        // All arrows show the current pedal instruction. Only the bar predicts a brake point.
        float ahead = mod(path.y - origin + .5 * lengthM, lengthM) - .5 * lengthM;
        vec3 ink = vec3(.005, .011, .022);
        vec3 color = mix(ink, action, face);
        float alpha = (.17 + .73 * arrow) * rim;

        // Keep a dark edge and at least two bright pixels in the low driver view.
        float pixel = clamp(fwidth(path.y), .008, 1.5);
        if (barAt >= 0.) {
          float border = abs(ahead - barAt) - max(.32, 1.3 * pixel);
          float backing = 1. - smoothstep(.4 * pixel, 1.5 * pixel, border);
          float stripe = 1. - smoothstep(-.5 * pixel, .5 * pixel, border);
          vec3 paint = mix(vec3(1.), vec3(1., .026, .015), smoothstep(.56 - edge, .56 + edge, x));
          color = mix(mix(color, ink, backing), paint, stripe);
          alpha = max(alpha, backing);
        }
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

  const u = material.uniforms;
  let previous;
  function show(visible) {
    mesh.visible = visible;
    previous = null;
    u.origin.value = 0;
    u.barAt.value = -1;
    u.action.value = colors.coast;
  }
  function update(car, time) {
    mesh.visible = !car.pit;
    if (car.pit) {
      previous = null;
      return null;
    }
    const cue = readGuidance(line, car, time, previous);
    u.origin.value = cue.position;
    u.barAt.value = cue.bar;
    u.action.value = colors[cue.action];
    previous = cue;
    return cue;
  }
  return { show, update };
}

import * as THREE from 'three';
import { previewRange, readGuidance } from './guidance.js';
import { pavedHeight } from './road.js';

const spacing = 2; // meters of line for each sample of the plan
const encode = effort => Math.round(127.5 + 127.5 * Math.max(-1, Math.min(1, effort)));

// The color and shape at a point tell the driver what to do at that point: green arrows to accelerate, red arrows
// that point back at the car to brake. The line narrows through yellow as the driver eases off a pedal.
function guideMaterial(length, plan) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    uniforms: {
      lengthM: { value: length },
      repeats: { value: Math.round(length / 3) / length },
      origin: { value: 0 }, plan: { value: plan },
      analog: { value: 0 }, brakeOnly: { value: 0 }, strength: { value: 1 },
    },
    vertexShader: `
      varying vec2 path;
      void main() {
        path = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      uniform float lengthM, repeats, origin, analog, brakeOnly, strength;
      uniform sampler2D plan;
      varying vec2 path;
      void main() {
        float depth = 1. / gl_FragCoord.w;
        float pedal = 2. * texture2D(plan, vec2(path.y / lengthM, .5)).r - 1.;
        // An on/off key cannot ease off, so its colors change over a shorter range of effort.
        float brake = smoothstep(.06, mix(.2, .55, analog), -pedal);
        float power = smoothstep(.08, .35, pedal);

        float x = abs(path.x);
        float edge = clamp(.6 * fwidth(path.x), .001, .07);
        float footprint = fwidth(path.y) * repeats;
        float aa = clamp(.6 * footprint + edge, .002, .24);
        float d = abs(fract(path.y * repeats + .86 * (power - brake) * x) - .5);
        float arrow = 1. - smoothstep(.21 - aa, .21 + aa, d);
        // Merge distant arrows into a continuous line to prevent flicker.
        arrow = mix(arrow, .64, smoothstep(.14, .52, footprint));
        float width = mix(.17, .34, max(brake, power));
        float face = 1. - smoothstep(width - edge, width + edge, x);
        float rim = 1. - smoothstep(width + .035 - edge, width + .035 + edge, x);

        vec3 tone = vec3(1., .78, .17);
        tone = mix(mix(tone, vec3(.054, .847, .328), power), vec3(1., .036, .026), brake);
        vec3 color = mix(vec3(.005, .011, .022), tone, face);
        float alpha = (.30 + .60 * arrow) * rim * strength;
        alpha *= mix(1., brake, brakeOnly);

        float ahead = mod(path.y - origin + .5 * lengthM, lengthM) - .5 * lengthM;
        alpha *= smoothstep(1.2, 5., depth) * (1. - smoothstep(80., 135., depth));
        alpha *= smoothstep(-20., -10., ahead) * (1. - smoothstep(110., 145., ahead));
        gl_FragColor = vec4(color, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
}

// Sample the same road triangles as the tires. The center and both edges of
// the arrows must follow the curved pavement.
const offsets = [.40, .20, 0, -.20, -.40];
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
  const length = line.guide.arc[line.N], count = Math.max(8, Math.round(length / spacing)), cell = length / count;
  const effort = new Float32Array(count), texels = new Uint8Array(count).fill(encode(0));
  const plan = new THREE.DataTexture(texels, count, 1, THREE.RedFormat);
  plan.wrapS = THREE.RepeatWrapping;
  plan.minFilter = plan.magFilter = THREE.LinearFilter;
  plan.unpackAlignment = 1;
  plan.needsUpdate = true;
  const material = guideMaterial(length, plan);
  const mesh = new THREE.Mesh(ribbon(scene, track, line), material);
  mesh.name = 'Racing line';
  mesh.renderOrder = 2;
  mesh.visible = false;
  material.addEventListener('dispose', () => plan.dispose());
  scene.add(mesh);

  const u = material.uniforms;
  let previous, drawn;
  function show(mode) {
    mesh.visible = !!mode;
    u.brakeOnly.value = Number(mode === 'brake');
    u.origin.value = 0;
    u.strength.value = 1;
    previous = null;
    effort.fill(0);
    texels.fill(encode(0));
    plan.needsUpdate = true;
  }

  // Write the plan into samples that are fixed to the road. Blend each one over a few frames, so the colors
  // move smoothly when the speed of the car changes.
  function paint(cue, time) {
    const blend = previous?.plan && time > drawn ? 1 - Math.exp((drawn - time) / .06) : 1;
    const first = Math.floor(cue.position / cell) - 1, samples = Math.ceil(previewRange / cell);
    let n = 0;
    for (let q = 0; q < samples; q++) {
      const k = ((first + q) % count + count) % count, ahead = (first + q + .5) * cell - cue.position;
      let target = 0;
      if (cue.plan) {
        const { count: points, distance, effort: pedal } = cue.plan;
        while (n < points - 2 && distance[n + 1] < ahead) n++;
        const t = Math.min(1, Math.max(0, (ahead - distance[n]) / Math.max(.01, distance[n + 1] - distance[n])));
        target = pedal[n] + (pedal[n + 1] - pedal[n]) * t;
      }
      effort[k] += (target - effort[k]) * blend;
      texels[k] = encode(effort[k]);
    }
    plan.needsUpdate = true;
    drawn = time;
  }

  function update(car, time, analog = false) {
    mesh.visible = !car.pit;
    if (car.pit) {
      previous = null;
      return null;
    }
    const cue = readGuidance(line, car, time, previous, analog);
    paint(cue, time);
    u.origin.value = cue.position;
    u.analog.value = Number(analog);
    // The colors plan a normal lap. Fade them while the driver recovers from a slide or returns to the road.
    u.strength.value = cue.plan ? 1 : .35;
    previous = cue;
    return cue;
  }
  return { show, update };
}

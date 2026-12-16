import * as THREE from 'three';

const throttle = new THREE.Color('#42ed9b');
const limit = new THREE.Color('#ffe572');
const ease = new THREE.Color('#ff9937');
const brake = new THREE.Color('#ff352d');

function guideMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    vertexShader: `
      attribute vec4 cue;
      varying vec2 path;
      varying vec4 signal;
      void main() {
        path = uv;
        signal = cue;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec2 path;
      varying vec4 signal;
      void main() {
        float depth = 1. / gl_FragCoord.w;
        float x = abs(path.x);
        float edge = clamp(.6 * fwidth(path.x), .001, .07);
        float footprint = fwidth(path.y);
        float aa = clamp(.6 * footprint + edge, .002, .24);
        float d = abs(fract(path.y + .86 * x) - .5);
        float arrow = 1. - smoothstep(.21 - aa, .21 + aa, d);
        // Merge distant chevrons into a continuous line to prevent flicker.
        arrow = mix(arrow, .64, smoothstep(.14, .52, footprint));
        float face = 1. - smoothstep(.255 - edge, .255 + edge, x);
        float rim = 1. - smoothstep(.29 - edge, .29 + edge, x);
        vec3 ink = vec3(.005, .011, .022);
        vec3 color = mix(ink, signal.rgb, face);
        float alpha = (.17 + .73 * arrow) * rim;

        // Keep each brake bar visible from the low driver camera.
        float blur = clamp(.46 * fwidth(signal.a), .004, .25);
        float bar = 1. - smoothstep(.21, .21 + 2. * blur, signal.a);
        vec3 paint = mix(vec3(1.), vec3(1., .026, .015), smoothstep(.77 - edge, .77 + edge, x));
        color = mix(color, paint, bar);
        alpha = max(alpha, .95 * bar);
        alpha *= smoothstep(1.2, 5., depth) * (1. - smoothstep(80., 135., depth));
        gl_FragColor = vec4(color, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
}

export function createGuide(scene, track, line, halfWidth) {
  const count = line.N;
  const length = line.len.reduce((sum, segment) => sum + segment, 0);
  const repeats = Math.round(length / 3) / length;
  const positions = new THREE.BufferAttribute(new Float32Array(count * 6 * 3), 3);
  const uv = new THREE.BufferAttribute(new Float32Array(count * 6 * 2), 2);
  const cues = new THREE.BufferAttribute(new Float32Array(count * 6 * 4), 4);
  const indices = [];
  for (let i = 0; i < count * 6; i += 6) {
    for (let j = i; j < i + 4; j += 2) indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('uv', uv);
  geometry.setAttribute('cue', cues);
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, guideMaterial());
  mesh.name = 'Racing line';
  mesh.renderOrder = 2;
  mesh.visible = false;
  scene.add(mesh);

  const marks = new Uint8Array(count);
  const color = new THREE.Color();
  return function paintLine(visible) {
    mesh.visible = visible;
    if (!visible) return;
    marks.fill(0);
    for (const k of line.brakePts) marks[k] = 1;
    let distance = 0;
    for (let k = 0; k < count; k++) {
      const next = (k + 1) % count;
      const width = marks[k] || marks[next] ? 1.02 : .37;
      const len = line.len[k];
      if (line.phase[k] === 2) color.lerpColors(ease, brake, Math.min(1, line.brk[k] * 1.25));
      else color.copy(line.phase[k] === 1 ? limit : throttle);

      // The road diagonal runs from the right edge to the next left edge.
      // Split each guide segment there so that it stays on the pavement on steep turns.
      const ax = track.X[k] - track.NX[k] * halfWidth;
      const ay = track.Y[k] - track.NY[k] * halfWidth;
      const dx = track.X[next] + track.NX[next] * halfWidth - ax;
      const dy = track.Y[next] + track.NY[next] * halfWidth - ay;
      for (let side = 0; side < 2; side++) {
        const offset = side ? -width : width;
        const x = line.X[k] + track.NX[k] * offset;
        const y = line.Y[k] + track.NY[k] * offset;
        const vx = line.X[next] + track.NX[next] * offset - x;
        const vy = line.Y[next] + track.NY[next] * offset - y;
        const det = vx * dy - vy * dx;
        const along = ((ax - x) * dy - (ay - y) * dx) / det;
        const across = ((ax - x) * vy - (ay - y) * vx) / det;
        for (let row = 0; row < 3; row++) {
          const i = 6 * k + row * 2 + side;
          const t = row === 1 ? along : row / 2;
          const h = THREE.MathUtils.lerp(track.H[k], track.H[next], row === 1 ? across : t);
          const toBar = marks[k] ? t * len : marks[next] ? (1 - t) * len : 4;
          positions.setXYZ(i, x + t * vx, h + .024, -(y + t * vy));
          uv.setXY(i, offset, (distance + t * len) * repeats);
          cues.setXYZW(i, color.r, color.g, color.b, toBar);
        }
      }
      distance += len;
    }
    positions.needsUpdate = uv.needsUpdate = cues.needsUpdate = true;
  };
}

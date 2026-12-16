import * as THREE from 'three';
import { randomSequence } from './graphics.js';

function particles(count, seed, uniforms, vertexShader, fragmentShader) {
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2, 2));
  const random = randomSequence(seed);
  const data = Float32Array.from({ length: count * 4 }, random);
  geometry.setAttribute('drop', new THREE.InstancedBufferAttribute(data, 4));
  geometry.instanceCount = count;
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

function fallingDrops(uniforms) {
  // Each box repeats in world space. Fade the drops out before they reach its boundary.
  const mesh = particles(13800, 109, uniforms, `
    attribute vec4 drop;
    uniform float seconds, height;
    uniform vec3 cameraSpeed;
    varying vec2 local;
    varying float opacity;
    void main() {
      float size = gl_InstanceID < 2900 ? 6. : gl_InstanceID < 7800 ? 16. : 40.;
      vec3 speed = vec3(1.6 + .6 * drop.x, -4.1 - 2.8 * drop.w, -.87 + .25 * drop.z);
      vec3 delta = (fract(drop.xyz + (seconds * speed - cameraPosition) / size + .5) - .5) * size;
      vec3 eye = mat3(viewMatrix) * delta;
      float range = length(delta);
      if (eye.z > -.27 || range >= .499 * size) {
        gl_Position = vec4(2., 2., 2., 1.);
        return;
      }
      // Project the relative velocity onto the image plane for an 8 ms exposure.
      vec3 motion = mat3(viewMatrix) * (speed - cameraSpeed);
      vec2 path = (motion.xy - eye.xy * motion.z / eye.z) * .004;
      float travel = length(path);
      vec2 direction = travel > 1.e-5 ? path / travel : vec2(0., 1.);
      float radius = .00034 + .00068 * drop.w;
      float width = max(radius, -eye.z * 2.3 / (height * projectionMatrix[1][1]));
      float fade = smoothstep(.36, .93, range) * (1. - smoothstep(.34, .499, range / size));
      opacity = fade * (.11 + .25 * drop.w) * sqrt(radius / width);
      opacity *= inversesqrt(1. + 7. * travel);
      local = position.xy;
      eye.xy += vec2(direction.y, -direction.x) * width * local.x
        + direction * min(-eye.z * .095, travel + width) * local.y;
      gl_Position = projectionMatrix * vec4(eye, 1.);
    }`, `
    uniform vec3 scatter;
    varying vec2 local;
    varying float opacity;
    void main() {
      float line = 1. - smoothstep(.0, 1., abs(local.x));
      float fade = 1. - smoothstep(.22, 1., abs(local.y));
      gl_FragColor = vec4(scatter * (1.13 + .27 * local.y), opacity * line * fade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`);
  mesh.name = 'Light rain';
  mesh.renderOrder = 3;
  return mesh;
}

function visorDrops(uniforms) {
  // A small drop adheres to the visor. Air carries a large drop toward the side of the helmet.
  const mesh = particles(330, 877, uniforms, `
    attribute vec4 drop;
    uniform float seconds, airflow, aspect;
    varying vec2 local, uvCenter, radius;
    varying float opacity, skew;
    void main() {
      float mass = drop.z * drop.z;
      float age = fract(drop.w + seconds * (.15 + .31 * drop.x) + airflow * (.08 + .52 * mass));
      vec2 origin = drop.xy * 2. - 1.;
      float slide = smoothstep(.27, .96, age) * smoothstep(.28, .78, mass);
      vec2 p = origin + slide * vec2(origin.x * .27, -.069 + .097 * drop.w);
      p.x += .0028 * sin(p.y * 227. + drop.z * 42.) * slide;
      uvCenter = p * .5 + .5;
      skew = drop.w - .5;
      float size = (.00095 + .0081 * mass) * (.77 + .39 * drop.y);
      radius = size * vec2(1. / aspect, 1. + .45 * slide);
      float center = length(vec2(p.x * aspect, p.y - .14));
      opacity = smoothstep(0., .037, age) * (1. - smoothstep(.81, 1., age));
      opacity *= (.21 + .76 * smoothstep(.09, .66, center)) * (.34 + .43 * drop.z);
      local = position.xy * 1.31;
      gl_Position = vec4(p + 2. * radius * local, 0., 1.);
    }`, `
    uniform sampler2D image;
    uniform vec3 scatter;
    varying vec2 local, uvCenter, radius;
    varying float opacity, skew;
    void main() {
      vec2 p = local;
      p.x += skew * .22 * p.y * p.y;
      p.y *= 1. - .093 * p.y + .052 * sin(3.7 * p.x + skew * 8.);
      float r2 = dot(p, p);
      float cover = 1. - smoothstep(.48, 1.31, r2);
      if (cover < .002) discard;
      vec3 normal = normalize(vec3(p, sqrt(max(.025, 1. - .88 * r2))));
      vec3 ray = refract(vec3(0., 0., -1.), normal, 1. / 1.333);
      vec2 uv = uvCenter + 22. * radius * ray.xy;
      // The eye focuses beyond the visor. Soften the small, inverted image in each bead.
      vec3 color = texture2D(image, uv).rgb * .5;
      color += .25 * (texture2D(image, uv + radius).rgb + texture2D(image, uv - radius).rgb);
      float rim = smoothstep(.39, .92, r2);
      float glint = pow(max(0., dot(normal, vec3(-.32, .45, .834))), 28.);
      color *= .87 - .64 * rim;
      color += scatter * (glint * 1.95 + rim * .39 * max(0., -p.y));
      gl_FragColor = vec4(color, opacity * cover);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`);
  mesh.material.depthTest = false;
  mesh.name = 'Visor droplets';
  return mesh;
}

export function createRain(group) {
  const scatter = new THREE.Color(), previous = new THREE.Vector3(), cameraSpeed = new THREE.Vector3();
  const uniforms = {
    scatter: { value: scatter }, cameraSpeed: { value: cameraSpeed }, seconds: { value: 0 },
    height: { value: 1 }, airflow: { value: 0 }, aspect: { value: 1 }, image: { value: null },
  };
  const drops = fallingDrops(uniforms), visor = visorDrops(uniforms);
  // The visor has its own draw pass and is outside the scene.
  drops.material.addEventListener('dispose', () => {
    visor.material.dispose();
    visor.geometry.dispose();
  });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  group.add(drops);
  let last;
  function reset() {
    last = undefined;
    uniforms.airflow.value = 0;
  }
  function update(camera, { time, speed, height, quality, view, lightSpray }) {
    const dt = time - last;
    if (dt > 0 && dt <= .15) {
      cameraSpeed.subVectors(camera.position, previous).divideScalar(dt);
      if (cameraSpeed.lengthSq() > 90 * 90) cameraSpeed.setScalar(0);
      uniforms.airflow.value += dt * Math.min(3, speed * speed / 625);
    } else if (time !== last) cameraSpeed.setScalar(0);
    previous.copy(camera.position);
    last = time;
    lightSpray(camera.position, scatter);
    uniforms.seconds.value = time;
    uniforms.height.value = height;
    uniforms.aspect.value = camera.aspect;
    drops.geometry.instanceCount = quality === 0 ? 13800 : 7800;
    drops.visible = !reduced.matches && quality < 2;
    visor.visible = drops.visible && view === 'Driver';
  }
  function expose(renderer, camera, image) {
    if (!visor.visible) return;
    const clear = renderer.autoClear;
    try {
      renderer.autoClear = false;
      uniforms.image.value = image;
      renderer.render(visor, camera);
    } finally {
      uniforms.image.value = null;
      renderer.autoClear = clear;
    }
  }
  function dispose() {
    group.remove(drops);
    drops.material.dispose();
    drops.geometry.dispose();
  }
  return { update, expose, reset, dispose };
}

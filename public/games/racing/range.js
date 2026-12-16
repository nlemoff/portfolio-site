import * as THREE from 'three';
import { readMesh } from './scenery.js';
import { cascades } from './assets/cascades.js';

// Linear skylight and air color for the four Ridge panoramas.
const atmosphere = {
  alpine:   { sky: [.215, .305, .443], air: [.31, .49, .74], density: .030, glare: .215 },
  amber:    { sky: [.095, .095, .152], air: [.25, .148, .144], density: .031, glare: .044 },
  overcast: { sky: [.46, .576, .704], air: [.323, .424, .523], density: .048, glare: 0 },
  twilight: { sky: [.048, .082, .14], air: [.039, .06, .118], density: .041, glare: 0 },
};

export function buildRange({ scene, trackId, sky, surfaces }, sun, redraw) {
  if (trackId !== 'ridge') return;
  const preset = atmosphere[sky.name];
  const map = new THREE.TextureLoader().load('./assets/cascades.webp', () => {
    if (!mesh.parent) return;
    mesh.visible = true;
    redraw();
  }, undefined, () => console.warn('Time Trial could not load cascades.webp.'));
  map.name = 'cascades';
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(readMesh(cascades), new THREE.ShaderMaterial({
    uniforms: {
      relief: { value: map },
      stone: { value: surfaces.stone },
      skylight: { value: preset.sky },
      air: { value: preset.air },
      density: { value: preset.density },
      glare: { value: preset.glare },
      mist: { value: scene.fog.color },
      sunDir: { value: sun.position.clone().sub(sun.target.position).normalize() },
      sunlight: { value: sun.color.clone().multiplyScalar(sun.intensity * sun.userData.contrast / Math.PI) },
    },
    vertexShader: `
      attribute vec3 mask;
      uniform vec3 sunDir;
      varying vec4 coords;
      varying vec4 view;
      varying vec3 tint;
      void main() {
        vec3 surface = (modelMatrix * vec4(position, 1.)).xyz;
        float radius = length(surface.xz);
        coords = vec4(uv, uv.x * 80. + .00067 * radius + surface.y * .00040,
          -.00184 * surface.y + uv.x * 10. - radius * .00064);
        coords.zw += .14 * sin(surface.xz * .009 + surface.zx * .005);
        vec3 ray = surface - cameraPosition;
        float distanceKm = length(ray) * .001;
        vec3 direction = normalize(ray);
        float alignment = max(0., dot(direction, sunDir));
        view = vec4(distanceKm, direction.y, pow(alignment, 9.), normal.y);

        // Conifers, pasture and mineral color vary with elevation and slope.
        vec3 rock = mix(vec3(.72, .80, .85), vec3(1.12, 1., .91), mask.b);
        tint = mix(rock, vec3(.57, 1.09, .76), mask.r);
        tint = mix(tint, vec3(.86, 1.09, .48), mask.g);

        // Compress only depth. The camera sees the original perspective across the entire basin.
        vec3 eye = mat3(viewMatrix) * ray;
        gl_Position = projectionMatrix * vec4(eye, 2. - eye.z / 1520.);
      }
    `,
    fragmentShader: `
      uniform sampler2D relief, stone;
      uniform vec3 skylight, sunlight, sunDir, mist, air;
      uniform float density, glare;
      varying vec4 coords;
      varying vec4 view;
      varying vec3 tint;
      void main() {
        // The map holds diffuse skylight and two sun angles. Each channel includes albedo.
        vec3 light = texture2D(relief, coords.xy).rgb;
        light *= light;
        float sun = mix(light.b, light.g, smoothstep(.19, .33, sunDir.y));
        float snow = smoothstep(.23, .62, max(light.r, sun));
        vec3 color = light.r * skylight + sun * sunlight;
        vec2 grainUV = mat2(.7, .9, -.9, .7) * coords.zw;
        float strata = texture2D(stone, grainUV).r;
        float fractures = texture2D(stone, coords.zw).r;
        float grain = clamp(.39 + 2.58 * fractures + 2.49 * strata, .37, 2.05);
        float brightness = mix(grain, 1., snow * .62);
        color *= mix(tint, vec3(.97, .99, 1.), snow) * brightness;
        color *= .81 + .24 * view.w;
        float column = view.x * (.93 + .138 * max(0., view.x - 4.));
        float haze = 1. - exp(-column * density * (1.28 - 1.85 * view.y));
        // Vary the base of the haze with the depth of the valley below each ridge.
        float floorMist = 1. - smoothstep(-.035, .123 + .035 * haze, view.y);
        color = mix(color, air, haze);
        color = mix(color, mist, floorMist * (.78 + .22 * floorMist));
        color += glare * view.z * vec3(1., .73, .5);
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  mesh.name = 'North Cascades';
  mesh.scale.set(16384, 4096, 16384);
  mesh.visible = false;
  mesh.renderOrder = 9;
  scene.add(mesh);
}

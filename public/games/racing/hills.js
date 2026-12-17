import * as THREE from '../vendor/three.module.min.js';
import { terrainGrid } from './geometry.js';

// Each map starts beyond the circuit. Its rows have equal intervals in log distance.
// Alpha stores height divided by radius. The RGB channels hold the color and local shade.
const fields = {
  spa:       { inner: 417, extent: 8.7,  slope: .32  },
  donington: { inner: 448, extent: 7.45, slope: .147 },
  michigan:  { inner: 355, extent: 6.7,  slope: .092 },
  monza:     { inner: 462, extent: 16,   slope: .259 },
};

function landscape({ inner, extent, slope }) {
  // Only the two texels beside each of the 25 rings contain the elevation samples.
  const rings = 24, sectors = 1536;
  const geometry = terrainGrid(rings, sectors);
  const { position, uv } = geometry.attributes;
  const radius = Array.from({ length: rings + 1 }, (_, i) => inner * extent ** (i / rings));
  for (let i = 0, index = 0; i <= sectors; i++) {
    const angle = (i % sectors) * (2 * Math.PI / sectors);
    const x = Math.cos(angle), z = Math.sin(angle);
    for (let j = 0; j <= rings; j++, index++) {
      const r = radius[j];
      position.setXYZ(index, r * x, r * slope, r * z);
      uv.setXY(index, i / sectors, j / rings);
    }
  }
  return geometry;
}

export function buildHills({ scene, trackId, track, surfaces }, sun) {
  const direction = sun.position.clone().sub(sun.target.position).normalize();
  const strength = Math.min(1, sun.intensity / 3);
  const material = new THREE.ShaderMaterial({
    defines: trackId === 'spa' ? { FOREST_HILLS: 1 } : {},
    uniforms: {
      relief: { value: surfaces.relief },
      detailMap: { value: trackId === 'spa' ? surfaces.venue : surfaces.stone },
      mist: { value: scene.fog.color },
      sunDir: { value: direction },
      sunColor: { value: sun.color.clone().multiplyScalar(strength * .9) },
      sky: { value: new THREE.Vector3(.27, .34, .48).multiplyScalar(.15 + .85 * strength) },
    },
    vertexShader: `
      uniform sampler2D relief;
      uniform vec3 sunDir;
      varying vec4 coords;
      varying vec2 air;
      void main() {
        vec3 point = position;
        point.y *= textureLod(relief, uv, 0.).a - .17;
        // Map detail across the slope. A steep face can span only a few rows of the height map.
        float radius = length(point.xz);
        coords = vec4(uv, uv.x * 19. + radius * .00053, point.y * .0061 + radius * .0024);
        coords.zw += .11 * sin(point.xz * .012 + point.zx * .007);
        vec3 ray = point - cameraPosition;
        vec3 direction = normalize(ray);
        float km = length(ray) * .001;
        float valley = 1. - smoothstep(.0, .12, direction.y);
        air.x = exp(-(.16 * km + .42 * sqrt(km) + .35 * valley));
        air.y = pow(max(dot(sunDir, direction), 0.), 14.);
        // Retain parallax across the valley. Compress only the distance for the far clip plane.
        vec3 eye = mat3(viewMatrix) * ray;
        gl_Position = projectionMatrix * vec4(eye, 1.08 - eye.z / 1460.);
      }
    `,
    fragmentShader: `
      uniform sampler2D relief, detailMap;
      uniform vec3 mist, sunColor, sky;
      varying vec4 coords;
      varying vec2 air;
      void main() {
        vec3 surface = texture2D(relief, coords.xy).rgb;
        vec3 terrain = surface * surface * (sky + sunColor);
        #ifdef FOREST_HILLS
          vec2 p = coords.zw;
          vec2 edge = smoothstep(vec2(.0), vec2(.13), .5 - abs(fract(p) - .5));
          float crowns = mix(texture2D(detailMap, p + .5).g, texture2D(detailMap, p).g, edge.x * edge.y);
          terrain *= clamp(.15 + 3.3 * crowns, .31, 2.08);
        #else
          float stone = texture2D(detailMap, coords.zw * 2.).r;
          terrain *= clamp(.65 + 3.2 * stone, .65, 1.62);
        #endif
        vec3 haze = mist * vec3(.84, .91, .98) + .18 * air.y * sunColor;
        gl_FragColor = vec4(mix(haze, terrain, air.x), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const field = fields[trackId];
  const inner = track?.extent ? track.extent + 160 : field.inner;
  const extent = field.inner * field.extent / inner;
  const mesh = new THREE.Mesh(landscape({ ...field, inner, extent }), material);
  mesh.name = 'Surrounding hills';
  mesh.visible = surfaces.relief.image.width > 1;
  mesh.renderOrder = 9;
  scene.add(mesh);
  return mesh;
}

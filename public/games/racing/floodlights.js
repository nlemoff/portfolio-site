import * as THREE from 'three';
import { batchParts } from './graphics.js';
import { lampPositions, cellSize, lightGrid } from './lamps.js';

// A luminaire contains six independent LED modules. Average the gaps and
// individual cells when they are smaller than a pixel at the far end of a straight.
function lens() {
  return new THREE.ShaderMaterial({
    vertexShader: `
      varying vec2 panel;
      varying float intensity;
      void main() {
        vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.);
        float facing = dot(normalize(cameraPosition - instanceMatrix[3].xyz), instanceMatrix[2].xyz);
        intensity = (.15 + 16. * smoothstep(.04, .9, facing)) * exp(-.000012 * p.z * p.z);
        panel = uv * vec2(3., 2.);
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: `
      varying vec2 panel;
      varying float intensity;
      void main() {
        vec2 uv = fract(panel), edge = min(uv, 1. - uv);
        vec2 tile = smoothstep(vec2(.033, .048) - fwidth(panel), vec2(.046, .063) + fwidth(panel), edge);
        vec2 led = panel * vec2(12., 8.);
        float detail = 1. - smoothstep(.2, .65, max(fwidth(led.x), fwidth(led.y)));
        float diode = 1. - smoothstep(.19, .5, length(fract(led) - .5));
        float aperture = mix(tile.x * tile.y, .79, smoothstep(.08, .45, fwidth(panel.y)));
        gl_FragColor = vec4(vec3(.91, .964, 1.) * intensity * aperture * mix(1., .09 + 2.45 * diode, detail), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

// Local scatter falls off with the viewing angle. Depth testing puts the halo
// behind the car and lets the real light sources appear in road reflections.
function glare() {
  return new THREE.ShaderMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: `
      varying vec2 delta;
      varying float strength;
      void main() {
        vec3 eye = cameraPosition - instanceMatrix[3].xyz;
        vec4 center = modelViewMatrix * instanceMatrix[3];
        float facing = dot(normalize(eye), instanceMatrix[2].xyz);
        strength = smoothstep(.015, .72, facing) * exp(-.000014 * dot(eye, eye));
        delta = position.xy;
        center.xy += delta * (5.6 + .012 * length(eye));
        center.z += .42;
        gl_Position = projectionMatrix * center;
      }
    `,
    fragmentShader: `
      varying vec2 delta;
      varying float strength;
      void main() {
        float r = length(delta);
        float ray = max(0., 1. - 31. * abs(delta.y));
        float halo = (1. - smoothstep(.29, 1., r)) / (1. + 42. * r * r);
        float glow = .54 * halo + ray * ray * .16 * pow(max(0., 1. - abs(delta.x)), 2.);
        gl_FragColor = vec4(vec3(.63, .81, 1.), strength * glow);
        #include <colorspace_fragment>
      }
    `,
  });
}

function fixtures(scene, lamps) {
  const steel = new THREE.MeshStandardMaterial({ color: 0x87929e, metalness: .55, roughness: .44 });
  const casing = new THREE.MeshStandardMaterial({ color: 0x414b58, metalness: .47, roughness: .54 });
  const upright = new THREE.Group(), head = new THREE.Group();
  function box(group, material, width, height, depth, x, y, z) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    part.position.set(x, y, z);
    group.add(part);
  }
  // The flared base, service cover, and upper yoke stay vertical on banked ground.
  const mast = [[.298,.17], [.298,.213], [.198,.213], [.164,.42], [.09,15.38],
    [.12,15.38], [.12,15.5], [.083,15.5], [.083,15.76]].map(([r, h]) => new THREE.Vector2(r, h));
  upright.add(new THREE.Mesh(new THREE.LatheGeometry(mast, 20), steel));
  box(upright, casing, .64, .34, .64, 0, .01, 0);
  box(upright, casing, .14, .45, .036, 0, 1.26, .157);
  box(upright, steel, 1.48, .105, .18, 0, 15.65, -.37);
  box(upright, steel, .135, .135, .63, 0, 15.65, -.21);
  for (const side of [-1, 1]) {
    box(upright, steel, .09, 1.07, .115, .68 * side, 16.16, -.37);
    box(upright, steel, .107, .31, .48, .68 * side, 16.65, -.19);
    for (const end of [-1, 1]) box(upright, steel, .037, .044, .037, side * .17, .227, end * .17);
  }
  for (const x of [-.86, 0, .86]) {
    for (const y of [-.32, .32]) {
      box(head, casing, .84, .61, .23, x, y, 0);
      box(head, steel, .85, .62, .042, x, y, .12);
      for (let i = -2; i <= 2; i++) box(head, casing, .045, .535, .09, x + .15 * i, y, -.153);
    }
  }
  for (const side of [-1, 1]) box(head, steel, 2.48, .072, .073, 0, .35 * side, -.22);
  batchParts(upright);
  batchParts(head);
  const glass = new THREE.PlaneGeometry(2.58, 1.28);
  glass.translate(0, 0, .159);
  head.add(new THREE.Mesh(glass, lens()), new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glare()));
  const pose = new THREE.Object3D();
  for (const group of [upright, head]) {
    for (const part of group.children) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, lamps.length);
      mesh.name = group === head ? 'Floodlights' : 'Floodlight towers';
      for (const [i, lamp] of lamps.entries()) {
        pose.position.set(lamp.x, group === head ? lamp.y : lamp.ground, lamp.z);
        pose.rotation.set(group === head ? Math.asin(-lamp.dy) : 0, Math.atan2(lamp.dx, lamp.dz), 0, 'YXZ');
        pose.updateMatrix();
        mesh.setMatrixAt(i, pose.matrix);
      }
      scene.add(mesh);
    }
  }
}

// Keep one sampler for the full circuit. Most cells use two or three entries.
// All lookups use world coordinates, including the road mirror and clear coat.
const lightField = `
  uniform highp sampler2D lampGrid;
  uniform vec4 lampBounds;
  uniform float lampPower;
  ivec2 lampCell(vec3 world) {
    vec2 p = floor((world.xz - lampBounds.xy) / ${cellSize}.);
    if (any(lessThan(p, vec2(0.))) || any(greaterThanEqual(p, lampBounds.zw))) return ivec2(0, 1);
    return ivec2(p) * ivec2(2, 1) + ivec2(0, 2);
  }
  float beamLight(int id, vec3 point, out vec3 dir) {
    vec3 toLamp = texelFetch(lampGrid, ivec2(id, 0), 0).xyz - point;
    float r2 = max(dot(toLamp, toLamp), 4.);
    dir = toLamp * inversesqrt(r2);
    vec3 aim = texelFetch(lampGrid, ivec2(id, 1), 0).xyz;
    float beam = smoothstep(.46, .875, dot(-dir, aim));
    return lampPower * beam * (1. - smoothstep(42., 60., sqrt(r2))) / r2;
  }
`;

const direct = `
  #include <lights_fragment_begin>
  #ifdef RE_Direct
    vec3 point = cameraPosition - vViewPosition * mat3(viewMatrix);
    vec3 receiverNormal = nonPerturbedNormal * mat3(viewMatrix);
    ivec2 cell = lampCell(point);
    vec4 ids = texelFetch(lampGrid, cell, 0);
    #ifdef STANDARD
      // Each bank of lamps covers a finite angle on a polished panel.
      PhysicalMaterial lampMaterial = material;
      lampMaterial.roughness = max(lampMaterial.roughness, .17);
      #ifdef USE_CLEARCOAT
        lampMaterial.clearcoatRoughness = max(lampMaterial.clearcoatRoughness, .15);
      #endif
    #else
      #define lampMaterial material
    #endif
    for (int j = 0; j < 8; j++) {
      if (j == 4) ids = texelFetch(lampGrid, cell + ivec2(1, 0), 0);
      int id = int(ids[j % 4]);
      if (id == 0) break;
      vec3 lightDir;
      float power = beamLight(id, point, lightDir);
      directLight.direction = mat3(viewMatrix) * lightDir;
      if (power <= 0. || dot(directLight.direction, geometryNormal) <= 0.) continue;
      directLight.visible = true;
      directLight.color = vec3(.918, .965, 1.) * power * lampVisibility(float(id), point, receiverNormal);
      RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, lampMaterial, reflectedLight);
    }
    #undef lampMaterial
  #endif
`;

const foliage = `
  #include <fog_vertex>
  #ifdef USE_INSTANCING_COLOR
    vec3 point = cameraPosition + mvPosition.xyz * mat3(viewMatrix);
    vec4 ids = texelFetch(lampGrid, lampCell(point), 0);
    float spill = 0.;
    for (int j = 0; j < 4; j++) {
      if (ids[j] == 0.) break;
      vec3 dir;
      spill += beamLight(int(ids[j]), point, dir);
    }
    vColor.rgb *= vec3(.07, .105, .185) + vec3(.135, .148, .16) * min(spill, 3.8);
  #endif
`;

export function installFloodlights(circuit) {
  const lamps = lampPositions(circuit);
  const grid = lightGrid(lamps);
  fixtures(circuit.scene, lamps);
  const texture = new THREE.DataTexture(grid.data, grid.width, grid.height, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  // Adjust for tower spacing and road width. The centerline receives the same mean light at each circuit.
  const intensity = { ridge: 1180, michigan: 825, spa: 980, monza: 1080, donington: 1050 };
  const uniforms = {
    lampPower: { value: intensity[circuit.trackId] },
    lampGrid: { value: texture },
    lampBounds: { value: new THREE.Vector4(grid.left, grid.top, grid.columns, grid.rows) },
  };
  function prepare(shader, material, carShadow) {
    if (material.isMeshBasicMaterial && material.map?.name.endsWith('-sprays')) {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = lightField + shader.vertexShader.replace('#include <fog_vertex>', foliage);
    } else if (shader.fragmentShader.includes('#include <lights_fragment_begin>')) {
      carShadow.prepareFloodlights(shader);
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = lightField + shader.fragmentShader.replace('#include <lights_fragment_begin>', direct);
    }
  }
  const irradiance = point => uniforms.lampPower.value * grid.irradiance(point);
  return { prepare, irradiance, shadowSources: grid.shadowSources, dispose: () => texture.dispose() };
}

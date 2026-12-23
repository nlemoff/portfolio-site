import * as THREE from '../vendor/three.module.min.js';
import { textureQueue } from './texture-queue.js';

// Generate only the levels that the shader can read. Use the renderer's texture cache in r170.
export function limitMipLevels(renderer, target, lastLevel) {
  if (THREE.REVISION !== '170' || Math.max(target.width, target.height) < 2 ** (lastLevel + 1)) return;
  renderer.initRenderTarget(target);
  const gl = renderer.getContext();
  const texture = renderer.properties.get(target.texture).__webglTexture;
  renderer.state.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, lastLevel);
  renderer.state.unbindTexture();
}

export function canvasTex(width, height, draw, repeat = false) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // Three.js reads these pixels back for the texture upload.
  draw(canvas.getContext('2d', { willReadFrequently: true }), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function randomSequence(seed) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

// Use the same race time and gusts for grass and branches. The two rates match the flags.
export function prepareWind(shader, time) {
  shader.uniforms.windTime = time;
  shader.vertexShader = `
    uniform float windTime;
    float windAt(vec3 point) {
      vec2 phase = vec2(dot(point.xz, vec2(.48, -.36)), dot(point, vec3(1.62, .43, .96)));
      return dot(sin(phase - windTime * vec2(2.1, 5.3)), vec2(.76, .24));
    }
  ` + shader.vertexShader;
}

// Use the color of the material until its texture is available. The circuit also works offline
// if the browser has only part of the texture set in its cache.
export function loadSurfaces(renderer, redraw, trackId, lighting) {
  const uploads = textureQueue(renderer);
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const files = new THREE.FileLoader().setResponseType('blob');
  const images = new THREE.ImageLoader();
  function load(texture, name) {
    const url = './assets/' + name + '.webp';
    let current = true;
    function cancel(event) {
      // A reset releases the GPU handles. The scene still needs its source images.
      if (event && renderer.getContext().isContextLost()) return;
      current = false;
      texture.removeEventListener('dispose', cancel);
    }
    texture.addEventListener('dispose', cancel);
    function fail(error) {
      cancel();
      console.warn('Time Trial could not load ' + name + '.webp.', error);
    }
    function ready(image, source) {
      if (!current) return;
      cancel();
      // WebGL cannot resize immutable storage after a draw uses the one-pixel fallback.
      texture.dispose();
      texture.image = image;
      texture.needsUpdate = true;
      if (source) uploads.queue(texture, source);
      redraw(texture);
    }
    // The offline package embeds images as data URLs. A separate local file can block fetch.
    const localFile = location.protocol === 'file:' && !files.manager.resolveURL(url).startsWith('data:');
    if (!globalThis.createImageBitmap || localFile) {
      images.load(url, ready, undefined, fail);
      return;
    }
    // A Blob lets the bitmap decoder work outside the main thread.
    files.load(url, source => {
      if (!current) return;
      const local = URL.createObjectURL(source);
      images.load(local, image => {
        URL.revokeObjectURL(local);
        ready(image, source);
      }, undefined, error => {
        URL.revokeObjectURL(local);
        fail(error);
      });
    }, undefined, fail);
  }
  function read(name, placeholder, repeat = false, colorSpace = THREE.SRGBColorSpace) {
    const texture = new THREE.Texture();
    load(texture, name);
    const pixel = document.createElement('canvas');
    pixel.width = pixel.height = 1;
    const context = pixel.getContext('2d');
    context.fillStyle = placeholder;
    context.fillRect(0, 0, 1, 1);
    texture.image = pixel;
    texture.name = name;
    texture.needsUpdate = true;
    texture.colorSpace = colorSpace;
    if (repeat) {
      texture.anisotropy = anisotropy;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    }
    return texture;
  }
  // The branch meshes store tiled coordinates at 1/32 scale in two unsigned shorts.
  const vegetation = {};
  for (const name of ['oak', 'maple', 'birch', 'fir', 'pine']) {
    const color = read(name + '-bark', '#44352d', true);
    const relief = read(name + '-bark-normal', '#8080ff', true, THREE.NoColorSpace);
    color.repeat.set(32, name === 'birch' ? 25.6 : 32);
    relief.repeat.copy(color.repeat);
    vegetation[name + 'Bark'] = color;
    vegetation[name + 'Relief'] = relief;
  }
  for (const name of ['oak', 'maple', 'fir', 'pine', 'brush']) {
    const sprays = read(name + '-sprays', 'transparent');
    sprays.anisotropy = Math.min(4, anisotropy);
    vegetation[name + 'Sprays'] = sprays;
  }
  const hair = read('hair', 'black', false, THREE.NoColorSpace);
  hair.format = THREE.RedFormat;
  const initial = lightingPreset(trackId, lighting);
  function panorama(name, placeholder = '#8ab6d5') {
    const map = read(name, placeholder);
    // Preload can upload the sampler before the circuit exists.
    map.wrapS = THREE.RepeatWrapping;
    return map;
  }
  function mountains(id, sky, current) {
    if (id === 'ridge' && sky !== 'alpine') return current ?? panorama('ridgeline', 'transparent');
    current?.dispose();
    return null;
  }
  function reliefMap(id, current) {
    const name = id === 'ridge' ? 'cascades' : id + '-hills';
    if (current?.name === name) return current;
    current?.dispose();
    const map = read(name, '#485663', false, THREE.NoColorSpace);
    map.wrapS = THREE.RepeatWrapping;
    map.anisotropy = 4;
    return map;
  }
  function venueMap(id, current) {
    const name = { monza: 'banking', donington: 'sandstone', michigan: 'canopy', spa: 'woodland' }[id];
    if (current?.name === name) return current ?? null;
    current?.dispose();
    if (name === 'canopy') return read(name, '#e3e3e4');
    if (name === 'woodland') return read(name, '#454545', true, THREE.NoColorSpace);
    return name ? read(name, '#9e9280', true) : null;
  }
  return {
    setVisible: uploads.setVisible,
    get decoding() { return uploads.decoding; },
    sky: panorama(initial.sky),
    probe: read(initial.probe, '#353d47'),
    ridge: mountains(trackId, initial.sky),
    relief: reliefMap(trackId),
    venue: venueMap(trackId),
    water: null,
    selectSurface(handling) {
      if (handling === 'damp') {
        this.water ??= read('damp', '#808080', true, THREE.NoColorSpace);
      } else if (this.water) {
        this.water.dispose();
        this.water = null;
      }
    },
    selectSky(id, choice) {
      const { sky, probe } = lightingPreset(id, choice);
      this.ridge = mountains(id, sky, this.ridge);
      this.relief = reliefMap(id, this.relief);
      this.venue = venueMap(id, this.venue);
      if (this.sky.name !== sky) {
        this.sky.dispose();
        this.sky = panorama(sky);
      }
      if (this.probe.name !== probe) {
        this.probe.dispose();
        this.probe = read(probe, '#353d47');
      }
    },
    asphalt: read('asphalt', '#444646', true),
    normal: read('asphalt-normal', '#8080ff', true, THREE.NoColorSpace),
    grass: read('grass', '#647c32', true),
    meadow: read('field', '#808080', true, THREE.NoColorSpace),
    dirt: read('dirt', '#64523f', true),
    rail: read('rail', '#a5a9ab', true),
    zinc: read('zinc', '#33839c', true, THREE.NoColorSpace),
    concrete: read('concrete', '#80cc80', true, THREE.NoColorSpace),
    paint: read('paint', '#e0e0e0', true, THREE.NoColorSpace),
    padding: read('padding', '#809c74', true, THREE.NoColorSpace),
    stone: read('stone', '#716b50', true),
    ...vegetation,
    visitors: read('visitors', '#434658'),
    hair,
    footprints: read('footprints', 'black', false, THREE.NoColorSpace),
    tools: read('tool-board', '#252d38'),
    driver: read('driver', '#090a0c'),
    glove: read('gauntlet', '#1f2430'),
    gloveRelief: read('gauntlet-relief', '#78cf78', false, THREE.NoColorSpace),
    sleeve: read('sleeve', '#202329'),
    sleeveFolds: read('sleeve-folds', '#777777', false, THREE.NoColorSpace),
    wheelFace: read('wheel-face', '#25272c'),
    wheelGrain: read('wheel-grain', '#b9bfb9', false, THREE.NoColorSpace),
  };
}

// A car or a circuit can use the same geometry, material, or texture on many parts.
export function disposeGroup(group, { sharedTextures = [], extraMaterials = [], extraTextures = [] } = {}) {
  const geometries = new Set(), materials = new Set(extraMaterials), textures = new Set(extraTextures);
  group.traverse(part => {
    if (part.isInstancedMesh) {
      // Three.js clears the link and spring weights on disposal. Keep the CPU data for a context restore.
      const weights = part.morphTexture;
      part.dispose();
      part.morphTexture = weights;
    }
    if (part.isDirectionalLight) part.dispose();
    if (part.geometry) geometries.add(part.geometry);
    if (part.material) materials.add(part.material);
    if (part.customDepthMaterial) materials.add(part.customDepthMaterial);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value?.isTexture) textures.add(value);
    }
    for (const { value } of Object.values(material.uniforms ?? {})) {
      if (value?.isTexture) textures.add(value);
    }
    material.dispose();
  }
  if (group.environment) textures.add(group.environment);
  for (const texture of sharedTextures) textures.delete(texture);
  for (const texture of textures) texture.dispose();
  for (const geometry of geometries) geometry.dispose();
}

// Each image contains the upper 9/16 of a panorama. The coordinates locate its sun in turns and radians.
const sourceSun = {
  alpine: { u: .5995, elevation: .719 },
  meadow: { u: .595215, elevation: .836020, intensity: 2 },
  sky:    { u: .6090, elevation: .283 },
  dusk:   { u: .6000, elevation: .041, intensity: 4 },
  cumulus:{ u: .599609, elevation: .661146, intensity: 4 },
  overcast: { u: .466919, elevation: .605155, intensity: 4 },
  amber:    { u: .604614, elevation: .036049, intensity: 4 },
  twilight: { u: .6, elevation: .178093, intensity: .5 },
};

const daylight = {
  ridge:     { sky: 'alpine', probe: 'pit-sunset', azimuth: -.48, height: .365, light: 0xffd7ad, power: 5.1,  fill: 1.07, fog: 0xaabaca, density: .00228 },
  michigan:  { sky: 'meadow', probe: 'track-day',  azimuth: 1.29, height: 1.08, light: 0xfff4e1, power: 4.15, fill: 1.24, fog: 0xb6c8da, density: .0023 },
  spa:       { sky: 'sky',    probe: 'avenue',     azimuth: -.92, height: .43,  light: 0xfff4e6, power: 3.25, fill: 1.48, fog: 0xb5c6d9, density: .00368 },
  monza:     { sky: 'dusk',   probe: 'pit-sunset', azimuth: .17,  height: .18,  light: 0xffb274, power: 5.65, fill: .77,  fog: 0xe2b49d, density: .0034 },
  donington: { sky: 'cumulus',probe: 'avenue',     azimuth: -1.77,height: .79,  light: 0xffedda, power: 4.35, fill: 1.28, fog: 0xc4d5e4, density: .0036 },
};

const lightingOptions = {
  overcast: {
    sky: 'overcast', probe: 'track-overcast', height: .664, light: 0xe1ecfa,
    power: 1.12, fill: 2.08, fog: 0xb8c4cd, density: .0046,
    contrast: .22, glow: 0, disk: 0, shadowRadius: 12, shadowStrength: .56, reflection: 1.08,
  },
  sunset: {
    sky: 'amber', probe: 'track-amber', height: .17, light: 0xffb979,
    power: 4.4, fill: .98, fog: 0xb8846c, density: .00297,
    contrast: .74, glow: .4, disk: 0, shadowRadius: 2.4, shadowStrength: .93, reflection: .96,
  },
  floodlights: {
    sky: 'twilight', probe: 'track-twilight', height: .18, light: 0xffd8c7,
    power: .25, fill: .65, fog: 0x35445e, density: .00345,
    contrast: .025, glow: 0, disk: 0, reflection: .6,
  },
};

function lightingPreset(trackId, lighting) {
  const track = daylight[trackId];
  if (Object.hasOwn(lightingOptions, lighting)) {
    return { ...lightingOptions[lighting], azimuth: track.azimuth };
  }
  return track;
}

const halfWidth = 37, halfHeight = 27, shadowRange = 214;

// The shadow map follows the car. Fade its perimeter before the receivers leave the map.
const circuitShadows = `
  #include <shadowmap_pars_fragment>
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    float circuitShadow(sampler2D map, vec2 size, float intensity, float bias, float radius, vec4 coord) {
      vec3 p = coord.xyz / coord.w;
      vec3 edge = abs(p * 2. - 1.);
      float strength = intensity * (1. - smoothstep(.62, .985, max(max(edge.x, edge.y), edge.z)));
      if (strength <= 0.) return 1.;
      #ifdef SHADOWMAP_TYPE_PCF_SOFT
        vec2 texel = 1. / size;
        vec2 weight = fract(p.xy * size - .5);
        vec2 uv = p.xy - weight * texel;
        // Follow the receiver plane at each tap. A constant depth leaves bands on sloped body panels.
        vec2 slope = vec2(0.);
        #ifdef STANDARD
          vec3 dx = dFdx(p), dy = dFdy(p);
          float area = dx.x * dy.y - dy.x * dx.y;
          if (abs(area) > 1.e-12) {
            slope = vec2(dx.z * dy.y - dy.z * dx.y, dx.x * dy.z - dy.x * dx.z) * texel / area;
            slope = clamp(slope, -.001, .001);
          }
        #endif
        float z = p.z + bias - dot(slope, weight);
        vec4 gap = z + vec4(0., slope.x, slope.y, slope.x + slope.y) - vec4(
          unpackRGBAToDepth(texture2D(map, uv)),
          unpackRGBAToDepth(texture2D(map, uv + vec2(texel.x, 0.))),
          unpackRGBAToDepth(texture2D(map, uv + vec2(0., texel.y))),
          unpackRGBAToDepth(texture2D(map, uv + texel)));
        vec4 lit = step(gap, vec4(0.));
        float shade = mix(mix(lit.x, lit.y, weight.x), mix(lit.z, lit.w, weight.x), weight.y);
        // Keep contact shadows sharp. On Ultra, distant branches can cover just part of the solar disk.
        if (size.x > 2048.) {
          float height = max(max(gap.x, gap.y), max(gap.z, gap.w));
          for (int i = 0; i < 4; i++) {
            vec2 d = vec2(i < 2 ? -2. : 2., i % 2 == 0 ? -2. : 2.);
            height = max(height, z + dot(d, slope) - unpackRGBAToDepth(texture2D(map, uv + d * texel)));
          }
          float spread = height * ${shadowRange}. * .00465 * radius;
          if (spread > .014) {
            vec2 penumbra = min(spread, .098 * sqrt(radius)) * size / vec2(${halfWidth * 2}., ${halfHeight * 2}.);
            vec2 dir = vec2(.83, .5578);
            float sun = 0.;
            for (int i = 0; i < 12; i++) {
              vec2 d = round(weight + dir * penumbra * sqrt((float(i) + .5) / 12.));
              sun += texture2DCompare(map, uv + d * texel, z + dot(d, slope));
              dir = mat2(-.73737, .67549, -.67549, -.73737) * dir;
            }
            shade = mix(shade, sun / 12., .90 * smoothstep(.014, .045, spread));
          }
        }
        #ifdef CAR_SHADOW
          shade = min(shade, carLight(radius));
        #endif
        return mix(1., shade, strength);
      #else
        return getShadow(map, size, strength, bias, radius, coord);
      #endif
    }
    #define getShadow circuitShadow
  #endif
`;

// A car can move to another scene when its driver selects a new circuit.
const litMaterials = new WeakSet();
function prepareLighting(scene, carShadow, floodlights) {
  function prepareMesh({ receiveShadow, material }) {
    if (!material?.isMaterial || litMaterials.has(material)) return;
    const shaded = !material.isMeshBasicMaterial &&
      (receiveShadow || material.isMeshStandardMaterial || material.isMeshLambertMaterial);
    if (!shaded && !material.fog) return;
    litMaterials.add(material);
    if (floodlights) {
      // These textures include some daylight from the original photographs.
      if (material.map?.name === 'grass') material.color.multiply(new THREE.Color(.64, .47, .69));
    }
    const prepare = material.onBeforeCompile;
    const key = material.customProgramCacheKey() + (shaded ? ':circuitShadow' : ':mist') + (floodlights ? ':floodlights' : '');
    material.customProgramCacheKey = () => key;
    material.onBeforeCompile = (shader, renderer) => {
      prepare.call(material, shader, renderer);
      // A ray to a treetop passes through less ground mist than a ray along the road.
      shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>', `
        #include <fog_vertex>
        #ifdef USE_FOG
          float riseInMist = max(0., dot(viewMatrix[1].xyz, mvPosition.xyz));
          vFogDepth *= .18 + .82 / (1. + .024 * riseInMist);
        #endif
      `);
      if (floodlights) {
        floodlights.prepare(shader, material, carShadow);
        return;
      }
      if (!shaded) return;
      shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', circuitShadows);
      carShadow?.prepare(shader);
    };
  }
  scene.traverse(prepareMesh);
  // A car change replaces the entire model and its materials.
  scene.addEventListener('childadded', ({ child }) => child.traverse(prepareMesh));
}

export function lightCircuit(scene, trackId, { sky: panorama, probe, ridge }, lighting, carShadow, floodlights) {
  const preset = lightingPreset(trackId, lighting);
  const direction = new THREE.Vector3(Math.cos(preset.azimuth), preset.height, Math.sin(preset.azimuth)).normalize();
  const source = sourceSun[preset.sky];
  const offset = source.u - .5 - preset.azimuth / (2 * Math.PI);
  // Shift a low sun with its clouds. Vertical stretch would distort them near the horizon.
  const sunset = source.elevation < .1;
  const elevationScale = sunset ? 1 : Math.tan(source.elevation) / preset.height;
  const horizon = new THREE.Color(preset.fog);
  const sunlight = new THREE.Color(preset.light);
  scene.fog = new THREE.FogExp2(preset.fog, preset.density);
  // Each reflection map has its sun at 0.6 turns. The texture stores one eighth of the linear radiance.
  scene.environmentRotation.y = .2 * Math.PI - preset.azimuth;
  scene.environmentIntensity = 8 * (preset.reflection ?? (preset.probe === 'pit-sunset' ? .87 : 1.12));
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 40, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    defines: ridge ? { RIDGE_SKYLINE: 1 } : {},
    uniforms: {
      panorama: { value: panorama },
      ridge: { value: ridge },
      ridgeOffset: { value: sourceSun.alpine.u - source.u },
      ridgeTint: { value: floodlights ? new THREE.Vector4(.034, .054, .094, .075) : lighting === 'overcast'
        ? new THREE.Vector4(.52, .63, .76, .125)
        : new THREE.Vector4(.22, .135, .175, .012) },
      haze: { value: horizon },
      sunDir: { value: direction },
      offset: { value: offset },
      elevationScale: { value: elevationScale },
      horizonLift: { value: sunset ? source.elevation - Math.atan(preset.height) : 0 },
      radiance: { value: source.intensity ?? 1 },
      warmth: { value: sunlight },
      glow: { value: preset.glow ?? preset.power / 4 },
      disk: { value: preset.disk ?? 1 },
      lowest: { value: preset.sky === 'amber' ? 0 : -.19 },
    },
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: `
      varying vec3 ray;
      uniform sampler2D panorama;
      #ifdef RIDGE_SKYLINE
        uniform sampler2D ridge;
        uniform float ridgeOffset;
        uniform vec4 ridgeTint;
      #endif
      uniform vec3 haze, sunDir, warmth;
      uniform float offset, elevationScale, horizonLift, glow, radiance, disk, lowest;
      void main() {
        vec3 d = normalize(ray);
        float u = .5 + offset + atan(d.z, d.x) / 6.2831853;
        float angle = atan(d.y * elevationScale, length(d.xz));
        // Only the sunset panoramas need a shift near the horizon.
        angle += horizonLift * (1. - smoothstep(.2, .70, angle));
        float v = (.0625 + max(lowest, angle) / 3.14159265) * 16. / 9.;
        // Wrap the horizontal derivatives across the panorama seam.
        vec2 uv = vec2(u, v), dx = dFdx(uv), dy = dFdy(uv);
        dx.x -= round(dx.x);
        dy.x -= round(dy.x);
        vec3 color = radiance * textureGrad(panorama, uv, dx, dy).rgb;
        float mu = max(dot(d, sunDir), 0.);
        float halo = glow * pow(mu, 9.);
        color *= mix(vec3(.82, .92, 1.04), warmth, halo * .65);
        float clearSky = 1.;
        #ifdef RIDGE_SKYLINE
          // The skyline uses the original mountain elevations and premultiplied linear light.
          vec2 coords = vec2(u + ridgeOffset, 4. * d.y + .0625);
          vec4 land = textureGrad(ridge, coords, vec2(dx.x, dFdx(coords.y)), vec2(dy.x, dFdy(coords.y)));
          clearSky -= land.a;
          color = color * clearSky + min(land.rgb, vec3(land.a)) * ridgeTint.rgb + haze * (ridgeTint.a * land.a);
        #endif
        color = mix(haze * .93, color, smoothstep(-.035, .174, d.y));
        color += warmth * (.24 * halo + clearSky * glow * (.58 * pow(mu, 116.) + 2.2 * pow(mu, 1540.)));
        color += vec3(8. * disk * clearSky) * smoothstep(.99995, .999992, mu);
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  sky.frustumCulled = false;
  // Draw the sky after the track. The depth buffer rejects the covered pixels.
  sky.renderOrder = 10;
  const sun = new THREE.DirectionalLight(preset.light, preset.power);
  sun.userData.contrast = preset.contrast ?? 1;
  sun.userData.disk = preset.disk ?? 1;
  sun.position.copy(direction).multiplyScalar(108);
  sun.castShadow = !floodlights;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -halfWidth, right: halfWidth, top: halfHeight, bottom: -halfHeight, near: 1, far: 1 + shadowRange });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -.00006;
  sun.shadow.normalBias = .011;
  sun.shadow.radius = preset.shadowRadius ?? 1;
  sun.shadow.intensity = preset.shadowStrength ?? 1;
  const ambient = new THREE.HemisphereLight(0xcfe4ff, 0xa5907c, preset.fill);
  scene.add(sky, ambient, sun, sun.target);

  // Snap the light to the shadow map texel grid to keep rail and wire shadows stable.
  const right = new THREE.Vector3().crossVectors(sun.up, direction).normalize();
  const up = new THREE.Vector3().crossVectors(direction, right);
  const forward = new THREE.Vector3();
  const focus = sun.target.position;
  function snap(axis, texel) {
    const dist = focus.dot(axis);
    focus.addScaledVector(axis, Math.round(dist / texel) * texel - dist);
  }
  let prepared = false;
  function release() {
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    sun.shadow.needsUpdate = true;
  }
  function update(camera, target, shadowSize = 2048) {
    if (sun.shadow.mapSize.x !== shadowSize) {
      release();
      sun.shadow.mapSize.set(shadowSize, shadowSize);
    }
    if (!prepared) {
      prepareLighting(scene, carShadow, floodlights);
      prepared = true;
    }
    if (!scene.environment && probe?.image.width > 1) {
      probe.mapping = THREE.EquirectangularReflectionMapping;
      scene.environment = probe;
    }
    sky.position.copy(camera.position);
    forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const glare = Math.pow(Math.max(0, forward.dot(direction)), 4) * sun.userData.contrast;
    scene.fog.color.copy(horizon).lerp(sunlight, glare * .48);
    scene.fog.density = preset.density * (1 + glare * .39);
    forward.y = 0;
    focus.copy(target).addScaledVector(forward.normalize(), 9);
    snap(right, 2 * halfWidth / sun.shadow.mapSize.x);
    snap(up, 2 * halfHeight / sun.shadow.mapSize.y);
    sun.position.copy(focus).addScaledVector(direction, 108);
  }
  const directSpray = sun.color.clone().multiplyScalar(.14 * sun.intensity);
  function lightSpray(point, color) {
    const lamps = floodlights?.irradiance(point) ?? 0;
    color.setRGB(.79, .9, 1).multiplyScalar(.27 * preset.fill + .115 * lamps).add(directSpray);
  }
  return { update, release, sun, lightSpray };
}

// A box or rod can share its texture coordinates only with parts that have the same finish.
export function fixedParts(material, mapFinish) {
  const parts = new THREE.Group();
  const up = new THREE.Vector3(0, 1, 0);
  const boxes = new Map(), rods = new Map();
  function mount(geometry, center) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...center);
    parts.add(mesh);
    return mesh;
  }
  function part(name, geometry, center, front) {
    mapFinish(name, geometry, front);
    return mount(geometry, center);
  }
  function box(name, size, center, front) {
    const key = `${name}:${size}:${front}`;
    let geometry = boxes.get(key);
    if (!geometry) {
      geometry = new THREE.BoxGeometry(...size);
      mapFinish(name, geometry, front);
      boxes.set(key, geometry);
    }
    return mount(geometry, center);
  }
  function rod(name, radius, start, end, segments = 12) {
    const a = new THREE.Vector3(...start), b = new THREE.Vector3(...end);
    const length = a.distanceTo(b);
    const key = `${name}:${radius}:${length}:${segments}`;
    let geometry = rods.get(key);
    if (!geometry) {
      geometry = new THREE.CylinderGeometry(radius, radius, length, segments);
      mapFinish(name, geometry);
      rods.set(key, geometry);
    }
    const mesh = mount(geometry, a.clone().lerp(b, .5).toArray());
    mesh.quaternion.setFromUnitVectors(up, b.sub(a).normalize());
  }
  return { parts, mount, part, box, rod };
}

// Merge fixed parts in local space. Keep the wheel hubs, steering, and other moving groups separate.
export function batchParts(group) {
  const materials = new Map();
  for (const part of group.children) {
    if (!part.isMesh || part.children.length || part.isInstancedMesh || part.userData.moving) continue;
    if (!materials.has(part.material)) materials.set(part.material, []);
    materials.get(part.material).push(part);
  }
  const point = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
  for (const [material, parts] of materials) {
    if (parts.length < 2) continue;
    // Write directly to the GPU attribute buffers. The largest batches contain thousands of parts.
    let vertices = 0, indexCount = 0;
    for (const { geometry } of parts) {
      vertices += geometry.attributes.position.count;
      indexCount += geometry.index?.count ?? geometry.attributes.position.count;
    }
    const pos = new Float32Array(vertices * 3), normals = new Float32Array(vertices * 3);
    const uv = new Float32Array(vertices * 2);
    const index = vertices > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
    let base = 0, cursor = 0;
    for (const part of parts) {
      part.updateMatrix();
      normalMatrix.getNormalMatrix(part.matrix);
      const mirrored = part.matrix.determinant() < 0;
      const { position, normal, uv: coords } = part.geometry.attributes;
      // Copy packed float coordinates together. Other formats need the attribute getters.
      const packed = coords?.isBufferAttribute && coords.itemSize === 2 && coords.array instanceof Float32Array;
      if (packed) uv.set(coords.array, 2 * base);
      for (let i = 0; i < position.count; i++) {
        const offset = base + i;
        const j = 3 * offset;
        point.fromBufferAttribute(position, i).applyMatrix4(part.matrix);
        pos[j] = point.x;
        pos[j + 1] = point.y;
        pos[j + 2] = point.z;
        point.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix);
        normals[j] = point.x;
        normals[j + 1] = point.y;
        normals[j + 2] = point.z;
        if (coords && !packed) {
          uv[2 * offset] = coords.getX(i);
          uv[2 * offset + 1] = coords.getY(i);
        }
      }
      const indices = part.geometry.index;
      const count = indices ? indices.count : position.count;
      for (let i = 0; i < count; i += 3) {
        const a = indices ? indices.getX(i) : i;
        const b = indices ? indices.getX(i + 1) : i + 1;
        const c = indices ? indices.getX(i + 2) : i + 2;
        index[cursor++] = base + a;
        index[cursor++] = base + (mirrored ? c : b);
        index[cursor++] = base + (mirrored ? b : c);
      }
      base += position.count;
      group.remove(part);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = parts.some(part => part.castShadow);
    mesh.receiveShadow = parts.some(part => part.receiveShadow);
    group.add(mesh);
  }
}

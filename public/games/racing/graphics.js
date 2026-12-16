import * as THREE from 'three';

export function canvasTex(width, height, draw, repeat = false) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function randomSequence(seed) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

// Use the color of the material until its texture is available. The circuit also works offline
// if the browser has only part of the texture set in its cache.
export function loadSurfaces(renderer, redraw, trackId) {
  const loader = new THREE.TextureLoader();
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  function read(name, placeholder, repeat = false, colorSpace = THREE.SRGBColorSpace) {
    const texture = loader.load('./assets/' + name + '.webp', redraw, undefined, () => {
      console.warn('Time Trial could not load ' + name + '.webp.');
    });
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
  return {
    sky: read(daylight[trackId].sky, '#8ab6d5'),
    asphalt: read('asphalt', '#444646', true),
    normal: read('asphalt-normal', '#8080ff', true, THREE.NoColorSpace),
    grass: read('grass', '#647c32', true),
    broadleaf: read('broadleaf', 'transparent'),
    conifers: read('conifers', 'transparent'),
    undergrowth: read('undergrowth', 'transparent'),
    crowd: read('crowd', 'transparent'),
    garage: read('garage', '#1d222a'),
  };
}

// Match the horizon in the paint and glass to the panorama. Only the small map needs a specular prefilter.
function reflections(panorama, azimuth) {
  const map = canvasTex(768, 384, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    for (const [stop, color] of [[0, '#679ad3'], [.31, '#b8d4ee'], [.46, '#fff7e7'],
      [.50, '#aea695'], [.53, '#6b7077'], [.6, '#4b5058'], [1, '#333339']]) sky.addColorStop(stop, color);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const shift = w * (azimuth / (2 * Math.PI) - .1);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h / 2);
    ctx.clip();
    for (let i = -1; i <= 1; i++) ctx.drawImage(panorama.image, shift + i * w, 0, w, h * 9 / 16);
    ctx.restore();
    const random = randomSequence(211);
    for (let x = 0; x < w; x++) {
      const depth = 6 + (Math.sin(x * .13) + 1) * 7 + random() * 11;
      ctx.fillStyle = random() > .8 ? '#404633' : '#283338';
      ctx.fillRect(x, h / 2 + 3 - depth, 1, depth);
    }
    for (const x of [14, 223, 365, 549, 683]) {
      ctx.fillStyle = '#182332';
      ctx.fillRect(x, h / 2 - 21, 62, 25);
      ctx.fillStyle = '#ced6e1';
      ctx.fillRect(x, h / 2 - 18, 62, 3);
      ctx.fillStyle = '#85999f';
      ctx.fillRect(x, h / 2 - 12, 62, 6);
    }
    ctx.fillStyle = '#bec1c4';
    ctx.fillRect(0, h / 2, w, 2);
  });
  map.mapping = THREE.EquirectangularReflectionMapping;
  return map;
}

const daylight = {
  ridge:     { sky: 'alpine', azimuth: -.48, height: .39, light: 0xffdda5, fog: 0xd4cbbf, density: .00265 },
  michigan:  { sky: 'meadow', azimuth: 1.29, height: .78, light: 0xfff1d9, fog: 0xc3d6e8, density: .0033 },
  spa:       { sky: 'sky', azimuth: -.92, height: .47, light: 0xffe4bd, fog: 0xb7c6d2, density: .0038 },
  monza:     { sky: 'sky', azimuth: .63, height: .47, light: 0xffddad, fog: 0xe2d1bb, density: .0035 },
  donington: { sky: 'meadow', azimuth: -1.47, height: .62, light: 0xffebce, fog: 0xcddce5, density: .0030 },
};

export function lightCircuit(scene, trackId, panorama) {
  const preset = daylight[trackId];
  const direction = new THREE.Vector3(Math.cos(preset.azimuth), preset.height, Math.sin(preset.azimuth)).normalize();
  scene.fog = new THREE.FogExp2(preset.fog, preset.density);
  scene.environmentIntensity = 1.24;
  panorama.wrapS = THREE.RepeatWrapping;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 40, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      panorama: { value: panorama },
      haze: { value: scene.fog.color },
      sunDir: { value: direction },
      azimuth: { value: preset.azimuth },
      elevationScale: { value: preset.sky === 'sky' ? 1 : .75 / Math.atan(preset.height) },
      warmth: { value: new THREE.Color(preset.light) },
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
      uniform vec3 haze, sunDir, warmth;
      uniform float azimuth, elevationScale;
      void main() {
        vec3 d = normalize(ray);
        float u = .60 + (atan(d.z, d.x) - azimuth) / 6.2831853;
        // The texture contains the upper nine sixteenths of the equirectangular panorama.
        float angle = asin(clamp(d.y, -.999, .999));
        float scaled = angle * mix(elevationScale, 1., smoothstep(.42, 1.57, angle));
        float v = (.0625 + scaled / 3.14159265) * 16. / 9.;
        vec3 color = texture2D(panorama, vec2(u, v)).rgb;
        float mu = max(dot(d, sunDir), 0.);
        color = mix(haze * .80, color * vec3(1.03, 1.11, 1.21), smoothstep(-.03, .106, d.y));
        color += warmth * (.18 * pow(mu, 8.) + .48 * pow(mu, 125.));
        color += vec3(1., .91, .68) * (1.86 * pow(mu, 1450.) + 6. * smoothstep(.99984, .99997, mu));
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  sky.frustumCulled = false;
  // Draw the sky last among the opaque objects. The depth buffer rejects the covered pixels.
  sky.renderOrder = 10;
  const sun = new THREE.DirectionalLight(preset.light, 3.35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -37, right: 37, top: 37, bottom: -37, near: 8, far: 215 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -.00009;
  sun.shadow.normalBias = .014;
  const ambient = new THREE.HemisphereLight(0xd9eaff, 0x998777, 1.31);
  scene.add(sky, ambient, sun, sun.target);

  // Snap the light to the shadow map texel grid to keep rail and wire shadows stable.
  const right = new THREE.Vector3().crossVectors(sun.up, direction).normalize();
  const up = new THREE.Vector3().crossVectors(direction, right);
  return function updateLight(camera, target) {
    if (!scene.environment && panorama.image.width > 1) scene.environment = reflections(panorama, preset.azimuth);
    sky.position.copy(camera.position);
    const texel = 74 / sun.shadow.mapSize.x;
    const focus = sun.target.position.copy(target);
    for (const axis of [right, up]) {
      const dist = focus.dot(axis);
      focus.addScaledVector(axis, Math.round(dist / texel) * texel - dist);
    }
    sun.position.copy(focus).addScaledVector(direction, 108);
  };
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
    const pos = [], normals = [], uv = [], index = [];
    for (const part of parts) {
      part.updateMatrix();
      normalMatrix.getNormalMatrix(part.matrix);
      const mirrored = part.matrix.determinant() < 0;
      const base = pos.length / 3;
      const { position, normal, uv: coords } = part.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).applyMatrix4(part.matrix);
        pos.push(point.x, point.y, point.z);
        point.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix);
        normals.push(point.x, point.y, point.z);
        if (coords) uv.push(coords.getX(i), coords.getY(i));
        else uv.push(0, 0);
      }
      const indices = part.geometry.index;
      const count = indices ? indices.count : position.count;
      for (let i = 0; i < count; i += 3) {
        const a = indices ? indices.getX(i) : i;
        const b = indices ? indices.getX(i + 1) : i + 1;
        const c = indices ? indices.getX(i + 2) : i + 2;
        index.push(base + a, base + (mirrored ? c : b), base + (mirrored ? b : c));
      }
      group.remove(part);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = parts.some(part => part.castShadow);
    mesh.receiveShadow = parts.some(part => part.receiveShadow);
    group.add(mesh);
  }
}

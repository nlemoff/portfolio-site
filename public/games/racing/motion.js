import * as THREE from 'three';
import { sceneSamples } from './display.js';
import { limitMipLevels } from './graphics.js';

// The car moves with the camera. Mark opaque body parts in the spare alpha channel.
// The tires and spokes use their own angular velocity.
export function keepCarSharp(model) {
  const prepared = new Set();
  model.g.traverse(({ material }) => {
    if (!material || material.transparent || prepared.has(material)) return;
    prepared.add(material);
    const prepare = material.onBeforeCompile;
    const key = material.customProgramCacheKey() + ':vehicle';
    material.customProgramCacheKey = () => key;
    material.onBeforeCompile = (shader, renderer) => {
      prepare.call(material, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        #include <opaque_fragment>
        #ifndef TONE_MAPPING
          gl_FragColor.a = 0.;
        #endif
      `);
    };
  });
}

const screenVertex = `
  varying vec2 st;
  void main() {
    st = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }
`;

const sampling = `
  varying vec2 st;
  uniform sampler2D image, depth;
  uniform vec2 pixel, extent, clip, lensShift;
  float linearDepth(float z) {
    return clip.x * clip.y / (clip.y - z * (clip.y - clip.x));
  }
`;

// The half-size buffer holds bright reflections and the local loss of sky light.
// Reconstruct a normal from the nearer samples on each axis to keep edges clean.
const lighting = sampling + `
  #include <packing>
  uniform sampler2D shadowDepth;
  uniform mat4 viewToShadow;
  uniform vec3 sunDirection, sunlight;

  // Sample the same shadow map as the car. Trees and structures block the light in the air.
  vec3 scattering(vec3 point, float jitter) {
    float alignment = dot(normalize(point), sunDirection);
    float phase = smoothstep(.64, 1., alignment);
    if (phase <= 0. || sunlight.r == 0.) return vec3(0.);
    float lengthInAir = min(length(point), 48.);
    vec3 shadowStep = mat3(viewToShadow) * normalize(point) * lengthInAir / 12.;
    vec3 p = viewToShadow[3].xyz + shadowStep * jitter;
    float lit = 0.;
    for (int i = 0; i < 12; i++) {
      vec3 edge = abs(p * 2. - 1.);
      float fade = 1. - smoothstep(.69, .99, max(max(edge.x, edge.y), edge.z));
      float depth = unpackRGBAToDepth(texture2D(shadowDepth, p.xy));
      lit += fade * step(p.z - .00004, depth);
      p += shadowStep;
    }
    return sunlight * (lit / 12.) * lengthInAir * .026 * phase * phase;
  }

  // A half-size pixel falls between four depth samples. Use the center of an actual texel.
  // Otherwise a rounding error can make two adjacent rows read the same depth.
  vec3 viewAt(ivec2 texel) {
    texel = clamp(texel, ivec2(0), textureSize(depth, 0) - 1);
    vec2 uv = (vec2(texel) + .5) * pixel;
    return vec3((uv * 2. - 1. + lensShift) * extent, -1.) * linearDepth(texelFetch(depth, texel, 0).r);
  }
  vec3 tangentAt(ivec2 center, vec3 point, ivec2 delta) {
    vec3 a = viewAt(center + delta) - point;
    vec3 b = point - viewAt(center - delta);
    if (dot(a,a) == 0.) return b;
    if (dot(b,b) == 0.) return a;
    return abs(a.z) < abs(b.z) ? a : b;
  }
  float occlusion(ivec2 center, vec3 p, float jitter) {
    if (p.z < -64.) return 0.;
    vec3 normal = cross(tangentAt(center, p, ivec2(2,0)), tangentAt(center, p, ivec2(0,2)));
    vec3 n = normal * inversesqrt(max(1.e-24, dot(normal, normal)));
    float radius = clamp(-.067 * p.z, .075, 1.3);
    vec2 span = radius / (-2. * p.z * extent * pixel);
    float angle = 6.2831853 * jitter;
    vec2 dir = vec2(cos(angle), sin(angle));
    float shade = 0.;
    for (int i = 0; i < 12; i++) {
      float f = (float(i) + 1.) / 12.;
      ivec2 offset = ivec2(round(dir * span * (.09 + .91 * f * f)));
      vec3 d = viewAt(center + offset) - p;
      float r2 = dot(d, d) + .0000001;
      float horizon = dot(n, d) * inversesqrt(r2);
      float fade = max(0., 1. - r2 / (radius * radius));
      shade += max(0., horizon - .095) * fade;
      dir = mat2(-.73737, .67549, -.67549, -.73737) * dir;
    }
    return min(.64, .185 * shade) * (1. - smoothstep(28., 64., -p.z));
  }
  void main() {
    vec3 c = texture2D(image, st).rgb;
    float peak = max(max(c.r, c.g), c.b);
    vec3 bright = min(c, vec3(16.)) * smoothstep(.7, 2., peak);
    ivec2 center = min(ivec2(gl_FragCoord.xy) * 2 + 1, textureSize(depth, 0) - 1);
    vec3 p = viewAt(center);
    float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.00584))));
    gl_FragColor = vec4(bright + scattering(p, jitter), occlusion(center, p, jitter));
  }
`;

const expose = sampling + `
  #include <common>
  #include <dithering_pars_fragment>
  uniform sampler2D light;
  uniform mat4 previous;
  uniform float shutter, focus, weight;
  uniform vec3 sun;
  // Restore small variations in paint, fabric and asphalt. Reduce the gain at hard edges.
  vec3 detail(vec3 center) {
    // The detail pass and source have the same size. Read the four adjacent texels directly.
    ivec2 origin = ivec2(gl_FragCoord.xy), last = textureSize(image, 0) - 1;
    ivec2 dx = ivec2(1, 0), dy = ivec2(0, 1);
    vec3 a = texelFetch(image, max(origin - dx, ivec2(0)), 0).rgb;
    vec3 b = texelFetch(image, min(origin + dx, last), 0).rgb;
    vec3 c = texelFetch(image, max(origin - dy, ivec2(0)), 0).rgb;
    vec3 d = texelFetch(image, min(origin + dy, last), 0).rgb;
    vec3 lo = min(min(a, b), min(c, d));
    vec3 hi = max(max(a, b), max(c, d));
    vec3 range = (hi - lo) / (.045 + hi);
    float contrast = max(range.r, max(range.g, range.b));
    vec3 change = center - .25 * (a + b + c + d);
    vec3 limit = .13 * center;
    float gain = .38 * (1. - smoothstep(.34, .93, contrast));
    return center + clamp(change * gain, -limit, limit);
  }
  vec3 capture(vec4 center, float z) {
    if (center.a < .03) return center.rgb;
    vec4 last = previous * vec4(vec3((st * 2. - 1.) * extent, -1.) * z, 1.);
    vec2 path = (last.xy * .5 / max(.01, last.w) + .5 - st) * shutter;
    float span = length(path / pixel);
    float blur = focus > 0. ? min(3.4, 4.3 * max(0., abs(1. - focus / z) - .23)) : 0.;
    if (span + blur < .65) return center.rgb;
    // Keep the same angle of motion at 1080p and 4K. Sample long paths more often.
    float visible = min(span, clamp(23. / (1080. * pixel.y), 14., 46.));
    path *= visible / max(.001, span);
    int pairs = 6 + int(4. * smoothstep(21., 43., visible) + .5);
    path /= float(2 * pairs + 1);
    vec3 sum = center.rgb;
    float count = 1.;
    float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584))));
    vec2 dir = vec2(.71, .42);
    for (int i = 1; i <= pairs; i++) {
      vec2 delta = path * (float(i) + jitter - .5) + pixel * blur * dir;
      vec4 a = textureLod(image, st + delta, 0.);
      vec4 b = textureLod(image, st - delta, 0.);
      // A partially covered pixel already contains some car paint. Exclude it from the background.
      vec2 weights = smoothstep(.987, .999, vec2(a.a, b.a));
      sum += a.rgb * weights.x + b.rgb * weights.y;
      count += weights.x + weights.y;
      dir = mat2(-.73737, .67549, -.67549, -.73737) * dir;
    }
    return mix(center.rgb, sum / count, smoothstep(.84, .99, center.a));
  }

  vec3 glare(vec2 p) {
    if (sun.z <= 0.) return vec3(0.);
    vec3 source = textureLod(light, sun.xy, 2.).rgb;
    float visible = smoothstep(1., 4., dot(source, vec3(.27,.64,.09))) * sun.z;
    vec2 axis = (sun.xy * 2. - 1.) * extent;
    vec2 d = p - axis;
    float scatter = 1. / (1. + 29. * dot(d,d));
    // Reflections between lens elements lie on the line through the optical center.
    vec2 ghost = p + axis * .66;
    float iris = 1. - smoothstep(.041, .049, length(ghost));
    vec2 halo = p + axis * .34;
    float ring = exp(-115. * abs(length(halo) - .114));
    return visible * (vec3(.16,.107,.066) * scatter + vec3(.005,.013,.012) * iris + vec3(.019,.009,.003) * ring);
  }

  void main() {
    vec2 p = (st * 2. - 1.) * extent;
    vec4 center = texelFetch(image, ivec2(gl_FragCoord.xy), 0);
    vec3 color = shutter == 0. && focus == 0. ? detail(center.rgb) : capture(center, linearDepth(texture2D(depth, st).r));
    vec4 nearLight = textureLod(light, st, 0.);
    vec4 broadLight = textureLod(light, st, 2.);
    float shade = mix(nearLight.a, broadLight.a, .27);
    color *= 1. - shade * vec3(.94,.91,.86);
    vec3 bloom = nearLight.rgb * .012 + broadLight.rgb * .021 + textureLod(light, st, 4.).rgb * .026;
    color += bloom + glare(p);
    color *= 1. - .17 * smoothstep(.16, 1.47, dot(p,p));
    gl_FragColor = vec4(color, weight);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <dithering_fragment>
  }
`;

const develop = `
  #include <common>
  #include <dithering_pars_fragment>
  varying vec2 st;
  uniform sampler2D negative;
  void main() {
    gl_FragColor = vec4(texture2D(negative, st).rgb, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <dithering_fragment>
  }
`;

export function createCameraEffects(renderer, camera, afterExposure) {
  const gl = renderer.getContext();
  const supported = renderer.extensions.has('EXT_color_buffer_float');
  const samples = supported && sceneSamples(gl);
  const transient = [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT];
  const canvasAntialias = gl.getContextAttributes()?.antialias;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const pixel = new THREE.Vector2(), clip = new THREE.Vector2(), extent = new THREE.Vector2();
  const previous = new THREE.Matrix4(), lastProjection = new THREE.Matrix4();
  const lensShift = new THREE.Vector2(), eye = new THREE.Vector3();
  const travel = new THREE.Vector3(), viewRotation = new THREE.Quaternion();
  const sun = new THREE.Vector3(), direction = new THREE.Vector3(), sunlight = new THREE.Color();
  const viewToShadow = new THREE.Matrix4();
  const uniforms = {
    image: { value: null }, depth: { value: null }, light: { value: null },
    shadowDepth: { value: null }, viewToShadow: { value: viewToShadow },
    sunDirection: { value: direction }, sunlight: { value: sunlight },
    pixel: { value: pixel }, clip: { value: clip }, extent: { value: extent },
    previous: { value: previous }, shutter: { value: 0 }, focus: { value: 0 }, sun: { value: sun },
    lensShift: { value: lensShift }, weight: { value: 1 }, negative: { value: null },
  };
  const plane = new THREE.PlaneGeometry(2, 2);
  const pass = (fragmentShader, toneMapped) => {
    const mesh = new THREE.Mesh(plane, new THREE.ShaderMaterial({
      uniforms, vertexShader: screenVertex, fragmentShader, toneMapped,
      dithering: toneMapped, depthTest: false, depthWrite: false,
    }));
    mesh.frustumCulled = false;
    return mesh;
  };
  const lightPass = pass(lighting, false), exposurePass = pass(expose, true);
  const aperturePass = pass(expose, false), printPass = pass(develop, true);
  aperturePass.material.transparent = true;
  let hdr, light, shadow, disk, conditions, lensEnabled = false, prior = false;
  let film, sample = 0, compiled = false;
  let pendingPrograms = [];
  const pendingMaps = new Set();

  function resetPreparation() {
    compiled = false;
    pendingPrograms.length = 0;
    pendingMaps.clear();
  }

  function releasePhoto() {
    film?.dispose();
    film = uniforms.negative.value = null;
  }

  function disposePasses() {
    resetPreparation();
    // These four meshes share one plane outside the circuit scene.
    plane.dispose();
    for (const mesh of [lightPass, exposurePass, aperturePass, printPass]) mesh.material.dispose();
  }

  function release() {
    releasePhoto();
    hdr?.dispose();
    light?.dispose();
    hdr = light = null;
    uniforms.image.value = uniforms.depth.value = uniforms.light.value = null;
    uniforms.shadowDepth.value = null;
    prior = false;
  }
  function sceneSampleCount(width, height) {
    return lensEnabled || canvasAntialias ? samples(width, height, conditions) : 0;
  }
  function targetMatchesCanvas() {
    return hdr?.width === renderer.domElement.width && hdr.height === renderer.domElement.height &&
      Boolean(light) === lensEnabled && hdr.samples === sceneSampleCount(hdr.width, hdr.height);
  }
  function begin() {
    if (!supported) return;
    if (!targetMatchesCanvas()) {
      release();
      const { width, height } = renderer.domElement;
      // Keep linear color at every detail level. A change to sRGB here recompiles all scene shaders.
      hdr = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType, depthTexture: lensEnabled ? new THREE.DepthTexture(width, height) : null,
        samples: sceneSampleCount(width, height), resolveDepthBuffer: lensEnabled,
      });
      if (lensEnabled) {
        light = new THREE.WebGLRenderTarget(Math.ceil(width / 2), Math.ceil(height / 2), {
          type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true,
          minFilter: THREE.LinearMipmapNearestFilter,
        });
        // The exposure pass reads only levels 0, 2 and 4.
        limitMipLevels(renderer, light, 4);
        pixel.set(1 / width, 1 / height);
        uniforms.image.value = hdr.texture;
        uniforms.depth.value = hdr.depthTexture;
        uniforms.light.value = light.texture;
      }
    }
    renderer.setRenderTarget(hdr);
  }
  function drawScreen(pass) {
    // Both screen passes cover the full display without a depth test. The next reflection needs depth again.
    const clearDepth = renderer.autoClearDepth;
    renderer.setRenderTarget(null);
    try {
      renderer.autoClearDepth = false;
      renderer.render(pass, camera);
    } finally {
      renderer.autoClearDepth = clearDepth;
    }
  }
  function finish() {
    if (!hdr || renderer.getRenderTarget() !== hdr) return;
    // After the resolve, r170 leaves the separate multisample buffer bound for writes.
    // Keep the resolved textures and any target that draws directly into a texture.
    if (THREE.REVISION === '170' && hdr.samples && renderer.properties.get(hdr).__webglMultisampledFramebuffer) {
      gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, transient);
    }
    // Preserve the frame statistics for the complete scene across both passes.
    const reset = renderer.info.autoReset;
    renderer.info.autoReset = false;
    try {
      if (!lensEnabled) {
        // The photo pass can also convert a single frame without lens effects.
        uniforms.negative.value = hdr.texture;
        drawScreen(printPass);
        return;
      }
      extent.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5]);
      clip.set(camera.near, camera.far);
      sun.copy(direction);
      viewToShadow.multiplyMatrices(shadow.matrix, camera.matrixWorld);
      uniforms.shadowDepth.value = shadow.map?.texture ?? null;
      const z = Math.max(.001, -sun.z);
      sun.set(.5 + .5 * (sun.x / (z * extent.x) - lensShift.x),
        .5 + .5 * (sun.y / (z * extent.y) - lensShift.y), 0);
      const margin = Math.min(sun.x, 1 - sun.x, sun.y, 1 - sun.y);
      sun.z = z > .01 && disk ? THREE.MathUtils.smoothstep(margin, 0, .04) : 0;

      renderer.setRenderTarget(light);
      renderer.render(lightPass, camera);
      if (sample) {
        // Blend linear light before the tone map. Only the first sample clears the target.
        const clear = renderer.autoClear;
        try {
          renderer.setRenderTarget(film);
          renderer.autoClear = sample === 1;
          uniforms.weight.value = 1 / sample;
          renderer.render(aperturePass, camera);
        } finally {
          renderer.autoClear = clear;
          uniforms.weight.value = 1;
        }
        drawScreen(printPass);
      } else {
        drawScreen(exposurePass);
        afterExposure(hdr.texture);
      }
    } finally {
      renderer.setRenderTarget(null);
      renderer.info.autoReset = reset;
    }
  }
  // Pair each aperture ray with a subpixel sample on the plane of focus.
  function photograph(scene, index, { aperture: [x, y], sensor: [dx, dy], focus, tracking, time, interval }) {
    if (!film) {
      film = new THREE.WebGLRenderTarget(hdr.width, hdr.height, { type: THREE.HalfFloatType, depthBuffer: false });
      uniforms.negative.value = film.texture;
    }
    const lightUpdate = renderer.shadowMap.autoUpdate;
    eye.copy(camera.position);
    sample = index;
    try {
      renderer.shadowMap.autoUpdate = false;
      if (tracking) {
        tracking.pose(time, interval);
        camera.position.addScaledVector(tracking.velocity, time);
        // Integrate the short path between neighboring time samples. This avoids bands on bright edges.
        travel.copy(tracking.velocity).multiplyScalar(interval).applyQuaternion(viewRotation.copy(camera.quaternion).invert());
        previous.makeTranslation(travel).premultiply(camera.projectionMatrix);
        uniforms.shutter.value = 1;
      }
      camera.translateX(x);
      camera.translateY(y);
      const m = camera.projectionMatrix.elements;
      m[8] = -m[0] * x / focus + 2 * dx * pixel.x;
      m[9] = -m[5] * y / focus + 2 * dy * pixel.y;
      lensShift.set(m[8], m[9]);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      renderer.render(scene, camera);
    } finally {
      sample = 0;
      if (tracking) {
        uniforms.shutter.value = 0;
        tracking.pose(0);
      }
      renderer.shadowMap.autoUpdate = lightUpdate;
      lensShift.set(0, 0);
      camera.position.copy(eye);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }
  }
  function compile(scene) {
    if (!supported) return renderer.compile(scene, camera);
    // Compile in the same color space as the HDR pass without a display-size buffer.
    renderer.compile(printPass, camera);
    renderer.compile(exposurePass, camera);
    const previous = renderer.getRenderTarget();
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    try {
      renderer.setRenderTarget(target);
      renderer.compile(lightPass, camera);
      return renderer.compile(scene, camera);
    } finally {
      renderer.setRenderTarget(previous);
      target.dispose();
    }
  }
  function prepare(scene) {
    if (!compiled) {
      for (const { map, uniforms } of compile(scene)) {
        if (map?.isCanvasTexture) pendingMaps.add(map);
        // The first tire slip can expose these maps after the car leaves the grid.
        if (!uniforms) continue;
        for (const { value } of Object.values(uniforms)) {
          if (value?.isDataTexture) pendingMaps.add(value);
        }
      }
      compiled = true;
      // Three.js waits for the linker on the first uniform query. Only poll parallel compilers.
      if (renderer.extensions.has('KHR_parallel_shader_compile')) {
        pendingPrograms = renderer.info.programs.slice();
      }
      return;
    }
    // Keep the menu responsive while the GPU links programs and accepts the maps.
    const deadline = performance.now() + 4;
    for (let i = pendingPrograms.length - 1; i >= 0; i--) {
      const item = pendingPrograms[i];
      if (item.program && !item.isReady()) continue;
      if (item.program) item.getUniforms();
      pendingPrograms.splice(i, 1);
      if (performance.now() >= deadline) return;
    }
    for (const map of pendingMaps) {
      renderer.initTexture(map);
      pendingMaps.delete(map);
      if (performance.now() >= deadline) return;
    }
  }
  function install(scene, preferences) {
    conditions = preferences;
    resetPreparation();
    scene.onBeforeRender = () => {
      if (renderer.getRenderTarget()) return;
      if (!compiled && supported) renderer.compile(printPass, camera);
      begin();
      if (compiled) return;
      // Request all circuit shaders together. Use the same color space as the first race frame.
      renderer.compile(scene, camera);
      compiled = true;
    };
    // Three.js resolves both multisample attachments before it calls onAfterRender.
    scene.onAfterRender = finish;
    prior = false;
  }
  function update(quality, dt, keyLight, focalDistance) {
    lensEnabled = supported && quality === 0;
    if (!lensEnabled) {
      prior = false;
      return;
    }
    camera.updateMatrixWorld();
    previous.multiplyMatrices(lastProjection, camera.matrixWorld);
    lastProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    uniforms.shutter.value = !prior || reduced.matches || dt <= 0 ? 0 : Math.min(.8, .0065 / dt);
    prior = true;
    shadow = keyLight.shadow;
    disk = keyLight.userData.disk;
    direction.subVectors(keyLight.position, keyLight.target.position).transformDirection(camera.matrixWorldInverse);
    const scatter = disk ? 1 : keyLight.userData.contrast < .3 ? 0 : .5;
    sunlight.copy(keyLight.color).multiplyScalar(keyLight.intensity * .24 * scatter);
    uniforms.focus.value = reduced.matches ? 0 : focalDistance;
  }
  function resetShutter() { prior = false; }
  return {
    install, prepare, resetPreparation, update, resetShutter, release, releasePhoto, disposePasses, photograph,
    get prepared() { return compiled && !pendingPrograms.length && !pendingMaps.size; },
    get canFocus() { return lensEnabled && targetMatchesCanvas(); },
  };
}

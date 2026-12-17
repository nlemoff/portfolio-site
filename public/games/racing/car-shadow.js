import * as THREE from 'three';

// A second shadow map fits the whole car at about 2 mm per texel on Ultra.
// Keep the circuit shadow map for buildings, trees, signs, and barriers.
const span = 4.32, depth = 48;
const layer = 1;
const fragment = `
  #define CAR_SHADOW
  varying vec3 carShadowCoord;
  uniform sampler2D carDepth;
  uniform float carTexel;
  float carLight(float radius) {
    vec3 p = carShadowCoord;
    if (carTexel == 0. || any(lessThan(p, vec3(0.))) || any(greaterThan(p, vec3(1.)))) return 1.;
    vec2 weight = fract(p.xy / carTexel - .5);
    vec2 uv = p.xy - weight * carTexel;
    float z = p.z - .000012;
    vec4 gap = z - vec4(
      texture2D(carDepth, uv).r,
      texture2D(carDepth, uv + vec2(carTexel, 0.)).r,
      texture2D(carDepth, uv + vec2(0., carTexel)).r,
      texture2D(carDepth, uv + carTexel).r);
    vec4 lit = step(gap, vec4(0.));
    float shade = mix(mix(lit.x, lit.y, weight.x), mix(lit.z, lit.w, weight.x), weight.y);
    // The penumbra grows with the distance between the surface and the object above it.
    float distance = max(max(gap.x, gap.y), max(gap.z, gap.w)) * ${depth}.;
    float spread = min(.045, .00465 * radius * distance) / ${span};
    if (spread > carTexel) {
      vec2 dir = vec2(.83, .5578);
      float light = 0.;
      for (int i = 0; i < 12; i++) {
        vec2 tap = p.xy + dir * spread * sqrt((float(i) + .5) / 12.);
        light += step(z, texture2D(carDepth, tap).r);
        dir = mat2(-.73737, .67549, -.67549, -.73737) * dir;
      }
      shade = mix(shade, light / 12., smoothstep(carTexel, 2.5 * carTexel, spread));
    }
    return shade;
  }
`;

// Each quarter of the depth texture sees the car from one actual floodlight.
// The perspective projection keeps all four tire shadows on the road at a crest.
const floodShadow = `
  uniform highp sampler2D carDepth;
  uniform float carTexel;
  uniform vec3 shadowCenter;
  uniform vec4 shadowIds, shadowStrength;
  uniform mat4 lampProjection[4];
  float lampVisibility(float id, vec3 point, vec3 normal) {
    vec3 local = point - shadowCenter;
    if (carTexel == 0. || dot(local, local) > 36.) return 1.;
    int slot = id == shadowIds.x ? 0 : id == shadowIds.y ? 1 : id == shadowIds.z ? 2 : id == shadowIds.w ? 3 : -1;
    if (slot < 0) return 1.;
    vec3 receiver = point + normal * (8. * carTexel);
    vec4 clip = lampProjection[slot] * vec4(receiver, 1.);
    vec3 p = clip.xyz / clip.w;
    float edge = max(abs(p.x), abs(p.y));
    if (edge >= .95 || abs(p.z) >= 1.) return 1.;
    vec2 offset = vec2(slot % 2, slot / 2);
    vec2 uv = .25 * (p.xy + 1.) + .5 * offset;
    float z = .5 * p.z + .49993;
    vec2 f = fract(uv / carTexel - .5);
    vec2 lo = uv - f * carTexel;
    vec4 gap = z - vec4(
      texture2D(carDepth, lo).r, texture2D(carDepth, lo + vec2(carTexel, 0.)).r,
      texture2D(carDepth, lo + vec2(0., carTexel)).r, texture2D(carDepth, lo + carTexel).r);
    vec4 lit = step(gap, vec4(0.));
    float shade = mix(mix(lit.x, lit.y, f.x), mix(lit.z, lit.w, f.x), f.y);
    // A distant blocker casts a softer shadow from the rectangular array.
    float depth = max(max(gap.x, gap.y), max(gap.z, gap.w));
    float radius = min(.009, depth * 1.08 / clip.w);
    if (radius > carTexel) {
      vec2 dir = vec2(.83, .5578);
      float light = 0.;
      for (int i = 0; i < 8; i++) {
        vec2 tap = uv + dir * radius * sqrt((float(i) + .5) / 8.);
        light += step(z, texture2D(carDepth, tap).r);
        dir = mat2(-.73737, .67549, -.67549, -.73737) * dir;
      }
      shade = mix(shade, light / 8., smoothstep(carTexel, 2.5 * carTexel, radius));
    }
    return mix(1., shade, shadowStrength[slot] * (1. - smoothstep(.81, .95, edge)));
  }
`;

export function createCarShadow(renderer) {
  const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, .1, depth + .1);
  camera.layers.set(layer);
  const lampCamera = new THREE.PerspectiveCamera();
  lampCamera.layers.set(layer);
  const material = new THREE.MeshDepthMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const bias = new THREE.Matrix4().makeScale(.5, .5, .5).setPosition(.5, .5, .5);
  const center = new THREE.Vector3(), direction = new THREE.Vector3();
  const projection = new THREE.Matrix4();
  const uniforms = {
    carDepth: { value: null }, carShadowMatrix: { value: projection }, carTexel: { value: 0 },
  };
  const ids = new THREE.Vector4(), strength = new THREE.Vector4();
  const projections = Array.from({ length: 4 }, () => new THREE.Matrix4());
  const floodUniforms = {
    carDepth: uniforms.carDepth, carTexel: uniforms.carTexel, shadowCenter: { value: center },
    shadowIds: { value: ids }, shadowStrength: { value: strength }, lampProjection: { value: projections },
  };
  let target, vehicle;
  const casters = [];

  function prepare(shader) {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      uniform mat4 carShadowMatrix;
      uniform float carTexel;
      varying vec3 carShadowCoord;
    ` + shader.vertexShader.replace('#include <shadowmap_vertex>', `
      #include <shadowmap_vertex>
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        vec3 receiver = worldPosition.xyz + shadowWorldNormal * (${span} * .8 * carTexel);
        carShadowCoord = (carShadowMatrix * vec4(receiver, 1.)).xyz;
      #endif
    `);
    shader.fragmentShader = fragment + shader.fragmentShader;
  }

  function prepareFloodlights(shader) {
    Object.assign(shader.uniforms, floodUniforms);
    shader.fragmentShader = floodShadow + shader.fragmentShader;
  }

  function drawFloodlights(scene, sources, size) {
    const extent = size / 2;
    const cutoff = sources[4]?.power ?? 0;
    ids.set(0, 0, 0, 0);
    for (let i = 0; i < Math.min(4, sources.length); i++) {
      const lamp = sources[i];
      ids.setComponent(i, lamp.id);
      strength.setComponent(i, 1 - THREE.MathUtils.smoothstep(cutoff / lamp.power, .6, 1));
      lampCamera.position.copy(lamp);
      const distance = lampCamera.position.distanceTo(center);
      lampCamera.near = distance - 4;
      lampCamera.far = distance + 10;
      lampCamera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(2.65 / distance));
      lampCamera.lookAt(center);
      lampCamera.updateProjectionMatrix();
      lampCamera.updateMatrixWorld();
      projections[i].multiplyMatrices(lampCamera.projectionMatrix, lampCamera.matrixWorldInverse);
      target.viewport.set(i % 2 * extent, Math.floor(i / 2) * extent, extent, extent);
      target.scissor.copy(target.viewport);
      target.scissorTest = true;
      renderer.setRenderTarget(target);
      renderer.render(scene, lampCamera);
    }
  }

  function restore() {
    for (const part of casters) {
      part.layers.disable(layer);
      part.castShadow = true;
    }
    casters.length = 0;
    vehicle = null;
  }
  function release() {
    restore();
    target?.dispose();
    target = null;
    uniforms.carTexel.value = 0;
    uniforms.carDepth.value = null;
  }

  function draw(model, sun, size, floodlights) {
    if (!size) {
      if (target) release();
      return;
    }
    if (vehicle !== model.g) {
      restore();
      vehicle = model.g;
      vehicle.traverse(part => {
        if (!part.isMesh || !part.castShadow) return;
        part.layers.enable(layer);
        part.castShadow = false;
        casters.push(part);
      });
    }
    if (!target) {
      target = new THREE.WebGLRenderTarget(size, size, {
        depthTexture: new THREE.DepthTexture(size, size), format: THREE.RedFormat,
      });
      target.texture.name = 'Car shadow';
      uniforms.carDepth.value = target.depthTexture;
    } else target.setSize(size, size);
    uniforms.carTexel.value = 1 / size;
    center.copy(vehicle.position);
    center.y += .64;
    // The driver still casts a shadow when the camera looks through the visor.
    const shadow = renderer.shadowMap, auto = shadow.autoUpdate, refresh = shadow.needsUpdate;
    const previousTarget = renderer.getRenderTarget(), original = vehicle.overrideMaterial;
    const helmet = model.helm.visible, suit = model.torso[0].visible;
    try {
      shadow.autoUpdate = shadow.needsUpdate = false;
      vehicle.overrideMaterial = material;
      model.helm.visible = model.torso[0].visible = true;
      if (floodlights) {
        drawFloodlights(vehicle, floodlights.shadowSources(center), size);
      } else {
        direction.subVectors(sun.position, sun.target.position).normalize();
        camera.position.copy(center).addScaledVector(direction, 3);
        camera.lookAt(center);
        camera.updateMatrixWorld();
        projection.multiplyMatrices(bias, camera.projectionMatrix).multiply(camera.matrixWorldInverse);
        target.viewport.set(0, 0, size, size);
        target.scissorTest = false;
        renderer.setRenderTarget(target);
        renderer.render(vehicle, camera);
      }
    } finally {
      renderer.setRenderTarget(previousTarget);
      model.helm.visible = helmet;
      model.torso[0].visible = suit;
      vehicle.overrideMaterial = original;
      shadow.autoUpdate = auto;
      shadow.needsUpdate = refresh;
    }
  }

  return { draw, prepare, prepareFloodlights, release, disposeMaterial: () => material.dispose() };
}

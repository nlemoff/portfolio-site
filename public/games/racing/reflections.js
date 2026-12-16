import * as THREE from 'three';

// The static panorama supplies diffuse light and rough reflections. The clear coat
// also reflects the actual trees, guardrails, and buildings near the car.
export function carReflections(renderer) {
  const earlier = { value: null }, latest = { value: null };
  const transition = { value: 0 }, strength = { value: 0 };
  const uniforms = { earlier, latest, transition, strength };
  const cube = new THREE.CubeCamera(.36, 260, null);
  cube.coordinateSystem = renderer.coordinateSystem;
  cube.updateCoordinateSystem();
  let maps = [], still, face = 0, completed = 0;

  function prepare(model) {
    const coated = new Set();
    model.g.traverse(({ material }) => {
      if (material?.clearcoat) coated.add(material);
    });
    for (const material of coated) {
      const prepareMaterial = material.onBeforeCompile;
      const key = material.customProgramCacheKey() + ':localCoat';
      material.customProgramCacheKey = () => key;
      material.onBeforeCompile = (shader, renderer) => {
        prepareMaterial.call(material, shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = `
          uniform samplerCube earlier, latest;
          uniform float transition, strength;
        ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
          if (strength > 0.) {
            vec3 r = inverseTransformDirection(reflect(-geometryViewDir, geometryClearcoatNormal), viewMatrix);
            float level = material.clearcoatRoughness * 14.;
            vec3 local = mix(textureLod(earlier, r, level).rgb, textureLod(latest, r, level).rgb, transition);
            vec3 coat = Fcc * min(local, vec3(3.)) * 1.48;
            outgoingLight += strength * material.clearcoat * (coat - clearcoatSpecularIndirect);
          }
          #include <opaque_fragment>
        `);
      };
    }
  }

  function reset() {
    still?.dispose();
    still = null;
    earlier.value = latest.value = null;
    face = completed = transition.value = strength.value = 0;
  }

  function release() {
    reset();
    for (const map of maps) map.dispose();
    maps = [];
  }

  function makeMap(size) {
    return new THREE.WebGLCubeRenderTarget(size, {
      type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapLinearFilter,
    });
  }

  // Keep all six faces at the same point in the world.
  function drawFaces(target, start, end, scene, car, ghost, effects) {
    if (start === 0) {
      cube.position.copy(car.position);
      cube.position.y += .72;
      cube.updateMatrixWorld();
    }
    const shadowUpdate = renderer.shadowMap.autoUpdate;
    const hidden = [car, ghost, effects, scene.getObjectByName('Racing line')].filter(group => group?.visible);
    try {
      for (const group of hidden) group.visible = false;
      renderer.shadowMap.autoUpdate = false;
      for (let i = start; i < end; i++) {
        target.texture.generateMipmaps = i === 5;
        renderer.setRenderTarget(target, i);
        renderer.render(scene, cube.children[i]);
      }
    } finally {
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = shadowUpdate;
      for (const group of hidden) group.visible = true;
    }
  }

  // A replay can jump directly to the exposure. Record its exact location once per photo.
  function photograph(scene, car, ghost, effects) {
    if (still) return;
    still = makeMap(384);
    drawFaces(still, 0, 6, scene, car, ghost, effects);
    earlier.value = latest.value = still.texture;
    strength.value = .87;
  }

  // Record one face per frame. Interpolate the last two complete maps while the third receives the next view.
  function capture(scene, car, ghost, effects) {
    if (!maps.length) maps = Array.from({ length: 3 }, () => makeMap(192));
    const target = maps[completed % 3];
    drawFaces(target, face, face + 1, scene, car, ghost, effects);
    if (++face === 6) {
      earlier.value = latest.value ?? target.texture;
      latest.value = target.texture;
      completed++;
      face = 0;
    }
    transition.value = face / 6;
    strength.value = .87 * THREE.MathUtils.clamp(completed - 1 + transition.value, 0, 1);
  }
  return { prepare, reset, release, capture, photograph };
}

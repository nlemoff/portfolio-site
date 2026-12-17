import * as THREE from 'three';
import { plants } from './assets/plants.js';
import { readMesh } from './scenery.js';
import { prepareWind, randomSequence } from './graphics.js';

const woodland = {
  ridge:     { count: 3600, pine: .33, gap: -.44, scale: 1,    tint: [.96, .95, 1.17] },
  michigan:  { count:  540, pine: .06, gap:  .83, scale: .68,  tint: [.9, .97, 1.15], gold: .57 },
  spa:       { count: 5300, pine: .84, gap: -1.1, scale: 1.18, tint: [.76, .92, 1.23], gold: 1.7 },
  monza:     { count: 3950, pine: .19, gap: -.89, scale: 1.1,  tint: [.88, .92, 1.04], gold: 1.1 },
  donington: { count: 2700, pine: .11, gap:  .15, scale: .91,  tint: [.92, .97, 1.13], gold: 1.38 },
};

// Keep soft shade under each crown beyond the range of the moving shadow map.
// One texel covers one square meter. The positive Z axis points down the map.
const shadeSize = 1024;
function groundShade(scene, sun) {
  const data = new Uint8Array(shadeSize * shadeSize);
  const map = new THREE.DataTexture(data, shadeSize, shadeSize, THREE.RedFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  scene.getObjectByName('Terrain').material.addEventListener('dispose', () => map.dispose());
  for (const name of ['Terrain', 'Verge']) {
    const { material } = scene.getObjectByName(name);
    const prepare = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + ':forest';
    material.onBeforeCompile = (shader, renderer) => {
      prepare.call(material, shader, renderer);
      shader.uniforms.forestShade = { value: map };
      shader.vertexShader = 'varying vec2 forestUV;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', `#include <begin_vertex>
          forestUV = position.xz / ${shadeSize}. + .5;`);
      shader.fragmentShader = 'varying vec2 forestUV; uniform sampler2D forestShade;\n' + shader.fragmentShader.replace(
        '#include <opaque_fragment>', `
          outgoingLight *= 1. - texture2D(forestShade, forestUV).r * vec3(1.,.91,.74);
          #include <opaque_fragment>`);
    };
  }
  return function shade(x, y, radius, strength, length = 0) {
    const cx = shadeSize / 2 + x - .5, cz = shadeSize / 2 - y - .5;
    // The sun stretches the circular footprint into an ellipse. Each row has a different center.
    const dx = sun.x * length, dz = sun.z * length;
    const extent = Math.hypot(radius, dz);
    const slope = dx * dz / (extent * extent);
    const width = radius * Math.sqrt(1 + dx * dx / (extent * extent));
    const inverse = 1 / (width * width);
    for (let z = Math.max(1, Math.ceil(cz - extent)); z < Math.min(shadeSize - 1, cz + extent); z++) {
      const center = cx + (z - cz) * slope;
      const peak = 1 - ((z - cz) / extent) ** 2;
      const span = width * Math.sqrt(peak);
      for (let i = Math.max(1, Math.ceil(center - span)); i < Math.min(shadeSize - 1, center + span); i++) {
        const weight = peak - (i - center) ** 2 * inverse;
        const index = i + z * shadeSize;
        data[index] = Math.max(data[index], strength * weight * weight);
      }
    }
  };
}

// Project the tree crowns perpendicular to the sun. A second tree can block the direct light.
function shadeCanopies(instances, sun, contrast) {
  const size = 512, depth = new Uint16Array(size * size);
  const horizontal = Math.hypot(sun.x, sun.z);
  const dx = sun.x / horizontal, dz = sun.z / horizontal;
  for (const tree of instances) {
    const { x, y, z } = tree.bounds.center;
    const along = x * dx + z * dz;
    tree.u = (size + x * dz - z * dx) * .5;
    tree.v = (size + (y + tree.height * .12) * horizontal - along * sun.y) * .5;
    tree.distance = Math.round(size + along * horizontal + y * sun.y);
    if (tree.shrub) continue;
    const { u, v, radius, height } = tree;
    const vertical = Math.hypot(.16 * height * horizontal, radius * .4 * sun.y);
    for (let row = Math.max(0, Math.ceil(v - vertical)); row < Math.min(size, v + vertical); row++) {
      const span = radius * .4 * Math.sqrt(1 - ((row - v) / vertical) ** 2);
      for (let col = Math.max(0, Math.ceil(u - span)); col < Math.min(size, u + span); col++) {
        const cell = col + row * size;
        depth[cell] = Math.max(depth[cell], tree.distance);
      }
    }
  }
  for (const { u, v, distance, height, radius, color } of instances) {
    let covered = 0;
    for (const side of [-1, 1]) {
      const row = Math.round(v + side * horizontal * height * .066);
      for (let j = -2; j <= 2; j++) {
        const col = Math.round(u + j * radius * .146);
        if (depth[col + row * size] > distance) covered++;
      }
    }
    const shade = covered * .06 * contrast;
    color.r *= 1 - shade;
    color.g *= 1 - shade * .83;
    color.b *= 1 - shade * .55;
  }
}

// The rest position and the stiffness of each twig stay the same in the sun and camera passes.
function leafMotion(shader, windTime, eye) {
  prepareWind(shader, windTime);
  shader.uniforms.driverEye = { value: eye };
  shader.vertexShader = 'attribute vec3 mask; uniform vec3 driverEye;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    vec3 world = (instanceMatrix * vec4(position, 1.)).xyz;
    float distanceToPlant = distance(instanceMatrix[3].xyz, driverEye);
    float movement = 1. - smoothstep(52., 113., distanceToPlant);
    if (movement > 0.) {
      float bend = movement * (.0043 * position.y * position.y + .0025 * mask.y);
      vec3 breeze = vec3(.77, .19 * mask.y, -.55);
      transformed += (breeze * mat3(instanceMatrix)) *
        (windAt(world) * bend / length(instanceMatrix[1].xyz));
    }
  `);
}

// Adjacent meshes use opposite parts of the same pixel pattern. A tree keeps its
// pattern as the camera moves. This also keeps the leaves and bark together.
function blendDetail(shader) {
  shader.vertexShader = 'attribute float detailCoverage; flat varying vec2 detail;\n' + shader.vertexShader.replace(
    '#include <project_vertex>', `
      detail = vec2(detailCoverage, fract(dot(instanceMatrix[3].xz, vec2(.3265, .7458))));
      #include <project_vertex>`);
  shader.fragmentShader = 'flat varying vec2 detail;\n' + shader.fragmentShader.replace(
    '#include <opaque_fragment>', `
      if (detail.x < 1.) {
        float noise = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + detail.y);
        if (detail.x < 0. ? noise < -detail.x : noise >= detail.x) discard;
      }
      #include <opaque_fragment>`);
}

function leafMaterial(map, windTime, light, sun, eye) {
  const material = new THREE.MeshBasicMaterial({
    map, side: THREE.DoubleSide, alphaTest: .39, alphaToCoverage: true,
  });
  const depth = new THREE.MeshDepthMaterial({
    map, side: THREE.DoubleSide, alphaTest: .39, depthPacking: THREE.RGBADepthPacking,
  });
  depth.onBeforeCompile = shader => leafMotion(shader, windTime, eye);
  // Offline rays measure the fraction of open sky and the main direction of incoming light.
  // Each vertex stores those four coefficients in mask.x and normal.xyz.
  material.onBeforeCompile = shader => {
    leafMotion(shader, windTime, eye);
    shader.uniforms.sunDirection = { value: sun };
    shader.uniforms.sunlight = { value: light.color.clone().multiplyScalar(light.intensity * .302) };
    shader.uniforms.diffuseSky = { value: 1 - light.userData.contrast };
    shader.vertexShader = `
      uniform vec3 sunDirection, sunlight;
      uniform float diffuseSky;
    ` + shader.vertexShader.replace('#include <project_vertex>', `
      vec3 openDirection = mat3(instanceMatrix) * normal / length(instanceMatrix[1].xyz);
      float sky = clamp(mask.x + .61 * openDirection.y, 0., 1.);
      float direct = clamp(mask.x + 1.23 * dot(openDirection, sunDirection), 0., 1.);
      float backlight = max(0., dot(normalize(world - cameraPosition), sunDirection));
      // Thin leaves transmit warm light. The effect is strongest at the edge of a sunlit crown.
      float through = backlight * backlight;
      vec3 scatter = vec3(.83, .76, .65) + vec3(1.25, .90, .43) * through * (.47 + .53 * through);
      vec3 fill = mix(vec3(.109, .143, .212), vec3(.51, .54, .68), sky);
      fill += diffuseSky * vec3(.21, .24, .25) * (.25 + sky);
      vec3 brightness = fill + sunlight * scatter * direct;
      float tips = .74 + .22 * mask.y + .26 * mask.z;
      float warmth = mask.z - .5;
      vColor.rgb *= tips * brightness * vec3(1. + .51 * warmth, 1., 1. - .34 * warmth);
      #include <project_vertex>
    `);
    // Preserve small gaps between the leaves at low mip resolutions.
    shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', `
      // The map stores premultiplied linear color. Restore it after the hardware filters each mip level.
      diffuseColor.rgb /= max(.29, diffuseColor.a);
      float edge = min(.33, .5 * fwidth(diffuseColor.a) + .028);
      float leafSize = max(length(dFdx(vMapUv)), length(dFdy(vMapUv)));
      float cutoff = alphaTest + .073 - .14 * smoothstep(.003, .035, leafSize);
      diffuseColor.a = smoothstep(cutoff - edge, cutoff + edge, diffuseColor.a);
      if (diffuseColor.a < .04) discard;
    `);
    blendDetail(shader);
  };
  return { material, depth };
}

function barkMaterial(map, relief, birch) {
  const material = new THREE.MeshLambertMaterial({ map, normalMap: relief });
  material.normalScale.set(.77, birch ? -.77 : .77);
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec3 mask;\n' + shader.vertexShader.replace('#include <color_vertex>', `
      // A root and a branch under a dense crown receive less sky light.
      float light = (.43 + .22 * mask.x + .35 * mask.y) * (.5 + .5 * mask.z);
      vColor = light * vec3(.967, .977, 1.);
    `);
    blendDetail(shader);
  };
  return material;
}

function drawPlants({ surfaces, windTime, scenery }, groups, light, sun) {
  const foliage = new Map(), trunks = new Map();
  for (const [model, instances] of groups) {
    if (!instances.length) continue;
    const shrub = model.atlas === 'brush';
    const name = shrub ? 'Bank plants' : model.atlas === 'fir' ? 'Pine boughs' : 'Outer branches';
    const bark = shrub ? (model.name === 'hazel' ? 'fir' : 'maple') : model.name;
    if (!trunks.has(bark)) {
      trunks.set(bark, barkMaterial(surfaces[bark + 'Bark'], surfaces[bark + 'Relief'], bark === 'birch'));
    }
    const atlas = model.name === 'pine' ? 'pine' : model.atlas;
    if (!foliage.has(atlas)) {
      foliage.set(atlas, leafMaterial(surfaces[atlas + 'Sprays'], windTime, light, sun, scenery.eye));
    }
    const { material, depth } = foliage.get(atlas);
    const levels = model.levels.map((parts, i) => [{
      geometry: readMesh(parts.bark), material: trunks.get(bark), name: 'Bark', castShadow: i < 2, receiveShadow: true,
    }, {
      geometry: readMesh(parts.leaves), material, depth, name, castShadow: i < 2, order: i + 1,
    }]);
    scenery.add(instances, levels, shrub ? [330, 104] : [688, 232], .14);
  }
}

export function plantForest(circuit) {
  const { scene, land, track: t, trackId, wallAt } = circuit;
  const random = randomSequence(7635 + t.N);
  const profile = woodland[trackId], [red, green, blue] = profile.tint;
  const light = scene.children.find(o => o.isDirectionalLight);
  const sun = light.position.clone().sub(light.target.position).normalize();
  const shade = groundShade(scene, sun);
  const groups = new Map(plants.map(tree => [tree, []]));
  const models = Object.fromEntries(plants.map(tree => [tree.name, tree]));
  const wall = Math.max(...t.WL, ...t.WR);
  const occupied = new Set(), instances = [];
  const orbs = scene.children.filter(o => o.geometry?.type === 'SphereGeometry' && o.geometry.parameters.radius < 1);
  function clear(x, y, radius, near) {
    if (near.d < wall + Math.max(6.5, radius + 1)) return false;
    const dx = x - t.X[0], dy = y - t.Y[0];
    if (Math.abs(dx * t.TX[0] + dy * t.TY[0]) < 80 + radius &&
        Math.abs(dx * t.NX[0] + dy * t.NY[0]) < 50 + radius) return false;
    if (land.inLandmark?.(x, y, radius)) return false;
    return !orbs.some(({ position }) => (position.x - x) ** 2 + (position.z + y) ** 2 < (radius + .6) ** 2);
  }

  // Change the proportions and the orientation of the whole tree, including its shadow.
  function plant(model, x, y, height, near) {
    const shrub = model.atlas === 'brush';
    const pine = model.atlas === 'fir';
    const scale = height / model.aspect;
    const width = scale * (.814 + .34 * random()), depth = scale * (.86 + .28 * random());
    const radius = Math.max(width, depth) * model.span;
    if (!clear(x, y, radius, near)) return;
    const cell = Math.floor(x / 5) * 1024 + Math.floor(y / 5);
    if (!shrub) {
      if (occupied.has(cell)) return;
      occupied.add(cell);
    }
    const ground = land.groundHeight(x, y);
    const root = ground - height * (shrub ? .056 : .012);
    const matrix = new THREE.Matrix4().makeRotationY(random() * 2 * Math.PI);
    matrix.scale(new THREE.Vector3(width, scale, depth)).setPosition(x, root, -y);
    const warmth = random() - .5;
    const autumn = trackId === 'ridge' && model.name === 'maple' && random() < .47;
    const brightness = (.72 + .37 * random()) * (shrub ? .86 : pine ? .97 : .87);
    const color = new THREE.Color(red * (autumn ? 2.26 : pine ? .89 : .84) * (1 + .44 * warmth),
      green * (autumn ? .71 : 1) * (1 - .13 * warmth), blue * (1 - .32 * warmth));
    if (trackId === 'ridge' && !pine && !shrub && !autumn) {
      // Nearby trees share the same season. Different species turn at different times.
      const grove = .43 * Math.sin(x * .052 + y * .021) + .32 * Math.cos(y * .083 - x * .03);
      const gold = THREE.MathUtils.smoothstep(grove + warmth, model.name === 'birch' ? -.49 : -.15, .91);
      color.r *= 1.08 + 1.38 * gold;
      color.g *= 1.01 + .095 * gold;
      color.b *= 1.08 - .20 * gold;
    } else if (!pine && !shrub && !autumn) {
      const slope = .48 * Math.sin(x * .036 + y * .014) + .38 * Math.cos(y * .055 - x * .018);
      const gold = profile.gold * THREE.MathUtils.smoothstep(slope + warmth, model.name === 'oak' ? .16 : -.14, 1.03);
      color.r *= 1 + gold;
      color.g *= 1 - gold * (model.name === 'maple' ? .17 : .046);
      color.b *= 1 - .14 * gold;
    }
    if (model.name === 'birch' || model.name === 'maple') color.b *= 1.86;
    color.multiplyScalar(brightness);
    const center = new THREE.Vector3().fromArray(model.center).applyMatrix4(matrix);
    const bounds = new THREE.Sphere(center, model.radius * Math.max(width, scale, depth) + .14);
    const tree = { matrix, color, height, radius, bounds, shrub };
    groups.get(model).push(tree);
    instances.push(tree);
    shade(x, y, 1.4 + radius * .96, shrub ? 152 : 174);
    if (shrub) return;
    shade(x, y, 1.55 + radius * .24, 214);
    const length = height / sun.y, offset = length * .58;
    shade(x - offset * sun.x, y + offset * sun.z, radius + height * .13,
      105 * light.userData.contrast, length * .44);
  }

  function tree() {
    if (random() < profile.pine) return random() < .55 ? models.pine : models.fir;
    const choice = random();
    return choice < .33 ? models.oak : choice < .72 ? models.maple : models.birch;
  }
  function bush(x, y, height) {
    const near = land.nearest(x, y);
    if (near.d < 8) return;
    const type = random() < .51 ? models.hazel : models.bramble;
    plant(type, x, y, height, near);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < t.N; i += 2) {
      const gap = Math.sin(i * .073 + 2 * side) + Math.sin(i * .026 + side);
      if (gap < profile.gap || (trackId === 'michigan' && random() < .68)) continue;
      const d = wallAt(i, side);
      const { x, y } = land.at(i, (d + 7.35 + random() * 19) * side);
      plant(tree(), x, y, (8 + random() * 11) * profile.scale, land.nearest(x, y));
      const edge = land.at(i, (d + 6.7 + random() * 7) * side);
      bush(edge.x, edge.y, 1.8 + random() * 2.5);
    }
  }
  for (let j = 0; j < profile.count; j++) {
    const angle = random() * Math.PI * 2, distance = Math.sqrt(random()) * 491;
    const x = distance * Math.cos(angle), y = distance * Math.sin(angle) * .91;
    const cluster = Math.sin(x / 46) + Math.cos(y / 57) + Math.sin((x + y) / 33);
    if (cluster < -.4 && random() < .76) continue;
    const near = land.nearest(x, y);
    if (near.d < 38) continue;
    plant(tree(), x, y, (10 + random() * 13) * profile.scale, near);
    if (near.d < 96 && random() < .42) bush(x + 2.4, y + 1.7, 2.3 + random() * 2.6);
  }
  // The oval has a stand to the north and windbreaks along the two turns and the back straight.
  if (trackId === 'michigan') {
    for (let i = 0; i < 260; i++) {
      const along = i < 140 ? i * 4 - 280 : i % 60 * 4 - 105;
      const depth = 16 * Math.sin(i * .061) + 9 * Math.sin(i * .19) + 27 * random();
      const x = i < 140 ? along : (i < 200 ? -1 : 1) * (302 + depth);
      const y = i < 140 ? -133 - depth : along;
      plant(tree(), x, y, 11 + 6 * random() + 3 * Math.sin(i * .131), land.nearest(x, y));
    }
  }
  // Shorter plants fill the clearings and the space below exposed roots on the banks.
  const count = instances.length;
  for (let i = 0; i < count; i++) {
    const { shrub, matrix } = instances[i];
    if (shrub || random() > .66) continue;
    const x = matrix.elements[12], y = -matrix.elements[14];
    if (land.nearest(x, y).d > 65) continue;
    for (let k = 0; k < 3; k++) bush(x + 10 * (random() - .5), y + 10 * (random() - .5), 1.2 + 1.9 * random());
  }
  // Young firs and hazel cover the open slope above the downhill bend at Spa.
  if (trackId === 'spa') {
    for (let i = 391; i < 443; i += 2) {
      const p = land.at(i, 25 + 23 * random());
      plant(models.fir, p.x, p.y, 5 + 6 * random(), land.nearest(p.x, p.y));
      const edge = land.at(i, 21 + 11 * random());
      bush(edge.x, edge.y, 2.1 + 2.7 * random());
      bush(edge.x + 4 * random(), edge.y - 4 * random(), 1.4 + 1.9 * random());
    }
  }
  shadeCanopies(instances, sun, light.userData.contrast);
  drawPlants(circuit, groups, light, sun);
}

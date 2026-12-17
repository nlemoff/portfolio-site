import * as THREE from 'three';
import { headwear } from './assets/headwear.js';
import { visitors } from './assets/visitors.js';
import { batchParts, randomSequence } from './graphics.js';
import { readMesh } from './scenery.js';

const shirts = [
  0x223d6b, 0x354e67, 0xdaaf52, 0x872f26, 0xb7c8cc, 0xf4ede9, 0x22252b, 0x354f83, 0x8aa9b7,
  0x21564b, 0xac754b, 0xd66836, 0xe2b638, 0x6e3742, 0x5c5c55, 0xa7a2a0, 0x464c59, 0x363e46,
];

// The local Y axis passes through the neck. The scan, headwear, and shadow use the same pose.
function crowdMaterials({ map, hair, time, carPosition, fits, kind }) {
  const material = fits
    ? new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, envMapIntensity: kind === 'cap' ? .3 : .8 })
    : new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, depthPacking: THREE.RGBADepthPacking });
  if (fits) {
    material.defines.FIT_COUNT = fits.length;
    if (kind === 'shades') material.defines.SUNGLASSES = 1;
    if (kind === 'ear') material.defines.EARPIECE = 1;
    depth.defines = { FIT_COUNT: fits.length };
  }
  const varying = 'varying vec4 garment; varying vec3 localPoint; varying vec3 hairGain;\n';
  function pose(shader) {
    shader.uniforms.raceTime = time;
    shader.uniforms.carPosition = { value: carPosition };
    if (fits) shader.uniforms.placements = { value: fits };
    shader.vertexShader = `
      uniform float raceTime;
      uniform vec3 carPosition;
      attribute vec3 mask;
      #ifdef FIT_COUNT
        uniform mat4 placements[FIT_COUNT];
      #endif
      ${varying}
    ` + shader.vertexShader
      .replace('#include <uv_vertex>', `
        #include <uv_vertex>
        vec3 base = instanceMatrix[3].xyz;
        float seed = fract(dot(base, vec3(.731, 3.182, .876)));
        float clock = raceTime * (1.23 + .57 * seed) + seed * 61.;
        vec3 towards = carPosition - base;
        float pass = 1. - smoothstep(16., 59., length(towards));
        vec3 right = instanceMatrix[0].xyz;
        float watch = dot(towards, right) / max(1., length(towards) * length(right));
        float mirror = sign(instanceColor.r);
        #ifdef FIT_COUNT
          mat4 fit = placements[int(abs(instanceColor.r)) - 1];
          localPoint = (fit * vec4(position, 1.)).xyz;
          float turn = instanceColor.b;
          float wave = 0.;
        #else
          // The color depends on the seat. Keep it constant through camera and detail changes.
          float shade = fract(13.15 * seed + .41);
          hairGain = shade < .29 ? vec3(.47,.49,.55) : shade < .48 ? vec3(1.7,1.06,.74)
            : shade < .71 ? vec3(1.58,1.46,1.27) : vec3(1.);
          localPoint = position;
          float turn = mask.y;
          float wave = mask.z;
        #endif
        float angle = turn * (.49 * watch * pass + .15 * sin(clock) + .13 * (seed - .5));
        float c = cos(angle), s = sin(angle);
        mat2 look = mat2(c, -s, s, c);
        garment = vec4(instanceColor, mask.x);
      `)
      .replace('#include <color_vertex>', `
        #ifdef FIT_COUNT
          // Each color index identifies the same finish in the sun and shade.
          float paint = instanceColor.g;
          vec3 fabric = paint < 1. ? vec3(.023,.045,.095) : paint < 2. ? vec3(.55,.06,.038)
            : paint < 3. ? vec3(.87,.49,.05) : paint < 4. ? vec3(.78,.77,.72)
            : paint < 5. ? vec3(.022,.024,.027) : vec3(.037,.194,.19);
          vColor = mix(vec3(.007,.009,.014), fabric, mask.x);
        #else
          vColor = vec3(.55 + .45 * smoothstep(.02, .66, position.y));
          // Above the shoulders, the first mask channel stores the light under the fitted cap.
          if (instanceColor.g < 0. && position.y > .74) vColor *= mask.x;
        #endif
      `)
      .replace('#include <beginnormal_vertex>', `
        #include <beginnormal_vertex>
        #ifdef FIT_COUNT
          objectNormal = mat3(fit) * (objectNormal / vec3(dot(fit[0].xyz, fit[0].xyz),
            dot(fit[1].xyz, fit[1].xyz), dot(fit[2].xyz, fit[2].xyz)));
        #endif
        objectNormal.x *= mirror;
        objectNormal.xz = look * objectNormal.xz;
      `)
      .replace('#include <begin_vertex>', `
        vec3 transformed = localPoint;
        transformed.x *= mirror;
        transformed.xz = look * transformed.xz;
        float lean = smoothstep(.31, .85, localPoint.y);
        transformed.x += lean * (.006 * sin(clock * .72) + .011 * watch * pass);
        transformed.z += lean * (.004 * cos(clock) + .014 * pass);
        transformed.x += wave * (.008 + .026 * pass) * sin(4.4 * clock);
        transformed.y += wave * (.005 + .01 * pass) * cos(3.2 * clock);
      `);
  }
  depth.onBeforeCompile = pose;
  material.onBeforeCompile = shader => {
    pose(shader);
    if (hair) shader.uniforms.hairMask = { value: hair };
    shader.fragmentShader = varying + 'uniform sampler2D hairMask;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `
        #ifndef FIT_COUNT
          vec3 cloth = diffuseColor.rgb;
          // The atlas alpha is 0.6 on shirts, 0.8 on protected surfaces, and 1.0 on trousers.
          float fabric = .8 - diffuseColor.a;
          // Fade the tint before the texture filter mixes hair and skin.
          vec2 texel = vMapUv * vec2(textureSize(hairMask, 0));
          vec2 dx = dFdx(texel), dy = dFdy(texel);
          float footprint = sqrt(max(dot(dx, dx), dot(dy, dy)));
          float hair = smoothstep(clamp(.42 * footprint, .40, .82), .92, texture2D(hairMask, vMapUv).r);
          hair *= (1. - smoothstep(2., 5., footprint)) * (1. - smoothstep(.012, .024, abs(fabric)));
          cloth *= mix(vec3(1.), hairGain, hair);
          float trousers = garment.b < 0. ? smoothstep(.024, .176, -fabric) : 0.;
          float weight = smoothstep(.024, .176, fabric) * step(.001, abs(garment.g));
          float level = (dot(cloth, vec3(.22, .69, .09)) + .003) * mix(1., garment.a * 8., trousers);
          vec3 tint = abs(garment.rgb) * level;
          tint /= 1. + max(0., max(tint.r, max(tint.g, tint.b)) - .66);
          // A high visibility suit has reflective tape on the chest and shins.
          if (garment.b < 0.) {
            float y = localPoint.y;
            float tape = min(abs(y - .65), min(abs(y - .566), abs(y - .181)));
            float light = 1. - smoothstep(.009, .014 + fwidth(y), tape);
            tint = mix(tint, vec3(.61,.64,.57) * (.48 + level * 6.), light);
            weight = max(weight, trousers);
          }
          diffuseColor = vec4(mix(cloth, tint, weight * .94), 1.);
        #endif
        #include <color_fragment>
      `)
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        #if defined(SUNGLASSES)
          float lens = smoothstep(.16, .31, garment.a);
          roughnessFactor = mix(.35, .105, lens);
        #elif defined(EARPIECE)
          roughnessFactor = mix(.72, .36, garment.a);
        #endif
      `)
      .replace('#include <metalnessmap_fragment>', `
        #include <metalnessmap_fragment>
        #ifdef SUNGLASSES
          metalnessFactor = .42 * lens;
        #endif
      `)
      .replace('#include <normal_fragment_begin>', `
        #include <normal_fragment_begin>
        normal *= sign(garment.r);
      `)
      .replace('#include <aomap_fragment>', `
        #include <aomap_fragment>
        // The pavement reflects light under the roof. A broad reflection from the
        // sky also reaches the face and the edges of dark fabric in the shade.
        reflectedLight.indirectDiffuse *= vec3(1.63, 1.54, 1.44);
        #if NUM_HEMI_LIGHTS > 0
          float edge = 1. - saturate(dot(normal, normalize(vViewPosition)));
          float up = .5 + .5 * dot(normal, hemisphereLights[0].direction);
          vec3 ambient = mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, up);
          float sheen = mix(.004, .014, smoothstep(.71, .85, localPoint.y));
          reflectedLight.indirectDiffuse += ambient * (sheen + .019 * edge * edge);
        #endif
      `);
  };
  return { material, depth };
}

// A continuous seat pan and backrest follow the raised sides of a molded stadium seat.
function chairGeometry() {
  const profile = new THREE.CatmullRomCurve3([
    [.34, .222], [.416, .215], [.431, .14], [.417, -.08], [.478, -.161],
    [.622, -.182], [.76, -.179], [.85, -.21], [.853, -.235],
  ].map(([y, z]) => new THREE.Vector3(0, y, z)));
  const positions = [], colors = [], indices = [];
  const rows = 13, columns = 8;
  const shape = profile.getPoints(rows);
  for (let j = 0; j <= rows; j++) {
    const { y, z } = shape[j];
    const back = THREE.MathUtils.smoothstep(y, .44, .6);
    for (let i = 0; i <= columns; i++) {
      const t = 2 * i / columns - 1, lip = t ** 4;
      const top = THREE.MathUtils.smoothstep(y, .74, .85);
      positions.push(t * (.238 - .034 * top), y + lip * (.031 - .061 * back), z + lip * back * .048);
      const light = (.85 + lip * .13) * (.38 + .75 * j / rows);
      colors.push(light, light, light);
      if (!i || !j) continue;
      const a = j * (columns + 1) + i;
      indices.push(a, a - 1, a - columns - 1, a - 1, a - columns - 2, a - columns - 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Each slot in footprints.webp contains the sky occlusion from one crew scan.
const crewScans = ['27-39', '40-23', '81-50', '42-18', '112-18'];

// The shoes stay on the floor as the torso moves.
function crewContact(shadows, atlas) {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({
    color: 0x090e19, alphaMap: atlas, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetUnits: -2,
  });
  for (const { slot, matrix, mirror } of shadows) {
    const floor = new THREE.PlaneGeometry(.96, .96).rotateX(-Math.PI / 2).translate(0, .002, 0);
    const { uv } = floor.attributes;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      uv.setX(i, (slot + (mirror < 0 ? 1 - u : u)) / crewScans.length);
    }
    group.add(new THREE.Mesh(floor.applyMatrix4(matrix), material));
  }
  batchParts(group);
  group.name = 'Crew contact shadows';
  return group;
}

export function createSpectators({ scene, scenery, track, surfaces, windTime }) {
  const carPosition = new THREE.Vector3();
  const random = randomSequence(track.N + 337);
  const seated = visitors.filter(person => person.seated);
  const standing = visitors.filter(person => !person.seated);
  const crew = standing.filter(person => crewScans.includes(person.id));
  const groups = new Map(visitors.map(person => [person, []]));
  const accessories = new Map(headwear.map(model => [model.kind, { model, fits: [], instances: [] }]));
  const seats = [], shadows = [];
  const recent = [];
  const separation = new Map();
  // Separate two scans of the same adult both along a row and across adjacent rows.
  function choose(people, span, x, z) {
    separation.clear();
    for (const neighbor of recent) {
      const distance = (x - neighbor.x) ** 2 + (z - neighbor.z) ** 2;
      if (distance < (separation.get(neighbor.subject) ?? 5)) separation.set(neighbor.subject, distance);
    }
    let choice, best = -Infinity;
    for (const person of people) {
      let score = separation.get(person.subject) ?? 5;
      if (person.width > span) score -= 1.6;
      if (person.phone) score -= .78;
      score += 1.35 * random();
      if (score > best) { choice = person; best = score; }
    }
    recent.push({ subject: choice.subject, x, z });
    if (recent.length > 44) recent.shift();
    return choice;
  }
  function wear(kind, model, placement, paint) {
    const fitted = model.mount[kind];
    if (!fitted) return;
    if (kind === 'cap') placement.color.g = -Math.max(placement.color.g, .0001);
    const group = accessories.get(kind);
    let index = group.fits.indexOf(fitted);
    if (index < 0) index = group.fits.push(fitted) - 1;
    const mirror = Math.sign(placement.color.r);
    const color = new THREE.Color(mirror * (index + 1), paint, model.phone ? .24 : 1);
    group.instances.push({ ...placement, color });
  }
  function person(base, x, y, z, yaw, model, { uniform, highVisibility, palette = shirts } = {}) {
    const height = model.height * (.953 + .085 * random());
    const width = height * (.91 + .1 * random());
    const color = new THREE.Color(.0001, 0, 0);
    if (uniform !== undefined || random() < .86) {
      color.setHex(uniform ?? palette[Math.floor(random() * palette.length)]);
      color.multiplyScalar((.63 + .32 * random()) / model.shirt);
    }
    if (highVisibility) color.b *= -1;
    const mirror = random() < .5 ? -1 : 1;
    color.r *= mirror;
    const matrix = new THREE.Matrix4().makeRotationY(yaw);
    matrix.scale(new THREE.Vector3(width, height, height));
    // The placement refers to the hips. The scan rotates about a vertical axis through the neck.
    const offset = new THREE.Vector3(model.pivot[0] * mirror, 0, model.pivot[1]).applyMatrix4(matrix);
    matrix.setPosition(x + offset.x, y, z + offset.z).premultiply(base);
    const center = new THREE.Vector3(x, y + .5 * height, z).applyMatrix4(base);
    const bounds = new THREE.Sphere(center, .7 * height);
    const placement = { matrix, color, height, bounds, worker: uniform !== undefined };
    groups.get(model).push(placement);
    if (placement.worker) {
      if (!highVisibility) shadows.push({ slot: crewScans.indexOf(model.id), matrix, mirror });
      if (model.mount.ear) wear('ear', model, placement, highVisibility ? 4 : 2);
      else wear('cap', model, placement, 0);
      return;
    }
    const style = random();
    if (model.mount.cap && style < .48) wear('cap', model, placement, random() * 6);
    else if (model.mount.ear && style < .61) wear('ear', model, placement, random() * 5);
    if (model.mount.shades && random() < .29) wear('shades', model, placement, random() < .5 ? 0 : 4);
  }
  function chairs(base, x, y, z, occupied, aisle) {
    const matrix = new THREE.Matrix4().makeTranslation(x, y, z).premultiply(base);
    const paint = new THREE.Color(aisle ? 0x9c8d67 : random() < .15 ? 0x395779 : 0x244064);
    const center = new THREE.Vector3(0, .6, 0).applyMatrix4(matrix);
    const bounds = new THREE.Sphere(center, .49);
    seats.push({ matrix, color: paint.multiplyScalar(occupied ? .46 : .89), height: .85, bounds });
  }
  function stand(group, sections, { rows = 12, shirts: palette } = {}) {
    group.updateMatrixWorld();
    const clothing = { palette };
    const count = 16, spacing = 10.34 / count;
    for (let section = 0; section < sections; section++) {
      const middle = (section - (sections - 1) / 2) * 12;
      const attendance = .67 + .26 * random();
      for (let row = 0; row < rows; row++) {
        const floor = 1.285 + row * .46, back = -.785 - row * 1.01;
        let up = random() < (row === rows - 1 ? .87 : .24);
        const block = .91 + .18 * random();
        for (let i = 0; i < count; i++) {
          if (i % 4 === 0 && random() < .47) up = random() < .37;
          const x = middle + (i - (count - 1) / 2) * spacing;
          const here = random() < attendance * block;
          chairs(group.matrixWorld, x, floor, back, here && !up, !i || i === count - 1);
          if (!here) continue;
          const pose = choose(up ? standing : seated, .673, x, back);
          const turn = (random() - .5) * (up ? .7 : .26) - middle * .003;
          const depth = back + (up ? .393 + random() * .067 : 0);
          person(group.matrixWorld, x + .035 * (random() - .5), floor, depth, turn, pose, clothing);
        }
      }
    }
  }
  function table(base, x, z) {
    person(base, x, 0, z, (random() - .5) * .3, choose(seated, .63, x, z));
  }
  function bank(group) {
    group.updateMatrixWorld();
    for (const [x, y, z] of group.userData.places) {
      person(group.matrixWorld, x, y, z, .25 + (random() - .5) * .79, choose(standing, .86, x, z));
    }
  }
  function terrace(base, x, y, z, row) {
    for (let i = -3; i <= 3; i++) {
      const offset = x + i * .717;
      const sit = row === 0;
      chairs(base, offset, y, z, sit, false);
      if (random() < .15) continue;
      person(base, offset, y, z + (sit ? 0 : .43), random() * .28 - .14, choose(sit ? seated : standing, .75, offset, z));
    }
  }
  function pit(group, openBays) {
    group.updateMatrixWorld();
    recent.length = 0;
    const guides = crew.filter(model => model.id === '81-50');
    const place = (x, z, yaw, i, candidates = crew) => {
      const suit = i % 3 ? 0x233652 : 0xdaa534;
      // Allow room for a raised arm on the apron. Keep the narrower poses at the workbenches.
      const pose = choose(candidates, z > 3 ? .86 : .68, x, z);
      person(group.matrixWorld, x, .07, z, yaw, pose, { uniform: suit });
    };
    place(50.26, 2.4, 3.59, 0);
    place(6.08, 2.21, 3.03, 0);
    for (const i of [0, 3, 4, 6, 7, 10, 12, 13]) {
      const x = i * 8 - 52;
      // A crew member points down the pit lane from the first open bay.
      place(x - .46, 3.17 + random() * .46, random() * .79 - .2, i, i === 13 ? guides : crew);
      if (i % 3 !== 0) place(x + .56, 3.38, random() * .55 - .8, i + 1);
    }
    for (const { x, door } of openBays) {
      if (door > .31) continue;
      const i = (x + 52) / 8;
      const bench = (i % 3 ? 1 : -1) * (1.26 + door);
      place(x + bench, -6.03, Math.PI + (random() - .5) * .7, i);
    }
  }
  function service(group, x, side) {
    group.updateMatrixWorld();
    const at = (offset, z, yaw, shirt) => {
      const u = x + offset * side;
      person(group.matrixWorld, u, .04, z, yaw * side, choose(crew, .86, u, z), { uniform: shirt });
    };
    at(-1.14, -.99, 3.62, 0x233652);
    at(.55, -3.49, 1.18, 0xdaa534);
    if (side > 0) at(-.29, -4.4, 2.9, 0x233652);
  }
  function marshal(group, x, y, z, yaw, side) {
    group.updateMatrixWorld();
    // A marshal needs full cover at the waist and knees.
    const suits = crew.filter(model => model.mount.ear && model.width < .72);
    const model = suits[Math.floor(random() * suits.length)];
    person(group.matrixWorld, x, y, z, yaw, model, { uniform: side < 0 ? 0xee5717 : 0xf36418, highVisibility: true });
  }
  // The workers stand on open ground. Keep their shadows when the mesh detail changes.
  function addPeople(instances, levels, thresholds) {
    const workers = [], audience = [];
    for (const person of instances) (person.worker ? workers : audience).push(person);
    if (audience.length) scenery.add(audience, levels, thresholds);
    if (workers.length) {
      const lit = levels.map(parts => parts.map(part => ({ ...part, castShadow: true })));
      scenery.add(workers, lit, thresholds);
    }
  }
  function finish() {
    if (shadows.length) scene.add(crewContact(shadows, surfaces.footprints));
    if (seats.length) {
      const plastic = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
      const geometry = chairGeometry();
      scenery.add(seats, [[{ name: 'Grandstand seats', geometry, material: plastic, receiveShadow: true }]]);
    }
    const lighting = { time: windTime, carPosition };
    const clothes = crowdMaterials({ ...lighting, map: surfaces.visitors, hair: surfaces.hair });
    for (const [model, instances] of groups) {
      if (!instances.length) continue;
      const levels = model.levels.map((packed, i) => [{
        geometry: readMesh(packed), name: 'Spectators', ...clothes,
        castShadow: i === 0, receiveShadow: true,
      }]);
      addPeople(instances, levels, [182, 75]);
    }
    for (const { model, instances, fits } of accessories.values()) {
      if (!instances.length) continue;
      const transforms = fits.map(fit => new THREE.Matrix4().fromArray(fit));
      const trim = crowdMaterials({ ...lighting, fits: transforms, kind: model.kind });
      const levels = model.levels.map((packed, i) => [{
        geometry: readMesh(packed), name: 'Spectator ' + model.kind, ...trim,
        castShadow: i === 0, receiveShadow: true,
      }]);
      addPeople(instances, levels, [275]);
    }
  }
  return { stand, table, bank, terrace, pit, service, marshal, finish, carPosition };
}

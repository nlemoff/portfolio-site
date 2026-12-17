import * as THREE from 'three';
import { meshBytes } from './geometry.js';

// Each scan has a local origin at its base. All distances use the same origin and scale.
export function readMesh({ data, count }) {
  const { buffer } = meshBytes(data);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Int16Array(buffer, 0, count * 3), 3, true));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(buffer, count * 6, count * 2), 2, true));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buffer, count * 10, count * 3), 3, true));
  geometry.setAttribute('mask', new THREE.BufferAttribute(new Uint8Array(buffer, count * 13, count * 3), 3, true));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer, count * 16), 1));
  return geometry;
}

// A camera change can replace the visible prefix between two draws of the same scene.
export function uploadPlacements(matrices, colors, count) {
  for (const attribute of [matrices, colors]) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * attribute.itemSize);
    attribute.needsUpdate = true;
  }
}

// Branches and trunks share the same placements. Each pass uploads only the visible instances.
function batch(scene, parts, instances, pass, transition = 0) {
  const capacity = instances.length;
  const cameraOnly = new Int32Array(capacity);
  const cameraWeights = transition ? new Float32Array(capacity) : null;
  const coverage = transition ? new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1) : null;
  coverage?.setUsage(THREE.DynamicDrawUsage);
  let deferred = 0, shadowCount = 0, drawCount = 0;
  const matrices = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 16), 16);
  const colors = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  matrices.setUsage(THREE.DynamicDrawUsage);
  colors.setUsage(THREE.DynamicDrawUsage);
  const meshes = parts.map(({ geometry, material, name, castShadow, receiveShadow, depth, order }) => {
    if (coverage) geometry.setAttribute('detailCoverage', coverage);
    const mesh = new THREE.InstancedMesh(geometry, material, 0);
    mesh.name = name;
    if (depth) mesh.customDepthMaterial = depth;
    mesh.instanceMatrix = matrices;
    mesh.instanceColor = colors;
    mesh.frustumCulled = false;
    if (castShadow && pass !== 'camera') {
      // The shadow pass needs only the first part of each instance buffer.
      mesh.onBeforeShadow = () => { mesh.count = shadowCount; };
      mesh.onAfterShadow = () => { mesh.count = drawCount; };
    }
    mesh.receiveShadow = !!receiveShadow;
    mesh.renderOrder = order ?? 0;
    scene.add(mesh);
    return mesh;
  });
  const visible = new Int32Array(capacity).fill(-1);
  let count = 0, changed = false, fading = false;
  function place(i, weight = 1) {
    const slot = count++;
    if (coverage && coverage.array[slot] !== weight) {
      coverage.array[slot] = weight;
      fading = true;
    }
    if (visible[slot] === i) return;
    visible[slot] = i;
    const item = instances[i];
    item.matrix.toArray(matrices.array, slot * 16);
    item.color.toArray(colors.array, slot * 3);
    changed = true;
  }
  function finish() {
    shadowCount = count;
    for (let i = 0; i < deferred; i++) place(cameraOnly[i], cameraWeights?.[i]);
    deferred = 0;
    drawCount = pass === 'shadow' ? 0 : count;
    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i];
      mesh.visible = count > 0;
      mesh.count = drawCount;
      mesh.castShadow = pass !== 'camera' && shadowCount > 0 && !!parts[i].castShadow;
    }
    if (changed) {
      uploadPlacements(matrices, colors, count);
      changed = false;
    }
    if (fading) {
      coverage.clearUpdateRanges();
      coverage.addUpdateRange(0, count);
      coverage.needsUpdate = true;
      fading = false;
    }
    count = 0;
  }
  function defer(i, weight = 1) {
    if (cameraWeights) cameraWeights[deferred] = weight;
    cameraOnly[deferred++] = i;
  }
  return { place, finish, defer };
}

// A solid wall blocks the rays between the camera and its four edges.
// Test the complete sphere so a person or branch at the edge stays visible.
function wallVolume(group, width, bottom, top, z) {
  const half = width / 2;
  const corners = [[-half, bottom], [half, bottom], [half, top], [-half, top]]
    .map(([x, y]) => group.localToWorld(new THREE.Vector3(x, y, z)));
  const center = corners[0].clone().lerp(corners[2], .5);
  const bounds = new THREE.Sphere(center, center.distanceTo(corners[0]));
  const planes = corners.map(() => new THREE.Plane());
  const back = new THREE.Plane().setFromCoplanarPoints(corners[0], corners[1], corners[2]);
  function update(eye) {
    if (back.distanceToPoint(eye) > 0) back.negate();
    for (let i = 0; i < 4; i++) {
      const plane = planes[i].setFromCoplanarPoints(eye, corners[i], corners[(i + 1) % 4]);
      if (plane.distanceToPoint(center) < 0) plane.negate();
    }
  }
  function beyond(center, radius) {
    if (back.distanceToPoint(center) <= radius) return false;
    for (const plane of planes) if (plane.distanceToPoint(center) <= radius) return false;
    return true;
  }
  function hides({ center, radius }, margin = 0) {
    return beyond(center, radius + margin);
  }
  function overlaps({ center, radius }) {
    return beyond(center, -radius);
  }
  return { update, hides, overlaps, bounds, back };
}

// Choose detail by projected size. The road mirror and the six paint reflections have
// separate frustums and pixel densities. A light can also see objects behind the driver.
export function createScenery(scene, mainCamera, terrain, photoActive) {
  const groups = [], walls = [], regions = new Map();
  let garage;
  const transform = new THREE.Matrix4(), frustum = new THREE.Frustum();
  const eye = new THREE.Vector3(), direction = new THREE.Vector3();
  // The instances stay in their original draw order. Each cell can reject many tests at once.
  function cellFor({ bounds }) {
    const key = `${Math.floor(bounds.center.x / 64)},${Math.floor(bounds.center.z / 64)}`;
    let cell = regions.get(key);
    if (!cell) {
      cell = { bounds: new THREE.Sphere(), visible: true, shadow: false, inside: false, checkWalls: false };
      regions.set(key, cell);
    }
    cell.bounds.union(bounds);
    return cell;
  }
  function add(instances, levels, thresholds = [], transition = 0) {
    if (!instances.length) return;
    if (thresholds.length !== levels.length - 1) throw new Error('Each change in mesh detail needs a size in pixels.');
    const batches = levels.map((parts, level) => batch(scene, parts, instances, level === 1 ? 'camera' : 'both', transition));
    const casts = levels.map(parts => parts.some(part => part.castShadow));
    // Only the middle level can cast shadows from outside the camera view.
    const shadow = casts[1] ? batch(scene, levels[1].filter(part => part.castShadow), instances, 'shadow') : null;
    const cells = instances.map(cellFor);
    // A cache entry applies to one fixed sphere. Only the main camera uses this cache.
    const clearAt = terrain ? new Float64Array(instances.length * 3).fill(-Infinity) : null;
    // Seats and spectators often occupy one cell for many consecutive instances.
    const runEnd = new Uint32Array(instances.length);
    for (let i = cells.length - 1; i >= 0; i--) {
      runEnd[i] = cells[i] === cells[i + 1] ? runEnd[i + 1] : i;
    }
    groups.push({ runEnd, clearAt, instances, batches, thresholds, casts, shadow, transition, cells });
  }
  function addWall(group, width, bottom, top, z, facade) {
    walls.push(wallVolume(group, width, bottom, top, z));
    if (facade) {
      const section = wallVolume(group, width - .2, facade.bottom, facade.top, facade.z);
      garage = { ...section, clearance: facade.clearance };
    }
  }
  function blocked(bounds) {
    for (const wall of walls) if (wall.hides(bounds)) return true;
    return false;
  }
  function contains(frustum, bounds) {
    for (const plane of frustum.planes) if (plane.distanceToPoint(bounds.center) < bounds.radius) return false;
    return true;
  }
  const lightDirection = new THREE.Vector3(), shadowPlanes = [];
  function castsIntoView({ center, radius }) {
    // Allow one meter for branch motion, the receiver bias, and the shadow filter.
    for (const plane of shadowPlanes) if (plane.distanceToPoint(center) < -radius - 1) return false;
    return true;
  }
  function select(camera, height, shadows, localSun) {
    eye.setFromMatrixPosition(camera.matrixWorld);
    direction.setFromMatrixColumn(camera.matrixWorld, 2).negate();
    transform.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(transform);
    for (const wall of walls) wall.update(eye);
    // The cube camera inverts its vertical projection for paint reflections.
    const projection = camera.projectionMatrix.elements;
    const focalLength = .5 * height * Math.abs(projection[5]);
    const nearRadius = camera.near * Math.hypot(1, (1 + Math.abs(projection[8])) / projection[0],
      (1 + Math.abs(projection[9])) / projection[5]);
    const main = camera === mainCamera && camera.isPerspectiveCamera;
    const driving = main && nearRadius < 1 && !photoActive?.();
    shadowPlanes.length = 0;
    if (driving && localSun) {
      lightDirection.subVectors(localSun.position, localSun.target.position);
      // Beyond these planes a shadow ray can only travel farther outside the view.
      for (const plane of frustum.planes) {
        if (plane.normal.dot(lightDirection) >= 0) shadowPlanes.push(plane);
      }
    }
    const hills = main && terrain?.aboveGround(eye, nearRadius + .1);
    // The near plane must stay outside the full depth of the garage.
    const checkGarage = driving && garage && frustum.intersectsSphere(garage.bounds) &&
      Math.abs(garage.back.distanceToPoint(eye)) > garage.clearance + nearRadius;
    if (checkGarage) garage.update(eye);
    for (const cell of regions.values()) {
      cell.visible = frustum.intersectsSphere(cell.bounds) && !blocked(cell.bounds);
      cell.inside = cell.visible && contains(frustum, cell.bounds);
      cell.checkWalls = false;
      if (cell.visible) for (const wall of walls) {
        if (!wall.overlaps(cell.bounds)) continue;
        cell.checkWalls = true;
        break;
      }
      cell.shadow = shadows && shadows.intersectsSphere(cell.bounds);
    }
    for (const { runEnd, clearAt, instances, batches, thresholds, casts, shadow, transition, cells } of groups) {
      for (let i = 0; i < instances.length; i++) {
        const cell = cells[i];
        if (!cell.visible && !cell.shadow) {
          i = runEnd[i];
          continue;
        }
        const { bounds, height: size } = instances[i];
        const point = bounds.center;
        if (!cell.visible || (!cell.inside && !frustum.intersectsSphere(bounds)) ||
            (cell.checkWalls && blocked(bounds))) {
          if (shadow && cell.shadow && shadows.intersectsSphere(bounds) && castsIntoView(bounds)) shadow.place(i);
          continue;
        }
        const depth = (point.x - eye.x) * direction.x + (point.y - eye.y) * direction.y + (point.z - eye.z) * direction.z;
        const pixels = size * focalLength / Math.max(.1, depth);
        let level = 0;
        while (level < thresholds.length && pixels < thresholds[level]) level++;
        const inShadowMap = casts[level] && cell.shadow && shadows.intersectsSphere(bounds);
        if (depth > 125 && !inShadowMap) {
          if (checkGarage && garage.hides(bounds, .3)) continue;
          if (hills && terrain.hides(eye, bounds, driving, clearAt, 3 * i)) continue;
        }
        // Overlap adjacent meshes only in the main view. Only one mesh casts the shadow.
        let weight = 1;
        if (transition && level > 0 && camera === mainCamera) {
          const ratio = pixels / thresholds[level - 1];
          if (ratio > 1 - transition) {
            weight = Math.fround((1 - ratio) / transition);
            batches[level - 1].defer(i, -weight);
          }
        }
        if (!casts[level] || inShadowMap) {
          batches[level].place(i, weight);
          if (level === 1) shadow?.place(i);
        } else batches[level].defer(i, weight);
      }
      for (const group of batches) group.finish();
      shadow?.finish();
    }
  }
  function install(sun, grass, updateFlags, sharedShadows) {
    const previous = scene.onBeforeRender;
    scene.onBeforeRender = (renderer, world, camera) => {
      const target = renderer.getRenderTarget();
      previous(renderer, world, camera);
      // The car shadow pass uses a separate layer and has no scenery.
      if (!camera.layers.isEnabled(0)) return;
      const height = target ? target.height : renderer.domElement.height;
      const refresh = renderer.shadowMap?.autoUpdate !== false || renderer.shadowMap.needsUpdate;
      let shadows;
      if (camera === mainCamera && sun.castShadow && refresh) {
        sun.shadow.updateMatrices(sun);
        shadows = sun.shadow.getFrustum();
      }
      // The grid reuses shadows between frames. The mirror and paint cameras need other angles.
      const localSun = shadows && renderer.shadowMap?.autoUpdate && !sharedShadows?.() ? sun : null;
      select(camera, height, shadows, localSun);
      grass?.select(eye, frustum);
      updateFlags?.(frustum);
    };
  }
  return { add, addWall, install, eye: mainCamera.position };
}

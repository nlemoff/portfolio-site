// Run npm install --no-save --package-lock=false playwright && npx playwright install chromium
// Run node --test tests/racing/game.test.mjs from the project root.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';

test('Ridge time trial', async t => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://game.test') return route.abort();
    return route.fulfill({ path: 'public' + url.pathname });
  });
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await t.test('The title hides empty controls until the game is ready', async () => {
    const moduleReady = Promise.withResolvers();
    await page.route('**/three.module.min.js', async route => {
      await moduleReady.promise;
      await route.fallback();
    }, { times: 1 });
    await page.goto('http://game.test/games/racing/index.html', { waitUntil: 'commit' });
    try {
      await page.locator('#bFull').waitFor({ state: 'attached' });
      assert.ok(await page.getByRole('status').isVisible());
      assert.equal(await page.getByRole('button').count(), 0);
      assert.ok(await page.locator('.specs').isHidden());
    } finally {
      moduleReady.resolve();
    }
    await page.waitForLoadState('load', { timeout: 60_000 });
    assert.ok(await page.locator('#loadStatus').isHidden());
    assert.ok(await page.locator('#goBtn').isVisible());
    assert.ok(await page.locator('.specs').isVisible());
  });
  assert.deepEqual(errors, []);
  const key = code => page.keyboard.press(code);

  await t.test('The menu changes cars and circuits without a reload or a 3D draw', async () => {
    const game = await page.evaluateHandle(() => window.__racing);
    await page.locator('[data-car="sn4"]').click();
    await page.locator('[data-track="spa"]').click();
    await page.clock.runFor(200);
    const state = await game.evaluate(r => ({
      car: r.VP.id, track: r.TRACK_ID, layout: r.T.N === r.RL.N,
      selected: document.querySelector('#trackPick [aria-checked="true"]').dataset.track,
      draws: r.renderer.info.render.calls, model: !!r.car3, bufferWidth: r.renderer.domElement.width,
    }));
    assert.deepEqual(state, { car: 'sn4', track: 'spa', layout: true, selected: 'spa', draws: 0, model: false, bufferWidth: 1 });
    await page.locator('[data-track="ridge"]').click();
    await game.dispose();
  });

  await key('3');
  await key('Enter');
  await page.clock.runFor(16);
  assert.ok(await page.locator('#loadStatus').isVisible());
  assert.equal(await page.locator('#loadStatus').textContent(), 'Preparing Ridge · SN5');
  await page.clock.runFor(16);
  assert.ok(await page.locator('#loadStatus').isHidden());
  const grid = await page.evaluate(() => {
    const { VP, G, renderer } = window.__racing;
    const draws = renderer.info.render.calls;
    const gl = renderer.getContext();
    const glError = gl.getError();
    // Keep the real physics and the HUD. Skip GPU work for the rest of the run.
    renderer.render = () => {};
    return { id: VP.id, mode: G.mode, draws, glError, bufferWidth: renderer.domElement.width };
  });
  assert.equal(grid.id, 'sn5');
  assert.equal(grid.mode, 'countdown');
  assert.equal(grid.bufferWidth, 640);
  assert.ok(grid.draws > 0);
  assert.deepEqual(errors, []);
  assert.equal(grid.glError, 0);

  await t.test('The grid prepares 3D people and trees beyond the first camera view', async () => {
    const result = await page.evaluate(() => {
      const { scene, renderer } = window.__racing;
      const types = new Set(['Spectators', 'Bark', 'Pine boughs', 'Outer branches', 'Bank plants']);
      const absent = new Set(types), hidden = new Set(), flat = new Set(), missing = new Set();
      scene.traverse(mesh => {
        if (!types.has(mesh.name)) return;
        const { geometry, material } = mesh;
        if (!renderer.properties.get(material).currentProgram) missing.add(mesh.name);
        absent.delete(mesh.name);
        if (!mesh.visible) hidden.add(mesh.name);
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        const { min, max } = geometry.boundingBox;
        // Each scan uses one unit of normalized height before the instance transform.
        if (max.x - min.x < .1 || max.y - min.y < .5 || max.z - min.z < .1) flat.add(mesh.name);
      });
      return { absent: [...absent], hidden: [...hidden], flat: [...flat], missing: [...missing] };
    });
    assert.deepEqual(result.absent, []);
    assert.ok(result.hidden.includes('Spectators'));
    assert.ok(result.hidden.includes('Bark'));
    assert.deepEqual(result.flat, []);
    assert.deepEqual(result.missing, []);
  });

  await t.test('The light on each spectator matches the headwear and the hair mask', async () => {
    const result = await page.evaluate(() => {
      const { scene, renderer } = window.__racing;
      const shades = scene.getObjectByName('Spectator shades').material;
      const people = scene.children.filter(mesh => mesh.name === 'Spectators');
      const { hairMask } = renderer.properties.get(people[0].material).uniforms;
      const shadeRanges = [];
      for (const batch of people) {
        // A negative green channel identifies a scan with a cap.
        if (!Array.from({ length: batch.count }, (_, i) => batch.instanceColor.getY(i)).some(g => g < 0)) continue;
        const { position, mask } = batch.geometry.attributes;
        let min = 1, max = 0;
        for (let i = 0; i < position.count; i++) {
          if (position.getY(i) <= .74) continue;
          min = Math.min(min, mask.getX(i));
          max = Math.max(max, mask.getX(i));
        }
        shadeRanges.push([min, max]);
      }
      return { shadeRanges, hair: hairMask.value.name, reflective: shades.isMeshStandardMaterial && !!shades.defines.SUNGLASSES };
    });
    assert.equal(result.hair, 'hair');
    assert.equal(result.reflective, true);
    assert.ok(result.shadeRanges.length > 0);
    for (const [min, max] of result.shadeRanges) assert.ok(min < .95 && max >= .99);
  });

  await t.test('The pit crew shares one contact shadow draw with five distinct footprints', async () => {
    const result = await page.evaluate(() => {
      const { scene } = window.__racing;
      const group = scene.getObjectByName('Crew contact shadows');
      const { geometry, material } = group.children[0];
      const { uv } = geometry.attributes;
      const slots = new Set();
      for (let i = 0; i < uv.count; i += 4) {
        slots.add(Math.round(5 * Math.min(uv.getX(i), uv.getX(i + 1))));
      }
      return { draws: group.children.length, map: material.alphaMap.name, slots: [...slots].sort() };
    });
    assert.deepEqual(result, { draws: 1, map: 'footprints', slots: [0, 1, 2, 3, 4] });
  });

  await t.test('Track workers keep their shadows as the camera moves past them', async () => {
    const result = await page.evaluate(async () => {
      const THREE = await import('three');
      const { createSpectators } = await import('./spectators.js');
      const scene = new THREE.Scene();
      const group = new THREE.Group();
      const result = { workers: 0, spectators: 0, accessories: 0 };
      const scenery = {
        add(instances, levels) {
          const body = levels[0][0].name === 'Spectators';
          for (const person of instances) {
            // The table is on the opposite side of the circuit.
            const worker = person.bounds.center.x > 0;
            if (body) result[worker ? 'workers' : 'spectators']++;
            else if (worker) result.accessories++;
            for (const [index, parts] of levels.entries()) {
              if (parts.some(part => part.castShadow !== (worker || index === 0))) {
                throw Error('Incorrect shadow at level ' + index + ' for ' + parts[0].name);
              }
            }
          }
        },
      };
      const surfaces = { visitors: new THREE.Texture(), hair: new THREE.Texture(), footprints: new THREE.Texture() };
      const people = createSpectators({ scene, scenery, track: { N: 800 }, surfaces });
      people.service(group, 12, 1);
      people.marshal(group, 20, 0, 0, 0, -1);
      people.table(group.matrixWorld, -20, 0);
      people.finish();
      return result;
    });
    assert.equal(result.workers, 4);
    assert.equal(result.spectators, 1);
    assert.ok(result.accessories > 0);
  });

  await t.test('The strip of bare soil follows both sides of the paved shoulder', async () => {
    const result = await page.evaluate(() => {
      const { scene, T, renderer } = window.__racing;
      const { geometry, material } = scene.getObjectByName('Verge');
      const { position, shoulder } = geometry.attributes;
      const stride = position.count / (2 * (T.N + 1));
      let uncovered = 0, paved = 0;
      for (let i = 0; i < position.count; i += stride) {
        if (!(shoulder.getX(i) <= 0 && shoulder.getY(i) > 0)) uncovered++;
        if (shoulder.getX(i) < -.1) paved++;
      }
      const { soil, meadow } = renderer.properties.get(material).uniforms;
      const seam = T.N * stride;
      const closed = [0, seam + stride].every(start => shoulder.getZ(start) === shoulder.getZ(start + seam));
      return { count: shoulder.count, vertices: position.count, uncovered, paved, closed,
        components: shoulder.itemSize, soil: soil.value.name, meadow: meadow.value.name };
    });
    assert.equal(result.soil, 'dirt');
    assert.equal(result.meadow, 'field');
    assert.equal(result.components, 3);
    assert.equal(result.closed, true);
    assert.equal(result.count, result.vertices);
    assert.equal(result.uncovered, 0);
    assert.ok(result.paved > 0 && result.paved < result.count);
  });

  await t.test('The steel rail has six folds with a continuous surface at each joint', async () => {
    const result = await page.evaluate(() => {
      const { geometry, material } = window.__racing.scene.getObjectByName('Guardrail');
      const { position, normal, uv } = geometry.attributes;
      let stride = 1, rises = 0, joints = 0, shared = 0;
      while (stride < position.count && uv.getY(stride) > 0) {
        if (normal.getY(stride) > .2 && normal.getY(stride - 1) < -.2) rises++;
        stride++;
      }
      const span = (stride - 1) * 6;
      if (!span) throw new Error('The rail has no folds.');
      for (let i = span; i < geometry.index.count; i += span) {
        const end = geometry.index.getX(i - span) + stride;
        const start = geometry.index.getX(i);
        if (uv.getX(start) !== uv.getX(end)) continue;
        joints++;
        if (start === end) shared++;
      }
      return { rises, joints, shared, map: material.map.name, metal: material.metalnessMap.name };
    });
    assert.equal(result.rises, 6);
    assert.ok(result.joints > 0);
    assert.equal(result.shared, result.joints);
    assert.equal(result.map, 'rail');
    assert.equal(result.metal, 'zinc');
  });

  await t.test('The barriers use individual concrete blocks and padded panels with rounded ends', async () => {
    const panels = await page.evaluate(() => ['Pit wall', 'Impact'].map(name => {
      const { geometry, material } = window.__racing.scene.getObjectByName(name);
      const { position, uv } = geometry.attributes;
      const span = Math.hypot(position.getX(40) - position.getX(0), position.getZ(40) - position.getZ(0));
      return {
        blocks: position.count / 48, span, width: uv.getX(40) - uv.getX(0),
        map: material.map.name, relief: material.bumpMap === material.map && material.roughnessMap === material.map,
      };
    }));
    for (const { blocks, relief } of panels) {
      assert.ok(Number.isInteger(blocks) && blocks > 0);
      assert.ok(relief);
    }
    const [concrete, padding] = panels;
    assert.equal(concrete.map, 'concrete');
    assert.ok(Math.abs(concrete.width * 1.805 - concrete.span) < .04);
    assert.equal(padding.map, 'padding');
    assert.equal(padding.width, .25);
  });

  await t.test('The selected chassis has baked shading for each surface vertex', async () => {
    const shading = await page.evaluate(() => {
      let vertices = 0, incomplete = 0;
      window.__racing.car3.body.traverse(({ geometry }) => {
        const values = geometry?.attributes.carOcclusion;
        if (!values) return;
        vertices += values.count;
        if (values.count !== geometry.attributes.position.count || !values.normalized) incomplete++;
      });
      return { vertices, incomplete };
    });
    assert.ok(shading.vertices > 60_000);
    assert.equal(shading.incomplete, 0);
  });

  await t.test('Dry tire marks join on the pavement and stop after a gap', async () => {
    const result = await page.evaluate(async () => {
      const { Group } = await import('three');
      const { createTireMarks } = await import('./tire-marks.js');
      const { scene, T } = window.__racing;
      const group = new Group(), marks = createTireMarks(group);
      const { geometry } = group.getObjectByName('Tire marks');
      const { position, deposit } = geometry.attributes;
      function advance(s, load, off = false) {
        const wheel = { load, worldX: T.X[0] + s * T.TX[0], worldY: T.Y[0] + s * T.TY[0] };
        marks.update(scene, { slip: [2], off: [off] }, [wheel], 23);
        return geometry.drawRange.count;
      }
      const counts = [advance(0, 300), advance(.2, 300), advance(.4, 900),
        advance(.6, 900, true), advance(.8, 900), advance(5, 900)];
      const join = position.array.slice(6, 12).every((v, i) => v === position.array[12 + i]);
      const pressure = deposit.getZ(2) > 0 && deposit.getZ(6) > deposit.getZ(2);
      marks.clear();
      counts.push(advance(.9, 900));
      return { counts, join, pressure };
    });
    assert.deepEqual(result, { counts: [0, 6, 12, 12, 12, 12, 0], join: true, pressure: true });
  });

  await t.test('Sliding tires produce smoke in proportion to load, slip and speed', async () => {
    const result = await page.evaluate(async () => {
      const { Group } = await import('three');
      const { createSpray } = await import('./spray.js');
      const group = new Group(), spray = createSpray(group);
      const { geometry, material } = group.children[0];
      function sample(slip, load, speed, hz = 60) {
        spray.clear();
        const car = { slip: [slip], off: [false], psi: 0, vx: speed, vy: 0 };
        const wheel = { load, height: 0, worldX: 0, worldY: 0 };
        for (let i = 0; i < hz / 2; i++) {
          wheel.worldX += speed / hz;
          spray.tire(0, car, wheel, speed, 1 / hz);
          spray.update(1 / hz, group.position, (point, light) => light.setRGB(.8, .6, .4));
        }
        return geometry.instanceCount ? geometry.attributes.plume.getW(0) * geometry.instanceCount : 0;
      }
      const none = [sample(1.15, 900, 20), sample(5, 0, 20), sample(5, 900, 4)];
      const locked = sample(5, 900, 20);
      const less = [sample(2, 900, 20), sample(5, 300, 20), sample(5, 900, 9)];
      return { none, locked, less, fast: sample(5, 900, 20, 120), light: material.uniforms.irradiance.value.toArray() };
    });
    assert.deepEqual(result.none, [0, 0, 0]);
    assert.ok(result.less.every(value => value > 0 && value < result.locked));
    assert.equal(result.fast, result.locked);
    assert.deepEqual(result.light, [.8, .6, .4]);
  });

  await t.test('Each eye sits behind the transparent visor and inside the helmet opening', async () => {
    const eyes = await page.evaluate(async () => {
      const { Raycaster, Vector3 } = await import('three');
      const { helm } = window.__racing.car3;
      helm.updateWorldMatrix(true, true);
      const forward = new Vector3(-1, 0, 0).transformDirection(helm.matrixWorld);
      return [-1, 1].map(side => {
        const start = helm.localToWorld(new Vector3(.23, .005, side * .0315));
        const ray = new Raycaster(start, forward);
        const [shield, face] = ray.intersectObjects(helm.children, false);
        return { glass: shield.object.material.transparent, skin: face.object.material.map?.name,
          distance: face.distance - shield.distance, u: face.uv.x };
      });
    });
    for (const eye of eyes) {
      assert.ok(eye.glass);
      assert.equal(eye.skin, 'driver');
      assert.ok(eye.distance > .05 && eye.distance < .07);
    }
    assert.ok(Math.abs(eyes[0].u - .752) < .003 && Math.abs(eyes[1].u - .266) < .003);
  });

  await t.test('The driver repeats each blink on a replay seek and keeps both eyes open in a hard turn', async () => {
    const states = await page.evaluate(() => {
      const { helm, updateBlink } = window.__racing.car3;
      const lids = helm.children.find(o => o.geometry?.morphAttributes.position);
      function sample(time, ay = 0) {
        updateBlink({ delta: 0, ax: 0, ay }, time);
        return lids.visible ? lids.morphTargetInfluences[1] : 0;
      }
      return [sample(2.43), sample(2.8), sample(2.43), sample(2.43, 10), sample(0)];
    });
    assert.deepEqual(states, [1, 0, 1, 0, 0]);
  });

  const chaseDistance = () => page.evaluate(() => {
    const { car, camera } = window.__racing;
    return Math.hypot(camera.position.x - car.x, camera.position.z + car.y);
  });
  const gridDistance = await chaseDistance();
  await t.test('The drive chain follows both rear wheels and returns to the same pose after a seek', async () => {
    const drive = await page.evaluate(async () => {
      const { poseVehicle } = await import('./vehicle.js');
      const { car3, car, ghost3, VP } = window.__racing;
      const flat = { halfWidth: Infinity, trackH: () => 0, project: (x, y) => ({ s: x, d: y }) };
      const links = car3.g.getObjectByName('Drive chain');
      const sprocket = car3.g.getObjectByName('Rear sprocket');
      const pinion = car3.g.getObjectByName('Motor pinion');
      function pose(left, right) {
        poseVehicle(car3, { ...car, spin: [0, 0, left, right] }, VP, flat, 0);
        return { angle: sprocket.rotation.z, motor: pinion.rotation.z, pins: links.instanceMatrix.array.slice() };
      }
      const rest = pose(0, 0), forward = pose(-1, -1.5), back = pose(1, 2.5), repeat = pose(-1, -1.5);
      const stopped = pose(-1, 1);
      poseVehicle(car3, car, VP, flat, 0);
      return {
        forward: forward.angle - rest.angle, reverse: back.angle - rest.angle,
        ratio: (forward.motor - rest.motor) / (forward.angle - rest.angle),
        moving: forward.pins.some((x, i) => x !== rest.pins[i]),
        repeat: forward.pins.every((x, i) => x === repeat.pins[i]),
        stopped: stopped.pins.every((x, i) => x === rest.pins[i]),
        ghost: !!ghost3.g.getObjectByName('Drive chain'),
      };
    });
    assert.ok(Math.abs(drive.forward + 1.25) < 1e-8);
    assert.ok(Math.abs(drive.reverse - 1.75) < 1e-8);
    assert.ok(Math.abs(drive.ratio - 2.91) < .005);
    assert.ok(drive.moving && drive.repeat && drive.stopped);
    assert.equal(drive.ghost, false);
  });

  await t.test('Pause stops the timer and the car', async () => {
    await page.keyboard.down('ArrowUp');
    await page.clock.runFor(7200);
    await key('Escape');
    const read = () => page.evaluate(() => {
      const { G, car } = window.__racing;
      return { t: G.t, speed: car.vx, distance: car.s, paused: G.paused };
    });
    const paused = await read();
    assert.ok(paused.paused && paused.speed > 5);
    assert.ok(Math.abs(await chaseDistance() - gridDistance) < 0.4, 'The camera must stay close at speed.');
    await page.clock.runFor(1000);
    assert.deepEqual(await read(), paused);
    await page.keyboard.up('ArrowUp');
  });

  await t.test('Driver view hides the helmet and updates the dashboard', async () => {
    const version = () => page.evaluate(() => {
      const { dash } = window.__racing.car3;
      return dash.texture.version;
    });
    const before = await version();
    await key('Escape');
    for (let i = 0; i < 3; i++) await key('c');
    await page.clock.runFor(160);
    const camera = await page.evaluate(() => {
      const { G, car3, car } = window.__racing;
      return { mode: G.camMode, helmet: car3.helm.visible, dash: car3.dash.speed,
        speed: Math.round(Math.hypot(car.vx, car.vy) * 3.6) };
    });
    assert.equal(camera.mode, 3);
    assert.equal(camera.helmet, false);
    assert.ok(await version() > before);
    assert.equal(camera.speed, camera.dash);
  });

  await t.test('Each sleeve stays closed through the elbow in the driver view', async () => {
    const result = await page.evaluate(() => {
      const { car3, car, poseDriver } = window.__racing;
      const point = car3.sw.position.clone(), edge = point.clone();
      let gap = 0;
      for (const degrees of [-38, -23, 0, 23, 38]) {
        poseDriver(car3, degrees * Math.PI / 180);
        car3.body.updateWorldMatrix(true, true);
        for (const { up, fo } of car3.arms) {
          const upper = up.geometry.attributes.position;
          const lower = fo.geometry.attributes.position;
          // Match each vertex along the first forearm ring to the last upper sleeve ring.
          for (let i = 0; i < 40; i++) {
            point.fromBufferAttribute(lower, i).applyMatrix4(fo.matrixWorld);
            let nearest = Infinity;
            for (let j = upper.count - 41; j < upper.count; j++) {
              edge.fromBufferAttribute(upper, j).applyMatrix4(up.matrixWorld);
              nearest = Math.min(nearest, edge.distanceTo(point));
            }
            gap = Math.max(gap, nearest);
          }
        }
      }
      poseDriver(car3, car.delta);
      return { gap, visible: car3.arms.every(arm => arm.up.visible && arm.fo.visible) };
    });
    assert.ok(result.visible);
    assert.ok(result.gap < 1e-6);
  });

  await t.test('Both gloves stay on the wheel and meet the sleeves at full lock', async () => {
    const fit = await page.evaluate(() => {
      const { car3, car, poseDriver } = window.__racing;
      const [left, right] = car3.hands;
      const point = left.position.clone(), wrist = point.clone();
      let gap = 0, heelTravel = 0, fingerTravel = 0;
      for (const degrees of [-38, -21, 0, 21, 38]) {
        poseDriver(car3, degrees * Math.PI / 180);
        car3.body.updateWorldMatrix(true, true);
        car3.arms.forEach(({ fo }, i) => {
          const hand = car3.hands[i];
          hand.getWorldPosition(wrist);
          gap = Math.max(gap, wrist.distanceTo(fo.localToWorld(point.set(0, 1, 0))));
          const { position } = hand.geometry.attributes;
          for (let v = 0; v < position.count; v++) {
            hand.getVertexPosition(v, point);
            const distance = point.distanceTo(wrist.fromBufferAttribute(position, v));
            if (wrist.x >= .035) fingerTravel = Math.max(fingerTravel, distance);
            else heelTravel = Math.max(heelTravel, distance);
          }
        });
      }
      poseDriver(car3, car.delta);
      return {
        textured: !!left.material?.map && !!right.material?.map,
        attached: left.parent === car3.sw && right.parent === car3.sw,
        gap, heelTravel, fingerTravel,
      };
    });
    assert.ok(fit.textured && fit.attached);
    assert.ok(fit.gap < 1e-6, 'The sleeve must reach the glove pivot.');
    assert.ok(fit.heelTravel > .003 && fit.heelTravel < .04, 'The wrist must bend within the cuff.');
    assert.equal(fit.fingerTravel, 0);
  });

  await t.test('The front arms keep their length and the tires stay on the road under load', async () => {
    const result = await page.evaluate(async () => {
      const { poseVehicle } = await import('./vehicle.js');
      const { car3, car, VP } = window.__racing;
      const flat = { halfWidth: 5.6, trackH: () => 0, project: (x, y) => ({ s: x, d: y }) };
      const links = car3.g.getObjectByName('Suspension links');
      const matrix = links.matrix.clone(), point = car3.g.position.clone();
      const lengths = [];
      let change = 0, gap = 0;
      for (const load of [0, -1, 1]) {
        const probe = { ...car, spin: [...car.spin], x: 0, y: 0, psi: 0, vx: 20, ay: load * 14,
          delta: load * .5, Fz: [800 - load * 500, 800 + load * 500, 780 - load * 440, 780 + load * 440] };
        poseVehicle(car3, probe, VP, flat, 0);
        // Each arm has one tube and two fittings. Measure the four tubes at the first wheel.
        for (const i of [0, 3, 6, 9]) {
          links.getMatrixAt(i, matrix);
          const length = point.setFromMatrixColumn(matrix, 1).length();
          lengths[i] ??= length;
          change = Math.max(change, Math.abs(lengths[i] - length));
        }
        for (const wheel of car3.wheels) {
          point.set(0, wheel.deflection - VP.rw, wheel.spin.position.z);
          gap = Math.max(gap, Math.abs(wheel.steer.localToWorld(point).y - .02));
        }
      }
      return { change, gap };
    });
    assert.ok(result.change < 1e-6, 'A suspension arm changed length.');
    assert.ok(result.gap < 1e-5, 'A tire lost contact with the flat surface.');
  });

  await t.test('The tires stay on a bank when the front wing lifts the body', async () => {
    const gap = await page.evaluate(async () => {
      const { poseVehicle } = await import('./vehicle.js');
      const { car3, car, VP } = window.__racing;
      const bank = {
        halfWidth: 4, project: (x, y) => ({ s: x - y, d: 0 }),
        trackH: s => .14 * s + Math.min(.29, Math.max(0, .5 * (s - 1.5))),
      };
      const probe = { ...car, x: 0, y: 0, psi: 0, d: 4, vx: 0, vy: 0, r: 0, ay: 0, delta: 0 };
      car3.ride.reset();
      poseVehicle(car3, probe, VP, bank, 0);
      car3.ride.reset();
      const tip = car3.g.position.clone();
      return Math.max(...car3.wheels.map(wheel => {
        tip.set(0, wheel.deflection - VP.rw, wheel.spin.position.z);
        wheel.steer.localToWorld(tip);
        return Math.abs(tip.y - bank.trackH(tip.x + tip.z) - .02);
      }));
    });
    assert.ok(gap < .001, 'The tire missed the bank by ' + gap + ' m.');
  });

  await t.test('Restart from the grid and save a ghost after three laps', async () => {
    await key('c');
    await key('r');
    assert.equal(await page.evaluate(() => window.__racing.G.mode), 'countdown');
    await page.clock.runFor(16);
    assert.ok(Math.abs(await chaseDistance() - gridDistance) < 0.01);
    assert.ok(await page.locator('#loadStatus').isHidden());
    await page.evaluate(() => {
      const { car, T, G, PAD, RL, VP } = window.__racing;
      PAD.kind = 'wheel';
      // Follow a point about half a second ahead on the racing line.
      function drive() {
        if (G.mode === 'results') return;
        const speed = Math.hypot(car.vx, car.vy);
        const lead = Math.round(Math.max(5, speed * 0.48) / T.ds);
        const target = (car.idx + lead) % RL.N;
        const dx = RL.X[target] - car.x, dy = RL.Y[target] - car.y;
        const side = dy * Math.cos(car.psi) - dx * Math.sin(car.psi);
        const curvature = 2 * side / Math.max(1, dx * dx + dy * dy);
        PAD.steerDeg = Math.atan(VP.L * curvature) * VP.rack * 180 / Math.PI;
        const error = 0.76 * RL.v[target] - speed;
        PAD.thr = Math.min(1, Math.max(0, 0.16 + error * 0.75));
        PAD.brake = Math.min(1, Math.max(0, -error * 0.55));
        requestAnimationFrame(drive);
      }
      drive();
    });
    await page.clock.runFor(240_000);
    const result = await page.evaluate(() => {
      const { G, store } = window.__racing;
      return { mode: G.mode, laps: G.laps, best: store.bestLap, samples: store.ghost?.d.length / 3,
        replay: G.lapGhost?.d.length, times: store.tel?.t,
        duration: store.ghost.duration, bytes: atob(store.ghost.motion).length };
    });
    assert.equal(result.mode, 'results');
    assert.equal(result.laps.length, 3);
    assert.ok(result.laps.every(lap => lap.valid && lap.t > 40));
    assert.equal(result.best, Math.min(...result.laps.map(lap => lap.t)));
    assert.ok(Math.abs(result.samples - result.best / 0.05) < 2);
    assert.ok(result.replay > 0);
    assert.equal(result.duration, result.best);
    assert.equal(result.bytes, result.samples * 28);
    assert.equal(result.times[0], 0);
    assert.ok(result.times.every((t, i) => !i || t >= result.times[i - 1]));
    assert.ok(Math.abs(result.times.at(-1) - result.best) < 0.001);
  });

  await t.test('Review a sector and return to the same position after a replay', async () => {
    const record = () => page.evaluate(() => JSON.stringify(window.__racing.store));
    const original = await record();
    await page.locator('#rReview').click();
    assert.ok(await page.locator('#review').isVisible());
    const first = page.locator('#lapChoices button').first();
    await first.click();
    assert.equal(await first.getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('#pointRef').textContent(), /^Sim /);
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download lap telemetry as CSV' }).click();
    const download = await pending;
    assert.match(download.suggestedFilename(), /-ridge-simulation-lap-1-.*\.csv$/);
    const lines = (await readFile(await download.path(), 'utf8')).trim().split('\r\n');
    await download.delete();
    const expected = await page.evaluate(() => {
      const { ghost } = window.__racing.G.lapData[0];
      return { rows: ghost.d.length / 3, end: ghost.duration.toFixed(6) };
    });
    assert.equal(lines.length - 1, expected.rows);
    assert.equal(lines.at(-1).split(',')[0], expected.end);
    assert.ok(await page.locator('#review').isVisible());
    await page.locator('#reviewSectors button').nth(1).click();
    const position = await page.locator('#reviewDistance').inputValue();
    const start = await page.evaluate(() => window.__racing.G.lapData[0].sectors[0]);
    await page.locator('#watchPoint').click();
    await page.clock.runFor(48);
    const replay = await page.evaluate(() => ({ mode: window.__racing.G.mode, time: window.__racing.G.t }));
    assert.equal(replay.mode, 'replay');
    assert.ok(Math.abs(replay.time - start) < .1);
    await key('Escape');
    assert.ok(await page.locator('#review').isVisible());
    assert.equal(await page.locator('#reviewDistance').inputValue(), position);
    assert.equal(await page.evaluate(() => window.__racing.G.mode), 'results');
    assert.equal(await first.getAttribute('aria-pressed'), 'true');
    await page.locator('#lapChoices button').last().click();
    assert.match(await page.locator('#pointRef').textContent(), /^Best /);
    await key('Escape');
    assert.ok(await page.locator('#review').isHidden());
    await page.locator('#lapChoices button, #reviewSectors button').first().waitFor({ state: 'detached' });
    assert.ok(await page.evaluate(() => !document.getElementById('reviewDistance').oninput &&
      !document.getElementById('watchPoint').onclick && !document.getElementById('saveLap').onclick));
    assert.equal(await record(), original);
  });

  await t.test('Each car keeps a separate record', async () => {
    const best = await page.evaluate(() => window.__racing.store.bestLap);
    await key('Escape');
    await key('1');
    assert.equal(await page.evaluate(() => window.__racing.store.bestLap), null);
    assert.equal(await page.locator('#watchBest').isEnabled(), false);
    await key('3');
    assert.equal(await page.evaluate(() => window.__racing.store.bestLap), best);
  });

  await t.test('The best lap replay leaves the car, camera setting, and records intact', async () => {
    const state = () => page.evaluate(() => {
      const { car, prefs, store } = window.__racing;
      return { x: car.x, y: car.y, cam: prefs.cam, record: JSON.stringify(store) };
    });
    const before = await state();
    await page.locator('#watchBest').click();
    await page.clock.runFor(200);
    const position = () => page.evaluate(() => window.__racing.car3.g.position.toArray());
    const start = await position();
    assert.equal(await page.evaluate(() => window.__racing.G.mode), 'replay');
    assert.ok(await page.evaluate(() => window.__racing.car3.dash.speed > 0));
    await page.clock.runFor(500);
    assert.notDeepEqual(await position(), start);
    await key('p');
    const pose = () => page.evaluate(() => {
      const { G, car3 } = window.__racing;
      return { t: G.t, position: car3.g.position.toArray(), spin: car3.wheels.map(w => w.spin.rotation.z) };
    });
    await page.clock.runFor(64);
    const stopped = await pose();
    await page.clock.runFor(160);
    assert.deepEqual(await pose(), stopped);
    await key('ArrowRight');
    await page.clock.runFor(64);
    const corner = await pose();
    assert.equal(corner.t, stopped.t + 5);
    assert.notDeepEqual(corner.spin, stopped.spin);
    await key('ArrowRight');
    await page.clock.runFor(64);
    await key('ArrowLeft');
    await page.clock.runFor(64);
    const returned = await pose();
    returned.spin.forEach((angle, i) => assert.ok(Math.abs(angle - corner.spin[i]) < 1e-8));
    await page.locator('#replayRate').click();
    await page.locator('#playReplay').click();
    await page.clock.runFor(500);
    assert.ok(Math.abs((await pose()).t - returned.t - .25) < .01);
    await page.locator('#exitReplay').click();
    assert.equal(await page.evaluate(() => window.__racing.G.mode), 'title');
    assert.equal(await page.evaluate(() => window.__racing.renderer.domElement.width), 1);
    assert.deepEqual(await state(), before);
  });

  await t.test('The saved ghost moves after a reload and responds to its shortcut', async () => {
    await page.reload();
    await page.evaluate(() => { window.__racing.renderer.render = () => {}; });
    await key('Enter');
    await page.keyboard.down('ArrowUp');
    await page.clock.runFor(10_500);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.down('ArrowDown');
    await page.clock.runFor(1_500);
    await page.keyboard.up('ArrowDown');
    const ghost = () => page.evaluate(() => {
      const { G, ghost3 } = window.__racing;
      return { visible: ghost3.g.visible, position: ghost3.g.position.toArray(), sim: G.refIsSim };
    });
    const before = await ghost();
    assert.ok(before.visible && !before.sim);
    const separateSurfaces = await page.evaluate(() => {
      const { ghost3 } = window.__racing;
      const parts = [];
      ghost3.g.traverse(mesh => {
        if (mesh.material === ghost3.ghostMaterial) parts.push(mesh);
      });
      return parts.length > 1 && parts.every(mesh => mesh.children.some(mask =>
        mask.geometry === mesh.geometry && mask.instanceMatrix === mesh.instanceMatrix &&
        mask.renderOrder < mesh.renderOrder && mask.material.depthWrite && !mask.material.colorWrite));
    });
    assert.ok(separateSurfaces, 'Each ghost part must share its geometry with the depth pass.');
    await page.clock.runFor(128);
    assert.notDeepEqual((await ghost()).position, before.position);
    await key('g');
    await page.clock.runFor(16);
    assert.equal((await ghost()).visible, false);
  });

  await t.test('Replay cameras and instrument visibility do not change the race view', async () => {
    await key('Escape');
    await key('q');
    const raceView = () => page.evaluate(() => window.__racing.prefs.cam);
    const before = await raceView();
    await page.locator('#watchSim').click();
    await key('h');
    assert.ok(await page.locator('#hud').isHidden());
    assert.ok(await page.locator('#replayBar').isHidden());
    for (const name of ['Trackside', 'Wheel', 'Near', 'Far', 'Onboard', 'Driver', 'Orbit']) {
      await key('c');
      await page.clock.runFor(64);
      const state = await page.evaluate(() => {
        const { camera, car3 } = window.__racing;
        return {
          camera: document.getElementById('touchCam').title.split(' ')[0],
          finite: [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov].every(Number.isFinite),
          helmet: car3.helm.visible,
        };
      });
      assert.deepEqual(state, { camera: name, finite: true, helmet: name !== 'Driver' });
    }
    await key('Escape');
    assert.equal(await raceView(), before);
    await key('Enter');
    await page.clock.runFor(64);
    assert.ok(await page.locator('#hud').isVisible());
  });

  await t.test('An incomplete record retains the best lap without replay', async () => {
    await page.evaluate(() => localStorage.setItem('nl-racing-feb-v2:sn3', JSON.stringify({
      bestLap: 61.123, bestSec: null, tel: {}, ghost: { dt: .05, d: [0, 1, 2, 3, 4, 5, 6] },
    })));
    await key('Escape');
    await key('q');
    await key('1');
    assert.equal(await page.locator('#tBest').textContent(), '1:01.123');
    assert.equal(await page.locator('#watchBest').isEnabled(), false);
    assert.equal(await page.evaluate(() => window.__racing.store.bestLap), 61.123);
  });

  await t.test('The simulated lap runs without a ghost and leaves the record intact', async () => {
    const record = () => page.evaluate(() => localStorage.getItem('nl-racing-feb-v2:sn3'));
    const before = await record();
    const duration = await page.evaluate(() => window.__racing.RL.lap * 1000);
    await page.locator('#watchSim').click();
    await page.clock.runFor(Math.floor(duration) - 100);
    assert.equal(await page.evaluate(() => window.__racing.G.mode), 'replay');
    assert.equal(await page.locator('#lapTxt').textContent(), 'Demo lap');
    await page.clock.runFor(200);
    assert.ok(await page.locator('#title').isVisible());
    assert.equal(await record(), before);
  });

  await t.test('A track change reuses the grass texture', async () => {
    const grass = await page.evaluateHandle(() => {
      const texture = window.__racing.scene.getObjectByName('Terrain').material.map;
      const state = { texture, disposed: false };
      texture.addEventListener('dispose', () => { state.disposed = true; });
      return state;
    });
    await page.locator('[data-track="michigan"]').click();
    await page.locator('#goBtn').click();
    assert.ok(await grass.evaluate(({ disposed, texture }) =>
      !disposed && texture === window.__racing.scene.getObjectByName('Terrain').material.map));
    await grass.dispose();
  });

  await t.test('Michigan uses a wide sky panorama separate from the ground texture', async () => {
    const panorama = await page.evaluateHandle(() => window.__racing.scene.children
      .find(object => object.material?.uniforms?.panorama).material.uniforms.panorama.value);
    await page.waitForFunction(texture => texture.image.width > 1, panorama);
    assert.ok(await panorama.evaluate(({ image }) => image.width > image.height * 2));
    await panorama.dispose();
  });

  await t.test('The padding follows both sharp rail ends at the Michigan slalom', async () => {
    const gaps = await page.evaluate(() => {
      const { scene, T } = window.__racing;
      const { position } = scene.getObjectByName('Impact').geometry.attributes;
      return [[1, 187], [-1, 193]].map(([side, i]) => {
        const width = T.edges.wallAt(i, side) * side;
        const x = T.X[i] + width * T.NX[i], z = -T.Y[i] - width * T.NY[i];
        let gap = Infinity;
        for (let j = 0; j < position.count; j++) {
          gap = Math.min(gap, Math.hypot(position.getX(j) - x, position.getZ(j) - z));
        }
        return gap;
      });
    });
    for (const gap of gaps) assert.ok(gap < .045);
  });

  await t.test('The chase camera rises above the inside rail at the Michigan hairpin', async () => {
    await key('Escape');
    await page.evaluate(() => {
      const { placeCar, T, car, G } = window.__racing;
      // The visible guardrail connects samples 67 and 72 across a fold in the offset curve.
      const i = 67;
      placeCar(i, 0);
      car.x -= (T.WR[i] - 1) * T.NX[i];
      car.y -= (T.WR[i] - 1) * T.NY[i];
      G.camMode = 0;
      G.camInit = false;
      G.dirty = true;
    });
    await page.clock.runFor(32);
    assert.ok(await chaseDistance() < 1);
    assert.ok(await page.evaluate(() => {
      const { camera, T, car } = window.__racing;
      return camera.position.y > T.H[car.idx] + 3;
    }));
  });
  assert.deepEqual(errors, []);
});

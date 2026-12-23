// Use the same Playwright installation as game.test.mjs.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';

let browser;
before(async () => { browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] }); });
after(() => browser?.close());

test('The arcade shows the selected record and awards the orb after a lap', async t => {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  t.after(() => page.close());
  page.setDefaultTimeout(6000);
  await page.route('http://game.test/', route => route.fulfill({ path: 'src/generated/house.html' }));
  await page.route('http://game.test/games/**', route => route.fulfill({ contentType: 'text/html', body: '<main></main>' }));
  await page.goto('http://game.test/');
  await page.evaluate(() => {
    localStorage.setItem('nl-racing-feb-v1:sn3', JSON.stringify({ bestLap: 54.123, laps: 3 }));
    localStorage.setItem('nl-racing-feb-v1:monza:sn5', JSON.stringify({ bestLap: 59.9999, laps: 5 }));
    localStorage.setItem('nl-racing-feb-v2:monza:sn5', JSON.stringify({ bestLap: 58.072, laps: 12 }));
  });
  await page.addScriptTag({ path: 'src/scripts/house.js' });
  assert.equal(await page.locator('#sc-racing').textContent(), '0:54.123');
  await page.locator('#gframe').scrollIntoViewIfNeeded();
  const game = page.frameLocator('#gframe').locator('main');
  await game.evaluate(() => {
    localStorage.setItem('nl-racing-ampere-v1-prefs', JSON.stringify({ track: 'monza', layout: 'legacy', car: 'sn5' }));
  });
  await page.locator('#sc-racing').filter({ hasText: '1:00.000' }).waitFor();
  const reward = page.locator('[data-orb="7"]');
  assert.ok(await reward.evaluate(orb => orb.classList.contains('hide')));
  await game.evaluate(() => {
    localStorage.setItem('nl-racing-ampere-v1-prefs', JSON.stringify({ track: 'monza', layout: 'legacy', car: 'sn5', handling: 'simulation' }));
  });
  await page.locator('#sc-racing').filter({ hasText: '0:58.072' }).waitFor();
  assert.ok(await reward.evaluate(orb => orb.classList.contains('hide')));
  await game.evaluate(() => {
    localStorage.setItem('nl-racing-feb-v2:monza:sn5', JSON.stringify({ bestLap: 58.072, laps: 13 }));
  });
  await page.locator('[data-orb="7"]:not(.hide)').waitFor({ state: 'attached' });
  await game.evaluate(() => {
    localStorage.setItem('nl-racing-feb-v2:damp:monza:sn5', JSON.stringify({ bestLap: 61.202, laps: 5 }));
    localStorage.setItem('nl-racing-ampere-v1-prefs', JSON.stringify({ track: 'monza', layout: 'legacy', car: 'sn5', handling: 'damp' }));
  });
  await page.locator('#sc-racing').filter({ hasText: '1:01.202' }).waitFor();
  await game.evaluate(() => {
    localStorage.setItem('nl-racing-feb-v2:damp:monza-mapped:sn5', JSON.stringify({ bestLap: 62.075, laps: 3 }));
    localStorage.setItem('nl-racing-ampere-v1-prefs', JSON.stringify({ track: 'monza', car: 'sn5', handling: 'damp' }));
  });
  await page.locator('#sc-racing').filter({ hasText: '1:02.075' }).waitFor();
});

test('Selecting the active Time Trial tab keeps the loaded game and its keyboard focus', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('http://game.test/', route => route.fulfill({ path: 'src/generated/house.html' }));
  let loads = 0;
  await page.route('http://game.test/games/**', route => route.fulfill({
    contentType: 'text/html', body: '<main>' + ++loads + '</main>',
  }));
  await page.goto('http://game.test/');
  await page.addScriptTag({ path: 'src/scripts/house.js' });
  const frame = page.locator('#gframe');
  await frame.scrollIntoViewIfNeeded();
  await frame.contentFrame().locator('main').waitFor();
  await page.locator('[data-game=racing]').click();
  assert.equal(await frame.evaluate(el => document.activeElement === el), true);
  await page.locator('[data-game=aim]').click();
  await page.waitForFunction(() => document.getElementById('gframe').contentWindow.location.pathname.includes('/aim/'));
  assert.equal(loads, 2);
  await page.locator('[data-game=racing]').click();
  await frame.contentFrame().getByText('3', { exact: true }).waitFor();
  assert.equal(await frame.contentFrame().locator('main').evaluate(el => el.ownerDocument.hasFocus()), true);
  assert.equal(loads, 3);
});

test('The full-screen race pauses the house and leaves the game clock active', async t => {
  const page = await browser.newPage({ reducedMotion: 'no-preference' });
  t.after(() => page.close());
  page.setDefaultTimeout(6000);
  await page.route('http://game.test/', route => route.fulfill({ path: 'src/generated/house.html' }));
  await page.route('http://game.test/games/**', route => route.fulfill({
    contentType: 'text/html',
    body: '<script>window.framesDrawn = 0; requestAnimationFrame(function draw(){ framesDrawn++; requestAnimationFrame(draw); });</script>',
  }));
  await page.goto('http://game.test/');
  await page.evaluate(() => document.documentElement.classList.add('winter'));
  await page.addStyleTag({ path: 'src/styles/house.css' });
  await page.addScriptTag({ path: 'src/scripts/house.js' });
  const snow = page.locator('.snow i').first();
  const animationState = () => snow.evaluate(el => getComputedStyle(el).animationPlayState);
  assert.equal(await animationState(), 'running');
  for (let cycle = 0; cycle < 2; cycle++) {
    await page.locator('#gfs').click();
    await page.waitForFunction(() => document.fullscreenElement && document.querySelector('#gframe').contentWindow.framesDrawn > 2);
    assert.equal(await animationState(), 'paused');
    const before = await page.evaluate(() => document.fullscreenElement.contentWindow.framesDrawn);
    await page.waitForFunction(n => document.fullscreenElement.contentWindow.framesDrawn > n, before);
    await page.evaluate(() => document.exitFullscreen());
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.snow i')).animationPlayState === 'running');
  }
  await page.locator('[data-game="aim"]').click();
  await page.locator('#gfs').click();
  await page.waitForFunction(() => document.fullscreenElement && document.fullscreenElement.contentWindow.framesDrawn > 2);
  assert.equal(await animationState(), 'running');
});

async function loadGame(t, options = {}) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, ...options });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://game.test') return route.abort();
    return route.fulfill({ path: 'public' + url.pathname });
  });
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto('http://game.test/games/racing/index.html', { timeout: 60_000 });
  return page;
}

async function openGame(t, options) {
  const page = await loadGame(t, options);
  // Three.js renders the environment map during compilation. The controls tests omit both operations.
  await page.evaluate(() => {
    const { renderer } = window.__racing;
    renderer.render = () => {};
    renderer.compile = () => new Set();
  });
  return page;
}

test('Race setup keeps the original ghost and separate lap times after a reload', async t => {
  const page = await openGame(t);
  const original = { bestLap: 52.175, ghost: { dt: .05, d: [0, 0, 0, 1, 0, 0] } };
  await page.evaluate(record => {
    localStorage.setItem('nl-racing-feb-v1:sn3', JSON.stringify(record));
    localStorage.setItem('nl-racing-feb-v2:sn3', JSON.stringify({ bestLap: 51.930 }));
  }, original);
  await page.reload();
  const best = page.locator('#tBest');
  const ghost = page.locator('#watchBest');
  assert.equal(await best.textContent(), '0:52.175');
  assert.ok(await ghost.isEnabled());
  await page.locator('#raceSetupBtn').click();
  await page.locator('[data-handling="simulation"]').click();
  await page.locator('#setupAid').click();
  await page.locator('#setupAssist').click();
  await page.locator('#setupDone').click();
  await page.reload();
  assert.equal(await best.textContent(), '0:51.930');
  assert.ok(await ghost.isDisabled());
  await page.locator('#raceSetupBtn').click();
  assert.equal(await page.locator('#setupAid').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#setupAssist').getAttribute('aria-pressed'), 'false');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.handling), 'simulation');
  await page.locator('[data-handling="original"]').click();
  await page.keyboard.press('Escape');
  assert.equal(await best.textContent(), '0:52.175');
  assert.ok(await ghost.isEnabled());
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('nl-racing-feb-v1:sn3'))), original);
});

test('A mapped circuit keeps its record separate from the previous route and ghost', async t => {
  const page = await openGame(t);
  const old = { bestLap: 97.120, ghost: { dt: .05, d: [0, 0, 0, 1, 0, 0] } };
  await page.evaluate(record => {
    localStorage.setItem('nl-racing-feb-v2:spa:sn3', JSON.stringify(record));
    localStorage.setItem('nl-racing-feb-v2:spa-mapped:sn3', JSON.stringify({ bestLap: 99.372 }));
  }, old);
  await page.locator('[data-track="spa"]').click();
  const best = page.locator('#tBest'), watch = page.locator('#watchBest');
  assert.equal(await best.textContent(), '1:39.372');
  assert.ok(await watch.isDisabled());
  await page.locator('#raceSetupBtn').click();
  await page.locator('[data-layout="legacy"]').click();
  await page.locator('#setupDone').click();
  await page.reload();
  assert.equal(await best.textContent(), '1:37.120');
  assert.ok(await watch.isEnabled());
  await page.locator('#raceSetupBtn').click();
  await page.locator('[data-layout="mapped"]').click();
  await page.locator('#setupDone').click();
  assert.equal(await best.textContent(), '1:39.372');
  assert.ok(await watch.isDisabled());
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('nl-racing-feb-v2:spa:sn3'))), old);
});

test('A lighting change replaces the sky and shadow settings on the same circuit', async t => {
  const page = await openGame(t);
  async function inspect(choice) {
    await page.locator('#raceSetupBtn').click();
    await page.locator(`[data-lighting="${choice}"]`).click();
    await page.locator('#setupDone').click();
    await page.locator('#watchSim').click();
    await page.clock.runFor(80);
    const settings = await page.evaluate(() => {
      const { scene } = window.__racing;
      const light = scene.children.find(obj => obj.isDirectionalLight);
      const sky = scene.children.find(obj => obj.material?.uniforms?.panorama).material.uniforms;
      const lights = scene.children.find(obj => obj.name === 'Floodlights');
      if (lights) return { count: lights.count, sunShadow: light.castShadow, map: sky.panorama.value.name };
      return { map: sky.panorama.value.name, ridge: sky.ridge.value?.name, disk: sky.disk.value, radius: light.shadow.radius };
    });
    await page.locator('#exitReplay').click();
    return settings;
  }
  assert.deepEqual(await inspect('overcast'), { ridge: 'ridgeline', map: 'overcast', disk: 0, radius: 12 });
  assert.deepEqual(await inspect('sunset'), { ridge: 'ridgeline', map: 'amber', disk: 0, radius: 2.4 });
  assert.deepEqual(await inspect('floodlights'), { count: 78, sunShadow: false, map: 'twilight' });
  await page.locator('[data-track="michigan"]').click();
  assert.deepEqual(await inspect('floodlights'), { count: 50, sunShadow: false, map: 'twilight' });
  await page.locator('[data-track="ridge"]').click();
  assert.deepEqual(await inspect('circuit'), { ridge: undefined, map: 'alpine', disk: 1, radius: 1 });
  await page.locator('[data-track="monza"]').click();
  assert.equal((await inspect('sunset')).ridge, undefined);
});

test('A track change can interrupt full-screen preparation before the first car exists', async t => {
  // Three.js renders the reflection map when it compiles the first car.
  const page = await loadGame(t);
  await page.evaluate(async () => {
    const { renderer } = window.__racing;
    const { RepeatWrapping } = await import('three');
    const init = renderer.initTexture;
    window.panoramas = {};
    renderer.initTexture = texture => {
      if (['alpine', 'cascades', 'meadow'].includes(texture.name)) {
        window.panoramas[texture.name] = texture.wrapS === RepeatWrapping;
      }
      init.call(renderer, texture);
    };
    await document.documentElement.requestFullscreen();
  });
  await page.waitForFunction(() => 'alpine' in window.panoramas && 'cascades' in window.panoramas);
  await page.clock.runFor(390);
  const state = () => page.evaluate(() => {
    const { G, TRACK_ID, scene, car3, renderer } = window.__racing;
    return { track: TRACK_ID, mode: G.mode, terrain: !!scene.getObjectByName('Terrain'),
      car: !!car3, width: renderer.domElement.width };
  });
  assert.deepEqual(await state(), { track: 'ridge', mode: 'title', terrain: true, car: false, width: 1 });
  await page.locator('[data-track="michigan"]').click();
  await page.locator('[data-car="sn5"]').click();
  await page.waitForFunction(() => 'meadow' in window.panoramas);
  await page.clock.runFor(650);
  assert.deepEqual(await state(), { track: 'michigan', mode: 'title', terrain: true, car: true, width: 1 });
  assert.deepEqual(await page.evaluate(() => window.panoramas), { alpine: true, cascades: true, meadow: true });
  await page.evaluate(() => { window.__racing.renderer.render = () => {}; });
  await page.locator('#goBtn').click();
  await page.clock.runFor(1500);
  const race = await page.evaluate(() => {
    const { G, VP, renderer, scene } = window.__racing;
    return { car: VP.id, grid: G.cdT > 0, paddock: !!scene.getObjectByName('Michigan paddock'),
      error: renderer.getContext().getError() };
  });
  assert.deepEqual(race, { car: 'sn5', grid: true, paddock: true, error: 0 });
});

test('A cold start yields to the browser and stops if the driver leaves full screen', async t => {
  const page = await loadGame(t);
  await page.evaluate(() => {
    // Three.js needs the reflection pass to compile the car. Skip the race frames.
    const { renderer } = window.__racing;
    const render = renderer.render.bind(renderer);
    renderer.render = (object, camera) => {
      if (!object.isScene) render(object, camera);
    };
  });
  const state = () => page.evaluate(() => {
    const { G, car3, renderer } = window.__racing;
    return { mode: G.mode, car: !!car3, width: renderer.domElement.width,
      busy: document.getElementById('title').hasAttribute('aria-busy') };
  });
  await page.evaluate(() => document.documentElement.requestFullscreen());
  await page.locator('#goBtn').click();
  await page.clock.runFor(40);
  assert.deepEqual(await state(), { mode: 'title', car: false, width: 1, busy: true });
  await page.evaluate(() => document.exitFullscreen());
  await page.clock.runFor(750);
  assert.deepEqual(await state(), { mode: 'title', car: false, width: 1, busy: false });
  await page.evaluate(() => document.documentElement.requestFullscreen());
  await page.locator('#watchSim').click();
  await page.keyboard.press('Enter');
  await page.clock.runFor(1700);
  assert.equal((await state()).mode, 'replay');
  assert.ok(await page.locator('#loadStatus').isHidden());
});

test('The standalone menu prepares the selected circuit after a pause without a display buffer', async t => {
  const page = await loadGame(t);
  await page.evaluate(() => {
    const { renderer } = window.__racing;
    renderer.compile = () => new Set();
    renderer.initTexture = map => map.onUpdate?.(map);
    window.createImageBitmap = async () => ({ close() {} });
  });
  const state = () => page.evaluate(() => {
    const { G, scene, car3, renderer } = window.__racing;
    return [G.mode, !!scene.getObjectByName('Terrain'), !!car3, renderer.domElement.width];
  });
  await page.clock.runFor(700);
  await page.locator('[data-track="michigan"]').click();
  await page.clock.runFor(700);
  assert.deepEqual(await state(), ['title', false, false, 1]);
  await page.clock.runFor(800);
  assert.deepEqual(await state(), ['title', true, true, 1]);
  assert.ok(await page.evaluate(() => !!window.__racing.scene.getObjectByName('Michigan paddock')));
});

test('The embedded arcade prepares the track only after the driver selects the game', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('http://game.test/', route => route.fulfill({
    contentType: 'text/html',
    body: '<button>House</button><iframe width="640" height="360" src="/games/racing/index.html"></iframe>',
  }));
  await page.route('http://game.test/games/**', route => route.fulfill({ path: 'public' + new URL(route.request().url()).pathname }));
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto('http://game.test/', { timeout: 60_000 });
  const frame = page.frames()[1];
  await frame.waitForFunction(() => window.__racing.G.inView);
  await frame.evaluate(() => {
    const { renderer } = window.__racing;
    renderer.render = () => {};
    renderer.compile = () => new Set();
    renderer.initTexture = texture => texture.onUpdate?.(texture);
    window.createImageBitmap = async () => ({ close() {} });
  });
  const status = () => frame.evaluate(() => {
    const { scene, car3, renderer } = window.__racing;
    return [!!scene.getObjectByName('Terrain'), !!car3, renderer.domElement.width];
  });
  await page.clock.runFor(1200);
  assert.deepEqual(await status(), [false, false, 1]);
  await page.locator('iframe').focus();
  await page.clock.runFor(400);
  assert.deepEqual(await status(), [true, false, 1]);
  await page.locator('button').focus();
  await page.clock.runFor(800);
  assert.deepEqual(await status(), [true, false, 1]);
  await frame.locator('#goBtn').click();
  await page.clock.runFor(1600);
  assert.ok(await frame.evaluate(() => window.__racing.G.cdT > 0));
});

test('A color bitmap needs one direct upload and retains its sRGB mip levels', async t => {
  const page = await loadGame(t);
  await page.evaluate(async () => {
    const { Texture, SRGBColorSpace } = await import('three');
    const { textureQueue } = await import('./texture-queue.js');
    const { renderer } = window.__racing;
    const gl = renderer.getContext();
    const source = document.createElement('canvas');
    source.width = source.height = 4;
    const ctx = source.getContext('2d');
    ctx.fillStyle = '#804020';
    ctx.fillRect(0, 0, 4, 4);
    const map = new Texture(source);
    map.colorSpace = SRGBColorSpace;
    map.needsUpdate = true;
    const queue = textureQueue(renderer);
    const check = window.uploadCheck = { map, queue, calls: [], before: renderer.info.memory.textures };
    for (const method of ['texImage2D', 'texSubImage2D']) {
      const upload = gl[method];
      gl[method] = function (...args) {
        if (args.at(-1) instanceof ImageBitmap) check.calls.push(method);
        return upload.apply(this, args);
      };
    }
    queue.queue(map, source);
    queue.setVisible(true);
  });
  await page.waitForFunction(() => !window.uploadCheck.queue.decoding);
  const result = await page.evaluate(() => {
    const { renderer } = window.__racing;
    const { map, calls, before } = window.uploadCheck;
    const gl = renderer.getContext();
    renderer.initTexture(map);
    const handle = renderer.properties.get(map).__webglTexture;
    const target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, handle, 2);
    const space = gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.FRAMEBUFFER_ATTACHMENT_COLOR_ENCODING);
    const pixel = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(target);
    map.dispose();
    return { calls, srgb: space === gl.SRGB, pixel: [...pixel], delta: renderer.info.memory.textures - before, error: gl.getError() };
  });
  assert.deepEqual(result, { calls: ['texImage2D'], srgb: true, pixel: [128, 64, 32, 255], delta: 0, error: 0 });
});

test('The full-screen menu prepares maps for each selected car before the first draw', async t => {
  const page = await loadGame(t);
  await page.evaluate(async () => {
    const { renderer } = window.__racing;
    const init = renderer.initTexture;
    const maps = window.preparedMaps = new Set();
    renderer.initTexture = texture => {
      maps.add(texture);
      init.call(renderer, texture);
    };
    await document.documentElement.requestFullscreen();
  });
  await page.waitForFunction(() => window.__racing.scene && window.__racing.G.inView);
  for (const id of ['sn3', 'sn5']) {
    if (id === 'sn5') {
      // Interrupt the next car after its first set of parts. Keep the previous model intact.
      await page.evaluate(() => { window.lastCar = window.__racing.car3; });
      await page.locator('[data-car="sn4"]').click();
      await page.clock.runFor(372);
      assert.ok(await page.evaluate(() => window.lastCar === window.__racing.car3));
    }
    await page.locator('[data-car="' + id + '"]').click();
    await page.clock.runFor(1600);
    const state = await page.evaluate(() => {
      const { G, VP, renderer, car3, scene } = window.__racing;
      const maps = [];
      car3.g.traverse(({ material }) => {
        if (material?.map?.isCanvasTexture) maps.push(material.map);
      });
      const effects = new Set();
      scene.traverse(({ material }) => {
        const uniforms = material?.uniforms;
        if (uniforms?.rubber) effects.add(uniforms.rubber.value);
        if (uniforms?.turbulence) effects.add(uniforms.turbulence.value);
      });
      return { id: VP.id, menu: G.mode, width: renderer.domElement.width, axle: car3.wheels[0].steer.position.x === VP.a,
        ready: maps.length > 0 && maps.every(map => window.preparedMaps.has(map)),
        effects: [...effects].filter(map => window.preparedMaps.has(map)).length,
        error: renderer.getContext().getError() };
    });
    assert.deepEqual(state, { id, menu: 'title', width: 1, axle: true, ready: true, effects: 2, error: 0 });
  }
});

test('A prepared full-screen race uses the first available display frame', async t => {
  const page = await loadGame(t);
  await page.evaluate(async () => {
    const game = window.__racing;
    const { renderer } = game;
    window.createImageBitmap = async () => ({ close() {} });
    renderer.initTexture = texture => texture.onUpdate?.(texture);
    renderer.compile = () => new Set();
    window.displays = [];
    window.menuTargets = [];
    renderer.render = object => {
      const target = renderer.getRenderTarget();
      if (object === game.scene && !target) window.displays.push(game.G.mode);
      if (game.G.mode === 'title' && target) {
        window.menuTargets.push([object === game.car3.g ? 'car' : 'scene', target.width, performance.now()]);
      }
    };
    await document.documentElement.requestFullscreen();
  });
  await page.clock.runFor(2100);
  assert.deepEqual(await page.evaluate(() => window.displays), []);
  const state = await page.evaluate(() => {
    const { renderer } = window.__racing;
    return { targets: window.menuTargets, width: renderer.domElement.width, restored: !renderer.getRenderTarget() };
  });
  assert.equal(state.width, 1);
  assert.ok(state.restored);
  assert.deepEqual(state.targets.map(([name]) => name), ['car', 'scene']);
  assert.ok(state.targets.every(([, width]) => width <= 32));
  assert.ok(state.targets[0][2] < state.targets[1][2]);
  await page.locator('#goBtn').click();
  await page.clock.runFor(16);
  assert.deepEqual(await page.evaluate(() => window.displays), ['countdown']);
  assert.ok(await page.locator('#loadStatus').isHidden());
});

test('The grid waits for a pending shader without a synchronous draw', async t => {
  const page = await openGame(t);
  await page.evaluate(async () => {
    const { renderer } = window.__racing;
    // Complete each texture upload immediately. Only the shader can delay the first frame.
    window.createImageBitmap = async () => ({ close() {} });
    renderer.initTexture = texture => texture.onUpdate?.(texture);
    const has = renderer.extensions.has;
    renderer.extensions.has = name => name === 'KHR_parallel_shader_compile' || has(name);
    const shader = window.shader = { ready: false, polls: 0, reads: 0 };
    renderer.info.programs.push({
      program: {},
      isReady() { shader.polls++; return shader.ready; },
      getUniforms() { shader.reads++; },
    });
    await document.documentElement.requestFullscreen();
  });
  await page.clock.runFor(1800);
  await page.locator('#goBtn').click();
  await page.clock.runFor(160);
  assert.ok(await page.evaluate(() => window.shader.polls > 0));
  assert.equal(await page.evaluate(() => window.__racing.G.cdT), 0);
  assert.equal(await page.evaluate(() => window.shader.reads), 0);
  await page.evaluate(() => { window.shader.ready = true; });
  await page.clock.runFor(160);
  assert.equal(await page.evaluate(() => window.shader.reads), 1);
  assert.ok(await page.evaluate(() => window.__racing.G.cdT > 0));
});

test('The full sky replaces a placeholder after the first GPU upload', async t => {
  const page = await openGame(t);
  const response = Promise.withResolvers();
  await page.route('**/assets/amber.webp', async route => {
    await response.promise;
    await route.fallback();
  });
  await page.locator('#raceSetupBtn').click();
  await page.locator('[data-lighting="sunset"]').click();
  await page.locator('#setupDone').click();
  await page.locator('#watchSim').click();
  const sky = await page.evaluateHandle(() => window.__racing.scene.children
    .find(object => object.material?.uniforms?.panorama).material.uniforms.panorama.value);
  const upload = () => sky.evaluate(texture => {
    const { renderer } = window.__racing;
    renderer.initTexture(texture);
    return { width: texture.image.width, error: renderer.getContext().getError() };
  });
  try {
    assert.deepEqual(await upload(), { width: 1, error: 0 });
  } finally {
    response.resolve();
  }
  await page.waitForFunction(texture => texture.image.width > 1, sky);
  assert.equal((await upload()).error, 0);
  await sky.dispose();
});

test('A Michigan cone falls after contact and returns on restart', async t => {
  const page = await openGame(t);
  await page.locator('[data-track="michigan"]').click();
  await page.locator('#goBtn').click();
  await page.clock.runFor(96);
  const pose = () => page.evaluate(() => {
    const cones = window.__racing.scene.getObjectByName('Course cones');
    return Array.from(cones.instanceMatrix.array.subarray(0, 16));
  });
  const initial = await pose();
  const practice = () => page.evaluate(() => {
    const { scene } = window.__racing;
    const cones = scene.getObjectByName('Practice cones');
    return { count: cones.count, first: Array.from(cones.instanceMatrix.array.subarray(0, 16)) };
  });
  const pad = await practice();
  assert.equal(pad.count, 66);
  await page.evaluate(([x, , z]) => {
    const { car, G, T, placeCar, syncWheels } = window.__racing;
    placeCar(0, 5);
    G.mode = 'racing';
    car.psi = Math.atan2(T.TY[0], T.TX[0]);
    car.x = x - 5 * T.TX[0] + .4 * T.NX[0];
    car.y = -z - 5 * T.TY[0] + .4 * T.NY[0];
    car.vx = 21;
    syncWheels();
  }, initial.slice(12));
  await page.clock.runFor(80);
  assert.deepEqual(await pose(), initial);
  await page.clock.runFor(1400);
  const fallen = await pose();
  assert.ok(fallen[5] < .1);
  assert.deepEqual(await practice(), pad);
  assert.ok(Math.hypot(fallen[12] - initial[12], fallen[14] - initial[14]) > .4);
  await page.clock.runFor(160);
  assert.deepEqual(await pose(), fallen);
  await page.keyboard.press('r');
  await page.clock.runFor(80);
  assert.deepEqual(await pose(), initial);
});

test('Light rain uses the damp records and releases the drops on exit', async t => {
  const page = await openGame(t);
  const rain = page.locator('#setupRain');
  await page.locator('#raceSetupBtn').click();
  assert.ok(await rain.isHidden());
  await page.locator('[data-handling="damp"]').click();
  assert.equal(await rain.getAttribute('aria-pressed'), 'false');
  const lap = await page.evaluate(() => window.__racing.RL.lap);
  await rain.click();
  assert.equal(await rain.getAttribute('aria-pressed'), 'true');
  await page.locator('#setupDone').click();
  await page.locator('#watchSim').click();
  await page.clock.runFor(64);
  const setup = await page.evaluate(async () => {
    const r = window.__racing;
    document.getElementById('bMute').click();
    const audio = await r.audioReady;
    return { audio, lap: r.RL.lap, mode: r.prefs.handling, rain: r.scene.getObjectByName('Light rain')?.visible };
  });
  assert.deepEqual(setup, { audio: true, lap, mode: 'damp', rain: true });
  await page.locator('#exitReplay').click();
  assert.ok(await page.evaluate(() => !window.__racing.scene.getObjectByName('Light rain')));
  await page.locator('#raceSetupBtn').click();
  await page.locator('[data-handling="simulation"]').click();
  assert.ok(await rain.isHidden());
  await page.locator('#setupDone').click();
  await page.locator('#watchSim').click();
  await page.clock.runFor(64);
  assert.ok(await page.evaluate(() => !window.__racing.scene.getObjectByName('Light rain')));
});

test('The car holds on the Spa grid until the lights go out within a frame', async t => {
  const page = await openGame(t);
  await page.locator('[data-track="spa"]').click();
  await page.locator('[data-car="sn5"]').click();
  for (const handling of ['simulation', 'damp']) {
    await page.locator('#raceSetupBtn').click();
    await page.locator(`[data-handling="${handling}"]`).click();
    await page.locator('#setupDone').click();
    await page.locator('#goBtn').click();
    const position = () => page.evaluate(() => {
      const { car, G } = window.__racing;
      return [car.x, car.y, car.vx, car.thr, G.mode];
    });
    const grid = await position();
    await page.keyboard.down('ArrowUp');
    await page.clock.runFor(4000);
    assert.equal(grid[4], 'countdown');
    assert.deepEqual(await position(), grid);
    // Test a complete step at the frame boundary and a step with time left over.
    await page.evaluate(handling => {
      const { G } = window.__racing;
      const driveTime = handling === 'simulation' ? 1 / 240 : .006;
      G.cdOut = .25;
      G.cdT = 4 - .016 + driveTime;
    }, handling);
    await page.clock.runFor(16);
    const [mode, elapsed, throttle] = await page.evaluate(() => {
      const { car, G } = window.__racing;
      return [G.mode, G.t - (3.75 + G.cdOut), car.thr];
    });
    assert.equal(mode, 'racing');
    assert.ok(Math.abs(elapsed - 1 / 240) < 1e-8);
    assert.ok(Math.abs(throttle - 1 / (240 * .08)) < 1e-8);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.press('Escape');
    await page.locator('#pQuit').click();
  }
});

test('The Spa pit lane invalidates both laps at the timing line and hides the guide', async t => {
  const page = await openGame(t);
  await page.locator('[data-track="spa"]').click();
  await page.locator('[data-car="sn5"]').click();
  await page.locator('#goBtn').click();
  await page.clock.runFor(80);
  await page.evaluate(() => {
    const { G, car, placeCar, syncWheels, prefs } = window.__racing;
    G.mode = 'racing';
    prefs.line = true;
    placeCar(0, .15);
    car.vx = 10;
    syncWheels();
  });
  await page.clock.runFor(48);
  const status = () => page.evaluate(() => {
    const { G, scene } = window.__racing;
    return [G.lap, G.valid, scene.getObjectByName('Racing line').visible];
  });
  assert.deepEqual(await status(), [1, true, true]);
  await page.evaluate(() => {
    const { T, G, car, placeCar, syncWheels } = window.__racing;
    const row = T.pit.rows.findLast(q => q.s < T.pit.finish - 1);
    G.s1 = G.s2 = true;
    placeCar(-1);
    Object.assign(car, { x: row.x, y: row.y, psi: Math.atan2(-row.nx, row.ny), vx: 10 });
    syncWheels();
  });
  await page.clock.runFor(48);
  assert.deepEqual(await status(), [1, false, false]);
  await page.clock.runFor(224);
  assert.deepEqual(await status(), [2, false, false]);
  assert.match(await page.locator('#warn').textContent(), /Pit lane/);
  await page.evaluate(() => window.__racing.placeCar(110));
  await page.clock.runFor(32);
  assert.deepEqual(await status(), [2, false, true]);
});

test('The pit lanes have continuous pavement and grass along the merge', async t => {
  const page = await openGame(t);
  for (const track of ['spa', 'monza', 'donington']) {
    await page.locator(`[data-track="${track}"]`).click();
    await page.locator('#watchSim').click();
    await page.clock.runFor(80);
    const result = await page.evaluate(() => {
      const { T, scene } = window.__racing;
      const { end, side, rows } = T.pit;
      for (const row of rows) {
        for (const offset of [-1.8, 0, 1.8]) {
          const surface = T.surfaceAt(row.x + row.nx * offset, row.y + row.ny * offset);
          if (surface !== 'road') return { s: row.s, offset, surface };
        }
      }
      // The wall moves away from the lane before the exit line ends.
      const k = end - 1, d = side * (T.edges.wallAt(k, side) - .6);
      const shoulder = T.surfaceAt(T.X[k] + d * T.NX[k], T.Y[k] + d * T.NY[k]);
      return { shoulder, signal: !!scene.getObjectByName('Pit exit signal') };
    });
    assert.deepEqual(result, { shoulder: 'grass', signal: true }, track);
    await page.locator('#exitReplay').click();
  }
});

test('The verge at the Spa hairpin meets the rail below the upper bank', async t => {
  const page = await openGame(t);
  await page.locator('#raceSetupBtn').click();
  await page.locator('[data-layout="legacy"]').click();
  await page.locator('#setupDone').click();
  await page.locator('[data-track="spa"]').click();
  await page.locator('#watchSim').click();
  await page.clock.runFor(80);
  const result = await page.evaluate(async () => {
    const THREE = await import('three');
    const { pavedHeight, grassHeight } = await import('./road.js');
    const { scene, T } = window.__racing;
    const wall = scene.getObjectByName('Retaining wall');
    wall.material.side = THREE.DoubleSide;
    // At section 757 the SN3 front wing crossed a fold in the upper road's retaining wall.
    const center = new THREE.Vector3(-299.3965, 13.2069, -39.6494);
    const ray = new THREE.Raycaster(center, new THREE.Vector3(.981, 0, -.195).normalize(), 0, 1.7);
    return {
      ground: T.surfaceAt(-297.55, 40.225),
      obstruction: ray.intersectObject(wall).length > 0,
      apron: pavedHeight(scene, -298.4, 39.55),
      verge: grassHeight(scene, -298.4, 39.575),
    };
  });
  assert.equal(result.ground, 'grass');
  assert.equal(result.obstruction, false);
  assert.ok(Number.isFinite(result.apron) && Number.isFinite(result.verge));
  assert.ok(Math.abs(result.apron - result.verge) < .015);
});

test('The verge follows the rail through tight turns on level ground', async t => {
  const page = await openGame(t);
  await page.locator('#raceSetupBtn').click();
  await page.locator('[data-layout="legacy"]').click();
  await page.locator('#setupDone').click();
  const contacts = [];
  // The right front tire of the SN4 lost contact here between two rail supports.
  for (const [track, x, y] of [['monza', 76.33, 163.78], ['michigan', -206.51, 26.42]]) {
    await page.locator(`[data-track="${track}"]`).click();
    await page.locator('#watchSim').click();
    await page.clock.runFor(80);
    contacts.push(await page.evaluate(([x, y]) => window.__racing.T.surfaceAt(x, y), [x, y]));
    await page.locator('#exitReplay').click();
  }
  assert.deepEqual(contacts, ['grass', 'grass']);
});

test('The drains sit above the concrete shoulder without a change to tire contact', async t => {
  const page = await openGame(t);
  for (const track of ['spa', 'ridge']) {
    await page.locator(`[data-track="${track}"]`).click();
    await page.locator('#watchSim').click();
    await page.clock.runFor(80);
    const result = await page.evaluate(async () => {
      const { pavedHeight } = await import('./road.js');
      const { scene, T } = window.__racing;
      const { position, normal } = scene.getObjectByName('Drain grates').geometry.attributes;
      const materials = new Set();
      let min = Infinity, max = -Infinity;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), y = -position.getZ(i);
        const height = position.getY(i) - pavedHeight(scene, x, y);
        materials.add(T.surfaceAt(x, y));
        min = Math.min(min, height);
        max = Math.max(max, height);
      }
      return { materials: [...materials], min, max, normals: normal.array.every(Number.isFinite) };
    });
    assert.deepEqual(result.materials, ['road']);
    assert.ok(result.normals && result.min > 0 && result.max < .005);
    await page.locator('#exitReplay').click();
  }
});

test('The brake holds the car on a hill and the car rolls freely in either gear', async t => {
  const page = await openGame(t);
  await page.locator('[data-track="spa"]').click();
  const samples = await page.evaluate(() => {
    const { car, prefs, T, applyCar, placeCar, physStep } = window.__racing;
    const hill = T.HD.indexOf(Math.max(...T.HD));
    function drive(brake) {
      const input = { thr: 0, brake, brakeOnly: brake > 0, delta: 0 };
      for (let i = 0; i < 120; i++) physStep(1 / 240, input, false);
      return car.vx;
    }
    return ['simulation', 'damp'].map(handling => {
      prefs.handling = handling;
      applyCar('sn5');
      placeCar(hill);
      const forward = drive(0);
      placeCar(hill);
      car.rev = true;
      const reverse = drive(0);
      placeCar(hill);
      const { x, y } = car;
      drive(.35);
      const creep = Math.hypot(car.x - x, car.y - y);
      const released = drive(0);
      return { forward, reverse, creep, released };
    });
  });
  for (const { forward, reverse, creep, released } of samples) {
    assert.ok(Math.abs(forward - reverse) < 1e-9);
    assert.ok(forward < -.4 && released < -.4);
    assert.ok(creep < 1e-9);
  }
});

test('The 75 m time on the car card starts from rest', async t => {
  const page = await openGame(t);
  await page.locator('[data-car="sn5"]').click();
  await page.locator('#raceSetupBtn').click();
  await page.locator('[data-handling="simulation"]').click();
  await page.locator('#setupDone').click();
  const time = await page.evaluate(() => {
    const { car, placeCar, physStep, STATS } = window.__racing;
    placeCar(0);
    car.x = car.y = car.psi = 0;
    const dt = 1 / 240;
    for (let steps = 1; steps <= 2400; steps++) {
      const previous = car.x;
      physStep(dt, { thr: 1, brake: 0, delta: 0 }, true);
      if (car.x >= 75) {
        const excess = (car.x - 75) / (car.x - previous);
        return { launch: (steps - excess) * dt, estimate: STATS.sn5.acc };
      }
    }
    throw Error('The car did not reach 75 m.');
  });
  assert.ok(Math.abs(time.launch - time.estimate) < 1e-7);
  assert.equal(await page.locator('#sprint').textContent(), time.launch.toFixed(2));
});

test('The first motor impulse from rest uses battery energy', async t => {
  const page = await openGame(t);
  const work = await page.evaluate(() => {
    const { car, physStep, prefs, VP } = window.__racing;
    prefs.handling = 'simulation';
    prefs.assist = false;
    // Isolate the drive from the road. The motor torque is constant for this step.
    VP.g = 0;
    car.thr = 1;
    const dt = 1 / 240;
    physStep(dt, { thr: 1, brake: 0, delta: 0 }, true);
    const shaftSpeed = (car.w[2] + car.w[3]) * VP.G / 2;
    return { measured: car.energy * .92, expected: VP.Tmax * shaftSpeed * dt / 2 };
  });
  assert.ok(work.expected > 0);
  assert.ok(Math.abs(work.expected - work.measured) < 1e-8);
});

test('Reverse reports motor speed and energy use', async t => {
  const page = await openGame(t);
  const sample = await page.evaluate(() => {
    const { car, physStep, VP } = window.__racing;
    const reverse = { thr: 0, brake: 1, delta: 0 };
    for (let i = 0; i < 180; i++) physStep(1 / 240, reverse, true);
    const rpm = Math.abs(car.w[2] + car.w[3]) * VP.G * 15 / Math.PI;
    physStep(1 / 240, reverse, true);
    return { speed: car.vx, energy: car.energy, rpm: car.rpm, expected: rpm };
  });
  assert.ok(sample.speed < -1 && sample.energy > 0);
  assert.ok(sample.rpm > 0 && Math.abs(sample.rpm - sample.expected) < 1e-6);
});

test('The simulation releases the brakes on grass and limits motor speed in reverse', async t => {
  const page = await openGame(t);
  const result = await page.evaluate(() => {
    const { prefs, car, physStep, syncWheels, VP } = window.__racing;
    prefs.handling = 'simulation';
    const stop = { thr: 0, brake: 1, delta: 0 };
    car.off.fill(1);
    car.vx = 20;
    syncWheels();
    let locked = 0, peakReverse = 0;
    for (let i = 0; i < 240 * 9; i++) {
      physStep(1 / 240, stop, true);
      if (car.vx > 5 && Math.min(car.w[0], car.w[1]) * VP.rw < .1 * car.vx) locked++;
      if (car.rev) peakReverse = Math.max(peakReverse, car.rpm);
    }
    return { speed: car.vx, locked: locked / 240, peakReverse, limit: VP.rpmMax };
  });
  assert.ok(result.locked < .3);
  assert.ok(result.speed < -3.8 && result.speed > -4.1);
  assert.ok(result.peakReverse > 0 && result.peakReverse < result.limit);
});

test('The driver aid uses the load and surface of each rear tire', async t => {
  const page = await openGame(t);
  await page.locator('[data-car="sn5"]').click();
  const [original, dry, damp] = await page.evaluate(() => {
    const { prefs, car, virtualDriver, vdReset } = window.__racing;
    prefs.assist = false;
    car.vx = 14;
    car.Fz = [850, 850, 420, 770];
    const pedal = { digital: false, steer: 0, thr: 1, brake: 0 };
    const limits = { lat: new Float64Array(24).fill(14) };
    return ['original', 'simulation', 'damp'].map(mode => {
      prefs.handling = mode;
      return [[0, 0], [1, 0], [0, 1], [1, 1]].map(([left, right]) => {
        vdReset();
        car.off[2] = left;
        car.off[3] = right;
        return virtualDriver(1 / 240, pedal, limits).thr;
      });
    });
  });
  assert.equal(new Set(original).size, 1);
  for (const [road, light, heavy, grass] of [dry, damp]) {
    assert.ok(road > light && light > heavy && heavy > grass);
  }
  assert.ok(damp[1] < dry[1]);
});

test('Steering cannot turn the car while both front tires slide under full brake lock', async t => {
  const page = await openGame(t);
  await page.locator('[data-car="sn5"]').click();
  const runs = await page.evaluate(() => {
    const { car, prefs, placeCar, physStep, syncWheels } = window.__racing;
    prefs.assist = false;
    prefs.aid = false;
    return ['simulation', 'damp'].map(mode => {
      prefs.handling = mode;
      placeCar(0);
      car.vx = 30;
      syncWheels();
      const start = car.psi;
      const step = (brake, delta) => physStep(1 / 240, { thr: 0, brake, delta }, true);
      for (let i = 0; i < 72; i++) step(1, 0);
      let locked = 0, turn = 0;
      for (let i = 0; i < 108; i++) {
        step(1, Math.PI / 30);
        if (car.w[0] === 0 && car.w[1] === 0) locked++;
        turn = Math.max(turn, Math.abs(car.psi - start));
      }
      for (let i = 0; i < 60; i++) step(0, Math.PI / 30);
      return { locked, turn, afterRelease: Math.abs(car.psi - start) };
    });
  });
  for (const run of runs) {
    assert.equal(run.locked, 108);
    assert.ok(run.turn < 1e-6);
    assert.ok(run.afterRelease > .02);
  }
});

test('A change in heading adds no kinetic energy to either simulation mode', async t => {
  const page = await openGame(t);
  const errors = await page.evaluate(() => {
    const { car, prefs, placeCar, physStep, syncWheels, VP } = window.__racing;
    const dt = 1 / 240;
    return ['simulation', 'damp'].map(mode => {
      prefs.handling = mode;
      placeCar(0);
      Object.assign(car, { vx: 26, vy: 1.9, r: .73, delta: .1, ax: 0, ay: 0 });
      syncWheels();
      const { vx, vy, r, psi, x, y } = car;
      physStep(dt, { thr: 0, brake: .6, delta: .135 }, true);
      // Undo the 60 ms load transfer filter to recover the impulse on a flat surface.
      const work = .5 * VP.m * .06 * (car.ax * (vx + car.vx) + car.ay * (vy + car.vy));
      const energy = .5 * VP.m * (car.vx ** 2 + car.vy ** 2 - vx ** 2 - vy ** 2);
      const speedX = (u, v, angle) => u * Math.cos(angle) - v * Math.sin(angle);
      const speedY = (u, v, angle) => u * Math.sin(angle) + v * Math.cos(angle);
      return {
        energy: Math.abs(energy - work),
        angle: Math.abs(car.psi - psi - .5 * dt * (r + car.r)),
        x: Math.abs(car.x - x - .5 * dt * (speedX(vx, vy, psi) + speedX(car.vx, car.vy, car.psi))),
        y: Math.abs(car.y - y - .5 * dt * (speedY(vx, vy, psi) + speedY(car.vx, car.vy, car.psi))),
      };
    });
  });
  for (const error of errors) {
    assert.ok(error.energy < 1e-8);
    assert.ok(error.angle < 1e-10 && error.x < 1e-10 && error.y < 1e-10);
  }
});

test('A sideways slide settles before reverse engages', async t => {
  const page = await openGame(t);
  const runs = await page.evaluate(() => {
    const { car, prefs, placeCar, physStep, syncWheels } = window.__racing;
    return ['simulation', 'damp'].map(mode => {
      prefs.handling = mode;
      placeCar(0);
      car.psi = car.y = 0;
      car.vy = 12;
      syncWheels();
      let farthest = 0, rebound = 0, reverseSpeed = null;
      const command = { thr: 0, brake: 1, delta: 0 };
      for (let i = 0; i < 4 * 240; i++) {
        physStep(1 / 240, command, true);
        farthest = Math.max(farthest, car.y);
        rebound = Math.max(rebound, farthest - car.y);
        if (car.rev) {
          reverseSpeed = Math.hypot(car.vx, car.vy);
          break;
        }
      }
      return { rebound, reverseSpeed };
    });
  });
  for (const run of runs) {
    // The tires can release stored energy over a few centimeters as the car stops.
    assert.ok(run.rebound < .025);
    assert.ok(run.reverseSpeed !== null && run.reverseSpeed < .6);
  }
});

test('Reverse follows the actual brake pedal and ignores automatic braking', async t => {
  const page = await openGame(t);
  const samples = await page.evaluate(() => {
    const { car, prefs, G, placeCar, physStep, syncWheels, inputs, vdReset } = window.__racing;
    prefs.handling = 'simulation';
    prefs.aid = true;
    function drive(mode, pedal, steps) {
      G.mode = mode;
      placeCar(0);
      syncWheels();
      vdReset();
      if (mode === 'racing') window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowDown' }));
      for (let i = 0; i < 240; i++) {
        if (i === steps) window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowDown' }));
        const input = pedal ? { thr: 0, brake: pedal, delta: 0 } : inputs(1 / 240);
        physStep(1 / 240, input, true);
      }
      return { reverse: car.rev, speed: car.vx };
    }
    return [drive('racing', 0, 71), drive('done', 0, 0), drive('racing', .02, 0), drive('racing', 1, 0)];
  });
  const [tap, finish, light, full] = samples;
  assert.equal(tap.reverse, false);
  assert.equal(finish.reverse, false);
  assert.ok(light.reverse && full.reverse && light.speed > full.speed + 1);
});

test('Damp asphalt changes grip, lap estimates, and spray without replacing the dry record', async t => {
  const page = await openGame(t);
  await page.evaluate(() => {
    localStorage.setItem('nl-racing-feb-v2:sn3', JSON.stringify({ bestLap: 55.3 }));
    localStorage.setItem('nl-racing-feb-v2:damp:sn3', JSON.stringify({ bestLap: 60.9 }));
  });
  await page.reload();
  await page.evaluate(() => {
    const { renderer } = window.__racing;
    renderer.render = () => {};
    renderer.compile = () => new Set();
  });
  async function inspect(mode) {
    await page.locator('#raceSetupBtn').click();
    await page.locator(`[data-handling="${mode}"]`).click();
    await page.locator('#setupDone').click();
    await page.locator('#watchSim').click();
    await page.clock.runFor(240);
    const state = await page.evaluate(() => {
      const { store, VP, RL, scene } = window.__racing;
      const asphalt = scene.getObjectByName('Asphalt');
      const spray = scene.getObjectByName('Tire spray');
      return {
        best: store.bestLap, grip: VP.mu, time: RL.lap, torque: VP.Tbw,
        damp: asphalt.material.customProgramCacheKey().includes(':damp'), spray: !!spray?.visible,
      };
    });
    await page.locator('#exitReplay').click();
    return state;
  }
  const dry = await inspect('simulation');
  const damp = await inspect('damp');
  assert.equal(damp.best, 60.9);
  assert.equal(dry.best, 55.3);
  assert.equal(damp.grip, .78 * dry.grip);
  assert.equal(damp.torque, dry.torque);
  assert.ok(damp.time > dry.time);
  assert.ok(damp.damp && damp.spray && !dry.damp && !dry.spray);
  assert.deepEqual(await inspect('simulation'), dry);
});

test('A throttle tap between frames lasts for the measured number of physics steps', async t => {
  const page = await openGame(t);
  const samples = await page.evaluate(() => {
    const { G, inputs } = window.__racing;
    G.mode = 'racing';
    function send(type, time) {
      const event = new KeyboardEvent(type, { code: 'KeyW' });
      Object.defineProperty(event, 'timeStamp', { value: time });
      dispatchEvent(event);
    }
    send('keydown', 5);
    send('keyup', 17);
    return Array.from({ length: 5 }, () => inputs(1 / 240).thr);
  });
  assert.deepEqual(samples, [1, 1, 1, 0, 0]);
});

async function openSpaSN5(t) {
  const page = await openGame(t);
  await page.locator('[data-track="spa"]').click();
  await page.locator('[data-car="sn5"]').click();
  await page.locator('#raceSetupBtn').click();
  await page.locator('[data-handling="simulation"]').click();
  await page.locator('#setupAssist').click();
  await page.locator('#setupDone').click();
  await page.locator('#goBtn').click();
  await page.clock.runFor(160);
  return page;
}

test('The unassisted SN5 can follow the keyboard cues through La Source', async t => {
  const page = await openSpaSN5(t);
  const result = await page.evaluate(async () => {
    const { readGuidance } = await import('./guidance.js');
    const { G, prefs, car, RL, VP, placeCar, syncWheels, inputs, physStep } = window.__racing;
    G.mode = 'racing';
    placeCar(0);
    Object.assign(car, {
      x: RL.X[0], y: RL.Y[0], d: RL.n[0], vx: 32,
      psi: Math.atan2(RL.Y[1] - RL.Y.at(-1), RL.X[1] - RL.X.at(-1)),
    });
    syncWheels();

    // Aim along the racing line. A driver can change keys every 50 ms.
    function steer({ position, speed }) {
      const { arc } = RL.guide;
      const target = (position + Math.max(5, .45 * speed)) % arc.at(-1);
      const j = arc.findIndex(distance => distance > target), i = j - 1;
      const t = (target - arc[i]) / RL.len[i];
      const dx = RL.X[i] + t * (RL.X[j] - RL.X[i]) - car.x;
      const dy = RL.Y[i] + t * (RL.Y[j] - RL.Y[i]) - car.y;
      const bend = 2 * (dy * Math.cos(car.psi) - dx * Math.sin(car.psi)) / (dx * dx + dy * dy);
      const angle = Math.atan(VP.L * bend) + .0016 * bend * speed * speed;
      if (angle * car.delta >= 0 && Math.abs(car.delta) > Math.abs(angle)) return '';
      return angle > .004 ? 'A' : angle < -.004 ? 'D' : '';
    }
    // Delay the pedal response to the cue by 200 ms.
    const queue = ['W', 'W', 'W', 'W'];
    let cue, held = '', sideslip = 0, grass = 0, slowest = Infinity;
    for (let n = 0; n < 300 && car.s < 175; n++) {
      cue = readGuidance(RL, car, n * .05, cue);
      queue.push(cue.action === 'power' ? 'W' : cue.action === 'brake' ? 'S' : '');
      const keys = steer(cue) + queue.shift();
      for (const key of 'WASD') {
        if (keys.includes(key) === held.includes(key)) continue;
        dispatchEvent(new KeyboardEvent(keys.includes(key) ? 'keydown' : 'keyup', { code: 'Key' + key }));
      }
      held = keys;
      for (let step = 0; step < 12; step++) {
        physStep(1 / 240, inputs(1 / 240));
        sideslip = Math.max(sideslip, Math.abs(Math.atan2(car.vy, car.vx)));
        grass = Math.max(grass, ...car.off);
        slowest = Math.min(slowest, car.vx * 3.6);
      }
    }
    return { assist: prefs.assist, aid: prefs.aid, distance: car.s, exit: car.vx * 3.6,
      sideslip, grass, slowest, impact: car.impact };
  });
  assert.equal(result.assist, false);
  assert.equal(result.aid, false);
  assert.ok(result.distance >= 175 && result.distance < 178, JSON.stringify(result));
  assert.ok(result.exit > 70 && result.slowest > 15 && result.slowest < 40, JSON.stringify(result));
  assert.ok(result.sideslip < 10 * Math.PI / 180, JSON.stringify(result));
  assert.equal(result.grass, 0);
  assert.equal(result.impact, 0);
});

test('The SN5 driver sees the same brake cue on the road and the instruments at Spa', async t => {
  const page = await openSpaSN5(t);
  await page.evaluate(() => {
    const { G, car, RL, placeCar, syncWheels } = window.__racing;
    const k = RL.guide.targets.keys.findIndex((v, i) => i > 20 && v < 100 / 3.6);
    Object.assign(G, { mode: 'racing', camMode: 3, t: 1 });
    placeCar(k, 0);
    Object.assign(car, { x: RL.X[k], y: RL.Y[k], d: RL.n[k], vx: 115 / 3.6,
      psi: Math.atan2(RL.Y[k + 1] - RL.Y[k - 1], RL.X[k + 1] - RL.X[k - 1]) });
    syncWheels();
  });
  await page.clock.runFor(16);
  const cue = page.locator('#lineCue');
  assert.ok(await cue.isVisible());
  assert.equal(await page.locator('#cueKey').textContent(), 'S');
  assert.equal(await page.locator('#pedalCue').textContent(), 'Brake');
  assert.match(await page.locator('#apexSpeed').textContent(), /^Apex ≈ \d+ km\/h$/);
  // Read the planned pedal under the car. A negative value draws red arrows.
  const arrows = () => page.evaluate(() => {
    const { visible, material: { uniforms: u } } = window.__racing.scene.getObjectByName('Racing line');
    const { data } = u.plan.value.image;
    const pedal = data[Math.floor(u.origin.value / u.lengthM.value * data.length)] / 127.5 - 1;
    return visible && { pedal, strength: u.strength.value, brakeOnly: u.brakeOnly.value };
  });
  let line = await arrows();
  assert.ok(line.pedal < -.5, String(line.pedal));
  assert.equal(line.strength, 1);
  await page.evaluate(() => {
    const { car, placeCar, syncWheels } = window.__racing;
    placeCar(3);
    car.psi += Math.PI;
    car.vx = 8 / 3.6;
    syncWheels();
  });
  await page.clock.runFor(16);
  assert.equal(await page.locator('#pedalCue').textContent(), 'Pedals off');
  assert.ok(await page.locator('#cueKey').isHidden());
  assert.equal(await page.locator('#apexSpeed').textContent(), 'Wrong way');
  assert.equal((await arrows()).strength, .35);
  await page.evaluate(() => {
    const { car, placeCar } = window.__racing;
    placeCar(3);
    car.psi += Math.PI;
  });
  await page.clock.runFor(32);
  assert.equal(await page.locator('#cueKey').textContent(), 'W');
  assert.equal(await page.locator('#pedalCue').textContent(), 'Ease on');
  assert.equal(await page.locator('#apexSpeed').textContent(), 'Turn around');
  // The first press keeps only the brake zones. The second press removes the line.
  await page.evaluate(() => {
    const { car, placeCar } = window.__racing;
    placeCar(3);
    car.vx = 20;
  });
  await page.clock.runFor(400);
  await page.keyboard.press('l');
  await page.clock.runFor(32);
  assert.equal((await arrows()).brakeOnly, 1);
  assert.ok(await cue.isHidden());
  await page.keyboard.press('l');
  await page.clock.runFor(32);
  assert.equal(await arrows(), false);
  assert.ok(await cue.isHidden());
  await page.keyboard.press('Escape');
  const legend = page.locator('#lineHelp');
  assert.ok(await legend.isHidden());
  await page.locator('#oLine').click();
  assert.ok(await legend.isVisible());
  assert.deepEqual(await legend.locator('span').allTextContents(), ['Accelerate', 'Ease off', 'Brake']);
});

test('The SN5 can brake on dry pavement without ABS and lock its wheels with Shift', async t => {
  const page = await openGame(t);
  const stops = await page.evaluate(() => {
    const { car, prefs, G, applyCar, placeCar, syncWheels, inputs, physStep } = window.__racing;
    Object.assign(prefs, { handling: 'simulation', assist: false, aid: false });
    applyCar('sn5');
    G.mode = 'racing';
    function stop(modifier) {
      placeCar(0);
      car.vx = 120 / 3.6;
      syncWheels();
      const codes = modifier ? [modifier, 'KeyS'] : ['ArrowDown'];
      for (const code of codes) dispatchEvent(new KeyboardEvent('keydown', { code }));
      let locked = false;
      for (let i = 0; i < 240; i++) {
        physStep(1 / 240, inputs(1 / 240), true);
        if (car.w.some(w => w === 0)) locked = true;
      }
      for (const code of codes) dispatchEvent(new KeyboardEvent('keyup', { code }));
      return { locked, speed: car.vx, brake: car.brk };
    }
    return [stop(), stop('ShiftLeft'), stop('ShiftRight'), stop()];
  });
  for (const result of [stops[0], stops[3]]) {
    assert.equal(result.locked, false);
    assert.ok(result.speed < 22);
    assert.ok(result.brake > .2 && result.brake < .4);
  }
  for (const result of [stops[1], stops[2]]) {
    assert.equal(result.locked, true);
    assert.equal(result.brake, 1);
  }
});

test('Manual throttle keys have a progressive range and leave analog pedals unchanged', async t => {
  const page = await openGame(t);
  const pedal = await page.evaluate(() => {
    const { prefs, G, applyCar, car, inputs, PAD } = window.__racing;
    Object.assign(prefs, { handling: 'simulation', assist: false, aid: false });
    applyCar('sn5');
    G.mode = 'racing';
    const read = () => inputs(1 / 240).thr;
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    const initial = read();
    car.thr = 1;
    const launch = read();
    car.vx = 30;
    const straight = read();
    car.vx = 0;
    dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftRight' }));
    const full = read();
    dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    Object.assign(PAD, { kind: 'pad', steer: 0, thr: .97, brake: 0 });
    const analog = read();
    return { initial, launch, straight, full, analog };
  });
  assert.ok(pedal.initial > 0 && pedal.initial < .02);
  assert.ok(pedal.launch > .6 && pedal.launch < .9);
  assert.equal(pedal.straight, 1);
  assert.equal(pedal.full, 1);
  assert.equal(pedal.analog, .97);
});

async function wetMichigan(t) {
  const page = await openGame(t);
  await page.locator('[data-track="michigan"]').click();
  await page.locator('#raceSetupBtn').click();
  await page.locator('[data-handling="damp"]').click();
  await page.locator('#setupRain').click();
  await page.locator('#setupAssist').click();
  await page.locator('#setupDone').click();
  await page.locator('#goBtn').click();
  await page.clock.runFor(96);
  return page;
}

test('The wet Michigan guide shows the apex estimate when the brake marker appears', async t => {
  const page = await wetMichigan(t);
  async function approach(index) {
    await page.evaluate(k => {
      const { G, car, RL, placeCar, syncWheels } = window.__racing;
      G.mode = 'racing';
      G.t += 1; // A new cue can follow the previous one at once.
      placeCar(k);
      Object.assign(car, {
        x: RL.X[k], y: RL.Y[k], d: RL.n[k], vx: 92 / 3.6,
        psi: Math.atan2(RL.Y[k + 1] - RL.Y[k - 1], RL.X[k + 1] - RL.X[k - 1]),
      });
      syncWheels();
    }, index);
    await page.clock.runFor(16);
  }
  await approach(18);
  assert.equal(await page.locator('#pedalCue').textContent(), 'Accelerate');
  await approach(38);
  assert.equal(await page.locator('#pedalCue').textContent(), 'Brake');
  assert.match(await page.locator('#apexSpeed').textContent(), /^Apex ≈ [23]\d km\/h$/);
});

test('A manual restart at the edge of the wet Michigan straight does not cause another spin', async t => {
  const page = await wetMichigan(t);
  const runs = await page.evaluate(() => {
    const { G, T, car, prefs, inputs, physStep, applyCar, placeCar } = window.__racing;
    G.mode = 'racing';
    const dt = 1 / 240, grid = T.N - 16;
    function launch(id, side, codes = ['KeyW']) {
      applyCar(id);
      placeCar(grid);
      car.x += side * 2.6 * T.NX[grid];
      car.y += side * 2.6 * T.NY[grid];
      physStep(dt, { delta: 0, thr: 0, brake: 0 });
      const contact = car.off.slice(), start = car.psi;
      for (const code of codes) dispatchEvent(new KeyboardEvent('keydown', { code }));
      let turn = 0, slip = 0, halfPress;
      for (let step = 0; step < 3 / dt; step++) {
        physStep(dt, inputs(dt));
        if (step === 35) halfPress = car.thr;
        turn = Math.max(turn, Math.abs(car.psi - start));
        slip = Math.max(slip, car.kap[2], car.kap[3]);
      }
      for (const code of codes) dispatchEvent(new KeyboardEvent('keyup', { code }));
      return { id, side, contact, turn, slip, halfPress, throttle: car.thr, velocity: car.vx, tc: car.tc };
    }
    const launches = ['sn3', 'sn4', 'sn5'].flatMap(id => [-1, 1].map(side => launch(id, side)));
    const full = launch('sn5', 1, ['ShiftLeft', 'KeyW']);
    return { launches, full, aid: prefs.aid, assist: prefs.assist, rain: prefs.rain };
  });
  assert.equal(runs.assist, false);
  assert.equal(runs.aid, false);
  assert.equal(runs.rain, true);
  for (const run of runs.launches) {
    assert.deepEqual(run.contact, run.side > 0 ? [1, 0, 1, 0] : [0, 1, 0, 1]);
    assert.ok(run.turn < .25, JSON.stringify(run));
    assert.ok(run.slip < .10, JSON.stringify(run));
    assert.ok(Math.abs(run.halfPress / run.throttle - .5) < .01, JSON.stringify(run));
    assert.ok(run.velocity > 3, JSON.stringify(run));
    assert.equal(run.tc, 1);
  }
  assert.ok(runs.full.slip > 1);
});

test('Two throttle applications after a spin on wet Michigan move the SN3 forward', async t => {
  const page = await wetMichigan(t);
  const result = await page.evaluate(async () => {
    const { readGuidance } = await import('./guidance.js');
    const { G, T, RL, car, inputs, physStep, placeCar, syncWheels } = window.__racing;
    const dt = 1 / 240, grid = T.N - 16;
    G.mode = 'racing';
    placeCar(grid);
    car.x -= 2 * T.NX[grid];
    car.y -= 2 * T.NY[grid];
    physStep(dt, inputs(dt));
    syncWheels();
    const heading = car.psi;

    function drive(seconds, ...codes) {
      for (const code of codes) dispatchEvent(new KeyboardEvent('keydown', { code }));
      let slip = 0;
      for (let i = 0; i < Math.round(seconds / dt); i++) {
        physStep(dt, inputs(dt));
        slip = Math.max(slip, car.kap[2], car.kap[3]);
      }
      for (const code of codes) dispatchEvent(new KeyboardEvent('keyup', { code }));
      return { slip, speed: car.vx };
    }

    // Keep the wheel speeds and tire forces from the incident for both restarts.
    drive(2.2, 'KeyW', 'KeyA');
    const during = readGuidance(RL, car, 2.2);
    drive(6);
    const after = readGuidance(RL, car, 8.2);
    const stopped = car.psi;
    const first = drive(1, 'KeyW');
    drive(2.5);
    const second = drive(1, 'KeyW');
    return { during, after, spin: stopped - heading, turn: car.psi - stopped, first, second };
  });
  assert.ok(Math.abs(result.spin) > Math.PI);
  assert.equal(result.during.action, 'coast');
  assert.equal(result.after.reason, 'Grass');
  assert.equal(result.after.action, 'power');
  for (const press of [result.first, result.second]) {
    assert.ok(press.speed > 1 && press.slip < .1, JSON.stringify(press));
  }
  assert.ok(Math.abs(result.turn) < .05);
});

test('The brake key can move the car back from a barrier on wet grass', async t => {
  const page = await wetMichigan(t);
  const runs = await page.evaluate(async () => {
    const { readGuidance } = await import('./guidance.js');
    const { G, T, RL, VP, car, inputs, physStep, applyCar, placeCar } = window.__racing;
    G.mode = 'racing';
    const dt = 1 / 240;
    return ['sn3', 'sn4', 'sn5'].map(id => {
      applyCar(id);
      placeCar(0);
      const gap = T.edges.wallAt(0, 1) - (VP.a + VP.rw + .8);
      car.x += gap * T.NX[0];
      car.y += gap * T.NY[0];
      car.psi += Math.PI / 2;
      physStep(dt, inputs(dt));
      const start = readGuidance(RL, car, 0);
      const grass = car.off.slice();
      dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS' }));
      let slip = 0;
      for (let i = 0; i < 1.4 / dt; i++) {
        physStep(dt, inputs(dt));
        slip = Math.max(slip, -car.kap[2], -car.kap[3]);
      }
      dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS' }));
      return { id, grass, start, end: readGuidance(RL, car, 1.4, start), slip, reverse: car.rev, speed: car.vx };
    });
  });
  for (const run of runs) {
    assert.deepEqual(run.grass, [1, 1, 1, 1]);
    assert.equal(run.start.reason, 'Wall ahead');
    assert.equal(run.start.action, 'brake');
    assert.equal(run.reverse, true);
    assert.ok(run.speed < -1 && run.slip < .12, JSON.stringify(run));
    assert.equal(run.end.action, 'coast');
    assert.equal(run.end.reason, 'Reverse');
  }
});

test('A steering tap between frames moves the wheel for one image', async t => {
  const page = await openGame(t);
  await page.locator('#goBtn').click();
  await page.clock.runFor(160);
  await page.evaluate(() => {
    window.__racing.G.mode = 'racing';
    for (const type of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(type, { code: 'KeyA' }));
  });
  const angle = () => page.evaluate(() => -window.__racing.car3.sw.rotation.x);
  await page.clock.runFor(16);
  assert.ok(await angle() > 0);
  await page.clock.runFor(32);
  assert.equal(Math.abs(await angle()), 0);
});

test('A new visitor starts in Simulation and a visitor with older laps keeps their mode', async t => {
  const page = await openGame(t);
  const mode = () => page.evaluate(() => window.__racing.prefs.handling);
  assert.equal(await mode(), 'simulation');
  for (const [saved, records, expected] of [
    [null, true, 'original'],
    [{ car: 'sn4' }, false, 'original'],
    [{ handling: 'damp' }, true, 'damp'],
    [{ handling: 'simulation' }, true, 'simulation'],
  ]) {
    await page.evaluate(([prefs, laps]) => {
      localStorage.clear();
      if (prefs) localStorage.setItem('nl-racing-ampere-v1-prefs', JSON.stringify(prefs));
      if (laps) localStorage.setItem('nl-racing-feb-v1:sn3', JSON.stringify({ bestLap: 52.175 }));
    }, [saved, records]);
    await page.reload();
    assert.equal(await mode(), expected, JSON.stringify([saved, records]));
  }
});

test('A pedal key does not center the stick and an idle controller leaves the steering to the keys', async t => {
  const page = await openGame(t);
  const pad = await connect(page, 'standard');
  await page.locator('#goBtn').click();
  await page.clock.runFor(6100);
  const steer = steps => page.evaluate(count => {
    const { car, inputs } = window.__racing;
    let angle;
    car.vx = 15;
    for (let i = 0; i < count; i++) angle = inputs(1 / 240).delta;
    return angle;
  }, steps);
  const key = (type, code) => page.evaluate(([name, id]) => dispatchEvent(new KeyboardEvent(name, { code: id })), [type, code]);
  await pad.evaluate(p => { p.axes[0] = 1; });
  await page.clock.runFor(32);
  const stick = await steer(240);
  assert.ok(Math.abs(stick) > .05);
  await key('keydown', 'KeyW');
  assert.ok(Math.abs(await steer(60) - stick) < .01);
  await key('keyup', 'KeyW');
  await pad.evaluate(p => { p.axes[0] = 0; });
  await page.clock.runFor(32);
  await steer(240);
  // The controller stays connected but the player steers with the keys.
  await key('keydown', 'ArrowRight');
  const held = await steer(120);
  assert.ok(held * stick > 0 && Math.abs(held) > .05);
  await key('keyup', 'ArrowRight');
  const first = await steer(4);
  assert.ok(Math.abs(first) > 0 && Math.abs(first) < Math.abs(held));
  assert.equal(await steer(120), 0);
});

test('The newest steering key takes priority until release and ignores key repeat', async t => {
  const page = await openGame(t);
  const state = await page.evaluate(() => {
    const { G, car, inputs } = window.__racing;
    G.mode = 'racing';
    car.vx = 20;
    function steer(steps) {
      let angle;
      for (let i = 0; i < steps; i++) angle = inputs(1 / 240).delta;
      return angle;
    }
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA' }));
    const firstFrame = steer(4);
    const limit = steer(120);
    dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA', repeat: true }));
    const right = steer(20);
    dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' }));
    const left = steer(120);
    dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyA' }));
    return { firstFrame, limit, right, left, center: steer(84) };
  });
  assert.ok(state.firstFrame > .05 * state.limit);
  assert.ok(state.right < 0);
  assert.equal(state.left, state.limit);
  assert.equal(state.center, 0);
});

test('At speed, a reversal crosses center faster when the brakes are off', async t => {
  const page = await openGame(t);
  const result = await page.evaluate(() => {
    const { G, car, inputs } = window.__racing;
    G.mode = 'racing';
    car.vx = 21;
    function changeDirection(code, pressure = 0) {
      car.brk = pressure;
      dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA' }));
      for (let i = 0; i < 56; i++) inputs(1 / 240);
      dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyA' }));
      if (code) dispatchEvent(new KeyboardEvent('keydown', { code }));
      // Three frames at 60 Hz.
      let angle;
      for (let i = 0; i < 12; i++) angle = inputs(1 / 240).delta;
      if (code) dispatchEvent(new KeyboardEvent('keyup', { code }));
      inputs(1);
      return angle;
    }
    return { release: changeDirection(), reverse: changeDirection('KeyD'), braking: changeDirection('KeyD', 1) };
  });
  assert.ok(result.release > 0);
  assert.ok(result.reverse < 0);
  assert.ok(result.braking > 0);
});

test('At high speed the first key press gives a small correction and a held key gives full steering', async t => {
  const page = await openSpaSN5(t);
  const { correction, held, original } = await page.evaluate(() => {
    const { G, prefs, car, applyCar, inputs } = window.__racing;
    G.mode = 'racing';
    function steer(handling) {
      prefs.handling = handling;
      applyCar('sn5');
      car.vx = 32;
      dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA' }));
      const angles = Array.from({ length: 240 }, () => inputs(1 / 240).delta);
      dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyA' }));
      inputs(1);
      return angles;
    }
    const dry = steer('simulation');
    return { correction: dry.slice(0, 24), held: dry.at(-1), original: steer('original') };
  });
  assert.ok(correction[0] > 0);
  assert.ok(correction.at(-1) < original[23] * .7);
  assert.equal(held, original.at(-1));
});

test('Only dry Simulation reduces a short steering correction under braking at 19 m/s', async t => {
  const page = await openGame(t);
  const samples = await page.evaluate(() => {
    const { G, prefs, car, applyCar, inputs } = window.__racing;
    G.mode = 'racing';
    Object.assign(prefs, { assist: false, aid: false });
    function steer(brake) {
      car.vx = 19;
      car.brk = brake;
      dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA' }));
      const angles = Array.from({ length: 240 }, () => inputs(1 / 240).delta);
      dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyA' }));
      inputs(1);
      return { first: angles[0], tap: angles[11], held: angles.at(-1) };
    }
    return ['original', 'simulation', 'damp'].map(handling => {
      prefs.handling = handling;
      applyCar('sn5');
      return { handling, coast: steer(0), brake: steer(.2) };
    });
  });
  for (const { handling, coast, brake } of samples) {
    assert.ok(brake.first > 0);
    assert.equal(brake.held, coast.held);
    if (handling === 'simulation') assert.ok(brake.tap < .8 * coast.tap);
    else assert.deepEqual(brake, coast);
  }
});

test('Raw keyboard input takes longer to reach full steering at speed on damp asphalt', async t => {
  const page = await openGame(t);
  const samples = await page.evaluate(() => {
    const { inputs, car, prefs, VP, applyCar, G } = window.__racing;
    G.mode = 'racing';
    function response(handling, speed) {
      prefs.handling = handling;
      applyCar(VP.id);
      car.vx = speed;
      dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft' }));
      // Measure the time to the current limit. The limit changes with grip.
      let delta = 0;
      for (let tick = 1; tick < 240; tick++) {
        const next = inputs(1 / 240).delta;
        if (next === delta) {
          dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft' }));
          inputs(1);
          return tick - 1;
        }
        delta = next;
      }
      throw Error('The steering did not reach its limit');
    }
    return ['original', 'simulation', 'damp'].flatMap(mode => [response(mode, 20), response(mode, 10)]);
  });
  const [original, slow, dry, slowDry, damp, slowDamp] = samples;
  assert.ok(Math.abs(original - 108) <= 1);
  assert.equal(dry, original);
  assert.ok(Math.abs(damp - 132) <= 1);
  assert.equal(slow, slowDry);
  assert.ok(Math.abs(slowDamp - slow) <= 1);
});

test('A 50 ms steering press changes smoothly through 15 m/s on dry and damp pavement', async t => {
  const page = await openGame(t);
  const samples = await page.evaluate(() => {
    const { G, car, inputs, prefs, applyCar } = window.__racing;
    G.mode = 'racing';
    prefs.aid = false;
    function press(speed) {
      car.vx = speed;
      dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD' }));
      let angle;
      for (let i = 0; i < 12; i++) angle = inputs(1 / 240).delta;
      dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD' }));
      inputs(1);
      return Math.abs(angle);
    }
    return ['simulation', 'damp'].map(handling => {
      prefs.handling = handling;
      applyCar('sn5');
      return { handling, below: press(14.99), above: press(15.01) };
    });
  });
  for (const { handling, below, above } of samples) {
    assert.ok(above > 0 && Math.abs(above - below) < .01 * below, handling + ' ' + below + ' vs ' + above);
  }
});

test('Steering damping depends on wheel speed at each update rate', async t => {
  const page = await openGame(t);
  const torque = await page.evaluate(() => {
    const { car, G, ffbTorque } = window.__racing;
    return [30, 60, 120].map(rate => {
      G.t = 0;
      car.delta = -.5 / rate;
      ffbTorque();
      G.t = 1 / rate;
      car.delta = 0;
      return ffbTorque();
    });
  });
  assert.ok(torque[0] < 0);
  assert.ok(Math.max(...torque) - Math.min(...torque) < 1e-8);
});

async function crossStartLine(page) {
  await page.evaluate(() => {
    const { G, car, placeCar, syncWheels } = window.__racing;
    G.mode = 'racing';
    placeCar(0, 20 / 480);
    car.vx = 20;
    syncWheels();
  });
  await page.clock.runFor(80);
}

async function finishShortRace(page, extraMs = 0) {
  await page.clock.runFor(80);
  await crossStartLine(page);
  if (extraMs) await page.clock.runFor(extraMs);
  await page.evaluate(() => {
    const { G } = window.__racing;
    G.lap = 3;
    G.s1 = G.s2 = true;
  });
  await crossStartLine(page);
  await page.clock.runFor(1750);
}

test('A ghost starts at the line and samples the car 50 ms later', async t => {
  const page = await openGame(t);
  await page.locator('#goBtn').click();
  await page.clock.runFor(80);
  await crossStartLine(page);
  const positions = await page.evaluate(() => {
    const { G, T } = window.__racing;
    const [x0, y0, , x1, y1] = G.ghostRec;
    return [Math.hypot(x0 - T.X[0], y0 - T.Y[0]), Math.hypot(x1 - x0, y1 - y0)];
  });
  assert.ok(positions[0] < .001);
  assert.ok(Math.abs(positions[1] - 1) < .01);
});

test('Restart clears the timing reference from the previous lap', async t => {
  const page = await openGame(t);
  await page.locator('#goBtn').click();
  await page.clock.runFor(80);
  await crossStartLine(page);
  await page.clock.runFor(600);
  const timing = () => page.evaluate(() => {
    const { lapStart, secStart, deltaT } = window.__racing.G;
    return [lapStart, secStart, deltaT];
  });
  assert.ok((await timing()).every(time => time > 0));
  await page.keyboard.press('r');
  assert.deepEqual(await timing(), [0, 0, 0]);
});

test('A stale tab keeps a faster lap and its ghost when it saves a new sector', async t => {
  const page = await openGame(t);
  await page.locator('#goBtn').click();
  const record = {
    bestLap: .06, bestSec: [.02, .02, null], laps: 3,
    ghost: { dt: .05, d: [0, 0, 0, 1, 0, 0] },
  };
  // Change the stored result after the game has read the previous record.
  await page.evaluate(data => localStorage.setItem('nl-racing-feb-v2:sn3', JSON.stringify(data)), record);
  await finishShortRace(page);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('nl-racing-feb-v2:sn3')));
  assert.equal(saved.bestLap, record.bestLap);
  assert.deepEqual(saved.ghost, record.ghost);
  assert.deepEqual(saved.bestSec.slice(0, 2), record.bestSec.slice(0, 2));
  assert.ok(saved.bestSec[2] > 0);
  assert.equal(saved.laps, 4);
  assert.equal(await page.evaluate(() => window.__racing.G.laps[0].pb), false);
});

test('A storage event recovers a faster lap that another tab wrote during the finish', async t => {
  const page = await openGame(t);
  await page.locator('#goBtn').click();
  await finishShortRace(page);
  const result = await page.evaluate(() => {
    const key = 'nl-racing-feb-v2:sn3';
    const other = { laps: 1, bestLap: .06, ghost: { dt: .05, d: [1, 0, 0, 2, 0, 0] } };
    // Both tabs read an empty record. The browser delivers the first write after our finish.
    dispatchEvent(new StorageEvent('storage', { key, oldValue: null, newValue: JSON.stringify(other), storageArea: localStorage }));
    return JSON.parse(localStorage.getItem(key));
  });
  assert.equal(result.bestLap, .06);
  assert.equal(result.laps, 2);
  assert.deepEqual(result.ghost.d, [1, 0, 0, 2, 0, 0]);
  assert.ok(result.bestSec[2] > 0);
});

test('A full browser keeps a usable ghost and preserves the last successful record', async t => {
  const page = await openGame(t);
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, data) {
      if (key.startsWith('nl-racing-feb-') && (window.rejectAll || JSON.parse(data).ghost?.motion)) {
        throw new DOMException('Storage is full', 'QuotaExceededError');
      }
      save.call(this, key, data);
    };
  });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('nl-racing-feb-v2:sn3')));
  await page.locator('#goBtn').click();
  await finishShortRace(page, 80);
  const record = await saved();
  assert.ok(record.bestLap > 0 && record.ghost.d.length >= 6);
  assert.equal(record.ghost.motion, undefined);
  assert.match(await page.locator('#saveNote').textContent(), /without the detailed wheel motion/);
  await page.evaluate(() => { window.rejectAll = true; });
  await page.locator('#rAgain').click();
  await finishShortRace(page);
  assert.deepEqual(await saved(), record);
  assert.match(await page.locator('#saveNote').textContent(), /could not save/);
  const inMemory = await page.evaluate(() => window.__racing.store);
  assert.ok(inMemory.bestLap < record.bestLap);
  await page.locator('#rMenu').click();
  await page.locator('[data-car="sn4"]').click();
  await page.locator('[data-car="sn3"]').click();
  assert.deepEqual(await page.evaluate(() => window.__racing.store), inMemory);
  assert.deepEqual(await saved(), record);
});

test('Two fingers control steering and throttle until the browser cancels the touches', async t => {
  const page = await openGame(t, { hasTouch: true, isMobile: true });
  await page.locator('#goBtn').tap();
  await page.clock.runFor(6100);
  assert.equal(await page.evaluate(() => window.__racing.G.mode), 'racing');
  const points = await page.evaluate(() => ['ArrowLeft', 'ArrowUp'].map((code, id) => {
    const bounds = document.querySelector(`[data-drive="${code}"]`).getBoundingClientRect();
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, id };
  }));
  const device = await page.context().newCDPSession(page);
  await device.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
  // Let Chromium deliver both pointer events before the test advances the simulation clock.
  await page.locator('#touchDrive .held').nth(1).waitFor({ state: 'attached' });
  await page.clock.runFor(250);
  const state = await page.evaluate(() => {
    const { vx, delta } = window.__racing.car;
    return { vx, delta, buttons: document.querySelectorAll('#touchDrive .held').length };
  });
  assert.ok(state.vx > 0 && state.delta > 0);
  assert.equal(state.buttons, 2);
  await device.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await page.clock.runFor(250);
  assert.equal(await page.locator('#touchDrive .held').count(), 0);
  assert.equal(await page.evaluate(() => window.__racing.car.thr), 0);
  await page.locator('#touchCam').tap();
  await page.locator('#touchPause').tap();
  assert.deepEqual(await page.evaluate(() => {
    const { camMode, paused } = window.__racing.G;
    return { camMode, paused };
  }), { camMode: 1, paused: true });
  for (const [width, height] of [[700, 370], [568, 320], [320, 266], [252, 189]]) {
    await page.setViewportSize({ width, height });
    assert.ok(await page.locator('#lineHelp .guide-key').isVisible());
    const panel = await page.locator('#pause .race-panel').boundingBox();
    assert.ok(panel.y >= 0 && panel.y + panel.height <= height);
    const sizes = await page.locator('#pause button:visible').evaluateAll(buttons =>
      buttons.map(button => button.getBoundingClientRect().height));
    assert.ok(sizes.every(size => size >= 24));
  }
  await page.locator('#oPhoto').tap();
  assert.ok(await page.locator('#photo').isVisible());
});

test('Tire smoke has the same density at 30, 60 and 120 frames per second', async t => {
  const page = await openGame(t);
  const samples = await page.evaluate(async () => {
    const { Group } = await import('three');
    const { createSpray } = await import('./spray.js');
    const group = new Group();
    const spray = createSpray(group);
    const [mesh] = group.children;
    const wheel = { load: 750, height: 0, worldY: 0 };
    const car = { slip: [5], off: [false], vx: 20, vy: 0, psi: 0 };
    return [30, 60, 120].map(rate => {
      for (let i = 0; i < rate / 2; i++) {
        wheel.worldX = car.vx * (i + 1) / rate;
        spray.tire(0, car, wheel, 20, 1 / rate);
        spray.update(1 / rate, group.position, () => {});
      }
      const { instanceCount, attributes } = mesh.geometry;
      const first = Array.from(attributes.center.array.subarray(0, 4));
      spray.clear();
      return { first, instanceCount, visible: mesh.visible };
    });
  });
  for (const sample of samples) {
    assert.equal(sample.instanceCount, 15);
    assert.equal(sample.visible, false);
    assert.deepEqual(sample.first, samples[0].first);
  }
});

test('The simulated replay follows the speed and brake points of the lap', async t => {
  const page = await openGame(t);
  const errors = await page.evaluate(async () => {
    const { demoLap, createReplay } = await import('./replay.js');
    const { RL, VP } = window.__racing;
    const ghost = demoLap(RL);
    const replay = createReplay(ghost, VP, () => ({ idx: 0, s: 0, d: 0 }), { air: 0 });
    let speed = 0, brakes = 0, distance = 0, spin = 0;
    for (let i = 0; i < RL.N; i++) {
      const from = RL.v[i], to = RL.v[(i + 1) % RL.N];
      const seconds = .25 * RL.tAt[i] + .75 * RL.tAt[i + 1];
      if (!replay.update(seconds)) throw Error('The replay stopped early.');
      speed = Math.max(speed, Math.abs(replay.car.vx - (.25 * from + .75 * to)));
      if ((to < from) !== (replay.car.brk > 0)) brakes++;
      const dt = RL.tAt[i + 1] - RL.tAt[i];
      const partial = distance + (from + replay.car.vx) * .375 * dt;
      const rearTravel = -(replay.car.spin[2] + replay.car.spin[3]) * VP.rw / 2;
      spin = Math.max(spin, Math.abs(partial - rearTravel));
      distance += (from + to) * dt / 2;
    }
    return { speed, brakes, spin };
  });
  assert.ok(errors.speed < 1e-8);
  assert.equal(errors.brakes, 0);
  assert.ok(errors.spin < 1e-8);
});

test('A ghost keeps continuous speed through a sample and stops at the recorded finish', async t => {
  const page = await openGame(t);
  const result = await page.evaluate(async () => {
    const { ghostAt } = await import('./replay.js');
    const lap = { dt: .05, duration: .18, d: [0,0,0, .7,0,0, 1.4,0,0, 2,0,0, 2.3,0,0] };
    const x = t => ghostAt(lap, t).x;
    const step = .000001;
    const before = (x(.15) - x(.15 - step)) / step;
    const after = (x(.15 + step) - x(.15)) / step;
    return { before, after, first: x(0), middle: x(.1), last: x(.18), beyond: ghostAt(lap, .181) };
  });
  assert.ok(Math.abs(result.before - result.after) < .001);
  assert.deepEqual([result.first, result.middle, result.last, result.beyond], [0, 1.4, 2.3, null]);
});

test('A sideways slide in an older ghost cannot exceed the steering stop', async t => {
  const page = await openGame(t);
  const angle = await page.evaluate(async () => {
    const { createReplay } = await import('./replay.js');
    const d = [];
    for (let i = -4; i <= 4; i++) d.push(.25 * i * .05, 4 * i * .05, 2 * i * .05);
    const lap = createReplay({ dt: .05, d }, window.__racing.VP, () => ({ idx: 0, s: 0, d: 0 }), { air: 0 });
    lap.update(.2);
    return lap.car.delta;
  });
  assert.equal(angle, 38 * Math.PI / 180);
});

test('An older ghost that accelerates in reverse shows the correct steering and pedals', async t => {
  const page = await openGame(t);
  const result = await page.evaluate(async () => {
    const { createReplay } = await import('./replay.js');
    const d = [];
    for (let i = -4; i <= 4; i++) {
      const t = i * .05;
      d.push(-2.5 * t - .5 * t * t, 0, -.22 * t);
    }
    const lap = createReplay({ dt: .05, d }, window.__racing.VP, () => ({ idx: 0, s: 0, d: 0 }), { air: 0 });
    lap.update(.2);
    const { rev, delta, brk, thr } = lap.car;
    return { rev, delta, brk, thr };
  });
  assert.ok(result.rev && result.delta > 0);
  assert.ok(result.thr > 0 && result.brk === 0);
});

test('An immediate car change after a replay clears the loading message', async t => {
  const page = await openGame(t);
  await page.locator('#watchSim').click();
  await page.clock.runFor(64);
  await page.evaluate(() => {
    document.getElementById('exitReplay').click();
    document.querySelector('[data-car="sn5"]').click();
    document.getElementById('watchSim').click();
  });
  await page.clock.runFor(64);
  const state = await page.evaluate(() => {
    const { VP, G } = window.__racing;
    return { car: VP.id, mode: G.mode, moving: G.t > 0 };
  });
  assert.deepEqual(state, { car: 'sn5', mode: 'replay', moving: true });
  assert.ok(await page.locator('#loadStatus').isHidden());
});

async function connect(page, mapping) {
  const device = await page.evaluateHandle(mapping => {
    const pad = { id: 'Test controller', index: 0, mapping, connected: true,
      axes: [0, 0], buttons: Array.from({ length: 16 }, () => ({ value: 0 })) };
    navigator.getGamepads = () => [pad];
    dispatchEvent(new Event('gamepadconnected'));
    return pad;
  }, mapping);
  await page.clock.runFor(32);
  return device;
}

test('Keyboard shortcuts and pause options survive a reload', async t => {
  const page = await openGame(t);
  for (const key of ['2', 'Enter', 'g', 'l', 'c', 'Escape']) await page.keyboard.press(key);
  await page.locator('#oAid').click();
  await page.locator('#oAssist').click();
  await page.reload();
  const settings = await page.evaluate(() => {
    const { VP, G, prefs: { ghost, line, aid, assist } } = window.__racing;
    return { car: VP.id, camera: G.camMode, ghost, line, aid, assist };
  });
  assert.deepEqual(settings, { car: 'sn4', camera: 1, ghost: false, line: 'brake', aid: true, assist: false });
});

test('A replay seek restores the suspension pitch under braking', async t => {
  const page = await openGame(t);
  await page.locator('[data-car="sn5"]').click();
  await page.locator('[data-track="michigan"]').click();
  await page.locator('#watchSim').click();
  await page.clock.runFor(80);
  const jump = time => page.locator('#replayTime').evaluate((slider, value) => {
    slider.value = value;
    slider.dispatchEvent(new Event('input'));
  }, time);
  const pose = () => page.evaluate(() => {
    const { G, car3 } = window.__racing;
    return { t: G.t, pitch: car3.body.rotation.z, height: car3.body.position.y };
  });
  await jump(35);
  await page.clock.runFor(416);
  const running = await pose();
  await page.keyboard.press('p');
  await jump(0);
  await jump(running.t);
  await page.clock.runFor(32);
  const paused = await pose();
  assert.ok(Math.abs(paused.t - running.t) < .001);
  assert.ok(Math.abs(paused.pitch - running.pitch) < .003);
  assert.ok(Math.abs(paused.height - running.height) < .002);
});

test('A broadcast cut and an aerial replay keep the selected race camera', async t => {
  const page = await openGame(t);
  const preference = () => page.evaluate(() => window.__racing.prefs.cam);
  const prior = await preference();
  await page.locator('#watchSim').click();
  await page.clock.runFor(100);
  await page.keyboard.press('p');
  await page.keyboard.press('b');
  const camera = page.locator('#replayCamera');
  assert.equal(await camera.inputValue(), 'Broadcast');
  const seek = async seconds => {
    await page.locator('#replayTime').evaluate((slider, value) => {
      slider.value = value;
      slider.dispatchEvent(new Event('input'));
    }, seconds);
    await page.clock.runFor(32);
    return page.evaluate(() => {
      const { G, camera, car3 } = window.__racing;
      return { view: G.shot?.view, lens: camera.position.toArray(), height: camera.position.y - car3.g.position.y };
    });
  };
  const pass = await seek(5);
  assert.notEqual(pass.view, (await seek(0)).view);
  assert.deepEqual(await seek(5), pass);
  await page.keyboard.press('b');
  assert.equal(await camera.inputValue(), 'Orbit');
  await camera.selectOption({ label: 'Aerial' });
  const high = await seek(8);
  assert.equal(high.view, 'Aerial');
  assert.ok(high.height > 10 && high.height < 21);
  await page.keyboard.press('b');
  assert.equal(await camera.inputValue(), 'Broadcast');
  await page.keyboard.press('b');
  assert.equal(await camera.inputValue(), 'Aerial');
  await page.keyboard.press('c');
  assert.equal(await camera.inputValue(), 'Orbit');
  await page.keyboard.press('Escape');
  assert.equal(await preference(), prior);
});

test('The chase camera follows a direction change at the same time across frame rates', async t => {
  const page = await openGame(t);
  const frames = await page.evaluate(async () => {
    const { createRaceCamera, replayCameras } = await import('./camera.js');
    const sample = (camMode, steps, mode) => {
      const camera = window.__racing.camera.clone();
      const update = createRaceCamera(camera, { N: 0, edges: { nearbyRails: () => [] } }, () => ({ s: 0 }), () => 0);
      const state = { mode, camMode, replayCam: replayCameras.indexOf('Near'), t: 0, camPos: camera.position.clone() };
      const car = { vx: 21, vy: 0, r: 1, x: 0, y: 0, psi: 0, ax: 0, ay: 0 };
      const pan = () => camera.rotation.y + Math.PI / 2;
      update(state, car, {}, 0);
      const start = pan();
      car.r = -1;
      update(state, car, {}, 0);
      const paused = pan();
      for (let i = 0; i < steps; i++) update(state, car, {}, .05 / steps);
      return { start, paused, end: pan() };
    };
    return {
      race: [0, 1].flatMap(view => [1, 3, 6].map(steps => sample(view, steps, 'racing'))),
      replay: sample(0, 3, 'replay'),
    };
  });
  for (const view of frames.race) {
    assert.ok(view.start > 0 && view.end < 0);
    assert.equal(view.start, view.paused);
    assert.ok(Math.abs(view.end - frames.race[0].end) < 1e-8);
  }
  assert.ok(frames.replay.end > 0);
});

test('A second camera selects its own detail without moving a tree or a spectator', async t => {
  const page = await openGame(t);
  const result = await page.evaluate(async () => {
    const THREE = await import('three');
    const { createScenery } = await import('./scenery.js');
    const scene = new THREE.Scene();
    const eye = new THREE.PerspectiveCamera(90, 1, .1, 1000);
    const reflection = eye.clone();
    reflection.position.x = 2;
    reflection.lookAt(0, 0, -10);
    reflection.updateMatrixWorld();
    const tree = new THREE.Matrix4().makeRotationY(.43).setPosition(0, 0, -10);
    const bounds = new THREE.Sphere(new THREE.Vector3(0, 1, -10), 2);
    const item = { matrix: tree, color: new THREE.Color(.5, .62, .45), height: 2, bounds };
    const geometry = new THREE.SphereGeometry();
    const material = new THREE.MeshBasicMaterial();
    const levels = [0, 1, 2].map(() => [{ geometry, material, name: 'Tree' }]);
    const plants = createScenery(scene, eye);
    plants.add([item], levels, [100, 50]);
    plants.install({ castShadow: false });
    const renderer = { getRenderTarget: () => null, domElement: { height: 1600 } };
    function draw(camera, target) {
      renderer.getRenderTarget = () => target;
      scene.onBeforeRender(renderer, scene, camera);
      const visible = scene.children.filter(part => part.visible);
      const transforms = visible.map(part => {
        const matrix = new THREE.Matrix4();
        part.getMatrixAt(0, matrix);
        return matrix.elements.every((v, i) => Math.abs(tree.elements[i] - v) < 1e-6);
      });
      return { counts: scene.children.map(part => part.count), fixed: transforms.every(Boolean) };
    }
    const main = draw(eye, null), small = draw(reflection, { height: 256 });
    const middle = draw(reflection, { height: 800 });
    reflection.rotateY(Math.PI);
    reflection.updateMatrixWorld();
    const behind = draw(reflection, { height: 800 });
    return { main, small, middle, behind, restored: draw(eye, null) };
  });
  assert.deepEqual(result.main, { counts: [1, 0, 0], fixed: true });
  assert.deepEqual(result.small, { counts: [0, 0, 1], fixed: true });
  assert.deepEqual(result.middle, { counts: [0, 1, 0], fixed: true });
  assert.deepEqual(result.behind.counts, [0, 0, 0]);
  assert.deepEqual(result.restored, result.main);
});

test('The main camera blends tree detail without a second shadow or a change in reflections', async t => {
  const page = await openGame(t);
  const result = await page.evaluate(async () => {
    const THREE = await import('three');
    const { createScenery } = await import('./scenery.js');
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(90, 1, .1, 100);
    const center = new THREE.Vector3(0, 0, -4);
    const item = {
      height: 2, bounds: new THREE.Sphere(center, 1),
      matrix: new THREE.Matrix4().setPosition(center), color: new THREE.Color(),
    };
    const level = name => [{
      name, geometry: new THREE.BufferGeometry(), material: new THREE.MeshBasicMaterial(), castShadow: true,
    }];
    const sun = new THREE.DirectionalLight();
    sun.position.set(0, 20, 1);
    sun.updateMatrixWorld();
    sun.castShadow = true;
    const grove = createScenery(scene, camera);
    grove.add([item], [level('near'), level('far')], [200], .2);
    grove.install(sun);
    function draw(eye, height) {
      scene.onBeforeRender({ getRenderTarget: () => ({ height }) }, scene, eye);
      const weights = scene.children.filter(m => m.visible && m.count)
        .map(m => m.geometry.attributes.detailCoverage.getX(0));
      const shadows = scene.children.filter(m => m.visible && m.castShadow).map(m => m.name);
      return { weights, shadows };
    }
    return [draw(camera, 900), draw(camera, 760), draw(camera, 680), draw(camera.clone(), 680), draw(camera, 600)];
  });
  assert.deepEqual(result, [
    { weights: [1], shadows: ['near'] },
    { weights: [-.25, .25], shadows: ['far'] },
    { weights: [-.75, .75], shadows: ['far'] },
    { weights: [1], shadows: [] },
    { weights: [1], shadows: ['far'] },
  ]);
});

test('An inverted reflection view selects one of the two headwear meshes', async t => {
  const page = await openGame(t);
  const levels = await page.evaluate(async () => {
    const THREE = await import('three');
    const { createScenery } = await import('./scenery.js');
    const scene = new THREE.Scene();
    const scenery = createScenery(scene, window.__racing.camera);
    const camera = new THREE.PerspectiveCamera(-90, 1, .1, 20);
    const center = new THREE.Vector3(0, 0, -4);
    const instance = {
      bounds: new THREE.Sphere(center, 1), height: 2,
      matrix: new THREE.Matrix4().setPosition(center), color: new THREE.Color(),
    };
    const part = name => [{ name, geometry: new THREE.BufferGeometry(), material: new THREE.MeshLambertMaterial() }];
    scenery.add([instance], [part('detail'), part('distant')], [275]);
    scenery.install({ castShadow: false });
    return [256, 2048].map(height => {
      scene.onBeforeRender({ getRenderTarget: () => ({ height }) }, scene, camera);
      return scene.children.filter(m => m.visible && m.count).map(m => m.name);
    });
  });
  assert.deepEqual(levels, [['distant'], ['detail']]);
});

test('A wall hides objects only inside its outline and a tree behind the camera still casts a shadow', async t => {
  const page = await openGame(t);
  const report = await page.evaluate(async () => {
    const THREE = await import('three');
    const { createScenery } = await import('./scenery.js');
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(90, 1, .1, 100);
    const model = { name: 'Tree', geometry: new THREE.SphereGeometry(), material: new THREE.MeshBasicMaterial(), castShadow: true };
    const placement = (x, z) => ({
      matrix: new THREE.Matrix4().makeTranslation(x, 0, z), color: new THREE.Color(), height: 2,
      bounds: new THREE.Sphere(new THREE.Vector3(x, 0, z), 1),
    });
    const trees = createScenery(scene, camera);
    trees.addWall(new THREE.Group(), 6, -3, 3, -10);
    trees.add([placement(0, -20), placement(6, -20), placement(0, -4), placement(0, 2)], [[model], [model], [model]], [900, 10]);
    const sun = new THREE.DirectionalLight();
    sun.position.set(0, 20, 1);
    sun.updateMatrixWorld();
    sun.castShadow = true;
    trees.install(sun);
    const renderer = { getRenderTarget: () => null, domElement: { height: 1200 }, shadowMap: { autoUpdate: true } };
    scene.onBeforeRender(renderer, scene, camera);
    const matrix = new THREE.Matrix4();
    const depths = mesh => Array.from({ length: mesh.count }, (_, i) => {
      mesh.getMatrixAt(i, matrix);
      return matrix.elements[14];
    });
    const visible = () => scene.children.filter(mesh => mesh.visible).flatMap(depths);
    const cameraPass = visible();
    const casters = scene.children.filter(mesh => mesh.visible && mesh.castShadow);
    const lightPass = casters.flatMap(mesh => {
      mesh.onBeforeShadow();
      const positions = depths(mesh);
      mesh.onAfterShadow();
      return positions;
    });
    const restored = visible();
    renderer.shadowMap.autoUpdate = false;
    scene.onBeforeRender(renderer, scene, camera);
    const cast = scene.children.some(mesh => mesh.visible && mesh.castShadow);
    return { cameraPass, lightPass, restored, staticPass: visible(), cast };
  });
  assert.deepEqual(report.cameraPass, [-4, -20]);
  assert.deepEqual(report.lightPass, [-4, 2]);
  assert.deepEqual(report.restored, report.cameraPass);
  assert.deepEqual(report.staticPass, [-20, -4]);
  assert.equal(report.cast, false);
});

test('Only a private shadow map can omit trees that cast away from the camera', async t => {
  const page = await openGame(t);
  const result = await page.evaluate(async () => {
    const THREE = await import('three');
    const { createScenery } = await import('./scenery.js');
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(90, 1, .1, 100);
    let photo = false, shared = false;
    const trees = createScenery(scene, camera, null, () => photo);
    const model = { name: 'Tree', geometry: new THREE.SphereGeometry(), material: new THREE.MeshBasicMaterial(), castShadow: true };
    const items = [-10, -7, 10].map(x => ({
      bounds: new THREE.Sphere(new THREE.Vector3(x, 0, -5), 1), height: 2,
      matrix: new THREE.Matrix4().makeTranslation(x, 0, -5), color: new THREE.Color(),
    }));
    trees.add(items, [[model], [model]], [200]);
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.position.set(30, 5, -5);
    sun.target.position.set(0, 0, -5);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    trees.install(sun, null, null, () => shared);
    const renderer = { getRenderTarget: () => null, domElement: { height: 900 }, shadowMap: { autoUpdate: true } };
    function draw() {
      scene.onBeforeRender(renderer, scene, camera);
      const mesh = scene.children.find(child => child.visible && child.castShadow);
      mesh.onBeforeShadow();
      const xs = Array.from({ length: mesh.count }, (_, i) => mesh.instanceMatrix.getComponent(i, 12));
      mesh.onAfterShadow();
      return xs;
    }
    const main = draw();
    shared = true;
    const mirror = draw();
    shared = false;
    photo = true;
    const capture = draw();
    photo = false;
    renderer.shadowMap = { autoUpdate: false, needsUpdate: true };
    return { main, mirror, capture, grid: draw() };
  });
  // The tree at -7 m stays in the margin for the shadow filter and branch motion.
  assert.deepEqual(result.main, [-7, 10]);
  for (const pass of [result.mirror, result.capture, result.grid]) assert.deepEqual(pass, [-10, -7, 10]);
});

test('The garage hides distant objects only in the main view and keeps the shadow pass intact', async t => {
  const page = await openGame(t);
  const result = await page.evaluate(async () => {
    const THREE = await import('three');
    const { createScenery } = await import('./scenery.js');
    const scene = new THREE.Scene(), eye = new THREE.PerspectiveCamera(90, 1, .1, 500);
    let photo = false;
    const scenery = createScenery(scene, eye, null, () => photo);
    const facade = { bottom: -3, top: 8, z: -40, clearance: 13 };
    scenery.addWall(new THREE.Group(), 20, -1, .25, -42, facade);
    const model = { geometry: new THREE.SphereGeometry(2), material: new THREE.MeshBasicMaterial(), castShadow: true };
    const items = [16, 31].map(y => ({
      matrix: new THREE.Matrix4().makeTranslation(0, y, -160), color: new THREE.Color(), height: 4,
      bounds: new THREE.Sphere(new THREE.Vector3(0, y, -160), 2),
    }));
    scenery.add(items, [[model]]);
    const sun = new THREE.DirectionalLight();
    sun.position.set(0, 16, -130);
    sun.target.position.set(0, 16, -160);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    scenery.install(sun);
    const mesh = scene.children[0], matrix = new THREE.Matrix4();
    const renderer = { getRenderTarget: () => null, domElement: { height: 1000 } };
    function draw(camera) {
      camera.updateMatrixWorld();
      scene.onBeforeRender(renderer, scene, camera);
      return Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, matrix);
        return matrix.elements[13];
      });
    }
    const main = draw(eye), mirror = draw(eye.clone());
    photo = true;
    const still = draw(eye);
    photo = false;
    sun.castShadow = true;
    const lit = draw(eye);
    mesh.onBeforeShadow();
    const shadowCount = mesh.count;
    mesh.onAfterShadow();
    return { main, mirror, still, lit, shadowCount };
  });
  assert.deepEqual(result, { main: [31], mirror: [16, 31], still: [16, 31], lit: [16, 31], shadowCount: 1 });
});

test('A hill hides the entire object only when the camera near plane is above ground', async t => {
  const page = await openGame(t);
  const result = await page.evaluate(async () => {
    const THREE = await import('three');
    const { terrainQueries } = await import('./circuit.js');
    const { createScenery } = await import('./scenery.js');
    const land = terrainQueries(window.__racing.T, 'ridge');
    const points = land.terrain.attributes.position;
    for (let i = 0; i < points.count; i++) {
      const z = points.getZ(i);
      points.setY(i, z <= -36 && z >= -90 ? 18 : 0);
    }
    const scene = new THREE.Scene(), eye = new THREE.PerspectiveCamera(90, 1, .1, 500);
    eye.position.y = 2;
    const scenery = createScenery(scene, eye, land.createHillTest());
    const model = { geometry: new THREE.SphereGeometry(2), material: new THREE.MeshBasicMaterial() };
    const items = [2, 65].map(y => ({
      matrix: new THREE.Matrix4().makeTranslation(0, y, -144), color: new THREE.Color(), height: 4,
      bounds: new THREE.Sphere(new THREE.Vector3(0, y, -144), 2),
    }));
    scenery.add(items, [[model]]);
    scenery.install({ castShadow: false });
    function draw(camera) {
      camera.updateMatrixWorld();
      scene.onBeforeRender({ getRenderTarget: () => null, domElement: { height: 1000 } }, scene, camera);
      const mesh = scene.children[0], matrix = new THREE.Matrix4();
      return Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, matrix);
        return matrix.elements[13];
      });
    }
    const main = draw(eye), mirror = draw(eye.clone());
    eye.position.y = .15;
    return { main, mirror, nearGround: draw(eye) };
  });
  assert.deepEqual(result, { main: [65], mirror: [2, 65], nearGround: [2, 65] });
});

test('The main view checks hills in the first quarter of a long sight line', async t => {
  const page = await openGame(t);
  const result = await page.evaluate(async () => {
    const THREE = await import('three');
    const { terrainQueries } = await import('./circuit.js');
    const land = terrainQueries(window.__racing.T, 'ridge');
    const points = land.terrain.attributes.position;
    for (let i = 0; i < points.count; i++) {
      const z = points.getZ(i);
      points.setY(i, z <= -30 && z >= -51 ? 18 : 0);
    }
    const hill = land.createHillTest(), eye = new THREE.Vector3(0, 2, 0);
    const tree = new THREE.Sphere(new THREE.Vector3(0, 2, -320), 2);
    return [hill.hides(eye, tree, true), hill.hides(eye, tree, false)];
  });
  assert.deepEqual(result, [true, false]);
});

test('The hill test checks a new sight line after a camera move', async t => {
  const page = await openGame(t);
  const result = await page.evaluate(async () => {
    const THREE = await import('three');
    const { terrainQueries } = await import('./circuit.js');
    const land = terrainQueries(window.__racing.T, 'ridge');
    const points = land.terrain.attributes.position;
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i), z = points.getZ(i);
      points.setY(i, x >= 3 && z <= -30 && z >= -51 ? 18 : 0);
    }
    const hill = land.createHillTest(), eye = new THREE.Vector3();
    const tree = new THREE.Sphere(new THREE.Vector3(1.5, 2, -320), 2);
    const clearAt = new Float64Array(3).fill(-Infinity);
    const hides = (x, y) => hill.hides(eye.set(x, y, 0), tree, true, clearAt, 0);
    const start = hides(-1.5, 2), anchor = clearAt[0];
    const nextCell = hides(1.5, 2), sameAnchor = clearAt[0] === anchor;
    const blocked = hides(4.5, 2), above = hides(4.5, 50), below = hides(4.5, 2);
    return { start, anchor, nextCell, sameAnchor, blocked, above, below };
  });
  assert.deepEqual(result, {
    start: false, anchor: -1.5, nextCell: false, sameAnchor: true, blocked: true, above: false, below: true,
  });
});

test('The sign posts and the fence brackets stay behind the collision rails', async t => {
  const page = await openGame(t);
  for (const track of ['ridge', 'michigan', 'monza', 'donington', 'spa']) {
    await page.locator(`[data-track="${track}"]`).click();
    await page.locator('#watchSim').click();
    await page.clock.runFor(80);
    const hits = await page.evaluate(async () => {
      const THREE = await import('three');
      const { scene, T } = window.__racing;
      // Include the two open pit gates and the rails that connect them.
      const rails = new Set();
      function include(x, y) {
        for (const segment of T.edges.nearbyRails({ x, y })) rails.add(segment);
      }
      for (const side of [-1, 1]) {
        for (const i of T.edges.samples[side]) {
          const offset = side * T.edges.wallAt(i, side);
          include(T.X[i] + offset * T.NX[i], T.Y[i] + offset * T.NY[i]);
        }
      }
      for (const { points } of T.pit?.boundaries ?? []) {
        for (const { x, y } of points) include(x, y);
      }
      // A ray from a point between closed rails has an odd number of crossings.
      function inside(x, y) {
        let odd = false;
        for (const { a, b } of rails) {
          if ((a.y > y) !== (b.y > y) && x < a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y)) odd = !odd;
        }
        return odd;
      }
      for (let i = 0; i < T.N; i++) if (!inside(T.X[i], T.Y[i])) throw Error('Open rail at ' + i);
      for (const row of T.pit?.rows ?? []) if (!inside(row.x, row.y)) throw Error('Open pit rail at ' + row.s);
      const failures = [];
      const point = new THREE.Vector3(), frame = new THREE.Matrix4();
      function check(mesh, matrix) {
        const { position } = mesh.geometry.attributes;
        for (let i = 0; i < position.count; i++) {
          point.fromBufferAttribute(position, i).applyMatrix4(matrix);
          // The top of the fence angles back over the road above the driver.
          if (point.y > T.edges.nearest(point.x, -point.z).h + 1.2) continue;
          if (inside(point.x, -point.z)) failures.push(point.toArray());
        }
      }
      const signal = scene.getObjectByName('Pit exit signal');
      if (signal) {
        signal.updateMatrixWorld(true);
        for (const part of signal.children) check(part, part.matrixWorld);
      }
      const signs = scene.getObjectByName('Circuit markers'), posts = scene.getObjectByName('Fence posts');
      const steel = signs.children.find(mesh => mesh.material.map?.name === 'rail');
      if (!steel || signs.children.length !== 2) throw Error('Check the sign faces and the steel mounts.');
      signs.updateMatrixWorld(true);
      for (const sign of signs.children) check(sign, sign.matrixWorld);
      for (let i = 0; i < posts.count; i++) {
        posts.getMatrixAt(i, frame);
        check(posts, frame);
      }
      return failures.slice(0, 3);
    });
    assert.deepEqual(hits, [], track);
    await page.locator('#exitReplay').click();
  }
});

test('The stands and the Michigan paddock use full bodies with depth in every view', async t => {
  const page = await openGame(t);
  for (const track of ['ridge', 'michigan', 'monza']) {
    await page.locator(`[data-track="${track}"]`).click();
    await page.locator('#watchSim').click();
    await page.clock.runFor(80);
    const details = await page.evaluate(() => {
      const { scene } = window.__racing;
      const people = scene.children.filter(part => part.name === 'Spectators');
      const seats = scene.children.filter(part => part.name === 'Grandstand seats');
      const fabric = scene.getObjectByName('Canopy fabric');
      const terrace = scene.getObjectByName('Parabolica terrace');
      const crew = scene.getObjectByName('Crew contact shadows');
      const validCrew = !crew || crew.children.every(({ geometry }) =>
        geometry.attributes.uv.array.every(value => value >= 0 && value <= 1));
      const trees = scene.children.filter(part => ['Pine boughs', 'Outer branches'].includes(part.name));
      function hasDepth(mesh) {
        const { geometry } = mesh;
        geometry.computeBoundingBox();
        const { min, max } = geometry.boundingBox;
        return mesh.isInstancedMesh && max.y - min.y > .44 && max.z - min.z > .09 &&
          max.x - min.x > .09 && geometry.index && geometry.attributes.normal && !!geometry.attributes.uv;
      }
      return {
        fullBodies: people.length > 0 && people.every(hasDepth),
        crowns: trees.length > 0 && trees.every(hasDepth),
        seats: seats.length > 0 && seats.every(mesh => mesh.isInstancedMesh),
        validCrew, terraceFlags: terrace?.children.filter(child => child.name === 'Team flag').length,
        gantry: !!scene.getObjectByName('Roggia fascia'),
        canopy: fabric && fabric.geometry.attributes.uv.count === fabric.geometry.attributes.position.count &&
          fabric.material.map.name,
      };
    });
    assert.deepEqual(details, { fullBodies: true, crowns: true, seats: true,
      validCrew: true, terraceFlags: track === 'monza' ? 3 : undefined, gantry: track === 'monza',
      canopy: track === 'michigan' ? 'canopy' : undefined });
    await page.locator('#exitReplay').click();
  }
});

test('The grass follows each view and the paint relief stays on the curb', async t => {
  const page = await loadGame(t);
  await page.locator('#watchSim').click();
  await page.clock.runFor(36);
  const result = await page.evaluate(async () => {
    const THREE = await import('three');
    const { scene, renderer, camera } = window.__racing;
    const grass = scene.getObjectByName('Grass');
    const paint = scene.getObjectByName('Curb').material.bumpMap;
    const pose = camera.quaternion.clone();
    function inspect() {
      renderer.render(scene, camera);
      const frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const tuft = new THREE.Sphere(new THREE.Vector3(), .24);
      const matrix = new THREE.Matrix4();
      let outside = 0;
      for (let i = 0; i < grass.count; i++) {
        grass.getMatrixAt(i, matrix);
        tuft.center.setFromMatrixPosition(matrix);
        if (!frustum.intersectsSphere(tuft) || tuft.center.distanceTo(camera.position) > 24) outside++;
      }
      return { count: grass.count, outside, last: tuft.center.toArray() };
    }
    const ahead = inspect();
    camera.rotateY(Math.PI);
    const behind = inspect();
    camera.quaternion.copy(pose);
    const restored = inspect();
    return { ahead, behind, restored, texture: paint.name, error: renderer.getContext().getError() };
  });
  assert.ok(result.ahead.count > 0 && result.behind.count > 0);
  assert.equal(result.ahead.outside + result.behind.outside, 0);
  assert.notDeepEqual(result.ahead.last, result.behind.last);
  assert.deepEqual(result.restored, result.ahead);
  assert.equal(result.texture, 'paint');
  assert.equal(result.error, 0);
});

test('A garage admits daylight through the doorway and keeps a clear space for the car', async t => {
  const page = await openGame(t);
  await page.locator('#watchSim').click();
  await page.clock.runFor(80);
  const result = await page.evaluate(() => {
    const group = window.__racing.scene.getObjectByName('Pit garages');
    const floor = group.getObjectByName('Garage floors');
    const { position, color } = floor.geometry.attributes;
    const front = [], back = [];
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getX(i) - 4) > 1) continue;
      if (position.getZ(i) > -.4) front.push(color.getY(i));
      if (position.getZ(i) < -7.2) back.push(color.getY(i));
    }
    const storage = group.getObjectByName('Tool cabinets');
    const storageOffsets = [];
    const matrix = storage.instanceMatrix.array;
    for (let i = 0; i < storage.count; i++) {
      const x = matrix[16 * i + 12], z = matrix[16 * i + 14];
      const bayCenter = 4 + 8 * Math.round((x - 4) / 8);
      if (z < 0) storageOffsets.push(Math.abs(x - bayCenter));
    }
    return { front, back, storageOffsets, lit: floor.material.vertexColors && floor.receiveShadow };
  });
  assert.ok(result.lit && result.front.length > 0 && result.back.length > 0);
  assert.ok(Math.min(...result.front) > Math.max(...result.back));
  assert.ok(result.storageOffsets.length > 0 && result.storageOffsets.every(offset => offset > 2 && offset < 3.35));
});

test('A paused replay keeps the flags and vegetation still through a camera change', async t => {
  const page = await openGame(t);
  await page.locator('#watchSim').click();
  await page.clock.runFor(200);
  const wind = () => page.evaluate(async () => {
    const { PerspectiveCamera, WebGLRenderTarget } = await import('three');
    const { scene, G, renderer } = window.__racing;
    const flag = scene.getObjectByName('Team flag');
    // The test omits GPU draws. Select the flag through a second view at the current replay time.
    const eye = new PerspectiveCamera(60, 1, .1, 20);
    flag.getWorldPosition(eye.position);
    eye.position.z += 7;
    eye.updateMatrixWorld();
    const previous = renderer.getRenderTarget(), target = new WebGLRenderTarget(64, 64);
    try {
      renderer.setRenderTarget(target);
      scene.onBeforeRender(renderer, scene, eye);
    } finally {
      renderer.setRenderTarget(previous);
      target.dispose();
    }
    const { geometry } = flag;
    const { position } = geometry.attributes;
    const row = geometry.parameters.widthSegments;
    let length = 0;
    for (let i = 1; i <= row; i++) {
      length += Math.hypot(position.getX(i) - position.getX(i - 1), position.getY(i) - position.getY(i - 1),
        position.getZ(i) - position.getZ(i - 1));
    }
    const times = ['Grass', 'Outer branches', 'Pine boughs'].map(name => {
      const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
      scene.getObjectByName(name).material.onBeforeCompile(shader);
      return shader.uniforms.windTime.value;
    });
    return { length, tip: position.getZ(row), times, time: G.t };
  });
  const initial = await wind();
  assert.ok(Math.abs(initial.length - 2.5) < .00001);
  assert.ok(initial.times.every(time => time === initial.time));
  await page.clock.runFor(250);
  await page.keyboard.press('p');
  await page.clock.runFor(64);
  const still = await wind();
  assert.notEqual(initial.tip, still.tip);
  assert.ok(still.time > initial.time && still.times.every(time => time === still.time));
  await page.keyboard.press('c');
  await page.clock.runFor(200);
  assert.deepEqual(await wind(), still);
});

test('Photo mode freezes the replay and restores the camera and exposure', async t => {
  const page = await openGame(t);
  const state = () => page.evaluate(() => {
    const { G, renderer } = window.__racing;
    return { time: G.t, camera: G.replayCam, exposure: renderer.toneMappingExposure };
  });
  await page.locator('#watchSim').click();
  await page.keyboard.press('c');
  await page.clock.runFor(150);
  const before = await state();
  await page.locator('#replayPhoto').click();
  await page.keyboard.press('ArrowUp');
  await page.locator('#previousSetting').click();
  assert.ok(await page.locator('#photoEV').isVisible());
  await page.locator('#photoEV').press('ArrowRight');
  await page.clock.runFor(300);
  assert.ok(await page.locator('#replayBar').isHidden());
  assert.ok((await state()).exposure > before.exposure);
  assert.ok((await page.evaluate(() => window.__racing.G.photo.elevation)) > .123);
  assert.equal((await state()).time, before.time);
  await page.keyboard.press('Escape');
  await page.clock.runFor(90);
  const after = await state();
  assert.equal(after.exposure, before.exposure);
  assert.equal(after.camera, before.camera);
  assert.ok(after.time > before.time);
  await page.keyboard.press('p');
  await page.keyboard.press('v');
  await page.locator('#closePhoto').click();
  await page.clock.runFor(120);
  assert.equal((await state()).time, after.time);
});

test('Pan changes the photo aim without moving the lens or the car', async t => {
  const page = await openGame(t);
  await page.locator('#watchSim').click();
  await page.clock.runFor(100);
  await page.keyboard.press('v');
  const state = async () => {
    await page.clock.runFor(40);
    return page.evaluate(() => {
      const { camera, car3, G } = window.__racing;
      const center = car3.g.position.clone();
      center.y += .6;
      return { lens: camera.position.toArray(), car: car3.g.position.toArray(),
        aim: center.project(camera).toArray(), time: G.t };
    });
  };
  const before = await state();
  await page.keyboard.press('Shift+ArrowUp');
  await page.locator('#panPhoto').click();
  await page.mouse.move(300, 180);
  await page.mouse.down();
  await page.mouse.move(370, 180);
  await page.mouse.up();
  const after = await state();
  assert.deepEqual(after.car, before.car);
  assert.deepEqual(after.lens, before.lens);
  assert.equal(after.time, before.time);
  assert.ok(after.aim[0] > .2 && after.aim[1] < -.09);
  await page.keyboard.press('r');
  assert.deepEqual(await state(), before);
});

test('A tracked photo moves the model and wheels without a change to the race state', async t => {
  const page = await openGame(t);
  await page.locator('#goBtn').click();
  await page.clock.runFor(100);
  const result = await page.evaluate(async () => {
    const { trackVehicle } = await import('./vehicle.js');
    const { G, car, car3 } = window.__racing;
    const start = car3.g.position.clone();
    const snapshot = () => [G.t, car.x, car.y, ...car.spin, ...car3.g.position.toArray(),
      ...car3.wheels.map(wheel => wheel.spin.rotation.z)];
    const before = snapshot();
    let shadows = 0;
    const tracking = trackVehicle(car3, { vx: 25, vy: 0, w: [100, 100, 80, 80] }, () => shadows++);
    tracking.pose(.004, 1 / 16000);
    const travel = car3.g.position.distanceTo(start);
    const angles = car3.wheels.map(wheel => wheel.spin.rotation.z);
    tracking.pose(0);
    return { before, after: snapshot(), travel, angles, shadows };
  });
  assert.ok(Math.abs(result.travel - .1) < 1e-10);
  assert.deepEqual(result.angles, [-.4, -.4, -.32, -.32]);
  assert.equal(result.shadows, 1);
  assert.deepEqual(result.after, result.before);
});

test('Photo mode stops offscreen and waits for space in the GPU queue', async t => {
  const page = await openGame(t);
  await page.evaluate(async () => {
    const { createPhotoMode } = await import('./photo.js');
    const { renderer } = window.__racing;
    const state = window.exposures = { visible: false, submitted: 0, blocked: false, samples: [] };
    const photo = createPhotoMode({
      renderer, wake() {}, onExit() {},
      isVisible: () => state.visible,
      gpuQueue: {
        full: () => state.blocked,
        submit() { state.submitted++; },
        reset() {},
      },
      optics: {
        canFocus: true,
        photograph(scene, sample) { state.samples.push(sample); },
        releasePhoto() {},
      },
    });
    state.restart = () => photo.develop({});
    photo.open('test.png');
    state.restart();
  });
  await page.clock.runFor(300);
  assert.equal(await page.evaluate(() => window.exposures.samples.length), 0);
  await page.evaluate(() => {
    const state = window.exposures;
    state.visible = state.blocked = true;
    state.restart();
  });
  await page.clock.runFor(300);
  assert.equal(await page.evaluate(() => window.exposures.samples.length), 0);
  await page.evaluate(() => { window.exposures.blocked = false; });
  await page.clock.runFor(300);
  assert.equal(await page.evaluate(() => window.exposures.submitted), 16);
  assert.deepEqual(await page.evaluate(() => window.exposures.samples), Array.from({ length: 16 }, (_, i) => i + 1));
});

test('A lower graphics level reuses the scene shaders and preserves the output color', async t => {
  const page = await loadGame(t);
  const sequence = await page.evaluate(async () => {
    const { createCameraEffects } = await import('./motion.js');
    const THREE = await import('three');
    const { renderer } = window.__racing;
    const gl = renderer.getContext();
    const camera = new THREE.PerspectiveCamera(55, 1, .1, 10);
    const scene = new THREE.Scene();
    const material = new THREE.MeshBasicMaterial({ color: 0xe6541a });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    panel.position.z = -1;
    scene.add(panel);
    let compilations = 0;
    material.onBeforeCompile = () => { compilations++; };
    const effects = createCameraEffects(renderer, camera, () => {});
    const sun = new THREE.DirectionalLight();
    effects.install(scene);
    renderer.setDrawingBufferSize(32, 32, 1);
    const results = [0, 1, 2, 0].map(level => {
      effects.update(level, 0, sun, 0);
      renderer.render(scene, camera);
      const pixel = new Uint8Array(4);
      gl.readPixels(16, 16, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return { compilations, focus: effects.canFocus, pixel: [...pixel], error: gl.getError() };
    });
    effects.release();
    effects.disposePasses();
    panel.geometry.dispose();
    material.dispose();
    return results;
  });
  assert.deepEqual(sequence.map(frame => frame.compilations), [1, 1, 1, 1]);
  assert.deepEqual(sequence.map(frame => frame.focus), [true, false, false, true]);
  for (const { pixel: [r, g, b, a], error } of sequence) {
    assert.equal(error, 0);
    assert.ok(r > g && g > b && a === 255);
  }
});

test('The lens keeps its resolved image and only the mip levels that it samples', async t => {
  const page = await loadGame(t);
  const result = await page.evaluate(async () => {
    const THREE = await import('three');
    const { createCameraEffects } = await import('./motion.js');
    const { renderer, camera } = window.__racing;
    const gl = renderer.getContext();
    const scene = new THREE.Scene();
    const effects = createCameraEffects(renderer, camera, () => {});
    effects.install(scene);
    renderer.setDrawingBufferSize(97, 65, 1);
    const discarded = [], screenClears = [], invalidate = gl.invalidateFramebuffer;
    const render = renderer.render;
    renderer.render = function (object, view) {
      if (object.isMesh && !renderer.getRenderTarget()) screenClears.push(renderer.autoClearDepth);
      return render.call(this, object, view);
    };
    gl.invalidateFramebuffer = function (target, attachments) {
      if (target === gl.DRAW_FRAMEBUFFER && attachments.includes(gl.COLOR_ATTACHMENT0)) {
        discarded.push(gl.getParameter(gl.SAMPLES));
      }
      return invalidate.call(this, target, attachments);
    };
    const set = renderer.setRenderTarget;
    let light, samples;
    renderer.setRenderTarget = function (target, ...args) {
      if (target?.texture.generateMipmaps) light = target.texture;
      if (target?.depthTexture) samples = target.samples;
      return set.call(this, target, ...args);
    };
    effects.update(0, 0, new THREE.DirectionalLight(), 0);
    try {
      renderer.render(scene, camera);
    } finally {
      gl.invalidateFramebuffer = invalidate;
      renderer.setRenderTarget = set;
      renderer.render = render;
    }
    renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(light).__webglTexture);
    const last = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL);
    renderer.state.unbindTexture();
    effects.release();
    effects.disposePasses();
    return { last, discarded, samples, screenClears, restored: renderer.autoClearDepth,
      direct: renderer.extensions.has('WEBGL_multisampled_render_to_texture'),
      error: gl.getError() };
  });
  assert.equal(result.error, 0);
  assert.equal(result.last, 4);
  assert.deepEqual(result.screenClears, [false]);
  assert.ok(result.restored);
  assert.deepEqual(result.discarded, result.samples && !result.direct ? [result.samples] : []);
});

test('A photo waits for a new frame after a canvas resize', async t => {
  const page = await openGame(t);
  const ready = await page.evaluate(async () => {
    const { createCameraEffects } = await import('./motion.js');
    const THREE = await import('three');
    const { renderer, camera } = window.__racing;
    const effects = createCameraEffects(renderer, camera, () => {});
    const scene = new THREE.Scene();
    effects.install(scene);
    effects.update(0, 0, new THREE.DirectionalLight(), 0);
    const prepare = () => {
      scene.onBeforeRender();
      renderer.setRenderTarget(null);
      return effects.canFocus;
    };
    renderer.setDrawingBufferSize(320, 180, 1);
    const first = prepare();
    renderer.setDrawingBufferSize(360, 180, 1);
    const pending = effects.canFocus;
    const resized = prepare();
    effects.release();
    return [first, pending, resized, effects.canFocus];
  });
  assert.deepEqual(ready, [true, false, true, false]);
});

test('Photo mode retries the complete exposure if graphics fail on the last sample', async t => {
  const page = await openGame(t);
  await page.evaluate(async () => {
    const { createPhotoMode } = await import('./photo.js');
    const state = window.exposure = { lost: false, samples: 0, saves: [] };
    const photo = createPhotoMode({
      renderer: {
        domElement: { width: 640, height: 360, toBlob() { state.saves.push(state.samples); } },
        getContext: () => ({ isContextLost: () => state.lost }),
      },
      wake() {}, onExit() {}, isVisible: () => !state.lost,
      gpuQueue: { full: () => false, submit() {}, reset() {} },
      optics: {
        canFocus: true,
        photograph() { state.lost = ++state.samples === 64; },
        releasePhoto() {},
      },
    });
    state.start = () => photo.develop({});
    photo.open('test.png');
    document.getElementById('savePhoto').click();
    state.start();
  });
  await page.clock.runFor(1200);
  assert.equal(await page.evaluate(() => window.exposure.samples), 64);
  assert.deepEqual(await page.evaluate(() => window.exposure.saves), []);
  await page.evaluate(() => {
    window.exposure.lost = false;
    window.exposure.start();
  });
  await page.clock.runFor(1200);
  assert.deepEqual(await page.evaluate(() => window.exposure.saves), [128]);
});

test('A grid photo returns to pause and keeps the driver settings', async t => {
  const page = await openGame(t);
  await page.keyboard.press('Enter');
  await page.clock.runFor(100);
  await page.keyboard.press('Escape');
  const original = await page.evaluate(() => window.__racing.prefs);
  await page.locator('#oPhoto').click();
  await page.clock.runFor(125);
  assert.ok(await page.locator('#photo').isVisible());
  assert.ok(await page.locator('#pause').isHidden());
  await page.keyboard.press('h');
  assert.ok(await page.locator('#savePhoto').isHidden());
  await page.mouse.click(320, 180);
  assert.ok(await page.locator('#savePhoto').isVisible());
  await page.keyboard.press('v');
  await page.clock.runFor(100);
  assert.ok(await page.locator('#pause').isVisible());
  assert.ok(await page.evaluate(() => window.__racing.G.paused));
  assert.deepEqual(await page.evaluate(() => window.__racing.prefs), original);
});

test('A long absence releases the shadow map and keeps the race on pause', async t => {
  const page = await openGame(t);
  await page.locator('#goBtn').click();
  await page.clock.runFor(6200);
  const start = await page.evaluate(async () => {
    const { WebGLRenderTarget } = await import('three');
    const { scene, G } = window.__racing;
    const sun = scene.getObjectByProperty('isDirectionalLight', true);
    sun.shadow.map = new WebGLRenderTarget(8, 8);
    return G.t;
  });
  const hide = hidden => page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  const hasShadow = () => page.evaluate(() =>
    !!window.__racing.scene.getObjectByProperty('isDirectionalLight', true).shadow.map);
  await hide(true);
  await page.clock.runFor(500);
  await hide(false);
  await page.clock.runFor(3500);
  assert.ok(await hasShadow());
  await hide(true);
  await page.clock.runFor(3500);
  assert.equal(await hasShadow(), false);
  await hide(false);
  await page.clock.runFor(100);
  assert.deepEqual(await page.evaluate(() => {
    const { paused, t } = window.__racing.G;
    return { paused, t };
  }), { paused: true, t: start });
});

test('A graphics reset pauses the race and waits for the driver to resume', async t => {
  const page = await openGame(t);
  await page.keyboard.press('Enter');
  await page.clock.runFor(6200);
  await page.keyboard.down('w');
  await page.clock.runFor(350);
  const state = () => page.evaluate(() => {
    const { G, car } = window.__racing;
    return { paused: G.paused, time: G.t, speed: car.vx };
  });
  const before = await state();
  assert.ok(before.speed > 0);
  await page.locator('#gl').evaluate(canvas => canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await page.clock.runFor(300);
  assert.deepEqual(await state(), { ...before, paused: true });
  assert.ok(await page.locator('#msg').isVisible());
  await page.locator('#gl').evaluate(canvas => canvas.dispatchEvent(new Event('webglcontextrestored')));
  await page.clock.runFor(100);
  assert.deepEqual(await state(), { ...before, paused: true });
  assert.ok(await page.locator('#msg').isHidden());
  await page.locator('#pResume').click();
  await page.clock.runFor(300);
  assert.ok((await state()).time > before.time);
  assert.equal(await page.evaluate(() => window.__racing.car.thr), 0);
  await page.keyboard.up('w');
});

test('A graphics reset releases each texture for tire effects once', async t => {
  const page = await loadGame(t);
  const released = await page.evaluate(() => {
    const { scene, renderer } = window.__racing;
    const rubber = scene.getObjectByName('Tire marks').material.uniforms.rubber.value;
    const noise = scene.getObjectByName('Tire smoke, dust and sparks').material.uniforms.turbulence.value;
    const counts = { marks: 0, smoke: 0 };
    rubber.addEventListener('dispose', () => counts.marks++);
    noise.addEventListener('dispose', () => counts.smoke++);
    renderer.domElement.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    return counts;
  });
  assert.deepEqual(released, { marks: 1, smoke: 1 });
});

test('A restored WebGL context can release the textures and buffers from the previous scene', async t => {
  const page = await loadGame(t);
  // A single instance uses the same morph data as a drive chain link.
  const calls = await page.evaluate(async () => {
    const THREE = await import('three');
    const { scene, camera, renderer } = window.__racing;
    const map = new THREE.CanvasTexture(document.createElement('canvas'));
    const geometry = new THREE.BoxGeometry();
    geometry.morphAttributes.position = [geometry.attributes.position.clone()];
    const object = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ map }), 1);
    object.setMorphAt(0, { morphTargetInfluences: [.75] });
    object.morphTexture.needsUpdate = true;
    object.position.z = -4;
    scene.add(object);
    renderer.render(scene, camera);
    return renderer.info.render.calls;
  });
  assert.equal(calls, 1);
  await page.evaluate(() => window.__racing.renderer.forceContextLoss());
  await page.locator('#msg').waitFor({ state: 'visible' });
  await page.evaluate(() => window.__racing.renderer.forceContextRestore());
  await page.locator('#msg').waitFor({ state: 'hidden' });
  const result = await page.evaluate(async () => {
    const { disposeGroup } = await import('./graphics.js');
    const { scene, camera, renderer } = window.__racing;
    renderer.render(scene, camera);
    const instance = { morphTargetInfluences: [0] };
    scene.children.find(part => part.isInstancedMesh).getMorphAt(0, instance);
    disposeGroup(scene);
    return { calls: renderer.info.render.calls, error: renderer.getContext().getError(), weight: instance.morphTargetInfluences[0] };
  });
  assert.deepEqual(result, { calls: 1, error: 0, weight: .75 });
});

test('The starting grid can draw on every available frame between light changes', async t => {
  const page = await openGame(t);
  await page.evaluate(() => {
    const { renderer, camera } = window.__racing;
    window.gridDraws = 0;
    renderer.render = (scene, view) => { if (view === camera) window.gridDraws++; };
  });
  await page.locator('#goBtn').click();
  await page.clock.runFor(48);
  await page.evaluate(() => { window.gridDraws = 0; });
  await page.clock.runFor(160);
  assert.deepEqual(await page.evaluate(() => [window.__racing.G.mode, window.gridDraws]), ['countdown', 10]);
});

test('The fixed grid reuses the car shadow until the car starts to move', async t => {
  const page = await openGame(t);
  await page.locator('#raceSetupBtn').click();
  await page.locator('[data-handling="damp"]').click();
  await page.locator('[data-lighting="floodlights"]').click();
  await page.locator('#setupDone').click();
  await page.evaluate(() => {
    const { renderer } = window.__racing;
    window.shadows = 0;
    renderer.render = scene => {
      if (renderer.getRenderTarget()?.texture.name !== 'Car shadow') return;
      if (scene !== window.__racing.car3.g || !scene.overrideMaterial?.isMeshDepthMaterial) {
        throw new Error('The shadow pass must draw only the car with the depth material.');
      }
      window.shadows++;
    };
  });
  await page.locator('#goBtn').click();
  await page.clock.runFor(500);
  const count = () => page.evaluate(() => window.shadows);
  const initial = await count();
  assert.ok(initial > 0);
  await page.clock.runFor(900);
  assert.equal(await count(), initial);
  await page.keyboard.down('w');
  await page.clock.runFor(5000);
  assert.ok(await count() > initial);
  assert.ok(await page.evaluate(() => window.__racing.car.vx > 0));
});

test('A busy GPU does not stop the pedals, simulation, or speed display', async t => {
  const page = await openGame(t);
  await page.locator('#goBtn').click();
  await page.clock.runFor(6200);
  assert.equal(await page.evaluate(() => window.__racing.G.mode), 'racing');
  await page.evaluate(() => {
    const { renderer, camera } = window.__racing;
    const gl = renderer.getContext();
    gl.clientWaitSync = () => gl.TIMEOUT_EXPIRED;
    renderer.render = (scene, view) => {
      if (view === camera) renderer.info.render.frame++;
    };
  });
  const state = () => page.evaluate(() => ({
    frames: window.__racing.renderer.info.render.frame, time: window.__racing.G.t,
    speed: Number(document.getElementById('spd').textContent),
    steering: window.__racing.car3.sw.userData.steering, dash: window.__racing.car3.dash.speed,
  }));
  await page.keyboard.down('ArrowUp');
  await page.clock.runFor(96);
  const busy = await state();
  // A resize and a camera change must not discard the outstanding GPU fences.
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await page.keyboard.press('c');
  await page.keyboard.press('c');
  await page.keyboard.press('c');
  await page.keyboard.down('ArrowLeft');
  await page.clock.runFor(384);
  const later = await state();
  assert.equal(busy.frames, 3);
  assert.equal(later.frames, busy.frames);
  assert.equal(await page.evaluate(() => window.__racing.G.camMode), 3);
  assert.equal(later.steering, busy.steering);
  assert.equal(later.dash, busy.dash);
  assert.ok(later.time - busy.time > .38 && later.speed > busy.speed);
  await page.evaluate(() => {
    const gl = window.__racing.renderer.getContext();
    gl.clientWaitSync = () => gl.ALREADY_SIGNALED;
  });
  await page.clock.runFor(32);
  const resumed = await state();
  assert.equal(resumed.frames, later.frames + 2);
  assert.notEqual(resumed.steering, busy.steering);
  assert.ok(resumed.dash > busy.dash);
});

test('An uncapped display does not poll a full GPU queue several times per millisecond', async t => {
  const page = await openGame(t);
  await page.locator('#goBtn').click();
  await page.clock.runFor(6200);
  await page.evaluate(() => {
    const { renderer, camera } = window.__racing;
    renderer.render = (scene, view) => {
      if (view === camera) renderer.info.render.frame++;
    };
    window.requestAnimationFrame = callback => {
      window.nextFrame = callback;
      return 1;
    };
  });
  await page.clock.runFor(16);
  const result = await page.evaluate(() => {
    const { renderer, G } = window.__racing;
    const gl = renderer.getContext();
    let polls = 0;
    gl.clientWaitSync = () => { polls++; return gl.TIMEOUT_EXPIRED; };
    const now = performance.now();
    for (const ms of [16, 32, 48]) window.nextFrame(now + ms);
    const time = G.t;
    polls = 0;
    for (const ms of [.25, .5, .75, 1, 16]) window.nextFrame(now + 48 + ms);
    return { polls, elapsed: G.t - time, submitted: renderer.info.render.frame };
  });
  assert.equal(result.submitted, 3);
  assert.equal(result.polls, 2);
  assert.ok(Math.abs(result.elapsed - .016) <= 1 / 240);
});

test('Ultra uses the native 4K buffer and the pause menu restores Auto', async t => {
  const page = await openGame(t, { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
  const size = () => page.locator('#gl').evaluate(canvas => [canvas.width, canvas.height]);
  await page.locator('#tGraphics').click();
  assert.deepEqual(await size(), [1, 1]);
  await page.reload();
  assert.equal(await page.locator('#tGraphics').getAttribute('aria-pressed'), 'true');
  await page.evaluate(() => { window.__racing.renderer.render = () => {}; });
  await page.keyboard.press('Enter');
  await page.clock.runFor(32);
  assert.deepEqual(await size(), [3840, 2160]);
  const shadow = () => page.evaluate(() => window.__racing.scene.children.find(light => light.isDirectionalLight).shadow.mapSize.x);
  assert.equal(await shadow(), 4096);
  await page.keyboard.press('Escape');
  await page.locator('#oGraphics').click();
  assert.equal(await page.locator('#oGraphics b').textContent(), 'Auto');
  assert.deepEqual(await size(), [3840, 2160]);
  await page.clock.runFor(32);
  assert.equal(await shadow(), 2048);
  await page.keyboard.press('u');
  assert.deepEqual(await size(), [3840, 2160]);
  await page.keyboard.press('q');
  assert.deepEqual(await size(), [1, 1]);
});

async function observeAudio(page) {
  await page.evaluate(() => {
    // Wait for the browser to complete each change to the audio context.
    window.AudioContext = class extends AudioContext {
      constructor(...args) { super(...args); window.gameAudio = this; }
      suspend() { window.audioChange = super.suspend(); return window.audioChange; }
      resume() { window.audioChange = super.resume(); return window.audioChange; }
    };
  });
  return () => page.evaluate(async () => {
    await window.audioChange;
    return window.gameAudio.state;
  });
}

test('A restart from pause restores sound', async t => {
  const page = await openGame(t);
  const audioState = await observeAudio(page);
  await page.keyboard.press('m');
  await page.keyboard.press('Enter');
  assert.equal(await audioState(), 'running');
  assert.equal(await page.evaluate(() => window.__racing.audioReady), true);
  await page.keyboard.press('Escape');
  assert.equal(await audioState(), 'suspended');
  await page.keyboard.press('r');
  assert.equal(await audioState(), 'running');
});

test('Replay stops idle audio and cancels the stop when playback resumes', async t => {
  const page = await openGame(t);
  const audioState = await observeAudio(page);
  await page.keyboard.press('m');
  await page.locator('#watchSim').click();
  await page.clock.runFor(400);
  assert.equal(await audioState(), 'running');
  await page.keyboard.press('p');
  await page.clock.runFor(400);
  assert.equal(await audioState(), 'suspended');
  await page.keyboard.press('p');
  await page.keyboard.press('v');
  await page.clock.runFor(80);
  await page.locator('#closePhoto').click();
  await page.clock.runFor(400);
  assert.equal(await audioState(), 'running');
  await page.locator('#exitReplay').click();
  await page.clock.runFor(400);
  assert.equal(await audioState(), 'suspended');
});

test('The outdoor recordings remain optional when the tracks cannot load', async t => {
  const page = await openGame(t);
  await page.route('**/*.mp3', route => route.fulfill({ status: 404 }));
  await page.keyboard.press('m');
  assert.equal(await page.evaluate(() => window.__racing.audioReady), false);
  assert.equal(await page.locator('#bMute').getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Enter');
  await page.clock.runFor(96);
  assert.equal(await page.evaluate(() => window.__racing.G.mode), 'countdown');
});

test('The cockpit shows short pedal presses at a constant speed', async t => {
  const page = await openGame(t);
  await page.locator('#goBtn').click();
  const readings = await page.evaluate(async () => {
    const { updateDash } = await import('./cockpit.js');
    const { car3 } = window.__racing;
    function read(timeMs, throttle, brake) {
      updateDash(car3, 40, 2800, { timeMs, throttle, brake });
      return [car3.dash.throttle, car3.dash.brake];
    }
    return [read(0, 0, 0), read(8, 1, 0), read(16, 0, 0), read(24, 0, 1), read(32, 0, 0)];
  });
  assert.deepEqual(readings, [[0, 0], [100, 0], [0, 0], [0, 100], [0, 0]]);
});

test('The chain sound follows the motor pinion and replay speed', async t => {
  const page = await openGame(t);
  const tones = await page.evaluate(async () => {
    const { vehicleSound } = await import('./sound.js');
    const { pinionTeeth } = await import('./transmission.js');
    const { car, T } = window.__racing;
    const frequencies = [];
    class TestAudio extends OfflineAudioContext {
      createOscillator() {
        const node = super.createOscillator();
        frequencies.push(node.frequency);
        return node;
      }
    }
    const context = new TestAudio(2, 24000, 24000);
    const sound = vehicleSound(context, context.destination);
    const update = (id, rate) => sound.update({ ...car, rpm: 4440, vx: 30, thr: 1 },
      'Driver', { x: 0, z: 0 }, T.L, 'simulation', { pinionTeeth: pinionTeeth(id), rate });
    update('sn3', 1);
    const paused = context.suspend(.5);
    const render = context.startRendering();
    await paused;
    const sn3 = frequencies.map(f => Math.round(f.value));
    update('sn5', .5);
    await context.resume();
    await render;
    return { sn3, sn5: frequencies.map(f => Math.round(f.value)) };
  });
  assert.ok(tones.sn3.includes(962));
  assert.ok(tones.sn5.includes(407));
});

test('The motor and tires produce stereo sound and fade after the run', async t => {
  const page = await openGame(t);
  const levels = await page.evaluate(async () => {
    const { vehicleSound } = await import('./sound.js');
    const rate = 24000;
    const context = new OfflineAudioContext(2, rate, rate);
    const sound = vehicleSound(context, context.destination);
    const { car, T } = window.__racing;
    sound.update({ ...car, vx: 30, vy: 0, rpm: 4000, thr: .72, brk: 0, ay: 12 }, 'Driver', { x: 0, z: 0 }, T.L);
    const paused = context.suspend(.5);
    const output = context.startRendering();
    await paused;
    sound.fade();
    await context.resume();
    const buffer = await output;
    const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
    let signal = 0, difference = 0, tail = 0;
    for (let i = 0; i < rate; i++) {
      signal = Math.max(signal, Math.abs(left[i]), Math.abs(right[i]));
      difference = Math.max(difference, Math.abs(left[i] - right[i]));
      if (i > rate * .9) tail = Math.max(tail, Math.abs(left[i]), Math.abs(right[i]));
    }
    return { signal, difference, tail };
  });
  assert.ok(levels.signal > .01 && levels.signal < 1);
  assert.ok(levels.difference > .01);
  assert.ok(levels.tail < .0001);
});

test('The start menu works when the browser blocks the Gamepad API', async t => {
  const page = await openGame(t);
  await page.addInitScript(() => {
    navigator.getGamepads = () => { throw new DOMException('Access denied', 'SecurityError'); };
  });
  await page.reload();
  assert.ok(await page.locator('#goBtn').isVisible());
  assert.ok(await page.locator('#tPadRow').isHidden());
  await page.evaluate(() => { window.__racing.renderer.render = () => {}; });
  await page.keyboard.press('Enter');
  await page.clock.runFor(80);
  assert.equal(await page.evaluate(() => window.__racing.G.mode), 'countdown');
});

test('An offscreen arcade ignores controller input until the driver releases the button', async t => {
  const page = await openGame(t);
  const pad = await connect(page, 'standard');
  const mode = () => page.evaluate(() => window.__racing.G.mode);
  await page.evaluate(() => { window.__racing.G.inView = false; });
  await pad.evaluate(p => { p.buttons[9].value = 1; });
  await page.clock.runFor(64);
  assert.equal(await mode(), 'title');
  await page.keyboard.press('Enter');
  assert.equal(await mode(), 'title');
  await page.evaluate(() => { window.__racing.G.inView = true; });
  await page.clock.runFor(64);
  assert.equal(await mode(), 'title');
  await pad.evaluate(p => { p.buttons[9].value = 0; });
  await page.clock.runFor(32);
  await pad.evaluate(p => { p.buttons[9].value = 1; });
  await page.clock.runFor(64);
  assert.equal(await mode(), 'countdown');
});

test('A standard gamepad selects a car, drives and pauses', async t => {
  const page = await openGame(t);
  const pad = await connect(page, 'standard');
  async function press(index) {
    await pad.evaluate((p, i) => { p.buttons[i].value = 1; }, index);
    await page.clock.runFor(64);
    await pad.evaluate((p, i) => { p.buttons[i].value = 0; }, index);
    await page.clock.runFor(32);
  }
  await page.locator('#raceSetupBtn').focus();
  await press(0);
  assert.equal(await page.evaluate(() => window.__racing.prefs.handling), 'simulation');
  await press(15);
  await press(0);
  assert.equal(await page.evaluate(() => window.__racing.prefs.handling), 'damp');
  await press(1);
  assert.ok(await page.locator('#raceSetup').isHidden());
  await page.locator('#trackPick button').last().focus();
  await press(13);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'goBtn');
  await press(14); // Skip the unavailable replay.
  assert.equal(await page.evaluate(() => document.activeElement.id), 'watchSim');
  await press(0);
  assert.equal(await page.evaluate(() => window.__racing.G.mode), 'replay');
  await press(3);
  assert.match(await page.locator('#touchCam').getAttribute('title'), /^Trackside/);
  await press(1);
  assert.ok(await page.locator('#title').isVisible());
  await page.locator('#watchSim').focus();
  await press(15);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'goBtn');
  await page.locator('[data-car="sn3"]').focus();
  await press(5); // Right bumper
  assert.equal(await page.evaluate(() => document.activeElement.dataset.car), 'sn4');
  await press(0); // Confirm the selected car.
  assert.equal(await page.evaluate(() => window.__racing.VP.id), 'sn4');
  await press(9); // Start
  await pad.evaluate(p => { p.buttons[7].value = 0.8; });
  await page.clock.runFor(6500);
  assert.ok(await page.evaluate(() => window.__racing.car.vx > 0));
  await pad.evaluate(p => { p.axes[0] = 0.5; });
  await page.clock.runFor(80);
  assert.ok(await page.evaluate(() => window.__racing.car.delta < 0));
  await press(9);
  assert.ok(await page.locator('#pause').isVisible());
  await press(1); // Back
  assert.ok(await page.locator('#pause').isHidden());
});

async function calibrateWheel(page) {
  const wheel = await connect(page, '');
  await page.locator('#tPad').click();
  await page.clock.runFor(32);
  // Hold each input for more than 600 ms. Release it for more than 300 ms.
  for (const [axis, full] of [[0, 0.2], [1, -1], [1, 1]]) {
    await wheel.evaluate((p, [i, value]) => { p.axes[i] = value; }, [axis, full]);
    await page.clock.runFor(704);
    await wheel.evaluate((p, i) => { p.axes[i] = 0; }, axis);
    await page.clock.runFor(384);
  }
  return wheel;
}

test('A failed wheel setup releases only the connection that the game opened', async t => {
  const page = await openGame(t);
  await page.evaluate(() => {
    const device = window.testWheel = {
      opened: false, collections: [], closed: 0,
      async open() { this.opened = true; },
      async close() { this.opened = false; this.closed++; },
    };
    Object.defineProperty(navigator, 'hid', { value: { requestDevice: async () => [device] } });
  });
  async function attempt() {
    await page.locator('#ffbBtn').evaluate(button => button.click());
    await page.locator('#ffbBtn:enabled').waitFor({ state: 'attached' });
    return page.evaluate(() => [window.testWheel.opened, window.testWheel.closed, !!window.__racing.FFB.dev]);
  }
  assert.deepEqual(await attempt(), [false, 1, false]);
  await page.evaluate(() => { window.testWheel.opened = true; });
  assert.deepEqual(await attempt(), [true, 1, false]);
});

test('A failed stop report still closes the wheel connection', async t => {
  const page = await openGame(t);
  await page.evaluate(() => {
    const { FFB } = window.__racing;
    window.wheelClosed = false;
    FFB.dev = {
      opened: true,
      async sendReport() { throw Error('Wheel unavailable'); },
      async close() { window.wheelClosed = true; },
    };
    FFB.r = { op: { reportId: 3, items: [] } };
    document.getElementById('ffbBtn').click();
  });
  await page.locator('#ffbBtn:enabled').waitFor({ state: 'attached' });
  const result = await page.evaluate(() => [window.wheelClosed, window.__racing.FFB.dev, window.__racing.FFB.err]);
  assert.deepEqual(result, [true, null, 'Wheel unavailable']);
});

test('Cancel wheel setup with a button down and start again at the steering step', async t => {
  const page = await openGame(t);
  const wheel = await calibrateWheel(page);
  await wheel.evaluate(p => { p.buttons[2].value = 1; });
  await page.clock.runFor(32);
  assert.ok(await page.evaluate(() => window.__racing.SU.waitRelease));
  await page.keyboard.press('Escape');
  await wheel.evaluate(p => { p.buttons[2].value = 0; });
  await page.clock.runFor(32);
  await page.locator('#tPad').click();
  await page.clock.runFor(32);
  assert.equal(await page.evaluate(() => window.__racing.SU.step), 0);
});

test('Wheel setup separates the throttle and brake on a shared axis', async t => {
  const page = await openGame(t);
  const wheel = await calibrateWheel(page);
  for (let i = 0; i < 5; i++) await page.locator('#suSkip').click();
  assert.match(await page.locator('#suCode').inputValue(), /^FEBWHEEL1:/);
  assert.match(await page.locator('#suCodeMsg').textContent(), /Saved in this browser/);
  await page.locator('#suDone').click();
  for (const pedal of [-1, 1]) {
    await wheel.evaluate((p, value) => { p.axes = [0.2, value]; }, pedal);
    await page.clock.runFor(32);
    const inputs = await page.evaluate(() => {
      const { steerDeg, thr, brake } = window.__racing.PAD;
      return { steerDeg, thr, brake };
    });
    assert.deepEqual(inputs, { steerDeg: -90, thr: pedal < 0 ? 1 : 0, brake: pedal > 0 ? 1 : 0 });
  }
});

test('Wheel setup offers a backup code when the browser cannot save the settings', async t => {
  const page = await openGame(t);
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, data) {
      if (key.endsWith('-pads')) throw new DOMException('Storage is full', 'QuotaExceededError');
      save.call(this, key, data);
    };
  });
  await calibrateWheel(page);
  for (let i = 0; i < 5; i++) await page.locator('#suSkip').click();
  const code = await page.locator('#suCode').inputValue();
  assert.match(code, /^FEBWHEEL1:/);
  const status = page.locator('#suCodeMsg');
  assert.match(await status.textContent(), /Copy the code.*could not save/i);
  await page.locator('#suLoad').click();
  assert.match(await status.textContent(), /Copy the code.*could not save/i);
  assert.equal(await page.evaluate(() => localStorage.getItem('nl-racing-ampere-v1-pads')), null);
});

test('A partial wheel code cannot replace a calibrated pedal', async t => {
  const page = await openGame(t);
  await calibrateWheel(page);
  for (let i = 0; i < 5; i++) await page.locator('#suSkip').click();
  const state = () => page.evaluate(() => ({
    stored: localStorage.getItem('nl-racing-ampere-v1-pads'),
    active: window.__racing.binds(),
  }));
  const calibrated = await state();
  const input = page.locator('#suCode');
  const code = await input.inputValue();
  const data = JSON.parse(Buffer.from(code.split(':')[1], 'base64'));
  data.b.brake.full = data.b.brake.rest;
  await input.fill('FEBWHEEL1:' + Buffer.from(JSON.stringify(data)).toString('base64'));
  await page.locator('#suLoad').click();
  assert.match(await page.locator('#suCodeMsg').textContent(), /Invalid setup code/);
  assert.deepEqual(await state(), calibrated);
});

test('Each suspension mount finds the same face in a short section of the full body', async t => {
  const page = await openGame(t);
  const results = await page.evaluate(async () => {
    const { Raycaster } = await import('three');
    const { applyCar, rebuildCar, CARS } = window.__racing;
    const intersect = Raycaster.prototype.intersectObject;
    const results = [];
    try {
      for (const id of Object.keys(CARS)) {
        const shells = new Set();
        let tests = 0, differences = 0;
        Raycaster.prototype.intersectObject = function (shell, recursive) {
          const local = intersect.call(this, shell, recursive);
          const geometry = shell.geometry;
          const { start, count } = geometry.drawRange;
          if (count >= geometry.index.count) return local;
          tests++;
          shells.add(geometry);
          geometry.setDrawRange(0, Infinity);
          const full = intersect.call(this, shell, recursive);
          geometry.setDrawRange(start, count);
          if (!local.length || local[0].faceIndex !== full[0].faceIndex) differences++;
          return local;
        };
        applyCar(id);
        rebuildCar();
        results.push({ id, tests, differences, restored: [...shells].every(g => g.drawRange.start === 0 && g.drawRange.count === Infinity) });
      }
    } finally {
      Raycaster.prototype.intersectObject = intersect;
    }
    return results;
  });
  for (const result of results) {
    assert.ok(result.tests > 0, result.id);
    assert.equal(result.differences, 0, result.id);
    assert.ok(result.restored, result.id);
  }
});

// Run npm install --no-save --package-lock=false playwright && npx playwright install chromium
// Run node --test tests/racing/game.test.mjs from the project root.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

test('Ridge time trial', async t => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://game.test') return route.abort();
    return route.fulfill({ path: 'public' + url.pathname });
  });
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto('http://game.test/games/racing/index.html', { timeout: 60_000 });
  assert.deepEqual(errors, []);
  const key = code => page.keyboard.press(code);
  await key('3');
  await key('Enter');
  await page.clock.runFor(16);
  const grid = await page.evaluate(() => {
    const { VP, G, renderer } = window.__racing;
    const draws = renderer.info.render.calls;
    // Keep the real physics and the HUD. Skip GPU work for the rest of the run.
    renderer.render = () => {};
    return { id: VP.id, mode: G.mode, draws };
  });
  assert.equal(grid.id, 'sn5');
  assert.equal(grid.mode, 'countdown');
  assert.ok(grid.draws > 0);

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
    assert.ok(Math.abs(camera.speed - camera.dash) < 2);
  });

  await t.test('Restart from the grid and save a ghost after three laps', async () => {
    await key('r');
    assert.equal(await page.evaluate(() => window.__racing.G.mode), 'countdown');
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
        replay: G.lapGhost?.d.length, times: store.tel?.t };
    });
    assert.equal(result.mode, 'results');
    assert.equal(result.laps.length, 3);
    assert.ok(result.laps.every(lap => lap.valid && lap.t > 40));
    assert.equal(result.best, Math.min(...result.laps.map(lap => lap.t)));
    assert.ok(Math.abs(result.samples - result.best / 0.05) < 2);
    assert.ok(result.replay > 0);
    assert.ok(result.times.every((t, i) => !i || t >= result.times[i - 1]));
    assert.ok(Math.abs(result.times.at(-1) - result.best) < 0.001);
    await key('Escape');
    await key('1');
    assert.equal(await page.evaluate(() => window.__racing.store.bestLap), null);
    await key('3');
    assert.equal(await page.evaluate(() => window.__racing.store.bestLap), result.best);
  });
  assert.deepEqual(errors, []);
});

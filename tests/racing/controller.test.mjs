import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import {
  assignButton, buttonName, cleanSettings, defaultSettings, isPlayStation, matchPreset,
  shapeBrake, shapeStick, shapeThrottle, stickLimit, stickSteer,
} from '../../public/games/racing/controller.js';
import { DELTA_MAX } from '../../public/games/racing/driveline.js';

const DUALSENSE = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';
const XBOX = 'Xbox 360 Controller (XInput STANDARD GAMEPAD)';

test('Saved settings keep valid values and replace damaged ones', () => {
  assert.deepEqual(cleanSettings(undefined), defaultSettings());
  const settings = cleanSettings({ sensitivity: 900, curve: 'x', deadzone: 12.4, buttons: { throttle: 0, brake: -1 } });
  assert.equal(settings.sensitivity, 160);
  assert.equal(settings.curve, 30);
  assert.equal(settings.deadzone, 12);
  assert.deepEqual([settings.buttons.throttle, settings.buttons.brake], [0, 6]);
  assert.equal(matchPreset(defaultSettings()), 'standard');
});

test('Deadzones, curves and brake strength shape the inputs', () => {
  const s = { ...defaultSettings(), deadzone: 10, outer: 10, curve: 0 };
  assert.equal(shapeStick(.09, s), 0);
  assert.ok(Math.abs(shapeStick(-.5, s) + .5) < 1e-9);
  assert.equal(shapeStick(.92, s), 1);
  assert.ok(shapeStick(.5, { ...s, curve: 100 }) < shapeStick(.5, s) / 2);
  assert.equal(shapeThrottle(.02, s), 0);
  assert.equal(shapeThrottle(1, s), 1);
  assert.equal(shapeBrake(1, { ...s, brakeStrength: 60 }), .6);
});

test('Speed sensitivity, slides and steering speed set the wheel angle', () => {
  const s = defaultSettings(), grip = .1;
  assert.equal(stickLimit(DELTA_MAX, s), DELTA_MAX);
  assert.ok(Math.abs(stickLimit(grip, s) - grip) < 1e-9);
  assert.equal(stickLimit(grip, { ...s, speed: 0 }), DELTA_MAX);
  assert.ok(stickLimit(grip, { ...s, sensitivity: 50 }) < .051);
  const instant = { ...s, response: 100 };
  assert.ok(Math.abs(stickSteer(0, 1, grip, .2, 0, instant, 1 / 240) - .3) < 1e-9);
  assert.ok(Math.abs(stickSteer(0, -1, grip, .2, 0, instant, 1 / 240) + .1) < 1e-9);
  // The extra lock goes away as the car turns back.
  assert.ok(Math.abs(stickSteer(0, 1, grip, .2, .5, instant, 1 / 240) - .2) < 1e-9);
  assert.ok(Math.abs(stickSteer(0, 1, grip, .2, 3, instant, 1 / 240) - .1) < 1e-9);
  let angle = 0, steps = 0;
  while (angle < grip - 1e-9) { angle = stickSteer(angle, 1, grip, 0, 0, s, 1 / 240); steps++; }
  assert.ok(steps > 24 && steps < 34); // 0.12 s
});

test('Assigning a used button swaps the two actions', () => {
  const { buttons } = defaultSettings();
  assignButton(buttons, 'throttle', 6);
  assert.deepEqual([buttons.throttle, buttons.brake], [6, 7]);
  assert.ok(isPlayStation(DUALSENSE) && !isPlayStation(XBOX));
  assert.deepEqual([buttonName(DUALSENSE, 7), buttonName(XBOX, 7), buttonName(DUALSENSE, 0)], ['R2', 'RT', '✕']);
});

let browser;
before(async () => { browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] }); });
after(() => browser?.close());

async function openGame(t, ids = [DUALSENSE], storage = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://game.test') return route.abort();
    return route.fulfill({ path: 'public' + url.pathname });
  });
  await page.addInitScript(([ids, storage]) => {
    window.pads = ids.map((id, index) => ({ id, index, mapping: 'standard', connected: true,
      axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ value: 0 })) }));
    navigator.getGamepads = () => window.pads;
    for (const key in storage) localStorage[key] ??= storage[key];
  }, [ids, storage]);
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto('http://game.test/games/racing/index.html', { timeout: 60_000 });
  await page.evaluate(() => {
    window.__racing.renderer.render = () => {};
    window.__racing.renderer.compile = () => new Set();
  });
  await page.clock.runFor(64);
  const set = (button, value, pad = 0) => page.evaluate(([b, v, p]) => { window.pads[p].buttons[b].value = v; }, [button, value, pad]);
  const press = async (button, pad = 0, ms = 48) => {
    await set(button, 1, pad);
    await page.clock.runFor(ms);
    await set(button, 0, pad);
    await page.clock.runFor(48);
  };
  const stick = (x, y = 0) => page.evaluate(([x, y]) => { window.pads[0].axes = [x, y, 0, 0]; }, [x, y]);
  const pad = () => page.evaluate(() => window.__racing.prefs.pad);
  return { page, set, press, stick, pad };
}

test('A controller alone can open, tune, save and close the settings', async t => {
  const { page, press, stick, pad } = await openGame(t);
  await page.locator('#tPad').focus();
  await press(0);
  assert.ok(await page.locator('#padSettings').isVisible());
  assert.equal(await page.locator('#padName').textContent(), 'DualSense Wireless Controller');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.preset), 'standard');
  await press(13);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'pad-sensitivity');
  await press(14);
  assert.equal((await pad()).sensitivity, 99);
  await press(14, 0, 1000); // Hold to repeat.
  const held = (await pad()).sensitivity;
  assert.ok(held < 92 && held > 75, String(held));
  // The stick moves the live view and leaves the menu alone.
  await stick(1, 1);
  await page.clock.runFor(200);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'pad-sensitivity');
  assert.equal((await pad()).sensitivity, held);
  assert.equal(await page.evaluate(() => document.getElementById('padSteer').style.width), '50%');
  await stick(0);
  await press(1);
  assert.ok(await page.locator('#padSettings').isHidden());
  await page.reload();
  assert.equal((await pad()).sensitivity, held);
});

test('Buttons can be assigned, including one that the menus use', async t => {
  const { page, set, press, pad } = await openGame(t);
  await page.locator('#tPad').click();
  await page.locator('[data-action=throttle]').focus();
  await press(0); // Start the assignment.
  assert.match(await page.locator('[data-action=throttle]').textContent(), /Press a button/);
  await press(0); // Assign Cross.
  assert.match(await page.locator('[data-action=throttle]').textContent(), /✕/);
  await page.locator('[data-action=start]').focus();
  await press(0);
  await page.keyboard.press('Escape'); // Cancel the assignment only.
  assert.ok(await page.locator('#padSettings').isVisible());
  await press(1);
  assert.deepEqual([(await pad()).buttons.throttle, (await pad()).buttons.start], [0, 9]);
  await press(9);
  await set(0, 1);
  await page.clock.runFor(6500);
  assert.ok(await page.evaluate(() => window.__racing.car.vx > 0 && !window.__racing.G.paused));
});

test('Pause uses its assigned menu button once', async t => {
  const buttons = { throttle: 7, brake: 6, start: 0, restart: 8, cam: 3, line: 2 };
  const { page, press } = await openGame(t, [DUALSENSE], { 'nl-racing-ampere-v1-prefs': JSON.stringify({ pad: { buttons } }) });
  await page.keyboard.press('Enter');
  await page.clock.runFor(6500);
  await press(0);
  assert.ok(await page.locator('#pause').isVisible());
  await press(0);
  assert.ok(await page.locator('#pause').isHidden());
});

test('Full stick stays near the grip limit at speed and settings apply from the pause menu', async t => {
  const { page, press, stick } = await openGame(t);
  const angle = () => page.evaluate(() => {
    const { inputs, car, G, keyLock, T, readPad } = window.__racing;
    G.mode = 'racing';
    Object.assign(car, { vx: 28, vy: 0 });
    readPad(window.pads[0]);
    let delta;
    for (let i = 0; i < 120; i++) delta = inputs(1 / 240).delta;
    return { delta: Math.abs(delta), grip: keyLock(28) };
  });
  await stick(1);
  const standard = await angle();
  assert.ok(Math.abs(standard.delta - standard.grip) < 1e-6);
  assert.ok(standard.delta < .16);
  await stick(0);
  await page.evaluate(() => { window.__racing.G.mode = 'title'; });
  await page.keyboard.press('Enter');
  await page.clock.runFor(6500);
  await press(9);
  await page.locator('#oPad').click();
  await page.locator('[data-preset=smooth]').click();
  await page.locator('#padSettings .go').click();
  assert.ok(await page.locator('#pause').isVisible());
  await stick(1);
  const smooth = await angle();
  assert.ok(Math.abs(smooth.delta - .8 * standard.delta) < 1e-6);
});

test('An old wheel setup does not turn a PlayStation controller into a wheel', async t => {
  const bind = { steer: { t: 'a', i: 0, rest: 0, full: 1 }, thr: { t: 'b', i: 7, rest: 0, full: 1 }, brake: { t: 'b', i: 6, rest: 0, full: 1 } };
  const { page } = await openGame(t, [DUALSENSE], { 'nl-racing-ampere-v1-pads': JSON.stringify({ [DUALSENSE]: bind }) });
  assert.equal(await page.evaluate(() => window.__racing.PAD.kind), 'pad');
  assert.equal(await page.locator('#tPad').getAttribute('aria-label'), 'Controller settings');
});

test('The last device to press a button drives', async t => {
  const { page, press } = await openGame(t, [DUALSENSE, 'Test wheel'], {
    'nl-racing-ampere-v1-pads': JSON.stringify({ 'Test wheel': { steer: { t: 'a', i: 0, rest: 0, full: 1 } } }),
  });
  const kind = () => page.evaluate(() => window.__racing.PAD.kind);
  assert.equal(await kind(), 'wheel');
  await press(10, 0);
  assert.equal(await kind(), 'pad');
  await press(10, 1);
  assert.equal(await kind(), 'wheel');
});

test('A brake held through a spin stops the car, and a second press selects reverse', async t => {
  const { page } = await openGame(t);
  const results = await page.evaluate(() => {
    const { inputs, car, G, readPad, physStep, placeCar, syncWheels, prefs } = window.__racing;
    const pad = window.pads[0];
    const drive = (seconds, brake) => {
      pad.buttons[6].value = brake;
      readPad(pad);
      let reversed = false;
      for (let i = 0; i < seconds * 240; i++) {
        physStep(1 / 240, inputs(1 / 240), true);
        reversed ||= car.rev;
      }
      return { reversed, speed: Math.hypot(car.vx, car.vy), vx: car.vx };
    };
    return ['original', 'simulation', 'damp'].map(handling => {
      prefs.handling = handling;
      placeCar(0, 0);
      G.mode = 'racing';
      drive(.1, 0);
      Object.assign(car, { vx: 3, vy: 12, r: -2.5 });
      syncWheels();
      const held = drive(4, 1);
      drive(.1, 0);
      return { held, again: drive(1.5, 1) };
    });
  });
  for (const { held, again } of results) {
    assert.equal(held.reversed, false);
    assert.ok(held.speed < .1, String(held.speed));
    assert.ok(again.reversed && again.vx < -1);
  }
});

test('Late and heavy counter-steer still catches most slides', async t => {
  const { page } = await openGame(t);
  const caught = await page.evaluate(() => {
    const { inputs, car, G, readPad, physStep, placeCar, syncWheels, prefs } = window.__racing;
    const pad = window.pads[0];
    let caught = 0, total = 0;
    G.mode = 'racing';
    for (prefs.handling of ['original', 'damp']) for (const speed of [10, 16, 24]) for (const slide of [.15, .3, .5]) for (const yaw of [.6, 1.5]) {
      placeCar(0, 0);
      pad.axes[0] = 0;
      readPad(pad);
      inputs(1);
      Object.assign(car, { vx: speed * Math.cos(slide), vy: speed * Math.sin(slide), r: -yaw });
      syncWheels();
      const seen = [];
      let spun = false;
      for (let i = 0; i < 720 && !spun; i++) {
        const angle = Math.atan2(car.vy, car.vx);
        spun = Math.abs(angle) > 1.4 && Math.hypot(car.vx, car.vy) > 1;
        seen.push(angle);
        // Full stick toward the slide, 0.2 s late.
        const past = seen[i - 48] ?? 0;
        pad.axes[0] = Math.abs(past) > .08 ? -Math.sign(past) : 0;
        readPad(pad);
        physStep(1 / 240, inputs(1 / 240), true);
      }
      total++;
      if (!spun) caught++;
    }
    return caught / total;
  });
  assert.ok(caught > .8, String(caught));
});

test('Each direction moves to the control in that direction', async t => {
  const { page, press, stick } = await openGame(t);
  const active = () => page.evaluate(() => {
    const el = document.activeElement;
    return el.id || el.dataset.car || el.dataset.track || el.dataset.handling || el.dataset.layout || el.dataset.lighting;
  });
  const go = async directions => {
    const path = [];
    for (const direction of directions) {
      await press({ u: 12, d: 13, l: 14, r: 15 }[direction]);
      path.push(await active());
    }
    return path;
  };
  // The first press shows the selected car. Down and up keep the column.
  assert.deepEqual(await go('drl'), ['sn3', 'sn4', 'sn3']);
  assert.deepEqual(await go('drrrrrd'), ['ridge', 'michigan', 'spa', 'monza', 'donington', 'donington', 'goBtn']);
  assert.deepEqual(await go('uu'), ['donington', 'sn5']);
  // A diagonal push moves once.
  await page.locator('[data-track=spa]').focus();
  await stick(.9, .7);
  await page.clock.runFor(100);
  assert.equal(await active(), 'monza');
  await stick(0);
  await page.clock.runFor(50);
  // The race setup has rows of three, two and four choices.
  await page.locator('#raceSetupBtn').click();
  await page.locator('[data-handling=original]').focus();
  assert.deepEqual(await go('dddu'), ['legacy', 'floodlights', 'setupAid', 'floodlights']);
  await page.keyboard.press('Escape');
  // Each setting has its own row, so down always reaches the next one.
  await page.locator('#tPad').click();
  await page.locator('#pad-sensitivity').focus();
  assert.deepEqual(await go('ddu'), ['pad-speed', 'pad-curve', 'pad-speed']);
});

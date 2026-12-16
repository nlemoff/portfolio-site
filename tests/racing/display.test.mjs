import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAutoResolution, frameQueue, sceneSamples } from '../../public/games/racing/display.js';

test('A slow display alone does not lower the resolution', () => {
  const resolution = createAutoResolution();
  for (let frame = 0; frame < 180; frame++) {
    assert.equal(resolution.sample(1000 / 30, 4, false), false);
  }
  assert.equal(resolution.current.scale, 1);
});

test('Sustained CPU load reduces resolution before effects and recovery takes four seconds', () => {
  const resolution = createAutoResolution();
  for (let frame = 0; frame < 80; frame++) resolution.sample(25, 22, false);
  assert.deepEqual(resolution.current, { scale: .7, shadow: 2048, quality: 0 });
  for (let frame = 0; frame < 399; frame++) resolution.sample(10, 3, false);
  assert.equal(resolution.current.scale, .7);
  assert.equal(resolution.sample(10, 3, false), true);
  assert.equal(resolution.current.scale, .85);
});

test('Repeated GPU stalls reduce resolution even if the CPU is fast', () => {
  const resolution = createAutoResolution();
  for (let frame = 0; frame < 100; frame++) resolution.sample(10, 2, frame % 3 !== 0);
  assert.equal(resolution.current.scale, .85);
  resolution.reset();
  assert.equal(resolution.current.scale, 1);
});

test('The HDR buffers use the sample counts common to both attachments', () => {
  const choose = (color, depth) => sceneSamples({
    RENDERBUFFER: 1, RGBA16F: 2, DEPTH_COMPONENT24: 3,
    getInternalformatParameter(target, format) {
      assert.equal(target, 1);
      return Int32Array.from(format === 2 ? color : depth);
    },
  });
  const common = choose([8, 4, 2], [4, 2]);
  assert.equal(common(2732, 1537), 4);
  const floodlit = { lighting: 'floodlights', handling: 'damp' };
  assert.equal(common(2732, 1537, floodlit), 4);
  assert.equal(common(3840, 2160, floodlit), 2);
  assert.equal(common(3840, 2160, { ...floodlit, lighting: 'overcast' }), 4);
  assert.equal(common(3840, 2160, { ...floodlit, handling: 'simulation' }), 4);
  assert.equal(choose([4, 2], [4])(3840, 2160), 4);
  assert.equal(choose([4, 2], [2])(1920, 1080), 2);
  assert.equal(choose([2], [4])(1920, 1080), 0);
  assert.equal(choose([], [])(3840, 2160), 0);
});

test('A long draw cannot build a queue of obsolete steering positions', () => {
  let complete = 0, submitted = 0;
  const freed = [];
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, TIMEOUT_EXPIRED: 2, ALREADY_SIGNALED: 3,
    fenceSync() { return ++submitted; },
    clientWaitSync(sync, flags, nanoseconds) {
      assert.equal(flags, 0);
      assert.equal(nanoseconds, 0);
      return sync <= complete ? this.ALREADY_SIGNALED : this.TIMEOUT_EXPIRED;
    },
    deleteSync(sync) { freed.push(sync); },
  };
  const queue = frameQueue(gl);
  for (let i = 0; i < 3; i++) {
    assert.equal(queue.full(), false);
    queue.submit();
  }
  assert.equal(queue.full(), true);
  complete = 1;
  assert.equal(queue.full(), false);
  queue.submit();
  assert.equal(queue.full(), true);
  complete = 3;
  assert.equal(queue.full(), false);
  assert.deepEqual(freed, [1, 2, 3]);
  queue.reset();
  assert.deepEqual(freed, [1, 2, 3, 4]);
  assert.equal(queue.full(), false);
});

test('One slow section leaves the full resolution available for the next corner', () => {
  const resolution = createAutoResolution();
  function sampleSecond(skipped) {
    for (let i = 0; i < 60; i++) resolution.sample(16.67, 2, skipped && i % 5 === 0);
    return resolution.current.scale;
  }
  assert.equal(sampleSecond(true), 1);
  assert.equal(sampleSecond(false), 1);
  assert.equal(sampleSecond(true), 1);
  assert.equal(sampleSecond(true), .85);
  resolution.reset();
  assert.equal(sampleSecond(true), 1);
});

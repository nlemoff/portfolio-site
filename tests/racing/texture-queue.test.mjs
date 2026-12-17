import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { DefaultLoadingManager, FileLoader, ImageLoader, Texture } from '../../public/games/vendor/three.module.min.js';
import { loadSurfaces } from '../../public/games/racing/graphics.js';
import { textureQueue } from '../../public/games/racing/texture-queue.js';

test('The offline page sends embedded images to the decoder and uses image tags for local paths', t => {
  const original = { location: globalThis.location, document: globalThis.document, createImageBitmap: globalThis.createImageBitmap };
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  globalThis.location = { protocol: 'file:' };
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) };
  globalThis.createImageBitmap = () => assert.fail('The menu is hidden.');
  const blobs = [], images = [];
  t.mock.method(DefaultLoadingManager, 'resolveURL', url => url.endsWith('/grass.webp') ? 'data:image/webp;base64,AA==' : url);
  t.mock.method(FileLoader.prototype, 'load', url => blobs.push(url));
  t.mock.method(ImageLoader.prototype, 'load', url => images.push(url));
  const renderer = { capabilities: { getMaxAnisotropy: () => 1 } };
  loadSurfaces(renderer, () => {}, 'ridge', 'circuit');
  assert.ok(images.includes('./assets/asphalt.webp'));
  assert.deepEqual(blobs, ['./assets/grass.webp']);
});

function decoder(t) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'createImageBitmap', original);
    else delete globalThis.createImageBitmap;
  });
  const jobs = [], uploads = [], released = [];
  globalThis.createImageBitmap = (source, options) => {
    const { resolve, reject, promise } = Promise.withResolvers();
    jobs.push({ source, options, reject, complete() { resolve({ source, close() { released.push(source); } }); } });
    return promise;
  };
  const renderer = {
    capabilities: { maxTextureSize: 4096 },
    getContext: () => ({ isContextLost: () => false }),
    initTexture(texture) {
      uploads.push(texture.image.source);
      texture.onUpdate(texture);
    },
  };
  const queue = textureQueue(renderer);
  function add(name) {
    const texture = new Texture({ alt: name });
    queue.queue(texture, name);
    return texture;
  }
  return { queue, jobs, uploads, released, add, renderer };
}

test('The texture queue limits concurrent decodes and keeps the original images for a GPU reset', async t => {
  const { queue, jobs, uploads, released, add } = decoder(t);
  const sources = ['asphalt', 'grass', 'field', 'rail', 'alpine'];
  const textures = sources.map(add);
  assert.equal(jobs.length, 0);
  queue.setVisible(true);
  assert.equal(jobs.length, 4);
  assert.equal(jobs[0].options.imageOrientation, 'flipY');
  jobs[0].complete();
  await settle();
  assert.equal(jobs.length, 5);
  for (const job of jobs.slice(1)) job.complete();
  await settle();
  assert.deepEqual(uploads, sources);
  assert.deepEqual(released, sources);
  assert.deepEqual(textures.map(texture => texture.image.alt), sources);
  assert.ok(textures.every(texture => texture.onUpdate === null));
  assert.equal(queue.decoding, 0);
});

test('An oversized panorama uses the normal image path so Three.js flips it only once', t => {
  const { queue, jobs } = decoder(t);
  const map = new Texture({ width: 8192, height: 768 });
  queue.setVisible(true);
  queue.queue(map, 'cascades');
  assert.equal(jobs.length, 0);
  assert.equal(map.onUpdate, null);
  assert.equal(map.flipY, true);
});

test('The next free decoder takes a large atlas first and keeps the order of the other maps', async t => {
  const { queue, jobs, uploads, add } = decoder(t);
  queue.setVisible(true);
  for (const name of ['bark', 'grass', 'stone', 'sky', 'paint', 'rubber']) add(name);
  queue.queue(new Texture({ width: 3840, height: 3072 }), 'visitors');
  assert.equal(jobs.length, 4);
  for (const job of jobs) {
    job.complete();
    await settle();
  }
  assert.deepEqual(uploads, ['bark', 'grass', 'stone', 'sky', 'visitors', 'paint', 'rubber']);
  assert.equal(queue.decoding, 0);
});

test('A change of circuit or an early draw cancels the corresponding upload', async t => {
  const { queue, jobs, uploads, released, add } = decoder(t);
  queue.setVisible(true);
  const previous = add('alpine'), drawn = add('grass');
  previous.dispose();
  drawn.onUpdate(drawn);
  for (const job of jobs) job.complete();
  await settle();
  assert.deepEqual(released, ['alpine', 'grass']);
  assert.deepEqual(uploads, []);
  assert.equal(queue.decoding, 0);
});

test('A hidden game releases the temporary bitmap and resumes the upload when visible', async t => {
  const { queue, jobs, uploads, released, add } = decoder(t);
  queue.setVisible(true);
  add('asphalt');
  queue.setVisible(false);
  jobs[0].complete();
  await settle();
  assert.deepEqual(uploads, []);
  assert.deepEqual(released, ['asphalt']);
  queue.setVisible(true);
  jobs[1].complete();
  await settle();
  assert.deepEqual(uploads, ['asphalt']);
  assert.equal(queue.decoding, 0);
});

test('A failed GPU upload releases the bitmap and permits a normal draw', async t => {
  const { queue, jobs, released, add, renderer } = decoder(t);
  const warning = t.mock.method(console, 'warn', () => {});
  const error = new Error('GPU upload failed');
  renderer.initTexture = () => { throw error; };
  queue.setVisible(true);
  const map = add('rail');
  jobs[0].complete();
  await settle();
  assert.equal(warning.mock.calls[0].arguments[1], error);
  assert.deepEqual(released, ['rail']);
  assert.equal(map.image.alt, 'rail');
  assert.equal(map.onUpdate, null);
  assert.equal(queue.decoding, 0);
});

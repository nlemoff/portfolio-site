import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from '../../public/games/vendor/three.module.min.js';
import { roggia } from '../../public/games/racing/roggia.js';

function gantry(t) {
  const group = new THREE.Group(), bounds = [], labels = [];
  const context = {
    save() {}, restore() {}, transform() {}, scale() {}, fillRect() {}, strokeText() {},
    createLinearGradient() { return { addColorStop() {} }; },
    fillText(text) { labels.push(text); },
  };
  const original = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  });
  function box(color, center, size, angles = [0, 0, 0]) {
    const matrix = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...angles));
    matrix.setPosition(...center);
    bounds.push(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...size)).applyMatrix4(matrix));
  }
  function beam(color, a, b, width) {
    const ends = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    bounds.push(new THREE.Box3().setFromPoints(ends).expandByScalar(width * Math.SQRT1_2));
  }
  const ground = (x, z) => .07 * x + .035 * z - 1.5;
  roggia({ group, box, beam, ground });
  group.updateMatrixWorld();
  return { group, bounds, ground, labels };
}

test('The Roggia span clears the road and both fences on uneven ground', t => {
  const { group, bounds, ground } = gantry(t);
  const opening = new THREE.Box3(new THREE.Vector3(-5, -4, -15.5), new THREE.Vector3(5, 5.5, 15.5));
  for (const part of bounds) assert.ok(!part.intersectsBox(opening));
  for (const side of [-1, 1]) {
    const z = side * 17.1;
    const foot = new THREE.Vector3(0, ground(0, z), z);
    assert.ok(bounds.some(part => part.containsPoint(foot)));
  }
  for (const mesh of group.children) {
    const positions = mesh.geometry.attributes.position;
    const point = new THREE.Vector3();
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      assert.ok(Math.abs(point.x) < 5 && Math.abs(point.z) < 21);
      assert.ok(!opening.containsPoint(point));
    }
  }
});

test('The Roggia panel faces the approach and reads from left to right', t => {
  const { group, labels } = gantry(t);
  assert.deepEqual(labels, ['ROGGIA']);
  function read(z) {
    const ray = new THREE.Raycaster(new THREE.Vector3(-30, 7.4, z), new THREE.Vector3(1, 0, 0));
    return ray.intersectObject(group.getObjectByName('Roggia fascia'))[0].uv.x;
  }
  assert.ok(read(-4) < .3 && read(4) > .7);
});

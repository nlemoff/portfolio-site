import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from '../../public/games/vendor/three.module.min.js';
import { buildSpeedway } from '../../public/games/racing/speedway.js';

function speedway() {
  const scene = new THREE.Scene(), clearings = [];
  buildSpeedway({ scene, land: { groundHeight: (x, y) => .3 * Math.sin(x / 174) + y / 500 } }, clearings);
  return { scene, occupied: (x, z, radius) => clearings.some(inside => inside(x, -z, radius)) };
}

test('The speedway keeps tree crowns off both decks and leaves the infield clear', () => {
  const { scene, occupied } = speedway();
  const point = new THREE.Vector3(), transform = new THREE.Matrix4();
  let parts = 0;
  scene.traverse(mesh => {
    if (!mesh.isInstancedMesh) return;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, transform);
      const { position } = mesh.geometry.attributes;
      for (let vertex = 0; vertex < position.count; vertex++) {
        point.fromBufferAttribute(position, vertex).applyMatrix4(transform);
        assert.ok(occupied(point.x, point.z, 0), 'A tree can grow inside the grandstand');
      }
      parts++;
    }
  });
  assert.ok(parts > 0);
  for (const [x, z] of [[-236, -14], [235, 19], [271.5, 0], [219, -54], [-66, -57]]) {
    assert.equal(occupied(x, z, 8), false);
  }
});

test('The outer ends of each bleacher row meet the next bay on the bend', () => {
  const { scene } = speedway();
  const left = new THREE.Matrix4(), right = new THREE.Matrix4();
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const name of ['Lower bleachers', 'Upper bleachers']) {
    const mesh = scene.getObjectByName(name);
    assert.ok(mesh.count > 1);
    const { position } = mesh.geometry.attributes;
    for (let bay = 1; bay < mesh.count; bay++) {
      mesh.getMatrixAt(bay - 1, left);
      mesh.getMatrixAt(bay, right);
      for (let i = 0; i < position.count; i += 4) {
        a.fromBufferAttribute(position, i + 1).applyMatrix4(left);
        b.fromBufferAttribute(position, i).applyMatrix4(right);
        assert.ok(a.distanceTo(b) < .0001, `${name} has a gap at bay ${bay}`);
      }
    }
  }
});

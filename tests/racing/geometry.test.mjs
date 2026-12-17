import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from '../../public/games/vendor/three.module.min.js';
import { updateIndexedNormals } from '../../public/games/racing/geometry.js';
import { batchParts } from '../../public/games/racing/graphics.js';

test('A new index buffer gives the same surface normals as Three.js, including collapsed faces', () => {
  const geometry = new THREE.PlaneGeometry(123, 74, 72, 24);
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) position.setZ(i, 5 * Math.cos(i * .3));
  position.copyAt(0, position, 1);
  geometry.deleteAttribute('normal');
  const reference = geometry.clone();
  reference.computeVertexNormals();
  updateIndexedNormals(geometry);
  assert.deepEqual(geometry.attributes.normal.array, reference.attributes.normal.array);
});

test('A batch retains the vertex order, mirrored faces and texture coordinates of the fixed parts', () => {
  const group = new THREE.Group(), material = new THREE.MeshBasicMaterial();
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  const mirror = new THREE.Mesh(plane.geometry.toNonIndexed(), material);
  const moving = new THREE.Mesh(plane.geometry, material);
  moving.userData.moving = true;
  plane.receiveShadow = true;
  mirror.scale.set(-2, 1, .4);
  mirror.position.set(3, 1, 0);
  mirror.geometry.deleteAttribute('uv');
  mirror.castShadow = true;
  group.add(plane, moving, mirror);
  batchParts(group);
  assert.equal(group.children.length, 2);
  assert.equal(group.children[0], moving);
  const mesh = group.children[1];
  const { position, normal, uv } = mesh.geometry.attributes;
  assert.equal(position.count, 10);
  assert.deepEqual(Array.from(mesh.geometry.index.array), [0, 2, 1, 2, 3, 1, 4, 6, 5, 7, 9, 8]);
  assert.deepEqual(Array.from(position.array.subarray(12, 15)), [5, 2, 0]);
  assert.equal(normal.getZ(4), 1);
  assert.deepEqual(uv.array.subarray(0, 8), plane.geometry.attributes.uv.array);
  assert.ok(uv.array.subarray(8).every(value => value === 0));
  assert.ok(mesh.receiveShadow && mesh.castShadow);
});

test('A batch can address vertices beyond the 16-bit index limit', () => {
  const group = new THREE.Group(), material = new THREE.MeshBasicMaterial();
  const part = new THREE.PlaneGeometry(1, 1, 255, 127);
  group.add(new THREE.Mesh(part, material), new THREE.Mesh(part, material));
  batchParts(group);
  const { index } = group.children[0].geometry;
  assert.ok(index.array instanceof Uint32Array);
  assert.equal(index.getX(index.count - 2), 65535);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from '../../public/games/vendor/three.module.min.js';
import { terrainGrid, updateIndexedNormals } from '../../public/games/racing/geometry.js';
import { batchParts, fixedParts } from '../../public/games/racing/graphics.js';

test('The terrain uses the same cell diagonal and winding on both sides of the 16-bit limit', () => {
  for (const [columns, rows] of [[1, 1], [4, 7], [255, 255]]) {
    const grid = terrainGrid(columns, rows);
    const plane = new THREE.PlaneGeometry(1, 1, columns, rows);
    assert.deepEqual(grid.index.array, plane.index.array);
    assert.equal(grid.attributes.position.count, plane.attributes.position.count);
    assert.equal(grid.attributes.uv.count, plane.attributes.uv.count);
    assert.equal(grid.attributes.normal, undefined);
  }
});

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

test('A batch transforms the surface normals and decodes normalized and interleaved coordinates', () => {
  const group = new THREE.Group(), material = new THREE.MeshBasicMaterial();
  const plane = new THREE.PlaneGeometry();
  const stored = new Uint8Array([0, 255, 128, 255, 0, 0, 128, 0]);
  plane.setAttribute('uv', new THREE.BufferAttribute(stored, 2, true));
  const first = new THREE.Mesh(plane, material);
  const second = new THREE.Mesh(new THREE.PlaneGeometry(), material);
  const pairs = new THREE.InterleavedBuffer(new Float32Array([1, 0, 1, 2, .5, 1, 3, 0, 0, 4, .5, 0]), 3);
  second.geometry.setAttribute('uv', new THREE.InterleavedBufferAttribute(pairs, 2, 1));
  second.rotation.set(.35, -.6, .24);
  second.scale.set(.73, 1.22, 1.1);
  second.position.set(4, 2, 1);
  second.updateMatrix();
  const expected = second.geometry.clone().applyMatrix4(second.matrix);
  group.add(first, second);
  batchParts(group);
  const { position, normal, uv } = group.children[0].geometry.attributes;
  assert.deepEqual(position.array.subarray(12), expected.attributes.position.array);
  assert.deepEqual(normal.array.subarray(12), expected.attributes.normal.array);
  assert.deepEqual(uv.array, new Float32Array([...Array.from(stored, value => value / 255), 0, 1, .5, 1, 0, 0, .5, 0]));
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

test('A repeated panel shares its geometry only when the dimensions and finishes match', () => {
  const { box } = fixedParts(new THREE.MeshBasicMaterial(), (name, geometry) => {
    const { uv } = geometry.attributes;
    uv.setX(0, uv.getX(0) + .25);
  });
  const first = box('frame', [2, 1, .1], [0, 0, 0], 'sign');
  const next = box('frame', [2, 1, .1], [3, 0, 0], 'sign');
  assert.equal(first.geometry, next.geometry);
  assert.equal(next.geometry.attributes.uv.getX(0), .25);
  assert.equal(next.position.x, 3);
  assert.notEqual(first.geometry, box('frame', [3, 1, .1], [0, 0, 0], 'sign').geometry);
  assert.notEqual(first.geometry, box('frame', [2, 1, .1], [0, 0, 0]).geometry);
  assert.notEqual(first.geometry, box('steel', [2, 1, .1], [0, 0, 0], 'sign').geometry);
});

test('A rod can turn independently of a second rod with the same dimensions', () => {
  const { parts, rod } = fixedParts(new THREE.MeshBasicMaterial(), () => {});
  rod('steel', .1, [0, 0, 0], [0, 2, 0]);
  rod('steel', .1, [0, 0, 0], [2, 0, 0]);
  rod('steel', .1, [0, 0, 0], [0, 3, 0]);
  rod('steel', .1, [0, 0, 0], [0, 2, 0], 8);
  const [vertical, horizontal, longer, coarse] = parts.children;
  assert.equal(vertical.geometry, horizontal.geometry);
  assert.notEqual(vertical.geometry, longer.geometry);
  assert.notEqual(vertical.geometry, coarse.geometry);
  batchParts(parts);
  assert.equal(parts.children.length, 1);
  const { position } = parts.children[0].geometry.attributes;
  assert.equal(position.getY(0), 2);
  assert.equal(position.getX(vertical.geometry.attributes.position.count), 2);
});

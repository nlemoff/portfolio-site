import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from '../../public/games/vendor/three.module.min.js';
import { parkBridge, viewingBank } from '../../public/games/racing/park.js';

function bridge() {
  const group = new THREE.Group();
  parkBridge({ group, ground: x => x * .12, box() {} }, new THREE.Texture());
  return group.children[0];
}

test('All three arches have clear openings and solid stone above the vaults', () => {
  const masonry = bridge();
  function through(x, y) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, y, -8), new THREE.Vector3(0, 0, 1));
    return !ray.intersectObject(masonry).length;
  }
  for (const center of [-6.84, 0, 6.84]) {
    assert.ok(through(center, 4.3));
    assert.ok(!through(center, 4.5));
    for (const side of [-1, 1]) {
      assert.ok(through(center + 2.5 * side, 2));
      assert.ok(!through(center + 3.42 * side, 2));
    }
  }
});

test('The bridge rests on the slope and every stone has a valid surface normal', () => {
  const { geometry } = bridge();
  geometry.computeBoundingBox();
  assert.ok(geometry.boundingBox.min.y < -11.2 * .12);
  const { normal, position, color, uv } = geometry.attributes;
  for (const attribute of [normal, position, color, uv]) {
    assert.equal(attribute.count, position.count);
    assert.ok(attribute.array.every(Number.isFinite));
  }
  const direction = new THREE.Vector3();
  for (let i = 0; i < normal.count; i++) {
    assert.ok(Math.abs(direction.fromBufferAttribute(normal, i).lengthSq() - 1) < .001);
  }
});

test('The gate, piers, and bank fit within the Donington clearing', () => {
  const group = new THREE.Group();
  function box(color, center, size) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(...size));
    part.position.fromArray(center);
    group.add(part);
  }
  parkBridge({ group, ground: x => x * .12, box }, new THREE.Texture());
  const { min, max } = new THREE.Box3().setFromObject(group);
  assert.ok(min.x > -11.3 && max.x < 23);
  assert.ok(min.z > -23 && max.z < 23);
  const gate = new THREE.Raycaster(new THREE.Vector3(-16, 5.75, 0), new THREE.Vector3(1, 0, 0));
  assert.ok(gate.intersectObject(group)[0].distance < 5);
});

test('The spectators stand behind the rail and follow the Donington slope', () => {
  const group = new THREE.Group();
  const ground = (x, z) => .09 * x - .17 * z + .2 * Math.sin(.33 * x);
  const posts = [];
  function box(color, center, size) {
    if (size[1] > 1) posts.push({ center, size });
  }
  viewingBank({ group, box, beam() {}, ground });
  for (const { center: [x, y, z], size } of posts) {
    assert.ok(Math.abs(y - ground(x, z)) < size[1] / 2);
  }
  const places = group.userData.places;
  assert.ok(places.length > 12);
  for (const [x, y, z] of places) {
    assert.ok(z + .65 < 1.8);
    assert.ok(y <= ground(x, z) && y >= ground(x, z) - .04);
  }
  const fabric = group.getObjectByName('Spectator parasols').geometry;
  const { position, normal } = fabric.attributes;
  for (let i = 0; i < position.count; i++) {
    assert.ok(position.getY(i) > ground(position.getX(i), position.getZ(i)) + 1.77);
    assert.ok(Math.abs(new THREE.Vector3().fromBufferAttribute(normal, i).lengthSq() - 1) < .001);
  }
});

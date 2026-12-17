import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from '../../public/games/vendor/three.module.min.js';
import { ovalDeck } from '../../public/games/racing/banking.js';

const ground = (x, z) => 1.7 * Math.sin(z / 26) - 1;
const deck = ovalDeck(ground, new THREE.Texture());

function hits(origin, direction) {
  return new THREE.Raycaster(new THREE.Vector3(...origin), new THREE.Vector3(...direction)).intersectObject(deck);
}

test('Both approaches to the Monza bridge have clearance for the road and the catch fences', () => {
  for (const side of [-1, 1]) {
    for (let z = -16; z <= 16; z += .5) {
      for (const height of [.2, 2, 4.1]) {
        assert.equal(hits([12 * side, height, z], [-side, 0, 0]).length, 0);
      }
      const top = x => hits([x, 16, z], [0, -1, 0])[0].point.y;
      assert.ok(top(-5) - top(5) > 3);
    }
    for (const distance of [18, 28, 40, 54]) {
      const z = side * distance;
      for (const y of [ground(0, z), 4]) assert.ok(hits([-12, y, z], [1, 0, 0]).length);
    }
  }
});

test('The deck and both abutments share one textured mesh with valid normals', () => {
  const { position, normal, uv, color } = deck.geometry.attributes;
  for (const data of [normal, uv, color]) {
    assert.equal(data.count, position.count);
    assert.ok(data.array.every(Number.isFinite));
  }
  const n = new THREE.Vector3();
  for (let i = 0; i < normal.count; i++) assert.ok(Math.abs(n.fromBufferAttribute(normal, i).length() - 1) < .001);
  assert.equal(deck.material.map, deck.material.bumpMap);
});

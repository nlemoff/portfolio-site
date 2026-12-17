import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from '../../public/games/vendor/three.module.min.js';
import { addFlag, updateFlags } from '../../public/games/racing/flags.js';

function view(yaw, inverted = false) {
  const eye = new THREE.PerspectiveCamera(80, 1, .1, 100);
  eye.rotation.y = yaw;
  eye.updateMatrixWorld();
  if (inverted) eye.projectionMatrix.elements[5] *= -1;
  return new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
}

function makeFlags() {
  const scene = new THREE.Scene(), flags = [];
  const material = new THREE.MeshLambertMaterial();
  for (const z of [-12, 12]) addFlag(scene, flags, material, 0, 0, z);
  scene.updateMatrixWorld();
  return flags;
}

test('Each view updates only the visible flags and reuses the same pose for photo samples', () => {
  const flags = makeFlags(), driver = view(0), reflection = view(Math.PI, true);
  const versions = () => flags.map(flag => flag.geometry.attributes.position.version);
  updateFlags(flags, 2, driver);
  assert.deepEqual(versions(), [1, 0]);
  updateFlags(flags, 2, reflection);
  assert.deepEqual(versions(), [1, 1]);
  const earlier = flags[1].geometry.attributes.position.array.slice();
  updateFlags(flags, 2, reflection);
  assert.deepEqual(versions(), [1, 1]);
  updateFlags(flags, 11, reflection);
  assert.notDeepEqual(flags[1].geometry.attributes.position.array, earlier);
  updateFlags(flags, 2, reflection);
  assert.deepEqual(flags[1].geometry.attributes.position.array, earlier);
  assert.deepEqual(versions(), [1, 3]);
});

test('Every fold stays inside the visibility bounds and has the same normals as Three.js', () => {
  const flags = makeFlags(), point = new THREE.Vector3();
  for (const time of [0, .125, 1.27, 9.85, 71.4]) {
    updateFlags(flags, time, view(0));
    updateFlags(flags, time, view(Math.PI));
    for (const { geometry } of flags) {
      const { position, normal } = geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        assert.ok(geometry.boundingSphere.containsPoint(point.fromBufferAttribute(position, i)));
      }
      const reference = geometry.clone();
      reference.computeVertexNormals();
      assert.deepEqual(normal.array, reference.attributes.normal.array);
    }
  }
});

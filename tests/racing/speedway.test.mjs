import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from '../../public/games/vendor/three.module.min.js';
import { buildSpeedway } from '../../public/games/racing/speedway.js';

const groundHeight = (x, y) => .3 * Math.sin(x / 174) + y / 500;

function speedway() {
  const scene = new THREE.Scene(), clearings = [];
  buildSpeedway({ scene, land: { groundHeight } }, clearings);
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

test('Four columns support each press box staircase from the ground to the roof', () => {
  const { scene } = speedway();
  const frame = scene.getObjectByName('Raking beams and stairs');
  const matrix = new THREE.Matrix4(), top = new THREE.Vector3(), base = new THREE.Vector3();
  let left = 0, right = 0;
  for (let i = 0; i < frame.count; i++) {
    frame.getMatrixAt(i, matrix);
    top.set(0, .5, 0).applyMatrix4(matrix);
    base.set(0, -.5, 0).applyMatrix4(matrix);
    if (top.y < 40 || top.y - base.y < 30) continue;
    assert.ok(base.y <= groundHeight(base.x, -base.z));
    if (base.x < 0) left++;
    else right++;
  }
  assert.equal(left, 4);
  assert.equal(right, 4);
});

test('The stairs have horizontal treads between each pair of landings', () => {
  const { scene } = speedway();
  const frame = scene.getObjectByName('Raking beams and stairs');
  const matrix = new THREE.Matrix4(), size = new THREE.Vector3();
  const levels = new Set();
  for (let i = 0; i < frame.count; i++) {
    frame.getMatrixAt(i, matrix);
    size.setFromMatrixScale(matrix);
    const height = matrix.elements[13];
    if (height < 32.6 || size.z < 1.6 || size.z > 1.8 || size.x > .5 || size.y > .2) continue;
    assert.equal(matrix.elements[1], 0);
    levels.add(height);
  }
  const steps = [32.6, ...[...levels].sort((a, b) => a - b), 40];
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] - steps[i - 1] <= .2);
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

test('Each row uses separate parts of the same texture for the seat backs and walkways', () => {
  const { scene } = speedway();
  for (const name of ['Lower bleachers', 'Upper bleachers']) {
    const { uv } = scene.getObjectByName(name).geometry.attributes;
    for (let i = 0; i < uv.count; i += 8) {
      assert.ok(uv.getY(i) < uv.getY(i + 2));
      assert.equal(uv.getY(i + 2), uv.getY(i + 4));
      assert.ok(uv.getY(i + 4) < uv.getY(i + 6));
      assert.ok(uv.getY(i + 6) <= 1);
    }
  }
});

test('The press box has individual panes and the speedway still needs four draws', () => {
  const { scene } = speedway();
  const panes = scene.getObjectByName('Press suites');
  const tint = new THREE.Color(), colors = new Set();
  const size = new THREE.Vector3(), matrix = new THREE.Matrix4();
  for (let i = 0; i < panes.count; i++) {
    panes.getMatrixAt(i, matrix);
    size.setFromMatrixScale(matrix);
    assert.ok(size.x > 2 && size.x < 3);
    assert.ok(size.y > 2 && size.y < 3);
    panes.getColorAt(i, tint);
    colors.add(tint.getHex());
  }
  assert.ok(colors.size > 2);
  assert.equal(scene.getObjectByName('Infield speedway').children.length, 4);
});

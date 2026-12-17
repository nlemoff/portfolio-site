import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from '../../public/games/vendor/three.module.min.js';
import { buildHills } from '../../public/games/racing/hills.js';
import { createModel } from '../../art/racing_tables.mjs';

test('The terrain rings close outside the road and sample the selected map', () => {
  const model = createModel();
  for (const trackId of ['michigan', 'donington', 'spa', 'monza']) {
    model.loadLayout(trackId);
    const { X, Y } = model.track;
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0xabcdef);
    const relief = new THREE.Texture({ width: 4096, height: 432 });
    const sun = new THREE.DirectionalLight();
    const mesh = buildHills({ scene, trackId, surfaces: { relief } }, sun);
    assert.equal(mesh.material.uniforms.relief.value, relief);
    assert.equal(scene.children.length, 1);
    const { position, uv } = mesh.geometry.attributes;
    const radius = Math.max(...X.map((x, i) => Math.hypot(x, Y[i])));
    for (let i = 0; i < position.count; i++) {
      assert.ok(Math.hypot(position.getX(i), position.getZ(i)) > radius + 40);
      const row = uv.getY(i) * relief.image.height;
      assert.ok(Math.abs(row - Math.round(row / 18) * 18) < .001);
    }
    for (let i = 0; i < 25; i++) {
      const seam = position.count - 25 + i;
      assert.equal(uv.getX(i), 0);
      assert.equal(uv.getX(seam), 1);
      assert.equal(position.getX(seam), position.getX(i));
      assert.equal(position.getZ(seam), position.getZ(i));
    }
  }
});

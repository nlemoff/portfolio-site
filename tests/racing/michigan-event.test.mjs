import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from '../../public/games/vendor/three.module.min.js';
import { buildMichiganEvent } from '../../public/games/racing/michigan-event.js';

test('A colored fabric cover faces the track in front of every seated crew member', t => {
  // The geometry test does not need the pixels on the apron.
  const context = {
    save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, rect() {}, clip() {},
    moveTo() {}, lineTo() {}, bezierCurveTo() {}, arc() {}, fillRect() {}, strokeRect() {}, stroke() {},
    createRadialGradient() { return { addColorStop() {} }; },
  };
  const original = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  });
  const scene = new THREE.Scene(), seats = [];
  const surfaces = { venue: new THREE.Texture(), normal: null };
  const spectators = { table(base, x, z) { seats.push({ base, x, z }); } };
  buildMichiganEvent({ scene, surfaces }, { roof: new THREE.PlaneGeometry(), spectators });
  assert.equal(seats.length, 22);
  const fabric = scene.getObjectByName('Canopy fabric');
  assert.equal(fabric.material.map, surfaces.venue);
  for (const { base, x, z } of seats) {
    const origin = new THREE.Vector3(x, .4, z + 1.8).applyMatrix4(base);
    const direction = new THREE.Vector3(0, 0, -1).transformDirection(base);
    const ray = new THREE.Raycaster(origin, direction, 0, .75);
    const [hit] = ray.intersectObject(fabric);
    assert.ok(hit, 'The front of the table needs a cover');
    const tint = new THREE.Color().fromBufferAttribute(hit.object.geometry.attributes.color, hit.face.a);
    const channels = tint.toArray();
    assert.ok(Math.max(...channels) - Math.min(...channels) > .01, 'The cover blends into the white wall');
  }
});

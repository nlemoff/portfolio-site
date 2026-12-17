import * as THREE from '../vendor/three.module.min.js';
import { updateIndexedNormals } from './geometry.js';

export function addFlag(group, flags, material, x, y, z) {
  const width = 2.5, height = 1.43;
  const geometry = new THREE.PlaneGeometry(width, height, 32, 6);
  // Each row starts on the pole and cannot extend farther than the width of the cloth.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(-width / 2, 0, 0), width + height / 2);
  geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  geometry.attributes.normal.setUsage(THREE.DynamicDrawUsage);
  const cloth = new THREE.Mesh(geometry, material);
  cloth.name = 'Team flag';
  cloth.position.set(x + width / 2, y, z);
  cloth.userData.moving = true;
  group.add(cloth);
  flags.push(cloth);
}

// The mirror and the main camera can see different flags at the same instant.
export function updateFlags(flags, time, frustum) {
  for (let i = 0; i < flags.length; i++) {
    const cloth = flags[i];
    if (cloth.userData.waveTime === time || !frustum.intersectsObject(cloth)) continue;
    const geometry = cloth.geometry;
    const { position } = geometry.attributes;
    const { width, height, widthSegments: columns, heightSegments: rows } = geometry.parameters;
    const spacing = width / columns;
    const phase = 5.3 * time + i * .72;
    const gust = .52 + .12 * Math.sin(2.1 * time - i);
    // Integrate the angle of each fold to keep the fabric length constant.
    for (let row = 0; row <= rows; row++) {
      const v = row / rows;
      let x = -width / 2, y = (.5 - v) * height, z = 0;
      for (let column = 1; column <= columns; column++) {
        const u = (column - .5) / columns;
        const wave = 8.7 * u - phase + .58 * v;
        const yaw = gust * Math.sin(wave) + .22 * u * Math.sin(2.6 * wave - 1.8 * v);
        const drop = u * (.095 + .085 * Math.cos(wave));
        const span = spacing * Math.cos(drop);
        x += span * Math.cos(yaw);
        y -= spacing * Math.sin(drop);
        z += span * Math.sin(yaw);
        position.setXYZ(row * (columns + 1) + column, x, y, z);
      }
    }
    position.needsUpdate = true;
    updateIndexedNormals(geometry);
    cloth.userData.waveTime = time;
  }
}

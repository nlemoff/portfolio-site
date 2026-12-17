import * as THREE from 'three';
import { batchParts, canvasTex } from './graphics.js';

// Distances use the game layout, in meters from the line. Each approach specifies the
// turn entry and the distance of its first board. The optional side keeps the posts
// clear of adjacent straights. Positive values indicate the left side of the track.
const courses = {
  ridge: {
    approaches: [[194, 100], [692, 100], [925, 100], [1449, 50]],
    chevrons: [218, 244, 378, 730, 948, 1005, 1483, 1582],
    sectorSides: [-1, -1],
  },
  michigan: {
    approaches: [[118, 25], [302, 50], [675, 50], [781, 25, -1], [867, 25]],
    chevrons: [124, 138, 309, 324, 366, 401, 681, 786, 880],
    sectorSides: [1, 1],
  },
  spa: {
    approaches: [[124, 50], [290, 50], [508, 50], [698, 25], [1339, 100], [1507, 50]],
    chevrons: [138, 304, 327, 553, 723, 843, 1353, 1519],
    sectorSides: [-1, -1],
  },
  monza: {
    approaches: [[190, 100], [550, 100], [654, 50], [764, 25], [1084, 100], [1438, 100]],
    chevrons: [202, 560, 688, 782, 1101, 1472, 1514],
    sectorSides: [1, 1],
  },
  donington: {
    approaches: [[148, 50], [368, 100], [542, 50, 1], [814, 100], [1146, 50], [1434, 100], [1598, 50]],
    chevrons: [162, 382, 404, 563, 850, 1452, 1612],
    sectorSides: [-1, 1],
  },
};

const distances = [100, 50, 25];
const labels = [...distances, 'S2', 'S3', 'turn'];

function signAtlas(trackId) {
  const yellow = '#ffcb2e', white = '#f9f9f3', black = '#10141a';
  const warning = { ridge: yellow, michigan: '#ff931b', spa: yellow, monza: white, donington: white };
  return canvasTex(960, 384, c => {
    labels.forEach((label, index) => {
      c.save();
      c.translate(index % 3 * 320, Math.floor(index / 3) * 192);
      const sector = label === 'S2' || label === 'S3';
      c.fillStyle = sector ? '#0d2443' : label === 'turn' ? warning[trackId] : white;
      c.fillRect(0, 0, 320, 192);
      c.fillStyle = c.strokeStyle = sector ? yellow : black;
      c.lineWidth = 6;
      c.strokeRect(8, 8, 304, 176);
      if (label === 'turn') {
        for (const x of [20, 117, 214]) {
          c.beginPath();
          c.moveTo(x, 20);
          c.lineTo(x + 42, 20);
          c.lineTo(x + 87, 96);
          c.lineTo(x + 42, 172);
          c.lineTo(x, 172);
          c.lineTo(x + 45, 96);
          c.fill();
        }
      } else {
        c.font = '900 184px Arial, sans-serif';
        c.textAlign = 'center';
        c.fillText(label, 160, 159, 266);
      }
      for (const x of [19, 301]) for (const y of [19, 173]) {
        c.fillStyle = '#68707b';
        c.fillRect(x - 3, y - 3, 6, 6);
        c.fillStyle = '#bec8d1';
        c.fillRect(x - 3, y - 3, 5, 2);
      }
      c.restore();
    });
  });
}

function signFace(label, side) {
  const plane = new THREE.PlaneGeometry();
  const uv = plane.attributes.uv, tile = labels.indexOf(label);
  for (let i = 0; i < uv.count; i++) {
    const u = label === 'turn' && side < 0 ? 1 - uv.getX(i) : uv.getX(i);
    uv.setXY(i, (tile % 3 + u) / 3, (1 - Math.floor(tile / 3) + uv.getY(i)) / 2);
  }
  return plane;
}

export function buildMarkers({ scene, track, trackId, wallAt, land, surfaces }) {
  const course = courses[trackId];
  const group = new THREE.Group();
  group.name = 'Circuit markers';
  const faces = new THREE.MeshLambertMaterial({ map: signAtlas(trackId) });
  const steel = new THREE.MeshLambertMaterial({ color: 0xced4db, map: surfaces.rail });
  const cube = new THREE.BoxGeometry();
  const signs = new Map();
  const sample = meters => Math.round(meters / track.ds);
  const outside = k => track.K[k] > 0 ? -1 : 1;
  const scale = trackId === 'michigan' ? .72 : 1;

  // The rail can change its distance from the centerline through a bend.
  function railYaw(k, side) {
    const a = land.at(k - 1, side * wallAt(k - 1, side));
    const b = land.at(k + 1, side * wallAt(k + 1, side));
    return Math.atan2(b.y - a.y, b.x - a.x) + (side < 0 ? Math.PI : 0);
  }

  function board(k, side, label) {
    const turn = label === 'turn';
    // The sector splits at Monza and Donington are in bends. Their signs follow the
    // rail. On straights, signs stand behind the rail and face the approach.
    const alongRail = turn || (typeof label === 'string' && (trackId === 'monza' || trackId === 'donington'));
    const width = (turn ? 3.45 : 2.15) * scale, height = 1.25 * scale;
    const offset = wallAt(k, side) + (alongRail ? .02 : width / 2 + .2);
    const a = land.at(k, side * offset);
    const eye = land.at(k - sample(32), 0);
    const yaw = alongRail ? railYaw(k, side) : Math.atan2(eye.x - a.x, a.y - eye.y);
    const center = (alongRail ? 1.72 : 2.07) * scale;
    const key = turn && side < 0 ? 'left' : label;
    if (!signs.has(key)) signs.set(key, signFace(label, side));
    const face = new THREE.Mesh(signs.get(key), faces);
    face.position.set(a.x, a.h + center, -a.y);
    face.rotation.y = yaw;
    face.scale.set(width, height, 1);
    face.receiveShadow = true;
    group.add(face);
    function mount(x, y, z, w, h, depth) {
      const part = new THREE.Mesh(cube, steel);
      part.position.copy(face.position);
      part.rotation.y = yaw;
      part.translateX(x).translateZ(z);
      part.position.y += y;
      part.scale.set(w, h, depth);
      part.castShadow = part.receiveShadow = true;
      group.add(part);
    }
    // Two channels carry the sign. The clamps wrap around the rear of each post.
    mount(0, 0, -.019, width + .03, height + .03, .028);
    for (const y of [-.32 * height, .32 * height]) {
      mount(0, y, -.055, width * .94, .072, .044);
      for (const x of [-.32, .32]) mount(x * width, y, -.12, .11, .05, .091);
    }
    for (const x of [-.32, .32]) {
      const top = .39 * height;
      mount(x * width, (top - center - .2) / 2, -.1145, .075, center + top + .2, .075);
    }
  }

  // Read the curvature just past the entry, where the turn direction is clear.
  for (const [entry, firstDistance, side = outside(sample(entry + 6))] of course.approaches) {
    for (const distance of distances) {
      if (distance <= firstDistance) board(sample(entry - distance), side, distance);
    }
  }
  for (const s of course.chevrons) {
    const k = sample(s);
    board(k, outside(k), 'turn');
  }
  track.sectors.forEach((s, i) => board(sample(s), course.sectorSides[i], 'S' + (i + 2)));
  batchParts(group);
  scene.add(group);
}

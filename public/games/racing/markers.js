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
    railSectors: ['S2', 'S3'],
  },
  donington: {
    approaches: [[148, 50], [368, 100], [542, 50, 1], [814, 100], [1146, 50], [1434, 100], [1598, 50]],
    chevrons: [162, 382, 404, 563, 850, 1452, 1612],
    sectorSides: [-1, 1],
    railSectors: ['S2', 'S3'],
  },
};

// Turn entries and chevrons use survey meters from the finish line.
// Each board shows the distance to the turn in game meters.
const mappedMarkers = {
  spa: {
    // La Source, Les Combes, Bruxelles, Speaker's Corner, Pouhon, Fagnes, Campus, Bus Stop.
    approaches: [
      [374, 50, 1], [2404, 100, 1], [2994, 50, 1], [3268, 25, 1],
      [3778, 50, -1], [4454, 50, 1], [4914, 25, -1], [6738, 100, 1],
    ],
    // Leave the outside of the last turn clear for the pit entrance.
    chevrons: [
      399, 1070, 1152, 1320, 2431, 2548, 2657, 3059, 3299,
      3891, 4119, 4550, 4693, 4991, 5184, 5929, 6231, 6756,
    ],
    sectorSides: [-1, 1],
  },
  monza: {
    // Rettifilo, Roggia, the two Lesmo turns, Ascari, Alboreto.
    approaches: [[920, 100, 1], [2139, 100, -1], [2498, 50, 1], [2862, 50, 1], [3942, 100, -1], [5118, 100, 1]],
    chevrons: [933, 1000, 1525, 2151, 2220, 2522, 2886, 3958, 4084, 4168, 5141, 5300],
    sectorSides: [1, 1],
  },
  donington: {
    // The Redgate boards clear the pit exit. The Goddards boards clear the parallel straight.
    approaches: [
      [390, 50, -1], [1158, 50, 1], [1788, 50, 1], [2130, 50, 1],
      [2880, 100, -1], [3362, 100, 1], [3755, 50, 1],
    ],
    chevrons: [455, 632, 960, 1181, 1402, 1666, 1839, 2161, 2896, 2956, 3419, 3802],
    sectorSides: [-1, 1],
    railSectors: ['S2'],
  },
};

const distances = [100, 50, 25];
const labels = [...distances, 'S2', 'S3', 'turn', 'PIT IN', 'PIT OUT'];

function signAtlas(trackId, columns, pitSide) {
  const yellow = '#ffcb2e', white = '#f9f9f3', black = '#10141a';
  const warning = { ridge: yellow, michigan: '#ff931b', spa: yellow, monza: white, donington: white };
  return canvasTex(320 * columns, 384, c => {
    labels.slice(0, columns * 2).forEach((label, index) => {
      c.save();
      c.translate(index % columns * 320, Math.floor(index / columns) * 192);
      const sector = label === 'S2' || label === 'S3';
      const pit = label === 'PIT IN' || label === 'PIT OUT';
      c.fillStyle = sector ? '#0d2443' : pit ? '#064d8e' : label === 'turn' ? warning[trackId] : white;
      c.fillRect(0, 0, 320, 192);
      c.fillStyle = c.strokeStyle = sector ? yellow : pit ? white : black;
      c.lineWidth = 6;
      c.strokeRect(8, 8, 304, 176);
      if (pit) {
        // At Spa the lane first turns right around La Source. Only Monza exits to the left.
        const left = label === 'PIT IN' ? pitSide > 0 : trackId === 'monza';
        c.textAlign = 'center';
        c.font = '900 92px Arial, sans-serif';
        c.fillText('PIT', left ? 215 : 105, 98, 138);
        c.font = '900 64px Arial, sans-serif';
        c.fillText(label.slice(4), left ? 215 : 105, 157, 138);
        c.save();
        c.translate(left ? 82 : 238, 96);
        c.rotate(left ? -Math.PI / 4 : Math.PI / 4);
        c.fillRect(-14, -12, 28, 76);
        c.beginPath();
        c.moveTo(0, -68);
        c.lineTo(44, -8);
        c.lineTo(-44, -8);
        c.fill();
        c.restore();
      } else if (label === 'turn') {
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

function signFace(label, side, columns) {
  const plane = new THREE.PlaneGeometry();
  const uv = plane.attributes.uv, tile = labels.indexOf(label);
  for (let i = 0; i < uv.count; i++) {
    const u = label === 'turn' && side < 0 ? 1 - uv.getX(i) : uv.getX(i);
    uv.setXY(i, (tile % columns + u) / columns, (1 - Math.floor(tile / columns) + uv.getY(i)) / 2);
  }
  return plane;
}

export function buildMarkers({ scene, track, trackId, wallAt, land, surfaces }) {
  const course = track.pit ? mappedMarkers[trackId] : courses[trackId];
  const stationScale = track.pit ? track.scale : 1;
  const group = new THREE.Group();
  group.name = 'Circuit markers';
  const columns = track.pit ? 4 : 3;
  const faces = new THREE.MeshLambertMaterial({ map: signAtlas(trackId, columns, track.pit?.side) });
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
    // In a bend, the sector sign follows the rail. On a straight, it faces the driver.
    const alongRail = turn || course.railSectors?.includes(label);
    const width = (turn ? 3.45 : 2.15) * scale, height = 1.25 * scale;
    const offset = wallAt(k, side) + (alongRail ? .02 : width / 2 + .2);
    const a = land.at(k, side * offset);
    const eye = land.at(k - sample(32), 0);
    const yaw = alongRail ? railYaw(k, side) : Math.atan2(eye.x - a.x, a.y - eye.y);
    const center = (alongRail ? 1.72 : 2.07) * scale;
    mountBoard(label, side, a, yaw, { width, height, center });
  }

  function mountBoard(label, side, a, yaw, { width, height, center }) {
    const key = label === 'turn' && side < 0 ? 'left' : label;
    if (!signs.has(key)) signs.set(key, signFace(label, side, columns));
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
  for (const [station, firstDistance, fixedSide] of course.approaches) {
    const entry = station * stationScale;
    const side = fixedSide ?? outside(sample(entry + 6));
    for (const distance of distances) {
      if (distance <= firstDistance) board(sample(entry - distance), side, distance);
    }
  }
  for (const s of course.chevrons) {
    const k = sample(s * stationScale);
    board(k, outside(k), 'turn');
  }
  track.sectors.forEach((s, i) => board(sample(s), course.sectorSides[i], 'S' + (i + 2)));
  if (track.pit) {
    const { rows, side, exit } = track.pit;
    const split = rows.findIndex(row => row.separate);
    // At Donington the fence starts two meters past the tip of the divider.
    const entrance = rows[split + (trackId === 'donington' ? 0 : 3)];
    const end = rows.find(row => row.s >= exit);
    for (const [label, row, offset, eye] of [
      ['PIT IN', entrance, -entrance.inside - 1, rows[Math.max(0, split - 14)]],
      ['PIT OUT', end, end.outside + .96, rows.find(row => row.s >= exit - 17)],
    ]) {
      const a = { x: row.x + side * offset * row.nx, y: row.y + side * offset * row.ny, h: row.h };
      const yaw = Math.atan2(eye.x - a.x, a.y - eye.y);
      mountBoard(label, side, a, yaw, { width: 1.48, height: .89, center: 1.69 });
    }
  }
  batchParts(group);
  scene.add(group);
}

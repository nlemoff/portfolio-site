// The first sample and side keep each row clear of the gantry and distance boards.
const lightingRows = {
  ridge:     { count: 78, start: 4,   side: -1 },
  michigan:  { count: 50, start: 6.5, side: -1 },
  spa:       { count: 96, start: 5,   side: 1 },
  monza:     { count: 78, start: 8,   side: 1 },
  donington: { count: 80, start: 9,   side: 1 },
};

export function lampPositions({ track: t, trackId, wallAt, land }) {
  const row = lightingRows[trackId];
  const lights = [];
  function place(k, side) {
    if (t.pit?.side === side && (k >= t.pit.start || k <= t.pit.end)) return;
    // The base would extend over the retaining wall at this sample.
    if (trackId === 'michigan' && k === 297) return;
    const s = k * t.ds;
    const straight = trackId !== 'michigan' && Math.min(s, t.L - s) < 57;
    const offset = straight && side > 0 ? 1 : 1.55;
    const wall = wallAt(k, side), distance = wall + offset;
    const bank = land.bankAt(k, side) - wall;
    // Avoid narrow banks and folded rails on the inside of a hairpin.
    if (bank < 2.15 || side * t.K[k] * distance >= .7) return;
    const x = t.X[k] + side * distance * t.NX[k];
    const z = -t.Y[k] - side * distance * t.NY[k];
    if (land.inLandmark(x, -z, 1.25)) return;
    // The verge extends over the terrain. Match its height between the rail and the bank lip.
    const lip = Math.min(bank - .045, 3);
    const verge = t.H[k] - .035 - .035 * (offset - .04) / (lip - .04);
    let ground = Math.max(verge, land.groundHeight(x, -z));
    if (straight && side < 0) {
      const along = (x - t.X[0]) * t.TX[0] - (z + t.Y[0]) * t.TY[0];
      ground = Math.max(ground, t.H[0] + along * t.HD[0] + .07);
    }
    return { x, y: ground + 16.5, z, ground, aimX: t.X[k], aimY: t.H[k] + .02, aimZ: -t.Y[k], s, k, side };
  }

  const count = t.pit ? Math.ceil(t.L / 22) : row.count;
  for (let i = 0; i < count; i++) {
    const sample = Math.round(row.start + i * t.N / count);
    const side = i % 2 ? -row.side : row.side;
    for (const shift of [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5]) {
      const k = (sample + shift + t.N) % t.N;
      const lamp = place(k, side) ?? place(k, -side);
      if (lamp) {
        lights.push(lamp);
        break;
      }
    }
  }
  return lights;
}

export const cellSize = 5;
const reach = 60;
const step = t => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);

// Use the same beam and distance falloff as the fragment shader.
function exposure(lamp, x, y, z, margin = 0) {
  const dx = x - lamp.x, dy = y - lamp.y, dz = z - lamp.z;
  const squared = dx * dx + dy * dy + dz * dz;
  if (squared >= (reach + margin) ** 2 || dy >= 0) return 0;
  const distance = Math.sqrt(squared);
  const angle = (dx * lamp.dx + dy * lamp.dy + dz * lamp.dz) / distance;
  const beam = step((angle + margin / distance - .46) / .415) * step((reach + margin - distance) / 18);
  return beam * (-dy / distance) / squared;
}

// Each road cell has two RGBA texels for the eight strongest beams. The first
// two rows of the same texture hold the positions and aims for the whole circuit.
export function lightGrid(lamps) {
  const x = lamps.map(p => p.x), z = lamps.map(p => p.z);
  const left = Math.floor(Math.min(...x)) - reach, top = Math.floor(Math.min(...z)) - reach;
  const columns = Math.ceil((Math.max(...x) + reach - left) / cellSize);
  const rows = Math.ceil((Math.max(...z) + reach - top) / cellSize);
  const width = Math.max(lamps.length + 1, 2 * columns), height = rows + 2;
  const data = new Float32Array(width * height * 4);
  const cells = [];
  // A beam can reach a corner while the center of the cell remains dark.
  const halfDiagonal = cellSize * Math.SQRT1_2;
  for (const [index, lamp] of lamps.entries()) {
    const dx = lamp.aimX - lamp.x, dy = lamp.aimY - lamp.y, dz = lamp.aimZ - lamp.z;
    const length = Math.hypot(dx, dy, dz);
    const id = index + 1;
    Object.assign(lamp, { id, dx: dx / length, dy: dy / length, dz: dz / length });
    data.set([lamp.x, lamp.y, lamp.z, 1], 4 * id);
    data.set([lamp.dx, lamp.dy, lamp.dz, 1], 4 * (width + id));
    const u = (lamp.x - left) / cellSize, v = (lamp.z - top) / cellSize;
    const radius = reach / cellSize;
    for (let j = Math.floor(v - radius); j < Math.min(rows, v + radius); j++) {
      for (let i = Math.floor(u - radius); i < Math.min(columns, u + radius); i++) {
        const cx = left + (i + .5) * cellSize, cz = top + (j + .5) * cellSize;
        const power = exposure(lamp, cx, lamp.ground, cz, halfDiagonal);
        if (power > 0) (cells[j * columns + i] ??= []).push({ id, power });
      }
    }
  }
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    if (!cell) continue;
    cell.sort((a, b) => b.power - a.power);
    const start = 4 * ((2 + Math.floor(i / columns)) * width + (i % columns) * 2);
    for (let j = 0; j < Math.min(8, cell.length); j++) data[start + j] = cell[j].id;
  }

  // Sample the same eight beams as the road shader. Mist can move between adjacent light pools.
  function irradiance({ x, y, z }) {
    const col = Math.floor((x - left) / cellSize), row = Math.floor((z - top) / cellSize);
    if (col < 0 || col >= columns || row < 0 || row >= rows) return 0;
    const start = 4 * ((row + 2) * width + 2 * col);
    let sum = 0;
    for (let i = start; i < start + 8 && data[i]; i++) sum += exposure(lamps[data[i] - 1], x, y, z);
    return sum;
  }

  const nearest = [];
  function shadowSources({ x, y, z }) {
    // Rank at the car's exact location so a grid boundary cannot move its shadows.
    nearest.length = 0;
    for (const lamp of lamps) {
      lamp.power = exposure(lamp, x, y, z);
      if (lamp.power > 0) nearest.push(lamp);
    }
    nearest.sort((a, b) => b.power - a.power);
    return nearest;
  }
  return { width, height, data, left, top, columns, rows, irradiance, shadowSources };
}

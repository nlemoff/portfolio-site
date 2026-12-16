import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cellSize, lightGrid } from '../../public/games/racing/lamps.js';

function lamp(x, z, aimX = x) {
  return { x, y: 16.5, z, ground: 0, aimX, aimY: 0, aimZ: z };
}

function cellIds(grid, x, z) {
  const col = Math.floor((x - grid.left) / cellSize);
  const row = Math.floor((z - grid.top) / cellSize);
  const start = 4 * ((row + 2) * grid.width + 2 * col);
  return [...grid.data.subarray(start, start + 8)].filter(id => id > 0);
}

test('A light cell holds the closest eight of nine vertical beams', () => {
  const lamps = Array.from({ length: 9 }, (_, i) => lamp(-31.25, -76.875 + i * 2));
  const grid = lightGrid(lamps);
  assert.deepEqual(cellIds(grid, -31, -75), [2, 3, 1, 4, 5, 6, 7, 8]);
  assert.deepEqual(cellIds(grid, -31, -122), []);
  for (const [index, source] of lamps.entries()) {
    const coord = (index + 1) * 4;
    const aim = 4 * grid.width + coord;
    assert.deepEqual([...grid.data.subarray(coord, coord + 3)], [source.x, source.y, source.z]);
    assert.deepEqual([...grid.data.subarray(aim, aim + 3)], [0, -1, 0]);
  }
});

test('Spray receives the sum of the beams in its cell', () => {
  const grid = lightGrid([lamp(-1, 0), lamp(1, 0)]);
  const range = Math.hypot(16, 1);
  assert.ok(Math.abs(grid.irradiance({ x: 0, y: .5, z: 0 }) - 2 * 16 / range ** 3) < 1e-12);
  assert.equal(grid.irradiance({ x: 0, y: .5, z: 80 }), 0);
});

test('The car shadow follows the strongest beam at the car position', () => {
  const grid = lightGrid([lamp(-12, 0, 0), lamp(12, 0, 0), lamp(10, 0, 50)]);
  const nearest = x => grid.shadowSources({ x, y: .64, z: 0 }).map(p => p.id);
  assert.deepEqual(nearest(-.001), [1, 2]);
  assert.deepEqual(nearest(.001), [2, 1]);
  assert.deepEqual(nearest(124), []);
});

test('A beam can illuminate a corner of a cell with an unlit center', () => {
  const grid = lightGrid([lamp(0, 0)]);
  assert.equal(grid.shadowSources({ x: 2.5, y: 0, z: 32.5 }).length, 0);
  assert.equal(grid.shadowSources({ x: .1, y: 0, z: 30.1 }).length, 1);
  assert.deepEqual(cellIds(grid, .1, 30.1), [1]);
});

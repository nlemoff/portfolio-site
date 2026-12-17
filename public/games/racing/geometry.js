import { BufferAttribute, BufferGeometry } from '../vendor/three.module.min.js';

// Decode into the final buffer. Older browsers only have the string API.
export function meshBytes(data) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(data);
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// The terrain supplies its own positions, texture coordinates, and normals.
// Split each cell along the same diagonal as the ground height calculation.
export function terrainGrid(columns, rows) {
  const grid = new BufferGeometry();
  const stride = columns + 1, count = stride * (rows + 1);
  grid.setAttribute('position', new BufferAttribute(new Float32Array(3 * count), 3));
  grid.setAttribute('uv', new BufferAttribute(new Float32Array(2 * count), 2));
  const Index = count > 65535 ? Uint32Array : Uint16Array;
  const indices = new Index(6 * columns * rows);
  let i = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const a = y * stride + x, b = a + stride;
      indices[i++] = a;
      indices[i++] = b;
      indices[i++] = a + 1;
      indices[i++] = b;
      indices[i++] = b + 1;
      indices[i++] = a + 1;
    }
  }
  grid.setIndex(new BufferAttribute(indices, 1));
  return grid;
}

// Sum the face normals in index order. The float buffers preserve the rounding of computeVertexNormals.
export function updateIndexedNormals(geometry) {
  const indices = geometry.index.array;
  const positions = geometry.attributes.position.array;
  const normals = geometry.attributes.normal?.array ?? new Float32Array(positions.length);
  if (geometry.attributes.normal) normals.fill(0);
  else geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const ax = positions[a] - positions[b];
    const ay = positions[a + 1] - positions[b + 1];
    const az = positions[a + 2] - positions[b + 2];
    const cx = positions[c] - positions[b];
    const cy = positions[c + 1] - positions[b + 1];
    const cz = positions[c + 2] - positions[b + 2];
    const x = cy * az - cz * ay;
    const y = cz * ax - cx * az;
    const z = cx * ay - cy * ax;
    for (let j = i; j < i + 3; j++) {
      const offset = 3 * indices[j];
      normals[offset] += x;
      normals[offset + 1] += y;
      normals[offset + 2] += z;
    }
  }
  geometry.normalizeNormals();
  geometry.attributes.normal.needsUpdate = true;
}

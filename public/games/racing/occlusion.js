import { BufferAttribute } from 'three';
import { meshBytes } from './geometry.js';
import { baked } from './assets/occlusion.js';

function rigidParts(body, driver) {
  const parts = [];
  body.traverse(part => {
    if (!part.isMesh || part.parent === driver || part.isInstancedMesh || part.userData.moving) return;
    const { material, geometry } = part;
    if (material.aoMap || material.emissiveMap || material.transparent || geometry.morphAttributes.position) return;
    parts.push(part);
  });
  return parts;
}

function hashIndices(indices, add) {
  for (let i = 0; i < indices.length; i++) add(indices[i]);
}

// Check the triangle order and the positions of the batches before we assign samples to vertices.
function layout(parts) {
  let hash = 2166136261, count = 0;
  function add(value) {
    hash = Math.imul(hash ^ value, 16777619);
  }
  for (const { geometry } of parts) {
    const { position } = geometry.attributes;
    count += position.count;
    add(position.count);
    add(geometry.index?.count ?? 0);
    if (geometry.index) hashIndices(geometry.index.array, add);
    // A prime stride samples all axes. Offset the grid to avoid common dimension boundaries.
    for (let i = 0; i < position.array.length; i += 29) add(Math.floor(256 * position.array[i] + .371));
  }
  return { count, hash: hash >>> 0 };
}

// Each byte stores six bits of occlusion and a run of one to four identical samples.
function unpack(encoded, count) {
  const data = meshBytes(encoded), values = new Uint8Array(count);
  let offset = 0;
  for (let i = 0; i < data.length; i++) {
    const code = data[i], end = offset + 1 + (code >> 6);
    values.fill(Math.round((code & 63) * 255 / 63), offset, end);
    offset = end;
  }
  return offset === count ? values : null;
}

function shadeIndirectLight(material) {
  const prepare = material.onBeforeCompile;
  const key = material.customProgramCacheKey() + ':carOcclusion';
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader, renderer) => {
    prepare.call(material, shader, renderer);
    // Some wheels and suspension links share a finish with the frame.
    if (shader.instancing) return;
    const varying = 'varying float vCarOcclusion;\n';
    shader.vertexShader = varying + 'attribute float carOcclusion;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vCarOcclusion = carOcclusion;');
    shader.fragmentShader = varying + shader.fragmentShader.replace('#include <aomap_fragment>', `
      #include <aomap_fragment>
      reflectedLight.indirectDiffuse *= 1. - .82 * vCarOcclusion;
      reflectedLight.indirectSpecular *= 1. - .88 * vCarOcclusion;
      #ifdef USE_CLEARCOAT
        float coatVisibility = 1. - .72 * vCarOcclusion;
        clearcoatSpecularIndirect *= coatVisibility;
      #endif
    `).replace('#include <opaque_fragment>', `
      #ifdef USE_CLEARCOAT
        // Three.js has added the direct highlights. The local reflection hook uses Fcc next.
        Fcc *= coatVisibility;
      #endif
      #include <opaque_fragment>
    `);
  };
}

export function applyCarOcclusion(body, driver, id) {
  const data = baked[id];
  if (!data) return;
  const parts = rigidParts(body, driver);
  const { count, hash } = layout(parts);
  if (hash !== data.hash || count !== data.count) return;
  const values = unpack(data.runs, count);
  if (!values) return;
  const materials = new Set();
  let offset = 0;
  for (const { geometry, material } of parts) {
    const end = offset + geometry.attributes.position.count;
    geometry.setAttribute('carOcclusion', new BufferAttribute(values.subarray(offset, end), 1, true));
    offset = end;
    materials.add(material);
  }
  for (const material of materials) shadeIndirectLight(material);
}

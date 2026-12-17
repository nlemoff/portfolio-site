import * as THREE from '../vendor/three.module.min.js';

function uploadBitmap(renderer, texture) {
  if (THREE.REVISION !== '170' || texture.constructor !== THREE.Texture ||
      texture.colorSpace !== THREE.SRGBColorSpace || texture.format !== THREE.RGBAFormat ||
      texture.type !== THREE.UnsignedByteType || texture.internalFormat !== null) {
    renderer.initTexture(texture);
    return;
  }

  // In r170 the video path uses texImage2D. This avoids a slow sRGB subimage copy on Metal.
  // Both textures share a source and a sampler. The static map keeps the same GPU allocation.
  const stage = new THREE.VideoTexture(texture.image).copy(texture);
  stage.internalFormat = texture.internalFormat = 'SRGB8_ALPHA8';
  stage.onUpdate = () => texture.onUpdate?.(texture);
  try {
    renderer.initTexture(stage);
    renderer.initTexture(texture);
  } finally {
    texture.internalFormat = null;
    stage.dispose();
  }
}

// A full set of decoded maps needs more than 300 MiB. Decode a few at a time.
// Keep the source image for a WebGL reset. Release each bitmap immediately after upload.
export function textureQueue(renderer) {
  const pending = new Map();
  let active = 0, visible = false;

  function finish(texture) {
    pending.delete(texture);
    texture.removeEventListener('dispose', cancel);
    texture.onUpdate = null;
  }
  function cancel(event) {
    finish(event.target);
  }
  function nextTexture() {
    // An RGBA map of 32 MiB or more can keep one decoder busy long after the other three finish.
    for (const texture of pending.keys()) {
      const { width, height } = texture.image;
      if (width * height >= 8 * 1024 * 1024) return texture;
    }
    return pending.keys().next().value;
  }
  function pump() {
    while (visible && active < 4 && pending.size) {
      const texture = nextTexture(), source = pending.get(texture);
      pending.delete(texture);
      active++;
      prepare(texture, source).finally(() => {
        active--;
        pump();
      });
    }
  }
  async function prepare(texture, source) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(source, {
        imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none',
      });
      // A draw or a change of circuit can finish this job before the decoder.
      if (texture.onUpdate !== finish || renderer.getContext().isContextLost()) return;
      if (!visible) {
        pending.set(texture, source);
        return;
      }
      const original = texture.image;
      try {
        texture.image = bitmap;
        uploadBitmap(renderer, texture);
      } finally {
        texture.image = original;
      }
    } catch (error) {
      // The next draw can still use the source image.
      console.warn('Time Trial could not prepare ' + texture.name + '.', error);
    } finally {
      bitmap?.close();
      if (!pending.has(texture) && texture.onUpdate === finish) finish(texture);
    }
  }
  function queue(texture, source) {
    // Three.js resizes oversized images through a canvas. That path would flip the bitmap twice.
    const limit = renderer.capabilities.maxTextureSize;
    if (texture.image.width > limit || texture.image.height > limit) return;
    texture.onUpdate = finish;
    texture.addEventListener('dispose', cancel);
    pending.set(texture, source);
    pump();
  }
  function setVisible(value) {
    visible = value;
    if (visible) pump();
  }
  return { queue, setVisible, get decoding() { return active + pending.size; } };
}

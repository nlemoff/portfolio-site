import { downloadFile } from './download.js';

const stops = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16];
const speeds = [0, 2000, 1000, 500, 250, 125, 60];
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

// Distribute opposite ray pairs over the aperture. Each pair keeps the image center stationary.
export function aperturePoint(index, samples, mm, fStop) {
  const pair = Math.floor(index / 2);
  const radius = mm / (2000 * fStop) * Math.sqrt((2 * pair + 1) / samples);
  const angle = pair * 2.39996323 + (index % 2) * Math.PI;
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
}

// Cover each part of the pixel once. The stride and sign keep the sensor pattern
// independent of the spiral on the lens, for both the 16 and 64 sample exposures.
export function sensorPoint(index, samples) {
  const side = Math.sqrt(samples), pair = Math.floor(index / 2);
  const cell = (15 * pair + 11) % (samples / 2);
  const row = Math.floor(cell / side), column = cell % side;
  const x = (row + (column + .5) / side) / side - .5;
  const y = (column + 1 - (row + .5) / side) / side - .5;
  return (index + Math.floor(pair / 8)) % 2 ? [-x, -y] : [x, y];
}

// Pair opposite times to keep the exposure centered on the selected replay frame.
// The stride spreads the first few rays over the open shutter.
export function shutterTime(index, samples, seconds) {
  const bin = (Math.floor(index / 2) * 11 + 3) % (samples / 2);
  return (index % 2 ? -1 : 1) * (bin + .5) * seconds / samples;
}

export function createPhotoMode({ renderer, optics, wake, gpuQueue, isVisible, pickFocus, onExit }) {
  const dialog = document.getElementById('photo');
  const canvas = renderer.domElement, exposure = renderer.toneMappingExposure;
  const save = dialog.querySelector('#savePhoto'), size = dialog.querySelector('#photoSize');
  const panButton = dialog.querySelector('#panPhoto'), help = dialog.querySelector('#photoHelp');
  const inputs = [...dialog.querySelectorAll('input')];
  const [focal, distance, aperture, focus, shutter, ev] = inputs;
  const lens = {};
  let drag, name, settle, frame, saving = false;
  const label = input => input.parentElement.querySelector('output');
  function stop() {
    clearTimeout(settle);
    cancelAnimationFrame(frame);
    saving = save.disabled = false;
    save.textContent = 'Save PNG';
  }

  function update() {
    stop();
    lens.mm = focal.valueAsNumber;
    lens.radius = distance.valueAsNumber;
    lens.fStop = stops[aperture.valueAsNumber];
    lens.focus = lens.radius + focus.valueAsNumber;
    const speed = speeds[shutter.valueAsNumber];
    lens.seconds = speed ? 1 / speed : 0;
    renderer.toneMappingExposure = exposure * 2 ** ev.valueAsNumber;
    label(focal).value = lens.mm + ' mm';
    label(distance).value = lens.radius.toFixed(2) + ' m';
    label(aperture).value = 'f/' + lens.fStop;
    label(focus).value = lens.focus.toFixed(2) + ' m';
    label(shutter).value = speed ? '1/' + speed + ' s' : 'Auto';
    label(ev).value = (ev.valueAsNumber > 0 ? '+' : '') + ev.valueAsNumber.toFixed(1) + ' EV';
    for (const input of inputs) input.setAttribute('aria-valuetext', label(input).value);
    wake();
  }
  function reset() {
    for (const input of inputs) input.value = input.defaultValue;
    panButton.ariaPressed = 'false';
    lens.angle = .72;
    lens.elevation = .123;
    lens.panX = lens.panY = 0;
    update();
  }
  function pan(horizontal, vertical) {
    // Convert a fraction of the image height to meters at the center of the car.
    const height = 36 * lens.radius / (lens.mm * Math.min(1.9, innerWidth / innerHeight));
    lens.panX = clamp(lens.panX + horizontal * height, -1.85, 1.85);
    lens.panY = clamp(lens.panY + vertical * height, -.8, .95);
    update();
  }
  function orbit(horizontal, vertical) {
    lens.angle += horizontal;
    lens.elevation = clamp(lens.elevation + vertical, -.098, 1.49);
    update();
  }
  function zoom(amount) {
    focal.valueAsNumber += amount;
    update();
  }
  function selectSetting(step) {
    const settings = inputs.filter(input => !input.parentElement.hidden);
    const index = settings.findIndex(input => input.parentElement.classList.contains('current'));
    const next = settings[(Math.max(0, index) + step + settings.length) % settings.length];
    for (const input of inputs) input.parentElement.classList.toggle('current', input === next);
  }

  function download() {
    // The last draw can lose the context before the browser sends the event.
    // Keep the save request so the next valid frame starts a new exposure.
    if (renderer.getContext().isContextLost()) return;
    const file = name;
    canvas.toBlob(image => {
      if (!image) {
        size.textContent = 'Could not save the image';
        return;
      }
      downloadFile(image, file);
    }, 'image/png');
    stop();
  }

  // Leave the view sharp during a drag. Once the camera stops, integrate one ray per frame.
  function develop(scene, tracking) {
    clearTimeout(settle);
    cancelAnimationFrame(frame);
    size.textContent = canvas.width + ' × ' + canvas.height;
    const move = panButton.ariaPressed === 'true' ? 'Drag to pan' : 'Drag to orbit · Shift + drag to pan';
    help.textContent = move + ' · Scroll to zoom' + (optics.canFocus ? ' · Click the car to focus' : '');
    for (const input of [aperture, focus, shutter]) input.parentElement.hidden = !optics.canFocus;
    if (dialog.querySelector('label.current').hidden) selectSetting(0);
    if (!optics.canFocus) {
      if (saving) download();
      return;
    }
    let index = 0;
    const samples = saving ? 64 : 16;
    const expose = () => {
      if (!dialog.open || !isVisible() || !optics.canFocus) return;
      if (gpuQueue.full()) {
        frame = requestAnimationFrame(expose);
        return;
      }
      const aperture = aperturePoint(index, samples, lens.mm, lens.fStop);
      const sensor = sensorPoint(index, samples);
      const time = shutterTime(index, samples, lens.seconds);
      optics.photograph(scene, ++index, { aperture, sensor, focus: lens.focus, tracking, time, interval: lens.seconds / samples });
      gpuQueue.submit();
      if (saving) save.textContent = Math.round(100 * index / samples) + '%';
      if (index < samples) frame = requestAnimationFrame(expose);
      else if (saving) download();
    };
    if (saving) frame = requestAnimationFrame(expose);
    else if (!drag) settle = setTimeout(() => { frame = requestAnimationFrame(expose); }, 180);
  }

  function open(filename) {
    name = filename;
    dialog.classList.remove('hide-tools');
    dialog.showModal();
    reset();
    return lens;
  }

  function close() {
    if (!dialog.open) return;
    dialog.close();
    stop();
    gpuQueue.reset();
    drag = null;
    optics.releasePhoto();
    renderer.toneMappingExposure = exposure;
    onExit();
  }
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('input', update);
  dialog.querySelector('#closePhoto').onclick = close;
  dialog.querySelector('#resetPhoto').onclick = reset;
  panButton.onclick = () => {
    panButton.ariaPressed = panButton.ariaPressed === 'true' ? 'false' : 'true';
    wake();
  };
  dialog.querySelector('#previousSetting').onclick = () => selectSetting(-1);
  dialog.querySelector('#nextSetting').onclick = () => selectSetting(1);
  dialog.querySelector('#hidePhoto').onclick = () => dialog.classList.add('hide-tools');
  save.onclick = () => {
    stop();
    saving = save.disabled = true;
    save.textContent = '0%';
    wake();
  };
  dialog.addEventListener('pointerdown', event => {
    if (event.target !== dialog || event.button !== 0 || !event.isPrimary) return;
    dialog.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, y: event.clientY, moved: false, pan: event.shiftKey || panButton.ariaPressed === 'true' };
  });
  dialog.addEventListener('pointermove', event => {
    if (!drag || !dialog.hasPointerCapture(event.pointerId)) return;
    const dx = drag.x - event.clientX, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    if (drag.pan) pan(dx / innerHeight, dy / innerHeight);
    else orbit(dx * 5 / innerWidth, dy * 1.9 / innerHeight);
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.moved = true;
  });
  dialog.addEventListener('pointerup', event => {
    if (!drag || drag.moved || !dialog.hasPointerCapture(event.pointerId) || !optics.canFocus ||
        dialog.classList.contains('hide-tools')) return;
    const depth = pickFocus(2 * event.clientX / innerWidth - 1, 1 - 2 * event.clientY / innerHeight);
    if (depth === null) return;
    focus.valueAsNumber = depth - lens.radius;
    update();
  });
  dialog.addEventListener('lostpointercapture', () => {
    if (drag?.moved) wake();
    else dialog.classList.remove('hide-tools');
    drag = null;
  });
  dialog.addEventListener('wheel', event => {
    event.preventDefault();
    zoom(-Math.sign(event.deltaY) * 2);
  }, { passive: false });
  dialog.addEventListener('keydown', event => {
    if (event.metaKey || event.altKey || event.ctrlKey) return;
    // The close action can remove the dialog before the game receives this same key.
    event.stopPropagation();
    const key = event.code;
    if (key === 'Escape' || key === 'KeyV') {
      event.preventDefault();
      if (!event.repeat) close();
      return;
    }
    if (key === 'KeyH' && !event.repeat) dialog.classList.toggle('hide-tools');
    if (key === 'KeyP' && !event.repeat) panButton.click();
    if (key === 'KeyR') reset();
    if (key === 'Equal' || key === 'Minus') zoom(key === 'Equal' ? 2 : -2);
    if (event.target.tagName !== 'INPUT' && key.startsWith('Arrow')) {
      event.preventDefault();
      const x = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
      const y = key === 'ArrowUp' ? 1 : key === 'ArrowDown' ? -1 : 0;
      if (event.shiftKey || panButton.ariaPressed === 'true') pan(x * .05, y * .05);
      else orbit(-x * .09, y * .045);
    }
  });
  return { open, close, develop, orbit };
}

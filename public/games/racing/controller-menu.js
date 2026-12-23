// The controller settings dialog: presets, sliders, button assignments and a live view of the inputs.
import {
  assignButton, buttonName, cleanSettings, defaultSettings, matchPreset, PRESETS, shapeStick, SLIDERS,
} from './controller.js';

const GROUPS = [
  ['Steering', [
    ['sensitivity', 'Sensitivity', 'Steering angle at full stick'],
    ['speed', 'Speed sensitivity', 'Reduces the angle as you go faster'],
    ['curve', 'Steering curve', 'Higher is finer near the center'],
    ['response', 'Steering speed', 'How fast the wheels follow the stick'],
    ['deadzone', 'Deadzone', 'Raise this if the car drifts'],
    ['outer', 'Outer deadzone', 'Full steering before the edge'],
  ]],
  ['Pedals', [
    ['throttleDeadzone', 'Throttle deadzone'],
    ['throttleCurve', 'Throttle curve', 'Higher is gentler at first'],
    ['brakeDeadzone', 'Brake deadzone'],
    ['brakeCurve', 'Brake curve', 'Higher is gentler at first'],
    ['brakeStrength', 'Brake strength', 'Lower this if the wheels lock'],
  ]],
  ['Vibration', [['vibration', 'Strength']]],
];
const ACTIONS = { throttle: 'Accelerate', brake: 'Brake / Reverse', start: 'Pause', restart: 'Restart', cam: 'Camera', line: 'Racing line' };

// `limitAt` gives the steering angle in degrees at full stick for a speed in m/s.
export function createControllerMenu({ load, save, limitAt, aided, rumble, openWheel }) {
  const dialog = document.getElementById('padSettings');
  const find = selector => dialog.querySelector(selector);
  const rows = {}, assignments = {};
  let settings, padId = '', capture = null;

  const body = find('#padRows');
  for (const [title, sliders] of GROUPS) {
    const heading = document.createElement('h3');
    heading.textContent = title;
    const grid = document.createElement('div');
    grid.className = 'pad-grid';
    for (const [key, name, hint] of sliders) {
      const label = document.createElement('label');
      label.className = 'pad-row';
      label.innerHTML = '<span></span><output></output><input type="range" step="1"><small></small>';
      label.firstChild.textContent = name;
      label.lastChild.textContent = hint ?? '';
      const input = label.querySelector('input');
      Object.assign(input, { id: 'pad-' + key, min: SLIDERS[key].min, max: SLIDERS[key].max });
      input.setAttribute('aria-label', name);
      input.addEventListener('input', () => {
        settings[key] = input.valueAsNumber;
        if (key === 'vibration') rumble(.6, 150);
        commit();
      });
      rows[key] = { input, output: label.querySelector('output') };
      grid.append(label);
    }
    body.append(heading, grid);
  }
  for (const action in ACTIONS) {
    const button = document.createElement('button');
    button.className = 'btn';
    button.dataset.action = action;
    button.innerHTML = '<span></span><b></b>';
    button.firstChild.textContent = ACTIONS[action];
    button.addEventListener('click', () => {
      capture = capture?.action === action ? null : { action, ready: false };
      refresh();
    });
    assignments[action] = button;
    find('#padButtons').append(button);
  }
  for (const button of dialog.querySelectorAll('[data-preset]')) {
    button.addEventListener('click', () => {
      Object.assign(settings, PRESETS[button.dataset.preset]);
      commit();
    });
  }
  find('#padReset').addEventListener('click', () => {
    settings = defaultSettings();
    capture = null;
    commit();
  });
  find('#padWheel').addEventListener('click', () => { dialog.close(); openWheel(); });
  // Escape stops a button assignment before it closes the menu.
  dialog.addEventListener('cancel', event => {
    if (!capture) return;
    event.preventDefault();
    capture = null;
    refresh();
  });
  dialog.addEventListener('close', () => { capture = null; });

  function commit() {
    find('#padSaved').textContent = save(settings) ? '' : 'The browser could not save. These settings apply only in this tab.';
    refresh();
  }
  function refresh() {
    const preset = matchPreset(settings), aid = aided();
    for (const button of dialog.querySelectorAll('[data-preset]')) {
      button.setAttribute('aria-pressed', button.dataset.preset === preset);
    }
    for (const key in rows) {
      const { input, output } = rows[key];
      input.value = settings[key];
      output.textContent = settings[key] + '%';
    }
    // The driver aid sets its own steering angle and speed.
    rows.speed.input.disabled = rows.response.input.disabled = aid;
    find('#padAngles').textContent = aid
      ? 'Driver aid is on. It limits the steering for you.'
      : 'Full stick: ' + [0, 50, 100].map(kmh => limitAt(kmh / 3.6).toFixed(kmh ? 1 : 0) + '° ' + (kmh ? 'at ' + kmh + ' km/h' : 'parked')).join(' · ');
    for (const action in assignments) {
      const waiting = capture?.action === action;
      assignments[action].setAttribute('aria-pressed', waiting);
      assignments[action].lastChild.textContent = waiting ? 'Press a button' : buttonName(padId, settings.buttons[action]);
    }
    let path = '';
    for (let x = 0; x <= 100; x += 2) path += (x ? 'L' : 'M') + x + ' ' + (60 - 60 * shapeStick(x / 100, settings)).toFixed(2);
    find('#padCurve').setAttribute('d', path);
  }
  return {
    get open() { return dialog.open; },
    get capturing() { return !!capture; },
    show(pad) {
      settings = cleanSettings(load());
      padId = pad.id;
      capture = null;
      find('#padName').textContent = pad.id.replace(/\s*\(.*$/, '');
      find('#padWheel').classList.toggle('hidden', !pad.canBeWheel);
      find('#padSaved').textContent = '';
      refresh();
      dialog.showModal();
      dialog.scrollTop = 0;
      (find('[data-preset][aria-pressed="true"]') || find('[data-preset]')).focus();
    },
    // `pressed` lists the buttons that are down. The button that opened the assignment must come up first.
    captureButton(pressed) {
      if (!pressed.length) { capture.ready = true; return; }
      const button = pressed.find(i => i !== 16);
      if (!capture.ready || button === undefined) return;
      assignButton(settings.buttons, capture.action, button);
      capture = null;
      commit();
    },
    live({ raw, steer, thr, brake }) {
      const dot = find('#padDot');
      dot.setAttribute('cx', Math.min(100, Math.abs(raw.steer) * 100));
      dot.setAttribute('cy', 60 - 60 * Math.abs(steer));
      const bar = find('#padSteer');
      bar.style.left = 50 + Math.min(0, -steer) * 50 + '%';
      bar.style.width = Math.abs(steer) * 50 + '%';
      find('#padThr').style.width = thr * 100 + '%';
      find('#padBrk').style.width = brake * 100 + '%';
    },
    // Left and right change a slider. Other directions move between the controls.
    navigate(direction) {
      const controls = [...dialog.querySelectorAll('.btn:enabled, input:enabled')].filter(el => el.offsetParent);
      const active = document.activeElement;
      if (active.type === 'range' && (direction === 'left' || direction === 'right')) {
        active.valueAsNumber += direction === 'left' ? -1 : 1;
        active.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      const step = direction === 'up' || direction === 'left' ? -1 : 1;
      const i = controls.indexOf(active);
      const next = controls[i < 0 ? 0 : (i + step + controls.length) % controls.length];
      next.classList.add('pf');
      next.focus();
      next.scrollIntoView({ block: 'nearest' });
    },
  };
}

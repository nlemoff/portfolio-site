// Controller tuning. Sliders hold whole percentages. The physics and the menu share these functions.
import { DELTA_MAX } from './driveline.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export const SLIDERS = {
  sensitivity: { min: 40, max: 160, value: 100 },   // steering angle at full stick
  speed: { min: 0, max: 100, value: 100 },          // how far that angle falls as speed rises
  curve: { min: 0, max: 100, value: 30 },           // finer control near the center
  response: { min: 0, max: 100, value: 70 },        // how fast the wheels follow the stick
  deadzone: { min: 0, max: 40, value: 8 },
  outer: { min: 0, max: 40, value: 4 },
  throttleDeadzone: { min: 0, max: 40, value: 3 },
  throttleCurve: { min: 0, max: 100, value: 0 },
  brakeDeadzone: { min: 0, max: 40, value: 3 },
  brakeCurve: { min: 0, max: 100, value: 0 },
  brakeStrength: { min: 20, max: 100, value: 100 },
  vibration: { min: 0, max: 100, value: 100 },
};
// Button numbers follow the standard mapping of the Gamepad API.
export const BUTTONS = { throttle: 7, brake: 6, start: 9, restart: 8, cam: 3, line: 2 };
export const PRESETS = {
  smooth: { sensitivity: 80, speed: 100, curve: 50, response: 50 },
  standard: { sensitivity: 100, speed: 100, curve: 30, response: 70 },
  direct: { sensitivity: 120, speed: 50, curve: 10, response: 90 },
};

export function defaultSettings() {
  const settings = { buttons: { ...BUTTONS } };
  for (const key in SLIDERS) settings[key] = SLIDERS[key].value;
  return settings;
}
// Replace missing or damaged values from storage with the defaults.
export function cleanSettings(saved) {
  const settings = defaultSettings();
  for (const key in SLIDERS) {
    if (Number.isFinite(saved?.[key])) settings[key] = clamp(Math.round(saved[key]), SLIDERS[key].min, SLIDERS[key].max);
  }
  for (const key in BUTTONS) {
    const button = saved?.buttons?.[key];
    if (Number.isInteger(button) && button >= 0 && button < 32) settings.buttons[key] = button;
  }
  return settings;
}
export function matchPreset(settings) {
  return Object.keys(PRESETS).find(name => Object.entries(PRESETS[name]).every(([key, value]) => settings[key] === value));
}
// Give the button to this action. The action that used it takes the previous button.
export function assignButton(buttons, action, button) {
  const other = Object.keys(buttons).find(key => key !== action && buttons[key] === button);
  if (other) buttons[other] = buttons[action];
  buttons[action] = button;
}

const travel = (x, inner, outer) => clamp((x - inner / 100) / (1 - (inner + outer) / 100), 0, 1);
const bend = (x, curve) => x ** (1 + curve / 50);
export const shapeStick = (x, s) => Math.sign(x) * bend(travel(Math.abs(x), s.deadzone, s.outer), s.curve);
export const shapeThrottle = (x, s) => bend(travel(x, s.throttleDeadzone, 0), s.throttleCurve);
export const shapeBrake = (x, s) => bend(travel(x, s.brakeDeadzone, 0), s.brakeCurve) * s.brakeStrength / 100;

// `gripAngle` is the steering angle that uses all the front grip at the current speed.
export function stickLimit(gripAngle, s) {
  const share = Math.min(1, gripAngle / DELTA_MAX);
  return Math.min(DELTA_MAX, DELTA_MAX * share ** (s.speed / 100) * s.sensitivity / 100);
}
// `slide` is the angle between the car and its direction of travel. Allow that much extra lock to catch a slide.
// Take it away as the car starts to turn back (`yawRate`). A driver reacts about 0.2 s late, and
// late counter-steer causes a second spin the other way.
export function stickSteer(angle, input, gripAngle, slide, yawRate, s, dt) {
  const limit = stickLimit(gripAngle, s), side = Math.sign(input);
  const extra = Math.max(0, Math.min(slide * side, (slide - .2 * yawRate) * side));
  const reach = Math.min(DELTA_MAX, limit + extra);
  const target = input * reach;
  const seconds = .4 * (1 - s.response / 100);
  if (!seconds) return target;
  const returning = Math.abs(target) < Math.abs(angle) || target * angle < 0;
  const step = limit / seconds * (returning ? 2 : 1) * dt;
  return angle + clamp(target - angle, -step, step);
}

export const isPlayStation = id => /054c|dualsense|dualshock|playstation|^wireless controller/i.test(id);
const shared = { 12: 'D-pad ↑', 13: 'D-pad ↓', 14: 'D-pad ←', 15: 'D-pad →', 16: 'Home' };
const sony = ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3'];
const xbox = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS'];
export function buttonName(id, button) {
  if (button === 17 && isPlayStation(id)) return 'Touchpad';
  return (isPlayStation(id) ? sony : xbox)[button] ?? shared[button] ?? 'Button ' + (button + 1);
}

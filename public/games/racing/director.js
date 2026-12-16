// Plan the cuts from the saved path. The same time selects the same shot after a seek.
export function planReplay({ d, dt }, duration) {
  const last = d.length / 3 - 1;
  const sample = seconds => Math.min(last, Math.max(0, Math.round(seconds / dt)));
  function speed(a, b) {
    const distance = Math.hypot(d[3*b] - d[3*a], d[3*b + 1] - d[3*a + 1]);
    return distance / (Math.max(1, b - a) * dt);
  }
  function approach(time) {
    const i = sample(time), a = sample(time - .48), b = sample(time + .48);
    const before = speed(a, i), after = speed(i, b);
    const angle = d[3*b + 2] - d[3*a + 2];
    const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
    return { turn, speed: (before + after) / 2, slowing: before - after, x: d[3*i], y: d[3*i + 1] };
  }

  const shots = [];
  let start = 0;
  while (start < duration) {
    const remaining = duration - start;
    const event = approach(start + Math.min(remaining / 2, 1.85));
    const bend = Math.abs(event.turn);
    // Stay with the driver during heavy braking. Give a fast pass a fixed camera.
    let choices;
    if (!shots.length) choices = ['Near'];
    else if (remaining < 5.4) choices = ['Trackside', 'Orbit'];
    else if (event.slowing > 3.2) choices = ['Driver', 'Wheel', 'Onboard'];
    else if (bend > .55) choices = ['Aerial', 'Wheel', 'Near'];
    else if (bend > .19) choices = ['Wheel', 'Orbit', 'Driver'];
    else if (event.speed > 22) choices = ['Trackside', 'Onboard', 'Orbit'];
    else choices = ['Orbit', 'Near', 'Far'];
    // Use a different camera for each of three consecutive shots.
    const recent = shots.slice(-2);
    const view = choices.find(name => !recent.some(s => s.view === name))
      ?? choices.find(name => name !== shots.at(-1).view);
    const span = view === 'Trackside' ? 3.1 : view === 'Wheel' ? 2.8 : view === 'Aerial' ? 4.9 : 4.15;
    const end = remaining < span + 2.45 ? duration : start + span;
    const shot = { view, start, end };
    if (view === 'Trackside') shot.station = approach(start + .56 * (end - start));
    shots.push(shot);
    start = end;
  }
  return seconds => shots.find(shot => seconds < shot.end) ?? shots.at(-1);
}

const unit = value => Math.min(1, Math.max(0, value));

// Each row of seats occupies a line in the world. Pan toward the nearest part of that line.
export function crowdMix(eye, right, audience) {
  if (!audience) return { pan: 0, level: 0 };
  const { center, direction, halfLength, level } = audience;
  let x = center.x - eye.x, y = center.y - eye.y, z = center.z - eye.z;
  const along = -(x * direction.x + y * direction.y + z * direction.z);
  const offset = Math.max(-halfLength, Math.min(halfLength, along));
  x += direction.x * offset;
  y += direction.y * offset;
  z += direction.z * offset;
  const range = Math.hypot(x, y, z);
  const pan = .7 * (x * right.x + y * right.y + z * right.z) / Math.max(1, range);
  return { pan, level: level * unit((180 - range) / 90) * 22 / (14 + range) };
}

// Keep the outdoor microphones separate from the car. A trackside microphone stays at the camera.
function ambience(context, master, load) {
  const wind = context.createGain(), crowd = context.createGain(), stereo = context.createStereoPanner();
  wind.gain.value = crowd.gain.value = 0;
  wind.connect(master);
  crowd.connect(stereo).connect(master);
  const loops = [];
  let cheer, reaction, rain, raining = false, rate = 1;

  async function loop(name, output) {
    const buffer = await load(name);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = rate;
    source.connect(output);
    source.start();
    loops.push(source);
  }

  let ready = Promise.allSettled([
    loop('open-air', wind), loop('grandstand', crowd), load('cheer').then(buffer => { cheer = buffer; }),
  ]).then(results => {
    // The motor and the road remain audible if a recording is unavailable.
    for (const result of results) {
      if (result.status === 'rejected') console.warn('Time Trial could not load a recording.', result.reason);
    }
    return results.every(result => result.status === 'fulfilled');
  });

  function setRain(active) {
    raining = active;
    if (!active || rain) return;
    rain = context.createGain();
    rain.gain.value = 0;
    rain.connect(master);
    ready = Promise.all([ready, loop('light-rain', rain)]).then(([ok]) => ok).catch(error => {
      console.warn('Time Trial could not load the rain recording.', error);
      return false;
    });
  }

  function celebrate() {
    if (!cheer) return;
    reaction?.stop();
    reaction = context.createBufferSource();
    reaction.buffer = cheer;
    reaction.connect(crowd);
    reaction.start(context.currentTime + .07);
  }

  function update(eye, right, audience, speed, nextRate, onboard) {
    const now = context.currentTime;
    if (nextRate !== rate) {
      rate = nextRate;
      for (const source of loops) source.playbackRate.setTargetAtTime(rate, now, .034);
    }
    const mix = crowdMix(eye, right, audience);
    const insulation = onboard ? .63 : 1;
    stereo.pan.setTargetAtTime(.77 * mix.pan, now, .067);
    crowd.gain.setTargetAtTime(.29 * mix.level * insulation, now, .084);
    wind.gain.setTargetAtTime(.081 * insulation / (1 + speed / 9), now, .11);
    const rainLevel = onboard ? .24 + .19 * unit(speed / 30) : .098;
    rain?.gain.setTargetAtTime(raining ? rainLevel : 0, now, .07);
  }

  function fade() {
    wind.gain.setTargetAtTime(0, context.currentTime, .018);
    crowd.gain.setTargetAtTime(0, context.currentTime, .018);
    rain?.gain.setTargetAtTime(0, context.currentTime, .018);
    reaction?.stop(context.currentTime + .12);
    reaction = null;
  }
  return { get ready() { return ready; }, setRain, celebrate, update, fade };
}

// The start lights and timing signals use the master bus directly.
export function vehicleSound(context, master, load) {
  const outdoor = load && ambience(context, master, load);
  const bus = context.createGain(), position = context.createStereoPanner();
  const air = context.createBiquadFilter();
  bus.gain.value = 0;
  air.type = 'lowpass';
  air.Q.value = -3;
  bus.connect(position).connect(air).connect(master);

  // The grandstand is on the left of the straight. The pit wall is closer on the right.
  const walls = context.createBiquadFilter();
  walls.type = 'lowpass';
  walls.frequency.value = 2700;
  walls.Q.value = -3;
  air.connect(walls);
  function reflection(seconds, pan) {
    const delay = context.createDelay(.14), side = context.createStereoPanner();
    delay.delayTime.value = seconds;
    side.pan.value = pan;
    walls.connect(delay).connect(side);
    return volume(side, master);
  }

  function volume(source, destination) {
    const level = context.createGain();
    level.gain.value = 0;
    source.connect(level).connect(destination);
    return level.gain;
  }
  const pits = reflection(.083, .59), stands = reflection(.114, -.54);

  function motor(partials) {
    const oscillator = context.createOscillator();
    oscillator.setPeriodicWave(context.createPeriodicWave(new Float32Array(partials.length), new Float32Array(partials)));
    oscillator.start();
    return { frequency: oscillator.frequency, level: volume(oscillator, bus) };
  }
  const rotor = motor([0, .85, 1, .29, .13, .06]);
  const field = motor([0, 1, .16, .03]);
  const stator = motor([0, 1, .21, .06]);
  const rollers = motor([0, 1, .48, .21, .08]);

  // Use the same stereo texture in live and offline audio. Leave the game's random sequence alone.
  const samples = context.createBuffer(2, 3 * context.sampleRate, context.sampleRate);
  let seed = 271;
  for (let channel = 0; channel < 2; channel++) {
    const data = samples.getChannelData(channel);
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) | 0;
      data[i] = seed / 2147483648;
    }
  }
  const textures = [];
  let textureRate = 1;
  function noise(type, hz, resonance, rate, destination = bus) {
    const source = context.createBufferSource(), filter = context.createBiquadFilter();
    source.buffer = samples;
    source.loop = true;
    source.playbackRate.value = rate;
    textures.push({ speed: source.playbackRate, rate });
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = resonance;
    source.connect(filter);
    source.start(0, rate * 2);
    return { frequency: filter.frequency, level: volume(filter, destination) };
  }

  const chain = noise('bandpass', 720, 7, .98);
  const wind = noise('lowpass', 210, -2, .73);
  const rush = noise('bandpass', 950, .76, .83);
  const road = noise('bandpass', 180, 1.12, .91);
  const spray = noise('bandpass', 2500, .87, 1);
  const tires = context.createStereoPanner(), edge = context.createStereoPanner();
  tires.connect(bus);
  edge.connect(bus);
  const scrub = noise('bandpass', 980, 3.6, .95, tires);
  const gravel = noise('lowpass', 740, -1, .87, edge);
  const curb = noise('bandpass', 123, 1.28, .79, edge);
  const impact = noise('bandpass', 99, .97, .68, edge);
  const pulse = context.createOscillator(), depth = context.createGain();
  pulse.connect(depth).connect(curb.level);
  depth.gain.value = 0;
  pulse.start();

  const previousCurbs = [true, true, true, true];
  function fade() {
    previousCurbs.fill(true);
    bus.gain.setTargetAtTime(0, context.currentTime, .018);
    outdoor?.fade();
  }
  function update(car, view, eye, lapLength, handling, { rate = 1, distance, cut, right, audience, pinionTeeth = 11, coneSide } = {}) {
    const time = context.currentTime;
    const set = (param, value, seconds = .034) => param.setTargetAtTime(value, time, seconds);
    const speed = Math.hypot(car.vx, car.vy);
    const roll = unit(speed / 5), fast = unit(speed / 43);
    const onboard = view === 'Wheel' || view === 'Onboard' || view === 'Driver';
    const trackside = view === 'Trackside';
    const aerial = view === 'Aerial';
    const damp = handling === 'damp';
    outdoor?.update(eye, right, audience, trackside ? 0 : speed, rate, onboard);

    // Slow the texture and its filter together. Otherwise the filter removes much of the sound.
    if (rate !== textureRate) {
      for (const texture of textures) set(texture.speed, texture.rate * rate);
      set(walls.frequency, 2700 * rate);
      set(spray.frequency, 2500 * rate);
      set(gravel.frequency, 740 * rate);
      set(curb.frequency, 123 * rate);
      set(impact.frequency, 99 * rate);
      textureRate = rate;
    }

    // Only a fixed microphone hears the full Doppler shift as the car passes.
    const dx = car.x - eye.x, dy = car.y + eye.z;
    const range = Math.max(1, distance ?? Math.hypot(dx, dy));
    const ahead = (dx * Math.cos(car.psi) + dy * Math.sin(car.psi)) / range;
    const side = (dy * Math.cos(car.psi) - dx * Math.sin(car.psi)) / range;
    const radial = trackside ? car.vx * ahead + car.vy * side : 0;
    const pitch = rate * 343 / (343 + radial);
    const falloff = onboard ? 0 : Math.max(0, range - 4);
    const volume = trackside ? Math.min(1.45, 15.6 / (range + 3)) : 1.2 / (1 + falloff / 19);
    const pan = trackside ? .54 * ahead * Math.tanh(side * range * .5) : (aerial ? .12 : .22) * side;
    set(bus.gain, volume);
    set(position.pan, onboard ? 0 : pan);
    const cutoff = 14500 / (1 + (trackside ? range * .072 : falloff * .055));
    set(air.frequency, Math.min(.43 * context.sampleRate, cutoff) * rate);
    const proximity = unit((90 - Math.min(car.s, lapLength - car.s)) / 44);
    set(pits, .018 + .151 * proximity, .085);
    set(stands, .011 + .096 * proximity, .085);

    // Rear wheel speed sets motor pitch even when the tires spin.
    const shaft = car.rpm / 60 * pitch, spin = unit(car.rpm / 640);
    const throttle = car.rev ? .35 : car.thr * (car.tc ?? 1);
    const load = throttle * (.59 + .41 * unit((car.ax ?? 0) / 7));
    set(rotor.frequency, shaft * 2, .022);
    set(rotor.level, spin * (.01 + .032 * load + .004 * car.brk));
    set(field.frequency, shaft * 10, .022);
    set(field.level, spin * (.002 + .009 * load));
    // A quiet upper harmonic makes torque audible before the low rotor tones reach speaker range.
    const launch = unit(car.rpm / 320) * unit((1850 - car.rpm) / 950);
    set(stator.frequency, shaft * 30, .022);
    set(stator.level, load * (.014 * launch + .003 * spin * (1 - launch)));

    // One roller meets each tooth on the motor pinion. Only a small part of the sound is periodic.
    const contact = shaft * pinionTeeth;
    set(rollers.frequency, contact, .022);
    set(rollers.level, spin * (.001 + .005 * load + .001 * car.brk));
    set(chain.frequency, Math.max(10, contact), .022);
    set(chain.level, spin * (.06 + .22 * load + .07 * car.brk));

    const airflow = fast * fast * (trackside ? .2 : aerial ? .55 : onboard ? 1.14 : .8);
    set(wind.frequency, (139 + fast * 249) * rate);
    set(wind.level, .58 * airflow);
    set(rush.frequency, (695 + 780 * fast) * rate);
    set(rush.level, .144 * airflow);
    set(road.frequency, (86 + speed * 4.9) * pitch);
    set(road.level, roll * (.17 + .32 * fast) * (onboard ? 1.13 : 1));

    // Even indices are left wheels. An unloaded tire contributes little to the sound.
    let slip = 0, tireBias = 0, offLoad = 0, curbLoad = 0, edgeBias = 0;
    let paved = 0, entry = 0;
    for (let i = 0; i < 4; i++) {
      const direction = i % 2 ? 1 : -1;
      const weight = Math.sqrt(unit((car.Fz?.[i] ?? 800) / 1000));
      if (car.off[i]) offLoad += weight;
      else {
        paved += .25;
        const slide = weight * unit((car.slip[i] - .68) * 1.5);
        slip = Math.max(slip, slide);
        tireBias += direction * slide;
      }
      if (car.kerb[i]) {
        curbLoad += weight;
        if (!previousCurbs[i]) entry += weight;
      }
      previousCurbs[i] = car.kerb[i];
      if (car.off[i] || car.kerb[i]) edgeBias += direction * weight;
    }
    // Older replays have no slip samples. Lateral acceleration still identifies the loaded side.
    const corner = paved * unit((Math.abs(car.ay) - 7) / 12);
    set(tires.pan, .37 * Math.tanh(tireBias + Math.sign(car.ay) * corner), .022);
    set(scrub.frequency, pitch * (1240 - 365 * slip - 237 * corner));
    set(scrub.level, roll * (.16 * corner + .43 * slip) * (damp ? .52 : 1), .021);
    set(spray.level, damp ? fast * (.045 + .09 * fast) * paved : 0);
    if (!cut && coneSide !== undefined) {
      entry += .83;
      edgeBias -= 1.8 * coneSide;
    }
    set(edge.pan, .63 * Math.tanh(edgeBias), .012);
    set(gravel.level, roll * offLoad * .136, .014);
    // Each axle compresses the suspension on entry. Continue the tire rumble along the curb.
    if (!cut && entry > 0 && roll > 0) {
      set(impact.level, roll * (.32 + .43 * fast) * Math.min(1.22, entry), .002 / rate);
      impact.level.setTargetAtTime(0, time + .007 / rate, .024 / rate);
    }
    const thump = roll * .49 * unit(curbLoad / 1.36);
    set(curb.level, thump, .009);
    set(depth.gain, thump * .79, .009);
    set(pulse.frequency, Math.max(4, speed) * pitch);
  }
  return { update, fade, get ready() { return outdoor?.ready; }, setRain: outdoor?.setRain, celebrate: outdoor?.celebrate };
}

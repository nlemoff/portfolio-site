// Cache the complete course at a fixed resolution. Display coordinates have a downward Y axis.
export function createTrackMap(canvas, track) {
  const { X, Y, N } = track;
  const minX = Math.min(...X), maxX = Math.max(...X);
  const minY = Math.min(...Y), maxY = Math.max(...Y);
  canvas.width = 576;
  const { width, height } = canvas;
  // Leave space for a sideways car at the barrier, beyond the centerline.
  const pad = 40;
  const scale = Math.min((width - 2 * pad) / (maxX - minX), (height - 2 * pad) / (maxY - minY));
  const mapX = x => width * .5 + (x - (minX + maxX) * .5) * scale;
  const mapY = y => height - pad - (y - minY) * scale;

  const course = document.createElement('canvas');
  course.width = width;
  course.height = height;
  const base = course.getContext('2d');
  base.lineJoin = 'round';
  base.beginPath();
  for (let i = 0; i < N; i++) base.lineTo(mapX(X[i]), mapY(Y[i]));
  base.closePath();
  base.lineWidth = 16;
  base.strokeStyle = 'rgba(4, 12, 24, .8)';
  base.stroke();
  base.lineWidth = 8;
  base.strokeStyle = '#f5f8ff';
  base.stroke();

  if (track.pit) {
    base.beginPath();
    for (const row of track.pit.rows) base.lineTo(mapX(row.x), mapY(row.y));
    base.lineWidth = 4;
    base.strokeStyle = '#ffcc42';
    base.stroke();
  }

  // Align the checkered stripe with the timing line.
  base.translate(mapX(X[0]), mapY(Y[0]));
  base.rotate(-Math.atan2(track.TY[0], track.TX[0]));
  base.fillStyle = '#080f1b';
  base.fillRect(-8, -14, 16, 28);
  base.fillStyle = '#fff';
  for (let i = 0; i < 4; i++) base.fillRect((i % 2 - 1) * 6, i * 6 - 12, 6, 6);

  const marker = new Path2D('M 22 0 L -16 15 L -10 0 L -16 -15 Z');
  const ctx = canvas.getContext('2d');
  ctx.lineJoin = 'round';
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#080f1b';
  return (car, ghost) => {
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(course, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    if (ghost) {
      ctx.beginPath();
      ctx.arc(mapX(ghost.x), mapY(ghost.y), 11, 0, 2 * Math.PI);
      ctx.fillStyle = '#72e5ff';
      ctx.stroke();
      ctx.fill();
    }
    ctx.save();
    ctx.translate(mapX(car.x), mapY(car.y));
    ctx.rotate(-car.psi);
    ctx.fillStyle = '#ffbf26';
    ctx.stroke(marker);
    ctx.fill(marker);
    ctx.restore();
  };
}

const pedalKeys = { power: 'W', brake: 'S' };
const pedalLabels = { power: 'Accelerate', coast: 'Pedals off', brake: 'Brake' };
const recoveryHints = { Grass: 'Rejoin track', 'Wrong way': 'Turn around', 'Across track': 'Line up', Reverse: 'Select drive' };

export function createInstruments(track, vehicle) {
  const drawMap = createTrackMap(document.getElementById('mapC'), track);
  const speed = document.getElementById('spd');
  const direction = document.getElementById('direction');
  const level = document.getElementById('rpmLevel');
  const cue = document.getElementById('lineCue');
  cue.classList.add('hidden');
  const pedal = document.getElementById('pedalCue');
  const key = document.getElementById('cueKey');
  const apex = document.getElementById('apexSpeed');
  let lastSpeed, lastPercent, reverse, action, ease, target, reason, device;
  // `controller` is 'wheel', the names of a controller's pedal buttons, or empty for a keyboard.
  return (car, ghost, speedKmh, advice, controller) => {
    // Show the apex speed for a brake zone. Keep it through the turn.
    const inZone = advice && (advice.brakeIn >= 0 || advice.action === 'brake' || advice.target === target);
    const apexSpeed = inZone ? advice.target : 0;
    if (action !== advice?.action || ease !== advice?.ease || reason !== advice?.reason || target !== apexSpeed || device !== controller) {
      action = advice?.action;
      ease = advice?.ease;
      target = apexSpeed;
      reason = advice?.reason;
      device = controller;
      cue.classList.toggle('hidden', !action);
      if (action) {
        cue.dataset.action = action;
        const recovery = action === 'power' && recoveryHints[reason];
        const keys = device?.power ? device : pedalKeys;
        key.textContent = device === 'wheel' ? '' : keys[action] || '';
        const backUp = reason === 'Wall ahead' && action === 'brake';
        pedal.textContent = backUp ? 'Reverse' : recovery ? 'Ease on' : ease ? 'Ease brake' : pedalLabels[action];
        apex.textContent = recovery || reason || (target ? 'Apex ≈ ' + target + ' km/h' : '');
      }
    }
    const kmh = Math.round(speedKmh);
    if (kmh !== lastSpeed) {
      speed.textContent = kmh;
      lastSpeed = kmh;
    }
    if (reverse !== car.rev) {
      reverse = car.rev;
      direction.textContent = reverse ? 'R' : 'D';
      direction.classList.toggle('reverse', reverse);
    }
    const percent = Math.min(100, Math.round(100 * car.rpm / vehicle.rpmMax));
    if (percent !== lastPercent) {
      level.style.strokeDashoffset = 100 - percent;
      level.classList.toggle('limit', percent >= 95);
      lastPercent = percent;
    }
    drawMap(car, ghost);
  };
}

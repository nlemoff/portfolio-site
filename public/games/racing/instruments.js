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

export function createInstruments(track, vehicle) {
  const drawMap = createTrackMap(document.getElementById('mapC'), track);
  const speed = document.getElementById('spd');
  const direction = document.getElementById('direction');
  const level = document.getElementById('rpmLevel');
  const cue = document.getElementById('lineCue');
  cue.classList.add('hidden');
  const pedal = document.getElementById('pedalCue');
  const apex = document.getElementById('apexSpeed');
  let lastSpeed, lastPercent, reverse, action, target, reason;
  return (car, ghost, speedKmh, advice) => {
    if (action !== advice?.action) {
      action = advice?.action;
      cue.classList.toggle('hidden', !action);
      if (action) {
        cue.dataset.action = action;
        pedal.textContent = action;
      }
    }
    if (target !== advice?.target || reason !== advice?.reason) {
      target = advice?.target;
      reason = advice?.reason;
      apex.textContent = reason || (target ? 'Apex ' + target : '');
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

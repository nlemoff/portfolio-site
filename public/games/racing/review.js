import { downloadFile } from './download.js';
import { createTrackMap } from './instruments.js';
import { lapCsv, valueAtDistance } from './telemetry.js';

const $ = id => document.getElementById(id);

function showGap(element, seconds, format) {
  element.textContent = format(Math.abs(seconds) < .0005 ? 0 : seconds);
  element.classList.toggle('ahead', seconds <= -.0005);
  element.classList.toggle('behind', seconds >= .0005);
}

function releaseReview() {
  // A replay can reopen the dialog before the previous close event arrives.
  if ($('review').open) return;
  $('lapChoices').replaceChildren();
  $('reviewSectors').replaceChildren();
  $('reviewDistance').oninput = null;
  $('watchPoint').onclick = $('saveLap').onclick = $('closeReview').onclick = null;
}

export function openReview({ track, laps, data, index, distance, spacing, fmt, fmtD, filePrefix, watch }) {
  const dialog = $('review'), slider = $('reviewDistance');
  const map = createTrackMap($('reviewMap'), track);
  const length = track.L;
  const boundaries = [0, ...track.sectors, length];
  const read = (values, at) => valueAtDistance(values, at, spacing, length);
  const choices = $('lapChoices'), sectors = $('reviewSectors');
  slider.max = length;
  slider.value = distance;
  let pointTime;

  function inspect() {
    const { tel, reference, simulated } = data[index];
    const at = slider.valueAsNumber;
    pointTime = at >= length ? laps[index].t : read(tel.t, at);
    const speed = Math.round(read(tel.spd, at));
    const target = Math.round(read(reference.spd, at));
    const refName = simulated ? 'Sim' : 'Best';
    const meters = Math.round(at) + ' m';
    $('pointTime').textContent = fmt(pointTime);
    $('pointDistance').textContent = meters;
    $('pointSpeed').textContent = speed + ' km/h';
    $('pointRef').textContent = refName + ' ' + target + ' km/h';
    $('pointGas').textContent = Math.round(100 * read(tel.thr, at)) + '%';
    $('pointBrake').textContent = Math.round(100 * read(tel.brk, at)) + '%';
    showGap($('pointGap'), pointTime - read(reference.t, at), fmtD);
    $('plotCursor').style.left = 100 * at / length + '%';
    slider.setAttribute('aria-valuetext', meters + ', ' + fmt(pointTime) + ', ' + speed + ' km/h');
    const i = Math.round(at / track.ds) % track.N;
    map({ x: track.X[i], y: track.Y[i], psi: Math.atan2(track.TY[i], track.TX[i]) });
    for (let j = 0; j < 3; j++) {
      const active = at >= boundaries[j] && (j === 2 || at < boundaries[j + 1]);
      sectors.children[j].classList.toggle('active', active);
    }
    $('watchPoint').textContent = at === 0 || at >= length ? 'Replay lap' : 'Replay from here';
  }

  function draw(id, values, base, scale) {
    const points = Array.from(values, (v, i) => {
      const x = Math.min(i * spacing, length) * 1000 / length;
      return x.toFixed(2) + ',' + (base - v * scale).toFixed(2);
    });
    $(id).setAttribute('d', 'M' + points.join('L'));
  }

  function select(lap) {
    index = lap;
    $('saveLap').disabled = !data[index].ghost?.motion;
    const { tel, reference, sectors: times } = data[index];
    for (const [i, button] of [...choices.children].entries()) {
      button.setAttribute('aria-pressed', String(i === lap));
    }
    const maxSpeed = Math.max(1, ...tel.spd, ...reference.spd);
    draw('speedLine', tel.spd, 135, 125 / maxSpeed);
    draw('refLine', reference.spd, 135, 125 / maxSpeed);
    draw('gasLine', tel.thr, 196, 50);
    draw('brakeLine', tel.brk, 196, 50);
    for (let i = 0; i < 3; i++) {
      const button = sectors.children[i];
      const ref = read(reference.t, boundaries[i + 1]) - read(reference.t, boundaries[i]);
      button.querySelector('b').textContent = times[i].toFixed(3);
      showGap(button.querySelector('span'), times[i] - ref, fmtD);
    }
    inspect();
  }

  choices.replaceChildren();
  laps.forEach((lap, i) => {
    const button = document.createElement('button');
    button.className = 'btn';
    button.innerHTML = 'Lap ' + (i + 1) + '<b>' + fmt(lap.t) + '</b>' + (lap.valid ? '' : '<span>Invalid</span>');
    button.onclick = () => select(i);
    choices.append(button);
  });
  sectors.replaceChildren();
  for (let i = 0; i < 3; i++) {
    const button = document.createElement('button');
    button.className = 'btn';
    button.innerHTML = 'S' + (i + 1) + ' <b></b><span></span>';
    button.onclick = () => {
      slider.value = boundaries[i];
      inspect();
    };
    sectors.append(button);
  }
  slider.oninput = inspect;
  dialog.onclose = releaseReview;
  $('closeReview').onclick = () => dialog.close();
  $('saveLap').onclick = () => {
    const csv = lapCsv(data[index].ghost);
    if (!csv) {
      $('saveLap').disabled = true;
      return;
    }
    const lap = laps[index];
    const result = lap.t.toFixed(3) + 's' + (lap.valid ? '' : '-invalid');
    const file = filePrefix + '-lap-' + (index + 1) + '-' + result + '.csv';
    downloadFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), file);
  };
  $('watchPoint').onclick = () => {
    dialog.close();
    watch(index, slider.valueAsNumber, slider.valueAsNumber >= length ? 0 : pointTime);
  };
  select(index);
  dialog.showModal();
  choices.children[index].focus();
}

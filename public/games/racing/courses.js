import { surveys } from './assets/courses.js';

// Keep the lap lengths and car clearance of the original game. Apply the
// same scale to the horizontal route, elevations, and timing distances.
function course(id, name, location, length, fullLength, start, sectors, approach) {
  const scale = length / fullLength;
  return {
    name, sub: location, halfW: 4, len: length, scale, approach,
    startM: start * scale, sectors: sectors.map(s => s * scale), survey: surveys[id],
  };
}

export const mappedTracks = {
  spa: course('spa', 'Spa', 'Spa-Francorchamps', 1945, 7004, 124, [2254, 5074], 34),
  monza: course('monza', 'Monza', 'Autodromo Nazionale Monza', 1722, 5793, 309, [1909, 3732], 68),
  donington: course('donington', 'Donington', 'Donington Park', 1780, 4003, 60, [941, 2641], 56),
};

export function mappedRoute({ survey, len }) {
  const N = survey.main.length;
  const X = Float64Array.from(survey.main, p => p[0]);
  const Y = Float64Array.from(survey.main, p => p[1]);
  const H = Float64Array.from(survey.main, p => p[2]);
  for (const axis of [X, Y]) {
    const center = (Math.max(...axis) + Math.min(...axis)) / 2;
    for (let i = 0; i < N; i++) axis[i] -= center;
  }
  return { N, ds: len / N, L: len, X, Y, H };
}

export function courseTerrain(track, survey) {
  const { x0, y0, dx, nx, ny, z } = survey.terrain;
  const west = track.X[0] + x0, south = track.Y[0] + y0;
  return (x, y) => {
    const u = Math.min(nx - 1, Math.max(0, (x - west) / dx));
    const v = Math.min(ny - 1, Math.max(0, (y - south) / dx));
    const i = Math.min(nx - 2, Math.floor(u)), j = Math.min(ny - 2, Math.floor(v));
    const a = i + j * nx, b = a + nx;
    const low = z[a] + (u - i) * (z[a + 1] - z[a]);
    const high = z[b] + (u - i) * (z[b + 1] - z[b]);
    return low + (v - j) * (high - low);
  };
}

// The first pair gives the ends of the divider on the track. The second
// pair follows the pit lane. Both use game meters from the timing line.
const facilities = {
  spa: {
    side: -1, divider: [-52, 150], lane: [-64, 78], rearApron: 20, entryTaper: 8,
    garage: [-10, 18.2, 54, 18], stand: [-34, 67],
  },
  monza: {
    side: -1, divider: [-34, 100], lane: [-34, 100], paintedEntry: true,
    garage: [0, 18.3, 72, 18.6], stand: [-12, 101],
  },
  donington: {
    side: 1, divider: [-26, 106], lane: [-26, 106],
    garage: [8, 18, 80, 18.2], stand: [-12, 65],
  },
};

const fraction = (v, a, b) => Math.max(0, Math.min(1, (v - a) / (b - a)));
const mix = (a, b, t) => a + t * (b - a);
function between(values, x) {
  let j = 1;
  while (j + 1 < values.length && x > values[j][0]) j++;
  const [a, low] = values[j - 1], [b, high] = values[j];
  return mix(low, high, fraction(x, a, b));
}

function divider(track, survey, site) {
  const { ds, N } = track;
  const start = Math.round(survey.branch / ds), end = Math.round(survey.merge / ds);
  const first = Math.round(site.divider[0] / ds), last = Math.round(site.divider[1] / ds);
  const open = new Uint8Array(N), separator = new Uint8Array(N);
  const width = site.side > 0 ? track.WL : track.WR;
  // At Spa, the exit runs behind the garages. Leave room for the rear wall.
  const limit = end + Math.round((site.rearApron ?? 0) / ds);
  for (let i = start; i <= limit; i++) {
    const k = (i + N) % N;
    const exit = limit === end ? last : end;
    const f = Math.min(1, (i - start) / (first - start), (limit - i) / (limit - exit));
    width[k] = mix(width[k], Math.min(width[k], 6.15), f);
    if (i >= first && i < last) separator[k] = 1;
    else if (i < end) open[k] = 1;
  }
  return { open, separator, start: start + N, end, first: first + N, last };
}

// At a junction both surfaces must have the same elevation. Find the closest
// road segment once, before the terrain, barriers, and road mesh are built.
function roadBeside(track, gates, x, y) {
  const { X, Y, N, ds } = track;
  let d = Infinity, s;
  for (let i = gates.start - N - 3; i <= gates.end + 3; i++) {
    const a = (i + N) % N, b = (a + 1) % N;
    const dx = X[b] - X[a], dy = Y[b] - Y[a];
    const t = fraction((x - X[a]) * dx + (y - Y[a]) * dy, 0, dx * dx + dy * dy);
    const r = (x - X[a] - t * dx) ** 2 + (y - Y[a] - t * dy) ** 2;
    if (r < d) {
      d = r;
      s = (i + t) * ds;
    }
  }
  return { distance: Math.sqrt(d), s };
}

function laneSections(track, data, gates, site) {
  const { survey } = data;
  const length = survey.pitLength, ds = length / (survey.pit.length - 1);
  const X = survey.pit.map(p => p[0] + track.X[0]);
  const Y = survey.pit.map(p => p[1] + track.Y[0]);
  const rows = [], last = X.length - 1;
  const [a, left, b, right] = site.garage;
  const innerStart = survey.finish + site.lane[0], innerEnd = survey.finish + site.lane[1];
  // Map pit progress onto the lap. The hairpin can be closer to a different
  // part of the lane, so a nearest-point search alone can jump across a turn.
  const progress = [[0, survey.branch], [innerStart, site.divider[0]], [survey.finish, 0],
    [innerEnd, site.divider[1]], [length, survey.merge]];
  // Tie the two paths together where the lane crosses the painted road edge.
  // At Spa this happens in the middle of a chicane.
  for (const [start, step] of [[0, 1], [last, -1]]) {
    for (let k = start; k >= 0 && k <= last; k += step) {
      const road = roadBeside(track, gates, X[k], Y[k]);
      if (road.distance < data.halfW) continue;
      progress.push([k * ds, road.s]);
      break;
    }
  }
  progress.sort((a, b) => a[0] - b[0]);
  for (let i = 0; i <= last; i++) {
    const prev = Math.max(0, i - 1), next = Math.min(i + 1, last);
    const dx = X[next] - X[prev], dy = Y[next] - Y[prev], size = Math.hypot(dx, dy);
    const x = X[i], y = Y[i], s = i * ds;
    const road = roadBeside(track, gates, x, y);
    const separate = s >= innerStart && s <= innerEnd;
    const forward = x - track.X[0];
    const apron = separate ? Math.min(fraction(forward, a - 10, a), fraction(forward, b + 10, b)) : 0;
    const door = mix(left, right, fraction(forward, a, b));
    const across = site.side > 0 ? track.WL : track.WR;
    const at = (road.s / track.ds + track.N) % track.N, k = Math.floor(at);
    const width = mix(across[k], across[(k + 1) % track.N], at - k);
    const outerRail = Math.max(3.25, width - road.distance);
    const outside = mix(outerRail, Math.max(2.9, door - 4.6 - site.side * (y - track.Y[0])), apron);
    rows.push({
      x, y, s, h: survey.pit[i][2], nx: -dy / size, ny: dx / size,
      main: between(progress, s), separate, apron,
      inside: 2.35, outside,
    });
  }
  for (let i = 0; i <= last; i++) {
    const a = rows[Math.max(0, i - 1)], b = rows[Math.min(last, i + 1)];
    rows[i].grade = (b.h - a.h) / (b.s - a.s);
  }
  for (let i = 0; i <= last; i++) {
    const a = rows[Math.max(0, i - 1)], b = rows[Math.min(last, i + 1)];
    rows[i].curvature = (b.grade - a.grade) / (b.s - a.s) / (1 + rows[i].grade ** 2) ** 1.5;
  }
  return { rows, progress };
}

export function lanePoint(row, d) {
  return { x: row.x + d * row.nx, y: row.y + d * row.ny, h: row.h };
}

// Keep the query local. Most wheel contacts have no pit candidates.
function laneProjection(rows, side, progress) {
  const cells = new Map();
  const cell = v => Math.floor(v / 16);
  for (let i = 0; i + 1 < rows.length; i++) {
    const row = rows[i], reach = Math.max(row.outside, row.inside) + 16;
    for (let x = cell(row.x - reach); x <= cell(row.x + reach); x++) {
      for (let y = cell(row.y - reach); y <= cell(row.y + reach); y++) {
        const key = x * 4096 + y;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(i);
      }
    }
  }
  return function project(x, y, margin = 0) {
    const indices = cells.get(cell(x) * 4096 + cell(y));
    if (!indices) return null;
    let best = Infinity, k, t;
    for (const i of indices) {
      const a = rows[i], b = rows[i + 1], dx = b.x - a.x, dy = b.y - a.y;
      // The normals at each end bound a strip of pavement. The closest
      // point on a chord can stay at one end as the car rounds a bend.
      const from = (x - a.x) * a.ny - (y - a.y) * a.nx;
      const to = (b.x - x) * b.ny - (b.y - y) * b.nx;
      // Only clearance checks can extend past the ends of the lane.
      if (from < 0 && (i > 0 || !margin)) continue;
      if (to < 0 && (i + 2 < rows.length || !margin)) continue;
      const u = fraction(from, 0, from + to);
      const d = (x - a.x - u * dx) ** 2 + (y - a.y - u * dy) ** 2;
      if (d < best) { best = d; k = i; t = u; }
    }
    if (best === Infinity) return null;
    const a = rows[k], b = rows[k + 1];
    const u = mix(a.nx, b.nx, t), v = mix(a.ny, b.ny, t);
    const scale = 1 / Math.sqrt(u * u + v * v);
    const nx = u * scale, ny = v * scale;
    const d = nx * (x - mix(a.x, b.x, t)) + ny * (y - mix(a.y, b.y, t));
    const width = d * side > 0 ? mix(a.outside, b.outside, t) : a.inside;
    if (best > (width + margin) ** 2) return null;
    // A timing line can fall between rows where the distance scale changes.
    const s = mix(a.s, b.s, t);
    return {
      s, main: between(progress, s), d, nx, ny,
      h: mix(a.h, b.h, t), grade: mix(a.grade, b.grade, t), curvature: mix(a.curvature, b.curvature, t),
      separate: t < .5 ? a.separate : b.separate,
    };
  };
}

export function createPitLane(track, id, data) {
  const { survey } = data, site = facilities[id];
  const gates = divider(track, survey, site);
  const { rows, progress } = laneSections(track, data, gates, site);
  const straight = rows.filter(row => row.s >= survey.entry - 8 && row.s <= survey.exit);
  const heights = straight.map(row => [row.x - track.X[0], row.h + .02]);
  const project = laneProjection(rows, site.side, progress);
  function building(x, y, margin) {
    const along = x - track.X[0], across = (y - track.Y[0]) * site.side;
    if (along > site.garage[0] - margin && along < site.garage[2] + margin &&
        across > 13 - margin && across < 31 + margin) return 'garage';
    if (along > site.stand[0] - margin && along < site.stand[1] + margin &&
        across < -15 + margin && across > -35 - margin) return 'stand';
    return null;
  }
  return {
    ...gates, rows, side: site.side, entryTaper: site.entryTaper ?? 0, garage: site.garage, stand: site.stand,
    paintedEntry: site.paintedEntry,
    entry: survey.entry, finish: survey.finish, exit: survey.exit,
    heightAtForward: x => between(heights, x),
    project, building,
    clearance: (x, y, r = 0) => !!(building(x, y, r + 2) || project(x, y, r + 2)),
  };
}

// The circuit barrier has two openings. The outer rail joins their far ends.
// The inner rail closes against the two ends of the divider.
export function pitBoundaries(track, wallAt) {
  const { pit } = track;
  const { side, rows } = pit;
  function end(k) {
    const d = side * wallAt(k, side);
    return { x: track.X[k] + d * track.NX[k], y: track.Y[k] + d * track.NY[k], h: track.H[k] };
  }
  const outer = [end(pit.start)], inner = [end(pit.first)];
  for (let i = 1; i + 1 < rows.length; i++) {
    const row = rows[i];
    const outside = lanePoint(row, side * row.outside);
    outside.apron = row.apron === 1;
    outer.push(outside);
    if (row.separate) inner.push(lanePoint(row, -side * row.inside));
  }
  outer.push(end(pit.end));
  // At the chicane the offset of the outer edge would fold back into the next turn.
  for (let i = 1; i < pit.entryTaper; i++) {
    const f = i / pit.entryTaper;
    outer[i].x = mix(outer[0].x, outer[pit.entryTaper].x, f);
    outer[i].y = mix(outer[0].y, outer[pit.entryTaper].y, f);
  }
  inner.push(end(pit.last));
  return [{ side, points: outer }, { side: -side, points: inner }];
}

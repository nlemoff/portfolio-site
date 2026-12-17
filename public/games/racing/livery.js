// The numbers and paint patterns follow the Berkeley team photos.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping } from 'three';
import { canvasTex, randomSequence } from './graphics.js';

export const LOOKS = {
  sn3: { num: '271', accent: 0xf6c32a, suit: 0x16171c, helmet: 0xf4f2ec, rough: .36 },
  sn4: { num: '257', accent: 0xf3a327, suit: 0x16171c, helmet: 0xf4f2ec, rough: .22 },
  sn5: { num: '100', accent: 0xffb829, suit: 0x16171c, helmet: 0xf4f2ec, rough: .21 },
};

const white = '#fffef5';
const gold = '#ffb52b';
const blue = '#083b93';
const ink = '#101319';
const wordmark = '100px "Times New Roman", serif';

function label(ctx, text, x, y, width, height, color = white, font = '900 100px Arial, sans-serif') {
  ctx.save();
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(text);
  ctx.translate(x, y);
  ctx.scale(width / m.width, height / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent));
  ctx.fillStyle = ctx.strokeStyle = color;
  if (font.startsWith('900')) {
    ctx.lineWidth = 3;
    ctx.strokeText(text, 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  }
  ctx.fillText(text, 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  ctx.restore();
}

function paint(ctx, path, color, stroke, width = 2) {
  const outline = new Path2D(path);
  if (color) {
    ctx.fillStyle = color;
    ctx.fill(outline);
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke(outline);
  }
}

// Each strand of 2×2 twill crosses two others. Wrap both ends at the tile boundary.
function carbon(ctx, size = 4) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = size * 4;
  const c = tile.getContext('2d');
  for (let i = -1; i < 4; i++) {
    for (let j = -1; j < 4; j++) {
      const diagonal = (i - j + 4) % 4;
      if (diagonal < 2) continue;
      const x = i * size, y = j * size, horizontal = diagonal === 3;
      const dx = horizontal ? size * 2 : 0, dy = horizontal ? 0 : size * 2;
      const fiber = c.createLinearGradient(x, y, x + dx, y + dy);
      fiber.addColorStop(0, '#101217');
      fiber.addColorStop(.44, horizontal ? '#494b51' : '#272a31');
      fiber.addColorStop(.72, horizontal ? '#36383f' : '#1a1c23');
      fiber.addColorStop(1, '#101217');
      c.fillStyle = fiber;
      c.fillRect(x, y, dx || size, dy || size);
      c.fillStyle = 'rgba(8,10,14,.28)';
      c.fillRect(x + dy / 4, y + dx / 4, dx || .7, dy || .7);
    }
  }
  return ctx.createPattern(tile, 'repeat');
}

export function carbonSkin() {
  const skin = canvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = carbon(ctx);
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(22,24,29,.32)';
    ctx.fillRect(0, 0, w, h);
  }, true);
  skin.repeat.set(8, 8);
  return skin;
}

// The motor, frame, and chain stay in the same positions above the floor.
export function floorShadow(VP, rear, front, width) {
  const columns = 192, rows = 128, data = new Uint8Array(columns * rows);
  // Sample each Gaussian once along each axis.
  const shadows = [];
  function shade(strength, radius, along, across) {
    const falloff = distance => Math.exp(-distance * distance / (radius * radius));
    const lengthwise = Float64Array.from({ length: columns }, (_, col) => {
      const x = rear + (front - rear) * (col + .5) / columns;
      return strength * falloff(along(x + VP.b, x));
    });
    const crosswise = Float64Array.from({ length: rows }, (_, row) => {
      const z = ((row + .5) / rows - .5) * width;
      return falloff(across(Math.abs(z), z));
    });
    shadows.push({ lengthwise, crosswise });
  }
  shade(.70, .114, x => x, side => Math.max(0, side-.12));
  shade(.69, .16, x => x-.226, side => Math.max(0, side-.09));
  shade(.54, .034, x => x+.112, side => Math.max(0, side-.18));
  shade(.44, .044, x => Math.max(0, Math.abs(x)-.115), side => side-.18);
  shade(.62, .031, x => Math.max(0, Math.abs(x-.041)-.123), (_, z) => z-.126);
  if (VP.id === 'sn5') shade(.65, .037, x => x+.283, side => Math.max(0, side-.157));
  shade(.64, .075, (_, x) => Math.max(0, -.36-x), side => Math.max(0, side-.28));
  shade(.40, .029, (_, x) => Math.max(0, -.53-x), side => side-width/2);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      let light = 1;
      for (let i = 0; i < shadows.length; i++) {
        const { lengthwise, crosswise } = shadows[i];
        light *= 1 - lengthwise[col] * crosswise[row];
      }
      data[row * columns + col] = Math.round(255 * light);
    }
  }
  const texture = new DataTexture(data, columns, rows, RedFormat);
  texture.repeat.set(1 / (front - rear), 1 / width);
  texture.offset.set(-rear / (front - rear), .5);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// The same lens print controls the red tint and the light from the individual LEDs.
export function signalSkin() {
  return canvasTex(256, 104, (ctx, w, h) => {
    ctx.fillStyle = '#54120e';
    ctx.fillRect(0, 0, w, h);
    for (const y of [30, 74]) {
      for (let x = 28; x < w; x += 40) {
        const lens = ctx.createRadialGradient(x, y, 0, x, y, 19);
        for (const [stop, color] of [[0,'#ffedd3'], [.23,'#ffbd78'], [.36,'#f74e2d'],
          [.68,'#b31811'], [.78,'#85110e'], [.89,'#ee482b'], [1,'#65120a']]) lens.addColorStop(stop, color);
        ctx.fillStyle = lens;
        ctx.fillRect(x-19, y-19, 38, 38);
      }
    }
    ctx.fillStyle = 'rgba(255,211,166,.13)';
    for (let i = 2; i < w; i += 4) ctx.fillRect(i, 5, 1, h-10);
  });
}

const bear = `M4 120L14 107L18 93L26 82L29 67L39 61L40 49L52 54L56 47L67 50L88 35
 Q115 11 144 18L162 26Q190 11 219 15Q252 17 268 31L273 26L279 29L275 39
 Q292 58 284 86L288 112L299 137L295 143L298 151L274 155L254 155Q245 151 259 144L268 140
 L245 119L235 104L224 117L214 134L206 150L174 150Q170 144 186 139L194 116L195 98
 Q180 106 150 101L142 122L153 140L149 144Q138 147 119 143L115 136L111 121L101 113
 L84 131L72 150L69 157L30 157Q30 150 50 145L67 118L71 95L50 108L42 121L27 127
 L18 124L10 128L6 126Z`;

function teamBadge(ctx) {
  paint(ctx, 'M-91 -15H-66L-70 0H-95Z', '#4b85c0');
  paint(ctx, 'M-70 0H-45L-49 15H-74Z', gold);
  label(ctx, 'FORMULA ELECTRIC', 20, -6, 139, 14);
  label(ctx, 'AT BERKELEY', 20, 10, 139, 11);
}

// The body texture uses millimeters along the chassis and across the shell.
// Distance zero crosses the center of the hood. The side surfaces share that origin.
export const skinBounds = { tail: -.32, length: 1.92, half: .82 };

// The side camera can fill the frame with the lettering. Both sides share one 8-bit mask.
export function sideWordmark(VP) {
  const sn3 = VP.id === 'sn3', sn4 = VP.id === 'sn4';
  const x = sn3 ? 448 : sn4 ? 421 : 847, y = sn3 ? 347 : sn4 ? 345 : 351;
  const width = 336, height = 128, pixelsPerMm = 4;
  const canvas = document.createElement('canvas');
  canvas.width = width * pixelsPerMm;
  canvas.height = height * pixelsPerMm;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.scale(pixelsPerMm, pixelsPerMm);
  ctx.translate(width / 2, height / 2);
  label(ctx, sn3 || sn4 ? 'Berkeley' : 'UC Berkeley', 0, 0, sn3 ? 265 : sn4 ? 311 : 252, 72,
    white, wordmark);
  if (sn3) label(ctx, 'UNIVERSITY OF CALIFORNIA', 0, 49, 234, 13, white, 'bold 100px "Times New Roman", serif');
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const alpha = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[4*i+3];
  const mask = new DataTexture(alpha, canvas.width, canvas.height, RedFormat);
  mask.magFilter = LinearFilter;
  mask.minFilter = LinearMipmapLinearFilter;
  mask.generateMipmaps = true;
  mask.anisotropy = 4;
  mask.needsUpdate = true;
  const bounds = [
    (x / 1000 - skinBounds.tail) / skinBounds.length, y / (skinBounds.half * 2000),
    skinBounds.length * 1000 / width, skinBounds.half * 2000 / height,
  ];
  return { mask, bounds };
}

// Reserve four alpha levels for bare carbon. Opaque paint and decals cover this mask.
export const shellWeave = { pitch: .004, mask: 4 / 255 };

export function bodySkin(VP, stripes) {
  return canvasTex(2048, 1536, (ctx, width, height) => {
    ctx.scale(width / (skinBounds.length * 1000), height / (skinBounds.half * 2000));
    ctx.translate(-skinBounds.tail * 1000, skinBounds.half * 1000);
    if (stripes) {
      ctx.fillStyle = '#d01919';
      ctx.fillRect(-320, -820, 1920, 1640);
      ctx.transform(1, 0, .4, 1, 0, 0);
      ctx.fillStyle = white;
      for (let x = -700; x < 2100; x += 122) ctx.fillRect(x, -820, 35, 1640);
      return;
    }
    const weave = carbon(ctx, shellWeave.pitch * 1000);
    function laminate(path) {
      ctx.save();
      if (path) ctx.clip(new Path2D(path));
      ctx.fillStyle = '#181a1f';
      ctx.fillRect(-320, -820, 1920, 1640);
      ctx.fillStyle = weave;
      ctx.globalAlpha = .78;
      ctx.fillRect(-320, -820, 1920, 1640);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = shellWeave.mask;
      ctx.fillStyle = '#000';
      ctx.fillRect(-320, -820, 1920, 1640);
      ctx.restore();
    }
    laminate();
    const sn3 = VP.id === 'sn3', sn4 = VP.id === 'sn4';
    const seam = sn3 ? 1336 : sn4 ? 1020 : 990;
    if (sn4) {
      ctx.fillStyle = '#0d1935';
      ctx.fillRect(375, -235, 1225, 470);
      const inset = 'M392 -94H437L792 -47Q799 -47 799 -40V40Q799 47 792 47L437 94H392Z';
      laminate(inset);
      paint(ctx, inset, null, white, 5);
    } else if (!sn3) {
      ctx.fillStyle = blue;
      ctx.fillRect(385, -254, 1200, 508);
      paint(ctx, 'M399 -213H573Q580 -213 580 -188V188Q580 213 573 213H399Z', ink, white, 6);
      laminate('M582 -102L1238 -66V66L582 102Z');
      paint(ctx, 'M582 -102L1307 -62Q1314 -62 1314 -55V55Q1314 62 1307 62L582 102Z', null, white, 7);
    }
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(1, side);
      if (sn3) {
        paint(ctx, 'M-317 252H1350L1292 502L1260 644L1170 769H-317Z', '#12274d');
        paint(ctx, 'M-317 249H335L376 192H1351L1343 251H397L372 265H-317Z', '#ffcf21');
        paint(ctx, 'M-310 262H1341L1338 274H-310Z', '#071425');
        paint(ctx, 'M-310 273H1338L1335 287H-310ZM-310 733H1222L1210 747H-310Z', '#f7c41b');
        paint(ctx, 'M-315 249L-302 262V741H-315Z', '#f7c41b');
        ctx.save();
        ctx.translate(1080, 457);
        ctx.scale(-1.44, 1.64);
        paint(ctx, bear, '#e7bb1a');
        ctx.restore();
      } else if (sn4) {
        paint(ctx, 'M-317 251H399L1365 261L1378 682L1048 752H-317Z', '#090e19');
        paint(ctx, 'M390 186Q900 188 1405 257Q1015 250 398 265Z', '#ffa824');
        const rail = 'M-307 420Q530 423 1270 693Q650 523 -307 511Z';
        paint(ctx, rail, '#fa9e20');
        paint(ctx, 'M-307 420Q530 423 1270 693', null, white, 10);
      } else {
        paint(ctx, 'M582 102L1242 66L990 130L582 159Z', gold, white, 7);
        const rail = 'M-315 415Q312 430 1065 442Q1125 445 1135 504L1141 698Q1141 732 1110 731Q449 500 -315 512Z';
        paint(ctx, rail, gold, white, 9);
        paint(ctx, 'M414 249H1092Q1235 249 1365 252Q1235 255 1092 255H414Z', white);
      }
      if (!sn3) {
        const returnEdge = ctx.createLinearGradient(1460, 0, 1530, 0);
        returnEdge.addColorStop(0, 'rgba(23,25,30,0)');
        returnEdge.addColorStop(1, '#17191e');
        ctx.fillStyle = returnEdge;
        ctx.fillRect(1460, sn4 ? 235 : 254, 140, 590);
      }
      // The floor and the wheels shield the lower edge of the tub from skylight.
      ctx.globalCompositeOperation = 'source-atop';
      const shade = ctx.createLinearGradient(0, 395, 0, 775);
      shade.addColorStop(0, 'rgba(8,9,14,0)');
      shade.addColorStop(.55, 'rgba(8,9,14,.10)');
      shade.addColorStop(1, 'rgba(6,6,9,.65)');
      ctx.fillStyle = shade;
      ctx.fillRect(-320, 395, 1920, 425);
      const recess = ctx.createRadialGradient(VP.a * 1000, 653, 45, VP.a * 1000, 653, 290);
      recess.addColorStop(0, 'rgba(7,8,10,.35)');
      recess.addColorStop(1, 'rgba(7,8,10,0)');
      ctx.fillStyle = recess;
      ctx.fillRect(385, 360, 710, 460);
      ctx.restore();
    }

    ctx.save();
    ctx.rotate(-Math.PI / 2);
    label(ctx, VP.look.num, 0, sn3 ? 745 : sn4 ? 900 : 489, sn3 ? 334 : sn4 ? 389 : 339,
      sn3 ? 172 : sn4 ? 149 : 119);
    if (sn3) {
      ctx.save();
      ctx.translate(0, 526);
      teamBadge(ctx);
      ctx.restore();
      label(ctx, 'SAE', 0, 1040, 122, 58, white, 'italic 900 100px Arial, sans-serif');
      label(ctx, 'INTERNATIONAL', 0, 1083, 99, 10);
    } else {
      const y = sn4 ? 580 : 938;
      const strip = sn4 ? 507 : 617;
      ctx.fillStyle = '#deded8';
      ctx.fillRect(-79, strip - 11, 158, 22);
      label(ctx, 'FORMULA SAE', 0, strip, 132, 13, '#1a5a7b');
      ctx.fillStyle = white;
      ctx.fillRect(-54, y - 23, 108, 46);
      label(ctx, 'SAE', 0, y - 4, 92, 24, '#1078b0', 'italic 900 100px Arial, sans-serif');
      label(ctx, 'INTERNATIONAL', 0, y + 15, 85, 7, ink);
    }
    ctx.restore();
    if (sn3) {
      ctx.fillStyle = '#171b21';
      ctx.fillRect(seam, -820, 1600 - seam, 1640);
    }
    // The nose has a recessed joint and a pair of quarter-turn fasteners.
    const joint = ctx.createLinearGradient(seam - 9, 0, seam + 7, 0);
    joint.addColorStop(0, 'rgba(4,5,9,0)');
    joint.addColorStop(.39, 'rgba(4,5,9,.45)');
    joint.addColorStop(.42, '#020308');
    joint.addColorStop(.65, '#020308');
    joint.addColorStop(.72, 'rgba(232,240,255,.44)');
    joint.addColorStop(1, 'rgba(232,240,255,0)');
    ctx.fillStyle = joint;
    ctx.fillRect(seam - 9, -820, 16, 1640);
    for (const y of [-115, 115]) {
      ctx.save();
      ctx.translate(seam - 16, y);
      const head = ctx.createLinearGradient(-5, -6, 5, 6);
      head.addColorStop(0, '#24262a');
      head.addColorStop(.42, '#bcc3cd');
      head.addColorStop(1, '#30333b');
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, 2 * Math.PI);
      ctx.fillStyle = head;
      ctx.fill();
      ctx.strokeStyle = '#070810';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.rotate(.56);
      ctx.fillStyle = '#111419';
      ctx.fillRect(-4, -1, 8, 2);
      ctx.restore();
    }
  });
}

// All coordinates in the wing atlas start at the upper left of a panel.
const panels = {
  rearLeft: [0, 0, 512, 420],
  rearRight: [512, 0, 512, 420],
  frontLeft: [0, 420, 512, 240],
  frontRight: [512, 420, 512, 240],
  frontUpper: [0, 660, 1024, 82],
  frontMiddle: [0, 742, 1024, 98],
  frontMain: [0, 840, 1024, 184],
  rearUpper: [1024, 0, 1024, 145],
  rearMiddle: [1024, 145, 1024, 145],
  rearMain: [1024, 290, 1024, 222],
  rearFace: [1024, 512, 1024, 192],
  frontInside: [1024, 704, 512, 240],
};

export function wingUv(name, u, v) {
  const [x, y, w, h] = panels[name];
  return [(x + 2 + (w - 4) * u) / 2048, 1 - (y + 2 + (h - 4) * v) / 1024];
}

function rearPlate(ctx, VP, right) {
  const sn3 = VP.id === 'sn3', sn5 = VP.id === 'sn5';
  if (sn3) {
    paint(ctx, 'M0 366Q355 365 512 275V294Q324 399 0 383Z', '#edc11a');
  } else if (sn5) {
    paint(ctx, 'M-5 255H288L262 263H-5ZM256 -4H267L210 256H199Z', white);
    paint(ctx, 'M98 435L295 200H524V435Z', gold, white, 7);
  } else {
    paint(ctx, 'M48 425Q384 289 512 74Q429 332 308 425Z', '#f7a41a');
  }
  // The SN4 number sits at the front of the plate. The other cars have it at the rear.
  ctx.save();
  if (right) {
    ctx.translate(512, 0);
    ctx.scale(-1, 1);
  }
  const rear = right ? 143 : 369, front = 512 - rear;
  if (sn3) {
    label(ctx, VP.look.num, rear, 98, 220, 127);
    label(ctx, 'cadence', front, 105, 153, 33, white, '100px Arial, sans-serif');
    label(ctx, 'BOSSARD', front, 161, 138, 20);
    label(ctx, 'SIEMENS', front, 201, 140, 22);
    label(ctx, 'Altium', rear, 203, 128, 25);
    label(ctx, 'Ansys', rear, 251, 104, 24);
    label(ctx, 'SANYO DENKI', right ? 320 : 192, 302, 214, 26);
  } else if (sn5) {
    const stack = right ? 384 : 128;
    label(ctx, VP.look.num, rear, 112, 211, 122);
    label(ctx, 'Ansys', stack, 87, 133, 31);
    label(ctx, 'signatex', stack, 152, 159, 27);
    label(ctx, 'BOSSARD', stack, 207, 145, 19);
    label(ctx, 'Altium', rear, 271, 135, 24);
    label(ctx, 'FORMULA ELECTRIC', rear, 336, 154, 18);
    label(ctx, 'AT BERKELEY', rear, 364, 129, 17);
  } else {
    label(ctx, VP.look.num, front, 117, 219, 118);
    label(ctx, 'LUCID', front, 211, 164, 21);
    label(ctx, 'SIEMENS', front, 257, 133, 23);
    label(ctx, 'BOSSARD', front, 297, 138, 19);
    label(ctx, 'signatex', rear, 73, 158, 23);
    label(ctx, 'fictiv', rear, 137, 145, 49, white, '100px Arial, sans-serif');
  }
  ctx.restore();
}

function gmBadge(ctx, x, y, w, h) {
  ctx.strokeStyle = white;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 10);
  ctx.stroke();
  label(ctx, 'gm', x, y, w * .79, h * .61);
}

// One atlas pixel is about a millimeter on an endplate. Group the marks near the exposed corners.
function edgeWear(ctx, seed, strength) {
  const random = randomSequence(seed);
  for (let i = 0; i < 12; i++) {
    const x = 2 + (i < 3 ? i * 32 : 457 * random() ** 1.7);
    const y = -1 - 5 * random() ** 2;
    const run = 20 + random() * 46, rise = random() * 4 - 2;
    const opacity = strength * (1 - x / 780) * (.76 + .24 * random());
    for (let j = 0; j < 14; j++) {
      const offset = random();
      const start = x + run * offset;
      const base = y + rise * offset + 3 * random() - 1.5;
      const chip = j >= 6;
      const width = chip ? 1 + 7 * random() : run * (.2 + .48 * random());
      const depth = chip ? 1 + 1.8 * random() : .75 + 1.65 * random();
      ctx.globalAlpha = opacity * (.52 + .48 * random());
      ctx.fillStyle = chip ? '#07090e' : 'rgba(175,174,168,.7)';
      ctx.beginPath();
      ctx.moveTo(start, base);
      ctx.lineTo(start + .28 * width, base - depth);
      ctx.lineTo(start + width, base - .55 * depth);
      ctx.lineTo(start + .6 * width, base + .25 * depth);
      ctx.fill();
      if (chip) {
        ctx.fillStyle = '#d7d5cc';
        ctx.fillRect(start, base, width * random(), 1 + random());
      }
    }
  }
}

function frontPlate(ctx, VP, right) {
  if (VP.id === 'sn4') paint(ctx, 'M-5 194Q318 67 423 3H312Q129 114 -5 188Z', gold, white, 4);
  if (VP.id === 'sn5') paint(ctx, 'M-5 215Q211 128 491 -8H378Q170 86 -5 210Z', gold, white, 4);
  ctx.save();
  if (right) {
    ctx.translate(512, 0);
    ctx.scale(-1, 1);
  }
  if (VP.id === 'sn3' && right) {
    gmBadge(ctx, 102, 109, 92, 106);
    label(ctx, 'signatex', 303, 109, 230, 53, white, '600 100px Arial, sans-serif');
  } else if (VP.id === 'sn3') {
    label(ctx, 'fictiv', 297, 102, 223, 84, white, '100px Arial, sans-serif');
  } else {
    const name = VP.id === 'sn4' && !right ? 'cadence' : 'BOSSARD';
    label(ctx, name, right ? 187 : 325, 164, 229, 42, white, '600 100px Arial, sans-serif');
  }
  ctx.restore();
  ctx.save();
  // The carbon foot covers the bottom 6 mm of the plate.
  const lip = VP.id === 'sn3' ? 228 : VP.id === 'sn4' ? 231 : 230;
  const strength = VP.id === 'sn3' ? .24 : VP.id === 'sn4' ? .39 : 1;
  ctx.translate(0, lip);
  edgeWear(ctx, Number(VP.look.num) * 65537 + (right ? 120031 : 0), strength);
  ctx.restore();
}

function frontPlane(ctx, VP, height, row) {
  // The right wing is on the left in a front view.
  if (VP.id === 'sn3') {
    if (row === 0) {
      paint(ctx, 'M106 63L151 20H183L228 63L183 106H151ZM126 63L167 93L208 63L167 33Z', white);
      label(ctx, 'RIVIAN', 167, 124, 139, 15);
      label(ctx, 'BELDEN', 167, 152, 159, 21);
      label(ctx, 'COASTAL', 857, 62, 149, 22);
      label(ctx, 'ENTERPRISES', 857, 99, 151, 18);
      label(ctx, 'Altium', 857, 142, 146, 31);
    } else if (row === 1) {
      label(ctx, 'Ansys', 158, 53, 202, 41);
      label(ctx, 'SIEMENS', 866, 53, 202, 35);
    }
  } else {
    const sn4 = VP.id === 'sn4';
    // End the inboard pinstripe just before the cutout in each flap.
    const edge = sn4 ? 8 : 92, inside = [308, 302, 287][row];
    const border = sn4 ? 5 : 7;
    const color = ctx.createLinearGradient(0, 0, 0, height);
    color.addColorStop(0, '#c97310');
    color.addColorStop(.35, sn4 ? '#f69c16' : '#ffac20');
    color.addColorStop(.76, sn4 ? '#ee9011' : '#f6a522');
    color.addColorStop(1, '#9c5109');
    for (const x of [edge, 1024 - inside]) {
      ctx.fillStyle = white;
      ctx.fillRect(x, 0, inside - edge, height);
      ctx.fillStyle = color;
      ctx.fillRect(x + border, 0, inside - edge - 2 * border, height);
    }
    if (sn4 && row === 0) {
      label(ctx, 'BOSSARD', 166, 112, 161, 24);
      label(ctx, 'fictiv', 858, 112, 123, 32);
    } else if (sn4 && row === 1) {
      label(ctx, 'Ansys', 166, 51, 164, 38);
      gmBadge(ctx, 858, 48, 82, 63);
    }
  }
  ctx.fillStyle = ink;
  ctx.fillRect(0, height - 10, 1024, 10);
  if (row === 0) {
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side < 0 ? 1024 : 0, height - 2);
      ctx.scale(side * .7, .45);
      edgeWear(ctx, Number(VP.look.num) * 4051 + side * 34603, .64);
      ctx.restore();
    }
  }
}

function rearPlane(ctx, VP, height, row) {
  const sn5 = VP.id === 'sn5';
  if (sn5 && row === 2) {
    ctx.fillStyle = '#0b2e79';
    ctx.fillRect(0, 0, 1024, height);
  }
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(512, 0);
    ctx.scale(side, 1);
    if (VP.id === 'sn4') {
      const x = 87 + row * 58;
      paint(ctx, `M${x} ${height}L${x + 58} 0H${x + 82}L${x + 24} ${height}Z`, white);
      paint(ctx, `M${x + 5} ${height}L${x + 63} 0H${x + 77}L${x + 19} ${height}Z`, gold);
    } else if (sn5 && row === 1) {
      paint(ctx, `M151 ${height}Q200 108 180 0H427Q446 113 386 ${height}Z`, gold, white, 8);
    } else if (sn5 && row === 0) {
      paint(ctx, 'M151 0H386L350 63H121Z', gold, white, 7);
    }
    ctx.restore();
  }
}

// The chase camera looks at the underside of the last flap.
function rearFace(ctx, VP) {
  const sn5 = VP.id === 'sn5';
  if (VP.id === 'sn3') {
    paint(ctx, 'M0 0H1024V16H0ZM729 35H739L718 157H708Z', '#f7c41b');
  } else if (sn5) {
    paint(ctx, 'M0 0H1024V192H0Z', '#092e79');
    paint(ctx, 'M-8 -9H97L25 202H-8ZM1028 -9H998L926 202H1028Z', gold, white, 8);
    paint(ctx, 'M671 202L741 -9H994L922 202Z', ink, white, 6);
  } else {
    paint(ctx, 'M0 0H1024V192H0Z', '#0d1935');
    paint(ctx, 'M-5 -5H85L28 197H-5ZM663 197L723 -5H747L687 197Z', '#f5a629', white, 6);
  }
  label(ctx, sn5 ? 'UC Berkeley' : 'Berkeley', 389, 98, sn5 ? 575 : 523, 121, white, wordmark);
  label(ctx, VP.look.num, 835, 96, 185, 105);
}

export function wingSkin(VP) {
  return canvasTex(2048, 1024, (ctx, width, height) => {
    ctx.fillStyle = '#14171d';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = carbon(ctx, 3);
    ctx.fillRect(0, 0, width, height);
    function panel(name, draw) {
      const [x, y, w, h] = panels[name];
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      draw(h);
      // Light falls off in the slots between the flaps and at the endplates.
      const side = name.endsWith('Left') || name.endsWith('Right');
      const shade = ctx.createLinearGradient(0, 0, side ? w : 0, h);
      shade.addColorStop(0, 'rgba(3,5,9,.23)');
      shade.addColorStop(.17, 'rgba(9,12,18,0)');
      shade.addColorStop(.62, 'rgba(5,9,15,.035)');
      shade.addColorStop(1, side ? 'rgba(3,5,9,.23)' : 'rgba(3,5,9,.36)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, w, h);
      if (!side) {
        const corners = ctx.createLinearGradient(0, 0, w, 0);
        corners.addColorStop(0, 'rgba(3,5,9,.48)');
        corners.addColorStop(.045, 'rgba(3,5,9,0)');
        corners.addColorStop(.955, 'rgba(3,5,9,0)');
        corners.addColorStop(1, 'rgba(3,5,9,.48)');
        ctx.fillStyle = corners;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();
    }
    for (const side of ['Left', 'Right']) {
      panel('rear' + side, () => rearPlate(ctx, VP, side === 'Right'));
      panel('front' + side, () => frontPlate(ctx, VP, side === 'Right'));
    }
    if (VP.id === 'sn4') panel('frontInside', h => {
      const finish = ctx.createLinearGradient(0, 0, 0, h);
      finish.addColorStop(0, '#e08711');
      finish.addColorStop(.42, '#ffb531');
      finish.addColorStop(1, '#c8720f');
      ctx.fillStyle = finish;
      ctx.fillRect(0, 4, 512, h - 10);
    });
    for (const [row, section] of ['Main', 'Middle', 'Upper'].entries()) {
      panel('front' + section, h => frontPlane(ctx, VP, h, row));
      panel('rear' + section, h => rearPlane(ctx, VP, h, row));
    }
    panel('rearFace', () => rearFace(ctx, VP));
  });
}

function tyreBrand(ctx, x) {
  // The sidewall stencil follows the radial profile of each tire.
  ctx.save();
  ctx.translate(x - 144, 0);
  ctx.scale(1.23, .79);
  const lettering = '#afaead';
  paint(ctx, 'M0 -24L10 -31L18 -24L13 -20V-4L30 -11V-24L39 -30L46 -24L41 -18V18L46 23L36 30L27 22L30 17V-2L13 5V20L18 24L8 31L0 25L3 19V-19Z', lettering);
  for (const dx of [54, 90]) {
    ctx.save();
    ctx.translate(dx, 0);
    paint(ctx, 'M0 -13L19 -22L29 -15V17L10 27L0 21ZM10 -14V16L19 20V-10Z', lettering);
    ctx.restore();
  }
  paint(ctx, 'M144 -23L151 -16L144 -11L134 -15V-5L151 3V19L134 28L122 21L129 14L141 20V9L124 0V-12Z', lettering);
  paint(ctx, 'M158 -29L165 -35L172 -29L165 -23ZM155 -14L166 -20L171 -15L168 -10V16L173 21L163 28L157 23L159 17V-9Z', lettering);
  paint(ctx, 'M176 -14L194 -23L205 -10L186 6V15L196 19L202 15L205 20L190 28L176 21ZM186 -15V-1L195 -9Z', lettering);
  paint(ctx, 'M209 -15L218 -22L224 -17L232 -22L238 -17L230 -9L224 -12V17L229 22L219 29L211 23L214 17V-9Z', lettering);
  ctx.restore();
}

export function tyreSkin(VP) {
  return canvasTex(2048, 512, (ctx, width, height) => {
    const random = randomSequence(4099);
    const shade = ctx.createLinearGradient(0, 0, 0, height);
    for (const [y, c] of [[0, '#0e0e11'], [.095, '#232325'], [.206, '#19191b'], [.26, '#302f2f'],
      [.30, '#3d3c39'], [.36, '#323232'], [.45, '#383737'], [.51, '#313132'], [.63, '#363532'],
      [.70, '#3b3a38'], [.74, '#2e2e2d'], [.794, '#19191b'],
      [.905, '#212124'], [1, '#0e0e11']]) shade.addColorStop(y, c);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, height);
    for (const inner of [false, true]) {
      ctx.save();
      if (inner) {
        ctx.translate(width, height);
        ctx.rotate(Math.PI);
      }
      for (const y of [8, 15, 18, 19, 27, 97, 105, 108, 111]) {
        ctx.fillStyle = '#0f0f13';
        ctx.fillRect(0, y, width, 1.5);
        ctx.fillStyle = '#333332';
        ctx.fillRect(0, y + 1.5, width, 1);
      }
      for (const x of [100, 1124]) {
        ctx.save();
        ctx.translate(x, 63);
        tyreBrand(ctx, 176);
        label(ctx, VP.id === 'sn3' ? '20.5 × 7.0 - 13' : '16 × 7.5 - 10', 536, 0, 182, 19, '#393839');
        label(ctx, VP.id === 'sn3' ? 'R25B' : 'R20', 775, 0, 73, 23, '#9e998d');
        label(ctx, 'FOR RACING PURPOSES ONLY', 540, 20, 160, 9, '#373638');
        ctx.restore();
      }
      // Worn stencil paint, mold marks, and the chalk lines from a tire change.
      ctx.fillStyle = '#19191b';
      for (let i = 0; i < 3900; i++) ctx.fillRect(random() * width, 28 + random() * 67, 1 + 4 * random(), random() * 2);
      for (let i = 0; i < 215; i++) ctx.fillRect(i * width / 215, 113, 2, 6);
      paint(ctx, 'M810 39L816 36L825 80L819 83Z', '#c5c5b9');
      ctx.restore();
    }
    // The slicks have no grooves. Scuff marks drift less than a millimeter across the tread.
    for (let i = 0; i < 120; i++) {
      const y = 126 + random() * 260, phase = random() * 2 * Math.PI;
      const drift = .25 + random();
      ctx.strokeStyle = random() > .6 ? 'rgba(151,145,132,.054)' : 'rgba(11,10,12,.135)';
      ctx.lineWidth = .45 + random() * 1.4;
      ctx.beginPath();
      for (let j = 0; j <= 16; j++) {
        ctx.lineTo(j * width / 16, y + drift * Math.sin(phase + j * Math.PI / 4));
      }
      ctx.stroke();
    }
    for (let i = 0; i < 4900; i++) {
      const x = random() * width, y = 121 + random() * 268;
      const length = 7 + (i < 500 ? 247 : 59) * random();
      const thickness = .35 + (i < 500 ? 3.2 : 1.3) * random();
      ctx.fillStyle = random() > .6 ? 'rgba(153,142,124,.115)' : 'rgba(6,6,7,.19)';
      ctx.fillRect(x, y, length, thickness);
      if (x + length > width) ctx.fillRect(x - width, y, length, thickness);
    }
    // Rubber debris collects near the shoulders of the slick tires.
    for (let i = 0; i < 5900; i++) {
      const x = random() * width, edge = random() < .5 ? 1 : -1;
      const y = 256 + edge * (119 - Math.pow(random(), 2) * 114);
      const size = .4 + random() * random() * 4.1;
      ctx.fillStyle = 'rgba(8,7,9,.45)';
      ctx.fillRect(x, y, size * 1.6, size);
      ctx.fillStyle = 'rgba(140,139,131,.28)';
      ctx.fillRect(x, y, size * 1.6, .8);
    }
  }, true);
}

// Average each strip along the circumference. A normal mipmap also blurs adjacent strips.
// The four channels cover 1/32, 1/16, 1/8, and 1/4 of a revolution in linear light.
export function treadWear(skin) {
  const { width, height } = skin.image;
  const rows = height / 2, columns = width / 16;
  const pixels = skin.image.getContext('2d').getImageData(0, height / 4, width, rows).data;
  const data = new Uint8Array(columns * rows * 4);
  const radius = width / 8;
  const sum = new Float32Array(width + 2 * radius + 1);
  // The neutral rubber uses the dark end of the color range. Reserve all eight bits for that range.
  const intensity = Float32Array.from({ length: 256 }, (_, i) =>
    8 * 255 * (i < 11 ? i / 3294.6 : ((i / 255 + .055) / 1.055) ** 2.4));
  for (let y = 0; y < rows; y++) {
    for (let i = 0; i < sum.length - 1; i++) {
      const x = (i + width - radius) % width;
      sum[i+1] = sum[i] + intensity[pixels[(y * width + x) * 4 + 1]];
    }
    for (let x = 0; x < columns; x++) {
      const center = radius + (x + .5) * width / columns;
      const index = ((rows - y - 1) * columns + x) * 4;
      for (let c = 0; c < 4; c++) {
        const half = (width / 64) << c;
        const mean = (sum[center + half] - sum[center - half]) / (2 * half);
        data[index+c] = Math.min(255, Math.round(mean));
      }
    }
  }
  const texture = new DataTexture(data, columns, rows);
  texture.wrapS = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

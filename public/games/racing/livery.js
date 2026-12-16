// The numbers and paint patterns follow the Berkeley team photos.
import { canvasTex, randomSequence } from './graphics.js';

export const LOOKS = {
  sn3: { num: '271', accent: 0xf6c32a, suit: 0x16171c, helmet: 0xf4f2ec, rough: .36 },
  sn4: { num: '257', accent: 0xf3a327, suit: 0x16171c, helmet: 0xf4f2ec, rough: .22 },
  sn5: { num: '100', accent: 0xffb829, suit: 0x16171c, helmet: 0xf4f2ec, rough: .21 },
};

const white = '#fffef5';
const gold = '#ffb222';
const blue = '#0b3690';
const ink = '#101319';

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

// Offset the tow by one row per column to make a 2x2 twill.
function carbon(ctx, size = 4) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = size * 4;
  const c = tile.getContext('2d');
  for (let i = -1; i < 4; i++) {
    for (let j = -1; j < 4; j++) {
      c.save();
      c.translate(i * size, j * size);
      const diagonal = (i - j + 4) % 4;
      if (diagonal === 0 || diagonal === 2) {
        if (!diagonal) c.rotate(Math.PI / 2);
        const fiber = c.createLinearGradient(0, 0, 0, size * 2);
        fiber.addColorStop(0, '#101115');
        fiber.addColorStop(.5, diagonal ? '#292b31' : '#414349');
        fiber.addColorStop(1, '#111318');
        c.fillStyle = fiber;
        c.fillRect(diagonal ? 0 : -size, 0, size, size * 2);
      }
      c.restore();
    }
  }
  return ctx.createPattern(tile, 'repeat');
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
    const weave = carbon(ctx);
    ctx.fillStyle = '#181a1f';
    ctx.fillRect(-320, -820, 1920, 1640);
    ctx.fillStyle = weave;
    ctx.fillRect(-320, -820, 1920, 1640);
    const sn3 = VP.id === 'sn3', sn4 = VP.id === 'sn4';
    const seam = sn3 ? 1260 : sn4 ? 1020 : 990;
    if (sn4) {
      ctx.fillStyle = '#0b1329';
      ctx.fillRect(375, -235, 1225, 470);
      paint(ctx, 'M392 -94H437L808 -47V47L437 94H392Z', weave, white, 5);
    } else if (!sn3) {
      ctx.fillStyle = blue;
      ctx.fillRect(385, -254, 1200, 508);
      paint(ctx, 'M399 -213H573Q580 -213 580 -188V188Q580 213 573 213H399Z', ink, white, 6);
      paint(ctx, 'M582 -102L1280 -46V46L582 102Z', weave, white, 6);
    }
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(1, side);
      if (sn3) {
        paint(ctx, 'M-317 252H1350L1292 502L1260 644L1170 769H-317Z', '#0e2045');
        paint(ctx, 'M-317 249H335L376 192H1351L1343 251H397L372 265H-317Z', '#ffcf21');
        paint(ctx, 'M-310 262H1341L1338 274H-310Z', '#071425');
        paint(ctx, 'M-310 273H1338L1335 287H-310ZM-310 733H1222L1210 747H-310Z', '#f7c41b');
        ctx.save();
        ctx.translate(1038, 473);
        ctx.scale(-1.44, 1.55);
        paint(ctx, bear, '#e7bb1a');
        ctx.restore();
      } else if (sn4) {
        paint(ctx, 'M-317 251H399L1365 261L1378 682L1048 752H-317Z', '#090e19');
        paint(ctx, 'M390 186Q900 188 1405 257Q1015 250 398 265Z', '#ffa824');
        const rail = 'M-307 420Q530 423 1270 693Q650 523 -307 511Z';
        paint(ctx, rail, '#fa9e20');
        paint(ctx, 'M-307 420Q530 423 1270 693', null, white, 10);
      } else {
        paint(ctx, 'M583 103L1279 46L587 159Z', '#ffb527', white, 7);
        const rail = 'M-315 415Q312 430 1065 442Q1125 445 1135 504L1141 698Q1141 732 1110 731Q449 500 -315 512Z';
        paint(ctx, rail, '#ffb52b', white, 9);
        paint(ctx, 'M414 252H1457', null, '#03060b', 5);
      }
      ctx.translate(sn3 ? 448 : sn4 ? 421 : 641, sn3 ? 347 : sn4 ? 345 : 351);
      ctx.scale(side, 1);
      label(ctx, sn3 || sn4 ? 'Berkeley' : 'UC Berkeley', 0, 0, sn3 ? 265 : sn4 ? 311 : 330, 72,
        white, '100px "Times New Roman", serif');
      if (sn3) label(ctx, 'UNIVERSITY OF CALIFORNIA', 0, 49, 234, 13, white, 'bold 100px "Times New Roman", serif');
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
      ctx.fillStyle = white;
      ctx.fillRect(-54, y - 23, 108, 46);
      label(ctx, 'SAE', 0, y - 4, 92, 24, '#1078b0', 'italic 900 100px Arial, sans-serif');
      label(ctx, 'INTERNATIONAL', 0, y + 15, 85, 7, ink);
    }
    ctx.restore();
    // The removable nose meets the body at a thin recessed joint.
    ctx.fillStyle = 'rgba(0,0,0,.86)';
    ctx.fillRect(seam - 2, -820, 4, 1640);
    ctx.fillStyle = 'rgba(238,241,255,.22)';
    ctx.fillRect(seam + 2, -820, 1, 1640);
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
  floor: [1024, 704, 1024, 320],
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
    paint(ctx, 'M-5 448Q100 127 524 196V448Z', gold, white, 7);
  } else {
    paint(ctx, 'M-12 454Q283 325 512 93V416Z', '#f7a41a');
  }
  // The two plates have the same cut line. The lettering must face out on both sides.
  ctx.save();
  if (right) {
    ctx.translate(512, 0);
    ctx.scale(-1, 1);
  }
  const rear = right ? 139 : 373, front = 512 - rear;
  label(ctx, VP.look.num, rear, 97, 215, 125);
  label(ctx, sn3 ? 'NVIDIA' : sn5 ? 'MOTEC' : 'fictiv', front, 102, 154, 31);
  label(ctx, sn3 ? 'Siemens' : 'signate', front, 152, 132, 24, '#d6d8dd');
  label(ctx, sn5 ? 'Berkeley' : 'LUCID', front, 205, 155, 21);
  label(ctx, 'BOSSARD', front, 249, 149, 19, '#c7cbd1');
  label(ctx, sn5 ? 'Ansys' : 'CADENCE', rear, 202, 150, 20);
  if (sn3) {
    label(ctx, 'SANYO DENKI', 211, 302, 197, 22, white, 'bold 100px Arial, sans-serif');
    label(ctx, 'Altair', rear, 257, 104, 25);
  }
  ctx.restore();
}

function frontPlate(ctx, VP, right) {
  if (VP.id === 'sn4') paint(ctx, 'M-5 194Q318 67 423 3H312Q129 114 -5 188Z', gold, white, 4);
  if (VP.id === 'sn5') paint(ctx, 'M-5 215Q211 128 491 -8H378Q170 86 -5 210Z', gold, white, 4);
  ctx.save();
  if (right) {
    ctx.translate(512, 0);
    ctx.scale(-1, 1);
  }
  if (VP.id === 'sn3') {
    ctx.strokeStyle = white;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(57, 60, 92, 114, 12);
    ctx.stroke();
    label(ctx, 'gm', 103, 114, 74, 68);
    label(ctx, 'signate', 301, 109, 224, 64, white, '600 100px Arial, sans-serif');
  } else {
    label(ctx, VP.id === 'sn4' ? 'cadence' : 'BOSSARD', right ? 187 : 325, 148, 220, 42, white, '600 100px Arial, sans-serif');
  }
  ctx.restore();
}

function frontPlane(ctx, VP, height, row) {
  const sn3 = VP.id === 'sn3';
  for (const side of [-1, 1]) {
    const x = side < 0 ? 24 : 713;
    if (!sn3) {
      ctx.fillStyle = white;
      ctx.fillRect(x, 0, 287, height);
      ctx.fillStyle = gold;
      ctx.fillRect(x + 7, 0, 273, height);
    }
    if (VP.id !== 'sn5') {
      const sponsors = sn3 ? [['ALTIUM', 'SIEMENS'], ['Ansys', 'BELDEN']] : [['BOSSARD', 'fictiv'], ['Ansys', 'gm']];
      if (row <= 1) label(ctx, sponsors[row][side > 0 ? 1 : 0], x + 144, height * .54,
        row === 1 && side > 0 && !sn3 ? 47 : 161, row ? 38 : 27);
    }
  }
  ctx.fillStyle = ink;
  ctx.fillRect(0, height - 8, 1024, 8);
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
      ctx.restore();
    }
    for (const side of ['Left', 'Right']) {
      panel('rear' + side, () => rearPlate(ctx, VP, side === 'Right'));
      panel('front' + side, () => frontPlate(ctx, VP, side === 'Right'));
    }
    for (const [row, section] of ['Main', 'Middle', 'Upper'].entries()) {
      panel('front' + section, h => frontPlane(ctx, VP, h, row));
      panel('rear' + section, h => rearPlane(ctx, VP, h, row));
    }
    panel('rearFace', height => {
      if (VP.id !== 'sn3') {
        ctx.fillStyle = VP.id === 'sn4' ? '#090f1c' : '#0a2860';
        ctx.fillRect(0, 0, 1024, height);
      }
      ctx.fillStyle = VP.id === 'sn3' ? '#f8ce2a' : gold;
      ctx.fillRect(0, 8, 1024, 10);
      ctx.fillRect(739, 52, 6, 99);
      label(ctx, 'Berkeley', 400, 109, 542, 129, white, '100px "Times New Roman", serif');
      label(ctx, VP.look.num, 852, 102, 149, 86);
    });
  });
}

function tyreBrand(ctx, x) {
  // The sidewall stencil follows the radial profile of each tire.
  ctx.save();
  ctx.translate(x - 144, 0);
  ctx.scale(1.26, 1);
  const lettering = '#d1c8ac';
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
    for (const [y, c] of [[0, '#0e0e11'], [.095, '#212124'], [.206, '#17171a'], [.26, '#29292a'],
      [.32, '#343332'], [.5, '#29292a'], [.68, '#343332'], [.74, '#29292a'], [.794, '#17171a'],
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
      for (let i = 0; i < 6500; i++) ctx.fillRect(random() * width, 28 + random() * 67, 1 + 4 * random(), random() * 2);
      for (let i = 0; i < 215; i++) ctx.fillRect(i * width / 215, 113, 2, 6);
      paint(ctx, 'M810 39L816 36L825 80L819 83Z', '#c5c5b9');
      ctx.restore();
    }
    // Directional pickup and scrub streaks on the slick tread.
    for (let i = 0; i < 5600; i++) {
      ctx.fillStyle = random() > .6 ? 'rgba(132,126,118,.08)' : 'rgba(4,4,5,.12)';
      ctx.fillRect(random() * width, 117 + random() * 278, 5 + 58 * random(), .35 + random());
    }
    for (let i = 0; i < 7600; i++) {
      const x = random() * width, edge = random() < .5 ? 1 : -1;
      const y = 256 + edge * (119 - Math.pow(random(), 2) * 114);
      const size = .4 + random() * random() * 2.2;
      ctx.fillStyle = 'rgba(8,7,9,.45)';
      ctx.fillRect(x, y, size * 1.6, size);
      ctx.fillStyle = 'rgba(140,139,131,.28)';
      ctx.fillRect(x, y, size * 1.6, .8);
    }
  }, true);
}

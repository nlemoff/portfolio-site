import * as THREE from 'three';

const turn = 2 * Math.PI;
const polar = (r, a) => new THREE.Vector2(r * Math.cos(a), r * Math.sin(a));

// A link and each sprocket use one finish. Vertex colors distinguish the cut edges and the fasteners.
function machining() {
  const xyz = [], normals = [], rgb = [], index = [], shifts = [];
  function vertex(x, y, z, nx, ny, nz, color, shift = 0) {
    xyz.push(x, y, z);
    normals.push(nx, ny, nz);
    color.toArray(rgb, rgb.length);
    shifts.push(shift);
    return shifts.length - 1;
  }
  function quad(a, b, c, d) {
    if (a !== b) index.push(a, b, c);
    if (c !== d) index.push(a, c, d);
  }
  // Generate both bevels and the wall of each opening. Keep the large faces flat.
  function plate(outside, windows, z, half, bevel, faceColor, edgeColor, shift = 0) {
    const face = new THREE.Color(faceColor), edge = new THREE.Color(edgeColor);
    const base = shifts.length, contours = [outside, ...windows];
    const inset = contours.map(loop => {
      if (THREE.ShapeUtils.isClockWise(loop) !== (loop !== outside)) loop.reverse();
      const start = shifts.length, n = loop.length;
      return loop.map((p, i) => {
        const a = p.clone().sub(loop[(i + n - 1) % n]).normalize();
        const b = loop[(i + 1) % n].clone().sub(p).normalize();
        const normal = new THREE.Vector2(a.y + b.y, -a.x - b.x).normalize();
        const q = p.clone().addScaledVector(normal, -bevel / (normal.x * a.y - normal.y * a.x));
        // The stamped plates have square shoulders on the inside and rolled outer edges.
        const low = shift > 0 ? p : q, high = shift < 0 ? p : q;
        const j = vertex(low.x, low.y, z - half, 0, 0, -1, face, shift);
        vertex(p.x, p.y, z - half + (shift > 0 ? 0 : bevel), normal.x, normal.y, 0, edge, shift);
        vertex(p.x, p.y, z + half - (shift < 0 ? 0 : bevel), normal.x, normal.y, 0, edge, shift);
        vertex(high.x, high.y, z + half, 0, 0, 1, face, shift);
        const k = i === n - 1 ? start : j + 4;
        for (let s = shift > 0 ? 1 : 0; s < (shift < 0 ? 2 : 3); s++) quad(j+s, k+s, k+s+1, j+s+1);
        return q;
      });
    });
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(inset[0], inset.slice(1))) {
      const i = base + 4*a, j = base + 4*b, k = base + 4*c;
      index.push(k, j, i, i+3, j+3, k+3);
    }
  }
  function lathe(x, y, segments, profile) {
    let before;
    for (let i = 0; i < profile.length; i++) {
      const [r, z, value] = profile[i];
      const color = new THREE.Color(value);
      const a = profile[Math.max(0, i-1)], b = profile[Math.min(profile.length-1, i+1)];
      const start = Math.atan2(z - a[1], r - a[0]), end = Math.atan2(b[1] - z, b[0] - r);
      const angle = !i ? end : i === profile.length-1 ? start :
        start + .5*Math.atan2(Math.sin(end-start), Math.cos(end-start));
      const ring = [];
      for (let j = 0; j < segments; j++) {
        const c = Math.cos(turn*j/segments), s = Math.sin(turn*j/segments);
        ring.push(!r && j ? ring[0] : vertex(x+r*c, y+r*s, z, c*Math.sin(angle), s*Math.sin(angle), -Math.cos(angle), color));
      }
      if (before) for (let j = 0; j < segments; j++) {
        const k = (j+1) % segments;
        quad(before[j], before[k], ring[k], ring[j]);
      }
      before = ring;
    }
  }
  function geometry() {
    const g = new THREE.BufferGeometry();
    g.setIndex(index);
    g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    if (shifts.some(Boolean)) {
      const alternate = new THREE.BufferAttribute(new Float32Array(xyz.length), 3);
      shifts.forEach((z, i) => alternate.setZ(i, z));
      g.morphAttributes.position = [alternate];
      g.morphTargetsRelative = true;
    }
    return g;
  }
  return { plate, lathe, geometry };
}

function rollerLink(pitch) {
  const metal = machining(), radius = .342 * pitch;
  const outline = [];
  for (const sign of [1, -1]) {
    const x = sign > 0 ? 0 : pitch;
    for (let i = 0; i <= 9; i++) {
      const a = Math.PI * i / 9;
      outline.push(new THREE.Vector2(x - sign*radius*Math.sin(a), sign*radius*Math.cos(a)));
    }
    for (let i = 1; i < 4; i++) {
      const t = i / 4;
      outline.push(new THREE.Vector2(x + sign*pitch*t, -sign*radius*(1 - .24*Math.sin(Math.PI*t)**1.5)));
    }
  }
  // Only the plates alternate. A single pin and roller fit each joint.
  for (const side of [-1, 1]) {
    metal.plate(outline, [], side*.0053, .00084, .00024, 0x95989a, 0xc2c7ca, side*.00195);
  }
  const pin = .13*pitch, roller = .284*pitch;
  const head = [[0,-.0091,0x636568], [pin*.72,-.00935,0xb5b9bb], [pin,-.00905,0xd9dcdd], [pin,-.008,0x636567]];
  metal.lathe(0, 0, 14, head);
  metal.lathe(0, 0, 14, head.reverse().map(([r,z,c]) => [r,-z,c]));
  metal.lathe(0, 0, 14, [[roller-.00035,-.00438,0x575d61], [roller,-.004,0xb0b5b7],
    [roller,.004,0xb0b5b7], [roller-.00035,.00438,0x575d61]]);
  return metal.geometry();
}

function webOpening(a, b, half) {
  const points = [polar(a, 0), polar(b, -half), polar(b, half)], ring = [];
  for (let i = 0; i < 3; i++) {
    const p = points[i], left = p.clone().lerp(points[(i+2)%3], .23);
    const right = p.clone().lerp(points[(i+1)%3], .23);
    for (let k = 0; k <= 3; k++) {
      const t = k / 3;
      ring.push(left.clone().lerp(p, t).lerp(p.clone().lerp(right, t), t));
    }
  }
  return ring;
}

function sprocket(teeth, radius, pitch, bore) {
  const metal = machining(), rim = [], windows = [];
  const step = turn / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = step * i;
    rim.push(polar(radius+.145*pitch, a-.5*step), polar(radius+.128*pitch, a-.436*step));
    // Each roller seats at the bottom of a radiused tooth space.
    for (let j = -4; j <= 4; j++) {
      const t = Math.PI*j/8;
      const p = new THREE.Vector2(radius-.307*pitch*Math.cos(t), .307*pitch*Math.sin(t));
      rim.push(p.rotateAround(new THREE.Vector2(), a));
    }
    rim.push(polar(radius+.128*pitch, a+.436*step));
  }
  windows.push(Array.from({ length: 48 }, (_, i) => polar(bore, turn*i/48)));
  if (teeth > 20) {
    // The back of the sprocket is visible through the frame. The carrier supports the bolt circle.
    metal.lathe(0, 0, 64, [[bore,-.0072,0x4e5153], [bore+.0027,-.0072,0x91979a],
      [bore+.0035,-.00595,0x656a6d], [.057,-.00595,0x52585b], [.058,-.0051,0x989b9f], [.058,-.0031,0x353638]]);
    const large = webOpening(.057, radius-.66*pitch, .215);
    const small = webOpening(radius-.97*pitch, .061, .113);
    for (let i = 0; i < 10; i++) {
      const a = turn*i/10, center = new THREE.Vector2();
      windows.push(large.map(p => p.clone().rotateAround(center, a+turn/20)),
        small.map(p => p.clone().rotateAround(center, a)));
      const bolt = polar(.052, a);
      metal.lathe(bolt.x, bolt.y, 6, [[0,-.008,0x6f757a], [.0018,-.008,0xaeb1b1],
        [.002,-.00772,0x42484a], [.00395,-.00772,0xb8bdbf], [.00445,-.0073,0x92969a], [.00445,-.0058,0x55585c]]);
      metal.lathe(bolt.x, bolt.y, 16, [[.0056,.0031,0x4f5455], [.0056,.004,0x8c9093],
        [.0052,.00435,0xd1d4d6], [.0038,.00435,0x93989b]]);
      metal.lathe(bolt.x, bolt.y, 6, [[.00445,.0042,0x777e85], [.00445,.00675,0xc0c5c9],
        [.00394,.00717,0xe4e5e5], [.00245,.00717,0xb1b6b9], [.00245,.0052,0x45494e], [0,.0052,0x14171b]]);
    }
  } else {
    metal.lathe(0, 0, 48, [[bore,-.006,0x414547], [bore+.003,-.0055,0x969da1], [bore+.003,-.0031,0x575c60]]);
  }
  metal.plate(rim, windows, 0, .00325, .00038, 0x565355, 0x9ba0a1);
  metal.lathe(0, 0, 48, [[bore+.003,.0031,0x414547], [bore+.003,.0052,0x575c60],
    [bore+.0026,.00565,0x989d9e], [bore,.00565,0x747a7b]]);
  return metal.geometry();
}

// The closed chain needs an even link count. The tooth ratios round to the original 3.54 and 2.91 reductions.
function pitchPath(dx, dy, teeth, driver, count) {
  const step = turn / teeth, driveStep = turn / driver;
  const rear = .5 / Math.sin(step / 2), front = .5 / Math.sin(driveStep / 2);
  const ratio = 2 * (rear - front), delta = (teeth - driver) / Math.PI;
  let arc = 1.2;
  for (let i = 0; i < 5; i++) {
    const t = Math.tan(arc);
    arc -= (ratio*t + teeth - delta*arc - count) / (ratio*(1+t*t) - delta);
  }
  const pitch = 2 * Math.hypot(dx,dy) * Math.cos(arc) / ratio;
  const radius = pitch * rear, pinion = pitch * front;
  const tangent = Math.atan2(dy, dx), upper = tangent + arc, lower = tangent - arc;
  const rearEnd = (turn - 2*arc) / step, span = .5*ratio*Math.tan(arc);
  const frontStart = rearEnd + span, frontEnd = count - span;
  const left = polar(radius, lower), right = polar(pinion, upper).add(new THREE.Vector2(dx, dy));
  const out = polar(1, lower+Math.PI/2), back = polar(1, upper+Math.PI/2);
  const pins = new Float64Array(2*count + 2);
  // A pin that crosses a tangent travels partly along a chord. Distribute the correction along the straight run.
  function chord(r, angle, fraction) {
    const t = fraction - Math.floor(fraction), h = r*(1-Math.cos(angle*t));
    return Math.sqrt(pitch*pitch - h*h) - r*Math.sin(angle*t) - pitch*(1-t);
  }
  function place(phase) {
    const a = chord(radius, step, rearEnd - phase), b = chord(pinion, driveStep, phase - frontStart);
    const c = chord(pinion, driveStep, frontEnd - phase), d = chord(radius, step, phase);
    for (let i = 0; i < count; i++) {
      const u = (i + phase) % count;
      let x, y;
      if (u < rearEnd) {
        const angle = upper + step*u;
        x = radius*Math.cos(angle);
        y = radius*Math.sin(angle);
      } else if (u < frontStart) {
        const dist = a + (u-rearEnd)*(pitch - (a+b)/span);
        x = left.x + out.x*dist;
        y = left.y + out.y*dist;
      } else if (u < frontEnd) {
        const angle = lower + driveStep*(u-frontStart);
        x = dx + pinion*Math.cos(angle);
        y = dy + pinion*Math.sin(angle);
      } else {
        const dist = c + (u-frontEnd)*(pitch - (c+d)/span);
        x = right.x + back.x*dist;
        y = right.y + back.y*dist;
      }
      pins[2*i] = x;
      pins[2*i+1] = y;
    }
    pins[2*count] = pins[0];
    pins[2*count+1] = pins[1];
  }
  return { pitch, radius, pinion, rearAngle: upper, motorAngle: lower - frontStart*driveStep, pins, place };
}

// Three.js skips per-instance morph weights in ray tests. Include each visible shape for photo focus.
export function enableInstanceFocus(instances) {
  const part = new THREE.Mesh(instances.geometry, instances.material);
  instances.raycast = (ray, hits) => {
    for (let i = 0; i < instances.count; i++) {
      instances.getMatrixAt(i, part.matrixWorld);
      part.matrixWorld.premultiply(instances.matrixWorld);
      instances.getMorphAt(i, part);
      const first = hits.length;
      part.raycast(ray, hits);
      for (let j = first; j < hits.length; j++) {
        hits[j].instanceId = i;
        hits[j].object = instances;
      }
    }
  };
}

export function pinionTeeth(id) {
  return id === 'sn3' ? 13 : 11;
}

export function finalDrive(body, axle, motor, z, id) {
  const sn3 = id === 'sn3';
  const teeth = sn3 ? 46 : 32, driver = pinionTeeth(id), count = sn3 ? 60 : 46;
  const dx = motor[0] - axle[0], dy = motor[1] - axle[1];
  const path = pitchPath(dx, dy, teeth, driver, count);
  const { pitch, radius, pinion, pins } = path;
  const finish = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .76, roughness: .33 });
  const gear = new THREE.Mesh(sprocket(teeth, radius, pitch, .0441), finish);
  const input = new THREE.Mesh(sprocket(driver, pinion, pitch, .0141), finish);
  const links = new THREE.InstancedMesh(rollerLink(pitch), finish, count);
  gear.name = 'Rear sprocket';
  input.name = 'Motor pinion';
  links.name = 'Drive chain';
  gear.position.set(...axle, z);
  input.position.set(...motor, z);
  links.position.copy(gear.position);
  for (const part of [gear, input, links]) {
    part.userData.moving = true;
    part.receiveShadow = true;
    body.add(part);
  }
  links.boundingSphere = new THREE.Sphere(new THREE.Vector3(dx/2, dy/2, 0), .5*Math.hypot(dx,dy)+radius+pitch);
  links.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const shape = { morphTargetInfluences: [1] };
  for (let i = 0; i < count; i++) {
    shape.morphTargetInfluences[0] = i % 2;
    links.setMorphAt(i, shape);
  }
  links.morphTexture.needsUpdate = true;
  enableInstanceFocus(links);
  const data = links.instanceMatrix.array;
  let previous;
  function update(angle) {
    if (angle === previous) return;
    previous = angle;
    gear.rotation.z = path.rearAngle + angle;
    input.rotation.z = path.motorAngle + angle * teeth / driver;
    // Use absolute wheel angles so a replay seek returns each pin to its original position.
    path.place((angle * teeth / turn % count + count) % count);
    for (let i = 0; i < count; i++) {
      const j = i*2, k = i*16;
      const c = (pins[j+2] - pins[j]) / pitch, s = (pins[j+3] - pins[j+1]) / pitch;
      data[k] = data[k+5] = c;
      data[k+1] = s;
      data[k+4] = -s;
      data[k+12] = pins[j];
      data[k+13] = pins[j+1];
    }
    links.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return update;
}

import * as THREE from 'three';
import { randomSequence } from './graphics.js';

// The air moves at two different speeds through each plume. Use a small noise
// texture so the cost of the turbulence stays low near the camera.
function turbulence() {
  const random = randomSequence(127);
  const pixels = Uint8Array.from({ length: 128 * 128 }, () => random() * 256);
  const texture = new THREE.DataTexture(pixels, 128, 128, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const vertexShader = `
  attribute vec4 center, velocity, plume;
  varying vec2 local;
  varying vec4 state;
  varying float ground;
  void main() {
    vec4 point = modelViewMatrix * vec4(center.xyz, 1.);
    local = position.xy;
    state = plume;
    state.w *= smoothstep(.25, 1.3, -point.z);
    vec2 delta = position.xy * center.w;
    if (plume.x > 1.5) {
      vec2 speed = (modelViewMatrix * vec4(velocity.xyz, 0.)).xy;
      vec2 axis = speed / max(.0001, length(speed));
      delta = vec2(axis.y, -axis.x) * position.x * center.w + speed * .010 * (position.y - 1.);
    }
    ground = center.y - velocity.w + dot(delta, viewMatrix[1].xy);
    point.xy += delta;
    gl_Position = projectionMatrix * point;
  }`;

const fragmentShader = `
  uniform sampler2D turbulence;
  uniform vec3 irradiance;
  varying vec2 local;
  varying vec4 state;
  varying float ground;
  void main() {
    float age = state.y;
    if (state.x > 1.5) {
      float core = 1. - smoothstep(.05, 1., abs(local.x));
      float heat = max(0., 1. - age) * (.5 + .5 * local.y);
      gl_FragColor = vec4(mix(vec3(2.,.24,.025), vec3(8.,4.,1.), heat), core * heat);
    } else {
      vec2 p = local * .031 + vec2(state.z, age * -.026);
      float noise = texture2D(turbulence, p).r * .55
        + texture2D(turbulence, p * 2.7 + age * .036).r * .3
        + texture2D(turbulence, p * 6.4).r * .15;
      float cloud = 1. - smoothstep(.04, .96, dot(local, local) + .66 * (.5 - noise));
      float density = cloud * smoothstep(0., .09, ground) * smoothstep(0., .065, age) * (1. - age) * state.w;
      vec3 color = irradiance * mix(vec3(.75,.77,.8), vec3(.42,.286,.158), state.x);
      gl_FragColor = vec4(color * (.62 + .48 * noise + .19 * local.y), density * (.14 + .31 * noise));
    }
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const SMOKE = 0, DUST = 1, SPARK = 2;

// Use one draw for the fine droplets and the thin mist between them.
function createWaterSpray(group, noise) {
  const lifetime = .18, maxRate = 960;
  const capacity = 4 * (1 + Math.ceil(maxRate * lifetime));
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2, 2));
  const data = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * 12), 12);
  data.setUsage(THREE.DynamicDrawUsage);
  const origin = new THREE.InterleavedBufferAttribute(data, 4, 0);
  const launch = new THREE.InterleavedBufferAttribute(data, 4, 4);
  const travel = new THREE.InterleavedBufferAttribute(data, 4, 8);
  geometry.setAttribute('origin', origin);
  geometry.setAttribute('launch', launch);
  geometry.setAttribute('travel', travel);
  const clock = { value: 0 };
  const scatter = new THREE.Color(.82, .91, 1);
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { clock, lifetime: { value: lifetime }, turbulence: noise, scatter: { value: scatter } },
    defines: { DROP_FRACTION: .55 },
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute vec4 origin, launch, travel;
      uniform float clock, lifetime;
      varying vec2 local;
      varying vec3 light;
      void main() {
        float seconds = max(0., clock - origin.w);
        float age = seconds / lifetime;
        // Integrate gravity and air resistance from the instant the drop left the tire.
        const float dragRate = 3.6;
        float drag = exp(-dragRate * seconds);
        float flight = (1. - drag) / dragRate;
        vec3 drop = origin.xyz + launch.xyz * flight;
        drop.y += (flight - seconds) * (9.81 / dragRate);
        vec3 relative = launch.xyz * drag - travel.xyz;
        relative.y -= 9.81 * flight;
        vec4 point = modelViewMatrix * vec4(drop, 1.);
        // A drop that approaches the camera also moves away from the image center.
        vec3 velocity = mat3(modelViewMatrix) * relative;
        vec2 motion = velocity.xy + point.xy * velocity.z / max(.1, -point.z);
        float speed = length(motion);
        vec2 axis = speed > .001 ? motion / speed : vec2(0., 1.);
        float seed = launch.w;
        bool mist = seed > DROP_FRACTION;
        float radius = mist ? .076 + .17 * age : .00045 + .0017 * seed;
        // Spread a distant glint over a pixel and reduce its opacity by the same ratio.
        float width = max(radius, -point.z / (1080. * projectionMatrix[1][1]));
        float extent = max(width, speed * (mist ? .009 : .0017 + seed * .0016));
        local = position.xy;
        point.xy += axis * local.y * extent + vec2(axis.y, -axis.x) * local.x * width;
        float fade = smoothstep(0., .045, age) * (1. - smoothstep(.12, 1., age));
        fade *= smoothstep(.25, 1.25, -point.z);
        light = vec3(seed, travel.w * fade * (mist ? .041 : .16) * radius / width, age);
        gl_Position = projectionMatrix * point;
      }`,
    fragmentShader: `
      uniform sampler2D turbulence;
      uniform vec3 scatter;
      varying vec2 local;
      varying vec3 light;
      void main() {
        float r2 = dot(local, local);
        float feather = 1. - smoothstep(0., 1., r2);
        float brightness = .83 + light.x;
        if (light.x > DROP_FRACTION) {
          vec2 p = local * .038 + vec2(light.x * 4., light.z * -.046);
          float density = texture2D(turbulence, p).r + .48 * texture2D(turbulence, p * 3.1).r;
          feather *= exp(-1.7 * r2) * density;
          brightness = .72;
        }
        gl_FragColor = vec4(scatter * brightness, light.y * feather);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.name = 'Tire spray';
  mesh.frustumCulled = false;
  group.add(mesh);

  const emitted = new Float64Array(4);
  let random;
  function clear() {
    mesh.visible = false;
    geometry.instanceCount = 0;
    clock.value = 0;
    emitted.fill(0);
    random = randomSequence(491);
  }
  clear();

  function update(car, model, dt, lightSpray) {
    if (!(dt > 0)) return;
    lightSpray(model.g.position, scatter);
    clock.value += dt;
    let count = geometry.instanceCount;
    for (let i = count - 1; i >= 0; i--) {
      if (clock.value - origin.getW(i) < lifetime) continue;
      count--;
      if (i !== count) data.copyAt(i, data, count);
    }
    const c = Math.cos(car.psi), s = Math.sin(car.psi);
    const slope = Math.tan(model.g.rotation.z), bank = Math.tan(model.g.rotation.x);
    // The car measures lateral speed to the left. The model's positive Z axis points right.
    for (let i = 0; i < 4; i++) {
      const wheel = model.wheels[i];
      const vx = car.vx + car.r * wheel.z, vy = car.vy + car.r * wheel.x;
      const speed = Math.hypot(vx, vy);
      if (car.off[i] >= 1 || wheel.load <= 0 || speed <= 5) {
        emitted[i] = 0;
        continue;
      }
      const intensity = Math.min(1, (speed - 5) / 28) * Math.sqrt(Math.min(1, wheel.load / 1100));
      const frequency = maxRate * intensity * (1 - car.off[i]);
      const angle = wheel.steer.rotation.y, cs = Math.cos(angle), sn = Math.sin(angle);
      const direction = vx * cs + vy * sn < 0 ? -1 : 1;
      emitted[i] += frequency * Math.min(dt, lifetime);
      while (emitted[i] >= 1 && count < capacity) {
        // Backtrack to the contact patch at each emission time, even on a slow display.
        emitted[i]--;
        const age = emitted[i] / frequency;
        const side = (random() < .5 ? -1 : 1) * (.044 + .045 * random());
        const dx = -.11 * cs * direction - sn * side - vx * age;
        const dy = -.11 * sn * direction + cs * side - vy * age;
        const x = wheel.x + dx, y = dy - wheel.z;
        const height = wheel.height + .032 + slope * dx + bank * dy;
        origin.setXYZW(count, car.x + c * x - s * y, height, -car.y - s * x - c * y, clock.value - age);
        const along = speed * direction * (.14 + .23 * random());
        const across = side * (9 + 22 * intensity * random());
        const u = along * cs - across * sn, v = along * sn + across * cs;
        const lift = .9 + intensity * (.6 + 1.5 * random());
        launch.setXYZW(count, c * u - s * v, lift + slope * u + bank * v, -s * u - c * v, random());
        travel.setXYZW(count, c * vx - s * vy, slope * vx + bank * vy, -s * vx - c * vy, intensity);
        count++;
      }
    }
    geometry.instanceCount = count;
    mesh.visible = count > 0;
    if (mesh.visible) data.needsUpdate = true;
  }
  return { update, clear };
}

export function createSpray(group) {
  const capacity = 280;
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2, 2));
  function instances(name, size) {
    const data = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
    geometry.setAttribute(name, data.setUsage(THREE.DynamicDrawUsage));
    return data;
  }
  const center = instances('center', 4), velocity = instances('velocity', 4), plume = instances('plume', 4);
  const irradiance = new THREE.Color();
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms: { turbulence: { value: turbulence() }, irradiance: { value: irradiance } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  }));
  mesh.name = 'Tire smoke, dust and sparks';
  mesh.frustumCulled = false;
  mesh.visible = false;
  geometry.instanceCount = 0;
  group.add(mesh);

  const particles = Array.from({ length: capacity }, () => ({
    point: new THREE.Vector3(), speed: new THREE.Vector3(), life: 0,
  }));
  const emitted = new Float32Array(4);
  let next = 0, random = randomSequence(347);
  function emit(kind, x, y, road, strength = 1) {
    const p = particles[next];
    next = (next + 1) % capacity;
    const spark = kind === SPARK;
    p.kind = kind;
    p.road = road;
    p.seed = random();
    p.strength = strength;
    p.life = p.duration = (spark ? .32 : .96) * (.82 + .47 * p.seed);
    p.point.set(x, road + (spark ? .36 : .13), -y);
    const spread = spark ? 10 : 1.8;
    p.speed.set((random() - .5) * spread, (.5 + random()) * (spark ? 2.8 : .76), (random() - .5) * spread);
    mesh.visible = true;
    return p;
  }

  function impact(car, road) {
    const side = Math.sign(car.d) * .69;
    for (let i = 0; i < Math.min(32, car.impact * 3); i++) {
      emit(SPARK, car.x + car.nx * side, car.y + car.ny * side, road);
    }
  }

  // Slip at the force peak leaves a mark. Sustained sliding beyond that point also produces smoke.
  function tire(i, car, wheel, speed, dt) {
    const grass = car.off[i];
    const smoke = (1 - grass) * THREE.MathUtils.smoothstep(car.slip[i], 1.22, 3.6);
    const off = grass > smoke;
    const slide = off ? grass : smoke;
    if (!slide || speed <= 4 || wheel.load <= 0) {
      emitted[i] = 0;
      return;
    }
    const rate = off ? 36 : 30;
    const pressure = Math.sqrt(Math.min(1, wheel.load / 900));
    const strength = slide * pressure * Math.min(1, (speed - 4) / 15) * (off ? 1 : .58);
    emitted[i] += dt * rate;
    while (emitted[i] >= 1) {
      emitted[i]--;
      const age = emitted[i] / rate;
      const x = car.vx * age, y = car.vy * age;
      const c = Math.cos(car.psi), s = Math.sin(car.psi);
      const p = emit(off ? DUST : SMOKE, wheel.worldX - c * x + s * y, wheel.worldY - s * x - c * y, wheel.height, strength);
      p.life += dt - age;
    }
  }

  function update(dt, position, lightSpray) {
    if (!mesh.visible || !dt) return;
    lightSpray(position, irradiance);
    const drag = Math.exp(-dt * 1.55);
    let n = 0;
    for (const p of particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) continue;
      // The first step starts at the contact time within the frame.
      const age = Math.max(0, p.duration - p.life);
      const step = Math.min(dt, age), t = age / p.duration;
      const spark = p.kind === SPARK;
      const decay = step < dt ? Math.exp(-step * 1.55) : drag;
      p.point.x += p.speed.x * (1 - decay) / 1.55;
      p.point.z += p.speed.z * (1 - decay) / 1.55;
      p.point.y += (p.speed.y - (spark ? 4.905 * step : 0)) * step;
      if (spark) p.speed.y -= 9.81 * step;
      p.speed.x *= decay;
      p.speed.z *= decay;
      const radius = spark ? .009 : (.16 + 1.26 * Math.sqrt(t)) * (.78 + .32 * p.seed);
      center.setXYZW(n, p.point.x, p.point.y, p.point.z, radius);
      velocity.setXYZW(n, p.speed.x, p.speed.y, p.speed.z, p.road);
      plume.setXYZW(n, p.kind, t, p.seed, p.strength);
      n++;
    }
    geometry.instanceCount = n;
    mesh.visible = n > 0;
    center.needsUpdate = velocity.needsUpdate = plume.needsUpdate = true;
  }

  let wet;
  function water(car, model, dt, lightSpray) {
    if (!wet) {
      if (!(dt > 0) || Math.hypot(car.vx, car.vy) <= 5) return;
      wet = createWaterSpray(group, mesh.material.uniforms.turbulence);
    }
    wet.update(car, model, dt, lightSpray);
  }

  function clear() {
    wet?.clear();
    mesh.visible = false;
    geometry.instanceCount = 0;
    emitted.fill(0);
    next = 0;
    random = randomSequence(347);
    for (const p of particles) p.life = 0;
  }
  return { impact, tire, water, update, clear };
}

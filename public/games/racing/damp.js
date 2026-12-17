import * as THREE from 'three';
import { waterPaths } from './water-paths.js';
import { limitMipLevels } from './graphics.js';

const tirePaths = `
  uniform highp sampler2D paths;
  uniform float segmentsPerMeter, trackTime, rainTime;

  // A small impact sends two short waves across the water between exposed stones.
  vec2 impactSlope(vec2 point, float film) {
    float footprint = length(fwidth(point));
    float strength = (1. - smoothstep(.002, .013, footprint)) * smoothstep(.33, .78, film);
    if (strength <= 0.) return vec2(0.);
    vec2 tile = point * 4.;
    vec3 seed = fract(floor(tile).xyx * vec3(.1031, .1030, .0973));
    seed += dot(seed, seed.yxz + 33.33);
    vec3 pattern = fract((seed.xxy + seed.yzz) * seed.zyx);
    float phase = rainTime * (1.2 + .8 * pattern.y) + pattern.z;
    float age = fract(phase);
    vec2 origin = .24 + .52 * fract(pattern.xy + floor(phase) * vec2(.7549, .5698));
    vec2 delta = .25 * (fract(tile) - origin);
    float distanceToDrop = length(delta);
    float front = distanceToDrop - .044 * sqrt(age);
    float wave = exp(-24000. * front * front) * sin(517. * front);
    float fade = smoothstep(0., .015, age) * (1. - smoothstep(.12, .56, age));
    return delta * (.092 * strength * fade * wave / max(.003, distanceToDrop));
  }

  // A loaded slick pushes water to both shoulders. Let the film recover behind it.
  float displacedWater(vec2 roadPos, float grain, float filterWidth) {
    if (trackTime <= 0. || filterWidth > .27) return 0.;
    float at = roadPos.y * segmentsPerMeter;
    int segment = int(floor(at));
    int column = segment % textureSize(paths, 0).x;
    float wake = 0., lip = 0.;
    float aa = min(.085, filterWidth + .017);
    for (int wheel = 0; wheel < 4; wheel++) {
      vec4 path = texelFetch(paths, ivec2(column, wheel), 0);
      if (path.x != float(segment) || path.w <= trackTime) continue;
      float d = abs(roadPos.x - path.y - path.z * fract(at)) + grain * .022;
      float amount = smoothstep(0., 2.45, path.w - trackTime);
      wake = max(wake, amount * (1. - smoothstep(.093 - aa, .093 + aa, d)));
      lip = max(lip, amount * (1. - smoothstep(.008, .026 + aa, abs(d - .117))));
    }
    return (.34 * wake - .115 * lip) * (1. - smoothstep(.085, .27, filterWidth));
  }
`;

// A thin film fills the low points of the asphalt first. Use the same UVs as the dry aggregate.
const asphalt = `
  vec3 scan = texture2D(waterMap, vMapUv).rgb;
  vec2 wetUv = road.xy * vec2(.076, floor(lapLength / 18.) / lapLength);
  float drainage = texture2D(waterMap, wetUv).b;
  float streak = texture2D(waterMap, wetUv * vec2(6., 2.) + .38).b;
  float wheelPath = 1. - smoothstep(.12, .58, abs(abs(road.z) - .59));
  float swept = displacedWater(road.xy, grain, aa.x);
  float fill = .47 + .65 * (drainage - .5) + .23 * (streak - .5)
    - .92 * (scan.r - .5) + .20 * stain - .12 * wheelPath - swept;
  float film = smoothstep(.08, .84, fill);
  float wetGloss = clamp(film + .25 * line, 0., 1.);
  // Light scatters from the tips of the aggregate as the tire clears the film.
  diffuseColor.rgb *= mix(.53 - .19 * film + swept * (.54 + .26 * grain), .83, coverage);
  roughnessFactor = clamp(mix(.49, .116, wetGloss) + .42 * (scan.g - .5) + .07 * grain, .09, .62);
`;

const paint = `
  vec3 scan = texture2D(waterMap, wetPosition.xz * .32).rgb;
  float wetGloss = clamp(.47 + .67 * (scan.b - .5) - .43 * (scan.r - .5), .08, .84);
  diffuseColor.rgb *= .8;
`;

const reflected = `
  if (hasMirror > 0.) {
    vec4 p = mirrorProjection * vec4(wetPosition, 1.);
    vec2 coords = .5 + .5 * p.xy / max(.0001, p.w);
    vec2 border = min(coords, 1. - coords);
    float edge = smoothstep(.005, .105, min(border.x, border.y));
    // A single plane describes the road near the car. Fade to the panorama beyond a crest or a dip.
    float deviation = abs(dot(roadPlane, vec4(wetPosition, 1.)));
    float weight = edge * (1. - smoothstep(.04, .52, deviation))
      * (1. - smoothstep(36., 96., p.w)) * step(.01, p.w);
    if (weight > 0.) {
      vec3 view = normalize(vViewPosition);
      vec3 waterNormal = normalize(mix(nonPerturbedNormal, normal, .4));
      float facing = clamp(dot(view, waterNormal), 0., 1.);
      float fresnel = .0204 + .9796 * pow(1. - facing, 5.);
      vec2 shift = (waterNormal - nonPerturbedNormal).xy * vec2(-.026, .066);
      shift.y += .018 * (scan.r - .5) * (1. - wetGloss);
      float blur = mix(4.65, 1., wetGloss) + smoothstep(10., 55., p.w);
      vec3 incident = textureLod(wetMirror, coords + shift, blur).rgb;
      vec3 reflectedRoad = min(incident, vec3(4.)) * fresnel * mix(.22, .87, wetGloss);
      #ifdef ROAD_PAINT
        reflectedLight.indirectDiffuse += reflectedRoad * (.75 * weight);
      #else
        reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, reflectedRoad, weight);
      #endif
    }
  }
`;

function wetFinish(material, uniforms) {
  const prepare = material.onBeforeCompile;
  const key = material.customProgramCacheKey() + ':damp';
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader, renderer) => {
    prepare.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    const concrete = material.isMeshLambertMaterial;
    if (concrete) shader.defines = { ...shader.defines, ROAD_PAINT: 1 };
    shader.vertexShader = 'varying vec3 wetPosition;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n wetPosition = position;');
    shader.fragmentShader = (concrete ? '' : tirePaths) + `
      varying vec3 wetPosition;
      uniform sampler2D waterMap, wetMirror;
      uniform mat4 mirrorProjection;
      uniform vec4 roadPlane;
      uniform float hasMirror;
    ` + shader.fragmentShader
      .replace('#include <normal_fragment_begin>', (concrete ? paint : asphalt) + '\n#include <normal_fragment_begin>')
      .replace('#include <lights_physical_fragment>', `
        normal = normalize(mix(nonPerturbedNormal, normal, .77 - .57 * wetGloss));
        if (rainTime >= 0.) {
          vec2 slope = impactSlope(wetPosition.xz, wetGloss);
          normal = normalize(normal + mat3(viewMatrix) * vec3(slope.x, 0., slope.y));
        }
        #include <lights_physical_fragment>
        material.specularColor = vec3(mix(.036, .0204, wetGloss));
      `)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + reflected);
  };
}

// Reflect the camera in the tangent plane. Clip at the road to exclude the terrain below it.
function mirrorCamera() {
  const camera = new THREE.PerspectiveCamera();
  const plane = new THREE.Plane(), local = new THREE.Plane();
  const look = new THREE.Vector3(), clip = new THREE.Vector4(), far = new THREE.Vector4();
  const roadPlane = new THREE.Vector4(), projection = new THREE.Matrix4();

  function place(view, position, normal) {
    plane.setFromNormalAndCoplanarPoint(normal, position);
    const height = plane.distanceToPoint(view.position);
    if (height <= .03) return false;
    camera.position.copy(view.position).addScaledVector(normal, -2 * height);
    camera.up.set(0, 1, 0).applyQuaternion(view.quaternion).reflect(normal);
    view.getWorldDirection(look).reflect(normal).add(camera.position);
    camera.lookAt(look);
    camera.updateMatrixWorld();
    roadPlane.set(normal.x, normal.y, normal.z, plane.constant);
    camera.near = view.near;
    camera.far = view.far;
    const matrix = camera.projectionMatrix.copy(view.projectionMatrix);
    local.copy(plane).applyMatrix4(camera.matrixWorldInverse);
    clip.set(local.normal.x, local.normal.y, local.normal.z, local.constant + .008);
    // Lengyel's oblique near plane. The opposite far corner stays on the clip boundary.
    far.set(Math.sign(clip.x), Math.sign(clip.y), 1, 1).applyMatrix4(view.projectionMatrixInverse);
    const scale = 2 / clip.dot(far);
    if (!(scale > 0 && scale < 100)) return false;
    const m = matrix.elements;
    m[2] = clip.x * scale;
    m[6] = clip.y * scale;
    m[10] = clip.z * scale + 1;
    m[14] = clip.w * scale;
    camera.projectionMatrixInverse.copy(matrix).invert();
    projection.multiplyMatrices(matrix, camera.matrixWorldInverse);
    return true;
  }
  return { camera, roadPlane, projection, place };
}

export function dampRoad({ scene, track, surfaces }, effects) {
  const mirror = mirrorCamera();
  const paths = waterPaths(track.L);
  const trail = new THREE.DataTexture(paths.data, paths.width, 4, THREE.RGBAFormat, THREE.FloatType);
  trail.name = 'Tire paths';
  trail.needsUpdate = true;
  const position = new THREE.Vector3(), normal = new THREE.Vector3();
  const uniforms = {
    waterMap: { value: surfaces.water }, wetMirror: { value: null },
    paths: { value: trail }, segmentsPerMeter: { value: paths.density }, trackTime: { value: 0 },
    mirrorProjection: { value: mirror.projection }, roadPlane: { value: mirror.roadPlane },
    hasMirror: { value: 0 }, rainTime: { value: -1 },
  };
  const hidden = ['Asphalt', 'Pit lane', 'Curb', 'Shoulder', 'Apron', 'Retaining wall', 'Racing line']
    .map(name => scene.getObjectByName(name)).filter(Boolean);
  const materials = new Set(hidden.filter(o => o.name !== 'Racing line').map(o => o.material));
  for (const material of materials) wetFinish(material, uniforms);
  hidden.push(effects);
  const visibility = [];
  let target, budget = 0;

  function releaseMirror() {
    target?.dispose();
    target = null;
    uniforms.wetMirror.value = null;
    uniforms.hasMirror.value = 0;
  }

  function clear() {
    paths.clear();
    uniforms.trackTime.value = 0;
    trail.needsUpdate = true;
  }

  function release() {
    releaseMirror();
    // Keep the tire paths across a graphics reset. A new run clears them.
    trail.dispose();
  }

  function displace(car, wheels, time) {
    const speed = Math.min(1, Math.max(0, (Math.hypot(car.vx, car.vy) - 1) / 9));
    let changed = false;
    for (let i = 0; i < wheels.length; i++) {
      const { load, projection } = wheels[i];
      const pressure = Math.sqrt(Math.min(1, Math.max(0, load) / 850));
      let point = speed && pressure && car.off[i] < .5 ? projection : null;
      if (point?.pit) point = { s: track.L + 2 + point.pit.s, d: track.pit.side * point.pit.d };
      if (paths.contact(i, point, time + 3.4 * speed * pressure)) changed = true;
    }
    if (changed) trail.needsUpdate = true;
    uniforms.trackTime.value = time;
  }

  function update(subject, quality, ultra, rainTime = -1) {
    uniforms.rainTime.value = quality === 0 ? rainTime : -1;
    budget = quality > 0 ? 0 : ultra ? 1440000 : 440000;
    if (!budget && target) releaseMirror();
    if (subject.pit) {
      const { grade, h, nx, ny } = subject.pit;
      normal.set(-grade * ny, 1, -grade * nx).normalize();
      position.set(subject.x, h + .02, -subject.y);
      return;
    }
    const { X, Y, H, HD, TX, TY, ds, N } = track;
    const k = subject.s / ds, i = Math.floor(k), a = (i + N) % N, b = (a + 1) % N;
    const value = array => array[a] + (array[b] - array[a]) * (k - i);
    const grade = value(HD);
    normal.set(-grade * value(TX), 1, grade * value(TY)).normalize();
    position.set(value(X), value(H) + .02, -value(Y));
  }

  function reflect(renderer, view) {
    if (!budget || !renderer.extensions.has('EXT_color_buffer_float') || !mirror.place(view, position, normal)) return;
    const canvas = renderer.domElement;
    const scale = Math.min(.5, Math.sqrt(budget / (canvas.width * canvas.height)));
    const width = Math.max(1, Math.round(canvas.width * scale)), height = Math.max(1, Math.round(canvas.height * scale));
    if (!target || target.width !== width || target.height !== height) {
      target?.dispose();
      target = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
      });
      target.texture.name = 'Road reflection';
      // The largest reflection blur is 5.65. Trilinear interpolation also reads level 6.
      limitMipLevels(renderer, target, 6);
      uniforms.wetMirror.value = target.texture;
    }
    const shadow = renderer.shadowMap, auto = shadow.autoUpdate, refresh = shadow.needsUpdate;
    try {
      for (let i = 0; i < hidden.length; i++) {
        visibility[i] = hidden[i].visible;
        hidden[i].visible = false;
      }
      shadow.autoUpdate = shadow.needsUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, mirror.camera);
      const gl = renderer.getContext();
      gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
      uniforms.hasMirror.value = 1;
    } finally {
      renderer.setRenderTarget(null);
      shadow.autoUpdate = auto;
      shadow.needsUpdate = refresh;
      for (let i = 0; i < hidden.length; i++) hidden[i].visible = visibility[i];
    }
  }
  const begin = scene.onBeforeRender;
  scene.onBeforeRender = (renderer, world, view) => {
    uniforms.hasMirror.value = 0;
    if (!renderer.getRenderTarget()) reflect(renderer, view);
    begin(renderer, world, view);
  };
  return { update, displace, clear, release };
}

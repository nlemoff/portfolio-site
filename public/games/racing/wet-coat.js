// Use millimeters in each part's frame. The helmet and the shell have different UV layouts.
const water = `
  uniform mat3 normalMatrix;
  varying vec3 coatPosition;
  vec4 coatSeed(vec2 cell) {
    vec4 h = fract(cell.xyxy * vec4(.1031, .1137, .1379, .1571) + vec4(.77, .23, .09, .51));
    h += dot(h, h.zwxy + 17.37);
    return fract((h.xxyz + h.yzzw) * h.wzyx);
  }

  // The first two components give the slope of a spherical cap. The last gives its coverage.
  vec3 bead(vec2 offset, float radius, float pixel) {
    if (radius < .07 || pixel >= 1.1 * radius) return vec3(0.);
    vec2 q = offset / radius;
    float r2 = dot(q, q), width = max(.08, pixel / radius);
    float cover = (1. - smoothstep(1. - width, 1. + .25 * width, r2))
                * (1. - smoothstep(.2, 1.1, width));
    return vec3(q * .62 * inversesqrt(max(.4, 1. - .46 * r2)), 1.) * cover;
  }

  vec3 rainPatch(vec2 p, float pixel) {
    const mat2 turn = mat2(.96, .28, -.28, .96);
    vec2 cell = turn * p / 6.4;
    vec4 seed = coatSeed(floor(cell));
    float radius = .21 + 1.1 * seed.z * seed.z;
    vec2 stretch = vec2(1. + .24 * seed.w, .94);
    vec2 center = (seed.xy - .5) * (6.4 - 2.4 * radius * stretch);
    vec3 cap = bead(((fract(cell) - .5) * 6.4 - center) / stretch, radius, pixel);
    cap.xy = (cap.xy / stretch) * turn;

    // Air carries a larger drop aft. Its trail narrows and breaks into small beads.
    const vec2 spacing = vec2(38., 11.);
    cell = p / spacing;
    seed = coatSeed(floor(cell) + vec2(43., -59.));
    if (seed.w > .31) {
      float reach = 9. + 21. * seed.z;
      vec2 q = fract(cell) * spacing - vec2(1.8 + seed.x * (34.4 - reach), 3. + seed.y * 5.);
      float t = clamp(q.x / reach, 0., 1.);
      q.x -= reach * t;
      q.y -= 2.4 * (seed.x - .5) * t + .22 * sin(9. * t + seed.y * 6.);
      float trail = .38 + .31 * sin(17. * t + seed.w * 6.) + .22 * sin(32. * t + seed.x * 6.);
      float width = mix(1., max(0., trail) * (1. - t), smoothstep(.01, .10, t));
      cap += bead(q, width * (.78 + .64 * seed.z), pixel);
    }
    return cap;
  }

  // Blend the three projections across curved shoulders. Water runs down the front and back along the sides.
  vec4 rainFilm(vec3 p, vec3 n, float pixel) {
    vec3 weight = max(abs(n) - .40, 0.);
    weight *= weight;
    weight /= dot(weight, vec3(1.));
    vec4 film = vec4(0.);
    if (weight.y > 0.) film.xzw += weight.y * rainPatch(p.xz, pixel);
    if (weight.x > 0.) film.yzw += weight.x * rainPatch(p.yz + vec2(-48., 69.), pixel);
    if (weight.z > 0.) {
      const mat2 incline = mat2(.983, -.184, .184, .983);
      vec3 side = rainPatch(incline * p.xy + vec2(13., 87. * sign(n.z)), pixel);
      side.xy = side.xy * incline;
      film.xyw += weight.z * side;
    }
    return film * smoothstep(-.42, .1, n.y) * (.71 + .29 * max(0., max(n.x, n.y)));
  }
`;

export function wetClearcoat(material) {
  const prepare = material.onBeforeCompile;
  const key = material.customProgramCacheKey() + ':wetClearcoat';
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader, renderer) => {
    prepare.call(material, shader, renderer);
    shader.vertexShader = 'varying vec3 coatPosition;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n coatPosition = position * 1000.;');
    shader.fragmentShader = water + shader.fragmentShader.replace('#include <lights_physical_fragment>', `
      #include <lights_physical_fragment>
      float coatPixel = max(length(dFdx(coatPosition)), length(dFdy(coatPosition)));
      if (gl_FrontFacing && coatPixel < 1.57) {
        vec3 n = normalize(nonPerturbedNormal * normalMatrix);
        vec4 wet = rainFilm(coatPosition, n, coatPixel);
        float cover = min(1., wet.w);
        vec3 tilt = normalMatrix * wet.xyz / max(1., wet.w);
        tilt -= dot(tilt, clearcoatNormal) * clearcoatNormal;
        tilt *= saturate(1.1 * dot(clearcoatNormal, normalize(vViewPosition)));
        clearcoatNormal = normalize(clearcoatNormal + tilt);
        // Water reflects about 2% at normal incidence. Broaden highlights near the pixel limit.
        material.clearcoatF0 = mix(material.clearcoatF0, vec3(.0204), cover);
        material.clearcoat = mix(material.clearcoat, 1., cover);
        float blur = .084 + .15 * smoothstep(.06, .68, coatPixel);
        material.clearcoatRoughness = mix(material.clearcoatRoughness, min(1., blur + geometryRoughness), cover);
        material.diffuseColor *= 1. - .08 * dot(tilt, tilt);
      }
    `);
  };
}

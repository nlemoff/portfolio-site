// The rim and the blurred outline use the same fork and stem dimensions in meters.
export function splitSpoke(rim, count) {
  const stem = [[.013, .033], [.010, .058], [.032, rim - .014], [.037, rim - .009]];
  const fork = [[0, .072], [.017, rim - .01]];
  const side = [fork[1], ...stem.slice().reverse()];
  const outline = [...side.slice().reverse().map(([x, y]) => [-x, y]), fork[0], ...side];
  const bevel = .0014;
  const period = 2 * Math.PI / count;

  // Intersect a circular path on the wheel face with one straight edge of a spoke.
  function edge(points, radius) {
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1], [u, v] = points[i];
      if (radius > Math.hypot(u, v)) continue;
      const angle = Math.atan2(u - x, v - y);
      return angle + Math.asin((x * Math.cos(angle) - y * Math.sin(angle)) / radius);
    }
    return Math.atan2(...points.at(-1));
  }
  function windowAt(radius) {
    const outer = Math.min(.5, (edge(stem, radius) + bevel / radius) / period);
    const inner = radius <= .072 ? 0 : Math.max(0, (edge(fork, radius) - bevel / radius) / period);
    return [inner, outer];
  }
  return { outline, bevel, windowAt };
}

// One period is the angle between adjacent spokes. Integrate both halves of the
// split spoke over the shutter interval, including exposures longer than one period.
const spokeExposure = `
  float spread(float periods) {
    return smoothstep(.035, .23, periods);
  }
  float sweptArea(float phase, vec2 edges) {
    float u = fract(phase) - .5;
    float width = edges.y - edges.x;
    return floor(phase) * 2. * width + clamp(u + edges.y, 0., width) + clamp(u - edges.x, 0., width);
  }
`;

// Retain the machined edges while stopped. The shutter takes over at low speed.
export function solidSpokes(material, count) {
  const finish = material.clone();
  finish.transparent = true;
  finish.onBeforeCompile = shader => {
    shader.uniforms.spokeCount = { value: count };
    shader.vertexShader = spokeExposure + `
      attribute vec2 exposure;
      uniform float spokeCount;
      varying float sharp;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      sharp = 1. - spread(exposure.x * spokeCount);
    `);
    shader.fragmentShader = 'varying float sharp;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      if (sharp < .001) discard;
      diffuseColor.a *= sharp;
    `);
  };
  return finish;
}

export function sweepSpokes(material, count) {
  material.onBeforeCompile = shader => {
    shader.uniforms.spokeCount = { value: count };
    shader.vertexShader = `
      uniform float spokeCount;
      attribute vec2 exposure, opening;
      varying vec4 sweep;
      varying vec2 spokeEdge;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      sweep = vec4(uv.x * spokeCount + .5, uv.y, exposure.x * spokeCount, length(position.xy));
      spokeEdge = opening;
    `);
    shader.fragmentShader = spokeExposure + `
      varying vec4 sweep;
      varying vec2 spokeEdge;
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      float blur = spread(sweep.z);
      if (blur < .001) discard;
      float halfSpan = .5 * max(fwidth(sweep.x), sweep.z);
      float coverage = (sweptArea(sweep.x + halfSpan, spokeEdge)
        - sweptArea(sweep.x - halfSpan, spokeEdge)) / (2. * halfSpan);
      // The solid hub hides the inside ends of the spokes.
      float hub = 1. - smoothstep(.041, .047, sweep.w);
      diffuseColor.a *= blur * mix(coverage, .91, hub);
      diffuseColor.rgb *= sweep.y;
    `);
  };
}

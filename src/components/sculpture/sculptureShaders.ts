import { KNOT_P, KNOT_Q, KNOT_TUBE } from './sculptureGeometry';

const f = (n: number) => n.toFixed(4);

/**
 * Knot particles. `position` holds (phi, crossSectionAngle, radial); the shader
 * builds a ribbon frame along the knot (tangent, normal towards the centre line
 * offset, binormal) and places each particle on it. Particles flow along the
 * knot over time; a saved thought sends a bright wave around it.
 */
export const knotVertex = /* glsl */ `
uniform float uTime;
uniform float uFlow;
uniform float uPulse;
uniform float uPulseFront;
uniform float uSize;
uniform float uPixelRatio;
uniform float uDim;
attribute float aSeed;
varying vec3 vColor;
varying float vAlpha;

const float TAU = 6.28318530718;

vec3 knot(float t) {
  float r = 1.0 + ${f(KNOT_TUBE)} * cos(${f(KNOT_Q)} * t);
  return vec3(r * cos(${f(KNOT_P)} * t), r * sin(${f(KNOT_P)} * t), -${f(KNOT_TUBE)} * sin(${f(KNOT_Q)} * t));
}

void main() {
  float phi = position.x + uTime * uFlow * (0.55 + 0.45 * aSeed);
  float ang = position.y + uTime * 0.12 * (aSeed - 0.5);
  float radial = position.z;

  vec3 p = knot(phi);
  vec3 tangent = normalize(knot(phi + 0.01) - knot(phi - 0.01));
  vec3 normal = normalize(p - dot(p, tangent) * tangent);
  vec3 binormal = normalize(cross(tangent, normal));

  float d = mod(phi - uPulseFront + 3.14159265, TAU) - 3.14159265;
  float wave = exp(-d * d * 5.0) * uPulse;
  float breathe = 1.0 + 0.07 * sin(phi * 3.0 + uTime * 0.6);
  float width = 0.30 * breathe * (1.0 + 0.55 * wave);
  float height = 0.085 * breathe * (1.0 + 0.55 * wave);
  vec3 pos = p + normal * cos(ang) * width * radial + binormal * sin(ang) * height * radial;

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;

  float depth = clamp((-mv.z - 4.6) / 3.2, 0.0, 1.0);
  gl_PointSize = uSize * uPixelRatio * (0.55 + aSeed * 0.9) * (1.0 + wave * 0.9) / -mv.z;

  vec3 cyan = vec3(0.47, 0.87, 1.0);
  vec3 lavender = vec3(0.73, 0.64, 1.0);
  vec3 violet = vec3(0.53, 0.42, 1.0);
  float hue = 0.5 + 0.5 * sin(ang + phi * 1.0 + 1.3);
  vec3 color = mix(cyan, lavender, hue);
  color = mix(color, violet, 0.45 * smoothstep(0.3, 1.0, sin(phi * 2.0 + 0.6)));
  color += vec3(0.55, 0.5, 0.6) * wave;
  if (aSeed > 0.986) color = vec3(0.96, 0.97, 1.0);
  vColor = color;
  float edge = radial > 0.9 ? 1.0 : 0.62;
  vAlpha = (0.42 + 0.58 * (1.0 - depth)) * edge * (1.0 - 0.45 * uDim);
}
`;

export const pointFragment = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  // Bright core plus a soft halo: reads as light, not as dots.
  float core = smoothstep(0.2, 0.0, d);
  float halo = smoothstep(0.5, 0.04, d);
  float a = core + halo * halo * 0.5;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor, a * vAlpha);
}
`;

/** Orbit heads with fading trails; `position` = (phase, trailT 0..1, speed). */
export const orbitVertex = /* glsl */ `
uniform float uTime;
uniform float uSize;
uniform float uPixelRatio;
uniform vec2 uRadii;
uniform vec3 uColor;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float theta = position.x + uTime * position.z - position.y * 0.32;
  vec3 pos = vec3(cos(theta) * uRadii.x, 0.0, sin(theta) * uRadii.y);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  float fade = 1.0 - position.y;
  gl_PointSize = uSize * uPixelRatio * (0.35 + 0.9 * fade * fade) / -mv.z;
  vColor = uColor;
  vAlpha = fade * fade * 0.95;
}
`;

export const dustVertex = /* glsl */ `
uniform float uTime;
uniform float uPixelRatio;
attribute float aSeed;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float a = uTime * 0.012;
  vec3 p = vec3(position.x * cos(a) - position.z * sin(a), position.y, position.x * sin(a) + position.z * cos(a));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (1.0 + aSeed * 1.6) * uPixelRatio;
  vColor = mix(vec3(0.72, 0.66, 1.0), vec3(0.6, 0.88, 1.0), aSeed);
  vAlpha = 0.22 + 0.4 * (0.5 + 0.5 * sin(uTime * (0.4 + aSeed) + aSeed * 40.0));
}
`;

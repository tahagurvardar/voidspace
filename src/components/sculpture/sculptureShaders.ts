import { FILAMENTS, KNOT_P, KNOT_Q, KNOT_TUBE, RIBBON_HEIGHT, RIBBON_TWIST, RIBBON_WIDTH } from './sculptureGeometry';

const f = (n: number) => n.toFixed(4);

const knotFunction = /* glsl */ `
vec3 knot(float t) {
  float r = 1.0 + ${f(KNOT_TUBE)} * cos(${f(KNOT_Q)} * t);
  return vec3(r * cos(${f(KNOT_P)} * t), r * sin(${f(KNOT_P)} * t), -${f(KNOT_TUBE)} * sin(${f(KNOT_Q)} * t));
}
`;

/**
 * Shared ribbon model. The ribbon follows the knot, twists by
 * `RIBBON_TWIST` half-turns per loop and breathes slowly; a saved thought sends
 * a bright wave (`uPulse`, `uPulseFront`) around it. Strands are identified by
 * their base cross-section angle; `lane` is a stable per-strand random value.
 */
const ribbonChunk = /* glsl */ `
uniform float uTime;
uniform float uFlow;
uniform float uPulse;
uniform float uPulseFront;
uniform float uDim;
const float TAU = 6.28318530718;
${knotFunction}
float laneOf(float baseAngle) {
  float index = floor(baseAngle * ${f(FILAMENTS / (Math.PI * 2))} + 0.5);
  return fract(sin(index * 12.9898 + 1.7) * 43758.5453);
}
float twistAngle(float baseAngle, float phi) {
  return baseAngle + phi * ${f(RIBBON_TWIST * 0.5)} + uTime * 0.03;
}
float waveAt(float phi) {
  float d = mod(phi - uPulseFront + 3.14159265, TAU) - 3.14159265;
  return exp(-d * d * 5.0) * uPulse;
}
vec3 ribbonPoint(float phi, float ang, float radial, float wave) {
  vec3 p = knot(phi);
  vec3 tangent = normalize(knot(phi + 0.01) - knot(phi - 0.01));
  vec3 normal = normalize(p - dot(p, tangent) * tangent);
  vec3 binormal = normalize(cross(tangent, normal));
  float breathe = (1.0 + 0.06 * sin(phi * 3.0 + uTime * 0.5)) * (1.0 + 0.5 * wave);
  return p + (normal * cos(ang) * ${f(RIBBON_WIDTH)} + binormal * sin(ang) * ${f(RIBBON_HEIGHT)}) * breathe * radial;
}
// 0 = nearest, 1 = farthest part of the sculpture.
float depthOf(vec4 mv) {
  return clamp((-mv.z - 4.7) / 3.0, 0.0, 1.0);
}
// Travelling glints on roughly one strand in four.
float glintAt(float lane, float phi) {
  return step(0.72, lane) * pow(0.5 + 0.5 * sin(phi * 2.0 - uTime * 0.7 + lane * 40.0), 14.0);
}
// Cyan on the outer face, lavender on the inner one, violet towards the back.
vec3 ribbonColor(float phi, float ang, float depth) {
  vec3 cyan = vec3(0.4, 0.86, 1.0);
  vec3 lavender = vec3(0.76, 0.64, 1.0);
  vec3 violet = vec3(0.55, 0.38, 1.0);
  float side = smoothstep(-0.45, 0.45, cos(ang) + 0.5 * sin(phi * 2.0 + 0.8));
  vec3 face = mix(mix(violet, lavender, smoothstep(0.0, 0.6, side)), cyan, smoothstep(0.45, 1.0, side));
  return mix(face, violet, 0.5 * depth);
}
`;

/**
 * Knot particles. `position` holds (phi, crossSectionAngle, radial); the
 * shader places each particle on the ribbon.
 *
 * Strand particles (radial ≈ 1) share one flow speed per strand, so their even
 * spacing survives animation and they travel along the strand lines as beads
 * of light. Edge-on stretches of the twisting ribbon concentrate strands and
 * become natural highlights. Interior and halo particles drift independently
 * and add depth without competing with the strands.
 */
export const knotVertex = /* glsl */ `
uniform float uSize;
uniform float uPixelRatio;
attribute float aSeed;
varying vec3 vColor;
varying float vAlpha;
varying float vCore;
${ribbonChunk}
void main() {
  float radial = position.z;
  float strand = step(0.96, radial) * (1.0 - step(1.04, radial));
  float halo = step(1.04, radial);
  float lane = laneOf(position.y);
  float speed = mix(0.55 + 0.45 * aSeed, 0.8 + 0.2 * lane, strand);
  float phi = position.x + uTime * uFlow * speed;
  float ang = twistAngle(position.y, phi) + (1.0 - strand) * uTime * 0.1 * (aSeed - 0.5);
  float wave = waveAt(phi);

  vec4 mv = modelViewMatrix * vec4(ribbonPoint(phi, ang, radial, wave), 1.0);
  gl_Position = projectionMatrix * mv;
  float depth = depthOf(mv);
  float near = 1.0 - depth;
  float glint = strand * glintAt(lane, phi);

  float size = mix(0.6 + aSeed * 0.75, 0.75 + aSeed * 0.55, strand);
  size *= mix(1.0, 0.7, halo) * (0.8 + 0.35 * near) * (1.0 + wave * 0.9 + glint * 0.9);
  gl_PointSize = uSize * uPixelRatio * size / -mv.z;

  vec3 white = vec3(0.95, 0.96, 1.0);
  vColor = mix(ribbonColor(phi, ang, depth), white, clamp(glint * 0.85 + wave * 0.6 + step(0.988, aSeed) * 0.8, 0.0, 1.0));
  vCore = strand;
  float kindAlpha = strand * 0.95 + halo * 0.35 + (1.0 - strand - halo) * 0.45;
  vAlpha = kindAlpha * (0.32 + 0.68 * near) * (1.0 + glint * 0.6) * (1.0 - 0.5 * uDim);
}
`;

export const knotFragment = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vCore;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  // Strand particles: a tight bright core; loose particles: softer light.
  float core = smoothstep(mix(0.3, 0.24, vCore), 0.0, d);
  float halo = smoothstep(0.5, 0.06, d);
  float a = core + halo * halo * 0.4;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * (1.0 + core * 0.35 * vCore), a * vAlpha);
}
`;

/**
 * Strand lines: one-pixel threads under the particles. They give the ribbon
 * structural continuity at any particle budget for a few thousand vertices.
 * `position` = (phi, baseAngle, unused); the geometry is static and the
 * strand particles flow along these lines.
 */
export const strandVertex = /* glsl */ `
uniform float uOpacity;
varying vec3 vColor;
varying float vAlpha;
${ribbonChunk}
void main() {
  float phi = position.x;
  float ang = twistAngle(position.y, phi);
  float wave = waveAt(phi);
  vec4 mv = modelViewMatrix * vec4(ribbonPoint(phi, ang, 1.0, wave), 1.0);
  gl_Position = projectionMatrix * mv;
  float depth = depthOf(mv);
  float lane = laneOf(position.y);
  float glint = glintAt(lane, phi + uTime * uFlow * (0.8 + 0.2 * lane));
  vColor = mix(ribbonColor(phi, ang, depth), vec3(0.95, 0.96, 1.0), clamp(glint * 0.7 + wave * 0.5, 0.0, 1.0));
  vAlpha = uOpacity * (0.25 + 0.75 * (1.0 - depth)) * (0.75 + 0.5 * lane) * (1.0 + glint * 2.0 + wave * 1.5) * (1.0 - 0.5 * uDim);
}
`;

export const lineFragment = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  gl_FragColor = vec4(vColor, vAlpha);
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

/**
 * Glow sprites: a few hundred large, faint points along the centre line give
 * the ribbon a soft volumetric aura without a full-screen bloom pass.
 * `position` = (phi, colour mix, size jitter).
 */
export const glowVertex = /* glsl */ `
uniform float uTime;
uniform float uFlow;
uniform float uSize;
uniform float uPixelRatio;
uniform float uPulse;
varying vec3 vColor;
varying float vAlpha;
${knotFunction}
void main() {
  float phi = position.x + uTime * uFlow * 0.9;
  vec4 mv = modelViewMatrix * vec4(knot(phi), 1.0);
  gl_Position = projectionMatrix * mv;
  float depth = clamp((-mv.z - 4.7) / 3.0, 0.0, 1.0);
  gl_PointSize = uSize * uPixelRatio * (0.75 + 0.5 * position.z) / -mv.z;
  vColor = mix(vec3(0.53, 0.42, 1.0), vec3(0.47, 0.87, 1.0), position.y);
  vAlpha = (0.11 + 0.06 * uPulse) * (1.0 - 0.55 * depth);
}
`;

export const glowFragment = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - d;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(vColor, a * a * vAlpha);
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

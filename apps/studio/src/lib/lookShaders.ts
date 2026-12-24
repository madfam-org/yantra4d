/**
 * The patterns behind the material looks, as additions to three's own standard
 * material: lights, reflections, clipping, vertex colours and tone mapping stay
 * three's. Nothing is loaded and no texture coordinates are needed, because each
 * pattern is a function of the point's position on the part, in millimetres.
 *
 * A pattern finer than the pixels that draw it would shimmer, so each one fades
 * into its average as the camera moves away (`lookFade`).
 */
import type { BufferGeometry, IUniform, WebGLProgramParametersWithUniforms } from 'three'
import { Box3, ShaderChunk, Vector3 } from 'three'
import type { LookGrain, MaterialLook } from './materialLooks'

export type TexturedLook = Exclude<MaterialLook, 'plain'>

interface LookSurface {
  roughness: number
  metalness: number
  /** Writes `color`, `rough`, `alpha` and `bump` (a tilt of the normal, in the part's space). */
  body: string
}

const LOOKS: Record<TexturedLook, LookSurface> = {
  print: { roughness: 0.72, metalness: 0, body: 'lookPrint(p, n, color, rough, bump);' },
  // Not fully metallic: the reflections come from a lighting file that arrives late, and
  // without it a pure metal is black.
  metal: { roughness: 0.42, metalness: 0.66, body: 'lookMetal(p, n, color, rough, bump);' },
  wood: { roughness: 0.62, metalness: 0, body: 'lookWood(p, n, color, rough);' },
  clear: { roughness: 0.06, metalness: 0, body: '' },
  fabric: { roughness: 0.95, metalness: 0, body: 'lookFabric(p, n, color, rough, bump);' },
}

export const lookSurface = (look: TexturedLook) => ({ roughness: LOOKS[look].roughness, metalness: LOOKS[look].metalness })

const NOISE = /* glsl */ `
float lookHash(ivec3 c) {
  uvec3 q = uvec3(c) * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint h = (q.x ^ q.y ^ q.z) * 1597334673u;
  return float((h >> 8u) ^ (h & 0xffu)) * (1.0 / 16777215.0);
}
float lookNoise(vec3 p) {
  ivec3 i = ivec3(floor(p));
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(lookHash(i), lookHash(i + ivec3(1, 0, 0)), f.x), mix(lookHash(i + ivec3(0, 1, 0)), lookHash(i + ivec3(1, 1, 0)), f.x), f.y),
    mix(mix(lookHash(i + ivec3(0, 0, 1)), lookHash(i + ivec3(1, 0, 1)), f.x), mix(lookHash(i + ivec3(0, 1, 1)), lookHash(i + ivec3(1, 1, 1)), f.x), f.y),
    f.z);
}
// 1 where a feature of this size (mm) covers four pixels or more, 0 under two.
float lookFade(float sizeMm, float mmPerPixel) { return 1.0 - smoothstep(0.25, 0.5, mmPerPixel / sizeMm); }
float lookPixel(vec3 p) { return max(length(dFdx(p)), length(dFdy(p))); }
// Which way the grain runs here: along the part's longest side, or along each side of a frame.
int lookGrainAxis(vec3 p) {
  if (uLookGrain < 3) return uLookGrain;
  vec2 inset = uLookHalf.xy - abs(p.xy);
  return inset.x < inset.y ? 1 : 0;
}
// The point with that axis turned to x.
vec3 lookAlong(vec3 p, int axis) { return axis == 0 ? p : axis == 1 ? p.yzx : p.zxy; }
`

const PATTERNS: Partial<Record<TexturedLook, string>> = {}

// 0.2 mm layers, as a printer lays them, seen from up close. From further away they are drawn
// in groups of 2, 4, 8 and 16, so the print direction still shows and nothing shimmers. A
// surface facing up or down shows the diagonal passes that filled it instead of layer edges.
PATTERNS.print = /* glsl */ `
float lookBead(float mm, float pitch) { return fract(mm / pitch) * 2.0 - 1.0; }
void lookPrint(vec3 p, vec3 n, inout vec3 color, inout float rough, inout vec3 bump) {
  bool flatFace = abs(n.z) > 0.985;
  vec3 dir = flatFace ? vec3(0.70710678, 0.70710678, 0.0) : vec3(0.0, 0.0, 1.0);
  float pitch = flatFace ? 0.42 : 0.2;
  float mm = dot(p + uLookHalf, dir);
  float mmPerPixel = max(fwidth(mm), 1e-5);
  float level = clamp(log2(5.0 * mmPerPixel / pitch), 0.0, 4.0);
  float near = pitch * exp2(floor(level));
  float bead = mix(lookBead(mm, near), lookBead(mm, near * 2.0), fract(level));
  float seen = lookFade(pitch * 16.0, mmPerPixel) / (1.0 + 0.55 * level);
  bump += dir * bead * 0.5 * seen;
  // No two layers come out alike.
  float layer = lookNoise(vec3(mm * 1.1, 3.5, flatFace ? 9.5 : 1.5)) * 0.6 + lookNoise(vec3(mm * 0.23, 7.5, 2.5)) * 0.4;
  color *= 1.0 - 0.10 * abs(bead) * seen + 0.09 * (layer - 0.5);
  rough += 0.10 * (layer - 0.5);
}
`

// Brushed lines 0.2 mm wide from up close, and wider in step with the distance, so that they
// always take about three pixels. An end face is brushed too, across the part's grain.
PATTERNS.metal = /* glsl */ `
float lookLine(vec3 q, float width) { return lookNoise(vec3(q.x / (width * 260.0), q.yz / width)) - 0.5; }
void lookMetal(vec3 p, vec3 n, inout vec3 color, inout float rough, inout vec3 bump) {
  int axis = lookGrainAxis(p);
  if (abs(n[axis]) > 0.7) axis = (axis + 1) % 3;
  vec3 q = lookAlong(p, axis);
  float level = clamp(log2(lookPixel(p) * 3.0 / 0.2), 0.0, 5.0);
  float width = 0.2 * exp2(floor(level));
  float line = mix(lookLine(q, width), lookLine(q, width * 2.0), fract(level));
  float band = lookLine(q + 71.0, 9.0);
  // Faint on purpose: strong streaks read as wood grain.
  bump += cross(n, axis == 0 ? vec3(1, 0, 0) : axis == 1 ? vec3(0, 1, 0) : vec3(0, 0, 1)) * line * 0.10;
  color *= 1.0 + line * 0.12 + band * 0.04;
  rough += line * 0.12 + band * 0.05;
}
`

PATTERNS.wood = /* glsl */ `
void lookWood(vec3 p, vec3 n, inout vec3 color, inout float rough) {
  vec3 q = lookAlong(p, lookGrainAxis(p));
  float px = lookPixel(p);
  // The heart of the trunk lies outside the part, so its faces read as sawn boards.
  vec2 heart = q.yz + vec2(31.0, 47.0);
  float drift = lookNoise(q * vec3(0.009, 0.03, 0.03)) * 13.0 + lookNoise(q * vec3(0.03, 0.13, 0.13) + 11.0) * 1.8;
  float ring = fract((length(heart) + drift) / 3.6);
  // Each year darkens slowly and ends sharply.
  float late = smoothstep(0.10, 0.88, ring) * (1.0 - smoothstep(0.90, 1.0, ring));
  late = mix(0.42, late, lookFade(1.8, px));
  float fibre = (lookNoise(q * vec3(0.05, 2.6, 2.6) + 5.0) - 0.5) * lookFade(0.40, px)
    + (lookNoise(q * vec3(0.02, 0.9, 0.9) + 23.0) - 0.5) * lookFade(1.1, px)
    + (lookNoise(q * vec3(0.012, 0.22, 0.22) + 37.0) - 0.5) * 0.7;
  float pore = smoothstep(0.78, 0.92, lookNoise(q * vec3(0.14, 4.0, 4.0) + 61.0)) * lookFade(0.25, px);
  float dark = clamp(late * 0.55 + fibre * 0.50 + pore * 0.40, 0.0, 1.0);
  vec3 lateWood = color * vec3(0.50, 0.42, 0.36);
  color = mix(min(color * 1.18 + 0.012, vec3(1.0)), lateWood, dark);
  rough += 0.10 * dark;
}
`

// A plain weave of 1.5 mm threads, laid on whichever side of the part a face looks towards.
PATTERNS.fabric = /* glsl */ `
void lookFabric(vec3 p, vec3 n, inout vec3 color, inout float rough, inout vec3 bump) {
  vec3 a = abs(n);
  int side = a.z >= a.x && a.z >= a.y ? 2 : a.x >= a.y ? 0 : 1;
  vec3 du = side == 0 ? vec3(0, 1, 0) : vec3(1, 0, 0);
  vec3 dv = side == 2 ? vec3(0, 1, 0) : vec3(0, 0, 1);
  vec2 uv = vec2(dot(p, du), dot(p, dv)) / 1.5;
  vec2 cell = floor(uv);
  vec2 f = (uv - cell) * 2.0 - 1.0;
  float seen = lookFade(1.5, lookPixel(p));
  bool warp = mod(cell.x + cell.y, 2.0) < 0.5;
  // Across the thread on top it is round; along it, it dives under its neighbours.
  vec2 tilt = warp ? vec2(f.x * 0.95, f.y * 0.55) : vec2(f.x * 0.55, f.y * 0.95);
  float gap = warp ? abs(f.x) : abs(f.y);
  float dive = warp ? abs(f.y) : abs(f.x);
  bump += (du * tilt.x + dv * tilt.y) * seen;
  // Threads differ in shade, and a cloth keeps that from any distance.
  float thread = warp ? lookNoise(vec3(cell.x * 0.83, uv.y * 0.05, 3.5)) : lookNoise(vec3(uv.x * 0.05, cell.y * 0.83, 8.5));
  float shade = 1.0 - (0.46 * gap * gap * gap * gap + 0.26 * dive * dive) * seen - 0.13 * (1.0 - seen);
  color *= shade * (1.0 + 0.24 * (thread - 0.5));
}
`

const DECLARATIONS = /* glsl */ `
varying vec3 vLookPosition;
varying vec3 vLookNormal;
uniform vec3 uLookCentre;
uniform vec3 uLookHalf;
uniform int uLookGrain;
uniform mat3 normalMatrix;
`

// The lighting photos have the sky along +Y, and the viewer stands its parts on Z. Left alone, a
// flat top mirrors the street and comes out brown and dark, which on metal reads as wood.
const uprightReflections = () => ShaderChunk.envmap_physical_pars_fragment
  .replace(/envMapRotation \*/g, 'envMapRotation * lookUpright *')

/** What a pattern needs to know about the part, read once from its box. */
export function lookUniforms(geometry: BufferGeometry, grain: LookGrain = 'longest'): Record<string, IUniform> {
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const box = geometry.boundingBox ?? new Box3(new Vector3(), new Vector3())
  const half = box.getSize(new Vector3()).multiplyScalar(0.5)
  const longest = half.x >= half.y && half.x >= half.z ? 0 : half.y >= half.z ? 1 : 2
  return {
    uLookCentre: { value: box.getCenter(new Vector3()) },
    uLookHalf: { value: half },
    uLookGrain: { value: grain === 'frame' ? 3 : longest },
  }
}

/** One compiled program per look, shared by every part that wears it. */
export const lookProgramKey = (look: TexturedLook) => `y4d-look-${look}`

/** Adds a look to three's standard material as it is compiled (Material.onBeforeCompile). */
export function applyLook(shader: WebGLProgramParametersWithUniforms, look: TexturedLook, uniforms: Record<string, IUniform>): void {
  Object.assign(shader.uniforms, uniforms)
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vLookPosition;\nvarying vec3 vLookNormal;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLookPosition = position;\nvLookNormal = normal;')
  let fragment = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${DECLARATIONS}\n${NOISE}\n${PATTERNS[look] ?? ''}`)
    .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
    float lookRough = 0.0;
    vec3 lookBump = vec3(0.0);
    {
      vec3 p = vLookPosition - uLookCentre;
      vec3 n = normalize(vLookNormal);
      vec3 color = diffuseColor.rgb;
      float rough = 0.0;
      vec3 bump = vec3(0.0);
      ${LOOKS[look].body}
      diffuseColor.rgb = color;
      lookRough = rough;
      lookBump = bump - n * dot(bump, n);
    }`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + lookRough, 0.04, 1.0);')
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + normalMatrix * lookBump);')
  if (look === 'metal') {
    fragment = fragment
      .replace('#include <envmap_physical_pars_fragment>', `const mat3 lookUpright = mat3(1, 0, 0, 0, 0, -1, 0, 1, 0);\n${uprightReflections()}`)
      // Most of the photo's own tint goes, so steel stays grey, and a side that looks down
      // mirrors the viewer's pale floor and not the street. An even sky until the photo arrives.
      .replace('#include <lights_fragment_maps>', /* glsl */ `#include <lights_fragment_maps>
    float lookFloor = 1.0 - smoothstep(-0.35, 0.15, transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, geometryNormal), viewMatrix).z);
    #ifdef USE_ENVMAP
    radiance = mix(vec3(dot(radiance, vec3(0.2126, 0.7152, 0.0722))), radiance, 0.3);
    #else
    radiance = vec3(1.0 - lookFloor);
    #endif
    radiance += 0.35 * lookFloor;`)
  }
  if (look === 'clear') {
    // Clear where it faces the camera, denser at a glancing angle, solid where it catches the light.
    fragment = fragment.replace('#include <opaque_fragment>', /* glsl */ `
    float lookEdge = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0);
    float lookGlint = max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b));
    diffuseColor.a *= clamp(0.22 + 0.55 * lookEdge + lookGlint, 0.0, 1.0);
    #include <opaque_fragment>`)
  }
  shader.fragmentShader = fragment
}

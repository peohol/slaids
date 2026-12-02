/**
 * GLSL for WebGL 2. Speiler `engine/shading.ts` og `engine/color.ts`:
 * Catmull–Rom (eller bilineært) i OKLab fra fargerutenettet, kartlegging inn i
 * målfargerommet ved å redusere fargestyrken, overføringsfunksjon og
 * dithering mot synlige trappetrinn.
 */

import { GAMUT_SEARCH_STEPS } from '../../domain/mesh/color'

export const VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
in vec2 aParam;
out vec2 vParam;
// Utsnittet som tegnes, i flatens koordinater: (x, y, bredde, høyde). Hele flaten er (0, 0, 1, 1).
uniform vec4 uView;
void main() {
  vParam = aParam;
  vec2 p = (aPosition - uView.xy) / uView.zw;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
`

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;
in vec2 vParam;
out vec4 outColor;

// OKLab per knutepunkt i et (cols + 2) × (rows + 2)-rutenett med spøkelseskant.
uniform highp sampler2D uColors;
uniform ivec2 uGrid; // (cols, rows)
uniform bool uSmooth;
uniform mat3 uLmsToRgb;
uniform float uDither;
// Utsnittets plass i hele bildet, i piksler, så ditheringen ikke får skjøter mellom fliser.
uniform vec2 uPixelOffset;

const mat3 LAB_TO_LMS = mat3(
  1.0, 1.0, 1.0,
  0.3963377774, -0.1055613458, -0.0894841775,
  0.2158037573, -0.0638541728, -1.2914855480
);

vec4 catmullRom(float t) {
  float t2 = t * t;
  float t3 = t2 * t;
  return 0.5 * vec4(-t3 + 2.0 * t2 - t, 3.0 * t3 - 5.0 * t2 + 2.0, -3.0 * t3 + 4.0 * t2 + t, t3 - t2);
}

vec3 sampleLab(vec2 uv) {
  int col = clamp(int(floor(uv.x)), 0, uGrid.x - 2);
  int row = clamp(int(floor(uv.y)), 0, uGrid.y - 2);
  float fu = clamp(uv.x - float(col), 0.0, 1.0);
  float fv = clamp(uv.y - float(row), 0.0, 1.0);
  vec4 wu = uSmooth ? catmullRom(fu) : vec4(0.0, 1.0 - fu, fu, 0.0);
  vec4 wv = uSmooth ? catmullRom(fv) : vec4(0.0, 1.0 - fv, fv, 0.0);
  vec3 lab = vec3(0.0);
  for (int j = 0; j < 4; j++) {
    vec3 rowSum = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      rowSum += wu[i] * texelFetch(uColors, ivec2(col + i, row + j), 0).rgb;
    }
    lab += wv[j] * rowSum;
  }
  return lab;
}

vec3 labToLinear(vec3 lab) {
  vec3 lms = LAB_TO_LMS * lab;
  return uLmsToRgb * (lms * lms * lms);
}

bool inGamut(vec3 rgb) {
  return all(greaterThanEqual(rgb, vec3(-1e-5))) && all(lessThanEqual(rgb, vec3(1.0 + 1e-5)));
}

// Fargestyrken reduseres med lyshet og tone uendret til fargen kan vises.
vec3 gamutMap(vec3 lab) {
  if (lab.x <= 0.0) return vec3(0.0);
  if (lab.x >= 1.0) return vec3(1.0);
  vec3 rgb = labToLinear(lab);
  if (inGamut(rgb)) return clamp(rgb, 0.0, 1.0);
  float lo = 0.0;
  float hi = 1.0;
  for (int k = 0; k < ${GAMUT_SEARCH_STEPS}; k++) {
    float mid = 0.5 * (lo + hi);
    if (inGamut(labToLinear(vec3(lab.x, lab.yz * mid)))) lo = mid; else hi = mid;
  }
  return clamp(labToLinear(vec3(lab.x, lab.yz * lo)), 0.0, 1.0);
}

vec3 encode(vec3 linear) {
  vec3 lo = 12.92 * linear;
  vec3 hi = 1.055 * pow(linear, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), linear));
}

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 rgb = encode(gamutMap(sampleLab(vParam)));
  // Triangulær dithering på ±1 trinn: fjerner trappetrinn i lange, rolige overganger.
  vec2 p = gl_FragCoord.xy + uPixelOffset;
  vec3 noise = vec3(
    hash(p) + hash(p + 17.13) - 1.0,
    hash(p + 41.7) + hash(p + 63.9) - 1.0,
    hash(p + 89.3) + hash(p + 7.77) - 1.0
  );
  outColor = vec4(rgb + noise * uDither / 255.0, 1.0);
}
`

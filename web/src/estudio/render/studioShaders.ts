/**
 * GLSL 3 do Estúdio. Espaço local do volume: caixa [-0,5; 0,5]³, textura em p + 0,5 (x, y, z).
 * `keep(p)` decide, por amostra, se o ponto sobrevive ao corte ativo — isso deixa todos os tipos
 * de corte (plano, caixa, esfera, octante) no mesmo laço, e a "tampa" sai de graça: é a primeira
 * amostra mantida depois de um trecho recortado.
 */

const COMMON = /* glsl */ `
precision highp float;
precision highp sampler3D;

uniform sampler3D uVolume;
uniform sampler3D uLabels;
uniform sampler2D uLut;
uniform float uWindowCenter;
uniform float uWindowWidth;
uniform int uLabelMode;       // 0 desligado, 1 tingir, 2 só tumor
uniform vec3 uLabelOn;        // edema, realçante, necrose

float applyWindow(float s) {
  float lo = uWindowCenter - uWindowWidth * 0.5;
  return clamp((s - lo) / max(uWindowWidth, 1e-3), 0.0, 1.0);
}
vec3 lut(float v) { return texture(uLut, vec2(v, 0.5)).rgb; }

vec4 labelColor(vec3 tc) {
  float l = floor(texture(uLabels, tc).r * 255.0 + 0.5);
  if (l > 3.5 && l < 4.5 && uLabelOn.x > 0.5) return vec4(0.961, 0.710, 0.267, 1.0);
  if (l > 4.5 && l < 5.5 && uLabelOn.y > 0.5) return vec4(1.000, 0.384, 0.349, 1.0);
  if (l > 5.5 && l < 6.5 && uLabelOn.z > 0.5) return vec4(0.596, 0.529, 0.937, 1.0);
  return vec4(0.0);
}
`;

export const volumeVertex = /* glsl */ `
uniform vec3 uCameraLocal;
out vec3 vOrigin;
out vec3 vDirection;
void main() {
  vOrigin = uCameraLocal;
  vDirection = position - uCameraLocal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const volumeFragment = /* glsl */ `
${COMMON}
in vec3 vOrigin;
in vec3 vDirection;
out vec4 outColor;

uniform int uMode;            // 0 MIP, 1 DVR, 2 isosuperfície
uniform float uSteps;
uniform float uOpacity;
uniform float uThreshold;
uniform float uIso;
uniform vec3 uTexel;          // 1 / dimensões
uniform vec3 uScale;          // proporção física da caixa (esfera redonda em mm)

uniform int uCutMode;         // 0 nenhum, 1 plano, 2 caixa, 3 esfera, 4 octante
uniform bool uCap;
uniform vec3 uPlaneN;
uniform float uPlaneD;
uniform vec3 uBoxMin;
uniform vec3 uBoxMax;
uniform vec3 uCenter;
uniform float uRadius;
uniform vec3 uOctSign;
uniform vec3 uCameraLocal;

bool keep(vec3 p) {
  if (uCutMode == 1) return dot(p, uPlaneN) <= uPlaneD;
  if (uCutMode == 2) return all(greaterThanEqual(p, uBoxMin)) && all(lessThanEqual(p, uBoxMax));
  if (uCutMode == 3) {
    // Keyhole: esfera na mira + túnel cilíndrico até a câmera, para a lesão interna ficar visível
    vec3 q = (p - uCenter) * uScale;
    vec3 axis = normalize((uCameraLocal - uCenter) * uScale);
    float along = dot(q, axis);
    float radial = length(q - along * axis);
    return length(q) >= uRadius && !(along > 0.0 && radial < uRadius);
  }
  if (uCutMode == 4) {
    vec3 d = (p - uCenter) * uOctSign;
    return !(d.x > 0.0 && d.y > 0.0 && d.z > 0.0);
  }
  return true;
}

vec2 hitBox(vec3 o, vec3 d) {
  vec3 inv = 1.0 / d;
  vec3 t0 = (vec3(-0.5) - o) * inv;
  vec3 t1 = (vec3(0.5) - o) * inv;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  return vec2(max(max(tmin.x, tmin.y), tmin.z), min(min(tmax.x, tmax.y), tmax.z));
}

float sampleAt(vec3 tc) { return texture(uVolume, tc).r; }

vec3 gradientAt(vec3 tc) {
  return vec3(
    sampleAt(tc + vec3(uTexel.x, 0, 0)) - sampleAt(tc - vec3(uTexel.x, 0, 0)),
    sampleAt(tc + vec3(0, uTexel.y, 0)) - sampleAt(tc - vec3(0, uTexel.y, 0)),
    sampleAt(tc + vec3(0, 0, uTexel.z)) - sampleAt(tc - vec3(0, 0, uTexel.z))
  );
}

// Cor da amostra considerando o modo "só tumor" e o tingimento por rótulo
vec4 classify(vec3 tc, float v, out bool isLabel) {
  isLabel = false;
  vec4 lc = uLabelMode > 0 ? labelColor(tc) : vec4(0.0);
  if (lc.a > 0.0) {
    isLabel = true;
    return vec4(uLabelMode == 2 ? lc.rgb : mix(lut(v), lc.rgb, 0.65), 1.0);
  }
  return vec4(lut(v), uLabelMode == 2 ? 0.08 : 1.0);   // no modo "só tumor" o cérebro vira fantasma
}

void main() {
  vec3 dir = normalize(vDirection);
  vec2 bounds = hitBox(vOrigin, dir);
  bounds.x = max(bounds.x, 0.0);
  if (bounds.x >= bounds.y) discard;

  float dt = 1.7320508 / uSteps;
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  float t = bounds.x + jitter * dt;

  vec4 acc = vec4(0.0);
  float maxV = 0.0;
  vec3 maxTc = vec3(0.0);
  bool wasCut = false;     // o raio passou por uma região recortada
  bool started = false;

  for (int i = 0; i < 900; i++) {
    if (t >= bounds.y) break;
    vec3 p = vOrigin + dir * t;
    vec3 tc = p + 0.5;

    if (!keep(p)) { wasCut = true; t += dt; continue; }

    float s = sampleAt(tc);
    float v = applyWindow(s);

    // Tampa: primeira amostra mantida logo após o corte vira uma superfície opaca com o tecido
    // (no MIP a tampa não faz sentido: a projeção já atravessa o volume inteiro)
    if (uCap && uMode != 0 && wasCut && !started && s > 0.01) {
      bool isLabel;
      vec4 c = classify(tc, v, isLabel);
      outColor = vec4(c.rgb * (uLabelMode == 2 && !isLabel ? 0.35 : 1.0), 1.0);
      return;
    }
    started = started || s > 0.01;

    if (uMode == 0) {
      if (v > maxV) { maxV = v; maxTc = tc; }
    } else if (uMode == 1) {
      if (v > uThreshold || (uLabelMode == 2)) {
        bool isLabel;
        vec4 c = classify(tc, v, isLabel);
        if (uLabelMode == 2 && !isLabel && v <= uThreshold) { t += dt; continue; }
        float a = clamp((isLabel && uLabelMode == 2 ? 0.9 : v) * uOpacity * c.a * dt * 60.0, 0.0, 1.0);
        acc.rgb += (1.0 - acc.a) * c.rgb * a;
        acc.a += (1.0 - acc.a) * a;
        if (acc.a > 0.97) break;
      }
    } else {
      bool isLabel;
      vec4 c = classify(tc, v, isLabel);
      bool hit = uLabelMode == 2 ? isLabel : v >= uIso;
      if (hit) {
        // Refinamento por bisseção entre a amostra anterior e a atual
        float a = t - dt, b = t;
        if (uLabelMode != 2) {
          for (int k = 0; k < 5; k++) {
            float m = 0.5 * (a + b);
            if (applyWindow(sampleAt(vOrigin + dir * m + 0.5)) >= uIso) b = m; else a = m;
          }
        }
        vec3 hp = vOrigin + dir * b + 0.5;
        vec3 n = normalize(-gradientAt(hp) + 1e-6);
        if (dot(n, dir) > 0.0) n = -n;
        vec3 l = normalize(-dir + vec3(0.3, 0.5, 0.2));
        float diff = max(dot(n, l), 0.0);
        float spec = pow(max(dot(reflect(-l, n), -dir), 0.0), 24.0);
        vec3 base = c.rgb;
        outColor = vec4(base * (0.25 + 0.75 * diff) + 0.25 * spec, 1.0);
        return;
      }
    }
    t += dt;
  }

  if (uMode == 0) {
    if (maxV <= uThreshold) discard;
    bool isLabel;
    vec4 c = classify(maxTc, maxV, isLabel);
    float a = clamp(maxV * (0.35 + uOpacity), 0.0, 1.0);
    outColor = vec4(c.rgb * a, a);
  } else if (uMode == 1) {
    if (acc.a < 0.01) discard;
    outColor = acc;
  } else {
    discard;
  }
}
`;

export const sliceVertex = /* glsl */ `
uniform mat4 uWorldToVolume;
out vec3 vLocal;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vLocal = (uWorldToVolume * world).xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const sliceFragment = /* glsl */ `
${COMMON}
in vec3 vLocal;
out vec4 outColor;
uniform vec3 uTint;
uniform int uAxis;

void main() {
  vec3 tc = vLocal + 0.5;
  if (any(lessThan(tc, vec3(0.0))) || any(greaterThan(tc, vec3(1.0)))) discard;
  float raw = texture(uVolume, tc).r;
  float v = applyWindow(raw);
  vec3 c = lut(v);
  vec4 lc = uLabelMode > 0 ? labelColor(tc) : vec4(0.0);
  if (lc.a > 0.0) c = mix(c, lc.rgb, 0.5);
  vec3 edge = min(tc, 1.0 - tc);
  if (uAxis == 0) edge.x = 1.0; else if (uAxis == 1) edge.y = 1.0; else edge.z = 1.0;
  float frame = 1.0 - smoothstep(0.004, 0.009, min(min(edge.x, edge.y), edge.z));
  c = mix(c, uTint, frame * 0.9);
  float alpha = max(max(smoothstep(0.004, 0.03, raw), frame * 0.9), 0.05);
  outColor = vec4(c * alpha, alpha);
}
`;

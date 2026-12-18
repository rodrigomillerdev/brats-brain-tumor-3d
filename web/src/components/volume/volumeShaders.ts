/**
 * GLSL 3 (WebGL2). Todas as coordenadas de amostragem estão no espaço local do volume:
 * a caixa vai de -0.5 a 0.5 e `p + 0.5` é a coordenada de textura (x, y, z).
 */

const COMMON = /* glsl */ `
precision highp float;
precision highp sampler3D;

uniform sampler3D uVolume;
uniform sampler3D uLabels;
uniform sampler2D uLut;
uniform float uWindowCenter;
uniform float uWindowWidth;
uniform bool uShowLabels;

float applyWindow(float s) {
  float lo = uWindowCenter - uWindowWidth * 0.5;
  return clamp((s - lo) / max(uWindowWidth, 1e-3), 0.0, 1.0);
}

vec3 lut(float v) { return texture(uLut, vec2(v, 0.5)).rgb; }

// Rótulos: 4 edema, 5 tumor realçante, 6 necrose (mesmas cores do 2D)
vec4 labelColor(vec3 tc) {
  float l = floor(texture(uLabels, tc).r * 255.0 + 0.5);
  if (l < 3.5) return vec4(0.0);
  if (l < 4.5) return vec4(0.961, 0.710, 0.267, 1.0);
  if (l < 5.5) return vec4(1.000, 0.384, 0.349, 1.0);
  return vec4(0.596, 0.529, 0.937, 1.0);
}
`;

export const raymarchVertex = /* glsl */ `
uniform vec3 uCameraLocal;
out vec3 vOrigin;
out vec3 vDirection;
void main() {
  vOrigin = uCameraLocal;
  vDirection = position - uCameraLocal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const raymarchFragment = /* glsl */ `
${COMMON}
in vec3 vOrigin;
in vec3 vDirection;
out vec4 outColor;

uniform int uMode;          // 0 = MIP, 1 = composição (DVR)
uniform float uSteps;
uniform float uOpacity;
uniform float uThreshold;
uniform bool uClip;
uniform vec3 uClipNormal;   // mantém o semiespaço dot(p, n) <= d
uniform float uClipOffset;

vec2 hitBox(vec3 o, vec3 d) {
  vec3 inv = 1.0 / d;
  vec3 t0 = (vec3(-0.5) - o) * inv;
  vec3 t1 = (vec3(0.5) - o) * inv;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  return vec2(max(max(tmin.x, tmin.y), tmin.z), min(min(tmax.x, tmax.y), tmax.z));
}

void main() {
  vec3 dir = normalize(vDirection);
  vec2 bounds = hitBox(vOrigin, dir);
  bounds.x = max(bounds.x, 0.0);
  if (bounds.x >= bounds.y) discard;

  // Plano de corte oblíquo: recorta o intervalo do raio analiticamente
  if (uClip) {
    float dn = dot(dir, uClipNormal);
    float t = (uClipOffset - dot(vOrigin, uClipNormal)) / dn;
    if (abs(dn) < 1e-5) {
      if (dot(vOrigin, uClipNormal) > uClipOffset) discard;
    } else if (dn > 0.0) {
      bounds.y = min(bounds.y, t);
    } else {
      bounds.x = max(bounds.x, t);
    }
    if (bounds.x >= bounds.y) discard;
  }

  float dt = 1.7320508 / uSteps;
  // Jitter por pixel elimina o padrão de "fatias" do raymarching
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  float t = bounds.x + jitter * dt;

  float maxSample = 0.0;
  vec3 maxPos = vec3(0.0);
  vec4 acc = vec4(0.0);

  for (int i = 0; i < 768; i++) {
    if (t >= bounds.y) break;
    vec3 tc = vOrigin + dir * t + 0.5;
    float s = texture(uVolume, tc).r;

    if (uMode == 0) {
      if (s > maxSample) { maxSample = s; maxPos = tc; }
    } else {
      float v = applyWindow(s);
      if (v > uThreshold) {
        vec3 c = lut(v);
        float a = clamp(v * uOpacity * dt * 60.0, 0.0, 1.0);
        if (uShowLabels) {
          vec4 lc = labelColor(tc);
          if (lc.a > 0.0) { c = mix(c, lc.rgb, 0.7); a = max(a, 0.6 * dt * 60.0 * uOpacity); }
        }
        acc.rgb += (1.0 - acc.a) * c * a;
        acc.a += (1.0 - acc.a) * a;
        if (acc.a > 0.97) break;
      }
    }
    t += dt;
  }

  if (uMode == 0) {
    float v = applyWindow(maxSample);
    if (v <= uThreshold) discard;
    vec3 c = lut(v);
    if (uShowLabels) {
      vec4 lc = labelColor(maxPos);
      if (lc.a > 0.0) c = mix(c, lc.rgb, 0.65);
    }
    float a = clamp(v * (0.35 + uOpacity), 0.0, 1.0);
    outColor = vec4(c * a, a);   // alfa pré-multiplicado
  } else {
    if (acc.a < 0.01) discard;
    outColor = acc;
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
uniform float uAlpha;
uniform vec3 uTint;      // cor da borda que identifica o eixo
uniform int uAxis;       // 0 = sagital (x), 1 = coronal (y), 2 = axial (z), 3 = oblíquo

void main() {
  vec3 tc = vLocal + 0.5;
  if (any(lessThan(tc, vec3(0.0))) || any(greaterThan(tc, vec3(1.0)))) discard;
  float raw = texture(uVolume, tc).r;
  float v = applyWindow(raw);
  vec3 c = lut(v);
  if (uShowLabels) {
    vec4 lc = labelColor(tc);
    if (lc.a > 0.0) c = mix(c, lc.rgb, 0.45);
  }
  // Fundo (fora do cérebro) quase transparente para não esconder o volume atrás do corte
  float tissue = smoothstep(0.004, 0.03, raw);
  // Moldura fina na cor do eixo, como nos visualizadores clínicos.
  // O eixo normal ao corte é ignorado; no plano oblíquo (uAxis = 3) valem os três.
  vec3 edge = min(tc, 1.0 - tc);
  if (uAxis == 0) edge.x = 1.0;
  else if (uAxis == 1) edge.y = 1.0;
  else if (uAxis == 2) edge.z = 1.0;
  float frame = 1.0 - smoothstep(0.004, 0.009, min(min(edge.x, edge.y), edge.z));
  c = mix(c, uTint, frame * 0.9);
  float alpha = uAlpha * max(max(tissue, frame * 0.9), 0.06);
  outColor = vec4(c * alpha, alpha);
}
`;

// WebGL-рендер препарата: фон+колонии → мягкие клетки → спрайты → пост (расфокус, линзы, виньетка, аберрация).
import { program, texture, target, freeTarget, QUAD_VS } from './gl.js';
import { RGB } from './palette.js';

const HP = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

const BG_FS = HP + `
varying vec2 vUv;
uniform sampler2D uCol, uNoise;
uniform vec4 uS2W;
uniform vec2 uField, uRes, uWorld;
uniform float uTime, uPxU;
uniform vec3 uDye0, uDye1, uDye2, uDye3, uLampC, uLampE, uInk;
uniform vec3 uTint0, uTint1, uTint2, uTint3;
vec4 field(vec2 w){ return texture2D(uCol, (w / 10.0 + 0.5) / uField) * 2.0 - 1.0; }
void main(){
  vec2 w = vec2(vUv.x * uS2W.x + uS2W.y, vUv.y * uS2W.z + uS2W.w);
  vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float rr = length(q) * 1.3;
  vec3 col = mix(uLampC, uLampE, smoothstep(0.08, 1.05, rr));
  float m1 = texture2D(uNoise, w / 900.0 + vec2(uTime * 0.0012, 0.0)).r;
  float m2 = texture2D(uNoise, w / 170.0).g;
  col *= 1.0 - (m1 - 0.5) * 0.04 - (m2 - 0.5) * 0.014;
  // колонии: поле со смещением шумом — органичный край, медленное «дыхание»
  // смещение поля шумом: крупные лопасти + средняя волна, без мелкой «рваной бумаги»
  vec2 warp = (texture2D(uNoise, w / 330.0 + vec2(0.0, uTime * 0.0035)).ga - 0.5) * 36.0;
  warp += (texture2D(uNoise, w / 120.0 - vec2(uTime * 0.002, 0.0)).rb - 0.5) * 28.0;
  warp += (texture2D(uNoise, w / 40.0 + 0.4).ga - 0.5) * 3.5;
  vec2 ww = w + warp;
  vec4 f0 = field(ww);
  vec4 fx = field(ww + vec2(3.0, 0.0));
  vec4 fy = field(ww + vec2(0.0, 3.0));
  float v1 = max(max(f0.x, f0.y), max(f0.z, f0.w));
  vec4 k1;
  k1.x = step(v1, f0.x);
  k1.y = step(v1, f0.y) * (1.0 - k1.x);
  k1.z = step(v1, f0.z) * (1.0 - k1.x) * (1.0 - k1.y);
  k1.w = (1.0 - k1.x) * (1.0 - k1.y) * (1.0 - k1.z);
  vec4 fm = f0 - k1 * 10.0;
  float v2 = max(max(fm.x, fm.y), max(fm.z, fm.w));
  vec4 k2;
  k2.x = step(v2, fm.x);
  k2.y = step(v2, fm.y) * (1.0 - k2.x);
  k2.z = step(v2, fm.z) * (1.0 - k2.x) * (1.0 - k2.y);
  k2.w = (1.0 - k2.x) * (1.0 - k2.y) * (1.0 - k2.z);
  float g1 = length(vec2(dot(fx - f0, k1), dot(fy - f0, k1))) / 3.0 + 1e-5;
  float dEdge = v1 / g1;
  float gd = length(vec2(dot(fx - f0, k1 - k2), dot(fy - f0, k1 - k2))) / 3.0 + 1e-5;
  float dLine = (v1 - v2) / gd;
  vec3 dye = uDye0 * k1.x + uDye1 * k1.y + uDye2 * k1.z + uDye3 * k1.w;
  vec3 tint = uTint0 * k1.x + uTint1 * k1.y + uTint2 * k1.z + uTint3 * k1.w;
  float px = 1.0 / uPxU;
  // у края поля биоплёнка истончается, а не обрезается линейкой
  float ed = min(min(w.x, uWorld.x - w.x), min(w.y, uWorld.y - w.y)) + (texture2D(uNoise, w / 50.0).r - 0.5) * 28.0;
  float bounds = smoothstep(0.0, 44.0, ed);
  // край биоплёнки растушёван на 6–8 px: плёнка истончается, а не обрывается
  float inside = smoothstep(-2.0 * px, 7.0 * px, dEdge) * bounds;
  float speck = texture2D(uNoise, w / 6.5).b;
  float speck2 = texture2D(uNoise, w / 29.0).r;
  float breath = 0.95 + 0.05 * sin(uTime * 0.6 + speck2 * 6.28);
  // тон колонии: краситель, разведённый в среде (целевые цвета центра), с микроколониями-крапинками
  float a = inside * (0.66 + 0.26 * speck * (0.7 + speck2)) * breath;
  col = mix(col, tint * (col / uLampC), a);
  // кромка: краситель гуще у края (подсыхающая капля), не больше +6%
  float ring = exp(-max(dEdge, 0.0) / 5.0) * inside;
  col = mix(col, col * dye, ring * 0.10);
  // тонкая линия демаркации между враждующими колониями
  float line = (1.0 - smoothstep(0.5 * px, 1.6 * px, abs(dLine))) * step(-0.002, v2) * inside;
  col = mix(col, uInk, line * 0.30);
  gl_FragColor = vec4(col, 1.0);
}`;

const CELL_VS = `
attribute vec2 aPos; attribute float aRad;
uniform vec4 uW2C; uniform vec2 uTrem; uniform vec3 uCenter;
varying float vRad; varying vec2 vLocal; varying vec2 vWorld;
void main(){
  vRad = aRad; vWorld = aPos; vLocal = (aPos - uCenter.xy) / uCenter.z;
  gl_Position = vec4(aPos.x * uW2C.x + uW2C.y + uTrem.x, aPos.y * uW2C.z + uW2C.w + uTrem.y, 0.0, 1.0);
}`;

const CELL_FS = HP + `
varying float vRad; varying vec2 vLocal; varying vec2 vWorld;
uniform vec3 uColA, uColB, uInk, uNeutral;
uniform vec4 uCap, uP, uQ, uNuc;
uniform float uPx, uTime;
uniform sampler2D uNoise;
void main(){
  float r = vRad;
  float px = uPx;
  float n1 = texture2D(uNoise, vWorld / 60.0).r;
  float n2 = texture2D(uNoise, vWorld / 17.0 + 0.31).b;
  float n3 = texture2D(uNoise, vWorld / 33.0 + vec2(uTime * 0.01, 0.0)).g;
  float nm = texture2D(uNoise, vWorld / 23.0 + 0.7).a;
  // прокрашивание от точки входа
  float dE = length(vLocal - uCap.xy);
  float fr = smoothstep(-0.22, 0.22, uCap.z * 2.5 - dE + (n1 - 0.5) * 0.55);
  vec3 dye = mix(uColA, uColB, mix(1.0, fr, uCap.w));
  dye = mix(dye, vec3(0.35, 0.31, 0.26), uP.x * 0.5);
  // неравномерная окраска: гуще у мембраны и вокруг ядра, светлее в цитоплазме
  float dNuc = length(vLocal - uNuc.xy) / max(0.05, uNuc.z);
  float dens = 0.14 + 0.10 * smoothstep(0.82, 0.98, r) + 0.08 * (1.0 - smoothstep(1.0, 1.6, dNuc))
             + (n1 - 0.5) * 0.12 + (n2 - 0.5) * 0.14 + (n3 - 0.5) * 0.05;
  dens += uP.x * 0.17 * (0.6 + n2);
  dens *= mix(1.0, 0.25, uP.y);
  float inside = 1.0 - smoothstep(1.0 - 0.6 * px, 1.0 + 0.6 * px, r);
  vec3 c = dye * dens * inside; float a = dens * inside;
  // мембрана: толщина 1.0–1.6 px и плотность туши гуляют вдоль контура
  float mwPx = mix(1.0, 1.65, nm) * mix(1.0, 0.75, uP.w);
  float mw = mwPx * px;
  float memb = smoothstep(1.0 - mw - px, 1.0 - mw + 0.25 * px, r) * inside;
  float inkA = memb * mix(0.62, 0.86, n2) * mix(1.0, 0.6, uP.w) * mix(1.0, 0.8, uP.y);
  vec3 inkC = mix(mix(uInk, dye, 0.25), uNeutral * 0.8, uP.y);
  // циста: ещё два кольца стенки с шагом 2.5 px
  if (uP.z > 0.5) {
    float r1 = 1.0 - mw - 2.5 * px, r2 = r1 - 2.5 * px;
    float l1 = 1.0 - smoothstep(0.0, 0.9 * px, abs(r - r1));
    float l2 = 1.0 - smoothstep(0.0, 0.9 * px, abs(r - r2));
    float wall = step(r2, r) * inside;
    c += dye * 0.08 * wall * (1.0 - a); a += 0.08 * wall * (1.0 - a);
    c = inkC * (l1 * 0.45) + c * (1.0 - l1 * 0.45); a = l1 * 0.45 + a * (1.0 - l1 * 0.45);
    c = inkC * (l2 * 0.25) + c * (1.0 - l2 * 0.25); a = l2 * 0.25 + a * (1.0 - l2 * 0.25);
  }
  c = inkC * inkA + c * (1.0 - inkA); a = inkA + a * (1.0 - inkA);
  // снаружи: капсула (слизь)
  float o = r - 1.0;
  float capW = uQ.x;
  if (capW > 0.0) {
    float gel = step(0.0, o) * (1.0 - smoothstep(capW - 1.5 * px, capW + 0.5 * px, o + (n2 - 0.5) * 0.03));
    float ga = gel * (0.07 + 0.05 * n1);
    c = dye * ga + c * (1.0 - ga); a = ga + a * (1.0 - ga);
    float gl = (1.0 - smoothstep(0.0, 1.3 * px, abs(o - capW + (n2 - 0.5) * 0.03))) * 0.2;
    c = inkC * gl + c * (1.0 - gl); a = gl + a * (1.0 - gl);
  }
  // ореол фазового контраста: светлая полоса 3–4 px сразу за контуром и едва заметная тень дальше
  float hs = (o - capW) / px;
  float halo = hs > 0.0 ? 0.30 * (1.0 - smoothstep(0.0, 4.0, hs)) * (1.0 + 0.7 * uQ.y) : 0.0;
  halo *= smoothstep(0.0, 0.8, hs);
  c = vec3(1.0) * halo + c * (1.0 - halo); a = halo + a * (1.0 - halo);
  float shade = 0.05 * smoothstep(3.5, 5.5, hs) * (1.0 - smoothstep(7.0, 12.0, hs));
  c = uInk * shade + c * (1.0 - shade); a = shade + a * (1.0 - shade);
  gl_FragColor = vec4(c, a);
}`;

const SPR_VS = `
attribute vec2 aPos; attribute vec2 aUv; attribute vec4 aCol; attribute vec4 aMix;
uniform vec4 uW2C; uniform vec2 uTrem;
varying vec2 vUv; varying vec4 vCol; varying vec4 vMix;
void main(){
  vUv = aUv; vCol = aCol; vMix = aMix;
  gl_Position = vec4(aPos.x * uW2C.x + uW2C.y + uTrem.x, aPos.y * uW2C.z + uW2C.w + uTrem.y, 0.0, 1.0);
}`;

const SPR_FS = `precision mediump float;
varying vec2 vUv; varying vec4 vCol; varying vec4 vMix;
uniform sampler2D uTex; uniform vec3 uInk;
void main(){
  vec4 t = texture2D(uTex, vUv);
  float dye = t.r * vCol.a, ink = t.g * vMix.x, halo = t.b * vMix.y;
  vec3 c = vec3(halo); float a = halo;
  c = vCol.rgb * dye + c * (1.0 - dye); a = dye + a * (1.0 - dye);
  c = uInk * ink + c * (1.0 - ink); a = ink + a * (1.0 - ink);
  gl_FragColor = vec4(c, a) * vMix.z;
}`;

const COPY_FS = `precision mediump float;
varying vec2 vUv; uniform sampler2D uTex;
void main(){ gl_FragColor = texture2D(uTex, vUv); }`;

const DOWN_FS = `precision mediump float;
varying vec2 vUv; uniform sampler2D uTex; uniform vec2 uTexel;
void main(){
  vec4 s = texture2D(uTex, vUv + uTexel * vec2(-1.0, -1.0)) + texture2D(uTex, vUv + uTexel * vec2(1.0, -1.0))
         + texture2D(uTex, vUv + uTexel * vec2(-1.0, 1.0)) + texture2D(uTex, vUv + uTexel * vec2(1.0, 1.0));
  gl_FragColor = s * 0.25;
}`;

const BLUR_FS = `precision mediump float;
varying vec2 vUv; uniform sampler2D uTex; uniform vec2 uDir;
void main(){
  vec4 s = texture2D(uTex, vUv) * 0.2270270270;
  s += (texture2D(uTex, vUv + uDir * 1.3846153846) + texture2D(uTex, vUv - uDir * 1.3846153846)) * 0.3162162162;
  s += (texture2D(uTex, vUv + uDir * 3.2307692308) + texture2D(uTex, vUv - uDir * 3.2307692308)) * 0.0702702703;
  gl_FragColor = s;
}`;

const POST_FS = HP + `
varying vec2 vUv;
uniform sampler2D uScene, uBlur, uFog, uNoise;
uniform vec2 uRes, uFogSize, uTrem;
uniform vec4 uS2W;
uniform float uTime, uBreath, uCA, uVig, uVisc, uFogOn;
uniform vec4 uLens0, uLens1, uLens2, uWave0, uWave1, uWave2;
uniform vec3 uHaze;
uniform vec2 uShake;
vec2 lens(vec2 uv, vec4 L, vec2 asp){
  vec2 d = (uv - L.xy) * asp; float l = length(d);
  float k = L.w * (1.0 - smoothstep(L.z * 0.55, L.z, l)) * 0.06;
  return -d / asp * k;
}
vec2 wave(vec2 uv, vec4 W, vec2 asp){
  vec2 d = (uv - W.xy) * asp; float l = length(d) + 1e-5;
  float band = exp(-pow((l - W.z) / 0.03, 2.0));
  return d / l / asp * band * W.w;
}
void main(){
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  vec2 uv = vUv;
  vec2 dis = vec2(0.0);
  if (uLens0.w > 0.0) dis += lens(uv, uLens0, asp) + lens(uv, uLens1, asp) + lens(uv, uLens2, asp);
  if (uWave0.w > 0.0) dis += wave(uv, uWave0, asp) + wave(uv, uWave1, asp) + wave(uv, uWave2, asp);
  if (uVisc > 0.001) {
    vec2 n = texture2D(uNoise, uv * asp * 1.6 + vec2(uTime * 0.025, uTime * 0.017)).rg - 0.5;
    vec2 n2 = texture2D(uNoise, uv * asp * 4.1 - vec2(uTime * 0.04, 0.0)).ga - 0.5;
    dis += (n * 0.0045 + n2 * 0.0018) * uVisc;
  }
  uv += dis - uShake;
  vec2 w = vec2(uv.x * uS2W.x + uS2W.y, uv.y * uS2W.z + uS2W.w);
  float focus = 1.0;
  if (uFogOn > 0.5) focus = texture2D(uFog, (w / 20.0 + 0.5) / uFogSize).r;
  vec2 cc = uv - 0.5;
  float lc = length(cc * asp);
  float caz = smoothstep(0.8, 1.0, lc);
  vec3 sharp = texture2D(uScene, uv).rgb;
  if (uCA > 0.0 && caz > 0.0) {
    vec2 ca = normalize(cc + 1e-6) / uRes * uCA * caz;
    vec3 fr = vec3(texture2D(uScene, uv + ca).r, sharp.g, texture2D(uScene, uv - ca).b);
    sharp = mix(sharp, fr, 0.5);
  }
  float defocus = clamp((1.0 - focus) * 1.15 + uBreath + uVisc * 0.08, 0.0, 1.0);
  vec3 col = sharp;
  if (defocus > 0.001) col = mix(sharp, texture2D(uBlur, uv).rgb, defocus);
  col = mix(col, uHaze, (1.0 - focus) * 0.12);
  float lcn = lc / (0.5 * sqrt(asp.x * asp.x + 1.0));
  float vig = smoothstep(0.55, 1.1, lcn);
  col *= 1.0 - vig * uVig;
  col += (texture2D(uNoise, gl_FragCoord.xy / 128.0).b - 0.5) * (1.6 / 255.0);
  gl_FragColor = vec4(col, 1.0);
}`;

// бесшовный шум 128×128 (через 4D-тор)
export function makeNoiseData(noise4, size = 128) {
  const d = new Uint8Array(size * size * 4);
  const TAU = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = (x / size) * TAU, b = (y / size) * TAU;
      const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
      const f = (fr, off) => noise4(ca * fr + off, sa * fr + off, cb * fr - off, sb * fr);
      const o = (y * size + x) * 4;
      const r = f(0.6, 0) * 0.6 + f(1.3, 3) * 0.3 + f(2.8, 7) * 0.1;
      const g = f(0.9, 11) * 0.6 + f(2.0, 13) * 0.4;
      const bb = f(5.0, 17) * 0.7 + f(9.0, 19) * 0.3;
      const aa = f(1.1, 23) * 0.6 + f(2.6, 29) * 0.4;
      d[o] = Math.round((r * 0.5 + 0.5) * 255);
      d[o + 1] = Math.round((g * 0.5 + 0.5) * 255);
      d[o + 2] = Math.round((bb * 0.5 + 0.5) * 255);
      d[o + 3] = Math.round((aa * 0.5 + 0.5) * 255);
    }
  }
  return d;
}

const MAXQ = 7000;

export class WebGLRenderer {
  static create(canvas, atlas, noiseData) {
    const opts = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
    let gl = null;
    try { gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts); } catch (e) { gl = null; }
    if (!gl) return null;
    try { return new WebGLRenderer(gl, canvas, atlas, noiseData); } catch (e) { console.warn('WebGL init failed', e); return null; }
  }

  constructor(gl, canvas, atlas, noiseData) {
    this.gl = gl; this.canvas = canvas; this.kind = 'webgl';
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.frameN = 0;
    this.qScale = 1;
    this.bgEvery = 4;
    this.blurIters = 2;
    this.ca = 1.4;
    this.progBg = program(gl, QUAD_VS, BG_FS, ['aPos']);
    this.progCell = program(gl, CELL_VS, CELL_FS, ['aPos', 'aRad']);
    this.progSpr = program(gl, SPR_VS, SPR_FS, ['aPos', 'aUv', 'aCol', 'aMix']);
    this.progDown = program(gl, QUAD_VS, DOWN_FS, ['aPos']);
    this.progCopy = program(gl, QUAD_VS, COPY_FS, ['aPos']);
    this.progBlur = program(gl, QUAD_VS, BLUR_FS, ['aPos']);
    this.progPost = program(gl, QUAD_VS, POST_FS, ['aPos']);
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    // атлас и шум
    this.atlas = atlas;
    this.texAtlas = texture(gl, atlas.width, atlas.height, { source: atlas.canvas, mip: true });
    this.texNoise = texture(gl, 128, 128, { data: noiseData, repeat: true });
    this.texCol = null; this.colVersion = -1;
    this.texFog = null;
    // спрайтовый батч
    this.sbuf = new ArrayBuffer(MAXQ * 4 * 24);
    this.sf = new Float32Array(this.sbuf);
    this.su = new Uint8Array(this.sbuf);
    this.sn = 0;
    this.vboSpr = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboSpr);
    gl.bufferData(gl.ARRAY_BUFFER, this.sbuf.byteLength, gl.DYNAMIC_DRAW);
    // MAXQ*4 = 28000 вершин < 65536 — хватает 16-битных индексов
    const ci = new Uint16Array(MAXQ * 6);
    for (let i = 0, v = 0; i < ci.length; i += 6, v += 4) { ci[i] = v; ci[i + 1] = v + 1; ci[i + 2] = v + 2; ci[i + 3] = v + 2; ci[i + 4] = v + 1; ci[i + 5] = v + 3; }
    this.iboSpr = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iboSpr);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ci, gl.STATIC_DRAW);
    // меши клеток
    this.meshM = 0;
    this.vboCell = gl.createBuffer();
    this.iboCell = gl.createBuffer();
    this.cellData = null;
    this.w = 0; this.h = 0;
    this.q = this.quadFn();
    this.setQuality(2);
  }

  setQuality(level) {
    // 2 — высокое, 1 — среднее, 0 — низкое (разрешение канваса меняет main.js)
    this.level = level;
    this.blurIters = level >= 2 ? 2 : 1;
    this.ca = level >= 1 ? 0.9 : 0;
    this.bgEvery = level >= 2 ? 4 : 8;
  }

  resize(w, h) { this.w = w; this.h = h; this.resizeTargets(); }

  resizeTargets() {
    const gl = this.gl;
    const sw = Math.max(2, this.w), sh = Math.max(2, this.h);
    if (this.rtScene && this.rtScene.w === sw && this.rtScene.h === sh) return;
    freeTarget(gl, this.rtScene); freeTarget(gl, this.rtA); freeTarget(gl, this.rtB); freeTarget(gl, this.rtBg);
    this.rtScene = target(gl, sw, sh);
    this.rtBg = target(gl, sw, sh);
    this.bgKey = '';
    this.bgFrame = 0;
    const bw = Math.max(2, Math.round(sw / 4)), bh = Math.max(2, Math.round(sh / 4));
    this.rtA = target(gl, bw, bh);
    this.rtB = target(gl, bw, bh);
  }

  ensureMesh(M) {
    if (this.meshM === M) return;
    const gl = this.gl;
    this.meshM = M;
    const idx = [];
    for (let j = 0; j < M; j++) { const a = 1 + j, b = 1 + ((j + 1) % M); idx.push(0, a, b); }
    for (let j = 0; j < M; j++) {
      const a = 1 + j, b = 1 + ((j + 1) % M), c = 1 + M + j, d = 1 + M + ((j + 1) % M);
      idx.push(a, c, b, b, c, d);
    }
    this.cellIdx = idx.length;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iboCell);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    this.cellVerts = 1 + 2 * M;
  }

  quadFn() {
    const self = this;
    return function q(spr, x, y, rot, sx, sy, rgb, dye, ink, halo, fade) {
      if (self.sn >= MAXQ) self.flushSprites();
      const f = self.sf, u = self.su;
      const c = Math.cos(rot), s = Math.sin(rot);
      const w = spr.w * sx, h = spr.h * sy;
      const ox = -spr.px * sx, oy = -spr.py * sy;
      let o = self.sn * 24; // 4 вершины × 6 слотов по 4 байта
      const r = (rgb[0] * 255) | 0, g = (rgb[1] * 255) | 0, b = (rgb[2] * 255) | 0;
      const da = Math.min(255, Math.max(0, dye * 255)) | 0, ia = Math.min(255, Math.max(0, ink * 255)) | 0;
      const ha = Math.min(255, Math.max(0, halo * 255)) | 0, fa = Math.min(255, Math.max(0, fade * 255)) | 0;
      for (let k = 0; k < 4; k++) {
        const lx = ox + (k & 1 ? w : 0), ly = oy + (k & 2 ? h : 0);
        f[o] = x + lx * c - ly * s;
        f[o + 1] = y + lx * s + ly * c;
        f[o + 2] = k & 1 ? spr.u1 : spr.u0;
        f[o + 3] = k & 2 ? spr.v1 : spr.v0;
        const bo = (o + 4) * 4;
        u[bo] = r; u[bo + 1] = g; u[bo + 2] = b; u[bo + 3] = da;
        u[bo + 4] = ia; u[bo + 5] = ha; u[bo + 6] = fa; u[bo + 7] = 0;
        o += 6;
      }
      self.sn++;
    };
  }

  flushSprites() {
    if (!this.sn) return;
    const gl = this.gl;
    const P = this.progSpr;
    gl.useProgram(P.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboSpr);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.sf.subarray(0, this.sn * 24));
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iboSpr);
    gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1); gl.enableVertexAttribArray(2); gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 8);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 24, 16);
    gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 24, 20);
    gl.uniform4fv(P.u.uW2C, this.w2c); gl.uniform2fv(P.u.uTrem, this.trem);
    gl.uniform3fv(P.u.uInk, RGB.ink);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texAtlas); gl.uniform1i(P.u.uTex, 0);
    gl.drawElements(gl.TRIANGLES, this.sn * 6, gl.UNSIGNED_SHORT, 0);
    gl.disableVertexAttribArray(2); gl.disableVertexAttribArray(3);
    this.sn = 0;
  }

  fullscreen(P) {
    const gl = this.gl;
    gl.useProgram(P.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  render(scene, view, alpha) {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    const sim = scene.sim;
    const rt = this.rtScene;
    const cw = view.cssW, ch = view.cssH;
    const dpr = this.canvas.width / cw;
    // мир → clip
    const w2c = this.w2c || (this.w2c = new Float32Array(4));
    w2c[0] = (2 * view.scale) / cw; w2c[1] = (2 * view.ox) / cw - 1; w2c[2] = (-2 * view.scale) / ch; w2c[3] = 1 - (2 * view.oy) / ch;
    const trem = this.trem || (this.trem = new Float32Array(2));
    trem[0] = 0; trem[1] = 0; // дрожь чашки — общим сдвигом в пост-проходе (вместе с колониями)
    const s2w = this.s2w || (this.s2w = new Float32Array(4));
    s2w[0] = cw / view.scale; s2w[1] = -view.ox / view.scale; s2w[2] = -ch / view.scale; s2w[3] = (ch - view.oy) / view.scale;
    const pxU = view.scale * dpr;
    // текстуры поля колоний и тумана
    const col = scene.colony;
    if (!this.texCol || this.colRef !== col || this.colW !== col.gw || this.colH !== col.gh) {
      this.colRef = col;
      if (this.texCol) gl.deleteTexture(this.texCol);
      this.texCol = texture(gl, col.gw, col.gh, { data: col.data });
      this.colW = col.gw; this.colH = col.gh; this.colVersion = col.version;
      if (this.texFog) gl.deleteTexture(this.texFog);
      this.texFog = texture(gl, col.fw, col.fh, { data: col.fogBytes, format: gl.LUMINANCE });
    } else if (this.colVersion !== col.version) {
      gl.bindTexture(gl.TEXTURE_2D, this.texCol);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, col.gw, col.gh, gl.RGBA, gl.UNSIGNED_BYTE, col.data);
      this.colVersion = col.version;
    }
    if (scene.fogOn) {
      gl.bindTexture(gl.TEXTURE_2D, this.texFog);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, col.fw, col.fh, gl.LUMINANCE, gl.UNSIGNED_BYTE, col.fogBytes);
    }
    // ---- фон с колониями: перерисовываем при изменениях поля и ~15 раз в секунду (медленное «дыхание») ----
    this.frameN++;
    const bk = this.bk || (this.bk = new Float64Array(5));
    const bgChanged = bk[0] !== col.version || bk[1] !== view.ox || bk[2] !== view.oy || bk[3] !== view.scale || bk[4] !== rt.w || this.bgCol !== col;
    this.skip = this.skip || {};
    const minGap = this.level >= 2 ? 2 : 3;
    const since = this.frameN - (this.bgFrame || 0);
    if (!this.skip.bg && (!this.bgFrame || (bgChanged && since >= minGap) || since >= this.bgEvery)) {
      bk[0] = col.version; bk[1] = view.ox; bk[2] = view.oy; bk[3] = view.scale; bk[4] = rt.w; this.bgCol = col;
      this.bgFrame = Math.max(1, this.frameN);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtBg.fb);
      gl.viewport(0, 0, rt.w, rt.h);
      gl.disable(gl.BLEND);
      const P0 = this.progBg;
      this.fullscreen(P0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texCol); gl.uniform1i(P0.u.uCol, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texNoise); gl.uniform1i(P0.u.uNoise, 1);
      gl.uniform4fv(P0.u.uS2W, s2w);
      gl.uniform2f(P0.u.uField, col.gw, col.gh);
      gl.uniform2f(P0.u.uRes, cw, ch);
      gl.uniform2f(P0.u.uWorld, sim.W, sim.H);
      gl.uniform1f(P0.u.uTime, scene.time);
      gl.uniform1f(P0.u.uPxU, pxU);
      gl.uniform3fv(P0.u.uDye0, RGB.strains[0]); gl.uniform3fv(P0.u.uDye1, RGB.strains[1]);
      gl.uniform3fv(P0.u.uDye2, RGB.strains[2]); gl.uniform3fv(P0.u.uDye3, RGB.strains[3]);
      gl.uniform3fv(P0.u.uLampC, RGB.lampCenter); gl.uniform3fv(P0.u.uLampE, RGB.lampEdge); gl.uniform3fv(P0.u.uInk, RGB.ink);
      gl.uniform3fv(P0.u.uTint0, RGB.tints[0]); gl.uniform3fv(P0.u.uTint1, RGB.tints[1]);
      gl.uniform3fv(P0.u.uTint2, RGB.tints[2]); gl.uniform3fv(P0.u.uTint3, RGB.tints[3]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // ---- сцена ----
    // низкое качество без тумана и оптических эффектов: рисуем сразу на экран, без пост-прохода
    const direct = this.level === 0 && !scene.fogOn && scene.visc < 0.01 && !scene.drops.length && !scene.waves.length;
    gl.bindFramebuffer(gl.FRAMEBUFFER, direct ? null : rt.fb);
    gl.viewport(0, 0, rt.w, rt.h);
    gl.disable(gl.BLEND);
    let P = this.progCopy;
    this.fullscreen(P);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.rtBg.tex); gl.uniform1i(P.u.uTex, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const S = this.atlas.sprites;
    // микробы — под мембранами: прибывающие «вливаются» в клетку, а не наползают на неё
    if (!this.skip.spr) { scene.emitUnder(this.q, S); scene.emitMicrobes(this.q, S, alpha); this.flushSprites(); }
    if (!this.skip.cells) this.drawCells(scene, view, pxU);
    if (!this.skip.spr) { scene.emitInterior(this.q, S);
    scene.emitTop(this.q, S, view);
    this.flushSprites(); }
    gl.disable(gl.BLEND);

    if (direct) return;
    // ---- размытие (для расфокуса и «дыхания» фокуса) ----
    const breath = scene.reduced || this.level === 0 ? 0 : 0.035 + 0.035 * Math.sin(scene.time * 0.42);
    const needBlur = scene.fogOn || breath > 0 || scene.visc > 0.01;
    if (needBlur) {
    P = this.progDown;
    this.fullscreen(P);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtA.fb);
    gl.viewport(0, 0, this.rtA.w, this.rtA.h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, rt.tex); gl.uniform1i(P.u.uTex, 0);
    gl.uniform2f(P.u.uTexel, 1 / rt.w, 1 / rt.h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    P = this.progBlur;
    this.fullscreen(P);
    gl.uniform1i(P.u.uTex, 0);
    for (let i = 0; i < this.blurIters; i++) {
      const k = 1 + i * 0.7;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtB.fb);
      gl.bindTexture(gl.TEXTURE_2D, this.rtA.tex);
      gl.uniform2f(P.u.uDir, k / this.rtA.w, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtA.fb);
      gl.bindTexture(gl.TEXTURE_2D, this.rtB.tex);
      gl.uniform2f(P.u.uDir, 0, k / this.rtA.h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    }

    // ---- пост на экран ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    P = this.progPost;
    this.fullscreen(P);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, rt.tex); gl.uniform1i(P.u.uScene, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.rtA.tex); gl.uniform1i(P.u.uBlur, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.texFog); gl.uniform1i(P.u.uFog, 2);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.texNoise); gl.uniform1i(P.u.uNoise, 3);
    gl.uniform2f(P.u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(P.u.uFogSize, col.fw, col.fh);
    gl.uniform4fv(P.u.uS2W, s2w);
    gl.uniform1f(P.u.uTime, scene.time);
    gl.uniform1f(P.u.uBreath, breath);
    gl.uniform1f(P.u.uCA, this.ca * dpr);
    gl.uniform1f(P.u.uVig, 0.15);
    gl.uniform1f(P.u.uVisc, scene.visc);
    gl.uniform1f(P.u.uFogOn, scene.fogOn ? 1 : 0);
    gl.uniform3f(P.u.uHaze, 0.94, 0.92, 0.88);
    gl.uniform2f(P.u.uShake, scene.tremble.x / cw, -scene.tremble.y / ch);
    // линзы капель антибиотика и волны захвата (в uv)
    const uvx = (x) => view.sx(x) / cw, uvy = (y) => 1 - view.sy(y) / ch;
    const nd = scene.drops.length;
    for (let i = 0; i < 3; i++) {
      const d = i < nd ? scene.drops[nd - 1 - i] : null;
      const loc = P.u['uLens' + i];
      if (!d) { gl.uniform4f(loc, 0, 0, 0.001, 0); continue; }
      const p = Math.min(1, d.t / d.fall);
      const rad = ((60 - 25 * p) * view.scale) / ch;
      gl.uniform4f(loc, uvx(d.x), uvy(d.y), rad, 0.35 + 0.65 * p);
    }
    const nw = scene.waves.length;
    for (let i = 0; i < 3; i++) {
      const wv = i < nw ? scene.waves[nw - 1 - i] : null;
      const loc = P.u['uWave' + i];
      if (!wv) { gl.uniform4f(loc, 0, 0, 0, 0); continue; }
      const e = wv.t / 1.4;
      gl.uniform4f(loc, uvx(wv.x), uvy(wv.y), ((40 + 520 * e) * view.scale) / ch, (2.2 / ch) * (1 - e) * (1 - e));
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  drawCells(scene, view, pxU) {
    const gl = this.gl;
    const sim = scene.sim;
    const bodies = scene.bodies;
    if (!bodies.length) return;
    const M = bodies[0].M;
    this.ensureMesh(M);
    const V = this.cellVerts;
    const stride = 3;
    const need = bodies.length * V * stride;
    if (!this.cellData || this.cellData.length < need) {
      this.cellData = new Float32Array(need);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vboCell);
      gl.bufferData(gl.ARRAY_BUFFER, this.cellData.byteLength, gl.DYNAMIC_DRAW);
    }
    const d = this.cellData;
    const ext = this.ext || (this.ext = new Float32Array(64));
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const c = sim.cells[b.id];
      const capW = c.spec === 'capsule' ? 0.3 : c.upgrading && c.upgrading.kind === 'capsule' ? 0.3 * (1 - c.upgrading.t / c.upgrading.total) : 0;
      const outR = 1 + capW + Math.max(0.22, 13 / (b.R * pxU));
      ext[i] = outR;
      let o = i * V * stride;
      d[o] = b.x; d[o + 1] = b.y; d[o + 2] = 0; o += 3;
      const pts = b.pts, nrm = b.nrm;
      for (let j = 0; j < M; j++) { d[o] = pts[2 * j]; d[o + 1] = pts[2 * j + 1]; d[o + 2] = 1; o += 3; }
      const e = (outR - 1) * b.R;
      for (let j = 0; j < M; j++) { d[o] = pts[2 * j] + nrm[2 * j] * e; d[o + 1] = pts[2 * j + 1] + nrm[2 * j + 1] * e; d[o + 2] = outR; o += 3; }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboCell);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d.subarray(0, need));
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iboCell);
    const P = this.progCell;
    gl.useProgram(P.p);
    gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
    gl.uniform4fv(P.u.uW2C, this.w2c); gl.uniform2fv(P.u.uTrem, this.trem);
    gl.uniform3fv(P.u.uInk, RGB.ink);
    gl.uniform3fv(P.u.uNeutral, RGB.neutral);
    gl.uniform1f(P.u.uTime, scene.time);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texNoise); gl.uniform1i(P.u.uNoise, 0);
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const c = sim.cells[b.id];
      const base = i * V * stride * 4;
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, base);
      gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 12, base + 8);
      gl.uniform3f(P.u.uCenter, b.x, b.y, b.R);
      const cap = b.capture;
      const colB = c.owner >= 0 ? RGB.strains[c.owner] : RGB.neutral;
      const colA = cap ? (cap.from >= 0 ? RGB.strains[cap.from] : RGB.neutral) : colB;
      gl.uniform3fv(P.u.uColA, colA); gl.uniform3fv(P.u.uColB, colB);
      if (cap) gl.uniform4f(P.u.uCap, Math.cos(cap.ea), Math.sin(cap.ea), Math.min(1, cap.t / 1.4), 1);
      else gl.uniform4f(P.u.uCap, 0, 0, 1, 0);
      const neutral = c.owner < 0 ? (cap ? 1 - Math.min(1, cap.t / 1.2) : 1) : 0;
      gl.uniform4f(P.u.uP, b.toxinVis, neutral, c.type === 'cyst' ? 1 : 0, c.type === 'divider' ? 1 : 0);
      const capW = c.spec === 'capsule' ? 0.3 : c.upgrading && c.upgrading.kind === 'capsule' ? 0.3 * (1 - c.upgrading.t / c.upgrading.total) : 0;
      const hl = Math.min(1, scene.highlight.get(b.id) || 0);
      gl.uniform4f(P.u.uQ, capW, hl, ext[i], 0);
      gl.uniform1f(P.u.uPx, 1 / (b.R * pxU));
      gl.uniform4f(P.u.uNuc, b.nuc.x, b.nuc.y, 0.3 + 0.03 * c.level, 0);
      gl.drawElements(gl.TRIANGLES, this.cellIdx, gl.UNSIGNED_SHORT, 0);
    }
  }
}

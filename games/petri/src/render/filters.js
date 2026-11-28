// Фильтры: «линза» (хроматическая аберрация у краёв, виньетка окуляра, дыхание фокуса, рябь вязкости)
// и «глубина резкости» (расфокус вне фокусной зоны — туман войны).
import { Filter } from 'pixi.js';

// Стандартная вершинная часть фильтров Pixi v8 (GLSL ES 3.0)
const VERT = `
in vec2 aPosition;
out vec2 vTextureCoord;
uniform highp vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
vec4 filterVertexPosition(void){
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  return vec4(position, 0.0, 1.0);
}
vec2 filterTextureCoord(void){ return aPosition * (uOutputFrame.zw * uInputSize.zw); }
void main(void){ gl_Position = filterVertexPosition(); vTextureCoord = filterTextureCoord(); }`;

const LENS_FRAG = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform float uTime;
uniform float uAber;
uniform float uVig;
uniform float uBlur;
uniform float uVisc;
uniform float uQ;
void main(){
  vec2 uv = vTextureCoord;
  vec2 c = uv - 0.5;
  float asp = uInputSize.x / uInputSize.y;
  vec2 ca = c * vec2(asp, 1.0);
  // рябь вязкой среды
  uv += vec2(sin(uv.y * 34.0 + uTime * 1.2), cos(uv.x * 26.0 + uTime * 0.9)) * uVisc * uInputSize.zw * 2.2;
  float r = length(ca) / length(vec2(asp, 1.0) * 0.5);
  float t = r * r;
  vec2 dir = c / max(length(c), 1e-4);
  vec2 off = dir * uAber * t * uInputSize.zw;
  vec4 g = texture(uTexture, uv);
  vec3 col = g.rgb;
  if (uQ > 0.5) {
    float rr = texture(uTexture, uv + off).r;
    float bb = texture(uTexture, uv - off).b;
    col = vec3(rr, g.g, bb);
    // «дыхание фокуса»: чуть расплывается и снова собирается
    vec2 d = uInputSize.zw * uBlur;
    vec3 bl = (texture(uTexture, uv + vec2(d.x, 0.0)).rgb + texture(uTexture, uv - vec2(d.x, 0.0)).rgb
             + texture(uTexture, uv + vec2(0.0, d.y)).rgb + texture(uTexture, uv - vec2(0.0, d.y)).rgb) * 0.25;
    col = mix(col, bl, clamp(uBlur * 0.55, 0.0, 0.5));
  }
  // мягкая виньетка окуляра — тёплая тень к краям
  float v = smoothstep(0.34, 1.05, r);
  col *= mix(vec3(1.0), vec3(0.80, 0.77, 0.70), v * uVig);
  finalColor = vec4(col, g.a);
}`;

export function makeLensFilter() {
  return Filter.from({
    gl: { vertex: VERT, fragment: LENS_FRAG, name: 'lens' },
    resources: {
      lensUniforms: {
        uTime: { value: 0, type: 'f32' },
        uAber: { value: 1.6, type: 'f32' },
        uVig: { value: 0.8, type: 'f32' },
        uBlur: { value: 0.4, type: 'f32' },
        uVisc: { value: 0, type: 'f32' },
        uQ: { value: 1, type: 'f32' },
      },
    },
  });
}

const FOCUS_FRAG = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uFocus;
uniform highp vec4 uInputSize;
uniform float uRadius;
uniform float uOn;
void main(){
  vec2 uv = vTextureCoord;
  vec4 base = texture(uTexture, uv);
  float f = mix(1.0, texture(uFocus, uv).r, uOn);
  float k = (1.0 - f);
  if (k < 0.01) { finalColor = base; return; }
  vec2 px = uInputSize.zw * uRadius * k;
  vec4 acc = base * 0.14;
  float wsum = 0.14;
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  for (int i = 0; i < 14; i++) {
    float a = float(i) * 2.399963 + j * 6.2831853;
    float rr = sqrt((float(i) + 0.5 + (j - 0.5) * 0.9) / 14.0);
    vec2 o = vec2(cos(a), sin(a)) * rr * px;
    float w = 1.0 - 0.45 * rr;
    acc += texture(uTexture, uv + o) * w;
    wsum += w;
  }
  vec4 bl = acc / wsum;
  // расфокус чуть светлит и обесцвечивает (как у реальной оптики)
  float lum = dot(bl.rgb, vec3(0.299, 0.587, 0.114));
  bl.rgb = mix(bl.rgb, vec3(lum) * bl.a, 0.18 * k);
  finalColor = bl;
}`;

export function makeFocusFilter(maskTexture) {
  const f = Filter.from({
    gl: { vertex: VERT, fragment: FOCUS_FRAG, name: 'focus' },
    resources: {
      uFocus: maskTexture.source,
      focusUniforms: {
        uRadius: { value: 7, type: 'f32' },
        uOn: { value: 1, type: 'f32' },
      },
    },
  });
  return f;
}

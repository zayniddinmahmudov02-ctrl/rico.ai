/**
 * WebGL2 kadr yig‘uvchi: har klip rang bilan alohida teksturaga chiziladi,
 * keyin o‘tish aralashtiriladi va ustiga subtitr/logo qatlami qo‘yiladi.
 * Ko‘rish va eksport shu bitta koddan foydalanadi.
 */
import type { BlendMode, Chroma, ColorSettings, Curves, Mask, MaskType, TransitionType } from '../core/types';
import type { Fx } from '../motion/camera';
import { curveTable, FILTERS, hasCurves } from './color';
import type { Lut } from './lut';
import type { View } from './transform';

/** Fondan ajratilgan odam va uning ostiga qo‘yiladigan narsa. */
export interface Cut {
  /** shaffof fonli nusxa (manba nisbatida) */
  source: TexImageSource;
  /** `blur` — asl kadrning xirasi, `color` — rang, `image` — boshqa rasm */
  under: 'blur' | 'color' | 'image';
  color: [number, number, number];
  plate?: { source: TexImageSource; view: View };
  /** xira fon uchun asl kadrning kadrni to‘ldirgan ko‘rinishi */
  blurView: View;
}

export interface Look {
  color: ColorSettings;
  opacity: number;
  mask?: Mask;
  chroma?: Chroma;
}

export interface Layer extends Look {
  source: TexImageSource;
  view: View;
  /** kadr to‘lmagan joyga xira fon uchun ko‘rinish; yo‘q bo‘lsa — `FramePlan.background` rangi */
  back: View | null;
  lut: Lut | null;
  cut?: Cut | null;
  /** paydo bo‘lish va so‘nish: butun qatlam (xira fon bilan) shuncha qorayadi */
  fade?: number;
}

/** Ustki qatlamdagi bitta element. */
export interface Item extends Look {
  source: TexImageSource;
  view: View;
  /** rasm kadrdan kadrga o‘zgarmaydi: teksturasi qayta yuklanmaydi */
  still: boolean;
  blend?: BlendMode;
}

export interface FramePlan {
  from: Layer | null;
  /** o‘tish paytida kelayotgan klip */
  to: Layer | null;
  transition: TransitionType;
  progress: number;
  overlay: TexImageSource | null;
  /** overlay o‘zgargandagina qayta yuklanadi */
  overlayKey: string;
  /** motion kamera effektlari: videoga qo‘llanadi, subtitr va grafikaga emas */
  fx?: Fx | null;
  /** kadr foni (0…1) */
  background: [number, number, number];
  /** ustki qatlamlar, pastdan yuqoriga */
  items: Item[];
}

const VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// tc — chap yuqoridan hisoblangan koordinata (rasm teksturalari shunday yotadi)
const LAYER = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex, uBack;
uniform sampler3D uLut;
uniform mat3 uMatrix;      // kadr → tasvir ichidagi 0…1
uniform vec4 uCrop;        // qirqilgan qism manbada: x, y, kenglik, balandlik
uniform float uHasBack;
uniform vec3 uBackColor;
uniform float uItem;       // 1 — ustki qatlam: tashqarisi shaffof, teksturasi ko‘paytirilgan alfali
uniform float uOpacity;
uniform vec4 uAdjust;      // brightness, contrast, saturation, temperature
uniform float uTint;
uniform vec4 uFilter;      // brightness, contrast, saturation, temperature
uniform vec3 uLook;        // fade, sepia, vignette
uniform float uLutSize, uLutStrength;
uniform vec4 uTone;        // ekspozitsiya, soya, yorug‘ joylar, keskinlik
uniform float uVignette, uHslOn, uCurveOn, uBackDim;
uniform vec3 uHsl[8];
uniform sampler2D uCurve, uBase;
uniform int uMask, uBlend;
uniform vec4 uShape;       // niqob: x, y, o‘lcham, burilish (radian)
uniform vec3 uEdge;        // niqob: yumshoqlik, teskari; z — tasvir nisbati
uniform vec4 uKey;         // chroma key rangi; w — yoqilganmi
uniform vec3 uKeyEdge;     // o‘xshashlik, yumshoqlik, rang qoldig‘ini o‘chirish
uniform vec2 uOut;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

vec3 adjust(vec3 c, vec4 a) {
  c *= vec3(1.0 + 0.2 * a.w, 1.0, 1.0 - 0.2 * a.w);
  c += a.x * 0.25;
  c = (c - 0.5) * (1.0 + a.y) + 0.5;
  return mix(vec3(dot(c, LUMA)), c, 1.0 + a.z);
}

// 8 rang oralig‘i bo‘yicha tus, to‘yinganlik va yorqinlik
vec3 hsl(vec3 c) {
  float hi = max(c.r, max(c.g, c.b));
  float d = hi - min(c.r, min(c.g, c.b));
  if (d < 1e-4) return c;
  float h = 60.0 * (hi == c.r ? mod((c.g - c.b) / d, 6.0) : hi == c.g ? (c.b - c.r) / d + 2.0 : (c.r - c.g) / d + 4.0);
  float at[9] = float[9](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 270.0, 300.0, 360.0);
  int i = 0;
  for (int k = 0; k < 8; k++) if (h >= at[k]) i = k;
  vec3 a = mix(uHsl[i], uHsl[(i + 1) % 8], clamp((h - at[i]) / (at[i + 1] - at[i]), 0.0, 1.0));
  float sat = d / hi;
  float turned = mod(h + a.x * 30.0, 360.0) / 60.0;
  float value = clamp(hi * (1.0 + a.z * 0.5 * sat), 0.0, 1.0);
  vec3 pure = clamp(abs(mod(turned + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return value * mix(vec3(1.0), pure, clamp(sat * (1.0 + a.y), 0.0, 1.0));
}

float heart(vec2 p) {
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return length(p - vec2(0.25, 0.75)) - 0.35355;
  vec2 a = p - vec2(0.0, 1.0);
  vec2 b = p - 0.5 * max(p.x + p.y, 0.0);
  return sqrt(min(dot(a, a), dot(b, b))) * sign(p.x - p.y);
}

float star(vec2 p) {
  const vec2 k1 = vec2(0.809016994, -0.587785252);
  const vec2 k2 = vec2(-0.809016994, -0.587785252);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= 1.0;
  vec2 ba = 0.45 * vec2(0.587785252, 0.809016994) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, 1.0);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}

float maskAlpha(vec2 uv) {
  vec2 p = (uv - 0.5 - uShape.xy) * vec2(uEdge.z, 1.0);
  float co = cos(uShape.w), si = sin(uShape.w);
  p = mat2(co, -si, si, co) * p;
  float r = uShape.z * min(uEdge.z, 1.0) * 0.5;
  float d;
  if (uMask == 1) d = p.y;
  else if (uMask == 2) d = abs(p.y) - r;
  else if (uMask == 3) d = length(p) - r;
  else if (uMask == 4) {
    vec2 q = abs(p) - vec2(uEdge.z, 1.0) * uShape.z * 0.5;
    d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  } else if (uMask == 5) d = heart(vec2(p.x, -p.y) / r * 0.6 + vec2(0.0, 0.55)) * r / 0.6;
  else d = star(vec2(p.x, -p.y) / r) * r;
  float f = max(uEdge.x * 0.5, fwidth(d));
  float alpha = 1.0 - smoothstep(-f, f, d);
  return mix(alpha, 1.0 - alpha, uEdge.y);
}

vec2 chrominance(vec3 c) {
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  return vec2(c.b - y, c.r - y);
}

vec3 blended(vec3 b, vec3 s) {
  if (uBlend == 1) return b * s;
  if (uBlend == 2) return 1.0 - (1.0 - b) * (1.0 - s);
  if (uBlend == 3) return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, b));
  if (uBlend == 4) return min(b, s);
  if (uBlend == 5) return max(b, s);
  if (uBlend == 6) return min(b + s, 1.0);
  if (uBlend == 7) return abs(b - s);
  if (uBlend == 8) return (1.0 - 2.0 * s) * b * b + 2.0 * s * b;
  return s;
}

void main() {
  vec2 tc = vec2(vUv.x, 1.0 - vUv.y);
  vec2 uv = (uMatrix * vec3(tc, 1.0)).xy;
  // chetgacha masofa chiqish pikselida: burilgan tasvir cheti silliq chiqadi
  vec2 edge = min(uv, 1.0 - uv) / max(fwidth(uv), vec2(1e-6));
  float inside = clamp(min(edge.x, edge.y) + 0.5, 0.0, 1.0);
  // xira fon: orqa tekstura pastdan yuqoriga yotadi
  vec3 bg = uHasBack > 0.5 ? texture(uBack, vUv).rgb * uBackDim : uBackColor;
  vec3 under = uBlend > 0 ? texture(uBase, gl_FragCoord.xy / uOut).rgb : vec3(0.0);
  if (inside <= 0.0) {
    outColor = uBlend > 0 ? vec4(under, 1.0) : uItem > 0.5 ? vec4(0.0) : vec4(bg, 1.0);
    return;
  }
  vec2 at = uCrop.xy + clamp(uv, 0.0, 1.0) * uCrop.zw;
  vec4 t = texture(uTex, at);
  if (uTone.w > 0.0) {
    vec2 px = 1.0 / vec2(textureSize(uTex, 0));
    vec3 near = texture(uTex, at + vec2(px.x, 0.0)).rgb + texture(uTex, at - vec2(px.x, 0.0)).rgb
      + texture(uTex, at + vec2(0.0, px.y)).rgb + texture(uTex, at - vec2(0.0, px.y)).rgb;
    t.rgb = clamp(t.rgb * (1.0 + 4.0 * uTone.w) - uTone.w * near, 0.0, t.a);
  }
  vec3 c = uItem > 0.5 && t.a > 0.0 ? t.rgb / t.a : t.rgb;
  float alpha = uMask > 0 ? maskAlpha(uv) : 1.0;
  if (uKey.w > 0.5) {
    float d = distance(chrominance(c), chrominance(uKey.rgb));
    float edge0 = uKeyEdge.x * 0.45;
    alpha *= smoothstep(edge0, edge0 + max(0.001, uKeyEdge.y * 0.3), d);
    c = mix(c, vec3(dot(c, LUMA)), (1.0 - smoothstep(edge0, edge0 + 0.3, d)) * uKeyEdge.z);
  }
  c.g *= 1.0 - 0.15 * uTint;
  c *= exp2(uTone.x * 1.5);
  c = adjust(c, uAdjust);
  float light = dot(clamp(c, 0.0, 1.0), LUMA);
  c += uTone.y * 0.35 * (1.0 - smoothstep(0.0, 0.6, light)) + uTone.z * 0.35 * smoothstep(0.4, 1.0, light);
  c = adjust(c, uFilter);
  c = mix(c, vec3(dot(c, vec3(0.393, 0.769, 0.189)), dot(c, vec3(0.349, 0.686, 0.168)), dot(c, vec3(0.272, 0.534, 0.131))), uLook.y);
  c = c * (1.0 - uLook.x) + uLook.x * 0.6;
  c = clamp(c, 0.0, 1.0);
  if (uHslOn > 0.5) c = hsl(c);
  if (uCurveOn > 0.5) {
    vec3 x = c * (255.0 / 256.0) + 0.5 / 256.0;
    c = vec3(texture(uCurve, vec2(x.r, 0.5)).r, texture(uCurve, vec2(x.g, 0.5)).g, texture(uCurve, vec2(x.b, 0.5)).b);
  }
  if (uLutStrength > 0.0) {
    vec3 cell = c * (uLutSize - 1.0) / uLutSize + 0.5 / uLutSize;
    c = mix(c, texture(uLut, cell).rgb, uLutStrength);
  }
  float d = distance(tc, vec2(0.5));
  c *= 1.0 - min(1.0, uLook.z + uVignette) * smoothstep(0.35, 0.75, d);
  float a = uOpacity * inside * alpha;
  if (uItem > 0.5) {
    a *= t.a;
    outColor = uBlend > 0 ? vec4(mix(under, blended(under, c), a), 1.0) : vec4(c * a, a);
  } else outColor = vec4(mix(bg, c, a), 1.0);
}`;

const BLUR = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uStep;
void main() {
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int x = -3; x <= 3; x++) for (int y = -3; y <= 3; y++) {
    float w = exp(-float(x * x + y * y) / 8.0);
    sum += texture(uTex, vUv + vec2(x, y) * uStep).rgb * w;
    total += w;
  }
  outColor = vec4(sum / total, 1.0);
}`;

const MIX = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uFrom, uTo;
uniform float uProgress, uAspect;
uniform int uType;

void main() {
  float p = uProgress;
  vec3 a = texture(uFrom, vUv).rgb;
  vec3 b = texture(uTo, vUv).rgb;
  vec3 c = a;
  if (uType == 1) c = mix(a, b, p);
  else if (uType == 2) c = p < 0.5 ? a * (1.0 - p * 2.0) : b * (p * 2.0 - 1.0);
  else if (uType == 3) {
    float x = vUv.x + smoothstep(0.0, 1.0, p);
    c = x < 1.0 ? texture(uFrom, vec2(x, vUv.y)).rgb : texture(uTo, vec2(x - 1.0, vUv.y)).rgb;
  } else if (uType == 4) {
    // yangi kadr pastdan ko‘tariladi
    float s = smoothstep(0.0, 1.0, p);
    c = vUv.y < s ? texture(uTo, vec2(vUv.x, vUv.y + 1.0 - s)).rgb : texture(uFrom, vec2(vUv.x, vUv.y - s)).rgb;
  } else if (uType == 5) c = mix(a, b, smoothstep(vUv.x - 0.03, vUv.x + 0.03, p * 1.06 - 0.03));
  else if (uType == 6) {
    float s = smoothstep(0.0, 1.0, p);
    a = texture(uFrom, (vUv - 0.5) / (1.0 + s * 0.6) + 0.5).rgb;
    b = texture(uTo, (vUv - 0.5) / (1.3 - 0.3 * s) + 0.5).rgb;
    c = mix(a, b, s);
  } else if (uType == 7) {
    float d = length((vUv - 0.5) * vec2(uAspect, 1.0));
    float r = p * (length(vec2(uAspect, 1.0)) * 0.5 + 0.03);
    c = mix(a, b, 1.0 - smoothstep(r - 0.015, r, d));
  } else if (uType == 8) c = p < 0.5 ? mix(a, vec3(1.0), p * 2.0) : mix(vec3(1.0), b, p * 2.0 - 1.0);
  else if (uType == 9) {
    float spread = sin(p * 3.14159265) * 0.05;
    float k = smoothstep(0.3, 0.7, p);
    c = vec3(0.0);
    for (int i = 0; i < 16; i++) {
      float angle = float(i) * 2.39996;
      vec2 at = vUv + vec2(cos(angle), sin(angle) * uAspect) * spread * sqrt((float(i) + 0.5) / 16.0);
      c += mix(texture(uFrom, at).rgb, texture(uTo, at).rgb, k) / 16.0;
    }
  } else if (uType == 10) {
    float s = smoothstep(0.0, 1.0, p);
    float zoom = 1.0 + sin(s * 3.14159265) * 0.6;
    vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0) / zoom;
    float turn = (s < 0.5 ? s : s - 1.0) * 3.14159265;
    q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q / vec2(uAspect, 1.0) + 0.5;
    c = s < 0.5 ? texture(uFrom, q).rgb : texture(uTo, q).rgb;
  }
  outColor = vec4(c, 1.0);
}`;

// tayyor kadr ustidagi motion effektlari; tekstura chetida aks ettirib takrorlanadi
const FX = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform float uAspect, uZoom, uAngle, uRgb, uSlice, uBlur, uGrain, uScan, uVignette, uSeed;
uniform float uGauss, uPixel, uMirror, uRadial;
uniform vec2 uOffset;
uniform vec4 uFlash;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  p = mat2(cos(uAngle), sin(uAngle), -sin(uAngle), cos(uAngle)) * p;
  vec2 uv = p / vec2(uAspect, 1.0) / uZoom + 0.5 + vec2(uOffset.x, -uOffset.y);
  if (uSlice > 0.0) {
    float band = floor(vUv.y * 22.0);
    if (hash(vec2(band, uSeed)) > 1.0 - 0.6 * uSlice) uv.x += (hash(vec2(uSeed, band)) - 0.5) * 0.3 * uSlice;
  }
  if (uMirror > 0.5 && uv.x > 0.5) uv.x = 1.0 - uv.x;
  if (uPixel > 0.5) {
    vec2 cells = vec2(uAspect, 1.0) * uPixel;
    uv = (floor(uv * cells) + 0.5) / cells;
  }
  vec3 c = vec3(0.0);
  int taps = uGauss > 0.0005 ? 32 : uRadial > 0.0005 ? 12 : uBlur > 0.0005 ? 9 : 1;
  for (int i = 0; i < taps; i++) {
    vec2 at = uv;
    if (uGauss > 0.0005) {
      float angle = float(i) * 2.39996;
      at += vec2(cos(angle) / uAspect, sin(angle)) * uGauss * sqrt((float(i) + 0.5) / 32.0);
    } else if (uRadial > 0.0005) at = 0.5 + (uv - 0.5) * (1.0 - uRadial * float(i) / 11.0);
    else if (taps > 1) at.x += (float(i) / 8.0 - 0.5) * uBlur;
    c += vec3(texture(uTex, at + vec2(uRgb, 0.0)).r, texture(uTex, at).g, texture(uTex, at - vec2(uRgb, 0.0)).b);
  }
  c /= float(taps);
  // donador shovqin va chiziqlar kadr o‘lchamiga bog‘liq emas: ko‘rish va eksport bir xil
  c += (hash(floor(vUv * vec2(uAspect, 1.0) * 540.0) + uSeed) - 0.5) * uGrain;
  c *= 1.0 - uScan * (0.5 + 0.5 * sin(vUv.y * 1250.0));
  c *= 1.0 - uVignette * smoothstep(0.3, 0.78, distance(vUv, vec2(0.5)));
  outColor = vec4(mix(clamp(c, 0.0, 1.0), uFlash.rgb, uFlash.a), 1.0);
}`;

const OVERLAY = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
void main() {
  outColor = texture(uTex, vec2(vUv.x, 1.0 - vUv.y));
}`;

/** keshda turadigan rasm teksturalari soni */
const STILLS = 12;

const TRANSITIONS: TransitionType[] = ['none', 'fade', 'black', 'slide', 'slideUp', 'wipe', 'zoom', 'circle', 'white', 'blur', 'spin'];
const MASKS: MaskType[] = ['linear', 'mirror', 'circle', 'rect', 'heart', 'star'];
const BLENDS: BlendMode[] = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'add', 'difference', 'softlight'];

/** `#rrggbb` → 0…1 */
export const rgb = (hex: string): [number, number, number] => {
  const v = parseInt(hex.slice(1), 16) || 0;
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};

interface DrawLook extends Look {
  lut: Lut | null;
  background: [number, number, number];
  item: boolean;
  blend?: BlendMode;
  /** xira fon qoraytirilishi */
  dim?: number;
}

interface Target {
  fbo: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
}

interface Program {
  program: WebGLProgram;
  uniform: (name: string) => WebGLUniformLocation | null;
}

export class Compositor {
  private gl: WebGL2RenderingContext;
  private layer: Program;
  private blur: Program;
  private mix: Program;
  private overlay: Program;
  private effects: Program;
  /** motion effektlari qo‘llanadigan yig‘ilgan kadr */
  private composed: Target | null = null;
  private sourceTex: WebGLTexture;
  private videoTex: WebGLTexture;
  private overlayTex: WebGLTexture;
  private overlayKey = '';
  private targets: Target[] = [];
  private small: Target[] = [];
  private luts = new Map<Lut, WebGLTexture>();
  private identity: WebGLTexture;
  private curves = new Map<string, WebGLTexture>();
  /** blend rejimi uchun tayyor kadr nusxasi */
  private base: WebGLTexture | null = null;
  /** o‘zgarmas rasmlarning teksturalari, oxirgi ishlatilgani oxirida */
  private stills = new Map<TexImageSource, WebGLTexture>();

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('WebGL2 ishlamayapti. Chrome/Edge sozlamalarida apparat tezlashtirishni yoqing.');
    this.gl = gl;
    this.layer = this.build(LAYER);
    this.blur = this.build(BLUR);
    this.mix = this.build(MIX);
    this.overlay = this.build(OVERLAY);
    this.effects = this.build(FX);
    this.sourceTex = this.texture();
    this.videoTex = this.texture();
    this.overlayTex = this.texture();
    this.identity = this.lutTexture({
      size: 2,
      data: new Uint8Array([0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 255, 255, 0, 255, 0, 0, 255, 255, 255, 0, 255, 255, 0, 255, 255, 255, 255, 255, 255, 255]),
    });
    gl.bindVertexArray(gl.createVertexArray());
  }

  resize(width: number, height: number) {
    if (this.canvas.width === width && this.canvas.height === height && this.targets.length) return;
    this.canvas.width = width;
    this.canvas.height = height;
    const gl = this.gl;
    for (const t of [...this.targets, ...this.small]) {
      gl.deleteFramebuffer(t.fbo);
      gl.deleteTexture(t.texture);
    }
    this.targets = [this.target(width, height), this.target(width, height)];
    const w = Math.max(16, Math.round(width / 16));
    const h = Math.max(16, Math.round(height / 16));
    this.small = [this.target(w, h), this.target(w, h)];
    if (this.composed) {
      gl.deleteFramebuffer(this.composed.fbo);
      gl.deleteTexture(this.composed.texture);
      this.composed = null;
    }
    this.overlayKey = '';
    if (this.base) {
      gl.deleteTexture(this.base);
      this.base = null;
    }
  }

  render(plan: FramePlan) {
    const gl = this.gl;
    const { width, height } = this.canvas;
    this.drawLayer(plan.from, this.targets[0], plan.background);
    if (plan.to) this.drawLayer(plan.to, this.targets[1], plan.background);

    // effekt bo‘lsa, kadr avval oraliq teksturaga yig‘iladi
    if (plan.fx && !this.composed) {
      this.composed = this.target(width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, plan.fx ? this.composed!.fbo : null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.mix.program);
    this.bind(0, this.targets[0].texture);
    this.bind(1, this.targets[plan.to ? 1 : 0].texture);
    gl.uniform1i(this.mix.uniform('uFrom'), 0);
    gl.uniform1i(this.mix.uniform('uTo'), 1);
    gl.uniform1i(this.mix.uniform('uType'), plan.to ? TRANSITIONS.indexOf(plan.transition) : 0);
    gl.uniform1f(this.mix.uniform('uProgress'), plan.progress);
    gl.uniform1f(this.mix.uniform('uAspect'), width / height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (plan.fx) this.drawEffects(plan.fx);
    if (plan.items.length) this.drawItems(plan.items);

    if (!plan.overlay) return;
    this.bind(0, this.overlayTex);
    if (plan.overlayKey !== this.overlayKey) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, plan.overlay);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      this.overlayKey = plan.overlayKey;
    }
    gl.useProgram(this.overlay.program);
    gl.uniform1i(this.overlay.uniform('uTex'), 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private drawEffects(fx: Fx) {
    const gl = this.gl;
    const u = this.effects.uniform;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.effects.program);
    this.bind(0, this.composed!.texture);
    gl.uniform1i(u('uTex'), 0);
    gl.uniform1f(u('uAspect'), this.canvas.width / this.canvas.height);
    gl.uniform1f(u('uZoom'), fx.zoom);
    gl.uniform1f(u('uAngle'), fx.angle);
    gl.uniform2f(u('uOffset'), fx.x, fx.y);
    gl.uniform1f(u('uRgb'), fx.rgb);
    gl.uniform1f(u('uSlice'), fx.slice);
    gl.uniform1f(u('uBlur'), fx.blur);
    gl.uniform1f(u('uGrain'), fx.grain);
    gl.uniform1f(u('uScan'), fx.scan);
    gl.uniform1f(u('uVignette'), fx.vignette);
    gl.uniform1f(u('uSeed'), fx.seed);
    gl.uniform1f(u('uGauss'), fx.gauss ?? 0);
    gl.uniform1f(u('uPixel'), fx.pixel ?? 0);
    gl.uniform1f(u('uMirror'), fx.mirror ?? 0);
    gl.uniform1f(u('uRadial'), fx.radial ?? 0);
    gl.uniform4f(u('uFlash'), ...fx.flash);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private drawLayer(layer: Layer | null, target: Target, background: [number, number, number]) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.width, target.height);
    if (!layer) {
      gl.clearColor(...background, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    if (layer.cut) this.drawCut(layer, layer.cut, target, background);
    else this.drawPlain(layer, target, background);
    if ((layer.fade ?? 1) < 1) this.darken(layer.fade!);
  }

  /** bog‘langan framebuffer ranglarini `k` ga ko‘paytiradi */
  private darken(k: number) {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendColor(k, k, k, 1);
    gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  private drawPlain(layer: Layer, target: Target, background: [number, number, number]) {
    this.upload(this.sourceTex, layer.source, false);
    const look: DrawLook = { ...layer, background, item: false };
    // chroma key ostida asl rangning xirasi qolmasin
    const back = layer.chroma ? null : layer.back;
    if (back) this.drawBlur(layer.source, back, target, { ...look, opacity: 1, mask: undefined, chroma: undefined });
    this.drawSource(this.sourceTex, layer.view, look, !!back);
  }

  /** Manbaning kichik nusxasini ikki marta xiralashtiradi va 2-birlikka bog‘laydi. */
  private drawBlur(source: TexImageSource, view: View, target: Target, look: DrawLook) {
    const gl = this.gl;
    const [a, b] = this.small;
    this.upload(this.sourceTex, source, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fbo);
    gl.viewport(0, 0, a.width, a.height);
    this.drawSource(this.sourceTex, view, look, false);
    gl.useProgram(this.blur.program);
    gl.uniform1i(this.blur.uniform('uTex'), 2);
    for (const [from, to] of [[a, b], [b, a]]) {
      this.bind(2, from.texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.uniform2f(this.blur.uniform('uStep'), 1 / from.width, 1 / from.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    this.bind(2, a.texture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.width, target.height);
  }

  /** Fondan ajratilgan odam: avval ostidagi fon, ustiga odam. */
  private drawCut(layer: Layer, cut: Cut, target: Target, background: [number, number, number]) {
    const gl = this.gl;
    const flat: DrawLook = { color: layer.color, lut: null, opacity: 1, background, item: false };
    if (cut.under === 'blur') {
      this.drawBlur(layer.source, cut.blurView, target, flat);
      // to‘liq kadr xira nusxa bilan to‘ldiriladi: tasvirdan tashqarida ko‘rinish yo‘q
      this.drawSource(this.sourceTex, { ...cut.blurView, matrix: new Float32Array([0, 0, 0, 0, 0, 0, -1, -1, 1]) }, { ...flat, dim: 0.85 }, true);
    } else {
      gl.clearColor(...(cut.under === 'color' ? cut.color : background), 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (cut.plate) {
        this.upload(this.sourceTex, cut.plate.source, false);
        this.drawSource(this.sourceTex, cut.plate.view, { ...flat, background: cut.color }, false);
      }
    }
    this.upload(this.videoTex, cut.source, true);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawSource(this.videoTex, layer.view, { ...layer, background, item: true }, false);
    gl.disable(gl.BLEND);
  }

  /** Ustki qatlamlar tayyor kadr ustiga qo‘yiladi. */
  private drawItems(items: Item[]) {
    const gl = this.gl;
    const { width, height } = this.canvas;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const item of items) {
      const texture = this.itemTexture(item);
      const look: DrawLook = { ...item, lut: null, background: [0, 0, 0], item: true };
      if (item.blend && item.blend !== 'normal') {
        // aralashtirish rejimi ostidagi tayyor kadrni o‘qiydi
        if (!this.base) {
          this.base = this.texture();
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, width, height, 0, gl.RGB, gl.UNSIGNED_BYTE, null);
        }
        this.bind(3, this.base);
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
        gl.disable(gl.BLEND);
        this.drawSource(texture, item.view, look, false);
        gl.enable(gl.BLEND);
      } else this.drawSource(texture, item.view, look, false);
    }
    gl.disable(gl.BLEND);
  }

  private upload(texture: WebGLTexture, source: TexImageSource, premultiply: boolean) {
    const gl = this.gl;
    this.bind(0, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  private itemTexture(item: Item): WebGLTexture {
    const gl = this.gl;
    const cached = item.still ? this.stills.get(item.source) : undefined;
    if (cached) {
      this.stills.delete(item.source);
      this.stills.set(item.source, cached);
      return cached;
    }
    let texture: WebGLTexture;
    if (item.still) {
      texture = this.texture();
      this.stills.set(item.source, texture);
      for (const [source, old] of this.stills) {
        if (this.stills.size <= STILLS) break;
        gl.deleteTexture(old);
        this.stills.delete(source);
      }
    } else texture = this.videoTex;
    this.upload(texture, item.source, true);
    return texture;
  }

  private curveTexture(curves: Curves): WebGLTexture {
    const gl = this.gl;
    const key = JSON.stringify(curves);
    let texture = this.curves.get(key);
    if (!texture) {
      texture = this.texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, curveTable(curves));
      this.curves.set(key, texture);
      // sudrash paytida har holat uchun yangi tekstura paydo bo‘ladi: eskisi tashlanadi
      for (const [old, value] of this.curves) {
        if (this.curves.size <= 8) break;
        gl.deleteTexture(value);
        this.curves.delete(old);
      }
    }
    return texture;
  }

  private drawSource(texture: WebGLTexture, view: View, look: DrawLook, back: boolean) {
    const gl = this.gl;
    const u = this.layer.uniform;
    const c = look.color;
    const filter = FILTERS[c.filter] ?? FILTERS.none;
    const k = c.filterStrength;
    gl.useProgram(this.layer.program);
    let lut = this.identity;
    if (look.lut) {
      lut = this.luts.get(look.lut) ?? this.lutTexture(look.lut);
      this.luts.set(look.lut, lut);
    }
    const curves = hasCurves(c.curves) ? this.curveTexture(c.curves!) : null;
    this.bind(0, texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, lut);
    gl.uniform1i(u('uTex'), 0);
    gl.uniform1i(u('uLut'), 1);
    gl.uniform1i(u('uBack'), 2);
    gl.uniform1i(u('uBase'), 3);
    gl.uniform1i(u('uCurve'), 4);
    if (!back) this.bind(2, this.overlayTex);
    if (curves) this.bind(4, curves);
    gl.uniform1f(u('uHasBack'), back ? 1 : 0);
    gl.uniform1f(u('uBackDim'), look.dim ?? 0.45);
    gl.uniform3f(u('uBackColor'), ...look.background);
    gl.uniform1f(u('uItem'), look.item ? 1 : 0);
    gl.uniform1f(u('uOpacity'), look.opacity);
    gl.uniformMatrix3fv(u('uMatrix'), false, view.matrix);
    gl.uniform4f(u('uCrop'), ...view.crop);
    gl.uniform4f(u('uAdjust'), c.brightness, c.contrast, c.saturation, c.temperature);
    gl.uniform1f(u('uTint'), c.tint);
    gl.uniform4f(u('uFilter'), filter.brightness * k, filter.contrast * k, filter.saturation * k, filter.temperature * k);
    gl.uniform3f(u('uLook'), filter.fade * k, filter.sepia * k, filter.vignette * k);
    gl.uniform1f(u('uLutSize'), look.lut?.size ?? 2);
    gl.uniform1f(u('uLutStrength'), look.lut ? c.lutStrength : 0);
    gl.uniform4f(u('uTone'), c.exposure ?? 0, c.shadows ?? 0, c.highlights ?? 0, (c.sharpness ?? 0) * 0.8);
    gl.uniform1f(u('uVignette'), c.vignette ?? 0);
    const hsl = c.hsl?.some((row) => row.some(Boolean)) ? c.hsl : null;
    gl.uniform1f(u('uHslOn'), hsl ? 1 : 0);
    if (hsl) gl.uniform3fv(u('uHsl[0]'), hsl.flat());
    gl.uniform1f(u('uCurveOn'), curves ? 1 : 0);
    const mask = look.mask;
    gl.uniform1i(u('uMask'), mask ? MASKS.indexOf(mask.type) + 1 : 0);
    if (mask) {
      gl.uniform4f(u('uShape'), mask.x, mask.y, mask.size, (mask.rotation * Math.PI) / 180);
      gl.uniform3f(u('uEdge'), mask.feather, mask.invert ? 1 : 0, view.box.w / (view.box.h || 1));
    }
    const chroma = look.chroma;
    gl.uniform4f(u('uKey'), ...rgb(chroma?.color ?? '#000000'), chroma ? 1 : 0);
    if (chroma) gl.uniform3f(u('uKeyEdge'), chroma.similarity, chroma.smooth, chroma.spill);
    gl.uniform1i(u('uBlend'), look.blend ? Math.max(0, BLENDS.indexOf(look.blend)) : 0);
    gl.uniform2f(u('uOut'), this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private bind(unit: number, texture: WebGLTexture) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
  }

  private texture(): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture();
    this.bind(0, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private lutTexture(lut: Lut): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, texture);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, lut.size, lut.size, lut.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut.data);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private target(width: number, height: number): Target {
    const gl = this.gl;
    const texture = this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { fbo, texture, width, height };
  }

  private build(fragment: string): Program {
    const gl = this.gl;
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(`Shader xatosi: ${gl.getShaderInfoLog(shader)}`);
      }
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    const cache = new Map<string, WebGLUniformLocation | null>();
    return {
      program,
      uniform: (name) => {
        if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name));
        return cache.get(name)!;
      },
    };
  }
}

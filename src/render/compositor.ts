/**
 * WebGL2 kadr yig‘uvchi: har klip rang bilan alohida teksturaga chiziladi,
 * keyin o‘tish aralashtiriladi va ustiga subtitr/logo qatlami qo‘yiladi.
 * Ko‘rish va eksport shu bitta koddan foydalanadi.
 */
import type { ColorSettings, TransitionType } from '../core/types';
import type { Fx } from '../motion/camera';
import { FILTERS } from './color';
import type { Lut } from './lut';
import type { View } from './transform';

export interface Layer {
  source: TexImageSource;
  view: View;
  /** kadr to‘lmagan joyga xira fon uchun ko‘rinish; yo‘q bo‘lsa — `FramePlan.background` rangi */
  back: View | null;
  color: ColorSettings;
  lut: Lut | null;
}

/** Ustki qatlamdagi bitta element. */
export interface Item {
  source: TexImageSource;
  view: View;
  color: ColorSettings;
  opacity: number;
  /** rasm kadrdan kadrga o‘zgarmaydi: teksturasi qayta yuklanmaydi */
  still: boolean;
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

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

vec3 adjust(vec3 c, vec4 a) {
  c *= vec3(1.0 + 0.2 * a.w, 1.0, 1.0 - 0.2 * a.w);
  c += a.x * 0.25;
  c = (c - 0.5) * (1.0 + a.y) + 0.5;
  return mix(vec3(dot(c, LUMA)), c, 1.0 + a.z);
}

void main() {
  vec2 tc = vec2(vUv.x, 1.0 - vUv.y);
  vec2 uv = (uMatrix * vec3(tc, 1.0)).xy;
  // chetgacha masofa chiqish pikselida: burilgan tasvir cheti silliq chiqadi
  vec2 edge = min(uv, 1.0 - uv) / max(fwidth(uv), vec2(1e-6));
  float inside = clamp(min(edge.x, edge.y) + 0.5, 0.0, 1.0);
  // xira fon: orqa tekstura pastdan yuqoriga yotadi
  vec3 bg = uHasBack > 0.5 ? texture(uBack, vUv).rgb * 0.45 : uBackColor;
  if (inside <= 0.0) {
    outColor = uItem > 0.5 ? vec4(0.0) : vec4(bg, 1.0);
    return;
  }
  vec4 t = texture(uTex, uCrop.xy + clamp(uv, 0.0, 1.0) * uCrop.zw);
  vec3 c = uItem > 0.5 && t.a > 0.0 ? t.rgb / t.a : t.rgb;
  c.g *= 1.0 - 0.15 * uTint;
  c = adjust(c, uAdjust);
  c = adjust(c, uFilter);
  c = mix(c, vec3(dot(c, vec3(0.393, 0.769, 0.189)), dot(c, vec3(0.349, 0.686, 0.168)), dot(c, vec3(0.272, 0.534, 0.131))), uLook.y);
  c = c * (1.0 - uLook.x) + uLook.x * 0.6;
  c = clamp(c, 0.0, 1.0);
  if (uLutStrength > 0.0) {
    vec3 at = c * (uLutSize - 1.0) / uLutSize + 0.5 / uLutSize;
    c = mix(c, texture(uLut, at).rgb, uLutStrength);
  }
  float d = distance(tc, vec2(0.5));
  c *= 1.0 - uLook.z * smoothstep(0.35, 0.75, d);
  if (uItem > 0.5) {
    float a = t.a * uOpacity * inside;
    outColor = vec4(c * a, a);
  } else outColor = vec4(mix(bg, c, inside), 1.0);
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
  vec3 c = vec3(0.0);
  int taps = uBlur > 0.0005 ? 9 : 1;
  for (int i = 0; i < taps; i++) {
    vec2 at = uv + vec2(taps > 1 ? (float(i) / 8.0 - 0.5) * uBlur : 0.0, 0.0);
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

const TRANSITIONS: TransitionType[] = ['none', 'fade', 'black', 'slide', 'slideUp', 'wipe', 'zoom', 'circle'];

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
    this.bind(0, this.sourceTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, layer.source);
    const look = { color: layer.color, lut: layer.lut, background, item: false, opacity: 1 };

    if (layer.back) {
      // kichik o‘lchamda chizib, ikki marta xiralashtiriladi
      const [a, b] = this.small;
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.fbo);
      gl.viewport(0, 0, a.width, a.height);
      this.drawSource(this.sourceTex, layer.back, look, false);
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
    this.drawSource(this.sourceTex, layer.view, look, !!layer.back);
  }

  /** Ustki qatlamlar tayyor kadr ustiga qo‘yiladi. */
  private drawItems(items: Item[]) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const item of items) {
      const texture = this.itemTexture(item);
      this.drawSource(texture, item.view, { color: item.color, lut: null, background: [0, 0, 0], item: true, opacity: item.opacity }, false);
    }
    gl.disable(gl.BLEND);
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
    this.bind(0, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, item.source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    return texture;
  }

  private drawSource(
    texture: WebGLTexture, view: View,
    look: { color: ColorSettings; lut: Lut | null; background: [number, number, number]; item: boolean; opacity: number },
    back: boolean,
  ) {
    const gl = this.gl;
    const u = this.layer.uniform;
    const c = look.color;
    const filter = FILTERS[c.filter] ?? FILTERS.none;
    const k = c.filterStrength;
    gl.useProgram(this.layer.program);
    this.bind(0, texture);
    let lut = this.identity;
    if (look.lut) {
      lut = this.luts.get(look.lut) ?? this.lutTexture(look.lut);
      this.luts.set(look.lut, lut);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, lut);
    gl.uniform1i(u('uTex'), 0);
    gl.uniform1i(u('uLut'), 1);
    gl.uniform1i(u('uBack'), 2);
    if (!back) this.bind(2, this.overlayTex);
    gl.uniform1f(u('uHasBack'), back ? 1 : 0);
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

/** WebGL2 chizuvchi: ko‘z qatlamlari → og‘iz ichi (tish va til) → teri to‘ri. */
import type { Pt } from '../face/template';
import type { Affine, Deformed } from '../mesh/deform';
import type { Mesh, Rows } from '../mesh/triangulate';
import { defaultTeeth, type TeethSettings } from '../mouth/settings';
import { brightnessAround, teethSet } from '../mouth/teeth';
import type { EyeAsset } from './layers';

/** rasm pikseli → kanvas pikseli */
export interface View {
  scale: number;
  x: number;
  y: number;
}

const VS = `#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aExtra;
layout(location=2) in vec3 aRest;
uniform vec4 uView;
out vec2 vPos;
out vec2 vExtra;
out vec3 vRest;
void main() {
  vPos = aPos;
  vExtra = aExtra;
  vRest = aRest;
  gl_Position = vec4(aPos * uView.xy + uView.zw, 0.0, 1.0);
}`;

const FS_IMAGE = `#version 300 es
precision highp float;
in vec2 vExtra;
uniform sampler2D uTex;
out vec4 color;
// shaffof bo‘lmagan rasmda alfa 1; shaffofida (rico ai «Fon») o‘zi saqlanadi
void main() { color = texture(uTex, vExtra); }`;

const FS_EYE = `#version 300 es
precision highp float;
in vec2 vPos;
uniform sampler2D uTex;
uniform sampler2D uIris;
uniform sampler2D uOriginal;
uniform float uClean;
uniform mat3 uInverse;
uniform vec4 uRect;
uniform vec2 uIrisCenter;
uniform float uIrisHalf;
out vec4 color;
void main() {
  vec2 p = (uInverse * vec3(vPos, 1.0)).xy;
  vec2 uv = (p - uRect.xy) / uRect.zw;
  // avval yangi ko‘z to‘liq yig‘iladi, keyin asl rasm bilan aralashtiriladi
  vec3 c = texture(uTex, uv).rgb;
  vec2 q = (p - uIrisCenter) / (2.0 * uIrisHalf) + 0.5;
  if (q.x >= 0.0 && q.x <= 1.0 && q.y >= 0.0 && q.y <= 1.0) {
    vec4 iris = texture(uIris, q);
    c = mix(c, iris.rgb, iris.a);
  }
  color = vec4(mix(texture(uOriginal, uv).rgb, c, uClean), 1.0);
}`;

// Og‘iz ichi Ogiz.draw bilan 2D kanvasga chiziladi; bu shader uni teshikka joylaydi.
const FS_MOUTH = `#version 300 es
precision highp float;
in vec2 vPos;
in vec3 vRest;      // xy: tinch holat pikseli, z: tinch holatga nisbatan ochilish
uniform sampler2D uTex;
uniform vec2 uImageSize;
uniform sampler2D uInside;
uniform float uHasInside;
uniform vec4 uInsideRect;   // og‘iz ichi kanvasining o‘rni, chiqish kanvasi piksellarida
uniform vec3 uViewPx;       // rasm pikseli → chiqish pikseli: masshtab, x, y
out vec4 color;
void main() {
  vec2 p = vPos * uViewPx.x + uViewPx.yz;
  vec3 c = uHasInside > 0.5 ? texture(uInside, (p - uInsideRect.xy) / uInsideRect.zw).rgb : vec3(0.086, 0.024, 0.039);
  // ochilmagan joyda rasmning o‘zi ko‘rinadi (yopiq lab chizig‘i yoki asl tishlar)
  vec3 photo = texture(uTex, vRest.xy / uImageSize).rgb;
  color = vec4(mix(photo, c, smoothstep(0.003, 0.03, vRest.z)), 1.0);
}`;

/** Shundan kam ochilgan og‘izda tish chizilmaydi — rasmning o‘zi ko‘rinadi. */
export const TEETH_MIN_OPEN = 0.003;

/**
 * Og‘iz lentasining har bir ustuni uchun tinch holatga nisbatan ochilish,
 * og‘iz kengligi ulushida (burchak ustunlari qo‘shnisidan olinadi).
 */
export function mouthOpening(mesh: Mesh, positions: Float32Array): number[] {
  const { upper, lower } = mesh.mouth;
  const n = upper.length;
  const gap = (p: ArrayLike<number>, i: number) =>
    Math.hypot(p[lower[i] * 2] - p[upper[i] * 2], p[lower[i] * 2 + 1] - p[upper[i] * 2 + 1]);
  const width = Math.hypot(
    positions[upper[n - 1] * 2] - positions[upper[0] * 2], positions[upper[n - 1] * 2 + 1] - positions[upper[0] * 2 + 1]) || 1;
  const open = upper.map((_, i) => Math.max(0, gap(positions, i) - gap(mesh.rest, i)) / width);
  open[0] = open[1];
  open[n - 1] = open[n - 2];
  return open;
}

/** Og‘iz atrofidagi teri yorug‘ligi (tinch holat, rasm piksellarida). */
function mouthBrightness(source: HTMLCanvasElement, mesh: Mesh): number {
  const ids = [...mesh.mouth.upper, ...mesh.mouth.lower];
  const xs = ids.map((v) => mesh.rest[v * 2]);
  const ys = ids.map((v) => mesh.rest[v * 2 + 1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const w = x1 - x0;
  return brightnessAround(source, x0 - w * 0.25, cy - w * 0.45, x1 + w * 0.25, cy + w * 0.45);
}

interface Program {
  program: WebGLProgram;
  uniform: (name: string) => WebGLUniformLocation | null;
}

/** Og‘iz ichini chizish uchun kerakli qism (MouthShape ham mos keladi). */
export interface MouthLook {
  /** til ko‘tarilishi 0..1 */
  tongue: number;
  /** yo‘q bo‘lsa — standart (erkak, 1, 0) */
  teeth?: TeethSettings;
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private image: Program;
  private eye: Program;
  private mouth: Program;
  private imageTex: WebGLTexture | null = null;
  private backTex: WebGLTexture | null = null;
  private imageW = 1;
  private imageH = 1;
  private eyes: (EyeAsset & { tex: WebGLTexture; irisTex: WebGLTexture; origTex: WebGLTexture })[] = [];
  private mesh: Mesh | null = null;
  private source: HTMLCanvasElement | null = null;
  /** Ogiz.brightnessFrom — rasm va nuqtalar o‘zgarganda bir marta */
  private brightness = 0.9;
  private inside = document.createElement('canvas');
  private insideCtx = this.inside.getContext('2d')!;
  private insideTex: WebGLTexture;
  private insideSize: [number, number] = [0, 0];
  private insideRect: [number, number, number, number] = [0, 0, 1, 1];
  private vao: WebGLVertexArrayObject;
  private posBuf: WebGLBuffer;
  private extraBuf: WebGLBuffer;
  private idxBuf: WebGLBuffer;
  private restBuf: WebGLBuffer;

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas, preserve = false, private alpha = false) {
    const gl = canvas.getContext('webgl2', {
      antialias: true, alpha, preserveDrawingBuffer: preserve,
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('Brauzerda WebGL2 ishlamayapti.');
    this.gl = gl;
    this.image = this.compile(FS_IMAGE);
    this.eye = this.compile(FS_EYE);
    this.mouth = this.compile(FS_MOUTH);
    this.vao = gl.createVertexArray()!;
    this.posBuf = gl.createBuffer()!;
    this.extraBuf = gl.createBuffer()!;
    this.idxBuf = gl.createBuffer()!;
    this.restBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    [this.posBuf, this.extraBuf].forEach((buf, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 0, 0);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.restBuf);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.bindVertexArray(null);
    this.insideTex = this.texture(this.inside);
  }

  private compile(fragment: string): Program {
    const gl = this.gl;
    const program = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(`Shader xatosi: ${gl.getShaderInfoLog(shader)}`);
      }
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Shader bog‘lanmadi: ${gl.getProgramInfoLog(program)}`);
    const cache = new Map<string, WebGLUniformLocation | null>();
    return {
      program,
      uniform: (name) => {
        if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name));
        return cache.get(name)!;
      },
    };
  }

  private texture(source: TexImageSource | ImageData): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  setImage(source: HTMLCanvasElement) {
    if (this.imageTex) this.gl.deleteTexture(this.imageTex);
    this.gl.pixelStorei(this.gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, this.alpha);
    this.imageTex = this.texture(source);
    this.gl.pixelStorei(this.gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.imageW = source.width;
    this.imageH = source.height;
    this.source = source;
  }

  /** "To‘liq rasm" rejimi uchun xira fon (null — fon yo‘q). */
  setBackdrop(source: HTMLCanvasElement | null) {
    if (this.backTex) this.gl.deleteTexture(this.backTex);
    this.backTex = source ? this.texture(source) : null;
  }

  setMesh(mesh: Mesh, eyes: EyeAsset[]) {
    this.mesh = mesh;
    this.brightness = this.source ? mouthBrightness(this.source, mesh) : 0.9;
    for (const e of this.eyes) {
      this.gl.deleteTexture(e.tex);
      this.gl.deleteTexture(e.irisTex);
      this.gl.deleteTexture(e.origTex);
    }
    this.eyes = eyes.map((e) => ({
      ...e, tex: this.texture(e.sclera), irisTex: this.texture(e.iris), origTex: this.texture(e.original),
    }));
  }

  private draw(pos: Float32Array, extra: Float32Array, idx: Uint32Array, rest?: Float32Array) {
    const gl = this.gl;
    if (rest) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.restBuf);
      gl.bufferData(gl.ARRAY_BUFFER, rest, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(2);
    } else gl.disableVertexAttribArray(2);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.extraBuf);
    gl.bufferData(gl.ARRAY_BUFFER, extra, gl.DYNAMIC_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.DYNAMIC_DRAW);
    gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_INT, 0);
  }

  /** Ikki qator tugun orasidagi lenta (ko‘z yoki og‘iz teshigi). */
  private strip(rows: Rows, positions: Float32Array) {
    const n = rows.upper.length;
    const pos = new Float32Array(n * 4);
    const extra = new Float32Array(n * 4);
    const idx = new Uint32Array((n - 1) * 6);
    for (let i = 0; i < n; i++) {
      [rows.upper[i], rows.lower[i]].forEach((v, side) => {
        const k = (i * 2 + side) * 2;
        pos[k] = positions[v * 2];
        pos[k + 1] = positions[v * 2 + 1];
        extra[k] = side;
        extra[k + 1] = (i / (n - 1)) * 2 - 1;
      });
      if (i < n - 1) idx.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3], i * 6);
    }
    return { pos, extra, idx };
  }

  /**
   * Og‘iz ichini (tish, til) Ogiz.draw bilan 2D kanvasga chizib, teksturaga yuklaydi.
   * pos — og‘iz lentasi (strip), rasm piksellarida. Rasmlar hali yuklanmagan bo‘lsa false.
   */
  private drawInside(pos: Float32Array, n: number, look: MouthLook, view: View): boolean {
    const teeth = look.teeth ?? defaultTeeth();
    const set = teethSet(teeth.gender);
    if (!set) return false;
    const upperLip: Pt[] = [];
    const lowerLip: Pt[] = [];
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      for (const [row, k] of [[upperLip, 0], [lowerLip, 2]] as const) {
        const p = { x: pos[i * 4 + k] * view.scale + view.x, y: pos[i * 4 + k + 1] * view.scale + view.y };
        row.push(p);
        x0 = Math.min(x0, p.x);
        y0 = Math.min(y0, p.y);
        x1 = Math.max(x1, p.x);
        y1 = Math.max(y1, p.y);
      }
    }
    x0 = Math.max(0, Math.floor(x0) - 4);
    y0 = Math.max(0, Math.floor(y0) - 4);
    x1 = Math.min(this.canvas.width, Math.ceil(x1) + 4);
    y1 = Math.min(this.canvas.height, Math.ceil(y1) + 4);
    if (x1 - x0 < 2 || y1 - y0 < 2) return false;

    const c = this.inside;
    // kanvas faqat kattalashadi — har kadrda qayta ajratilmaydi
    if (c.width < x1 - x0 || c.height < y1 - y0) {
      c.width = Math.max(c.width, Math.ceil((x1 - x0) / 64) * 64);
      c.height = Math.max(c.height, Math.ceil((y1 - y0) / 64) * 64);
    }
    const ctx = this.insideCtx;
    ctx.setTransform(1, 0, 0, 1, -x0, -y0);
    ctx.fillStyle = '#16060a';
    ctx.fillRect(x0, y0, c.width, c.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    Ogiz.draw(ctx, set, {
      upperLip, lowerLip, tongueUp: look.tongue, brightness: this.brightness,
      teethScale: teeth.scale, teethShift: teeth.shift,
    });

    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.insideTex);
    if (this.insideSize[0] !== c.width || this.insideSize[1] !== c.height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      this.insideSize = [c.width, c.height];
    } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c);
    this.insideRect = [x0, y0, c.width, c.height];
    return true;
  }

  /** frame = null bo‘lsa faqat fon tozalanadi (rasm yo‘q holat). */
  render(frame: Deformed | null, look: MouthLook, view: View, clear: [number, number, number] = [0.05, 0.055, 0.075]) {
    const gl = this.gl;
    const mesh = this.mesh;
    const width = this.canvas.width;
    const height = this.canvas.height;
    gl.viewport(0, 0, width, height);
    gl.clearColor(...clear, this.alpha ? 0 : 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!frame || !mesh || !this.imageTex) return;
    gl.bindVertexArray(this.vao);

    const sx = (view.scale * 2) / width;
    const sy = (-view.scale * 2) / height;
    const tx = (view.x * 2) / width - 1;
    const ty = 1 - (view.y * 2) / height;
    const use = (p: Program) => {
      gl.useProgram(p.program);
      gl.uniform4f(p.uniform('uView'), sx, sy, tx, ty);
    };
    const bind = (unit: number, tex: WebGLTexture) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    };

    if (this.backTex) {
      gl.useProgram(this.image.program);
      gl.uniform4f(this.image.uniform('uView'), 1, 1, 0, 0);
      gl.uniform1i(this.image.uniform('uTex'), 0);
      bind(0, this.backTex);
      this.draw(
        new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]),
        new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]),
        new Uint32Array([0, 1, 2, 0, 2, 3]),
      );
    }

    // Ko‘z qatlamlari
    use(this.eye);
    gl.uniform1i(this.eye.uniform('uTex'), 0);
    gl.uniform1i(this.eye.uniform('uIris'), 1);
    gl.uniform1i(this.eye.uniform('uOriginal'), 2);
    mesh.eyes.forEach((rows, i) => {
      const asset = this.eyes[i];
      const state = frame.eyes[i];
      const [a, b, c, d, e, f]: Affine = state.inverse;
      gl.uniformMatrix3fv(this.eye.uniform('uInverse'), false, [a, d, 0, b, e, 0, c, f, 1]);
      gl.uniform4f(this.eye.uniform('uRect'), asset.x, asset.y, asset.sclera.width, asset.sclera.height);
      gl.uniform2f(this.eye.uniform('uIrisCenter'), asset.irisX + state.gaze.x, asset.irisY + state.gaze.y);
      gl.uniform1f(this.eye.uniform('uIrisHalf'), asset.irisHalf);
      bind(0, asset.tex);
      bind(1, asset.irisTex);
      bind(2, asset.origTex);
      gl.uniform1f(this.eye.uniform('uClean'), state.clean);
      const s = this.strip(rows, frame.positions);
      this.draw(s.pos, s.extra, s.idx);
    });

    // Og‘iz ichi: tish va til (Ogiz), yuz deformatsiyasidan keyingi lab nuqtalari bo‘yicha
    const rows = mesh.mouth;
    const s = this.strip(rows, frame.positions);
    const n = rows.upper.length;
    const open = mouthOpening(mesh, frame.positions);
    const rest = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const u = rows.upper[i];
      const l = rows.lower[i];
      rest.set([mesh.rest[u * 2], mesh.rest[u * 2 + 1], open[i], mesh.rest[l * 2], mesh.rest[l * 2 + 1], open[i]], i * 6);
    }
    // yopiq og‘izda (M, B, P, pauza) hech narsa chizilmaydi — rasmning o‘zi ko‘rinadi
    const inside = Math.max(...open) > TEETH_MIN_OPEN && this.drawInside(s.pos, n, look, view);
    use(this.mouth);
    gl.uniform1i(this.mouth.uniform('uTex'), 0);
    gl.uniform1i(this.mouth.uniform('uInside'), 1);
    gl.uniform1f(this.mouth.uniform('uHasInside'), inside ? 1 : 0);
    gl.uniform4f(this.mouth.uniform('uInsideRect'), ...this.insideRect);
    gl.uniform3f(this.mouth.uniform('uViewPx'), view.scale, view.x, view.y);
    gl.uniform2f(this.mouth.uniform('uImageSize'), this.imageW, this.imageH);
    bind(0, this.imageTex);
    bind(1, this.insideTex);
    this.draw(s.pos, s.extra, s.idx, rest);

    // Teri
    use(this.image);
    gl.uniform1i(this.image.uniform('uTex'), 0);
    bind(0, this.imageTex);
    const uv = new Float32Array(mesh.rest.length);
    for (let i = 0; i < uv.length; i += 2) {
      uv[i] = mesh.rest[i] / this.imageW;
      uv[i + 1] = mesh.rest[i + 1] / this.imageH;
    }
    this.draw(frame.positions, uv, mesh.tris);
    gl.bindVertexArray(null);
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/**
 * Avtomatik topilgan yuzni chizish: asl rasm → ko‘z soqqasi → og‘iz ichidagi
 * rasm pikselilari → deformatsiyalangan teri → tish va til (Ogiz.draw), cheti
 * yumshatilgan. Kanvas rasm o‘lchamida.
 */
import { brightnessAround, teethSet } from '../../portret/src/mouth/teeth';
import type { Gender } from '../../portret/src/mouth/ogiz.js';
import type { DetectedFace } from '../core/types';
import { LOWER_LIP, UPPER_LIP, Warp, type Motion } from './warp';

const VS = `#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
uniform vec2 uSize;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = vec4(aPos.x / uSize.x * 2.0 - 1.0, 1.0 - aPos.y / uSize.y * 2.0, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform float uAlpha;
out vec4 color;
void main() { color = texture(uTex, vUv) * uAlpha; }`;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class AutoRig {
  readonly canvas = document.createElement('canvas');
  readonly warp: Warp;
  /** oxirgi kadr tugunlari (sinov rejimi uchun) */
  readonly positions: Float32Array<ArrayBuffer>;

  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private image: WebGLTexture;
  private insideTex: WebGLTexture;
  private posBuf: WebGLBuffer;
  private uvBuf: WebGLBuffer;
  private idxBuf: WebGLBuffer;
  private width: number;
  private height: number;
  private brightness: number;
  private inside = document.createElement('canvas');
  private mask = document.createElement('canvas');
  private restUv: Float32Array;
  /** fon, soch va yelka to‘ri: bosh va nafas bilan yuradi, chetlari joyida */
  private grid: { rest: Float32Array; now: Float32Array; uv: Float32Array; idx: Uint16Array };

  /** `alpha` — rasm foni shaffof («Fon»): chiqish kanvasi ham shaffof bo‘ladi */
  constructor(face: DetectedFace, bitmap: ImageBitmap, alpha = false) {
    this.width = this.canvas.width = bitmap.width;
    this.height = this.canvas.height = bitmap.height;
    this.warp = new Warp(face, this.width, this.height);
    this.positions = new Float32Array(this.warp.rest.length);

    const source = document.createElement('canvas');
    source.width = this.width;
    source.height = this.height;
    source.getContext('2d', { willReadFrequently: true })!.drawImage(bitmap, 0, 0);
    // og‘iz atrofidagi teri yorug‘ligi tishlarga beriladi
    const [l, r] = [UPPER_LIP[0], UPPER_LIP[UPPER_LIP.length - 1]].map((i) => [this.warp.rest[i * 2], this.warp.rest[i * 2 + 1]]);
    const mw = this.warp.mouthWidth;
    const cy = (l[1] + r[1]) / 2;
    this.brightness = brightnessAround(source, Math.min(l[0], r[0]) - mw * 0.25, cy - mw * 0.45, Math.max(l[0], r[0]) + mw * 0.25, cy + mw * 0.45);

    const gl = this.canvas.getContext('webgl2', { antialias: true, alpha }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('Brauzerda WebGL2 ishlamayapti.');
    this.gl = gl;
    this.program = gl.createProgram()!;
    for (const [type, code] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Shader xatosi: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(this.program, shader);
    }
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error(`Shader bog‘lanmadi: ${gl.getProgramInfoLog(this.program)}`);
    this.posBuf = gl.createBuffer()!;
    this.uvBuf = gl.createBuffer()!;
    this.idxBuf = gl.createBuffer()!;
    gl.bindVertexArray(gl.createVertexArray());
    [this.posBuf, this.uvBuf].forEach((buffer, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 0, 0);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    this.image = this.texture();
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, alpha);
    const format = alpha ? gl.RGBA : gl.RGB;
    gl.texImage2D(gl.TEXTURE_2D, 0, format, format, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.insideTex = this.texture();
    this.restUv = this.uv(this.warp.rest);
    this.grid = this.buildGrid();
  }

  private buildGrid() {
    const cell = Math.max(8, 0.18 * this.warp.eyeDistance);
    const cols = Math.min(64, Math.ceil(this.width / cell));
    const rows = Math.min(96, Math.ceil(this.height / cell));
    const rest = new Float32Array((cols + 1) * (rows + 1) * 2);
    const idx = new Uint16Array(cols * rows * 6);
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const n = r * (cols + 1) + c;
        rest.set([(c / cols) * this.width, (r / rows) * this.height], n * 2);
        if (r < rows && c < cols) idx.set([n, n + 1, n + cols + 2, n, n + cols + 2, n + cols + 1], (r * cols + c) * 6);
      }
    }
    return { rest, now: rest.slice(), uv: this.uv(rest), idx };
  }

  private texture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private uv(points: ArrayLike<number>): Float32Array {
    const out = new Float32Array(points.length);
    for (let i = 0; i < points.length; i += 2) {
      out[i] = points[i] / this.width;
      out[i + 1] = points[i + 1] / this.height;
    }
    return out;
  }

  private mesh(pos: Float32Array, uv: Float32Array, idx: Uint16Array) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, uv, gl.DYNAMIC_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.DYNAMIC_DRAW);
    gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
  }

  /** ikki qator tugun orasidagi lenta */
  private strip(upper: ArrayLike<number>, lower: ArrayLike<number>, restUpper: ArrayLike<number>, restLower: ArrayLike<number>) {
    const n = upper.length / 2;
    const pos = new Float32Array(n * 4);
    const rest = new Float32Array(n * 4);
    const idx = new Uint16Array((n - 1) * 6);
    for (let i = 0; i < n; i++) {
      pos.set([upper[i * 2], upper[i * 2 + 1], lower[i * 2], lower[i * 2 + 1]], i * 4);
      rest.set([restUpper[i * 2], restUpper[i * 2 + 1], restLower[i * 2], restLower[i * 2 + 1]], i * 4);
      if (i < n - 1) idx.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3], i * 6);
    }
    this.mesh(pos, this.uv(rest), idx);
  }

  /**
   * Tish va tilni ichki lab chizig‘i ichiga chizadi va chetini 1–2 px yumshatadi.
   * Kanvasning rasmdagi o‘rnini qaytaradi.
   */
  private drawInside(upper: { x: number; y: number }[], lower: { x: number; y: number }[], tongue: number, round: number, gender: Gender) {
    const set = teethSet(gender);
    if (!set) return null;
    const all = [...upper, ...lower];
    const x0 = Math.floor(Math.min(...all.map((p) => p.x))) - 4;
    const y0 = Math.floor(Math.min(...all.map((p) => p.y))) - 4;
    const w = Math.ceil(Math.max(...all.map((p) => p.x))) + 4 - x0;
    const h = Math.ceil(Math.max(...all.map((p) => p.y))) + 4 - y0;
    for (const c of [this.inside, this.mask]) {
      c.width = w;
      c.height = h;
    }
    const ctx = this.inside.getContext('2d')!;
    ctx.translate(-x0, -y0);
    ctx.imageSmoothingQuality = 'high';
    // o, u: lablar oldinga chiqqanda tishlar kamroq ko‘rinadi
    Ogiz.draw(ctx, set, { upperLip: upper, lowerLip: lower, tongueUp: tongue, brightness: this.brightness, teethShift: -0.35 * round });

    const mask = this.mask.getContext('2d')!;
    mask.translate(-x0, -y0);
    mask.filter = `blur(${Math.max(0.8, Math.min(2, this.warp.mouthWidth * 0.008))}px)`;
    mask.beginPath();
    [...upper, ...lower.slice(1, -1).reverse()].forEach((p, i) => (i ? mask.lineTo(p.x, p.y) : mask.moveTo(p.x, p.y)));
    mask.closePath();
    mask.fill();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(this.mask, 0, 0);
    return { x: x0, y: y0, w, h };
  }

  render(motion: Motion, tongue: number, gender: Gender): HTMLCanvasElement {
    const gl = this.gl;
    const { warp } = this;
    const pos = warp.apply(motion, this.positions);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.program);
    gl.uniform2f(gl.getUniformLocation(this.program, 'uSize'), this.width, this.height);
    const alpha = gl.getUniformLocation(this.program, 'uAlpha');
    gl.uniform1f(alpha, 1);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, this.image);

    const { rest, now, uv, idx } = this.grid;
    for (let i = 0; i < rest.length; i += 2) {
      const [dx, dy] = warp.shift(rest[i], rest[i + 1], motion);
      now[i] = rest[i] + dx;
      now[i + 1] = rest[i + 1] + dy;
    }
    this.mesh(now, uv, idx);

    for (const e of [0, 1]) {
      const eye = warp.eyePatch(e, motion);
      this.mesh(eye.now, this.uv(eye.rest), eye.tris);
    }
    const pick = (ids: number[], from: Float32Array) => ids.flatMap((i) => [from[i * 2], from[i * 2 + 1]]);
    this.strip(pick(UPPER_LIP, pos), pick(LOWER_LIP, pos), pick(UPPER_LIP, warp.rest), pick(LOWER_LIP, warp.rest));
    this.mesh(pos, this.restUv, warp.tris);

    // ochilmagan og‘izda rasmning o‘zi qoladi
    const amount = smoothstep(0.004, 0.035, warp.opening(pos));
    if (amount > 0) {
      const points = (ids: number[]) => ids.map((i) => ({ x: pos[i * 2], y: pos[i * 2 + 1] }));
      const box = this.drawInside(points(UPPER_LIP), points(LOWER_LIP), tongue, Math.max(motion.round, motion.pucker), gender);
      if (box) {
        gl.bindTexture(gl.TEXTURE_2D, this.insideTex);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.inside);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(alpha, amount);
        const { x, y, w: bw, h: bh } = box;
        this.mesh(
          new Float32Array([x, y, x + bw, y, x + bw, y + bh, x, y + bh]),
          new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), new Uint16Array([0, 1, 2, 0, 2, 3]),
        );
      }
    }
    return this.canvas;
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

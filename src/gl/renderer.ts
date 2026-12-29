/** WebGL2 chizuvchi: ko‘z qatlamlari → og‘iz ichi → teri to‘ri. */
import type { Affine, Deformed } from '../mesh/deform';
import type { Mesh, Rows } from '../mesh/triangulate';
import type { MouthShape } from '../speech/visemes';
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
void main() { color = vec4(texture(uTex, vExtra).rgb, 1.0); }`;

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

const FS_MOUTH = `#version 300 es
precision highp float;
in vec2 vPos;
in vec2 vExtra;      // x: 0 yuqori lab … 1 pastki lab, y: −1 … 1 burchakdan burchakka
uniform vec2 uUpper;
uniform vec2 uLower;
uniform vec2 uAxis;
uniform float uWidth;
uniform float uTeethTop;
uniform float uTeethBottom;
uniform float uTongue;
uniform float uGap;
uniform sampler2D uTex;
uniform vec2 uImageSize;
in vec3 vRest;      // xy: tinch holat pikseli, z: tinch holatga nisbatan ochilish
out vec4 color;

float tooth(float x, float count) {
  // tish oralig‘idagi ingichka soya
  float f = abs(fract(x * count) - 0.5) * 2.0;
  return smoothstep(0.8, 1.0, f);
}

void main() {
  float w = uWidth;
  float aa = 1.2 / w;
  vec2 down = vec2(-uAxis.y, uAxis.x);
  vec2 a = vPos - uUpper;
  vec2 b = vPos - uLower;
  float x = dot(a, uAxis) / (w * 0.5);
  float yu = dot(a, down) / w;
  float yl = dot(b, down) / w;

  vec3 c = mix(vec3(0.24, 0.055, 0.065), vec3(0.07, 0.012, 0.02), 1.0 - min(1.0, abs(x) * 0.9 + abs(vExtra.x - 0.5)));

  // til
  vec2 t = vec2(x * 0.5 / 0.34, (yl - 0.055 + 0.085 * uTongue) / 0.12);
  float tongue = 1.0 - smoothstep(0.92, 1.05, length(t));
  vec3 tc = mix(vec3(0.72, 0.30, 0.32), vec3(0.46, 0.14, 0.17), clamp(length(t), 0.0, 1.0));
  tc *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.09, abs(t.x)));
  c = mix(c, tc, tongue);

  // pastki tishlar (jag‘ bilan harakatlanadi)
  float lowTop = -0.046 * uTeethBottom * (1.0 - 0.45 * x * x) + 0.006 * tooth(x + 0.1, 4.5);
  float low = smoothstep(lowTop - aa, lowTop + aa, yl) * (1.0 - smoothstep(0.66, 0.74, abs(x))) * step(0.02, uTeethBottom);
  vec3 lc = vec3(0.78, 0.73, 0.66) * (1.0 - 0.45 * x * x) * (1.0 - 0.13 * tooth(x + 0.1, 4.5));
  c = mix(c, lc, low);

  // til uchi (L, T, D, N)
  float tip = smoothstep(0.35, 0.9, uTongue) * step(0.02, uGap);
  vec2 q = vec2(x * 0.5 / 0.17, (yu - 0.135) / 0.06);
  c = mix(c, vec3(0.74, 0.32, 0.34) * (1.0 - 0.3 * length(q)), (1.0 - smoothstep(0.85, 1.05, length(q))) * tip);

  // yuqori tishlar
  float bottom = 0.074 * uTeethTop * (1.0 - 0.42 * x * x) - 0.008 * tooth(x, 4.0);
  float up = (1.0 - smoothstep(bottom - aa, bottom + aa, yu)) * (1.0 - smoothstep(0.76, 0.86, abs(x)));
  vec3 uc = vec3(0.90, 0.87, 0.80) * (1.0 - 0.38 * x * x) * (1.0 - 0.12 * tooth(x, 4.0));
  c = mix(c, uc, up);

  // lablar soyasi va burchaklar
  float top = smoothstep(0.0, 0.42, vExtra.x);
  float bot = smoothstep(0.0, 0.2, 1.0 - vExtra.x);
  c *= mix(0.52, 1.0, top) * mix(0.8, 1.0, bot);
  c *= 1.0 - 0.6 * smoothstep(0.5, 1.0, abs(vExtra.y));
  // ochilmagan joyda rasmning o‘zi ko‘rinadi (yopiq lab chizig‘i yoki asl tishlar)
  vec3 photo = texture(uTex, vRest.xy / uImageSize).rgb;
  c = mix(photo, c, smoothstep(0.004, 0.045, vRest.z));
  color = vec4(c, 1.0);
}`;

interface Program {
  program: WebGLProgram;
  uniform: (name: string) => WebGLUniformLocation | null;
}

export interface MouthLook {
  teethTop: number;
  teethBottom: number;
  tongue: number;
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
  private vao: WebGLVertexArrayObject;
  private posBuf: WebGLBuffer;
  private extraBuf: WebGLBuffer;
  private idxBuf: WebGLBuffer;
  private restBuf: WebGLBuffer;

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas, preserve = false) {
    const gl = canvas.getContext('webgl2', {
      antialias: true, alpha: false, preserveDrawingBuffer: preserve,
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
    this.imageTex = this.texture(source);
    this.imageW = source.width;
    this.imageH = source.height;
  }

  /** "To‘liq rasm" rejimi uchun xira fon (null — fon yo‘q). */
  setBackdrop(source: HTMLCanvasElement | null) {
    if (this.backTex) this.gl.deleteTexture(this.backTex);
    this.backTex = source ? this.texture(source) : null;
  }

  setMesh(mesh: Mesh, eyes: EyeAsset[]) {
    this.mesh = mesh;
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

  /** frame = null bo‘lsa faqat fon tozalanadi (rasm yo‘q holat). */
  render(frame: Deformed | null, look: MouthShape | MouthLook, view: View, clear: [number, number, number] = [0.05, 0.055, 0.075]) {
    const gl = this.gl;
    const mesh = this.mesh;
    const width = this.canvas.width;
    const height = this.canvas.height;
    gl.viewport(0, 0, width, height);
    gl.clearColor(...clear, 1);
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

    // Og‘iz ichi
    use(this.mouth);
    const m = frame.mouth;
    const s = this.strip(mesh.mouth, frame.positions);
    let gap = 0;
    for (let i = 0; i < s.pos.length; i += 4) gap = Math.max(gap, Math.hypot(s.pos[i + 2] - s.pos[i], s.pos[i + 3] - s.pos[i + 1]));
    gl.uniform2f(this.mouth.uniform('uUpper'), m.upperAnchor.x, m.upperAnchor.y);
    gl.uniform2f(this.mouth.uniform('uLower'), m.lowerAnchor.x, m.lowerAnchor.y);
    gl.uniform2f(this.mouth.uniform('uAxis'), m.axisX.x, m.axisX.y);
    gl.uniform1f(this.mouth.uniform('uWidth'), m.width);
    gl.uniform1f(this.mouth.uniform('uTeethTop'), look.teethTop);
    gl.uniform1f(this.mouth.uniform('uTeethBottom'), look.teethBottom);
    gl.uniform1f(this.mouth.uniform('uTongue'), look.tongue);
    gl.uniform1f(this.mouth.uniform('uGap'), gap / m.width);
    // har bir ustun uchun tinch holatga nisbatan ochilish
    const rows = mesh.mouth;
    const rest = new Float32Array(rows.upper.length * 6);
    for (let i = 0; i < rows.upper.length; i++) {
      const u = rows.upper[i];
      const l = rows.lower[i];
      const before = Math.hypot(mesh.rest[l * 2] - mesh.rest[u * 2], mesh.rest[l * 2 + 1] - mesh.rest[u * 2 + 1]);
      const after = Math.hypot(s.pos[i * 4 + 2] - s.pos[i * 4], s.pos[i * 4 + 3] - s.pos[i * 4 + 1]);
      const open = Math.max(0, after - before) / m.width;
      // burchaklarda ham qo‘shni ustun qiymati ishlatiladi
      rest.set([mesh.rest[u * 2], mesh.rest[u * 2 + 1], open, mesh.rest[l * 2], mesh.rest[l * 2 + 1], open], i * 6);
    }
    const last = rows.upper.length - 1;
    rest[2] = rest[5] = rest[8];
    rest[last * 6 + 2] = rest[last * 6 + 5] = rest[(last - 1) * 6 + 2];
    gl.uniform1i(this.mouth.uniform('uTex'), 0);
    gl.uniform2f(this.mouth.uniform('uImageSize'), this.imageW, this.imageH);
    bind(0, this.imageTex);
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

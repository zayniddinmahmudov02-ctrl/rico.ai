/** Sinov fayllarini brauzerda yasaydi (faqat ishlab chiqish serverida ishlatiladi). */
import {
  AudioSample, AudioSampleSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output,
} from 'mediabunny';
import { ensureAac } from '../src/export/export';
import { encodeWav } from '../src/media/decode';

const SR = 48000;

/** sinov skripti eksport qilingan faylni o‘qishi uchun */
export { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';

const base64 = async (blob: Blob) => new Promise<string>((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve((reader.result as string).split(',')[1]);
  reader.readAsDataURL(blob);
});

/** `tone` oraliqlarida 440 Hz, qolgan joyda jimlik */
function tones(seconds: number, ranges: [number, number][], hz = 440, level = 0.3): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR));
  for (const [a, b] of ranges) {
    for (let i = Math.round(a * SR); i < Math.min(out.length, Math.round(b * SR)); i++) {
      out[i] = level * Math.sin((2 * Math.PI * hz * i) / SR);
    }
  }
  return out;
}

export async function video(width: number, height: number, seconds: number, hue: number, speech: [number, number][]) {
  await ensureAac();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const picture = new CanvasSource(canvas, { codec: 'avc', bitrate: 1_500_000, keyFrameInterval: 1 });
  const sound = new AudioSampleSource({ codec: 'aac', bitrate: 128_000 });
  output.addVideoTrack(picture, { frameRate: 30 });
  output.addAudioTrack(sound);
  await output.start();
  const data = tones(seconds, speech);
  const sample = new AudioSample({ data: data as Float32Array<ArrayBuffer>, format: 'f32-planar', numberOfChannels: 1, sampleRate: SR, timestamp: 0 });
  await sound.add(sample);
  sample.close();
  for (let i = 0; i < seconds * 30; i++) {
    g.fillStyle = `hsl(${hue} 60% 40%)`;
    g.fillRect(0, 0, width, height);
    g.fillStyle = `hsl(${hue + 180} 70% 65%)`;
    g.beginPath();
    g.arc(width * (0.2 + 0.6 * (i / (seconds * 30))), height / 2, height / 6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.font = `bold ${height / 8}px sans-serif`;
    g.fillText(String(i), width * 0.08, height * 0.18);
    await picture.add(i / 30, 1 / 30);
  }
  await output.finalize();
  return base64(new Blob([target.buffer!], { type: 'video/mp4' }));
}

/**
 * Ovoz va tasvir mosligini o‘lchash uchun: har `at` soniyada bir kadr oq chaqnaydi
 * va xuddi shu paytda qisqa signal eshitiladi.
 */
export async function flashes(width: number, height: number, seconds: number, at: number[]) {
  await ensureAac();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const picture = new CanvasSource(canvas, { codec: 'avc', bitrate: 1_000_000, keyFrameInterval: 1 });
  const sound = new AudioSampleSource({ codec: 'aac', bitrate: 160_000 });
  output.addVideoTrack(picture, { frameRate: 30 });
  output.addAudioTrack(sound);
  await output.start();
  const data = tones(seconds, at.map((t) => [t, t + 0.1]), 1000, 0.5);
  const sample = new AudioSample({ data: data as Float32Array<ArrayBuffer>, format: 'f32-planar', numberOfChannels: 1, sampleRate: SR, timestamp: 0 });
  await sound.add(sample);
  sample.close();
  const lit = new Set(at.flatMap((t) => [0, 1, 2].map((i) => Math.round(t * 30) + i)));
  for (let i = 0; i < seconds * 30; i++) {
    g.fillStyle = lit.has(i) ? '#fff' : '#101820';
    g.fillRect(0, 0, width, height);
    await picture.add(i / 30, 1 / 30);
  }
  await output.finalize();
  return base64(new Blob([target.buffer!], { type: 'video/mp4' }));
}

export async function image(width: number, height: number, colors: [string, string], label: string) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  const gradient = g.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, colors[0]);
  gradient.addColorStop(1, colors[1]);
  g.fillStyle = gradient;
  g.fillRect(0, 0, width, height);
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.font = `bold ${height / 5}px sans-serif`;
  g.textAlign = 'center';
  g.fillText(label, width / 2, height / 2);
  return base64(await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png')));
}

export async function music(seconds: number) {
  return base64(encodeWav(tones(seconds, [[0, seconds]], 220, 0.25), SR));
}

/** Berilgan ovoz faylidan (base64) rasmli video: subtitr sinovi uchun. */
export async function speechVideo(audioBase64: string) {
  await ensureAac();
  const bytes = Uint8Array.from(atob(audioBase64), (c) => c.charCodeAt(0));
  const ctx = new OfflineAudioContext(1, 1, SR);
  const buffer = await ctx.decodeAudioData(bytes.buffer);
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 640;
  const g = canvas.getContext('2d')!;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const picture = new CanvasSource(canvas, { codec: 'avc', bitrate: 800_000 });
  const sound = new AudioSampleSource({ codec: 'aac', bitrate: 128_000 });
  output.addVideoTrack(picture, { frameRate: 10 });
  output.addAudioTrack(sound);
  await output.start();
  const data = buffer.getChannelData(0).slice();
  const sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 1, sampleRate: SR, timestamp: 0 });
  await sound.add(sample);
  sample.close();
  for (let i = 0; i < Math.ceil(buffer.duration * 10); i++) {
    g.fillStyle = `hsl(${200 + i / 4} 45% 25%)`;
    g.fillRect(0, 0, 360, 640);
    await picture.add(i / 10, 1 / 10);
  }
  await output.finalize();
  return base64(new Blob([target.buffer!], { type: 'video/mp4' }));
}

/** Odam rasmi chapdan o‘ngga suriladigan gorizontal video (yuzni kuzatish va fon ajratish sinovi). */
export async function walker(url: string, seconds: number) {
  await ensureAac();
  const photo = await createImageBitmap(await (await fetch(url)).blob());
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const g = canvas.getContext('2d')!;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const picture = new CanvasSource(canvas, { codec: 'avc', bitrate: 2_000_000, keyFrameInterval: 1 });
  const sound = new AudioSampleSource({ codec: 'aac', bitrate: 128_000 });
  output.addVideoTrack(picture, { frameRate: 30 });
  output.addAudioTrack(sound);
  await output.start();
  const data = tones(seconds, [[0.2, seconds - 0.2]], 300, 0.2);
  const sample = new AudioSample({ data: data as Float32Array<ArrayBuffer>, format: 'f32-planar', numberOfChannels: 1, sampleRate: SR, timestamp: 0 });
  await sound.add(sample);
  sample.close();
  const w = (photo.width / photo.height) * 500;
  for (let i = 0; i < seconds * 30; i++) {
    g.fillStyle = '#2b8a3e';
    g.fillRect(0, 0, 960, 540);
    const x = 40 + (880 - w) * (i / (seconds * 30));
    g.drawImage(photo, x, 40, w, 500);
    await picture.add(i / 30, 1 / 30);
  }
  await output.finalize();
  return base64(new Blob([target.buffer!], { type: 'video/mp4' }));
}

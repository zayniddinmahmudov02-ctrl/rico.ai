/** Video yoki ovoz faylidan 48 kHz stereo PCM. */
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';

export const SR = 48000;

export interface Pcm {
  left: Float32Array;
  right: Float32Array;
}

export async function resample(channels: Float32Array[], from: number, to: number): Promise<Float32Array[]> {
  if (from === to || !channels[0].length) return channels;
  const length = Math.max(1, Math.round((channels[0].length * to) / from));
  const ctx = new OfflineAudioContext(channels.length, length, to);
  const buffer = ctx.createBuffer(channels.length, channels[0].length, from);
  channels.forEach((data, i) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, i));
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start();
  const rendered = await ctx.startRendering();
  return channels.map((_, i) => rendered.getChannelData(i));
}

/** Ovoz yo‘lagi bo‘lmasa null. */
export async function decodeAudio(blob: Blob): Promise<Pcm | null> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return null;
    if (!(await track.canDecode())) throw new Error('Bu fayldagi ovoz kodeki brauzerda o‘qilmaydi.');
    const rate = await track.getSampleRate();
    const channelCount = await track.getNumberOfChannels();
    const total = Math.max(1, Math.ceil((await track.computeDuration()) * rate) + rate / 10);
    const left = new Float32Array(total);
    const right = new Float32Array(total);
    let end = 0;

    const sink = new AudioSampleSink(track);
    for await (const sample of sink.samples()) {
      const frames = sample.numberOfFrames;
      // manfiy vaqt — kodlovchining boshlang‘ich qo‘shimchasi, tashlanadi
      const at = Math.round(sample.timestamp * rate);
      const skip = Math.max(0, -at);
      const count = Math.min(frames - skip, total - Math.max(0, at));
      if (count > 0) {
        const plane = (c: number) => {
          const data = new Float32Array(frames);
          sample.copyTo(data, { planeIndex: c, format: 'f32-planar' });
          return data.subarray(skip, skip + count);
        };
        const l = plane(0);
        const r = channelCount > 1 ? plane(1) : l;
        const to = Math.max(0, at);
        left.set(l, to);
        right.set(r, to);
        // 5.1 da nutq markaziy kanalda bo‘ladi
        if (channelCount >= 6) {
          const c = plane(2);
          for (let i = 0; i < count; i++) {
            left[to + i] += 0.707 * c[i];
            right[to + i] += 0.707 * c[i];
          }
        }
        end = Math.max(end, to + count);
      }
      sample.close();
    }
    const [l, r] = await resample([left.subarray(0, end), right.subarray(0, end)], rate, SR);
    return { left: l, right: r };
  } finally {
    input.dispose();
  }
}

/** WAV (16 bit, mono): sintez qilingan ovozni fayl sifatida saqlash uchun. */
export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const data = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  data.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, sampleRate, true);
  data.setUint32(28, sampleRate * 2, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  text(36, 'data');
  data.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    data.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  }
  return new Blob([data], { type: 'audio/wav' });
}

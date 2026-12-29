/** WebCodecs orqali kadrma-kadr MP4 (H.264 + AAC) eksporti. */
import {
  BufferTarget, EncodedAudioPacketSource, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output,
} from 'mediabunny';

export const EXPORT_W = 1080;
export const EXPORT_H = 1920;
export const EXPORT_FPS = 30;
const SAMPLE_RATE = 48000;

const AUDIO_CONFIG: AudioEncoderConfig = {
  codec: 'mp4a.40.2', sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 160_000,
};

async function videoConfig(): Promise<VideoEncoderConfig | null> {
  // High, Main, Baseline — 4.0 daraja 1080×1920@30 uchun yetarli
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']) {
    const config: VideoEncoderConfig = {
      codec, width: EXPORT_W, height: EXPORT_H, framerate: EXPORT_FPS, bitrate: 9_000_000,
      avc: { format: 'avc' }, latencyMode: 'quality',
    };
    if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
  }
  return null;
}

/** Eksport imkoni bormi; bo‘lmasa sababi. */
export async function exportProblem(): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') {
    return 'Bu brauzerda video va ovoz kodlash yo‘q. Chrome yoki Edge’ning yangi versiyasi, iPhone’da esa iOS 26 yoki yangirog‘i kerak.';
  }
  if (!(await videoConfig())) return 'Bu brauzerda H.264 kodlash ishlamaydi.';
  if (!(await AudioEncoder.isConfigSupported(AUDIO_CONFIG)).supported) {
    return 'Bu brauzerda AAC kodlash yo‘q. Windows, macOS yoki Android’da Chrome/Edge, iPhone’da iOS 26+ kerak.';
  }
  return null;
}

async function resample(audio: AudioBuffer): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(audio.duration * SAMPLE_RATE), SAMPLE_RATE);
  const source = ctx.createBufferSource();
  source.buffer = audio;
  source.connect(ctx.destination);
  source.start();
  return ctx.startRendering();
}

/** setTimeout fon oynasida sekinlashadi; MessageChannel sekinlashmaydi. */
const breathe = () => new Promise<void>((resolve) => {
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    channel.port1.close();
    resolve();
  };
  channel.port2.postMessage(null);
});

export interface ExportOptions {
  audio: AudioBuffer;
  canvas: HTMLCanvasElement;
  /** canvas’ga t vaqtdagi kadrni sinxron chizadi */
  drawFrame: (t: number) => void;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

export async function exportMp4({ audio, canvas, drawFrame, onProgress, signal }: ExportOptions): Promise<Blob> {
  const problem = await exportProblem();
  if (problem) throw new Error(problem);
  const config = (await videoConfig())!;
  const pcm = await resample(audio);

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const videoSource = new EncodedVideoPacketSource('avc');
  const audioSource = new EncodedAudioPacketSource('aac');
  output.addVideoTrack(videoSource, { frameRate: EXPORT_FPS });
  output.addAudioTrack(audioSource);
  await output.start();

  let failure: Error | null = null;
  let writing: Promise<unknown> = Promise.resolve();
  const fail = (e: unknown) => (failure ??= e instanceof Error ? e : new Error(String(e)));
  const video = new VideoEncoder({
    output: (chunk, meta) => {
      writing = writing.then(() => videoSource.add(EncodedPacket.fromEncodedChunk(chunk), meta)).catch(fail);
    },
    error: fail,
  });
  const sound = new AudioEncoder({
    output: (chunk, meta) => {
      writing = writing.then(() => audioSource.add(EncodedPacket.fromEncodedChunk(chunk), meta)).catch(fail);
    },
    error: fail,
  });

  const check = () => {
    if (signal?.aborted) throw new DOMException('Eksport to‘xtatildi.', 'AbortError');
    if (failure) throw failure;
  };

  try {
    video.configure(config);
    sound.configure(AUDIO_CONFIG);

    const block = 4800;
    const left = pcm.getChannelData(0);
    const right = pcm.getChannelData(1);
    let audioAt = 0;
    /** ovozni video bilan navbatma-navbat kodlaymiz */
    const feedAudio = (until: number) => {
      while (audioAt < pcm.length && audioAt / SAMPLE_RATE <= until) {
        const n = Math.min(block, pcm.length - audioAt);
        const data = new Float32Array(n * 2);
        data.set(left.subarray(audioAt, audioAt + n), 0);
        data.set(right.subarray(audioAt, audioAt + n), n);
        const chunk = new AudioData({
          format: 'f32-planar', sampleRate: SAMPLE_RATE, numberOfFrames: n, numberOfChannels: 2,
          timestamp: Math.round((audioAt / SAMPLE_RATE) * 1e6), data,
        });
        sound.encode(chunk);
        chunk.close();
        audioAt += n;
      }
    };

    const total = Math.max(1, Math.ceil(audio.duration * EXPORT_FPS - 1e-6));
    for (let i = 0; i < total; i++) {
      check();
      drawFrame(i / EXPORT_FPS);
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1e6) / EXPORT_FPS), duration: Math.round(1e6 / EXPORT_FPS),
      });
      video.encode(frame, { keyFrame: i % (EXPORT_FPS * 2) === 0 });
      frame.close();
      feedAudio((i + 1) / EXPORT_FPS + 0.2);
      while (video.encodeQueueSize > 6 && !failure) await breathe();
      if (i % 3 === 0) {
        onProgress?.(i + 1, total);
        await breathe();
      }
    }
    feedAudio(Infinity);
    await video.flush();
    await sound.flush();
    await writing;
    check();
    await output.finalize();
    onProgress?.(total, total);
    return new Blob([output.target.buffer!], { type: 'video/mp4' });
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  } finally {
    if (video.state !== 'closed') video.close();
    if (sound.state !== 'closed') sound.close();
  }
}

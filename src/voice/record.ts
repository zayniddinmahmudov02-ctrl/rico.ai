/** Mikrofondan yozish. */

/** unutib qoldirilgan yozuv cheksiz davom etmasin, soniya */
const LIMIT = 180;

export interface Recording {
  /** yozuv; bekor qilinsa null */
  done: Promise<Blob | null>;
  stop(): void;
  cancel(): void;
}

const REASONS: Record<string, string> = {
  NotAllowedError: 'Mikrofonga ruxsat berilmagan. Manzil qatoridagi mikrofon belgisini bosib, ruxsat bering.',
  NotFoundError: 'Mikrofon topilmadi. Uni ulang yoki tayyor yozuvni yuklang.',
  NotReadableError: 'Mikrofonni boshqa dastur band qilgan. Uni yoping va qayta urinib ko‘ring.',
};

export async function startRecording(tick: (seconds: number, level: number) => void): Promise<Recording> {
  // brauzerning ovozga ishlov berishi tembrni o‘zgartiradi (sinovda o‘xshashlik pasaydi), balandlikni ilova o‘zi tenglaydi
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  }).catch((e: DOMException) => {
    throw new Error(REASONS[e.name] ?? `Mikrofon ishlamadi: ${e.message}`);
  });

  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(analyser);
  const wave = new Float32Array(analyser.fftSize);

  const recorder = new MediaRecorder(stream);
  const parts: Blob[] = [];
  let cancelled = false;
  recorder.addEventListener('dataavailable', (e) => parts.push(e.data));
  const started = performance.now();
  const timer = setInterval(() => {
    const seconds = (performance.now() - started) / 1000;
    analyser.getFloatTimeDomainData(wave);
    // 0 — −60 dB, 1 — 0 dB
    const peak = wave.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    tick(seconds, Math.max(0, 1 + Math.log10(peak + 1e-6) / 3));
    if (seconds > LIMIT) stop();
  }, 100);

  const stop = () => {
    if (recorder.state !== 'inactive') recorder.stop();
  };
  const done = new Promise<Blob | null>((resolve) => {
    // mikrofon uzib qo‘yilsa ham shu yerga keladi: yozilgan qismi saqlanadi
    recorder.addEventListener('stop', () => {
      clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
      void context.close();
      resolve(cancelled ? null : new Blob(parts, { type: recorder.mimeType }));
    });
  });
  recorder.start();
  return {
    done,
    stop,
    cancel: () => {
      cancelled = true;
      stop();
    },
  };
}

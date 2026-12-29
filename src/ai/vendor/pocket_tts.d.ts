export class PocketTTS {
  meta: { sample_rate: number };
  load(base: string, onProgress?: () => void, fetcher?: (url: string) => Promise<Response>): Promise<this>;
  say(
    text: string,
    onChunk: (audio: Float32Array) => void,
    options: { voice: string; role: string; manner: string; pause?: number; seed?: number },
  ): Promise<{ seconds: number }>;
}

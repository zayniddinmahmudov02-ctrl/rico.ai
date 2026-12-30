/** Worker bilan ishlash. Bekor qilinsa worker to‘xtatiladi (model keshdan qayta ochiladi). */
import type { Report } from '../ui/context';
import type { AsrRequest, AsrResult, TtsRequest, TtsResult, WorkerMessage } from './protocol';

export class AiWorker<Request, Result> {
  private worker: Worker | null = null;
  private nextId = 1;

  constructor(private create: () => Worker) {}

  call(request: Request, report: Report, signal: AbortSignal, transfer: Transferable[] = []): Promise<Result> {
    const worker = (this.worker ??= this.create());
    const id = this.nextId++;
    return new Promise<Result>((resolve, reject) => {
      const stop = () => {
        worker.terminate();
        this.worker = null;
        cleanup();
        reject(new DOMException('Bekor qilindi', 'AbortError'));
      };
      const message = (e: MessageEvent<WorkerMessage<Result>>) => {
        if (e.data.id !== id) return;
        if (e.data.type === 'progress') report(e.data.ratio, e.data.text);
        else {
          cleanup();
          if (e.data.type === 'result') resolve(e.data.result);
          else reject(new Error(e.data.message));
        }
      };
      const fail = (e: ErrorEvent) => {
        cleanup();
        worker.terminate();
        this.worker = null;
        reject(new Error(`AI oqimi to‘xtadi: ${e.message || 'xotira yetmagan bo‘lishi mumkin'}`));
      };
      const cleanup = () => {
        worker.removeEventListener('message', message);
        worker.removeEventListener('error', fail);
        signal.removeEventListener('abort', stop);
      };
      if (signal.aborted) return stop();
      worker.addEventListener('message', message);
      worker.addEventListener('error', fail);
      signal.addEventListener('abort', stop);
      worker.postMessage({ ...request, id }, transfer);
    });
  }
}

export const asr = new AiWorker<AsrRequest, AsrResult>(
  () => new Worker(new URL('./asr.worker.ts', import.meta.url), { type: 'module' }),
);

export const tts = new AiWorker<TtsRequest, TtsResult>(
  () => new Worker(new URL('./tts.worker.ts', import.meta.url), { type: 'module' }),
);

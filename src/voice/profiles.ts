/**
 * Saqlangan ovozlar. Alohida IndexedDB: «Yangi loyiha» ularni o‘chirmaydi va
 * hamma loyihada ishlaydi. Yozuvning o‘zi saqlanmaydi — faqat tembr vektori.
 */
export interface MyVoice {
  /** `script.voice` qiymati, «my-…» */
  id: string;
  name: string;
  /** matnni o‘qiydigan asosiy AI ovoz */
  base: 'f1' | 'm1';
  /** tembr vektori (256) */
  target: Float32Array;
  created: number;
}

export const isMyVoice = (id: string) => id.startsWith('my-');

const STORE = 'voices';
let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  return (opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('rico-ai-voices', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = work(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Brauzer xotirasiga yozib bo‘lmadi (joy yetmasligi mumkin).'));
  });
}

export const listVoices = async () => (await run<MyVoice[]>('readonly', (s) => s.getAll())).sort((a, b) => a.created - b.created);
export const getVoice = (id: string) => run<MyVoice | undefined>('readonly', (s) => s.get(id));
export const saveVoice = (voice: MyVoice) => run('readwrite', (s) => s.put(voice));
export const deleteVoice = (id: string) => run('readwrite', (s) => s.delete(id));

/**
 * Saqlangan ovozlar. Alohida IndexedDB: loyihalarga bog‘liq emas, «Yangi loyiha»
 * ularni o‘chirmaydi. Yozuvning o‘zi saqlanmaydi — faqat model ajratgan tovush namunalari.
 */
export interface MyVoice {
  /** `script.voice` qiymati, «my-…» */
  id: string;
  name: string;
  /** matnni o‘qiydigan AI ovoz */
  base: 'f1' | 'm1';
  created: number;
}

export const isMyVoice = (id: string) => id.startsWith('my-');

type StoreName = 'voices' | 'sounds';
let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  return (opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('rico-ai-voices', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('voices');
      // namunalar bir necha megabayt: ro‘yxat uchun o‘qilmasin
      request.result.createObjectStore('sounds');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
}

/** Ikkala qism bitta tranzaksiyada: chala saqlangan ovoz qolmaydi. */
async function run<T>(mode: IDBTransactionMode, work: (store: (name: StoreName) => IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['voices', 'sounds'], mode);
    const request = work((name) => tx.objectStore(name));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? new Error('Brauzer xotirasiga yozib bo‘lmadi (joy yetmasligi mumkin).'));
  });
}

export const listVoices = async () =>
  (await run<MyVoice[]>('readonly', (s) => s('voices').getAll())).sort((a, b) => a.created - b.created);
export const getVoice = (id: string) => run<MyVoice | undefined>('readonly', (s) => s('voices').get(id));
export const getSounds = (id: string) => run<Float32Array | undefined>('readonly', (s) => s('sounds').get(id));

export const saveVoice = (voice: MyVoice, sounds: Float32Array) => run('readwrite', (s) => {
  s('sounds').put(sounds, voice.id);
  return s('voices').put(voice, voice.id);
});

export const deleteVoice = (id: string) => run('readwrite', (s) => {
  s('sounds').delete(id);
  return s('voices').delete(id);
});

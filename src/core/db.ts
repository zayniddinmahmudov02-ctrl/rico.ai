/** IndexedDB: loyiha JSON va yuklangan fayllar. Ma’lumot faqat shu brauzerda qoladi. */
const NAME = 'rico-ai-muharrir';

export type StoreName = 'project' | 'files';

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  return (opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('project');
      request.result.createObjectStore('files');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
}

async function run<T>(store: StoreName, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Brauzer xotirasiga yozib bo‘lmadi (joy yetmasligi mumkin).'));
  });
}

export const dbGet = <T>(store: StoreName, key: string) => run<T | undefined>(store, 'readonly', (s) => s.get(key));
export const dbPut = (store: StoreName, key: string, value: unknown) => run(store, 'readwrite', (s) => s.put(value, key));
export const dbDelete = (store: StoreName, key: string) => run(store, 'readwrite', (s) => s.delete(key));
export const dbKeys = (store: StoreName) => run<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys());
export const dbGetAll = <T>(store: StoreName, range: IDBKeyRange) => run<T[]>(store, 'readonly', (s) => s.getAll(range));

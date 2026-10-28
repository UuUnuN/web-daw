import type { Project } from '../types';

const DB_NAME = 'webdaw';
const DB_VERSION = 1;

export interface ProjectRecord {
  id: string;
  name: string;
  updatedAt: number;
  data: Project;
}

export interface AssetRecord {
  id: string;
  name: string;
  mime: string;
  data: ArrayBuffer;
  addedAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('当前浏览器不支持 IndexedDB，工程将无法持久保存'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new Error(`无法打开本地数据库：${req.error?.message ?? '未知错误'}`));
  });
  return dbPromise;
}

function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(store, mode);
        const req = fn(transaction.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          const e = req.error;
          if (e?.name === 'QuotaExceededError') {
            reject(new Error('本地存储空间不足，请删除不再使用的工程或音频资源后重试'));
          } else {
            reject(new Error(e?.message ?? '本地存储操作失败'));
          }
        };
      })
  );
}

export async function saveProjectRecord(project: Project): Promise<void> {
  const rec: ProjectRecord = {
    id: project.id,
    name: project.name,
    updatedAt: Date.now(),
    data: JSON.parse(JSON.stringify(project)) as Project
  };
  await tx('projects', 'readwrite', (s) => s.put(rec));
}

export async function listProjectRecords(): Promise<ProjectRecord[]> {
  const all = await tx<ProjectRecord[]>('projects', 'readonly', (s) => s.getAll());
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadProjectRecord(id: string): Promise<ProjectRecord | undefined> {
  return tx<ProjectRecord | undefined>('projects', 'readonly', (s) => s.get(id));
}

export async function deleteProjectRecord(id: string): Promise<void> {
  await tx('projects', 'readwrite', (s) => s.delete(id));
}

export async function saveAssetRecord(rec: AssetRecord): Promise<void> {
  await tx('assets', 'readwrite', (s) => s.put(rec));
}

export async function loadAssetRecord(id: string): Promise<AssetRecord | undefined> {
  return tx<AssetRecord | undefined>('assets', 'readonly', (s) => s.get(id));
}

export async function hasAssetRecord(id: string): Promise<boolean> {
  const count = await tx<number>('assets', 'readonly', (s) => s.count(id));
  return count > 0;
}

export async function listAssetRecords(): Promise<AssetRecord[]> {
  return tx<AssetRecord[]>('assets', 'readonly', (s) => s.getAll());
}

export async function deleteAssetRecord(id: string): Promise<void> {
  await tx('assets', 'readwrite', (s) => s.delete(id));
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await tx('meta', 'readwrite', (s) => s.put({ key, value }));
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const rec = await tx<{ key: string; value: T } | undefined>('meta', 'readonly', (s) => s.get(key));
  return rec?.value;
}

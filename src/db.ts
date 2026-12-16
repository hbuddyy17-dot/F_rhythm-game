// 불러온 노래(음원 파일 포함)와 탭 녹음 채보는 용량이 커서 localStorage 대신 IndexedDB 에 저장한다.
// 모든 데이터는 이 기기의 브라우저 안에만 저장되고 어디에도 업로드되지 않는다.

import type { Chart, ChartNote, Difficulty } from './chart/types';

export interface CustomSongMeta {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  firstBeat: number;
  duration: number;
  accent: string;
  accent2: string;
  charts: Record<Difficulty, Chart>;
  /** 채보의 레인 수 (없으면 예전 4레인) */
  lanes?: number;
  createdAt: number;
}

export interface MyChart {
  songId: string;
  notes: ChartNote[];
  updatedAt: number;
  /** 채보의 레인 수 (없으면 예전 4레인) */
  lanes?: number;
}

const DB_NAME = 'frhythm';
const META = 'songs';
const AUDIO = 'audio';
const MY = 'mycharts';

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  return (dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore(META, { keyPath: 'id' });
      db.createObjectStore(AUDIO);
      db.createObjectStore(MY, { keyPath: 'songId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name: string, mode: IDBTransactionMode = 'readonly'): Promise<IDBObjectStore> {
  return (await open()).transaction(name, mode).objectStore(name);
}

export async function listCustomSongs(): Promise<CustomSongMeta[]> {
  const all = await done((await store(META)).getAll() as IDBRequest<CustomSongMeta[]>);
  return all.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveCustomSong(meta: CustomSongMeta, audio: ArrayBuffer): Promise<void> {
  const db = await open();
  const tx = db.transaction([META, AUDIO], 'readwrite');
  tx.objectStore(META).put(meta);
  tx.objectStore(AUDIO).put(audio, meta.id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('저장 실패 (저장 공간이 부족할 수 있어요)'));
  });
}

export async function loadCustomAudio(id: string): Promise<ArrayBuffer> {
  const buf = await done((await store(AUDIO)).get(id) as IDBRequest<ArrayBuffer | undefined>);
  if (!buf) throw new Error('음원 파일을 찾을 수 없어요');
  return buf;
}

export async function deleteCustomSong(id: string): Promise<void> {
  const db = await open();
  const tx = db.transaction([META, AUDIO, MY], 'readwrite');
  tx.objectStore(META).delete(id);
  tx.objectStore(AUDIO).delete(id);
  tx.objectStore(MY).delete(id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getMyChart(songId: string): Promise<MyChart | null> {
  return (await done((await store(MY)).get(songId) as IDBRequest<MyChart | undefined>)) ?? null;
}

export async function listMyCharts(): Promise<MyChart[]> {
  return done((await store(MY)).getAll() as IDBRequest<MyChart[]>);
}

export async function saveMyChart(chart: MyChart): Promise<void> {
  await done((await store(MY, 'readwrite')).put(chart));
}

export async function deleteMyChart(songId: string): Promise<void> {
  await done((await store(MY, 'readwrite')).delete(songId));
}

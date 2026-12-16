// 곡 목록: 내장 곡(코드로 작곡) + 사용자가 불러온 곡(IndexedDB) + 탭 녹음 채보.

import { renderSong } from './audio/synth';
import { getAudio } from './audio/engine';
import { generateChart } from './chart/generate';
import { CHART_KINDS, DIFFICULTIES, LANE_4_TO_6, LANE_COUNT, levelOf, type Chart, type ChartKind, type ChartNote, type Difficulty } from './chart/types';
import { deleteCustomSong, deleteMyChart, listCustomSongs, listMyCharts, loadCustomAudio, saveMyChart, type CustomSongMeta } from './db';
import type { GameSong } from './game/field';
import { SONGS } from './songs';
import { clearBest } from './storage';
import { buildTimeline } from './songs/timeline';

export interface SongEntry extends GameSong {
  artist: string;
  custom: boolean;
  charts: Partial<Record<ChartKind, Chart>>;
  loadBuffer: () => Promise<AudioBuffer>;
}

const builtins: SongEntry[] = SONGS.map((def) => {
  const timeline = buildTimeline(def);
  let buffer: Promise<AudioBuffer> | null = null;
  return {
    id: def.id,
    title: def.title,
    artist: def.artist,
    accent: def.accent,
    accent2: def.accent2,
    bpm: def.bpm,
    firstBeat: 0,
    length: timeline.length,
    custom: false,
    charts: Object.fromEntries(DIFFICULTIES.map((d) => [d, generateChart(timeline, d)])) as Record<Difficulty, Chart>,
    loadBuffer: () => (buffer ??= renderSong(timeline)),
  };
});

/** 방금 불러온 곡의 디코딩 결과를 재사용하기 위한 캐시 */
const decodedCache = new Map<string, AudioBuffer>();

export function cacheDecoded(id: string, buffer: AudioBuffer): void {
  decodedCache.set(id, buffer);
}

function customEntry(meta: CustomSongMeta): SongEntry {
  let buffer: Promise<AudioBuffer> | null = null;
  return {
    id: meta.id,
    title: meta.title,
    artist: meta.artist,
    accent: meta.accent,
    accent2: meta.accent2,
    bpm: meta.bpm,
    firstBeat: meta.firstBeat,
    length: meta.duration,
    custom: true,
    charts: Object.fromEntries(Object.entries(meta.charts).map(([k, c]) => [k, { ...c, notes: upgradeLanes(c.notes, meta.lanes) }])),
    loadBuffer: () =>
      (buffer ??= (async () => {
        const cached = decodedCache.get(meta.id);
        if (cached) return cached;
        const bytes = await loadCustomAudio(meta.id);
        return getAudio().decodeAudioData(bytes.slice(0));
      })()),
  };
}

let customs: SongEntry[] = [];

export async function refreshLibrary(): Promise<void> {
  try {
    customs = (await listCustomSongs()).map(customEntry);
    const mine = await listMyCharts();
    for (const e of [...builtins, ...customs]) delete e.charts.my;
    for (const m of mine) {
      const e = findSong(m.songId);
      if (e && m.notes.length > 0) e.charts.my = myChart(upgradeLanes(m.notes, m.lanes));
    }
  } catch (err) {
    console.warn('저장된 노래를 불러오지 못했어요', err);
  }
}

export function builtinSongs(): SongEntry[] {
  return builtins;
}

export function customSongs(): SongEntry[] {
  return customs;
}

export function findSong(id: string): SongEntry | undefined {
  return builtins.find((s) => s.id === id) ?? customs.find((s) => s.id === id);
}

/** 예전 4레인으로 저장된 채보를 지금 레인 수로 옮긴다 */
function upgradeLanes(notes: ChartNote[], lanes = 4): ChartNote[] {
  if (lanes === LANE_COUNT || lanes !== 4) return notes;
  return notes.map((n) => ({ ...n, lane: LANE_4_TO_6[n.lane] ?? n.lane }));
}

function myChart(notes: ChartNote[]): Chart {
  return { difficulty: 'my', level: levelOf(notes, 'my'), notes };
}

export async function setMyChart(song: SongEntry, notes: ChartNote[]): Promise<void> {
  await saveMyChart({ songId: song.id, notes, updatedAt: Date.now(), lanes: LANE_COUNT });
  song.charts.my = myChart(notes);
  clearBest(song.id, ['my']);
  clearBest(`talk:${song.id}`, ['my']);
}

export async function removeMyChart(song: SongEntry): Promise<void> {
  await deleteMyChart(song.id);
  delete song.charts.my;
  clearBest(song.id, ['my']);
  clearBest(`talk:${song.id}`, ['my']);
}

export async function removeCustomSong(song: SongEntry): Promise<void> {
  await deleteCustomSong(song.id);
  decodedCache.delete(song.id);
  clearBest(song.id, CHART_KINDS);
  clearBest(`talk:${song.id}`, CHART_KINDS);
  customs = customs.filter((s) => s.id !== song.id);
}

const PALETTE: Array<[string, string]> = [
  ['#7ed691', '#74aeec'],
  ['#74aeec', '#eccb67'],
  ['#eccb67', '#e4846e'],
  ['#e4846e', '#b689e0'],
  ['#b689e0', '#7ed691'],
];

export function pickColors(seed: string): [string, string] {
  let hsh = 0;
  for (const c of seed) hsh = (hsh * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[hsh % PALETTE.length];
}

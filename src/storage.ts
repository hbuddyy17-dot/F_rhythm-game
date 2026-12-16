import type { ChartKind } from './chart/types';
import type { Rank, ResultData } from './game/judge';

export interface Settings {
  /** 노트 낙하 속도 (1 ~ 10) */
  speed: number;
  /** 오디오 싱크 보정(ms). +면 판정이 늦은 쪽으로 이동 */
  offsetMs: number;
  hitSound: boolean;
  autoplay: boolean;
  /** 플레이 모드: 통역(talk) 또는 6레인(lane) */
  mode: 'talk' | 'lane';
  /** 게임을 시작하면 전체 화면으로 */
  fullscreen: boolean;
}

const SETTINGS_KEY = 'frhythm.settings';
const DEFAULTS: Settings = { speed: 4, offsetMs: 0, hitSound: true, autoplay: false, mode: 'talk', fullscreen: true };

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

export interface BestRecord {
  score: number;
  accuracy: number;
  rank: Rank;
  fullCombo: boolean;
  allPerfect: boolean;
}

const bestKey = (songId: string, diff: ChartKind) => `frhythm.best.${songId}.${diff}`;

export function getBest(songId: string, diff: ChartKind): BestRecord | null {
  try {
    const raw = localStorage.getItem(bestKey(songId, diff));
    return raw ? (JSON.parse(raw) as BestRecord) : null;
  } catch {
    return null;
  }
}

/** 최고 기록이면 저장하고 true. 오토플레이 기록은 저장하지 않음. */
export function saveBest(r: ResultData): boolean {
  if (r.autoplay) return false;
  const prev = getBest(r.songId, r.difficulty);
  if (prev && prev.score >= r.score) {
    if (r.fullCombo && !prev.fullCombo) {
      localStorage.setItem(bestKey(r.songId, r.difficulty), JSON.stringify({ ...prev, fullCombo: true }));
    }
    return false;
  }
  const rec: BestRecord = {
    score: r.score,
    accuracy: r.accuracy,
    rank: r.rank,
    fullCombo: r.fullCombo || !!prev?.fullCombo,
    allPerfect: r.allPerfect || !!prev?.allPerfect,
  };
  localStorage.setItem(bestKey(r.songId, r.difficulty), JSON.stringify(rec));
  return true;
}

/** 곡을 지우거나 MY 채보를 새로 만들면 해당 기록도 지운다 */
export function clearBest(songId: string, kinds: ChartKind[]): void {
  for (const k of kinds) localStorage.removeItem(bestKey(songId, k));
}

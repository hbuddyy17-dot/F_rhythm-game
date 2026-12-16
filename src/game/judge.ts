import type { ChartKind } from '../chart/types';

export type Judgment = 'perfect' | 'great' | 'good' | 'miss';
export const JUDGMENTS: Judgment[] = ['perfect', 'great', 'good', 'miss'];

/** 판정 범위(초, ±) */
export const WINDOWS = {
  perfect: 0.06,
  great: 0.105,
  good: 0.15,
  /** 이보다 일찍 누르면 무시(빈 타격), 이 범위 안에서 너무 일찍 누르면 MISS */
  early: 0.2,
};

const WEIGHT: Record<Judgment, number> = { perfect: 1, great: 0.7, good: 0.3, miss: 0 };

/** dt = 입력시각 - 노트시각 (음수 = 빠름) */
export function judgeOffset(dt: number): Judgment | null {
  const a = Math.abs(dt);
  if (a <= WINDOWS.perfect) return 'perfect';
  if (a <= WINDOWS.great) return 'great';
  if (a <= WINDOWS.good) return 'good';
  if (dt < 0 && a <= WINDOWS.early) return 'miss';
  return null;
}

export type Rank = 'S' | 'A' | 'B' | 'C' | 'D';

export interface ResultData {
  songId: string;
  difficulty: ChartKind;
  score: number;
  accuracy: number;
  rank: Rank;
  maxCombo: number;
  total: number;
  counts: Record<Judgment, number>;
  fast: number;
  slow: number;
  /** 친 노트들의 평균 어긋남(ms, + 면 늦게 침). 싱크 보정 제안용 */
  avgOffsetMs: number;
  /** 평균을 낸 노트 수 */
  offsetSamples: number;
  fullCombo: boolean;
  allPerfect: boolean;
  autoplay: boolean;
  /** 모드별 결과 한 줄 (예: 통역 모드의 협상 결과) */
  note?: string;
}

export class ScoreKeeper {
  counts: Record<Judgment, number> = { perfect: 0, great: 0, good: 0, miss: 0 };
  combo = 0;
  maxCombo = 0;
  fast = 0;
  slow = 0;
  offsetSum = 0;
  offsetCount = 0;
  private weightSum = 0;
  private judged = 0;

  constructor(readonly total: number) {}

  add(j: Judgment, dt = 0): void {
    this.counts[j]++;
    this.judged++;
    this.weightSum += WEIGHT[j];
    if (j === 'miss') {
      this.combo = 0;
    } else {
      this.combo++;
      if (dt !== 0) {
        this.offsetSum += dt;
        this.offsetCount++;
      }
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      if (j !== 'perfect') {
        if (dt < 0) this.fast++;
        else this.slow++;
      }
    }
  }

  /** 지금까지 판정된 노트 기준 정확도(0~100) */
  accuracy(): number {
    return this.judged === 0 ? 100 : (this.weightSum / this.judged) * 100;
  }

  /** 최대 1,000,000 점: 정확도 90% + 콤보 10% */
  score(): number {
    if (this.total === 0) return 0;
    return Math.round(1_000_000 * (0.9 * (this.weightSum / this.total) + 0.1 * (this.maxCombo / this.total)));
  }

  rank(): Rank {
    const acc = this.accuracy();
    if (acc >= 97) return 'S';
    if (acc >= 92) return 'A';
    if (acc >= 85) return 'B';
    if (acc >= 75) return 'C';
    return 'D';
  }
}

export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];

export const LANE_COUNT = 4;

export interface ChartNote {
  /** 곡 시작 기준 초 */
  time: number;
  /** 0 ~ LANE_COUNT-1 */
  lane: number;
  /** 0 이면 탭 노트, 0보다 크면 롱노트(초) */
  dur: number;
}

export interface Chart {
  difficulty: Difficulty;
  level: number;
  notes: ChartNote[];
}

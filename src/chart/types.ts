export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];

/** 자동 생성 난이도 3종 + 탭 녹음으로 직접 만든 'my' 채보 */
export type ChartKind = Difficulty | 'my';
export const CHART_KINDS: ChartKind[] = ['easy', 'normal', 'hard', 'my'];

export const LANE_COUNT = 6;
/** 레인 수가 4였던 예전 MY 채보를 6레인으로 옮길 때의 대응 (바깥 레인은 바깥으로) */
export const LANE_4_TO_6 = [0, 2, 3, 5];

export interface ChartNote {
  /** 곡 시작 기준 초 */
  time: number;
  /** 0 ~ LANE_COUNT-1 */
  lane: number;
  /** 0 이면 탭 노트, 0보다 크면 롱노트(초) */
  dur: number;
  /**
   * 플릭: 터치에서는 위로 튕겨야 판정된다.
   * 탭 노트면 플릭 노트, 롱노트면 끝을 위로 튕겨서 마무리하는 롱노트.
   */
  flick?: boolean;
}

export interface Chart {
  difficulty: ChartKind;
  level: number;
  notes: ChartNote[];
}

export function levelOf(notes: ChartNote[], kind: ChartKind): number {
  if (notes.length < 2) return 1;
  const span = notes[notes.length - 1].time - notes[0].time;
  const nps = notes.length / Math.max(span, 1);
  const bonus = kind === 'hard' ? 1 : 0;
  return Math.max(1, Math.min(15, Math.round(nps * 2.2) + bonus));
}

/** 판정 개수: 롱노트는 시작+끝 2개 */
export function judgeCount(chart: Chart): number {
  return chart.notes.reduce((s, n) => s + (n.dur > 0 ? 2 : 1), 0);
}

/** 드럼 패턴 이름. 실제 16스텝 패턴은 timeline.ts 에 정의되어 있음. */
export type DrumPattern = 'none' | 'light' | 'four' | 'drive' | 'half' | 'pulse' | 'break' | 'shuffle' | 'march';
export type BassStyle = 'none' | 'root' | 'eighth' | 'offbeat';

export interface Section {
  /** 마디마다 하나씩 코드 이름 (예: 'Am') */
  chords: string[];
  /**
   * 멜로디. 마디마다 문자열 하나, 8분음표 8칸을 공백으로 구분.
   *  - 음 이름(C5, F#4…) = 새 음
   *  - '-' = 앞 음을 이어서 길게
   *  - '.' = 쉼표
   */
  lead?: string[];
  drums: DrumPattern;
  bass?: BassStyle;
  pad?: boolean;
}

export interface SongDef {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  /** UI·노트 색상 */
  accent: string;
  accent2: string;
  leadWave: OscillatorType;
  sections: Record<string, Section>;
  arrangement: string[];
}

/** 드럼 패턴 이름. 실제 16스텝 패턴은 timeline.ts 에 정의되어 있음. */
export type DrumPattern =
  | 'none'
  | 'light'
  | 'four'
  | 'drive'
  | 'half'
  | 'pulse'
  | 'break'
  | 'shuffle'
  | 'march'
  | 'disco'
  | 'bossa'
  | 'dnb'
  | 'trap'
  | 'swing'
  | 'rock'
  | 'onedrop'
  | 'tribal'
  | 'ska'
  | 'waltz'
  | 'chip'
  | 'ticks';

/** 베이스 연주 방식 */
export type BassStyle = 'none' | 'root' | 'eighth' | 'offbeat' | 'walk' | 'octave' | 'synco' | 'gallop' | 'oompah' | 'pedal16' | 'reggae';

/** 멜로디·아르페지오 악기 */
export type Instrument =
  | 'pulse'
  | 'chip'
  | 'saw'
  | 'tri'
  | 'sine'
  | 'pluck'
  | 'koto'
  | 'bell'
  | 'musicbox'
  | 'marimba'
  | 'organ'
  | 'brass'
  | 'flute'
  | 'reed'
  | 'whistle'
  | 'epiano';

/** 드럼 소리 묶음 */
export type Kit = 'pop' | '808' | 'chip' | 'lofi' | 'brush' | 'tribal' | 'rock' | 'soft';
export type BassSound = 'saw' | 'sub' | 'square' | 'pluck' | 'upright' | 'fm';
export type PadSound = 'saw' | 'organ' | 'choir' | 'glass' | 'strings';
/** 반주 아르페지오 / 코드 치기 방식 */
export type ArpStyle = 'none' | 'up16' | 'updown8' | 'broken' | 'gate16' | 'skank' | 'strum' | 'waltz';

export interface Section {
  /** 마디마다 하나씩 코드 이름 (예: 'Am', 'Fmaj7', 'Dsus4') */
  chords: string[];
  /**
   * 멜로디. 마디마다 문자열 하나, 칸을 공백으로 구분.
   * 칸 수로 박을 나눈다: 8칸 = 8분음표, 16칸 = 16분음표, 12칸 = 8분 셋잇단, 4칸 = 4분음표.
   *  - 음 이름(C5, F#4…) = 새 음
   *  - '-' = 앞 음을 이어서 길게
   *  - '.' = 쉼표
   */
  lead?: string[];
  drums: DrumPattern;
  bass?: BassStyle;
  pad?: boolean;
  arp?: ArpStyle;
}

export interface SongDef {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  /** UI·노트 색상 */
  accent: string;
  accent2: string;
  /** 멜로디 악기 */
  lead: Instrument;
  /** 반주(아르페지오) 악기 */
  arpSound?: Instrument;
  kit?: Kit;
  bassSound?: BassSound;
  padSound?: PadSound;
  /** 엇박을 뒤로 미는 정도 (0 = 곧게, 0.33 = 셋잇단 스윙) */
  swing?: number;
  sections: Record<string, Section>;
  arrangement: string[];
}

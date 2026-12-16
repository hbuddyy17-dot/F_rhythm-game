// SongDef(사람이 쓰기 쉬운 형태)를 초 단위 이벤트 목록(Timeline)으로 펼친다.
// 신스 렌더러와 채보 생성기가 모두 이 Timeline 을 사용하므로 음악과 노트가 항상 정확히 맞는다.

import { noteToMidi, parseChord } from '../audio/theory';
import type { BassStyle, DrumPattern, SongDef } from './types';

const PATTERNS: Record<DrumPattern, { kick: string; snare: string; hat: string }> = {
  none: { kick: '................', snare: '................', hat: '................' },
  light: { kick: 'x.......x.......', snare: '................', hat: '..x...x...x...x.' },
  pulse: { kick: 'x...x...x...x...', snare: '................', hat: '..x...x...x...x.' },
  four: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.' },
  drive: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx' },
  half: { kick: 'x.........x.....', snare: '........x.......', hat: 'x.x.x.x.x.x.x.x.' },
  break: { kick: 'x.....x...x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  shuffle: { kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x..x..x.x..x..x.' },
  march: { kick: 'x.......x.......', snare: '....x..x....x.xx', hat: 'x...x...x...x...' },
};

export interface DrumHit {
  time: number;
  kind: 'kick' | 'snare' | 'hat';
  bar: number;
  /** 마디 안의 16분음표 위치 (0~15) */
  step: number;
  soft: boolean;
}

export interface LeadNote {
  time: number;
  midi: number;
  /** 초 단위 길이 */
  dur: number;
  /** 8분음표 단위 길이 */
  eighths: number;
  bar: number;
  /** 마디 안의 8분음표 위치 (0~7) */
  step8: number;
}

export interface FlatBar {
  index: number;
  time: number;
  chord: number[];
  bass: BassStyle;
  pad: boolean;
  hasLead: boolean;
}

export interface Timeline {
  song: SongDef;
  /** seconds per beat */
  spb: number;
  barDur: number;
  bars: FlatBar[];
  lead: LeadNote[];
  drums: DrumHit[];
  /** 곡 길이(초), 마지막 마디 끝 */
  length: number;
}

export function buildTimeline(song: SongDef): Timeline {
  const spb = 60 / song.bpm;
  const barDur = spb * 4;
  const bars: FlatBar[] = [];
  const lead: LeadNote[] = [];
  const drums: DrumHit[] = [];
  let current: LeadNote | null = null;

  for (const name of song.arrangement) {
    const sec = song.sections[name];
    if (!sec) throw new Error(`${song.id}: 섹션 '${name}' 이 없음`);
    if (sec.lead && sec.lead.length !== sec.chords.length) {
      throw new Error(`${song.id}/${name}: lead 마디 수(${sec.lead.length}) ≠ chords 마디 수(${sec.chords.length})`);
    }
    sec.chords.forEach((chord, i) => {
      const index = bars.length;
      const t0 = index * barDur;
      const pat = PATTERNS[sec.drums];
      for (let s = 0; s < 16; s++) {
        const time = t0 + (s * spb) / 4;
        if (pat.kick[s] === 'x') drums.push({ time, kind: 'kick', bar: index, step: s, soft: false });
        if (pat.snare[s] === 'x') drums.push({ time, kind: 'snare', bar: index, step: s, soft: false });
        if (pat.hat[s] === 'x') drums.push({ time, kind: 'hat', bar: index, step: s, soft: s % 4 !== 2 });
      }

      const barText = sec.lead?.[i];
      let hasLead = false;
      if (barText !== undefined) {
        const tokens = barText.trim().split(/\s+/);
        if (tokens.length !== 8) {
          throw new Error(`${song.id}/${name} ${i + 1}번째 마디: 8칸이어야 하는데 ${tokens.length}칸 ("${barText}")`);
        }
        tokens.forEach((tok, s8) => {
          if (tok === '-') {
            if (current) {
              current.eighths += 1;
              current.dur += spb / 2;
            }
          } else if (tok === '.') {
            current = null;
          } else {
            current = {
              time: t0 + (s8 * spb) / 2,
              midi: noteToMidi(tok),
              dur: spb / 2,
              eighths: 1,
              bar: index,
              step8: s8,
            };
            lead.push(current);
            hasLead = true;
          }
        });
      } else {
        current = null;
      }

      bars.push({
        index,
        time: t0,
        chord: parseChord(chord),
        bass: sec.bass ?? 'none',
        pad: sec.pad ?? false,
        hasLead,
      });
    });
  }

  drums.sort((a, b) => a.time - b.time);
  return { song, spb, barDur, bars, lead, drums, length: bars.length * barDur };
}

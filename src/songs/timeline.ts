// SongDef(사람이 쓰기 쉬운 형태)를 초 단위 이벤트 목록(Timeline)으로 펼친다.
// 신스 렌더러와 채보 생성기가 모두 이 Timeline 을 사용하므로 음악과 노트가 항상 정확히 맞는다.

import { noteToMidi, parseChord } from '../audio/theory';
import type { ArpStyle, BassStyle, DrumPattern, SongDef } from './types';

/**
 * 한 마디 드럼 패턴. 문자열 길이가 칸 수 (16 = 16분음표, 12 = 8분 셋잇단).
 * hat: x = 닫힌 하이햇, o = 열린 하이햇, X = 센 하이햇
 * perc: c 박수, r 림, t 낮은 탐, T 높은 탐, s 셰이커, R 라이드, b 카우벨
 */
interface Pattern {
  kick: string;
  snare: string;
  hat: string;
  perc?: string;
}

const E16 = '................';
const PATTERNS: Record<DrumPattern, Pattern> = {
  none: { kick: E16, snare: E16, hat: E16 },
  light: { kick: 'x.......x.......', snare: E16, hat: '..x...x...x...x.' },
  pulse: { kick: 'x...x...x...x...', snare: E16, hat: '..x...x...x...x.' },
  four: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.' },
  drive: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'xxXxxxXxxxXxxxXx' },
  half: { kick: 'x.........x.....', snare: '........x.......', hat: 'x.x.x.x.x.x.x.x.' },
  break: { kick: 'x.....x...x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  shuffle: { kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x..x..x.x..x..x.' },
  march: { kick: 'x.......x.......', snare: '....x..x....x.xx', hat: 'x...x...x...x...' },
  disco: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.o.x.o.x.o.x.o.' },
  bossa: { kick: 'x..xx..xx..xx..x', snare: E16, hat: 'x.x.x.x.x.x.x.x.', perc: 'r..r..r...r..r..' },
  dnb: { kick: 'x.........x.....', snare: '....x.......x..x', hat: 'x.xXx.xXx.xXx.xX' },
  trap: { kick: 'x......x..x.....', snare: '........x.......', hat: 'xxxxxxxxxxxxXxXx' },
  swing: { kick: 'x.......x.......', snare: '..............x.', hat: '....x.......x...', perc: 'R...R.R.R...R.R.' },
  rock: { kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  onedrop: { kick: '........x.......', snare: E16, hat: '..x...x...x...x.', perc: '........r.......' },
  tribal: { kick: 'x..x..x...x..x..', snare: E16, hat: E16, perc: 's.T.s.t.s.TTs.t.' },
  ska: { kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.' },
  waltz: { kick: 'x.....x.....', snare: '...x.....x..', hat: '.xx.xx.xx.xx' },
  chip: { kick: 'x.x...x.x.x...x.', snare: '....x.......x...', hat: '..x...x...x...x.' },
  ticks: { kick: E16, snare: E16, hat: '..x...x...x...x.', perc: 'r.......r.......' },
};

export type PercKind = 'clap' | 'rim' | 'tomL' | 'tomH' | 'shaker' | 'ride' | 'cowbell';
const PERC: Record<string, PercKind> = { c: 'clap', r: 'rim', t: 'tomL', T: 'tomH', s: 'shaker', R: 'ride', b: 'cowbell' };

export interface DrumHit {
  time: number;
  kind: 'kick' | 'snare' | 'hat' | 'perc';
  perc?: PercKind;
  open?: boolean;
  bar: number;
  /** 마디 안의 위치(박 단위, 0~4) */
  pos: number;
  soft: boolean;
}

export interface LeadNote {
  time: number;
  midi: number;
  /** 초 단위 길이 */
  dur: number;
  /** 박 단위 길이 */
  beats: number;
  bar: number;
  /** 마디 안의 위치(박 단위, 0~4) */
  pos: number;
}

export interface ToneNote {
  time: number;
  midis: number[];
  dur: number;
  bar: number;
  pos: number;
}

export interface FlatBar {
  index: number;
  time: number;
  chord: number[];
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
  bass: ToneNote[];
  arp: ToneNote[];
  /** 곡 길이(초), 마지막 마디 끝 */
  length: number;
}

/** 스윙: 박 안의 위치(0~1)를 엇박이 뒤로 밀리게 휜다 */
function swingFrac(f: number, s: number): number {
  if (s <= 0) return f;
  return f < 0.5 ? (f * (0.5 + s)) / 0.5 : 0.5 + s + ((f - 0.5) * (0.5 - s)) / 0.5;
}

export function buildTimeline(song: SongDef): Timeline {
  const spb = 60 / song.bpm;
  const barDur = spb * 4;
  const swing = song.swing ?? 0;
  /** 마디 시작 + 박 위치 → 초 (스윙 반영) */
  const at = (t0: number, pos: number) => {
    const beat = Math.floor(pos + 1e-9);
    return t0 + (beat + swingFrac(pos - beat, swing)) * spb;
  };

  const bars: FlatBar[] = [];
  const lead: LeadNote[] = [];
  const drums: DrumHit[] = [];
  const bass: ToneNote[] = [];
  const arp: ToneNote[] = [];
  let current: LeadNote | null = null;
  const flat: Array<{ chord: number[]; bassStyle: BassStyle; arp: ArpStyle }> = [];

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
      const steps = pat.kick.length;
      for (let s = 0; s < steps; s++) {
        const pos = (s * 4) / steps;
        const time = at(t0, pos);
        const offbeat8 = Math.abs(pos % 1 - 0.5) < 1e-6;
        if (pat.kick[s] === 'x') drums.push({ time, kind: 'kick', bar: index, pos, soft: false });
        if (pat.snare[s] === 'x') drums.push({ time, kind: 'snare', bar: index, pos, soft: false });
        const hc = pat.hat[s];
        if (hc && hc !== '.') drums.push({ time, kind: 'hat', bar: index, pos, soft: hc === 'x' && !offbeat8 && steps === 16, open: hc === 'o' });
        const pc = pat.perc?.[s];
        if (pc && PERC[pc]) drums.push({ time, kind: 'perc', perc: PERC[pc], bar: index, pos, soft: false });
      }

      const barText = sec.lead?.[i];
      let hasLead = false;
      if (barText !== undefined) {
        const tokens = barText.trim().split(/\s+/);
        if (![4, 6, 8, 12, 16].includes(tokens.length)) {
          throw new Error(`${song.id}/${name} ${i + 1}번째 마디: 칸 수가 ${tokens.length} ("${barText}")`);
        }
        const stepBeats = 4 / tokens.length;
        tokens.forEach((tok, k) => {
          const pos = k * stepBeats;
          if (tok === '-') {
            if (current) {
              current.beats += stepBeats;
              current.dur = at(t0, pos + stepBeats) - current.time;
            }
          } else if (tok === '.') {
            current = null;
          } else {
            const time = at(t0, pos);
            current = { time, midi: noteToMidi(tok), dur: at(t0, pos + stepBeats) - time, beats: stepBeats, bar: index, pos };
            lead.push(current);
            hasLead = true;
          }
        });
      } else {
        current = null;
      }

      const tones = parseChord(chord);
      bars.push({ index, time: t0, chord: tones, pad: sec.pad ?? false, hasLead });
      flat.push({ chord: tones, bassStyle: sec.bass ?? 'none', arp: sec.arp ?? 'none' });
    });
  }

  // 베이스·반주: 다음 마디 코드를 알아야 하는 것(워킹 베이스)이 있어 마디를 다 펼친 뒤에 만든다
  flat.forEach((b, index) => {
    const t0 = index * barDur;
    const r = b.chord[0] - 12;
    const nextRoot = (flat[index + 1]?.chord[0] ?? b.chord[0]) - 12;
    const third = b.chord[1] - 12;
    const fifth = b.chord[2] - 12;
    const put = (list: ToneNote[], pos: number, beats: number, midis: number[]) => {
      const time = at(t0, pos);
      list.push({ time, midis, dur: at(t0, pos + beats) - time, bar: index, pos });
    };
    switch (b.bassStyle) {
      case 'root':
        put(bass, 0, 3.8, [r]);
        break;
      case 'eighth':
        for (let k = 0; k < 8; k++) put(bass, k / 2, 0.42, [k === 7 ? r + 12 : r]);
        break;
      case 'offbeat':
        for (let k = 0; k < 4; k++) put(bass, k + 0.5, 0.42, [r]);
        break;
      case 'octave':
        for (let k = 0; k < 8; k++) put(bass, k / 2, 0.4, [k % 2 ? r + 12 : r]);
        break;
      case 'walk': {
        const approach = nextRoot > r ? nextRoot - 1 : nextRoot + 1;
        [r, third, fifth, approach].forEach((m, k) => put(bass, k, 0.9, [m]));
        break;
      }
      case 'synco':
        [
          [0, r],
          [0.75, r],
          [1.5, r + 12],
          [2, r],
          [2.5, fifth],
          [3.25, r + 12],
          [3.5, r + 10],
        ].forEach(([p, m]) => put(bass, p, 0.22, [m]));
        break;
      case 'gallop':
        for (let k = 0; k < 4; k++) {
          put(bass, k, 0.45, [r]);
          put(bass, k + 0.5, 0.2, [r]);
          put(bass, k + 0.75, 0.2, [k === 3 ? r + 12 : r]);
        }
        break;
      case 'oompah':
        put(bass, 0, 0.9, [r]);
        put(bass, 2, 0.9, [fifth - 12 >= 28 ? fifth - 12 : fifth]);
        break;
      case 'pedal16':
        for (let k = 0; k < 16; k++) put(bass, k / 4, 0.2, [k % 8 === 6 ? r + 12 : r]);
        break;
      case 'reggae':
        put(bass, 0, 0.7, [r]);
        put(bass, 1.5, 0.4, [fifth]);
        put(bass, 2, 0.7, [r + 12]);
        put(bass, 3, 0.4, [r + 10]);
        put(bass, 3.5, 0.4, [fifth]);
        break;
      case 'none':
        break;
    }

    const up = b.chord.slice(0, 3).map((m) => m + 12);
    const tones = [...up, up[0] + 12, up[1] + 12, up[2] + 12];
    switch (b.arp) {
      case 'up16':
        for (let k = 0; k < 16; k++) put(arp, k / 4, 0.24, [tones[k % 6]]);
        break;
      case 'updown8': {
        const seq = [0, 1, 2, 3, 4, 3, 2, 1];
        for (let k = 0; k < 8; k++) put(arp, k / 2, 0.45, [tones[seq[k]]]);
        break;
      }
      case 'broken': {
        const seq = [0, 2, 1, 2, 0, 2, 1, 2];
        for (let k = 0; k < 8; k++) put(arp, k / 2, 0.45, [up[seq[k]]]);
        break;
      }
      case 'gate16': {
        const gate = 'x.xx.xx.x.xx.x.x';
        for (let k = 0; k < 16; k++) if (gate[k] === 'x') put(arp, k / 4, 0.18, up);
        break;
      }
      case 'skank':
        for (let k = 0; k < 4; k++) put(arp, k + 0.5, 0.2, up);
        break;
      case 'strum':
        for (const p of [0, 0.75, 1.5, 2.5, 3, 3.5]) put(arp, p, 0.5, up);
        break;
      case 'waltz':
        for (let k = 0; k < 12; k++) put(arp, k / 3, 0.3, [tones[[0, 1, 2, 3, 2, 1][k % 6]]]);
        break;
      case 'none':
        break;
    }
  });

  drums.sort((a, b) => a.time - b.time);
  return { song, spb, barDur, bars, lead, drums, bass, arp, length: bars.length * barDur };
}

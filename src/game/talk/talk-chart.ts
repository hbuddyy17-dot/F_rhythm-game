// 4레인 채보 → 대화 채보.
//  - 노트 사이가 벌어지는 곳을 기준으로 "말 한마디(프레이즈)"로 나눈다
//  - 프레이즈마다 화자를 번갈아 (왼쪽 루모 → 오른쪽 한별 → …)
//  - 규칙은 하나: 왼쪽 화자의 말은 왼손, 오른쪽 화자의 말은 오른손. 엇갈려 던지는 일은 없다
//  - 롱노트는 "긴 말": 꼬리가 달린 구슬로 보이고, 꼬리 끝이 손에 들어올 때까지 꾹 누른다.
//    같은 손의 다음 구슬과 너무 붙으면 꼬리를 줄이고, 너무 짧아지면 그냥 한 번 누르기로 바꾼다
//  - 한 손으로 치기엔 너무 촘촘한 노트는 뺀다
//  - 대사 글자를 프레이즈의 노트 수만큼 나눠 구슬 하나하나에 싣는다

import type { ChartNote } from '../../chart/types';
import { alienGlyph, type Episode } from './script';

/** 한 손으로 연달아 칠 수 있는 최소 간격(초) */
const MIN_GAP = 0.15;
/** 꾹 누르기의 최소 길이(초): 이보다 짧으면 한 번 누르기 */
const MIN_HOLD = 0.4;
/** 꾹 누르기를 뗀 뒤 같은 손으로 다음 구슬을 받기까지 필요한 여유(초) */
const AFTER_HOLD = 0.25;

export interface TalkNote extends ChartNote {
  /** 받는 손 (0 왼손, 1 오른손) = 세션의 lane = 던진 사람 쪽 */
  lane: number;
  /** 던진 사람 (0 왼쪽, 1 오른쪽) */
  speaker: 0 | 1;
  phrase: number;
  /** 이 구슬이 실어 나르는 글자 */
  text: string;
  /** 구슬 안에 그릴 글자 */
  glyph: string;
}

export interface Phrase {
  speaker: 0 | 1;
  line: string;
  /** TalkNote 인덱스 */
  notes: number[];
}

export function toConversation(src: ChartNote[], spb: number, episode: Episode): { notes: TalkNote[]; phrases: Phrase[] } {
  // 1) 정렬 + 동시치기는 하나로
  const sorted = [...src].sort((a, b) => a.time - b.time);
  const merged: ChartNote[] = [];
  for (const n of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && n.time - prev.time < 0.01) continue;
    merged.push(n);
  }

  // 2) 프레이즈 나누기
  const groups: ChartNote[][] = [];
  let cur: ChartNote[] = [];
  let prevEnd = -Infinity;
  for (const n of merged) {
    const gap = n.time - prevEnd;
    const span = cur.length ? n.time - cur[0].time : 0;
    const split = cur.length > 0 && (gap >= spb * 0.9 || (span >= spb * 8 && gap >= spb * 0.4) || span >= spb * 12);
    if (split) {
      groups.push(cur);
      cur = [];
    }
    cur.push(n);
    prevEnd = n.time + n.dur;
  }
  if (cur.length) groups.push(cur);

  // 3) 화자·손·글자 배정
  const notes: TalkNote[] = [];
  const phrases: Phrase[] = [];
  const lineIdx = [0, 0];
  const handLast = [-Infinity, -Infinity];

  groups.forEach((group, gi) => {
    const speaker = (gi % 2) as 0 | 1;
    const lines = episode.lines[speaker];
    const line = lines[lineIdx[speaker]++ % lines.length];
    const phrase: Phrase = { speaker, line, notes: [] };

    const placed: Array<{ n: ChartNote; hand: number }> = [];
    for (const n of group) {
      const hand = speaker;
      if (n.time - handLast[hand] < MIN_GAP) continue;
      placed.push({ n, hand });
      handLast[hand] = n.time;
    }
    if (placed.length === 0) return;

    const chunks = splitText(line, placed.length);
    placed.forEach(({ n, hand }, k) => {
      phrase.notes.push(notes.length);
      notes.push({
        time: n.time,
        dur: n.dur >= MIN_HOLD ? n.dur : 0,
        lane: hand,
        speaker,
        phrase: phrases.length,
        text: chunks[k],
        glyph: speaker === 0 ? alienGlyph(chunks[k] + k) : firstChar(chunks[k]),
      });
    });
    phrases.push(phrase);
  });

  // 4) 꾹 누르기 뒤에 같은 손 구슬이 바로 오면 꼬리를 줄인다
  const lastOnHand: Array<TalkNote | null> = [null, null];
  for (const n of notes) {
    const prev = lastOnHand[n.lane];
    if (prev && prev.dur > 0 && prev.time + prev.dur + AFTER_HOLD > n.time) {
      const room = n.time - AFTER_HOLD - prev.time;
      prev.dur = room >= MIN_HOLD ? room : 0;
    }
    lastOnHand[n.lane] = n;
  }

  return { notes, phrases };
}

/** 문장을 n 조각으로 (글자 수 기준으로 고르게). 글자보다 노트가 많으면 빈 조각이 생긴다 */
function splitText(line: string, n: number): string[] {
  const chars = [...line];
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.round((i * chars.length) / n);
    const b = Math.round(((i + 1) * chars.length) / n);
    out.push(chars.slice(a, b).join(''));
  }
  return out;
}

function firstChar(s: string): string {
  return [...s.trim()][0] ?? '♪';
}

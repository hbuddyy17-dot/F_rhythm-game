// 4레인 채보 → 대화 채보.
//  - 노트 사이가 벌어지는 곳을 기준으로 "말 한마디(프레이즈)"로 나눈다
//  - 프레이즈마다 화자를 번갈아 (왼쪽 루모 → 오른쪽 한별 → …)
//  - 화자 쪽 손으로 받는 게 기본, 너무 빠른 연속 구간이나 롱노트 중에는 반대 손으로
//  - 대사 글자를 프레이즈의 노트 수만큼 나눠 구슬 하나하나에 싣는다

import type { ChartNote } from '../../chart/types';
import { alienGlyph, type Episode } from './script';

export const LEFT_HAND = 0;
export const RIGHT_HAND = 1;

export interface TalkNote extends ChartNote {
  /** 받는 손 (0 왼손, 1 오른손) = 세션의 lane */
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
  // 1) 정렬 + 동시치기는 하나로 (롱노트 우선)
  const sorted = [...src].sort((a, b) => a.time - b.time || b.dur - a.dur);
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
  const handBusy = [-Infinity, -Infinity];
  const handLast = [-Infinity, -Infinity];

  groups.forEach((group, gi) => {
    const speaker = (gi % 2) as 0 | 1;
    const lines = episode.lines[speaker];
    const line = lines[lineIdx[speaker]++ % lines.length];
    const phrase: Phrase = { speaker, line, notes: [] };
    let prevHand = -1;
    let prevTime = -Infinity;

    const placed: Array<{ n: ChartNote; hand: number }> = [];
    for (const n of group) {
      let hand: number = speaker; // 왼쪽 화자 → 왼손, 오른쪽 화자 → 오른손
      // 빠른 연속(16분급)은 양손 번갈아
      if (prevHand >= 0 && n.time - prevTime < 0.21) hand = 1 - prevHand;
      const free = (h: number) => handBusy[h] < n.time - 0.05 && n.time - handLast[h] >= 0.1;
      if (!free(hand)) hand = 1 - hand;
      if (!free(hand)) continue;
      placed.push({ n, hand });
      handBusy[hand] = n.time + n.dur;
      handLast[hand] = n.time;
      prevHand = hand;
      prevTime = n.time;
    }
    if (placed.length === 0) return;

    const chunks = splitText(line, placed.length);
    placed.forEach(({ n, hand }, k) => {
      phrase.notes.push(notes.length);
      notes.push({
        time: n.time,
        dur: n.dur,
        lane: hand,
        speaker,
        phrase: phrases.length,
        text: chunks[k],
        glyph: speaker === 0 ? alienGlyph(chunks[k] + k) : firstChar(chunks[k]),
      });
    });
    phrases.push(phrase);
  });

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

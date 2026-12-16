// 레인 채보 → 대화 채보.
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
const MIN_GAP = 0.12;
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
  // 1) 정렬. 동시치기의 두 번째 노트는 "맞장구" 후보로 따로 둔다
  const sorted = [...src].sort((a, b) => a.time - b.time);
  const merged: ChartNote[] = [];
  const extras: ChartNote[] = [];
  for (const n of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && n.time - prev.time < 0.01) extras.push(n);
    else merged.push(n);
  }

  // 2) 프레이즈 나누기: 대사가 반복되지 않도록 대사 수만큼만, 쉼이 가장 긴 곳에서 끊는다
  const perSpeaker = Math.min(episode.lines[0].length, episode.lines[1].length);
  const groups = splitPhrases(merged, perSpeaker * 2, spb);

  // 3) 화자·손·글자 배정
  //  - 말하는 사람의 구슬은 그 사람 쪽 손으로
  //  - 한 손으로 받기엔 너무 붙은 구슬, 동시치기, 긴 말 도중의 노트는 듣는 사람이 "맞장구"로 다른 손에 던진다
  const notes: TalkNote[] = [];
  const phrases: Phrase[] = [];
  const handLast = [-Infinity, -Infinity];
  const handBusyUntil = [-Infinity, -Infinity];
  let extraIdx = 0;

  groups.forEach((group, gi) => {
    const speaker = (gi % 2) as 0 | 1;
    const other = (1 - speaker) as 0 | 1;
    const line = episode.lines[speaker][Math.floor(gi / 2) % episode.lines[speaker].length];
    const phrase: Phrase = { speaker, line, notes: [] };
    const main: ChartNote[] = [];
    const asides: ChartNote[] = [];
    const free = (hand: number, t: number) => t - handLast[hand] >= MIN_GAP && t >= handBusyUntil[hand] + AFTER_HOLD;

    const end = group[group.length - 1].time + 0.01;
    const inGroup: ChartNote[] = [...group];
    while (extraIdx < extras.length && extras[extraIdx].time <= end) {
      if (extras[extraIdx].time >= group[0].time - 0.01) inGroup.push(extras[extraIdx]);
      extraIdx++;
    }
    inGroup.sort((a, b) => a.time - b.time);

    for (const n of inGroup) {
      if (free(speaker, n.time) && !(main.length && Math.abs(main[main.length - 1].time - n.time) < 0.01)) {
        main.push(n);
        handLast[speaker] = n.time;
        if (n.dur >= MIN_HOLD) handBusyUntil[speaker] = n.time + n.dur;
      } else if (free(other, n.time)) {
        asides.push({ ...n, dur: 0 });
        handLast[other] = n.time;
      }
    }
    if (main.length === 0) return;

    const chunks = splitText(line, main.length);
    const pi = phrases.length;
    main.forEach((n, k) => {
      phrase.notes.push(notes.length);
      notes.push({
        time: n.time,
        dur: n.dur >= MIN_HOLD ? n.dur : 0,
        lane: speaker,
        speaker,
        phrase: pi,
        text: chunks[k],
        glyph: speaker === 0 ? alienGlyph(chunks[k] + k) : firstChar(chunks[k]),
      });
    });
    asides.forEach((n, k) => {
      notes.push({
        time: n.time,
        dur: 0,
        lane: other,
        speaker: other,
        phrase: pi,
        text: '',
        glyph: other === 0 ? alienGlyph(`${pi}-${k}`) : AIZUCHI[(pi + k) % AIZUCHI.length],
      });
    });
    phrases.push(phrase);
  });
  notes.sort((a, b) => a.time - b.time);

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
  // 정렬이 바뀌었으니 프레이즈의 노트 번호를 다시 매긴다
  phrases.forEach((p) => (p.notes = []));
  notes.forEach((n, i) => {
    if (n.text !== '' || n.speaker === phrases[n.phrase].speaker) phrases[n.phrase].notes.push(i);
  });

  return { notes, phrases };
}

/** 지구인의 맞장구 (구슬 안 글자) */
const AIZUCHI = ['응', '네', '오', '와', '음', '아'];

/** 쉼이 긴 곳부터 끊어서 최대 count 개의 프레이즈로. 한 프레이즈는 최소 4노트 · 2박 */
function splitPhrases(notes: ChartNote[], count: number, spb: number): ChartNote[][] {
  if (notes.length === 0) return [];
  const gaps = notes.slice(1).map((n, i) => ({ i: i + 1, gap: n.time - (notes[i].time + notes[i].dur) + (n.time - notes[i].time) * 0.05 }));
  gaps.sort((a, b) => b.gap - a.gap);
  const cuts: number[] = [];
  const ok = (i: number) => {
    const all = [0, ...cuts, notes.length].sort((a, b) => a - b);
    const k = all.findIndex((c) => c > i);
    const lo = all[k - 1];
    const hi = all[k];
    const longEnough = (a: number, b: number) => b - a >= 4 && notes[b - 1].time - notes[a].time >= spb * 2;
    return longEnough(lo, i) && longEnough(i, hi);
  };
  for (const g of gaps) {
    if (cuts.length >= count - 1) break;
    if (ok(g.i)) cuts.push(g.i);
  }
  cuts.sort((a, b) => a - b);
  const out: ChartNote[][] = [];
  let a = 0;
  for (const c of [...cuts, notes.length]) {
    out.push(notes.slice(a, c));
    a = c;
  }
  return out;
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

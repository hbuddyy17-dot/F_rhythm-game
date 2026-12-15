// Timeline(음악 이벤트)에서 난이도별 채보를 자동으로 만든다.
//  - 멜로디의 음높이 윤곽을 따라 레인을 배치 (음이 올라가면 오른쪽, 내려가면 왼쪽)
//  - 멜로디가 없는 마디는 킥 드럼을 노트로
//  - 길게 끄는 음은 롱노트
//  - HARD 는 스네어를 동시치기로, 킥을 추가 노트로 얹는다
// 직접 손으로 짠 채보(JSON 등)를 쓰고 싶으면 같은 Chart 형식만 맞추면 된다.

import type { LeadNote, Timeline } from '../songs/timeline';
import { LANE_COUNT, type Chart, type ChartNote, type Difficulty } from './types';

interface Candidate {
  time: number;
  kind: 'lead' | 'kick' | 'snare';
  lead?: LeadNote;
}

interface Config {
  leadFilter: (n: LeadNote) => boolean;
  /** 이 길이(8분음표 개수) 이상이면 롱노트 */
  holdMin: number;
  /** 연속 노트 최소 간격(박 단위) */
  minGapBeats: number;
  /** 멜로디 없는 마디의 킥: 1·3박만(sparse) 또는 전부(all) */
  emptyBarKicks: 'sparse' | 'all';
  kicksInLeadBars: boolean;
  snares: boolean;
}

const CONFIGS: Record<Difficulty, Config> = {
  easy: {
    leadFilter: (n) => n.step8 % 2 === 0,
    holdMin: 4,
    minGapBeats: 1.5,
    emptyBarKicks: 'sparse',
    kicksInLeadBars: false,
    snares: false,
  },
  normal: {
    leadFilter: () => true,
    holdMin: 3,
    minGapBeats: 0.45,
    emptyBarKicks: 'all',
    kicksInLeadBars: false,
    snares: false,
  },
  hard: {
    leadFilter: () => true,
    holdMin: 3,
    minGapBeats: 0,
    emptyBarKicks: 'all',
    kicksInLeadBars: true,
    snares: true,
  },
};

const SIMULTANEOUS = 0.005;

export function generateChart(tl: Timeline, difficulty: Difficulty): Chart {
  const cfg = CONFIGS[difficulty];
  const leadBars = new Set(tl.lead.map((n) => n.bar));
  const cands: Candidate[] = [];

  for (const n of tl.lead) if (cfg.leadFilter(n)) cands.push({ time: n.time, kind: 'lead', lead: n });

  for (const d of tl.drums) {
    if (d.kind === 'kick') {
      if (leadBars.has(d.bar)) {
        if (!cfg.kicksInLeadBars) continue;
        // 멜로디 노트와 겹치는 킥은 생략
        if (tl.lead.some((n) => Math.abs(n.time - d.time) < 0.02)) continue;
      } else if (cfg.emptyBarKicks === 'sparse' && d.step % 8 !== 0) {
        continue;
      }
      cands.push({ time: d.time, kind: 'kick' });
    } else if (d.kind === 'snare' && cfg.snares) {
      cands.push({ time: d.time, kind: 'snare' });
    }
  }

  const order = { lead: 0, kick: 1, snare: 2 };
  cands.sort((a, b) => a.time - b.time || order[a.kind] - order[b.kind]);

  const notes: ChartNote[] = [];
  const busyUntil = new Array<number>(LANE_COUNT).fill(-Infinity);
  const lastHit = new Array<number>(LANE_COUNT).fill(-Infinity);
  let prevLane = 1;
  let prevMidi: number | null = null;
  let kickToggle = 0;
  let groupTime = -Infinity;
  let groupLanes: number[] = [];
  let lastPlaced = -Infinity;

  const isFree = (lane: number, t: number) =>
    busyUntil[lane] < t - 0.02 && t - lastHit[lane] >= 0.09 && !groupLanes.includes(lane);

  const nearestFree = (desired: number, t: number): number => {
    for (let d = 0; d < LANE_COUNT; d++) {
      for (const l of d === 0 ? [desired] : [desired - d, desired + d]) {
        if (l >= 0 && l < LANE_COUNT && isFree(l, t)) return l;
      }
    }
    return -1;
  };

  for (const c of cands) {
    const sameGroup = Math.abs(c.time - groupTime) < SIMULTANEOUS;
    if (!sameGroup) {
      if (c.time - lastPlaced < cfg.minGapBeats * tl.spb - 1e-3) continue;
      groupTime = c.time;
      groupLanes = [];
    } else if (groupLanes.length >= 2) {
      continue; // 동시치기는 최대 2개
    }

    let desired: number;
    if (c.kind === 'lead' && c.lead) {
      desired = contourLane(prevLane, prevMidi, c.lead.midi);
    } else if (c.kind === 'kick') {
      desired = leadBars.has(barOf(tl, c.time)) ? (prevLane <= 1 ? 3 : 0) : 1 + (kickToggle++ % 2);
    } else {
      desired = prevLane <= 1 ? 3 : 0;
    }

    const lane = nearestFree(desired, c.time);
    if (lane < 0) continue;

    let dur = 0;
    if (c.kind === 'lead' && c.lead && c.lead.eighths >= cfg.holdMin) {
      dur = c.lead.dur - tl.spb * 0.25;
    }

    notes.push({ time: c.time, lane, dur });
    busyUntil[lane] = c.time + dur;
    lastHit[lane] = c.time;
    groupLanes.push(lane);
    lastPlaced = c.time;
    if (c.kind === 'lead' && c.lead) {
      prevLane = lane;
      prevMidi = c.lead.midi;
    }
  }

  return { difficulty, level: levelOf(notes, difficulty), notes };
}

function contourLane(prevLane: number, prevMidi: number | null, midi: number): number {
  if (prevMidi === null) return 1;
  const diff = midi - prevMidi;
  if (diff === 0) return prevLane;
  const step = Math.abs(diff) >= 5 ? 2 : 1;
  let lane = prevLane + Math.sign(diff) * step;
  if (lane > LANE_COUNT - 1) lane = prevLane === LANE_COUNT - 1 ? LANE_COUNT - 2 : LANE_COUNT - 1;
  if (lane < 0) lane = prevLane === 0 ? 1 : 0;
  return lane;
}

function barOf(tl: Timeline, t: number): number {
  return Math.floor(t / tl.barDur + 1e-6);
}

function levelOf(notes: ChartNote[], difficulty: Difficulty): number {
  if (notes.length < 2) return 1;
  const span = notes[notes.length - 1].time - notes[0].time;
  const nps = notes.length / Math.max(span, 1);
  const bonus = difficulty === 'hard' ? 1 : 0;
  return Math.max(1, Math.min(15, Math.round(nps * 2.2) + bonus));
}

/** 판정 개수: 롱노트는 시작+끝 2개 */
export function judgeCount(chart: Chart): number {
  return chart.notes.reduce((s, n) => s + (n.dur > 0 ? 2 : 1), 0);
}

// Timeline(음악 이벤트)에서 난이도별 채보를 자동으로 만든다.
//  - 멜로디의 음높이 윤곽을 따라 레인을 배치 (음이 올라가면 오른쪽, 내려가면 왼쪽)
//  - 멜로디가 없는 마디는 킥 드럼을 노트로
//  - 길게 끄는 음은 롱노트
//  - HARD 는 스네어를 동시치기로, 킥을 추가 노트로 얹는다
// 직접 손으로 짠 채보(JSON 등)를 쓰고 싶으면 같은 Chart 형식만 맞추면 된다.

import type { LeadNote, Timeline } from '../songs/timeline';
import { addFlicks, CENTER_LANE, contourLane, LaneAllocator, oppositeLane } from './lanes';
import { levelOf, type Chart, type ChartNote, type Difficulty } from './types';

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
  const lanes = new LaneAllocator();
  let prevLane = CENTER_LANE;
  let prevMidi: number | null = null;
  let kickToggle = 0;
  let lastPlaced = -Infinity;

  for (const c of cands) {
    if (lanes.isSameGroup(c.time)) {
      if (lanes.groupSize >= 2) continue; // 동시치기는 최대 2개
    } else if (c.time - lastPlaced < cfg.minGapBeats * tl.spb - 1e-3) {
      continue;
    }

    let desired: number;
    if (c.kind === 'lead' && c.lead) {
      const diff = prevMidi === null ? 0 : c.lead.midi - prevMidi;
      desired = prevMidi === null ? CENTER_LANE : contourLane(prevLane, diff, Math.abs(diff) >= 5);
    } else if (c.kind === 'kick') {
      desired = leadBars.has(barOf(tl, c.time)) ? oppositeLane(prevLane) : CENTER_LANE + (kickToggle++ % 2);
    } else {
      desired = oppositeLane(prevLane);
    }

    const lane = lanes.nearestFree(desired, c.time);
    if (lane < 0) continue;

    let dur = 0;
    if (c.kind === 'lead' && c.lead && c.lead.eighths >= cfg.holdMin) {
      dur = c.lead.dur - tl.spb * 0.25;
    }

    notes.push({ time: c.time, lane, dur });
    lanes.place(lane, c.time, dur);
    lastPlaced = c.time;
    if (c.kind === 'lead' && c.lead) {
      prevLane = lane;
      prevMidi = c.lead.midi;
    }
  }

  addFlicks(notes, tl.spb, difficulty === 'easy');
  return { difficulty, level: levelOf(notes, difficulty), notes };
}

function barOf(tl: Timeline, t: number): number {
  return Math.floor(t / tl.barDur + 1e-6);
}

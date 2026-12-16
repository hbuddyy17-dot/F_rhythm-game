// Timeline(음악 이벤트)에서 난이도별 채보를 자동으로 만든다.
//  - 멜로디의 음높이 윤곽을 따라 레인을 배치 (음이 올라가면 오른쪽, 내려가면 왼쪽)
//  - 멜로디가 쉬는 자리는 실제로 들리는 드럼·베이스·반주로 채운다 (난이도가 높을수록 촘촘하게)
//  - 길게 끄는 음은 롱노트
//  - 동시에 누르는 손가락은 롱노트를 포함해 최대 2개 (롱노트를 누르는 동안에는 동시치기 없음)
//  - 같은 레인에서 노트가 겹치거나 롱노트 끝에 바로 붙지 않게 한다
// 직접 손으로 짠 채보(JSON 등)를 쓰고 싶으면 같은 Chart 형식만 맞추면 된다.

import type { LeadNote, Timeline } from '../songs/timeline';
import { addFlicks, CENTER_LANE, contourLane, enforcePlayable, LaneAllocator, oppositeLane } from './lanes';
import { LANE_COUNT, levelOf, type Chart, type ChartNote, type Difficulty } from './types';

type Kind = 'lead' | 'kick' | 'snare' | 'tom' | 'hat' | 'bass' | 'arp';

interface Candidate {
  time: number;
  kind: Kind;
  /** 낮을수록 중요 (같은 순간에 여러 소리가 있으면 이걸로 고른다) */
  prio: number;
  /** 박 안의 위치 (0 = 정박, 0.5 = 8분 엇박 …) */
  frac: number;
  lead?: LeadNote;
  midi?: number;
}

interface Config {
  /** 멜로디 음 사이 최소 간격(박) */
  leadGap: number;
  /** 이 길이(박) 이상인 멜로디 음은 롱노트 */
  holdBeats: number;
  /** 멜로디 말고 채워 넣는 노트: 이 우선순위까지만 */
  fillPrio: number;
  /** 채워 넣는 노트의 앞뒤 최소 간격(박) */
  fillGap: number;
  /** 멜로디가 있는 마디에도 채울지 */
  fillInLead: boolean;
  /** 동시치기: 멜로디와 같은 순간에 킥/스네어가 있으면 */
  chords: 'none' | 'backbeat' | 'all';
  /** 롱노트를 누르는 동안 다른 손으로 칠 노트를 허용 */
  tapsDuringHold: boolean;
}

const CONFIGS: Record<Difficulty, Config> = {
  easy: { leadGap: 0.95, holdBeats: 2, fillPrio: 3, fillGap: 0.95, fillInLead: true, chords: 'none', tapsDuringHold: false },
  normal: { leadGap: 0.45, holdBeats: 2, fillPrio: 4, fillGap: 0.45, fillInLead: true, chords: 'backbeat', tapsDuringHold: true },
  hard: { leadGap: 0, holdBeats: 1.5, fillPrio: 5, fillGap: 0.24, fillInLead: true, chords: 'all', tapsDuringHold: true },
};

const SAME = 0.006;
/** 롱노트 끝과 같은 레인 다음 노트 사이 최소 간격(초) */
const AFTER_HOLD = 0.14;
/** 채워 넣는 노트끼리의 최소 간격(초): 빠른 곡에서 16분을 전부 채우지 않게 */
const FILL_MIN_SEC = 0.125;

export function generateChart(tl: Timeline, difficulty: Difficulty): Chart {
  const cfg = CONFIGS[difficulty];
  const spb = tl.spb;
  const fracOf = (t: number) => {
    const b = t / spb;
    return Math.round((b - Math.floor(b + 1e-6)) * 12) / 12;
  };
  const cands: Candidate[] = [];

  for (const n of tl.lead) cands.push({ time: n.time, kind: 'lead', prio: 0, frac: fracOf(n.time), lead: n, midi: n.midi });
  for (const d of tl.drums) {
    let kind: Kind;
    let prio: number;
    if (d.kind === 'kick') [kind, prio] = ['kick', 1];
    else if (d.kind === 'snare') [kind, prio] = ['snare', 1];
    else if (d.kind === 'perc' && (d.perc === 'tomL' || d.perc === 'tomH' || d.perc === 'clap')) [kind, prio] = ['tom', 2];
    else if (d.kind === 'hat' && (d.open || !d.soft)) [kind, prio] = ['hat', 4];
    else [kind, prio] = ['hat', 5];
    cands.push({ time: d.time, kind, prio, frac: fracOf(d.time) });
  }
  for (const b of tl.bass) cands.push({ time: b.time, kind: 'bass', prio: 3, frac: fracOf(b.time), midi: b.midis[0] });
  for (const a of tl.arp) cands.push({ time: a.time, kind: 'arp', prio: 5, frac: fracOf(a.time), midi: a.midis[0] });
  cands.sort((a, b) => a.time - b.time || a.prio - b.prio);

  // 같은 순간끼리 묶기
  const groups: Candidate[][] = [];
  for (const c of cands) {
    const g = groups[groups.length - 1];
    if (g && Math.abs(g[0].time - c.time) < SAME) g.push(c);
    else groups.push([c]);
  }

  const leadBars = new Set(tl.lead.map((n) => n.bar));
  const leadTimes = tl.lead.map((n) => n.time);
  const nextLeadAfter = (t: number) => {
    for (const lt of leadTimes) if (lt > t + SAME) return lt;
    return Infinity;
  };

  const notes: ChartNote[] = [];
  const lanes = new LaneAllocator();
  let prevLeadLane = CENTER_LANE;
  let prevMidi: number | null = null;
  let lastPlaced = -Infinity;
  let lastLead = -Infinity;
  let fillToggle = 0;
  /** 진행 중인 롱노트 (최대 1개) */
  let hold: { lane: number; end: number } | null = null;

  for (const g of groups) {
    const t = g[0].time;
    if (hold && t > hold.end + 0.05) hold = null;
    const lead = g.find((c) => c.kind === 'lead');
    const holding = hold !== null;

    // 1) 멜로디
    let placedLead = false;
    if (lead?.lead && t - lastLead >= cfg.leadGap * spb - 1e-3 && (!holding || cfg.tapsDuringHold) && t - lastPlaced >= 0.085) {
      const diff = prevMidi === null ? 0 : lead.lead.midi - prevMidi;
      let desired = prevMidi === null ? CENTER_LANE : contourLane(prevLeadLane, diff, Math.abs(diff) >= 5);
      if (hold) desired = awayFrom(hold.lane, desired);
      const lane = lanes.nearestFree(desired, t);
      if (lane >= 0) {
        let dur = 0;
        if (!holding && lead.lead.beats >= cfg.holdBeats) {
          dur = Math.max(0, lead.lead.dur - spb * 0.25);
          if (dur < 0.35) dur = 0;
        }
        notes.push({ time: t, lane, dur });
        lanes.place(lane, t, dur > 0 ? dur + AFTER_HOLD : 0);
        if (dur > 0) hold = { lane, end: t + dur };
        prevLeadLane = lane;
        prevMidi = lead.lead.midi;
        lastPlaced = t;
        lastLead = t;
        placedLead = true;
      }
    }

    // 2) 동시치기: 멜로디 + 킥/스네어 (롱노트 중에는 없음 → 손가락 최대 2개)
    if (placedLead && !holding && hold === null && cfg.chords !== 'none') {
      const drum = g.find((c) => c.kind === 'snare' || (cfg.chords === 'all' && (c.kind === 'kick' || c.kind === 'tom')));
      if (drum) {
        const lane = lanes.nearestFree(oppositeLane(prevLeadLane), t);
        if (lane >= 0) {
          notes.push({ time: t, lane, dur: 0 });
          lanes.place(lane, t, 0);
        }
      }
      continue;
    }
    if (placedLead) continue;

    // 3) 멜로디가 없는 자리 채우기
    if (lead && !placedLead && !cfg.fillInLead) continue;
    if (leadBars.has(barOf(tl, t)) && !cfg.fillInLead) continue;
    if (holding && !cfg.tapsDuringHold) continue;
    const fill = g.filter((c) => c.kind !== 'lead' && c.prio <= cfg.fillPrio).sort((a, b) => a.prio - b.prio)[0];
    if (!fill) continue;
    const gap = Math.max(cfg.fillGap * spb, FILL_MIN_SEC) - 1e-3;
    if (t - lastPlaced < gap || nextLeadAfter(t) - t < gap) continue;
    // 쉬운 난이도는 정박 위주, 보통은 8분·셋잇단까지 (16분은 어려움만)
    if (difficulty === 'easy' && fill.frac !== 0) continue;
    if (difficulty === 'normal' && Math.round(fill.frac * 12) % 6 !== 0 && Math.round(fill.frac * 12) % 4 !== 0) continue;

    let desired: number;
    if (fill.kind === 'kick') desired = fillToggle++ % 2 ? CENTER_LANE - 1 : CENTER_LANE;
    else if (fill.kind === 'snare' || fill.kind === 'tom') desired = fillToggle++ % 2 ? CENTER_LANE + 2 : CENTER_LANE + 1;
    else if (fill.kind === 'bass') desired = fill.midi !== undefined ? Math.max(0, Math.min(2, Math.floor((fill.midi - 28) / 7))) : 1;
    else desired = fillToggle++ % 2 ? 0 : LANE_COUNT - 1;
    if (hold) desired = awayFrom(hold.lane, desired);
    const lane = lanes.nearestFree(desired, t);
    if (lane < 0) continue;
    notes.push({ time: t, lane, dur: 0 });
    lanes.place(lane, t, 0);
    lastPlaced = t;
  }

  const playable = enforcePlayable(notes);
  addFlicks(playable, spb, difficulty === 'easy');
  return { difficulty, level: levelOf(playable, difficulty), notes: playable };
}

/** 롱노트를 잡은 손의 반대쪽으로 */
function awayFrom(holdLane: number, desired: number): number {
  const half = LANE_COUNT / 2;
  if (holdLane < half && desired < half) return Math.min(LANE_COUNT - 1, desired + half);
  if (holdLane >= half && desired >= half) return Math.max(0, desired - half);
  return desired;
}

function barOf(tl: Timeline, t: number): number {
  return Math.floor(t / tl.barDur + 1e-6);
}

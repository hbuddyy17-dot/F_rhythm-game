// 분석 결과(온셋·박자) → 난이도별 레인 채보.
//  1) 박자 격자(EASY 4분, NORMAL 8분, HARD 16분) 위의 각 칸에 "여기서 소리가 얼마나 튀는가" 점수를 매기고
//  2) 정박·마디 첫 박에 가산점을 준 뒤
//  3) 점수 높은 칸부터 목표 밀도만큼 고른다
//  4) 소리의 높낮이(스펙트럼 무게중심) 변화를 따라 레인을 배치하고, 길게 울리는 곳은 롱노트로

import { addFlicks, CENTER_LANE, contourLane, LaneAllocator, oppositeLane } from '../chart/lanes';
import { DIFFICULTIES, levelOf, type Chart, type ChartNote, type Difficulty } from '../chart/types';
import type { Features } from './features';

interface Config {
  /** 1박을 몇 칸으로 나눌지 */
  sub: number;
  /** 1박당 목표 노트 수 */
  notesPerBeat: number;
  /** 초당 노트 수 상한 */
  maxNps: number;
  /** 롱노트가 되려면 다음 노트까지 이만큼(박) 비어 있어야 함 */
  holdGapBeats: number;
  chords: boolean;
}

const CONFIGS: Record<Difficulty, Config> = {
  easy: { sub: 1, notesPerBeat: 0.55, maxNps: 1.6, holdGapBeats: 2, chords: false },
  normal: { sub: 2, notesPerBeat: 1.0, maxNps: 3.2, holdGapBeats: 1.5, chords: false },
  hard: { sub: 4, notesPerBeat: 1.6, maxNps: 5.5, holdGapBeats: 1.5, chords: true },
};

const MIN_SCORE = 0.3;

export function autoCharts(f: Features, bpm: number, firstBeat: number): Record<Difficulty, Chart> {
  return Object.fromEntries(DIFFICULTIES.map((d) => [d, autoChart(f, bpm, firstBeat, d)])) as Record<Difficulty, Chart>;
}

export function autoChart(f: Features, bpm: number, firstBeat: number, difficulty: Difficulty): Chart {
  const cfg = CONFIGS[difficulty];
  const spb = 60 / bpm;
  const step = spb / cfg.sub;
  const frameOf = (t: number) => Math.round((t - f.t0) * f.fps);
  const maxAround = (arr: Float32Array, t: number, win: number) => {
    let m = 0;
    const a = Math.max(0, frameOf(t - win));
    const b = Math.min(arr.length - 1, frameOf(t + win));
    for (let i = a; i <= b; i++) if (arr[i] > m) m = arr[i];
    return m;
  };
  const meanAround = (arr: Float32Array, t0: number, t1: number) => {
    const a = Math.max(0, frameOf(t0));
    const b = Math.min(arr.length - 1, frameOf(t1));
    if (b < a) return 0;
    let s = 0;
    for (let i = a; i <= b; i++) s += arr[i];
    return s / (b - a + 1);
  };

  const onsetRef = percentile(f.onset, 0.95) || 1;
  const rmsRef = percentile(f.rms, 0.5) || 1e-6;

  // 1) 격자 칸마다 점수
  interface Cell {
    t: number;
    score: number;
    low: number;
  }
  const cells: Cell[] = [];
  let activeBeats = 0;
  const startIdx = Math.ceil((0.5 - firstBeat) / step);
  for (let g = startIdx; ; g++) {
    const t = firstBeat + g * step;
    if (t > f.duration - 0.5) break;
    const loudEnough = f.rms[frameOf(t)] > rmsRef * 0.15;
    if (!loudEnough) continue;
    const pos = ((g % cfg.sub) + cfg.sub) % cfg.sub;
    if (pos === 0) activeBeats++;
    const s = maxAround(f.onset, t, 0.035) / onsetRef;
    const local = maxAround(f.onset, t, spb * 2) / onsetRef;
    let score = 0.6 * Math.min(s, 2) + 0.4 * (local > 0 ? s / local : 0);
    const beatIdx = Math.round((t - firstBeat) / spb);
    if (pos === 0) score += beatIdx % 4 === 0 ? 0.3 : 0.2;
    else if (pos * 2 === cfg.sub) score += 0.08;
    cells.push({ t, score, low: maxAround(f.low, t, 0.035) });
  }

  // 2) 점수 높은 칸부터 목표 개수만큼
  const nps = Math.min(cfg.maxNps, (cfg.notesPerBeat * bpm) / 60);
  const target = Math.round(nps * activeBeats * spb);
  const picked = [...cells].filter((c) => c.score >= MIN_SCORE).sort((a, b) => b.score - a.score).slice(0, target);
  picked.sort((a, b) => a.t - b.t);

  // 3) 레인 배치 + 롱노트
  const notes: ChartNote[] = [];
  const lanes = new LaneAllocator();
  const centroidOf = (t: number) => Math.log2(Math.max(50, meanAround(f.centroid, t, t + 0.06)));
  const lowRef = percentile(Float32Array.from(picked.map((c) => c.low)), 0.9);
  let prevLane = CENTER_LANE;
  let prevPitch: number | null = null;
  let prevT = -Infinity;
  let holds = 0;

  for (let i = 0; i < picked.length; i++) {
    const c = picked[i];
    const next = picked[i + 1]?.t ?? f.duration;
    const gap = next - c.t;

    let dur = 0;
    if (gap >= cfg.holdGapBeats * spb && holds < picked.length * 0.2) {
      const sustain = meanAround(f.rms, c.t + 0.1, next - 0.1);
      if (sustain >= f.rms[frameOf(c.t)] * 0.6) {
        dur = Math.min(4 * spb, Math.floor((gap - spb * 0.5) / (spb * 0.5)) * spb * 0.5);
        if (dur >= spb) holds++;
        else dur = 0;
      }
    }

    const pitch = centroidOf(c.t);
    let desired: number;
    if (prevPitch === null) desired = CENTER_LANE;
    else {
      const diff = pitch - prevPitch;
      if (Math.abs(diff) < 0.12) {
        // 비슷한 높이: 빠르면 연타 대신 옆 레인으로
        desired = c.t - prevT < spb * 0.75 ? prevLane + (prevLane <= CENTER_LANE ? 1 : -1) : prevLane;
      } else {
        desired = contourLane(prevLane, diff, Math.abs(diff) > 0.6);
      }
    }
    const lane = lanes.nearestFree(desired, c.t);
    if (lane < 0) continue;
    notes.push({ time: c.t, lane, dur });
    lanes.place(lane, c.t, dur);
    prevLane = lane;
    prevPitch = pitch;
    prevT = c.t;

    // HARD: 강한 킥이 정박에 오면 동시치기
    const onBeat = Math.abs((c.t - firstBeat) / spb - Math.round((c.t - firstBeat) / spb)) < 0.01;
    if (cfg.chords && onBeat && c.low >= lowRef && dur === 0) {
      const second = lanes.nearestFree(oppositeLane(lane), c.t);
      if (second >= 0) {
        notes.push({ time: c.t, lane: second, dur: 0 });
        lanes.place(second, c.t, 0);
      }
    }
  }

  addFlicks(notes, spb, difficulty === 'easy');
  return { difficulty, level: levelOf(notes, difficulty), notes };
}

function percentile(arr: Float32Array, q: number): number {
  if (arr.length === 0) return 0;
  const sorted = Float32Array.from(arr).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

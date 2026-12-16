// 분석 결과(온셋·박자) → 난이도별 레인 채보.
//  0) 실제 연주는 템포가 조금씩 흔들리므로 몇 박마다 격자를 실제 박에 다시 맞추고
//  1) 박자 격자(EASY 4분, NORMAL·HARD 8분) 위의 각 칸에 "여기서 소리가 얼마나 튀는가" 점수를 매기고
//  2) 정박·마디 첫 박에 가산점을 준 뒤
//  3) 점수 높은 칸부터 목표 밀도만큼 고른다
//  4) 고른 칸을 실제 소리가 시작되는 순간으로 살짝 당기거나 밀고
//  5) 소리의 높낮이(스펙트럼 무게중심) 변화를 따라 레인을 배치하고, 길게 울리는 곳은 롱노트로
//  6) 손가락 2개로 칠 수 있게 정리

import { addFlicks, CENTER_LANE, contourLane, enforcePlayable, LaneAllocator, oppositeLane } from '../chart/lanes';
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
  easy: { sub: 1, notesPerBeat: 0.6, maxNps: 1.8, holdGapBeats: 2, chords: false },
  normal: { sub: 2, notesPerBeat: 1.1, maxNps: 3.4, holdGapBeats: 1.5, chords: false },
  hard: { sub: 2, notesPerBeat: 1.6, maxNps: 5.5, holdGapBeats: 1.5, chords: true },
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
  const beatTime = makeBeatGrid(f, spb, firstBeat);
  const rmsRef = percentile(f.rms, 0.5) || 1e-6;

  // 1) 격자 칸마다 점수
  interface Cell {
    t: number;
    score: number;
    low: number;
    onBeat: boolean;
  }
  const cells: Cell[] = [];
  let activeBeats = 0;
  const startIdx = Math.ceil((0.5 - firstBeat) / step);
  for (let g = startIdx; ; g++) {
    const beat = Math.floor(g / cfg.sub);
    const t = beatTime(beat) + (beatTime(beat + 1) - beatTime(beat)) * ((g - beat * cfg.sub) / cfg.sub);
    if (t > f.duration - 0.5) break;
    const loudEnough = f.rms[frameOf(t)] > rmsRef * 0.15;
    if (!loudEnough) continue;
    const pos = ((g % cfg.sub) + cfg.sub) % cfg.sub;
    if (pos === 0) activeBeats++;
    const s = maxAround(f.onset, t, 0.035) / onsetRef;
    const local = maxAround(f.onset, t, spb * 2) / onsetRef;
    let score = 0.6 * Math.min(s, 2) + 0.4 * (local > 0 ? s / local : 0);
    const beatIdx = beat;
    if (pos === 0) score += beatIdx % 4 === 0 ? 0.3 : 0.2;
    else if (pos * 2 === cfg.sub) score += 0.08;
    cells.push({ t, score, low: maxAround(f.low, t, 0.035), onBeat: pos === 0 });
  }

  // 2) 점수 높은 칸부터 목표 개수만큼
  const nps = Math.min(cfg.maxNps, (cfg.notesPerBeat * bpm) / 60);
  const target = Math.round(nps * activeBeats * spb);
  const picked = [...cells].filter((c) => c.score >= MIN_SCORE).sort((a, b) => b.score - a.score).slice(0, target);
  picked.sort((a, b) => a.t - b.t);
  // 4) 실제 소리가 시작된 순간으로 맞추기 (±35ms 안의 가장 센 온셋)
  for (const c of picked) {
    let best = c.t;
    let bestV = 0;
    for (let dt = -0.035; dt <= 0.035 + 1e-9; dt += 1 / f.fps) {
      const v = f.onset[frameOf(c.t + dt)] ?? 0;
      if (v > bestV) {
        bestV = v;
        best = c.t + dt;
      }
    }
    if (bestV > onsetRef * 0.25) c.t = best;
  }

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
    const onBeat = c.onBeat;
    if (cfg.chords && onBeat && c.low >= lowRef && dur === 0) {
      const second = lanes.nearestFree(oppositeLane(lane), c.t);
      if (second >= 0) {
        notes.push({ time: c.t, lane: second, dur: 0 });
        lanes.place(second, c.t, 0);
      }
    }
  }

  const playable = enforcePlayable(notes);
  addFlicks(playable, spb, difficulty === 'easy');
  return { difficulty, level: levelOf(playable, difficulty), notes: playable };
}

/**
 * 박 번호 → 실제 박 시각. 사람이 연주한 곡은 템포가 조금씩 흔들려서 고정 격자가 곡 뒤로 갈수록 어긋난다.
 * 8박씩 끊어 ±60ms 안에서 온셋이 가장 잘 맞는 어긋남을 찾고, 이웃 구간과 부드럽게 이어 붙인다.
 */
function makeBeatGrid(f: Features, spb: number, firstBeat: number): (beat: number) => number {
  const SPAN = 8;
  const frameOf = (t: number) => Math.round((t - f.t0) * f.fps);
  const count = Math.ceil((f.duration - firstBeat) / spb / SPAN) + 2;
  const raw: number[] = [];
  for (let k = 0; k < count; k++) {
    let best = 0;
    let bestS = -1;
    for (let off = -0.06; off <= 0.0601; off += 0.005) {
      let s = 0;
      for (let b = k * SPAN; b < (k + 1) * SPAN; b++) {
        const t = firstBeat + b * spb + off;
        s += (f.onset[frameOf(t)] ?? 0) + 0.5 * (f.onset[frameOf(t + spb / 2)] ?? 0);
      }
      // 가운데(0)를 조금 선호해서 조용한 구간이 엉뚱하게 튀지 않게
      s *= 1 - Math.abs(off) * 2;
      if (s > bestS) {
        bestS = s;
        best = off;
      }
    }
    raw.push(best);
  }
  // 이웃 3개 중앙값으로 튀는 값 제거
  const smooth = raw.map((_, k) => {
    const w = [raw[k - 1] ?? raw[k], raw[k], raw[k + 1] ?? raw[k]].sort((a, b) => a - b);
    return w[1];
  });
  return (beat: number) => {
    const x = beat / SPAN - 0.5;
    const k = Math.max(0, Math.min(smooth.length - 1, Math.floor(x)));
    const k2 = Math.min(smooth.length - 1, k + 1);
    const a = Math.max(0, Math.min(1, x - k));
    return firstBeat + beat * spb + smooth[k] * (1 - a) + smooth[k2] * a;
  };
}

function percentile(arr: Float32Array, q: number): number {
  if (arr.length === 0) return 0;
  const sorted = Float32Array.from(arr).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

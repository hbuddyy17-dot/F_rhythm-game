// 채보 생성기들이 공통으로 쓰는 레인 배치 도우미.
// - 롱노트가 진행 중인 레인, 너무 최근에 친 레인은 피한다
// - 같은 순간의 노트(동시치기)는 서로 다른 레인에 놓는다

import { LANE_COUNT, type ChartNote } from './types';

const SIMULTANEOUS = 0.005;

export class LaneAllocator {
  private readonly busyUntil = new Array<number>(LANE_COUNT).fill(-Infinity);
  private readonly lastHit = new Array<number>(LANE_COUNT).fill(-Infinity);
  private groupTime = -Infinity;
  private groupLanes: number[] = [];

  constructor(private readonly minRepeat = 0.09) {}

  /** t 가 직전 노트와 같은 순간이면 true (동시치기 그룹) */
  isSameGroup(t: number): boolean {
    return Math.abs(t - this.groupTime) < SIMULTANEOUS;
  }

  get groupSize(): number {
    return this.groupLanes.length;
  }

  private isFree(lane: number, t: number): boolean {
    const inGroup = this.isSameGroup(t) && this.groupLanes.includes(lane);
    return this.busyUntil[lane] < t - 0.02 && t - this.lastHit[lane] >= this.minRepeat && !inGroup;
  }

  /** desired 에서 가장 가까운 비어 있는 레인, 없으면 -1 */
  nearestFree(desired: number, t: number): number {
    for (let d = 0; d < LANE_COUNT; d++) {
      for (const l of d === 0 ? [desired] : [desired - d, desired + d]) {
        if (l >= 0 && l < LANE_COUNT && this.isFree(l, t)) return l;
      }
    }
    return -1;
  }

  place(lane: number, t: number, dur: number): void {
    if (!this.isSameGroup(t)) {
      this.groupTime = t;
      this.groupLanes = [];
    }
    this.groupLanes.push(lane);
    this.busyUntil[lane] = t + dur;
    this.lastHit[lane] = t;
  }
}

/**
 * 음높이 윤곽 → 레인. direction: +1 올라감, -1 내려감, 0 같음. big: 큰 도약.
 * 끝 레인에서 더 가려고 하면 반대로 튕긴다.
 */
export function contourLane(prevLane: number, direction: number, big: boolean): number {
  if (direction === 0) return prevLane;
  let lane = prevLane + Math.sign(direction) * (big ? 2 : 1);
  if (lane > LANE_COUNT - 1) lane = prevLane === LANE_COUNT - 1 ? LANE_COUNT - 2 : LANE_COUNT - 1;
  if (lane < 0) lane = prevLane === 0 ? 1 : 0;
  return lane;
}

/** 기준 레인의 반대편 바깥 레인 */
export function oppositeLane(lane: number): number {
  return lane < LANE_COUNT / 2 ? LANE_COUNT - 1 - (lane % 2) : lane % 2;
}

/** 가운데 왼쪽 레인 (첫 노트 자리) */
export const CENTER_LANE = Math.floor(LANE_COUNT / 2) - 1;

/**
 * 플릭 정하기: 프레이즈의 마지막 노트(뒤에 충분한 쉼이 있는 노트)를 위로 튕기게 한다.
 * 롱노트는 끝을 튕겨서 마무리. 동시치기 노트, 같은 레인에 바로 다음 노트가 오는 경우는 빼고,
 * 전체의 12% 정도까지만 (너무 많으면 고르게 솎아 낸다).
 */
export function addFlicks(notes: ChartNote[], spb: number, easy: boolean): void {
  const cand: ChartNote[] = [];
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const end = n.time + n.dur;
    if (notes.some((m, k) => k !== i && Math.abs(m.time - n.time) < 0.01)) continue;
    const next = notes.find((m) => m.time > n.time + 0.01);
    const gap = (next?.time ?? Infinity) - end;
    const need = n.dur > 0 ? 0.9 : easy ? 2.5 : 1.4;
    if (gap < spb * need) continue;
    const sameLaneNext = notes.find((m) => m.lane === n.lane && m.time > n.time + 0.01);
    if (sameLaneNext && sameLaneNext.time - end < 0.5) continue;
    cand.push(n);
  }
  const max = Math.max(2, Math.round(notes.length * 0.12));
  const step = Math.max(1, cand.length / max);
  for (let k = 0; k < cand.length; k += step) cand[Math.floor(k)].flick = true;
}

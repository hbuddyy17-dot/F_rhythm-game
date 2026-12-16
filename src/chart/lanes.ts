// 채보 생성기들이 공통으로 쓰는 레인 배치 도우미.
// - 롱노트가 진행 중인 레인, 너무 최근에 친 레인은 피한다
// - 같은 순간의 노트(동시치기)는 서로 다른 레인에 놓는다

import { LANE_COUNT } from './types';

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
  return lane <= 1 ? LANE_COUNT - 1 : 0;
}

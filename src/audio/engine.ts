// AudioContext 하나를 게임 전체에서 공유한다.
// 리듬 게임에서 가장 중요한 것은 "지금 스피커에서 들리는 소리가 곡의 몇 초 지점인가" 이므로,
// AudioClock 이 그 값을 performance.now() 기준 시간과 연결해 준다.

let ctx: AudioContext | null = null;

export function getAudio(): AudioContext {
  if (!ctx) ctx = new AudioContext({ latencyHint: 'interactive' });
  return ctx;
}

/** 모바일 브라우저는 사용자 제스처 안에서 오디오를 깨워야 소리가 난다. */
export async function unlockAudio(): Promise<void> {
  const c = getAudio();
  // 사용자 동작 처리 중에 바로(await 전에) 깨우고 무음을 한 번 재생해야 iOS 에서 소리가 열린다
  const resumed = c.state === 'running' ? Promise.resolve() : c.resume().catch(() => {});
  const buf = c.createBuffer(1, 1, 22050);
  const src = c.createBufferSource();
  src.buffer = buf;
  src.connect(c.destination);
  src.start();
  // 브라우저가 resume 을 붙잡아 두더라도 화면이 멈추지 않게 오래 기다리지 않는다
  await Promise.race([resumed, new Promise((r) => setTimeout(r, 800))]);
}

/**
 * performance.now() 시각(ms) → 그 순간 실제로 "들리고 있는" AudioContext 시각(초).
 * 키 입력 이벤트의 timeStamp 도 performance.now() 기준이라 입력을 정확한 곡 시간으로 바꿀 수 있다.
 */
export class AudioClock {
  private anchorCtx = -1;
  private anchorPerf = 0;

  constructor(private readonly ctx: AudioContext) {}

  heardTimeAt(perfMs: number = performance.now()): number {
    const ts = typeof this.ctx.getOutputTimestamp === 'function' ? this.ctx.getOutputTimestamp() : null;
    if (ts && ts.contextTime && ts.performanceTime && ts.contextTime > 0 && ts.performanceTime > 0) {
      return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
    }
    // 대체 경로: currentTime 이 바뀐 순간을 기준점으로 삼고 출력 지연을 뺀다.
    const now = this.ctx.currentTime;
    if (now !== this.anchorCtx) {
      this.anchorCtx = now;
      this.anchorPerf = performance.now();
    }
    const latency = (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0);
    return this.anchorCtx + (perfMs - this.anchorPerf) / 1000 - latency;
  }
}

/** 타격음: 짧고 단단한 클릭 */
export function playHitSound(volume = 0.35): void {
  const c = getAudio();
  if (c.state !== 'running') return;
  const t = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(1500, t);
  o.frequency.exponentialRampToValueAtTime(600, t + 0.04);
  g.gain.setValueAtTime(volume, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + 0.08);
}

/** 싱크 조절용 메트로놈 클릭을 정확한 시각에 예약 */
export function scheduleClick(when: number, accent: boolean): OscillatorNode {
  const c = getAudio();
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.value = accent ? 1760 : 1320;
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(0.5, when + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.07);
  o.connect(g).connect(c.destination);
  o.start(when);
  o.stop(when + 0.1);
  return o;
}

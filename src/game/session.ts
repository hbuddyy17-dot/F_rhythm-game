// 모드와 상관없는 리듬 게임 엔진: 오디오 재생·싱크, 입력, 판정, 점수, 일시정지, 결과.
// 화면(테마)은 SessionView 로 갈아끼운다. 6레인 모드, 통역사 모드 모두 이 엔진 위에서 돈다.
// → 새 모드를 만들 때는 SessionView 만 새로 만들면 된다.

import { BLUE, font, GREEN, INK, SALMON, WHITE, YELLOW } from '../ui/theme';
import { AudioClock, getAudio, playHitSound } from '../audio/engine';
import type { ChartKind, ChartNote } from '../chart/types';
import type { Settings } from '../storage';
import type { GameSong } from './field';
import { enterFullscreen, fullscreenSupported, isFullscreen, onFullscreenChange } from '../ui/fullscreen';
import { judgeOffset, ScoreKeeper, WINDOWS, type Judgment, type ResultData } from './judge';

const LEAD_IN = 2.2; // 곡 시작 전 여유 시간(초)
const HOLD_RELEASE_GRACE = 0.15; // 롱노트를 끝나기 이만큼 전에 떼도 인정

export interface NoteState {
  index: number;
  lane: number;
  time: number;
  dur: number;
  end: number;
  hold: boolean;
  /** 플릭 (탭이면 위로 튕기는 노트, 롱노트면 끝을 튕겨서 마무리) */
  flick: boolean;
  head: Judgment | null;
  tail: Judgment | null;
  holding: boolean;
  done: boolean;
}

export interface SessionView {
  readonly canvas: HTMLCanvasElement;
  /** 터치/클릭 위치 → 레인 (-1 이면 무시) */
  laneAtPointer(e: PointerEvent): number;
  /** 키 → 레인 (-1 이면 무시) */
  laneForKey(code: string): number;
  draw(now: number): void;
  /** 판정이 날 때마다 호출 (연출용) */
  onJudge?(n: NoteState, j: Judgment, dt: number, tail: boolean): void;
  /** 결과 화면에 덧붙일 한 줄 (예: 협상 결과) */
  resultNote?(): string | undefined;
  destroy(): void;
}

export interface SessionOptions {
  song: GameSong;
  notes: ChartNote[];
  laneCount: number;
  chartKind: ChartKind;
  /** 최고 기록 저장용 ID (모드마다 기록을 따로 두기 위해). 없으면 곡 ID */
  recordId?: string;
  buffer: AudioBuffer;
  settings: Settings;
  /** false 면 판정 범위보다 조금 일찍 누른 입력을 MISS 로 치지 않고 무시한다 */
  earlyMiss?: boolean;
  /** 롱노트를 끝나기 이만큼(초) 전에 떼도 성공으로 친다. 기본 0.15 */
  holdGrace?: number;
  onFinish: (r: ResultData) => void;
  onQuit: () => void;
  onRetry: () => void;
}

export type SessionState = 'playing' | 'paused' | 'countdown' | 'finished';
type InputSource = 'key' | 'touch' | 'auto';

/** 플릭으로 인정하는 위쪽 이동 거리 (CSS px) */
function flickDistance(): number {
  return Math.max(14, Math.min(34, window.innerHeight * 0.03));
}

export class RhythmSession {
  readonly root: HTMLDivElement;
  readonly notes: NoteState[];
  readonly score: ScoreKeeper;
  readonly pressed: boolean[];
  readonly releasedAt: number[];
  lastJudge: { j: Judgment; dt: number; at: number; lane: number } | null = null;
  state: SessionState = 'playing';
  songTime = -LEAD_IN;
  countdownEnd = 0;
  firstActive = 0;

  private view!: SessionView;
  private readonly pauseBtn: HTMLButtonElement;
  private overlay: HTMLDivElement | null = null;
  private offFullscreen: () => void = () => {};
  private readonly ctx = getAudio();
  private readonly clock = new AudioClock(this.ctx);
  private source: AudioBufferSourceNode | null = null;
  private startCtx = 0;
  private readonly endTime: number;
  private readonly autoRelease: number[];
  private readonly pointerLane = new Map<number, number>();
  /** 손가락별 플릭 기준 높이 (가장 아래로 내려갔던 y) */
  private readonly pointerBaseY = new Map<number, number>();
  /** 레인별로 지금 누르고 있는 입력 장치 (터치로 잡은 플릭 롱노트만 튕겨야 끝난다) */
  private readonly heldBy: InputSource[];
  private readonly keyLane = new Map<string, number>();
  private lastFrame = 0;
  private raf = 0;
  private finishTimer = 0;

  constructor(
    container: HTMLElement,
    readonly opts: SessionOptions,
    makeView: (root: HTMLElement, session: RhythmSession) => SessionView,
  ) {
    const { notes, song, laneCount } = opts;
    this.notes = [...notes]
      .sort((a, b) => a.time - b.time)
      .map((n, index) => ({
        index,
        lane: n.lane,
        time: n.time,
        dur: n.dur,
        end: n.time + n.dur,
        hold: n.dur > 0,
        flick: n.flick === true,
        head: null,
        tail: null,
        holding: false,
        done: false,
      }));
    this.score = new ScoreKeeper(this.notes.reduce((s, n) => s + (n.hold ? 2 : 1), 0));
    const lastEnd = this.notes.reduce((m, n) => Math.max(m, n.end), 0);
    // 곡 끝의 긴 무음까지 기다리지 않도록 마지막 노트 후 최대 8초까지만
    this.endTime = Math.max(lastEnd + 1.2, Math.min(song.length, lastEnd + 8));
    this.pressed = new Array<boolean>(laneCount).fill(false);
    this.releasedAt = new Array<number>(laneCount).fill(-1e9);
    this.autoRelease = new Array<number>(laneCount).fill(-Infinity);
    this.heldBy = new Array<InputSource>(laneCount).fill('key');

    this.root = document.createElement('div');
    this.root.className = 'game-root';
    container.replaceChildren(this.root);
    this.view = makeView(this.root, this);
    this.pauseBtn = document.createElement('button');
    this.pauseBtn.className = 'pause-btn';
    this.pauseBtn.setAttribute('aria-label', '일시정지');
    this.pauseBtn.textContent = 'Ⅱ';
    this.pauseBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.pauseBtn.addEventListener('click', () => this.pause());
    this.root.append(this.view.canvas, this.pauseBtn);

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    // PC 에서 Esc 로 전체 화면을 빠져나가면 키 입력이 페이지에 오지 않으니, 그때도 일시정지
    this.offFullscreen = onFullscreenChange(() => {
      if (!isFullscreen()) this.onBlur();
    });
    this.root.addEventListener('pointerdown', this.onPointerDown);
    this.root.addEventListener('pointermove', this.onPointerMove);
    this.root.addEventListener('pointerup', this.onPointerUp);
    this.root.addEventListener('pointercancel', this.onPointerUp);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get settings(): Settings {
    return this.opts.settings;
  }

  get leadIn(): number {
    return LEAD_IN;
  }

  async start(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
    this.source = this.ctx.createBufferSource();
    this.source.buffer = this.opts.buffer;
    this.source.connect(this.ctx.destination);
    this.startCtx = this.ctx.currentTime + LEAD_IN;
    this.source.start(this.startCtx);
    this.songTime = -LEAD_IN;
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.finishTimer);
    try {
      this.source?.stop();
    } catch {
      /* 이미 멈춤 */
    }
    this.source?.disconnect();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.view.destroy();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.offFullscreen();
  }

  // ───────────────────────── 시간 ─────────────────────────

  /** performance.now() 시각 → 곡 시간 */
  private songTimeAt(perfMs: number): number {
    return this.clock.heardTimeAt(perfMs) - this.startCtx - this.opts.settings.offsetMs / 1000;
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    if (this.state === 'playing' || this.state === 'finished') {
      // 오디오 시계는 계단식으로 갱신되므로 부드럽게 보정한다.
      const raw = this.songTimeAt(now);
      const predicted = this.songTime + dt;
      this.songTime = Math.abs(raw - predicted) > 0.05 ? raw : predicted + (raw - predicted) * 0.15;
      this.update(this.songTime);
    } else if (this.state === 'countdown' && now >= this.countdownEnd) {
      this.state = 'playing';
      void this.ctx.resume();
      this.lastFrame = now;
    }
    this.view.draw(now);
  };

  // ───────────────────────── 판정 ─────────────────────────

  private update(t: number): void {
    if (this.opts.settings.autoplay) this.autoplay(t);

    for (let i = this.firstActive; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time > t + WINDOWS.early) break;
      if (n.done) continue;
      if (n.head === null && t - n.time > WINDOWS.good) {
        this.applyJudge(n, 'miss', 0);
        if (n.hold) this.applyJudge(n, 'miss', 0, true);
        n.done = true;
      } else if (n.holding && t >= n.end) {
        if (n.flick && this.heldBy[n.lane] === 'touch') {
          // 끝에서 위로 튕겨야 한다: 판정 범위가 지나도록 안 튕기면 MISS
          if (t - n.end > WINDOWS.good) {
            n.holding = false;
            n.done = true;
            this.applyJudge(n, 'miss', 0, true);
          }
          continue;
        }
        n.holding = false;
        n.done = true;
        this.applyJudge(n, 'perfect', 0, true);
      }
    }
    while (this.firstActive < this.notes.length && this.notes[this.firstActive].done) this.firstActive++;

    if (this.state === 'playing' && t >= this.endTime && this.firstActive >= this.notes.length) {
      this.state = 'finished';
      this.finishTimer = window.setTimeout(() => this.opts.onFinish(this.result()), 1200);
    }
  }

  private autoplay(t: number): void {
    for (let lane = 0; lane < this.pressed.length; lane++) {
      if (this.pressed[lane] && t >= this.autoRelease[lane]) this.release(lane, t, 'auto');
    }
    for (let i = this.firstActive; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time > t) break;
      if (n.head === null) {
        if (this.pressed[n.lane]) this.release(n.lane, n.time, 'auto');
        this.press(n.lane, n.time, 'auto');
        this.autoRelease[n.lane] = n.hold ? n.end + 0.01 : t + 0.07;
      }
    }
  }

  private press(lane: number, t: number, src: InputSource): void {
    if (this.pressed[lane]) return;
    this.pressed[lane] = true;
    this.heldBy[lane] = src;
    if (this.opts.settings.hitSound) playHitSound();

    for (let i = this.firstActive; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time - t > WINDOWS.early) break;
      if (n.lane !== lane || n.head !== null || n.done) continue;
      // 터치로는 플릭 노트를 누르기만 해서는 칠 수 없다 (위로 튕겨야 함)
      if (src === 'touch' && n.flick && !n.hold) continue;
      const dt = t - n.time;
      const j = judgeOffset(dt);
      if (j === null || (j === 'miss' && this.opts.earlyMiss === false)) continue;
      this.applyJudge(n, j, dt);
      if (j === 'miss') {
        if (n.hold) this.applyJudge(n, 'miss', 0, true);
        n.done = true;
      } else if (n.hold) {
        n.holding = true;
      } else {
        n.done = true;
      }
      return;
    }
  }

  private release(lane: number, t: number, src: InputSource): void {
    if (!this.pressed[lane]) return;
    this.pressed[lane] = false;
    this.releasedAt[lane] = performance.now();
    const n = this.holdingIn(lane, t);
    if (!n) return;
    n.holding = false;
    n.done = true;
    // 터치로 잡은 플릭 롱노트는 튕기지 않고 떼면 MISS
    const needFlick = n.flick && src === 'touch' && this.heldBy[lane] === 'touch';
    const ok = !needFlick && t >= n.end - (this.opts.holdGrace ?? HOLD_RELEASE_GRACE);
    this.applyJudge(n, ok ? 'perfect' : 'miss', 0, true);
  }

  private holdingIn(lane: number, t: number): NoteState | null {
    for (let i = this.firstActive; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time > t) break;
      if (n.lane === lane && n.holding) return n;
    }
    return null;
  }

  /**
   * 터치 플릭 (손가락을 아래에서 위로 쓸어 올림). lane = 손가락을 댄 레인, nowLane = 지금 손가락이 있는 레인.
   * 플릭 노트는 누르기만 해서는 안 쳐지고 이 동작으로만 쳐진다.
   */
  private flick(lane: number, nowLane: number, t: number): void {
    // 1) 플릭 롱노트를 잡고 있으면 끝내기
    const h = this.holdingIn(lane, t);
    if (h) {
      if (!h.flick) return;
      h.holding = false;
      h.done = true;
      if (this.opts.settings.hitSound) playHitSound();
      const grace = Math.max(0.25, this.opts.holdGrace ?? HOLD_RELEASE_GRACE);
      this.applyJudge(h, t >= h.end - grace ? 'perfect' : 'miss', 0, true);
      return;
    }
    // 2) 플릭 노트 치기 (댄 레인 먼저, 없으면 손가락이 지나간 레인)
    if (!this.flickTap(lane, t) && nowLane >= 0 && nowLane !== lane) this.flickTap(nowLane, t);
  }

  private flickTap(lane: number, t: number): boolean {
    for (let i = this.firstActive; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time - t > WINDOWS.early) break;
      if (n.lane !== lane || n.head !== null || n.done || !n.flick || n.hold) continue;
      const dt = t - n.time;
      const j = judgeOffset(dt);
      if (j === null || j === 'miss') return false; // 너무 이른 플릭은 무시 (손가락을 정리하는 동작일 수 있음)
      if (this.opts.settings.hitSound) playHitSound();
      this.applyJudge(n, j, dt);
      n.done = true;
      return true;
    }
    return false;
  }

  private applyJudge(n: NoteState, j: Judgment, dt: number, tail = false): void {
    if (tail) n.tail = j;
    else n.head = j;
    this.score.add(j, dt);
    this.lastJudge = { j, dt, at: performance.now(), lane: n.lane };
    this.view.onJudge?.(n, j, dt, tail);
  }

  result(): ResultData {
    const s = this.score;
    return {
      songId: this.opts.recordId ?? this.opts.song.id,
      difficulty: this.opts.chartKind,
      score: s.score(),
      accuracy: s.accuracy(),
      rank: s.rank(),
      maxCombo: s.maxCombo,
      total: s.total,
      counts: { ...s.counts },
      fast: s.fast,
      slow: s.slow,
      avgOffsetMs: s.offsetCount ? Math.round((s.offsetSum / s.offsetCount) * 1000) : 0,
      offsetSamples: s.offsetCount,
      fullCombo: s.counts.miss === 0,
      allPerfect: s.counts.perfect === s.total,
      autoplay: this.opts.settings.autoplay,
      note: this.view.resultNote?.(),
    };
  }

  // ───────────────────────── 입력 ─────────────────────────

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused') this.resume();
      return;
    }
    const lane = this.view.laneForKey(e.code);
    if (lane < 0) return;
    e.preventDefault();
    if (e.repeat || this.state !== 'playing' || this.opts.settings.autoplay) return;
    this.keyLane.set(e.code, lane);
    this.press(lane, this.songTimeAt(e.timeStamp), 'key');
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const lane = this.keyLane.get(e.code);
    if (lane === undefined) return;
    this.keyLane.delete(e.code);
    // 같은 레인의 다른 키를 아직 누르고 있으면 떼지 않음
    if ([...this.keyLane.values()].includes(lane)) return;
    if (this.state === 'playing') this.release(lane, this.songTimeAt(e.timeStamp), 'key');
    else this.pressed[lane] = false;
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (this.state !== 'playing' || this.opts.settings.autoplay) return;
    e.preventDefault();
    const lane = this.view.laneAtPointer(e);
    if (lane < 0) return;
    this.pointerLane.set(e.pointerId, lane);
    this.pointerBaseY.set(e.pointerId, e.clientY);
    this.press(lane, this.songTimeAt(e.timeStamp), 'touch');
  };

  /** 위로 튕김 감지: 가장 아래 지점에서 일정 거리 이상 위로 움직이면 플릭 한 번 */
  private onPointerMove = (e: PointerEvent): void => {
    const lane = this.pointerLane.get(e.pointerId);
    if (lane === undefined || this.state !== 'playing') return;
    const base = this.pointerBaseY.get(e.pointerId) ?? e.clientY;
    if (e.clientY > base) {
      this.pointerBaseY.set(e.pointerId, e.clientY);
      return;
    }
    if (base - e.clientY >= flickDistance()) {
      this.pointerBaseY.set(e.pointerId, e.clientY);
      this.flick(lane, this.view.laneAtPointer(e), this.songTimeAt(e.timeStamp));
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    const lane = this.pointerLane.get(e.pointerId);
    if (lane === undefined) return;
    // 빠르게 쓸어 올려서 이동 이벤트가 거의 없었어도, 뗀 위치가 충분히 위면 플릭으로 친다
    const base = this.pointerBaseY.get(e.pointerId);
    if (this.state === 'playing' && e.type === 'pointerup' && base !== undefined && base - e.clientY >= flickDistance() * 0.8) {
      this.flick(lane, this.view.laneAtPointer(e), this.songTimeAt(e.timeStamp));
    }
    this.pointerLane.delete(e.pointerId);
    this.pointerBaseY.delete(e.pointerId);
    // 같은 레인을 다른 손가락이 아직 누르고 있으면 떼지 않음
    if ([...this.pointerLane.values()].includes(lane)) return;
    if (this.state === 'playing') this.release(lane, this.songTimeAt(e.timeStamp), 'touch');
    else this.pressed[lane] = false;
  };

  private onBlur = (): void => {
    if (this.state === 'playing' && !this.opts.settings.autoplay) this.pause();
  };

  private onVisibility = (): void => {
    if (document.hidden) this.onBlur();
  };

  // ───────────────────────── 일시정지 ─────────────────────────

  pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    void this.ctx.suspend();
    this.showPauseMenu();
  }

  private resume(): void {
    if (this.state !== 'paused') return;
    this.overlay?.remove();
    this.overlay = null;
    // 일시정지 동안 손을 뗀 롱노트는 끝까지 누른 것으로 처리 (정지 중 키 입력을 받을 수 없으므로)
    for (let i = this.firstActive; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.holding && !this.pressed[n.lane]) {
        n.holding = false;
        n.done = true;
        this.applyJudge(n, 'perfect', 0, true);
      }
    }
    this.state = 'countdown';
    this.countdownEnd = performance.now() + 2000;
  }

  private showPauseMenu(): void {
    const ov = document.createElement('div');
    ov.className = 'pause-overlay';
    ov.innerHTML = `<div class="pause-panel" role="menu"><h2>일시정지!</h2></div>`;
    const panel = ov.firstElementChild as HTMLDivElement;
    const items: HTMLButtonElement[] = [];
    const mk = (label: string, fn: () => void) => {
      const b = document.createElement('button');
      b.className = 'menu-item';
      b.setAttribute('role', 'menuitem');
      b.textContent = label;
      b.addEventListener('click', fn);
      b.addEventListener('pointerenter', () => b.focus());
      panel.append(b);
      items.push(b);
      return b;
    };
    mk('계속하기', () => this.resume());
    mk('다시 시작', () => this.opts.onRetry());
    mk('곡 선택으로', () => this.opts.onQuit());
    if (fullscreenSupported() && !isFullscreen()) {
      const fs = mk('전체 화면', () => {
        void enterFullscreen();
        fs.remove();
        items.splice(items.indexOf(fs), 1);
        items[0].focus();
      });
    }
    const help = document.createElement('p');
    help.className = 'menu-help';
    help.textContent = '↑↓ 고르기 · Enter 확인 · Esc 계속';
    panel.append(help);
    // 방향키로 메뉴 고르기
    ov.addEventListener('keydown', (e) => {
      if (e.code !== 'ArrowUp' && e.code !== 'ArrowDown') return;
      e.preventDefault();
      e.stopPropagation();
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = (i + (e.code === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next].focus();
    });
    ov.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.append(ov);
    items[0].focus({ focusVisible: true } as FocusOptions);
    this.overlay = ov;
  }
}

// ───────────────────────── 모드 공용 HUD 조각 ─────────────────────────

export const JUDGE_COLORS: Record<Judgment, string> = {
  perfect: YELLOW,
  great: GREEN,
  good: BLUE,
  miss: SALMON,
};

/** 진한 외곽선이 있는 글자 */
function outlined(g: CanvasRenderingContext2D, str: string, x: number, y: number, w = 6): void {
  g.lineJoin = 'miter';
  g.miterLimit = 2;
  const fill = g.fillStyle;
  g.strokeStyle = INK;
  g.lineWidth = w;
  g.strokeText(str, x, y + w / 2);
  g.strokeText(str, x, y);
  g.fillStyle = fill;
  g.fillText(str, x, y);
}

/** 판정 글자 (PERFECT / FAST·SLOW) */
export function drawJudgeText(g: CanvasRenderingContext2D, s: RhythmSession, now: number, x: number, y: number, missLabel = 'MISS'): void {
  if (!s.lastJudge || now - s.lastJudge.at >= 500) return;
  const { j, dt } = s.lastJudge;
  const p = (now - s.lastJudge.at) / 500;
  const yy = y - 8 * (1 - Math.pow(1 - Math.min(1, p * 4), 3));
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.globalAlpha = 1 - Math.max(0, (p - 0.6) / 0.4);
  g.font = font(900, 36);
  g.fillStyle = JUDGE_COLORS[j];
  outlined(g, j === 'miss' ? missLabel : j.toUpperCase(), x, yy);
  if (j === 'great' || j === 'good') {
    g.font = font(700, 24);
    g.fillStyle = dt < 0 ? BLUE : SALMON;
    outlined(g, dt < 0 ? 'FAST' : 'SLOW', x, yy + 32, 4);
  }
  g.restore();
}

/** 점수 / 정확도 / 오토플레이 표시 */
export function drawScore(g: CanvasRenderingContext2D, s: RhythmSession, x: number, y: number, align: CanvasTextAlign, autoColor: string): void {
  g.save();
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillStyle = WHITE;
  g.font = font(700, 24);
  outlined(g, String(s.score.score()).padStart(7, '0'), x, y, 5);
  g.font = font(500, 24);
  g.fillStyle = YELLOW;
  outlined(g, `${s.score.accuracy().toFixed(2)}%`, x, y + 30, 5);
  if (s.settings.autoplay) {
    g.fillStyle = autoColor;
    outlined(g, '오토', x, y + 58, 5);
  }
  g.restore();
}

/** 일시정지 후 카운트다운 */
export function drawCountdown(g: CanvasRenderingContext2D, s: RhythmSession, now: number, W: number, H: number): void {
  if (s.state !== 'countdown') return;
  const left = Math.ceil((s.countdownEnd - now) / 1000);
  g.save();
  g.fillStyle = 'rgba(61,38,56,0.6)';
  g.fillRect(0, 0, W, H);
  g.fillStyle = YELLOW;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = font(900, 72);
  outlined(g, String(Math.max(1, left)), W / 2, H / 2, 8);
  g.restore();
}

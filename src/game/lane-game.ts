// 4레인 낙하형 노트 모드 (모바일 터치 / PC 키보드 공용).
// 시간은 모두 "곡 시간(초)" 기준이며, 오디오 시계에서 직접 계산하므로 프레임이 끊겨도 싱크가 밀리지 않는다.

import { AudioClock, getAudio, playHitSound } from '../audio/engine';
import { judgeCount } from '../chart/generate';
import { LANE_COUNT, type Chart } from '../chart/types';
import type { Timeline } from '../songs/timeline';
import type { Settings } from '../storage';
import { judgeOffset, ScoreKeeper, WINDOWS, type Judgment, type ResultData } from './judge';

const LEAD_IN = 2.2; // 곡 시작 전 여유 시간(초)
const HOLD_RELEASE_GRACE = 0.15; // 롱노트를 끝나기 이만큼 전에 떼도 인정
export const DEFAULT_KEYS = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
const ALT_KEYS = ['ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'];

interface NoteState {
  lane: number;
  time: number;
  dur: number;
  end: number;
  hold: boolean;
  head: Judgment | null;
  holding: boolean;
  done: boolean;
}

interface HitEffect {
  lane: number;
  born: number;
  j: Judgment;
}

export interface LaneGameOptions {
  timeline: Timeline;
  chart: Chart;
  buffer: AudioBuffer;
  settings: Settings;
  onFinish: (r: ResultData) => void;
  onQuit: () => void;
  onRetry: () => void;
}

export class LaneGame {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly pauseBtn: HTMLButtonElement;
  private overlay: HTMLDivElement | null = null;

  private readonly ctx = getAudio();
  private readonly clock = new AudioClock(this.ctx);
  private source: AudioBufferSourceNode | null = null;
  private startCtx = 0;

  private readonly notes: NoteState[];
  private firstActive = 0;
  private firstVisible = 0;
  private readonly score: ScoreKeeper;
  private readonly endTime: number;

  private readonly pressed = new Array<boolean>(LANE_COUNT).fill(false);
  private readonly releasedAt = new Array<number>(LANE_COUNT).fill(-1);
  private readonly autoRelease = new Array<number>(LANE_COUNT).fill(-Infinity);
  private readonly pointerLane = new Map<number, number>();
  private readonly keyLane = new Map<string, number>();
  private effects: HitEffect[] = [];
  private lastJudge: { j: Judgment; dt: number; at: number } | null = null;
  private missFlash = new Array<number>(LANE_COUNT).fill(-1);

  private state: 'playing' | 'paused' | 'countdown' | 'finished' = 'playing';
  private songTime = -LEAD_IN;
  private lastFrame = 0;
  private countdownEnd = 0;
  private raf = 0;
  private finishTimer = 0;

  private W = 0;
  private H = 0;
  private fieldX = 0;
  private fieldW = 0;
  private laneW = 0;
  private judgeY = 0;
  private readonly touchUI = matchMedia('(pointer: coarse)').matches;
  private readonly laneColors: string[];

  constructor(
    private readonly container: HTMLElement,
    private readonly opts: LaneGameOptions,
  ) {
    const { chart, timeline } = opts;
    this.notes = chart.notes.map((n) => ({
      lane: n.lane,
      time: n.time,
      dur: n.dur,
      end: n.time + n.dur,
      hold: n.dur > 0,
      head: null,
      holding: false,
      done: false,
    }));
    this.score = new ScoreKeeper(judgeCount(chart));
    const lastEnd = this.notes.reduce((m, n) => Math.max(m, n.end), 0);
    this.endTime = Math.max(lastEnd + 1.2, timeline.length);
    const { accent, accent2 } = timeline.song;
    this.laneColors = [accent2, accent, accent, accent2];

    this.root = document.createElement('div');
    this.root.className = 'game-root';
    this.canvas = document.createElement('canvas');
    this.g = this.canvas.getContext('2d')!;
    this.pauseBtn = document.createElement('button');
    this.pauseBtn.className = 'pause-btn';
    this.pauseBtn.setAttribute('aria-label', '일시정지');
    this.pauseBtn.textContent = 'Ⅱ';
    this.pauseBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.pauseBtn.addEventListener('click', () => this.pause());
    this.root.append(this.canvas, this.pauseBtn);
    container.replaceChildren(this.root);

    this.resize();
    window.addEventListener('resize', this.resize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.root.addEventListener('pointerdown', this.onPointerDown);
    this.root.addEventListener('pointerup', this.onPointerUp);
    this.root.addEventListener('pointercancel', this.onPointerUp);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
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
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  // ───────────────────────── 시간 ─────────────────────────

  private get offset(): number {
    return this.opts.settings.offsetMs / 1000;
  }

  /** performance.now() 시각 → 곡 시간 */
  private songTimeAt(perfMs: number): number {
    return this.clock.heardTimeAt(perfMs) - this.startCtx - this.offset;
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
    this.draw(now);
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
        n.holding = false;
        n.done = true;
        this.applyJudge(n, 'perfect', 0, true);
      }
    }
    while (this.firstActive < this.notes.length && this.notes[this.firstActive].done) this.firstActive++;

    if (this.state === 'playing' && t >= this.endTime && this.firstActive >= this.notes.length) {
      this.state = 'finished';
      this.finishTimer = window.setTimeout(() => this.opts.onFinish(this.result()), 900);
    }
  }

  private autoplay(t: number): void {
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      if (this.pressed[lane] && t >= this.autoRelease[lane]) this.release(lane, t);
    }
    for (let i = this.firstActive; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time > t) break;
      if (n.head === null) {
        this.press(n.lane, n.time);
        this.autoRelease[n.lane] = n.hold ? n.end + 0.01 : t + 0.07;
      }
    }
  }

  private press(lane: number, t: number): void {
    if (this.pressed[lane]) return;
    this.pressed[lane] = true;
    if (this.opts.settings.hitSound) playHitSound();

    for (let i = this.firstActive; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time - t > WINDOWS.early) break;
      if (n.lane !== lane || n.head !== null || n.done) continue;
      const dt = t - n.time;
      const j = judgeOffset(dt);
      if (j === null) continue;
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

  private release(lane: number, t: number): void {
    if (!this.pressed[lane]) return;
    this.pressed[lane] = false;
    this.releasedAt[lane] = performance.now();
    for (let i = this.firstActive; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time > t) break;
      if (n.lane === lane && n.holding) {
        n.holding = false;
        n.done = true;
        this.applyJudge(n, t >= n.end - HOLD_RELEASE_GRACE ? 'perfect' : 'miss', 0, true);
        return;
      }
    }
  }

  private applyJudge(n: NoteState, j: Judgment, dt: number, tail = false): void {
    if (!tail) n.head = j;
    this.score.add(j, dt);
    const now = performance.now();
    this.lastJudge = { j, dt, at: now };
    if (j === 'miss') this.missFlash[n.lane] = now;
    else this.effects.push({ lane: n.lane, born: now, j });
  }

  private result(): ResultData {
    const s = this.score;
    return {
      songId: this.opts.timeline.song.id,
      difficulty: this.opts.chart.difficulty,
      score: s.score(),
      accuracy: s.accuracy(),
      rank: s.rank(),
      maxCombo: s.maxCombo,
      total: s.total,
      counts: { ...s.counts },
      fast: s.fast,
      slow: s.slow,
      fullCombo: s.counts.miss === 0,
      allPerfect: s.counts.perfect === s.total,
      autoplay: this.opts.settings.autoplay,
    };
  }

  // ───────────────────────── 입력 ─────────────────────────

  private laneForKey(code: string): number {
    const i = DEFAULT_KEYS.indexOf(code);
    return i >= 0 ? i : ALT_KEYS.indexOf(code);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused') this.resume();
      return;
    }
    const lane = this.laneForKey(e.code);
    if (lane < 0) return;
    e.preventDefault();
    if (e.repeat || this.state !== 'playing' || this.opts.settings.autoplay) return;
    this.keyLane.set(e.code, lane);
    this.press(lane, this.songTimeAt(e.timeStamp));
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const lane = this.keyLane.get(e.code);
    if (lane === undefined) return;
    this.keyLane.delete(e.code);
    if (this.state === 'playing') this.release(lane, this.songTimeAt(e.timeStamp));
    else this.pressed[lane] = false;
  };

  private laneAtX(clientX: number): number {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left - this.fieldX;
    return Math.max(0, Math.min(LANE_COUNT - 1, Math.floor(x / this.laneW)));
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.state !== 'playing' || this.opts.settings.autoplay) return;
    e.preventDefault();
    const lane = this.laneAtX(e.clientX);
    this.pointerLane.set(e.pointerId, lane);
    this.press(lane, this.songTimeAt(e.timeStamp));
  };

  private onPointerUp = (e: PointerEvent): void => {
    const lane = this.pointerLane.get(e.pointerId);
    if (lane === undefined) return;
    this.pointerLane.delete(e.pointerId);
    // 같은 레인을 다른 손가락이 아직 누르고 있으면 떼지 않음
    if ([...this.pointerLane.values()].includes(lane)) return;
    if (this.state === 'playing') this.release(lane, this.songTimeAt(e.timeStamp));
    else this.pressed[lane] = false;
  };

  private onBlur = (): void => {
    if (this.state === 'playing' && !this.opts.settings.autoplay) this.pause();
  };

  private onVisibility = (): void => {
    if (document.hidden) this.onBlur();
  };

  // ───────────────────────── 일시정지 ─────────────────────────

  private pause(): void {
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
    ov.innerHTML = `<div class="pause-panel"><h2>일시정지</h2></div>`;
    const panel = ov.firstElementChild as HTMLDivElement;
    const mk = (label: string, cls: string, fn: () => void) => {
      const b = document.createElement('button');
      b.className = `btn ${cls}`;
      b.textContent = label;
      b.addEventListener('click', fn);
      panel.append(b);
      return b;
    };
    mk('계속하기', 'primary', () => this.resume()).focus();
    mk('다시 시작', '', () => this.opts.onRetry());
    mk('곡 선택으로', '', () => this.opts.onQuit());
    ov.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.append(ov);
    this.overlay = ov;
  }

  // ───────────────────────── 렌더링 ─────────────────────────

  private resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = this.container.clientWidth || window.innerWidth;
    this.H = this.container.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    this.canvas.style.width = `${this.W}px`;
    this.canvas.style.height = `${this.H}px`;
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.fieldW = Math.min(this.W, 480, this.H * 0.62);
    this.fieldX = (this.W - this.fieldW) / 2;
    this.laneW = this.fieldW / LANE_COUNT;
    this.judgeY = this.H * (this.touchUI ? 0.82 : 0.85);
  };

  private draw(now: number): void {
    const g = this.g;
    const { W, H, fieldX, fieldW, laneW, judgeY } = this;
    const t = this.songTime;
    const { spb, song } = this.opts.timeline;
    const pxPerSec = (judgeY * this.opts.settings.speed) / 4;

    // 박자에 맞춰 숨쉬는 배경
    const beat = t / spb;
    const frac = beat - Math.floor(beat);
    const downbeat = Math.floor(beat) % 4 === 0;
    const pulse = t >= 0 && t < this.opts.timeline.length ? Math.exp(-frac * 5) * (downbeat ? 1 : 0.55) : 0;

    g.fillStyle = '#07070f';
    g.fillRect(0, 0, W, H);
    const glow = g.createRadialGradient(W / 2, judgeY, 0, W / 2, judgeY, Math.max(W, H) * 0.9);
    glow.addColorStop(0, withAlpha(song.accent, 0.16 + 0.18 * pulse));
    glow.addColorStop(1, 'rgba(7,7,15,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);

    // 플레이필드
    g.fillStyle = 'rgba(3,3,10,0.78)';
    g.fillRect(fieldX, 0, fieldW, H);
    for (let l = 0; l <= LANE_COUNT; l++) {
      const x = fieldX + l * laneW;
      g.fillStyle = l === 0 || l === LANE_COUNT ? withAlpha(song.accent, 0.35 + 0.4 * pulse) : 'rgba(255,255,255,0.07)';
      g.fillRect(x - 1, 0, 2, H);
    }

    // 누르고 있는 레인의 빛줄기
    for (let l = 0; l < LANE_COUNT; l++) {
      const fade = this.pressed[l] ? 1 : Math.max(0, 1 - (now - this.releasedAt[l]) / 160);
      if (fade > 0) {
        const grd = g.createLinearGradient(0, judgeY, 0, judgeY - H * 0.45);
        grd.addColorStop(0, withAlpha(this.laneColors[l], 0.35 * fade));
        grd.addColorStop(1, withAlpha(this.laneColors[l], 0));
        g.fillStyle = grd;
        g.fillRect(fieldX + l * laneW, judgeY - H * 0.45, laneW, H * 0.45);
      }
      const miss = Math.max(0, 1 - (now - this.missFlash[l]) / 250);
      if (miss > 0 && this.missFlash[l] >= 0) {
        g.fillStyle = `rgba(255,60,80,${0.18 * miss})`;
        g.fillRect(fieldX + l * laneW, 0, laneW, H);
      }
    }

    // 판정선
    g.save();
    g.shadowColor = song.accent;
    g.shadowBlur = 12 + 14 * pulse;
    g.fillStyle = '#fff';
    g.fillRect(fieldX, judgeY - 2, fieldW, 4);
    g.restore();
    for (let l = 0; l < LANE_COUNT; l++) {
      g.fillStyle = this.pressed[l] ? withAlpha(this.laneColors[l], 0.55) : 'rgba(255,255,255,0.06)';
      roundRect(g, fieldX + l * laneW + 4, judgeY + 8, laneW - 8, Math.min(48, H - judgeY - 16), 10);
      g.fill();
    }

    // 노트
    const noteH = Math.max(14, Math.min(26, laneW * 0.22));
    // 놓친 노트는 화면 밖으로 떨어질 때까지 그려야 하므로 판정 포인터와 별도로 관리
    while (this.firstVisible < this.firstActive) {
      const n = this.notes[this.firstVisible];
      if (n.head === 'miss' && judgeY - (n.end - t) * pxPerSec < H + noteH) break;
      this.firstVisible++;
    }
    for (let i = this.firstVisible; i < this.notes.length; i++) {
      const n = this.notes[i];
      const headY = judgeY - (n.time - t) * pxPerSec;
      if (headY < -noteH * 2) break;
      if (n.done && n.head !== 'miss') continue;
      const x = fieldX + n.lane * laneW + 5;
      const w = laneW - 10;
      const missed = n.head === 'miss';
      const color = missed ? '#555a66' : this.laneColors[n.lane];

      if (n.hold) {
        const tailY = judgeY - (n.end - t) * pxPerSec;
        const bodyBottom = n.holding ? judgeY : headY;
        if (bodyBottom > tailY) {
          const body = g.createLinearGradient(0, bodyBottom, 0, tailY);
          body.addColorStop(0, withAlpha(color, n.holding ? 0.75 : 0.5));
          body.addColorStop(1, withAlpha(color, 0.2));
          g.fillStyle = body;
          g.fillRect(x + w * 0.18, tailY, w * 0.64, bodyBottom - tailY);
          g.fillStyle = withAlpha(color, 0.9);
          roundRect(g, x + w * 0.12, tailY - 4, w * 0.76, 8, 4);
          g.fill();
        }
        this.drawNote(x, (n.holding ? judgeY : headY) - noteH / 2, w, noteH, color, missed ? 0.5 : 1);
      } else {
        this.drawNote(x, headY - noteH / 2, w, noteH, color, missed ? 0.5 : 1);
      }
    }

    // 타격 이펙트
    this.effects = this.effects.filter((e) => now - e.born < 380);
    for (const e of this.effects) {
      const p = (now - e.born) / 380;
      const cx = fieldX + (e.lane + 0.5) * laneW;
      const col = e.j === 'perfect' ? '#ffffff' : e.j === 'great' ? this.laneColors[e.lane] : '#9aa3b5';
      g.strokeStyle = withAlpha(col, 1 - p);
      g.lineWidth = 3 * (1 - p) + 1;
      g.beginPath();
      g.arc(cx, judgeY, laneW * (0.25 + 0.45 * easeOut(p)), 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = withAlpha(col, 0.9 * (1 - p));
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + e.born * 0.01;
        const r = laneW * (0.2 + 0.6 * easeOut(p));
        g.fillRect(cx + Math.cos(a) * r - 2, judgeY + Math.sin(a) * r * 0.6 - 2, 4, 4);
      }
      g.fillStyle = withAlpha(col, 0.25 * (1 - p));
      g.fillRect(fieldX + e.lane * laneW, judgeY - 60 * (1 - p), laneW, 60 * (1 - p));
    }

    this.drawHud(now, t);
  }

  private drawNote(x: number, y: number, w: number, h: number, color: string, alpha: number): void {
    const g = this.g;
    g.save();
    g.globalAlpha = alpha;
    g.shadowColor = color;
    g.shadowBlur = 10;
    const grd = g.createLinearGradient(0, y, 0, y + h);
    grd.addColorStop(0, '#ffffff');
    grd.addColorStop(0.35, color);
    grd.addColorStop(1, withAlpha(color, 0.75));
    g.fillStyle = grd;
    roundRect(g, x, y, w, h, Math.min(8, h / 2));
    g.fill();
    g.restore();
  }

  private drawHud(now: number, t: number): void {
    const g = this.g;
    const { W, H, fieldX, fieldW, laneW, judgeY } = this;
    const { song, length } = this.opts.timeline;
    const cx = fieldX + fieldW / 2;

    // 진행 바
    const progress = Math.max(0, Math.min(1, t / length));
    g.fillStyle = 'rgba(255,255,255,0.1)';
    g.fillRect(0, 0, W, 4);
    g.fillStyle = song.accent;
    g.fillRect(0, 0, W * progress, 4);

    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.9)';
    g.shadowBlur = 8;
    g.fillStyle = '#fff';
    g.font = '700 26px system-ui, sans-serif';
    g.fillText(String(this.score.score()).padStart(7, '0'), cx, 34);
    g.font = '500 13px system-ui, sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.65)';
    g.fillText(`${this.score.accuracy().toFixed(2)}%`, cx, 58);
    if (this.opts.settings.autoplay) {
      g.fillStyle = song.accent2;
      g.fillText('AUTO PLAY', cx, 78);
    }
    g.restore();

    // 콤보
    const combo = this.score.combo;
    if (combo >= 2) {
      const sinceHit = this.lastJudge ? now - this.lastJudge.at : 999;
      const bump = 1 + 0.15 * Math.max(0, 1 - sinceHit / 120);
      g.save();
      g.translate(cx, H * 0.36);
      g.scale(bump, bump);
      g.fillStyle = 'rgba(255,255,255,0.92)';
      g.font = '800 54px system-ui, sans-serif';
      g.fillText(String(combo), 0, 0);
      g.font = '600 13px system-ui, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fillText('COMBO', 0, 38);
      g.restore();
    }

    // 판정 텍스트
    if (this.lastJudge && now - this.lastJudge.at < 500) {
      const { j, dt } = this.lastJudge;
      const p = (now - this.lastJudge.at) / 500;
      const y = H * 0.5 - 8 * easeOut(Math.min(1, p * 4));
      g.globalAlpha = 1 - Math.max(0, (p - 0.6) / 0.4);
      g.font = '900 30px system-ui, sans-serif';
      g.fillStyle = JUDGE_COLORS[j];
      g.fillText(j.toUpperCase(), cx, y);
      if (j === 'great' || j === 'good') {
        g.font = '700 13px system-ui, sans-serif';
        g.fillStyle = dt < 0 ? '#6fd3ff' : '#ff9d6f';
        g.fillText(dt < 0 ? 'FAST' : 'SLOW', cx, y + 26);
      }
      g.globalAlpha = 1;
    }

    // 시작 안내
    if (t < 0.8) {
      const a = Math.min(1, (0.8 - t) / 0.6);
      g.globalAlpha = a;
      g.font = '800 34px system-ui, sans-serif';
      g.fillStyle = '#fff';
      g.fillText(t < -0.6 ? 'READY' : 'GO!', cx, H * 0.36);
      g.font = '700 18px system-ui, sans-serif';
      for (let l = 0; l < LANE_COUNT; l++) {
        const label = this.touchUI ? 'TAP' : DEFAULT_KEYS[l].replace('Key', '');
        g.fillStyle = withAlpha(this.laneColors[l], 0.95);
        g.fillText(label, fieldX + (l + 0.5) * laneW, judgeY + 32);
      }
      g.globalAlpha = 1;
    }

    if (this.state === 'countdown') {
      const left = Math.ceil((this.countdownEnd - now) / 1000);
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#fff';
      g.font = '900 72px system-ui, sans-serif';
      g.fillText(String(Math.max(1, left)), W / 2, H / 2);
    }

    if (this.state === 'finished') {
      const r = this.result();
      const label = r.allPerfect ? 'ALL PERFECT' : r.fullCombo ? 'FULL COMBO' : 'CLEAR';
      g.font = '900 36px system-ui, sans-serif';
      g.fillStyle = r.fullCombo ? song.accent2 : '#fff';
      g.fillText(label, cx, H * 0.45);
    }
  }
}

const JUDGE_COLORS: Record<Judgment, string> = {
  perfect: '#fff27a',
  great: '#7affc1',
  good: '#8fb6ff',
  miss: '#ff5a6e',
};

function easeOut(p: number): number {
  return 1 - Math.pow(1 - p, 3);
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** '#rrggbb' → 'rgba(r,g,b,a)' */
export function withAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a.toFixed(3)})`;
}

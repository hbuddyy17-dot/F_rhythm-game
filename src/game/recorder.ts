// 탭 녹음: 노래를 들으면서 레인을 누르면 그 타이밍이 그대로 채보가 된다.
//  - 짧게 누르면 탭 노트, 0.3초 이상 누르고 있으면 롱노트
//  - 저장할 때 박자 격자(8분/16분)에 맞춰 정리(스냅)할 수 있다
//  - "기존 노트 유지"를 켜면 여러 번에 나눠 겹쳐 녹음할 수 있다 (예: 1번째엔 왼손, 2번째엔 오른손)

import { AudioClock, getAudio, playHitSound } from '../audio/engine';
import { LANE_COUNT, type ChartNote } from '../chart/types';
import type { Settings } from '../storage';
import { h } from '../ui/dom';
import { laneForKey, Playfield, type GameSong } from './field';

const LEAD_IN = 2;
const HOLD_MIN = 0.3;

export type Snap = 0 | 2 | 4;

export interface RecorderOptions {
  song: GameSong;
  buffer: AudioBuffer;
  existing: ChartNote[];
  settings: Settings;
  onSave: (notes: ChartNote[], thenPlay: boolean) => void;
  onExit: () => void;
}

interface Recorded {
  lane: number;
  time: number;
  end: number | null; // 누르고 있는 중이면 null
}

export class TapRecorder {
  private readonly root = h('div', { class: 'game-root' });
  private readonly field: Playfield;
  private readonly stopBtn: HTMLButtonElement;
  private overlay: HTMLElement | null = null;

  private readonly ctx = getAudio();
  private readonly clock = new AudioClock(this.ctx);
  private source: AudioBufferSourceNode | null = null;
  private startCtx = 0;
  private startPos = 0;

  private state: 'setup' | 'recording' | 'review' = 'setup';
  private songTime = 0;
  private lastFrame = 0;
  private raf = 0;

  private snap: Snap = 4;
  private keepExisting = true;
  private recorded: Recorded[] = [];
  private readonly holding = new Array<Recorded | null>(LANE_COUNT).fill(null);
  private readonly pressed = new Array<boolean>(LANE_COUNT).fill(false);
  private readonly releasedAt = new Array<number>(LANE_COUNT).fill(-1e9);
  private readonly pointerLane = new Map<number, number>();
  private readonly keyLane = new Map<string, number>();

  constructor(
    container: HTMLElement,
    private readonly opts: RecorderOptions,
  ) {
    container.replaceChildren(this.root);
    this.field = new Playfield(this.root, opts.song, opts.settings.speed, 0.6);
    this.stopBtn = h('button', { class: 'pause-btn wide', 'aria-label': '녹음 정지', onClick: () => this.stop() }, '■ 정지');
    this.stopBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.stopBtn.hidden = true;
    this.root.append(this.field.canvas, this.stopBtn);

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.root.addEventListener('pointerdown', this.onPointerDown);
    this.root.addEventListener('pointerup', this.onPointerUp);
    this.root.addEventListener('pointercancel', this.onPointerUp);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());

    this.showSetup();
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.stopAudio();
    this.field.destroy();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }

  // ───────────────────────── 녹음 흐름 ─────────────────────────

  private async begin(): Promise<void> {
    if (this.state === 'recording') return;
    this.overlay?.remove();
    this.overlay = null;
    this.recorded = [];
    if (this.ctx.state !== 'running') await this.ctx.resume();
    this.source = this.ctx.createBufferSource();
    this.source.buffer = this.opts.buffer;
    this.source.connect(this.ctx.destination);
    this.startCtx = this.ctx.currentTime + LEAD_IN;
    this.source.start(this.startCtx, this.startPos);
    this.songTime = this.startPos - LEAD_IN;
    this.state = 'recording';
    this.stopBtn.hidden = false;
  }

  private stop(): void {
    if (this.state !== 'recording') return;
    const t = this.songTime;
    for (let l = 0; l < LANE_COUNT; l++) this.release(l, t);
    this.stopAudio();
    this.state = 'review';
    this.stopBtn.hidden = true;
    this.showReview();
  }

  private stopAudio(): void {
    try {
      this.source?.stop();
    } catch {
      /* 이미 멈춤 */
    }
    this.source?.disconnect();
    this.source = null;
  }

  private songTimeAt(perfMs: number): number {
    return this.clock.heardTimeAt(perfMs) - this.startCtx + this.startPos - this.opts.settings.offsetMs / 1000;
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (this.state === 'recording') {
      const raw = this.songTimeAt(now);
      const predicted = this.songTime + dt;
      this.songTime = Math.abs(raw - predicted) > 0.05 ? raw : predicted + (raw - predicted) * 0.15;
      if (this.songTime >= this.opts.song.length + 0.3) this.stop();
    }
    this.draw(now);
  };

  // ───────────────────────── 입력 ─────────────────────────

  private press(lane: number, t: number): void {
    if (this.pressed[lane]) return;
    this.pressed[lane] = true;
    if (this.opts.settings.hitSound) playHitSound();
    if (t < 0 || t > this.opts.song.length) return;
    const r: Recorded = { lane, time: t, end: null };
    this.recorded.push(r);
    this.holding[lane] = r;
  }

  private release(lane: number, t: number): void {
    if (!this.pressed[lane]) return;
    this.pressed[lane] = false;
    this.releasedAt[lane] = performance.now();
    const r = this.holding[lane];
    if (r) {
      r.end = Math.max(r.time, t);
      this.holding[lane] = null;
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape') {
      e.preventDefault();
      if (this.state === 'recording') this.stop();
      else if (this.state === 'setup') this.opts.onExit();
      return;
    }
    if (this.state === 'setup' && (e.code === 'Enter' || e.code === 'Space') && !e.repeat) {
      e.preventDefault();
      void this.begin();
      return;
    }
    const lane = laneForKey(e.code);
    if (lane < 0 || this.state !== 'recording') return;
    e.preventDefault();
    if (e.repeat) return;
    this.keyLane.set(e.code, lane);
    this.press(lane, this.songTimeAt(e.timeStamp));
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const lane = this.keyLane.get(e.code);
    if (lane === undefined) return;
    this.keyLane.delete(e.code);
    this.release(lane, this.songTimeAt(e.timeStamp));
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (this.state !== 'recording') return;
    e.preventDefault();
    const lane = this.field.laneAtX(e.clientX);
    this.pointerLane.set(e.pointerId, lane);
    this.press(lane, this.songTimeAt(e.timeStamp));
  };

  private onPointerUp = (e: PointerEvent): void => {
    const lane = this.pointerLane.get(e.pointerId);
    if (lane === undefined) return;
    this.pointerLane.delete(e.pointerId);
    if ([...this.pointerLane.values()].includes(lane)) return;
    this.release(lane, this.songTimeAt(e.timeStamp));
  };

  private onBlur = (): void => this.stop();

  // ───────────────────────── 결과 정리 ─────────────────────────

  /** 녹음한 탭 → 채보 노트 (스냅 적용) */
  private newNotes(): ChartNote[] {
    const { bpm, firstBeat } = this.opts.song;
    const grid = this.snap ? 60 / bpm / this.snap : 0;
    const snapT = (t: number) => (grid ? firstBeat + Math.round((t - firstBeat) / grid) * grid : t);
    return this.recorded.map((r) => {
      const time = snapT(r.time);
      const rawDur = (r.end ?? r.time) - r.time;
      let dur = 0;
      if (rawDur >= HOLD_MIN) {
        dur = snapT(r.time + rawDur) - time;
        if (dur < Math.max(grid, 0.2)) dur = 0;
      }
      return { time: Math.max(0, time), lane: r.lane, dur };
    });
  }

  private finalNotes(): ChartNote[] {
    const all = [...(this.keepExisting ? this.opts.existing : []), ...this.newNotes()];
    return cleanNotes(all);
  }

  // ───────────────────────── 오버레이 UI ─────────────────────────

  private showSetup(): void {
    const { song, existing } = this.opts;
    const snapSel = h(
      'select',
      { 'aria-label': '박자 스냅' },
      h('option', { value: '4' }, '16분음표에 맞춤 (추천)'),
      h('option', { value: '2' }, '8분음표에 맞춤'),
      h('option', { value: '0' }, '맞추지 않음 (누른 그대로)'),
    );
    snapSel.value = String(this.snap);
    snapSel.addEventListener('change', () => (this.snap = Number(snapSel.value) as Snap));

    const maxStart = Math.max(0, Math.floor(song.length - 5));
    const startOut = h('output', {}, fmt(this.startPos));
    const startIn = h('input', { type: 'range', min: 0, max: maxStart, step: 1, value: this.startPos, 'aria-label': '시작 위치' });
    startIn.addEventListener('input', () => {
      this.startPos = Number(startIn.value);
      startOut.textContent = fmt(this.startPos);
    });

    const keep = h('input', { type: 'checkbox' });
    keep.checked = this.keepExisting;
    keep.addEventListener('change', () => (this.keepExisting = keep.checked));

    const panel = h(
      'div',
      { class: 'pause-panel rec-panel' },
      h('h2', {}, '탭 녹음'),
      h('p', { class: 'hint left' }, `${song.title} · ${song.bpm} BPM`),
      h(
        'p',
        { class: 'rec-help' },
        this.field.touchUI ? '노래에 맞춰 레인을 터치하세요.' : '노래에 맞춰 D F J K (또는 방향키)를 누르세요.',
        h('br'),
        '0.3초 이상 누르고 있으면 롱노트가 돼요.',
      ),
      h('label', { class: 'rec-row' }, h('span', {}, '박자 맞춤'), snapSel),
      h('label', { class: 'rec-row' }, h('span', {}, '시작 위치'), startIn, startOut),
      existing.length > 0 &&
        h('label', { class: 'rec-row toggle' }, h('span', {}, `기존 노트 ${existing.length}개 유지 (겹쳐 녹음)`), keep),
      h('button', { class: 'btn primary', onClick: () => void this.begin() }, '● 녹음 시작'),
      h('button', { class: 'btn', onClick: () => this.opts.onExit() }, '나가기'),
    );
    this.setOverlay(panel);
  }

  private showReview(): void {
    const added = this.recorded.length;
    const total = this.finalNotes().length;
    const save = (play: boolean) => this.opts.onSave(this.finalNotes(), play);
    const panel = h(
      'div',
      { class: 'pause-panel rec-panel' },
      h('h2', {}, '녹음 완료'),
      h('p', { class: 'rec-help' }, `이번에 ${added}개 녹음 · 채보 전체 ${total}개`),
      h('button', { class: 'btn primary', onClick: () => save(true), disabled: total === 0 }, '저장하고 플레이'),
      h('button', { class: 'btn', onClick: () => save(false), disabled: total === 0 }, '저장'),
      h('button', { class: 'btn', onClick: () => this.showSetup() }, '버리고 다시 녹음'),
      h('button', { class: 'btn', onClick: () => this.opts.onExit() }, '저장하지 않고 나가기'),
    );
    this.setOverlay(panel);
  }

  private setOverlay(panel: HTMLElement): void {
    this.overlay?.remove();
    const ov = h('div', { class: 'pause-overlay' }, panel);
    ov.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.append(ov);
    this.overlay = ov;
    panel.querySelector<HTMLButtonElement>('.btn.primary')?.focus();
  }

  // ───────────────────────── 렌더링 ─────────────────────────

  private draw(now: number): void {
    const f = this.field;
    const g = f.g;
    const t = this.state === 'recording' ? this.songTime : this.startPos - LEAD_IN;
    f.drawStage({ t, now, pressed: this.pressed, releasedAt: this.releasedAt, grid: true });

    const visible = (time: number, end: number) => f.yAt(time, t) > -f.noteH && f.yAt(end, t) < f.H + f.noteH;

    // 기존 노트: 흐리게 (가이드)
    if (this.keepExisting) {
      for (const n of this.opts.existing) {
        if (!visible(n.time, n.time + n.dur)) continue;
        f.drawNote(n.lane, f.yAt(n.time, t), n.dur > 0 ? f.yAt(n.time + n.dur, t) : null, { alpha: 0.3 });
      }
    }
    // 이번에 녹음한 노트: 판정선에서 생겨나 아래로 흘러간다
    for (const r of this.recorded) {
      const end = r.end ?? t;
      if (!visible(r.time, end)) continue;
      const isHold = end - r.time >= HOLD_MIN || r.end === null;
      f.drawNote(r.lane, f.yAt(r.time, t), isHold ? f.yAt(end, t) : null, { active: r.end === null });
    }

    f.drawProgress(t);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const cx = f.fieldX + f.fieldW / 2;
    if (this.state === 'recording') {
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.9)';
      g.shadowBlur = 8;
      g.font = '800 18px system-ui, sans-serif';
      g.fillStyle = Math.floor(now / 500) % 2 ? '#ff4d6d' : '#ff99aa';
      g.fillText(`● REC  ${this.recorded.length}`, cx, 32);
      g.font = '500 13px system-ui, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.fillText(`${fmt(Math.max(0, t))} / ${fmt(this.opts.song.length)}`, cx, 56);
      g.restore();
      if (t < this.startPos + 0.6) {
        g.font = '800 30px system-ui, sans-serif';
        g.fillStyle = '#fff';
        g.fillText(t < this.startPos - 0.5 ? 'READY' : 'GO!', cx, f.H * 0.36);
        f.drawKeyLabels(1);
      }
    }
  }
}

/**
 * 시간순 정렬 + 같은 레인에서 겹치는 노트 정리:
 *  - 거의 같은 시각(60ms 이내)의 중복은 하나만
 *  - 롱노트가 다음 노트를 덮으면 롱노트를 줄이고, 너무 짧아지면 탭 노트로
 */
export function cleanNotes(notes: ChartNote[]): ChartNote[] {
  const sorted = [...notes].sort((a, b) => a.time - b.time || a.lane - b.lane);
  const out: ChartNote[] = [];
  const last = new Array<ChartNote | null>(LANE_COUNT).fill(null);
  for (const n of sorted) {
    const prev = last[n.lane];
    if (prev) {
      if (n.time - prev.time < 0.06) continue;
      if (prev.time + prev.dur > n.time - 0.08) {
        prev.dur = Math.max(0, n.time - 0.08 - prev.time);
        if (prev.dur < 0.15) prev.dur = 0;
      }
    }
    const copy = { ...n };
    out.push(copy);
    last[n.lane] = copy;
  }
  return out;
}

function fmt(sec: number): string {
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

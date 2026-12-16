// 4레인 낙하형 노트 모드의 화면. 판정·입력·싱크는 RhythmSession 이 담당한다.

import { LANE_COUNT, type Chart } from '../chart/types';
import type { Settings } from '../storage';
import { easeOut, laneForKey, Playfield, withAlpha, type GameSong } from './field';
import type { Judgment, ResultData } from './judge';
import { drawCountdown, drawJudgeText, drawScore, RhythmSession, type NoteState, type SessionView } from './session';

export interface ModeOptions {
  song: GameSong;
  chart: Chart;
  buffer: AudioBuffer;
  settings: Settings;
  onFinish: (r: ResultData) => void;
  onQuit: () => void;
  onRetry: () => void;
}

export function createLaneGame(container: HTMLElement, opts: ModeOptions): RhythmSession {
  return new RhythmSession(
    container,
    { ...opts, notes: opts.chart.notes, laneCount: LANE_COUNT, chartKind: opts.chart.difficulty },
    (root, session) => new LaneView(root, session),
  );
}

interface HitEffect {
  lane: number;
  born: number;
  j: Judgment;
}

class LaneView implements SessionView {
  private readonly field: Playfield;
  private effects: HitEffect[] = [];
  private readonly missFlash = new Array<number>(LANE_COUNT).fill(-1);
  private firstVisible = 0;

  constructor(
    root: HTMLElement,
    private readonly s: RhythmSession,
  ) {
    this.field = new Playfield(root, s.opts.song, s.settings.speed);
  }

  get canvas(): HTMLCanvasElement {
    return this.field.canvas;
  }

  laneAtPointer(e: PointerEvent): number {
    return this.field.laneAtX(e.clientX);
  }

  laneForKey(code: string): number {
    return laneForKey(code);
  }

  onJudge(n: NoteState, j: Judgment): void {
    const now = performance.now();
    if (j === 'miss') this.missFlash[n.lane] = now;
    else this.effects.push({ lane: n.lane, born: now, j });
  }

  destroy(): void {
    this.field.destroy();
  }

  draw(now: number): void {
    const { s, field: f } = this;
    const g = f.g;
    const { W, H, laneW, judgeY, noteH, fieldX, fieldW } = f;
    const t = s.songTime;
    const cx = fieldX + fieldW / 2;

    f.drawStage({ t, now, pressed: s.pressed, releasedAt: s.releasedAt, missFlash: this.missFlash });

    // 노트. 놓친 노트는 화면 밖으로 떨어질 때까지 그려야 하므로 판정 포인터와 별도로 관리
    while (this.firstVisible < s.firstActive) {
      const n = s.notes[this.firstVisible];
      if (n.head === 'miss' && f.yAt(n.end, t) < H + noteH) break;
      this.firstVisible++;
    }
    for (let i = this.firstVisible; i < s.notes.length; i++) {
      const n = s.notes[i];
      const headY = f.yAt(n.time, t);
      if (headY < -noteH * 2) break;
      if (n.done && n.head !== 'miss') continue;
      const missed = n.head === 'miss';
      f.drawNote(n.lane, n.holding ? judgeY : headY, n.hold ? f.yAt(n.end, t) : null, {
        color: missed ? '#555a66' : undefined,
        alpha: missed ? 0.5 : 1,
        active: n.holding,
      });
    }

    // 타격 이펙트
    this.effects = this.effects.filter((e) => now - e.born < 380);
    for (const e of this.effects) {
      const p = (now - e.born) / 380;
      const ex = fieldX + (e.lane + 0.5) * laneW;
      const col = e.j === 'perfect' ? '#ffffff' : e.j === 'great' ? f.laneColors[e.lane] : '#9aa3b5';
      g.strokeStyle = withAlpha(col, 1 - p);
      g.lineWidth = 3 * (1 - p) + 1;
      g.beginPath();
      g.arc(ex, judgeY, laneW * (0.25 + 0.45 * easeOut(p)), 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = withAlpha(col, 0.9 * (1 - p));
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + e.born * 0.01;
        const r = laneW * (0.2 + 0.6 * easeOut(p));
        g.fillRect(ex + Math.cos(a) * r - 2, judgeY + Math.sin(a) * r * 0.6 - 2, 4, 4);
      }
      g.fillStyle = withAlpha(col, 0.25 * (1 - p));
      g.fillRect(fieldX + e.lane * laneW, judgeY - 60 * (1 - p), laneW, 60 * (1 - p));
    }

    // HUD
    f.drawProgress(t);
    drawScore(g, s, cx, 34, 'center', s.opts.song.accent2);

    const combo = s.score.combo;
    if (combo >= 2) {
      const sinceHit = s.lastJudge ? now - s.lastJudge.at : 999;
      const bump = 1 + 0.15 * Math.max(0, 1 - sinceHit / 120);
      g.save();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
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

    drawJudgeText(g, s, now, cx, H * 0.5);

    if (t < 0.8) {
      const a = Math.min(1, (0.8 - t) / 0.6);
      g.save();
      g.globalAlpha = a;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '800 34px system-ui, sans-serif';
      g.fillStyle = '#fff';
      g.fillText(t < -0.6 ? 'READY' : 'GO!', cx, H * 0.36);
      g.restore();
      f.drawKeyLabels(a);
    }

    drawCountdown(g, s, now, W, H);

    if (s.state === 'finished') {
      const r = s.result();
      g.save();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '900 36px system-ui, sans-serif';
      g.fillStyle = r.fullCombo ? s.opts.song.accent2 : '#fff';
      g.fillText(r.allPerfect ? 'ALL PERFECT' : r.fullCombo ? 'FULL COMBO' : 'CLEAR', cx, H * 0.45);
      g.restore();
    }
  }
}

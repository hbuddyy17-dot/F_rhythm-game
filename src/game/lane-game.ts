// 6레인 원근 노트 모드의 화면. 판정·입력·싱크는 RhythmSession 이 담당한다.

import { font, INK, WHITE, YELLOW } from '../ui/theme';
import { LANE_COUNT, type Chart } from '../chart/types';
import type { Settings } from '../storage';
import { CheerSquad } from './cheer';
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
  private readonly cheer: CheerSquad;

  constructor(
    root: HTMLElement,
    private readonly s: RhythmSession,
  ) {
    this.field = new Playfield(root, s.opts.song, s.settings.speed);
    this.cheer = new CheerSquad(s.opts.song.id);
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
    this.cheer.onJudge(j === 'miss', this.s.score.combo, now);
  }

  destroy(): void {
    this.field.destroy();
  }

  draw(now: number): void {
    const { s, field: f } = this;
    const g = f.g;
    const { W, H, laneW, judgeY } = f;
    const t = s.songTime;
    const cx = f.cx;

    // 휴대폰을 세로로 돌리면 멈추고 가로로 돌려 달라고 한다
    const portrait = f.touchUI && H > W;
    if (portrait && s.state === 'playing' && !s.settings.autoplay) s.pause();

    f.drawStage({ t, now, pressed: s.pressed, releasedAt: s.releasedAt, missFlash: this.missFlash });

    // 길 양옆의 응원단 (길 바깥 빈 자리 가운데에 선다)
    {
      const footY = H * 0.64;
      const half = f.roadHalfAt(footY);
      const space = cx - half;
      const size = Math.min(H * 0.24, space * 1.1);
      if (size >= 40) {
        this.cheer.draw(g, W, [space / 2, W - space / 2], footY, size, t / (60 / s.opts.song.bpm), now, s.state === 'playing');
      }
    }

    // 노트. 놓친 노트는 판정선 아래로 사라질 때까지 그려야 하므로 판정 포인터와 별도로 관리
    while (this.firstVisible < s.firstActive) {
      const n = s.notes[this.firstVisible];
      if (n.head === 'miss' && !f.gone(n.end, t)) break;
      this.firstVisible++;
    }
    // 먼 노트부터 그려야 가까운 노트가 위에 덮인다
    let last = this.firstVisible;
    while (last < s.notes.length && !f.beyondTop(s.notes[last].time, t)) last++;
    for (let i = last - 1; i >= this.firstVisible; i--) {
      const n = s.notes[i];
      if (n.done && n.head !== 'miss') continue;
      f.drawNote(n.lane, n.time, n.hold ? n.end : null, t, {
        holding: n.holding,
        flick: n.flick,
        missed: n.head === 'miss',
        alpha: n.head === 'miss' ? 0.55 : 1,
      });
    }

    // 타격 이펙트
    this.effects = this.effects.filter((e) => now - e.born < 380);
    for (const e of this.effects) {
      const p = (now - e.born) / 380;
      const [ex, ey] = f.hitPoint(e.lane);
      const col = e.j === 'perfect' ? '#ffffff' : e.j === 'great' ? f.laneColors[e.lane] : '#9aa3b5';
      g.strokeStyle = withAlpha(col, 1 - p);
      g.lineWidth = 3 * (1 - p) + 1;
      g.beginPath();
      g.ellipse(ex, ey, laneW * (0.3 + 0.45 * easeOut(p)), laneW * (0.12 + 0.2 * easeOut(p)), 0, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = withAlpha(col, 0.9 * (1 - p));
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + e.born * 0.01;
        const r = laneW * (0.2 + 0.6 * easeOut(p));
        g.fillRect(ex + Math.cos(a) * r - 2, ey + Math.sin(a) * r * 0.45 - 2 - 20 * p, 4, 4);
      }
    }

    // HUD: 점수는 왼쪽 위, 콤보는 오른쪽, 판정은 판정선 위 가운데
    f.drawProgress(t);
    drawScore(g, s, 64, 30, 'left', s.opts.song.accent2);

    const combo = s.score.combo;
    if (combo >= 2) {
      const sinceHit = s.lastJudge ? now - s.lastJudge.at : 999;
      const bump = 1 + 0.15 * Math.max(0, 1 - sinceHit / 120);
      const comboX = Math.min(W - 70, f.fieldX + f.fieldW + 10 - Math.max(70, W * 0.08));
      g.save();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.translate(comboX, H * 0.3);
      g.scale(bump, bump);
      g.font = font(700, 12);
      g.fillStyle = YELLOW;
      outlinedText(g, 'COMBO', 0, -34, 4);
      g.font = font(800, 48);
      g.fillStyle = WHITE;
      outlinedText(g, String(combo), 0, 0, 6);
      g.restore();
    }

    drawJudgeText(g, s, now, cx, judgeY - Math.min(H * 0.2, 110));

    if (t < 0.8) {
      const a = Math.min(1, (0.8 - t) / 0.6);
      g.save();
      g.globalAlpha = a;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = font(800, 36);
      g.fillStyle = WHITE;
      outlinedText(g, t < -0.6 ? 'READY' : 'GO!', cx, H * 0.3, 6);
      g.restore();
      f.drawKeyLabels(a);
    }

    drawCountdown(g, s, now, W, H);

    if (portrait) {
      g.save();
      g.fillStyle = 'rgba(36,19,42,0.85)';
      g.fillRect(0, 0, W, H);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = font(700, 24);
      g.fillStyle = WHITE;
      outlinedText(g, '가로로 돌려 주세요', cx, H * 0.2, 5);
      g.restore();
    }

    if (s.state === 'finished') {
      const r = s.result();
      g.save();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = font(900, 36);
      g.fillStyle = r.fullCombo ? YELLOW : WHITE;
      outlinedText(g, r.allPerfect ? 'ALL PERFECT' : r.fullCombo ? 'FULL COMBO' : 'CLEAR', cx, H * 0.4, 6);
      g.restore();
    }
  }
}

/** 진한 외곽선 글자 */
function outlinedText(g: CanvasRenderingContext2D, str: string, x: number, y: number, w: number): void {
  const fill = g.fillStyle;
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.lineWidth = w;
  g.strokeText(str, x, y + w / 3);
  g.strokeText(str, x, y);
  g.fillStyle = fill;
  g.fillText(str, x, y);
}

// 4레인 플레이필드: 화면 배치, 배경/레인/판정선/노트 그리기, 입력 좌표 → 레인.
// 게임(LaneGame)과 탭 녹음(TapRecorder)이 같은 모습·같은 조작을 갖도록 공유한다.

import { LANE_COUNT } from '../chart/types';

export const DEFAULT_KEYS = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
const ALT_KEYS = ['ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'];

export function laneForKey(code: string): number {
  const i = DEFAULT_KEYS.indexOf(code);
  return i >= 0 ? i : ALT_KEYS.indexOf(code);
}

/** 플레이에 필요한 곡 정보 (내장 곡 / 불러온 곡 공통) */
export interface GameSong {
  id: string;
  title: string;
  accent: string;
  accent2: string;
  bpm: number;
  /** 어떤 마디의 첫 박 시각(초) — 배경 박동·격자에 사용 */
  firstBeat: number;
  /** 곡 길이(초) */
  length: number;
}

export interface StageState {
  t: number;
  now: number;
  pressed: boolean[];
  releasedAt: number[];
  missFlash?: number[];
  /** 박자 격자선 표시 (녹음 화면용) */
  grid?: boolean;
}

export class Playfield {
  readonly canvas = document.createElement('canvas');
  readonly g = this.canvas.getContext('2d')!;
  readonly touchUI = matchMedia('(pointer: coarse)').matches;
  readonly laneColors: string[];
  W = 0;
  H = 0;
  fieldX = 0;
  fieldW = 0;
  laneW = 0;
  judgeY = 0;

  constructor(
    private readonly container: HTMLElement,
    readonly song: GameSong,
    private readonly speed: number,
    /** 판정선 높이 (화면 비율). 녹음 화면은 지나간 노트를 보여주려고 더 위에 둔다 */
    private readonly judgeRatio?: number,
  ) {
    this.laneColors = [song.accent2, song.accent, song.accent, song.accent2];
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  destroy(): void {
    window.removeEventListener('resize', this.resize);
  }

  get spb(): number {
    return 60 / this.song.bpm;
  }

  get pxPerSec(): number {
    return (this.judgeY * this.speed) / 4;
  }

  get noteH(): number {
    return Math.max(14, Math.min(26, this.laneW * 0.22));
  }

  /** 곡 시간 → 화면 y */
  yAt(time: number, t: number): number {
    return this.judgeY - (time - t) * this.pxPerSec;
  }

  laneAtX(clientX: number): number {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left - this.fieldX;
    return Math.max(0, Math.min(LANE_COUNT - 1, Math.floor(x / this.laneW)));
  }

  resize = (): void => {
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
    this.judgeY = this.H * (this.judgeRatio ?? (this.touchUI ? 0.82 : 0.85));
  };

  /** 배경, 레인, 눌린 레인 빛, 판정선 */
  drawStage(s: StageState): void {
    const { g, W, H, fieldX, fieldW, laneW, judgeY, song, spb } = this;
    const { t, now } = s;

    // 박자에 맞춰 숨쉬는 배경
    const beat = (t - song.firstBeat) / spb;
    const frac = beat - Math.floor(beat);
    const downbeat = ((Math.floor(beat) % 4) + 4) % 4 === 0;
    const pulse = t >= 0 && t < song.length ? Math.exp(-frac * 5) * (downbeat ? 1 : 0.55) : 0;

    g.fillStyle = '#07070f';
    g.fillRect(0, 0, W, H);
    const glow = g.createRadialGradient(W / 2, judgeY, 0, W / 2, judgeY, Math.max(W, H) * 0.9);
    glow.addColorStop(0, withAlpha(song.accent, 0.16 + 0.18 * pulse));
    glow.addColorStop(1, 'rgba(7,7,15,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);

    g.fillStyle = 'rgba(3,3,10,0.78)';
    g.fillRect(fieldX, 0, fieldW, H);

    if (s.grid) {
      const first = Math.ceil((t - judgeY / this.pxPerSec - song.firstBeat) / spb);
      const last = Math.floor((t + (H - judgeY) / this.pxPerSec - song.firstBeat) / spb) + 1;
      for (let b = first; b <= last; b++) {
        const y = this.yAt(song.firstBeat + b * spb, t);
        const bar = ((b % 4) + 4) % 4 === 0;
        g.fillStyle = bar ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)';
        g.fillRect(fieldX, y - (bar ? 1 : 0.5), fieldW, bar ? 2 : 1);
      }
    }

    for (let l = 0; l <= LANE_COUNT; l++) {
      const x = fieldX + l * laneW;
      g.fillStyle = l === 0 || l === LANE_COUNT ? withAlpha(song.accent, 0.35 + 0.4 * pulse) : 'rgba(255,255,255,0.07)';
      g.fillRect(x - 1, 0, 2, H);
    }

    for (let l = 0; l < LANE_COUNT; l++) {
      const fade = s.pressed[l] ? 1 : Math.max(0, 1 - (now - s.releasedAt[l]) / 160);
      if (fade > 0) {
        const grd = g.createLinearGradient(0, judgeY, 0, judgeY - H * 0.45);
        grd.addColorStop(0, withAlpha(this.laneColors[l], 0.35 * fade));
        grd.addColorStop(1, withAlpha(this.laneColors[l], 0));
        g.fillStyle = grd;
        g.fillRect(fieldX + l * laneW, judgeY - H * 0.45, laneW, H * 0.45);
      }
      const mf = s.missFlash?.[l] ?? -1;
      const miss = Math.max(0, 1 - (now - mf) / 250);
      if (miss > 0 && mf >= 0) {
        g.fillStyle = `rgba(255,60,80,${0.18 * miss})`;
        g.fillRect(fieldX + l * laneW, 0, laneW, H);
      }
    }

    g.save();
    g.shadowColor = song.accent;
    g.shadowBlur = 12 + 14 * pulse;
    g.fillStyle = '#fff';
    g.fillRect(fieldX, judgeY - 2, fieldW, 4);
    g.restore();
    for (let l = 0; l < LANE_COUNT; l++) {
      g.fillStyle = s.pressed[l] ? withAlpha(this.laneColors[l], 0.55) : 'rgba(255,255,255,0.06)';
      roundRect(g, fieldX + l * laneW + 4, judgeY + 8, laneW - 8, Math.min(48, H - judgeY - 16), 10);
      g.fill();
    }
  }

  /**
   * 노트 하나 그리기. tailY 가 있으면 롱노트.
   * headY 는 이미 판정선에 고정된 상태(누르고 있는 중)일 수 있다.
   */
  drawNote(lane: number, headY: number, tailY: number | null, opts: { color?: string; alpha?: number; active?: boolean } = {}): void {
    const { g, laneW, fieldX, noteH } = this;
    const color = opts.color ?? this.laneColors[lane];
    const alpha = opts.alpha ?? 1;
    const x = fieldX + lane * laneW + 5;
    const w = laneW - 10;
    if (tailY !== null && headY > tailY) {
      g.save();
      g.globalAlpha = alpha;
      const body = g.createLinearGradient(0, headY, 0, tailY);
      body.addColorStop(0, withAlpha(color, opts.active ? 0.75 : 0.5));
      body.addColorStop(1, withAlpha(color, 0.2));
      g.fillStyle = body;
      g.fillRect(x + w * 0.18, tailY, w * 0.64, headY - tailY);
      g.fillStyle = withAlpha(color, 0.9);
      roundRect(g, x + w * 0.12, tailY - 4, w * 0.76, 8, 4);
      g.fill();
      g.restore();
    }
    const y = headY - noteH / 2;
    g.save();
    g.globalAlpha = alpha;
    g.shadowColor = color;
    g.shadowBlur = 10;
    const grd = g.createLinearGradient(0, y, 0, y + noteH);
    grd.addColorStop(0, '#ffffff');
    grd.addColorStop(0.35, color);
    grd.addColorStop(1, withAlpha(color, 0.75));
    g.fillStyle = grd;
    roundRect(g, x, y, w, noteH, Math.min(8, noteH / 2));
    g.fill();
    g.restore();
  }

  /** 레인 아래 키 안내 (D F J K / TAP) */
  drawKeyLabels(alpha: number): void {
    const { g, fieldX, laneW, judgeY } = this;
    g.save();
    g.globalAlpha = alpha;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '700 18px system-ui, sans-serif';
    for (let l = 0; l < LANE_COUNT; l++) {
      g.fillStyle = withAlpha(this.laneColors[l], 0.95);
      g.fillText(this.touchUI ? 'TAP' : DEFAULT_KEYS[l].replace('Key', ''), fieldX + (l + 0.5) * laneW, judgeY + 32);
    }
    g.restore();
  }

  drawProgress(t: number): void {
    const { g, W, song } = this;
    const progress = Math.max(0, Math.min(1, t / song.length));
    g.fillStyle = 'rgba(255,255,255,0.1)';
    g.fillRect(0, 0, W, 4);
    g.fillStyle = song.accent;
    g.fillRect(0, 0, W * progress, 4);
  }
}

export function easeOut(p: number): number {
  return 1 - Math.pow(1 - p, 3);
}

export function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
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

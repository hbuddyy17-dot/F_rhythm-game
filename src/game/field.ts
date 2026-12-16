// 6레인 원근 플레이필드: 멀리서 다가오는 길(하이웨이), 판정선, 노트 그리기, 입력 좌표 → 레인.
// 게임(LaneGame)과 탭 녹음(TapRecorder)이 같은 모습·같은 조작을 갖도록 공유한다.
//
// 원근: 판정선에서 "거리" d (0 = 판정선, FAR = 화면 맨 위) 인 점은 s = 1/(1+d) 배로 작아진다.
//  - 화면 y = horizonY + (judgeY - horizonY) * s
//  - 화면 x = 가운데 + (레인 위치 - 0.5) * 판정선 폭 * s
// 노트는 판정선에 가까울수록 커지고 빨라진다.

import { LANE_COUNT } from '../chart/types';
import { BLUE, CREAM, font, GREEN, INK, PLUM, PLUM2, PURPLE, SALMON, WHITE, YELLOW } from '../ui/theme';

export const DEFAULT_KEYS = ['KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'];
const KEY_LABELS = DEFAULT_KEYS.map((k) => k.replace('Key', ''));

export function laneForKey(code: string): number {
  return DEFAULT_KEYS.indexOf(code);
}

/** 화면 맨 위에서의 길 폭 (판정선 폭에 대한 비율) */
const TOP_SCALE = 0.26;
/** 화면 맨 위의 거리 */
const FAR = 1 / TOP_SCALE - 1;
/** 판정선 아래로 그리는 한계 거리 */
const NEAR = -0.6;
/** 노트 색: 탭 / 롱노트 / 플릭 */
export const TAP_COLOR = YELLOW;
export const HOLD_COLOR = GREEN;
export const FLICK_COLOR = '#f27aa0';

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
  /** 박자 격자선을 진하게 (녹음 화면용) */
  grid?: boolean;
}

export interface NoteLook {
  /** 판정선에 붙잡혀 있는 롱노트 */
  holding?: boolean;
  flick?: boolean;
  missed?: boolean;
  alpha?: number;
}

type Pt = [number, number];

export class Playfield {
  readonly canvas = document.createElement('canvas');
  readonly g = this.canvas.getContext('2d')!;
  readonly touchUI = matchMedia('(pointer: coarse)').matches;
  readonly laneColors = [GREEN, BLUE, YELLOW, SALMON, PURPLE, FLICK_COLOR];
  W = 0;
  H = 0;
  /** 판정선에서의 길 왼쪽 끝 x */
  fieldX = 0;
  /** 판정선에서의 길 폭 */
  fieldW = 0;
  /** 판정선에서의 레인 폭 */
  laneW = 0;
  judgeY = 0;
  horizonY = 0;

  constructor(
    private readonly container: HTMLElement,
    readonly song: GameSong,
    private readonly speed: number,
    /** 판정선 높이 (화면 비율). 녹음 화면은 지나간 노트를 보여주려고 더 위에 둔다 */
    private readonly judgeRatio?: number,
  ) {
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  destroy(): void {
    window.removeEventListener('resize', this.resize);
  }

  get spb(): number {
    return 60 / this.song.bpm;
  }

  /** 노트가 화면 맨 위에서 판정선까지 오는 시간(초). 노트 속도 설정 4 → 1.25초 */
  get lead(): number {
    return 5 / this.speed;
  }

  /** 판정선에서의 노트 두께(px) */
  get noteH(): number {
    return Math.max(14, Math.min(32, this.laneW * 0.2));
  }

  get cx(): number {
    return this.W / 2;
  }

  /** 곡 시간 → 거리 d */
  dOf(time: number, t: number): number {
    return ((time - t) / this.lead) * FAR;
  }

  private sOf(d: number): number {
    return 1 / (1 + Math.max(NEAR, d));
  }

  private yOfS(s: number): number {
    return this.horizonY + (this.judgeY - this.horizonY) * s;
  }

  /** 화면 y → s */
  private sOfY(y: number): number {
    return (y - this.horizonY) / (this.judgeY - this.horizonY);
  }

  /** 화면 y 에서 길 폭의 절반 (길 옆 빈 자리 계산용) */
  roadHalfAt(y: number): number {
    return (this.fieldW / 2) * this.sOfY(y);
  }

  /** 레인 경계(0 ~ LANE_COUNT, 소수 가능)의 화면 x */
  private xOf(edge: number, s: number): number {
    return this.cx + (edge / LANE_COUNT - 0.5) * this.fieldW * s;
  }

  /** 곡 시간 → 화면 y (판정선 아래로 지나간 노트도) */
  yAt(time: number, t: number): number {
    return this.yOfS(this.sOf(this.dOf(time, t)));
  }

  /** 아직 화면 위쪽 밖에 있으면 true */
  beyondTop(time: number, t: number): boolean {
    return this.dOf(time, t) > FAR;
  }

  /** 판정선 아래로 충분히 지나가 안 보이면 true */
  gone(time: number, t: number): boolean {
    return this.dOf(time, t) <= NEAR || this.yAt(time, t) > this.H + 40;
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
    // 가로 화면에서는 판정선이 화면 폭의 대부분을 차지하게 (태블릿에서 큼직하게)
    this.fieldW = Math.min(this.W * 0.9, this.H * 2.1);
    this.fieldX = (this.W - this.fieldW) / 2;
    this.laneW = this.fieldW / LANE_COUNT;
    this.judgeY = Math.round(this.H * (this.judgeRatio ?? 0.8));
    // 화면 맨 위(y=0)에서 s = TOP_SCALE 이 되도록 소실점 높이를 정한다
    this.horizonY = (-TOP_SCALE * this.judgeY) / (1 - TOP_SCALE);
  };

  /** 레인 e0~e1, 거리 d0~d1 사이의 사다리꼴 꼭짓점 */
  private quad(e0: number, e1: number, d0: number, d1: number): Pt[] {
    const s0 = this.sOf(d0);
    const s1 = this.sOf(d1);
    return [
      [this.xOf(e0, s0), this.yOfS(s0)],
      [this.xOf(e1, s0), this.yOfS(s0)],
      [this.xOf(e1, s1), this.yOfS(s1)],
      [this.xOf(e0, s1), this.yOfS(s1)],
    ];
  }

  private path(pts: Pt[]): void {
    const { g } = this;
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath();
  }

  private fillPoly(pts: Pt[], color: string, outline = 0): void {
    const { g } = this;
    this.path(pts);
    if (outline) {
      g.lineJoin = 'round';
      g.strokeStyle = INK;
      g.lineWidth = outline;
      g.stroke();
    }
    g.fillStyle = color;
    g.fill();
  }

  /** 배경, 길, 박자선, 눌린 레인 빛, 판정선, 키 패드 */
  drawStage(st: StageState): void {
    const { g, W, H, judgeY, song, spb } = this;
    const { t, now } = st;

    const beat = (t - song.firstBeat) / spb;
    const frac = beat - Math.floor(beat);
    const downbeat = ((Math.floor(beat) % 4) + 4) % 4 === 0;
    const pulse = t >= 0 && t < song.length ? Math.exp(-frac * 5) * (downbeat ? 1 : 0.55) : 0;

    // 배경: 자주색 체크무늬
    g.fillStyle = PLUM;
    g.fillRect(0, 0, W, H);
    g.fillStyle = PLUM2;
    const cell = 24;
    for (let y = 0; y < H; y += cell) for (let x = ((y / cell) % 2) * cell; x < W; x += cell * 2) g.fillRect(x, y, cell, cell);

    // 길: 화면 위에서 아래 끝까지
    const sTop = TOP_SCALE;
    const sBot = this.sOfY(H + 2);
    const road = (pad: number): Pt[] => [
      [this.xOf(0, sTop) - pad, 0],
      [this.xOf(LANE_COUNT, sTop) + pad, 0],
      [this.xOf(LANE_COUNT, sBot) + pad * 2, H + 2],
      [this.xOf(0, sBot) - pad * 2, H + 2],
    ];
    this.fillPoly(road(3), INK);
    this.fillPoly(road(0), '#2f1d31');

    // 박자선: 길 위를 따라 다가온다
    const firstB = Math.floor((t - song.firstBeat) / spb) - 1;
    const lastB = Math.ceil((t + this.lead - song.firstBeat) / spb);
    for (let b = firstB; b <= lastB; b++) {
      const time = song.firstBeat + b * spb;
      const d = this.dOf(time, t);
      if (d > FAR || d < NEAR) continue;
      const bar = ((b % 4) + 4) % 4 === 0;
      const a = (st.grid ? (bar ? 0.22 : 0.09) : bar ? 0.12 : 0.05) * Math.min(1, (FAR - d) / 0.6);
      const s = this.sOf(d);
      g.fillStyle = `rgba(255,250,243,${a.toFixed(3)})`;
      g.fillRect(this.xOf(0, s), this.yOfS(s) - (bar ? 1 : 0.5), this.fieldW * s, bar ? 2 : 1);
    }

    // 레인 경계선
    for (let l = 0; l <= LANE_COUNT; l++) {
      const outer = l === 0 || l === LANE_COUNT;
      g.strokeStyle = outer ? withAlpha(PURPLE, 0.55 + 0.45 * pulse) : 'rgba(255,250,243,0.1)';
      g.lineWidth = outer ? 3 : 1;
      g.beginPath();
      g.moveTo(this.xOf(l, sTop), 0);
      g.lineTo(this.xOf(l, sBot), H + 2);
      g.stroke();
    }

    // 눌린 레인: 판정선에서 위로 번지는 빛 / 놓친 레인: 빨간 번쩍임
    for (let l = 0; l < LANE_COUNT; l++) {
      const fade = st.pressed[l] ? 1 : Math.max(0, 1 - (now - st.releasedAt[l]) / 160);
      if (fade > 0) {
        const pts = this.quad(l, l + 1, 0, FAR * 0.4);
        const grad = g.createLinearGradient(0, judgeY, 0, pts[2][1]);
        grad.addColorStop(0, `rgba(255,250,243,${(0.28 * fade).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(255,250,243,0)');
        this.path(pts);
        g.fillStyle = grad;
        g.fill();
      }
      const mf = st.missFlash?.[l] ?? -1;
      const miss = Math.max(0, 1 - (now - mf) / 250);
      if (miss > 0 && mf >= 0) {
        this.path(this.quad(l, l + 1, NEAR, FAR));
        g.fillStyle = `rgba(228,80,95,${(0.2 * miss).toFixed(3)})`;
        g.fill();
      }
    }

    // 판정선: 진한 테두리 + 분홍 빛 + 흰 줄
    const jx = this.fieldX - 6;
    const jw = this.fieldW + 12;
    g.fillStyle = INK;
    g.fillRect(jx, judgeY - 6, jw, 12);
    g.fillStyle = withAlpha(FLICK_COLOR, 0.65 + 0.35 * pulse);
    g.fillRect(jx + 2, judgeY - 4, jw - 4, 8);
    g.fillStyle = WHITE;
    g.fillRect(jx + 2, judgeY - 1, jw - 4, 2);

    // 키 패드 (판정선 아래)
    const padTop = judgeY + 10;
    const padBot = Math.min(H - 8, padTop + 46);
    if (padBot - padTop >= 14) {
      const s0 = this.sOfY(padTop);
      const s1 = this.sOfY(padBot);
      for (let l = 0; l < LANE_COUNT; l++) {
        const on = st.pressed[l];
        const pts: Pt[] = [
          [this.xOf(l + 0.08, s0), padTop + (on ? 2 : 0)],
          [this.xOf(l + 0.92, s0), padTop + (on ? 2 : 0)],
          [this.xOf(l + 0.92, s1), padBot],
          [this.xOf(l + 0.08, s1), padBot],
        ];
        this.fillPoly(pts, on ? this.laneColors[l] : withAlpha(CREAM, 0.9), 3);
        if (!this.touchUI) {
          g.save();
          g.font = font(700, padBot - padTop >= 30 ? 24 : 12);
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillStyle = INK;
          g.fillText(KEY_LABELS[l], this.xOf(l + 0.5, (s0 + s1) / 2), (padTop + padBot) / 2 + (on ? 2 : 0));
          g.restore();
        }
      }
    }
  }

  /**
   * 노트 하나. end 가 있으면 롱노트(몸통 + 끝), look.flick 이면 플릭(탭: 화살표 노트, 롱노트: 끝을 튕김).
   */
  drawNote(lane: number, time: number, end: number | null, t: number, look: NoteLook = {}): void {
    const { g } = this;
    const unit = this.noteH / (this.judgeY - this.horizonY); // 판정선에서 noteH 픽셀이 되는 거리
    const d0 = look.holding ? 0 : this.dOf(time, t);
    const alpha = (look.alpha ?? 1) * Math.min(1, Math.max(0, (FAR + unit - d0) / (FAR * 0.12)));
    if (alpha <= 0 && end === null) return;
    g.save();
    g.globalAlpha = Math.max(0, alpha);

    const grey = '#6b6478';
    if (end !== null) {
      const dT = Math.min(FAR + unit, this.dOf(end, t));
      if (dT > d0) {
        g.globalAlpha = look.alpha ?? 1;
        const body = this.quad(lane + 0.2, lane + 0.8, Math.max(NEAR, d0), dT);
        this.fillPoly(body, look.missed ? withAlpha(grey, 0.6) : withAlpha(HOLD_COLOR, look.holding ? 0.85 : 0.55), 2);
        // 몸통 가운데 밝은 줄
        this.fillPoly(this.quad(lane + 0.45, lane + 0.55, Math.max(NEAR, d0), dT), look.missed ? grey : withAlpha(WHITE, 0.45));
        // 끝: 플릭이면 분홍 화살표 노트, 아니면 얇은 막대
        if (dT <= FAR) {
          if (look.flick) this.noteBlock(lane, dT, unit, look.missed ? grey : FLICK_COLOR, true);
          else {
            const k = unit * 0.3 * (1 + Math.max(0, dT));
            this.fillPoly(this.quad(lane + 0.12, lane + 0.88, dT - k, dT + k), look.missed ? grey : HOLD_COLOR, 3);
          }
        }
        g.globalAlpha = Math.max(0, alpha);
      }
    }

    const color = look.missed ? grey : end !== null ? HOLD_COLOR : look.flick ? FLICK_COLOR : TAP_COLOR;
    this.noteBlock(lane, d0, unit, color, end === null && look.flick === true);
    g.restore();
  }

  /** 노트 머리 한 칸 (+ 플릭 화살표) */
  private noteBlock(lane: number, d: number, unit: number, color: string, arrow: boolean): void {
    const { g } = this;
    // 멀리 있어도 너무 얇아지지 않게: 화면 두께가 거리 배율 s 에 비례하도록
    const k = unit * (1 + Math.max(0, d));
    const pts = this.quad(lane + 0.05, lane + 0.95, d - k / 2, d + k / 2);
    this.fillPoly(pts, color, 3);
    // 위쪽 밝은 줄
    const hi = this.quad(lane + 0.12, lane + 0.88, d + k * 0.1, d + k * 0.32);
    this.fillPoly(hi, 'rgba(255,255,255,0.55)');
    if (!arrow) return;
    // 위로 튕기라는 화살표 (살짝 위아래로 움직인다)
    const s = this.sOf(d + k / 2);
    const bob = Math.sin(performance.now() / 120) * 2 * s;
    const baseY = this.yOfS(s) - 3 * s + bob;
    const cx = this.xOf(lane + 0.5, s);
    const hw = this.laneW * s * 0.28;
    const ah = Math.max(6, this.noteH * 1.1 * s);
    const tri: Pt[] = [
      [cx - hw, baseY],
      [cx, baseY - ah],
      [cx + hw, baseY],
      [cx + hw * 0.45, baseY],
      [cx + hw * 0.45, baseY + ah * 0.35],
      [cx - hw * 0.45, baseY + ah * 0.35],
      [cx - hw * 0.45, baseY],
    ];
    g.lineJoin = 'round';
    this.fillPoly(tri, WHITE, 3);
  }

  /** 판정선 근처 타격 위치 (이펙트용) */
  hitPoint(lane: number): Pt {
    return [this.fieldX + (lane + 0.5) * this.laneW, this.judgeY];
  }

  /** 시작할 때 레인 위에 띄우는 조작 안내 */
  drawKeyLabels(alpha: number): void {
    const { g, judgeY } = this;
    g.save();
    g.globalAlpha = alpha;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = font(700, 24);
    const y = judgeY - Math.min(70, this.H * 0.12);
    for (let l = 0; l < LANE_COUNT; l++) {
      const label = this.touchUI ? 'TAP' : KEY_LABELS[l];
      const x = this.fieldX + (l + 0.5) * this.laneW;
      g.fillStyle = INK;
      g.fillText(label, x, y + 2);
      g.fillStyle = this.laneColors[l];
      g.fillText(label, x, y);
    }
    g.font = font(700, 12);
    g.fillStyle = WHITE;
    g.fillText(this.touchUI ? '분홍 화살표 노트는 위로 튕기기!' : '분홍 화살표 노트도 키로 치면 돼요', this.cx, y + 24);
    g.restore();
  }

  drawProgress(t: number): void {
    const { g, W, song } = this;
    const progress = Math.max(0, Math.min(1, t / song.length));
    g.fillStyle = 'rgba(255,255,255,0.1)';
    g.fillRect(0, 0, W, 4);
    g.fillStyle = YELLOW;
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

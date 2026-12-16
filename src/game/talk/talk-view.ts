// 통역 모드: 양쪽 화자가 던지는 "말 구슬"을 박자에 맞춰 받아 반대편에 건네준다.
//  - 왼쪽 화자(루모)의 말은 왼손(F), 오른쪽 화자(한별)의 말은 오른손(J). 예외 없음
//  - 포물선에서 구슬의 위치 = 남은 시간. 구슬이 손 고리에 닿는 순간 누르면 된다
//  - 놓치면 구슬이 떨어져 깨지고 자막이 오역(###)으로 바뀌며 신뢰도가 떨어진다
// 그림은 저해상도 픽셀 캔버스(PixelSurface)에 그리고 정수배로 확대한다.

import { judgeCount } from '../../chart/types';
import {
  alienRune,
  blob,
  box,
  checkerTile,
  chunky,
  curve,
  diagonalTile,
  disc,
  dotsTile,
  drawChunky,
  ellipse,
  gridTile,
  mix,
  PixelSurface,
  poly,
  rect,
  ring,
  starPoints,
  starsTile,
  stroke,
  text,
  textWidth,
  waveTile,
  zigzagTile,
} from '../../gfx/pixel';
import { BLUE, CREAM, GREEN, INK, PLUM2, PURPLE, RAINBOW, RED, SALMON, SKIN, WHITE, YELLOW } from '../../ui/theme';
import { easeOut, type GameSong } from '../field';
import type { Judgment } from '../judge';
import type { ModeOptions } from '../lane-game';
import { RhythmSession, type NoteState, type SessionView } from '../session';
import { episodeFor, garble, HUMAN, type AlienLook, type Character, type Episode, type Scene } from './script';
import { toConversation, type Phrase, type TalkNote } from './talk-chart';

const LEFT_KEYS = ['KeyF', 'KeyD', 'KeyS', 'ArrowLeft'];
const RIGHT_KEYS = ['KeyJ', 'KeyK', 'KeyL', 'ArrowRight'];
const PASS_MS = 420;
const SHATTER_MS = 420;
const HAIR = '#5b3a4f';

const JUDGE_STYLE: Record<Judgment, [string, string[]]> = {
  perfect: ['PERFECT', RAINBOW],
  great: ['GREAT', [GREEN]],
  good: ['GOOD', [BLUE]],
  miss: ['오역!', [SALMON]],
};

export function createTalkGame(container: HTMLElement, opts: ModeOptions): RhythmSession {
  const episode = episodeFor(opts.song.id);
  const conv = toConversation(opts.chart.notes, 60 / opts.song.bpm, episode);
  return new RhythmSession(
    container,
    {
      ...opts,
      notes: conv.notes,
      laneCount: 2,
      chartKind: opts.chart.difficulty,
      recordId: `talk:${opts.song.id}`,
      earlyMiss: false,
      // 긴 말은 꼬리 끝이 손에 거의 들어왔으면 떼도 성공
      holdGrace: 0.25,
    },
    (root, session) => new TalkView(root, session, conv.notes, conv.phrases, episode),
  );
}

/** 통역 모드로 바꿨을 때의 노트 수 (곡 선택 화면 표시용) */
export function talkNoteCount(song: GameSong, notes: { time: number; lane: number; dur: number }[]): number {
  const conv = toConversation(notes, 60 / song.bpm, episodeFor(song.id));
  return judgeCount({ difficulty: 'easy', level: 1, notes: conv.notes });
}

interface Pt {
  x: number;
  y: number;
}

interface Layout {
  portrait: boolean;
  speakers: [Pt, Pt];
  throwFrom: [Pt, Pt];
  hands: [Pt, Pt];
  body: Pt;
  deskY: number;
  r: number;
  orbR: number;
  arcH: number;
  groundY: number;
}

type Fx =
  | { kind: 'pass'; idx: number; start: number; from: Pt; to: Pt; speaker: 0 | 1 }
  | { kind: 'fall'; idx: number; start: number; from: Pt; speaker: 0 | 1 };

type OrbStatus = 'hit' | 'miss' | 'holding' | null;

const DEFAULT_LOOK: AlienLook = { body: 'blob', eyes: 2, top: 'antenna' };

/** 하늘 무늬 한 칸 */
function skyTile(sc: Scene): HTMLCanvasElement {
  const [a, b] = sc.sky;
  switch (sc.pattern) {
    case 'wave':
      return waveTile(a, b, 40, 56, 4);
    case 'checker':
      return checkerTile(a, b, 12);
    case 'dots':
      return dotsTile(a, b, 16);
    case 'diagonal':
      return diagonalTile(a, b, 16);
    case 'zigzag':
      return zigzagTile(a, b, 24, 24);
    case 'grid':
      return gridTile(a, b, 16);
    case 'stars':
      return starsTile(a, b, 64);
  }
}

/** 몸 모양별 가로·세로 반지름 (r 에 곱하는 값) */
const BODY_SIZE: Record<AlienLook['body'], [number, number]> = {
  blob: [1, 0.9],
  tall: [0.72, 1.12],
  cube: [0.88, 0.84],
  robot: [0.9, 0.86],
  jelly: [0.95, 0.72],
  cloud: [1.05, 0.75],
  star: [1, 1],
};

/** 눈 개수별 가로 위치 (몸 가로 반지름에 곱하는 값, 오른쪽 통역사 쪽으로 살짝 치우침) */
const EYE_X: Record<1 | 2 | 3, number[]> = {
  1: [0.08],
  2: [-0.28, 0.38],
  3: [-0.4, 0.06, 0.5],
};

/** 밝기 (0 어두움 ~ 1 밝음) */
function lum(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

/** 외곽선과 그림자가 있는 다각형 */
function outlinedPoly(g: CanvasRenderingContext2D, pts: Array<[number, number]>, color: string, shadow: number): void {
  const at = (dx: number, dy: number) => pts.map(([x, y]) => [x + dx, y + dy] as [number, number]);
  if (shadow) poly(g, at(0, shadow + 1), INK);
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) poly(g, at(dx, dy), INK);
  poly(g, pts, color);
}

/** 시드 하나로 0~1 난수 */
function hash01(i: number, salt: number): number {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

class TalkView implements SessionView {
  private readonly surf: PixelSurface;
  private readonly g: CanvasRenderingContext2D;
  private readonly touchUI = matchMedia('(pointer: coarse)').matches;
  private w = 0;
  private h = 0;
  private L!: Layout;
  private readonly flight: number;
  private readonly status: OrbStatus[];
  private fx: Fx[] = [];
  private trust = 50;
  private readonly arrived: [number, number] = [-1e9, -1e9];
  private readonly caughtAt: [number, number] = [-1e9, -1e9];
  private judge: { j: Judgment; dt: number; at: number; lane: number } | null = null;
  private readonly sky: CanvasPattern;
  private readonly skyW: number;
  private readonly floor: CanvasPattern;
  private readonly scene: Scene;
  private readonly alien: Character;

  constructor(
    private readonly root: HTMLElement,
    private readonly s: RhythmSession,
    private readonly talk: TalkNote[],
    private readonly phrases: Phrase[],
    private readonly episode: Episode,
  ) {
    const spb = 60 / s.opts.song.bpm;
    // 구슬이 날아가는 시간: 대략 2박, 노트 속도 설정으로 조절
    const base = Math.min(1.5, Math.max(0.8, spb * 2));
    this.flight = Math.min(3, Math.max(0.45, base * (4 / s.settings.speed)));
    this.status = talk.map(() => null);
    this.surf = new PixelSurface(root);
    this.g = this.surf.g;
    this.scene = episode.scene;
    this.alien = episode.alien;
    const tile = skyTile(this.scene);
    this.skyW = tile.width;
    this.sky = this.g.createPattern(tile, 'repeat')!;
    this.floor = this.g.createPattern(checkerTile(this.scene.floor[0], this.scene.floor[1], 6), 'repeat')!;
    this.layout();
    window.addEventListener('resize', this.onResize);
  }

  /** 0 = 왼쪽 외계인, 1 = 오른쪽 한별 */
  private who(speaker: number): Character {
    return speaker === 0 ? this.alien : HUMAN;
  }

  get canvas(): HTMLCanvasElement {
    return this.surf.canvas;
  }

  destroy(): void {
    window.removeEventListener('resize', this.onResize);
  }

  laneForKey(code: string): number {
    if (LEFT_KEYS.includes(code)) return 0;
    if (RIGHT_KEYS.includes(code)) return 1;
    return -1;
  }

  laneAtPointer(e: PointerEvent): number {
    const rect = this.root.getBoundingClientRect();
    return e.clientX - rect.left < rect.width / 2 ? 0 : 1;
  }

  resultNote(): string {
    return `${this.episode.label} · ${this.episode.title} — ${this.episode.outcomes[this.tier()]} (신뢰도 ${Math.round(this.trust)})`;
  }

  private tier(): number {
    return this.trust >= 75 ? 0 : this.trust >= 45 ? 1 : 2;
  }

  private onResize = (): void => {
    if (this.surf.resize()) this.layout();
  };

  private layout(): void {
    const w = (this.w = this.surf.w);
    const h = (this.h = this.surf.h);
    const portrait = w < h * 0.9;
    const r = Math.round(portrait ? Math.min(w * 0.1, h * 0.055) : Math.min(h * 0.08, w * 0.06));
    const spY = Math.round(portrait ? h * 0.5 : h * 0.54);
    const spX = Math.round(portrait ? w * 0.15 : Math.max(w * 0.13, w / 2 - h * 0.78));
    const handDX = Math.round(portrait ? w * 0.22 : Math.min(w * 0.16, h * 0.27));
    const handY = Math.round(h * (portrait ? 0.74 : 0.72));
    const speakers: [Pt, Pt] = [
      { x: spX, y: spY },
      { x: w - spX, y: spY },
    ];
    this.L = {
      portrait,
      speakers,
      throwFrom: [
        { x: speakers[0].x + r, y: spY - r * 0.2 },
        { x: speakers[1].x - r, y: spY - r * 0.2 },
      ],
      hands: [
        { x: Math.round(w / 2 - handDX), y: handY },
        { x: Math.round(w / 2 + handDX), y: handY },
      ],
      body: { x: Math.round(w / 2), y: Math.round(h * 0.8) },
      deskY: Math.round(h * 0.81),
      r,
      orbR: Math.max(8, Math.round(Math.min(w, h) * 0.038)),
      arcH: h * (portrait ? 0.24 : 0.3),
      groundY: Math.round(h * 0.9),
    };
  }

  // ───────────────────────── 좌표 ─────────────────────────

  /** 공중에 떠 있는 구슬의 위치 (p: 0 던짐 → 1 손에 도착, 1 이후는 계속 떨어짐) */
  private orbAt(speaker: number, p: number): Pt {
    const a = this.L.throwFrom[speaker];
    const b = this.L.hands[speaker];
    const hh = this.L.arcH;
    return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p - hh * 4 * p * (1 - p) };
  }

  private progress(n: TalkNote, t: number): number {
    return (t - (n.time - this.flight)) / this.flight;
  }

  // ───────────────────────── 판정 연출 ─────────────────────────

  onJudge(n: NoteState, j: Judgment, dt: number, tail: boolean): void {
    // 머리에서 이미 놓친 긴 말의 꼬리: 엔진이 꼬리 MISS 도 따로 세지만 연출은 한 번만
    if (tail && n.head === 'miss') return;
    const meta = this.talk[n.index];
    const now = performance.now();
    this.judge = { j, dt, at: now, lane: n.lane };
    this.trust = Math.max(0, Math.min(100, this.trust + (j === 'perfect' ? 2 : j === 'great' ? 1.5 : j === 'good' ? 0.5 : -5)));
    const receiver = meta.speaker === 0 ? 1 : 0;
    const to = { x: this.L.speakers[receiver].x, y: this.L.speakers[receiver].y - this.L.r * 1.3 };

    if (j === 'miss') {
      this.status[n.index] = 'miss';
      // 꾹 누르다 일찍 떼면 손에 있던 구슬이 떨어진다
      const from = tail ? this.L.hands[n.lane] : this.orbAt(meta.speaker, Math.min(1.2, this.progress(meta, this.s.songTime)));
      this.fx.push({ kind: 'fall', idx: n.index, start: now, from, speaker: meta.speaker });
      return;
    }
    this.caughtAt[n.lane] = now;
    if (n.hold && !tail) {
      // 긴 말을 잡았다: 꼬리가 다 들어올 때까지 손에 쥐고 있는다
      this.status[n.index] = 'holding';
      return;
    }
    this.status[n.index] = 'hit';
    this.fx.push({ kind: 'pass', idx: n.index, start: now, from: this.L.hands[n.lane], to, speaker: meta.speaker });
  }

  // ───────────────────────── 그리기 ─────────────────────────

  draw(now: number): void {
    if (this.surf.resize()) this.layout();
    const { L, s } = this;
    const t = s.songTime;
    const song = s.opts.song;
    const spb = 60 / song.bpm;
    const beat = (t - song.firstBeat) / spb;
    const frac = beat - Math.floor(beat);
    const playing = t >= 0 && t < song.length;
    const pulse = playing ? Math.exp(-frac * 6) : 0;
    const mood = (this.trust - 50) / 50;

    this.drawRoom(beat, pulse, now);

    // 화자별 최근 던지기 → 팔 동작
    const throwAmt = [0, 0];
    const flying: number[] = [];
    for (let i = s.firstActive; i < this.talk.length; i++) {
      const n = this.talk[i];
      const launch = n.time - this.flight;
      if (launch > t) break;
      if (s.notes[i].done) continue;
      // 긴 말은 꼬리를 다 뱉을 때까지 팔을 내밀고 있다
      const out = n.dur > 0 && t < n.time + n.dur - this.flight ? 1 : 1 - Math.min(1, (t - launch) / 0.25);
      throwAmt[n.speaker] = Math.max(throwAmt[n.speaker], out);
      flying.push(i);
    }

    for (const sp of [0, 1]) this.drawArcGuide(sp);

    const bump = (k: number) => Math.max(0, 1 - (now - this.arrived[k]) / 250);
    // 화자는 연단 뒤에 선다: 이름표가 몸에 가려지지 않게 연단을 나중에 그린다
    this.drawAlien(L.speakers[0], L.r, throwAmt[0], bump(0), mood, pulse, now);
    this.drawHuman(L.speakers[1], L.r, throwAmt[1], bump(1), mood, pulse, now);
    for (const sp of [0, 1]) this.drawLectern(sp);
    this.drawTranslator(now, pulse);
    this.drawTargets(t, pulse);
    this.drawHands(now);

    // 구슬은 손 위에 그려야 손에 닿는 순간이 가려지지 않는다
    for (const i of flying) {
      const n = this.talk[i];
      const st = s.notes[i];
      if (n.dur > 0) {
        // 긴 말: 구슬 뒤로 꼬리가 포물선을 따라 이어진다. 꼬리 끝이 손에 들어올 때까지 꾹
        const pTail = Math.max(0, (t - (n.time + n.dur - this.flight)) / this.flight);
        const pHead = st.holding ? 1 : Math.min(this.progress(n, t), 1.25);
        this.drawTail(n, pTail, pHead);
        this.drawOrb(st.holding ? L.hands[n.lane] : this.orbAt(n.speaker, pHead), n, 1);
      } else {
        this.drawOrb(this.orbAt(n.speaker, Math.min(this.progress(n, t), 1.25)), n, 1);
      }
    }

    this.drawFx(now);
    this.drawHud(now, t);
  }

  private drawRoom(beat: number, pulse: number, now: number): void {
    const { g, w, h, L, scene } = this;
    // 하늘 무늬: 박자마다 조금씩 흘러간다 (별하늘은 천천히)
    const speed = scene.pattern === 'stars' ? 2 : 6;
    const shift = Math.floor((beat > 0 ? beat : 0) * speed) % this.skyW;
    g.save();
    g.translate(-shift, 0);
    g.fillStyle = this.sky;
    g.fillRect(shift, 0, w, L.groundY);
    g.restore();
    this.drawParticles(now / 1000, pulse);
    // 바닥: 체크무늬
    g.save();
    g.translate(0, L.groundY);
    g.fillStyle = this.floor;
    g.fillRect(0, 0, w, h - L.groundY);
    g.restore();
    rect(g, 0, L.groundY - 1, w, 2, INK);
    rect(g, 0, L.groundY + 1, w, 1, pulse > 0.5 ? mix(scene.floor[1], WHITE, 0.4) : scene.floor[1]);
    if (this.touchUI && this.s.songTime < 1) {
      for (let y = 0; y < L.groundY; y += 4) rect(g, Math.floor(w / 2), y, 1, 2, scene.dot);
    }
  }

  /** 곡마다 다른 하늘의 움직이는 것들 (상태 없이 시간만으로 위치를 계산) */
  private drawParticles(ts: number, pulse: number): void {
    const { g, w, L, scene } = this;
    const kind = scene.particles;
    if (kind === 'none') return;
    const H = L.groundY;
    const n = Math.max(12, Math.min(40, Math.round((w * H) / 1400)));
    const shade = mix(scene.dot, INK, 0.3);
    const dark = lum(scene.sky[0]) < 0.4;
    for (let i = 0; i < n; i++) {
      const a = hash01(i, 1);
      const b = hash01(i, 2);
      const c = hash01(i, 3);
      switch (kind) {
        case 'stars': {
          const x = Math.floor(a * w);
          const y = Math.floor(b * H * 0.85);
          const on = Math.sin(ts * 2 + i * 1.7) > 0.3 || (pulse > 0.6 && i % 3 === 0);
          const col = dark ? '#fff4c2' : YELLOW;
          rect(g, x, y, 1, 1, col);
          if (on) {
            rect(g, x - 1, y, 3, 1, col);
            rect(g, x, y - 1, 1, 3, col);
          }
          break;
        }
        case 'bubbles': {
          const y = H - ((b * (H + 20) + ts * (8 + c * 10)) % (H + 20)) + 10;
          const x = a * w + Math.sin(ts * 1.3 + i) * 3;
          const r = 1 + Math.floor(c * 3);
          ring(g, x, y, r + 1, 1, shade);
          rect(g, x - r / 2, y - r / 2, 1, 1, WHITE);
          break;
        }
        case 'snow': {
          const y = ((b * (H + 10) + ts * (7 + c * 9)) % (H + 10)) - 5;
          const x = a * w + Math.sin(ts * 0.8 + i * 1.7) * 4;
          rect(g, x + 1, y + 1, 2, 2, shade);
          rect(g, x, y, 2, 2, WHITE);
          break;
        }
        case 'rain': {
          const y = ((b * (H + 20) + ts * (110 + c * 40)) % (H + 20)) - 10;
          const x = (((a * (w + 40) - y * 0.3) % (w + 40)) + w + 40) % (w + 40) - 20;
          rect(g, x, y, 1, 2, shade);
          rect(g, x - 1, y + 2, 1, 2, shade);
          break;
        }
        case 'fireflies': {
          if (Math.sin(ts * 2.5 + i * 4.1) < -0.2) break;
          const x = a * w + Math.sin(ts * 0.6 + i) * 8;
          const y = b * H * 0.85 + Math.cos(ts * 0.9 + i * 2) * 5;
          const glow = mix(YELLOW, scene.sky[0], 0.45);
          rect(g, x - 1, y, 4, 2, glow);
          rect(g, x, y - 1, 2, 4, glow);
          rect(g, x, y, 2, 2, '#fbffb8');
          break;
        }
        case 'sand': {
          const x = w + 10 - ((a * (w + 30) + ts * (60 + c * 60)) % (w + 30));
          const y = b * H;
          rect(g, x, y, 3 + Math.floor(c * 3), 1, mix(scene.sky[1], '#a8743c', 0.55));
          break;
        }
        case 'confetti': {
          const y = ((b * (H + 10) + ts * (14 + c * 12)) % (H + 10)) - 5;
          const x = a * w + Math.sin(ts * 1.5 + i * 2.3) * 5;
          const flip = Math.floor(ts * 4 + i) % 2;
          rect(g, x, y, flip ? 2 : 1, flip ? 1 : 2, RAINBOW[i % RAINBOW.length]);
          break;
        }
        case 'petals': {
          const y = ((b * (H + 10) + ts * (9 + c * 8)) % (H + 10)) - 5;
          const x = a * w + Math.sin(ts * 1.1 + i * 1.3) * 7;
          rect(g, x, y, 2, 1, '#f2a7c3');
          rect(g, x + 1, y + 1, 1, 1, '#f8d3e2');
          break;
        }
      }
    }
  }

  private drawArcGuide(speaker: number): void {
    const { g } = this;
    for (let p = 0.06; p < 0.95; p += 0.06) {
      const pt = this.orbAt(speaker, p);
      rect(g, pt.x - 1, pt.y - 1, 2, 2, this.scene.dot);
    }
  }

  /** 손 주위의 받는 고리 + 곧 도착할 구슬을 알려 주는 좁혀지는 고리 */
  private drawTargets(t: number, pulse: number): void {
    const { g, L } = this;
    for (const lane of [0, 1]) {
      const hand = L.hands[lane];
      const ringR = L.orbR + 3;
      ring(g, hand.x, hand.y, ringR + 1, pulse > 0.4 ? 3 : 2, INK);
      ring(g, hand.x, hand.y, ringR, pulse > 0.4 ? 2 : 1, this.who(lane).color);

      if (this.isHolding(lane)) {
        ring(g, hand.x, hand.y, ringR + 2, 2, WHITE);
        this.holdLabel(hand, '꾹!');
        continue;
      }
      const next = this.nextIncoming(lane, t);
      if (!next) continue;
      const left = next.time - t;
      if (next.dur > 0 && left < 0.9) this.holdLabel(hand, '꾹~');
      if (left > 0.6 || left < -0.03) continue;
      const k = Math.max(0, left / 0.6);
      ring(g, hand.x, hand.y, ringR + 1 + Math.round(ringR * 1.6 * k), 1, k < 0.25 ? WHITE : INK);
    }
  }

  private isHolding(lane: number): boolean {
    for (let i = this.s.firstActive; i < this.talk.length; i++) {
      const st = this.s.notes[i];
      if (st.time > this.s.songTime) break;
      if (st.lane === lane && st.holding) return true;
    }
    return false;
  }

  /** 꾹 누르기 안내: 책상 위, 키캡 바깥쪽 옆 */
  private holdLabel(hand: Pt, label: string): void {
    const { L, w } = this;
    const outer = hand.x < w / 2 ? -1 : 1;
    const y = L.deskY + Math.round((L.groundY - L.deskY - 12) / 2);
    text(this.g, label, hand.x + outer * 11, y, { align: outer < 0 ? 'right' : 'left', color: YELLOW });
  }

  private nextIncoming(lane: number, t: number): TalkNote | null {
    for (let i = this.s.firstActive; i < this.talk.length; i++) {
      const st = this.s.notes[i];
      if (st.time > t + 0.7) break;
      if (st.lane === lane && st.head === null) return this.talk[i];
    }
    return null;
  }

  /** 긴 말의 꼬리: 포물선 위 pTail~pHead 구간을 굵은 띠로 */
  private drawTail(n: TalkNote, pTail: number, pHead: number): void {
    const { g, L } = this;
    if (pHead - pTail < 0.01) return;
    const pts: Array<[number, number]> = [];
    const steps = Math.max(2, Math.ceil((pHead - pTail) / 0.03));
    for (let k = 0; k <= steps; k++) {
      const pt = this.orbAt(n.speaker, pTail + ((pHead - pTail) * k) / steps);
      pts.push([pt.x, pt.y]);
    }
    const col = this.who(n.speaker).color;
    stroke(g, pts, Math.max(3, Math.round(L.orbR * 0.9)), mix(col, WHITE, 0.3));
    // 꼬리 끝 표시: 여기가 손에 들어오면 뗀다
    const [ex, ey] = pts[0];
    blob(g, ex, ey, Math.max(2, Math.round(L.orbR * 0.45)), Math.max(2, Math.round(L.orbR * 0.45)), col, { shadow: 0 });
  }

  private drawOrb(at: Pt, n: TalkNote, scale: number, alpha = 1): void {
    const { g, L } = this;
    const r = Math.max(2, Math.round(L.orbR * scale));
    const col = this.who(n.speaker).color;
    g.save();
    g.globalAlpha = alpha;
    blob(g, at.x, at.y, r, r, col, { shadow: 1 });
    rect(g, at.x - r * 0.55, at.y - r * 0.6, 2, 1, WHITE);
    if (scale > 0.75) {
      if (n.speaker === 0) this.runeAt(n.text + n.phrase, at.x, at.y);
      else text(g, n.glyph, at.x, at.y - 6, { align: 'center', color: WHITE, shadow: 0 });
    }
    g.restore();
  }

  /** 외계어 글자를 두 배 크기로 */
  private runeAt(seed: string, cx: number, cy: number): void {
    const { g } = this;
    g.save();
    g.translate(Math.round(cx) - 5, Math.round(cy) - 5);
    g.scale(2, 2);
    alienRune(g, seed, 2.5, 2.5, INK);
    g.restore();
  }

  private drawFx(now: number): void {
    const { g, L } = this;
    const keep: Fx[] = [];
    for (const f of this.fx) {
      const n = this.talk[f.idx];
      const age = now - f.start;
      if (f.kind === 'pass') {
        const p = age / PASS_MS;
        if (p >= 1) {
          this.arrived[f.speaker === 0 ? 1 : 0] = now;
          continue;
        }
        const e = easeOut(p);
        const x = f.from.x + (f.to.x - f.from.x) * e;
        const y = f.from.y + (f.to.y - f.from.y) * e - this.h * 0.14 * 4 * e * (1 - e);
        this.drawOrb({ x, y }, n, 1 - 0.5 * p);
        keep.push(f);
      } else {
        const tau = age / 1000;
        const grav = this.h * 4;
        const floorY = L.deskY;
        const y = f.from.y + 0.5 * grav * tau * tau;
        const hitT = Math.sqrt(Math.max(0, (2 * (floorY - f.from.y)) / grav));
        if (tau < hitT) {
          this.drawOrb({ x: f.from.x, y }, n, 1, 0.7);
          keep.push(f);
        } else {
          const sp = (age - hitT * 1000) / SHATTER_MS;
          if (sp >= 1) continue;
          const col = this.who(n.speaker).color;
          for (let k = 0; k < 7; k++) {
            const a = Math.PI + (k / 6) * Math.PI;
            const d = L.orbR * (0.4 + 1.8 * easeOut(sp));
            const px = f.from.x + Math.cos(a) * d;
            const py = floorY - 2 + Math.sin(a) * d * 0.8 + sp * sp * 10;
            rect(g, px - 2, py - 2, 4, 4, INK);
            rect(g, px - 1, py - 1, 2, 2, col);
          }
          keep.push(f);
        }
      }
    }
    this.fx = keep;
  }

  // ───────────────────────── 무대와 캐릭터 ─────────────────────────

  private drawLectern(speaker: number): void {
    const { g, L } = this;
    const c = L.speakers[speaker];
    const bw = Math.round(L.r * 2.3);
    const top = Math.round(c.y + L.r * 0.75);
    const bh = Math.max(16, Math.round(L.r * 1.1));
    // 다리와 받침
    const pw = Math.max(4, Math.round(L.r * 0.35));
    rect(g, c.x - pw / 2 - 1, top + bh, pw + 2, L.groundY - top - bh, INK);
    rect(g, c.x - pw / 2, top + bh, pw, L.groundY - top - bh, PLUM2);
    box(g, c.x - bw * 0.35, L.groundY - 4, bw * 0.7, 4, PLUM2, 0);
    // 상판 (이름표)
    box(g, c.x - bw / 2, top, bw, bh, CREAM);
    rect(g, c.x - bw / 2 + 1, top + 1, bw - 2, 3, this.who(speaker).color);
    text(g, this.who(speaker).name, c.x, top + Math.round(bh / 2) - 5, { align: 'center', color: INK, outline: null });
  }

  /** 에피소드의 외계인: 몸 모양 · 눈 개수 · 머리 장식을 조합해 그린다 */
  private drawAlien(c: Pt, r: number, throwAmt: number, bump: number, mood: number, pulse: number, now: number): void {
    const { g } = this;
    const ch = this.alien;
    const look = ch.look ?? DEFAULT_LOOK;
    const col = ch.color;
    const light = mix(col, WHITE, 0.5);
    const squash = 0.08 * pulse + 0.1 * bump;
    const [bw, bh] = BODY_SIZE[look.body];
    const rx = r * bw * (1 + squash);
    const ry = r * bh * (1 - squash);
    const cx = c.x;
    const bottom = c.y + r * 0.9;
    const cy = Math.round(bottom - ry - (look.body === 'jelly' ? r * 0.35 : 0));
    const top = cy - ry;

    // 머리 장식(왕관 빼고)과 던지는 팔은 몸 뒤에
    if (look.top !== 'crown') this.drawAlienTop(look.top, cx, top, rx, r, ch);
    stroke(g, curve(cx + rx * 0.7, cy + ry * 0.2, cx + rx * 1.25, cy - ry * 0.1 * throwAmt, cx + rx * 1.05, cy - ry * (0.2 + 0.55 * throwAmt), 8), 3, col);

    switch (look.body) {
      case 'blob':
      case 'tall':
        blob(g, cx, cy, rx, ry, col, { rough: look.body === 'blob' ? 3 : 1, shadow: 2 });
        ellipse(g, cx - rx * 0.4, cy - ry * 0.45, rx * 0.18, ry * 0.12, light);
        break;
      case 'cube':
        box(g, cx - rx, cy - ry, rx * 2, ry * 2, col, 2);
        rect(g, cx - rx + 2, cy - ry + 2, rx * 2 - 4, 2, light);
        rect(g, cx - rx * 0.6, cy + ry * 0.5, 3, 2, ch.tint);
        rect(g, cx + rx * 0.5, cy + ry * 0.1, 2, 2, ch.tint);
        break;
      case 'robot':
        box(g, cx - rx, cy - ry, rx * 2, ry * 2, col, 2);
        rect(g, cx - rx + 2, cy - ry + 2, rx * 2 - 4, 1, light);
        box(g, cx - rx * 0.72, cy - ry * 0.55, rx * 1.44, ry * 0.95, '#2d3442', 0);
        for (const side of [-1, 1]) rect(g, cx + side * (rx - 3) - 1, cy + ry * 0.55, 2, 2, ch.tint);
        break;
      case 'jelly': {
        for (let k = 0; k < 4; k++) {
          const x = cx + (k - 1.5) * rx * 0.48;
          const sway = Math.sin(now / 260 + k * 1.3) * 2;
          stroke(g, curve(x, cy + ry * 0.5, x + sway, cy + ry + r * 0.2, x - sway, bottom - 1, 6), 2, col);
        }
        blob(g, cx, cy, rx, ry, col, { shadow: 1 });
        ellipse(g, cx - rx * 0.4, cy - ry * 0.45, rx * 0.2, ry * 0.14, light);
        break;
      }
      case 'cloud': {
        const parts: Array<[number, number, number, number]> = [
          [cx - rx * 0.55, cy + ry * 0.2, rx * 0.55, ry * 0.7],
          [cx + rx * 0.55, cy + ry * 0.2, rx * 0.55, ry * 0.7],
          [cx, cy - ry * 0.05, rx * 0.7, ry * 0.95],
        ];
        for (const [x, y, a, b] of parts) ellipse(g, x, y + 2, a + 1, b + 1, INK);
        for (const [x, y, a, b] of parts) ellipse(g, x, y, a + 1, b + 1, INK);
        for (const [x, y, a, b] of parts) ellipse(g, x, y, a, b, col);
        ellipse(g, cx - rx * 0.25, cy - ry * 0.55, rx * 0.2, ry * 0.12, light);
        break;
      }
      case 'star': {
        const outer = rx * 1.15;
        const inner = rx * 0.66;
        outlinedPoly(g, starPoints(cx, cy + 1, outer, inner, 5), col, 2);
        ellipse(g, cx - rx * 0.3, cy - ry * 0.35, rx * 0.14, ry * 0.1, light);
        break;
      }
    }

    // 눈 (통역사 쪽을 본다). 가끔 깜빡이고, 기분이 나쁘면 눈꺼풀이 내려온다
    const blink = Math.floor(now / 90) % 40 === 0;
    const eyeY = cy - ry * (look.body === 'robot' ? 0.1 : 0.15);
    const eyeXs = EYE_X[look.eyes];
    const er = Math.max(2, Math.round(r * (look.eyes === 1 ? 0.32 : look.eyes === 3 ? 0.17 : 0.24) * (look.body === 'tall' ? 0.9 : 1)));
    eyeXs.forEach((ex, k) => {
      const x = cx + rx * ex;
      const y = eyeY - (look.eyes === 3 && k === 1 ? er : 0);
      if (look.body === 'robot') {
        const lit = mood < -0.2 ? '#f39a8a' : '#8ff0e8';
        rect(g, x - er, y - (blink ? 0 : er / 2), er * 2, blink ? 1 : er, lit);
        return;
      }
      if (blink) {
        rect(g, x - er, y, er * 2 + 1, 1, INK);
        return;
      }
      disc(g, x, y, er + 1, INK);
      disc(g, x, y, er, WHITE);
      disc(g, x + Math.ceil(er * 0.35), y, Math.max(1, Math.round(er * 0.5)), INK);
      if (mood < -0.2) rect(g, x - er, y - er - 1, er * 2 + 1, Math.ceil(er * 0.9), ch.tint);
    });

    // 입 (로봇은 화면 속 선)
    const my = Math.round(cy + ry * (look.body === 'robot' ? 0.2 : 0.4));
    const mc = look.body === 'robot' ? '#8ff0e8' : INK;
    if (mood > 0.3) {
      rect(g, cx - 2, my, 5, 1, mc);
      rect(g, cx - 1, my + 1, 3, 1, mc);
    } else if (mood < -0.2) {
      rect(g, cx - 1, my, 3, 1, mc);
      rect(g, cx - 2, my + 1, 1, 1, mc);
      rect(g, cx + 2, my + 1, 1, 1, mc);
    } else rect(g, cx - 1, my, 3, 1, mc);
    if (mood > 0.3 && look.body !== 'robot') {
      rect(g, cx - rx * 0.6, my - 2, 3, 2, '#f4a6b5');
      rect(g, cx + rx * 0.6 - 2, my - 2, 3, 2, '#f4a6b5');
    }

    if (look.top === 'crown') this.drawAlienTop('crown', cx, top, rx, r, ch);
  }

  private drawAlienTop(kind: AlienLook['top'], cx: number, top: number, rx: number, r: number, ch: Character): void {
    const { g } = this;
    switch (kind) {
      case 'antenna':
        stroke(g, [[cx - r * 0.2, top + 2], [cx - r * 0.35, top - r * 0.45]], 1, INK, false);
        blob(g, cx - r * 0.35, top - r * 0.5, 3, 3, YELLOW, { shadow: 0 });
        break;
      case 'bolt':
        stroke(g, [[cx, top + 2], [cx + 3, top - r * 0.18], [cx - 2, top - r * 0.3], [cx + 1, top - r * 0.5]], 1, INK, false);
        blob(g, cx + 1, top - r * 0.52, 2, 2, YELLOW, { shadow: 0 });
        break;
      case 'ears':
        for (const side of [-1, 1]) {
          const x = cx + side * rx * 0.42;
          blob(g, x, top - r * 0.3, Math.max(2, r * 0.16), r * 0.42, ch.color, { shadow: 0 });
          rect(g, x - 1, top - r * 0.55, 2, r * 0.45, mix(ch.color, '#f4a6b5', 0.6));
        }
        break;
      case 'horns':
        for (const side of [-1, 1]) {
          stroke(g, curve(cx + side * rx * 0.45, top + 3, cx + side * rx * 1.0, top - r * 0.15, cx + side * rx * 0.75, top - r * 0.55, 8), 2, CREAM);
        }
        break;
      case 'leaf':
        stroke(g, [[cx, top + 2], [cx + 1, top - r * 0.3]], 1, INK, false);
        blob(g, cx + r * 0.26, top - r * 0.38, r * 0.28, r * 0.13, '#6fbf5a', { shadow: 0 });
        blob(g, cx - r * 0.18, top - r * 0.25, r * 0.18, r * 0.1, '#8fd36f', { shadow: 0 });
        break;
      case 'spikes':
        for (const k of [-1, 0, 1]) {
          const x = cx + k * rx * 0.5;
          const hgt = r * (k === 0 ? 0.42 : 0.3);
          outlinedPoly(g, [[x - r * 0.17, top + 4], [x, top - hgt], [x + r * 0.17, top + 4]], ch.tint, 0);
        }
        break;
      case 'crown': {
        const cw = rx * 0.9;
        const chh = r * 0.38;
        const x0 = cx - cw / 2;
        const b = top + 3;
        outlinedPoly(g, [[x0, b], [x0, b - chh], [x0 + cw * 0.25, b - chh * 0.45], [x0 + cw / 2, b - chh], [x0 + cw * 0.75, b - chh * 0.45], [x0 + cw, b - chh], [x0 + cw, b]], YELLOW, 0);
        rect(g, cx - 1, b - chh * 0.55, 2, 2, SALMON);
        break;
      }
      case 'none':
        break;
    }
  }

  /** 한별: 지구 대표 */
  private drawHuman(c: Pt, r: number, throwAmt: number, bump: number, mood: number, pulse: number, now: number): void {
    const { g } = this;
    void now;
    const col = HUMAN.color;
    const bob = Math.round(pulse * 1.5 + bump * 2);
    const cx = c.x;
    const base = c.y + r * 0.9;
    // 던지는 팔
    const hx = cx - r * (0.95 + 0.15 * throwAmt);
    const hy = base - r * (0.55 + 0.8 * throwAmt);
    stroke(g, [[cx - r * 0.4, base - r * 0.5], [hx, hy]], 4, col);
    blob(g, hx, hy, 2, 2, SKIN, { shadow: 0 });
    // 몸
    blob(g, cx, base - r * 0.32, r * 0.72, r * 0.42, col, { shadow: 2 });
    rect(g, cx - 1, base - r * 0.68, 3, r * 0.5, CREAM);
    // 머리
    const hcy = Math.round(base - r * 1.15 - bob);
    const hr = Math.round(r * 0.5);
    blob(g, cx, hcy - hr * 0.25, hr + 1, hr * 0.85, HAIR, { shadow: 0 });
    blob(g, cx, hcy + 1, hr, hr * 0.85, SKIN, { shadow: 2 });
    ellipse(g, cx, hcy - hr * 0.55, hr, hr * 0.38, HAIR);
    // 얼굴
    const ey = hcy;
    rect(g, cx - Math.round(hr * 0.45), ey, 1, 2, INK);
    rect(g, cx + Math.round(hr * 0.25), ey, 1, 2, INK);
    const my = ey + Math.max(3, Math.round(hr * 0.45));
    if (mood > 0.3) {
      rect(g, cx - 2, my, 4, 1, INK);
      rect(g, cx - 1, my + 1, 2, 1, INK);
    } else if (mood < -0.2) {
      rect(g, cx - 1, my, 2, 1, INK);
      rect(g, cx - 2, my + 1, 1, 1, INK);
      rect(g, cx + 1, my + 1, 1, 1, INK);
    } else rect(g, cx - 1, my, 3, 1, INK);
    if (mood > 0.3) {
      rect(g, cx - hr * 0.8, my - 2, 2, 1, '#f4a6b5');
      rect(g, cx + hr * 0.6, my - 2, 2, 1, '#f4a6b5');
    }
  }

  /** 가운데의 통역사 (나): 책상 뒤에 앉아 헤드셋을 쓰고 있다. 손은 drawHands 에서 */
  private drawTranslator(now: number, pulse: number): void {
    const { g, L, w } = this;
    const { body } = L;
    const r = L.r * 0.9;
    const bob = Math.round(pulse * 1.5);
    const sh = { x: body.x, y: body.y - r * 0.35 };
    // 팔
    for (const lane of [0, 1]) {
      const hnd = L.hands[lane];
      const side = lane === 0 ? -1 : 1;
      stroke(g, curve(sh.x + side * r * 0.5, sh.y, sh.x + side * r * 1.1, sh.y + r * 0.35, hnd.x, hnd.y + 2, 12), 5, PURPLE);
    }
    // 몸통
    blob(g, body.x, body.y + r * 0.3, r * 0.75, r * 0.75, PURPLE, { shadow: 0 });
    rect(g, body.x - 1, body.y - r * 0.3, 3, r * 0.5, '#d2b0f0');
    // 머리
    const hy = Math.round(body.y - r * 0.95 - bob);
    const hr = Math.round(r * 0.5);
    blob(g, body.x, hy - hr * 0.2, hr + 1, hr * 0.85, HAIR, { shadow: 0 });
    blob(g, body.x, hy + 1, hr, hr * 0.85, SKIN, { shadow: 1 });
    ellipse(g, body.x, hy - hr * 0.55, hr, hr * 0.35, HAIR);
    const blink = Math.floor(now / 90) % 47 === 0;
    rect(g, body.x - Math.round(hr * 0.4), hy + 1, 1, blink ? 1 : 2, INK);
    rect(g, body.x + Math.round(hr * 0.35), hy + 1, 1, blink ? 1 : 2, INK);
    // 헤드셋
    stroke(g, curve(body.x - hr - 1, hy + 1, body.x, hy - hr * 2.1, body.x + hr + 1, hy + 1, 14), 2, '#6f8fd6');
    for (const side of [-1, 1]) blob(g, body.x + side * (hr + 1), hy + 1, 2, 3, YELLOW, { shadow: 0 });
    stroke(g, [[body.x + hr + 1, hy + 4], [body.x + 3, hy + hr]], 1, INK, false);
    // 책상
    const dw = Math.min(Math.round(w * 0.64), Math.round(this.h * 1.0));
    box(g, Math.round(w / 2 - dw / 2), L.deskY, dw, L.groundY - L.deskY + 2, '#8e63b8', 0);
    rect(g, Math.round(w / 2 - dw / 2) + 1, L.deskY + 1, dw - 2, 2, '#b689e0');
  }

  private drawHands(now: number): void {
    const { g, L, s } = this;
    for (const lane of [0, 1]) {
      const hnd = L.hands[lane];
      const pressed = s.pressed[lane];
      const caught = Math.max(0, 1 - (now - this.caughtAt[lane]) / 160);
      const r = Math.max(4, Math.round(L.orbR * 0.75));
      const rx = r + (pressed ? 1 : 0) + Math.round(caught * 2);
      const ry = r - (pressed ? 1 : 0);
      blob(g, hnd.x, hnd.y + 2, rx, ry, pressed ? '#e8a77f' : SKIN, { shadow: 1 });
      // 키 안내 (키보드일 때 책상 위 키캡)
      if (!this.touchUI) {
        const k = 14;
        const ky = L.deskY + Math.round((L.groundY - L.deskY - k) / 2) + (pressed ? 1 : 0);
        box(g, hnd.x - k / 2, ky, k, k, pressed ? this.who(lane).color : CREAM, pressed ? 0 : 1);
        text(g, lane === 0 ? 'F' : 'J', hnd.x, ky + 1, { align: 'center', color: INK, outline: null });
      }
    }
  }

  // ───────────────────────── HUD ─────────────────────────

  private drawHud(now: number, t: number): void {
    const { g, w, h, L, s } = this;
    const song = s.opts.song;

    rect(g, 0, 0, w, 2, mix(this.scene.sky[1], INK, 0.2));
    rect(g, 0, 0, w * Math.max(0, Math.min(1, t / song.length)), 2, PURPLE);

    // 점수
    text(g, '점수', w - 6, 5, { align: 'right', color: YELLOW });
    text(g, String(s.score.score()).padStart(7, '0'), w - 6, 19, { align: 'right', color: WHITE });
    if (s.settings.autoplay) text(g, '오토', w - 6, 33, { align: 'right', color: BLUE });

    this.drawTrust();
    this.drawSubtitle(t);

    // 콤보 (통역사 머리 위)
    if (s.score.combo >= 2) {
      const sinceHit = this.judge ? now - this.judge.at : 999;
      const pop = sinceHit < 90 ? 1.15 : 1;
      const img = chunky(String(s.score.combo), 22, [WHITE]);
      const cy = Math.round(L.body.y - L.r * 2.45);
      drawChunky(g, img, L.body.x, cy, pop);
      text(g, '콤보', L.body.x, cy + 10, { align: 'center', color: YELLOW });
    }

    this.drawJudge(now);

    // 시작 안내
    if (t < 0.6 && s.state !== 'countdown') {
      const a = Math.min(1, (0.6 - t) / 0.5);
      g.save();
      g.globalAlpha = a > 0.5 ? 1 : a * 2;
      const y0 = Math.round(h * (L.portrait ? 0.25 : 0.28));
      text(g, this.episode.label, w / 2, y0, { align: 'center', color: YELLOW });
      drawChunky(g, chunky(this.episode.title, L.portrait ? 18 : 24, RAINBOW), w / 2, y0 + 30);
      text(g, this.touchUI ? '왼쪽 말은 왼쪽, 오른쪽 말은 오른쪽 터치' : '왼쪽 말은 F, 오른쪽 말은 J', w / 2, y0 + 52, { align: 'center', color: WHITE });
      g.restore();
    }

    if (s.state === 'countdown') {
      g.save();
      g.globalAlpha = 0.55;
      rect(g, 0, 0, w, h, this.scene.floor[0]);
      g.restore();
      const n = String(Math.max(1, Math.ceil((s.countdownEnd - now) / 1000)));
      drawChunky(g, chunky(n, 48, [YELLOW], 2, 3), w / 2, h / 2);
    }

    if (s.state === 'finished') {
      const r = s.result();
      const head = r.allPerfect ? '올 퍼펙트!' : r.fullCombo ? '풀 콤보!' : '통역 끝!';
      drawChunky(g, chunky(head, L.portrait ? 22 : 30, RAINBOW, 1, 3), w / 2, Math.round(h * 0.28));
      this.panelText(this.episode.outcomes[this.tier()], Math.round(h * 0.28) + 26);
    }
  }

  /** 가운데 크림색 말풍선 한 줄 */
  private panelText(str: string, y: number): void {
    const { g, w } = this;
    const tw = Math.min(w - 12, Math.ceil(textWidth(g, str, 1, false)) + 16);
    box(g, Math.round(w / 2 - tw / 2), y, tw, 20, CREAM);
    text(g, str, w / 2, y + 4, { align: 'center', color: INK, outline: null, bold: false });
  }

  private drawJudge(now: number): void {
    const jd = this.judge;
    if (!jd || now - jd.at >= 520) return;
    const { g, L } = this;
    const p = (now - jd.at) / 520;
    const rise = Math.round(4 * easeOut(Math.min(1, p * 3)));
    const [label, colors] = JUDGE_STYLE[jd.j];
    const img = chunky(label, L.portrait ? 13 : 15, colors);
    // 구슬이 지나가지 않는 가운데 기둥, 콤보 바로 위
    const x = L.body.x;
    const y = Math.round(L.body.y - L.r * 2.45) - 26 - rise;
    if (p > 0.75 && Math.floor(now / 50) % 2) return; // 사라질 때 깜빡깜빡
    drawChunky(g, img, x, y, p < 0.08 ? 1.2 : 1);
    if (jd.j === 'great' || jd.j === 'good') text(g, jd.dt < 0 ? '빠름' : '느림', x, y - 20, { align: 'center', color: jd.dt < 0 ? BLUE : SALMON });
  }

  private drawTrust(): void {
    const { g, w, L } = this;
    const bw = Math.min(90, Math.round(w * (L.portrait ? 0.38 : 0.2)));
    const label = '신뢰도';
    const lw = Math.ceil(textWidth(g, label));
    const total = lw + 5 + bw;
    const x = L.portrait ? 30 : Math.round(w / 2 - total / 2); // 세로 화면: 왼쪽 위 일시정지 버튼을 피한다
    const y = 5;
    text(g, label, x, y, { color: WHITE });
    const bx = x + lw + 5;
    box(g, bx, y + 2, bw, 9, CREAM, 1);
    const v = this.trust / 100;
    const fill = v >= 0.75 ? GREEN : v >= 0.45 ? YELLOW : RED;
    rect(g, bx + 1, y + 3, Math.round((bw - 2) * v), 7, fill);
    rect(g, bx + 1, y + 3, Math.round((bw - 2) * v), 1, WHITE);
  }

  /** 지금 오가는 말의 자막 (대화창): 받은 글자는 또렷하게, 놓친 글자는 오역, 아직 안 온 글자는 점 */
  private drawSubtitle(t: number): void {
    const { g, w, L } = this;
    // 가장 최근에 손에 도착한 구슬의 문장. 아직 하나도 안 왔으면 막 던진 문장
    let current = -1;
    let launched = -1;
    for (let i = 0; i < this.talk.length; i++) {
      const n = this.talk[i];
      if (n.time - this.flight > t) break;
      if (launched < 0) launched = n.phrase;
      if (n.time - 0.15 <= t) current = n.phrase;
    }
    if (current < 0) current = launched;
    if (current < 0) return;
    const ph = this.phrases[current];
    const speaker = this.who(ph.speaker);
    const segs: Array<[string, string]> = [];
    for (const idx of ph.notes) {
      const n = this.talk[idx];
      const st = this.status[idx];
      if (st === 'hit') segs.push([n.text, INK]);
      else if (st === 'holding') segs.push([n.text, INK]);
      else if (st === 'miss') segs.push([garble(n.text), RED]);
      else segs.push([n.text.replace(/\S/gu, '·'), '#c9aec2']);
    }
    const total = segs.reduce((sum, [txt]) => sum + textWidth(g, txt, 1, false), 0);
    const pw = Math.min(w - 8, Math.ceil(total) + 20);
    const y = L.portrait ? 38 : 34;
    const px = Math.round(w / 2 - pw / 2);
    box(g, px, y, pw, 22, CREAM);
    // 이름표
    const nw = Math.ceil(textWidth(g, speaker.name)) + 10;
    box(g, px + 6, y - 9, nw, 13, speaker.color, 0);
    text(g, speaker.name, px + 11, y - 8, { color: WHITE });
    let x = Math.round(w / 2 - total / 2);
    for (const [txt, col] of segs) {
      text(g, txt, x, y + 6, { color: col, outline: null, bold: false });
      x += textWidth(g, txt, 1, false);
    }
  }
}

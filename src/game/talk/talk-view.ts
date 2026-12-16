// 통역 모드: 양쪽 화자가 던지는 "말 구슬"을 박자에 맞춰 받아 반대편에 건네준다.
//  - 왼쪽 화자(루모)의 말은 왼손(F), 오른쪽 화자(한별)의 말은 오른손(J). 예외 없음
//  - 포물선에서 구슬의 위치 = 남은 시간. 구슬이 손 고리에 닿는 순간 누르면 된다
//  - 놓치면 구슬이 떨어져 깨지고 자막이 오역(###)으로 바뀌며 신뢰도가 떨어진다

import { judgeCount } from '../../chart/types';
import { font, DISPLAY, FLOOR, INK, MISS_RED, PAPER, SKIN } from '../../ui/theme';
import { easeOut, roundRect, withAlpha, type GameSong } from '../field';
import type { Judgment } from '../judge';
import type { ModeOptions } from '../lane-game';
import { RhythmSession, type NoteState, type SessionView } from '../session';
import { episodeFor, garble, LEFT, RIGHT, type Character, type Episode } from './script';
import { toConversation, type Phrase, type TalkNote } from './talk-chart';

const LEFT_KEYS = ['KeyF', 'KeyD', 'KeyS', 'ArrowLeft'];
const RIGHT_KEYS = ['KeyJ', 'KeyK', 'KeyL', 'ArrowRight'];
const PASS_MS = 420;
const SHATTER_MS = 380;
const LINE = 3;

const JUDGE_STYLE: Record<Judgment, [string, string]> = {
  perfect: ['PERFECT', INK],
  great: ['GREAT', '#1f7a3a'],
  good: ['GOOD', '#7a7466'],
  miss: ['오역', MISS_RED],
};

export function createTalkGame(container: HTMLElement, opts: ModeOptions): RhythmSession {
  const episode = episodeFor(opts.song.id);
  const conv = toConversation(opts.chart.notes, 60 / opts.song.bpm, episode);
  return new RhythmSession(
    container,
    { ...opts, notes: conv.notes, laneCount: 2, chartKind: opts.chart.difficulty, recordId: `talk:${opts.song.id}`, earlyMiss: false },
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

const who = (speaker: number): Character => (speaker === 0 ? LEFT : RIGHT);

class TalkView implements SessionView {
  readonly canvas = document.createElement('canvas');
  private readonly g = this.canvas.getContext('2d')!;
  private readonly touchUI = matchMedia('(pointer: coarse)').matches;
  private W = 0;
  private H = 0;
  private L!: Layout;
  private readonly flight: number;
  private readonly status: Array<'hit' | 'miss' | null>;
  private fx: Fx[] = [];
  private trust = 50;
  private readonly arrived: [number, number] = [-1e9, -1e9];
  private readonly caughtAt: [number, number] = [-1e9, -1e9];
  private judge: { j: Judgment; dt: number; at: number; lane: number } | null = null;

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
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  destroy(): void {
    window.removeEventListener('resize', this.resize);
  }

  laneForKey(code: string): number {
    if (LEFT_KEYS.includes(code)) return 0;
    if (RIGHT_KEYS.includes(code)) return 1;
    return -1;
  }

  laneAtPointer(e: PointerEvent): number {
    const rect = this.canvas.getBoundingClientRect();
    return e.clientX - rect.left < rect.width / 2 ? 0 : 1;
  }

  resultNote(): string {
    return `${this.episode.label} · ${this.episode.title} — ${this.episode.outcomes[this.tier()]} (신뢰도 ${Math.round(this.trust)})`;
  }

  private tier(): number {
    return this.trust >= 75 ? 0 : this.trust >= 45 ? 1 : 2;
  }

  private resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = this.root.clientWidth || window.innerWidth;
    this.H = this.root.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    this.canvas.style.width = `${this.W}px`;
    this.canvas.style.height = `${this.H}px`;
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);

    const { W, H } = this;
    const portrait = W < H * 0.9;
    const r = portrait ? Math.min(W * 0.1, H * 0.06) : Math.min(H * 0.075, W * 0.06);
    const spY = portrait ? H * 0.5 : H * 0.55;
    const spX = portrait ? W * 0.14 : Math.max(W * 0.14, W / 2 - H * 0.75);
    const handDX = portrait ? W * 0.22 : Math.min(W * 0.16, H * 0.26);
    const handY = H * (portrait ? 0.74 : 0.73);
    const speakers: [Pt, Pt] = [
      { x: spX, y: spY },
      { x: W - spX, y: spY },
    ];
    this.L = {
      portrait,
      speakers,
      throwFrom: [
        { x: speakers[0].x + r * 0.9, y: spY - r * 0.1 },
        { x: speakers[1].x - r * 0.9, y: spY - r * 0.1 },
      ],
      hands: [
        { x: W / 2 - handDX, y: handY },
        { x: W / 2 + handDX, y: handY },
      ],
      body: { x: W / 2, y: H * 0.8 },
      deskY: H * 0.815,
      r,
      orbR: Math.max(13, Math.min(W, H) * 0.03),
      arcH: H * (portrait ? 0.26 : 0.3),
      groundY: H * 0.9,
    };
  };

  // ───────────────────────── 좌표 ─────────────────────────

  /** 공중에 떠 있는 구슬의 위치 (p: 0 던짐 → 1 손에 도착, 1 이후는 계속 떨어짐) */
  private orbAt(speaker: number, p: number): Pt {
    const a = this.L.throwFrom[speaker];
    const b = this.L.hands[speaker];
    const h = this.L.arcH;
    return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p - h * 4 * p * (1 - p) };
  }

  private progress(n: TalkNote, t: number): number {
    return (t - (n.time - this.flight)) / this.flight;
  }

  // ───────────────────────── 판정 연출 ─────────────────────────

  onJudge(n: NoteState, j: Judgment, dt: number): void {
    const meta = this.talk[n.index];
    const now = performance.now();
    this.judge = { j, dt, at: now, lane: n.lane };
    this.trust = Math.max(0, Math.min(100, this.trust + (j === 'perfect' ? 2 : j === 'great' ? 1.5 : j === 'good' ? 0.5 : -5)));
    const receiver = meta.speaker === 0 ? 1 : 0;
    const to = { x: this.L.speakers[receiver].x, y: this.L.speakers[receiver].y - this.L.r * 1.2 };

    if (j === 'miss') {
      this.status[n.index] = 'miss';
      const from = this.orbAt(meta.speaker, Math.min(1.2, this.progress(meta, this.s.songTime)));
      this.fx.push({ kind: 'fall', idx: n.index, start: now, from, speaker: meta.speaker });
      return;
    }
    this.status[n.index] = 'hit';
    this.caughtAt[n.lane] = now;
    this.fx.push({ kind: 'pass', idx: n.index, start: now, from: this.L.hands[n.lane], to, speaker: meta.speaker });
  }

  // ───────────────────────── 그리기 ─────────────────────────

  draw(now: number): void {
    const { L, s } = this;
    const t = s.songTime;
    const song = s.opts.song;
    const spb = 60 / song.bpm;
    const beat = (t - song.firstBeat) / spb;
    const frac = beat - Math.floor(beat);
    const pulse = t >= 0 && t < song.length ? Math.exp(-frac * 6) : 0;
    const mood = (this.trust - 50) / 50;

    this.drawRoom();

    // 화자별 최근 던지기 → 팔 동작
    const throwAmt = [0, 0];
    const flying: TalkNote[] = [];
    for (let i = s.firstActive; i < this.talk.length; i++) {
      const n = this.talk[i];
      const launch = n.time - this.flight;
      if (launch > t) break;
      if (s.notes[i].done) continue;
      throwAmt[n.speaker] = Math.max(throwAmt[n.speaker], 1 - Math.min(1, (t - launch) / 0.25));
      flying.push(n);
    }

    for (const sp of [0, 1]) this.drawArcGuide(sp);

    const bump = (k: number) => Math.max(0, 1 - (now - this.arrived[k]) / 250);
    this.drawAlien(L.speakers[0], L.r, throwAmt[0], bump(0), mood, now);
    this.drawHuman(L.speakers[1], L.r, throwAmt[1], bump(1), mood, now);
    for (const sp of [0, 1]) this.drawLectern(sp);
    this.drawTranslator(now);
    this.drawTargets(t, pulse);
    this.drawHands(now);

    // 구슬은 손 위에 그려야 손에 닿는 순간이 가려지지 않는다
    for (const n of flying) this.drawOrb(this.orbAt(n.speaker, Math.min(this.progress(n, t), 1.25)), n, 1);

    this.drawFx(now);
    this.drawHud(now, t);
  }

  private drawRoom(): void {
    const { g, W, H, L } = this;
    g.fillStyle = PAPER;
    g.fillRect(0, 0, W, L.groundY);
    g.fillStyle = FLOOR;
    g.fillRect(0, L.groundY, W, H - L.groundY);
    g.fillStyle = INK;
    g.fillRect(0, L.groundY - 1.5, W, LINE);
    if (this.touchUI && this.s.songTime < 1) {
      g.fillStyle = withAlpha(INK, 0.08);
      g.fillRect(W / 2 - 1, 0, 2, L.groundY);
    }
  }

  private drawArcGuide(speaker: number): void {
    const { g } = this;
    g.fillStyle = withAlpha(INK, 0.14);
    for (let p = 0.05; p < 0.97; p += 0.05) {
      const pt = this.orbAt(speaker, p);
      g.beginPath();
      g.arc(pt.x, pt.y, 2, 0, Math.PI * 2);
      g.fill();
    }
  }

  /** 손 주위의 받는 고리 + 곧 도착할 구슬을 알려 주는 좁혀지는 고리 */
  private drawTargets(t: number, pulse: number): void {
    const { g, L } = this;
    for (const lane of [0, 1]) {
      const hand = L.hands[lane];
      const ringR = L.orbR * 1.25;
      g.strokeStyle = withAlpha(who(lane).color, 0.55 + 0.35 * pulse);
      g.lineWidth = 2 + 1.5 * pulse;
      g.beginPath();
      g.arc(hand.x, hand.y, ringR, 0, Math.PI * 2);
      g.stroke();

      const next = this.nextIncoming(lane, t);
      if (!next) continue;
      const left = next.time - t;
      if (left > 0.6 || left < -0.03) continue;
      const k = Math.max(0, left / 0.6);
      g.strokeStyle = withAlpha(INK, 0.25 + 0.7 * (1 - k));
      g.lineWidth = LINE;
      g.beginPath();
      g.arc(hand.x, hand.y, ringR * (1 + 1.8 * k), 0, Math.PI * 2);
      g.stroke();
    }
  }

  private nextIncoming(lane: number, t: number): TalkNote | null {
    for (let i = this.s.firstActive; i < this.talk.length; i++) {
      const st = this.s.notes[i];
      if (st.time > t + 0.7) break;
      if (st.lane === lane && st.head === null) return this.talk[i];
    }
    return null;
  }

  private drawOrb(at: Pt, n: TalkNote, scale: number, alpha = 1): void {
    const { g, L } = this;
    const r = L.orbR * scale;
    g.save();
    g.globalAlpha = alpha;
    g.fillStyle = who(n.speaker).color;
    g.strokeStyle = INK;
    g.lineWidth = LINE;
    g.beginPath();
    g.arc(at.x, at.y, r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = '#ffffff';
    g.font = font(700, r * 1.05);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(n.glyph, at.x, at.y + 1);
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
        const y = f.from.y + (f.to.y - f.from.y) * e - this.H * 0.14 * 4 * e * (1 - e);
        this.drawOrb({ x, y }, n, 1 - 0.55 * p, 1 - 0.8 * p * p);
        keep.push(f);
      } else {
        const tau = age / 1000;
        const grav = this.H * 4;
        const y = f.from.y + 0.5 * grav * tau * tau;
        // 손 아래는 책상이므로 책상 위에서 깨진다
        const floorY = L.deskY;
        const hitT = Math.sqrt(Math.max(0, (2 * (floorY - f.from.y)) / grav));
        if (tau < hitT) {
          this.drawOrb({ x: f.from.x, y }, n, 1, 0.6);
          keep.push(f);
        } else {
          const sp = (age - hitT * 1000) / SHATTER_MS;
          if (sp >= 1) continue;
          g.fillStyle = withAlpha(who(n.speaker).color, 1 - sp);
          for (let k = 0; k < 7; k++) {
            const a = Math.PI + (k / 6) * Math.PI;
            const d = L.orbR * (0.4 + 2.4 * easeOut(sp));
            g.fillRect(f.from.x + Math.cos(a) * d - 3, floorY + Math.sin(a) * d * 0.7 - 3, 6, 6);
          }
          keep.push(f);
        }
      }
    }
    this.fx = keep;
  }

  // ───────────────────────── 캐릭터 ─────────────────────────

  /** 채우고 검은 외곽선 */
  private ink(fill: string): void {
    const { g } = this;
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = LINE;
    g.stroke();
  }

  /** 검은 외곽선이 있는 굵은 선 (팔, 촉수) */
  private limb(color: string, width: number, path: () => void): void {
    const { g } = this;
    g.lineCap = 'round';
    g.strokeStyle = INK;
    g.lineWidth = width + LINE * 2;
    path();
    g.stroke();
    g.strokeStyle = color;
    g.lineWidth = width;
    path();
    g.stroke();
  }

  private drawLectern(speaker: number): void {
    const { g, L } = this;
    const c = L.speakers[speaker];
    const w = L.r * 2.1;
    const top = c.y + L.r * 0.8;
    const boxH = L.r * 1.15;
    // 다리
    g.beginPath();
    g.rect(c.x - L.r * 0.18, top + boxH, L.r * 0.36, L.groundY - top - boxH);
    this.ink('#2a2a30');
    g.beginPath();
    g.rect(c.x - L.r * 0.7, L.groundY - L.r * 0.16, L.r * 1.4, L.r * 0.16);
    this.ink('#2a2a30');
    // 상판
    g.beginPath();
    g.rect(c.x - w / 2, top, w, boxH);
    this.ink('#2a2a30');
    g.fillStyle = who(speaker).color;
    g.fillRect(c.x - w / 2 + LINE / 2, top + L.r * 0.25, w - LINE, L.r * 0.22);
    g.fillStyle = '#ffffff';
    g.font = font(700, Math.max(11, L.r * 0.26));
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(who(speaker).name, c.x, top + L.r * 0.85);
  }

  /** 루모: 외눈 외계인 */
  private drawAlien(c: Pt, r: number, throwAmt: number, bump: number, mood: number, now: number): void {
    const { g } = this;
    const bob = Math.sin(now / 400) * r * 0.05;
    const sc = 1 + 0.1 * bump;
    g.save();
    g.translate(c.x, c.y + bob);
    g.rotate(throwAmt * 0.2);
    g.scale(sc, sc);
    // 던지는 촉수
    this.limb(LEFT.color, r * 0.16, () => {
      g.beginPath();
      g.moveTo(r * 0.6, r * 0.3);
      g.quadraticCurveTo(r * 1.15, r * (0.25 - 0.5 * throwAmt), r * 0.95, r * (-0.1 - 0.45 * throwAmt));
    });
    // 더듬이
    g.strokeStyle = INK;
    g.lineWidth = LINE;
    g.beginPath();
    g.moveTo(-r * 0.1, -r * 0.8);
    g.lineTo(-r * 0.25, -r * 1.3);
    g.stroke();
    g.beginPath();
    g.arc(-r * 0.25, -r * 1.35, r * 0.13, 0, Math.PI * 2);
    this.ink(LEFT.color);
    // 몸
    g.beginPath();
    g.ellipse(0, 0, r, r * 0.88, 0, Math.PI, 0);
    g.lineTo(r, r * 1.0);
    g.lineTo(-r, r * 1.0);
    g.closePath();
    this.ink(LEFT.color);
    // 외눈 (통역사 쪽을 본다)
    g.beginPath();
    g.ellipse(r * 0.12, -r * 0.2, r * 0.36, r * (0.34 + 0.06 * mood), 0, 0, Math.PI * 2);
    this.ink('#ffffff');
    g.fillStyle = INK;
    g.beginPath();
    g.arc(r * 0.26, -r * 0.18, r * 0.15, 0, Math.PI * 2);
    g.fill();
    if (mood < -0.2) {
      g.strokeStyle = INK;
      g.lineWidth = LINE + 1;
      g.beginPath();
      g.moveTo(-r * 0.25, -r * 0.66);
      g.lineTo(r * 0.45, -r * 0.5);
      g.stroke();
    }
    // 입
    g.strokeStyle = INK;
    g.lineWidth = LINE;
    g.beginPath();
    g.moveTo(-r * 0.05, r * 0.38);
    g.quadraticCurveTo(r * 0.15, r * 0.38 + r * 0.18 * mood, r * 0.35, r * 0.38);
    g.stroke();
    g.restore();
  }

  /** 한별: 지구 대표 */
  private drawHuman(c: Pt, r: number, throwAmt: number, bump: number, mood: number, now: number): void {
    const { g } = this;
    const bob = Math.sin(now / 430 + 1) * r * 0.04;
    const sc = 1 + 0.08 * bump;
    g.save();
    g.translate(c.x, c.y + bob);
    g.rotate(-throwAmt * 0.15);
    g.scale(sc, sc);
    // 몸
    g.beginPath();
    g.moveTo(-r * 0.75, r * 1.0);
    g.lineTo(-r * 0.62, r * 0.35);
    g.quadraticCurveTo(0, r * 0.12, r * 0.62, r * 0.35);
    g.lineTo(r * 0.75, r * 1.0);
    g.closePath();
    this.ink(RIGHT.color);
    // 던지는 팔
    const hx = -r * (0.98 + 0.1 * throwAmt);
    const hy = r * (0.7 - 0.9 * throwAmt);
    this.limb(RIGHT.color, r * 0.2, () => {
      g.beginPath();
      g.moveTo(-r * 0.5, r * 0.5);
      g.lineTo(hx, hy);
    });
    g.beginPath();
    g.arc(hx, hy, r * 0.14, 0, Math.PI * 2);
    this.ink(SKIN);
    // 머리
    g.beginPath();
    g.arc(0, -r * 0.25, r * 0.5, 0, Math.PI * 2);
    this.ink(SKIN);
    g.fillStyle = INK;
    g.beginPath();
    g.arc(0, -r * 0.36, r * 0.52, Math.PI * 1.02, Math.PI * 1.98);
    g.fill();
    g.beginPath();
    g.arc(-r * 0.18, -r * 0.22, r * 0.055, 0, Math.PI * 2);
    g.arc(r * 0.1, -r * 0.22, r * 0.055, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = LINE - 0.5;
    g.beginPath();
    g.moveTo(-r * 0.2, -r * 0.02);
    g.quadraticCurveTo(-r * 0.05, -r * 0.02 + r * 0.16 * mood, r * 0.1, -r * 0.02);
    g.stroke();
    g.restore();
  }

  /** 가운데의 통역사 (나): 책상 뒤에 앉아 헤드셋을 쓰고 있다. 손은 drawHands 에서 */
  private drawTranslator(now: number): void {
    const { g, L, W, H } = this;
    const { body } = L;
    const r = L.r * 0.85;
    const sh = { x: body.x, y: body.y - r * 0.3 };
    // 팔
    for (const lane of [0, 1]) {
      const hnd = L.hands[lane];
      const side = lane === 0 ? -1 : 1;
      this.limb('#3a3a42', r * 0.26, () => {
        g.beginPath();
        g.moveTo(sh.x + side * r * 0.55, sh.y);
        g.quadraticCurveTo(sh.x + side * r * 1.2, sh.y + r * 0.35, hnd.x, hnd.y + L.orbR * 0.5);
      });
    }
    // 몸통
    g.beginPath();
    g.ellipse(body.x, body.y + r * 0.6, r * 0.8, r * 1.0, 0, Math.PI, 0);
    g.closePath();
    this.ink('#3a3a42');
    // 머리
    const bob = Math.sin(now / 380) * 1.5;
    const hy = body.y - r * 0.95 + bob;
    g.beginPath();
    g.arc(body.x, hy, r * 0.52, 0, Math.PI * 2);
    this.ink(SKIN);
    g.fillStyle = INK;
    g.beginPath();
    g.arc(body.x, hy - r * 0.1, r * 0.54, Math.PI * 1.05, Math.PI * 1.95);
    g.fill();
    g.beginPath();
    g.arc(body.x - r * 0.17, hy + r * 0.02, 2.5, 0, Math.PI * 2);
    g.arc(body.x + r * 0.17, hy + r * 0.02, 2.5, 0, Math.PI * 2);
    g.fill();
    // 헤드셋
    g.strokeStyle = INK;
    g.lineWidth = LINE + 1;
    g.beginPath();
    g.arc(body.x, hy, r * 0.62, Math.PI * 1.08, Math.PI * 1.92);
    g.stroke();
    for (const side of [-1, 1]) {
      g.beginPath();
      g.ellipse(body.x + side * r * 0.58, hy + r * 0.05, r * 0.15, r * 0.24, 0, 0, Math.PI * 2);
      this.ink('#ffffff');
    }
    g.strokeStyle = INK;
    g.lineWidth = LINE - 1;
    g.beginPath();
    g.moveTo(body.x + r * 0.6, hy + r * 0.25);
    g.quadraticCurveTo(body.x + r * 0.45, hy + r * 0.55, body.x + r * 0.12, hy + r * 0.42);
    g.stroke();
    // 책상
    g.beginPath();
    g.rect(W * 0.5 - Math.min(W * 0.32, H * 0.5), L.deskY, Math.min(W * 0.64, H), L.groundY - L.deskY);
    this.ink('#2a2a30');
  }

  private drawHands(now: number): void {
    const { g, L, s } = this;
    for (const lane of [0, 1]) {
      const hnd = L.hands[lane];
      const pressed = s.pressed[lane];
      const caught = Math.max(0, 1 - (now - this.caughtAt[lane]) / 160);
      const sc = (pressed ? 0.86 : 1) + 0.18 * caught;
      g.beginPath();
      g.arc(hnd.x, hnd.y + L.orbR * 0.15, L.orbR * 0.78 * sc, 0, Math.PI * 2);
      this.ink(pressed ? '#d99a6c' : SKIN);
      // 키 안내 (키보드일 때 책상 위 키캡)
      if (!this.touchUI) {
        const kx = hnd.x;
        const ky = L.deskY + (L.groundY - L.deskY) / 2;
        const k = Math.max(18, L.orbR * 1.2);
        roundRect(g, kx - k / 2, ky - k / 2 + (pressed ? 2 : 0), k, k, 4);
        g.fillStyle = pressed ? who(lane).color : '#ffffff';
        g.fill();
        g.fillStyle = pressed ? '#ffffff' : INK;
        g.font = font(700, k * 0.55);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(lane === 0 ? 'F' : 'J', kx, ky + (pressed ? 3 : 1));
      }
    }
  }

  // ───────────────────────── HUD ─────────────────────────

  private drawHud(now: number, t: number): void {
    const { g, W, H, L, s } = this;
    const song = s.opts.song;

    g.fillStyle = withAlpha(INK, 0.12);
    g.fillRect(0, 0, W, 4);
    g.fillStyle = INK;
    g.fillRect(0, 0, W * Math.max(0, Math.min(1, t / song.length)), 4);

    // 점수
    g.save();
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    g.fillStyle = INK;
    g.font = font(700, 24);
    g.fillText(String(s.score.score()).padStart(7, '0'), W - 16, 30);
    g.font = font(500, 13);
    g.fillStyle = withAlpha(INK, 0.6);
    g.fillText(`${s.score.accuracy().toFixed(2)}%`, W - 16, 52);
    if (s.settings.autoplay) g.fillText('오토플레이', W - 16, 70);
    g.restore();

    this.drawTrust();
    this.drawSubtitle(t);

    // 콤보 (통역사 머리 위)
    if (s.score.combo >= 2) {
      g.save();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = INK;
      g.font = font(400, 30, DISPLAY);
      g.fillText(`${s.score.combo}`, L.body.x, L.body.y - L.r * 2.1);
      g.font = font(600, 11);
      g.fillStyle = withAlpha(INK, 0.55);
      g.fillText('콤보', L.body.x, L.body.y - L.r * 2.1 + 21);
      g.restore();
    }

    this.drawJudge(now);

    // 시작 안내
    if (t < 0.6) {
      const a = Math.min(1, (0.6 - t) / 0.5);
      g.save();
      g.globalAlpha = a;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = withAlpha(INK, 0.6);
      g.font = font(700, 15);
      g.fillText(this.episode.label, W / 2, H * 0.3);
      g.fillStyle = INK;
      g.font = font(400, L.portrait ? 30 : 40, DISPLAY);
      g.fillText(this.episode.title, W / 2, H * 0.3 + 38);
      g.font = font(600, 15);
      g.fillText(
        this.touchUI ? '왼쪽에서 온 말은 화면 왼쪽, 오른쪽에서 온 말은 화면 오른쪽' : '왼쪽에서 온 말은 F, 오른쪽에서 온 말은 J',
        W / 2,
        H * 0.3 + 78,
      );
      g.restore();
    }

    if (s.state === 'countdown') {
      g.fillStyle = withAlpha(PAPER, 0.75);
      g.fillRect(0, 0, W, H);
      g.fillStyle = INK;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = font(400, 80, DISPLAY);
      g.fillText(String(Math.max(1, Math.ceil((s.countdownEnd - now) / 1000))), W / 2, H / 2);
    }

    if (s.state === 'finished') {
      const r = s.result();
      const text = this.episode.outcomes[this.tier()];
      g.save();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = font(400, L.portrait ? 24 : 32, DISPLAY);
      const w = Math.min(W - 24, g.measureText(text).width + 64);
      const top = H * 0.27;
      g.beginPath();
      g.rect(W / 2 - w / 2, top, w, r.fullCombo ? 96 : 70);
      this.ink('#ffffff');
      g.fillStyle = INK;
      g.fillText(text, W / 2, top + 36);
      if (r.fullCombo) {
        g.font = font(700, 15);
        g.fillText(r.allPerfect ? '올 퍼펙트' : '풀 콤보', W / 2, top + 72);
      }
      g.restore();
    }
  }

  private drawJudge(now: number): void {
    const jd = this.judge;
    if (!jd || now - jd.at >= 500) return;
    const { g, L, H } = this;
    const hand = L.hands[jd.lane] ?? L.hands[0];
    const p = (now - jd.at) / 500;
    const y = hand.y - H * 0.1 - 8 * (1 - Math.pow(1 - Math.min(1, p * 4), 3));
    const [label, color] = JUDGE_STYLE[jd.j];
    g.save();
    g.globalAlpha = 1 - Math.max(0, (p - 0.6) / 0.4);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = font(400, 28, DISPLAY);
    g.fillStyle = color;
    g.fillText(label, hand.x, y);
    if (jd.j === 'great' || jd.j === 'good') {
      g.font = font(700, 12);
      g.fillStyle = withAlpha(INK, 0.7);
      g.fillText(jd.dt < 0 ? '빠름' : '느림', hand.x, y + 24);
    }
    g.restore();
  }

  private drawTrust(): void {
    const { g, W, L } = this;
    const w = Math.min(220, W * (L.portrait ? 0.4 : 0.22));
    const x = L.portrait ? 66 : W / 2 - w / 2;
    const y = 26;
    g.save();
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = font(700, 12);
    g.fillStyle = INK;
    g.fillText('신뢰도', x, y);
    const bx = x + 44;
    const bw = w - 44;
    g.fillStyle = '#ffffff';
    g.fillRect(bx, y - 6, bw, 12);
    const v = this.trust / 100;
    g.fillStyle = v >= 0.75 ? '#1f7a3a' : v >= 0.45 ? '#e6a100' : MISS_RED;
    g.fillRect(bx, y - 6, bw * v, 12);
    g.strokeStyle = INK;
    g.lineWidth = 2;
    g.strokeRect(bx, y - 6, bw, 12);
    g.restore();
  }

  /** 지금 오가는 말의 자막: 받은 글자는 또렷하게, 놓친 글자는 오역, 아직 안 온 글자는 점 */
  private drawSubtitle(t: number): void {
    const { g, W, L } = this;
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
    const speaker = who(ph.speaker);
    const segs: Array<[string, string]> = [];
    for (const idx of ph.notes) {
      const n = this.talk[idx];
      const st = this.status[idx];
      if (st === 'hit') segs.push([n.text, '#ffffff']);
      else if (st === 'miss') segs.push([garble(n.text), '#ff6f86']);
      else segs.push([n.text.replace(/\S/gu, '·'), 'rgba(255,255,255,0.35)']);
    }
    const size = L.portrait ? 17 : 20;
    const y = L.portrait ? 84 : 76;
    g.save();
    g.font = font(600, size);
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    const label = `${speaker.name}  `;
    const labelW = g.measureText(label).width;
    const total = labelW + segs.reduce((sum, [txt]) => sum + g.measureText(txt).width, 0);
    const pw = Math.min(W - 24, total + 32);
    g.fillStyle = INK;
    g.fillRect(W / 2 - pw / 2, y - size * 0.95, pw, size * 1.9);
    let x = W / 2 - total / 2;
    g.fillStyle = speaker.tint;
    g.fillText(label, x, y);
    x += labelW;
    for (const [txt, col] of segs) {
      g.fillStyle = col;
      g.fillText(txt, x, y);
      x += g.measureText(txt).width;
    }
    g.restore();
  }
}

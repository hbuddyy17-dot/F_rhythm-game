// 🗣️🤹 통역 모드: 양쪽 화자가 던지는 "말 구슬"을 박자에 맞춰 받아 반대편에 건네준다.
//  - 왼쪽 화자(루모)가 던진 말은 왼손(F), 오른쪽 화자(한별)가 던진 말은 오른손(J)으로 받는다
//  - 포물선에서 구슬의 위치 = 남은 시간. 손에 닿는 순간 누르면 된다
//  - 롱노트 = 무거운 말: 끝까지 쥐고 있다가 건넨다
//  - 놓치면 구슬이 깨지고 자막이 오역(###)으로 바뀌며 신뢰도가 떨어진다

import { judgeCount } from '../../chart/types';
import { easeOut, withAlpha, type GameSong } from '../field';
import type { Judgment } from '../judge';
import type { ModeOptions } from '../lane-game';
import { drawCountdown, drawJudgeText, drawScore, RhythmSession, type NoteState, type SessionView } from '../session';
import { episodeFor, garble, LEFT, RIGHT, type Episode } from './script';
import { toConversation, type Phrase, type TalkNote } from './talk-chart';

const LEFT_KEYS = ['KeyF', 'KeyD', 'KeyS', 'ArrowLeft'];
const RIGHT_KEYS = ['KeyJ', 'KeyK', 'KeyL', 'ArrowRight'];
const PASS_MS = 480;
const SHATTER_MS = 380;

export function createTalkGame(container: HTMLElement, opts: ModeOptions): RhythmSession {
  const episode = episodeFor(opts.song.id);
  const conv = toConversation(opts.chart.notes, 60 / opts.song.bpm, episode);
  return new RhythmSession(
    container,
    { ...opts, notes: conv.notes, laneCount: 2, chartKind: opts.chart.difficulty, recordId: `talk:${opts.song.id}` },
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
  r: number;
  orbR: number;
  arcH: number;
  groundY: number;
}

type Fx =
  | { kind: 'pass'; idx: number; start: number; from: Pt; to: Pt; speaker: 0 | 1 }
  | { kind: 'fall'; idx: number; start: number; from: Pt; speaker: 0 | 1 };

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
  private readonly stars: Array<[number, number, number]> = [];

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
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 90; i++) this.stars.push([rnd(), rnd() * 0.75, rnd()]);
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
    const tier = this.trust >= 75 ? 0 : this.trust >= 45 ? 1 : 2;
    return `${this.episode.label} · ${this.episode.title} — ${this.episode.outcomes[tier]} (신뢰도 ${Math.round(this.trust)})`;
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
      r,
      orbR: Math.max(12, Math.min(W, H) * 0.028),
      arcH: H * (portrait ? 0.26 : 0.3),
      groundY: H * 0.9,
    };
  };

  // ───────────────────────── 좌표 ─────────────────────────

  /** 공중에 떠 있는 구슬의 위치 (p: 0 던짐 → 1 손에 도착, 1 이후는 계속 떨어짐) */
  private orbAt(n: TalkNote, p: number): Pt {
    const a = this.L.throwFrom[n.speaker];
    const b = this.L.hands[n.lane];
    const cross = n.speaker !== n.lane;
    const h = this.L.arcH * (cross ? 1.18 : 1);
    return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p - h * 4 * p * (1 - p) };
  }

  private progress(n: TalkNote, t: number): number {
    return (t - (n.time - this.flight)) / this.flight;
  }

  // ───────────────────────── 판정 연출 ─────────────────────────

  onJudge(n: NoteState, j: Judgment, _dt: number, tail: boolean): void {
    const meta = this.talk[n.index];
    const now = performance.now();
    this.trust = Math.max(0, Math.min(100, this.trust + (j === 'perfect' ? 2 : j === 'great' ? 1.5 : j === 'good' ? 0.5 : -5)));
    const hand = this.L.hands[n.lane];
    const receiver = meta.speaker === 0 ? 1 : 0;
    const to = { x: this.L.speakers[receiver].x, y: this.L.speakers[receiver].y - this.L.r * 1.25 };

    if (j === 'miss') {
      if (this.fx.some((f) => f.idx === n.index)) return;
      this.status[n.index] = 'miss';
      const from = tail ? hand : this.orbAt(meta, Math.min(1.2, this.progress(meta, this.s.songTime)));
      this.fx.push({ kind: 'fall', idx: n.index, start: now, from, speaker: meta.speaker });
      return;
    }
    if (!tail) {
      this.status[n.index] = 'hit';
      this.caughtAt[n.lane] = now;
    }
    if (tail || !n.hold) this.fx.push({ kind: 'pass', idx: n.index, start: now, from: hand, to, speaker: meta.speaker });
  }

  // ───────────────────────── 그리기 ─────────────────────────

  draw(now: number): void {
    const { g, L, s } = this;
    const t = s.songTime;
    const song = s.opts.song;
    const spb = 60 / song.bpm;
    const beat = (t - song.firstBeat) / spb;
    const frac = beat - Math.floor(beat);
    const pulse = t >= 0 && t < song.length ? Math.exp(-frac * 5) : 0;
    const mood = (this.trust - 50) / 50;

    this.drawBackground(pulse);

    // 화자별 최근 던지기 → 팔 동작
    const throwAmt = [0, 0];
    const flying: TalkNote[] = [];
    for (let i = s.firstActive; i < this.talk.length; i++) {
      const n = this.talk[i];
      const launch = n.time - this.flight;
      if (launch > t) break;
      const st = s.notes[i];
      if (st.done || st.holding) continue;
      throwAmt[n.speaker] = Math.max(throwAmt[n.speaker], 1 - Math.min(1, (t - launch) / 0.25));
      flying.push(n);
    }

    // 궤적 가이드 (같은 쪽 길은 항상, 엇갈린 길은 쓸 때만)
    for (const sp of [0, 1] as const) this.drawArcGuide(sp, sp, 0.1);
    const crossUsed = new Set(flying.filter((n) => n.speaker !== n.lane).map((n) => n.speaker));
    for (const sp of crossUsed) this.drawArcGuide(sp, 1 - sp, 0.07);

    // 화자
    const bump0 = Math.max(0, 1 - (now - this.arrived[0]) / 250);
    const bump1 = Math.max(0, 1 - (now - this.arrived[1]) / 250);
    this.drawAlien(L.speakers[0], L.r, throwAmt[0], bump0, mood, pulse, now);
    this.drawHuman(L.speakers[1], L.r, throwAmt[1], bump1, mood, now);
    this.drawTranslatorBody(now, pulse);

    // 손에 다가오는 구슬 표시 (착지 링)
    for (const lane of [0, 1]) {
      const next = this.nextIncoming(lane, t);
      if (!next) continue;
      const left = next.time - t;
      if (left > 0.6 || left < -0.05) continue;
      const k = Math.max(0, left / 0.6);
      const col = next.speaker === 0 ? LEFT.color : RIGHT.color;
      g.strokeStyle = withAlpha(col, 0.25 + 0.6 * (1 - k));
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(L.hands[lane].x, L.hands[lane].y, L.orbR * (1.15 + 2.2 * k), 0, Math.PI * 2);
      g.stroke();
    }

    // 날아오는 구슬
    for (const n of flying) {
      const p = this.progress(n, t);
      this.drawOrb(this.orbAt(n, Math.min(p, 1.25)), n, 1);
    }
    // 쥐고 있는 무거운 말 (롱노트)
    for (let i = s.firstActive; i < this.talk.length; i++) {
      const st = s.notes[i];
      if (st.time > t) break;
      if (!st.holding) continue;
      const n = this.talk[i];
      const hand = L.hands[n.lane];
      const prog = Math.min(1, (t - n.time) / n.dur);
      this.drawOrb(hand, n, 1 + 0.06 * Math.sin(now / 60));
      g.strokeStyle = '#ffffff';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(hand.x, hand.y, L.orbR * 1.7, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
      g.stroke();
    }

    this.drawFx(now);
    this.drawHands(now);
    this.drawHud(now, t);
  }

  private nextIncoming(lane: number, t: number): TalkNote | null {
    for (let i = this.s.firstActive; i < this.talk.length; i++) {
      const st = this.s.notes[i];
      if (st.time > t + 0.7) break;
      if (st.lane === lane && st.head === null) return this.talk[i];
    }
    return null;
  }

  private drawBackground(pulse: number): void {
    const { g, W, H, L } = this;
    const song = this.s.opts.song;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#070716');
    sky.addColorStop(0.65, '#151035');
    sky.addColorStop(1, '#22123a');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    for (const [x, y, b] of this.stars) {
      g.fillStyle = `rgba(255,255,255,${0.25 + 0.5 * b * (0.7 + 0.3 * pulse)})`;
      g.fillRect(x * W, y * H, b > 0.8 ? 2 : 1.2, b > 0.8 ? 2 : 1.2);
    }
    const glow = g.createRadialGradient(W / 2, L.groundY, 0, W / 2, L.groundY, Math.max(W, H) * 0.7);
    glow.addColorStop(0, withAlpha(song.accent, 0.18 + 0.2 * pulse));
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);
    // 바닥
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, L.groundY, W, H - L.groundY);
    g.fillStyle = withAlpha(song.accent, 0.3 + 0.3 * pulse);
    g.fillRect(0, L.groundY - 1, W, 2);
    // 화자 발판
    for (const sp of L.speakers) {
      g.fillStyle = 'rgba(255,255,255,0.06)';
      g.beginPath();
      g.ellipse(sp.x, sp.y + L.r * 1.5, L.r * 1.3, L.r * 0.25, 0, 0, Math.PI * 2);
      g.fill();
    }
    if (this.touchUI && this.s.songTime < 1) {
      g.fillStyle = 'rgba(255,255,255,0.06)';
      g.fillRect(W / 2 - 1, 0, 2, H);
    }
  }

  private drawArcGuide(speaker: 0 | 1, lane: number, alpha: number): void {
    const { g } = this;
    const fake = { speaker, lane } as TalkNote;
    g.fillStyle = withAlpha(speaker === 0 ? LEFT.color : RIGHT.color, alpha);
    for (let p = 0.04; p < 1; p += 0.04) {
      const pt = this.orbAt(fake, p);
      g.beginPath();
      g.arc(pt.x, pt.y, 2, 0, Math.PI * 2);
      g.fill();
    }
  }

  private drawOrb(at: Pt, n: TalkNote, scale: number, alpha = 1): void {
    const { g, L } = this;
    const col = n.speaker === 0 ? LEFT.color : RIGHT.color;
    const r = L.orbR * scale * (n.dur > 0 ? 1.3 : 1);
    g.save();
    g.globalAlpha = alpha;
    g.shadowColor = col;
    g.shadowBlur = 16;
    const grd = g.createRadialGradient(at.x - r * 0.35, at.y - r * 0.35, r * 0.1, at.x, at.y, r);
    grd.addColorStop(0, '#ffffff');
    grd.addColorStop(0.45, col);
    grd.addColorStop(1, withAlpha(col, 0.55));
    g.fillStyle = grd;
    g.beginPath();
    g.arc(at.x, at.y, r, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
    if (n.dur > 0) {
      g.strokeStyle = withAlpha('#ffffff', 0.8);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(at.x, at.y, r + 4, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = 'rgba(15,10,40,0.85)';
    g.font = `800 ${Math.round(r * 1.05)}px system-ui, sans-serif`;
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
        this.drawOrb({ x, y }, n, 1 - 0.6 * p, 1 - 0.7 * p * p);
        keep.push(f);
      } else {
        const tau = age / 1000;
        const grav = this.H * 4;
        const y = f.from.y + 0.5 * grav * tau * tau;
        const hitT = Math.sqrt(Math.max(0, (2 * (L.groundY - f.from.y)) / grav));
        if (tau < hitT) {
          this.drawOrb({ x: f.from.x, y }, n, 1, 0.55);
          keep.push(f);
        } else {
          const sp = (age - hitT * 1000) / SHATTER_MS;
          if (sp >= 1) continue;
          const col = n.speaker === 0 ? LEFT.color : RIGHT.color;
          g.fillStyle = withAlpha(col, 1 - sp);
          for (let k = 0; k < 8; k++) {
            const a = Math.PI + (k / 7) * Math.PI;
            const d = L.orbR * (0.5 + 2.5 * easeOut(sp));
            g.fillRect(f.from.x + Math.cos(a) * d - 3, L.groundY + Math.sin(a) * d * 0.7 - 3, 6, 6);
          }
          keep.push(f);
        }
      }
    }
    this.fx = keep;
  }

  // ───────────────────────── 캐릭터 ─────────────────────────

  /** 루모: 빛나는 해파리 같은 외계 종족 */
  private drawAlien(c: Pt, r: number, throwAmt: number, bump: number, mood: number, pulse: number, now: number): void {
    const { g } = this;
    const bob = Math.sin(now / 400) * r * 0.05;
    const sc = 1 + 0.12 * bump;
    const lean = throwAmt * 0.25;
    g.save();
    g.translate(c.x, c.y + bob);
    g.rotate(lean);
    g.scale(sc, sc);
    // 촉수
    g.strokeStyle = withAlpha(LEFT.color, 0.7);
    g.lineWidth = r * 0.12;
    g.lineCap = 'round';
    for (let k = -1; k <= 1; k++) {
      g.beginPath();
      g.moveTo(k * r * 0.5, r * 0.7);
      const w = Math.sin(now / 250 + k) * r * 0.25;
      g.quadraticCurveTo(k * r * 0.6 + w, r * 1.1, k * r * 0.4 - w, r * 1.45);
      g.stroke();
    }
    // 던지는 팔(촉수)
    g.beginPath();
    g.moveTo(r * 0.7, r * 0.2);
    g.quadraticCurveTo(r * 1.1, r * (0.2 - 0.5 * throwAmt), r * 0.95, r * (-0.1 - 0.4 * throwAmt));
    g.stroke();
    // 몸통
    g.shadowColor = LEFT.color;
    g.shadowBlur = 20;
    const body = g.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.1, 0, 0, r * 1.1);
    body.addColorStop(0, '#e9fdff');
    body.addColorStop(0.5, LEFT.color);
    body.addColorStop(1, '#7b5cff');
    g.fillStyle = body;
    g.beginPath();
    g.ellipse(0, 0, r, r * 0.85, 0, Math.PI, 0);
    g.quadraticCurveTo(r, r * 0.75, 0, r * 0.75);
    g.quadraticCurveTo(-r, r * 0.75, -r, 0);
    g.fill();
    g.shadowBlur = 0;
    // 더듬이
    g.strokeStyle = '#bfefff';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -r * 0.8);
    g.lineTo(r * 0.1, -r * 1.25);
    g.stroke();
    g.fillStyle = withAlpha('#ffffff', 0.5 + 0.5 * pulse);
    g.beginPath();
    g.arc(r * 0.1, -r * 1.3, r * (0.1 + 0.05 * pulse), 0, Math.PI * 2);
    g.fill();
    // 눈 (기분에 따라 모양이 바뀜)
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.ellipse(r * 0.1, -r * 0.2, r * 0.32, r * (0.3 + 0.06 * mood), 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#1b1040';
    g.beginPath();
    g.arc(r * 0.22, -r * 0.18, r * 0.15, 0, Math.PI * 2);
    g.fill();
    if (mood < -0.2) {
      // 찡그린 눈썹
      g.strokeStyle = '#1b1040';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(-r * 0.2, -r * 0.6);
      g.lineTo(r * 0.4, -r * 0.48);
      g.stroke();
    }
    g.restore();
  }

  /** 한별: 지구 대표 */
  private drawHuman(c: Pt, r: number, throwAmt: number, bump: number, mood: number, now: number): void {
    const { g } = this;
    const bob = Math.sin(now / 430 + 1) * r * 0.04;
    const sc = 1 + 0.1 * bump;
    g.save();
    g.translate(c.x, c.y + bob);
    g.rotate(-throwAmt * 0.18);
    g.scale(sc, sc);
    // 몸 (정장)
    g.fillStyle = '#2f3a5c';
    g.beginPath();
    g.moveTo(-r * 0.75, r * 1.45);
    g.lineTo(-r * 0.6, r * 0.35);
    g.quadraticCurveTo(0, r * 0.15, r * 0.6, r * 0.35);
    g.lineTo(r * 0.75, r * 1.45);
    g.closePath();
    g.fill();
    g.fillStyle = RIGHT.color;
    g.beginPath();
    g.moveTo(0, r * 0.35);
    g.lineTo(r * 0.12, r * 0.6);
    g.lineTo(0, r * 1.0);
    g.lineTo(-r * 0.12, r * 0.6);
    g.closePath();
    g.fill();
    // 던지는 팔
    g.strokeStyle = '#2f3a5c';
    g.lineWidth = r * 0.22;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-r * 0.55, r * 0.5);
    g.lineTo(-r * (0.95 + 0.1 * throwAmt), r * (0.75 - 0.9 * throwAmt));
    g.stroke();
    g.fillStyle = '#f1c7a5';
    g.beginPath();
    g.arc(-r * (0.95 + 0.1 * throwAmt), r * (0.75 - 0.9 * throwAmt), r * 0.13, 0, Math.PI * 2);
    g.fill();
    // 머리
    g.fillStyle = '#f1c7a5';
    g.beginPath();
    g.arc(0, -r * 0.25, r * 0.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#2a1d1a';
    g.beginPath();
    g.arc(0, -r * 0.38, r * 0.52, Math.PI * 1.05, Math.PI * 1.95);
    g.fill();
    // 얼굴
    g.fillStyle = '#2a1d1a';
    g.beginPath();
    g.arc(-r * 0.18, -r * 0.25, r * 0.05, 0, Math.PI * 2);
    g.arc(r * 0.1, -r * 0.25, r * 0.05, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#7a3b2e';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-r * 0.18, -r * 0.05);
    g.quadraticCurveTo(-r * 0.04, -r * 0.05 + r * 0.14 * mood, r * 0.1, -r * 0.05);
    g.stroke();
    g.restore();
  }

  /** 가운데의 통역사 (나) — 헤드셋을 쓴 몸통. 손은 drawHands 에서 */
  private drawTranslatorBody(now: number, pulse: number): void {
    const { g, L } = this;
    const { body } = L;
    const r = L.r * 0.85;
    const song = this.s.opts.song;
    const sh = { x: body.x, y: body.y - r * 0.3 };
    // 팔
    g.strokeStyle = '#3b2f63';
    g.lineCap = 'round';
    g.lineWidth = r * 0.28;
    for (const lane of [0, 1]) {
      const hnd = L.hands[lane];
      const side = lane === 0 ? -1 : 1;
      g.beginPath();
      g.moveTo(sh.x + side * r * 0.55, sh.y);
      g.quadraticCurveTo(sh.x + side * r * 1.2, sh.y + r * 0.3, hnd.x, hnd.y + L.orbR * 0.6);
      g.stroke();
    }
    // 몸통
    g.fillStyle = '#3b2f63';
    g.beginPath();
    g.ellipse(body.x, body.y + r * 0.6, r * 0.8, r * 1.0, 0, Math.PI, 0);
    g.fill();
    g.fillStyle = withAlpha(song.accent, 0.9);
    g.fillRect(body.x - r * 0.08, body.y - r * 0.35, r * 0.16, r * 0.9);
    // 머리
    const bob = Math.sin(now / 380) * 1.5;
    g.fillStyle = '#ffd9bd';
    g.beginPath();
    g.arc(body.x, body.y - r * 0.95 + bob, r * 0.52, 0, Math.PI * 2);
    g.fill();
    // 헤드셋
    g.strokeStyle = '#e8e8ff';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(body.x, body.y - r * 0.95 + bob, r * 0.6, Math.PI * 1.1, Math.PI * 1.9);
    g.stroke();
    g.fillStyle = withAlpha(song.accent2, 0.7 + 0.3 * pulse);
    for (const side of [-1, 1]) {
      g.beginPath();
      g.ellipse(body.x + side * r * 0.58, body.y - r * 0.9 + bob, r * 0.14, r * 0.22, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#2a1d1a';
    g.beginPath();
    g.arc(body.x - r * 0.17, body.y - r * 0.95 + bob, 2.5, 0, Math.PI * 2);
    g.arc(body.x + r * 0.17, body.y - r * 0.95 + bob, 2.5, 0, Math.PI * 2);
    g.fill();
  }

  private drawHands(now: number): void {
    const { g, L, s } = this;
    for (const lane of [0, 1]) {
      const hnd = L.hands[lane];
      const pressed = s.pressed[lane];
      const caught = Math.max(0, 1 - (now - this.caughtAt[lane]) / 180);
      const sc = 1 + (pressed ? 0.12 : 0) + 0.15 * caught;
      const col = lane === 0 ? LEFT.color : RIGHT.color;
      g.save();
      g.shadowColor = col;
      g.shadowBlur = pressed ? 22 : 8;
      g.fillStyle = pressed ? '#ffffff' : '#ffd9bd';
      g.beginPath();
      g.arc(hnd.x, hnd.y + L.orbR * 0.55, L.orbR * 0.75 * sc, 0, Math.PI);
      g.fill();
      g.restore();
      g.strokeStyle = withAlpha(col, pressed ? 0.9 : 0.35);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(hnd.x, hnd.y, L.orbR * 1.15, 0, Math.PI * 2);
      g.stroke();
    }
  }

  // ───────────────────────── HUD ─────────────────────────

  private drawHud(now: number, t: number): void {
    const { g, W, H, L, s } = this;
    const song = s.opts.song;

    // 진행 바
    g.fillStyle = 'rgba(255,255,255,0.1)';
    g.fillRect(0, 0, W, 4);
    g.fillStyle = song.accent;
    g.fillRect(0, 0, W * Math.max(0, Math.min(1, t / song.length)), 4);

    drawScore(g, s, W - 16, 30, 'right', song.accent2);
    this.drawTrust();
    this.drawSubtitle(t);

    // 콤보 (통역사 머리 위)
    if (s.score.combo >= 2) {
      g.save();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.font = '800 22px system-ui, sans-serif';
      g.fillText(`${s.score.combo}`, L.body.x, L.body.y - L.r * 2.05);
      g.font = '600 10px system-ui, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.fillText('COMBO', L.body.x, L.body.y - L.r * 2.05 + 17);
      g.restore();
    }

    if (s.lastJudge) {
      const hnd = L.hands[s.lastJudge.lane] ?? L.hands[0];
      drawJudgeText(g, s, now, hnd.x, hnd.y - H * 0.09, '오역!');
    }

    // 시작 안내: 에피소드 제목 + 조작법
    if (t < 0.6) {
      const a = Math.min(1, (0.6 - t) / 0.5);
      g.save();
      g.globalAlpha = a;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = song.accent2;
      g.font = '700 15px system-ui, sans-serif';
      g.fillText(this.episode.label, W / 2, H * 0.3);
      g.fillStyle = '#fff';
      g.font = `900 ${L.portrait ? 26 : 34}px system-ui, sans-serif`;
      g.fillText(this.episode.title, W / 2, H * 0.3 + 34);
      g.font = '600 14px system-ui, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.fillText(`${LEFT.name}의 말은 왼손, ${RIGHT.name}의 말은 오른손으로 받아 건네주세요`, W / 2, H * 0.3 + 70);
      g.font = '800 16px system-ui, sans-serif';
      for (const lane of [0, 1]) {
        g.fillStyle = lane === 0 ? LEFT.color : RIGHT.color;
        const label = this.touchUI ? (lane === 0 ? '◀ 왼쪽 터치' : '오른쪽 터치 ▶') : lane === 0 ? 'F' : 'J';
        g.fillText(label, L.hands[lane].x, L.hands[lane].y + L.orbR * 2.6);
      }
      g.restore();
    }

    drawCountdown(g, s, now, W, H);

    if (s.state === 'finished') {
      const r = s.result();
      g.save();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.fillRect(0, H * 0.3, W, 90);
      g.font = `900 ${L.portrait ? 22 : 30}px system-ui, sans-serif`;
      g.fillStyle = '#fff';
      const tier = this.trust >= 75 ? 0 : this.trust >= 45 ? 1 : 2;
      g.fillText(this.episode.outcomes[tier], W / 2, H * 0.3 + 32);
      if (r.fullCombo) {
        g.font = '800 16px system-ui, sans-serif';
        g.fillStyle = song.accent2;
        g.fillText(r.allPerfect ? 'ALL PERFECT' : 'FULL COMBO', W / 2, H * 0.3 + 66);
      }
      g.restore();
    }
  }

  private drawTrust(): void {
    const { g, W, L } = this;
    const w = Math.min(220, W * (L.portrait ? 0.36 : 0.22));
    const x = L.portrait ? 66 : W / 2 - w / 2;
    const y = 22;
    g.save();
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = '700 11px system-ui, sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillText('신뢰도', x, y - 1);
    const bx = x + 40;
    const bw = w - 40;
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(bx, y - 4, bw, 8);
    const v = this.trust / 100;
    g.fillStyle = v >= 0.75 ? '#7affc1' : v >= 0.45 ? '#ffd166' : '#ff5a6e';
    g.fillRect(bx, y - 4, bw * v, 8);
    g.restore();
  }

  /** 지금 오가는 말의 자막: 받은 글자는 또렷하게, 놓친 글자는 오역, 아직 안 온 글자는 점 */
  private drawSubtitle(t: number): void {
    const { g, W, L } = this;
    // 지금 받고 있는 말(가장 최근에 손에 도착한 구슬의 문장). 아직 하나도 안 왔으면 막 던진 문장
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
    const who = ph.speaker === 0 ? LEFT : RIGHT;
    const segs: Array<[string, string]> = [];
    for (const idx of ph.notes) {
      const n = this.talk[idx];
      const st = this.status[idx];
      if (st === 'hit') segs.push([n.text, '#ffffff']);
      else if (st === 'miss') segs.push([garble(n.text), '#ff5a6e']);
      else segs.push([n.text.replace(/\S/gu, '·'), 'rgba(255,255,255,0.3)']);
    }
    const size = L.portrait ? 17 : 20;
    const y = L.portrait ? 78 : 70;
    g.save();
    g.font = `700 ${size}px system-ui, sans-serif`;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    const label = `${who.name}  `;
    const labelW = g.measureText(label).width;
    const total = labelW + segs.reduce((sum, [txt]) => sum + g.measureText(txt).width, 0);
    const pw = Math.min(W - 24, total + 36);
    g.fillStyle = 'rgba(8,6,24,0.72)';
    g.strokeStyle = withAlpha(who.color, 0.5);
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(W / 2 - pw / 2, y - size, pw, size * 2, 12);
    g.fill();
    g.stroke();
    let x = W / 2 - total / 2;
    g.fillStyle = who.color;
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

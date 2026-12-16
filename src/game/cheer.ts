// 6레인 모드 양옆의 작은 응원단: 왼쪽은 그 곡 에피소드의 외계인, 오른쪽은 한별.
//  - 박자에 맞춰 둠칫둠칫 (몸 들썩, 팔 흔들기, 마디마다 폴짝)
//  - 가끔 5초쯤 말풍선으로 응원 (콤보 기념, 곡 시작, 한동안 조용할 때)
//  - 놓치면 잠깐 시무룩
// 캐릭터는 작은 픽셀 캔버스에 그린 뒤 확대해서 붙인다 (통역 모드와 같은 그림).

import { font, INK, WHITE } from '../ui/theme';
import { drawAlien, drawHuman } from './talk/characters';
import { episodeFor, type Character } from './talk/script';

const PX = 56; // 픽셀 캔버스 크기
const BUBBLE_MS = 5000;

const ALIEN_CHEERS = [
  '리듬 최고야!',
  '손이 춤춘다!',
  '우리 별까지 들려!',
  '그 박자 좋아!',
  '조금만 더!',
  '반짝반짝해!',
  '나도 따라 칠래!',
  '귀가 행복해',
  '멋지다, 지구인!',
  '한 번 더 가자!',
  '박수 짝짝짝!',
  '대단해!',
];
const HUMAN_CHEERS = [
  '좋아, 그대로!',
  '완전 잘하는데?',
  '침착하게!',
  '이 부분 신난다',
  '와, 빠르다!',
  '할 수 있어!',
  '같이 가자!',
  '박자 딱 맞아!',
  '숨 한 번 쉬고!',
  '최고야!',
  '끝까지 힘내!',
  '멋져요!',
];
const MISS_LINES = ['괜찮아!', '다시 가자!', '앗, 아깝다!', '신경 쓰지 마!'];

interface Bubble {
  who: 0 | 1;
  text: string;
  at: number;
}

export class CheerSquad {
  private readonly alien: Character;
  private readonly can: HTMLCanvasElement[];
  private readonly lines: [string[], string[]];
  private readonly used = [0, 0];
  private bubble: Bubble | null = null;
  private lastBubble = -1e9;
  private nextTurn: 0 | 1 = 0;
  private sadUntil = 0;
  private lastCombo = 0;
  private started = false;

  constructor(songId: string) {
    this.alien = episodeFor(songId).alien;
    this.can = [0, 1].map(() => {
      const c = document.createElement('canvas');
      c.width = PX;
      c.height = PX;
      return c;
    });
    // 곡마다 다른 순서로 (같은 곡 안에서는 같은 말을 반복하지 않음)
    let seed = 0;
    for (const ch of songId) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    this.lines = [shuffle(ALIEN_CHEERS, seed), shuffle(HUMAN_CHEERS, seed + 7)];
  }

  /** 판정이 날 때마다: 놓치면 잠깐 시무룩, 콤보가 쌓이면 응원 */
  onJudge(miss: boolean, combo: number, now: number): void {
    if (miss) {
      this.sadUntil = now + 900;
      if (this.lastCombo >= 30 && now - this.lastBubble > 2500) this.say(this.nextTurn, MISS_LINES[combo % MISS_LINES.length], now);
    } else if (combo > 0 && combo % 50 === 0) {
      this.say(this.nextTurn, `${combo} 콤보!`, now);
    }
    this.lastCombo = combo;
  }

  private say(who: 0 | 1, text: string, now: number): void {
    this.bubble = { who, text, at: now };
    this.lastBubble = now;
    this.nextTurn = who === 0 ? 1 : 0;
  }

  private nextLine(who: 0 | 1): string | null {
    const list = this.lines[who];
    if (this.used[who] >= list.length) return null;
    return list[this.used[who]++];
  }

  /**
   * g: 게임 캔버스, W: 화면 폭, side: 캐릭터를 세울 왼쪽/오른쪽 x, footY: 발 높이, size: 화면에서의 크기(px)
   * beat: 곡의 박 위치(소수), now: performance.now()
   */
  draw(g: CanvasRenderingContext2D, W: number, side: [number, number], footY: number, size: number, beat: number, now: number, playing: boolean): void {
    if (!this.started && playing && beat >= 1) {
      this.started = true;
      this.say(0, this.nextLine(0) ?? '시작이다!', now);
    }
    // 한동안 말이 없으면 번갈아 응원 (대략 18초마다)
    if (playing && this.started && now - this.lastBubble > 18000) {
      const who = this.nextTurn;
      const line = this.nextLine(who);
      if (line) this.say(who, line, now);
      else this.lastBubble = now;
    }

    const sad = now < this.sadUntil;
    const b = beat > 0 ? beat : 0;
    const phase = b % 1;
    const pulse = Math.max(0, 1 - phase * 3); // 박마다 들썩
    const sway = Math.sin(b * Math.PI); // 박마다 좌우로
    const hop = Math.floor(b) % 4 === 0 ? Math.sin(Math.min(1, phase * 2) * Math.PI) : 0; // 마디 첫 박에 폴짝
    const arm = sad ? 0 : 0.5 + 0.5 * Math.sin(b * Math.PI * 2);
    const mood = sad ? -1 : 0.6;
    const scale = Math.max(1, size / PX);

    for (const who of [0, 1] as const) {
      const c = this.can[who];
      const pg = c.getContext('2d')!;
      pg.clearRect(0, 0, PX, PX);
      const at = { x: PX / 2 + Math.round(sway * 2) * (who === 0 ? 1 : -1), y: PX * 0.68 - Math.round(hop * 6) };
      if (who === 0) drawAlien(pg, this.alien, at, 13, arm, pulse * 0.6, mood, pulse, now);
      else drawHuman(pg, at, 13, arm, pulse * 0.6, mood, pulse);

      const w = PX * scale;
      const x = side[who] - w / 2;
      const y = footY - w;
      // 외계인은 오른팔, 한별은 왼팔을 흔들어서 둘 다 길 쪽을 향한다
      g.save();
      g.imageSmoothingEnabled = false;
      g.drawImage(c, Math.round(x), Math.round(y), w, w);
      g.restore();
    }

    // 말풍선
    const bub = this.bubble;
    if (bub && now - bub.at < BUBBLE_MS) {
      const age = now - bub.at;
      const a = Math.min(1, age / 150, (BUBBLE_MS - age) / 300);
      const fs = Math.max(12, Math.round(size * 0.16));
      g.save();
      g.globalAlpha = a;
      g.font = font(700, fs);
      const tw = g.measureText(bub.text).width;
      const pad = fs * 0.6;
      const bw = tw + pad * 2;
      const bh = fs + pad * 1.4;
      const cx = side[bub.who];
      const bx = Math.max(6, Math.min(W - bw - 6, cx - bw / 2));
      const by = footY - size * 1.05 - bh - 10 - (age < 150 ? (1 - age / 150) * 6 : 0);
      // 꼬리
      g.fillStyle = INK;
      g.beginPath();
      g.moveTo(cx - 7, by + bh - 2);
      g.lineTo(cx + 7, by + bh - 2);
      g.lineTo(cx, by + bh + 10);
      g.fill();
      g.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
      g.fillStyle = WHITE;
      g.fillRect(bx, by, bw, bh);
      g.beginPath();
      g.moveTo(cx - 5, by + bh - 1);
      g.lineTo(cx + 5, by + bh - 1);
      g.lineTo(cx, by + bh + 6);
      g.fill();
      g.fillStyle = INK;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(bub.text, bx + bw / 2, by + bh / 2 + 1);
      g.restore();
    }
  }
}

function shuffle<T>(arr: T[], seed: number): T[] {
  const out = [...arr];
  let s = seed || 1;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

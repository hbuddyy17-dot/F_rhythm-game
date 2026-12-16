// 외계인과 한별(지구 대표) 픽셀 그림. 통역 모드 무대와 6레인 모드 옆 응원단이 같이 쓴다.
// 좌표는 픽셀 캔버스(저해상도) 기준.

import { blob, box, curve, disc, ellipse, mix, poly, rect, starPoints, stroke } from '../../gfx/pixel';
import { CREAM, INK, SALMON, SKIN, WHITE, YELLOW } from '../../ui/theme';
import { HUMAN, type AlienLook, type Character } from './script';

type G = CanvasRenderingContext2D;
export interface Pt {
  x: number;
  y: number;
}

export const HAIR = '#5b3a4f';
const DEFAULT_LOOK: AlienLook = { body: 'blob', eyes: 2, top: 'antenna' };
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

/** 외곽선과 그림자가 있는 다각형 */
function outlinedPoly(g: CanvasRenderingContext2D, pts: Array<[number, number]>, color: string, shadow: number): void {
  const at = (dx: number, dy: number) => pts.map(([x, y]) => [x + dx, y + dy] as [number, number]);
  if (shadow) poly(g, at(0, shadow + 1), INK);
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) poly(g, at(dx, dy), INK);
  poly(g, pts, color);
}

/** 에피소드의 외계인: 몸 모양 · 눈 개수 · 머리 장식을 조합해 그린다 */
export function drawAlien(g: G, ch: Character, c: Pt, r: number, throwAmt: number, bump: number, mood: number, pulse: number, now: number): void {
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
  if (look.top !== 'crown') drawAlienTop(g, look.top, cx, top, rx, r, ch);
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

  if (look.top === 'crown') drawAlienTop(g, 'crown', cx, top, rx, r, ch);
}

function drawAlienTop(g: G, kind: AlienLook['top'], cx: number, top: number, rx: number, r: number, ch: Character): void {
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
export function drawHuman(g: G, c: Pt, r: number, throwAmt: number, bump: number, mood: number, pulse: number): void {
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

// 픽셀 아트 그리기 도구.
//  - PixelSurface: 화면보다 작은 캔버스에 그리고 CSS 로 정수배 확대 (image-rendering: pixelated)
//  - 도형은 안티에일리어싱 없이 한 줄씩 채워서 가장자리가 깔끔한 픽셀이 되게 한다
//  - 큰 글자(판정, 콤보, 제목)는 굵은 글꼴을 픽셀화 + 외곽선 + 그림자로 만든 뒤 캐시

import { CHUNKY, INK, PIXEL, PIXEL_BOLD } from '../ui/theme';

type G = CanvasRenderingContext2D;

export class PixelSurface {
  readonly canvas = document.createElement('canvas');
  readonly g: G;
  /** 확대 배율 (화면 픽셀 / 게임 픽셀) */
  scale = 3;
  w = 0;
  h = 0;

  constructor(private readonly container: HTMLElement) {
    this.g = this.canvas.getContext('2d')!;
    this.canvas.style.imageRendering = 'pixelated';
    this.resize();
  }

  /** 컨테이너 크기에 맞춰 배율과 해상도를 다시 잡는다. 바뀌었으면 true */
  resize(): boolean {
    const W = this.container.clientWidth || window.innerWidth;
    const H = this.container.clientHeight || window.innerHeight;
    // 짧은 변이 220 게임 픽셀 안팎이 되도록 (CSS px 기준 배율 2~4)
    const scale = Math.max(2, Math.min(4, Math.floor(Math.min(W, H) / 220)));
    const w = Math.ceil(W / scale);
    const h = Math.ceil(H / scale);
    if (w === this.w && h === this.h && scale === this.scale) return false;
    this.scale = scale;
    this.w = w;
    this.h = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.style.width = `${w * scale}px`;
    this.canvas.style.height = `${h * scale}px`;
    this.g.imageSmoothingEnabled = false;
    return true;
  }

  /** 화면(CSS px) 좌표 → 게임 픽셀 좌표 */
  toLocal(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: ((clientX - r.left) / r.width) * this.w, y: ((clientY - r.top) / r.height) * this.h };
  }
}

// ───────────────────────── 도형 ─────────────────────────

export function rect(g: G, x: number, y: number, w: number, h: number, color: string): void {
  g.fillStyle = color;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/** 가장자리 픽셀이 들쭉날쭉한(손으로 찍은 듯한) 정도를 정하는 해시 */
function wob(seed: number, i: number): number {
  const n = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return n - Math.floor(n) < 0.22 ? 1 : 0;
}

/** 타원 채우기. rough 를 주면 가장자리가 1px 씩 울퉁불퉁 */
export function ellipse(g: G, cx: number, cy: number, rx: number, ry: number, color: string, rough = 0): void {
  g.fillStyle = color;
  cx = Math.round(cx);
  cy = Math.round(cy);
  rx = Math.max(0.5, rx);
  ry = Math.max(0.5, ry);
  const top = Math.ceil(-ry);
  for (let dy = top; dy <= Math.floor(ry); dy++) {
    const t = (dy + 0.5) / ry;
    if (Math.abs(t) > 1) continue;
    let hw = Math.round(rx * Math.sqrt(1 - t * t));
    if (rough) hw -= wob(rough, dy);
    if (hw < 0) continue;
    g.fillRect(cx - hw, cy + dy, hw * 2 + 1, 1);
  }
}

export function disc(g: G, cx: number, cy: number, r: number, color: string, rough = 0): void {
  ellipse(g, cx, cy, r, r, color, rough);
}

/** 외곽선 + 아래 그림자가 있는 덩어리 */
export function blob(g: G, cx: number, cy: number, rx: number, ry: number, color: string, opts: { rough?: number; shadow?: number; line?: number } = {}): void {
  const line = opts.line ?? 1;
  const sh = opts.shadow ?? 1;
  if (sh) ellipse(g, cx, cy + sh, rx + line, ry + line, INK, opts.rough);
  ellipse(g, cx, cy, rx + line, ry + line, INK, opts.rough);
  ellipse(g, cx, cy, rx, ry, color, opts.rough);
}

/** 고리 (두께 t) */
export function ring(g: G, cx: number, cy: number, r: number, t: number, color: string): void {
  g.fillStyle = color;
  cx = Math.round(cx);
  cy = Math.round(cy);
  const R = Math.round(r);
  const r2 = Math.max(0, R - t);
  for (let dy = -R; dy <= R; dy++) {
    const yy = dy + 0.5 * Math.sign(dy);
    const outer = Math.round(Math.sqrt(Math.max(0, R * R - yy * yy)));
    const inner = Math.abs(dy) < r2 ? Math.round(Math.sqrt(Math.max(0, r2 * r2 - yy * yy))) : -1;
    if (inner < 0) g.fillRect(cx - outer, cy + dy, outer * 2 + 1, 1);
    else {
      g.fillRect(cx - outer, cy + dy, outer - inner, 1);
      g.fillRect(cx + inner + 1, cy + dy, outer - inner, 1);
    }
  }
}

/** 외곽선 있는 상자 (그림자 포함, 모서리 1px 깎음) */
export function box(g: G, x: number, y: number, w: number, h: number, color: string, shadow = 2): void {
  x = Math.round(x);
  y = Math.round(y);
  w = Math.round(w);
  h = Math.round(h);
  const cut = (xx: number, yy: number, col: string) => {
    rect(g, xx + 1, yy, w - 2, h, col);
    rect(g, xx, yy + 1, w, h - 2, col);
  };
  if (shadow) cut(x, y + shadow, INK);
  cut(x, y, INK);
  rect(g, x + 1, y + 1, w - 2, h - 2, color);
}

/** 굵은 선: 원을 찍어서 그린다. 외곽선(INK)을 먼저 그리면 만화 같은 팔이 된다 */
export function stroke(g: G, pts: Array<[number, number]>, width: number, color: string, outline = true): void {
  const stamp = (r: number, col: string) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
      for (let s = 0; s <= steps; s++) disc(g, x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps, r, col);
    }
  };
  if (outline) stamp(width / 2 + 1, INK);
  stamp(width / 2, color);
}

/** 2차 베지어 곡선 위의 점들 */
export function curve(x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, n = 10): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = (1 - t) * (1 - t);
    const b = 2 * t * (1 - t);
    const c = t * t;
    out.push([a * x0 + b * cx + c * x1, a * y0 + b * cy + c * y1]);
  }
  return out;
}

// ───────────────────────── 글자 ─────────────────────────

export interface TextOpts {
  color?: string;
  /** 외곽선 색 (없으면 외곽선 없음) */
  outline?: string | null;
  /** 아래 그림자 두께 */
  shadow?: number;
  align?: CanvasTextAlign;
  bold?: boolean;
  /** 1 = 12px, 2 = 24px */
  size?: 1 | 2;
}

/** 픽셀 글꼴 한 줄. y 는 글자 윗변 */
export function text(g: G, str: string, x: number, y: number, o: TextOpts = {}): number {
  const size = o.size ?? 1;
  g.font = `${12 * size}px ${o.bold === false ? PIXEL : PIXEL_BOLD}`;
  g.textAlign = o.align ?? 'left';
  g.textBaseline = 'top';
  x = Math.round(x);
  y = Math.round(y);
  const outline = o.outline === undefined ? INK : o.outline;
  if (outline) {
    g.fillStyle = outline;
    const s = size;
    for (let k = 1; k <= (o.shadow ?? 1) * s; k++) g.fillText(str, x, y + s + k);
    for (const [dx, dy] of [[-s, 0], [s, 0], [0, -s], [0, s], [-s, -s], [s, -s], [-s, s], [s, s]]) g.fillText(str, x + dx, y + dy);
  }
  g.fillStyle = o.color ?? '#ffffff';
  g.fillText(str, x, y);
  return g.measureText(str).width;
}

export function textWidth(g: G, str: string, size: 1 | 2 = 1, bold = true): number {
  g.font = `${12 * size}px ${bold ? PIXEL_BOLD : PIXEL}`;
  return g.measureText(str).width;
}

const chunkyCache = new Map<string, HTMLCanvasElement>();
if (typeof document !== 'undefined' && document.fonts) {
  // 글꼴이 늦게 도착하면 대체 글꼴로 만든 글자를 버린다
  document.fonts.addEventListener('loadingdone', () => chunkyCache.clear());
}

/**
 * 말랑하고 두꺼운 큰 글자: 글자마다 색을 다르게 줄 수 있다.
 * 글꼴을 작게 찍은 뒤 반투명 픽셀을 없애고(픽셀화) 외곽선과 그림자를 붙인다.
 */
export function chunky(str: string, px: number, colors: string[], line = 1, shadow = 2): HTMLCanvasElement {
  const key = `${str}|${px}|${colors.join(',')}|${line}|${shadow}`;
  const hit = chunkyCache.get(key);
  if (hit) return hit;
  const pad = line + shadow + 2;
  const tmp = document.createElement('canvas');
  const tg = tmp.getContext('2d', { willReadFrequently: true })!;
  tg.font = `${px}px ${CHUNKY}`;
  const chars = [...str];
  const gap = Math.max(1, Math.round(px * 0.04));
  const widths = chars.map((c) => Math.ceil(tg.measureText(c).width));
  const w = widths.reduce((a, b) => a + b, 0) + gap * (chars.length - 1) + pad * 2;
  const h = Math.ceil(px * 1.25) + pad * 2;
  tmp.width = w;
  tmp.height = h;
  tg.font = `${px}px ${CHUNKY}`;
  tg.textBaseline = 'middle';
  let x = pad;
  chars.forEach((c, i) => {
    tg.fillStyle = colors[i % colors.length];
    tg.fillText(c, x, pad + px * 0.62);
    x += widths[i] + gap;
  });
  const img = tg.getImageData(0, 0, w, h);
  const d = img.data;
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) solid[i] = d[i * 4 + 3] >= 110 ? 1 : 0;
  const ink = hexRgb(INK);
  const out = tg.createImageData(w, h);
  const o = out.data;
  const put = (i: number, r: number, gg: number, b: number) => {
    o[i * 4] = r;
    o[i * 4 + 1] = gg;
    o[i * 4 + 2] = b;
    o[i * 4 + 3] = 255;
  };
  const near = (x0: number, y0: number, rad: number) => {
    for (let dy = -rad; dy <= rad; dy++)
      for (let dx = -rad; dx <= rad; dx++) {
        const xx = x0 + dx;
        const yy = y0 + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && solid[yy * w + xx]) return true;
      }
    return false;
  };
  for (let y = 0; y < h; y++)
    for (let x2 = 0; x2 < w; x2++) {
      const i = y * w + x2;
      if (solid[i]) {
        // 반투명 가장자리 색을 버리고 원래 색으로
        const a = d[i * 4 + 3] / 255;
        put(i, Math.min(255, d[i * 4] / a), Math.min(255, d[i * 4 + 1] / a), Math.min(255, d[i * 4 + 2] / a));
      } else if (near(x2, y, line) || (shadow && near(x2, y - shadow, line))) {
        put(i, ink[0], ink[1], ink[2]);
      }
    }
  tg.putImageData(out, 0, 0);
  chunkyCache.set(key, tmp);
  if (chunkyCache.size > 400) chunkyCache.delete(chunkyCache.keys().next().value!);
  return tmp;
}

/** chunky 글자를 (cx, cy) 가 가운데가 되게 그린다 */
export function drawChunky(g: G, img: HTMLCanvasElement, cx: number, cy: number, scale = 1): void {
  const w = img.width * scale;
  const h = img.height * scale;
  g.drawImage(img, Math.round(cx - w / 2), Math.round(cy - h / 2), Math.round(w), Math.round(h));
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// ───────────────────────── 무늬 ─────────────────────────

/** 가로 물결 줄무늬 한 칸 (반복용). 위쪽 절반이 color2 */
export function waveTile(color1: string, color2: string, period = 48, wave = 64, amp = 5): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = wave;
  c.height = period;
  const g = c.getContext('2d')!;
  g.fillStyle = color1;
  g.fillRect(0, 0, wave, period);
  g.fillStyle = color2;
  for (let x = 0; x < wave; x++) {
    const off = Math.round(amp * Math.sin((x / wave) * Math.PI * 2));
    const y0 = Math.round(period * 0.25) + off;
    g.fillRect(x, y0, 1, Math.round(period / 2));
  }
  return c;
}

/** 체크 무늬 한 칸 */
export function checkerTile(color1: string, color2: string, size = 12): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size * 2;
  const g = c.getContext('2d')!;
  g.fillStyle = color1;
  g.fillRect(0, 0, size * 2, size * 2);
  g.fillStyle = color2;
  g.fillRect(0, 0, size, size);
  g.fillRect(size, size, size, size);
  return c;
}

/** 외계 문자: 글자마다 정해지는 5x5 점 무늬 */
export function alienRune(g: G, seedText: string, cx: number, cy: number, color: string): void {
  let h = 2166136261;
  for (const c of seedText) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  g.fillStyle = color;
  const x0 = Math.round(cx) - 2;
  const y0 = Math.round(cy) - 2;
  // 좌우 대칭 3열 → 5열
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 3; x++) {
      const bit = (h >>> (y * 3 + x)) & 1;
      if (!bit) continue;
      g.fillRect(x0 + x, y0 + y, 1, 1);
      g.fillRect(x0 + 4 - x, y0 + y, 1, 1);
    }
  g.fillRect(x0 + 2, y0 + 2, 1, 1);
}

export { PIXEL };

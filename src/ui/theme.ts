// 화면 공용 색·글꼴. CSS(style.css)의 :root 값과 맞춘다.

export const INK = '#16161a';
export const PAPER = '#ebe8e1';
export const FLOOR = '#d6d1c6';
export const SKIN = '#f0c39a';
export const MISS_RED = '#e0002b';

export const FONT = '"IBM Plex Sans KR", system-ui, -apple-system, "Apple SD Gothic Neo", sans-serif';
export const DISPLAY = '"Black Han Sans", "IBM Plex Sans KR", system-ui, sans-serif';

export function font(weight: number, size: number, family = FONT): string {
  return `${weight} ${Math.round(size)}px ${family}`;
}

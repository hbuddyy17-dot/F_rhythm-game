// 화면 공용 색·글꼴. CSS(style.css)의 :root 값과 맞춘다.
// 파스텔 색 + 진한 자주색 외곽선의 픽셀 아트 스타일.

export const INK = '#24132a';
export const PINK = '#fbe7ef';
export const STRIPE = '#efd7e9';
export const PLUM = '#3d2638';
export const PLUM2 = '#4a2f45';
export const CREAM = '#fff7ee';
export const WHITE = '#fffaf3';
export const SKIN = '#f6c9a6';

export const GREEN = '#7ed691';
export const BLUE = '#74aeec';
export const YELLOW = '#eccb67';
export const SALMON = '#e4846e';
export const PURPLE = '#b689e0';
export const RED = '#e4505f';
export const RAINBOW = [GREEN, BLUE, YELLOW, SALMON, PURPLE];

/** 한글 픽셀 글꼴 (12px 가 원래 크기, 24px 는 두 배) */
export const PIXEL = 'Galmuri11, "Galmuri11 Bold", monospace';
export const PIXEL_BOLD = '"Galmuri11 Bold", Galmuri11, monospace';
/** 말랑한 큰 글자용 (픽셀화해서 쓴다) */
export const CHUNKY = '"Black Han Sans", "Galmuri11 Bold", sans-serif';

export const FONT = PIXEL;

export function font(weight: number, size: number, family = weight >= 600 ? PIXEL_BOLD : PIXEL): string {
  return `${size}px ${family}`;
}

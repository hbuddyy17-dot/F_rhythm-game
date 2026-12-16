// 전체 화면. 아이패드 사파리는 webkit 접두사 API 만 있고, 아이폰 사파리는 페이지 전체 화면을 지원하지 않는다
// (홈 화면에 추가해서 열면 manifest 의 display: fullscreen 으로 주소창 없이 뜬다).

type WebkitDoc = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};
type WebkitEl = HTMLElement & { webkitRequestFullscreen?: () => void };

const doc = document as WebkitDoc;

export function fullscreenSupported(): boolean {
  return Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
}

export function isFullscreen(): boolean {
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

/** 홈 화면에서 앱처럼 열린 경우 (이미 주소창이 없음) */
export function isStandalone(): boolean {
  return (
    matchMedia('(display-mode: fullscreen)').matches ||
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** 클릭 · 키 입력 처리 중에 불러야 한다 (브라우저가 사용자 동작으로만 허락) */
export function enterFullscreen(): Promise<void> {
  if (isFullscreen() || !fullscreenSupported()) return Promise.resolve();
  const el = document.documentElement as WebkitEl;
  try {
    if (el.requestFullscreen) return el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    el.webkitRequestFullscreen?.();
  } catch {
    // 막힌 환경 (임베드 등)
  }
  return Promise.resolve();
}

export function exitFullscreen(): void {
  if (!isFullscreen()) return;
  if (doc.exitFullscreen) void doc.exitFullscreen().catch(() => {});
  else doc.webkitExitFullscreen?.();
}

export function onFullscreenChange(fn: () => void): () => void {
  document.addEventListener('fullscreenchange', fn);
  document.addEventListener('webkitfullscreenchange', fn);
  return () => {
    document.removeEventListener('fullscreenchange', fn);
    document.removeEventListener('webkitfullscreenchange', fn);
  };
}

/** 6레인 · 녹음은 가로 화면. 안드로이드 크롬은 전체 화면일 때만 방향을 고정할 수 있다 */
export function lockLandscape(): void {
  const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  if (!isFullscreen() || !orientation?.lock) return;
  void orientation.lock('landscape').catch(() => {});
}

/** 전체 화면을 쓸 수 없을 때 보여 줄 안내 */
export function fullscreenHelp(): string {
  if (window.top !== window) return '이 화면 안에서는 전체 화면이 막혀 있어요. 게임 링크를 브라우저에서 직접 열면 쓸 수 있어요.';
  if (/iPhone|iPod/.test(navigator.userAgent))
    return '아이폰 사파리는 전체 화면을 지원하지 않아요. 공유 버튼 → "홈 화면에 추가"로 설치해서 열면 주소창 없이 전체 화면으로 플레이할 수 있어요.';
  return '이 브라우저는 전체 화면을 지원하지 않아요.';
}

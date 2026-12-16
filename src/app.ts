// 화면 전환: 타이틀 → 곡 선택 → 게임 → 결과, 그리고 설정 / 싱크 측정 / 내 노래 불러오기 / 탭 녹음.

import { AudioClock, getAudio, scheduleClick, unlockAudio } from './audio/engine';
import { CHART_KINDS, judgeCount, type ChartKind } from './chart/types';
import { JUDGMENTS, type ResultData } from './game/judge';
import { createLaneGame } from './game/lane-game';
import { episodeFor } from './game/talk/script';
import { createTalkGame, talkNoteCount } from './game/talk/talk-view';
import { TapRecorder } from './game/recorder';
import { builtinSongs, customSongs, refreshLibrary, removeCustomSong, removeMyChart, setMyChart, type SongEntry } from './library';
import { getBest, loadSettings, saveBest, saveSettings, type Settings } from './storage';
import { h } from './ui/dom';
import { chunky, waveTile } from './gfx/pixel';
import { ask, notice } from './ui/dialog';
import { BLUE, GREEN, PINK, PURPLE, RAINBOW, SALMON, STRIPE, WHITE, YELLOW } from './ui/theme';
import { buildImportScreen } from './ui/import-screen';
import { enterFullscreen, exitFullscreen, fullscreenHelp, fullscreenSupported, isFullscreen, isStandalone, lockLandscape, onFullscreenChange } from './ui/fullscreen';

const KIND_LABEL: Record<ChartKind, string> = { easy: 'EASY', normal: 'NORMAL', hard: 'HARD', my: 'MY' };
const isTouch = matchMedia('(pointer: coarse)').matches;

let app: HTMLElement;
let settings: Settings = loadSettings();
let active: { destroy(): void } | null = null;
let keyHandler: ((e: KeyboardEvent) => void) | null = null;
let cleanup: (() => void) | null = null;

export function startApp(root: HTMLElement): void {
  app = root;
  window.addEventListener('keydown', (e) => keyHandler?.(e));
  onFullscreenChange(() => document.querySelectorAll('.fs-toggle').forEach(fsLabel));
  void refreshLibrary();
  showTitle();
}

function setScreen(el: HTMLElement, onKey: ((e: KeyboardEvent) => void) | null = null): void {
  active?.destroy();
  active = null;
  cleanup?.();
  cleanup = null;
  app.replaceChildren(el);
  keyHandler = onKey;
}

function accentStyle(s: { accent: string; accent2: string }): string {
  return `--accent:${s.accent};--accent2:${s.accent2}`;
}

function formatTime(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ───────────────────────── 타이틀 ─────────────────────────

function showTitle(): void {
  let started = false;
  const go = async () => {
    if (started) return;
    started = true;
    if (settings.fullscreen) void enterFullscreen();
    try {
      await unlockAudio();
      // 저장소가 막힌 환경에서도 타이틀에 갇히지 않게
      await Promise.race([refreshLibrary(), new Promise((r) => setTimeout(r, 1500))]);
    } finally {
      showSelect();
    }
  };
  const logo = h('div', { class: 'logo-wrap', role: 'img', 'aria-label': 'F RHYTHM' });
  const drawLogo = () => logo.replaceChildren(pixelImage(chunky('F RHYTHM', 36, RAINBOW, 2, 4), 4, 'logo'));
  drawLogo();
  void document.fonts?.load('36px "Black Han Sans"').then(drawLogo, () => {});
  const el = h(
    'div',
    // pointerdown 이 아니라 click: iOS 사파리는 손을 뗄 때의 터치만 소리를 켜는 동작으로 인정한다
    { class: 'screen title-screen wavy', onClick: () => void go() },
    logo,
    !isTouch &&
      h(
        'p',
        { class: 'title-keys' },
        h('span', { class: 'key' }, 'F'),
        '왼쪽에서 온 말',
        h('span', { class: 'key' }, 'J'),
        '오른쪽에서 온 말',
      ),
    h('button', { class: 'press' }, isTouch ? '화면을 눌러 시작!' : '아무 키나 누르세요!'),
  );
  wavy(el);
  setScreen(el, (e) => {
    if (!e.repeat) {
      e.preventDefault();
      void go();
    }
  });
}

/** 분홍 물결 배경 (게임 화면과 같은 무늬를 3배로 키워서) */
let waveUrl = '';
function wavy(el: HTMLElement): void {
  waveUrl ||= waveTile(PINK, STRIPE, 40, 56, 4).toDataURL();
  el.style.setProperty('--wave', `url(${waveUrl})`);
}

/** 작은 픽셀 캔버스를 정수배로 키워 보여 주는 요소 */
function pixelImage(src: HTMLCanvasElement, scale: number, cls: string): HTMLCanvasElement {
  const c = h('canvas', { class: `pixel ${cls}` }) as HTMLCanvasElement;
  c.width = src.width;
  c.height = src.height;
  c.getContext('2d')!.drawImage(src, 0, 0);
  c.style.width = `min(92vw, ${src.width * scale}px)`;
  return c;
}

// ───────────────────────── 곡 선택 ─────────────────────────

function songCard(s: SongEntry): HTMLElement {
  const diffs = h('div', { class: 'diffs' });
  for (const kind of CHART_KINDS) {
    const chart = s.charts[kind];
    if (!chart) continue;
    const best = getBest(recordId(s), kind);
    const noteCount = settings.mode === 'talk' ? talkNoteCount(s, chart.notes) : judgeCount(chart);
    diffs.append(
      h(
        'button',
        { class: `diff diff-${kind}`, onClick: () => void startGame(s, kind) },
        h('span', { class: 'diff-name' }, KIND_LABEL[kind]),
        h('span', { class: 'diff-level' }, `Lv.${chart.level}`),
        h(
          'span',
          { class: 'diff-best' },
          best ? `${best.rank} · ${best.score.toLocaleString()}${best.allPerfect ? ' · AP' : best.fullCombo ? ' · FC' : ''}` : `${noteCount} notes`,
        ),
      ),
    );
  }

  const actions = h(
    'div',
    { class: 'card-actions' },
    h('button', { class: 'btn small', onClick: () => void startRecorder(s) }, s.charts.my ? 'MY 채보 이어서 녹음' : 'MY 채보 녹음하기'),
    s.charts.my &&
      h(
        'button',
        {
          class: 'btn small ghost',
          onClick: async () => {
            if (!(await ask(`"${s.title}"의 MY 채보를 지울까요?`, '지우기'))) return;
            await removeMyChart(s);
            showSelect();
          },
        },
        'MY 채보 삭제',
      ),
    s.custom &&
      h(
        'button',
        {
          class: 'btn small ghost danger',
          onClick: async () => {
            if (!(await ask(`"${s.title}"을(를) 지울까요? MY 채보와 기록도 함께 지워져요.`, '지우기'))) return;
            await removeCustomSong(s);
            showSelect();
          },
        },
        '노래 삭제',
      ),
  );

  return h(
    'article',
    { class: 'song-card', style: accentStyle(s) },
    h('div', { class: 'song-art', 'aria-hidden': 'true' }, s.custom ? '♪' : s.title[0]),
    h(
      'div',
      { class: 'song-info' },
      settings.mode === 'talk' && h('span', { class: 'episode' }, `${episodeFor(s.id).label} · ${episodeFor(s.id).title}`),
      h('h3', {}, s.title),
      h('p', {}, `${s.artist} · ${s.bpm} BPM · ${formatTime(s.length)}`),
    ),
    diffs,
    actions,
  );
}

function recordId(s: SongEntry): string {
  return settings.mode === 'talk' ? `talk:${s.id}` : s.id;
}

function modeSwitch(): HTMLElement {
  const btn = (mode: Settings['mode'], label: string) =>
    h(
      'button',
      {
        class: `mode-btn${settings.mode === mode ? ' on' : ''}`,
        'aria-pressed': String(settings.mode === mode),
        onClick: () => {
          settings.mode = mode;
          saveSettings(settings);
          showSelect();
        },
      },
      label,
    );
  return h('div', { class: 'mode-switch', role: 'group', 'aria-label': '플레이 모드' }, btn('talk', '통역 모드'), btn('lane', '6레인'));
}

function showSelect(): void {
  const mine = customSongs();
  const el = h(
    'div',
    { class: 'screen select-screen' },
    h(
      'header',
      { class: 'topbar' },
      h('h2', {}, '곡 선택'),
      modeSwitch(),
      h(
        'div',
        { class: 'topbar-actions' },
        h('button', { class: 'btn small primary', onClick: showImport }, '내 노래 추가'),
        h('button', { class: 'btn small', onClick: showSettings }, '설정'),
        fullscreenButton(),
      ),
    ),
    h(
      'div',
      { class: 'song-list' },
      h('h4', { class: 'section-title' }, '내 노래'),
      mine.length === 0
        ? h(
            'button',
            { class: 'empty-card', onClick: showImport },
            h('strong', {}, '내 노래 불러오기'),
            h('span', {}, '음악 파일을 넣으면 박자를 분석해 채보를 만들어요'),
          )
        : null,
      ...mine.map(songCard),
      h('h4', { class: 'section-title' }, '기본 곡'),
      ...builtinSongs().map(songCard),
    ),
    h(
      'p',
      { class: 'hint' },
      settings.mode === 'talk'
        ? isTouch
          ? '왼쪽에서 온 말은 화면 왼쪽, 오른쪽에서 온 말은 화면 오른쪽을 터치'
          : '왼쪽에서 온 말은 F, 오른쪽에서 온 말은 J · Esc 일시정지'
        : isTouch
          ? '가로 화면 · 레인 터치 · 화살표 노트는 위로 튕기기 · 롱노트는 끝까지 누르기'
          : 'S D F J K L · Esc 일시정지 · 롱노트는 끝까지 누르기 · 화살표 노트도 키로 치면 돼요',
    ),
  );
  setScreen(el, (e) => {
    if (e.code === 'Escape') showTitle();
  });

  // 첫 내장 곡 음원을 미리 만들어 두면 대기 시간이 줄어든다.
  setTimeout(() => void builtinSongs()[0].loadBuffer(), 50);
}

function showImport(): void {
  const { el, cleanup: done } = buildImportScreen(showSelect);
  setScreen(el);
  cleanup = done;
}

async function loadingScreen(s: SongEntry, text: string): Promise<AudioBuffer | null> {
  setScreen(h('div', { class: 'screen loading-screen', style: accentStyle(s) }, h('div', { class: 'spinner', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('p', {}, text)));
  try {
    const [buffer] = await Promise.all([s.loadBuffer(), unlockAudio()]);
    return buffer;
  } catch (err) {
    console.error(err);
    showSelect();
    void notice('음원을 불러오지 못했어요.');
    return null;
  }
}

/**
 * 게임 시작 직전 (클릭 처리 중에 불러야 한다): 설정에 따라 전체 화면으로.
 * 6레인 · 녹음은 가로 화면용이라, 휴대폰을 세로로 들고 있으면 전체 화면 + 가로 고정을 시도하고
 * (안드로이드 크롬), 안 되면 가로로 돌릴 때까지 안내 화면을 보여 준다.
 */
function prepareScreen(landscape: boolean): void {
  const portraitPhone = landscape && isTouch && window.innerWidth <= window.innerHeight;
  if (!settings.fullscreen && !portraitPhone) return;
  void enterFullscreen().then(() => {
    if (landscape && isTouch) lockLandscape();
  });
}

function fsLabel(btn: Element): void {
  btn.textContent = isFullscreen() ? '창 모드' : '전체 화면';
}

/** 전체 화면 켜기/끄기 버튼. 지원하지 않는 곳에서는 방법을 안내한다 */
function fullscreenButton(): HTMLElement | null {
  if (isStandalone() && !fullscreenSupported()) return null;
  const btn = h('button', { class: 'btn small fs-toggle' });
  fsLabel(btn);
  btn.addEventListener('click', () => {
    if (isFullscreen()) exitFullscreen();
    else if (fullscreenSupported()) void enterFullscreen();
    else void notice(fullscreenHelp());
  });
  return btn;
}

function fullscreenHelpLine(): HTMLElement | null {
  return fullscreenSupported() || isStandalone() ? null : h('p', { class: 'hint left' }, fullscreenHelp());
}

function waitForLandscape(s: SongEntry): Promise<boolean> {
  if (!isTouch || window.innerWidth > window.innerHeight) return Promise.resolve(true);
  return new Promise((resolve) => {
    const check = () => {
      if (window.innerWidth <= window.innerHeight) return;
      window.removeEventListener('resize', check);
      resolve(true);
    };
    window.addEventListener('resize', check);
    setScreen(
      h(
        'div',
        { class: 'screen rotate-screen wavy', style: accentStyle(s) },
        h('div', { class: 'rotate-phone', 'aria-hidden': 'true' }),
        h('p', { class: 'rotate-title' }, '휴대폰을 가로로 돌려 주세요'),
        h('p', { class: 'rotate-sub' }, '6레인은 가로 화면에서 플레이해요'),
        h(
          'button',
          {
            class: 'btn',
            onClick: () => {
              window.removeEventListener('resize', check);
              resolve(false);
              showSelect();
            },
          },
          '곡 선택으로',
        ),
      ),
    );
    wavy(app.firstElementChild as HTMLElement);
  });
}

async function startGame(s: SongEntry, kind: ChartKind): Promise<void> {
  const chart = s.charts[kind];
  if (!chart) return;
  const lane = settings.mode !== 'talk';
  prepareScreen(lane);
  if (lane && !(await waitForLandscape(s))) return;
  const buffer = await loadingScreen(s, `${s.title} 준비 중…`);
  if (!buffer) return;
  setScreen(h('div', { class: 'screen game-screen' }));
  const create = lane ? createLaneGame : createTalkGame;
  const game = create(app.firstElementChild as HTMLElement, {
    song: s,
    chart,
    buffer,
    settings: { ...settings },
    onFinish: (r) => showResult(s, r),
    onQuit: showSelect,
    onRetry: () => void startGame(s, kind),
  });
  active = game;
  // 개발 중 자동 테스트용
  if (import.meta.env.DEV) (window as unknown as { __game?: unknown }).__game = game;
  await game.start();
}

async function startRecorder(s: SongEntry): Promise<void> {
  prepareScreen(true);
  if (!(await waitForLandscape(s))) return;
  const buffer = await loadingScreen(s, `${s.title} 녹음 준비 중…`);
  if (!buffer) return;
  setScreen(h('div', { class: 'screen game-screen' }));
  active = new TapRecorder(app.firstElementChild as HTMLElement, {
    song: s,
    buffer,
    existing: s.charts.my?.notes ?? [],
    settings: { ...settings },
    onSave: async (notes, play) => {
      try {
        await setMyChart(s, notes);
      } catch (err) {
        console.error(err);
        void notice('채보를 저장하지 못했어요.');
        return;
      }
      if (play) void startGame(s, 'my');
      else showSelect();
    },
    onExit: showSelect,
  });
}

// ───────────────────────── 결과 ─────────────────────────

function showResult(s: SongEntry, r: ResultData): void {
  const isNew = saveBest(r);
  const retry = () => void startGame(s, r.difficulty);
  const head = r.allPerfect ? '올 퍼펙트!' : r.fullCombo ? '풀 콤보!' : '클리어!';
  const rankColor = { S: YELLOW, A: GREEN, B: BLUE, C: PURPLE, D: SALMON }[r.rank];
  const heading = h('div', { class: 'result-head', role: 'img', 'aria-label': `${head} 랭크 ${r.rank}` });
  const drawHead = () =>
    heading.replaceChildren(pixelImage(chunky(head, 28, RAINBOW, 2, 3), 3, 'result-logo'), pixelImage(chunky(r.rank, 40, [rankColor, WHITE], 2, 4), 2, 'result-logo'));
  drawHead();
  void document.fonts?.load('36px "Black Han Sans"').then(drawHead, () => {});
  const el = h(
    'div',
    { class: 'screen result-screen' },
    h('p', { class: 'result-song' }, `${s.title} · ${KIND_LABEL[r.difficulty]}`),
    heading,
    r.note && h('p', { class: 'result-note' }, `"${r.note}"`),
    h('p', { class: 'result-label' }, '점수:'),
    h('div', { class: 'result-score' }, r.score.toLocaleString()),
    isNew && h('div', { class: 'new-best' }, '최고 기록!'),
    r.autoplay && h('div', { class: 'hint' }, '오토플레이 기록은 저장되지 않아요'),
    h(
      'div',
      { class: 'result-grid' },
      stat('정확도:', `${r.accuracy.toFixed(2)}%`),
      stat('콤보:', `${r.maxCombo}/${r.total}`),
      ...JUDGMENTS.map((j) => stat(`${j === 'miss' ? 'MISS' : j.toUpperCase()}:`, String(r.counts[j]), `j-${j}`)),
      stat('빠름:', String(r.fast)),
      stat('느림:', String(r.slow)),
    ),
    syncAdvice(r),
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn primary', onClick: retry }, '다시 하기'),
      h('button', { class: 'btn', onClick: showSelect }, '곡 선택'),
    ),
    !isTouch && h('p', { class: 'hint' }, 'R 다시 하기 · Enter/Esc 곡 선택'),
  );
  setScreen(el, (e) => {
    if (e.code === 'KeyR') retry();
    else if (e.code === 'Enter' || e.code === 'Escape') showSelect();
  });
}

/** 평균적으로 늦게/빨리 쳤으면 그만큼 싱크 보정을 옮기자고 제안 (블루투스 이어폰 등) */
function syncAdvice(r: ResultData): HTMLElement | false {
  const ms = r.avgOffsetMs;
  if (r.autoplay || r.offsetSamples < 20 || Math.abs(ms) < 18) return false;
  const box = h(
    'div',
    { class: 'sync-advice' },
    h('p', {}, `평균 ${Math.abs(ms)}ms ${ms > 0 ? '늦게' : '빨리'} 쳤어요. 소리가 늦게 들리는 기기라면 싱크를 맞춰 보세요.`),
  );
  const btn = h(
    'button',
    {
      class: 'btn small',
      onClick: () => {
        settings.offsetMs = Math.max(-250, Math.min(250, settings.offsetMs + ms));
        saveSettings(settings);
        btn.replaceWith(h('p', { class: 'hint' }, `싱크 보정 ${settings.offsetMs > 0 ? '+' : ''}${settings.offsetMs}ms 로 바꿨어요`));
      },
    },
    `싱크 ${ms > 0 ? '+' : ''}${ms}ms 맞추기`,
  );
  box.append(btn);
  return box;
}

function stat(label: string, value: string, cls = ''): HTMLElement {
  return h('div', { class: `stat ${cls}` }, h('span', {}, label), h('strong', {}, value));
}

// ───────────────────────── 설정 ─────────────────────────

function showSettings(): void {
  const save = () => saveSettings(settings);

  const slider = (label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmt: (v: number) => string) => {
    const out = h('output', {}, fmt(get()));
    const input = h('input', { type: 'range', min, max, step, value: get(), 'aria-label': label });
    input.addEventListener('input', () => {
      set(Number(input.value));
      out.textContent = fmt(get());
      save();
    });
    return h('label', { class: 'setting' }, h('span', {}, label), input, out);
  };

  const toggle = (label: string, desc: string, get: () => boolean, set: (v: boolean) => void) => {
    const input = h('input', { type: 'checkbox' });
    input.checked = get();
    input.addEventListener('change', () => {
      set(input.checked);
      save();
    });
    return h('label', { class: 'setting toggle' }, h('span', {}, label, h('small', {}, desc)), input);
  };

  const el = h(
    'div',
    { class: 'screen settings-screen' },
    h('header', { class: 'topbar' }, h('h2', {}, '설정'), h('button', { class: 'btn small', onClick: showSelect }, '돌아가기')),
    h(
      'div',
      { class: 'settings' },
      slider('노트 속도', 1, 10, 0.5, () => settings.speed, (v) => (settings.speed = v), (v) => v.toFixed(1)),
      slider('싱크 보정', -250, 250, 5, () => settings.offsetMs, (v) => (settings.offsetMs = v), (v) => `${v > 0 ? '+' : ''}${v} ms`),
      h('p', { class: 'hint left' }, '노트를 정확히 쳤는데 SLOW 가 많이 뜨면 +, FAST 가 많이 뜨면 − 쪽으로 옮기세요.'),
      h('button', { class: 'btn', onClick: showCalibration }, '싱크 자동 측정'),
      toggle('타격음', '노트를 칠 때 클릭음 재생', () => settings.hitSound, (v) => (settings.hitSound = v)),
      toggle('전체 화면으로 플레이', '첫 화면을 누를 때와 곡을 시작할 때 전체 화면으로 바꿔요', () => settings.fullscreen, (v) => (settings.fullscreen = v)),
      fullscreenHelpLine(),
      toggle('오토플레이', '자동으로 연주 (채보 구경용)', () => settings.autoplay, (v) => (settings.autoplay = v)),
    ),
  );
  setScreen(el, (e) => {
    if (e.code === 'Escape') showSelect();
  });
}

// ───────────────────────── 싱크 자동 측정 ─────────────────────────

function showCalibration(): void {
  const ctx = getAudio();
  const clock = new AudioClock(ctx);
  const interval = 0.6;
  const count = 20;
  const warmup = 4;
  const start = ctx.currentTime + 1.2;
  for (let i = 0; i < count; i++) scheduleClick(start + i * interval, i % 4 === 0);

  const offsets: number[] = [];
  const circle = h('div', { class: 'calib-circle' });
  const info = h('p', { class: 'calib-info' }, '소리에 맞춰 화면을 터치하거나 스페이스바를 누르세요');
  const last = h('p', { class: 'calib-last' }, '');
  const actions = h('div', { class: 'row' }, h('button', { class: 'btn', onClick: showSettings }, '취소'));

  const tap = (perf: number) => {
    const rel = clock.heardTimeAt(perf) - start;
    const k = Math.round(rel / interval);
    if (k < warmup || k >= count) return;
    const dev = (rel - k * interval) * 1000;
    offsets.push(dev);
    last.textContent = `${dev > 0 ? '+' : ''}${dev.toFixed(0)} ms`;
    circle.classList.remove('hit');
    void circle.offsetWidth;
    circle.classList.add('hit');
  };

  const el = h(
    'div',
    { class: 'screen calib-screen', onPointerdown: (e: PointerEvent) => tap(e.timeStamp) },
    h('h2', {}, '싱크 자동 측정'),
    circle,
    info,
    last,
    actions,
  );
  actions.addEventListener('pointerdown', (e) => e.stopPropagation());

  let raf = 0;
  let finished = false;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    const rel = clock.heardTimeAt() - start;
    const beat = rel / interval;
    const frac = beat - Math.floor(beat);
    const pulse = beat >= 0 && beat < count ? Math.exp(-frac * 6) : 0;
    circle.style.transform = `scale(${1 + 0.25 * pulse})`;
    circle.style.opacity = String(0.4 + 0.6 * pulse);
    if (beat < warmup && beat >= 0) info.textContent = `준비… ${warmup - Math.floor(beat)}`;
    else if (beat >= warmup && beat < count) info.textContent = `소리에 맞춰 탭! (${offsets.length})`;
    if (!finished && rel > count * interval + 0.4) {
      finished = true;
      finish();
    }
  };
  raf = requestAnimationFrame(loop);

  const finish = () => {
    if (offsets.length < 6) {
      info.textContent = '탭이 너무 적어요. 다시 시도해 주세요.';
      actions.replaceChildren(
        h('button', { class: 'btn primary', onClick: showCalibration }, '다시 측정'),
        h('button', { class: 'btn', onClick: showSettings }, '돌아가기'),
      );
      return;
    }
    const sorted = [...offsets].sort((a, b) => a - b);
    const median = Math.round(sorted[Math.floor(sorted.length / 2)] / 5) * 5;
    info.textContent = `측정 결과: ${median > 0 ? '+' : ''}${median} ms (현재 ${settings.offsetMs} ms)`;
    actions.replaceChildren(
      h('button', { class: 'btn primary', onClick: () => { settings.offsetMs = Math.max(-250, Math.min(250, median)); saveSettings(settings); showSettings(); } }, '적용'),
      h('button', { class: 'btn', onClick: showCalibration }, '다시 측정'),
      h('button', { class: 'btn', onClick: showSettings }, '취소'),
    );
  };

  setScreen(el, (e) => {
    if (e.code === 'Escape') showSettings();
    else if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      tap(e.timeStamp);
    }
  });
  cleanup = () => cancelAnimationFrame(raf);
}

// 화면 전환(타이틀 → 곡 선택 → 게임 → 결과, 설정/싱크 조절)을 담당한다.

import { AudioClock, getAudio, scheduleClick, unlockAudio } from './audio/engine';
import { renderSong } from './audio/synth';
import { generateChart, judgeCount } from './chart/generate';
import { DIFFICULTIES, type Chart, type Difficulty } from './chart/types';
import { JUDGMENTS, type ResultData } from './game/judge';
import { LaneGame } from './game/lane-game';
import { SONGS } from './songs';
import { buildTimeline, type Timeline } from './songs/timeline';
import type { SongDef } from './songs/types';
import { getBest, loadSettings, saveBest, saveSettings, type Settings } from './storage';
import { h } from './ui/dom';

interface LoadedSong {
  def: SongDef;
  timeline: Timeline;
  charts: Record<Difficulty, Chart>;
  buffer: Promise<AudioBuffer> | null;
}

const library: LoadedSong[] = SONGS.map((def) => {
  const timeline = buildTimeline(def);
  const charts = Object.fromEntries(DIFFICULTIES.map((d) => [d, generateChart(timeline, d)])) as Record<Difficulty, Chart>;
  return { def, timeline, charts, buffer: null };
});

function getBuffer(s: LoadedSong): Promise<AudioBuffer> {
  return (s.buffer ??= renderSong(s.timeline));
}

const DIFF_LABEL: Record<Difficulty, string> = { easy: 'EASY', normal: 'NORMAL', hard: 'HARD' };
const isTouch = matchMedia('(pointer: coarse)').matches;

let app: HTMLElement;
let settings: Settings = loadSettings();
let game: LaneGame | null = null;
let keyHandler: ((e: KeyboardEvent) => void) | null = null;
let cleanup: (() => void) | null = null;

export function startApp(root: HTMLElement): void {
  app = root;
  window.addEventListener('keydown', (e) => keyHandler?.(e));
  showTitle();
}

function setScreen(el: HTMLElement, onKey: ((e: KeyboardEvent) => void) | null = null): void {
  game?.destroy();
  game = null;
  cleanup?.();
  cleanup = null;
  app.replaceChildren(el);
  keyHandler = onKey;
}

function accentStyle(def: SongDef): string {
  return `--accent:${def.accent};--accent2:${def.accent2}`;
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
    await unlockAudio();
    showSelect();
  };
  const el = h(
    'div',
    { class: 'screen title-screen', onPointerdown: () => void go() },
    h('div', { class: 'logo' }, h('span', { class: 'logo-f' }, 'F'), h('span', { class: 'logo-dot' }, '·'), 'RHYTHM'),
    h('p', { class: 'tagline' }, '박자 위를 달리는 리듬 게임'),
    h('p', { class: 'blink' }, isTouch ? '화면을 터치해서 시작' : '아무 키나 눌러서 시작'),
  );
  setScreen(el, (e) => {
    if (!e.repeat) void go();
  });
}

// ───────────────────────── 곡 선택 ─────────────────────────

function showSelect(): void {
  const list = h('div', { class: 'song-list' });
  for (const s of library) {
    const diffs = h('div', { class: 'diffs' });
    for (const d of DIFFICULTIES) {
      const chart = s.charts[d];
      const best = getBest(s.def.id, d);
      diffs.append(
        h(
          'button',
          { class: `diff diff-${d}`, onClick: () => void startGame(s, d) },
          h('span', { class: 'diff-name' }, DIFF_LABEL[d]),
          h('span', { class: 'diff-level' }, `Lv.${chart.level}`),
          h('span', { class: 'diff-best' }, best ? `${best.rank} · ${best.score.toLocaleString()}${best.allPerfect ? ' · AP' : best.fullCombo ? ' · FC' : ''}` : `${judgeCount(chart)} notes`),
        ),
      );
    }
    list.append(
      h(
        'article',
        { class: 'song-card', style: accentStyle(s.def) },
        h('div', { class: 'song-art', 'aria-hidden': 'true' }, s.def.title[0]),
        h(
          'div',
          { class: 'song-info' },
          h('h3', {}, s.def.title),
          h('p', {}, `${s.def.artist} · ${s.def.bpm} BPM · ${formatTime(s.timeline.length)}`),
        ),
        diffs,
      ),
    );
  }

  const el = h(
    'div',
    { class: 'screen select-screen' },
    h(
      'header',
      { class: 'topbar' },
      h('h2', {}, '곡 선택'),
      h('button', { class: 'btn small', onClick: showSettings }, '⚙ 설정'),
    ),
    list,
    h(
      'p',
      { class: 'hint' },
      isTouch ? '레인을 터치해서 노트를 치세요. 롱노트는 끝까지 누르고 있기!' : '키보드 D F J K (또는 방향키) · Esc 일시정지 · 롱노트는 끝까지 누르고 있기',
    ),
  );
  setScreen(el, (e) => {
    if (e.code === 'Escape') showTitle();
  });

  // 첫 곡 음원을 미리 만들어 두면 대기 시간이 줄어든다.
  setTimeout(() => void getBuffer(library[0]), 50);
}

async function startGame(s: LoadedSong, d: Difficulty): Promise<void> {
  setScreen(h('div', { class: 'screen loading-screen', style: accentStyle(s.def) }, h('div', { class: 'spinner' }), h('p', {}, `${s.def.title} 준비 중…`)));
  const [buffer] = await Promise.all([getBuffer(s), unlockAudio()]);
  setScreen(h('div', { class: 'screen game-screen' }));
  const container = app.firstElementChild as HTMLElement;
  game = new LaneGame(container, {
    timeline: s.timeline,
    chart: s.charts[d],
    buffer,
    settings: { ...settings },
    onFinish: (r) => showResult(s, r),
    onQuit: showSelect,
    onRetry: () => void startGame(s, d),
  });
  await game.start();
}

// ───────────────────────── 결과 ─────────────────────────

function showResult(s: LoadedSong, r: ResultData): void {
  const isNew = saveBest(r);
  const retry = () => void startGame(s, r.difficulty);
  const badge = r.allPerfect ? 'ALL PERFECT' : r.fullCombo ? 'FULL COMBO' : null;
  const el = h(
    'div',
    { class: 'screen result-screen', style: accentStyle(s.def) },
    h('p', { class: 'result-song' }, `${s.def.title} · ${DIFF_LABEL[r.difficulty]}`),
    h('div', { class: `rank rank-${r.rank}` }, r.rank),
    badge && h('div', { class: 'badge' }, badge),
    h('div', { class: 'result-score' }, r.score.toLocaleString()),
    isNew && h('div', { class: 'new-best' }, 'NEW BEST!'),
    r.autoplay && h('div', { class: 'hint' }, '오토플레이 기록은 저장되지 않아요'),
    h(
      'div',
      { class: 'result-grid' },
      stat('정확도', `${r.accuracy.toFixed(2)}%`),
      stat('최대 콤보', `${r.maxCombo} / ${r.total}`),
      ...JUDGMENTS.map((j) => stat(j.toUpperCase(), String(r.counts[j]), `j-${j}`)),
      stat('FAST', String(r.fast), 'j-fast'),
      stat('SLOW', String(r.slow), 'j-slow'),
    ),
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
    h('header', { class: 'topbar' }, h('h2', {}, '설정'), h('button', { class: 'btn small', onClick: showSelect }, '← 돌아가기')),
    h(
      'div',
      { class: 'settings' },
      slider('노트 속도', 1, 10, 0.5, () => settings.speed, (v) => (settings.speed = v), (v) => v.toFixed(1)),
      slider('싱크 보정', -250, 250, 5, () => settings.offsetMs, (v) => (settings.offsetMs = v), (v) => `${v > 0 ? '+' : ''}${v} ms`),
      h('p', { class: 'hint left' }, '노트를 정확히 쳤는데 SLOW 가 많이 뜨면 +, FAST 가 많이 뜨면 − 쪽으로 옮기세요.'),
      h('button', { class: 'btn', onClick: showCalibration }, '🎧 싱크 자동 측정'),
      toggle('타격음', '노트를 칠 때 클릭음 재생', () => settings.hitSound, (v) => (settings.hitSound = v)),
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

// "내 노래 불러오기" 화면: 파일 선택 → 디코딩 → 분석(BPM·박자) → 자동 채보 → 저장

import { analyzeBuffer, decodeFile, type DecodedSong } from '../analysis/analyze';
import { autoCharts } from '../analysis/auto-chart';
import type { Features } from '../analysis/features';
import { getAudio, scheduleClick, unlockAudio } from '../audio/engine';
import { DIFFICULTIES, LANE_COUNT } from '../chart/types';
import { saveCustomSong } from '../db';
import { cacheDecoded, pickColors, refreshLibrary } from '../library';
import { h } from './dom';

const MAX_BYTES = 60 * 1024 * 1024;

export function buildImportScreen(onDone: () => void): { el: HTMLElement; cleanup: () => void } {
  let decoded: DecodedSong | null = null;
  let features: Features | null = null;
  let bpm = 120;
  let firstBeat = 0;
  let stopPreview: (() => void) | null = null;

  const fileInput = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac', hidden: true });
  const drop = h(
    'label',
    { class: 'dropzone' },
    h('strong', {}, '음악 파일 선택'),
    h('span', {}, 'mp3 · m4a · wav · ogg  (드래그해서 놓아도 돼요)'),
    fileInput,
  );
  const status = h('p', { class: 'import-status' }, '');
  const bar = h('div', { class: 'progress' }, h('div', {}));
  bar.hidden = true;
  const form = h('div', { class: 'import-form' });
  form.hidden = true;

  const titleIn = h('input', { type: 'text', maxlength: 60, placeholder: '곡 제목' });
  const artistIn = h('input', { type: 'text', maxlength: 60, placeholder: '아티스트', value: '내 노래' });
  const bpmOut = h('strong', { class: 'bpm-value' }, '');
  const chartInfo = h('p', { class: 'hint left' }, '');
  const previewBtn = h('button', { class: 'btn small' }, '박자 확인');
  const saveBtn = h('button', { class: 'btn primary' }, '저장');

  form.append(
    h('label', { class: 'field' }, h('span', {}, '제목'), titleIn),
    h('label', { class: 'field' }, h('span', {}, '아티스트'), artistIn),
    h(
      'div',
      { class: 'bpm-row' },
      h('span', {}, '감지된 BPM'),
      bpmOut,
      h('button', { class: 'btn small', onClick: () => setBpm(bpm / 2) }, '÷2'),
      h('button', { class: 'btn small', onClick: () => setBpm(bpm * 2) }, '×2'),
      previewBtn,
    ),
    h('p', { class: 'hint left' }, '박자 확인을 누르면 노래 위에 메트로놈이 함께 나와요. 박자가 두 배로 빠르거나 느리게 들리면 ÷2 / ×2 를 눌러 주세요.'),
    chartInfo,
    h('div', { class: 'row' }, saveBtn, h('button', { class: 'btn', onClick: () => { cleanup(); onDone(); } }, '취소')),
  );

  const el = h(
    'div',
    { class: 'screen import-screen' },
    h('header', { class: 'topbar' }, h('h2', {}, '내 노래 불러오기'), h('button', { class: 'btn small', onClick: () => { cleanup(); onDone(); } }, '돌아가기')),
    h(
      'div',
      { class: 'import-body' },
      drop,
      status,
      bar,
      form,
      h('p', { class: 'hint left' }, '불러온 노래는 이 기기의 브라우저 안에만 저장되고 어디에도 업로드되지 않아요. 저작권이 있는 곡은 개인적으로 즐기는 용도로만 써 주세요.'),
    ),
  );

  const setProgress = (p: number) => {
    bar.hidden = false;
    (bar.firstElementChild as HTMLElement).style.width = `${Math.round(p * 100)}%`;
  };

  const setBpm = (value: number) => {
    if (!features || value < 40 || value > 300) return;
    bpm = Math.round(value * 100) / 100;
    bpmOut.textContent = String(bpm);
    const charts = autoCharts(features, bpm, firstBeat);
    chartInfo.textContent = '자동 채보: ' + DIFFICULTIES.map((d) => `${d.toUpperCase()} Lv.${charts[d].level} (${charts[d].notes.length})`).join(' · ');
    stopPreview?.();
  };

  const handleFile = async (file: File) => {
    stopPreview?.();
    form.hidden = true;
    if (file.size > MAX_BYTES) {
      status.textContent = '파일이 너무 커요 (최대 60MB).';
      return;
    }
    titleIn.value = file.name.replace(/\.[^.]+$/, '').slice(0, 60);
    try {
      await unlockAudio();
      status.textContent = `"${file.name}" 읽는 중…`;
      setProgress(0.05);
      decoded = await decodeFile(file);
      status.textContent = '박자 분석 중…';
      features = await analyzeBuffer(decoded.buffer, (p) => setProgress(0.1 + p * 0.9));
      firstBeat = features.firstBeat;
      bar.hidden = true;
      status.textContent = `분석 완료 · ${fmtTime(decoded.buffer.duration)}`;
      form.hidden = false;
      setBpm(features.bpm);
    } catch (err) {
      console.error(err);
      bar.hidden = true;
      status.textContent = '이 파일은 재생할 수 없어요. 다른 형식(mp3 등)으로 시도해 주세요.';
    }
  };

  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    if (f) void handleFile(f);
  });
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    const f = e.dataTransfer?.files?.[0];
    if (f) void handleFile(f);
  });

  // 박자 확인: 곡의 30% 지점부터 12초 동안 메트로놈과 함께 재생
  previewBtn.addEventListener('click', () => {
    if (stopPreview) {
      stopPreview();
      return;
    }
    if (!decoded) return;
    const ctx = getAudio();
    const spb = 60 / bpm;
    const from = Math.max(0, decoded.buffer.duration * 0.3);
    const len = Math.min(12, decoded.buffer.duration - from);
    const when = ctx.currentTime + 0.15;
    const src = ctx.createBufferSource();
    src.buffer = decoded.buffer;
    const gain = ctx.createGain();
    gain.gain.value = 0.8;
    src.connect(gain).connect(ctx.destination);
    src.start(when, from, len);
    const clicks: OscillatorNode[] = [];
    const firstIdx = Math.ceil((from - firstBeat) / spb);
    for (let b = firstIdx; firstBeat + b * spb < from + len; b++) {
      clicks.push(scheduleClick(when + firstBeat + b * spb - from, ((b % 4) + 4) % 4 === 0));
    }
    previewBtn.textContent = '정지';
    const timer = window.setTimeout(() => stopPreview?.(), (len + 0.3) * 1000);
    stopPreview = () => {
      clearTimeout(timer);
      for (const n of [src, ...clicks]) {
        try {
          n.stop();
        } catch {
          /* 이미 멈춤 */
        }
      }
      previewBtn.textContent = '박자 확인';
      stopPreview = null;
    };
  });

  saveBtn.addEventListener('click', async () => {
    if (!decoded || !features) return;
    stopPreview?.();
    saveBtn.disabled = true;
    status.textContent = '저장 중…';
    const id = `custom-${Date.now().toString(36)}`;
    const title = titleIn.value.trim() || '제목 없음';
    const [accent, accent2] = pickColors(id + title);
    try {
      await saveCustomSong(
        {
          id,
          title,
          artist: artistIn.value.trim() || '내 노래',
          bpm,
          firstBeat,
          duration: decoded.buffer.duration,
          accent,
          accent2,
          charts: autoCharts(features, bpm, firstBeat),
          lanes: LANE_COUNT,
          createdAt: Date.now(),
        },
        decoded.bytes,
      );
      cacheDecoded(id, decoded.buffer);
      await refreshLibrary();
      cleanup();
      onDone();
    } catch (err) {
      console.error(err);
      status.textContent = '저장하지 못했어요. 기기 저장 공간을 확인해 주세요.';
      saveBtn.disabled = false;
    }
  });

  const cleanup = () => stopPreview?.();
  return { el, cleanup };
}

function fmtTime(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

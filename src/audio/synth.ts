// Timeline 을 OfflineAudioContext 로 미리 렌더링해서 AudioBuffer 하나로 만든다.
// 재생은 버퍼 하나를 틀기만 하면 되므로 실시간 스케줄링보다 싱크가 훨씬 안정적이다.
// (나중에 mp3/ogg 음원을 쓰고 싶다면 decodeAudioData 결과를 같은 자리에 넣으면 된다.)

import type { Timeline } from '../songs/timeline';
import { midiToFreq } from './theory';

const SAMPLE_RATE = 44100;

export async function renderSong(tl: Timeline): Promise<AudioBuffer> {
  const total = tl.length + 2.5;
  const ctx = new OfflineAudioContext(2, Math.ceil(total * SAMPLE_RATE), SAMPLE_RATE);

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.15;
  const master = ctx.createGain();
  master.gain.value = 0.55;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -2;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.05;
  master.connect(comp).connect(limiter).connect(ctx.destination);

  const noise = makeNoise(ctx);
  const drumBus = gainNode(ctx, 0.9, master);
  const bassBus = gainNode(ctx, 0.8, master);
  const padBus = gainNode(ctx, 0.6, master);
  const leadBus = gainNode(ctx, 0.75, master);

  // 리드에 점8분 딜레이를 걸어 공간감을 준다.
  const delay = ctx.createDelay(2);
  delay.delayTime.value = tl.spb * 0.75;
  const feedback = gainNode(ctx, 0.32, delay);
  const wet = gainNode(ctx, 0.22, master);
  leadBus.connect(delay);
  delay.connect(feedback);
  delay.connect(wet);

  // 노드를 미리 전부 만들면 브라우저가 곡 전체 길이 동안 모든 노드를 처리하느라 매우 느려진다.
  // 그래서 렌더링을 WINDOW 초 단위로 잠깐 멈추고, 그 구간에 시작하는 소리만 그때그때 만든다.
  const events: Array<{ time: number; play: () => void }> = [];
  const at = (time: number, play: () => void) => events.push({ time, play });

  for (const hit of tl.drums) {
    if (hit.kind === 'kick') at(hit.time, () => kick(ctx, drumBus, hit.time));
    else if (hit.kind === 'snare') at(hit.time, () => snare(ctx, drumBus, noise, hit.time));
    else at(hit.time, () => hat(ctx, drumBus, noise, hit.time, hit.soft));
  }

  for (const bar of tl.bars) {
    const root = bar.chord[0] - 12; // 베이스는 한 옥타브 아래
    if (bar.bass === 'root') {
      at(bar.time, () => bass(ctx, bassBus, root, bar.time, tl.barDur * 0.95));
    } else if (bar.bass === 'eighth' || bar.bass === 'offbeat') {
      for (let i = 0; i < 8; i++) {
        if (bar.bass === 'offbeat' && i % 2 === 0) continue;
        const t = bar.time + (i * tl.spb) / 2;
        const m = root + (i === 7 && bar.bass === 'eighth' ? 12 : 0);
        at(t, () => bass(ctx, bassBus, m, t, tl.spb * 0.42));
      }
    }
    if (bar.pad) at(bar.time, () => pad(ctx, padBus, bar.chord, bar.time, tl.barDur));
  }

  for (const n of tl.lead) {
    at(n.time, () => lead(ctx, leadBus, tl.song.leadWave, n.midi, n.time, n.dur));
  }

  const WINDOW = 1;
  const windows = new Map<number, Array<() => void>>();
  for (const e of events) {
    // 렌더링은 128샘플 단위로 멈추므로 한 칸 일찍 만들어 둔다.
    const w = Math.max(0, Math.floor(e.time / WINDOW) - 1);
    if (!windows.has(w)) windows.set(w, []);
    windows.get(w)!.push(e.play);
  }
  for (const [w, plays] of windows) {
    if (w === 0) {
      plays.forEach((p) => p());
      continue;
    }
    void ctx.suspend(w * WINDOW).then(() => {
      plays.forEach((p) => p());
      void ctx.resume();
    });
  }

  return ctx.startRendering();
}

function gainNode(ctx: BaseAudioContext, value: number, dest: AudioNode): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  g.connect(dest);
  return g;
}

function makeNoise(ctx: BaseAudioContext): AudioBuffer {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 1234567;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    data[i] = (seed / 0x7fffffff) * 2 - 1;
  }
  return buf;
}

function kick(ctx: BaseAudioContext, out: AudioNode, t: number): void {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(160, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
  g.gain.setValueAtTime(1, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + 0.45);
}

function snare(ctx: BaseAudioContext, out: AudioNode, noise: AudioBuffer, t: number): void {
  const n = ctx.createBufferSource();
  n.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1900;
  bp.Q.value = 0.7;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.55, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  n.connect(bp).connect(g).connect(out);
  n.start(t, (t * 7.31) % 0.7);
  n.stop(t + 0.22);

  const o = ctx.createOscillator();
  const og = ctx.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(200, t);
  o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
  og.gain.setValueAtTime(0.4, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  o.connect(og).connect(out);
  o.start(t);
  o.stop(t + 0.12);
}

function hat(ctx: BaseAudioContext, out: AudioNode, noise: AudioBuffer, t: number, soft: boolean): void {
  const n = ctx.createBufferSource();
  n.buffer = noise;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 7500;
  const pan = ctx.createStereoPanner();
  pan.pan.value = 0.3;
  const g = ctx.createGain();
  g.gain.setValueAtTime(soft ? 0.1 : 0.2, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + (soft ? 0.03 : 0.05));
  n.connect(hp).connect(g).connect(pan).connect(out);
  n.start(t, (t * 3.17) % 0.8);
  n.stop(t + 0.06);
}

function bass(ctx: BaseAudioContext, out: AudioNode, midi: number, t: number, len: number): void {
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.value = midiToFreq(midi);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(900, t);
  lp.frequency.setTargetAtTime(320, t, 0.06);
  lp.Q.value = 3;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.setTargetAtTime(0.32, t, 0.004);
  g.gain.setTargetAtTime(0.2, t + 0.03, 0.06);
  g.gain.setTargetAtTime(0, t + len, 0.02);
  o.connect(lp).connect(g).connect(out);
  o.start(t);
  o.stop(t + len + 0.2);
}

function pad(ctx: BaseAudioContext, out: AudioNode, chord: number[], t: number, len: number): void {
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1100;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.setTargetAtTime(0.05, t, 0.12);
  g.gain.setTargetAtTime(0, t + len - 0.05, 0.12);
  lp.connect(g).connect(out);
  for (const m of chord.slice(0, 3)) {
    for (const detune of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = midiToFreq(m + 12);
      o.detune.value = detune;
      o.connect(lp);
      o.start(t);
      o.stop(t + len + 0.8);
    }
  }
}

function lead(ctx: BaseAudioContext, out: AudioNode, wave: OscillatorType, midi: number, t: number, len: number): void {
  const peak = wave === 'triangle' ? 0.38 : wave === 'square' ? 0.15 : 0.13;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = wave === 'triangle' ? 5000 : 3200;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.setTargetAtTime(peak, t, 0.004);
  g.gain.setTargetAtTime(peak * 0.6, t + 0.03, 0.1);
  g.gain.setTargetAtTime(0, t + len * 0.95, 0.03);
  lp.connect(g).connect(out);

  const voices: Array<[OscillatorType, number]> = wave === 'triangle' ? [[wave, 0]] : [[wave, -6], [wave, 6]];
  for (const [type, detune] of voices) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = midiToFreq(midi);
    o.detune.value = detune;
    // 약간의 비브라토
    if (len > 0.4) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 5.5;
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(12, t + Math.min(len, 0.6));
      lfo.connect(depth).connect(o.detune);
      lfo.start(t);
      lfo.stop(t + len + 0.3);
    }
    o.connect(lp);
    o.start(t);
    o.stop(t + len + 0.3);
  }
}

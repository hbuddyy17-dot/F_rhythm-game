// Timeline 을 OfflineAudioContext 로 미리 렌더링해서 AudioBuffer 하나로 만든다.
// 재생은 버퍼 하나를 틀기만 하면 되므로 실시간 스케줄링보다 싱크가 훨씬 안정적이다.
// 곡마다 멜로디 악기·드럼 세트·베이스·패드 소리가 달라서 같은 엔진이어도 곡의 색이 다르게 난다.

import type { Timeline } from '../songs/timeline';
import type { BassSound, Instrument, Kit, PadSound } from '../songs/types';
import type { PercKind } from '../songs/timeline';
import { midiToFreq } from './theory';

/** 신스 소리에는 32kHz 로 충분하고 렌더링이 3할쯤 빨라진다 */
const SAMPLE_RATE = 32000;
const TARGET_DB = -14.5;
type Ctx = BaseAudioContext;

type Part = 'drums' | 'bass' | 'pad' | 'arp' | 'lead';

/**
 * 파트를 세 묶음으로 나눠 OfflineAudioContext 세 개에서 동시에 렌더링한 뒤 더한다.
 * (오프라인 렌더링은 컨텍스트마다 따로 스레드를 써서, 한 번에 다 하는 것보다 훨씬 빨리 끝난다)
 */
export async function renderSong(tl: Timeline): Promise<AudioBuffer> {
  const groups: Part[][] = [['drums', 'bass'], ['lead'], ['pad', 'arp']];
  const parts = await Promise.all(groups.map((g) => renderPart(tl, new Set(g))));
  const length = parts[0].length;
  const out = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: SAMPLE_RATE });
  let sum = 0;
  for (let ch = 0; ch < 2; ch++) {
    const dst = out.getChannelData(ch);
    for (const p of parts) {
      const src = p.getChannelData(ch);
      for (let i = 0; i < length; i++) dst[i] += src[i];
    }
    for (let i = 0; i < length; i++) sum += dst[i] * dst[i];
  }
  // 곡마다 음량을 비슷하게 맞추고(-14dB 정도), 넘치는 곳만 부드럽게 눌러 준다
  const rmsDb = 10 * Math.log10(sum / (length * 2) + 1e-12);
  const gain = Math.min(2.5, Math.pow(10, (TARGET_DB - rmsDb) / 20));
  for (let ch = 0; ch < 2; ch++) {
    const dst = out.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const x = dst[i] * gain;
      const a = Math.abs(x);
      dst[i] = a > 0.8 ? Math.sign(x) * (0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2)) : x;
    }
  }
  return out;
}

async function renderPart(tl: Timeline, want: Set<Part>): Promise<AudioBuffer> {
  const song = tl.song;
  const total = tl.length + 3;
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

  const kitName: Kit = song.kit ?? 'pop';
  const noise = NOISE_OF(ctx);
  let drumOut: AudioNode = master;
  if (kitName === 'lofi') {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 4200;
    lp.connect(master);
    drumOut = lp;
  }
  const drumBus = gainNode(ctx, 0.9, drumOut);
  const bassBus = gainNode(ctx, 0.8, master);
  const padBus = gainNode(ctx, 0.6, master);
  const leadBus = gainNode(ctx, 0.75, master);
  const arpPan = ctx.createStereoPanner();
  arpPan.pan.value = -0.25;
  arpPan.connect(master);
  const arpBus = gainNode(ctx, 0.42, arpPan);

  // 리드에 점8분 딜레이를 걸어 공간감을 준다.
  const delay = ctx.createDelay(2);
  delay.delayTime.value = tl.spb * 0.75;
  const feedback = gainNode(ctx, 0.3, delay);
  const wet = gainNode(ctx, 0.2, master);
  leadBus.connect(delay);
  arpBus.connect(delay);
  delay.connect(feedback);
  delay.connect(wet);

  // 노드를 미리 전부 만들면 브라우저가 곡 전체 길이 동안 모든 노드를 처리하느라 매우 느려진다.
  // 그래서 렌더링을 WINDOW 초 단위로 잠깐 멈추고, 그 구간에 시작하는 소리만 그때그때 만든다.
  const events: Array<{ time: number; play: () => void }> = [];
  const at = (time: number, play: () => void) => events.push({ time, play });

  const kit = KITS[kitName];
  for (const hit of want.has('drums') ? tl.drums : []) {
    const t = hit.time;
    if (hit.kind === 'kick') at(t, () => kick(ctx, drumBus, kit, t));
    else if (hit.kind === 'snare') at(t, () => (kit.clap ? clap(ctx, drumBus, noise, t, kit.snare.g) : snare(ctx, drumBus, noise, kit, t)));
    else if (hit.kind === 'hat') at(t, () => hat(ctx, drumBus, noise, kit, t, hit.soft, hit.open ?? false));
    else if (hit.perc) {
      const p = hit.perc;
      at(t, () => perc(ctx, drumBus, noise, p, t));
    }
  }

  const bassSound = song.bassSound ?? 'saw';
  for (const b of want.has('bass') ? tl.bass : []) at(b.time, () => bass(ctx, bassBus, bassSound, b.midis[0], b.time, b.dur));

  const padSound = song.padSound ?? 'saw';
  for (const bar of want.has('pad') ? tl.bars : []) {
    if (bar.pad) at(bar.time, () => pad(ctx, padBus, padSound, bar.chord, bar.time, tl.barDur));
  }

  const arpSound = song.arpSound ?? 'pluck';
  for (const a of want.has('arp') ? tl.arp : []) {
    a.midis.forEach((m, k) => {
      const t = a.time + (arpSound === 'pluck' && a.midis.length > 1 ? k * 0.012 : 0);
      at(t, () => voice(ctx, arpBus, arpSound, m, t, a.dur, 0.55));
    });
  }

  for (const n of want.has('lead') ? tl.lead : []) at(n.time, () => voice(ctx, leadBus, song.lead, n.midi, n.time, n.dur, 1));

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

// ───────────────────────── 공용 ─────────────────────────

function gainNode(ctx: Ctx, value: number, dest: AudioNode): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  g.connect(dest);
  return g;
}

function osc(ctx: Ctx, type: OscillatorType, freq: number, t: number, stop: number, dest: AudioNode, detune = 0): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.detune.value = detune;
  o.connect(dest);
  o.start(t);
  o.stop(stop);
  return o;
}

function filter(ctx: Ctx, type: BiquadFilterType, freq: number, q: number, dest: AudioNode): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  f.connect(dest);
  return f;
}

function makeNoise(ctx: Ctx): AudioBuffer {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 1234567;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    data[i] = (seed / 0x7fffffff) * 2 - 1;
  }
  return buf;
}

function noiseBurst(ctx: Ctx, noise: AudioBuffer, t: number, len: number, dest: AudioNode): void {
  const n = ctx.createBufferSource();
  n.buffer = noise;
  n.connect(dest);
  n.start(t, (t * 7.31) % 0.7);
  n.stop(t + len);
}

/** 짧게 치고 사라지는 음량 곡선 */
function decayGain(ctx: Ctx, t: number, peak: number, tau: number, dest: AudioNode, attack = 0.002): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.setTargetAtTime(0, t + attack, tau);
  g.connect(dest);
  return g;
}

/** 비브라토: LFO 하나를 여러 오실레이터가 같이 쓴다 (노드 수가 곧 렌더링 시간) */
function vibrato(ctx: Ctx, targets: AudioParam | AudioParam[], t: number, len: number, rate: number, cents: number, delay = 0.25): void {
  // 비브라토는 오실레이터를 샘플마다 다시 계산하게 해서 비싸다: 충분히 긴 음에만
  if (len < Math.max(0.55, delay + 0.25)) return;
  const lfo = ctx.createOscillator();
  const depth = ctx.createGain();
  lfo.frequency.value = rate;
  depth.gain.setValueAtTime(0, t);
  depth.gain.linearRampToValueAtTime(cents, t + Math.min(len, delay + 0.35));
  lfo.connect(depth);
  for (const p of Array.isArray(targets) ? targets : [targets]) depth.connect(p);
  lfo.start(t);
  lfo.stop(t + len + 0.3);
}

const pulseWaves = new WeakMap<Ctx, PeriodicWave>();
/** 25% 펄스파 (칩튠 소리) */
function pulse25(ctx: Ctx): PeriodicWave {
  let w = pulseWaves.get(ctx);
  if (!w) {
    const n = 32;
    const re = new Float32Array(n);
    const im = new Float32Array(n);
    for (let k = 1; k < n; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * 0.25);
    w = ctx.createPeriodicWave(re, im);
    pulseWaves.set(ctx, w);
  }
  return w;
}

/** FM 한 음: 반송파 f, 변조파 f*ratio, 변조 깊이가 줄어들며 종·나무 소리 */
function fm(ctx: Ctx, f: number, ratio: number, index: number, indexTau: number, t: number, stop: number, dest: AudioNode): void {
  const car = osc(ctx, 'sine', f, t, stop, dest);
  const mod = ctx.createOscillator();
  mod.frequency.value = f * ratio;
  const mg = ctx.createGain();
  mg.gain.setValueAtTime(f * index, t);
  mg.gain.setTargetAtTime(f * index * 0.08, t, indexTau);
  mod.connect(mg).connect(car.frequency);
  mod.start(t);
  mod.stop(stop);
}

// ───────────────────────── 멜로디 · 반주 악기 ─────────────────────────

function voice(ctx: Ctx, out: AudioNode, inst: Instrument, midi: number, t: number, len: number, vel: number): void {
  const f = midiToFreq(midi);
  const sustainEnd = t + Math.max(0.05, len * 0.95);
  /** 누르는 동안 유지되는 소리의 음량 곡선 */
  const held = (peak: number, attack = 0.005, sustain = 0.6) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.setTargetAtTime(peak * vel, t, attack);
    g.gain.setTargetAtTime(peak * vel * sustain, t + attack * 6, 0.12);
    g.gain.setTargetAtTime(0, sustainEnd, 0.03);
    g.connect(out);
    return g;
  };
  /** 반주용 가벼운 소리 (오실레이터 하나, 비브라토 없음): 렌더링이 오래 걸리지 않게 */
  const lite = vel < 1;
  const stop = t + len + (lite ? 0.15 : 0.4);
  const ring = t + Math.max(len, 0.3) + (lite ? 0.6 : 1.2);

  switch (inst) {
    case 'pulse': {
      const g = held(lite ? 0.2 : 0.15);
      const lp = filter(ctx, 'lowpass', 3200, 0.7, g);
      if (lite) osc(ctx, 'square', f, t, stop, lp);
      else vibrato(ctx, [-6, 6].map((d) => osc(ctx, 'square', f, t, stop, lp, d).detune), t, len, 5.5, 12);
      break;
    }
    case 'chip': {
      const g = held(0.16, 0.002, 0.85);
      const o = ctx.createOscillator();
      o.setPeriodicWave(pulse25(ctx));
      o.frequency.value = f;
      o.connect(g);
      o.start(t);
      o.stop(stop);
      vibrato(ctx, o.detune, t, len, 7, 18, 0.18);
      break;
    }
    case 'saw': {
      const g = held(lite ? 0.17 : 0.13);
      const lp = filter(ctx, 'lowpass', 3000, 1, g);
      if (lite) osc(ctx, 'sawtooth', f, t, stop, lp);
      else vibrato(ctx, [-9, 9].map((d) => osc(ctx, 'sawtooth', f, t, stop, lp, d).detune), t, len, 5.5, 14);
      break;
    }
    case 'tri':
      vibrato(ctx, osc(ctx, 'triangle', f, t, stop, held(0.38)).detune, t, len, 5, 10);
      break;
    case 'sine':
      vibrato(ctx, osc(ctx, 'sine', f, t, stop, held(0.34, 0.01, 0.75)).detune, t, len, 4.5, 12);
      break;
    case 'whistle': {
      const o = osc(ctx, 'sine', f, t, stop, held(0.26, 0.015, 0.85));
      o.detune.setValueAtTime(-120, t);
      o.detune.setTargetAtTime(0, t, 0.03);
      vibrato(ctx, o.detune, t, len, 6, 16, 0.15);
      break;
    }
    case 'flute': {
      const g = held(0.3, 0.03, 0.8);
      vibrato(ctx, osc(ctx, 'sine', f, t, stop, g).detune, t, len, 5, 10, 0.2);
      osc(ctx, 'triangle', f * 2, t, stop, gainNode(ctx, 0.12, g));
      const breath = filter(ctx, 'bandpass', f * 2, 3, decayGain(ctx, t, 0.05 * vel, 0.08, out, 0.01));
      noiseBurst(ctx, NOISE_OF(ctx), t, 0.3, breath);
      break;
    }
    case 'reed': {
      const g = held(0.5, 0.02, 0.75);
      const lp = filter(ctx, 'lowpass', 3200, 0.7, g);
      const bp = filter(ctx, 'bandpass', Math.min(4000, f * 3), 1.5, lp);
      vibrato(ctx, osc(ctx, 'square', f, t, stop, bp).detune, t, len, 5.5, 18, 0.2);
      break;
    }
    case 'organ': {
      const g = held(0.1, 0.004, 1);
      const trem = ctx.createGain();
      trem.gain.value = 1;
      trem.connect(g);
      if (!lite) {
        const lfo = ctx.createOscillator();
        const d = ctx.createGain();
        lfo.frequency.value = 6.2;
        d.gain.value = 0.18;
        lfo.connect(d).connect(trem.gain);
        lfo.start(t);
        lfo.stop(stop);
      }
      (lite ? [1, 2] : [1, 2, 3, 4]).forEach((h, k) => osc(ctx, 'sine', f * h, t, stop, gainNode(ctx, [1, 0.6, 0.35, 0.25][k], trem)));
      break;
    }
    case 'brass': {
      const g = held(0.14, 0.02, 0.8);
      const lp = filter(ctx, 'lowpass', 400, 1.5, g);
      lp.frequency.setValueAtTime(400, t);
      lp.frequency.setTargetAtTime(2600, t, 0.03);
      lp.frequency.setTargetAtTime(1500, t + 0.12, 0.15);
      if (lite) osc(ctx, 'sawtooth', f, t, stop, lp);
      else vibrato(ctx, [-5, 5].map((d) => osc(ctx, 'sawtooth', f, t, stop, lp, d).detune), t, len, 5, 12, 0.3);
      break;
    }
    case 'pluck': {
      const g = decayGain(ctx, t, 0.24 * vel, Math.min(0.4, 0.15 + len * 0.3), out);
      const lp = filter(ctx, 'lowpass', 4000, 2, g);
      lp.frequency.setValueAtTime(4500, t);
      lp.frequency.setTargetAtTime(500, t, 0.12);
      osc(ctx, 'sawtooth', f, t, ring, lp);
      g.gain.setTargetAtTime(0, sustainEnd + 0.1, 0.05);
      break;
    }
    case 'koto': {
      const g = decayGain(ctx, t, 0.32 * vel, 0.5, out);
      const lp = filter(ctx, 'lowpass', 3500, 3, g);
      lp.frequency.setTargetAtTime(900, t, 0.15);
      for (const [type, lvl] of [['triangle', 1], ['sawtooth', 0.35]] as const) {
        const o = osc(ctx, type, f, t, ring, gainNode(ctx, lvl, lp));
        o.detune.setValueAtTime(35, t);
        o.detune.setTargetAtTime(0, t, 0.025);
        if (len > 0.5) vibrato(ctx, o.detune, t, len, 5, 22, 0.3);
      }
      break;
    }
    case 'bell':
      fm(ctx, f, 3.5, 2.2, 0.3, t, ring + 0.8, decayGain(ctx, t, 0.22 * vel, 0.9, out));
      break;
    case 'musicbox':
      fm(ctx, f, 5, 1.4, 0.12, t, ring, decayGain(ctx, t, 0.2 * vel, 0.45, out));
      break;
    case 'marimba':
      fm(ctx, f, 4, 1.2, 0.04, t, t + 0.9, decayGain(ctx, t, 0.38 * vel, 0.22, out));
      break;
    case 'epiano': {
      const g = decayGain(ctx, t, 0.3 * vel, 0.9, out, 0.004);
      fm(ctx, f, 1, 1.1, 0.35, t, ring, g);
      osc(ctx, 'sine', f * 2, t, ring, gainNode(ctx, 0.12, g));
      g.gain.setTargetAtTime(0, sustainEnd + 0.05, 0.08);
      break;
    }
  }
}

const noiseCache = new WeakMap<Ctx, AudioBuffer>();
function NOISE_OF(ctx: Ctx): AudioBuffer {
  let n = noiseCache.get(ctx);
  if (!n) {
    n = makeNoise(ctx);
    noiseCache.set(ctx, n);
  }
  return n;
}

// ───────────────────────── 드럼 ─────────────────────────

interface KitDef {
  kick: { f0: number; f1: number; pd: number; dec: number; g: number; wave?: OscillatorType; click?: number };
  snare: { bp: number; q: number; dec: number; g: number; tone: number; toneG: number };
  hat: { hp: number; dec: number; g: number };
  clap?: boolean;
}

const KITS: Record<Kit, KitDef> = {
  pop: { kick: { f0: 160, f1: 42, pd: 0.14, dec: 0.42, g: 1 }, snare: { bp: 1900, q: 0.7, dec: 0.2, g: 0.55, tone: 200, toneG: 0.4 }, hat: { hp: 7500, dec: 0.05, g: 0.2 } },
  '808': { kick: { f0: 140, f1: 44, pd: 0.3, dec: 1.0, g: 1 }, snare: { bp: 1400, q: 1.2, dec: 0.22, g: 0.6, tone: 0, toneG: 0 }, hat: { hp: 8500, dec: 0.035, g: 0.18 }, clap: true },
  chip: { kick: { f0: 240, f1: 50, pd: 0.07, dec: 0.14, g: 0.5, wave: 'square' }, snare: { bp: 3500, q: 0.4, dec: 0.1, g: 0.45, tone: 0, toneG: 0 }, hat: { hp: 9500, dec: 0.018, g: 0.16 } },
  lofi: { kick: { f0: 120, f1: 45, pd: 0.12, dec: 0.35, g: 0.85 }, snare: { bp: 1300, q: 0.9, dec: 0.16, g: 0.4, tone: 180, toneG: 0.3 }, hat: { hp: 6000, dec: 0.03, g: 0.12 } },
  brush: { kick: { f0: 100, f1: 50, pd: 0.1, dec: 0.3, g: 0.55 }, snare: { bp: 3200, q: 0.5, dec: 0.32, g: 0.22, tone: 0, toneG: 0 }, hat: { hp: 6500, dec: 0.05, g: 0.12 } },
  tribal: { kick: { f0: 115, f1: 68, pd: 0.22, dec: 0.5, g: 0.95 }, snare: { bp: 900, q: 1, dec: 0.14, g: 0.32, tone: 190, toneG: 0.55 }, hat: { hp: 5000, dec: 0.06, g: 0.13 } },
  rock: { kick: { f0: 175, f1: 48, pd: 0.11, dec: 0.45, g: 1, click: 0.35 }, snare: { bp: 1700, q: 0.6, dec: 0.28, g: 0.72, tone: 190, toneG: 0.5 }, hat: { hp: 7000, dec: 0.08, g: 0.22 } },
  soft: { kick: { f0: 120, f1: 50, pd: 0.1, dec: 0.3, g: 0.45 }, snare: { bp: 2500, q: 0.5, dec: 0.15, g: 0.2, tone: 0, toneG: 0 }, hat: { hp: 8000, dec: 0.03, g: 0.08 } },
};

function kick(ctx: Ctx, out: AudioNode, kit: KitDef, t: number): void {
  const k = kit.kick;
  const g = decayGain(ctx, t, k.g, k.dec / 3, out, 0.001);
  const o = osc(ctx, k.wave ?? 'sine', k.f0, t, t + k.dec + 0.05, g);
  o.frequency.setValueAtTime(k.f0, t);
  o.frequency.exponentialRampToValueAtTime(k.f1, t + k.pd);
  if (k.click) {
    const c = filter(ctx, 'highpass', 2500, 0.7, decayGain(ctx, t, k.click, 0.006, out, 0.0005));
    noiseBurst(ctx, NOISE_OF(ctx), t, 0.02, c);
  }
}

function snare(ctx: Ctx, out: AudioNode, noise: AudioBuffer, kit: KitDef, t: number): void {
  const s = kit.snare;
  const bp = filter(ctx, 'bandpass', s.bp, s.q, decayGain(ctx, t, s.g, s.dec / 3.5, out, 0.001));
  noiseBurst(ctx, noise, t, s.dec + 0.03, bp);
  if (s.tone > 0) {
    const o = osc(ctx, 'triangle', s.tone, t, t + 0.12, decayGain(ctx, t, s.toneG, 0.025, out, 0.001));
    o.frequency.exponentialRampToValueAtTime(s.tone * 0.7, t + 0.08);
  }
}

function clap(ctx: Ctx, out: AudioNode, noise: AudioBuffer, t: number, level: number): void {
  for (const [dt, g, tau] of [[0, 0.7, 0.008], [0.011, 0.7, 0.008], [0.022, 1, 0.06]] as const) {
    const bp = filter(ctx, 'bandpass', 1300, 1.2, decayGain(ctx, t + dt, level * g, tau, out, 0.001));
    noiseBurst(ctx, noise, t + dt, 0.25, bp);
  }
}

function hat(ctx: Ctx, out: AudioNode, noise: AudioBuffer, kit: KitDef, t: number, soft: boolean, open: boolean): void {
  const h = kit.hat;
  const pan = ctx.createStereoPanner();
  pan.pan.value = 0.3;
  pan.connect(out);
  const dec = open ? 0.28 : soft ? h.dec * 0.6 : h.dec;
  const hp = filter(ctx, 'highpass', h.hp, 0.7, decayGain(ctx, t, soft ? h.g * 0.5 : h.g, dec / 3, pan, 0.001));
  noiseBurst(ctx, noise, t, dec + 0.02, hp);
}

function perc(ctx: Ctx, out: AudioNode, noise: AudioBuffer, kind: PercKind, t: number): void {
  switch (kind) {
    case 'clap':
      clap(ctx, out, noise, t, 0.5);
      break;
    case 'rim': {
      osc(ctx, 'triangle', 1700, t, t + 0.05, decayGain(ctx, t, 0.25, 0.008, out, 0.0005));
      noiseBurst(ctx, noise, t, 0.03, filter(ctx, 'bandpass', 2500, 2, decayGain(ctx, t, 0.25, 0.006, out, 0.0005)));
      break;
    }
    case 'tomL':
    case 'tomH': {
      const f0 = kind === 'tomL' ? 130 : 210;
      const o = osc(ctx, 'sine', f0, t, t + 0.4, decayGain(ctx, t, 0.55, 0.09, out, 0.001));
      o.frequency.exponentialRampToValueAtTime(f0 * 0.65, t + 0.25);
      break;
    }
    case 'shaker':
      noiseBurst(ctx, noise, t, 0.08, filter(ctx, 'bandpass', 6500, 1.5, decayGain(ctx, t, 0.22, 0.02, out, 0.012)));
      break;
    case 'ride': {
      const g = decayGain(ctx, t, 0.09, 0.18, out, 0.001);
      noiseBurst(ctx, noise, t, 0.6, filter(ctx, 'highpass', 5500, 0.7, g));
      osc(ctx, 'square', 3150, t, t + 0.5, filter(ctx, 'bandpass', 3150, 8, gainNode(ctx, 0.25, g)));
      break;
    }
    case 'cowbell': {
      const bp = filter(ctx, 'bandpass', 800, 2, decayGain(ctx, t, 0.22, 0.07, out, 0.001));
      osc(ctx, 'square', 540, t, t + 0.3, bp);
      osc(ctx, 'square', 800, t, t + 0.3, bp);
      break;
    }
  }
}

// ───────────────────────── 베이스 · 패드 ─────────────────────────

function bass(ctx: Ctx, out: AudioNode, sound: BassSound, midi: number, t: number, len: number): void {
  const f = midiToFreq(midi);
  const g = ctx.createGain();
  g.connect(out);
  const stop = t + len + 0.25;
  const sustained = (peak: number, sus: number) => {
    g.gain.setValueAtTime(0, t);
    g.gain.setTargetAtTime(peak, t, 0.004);
    g.gain.setTargetAtTime(sus, t + 0.03, 0.06);
    g.gain.setTargetAtTime(0, t + len, 0.02);
  };
  switch (sound) {
    case 'saw': {
      sustained(0.32, 0.2);
      const lp = filter(ctx, 'lowpass', 900, 3, g);
      lp.frequency.setTargetAtTime(320, t, 0.06);
      osc(ctx, 'sawtooth', f, t, stop, lp);
      break;
    }
    case 'sub':
      sustained(0.55, 0.45);
      osc(ctx, 'sine', f, t, stop, g);
      osc(ctx, 'triangle', f * 2, t, stop, gainNode(ctx, 0.08, g));
      break;
    case 'square':
      sustained(0.22, 0.18);
      osc(ctx, 'square', f, t, stop, filter(ctx, 'lowpass', 1400, 0.7, g));
      break;
    case 'pluck': {
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.4, t + 0.003);
      g.gain.setTargetAtTime(0, t + 0.003, Math.min(0.3, len * 0.6));
      const lp = filter(ctx, 'lowpass', 1600, 4, g);
      lp.frequency.setTargetAtTime(220, t, 0.07);
      osc(ctx, 'sawtooth', f, t, stop, lp);
      break;
    }
    case 'upright': {
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.6, t + 0.006);
      g.gain.setTargetAtTime(0.25, t + 0.006, 0.12);
      g.gain.setTargetAtTime(0, t + len, 0.04);
      const lp = filter(ctx, 'lowpass', 700, 1, g);
      osc(ctx, 'triangle', f, t, stop, lp);
      osc(ctx, 'sine', f, t, stop, lp);
      break;
    }
    case 'fm':
      sustained(0.45, 0.32);
      fm(ctx, f, 1, 1.6, 0.08, t, stop, filter(ctx, 'lowpass', 1200, 1, g));
      break;
  }
}

function pad(ctx: Ctx, out: AudioNode, sound: PadSound, chord: number[], t: number, len: number): void {
  const tones = chord.slice(0, 3);
  const g = ctx.createGain();
  g.connect(out);
  const lvl = { saw: 0.05, organ: 0.035, choir: 0.07, glass: 0.06, strings: 0.045 }[sound];
  const atk = { saw: 0.12, organ: 0.02, choir: 0.3, glass: 0.01, strings: 0.25 }[sound];
  g.gain.setValueAtTime(0, t);
  g.gain.setTargetAtTime(lvl, t, atk);
  g.gain.setTargetAtTime(0, t + len - 0.05, sound === 'glass' ? 0.3 : 0.12);
  const stop = t + len + 0.6;
  switch (sound) {
    case 'saw': {
      const lp = filter(ctx, 'lowpass', 1100, 0.7, g);
      for (const m of tones) for (const d of [-7, 7]) osc(ctx, 'sawtooth', midiToFreq(m + 12), t, stop, lp, d);
      break;
    }
    case 'strings': {
      const lp = filter(ctx, 'lowpass', 2200, 0.7, g);
      const det: AudioParam[] = [];
      for (const m of tones) for (const d of [-10, 10]) det.push(osc(ctx, 'sawtooth', midiToFreq(m + 12), t, stop, lp, d).detune);
      vibrato(ctx, det, t, len, 5, 8, 0.1);
      break;
    }
    case 'organ':
      for (const m of tones) for (const h of [1, 2]) osc(ctx, 'sine', midiToFreq(m + 12) * h, t, stop, gainNode(ctx, h === 1 ? 1 : 0.5, g));
      break;
    case 'choir': {
      const f1 = filter(ctx, 'bandpass', 750, 4, g);
      const f2 = filter(ctx, 'bandpass', 1150, 5, g);
      const det: AudioParam[] = [];
      for (const m of tones) {
        const o = osc(ctx, 'sawtooth', midiToFreq(m + 12), t, stop, f1);
        o.connect(f2);
        det.push(o.detune);
      }
      vibrato(ctx, det, t, len, 4.5, 10, 0.2);
      break;
    }
    case 'glass':
      for (const m of tones) fm(ctx, midiToFreq(m + 24), 2, 0.6, 0.6, t, stop, g);
      break;
  }
}

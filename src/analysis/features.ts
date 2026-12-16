// 음원 분석: 소리가 "새로 시작되는 순간"(온셋)과 템포(BPM), 박의 위치를 찾는다.
// 브라우저 API 없이 순수 계산만 하므로 Web Worker 안에서 돌린다.

export interface Features {
  /** 초당 프레임 수 */
  fps: number;
  /** 0번 프레임의 시각(초) */
  t0: number;
  /** 온셋 강도 (스펙트럼 변화량) */
  onset: Float32Array;
  /** 저음역(킥·베이스) 온셋 강도 */
  low: Float32Array;
  /** 스펙트럼 무게중심(Hz) — 소리가 높은지 낮은지 */
  centroid: Float32Array;
  /** 음량 */
  rms: Float32Array;
  bpm: number;
  /** 어떤 마디의 첫 박 시각(초) */
  firstBeat: number;
  duration: number;
}

const FFT_SIZE = 1024;
const HOP = 128;
const TARGET_RATE = 22050;

export function extractFeatures(mono: Float32Array, sampleRate: number, progress?: (p: number) => void): Features {
  // 1) 22kHz 정도로 줄여서 계산량을 절반으로
  const factor = Math.max(1, Math.round(sampleRate / TARGET_RATE));
  const sr = sampleRate / factor;
  const n = Math.floor(mono.length / factor);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < factor; k++) s += mono[i * factor + k];
    x[i] = s / factor;
  }

  // 2) STFT → 스펙트럼 플럭스
  const frames = Math.max(0, Math.floor((n - FFT_SIZE) / HOP) + 1);
  const half = FFT_SIZE / 2;
  const win = new Float32Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_SIZE);
  const re = new Float32Array(FFT_SIZE);
  const im = new Float32Array(FFT_SIZE);
  const prev = new Float32Array(half);
  const binHz = sr / FFT_SIZE;
  const lowBin = Math.ceil(160 / binHz);

  const onset = new Float32Array(frames);
  const low = new Float32Array(frames);
  const centroid = new Float32Array(frames);
  const rms = new Float32Array(frames);

  for (let f = 0; f < frames; f++) {
    const off = f * HOP;
    let energy = 0;
    for (let i = 0; i < FFT_SIZE; i++) {
      const v = x[off + i];
      energy += v * v;
      re[i] = v * win[i];
      im[i] = 0;
    }
    fft(re, im);
    let flux = 0;
    let lowFlux = 0;
    let num = 0;
    let den = 0;
    for (let k = 1; k < half; k++) {
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      const logMag = Math.log1p(100 * mag);
      const d = logMag - prev[k];
      prev[k] = logMag;
      if (d > 0) {
        flux += d;
        if (k <= lowBin) lowFlux += d;
      }
      num += k * mag;
      den += mag;
    }
    onset[f] = flux;
    low[f] = lowFlux;
    centroid[f] = den > 1e-9 ? (num / den) * binHz : 0;
    rms[f] = Math.sqrt(energy / FFT_SIZE);
    if (progress && f % 4000 === 0) progress((f / frames) * 0.8);
  }

  const fps = sr / HOP;
  // 프레임 시각 = 창의 가운데 (내장 곡의 실제 킥 시각과 비교해 오차 ~1ms 로 확인)
  const t0 = (FFT_SIZE * 0.5) / sr;

  normalizeOnset(onset, fps);
  normalizeOnset(low, fps);

  progress?.(0.85);
  const { bpm, phase: rawPhase } = estimateTempo(onset, fps);
  const period = (60 / bpm) * fps;

  // 하이햇이 많은 곡은 엇박을 정박으로 착각하기 쉽다 → 저음(킥)이 더 많은 쪽을 정박으로
  const lowSum = (ph: number) => {
    let s = 0;
    for (let p = ph; p < frames; p += period) s += low[Math.round(p)] ?? 0;
    return s;
  };
  const phase = lowSum(rawPhase + period / 2) > lowSum(rawPhase) * 1.1 ? (rawPhase + period / 2) % period : rawPhase;

  // 3) 마디의 첫 박 찾기: 저음(킥)이 가장 강하게 몰리는 박을 1박으로
  let bestK = 0;
  let bestS = -1;
  for (let k = 0; k < 4; k++) {
    let s = 0;
    for (let p = phase + k * period; p < frames; p += 4 * period) s += low[Math.round(p)] ?? 0;
    if (s > bestS) {
      bestS = s;
      bestK = k;
    }
  }
  const spb = 60 / bpm;
  let firstBeat = t0 + (phase + bestK * period) / fps;
  firstBeat -= Math.floor(firstBeat / (4 * spb)) * 4 * spb;

  progress?.(1);
  return { fps, t0, onset, low, centroid, rms, bpm, firstBeat, duration: mono.length / sampleRate };
}

/** 부드럽게 한 뒤 주변 평균을 빼서 "튀는 부분"만 남긴다 */
function normalizeOnset(o: Float32Array, fps: number): void {
  const w = Math.max(1, Math.round(fps * 0.1));
  const src = Float32Array.from(o);
  // 이동 평균 (구간합)
  const cum = new Float64Array(src.length + 1);
  for (let i = 0; i < src.length; i++) cum[i + 1] = cum[i] + src[i];
  for (let i = 0; i < src.length; i++) {
    const a = Math.max(0, i - w);
    const b = Math.min(src.length, i + w + 1);
    const mean = (cum[b] - cum[a]) / (b - a);
    const sm = (src[i - 1] ?? src[i]) * 0.25 + src[i] * 0.5 + (src[i + 1] ?? src[i]) * 0.25;
    o[i] = Math.max(0, sm - mean);
  }
}

/** 자기상관으로 BPM 후보를 찾고, 빗(comb) 탐색으로 정밀하게 다듬는다 */
export function estimateTempo(o: Float32Array, fps: number): { bpm: number; phase: number } {
  const minBpm = 60;
  const maxBpm = 200;
  const lagMin = Math.floor((60 * fps) / maxBpm);
  const lagMax = Math.ceil((60 * fps) / minBpm);
  const len = o.length;
  if (len < lagMax * 4) return { bpm: 120, phase: 0 };

  const r = new Float64Array(lagMax * 2 + 2);
  for (let lag = lagMin; lag <= Math.min(lagMax * 2, len - 1); lag++) {
    let s = 0;
    for (let i = 0; i + lag < len; i++) s += o[i] * o[i + lag];
    r[lag] = s / (len - lag);
  }

  let bestLag = lagMin;
  let bestScore = -Infinity;
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const bpm = (60 * fps) / lag;
    // 사람이 자주 쓰는 템포(120 근처)를 약간 선호
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
    const score = (r[lag] + 0.5 * (r[lag * 2] ?? 0)) * prior;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  // 포물선 보간으로 소수점 lag
  const y0 = r[bestLag - 1] ?? r[bestLag];
  const y1 = r[bestLag];
  const y2 = r[bestLag + 1] ?? r[bestLag];
  const denom = y0 - 2 * y1 + y2;
  const lag0 = bestLag + (denom !== 0 ? (0.5 * (y0 - y2)) / denom : 0);
  const bpm0 = (60 * fps) / lag0;

  // 빗 탐색: 템포 ±2%, 모든 위상
  let best = { bpm: bpm0, phase: 0, score: -Infinity };
  for (let b = bpm0 * 0.98; b <= bpm0 * 1.02; b += 0.02) {
    const res = bestPhase(o, (60 * fps) / b);
    if (res.score > best.score) best = { bpm: b, phase: res.phase, score: res.score };
  }
  // 정수 BPM 에 아주 가까우면 정수로 맞춘다 (대부분의 곡은 정수 BPM)
  const rounded = Math.round(best.bpm);
  if (Math.abs(best.bpm - rounded) < 0.15) {
    const res = bestPhase(o, (60 * fps) / rounded);
    if (res.score >= best.score * 0.97) best = { bpm: rounded, phase: res.phase, score: res.score };
  } else {
    best.bpm = Math.round(best.bpm * 100) / 100;
  }
  return { bpm: best.bpm, phase: best.phase };
}

function bestPhase(o: Float32Array, period: number): { phase: number; score: number } {
  let bestP = 0;
  let bestS = -Infinity;
  const len = o.length;
  for (let p = 0; p < period; p += 0.5) {
    let s = 0;
    for (let t = p; t < len; t += period) {
      s += o[Math.round(t)] ?? 0;
      s += 0.4 * (o[Math.round(t + period / 2)] ?? 0);
    }
    if (s > bestS) {
      bestS = s;
      bestP = p;
    }
  }
  return { phase: bestP, score: bestS };
}

let twiddleRe = new Float32Array(0);
let twiddleIm = new Float32Array(0);

/** 제자리 radix-2 FFT */
function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  if (twiddleRe.length !== n / 2) {
    twiddleRe = new Float32Array(n / 2);
    twiddleIm = new Float32Array(n / 2);
    for (let k = 0; k < n / 2; k++) {
      twiddleRe[k] = Math.cos((-2 * Math.PI * k) / n);
      twiddleIm[k] = Math.sin((-2 * Math.PI * k) / n);
    }
  }
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const halfSize = size >> 1;
    const stride = n / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < halfSize; k++) {
        const wr = twiddleRe[k * stride];
        const wi = twiddleIm[k * stride];
        const a = i + k;
        const b = a + halfSize;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

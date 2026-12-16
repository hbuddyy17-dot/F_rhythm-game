import { extractFeatures } from './features';

self.onmessage = (e: MessageEvent<{ mono: Float32Array; sampleRate: number }>) => {
  const { mono, sampleRate } = e.data;
  try {
    const f = extractFeatures(mono, sampleRate, (p) => self.postMessage({ type: 'progress', p }));
    self.postMessage({ type: 'done', features: f }, { transfer: [f.onset.buffer, f.low.buffer, f.centroid.buffer, f.rms.buffer] });
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err) });
  }
};

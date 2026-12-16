// 사용자가 고른 음악 파일 → 디코딩 → (Worker 에서) 분석.

import { getAudio } from '../audio/engine';
import type { Features } from './features';

export interface DecodedSong {
  buffer: AudioBuffer;
  /** 원본 파일 바이트 (IndexedDB 저장용) */
  bytes: ArrayBuffer;
}

export async function decodeFile(file: File): Promise<DecodedSong> {
  const bytes = await file.arrayBuffer();
  // decodeAudioData 는 넘긴 버퍼를 비워버리므로 사본을 넘긴다.
  const buffer = await getAudio().decodeAudioData(bytes.slice(0));
  return { buffer, bytes };
}

export function analyzeBuffer(buffer: AudioBuffer, onProgress: (p: number) => void): Promise<Features> {
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) mono[i] += data[i] / buffer.numberOfChannels;
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const msg = e.data;
      if (msg.type === 'progress') onProgress(msg.p);
      else {
        worker.terminate();
        if (msg.type === 'done') resolve(msg.features as Features);
        else reject(new Error(msg.message));
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage({ mono, sampleRate: buffer.sampleRate }, [mono.buffer]);
  });
}

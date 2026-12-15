// 음 이름/코드 이름을 MIDI 번호로 바꾸는 작은 음악 이론 유틸리티.

const PITCH_CLASS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "C5", "F#4", "Bb3" → MIDI 번호 (C4 = 60) */
export function noteToMidi(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`잘못된 음 이름: ${name}`);
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return 12 * (Number(m[3]) + 1) + PITCH_CLASS[m[1]] + acc;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * "Am", "F", "C#m7", "Bb" → 코드 구성음 (근음이 MIDI 48~59 사이인 옥타브).
 * 첫 번째 원소가 근음.
 */
export function parseChord(symbol: string): number[] {
  const m = /^([A-G])([#b]?)(m?)(7?)$/.exec(symbol);
  if (!m) throw new Error(`잘못된 코드 이름: ${symbol}`);
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  const root = 48 + ((PITCH_CLASS[m[1]] + acc + 12) % 12);
  const third = m[3] ? 3 : 4;
  const tones = [root, root + third, root + 7];
  if (m[4]) tones.push(root + 10);
  return tones;
}

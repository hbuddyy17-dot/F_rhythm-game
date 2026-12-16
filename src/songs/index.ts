// 내장 곡 목록. 모두 이 프로젝트를 위해 새로 만든 오리지널 곡이며,
// 실행 시 Web Audio 신스로 렌더링되므로 음원 파일이 필요 없다.
//
// 곡 추가 방법: SongDef 하나를 만들어 SONGS 배열에 넣으면 채보 3종이 자동 생성된다.

import type { SongDef } from './types';

const neonDrift: SongDef = {
  id: 'neon-drift',
  title: 'Neon Drift',
  artist: 'F-Rhythm Sound Team',
  bpm: 118,
  accent: '#0b7a75',
  accent2: '#e6a100',
  leadWave: 'square',
  sections: {
    intro: {
      chords: ['Am', 'F', 'C', 'G'],
      drums: 'light',
      bass: 'root',
      pad: true,
    },
    verse: {
      chords: ['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G'],
      lead: [
        'A4 - C5 - E5 - D5 C5',
        'A4 - - - . . F4 G4',
        'G4 - E4 - G4 - C5 -',
        'B4 - - - D5 - B4 -',
        'A4 - C5 - E5 - G5 E5',
        'F5 - E5 - C5 - A4 -',
        'G4 - C5 - E5 - D5 -',
        'D5 - - - . . . .',
      ],
      drums: 'four',
      bass: 'eighth',
      pad: true,
    },
    chorus: {
      chords: ['F', 'G', 'Am', 'G', 'F', 'G', 'Am', 'Am'],
      lead: [
        'C5 C5 A4 C5 . C5 D5 E5',
        'D5 - B4 - G4 - . .',
        'E5 E5 C5 E5 . E5 G5 A5',
        'G5 - E5 - D5 - . .',
        'C5 C5 A4 C5 . C5 D5 E5',
        'D5 - B4 - D5 - E5 -',
        'A5 - G5 E5 . E5 D5 C5',
        'A4 - - - - - - -',
      ],
      drums: 'drive',
      bass: 'offbeat',
      pad: true,
    },
    bridge: {
      chords: ['Am', 'F', 'C', 'G'],
      lead: ['E5 - - - - - - -', 'F5 - - - - - - -', 'G5 - - - - - - -', 'B5 - - - - - - -'],
      drums: 'pulse',
      bass: 'root',
      pad: true,
    },
    outro: {
      chords: ['Am', 'Am'],
      lead: ['A4 - - - - - - -', '. . . . . . . .'],
      drums: 'none',
      bass: 'root',
      pad: true,
    },
  },
  arrangement: ['intro', 'verse', 'chorus', 'bridge', 'verse', 'chorus', 'outro'],
};

const paperLanterns: SongDef = {
  id: 'paper-lanterns',
  title: 'Paper Lanterns',
  artist: 'F-Rhythm Sound Team',
  bpm: 96,
  accent: '#e8590c',
  accent2: '#3d6bff',
  leadWave: 'triangle',
  sections: {
    intro: {
      chords: ['C', 'Am'],
      drums: 'light',
      bass: 'root',
      pad: true,
    },
    verse: {
      chords: ['C', 'Am', 'F', 'G', 'C', 'Am', 'F', 'G'],
      lead: [
        'E5 - G5 - E5 - D5 C5',
        'D5 - C5 - A4 - - -',
        'C5 - D5 - E5 - G5 -',
        'D5 - - - - - . .',
        'E5 - G5 - A5 - G5 E5',
        'D5 - C5 - A4 - C5 -',
        'D5 - E5 - D5 - C5 A4',
        'C5 - - - - - - -',
      ],
      drums: 'half',
      bass: 'root',
      pad: true,
    },
    chorus: {
      chords: ['F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'C'],
      lead: [
        'A5 - G5 - A5 - C6 -',
        'B5 - G5 - D5 - - -',
        'G5 - E5 - G5 - B5 -',
        'A5 - - - E5 - - -',
        'F5 - A5 - C6 - A5 -',
        'G5 - D5 - G5 - B5 -',
        'C6 - - - G5 - E5 -',
        'C5 - - - - - - -',
      ],
      drums: 'four',
      bass: 'eighth',
      pad: true,
    },
    outro: {
      chords: ['C', 'C'],
      lead: ['C5 - E5 - G5 - C6 -', 'C6 - - - - - - -'],
      drums: 'none',
      bass: 'root',
      pad: true,
    },
  },
  arrangement: ['intro', 'verse', 'chorus', 'verse', 'chorus', 'outro'],
};

const overclock: SongDef = {
  id: 'overclock',
  title: 'Overclock',
  artist: 'F-Rhythm Sound Team',
  bpm: 150,
  accent: '#d00026',
  accent2: '#ffb000',
  leadWave: 'sawtooth',
  sections: {
    intro: {
      chords: ['Em', 'C', 'G', 'D'],
      drums: 'four',
      bass: 'eighth',
      pad: false,
    },
    verse: {
      chords: ['Em', 'C', 'G', 'D', 'Em', 'C', 'G', 'D'],
      lead: [
        'E5 . E5 . G5 . E5 D5',
        'E5 . E5 . G5 . A5 G5',
        'D5 . D5 . B4 . D5 E5',
        'F#5 - - - A5 - F#5 -',
        'E5 . E5 . G5 . E5 D5',
        'E5 . G5 . B5 . A5 G5',
        'D5 . B4 . G4 . B4 D5',
        'E5 - - - - - . .',
      ],
      drums: 'four',
      bass: 'eighth',
      pad: true,
    },
    drop: {
      chords: ['C', 'D', 'Em', 'Em', 'C', 'D', 'B', 'Em'],
      lead: [
        'G5 G5 E5 G5 A5 G5 E5 D5',
        'F#5 - D5 - A4 - D5 -',
        'E5 G5 B5 G5 E5 G5 B5 G5',
        'E5 - - - D5 - B4 -',
        'G5 G5 E5 G5 A5 G5 E5 D5',
        'F#5 - A5 - D6 - A5 -',
        'D#5 - F#5 - B5 - A5 -',
        'G5 - - - E5 - - -',
      ],
      drums: 'drive',
      bass: 'offbeat',
      pad: true,
    },
    breakdown: {
      chords: ['Em', 'C', 'G', 'D'],
      lead: ['B4 - - - - - - -', 'C5 - - - - - - -', 'D5 - - - - - - -', 'F#5 - - - - - - -'],
      drums: 'half',
      bass: 'root',
      pad: true,
    },
    outro: {
      chords: ['Em', 'Em'],
      lead: ['E5 - B4 - G4 - E4 -', 'E4 - - - - - - -'],
      drums: 'light',
      bass: 'root',
      pad: true,
    },
  },
  arrangement: ['intro', 'verse', 'drop', 'breakdown', 'verse', 'drop', 'outro'],
};

export const SONGS: SongDef[] = [paperLanterns, neonDrift, overclock];

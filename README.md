# F·RHYTHM

모바일(터치)과 PC(키보드)에서 모두 플레이할 수 있는 웹 기반 리듬 게임입니다.
첫 번째 모드는 **4레인 낙하형 노트** 방식이며, 이후 원버튼 궤도형·박자 타격형 같은 모드를 같은 엔진 위에 추가할 수 있도록 설계했습니다.

## 실행

```bash
npm install
npm run dev      # http://localhost:5173 (같은 와이파이의 휴대폰에서도 접속 가능)
npm run build    # dist/ 에 정적 파일 생성 → 아무 웹 호스팅에 올리면 끝
```

## 조작

| | PC | 모바일 |
|---|---|---|
| 노트 치기 | `D` `F` `J` `K` (또는 ← ↓ ↑ →) | 레인 터치 (멀티터치 지원) |
| 롱노트 | 끝날 때까지 누르고 있기 | 끝날 때까지 누르고 있기 |
| 일시정지 | `Esc` / `P` | 왼쪽 위 Ⅱ 버튼 |

## 지금 들어있는 것

- **오리지널 곡 3개** (Paper Lanterns 96BPM · Neon Drift 118BPM · Overclock 150BPM)
  음원 파일 없이 코드로 작곡되어 있고, 실행 시 Web Audio 신스로 렌더링됩니다.
- **채보 자동 생성** — 멜로디 음높이를 따라 레인 배치, 긴 음은 롱노트, HARD 는 드럼으로 동시치기 추가. 곡마다 EASY / NORMAL / HARD.
- **오디오 시계 기반 판정** — 프레임이 아니라 실제 출력되는 소리 시각 + 입력 이벤트의 타임스탬프로 판정 (PERFECT ±45ms, GREAT ±90ms, GOOD ±135ms), FAST/SLOW 표시.
- 점수(최대 1,000,000), 콤보, 정확도, 랭크(S~D), FULL COMBO / ALL PERFECT, 최고 기록 저장
- 설정: 노트 속도, 싱크 보정(ms), **싱크 자동 측정**(메트로놈에 맞춰 탭), 타격음, 오토플레이
- 일시정지 → 3초 카운트다운 후 재개, 다른 앱으로 전환하면 자동 일시정지

## 폴더 구조

```
src/
  app.ts               화면 전환 (타이틀 · 곡 선택 · 결과 · 설정 · 싱크 측정)
  storage.ts           설정 / 최고 기록 (localStorage)
  audio/
    engine.ts          AudioContext, 오디오 시계(AudioClock), 타격음
    synth.ts           곡 → AudioBuffer 오프라인 렌더링
    theory.ts          음 이름·코드 → MIDI
  songs/
    index.ts           곡 데이터 (여기에 곡 추가)
    types.ts           곡 정의 형식
    timeline.ts        곡 정의 → 초 단위 이벤트 목록
  chart/
    generate.ts        이벤트 → 난이도별 채보
    types.ts           채보 형식 { time, lane, dur }
  game/
    lane-game.ts       4레인 모드 (입력 · 판정 · 렌더링)
    judge.ts           판정 범위, 점수 계산
```

## 곡 추가하기

`src/songs/index.ts` 에 `SongDef` 하나를 추가하고 `SONGS` 배열에 넣으면 채보 3종이 자동으로 만들어집니다.
멜로디는 마디마다 8칸(8분음표)으로 적습니다. 음 이름 = 새 음, `-` = 앞 음 늘이기, `.` = 쉼표.

```ts
lead: [
  'A4 - C5 - E5 - D5 C5',   // 1마디
  'A4 - - - . . F4 G4',     // 2마디
],
```

## 다음 단계 아이디어

1. **실제 음원(mp3/ogg) 지원** — `decodeAudioData` 로 만든 AudioBuffer 를 그대로 게임에 넘기면 됨 + 손으로 짠 채보(JSON) 로더
2. **채보 에디터** — 곡을 재생하며 키를 눌러 노트를 찍고 JSON 으로 저장
3. **원버튼 모드** — 한 버튼만으로 박자에 맞춰 길을 따라가는 궤도형, 또는 정해진 박에 한 번 치는 박자 타격형. `game/` 아래에 새 모드를 만들고 오디오 시계·판정·점수는 그대로 재사용
4. 레인 수 선택(4/5/6키), 노트 스킨, 배경 연출(곡 구간별 이펙트)
5. 모바일 앱 패키징 (Capacitor 등으로 Android/iOS 빌드)

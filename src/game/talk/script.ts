// 통역 모드의 대사와 이야기. 곡마다 한 편의 에피소드.
// 대사를 바꾸거나 새 에피소드를 추가하려면 이 파일만 고치면 된다.

export interface Character {
  name: string;
  /** 구슬·캐릭터 색 */
  color: string;
  /** 한 단계 진한 색 (그림자·눈꺼풀) */
  tint: string;
}

export interface Episode {
  label: string;
  title: string;
  /** [왼쪽 화자 대사들, 오른쪽 화자 대사들] — 순서대로, 모자라면 처음부터 반복 */
  lines: [string[], string[]];
  /** 신뢰도에 따른 결말 [좋음, 보통, 나쁨] */
  outcomes: [string, string, string];
}

export const LEFT: Character = { name: '루모', color: '#7ed691', tint: '#4fae63' };
export const RIGHT: Character = { name: '한별', color: '#e4846e', tint: '#c45f49' };

const EPISODES: Record<string, Episode> = {
  'paper-lanterns': {
    label: '1화',
    title: '첫 만남',
    lines: [
      ['안녕, 작은 별의 사람들', '우리는 루모라고 해', '빛을 따라 여기까지 왔어', '너희 노래가 들렸거든', '등불이 참 예쁘구나', '우리도 빛으로 말해', '친구가 되고 싶어', '다시 만나자, 지구'],
      ['어서 오세요, 먼 손님', '저는 지구 대표 한별입니다', '긴 여행이었겠어요', '노래를 좋아하시나요?', '이 등불은 환영의 뜻이에요', '천천히 이야기해요', '저희도 친구가 되고 싶어요', '언제든 또 오세요'],
    ],
    outcomes: ['루모와 친구가 되었다!', '조금 어색했지만 인사는 나눴다', '루모가 고개를 갸웃하며 떠났다…'],
  },
  'neon-drift': {
    label: '2화',
    title: '빛과 음악의 거래',
    lines: [
      ['오늘은 거래를 하러 왔어', '우리 별의 빛 결정이야', '너희 음악과 바꾸고 싶어', '한 곡에 결정 세 개 어때?', '너무 비싸다고?', '그럼 춤도 가르쳐 줄게', '좋아, 거래 성립!', '네온 불빛이 마음에 들어'],
      ['환영합니다, 루모 대표님', '정말 아름다운 결정이네요', '음악이라면 많아요', '음… 조금 비싼데요', '결정 다섯 개는 어떠세요?', '춤이라니, 좋아요!', '그럼 악수할까요?', '다음엔 저희가 갈게요'],
    ],
    outcomes: ['거래 대성공! 빛 결정을 받았다', '그럭저럭 거래가 성사됐다', '협상 결렬… 서로 다른 걸 원한 것 같다'],
  },
  overclock: {
    label: '3화',
    title: '긴급 회담',
    lines: [
      ['지구의 신호가 이상해!', '우리 별을 공격한 거야?', '빛이 다 꺼지고 있어', '설명해, 지금 당장!', '…실수였다고?', '그 말을 믿어도 될까', '좋아, 함께 고치자', '다시는 이러지 마'],
      ['잠깐만요, 오해예요!', '위성이 고장 난 거예요', '지금 바로 끄겠습니다', '정말 죄송합니다', '피해는 저희가 돕겠어요', '약속할게요', '고마워요, 루모', '우린 친구니까요'],
    ],
    outcomes: ['오해가 풀렸다! 우정이 더 단단해졌다', '일단 진정은 됐지만 불씨가 남았다', '통역 실패… 루모의 빛이 꺼져 버렸다'],
  },
};

/** 내 노래 등 에피소드가 없는 곡: 자유 통역 */
const FREE_TALK: Episode = {
  label: '자유 통역',
  title: '음악 이야기',
  lines: [
    ['이 노래 좋다!', '박자가 신나', '너희 별 음악 최고야', '한 번 더 들려줘', '춤추고 싶어', '이건 무슨 악기야?', '몸이 저절로 움직여', '우리 별에도 틀어줄게'],
    ['제가 좋아하는 곡이에요', '같이 들어요', '이 부분이 최고예요', '따라 불러 봐요', '리듬 잘 타시네요', '다음 곡도 있어요', '볼륨 올릴게요', '오늘 즐거웠어요'],
  ],
  outcomes: ['완벽한 통역! 분위기 최고', '대화가 즐겁게 이어졌다', '서로 무슨 말인지 몰랐다…'],
};

export function episodeFor(songId: string): Episode {
  return EPISODES[songId] ?? FREE_TALK;
}

/** 외계어 글자 (구슬 안에 그려짐) */
const ALIEN_GLYPHS = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';

export function alienGlyph(text: string): string {
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return ALIEN_GLYPHS[h % ALIEN_GLYPHS.length];
}

/** 오역된 글자 */
export function garble(text: string): string {
  const junk = '#※?!@*~%';
  let out = '';
  let i = 0;
  for (const c of text) out += c === ' ' ? ' ' : junk[(c.charCodeAt(0) + i++) % junk.length];
  return out;
}

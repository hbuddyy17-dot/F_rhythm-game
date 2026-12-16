// 통역 모드의 대사와 이야기. 곡마다 한 편의 에피소드, 에피소드마다 다른 외계인과 무대.
// 대사를 바꾸거나 새 에피소드를 추가하려면 이 파일만 고치면 된다.
//  - 대사는 한 줄에 13자 안팎 (휴대폰 화면의 자막 창에 들어가는 길이)
//  - lines 는 [외계인 대사들, 한별 대사들], 순서대로 쓰이고 모자라면 처음부터 반복

export interface AlienLook {
  /** 몸 모양 */
  body: 'blob' | 'tall' | 'cube' | 'jelly' | 'cloud' | 'star' | 'robot';
  eyes: 1 | 2 | 3;
  /** 머리 위 장식 */
  top: 'antenna' | 'ears' | 'horns' | 'leaf' | 'crown' | 'bolt' | 'spikes' | 'none';
}

export interface Character {
  name: string;
  /** 구슬·캐릭터 색 */
  color: string;
  /** 한 단계 진한 색 (그림자·눈꺼풀) */
  tint: string;
  /** 외계인 생김새 (지구인은 없음) */
  look?: AlienLook;
}

/** 무대 배경 */
export interface Scene {
  /** 하늘 무늬의 두 색 */
  sky: [string, string];
  pattern: 'wave' | 'checker' | 'dots' | 'diagonal' | 'zigzag' | 'grid' | 'stars';
  /** 바닥 체크무늬의 두 색 */
  floor: [string, string];
  /** 하늘에 떠다니는 것 */
  particles: 'none' | 'stars' | 'bubbles' | 'snow' | 'rain' | 'fireflies' | 'sand' | 'confetti' | 'petals';
  /** 구슬이 날아가는 길 안내 점 색 (하늘과 잘 구분되게) */
  dot: string;
}

export interface Episode {
  label: string;
  title: string;
  alien: Character;
  scene: Scene;
  /** [외계인 대사들, 한별 대사들] */
  lines: [string[], string[]];
  /** 신뢰도에 따른 결말 [좋음, 보통, 나쁨] */
  outcomes: [string, string, string];
}

/** 지구 대표 (언제나 오른쪽) */
export const HUMAN: Character = { name: '한별', color: '#e4846e', tint: '#c45f49' };

// ───────────────────────── 외계인들 ─────────────────────────

const LUMO: Character = { name: '루모', color: '#7ed691', tint: '#4fae63', look: { body: 'blob', eyes: 2, top: 'antenna' } };
const MUMU: Character = { name: '무무', color: '#8fb8f0', tint: '#5d86c9', look: { body: 'jelly', eyes: 2, top: 'none' } };
const POPO: Character = { name: '포포', color: '#f2a7c3', tint: '#d07a9c', look: { body: 'blob', eyes: 2, top: 'ears' } };
const GORO: Character = { name: '고로', color: '#c2a48a', tint: '#957760', look: { body: 'cube', eyes: 1, top: 'spikes' } };
const SISI: Character = { name: '시시', color: '#c7e07a', tint: '#9cb54e', look: { body: 'tall', eyes: 2, top: 'leaf' } };
const PIKO: Character = { name: '피코', color: '#eccb67', tint: '#c9a33e', look: { body: 'tall', eyes: 1, top: 'bolt' } };
const BIBI: Character = { name: '비비', color: '#a9cdef', tint: '#7aa6d1', look: { body: 'cloud', eyes: 2, top: 'none' } };
const KURU: Character = { name: '쿠루', color: '#f0b27a', tint: '#cc8a52', look: { body: 'blob', eyes: 2, top: 'crown' } };
const ORU: Character = { name: '오르', color: '#8a8fe0', tint: '#5f63b8', look: { body: 'tall', eyes: 3, top: 'antenna' } };
const LULU: Character = { name: '루루', color: '#f7b6d2', tint: '#d888ad', look: { body: 'star', eyes: 2, top: 'none' } };
const BOLT: Character = { name: '볼트', color: '#9aa7b8', tint: '#6f7c8e', look: { body: 'robot', eyes: 2, top: 'bolt' } };
const BANDI: Character = { name: '반디', color: '#e9f08a', tint: '#bfc45a', look: { body: 'blob', eyes: 2, top: 'antenna' } };
const SAGU: Character = { name: '사구', color: '#e4b46e', tint: '#bd8a45', look: { body: 'tall', eyes: 2, top: 'horns' } };
const SOBOK: Character = { name: '소복', color: '#eef1fa', tint: '#c3cbe2', look: { body: 'cloud', eyes: 2, top: 'ears' } };
const JJALANG: Character = { name: '짤랑', color: '#d6b0f2', tint: '#a982cc', look: { body: 'cube', eyes: 2, top: 'crown' } };

// ───────────────────────── 무대들 ─────────────────────────

const PINK_ROOM: Scene = { sky: ['#fbe7ef', '#efd7e9'], pattern: 'wave', floor: ['#3d2638', '#4a2f45'], particles: 'none', dot: '#dcbcd6' };

const EPISODES: Record<string, Episode> = {
  'paper-lanterns': {
    label: '1화',
    title: '첫 만남',
    alien: LUMO,
    scene: PINK_ROOM,
    lines: [
      ['안녕, 작은 별의 사람들', '우리는 루모라고 해', '빛을 따라 여기까지 왔어', '너희 노래가 들렸거든', '등불이 참 예쁘구나', '우리도 빛으로 말해', '친구가 되고 싶어', '다시 만나자, 지구'],
      ['어서 오세요, 먼 손님', '저는 지구 대표 한별이에요', '긴 여행이었겠어요', '노래를 좋아하시나요?', '등불은 환영의 뜻이에요', '천천히 이야기해요', '저희도 친구가 되고 싶어요', '언제든 또 오세요'],
    ],
    outcomes: ['루모와 친구가 되었다!', '조금 어색했지만 인사는 나눴다', '루모가 고개를 갸웃하며 떠났다…'],
  },
  'jellyfish-lullaby': {
    label: '2화',
    title: '바다 별의 손님',
    alien: MUMU,
    scene: { sky: ['#d7ecfb', '#c3def5'], pattern: 'wave', floor: ['#2d4a6b', '#365a80'], particles: 'bubbles', dot: '#a3c4e3' },
    lines: [
      ['뽀글… 여긴 너무 건조해', '바다 별에서 온 무무야', '너희 별에도 바다가 있지?', '물속에서 노래하는 고래', '그 노래를 배우고 싶어', '우린 빛으로 춤을 춰', '같이 헤엄칠래?', '파도 소리 잊지 않을게'],
      ['물 한 잔 드릴까요?', '반가워요, 무무 씨', '네, 아주 넓은 바다요', '고래 노래 들어 봤어요?', '녹음해서 선물할게요', '해파리 춤 멋져요', '수영은 자신 있어요', '또 놀러 오세요'],
    ],
    outcomes: ['무무가 고래 노래를 안고 돌아갔다', '물 한 잔에 조금 기운을 차렸다', '무무가 말라서 쪼그라들었다…'],
  },
  'neon-drift': {
    label: '3화',
    title: '빛과 음악의 거래',
    alien: LUMO,
    scene: { sky: ['#3d2a55', '#46315f'], pattern: 'grid', floor: ['#24132a', '#2f1d38'], particles: 'stars', dot: '#6a5290' },
    lines: [
      ['오늘은 거래를 하러 왔어', '우리 별의 빛 결정이야', '너희 음악과 바꾸고 싶어', '한 곡에 결정 세 개 어때?', '너무 비싸다고?', '그럼 춤도 가르쳐 줄게', '좋아, 거래 성립!', '네온 불빛이 마음에 들어'],
      ['환영해요, 루모 대표님', '정말 아름다운 결정이네요', '음악이라면 많아요', '음… 조금 비싼데요', '결정 다섯 개는 어때요?', '춤이라니, 좋아요!', '그럼 악수할까요?', '다음엔 저희가 갈게요'],
    ],
    outcomes: ['거래 대성공! 빛 결정을 받았다', '그럭저럭 거래가 성사됐다', '협상 결렬… 서로 다른 걸 원했다'],
  },
  'moon-bakery': {
    label: '4화',
    title: '달 빵집',
    alien: POPO,
    scene: { sky: ['#fdf1d8', '#f6e2bb'], pattern: 'dots', floor: ['#8a5a3c', '#9a6847'], particles: 'none', dot: '#e3c995' },
    lines: [
      ['달 빵집 포포예요!', '갓 구운 달빵 있어요', '지구 빵도 궁금해요', '크림빵이 뭐예요?', '우린 별가루를 넣어요', '한 입 드셔 보세요', '바꿔 먹을까요?', '단골 되어 주세요'],
      ['냄새가 정말 좋네요', '하나 살 수 있을까요?', '지구엔 크림빵이 있어요', '부드럽고 달콤해요', '별가루요? 신기하다', '음! 쫀득해요', '좋아요, 바꿔요', '매주 올게요'],
    ],
    outcomes: ['빵 교환 성공! 포포가 크림빵에 반했다', '빵은 샀지만 조금 탔다', '주문이 엉켜 돌덩이 빵이 나왔다…'],
  },
  'crater-funk': {
    label: '5화',
    title: '돌 행성의 요리사',
    alien: GORO,
    scene: { sky: ['#f3d9c9', '#e9c6b2'], pattern: 'zigzag', floor: ['#6b4a3a', '#7a5544'], particles: 'none', dot: '#d6ad96' },
    lines: [
      ['나는 요리사 고로다', '돌 수프를 끓이는 중', '지구 요리법을 알려줘', '매운 게 뭐지?', '고추? 이 빨간 돌?', '맛을 보겠다… 으악!', '입에서 불이 난다!', '이 맛, 우리 별에 퍼뜨리마'],
      ['안녕하세요, 셰프님', '돌 수프라니 놀랍네요', '김치찌개를 알려 드릴게요', '혀가 얼얼한 맛이에요', '그건 채소예요, 고추', '조금만 넣으세요!', '우유 드세요, 빨리!', '레시피 적어 드릴게요'],
    ],
    outcomes: ['고로가 매운맛 요리사가 되었다', '맵긴 했지만 레시피는 전했다', '고로의 주방이 불바다가 됐다…'],
  },
  'static-garden': {
    label: '6화',
    title: '꽃이 안 피는 별',
    alien: SISI,
    scene: { sky: ['#e6f5dc', '#d5ecc8'], pattern: 'diagonal', floor: ['#4d6b3c', '#5a7a46'], particles: 'petals', dot: '#b7d6a2' },
    lines: [
      ['햇빛이 따뜻하네', '나는 정원사 시시', '우리 별엔 꽃이 안 피어', '씨앗을 나눠 줄래?', '해바라기? 이름이 예뻐', '해를 따라 고개를 돌려?', '나도 해를 좋아해', '꽃이 피면 보여 줄게'],
      ['어서 오세요, 시시 님', '정원을 가꾸신다고요', '씨앗을 준비했어요', '해바라기 씨예요', '물을 자주 주세요', '네, 해를 따라 돌아요', '시시 님을 닮았네요', '사진 꼭 보내 주세요'],
    ],
    outcomes: ['시시 별에 해바라기가 피었다', '싹은 났지만 꽃은 아직이다', '씨앗 대신 돌을 심어 버렸다…'],
  },
  'comet-express': {
    label: '7화',
    title: '혜성 택배',
    alien: PIKO,
    scene: { sky: ['#dfe9fb', '#cfdcf6'], pattern: 'diagonal', floor: ['#34416a', '#3b4a74'], particles: 'stars', dot: '#afc0e6' },
    lines: [
      ['빨리빨리! 혜성 택배!', '지구 한별 님 맞죠?', '여기 서명해 주세요', '어, 상자가 바뀌었나?', '이건 화성행 짐인데…', '죄송해요, 다시 올게요!', '이번엔 맞죠? 그쵸?', '별점 다섯 개 부탁해요'],
      ['네, 제가 한별이에요', '무슨 택배일까요?', '어디에 서명하죠?', '상자가 움직이는데요?', '안에서 소리가 나요', '천천히 오셔도 돼요', '네, 이게 맞아요', '다섯 개 드릴게요'],
    ],
    outcomes: ['택배 무사 도착! 별점 다섯 개', '한 번 헤맸지만 결국 받았다', '택배가 화성으로 가 버렸다…'],
  },
  'pixel-rain': {
    label: '8화',
    title: '비 오는 별',
    alien: BIBI,
    scene: { sky: ['#d5dde8', '#c6d0de'], pattern: 'wave', floor: ['#3d4d63', '#45576f'], particles: 'rain', dot: '#a9b8ca' },
    lines: [
      ['훌쩍… 나는 비비야', '내가 가면 비가 와', '다들 우산을 펴고 숨어', '나도 맑은 날이 좋은데', '우산이 뭐야?', '비가 좋다고? 정말?', '무지개가 뜬다고?', '울지 않고 웃어 볼게'],
      ['울지 마세요, 비비 씨', '비 덕분에 꽃이 자라요', '비 막는 작은 지붕이에요', '같이 쓸까요?', '빗소리는 음악 같아요', '정말이에요', '비 그치면 무지개가 떠요', '같이 무지개 봐요'],
    ],
    outcomes: ['비 갠 하늘에 무지개가 떴다', '비는 그쳤지만 아직 흐리다', '폭우가 쏟아져 모두 젖었다…'],
  },
  'ring-planet-swing': {
    label: '9화',
    title: '고리 행성 무도회',
    alien: KURU,
    scene: { sky: ['#fbe3d0', '#f6d2b8'], pattern: 'checker', floor: ['#7a3d5e', '#8a4a6c'], particles: 'confetti', dot: '#e6bc9c' },
    lines: [
      ['무도회에 초대할게', '나는 사회자 쿠루', '드레스 코드는 반짝이', '지구 춤을 보여 줘', '오, 그 스텝 멋진데?', '우리 춤은 빙글빙글', '같이 돌아 볼까?', '오늘 주인공은 너야'],
      ['초대해 줘서 고마워요', '무도회는 처음이에요', '반짝이 옷 입고 갈게요', '이건 디스코예요', '쿠루 씨도 따라 해 봐요', '어지러울 것 같아요', '좋아요, 하나 둘 셋!', '최고의 밤이에요'],
    ],
    outcomes: ['무도회의 주인공이 되었다!', '발을 몇 번 밟았지만 즐거웠다', '빙글빙글 돌다 고리 밖으로 날아갔다…'],
  },
  overclock: {
    label: '10화',
    title: '긴급 회담',
    alien: LUMO,
    scene: { sky: ['#f6d0d0', '#efbdbd'], pattern: 'zigzag', floor: ['#4a2030', '#5a2a3c'], particles: 'none', dot: '#dfa3a3' },
    lines: [
      ['지구의 신호가 이상해!', '우리 별을 공격한 거야?', '빛이 다 꺼지고 있어', '설명해, 지금 당장!', '…실수였다고?', '그 말을 믿어도 될까', '좋아, 함께 고치자', '다시는 이러지 마'],
      ['잠깐만요, 오해예요!', '위성이 고장 난 거예요', '지금 바로 끌게요', '정말 죄송합니다', '피해는 저희가 도울게요', '약속할게요', '고마워요, 루모', '우린 친구니까요'],
    ],
    outcomes: ['오해가 풀렸다! 우정이 더 단단해졌다', '일단 진정은 됐지만 불씨가 남았다', '통역 실패… 루모의 빛이 꺼져 버렸다'],
  },
  'deep-signal': {
    label: '11화',
    title: '천 년 전의 신호',
    alien: ORU,
    scene: { sky: ['#2b2d52', '#33365e'], pattern: 'stars', floor: ['#1f2040', '#262850'], particles: 'stars', dot: '#5c619a' },
    lines: [
      ['…들리나… 지구…', '나는 별의 등대지기 오르', '천 년 전 신호를 받았어', '"누구 없나요?" 라고', '그건 너희가 보낸 거야', '답장이 늦어 미안해', '우린 여기 있었어', '이제 외롭지 않아'],
      ['네, 잘 들려요!', '등대지기라니 멋져요', '천 년 전이요?', '옛날 탐사선이에요', '답장이라니 꿈 같아요', '괜찮아요, 와 줬잖아요', '저희도 여기 있어요', '계속 이야기해요'],
    ],
    outcomes: ['천 년 만의 답장이 닿았다', '신호가 지직거렸지만 마음은 통했다', '신호가 끊겨 오르가 사라졌다…'],
  },
  'candy-nebula': {
    label: '12화',
    title: '사탕 성운의 꼬마',
    alien: LULU,
    scene: { sky: ['#fde4f0', '#f9d3e6'], pattern: 'dots', floor: ['#b04f7e', '#c05e8c'], particles: 'confetti', dot: '#ebb9d2' },
    lines: [
      ['사탕 성운에 잘 왔어', '나는 루루, 일곱 살이야', '지구엔 무슨 사탕 있어?', '솜사탕? 구름 맛이야?', '우리 사탕은 톡톡 튀어', '이 닦기 싫어', '양치하면 반짝인다고?', '약속! 매일 닦을게'],
      ['안녕, 루루야', '일곱 살? 씩씩하구나', '솜사탕이 있어', '응, 달콤한 구름이야', '입안에서 별이 터지네', '양치는 꼭 해야 해', '이가 별처럼 반짝여', '착하다, 루루'],
    ],
    outcomes: ['루루와 사탕 친구가 되었다', '사탕은 나눴지만 양치는 미뤘다', '루루가 울음을 터뜨렸다…'],
  },
  'iron-parade': {
    label: '13화',
    title: '로봇 국경 검문소',
    alien: BOLT,
    scene: { sky: ['#e3e7ec', '#d3d9e0'], pattern: 'grid', floor: ['#3a4250', '#444d5c'], particles: 'none', dot: '#b4bcc8' },
    lines: [
      ['정지. 신분을 확인한다', '나는 국경 관리자 볼트', '가방 속 물건을 말하라', '이 둥근 물체는 무엇인가', '사과? 폭발하지 않는가', '맛을 분석한다… 삐빅', '달콤함 수치 최대', '통과를 허가한다'],
      ['지구 대표 한별입니다', '수고 많으세요', '옷이랑 간식이에요', '그건 사과예요', '안 터져요, 먹는 거예요', '한 입 드셔 보세요', '맛있죠?', '고마워요, 볼트 씨'],
    ],
    outcomes: ['볼트가 사과 팬이 되어 길을 열었다', '검사는 길었지만 통과했다', '수상한 자로 찍혀 돌려보내졌다…'],
  },
  'firefly-night': {
    label: '14화',
    title: '반딧불 축제',
    alien: BANDI,
    scene: { sky: ['#2a2f4a', '#323858'], pattern: 'wave', floor: ['#1f3328', '#26402f'], particles: 'fireflies', dot: '#4f587e' },
    lines: [
      ['오늘은 반딧불 축제야', '나는 불빛 담당 반디', '불을 켜면 소원이 이뤄져', '근데 내 불이 약해', '자꾸 깜빡거려', '노래하면 밝아진대', '같이 불러 줄래?', '봐, 제일 밝게 빛나!'],
      ['축제라니 신나요', '반디 씨 불빛 예뻐요', '무슨 소원 빌까요?', '괜찮아요, 천천히', '깜빡여도 예뻐요', '좋아요, 노래해요', '하나, 둘, 셋!', '정말 눈부셔요'],
    ],
    outcomes: ['반디의 불빛이 축제를 밝혔다', '불빛은 켜졌지만 조금 흐릿했다', '반디의 불이 꺼져 버렸다…'],
  },
  'sandstorm-run': {
    label: '15화',
    title: '모래 행성 경주',
    alien: SAGU,
    scene: { sky: ['#fbe6c4', '#f5d6a6'], pattern: 'wave', floor: ['#b97f42', '#c98f4f'], particles: 'sand', dot: '#e6c08a' },
    lines: [
      ['모래 경주에 잘 왔어', '나는 챔피언 사구', '네 탈것은 어디 있지?', '자전거? 바퀴가 두 개?', '모래에 빠질 텐데', '좋아, 내 등에 타', '꽉 잡아, 출발한다!', '하하, 우리가 일등이다'],
      ['안녕하세요, 챔피언', '경주는 처음이에요', '자전거를 가져왔어요', '네, 페달을 밟아요', '아… 벌써 빠졌어요', '정말요? 고마워요', '으아아, 빨라요!', '최고의 경주였어요'],
    ],
    outcomes: ['사구와 함께 우승했다!', '완주는 했지만 모래투성이다', '모래 폭풍에 길을 잃었다…'],
  },
  'snow-globe': {
    label: '16화',
    title: '눈 내리는 별의 선물',
    alien: SOBOK,
    scene: { sky: ['#dde8f6', '#cfdcf0'], pattern: 'dots', floor: ['#5b6f94', '#6a7fa5'], particles: 'snow', dot: '#b5c5de' },
    lines: [
      ['소복소복, 눈 오는 별이야', '나는 소복이라고 해', '오늘은 선물 교환 날이야', '지구 선물은 뭐야?', '목도리? 목이 어디지?', '이건 우리 별 눈송이', '녹지 않는 눈이야', '내년에도 같이 하자'],
      ['와, 눈이 펑펑 와요', '이름처럼 포근하네요', '선물 준비했어요', '손뜨개 목도리예요', '음… 몸에 감아 봐요', '반짝반짝 예뻐요', '평생 간직할게요', '꼭이요, 약속'],
    ],
    outcomes: ['따뜻한 선물을 주고받았다', '목도리가 꼬였지만 기뻐했다', '선물이 바뀌어 서운해졌다…'],
  },
  'galaxy-market': {
    label: '17화',
    title: '은하 시장의 흥정',
    alien: JJALANG,
    scene: { sky: ['#f5e6fb', '#ead3f6'], pattern: 'checker', floor: ['#5d3a7a', '#6c4789'], particles: 'none', dot: '#d5badf' },
    lines: [
      ['어서 와, 은하 시장이야!', '나는 상인 짤랑', '별 지도가 단돈 백 코인', '비싸다고? 그럼 구십!', '지구 동전은 반짝이네', '그 동전 셋이면 줄게', '별사탕도 덤으로 줄게', '또 오면 깎아 줄게'],
      ['구경만 할게요', '별 지도요? 멋지네요', '너무 비싸요', '오십은 안 될까요?', '이건 백 원짜리예요', '좋아요, 거래해요', '와, 고마워요', '단골 할게요'],
    ],
    outcomes: ['별 지도를 반값에 샀다!', '조금 비싸게 샀지만 만족한다', '바가지를 왕창 썼다…'],
  },
  'final-frequency': {
    label: '18화',
    title: '은하 연합 회의',
    alien: LUMO,
    scene: { sky: ['#2a1f3d', '#35284c'], pattern: 'stars', floor: ['#3d2638', '#4a2f45'], particles: 'confetti', dot: '#5f4c7a' },
    lines: [
      ['은하 연합 회의를 시작해', '오늘의 안건은 지구야', '무무도 고로도 왔어', '모두 너희 이야기를 해', '노래와 빵과 사과 이야기', '지구를 연합에 초대할게', '마지막으로 할 말은?', '어서 와, 은하의 친구'],
      ['초대해 주셔서 영광이에요', '많이 긴장되네요', '다들 반가워요!', '좋은 이야기면 좋겠어요', '모두 덕분이에요', '기꺼이 함께할게요', '통역사에게 고마워요', '앞으로도 잘 부탁해요'],
    ],
    outcomes: ['지구가 은하 연합의 일원이 되었다!', '회의는 무사히 끝났다', '회의장이 혼란에 빠졌다…'],
  },
};

/** 내 노래 등 에피소드가 없는 곡: 자유 통역 (루모와 음악 이야기) */
const FREE_TALK: Episode = {
  label: '자유 통역',
  title: '음악 이야기',
  alien: LUMO,
  scene: PINK_ROOM,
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

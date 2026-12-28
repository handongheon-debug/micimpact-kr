/* ==========================================================================
   마이크임팩트 연사 허브 — app.js (v6.8.3 · v6.8.2 랭킹 + 인기 지수 0.35→0.8 — 관련 매칭 안에서 저명 연사 우선)
   · 데이터: data/speakers_part1~3.json  (v9.1 3분할 — GitHub 50MB 권장 한도 대응 · 스키마 v5.0 · sourceTier · bookingScore · keywordIndex)
   · 외부 링크: config.js (window.MICIMPACT_CONFIG)
   · AI 대화형 검색: 외부 LLM 호출 없이 브라우저에서 즉답하는 클라이언트 엔진
       질문 → (0.1초) 대화형 스레드: 질문 말풍선 · AI 브리핑 · 추천 연사 TOP 10(관련도 × 인기) · 후속 질문 3
   · 기본 정렬: 섭외 추천순(질문 모드 = 관련도 × 인기 — 로그 조회수·검증 저서·실제 후기·GMC 2027)
   ========================================================================== */
(function () {
  'use strict';

  const CFG = Object.assign({
    brand: '마이크임팩트',
    playDefaultUrl: 'https://gmc.liveklass.com',
    playAiUrl: 'https://aiconlive.liveklass.com',
    playMoneyUrl: 'https://grandmoney.liveklass.com',
    playLinkStatus: '2026-12-23 접속 확인',
    gmc2027Url: 'https://handongheon-debug.github.io/gmc-club-2027/',
    gmc2027LinkStatus: '2026-12-23 접속 확인',
    alertFormUrl: '',
    inquiryFormUrl: '',
    inquirySpeakerEntry: '',
    inquiryLinkStatus: '확인됨',
    contactPhone: '010-5130-0530',
    contactEmail: 'micimpact.info@gmail.com',
    youtubeChannelUrl: 'https://www.youtube.com/@grand_master_class',
    youtubeMicimpactUrl: 'https://www.youtube.com/@micimpacttv',
    dataUpdatedAt: '2026-12-23'
  }, window.MICIMPACT_CONFIG || {});

  /* ------------------------------------------------------------------ */
  /* 0. 유틸                                                             */
  /* ------------------------------------------------------------------ */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC_MAP[c]); }

  function trim1(x) { return (Math.round(x * 10) / 10).toString().replace(/\.0$/, ''); }
  function fmtViews(n) {
    n = Number(n) || 0;
    if (n >= 1e8) return trim1(n / 1e8) + '억';
    if (n >= 1e4) return trim1(n / 1e4) + '만';
    if (n >= 1e3) return trim1(n / 1e3) + '천';
    return String(n);
  }
  function fmtInt(n) { return (Number(n) || 0).toLocaleString('ko-KR'); }
  function fmtMan(n) { return fmtInt(Math.floor((Number(n) || 0) / 1e4)) + '만'; }
  function fmtRuntime(sec) {
    sec = Math.round(Number(sec) || 0);
    const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
    if (h > 0) return h + '시간 ' + (m > 0 ? m + '분' : '');
    return Math.max(m, 1) + '분';
  }
  function fmtDate(d) {
    if (!d) return '';
    const p = String(d).split('-');
    return p.length >= 2 ? p[0] + '.' + p[1] : String(d);
  }

  const ARROW = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/></svg>';
  const EXT = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/></svg>';

  /* ------------------------------------------------------------------ */
  /* 1. 상태                                                             */
  /* ------------------------------------------------------------------ */
  const EXAMPLE_QUESTIONS = [
    '요즘 기업 신년 특강으로 많이 찾는 강연은?',
    '2030 세대 동기부여·번아웃 연사 추천해 줘',
    '비전공자도 쉽게 듣는 AI 강연자',
    '뇌과학·인문학 베스트 저자 누구 있어?',
    '리더십·조직문화 특강에 강한 연사는?'
  ];

  const state = {
    tab: 'speaker',
    query: '',
    keyword: null,
    category: 'all',
    sort: 'recommended',
    limit: 24,
    results: [],
    thread: []          // [{ q, n, m, html }]
  };

  let DATA = null;
  let SPEAKERS = [];
  let CATS = [];
  let CAT_LABEL = {};
  let BY_ID = new Map();
  let ENTRY_TYPES = [];
  /* v6.6 — 탭별 전용 하위 분류(tabCategory) · 탭별 핵심 키워드(tabKeywords) */
  let TAB_CATS = {};        // { expert: ['경제·금융·투자', ...], ... } — data/speakers.json meta.tabCategories
  let TAB_KW_ORDER = {};    // { expert: ['심리', ...] } — 동점(tie) 노출 우선순위
  const TAB_KW_CACHE = {};  // 탭별 keywordIndex 캐시
  const TAB_KW_LIMIT = 16;  // 비(非)강연자 탭의 핵심 키워드 칩 최대 개수 (12~16)
  /* 1280 데스크톱에서 키워드 바 마지막 줄에 칩 1개만 홀로 남지 않도록 탭별 상한 (15~16개) */
  const TAB_KW_LIMIT_BY_TAB = { expert: 15, creator: 15, mc: 16, artist: 16, celeb: 16, global: 16 };

  const els = {
    hero: $('#hero'),
    tabbar: $('#tabbar-inner'),
    viewSpeaker: $('#view-speaker'),
    viewComing: $('#view-coming'),
    promptRow: $('#prompt-row'),
    catChips: $('#cat-chips'),
    kwChips: $('#kw-chips'),
    sort: $('#sort'),
    resultCount: $('#result-count'),
    chatThread: $('#chat-thread'),
    resultsHead: $('#results-head'),
    results: $('#results'),
    empty: $('#empty'),
    loadMoreWrap: $('#load-more-wrap'),
    loadMore: $('#load-more'),
    loadMoreCount: $('#load-more-count'),
    searchForm: $('#search-form'),
    searchInput: $('#search-input'),
    modalRoot: $('#modal-root'),
    wizardRoot: $('#wizard-root'),
    dialogRoot: $('#dialog-root'),
    toast: $('#toast')
  };

  /* ------------------------------------------------------------------ */
  /* 1.5 v6.8 — 6탭 전용 카피 (e.type 기준 · 비강연자 탭에 ‘연사/강연’ 누출 금지) */
  /* ------------------------------------------------------------------ */
  const TYPE_COPY = {
    speaker: {
      subject: '연사', detailLabel: '연사 상세', overviewLabel: '연사 개요', leadLabel: '연사 한 줄 설명',
      pdfLabel: '연사 소개 PDF 저장', videoTitle: '전체 강연', figureLabel: '대표 강연',
      ctaSub: '15초 1탭 섭외 요청 · 연사명 자동 입력',
      alertLabel: '강연 소식 받기', alertSub: '새 강연이 열리면 가장 먼저', alertKicker: '강연 소식', alertTitle: '새 강연 소식 받기',
      alertBody: '새 강연이 열리면 가장 먼저 알려드리는 소식을 준비하고 있습니다. 그동안은 그랜드마스터클래스 유튜브와 그랜드마스터 클럽 2027에서 새 강연을 만나보세요.',
      reviewKicker: '강연·섭외 한 줄 평',
      printKind: '강연자 프로필 · 2026.12', printVideoStat: '본편 강연', printLatest: '최신 강연', printTopics: '주요 강연 주제',
      printProfile: '주요 프로필 · 저서', printTop: '대표 강연', printStrengths: '연사의 강점', printContact: '강연 · 행사 섭외',
      wizardFind: '어떤 연사를 찾고 계신가요?', wizardPrefill: '선택하신 연사로 섭외 요청을 정리합니다. 6개 질문 · 15초면 끝납니다.',
      wizardAlt: '비슷한 연사도 함께 살펴보세요', wizardAltAria: '비슷한 연사 추천',
      wizardInputPlaceholder: '예: 고미숙, AI 강연, 리더십', wizardInputAria: '연사 성함 또는 분야',
      accordions: [
        { key: 'bio', title: '연사 약력' },
        { key: 'topics', title: '강연 주제' },
        { key: 'targets', title: '추천 타깃', strengthsLabel: '연사의 강점' },
        { key: 'profile', title: '주요 프로필 요약' },
        { key: 'books', title: '주요 저서' }
      ]
    },
    expert: {
      subject: '전문가', detailLabel: '전문가 상세', overviewLabel: '전문가 개요', leadLabel: '전문가 한 줄 설명',
      pdfLabel: '전문가 소개 PDF 저장', videoTitle: '대표 영상', figureLabel: '대표 영상',
      ctaSub: '15초 1탭 섭외 요청 · 전문가명 자동 입력',
      alertLabel: '전문가 소식 받기', alertSub: '새 소식이 열리면 가장 먼저', alertKicker: '전문가 소식', alertTitle: '새 전문가 소식 받기',
      alertBody: '새 소식이 열리면 가장 먼저 알려드리는 소식을 준비하고 있습니다. 그동안은 그랜드마스터클래스 유튜브와 그랜드마스터 클럽 2027에서 전문가의 공개 영상을 만나보세요.',
      reviewKicker: '섭외 한 줄 평',
      printKind: '전문가 프로필 · 2026.12', printVideoStat: '대표 영상', printLatest: '최신 영상', printTopics: '강연·자문 주제',
      printProfile: '주요 프로필·저서', printTop: '대표 영상', printStrengths: '전문가의 강점', printContact: '전문가 섭외',
      wizardFind: '어떤 전문가를 찾고 계신가요?', wizardPrefill: '선택하신 전문가로 섭외 요청을 정리합니다. 6개 질문 · 15초면 끝납니다.',
      wizardAlt: '비슷한 전문가도 함께 살펴보세요', wizardAltAria: '비슷한 전문가 추천',
      wizardInputPlaceholder: '예: 세무사, AI 전문가, 투자', wizardInputAria: '전문가 성함 또는 분야',
      accordions: [
        { key: 'bio', title: '전문 분야·약력' },
        { key: 'topics', title: '강연·자문 주제' },
        { key: 'targets', title: '추천 행사' },
        { key: 'profile', title: '주요 프로필·저서', books: true }
      ]
    },
    artist: {
      subject: '아티스트', detailLabel: '아티스트 상세', overviewLabel: '아티스트 개요', leadLabel: '아티스트 한 줄 설명',
      pdfLabel: '아티스트 소개 PDF 저장', videoTitle: '대표 무대·영상', figureLabel: '대표 무대',
      ctaSub: '15초 1탭 섭외 요청 · 아티스트명 자동 입력',
      alertLabel: '공연 소식 받기', alertSub: '새 공연·행사가 열리면 가장 먼저', alertKicker: '공연 소식', alertTitle: '새 공연 소식 받기',
      alertBody: '새 공연 소식이 열리면 가장 먼저 알려드리는 소식을 준비하고 있습니다. 그동안은 그랜드마스터클래스 유튜브에서 아티스트의 공개 무대를 만나보세요.',
      reviewKicker: '섭외 한 줄 평',
      printKind: '아티스트 프로필 · 2026.12', printVideoStat: '대표 영상', printLatest: '최신 영상', printTopics: '대표곡·대표 무대',
      printProfile: '프로필 요약', printTop: '대표 무대', printStrengths: '아티스트의 강점', printContact: '아티스트 섭외',
      wizardFind: '어떤 아티스트를 찾고 계신가요?', wizardPrefill: '선택하신 아티스트로 섭외 요청을 정리합니다. 6개 질문 · 15초면 끝납니다.',
      wizardAlt: '비슷한 아티스트도 함께 살펴보세요', wizardAltAria: '비슷한 아티스트 추천',
      wizardInputPlaceholder: '예: 임영웅, 트로트, 축가', wizardInputAria: '아티스트 성함 또는 분야',
      accordions: [
        { key: 'topics', title: '대표곡·대표 무대' },
        { key: 'bio', title: '주요 활동·수상' },
        { key: 'targets', title: '공연·행사 추천' },
        { key: 'profile', title: '프로필 요약', books: true }
      ]
    },
    creator: {
      subject: '크리에이터', detailLabel: '크리에이터 상세', overviewLabel: '크리에이터 개요', leadLabel: '크리에이터 한 줄 설명',
      pdfLabel: '크리에이터 소개 PDF 저장', videoTitle: '대표 영상', figureLabel: '대표 영상',
      ctaSub: '15초 1탭 섭외 요청 · 크리에이터명 자동 입력',
      alertLabel: '새 콘텐츠 소식 받기', alertSub: '새 콘텐츠가 올라오면 가장 먼저', alertKicker: '새 콘텐츠 소식', alertTitle: '새 콘텐츠 소식 받기',
      alertBody: '새 콘텐츠가 올라오면 가장 먼저 알려드리는 소식을 준비하고 있습니다. 그동안은 그랜드마스터클래스 유튜브에서 크리에이터의 공개 영상을 만나보세요.',
      reviewKicker: '섭외 한 줄 평',
      printKind: '크리에이터 프로필 · 2026.12', printVideoStat: '대표 영상', printLatest: '최신 영상', printTopics: '주요 콘텐츠',
      printProfile: '주요 프로필·저서', printTop: '대표 영상', printStrengths: '크리에이터의 강점', printContact: '크리에이터 섭외',
      wizardFind: '어떤 크리에이터를 찾고 계신가요?', wizardPrefill: '선택하신 크리에이터로 섭외 요청을 정리합니다. 6개 질문 · 15초면 끝납니다.',
      wizardAlt: '비슷한 크리에이터도 함께 살펴보세요', wizardAltAria: '비슷한 크리에이터 추천',
      wizardInputPlaceholder: '예: 조승연, 지식·교양, 푸드', wizardInputAria: '크리에이터 성함 또는 분야',
      accordions: [
        { key: 'topics', title: '주요 콘텐츠' },
        { key: 'bio', title: '채널·주요 약력' },
        { key: 'targets', title: '협업·행사 추천' },
        { key: 'profile', title: '주요 프로필·저서', books: true }
      ]
    },
    mc: {
      subject: 'MC', detailLabel: 'MC 상세', overviewLabel: 'MC 개요', leadLabel: 'MC 한 줄 설명',
      pdfLabel: 'MC 소개 PDF 저장', videoTitle: '대표 진행 영상', figureLabel: '대표 진행 영상',
      ctaSub: '15초 1탭 섭외 요청 · MC명 자동 입력',
      alertLabel: '활동 소식 받기', alertSub: '새 활동·방송이 있으면 가장 먼저', alertKicker: '활동 소식', alertTitle: '새 활동 소식 받기',
      alertBody: '새 활동 소식이 열리면 가장 먼저 알려드리는 소식을 준비하고 있습니다. 그동안은 그랜드마스터클래스 유튜브에서 MC의 공개 영상을 만나보세요.',
      reviewKicker: '섭외 한 줄 평',
      printKind: 'MC 프로필 · 2026.12', printVideoStat: '대표 영상', printLatest: '최신 영상', printTopics: '대표 진행 프로그램',
      printProfile: '주요 프로필 요약', printTop: '대표 진행 영상', printStrengths: 'MC의 강점', printContact: 'MC 섭외',
      wizardFind: '어떤 MC를 찾고 계신가요?', wizardPrefill: '선택하신 MC로 섭외 요청을 정리합니다. 6개 질문 · 15초면 끝납니다.',
      wizardAlt: '비슷한 MC도 함께 살펴보세요', wizardAltAria: '비슷한 MC 추천',
      wizardInputPlaceholder: '예: 신동엽, 시상식, 컨퍼런스', wizardInputAria: 'MC 성함 또는 분야',
      accordions: [
        { key: 'topics', title: '대표 진행 프로그램' },
        { key: 'bio', title: '진행 스타일·강점', strengthsLabel: '강점' },
        { key: 'targets', title: '추천 행사' },
        { key: 'profile', title: '주요 프로필 요약' }
      ]
    },
    celeb: {
      subject: '인물', detailLabel: '인물 상세', overviewLabel: '인물 개요', leadLabel: '인물 한 줄 설명',
      pdfLabel: '인물 소개 PDF 저장', videoTitle: '대표 영상', figureLabel: '대표 영상',
      ctaSub: '15초 1탭 섭외 요청 · 인물명 자동 입력',
      alertLabel: '소식 받기', alertSub: '새 소식이 있으면 가장 먼저', alertKicker: '소식', alertTitle: '새 소식 받기',
      alertBody: '새 소식이 있으면 가장 먼저 알려드리는 소식을 준비하고 있습니다. 그동안은 그랜드마스터클래스 유튜브에서 인물의 공개 영상을 만나보세요.',
      reviewKicker: '섭외 한 줄 평',
      printKind: '인물 프로필 · 2026.12', printVideoStat: '대표 영상', printLatest: '최신 영상', printTopics: '주요 커리어·기록',
      printProfile: '주요 프로필 요약', printTop: '대표 영상', printStrengths: '인물의 강점', printContact: '인물 섭외',
      wizardFind: '어떤 인물을 찾고 계신가요?', wizardPrefill: '선택하신 인물로 섭외 요청을 정리합니다. 6개 질문 · 15초면 끝납니다.',
      wizardAlt: '비슷한 인물도 함께 살펴보세요', wizardAltAria: '비슷한 인물 추천',
      wizardInputPlaceholder: '예: 차범근, 축구, 동기부여', wizardInputAria: '인물 성함 또는 분야',
      accordions: [
        { key: 'topics', title: '주요 커리어·기록' },
        { key: 'bio', title: '활동·방송 약력' },
        { key: 'targets', title: '추천 행사' },
        { key: 'profile', title: '주요 프로필 요약' }
      ]
    },
    global: {
      subject: '해외 연사', detailLabel: '해외 연사 상세', overviewLabel: '연사 개요', leadLabel: '연사 한 줄 설명',
      pdfLabel: '인물 소개 PDF 저장', videoTitle: '대표 영상', figureLabel: '대표 영상',
      ctaSub: '15초 1탭 섭외 요청 · 인물명 자동 입력',
      alertLabel: '소식 받기', alertSub: '새 소식이 있으면 가장 먼저', alertKicker: '소식', alertTitle: '새 소식 받기',
      alertBody: '새 소식이 있으면 가장 먼저 알려드리는 소식을 준비하고 있습니다. 그동안은 그랜드마스터클래스 유튜브에서 인물의 공개 영상을 만나보세요.',
      reviewKicker: '섭외 한 줄 평',
      printKind: '인물 프로필 · 2026.12', printVideoStat: '대표 영상', printLatest: '최신 영상', printTopics: '강연 주제',
      printProfile: '주요 프로필 요약', printTop: '대표 영상', printStrengths: '인물의 강점', printContact: '해외 연사 섭외',
      wizardFind: '어떤 해외 연사를 찾고 계신가요?', wizardPrefill: '선택하신 인물로 섭외 요청을 정리합니다. 6개 질문 · 15초면 끝납니다.',
      wizardAlt: '비슷한 인물도 함께 살펴보세요', wizardAltAria: '비슷한 인물 추천',
      wizardInputPlaceholder: '예: 유발 하라리, 노벨상, AI', wizardInputAria: '인물 성함 또는 분야',
      accordions: [
        { key: 'topics', title: '강연 주제' },
        { key: 'bio', title: '주요 이력' },
        { key: 'targets', title: '추천 행사' },
        { key: 'profile', title: '주요 프로필 요약' }
      ]
    }
  };
  function typeCopy(e) { return TYPE_COPY[(e && e.type) || 'speaker'] || TYPE_COPY.speaker; }
  /* v6.8 — 영문 슬러그 키워드(culture, humanities, economy …)는 노출용 칩에서 뺀다 */
  function isSlugKeyword(label) {
    const k = String(label == null ? '' : label).trim();
    if (!k) return true;
    return /^[a-z][a-z0-9 _.-]*$/.test(k);
  }

  /* ------------------------------------------------------------------ */
  /* 2. 검색 어휘 — 동의어·의도 확장 (대화형 즉답 엔진의 사전)               */
  /* ------------------------------------------------------------------ */
  const SYNONYMS = {
    // AI·테크
    'ai': ['ai', '인공지능', '챗gpt', 'gpt', '로봇', '에이전트', '디지털', '기술', '알고리즘'],
    '인공지능': ['ai', '인공지능', '챗gpt', 'gpt', '에이전트'],
    '테크': ['ai', '기술', '디지털', '플랫폼', '반도체', '컴퓨터'],
    '챗gpt': ['챗gpt', 'gpt', 'ai'],
    '디지털': ['디지털', 'ai', '온라인', '미디어'],
    '로봇': ['로봇', 'ai', '자동화'],
    // 기업·리더십·커리어
    '기업': ['기업', '조직', '리더', '경영', '비즈니스', '직장', 'ceo', '마케팅', '채용', '브랜드'],
    '조직': ['조직', '리더', '리더십', '팀', '관리자', '피드백', '회의'],
    '신년': ['새해', '신년', '목표', '다짐'],
    '새해': ['새해', '목표', '계획', '다짐'],
    '동기부여': ['동기부여', '목표', '성장', '습관', '자신감', '꿈', '열정'],
    '2030': ['2030', '청년', '20대', '30대', '세대', '취업', '커리어', '직장'],
    '세대': ['2030', '청년', '20대', '30대', '세대', '취업', '커리어'],
    '청년': ['청년', '20대', '2030', '세대', '취업'],
    '리더십': ['리더십', '리더', '조직', '관리자', '팀', '코칭', '피드백'],
    '생산성': ['생산성', '습관', '시간관리', '집중', '효율', '성장'],
    '창업': ['창업', '사업', '스타트업', '대표', '매출', '혁신'],
    '커리어': ['커리어', '직장', '직무', '이직', '연봉', '승진'],
    '마케팅': ['마케팅', '브랜드', '고객', '광고', '영업'],
    '취업': ['취업', '직장', '직무', '채용', '커리어'],
    // 돈·경제
    '돈': ['돈', '투자', '부자', '재테크', '경제', '수익', '자산', '재물'],
    '부자': ['부자', '돈', '투자', '재물', '경제', '자산'],
    '투자': ['투자', '주식', '부동산', '재테크', '배당', '연금'],
    '재테크': ['재테크', '투자', '절세', '연금', '주식', '부동산'],
    '주식': ['주식', '투자', '배당', '주가', '반도체'],
    '부동산': ['부동산', '아파트', '상가', '빌딩', '경매'],
    '경제': ['경제', '투자', '금리', '환율', '물가', '재테크'],
    '은퇴': ['노후', '연금', '은퇴', '자산'],
    // 심리·관계
    '심리': ['심리', '마음', '감정', '상담', '기질'],
    '마음': ['마음', '심리', '위로', '치유', '명상', '불안'],
    '인간관계': ['인간관계', '관계', '소통', '대화', '사랑', '가족'],
    '관계': ['관계', '인간관계', '소통', '대화', '부부', '가족'],
    '행복': ['행복', '마음', '감정', '삶'],
    '힐링': ['치유', '위로', '마음', '행복', '명상', '불안'],
    '번아웃': ['번아웃', '스트레스', '우울', '불안', '지침'],
    '뇌과학': ['뇌과학', '뇌', '인지', '기억', '집중', '몰입'],
    '뇌': ['뇌', '뇌과학', '인지', '기억', '몰입'],
    // 인문·철학·영성
    '인문': ['인문', '인문학', '역사', '고전', '문학', '인류학', '철학'],
    '인문학': ['인문', '인문학', '역사', '고전', '문학', '철학'],
    '역사': ['역사', '고전', '시대', '세계사'],
    '철학': ['철학', '철학자', '존재', '삶', '고전', '니체'],
    '영성': ['영성', '신앙', '목사', '교회', '수행', '깨달음'],
    '신앙': ['신앙', '목사', '교회', '예수', '하나님', '성경'],
    '명상': ['명상', '마음', '수행', '깨달음', '힐링'],
    '종교': ['종교', '신앙', '교회', '불교', '목사'],
    // 과학·의학·건강
    '과학': ['과학', '물리', '생명', '기후', '우주', '진화'],
    '의학': ['의학', '의사', '건강', '병원', '질병', '수술'],
    '건강': ['건강', '운동', '수면', '영양', '혈당', '치매', '장수'],
    '운동': ['운동', '건강', '통증', '재활'],
    '치매': ['치매', '뇌', '건강', '노화'],
    // 사회·교육·육아
    '교육': ['교육', '학생', '공부', '입시', '교사', '부모', '교실'],
    '육아': ['육아', '아이', '부모', '가족', '교육'],
    '공부': ['공부', '교육', '학습', '입시', '학생', '독서'],
    '사회': ['사회', '정치', '경제', '세대', '시민'],
    // 문화·예술
    '문화': ['문화', '예술', '문학', '음악', '미술'],
    '글쓰기': ['글쓰기', '책', '작가', '출판', '문학'],
    '예술': ['예술', '음악', '미술', '공연', '클래식']
  };

  // 질문·요청에서 빼는 일반어 (문장형 질문이 자연어로 동작하도록)
  const STOP = new Set([
    '특강', '특강으로', '특강은', '강연', '강연은', '강연을', '강연으로', '강연자', '강연자를', '강연자분',
    '강사', '연사', '연사를', '추천', '추천해', '추천해줘', '추천해줘요', '행사', '세미나', '강의', '강좌', '워크숍', '초청', '섭외',
    '좀', '요', '해줘', '해줄래', '찾아줘', '알려줘', '보여줘', '있어', '있나요', '있을까', '있는', '있는지',
    '요즘', '최근', '많이', '찾는', '찾는지', '분야', '분야에서', '누구', '누가', '뭐', '무슨', '어떤', '어떻게',
    '베스트', '베스트셀러', '저자', '도서', '관련', '관련된', '위한', '대한', '어울리는', '어울릴', '적합한', '잘', '잘하는', '강한', '강한지',
    '제일', '가장', '더', '또', '및', '등', '때', '것', '수', '해', '주세요', '주셔요', '줘', '줘요', '줘라', '싶어', '싶은', '같은', '하면', '하는', '있는'
  ]);
  /* v6.8.2 — '시대'는 분야가 아니라 질문 리듬어. 검색 토큰에 남으면 'AI 시대 조직 문화'가
     '시대'만 스친 인문 연사 320명을 끌고 온다 → STOP으로 제외(동의어 '역사'→'시대' 확장은 유지).
     '사람'·'우리'·'전문가' 같은 일반 인칭·역할 말도 같이 제거(실제 이름·분야어와 겹치지 않는 말만). */
  ['시대', '시대의', '시대에', '시대를', '시대가', '시대는', '시대도', '시대별', '시대적', '시대상',
    '사람', '사람들', '우리', '전문가', '전문가분', '교수님', '박사님', '선생님', '작가님', '연사님', '강연자님',
    '이런', '그런', '저런', '모든', '다양한', '각계'].forEach((w) => STOP.add(w));

  // 카테고리 라벨 조각(예: 'AI·테크' → ai, 테크)도 검색어로 인식
  const CAT_TERMS = {};
  const TERM_CAT = new Map();
  const EXTRA_CAT_ALIASES = {
    ai: ['인공지능', '빅테크', '테크놀로지'],
    money: ['돈', '재테크', '투자', '주식', '부동산', '경제'],
    leadership: ['리더십', '커리어', '리더'],
    psych: ['심리', '마음', '인간관계', '관계', '행복'],
    humanities: ['인문', '인문학', '교양', '역사', '문학'],
    spirit: ['철학', '영성', '종교', '신앙'],
    science: ['과학', '의학', '건강'],
    social: ['사회', '교육', '육아'],
    culture: ['문화', '예술', '글쓰기', '음악']
  };

  const EXTRA_VOCAB = [
    '리더십', '창업', '뇌과학', '미래', '생산성', '조직', '소통', '관계', '마음', '습관', '투자', '부동산', '주식', '재테크',
    '철학', '역사', '인문학', '인공지능', '챗gpt', '로봇', '노동', '직업', '세대', '청년', '노후', '은퇴', '건강', '운동',
    '수면', '식단', '번아웃', '우울', '불안', '자녀', '아이', '부모', '교육', '학교', '공부', '입시', '영어', '독서', '글쓰기',
    '책', '작가', '음악', '미술', '영화', '클래식', '공연', '지휘', '마케팅', '브랜드', '스타트업', '리더', 'ceo', '커리어',
    '이직', '연봉', '승진', '회의', '성과', '효율', '동기부여', '자존감', '자신감', '대화', '말하기', '인간관계', '사랑', '부부',
    '가족', '이별', '상처', '치유', '힐링', '명상', '종교', '신앙', '교회', '목사', '불교', '수행', '깨달음', '죽음', '존재',
    '진리', '자유', '행복', '부자', '경제', '연금', '절세', '세금', '자산', '수익', '매출', '사업', '경영', '전략', '기획',
    '영업', '고객', '인재', '채용', '디지털', '기술', '혁신', '트렌드', '기후', '환경', '생명', '우주', '물리', '의학', '의사',
    '질병', '치매', '노화', '장수', '혈당', '다이어트', '비만', '근육', '통증', '재활', '호르몬', '갱년기', '면역', '영양',
    '정치', '복지', '젠더', '사회', '도시', '문화', '예술', '문학', '소설', '집중', '몰입', '기억', '인지',
    '두뇌', '뇌', '감정', '기질', '상담', '위로', '용서', '열등감', '중독', '스마트폰', '유튜브', '콘텐츠', '플랫폼', '반도체',
    '신년', '새해', '목표', '다짐', '시작', '조직문화', '팀', '소통'
  ];

  const DISPLAY_WORD = { 'ai': 'AI', '챗gpt': 'ChatGPT', 'chatgpt': 'ChatGPT', 'gpt': 'GPT', 'ceo': 'CEO', 'pd': 'PD', 'it': 'IT', 'agi': 'AGI' };
  function dispWord(w) { return DISPLAY_WORD[w] || w; }

  let VOCAB = [];
  let VOCAB_SET = new Set();
  /* v6.8.2 — 데이터 큐레이션 택소노미(tabCategory·tabKeywords·tags·keywords)에서 뽑은 도메인 어휘.
     '트로트'·'축구'·'아나운서'·'사회자'처럼 사전(SYNONYMS)에 없던 6탭 분야어도 경성 토큰으로 인정.
     (임의의 본문 단어까지 토큰이 되는 과확장을 막기 위해 택소노미로 범위를 제한) */
  let CORPUS_VOCAB = new Set();
  const SEARCH_FIELD_WEIGHTS = {
    title: 14, series: 5, theme: 4,
    oneLineBio: 12, overview: 5, topics: 9, keywords: 9, strengths: 4, targetAudience: 3, profileSummary: 4, books: 6, reviews: 5
  };

  /* ------------------------------------------------------------------ */
  /* 3. 텍스트 매칭 도구                                                   */
  /* ------------------------------------------------------------------ */
  const ASCII_RE = /^[a-z0-9 ]+$/;
  function countOcc(term, text) {
    if (!term || !text) return 0;
    if (ASCII_RE.test(term)) {
      const re = new RegExp('(?:^|[^a-z0-9])' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z0-9])', 'g');
      const m = text.match(re);
      return m ? m.length : 0;
    }
    let c = 0, i = 0;
    while ((i = text.indexOf(term, i)) !== -1) { c++; i += term.length; }
    return c;
  }
  function normName(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }

  // 한국어 조사 꼬리 제거 — '특강으로'→'특강', '강연은'→'강연', '분야에서'→'분야'
  const PARTICLE_RE = /(에서는|으로는|에서도|으로도|까지는|부터는|에게는|한테는|으로|에서|부터|까지|에게|한테|처럼|보다|하고|은|는|이|가|을|를|의|에|와|과|도|만|로)$/;
  function stripParticle(t) {
    if (t.length < 3) return t;
    const s = t.replace(PARTICLE_RE, '');
    return s.length >= 2 ? s : t;
  }

  /* ------------------------------------------------------------------ */
  /* 3.5 v6.8.2 — 코퍼스 통계(IDF) · 검색 블롭                                 */
  /*   질의 토큰이 데이터 전체(21,694명 · 6탭)에서 얼마나 희귀한 말인지로 가중한다.   */
  /*   '문화'(흔함) ≪ '조직문화'·'AI'·'트로트'(좁음) — 탭·질의별 하드코딩 없이 자연 가중.  */
  /* ------------------------------------------------------------------ */
  const ENTRY_BLOB_CACHE = new WeakMap();
  const TOKEN_STATS_CACHE = new Map();
  function entrySearchBlob(e) {
    let b = ENTRY_BLOB_CACHE.get(e);
    if (b != null) return b;
    const parts = [
      strOf(e.name), strOf(e.oneLineBio), strOf(e.overview),
      asList(e.topics).map((t) => typeof t === 'string' ? t : [strOf(t && t.title), strOf(t && t.desc)].filter(Boolean).join(' ')).join(' '),
      asList(e.keywords).map(strOf).join(' '), asList(e.tags).map(strOf).join(' '),
      asList(e.strengths).map(strOf).join(' '), asList(e.targetAudience).map(strOf).join(' '),
      asList(e.profileSummary).map(strOf).join(' '),
      asList(e.tabKeywords).map(strOf).join(' '), strOf(e.tabCategory),
      asList(e.books).map((x) => typeof x === 'string' ? x : [strOf(x && x.title), strOf(x && x.author)].join(' ')).join(' '),
      asList(e.reviews).map((x) => typeof x === 'string' ? x : [strOf(x && x.quote), strOf(x && x.source)].join(' ')).join(' '),
      asList(e.videos).map((v) => [strOf(v && v.title), strOf(v && v.series), strOf(v && v.theme)].join(' ')).join(' ')
    ];
    b = parts.join(' ').toLowerCase();
    ENTRY_BLOB_CACHE.set(e, b);
    return b;
  }
  function tokenStats(token) {
    if (TOKEN_STATS_CACHE.has(token)) return TOKEN_STATS_CACHE.get(token);
    let df = 0;
    for (const e of SPEAKERS) {
      if (countOcc(token, entrySearchBlob(e)) > 0) df++;
    }
    const N = Math.max(1, SPEAKERS.length);
    const idf = Math.log(1 + N / (1 + df));
    const st = { df, idf };
    TOKEN_STATS_CACHE.set(token, st);
    return st;
  }
  function tokenIdf(token) { return tokenStats(token).idf; }

  function parseQuery(raw) {
    const original = String(raw || '').trim();
    const norm = original.toLowerCase()
      .replace(/[·ㆍ,/|+]+/g, ' ')
      .replace(/[?!.,"'“”‘’()\[\]<>~]/g, ' ')
      .replace(/\s+/g, ' ').trim();
    const rawTokens = norm ? norm.split(' ') : [];
    const intents = { books: /저자|저서|베스트셀러|베스트|도서|책\s*쓴|작가/.test(original) };
    const all = [];
    const dropped = [];
    rawTokens.forEach((t) => {
      if (!t) return;
      if (STOP.has(t)) { dropped.push(t); return; }
      const base = stripParticle(t);
      if (STOP.has(base)) { dropped.push(t); return; }
      if (all.indexOf(base) === -1) all.push(base);
    });
    // 사전(VOCAB·동의어·분야)에 있거나 코퍼스에 실제로 등장하는(df>0) 토큰은 '단단한' 매칭 기준.
    // 이전에는 사전에 없는 탭별 분야어(MC·사회자·트로트·올림픽…)가 소프트 토큰으로 밀렸다.
    // 이름·고유명사처럼 코퍼스에도 없는 말만 들어오면 그 말 자체를 기준 토큰으로 삼는다(예: '고미숙').
    const isKnown = (w) => VOCAB_SET.has(w) || !!SYNONYMS[w] || TERM_CAT.has(w) || /\d/.test(w) || CORPUS_VOCAB.has(w);
    const knownTokens = all.filter(isKnown);
    const matchTokens = knownTokens.length ? knownTokens : all.slice();
    const softTokens = all.filter((t) => matchTokens.indexOf(t) === -1);
    const tokens = all;
    /* v6.8.2 — 인접 토큰 복합어('조직'+'문화' → '조직문화') 보너스 */
    const compounds = [];
    for (let i = 0; i + 1 < all.length; i++) {
      const cw = all[i] + all[i + 1];
      if (VOCAB_SET.has(cw) && compounds.indexOf(cw) === -1) compounds.push(cw);
    }
    const groups = [];
    const termMap = new Map();
    const hardMap = new Map();
    all.forEach((t) => {
      const hard = matchTokens.indexOf(t) !== -1;
      const g = { token: t, hard, cat: TERM_CAT.has(t) ? TERM_CAT.get(t) : null, terms: [], idf: hard ? tokenIdf(t) : 0 };
      const addTerm = (x, w) => {
        if (!x) return;
        if (!g.terms.some((y) => y[0] === x)) g.terms.push([x, w]);
        termMap.set(x, Math.max(termMap.get(x) || 0, w));
        if (hard) hardMap.set(x, Math.max(hardMap.get(x) || 0, w));
      };
      addTerm(t, 1);
      (SYNONYMS[t] || []).forEach((x) => addTerm(x.toLowerCase(), 0.5));
      groups.push(g);
    });
    const cats = Array.from(new Set(groups.filter((g) => g.hard).map((g) => g.cat).filter(Boolean)));
    const idfTotal = groups.filter((g) => g.hard).reduce((a, g) => a + g.idf, 0);
    /* v6.8.2 — 코퍼스에 아예 없는 말(오타·비표준어)은 경성 토큰 없이 소량 가점만 */
    const softTerms = softTokens.map((t) => [t, 0.35]);
    return {
      original, tokens, matchTokens, softTokens, groups, cats,
      terms: Array.from(termMap.entries()),
      hardTerms: Array.from(hardMap.entries()),
      idfTotal, compounds, softTerms,
      intents, dropped,
      hardCount: matchTokens.length
    };
  }

  /* ------------------------------------------------------------------ */
  /* 4. 매칭 엔진                                                         */
  /* ------------------------------------------------------------------ */
  function matchAll(rawQuery, category) {
    const parsed = parseQuery(rawQuery);
    const hasQuery = parsed.matchTokens.length > 0;
    const out = [];
    /* v6.6 — 비(非)강연자 탭에서 #키워드 칩을 누르면 tabKeywords 기준의 정확한 부분집합으로 필터 */
    const kwOnly = (state.tab !== 'speaker' && state.keyword) ? state.keyword : null;

    for (const e of SPEAKERS) {
      if (state.tab && e.type !== state.tab) continue; /* v6.5 — 상위 6탭별 필터 */
      /* v6.6 — 분야 필터: 강연자=기존 categories(ids) · 나머지 탭=tabCategory(라벨) */
      if (category !== 'all') {
        if (state.tab === 'speaker') { if (!(e.categories || []).includes(category)) continue; }
        else if (e.tabCategory !== category) continue;
      }
      if (kwOnly) {
        if ((e.tabKeywords || []).indexOf(kwOnly) === -1) continue;
        out.push({ entry: e, score: 0, matchedVideos: 0, nameHit: false, fullMatch: true });
        continue;
      }

      if (!hasQuery) {
        let mv = 0;
        if (category !== 'all' && state.tab === 'speaker') mv = e.videos.filter((v) => v.category === category).length;
        out.push({ entry: e, score: 0, matchedVideos: mv, nameHit: false, fullMatch: true });
        continue;
      }

      const nameNorm = normName(e.name);
      const fullNorm = parsed.matchTokens.join('');
      let nameScore = 0;
      if (nameNorm === fullNorm) nameScore = 500;
      else if (fullNorm.length >= 2 && nameNorm.includes(fullNorm)) nameScore = 220;
      else if (parsed.tokens.some((t) => t.length >= 2 && nameNorm.includes(t))) nameScore = 120;

      let catScore = 0;
      parsed.cats.forEach((c) => { if (e.categories.includes(c)) catScore += 34; });

      const hitTerms = new Set();
      /* v6.8.2 — '정면 적중' 판정용: 정체성 필드(제목·키워드·주제·한줄설명·개요·태그·저서·탭분류)에서
         맞힌 용어만. strengths·targetAudience·profileSummary·reviews 같은 보조 문장의 스치는 언급은
         ('~를 찾는 조직' 같은 템플릿 문구) 점수에는 들어가되 강한 적중으로 세지 않는다. */
      const coreHitTerms = new Set();
      let vScoreSum = 0;
      const matchedVideos = [];
      for (const v of e.videos) {
        const title = (v.title || '').toLowerCase();
        const series = (v.series || '').toLowerCase();
        const theme = (v.theme || '').toLowerCase();
        let vs = 0;
        for (const [term, w] of parsed.hardTerms) {
          const tc = countOcc(term, title);
          let hit = Math.min(5, tc) * SEARCH_FIELD_WEIGHTS.title * w;
          if (!hit) {
            if (countOcc(term, series)) hit += SEARCH_FIELD_WEIGHTS.series * w;
            if (countOcc(term, theme)) hit += SEARCH_FIELD_WEIGHTS.theme * w;
          }
          if (hit > 0) { hitTerms.add(term); if (tc > 0) coreHitTerms.add(term); }
          vs += hit;
        }
        const catVid = parsed.cats.indexOf(v.category) !== -1;
        if (vs > 0 || catVid) matchedVideos.push(v.id);
        vScoreSum += vs + (catVid ? 2 : 0);
      }

      let tagScore = 0;
      const tags = e.tags || [];
      for (const [term, w] of parsed.hardTerms) {
        for (const t of tags) {
          const tl = t.toLowerCase();
          if (tl === term || (term.length >= 2 && tl.includes(term))) { hitTerms.add(term); coreHitTerms.add(term); tagScore += 6 * w; break; }
        }
      }

      // v4 확장 필드 — 한 줄 설명·개요·주제·키워드·저서·강점·프로필·후기를 검색에 인덱싱
      let fieldScore = 0;
      const booksText = asList(e.books).map((b) => typeof b === 'string' ? b : [strOf(b && b.title), strOf(b && b.author), strOf(b && b.publisher), strOf(b && b.year)].join(' ')).join(' ');
      const reviewsText = asList(e.reviews).map((r) => typeof r === 'string' ? r : [strOf(r && r.quote), strOf(r && r.source)].join(' ')).join(' ');
      const kwArr = asList(e.keywords).map(strOf).filter(Boolean);
      /* v6.6 — 탭별 하위 분류(tabCategory)·실제 장르 키워드(tabKeywords)도 검색에 인덱싱 */
      const tabKwArr = asList(e.tabKeywords).map(strOf).filter(Boolean);
      /* 3번째 값 = core(정면 적중 판정에 쓰는 정체성 필드 여부) */
      const extraFields = [
        [strOf(e.oneLineBio), SEARCH_FIELD_WEIGHTS.oneLineBio, true],
        [strOf(e.overview), SEARCH_FIELD_WEIGHTS.overview, true],
        [asList(e.topics).map((t) => typeof t === 'string' ? t : [strOf(t && t.title), strOf(t && t.desc)].filter(Boolean).join(' ')).join(' '), SEARCH_FIELD_WEIGHTS.topics, true],
        [asList(e.strengths).map(strOf).join(' '), SEARCH_FIELD_WEIGHTS.strengths, false],
        [asList(e.targetAudience).map(strOf).join(' '), SEARCH_FIELD_WEIGHTS.targetAudience, false],
        [asList(e.profileSummary).map(strOf).join(' '), SEARCH_FIELD_WEIGHTS.profileSummary, false],
        [kwArr.join(' '), SEARCH_FIELD_WEIGHTS.keywords, true],
        [tabKwArr.join(' '), 8, true],
        [strOf(e.tabCategory), 6, true],
        [booksText, SEARCH_FIELD_WEIGHTS.books, true],
        [reviewsText, SEARCH_FIELD_WEIGHTS.reviews, false]
      ].filter((f) => f[0]);
      const kwExact = kwArr.concat(tabKwArr);
      for (const [term, w] of parsed.hardTerms) {
        let fs = 0, coreHit = false;
        for (const [txt, weight, core] of extraFields) {
          const c = countOcc(term, txt.toLowerCase());
          if (c) { fs += Math.min(3, c) * weight * w; if (core) coreHit = true; }
        }
        for (const k of kwExact) {
          const kl = k.toLowerCase();
          if (kl === term) { fs += 8 * w; coreHit = true; }
        }
        if (fs > 0) { hitTerms.add(term); if (coreHit) coreHitTerms.add(term); fieldScore += fs; }
      }

      /* v6.8.2 — 코퍼스에 아예 없는 말(오타·비표준어)만 남은 소프트 토큰은 소량 가점(경성 판정과 분리) */
      let softScore = 0;
      if (parsed.softTerms.length) {
        for (const [term, w] of parsed.softTerms) {
          let c = 0;
          for (const v of e.videos) c += countOcc(term, (v.title || '').toLowerCase());
          const blobC = countOcc(term, entrySearchBlob(e));
          if (c > 0 || blobC > 0) { hitTerms.add(term); softScore += (Math.min(4, c) * 6 + Math.min(3, blobC) * 4) * w; }
        }
      }

      const videoCats = new Set(e.videos.map((v) => v.category));
      let tokenHitCount = 0, strongHitCount = 0, idfHit = 0, strongIdf = 0;
      const hitTokens = [], strongTokens = [];
      for (const g of parsed.groups) {
        if (!g.hard) continue;
        const catMember = !!(g.cat && (e.categories || []).includes(g.cat));
        let direct = nameScore > 0 || catMember;
        let any = direct || !!(g.cat && videoCats.has(g.cat));
        if (!direct) {
          for (const [t, w] of g.terms) {
            if (!hitTerms.has(t)) continue;
            any = true;
            if (w >= 1 && coreHitTerms.has(t)) { direct = true; break; }   /* 동의어(0.5)·보조 문장 언급이 아니라 토큰 자체를 정면으로 맞힘 */
          }
        }
        if (direct) { strongHitCount++; strongTokens.push(g.token); idfHit += g.idf; strongIdf += g.idf; }
        else if (any) { idfHit += g.idf * 0.3; }
        if (any) { tokenHitCount++; hitTokens.push(g.token); }
      }
      const fullMatch = parsed.hardCount > 0 && strongHitCount === parsed.hardCount;
      const coverage = parsed.idfTotal > 0 ? Math.min(1, idfHit / parsed.idfTotal) : 0;

      /* v6.8.2 — 관련도 = 필드 점수 × 토큰 커버리지(IDF 가중) + 직접 적중 토큰 보너스.
         흔한 토큰 1개('문화')만 걸린 연사 ≪ 2개 이상 정면 적중('AI'+'조직') 연사.
         '조직문화' 같은 복합어·질문 첫머리 핵심 토큰('AI')을 정면으로 맞히면 추가 배율. */
      const coverageMult = 0.35 + 1.65 * coverage * coverage;
      const compoundHit = parsed.compounds.some((cw) => countOcc(cw, entrySearchBlob(e)) > 0);
      const leadStrong = !!(parsed.groups[0] && parsed.groups[0].hard && strongTokens.indexOf(parsed.groups[0].token) !== -1);
      let score = (nameScore + catScore + vScoreSum + tagScore + fieldScore + softScore) * coverageMult + strongHitCount * 18;
      if (compoundHit) score *= 1.18;
      if (leadStrong && parsed.hardCount > 1) score *= 1.15;
      score += Math.log10((e.viewsSum || 0) + 10) * 1.5;
      const matched = nameScore > 0 || catScore > 0 || vScoreSum > 0 || tagScore > 0 || fieldScore > 0 || softScore > 0;
      if (!matched) continue;

      let mvid = matchedVideos;
      if ((nameScore > 0 || fieldScore > 0) && matchedVideos.length === 0) mvid = e.videos.map((v) => v.id);
      out.push({
        entry: e, score, matchedVideos: mvid.length, nameHit: nameScore > 0, fullMatch,
        tokenHitCount, strongHitCount, idfHit, strongIdf, coverage, hitTokens, strongTokens, compoundHit,
        matchedTerms: Array.from(hitTerms)
      });
    }

    // 여러 토큰이면 "모든 토큰에 걸린 연사(fullMatch)"에 순위 보너스를 준다.
    // AND 집합이 충분히 크고(전체의 35% 이상 · 5명 이상) 뚜렷할 때만 hard filter로 좁힌다.
    let final = out, mode = 'or';
    const andSet = (hasQuery && parsed.hardCount > 1) ? out.filter((r) => r.fullMatch) : [];
    if (andSet.length >= 5) mode = 'and';
    if (andSet.length >= 5 && andSet.length >= out.length * 0.35) final = andSet;
    const matchedVideoCount = final.reduce((a, r) => a + r.matchedVideos, 0);
    return { parsed, hasQuery, results: final, matchedVideoCount, mode, fullMatchCount: andSet.length };
  }

  /* --------------------- 연관 키워드 (꼬리 질문 재료) --------------------- */
  function collectMatchedVideoObjects(results, parsed, category) {
    const byId = new Map();
    const qterms = parsed.hardTerms.map((t) => t[0]);
    for (const r of results) {
      for (const v of r.entry.videos) {
        if (category && category !== 'all') {
          if (v.category !== category) continue;
        } else if (parsed.tokens.length) {
          const title = (v.title || '').toLowerCase();
          let hit = parsed.cats.indexOf(v.category) !== -1;
          if (!hit) { for (const t of qterms) { if (countOcc(t, title)) { hit = true; break; } } }
          if (!hit) continue;
        }
        byId.set(v.id, v);
      }
    }
    return Array.from(byId.values());
  }

  const REL_NOISE = new Set(['시대', '작가', '대표', '교수', '박사', '의사', '강사', '기자', '변호사', '연구원', '소장', '원장', '회장', '위원', '전문가', '철학자', '인문학자', '학자', '연구소', '그랜드마스터북', '그랜드마스터토크', '인터뷰', '빅퀘스천', '미래수업', '풀강연', 'gmc', '강연', '특강', '이야기', '질문', '세상', '인간', '생각', '순간', '시간', '시작', '변화', '선택', '결국', '다시', '함께', '혼자', '누구나', '무엇', '어디', '어떤', '모든', '정말', '진짜']);
  const REL_STOP = new Set(['삶', '인생', '성공', '목표', '마음', '돈', '사람', '정말', '진짜', '이유', '방법', '우리', '당신', '때문', '위해', '통해', '대한', '위한', '있는', '하는', '되는', '않는', '없는', '이것', '그것', '저것', '모든', '가장', '많은', '적은', '좋은', '나쁜', '새로운', '다른', '같은', '오늘', '내일', '어제', '지금', '여기', '이런', '그런', '어떤', '누가', '언제', '어디', '얼마', '너무', '매우', '아주', '조금', '그리고', '하지만', '그러나', '또는', '때', '것', '수', '등', '및', '더', '왜', '어떻게', '내', '나', '너', '그', '이', '인간', '생각', '이야기', '질문', '대답', '순간', '시간', '시대', '한국', '대한민국', '우리나라', '변화', '결국', '진정한', '그냥', '함께', '혼자', '누구나', '누구', '무엇', '어느', '어디서', '여기서', '거기', '이곳', '그곳', '저곳']);

  function countRelOcc(term, title) {
    if (term === '문학') return countOcc(term, title.replace(/인문학/g, ''));
    if (term === '과학') return countOcc(term, title.replace(/[가-힣]{1,4}과학/g, ''));
    if (term === '철학') return countOcc(term, title.replace(/철학자/g, ''));
    if (term === '고전') return countOcc(term, title.replace(/고전평론가/g, ''));
    return countOcc(term, title);
  }

  function relatedKeywords(videos, parsed, max) {
    max = max || 6;
    const excl = new Set(parsed.terms.map((t) => t[0]));
    parsed.tokens.forEach((t) => excl.add(t));
    const counts = new Map();
    for (const v of videos) {
      const title = (v.title || '').toLowerCase();
      const seen = new Set();
      for (const term of VOCAB) {
        if (excl.has(term) || REL_STOP.has(term) || REL_NOISE.has(term)) continue;
        if (seen.has(term)) continue;
        if (countRelOcc(term, title) > 0) { seen.add(term); counts.set(term, (counts.get(term) || 0) + 1); }
      }
    }
    const list = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
    const picked = [];
    const overlaps = (term) => picked.some((p) => p.term === term || p.term.includes(term) || term.includes(p.term));
    for (const [term, c] of list) {
      if (picked.length >= max) break;
      if (c < 2 || overlaps(term)) continue;
      picked.push({ term, count: c });
    }
    for (const [term, c] of list) {
      if (picked.length >= max) break;
      if (overlaps(term)) continue;
      picked.push({ term, count: c });
    }
    return picked.map((p) => ({ term: p.term, label: dispWord(p.term), count: p.count }));
  }

  /* --------------------- 브리핑 요약 --------------------------------- */
  function buildSummary(match, category) {
    const results = match.results;
    const parsed = match.parsed;
    const n = results.length;
    const m = match.hasQuery ? match.matchedVideoCount : results.reduce((a, r) => a + r.matchedVideos, 0);

    const catCount = new Map();
    results.forEach((r) => {
      const c = r.entry.primaryCategory;
      catCount.set(c, (catCount.get(c) || 0) + 1);
    });
    const topCats = Array.from(catCount.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => ({ id: x[0], label: CAT_LABEL[x[0]] || '강연 아카이브', count: x[1] }));

    const topSpeakers = results.slice().sort((a, b) => (b.score + bookingScore(b.entry)) - (a.score + bookingScore(a.entry))).slice(0, 3).map((r) => r.entry.name);

    const critCats = [];
    if (match.hasQuery) {
      parsed.cats.forEach((c) => critCats.push({ type: 'cat', text: CAT_LABEL[c] }));
    }
    if (category !== 'all') critCats.push({ type: 'cat', text: CAT_LABEL[category] || category });

    const tokenChips = match.hasQuery ? parsed.matchTokens.map((t) => ({ type: 'token', text: dispWord(t) })) : [];
    let expanded = [];
    if (match.hasQuery) {
      const tokenSet = new Set(parsed.matchTokens);
      expanded = parsed.hardTerms.map((t) => t[0]).filter((t) => !tokenSet.has(t));
      expanded = expanded.slice(0, 10).map((t) => dispWord(t));
    }

    const videos = collectMatchedVideoObjects(results, parsed, category);
    const related = relatedKeywords(videos, parsed, 6);

    return { n, m, topCats, topSpeakers, critCats, tokenChips, expanded, related, mode: match.mode, tokenCount: parsed.tokens.length };
  }

  /* ------------------------------------------------------------------ */
  /* 5. 정렬 · 섭외 추천 점수                                              */
  /* ------------------------------------------------------------------ */
  const SORTS = [
    { id: 'recommended', label: '섭외 추천순' },
    { id: 'popular', label: '인지도순(조회수)' },
    { id: 'latest', label: '최신 강연순' },
    { id: 'videos', label: '강연 편수순' },
    { id: 'name', label: '이름순' }
  ];
  function sortLabel(id) { const s = SORTS.find((x) => x.id === id); return s ? s.label : ''; }

  function bookingScore(e) {
    if (typeof e.bookingScore === 'number') return e.bookingScore;
    return computeBookingScore(e);
  }
  const REF_DATE_MS = Date.UTC(2026, 11, 23);
  function recencyPoints(dateStr) {
    if (!dateStr) return 0;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr));
    if (!m) return 0;
    const days = Math.floor((REF_DATE_MS - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86400000);
    if (days <= 183) return 18;
    if (days <= 365) return 14;
    if (days <= 730) return 9;
    if (days <= 1095) return 5;
    return 1;
  }
  // data/speakers.json 의 bookingScore 와 동일한 수식(폴백)
  function computeBookingScore(e) {
    const books = asList(e.books).length ? 12 : 0;
    const reviews = asList(e.reviews).length ? 8 : 0;
    const rec = recencyPoints(e.latestDate);
    const vids = Math.min(14, Math.round((e.videoCount || 0) * 1.2 * 10) / 10);
    const gmc = e.gmc2027Appearance ? 18 : 0;
    const vs = e.viewsSum || 0;
    const views = vs > 0 ? Math.min(24, Math.round(Math.log10(vs + 10) * 3.6 * 10) / 10) : 0;
    const comp = (e.oneLineBio && e.overview && asList(e.keywords).length) ? 4 : 0;
    return Math.round((books + reviews + rec + vids + gmc + views + comp) * 10) / 10;
  }

  // 질문 모드 섭외 추천 점수 = 검색 관련도 + 섭외 추천 점수(bookingScore) + 의도 보정
  function queryRankScore(r, parsed) {
    const e = r.entry;
    let s = r.score + bookingScore(e) * 2.2;
    if (r.fullMatch) s += 24;
    if (parsed && parsed.intents && parsed.intents.books && asList(e.books).length) s += 30;
    return s;
  }

  /* ---- v6.4: 추천 연사 TOP 10 — relevance × popularity -----------------
     · 관련도: 검색 매칭 점수(제목·주제·키워드·저서·후기 등)
     · 인기: 로그 스케일 YouTube 조회수 + 검증 저서 수 + 실제 후기 수 + GMC 2027 + 아카이브 편수
     · 관련도 게이트: 최고 관련도의 10% 미만(그리고 fullMatch 아님)은 인기와 무관하게
       추천 후보에서 밀어낸다 — 무관한 유명 연사가 특정 질문의 TOP 10을 점유하지 못하도록. */
  const RECO_LIMIT = 10;
  const RECO_MIN_REL_RATIO = 0.10;

  function popularityScore(e) {
    const views = Math.log10((e.viewsSum || 0) + 10);          // 조회수 로그 (1~6)
    const books = Math.min(6, asList(e.books).length);          // 검증 저서
    const reviews = Math.min(3, asList(e.reviews).length);      // 실제 공개 후기
    const gmc = e.gmc2027Appearance ? 1 : 0;                    // GMC 2027 공식 라인업
    const vids = Math.min(6, e.videoCount || 0);                // 대표 아카이브 편수
    return views * 12 + books * 6 + reviews * 5 + gmc * 12 + vids * 2;
  }

  /* v6.8.2 — 관련도가 주도하고 인기(로그 조회수·저서·후기·GMC·편수)는 동점을 가른다.
     (기존 rel^0.4 × pop^0.9 은 인기가 관련도를 압도해, '시대'만 스친 인문 연사가 1위로 올라왔다)
     v6.8.3 — 인기 지수 0.35 → 0.8 소폭 상향 (관련도^1.35 는 그대로 두고, 이미 필터·게이트를 통과한
     관련 매칭 안에서만 저명 연사(저서·후기·조회수 상위)를 위로 올리는 가중. 고미숙 같은 1토큰 매칭은
     strongHitCount 계층에서 밀려 TOP 10에 되돌아오지 않는다) */
  function recoScore(r) {
    const rel = Math.max(0, Number(r.score) || 0);
    const pop = popularityScore(r.entry);
    return Math.pow(rel, 1.35) * Math.pow(pop + 1, 0.8);
  }

  /* v6.8.2 — 엄격한 계층 정렬: ① 전 토큰 직접 적중(fullMatch) ② 직접 적중 토큰 수
     ③ 직접 적중 토큰의 IDF 합 ④ 복합어('조직문화') 일치 ⑤ recoScore(관련도^1.35 × 인기^0.8) */
  function recoTierCompare(a, b) {
    const ta = [a.fullMatch ? 0 : 1, -(a.strongHitCount || 0), -(Math.round((a.strongIdf || 0) * 100)), a.compoundHit ? 0 : 1];
    const tb = [b.fullMatch ? 0 : 1, -(b.strongHitCount || 0), -(Math.round((b.strongIdf || 0) * 100)), b.compoundHit ? 0 : 1];
    for (let i = 0; i < ta.length; i++) {
      if (ta[i] !== tb[i]) return ta[i] - tb[i];
    }
    return 0;
  }

  function recoRanking(list) {
    const maxRel = list.reduce((m, r) => Math.max(m, r.score || 0), 0) || 1;
    const inGate = (r) => r.fullMatch || (r.score || 0) >= maxRel * RECO_MIN_REL_RATIO;
    const useGate = list.filter(inGate).length >= RECO_LIMIT;
    return list.slice().sort((a, b) => {
      const ga = useGate && !inGate(a) ? 1 : 0;
      const gb = useGate && !inGate(b) ? 1 : 0;
      return ga - gb
        || recoTierCompare(a, b)
        || recoScore(b) - recoScore(a)
        || b.score - a.score
        || bookingScore(b.entry) - bookingScore(a.entry)
        || b.entry.viewsSum - a.entry.viewsSum;
    });
  }

  function sortedResults(list, sort, ctx) {
    const arr = list.slice();
    const parsed = ctx && ctx.parsed;
    if (sort === 'recommended') {
      if (ctx && ctx.hasQuery) {
        const rk = recoRanking(arr);
        for (let i = 0; i < rk.length; i++) arr[i] = rk[i];
      } else {
        arr.sort((a, b) => bookingScore(b.entry) - bookingScore(a.entry) || b.entry.viewsSum - a.entry.viewsSum || b.entry.videoCount - a.entry.videoCount);
      }
    } else if (sort === 'latest') {
      arr.sort((a, b) => String(b.entry.latestDate || '').localeCompare(String(a.entry.latestDate || '')) || b.entry.viewsSum - a.entry.viewsSum);
    } else if (sort === 'name') {
      arr.sort((a, b) => a.entry.name.localeCompare(b.entry.name, 'ko'));
    } else if (sort === 'videos') {
      arr.sort((a, b) => b.entry.videoCount - a.entry.videoCount || b.entry.viewsSum - a.entry.viewsSum);
    } else {
      arr.sort((a, b) => b.entry.viewsSum - a.entry.viewsSum || b.entry.maxViews - a.entry.maxViews);
    }
    return arr;
  }

  /* ------------------------------------------------------------------ */
  /* 6. 링크                                                             */
  /* ------------------------------------------------------------------ */
  function playInfo(e) {
    if (e.primaryCategory === 'ai') return { url: CFG.playAiUrl, site: 'AICON 라이브클래스', short: 'AICON 라이브클래스' };
    if (e.primaryCategory === 'money') return { url: CFG.playMoneyUrl, site: '그랜드머니클래스', short: '그랜드머니클래스' };
    return { url: CFG.playDefaultUrl, site: '그랜드마스터클래스 라이브클래스', short: '그랜드마스터클래스' };
  }
  function inquiryUrl(name) {
    const base = CFG.inquiryFormUrl;
    if (!base) return '';
    if (!name) return base;
    const entry = CFG.inquirySpeakerEntry;
    if (entry) return base + '?usp=pp_url&entry.' + encodeURIComponent(entry) + '=' + encodeURIComponent(name);
    return base + '?usp=pp_url&speaker=' + encodeURIComponent(name);
  }


  /* ------------------------------------------------------------------ */
  /* 6.5 v6.2 고밀도 캐스팅 카피 — 큐레이션(대표 연사) + 실데이터 폴백     */
  /*   · 큐레이션: data/v62_curated.json (웹 검증 프로필·저서·강연 활동)   */
  /*   · 폴백: 공개 강연 제목·시리즈·분야·oneLineBio에서만 생성(허구 금지)  */
  /* ------------------------------------------------------------------ */
  let V62_CURATED = {};
  let V62_CURATED_META = null;

  /* v6.8 — 비(非)강연자 4탭 대표 인물 웹 검증 프로필(data/v68_enriched_profiles.json) */
  let V68_ENRICHED = {};

  const V62_ABSTRACT_TOPICS = new Set(['철학', '심리', '관계', '행복', '부자', '경제', '위기', '돈', '인간', '삶', '성공', '목표', '자기계발', '리더십', '소통', '마음', 'AI', '미래', '교육', '인문학', '고전', '글쓰기', '말하기', '힐링', '동기부여', '취업', '진로', '재테크', '투자', '주식', '부동산', '건강', '사랑', '가족', '청년', '2030', '세대', '변화', '성장', '도전', '용기', '꿈', '인생', '행복론', '부자학']);
  const V62_WEAK_STRENGTH_RE = /폭넓게 다룬다|누적 조회|한 줄로 전달|실제 기록 보유|주제를 폭넓게/;
  const V62_WEAK_PROFILE_RE = /공개 강연\s*—|공개 강연\s*\d+편|마이크임팩트 공개 강연/;

  function v62StripEmoji(s) {
    return String(s || '').replace(/[\u{1F000}-\u{1FAFF}\u{2300}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{2190}-\u{21FF}\u{203C}]/gu, ' ');
  }

  // 실제 공개 강연 제목 → 사람이 읽는 주제 문장 하나 (채널명·이름·이모지·꼬리 제거)
  function v62CleanTitle(raw, name) {
    let t = String(raw || '');
    t = t.replace(/^\s*\[[^\]]{1,30}\]\s*/, '');
    const segs = t.split(/\s*[|｜]\s*/).map((x) => x.trim()).filter(Boolean);
    const NOISE = /(그랜드마스터|그랜드 마스터|빅퀘스천|GMC|부자수업|인터뷰|풀강연|마이크임팩트)/i;
    let pick = segs[0] || '';
    if (pick.length < 6) {
      const alt = segs.find((x) => x.length >= 6 && !NOISE.test(x));
      if (alt) pick = alt;
    }
    if (name) {
      const escName = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      pick = pick.replace(new RegExp('\\s*[-–—_]\\s*[^-–—_]{0,18}' + escName + '[^-–—_]*$'), '');
    }
    // 꼬리의 ‘- 개그맨 홍길동’, ‘_ 홍길동 컨설턴트’ 같은 역할·이름 표기 제거
    const tailRole = pick.match(/^(.*?)\s*[-–—_]\s*([^-–—_]{0,20}(?:개그맨|교수|작가|대표|박사|가수|연사|컨설턴트|피아니스트|변호사|의사|소장|원장|회장|유튜버|배우|방송인|감독|기자|연구원|CEO|건축가|셰프|마스터|코치).*)$/);
    if (tailRole && tailRole[1].trim().length >= 8) pick = tailRole[1];
    pick = v62StripEmoji(pick);
    pick = pick.replace(/\s*\([^)]*(?:그랜드마스터|그랜드 마스터|GMC|인터뷰|부자수업|풀강연|강연)[^)]*\)\s*$/i, '');
    pick = pick.replace(/^\d+(?:-\d+)?\s*(?:회|강|부|화)[_.\s·-]*/, '');
    pick = pick.replace(/\s+/g, ' ').replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, '').trim();
    pick = pick.replace(/[.…]+$/, '').trim();
    return pick;
  }

  function v62TopicStrings(e) {
    return asList(e.topics).map((t) => (typeof t === 'string' ? t.trim() : strOf(t && (t.title || t.name)))).filter(Boolean);
  }

  // 키워드 클라우드 — [{label, weight(1~3)}]
  function v62KeywordCloud(e) {
    const out = [];
    const seen = new Set();
    const push = (label, weight) => {
      const k = String(label == null ? '' : label).trim();
      if (!k || k.length < 2 || k.length > 16) return;
      if (isSlugKeyword(k)) return;   /* v6.8 — culture·humanities 등 영문 슬러그 칩 제거 */
      const key = k.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ label: k, weight: Math.max(1, Math.min(3, Number(weight) || 1)) });
    };
    const curated = Array.isArray(e.keywordCloud) ? e.keywordCloud : null;
    if (curated && curated.length) {
      curated.forEach((p) => {
        if (Array.isArray(p)) push(p[0], p[1]);
        else if (p && p.label) push(p.label, p.weight);
      });
      if (out.length) return out.slice(0, 12);
    }
    // 폴백 — 실제 제목·한 줄 설명·태그·분야에서 가중치 계산
    const text = (((e.videos || []).map((v) => v.title || '').join(' ')) + ' ' + strOf(e.oneLineBio) + ' ' + strOf(e.overview)).toLowerCase();
    const cand = [];
    asList(e.keywords).forEach((k) => cand.push(k));
    (e.tags || []).forEach((t) => cand.push(t));
    (e.categories || []).forEach((c) => String(CAT_LABEL[c] || '').split('·').forEach((x) => cand.push(x.trim())));
    const score = new Map();
    cand.forEach((c) => {
      const k = String(c == null ? '' : c).trim();
      if (!k || k.length < 2 || k.length > 14) return;
      const n = countOcc(k.toLowerCase(), text);
      score.set(k, (score.get(k) || 0) + 1 + Math.min(4, n));
    });
    const ranked = Array.from(score.entries()).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, 10);
    ranked.forEach(([k], i) => push(k, i < 2 ? 3 : (i < 5 ? 2 : 1)));
    (e.tags || []).forEach((t) => { if (out.length < 7) push(t, 1); });
    return out.slice(0, 10);
  }

  function v62KeywordList(e) {
    const c = V62_CURATED[e.name] || V62_CURATED[e.id];
    if (c && Array.isArray(c.keywords) && c.keywords.length) return c.keywords.slice();
    return v62KeywordCloud(e).map((k) => k.label);
  }

  function v62FallbackSummary(e) {
    const vids = (e.videos || []).slice().sort((a, b) => (b.views || 0) - (a.views || 0));
    const bio = strOf(e.oneLineBio) || (e.name + ' 연사');
    const titles = [];
    vids.forEach((v) => {
      const t = v62CleanTitle(v.title, e.name);
      if (t && t.length >= 6 && !titles.some((x) => x === t || x.includes(t) || t.includes(x))) titles.push(t);
    });
    const catLabels = (e.categories || []).map((c) => CAT_LABEL[c]).filter(Boolean);
    const tagList = (e.tags || []).map(String).filter((t) => t.length >= 2);
    const topics0 = v62TopicStrings(e).filter((t) => !V62_ABSTRACT_TOPICS.has(t));

    const l1 = bio;
    let l2 = '';
    let l3 = '';
    if (titles.length >= 2) {
      l2 = '「' + titles[0] + '」·「' + titles[1] + '」처럼 ' + (tagList.length ? tagList.slice(0, 2).join('·') : (catLabels[0] || '핵심 주제')) + ' 키워드의 문제를 정면으로 다루는 강연';
    } else if (titles.length === 1) {
      const v0 = vids.find((v) => v62CleanTitle(v.title, e.name) === titles[0]) || vids[0] || {};
      l2 = '「' + titles[0] + '」' + (v0.series ? ' — ' + v0.series + '에서 꺼낸 실제 강연의 질문' : ' — 실제 공개 강연의 질문');
    } else if (e.gmc2027Schedule) {
      const s = e.gmc2027Schedule;
      l2 = 'GMC 2027 「근본의 귀환」 ' + [s.day, s.time, s.role].filter(Boolean).join(' · ');
    } else {
      l2 = catLabels.length ? catLabels.join(' · ') + ' 분야 공개 프로필' : '공개 프로필로 확인된 연사';
    }
    const pickT = topics0.filter((t) => t.length >= 4 && !titles.some((x) => x === t || x.includes(t) || t.includes(x))).slice(0, 2);
    if (pickT.length) {
      l3 = '‘' + pickT.join('’ · ‘') + '’ 등 ' + (catLabels[0] || '강연') + ' 무대의 핵심 주제';
    } else if (tagList.length) {
      l3 = (catLabels[0] || '강연') + ' 분야 — ' + tagList.slice(0, 3).join(' · ') + ' 키워드로 실제 강연';
    } else {
      l3 = (catLabels.join(' · ') || '강연') + ' 분야에서 활동';
    }
    return [l1, l2, l3].filter(Boolean).slice(0, 3);
  }

  function v62FallbackTopics(e) {
    const vids = (e.videos || []).slice().sort((a, b) => (b.views || 0) - (a.views || 0));
    const out = [];
    const seen = [];
    const add = (title, desc) => {
      const t = String(title || '').trim();
      if (!t || t.length < 5 || V62_ABSTRACT_TOPICS.has(t)) return;
      if (seen.some((s) => s === t || s.includes(t) || t.includes(s))) return;
      seen.push(t);
      out.push({ title: t, desc: String(desc || '').trim() });
    };
    const cat0 = (e.categories || []).map((c) => CAT_LABEL[c]).filter(Boolean)[0] || '강연 주제';
    vids.forEach((v) => {
      if (out.length >= 4) return;
      const t = v62CleanTitle(v.title, e.name);
      const meta = [v.series, v.theme].filter(Boolean).join(' · ');
      add(t, meta || cat0);
    });
    if (out.length < 4) {
      v62TopicStrings(e).forEach((t) => { if (out.length < 4) add(t, cat0); });
    }
    return out.slice(0, 4);
  }

  function v62FallbackProfile(e) {
    const rows = asList(e.profileSummary).map(strOf).filter((s) => s && !V62_WEAK_PROFILE_RE.test(s));
    const hasLabel = (prefix) => rows.some((r) => r.indexOf(prefix) === 0);
    const cats = (e.categories || []).map((c) => CAT_LABEL[c]).filter(Boolean);
    if (cats.length && !hasLabel('활동 분야')) rows.unshift('활동 분야 — ' + cats.join(' · '));
    const vids = e.videos || [];
    const years = vids.map((v) => String(v.uploadDate || '').slice(0, 4)).filter((y) => /^\d{4}$/.test(y)).sort();
    const series = [];
    vids.forEach((v) => { if (v.series && series.indexOf(v.series) === -1) series.push(v.series); });
    const src = series.slice(0, 3).join(' · ');
    const yr = years.length ? (years[0] === years[years.length - 1] ? years[0] : years[0] + '–' + years[years.length - 1]) : '';
    if (src && !hasLabel('기록된 무대')) rows.push('기록된 무대 — ' + src + (yr ? ' (' + yr + ')' : ''));
    if (e.gmc2027Schedule && !hasLabel('GMC 2027')) {
      const s = e.gmc2027Schedule;
      rows.push('GMC 2027 — ' + [s.day, s.time, s.role].filter(Boolean).join(' · '));
    }
    return rows;
  }

  function v62FallbackStrengths(e) {
    const kept = asList(e.strengths).map(strOf).filter((s) => s && !V62_WEAK_STRENGTH_RE.test(s));
    const out = kept.slice(0, 1);
    const vids = (e.videos || []).slice().sort((a, b) => (b.views || 0) - (a.views || 0));
    const titles = [];
    vids.forEach((v) => { const t = v62CleanTitle(v.title, e.name); if (t && t.length >= 6 && titles.indexOf(t) === -1) titles.push(t); });
    const cats = (e.categories || []).map((c) => CAT_LABEL[c]).filter(Boolean);
    const tags = (e.tags || []).map(String).filter((t) => t.length >= 2);
    if (titles[0]) out.push('「' + titles[0] + '」처럼 질문을 한 문장으로 던져 청중의 문제의식을 깨우는 화법');
    if (cats.length || tags.length) {
      out.push([cats[0], tags.slice(0, 2).join('·')].filter(Boolean).join(' — ') + ' 맥락에서 실제 사례와 개념을 함께 엮어 설명');
    }
    if (out.length < 3) out.push('강연 제목만 봐도 주제가 선명해 행사 기획 단계에서 섭외 근거로 삼기 좋은 연사');
    return out.slice(0, 3);
  }

  function applyV62Content(e) {
    /* v6.5 — 외부 공개 큐레이션은 시드가 담은 요약·강점·주제를 그대로 보존한다(폴백 문구로 덮어쓰지 않음) */
    if (isExternal(e)) {
      e.v62Curated = false;
      e.keywordCloud = (Array.isArray(e.keywordCloud) && e.keywordCloud.length) ? e.keywordCloud : v62KeywordCloud(e).map((k) => [k.label, k.weight]);
      if (!Array.isArray(e.keywords) || !e.keywords.length) e.keywords = e.keywordCloud.map((k) => k[0]);
      return;
    }
    const c = V62_CURATED[e.name] || V62_CURATED[e.id];
    if (c) {
      ['summaryLines', 'topics', 'targetAudience', 'profileSummary', 'strengths', 'keywords', 'books', 'bio'].forEach((k) => {
        if (Array.isArray(c[k]) && c[k].length) e[k] = c[k];
      });
      if (c.oneLineBio) e.oneLineBio = c.oneLineBio;
      if (c.overview) e.overview = c.overview;
      if (Array.isArray(c.keywordCloud) && c.keywordCloud.length) e.keywordCloud = c.keywordCloud;
      /* v6.4.2 — 큐레이션 후기(웹 원문 검증 2~3개)를 그대로 쓴다.
         순서·중복·품질을 data/v62_curated.json 한 곳에서 관리하고, 최대 3개만 노출.
         (speakers.json 의 기존 후기는 큐레이션 목록에 포함해 옮겨 적었다.) */
      if (Array.isArray(c.reviews) && c.reviews.length) {
        e.reviews = c.reviews
          .filter((r) => r && strOf(r.quote))
          .slice(0, 3)
          .map((r) => ({ quote: strOf(r.quote), source: strOf(r.source), url: strOf(r.url) }));
      }
      e.v62Curated = true;
      e.v62Sources = c.sources || [];
    } else {
      e.summaryLines = v62FallbackSummary(e);
      e.topics = v62FallbackTopics(e);
      e.profileSummary = v62FallbackProfile(e);
      e.strengths = v62FallbackStrengths(e);
      e.keywordCloud = v62KeywordCloud(e).map((k) => [k.label, k.weight]);
      e.keywords = e.keywordCloud.map((k) => k[0]);
      e.v62Curated = false;
    }
    if (!Array.isArray(e.keywordCloud) || !e.keywordCloud.length) e.keywordCloud = v62KeywordCloud(e).map((k) => [k.label, k.weight]);
  }

  /* ------------------------------------------------------------------ */
  /* 6.6 v6.8 — 외부 공개 인물 프로필: 웹 검증 프로필 병합 + 비로봇 폴백       */
  /*   · enriched(data/v68_enriched_profiles.json): 검증된 사실만 덮어쓴다    */
  /*   · 그 외 외부 인물: oneLineBio·tabCategory·channel명·대표 영상 제목만으로   */
  /*     군더더기 없는 폴백 생성 (“공개 YouTube 검색 상위 영상 중…” 금지)      */
  /* ------------------------------------------------------------------ */
  function v68CleanExternalTitle(raw, name) {
    let t = v62CleanTitle(raw, name);
    t = t.replace(/\s+/g, ' ').replace(/^[\s·\-–—.,]+|[\s·\-–—.,]+$/g, '').trim();
    if (t.length > 44) t = t.slice(0, 43).trim() + '…';
    return t;
  }

  /* v9.1 — v68 프로필이 없는 외부 인물의 최후 폴백도 사람 말로만 만든다.
     (크롤러 메모·“공개 채널 … 원본 링크로 연결합니다” 같은 기계식 문구 금지) */
  function v68ExternalFallback(e) {
    const lead = strOf(e.oneLineBio);
    const tabDef = (ENTRY_TYPES || []).find((x) => x.type === e.type) || {};
    const cat = strOf(e.tabCategory) || tabDef.label || '';
    const chan = strOf(e.youtubeChannelName);
    const vids = (e.videos || []).slice().sort((a, b) => (b.views || 0) - (a.views || 0));
    const seenT = new Set();
    const vidsClean = [];
    vids.forEach((v) => {
      const t = v68CleanExternalTitle(v.title, e.name);
      if (!t || t.length < 4) return;
      const key = t.toLowerCase();
      if (seenT.has(key)) return;
      seenT.add(key);
      vidsClean.push({ title: t, views: Number(v.views) || 0 });
    });
    const titles = vidsClean.map((v) => v.title);
    const kws = [];
    const addKw = (k) => { const s2 = strOf(k); if (s2 && s2.length >= 2 && s2.length <= 16 && !isSlugKeyword(s2) && kws.indexOf(s2) === -1) kws.push(s2); };
    asList(e.tabKeywords).forEach(addKw);
    asList(e.keywords).forEach(addKw);
    const kp = kws.slice(0, 2).join('·') || cat || '공개 프로필';
    const n = vids.length;
    const vs = Number(e.viewsSum) || 0;
    const mx = Number(e.maxViews) || 0;

    e.summaryLines = [
      (cat ? cat + ' 분야 — ' + kp + ' 주제' : kp + ' 주제'),
      titles.length ? '대표 영상 「' + titles[0] + '」' + (mx ? ' — 최고 조회수 ' + fmtViews(mx) + '회' : '') : '',
      n ? '영상 ' + n + '편' + (vs ? ' 누적 조회 ' + fmtViews(vs) + '회' : '') + (chan ? ' — 유튜브 「' + chan + '」' : '') : ''
    ].filter(Boolean).slice(0, 3);

    e.bio = [
      lead ? lead.replace(/[.。]$/, '') + '.' : '',
      (cat ? cat + ' 분야에서 ' + kp + '를 주제로 활동해 왔다.' : ''),
      (chan && titles.length ? '유튜브 채널 「' + chan + '」에 「' + titles[0] + '」 등의 영상이 올라와 있다.' : '')
      + (mx ? ' 대표 영상의 최고 조회수는 ' + fmtInt(mx) + '회' + (vs ? ', 영상 ' + n + '편 누적 조회수는 ' + fmtInt(vs) + '회' : '') + '이다.' : '')
    ].filter(Boolean);

    e.topics = vidsClean.slice(0, 4).map((v) => ({ title: v.title, desc: v.views ? '조회수 ' + fmtInt(v.views) + '회' : '' }));

    e.targetAudience = ['기업·기관 초청 강연', '컨퍼런스·포럼 세션', '대학·공공기관 특강'];

    e.profileSummary = []
      .concat(cat ? ['활동 분야 — ' + cat] : [])
      .concat(chan ? ['유튜브 채널 — ' + chan] : [])
      .concat(n ? ['대표 영상 — ' + n + '편' + (mx ? ' · 최고 조회수 ' + fmtViews(mx) + '회' : '') + (vs ? ' · 누적 ' + fmtViews(vs) + '회' : '')] : []);

    e.strengths = []
      .concat(titles.length ? ['「' + titles[0] + '」 등 대표 영상으로 ' + kp + ' 주제를 전달'] : [])
      .concat(vs ? ['영상 ' + n + '편 · 누적 조회 ' + fmtViews(vs) + '회'] : []);

    const kwsOut = [];
    addKw(e.name);
    kws.forEach(addKw);
    addKw(cat);
    e.keywords = kwsOut.slice(0, 10);
    e.keywordCloud = e.keywords.map((k, i) => [k, i === 0 ? 3 : (i < 3 ? 2 : 1)]);
    e.overview = [lead].concat(e.summaryLines).join(' ');
  }

  function v68ApplyEnrichment(e) {
    if (!isExternal(e)) return;
    const p = V68_ENRICHED && V68_ENRICHED[e.name];
    if (p && (!p.type || p.type === e.type)) {
      ['oneLineBio', 'summaryLines', 'bio', 'topics', 'targetAudience', 'profileSummary', 'strengths', 'keywords', 'keywordCloud', 'books'].forEach((k) => {
        const v = p[k];
        if (Array.isArray(v)) {
          if (v.length || k === 'books' || k === 'strengths') e[k] = v;
        } else if (typeof v === 'string' && v.trim()) e[k] = v.trim();
      });
      e.overview = [strOf(e.oneLineBio)].concat(asList(e.summaryLines)).join(' ');
      e.v68Enriched = true;
      e.v68Sources = p.sources || [];
      return;
    }
    e.v68Enriched = false;
    v68ExternalFallback(e);
  }

  function keywordCloudHTML(e) {
    const tc = typeCopy(e);
    const cloud = v62KeywordCloud(e).filter((k) => !isSlugKeyword(k.label));
    if (!cloud.length) return '';
    return '<div class="kw-cloud" aria-label="' + esc(tc.subject) + ' 핵심 키워드 클라우드">' +
      '<p class="kw-cloud-label"><span>KEYWORDS</span> ' + esc(tc.subject) + ' 핵심 키워드 <em>누르면 이 키워드로 ' + esc(tc.subject) + ' 검색</em></p>' +
      '<div class="kw-cloud-list">' +
        cloud.map((k) => '<button type="button" class="kw-cloud-tag" data-keyword="' + esc(k.label) + '" data-w="' + k.weight + '">' + esc(k.label) + '</button>').join('') +
      '</div></div>';
  }

  /* ------------------------------------------------------------------ */
  /* 7. 카드 / 모달 HTML                                                 */
  /* ------------------------------------------------------------------ */
  function asList(v) {
    if (v == null) return [];
    return Array.isArray(v) ? v : [v];
  }
  function strOf(v) { return typeof v === 'string' ? v.trim() : ''; }
  function seriesSummary(vids) {
    const m = new Map();
    vids.forEach((v) => { const k = v.series || '기타'; m.set(k, (m.get(k) || 0) + 1); });
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).map(([k, n]) => k + ' ' + n + '편').join(' · ');
  }

  // 카테고리 라벨과 겹치는 태그(예: 'AI·테크' 분야의 'AI' 태그)는 표시에서 뺀다
  function cleanTags(e) {
    const parts = new Set();
    (e.categories || []).forEach((c) => String(CAT_LABEL[c] || '').toLowerCase().split('·').forEach((p) => parts.add(p.trim())));
    return (e.tags || []).filter((t) => !parts.has(String(t).toLowerCase()));
  }

  const TIER_LABEL = { official_archive: '공식 아카이브', partner_roster: '파트너 로스터', public_indexed: '공개 인덱스', external_public_curation: '외부 공개 큐레이션' };
  const TIER_DESC = {
    official_archive: '마이크임팩트·그랜드마스터클래스·부자수업 공개 강연 기록과 GMC 2027 공식 라인업에서 확인된 연사',
    partner_roster: '소속사·출판사·기관이 제공한 공식 로스터(제휴)',
    public_indexed: '공개 저자·출판사·공식 채널·기관 공개 데이터에서 정리한 프로필',
    external_public_curation: '공개 YouTube에서 확인한 외부 인물의 대표 영상 제목·직링크·조회수만 담은 외부 공개 큐레이션(영상 파일 저장·재업로드 없음)'
  };
  /* v6.5 — 외부 공개 큐레이션(강연자 외 5개 탭 포함) 판별 */
  function isExternal(e) { return !!e && (e.sourceType === 'external_public_curation' || e.sourceTier === 'external_public_curation'); }
  /* v9.2 — 영상 없이 공개 보도·수상 기록으로만 정리한 인물(public_indexed) */
  function isIndexed(e) { return isExternal(e) && e.sourceTier === 'public_indexed'; }
  function typeLabel(e) { const d = (ENTRY_TYPES || []).find((x) => x.type === e.type); return (d && d.label) || '강연자'; }
  function tierBadge(e) {
    const t = e.sourceTier && TIER_LABEL[e.sourceTier] ? e.sourceTier : 'official_archive';
    return '<span class="tier tier--' + t + '" title="' + esc(TIER_DESC[t]) + '">' + esc(TIER_LABEL[t]) + '</span>';
  }

  function vrowHTML(v) {
    const meta = [];
    if (v.series) meta.push('<span>' + esc(v.series) + '</span>');
    if (v.uploadDate) meta.push('<span>' + esc(fmtDate(v.uploadDate)) + (v.uploadDateExact ? '' : ' (추정)') + '</span>');
    meta.push('<span>' + (v.views == null ? '조회수 미표기' : '조회 ' + fmtViews(v.views)) + '</span>');
    return '<a class="vrow" href="' + esc(v.url) + '" target="_blank" rel="noopener">' +
      '<span class="vthumb"><img src="' + esc(v.thumb) + '" alt="" loading="lazy" decoding="async" onerror="this.style.visibility=\'hidden\'"><span class="vtime">' + esc(v.durationText || (v.durationSeconds ? fmtRuntime(v.durationSeconds) : 'YouTube')) + '</span></span>' +
      '<span class="vmain">' +
        '<span class="vtitle">' + esc(v.title) + '</span>' +
        '<span class="vmeta">' + meta.join('') + '</span>' +
      '</span>' +
      '<span class="vext">YouTube ↗</span>' +
    '</a>';
  }

  function categoryLabel(e) {
    if (e.primaryCategory && CAT_LABEL[e.primaryCategory]) return CAT_LABEL[e.primaryCategory];
    if (e.gmc2027Appearance) return 'GMC 2027 · 출연 확정';
    return '강연 아카이브';
  }
  function scheduleLine(e) {
    const s = e.gmc2027Schedule;
    if (!s) return '';
    return [s.day, s.time, s.role].filter(Boolean).join(' · ');
  }

  /* ── 카드 (v6.7 — 초미니멀 4레이어: 16:9 썸네일 · 이름+분류 · 한 줄 설명 · 섭외 문의+상세 보기)
        · 카드 하단 3개 링크·통계 메타·배지 제거 (상세 모달 안으로 이동)
        · 분류는 탭별 tabCategory, 설명은 oneLineBio 1줄 고정 ─────────────────── */
  function cardHTML(r, opts) {
    opts = opts || {};
    const e = r.entry;
    const top = e.topVideos || [];
    const hasVideos = e.videoCount > 0 && top.length > 0;
    const bio = strOf(e.oneLineBio);
    const cat = strOf(e.tabCategory) || categoryLabel(e);
    const mediaInner = hasVideos
      ? '<img src="' + esc(top[0].thumb) + '" alt="' + esc(e.name) + ' ' + esc(typeCopy(e).figureLabel) + ' 영상 썸네일" loading="lazy" decoding="async" onerror="this.style.display=\'none\'">'
      : isIndexed(e)
        ? '<span class="soon-kicker">' + esc(typeLabel(e)) + '</span><span class="soon-title">' + esc(e.name) + '</span><span class="soon-meta">' + (e.country ? esc(e.country) + ' · ' : '') + esc(cat) + '</span>'
        : '<span class="soon-kicker">GMC 2027 · 근본의 귀환</span><span class="soon-title">' + esc(e.name) + '</span><span class="soon-meta">' + esc(scheduleLine(e) || '출연 확정') + '</span>';

    return '' +
      '<article class="card' + (opts.rank ? ' card--top' : '') + (hasVideos ? '' : ' card--soon') + '" style="--i:' + (opts.i || 0) + '" data-id="' + esc(e.id) + '">' +
        '<a class="card-media' + (hasVideos ? '' : ' card-media--soon') + '" href="#/speaker/' + encodeURIComponent(e.id) + '" aria-label="' + esc(e.name) + ' 상세 보기">' +
          mediaInner +
          (opts.rank ? '<span class="card-rank-badge" aria-label="추천 ' + opts.rank + '위">' + String(opts.rank).padStart(2, '0') + '</span>' : '') +
        '</a>' +
        '<div class="card-body">' +
          '<p class="card-cat"><span>' + (e.country ? esc(e.country) + ' · ' : '') + esc(cat) + '</span></p>' +
          '<h3 class="card-name"><a href="#/speaker/' + encodeURIComponent(e.id) + '">' + esc(e.name) + '</a>' + (e.nameEn ? '<small lang="en" style="display:block;font-size:13px;font-weight:500;letter-spacing:0;color:var(--muted);margin-top:3px">' + esc(e.nameEn) + '</small>' : '') + '</h3>' +
          '<p class="card-bio' + (bio ? '' : ' card-bio--empty') + '">' + esc(bio) + '</p>' +
          '<div class="card-actions">' +
            '<div class="ca-row">' +
              (e.noBooking ? '' : '<button type="button" class="card-link card-link--primary" data-act="wizard" data-name="' + esc(e.name) + '" data-id="' + esc(e.id) + '">섭외 문의 ' + ARROW + '</button>') +
              '<a class="card-link card-link--ghost" href="#/speaker/' + encodeURIComponent(e.id) + '">상세 보기</a>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</article>';
  }

  /* v6.4.1 — 연사 약력 산문을 문장 경계에서만 잘라 호흡 블록으로 (원문 글자 그대로 유지, 사실 추가 0) */
  function v641BioSentences(bio) {
    const out = [];
    asList(bio).map(strOf).filter(Boolean).forEach((p) => {
      let depth = 0, start = 0;
      for (let i = 0; i < p.length; i++) {
        const ch = p[i];
        if ('『(《〈<“‘「['.indexOf(ch) >= 0) depth += 1;
        else if ('』)》〉>”’」]'.indexOf(ch) >= 0) depth = Math.max(0, depth - 1);
        if (ch === '.' && depth === 0 && (i === p.length - 1 || p[i + 1] === ' ')) {
          const s = p.slice(start, i + 1).trim();
          if (s) out.push(s);
          start = i + 1;
        }
      }
      const rest = p.slice(start).trim();
      if (rest) out.push(rest);
    });
    return out;
  }

  /* ── 상세: 01 개요 — v6.8 탭별 전용 라벨(e.type) · 26px 슬로건 · 핵심 요약 · 한 줄 평 +
         보조 섹션은 탭별 아코디언(기본 펼침 · 클릭하면 접힘 — 접기 ▴ / 자세히 보기 ▾) ── */
  function overviewSectionHTML(e) {
    const tc = typeCopy(e);
    const lead = strOf(e.oneLineBio);
    const allLines = asList(e.summaryLines).map(strOf).filter(Boolean);
    /* v6.4.1 — 폴백 연사의 요약 첫 줄은 oneLineBio와 같은 문장이라 리드와 겹치지 않게 한 번만 보여준다 */
    const lines = lead ? allLines.filter((l) => l !== lead) : allLines;
    const topics = asList(e.topics).map((t) => (typeof t === 'string'
      ? { title: t.trim(), desc: '' }
      : { title: strOf(t && (t.title || t.name)), desc: strOf(t && (t.desc || t.description || t.subtitle)) })).filter((t) => t.title);
    const targets = asList(e.targetAudience).map((t) => (typeof t === 'string' ? t.trim() : strOf(t && (t.title || t.name)))).filter(Boolean);
    const profile = asList(e.profileSummary).map(strOf).filter(Boolean);
    const strengths = asList(e.strengths).map(strOf).filter(Boolean);
    const bioLines = v641BioSentences(e.bio);
    const books = asList(e.books).map((b) => (typeof b === 'string' ? { title: b.trim() } : {
      title: strOf(b && b.title), author: strOf(b && b.author), publisher: strOf(b && b.publisher), year: strOf(b && (b.year || b.published)),
    })).filter((b) => b.title);
    const reviews = asList(e.reviews).map((r) => (typeof r === 'string' ? { quote: r.trim(), source: '', url: '' } : {
      quote: strOf(r && r.quote), source: strOf(r && r.source), url: strOf(r && r.url),
    })).filter((r) => r.quote);
    /* v9.2 — 1차 배치 보강 필드(2026-12-25): 에디토리얼 소개(summary) · 주요 강연 주제(key_topics) · 추천 행사 유형(recommended_for).
       해당 필드가 있는 연사에게만 렌더링하고, 없으면 기존 화면 그대로. */
    const editorialParas = asList(e.editorial).map(strOf).filter(Boolean);
    const editorial = editorialParas.length ? editorialParas.join(' ') : strOf(e.summary);
    const topicDetails = asList(e.topic_details).map(strOf).filter(Boolean);
    const keyTopicItems = asList(e.key_topics).map(strOf).filter(Boolean).map((t, i) => {
      const hit = topics.filter((x) => x.title === t)[0];
      return { title: t, desc: topicDetails[i] || (hit ? hit.desc : '') };
    });
    const recFor = asList(e.recommended_for).map(strOf).filter(Boolean);
    const scenarios = asList(e.scenarios).map(strOf).filter(Boolean);
    const faqQ1 = strOf(e.faq_q1);
    if (!lead && !lines.length && !topics.length && !profile.length && !books.length && !reviews.length && !strengths.length && !bioLines.length && !editorial && !keyTopicItems.length && !recFor.length && !scenarios.length && !faqQ1) return '';

    const reviewSrc = (r) => (r.source ? (r.url
      ? '<a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.source) + ' <span class="ov-src-ext">↗</span></a>'
      : esc(r.source)) : '');

    /* v6.8.1 — 아코디언 기본 펼침 (<details open>) : 처음부터 모든 상세 섹션이 펼쳐지고, 클릭하면 접힘 */
    const accordion = (key, title, inner) =>
      '<details class="ov-acc" data-acc="' + key + '" open>' +
        '<summary class="ov-acc-sum">' +
          '<span class="ov-acc-title">' + title + '</span>' +
          '<span class="ov-acc-more"><span class="ov-acc-txt">자세히 보기</span> <i class="ov-acc-arrow" aria-hidden="true">▾</i></span>' +
        '</summary>' +
        '<div class="ov-acc-body">' + inner + '</div>' +
      '</details>';

    let h = '<section class="ov" aria-label="' + esc(tc.overviewLabel) + '">';
    h += '<div class="ov-head"><span class="ov-num">01</span><h3>' + esc(tc.overviewLabel) + '</h3></div>';

    /* ⓪ 한 줄 설명 — 26px/700/#fff 슬로건 */
    if (lead) {
      h += '<div class="ov-lead"><span class="ov-lead-kicker">' + esc(tc.leadLabel) + '</span><p class="ov-lead-text">' + esc(lead) + '</p></div>';
    }
    /* ⓪-2 1차 배치 보강 — 에디토리얼 소개(summary) · 주요 강연 주제(key_topics) · 추천 행사 유형(recommended_for) */
    if (editorial) {
      const edBody = editorialParas.length > 1
        ? editorialParas.map((x) => '<p class="ov-editorial-text">' + esc(x) + '</p>').join('')
        : '<p class="ov-editorial-text">' + esc(editorial) + '</p>';
      h += '<div class="ov-block ov-block--editorial"><h4 class="ov-label">에디토리얼 소개</h4>' + edBody + '</div>';
    }
    if (keyTopicItems.length || recFor.length) {
      let bento = '';
      if (keyTopicItems.length) {
        bento += '<div class="ov-card ov-card--keytopics"><h4 class="ov-label">주요 강연 주제</h4><ol class="ov-keytopics">' +
          keyTopicItems.map((t) => '<li><b class="ov-keytopic-title">' + esc(t.title) + '</b>' + (t.desc ? '<span class="ov-keytopic-desc">' + esc(t.desc) + '</span>' : '') + '</li>').join('') +
          '</ol></div>';
      }
      if (recFor.length) {
        bento += '<div class="ov-card ov-card--recfor"><h4 class="ov-label">추천 행사 유형</h4><ul class="ov-recfor">' +
          recFor.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div>';
      }
      h += '<div class="ov-bento ov-bento--editorial">' + bento + '</div>';
    }
    if (scenarios.length) {
      h += '<div class="ov-block"><h4 class="ov-label">섭외 시나리오</h4><ul class="ov-recfor">' +
        scenarios.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div>';
    }
    if (faqQ1) {
      const fq = [['어떤 행사에 가장 잘 맞나요?', faqQ1]];
      if (keyTopicItems.length) fq.push(['대표 강연 주제는 무엇인가요?', keyTopicItems.map((t) => t.title + (t.desc ? ' — ' + t.desc : '')).join(' / ')]);
      h += '<div class="ov-block"><h4 class="ov-label">자주 묻는 질문</h4><dl class="ov-recfor">' +
        fq.map((x) => '<dt><b>Q. ' + esc(x[0]) + '</b></dt><dd style="margin:0 0 8px;color:#aab">A. ' + esc(x[1]) + '</dd>').join('') + '</dl></div>';
    }
    /* ① 핵심 요약 — 3줄 (폴백 연사는 리드와 겹치지 않게 남은 줄 수만큼 라벨). 보강 연사는 에디토리얼 소개로 대체 */
    if (lines.length && !editorial) {
      h += '<div class="ov-block ov-block--summary"><h4 class="ov-label">' + lines.length + '줄 핵심 요약</h4><ol class="ov-lines">' +
        lines.map((l) => '<li><span>' + esc(l) + '</span></li>').join('') + '</ol></div>';
    }
    /* ② 섭외 한 줄 평 — 실제 공개 후기 2~3개 */
    if (reviews.length) {
      const n = reviews.length;
      if (n === 1) {
        const r0 = reviews[0];
        h += '<figure class="ov-card ov-review-feature">' +
          '<figcaption class="ov-review-kicker"><span>' + esc(tc.reviewKicker) + '</span><em>실제 공개 후기 · 출처 링크</em></figcaption>' +
          '<blockquote>“' + esc(r0.quote) + '”</blockquote>' +
          (r0.source ? '<cite class="ov-review-from">— ' + reviewSrc(r0) + '</cite>' : '') +
        '</figure>';
      } else {
        h += '<figure class="ov-card ov-review-feature ov-review-feature--grid">' +
          '<figcaption class="ov-review-kicker"><span>' + esc(tc.reviewKicker) + '</span><em>실제 공개 후기 ' + n + ' · 출처 링크</em></figcaption>' +
          '<div class="ov-review-grid" data-cols="' + n + '">' +
            reviews.map((r) => '<div class="ov-review-item">' +
              '<blockquote>' + esc(r.quote) + '</blockquote>' +
              (r.source ? '<cite class="ov-review-from">— ' + reviewSrc(r) + '</cite>' : '') +
            '</div>').join('') +
          '</div>' +
        '</figure>';
      }
    }

    /* ③ 보조 섹션 — 탭별 아코디언 제목(e.type) · 기본 펼침(v6.8.1) */
    const profileDL = () => '<dl class="ov-profile">' + profile.map((row) => {
      const idx = row.indexOf(' — ');
      const label = idx > 0 ? row.slice(0, idx) : '';
      const val = idx > 0 ? row.slice(idx + 3) : row;
      return '<div class="ov-row"><dt>' + esc(label) + '</dt><dd>' + esc(val) + '</dd></div>';
    }).join('') + '</dl>';
    const booksUL = () => '<ul class="ov-books">' + books.map((b) => {
      const meta = [b.author, b.publisher, b.year].filter(Boolean).join(' · ');
      return '<li><b>' + esc(b.title) + '</b>' + (meta ? '<span>' + esc(meta) + '</span>' : '') + '</li>';
    }).join('') + '</ul>';
    const strengthsUL = (label) => (label ? '<h5 class="ov-acc-sub">' + esc(label) + '</h5>' : '') + '<ul class="ov-strengths">' + strengths.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ul>';

    (tc.accordions || TYPE_COPY.speaker.accordions).forEach((a) => {
      if (a.key === 'bio') {
        if (!bioLines.length && !(a.strengthsLabel && strengths.length)) return;
        let inner = bioLines.length ? '<div class="ov-bio">' + bioLines.map((s) => '<p>' + esc(s) + '</p>').join('') + '</div>' : '';
        if (a.strengthsLabel && strengths.length) inner += strengthsUL(a.strengthsLabel);
        h += accordion('bio', esc(a.title), inner);
      } else if (a.key === 'topics') {
        if (!topics.length || keyTopicItems.length) return;
        h += accordion('topics', esc(a.title), '<ul class="ov-topics ov-topics--titled">' +
          topics.map((t) => '<li><b class="ov-topic-title">' + esc(t.title) + '</b>' + (t.desc ? '<span class="ov-topic-desc">' + esc(t.desc) + '</span>' : '') + '</li>').join('') + '</ul>');
      } else if (a.key === 'targets') {
        /* 보강 연사는 추천 행사 유형(recommended_for)을 위 벤토에 이미 노출 — 이 아코디언에는 강점만 남긴다 */
        const showTargets = targets.length && !recFor.length;
        const accTitle = (!showTargets && a.strengthsLabel) ? a.strengthsLabel : a.title;
        let inner = '';
        if (showTargets) inner += '<ul class="ov-targets">' + targets.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul>';
        if (a.strengthsLabel && strengths.length) inner += strengthsUL(accTitle === a.strengthsLabel ? '' : a.strengthsLabel);
        if (!inner) return;
        h += accordion('targets', esc(accTitle), inner);
      } else if (a.key === 'profile') {
        let inner = '';
        if (profile.length) inner += profileDL();
        if (a.books && books.length) inner += '<h5 class="ov-acc-sub">주요 저서</h5>' + booksUL();
        if (!inner) return;
        h += accordion('profile', esc(a.title), inner);
      } else if (a.key === 'books') {
        if (!books.length) return;
        h += accordion('books', esc(a.title), booksUL());
      }
    });

    /* ⑥ 소개 PDF 저장 — 01 개요 하단 다운로드 바 (탭별 라벨) */
    h += '<button type="button" class="ov-pdf-bar" data-act="print" aria-label="' + esc(tc.pdfLabel) + ' — A4 1장 요약 인쇄 또는 PDF 저장">' +
      '<span class="ov-pdf-copy"><b>' + esc(tc.pdfLabel) + '</b><span>A4 1장 요약 · 바로 인쇄/저장</span></span>' +
      '<span class="ov-pdf-ico" aria-hidden="true">↓</span>' +
    '</button>';

    return h + '</section>';
  }

  /* ── 상세: 매거진 섹션 (확장 스키마 필드는 값이 있을 때만 렌더) ────────── */
  function magazineHTML(e, startNo) {
    const parts = [];
    let n = (Number(startNo) || 2) - 1;   /* v6.2: 01 연사 개요에 이어 02부터 — 번호 중복 버그 수정 */
    /* v6.8.1 — 02 이후 섹션도 아코디언 기본 펼침(open) · 클릭하면 접힘(접기 ▴ / 자세히 보기 ▾) */
    const more = '<span class="ov-acc-more"><span class="ov-acc-txt">자세히 보기</span> <i class="ov-acc-arrow" aria-hidden="true">▾</i></span>';
    const sec = (title, body, extraClass, countText) => {
      n += 1;
      parts.push('<details class="mag-sec mag-acc' + (extraClass ? ' ' + extraClass : '') + '" open>' +
        '<summary class="mag-head"><span class="mag-num">' + String(n).padStart(2, '0') + '</span><h3>' + esc(title) + '</h3>' +
        (countText ? '<span class="mag-count">' + countText + '</span>' : '') + more + '</summary>' +
        '<div class="mag-body">' + body + '</div></details>');
    };

    {
      const tc = typeCopy(e);
      const vids = e.videos || [];
      if (vids.length) {
        n += 1;
        /* v6.8 — 탭별 제목(전체 강연 / 대표 무대·영상 / 대표 진행 영상 …) · 빈 메타 조각은 구분점과 함께 생략 */
        const vmeta = [];
        const ser = seriesSummary(vids);
        if (ser) vmeta.push('<span>시리즈</span> ' + esc(ser));
        if (strOf(e.runtimeText)) vmeta.push('<span>총 재생시간</span> ' + esc(e.runtimeText));
        vmeta.push('<span>YouTube에서 새 창으로 열립니다</span>');
        parts.push('<details class="mag-sec mag-sec--videos mag-acc" open>' +
          '<summary class="mag-head"><span class="mag-num">' + String(n).padStart(2, '0') + '</span><h3>' + esc(tc.videoTitle) + '</h3><span class="mag-count">' + vids.length + '편</span>' + more + '</summary>' +
          '<div class="mag-body">' +
          '<p class="mag-vmeta">' + vmeta.join('<span class="dot">·</span>') + '</p>' +
          '<div class="video-list">' + vids.map(vrowHTML).join('') + '</div></div></details>');
      }
    }

    const acts = asList(e.activities).map((a) => (typeof a === 'string' ? { title: a.trim() } : { title: strOf(a && (a.title || a.label || a.name)), source: strOf(a && (a.source || a.org || a.media)), date: strOf(a && (a.date || a.year || a.period)), desc: strOf(a && (a.description || a.desc)), url: strOf(a && a.url) })).filter((a) => a.title);
    if (acts.length) {
      sec('외부 활동 · 미디어', '<ul class="mag-acts">' + acts.map((a) => {
        const meta = [a.source, a.date].filter(Boolean).join(' · ');
        const inner = '<span class="act-main"><b>' + esc(a.title) + '</b>' + (a.desc ? '<span>' + esc(a.desc) + '</span>' : '') + '</span>' + (meta ? '<em>' + esc(meta) + '</em>' : '') + (a.url ? '<span class="act-ext">' + EXT + '</span>' : '');
        return '<li>' + (a.url ? '<a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + inner + '</a>' : '<span class="act-row">' + inner + '</span>') + '</li>';
      }).join('') + '</ul>');
    }

    const extra = asList(e.extraVideos).map((v) => (typeof v === 'string' ? { title: '', url: v.trim() } : { title: strOf(v && v.title), url: strOf(v && v.url), source: strOf(v && v.source), durationText: strOf(v && v.durationText), thumb: strOf(v && v.thumb) })).filter((v) => v.url);
    if (extra.length) {
      sec('추가 영상', '<div class="video-list">' + extra.map((v) =>
        '<a class="vrow" href="' + esc(v.url) + '" target="_blank" rel="noopener">' +
          (v.thumb ? '<span class="vthumb"><img src="' + esc(v.thumb) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'"></span>' : '<span class="vthumb vthumb--none"></span>') +
          '<span class="vmain"><span class="vtitle">' + esc(v.title || v.url) + '</span><span class="vmeta">' + esc([v.source, v.durationText].filter(Boolean).join(' · ')) + '</span></span>' +
          '<span class="vext">YouTube ↗</span>' +
        '</a>').join('') + '</div>', null, extra.length + '편');
    }

    return parts.join('');
  }

  function typeCatLine(e) {
    if (e.type === 'speaker') {
      const cats = (e.categories || []).map((c) => CAT_LABEL[c]).filter(Boolean);
      return cats.concat(cleanTags(e).slice(0, 3)).filter((v, i, a) => a.indexOf(v) === i).join(' · ');
    }
    const parts = [];
    if (strOf(e.tabCategory)) parts.push(strOf(e.tabCategory));
    asList(e.tabKeywords).forEach((k) => { const s = strOf(k); if (s && parts.indexOf(s) === -1) parts.push(s); });
    const tabDef = (ENTRY_TYPES || []).find((x) => x.type === e.type);
    if (tabDef && tabDef.label && parts.indexOf(tabDef.label) === -1) parts.push(tabDef.label);
    return parts.slice(0, 4).join(' · ');
  }

  /* ── 인쇄용 보고 프로필 (A4 1장, @media print 에서만 보임 · v6.8 탭별 라벨) ─────── */
  function printSheetHTML(e) {
    const tc = typeCopy(e);
    const ext = isExternal(e);
    const catLine = typeCatLine(e);
    const lines = asList(e.summaryLines).map(strOf).filter(Boolean).filter((l) => l !== strOf(e.oneLineBio));
    const topics = asList(e.topics).map((t) => (typeof t === 'string' ? t.trim() : strOf(t && (t.title || t.name)))).filter(Boolean);
    const profile = asList(e.profileSummary).map(strOf).filter(Boolean);
    const strengths = asList(e.strengths).map(strOf).filter(Boolean);
    const keywords = asList(e.keywords).map(strOf).filter((k) => k && !isSlugKeyword(k));
    const books = asList(e.books).map((b) => (typeof b === 'string' ? b.trim() : [strOf(b && b.title), strOf(b && (b.year || b.published))].filter(Boolean).join(' '))).filter(Boolean);
    const top = (e.topVideos || []).slice(0, 3);
    const bioLine = strOf(e.oneLineBio);
    const srcFoot = isIndexed(e)
      ? '언론 보도·수상 기록·기관 공개 자료에서 확인한 공개 프로필'
      : ext
      ? '공개 YouTube에서 확인한 외부 인물의 대표 영상 제목·직링크·조회수와 공개 프로필'
      : '그랜드마스터클래스·그랜드머니클래스(부자수업)·마이크임팩트 유튜브(@micimpacttv) 공개 영상 기록과 웹 검증 자료';

    return '<div class="print-sheet" aria-hidden="true">' +
      '<div class="ps-top">' +
        '<span class="ps-brand"><img class="ps-logo" src="assets/micimpact_logo_black.png" alt="micimpact"><i>마이크임팩트</i></span>' +
        '<span class="ps-kind">' + esc(tc.printKind) + '</span>' +
      '</div>' +
      '<div class="ps-title"><p class="ps-cats">' + esc(catLine) + '</p><h1>' + esc(e.name) + '</h1>' +
        (bioLine ? '<p class="ps-oneline">' + esc(bioLine) + '</p>' : '') + '</div>' +
      '<div class="ps-stats">' +
        '<div><span>' + esc(tc.printVideoStat) + '</span><b>' + (e.videoCount ? e.videoCount + '편' : '예정') + '</b></div>' +
        '<div><span>총 재생시간</span><b>' + (strOf(e.runtimeText) ? esc(e.runtimeText) : '—') + '</b></div>' +
        '<div><span>누적 조회수</span><b>' + (e.viewsSum ? fmtViews(e.viewsSum) : '—') + '</b></div>' +
        '<div><span>' + esc(tc.printLatest) + '</span><b>' + (e.latestDate ? esc(fmtDate(e.latestDate)) : '—') + '</b></div>' +
      '</div>' +
      (lines.length ? '<div class="ps-block"><h2>' + lines.length + '줄 핵심 요약</h2><ol class="ps-lines">' + lines.map((l) => '<li><span>' + esc(l) + '</span></li>').join('') + '</ol></div>' : '') +
      (topics.length ? '<div class="ps-block"><h2>' + esc(tc.printTopics) + '</h2><p class="ps-inline">' + esc(topics.join(' · ')) + '</p></div>' : '') +
      ((profile.length || books.length) ? '<div class="ps-block"><h2>' + esc(tc.printProfile) + '</h2>' +
        (profile.length ? '<p class="ps-inline">' + esc(profile.join('  ·  ')) + '</p>' : '') +
        (books.length ? '<p class="ps-inline"><b>주요 저서</b> — ' + esc(books.join(' · ')) + '</p>' : '') + '</div>' : '') +
      (top.length ? '<div class="ps-block"><h2>' + esc(tc.printTop) + '</h2><ol class="ps-videos">' + top.map((v) => '<li><b>' + esc(v.title) + '</b><span>' + esc([v.series, v.durationText || fmtRuntime(v.durationSeconds), '조회 ' + fmtViews(v.views)].filter(Boolean).join(' · ')) + '</span></li>').join('') + '</ol></div>' : '') +
      (strengths.length ? '<div class="ps-block"><h2>' + esc(tc.printStrengths) + '</h2><ul class="ps-bullets">' + strengths.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ul></div>' : '') +
      (keywords.length ? '<div class="ps-block"><h2>핵심 키워드</h2><p class="ps-inline">' + esc(keywords.join(' · ')) + '</p></div>' : '') +
      '<div class="ps-contact">' +
        '<div><span>' + esc(tc.printContact) + '</span><b>' + esc(CFG.contactPhone) + '</b></div>' +
        '<div><span>이메일</span><b>' + esc(CFG.contactEmail) + '</b></div>' +
      '</div>' +
      '<p class="ps-foot">출처 — ' + srcFoot + '(2026-12-23 기준). 제목·조회수·재생시간·게시일은 공개 기록만 사용했으며 일부 조회수·게시일은 추정치를 포함합니다.</p>' +
    '</div>';
  }

  /* ── 상세 모달 ──────────────────────────────────────────────────────── */
  function modalHTML(e) {
    const tc = typeCopy(e);
    const ext = isExternal(e);
    const play = playInfo(e);
    const catLine = typeCatLine(e);
    const top0 = (e.topVideos || [])[0];
    const hasVideo = !!(e.topVideoId && top0);
    const sch = e.gmc2027Schedule || null;
    const vidLabel = tc.figureLabel;

    const vid = encodeURIComponent(e.topVideoId || '');
    const figureHTML = hasVideo
      ? '<figure class="modal-figure modal-figure--hero">' +
          '<a class="modal-figure-link" href="' + esc(top0.url) + '" target="_blank" rel="noopener" aria-label="' + esc(e.name) + ' ' + vidLabel + '을 유튜브에서 새 창으로 보기">' +
            '<img class="modal-hero-img" data-ytid="' + vid + '" src="https://i.ytimg.com/vi/' + vid + '/maxresdefault.jpg" alt="' + esc(e.name) + ' ' + vidLabel + ' 영상 썸네일" decoding="async" onerror="if(this.dataset.fb===\'1\'){this.onerror=null;this.src=\'https://i.ytimg.com/vi/' + vid + '/hqdefault.jpg\';}else{this.dataset.fb=\'1\';this.src=\'https://i.ytimg.com/vi/' + vid + '/sddefault.jpg\';}">' +
            '<span class="mfl-play" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24"><path d="M8 5.2v13.6L19.4 12 8 5.2z" fill="currentColor"/></svg></span>' +
            '<span class="mfl-tag">YouTube에서 보기 <span class="act-arw">↗</span></span>' +
          '</a>' +
          (top0 ? '<figcaption><span>' + vidLabel + '</span><a class="fig-title" href="' + esc(top0.url) + '" target="_blank" rel="noopener">' + esc(top0.title) + ' <span class="act-arw">↗</span></a></figcaption>' : '') +
        '</figure>'
      : '<figure class="modal-figure modal-figure--hero">' +
          '<div class="modal-figure--soon">' +
            '<span class="soon-mark" aria-hidden="true">' + (e.gmc2027Appearance ? 'GMC 2027' : 'MICIMPACT') + '</span>' +
            '<span class="soon-kicker">' + (e.gmc2027Appearance ? 'GMC 2027 · 근본의 귀환' : (isIndexed(e) ? esc(typeLabel(e)) : 'MICIMPACT SPEAKER')) + '</span>' +
            '<span class="soon-title">' + esc(e.name) + '</span>' +
            '<span class="soon-meta">' + esc(scheduleLine(e) || (isIndexed(e) ? strOf(e.tabCategory) : '강연 영상 준비 중')) + '</span>' +
          '</div>' +
          (strOf(e.oneLineBio) ? '<figcaption><span>' + (isIndexed(e) ? '소개' : '출연 정보') + '</span>' + esc(strOf(e.oneLineBio)) + '</figcaption>' : '') +
        '</figure>';

    const alertCard = CFG.alertFormUrl
      ? '<a class="act-card" href="' + esc(CFG.alertFormUrl) + '" target="_blank" rel="noopener">' +
          '<span class="act-card-title"><span>' + esc(tc.alertLabel) + '</span><span class="act-arw">+</span></span>' +
          '<span class="act-card-sub">' + esc(tc.alertSub) + '</span></a>'
      : '<button type="button" class="act-card" data-act="alert" data-name="' + esc(e.name) + '">' +
          '<span class="act-card-title"><span>' + esc(tc.alertLabel) + '</span><span class="act-arw">+</span></span>' +
          '<span class="act-card-sub">' + esc(tc.alertSub) + '</span></button>';

    /* v6.7 — 액션: 섭외 문의(1탭 위저드) + 대표 영상 보기 · GMC 2027 참여하기 · 강연 소식 받기 (YouTube 직링크 행 제거) */
    const playCardHTML = (isIndexed(e) && strOf(e.sourceUrl)) ? '<a class="act-card" href="' + esc(e.sourceUrl) + '" target="_blank" rel="noopener">' +
          '<span class="act-card-title"><span>출처 보기</span><span class="act-arw">↗</span></span>' +
          '<span class="act-card-sub">프로필을 확인한 공개 자료</span></a>'
      : '<a class="act-card" href="' + esc(hasVideo && top0 ? top0.url : play.url) + '" target="_blank" rel="noopener">' +
          '<span class="act-card-title"><span>대표 영상 보기</span><span class="act-arw">↗</span></span>' +
          '<span class="act-card-sub">' + (hasVideo ? 'YouTube에서 새 창으로' : esc(play.site) + '에서 이어 보기') + '</span></a>';

    const actionsHTML =
      '<div class="act-stack">' +
        (e.noBooking ? '' : '<button type="button" class="act-primary" data-act="wizard" data-name="' + esc(e.name) + '" data-id="' + esc(e.id) + '">' +
          '<span class="act-primary-main"><span>섭외 문의</span><span class="act-arw">→</span></span>' +
          '<span class="act-primary-sub">' + esc(tc.ctaSub) + '</span>' +
        '</button>') +
        '<div class="act-grid">' +
          playCardHTML +
          '<a class="act-card" href="' + esc(CFG.gmc2027Url) + '" target="_blank" rel="noopener">' +
            '<span class="act-card-title"><span>GMC 2027 참여하기</span><span class="act-arw">↗</span></span>' +
            '<span class="act-card-sub">그랜드마스터 클럽 2027 · 매주 수요일 50주</span></a>' +
          alertCard +
        '</div>' +
      '</div>';

    const noteHTML = isIndexed(e)
      ? '출처 — 언론 보도·수상 기록·기관 공개 자료에서 확인한 프로필(2026-12-26 기준). 직함과 소속은 자료에 적힌 시점 기준이며, 확인되지 않은 경력·출연료·후기는 표기하지 않습니다.'
      : ext
      ? '출처 — 공개 YouTube 검색에서 확인한 외부 인물의 대표 영상 제목·직링크·조회수와 공개 프로필(2026-12-23 기준 · 영상 파일 저장·재업로드 없음). 출처 계층: ' + esc(TIER_LABEL.external_public_curation) + ' — ' + esc(TIER_DESC.external_public_curation) + '. 확인되지 않은 경력·출연료·후기는 표기하지 않습니다.'
      : '출처 — 그랜드마스터클래스·그랜드머니클래스(부자수업)·마이크임팩트 유튜브(@micimpacttv) 공개 영상과 웹에서 확인된 공개 자료(2026-12-23 기준). 출처 계층: ' + esc(TIER_LABEL[e.sourceTier] || TIER_LABEL.official_archive) + ' — ' + esc(TIER_DESC[e.sourceTier] || TIER_DESC.official_archive) + '. 제목·조회수·재생시간·게시일은 공개 기록만 사용했으며, 확인되지 않은 경력·출연료·후기는 표기하지 않습니다. 조회수와 게시일 일부는 추정치를 포함합니다.';

    return '' +
      '<div class="modal" role="presentation">' +
        '<div class="modal-backdrop" data-close></div>' +
        '<div class="modal-panel" role="dialog" aria-modal="true" aria-labelledby="modal-name" tabindex="-1">' +
          '<div class="modal-topbar">' +
            '<span class="modal-kicker">' + esc(tc.detailLabel) + ' <span class="modal-kicker-sep">—</span> ' + esc(strOf(e.tabCategory) || categoryLabel(e)) + '</span>' +
            '<button type="button" class="modal-close" aria-label="닫기" data-close>' +
              '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>' +
            '</button>' +
          '</div>' +
          '<div class="modal-scroll">' +
            figureHTML +
            '<div class="modal-head">' +
              '<div class="modal-info">' +
                '<p class="modal-cats">' + (ext ? '' : tierBadge(e)) + '<span class="modal-cats-text">' + esc(catLine || categoryLabel(e)) + '</span></p>' +
                '<h2 class="modal-name" id="modal-name">' + esc(e.name) + '</h2>' +
                (strOf(e.oneLineBio) ? '<p class="modal-bio">' + esc(strOf(e.oneLineBio)) + '</p>' : '') +
                keywordCloudHTML(e) +
              '</div>' +
              '<div class="modal-actions">' + actionsHTML + '</div>' +
            '</div>' +
            overviewSectionHTML(e) +
            magazineHTML(e, 2) +
            '<p class="modal-note">' + noteHTML + '</p>' +
          '</div>' +
          printSheetHTML(e) +
        '</div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------ */
  /* 8. AI 대화형 스레드 — 질문 → 즉답 브리핑                              */
  /* ------------------------------------------------------------------ */
  function pickReason(e) {
    const parts = [];
    if (e.videoCount) parts.push('본편 ' + e.videoCount + '편');
    if (e.latestDate) parts.push('최신 ' + fmtDate(e.latestDate));
    if (e.viewsSum) parts.push('누적 조회 ' + fmtViews(e.viewsSum));
    if (asList(e.books).length) parts.push('저서 ' + asList(e.books).length + '권');
    if (asList(e.reviews).length) parts.push('실제 후기');
    if (e.gmc2027Appearance) {
      const day = e.gmc2027Schedule && e.gmc2027Schedule.day ? ' (' + String(e.gmc2027Schedule.day).split(' · ')[0] + ')' : '';
      parts.push('GMC 2027 출연 확정' + day);
    }
    return parts.join(' · ');
  }
  function isRecentYear(dateStr, days) {
    if (!dateStr) return false;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr));
    if (!m) return false;
    const d = Math.floor((REF_DATE_MS - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86400000);
    return d >= 0 && d <= days;
  }

  function buildFollowups(parsed, summary) {
    const out = [];
    const rel = (summary.related || []).map((x) => x.term).filter((t) => parsed.matchTokens.indexOf(t) === -1);
    const cat = summary.topCats[0];
    if (rel.length) {
      out.push('‘' + dispWord(rel[0]) + '’ 관련 강연이 많은 연사는?');
      if (rel.length > 1) out.push('‘' + dispWord(rel[0]) + '’·‘' + dispWord(rel[1]) + '’을 함께 다루는 연사는?');
    }
    if (cat) out.push(cat.label + ' 분야에서 섭외 추천순 상위는?');
    const fallback = ['리더십', '뇌과학', '부자', '심리', 'AI', '글쓰기'];
    for (const v of fallback) {
      if (out.length >= 3) break;
      out.push('‘' + v + '’ 관련 강연자 추천해 줘');
    }
    return Array.from(new Set(out)).slice(0, 3);
  }

  function buildChatTurn(q) {
    const match = matchAll(q, 'all');
    const parsed = match.parsed;
    const summary = buildSummary(match, 'all');
    const hasQuery = match.hasQuery;

    if (!hasQuery) {
      const followups = EXAMPLE_QUESTIONS.slice(0, 3);
      const html = '' +
        '<article class="turn">' +
          '<div class="turn-q"><span class="turn-q-label">질문</span><p class="turn-q-text">' + esc(q) + '</p>' +
            '<span class="turn-q-actions"><button type="button" class="turn-reset" data-act="reset">초기화 · 새 검색</button></span></div>' +
          '<div class="turn-a">' +
            '<div class="turn-a-head"><span class="turn-ai-mark">MICIMPACT AI</span><span class="turn-a-meta">내부 공개 강연 ' + ((DATA && DATA.meta && DATA.meta.stats && DATA.meta.stats.videoCount) || 566) + '편 + 외부 공개 큐레이션 · ' + SPEAKERS.length + '명 즉답 매칭</span></div>' +
            '<p class="turn-lead">질문에서 강연 주제 키워드를 찾지 못했습니다.</p>' +
            '<p class="turn-lead-sub">주제·분야·저자·대상처럼 구체적인 말을 넣어 다시 물어보세요.</p>' +
            followupHTML(followups) +
          '</div>' +
        '</article>';
      return { q, n: 0, m: 0, html };
    }

    /* v6.4 — 추천 연사 TOP 10: 관련도 × 인기(로그 조회수·검증 저서·실제 후기·GMC 2027) 순 */
    const ranked = recoRanking(match.results);
    const picks = ranked.slice(0, RECO_LIMIT);
    const n = match.results.length, m = match.matchedVideoCount;

    /* v6.1 — 브리핑 첫 문장 2단 계층: 메인 결론(큰 한 줄) + 매칭 수치(작은 보조 한 줄) */
    let leadMain, leadSub;
    if (n === 0) {
      leadMain = "‘" + esc(q) + "’에 맞는 연사를 찾지 못했습니다.";
      leadSub = "공개 기록 0명 · 본편 강연 0편 매칭 — 다른 주제어로 다시 물어보세요.";
    } else {
      const topic = summary.tokenChips.slice(0, 4).map((c) => c.text).join('·');
      const topicText = topic ? "‘" + esc(topic) + "’" : '이 질문';
      if (n === 1 && match.results[0].nameHit) {
        leadMain = "‘" + esc(match.results[0].entry.name) + "’ 연사를 찾았습니다.";
      } else if (parsed.intents.books) {
        leadMain = topicText + " 저서가 있는 연사 " + picks.length + "명을 먼저 골랐습니다.";
      } else {
        leadMain = topicText + "에 맞는 연사 " + picks.length + "명을 먼저 골랐습니다.";
      }
      leadSub = "공개 기록 " + n + "명 · 본편 강연 " + m + "편 매칭";
    }

    /* v6.7 — 01~10 텍스트 디렉터리 목록 삭제 · 결론 헤드라인 + 짧은 부제 + 이유 칩 3개 */
    const reasonChipsHTML = picks.length
      ? '<div class="turn-chips" aria-label="추천 기준">' +
          '<span class="turn-chip">관련도 × 인기</span>' +
          '<span class="turn-chip">내부 아카이브 + 외부 공개</span>' +
          '<span class="turn-chip">0.1초 즉답</span>' +
        '</div>'
      : '';

    let picksHTML = '';
    if (picks.length) {
      picksHTML = '<div class="turn-picks">' +
        '<div class="turn-picks-head"><h3>추천 연사 TOP ' + picks.length + '</h3><span>관련도 × 인기 순</span></div>' +
        '<div class="grid turn-grid">' + picks.map((r, i) => cardHTML(r, { rank: i + 1, i: i })).join('') + '</div>' +
      '</div>';
    }

    const followups = buildFollowups(parsed, summary);

    const html = '' +
      '<article class="turn">' +
        '<div class="turn-q">' +
          '<span class="turn-q-label">질문</span>' +
          '<p class="turn-q-text">' + esc(q) + '</p>' +
          '<span class="turn-q-actions"><button type="button" class="turn-reset" data-act="reset">초기화 · 새 검색</button></span>' +
        '</div>' +
        '<div class="turn-a">' +
          '<div class="turn-a-head"><span class="turn-ai-mark">MICIMPACT AI</span><span class="turn-a-meta">내부 공개 강연 ' + ((DATA && DATA.meta && DATA.meta.stats && DATA.meta.stats.videoCount) || 566) + '편 + 외부 공개 큐레이션 · ' + SPEAKERS.length + '명</span></div>' +
          '<p class="turn-lead">' + leadMain + '</p>' +
          '<p class="turn-lead-sub">' + leadSub + '</p>' +
          reasonChipsHTML +
          picksHTML +
          followupHTML(followups, n === 0) +
        '</div>' +
      '</article>';

    return { q, n, m, html };
  }

  function followupHTML(followups, isFallback) {
    if (!followups || !followups.length) return '';
    return '<div class="turn-follow">' +
      '<span class="turn-follow-label">' + (isFallback ? '이렇게 물어보세요' : '이어서 물어보기') + '</span>' +
      '<div class="follow-chips">' + followups.map((f) => '<button type="button" class="follow-chip" data-followup="' + esc(f) + '">' + esc(f) + '</button>').join('') + '</div>' +
    '</div>';
  }

  function renderThread() {
    const th = state.thread;
    if (!th.length) {
      els.chatThread.hidden = true;
      els.chatThread.innerHTML = '';
      return;
    }
    const parts = [];
    for (let i = 0; i < th.length - 1; i++) {
      const t = th[i];
      parts.push('<article class="turn turn--past">' +
        '<div class="turn-q">' +
          '<span class="turn-q-label">질문 ' + String(i + 1).padStart(2, '0') + '</span>' +
          '<p class="turn-q-text">' + esc(t.q) + '</p>' +
          '<span class="turn-q-meta">강연자 ' + t.n + '명 · 강연 ' + t.m + '편</span>' +
          '<button type="button" class="turn-reopen" data-turn-reopen="' + i + '">다시 보기</button>' +
        '</div>' +
      '</article>');
    }
    parts.push(th[th.length - 1].html);
    els.chatThread.innerHTML = parts.join('');
    els.chatThread.hidden = false;
  }

  /* ------------------------------------------------------------------ */
  /* 9. 렌더링                                                           */
  /* ------------------------------------------------------------------ */
  function renderTabs() {
    els.tabbar.innerHTML = ENTRY_TYPES.map((t) => {
      const isActive = t.type === state.tab;
      const badge = t.status === 'active'
        ? '<span class="tab-count">' + t.count + '</span>'
        : '<span class="tab-soon">예정</span>';
      return '<button type="button" class="tab" role="tab" data-tab="' + esc(t.type) + '" aria-selected="' + (isActive ? 'true' : 'false') + '">' + esc(t.label) + badge + '</button>';
    }).join('');
  }

  function renderPromptChips() {
    els.promptRow.innerHTML = EXAMPLE_QUESTIONS.map((q) =>
      '<button type="button" class="prompt-chip' + (state.query === q ? ' is-active' : '') + '" data-q="' + esc(q) + '">' + esc(q) + '</button>'
    ).join('');
  }

  /* v6.6 — 현재 탭의 하위 분류 목록 [{id,label}] — 강연자는 기존 9분야(categories), 나머지 탭은 tabCategory */
  function tabCatDefs(tab) {
    if (tab === 'speaker') return CATS.map((c) => ({ id: c.id, label: c.label }));
    return (TAB_CATS[tab] || []).map((lb) => ({ id: lb, label: lb }));
  }
  function catLabelOf(cat) {
    return CAT_LABEL[cat] || (TAB_CATS[state.tab] && TAB_CATS[state.tab].indexOf(cat) !== -1 ? cat : cat);
  }
  function inTabCategory(e, cat) {
    if (cat === 'all') return true;
    if (state.tab === 'speaker') return (e.categories || []).indexOf(cat) !== -1;
    return e.tabCategory === cat;
  }

  function renderCatChips() {
    /* v6.5 — 현재 탭의 인원만 센다 (탭별 분포가 다르므로 0명 분류는 숨김)
       v6.6 — 탭 전용 하위 분류: 강연자=기존 9분야 · 전문가/크리에이터/MC/가수/스포츠=tabCategory */
    const pool = SPEAKERS.filter((e) => e.type === state.tab);
    const total = pool.length;
    const items = [{ id: 'all', label: '전체', count: total }].concat(
      tabCatDefs(state.tab)
        .map((c) => ({ id: c.id, label: c.label, count: pool.filter((e) => inTabCategory(e, c.id)).length }))
        .filter((c) => c.count > 0)
    );
    els.catChips.innerHTML = items.map((c) => {
      const active = state.category === c.id;
      return '<button type="button" role="tab" class="chip" aria-selected="' + (active ? 'true' : 'false') + '" data-cat="' + esc(c.id) + '">' + esc(c.label) + '<b>' + c.count + '</b></button>';
    }).join('');
  }

  /* v6.6 — 탭별 핵심 키워드 인덱스
     · 강연자: 기존 meta.keywordIndex(24개 — 내부 공연 아카이브 실제 데이터) 그대로
     · 나머지 5탭: 그 탭 인원의 tabKeywords(인물별 실제 장르·경력 키워드)를 세어 상위 12~16개 */
  function tabKeywordIndex(tab) {
    if (tab === 'speaker') return (DATA.meta && DATA.meta.keywordIndex) || [];
    if (TAB_KW_CACHE[tab]) return TAB_KW_CACHE[tab];
    const pool = SPEAKERS.filter((e) => e.type === tab);
    const counts = new Map();
    const first = Object.create(null);
    pool.forEach((e, i) => {
      Array.from(new Set(e.tabKeywords || [])).forEach((k) => {
        if (!k) return;
        counts.set(k, (counts.get(k) || 0) + 1);
        if (first[k] === undefined) first[k] = i;
      });
    });
    const prio = {};
    (TAB_KW_ORDER[tab] || []).forEach((k, i) => { prio[k] = i; });
    const lim = TAB_KW_LIMIT_BY_TAB[tab] || TAB_KW_LIMIT;
    const list = Array.from(counts.keys())
      .sort((a, b) => (counts.get(b) - counts.get(a)) || ((prio[a] === undefined ? 999 : prio[a]) - (prio[b] === undefined ? 999 : prio[b])) || (first[a] - first[b]) || a.localeCompare(b, 'ko'))
      .slice(0, lim)
      .map((k) => ({ term: k, label: k, count: counts.get(k) }));
    TAB_KW_CACHE[tab] = list;
    return list;
  }

  function renderKwChips() {
    const list = tabKeywordIndex(state.tab);
    els.kwChips.innerHTML = list.map((k) => {
      const active = state.keyword === k.term;
      return '<button type="button" class="kw-chip" data-kw="' + esc(k.term) + '" aria-pressed="' + (active ? 'true' : 'false') + '" title="‘' + esc(k.label) + '’ 키워드로 바로 필터링">' + esc(k.label) + '</button>';
    }).join('');
  }

  function renderSort() {
    if (!SORTS.some((s) => s.id === state.sort)) state.sort = 'recommended';
    els.sort.innerHTML = '<span class="sort-label">정렬</span>' + SORTS.map((s) =>
      '<button type="button" class="sort-btn" data-sort="' + s.id + '" aria-pressed="' + (state.sort === s.id ? 'true' : 'false') + '">' + esc(s.label) + '</button>'
    ).join('');
  }

  function emptyHTML() {
    const q = state.query;
    const sugg = ['AI', '부자', '뇌과학', '리더십', '글쓰기', '건강'];
    return '<div class="e-serif">No match.</div>' +
      '<h3>' + (q ? '‘' + esc(q) + '’에 맞는 강연자를 찾지 못했어요.' : '조건에 맞는 강연자가 없어요.') + '</h3>' +
      '<p>키워드를 바꾸거나 분야를 ‘전체’로 돌려 보세요.</p>' +
      '<div class="e-chips">' + sugg.map((s) => '<button type="button" class="rel-chip" data-rel="' + esc(s) + '">' + esc(s) + '</button>').join('') + '</div>' +
      '<div class="e-action"><button type="button" class="btn btn-outline" data-act="reset">검색 초기화</button></div>';
  }

  function render() {
    const match = matchAll(state.query, state.category);
    const ctx = { hasQuery: match.hasQuery, parsed: match.parsed };
    const sorted = sortedResults(match.results, state.sort, ctx);
    state.results = sorted;

    renderPromptChips();
    renderCatChips();
    renderKwChips();
    renderSort();
    renderThread();

    /* v6.6 — 핵심 키워드 바는 6개 탭 모두 노출 (탭별 인덱스는 tabKeywordIndex) */
    const kwb = $('#kw-block');
    if (kwb) kwb.style.display = '';

    // 컴팩트 히어로: 질문·키워드·분야 필터 상태에서는 첫 화면을 접는다
    const compact = !!(state.query || state.category !== 'all' || state.thread.length);
    els.hero.classList.toggle('is-compact', compact);

    const tabDef = ENTRY_TYPES.find((x) => x.type === state.tab) || { label: '강연자' };
    const tabLabel = tabDef.label || '강연자';

    // 결과 수
    const n = sorted.length;
    let rc;
    if (!state.query && state.category === 'all') {
      rc = '전체 <b>' + n + '</b>명';
    } else {
      const bits = [];
      if (state.query) bits.push(state.keyword ? '키워드 ‘' + esc(state.query) + '’ 관련' : (state.thread.length ? '질문 매칭' : '‘' + esc(state.query) + '’ 관련'));
      if (state.category !== 'all') bits.push('분야 ' + esc(catLabelOf(state.category)));
      rc = '<span>결과</span> <b>' + n + '</b>명' + (bits.length ? ' — ' + bits.join(' · ') : '');
    }
    els.resultCount.innerHTML = rc;

    // 전체 그리드 머리
    if (state.query || state.category !== 'all') {
      els.resultsHead.innerHTML = '<h2>' + esc(tabLabel) + ' 결과<span class="count">' + n + '명</span></h2><span class="sec-sub">정렬 · ' + esc(sortLabel(state.sort)) + (state.thread.length ? ' · 해설은 위 AI 브리핑' : '') + '</span>';
    } else {
      els.resultsHead.innerHTML = '<h2>' + esc(tabLabel) + ' 전체<span class="count">' + n + '명</span></h2><span class="sec-sub">정렬 · ' + esc(sortLabel(state.sort)) + ' — 내부 공개 강연 기록 + 외부 공개 큐레이션(대표 영상 링크·조회수 기준)</span>';
    }

    if (!n) {
      els.results.innerHTML = '';
      els.empty.hidden = false;
      els.empty.innerHTML = emptyHTML();
      els.loadMoreWrap.hidden = true;
      return;
    }
    els.empty.hidden = true; els.empty.innerHTML = '';
    const shown = sorted.slice(0, state.limit);
    els.results.innerHTML = shown.map((r, i) => cardHTML(r, { i: Math.min(i, 12) })).join('');
    if (sorted.length > state.limit) {
      els.loadMoreWrap.hidden = false;
      els.loadMoreCount.textContent = state.limit + ' / ' + sorted.length + '명';
    } else {
      els.loadMoreWrap.hidden = true;
    }
  }

  /* ------------------------------------------------------------------ */
  /* 10. 탭 전환 (준비 중 탭)                                              */
  /* ------------------------------------------------------------------ */
  const COMING = {
    expert: {
      no: '02 / 06', en: 'Expert',
      lead: '산업과 직무를 아는, 실전 전문가를 준비하고 있습니다.',
      desc: '법률·세무·노무·투자·기술·의료 등 실무 영역의 전문가 로스터를 만들고 있습니다. 원하시는 분야와 일정, 청중을 남겨주시면 마이크임팩트가 맞는 전문가를 직접 찾아 제안해 드립니다.',
      fields: ['법률·세무', '노무·인사', '기술·AI', '투자·재무']
    },
    creator: {
      no: '03 / 06', en: 'Creator',
      lead: '채널과 팔로워를 가진 크리에이터 섭외를 준비하고 있습니다.',
      desc: '유튜브·인스타그램·틱톡 등에서 실제로 영향력을 가진 크리에이터의 연사·출연·브랜드 캠페인 섭외를 준비하고 있습니다. 원하시는 분위기와 대상, 예산을 남겨주시면 맞는 크리에이터를 제안해 드립니다.',
      fields: ['지식·강연형', '브랜드 캠페인', '행사 출연', '숏폼·바이럴']
    },
    mc: {
      no: '04 / 06', en: 'MC & Host',
      lead: '행사에 맞는 진행자(MC·사회자)를 준비하고 있습니다.',
      desc: '컨퍼런스·시상식·토크쇼·기념식 등 행사 성격에 맞는 MC와 사회자 로스터를 준비하고 있습니다. 행사 개요와 일시, 분위기를 남겨주시면 어울리는 진행자를 찾아 제안해 드립니다.',
      fields: ['컨퍼런스', '시상식', '토크쇼', '기념식']
    },
    artist: {
      no: '05 / 06', en: 'Artist',
      lead: '무대를 채울 가수와 공연팀을 준비하고 있습니다.',
      desc: '개막·축제·기념식·브랜드 행사에 맞는 가수와 공연팀 섭외를 준비하고 있습니다. 공연 시간과 장소, 예산을 남겨주시면 가능한 라인업을 찾아 제안해 드립니다.',
      fields: ['축제·페스티벌', '개막·기념식', '기업 행사', '브랜드 쇼케이스']
    },
    celeb: {
      no: '06 / 06', en: 'Sports & Celeb',
      lead: '스포츠 스타와 방송 셀럽 초청을 준비하고 있습니다.',
      desc: '스포츠 스타·감독·해설위원, 방송 셀럽의 강연·행사 초청 섭외를 준비하고 있습니다. 원하시는 종목·분야와 행사 개요를 남겨주시면 맞는 인물을 찾아 제안해 드립니다.',
      fields: ['스포츠 스타', '감독·해설', '방송 셀럽', '동기부여 강연']
    },
    global: {
      no: '07 / 07', en: 'Global Speakers',
      lead: '한국 무대와 인연이 있는 해외 연사를 소개합니다.',
      desc: '내한 강연, 국제 포럼, 번역서로 한국과 만난 해외 연사의 초청 섭외를 안내합니다.',
      fields: ['국제 포럼', '기업 콘퍼런스', '대학 특강', '북토크']
    }
  };

  function comingHTML(t) {
    const c = COMING[t.type] || { no: '', en: t.label, lead: t.label + ' 섭외를 안내하고 있습니다.', desc: '', fields: [] };
    const inquiry = inquiryUrl(t.label + ' 섭외 문의');
    return '<div class="wrap coming-inner">' +
      '<p class="eyebrow">' + esc(c.no) + ' <span class="eyebrow-sep">—</span> ' + esc(c.en) + '</p>' +
      '<h2 class="coming-title">' + esc(t.label) + '</h2>' +
      '<p class="coming-lead">' + esc(c.lead) + '</p>' +
      '<p class="coming-desc">' + esc(c.desc) + '</p>' +
      '<div class="coming-actions">' +
        '<a class="btn btn-primary" href="' + esc(inquiry) + '" target="_blank" rel="noopener">맞춤 섭외 문의 ' + ARROW + '</a>' +
        '<button type="button" class="btn btn-outline" data-act="goto-speaker">강연자 ' + SPEAKERS.length + '명 보러 가기</button>' +
      '</div>' +
      '<p class="coming-foot"><span>찾는 분야 예시</span>' + c.fields.map((f) => '<b>' + esc(f) + '</b>').join('') + '</p>' +
    '</div>';
  }

  function setTab(type, opts) {
    opts = opts || {};
    const t = ENTRY_TYPES.find((x) => x.type === type) || ENTRY_TYPES[0];
    type = t.type;
    const changed = state.tab !== type;
    state.tab = type;
    $$('.tab', els.tabbar).forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === type ? 'true' : 'false'));

    /* v6.5 — 6개 탭 모두 실제 로스터 그리드로 렌더 (준비 중 화면 없음) */
    els.viewSpeaker.hidden = false;
    els.viewComing.hidden = true;
    els.viewComing.innerHTML = '';
    if (changed && opts.keepQuery !== true) {
      state.query = '';
      state.keyword = null;
      state.sort = 'recommended';
      state.limit = 24;
      state.thread = [];
      if (els.searchInput) els.searchInput.value = '';
    }
    state.category = 'all'; /* 분야 분포가 탭마다 달라 탭 전환 시 분야 필터 초기화 */
    render();

    if (opts.updateHash !== false) {
      try { history.replaceState(null, '', location.pathname + location.search + (type === 'speaker' ? '' : '#/tab/' + type)); } catch (err) { /* file:// 에서는 무시 */ }
    }
    closeModal({ silent: true });
    if (opts.updateHash !== false) syncUrlParams();
    if (opts.scroll !== false) window.scrollTo({ top: 0, behavior: opts.instant ? 'auto' : 'smooth' });
  }

  /* ------------------------------------------------------------------ */
  /* 11. 모달                                                            */
  /* ------------------------------------------------------------------ */
  let lastFocused = null;

  /* v6: 대표 이미지(maxresdefault)가 없거나 저해상도 플레이스홀더(120px)로 올 때
     sddefault → hqdefault 로 자동 대체 — 깨진 이미지 0. */
  function wireModalHeroImage(root) {
    $$('.modal-hero-img', root).forEach(function (img) {
      const ytid = img.getAttribute('data-ytid') || '';
      const check = function () {
        if (!ytid || img.dataset.fb === '1') return;
        if (img.naturalWidth > 0 && img.naturalWidth < 400) {
          img.dataset.fb = '1';
          img.onerror = null;
          img.src = 'https://i.ytimg.com/vi/' + ytid + '/hqdefault.jpg';
        }
      };
      img.addEventListener('load', check);
      if (img.complete) check();
    });
  }

  /* v6.7 — 플로팅 '섭외하기' 버튼의 문맥(열린 연사)을 기억한다. 클릭 시 내장 위저드로 연결(외부 폼 점프 없음) */
  let floatCtxName = '';
  let floatCtxId = '';
  function setFloatCtx(name, id) {
    const fc = $('#float-inquiry');
    floatCtxName = name || '';
    floatCtxId = id || '';
    if (!fc) return;
    if (name) {
      fc.classList.add('is-ctx');
      fc.setAttribute('aria-label', name + ' 섭외하기');
    } else {
      fc.classList.remove('is-ctx');
      fc.setAttribute('aria-label', '섭외하기');
    }
  }

  function openModal(id) {
    const e = BY_ID.get(id);
    if (!e) return;
    lastFocused = document.activeElement;
    els.modalRoot.innerHTML = modalHTML(e);
    wireModalHeroImage(els.modalRoot);
    document.body.classList.add('no-scroll', 'modal-open');
    if (e.noBooking) setFloatCtx(null); else setFloatCtx(e.name, e.id);
    const panel = $('.modal-panel', els.modalRoot);
    if (panel) panel.focus({ preventScroll: true });
    const want = '#/speaker/' + encodeURIComponent(e.id);
    if (decodeURIComponent(location.hash) !== want) {
      try { location.hash = want; } catch (err) { /* */ }
    }
  }

  function closeModal(opts) {
    opts = opts || {};
    if (!els.modalRoot.firstChild) return;
    els.modalRoot.innerHTML = '';
    if (!WZ.open) document.body.classList.remove('no-scroll', 'modal-open');
    setFloatCtx(null);
    if (!opts.silent) {
      if (location.hash.indexOf('#/speaker/') === 0) {
        try {
          const u = new URL(location.href);
          u.hash = '';
          u.searchParams.delete('speaker');   // ?speaker= 딥링크로 연 상세는 닫으면 URL에서 제거
          history.replaceState(null, '', u.pathname + (u.search || ''));
        } catch (err) { /* */ }
      }
      if (lastFocused && lastFocused.focus) { try { lastFocused.focus({ preventScroll: true }); } catch (err) { /* */ } }
    }
  }

  /* ------------------------------------------------------------------ */
  /* 12.2 v6.7 — 1탭 섭외하기 캐스팅 위저드 (인앱 모달 · 외부 구글폼 점프 없음) */
  /* ------------------------------------------------------------------ */
  /* Google Sheets Apps Script 엔드포인트를 여기에 붙이면 완료 시 바로 전송됩니다
     (빈 문자열이면 브라우저 안에서 요약·복사·메일 발송만) — 제로 리팩터 플레이스홀더 */
  const CASTING_WEBHOOK_URL = '';

  const CASTING_TOTAL_STEPS = 6;
  const CASTING_STEP_DEFS = [
    { key: 'type', kicker: 'Q2 · 행사 유형', q: '어떤 행사인가요?', sub: '가장 가까운 유형 하나를 골라주세요.', options: ['기업 특강', '대학·축제', '공공·지자체', '북토크·포럼', '브랜드·방송', '기타'] },
    { key: 'when', kicker: 'Q3 · 예상 시기', q: '언제쯤 진행하시나요?', sub: '대략적인 시기면 충분합니다.', options: ['2027년 1월', '2월', '3월', '4월 이후', '일정 미정'] },
    { key: 'size', kicker: 'Q4 · 예상 규모', q: '예상 청중 규모는요?', sub: '현장 또는 온라인 기준입니다.', options: ['50명 이하', '50~200명', '200~500명', '500명 이상', '온라인·미정'] },
    { key: 'budget', kicker: 'Q5 · 예상 예산대', q: '예상 예산대는 어느 정도인가요?', sub: '협의 가능합니다.', options: ['300만 원 이하', '300~500만 원', '500~1,000만 원', '1,000만 원 이상', '협의 필요'] }
  ];

  const WZ = {
    open: false,
    step: 1,
    personId: null,
    personName: '',
    personTab: 'speaker',
    mode: 'quick',      /* 'prefill' | 'quick' */
    sub: '',            /* v6.8 quick 1단계: '' 찾기 방식 선택 | 'specific' 특정 인물 | 'recommend' 추천받기 */
    fieldChip: '',      /* recommend: 분야 칩(탭 type) */
    refName: '',        /* recommend: 참고 인물 이름(선택) */
    searchTerm: '',     /* specific: 검색어 */
    data: { type: '', when: '', size: '', budget: '', contactName: '', org: '', contact: '' },
    done: false,
    lastFocus: null
  };

  function wizReset(name, id) {
    WZ.step = 1;
    WZ.sub = '';
    WZ.fieldChip = '';
    WZ.refName = '';
    WZ.searchTerm = '';
    WZ.done = false;
    WZ.data = { type: '', when: '', size: '', budget: '', contactName: '', org: '', contact: '' };
    const nm = strOf(name);
    let person = null;
    if (nm) {
      if (id && BY_ID.has(id)) person = BY_ID.get(id);
      if (!person) { for (let i = 0; i < SPEAKERS.length; i++) if (SPEAKERS[i].name === nm) { person = SPEAKERS[i]; break; } }
    }
    if (nm) {
      WZ.mode = 'prefill';
      WZ.personName = nm;
      WZ.personId = person ? person.id : null;
      WZ.personTab = person ? person.type : state.tab;
    } else {
      WZ.mode = 'quick';
      WZ.personName = '';
      WZ.personId = null;
      WZ.personTab = state.tab || 'speaker';
    }
  }

  /* 기록으로만 남기는 인물(noBooking)은 섭외 요청 대상에서 제외한다 */
  function bookable(e) { return !e.noBooking; }

  function openWizard(opts) {
    opts = opts || {};
    const pre = SPEAKERS.find((e) => (opts.id ? e.id === opts.id : !!opts.name && e.name === opts.name));
    if (pre && !bookable(pre)) opts = {};
    if (!WZ.open) WZ.lastFocus = document.activeElement;
    wizReset(opts.name || '', opts.id || '');
    WZ.open = true;
    renderWizard();
    document.body.classList.add('no-scroll', 'wizard-open');
    focusWizard();
  }

  function closeWizard() {
    if (!WZ.open) return;
    WZ.open = false;
    const wroot = $('#wizard-root');
    if (wroot) { wroot.hidden = true; wroot.innerHTML = ''; }
    if (!els.modalRoot.firstChild) document.body.classList.remove('no-scroll');
    document.body.classList.remove('wizard-open');
    if (WZ.lastFocus && WZ.lastFocus.focus) { try { WZ.lastFocus.focus({ preventScroll: true }); } catch (err) { /* */ } }
  }

  function focusWizard() {
    const wroot = $('#wizard-root');
    if (!wroot) return;
    if (WZ.step === 1 && WZ.mode === 'quick' && WZ.sub === 'specific') { const inp = $('#wz-person-input', wroot); if (inp) { inp.focus(); return; } }
    if (WZ.step === 1 && WZ.mode === 'quick' && WZ.sub === 'recommend') { const inp = $('#wz-ref-input', wroot); if (inp) { inp.focus(); return; } }
    if (WZ.step === 6 && !WZ.done) { const c = $('#wz-contact-name', wroot); if (c) { c.focus(); return; } }
    const panel = $('.wizard-panel', wroot);
    if (panel) { try { panel.focus({ preventScroll: true }); } catch (err) { /* */ } }
  }

  function wizSummaryLines() {
    return [
      ['희망 인물', WZ.personName || '미정'],
      ['행사 유형', WZ.data.type || '미정'],
      ['예상 시기', WZ.data.when || '미정'],
      ['예상 규모', WZ.data.size || '미정'],
      ['예상 예산', WZ.data.budget || '미정'],
      ['담당자', WZ.data.contactName || ''],
      ['소속', WZ.data.org || ''],
      ['연락처', WZ.data.contact || '']
    ].filter((x) => x[1]);
  }

  function wizSummaryText() {
    return '[마이크임팩트 섭외 요청]\n' + wizSummaryLines().map((x) => x[0] + ': ' + x[1]).join('\n');
  }

  /* v9.1 — 아이폰에서 mailto 가 iOS 메일 계정 추가 화면으로 이탈하는 문제 수정:
     완료 화면의 주 버튼은 공식 구글 섭외 폼(연사명 자동 채움)을 새 창으로 연다. */
  function wizInquiryHref() {
    const url = inquiryUrl(WZ.personName);
    if (url) return url;
    const subject = '[마이크임팩트 섭외 요청] ' + (WZ.personName || '인물 추천 요청') + ' — ' + (WZ.data.type || '행사');
    return 'mailto:' + (CFG.contactEmail || 'micimpact.info@gmail.com') +
      '?subject=' + encodeURIComponent(subject) +
      '&body=' + encodeURIComponent(wizSummaryText());
  }

  /* 완료 화면 — 같은 탭·같은 tabCategory 의 실제 연사 3명(요청 인물 제외)을 백업으로 동적 추천 */
  function wizAlternatives() {
    const person = WZ.personId ? BY_ID.get(WZ.personId) : null;
    const tab = person ? person.type : (WZ.personTab || state.tab || 'speaker');
    const cat = person ? person.tabCategory : '';
    const excludeId = person ? person.id : null;
    const seen = new Set(excludeId ? [excludeId] : []);
    const out = cat
      ? SPEAKERS.filter((e) => bookable(e) && e.type === tab && e.tabCategory === cat && !seen.has(e.id)).slice().sort((a, b) => bookingScore(b) - bookingScore(a))
      : [];
    out.forEach((e) => seen.add(e.id));
    if (out.length < 3) {
      const rest = SPEAKERS.filter((e) => bookable(e) && e.type === tab && !seen.has(e.id)).slice().sort((a, b) => bookingScore(b) - bookingScore(a));
      for (let i = 0; i < rest.length && out.length < 3; i++) { out.push(rest[i]); seen.add(rest[i].id); }
    }
    return out.slice(0, 3);
  }

  function wizHeaderHTML() {
    const pct = WZ.done ? 100 : Math.round((WZ.step / CASTING_TOTAL_STEPS) * 100);
    const numTxt = WZ.done ? '완료' : ('0' + WZ.step + ' / 0' + CASTING_TOTAL_STEPS);
    return '<div class="wizard-top">' +
        '<button type="button" class="wizard-back" data-wizard-back aria-label="이전 단계">' +
          '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '</button>' +
        '<span class="wizard-title">마이크임팩트 <b>섭외하기</b></span>' +
        '<span class="wizard-stepnum" aria-live="polite">' + numTxt + '</span>' +
        '<button type="button" class="wizard-close" data-wizard-close aria-label="닫기">' +
          '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>' +
        '</button>' +
      '</div>' +
      '<div class="wizard-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div>';
  }

  function wizTC() { return TYPE_COPY[WZ.personTab] || TYPE_COPY.speaker; }

  function wizPickCardHTML(e) {
    const top = (e.topVideos || [])[0];
    const thumb = top ? '<img src="' + esc(top.thumb) + '" alt="" loading="lazy" decoding="async" onerror="this.style.display=\'none\'">' : '';
    return '<button type="button" class="wz-pick" data-wz="pick-person" data-name="' + esc(e.name) + '" data-id="' + esc(e.id) + '">' +
        '<span class="wz-pick-media">' + (thumb || '<span class="wz-pick-ph">' + esc(String(e.name || '').slice(0, 1)) + '</span>') + '</span>' +
        '<span class="wz-pick-body">' +
          '<span class="wz-pick-cat">' + esc(strOf(e.tabCategory) || typeCopy(e).subject) + '</span>' +
          '<b class="wz-pick-name">' + esc(e.name) + '</b>' +
          '<span class="wz-pick-bio">' + esc(strOf(e.oneLineBio)) + '</span>' +
        '</span>' +
        '<span class="wz-pick-go" aria-hidden="true">→</span>' +
      '</button>';
  }

  /* v6.8 — 이름·분야 검색(21,694명 로스터) → 최대 5명 */
  function wizSearchPeople(term, limit) {
    const q = String(term == null ? '' : term).trim().toLowerCase();
    if (!q) return [];
    const out = [];
    SPEAKERS.forEach((e) => {
      if (!bookable(e)) return;
      let s = 0;
      const nm = String(e.name || '').toLowerCase();
      if (nm === q) s = 100;
      else if (nm.indexOf(q) === 0) s = 80;
      else if (nm.indexOf(q) > 0) s = 60;
      else {
        const hay = [strOf(e.tabCategory)].concat(asList(e.tabKeywords), asList(e.keywords)).join(' ').toLowerCase();
        if (hay.indexOf(q) >= 0) s = 30;
        else if (strOf(e.oneLineBio).toLowerCase().indexOf(q) >= 0) s = 10;
      }
      if (s > 0) out.push({ e: e, s: s });
    });
    out.sort((a, b) => b.s - a.s || bookingScore(b.e) - bookingScore(a.e) || (b.e.viewsSum || 0) - (a.e.viewsSum || 0));
    return out.slice(0, limit || 5).map((x) => x.e);
  }

  function wizSpecificListHTML() {
    const term = strOf(WZ.searchTerm);
    if (!term) return '';
    const list = wizSearchPeople(term, 5);
    if (!list.length) {
      return '<p class="wz-pick-empty">‘' + esc(term) + '’에 맞는 인물을 찾지 못했습니다. 다른 이름으로 찾거나 ‘추천받기’로 분야를 골라보세요.</p>';
    }
    return '<p class="wz-pick-count">‘' + esc(term) + '’ 검색 결과 <b>' + list.length + '</b>명 — 1탭으로 선택</p>' +
      '<div class="wz-pick-grid">' + list.map(wizPickCardHTML).join('') + '</div>';
  }

  function wizFieldChipsHTML() {
    const defs = (ENTRY_TYPES && ENTRY_TYPES.length ? ENTRY_TYPES : []).filter((t) => t && TYPE_COPY[t.type]);
    return '<div class="wz-field-chips" role="group" aria-label="분야 선택">' +
      defs.map((t) => '<button type="button" class="wz-opt wz-opt--chip' + (WZ.fieldChip === t.type ? ' is-selected' : '') + '" data-wz="rec-field" data-type="' + esc(t.type) + '" aria-pressed="' + (WZ.fieldChip === t.type ? 'true' : 'false') + '">' + esc(t.label) + '</button>').join('') +
    '</div>';
  }

  /* v6.8 — 추천받기·비슷한 인물 찾기: 분야 칩 + (선택) 참고 인물 → 3~5명 매칭 */
  function wizRecommendMatches() {
    const field = WZ.fieldChip || '';
    const refQ = strOf(WZ.refName);
    let ref = null;
    if (refQ) {
      ref = SPEAKERS.find((e) => e.name === refQ) || null;
      if (!ref) { const hits = wizSearchPeople(refQ, 1); if (hits.length) ref = hits[0]; }
    }
    if (!field && !ref) return [];
    const typeFilter = field || (ref ? ref.type : '');
    const refCat = ref ? strOf(ref.tabCategory) : '';
    const pool = SPEAKERS.filter((e) => bookable(e) && (!typeFilter || e.type === typeFilter) && (!ref || e.id !== ref.id));
    pool.sort((a, b) => {
      const ac = refCat && a.tabCategory === refCat ? 0 : 1;
      const bc = refCat && b.tabCategory === refCat ? 0 : 1;
      return ac - bc || bookingScore(b) - bookingScore(a) || (b.viewsSum || 0) - (a.viewsSum || 0);
    });
    return pool.slice(0, 5);
  }

  function wizRecommendHTML() {
    const list = wizRecommendMatches();
    if (!list.length) {
      return '<p class="wz-pick-hint">분야 칩을 고르거나, 떠오르는 인물 이름을 적어주세요. 21,694명 로스터에서 3~5명을 바로 추천합니다.</p>';
    }
    let head = '';
    if (strOf(WZ.refName)) {
      const ref = SPEAKERS.find((e) => e.name === strOf(WZ.refName)) || wizSearchPeople(WZ.refName, 1)[0] || null;
      head = ref ? ('‘' + esc(ref.name) + '’와 비슷한 ' + esc(typeCopy(ref).subject) + ' 추천') : ('‘' + esc(WZ.refName) + '’와 어울리는 인물 추천');
    } else {
      head = '추천 <b>' + list.length + '</b>명';
    }
    return '<div class="wz-pick-head"><span>' + head + ' — 1탭으로 선택</span><span>3~5명</span></div>' +
      '<div class="wz-pick-grid">' + list.map(wizPickCardHTML).join('') + '</div>';
  }

  function wizRecommendStepHTML() {
    return '<p class="wz-kicker">Q1 · 추천받기 · 비슷한 인물 찾기</p>' +
      '<h3 class="wz-q">어떤 분야가 필요하세요?</h3>' +
      '<p class="wz-q-sub">분야 칩을 고르거나, 참고할 인물 이름을 적어 주세요. 바로 추천 카드가 나옵니다.</p>' +
      wizFieldChipsHTML() +
      '<form class="wz-person-form wz-reco-form" id="wz-ref-form" autocomplete="off">' +
        '<input class="wz-input" id="wz-ref-input" type="text" placeholder="참고 인물 (선택) 예: 임영웅, 신동엽" aria-label="참고 인물 이름 (선택)" maxlength="40" value="' + esc(WZ.refName) + '">' +
        '<button type="submit" class="wz-btn-primary">추천 보기</button>' +
      '</form>' +
      '<div class="wz-reco-results" id="wz-reco-results" aria-live="polite">' + wizRecommendHTML() + '</div>' +
      '<div class="wz-subnav">' +
        '<button type="button" class="wz-opt wz-opt--ghost" data-wz="quick-specific"><span>특정 인물 섭외로 찾기</span></button>' +
        '<button type="button" class="wz-opt wz-opt--ghost" data-wz="quick-entry"><span>찾는 방법 다시 고르기</span></button>' +
      '</div>';
  }

  function wizSpecificStepHTML() {
    return '<p class="wz-kicker">Q1 · 특정 인물 섭외</p>' +
      '<h3 class="wz-q">어떤 분을 찾으시나요?</h3>' +
      '<p class="wz-q-sub">이름 또는 분야를 입력하면 21,694명 로스터에서 바로 찾아드립니다.</p>' +
      '<form class="wz-person-form" id="wz-person-form" autocomplete="off">' +
        '<input class="wz-input" id="wz-person-input" type="text" placeholder="예: 고미숙, 임영웅, AI 강연" aria-label="인물 성함 또는 분야" maxlength="60" value="' + esc(WZ.searchTerm) + '">' +
        '<button type="submit" class="wz-btn-primary">찾기 <span aria-hidden="true">→</span></button>' +
      '</form>' +
      '<div class="wz-pick-wrap" id="wz-pick-list" aria-live="polite">' + wizSpecificListHTML() + '</div>' +
      '<div class="wz-subnav">' +
        '<button type="button" class="wz-opt wz-opt--ghost" data-wz="quick-recommend"><span>추천받기 · 비슷한 인물 찾기</span></button>' +
      '</div>';
  }

  function wizStep1HTML() {
    const tc = wizTC();
    if (WZ.mode === 'prefill') {
      return '<p class="wz-kicker">Q1 · 희망 인물</p>' +
        '<h3 class="wz-q"><span class="wz-q-name">' + esc(WZ.personName) + '</span>님으로 진행할까요?</h3>' +
        '<p class="wz-q-sub">' + esc(tc.wizardPrefill) + '</p>' +
        '<div class="wz-options wz-options--stack">' +
          '<button type="button" class="wz-opt wz-opt--primary" data-wz="person-yes"><span>네, 이분으로 진행</span><span class="wz-opt-arw" aria-hidden="true">→</span></button>' +
          '<button type="button" class="wz-opt" data-wz="person-other"><span>추천받기 · 비슷한 인물 찾기</span><span class="wz-opt-arw" aria-hidden="true">→</span></button>' +
        '</div>';
    }
    if (WZ.sub === 'specific') return wizSpecificStepHTML();
    if (WZ.sub === 'recommend') return wizRecommendStepHTML();
    /* v6.8 — 위저드 시작: 특정 인물 섭외 | 추천받기 · 비슷한 인물 찾기 */
    return '<p class="wz-kicker">Q1 · 어떻게 찾으시나요?</p>' +
      '<h3 class="wz-q">' + esc(tc.wizardFind) + '</h3>' +
      '<p class="wz-q-sub">원하시는 분을 바로 고르거나, 분야만으로 추천받을 수 있습니다. 6개 질문 · 15초면 끝납니다.</p>' +
      '<div class="wz-options wz-options--stack">' +
        '<button type="button" class="wz-opt" data-wz="quick-specific"><span class="wz-opt-copy"><b>특정 인물 섭외</b><em>이름·분야로 바로 찾아 1탭 선택</em></span><span class="wz-opt-arw" aria-hidden="true">→</span></button>' +
        '<button type="button" class="wz-opt" data-wz="quick-recommend"><span class="wz-opt-copy"><b>추천받기 · 비슷한 인물 찾기</b><em>분야 칩만 골라도 3~5명 추천</em></span><span class="wz-opt-arw" aria-hidden="true">→</span></button>' +
      '</div>';
  }

  function wizChoiceHTML(def) {
    const cur = WZ.data[def.key] || '';
    return '<p class="wz-kicker">' + esc(def.kicker) + '</p>' +
      '<h3 class="wz-q">' + esc(def.q) + '</h3>' +
      '<p class="wz-q-sub">' + esc(def.sub) + '</p>' +
      '<div class="wz-options wz-options--chips" role="group" aria-label="' + esc(def.kicker) + '">' +
        def.options.map((o) => '<button type="button" class="wz-opt wz-opt--chip' + (cur === o ? ' is-selected' : '') + '" data-wz="set" data-field="' + def.key + '" data-val="' + esc(o) + '">' + esc(o) + '</button>').join('') +
      '</div>';
  }

  function wizStep6HTML() {
    return '<p class="wz-kicker">Q6 · 담당자 연락처</p>' +
      '<h3 class="wz-q">연락처만 남겨주세요</h3>' +
      '<p class="wz-q-sub">요청 내용을 확인한 담당자가 연락드립니다.</p>' +
      '<form class="wz-form" id="wz-contact-form" novalidate>' +
        '<label class="wz-field"><span>담당자 성함</span><input class="wz-input" id="wz-contact-name" name="contactName" type="text" placeholder="성함" autocomplete="name" maxlength="40" required></label>' +
        '<label class="wz-field"><span>소속 <em>선택</em></span><input class="wz-input" id="wz-org" name="org" type="text" placeholder="회사·기관·학교 (선택)" autocomplete="organization" maxlength="60"></label>' +
        '<label class="wz-field"><span>이메일 또는 전화번호</span><input class="wz-input" id="wz-contact" name="contact" type="text" placeholder="이메일 또는 연락처" autocomplete="email" maxlength="80" required></label>' +
        '<p class="wz-err" id="wz-contact-err" role="alert" hidden></p>' +
        '<button type="submit" class="wz-btn-primary wz-btn-blue" id="wz-submit">섭외 요청 완료 <span aria-hidden="true">→</span></button>' +
      '</form>';
  }

  function wizDoneHTML() {
    const tc = wizTC();
    const rows = wizSummaryLines().map((x) => '<div class="wz-sum-row"><dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd></div>').join('');
    const alts = wizAlternatives().map((e) => {
      const top = (e.topVideos || [])[0];
      const thumb = top ? '<img src="' + esc(top.thumb) + '" alt="" loading="lazy" decoding="async" onerror="this.style.display=\'none\'">' : '';
      return '<article class="wz-alt" data-id="' + esc(e.id) + '">' +
          '<div class="wz-alt-media">' + (thumb || '<span class="wz-alt-ph">' + esc(String(e.name || '').slice(0, 1)) + '</span>') + '</div>' +
          '<div class="wz-alt-body">' +
            '<span class="wz-alt-cat">' + esc(e.tabCategory || categoryLabel(e)) + '</span>' +
            '<b class="wz-alt-name">' + esc(e.name) + '</b>' +
            '<p class="wz-alt-bio">' + esc(strOf(e.oneLineBio)) + '</p>' +
            '<div class="wz-alt-actions">' +
              '<button type="button" class="wz-alt-cta" data-wz="pick-alt" data-name="' + esc(e.name) + '" data-id="' + esc(e.id) + '">이분으로 문의</button>' +
              '<a class="wz-alt-link" href="#/speaker/' + encodeURIComponent(e.id) + '" data-wz="alt-detail" data-id="' + esc(e.id) + '">상세 보기</a>' +
            '</div>' +
          '</div>' +
        '</article>';
    }).join('');

    return '<div class="wz-done">' +
        '<div class="wz-check" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30"><path d="M5 12.5l4.4 4.4L19 7.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></div>' +
        '<p class="wz-done-kicker">섭외 요청 완료</p>' +
        '<h3 class="wz-q">요청이 정리되었습니다</h3>' +
        '<p class="wz-q-sub">공식 섭외 폼으로 바로 신청하거나, 아래 요청 내용을 복사해 보내주세요. 담당자가 확인 후 연락드립니다.</p>' +
        '<div class="wz-summary" aria-label="섭외 요청 요약"><dl>' + rows + '</dl></div>' +
        '<div class="wz-done-actions">' +
          '<a class="wz-btn-primary wz-btn-blue" id="wz-mailto" href="' + esc(wizInquiryHref()) + '" target="_blank" rel="noopener">공식 섭외 폼으로 신청하기 <span aria-hidden="true">↗</span></a>' +
          '<button type="button" class="wz-btn-outline" id="wz-copy" data-wz="copy">요청 내용 복사</button>' +
        '</div>' +
        (alts ? '<section class="wz-alts" aria-label="' + esc(tc.wizardAltAria) + '">' +
          '<div class="wz-alts-head"><h4>' + esc(tc.wizardAlt) + '</h4><span>1순위가 어려우면 바로 이어서 문의</span></div>' +
          '<div class="wz-alt-grid">' + alts + '</div>' +
        '</section>' : '') +
        '<button type="button" class="wz-restart" data-wz="restart">처음부터 다시 작성</button>' +
      '</div>';
  }

  function renderWizard() {
    const wroot = $('#wizard-root');
    if (!wroot) return;
    if (!WZ.open) { wroot.hidden = true; wroot.innerHTML = ''; return; }
    let body = '';
    if (WZ.done) body = wizDoneHTML();
    else if (WZ.step === 1) body = wizStep1HTML();
    else if (WZ.step >= 2 && WZ.step <= 5) body = wizChoiceHTML(CASTING_STEP_DEFS[WZ.step - 2]);
    else body = wizStep6HTML();
    wroot.hidden = false;
    wroot.innerHTML = '<div class="wizard" role="presentation">' +
        '<div class="wizard-backdrop" data-wizard-close></div>' +
        '<div class="wizard-panel" role="dialog" aria-modal="true" aria-label="섭외하기" tabindex="-1">' +
          wizHeaderHTML() +
          '<div class="wizard-body">' + body + '</div>' +
        '</div>' +
      '</div>';
  }

  function wizAdvance() {
    if (WZ.step < CASTING_TOTAL_STEPS) WZ.step += 1; else WZ.done = true;
    renderWizard();
    focusWizard();
  }

  function wizBack() {
    if (WZ.done) { WZ.done = false; WZ.step = CASTING_TOTAL_STEPS; renderWizard(); focusWizard(); return; }
    if (WZ.step <= 1) { closeWizard(); return; }
    WZ.step -= 1;
    if (WZ.step === 1 && WZ.mode === 'quick' && WZ.sub !== 'recommend' && WZ.sub !== 'specific') WZ.sub = '';
    renderWizard();
    focusWizard();
  }

  function submitCasting(payload) {
    if (!CASTING_WEBHOOK_URL) return;
    try {
      fetch(CASTING_WEBHOOK_URL, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) }).catch(function () { /* */ });
    } catch (err) { /* */ }
  }

  function wizComplete() {
    const nm = $('#wz-contact-name'), org = $('#wz-org'), ct = $('#wz-contact'), err = $('#wz-contact-err');
    const cn = nm ? nm.value.trim() : '', og = org ? org.value.trim() : '', cc = ct ? ct.value.trim() : '';
    if (!cn || !cc) {
      if (err) { err.hidden = false; err.textContent = !cn ? '담당자 성함을 입력해 주세요.' : '이메일 또는 전화번호를 입력해 주세요.'; }
      if (!cn && nm) nm.focus(); else if (ct) ct.focus();
      return;
    }
    WZ.data.contactName = cn; WZ.data.org = og; WZ.data.contact = cc;
    WZ.done = true;
    submitCasting({
      person: WZ.personName || '미정', personId: WZ.personId || '', type: WZ.data.type, when: WZ.data.when,
      size: WZ.data.size, budget: WZ.data.budget, contactName: cn, org: og, contact: cc,
      page: location.href, at: new Date().toISOString()
    });
    renderWizard();
    focusWizard();
  }

  function legacyCopy(txt) {
    try {
      const ta = document.createElement('textarea');
      ta.value = txt; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (err) { return false; }
  }

  function wizCopy() {
    const txt = wizSummaryText();
    const done = function () { showToast('요청 내용을 복사했습니다'); };
    const fail = function () { showToast('복사에 실패했습니다 — 내용을 직접 선택해 주세요'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(function () { if (legacyCopy(txt)) done(); else fail(); });
    } else if (legacyCopy(txt)) done(); else fail();
  }

  function wizSelectPerson(id, name) {
    const p = (id && BY_ID.has(id)) ? BY_ID.get(id) : null;
    if (p) { WZ.personId = p.id; WZ.personName = p.name; WZ.personTab = p.type; }
    else { WZ.personId = null; WZ.personName = strOf(name); }
    WZ.mode = 'prefill';
    WZ.sub = '';
    WZ.searchTerm = '';
    WZ.refName = '';
    WZ.fieldChip = '';
    wizAdvance();
  }

  function onWizardClick(e) {
    if (e.target.closest('[data-wizard-close]')) { closeWizard(); return; }
    if (e.target.closest('[data-wizard-back]')) { wizBack(); return; }
    const el = e.target.closest('[data-wz]');
    if (!el) return;
    const act = el.dataset.wz;
    if (act === 'person-yes') { WZ.personName = WZ.personName || '미정'; wizAdvance(); return; }
    if (act === 'person-other') {
      WZ.mode = 'quick'; WZ.sub = 'recommend';
      WZ.fieldChip = WZ.personTab || state.tab || '';
      WZ.refName = ''; WZ.personName = ''; WZ.personId = null;
      renderWizard(); focusWizard(); return;
    }
    /* v6.8 — 위저드 1단계: 특정 인물 섭외 | 추천받기 · 비슷한 인물 찾기 */
    if (act === 'quick-entry') { WZ.mode = 'quick'; WZ.sub = ''; renderWizard(); focusWizard(); return; }
    if (act === 'quick-specific') { WZ.mode = 'quick'; WZ.sub = 'specific'; WZ.searchTerm = ''; renderWizard(); focusWizard(); return; }
    if (act === 'quick-recommend') { WZ.mode = 'quick'; WZ.sub = 'recommend'; renderWizard(); focusWizard(); return; }
    if (act === 'rec-field') {
      const t = el.dataset.type || '';
      WZ.fieldChip = (WZ.fieldChip === t) ? '' : t;
      renderWizard(); focusWizard(); return;
    }
    if (act === 'pick-person') { wizSelectPerson(el.dataset.id || '', el.dataset.name || ''); return; }
    if (act === 'set') {
      if (el.dataset.field) WZ.data[el.dataset.field] = el.dataset.val || '';
      wizAdvance();
      return;
    }
    if (act === 'copy') { wizCopy(); return; }
    if (act === 'restart') { wizReset('', ''); renderWizard(); focusWizard(); return; }
    if (act === 'pick-alt') { openWizard({ name: el.dataset.name || '', id: el.dataset.id || '' }); return; }
    if (act === 'alt-detail') {
      e.preventDefault();
      const id = el.dataset.id || '';
      closeWizard();
      if (id) openModal(id);
      return;
    }
  }

  function onWizardInput(e) {
    const t = e.target;
    if (!t || !t.id) return;
    if (t.id === 'wz-person-input') {
      WZ.searchTerm = t.value;
      const box = $('#wz-pick-list');
      if (box) box.innerHTML = wizSpecificListHTML();
    } else if (t.id === 'wz-ref-input') {
      WZ.refName = t.value;
      const box = $('#wz-reco-results');
      if (box) box.innerHTML = wizRecommendHTML();
    }
  }

  function onWizardSubmit(e) {
    const f = e.target;
    if (!f || !f.id) return;
    if (f.id === 'wz-person-form') {
      e.preventDefault();
      const inp = $('#wz-person-input', f);
      const v = inp ? inp.value.trim() : '';
      if (!v) { if (inp) inp.focus(); return; }
      WZ.searchTerm = v;
      let p = SPEAKERS.find((x) => x.name === v) || null;
      if (!p) {
        const hits = wizSearchPeople(v, 5);
        if (hits.length === 1) p = hits[0];
      }
      if (p) { wizSelectPerson(p.id, p.name); return; }
      const box = $('#wz-pick-list');
      if (box) box.innerHTML = wizSpecificListHTML();
      const first = box && box.querySelector('[data-wz="pick-person"]');
      if (first) { try { first.focus(); } catch (err) { /* */ } }
      return;
    }
    if (f.id === 'wz-ref-form') {
      e.preventDefault();
      const inp = $('#wz-ref-input', f);
      WZ.refName = inp ? inp.value.trim() : strOf(WZ.refName);
      renderWizard();
      focusWizard();
      return;
    }
    if (f.id === 'wz-contact-form') {
      e.preventDefault();
      wizComplete();
      return;
    }
  }

  /* ------------------------------------------------------------------ */
  /* 12. 다이얼로그 / 토스트                                               */
  /* ------------------------------------------------------------------ */
  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600);
  }

  function showAlertDialog(name) {
    const entry = name ? SPEAKERS.find((x) => x.name === name) : null;
    const tc = typeCopy(entry || { type: state.tab });
    const who = name ? '‘' + esc(name) + '’ ' + esc(tc.subject) + '의 ' : '';
    els.dialogRoot.innerHTML = '' +
      '<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title">' +
        '<div class="dialog-backdrop" data-close-dialog></div>' +
        '<div class="dialog-card">' +
          '<p class="dialog-kicker">' + esc(tc.alertKicker) + '</p>' +
          '<h3 id="dlg-title">' + esc(tc.alertTitle) + '</h3>' +
          '<p>' + who + esc(tc.alertBody) + '</p>' +
          '<div class="d-actions">' +
            '<a class="btn btn-primary" href="' + esc(CFG.gmc2027Url) + '" target="_blank" rel="noopener">2027 그랜드마스터 클럽 보기 ' + ARROW + '</a>' +
            '<a class="btn btn-outline" href="' + esc(CFG.youtubeChannelUrl) + '" target="_blank" rel="noopener">그랜드마스터클래스 유튜브 ↗</a>' +
            '<button type="button" class="btn btn-ghost" data-close-dialog>닫기</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }
  function closeDialog() { els.dialogRoot.innerHTML = ''; }

  /* ------------------------------------------------------------------ */
  /* 12.5. 검색광고 1:1 딥링크 — URL 쿼리 파라미터 (?q= · ?kw= · ?cat= · ?sort= · ?tab= · ?speaker=) */
  /* ------------------------------------------------------------------ */
  function findKeyword(v) {
    if (!v) return null;
    const q = String(v).trim().toLowerCase();
    const list = (DATA && DATA.meta && DATA.meta.keywordIndex) || [];
    for (const k of list) {
      if (String(k.term).toLowerCase() === q || String(k.label).toLowerCase() === q) return k;
    }
    return null;
  }
  function findSpeaker(v) {
    if (!v) return null;
    const raw = String(v).trim();
    if (BY_ID.has(raw)) return BY_ID.get(raw);
    const n = normName(raw);
    return SPEAKERS.find((e) => e.name === raw || normName(e.name) === n) || null;
  }
  function resolveTabParam(v) {
    if (!v) return null;
    const s = String(v).trim();
    const low = s.toLowerCase().replace(/\s+/g, '');
    let t = ENTRY_TYPES.find((x) => x.type === low) || ENTRY_TYPES.find((x) => String(x.label).toLowerCase().replace(/\s+/g, '') === low);
    if (t) return t.type;
    const partial = [
      { keys: ['mc', '엠시', '사회자', '진행자', '호스트'], type: 'mc' },
      { keys: ['크리에이터', '유튜버', 'creator', '인플루언서'], type: 'creator' },
      { keys: ['전문가', 'expert'], type: 'expert' },
      { keys: ['가수', '공연', 'artist', '뮤지션'], type: 'artist' },
      { keys: ['해외', 'global', '글로벌'], type: 'global' },
      { keys: ['스포츠', '셀럽', 'celeb'], type: 'celeb' },
      { keys: ['강연자', '스피커', 'speaker', '연사'], type: 'speaker' }
    ];
    for (const p of partial) {
      if (p.keys.some((k) => low === k || low.includes(k))) return p.type;
    }
    return null;
  }
  function resolveCategoryParam(v) {
    if (!v) return null;
    const s = String(v).trim().toLowerCase().replace(/\s+/g, '');
    if (s === 'all' || s === '전체') return 'all';
    let c = CATS.find((x) => x.id === s || String(x.label).toLowerCase().replace(/\s+/g, '') === s);
    if (c) return c.id;
    c = CATS.find((x) => String(x.label).toLowerCase().split('·').some((p) => p.trim() === s));
    if (c) return c.id;
    /* v6.6 — 탭 전용 하위 분류 라벨 (예: ?tab=artist&cat=아이돌·K-POP) */
    const raw = String(v).trim();
    for (const t in TAB_CATS) {
      const hit = TAB_CATS[t].find((lb) => lb === raw || lb.toLowerCase().replace(/\s+/g, '') === s);
      if (hit) return hit;
    }
    return null;
  }
  function resolveSortParam(v) {
    if (!v) return null;
    const s = String(v).trim().toLowerCase();
    let f = SORTS.find((x) => x.id === s || x.label.toLowerCase() === s || x.label.toLowerCase().replace(/\s+/g, '') === s.replace(/\s+/g, ''));
    if (f) return f.id;
    const alias = { 'recommend': 'recommended', '추천순': 'recommended', '섭외추천순': 'recommended', '인기순': 'popular', '조회수순': 'popular', '최신순': 'latest', '영상많은순': 'videos', '편수순': 'videos', '이름': 'name' };
    return alias[s] || null;
  }

  // 현재 필터 상태를 URL 쿼리에 반영(새로고침·공유·검색광고 랜딩 재현용). UTM 등 다른 파라미터는 보존.
  function syncUrlParams() {
    try {
      const u = new URL(location.href);
      ['q', 'kw', 'cat', 'sort', 'tab', 'speaker'].forEach((k) => u.searchParams.delete(k));
      if (state.tab !== 'speaker') u.searchParams.set('tab', state.tab);
      if (state.query) {
        if (state.keyword) u.searchParams.set('kw', state.keyword);
        else u.searchParams.set('q', state.query);
      }
      if (state.category !== 'all') u.searchParams.set('cat', state.category);
      if (state.sort !== 'recommended') u.searchParams.set('sort', state.sort);
      const keepHash = state.tab === 'speaker' ? (location.hash || '') : '';
      history.replaceState(null, '', u.pathname + (u.search || '') + keepHash);
    } catch (err) { /* history API 미지원/ file:// 무시 */ }
  }

  function applyUrlParams() {
    let p;
    try { p = new URLSearchParams(location.search || ''); } catch (err) { return false; }
    const get = (k) => { const v = p.get(k); return v == null ? null : String(v).trim(); };
    const speakerP = get('speaker');
    const tabP = get('tab');
    const qP = get('q');
    const kwP = get('kw') || get('keyword');
    const catP = get('cat') || get('category');
    const sortP = get('sort');
    /* 매거진(blog/) 섭외 버튼 직결용: ?book=1 (또는 ?wizard=1) → 섭외하기 위저드 즉시 오픈.
       ?book=1&speaker={연사명} 이면 그 연사를 사전 선택한 채로 연다(상세 모달은 열지 않음). */
    const bookP = (get('book') || get('wizard') || '').toLowerCase();
    const wantWizard = bookP === '1' || bookP === 'true' || bookP === 'yes' || bookP === 'on';
    if (!speakerP && !tabP && !qP && !kwP && !catP && !sortP && !wantWizard) return false;

    const sortResolved = resolveSortParam(sortP);
    if (sortResolved) state.sort = sortResolved;
    const catResolved = resolveCategoryParam(catP);
    if (catResolved) state.category = catResolved;

    if (kwP) {
      const hit = findKeyword(kwP);
      state.query = hit ? hit.term : kwP;
      state.keyword = hit ? hit.term : null;
      state.thread = [];
      state.limit = 24;
      els.searchInput.value = state.query;
    }
    if (qP) {
      const kwHit = findKeyword(qP);
      const looksQuestion = /[\s?？]/.test(qP);
      if (looksQuestion) {
        askQuestion(qP, { scroll: false, fromUrl: true });
        if (kwHit) { state.keyword = kwHit.term; render(); }
      } else {
        state.query = qP;
        state.keyword = kwHit ? kwHit.term : null;
        state.thread = [];
        state.limit = 24;
        els.searchInput.value = qP;
      }
    }

    if (speakerP) {
      const e = findSpeaker(speakerP);
      if (wantWizard) {
        /* 모달("#/speaker/...") 없이 위저드만 단독으로 연다 — 연사가 로스터에 있으면 이름·id 사전 선택 */
        if (e) openWizard({ name: e.name, id: e.id });
        else openWizard({});
        return true;
      }
      const wantTab = (e && e.type) ? e.type : 'speaker';
      if (state.tab !== wantTab) setTab(wantTab, { updateHash: false, instant: true, keepQuery: true });
      else render();
      if (e) openModal(e.id);
      return true;
    }
    if (tabP) {
      const tt = resolveTabParam(tabP);
      if (tt) {
        setTab(tt, { updateHash: false, instant: true });
        /* v6.6 — 탭 딥링크(?tab=artist&cat=아이돌·K-POP)에서 분야 필터도 복원 */
        if (catResolved && catResolved !== 'all') {
          state.category = catResolved;
          render();
        }
        if (wantWizard) openWizard({});
        return true;
      }
    }
    render();
    if (wantWizard) { openWizard({}); return true; }
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* 13. 라우터 (해시)                                                    */
  /* ------------------------------------------------------------------ */
  function routeFromHash() {
    let h = location.hash || '';
    try { h = decodeURIComponent(h); } catch (err) { /* */ }
    h = h.replace(/^#\/?/, '');
    if (h.indexOf('speaker/') === 0) {
      const id = h.slice('speaker/'.length);
      const ent = BY_ID.get(id);
      const wantTab = (ent && ent.type) ? ent.type : 'speaker';
      if (state.tab !== wantTab) setTab(wantTab, { updateHash: false, instant: true, keepQuery: true });
      openModal(id);
      return;
    }
    if (h.indexOf('tab/') === 0) {
      const type = h.slice('tab/'.length);
      setTab(type, { updateHash: false, instant: true });
      return;
    }
    closeModal({ silent: true });
  }

  /* ------------------------------------------------------------------ */
  /* 14. 이벤트                                                          */
  /* ------------------------------------------------------------------ */
  let searchTimer = null;

  function askQuestion(q, opts) {
    opts = opts || {};
    q = String(q || '').trim();
    if (!q) return;
    els.searchInput.value = q;
    state.query = q;
    state.keyword = null;
    state.category = 'all';
    state.sort = 'recommended';
    state.limit = 24;
    const turn = buildChatTurn(q);
    state.thread.push({ q, n: turn.n, m: turn.m, html: turn.html });
    if (state.thread.length > 4) state.thread = state.thread.slice(-4);
    render();
    if (!opts.fromUrl) syncUrlParams();
    if (opts.scroll !== false) {
      requestAnimationFrame(() => {
        if (els.chatThread && !els.chatThread.hidden) els.chatThread.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }

  function reopenTurn(i) {
    const t = state.thread[i];
    if (!t) return;
    state.thread = state.thread.slice(0, i + 1);
    state.query = t.q;
    state.keyword = null;
    state.category = 'all';
    els.searchInput.value = t.q;
    render();
    syncUrlParams();
    if (els.chatThread && !els.chatThread.hidden) els.chatThread.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function setKeyword(term) {
    if (state.keyword === term) {
      state.keyword = null; state.query = ''; els.searchInput.value = '';
    } else {
      state.keyword = term; state.query = term; state.category = 'all';
      els.searchInput.value = term;
    }
    state.thread = [];
    state.limit = 24;
    state.sort = 'recommended';
    render();
    syncUrlParams();
    if (state.keyword) {
      requestAnimationFrame(() => {
        const t = $('#filter-block');
        if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }

  function resetAll() {
    state.query = '';
    state.keyword = null;
    state.category = 'all';
    state.sort = 'recommended';
    state.limit = 24;
    state.thread = [];
    els.searchInput.value = '';
    render();
    syncUrlParams();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function bind() {
    // 탭
    els.tabbar.addEventListener('click', (e) => {
      const b = e.target.closest('.tab');
      if (!b) return;
      setTab(b.dataset.tab);
    });

    // 질문 제출 → AI 대화형 답변
    els.searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      clearTimeout(searchTimer);
      const q = els.searchInput.value.trim();
      if (!q) { els.searchInput.focus(); return; }
      askQuestion(q);
    });

    // 입력 중 실시간 필터 (아직 질문을 보내지 않은 상태)
    els.searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        const q = els.searchInput.value.trim();
        if (q === state.query && !state.thread.length) return;
        state.query = q;
        state.keyword = null;
        state.thread = [];
        state.limit = 24;
        render();
        syncUrlParams();
      }, 140);
    });

    // 대화형 예시 질문 칩
    els.promptRow.addEventListener('click', (e) => {
      const b = e.target.closest('.prompt-chip');
      if (!b) return;
      askQuestion(b.dataset.q);
    });

    // 분야 칩
    els.catChips.addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b) return;
      state.category = b.dataset.cat;
      state.limit = 24;
      render();
      syncUrlParams();
    });

    // 핵심 키워드 인덱스
    els.kwChips.addEventListener('click', (e) => {
      const b = e.target.closest('.kw-chip');
      if (!b) return;
      setKeyword(b.dataset.kw);
    });

    // 정렬
    els.sort.addEventListener('click', (e) => {
      const b = e.target.closest('.sort-btn');
      if (!b) return;
      state.sort = b.dataset.sort;
      state.limit = 24;
      render();
      syncUrlParams();
    });

    // 더 보기
    els.loadMore.addEventListener('click', () => {
      state.limit += 24;
      render();
      const cards = els.results.querySelectorAll('.card');
      if (cards.length) cards[Math.max(0, cards.length - 24)].scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // 대화 스레드 — 후속 질문 · 다시 보기
    els.chatThread.addEventListener('click', (e) => {
      const f = e.target.closest('.follow-chip');
      if (f) { askQuestion(f.dataset.followup); return; }
      const r = e.target.closest('.turn-reopen');
      if (r) { reopenTurn(Number(r.dataset.turnReopen)); return; }
    });

    // v6.7 — 섭외하기 트리거: 헤더·푸터·플로팅 버튼 → 내장 1탭 위저드
    ['#header-inquiry', '#footer-inquiry'].forEach((sel) => {
      const n = $(sel);
      if (n) n.addEventListener('click', (e) => { e.preventDefault(); openWizard({}); });
    });
    const fc = $('#float-inquiry');
    if (fc) fc.addEventListener('click', (e) => { e.preventDefault(); openWizard({ name: floatCtxName, id: floatCtxId }); });
    if (els.wizardRoot) {
      els.wizardRoot.addEventListener('click', onWizardClick);
      els.wizardRoot.addEventListener('submit', onWizardSubmit);
      els.wizardRoot.addEventListener('input', onWizardInput);
    }

    // 공통 클릭
    document.addEventListener('click', (e) => {
      const wzt = e.target.closest('[data-act="wizard"]');
      if (wzt) { e.preventDefault(); openWizard({ name: wzt.dataset.name || '', id: wzt.dataset.id || '' }); return; }
      const al = e.target.closest('[data-act="alert"]');
      if (al) { e.preventDefault(); showAlertDialog(al.dataset.name || ''); return; }
      const pr = e.target.closest('[data-act="print"]');
      if (pr) { e.preventDefault(); try { window.print(); } catch (err) { /* */ } return; }
      const rs = e.target.closest('[data-act="reset"]');
      if (rs) { e.preventDefault(); resetAll(); return; }
      const gs = e.target.closest('[data-act="goto-speaker"]');
      if (gs) { e.preventDefault(); setTab('speaker'); return; }
      const rel = e.target.closest('.rel-chip');
      if (rel) { e.preventDefault(); askQuestion(rel.dataset.rel); return; }
      if (e.target.closest('[data-close-dialog]')) { closeDialog(); return; }
    });

    // 모달 — 핵심 키워드 클릭 시 닫고 해당 키워드로 필터 / 외부 클릭 시 닫기
    els.modalRoot.addEventListener('click', (e) => {
      const kw = e.target.closest('[data-keyword]');
      if (kw) {
        e.preventDefault();
        const term = (kw.getAttribute('data-keyword') || '').trim();
        closeModal();
        if (term) {
          setKeyword(term);
          requestAnimationFrame(() => {
            const target = $('#filter-block') || els.results;
            if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        }
        return;
      }
      if (e.target.closest('[data-close]')) closeModal();
    });

    // ESC · '/' 검색 포커스
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (WZ.open) { closeWizard(); return; }
        if (els.dialogRoot.firstChild) { closeDialog(); return; }
        if (els.modalRoot.firstChild) closeModal();
      }
      if (e.key === '/' && !els.modalRoot.firstChild && !/^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '')) {
        e.preventDefault();
        els.searchInput.focus();
      }
    });

    window.addEventListener('hashchange', routeFromHash);
    window.addEventListener('resize', () => {
      const si = $('#search-input');
      if (si) si.placeholder = window.innerWidth <= 640 ? '어떤 사람이 필요하세요?' : '어떤 사람이 필요하세요? 예: 요즘 기업 신년 특강 인기 강연자';
    });
  }

  /* ------------------------------------------------------------------ */
  /* 15. 초기화                                                          */
  /* ------------------------------------------------------------------ */
  function buildLexicon() {
    CATS.forEach((c) => {
      const parts = c.label.split('·').map((s) => s.trim().toLowerCase()).filter(Boolean);
      CAT_TERMS[c.id] = new Set(parts);
      parts.forEach((p) => TERM_CAT.set(p, c.id));
    });
    Object.keys(EXTRA_CAT_ALIASES).forEach((cid) => {
      EXTRA_CAT_ALIASES[cid].forEach((t) => {
        CAT_TERMS[cid].add(t);
        if (!TERM_CAT.has(t)) TERM_CAT.set(t, cid);
      });
    });
    const s = new Set();
    Object.keys(SYNONYMS).forEach((k) => { s.add(k); SYNONYMS[k].forEach((v) => s.add(v)); });
    Object.values(CAT_TERMS).forEach((set) => set.forEach((t) => s.add(t)));
    EXTRA_VOCAB.forEach((w) => s.add(w.toLowerCase()));
    VOCAB = Array.from(s).filter((w) => w.length >= 2 || w === 'ai');
    VOCAB_SET = new Set(VOCAB);
    /* v6.8.2 — 큐레이션 택소노미 어휘(CORPUS_VOCAB) 구축 */
    const cv = new Set();
    const addCv = (x) => { const t = String(x == null ? '' : x).toLowerCase().trim(); if (t && t.length >= 2) cv.add(t); };
    SPEAKERS.forEach((e) => {
      addCv(e.tabCategory);
      strOf(e.tabCategory).split('·').forEach(addCv);
      asList(e.tabKeywords).forEach((k) => { addCv(k); strOf(k).split('·').forEach(addCv); });
      asList(e.tags).forEach((k) => strOf(k).split('·').forEach(addCv));
      asList(e.keywords).forEach((k) => strOf(k).split('·').forEach(addCv));
    });
    CORPUS_VOCAB = cv;
  }

  function applyConfig() {
    const set = (sel, attr, val) => { const n = $(sel); if (n && val) n.setAttribute(attr, val); };
    /* v6.2 — 질문칸 압축 폭(680px)에 맞춘 placeholder: 모바일은 짧게 */
    const si = $('#search-input');
    if (si) si.placeholder = window.innerWidth <= 640 ? '어떤 사람이 필요하세요?' : '어떤 사람이 필요하세요? 예: 요즘 기업 신년 특강 인기 강연자';
    /* v6.7 — 섭외하기는 외부 폼 대신 내장 위저드로 열린다 (inquiryUrl 연결 제거) */
    set('#footer-gmc2027', 'href', CFG.gmc2027Url);
    set('#footer-channel', 'href', CFG.youtubeChannelUrl);
    set('#header-channel', 'href', CFG.youtubeChannelUrl);
    const y = $('#year'); if (y) y.textContent = String(new Date().getFullYear());
    const dd = $('#data-date'); if (dd) dd.textContent = CFG.dataUpdatedAt;
  }

  /* ── v6: 히어로 지표 스트립 — 마이크임팩트 실제 누적 규모 + 카운트업 ────
     · 값의 출처: data/about_micimpact.json 의 heroStats (2024.01 회사소개서 p4 +
       유튜브 @micimpacttv 인기순 1,748편 공개 표기 합산 66,755,241 ≈ 6,675만).
       파일을 못 불러오면 검증된 같은 값(HERO_STATS_FALLBACK)으로 그대로 표시한다. */
  const HERO_STATS_FALLBACK = [
    { label: '네트워크 명사', count: 21694, suffix: '명' },
    { label: '누적 강연 청중', count: 1020152, suffix: '명' },
    { label: '기획·제작 콘텐츠', count: 2152, suffix: '편+' },
    { label: '유튜브 누적 조회수', count: 6675, suffix: '만+' }
  ];
  let HERO_STATS = HERO_STATS_FALLBACK.slice();
  const COUNTUP_MS = 1650;   // 1.65초 띠르르 — easeOutExpo

  function fmtCount(n) { return Math.round(n).toLocaleString('ko-KR'); }

  function countUpOne(el) {
    if (!el || el.dataset.ran === '1') return;
    el.dataset.ran = '1';
    const target = Number(el.dataset.count) || 0;
    const val = el.querySelector('.stat-value');
    if (!val) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || typeof requestAnimationFrame !== 'function') {
      val.textContent = fmtCount(target);
      el.dataset.done = '1';
      return;
    }
    const t0 = performance.now();
    const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
    val.textContent = '0';
    const step = (now) => {
      const p = Math.min(1, Math.max(0, (now - t0) / COUNTUP_MS));
      val.textContent = fmtCount(target * easeOutExpo(p));
      if (p < 1) {
        requestAnimationFrame(step);
      } else {
        val.textContent = fmtCount(target);
        el.dataset.done = '1';
      }
    };
    requestAnimationFrame(step);
  }

  function startHeroCountUp() {
    const el = $('#hero-stats');
    if (!el) return;
    const nums = $$('.stat-num', el);
    if (!nums.length) return;
    const runAll = () => nums.forEach(countUpOne);
    if (!('IntersectionObserver' in window)) { runAll(); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((en) => en.isIntersecting)) {
        io.disconnect();
        runAll();
      }
    }, { threshold: 0.18 });
    io.observe(el);
  }

  function renderHeroStats() {
    const st = DATA.meta.stats;
    const el = $('#hero-stats');
    if (el) {
      el.innerHTML = HERO_STATS.map((s) =>
        '<div class="stat">' +
          '<dt class="stat-label">' + esc(s.label) + '</dt>' +
          '<dd class="stat-num" data-count="' + Number(s.count) + '" data-suffix="' + esc(s.suffix) + '">' +
            '<span class="stat-value">0</span><span class="stat-unit">' + esc(s.suffix) + '</span>' +
          '</dd>' +
        '</div>').join('');
      startHeroCountUp();
    }
    const hv = $('#hero-video-count'); if (hv) hv.textContent = st.videoCount;
    const hr = $('#hero-runtime'); if (hr) hr.textContent = st.runtimeText;
    const hsp = $('#hero-speaker-count'); if (hsp) hsp.textContent = fmtInt(st.speakerCount);
  }

  async function init() {
    applyConfig();
    try {
      /* v9.0 — GitHub 50MB 권장 한도 대응: 로스터를 2개 파일로 분할(part1 = meta + 전반부, part2 = 후반부).
         두 파일을 병렬로 받아 entries 를 순서대로 이어붙인다 — 로드 결과는 단일 파일 때와 100% 동일. */
      /* v9.1 — 로스터 3분할 대응: part1(meta + 전반부)을 먼저 받아 rosterStorage.parts 목록을 읽고,
         나머지 part 를 병렬로 받아 entries 를 순서대로 이어붙인다(목록이 없으면 part2 로 폴백). */
      const res = await fetch('data/speakers_part1.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      DATA = await res.json();
      const rosterParts = (DATA.meta && DATA.meta.rosterStorage && Array.isArray(DATA.meta.rosterStorage.parts))
        ? DATA.meta.rosterStorage.parts.filter((p) => p !== 'data/speakers_part1.json')
        : ['data/speakers_part2.json'];
      const restDocs = await Promise.all(rosterParts.map(async (p) => {
        const r = await fetch(p, { cache: 'no-cache' });
        if (!r.ok) throw new Error('HTTP ' + r.status + ' (' + p + ')');
        return r.json();
      }));
      DATA.entries = (DATA.entries || []).concat(...restDocs.map((d) => d.entries || []));
    } catch (err) {
      els.results.innerHTML = '<p class="noscript">데이터를 불러오지 못했습니다. 로컬 서버(예: python3 -m http.server)로 열었는지 확인해 주세요. (' + esc(err.message) + ')</p>';
      return;
    }
    try {
      const ares = await fetch('data/about_micimpact.json', { cache: 'no-cache' });
      if (ares.ok) {
        const about = await ares.json();
        const items = about && about.heroStats && Array.isArray(about.heroStats.items) ? about.heroStats.items : null;
        if (items && items.length === 4) {
          HERO_STATS = items.map((it) => ({ label: String(it.label || ''), count: Number(it.count) || 0, suffix: String(it.suffix || '') }));
        }
      }
    } catch (err) { /* about 파일을 못 불러오면 HERO_STATS_FALLBACK 사용 */ }
    SPEAKERS = (DATA.entries || []); /* v6.5 — 6개 탭 21,694명 전체 로스터 (탭 필터는 matchAll 의 state.tab) */
    CATS = DATA.meta.categories || [];
    CAT_LABEL = {}; CATS.forEach((c) => { CAT_LABEL[c.id] = c.label; });
    ENTRY_TYPES = DATA.meta.entryTypes || [{ type: 'speaker', label: '강연자', status: 'active', count: SPEAKERS.length }];
    TAB_CATS = (DATA.meta && DATA.meta.tabCategories) || {};
    TAB_KW_ORDER = (DATA.meta && DATA.meta.tabKeywordOrder) || {};

    /* v6.2 — 대표 연사 고밀도 카피(웹 검증) + 나머지는 실데이터 폴백 규칙으로 업그레이드 */
    try {
      const cres = await fetch('data/v62_curated.json', { cache: 'no-cache' });
      if (cres.ok) {
        const cur = await cres.json();
        V62_CURATED = (cur && cur.speakers) || {};
        V62_CURATED_META = (cur && cur.meta) || null;
      }
    } catch (err) { /* 큐레이션 파일이 없으면 폴백 규칙만으로 동작 */ }
    /* v6.8 — 비(非)강연자 4탭 대표 인물 웹 검증 프로필(data/v68_enriched_profiles.json) */
    try {
      const eres = await fetch('data/v68_enriched_profiles.json', { cache: 'no-cache' });
      if (eres.ok) {
        const e68 = await eres.json();
        V68_ENRICHED = (e68 && e68.profiles) || {};
      }
    } catch (err) { /* 보강 파일이 없으면 외부 인물은 비로봇 폴백만으로 동작 */ }
    SPEAKERS.forEach((e) => { BY_ID.set(e.id, e); v68ApplyEnrichment(e); applyV62Content(e); });

    buildLexicon();
    applyConfig();
    renderTabs();
    renderHeroStats();
    bind();
    render();
    routeFromHash();
    applyUrlParams();

    // 디버그 훅 (검증용)
    window.__hub = {
      state: state,
      data: DATA,
      exampleQuestions: EXAMPLE_QUESTIONS,
      parseQuery: parseQuery,
      matchAll: matchAll,
      buildSummary: buildSummary,
      buildChatTurn: buildChatTurn,
      bookingScore: bookingScore,
      popularityScore: popularityScore,
      recoScore: recoScore,
      recoRanking: recoRanking,
      askQuestion: askQuestion,
      sortedResults: sortedResults,
      applyUrlParams: applyUrlParams,
      syncUrlParams: syncUrlParams,
      heroStats: function () { return HERO_STATS.slice(); },
      wizard: { open: openWizard, close: closeWizard, state: WZ, alternatives: wizAlternatives, summaryText: wizSummaryText, inquiry: wizInquiryHref, mailto: wizInquiryHref },
      enriched: function () { return V68_ENRICHED; },
      CASTING_WEBHOOK_URL: CASTING_WEBHOOK_URL,
      countUp: countUpOne,
      debug: function (q, cat) {
        const m = matchAll(q || '', cat || 'all');
        const ctx = { hasQuery: m.hasQuery, parsed: m.parsed };
        const sorted = sortedResults(m.results, 'recommended', ctx);
        const s = buildSummary(m, cat || 'all');
        return {
          query: q, category: cat || 'all', tokens: m.parsed.tokens, matchTokens: m.parsed.matchTokens, softTokens: m.parsed.softTokens, dropped: m.parsed.dropped, intents: m.parsed.intents,
          n: m.results.length, m: m.matchedVideoCount, mode: m.mode, fullMatchCount: m.fullMatchCount,
          top: sorted.slice(0, 8).map((r) => ({ name: r.entry.name, score: Math.round(queryRankScore(r, m.parsed)), rel: Math.round((r.score || 0) * 10) / 10, reco: Math.round(recoScore(r)), strong: r.strongHitCount, hit: r.hitTokens, strongTokens: r.strongTokens, compound: !!r.compoundHit, booking: bookingScore(r.entry), mv: r.matchedVideos })),
          summary: { topCats: s.topCats.map((c) => c.label + ' ' + c.count), topSpeakers: s.topSpeakers, related: s.related.map((k) => k.label + '(' + k.count + ')') }
        };
      }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

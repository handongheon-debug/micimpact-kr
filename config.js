/* ==========================================================================
   마이크임팩트 강연자 허브 — 외부 전환 URL · 연락처 한 곳 모음 (config.js)
   --------------------------------------------------------------------------
   · 이 파일의 값만 고치면 카드·상세 모달·인쇄용 프로필·푸터에 즉시 반영됩니다.
   · alertFormUrl 이 '' 이면 ‘강연 소식 받기’는 안내 다이얼로그로 열립니다(가짜 폼 URL 금지).
   · 확인일: 2026-12-23 (curl + 브라우저로 응답 200·페이지 제목 확인)
   ========================================================================== */
window.MICIMPACT_CONFIG = {

  brand: "마이크임팩트",
  brandEn: "MICIMPACT",

  /* ── 풀 강연 보기 (분야별 스마트 라우팅) ──────────────────────────────
     · 분야가 AI·테크  → playAiUrl
     · 분야가 경제·부자 → playMoneyUrl
     · 그 외            → playDefaultUrl
     세 주소 모두 2026-12-23 접속 확인됨. */
  playDefaultUrl: "https://gmc.liveklass.com",        // 그랜드마스터클래스 라이브클래스
  playAiUrl:      "https://aiconlive.liveklass.com",  // AICON 라이브클래스 (AI 강연)
  playMoneyUrl:   "https://grandmoney.liveklass.com", // 그랜드머니클래스 (부자수업)
  playLinkStatus: "2026-12-23 접속 확인",              // 내부 기록용(화면에 표시하지 않음)

  /* ── 2027 그랜드마스터 클럽 상세 ───────────────────────────────────── */
  gmc2027Url:        "https://handongheon-debug.github.io/gmc-club-2027/",
  gmc2027LinkStatus: "2026-12-23 접속 확인 (그랜드마스터 클럽 2027)",

  /* ── 강연 소식 받기 (새 강연 알림) ──────────────────────────────────
     신청 폼이 생기면 이 한 줄에 주소만 넣으면 링크로 바뀝니다.
     비어 있으면 “새 강연 소식 받기” 안내 다이얼로그가 열립니다. */
  alertFormUrl: "",

  /* ── 강연·행사 섭외 문의 (마이크임팩트 구글폼) ────────────────────────
     · 2026-12-12 개설·제출 검증된 폼.
     · inquirySpeakerEntry: "희망 연사명 또는 원하는 강연 주제" 입력칸의 entry id.
       2026-12-23 사전 채움(prefill) 동작 확인 → 연사명이 자동으로 붙습니다. */
  inquiryFormUrl:      "https://docs.google.com/forms/d/e/1FAIpQLScxDNt3-WUXxD5zWWtspM8Am24aFyKO0zG5JIswdBmbCKmAtQ/viewform",
  inquirySpeakerEntry: "1815613836",
  inquiryLinkStatus:   "2026-12-12 개설 · 2026-12-23 사전 채움 확인",

  /* ── 보고용 프로필(PDF)에 들어가는 연락처 ──────────────────────────── */
  contactPhone: "010-5130-0530",
  contactEmail: "micimpact.info@gmail.com",

  /* ── 기타 ─────────────────────────────────────────────────────────── */
  youtubeChannelUrl:   "https://www.youtube.com/@grand_master_class",
  youtubeMicimpactUrl: "https://www.youtube.com/@micimpacttv",   // 마이크임팩트 본채널 (1,748편 아카이브)
  dataUpdatedAt:       "2026-12-23"
};

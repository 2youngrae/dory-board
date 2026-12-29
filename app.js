/* ==========================================================================
   도리 보드 — app.js
   화면 렌더링 + 이벤트 + 저장 + Supabase REST 동기화(폴링).
   로컬 모드에서는 네트워크 없이 100% 동작합니다.
   ========================================================================== */
(function (root) {
  'use strict';

  var C = root.CoupleBoardCore;
  if (!C) return;

  var LS_DATA = 'couple-board:data:v1';
  var LS_CFG = 'couple-board:config:v1';
  var LS_TAB = 'couple-board:tab:v1'; // 마지막으로 보던 탭
  var LS_NOTES_SEEN = 'couple-board:notes-seen:v1'; // 쪽지 탭을 마지막으로 연 시각(새 쪽지 배지)
  var LS_THEME = 'couple-board:theme:v1'; // 화면 테마: system | light | dark (기본 system)
  var LS_FONT_SCALE = 'couple-board:font-scale:v1'; // v1.9.41: 글자 크기(이 폰에만) 0.85~1.2
  var LS_WEATHER = 'couple-board:weather:v1'; // 헤더 날씨 캐시(좌표·기온·코드·시각)
  var LS_PUSH_USER = 'couple-board:push-user:v1'; // 알림 구독에 마지막으로 적어 둔 사용자 이름
  var LS_PUSH_WANT = 'couple-board:push-want:v1'; // v1.9.19: 이 기기에서 알림을 켜 두었는지('1'·'0')
  var LS_PUSH_EP = 'couple-board:push-endpoint:v1'; // v1.9.19: 서버에 마지막으로 적은 이 기기 구독 주소
  var LS_PUSH_LOST = 'couple-board:push-lost:v1'; // v1.9.19: '알림이 끊겼어요' 안내를 마지막으로 띄운 날
  var LS_ARCHIVE_TRY = 'couple-board:archive-try:v1';
  var LS_PHOTO_HEALTH = 'couple-board:photo-health:v1'; // v1.8.58: 사진 업로드 성공·실패 기록(설정 경고용) // v1.8.51: 마지막으로 쪽지 보관을 시도한 시각
  var LS_OUTBOX = 'couple-board:outbox:v1'; // v1.8.24: 오프라인에서 보낸 쪽지의 전송 대기열
  var POLL_MS = 5000;
  /* v1.8.34: 이 앱의 버전. 설정 탭 맨 아래 '내 버전'과 상대에게 보내는 presence 값,
     보드의 board.versions[내 역할]에 그대로 적힌다(인덱스·sw.js의 VERSION과 함께 올린다). */
  var APP_VERSION = 'v1.9.53';
  var THEMES = ['system', 'light', 'dark']; // 화면 테마 선택값(기본 system=기기 설정)
  var OTHER = { '모고도리': '도리', '도리': '모고도리' };
  var DEFAULT_ROOM = 'mogo-dori';
  /* 사진 첨부: 항목당 1장, 브라우저에서 줄여 담는다.
     v1.8.24: 화질을 올렸다 — 최대 1600px · WebP 품질 0.82 · 450KB(데이터 URL 길이).
     원격 방에서는 upload-photo로 Storage에 올려 주소만 보관하므로 보드 JSON은 가볍다. */
  var PHOTO_MAX_SIDE = 1600;
  var PHOTO_QUALITY = 0.82;
  var PHOTO_TARGET = 450000;
  /* v1.8.28: 여러 장을 붙일 때 한 장씩 줄 세우지 않고 동시에 준비하는 장수.
     (6장을 순서대로 처리하면 6배가 걸리고, 그동안 다른 장은 시작도 못 했다) */
  var PHOTO_PARALLEL = 3;
  /* 목표에 못 미치면 한 단계씩 낮춰 다시 뽑는다(느린 회선·큰 원본 대비). */
  var PHOTO_TRIES = [
    [PHOTO_MAX_SIDE, PHOTO_QUALITY],
    [1600, 0.68],
    [1280, 0.60],
    [1024, 0.50],
    [800, 0.45]
  ];
  /* v1.8.24: Supabase Storage(board-photos) 업로드 함수 */
  var UPLOAD_FN = 'upload-photo';
  var UPLOAD_MAX_LEN = 1400000; // 함수의 원본 1MB 한도 + base64 여유
  /* 폰 메모리 보호: 너무 큰 원본(25MB 초과)은 읽지 않는다.
     FileReader는 원본의 약 1.33배(base64) 문자열을 메모리에 만들고, 그 문자열을 다시
     <img>로 디코딩하므로 40~50MP 원본은 아이폰 사파리에서 탭이 강제 종료될 수 있다.
     (그런 사진은 어차피 용량 제한에 걸리므로 폰에서 읽지 않는다) */
  var PHOTO_FILE_MAX = 25 * 1024 * 1024;
  /* HEIC/HEIF(아이폰·갤럭시 기본 사진 형식)는 크롬·안드로이드 <img>가 대개 읽지 못한다.
     브라우저가 직접 못 읽을 때만 변환 라이브러리를 그때 불러온다(초기 로딩 부담 없음). */
  var HEIC_TYPE_RE = /^image\/(?:heic|heif)(?:-sequence)?$/i;
  var HEIC_EXT_RE = /\.(?:heic|heif)$/i;
  var HEIC_LIB_URL = 'vendor/heic2any.min.js';
  var HEIC_LIB_TIMEOUT = 25000;   // 1.4MB 라이브러리를 느린 회선에서 받을 시간
  var HEIC_NATIVE_TIMEOUT = 7000; // 브라우저가 직접 읽어 보는 시간
  var heicLibPromise = null;
  /* v1.8.46: 빠른 HEIC 변환 — heic-to(최신 libheif WebAssembly, 워커에서 디코딩).
     heic2any는 원본 크기(12MP) JPEG를 품질 0.92로 다시 만든 뒤 그것을 base64로 읽고
     또 디코딩해서 1600px로 줄였다(무거운 작업 3번). heic-to는 디코딩한 픽셀(ImageBitmap)을
     바로 받아 1600px 캔버스에 한 번만 그린다. 실패하면 예전 heic2any 길로 돌아간다. */
  var HEIC_FAST_LIB_URL = 'vendor/heic-to.js';
  var HEIC_FAST_LIB_TIMEOUT = 40000; // 약 3.2MB 라이브러리를 느린 회선에서 받을 시간
  var heicFastPromise = null;
  /* 이 브라우저가 HEIC를 직접(<img>로) 읽는지 — null: 아직 모름, true/false: 한 번 해 본 결과.
     못 읽는 브라우저(안드로이드 크롬 등)는 두 번째 사진부터 '직접 읽어 보기'를 건너뛴다. */
  var heicNative = null;
  var PHOTO_IDS = {
    shopping: { input: 'shopPhoto', btn: 'shopPhotoBtn', box: 'shopPhotoPreview' },
    plans: { input: 'planPhoto', btn: 'planPhotoBtn', box: 'planPhotoPreview' },
    notes: { input: 'notePhoto', btn: 'notePhotoBtn', box: 'notePhotoPreview', iconOnly: true },
    edit: { input: 'editPhotoInput', btn: 'editPhotoBtn', box: 'editPhotoPreview' }
  };
  /* 수정 시트의 사진 입력도 같은 흐름(준비→축소→data URL)을 쓴다. */

  var board = C.emptyBoard();
  /* v1.8.11: 사용자는 기기 OS로 고른다(아이폰=도리, 안드로이드=모고도리).
     설정에서 직접 고르면 userManual=true로 남겨 기기 판별보다 우선한다. */
  var cfg = { user: '모고도리', userManual: false, supa: { url: '', key: '', room: DEFAULT_ROOM }, lastSyncAt: 0 };
  var ui = {
    tab: 'shopping', shopOwner: '아무나', shopRemindTo: '모두', annYearly: true, installPrompt: null, photos: {},
    annLunar: false, annLeap: false, // v1.8.43: 기념일 추가 폼의 양력/음력·윤달 선택
    shopFilter: 'all', planFilter: 'all', doneOpen: false, todoLaterOpen: false, annPastOpen: false, planPastOpen: false, // v1.7: 필터 · 완료 접기 상태
    reactOpen: '', replyTo: null, // v1.8.19: 이모지 고르개를 연 쪽지 id · 답장 중인 원본 인용 스냅샷
    shopRepeat: { freq: 'none', days: [], day: 1 }, // v1.8.22: 추가 폼의 반복 초안
    noteQuery: '', searchOpen: false, galleryOpen: false, // v1.8.24: 쪽지 검색·사진 모아보기
    lastTab: 'shopping' // v1.8.34: 설정 탭에서 Escape로 돌아갈 직전 탭
  };
  var editState = null; // v1.7: 수정 중인 항목 { sec, id, owner, yearly, place, results, seq }
  var sync = { timer: null, pushTimer: null, inFlight: false, state: 'local', detail: '', lastError: '',
    stampPending: false, // v1.8.34: 방금 내 버전을 적었다(다음 확인 때 서버에 올릴지 판단)
    lastRemoteAt: '', lastRemoteRoom: '', knownFp: '', epoch: 0,
    inFlightPromise: null, // v1.8.28: 지금 도는 동기화의 약속(끝나면 기다리던 요청을 이어서 실행)
    pendingChain: null,    // v1.8.28: 끝나기를 기다렸다가 한 번 더 맞추는 후속 동기화
    pendingSync: false,    // v1.8.28: 그 후속 동기화가 대기 중인지
    dirty: false,          // v1.8.32: 아직 서버에 못 올린 변경이 있는지(가벼운 확인 판단)
    sigs: null,            // v1.8.32: 마지막으로 올린 보드의 구간별 가벼운 지문(전체 지문 대신)
    readPending: false,    // v1.8.37: 읽음 시각만 올릴 차례(내려받지 않고 올리기만 한다)
    pollMs: 0 }; // v1.8.23: 지금 도는 확인 주기(Realtime 연결 상태에 따라 30초/5초)

  /* ================= 저장 ================= */
  function readLS(key) {
    try { return root.localStorage ? root.localStorage.getItem(key) : null; }
    catch (e) { return null; }
  }
  function writeLS(key, value) {
    try {
      if (root.localStorage) { root.localStorage.setItem(key, value); return true; }
    } catch (e) { /* 사생활 보호 모드 등 */ }
    return false;
  }

  function loadAll() {
    var rawData = readLS(LS_DATA);
    lastBoardChars = rawData ? rawData.length : 0; // v1.8.58: 설정의 보드 크기 표시용
    if (rawData) {
      try { board = C.normalizeBoard(JSON.parse(rawData)); } catch (e) { board = C.emptyBoard(); }
    }
    var rawCfg = readLS(LS_CFG);
    if (rawCfg) {
      try {
        var c = JSON.parse(rawCfg);
        if (c && typeof c === 'object') {
          cfg.userManual = c.userManual === true;
          if (cfg.userManual) cfg.user = C.normUser(c.user);
          cfg.lastSyncAt = Number(c.lastSyncAt) || 0;
          if (c.supa && typeof c.supa === 'object') {
            cfg.supa.url = String(c.supa.url || '');
            cfg.supa.key = String(c.supa.key || '');
            cfg.supa.room = String(c.supa.room || DEFAULT_ROOM);
          }
        }
      } catch (e) { /* 무시 */ }
    }
    // 직접 고른 적이 없으면 기기 OS로 지금 사용자를 고른다.
    if (!cfg.userManual) cfg.user = deviceUser();
    loadWeather();
  }

  function deviceUser() {
    var nav = root.navigator || {};
    return C.detectDeviceUser(nav.userAgent || '', nav.maxTouchPoints);
  }

  var lastBoardChars = 0; // v1.8.58: 마지막으로 저장한 보드 JSON 길이(설정에 보드 크기로 보여 준다)
  function saveData() {
    var text = JSON.stringify(board);
    lastBoardChars = text.length;
    if (!writeLS(LS_DATA, text)) warnOnceStorage();
  }

  /* v1.8.32: 화면을 먼저 그리고 저장은 그 다음 차례로 미룬다.
     JSON.stringify(board)는 보드가 커지면(사진 포함 600KB대) 그 자체로 한 프레임을 넘기므로,
     받은 채팅·반응을 화면에 붙인 뒤에 저장해 다음 화면 표시를 막지 않게 한다.
     곧바로 써야 할 때(백그라운드로 내려가기 직전 등)는 flushSaveData()를 쓴다. */
  var saveDefer = { queued: false, run: null };
  function saveDataSoon() {
    if (saveDefer.queued) return false;
    saveDefer.queued = true;
    var run = function () {
      if (!saveDefer.queued) return false;
      saveDefer.queued = false;
      saveDefer.run = null;
      saveData();
      return true;
    };
    saveDefer.run = run;
    if (typeof root.requestAnimationFrame === 'function') {
      try {
        // 다음 그림 뒤(그린 다음 차례)에 쓴다.
        root.requestAnimationFrame(function () { setTimeout(run, 0); });
        return true;
      } catch (e) { /* 아래 setTimeout으로 넘어간다 */ }
    }
    setTimeout(run, 0);
    return true;
  }
  function flushSaveData() {
    if (!saveDefer.queued) return false;
    saveDefer.queued = false;
    saveDefer.run = null;
    saveData();
    return true;
  }
  var warnedStorage = false;
  function warnOnceStorage() {
    if (warnedStorage) return;
    warnedStorage = true;
    toast('저장 공간을 쓸 수 없어 이번 변경은 임시로만 유지돼요');
  }

  function saveCfg() {
    writeLS(LS_CFG, JSON.stringify({
      user: cfg.user, userManual: !!cfg.userManual, lastSyncAt: cfg.lastSyncAt, supa: cfg.supa
    }));
  }

  /* ================= 화면 테마 (v1.8.12) =================
     ⚙️ 설정 > 🌓 화면 테마에서 시스템·라이트·다크를 고른다.
     - 시스템(기본): <html>에 data-theme를 두지 않고 color-scheme: light dark로 두어
       기기 설정(prefers-color-scheme)을 그대로 따른다.
     - 라이트/다크: data-theme="light"|"dark"를 붙여 기기 설정과 무관하게 고정한다.
       (색은 styles.css가 [data-theme] 선택자로 같은 팔레트를 적용한다)
     - 첫 화면 깜빡임은 index.html <body> 맨 앞의 작은 인라인 스크립트가 막는다(같은 키). */
  function normTheme(v) { return THEMES.indexOf(v) >= 0 ? v : 'system'; }
  function themeMode() { return normTheme(readLS(LS_THEME)); }
  function themeRoot() {
    return (typeof document !== 'undefined' && document && document.documentElement) || null;
  }
  function applyTheme(mode) {
    var m = normTheme(mode);
    var el = themeRoot();
    if (!el) return m;
    try {
      if (m === 'system') {
        if (el.removeAttribute) el.removeAttribute('data-theme');
        if (el.style) el.style.colorScheme = 'light dark';
      } else {
        if (el.setAttribute) el.setAttribute('data-theme', m);
        if (el.style) el.style.colorScheme = m;
      }
    } catch (e) { /* 무시 */ }
    paintThemeChrome(m); // v1.8.34: 웹뷰 배경·theme-color도 같은 테마로
    return m;
  }

  /* v1.8.34: 안드로이드 standalone 웹앱은 키보드가 올라올 때 웹뷰를 먼저 줄이면서
     그 뒤쪽(html 배경·manifest background_color)을 잠깐 보여 준다. 다크인데 그 자리가
     크림색이면 번쩍임 → html 배경과 theme-color를 지금 테마의 배경색으로 맞춘다.
     이 색 값은 index.html의 첫 페인트 스크립트·manifest.json의 background_color(다크 #161214)와
     반드시 같아야 한다(check_static.py가 세 곳을 함께 검사한다). */
  var THEME_BG = { dark: '#161214', light: '#fdf6f3' };
  function themeIsDark(mode) {
    var m = normTheme(mode);
    if (m === 'dark') return true;
    if (m === 'light') return false;
    try {
      return !!(root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (e) { return false; }
  }
  function paintThemeChrome(mode) {
    var bg = themeIsDark(mode) ? THEME_BG.dark : THEME_BG.light;
    var el = themeRoot();
    if (el && el.style) { try { el.style.background = bg; } catch (e) { /* 무시 */ } }
    try {
      var meta = (typeof document !== 'undefined' && document && document.querySelector)
        ? document.querySelector('meta[name="theme-color"]') : null;
      if (meta && meta.setAttribute) meta.setAttribute('content', bg);
    } catch (e2) { /* 메타를 못 찾아도 앱은 그대로 */ }
    return bg;
  }
  function setTheme(mode) {
    var m = normTheme(mode);
    writeLS(LS_THEME, m);
    applyTheme(m);
    renderThemeButtons();
    return m;
  }
  function renderThemeButtons() {
    var cur = themeMode();
    var btns = document.querySelectorAll('[data-theme-opt]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', btns[i].getAttribute('data-theme-opt') === cur ? 'true' : 'false');
    }
    var hint = $id('themeHint');
    if (hint) {
      hint.textContent = cur === 'light' ? '항상 밝은 화면'
        : cur === 'dark' ? '항상 어두운 화면'
        : '기기 설정을 따라가요';
    }
  }

  /* ================= 글자 크기 (v1.9.41) =================
     ⚙️ 설정 > 글자 크기에서 다섯 단계를 고른다(이 폰에만 — 보드에 싣지 않는다).
     styles.css의 크기는 모두 rem(scripts/css_rem.py)이고 html 글자 크기가 16px × --fs라서
     글자·여백·버튼·말풍선·카드가 같은 비율로 커지고 작아진다. 보통(1)에서는 예전과 똑같다.
     좁은 폰(아이폰 14 Pro 393px 등)에서 '작게'를 고르면 한 줄에 더 많이 들어간다.
     첫 화면 깜빡임은 index.html의 첫 페인트 스크립트가 같은 키로 막는다. */
  var FONT_SCALES = [0.85, 0.92, 1, 1.1, 1.2];
  var FONT_SCALE_NAMES = ['아주 작게', '작게', '보통', '크게', '아주 크게'];
  function normFontScale(v) { var n = Number(v); return FONT_SCALES.indexOf(n) >= 0 ? n : 1; }
  function fontScale() { return normFontScale(readLS(LS_FONT_SCALE)); }
  function applyFontScale(v) {
    var n = normFontScale(v), el = themeRoot();
    if (el && el.style) {
      try { if (n === 1) el.style.removeProperty('--fs'); else el.style.setProperty('--fs', String(n)); } catch (e) { /* 무시 */ }
    }
    return n;
  }
  function setFontScale(v) {
    var n = normFontScale(v);
    if (n === fontScale() && readLS(LS_FONT_SCALE)) { renderFontScale(); return n; }
    var atEnd = chatAtEnd();
    writeLS(LS_FONT_SCALE, String(n));
    applyFontScale(n);
    renderFontScale();
    // 크기를 재서 그리는 것들(캐릭터 무대·입력 칸 높이·채팅 맨 아래)을 새 크기로 맞춘다
    setTimeout(function () {
      try { root.dispatchEvent(new Event('resize')); } catch (e) { /* 무시 */ }
      if ($id('noteText') && $id('noteText').value) growNoteText();
      if (atEnd) { var box = $id('noteList'); if (box && typeof box.scrollHeight === 'number') box.scrollTop = box.scrollHeight; }
    }, 30);
    return n;
  }
  function renderFontScale() {
    var cur = fontScale();
    Array.prototype.forEach.call(document.querySelectorAll('[data-fs]'), function (b) {
      b.setAttribute('aria-pressed', Number(b.getAttribute('data-fs')) === cur ? 'true' : 'false');
    });
    var hint = $id('fontScaleHint'), i = FONT_SCALES.indexOf(cur);
    if (hint) hint.textContent = FONT_SCALE_NAMES[i] + ' (' + Math.round(cur * 100) + '%) · 이 폰에만 적용돼요';
  }

  /* ================= 작은 도우미 ================= */
  function $id(id) { return document.getElementById(id); }
  function h(tag, opts, kids) {
    var node = document.createElement(tag);
    if (opts) {
      if (opts.className) node.className = opts.className;
      if (opts.text !== undefined) node.textContent = opts.text;
      if (opts.attrs) {
        Object.keys(opts.attrs).forEach(function (k) {
          var v = opts.attrs[k];
          if (v === false || v === null || v === undefined) return;
          if (k === 'value' || k === 'checked' || k === 'hidden') node[k] = v;
          else node.setAttribute(k, v);
        });
      }
      if (opts.on) {
        Object.keys(opts.on).forEach(function (ev) { node.addEventListener(ev, opts.on[ev]); });
      }
    }
    (kids || []).forEach(function (k) {
      if (k === null || k === undefined) return;
      node.appendChild(typeof k === 'string' ? document.createTextNode(k) : k);
    });
    return node;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function pad(n) { return C.pad2(n); }
  function timeHM(ts) {
    var d = new Date(ts);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function relTime(ts) {
    var diff = Date.now() - ts;
    if (diff < 0) diff = 0;
    if (diff < 60000) return '방금 전';
    if (diff < 3600000) return Math.floor(diff / 60000) + '분 전';
    if (diff < 86400000) return Math.floor(diff / 3600000) + '시간 전';
    if (diff < 7 * 86400000) return Math.floor(diff / 86400000) + '일 전';
    var d = new Date(ts);
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }
  function visible(list, sec) {
    return (list || []).filter(function (x) { return !x.deleted; });
  }
  var toastTimer = null;
  /* v1.9.49: undo를 주면 오른쪽에 '되돌리기'가 붙고 5초 동안 보인다. 그동안은 안내 글이 누름을 받아,
     살짝 빗나가도 뒤에 있는 체크·버튼이 눌리지 않는다. */
  /* undo: 누르면 할 일(단추 글자는 기본 '되돌리기', v1.9.50: label로 바꿀 수 있다) */
  function toast(msg, undo, label) {
    var el = $id('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('has-undo', !!undo);
    if (undo) {
      el.appendChild(h('button', {
        className: 'toast-undo', text: label || '되돌리기', attrs: { type: 'button' },
        on: { click: function () { el.classList.remove('show'); undo(); } }
      }));
    }
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, undo ? 5000 : 2600);
  }

  /* ================= 화면 높이 맞추기 (v1.8.18) =================
     앱 껍데기(.app)는 CSS에서 position: fixed + top/bottom 으로 '보이는 화면'에 붙어 있다
     (100vh가 기기마다 다른 높이를 가리켜 쪽지 입력창이 하단 탭바 뒤로 밀리던 문제를 없앤다).
     다만 키보드가 올라오면 안드로이드 크롬·아이폰 사파리는 '보이는 높이(visualViewport)'만
     줄이고 화면 배치는 그대로 두므로, 그때는 줄어든 높이를 --vvh로 넘겨
     입력줄이 키보드 바로 위로 내려오게 한다. 키보드가 없을 때는 손대지 않는다. */
  var VV_KEYBOARD_MIN = 100;  // 이만큼 넘게 가려지면 키보드로 본다(px)
  function syncViewportHeight() {
    var el = document.documentElement;
    if (!el || !el.style || !el.style.setProperty) return false;
    var vv = root.visualViewport;
    if (!vv) return false;
    // 손가락으로 확대한 상태에서는 높이가 줄어드는 것이 키보드 탓이 아니다.
    if (vv.scale && Math.abs(vv.scale - 1) > 0.01) return false;
    var covered = (Number(root.innerHeight) || 0) - (Number(vv.height) || 0);
    if (covered > VV_KEYBOARD_MIN) {
      el.style.setProperty('--vvh', Math.round(vv.height) + 'px');
      el.style.setProperty('--kb', Math.round(covered) + 'px'); // v1.9.49: 안내 글(토스트)이 키보드 뒤에 숨지 않게
      return true;
    }
    el.style.removeProperty('--vvh');
    el.style.removeProperty('--kb');
    return false;
  }

  /* ================= 확인 모달 (v1.8.8) =================
     브라우저 기본 확인창 대신 앱 테마(다크/라이트)에 맞는 확인 창을 띄운다.
     showConfirm({icon, title, message, confirmText, cancelText, danger}) → Promise<boolean>
     배경 클릭·Escape·취소는 false, 확인은 true로 끝난다. */
  var confirmUI = { open: false, resolve: null, prevFocus: null, queue: [] };
  /* 한글 받침 판별: '할 일'→을, '데이트'→를. 끝의 닫는 괄호·문장부호는 건너뛴다. */
  var DIGIT_KO = ['영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
  var LATIN_HAS_FINAL = { L: true, M: true, N: true, R: true }; // 엘·엠·엔·알
  function hasFinalConsonant(word) {
    var s = String(word === null || word === undefined ? '' : word);
    var i = s.length - 1;
    while (i >= 0 && /[\s」』》〉】\]\)\}’”'"?!.,…~·:;]/.test(s.charAt(i))) i--;
    if (i < 0) return false;
    var ch = s.charAt(i);
    var code = ch.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) return (code - 0xAC00) % 28 !== 0;
    if (ch >= '0' && ch <= '9') {
      var ko = DIGIT_KO[Number(ch)];
      return (ko.charCodeAt(ko.length - 1) - 0xAC00) % 28 !== 0;
    }
    return LATIN_HAS_FINAL[ch.toUpperCase()] === true;
  }
  /* 목적격 조사: josa('할 일') → '을', josa('데이트') → '를' */
  function josa(word) { return hasFinalConsonant(word) ? '을' : '를'; }

  function confirmParts() {
    return {
      layer: $id('confirmDialog'), icon: $id('confirmIcon'), title: $id('confirmTitle'),
      message: $id('confirmMessage'), ok: $id('confirmOk'), cancel: $id('confirmCancel')
    };
  }

  function fillConfirm(o) {
    var p = confirmParts();
    if (!p.layer) return;
    if (p.icon) {
      // v1.8.98: 삭제(위험) 확인은 따로 아이콘을 주지 않으면 아이콘 없이 보인다.
      var ic = o.icon || (o.danger ? '' : '❓');
      p.icon.textContent = ic;
      p.icon.hidden = !ic;
      p.icon.setAttribute('data-tone', o.danger ? 'danger' : 'normal');
    }
    if (p.title) p.title.textContent = o.title || '계속할까요?';
    if (p.message) {
      var msg = String(o.message || '');
      p.message.textContent = msg;
      p.message.hidden = !msg;
    }
    if (p.ok) {
      p.ok.textContent = o.confirmText || '확인';
      p.ok.className = 'btn confirm-ok ' + (o.danger ? 'danger' : 'primary');
    }
    if (p.cancel) p.cancel.textContent = o.cancelText || '취소';
  }

  function openConfirm(o) {
    var p = confirmParts();
    if (!p.layer || !p.ok) return false;
    confirmUI.open = true;
    fillConfirm(o);
    confirmUI.prevFocus = document.activeElement || null;
    p.layer.hidden = false;
    p.layer.setAttribute('aria-hidden', 'false');
    try { document.body.style.overflow = 'hidden'; } catch (e) { /* 무시 */ }
    // 위험한 동작은 실수로 누르지 않도록 ‘취소’에 먼저 포커스를 둔다.
    var target = o.danger ? p.cancel : p.ok;
    if (target && target.focus) { try { target.focus(); } catch (e2) { /* 무시 */ } }
    return true;
  }

  function closeConfirm(ok) {
    var p = confirmParts();
    if (!p.layer || !confirmUI.open) return;
    confirmUI.open = false;
    p.layer.hidden = true;
    p.layer.setAttribute('aria-hidden', 'true');
    // 시트를 띄운 채 확인한 경우(삭제) 시트가 아직 열려 있으면 배경 스크롤을 계속 막는다.
    try {
      // v1.8.34: 설정은 탭이므로 패널 판단에서 빠진다(수정 시트·크게 보기·사진 모아보기만).
      var stillOpen = ($id('editSheet') && $id('editSheet').classList.contains('open'))
        || ($id('lightbox') && $id('lightbox').classList.contains('open'))
        || ($id('gallerySheet') && $id('gallerySheet').classList.contains('open'));
      document.body.style.overflow = stillOpen ? 'hidden' : '';
    } catch (e) { /* 무시 */ }
    // 열기 전에 포커스가 있던 곳으로 돌려준다(사라졌으면 조용히 넘어간다).
    var prev = confirmUI.prevFocus;
    confirmUI.prevFocus = null;
    if (prev && prev !== p.layer && prev.focus) { try { prev.focus(); } catch (e2) { /* 무시 */ } }
    var resolve = confirmUI.resolve;
    confirmUI.resolve = null;
    if (typeof resolve === 'function') resolve(!!ok);
    if (confirmUI.queue.length) nextConfirm();
    // v1.8.38: 창을 닫았으니 새 버전을 기다리고 있었다면 지금이 빈틈인지 살핀다.
    else maybeApplyPendingUpdate();
  }

  function nextConfirm() {
    var next = confirmUI.queue.shift();
    if (!next) return;
    confirmUI.resolve = next.resolve;
    if (!openConfirm(next.opts || {})) {
      confirmUI.resolve = null;
      next.resolve(false);
      if (confirmUI.queue.length) nextConfirm();
    }
  }

  function showConfirm(opts) {
    var o = opts || {};
    return new Promise(function (resolve) {
      confirmUI.queue.push({ opts: o, resolve: resolve });
      // 이미 떠 있으면 줄을 서고, 끝나면 차례로 이어서 띄운다.
      if (!confirmUI.open) nextConfirm();
    });
  }

  /* ================= 예약 알림 표시 (v1.8) =================
     저장은 절대 시각(UTC ISO)이다. 화면에는 지금 기기의 지역 시각으로 보여 준다. */
  function remindMs(iso) {
    var t = Date.parse(iso);
    return isFinite(t) ? t : 0;
  }
  function fmtRemind(iso) {
    var t = remindMs(iso);
    if (!t) return '';
    var d = new Date(t);
    var now = new Date();
    var date = (d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '/')
      + (d.getMonth() + 1) + '/' + d.getDate();
    return date + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  /* UTC ISO → <input type="datetime-local"> 값(YYYY-MM-DDTHH:MM, 지역 시각) */
  function remindInputValue(iso) {
    var t = remindMs(iso);
    if (!t) return '';
    var d = new Date(t);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
      + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  /* 날짜·시간 입력값을 저장할 ISO로. 비었거나 잘못된 값은 ''
     해석은 core.normRemindAt 한 곳에서 한다(초가 없는 datetime-local 값도
     사파리에서 안전하게, 기기 지역 시각 그대로). */
  function remindFromInput(value) {
    return C.normRemindAt(value);
  }

  /* v1.8.88: 반복 할 일의 알림 기본 날짜.
     - 알림 칸이 비어 있을 때 누르면 반복 규칙에 맞는 가장 가까운 날 09:00을 미리 채운다(반복이 없으면 그대로).
     - 반복 요일·날짜를 바꾸면, 알림 날짜를 아직 직접 고치지 않았을 때만 새 규칙에 맞춰 날짜를 옮긴다(시각은 유지).
     - 미리 채운 알림은 '빼기'로 바로 지울 수 있다(달력을 열었다 닫기만 해도 알림이 남지 않게). */
  function bindRemindDefault(input, clearBtn, getRepeat) {
    var st = { autoDate: '' };
    function changed() {
      if (clearBtn) clearBtn.hidden = !String(input.value || '').trim();
      try { input.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { /* 아주 옛 브라우저 */ }
    }
    function fill() {
      if (String(input.value || '').trim()) return;
      var v = C.repeatRemindDefault(getRepeat(), '', Date.now());
      if (!v) return;
      input.value = v;
      st.autoDate = v.slice(0, 10);
      changed();
    }
    function retarget() {
      var cur = String(input.value || '');
      if (!cur || !st.autoDate || cur.slice(0, 10) !== st.autoDate) return;
      var v = C.repeatRemindDefault(getRepeat(), cur.slice(11, 16), Date.now());
      if (!v || v === cur) return;
      input.value = v;
      st.autoDate = v.slice(0, 10);
      changed();
    }
    function reset() {
      st.autoDate = '';
      if (clearBtn) clearBtn.hidden = !String(input.value || '').trim();
    }
    input.addEventListener('pointerdown', fill);
    input.addEventListener('focus', fill);
    input.addEventListener('change', function () { if (clearBtn) clearBtn.hidden = !String(input.value || '').trim(); });
    if (clearBtn) {
      clearBtn.hidden = !String(input.value || '').trim();
      clearBtn.addEventListener('click', function () {
        input.value = '';
        st.autoDate = '';
        changed();
      });
    }
    return { fill: fill, retarget: retarget, reset: reset, autoDate: function () { return st.autoDate; } };
  }

  /* ================= 반복 할 일 (v1.8.22) =================
     추가 폼(＋ 옵션)과 수정 시트가 같은 모양을 쓴다: 안 함 · 매일 · 매주 · 매달
     매주는 요일 칩(일~토) 다중 선택, 매달은 1~31일 고르기. */
  var REPEAT_OPTIONS = [['none', '안 함'], ['daily', '매일'], ['weekly', '매주'], ['monthly', '매달']];
  var DAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

  /* 매달 날짜 입력값을 1~31로 다듬는다 */
  function repeatDayValue(v) {
    var d = Math.floor(Number(v));
    if (!isFinite(d)) return 1;
    return d < 1 ? 1 : (d > 31 ? 31 : d);
  }

  /* 1~31일 <option> 채우기(폼의 select는 비어 있게 두고 앱이 채운다) */
  function fillRepeatDaySelect(el) {
    if (!el || (el.childNodes && el.childNodes.length)) return;
    for (var i = 1; i <= 31; i++) {
      var o = document.createElement('option');
      o.value = String(i);
      o.textContent = i + '일';
      el.appendChild(o);
    }
  }

  /* 추가 폼의 반복 초안(ui.shopRepeat)을 반복 값으로 */
  function shopRepeatValue() {
    var d = ui.shopRepeat;
    if (!d) return null;
    if (d.freq === 'daily') return { freq: 'daily' };
    if (d.freq === 'weekly') return { freq: 'weekly', days: d.days.slice() };
    if (d.freq === 'monthly') return { freq: 'monthly', day: d.day };
    return null;
  }

  /* 추가 폼의 반복 UI를 초안에 맞춰 다시 그린다(숨김·눌림·날짜값) */
  function renderShopRepeatDraft() {
    var d = ui.shopRepeat;
    setPressed('#shopRepeat [data-repeat]', 'data-repeat', d.freq);
    Array.prototype.forEach.call(document.querySelectorAll('#shopRepeatDays [data-day]'), function (btn) {
      var day = Number(btn.getAttribute('data-day'));
      btn.setAttribute('aria-pressed', d.days.indexOf(day) >= 0 ? 'true' : 'false');
    });
    var daysRow = $id('shopRepeatDaysRow'), dayRow = $id('shopRepeatDayRow');
    if (daysRow) daysRow.hidden = d.freq !== 'weekly';
    if (dayRow) dayRow.hidden = d.freq !== 'monthly';
    var sel = $id('shopRepeatDay');
    if (sel) sel.value = String(d.day);
    if (shopRemindCtl) shopRemindCtl.retarget(); // v1.8.88
  }
  var shopRemindCtl = null;

  /* v1.9.49: 옵션을 접어도 고른 값은 그대로 저장된다. 대신 접힌 줄에 무엇을 골랐는지 보여 준다. */
  function paintShopOptHint() {
    var hint = document.querySelector('#shopOptToggle .opt-hint'), box = $id('shopOptions');
    if (!hint || !box) return;
    var set = [];
    if (box.hidden) {
      var at = remindFromInput(val('shopRemind')), rp = C.formatRepeatLabel(shopRepeatValue());
      if (ui.shopOwner !== '아무나') set.push(ui.shopOwner);
      if (val('shopMemo').trim()) set.push('메모');
      if (rp) set.push(rp);
      if (at) set.push('⏰ ' + fmtRemind(at));
      if (ui.photos.shopping) set.push('사진');
    }
    hint.classList.toggle('on', !!set.length);
    hint.textContent = set.length ? set.join(' · ') : '담당자 · 메모 · 반복 · 알림 · 사진';
  }
  function setShopOwner(owner) {
    ui.shopOwner = owner;
    setPressed('#shopOwner [data-owner]', 'data-owner', owner);
  }

  function resetShopRepeatDraft() {
    ui.shopRepeat = { freq: 'none', days: [], day: ui.shopRepeat ? ui.shopRepeat.day : 1 };
    renderShopRepeatDraft();
  }

  /* ================= 사진 1장 첨부 ================= */
  function readAsDataURL(file) {
    return new Promise(function (resolve) {
      if (!root.FileReader) { resolve(''); return; }
      try {
        var reader = new root.FileReader();
        reader.onload = function () { resolve(String(reader.result || '')); };
        reader.onerror = function () { resolve(''); };
        reader.readAsDataURL(file);
      } catch (e) { resolve(''); }
    });
  }

  /* 캔버스 한 번 그려서 data URL로 뽑기 (WebP를 만들 수 있으면 WebP, 아니면 JPEG)
     v1.8.55: 아이폰 사파리는 WebP로 저장하지 못해 toDataURL('image/webp')가 수 MB짜리 PNG를 만든다.
     예전에는 그 PNG를 만들고 버린 뒤 JPEG를 다시 만들었고, 줄이는 단계마다 되풀이했다.
     이제 처음 한 번 1×1 캔버스로 WebP를 만들 수 있는지 보고, 못 하면 곧바로 JPEG로 만든다.
     (안드로이드 크롬은 WebP 그대로 — JPEG로 바꾸면 빨라지는 만큼 파일이 커져 이득이 없었다) */
  var canWebp = null;
  function webpEncodable() {
    if (canWebp !== null) return canWebp;
    canWebp = false;
    try {
      var c = document.createElement('canvas');
      c.width = 1; c.height = 1;
      canWebp = String(c.toDataURL('image/webp', 0.8) || '').indexOf('data:image/webp') === 0;
    } catch (e) { canWebp = false; }
    return canWebp;
  }

  /* v1.8.75: 그린 캔버스가 '흰 바탕만' 남았는지 본다.
     아이폰 사파리는 방금 찍은 큰 사진을 아직 다 풀지 못했거나 캔버스 메모리가 모자라면
     drawImage가 오류 없이 아무것도 그리지 않는다 → 흰 바탕만 남아 하얀 사진(썸네일)이 올라갔다.
     5×5 지점을 찍어 모두 정확히 흰색(255,255,255)이면 그리기 실패로 본다(실제 사진은 잡티가 있어
     25곳이 모두 255일 일이 거의 없다). 읽을 수 없는 환경이면 판단하지 않는다(false). */
  var photoDraw = { blank: 0, retried: 0 }; // v1.8.75: 점검용
  function canvasLooksBlank(ctx, tw, th) {
    if (!ctx || typeof ctx.getImageData !== 'function') return false;
    try {
      for (var gy = 0; gy < 5; gy++) {
        for (var gx = 0; gx < 5; gx++) {
          var x = Math.min(tw - 1, Math.floor((gx + 0.5) * tw / 5));
          var y = Math.min(th - 1, Math.floor((gy + 0.5) * th / 5));
          var d = ctx.getImageData(x, y, 1, 1).data;
          if (!d || d.length < 3) return false;
          if (d[0] !== 255 || d[1] !== 255 || d[2] !== 255) return false;
        }
      }
      return true;
    } catch (e) { return false; }
  }

  /* v1.8.75: 다 쓴 캔버스를 바로 비운다 — 아이폰은 캔버스 메모리 한도가 작아
     여러 단계로 줄이다 보면 다음 캔버스가 빈 채로 그려진다. */
  function releaseCanvas(canvas) {
    try { canvas.width = 0; canvas.height = 0; } catch (e) { /* 무시 */ }
  }

  /* 그림이 다 풀린 뒤에 그리도록 기다린다(img.decode가 없으면 조금 쉬었다가). */
  function photoDecoded(img) {
    return new Promise(function (resolve) {
      var done = false;
      function fin() { if (!done) { done = true; resolve(); } }
      setTimeout(fin, 1200);
      try {
        if (img && typeof img.decode === 'function') { img.decode().then(fin, function () { setTimeout(fin, 150); }); return; }
      } catch (e) { /* 아래로 */ }
      setTimeout(fin, 150);
    });
  }

  function drawPhoto(img, maxSide, quality, allowBlank) {
    var w = img.naturalWidth || img.width || 0;
    var h = img.naturalHeight || img.height || 0;
    if (!w || !h) return '';
    var scale = Math.min(1, maxSide / Math.max(w, h));
    var tw = Math.max(1, Math.round(w * scale));
    var th = Math.max(1, Math.round(h * scale));
    var canvas = document.createElement('canvas');
    if (!canvas || !canvas.getContext) return '';
    canvas.width = tw;
    canvas.height = th;
    var ctx = canvas.getContext('2d');
    if (!ctx || !ctx.drawImage) return '';
    // 투명 PNG를 JPEG로 바꿀 때 검게 나오지 않도록 흰 바탕을 먼저 깐다
    try {
      if (ctx.fillStyle !== undefined) ctx.fillStyle = '#ffffff';
      if (ctx.fillRect) ctx.fillRect(0, 0, tw, th);
    } catch (e) { /* 무시 */ }
    ctx.drawImage(img, 0, 0, tw, th);
    if (!allowBlank && canvasLooksBlank(ctx, tw, th)) { photoDraw.blank += 1; releaseCanvas(canvas); return ''; } // v1.8.75
    var out = '';
    if (webpEncodable()) {
      try { out = String(canvas.toDataURL('image/webp', quality) || ''); } catch (e2) { out = ''; }
    }
    if (out.indexOf('data:image/webp') !== 0) {
      try { out = String(canvas.toDataURL('image/jpeg', quality) || ''); } catch (e3) { out = ''; }
    }
    releaseCanvas(canvas); // v1.8.75
    return out.indexOf('data:image/') === 0 ? out : '';
  }

  /* 읽어 둔 그림(<img>·ImageBitmap)을 1600px·품질 0.82로 뽑고, 450KB를 넘으면 한 단계씩 더 줄인다. */
  function encodeBestPhoto(img, allowBlank) {
    var best = '';
    var tries = PHOTO_TRIES;
    try {
      for (var i = 0; i < tries.length; i++) {
        var out = drawPhoto(img, tries[i][0], tries[i][1], allowBlank);
        if (!out) continue;
        if (!best || out.length < best.length) best = out;
        if (out.length <= PHOTO_TARGET) { best = out; break; }
      }
    } catch (e) { best = best || ''; }
    return best;
  }

  /* 그림을 읽어 1600px·품질 0.82로 줄이고, 450KB를 넘으면 한 단계씩 더 줄인다.
     waitMs를 주면 그 시간까지만 기다린다(HEIC를 브라우저가 못 읽을 때 빨리 넘어가려고). */
  function shrinkPhoto(dataUrl, waitMs) {
    return new Promise(function (resolve) {
      if (!root.Image || !document.createElement) { resolve(''); return; }
      var img = new root.Image();
      var settled = false;
      function finish(value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      }
      var timer = setTimeout(function () { finish(''); }, Number(waitMs) > 0 ? Number(waitMs) : 9000);
      img.onload = function () {
        var out = encodeBestPhoto(img);
        if (out || settled) { finish(out); return; }
        // v1.8.75: 그리기가 비어 나왔으면(아이폰) 그림이 다 풀린 뒤 한 번 더
        photoDraw.retried += 1;
        /* 두 번째는 흰 그림도 받아들인다 — 정말 하얀 사진(흰 화면 캡처 등)도 보낼 수 있게 */
        photoDecoded(img).then(function () { finish(encodeBestPhoto(img, true)); });
      };
      img.onerror = function () { finish(''); };
      try { img.src = dataUrl; } catch (e) { finish(''); }
    });
  }

  /* HEIC/HEIF 파일인지: 형식(MIME)이 비어 있거나 엉뚱해도 확장자로 한 번 더 본다. */
  function isHeicFile(file) {
    if (!file) return false;
    if (HEIC_TYPE_RE.test(String(file.type || '').trim())) return true;
    var name = String(file.name || '').trim();
    return !!name && HEIC_EXT_RE.test(name);
  }

  /* vendor 스크립트 한 개를 <script>로 불러 전역 이름(globalName)의 값을 돌려준다. */
  function loadVendorScript(url, globalName, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (!document || !document.createElement) { reject(new Error('no document')); return; }
      var done = false;
      function finish(fn, value) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        fn(value);
      }
      var timer = setTimeout(function () { finish(reject, new Error('timeout')); }, timeoutMs);
      var script = document.createElement('script');
      script.onload = function () {
        if (root[globalName]) finish(resolve, root[globalName]);
        else finish(reject, new Error('empty'));
      };
      script.onerror = function () { finish(reject, new Error('load')); };
      script.src = url;
      try {
        var parent = document.head || document.body;
        if (!parent) { finish(reject, new Error('no parent')); return; }
        parent.appendChild(script);
      } catch (e) { finish(reject, e); }
    });
  }

  /* vendor/heic2any.min.js 를 필요할 때 한 번만 불러온다(v1.8.46부터는 heic-to가 실패할 때의 예비). */
  function loadHeicLib() {
    if (root.heic2any) return Promise.resolve(root.heic2any);
    if (heicLibPromise) return heicLibPromise;
    heicLibPromise = loadVendorScript(HEIC_LIB_URL, 'heic2any', HEIC_LIB_TIMEOUT);
    // 실패한 약속을 캐시에 남기지 않는다(다음 사진에서 다시 시도).
    heicLibPromise.then(null, function () { heicLibPromise = null; });
    return heicLibPromise;
  }

  /* v1.8.46: vendor/heic-to.js(전역 HeicTo)를 필요할 때 한 번만 불러온다. */
  function loadHeicFastLib() {
    if (typeof root.HeicTo === 'function') return Promise.resolve(root.HeicTo);
    if (heicFastPromise) return heicFastPromise;
    heicFastPromise = loadVendorScript(HEIC_FAST_LIB_URL, 'HeicTo', HEIC_FAST_LIB_TIMEOUT);
    heicFastPromise.then(null, function () { heicFastPromise = null; });
    return heicFastPromise;
  }

  /* v1.8.44: 쪽지 탭에 들어오면 heic2any(약 1.4MB)를 조용히 미리 받아 둔다(세션당 1회).
     첫 HEIC 사진을 골라도 라이브러리 다운로드를 기다리지 않게 한다.
     유휴 시간(requestIdleCallback)에 하고, 오프라인·실패는 그냥 무시한다. */
  var heicPreloadArmed = false;

  /* v1.8.46: 애플 사파리(아이폰·아이패드·맥)는 HEIC를 직접 읽으므로 변환기를 미리 받지 않는다.
     (추측일 뿐이라, 실제로 못 읽으면 사진을 고를 때 그대로 변환기를 받아 쓴다) */
  function likelyNativeHeic() {
    var ua = String((root.navigator && root.navigator.userAgent) || '');
    if (/Android/i.test(ua)) return false;
    if (/iPhone|iPad|iPod/i.test(ua)) return true;
    return /Safari/i.test(ua) && /Macintosh/i.test(ua) && !/Chrome|Chromium|Edg|Firefox/i.test(ua);
  }

  /* v1.8.47: 변환기 예열용 64×64 HEIC(403바이트). heic-to는 처음 디코딩할 때 워커를 띄우고
     WebAssembly를 준비하느라 시간이 더 걸리므로, 사진을 고르기 전에 이것으로 한 번 돌려 둔다. */
  var HEIC_WARM_B64 = 'AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAVZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABegABAAAAAAAAABkAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA1mlwcnAAAAC3aXBjbwAAAHhodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQArQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbqSSmubgIaDAgAAAMAyAAAAwAIQGIAAQAHRAHBcrAiQAAAABNjb2xybmNseAABAA0ABoAAAAAUaXNwZQAAAAAAAABAAAAAQAAAABBwaXhpAAAAAAMICAgAAAAXaXBtYQAAAAAAAAABAAEEgQIDBAAAACFtZGF0AAAAFSgBrxmA93yFN7T5JMf6Jy/GBXi0cA==';
  var heicWarmed = false;

  function warmHeicFastLib(lib) {
    if (heicWarmed || typeof lib !== 'function' || typeof root.atob !== 'function' || typeof root.Blob !== 'function') return null;
    heicWarmed = true;
    var raw = root.atob(HEIC_WARM_B64), bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return lib({ blob: new root.Blob([bytes], { type: 'image/heic' }), type: 'bitmap' }).then(function (bm) {
      try { if (bm && typeof bm.close === 'function') bm.close(); } catch (e) { /* 무시 */ }
      return true;
    }, function () { return false; });
  }

  function preloadHeicLib() {
    if (heicPreloadArmed) return false;
    /* v1.8.46: 미리 받는 것은 빠른 변환기(heic-to)다. HEIC를 직접 읽는 브라우저(아이폰 사파리)로
       이미 확인됐으면 변환기가 필요 없으니 받지 않는다. */
    if (typeof root.HeicTo === 'function' || heicNative === true || likelyNativeHeic()) { heicPreloadArmed = true; return false; }
    heicPreloadArmed = true;
    function run() {
      // v1.8.47: 받은 뒤 아주 작은 HEIC를 한 번 디코딩해 워커·WebAssembly 준비를 미리 끝내 둔다.
      loadHeicFastLib().then(warmHeicFastLib).then(null, function () { /* 오프라인·실패는 무시 */ });
    }
    var idle = root.requestIdleCallback;
    if (typeof idle === 'function') {
      try { idle(function () { run(); }, { timeout: 4000 }); return true; } catch (e) { /* 아래로 */ }
    }
    if (typeof root.setTimeout === 'function') {
      try { root.setTimeout(run, 1200); return true; } catch (e) { /* 무시 */ }
    }
    return false;
  }

  /* HEIC/HEIF → JPEG data URL (여러 장이면 첫 장). */
  function convertHeic(file) {
    return loadHeicLib().then(function (lib) {
      // 번들 형식에 따라 default로 들어오는 경우가 있다
      if (typeof lib !== 'function' && lib && typeof lib.default === 'function') lib = lib.default;
      if (typeof lib !== 'function') throw new Error('lib');
      return lib({ blob: file, toType: 'image/jpeg', quality: 0.92 });
    }).then(function (res) {
      var blob = (res && res.length) ? res[0] : res;
      if (!blob) throw new Error('empty');
      return readAsDataURL(blob);
    });
  }

  /* v1.8.46: HEIC/HEIF → (heic-to로 디코딩한 ImageBitmap) → 1600px WebP/JPEG data URL.
     원본 크기 JPEG·base64를 거치지 않는다. 못 하면 '' 또는 실패(부르는 쪽이 예전 길로 간다). */
  function convertHeicFast(file) {
    return loadHeicFastLib().then(function (lib) {
      if (typeof lib !== 'function') throw new Error('lib');
      return lib({ blob: file, type: 'bitmap' });
    }).then(function (bitmap) {
      if (!bitmap) return '';
      var out = encodeBestPhoto(bitmap);
      try { if (typeof bitmap.close === 'function') bitmap.close(); } catch (e) { /* 무시 */ }
      return C.safePhoto(out);
    });
  }

  /* 예전 길: heic2any → 원본 JPEG data URL → 축소 */
  function convertHeicLegacy(file) {
    return convertHeic(file).then(function (jpegUrl) {
      return shrinkPhoto(jpegUrl).then(function (small) {
        return C.safePhoto(small) || C.safePhoto(jpegUrl);
      });
    });
  }

  /* v1.8.46: HEIC 한 장 준비.
     1) 이 브라우저가 HEIC를 직접 읽을 수도 있으면(아직 모르거나 읽는다고 확인됨) blob: 주소로
        읽어 본다 — 예전처럼 파일 전체를 base64 문자열로 만들지 않는다.
        한 번 못 읽었으면 heicNative=false로 기억해 다음 사진부터는 건너뛴다.
     2) 못 읽으면 heic-to(빠른 길) → 그래도 안 되면 heic2any(예전 길). */
  var HEIC_THUMB_FIRST_WAIT = 700; // v1.8.47: 본 사진 변환 전에 썸네일을 기다리는 최대 시간(ms)

  function prepareHeic(file, onConvert, thumbFirst) {
    var tryNative;
    if (heicNative === false) {
      tryNative = Promise.resolve('');
    } else {
      var blobUrl = objectUrlOf(file);
      tryNative = blobUrl
        ? shrinkPhoto(blobUrl, HEIC_NATIVE_TIMEOUT).then(function (out) {
          revokeObjectUrl(blobUrl);
          return out;
        }, function () { revokeObjectUrl(blobUrl); return ''; })
        : readAsDataURL(file).then(function (dataUrl) { return shrinkPhoto(dataUrl, HEIC_NATIVE_TIMEOUT); });
    }
    return tryNative.then(function (shrunk) {
      var kept = C.safePhoto(shrunk);
      if (kept) { heicNative = true; return kept; }
      heicNative = false;
      onConvert();
      /* v1.8.47: heic-to는 워커 하나에서 차례로 디코딩한다. 본 사진(1~2초)을 먼저 넣으면
         미리보기용 썸네일이 그 뒤에 줄을 서므로, 썸네일을 잠깐(최대 0.7초) 먼저 끝내게 한다. */
      var waitThumb = thumbFirst ? withTimeoutOr(thumbFirst, HEIC_THUMB_FIRST_WAIT, '') : Promise.resolve('');
      return waitThumb.then(function () { return convertHeicFast(file); }).then(function (fast) {
        return fast || convertHeicLegacy(file);
      }, function () {
        return convertHeicLegacy(file);
      });
    }).then(null, function () { return ''; });
  }

  /* 파일을 가리키는 blob 주소(URL.createObjectURL). 못 만들면 빈 값 → 예전 길로 간다. */
  function objectUrlOf(file) {
    try {
      var U = root.URL;
      if (U && typeof U.createObjectURL === 'function') return String(U.createObjectURL(file) || '');
    } catch (e) { /* createObjectURL 미지원·실패 */ }
    return '';
  }

  function revokeObjectUrl(url) {
    try {
      var U = root.URL;
      if (url && U && typeof U.revokeObjectURL === 'function') U.revokeObjectURL(url);
    } catch (e) { /* 무시 */ }
  }

  /* ================= HEIC 내장 JPEG 썸네일 (v1.8.44 · v1.8.45) =================
     아이폰 HEIC 사진은 미리보기용 JPEG 썸네일을 품고 있다. 보통은 파일 앞부분이지만
     기기에 따라 사진 데이터 뒤(파일 끝쪽)에 두기도 한다.
     파일 전체(수 MB)를 읽지 않고 앞 512KB를 잘라 그 JPEG를 그대로 꺼내면,
     heic2any 변환(1~3초)을 기다리지 않고 곧바로(수십 ms) 미리보기를 띄울 수 있다.
     v1.8.45: 앞에서 못 찾으면 뒤 512KB까지 한 번 더 본다.
     꺼낸 blob: 주소는 화면 전용이며 localStorage·DB·broadcast에 넣지 않는다(v1.8.33 규칙).
     고화질 변환(preparePhoto)이 끝나면 그 주소로 갈아 끼우고 이 썸네일은 정리한다. */
  var THUMB_SCAN_BYTES = 512 * 1024; // 앞·뒤 각각 살펴볼 바이트
  var THUMB_MIN_BYTES = 1024;        // 1KB보다 작은 조각은 썸네일로 보지 않는다

  /* 파일의 [from, to) 구간 바이트 — arrayBuffer()가 있으면 그걸로, 없으면 FileReader로. */
  function readSliceBuffer(file, from, to) {
    var part = file;
    try { if (file && typeof file.slice === 'function') part = file.slice(from, to); } catch (e) { part = file; }
    if (!part) return Promise.resolve(null);
    if (typeof part.arrayBuffer === 'function') {
      return part.arrayBuffer().then(function (buf) { return buf || null; }, function () { return null; });
    }
    return new Promise(function (resolve) {
      if (!root.FileReader) { resolve(null); return; }
      try {
        var reader = new root.FileReader();
        reader.onload = function () { resolve(reader.result || null); };
        reader.onerror = function () { resolve(null); };
        reader.readAsArrayBuffer(part);
      } catch (e) { resolve(null); }
    });
  }

  /* 파일 앞부분 512KB. */
  function readHeadBuffer(file) { return readSliceBuffer(file, 0, THUMB_SCAN_BYTES); }

  /* 파일 뒷부분 512KB — 앞에서 못 찾았을 때만 부른다.
     앞 512KB보다 크지 않은 파일은 이미 앞에서 다 읽었으니 두 번 읽지 않는다. */
  function readTailBuffer(file) {
    var size = 0;
    try { size = Number(file && file.size) || 0; } catch (e) { size = 0; }
    if (size <= THUMB_SCAN_BYTES) return Promise.resolve(null);
    return readSliceBuffer(file, Math.max(0, size - THUMB_SCAN_BYTES), size);
  }

  /* 바이트 안에서 가장 큰 JPEG 조각(FF D8 FF … FF D9)을 찾는다. 없으면 null.
     한 번만 훑는 선형 탐색이라, 앞 512KB가 무엇으로 채워져 있어도 느려지지 않는다. */
  function jpegRangeIn(bytes) {
    var best = null, start = -1, len = bytes.length;
    for (var i = 0; i + 1 < len; i++) {
      if (bytes[i] !== 0xFF) continue;
      if (i + 2 < len && bytes[i + 1] === 0xD8 && bytes[i + 2] === 0xFF) {
        start = i;   // SOI — 여기서부터 한 장이 시작된다
        i += 1;
        continue;
      }
      if (bytes[i + 1] === 0xD9 && start >= 0) {
        var size = i + 2 - start;
        if (size >= THUMB_MIN_BYTES && (!best || size > best.size)) best = { start: start, end: i + 2, size: size };
        start = -1;
        i += 1;
      }
    }
    return best;
  }

  /* 바이트 안에서 가장 큰 JPEG 조각을 그대로 image/jpeg blob: 주소로 만든다. 없으면 ''. */
  function jpegBlobUrl(buf) {
    if (!buf) return '';
    var bytes;
    try { bytes = new Uint8Array(buf); } catch (e) { return ''; }
    if (!bytes || !bytes.length) return '';
    var range = jpegRangeIn(bytes);
    if (!range) return '';
    var blob;
    try {
      var B = root.Blob;
      if (typeof B !== 'function') return '';
      var part = (typeof bytes.slice === 'function') ? bytes.slice(range.start, range.end) : bytes.subarray(range.start, range.end);
      blob = new B([part], { type: 'image/jpeg' });
    } catch (e) { return ''; }
    return blob ? objectUrlOf(blob) : '';
  }

  /* HEIC/HEIF 파일 → 내장 JPEG 썸네일의 화면용 blob: 주소(없으면 '').
     아이폰 HEIC는 썸네일 JPEG를 파일 앞머리에 두는 것이 보통이지만, 기기에 따라
     사진 데이터(mdat) 뒤인 파일 끝쪽에 두기도 한다. 그래서 앞 512KB에서 못 찾았고
     파일이 512KB보다 크면 뒤 512KB도 같은 선형 탐색으로 한 번 더 훑는다(v1.8.45).
     앞 512KB 이하 파일은 앞 한 번만 읽는다. mdat의 우연한 바이트열을 잘라 냈더라도
     <img>의 onerror가 기존 ⏳ 폴백으로 넘어가므로 화면은 그대로 안전하다.
     읽기·탐색은 비동기라 화면을 막지 않는다. Blob·createObjectURL을 못 쓰는 환경은 ''. */
  function extractEmbeddedJpeg(file) {
    if (!file) return Promise.resolve('');
    var size = 0;
    try { size = Number(file.size) || 0; } catch (e) { size = 0; }
    return readHeadBuffer(file).then(function (buf) {
      var found = jpegBlobUrl(buf);
      if (found || size <= THUMB_SCAN_BYTES) return found; // 찾았거나 더 볼 게 없다 → 한 번만 읽는다
      return readTailBuffer(file).then(function (tail) { return jpegBlobUrl(tail); });
    }).then(null, function () { return ''; });
  }

  /* ================= HEIC 내장 HEVC 썸네일 (v1.8.47) =================
     갤럭시 HEIC에는 JPEG 썸네일이 없다. 대신 HEIF 규격의 썸네일 그림(item, 'thmb' 참조)이
     HEVC로 들어 있다(예: 본 사진 5712×4284 = 512px 조각 108개, 썸네일 512×384 · 17KB 1장).
     본 사진 전체를 디코딩(1~2초)하지 않고:
       1) 파일 맨 위 상자들의 머리만 읽어 'meta' 상자를 찾고(갤럭시는 사진 데이터 뒤에 둔다),
       2) meta에서 대표 그림(pitm)을 가리키는 썸네일 item의 위치(iloc)·속성(ipco/ipma)을 찾아,
       3) 그 썸네일만 담은 작은 HEIF 파일을 새로 만들어 heic-to로 디코딩한다(조각 1개 · 수십 ms).
     규격에 맞지 않거나 썸네일이 없으면 ''를 돌려주고, 부르는 쪽은 예전 길(JPEG 찾기·⏳)로 간다.
     결과 주소는 화면 전용 blob:이며 저장·broadcast에 넣지 않는다(v1.8.33 규칙 그대로). */
  var HEIF_META_MAX = 1024 * 1024;  // meta 상자는 보통 수 KB — 이보다 크면 읽지 않는다
  var HEIF_THUMB_MAX = 512 * 1024;  // 썸네일 데이터 상한
  var HEIF_TOP_BOXES = 16;          // 맨 위 상자를 이만큼까지만 훑는다

  function heifU32(b, p) { return ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3]; }
  function heifU16(b, p) { return (b[p] << 8) + b[p + 1]; }
  function heifUN(b, p, n) {
    var v = 0;
    for (var i = 0; i < n; i++) v = v * 256 + b[p + i];
    return v;
  }
  function heifType(b, p) {
    return String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
  }

  /* b[start, end) 안의 상자 목록: [{ type, start, body, end }] */
  function heifBoxes(b, start, end) {
    var out = [], p = start;
    while (p + 8 <= end && out.length < 4096) {
      var size = heifU32(b, p), hdr = 8;
      if (size === 1) { size = heifUN(b, p + 8, 8); hdr = 16; }
      else if (size === 0) size = end - p;
      if (size < hdr || p + size > end) break;
      out.push({ type: heifType(b, p + 4), start: p, body: p + hdr, end: p + size });
      p += size;
    }
    return out;
  }
  function heifFind(list, type) {
    for (var i = 0; i < list.length; i++) if (list[i].type === type) return list[i];
    return null;
  }

  /* 파일 맨 위 상자 머리를 차례로 읽어 meta 상자 바이트를 돌려준다(없으면 null). */
  function readHeifMeta(file) {
    var size = 0;
    try { size = Number(file && file.size) || 0; } catch (e) { size = 0; }
    var pos = 0, n = 0;
    function step() {
      if (pos + 8 > size || n++ >= HEIF_TOP_BOXES) return Promise.resolve(null);
      return readSliceBuffer(file, pos, Math.min(size, pos + 16)).then(function (buf) {
        if (!buf) return null;
        var h = new Uint8Array(buf);
        if (h.length < 8) return null;
        var len = heifU32(h, 0);
        if (len === 1 && h.length >= 16) len = heifUN(h, 8, 8);
        else if (len === 0) len = size - pos;
        if (len < 8 || pos + len > size) return null;
        var type = heifType(h, 4);
        if (n === 1 && type !== 'ftyp') return null; // HEIF는 ftyp로 시작한다
        if (type === 'meta') {
          if (len > HEIF_META_MAX) return null;
          return readSliceBuffer(file, pos, pos + len).then(function (m) { return m ? new Uint8Array(m) : null; });
        }
        pos += len;
        return step();
      });
    }
    return step().then(null, function () { return null; });
  }

  /* meta 바이트 → 썸네일 정보 { extents:[[off,len]], props:[Uint8Array], essential:[bool] } 또는 null */
  function heifThumbInfo(m) {
    var top = heifBoxes(m, 0, m.length);
    var meta = heifFind(top, 'meta');
    if (!meta) return null;
    var kids = heifBoxes(m, meta.body + 4, meta.end); // meta는 FullBox(version·flags 4바이트)
    var pitm = heifFind(kids, 'pitm'), iinf = heifFind(kids, 'iinf'), iloc = heifFind(kids, 'iloc');
    var iref = heifFind(kids, 'iref'), iprp = heifFind(kids, 'iprp');
    if (!pitm || !iinf || !iloc || !iref || !iprp) return null;
    var primary = m[pitm.body] === 0 ? heifU16(m, pitm.body + 4) : heifU32(m, pitm.body + 4);

    // 1) 대표 그림을 가리키는 썸네일(thmb) 후보
    var refVer = m[iref.body], w = refVer === 0 ? 2 : 4, thumbs = [];
    heifBoxes(m, iref.body + 4, iref.end).forEach(function (r) {
      if (r.type !== 'thmb') return;
      var from = heifUN(m, r.body, w), cnt = heifU16(m, r.body + w);
      for (var i = 0; i < cnt; i++) {
        if (heifUN(m, r.body + w + 2 + i * w, w) === primary) { thumbs.push(from); break; }
      }
    });
    if (!thumbs.length) return null;

    // 2) 후보 중 HEVC('hvc1') item
    var types = {};
    var infVer = m[iinf.body];
    var infStart = iinf.body + 4 + (infVer === 0 ? 2 : 4);
    heifBoxes(m, infStart, iinf.end).forEach(function (e) {
      if (e.type !== 'infe') return;
      var v = m[e.body];
      if (v < 2) return;
      var idLen = v === 2 ? 2 : 4;
      var id = heifUN(m, e.body + 4, idLen);
      types[id] = heifType(m, e.body + 4 + idLen + 2);
    });
    var thumbId = 0;
    for (var t = 0; t < thumbs.length; t++) { if (types[thumbs[t]] === 'hvc1') { thumbId = thumbs[t]; break; } }
    if (!thumbId) return null;

    // 3) 위치(iloc) — 파일 안 절대 위치(construction_method 0)만 받는다
    var lv = m[iloc.body], q = iloc.body + 4;
    var offSize = m[q] >> 4, lenSize = m[q] & 15, baseSize = m[q + 1] >> 4;
    var idxSize = (lv === 1 || lv === 2) ? (m[q + 1] & 15) : 0;
    q += 2;
    var count = lv < 2 ? heifU16(m, q) : heifU32(m, q);
    q += lv < 2 ? 2 : 4;
    var extents = null;
    for (var c = 0; c < count && q < iloc.end; c++) {
      var id = lv < 2 ? heifU16(m, q) : heifU32(m, q);
      q += lv < 2 ? 2 : 4;
      var method = 0;
      if (lv === 1 || lv === 2) { method = heifU16(m, q) & 15; q += 2; }
      q += 2; // data_reference_index
      var base = heifUN(m, q, baseSize); q += baseSize;
      var ec = heifU16(m, q); q += 2;
      var list = [];
      for (var e2 = 0; e2 < ec; e2++) {
        q += idxSize;
        var off = heifUN(m, q, offSize); q += offSize;
        var len = heifUN(m, q, lenSize); q += lenSize;
        list.push([base + off, len]);
      }
      if (id === thumbId) { extents = (method === 0) ? list : null; break; }
    }
    if (!extents || !extents.length) return null;
    var total = 0;
    extents.forEach(function (x) { total += x[1]; });
    if (!(total > 0) || total > HEIF_THUMB_MAX) return null;

    // 4) 속성(ipco) 중 썸네일에 붙은 것(ipma) — 순서·필수 표시 그대로
    var pk = heifBoxes(m, iprp.body, iprp.end);
    var ipco = heifFind(pk, 'ipco'), ipma = heifFind(pk, 'ipma');
    if (!ipco || !ipma) return null;
    var props = heifBoxes(m, ipco.body, ipco.end);
    var mv = m[ipma.body], flags = m[ipma.body + 3], p = ipma.body + 4;
    var entries = heifU32(m, p); p += 4;
    var out = null;
    for (var k = 0; k < entries && p < ipma.end; k++) {
      var iid = mv < 1 ? heifU16(m, p) : heifU32(m, p);
      p += mv < 1 ? 2 : 4;
      var na = m[p]; p += 1;
      var assoc = [];
      for (var a = 0; a < na; a++) {
        var val, idx, ess;
        if (flags & 1) { val = heifU16(m, p); p += 2; idx = val & 0x7fff; ess = !!(val & 0x8000); }
        else { val = m[p]; p += 1; idx = val & 0x7f; ess = !!(val & 0x80); }
        assoc.push([idx, ess]);
      }
      if (iid === thumbId) { out = assoc; break; }
    }
    if (!out) return null;
    var propBytes = [], essential = [], hasHvcc = false;
    for (var j = 0; j < out.length; j++) {
      var pr = props[out[j][0] - 1];
      if (!out[j][0] || !pr) return null;
      if (pr.type === 'hvcC') hasHvcc = true;
      propBytes.push(m.subarray(pr.start, pr.end));
      essential.push(out[j][1]);
    }
    if (!hasHvcc || propBytes.length > 120) return null;
    return { extents: extents, props: propBytes, essential: essential, size: total };
  }

  /* 상자 하나: [size(4) type(4) ...parts] */
  function heifBox(type, parts) {
    var len = 8;
    parts.forEach(function (x) { len += x.length; });
    var out = new Uint8Array(len);
    out[0] = (len >>> 24) & 255; out[1] = (len >>> 16) & 255; out[2] = (len >>> 8) & 255; out[3] = len & 255;
    for (var i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    var p = 8;
    parts.forEach(function (x) { out.set(x, p); p += x.length; });
    return out;
  }
  function heifBytes(list) { return new Uint8Array(list); }
  function heifU32Bytes(v) { return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; }

  /* 썸네일 정보 + 썸네일 데이터 → 썸네일 한 장짜리 HEIF 파일(Uint8Array, item_ID 1) */
  function buildThumbHeif(info, data) {
    var ftyp = heifBox('ftyp', [heifBytes([104, 101, 105, 99, 0, 0, 0, 0, 109, 105, 102, 49, 104, 101, 105, 99])]); // heic · mif1 heic
    var hdlr = heifBox('hdlr', [heifBytes([0, 0, 0, 0, 0, 0, 0, 0, 112, 105, 99, 116, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])]);
    var pitm = heifBox('pitm', [heifBytes([0, 0, 0, 0, 0, 1])]);
    var infe = heifBox('infe', [heifBytes([2, 0, 0, 0, 0, 1, 0, 0, 104, 118, 99, 49, 0])]); // v2 · id 1 · 'hvc1'
    var iinf = heifBox('iinf', [heifBytes([0, 0, 0, 0, 0, 1]), infe]);
    var ipco = heifBox('ipco', info.props);
    var assoc = [0, 0, 0, 0].concat(heifU32Bytes(1), [0, 1, info.props.length]);
    info.essential.forEach(function (ess, i) { assoc.push((ess ? 0x80 : 0) | (i + 1)); });
    var ipma = heifBox('ipma', [heifBytes(assoc)]);
    var iprp = heifBox('iprp', [ipco, ipma]);
    // iloc v0 · offset/length 4바이트 · base 없음 · item 1개 · extent 1개(오프셋은 아래에서 채운다)
    var ilocBody = heifBytes([0, 0, 0, 0, 0x44, 0x00, 0, 1, 0, 1, 0, 0, 0, 1].concat([0, 0, 0, 0], heifU32Bytes(data.length)));
    var iloc = heifBox('iloc', [ilocBody]);
    var meta = heifBox('meta', [heifBytes([0, 0, 0, 0]), hdlr, pitm, iinf, iprp, iloc]);
    var offset = ftyp.length + meta.length + 8;
    var ilocAt = ftyp.length + meta.length - iloc.length; // iloc은 meta의 마지막 상자
    var mdat = heifBox('mdat', [data]);
    var out = new Uint8Array(ftyp.length + meta.length + mdat.length);
    out.set(ftyp, 0);
    out.set(meta, ftyp.length);
    out.set(mdat, ftyp.length + meta.length);
    out.set(heifU32Bytes(offset), ilocAt + 8 + 14); // 상자 머리 8 + (FullBox 4 · 크기 2 · 개수 2 · id 2 · dref 2 · extent 수 2)
    return out;
  }

  /* HEIC 파일 → 썸네일만 담은 작은 HEIF 바이트(Uint8Array) 또는 null */
  function extractHeifThumb(file) {
    if (!file || typeof Uint8Array !== 'function') return Promise.resolve(null);
    return readHeifMeta(file).then(function (m) {
      if (!m) return null;
      var info = heifThumbInfo(m);
      if (!info) return null;
      return Promise.all(info.extents.map(function (x) {
        return readSliceBuffer(file, x[0], x[0] + x[1]);
      })).then(function (bufs) {
        var data = new Uint8Array(info.size), p = 0;
        for (var i = 0; i < bufs.length; i++) {
          if (!bufs[i]) return null;
          var part = new Uint8Array(bufs[i]);
          if (part.length !== info.extents[i][1]) return null;
          data.set(part, p);
          p += part.length;
        }
        return buildThumbHeif(info, data);
      });
    }).then(null, function () { return null; });
  }

  /* 그린 그림(ImageBitmap) → 화면용 blob:(없으면 data:) 주소 */
  function bitmapToUrl(bitmap) {
    return new Promise(function (resolve) {
      var w = bitmap && (bitmap.width || 0), h2 = bitmap && (bitmap.height || 0);
      if (!w || !h2 || !document.createElement) { resolve(''); return; }
      var canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h2;
      var ctx = canvas.getContext && canvas.getContext('2d');
      if (!ctx) { resolve(''); return; }
      ctx.drawImage(bitmap, 0, 0);
      try { if (typeof bitmap.close === 'function') bitmap.close(); } catch (e) { /* 무시 */ }
      if (typeof canvas.toBlob === 'function') {
        try {
          canvas.toBlob(function (blob) { resolve(blob ? objectUrlOf(blob) : ''); }, 'image/jpeg', 0.85);
          return;
        } catch (e2) { /* 아래로 */ }
      }
      try { resolve(String(canvas.toDataURL('image/jpeg', 0.85) || '')); } catch (e3) { resolve(''); }
    });
  }

  /* HEIC 파일 → 내장 HEVC 썸네일을 디코딩한 화면용 주소(없으면 ''). heic-to가 필요하다. */
  function extractHevcThumb(file) {
    return extractHeifThumb(file).then(function (bytes) {
      if (!bytes) return '';
      return loadHeicFastLib().then(function (lib) {
        if (typeof lib !== 'function' || typeof root.Blob !== 'function') return '';
        return lib({ blob: new root.Blob([bytes], { type: 'image/heic' }), type: 'bitmap' }).then(bitmapToUrl);
      });
    }).then(null, function () { return ''; });
  }

  /* 사진 한 장을 1600px 이하 WebP/JPEG data URL로 만든다.
     0) v1.8.28: HEIC가 아닌 일반 사진은 파일을 base64 문자열로 읽지 않고
        URL.createObjectURL로 바로 디코딩한다(원본의 약 1.33배 문자열을 만들지 않아
        큰 사진에서 메모리·시간이 크게 줄어든다).
     1) 브라우저가 직접 읽으면(아이폰 사파리 등) 그대로 줄인다.
     2) HEIC/HEIF를 못 읽으면 변환 라이브러리를 그때 불러 줄인다(v1.8.46: prepareHeic).
     저장 형식은 항상 WebP/JPEG라 core의 safePhoto 정책(래스터만 허용)은 그대로다. */
  function preparePhoto(file, opts) {
    if (!file) return Promise.resolve('');
    if (Number(file.size) > PHOTO_FILE_MAX) return Promise.resolve(''); // 너무 큰 원본은 읽지 않는다
    var type = String(file.type || '');
    var heic = isHeicFile(file);
    if (type && type.indexOf('image/') !== 0 && !heic) return Promise.resolve('');
    var onConvert = (opts && opts.onConvert) || function () {};
    if (!heic) {
      /* v1.8.33: 미리보기용으로 이미 만든 blob 주소가 있으면 그대로 쓴다(같은 파일을 두 번 열지 않는다).
         빌려 준 주소는 부르는 쪽이 정리한다. */
      var borrowed = (opts && opts.blobUrl) ? String(opts.blobUrl) : '';
      var blobUrl = borrowed || objectUrlOf(file);
      if (blobUrl) {
        return shrinkPhoto(blobUrl, 0).then(function (shrunk) {
          if (!borrowed) revokeObjectUrl(blobUrl);
          var kept = C.safePhoto(shrunk);
          if (kept) return kept;
          return preparePhotoData(file, false, onConvert); // 못 줄였으면 예전 길로 한 번 더
        }, function () {
          if (!borrowed) revokeObjectUrl(blobUrl);
          return preparePhotoData(file, false, onConvert);
        });
      }
    }
    if (heic) return prepareHeic(file, onConvert, opts && opts.thumbFirst); // v1.8.46: base64 없이 직접 읽기 → heic-to → heic2any
    return preparePhotoData(file, false, onConvert);
  }

  /* 파일 → data URL → 축소 (createObjectURL을 못 쓰는 환경·HEIC 폴백) */
  function preparePhotoData(file, heic, onConvert) {
    var original = '';
    return readAsDataURL(file).then(function (dataUrl) {
      original = dataUrl;
      return shrinkPhoto(dataUrl, heic ? HEIC_NATIVE_TIMEOUT : 0);
    }).then(function (shrunk) {
      // 줄이지 못해도 이미 가벼운 사진이면 그대로 쓴다. 검사는 core가 마지막에 한다.
      var kept = C.safePhoto(shrunk) || C.safePhoto(original);
      if (kept || !heic) return kept;
      onConvert();
      return convertHeic(file).then(function (jpegUrl) {
        return shrinkPhoto(jpegUrl).then(function (small) {
          return C.safePhoto(small) || C.safePhoto(jpegUrl);
        });
      });
    }).then(null, function () { return ''; });
  }

  /* 사진 여러 장을 동시에(최대 PHOTO_PARALLEL장) 준비한다(v1.8.28).
     한 장이 끝날 때마다 onDone(고른 순서 번호, url)을 부르고, 모두 끝나면 onAll()을 부른다.
     준비가 끝난 장은 부르는 쪽이 곧바로 미리보기에 그려, 다 끝나기를 기다리지 않는다. */
  function preparePhotoList(list, onDone, onAll, optsFor) {
    return new Promise(function (resolve) {
      var next = 0, live = 0, left = list.length, ended = false;
      function land(i, url) {
        live--;
        left--;
        try { onDone(i, url); } catch (e) { /* 무시 */ }
        pump();
        if (!left && !ended) {
          ended = true;
          if (onAll) onAll();
          resolve(true);
        }
      }
      function pump() {
        while (live < PHOTO_PARALLEL && next < list.length) {
          var idx = next;
          next++;
          live++;
          (function (i) {
            preparePhoto(list[i], optsFor ? optsFor(i) : undefined).then(function (url) {
              land(i, url);
            }, function () { land(i, ''); });
          })(idx);
        }
      }
      if (!left) {
        ended = true;
        if (onAll) onAll();
        resolve(true);
        return;
      }
      pump();
    });
  }

  /* ================= 고화질 사진 → Supabase Storage (v1.8.24) =================
     앱이 줄인 data URL을 Edge Function upload-photo에 보내 board-photos 버킷에 올리고,
     돌려받은 공개 주소를 보드에 저장한다(보드 JSON이 사진 바이트로 커지지 않는다).
     - 로컬 모드·오프라인·업로드 실패면 data URL을 그대로 쓴다(예전과 똑같이 보인다).
     - data:image로 시작하지 않는 값(이미 주소)은 그대로 통과시킨다.
     결과: { src, error } — error가 'offline'·'network'면 나중에 다시 시도할 수 있고,
     'size'·'invalid'는 다시 해도 안 되므로 대기열을 막지 않는다. */
  function photoUploadable(src) { return !!src && C.isDataPhoto(src); }

  function uploadPhoto(dataUrl) {
    var src = C.safePhoto(dataUrl);
    if (!src) return Promise.resolve({ src: '', error: 'invalid' });
    if (!C.isDataPhoto(src)) return Promise.resolve({ src: src, error: '' });
    if (!syncConfigured()) return Promise.resolve({ src: src, error: 'local' });
    if (root.navigator && root.navigator.onLine === false) return Promise.resolve({ src: src, error: 'offline' });
    if (src.length > UPLOAD_MAX_LEN) return Promise.resolve({ src: src, error: 'size' });
    // v1.8.58: 목록·채팅용 작은 썸네일(긴 변 480px)을 함께 올린다(못 만들면 원본만).
    return withTimeoutOr(makeThumbData(src), 2500, '').then(function (thumb) {
      var payload = { room: roomCode(), photo: src };
      if (thumb) payload.thumb = thumb;
      return fetchJSON(sbBase() + '/functions/v1/' + UPLOAD_FN, {
        method: 'POST',
        headers: sbHeaders(),
        body: JSON.stringify(payload)
      }, 45000);
    }).then(function (res) {
      var url = (res && res.ok && res.data && res.data.url) ? String(res.data.url) : '';
      if (C.isPhotoUrl(url)) {
        notePhotoUpload(true, 0);
        rememberLocalView(url, src); // v1.8.68: 화면에는 폰에 있는 그림을 계속 쓴다(다시 받는 깜빡임 없음)
        if (!(res.data && res.data.thumb)) markThumbMissing(url); // 썸네일 없이 올라갔다 — 원본을 쓴다
        return { src: url, error: '' };
      }
      notePhotoUpload(false, res ? res.status : 0); // v1.8.58: 서버가 거절했다(설정에 경고)
      return { src: src, error: 'server' };
    }, function (err) {
      return { src: src, error: err && err.message === 'timeout' ? 'offline' : 'network' };
    });
  }

  /* ---- 사진 썸네일 (v1.8.58) ----
     Storage에는 원본(<이름>.<확장자>)과 함께 썸네일(<이름>_t.<확장자>)을 올린다. 보드에는 원본 주소만 남고,
     목록·채팅·모아보기는 원본 주소에서 썸네일 주소를 계산해 쓴다(크게 보기는 원본).
     썸네일이 없는 예전 사진은 한 번 실패하면 기억해 두고 원본을 쓴다. */
  var THUMB_SIDE = 480;
  var THUMB_QUALITY = 0.7;
  var LS_THUMB_MISSING = 'couple-board:thumb-missing:v1';
  var thumbMissing = null;

  function thumbMissingSet() {
    if (thumbMissing) return thumbMissing;
    thumbMissing = {};
    try {
      var list = JSON.parse(readLS(LS_THUMB_MISSING) || '[]');
      if (Array.isArray(list)) list.forEach(function (u) { thumbMissing[String(u)] = true; });
    } catch (e) { /* 무시 */ }
    return thumbMissing;
  }

  function markThumbMissing(fullUrl) {
    var set = thumbMissingSet();
    if (!fullUrl || set[fullUrl]) return;
    set[fullUrl] = true;
    var keys = Object.keys(set);
    if (keys.length > 300) keys = keys.slice(keys.length - 300);
    writeLS(LS_THUMB_MISSING, JSON.stringify(keys));
  }

  /* 원본 Storage 주소 → 썸네일 주소(없다고 알려진 사진·다른 주소는 그대로). */
  function thumbUrlOf(url) {
    var s = String(url || '');
    if (!C.isPhotoUrl(s) || /_t\.(?:webp|jpe?g|png)$/i.test(s)) return s;
    if (thumbMissingSet()[s]) return s;
    return s.replace(/\.(webp|jpe?g|png)$/i, '_t.$1');
  }

  /* 썸네일을 그리는 <img> — 썸네일이 없으면(404) 원본으로 바꿔 그리고 기억해 둔다. */
  function thumbImg(fullSrc, attrs) {
    // v1.8.68: 방금 이 폰에서 올린 사진이면 서버에서 받지 않고 폰에 있는 그림을 그대로 쓴다
    var local = localViewOf(fullSrc);
    if (local) { var la = attrs || {}; la.src = local; return h('img', { attrs: la }); }
    var shown = thumbUrlOf(fullSrc);
    var a = attrs || {};
    a.src = shown;
    var img = h('img', { attrs: a });
    if (shown !== fullSrc && img.addEventListener) {
      img.addEventListener('error', function onErr() {
        img.removeEventListener('error', onErr);
        markThumbMissing(fullSrc);
        img.src = fullSrc;
      });
    }
    return img;
  }

  /* data: 사진 → 썸네일 data:(긴 변 480px). 원본이 이미 작으면 ''(썸네일 없이 원본을 쓴다). */
  function makeThumbData(src) {
    return new Promise(function (resolve) {
      if (!src || !root.Image || !document.createElement) { resolve(''); return; }
      var img = new root.Image();
      img.onload = function () {
        var w = img.naturalWidth || img.width || 0, hh = img.naturalHeight || img.height || 0;
        if (Math.max(w, hh) <= THUMB_SIDE * 1.2) { resolve(''); return; }
        var out = '';
        try { out = drawPhoto(img, THUMB_SIDE, THUMB_QUALITY); } catch (e) { out = ''; }
        if (out) { resolve(C.isDataPhoto(out) && out.length < 270000 ? out : ''); return; }
        // v1.8.75: 하얗게(빈 채로) 그려졌으면 다 풀린 뒤 한 번 더 — 그래도 안 되면 썸네일 없이 올린다
        photoDraw.retried += 1;
        photoDecoded(img).then(function () {
          var again = '';
          try { again = drawPhoto(img, THUMB_SIDE, THUMB_QUALITY); } catch (e2) { again = ''; }
          resolve(C.isDataPhoto(again) && again.length < 270000 ? again : '');
        });
      };
      img.onerror = function () { resolve(''); };
      try { img.src = src; } catch (e) { resolve(''); }
    });
  }

  /* ---- 사진 업로드 상태 (v1.8.58) ----
     업로드가 서버에서 거절되면(예: 401) 사진이 보드 JSON에 data URL로 들어가 보드가 커진다.
     예전에는 이게 조용히 일주일 넘게 이어졌다. 성공·실패를 기록해 ⚙️ 설정에 경고를 띄운다.
     (오프라인·시간 초과는 정상적인 일이라 세지 않는다) */
  function photoHealth() {
    try {
      var v = JSON.parse(readLS(LS_PHOTO_HEALTH) || '{}');
      return (v && typeof v === 'object') ? v : {};
    } catch (e) { return {}; }
  }

  function notePhotoUpload(ok, status) {
    var v = photoHealth();
    if (ok) { v.okAt = Date.now(); v.fails = 0; v.status = 0; }
    else { v.failAt = Date.now(); v.fails = (Number(v.fails) || 0) + 1; v.status = Number(status) || 0; }
    writeLS(LS_PHOTO_HEALTH, JSON.stringify(v));
    if (ui.tab === 'settings') renderSyncHealth();
  }

  /* 설정의 동기화 카드 아래 한 줄: 보드 크기 · 사진 업로드 상태 */
  function renderSyncHealth() {
    var box = $id('syncHealth');
    if (!box) return;
    if (!syncConfigured()) { box.hidden = true; return; }
    if (ui.tab !== 'settings') return; // v1.8.80: 설정을 볼 때만 계산한다
    var v = photoHealth();
    var failing = (Number(v.fails) || 0) >= 2 && !(Number(v.okAt) > Number(v.failAt));
    /* v1.8.80: 서버에 올리는 보드(갈라진 뒤에는 채팅 제외)의 실제 크기(UTF-8 바이트).
       예전에는 폰에 저장한 보드(채팅 포함) 글자 수라, 채팅을 떼어낸 뒤에도 그대로 보였다. */
    var split = chatSplitActive();
    var bytes = 0;
    try { bytes = utf8Bytes(JSON.stringify(boardForServer())); } catch (e) { bytes = lastBoardChars; }
    var kb = bytes > 0 ? Math.ceil(bytes / 1024) : 0;
    var big = kb > 500;
    var parts = [];
    if (failing) {
      parts.push('⚠️ 사진이 서버에 올라가지 않고 있어요' + (v.status ? ' (오류 ' + v.status + ')' : '') +
        ' · 사진이 보드에 그대로 들어가 동기화가 느려지고 사용량이 늘어요');
    }
    if (kb) parts.push((big ? '⚠️ ' : '') + '보드 크기 ' + kb + 'KB' + (split ? ' (채팅 제외)' : '') + (big ? ' · 평소보다 커요' : ''));
    var pu = photoUsageLine();
    if (pu.text) parts.push(pu.text);
    box.textContent = parts.join('\n');
    box.hidden = !parts.length;
    box.setAttribute('data-warn', (failing || big || pu.warn) ? 'true' : 'false');
  }

  function utf8Bytes(s) {
    s = String(s || '');
    if (typeof root.TextEncoder === 'function') { try { return new root.TextEncoder().encode(s).length; } catch (e) { /* 아래로 */ } }
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }

  /* ---------- 사진 저장 공간 (v1.8.80) ----------
     설정을 열 때 서버 함수 dory_photo_usage(schema.sql 14)로 board-photos 합계를 받아
     '사진 저장 공간 120MB / 1GB (12%)'로 보여 준다. 6시간 동안은 폰에 둔 값을 쓴다.
     함수가 없으면(14절 미실행) 그 줄을 보이지 않는다. */
  var PHOTO_QUOTA_BYTES = 1024 * 1024 * 1024; // Supabase 무료 저장 공간 1GB
  var PHOTO_USAGE_WARN = 0.7;
  var PHOTO_USAGE_TTL = 6 * 60 * 60 * 1000;
  var LS_PHOTO_USAGE = 'couple-board:photo-usage:v1';
  var photoUsage = { busy: false, missing: false, missingAt: 0 };
  function photoUsageSaved() {
    var o = null;
    try { o = JSON.parse(readLS(LS_PHOTO_USAGE) || 'null'); } catch (e) { o = null; }
    if (!o || typeof o !== 'object' || !(Number(o.bytes) >= 0) || o.room !== roomCode()) return null;
    return { bytes: Number(o.bytes), files: Number(o.files) || 0, at: Number(o.at) || 0 };
  }
  function fmtBytes(n) {
    if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(2).replace(/\.?0+$/, '') + 'GB';
    if (n >= 10 * 1024 * 1024) return Math.round(n / (1024 * 1024)) + 'MB';
    if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1).replace(/\.0$/, '') + 'MB';
    return Math.ceil(n / 1024) + 'KB';
  }
  function photoUsageLine() {
    var u = photoUsageSaved();
    if (!u || photoUsage.missing) return { text: '', warn: false };
    var ratio = u.bytes / PHOTO_QUOTA_BYTES;
    var pct = ratio > 0 && ratio < 0.01 ? '1% 미만' : Math.round(ratio * 100) + '%';
    var warn = ratio >= PHOTO_USAGE_WARN;
    return {
      text: (warn ? '⚠️ ' : '') + '사진 저장 공간 ' + fmtBytes(u.bytes) + ' / 1GB (' + pct + ') · ' + u.files + '개 파일' +
        (warn ? ' · 곧 가득 차요' : ''),
      warn: warn
    };
  }
  function loadPhotoUsage(force) {
    if (!syncConfigured() || photoUsage.busy) return Promise.resolve(false);
    if (photoUsage.missing && Date.now() - photoUsage.missingAt < PHOTO_USAGE_TTL) return Promise.resolve(false);
    var saved = photoUsageSaved();
    if (!force && saved && Date.now() - saved.at < PHOTO_USAGE_TTL) return Promise.resolve(false);
    photoUsage.busy = true;
    var room = roomCode();
    return rpcCall('dory_photo_usage', {}).then(function (res) {
      photoUsage.busy = false;
      if (isMissingFn(res)) { photoUsage.missing = true; photoUsage.missingAt = Date.now(); renderSyncHealth(); return false; }
      var row = (res && res.ok && Array.isArray(res.data)) ? res.data[0] : null;
      if (!row || room !== roomCode()) return false;
      photoUsage.missing = false;
      writeLS(LS_PHOTO_USAGE, JSON.stringify({ room: room, bytes: Math.max(0, Number(row.bytes) || 0), files: Math.max(0, Number(row.files) || 0), at: Date.now() }));
      renderSyncHealth();
      return true;
    }, function () { photoUsage.busy = false; return false; });
  }



  /* ================= 보드 안 사진 → Storage로 옮기기 (v1.8.50) =================
     v1.8.24 전에 붙인 사진과, 오프라인·업로드 실패로 data URL 그대로 들어간 사진은
     보드 JSON 안에 base64로 남아 보드를 수백 KB로 키운다(저장·동기화마다 통째로 오간다).
     동기화가 끝난 뒤 조용히 몇 장씩 올리고, 그 자리를 공개 주소로 바꾼다.
     - 항목의 updatedAt은 건드리지 않는다. 그래서 그사이 상대가 고친 내용(더 새 updatedAt)을
       덮어쓰지 않고, 시각이 같으면 core.mergeBoards의 문자열 비교에서 'https:'가 'data:'보다
       커서 주소 쪽으로 수렴한다(두 기기가 같은 사진을 함께 옮겨도 한쪽으로 맞춰진다).
     - 전송 대기열(outbox)의 쪽지는 그쪽이 올리므로 건드리지 않는다. 지운 항목도 건너뛴다.
     - 올리는 사이 항목이 바뀌었으면(사진이 이미 다른 값) 바꾸지 않는다(올린 파일은 cleanup-photos가 정리).
     - 네트워크·서버 실패면 10분 뒤에, 크기·형식 문제로 못 올리는 사진은 이 실행 동안 다시 시도하지 않는다. */
  var MIGRATE_PER_RUN = 8;
  var MIGRATE_RETRY_MS = 10 * 60 * 1000;
  var MIGRATE_IDLE_MS = 60 * 1000;
  var migrate = { busy: false, timer: 0, waitUntil: 0, skip: {}, moved: 0 };

  function migrateKey(job) { return job.id + ':' + job.src.length + ':' + job.src.slice(-24); }

  function inlinePhotoJobs() {
    var jobs = [];
    var pending = {};
    var seen = {};
    (outbox.items || []).forEach(function (e) { if (e && e.id) pending[e.id] = true; });
    ['shopping', 'plans', 'notes'].forEach(function (sec) {
      (board[sec] || []).forEach(function (it) {
        if (!it || !it.id || it.deleted || pending[it.id]) return;
        var list = sec === 'notes' ? C.notePhotos(it) : (it.photo ? [it.photo] : []);
        list.forEach(function (src) {
          if (!photoUploadable(src)) return;
          var job = { sec: sec, id: it.id, src: src };
          var k = migrateKey(job);
          if (seen[k] || migrate.skip[k]) return;
          seen[k] = true;
          jobs.push(job);
        });
      });
    });
    return jobs;
  }

  function replaceInlinePhoto(job, url) {
    var list = board[job.sec] || [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || it.id !== job.id) continue;
      if (it.deleted) return false;
      var hit = false;
      if (it.photo === job.src) { it.photo = url; hit = true; }
      if (Array.isArray(it.photos)) {
        it.photos = it.photos.map(function (p) {
          if (p === job.src) { hit = true; return url; }
          return p;
        });
      }
      return hit;
    }
    return false;
  }

  function migrateInlinePhotos() {
    if (migrate.busy || !syncConfigured()) return Promise.resolve(0);
    if (Date.now() < migrate.waitUntil) return Promise.resolve(0);
    if (root.navigator && root.navigator.onLine === false) return Promise.resolve(0);
    var jobs = inlinePhotoJobs();
    if (!jobs.length) {
      migrate.waitUntil = Date.now() + MIGRATE_IDLE_MS; // 옮길 것이 없으면 1분 동안 다시 훑지 않는다
      return Promise.resolve(0);
    }
    jobs = jobs.slice(0, MIGRATE_PER_RUN);
    migrate.busy = true;
    var room = roomCode();
    var moved = 0;
    var i = 0;
    function step() {
      if (i >= jobs.length || roomCode() !== room) return Promise.resolve();
      var job = jobs[i++];
      return uploadPhoto(job.src).then(function (r) {
        if (roomCode() !== room) return;
        if (!r.error && C.isPhotoUrl(r.src)) {
          if (replaceInlinePhoto(job, r.src)) moved++;
          return step();
        }
        if (r.error === 'size' || r.error === 'invalid') {
          migrate.skip[migrateKey(job)] = true; // 다시 해도 안 된다 — 다음 사진으로
          return step();
        }
        migrate.waitUntil = Date.now() + MIGRATE_RETRY_MS; // 오프라인·네트워크·서버: 나중에
      });
    }
    return step().then(function () {
      migrate.busy = false;
      if (moved && roomCode() === room) {
        migrate.moved += moved;
        saveData();
        renderAll();
        /* 네 구간 지문이 그대로라 '읽음만 바뀐 저장'(readOnly)으로 알려지면 상대가 내려받지 않는다.
           지문을 잊어 바뀐 구간으로 알리고, '안 올린 변경 있음'으로 표시해 가벼운 확인(updated_at만)이
           아니라 전체 확인 → 합치기 → 올리기를 타게 한 뒤 곧 올린다. */
        sync.sigs = null;
        sync.dirty = true;
        schedulePush();
      }
      return moved;
    }, function () {
      migrate.busy = false;
      migrate.waitUntil = Date.now() + MIGRATE_RETRY_MS;
      return moved;
    });
  }

  /* v1.9.0: 기념일 미리 알림에 쓸 '앞으로의 양력 날짜(annDates)'를 채운다.
     예전 기념일(목록 없음)과, 매년 기념일인데 남은 날짜가 1년도 안 남은 것만 다시 적는다.
     사진 옮기기처럼 updatedAt은 건드리지 않는다(상대가 고친 내용을 덮어쓰지 않게).
     두 기기가 같이 채워도 core.mergeBoards가 더 멀리 적힌 목록으로 모은다. */
  function refreshAnnDates() {
    if (!syncConfigured()) return 0;
    var today = C.todayKey(), n = 0;
    (board.anniversaries || []).forEach(function (it) {
      if (!it || it.deleted || !C.annDatesStale(it, today)) return;
      it.annDates = C.annDates(it, today);
      n++;
    });
    if (n) {
      saveData();
      sync.sigs = null;   // 바뀐 구간으로 알리고 전체 확인 → 합치기 → 올리기를 타게(scheduleMigrate와 같음)
      sync.dirty = true;
      schedulePush();
    }
    return n;
  }

  /* 동기화가 성공한 뒤 잠깐 쉬었다가 옮긴다(입력·화면 그리기와 겹치지 않게). */
  function scheduleMigrate() {
    if (migrate.timer || migrate.busy) return;
    if (Date.now() < migrate.waitUntil) return;
    migrate.timer = setTimeout(function () {
      migrate.timer = 0;
      migrateInlinePhotos();
    }, 3000);
  }

  /* ================= 오래된 쪽지 보관함 (v1.8.51) =================
     쪽지가 쌓일수록 보드가 커져 저장·동기화가 느려진다. 최근 500개(또는 최근 90일 중 더 많은 쪽)만
     보드에 두고, 오래된 쪽지는 서버 함수 dory_archive_notes가 보관 표로 옮긴다.
     - 옮기기는 서버가 보드 행을 잠근 채 한 번에 한다(이 기기는 부르기만 한다).
     - 보드에는 기준 시각 notesArchive.before만 남고, core가 그보다 오래된 쪽지를 늘 뺀다.
     - 채팅을 위로 올리면 맨 위에 닿기 전에 100개씩 미리 불러와 위에 붙인다(v1.8.52 버튼 없음,
       v1.8.53 '불러오는 중'·'처음 대화' 표시도 없이 카톡처럼). 채팅 탭을 벗어나면 불러온 것을 비워
       다시 들어오면 보드의 최근 쪽지만 보인다. 불러온 쪽지는 읽기 전용이다
       (보드에 없으므로 꾹 누르기·답장·반응을 달지 않는다).
     - 서버에 함수가 아직 없으면(schema.sql 11) 미실행) 조용히 아무것도 하지 않는다. */
  var ARCHIVE_KEEP_COUNT = 500;
  var ARCHIVE_KEEP_DAYS = 90;
  var ARCHIVE_SLACK = 50;                      // 500개를 조금 넘었다고 매번 옮기지 않게
  var ARCHIVE_CHECK_MS = 6 * 60 * 60 * 1000;   // 한 기기에서 6시간에 한 번만 시도
  var ARCHIVE_PAGE = 100;
  var archiveRun = { busy: false, missing: false };
  var archiveView = { room: '', items: [], loading: false, done: false, error: '', failAt: 0 };
  /* v1.8.53: 실패하면 조용히 두고, 3초 뒤부터 다시 스크롤하면 그때 다시 부른다. */
  var ARCHIVE_SCROLL_RETRY_MS = 3000;
  var ARCHIVE_AUTO_RETRY_MS = 10000; // 화면이 덜 차서 스크롤할 수 없을 때의 자동 재시도 간격

  function archiveViewNow() {
    var room = syncConfigured() ? roomCode() : '';
    if (archiveView.room !== room) {
      archiveView = { room: room, items: [], loading: false, done: false, error: '', failAt: 0 };
    }
    return archiveView;
  }

  function maybeArchiveNotes() {
    if (archiveRun.busy || archiveRun.missing || !syncConfigured()) return Promise.resolve(0);
    if (chatSplitActive()) return Promise.resolve(0); // v1.8.79: 갈라진 뒤에는 보드에 채팅이 없다(폰에서 덜어낸다)
    if (visible(board.notes).length <= ARCHIVE_KEEP_COUNT + ARCHIVE_SLACK) return Promise.resolve(0);
    if (sync.dirty || sync.pushTimer || outbox.items.length) return Promise.resolve(0); // 안 올린 변경이 있으면 다음에
    var last = Number(readLS(LS_ARCHIVE_TRY)) || 0;
    if (Date.now() - last < ARCHIVE_CHECK_MS) return Promise.resolve(0);
    writeLS(LS_ARCHIVE_TRY, String(Date.now()));
    archiveRun.busy = true;
    var room = roomCode();
    return rpcCall('dory_archive_notes', {
      p_room: room, p_keep_count: ARCHIVE_KEEP_COUNT, p_keep_days: ARCHIVE_KEEP_DAYS
    }, 20000).then(function (res) {
      archiveRun.busy = false;
      if (isMissingFn(res)) { archiveRun.missing = true; return 0; }
      var row = (res && res.ok && Array.isArray(res.data)) ? res.data[0] : null;
      var moved = row ? (Number(row.moved) || 0) : 0;
      // 서버 보드가 바뀌었으니 곧바로 받아 합친다(합치면서 오래된 쪽지가 이 기기 보드에서도 빠진다).
      if (moved > 0 && roomCode() === room) syncNow({ silent: true, force: true });
      return moved;
    }, function () {
      archiveRun.busy = false;
      return 0;
    });
  }

  /* 보관함에서 지금 보이는 가장 오래된 쪽지보다 앞선 100개를 불러와 채팅 맨 위에 붙인다. */
  function loadOlderNotes() {
    var av = archiveViewNow();
    if (av.loading || av.done || !av.room) return Promise.resolve(0);
    var before = av.items.length ? Number(av.items[0].createdAt) || 0 : C.archiveBefore(board);
    if (!before) { av.done = true; return Promise.resolve(0); }
    av.loading = true;
    av.error = '';
    // v1.8.79: 채팅 표가 있으면 채팅 표 + 예전 보관함을 함께 읽는다
    return rpcCall(chatOn() ? 'dory_get_notes_before' : 'dory_get_archived_notes', {
      p_room: av.room, p_before: before, p_limit: ARCHIVE_PAGE
    }, 20000).then(function (res) {
      if (archiveView !== av) return 0;   // 그사이 방이 바뀌었다
      av.loading = false;
      if (!res || !res.ok) {
        av.error = isMissingFn(res) ? 'missing' : 'failed';
        av.failAt = Date.now();
        return 0;
      }
      var rows = Array.isArray(res.data) ? res.data : [];
      var have = {};
      av.items.forEach(function (x) { have[x.id] = true; });
      var got = [];
      rows.forEach(function (r) {
        var raw = r && r.data;
        if (!raw || typeof raw !== 'object') return;
        var it = C.normalizeBoard({ notes: [raw] }).notes[0];
        if (!it || it.deleted || have[it.id]) return;
        it._archived = true;   // 화면 전용 표시(보드에는 들어가지 않는다)
        have[it.id] = true;
        got.push(it);
      });
      got.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
      av.items = got.concat(av.items);
      if (rows.length < ARCHIVE_PAGE) av.done = true;
      if (got.length && ui.tab === 'notes') renderNotesKeepTop();
      return got.length;
    }, function () {
      if (archiveView !== av) return 0;
      av.loading = false;
      av.error = 'failed';
      av.failAt = Date.now();
      return 0;
    });
  }

  /* 위쪽에 쪽지를 붙여도 보던 자리가 그대로 보이게 스크롤을 맞춘다. */
  function renderNotesKeepTop() {
    var box = $id('noteList');
    var h0 = box && typeof box.scrollHeight === 'number' ? box.scrollHeight : 0;
    var t0 = box && typeof box.scrollTop === 'number' ? box.scrollTop : 0;
    chatKeepScroll = true;
    try { renderNotes(); } finally { chatKeepScroll = false; }
    if (box && typeof box.scrollHeight === 'number') box.scrollTop = Math.max(0, box.scrollHeight - h0 + t0);
  }

  /* v1.8.53: 채팅 탭을 벗어나면 불러온 이전 대화를 비운다(다시 들어오면 보드의 최근 쪽지만). */
  function resetArchiveView() {
    var av = archiveViewNow();
    if (!av.items.length && !av.done && !av.loading) return false;
    archiveView = { room: av.room, items: [], loading: false, done: false, error: '', failAt: 0 };
    renderNotes();
    return true;
  }

  function archiveCanAutoLoad() {
    if (ui.tab !== 'notes') return false;
    if (String(ui.noteQuery || '').trim() || ui.searchOpen) return false; // 검색 중에는 부르지 않는다
    var av = archiveViewNow();
    if (!av.room || av.loading || av.done || av.error === 'missing') return false;
    if (av.failAt && Date.now() - av.failAt < ARCHIVE_SCROLL_RETRY_MS) return false;
    return !!C.archiveBefore(board);
  }

  /* 채팅 스크롤: 맨 위까지 화면 1.5개쯤 남으면 미리 부른다(맨 위에 닿을 즈음엔 이미 붙어 있게).
     불러오는 중에는 다시 부르지 않고, 붙인 뒤에는 보던 자리가 아래로 밀려 자연히 멀어진다. */
  function onChatScrollArchive() {
    var box = $id('noteList');
    if (!box || typeof box.scrollTop !== 'number') return;
    var near = Math.max(600, (Number(box.clientHeight) || 0) * 1.5);
    if (box.scrollTop > near) return;
    if (!archiveCanAutoLoad()) return;
    loadOlderNotes();
  }

  /* 쪽지가 적어 화면이 덜 차면 스크롤할 수 없으니, 그릴 때 바로 한 번 부른다(실패 뒤에는 10초 쉼). */
  function archiveFillIfShort(box) {
    if (!box || typeof box.scrollHeight !== 'number' || typeof box.clientHeight !== 'number') return;
    if (!box.clientHeight || box.scrollHeight > box.clientHeight + 4) return;
    if (!archiveCanAutoLoad()) return;
    if (Date.now() - archiveView.failAt < ARCHIVE_AUTO_RETRY_MS) return;
    setTimeout(function () { if (archiveCanAutoLoad()) loadOlderNotes(); }, 0);
  }

  /* ---- 방금 올린 사진은 폰에 있는 그림으로 보여 주기 (v1.8.68) ----
     할 일·데이트 사진 첨부와 항목 수정 창의 미리보기는 업로드가 끝나면 그림 주소를 https:로 바꿔,
     같은 사진을 서버에서 다시 받는 동안 칸이 비었다(첨부 뒤 한 번 더 깜빡임). 업로드할 때
     'https 주소 → 폰에 있는 data:' 짝을 기억해 두고 화면에 그릴 때는 그 그림을 쓴다(저장·전송은 https).
     목록 카드도 항목을 추가한 직후 서버에서 다시 받지 않고 바로 보인다. 메모리를 아끼려고 최근 12장만. */
  var LOCAL_VIEW_MAX = 12;
  var localView = { map: {}, order: [] };

  function rememberLocalView(remote, local) {
    if (!remote || !local || remote === local || !C.isDataPhoto(local)) return false;
    if (!localView.map[remote]) localView.order.push(remote);
    localView.map[remote] = local;
    while (localView.order.length > LOCAL_VIEW_MAX) delete localView.map[localView.order.shift()];
    return true;
  }

  function localViewOf(url) {
    return (url && localView.map[String(url)]) || '';
  }

  /* 화면에 그릴 주소: 방금 올린 사진이면 폰에 있는 그림, 아니면 그대로 */
  function viewSrc(url) {
    return localViewOf(url) || url;
  }

  /* 고르거나 찍은 사진 → 보드에 넣을 값(주소가 되면 주소, 안 되면 data URL). */
  function remotePhoto(dataUrl) {
    return uploadPhoto(dataUrl).then(function (r) {
      return r.src || ''; // 짝 기억은 uploadPhoto가 한다(v1.8.68)
    });
  }

  /* 사진 여러 장을 차례대로 주소로 바꾼다. 하나라도 다시 시도할 수 있는 실패면
     retry=true로 멈추고, 지금까지 바뀐 것만 돌려준다(원래 순서 유지). */
  function uploadPhotos(list) {
    var out = [], retry = false, error = '';
    var i = 0;
    function step() {
      if (i >= list.length) return Promise.resolve({ ok: true, photos: out, retry: false, error: error });
      var one = list[i++];
      if (!photoUploadable(one)) { out.push(one); return step(); }
      return uploadPhoto(one).then(function (r) {
        out.push(r.src || one);
        if (r.error && (r.error === 'offline' || r.error === 'network')) {
          retry = true; error = r.error;
          return { ok: false, photos: out, retry: true, error: error };
        }
        if (r.error) error = r.error; // size·server: data URL 그대로 두고 계속
        return step();
      });
    }
    return step();
  }

  /* 미리보기 목록에 이미 넣은 data URL 한 장을, 업로드가 끝나면 주소로 바꿔 준다. */
  function upgradePhotoInList(list, dataUrl, rerender) {
    if (!list || !photoUploadable(dataUrl)) return;
    remotePhoto(dataUrl).then(function (src) {
      if (!src || src === dataUrl) return;
      var i = list.indexOf(dataUrl);
      if (i < 0) return;
      list[i] = src;
      if (typeof rerender === 'function') rerender();
    });
  }

  function renderPhotoPreview(sec) {
    if (sec === 'notes') return renderNotePhotoStrip();
    if (sec === 'edit' && editState && editState.sec === 'notes') return renderEditPhotoStrip();
    var ids = PHOTO_IDS[sec];
    if (!ids) return;
    var box = $id(ids.box), btn = $id(ids.btn);
    var url = C.safePhoto(ui.photos[sec]);
    if (btn) {
      btn.disabled = false;
      // 쪽지의 사진 버튼은 작은 아이콘(📷)이라 글자를 바꾸지 않고 이름만 바꾼다.
      if (ids.iconOnly) btn.setAttribute('aria-label', url ? '사진 바꾸기' : '사진 붙이기');
      else setIconLabel(btn, 'camera', url ? '사진 바꾸기' : (sec === 'edit' ? '사진 붙이기' : '사진')); // v1.8.99: 수정 창은 줄 안 글자
      btn.setAttribute('aria-pressed', url ? 'true' : 'false');
    }
    if (!box) return;
    clear(box);
    if (!url) { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(h('img', { attrs: { src: viewSrc(url), alt: '첨부한 사진 미리보기' } })); // v1.8.68: 업로드 뒤에도 깜빡이지 않게
    box.appendChild(h('button', {
      className: 'photo-remove',
      text: '×',
      attrs: { type: 'button', 'aria-label': '사진 빼기' },
      on: { click: function () { ui.photos[sec] = ''; renderPhotoPreview(sec); } }
    }));
  }

  function handlePhotoPick(sec, file) {
    if (sec === 'notes') return pickNotePhotos([file]);
    var ids = PHOTO_IDS[sec];
    if (!ids || !file) return;
    var btn = $id(ids.btn);
    var heic = isHeicFile(file);
    var busyText = heic ? '변환 중…' : '사진 준비 중…'; // v1.8.64: 모래시계 없이 (v1.8.76: 📷은 아이콘으로)
    /* 쪽지의 사진 버튼은 글자 없는 아이콘(📷)이라, 글자를 넣으면 40px 버튼이 깨진다.
       아이콘 버튼은 이름(aria-label)만 바꿔 진행 상태를 알린다. */
    function markBusy(text) {
      if (!btn) return;
      if (ids.iconOnly) btn.setAttribute('aria-label', text);
      else setIconLabel(btn, 'camera', text);
    }
    if (btn) btn.disabled = true;
    markBusy(busyText);
    preparePhoto(file, { onConvert: function () { markBusy('변환 중…'); } }).then(function (url) {
      if (!url) {
        renderPhotoPreview(sec);
        toast(heic ? 'HEIC 사진을 바꾸지 못했어요. 다른 사진으로 해 보세요' : '사진을 넣지 못했어요. 다른 사진으로 해 보세요');
        return;
      }
      ui.photos[sec] = url;
      renderPhotoPreview(sec);
      toast('사진 1장을 붙였어요');
      // v1.8.24: 원격 방이면 고화질 원본을 Storage에 올려 주소로 바꾼다(실패하면 data URL 유지).
      remotePhoto(url).then(function (src) {
        if (src && src !== url && ui.photos[sec] === url) {
          ui.photos[sec] = src;
          renderPhotoPreview(sec);
        }
      });
    });
  }

  /* 저장할 때 한 번만 꺼내 가고, 폼의 미리보기는 비운다 */
  function takePendingPhoto(sec) {
    if (sec === 'notes') {
      var list = takeNotePhotos();
      return list[0] || '';
    }
    var url = C.safePhoto(ui.photos[sec]);
    ui.photos[sec] = '';
    renderPhotoPreview(sec);
    return url;
  }

  /* ================= 쪽지 사진 여러 장 (v1.8.13 · v1.8.33) =================
     쪽지 입력줄의 📷로 사진을 여러 장(최대 6장) 고를 수 있다.
     - 고른 사진은 보내기 전까지 입력줄 위에 가로 미리보기로 붙고, 장마다 ×로 뺄 수 있다.
     - 장마다 기존과 같은 축소(preparePhoto: 1600px WebP/JPEG)를 거친다.
     - 보내면 note.photos 배열이 되고, photo(첫 장)도 함께 남겨 예전 앱·푸시 알림·공유 링크와 호환된다.

     v1.8.33: 고른 즉시(변환 전) 미리보기를 띄우고, 변환·업로드는 뒤에서 이어서 한다.
     그래서 notePicker는 이제 '주소'가 아니라 '슬롯'(사진 한 칸) 목록이다.
       { key, file, src, objectUrl, state, failed, broken, dropped, settled, done }
       - src:      화면에 보여 줄 주소. 고르면 바로 blob: → 변환 끝나면 data: → 업로드 끝나면 https:
       - objectUrl: 미리보기용 blob: 주소(뺄 때·바꿀 때 revokeObjectURL로 정리)
       - state:    'converting'(변환 중) · 'ready'(변환 끝) · 'failed'(변환 실패)
       - done:     이 칸의 '변환 → 업로드'가 모두 끝나면 최종 주소(실패면 '')로 resolve되는 약속
     blob: 주소는 화면(미리보기·전송 준비 중인 말풍선)에만 쓰고, 저장(localStorage)·DB·broadcast에는
     절대 넣지 않는다. 보낼 때는 C.safePhotos(data:image/·https:만)로 걸러 낸다. */
  var notePicker = [];
  var noteSlotSeq = 0;
  /* v1.8.44: 지난번에 그린 사진 칸 수 — 미리보기 줄이 새로 생기거나 늘어났는지 비교한다. */
  var noteStripShown = 0;

  function isBlobUrl(v) { return /^blob:/i.test(String(v || '')); }

  /* 슬롯에서 지금 화면에 보여 줄 주소들 — 화면 전용(blob: 포함) */
  function noteSlotSources(list) {
    return (list || notePicker).map(function (s) { return (s && s.src) ? s.src : ''; });
  }

  /* 저장·전송에 넣어도 되는 주소만(data:image/·https:) — blob:은 여기서 빠진다 */
  function noteSafeSources(list) {
    return C.safePhotos(noteSlotSources(list));
  }

  /* 아직 변환·업로드가 끝나지 않은 칸이 있는지 */
  function noteSlotBusy(list) {
    return (list || notePicker).some(function (s) { return !!(s && !s.dropped && !s.failed && !s.settled); });
  }

  function releaseSlotBlob(slot) {
    if (!slot) return;
    if (slot.objectUrl) { revokeObjectUrl(slot.objectUrl); slot.objectUrl = ''; }
    /* v1.8.44: HEIC 내장 썸네일(blob:)도 함께 정리한다. */
    if (slot.thumbUrl) { revokeObjectUrl(slot.thumbUrl); slot.thumbUrl = ''; }
  }

  function slotSettle(slot, src) {
    if (!slot || slot.settled) return;
    slot.settled = true;
    try { if (slot.resolveDone) slot.resolveDone(src || ''); } catch (e) { /* 무시 */ }
  }

  /* 고른 사진 한 장의 칸을 만든다. 일반 사진은 브라우저가 바로 그릴 수 있어
     고른 즉시 blob: 주소로 썸네일을 띄운다(HEIC도 그릴 수 있는 기기에서는 이대로 보인다). */
  function addNoteSlot(file) {
    var slot = {
      key: 'n' + (++noteSlotSeq),
      file: file,
      heic: isHeicFile(file),
      src: '',
      objectUrl: '',
      thumbUrl: '',   // v1.8.44: HEIC 내장 JPEG 썸네일의 blob: 주소(화면 전용)
      state: 'converting',
      failed: false,
      broken: false,
      dropped: false,
      settled: false,
      resolveDone: null,
      finalSrc: ''
    };
    slot.done = new Promise(function (resolve) { slot.resolveDone = resolve; });
    /* v1.8.44: HEIC는 원본 그대로는 화면에 못 그리는 기기가 많다(앤드로이드 크롬 등).
       파일 전체를 먼저 붙이지 않고, 앞부분의 내장 JPEG 썸네일을 곧바로 띄운다.
       고화질 변환은 뒤에서 계속되고, 끝나면 data:로 갈아 끼우며 썸네일은 정리한다. */
    if (slot.heic) {
      startSlotThumb(slot);
      return slot;
    }
    var blob = objectUrlOf(file);
    if (blob) { slot.src = blob; slot.objectUrl = blob; }
    return slot;
  }

  /* HEIC 한 장의 내장 JPEG 썸네일을 비동기로 꺼내 곧바로 보여 준다(0.05초 목표).
     그사이 변환이 끝났거나 칸을 빼면 늦게 온 썸네일은 버리고 주소만 정리한다. */
  function startSlotThumb(slot) {
    if (!slot || !slot.file) return;
    var file = slot.file;
    /* v1.8.46: 썸네일 찾기가 끝나는 시점을 slot.thumbDone으로 남긴다 —
       상대에게 미리보기를 먼저 보낼 때(sendNotePreview) 이것을 잠깐 기다린다. */
    /* v1.8.47: HEIC를 직접 못 읽는 브라우저(안드로이드 크롬 등)는 먼저 HEIF 규격의 HEVC 썸네일을
       꺼내 디코딩한다(갤럭시 HEIC는 JPEG 썸네일이 없다). 없거나 실패하면 예전처럼 JPEG 조각을 찾는다. */
    var hevcFirst = !(heicNative === true || likelyNativeHeic());
    var first = hevcFirst ? extractHevcThumb(file) : Promise.resolve('');
    slot.thumbDone = first.then(function (url) {
      return url || extractEmbeddedJpeg(file);
    }).then(function (url) {
      if (!url) return '';
      if (slot.dropped || slot.settled || slot.state !== 'converting' || slot.src) {
        revokeObjectUrl(url);
        return '';
      }
      slot.thumbUrl = url;
      slot.src = url;
      slot.broken = false;
      renderNotePhotoStrip();
      paintPendingSendOf(slot);
      return url;
    });
  }

  /* 이미 준비된 주소(data:·https:)로 칸을 만든다(점검용·예전 값 복원용) */
  function readyNoteSlot(src) {
    var one = C.safePhoto(src);
    if (!one) return null;
    return {
      key: 'n' + (++noteSlotSeq),
      file: null,
      heic: false,
      src: one,
      objectUrl: '',
      state: 'ready',
      failed: false,
      broken: false,
      dropped: false,
      settled: true,
      resolveDone: null,
      finalSrc: one,
      done: Promise.resolve(one)
    };
  }

  /* ---- 미리보기 칸이 깜빡이지 않게 (v1.8.62) ----
     칸의 그림은 고르면 원본(또는 HEIC 썸네일) → 변환 끝나면 줄인 data: → 업로드 끝나면 https:로 바뀌었다.
     바뀔 때마다 줄 전체를 새로 그려, 같은 사진을 서버에서 다시 받는 동안 칸이 잠깐 비었다(깜빡임).
     - 업로드 뒤에도 칸은 이미 폰에 있는 그림(data:·blob:)을 계속 보여 준다(보낼 때는 slot.src의 https:를 쓴다).
     - 썸네일 → 고화질처럼 그림이 바뀔 때는 새 그림을 뒤에서 다 읽은 뒤 같은 <img>의 주소만 바꾼다.
     - 다시 그릴 때 이미 보이는 <img>는 새로 만들지 않고 그대로 옮겨 붙인다. */
  function stripShowSrc(slot) {
    var want = (slot && slot.src && !slot.broken) ? slot.src : '';
    if (!want) return '';
    var shown = slot.shown || '';
    if (!shown || want === shown) return want;
    if (/^https:/i.test(want) && /^(?:data|blob):/i.test(shown)) return shown; // 같은 사진 — 다시 받지 않는다
    stripPreload(slot, want);
    return shown;
  }

  function stripPreload(slot, want) {
    if (slot.preloading === want || !root.Image) return;
    slot.preloading = want;
    var im = new root.Image();
    function done(ok) {
      if (slot.preloading !== want) return;
      slot.preloading = '';
      if (slot.dropped) return;
      slot.shown = want;
      if (ok && slot.imgEl) {
        slot.imgEl.setAttribute('data-src', want);
        slot.imgEl.src = want; // 이미 읽어 둔 그림이라 비는 틈 없이 바뀐다
      } else {
        renderNotePhotoStrip();
      }
    }
    im.onload = function () {
      if (typeof im.decode === 'function') im.decode().then(function () { done(true); }, function () { done(true); });
      else done(true);
    };
    im.onerror = function () { done(false); };
    im.src = want;
  }

  /* 칸의 <img> — 같은 그림이면 지난번 것을 그대로 쓴다(새로 만들면 다시 그리느라 깜빡인다). */
  function stripImg(slot, show, idx) {
    if (slot.imgEl && slot.imgEl.getAttribute('data-src') === show) return slot.imgEl;
    var img = h('img', {
      attrs: { src: show, alt: '첨부한 사진 ' + (idx + 1) + ' 미리보기', 'data-src': show },
      on: {
        error: function () {
          if (slot.imgEl !== img) return;
          /* 브라우저가 못 그리는 사진(대개 HEIC)은 그림 대신 '변환 중' 칸으로 바꾼다. */
          slot.broken = true;
          slot.shown = '';
          slot.imgEl = null;
          paintPendingSendOf(slot);
          renderNotePhotoStrip();
        }
      }
    });
    slot.imgEl = img;
    slot.shown = show;
    return img;
  }

  function renderNotePhotoStrip() {
    var box = $id('notePhotoPreview'), btn = $id('notePhotoBtn');
    if (btn) {
      btn.setAttribute('aria-pressed', notePicker.length ? 'true' : 'false');
      btn.setAttribute('aria-label', notePicker.length
        ? '사진 더 붙이기 (' + notePicker.length + '/' + C.NOTE_PHOTOS_MAX + ')'
        : '사진·위치 붙이기'); // v1.8.95: [+] 하나로 사진·위치
      /* v1.8.33: 변환 중에도 사진 버튼은 잠그지 않는다(최대 6장이 찼을 때만 아래에서 안내). */
      btn.disabled = false;
    }
    /* v1.8.64: 그림이 아직 없는 칸(변환 중)은 아예 그리지 않는다 — 기다림 표시 없이,
       그림이 준비되는 순간 칸이 나타난다. 변환에 실패한 칸(×)은 빼라고 알려야 하므로 남긴다. */
    var visibleSlots = notePicker.filter(function (slot) {
      return !!(slot && (slot.failed || stripShowSrc(slot)));
    });
    var count = visibleSlots.length;
    /* v1.8.44: 미리보기 줄이 새로 생기거나 칸이 늘면 그만큼 대화창이 줄어
       마지막 쪽지가 줄에 가려진다. 바뀌기 전에 맨 아래를 보고 있었을 때만,
       그린 직후(과 다음 프레임) 대화창을 다시 맨 아래로 내린다.
       위에서 지난 대화를 올려 보고 있으면 그 자리를 그대로 지킨다. */
    var grew = count > noteStripShown;
    var keepEnd = grew ? chatAtEnd() : false;
    if (!box) { noteStripShown = count; return; }
    clear(box);
    box.hidden = !count;
    noteStripShown = count;
    if (!count) return;
    visibleSlots.forEach(function (slot) {
      var idx = notePicker.indexOf(slot);
      var converting = !!(slot && slot.state === 'converting' && !slot.dropped);
      var failed = !!(slot && slot.failed);
      var kids = [];
      var show = slot ? stripShowSrc(slot) : '';
      if (show) {
        kids.push(stripImg(slot, show, idx)); // v1.8.62: 깜빡이지 않게 같은 <img>를 이어 쓴다
      } else if (failed) {
        kids.push(h('div', { className: 'strip-wait is-failed', attrs: { 'aria-label': '사진을 넣지 못했어요' } }, [
          h('span', { text: '×' })
        ]));
      }
      /* v1.8.63: '변환 중' 배지와 흐림을 없앴다. 고른 사진(또는 HEIC 썸네일)이 바로 또렷하게 보이고,
         변환·업로드는 뒤에서 조용히 끝난다(그동안 전송도 막지 않는다). v1.8.64: 그림이 아직 없는 칸은 숨긴다.
         'converting' 클래스는 상태 표시용으로만 남는다(모양은 바꾸지 않는다). */
      kids.push(h('button', {
        className: 'photo-remove',
        text: '×',
        attrs: { type: 'button', 'aria-label': '사진 ' + (idx + 1) + ' 빼기' },
        on: { click: function () { removeNoteSlot(slot); } }
      }));
      // v1.9.23: 변환이 끝난 칸은 ✏️ 편집(자르기·모자이크·그리기)
      if (slot && slot.state === 'ready' && slot.editSrc) kids.push(h('button', {
        className: 'strip-edit', text: '✏️',
        attrs: { type: 'button', 'aria-label': '사진 ' + (idx + 1) + ' 편집' },
        on: { click: function () { openPhotoEdit(slot); } }
      }));
      box.appendChild(h('div', {
        className: 'strip-item' + (converting ? ' converting' : '') + (failed ? ' is-failed' : ''),
        attrs: { 'data-slot': slot ? slot.key : '' }
      }, kids));
    });
    /* v1.8.44: 줄이 커진 만큼 대화창을 맨 아래로 되돌린다(바뀌기 전에 맨 아래였을 때만). */
    if (keepEnd) { scrollChatToEnd(); scrollChatToEndNextFrame(); }
  }

  /* 미리보기에서 한 장 뺀다. 뒤에서 돌던 변환·업로드가 늦게 끝나도 결과는 무시하고
     이미 만든 blob: 주소는 지금 정리한다(메모리 누수 방지). */
  function removeNoteSlot(slot) {
    var i = notePicker.indexOf(slot);
    if (i >= 0) notePicker.splice(i, 1);
    if (!slot) { renderNotePhotoStrip(); return false; }
    slot.dropped = true;
    releaseSlotBlob(slot);
    slotSettle(slot, '');
    dropSlotFromPendingSends(slot);
    renderNotePhotoStrip();
    return i >= 0;
  }

  /* 고른 칸들을 뒤에서 변환(동시 PHOTO_PARALLEL장)하고, 한 장 끝나면 곧바로 업로드로 잇는다. */
  function startNoteSlotPrep(slots) {
    if (!slots || !slots.length) return;
    var files = slots.map(function (s) { return s.file; });
    preparePhotoList(files, function (i, url) {
      slotConverted(slots[i], url);
    }, function () {
      var failed = slots.filter(function (s) { return s && s.failed; });
      renderNotePhotoStrip();
      if (failed.length) {
        var heic = failed.some(function (s) { return s.heic; });
        toast(heic
          ? 'HEIC 사진을 바꾸지 못했어요. 다른 사진으로 해 보세요'
          : '사진 ' + failed.length + '장을 넣지 못했어요. 다른 사진으로 해 보세요');
      }
    }, function (i) {
      return {
        blobUrl: (slots[i] && slots[i].objectUrl) || '',
        thumbFirst: (slots[i] && slots[i].thumbDone) || null, // v1.8.47: 썸네일 디코딩을 먼저 끝내게

        onConvert: function () {
          var slot = slots[i];
          if (slot && !slot.dropped) { slot.state = 'converting'; renderNotePhotoStrip(); }
        }
      };
    });
  }

  /* 변환 한 장이 끝났다 → 미리보기를 data:로 바꾸고 곧바로 Storage 업로드로 이어 간다. */
  function slotConverted(slot, url) {
    if (!slot) return;
    if (slot.dropped) { slotSettle(slot, ''); return; }
    if (!url) {
      slot.failed = true;
      slot.src = '';
      slot.state = 'failed';
      releaseSlotBlob(slot);
      renderNotePhotoStrip();
      paintPendingSendOf(slot);
      slotSettle(slot, '');
      return;
    }
    slot.src = url;      // blob: → data: (같은 그림이라 미리보기는 그대로 보인다)
    slot.broken = false; // 변환된 data:는 그릴 수 있다
    slot.file = null;    // 원본 File은 더 쓰지 않는다(메모리) — 변환된 주소로 충분
    slot.state = 'ready';
    slot.finalSrc = url;
    slot.editSrc = url; // v1.9.23: 편집기는 이 data:로 연다(업로드 뒤 https로 바뀌어도)
    renderNotePhotoStrip();
    paintPendingSendOf(slot);
    releaseSlotBlob(slot); // 이제 미리보기·말풍선 모두 data:를 쓴다
    uploadNoteSlot(slot, url).then(function (src) {
      if (slot.dropped) { slotSettle(slot, ''); return; }
      if (src && !isBlobUrl(src)) {
        slot.finalSrc = src;
        if (slot.src === url && src !== url) {
          slot.src = src;
          slot.broken = false;
          renderNotePhotoStrip();
          paintPendingSendOf(slot);
        }
      }
      slotSettle(slot, slot.finalSrc || url);
    });
  }

  /* 변환 끝난 사진을 Supabase Storage 주소로 바꾼다(로컬·실패·오프라인이면 data: 그대로). */
  function uploadNoteSlot(slot, dataUrl) {
    if (!slot || slot.dropped || !photoUploadable(dataUrl)) return Promise.resolve(dataUrl || '');
    return uploadPhoto(dataUrl).then(function (r) {
      var src = (r && r.src) ? String(r.src) : '';
      return (src && !isBlobUrl(src)) ? src : (dataUrl || '');
    }, function () { return dataUrl || ''; });
  }

  function pickNotePhotos(files) {
    var list = [];
    for (var i = 0; i < (files ? files.length : 0); i++) if (files[i]) list.push(files[i]);
    if (!list.length) return;
    var room = C.NOTE_PHOTOS_MAX - notePicker.length;
    if (room <= 0) { toast('사진은 한 장에 ' + C.NOTE_PHOTOS_MAX + '장까지 붙일 수 있어요'); return; }
    if (list.length > room) {
      toast('사진은 ' + C.NOTE_PHOTOS_MAX + '장까지라 ' + room + '장만 붙였어요');
      list = list.slice(0, room);
    }
    /* 25MB가 넘거나 사진이 아닌 파일은 슬롯을 잡기 전에 뺀다. */
    var picked = [], tooBig = 0;
    for (var j = 0; j < list.length; j++) {
      var f = list[j];
      if (Number(f.size) > PHOTO_FILE_MAX) { tooBig++; continue; }
      var type = String(f.type || '');
      if (type && type.indexOf('image/') !== 0 && !isHeicFile(f)) continue;
      picked.push(f);
    }
    if (tooBig) toast('25MB가 넘는 사진은 넣지 못해요');
    if (!picked.length) {
      if (!tooBig) toast('사진을 넣지 못했어요. 다른 사진으로 해 보세요');
      return;
    }
    /* v1.8.33: 고른 즉시 슬롯(미리보기 칸)을 고른 순서대로 잡는다 — 변환을 기다리지 않는다. */
    var slots = [];
    for (var k = 0; k < picked.length; k++) {
      var slot = addNoteSlot(picked[k]);
      notePicker.push(slot);
      slots.push(slot);
    }
    renderNotePhotoStrip();
    startNoteSlotPrep(slots);  // 변환·업로드는 뒤에서
  }

  /* ================= 사진 붙이기 메뉴 (v1.8.42) =================
     입력줄의 📷을 누르면 '📷 사진 촬영'과 '🖼️ 앨범에서 선택' 중에서 고른다.
     촬영한 사진도 앨범과 같은 길(즉시 미리보기 → 비동기 압축·업로드)을 탄다. */
  function notePhotoMenuEl() { return $id('notePhotoMenu'); }

  /* 이 노드가 root 안에 있는지 — DOM contains·closest 없이 parentNode로 올라가며 본다 */
  function nodeWithin(node, root) {
    while (node) {
      if (node === root) return true;
      node = node.parentNode;
    }
    return false;
  }

  function notePhotoMenuOpen() {
    var m = notePhotoMenuEl();
    return !!(m && !m.hidden);
  }

  function setNotePhotoMenu(open) {
    var m = notePhotoMenuEl(), btn = $id('notePhotoBtn');
    if (m) m.hidden = !open;
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    return open;
  }

  function closeNotePhotoMenu() { return setNotePhotoMenu(false); }

  /* [+] 버튼(v1.8.95): 메뉴(사진 촬영 · 앨범 · 내 위치)를 열고 닫는다.
     사진 6장이 다 찼어도 위치는 보낼 수 있게 메뉴는 연다 — 사진 두 줄만 흐리게, 누르면 안내. */
  function notePhotosFull() { return notePicker.length >= C.NOTE_PHOTOS_MAX; }
  function notePhotosFullToast() {
    if (!notePhotosFull()) return false;
    toast('사진은 한 장에 ' + C.NOTE_PHOTOS_MAX + '장까지 붙일 수 있어요');
    return true;
  }
  function toggleNotePhotoMenu() {
    if (notePhotoMenuOpen()) return closeNotePhotoMenu();
    if (stickerPanelOpen()) closeStickerPanel(); // v1.9.25: 사진 메뉴를 열면 이모티콘 판은 접는다
    var full = notePhotosFull();
    ['notePhotoCamBtn', 'notePhotoAlbumBtn'].forEach(function (id) {
      var b = $id(id);
      if (b) b.setAttribute('aria-disabled', full ? 'true' : 'false');
    });
    return setNotePhotoMenu(true);
  }

  /* 📷 사진 촬영 — v1.8.66: 화면 속 카메라(채팅 위에 아래쪽 창)로 바로 찍는다.
     카메라를 못 쓰는 브라우저면 예전처럼 카메라 앱(capture=environment 입력)을 연다. */
  function startNoteCamera() {
    closeNotePhotoMenu();
    if (notePhotosFullToast()) return false;
    if (camSupported()) return openNoteCam();
    return openCameraApp();
  }

  function openCameraApp() {
    var input = $id('noteCameraInput');
    if (input) input.click();
    return false;
  }

  /* ================= 화면 속 카메라 (v1.8.66) =================
     getUserMedia로 카메라 화면을 아래쪽 창에 띄운다(채팅은 위에 그대로 보인다).
     - 셔터: 갤럭시(크롬)는 ImageCapture.takePhoto()로 카메라 최대 해상도 사진을, 그 밖(아이폰 사파리 등)은
       지금 화면을 그대로 캡처한다. 찍은 사진은 앨범과 같은 길(pickNotePhotos)로 미리보기 칸에 붙고 창은 닫힌다.
     - 권한을 거절했거나 카메라를 열 수 없으면 창에 이유와 '카메라 앱으로 찍기' 버튼을 보여 준다.
     - 창을 닫거나, 다른 탭으로 가거나, 앱이 가려지면 카메라를 바로 끈다(배터리·개인정보). */
  var cam = { stream: null, facing: 'environment', busy: false, token: 0 };
  var CAM_SHOT_TIMEOUT = 2500;

  function camSupported() {
    return !!(root.navigator && root.navigator.mediaDevices &&
      typeof root.navigator.mediaDevices.getUserMedia === 'function');
  }

  function noteCamOpen() {
    var s = $id('noteCamSheet');
    return !!(s && !s.hidden);
  }

  function camStopStream() {
    if (cam.stream) {
      try { cam.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* 무시 */ } }); } catch (e2) { /* 무시 */ }
      cam.stream = null;
    }
    var v = $id('noteCamVideo');
    if (v) { try { v.srcObject = null; } catch (e3) { /* 무시 */ } }
  }

  function camMessage(text, fallback) {
    var m = $id('noteCamMsg'), fb = $id('noteCamFallback');
    if (m) { m.textContent = text || ''; m.hidden = !text; }
    if (fb) fb.hidden = !fallback;
  }

  function camStart() {
    var token = ++cam.token;
    camStopStream();
    camMessage('', false);
    var view = $id('noteCamView');
    if (view && view.classList) view.classList.toggle('front', cam.facing === 'user');
    var constraints = {
      audio: false,
      video: { facingMode: { ideal: cam.facing }, width: { ideal: 1920 }, height: { ideal: 1440 } }
    };
    var p;
    try { p = root.navigator.mediaDevices.getUserMedia(constraints); } catch (e) { p = Promise.reject(e); }
    return Promise.resolve(p).then(function (stream) {
      if (token !== cam.token || !noteCamOpen()) {
        try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* 무시 */ }
        return false;
      }
      cam.stream = stream;
      var v = $id('noteCamVideo');
      if (v) {
        try { v.srcObject = stream; } catch (e2) { /* 무시 */ }
        try { var pl = v.play && v.play(); if (pl && pl.catch) pl.catch(function () { /* 자동 재생 실패: 무시 */ }); } catch (e3) { /* 무시 */ }
      }
      return true;
    }, function (err) {
      if (token !== cam.token) return false;
      var name = String((err && err.name) || '');
      var denied = name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError';
      camMessage(denied
        ? '카메라 권한이 꺼져 있어요. 휴대폰 설정에서 이 앱의 카메라를 허용하거나, 아래 버튼으로 카메라 앱을 쓰세요.'
        : '카메라를 열지 못했어요. 아래 버튼으로 카메라 앱을 쓰세요.', true);
      return false;
    });
  }

  function openNoteCam() {
    var s = $id('noteCamSheet');
    if (!s) return openCameraApp();
    if (notePicker.length >= C.NOTE_PHOTOS_MAX) {
      toast('사진은 한 장에 ' + C.NOTE_PHOTOS_MAX + '장까지 붙일 수 있어요');
      return false;
    }
    s.hidden = false;
    camLiftChat(true);
    camStart();
    backOpen('camera', closeNoteCam); // v1.8.67: 뒤로 가기는 카메라 창만 닫는다
    return true;
  }

  /* 카메라 창이 아래쪽을 덮으므로, 채팅 목록 아래에 창 높이만큼 여유를 주고 맨 아래로 내려
     최근 메시지가 창 바로 위에 보이게 한다(입력줄은 열린 동안 숨긴다 — CSS body.cam-open). */
  function camLiftChat(on) {
    var body = document.body, list = $id('noteList'), s = $id('noteCamSheet');
    if (body && body.classList) body.classList.toggle('cam-open', !!on);
    if (!list || !list.style) return;
    if (!on) { list.style.paddingBottom = ''; scrollChatToEnd(); return; }
    list.style.paddingBottom = '';
    var vh = root.innerHeight || 0;
    var sheetTop = (s && s.getBoundingClientRect) ? s.getBoundingClientRect().top : vh;
    var listBottom = list.getBoundingClientRect ? list.getBoundingClientRect().bottom : vh;
    var covered = Math.max(0, Math.round(listBottom - sheetTop));
    if (covered) list.style.paddingBottom = (covered + 8) + 'px';
    scrollChatToEnd();
  }

  function closeNoteCam(fromBack) {
    if (noteCamOpen() && fromBack !== true) backClosed('camera'); // v1.8.67
    cam.token++;
    cam.busy = false;
    camStopStream();
    camMessage('', false);
    var s = $id('noteCamSheet');
    var wasOpen = !!(s && !s.hidden);
    if (s) s.hidden = true;
    if (wasOpen) camLiftChat(false);
    return true;
  }

  function flipNoteCam() {
    cam.facing = cam.facing === 'environment' ? 'user' : 'environment';
    return camStart();
  }

  /* 지금 화면(<video>)을 그대로 JPEG로 */
  function camGrabFrame() {
    return new Promise(function (resolve) {
      var v = $id('noteCamVideo');
      var w = v && v.videoWidth, hh = v && v.videoHeight;
      if (!w || !hh || !document.createElement) { resolve(null); return; }
      var c = document.createElement('canvas');
      c.width = w;
      c.height = hh;
      var ctx = c.getContext && c.getContext('2d');
      if (!ctx) { resolve(null); return; }
      try { ctx.drawImage(v, 0, 0, w, hh); } catch (e) { resolve(null); return; }
      if (typeof c.toBlob === 'function') c.toBlob(function (b) { resolve(b || null); }, 'image/jpeg', 0.92);
      else resolve(null);
    });
  }

  function captureNoteCam() {
    if (cam.busy || !cam.stream) return Promise.resolve(false);
    cam.busy = true;
    var view = $id('noteCamView');
    if (view && view.classList) { view.classList.remove('shot'); void view.offsetWidth; view.classList.add('shot'); }
    var track = null;
    try { track = cam.stream.getVideoTracks()[0] || null; } catch (e) { track = null; }
    var shot;
    if (root.ImageCapture && track) {
      var full;
      try { full = new root.ImageCapture(track).takePhoto(); } catch (e2) { full = Promise.resolve(null); }
      shot = withTimeoutOr(full, CAM_SHOT_TIMEOUT, null).then(function (b) {
        return (b && b.size) ? b : camGrabFrame();
      });
    } else {
      shot = camGrabFrame();
    }
    return shot.then(function (blob) {
      cam.busy = false;
      if (!blob) { toast('사진을 찍지 못했어요. 다시 해 보세요'); return false; }
      var file;
      try { file = new root.File([blob], 'camera-' + Date.now() + '.jpg', { type: 'image/jpeg' }); }
      catch (e3) { file = blob; }
      closeNoteCam();
      pickNotePhotos([file]);
      return true;
    }, function () {
      cam.busy = false;
      toast('사진을 찍지 못했어요. 다시 해 보세요');
      return false;
    });
  }

  /* 🖼️ 앨범에서 선택 — 메뉴를 닫고 여러 장 고를 수 있는 입력을 연다 */
  function startNoteAlbum() {
    closeNotePhotoMenu();
    if (notePhotosFullToast()) return false;
    var input = $id('notePhoto');
    if (input) input.click();
  }

  /* 보낼 때: 저장·전송에 넣어도 되는 주소만 꺼내고 미리보기 칸은 비운다. */
  function takeNotePhotos() {
    var list = noteSafeSources(notePicker);
    var slots = notePicker.slice();
    notePicker = [];
    slots.forEach(function (s) { if (s && !pendingSendUsesSlot(s)) releaseSlotBlob(s); });
    renderNotePhotoStrip();
    return list;
  }

  /* 보낼 때: 칸 목록을 통째로 떼어 낸다(사진이 아직 변환·업로드 중인 쪽지용 — 전송 준비). */
  function detachNoteSlots() {
    var slots = notePicker.slice();
    notePicker = [];
    renderNotePhotoStrip();
    return slots;
  }

  /* 쪽지 수정 시트의 사진 여러 장(같은 규칙: 최대 6장, 장마다 ×로 뻄) */
  var editPhotos = [];

  function renderEditPhotoStrip() {
    var box = $id('editPhotoPreview'), btn = $id('editPhotoBtn');
    if (btn) {
      setIconLabel(btn, 'camera', editPhotos.length ? '사진 더 붙이기' : '사진 붙이기'); // v1.8.99
      btn.setAttribute('aria-pressed', editPhotos.length ? 'true' : 'false');
    }
    if (!box) return;
    clear(box);
    box.hidden = !editPhotos.length;
    if (!editPhotos.length) return;
    editPhotos.forEach(function (url, idx) {
      box.appendChild(h('div', { className: 'strip-item' }, [
        h('img', { attrs: { src: viewSrc(url), alt: '사진 ' + (idx + 1) + ' 미리보기' } }), // v1.8.68
        h('button', {
          className: 'photo-remove',
          text: '×',
          attrs: { type: 'button', 'aria-label': '사진 ' + (idx + 1) + ' 빼기' },
          on: { click: function () { editPhotos.splice(idx, 1); renderEditPhotoStrip(); } }
        })
      ]));
    });
  }

  function pickEditPhotos(files) {
    var list = [];
    for (var i = 0; i < (files ? files.length : 0); i++) if (files[i]) list.push(files[i]);
    if (!list.length) return;
    var room = C.NOTE_PHOTOS_MAX - editPhotos.length;
    if (room <= 0) { toast('사진은 ' + C.NOTE_PHOTOS_MAX + '장까지 붙일 수 있어요'); return; }
    if (list.length > room) {
      toast('사진은 ' + C.NOTE_PHOTOS_MAX + '장까지라 ' + room + '장만 붙였어요');
      list = list.slice(0, room);
    }
    /* v1.8.28: 쪽지와 같은 방식 — 동시에 준비하고 고른 순서대로 미리보기에 채운다. */
    var ready = new Array(list.length);
    var head = 0;
    function drawReady() {
      while (head < ready.length && ready[head] !== undefined) {
        var url = ready[head];
        head++;
        if (url && editPhotos.length < C.NOTE_PHOTOS_MAX) {
          editPhotos.push(url);
          renderEditPhotoStrip();
          upgradePhotoInList(editPhotos, url, renderEditPhotoStrip);
        }
      }
    }
    preparePhotoList(list, function (i, url) {
      ready[i] = url;
      drawReady();
    }, function () {
      renderEditPhotoStrip();
    });
  }

  /* 목록 카드의 작은 썸네일 (누르면 크게 보기)
     v1.8.14: 한 쪽지의 사진 여러 장을 넘겨 볼 수 있도록 묶음(group)과 순번(index)을 함께 넘긴다. */
  function photoThumb(url, label, group, index, live) {
    var src = C.safePhoto(url) || (live && isBlobUrl(url) ? String(url) : '');
    if (!src) return null;
    var many = Array.isArray(group) && group.length > 1;
    return h('button', {
      className: 'thumb',
      attrs: { type: 'button', 'aria-label': (label || '사진') + ' 크게 보기' },
      on: {
        click: function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          if (many) openLightbox(group, typeof index === 'number' ? index : 0, !!live);
          else openLightbox(src, label || '사진', !!live);
        }
      }
    }, [thumbImg(src, { alt: '', loading: 'lazy', decoding: 'async' })]); // v1.8.58: 작은 칸에는 썸네일
  }

  /* v1.8.33: 사진이 아직 변환 중인 자리(말풍선 안의 빈 칸)
     v1.8.64: ⏳·점선 없이 눈에 띄지 않는 빈 자리 — 여러 장일 때 칸 수·순서만 지킨다. */
  function photoWaitingTile(idx) {
    return h('div', {
      className: 'thumb thumb-wait',
      attrs: { role: 'img', 'aria-label': '사진 ' + (idx + 1) + ' 준비 중' }
    });
  }

  /* ================= 사진 크게 보기 (라이트박스) =================
     v1.8.14: 여러 장이면 ‹ › 화살표·개수 표시·손가락 넘김·← → 키로 넘겨 본다.
       openLightbox(url, alt)            → 한 장 (예전 호출 그대로)
       openLightbox([url, url, url], 1)  → 여러 장, 두 번째(0부터)부터
     배경(어두운 영역)을 누르면 닫히고, 사진·화살표·개수는 눌러도 닫히지 않는다. */
  /* ---- 뒤로 가기로 창만 닫기 (v1.8.67) ----
     홈 화면 앱(갤럭시 크롬 웹앱)에서 사진 크게 보기·사진 모아보기·카메라 창을 연 채 뒤로 가기를 누르면,
     방문 기록에 쌓인 것이 없어 앱 자체가 뒤로(홈 화면으로) 나갔다. 창을 열 때 기록을 한 칸 쌓고(pushState),
     뒤로 가기(popstate)가 오면 맨 위 창만 닫는다. ✕·바깥 탭으로 닫을 때는 쌓아 둔 칸을 history.back()으로
     조용히 걷어 낸다(그때 오는 popstate는 건너뛴다). 주소(#tab=…)는 바꾸지 않는다. */
  var backStack = [];   // [{ name, close }] — 아래에서 위로
  var backSkip = 0;     // 우리가 부른 history.back()이 만들 popstate 수

  function backOpen(name, close) {
    for (var i = 0; i < backStack.length; i++) if (backStack[i].name === name) return false;
    if (!(root.history && typeof root.history.pushState === 'function')) return false;
    /* v1.9.49: 다른 창을 막 닫아 history.back()이 아직 도는 중이면(지도 → 수정 창) 그것이 끝난 뒤에 쌓는다.
       바로 쌓으면 새 칸이 걷혀서, 이 창을 닫을 때 앱 밖으로 나가 버린다. */
    var wait = backSkip > 0;
    if (!wait) { try { root.history.pushState({ doryBack: name }, ''); } catch (e) { return false; } }
    backStack.push({ name: name, close: close, wait: wait, len: wait ? 0 : root.history.length });
    return true;
  }

  /* 창을 ✕·바깥 탭으로 닫았을 때: 그 창이 쌓아 둔 칸을 걷어 낸다. */
  function backClosed(name) {
    for (var i = backStack.length - 1; i >= 0; i--) {
      if (backStack[i].name !== name) continue;
      if (backStack.splice(i, 1)[0].wait) return true; // 아직 기록에 쌓기 전
      backSkip++;
      try { root.history.back(); } catch (e) { backSkip--; }
      return true;
    }
    return false;
  }

  /* 뒤로 가기: 맨 위 창만 닫는다(그 창의 close는 fromBack=true로 불려 기록을 다시 걷지 않는다). */
  function onBackPop() {
    // v1.9.49: 창을 연 뒤 탭이 바뀌었으면(알림을 눌러 채팅으로 등) 걷어 낸 기록의 옛 주소가 탭을 되돌리지 않게 한다
    if (backSkip > 0) {
      backSkip--;
      setUrlTab(ui.tab);
      if (!backSkip) backStack.forEach(function (x) {
        if (!x.wait) return;
        x.wait = false;
        try { root.history.pushState({ doryBack: x.name }, ''); x.len = root.history.length; } catch (e) { /* 무시 */ }
      });
      return false;
    }
    var top = backStack.pop();
    if (!top) return false;
    /* v1.9.51: 창을 연 채 알림을 누르면(주소가 #tab=notes로 바뀜) 그때도 popstate가 온다. 기록이 더 길어졌으면 뒤로 간 것이 아니라
       새 주소로 들어온 것이므로, 주소를 되돌리지 않고 뒤이어 오는 hashchange가 그 탭을 열게 한다. */
    if (!(top.len && root.history.length > top.len)) setUrlTab(ui.tab);
    try { top.close(true); } catch (e) { /* 무시 */ }
    return true;
  }

  var lbPhotos = [];
  var lbIndex = 0;
  var lbAlt = '사진';
  var lbSwipedAt = 0;
  /* v1.8.15: 사진 확대(핀치·더블 탭)와 끌어 옮기기
     - 배율은 1~4, 더블 탭은 1x ↔ 2.5x
     - 배율이 1보다 크면 한 손가락 끌기는 '옮기기'이고 사진 넘기기·닫기가 일어나지 않는다
     - 배율이 1이면 예전(v1.8.14)처럼 가로로 밀어 사진을 넘긴다 */
  var LB_MIN_SCALE = 1;
  var LB_MAX_SCALE = 4;
  var LB_DOUBLE_SCALE = 2.5;
  var LB_DOUBLE_MS = 300; // 더블 탭으로 보는 시간
  var LB_TAP_SLOP = 12;   // 이보다 적게 움직였을 때 '탭'
  var lbScale = 1;
  var lbPanX = 0;
  var lbPanY = 0;
  var lbTouch = null;   // 지금 손가락 제스처 { mode: 'pinch' | 'pan' | 'swipe', ... }
  var lbLastTap = null; // 더블 탭 판정용 { t, x, y }

  function openLightbox(src, alt, allowLive) {
    var box = $id('lightbox'), img = $id('lightboxImg');
    if (!box || !img) return;
    var list = [], start = 0, label = '사진';
    /* v1.8.33: 내 화면에만 있는 준비 중 사진(blob:)은 allowLive일 때만 — 저장·전송 값은 늘 safePhoto를 거친다. */
    function pick(v) { return C.safePhoto(v) || (allowLive && isBlobUrl(v) ? String(v) : ''); }
    if (Array.isArray(src)) {
      /* v1.8.25: 사진 모아보기처럼 여러 항목에서 모은 목록에는 쪽지 1건의 6장 상한을 두지 않는다.
         C.safePhotos는 쪽지 한 건(NOTE_PHOTOS_MAX)의 상한·검증용이므로 그대로 두고,
         여기서는 각 장에만 C.safePhoto를 걸어 유효한 사진을 전부 담는다.
         (예전에는 12장을 넘겨도 앞 6장만 라이트박스에 들어가 7번째부터 잘렸다) */
      for (var n = 0; n < src.length; n++) {
        var valid = pick(src[n]);
        if (valid) list.push(valid);
      }
      start = (typeof alt === 'number' && isFinite(alt)) ? Math.floor(alt) : 0;
    } else {
      var one = pick(src);
      if (one) list = [one];
      label = alt || '사진';
    }
    if (!list.length) return;
    if (start < 0) start = 0;
    if (start > list.length - 1) start = list.length - 1;
    lbPhotos = list;
    lbIndex = start;
    lbAlt = label;
    lbSwipedAt = 0;
    showLightboxPhoto();
    var wasOpen = box.classList.contains('open');
    box.classList.add('open');
    box.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    if (!wasOpen) backOpen('lightbox', closeLightbox); // v1.8.67: 뒤로 가기는 사진만 닫는다
  }

  function paintLightboxCount() { setEditText('lightboxCount', (lbIndex + 1) + ' / ' + lbPhotos.length); }
  function showLightboxPhoto() {
    var img = $id('lightboxImg');
    var count = $id('lightboxCount');
    var prev = $id('lightboxPrev');
    var next = $id('lightboxNext');
    if (!img || !lbPhotos.length) return;
    var total = lbPhotos.length;
    var many = total > 1;
    img.setAttribute('src', lbPhotos[lbIndex]);
    img.setAttribute('alt', lbAlt + (many ? ' (' + (lbIndex + 1) + '/' + total + ')' : ''));
    lbMoveClear(); // v1.9.52: 끌던 자리·넘어가던 움직임을 걷고
    if (count) { paintLightboxCount(); count.hidden = !many; }
    if (prev) prev.hidden = !many;
    if (next) next.hidden = !many;
    var box = $id('lightbox');
    if (box) box.setAttribute('data-multi', many ? '1' : '0');
    resetLightboxZoom(); // 사진을 바꾸면 항상 원래 크기·가운데에서 시작한다
  }

  /* 확대 상태를 사진에 그대로 반영한다. 배율 1이면 변형을 지운다. */
  function applyLightboxZoom() {
    var img = $id('lightboxImg');
    var box = $id('lightbox');
    if (img && img.style) {
      if (lbScale <= 1.001) {
        img.style.transform = '';
        img.style.transformOrigin = '';
      } else {
        img.style.transform = 'translate(' + lbPanX + 'px, ' + lbPanY + 'px) scale(' + lbScale + ')';
        img.style.transformOrigin = 'center center';
      }
    }
    if (box && box.setAttribute) box.setAttribute('data-zoom', lbScale > 1.001 ? '1' : '0');
  }

  /* 화면에 그려진 사진 크기(px). 옮길 수 있는 한계를 구할 때 쓴다.
     아직 그려지기 전(DOM 스텁 등)에는 화면 크기로 대신한다. */
  function lbPhotoSize() {
    var img = $id('lightboxImg');
    var w = 0, h = 0;
    if (img) {
      w = Number(img.clientWidth) || 0;
      h = Number(img.clientHeight) || 0;
      if ((!w || !h) && img.getBoundingClientRect) {
        var r = img.getBoundingClientRect();
        if (r) { w = w || Number(r.width) || 0; h = h || Number(r.height) || 0; }
      }
    }
    if (!w) w = Number(root.innerWidth) || 0;
    if (!h) h = Number(root.innerHeight) || 0;
    return { w: w, h: h };
  }

  /* 그 배율에서 사진이 화면 밖으로 완전히 나가지 않는 최대 이동 거리. */
  function lbPanLimit(scale) {
    var size = lbPhotoSize();
    var s = Number(scale) > 1 ? Number(scale) : 1;
    return { x: Math.max(0, size.w * (s - 1) / 2), y: Math.max(0, size.h * (s - 1) / 2) };
  }

  function clampLightboxPan(x, y, scale) {
    var lim = lbPanLimit(scale);
    var px = Number(x) || 0, py = Number(y) || 0;
    if (px < -lim.x) px = -lim.x; else if (px > lim.x) px = lim.x;
    if (py < -lim.y) py = -lim.y; else if (py > lim.y) py = lim.y;
    return { x: px, y: py };
  }

  /* 확대 배율·이동 위치를 정한다. 배율 1~4, 배율 1이면 이동은 0. */
  function setLightboxZoom(scale, panX, panY) {
    var s = Number(scale);
    if (!isFinite(s)) s = LB_MIN_SCALE;
    if (s < LB_MIN_SCALE) s = LB_MIN_SCALE;
    if (s > LB_MAX_SCALE) s = LB_MAX_SCALE;
    if (s <= 1.001) {
      lbScale = LB_MIN_SCALE;
      lbPanX = 0;
      lbPanY = 0;
    } else {
      lbScale = s;
      var p = clampLightboxPan(panX, panY, s);
      lbPanX = p.x;
      lbPanY = p.y;
    }
    applyLightboxZoom();
    return lbScale;
  }

  function resetLightboxZoom() {
    lbScale = LB_MIN_SCALE;
    lbPanX = 0;
    lbPanY = 0;
    lbTouch = null;
    lbLastTap = null;
    applyLightboxZoom();
  }

  function lightboxZoomed() { return lbScale > 1.001; }

  /* 탭 한 번을 기록한다. 300ms 안에 가까운 곳을 한 번 더 탭하면 더블 탭으로 보고
     배율을 1x ↔ 2.5x로 바꾼다(바꿨으면 true). */
  function lightboxTap(x, y) {
    var now = Date.now();
    var px = Number(x) || 0, py = Number(y) || 0;
    var last = lbLastTap;
    var near = !!last && Math.abs(px - last.x) <= 30 && Math.abs(py - last.y) <= 30;
    if (last && near && (now - last.t) <= LB_DOUBLE_MS) {
      lbLastTap = null;
      lbTouch = null;
      if (lightboxZoomed()) setLightboxZoom(LB_MIN_SCALE, 0, 0);
      else setLightboxZoom(LB_DOUBLE_SCALE, 0, 0);
      return true;
    }
    lbLastTap = { t: now, x: px, y: py };
    return false;
  }

  function lbTouchPoint(t) { return { x: Number(t && t.clientX) || 0, y: Number(t && t.clientY) || 0 }; }
  function lbTouchDist(a, b) {
    var p = lbTouchPoint(a), q = lbTouchPoint(b);
    var dx = q.x - p.x, dy = q.y - p.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function lbTouchMid(a, b) {
    var p = lbTouchPoint(a), q = lbTouchPoint(b);
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  }

  /* 다음(+1)·이전(-1) 사진. 끝에서 넘어가면 반대편으로 이어진다. 한 장이면 아무 것도 하지 않는다. */
  function lbStep(delta) {
    if (lbPhotos.length < 2) return false;
    lbIndex = (lbIndex + delta + lbPhotos.length) % lbPhotos.length;
    showLightboxPhoto();
    return true;
  }

  /* ---- 손가락을 따라오는 넘기기 (v1.9.52) — 사진 크게 보기·올해 돌아보기가 같이 쓴다 ----
     · 8px 움직이면 가로인지 세로인지 정한다.  · 폭의 1/4을 넘기거나 빠르게 튕기면 넘어가고, 아니면 제자리로.
     · 더 넘길 것이 없는 쪽은 살짝만 끌리다 돌아온다. */
  var SWIPE = { lock: 8, part: 0.25, flick: 0.4, flickMin: 24, ms: 280, ease: 'cubic-bezier(.2, .8, .2, 1)' }; // flick: px/ms · ms와 ease는 CSS --mo-open과 같게
  function swipeStart(x, y) { return { x0: x, y0: y, dx: 0, dy: 0, axis: '', lt: Date.now(), vx: 0, vy: 0, pts: [{ x: x, y: y, t: Date.now() }] }; }
  function swipeMove(s, x, y) {
    var now = Date.now(), p, dt;
    s.dx = x - s.x0; s.dy = y - s.y0;
    // 빠르기는 최근 0.1초의 평균(마지막 한 점만 보면 들쭉날쭉하다)
    s.pts.push({ x: x, y: y, t: now });
    while (s.pts.length > 2 && now - s.pts[0].t > 100) s.pts.shift();
    p = s.pts[0]; dt = now - p.t;
    if (dt > 0) { s.vx = (x - p.x) / dt; s.vy = (y - p.y) / dt; }
    s.lt = now;
    if (!s.axis && Math.max(Math.abs(s.dx), Math.abs(s.dy)) >= SWIPE.lock) s.axis = Math.abs(s.dx) > Math.abs(s.dy) ? 'x' : 'y';
    return s;
  }
  /* 손을 뗐을 때 넘어가나. 멈췄다 떼면(0.1초) 튕긴 것이 아니다. */
  function swipePasses(d, v, size, s) {
    if (Math.abs(d) > size * SWIPE.part) return true;
    return Date.now() - s.lt < 100 && Math.abs(v) > SWIPE.flick && Math.abs(d) > SWIPE.flickMin && (v > 0) === (d > 0);
  }
  function swipeResist(d, size) { var a = Math.abs(d) / size; return (d < 0 ? -1 : 1) * size * 0.2 * (1 - 1 / (a * 3 + 1)); }
  function calmMotion() { try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }

  var lbGhost = null; // 옆에서 따라 들어오는 사진 { side, el }
  var lbMove = 0;     // 넘어가는·돌아오는 움직임이 끝나기를 기다리는 타이머
  function lbWide() { var b = $id('lightbox'); return ((b && Number(b.clientWidth)) || 0) + 24; }
  function lbNeighbor(side) { return lbPhotos[lbIndex + side] || ''; }
  /* 손가락·움직임이 남긴 것을 모두 걷는다(사진은 그대로) */
  function lbMoveClear() {
    if (lbMove) { clearTimeout(lbMove); lbMove = 0; }
    if (lbGhost && lbGhost.el.parentNode) lbGhost.el.parentNode.removeChild(lbGhost.el);
    lbGhost = null;
    var box = $id('lightbox'), img = $id('lightboxImg');
    if (box && box.style) { box.style.background = ''; box.style.opacity = ''; box.style.transition = ''; }
    if (img && img.style) img.style.transition = '';
  }
  function lbShift(dx, ms) {
    var img = $id('lightboxImg'), t = ms ? 'transform ' + ms + 'ms ' + SWIPE.ease : 'none';
    img.style.transition = t;
    img.style.transform = 'translateX(' + dx + 'px)';
    if (lbGhost) { lbGhost.el.style.transition = t; lbGhost.el.style.transform = 'translateX(' + (dx + lbGhost.side * lbWide()) + 'px)'; }
  }
  function lbFollow(s) {
    var box = $id('lightbox'), img = $id('lightboxImg');
    if (!box || !img || !s.axis) return;
    if (s.axis === 'y') { // 아래로 끌면 닫기 — 사진이 따라 내려가며 배경이 옅어진다
      var dy = Math.max(0, s.dy), k = Math.min(1, dy / 400);
      img.style.transition = 'none';
      img.style.transform = dy ? 'translate(' + s.dx * 0.4 + 'px, ' + dy + 'px) scale(' + (1 - k * 0.2) + ')' : '';
      box.style.background = 'rgba(12, 8, 10, ' + (0.92 - k * 0.6).toFixed(3) + ')';
      return;
    }
    var side = s.dx < 0 ? 1 : -1, src = lbNeighbor(side);
    if (lbGhost && lbGhost.side !== side) { box.removeChild(lbGhost.el); lbGhost = null; }
    if (!lbGhost && src) {
      lbGhost = { side: side, el: h('div', { className: 'lb-ghost', attrs: { 'aria-hidden': 'true' } }, [h('img', { attrs: { src: src, alt: '' } })]) };
      box.insertBefore(lbGhost.el, box.firstChild);
      lbShift(0); // 옆자리에 놓고 시작
    }
    lbShift(src ? s.dx : swipeResist(s.dx, lbWide()));
  }
  /* 제자리로 */
  function lbBack() {
    var img = $id('lightboxImg'), box = $id('lightbox'), ms = calmMotion() ? 1 : SWIPE.ms;
    if (!img || !box) return;
    lbShift(0, ms);
    box.style.background = '';
    if (lbMove) clearTimeout(lbMove);
    lbMove = setTimeout(function () { lbMoveClear(); applyLightboxZoom(); }, ms);
  }
  /* 손을 뗐다: 넘기기·닫기·제자리 */
  function lbRelease(s) {
    var img = $id('lightboxImg'), box = $id('lightbox'), calm = calmMotion();
    if (s.axis === 'y') {
      if (s.dy <= 0 || !swipePasses(s.dy, s.vy, (Number(box.clientHeight) || 600) * 0.7, s)) { lbBack(); return false; }
      if (calm) { lbMoveClear(); closeLightbox(); return true; }
      img.style.transition = 'transform .18s ease-in'; img.style.transform = 'translateY(' + (Number(box.clientHeight) || 600) + 'px)';
      box.style.transition = 'opacity .18s'; box.style.opacity = '0';
      lbMove = setTimeout(closeLightbox, 180);
      return true;
    }
    var side = s.dx < 0 ? 1 : -1;
    if (!lbNeighbor(side) || !swipePasses(s.dx, s.vx, lbWide(), s)) { lbBack(); return false; }
    if (calm || !lbGhost) return lbStep(side);
    lbIndex += side;
    paintLightboxCount();
    lbShift(-side * lbWide(), SWIPE.ms);
    lbMove = setTimeout(lbLand, SWIPE.ms);
    return true;
  }
  /* 자리를 옮길 때 CSS 전환(.16s)이 끼어들어 다시 미끄러지지 않게 */
  function lbSnap(fn) {
    var box = $id('lightbox'), img = $id('lightboxImg');
    box.classList.add('lb-dragging');
    fn();
    void img.offsetWidth;
    box.classList.remove('lb-dragging');
  }
  /* 넘어간 사진을 제자리에 앉힌다. 새 사진이 그려질 때까지 옆에서 들어온 사진을 뒤에 깔아 둔다(깜빡임 방지). */
  function lbLand() {
    var ghost = lbGhost, img = $id('lightboxImg');
    lbGhost = null;
    lbSnap(showLightboxPhoto);
    var drop = function () { if (ghost && ghost.el.parentNode) ghost.el.parentNode.removeChild(ghost.el); };
    if (ghost && img.decode) img.decode().then(drop, drop); else drop();
  }

  /* 손가락 넘김: 가로로 40px 넘게, 세로 움직임보다 더 움직였을 때만 넘긴다.
     (세로 스크롤·위아래 제스처와 헷갈리지 않게) 왼쪽으로 밀면 다음, 오른쪽으로 밀면 이전. */
  function lightboxSwipe(dx, dy) {
    if (!lightboxOpen()) return false;
    if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy)) return false;
    lbSwipedAt = Date.now();
    return lbStep(dx < 0 ? 1 : -1);
  }

  /* 탭한 곳이 사진 그림 바깥(배경·개수 글자)인지. 버튼(✕ ‹ ›) 위면 false(버튼이 처리). */
  function lightboxTapOutside(target, x, y) {
    var img = $id('lightboxImg');
    var close = $id('lightboxClose'), prev = $id('lightboxPrev'), next = $id('lightboxNext');
    if (nodeWithin(target, close) || nodeWithin(target, prev) || nodeWithin(target, next)) return false;
    // 사진 위치를 잴 수 없으면(그림이 아직 없음 등) 닫지 않는다 — 사진 위 탭을 잘못 닫지 않게.
    if (!img || typeof img.getBoundingClientRect !== 'function') return false;
    var r = img.getBoundingClientRect();
    if (!r || !(r.width > 0) || !(r.height > 0)) return false;
    return x < r.left || x > r.right || y < r.top || y > r.bottom;
  }

  function lightboxOpen() {
    var b = $id('lightbox');
    return !!(b && b.classList.contains('open'));
  }

  function closeLightbox(fromBack) {
    var box = $id('lightbox');
    if (!box || !box.classList.contains('open')) return;
    if (fromBack !== true) backClosed('lightbox'); // v1.8.67: ✕·바깥 탭으로 닫았으면 쌓아 둔 기록을 걷는다
    box.classList.remove('open');
    box.setAttribute('aria-hidden', 'true');
    var img = $id('lightboxImg');
    if (img) img.removeAttribute('src');
    lbMoveClear(); // v1.9.52
    resetLightboxZoom(); // 다음에 열 때는 원래 크기로
    lbPhotos = [];
    lbIndex = 0;
    var count = $id('lightboxCount');
    if (count) { count.hidden = true; count.textContent = ''; }
    if ($id('lightboxPrev')) $id('lightboxPrev').hidden = true;
    if ($id('lightboxNext')) $id('lightboxNext').hidden = true;
    // v1.8.34: 설정은 탭이라 배경 스크롤을 잠그지 않는다(수정 시트만 확인한다).
    var edit = $id('editSheet');
    if (!edit || !edit.classList.contains('open')) document.body.style.overflow = '';
    // v1.8.38: 사진 크게 보기를 닫았으니 새 버전을 기다리고 있었다면 지금이 빈틈인지 살핀다.
    maybeApplyPendingUpdate();
  }

  /* ================= 카카오맵: 장소 검색 · 지도 보기 ================= */
  /* 카카오 디벨로퍼스 앱 'FALCON'(ID 1456694)에 등록한 JavaScript 키.
     도메인(https://2youngrae.github.io)으로 제한돼 있어 공개해도 되는 키다.
     SDK는 autoload=false로 두고, 지도가 필요할 때만 동적으로 불러온다.
     (오프라인·차단 환경에서도 보드 자체는 그대로 동작해야 하기 때문) */
  var KAKAO_APPKEY = 'e978abd065fc87ff6ed160557b418b54';
  var KAKAO_SDK_URL = 'https://dapi.kakao.com/v2/maps/sdk.js?appkey=' + KAKAO_APPKEY +
    '&libraries=services&autoload=false';
  var KAKAO_SDK_TIMEOUT = 12000;
  var MAP_SEARCH_SIZE = 6; // 검색 결과 최대 개수(5~8)
  var MAP_OFFLINE_MSG = '오프라인 상태에서는 지도 검색을 사용할 수 없어요';
  var kakaoPromise = null;
  var mapState = {
    status: 'idle', // idle | loading | ready | error
    sdk: null,
    map: null,
    info: null,
    infoHtml: '',
    markers: [],
    place: null, // 폼에서 고른 장소
    results: [],
    seq: 0,
    selected: '',
    me: null // v1.8.90: 내 위치 점
  };

  function isOffline() {
    return !!(root.navigator && root.navigator.onLine === false);
  }

  /* 카카오 지도 SDK(services 포함)를 필요할 때 한 번만 불러온다. */
  function loadKakaoSDK() {
    if (root.kakao && root.kakao.maps && root.kakao.maps.services) return Promise.resolve(root.kakao);
    if (kakaoPromise) return kakaoPromise;
    mapState.status = 'loading';
    kakaoPromise = new Promise(function (resolve, reject) {
      if (!document || !document.createElement) { reject(new Error('sdk')); return; }
      if (isOffline()) { reject(new Error('offline')); return; }
      var done = false;
      var timer = setTimeout(function () { finish(reject, new Error('timeout')); }, KAKAO_SDK_TIMEOUT);
      function finish(fn, value) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        fn(value);
      }
      var script = document.createElement('script');
      script.async = true;
      script.src = KAKAO_SDK_URL;
      script.onload = function () {
        var maps = root.kakao && root.kakao.maps;
        if (!maps || typeof maps.load !== 'function') { finish(reject, new Error('sdk')); return; }
        try {
          maps.load(function () {
            var ready = root.kakao && root.kakao.maps;
            if (ready && ready.services) finish(resolve, root.kakao);
            else finish(reject, new Error('sdk'));
          });
        } catch (e) { finish(reject, e); }
      };
      script.onerror = function () { finish(reject, new Error('load')); };
      try {
        var parent = document.head || document.body;
        if (!parent) { finish(reject, new Error('sdk')); return; }
        parent.appendChild(script);
      } catch (e) { finish(reject, e); }
    });
    kakaoPromise.then(function (kakao) {
      mapState.status = 'ready';
      mapState.sdk = kakao;
    }, function () {
      mapState.status = 'error';
      kakaoPromise = null; // 다음에 다시 시도할 수 있게
    });
    return kakaoPromise;
  }

  function placeFromSearch(d) {
    if (!d || typeof d !== 'object') return null;
    var place = C.normPlace({
      name: d.place_name,
      address: d.road_address_name || d.address_name || '',
      lat: d.y,
      lng: d.x,
      url: d.place_url
    });
    if (!place) return null;
    return {
      name: place.name,
      address: place.address,
      lat: place.lat,
      lng: place.lng,
      url: place.url,
      category: String(d.category_name || '').trim()
    };
  }

  function setPlaceNote(target, text) {
    if (typeof target === 'string' && arguments.length === 1) { text = target; target = 'add'; }
    var el = $id(placeUI(target).note);
    if (!el) return;
    var msg = text || '';
    el.textContent = msg;
    el.hidden = !msg;
  }

  /* 장소 검색 UI는 계획 추가 폼과 수정 시트 두 곳에서 같은 코드로 쓴다.
     target: 'add'(계획 추가 폼) | 'edit'(수정 시트) */
  function placeUI(target) {
    var edit = target === 'edit';
    return {
      edit: edit,
      q: edit ? 'editPlaceQuery' : 'planPlaceQuery',
      btn: edit ? 'editPlaceSearch' : 'planPlaceSearch',
      note: edit ? 'editPlaceNote' : 'planPlaceNote',
      results: edit ? 'editPlaceResults' : 'planPlaceResults',
      chipRow: edit ? 'editPlaceChipRow' : 'planPlaceChipRow',
      chip: edit ? 'editPlaceChip' : 'planPlaceChip',
      title: edit ? 'editTitle' : 'planTitle',
      memo: edit ? 'editMemo' : 'planMemo'
    };
  }

  /* add 폼은 mapState가, 수정 시트는 editState가 장소·결과·순번을 들고 있다. */
  function placeSlot(target) {
    return target === 'edit' ? (editState || mapState) : mapState;
  }

  function renderPlaceResults(target) {
    target = target === 'edit' ? 'edit' : 'add';
    var box = $id(placeUI(target).results);
    if (!box) return;
    clear(box);
    var list = placeSlot(target).results || [];
    if (!list.length) { box.hidden = true; return; }
    box.hidden = false;
    list.forEach(function (r) {
      box.appendChild(h('button', {
        className: 'place-result',
        attrs: { type: 'button', 'aria-label': r.name + ' 선택' },
        on: { click: function () { selectPlace(target, r); } }
      }, [
        h('span', { className: 'place-result-name', text: r.name }),
        h('span', {
          className: 'place-result-meta',
          text: [r.category, r.address].filter(function (x) { return !!x; }).join(' · ')
        })
      ]));
    });
  }

  function renderPlaceChip(target) {
    target = target === 'edit' ? 'edit' : 'add';
    var uiIds = placeUI(target);
    var row = $id(uiIds.chipRow);
    var box = $id(uiIds.chip);
    if (!row || !box) return;
    clear(box);
    var p = placeSlot(target).place;
    if (target === 'edit') paintEditPlanSums(); // v1.8.99: 수정 창의 장소 줄
    if (!p) { row.hidden = true; return; }
    row.hidden = false;
    box.appendChild(h('span', { className: 'place-chip-text' }, [
      h('strong', { className: 'place-chip-name', text: '📍 ' + p.name }),
      p.address ? h('span', { className: 'place-chip-addr', text: '· ' + p.address }) : null
    ]));
    box.appendChild(h('button', {
      className: 'place-chip-clear',
      text: '✕',
      attrs: { type: 'button', 'aria-label': p.name + ' 장소 선택 해제' },
      on: { click: function () { clearSelectedPlace(target); } }
    }));
  }

  function clearPlaceResults(target) {
    target = target === 'edit' ? 'edit' : 'add';
    placeSlot(target).results = [];
    renderPlaceResults(target);
    setPlaceNote(target, '');
  }

  function clearSelectedPlace(target) {
    target = target === 'edit' ? 'edit' : 'add';
    placeSlot(target).place = null;
    renderPlaceChip(target);
    clearPlaceResults(target);
  }

  /* 검색 결과 하나를 골랐을 때: 장소를 묶고, 비어 있는 제목·주소를 채운다.
     지도 링크는 장소(place.url·좌표)에서 바로 만들므로 따로 적지 않는다(v1.7.1). */
  function selectPlace(target, raw) {
    if (raw === undefined) { raw = target; target = 'add'; }
    target = target === 'edit' ? 'edit' : 'add';
    var place = C.normPlace(raw);
    if (!place) { toast('이 장소는 위치 정보가 없어 담을 수 없어요'); return; }
    var slot = placeSlot(target);
    var uiIds = placeUI(target);
    slot.place = place;
    slot.results = [];
    renderPlaceResults(target);
    setPlaceNote(target, '');
    renderPlaceChip(target);
    // 제목·주소·링크는 직접 적어 둔 값이 있으면 그대로 둔다
    var title = $id(uiIds.title);
    if (title && !String(title.value || '').trim()) title.value = place.name;
    var memo = $id(uiIds.memo);
    if (memo && !String(memo.value || '').trim() && place.address) memo.value = place.address;
    toast('📍 ' + place.name + ' 장소를 담았어요');
  }

  function searchPlaces(target) {
    target = target === 'edit' ? 'edit' : 'add';
    var uiIds = placeUI(target);
    var slot = placeSlot(target);
    var input = $id(uiIds.q);
    var q = ((input && input.value) || '').trim();
    slot.results = [];
    renderPlaceResults(target);
    if (!q) {
      setPlaceNote(target, '장소 이름을 먼저 적어 주세요 (예: 성수 카페)');
      if (input) input.focus();
      return;
    }
    if (isOffline()) {
      setPlaceNote(target, MAP_OFFLINE_MSG);
      toast(MAP_OFFLINE_MSG);
      return;
    }
    setPlaceNote(target, '장소를 찾는 중…');
    slot.seq = (slot.seq || 0) + 1;
    var seq = slot.seq;
    loadKakaoSDK().then(function (kakao) {
      if (seq !== slot.seq) return null;
      var places = new kakao.maps.services.Places();
      return new Promise(function (resolve, reject) {
        places.keywordSearch(q, function (data, status) {
          if (status === kakao.maps.services.Status.OK) resolve(data || []);
          else if (status === kakao.maps.services.Status.ZERO_RESULT) resolve([]);
          else reject(new Error('search'));
        }, { size: MAP_SEARCH_SIZE, page: 1 });
      });
    }).then(function (rows) {
      if (seq !== slot.seq || !rows) return;
      slot.results = rows.slice(0, MAP_SEARCH_SIZE).map(placeFromSearch).filter(function (x) { return !!x; });
      if (!slot.results.length) {
        setPlaceNote(target, '검색 결과가 없어요. 다른 이름으로 찾아보세요');
        return;
      }
      setPlaceNote(target, '');
      renderPlaceResults(target);
    }, function (err) {
      if (seq !== slot.seq) return;
      var msg = (err && err.message === 'offline') ? MAP_OFFLINE_MSG
        : (err && err.message === 'timeout') ? '지도 서버 응답이 없어요. 잠시 뒤 다시 해 보세요'
        : '지도 검색을 불러오지 못했어요. 잠시 뒤 다시 해 보세요';
      setPlaceNote(target, msg);
    });
  }

  /* 장소가 연결된 데이트 항목만 */
  function planPlaceItems() {
    return visible(board.plans).filter(function (it) { return !!(it.place && it.place.name); });
  }

  /* ================= 데이트 지도 — 전체 화면 시트 (v1.8.90) =================
     '지도' 버튼·데이트 카드의 📍를 누르면 화면 전체를 덮는 지도 시트가 열린다.
     - 갈 곳은 분홍 핀(번호), 다녀온 곳은 회색 핀(✓). 핀 아래에 데이트 이름.
     - 위쪽 전체·갈 곳·다녀온 곳은 목록의 필터와 같은 값(ui.planFilter)을 쓴다.
     - 아래 카드 줄: 옆으로 넘기면 지도가 그 핀으로 가고, 핀을 누르면 그 카드로 넘어간다.
       카드: 이름·상태 / 📍 장소·주소 / 날짜(D-day)·메모·사진 / 길찾기·카카오맵·수정
     - 말풍선(인포윈도우)은 쓰지 않는다(카드와 같은 내용이 두 번 보였다).
     SDK·지도 그림은 카카오 서버에서 바로 받는다(우리 서버 전송량과 무관). */
  function setMapStatus(text) {
    var el = $id('planMapStatus');
    var canvas = $id('planMap');
    var msg = text || '';
    if (el) { el.textContent = msg; el.hidden = !msg; }
    if (msg) renderMapCards([]);
    if (!canvas) return;
    if (msg) { canvas.hidden = true; return; }
    if (!mapState.map) { canvas.hidden = true; return; }
    canvas.hidden = false;
    if (mapState.map.relayout) { try { mapState.map.relayout(); } catch (e) { /* 무시 */ } }
  }

  function clearMapStatus() {
    var el = $id('planMapStatus');
    if (el) { el.hidden = true; el.textContent = ''; }
    var canvas = $id('planMap');
    if (canvas && mapState.map) canvas.hidden = false;
  }

  /* 지도에 올릴 데이트: 장소가 있는 것 중 필터에 맞는 것. 갈 곳(날짜순) → 다녀온 곳(최근순) */
  function planMapItems() {
    var all = planPlaceItems();
    var f = ui.planFilter;
    var open = all.filter(function (x) { return !x.done; });
    var done = all.filter(function (x) { return x.done; });
    function key(x) { return x.when ? x.when : '9999-12-31'; }
    open.sort(function (a, b) {
      if (key(a) !== key(b)) return key(a) < key(b) ? -1 : 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    done.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    if (f === 'todo') return open;
    if (f === 'done') return done;
    if (f === 'again') return C.filterPlans(done, f);
    return open.concat(done);
  }

  /* 위쪽 칩(전체 · 갈 곳 N · 다녀온 곳 N)과 'N곳' */
  function renderMapHead() {
    var all = planPlaceItems();
    var nOpen = all.filter(function (x) { return !x.done; }).length;
    var nDone = all.length - nOpen;
    var nAgain = paintAgainChip('#planMapFilter [data-mfilter="again"]', all);
    var label = { all: '전체', todo: '갈 곳 ' + nOpen, done: '다녀온 곳 ' + nDone, again: '또 갈 곳 ' + nAgain };
    Array.prototype.forEach.call(document.querySelectorAll('#planMapFilter [data-mfilter]'), function (b) {
      var v = b.getAttribute('data-mfilter');
      b.textContent = label[v] || b.textContent;
      b.setAttribute('aria-pressed', v === ui.planFilter ? 'true' : 'false');
    });
    var cnt = $id('planMapCount');
    if (cnt) cnt.textContent = all.length ? all.length + '곳' : '';
  }

  /* 길찾기(카카오맵 길안내: 여기까지) */
  function placeRouteLink(place) {
    var p = C.normPlace(place);
    if (!p) return '';
    return 'https://map.kakao.com/link/to/' + encodeURIComponent(p.name) + ',' + p.lat + ',' + p.lng;
  }

  function mapCardFor(entry) {
    var it = findItem('plans', entry.id) || {};
    var place = entry.place;
    var dd = (!entry.done && it.when) ? C.computeDday(it.when, false, C.todayKey()) : null;
    var dateText = it.when ? C.formatDateKo(it.when) + (dd && dd.label ? ' · ' + dd.label : '') : '';
    var memo = it.memo && !(sameText(it.memo, place.address) || sameText(it.memo, place.name)) ? it.memo : '';
    var link = C.placeLink(place);
    var route = entry.done ? '' : placeRouteLink(place);
    var meta = [
      entry.done ? h('span', { text: '✓ ' + (it.when ? C.formatDateKo(it.when) + ' ' : '') + '다녀옴' })
        : (dateText ? h('span', { text: '🗓️ ' + dateText }) : h('span', { text: '날짜 미정' })),
      memo ? h('span', { className: 'map-card-memo', text: '📝 ' + memo }) : null,
      it.photo ? h('span', { text: '📷 사진' }) : null
    ].concat(C.planReviews(it).map(function (r) { return h('span', { text: '💬 ' + r.user + ': ' + (r.text || '또 갈래요') }); })); // v1.9.50
    return h('div', {
      className: 'map-card' + (entry.done ? ' done' : ''),
      attrs: { 'data-map-card': entry.id, role: 'group', 'aria-label': entry.title }
    }, [
      h('div', { className: 'map-card-top' }, [
        h('strong', { className: 'map-card-name', text: entry.title }),
        h('span', { className: 'chip' + (entry.done ? ' gray' : ' ok'), text: !entry.done ? '갈 곳' : C.wantAgain(it) ? '또 갈 곳' : '다녀온 곳' })
      ]),
      h('div', { className: 'map-card-place' }, [iconSvg('map-pin'), place.name + (place.address && place.address !== place.name ? ' · ' + place.address : '')]),
      h('div', { className: 'map-card-meta' }, meta),
      h('div', { className: 'map-card-btns' }, [
        route ? h('a', { className: 'btn small primary', text: '🧭 길찾기', attrs: { href: route, target: '_blank', rel: 'noopener noreferrer', 'data-map-route': entry.id } }) : null,
        link ? h('a', { className: 'btn small ghost', text: '카카오맵', attrs: { href: link, target: '_blank', rel: 'noopener noreferrer' } }) : null,
        h('button', {
          className: 'btn small ghost', text: '수정',
          attrs: { type: 'button', 'data-map-edit': entry.id },
          on: { click: function () { closePlanMap(); openEdit('plans', entry.id); } }
        })
      ])
    ]);
  }

  function renderMapCards(entries) {
    var box = $id('planMapCard');
    if (!box) return;
    clear(box);
    if (!entries || !entries.length) { box.hidden = true; return; }
    box.hidden = false;
    entries.forEach(function (en) { box.appendChild(mapCardFor(en)); });
  }

  /* 핀(사용자 정의 오버레이). 누르면 그 카드로. */
  function mapPinEl(entry) {
    var el = h('button', {
      className: 'map-pin' + (entry.done ? ' done' : ''),
      attrs: { type: 'button', 'data-map-pin': entry.id, 'aria-label': entry.title + (entry.done ? ' (다녀온 곳)' : ' (갈 곳)') }
    }, [
      h('b', {}, [h('i', { text: entry.done ? '✓' : String(entry.num) })]),
      h('em', { text: entry.title })
    ]);
    el.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      selectMapMarker(entry.id);
    });
    return el;
  }

  /* opts.keepView: 보이는 범위를 건드리지 않고 핀·카드만 다시 그린다(동기화로 목록이 바뀔 때) */
  function drawPlanMarkers(kakao, items, focusId, opts) {
    var map = mapState.map;
    if (!map) return false;
    var o = opts || {};
    (mapState.markers || []).forEach(function (m) {
      if (m.marker && m.marker.setMap) { try { m.marker.setMap(null); } catch (e) { /* 무시 */ } }
    });
    mapState.markers = [];
    var bounds = (kakao.maps.LatLngBounds) ? new kakao.maps.LatLngBounds() : null;
    var num = 0;
    items.forEach(function (it) {
      var pos = new kakao.maps.LatLng(it.place.lat, it.place.lng);
      if (bounds && bounds.extend) bounds.extend(pos);
      var entry = { id: it.id, title: it.title, place: it.place, done: !!it.done, num: it.done ? 0 : ++num, marker: null, pos: pos, el: null };
      if (kakao.maps.CustomOverlay) {
        entry.el = mapPinEl(entry);
        entry.marker = new kakao.maps.CustomOverlay({ position: pos, content: entry.el, yAnchor: 1, zIndex: entry.done ? 1 : 2, clickable: true });
        if (entry.marker.setMap) entry.marker.setMap(map);
      } else {
        // SDK가 사용자 정의 오버레이를 모를 때만 기본 마커
        entry.marker = new kakao.maps.Marker({ position: pos, map: map, title: it.title });
        if (kakao.maps.event && kakao.maps.event.addListener) {
          kakao.maps.event.addListener(entry.marker, 'click', function () { selectMapMarker(entry.id); });
        }
      }
      mapState.markers.push(entry);
    });
    renderMapHead();
    renderMapCards(mapState.markers);
    var focus = null, keep = null;
    mapState.markers.forEach(function (m) {
      if (focusId && m.id === focusId) focus = m;
      if (mapState.selected && m.id === mapState.selected) keep = m;
    });
    if (focus) {
      if (map.setLevel) { try { map.setLevel(4); } catch (e) { /* 무시 */ } }
      selectMapMarker(focus.id);
      return true;
    }
    if (!o.keepView) {
      if (mapState.markers.length === 1) {
        if (map.setCenter) { try { map.setCenter(mapState.markers[0].pos); } catch (e) { /* 무시 */ } }
      } else if (bounds && map.setBounds) {
        try { map.setBounds(bounds); } catch (e) { /* 무시 */ }
      } else if (map.setCenter && mapState.markers.length) {
        try { map.setCenter(mapState.markers[0].pos); } catch (e) { /* 무시 */ }
      }
    }
    // 처음 카드(또는 고르던 카드)를 고른 상태로 — 범위는 그대로 둔다
    var first = keep || mapState.markers[0];
    if (first) selectMapMarker(first.id, { noPan: true, noScroll: !keep });
    else { mapState.selected = ''; mapState.infoHtml = ''; }
    return true;
  }

  /* 핀·카드 하나를 고른다. opts: noPan(지도 이동 안 함) · noScroll(카드 줄 이동 안 함) */
  function selectMapMarker(id, opts) {
    var o = opts || {};
    var entry = null;
    (mapState.markers || []).forEach(function (m) { if (m.id === id) entry = m; });
    if (!entry) return false;
    mapState.selected = entry.id;
    var link = C.placeLink(entry.place);
    // 점검용 요약(예전 말풍선 내용과 같은 항목): 이름·주소·상태·카카오맵 링크
    mapState.infoHtml = [entry.place.name, entry.place.address || '', entry.done ? '다녀온 곳' : '갈 곳', link].join(' | ');
    (mapState.markers || []).forEach(function (m) {
      var on = m.id === entry.id;
      if (m.el) { if (on) m.el.classList.add('sel'); else m.el.classList.remove('sel'); }
      if (m.marker && m.marker.setZIndex) { try { m.marker.setZIndex(on ? 5 : (m.done ? 1 : 2)); } catch (e) { /* 무시 */ } }
    });
    var box = $id('planMapCard');
    var card = null;
    if (box) {
      Array.prototype.forEach.call(box.querySelectorAll('[data-map-card]'), function (c) {
        var on = c.getAttribute('data-map-card') === entry.id;
        if (on) { c.classList.add('sel'); card = c; } else c.classList.remove('sel');
      });
    }
    if (card && !o.noScroll && typeof box.scrollTo === 'function') {
      mapCardScroll.ignoreUntil = Date.now() + 600; // 코드로 넘기는 동안의 스크롤은 '사람이 넘김'으로 보지 않는다
      try { box.scrollTo({ left: Math.max(0, card.offsetLeft - 16), behavior: motionOK() ? 'smooth' : 'auto' }); } catch (e) { /* 무시 */ }
    }
    if (!o.noPan && mapState.map && mapState.map.panTo && entry.pos) {
      try { mapState.map.panTo(entry.pos); } catch (e) { /* 무시 */ }
    }
    return true;
  }

  /* 카드 줄을 손가락으로 넘기면, 멈춘 자리의 가운데 카드를 고른다. */
  var mapCardScroll = { timer: 0, ignoreUntil: 0 };
  function onMapCardsScroll() {
    if (mapCardScroll.timer) clearTimeout(mapCardScroll.timer);
    mapCardScroll.timer = setTimeout(function () {
      mapCardScroll.timer = 0;
      if (Date.now() < mapCardScroll.ignoreUntil) return;
      var box = $id('planMapCard');
      if (!box || box.hidden || typeof box.getBoundingClientRect !== 'function') return;
      var r = box.getBoundingClientRect();
      var mid = r.left + r.width / 2, best = null, bestD = Infinity;
      Array.prototype.forEach.call(box.querySelectorAll('[data-map-card]'), function (c) {
        var cr = c.getBoundingClientRect();
        var d = Math.abs(cr.left + cr.width / 2 - mid);
        if (d < bestD) { bestD = d; best = c; }
      });
      // 맨 끝 카드는 가운데까지 못 오므로, 끝까지 밀었으면 마지막 카드
      var cards = box.querySelectorAll('[data-map-card]');
      if (cards.length && box.scrollLeft + box.clientWidth >= box.scrollWidth - 4) best = cards[cards.length - 1];
      if (best && best.getAttribute('data-map-card') !== mapState.selected) {
        selectMapMarker(best.getAttribute('data-map-card'), { noScroll: true });
      }
    }, 140);
  }

  /* ◎ 내 위치: 위치 권한을 물은 뒤 지도를 옮기고 파란 점을 찍는다(위치는 어디에도 저장·전송하지 않는다). */
  function locateOnMap() {
    var geo = root.navigator && navigator.geolocation;
    if (!geo || !mapState.map || !mapState.sdk) { toast('이 기기에서는 내 위치를 쓸 수 없어요'); return; }
    var kakao = mapState.sdk;
    geo.getCurrentPosition(function (p) {
      var pos = new kakao.maps.LatLng(p.coords.latitude, p.coords.longitude);
      if (kakao.maps.CustomOverlay) {
        if (!mapState.me) mapState.me = new kakao.maps.CustomOverlay({ position: pos, content: h('div', { className: 'map-me', attrs: { 'aria-label': '내 위치' } }), zIndex: 4 });
        else if (mapState.me.setPosition) mapState.me.setPosition(pos);
        if (mapState.me.setMap) mapState.me.setMap(mapState.map);
      }
      if (mapState.map.panTo) { try { mapState.map.panTo(pos); } catch (e) { /* 무시 */ } }
    }, function () {
      toast('내 위치를 가져오지 못했어요. 위치 권한을 확인해 주세요');
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  }

  /* ---------- v1.8.94: 채팅 '내 위치 보내기' ----------
     - 📍 버튼을 누른 그 순간에만 위치를 한 번 읽는다(계속 따라가지 않음 · 백그라운드 없음).
     - 보내기 전 확인 창에서 작은 지도·동네 이름·주소를 보여 주고, '위치 보내기'를 눌러야 보낸다.
     - 카카오 SDK·주소 변환이 안 되면 '내 위치'와 좌표만으로도 보낼 수 있다.
     - 받은 위치는 말풍선(📍 무늬 카드)으로, 누르면 전체 화면 지도(locView)로 연다. */
  var LOC_GEO_OPTS = { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 };
  var locState = { seq: 0, loc: null, map: null, me: null, viewMap: null, viewPin: null, viewMe: null, viewItem: null };

  function locSheetOpen() { var s = $id('locSheet'); return !!(s && !s.hidden); }
  function locViewOpen() { var s = $id('locView'); return !!(s && !s.hidden); }

  function locHHMM(ts) {
    var d = new Date(ts || Date.now());
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function setLocSheetText(name, addr) {
    var n = $id('locName'), a = $id('locAddr');
    if (n) n.textContent = name || '';
    if (a) { a.textContent = addr || ''; a.hidden = !addr; }
  }
  function setLocMapMsg(msg) {
    var m = $id('locMapMsg');
    if (!m) return;
    m.textContent = msg || '';
    m.hidden = !msg;
  }

  function locGeoError(err) {
    var code = err && err.code;
    if (code === 1) return '위치 권한이 꺼져 있어요. 폰 설정에서 이 앱(브라우저)의 위치 권한을 켜 주세요';
    if (code === 3) return '위치를 찾는 데 시간이 너무 걸려요. 잠시 뒤 다시 해 주세요';
    return '내 위치를 가져오지 못했어요. 위치 서비스가 켜져 있는지 확인해 주세요';
  }

  function openLocSheet() {
    var geo = root.navigator && root.navigator.geolocation;
    if (!geo || typeof geo.getCurrentPosition !== 'function') { toast('이 기기에서는 위치를 쓸 수 없어요'); return false; }
    var sheet = $id('locSheet'), dim = $id('locDim'), send = $id('locSend');
    if (!sheet) return false;
    if (notePhotoMenuOpen()) closeNotePhotoMenu();
    var seq = ++locState.seq;
    locState.loc = null;
    sheet.hidden = false;
    if (dim) dim.hidden = false;
    if (send) send.disabled = true;
    setLocSheetText('위치를 확인하는 중…', '');
    setLocMapMsg('위치를 확인하는 중…');
    var mapEl = $id('locMap');
    if (mapEl) mapEl.classList.remove('has-map');
    backOpen('loc', function (fromBack) { closeLocSheet(fromBack); });
    geo.getCurrentPosition(function (p) {
      if (seq !== locState.seq || !locSheetOpen()) return;
      var c = p && p.coords;
      var loc = C.normNoteLoc({ lat: c && c.latitude, lng: c && c.longitude, name: '내 위치', acc: c && c.accuracy });
      if (!loc) { setLocSheetText('위치를 읽지 못했어요', ''); setLocMapMsg('위치를 읽지 못했어요'); return; }
      locState.loc = loc;
      setLocSheetText('내 위치', '');
      if (send) send.disabled = false; // 주소를 못 찾아도 좌표로 보낼 수 있다
      drawLocSheetMap(loc, seq);
    }, function (err) {
      if (seq !== locState.seq || !locSheetOpen()) return;
      var msg = locGeoError(err);
      setLocSheetText('위치를 가져오지 못했어요', '');
      setLocMapMsg(msg);
    }, LOC_GEO_OPTS);
    return true;
  }

  /* 확인 창의 작은 지도 + 주소(동네 이름) 찾기. 실패해도 보내기는 막지 않는다. */
  function drawLocSheetMap(loc, seq) {
    if (isOffline()) { setLocMapMsg('인터넷이 없어 지도는 못 보여 줘요 · 좌표로 보낼 수 있어요'); return; }
    setLocMapMsg('지도를 불러오는 중…');
    loadKakaoSDK().then(function (kakao) {
      if (seq !== locState.seq || !locSheetOpen()) return;
      var el = $id('locMap');
      if (!el) return;
      var pos = new kakao.maps.LatLng(loc.lat, loc.lng);
      setLocMapMsg('');
      el.classList.add('has-map');
      if (!locState.map) {
        locState.map = new kakao.maps.Map(el, { center: pos, level: 3, draggable: false, scrollwheel: false, disableDoubleClickZoom: true });
      } else {
        if (locState.map.relayout) { try { locState.map.relayout(); } catch (e) { /* 무시 */ } }
        if (locState.map.setCenter) locState.map.setCenter(pos);
      }
      if (kakao.maps.CustomOverlay) {
        if (!locState.me) locState.me = new kakao.maps.CustomOverlay({ position: pos, content: h('div', { className: 'map-me', attrs: { 'aria-label': '내 위치' } }), zIndex: 4 });
        else if (locState.me.setPosition) locState.me.setPosition(pos);
        if (locState.me.setMap) locState.me.setMap(locState.map);
      }
      var svc = kakao.maps.services;
      if (!svc || typeof svc.Geocoder !== 'function') return;
      var gc = new svc.Geocoder();
      gc.coord2Address(loc.lng, loc.lat, function (res, status) {
        if (seq !== locState.seq || !locSheetOpen() || !locState.loc) return;
        var ok = svc.Status ? status === svc.Status.OK : !!res;
        var got = ok ? C.locNameFromAddress(res) : null;
        if (!got) return;
        var next = C.normNoteLoc({ lat: loc.lat, lng: loc.lng, acc: loc.acc, name: got.name, addr: got.addr });
        if (!next) return;
        locState.loc = next;
        setLocSheetText(next.name, next.addr || '');
      });
    }).then(null, function () {
      if (seq !== locState.seq || !locSheetOpen()) return;
      setLocMapMsg('지도를 불러오지 못했어요 · 좌표로 보낼 수 있어요');
    });
  }

  function closeLocSheet(fromBack) {
    var sheet = $id('locSheet'), dim = $id('locDim');
    if (!sheet || sheet.hidden) return false;
    locState.seq++;
    sheet.hidden = true;
    if (dim) dim.hidden = true;
    if (locState.me && locState.me.setMap) { try { locState.me.setMap(null); } catch (e) { /* 무시 */ } }
    if (!fromBack) backClosed('loc');
    return true;
  }

  function sendLocNote() {
    var loc = locState.loc;
    if (!loc) return false;
    var text = C.locNoteText(loc);
    if (!text) return false;
    closeLocSheet();
    var item = addNoteOptimistic({ author: cfg.user, text: text, loc: loc });
    markChatReadIfVisible({ defer: true, noPush: true });
    rtSendNote(item);
    outboxQueue(item);
    return item;
  }

  /* v1.9.5: 위치 카드에 진짜 지도 그림(카카오 정적 지도). 화면에 보일 때만 SDK를 불러 그린다.
     그림은 카카오 서버에서 오고(우리 Supabase 전송량과 무관), 같은 위치는 브라우저가 캐시한다.
     SDK를 못 불러오면(오프라인·차단) 예전 무늬 + 📍 그대로. 실패 뒤 1분은 다시 시도하지 않는다. */
  var locThumb = { io: null, failAt: 0 };
  function paintLocThumb(el) {
    if (!el || el.getAttribute('data-map') === '1') return;
    var lat = Number(el.getAttribute('data-lat')), lng = Number(el.getAttribute('data-lng'));
    if (!isFinite(lat) || !isFinite(lng)) return;
    if (locThumb.failAt && Date.now() - locThumb.failAt < 60000) return;
    el.setAttribute('data-map', '1');
    loadKakaoSDK().then(function (kakao) {
      if (!kakao.maps.StaticMap || !el.isConnected) { el.setAttribute('data-map', ''); return; }
      var box = h('div', { className: 'msg-loc-map', attrs: { 'aria-hidden': 'true' } });
      // 폰 화면(2배 이상)에서 흐리지 않게: 두 배 크기 그림을 한 단계 가까운 축척(level 2)으로 받아 카드 크기로 줄인다(보이는 범위는 level 3과 같음)
      var w = Math.max(120, el.clientWidth || 232), ht = Math.max(80, el.clientHeight || 120);
      var hi = (root.devicePixelRatio || 1) >= 1.5;
      box.style.width = (hi ? w * 2 : w) + 'px';
      box.style.height = (hi ? ht * 2 : ht) + 'px';
      el.insertBefore(box, el.firstChild);
      try {
        new kakao.maps.StaticMap(box, { center: new kakao.maps.LatLng(lat, lng), level: hi ? 2 : 3 });
        box.style.width = ''; box.style.height = '';
        box.classList.add('fit');
        el.classList.add('has-map');
      } catch (e) { box.remove(); el.setAttribute('data-map', ''); }
    }, function () { locThumb.failAt = Date.now(); el.setAttribute('data-map', ''); });
  }
  function watchLocThumb(el) {
    if (!root.IntersectionObserver) { setTimeout(function () { paintLocThumb(el); }, 0); return; }
    if (!locThumb.io) {
      locThumb.io = new root.IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          locThumb.io.unobserve(en.target);
          paintLocThumb(en.target);
        });
      }, { rootMargin: '200px 0px' });
    }
    locThumb.io.observe(el);
  }

  /* 말풍선 안 위치 카드(지도 그림 · 이름 · 주소 · 지도에서 보기 / 길찾기) */
  function locBubbleCard(it) {
    var l = it.loc;
    var art = h('button', {
      className: 'msg-loc-art',
      attrs: { type: 'button', 'aria-label': l.name + ' 지도에서 보기', 'data-lat': String(l.lat), 'data-lng': String(l.lng) },
      on: { click: function () { openLocView(it); } }
    }, [h('span', { className: 'msg-loc-pin', text: '📍', attrs: { 'aria-hidden': 'true' } })]);
    watchLocThumb(art);
    return h('div', { className: 'msg-loc' }, [
      art,
      h('div', { className: 'msg-loc-body' }, [
        h('div', { className: 'msg-loc-name', text: l.name }),
        l.addr ? h('div', { className: 'msg-loc-addr', text: l.addr }) : null,
        h('div', { className: 'msg-loc-time', text: locHHMM(it.createdAt) + ' 기준 위치' })
      ]),
      h('div', { className: 'msg-loc-acts' }, [
        h('button', { className: 'msg-loc-btn', text: '지도에서 보기', attrs: { type: 'button', 'data-loc-view': it.id }, on: { click: function () { openLocView(it); } } }),
        h('a', { className: 'msg-loc-btn', text: '길찾기', attrs: { href: C.locRouteLink(l), target: '_blank', rel: 'noopener' } })
      ])
    ]);
  }

  /* ================= 보내기 전 사진 편집 (v1.9.23) =================
     입력줄 위 사진 칸의 ✏️ → 전체 화면 편집기. 자르기(자유·1:1·4:3·3:4·16:9) · 모자이크(문지른 곳) · 그리기.
     편집은 변환이 끝난 사진(data:, 긴 변 1600px)으로 하고, '완료'하면 그 칸을 새 사진으로 바꿔 다시 올린다
     (먼저 올라간 원본은 어디에도 안 쓰여 '안 쓰는 사진 정리'가 지운다). 되돌리기는 10번까지. */
  var PE_UNDO_MAX = 10;
  var PE_RATIOS = [['free', '자유', 0], ['1', '1:1', 1], ['43', '4:3', 4 / 3], ['34', '3:4', 3 / 4], ['169', '16:9', 16 / 9]];
  var PE_COLORS = ['#ffffff', '#3a2a33', '#e8556d', '#ffb347', '#6fb7ff', '#5cc48a'];
  var PE_SIZES = [['s', '작게', 12], ['m', '보통', 22], ['l', '크게', 36]];
  var pe = { open: false, slot: null, mode: 'crop', undo: [], crop: null, ratio: 'free', color: '#e8556d', size: 'm', act: null, pix: null, edited: false, bound: false };

  function photoEditOpen() { var el = $id('photoEdit'); return !!(el && !el.hidden); }
  function peCanvas() { return $id('peCanvas'); }
  function peScale() { // 그림 1px이 화면에서 몇 px인지
    var c = peCanvas(), r = c.getBoundingClientRect();
    return (r.width || 1) / (c.width || 1);
  }
  function peFit() {
    var c = peCanvas(), st = $id('peStage'), wrap = $id('peWrap');
    if (!c || !st || !wrap) return;
    var sw = Math.max(80, st.clientWidth - 24), sh = Math.max(80, st.clientHeight - 24);
    var s = Math.min(sw / c.width, sh / c.height);
    var w = Math.round(c.width * s), hh = Math.round(c.height * s);
    wrap.style.width = w + 'px'; wrap.style.height = hh + 'px';
    c.style.width = w + 'px'; c.style.height = hh + 'px';
    pePaintCrop();
  }
  function peCopy(src) {
    var c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    return c;
  }
  function peSnap() {
    pe.undo.push(peCopy(peCanvas()));
    if (pe.undo.length > PE_UNDO_MAX) pe.undo.shift();
    pe.edited = true;
    pe.pix = null;
    pePaintUndo();
  }
  function pePaintUndo() { var u = $id('peUndo'); if (u) u.disabled = !pe.undo.length; }
  function peUndo() {
    var last = pe.undo.pop();
    if (!last) return false;
    var c = peCanvas();
    c.width = last.width; c.height = last.height;
    c.getContext('2d').drawImage(last, 0, 0);
    pe.pix = null;
    if (pe.mode === 'crop') peCropReset();
    peFit();
    pePaintUndo();
    return true;
  }
  /* ---- 자르기 ---- */
  function peCropReset() {
    var c = peCanvas();
    pe.crop = { x: 0, y: 0, w: c.width, h: c.height };
    var r = peRatioVal();
    if (r) peCropToRatio(r);
    pePaintCrop();
  }
  function peRatioVal() {
    for (var i = 0; i < PE_RATIOS.length; i++) if (PE_RATIOS[i][0] === pe.ratio) return PE_RATIOS[i][2];
    return 0;
  }
  function peCropToRatio(r) {
    var c = peCanvas(), w = c.width, hh = c.height;
    var cw = w, ch = Math.round(w / r);
    if (ch > hh) { ch = hh; cw = Math.round(hh * r); }
    pe.crop = { x: Math.round((w - cw) / 2), y: Math.round((hh - ch) / 2), w: cw, h: ch };
  }
  function pePaintCrop() {
    var box = $id('peCrop');
    if (!box) return;
    box.hidden = !(pe.mode === 'crop' && pe.crop);
    if (box.hidden) return;
    var s = peScale(), k = pe.crop;
    box.style.left = Math.round(k.x * s) + 'px'; box.style.top = Math.round(k.y * s) + 'px';
    box.style.width = Math.round(k.w * s) + 'px'; box.style.height = Math.round(k.h * s) + 'px';
  }
  function peCropIsFull() {
    var c = peCanvas(), k = pe.crop;
    return !k || (k.x <= 0 && k.y <= 0 && k.w >= c.width && k.h >= c.height);
  }
  function peApplyCrop() {
    if (peCropIsFull()) return false;
    peSnap();
    var c = peCanvas(), k = pe.crop, tmp = peCopy(c);
    c.width = Math.max(1, Math.round(k.w)); c.height = Math.max(1, Math.round(k.h));
    c.getContext('2d').drawImage(tmp, k.x, k.y, k.w, k.h, 0, 0, c.width, c.height);
    pe.crop = { x: 0, y: 0, w: c.width, h: c.height };
    peFit();
    return true;
  }
  function pePt(e) {
    var c = peCanvas(), r = c.getBoundingClientRect();
    return { x: (e.clientX - r.left) / (r.width || 1) * c.width, y: (e.clientY - r.top) / (r.height || 1) * c.height };
  }
  function peCropDrag(p) {
    var a = pe.act, c = peCanvas(), W = c.width, H = c.height, k = pe.crop;
    var minS = Math.max(24, Math.round(Math.min(W, H) * 0.08));
    if (a.kind === 'move') {
      k.x = Math.max(0, Math.min(W - k.w, a.k.x + (p.x - a.p.x)));
      k.y = Math.max(0, Math.min(H - k.h, a.k.y + (p.y - a.p.y)));
    } else if (a.h.length === 1) {
      // v1.9.26: 위·아래·왼쪽·오른쪽 선 — 반대쪽 선을 붙잡고 그 방향으로만 늘이기.
      //   비율이 정해져 있으면 다른 쪽 길이도 비율대로(가운데를 지키며, 사진 밖으로는 안 나가게)
      var r1 = peRatioVal(), horiz = a.h === 'e' || a.h === 'w', s1 = (a.h === 'w' || a.h === 'n') ? -1 : 1;
      var an = horiz ? (s1 < 0 ? a.k.x + a.k.w : a.k.x) : (s1 < 0 ? a.k.y + a.k.h : a.k.y);
      var lim = horiz ? (s1 > 0 ? W - an : an) : (s1 > 0 ? H - an : an);
      var other = horiz ? H : W;
      if (r1) lim = Math.min(lim, horiz ? other * r1 : other / r1);
      var len = Math.max(minS, Math.min(lim, ((horiz ? p.x : p.y) - an) * s1));
      var olen = r1 ? (horiz ? len / r1 : len * r1) : (horiz ? a.k.h : a.k.w);
      if (r1 && olen < minS) { olen = minS; len = horiz ? olen * r1 : olen / r1; }
      var oc = horiz ? a.k.y + a.k.h / 2 : a.k.x + a.k.w / 2;
      var o0 = Math.max(0, Math.min(other - olen, oc - olen / 2));
      if (horiz) { k.w = Math.round(len); k.x = Math.round(s1 > 0 ? an : an - k.w); k.h = Math.round(olen); k.y = Math.round(r1 ? o0 : a.k.y); }
      else { k.h = Math.round(len); k.y = Math.round(s1 > 0 ? an : an - k.h); k.w = Math.round(olen); k.x = Math.round(r1 ? o0 : a.k.x); }
    } else {
      // 반대쪽 모서리를 붙잡고 늘이기
      var ax = a.h.indexOf('w') >= 0 ? a.k.x + a.k.w : a.k.x, ay = a.h.indexOf('n') >= 0 ? a.k.y + a.k.h : a.k.y;
      var sx = a.h.indexOf('w') >= 0 ? -1 : 1, sy = a.h.indexOf('n') >= 0 ? -1 : 1;
      var maxW = sx > 0 ? W - ax : ax, maxH = sy > 0 ? H - ay : ay;
      var w = Math.max(minS, Math.min(maxW, (p.x - ax) * sx)), hh = Math.max(minS, Math.min(maxH, (p.y - ay) * sy));
      var r = peRatioVal();
      if (r) {
        if (w / hh > r) w = hh * r; else hh = w / r;
        if (w > maxW) { w = maxW; hh = w / r; }
        if (hh > maxH) { hh = maxH; w = hh * r; }
      }
      k.w = Math.round(w); k.h = Math.round(hh);
      k.x = Math.round(sx > 0 ? ax : ax - k.w); k.y = Math.round(sy > 0 ? ay : ay - k.h);
    }
    pePaintCrop();
  }
  /* ---- 모자이크 ---- */
  function pePix() {
    if (pe.pix) return pe.pix;
    var c = peCanvas(), block = Math.max(6, Math.round(Math.max(c.width, c.height) / 45));
    var sm = document.createElement('canvas');
    sm.width = Math.max(1, Math.ceil(c.width / block)); sm.height = Math.max(1, Math.ceil(c.height / block));
    sm.getContext('2d').drawImage(c, 0, 0, sm.width, sm.height);
    pe.pix = sm;
    return sm;
  }
  function peBrush() { for (var i = 0; i < PE_SIZES.length; i++) if (PE_SIZES[i][0] === pe.size) return PE_SIZES[i][2]; return 22; }
  function peMosaicAt(p) {
    var c = peCanvas(), ctx = c.getContext('2d'), sm = pe.act.pix;
    var r = peBrush() / peScale();
    var from = pe.act.last || p, d = Math.hypot(p.x - from.x, p.y - from.y), n = Math.max(1, Math.ceil(d / (r / 2)));
    for (var i = 1; i <= n || (i === 1 && !pe.act.last); i++) {
      var t = pe.act.last ? i / n : 1, x = from.x + (p.x - from.x) * t, y = from.y + (p.y - from.y) * t;
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sm, 0, 0, sm.width, sm.height, 0, 0, sm.width * (c.width / sm.width), sm.height * (c.height / sm.height));
      ctx.restore();
      if (!pe.act.last) break;
    }
    pe.act.last = p;
  }
  /* ---- 그리기 ---- */
  function peDrawAt(p) {
    var ctx = peCanvas().getContext('2d'), w = Math.max(2, peBrush() / 3.2 / peScale());
    ctx.strokeStyle = pe.color; ctx.fillStyle = pe.color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (!pe.act.last) { ctx.beginPath(); ctx.arc(p.x, p.y, w / 2, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.beginPath(); ctx.moveTo(pe.act.last.x, pe.act.last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); }
    pe.act.last = p;
  }
  /* ---- 아래 옵션 줄(모드마다) ---- */
  function pePaintOpts() {
    var box = $id('peOpts');
    if (!box) return;
    clear(box);
    function chip(on, text, fn, attrs) {
      var a = attrs || {};
      a.type = 'button'; a['aria-pressed'] = on ? 'true' : 'false';
      return h('button', { className: 'pe-chip' + (on ? ' on' : ''), text: text, attrs: a, on: { click: fn } });
    }
    if (pe.mode === 'crop') {
      PE_RATIOS.forEach(function (r) {
        box.appendChild(chip(pe.ratio === r[0], r[1], function () { pe.ratio = r[0]; if (r[2]) peCropToRatio(r[2]); else peCropReset(); pePaintCrop(); pePaintOpts(); }, { 'data-ratio': r[0] }));
      });
      return;
    }
    if (pe.mode === 'draw') {
      PE_COLORS.forEach(function (col, i) {
        box.appendChild(h('button', { className: 'pe-color' + (pe.color === col ? ' on' : ''), attrs: { type: 'button', 'data-color': col, style: 'background:' + col, 'aria-label': '색 ' + (i + 1), 'aria-pressed': pe.color === col ? 'true' : 'false' },
          on: { click: function () { pe.color = col; pePaintOpts(); } } }));
      });
      box.appendChild(h('i', { className: 'pe-sep' }));
    }
    PE_SIZES.forEach(function (z) {
      box.appendChild(chip(pe.size === z[0], z[1], function () { pe.size = z[0]; pePaintOpts(); }, { 'data-size': z[0] }));
    });
  }
  function peSetMode(m) {
    if (pe.mode === 'crop' && m !== 'crop') peApplyCrop();
    pe.mode = m;
    if (m === 'crop') peCropReset();
    var btns = root.document.querySelectorAll('#photoEdit .pe-mode[data-mode]');
    Array.prototype.forEach.call(btns, function (b) { var on = b.getAttribute('data-mode') === m; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    var wrap = $id('peWrap');
    if (wrap) wrap.setAttribute('data-mode', m);
    pePaintOpts();
    peFit(); // 자른 뒤 크기가 바뀌었을 수 있다
  }
  function peBind() {
    if (pe.bound) return;
    var wrap = $id('peWrap');
    if (!wrap) return;
    pe.bound = true;
    wrap.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.cancelable) e.preventDefault();
      try { wrap.setPointerCapture(e.pointerId); } catch (er) { /* 무시 */ }
      var p = pePt(e);
      if (pe.mode === 'crop') {
        var hd = e.target && e.target.getAttribute ? e.target.getAttribute('data-h') : '';
        var k = pe.crop;
        if (hd) pe.act = { kind: 'corner', h: hd, p: p, k: { x: k.x, y: k.y, w: k.w, h: k.h } };
        else if (p.x >= k.x && p.x <= k.x + k.w && p.y >= k.y && p.y <= k.y + k.h) pe.act = { kind: 'move', p: p, k: { x: k.x, y: k.y, w: k.w, h: k.h } };
        else pe.act = null;
        return;
      }
      peSnap();
      pe.act = { kind: pe.mode, last: null, pix: pe.mode === 'mosaic' ? pePix() : null }; // 모자이크 판은 이 획 전 그림으로
      if (pe.mode === 'mosaic') peMosaicAt(p); else peDrawAt(p);
    });
    wrap.addEventListener('pointermove', function (e) {
      if (!pe.act) return;
      if (e.cancelable) e.preventDefault();
      var p = pePt(e);
      if (pe.act.kind === 'move' || pe.act.kind === 'corner') peCropDrag(p);
      else if (pe.act.kind === 'mosaic') peMosaicAt(p);
      else peDrawAt(p);
    });
    function end() { if (pe.act) { pe.act = null; pe.pix = null; } }
    wrap.addEventListener('pointerup', end);
    wrap.addEventListener('pointercancel', end);
    wrap.addEventListener('lostpointercapture', end);
    Array.prototype.forEach.call(root.document.querySelectorAll('#photoEdit .pe-mode[data-mode]'), function (b) {
      b.addEventListener('click', function () { peSetMode(b.getAttribute('data-mode')); });
    });
    var on = function (id, fn) { var el = $id(id); if (el) el.addEventListener('click', fn); };
    on('peUndo', peUndo);
    on('peCancel', function () { closePhotoEdit(); });
    on('peDone', function () { finishPhotoEdit(); });
    root.addEventListener('resize', function () { if (photoEditOpen()) peFit(); });
  }
  /* 사진 칸 하나를 편집기로 연다(변환이 끝난 칸만) */
  function openPhotoEdit(slot) {
    var src = slot && (slot.editSrc || (C.isDataPhoto(slot.src) ? slot.src : ''));
    var el = $id('photoEdit');
    if (!src || !el || notePicker.indexOf(slot) < 0) { toast('사진을 준비하는 중이에요. 잠시 뒤에 해 보세요'); return false; }
    peBind();
    var img = new root.Image();
    img.onload = function () {
      if (notePicker.indexOf(slot) < 0) return;
      var c = peCanvas();
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      pe.slot = slot; pe.undo = []; pe.edited = false; pe.act = null; pe.pix = null; pe.ratio = 'free';
      el.hidden = false;
      pe.open = true;
      backOpen('photoEdit', closePhotoEdit);
      peSetMode('crop');
      pePaintUndo();
      peFit();
      if (root.requestAnimationFrame) root.requestAnimationFrame(peFit);
    };
    img.onerror = function () { toast('사진을 열지 못했어요'); };
    img.src = src;
    return true;
  }
  function closePhotoEdit(fromBack) {
    var el = $id('photoEdit');
    if (!el || el.hidden) return false;
    el.hidden = true;
    pe.open = false; pe.slot = null; pe.undo = []; pe.pix = null; pe.act = null;
    if (fromBack !== true) backClosed('photoEdit');
    return true;
  }
  function finishPhotoEdit() {
    var slot = pe.slot;
    if (pe.mode === 'crop') peApplyCrop();
    if (!pe.edited || !slot) { closePhotoEdit(); return false; }
    var out = encodeBestPhoto(peCanvas(), true);
    if (!C.safePhoto(out)) { toast('편집한 사진을 저장하지 못했어요'); return false; }
    closePhotoEdit();
    return replaceSlotWithEdit(slot, out);
  }
  /* 편집한 사진으로 칸을 바꾸고 다시 올린다 */
  function replaceSlotWithEdit(slot, dataUrl) {
    var i = notePicker.indexOf(slot);
    if (i < 0) return false;
    var ns = { key: 'n' + (++noteSlotSeq), file: null, heic: false, src: dataUrl, objectUrl: '', thumbUrl: '', state: 'ready', failed: false, broken: false,
      dropped: false, settled: false, resolveDone: null, finalSrc: dataUrl, editSrc: dataUrl, edited: true };
    ns.done = new Promise(function (resolve) { ns.resolveDone = resolve; });
    notePicker[i] = ns;
    slot.dropped = true;
    releaseSlotBlob(slot);
    slotSettle(slot, '');
    renderNotePhotoStrip();
    uploadNoteSlot(ns, dataUrl).then(function (src) {
      if (ns.dropped) { slotSettle(ns, ''); return; }
      if (src && !isBlobUrl(src)) {
        ns.finalSrc = src;
        if (ns.src === dataUrl && src !== dataUrl) { ns.src = src; renderNotePhotoStrip(); paintPendingSendOf(ns); }
      }
      slotSettle(ns, ns.finalSrc || dataUrl);
    });
    return true;
  }

  /* ---- 채팅 사진 한 장은 잘리지 않게 원래 비율로 (v1.9.23) ----
     비율을 알면 처음부터 그 크기로 그린다(그림이 들어오며 말풍선이 커지는 흔들림 없음).
     모르는 사진은 정사각형으로 시작했다가 그림이 오면 비율을 기억하고 맞춘다(Storage 주소별로 폰에 기억). */
  var LS_PHOTO_RATIO = 'couple-board:photo-ratio:v1';
  var photoRatios = null;
  function photoRatioMap() {
    if (photoRatios) return photoRatios;
    photoRatios = {};
    try { var o = JSON.parse(readLS(LS_PHOTO_RATIO) || '{}'); if (o && typeof o === 'object') photoRatios = o; } catch (e) { /* 무시 */ }
    return photoRatios;
  }
  function photoRatioOf(src) { var r = Number(photoRatioMap()[String(src || '')]); return isFinite(r) && r > 0 ? r : 0; }
  function rememberPhotoRatio(src, r) {
    if (!C.isPhotoUrl(src) || !(r > 0)) return;
    var m = photoRatioMap(), v = Math.round(r * 1000) / 1000;
    if (m[src] === v) return;
    m[src] = v;
    var keys = Object.keys(m);
    if (keys.length > 500) keys.slice(0, keys.length - 500).forEach(function (k) { delete m[k]; });
    writeLS(LS_PHOTO_RATIO, JSON.stringify(m));
  }
  function setThumbRatio(node, r) {
    var v = Math.max(0.25, Math.min(4, r));
    try { node.style.setProperty('--r', String(Math.round(v * 1000) / 1000)); } catch (e) { /* 무시 */ }
    node.classList.add('has-ratio');
  }
  function naturalThumb(node, src) {
    if (!node || !node.classList) return node;
    node.classList.add('natural');
    var known = photoRatioOf(src);
    if (known) setThumbRatio(node, known);
    var img = node.querySelector ? node.querySelector('img') : null;
    if (!img || !img.addEventListener) return node;
    function measure() {
      var w = img.naturalWidth, hh = img.naturalHeight;
      if (!w || !hh) return;
      var r = w / hh;
      rememberPhotoRatio(src, r);
      if (known && Math.abs(known - r) < 0.01) return;
      var atEnd = chatAtEnd();
      setThumbRatio(node, r);
      if (atEnd && node.isConnected) scrollChatToEnd(); // 커진 만큼 맨 아래를 지킨다
    }
    if (img.complete && img.naturalWidth) measure();
    else img.addEventListener('load', measure);
    return node;
  }

  /* ================= 그림 퀴즈 (v1.9.22) =================
     미니게임 목록·오늘 탭의 '그림 퀴즈'를 누르면 채팅 탭으로 와서 그리기 시트가 열린다.
     제시어(상대에겐 안 보임)를 보고 그려 '보내기' → 그림(사진처럼 Storage로 올라감)과 quiz를 담은 쪽지 한 건.
     상대는 말풍선 안에서 맞히기·포기, 맞히면 그 쪽지의 quiz.res가 채워져 두 폰 모두 정답이 공개된다.
     맞히기는 쪽지 수정과 같은 길(updateItem → commit → rtSendNote)로 간다 — 서버 변경 없음. */
  var DRAW_W = 544, DRAW_H = 460; // 그림 크기(화면 칸 272×230의 두 배)
  var DRAW_COLORS = ['#3a2a33', '#e8556d', '#ffb347', '#6fb7ff', '#5cc48a'];
  var draw = { open: false, word: '', cat: '', own: false, color: DRAW_COLORS[0], eraser: false, strokes: [], cur: null, bound: false };
  var quizDraft = {}; // 쪽지 id → 맞히기 칸에 쓰던 글(말풍선이 다시 그려져도 남게)

  function drawSheetOpen() { var s = $id('drawSheet'); return !!(s && !s.hidden); }
  function drawCtx() { var c = $id('drawPad'); return c && c.getContext ? c.getContext('2d') : null; }
  function drawStroke(ctx, st, from) {
    var pts = st.pts;
    if (!pts.length) return;
    ctx.strokeStyle = st.c; ctx.fillStyle = st.c;
    ctx.lineWidth = st.w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (pts.length === 1) { ctx.beginPath(); ctx.arc(pts[0][0], pts[0][1], st.w / 2, 0, Math.PI * 2); ctx.fill(); return; }
    var i0 = Math.max(1, from || 1);
    ctx.beginPath();
    ctx.moveTo(pts[i0 - 1][0], pts[i0 - 1][1]);
    for (var i = i0; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  }
  function drawRedraw() {
    var ctx = drawCtx();
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, DRAW_W, DRAW_H);
    draw.strokes.forEach(function (st) { drawStroke(ctx, st); });
  }
  function drawPaintTools() {
    var send = $id('drawSend'), undo = $id('drawUndo');
    var inked = draw.strokes.some(function (st) { return !st.erase; });
    if (send) send.disabled = !inked;
    if (undo) undo.disabled = !draw.strokes.length;
    var pen = $id('drawPen'), er = $id('drawEraser');
    if (pen) { pen.classList.toggle('on', !draw.eraser); pen.setAttribute('aria-pressed', draw.eraser ? 'false' : 'true'); }
    if (er) { er.classList.toggle('on', draw.eraser); er.setAttribute('aria-pressed', draw.eraser ? 'true' : 'false'); }
    var box = $id('drawColors');
    if (box) Array.prototype.forEach.call(box.children, function (b) {
      var on = !draw.eraser && b.getAttribute('data-color') === draw.color;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function drawPaintWord() {
    var w = $id('drawWord'), cat = $id('drawWordCat'), inp = $id('drawWordInput'), own = $id('drawOwn');
    var who = OTHER[cfg.user] || '상대';
    if (cat) cat.textContent = (draw.own ? '직접 쓴 제시어' : '제시어 · ' + draw.cat) + ' (' + who + '에겐 안 보여요)';
    if (w) { w.textContent = draw.word; w.hidden = draw.own; }
    if (inp) inp.hidden = !draw.own;
    if (own) own.textContent = draw.own ? '🎲 추천' : '✏️ 직접';
  }
  function drawReroll() {
    var p = C.quizPick(Math.random, draw.word);
    draw.word = p.word; draw.cat = p.cat; draw.own = false;
    drawPaintWord();
  }
  function drawToggleOwn() {
    if (draw.own) { drawReroll(); return; }
    draw.own = true;
    drawPaintWord();
    var inp = $id('drawWordInput');
    if (inp) { inp.value = ''; try { inp.focus(); } catch (e) { /* 무시 */ } }
  }
  function drawPoint(e) {
    var c = $id('drawPad');
    var r = c.getBoundingClientRect();
    return [Math.round((e.clientX - r.left) / (r.width || 1) * DRAW_W), Math.round((e.clientY - r.top) / (r.height || 1) * DRAW_H)];
  }
  function drawBind() {
    if (draw.bound) return;
    var c = $id('drawPad');
    if (!c || !c.addEventListener) return;
    draw.bound = true;
    c.width = DRAW_W; c.height = DRAW_H;
    c.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.cancelable) e.preventDefault();
      try { c.setPointerCapture(e.pointerId); } catch (er) { /* 무시 */ }
      var inp = $id('drawWordInput');
      if (inp && root.document.activeElement === inp) inp.blur(); // 그리기 시작하면 키보드는 내린다
      draw.cur = { c: draw.eraser ? '#ffffff' : draw.color, w: draw.eraser ? 30 : 7, erase: draw.eraser, pts: [drawPoint(e)] };
      draw.strokes.push(draw.cur);
      var ctx = drawCtx();
      if (ctx) drawStroke(ctx, draw.cur);
    });
    c.addEventListener('pointermove', function (e) {
      if (!draw.cur) return;
      if (e.cancelable) e.preventDefault();
      var p = drawPoint(e), last = draw.cur.pts[draw.cur.pts.length - 1];
      if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 2) return;
      draw.cur.pts.push(p);
      if (draw.cur.pts.length > 1500) return;
      var ctx = drawCtx();
      if (ctx) drawStroke(ctx, draw.cur, draw.cur.pts.length - 1);
    });
    function end() { if (draw.cur) { draw.cur = null; drawPaintTools(); } }
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('lostpointercapture', end);
    var box = $id('drawColors');
    if (box) DRAW_COLORS.forEach(function (col, i) {
      box.appendChild(h('button', {
        className: 'draw-color', attrs: { type: 'button', 'data-color': col, style: 'background:' + col, 'aria-label': '색 ' + (i + 1), 'aria-pressed': 'false' },
        on: { click: function () { draw.color = col; draw.eraser = false; drawPaintTools(); } }
      }));
    });
    var on = function (id, fn) { var el = $id(id); if (el) el.addEventListener('click', fn); };
    on('drawPen', function () { draw.eraser = false; drawPaintTools(); });
    on('drawEraser', function () { draw.eraser = true; drawPaintTools(); });
    on('drawUndo', function () { draw.strokes.pop(); drawRedraw(); drawPaintTools(); });
    on('drawReroll', drawReroll);
    on('drawOwn', drawToggleOwn);
    on('drawClose', function () { closeDrawSheet(); });
    on('drawDim', function () { askCloseDraw(closeDrawSheet); }); // v1.9.52: 바깥을 잘못 눌러 그림이 날아가지 않게
    on('drawSend', function () { sendDrawQuiz(); });
    var inp = $id('drawWordInput');
    if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
  }
  /* noBack: 미니게임 시트가 쌓아 둔 뒤로 가기 칸을 이어받았다(새로 쌓지 않는다) */
  function openDrawSheet(noBack) {
    var sheet = $id('drawSheet'), dim = $id('drawDim');
    if (!sheet) return false;
    if (notePhotoMenuOpen()) closeNotePhotoMenu();
    drawBind();
    draw.strokes = []; draw.cur = null; draw.eraser = false; draw.color = DRAW_COLORS[0];
    drawReroll();
    sheet.hidden = false;
    if (dim) dim.hidden = false;
    draw.open = true;
    drawRedraw();
    drawPaintTools();
    if (!noBack) backOpen('draw', closeDrawSheet);
    return true;
  }
  function closeDrawSheet(fromBack) {
    var sheet = $id('drawSheet'), dim = $id('drawDim');
    if (!sheet || sheet.hidden) return false;
    sheet.hidden = true;
    if (dim) dim.hidden = true;
    draw.open = false; draw.cur = null;
    if (fromBack !== true) backClosed('draw');
    return true;
  }
  /* 미니게임 목록·오늘 탭에서: 채팅 탭으로 가서 그리기 시트를 연다 */
  function quizStart() {
    var reuse = false;
    if (gm.open) {
      // 게임 시트의 뒤로 가기 칸을 그리기 시트가 이어받는다(닫고 새로 쌓으면 history.back과 엇갈린다)
      for (var i = 0; i < backStack.length; i++) if (backStack[i].name === 'game') { backStack[i] = { name: 'draw', close: closeDrawSheet }; reuse = true; }
      gmClose(true);
    }
    switchTab('notes');
    return openDrawSheet(reuse);
  }
  function drawImageData() {
    var c = $id('drawPad');
    if (!c || !c.toDataURL) return '';
    drawRedraw(); // 흰 바탕까지 확실히
    var q = [0.82, 0.65, 0.5];
    for (var i = 0; i < q.length; i++) {
      var url = '';
      try { url = c.toDataURL('image/jpeg', q[i]); } catch (e) { return ''; }
      if (C.safePhoto(url)) return url;
    }
    return '';
  }
  function sendDrawQuiz() {
    if (!draw.strokes.some(function (st) { return !st.erase; })) { toast('그림을 그려 주세요'); return false; }
    var answer = draw.own ? String(($id('drawWordInput') || {}).value || '') : draw.word;
    var quiz = C.newNoteQuiz(answer, draw.own ? '' : draw.cat);
    if (!quiz) { toast('맞힐 말을 써 주세요'); var inp = $id('drawWordInput'); if (inp) inp.focus(); return false; }
    var url = drawImageData();
    if (!url) { toast('그림을 저장하지 못했어요'); return false; }
    closeDrawSheet();
    var item = addNoteOptimistic({ author: cfg.user, text: C.quizNoteText(quiz), photo: url, photos: [url], quiz: quiz });
    markChatReadIfVisible({ defer: true, noPush: true });
    if (!noteHasPendingPhoto(item)) rtSendNote(item);
    outboxQueue(item);
    return item;
  }
  function quizWeekLine(it) {
    var res = it.quiz && it.quiz.res;
    if (!res || res.gave) return null;
    var tally = C.quizWeekTally(visible(board.notes), res.at);
    var me = cfg.user, you = OTHER[me] || '';
    var thisWeek = C.quizWeekStart(res.at) === C.quizWeekStart(Date.now());
    var parts = [me, you].filter(Boolean).map(function (n) { return n + ' ' + (tally[n] || 0) + '문제'; });
    return h('div', { className: 'msg-quiz-week', text: '🎨 그림 퀴즈 · ' + (thisWeek ? '이번 주 ' : '그 주 ') + parts.join(' · ') + ' 맞힘' });
  }
  /* 말풍선 안 그림 퀴즈 카드 */
  function quizBubbleCard(it, mine) {
    var q = it.quiz, res = q.res;
    var kids = [];
    var src = C.safePhoto(it.photo);
    kids.push(h('div', { className: 'msg-quiz-art' }, [src ? photoThumb(src, it.author + ' 님 그림') : photoWaitingTile(0)]));
    if (res) {
      var by = res.by === cfg.user ? '내가' : res.by + (/[가-힣]$/.test(res.by) && ((res.by.charCodeAt(res.by.length - 1) - 0xac00) % 28) ? '이' : '가');
      kids.push(h('div', { className: 'msg-quiz-solved' + (res.gave ? ' gave' : '') }, [
        h('b', { text: res.gave ? '🙈 ' + by + ' 정답을 봤어요' : '🎉 ' + by + ' ' + res.n + '번 만에 맞혔어요!' }),
        h('small', { text: '정답: ' + C.quizAnswer(q) + (res.gave ? '' : ' · ' + C.quizDurText(res.at - (Number(it.createdAt) || res.at))) })
      ]));
      return h('div', { className: 'msg-quiz' }, kids);
    }
    var tries = q.tries || [];
    var body = [
      h('div', { className: 'msg-quiz-t', text: '🎨 ' + (mine ? '내' : it.author + '의') + ' 그림 퀴즈' }),
      C.quizHint(q) ? h('div', { className: 'msg-quiz-s', text: C.quizHint(q) }) : null
    ];
    // v1.9.32: 글자 칸(□□□)은 낸 사람 화면에만 — 상대에게는 글자 수를 알려 주지 않는다
    if (mine) {
      var qlen = Math.min(C.quizLen(C.quizAnswer(q)), 12);
      body.push(h('div', { className: 'msg-quiz-slots', attrs: { 'aria-label': qlen + '글자' } }, Array.apply(null, Array(qlen)).map(function () { return h('i'); })));
    }
    var last = tries[tries.length - 1];
    if (mine) {
      body.push(h('div', { className: 'msg-quiz-ans', text: '정답 ' + C.quizAnswer(q) + ' · ' + (OTHER[cfg.user] || '상대') + '에겐 안 보여요' }));
      if (tries.length) body.push(h('div', { className: 'msg-quiz-miss', text: '틀린 답: ' + tries.slice(-5).map(function (t) { return t.g; }).join(', ') + (tries.length > 5 ? ' 외 ' + (tries.length - 5) + '개' : '') }));
      else body.push(h('div', { className: 'msg-quiz-wait', text: '맞히기를 기다리는 중…' }));
    } else if (!it._archived) {
      var inp = h('input', { attrs: { type: 'text', maxlength: '20', autocomplete: 'off', enterkeyhint: 'send', 'aria-label': '정답 쓰기', placeholder: '정답은?' } });
      inp._quizSig = it.id + '/' + tries.length; // v1.9.52: 틀린 답을 보내면 새 칸으로
      inp.value = quizDraft[it.id] || '';
      inp.addEventListener('input', function () { quizDraft[it.id] = inp.value; });
      var form = h('form', { className: 'msg-quiz-guess', on: { submit: function (e) { e.preventDefault(); quizSubmit(it.id, inp); } } }, [
        inp, h('button', { attrs: { type: 'submit' }, text: '맞히기' })
      ]);
      // 맞히기 칸을 누를 때 말풍선의 꾹 누르기(반응)·밀어서 답장이 끼어들지 않게
      form.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      body.push(form);
      if (last) body.push(h('div', { className: 'msg-quiz-miss', attrs: { role: 'status' }, text: '땡! ' + last.g + ' 아님 (' + tries.length + '번째)' }));
      var give = h('button', { className: 'msg-quiz-give', attrs: { type: 'button' }, text: '모르겠어요, 정답 보기', on: { click: function () { quizGiveUpNote(it.id); } } });
      give.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      body.push(give);
    }
    kids.push(h('div', { className: 'msg-quiz-body' }, body));
    return h('div', { className: 'msg-quiz' }, kids);
  }
  function quizApply(id, quiz, solved) {
    var patch = { quiz: quiz };
    if (solved) patch.text = C.quizNoteText(quiz);
    board = C.updateItem(board, 'notes', id, patch, Date.now());
    chatKeepScroll = true;
    try { commit({ immediate: true }); } finally { chatKeepScroll = false; }
    var fresh = findItem('notes', id);
    rtSendNote(fresh);
    if (solved) notifyQuizSolved(fresh);
    return fresh;
  }
  function quizSubmit(id, inp) {
    var it = findItem('notes', id);
    if (!it || !it.quiz || isMyNote(it)) return false;
    var r = C.quizGuess(it.quiz, cfg.user, inp ? inp.value : '', Date.now());
    if (!r) { if (inp) inp.focus(); return false; }
    delete quizDraft[id];
    quizApply(id, r.quiz, r.ok);
    if (r.ok) toast('🎉 정답!');
    else {
      // 다시 그려진 말풍선의 맞히기 칸에 이어서 쓰게
      var box = root.document.querySelector('[data-note-id="' + id + '"] .msg-quiz-guess input');
      if (box) { try { box.focus({ preventScroll: true }); } catch (e) { /* 무시 */ } }
    }
    return r.ok;
  }
  function quizGiveUpNote(id) {
    var it = findItem('notes', id);
    if (!it || !it.quiz || isMyNote(it)) return false;
    var q = C.quizGiveUp(it.quiz, cfg.user, Date.now());
    if (!q) return false;
    delete quizDraft[id];
    quizApply(id, q, true);
    return true;
  }
  /* 맞히거나 포기하면 낸 사람 폰에 알린다(보고 있으면 화면으로 충분) */
  function notifyQuizSolved(item) {
    if (!syncConfigured() || !item || !item.quiz || !item.quiz.res) return;
    if (peerInApp()) return;
    var res = item.quiz.res, ans = C.quizAnswer(item.quiz);
    postNotifyRoom({
      room: roomCode(),
      exclude_endpoint: (push.sub && push.sub.endpoint) || '',
      title: res.gave ? '🙈 ' + cfg.user + ' · 그림 퀴즈 정답을 봤어요' : '🎉 ' + cfg.user + ' · 그림 퀴즈 정답!',
      body: '정답: ' + ans + (res.gave ? '' : ' · ' + res.n + '번 만에'),
      tag: 'dory-notes',
      url: noteUrl(item.id)
    });
  }

  function setLocViewStatus(msg) {
    var s = $id('locViewStatus');
    if (!s) return;
    s.textContent = msg || '';
    s.hidden = !msg;
  }

  function openLocView(it) {
    var l = it && C.normNoteLoc(it.loc);
    var view = $id('locView');
    if (!l || !view) return false;
    locState.viewItem = { id: it.id, author: it.author, createdAt: it.createdAt, loc: l };
    var mine = it.author === cfg.user;
    var t = $id('locViewTitle'), sub = $id('locViewSub');
    if (t) t.textContent = (mine ? '내가' : (it.author || '상대')) + ' 보낸 위치';
    if (sub) sub.textContent = locHHMM(it.createdAt) + ' 기준 · 지금 위치와 다를 수 있어요';
    if ($id('locViewName')) $id('locViewName').textContent = l.name;
    var ad = $id('locViewAddr');
    if (ad) { ad.textContent = l.addr || ''; ad.hidden = !l.addr; }
    var dist = $id('locViewDist');
    if (dist) { dist.textContent = ''; dist.hidden = true; }
    var k = $id('locViewKakao'), r = $id('locViewRoute');
    if (k) k.setAttribute('href', C.locMapLink(l));
    if (r) r.setAttribute('href', C.locRouteLink(l));
    var wasHidden = view.hidden;
    view.hidden = false;
    view.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    if (wasHidden) backOpen('locview', function (fromBack) { closeLocView(fromBack); });
    drawLocView(l, it);
    locViewDistance(l, !mine);
    var c = $id('locViewClose');
    if (c && c.focus) { try { c.focus({ preventScroll: true }); } catch (e) { /* 무시 */ } }
    return true;
  }

  function drawLocView(l, it) {
    if (isOffline()) { setLocViewStatus(MAP_OFFLINE_MSG); return; }
    setLocViewStatus('지도를 불러오는 중…');
    loadKakaoSDK().then(function (kakao) {
      if (!locViewOpen()) return;
      var el = $id('locViewMap');
      if (!el) return;
      setLocViewStatus('');
      var pos = new kakao.maps.LatLng(l.lat, l.lng);
      if (!locState.viewMap) locState.viewMap = new kakao.maps.Map(el, { center: pos, level: 4 });
      else {
        if (locState.viewMap.relayout) { try { locState.viewMap.relayout(); } catch (e) { /* 무시 */ } }
        if (locState.viewMap.setCenter) locState.viewMap.setCenter(pos);
      }
      if (locState.viewPin && locState.viewPin.setMap) { try { locState.viewPin.setMap(null); } catch (e) { /* 무시 */ } }
      var label = (it.author || '') + ' · ' + locHHMM(it.createdAt);
      if (kakao.maps.CustomOverlay) {
        var pin = h('div', { className: 'map-pin loc-pin sel' }, [h('b', {}, [h('i', { text: '📍' })]), h('em', { text: label })]);
        locState.viewPin = new kakao.maps.CustomOverlay({ position: pos, content: pin, yAnchor: 1, zIndex: 3 });
      } else {
        locState.viewPin = new kakao.maps.Marker({ position: pos, title: label });
      }
      if (locState.viewPin.setMap) locState.viewPin.setMap(locState.viewMap);
    }).then(null, function (err) {
      if (!locViewOpen()) return;
      setLocViewStatus((err && err.message === 'offline') ? MAP_OFFLINE_MSG : '지도를 불러오지 못했어요 · 아래 카카오맵 버튼으로 열 수 있어요');
    });
  }

  /* 받은 위치면 내 지금 위치를 한 번 읽어 '나와 약 1.2km'와 지도의 파란 점을 보여 준다. */
  function locViewDistance(l, wantMe) {
    var geo = root.navigator && root.navigator.geolocation;
    if (!wantMe || !geo || typeof geo.getCurrentPosition !== 'function') return;
    var forId = locState.viewItem && locState.viewItem.id;
    geo.getCurrentPosition(function (p) {
      if (!locViewOpen() || !locState.viewItem || locState.viewItem.id !== forId) return;
      var me = { lat: p.coords.latitude, lng: p.coords.longitude };
      var txt = C.fmtDistance(C.distanceM(me, l));
      var dist = $id('locViewDist');
      if (dist && txt) { dist.textContent = '나와 ' + txt; dist.hidden = false; }
      var kakao = root.kakao;
      if (locState.viewMap && kakao && kakao.maps && kakao.maps.CustomOverlay) {
        var pos = new kakao.maps.LatLng(me.lat, me.lng);
        if (!locState.viewMe) locState.viewMe = new kakao.maps.CustomOverlay({ position: pos, content: h('div', { className: 'map-me', attrs: { 'aria-label': '내 위치' } }), zIndex: 4 });
        else if (locState.viewMe.setPosition) locState.viewMe.setPosition(pos);
        if (locState.viewMe.setMap) locState.viewMe.setMap(locState.viewMap);
      }
    }, function () { /* 거리 없이 둔다 */ }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
  }

  function closeLocView(fromBack) {
    var view = $id('locView');
    if (!view || view.hidden) return false;
    view.hidden = true;
    view.setAttribute('aria-hidden', 'true');
    locState.viewItem = null;
    if (locState.viewMe && locState.viewMe.setMap) { try { locState.viewMe.setMap(null); } catch (e) { /* 무시 */ } }
    var sheet = $id('editSheet'), light = $id('lightbox'), wrap = $id('planMapWrap');
    var otherOpen = (sheet && sheet.classList.contains('open')) || (light && light.classList.contains('open')) || (wrap && !wrap.hidden);
    if (!otherOpen) document.body.style.overflow = '';
    if (!fromBack) backClosed('locview');
    return true;
  }

  /* 지도 시트를 열었을 때(처음이면 SDK부터) 핀을 그린다. */
  function ensurePlanMap(focusId) {
    var wrap = $id('planMapWrap');
    if (!wrap || wrap.hidden) return Promise.resolve(false);
    renderMapHead();
    if (!planPlaceItems().length) {
      setMapStatus('장소가 담긴 데이트가 아직 없어요. 계획을 추가할 때 장소를 골라 두면 지도에 표시돼요.');
      return Promise.resolve(false);
    }
    if (isOffline()) {
      setMapStatus(MAP_OFFLINE_MSG);
      return Promise.resolve(false);
    }
    if (!mapState.map) setMapStatus('지도를 불러오는 중…');
    return loadKakaoSDK().then(function (kakao) {
      var el = $id('planMap');
      if (!el) return false;
      var items = planMapItems();
      var first = items[0] || planPlaceItems()[0];
      el.hidden = false;
      clearMapStatus();
      if (!mapState.map) {
        mapState.map = new kakao.maps.Map(el, {
          center: new kakao.maps.LatLng(first.place.lat, first.place.lng),
          level: 5
        });
      }
      if (mapState.map.relayout) { try { mapState.map.relayout(); } catch (e) { /* 무시 */ } }
      if (!items.length) { mapEmptyForFilter(); return false; }
      return drawPlanMarkers(kakao, items, focusId || '');
    }).then(null, function (err) {
      var msg = (err && err.message === 'offline') ? MAP_OFFLINE_MSG
        : '지도를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 열어 주세요';
      setMapStatus(msg);
      return false;
    });
  }

  /* 장소는 있지만 지금 필터에 맞는 곳이 없을 때: 핀·카드를 비우고 안내 카드 하나 */
  function mapEmptyForFilter() {
    (mapState.markers || []).forEach(function (m) {
      if (m.marker && m.marker.setMap) { try { m.marker.setMap(null); } catch (e) { /* 무시 */ } }
    });
    mapState.markers = [];
    mapState.selected = '';
    renderMapHead();
    var box = $id('planMapCard');
    if (!box) return;
    clear(box);
    box.hidden = false;
    box.appendChild(h('div', { className: 'map-card empty' }, [
      h('strong', { className: 'map-card-name', text: planEmptyText() }),
      h('div', { className: 'map-card-place', text: '‘전체’로 바꾸면 모두 볼 수 있어요.' })
    ]));
  }

  /* 보드가 바뀌었을 때(지도가 열려 있으면) 핀·카드만 다시 그린다. 보던 범위는 그대로. */
  function refreshPlanMap(opts) {
    var wrap = $id('planMapWrap');
    if (!wrap || wrap.hidden) return;
    renderMapHead();
    if (isOffline()) { setMapStatus(MAP_OFFLINE_MSG); return; }
    if (mapState.status !== 'ready' || !mapState.map) return;
    if (!planPlaceItems().length) {
      (mapState.markers || []).forEach(function (m) {
        if (m.marker && m.marker.setMap) { try { m.marker.setMap(null); } catch (e) { /* 무시 */ } }
      });
      mapState.markers = [];
      setMapStatus('장소가 담긴 데이트가 아직 없어요. 계획을 추가할 때 장소를 골라 두면 지도에 표시돼요.');
      return;
    }
    if (mapState.map.relayout) { try { mapState.map.relayout(); } catch (e) { /* 무시 */ } }
    clearMapStatus();
    var items = planMapItems();
    if (!items.length) { mapEmptyForFilter(); return; }
    drawPlanMarkers(mapState.sdk, items, '', { keepView: !(opts && opts.fit) });
  }

  /* 목록의 '지도' 버튼 · 카드의 📍 → 지도 시트 열기(itemId가 있으면 그 장소에 맞춰) */
  function openPlanMap(itemId) {
    if (ui.tab !== 'plans') switchTab('plans');
    var wrap = $id('planMapWrap');
    var toggle = $id('planMapToggle');
    if (!wrap) return;
    if (itemId) {
      // 고른 장소가 지금 필터에 가려지면 '전체'로
      var it = findItem('plans', itemId);
      if (it && !C.filterPlans([it], ui.planFilter).length) {
        ui.planFilter = 'all';
        renderPlans();
      }
    }
    var wasHidden = wrap.hidden;
    if (wasHidden) {
      wrap.hidden = false;
      wrap.setAttribute('aria-hidden', 'false');
      if (toggle) toggle.setAttribute('aria-expanded', 'true');
      document.body.style.overflow = 'hidden';
      backOpen('map', function (fromBack) { closePlanMap(fromBack); });
    }
    renderMapHead();
    if (!planPlaceItems().length) {
      setMapStatus('장소가 담긴 데이트가 아직 없어요. 계획을 추가할 때 장소를 골라 두면 지도에 표시돼요.');
    } else if (isOffline()) {
      setMapStatus(MAP_OFFLINE_MSG);
      toast(MAP_OFFLINE_MSG);
    } else if (mapState.status === 'ready' && mapState.map) {
      clearMapStatus();
      if (mapState.map.relayout) { try { mapState.map.relayout(); } catch (e) { /* 무시 */ } }
      var items = planMapItems();
      if (!items.length) mapEmptyForFilter();
      else drawPlanMarkers(mapState.sdk, items, itemId || '');
    } else {
      ensurePlanMap(itemId || '');
    }
    var closeBtn = $id('planMapClose');
    if (wasHidden && closeBtn && closeBtn.focus) { try { closeBtn.focus({ preventScroll: true }); } catch (e) { /* 무시 */ } }
  }

  function closePlanMap(fromBack) {
    var wrap = $id('planMapWrap');
    var toggle = $id('planMapToggle');
    if (!wrap || wrap.hidden) return false;
    wrap.hidden = true;
    wrap.setAttribute('aria-hidden', 'true');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
    var sheet = $id('editSheet'), light = $id('lightbox'), gallery = $id('gallerySheet');
    var otherOpen = (sheet && sheet.classList.contains('open')) || (light && light.classList.contains('open')) || (gallery && gallery.classList.contains('open'));
    if (!otherOpen) document.body.style.overflow = '';
    if (!fromBack) backClosed('map');
    return true;
  }

  function togglePlanMap() {
    var wrap = $id('planMapWrap');
    if (!wrap) return;
    if (wrap.hidden) openPlanMap('');
    else closePlanMap();
  }

  /* 지도 시트 안의 버튼들(한 번만 연결) */
  function bindPlanMapSheet() {
    if ($id('planMapClose')) $id('planMapClose').addEventListener('click', function () { closePlanMap(); });
    if ($id('planMapLocate')) $id('planMapLocate').addEventListener('click', locateOnMap);
    if ($id('planMapCard')) $id('planMapCard').addEventListener('scroll', onMapCardsScroll);
    Array.prototype.forEach.call(document.querySelectorAll('#planMapFilter [data-mfilter]'), function (btn) {
      btn.addEventListener('click', function () {
        ui.planFilter = btn.getAttribute('data-mfilter');
        mapState.selected = '';
        renderPlans();               // 목록 필터도 같이(안에서 refreshPlanMap은 범위를 그대로 둔다)
        refreshPlanMap({ fit: true }); // 필터를 바꿨으니 보이는 핀에 맞춰 범위를 다시 잡는다
      });
    });
    document.addEventListener('keydown', function (e) {
      if (!e || e.key !== 'Escape') return;
      var wrap = $id('planMapWrap');
      if (!wrap || wrap.hidden) return;
      var sheet = $id('editSheet');
      if (sheet && sheet.classList.contains('open')) return; // 수정 창이 위에 있으면 그쪽이 먼저
      if (closePlanMap()) { if (e.preventDefault) e.preventDefault(); }
    });
  }

  /* ================= 이모티콘 (v1.9.25 · v1.9.29 고슴도치 42종) =================
     입력줄의 😊를 누르면 키보드 자리에 이모티콘 판이 열린다(탭: 최근 · 🦔 고슴도치).
     하나를 누르면 입력줄 위에 크게 미리 보이고, 같은 것을 한 번 더 누르거나 미리 보기를 누르면 보낸다.
     쪽지에는 이름(stk: 'h.love')과 예전 앱·알림·검색용 글('[이모티콘] 사랑해')만 담는다 — 그림은 stickers.js가 앱에 든 그림 한 장에서 잘라 그린다.
     v1.9.29: 예전 이모티콘(m.·d.·b.·p.)은 뺐다 — 예전에 보낸 것은 글('[이모티콘] …')로 보인다.
     말풍선 없이 크게(120px) 움직이고, 반응·답장·삭제는 보통 쪽지와 같다. 서버 변경 없음. */
  var STK_RECENT_KEY = 'dory.stkRecent';
  var STK_RECENT_MAX = 12;
  var stk = { open: false, tab: '', sel: '', mounts: [], prev: null, painted: '' };
  function stickersReady() { return !!root.DoryStickers; }
  function stkRecent() {
    var v = [];
    try { v = JSON.parse(root.localStorage.getItem(STK_RECENT_KEY) || '[]'); } catch (e) { v = []; }
    return (Array.isArray(v) ? v : []).filter(function (id) { return typeof id === 'string' && root.DoryStickers && root.DoryStickers.has(id); }).slice(0, STK_RECENT_MAX);
  }
  function stkRemember(id) {
    var v = stkRecent().filter(function (x) { return x !== id; });
    v.unshift(id);
    try { root.localStorage.setItem(STK_RECENT_KEY, JSON.stringify(v.slice(0, STK_RECENT_MAX))); } catch (e) { /* 저장 못 해도 보내기는 된다 */ }
  }
  /* 판의 탭: [{ key, label, ids }] */
  function stkTabs() {
    var all = root.DoryStickers.list().map(function (s) { return s.id; });
    return [
      { key: 'recent', label: '🕘', aria: '최근', ids: stkRecent() },
      { key: 'h', label: '🦔', aria: '고슴도치', ids: all }
    ];
  }
  function stkText(id) { var i = root.DoryStickers && root.DoryStickers.info(id); return i ? i.text : ''; }
  function stkUnmount() { stk.mounts.forEach(function (m) { try { m.destroy(); } catch (e) { /* 무시 */ } }); stk.mounts = []; }
  function stickerPanelOpen() { return !!stk.open; }
  function paintStickerPanel() {
    var box = $id('stkPanel');
    if (!box || !stickersReady()) return;
    stkUnmount();
    var tabs = stkTabs();
    if (!stk.tab) stk.tab = tabs[0].ids.length ? 'recent' : tabs[1].key;
    var cur = tabs.filter(function (t) { return t.key === stk.tab; })[0] || tabs[1];
    // v1.9.30: 같은 탭을 다시 그릴 때는 보던 자리(스크롤)를 지킨다 — 탭을 바꿀 때만 맨 위로
    var oldGrid = box.querySelector ? box.querySelector('.stk-grid') : null;
    var keepTop = (oldGrid && stk.painted === cur.key) ? oldGrid.scrollTop : 0;
    var tabRow = h('div', { className: 'stk-tabs', attrs: { role: 'tablist' } }, tabs.map(function (t) {
      return h('button', {
        className: 'stk-tab' + (t.key === cur.key ? ' on' : ''),
        attrs: { type: 'button', role: 'tab', 'data-stk-tab': t.key, 'aria-selected': t.key === cur.key ? 'true' : 'false', 'aria-label': t.aria || t.label },
        text: t.label,
        on: { click: function () { stk.tab = t.key; paintStickerPanel(); } }
      });
    }));
    var gridKids = cur.ids.map(function (id) {
      var c = h('canvas', { className: 'stk-cell-art', attrs: { 'aria-hidden': 'true' } });
      stk.mounts.push(root.DoryStickers.mount(c, id, { still: true }));
      return h('button', {
        className: 'stk-cell' + (stk.sel === id ? ' sel' : ''),
        attrs: { type: 'button', 'data-stk': id, 'aria-label': stkText(id) + ' 이모티콘' },
        on: { click: function () { pickSticker(id); } }
      }, [c]);
    });
    var body = cur.ids.length ? h('div', { className: 'stk-grid' }, gridKids)
      : h('p', { className: 'stk-empty', text: '최근에 보낸 이모티콘이 여기에 모여요' });
    box.textContent = '';
    box.appendChild(tabRow);
    box.appendChild(body);
    if (keepTop) body.scrollTop = keepTop;
    stk.painted = cur.key;
  }
  function paintStickerPreview() {
    var wrap = $id('stkPreview');
    if (!wrap) return;
    if (stk.prev) { try { stk.prev.destroy(); } catch (e) { /* 무시 */ } stk.prev = null; }
    wrap.textContent = '';
    if (!stk.sel || !stickersReady()) { wrap.hidden = true; return; }
    var c = h('canvas', { className: 'stk-preview-art', attrs: { 'aria-hidden': 'true' } });
    stk.prev = root.DoryStickers.mount(c, stk.sel);
    wrap.appendChild(h('button', {
      className: 'stk-preview-send', attrs: { type: 'button', 'aria-label': stkText(stk.sel) + ' 이모티콘 보내기' },
      on: { click: function () { sendSticker(stk.sel); } }
    }, [c]));
    wrap.appendChild(h('button', {
      className: 'icon-btn stk-preview-close', text: '×', attrs: { type: 'button', 'aria-label': '미리 보기 닫기' },
      on: { click: function () { stk.sel = ''; paintStickerPreview(); stkMarkSel(); } } // v1.9.30: 판은 다시 그리지 않는다(스크롤 그대로)
    }));
    wrap.hidden = false;
  }
  function stkMarkSel() {
    Array.prototype.forEach.call(document.querySelectorAll('#stkPanel .stk-cell'), function (b) {
      b.classList.toggle('sel', !!stk.sel && b.getAttribute('data-stk') === stk.sel);
    });
  }
  function pickSticker(id) {
    if (stk.sel === id) { sendSticker(id); return; }
    stk.sel = id;
    paintStickerPreview();
    stkMarkSel();
  }
  function openStickerPanel() {
    if (!stickersReady()) { toast('이모티콘을 불러오지 못했어요'); return false; }
    if (noteEditOpen()) closeNoteEdit();
    if (notePhotoMenuOpen()) closeNotePhotoMenu();
    var el = $id('noteText');
    if (el && document.activeElement === el && el.blur) el.blur();
    var near = chatAtEnd();
    stk.open = true; stk.sel = '';
    var box = $id('stkPanel'); if (box) box.hidden = false;
    var btn = $id('stkBtn'); if (btn) btn.setAttribute('aria-expanded', 'true');
    if (document.body && document.body.classList) document.body.classList.add('stk-open');
    paintStickerPanel();
    paintStickerPreview();
    if (near) scrollChatToEndNextFrame();
    backOpen('stickers', closeStickerPanel);
    return true;
  }
  function closeStickerPanel(fromBack) {
    if (!stk.open) return false;
    stk.open = false; stk.sel = '';
    stkUnmount();
    paintStickerPreview();
    var box = $id('stkPanel'); if (box) { box.hidden = true; box.textContent = ''; }
    var btn = $id('stkBtn'); if (btn) btn.setAttribute('aria-expanded', 'false');
    if (document.body && document.body.classList) document.body.classList.remove('stk-open');
    if (fromBack !== true) backClosed('stickers');
    return true;
  }
  function toggleStickerPanel() { return stk.open ? (closeStickerPanel(), false) : openStickerPanel(); }
  function sendSticker(id) {
    if (!stickersReady() || !root.DoryStickers.has(id)) return null;
    var data = { author: cfg.user, text: C.stickerNoteText(stkText(id)), stk: id };
    var reply = ui.replyTo;
    if (reply) data.replyTo = reply;
    var item = addNoteOptimistic(data);
    if (reply) { ui.replyTo = null; renderReplyBar(); }
    markChatReadIfVisible({ defer: true, noPush: true });
    rtSendNote(item);
    outboxQueue(item);
    stkRemember(id);
    stk.sel = '';
    paintStickerPreview();
    if (stk.open && stk.tab === 'recent') paintStickerPanel();
    else stkMarkSel();
    scrollChatToEndNextFrame();
    return item;
  }
  /* 말풍선 자리에 들어갈 움직이는 이모티콘(이름을 모르는 예전·새 이모티콘이면 null → 글로 보인다) */
  function stickerBubbleArt(it) {
    if (!it || !it.stk || !stickersReady() || !root.DoryStickers.has(it.stk)) return null;
    var c = h('canvas', { className: 'msg-sticker', attrs: { role: 'img', 'aria-label': (stkText(it.stk) || '이모티콘') + ' 이모티콘' } });
    root.DoryStickers.mount(c, it.stk);
    return c;
  }
  function bindStickers() {
    var btn = $id('stkBtn');
    if (btn) {
      btn.addEventListener('mousedown', function (e) { e.preventDefault(); }); // 누를 때 입력칸 포커스를 빼앗지 않게(키보드 깜빡임 방지)
      btn.addEventListener('click', function () { toggleStickerPanel(); });
    }
    var el = $id('noteText');
    if (el) el.addEventListener('focus', function () { if (stk.open) closeStickerPanel(); });
  }

  /* ================= 렌더링 ================= */
  function renderAll() {
    renderHeader();
    renderNotice(); // v1.8.73: 채팅방 공지
    renderShop();
    renderPlans();
    renderAnn();
    renderNotes();
    renderQaBar(); // v1.9.1: 채팅 탭 '오늘의 질문' 띠
    renderProfiles(); // v1.9.40: 프로필 사진·상태 메시지
    renderGameBtn(); // v1.9.4: 채팅 머리 🎮 버튼의 점
    renderToday(); // v1.9.17: 오늘 탭
    renderSummary();
    renderBadges();
    renderSyncStatus();
    renderPresence(); // v1.8.24: 상대 접속 중 표시
    renderSettingsVersions(); // v1.8.34: 내 버전·상대 버전
    if (ui.galleryOpen) renderGallery(); // v1.8.24: 갤러리를 열어 둔 채 새 사진이 오면 맞춘다
    syncSettingsInputs();
  }

  /* ---- 목록 움직임 (v1.8.76) ----
     할 일·데이트·기념일 목록은 바뀔 때마다 통째로 다시 그린다. 그래서 그리기 전 자리(data-item별)를
     재 두었다가, 다시 그린 뒤에
       - 남은 항목: 예전 자리에서 새 자리로 미끄러지고(FLIP),
       - 새 항목: 살짝 내려오며 나타나고,
       - 사라진 항목(지움·완료로 아래로 감): 예전 자리에 잠깐 남은 그림자가 흐려지며 빠진다.
     움직임 줄이기 설정·화면에 안 보이는 목록·한꺼번에 많이 바뀐 경우(동기화·필터)는 움직이지 않는다. */
  var listAnim = { ready: {}, toggled: '', toggledAt: 0 };
  var LIST_ANIM_MAX = 8;

  function motionOK() {
    try {
      if (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    } catch (e) { /* 무시 */ }
    return true;
  }
  function markToggled(id) { listAnim.toggled = String(id || ''); listAnim.toggledAt = Date.now(); }
  function wasJustToggled(id) { return !!id && listAnim.toggled === String(id) && Date.now() - listAnim.toggledAt < 800; }

  function listSnapshot(box) {
    var snap = { at: {}, nodes: {}, folded: {} };
    if (!box || !box.querySelectorAll || typeof box.getBoundingClientRect !== 'function') return snap;
    var els = box.querySelectorAll('[data-item]');
    for (var i = 0; i < els.length; i++) {
      var id = els[i].getAttribute('data-item');
      if (!id || els[i].classList.contains('list-ghost')) continue;
      var r = els[i].getBoundingClientRect();
      /* v1.8.97: 접혀 있던(숨은) 항목은 자리가 (0,0)으로 재진다. 그 자리에서 미끄러지면
         '완료 N'·'나중에'를 펼칠 때 항목들이 화면 맨 위에서 떨어져 내려온다 → 자리 대신 '접혀 있었음'만 적는다. */
      if (!r.width && !r.height) { snap.folded[id] = true; continue; }
      snap.at[id] = r;
      snap.nodes[id] = els[i];
    }
    return snap;
  }

  function listAnimate(box, snap, key) {
    if (!box || !snap || !box.querySelectorAll) return 0;
    var first = !listAnim.ready[key];
    listAnim.ready[key] = true;
    if (first || !motionOK()) return 0;
    if (box.hidden || box.offsetParent === null) return 0;   // 다른 탭·접힌 목록
    if (typeof box.getBoundingClientRect !== 'function') return 0;
    var els = box.querySelectorAll('[data-item]');
    if (els.length && typeof els[0].animate !== 'function') return 0;
    var seen = {}, enters = [], moves = [], reveals = [];
    for (var i = 0; i < els.length; i++) {
      var id = els[i].getAttribute('data-item');
      seen[id] = true;
      if (snap.at[id]) moves.push(els[i]);
      else if (snap.folded && snap.folded[id]) reveals.push(els[i]); // v1.8.97: 펼쳐서 보이게 된 항목
      else enters.push(els[i]);
    }
    /* v1.8.97: 펼친 항목은 제자리에서 살짝 나타나기만 한다(위에서 떨어지지 않게). 접을 때는 그대로 사라진다. */
    reveals.forEach(function (el) {
      var rr = el.getBoundingClientRect();
      if (!rr.width && !rr.height) return; // 여전히 접혀 있음
      el.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'ease-out' });
    });
    var gone = Object.keys(snap.nodes).filter(function (id) { return !seen[id]; });
    if (enters.length + gone.length > LIST_ANIM_MAX) return 0;
    var count = 0;
    var ease = 'cubic-bezier(.2, .8, .2, 1)';
    /* 완료해서 빠지는 항목이 있으면: 체크가 찍히는 모습을 먼저 보여 주고(약 0.2초) 그 뒤에 나머지가 올라온다 */
    var holdFor = gone.some(function (id) { return wasJustToggled(id); }) ? 200 : 0;
    moves.forEach(function (el) {
      var id = el.getAttribute('data-item');
      var a = snap.at[id], b = el.getBoundingClientRect();
      if (!b.width && !b.height) return; // v1.8.97: 방금 접혀 숨은 항목은 움직이지 않는다
      var dx = a.left - b.left, dy = a.top - b.top;
      if (wasJustToggled(id)) pulseClass(el, 'just-toggled', 600);
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
      el.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }],
        { duration: 280, delay: holdFor, easing: ease, fill: 'backwards' });
      count++;
    });
    enters.forEach(function (el) {
      // v1.8.85: 새 항목은 위에서 톡 떨어져 살짝 튀며 자리 잡는다
      el.animate([{ opacity: 0, transform: 'translateY(-14px) scale(.9)' }, { opacity: 1, transform: 'translateY(2px) scale(1.02)', offset: 0.6 }, { opacity: 1, transform: 'none' }],
        { duration: 420, easing: 'cubic-bezier(.3, 1.3, .5, 1)' });
      count++;
    });
    var boxRect = box.getBoundingClientRect();
    gone.forEach(function (id) {
      var node = snap.nodes[id], r = snap.at[id];
      if (!node || !r || !r.width || typeof node.animate !== 'function') return;
      var toggled = wasJustToggled(id);
      node.classList.add('list-ghost');
      if (toggled) {
        // 완료로 아래(완료됨)로 가는 항목: 체크가 찍히는 모습을 보여 준 뒤 빠진다
        node.classList.add('done', 'just-toggled');
        var chk = node.querySelector && node.querySelector('.check');
        if (chk) chk.setAttribute('aria-pressed', 'true');
      }
      node.setAttribute('aria-hidden', 'true');
      var st = node.style;
      st.position = 'absolute';
      st.left = (r.left - boxRect.left) + 'px';
      st.top = (r.top - boxRect.top) + 'px';
      st.width = r.width + 'px';
      st.height = r.height + 'px';
      st.margin = '0';
      st.pointerEvents = 'none';
      st.zIndex = '1';
      box.appendChild(node);
      var done = false;
      function drop() { if (done) return; done = true; if (node.parentNode) node.parentNode.removeChild(node); }
      var anim = node.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }],
        { duration: toggled ? 200 : 220, delay: toggled ? 220 : 0, easing: 'ease-in', fill: 'forwards' });
      if (anim) anim.onfinish = drop;
      setTimeout(drop, 900);
      count++;
    });
    return count;
  }

  /* 잠깐 클래스를 붙였다 뗀다(체크 튀기기 등 CSS 애니메이션용). */
  function pulseClass(el, cls, ms) {
    if (!el || !el.classList) return;
    el.classList.remove(cls);
    el.classList.add(cls);
    setTimeout(function () { el.classList.remove(cls); }, ms || 600);
  }

  /* ---- v1.8.85: 통통 튀는 움직임 ----
     작은 하트·별 조각이 요소 가운데에서 톡 터진다(할 일·데이트 완료).
     목록이 다시 그려져도 남도록 body에 고정 위치로 붙였다가 0.7초 뒤 지운다. 움직임 줄이기면 하지 않는다. */
  var POP_BITS = ['♥', '✦', '♥', '•', '♥', '✦'];
  function popBurst(el) {
    if (!el || !motionOK() || typeof el.getBoundingClientRect !== 'function' || !document.body) return false;
    var r = el.getBoundingClientRect();
    if (!r.width && !r.height) return false;
    var box = document.createElement('div');
    box.className = 'pop-burst';
    box.setAttribute('aria-hidden', 'true');
    box.style.left = (r.left + r.width / 2) + 'px';
    box.style.top = (r.top + r.height / 2) + 'px';
    document.body.appendChild(box);
    var n = POP_BITS.length;
    for (var i = 0; i < n; i++) {
      var bit = document.createElement('span');
      bit.className = 'pop-bit';
      bit.setAttribute('data-i', String(i % 3));
      bit.textContent = POP_BITS[i];
      box.appendChild(bit);
      var ang = (Math.PI * 2 * i) / n - Math.PI / 2 + (i % 2 ? 0.25 : -0.1);
      var dist = 20 + (i % 3) * 6;
      var x = Math.cos(ang) * dist, y = Math.sin(ang) * dist;
      if (typeof bit.animate === 'function') {
        bit.animate([
          { transform: 'translate(-50%, -50%) scale(.2)', opacity: 0 },
          { transform: 'translate(calc(-50% + ' + (x * 0.7) + 'px), calc(-50% + ' + (y * 0.7) + 'px)) scale(1.15)', opacity: 1, offset: 0.45 },
          { transform: 'translate(calc(-50% + ' + x + 'px), calc(-50% + ' + (y + 6) + 'px)) scale(.6)', opacity: 0 }
        ], { duration: 560, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'forwards' });
      }
    }
    setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 700);
    return true;
  }
  /* 목록에서 그 항목의 체크 동그라미를 찾는다(id를 선택자에 넣지 않고 속성으로 비교). */
  function itemCheckEl(id) {
    var els = document.querySelectorAll ? document.querySelectorAll('[data-item]') : [];
    for (var i = 0; i < els.length; i++) {
      if (els[i].getAttribute('data-item') === String(id) && !els[i].classList.contains('list-ghost')) {
        return (els[i].querySelector && els[i].querySelector('.check')) || els[i];
      }
    }
    return null;
  }
  /* 요소를 통! 하고 튀긴다(Web Animations). 지원하지 않거나 움직임 줄이기면 아무것도 안 한다. */
  function boing(el, frames, ms) {
    if (!el || !motionOK() || typeof el.animate !== 'function') return false;
    try { el.animate(frames, { duration: ms || 420, easing: 'cubic-bezier(.3, 1.5, .5, 1)' }); return true; } catch (e) { return false; }
  }
  var BOING_POP = [{ transform: 'scale(.55)' }, { transform: 'scale(1.22)', offset: 0.55 }, { transform: 'scale(1)' }];
  var BOING_HOP = [{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(-3px) scale(1.05)', offset: 0.4 }, { transform: 'translateY(0) scale(1)' }];

  function setPressed(selector, attr, value) {
    Array.prototype.forEach.call(document.querySelectorAll(selector), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute(attr) === value ? 'true' : 'false');
    });
  }

  /* ================= 상단 요약 배지 순환·흐르는 글자 (v1.8.36) =================
     데이트·기념일 배지는 폭을 고정하고, 아이콘은 왼쪽에 둔 채 글자만 오른쪽→왼쪽으로 흐른다.
     - 글자 전체가 오른쪽에서 들어와 왼쪽 끝에 맞춰 1초 멈추고(시작을 읽을 틈),
       왼쪽 밖으로 완전히 사라지면 곧바로 다음 항목이 나온다(이동 5초 + 정지 1초 = 한 항목 약 6초).
     - 배지 폭에 다 들어가는 글자는 흐르지 않고 왼쪽 끝에 그대로 둔다(시간이 되면 다음 항목으로).
     - 항목이 1개뿐이어도 글자가 배지보다 길면 같은 방식으로 한 바퀴씩 흘려 전체 내용을 볼 수 있다.
     - 배지 안쪽만 바꾼다(renderAll 없음) → 다른 화면·스크롤·입력 상태를 건드리지 않는다.
     - 앱이 가려지면(document.hidden) 모든 타이머를 멈추고, 돌아오면 다시 켠다.
     - 모션 줄이기(prefers-reduced-motion)에서는 흐르지 않고 항목만 조용히 바뀐다.
     시간은 타이머로 맞춘다 — 글자에 넣는 CSS 변수(--sum-enter·--sum-out)와 같은 값을 써서
     화면에서의 이동과 다음 항목 전환이 어긋나지 않는다. */
  var SUM_ROTATE_MS = 5000;   // 오른쪽 입장 + 왼쪽 퇴장 = 전체 이동 시간
  var SUM_HOLD_MS = 1000;     // 왼쪽 끝에서 멈추는 시간
  var SUM_ITEM_MS = SUM_ROTATE_MS + SUM_HOLD_MS; // 항목당 한 바퀴(약 6초)
  var SUM_SECTIONS = ['plans', 'ann'];
  var SUM_PHASES = ['sum-enter', 'sum-hold', 'sum-out'];
  var sumRot = {
    idx: { plans: 0, ann: 0 },
    len: { plans: 0, ann: 0 },
    items: { plans: [], ann: [] },
    timer: { plans: null, ann: null },
    phase: { plans: '', ann: '' },
    on: false
  };

  function sumChipId(sec) { return sec === 'ann' ? 'sumAnn' : 'sumPlans'; }

  function sumTextEl(sec) {
    var el = $id(sumChipId(sec));
    return el && el.querySelector ? el.querySelector('.sum-text') : null;
  }

  /* 그려진 폭(px). 잴 수 없는 환경(테스트 스텁 등)에서는 0 → 흐르지 않음 */
  function sumWidth(node) {
    if (!node) return 0;
    try {
      if (typeof node.getBoundingClientRect === 'function') {
        var r = node.getBoundingClientRect();
        if (r && isFinite(r.width) && r.width > 0) return r.width;
      }
    } catch (e) { /* 무시 */ }
    var w = Number(node.clientWidth);
    return isFinite(w) && w > 0 ? w : 0;
  }

  /* 지금 배지의 흐름 계획(짧으면 scroll:false → 왼쪽 고정) */
  function sumPlanOf(sec) {
    var el = $id(sumChipId(sec));
    var view = el && el.querySelector ? el.querySelector('.sum-view') : null;
    var text = el && el.querySelector ? el.querySelector('.sum-text') : null;
    return C.sumMarqueePlan(sumWidth(view), sumWidth(text), { move: SUM_ROTATE_MS, hold: SUM_HOLD_MS });
  }

  function sumPrefersReducedMotion() {
    try {
      return typeof matchMedia === 'function' && !!matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) { return false; }
  }

  function sumSyncOn() {
    sumRot.on = sumRot.timer.plans !== null || sumRot.timer.ann !== null;
    return sumRot.on;
  }

  function sumClearTimer(sec) {
    if (sumRot.timer[sec] !== null) {
      clearTimeout(sumRot.timer[sec]);
      sumRot.timer[sec] = null;
    }
    return sumSyncOn();
  }

  /* 한 박자 뒤에 할 일 — 이전 박자를 지우고 새로 건다(박자가 겹치지 않는다) */
  function sumAfter(sec, ms, fn) {
    sumClearTimer(sec);
    var wait = Math.round(Number(ms));
    if (!isFinite(wait) || wait < 0) wait = 0;
    sumRot.timer[sec] = setTimeout(function () {
      sumRot.timer[sec] = null;
      fn();
      sumSyncOn();
    }, wait);
    return sumSyncOn();
  }

  /* 흐름 단계(enter → hold → out)를 .sum-text의 클래스로 바꾼다.
     단계가 바뀌면 CSS 애니메이션이 새로 시작된다(같은 단계를 다시 켤 때도 클래스를 뺐다 넣어 확실히). */
  function sumSetPhase(sec, phase) {
    var text = sumTextEl(sec);
    sumRot.phase[sec] = phase || '';
    if (!text || !text.classList) return false;
    SUM_PHASES.forEach(function (c) { text.classList.remove(c); });
    if (phase) text.classList.add(phase);
    return true;
  }

  function sumCycleNeeded() {
    if (sumRot.len.plans > 1 || sumRot.len.ann > 1) return true;
    // 항목이 1개여도 배지보다 길면 한 바퀴씩 흘려 끝까지 보여 준다.
    return (sumRot.len.plans === 1 && sumPlanOf('plans').scroll) ||
      (sumRot.len.ann === 1 && sumPlanOf('ann').scroll);
  }

  function sumCycleStop() {
    SUM_SECTIONS.forEach(function (sec) {
      sumClearTimer(sec);
      sumSetPhase(sec, '');
    });
    sumRot.on = false;
    return false;
  }

  /* 배지 하나의 한 바퀴: ① 오른쪽에서 들어와 ② 왼쪽 끝에서 1초 ③ 왼쪽 밖으로 → ④ 다음 항목 */
  function sumStartCycle(sec) {
    sumClearTimer(sec);
    sumSetPhase(sec, '');
    var len = sumRot.len[sec] || 0;
    var el = $id(sumChipId(sec));
    if (!len || !el || el.hidden) return false;
    if (!documentIsVisible()) return false;
    var plan = sumPlanOf(sec);
    if (!plan.scroll || sumPrefersReducedMotion()) {
      // 다 들어가는 글자·모션 줄이기: 왼쪽 끝에 두고, 한 항목 시간이 지나면 다음으로
      sumRot.timer[sec] = setTimeout(function () {
        sumRot.timer[sec] = null;
        sumAdvance(sec);
      }, plan.total);
      return sumSyncOn();
    }
    var text = sumTextEl(sec);
    if (text && text.style && text.style.setProperty) {
      text.style.setProperty('--sum-enter', plan.enter + 'ms');
      text.style.setProperty('--sum-out', plan.out + 'ms');
    }
    if (el.style && el.style.setProperty) el.style.setProperty('--sum-gap', plan.gap + 'px');
    sumSetPhase(sec, 'sum-enter');
    sumAfter(sec, plan.enter, function () {
      sumSetPhase(sec, 'sum-hold');
      sumAfter(sec, plan.hold, function () {
        sumSetPhase(sec, 'sum-out');
        sumAfter(sec, plan.out, function () { sumAdvance(sec); });
      });
    });
    return true;
  }

  /* 한 바퀴가 끝났다 → 다음 항목을 그리고 그 배지의 흐름을 다시 시작한다(1개면 같은 항목을 다시 흘린다). */
  function sumAdvance(sec) {
    var len = sumRot.len[sec] || 0;
    if (!len) { sumClearTimer(sec); sumSetPhase(sec, ''); return false; }
    if (len > 1) sumRot.idx[sec] = (sumRot.idx[sec] + 1) % len;
    sumPaintChip(sec);
    sumStartCycle(sec);
    return sumSyncOn();
  }

  /* 목록·화면 상태가 바뀐 뒤 순환 상태를 맞춘다(이미 돌고 있는 배지는 주기를 끊지 않는다). */
  function sumCycleSync() {
    if (!documentIsVisible()) return sumCycleStop();
    SUM_SECTIONS.forEach(function (sec) {
      var len = sumRot.len[sec] || 0;
      if (!len) { sumClearTimer(sec); return; }
      if (len === 1 && !sumPlanOf(sec).scroll) {
        // 1개이고 다 들어가는 글자 → 흐를 것도, 넘길 항목도 없다
        sumClearTimer(sec);
        sumSetPhase(sec, '');
        return;
      }
      if (sumRot.timer[sec] === null) sumStartCycle(sec);
    });
    return sumSyncOn();
  }

  /* 점검·강제 전환용: 두 배지를 한 항목씩 넘긴다. */
  function sumCycleTick() {
    SUM_SECTIONS.forEach(function (sec) {
      var len = sumRot.len[sec] || 0;
      if (len > 1) sumRot.idx[sec] = (sumRot.idx[sec] + 1) % len;
      var drawn = sumPaintChip(sec);
      if (drawn || len > 1 || (len === 1 && sumPlanOf(sec).scroll)) sumStartCycle(sec);
      else sumClearTimer(sec);
    });
    return sumSyncOn();
  }

  /* 배지 하나를 지금 차례(idx)의 항목으로 다시 그린다(다른 화면은 건드리지 않는다). */
  function sumPaintChip(sec) {
    var el = $id(sumChipId(sec));
    if (!el) return false;
    var items = sumRot.items[sec] || [];
    var len = sumRot.len[sec] || 0;
    if (!len) {
      el.hidden = true;
      el.removeAttribute('data-sum-key');
      sumClearTimer(sec);
      return false;
    }
    // v1.8.83: 아이콘 이름(예전엔 이모지를 넘겨 순환 뒤 아이콘 자리가 빈칸이 됐다)
    return paintSummaryChip(el, sec === 'ann' ? 'ann' : 'plans', sumIconName(sec), items[sumRot.idx[sec] % len]);
  }
  /* 데이트·기념일 배지 아이콘 이름 — 처음 그릴 때(renderSummary)와 순환할 때(sumPaintChip)가 같은 값을 쓴다. */
  function sumIconName(sec) {
    return sec === 'ann' ? 'party-popper' : 'calendar-heart';
  }

  function paintRotatingChips() {
    SUM_SECTIONS.forEach(sumPaintChip);
    sumCycleSync();
  }

  /* 배지 하나를 아이콘 + .sum-view > .sum-text 구조로 그린다.
     - 아이콘은 왼쪽에 고정되고 .sum-text만 흐른다(.sum-view가 넘치는 부분을 자른다).
     - 같은 항목이면 DOM을 그대로 둔다(깜빡임 없음). */
  function paintSummaryChip(el, sec, icon, item) {
    if (!el) return false;
    if (!item) {
      el.hidden = true;
      el.removeAttribute('data-sum-key');
      return false;
    }
    var key = sec + '|' + (item.id || '') + '|' + (item.title || '') + '|' + (item.label || '');
    var wasShown = !el.hidden && !!el.getAttribute('data-sum-key');
    el.hidden = false;
    if (el.getAttribute('data-sum-key') === key) return false; // 같은 항목 → 그대로
    el.setAttribute('data-sum-key', key);
    if (wasShown) setTimeout(function () { boing(el.querySelector && el.querySelector('.sum-icon'), BOING_POP, 480); }, 0); // v1.8.85: 다음 항목이면 아이콘이 통
    el.textContent = '';
    var ic = document.createElement('span');
    ic.className = 'sum-icon';
    ic.setAttribute('aria-hidden', 'true');
    ic.appendChild(iconSvg(icon)); // v1.8.76: 이모지 대신 아이콘 이름
    el.appendChild(ic);
    var view = document.createElement('span');
    view.className = 'sum-view';
    var tx = document.createElement('span');
    tx.className = 'sum-text';
    // v1.8.61: 날짜 미정 데이트는 제목만 보여 준다(예전: '보라시골 날짜 미정').
    tx.textContent = (item.title || '') + (item.label && !item.undated ? ' ' + item.label : '');
    view.appendChild(tx);
    el.appendChild(view);
    return true;
  }

  /* 상단 1줄 요약 배너: 누르면 그 화면으로 이동한다. (v1.8.36: 글자가 흐르고 한 바퀴마다 다음 항목) */
  function renderSummary() {
    var bar = $id('summaryBanner');
    if (!bar) return;
    var s = C.summaryLists(board, { today: C.todayKey(), user: cfg.user });
    var counts = C.tabCounts(board, C.todayKey(), { user: cfg.user, notesSeenAt: currentNotesSeen() });
    var parts = 0;

    var planList = s.plans || [];
    var annList = s.anns || [];
    sumRot.items.plans = planList;
    sumRot.items.ann = annList;
    sumRot.len.plans = planList.length;
    sumRot.len.ann = annList.length;
    sumRot.idx.plans = planList.length ? sumRot.idx.plans % planList.length : 0;
    sumRot.idx.ann = annList.length ? sumRot.idx.ann % annList.length : 0;

    // v1.9.7: 할 일 배지는 뺐다(할 일 수는 아래 탭 배지에 있음). 머리줄 오른쪽은 도트 캐릭터 자리.

    var planDrawn = false;
    var plan = $id('sumPlans');
    if (plan) {
      if (planList.length) {
        planDrawn = paintSummaryChip(plan, 'plans', sumIconName('plans'), planList[sumRot.idx.plans]);
        parts++;
      } else if (counts.plans > 0) {
        // 이미 지난 계획만 있으면 개수로만 알린다(날짜 미정 데이트는 위에서 순환에 들어간다).
        plan.removeAttribute('data-sum-key');
        plan.textContent = '';
        plan.appendChild(iconSvg(sumIconName('plans'), 'sum-icon'));
        plan.appendChild(document.createTextNode('계획 ' + counts.plans + '개'));
        plan.hidden = false;
        parts++;
      } else {
        plan.hidden = true;
        plan.removeAttribute('data-sum-key');
      }
      plan.setAttribute('aria-label', '데이트 화면 열기');
    }

    var annDrawn = false;
    var ann = $id('sumAnn');
    if (ann) {
      if (annList.length) {
        annDrawn = paintSummaryChip(ann, 'ann', sumIconName('ann'), annList[sumRot.idx.ann]);
        parts++;
      } else {
        ann.hidden = true;
        ann.removeAttribute('data-sum-key');
      }
      ann.setAttribute('aria-label', '기념일 화면 열기');
    }

    bar.hidden = parts === 0;
    // 내용이 바뀐 배지는 흐름을 처음부터 다시 시작하고, 나머지는 돌던 박자를 이어 간다.
    if (planDrawn) sumStartCycle('plans');
    if (annDrawn) sumStartCycle('ann');
    sumCycleSync();
  }

  function notesSeenAt() {
    return Number(readLS(LS_NOTES_SEEN)) || 0;
  }
  function markNotesSeen() {
    writeLS(LS_NOTES_SEEN, String(Date.now()));
  }

  function setBadge(id, n, kind) {
    var el = $id(id);
    if (!el) return;
    if (kind) el.setAttribute('data-kind', kind); else el.removeAttribute('data-kind');
    var count = Number(n) || 0;
    if (count <= 0) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = count > 99 ? '99+' : String(count);
  }

  /* ---- v1.9.39: 할 일·데이트·기념일 탭의 빨간 점 = 상대가 새로 넣거나 바꾼 것 ----
     예전에는 '남은 것이 하나라도 있으면' 점을 켜서 늘 켜져 있었다(진짜 새 소식이 묻힘).
     이제 상대 쪽에서 들어온 보드(동기화·실시간 항목)를 내 보드에 합칠 때, 그 때문에 새로 생기거나 바뀐
     항목만 탭별로 적어 두고(이 폰에만, LS_TAB_NEWS) 그 탭을 보면 지운다. 내가 이 폰에서 바꾼 것은
     합치기를 거치지 않으므로 점이 켜지지 않는다. 처음 받는 보드(그 구간이 비어 있던 경우)는 소식으로 치지 않는다. */
  var LS_TAB_NEWS = 'couple-board:tab-news:v1';
  var NEWS_SECS = { shopping: 'shopping', plans: 'plans', anniversaries: 'ann' };
  function tabNews() {
    var o = null;
    try { o = JSON.parse(readLS(LS_TAB_NEWS) || '{}'); } catch (e) { o = null; }
    if (!o || typeof o !== 'object') o = {};
    Object.keys(NEWS_SECS).forEach(function (k) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; });
    return o;
  }
  function saveTabNews(o) { try { writeLS(LS_TAB_NEWS, JSON.stringify(o)); } catch (e) { /* 저장 못 하면 점만 못 남긴다 */ } }
  /* 합치기 전 세 구간(old)과 합친 뒤 보드를 비교해 상대 소식을 적는다. */
  function notePeerNews(old) {
    if (!old) return 0;
    var news = tabNews(), n = 0;
    Object.keys(NEWS_SECS).forEach(function (sec) {
      var before = visible(old[sec] || []);
      if (!before.length) return;                                // 처음 받는 구간
      if (ui.tab === NEWS_SECS[sec] && chatOnScreen()) return;  // 지금 보고 있는 탭 = 바로 봄
      var map = {};
      before.forEach(function (x) { map[x.id] = Number(x.updatedAt) || 0; });
      visible(board[sec] || []).forEach(function (x) {
        var t = Number(x.updatedAt) || 0;
        if (!(x.id in map) || t > map[x.id]) { news[sec][x.id] = t; n++; }
      });
    });
    if (n) saveTabNews(news);
    return n;
  }
  function peerNewsCount(sec, news) {
    var m = (news || tabNews())[sec] || {}, ids = Object.keys(m);
    if (!ids.length) return 0;
    var live = {};
    visible(board[sec] || []).forEach(function (x) { live[x.id] = true; });
    return ids.filter(function (id) { return live[id]; }).length;
  }
  function seeTabNews(tab) {
    var sec = null;
    Object.keys(NEWS_SECS).forEach(function (k) { if (NEWS_SECS[k] === tab) sec = k; });
    if (!sec) return false;
    var news = tabNews();
    if (!Object.keys(news[sec]).length) return false;
    news[sec] = {};
    saveTabNews(news);
    return true;
  }
  /* 병합 전 모습을 id → updatedAt으로 떠 둔다(병합이 항목을 제자리에서 바꿔도 비교되게) */
  function peerSecs() {
    var o = {};
    Object.keys(NEWS_SECS).forEach(function (sec) {
      o[sec] = visible(board[sec] || []).map(function (x) { return { id: x.id, updatedAt: x.updatedAt }; });
    });
    return o;
  }

  function renderBadges() {
    var c = C.tabCounts(board, C.todayKey(), { user: cfg.user, notesSeenAt: currentNotesSeen() });
    /* v1.8.76: 숫자는 읽지 않은 채팅에만 — 할 일·데이트·기념일은 작은 점으로(개수는 상단 칩에 있다).
       v1.9.39: 점은 상대가 새로 넣거나 바꾼 것이 있을 때만(위 notePeerNews). 보고 있는 탭은 바로 지운다. */
    if (chatOnScreen()) seeTabNews(ui.tab);
    var news = tabNews();
    setBadge('tabBadgeShopping', peerNewsCount('shopping', news), 'dot');
    setBadge('tabBadgePlans', peerNewsCount('plans', news), 'dot');
    setBadge('tabBadgeAnn', peerNewsCount('anniversaries', news), 'dot');
    setBadge('tabBadgeNotes', c.notes);
    navWatchUnread(c.notes); // v1.8.96
  }

  /* 쪽지 탭을 보고 있는 동안에는 새 쪽지 배지를 달지 않는다(보는 순간 = 읽음). */
  function currentNotesSeen() {
    if (ui.tab === 'notes') { markNotesSeen(); return Date.now(); }
    return notesSeenAt();
  }

  /* 화면이 실제로 보이는지(다른 앱으로 가려졌거나 화면이 꺼져 있으면 false) */
  function chatOnScreen() {
    if (typeof document === 'undefined' || !document) return false;
    if (document.visibilityState && document.visibilityState !== 'visible') return false;
    return document.hidden !== true;
  }

  /* v1.8.12: 쪽지를 보고 있으면 = 읽음.
     사용자별 읽음 시각(chatRead)을 보드에 남겨 상대 기기에서 내 쪽지의 '1'이 사라지게 한다.
     - 쪽지 탭이 아니거나 화면이 가려져 있으면 읽음으로 치지 않는다.
     - 시각은 '가장 최근 쪽지의 작성 시각'에 맞춘다. 두 폰의 시계가 조금 어긋나도
       상대 화면에 보이는 내 쪽지의 시각과 똑같은 값이라 '1'이 확실히 사라진다.
     - 앞으로만 간다(이미 더 늦은 값이면 건드리지 않아 푸시가 되풀이되지 않는다). */
  function markChatReadIfVisible(opts) {
    if (ui.tab !== 'notes' || !chatOnScreen()) return false;
    var latest = C.latestNoteTs(board.notes);
    if (!latest) return false;
    var prev = C.chatReadAt(board, cfg.user);
    if (latest <= prev) return false;
    board.chatRead = C.nextChatRead(board.chatRead, cfg.user, latest);
    // v1.8.32: 받은 쪽지를 화면에 붙이는 길에서는 저장을 다음 차례로 미룬다(표시가 먼저).
    if (opts && opts.defer) saveDataSoon(); else saveData();
    /* v1.8.37: 읽음을 상대 폰에 바로 알린다.
       예전에는 이 값을 폰에만 적어, 상대 화면의 '1'은 상대가 5초 확인(폴링)·서버 저장을
       거쳐 보드를 다시 받아야 사라졌습니다. 이제 WebSocket으로 { user, at }만 즉시 보내
       상대가 그 자리에서 '1'을 지웁니다(보드 내용은 싣지 않는다). */
    rtSendRead(latest);
    /* v1.8.37: 읽음 시각은 서버에도 남긴다(상대가 앱을 닫아 두었어도 다음에 열 때 반영).
       방금 쪽지를 보낸 길(submitNote)은 그 쪽지의 저장이 이 값을 함께 올리므로 건너뛴다. */
    if (!(opts && opts.noPush) && syncConfigured()) {
      sync.readPending = true;
      schedulePush();
    }
    renderBadges();
    return true;
  }

  function renderHeader() {
    var btns = document.querySelectorAll('[data-user]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', btns[i].getAttribute('data-user') === cfg.user ? 'true' : 'false');
    }
    // 설정의 현재 사용자 안내: 직접 골랐는지, 기기로 자동 골랐는지
    var hint = $id('userHint');
    if (hint) {
      hint.textContent = cfg.userManual
        ? '직접 선택함'
        : '기기로 자동 선택';
    }
    var note = $id('noteText');
    if (note) note.setAttribute('aria-label', OTHER[cfg.user] + ' 님에게 보낼 메시지');
  }

  function emptyBox(title, desc) {
    return h('div', { className: 'empty' }, [h('strong', { text: title }), desc]);
  }

  /* --- 할 일 --- */
  /* v1.8.89: '둘 다' 할 일의 완료 시각(오늘이면 시:분, 아니면 월/일 시:분) */
  function fmtDoneAt(t) {
    if (!t) return '';
    var d = new Date(t);
    var today = C.todayKey() === C.todayKey(t);
    return (today ? '' : (d.getMonth() + 1) + '/' + d.getDate() + ' ') + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  /* '둘 다' 할 일의 사람별 완료 칩: ✅ 모고도리 20:05 · 도리 아직 (아무도 안 했으면 없음) */
  function bothChips(it) {
    var prog = C.bothProgress(it);
    if (!prog.some(function (p) { return p.d; })) return [];
    return prog.map(function (p) {
      return p.d
        ? h('span', { className: 'chip both-done', attrs: { 'data-both': p.user } }, ['✅ ' + p.user + (p.t ? ' ' + fmtDoneAt(p.t) : '')])
        : h('span', { className: 'chip both-wait', attrs: { 'data-both': p.user }, text: p.user + ' 아직' });
    });
  }

  /* v1.8.92: 담당자는 칩 대신 체크 동그라미 색으로(모고도리 파랑 · 도리 분홍 · 둘 다 보라 겹테 · 아무나 회색) */
  function ownerClass(owner) {
    return owner === '모고도리' ? 'own-m' : owner === '도리' ? 'own-d' : owner === C.BOTH ? 'own-b' : 'own-any';
  }

  /* v1.9.49: 줄(타일)의 빈 곳·글을 눌러도 ⋯ 처럼 수정 창이 열린다. 안의 버튼(체크·사진·지도)은 제 일을 한다. */
  function tapToEdit(el, sec, id) {
    el.classList.add('tap-edit');
    el.addEventListener('click', function (e) {
      var t = e && e.target;
      if (t && t.closest && t.closest('button, a')) return;
      openEdit(sec, id);
    });
    return el;
  }

  function shopCard(it) {
    var mine = C.doneFor(it, cfg.user); // v1.8.89: 내 기준 완료
    var check = h('button', {
      className: 'check',
      text: '✓',
      attrs: { type: 'button', role: 'button', 'aria-pressed': mine ? 'true' : 'false',
        'aria-label': (it.name || '항목') + ' 체크' + (it.owner === '아무나' ? '' : ' (담당 ' + it.owner + ')') },
      on: { click: function () { toggleShopping(it.id); } }
    });
    // v1.8.92: 한 줄 아래 작은 글자 — 반복 · 받는 사람(모두가 아닐 때) · '둘 다' 진행 · 메모
    var subBits = [
      it.repeat ? h('span', { className: 'sub-repeat' }, [iconSvg('repeat'), C.formatRepeatLabel(it.repeat)]) : null,
      it.remindAt && !mine && it.remindTo && it.remindTo !== '모두' ? h('span', { className: 'sub-to', text: '🔔 ' + it.remindTo }) : null
    ].concat(bothChips(it), [
      it.memo ? h('span', { className: 'memo' }, linkifyText(it.memo)) : null // v1.9.50: 링크는 누를 수 있게
    ]).filter(Boolean);
    var meta = subBits.length ? h('div', { className: 'meta' }, subBits) : null;
    var dueTxt = mine ? null : C.todoDueText(it, C.todayKey());
    var grp = mine ? '' : C.todoGroup(it, C.todayKey());
    var due = dueTxt ? h('div', {
      className: 'due' + (grp === 'over' ? ' over' : grp === 'today' ? ' today' : ''),
      attrs: { 'aria-label': (it.remindAt ? '알림 ' : '') + dueTxt.day + (dueTxt.time ? ' ' + dueTxt.time : '') + (it.remindAt ? ' · ' + (it.remindTo || '모두') : '') }
    }, [
      grp === 'today' && dueTxt.time ? null : h('span', { text: dueTxt.day }),
      dueTxt.time ? h('span', { text: dueTxt.time }) : null
    ]) : null;
    var more = h('button', {
      className: 'icon-btn more',
      attrs: { type: 'button', 'aria-label': (it.name || '항목') + ' 수정·삭제' },
      on: { click: function () { openEdit('shopping', it.id); } }
    }, [iconSvg('ellipsis')]);
    return tapToEdit(h('div', { className: 'item todo-row ' + ownerClass(it.owner) + (mine ? ' done' : ''), attrs: { 'data-item': it.id } }, [
      check,
      photoThumb(it.photo, it.name),
      h('div', { className: 'grow' }, [h('div', { className: 'title', text: it.name }), meta]),
      due,
      more
    ]), 'shopping', it.id);
  }

  var TODO_GROUP_LABEL = { over: '⚠️ 지났어요', today: '📌 오늘', soon: '🗓 다가오는 7일', any: '📝 언제든', later: '⏳ 나중에' };

  /* v1.8.92: 묶음 하나(머리 + 줄). '나중에'는 접어 두고 첫 항목 이름만 미리 보여 준다. */
  function todoGroupBox(g, items) {
    var fold = g === 'later';
    var open = !fold || !!ui.todoLaterOpen;
    var head;
    if (fold) {
      var first = items[0], ft = C.todoDueText(first, C.todayKey());
      head = h('button', {
        className: 'todo-gh fold',
        attrs: { type: 'button', id: 'todoLaterToggle', 'aria-expanded': open ? 'true' : 'false' },
        on: { click: function () { ui.todoLaterOpen = !ui.todoLaterOpen; renderShop(); } }
      }, [
        h('span', { className: 'gl', text: TODO_GROUP_LABEL[g] + ' ' + items.length }),
        h('span', { className: 'gp', text: open ? '' : (first.name || '') + (ft ? ' ' + ft.day : '') + (items.length > 1 ? ' 외' : '') }),
        h('span', { className: 'ga', text: open ? '▴' : '▾' })
      ]);
    } else {
      head = h('div', { className: 'todo-gh' }, [
        h('span', { className: 'gl', text: TODO_GROUP_LABEL[g] }),
        h('span', { className: 'gn', text: String(items.length) })
      ]);
    }
    var body = h('div', { className: 'todo-gb' }, items.map(shopCard));
    body.hidden = !open;
    return h('section', { className: 'todo-group g-' + g, attrs: { 'data-group': g, 'aria-label': TODO_GROUP_LABEL[g].replace(/^\S+\s/, '') } }, [head, body]);
  }

  function renderShop() {
    var box = $id('shopList');
    if (!box) return;
    var items = visible(board.shopping);
    // v1.8.89: 내 기준으로 나눈다 — 내가 끝낸 '둘 다' 할 일은 상대가 아직이어도 내 완료 목록에 있다.
    var open = items.filter(function (x) { return !C.doneFor(x, cfg.user); });
    var done = items.filter(function (x) { return C.doneFor(x, cfg.user); });
    open.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    done.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    var shown = C.filterShopping(open, ui.shopFilter, cfg.user);
    var doneBoxEl = $id('shopDoneList');
    var snapOpen = listSnapshot(box), snapDone = listSnapshot(doneBoxEl); // v1.8.76

    clear(box);
    var count = $id('shopCount');
    if (count) count.textContent = open.length ? open.length + '개 남음' : (items.length ? '다 했어요 🎉' : '');

    if (!open.length) {
      box.appendChild(emptyBox('할 일이 없어요', items.length ? '완료한 것은 아래 접힌 곳에 있어요.' : '위에 첫 할 일을 추가해 보세요.'));
    } else if (!shown.length) {
      box.appendChild(emptyBox('이 필터에 맞는 항목이 없어요', '‘전체’로 바꾸면 다른 항목도 보여요.'));
    } else {
      // v1.8.92: 언제 할지로 묶는다 — 지났어요 · 오늘 · 다가오는 7일 · 언제든 · 나중에(접힘)
      var groups = C.groupTodos(shown, C.todayKey());
      C.TODO_GROUPS.forEach(function (g) {
        if (groups[g].length) box.appendChild(todoGroupBox(g, groups[g]));
      });
    }
    var legend = $id('ownerLegend');
    if (legend) legend.hidden = !shown.length;

    // 필터 칩 상태
    setPressed('#shopFilter [data-filter]', 'data-filter', ui.shopFilter);

    // 완료한 것: 접힌 영역에 모아 두고 ‘완료한 것 비우기’도 여기에
    var doneBox = $id('shopDoneList');
    if (doneBox) {
      clear(doneBox);
      done.forEach(function (it) { doneBox.appendChild(shopCard(it)); });
    }
    var wrap = $id('shopDoneWrap');
    var toggle = $id('shopDoneToggle');
    var clearRow = $id('shopClearRow');
    var openDone = ui.doneOpen && done.length > 0;
    if (wrap) wrap.hidden = done.length === 0;
    if (toggle) {
      toggle.setAttribute('aria-expanded', openDone ? 'true' : 'false');
      toggle.textContent = '✓ 완료 ' + done.length + ' ' + (openDone ? '▴' : '▾');
    }
    if (doneBox) doneBox.hidden = !openDone;
    if (clearRow) clearRow.hidden = done.length === 0;
    listAnimate(box, snapOpen, 'shop');        // v1.8.76
    listAnimate(doneBox, snapDone, 'shopDone');
  }

  function toggleShopping(id) {
    var it = findItem('shopping', id);
    if (!it) return;
    var wasDone = !!it.done;
    var nowT = Date.now();
    var mineDone;
    if (it.owner === C.BOTH) {
      // v1.8.89: '둘 다' 할 일은 내 완료만 뒤집는다. 두 사람이 모두 끝내야 전체 완료(done).
      var r = C.toggleDoneBy(it, cfg.user, nowT);
      it.doneBy = r.doneBy;
      it.done = r.done;
      mineDone = r.mine;
    } else {
      it.done = !it.done;
      mineDone = it.done;
    }
    it.updatedAt = nowT;
    markToggled(id); // v1.8.76: 체크 움직임
    if (mineDone) popBurst(itemCheckEl(id)); // v1.8.85: 완료하면 하트가 톡
    if (mineDone) coupleReact('done', cfg.user); // v1.9.6: 도트 캐릭터 폴짝
    // v1.8.22: 반복 항목을 완료하면 같은 내용의 다음 회차를 미완료로 만든다.
    // v1.8.86: 한 반복 할 일은 미완료 1개·완료 1개만 남긴다. 완료를 취소하면 만들었던 다음 회차를 거둬들인다.
    var next = null;
    if (it.repeat && !wasDone && it.done) next = repeatOnDone(it, it.updatedAt);
    else if (it.repeat && wasDone && !it.done) repeatOnUndo(it, it.updatedAt);
    // v1.9.49: 무엇이 됐는지 알리고, 잘못 눌렀으면 바로 되돌린다(그사이 상대가 풀었거나 지웠으면 그대로 둔다)
    if (mineDone) {
      var nextKey = next ? C.nextRepeatDate(it.repeat, C.todayKey(nowT)) : '';
      toast(it.owner === C.BOTH && !it.done ? '✅ 내 몫 완료 · ' + OTHER[cfg.user] + '님은 아직이에요'
        : nextKey ? '🔁 ' + C.formatRepeatLabel(it.repeat) + ' · 다음 회차 ' + C.formatDateKo(nextKey) : '✅ 완료했어요', function () {
        var x = findItem('shopping', id);
        if (x && !x.deleted && C.doneFor(x, cfg.user)) toggleShopping(id);
      });
    }
    commit();
  }

  /* 지워지지 않은 항목이 있는지 */
  function hasLiveItem(sec, id) {
    var arr = board[sec] || [];
    for (var i = 0; i < arr.length; i++) {
      if (arr[i].id === id && !arr[i].deleted) return true;
    }
    return false;
  }

  /* 반복 항목의 다음 회차 만들기(v1.8.22).
     이미 그 회차가 목록에 있으면(두 기기가 동시에 완료·체크 풀었다 다시 체크) 새로 만들지 않는다.
     다음 회차 id는 부모 id와 날짜로 고정되므로 같은 회차가 두 개 생기지 않는다. */
  function spawnRepeatNext(it, now) {
    if (!it || !it.repeat) return null;
    var child = C.spawnNextRepeatTodo(it, now);
    if (!child) return null;
    if (hasLiveItem('shopping', child.id)) return null;
    // v1.8.86: 완료→취소→완료처럼 같은 id의 회차를 다시 만들 때는 지운 흔적(같은 id)을 되살린다(같은 id 두 개 방지).
    var old = findItem('shopping', child.id);
    if (old) {
      Object.keys(old).forEach(function (k) { if (!Object.prototype.hasOwnProperty.call(child, k)) delete old[k]; });
      Object.keys(child).forEach(function (k) { old[k] = child[k]; });
      child = old;
    } else {
      board.shopping.push(child);
    }
    it.repeatSpawned = true;
    it.repeatChild = child.id;
    return child;
  }

  /* v1.8.86: 같은 반복 묶음의 다른 항목(지운 것 제외) */
  function repeatSiblings(it) {
    return visible(board.shopping).filter(function (x) { return x !== it && x.id !== it.id && C.sameRepeatSeries(x, it); });
  }
  /* 반복 할 일을 완료했을 때:
     - 아직 안 한 회차가 이미 있으면 새로 만들지 않는다(완료를 여러 번 해도 미완료는 1개).
     - 완료 목록에는 이 반복의 가장 최근 완료 하나만 남기고 예전 완료는 지운다. */
  function repeatOnDone(it, now) {
    var sibs = repeatSiblings(it);
    var keepOpen = null;
    sibs.forEach(function (x) { if (!x.done && !keepOpen) keepOpen = x; });
    var child = keepOpen ? null : spawnRepeatNext(it, now);
    sibs.forEach(function (x) {
      // 예전 완료와, 예전 버전이 만든 미완료 중복(남길 하나 말고)을 지운다
      if (x === child || x === keepOpen) return;
      x.deleted = true;
      x.updatedAt = now;
    });
    return child;
  }
  /* 반복 할 일의 완료를 취소했을 때: 다시 이 항목이 '해야 할 회차'가 되므로
     같은 반복의 다른 미완료 회차(이 완료로 만들어진 다음 회차, 예전 버전이 만든 중복)를 거둬들인다. */
  function repeatOnUndo(it, now) {
    var n = 0;
    repeatSiblings(it).forEach(function (x) {
      if (!x.done) { x.deleted = true; x.updatedAt = now; n++; }
    });
    delete it.repeatChild;
    return n;
  }

  function clearCompletedShopping() {
    var done = visible(board.shopping).filter(function (x) { return x.done; });
    if (!done.length) {
      // v1.8.89: 내 몫만 끝낸 '둘 다' 할 일은 상대가 아직 해야 하므로 비우지 않는다.
      if (visible(board.shopping).some(function (x) { return C.doneFor(x, cfg.user); })) toast(OTHER[cfg.user] + '님이 아직 안 끝낸 할 일은 남겨 둬요');
      return;
    }
    showConfirm({
      icon: '🧹',
      danger: true,
      title: '완료한 ' + done.length + '개' + josa('개') + ' 지울까요?',
      message: '완료 표시된 항목' + josa('항목') + ' 목록에서 지워요. 되돌릴 수 없어요.',
      confirmText: '지우기'
    }).then(function (ok) {
      if (!ok) return;
      // 확인을 기다리는 동안 동기화·다른 기기 때문에 보드가 새 객체로 바뀔 수 있다.
      // 고른 배열(done) 대신 지금 보드에서 완료된 항목을 다시 모아 지운다.
      var now = Date.now();
      var target = visible(board.shopping).filter(function (x) { return x.done; });
      if (!target.length) return;
      target.forEach(function (x) { x.deleted = true; x.updatedAt = now; });
      commit();
      toast(target.length + '개 비웠어요');
    });
  }

  /* --- 데이트 ---
     v1.8.65: 2열 타일(빈틈 없이 쌓기). 타일 = [사진(있으면 위에 크게)] · 완료○ ⋯ · 이름(2줄) ·
     [메모(주소와 다를 때만)] · [날짜(정했을 때만)] [📍 시·구(누르면 지도)]. 전체 주소는 📍의 title과 ⋯ 수정에서 본다. */

  /* 주소 → 타일에 쓸 짧은 지역 이름(시·구까지). 예: '서울 강남구 …' → '서울 강남구',
     '부산광역시 금정구 …' → '부산 금정구', '강원특별자치도 강릉시 …' → '강릉시', '경기도 성남시 분당구 …' → '성남시 분당구'. */
  function shortAddress(addr) {
    var t = String(addr || '').trim().split(/\s+/).filter(function (x) { return !!x; });
    if (!t.length) return '';
    var first = t[0];
    var cityShort = first.replace(/(특별시|광역시|특별자치시)$/, '');
    if (cityShort !== first || /^(서울|부산|대구|인천|광주|대전|울산|세종)$/.test(first)) {
      // 특별시·광역시: '부산 금정구'
      return (t[1] && /(구|군)$/.test(t[1])) ? cityShort + ' ' + t[1] : cityShort;
    }
    if (/도$/.test(first) && t[1]) {
      // 도 아래 시·군(+구): '강릉시', '성남시 분당구'
      return (t[2] && /구$/.test(t[2])) ? t[1] + ' ' + t[2] : t[1];
    }
    return t.slice(0, 2).join(' ');
  }

  function sameText(a, b) {
    var x = String(a || '').replace(/\s+/g, ''), y = String(b || '').replace(/\s+/g, '');
    return !!x && x === y;
  }

  function planCard(it) {
    var today = C.todayKey();
    var isPast = it.when && it.when < today;
    var full = it.place ? (it.place.address || it.place.name || '') : '';
    var meta = h('div', { className: 'meta' }, [
      // 날짜는 정했을 때만(예전에는 모든 카드에 '날짜 미정'이 붙었다)
      it.when ? h('span', { className: 'chip' + (isPast && !it.done ? '' : ' ok'), text: (isPast && !it.done ? '지난 ' : '') + C.formatDateKo(it.when) }) : null,
      // 📍 칩을 누르면 지도에서 그 장소를 연다(예전의 🗺️ 버튼과 합침)
      it.place ? h('button', {
        className: 'chip place map-link',
        attrs: { type: 'button', title: full, 'aria-label': it.title + ' 지도에서 보기 (' + full + ')' },
        on: {
          click: function (e) {
            if (e && e.stopPropagation) e.stopPropagation();
            openPlanMap(it.id);
          }
        }
      }, [iconSvg('map-pin'), shortAddress(it.place.address) || it.place.name || full]) : null
    ]);
    // 메모가 고른 장소의 주소·이름과 같으면(장소를 고르면 주소가 메모에 들어간다) 다시 쓰지 않는다
    var memo = it.memo && !(it.place && (sameText(it.memo, it.place.address) || sameText(it.memo, it.place.name))) ? it.memo : '';
    var check = h('button', {
      className: 'check', text: '✓',
      attrs: { type: 'button', 'aria-pressed': it.done ? 'true' : 'false', 'aria-label': it.title + ' 완료' },
      on: { click: function () { checkPlan(it.id); } }
    });
    var more = h('button', {
      className: 'icon-btn more',
      attrs: { type: 'button', 'aria-label': it.title + ' 수정·삭제' },
      on: { click: function () { openEdit('plans', it.id); } }
    }, [iconSvg('ellipsis')]);
    var photo = it.photo ? photoThumb(it.photo, it.title) : null;
    if (photo && photo.className) photo.className += ' tile-photo';
    // v1.9.50: 다녀온 곳 — 두 사람의 한 줄 후기, 내 것이 아직 없으면 남기기
    var reviews = C.planReviews(it);
    var iWrote = reviews.some(function (r) { return r.user === cfg.user; });
    return tapToEdit(h('div', { className: 'item plan-tile' + (it.done ? ' done' : '') + (photo ? ' has-photo' : ''), attrs: { 'data-item': it.id } }, [
      photo,
      h('div', { className: 'tile-top' }, [check, more]),
      h('div', { className: 'title', text: it.title }),
      memo ? h('div', { className: 'memo-line' }, linkifyText(memo)) : null, // v1.9.50: 채팅에서 담은 링크를 바로 열 수 있게
      reviews.length ? h('div', { className: 'plan-rvs' }, reviews.map(reviewLine)) : null,
      meta.childNodes && meta.childNodes.length ? meta : null,
      it.done && !iWrote ? h('button', {
        className: 'review-add', text: '후기 남기기', attrs: { type: 'button', 'aria-label': it.title + ' 후기 남기기' },
        on: { click: function () { openReview(it.id); } }
      }) : null
    ]), 'plans', it.id);
  }

  function planEmptyText() {
    return ui.planFilter === 'done' ? '다녀온 곳이 아직 없어요' : ui.planFilter === 'again' ? '또 갈 곳이 아직 없어요' : '갈 곳이 아직 없어요';
  }
  /* v1.9.50: '또 갈 곳' 칩은 '또 갈래요'가 하나라도 있을 때만(고르고 있는 동안은 그대로) */
  function paintAgainChip(sel, items) {
    var b = document.querySelector(sel), n = C.filterPlans(items, 'again').length;
    if (b) b.hidden = !n && ui.planFilter !== 'again';
    return n;
  }
  function renderPlans() {
    var box = $id('planList');
    if (!box) return;
    var items = visible(board.plans);
    var open = items.filter(function (x) { return !x.done; });
    var done = items.filter(function (x) { return x.done; });
    function key(x) { return x.when ? x.when : '9999-12-31'; }
    open.sort(function (a, b) {
      if (key(a) !== key(b)) return key(a) < key(b) ? -1 : 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    done.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });

    var snapPlans = listSnapshot(box); // v1.8.76
    clear(box);
    box.classList.remove('plan-tiles');
    /* v1.9.39: 날짜가 지난(안 다녀온 것으로 남은) 데이트가 맨 앞에 오던 것 — 다가오는 것(오늘 이후·날짜 없음)을
       먼저 보이고, '전체'에서는 지난 데이트·다녀온 곳을 아래 접힌 묶음으로 둔다(기념일 탭의 '지난 기념일'처럼).
       다가오는 것이 하나도 없으면 묶음을 펴 둔다. '갈 곳'은 다가오는 것 뒤에 지난 것, '다녀온 곳'은 예전 그대로. */
    var today = C.todayKey();
    var upcoming = open.filter(function (x) { return !x.when || String(x.when).slice(0, 10) >= today; });
    var pastOpen = open.filter(function (x) { return x.when && String(x.when).slice(0, 10) < today; });
    pastOpen.sort(function (a, b) { return key(a) < key(b) ? 1 : (key(a) > key(b) ? -1 : 0); }); // 최근에 지난 것부터
    var count = $id('planCount');
    if (count) count.textContent = upcoming.length ? upcoming.length + '개 예정' : (items.length ? '예정 없음' : '');
    paintAgainChip('#planFilter [data-pfilter="again"]', items);
    setPressed('#planFilter [data-pfilter]', 'data-pfilter', ui.planFilter);

    if (!items.length) {
      box.appendChild(emptyBox('아직 계획이 없어요', '데이트로 가고 싶은 곳이나 맛집을 적어 두세요.'));
      refreshPlanMap();
      return;
    }

    var later = ui.planFilter === 'all' ? pastOpen.concat(done) : []; // 접힌 묶음(전체에서만)
    var shown = ui.planFilter === 'done' || ui.planFilter === 'again' ? C.filterPlans(done, ui.planFilter)
      : ui.planFilter === 'todo' ? C.filterPlans(upcoming.concat(pastOpen), 'todo')
      : upcoming.slice();

    if (!shown.length && !later.length) {
      box.appendChild(emptyBox(planEmptyText(), '‘전체’로 바꾸면 모두 볼 수 있어요.'));
      refreshPlanMap();
      return;
    }

    box.classList.add('plan-tiles'); // v1.8.65: 2열로 빈틈 없이 쌓기(안내 문구만 있을 때는 1열)
    shown.forEach(function (it) { box.appendChild(planCard(it)); });
    if (later.length) {
      var pastOpenNow = !upcoming.length || !!ui.planPastOpen;
      if (!upcoming.length) box.appendChild(h('p', { className: 'plan-none', text: '다가오는 데이트가 없어요. ＋ 추가로 다음 데이트를 적어 봐요.' }));
      box.appendChild(h('button', {
        className: 'todo-gh fold plan-fold',
        attrs: { type: 'button', id: 'planPastToggle', 'aria-expanded': pastOpenNow ? 'true' : 'false' },
        on: { click: function () { ui.planPastOpen = !pastOpenNow; renderPlans(); } }
      }, [h('span', { className: 'gl', text: '지난 데이트 · 다녀온 곳 ' + later.length }), h('span', { className: 'gp' }), h('span', { className: 'ga', text: pastOpenNow ? '▴' : '▾' })]));
      if (pastOpenNow) later.forEach(function (it) { box.appendChild(planCard(it)); });
    }
    listAnimate(box, snapPlans, 'plans'); // v1.8.76
    refreshPlanMap();
  }

  /* v1.9.49: 체크 되돌리기 — 그사이 상대가 풀었거나 지웠으면 그대로 둔다 */
  function undoDone(sec, id, toggle) {
    var it = findItem(sec, id);
    if (it && !it.deleted && it.done) toggle(id);
  }
  /* v1.9.50: 카드의 체크 — 다녀왔으면 바로 후기를 묻는다(잘못 눌렀으면 그 창의 '아직 안 다녀왔어요') */
  function checkPlan(id) {
    togglePlan(id, true);
    if ($id('toast')) $id('toast').classList.remove('show'); // 떠 있던 안내 글이 후기 칸을 가리지 않게
    openReview(id, true); // 후기 없이 닫으면 그때 '옮겼어요 · 되돌리기'(closeEditSheet)
  }
  function planDoneToast(id) {
    toast('💕 다녀온 곳으로 옮겼어요', function () { undoDone('plans', id, togglePlan); });
  }
  function togglePlan(id, quiet) {
    var it = findItem('plans', id);
    if (!it) return;
    it.done = !it.done;
    it.updatedAt = Date.now();
    markToggled(id); // v1.8.76
    if (it.done) popBurst(itemCheckEl(id)); // v1.8.85
    if (it.done) coupleReact('done', cfg.user); // v1.9.6
    if (it.done && quiet !== true) planDoneToast(id);
    commit();
  }

  /* ================= 날짜 선택기 (v1.9.16) =================
     폰 기본 날짜·시간 선택기 대신 아래에서 올라오는 시트(picker.js의 DoryPicker)를 쓴다.
     - 원래 <input type="date|datetime-local">은 값 보관용으로 숨겨 두고(.dp-native), 같은 자리에 누르는 칸(.dp-field)을 둔다.
       저장·검사 코드는 지금처럼 input.value를 읽고, 고르면 input·change 이벤트를 보내 미리보기·요약이 그대로 따라온다.
     - input.value를 코드로 바꿔도(폼 비우기·기본 알림 채우기) 칸 글씨가 따라오게 value 속성을 감싼다.
     - 뒤로 가기는 선택기만 닫는다(backOpen 'picker'). picker.js가 없으면 기본 입력칸을 그대로 쓴다. */
  var PICKER_FIELDS = {
    planWhen: { mode: 'date', ph: '날짜 (선택)', title: '📅 언제 갈까요?' },
    editWhen: { mode: 'date', ph: '날짜 고르기', title: '📅 언제 갈까요?' },
    annDate: { mode: 'ann', ph: '날짜 고르기', title: '💝 기념일 날짜', btn: { solar: 'annSolar', lunar: 'annLunar', leap: 'annLeap' } },
    editAnnDate: { mode: 'ann', ph: '날짜 고르기', title: '💝 기념일 날짜', btn: { solar: 'editAnnSolar', lunar: 'editAnnLunar', leap: 'editAnnLeap' } },
    shopRemind: { mode: 'remind', ph: '알림 받을 날짜·시간', title: '⏰ 언제 알려 줄까요?', clear: 'shopRemindClear' },
    editRemind: { mode: 'remind', ph: '알림 받을 날짜·시간', title: '⏰ 언제 알려 줄까요?', clear: 'editRemindClear' }
  };

  function pickerReady() {
    return !!(root.DoryPicker && root.HTMLInputElement && Object.getOwnPropertyDescriptor && document.body);
  }

  /* 기념일 칸의 양력/음력·윤달은 폼 버튼(aria-pressed)이 기준 */
  function pickerLunarState(f) {
    var lb = f.btn && $id(f.btn.lunar), pb = f.btn && $id(f.btn.leap);
    var lunar = !!(lb && lb.getAttribute('aria-pressed') === 'true');
    return { lunar: lunar, leap: lunar && !!(pb && pb.getAttribute('aria-pressed') === 'true') };
  }

  /* 그 해에 돌아오는 기념일 날짜(첫 해보다 앞이거나 없으면 '') */
  function annDayInYear(it, y) {
    var first = Number(String(it.date || '').slice(0, 4)) || 0;
    if (!first || (it.yearly ? y < first : y !== first)) return '';
    try { return C.anniversaryOccurrence(it, y) || ''; } catch (e) { return ''; }
  }
  /* v1.9.49: 그날 있는 계획·기념일 이름(달력의 점이 무엇인지 알려 줄 때) */
  function dayTitles(k) {
    var y = Number(k.slice(0, 4));
    return visible(board.plans || []).filter(function (it) { return String(it.when || '').slice(0, 10) === k; })
      .concat(visible(board.anniversaries || []).filter(function (it) { return annDayInYear(it, y) === k || annDayInYear(it, y - 1) === k; }))
      .map(function (it) { return it.title; });
  }

  /* 달력 점: 그날 이미 있는 계획(분홍)·기념일(보라) */
  function pickerMarks(today) {
    var m = {};
    visible(board.plans || []).forEach(function (it) { if (it.when) m[String(it.when).slice(0, 10)] = '#e8556d'; });
    visible(board.anniversaries || []).forEach(function (it) {
      var ds = it.annDates;
      if (!Array.isArray(ds) || !ds.length) { try { ds = C.annDates(it, today); } catch (e) { ds = []; } }
      (ds || []).forEach(function (d) { var k = String(d || '').slice(0, 10); if (k && !m[k]) m[k] = '#8b5cd6'; });
    });
    /* v1.9.48: annDates에는 '앞으로 돌아오는 날'만 있어서, 이번 달이라도 지난 기념일은 점이 사라졌다.
       보고 있는 해의 날짜를 직접 셈해 지난 날에도 점을 찍는다(첫 해보다 앞은 빼고, 해마다 한 번만 셈). */
    var years = {};
    function annOfYear(y) {
      if (years[y]) return years[y];
      var set = years[y] = {};
      visible(board.anniversaries || []).forEach(function (it) {
        var d = annDayInYear(it, y);
        if (d) set[d] = true;
      });
      return set;
    }
    return function (k) {
      if (m[k]) return m[k];
      var y = Number(String(k || '').slice(0, 4)) || 0;
      // 음력은 그 해 기념일이 다음 해 양력으로 넘어가기도 해서 앞 해도 본다
      return y && (annOfYear(y)[k] || annOfYear(y - 1)[k]) ? '#8b5cd6' : null;
    };
  }

  function pickerRefresh(input) {
    var b = input && input._dpField;
    if (!b) return;
    var f = PICKER_FIELDS[input.id], v = String(input.value || '');
    var ls = f.mode === 'ann' ? pickerLunarState(f) : { lunar: false, leap: false };
    var txt = v ? root.DoryPicker.label(f.mode, v, C.todayKey(), ls.lunar, ls.leap) : '';
    b.textContent = '';
    b.appendChild(h('span', { className: 'dp-ico', attrs: { 'aria-hidden': 'true' }, text: f.mode === 'remind' ? '⏰' : '📅' }));
    b.appendChild(h('span', { className: 'dp-val' + (txt ? '' : ' dp-ph'), text: txt || f.ph }));
    b.setAttribute('aria-label', (input.getAttribute('aria-label') || f.ph) + (txt ? ': ' + txt : ''));
  }

  function pickerOpen(input) {
    var f = PICKER_FIELDS[input.id];
    if (!f || root.DoryPicker.isOpen()) return;
    if (f.mode === 'remind') {
      // 비어 있으면 반복 규칙에 맞는 기본 알림(09:00)을 먼저 채운다(bindRemindDefault)
      try { input.dispatchEvent(new Event('pointerdown')); } catch (e) { /* 옛 브라우저 */ }
    }
    var today = C.todayKey(), ls = f.mode === 'ann' ? pickerLunarState(f) : { lunar: false, leap: false };
    var fromBack = false, opts = {
      mode: f.mode, title: f.title, value: input.value, today: today,
      lunar: ls.lunar, leap: ls.leap,
      onClose: function () {
        if (!fromBack) backClosed('picker');
        try { input._dpField.focus({ preventScroll: true }); } catch (e) { /* 무시 */ }
      },
      onPick: function (r) {
        if (f.mode === 'ann' && f.btn) {
          if (pickerLunarState(f).lunar !== !!r.lunar) { var sb = $id(r.lunar ? f.btn.lunar : f.btn.solar); if (sb) sb.click(); }
          if (r.lunar && pickerLunarState(f).leap !== !!r.leap) { var lp = $id(f.btn.leap); if (lp) lp.click(); }
        }
        if (!r.value && f.clear && $id(f.clear)) { $id(f.clear).click(); pickerRefresh(input); return; }
        input.value = r.value;
        try {
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        } catch (e) { /* 옛 브라우저 */ }
      }
    };
    if (f.mode === 'date') opts.marks = pickerMarks(today);
    if (f.mode === 'ann') {
      opts.preview = function (k, leap) {
        var yearly = input.id === 'editAnnDate' ? !!(editState && editState.yearly) : !!ui.annYearly;
        return lunarPreviewText(k, yearly, leap);
      };
    }
    var p = root.DoryPicker.open(opts);
    if (!p) return;
    backOpen('picker', function () { fromBack = true; p.close(); });
    // v1.9.52: 손잡이·제목 줄을 끌어 내리면 '취소'와 같다(날짜는 그대로)
    bindSheetDrag(p.sheet, null, { handle: p.sheet, isOpen: function () { return p.sheet.classList.contains('in'); },
      hit: function (t) { return !!(t && t.closest && t.closest('.dp-grab, .dp-hd')); }, shut: function (reset) { reset(); p.close(); } });
  }

  function pickerEnhance(input) {
    if (!input || input._dpField || !PICKER_FIELDS[input.id] || !pickerReady()) return;
    var desc = Object.getOwnPropertyDescriptor(root.HTMLInputElement.prototype, 'value');
    if (!desc || !desc.get || !desc.set) return;
    var f = PICKER_FIELDS[input.id];
    var b = h('button', { className: 'dp-field', attrs: { type: 'button' } });
    input._dpField = b;
    input.classList.add('dp-native');
    input.setAttribute('tabindex', '-1');
    input.setAttribute('aria-hidden', 'true');
    if (input.nextSibling) input.parentNode.insertBefore(b, input.nextSibling); else input.parentNode.appendChild(b);
    Object.defineProperty(input, 'value', {
      configurable: true,
      get: function () { return desc.get.call(this); },
      set: function (v) { desc.set.call(this, v); pickerRefresh(this); }
    });
    // 저장할 때 빈 칸이면 input.focus()를 부른다 → 누르는 칸을 흔들어 알려 주고 거기로 초점
    input.focus = function () {
      b.classList.remove('dp-ask'); void b.offsetWidth; b.classList.add('dp-ask');
      try { b.focus(); } catch (e) { /* 무시 */ }
    };
    b.addEventListener('click', function () { pickerOpen(input); });
    if (f.btn) ['solar', 'lunar', 'leap'].forEach(function (k) {
      var x = $id(f.btn[k]);
      if (x) x.addEventListener('click', function () { setTimeout(function () { pickerRefresh(input); }, 0); });
    });
    input.addEventListener('change', function () { pickerRefresh(input); });
    pickerRefresh(input);
  }

  function setupPickers() {
    if (!pickerReady()) return;
    Object.keys(PICKER_FIELDS).forEach(function (id) { pickerEnhance($id(id)); });
    // 수정 시트의 칸은 열 때마다 새로 만들어진다
    if (root.MutationObserver) {
      new root.MutationObserver(function () {
        ['editWhen', 'editAnnDate', 'editRemind'].forEach(function (id) { var x = $id(id); if (x && !x._dpField) pickerEnhance(x); });
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  /* ================= 기념일 음력 → 양력 (v1.8.43) =================
     추가 폼과 수정 시트가 같은 계산(core.lunarPreview)을 쓴다.
       'add'  : #annDate / #annLunarPreview,  ui.annLunar·ui.annLeap
       'edit' : #editAnnDate / #editAnnLunarPreview,  editState.lunar·leap */
  function lunarPreviewText(dateKey, yearly, leap) {
    var pv = C.lunarPreview(dateKey, !!yearly, !!leap, C.todayKey());
    if (!pv) return '';
    var when = pv.offset === 0 ? '올해' : pv.offset === 1 ? '내년' : pv.year + '년';
    return '🌙 음력 ' + pv.lunar + ' → 변환된 양력: ' + pv.solar + ' (' + when + ')';
  }

  function setAnnPreview(which) {
    var edit = which === 'edit';
    var dateEl = $id(edit ? 'editAnnDate' : 'annDate');
    var box = $id(edit ? 'editAnnLunarPreview' : 'annLunarPreview');
    if (!dateEl || !box) return;
    var lunar = edit ? !!(editState && editState.lunar) : !!ui.annLunar;
    var leap = edit ? !!(editState && editState.leap) : (!!ui.annLunar && !!ui.annLeap);
    var yearly = edit ? !!(editState && editState.yearly) : !!ui.annYearly;
    if (!lunar || !dateEl.value) { box.hidden = true; box.textContent = ''; return; }
    box.textContent = lunarPreviewText(dateEl.value, yearly, leap) || '음력 날짜를 골라 주세요';
    box.hidden = false;
  }

  /* 추가 폼의 양력/음력·윤달 버튼 모양과 미리보기를 한 번에 맞춘다. */
  function paintAnnCalendar() {
    var lunar = !!ui.annLunar;
    var solarBtn = $id('annSolar'), lunarBtn = $id('annLunar'), leapBtn = $id('annLeap');
    if (solarBtn) solarBtn.setAttribute('aria-pressed', lunar ? 'false' : 'true');
    if (lunarBtn) lunarBtn.setAttribute('aria-pressed', lunar ? 'true' : 'false');
    if (leapBtn) {
      leapBtn.hidden = !lunar;
      leapBtn.setAttribute('aria-pressed', ui.annLeap ? 'true' : 'false');
    }
    var d = $id('annDate');
    if (d) d.setAttribute('aria-label', lunar ? '음력 날짜 (월·일)' : '날짜');
    setAnnPreview('add');
  }

  /* 수정 시트의 양력/음력·윤달 전환 (leap을 안 주면 지금 값을 둔다). */
  function setEditCalendar(lunar, leap) {
    if (!editState) return;
    editState.lunar = !!lunar;
    if (!editState.lunar) editState.leap = false;
    else if (leap !== undefined) editState.leap = !!leap;
    var solarBtn = $id('editAnnSolar'), lunarBtn = $id('editAnnLunar'), leapBtn = $id('editAnnLeap');
    if (solarBtn) solarBtn.setAttribute('aria-pressed', editState.lunar ? 'false' : 'true');
    if (lunarBtn) lunarBtn.setAttribute('aria-pressed', editState.lunar ? 'true' : 'false');
    if (leapBtn) {
      leapBtn.hidden = !editState.lunar;
      leapBtn.setAttribute('aria-pressed', editState.leap ? 'true' : 'false');
    }
    setAnnPreview('edit');
  }

  /* --- 기념일 --- */
  /* v1.8.92: 기념일 한 줄 — 다음에 돌아오는 날짜(그날 요일) · 음력 · 몇 번째/몇 주년 */
  function annRow(it, line) {
    var d = line.dday;
    var cls = 'ann' + (d.days === 0 ? ' today' : (d.days < 0 ? ' past' : (d.days > 60 ? ' far' : '')));
    var sub = [line.date];
    if (line.lunar) sub.push(' · ', h('span', { className: 'lunar-tag', text: '🌙 음력 ' + line.lunar }));
    if (line.nth) sub.push(' · ' + line.nth);
    var more = h('button', {
      className: 'icon-btn more',
      attrs: { type: 'button', 'aria-label': it.title + ' 수정·삭제' },
      on: { click: function () { openEdit('anniversaries', it.id); } }
    }, [iconSvg('ellipsis')]);
    return tapToEdit(h('div', { className: cls, attrs: { 'data-item': it.id } }, [
      h('div', { className: 'dday', text: d.label }),
      h('div', { className: 'grow' }, [
        h('div', { className: 'title', text: it.title }),
        h('div', { className: 'sub' }, sub)
      ]),
      more
    ]), 'anniversaries', it.id);
  }

  /* ================= 우리 달력 · 하트 (v1.9.43) =================
     기념일 탭 위에 붙은 달력. 모양은 기념일 날짜 고르기 달력(picker.js)과 같다(DoryPicker.calendar).
     날짜를 누르면 그날에 하트를 붙이고, 또 누르면 뺀다. board.hearts에 날짜마다 한 줄(id 'heart-날짜')로 두어
     두 폰이 같은 날을 눌러도 한 줄로 합쳐진다. 뺀 하트는 지움 표시(30일 뒤 정리). 점: 그날 계획·기념일. */
  var annCal = null;
  function heartMonthCount(vy, vm) {
    var pre = vy + '-' + pad(vm + 1) + '-', n = 0, days = C.heartDays(board.hearts);
    Object.keys(days).forEach(function (k) { if (k.indexOf(pre) === 0) n++; });
    return n;
  }
  function renderAnnCal() {
    var host = $id('annCal');
    if (!host || !root.DoryPicker || !root.DoryPicker.calendar) { var bx = $id('annCalBox'); if (bx) bx.hidden = true; return; }
    var today = C.todayKey();
    var days = C.heartDays(board.hearts), marks = pickerMarks(today);
    var opts = {
      today: today,
      mark: function (k) {
        var dot = marks(k), by = days[k];
        if (!dot && by === undefined) return null;
        return { heart: by !== undefined, dot: dot, label: dot ? '일정 있음' : '' };
      },
      onDay: tapHeartDay,
      foot: function (vy, vm) {
        var n = heartMonthCount(vy, vm);
        return (n ? '💗 ' + (vm + 1) + '월 하트 ' + n + '개 · ' : '') + '• 점: 그날 계획·기념일';
      }
    };
    if (!annCal || annCal.host !== host) {
      annCal = root.DoryPicker.calendar(host, opts);
      if (annCal) { annCal.host = host; annCal.opts = opts; }
      return;
    }
    // 보이는 달은 그대로 두고 표시만 새로
    Object.keys(opts).forEach(function (k) { annCal.opts[k] = opts[k]; });
    annCal.render();
  }
  /* v1.9.49: 누른 날과 결과를 알려 주고(점이 있으면 그날 이름도), 잘못 눌렀으면 되돌린다 */
  function tapHeartDay(k) {
    var on = toggleHeart(k), names = dayTitles(k);
    toast((on ? '💗 ' : '🤍 ') + Number(k.slice(5, 7)) + '월 ' + Number(k.slice(8, 10)) + '일 하트를 ' + (on ? '붙였어요' : '뺐어요')
      + (names.length ? ' · ' + names[0] + (names.length > 1 ? ' 외 ' + (names.length - 1) + '개' : '') : ''),
    function () { if ((C.heartDays(board.hearts)[k] !== undefined) === on) toggleHeart(k); });
  }
  function toggleHeart(dateKey) {
    var k = String(dateKey || '').slice(0, 10);
    if (!C.parseDateKey(k)) return false;
    var id = C.heartId(k), now = Date.now();
    if (!board.hearts) board.hearts = [];
    var it = findItem('hearts', id), on;
    if (it && !it.deleted) {
      it.deleted = true; it.updatedAt = now; on = false;
    } else if (it) {
      delete it.deleted; it.by = cfg.user; it.updatedAt = now; on = true;
    } else {
      board.hearts.push({ id: id, date: k, by: cfg.user, createdAt: now, updatedAt: now }); on = true;
    }
    try { if (navigator.vibrate) navigator.vibrate(on ? 12 : 6); } catch (e) { /* 무시 */ }
    commit();
    return on;
  }

  var ANN_GROUP_LABEL = { month: '이번 달', soon: '다가오는', past: '지난 기념일' };

  function renderAnn() {
    renderAnnCal(); // v1.9.43
    var box = $id('annList');
    if (!box) return;
    var today = C.todayKey();
    var list = C.sortAnniversaries(board.anniversaries, today);
    var snapAnn = listSnapshot(box); // v1.8.76
    clear(box);
    var count = $id('annCount');
    if (count) count.textContent = list.length ? list.length + '개' : '';

    if (!list.length) {
      box.appendChild(emptyBox('기념일을 추가해 보세요', 'D-DAY가 자동으로 계산되고 가까운 순서로 보여요.'));
      return;
    }
    // v1.8.92: 이번 달 · 다가오는 · 지난 기념일(접힘)로 묶는다. 순서는 예전처럼 가까운 순.
    var groups = { month: [], soon: [], past: [] };
    list.forEach(function (it) {
      var line = C.annLine(it, today);
      if (line) groups[line.group].push(annRow(it, line));
    });
    ['month', 'soon', 'past'].forEach(function (g) {
      var rows = groups[g];
      if (!rows.length) return;
      var fold = g === 'past';
      var open = !fold || !!ui.annPastOpen;
      var head = fold
        ? h('button', {
          className: 'todo-gh fold',
          attrs: { type: 'button', id: 'annPastToggle', 'aria-expanded': open ? 'true' : 'false' },
          on: { click: function () { ui.annPastOpen = !ui.annPastOpen; renderAnn(); } }
        }, [h('span', { className: 'gl', text: ANN_GROUP_LABEL[g] + ' ' + rows.length }), h('span', { className: 'gp' }), h('span', { className: 'ga', text: open ? '▴' : '▾' })])
        : h('div', { className: 'todo-gh' }, [h('span', { className: 'gl', text: ANN_GROUP_LABEL[g] }), h('span', { className: 'gn', text: String(rows.length) })]);
      var body = h('div', { className: 'todo-gb' }, rows);
      body.hidden = !open;
      box.appendChild(h('section', { className: 'todo-group ann-group g-' + g, attrs: { 'data-group': g, 'aria-label': ANN_GROUP_LABEL[g] } }, [head, body]));
    });
    listAnimate(box, snapAnn, 'ann'); // v1.8.76
  }

  /* --- 쪽지 --- */
  /* ================= 쪽지 (카톡 대화창, v1.8.11) =================
     - 내 쪽지(author === 지금 사용자)는 오른쪽, 상대는 왼쪽(+이름)
     - 날짜가 바뀌는 곳에 날짜 구분선
     - 시간은 말풍선 바깥(내 것 왼쪽 · 상대 오른쪽)에 오전/오후 H:MM
     저장 형식(author·text·photo·createdAt)은 그대로라 예전 쪽지와 완전히 호환된다. */
  var WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

  function chatDayLabel(ts) {
    var d = new Date(ts);
    if (!isFinite(d.getTime())) return '';
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 '
      + WEEKDAY_KO[d.getDay()] + '요일';
  }
  function chatTime(ts) {
    var d = new Date(ts);
    if (!isFinite(d.getTime())) return '';
    var h = d.getHours();
    var h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return (h < 12 ? '오전 ' : '오후 ') + h12 + ':' + pad(d.getMinutes());
  }
  function chatDayKey(ts) {
    var d = new Date(ts);
    return C.todayKey(isFinite(d.getTime()) ? d.getTime() : Date.now());
  }

  function scrollChatToEnd() {
    var box = $id('noteList');
    if (!box) return;
    if (ui.tab !== 'notes') return;
    if (typeof box.scrollHeight === 'number') box.scrollTop = box.scrollHeight;
  }

  /* v1.8.44: 그린 직후 다음 프레임에 한 번 더 맨 아래로 맞춘다.
     미리보기 줄·입력줄 높이가 한 박자 늦게 반영되는 기기(안드로이드 키보드)에서도
     마지막 쪽지가 가려지지 않는다. 그사이 사용자가 위로 올렸으면 내리지 않는다. */
  function scrollChatToEndNextFrame() {
    var raf = root.requestAnimationFrame;
    if (typeof raf !== 'function') return false;
    try {
      raf(function () { if (chatAtEnd()) scrollChatToEnd(); });
      return true;
    } catch (e) { return false; }
  }

  /* ================= 쪽지 반응·답장 (v1.8.19) =================
     - 반응: 말풍선 아래 칩(이모지 + 개수). 하나도 없으면 ＋ 버튼만 보이고,
       ＋를 누르면 그 자리에 다섯 이모지 고르개가 펼쳐진다. 같은 이모지를 다시 누르면 취소.
     - 답장: 말풍선의 ↩를 누르면 입력줄 위에 인용 미리보기가 뜨고, 보내면 원본의
       { id, author, text, photoCount } 스냅샷이 쪽지에 함께 저장된다(원본이 지워져도 맥락 유지).
     - 반응을 남기면 상대 폰으로 푸시 알림이 간다(내 쪽지·취소에는 보내지 않음). */
  var REACTIONS = C.REACTIONS || ['❤️', '👍', '😂', '😮', '😢'];
  // 반응·답장으로 다시 그릴 때는 대화를 맨 아래로 끌어내리지 않는다(위에서 보고 있던 자리 유지).
  var chatKeepScroll = false;

  /* 쪽지 미리보기 한 줄: 글 → 없으면 사진 장수 */
  function notePreviewText(it, max) {
    if (it && it.loc && it.loc.name) return '📍 ' + it.loc.name; // v1.8.94
    var t = String((it && it.text) || '').replace(/\s+/g, ' ').trim();
    if (t) return t.length > max ? t.slice(0, max).trim() + '…' : t;
    var n = C.notePhotos(it).length;
    if (n > 1) return '📷 사진 ' + n + '장';
    return n ? '📷 사진' : '';
  }

  /* 인용 블록에 쓸 한 줄(원본 글 → 없으면 사진 장수) */
  function quotePreview(q) {
    if (!q) return '';
    var t = String(q.text || '').replace(/\s+/g, ' ').trim();
    if (t) return t;
    if (q.photoCount > 1) return '📷 사진 ' + q.photoCount + '장';
    return q.photoCount ? '📷 사진' : '지난 채팅';
  }

  /* 쪽지 하나의 DOM(쪽지 id로 찾는다) */
  function noteNode(id) {
    var box = $id('noteList');
    var want = String(id || '');
    if (!box || !want || !box.querySelectorAll) return null;
    var nodes = box.querySelectorAll('.msg');
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].getAttribute('data-note-id') === want) return nodes[i];
    }
    return null;
  }

  /* 원본 쪽지로 스크롤 + 잠깐 강조(인용 블록·알림에서 이동할 때) */
  function scrollToNote(id) {
    var node = noteNode(id);
    if (!node) {
      // v1.8.51: 보관함으로 옮긴 오래된 쪽지일 수 있다
      toast(C.archiveBefore(board) ? '오래된 채팅이라 보관함에 있어요 · 위로 올리면 불러와요' : '그 채팅은 지워졌어요');
      return false;
    }
    var box = $id('noteList');
    if (node.scrollIntoView) {
      try { node.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      catch (e) { try { node.scrollIntoView(); } catch (e2) { /* 무시 */ } }
    } else if (box && typeof node.offsetTop === 'number' && typeof box.clientHeight === 'number') {
      box.scrollTop = Math.max(0, node.offsetTop - box.clientHeight / 2);
    }
    if (node.classList) {
      node.classList.add('flash');
      setTimeout(function () { if (node.classList) node.classList.remove('flash'); }, 1400);
    }
    return true;
  }

  /* v1.9.30: 알림을 눌러 앱을 열면 그 쪽지가 아직 안 받아졌을 수 있다(앱이 막 켜졌거나 백그라운드에서 깨어난 직후).
     바로 못 찾으면 '지워졌어요'라고 하지 말고 잠깐(최대 10초) 받아지기를 기다렸다가 그때 옮긴다.
     그래도 없을 때만 예전처럼 알린다. 그 사이 다른 탭으로 가면 조용히 그만둔다. */
  var ANCHOR_WAIT_MS = 10000;
  var anchorWait = { id: '', timer: 0 };
  function scrollToNoteSoon(id) {
    if (anchorWait.timer) { clearTimeout(anchorWait.timer); anchorWait.timer = 0; }
    anchorWait.id = '';
    if (!id || noteNode(id)) return scrollToNote(id);
    var until = Date.now() + ANCHOR_WAIT_MS;
    anchorWait.id = id;
    (function tick() {
      anchorWait.timer = 0;
      if (anchorWait.id !== id) return;
      if (ui.tab !== 'notes') { anchorWait.id = ''; return; }
      if (noteNode(id) || Date.now() >= until) { anchorWait.id = ''; scrollToNote(id); return; }
      anchorWait.timer = setTimeout(tick, 300);
    })();
    return false;
  }

  /* 알림 주소의 쪽지 id (#tab=notes&n=...) */
  function noteAnchorId(hash) {
    var m = /[#&]n=([A-Za-z0-9_-]{1,40})/.exec(String(hash === null || hash === undefined ? '' : hash));
    return m ? m[1] : '';
  }

  /* 쪽지 하나의 알림 주소 — 쪽지 id가 있으면 그 쪽지까지 열어 준다.
     v1.8.20: id가 없어도 './#tab=notes'로 보낸다(예전 './#tab=note'는 탭 이름이 아니라
     열어도 쪽지 탭으로 가지 않았고, 서비스 워커의 '쪽지 알림' 판별에서도 빠졌다). */
  function noteUrl(id) {
    var s = String(id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
    return s ? './#tab=notes&n=' + s : './#tab=notes';
  }

  /* ================= 입력 중 키보드 공간 (v1.8.16) =================
     쪽지 입력칸에 커서가 있으면 하단 탭바를 감춰(body.chat-typing) 키보드가
     올라와도 입력줄·마지막 쪽지가 가리지 않게 한다.
     - blur 뒤 120ms 늦게 감춤을 푼다: 전송·📷 버튼을 누를 때 blur가 먼저 와도
       누르는 순간 화면이 움찔 밀리지 않게(그 사이 다시 포커스되면 그대로 둔다).
     - 탭을 옮기면 바로 푼다(다른 화면에서 탭바가 사라지면 안 된다).
     - 키보드(visualViewport)가 바뀌거나 입력줄이 커질 때, 대화가 끝에 붙어
       있었으면 맨 아래로 다시 내려 최신 쪽지가 가려지지 않게 한다. */
  var CHAT_TYPING_DELAY = 120;   // blur → 탭바 복귀까지 기다리는 시간(ms)
  var CHAT_NEAR_END = 80;        // 이만큼 안쪽이면 '끝에 붙어 있다'로 본다(px)
  var typingTimer = 0;           // 탭바 복귀를 미루는 타이머
  var typingNearEnd = true;      // 입력을 시작할 때 대화가 끝에 붙어 있었는지

  function chatTypingOn() {
    return !!(document.body && document.body.classList && document.body.classList.contains('chat-typing'));
  }

  function chatAtEnd() {
    var box = $id('noteList');
    if (!box) return true;
    if (typeof box.scrollHeight !== 'number') return true; // 측정이 안 되는 환경(테스트 스텁)
    var view = (typeof box.clientHeight === 'number') ? box.clientHeight : 0;
    var top = Number(box.scrollTop) || 0;
    return (box.scrollHeight - (top + view)) < CHAT_NEAR_END;
  }

  /* v1.9.11: 안드로이드에서 키보드가 열린 채 '뒤로 가기'를 누르면 키보드만 내려가고 입력칸은
     선택(포커스)된 채로 남아 blur가 오지 않는다 → body.chat-typing이 그대로라 하단 탭바가 사라진 채였다
     (채팅 목록을 눌러 입력칸이 풀려야 다시 나타남).
     보이는 높이(visualViewport)로 키보드가 열렸다 닫힌 것을 알아채, 입력 중이었으면 탭바를 되돌린다
     (v1.9.31부터 입력칸은 놓지 않는다 — 물리 키보드로 계속 칠 수 있게).
     기준 높이는 지금까지 본 가장 큰 높이(가로 폭이 바뀌면 다시 잼) — 화면 자체가 줄어드는 브라우저(삼성 인터넷 등)도 잡는다. */
  var kbWatch = { base: 0, width: 0, open: false };
  function keyboardClosedWhileTyping() {
    var vv = root.visualViewport;
    if (!vv) return false;
    var h = Number(vv.height) || 0, w = Math.round(Number(vv.width) || 0);
    if (!h) return false;
    if (vv.scale && Math.abs(vv.scale - 1) > 0.01) return false; // 손가락 확대는 키보드가 아니다
    if (w !== kbWatch.width) { kbWatch.width = w; kbWatch.base = h; kbWatch.open = false; } // 화면 돌림
    if (h > kbWatch.base) kbWatch.base = h;
    var wasOpen = kbWatch.open;
    kbWatch.open = (kbWatch.base - h) > VV_KEYBOARD_MIN;
    // v1.9.33: 화면 키보드가 떠 있는 동안 표시 — 아이폰 아래 홈 막대 자리(safe area)를 비우지 않게(CSS)
    if (wasOpen !== kbWatch.open && document.body && document.body.classList) document.body.classList.toggle('kb-open', kbWatch.open);
    var a = document.activeElement;
    var inChat = !!a && (a === $id('noteText') || a === $id('noteEditText'));
    // v1.9.31: 입력칸에 커서가 남은 채 키보드가 다시 올라오면(다시 누름) 입력 모드로 되돌린다
    if (!wasOpen && kbWatch.open && inChat && !chatTypingOn() && ui.tab === 'notes') { setChatTyping(true); return false; }
    if (!wasOpen || kbWatch.open || !chatTypingOn()) return false;
    /* v1.9.31: 입력칸은 놓지 않는다(blur 안 함) — 폰에 물리 키보드를 이으면 화면 키보드가 떴다가 저절로
       내려가는데, 예전에는 이때 입력칸을 놓아 버려 물리 키보드로 친 글자가 들어가지 않았다.
       탭바만 되돌리고 커서는 그대로 두므로 뒤로 가기로 키보드만 내린 경우도 탭바는 돌아온다. */
    if (typingTimer) { clearTimeout(typingTimer); typingTimer = 0; }
    setChatTyping(false);
    return true;
  }

  /* v1.9.33: 지금 Enter가 줄바꿈이어야 하나 — 화면 키보드가 떠 있으면(보이는 높이가 키보드만큼 줄었으면) 그렇다.
     보이는 높이를 못 재는 브라우저는 손가락 화면(pointer: coarse)이면 화면 키보드로 본다. */
  function enterIsNewline() {
    var vv = root.visualViewport;
    if (vv && kbWatch.base) {
      var hh = Number(vv.height) || 0;
      if (hh) return (kbWatch.base - hh) > VV_KEYBOARD_MIN;
    }
    try { return !!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches); } catch (e) { return false; }
  }

  function setChatTyping(on) {
    on = !!on;
    var cls = document.body && document.body.classList;
    if (!cls) return on;
    if (on) {
      typingNearEnd = chatAtEnd();
      cls.add('chat-typing');
      if (typingNearEnd) scrollChatToEnd();
    } else {
      cls.remove('chat-typing');
      navShow(); // v1.8.96: 입력을 마치면 탭바는 보이는 상태로
    }
    return on;
  }

  /* ================= v1.8.96: 스크롤하면 탭바 숨기기 =================
     - 할 일·데이트·기념일·설정: 아래로 내리면 숨기고, 위로 살짝(10px) 올리거나 맨 위·맨 아래에 닿으면 다시 보인다.
     - 채팅: 지난 대화를 보려고 위로 올리면 숨기고, 맨 아래(최신)로 오면 다시 보인다.
     - 시트·지도·사진 크게 보기·카메라가 열려 있거나 입력 중이면 건드리지 않는다.
     - 숨기고 보이는 순간 화면 높이가 바뀌어 생기는 스크롤(자리 맞춤)은 잠깐(NAV_LOCK_MS) 무시한다. */
  var NAV_HIDE_AFTER = 24;  // 이만큼 이어서 내리면(채팅은 올리면) 숨긴다(px)
  var NAV_SHOW_AFTER = 10;  // 이만큼 반대로 움직이면 다시 보인다(px)
  var NAV_EDGE = 6;         // 맨 위·맨 아래로 보는 거리(px)
  var NAV_MIN_ROOM = 120;   // 스크롤할 거리가 이보다 짧으면 숨기지 않는다(px)
  var NAV_LOCK_MS = 320;
  var nav = { hidden: false, last: {}, acc: 0, dir: 0, lockUntil: 0, unread: -1, recheck: 0 };

  function navHidden() { return nav.hidden; }

  function setNavHidden(on, now) {
    on = !!on;
    if (nav.hidden === on) return false;
    var bar = document.querySelector && document.querySelector('.tabbar');
    if (on && bar && typeof bar.offsetHeight === 'number' && bar.offsetHeight > 0 && document.documentElement && document.documentElement.style) {
      document.documentElement.style.setProperty('--nav-h', bar.offsetHeight + 'px');
    }
    nav.hidden = on;
    nav.acc = 0;
    nav.lockUntil = (now || Date.now()) + NAV_LOCK_MS;
    if (document.body && document.body.classList) document.body.classList.toggle('nav-hidden', on);
    // 잠금이 풀린 뒤 한 번 더 본다: 잠금 동안 맨 위·맨 아래(채팅은 최신)에 닿았으면 다시 보이게.
    if (on) { clearTimeout(nav.recheck); nav.recheck = setTimeout(navRecheck, NAV_LOCK_MS + 30); }
    return true;
  }
  function navShow() { return setNavHidden(false); }

  function navRecheck() {
    if (!nav.hidden) return;
    var chat = ui.tab === 'notes';
    var el = chat ? $id('noteList') : $id('view-' + ui.tab);
    if (!el || typeof el.scrollHeight !== 'number') return;
    var top = Number(el.scrollTop) || 0, max = el.scrollHeight - (Number(el.clientHeight) || 0);
    if (chat ? (max - top < CHAT_NEAR_END) : (top <= NAV_EDGE || top >= max - NAV_EDGE)) setNavHidden(false);
  }

  /* 탭바를 그대로 둬야 하는 때(창이 떠 있거나 입력 중) */
  function navFrozen() {
    if (chatTypingOn()) return true;
    var sheet = $id('editSheet'), light = $id('lightbox'), map = $id('planMapWrap');
    if (sheet && sheet.classList.contains('open')) return true;
    if (light && light.classList.contains('open')) return true;
    if (map && !map.hidden) return true;
    if (locViewOpen() || locSheetOpen()) return true;
    if (noteCamOpen()) return true;
    return false;
  }

  /* kind: 'chat' | 'list', top: 지금 스크롤 위치, max: 끝까지 스크롤할 수 있는 거리 */
  function navScroll(kind, top, max, now) {
    now = now || Date.now();
    var key = kind === 'chat' ? 'chat' : (ui.tab || 'list');
    var prev = nav.last[key];
    nav.last[key] = top;
    if (prev === undefined) return nav.hidden;
    if (navFrozen()) { if (nav.hidden && chatTypingOn()) setNavHidden(false, now); return nav.hidden; }
    if (now < nav.lockUntil) return nav.hidden; // 높이가 바뀌며 생긴 자리 맞춤 스크롤
    var d = top - prev;
    if (!d) return nav.hidden;
    var atTop = top <= NAV_EDGE, atEnd = top >= max - NAV_EDGE;
    var dir = d > 0 ? 1 : -1;
    if (dir !== nav.dir) { nav.dir = dir; nav.acc = 0; }
    nav.acc += Math.abs(d);
    if (kind === 'chat') {
      // 채팅은 아래가 최신: 끝 근처면 보이고, 위로 올려 지난 대화를 볼 때 숨긴다.
      if (max - top < CHAT_NEAR_END) { setNavHidden(false, now); return nav.hidden; }
      if (!nav.hidden && dir < 0 && nav.acc >= NAV_HIDE_AFTER && max >= NAV_MIN_ROOM) setNavHidden(true, now);
      return nav.hidden;
    }
    if (atTop || atEnd) { setNavHidden(false, now); return nav.hidden; }
    if (!nav.hidden && dir > 0 && nav.acc >= NAV_HIDE_AFTER && max >= NAV_MIN_ROOM) setNavHidden(true, now);
    else if (nav.hidden && dir < 0 && nav.acc >= NAV_SHOW_AFTER) setNavHidden(false, now);
    return nav.hidden;
  }

  function navOnScrollEl(el, kind) {
    if (!el || typeof el.scrollHeight !== 'number') return;
    var max = el.scrollHeight - (Number(el.clientHeight) || 0);
    navScroll(kind, Number(el.scrollTop) || 0, max > 0 ? max : 0);
  }

  /* 안 읽은 채팅이 새로 늘면 숨어 있던 탭바를 다시 보여 준다(배지를 놓치지 않게). */
  function navWatchUnread(n) {
    var cnt = Number(n) || 0;
    if (nav.unread >= 0 && cnt > nav.unread && nav.hidden) setNavHidden(false);
    nav.unread = cnt;
  }

  function bindNavAutoHide() {
    Array.prototype.forEach.call(document.querySelectorAll('.view'), function (v) {
      if (v.id === 'view-notes' || !v.addEventListener) return;
      v.addEventListener('scroll', function () { if (v.classList.contains('active')) navOnScrollEl(v, 'list'); }, { passive: true });
    });
    var chat = $id('noteList');
    if (chat && chat.addEventListener) chat.addEventListener('scroll', function () { navOnScrollEl(chat, 'chat'); }, { passive: true });
  }

  /* v1.8.16: 쪽지 입력칸이 textarea가 되며 한 줄에서 시작해 내용이 넘치면 늘어난다.
     40px(한 줄) ~ 96px(두세 줄) 사이로만 커지고, 그보다 길면 입력칸 안에서 스크롤. */
  var NOTE_MIN_H = 40;
  var NOTE_MAX_H = 96;

  function growNoteText() {
    var el = $id('noteText');
    if (!el || !el.style) return;
    el.style.height = 'auto';
    var h = Number(el.scrollHeight);
    var k = fontScale(), lo = NOTE_MIN_H * k, hi = NOTE_MAX_H * k; // v1.9.41: 글자 크기만큼
    if (!isFinite(h) || h < lo) h = lo;
    el.style.height = Math.round(h > hi ? hi : h) + 'px';
  }

  function resetNoteText() {
    var el = $id('noteText');
    if (!el || !el.style) return;
    el.style.height = ''; // CSS의 min-height(40px)로 돌아간다
  }

  /* ================= 채팅 말풍선 한 개 (v1.8.32) =================
     목록 전체를 그릴 때(renderNotes)와 실시간으로 받은 쪽지 1개만 붙일 때
     (appendNoteNode·paintNoteNode)가 같은 모양을 쓰도록, 말풍선 한 개를 만드는 곳을 모았다.
     → 받은 쪽지 한 건에 화면 전체를 다시 그리지 않는다. */
  function chatDayNode(it) {
    return h('div', { className: 'chat-day' }, [
      h('span', { text: chatDayLabel(it.createdAt) })
    ]);
  }

  /* ================= 쪽지 전송·읽음 상태 아이콘 (v1.8.40) =================
     구글 메시지식 '동그라미 + 체크' 3단계로 통일한다(예전의 노란 '1'과 '전송 대기 중' 글자를 대신한다).
       pending : 빈 동그라미 1개 + ✓          — 아직 서버에 저장 전(연결되면 자동으로 보낸다)
       sent    : 빈 동그라미 2개 겹침 + ✓✓      — 저장됨 · 상대가 아직 읽지 않음
       read    : 채운 동그라미 2개 겹침 + ✓✓    — 상대가 읽음
     글자 대신 인라인 SVG로 그려 어떤 배율에서도 선이 또렷하고, 색은 CSS 변수(테마)를 따른다. */
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var STATUS_W = { pending: 13, sent: 22, read: 22 }; // 상태별 그림 폭(높이는 13)
  var STATUS_H = 13;

  /* SVG 요소 만들기 — createElementNS가 없는 환경(테스트 스텁)에서는 createElement로 대신한다. */
  function svgNode(tag, attrs) {
    var node = null;
    if (document.createElementNS) {
      try { node = document.createElementNS(SVG_NS, tag); } catch (e) { node = null; }
    }
    if (!node) node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] === null || attrs[k] === undefined) return;
        node.setAttribute(k, attrs[k]);
      });
    }
    return node;
  }

  /* ---- 아이콘 (v1.8.76) ----
     index.html 맨 위의 Lucide 아이콘 묶음(#iconSprite)에서 하나를 꺼내 <svg class="i"><use/></svg>로 쓴다.
     이모지는 폰(갤럭시·아이폰)마다 모양이 달라 화면이 들쭉날쭉했다. 선 아이콘은 글자색을 따라간다. */
  function iconSvg(name, extraClass) {
    var svg = svgNode('svg', { 'class': 'i' + (extraClass ? ' ' + extraClass : ''), 'aria-hidden': 'true', focusable: 'false' });
    var use = svgNode('use', { href: '#i-' + name });
    try { use.setAttributeNS && use.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#i-' + name); } catch (e) { /* 무시 */ }
    svg.appendChild(use);
    return svg;
  }
  /* 버튼 글자를 [아이콘 + 글자]로 바꾼다(글자만 바꾸던 곳). */
  function setIconLabel(el, name, text) {
    if (!el) return;
    el.textContent = '';
    el.appendChild(iconSvg(name));
    el.appendChild(document.createTextNode(text));
  }

  /* 동그라미 안의 ✓ — 중심 (cx, cy) 기준으로 작게 그린다. */
  function statusTick(cx, cy) {
    return svgNode('path', {
      'class': 'tick',
      d: 'M' + (cx - 2.05) + ' ' + (cy + 0.05) +
         'L' + (cx - 0.5) + ' ' + (cy + 1.6) +
         'L' + (cx + 2.15) + ' ' + (cy - 1.75)
    });
  }

  /* 상태 아이콘 1개(pending 1개 / sent·read 2개 겹침). */
  function msgStatusNode(state) {
    var w = STATUS_W[state] || STATUS_W.pending;
    var svg = svgNode('svg', {
      'class': 'status-svg',
      viewBox: '0 0 ' + w + ' ' + STATUS_H,
      width: w, height: STATUS_H,
      'aria-hidden': 'true', focusable: 'false'
    });
    var cy = STATUS_H / 2, r = 5.2;
    if (state !== 'pending') {
      // 뒤 원(왼쪽) → 그 위에 앞 원(오른쪽)이 살짝 겹친다
      svg.appendChild(svgNode('circle', { cx: 6.7, cy: cy, r: r, 'class': 'ring back' }));
      svg.appendChild(statusTick(6.7, cy));
    }
    var front = (state === 'pending') ? 6.5 : 15.3;
    svg.appendChild(svgNode('circle', { cx: front, cy: cy, r: r, 'class': 'ring front' }));
    svg.appendChild(statusTick(front, cy));
    return svg;
  }

  /* 내 쪽지의 상태: pending → sent → read. 상대 쪽지는 ''(표시 없음). */
  function noteStatusState(it, mine, other) {
    if (!mine) return '';
    /* v1.8.24: 오프라인·전송 실패로 대기 중 — 연결되면 자동으로 보낸다.
       v1.8.31: 온라인에서 보내는 중에는 표시하지 않는다(저장이 끝나면 곧 sent가 된다). */
    if (outboxHas(it.id) && outbox.sending !== it.id) return 'pending';
    if (C.unreadBy(board.chatRead, other, it.createdAt)) return 'sent';
    return 'read';
  }

  function noteStatusLabel(state, other) {
    if (state === 'pending') return '전송 대기 중 (연결되면 자동으로 보내요)';
    if (state === 'sent') return other + ' 님이 아직 읽지 않았어요';
    return other + ' 님이 읽었어요';
  }

  /* 시간·전송/읽음 상태 — 상태만 바뀔 때는 이 부분만 다시 만든다(paintNoteMeta). */
  function noteMetaNode(it, mine, other) {
    var state = noteStatusState(it, mine, other);
    var label = state ? noteStatusLabel(state, other) : '';
    return h('div', { className: 'msg-meta' }, [
      state
        ? h('span', {
          className: 'msg-status',
          attrs: { 'data-state': state, title: label, 'aria-label': label, role: 'img' }
        }, [msgStatusNode(state)])
        : null,
      h('span', { className: 'time', text: chatTime(it.createdAt) })
    ]);
  }

  /* 쪽지 한 개의 DOM(.msg). renderNotes와 증분 추가·교체가 함께 쓴다. */
  /* ================= 링크 열기·미리보기 카드 (v1.8.73) =================
     글 속 http(s) 주소는 누르면 새 창으로 열린다. 첫 주소는 서버 함수 link-preview가 읽어 준
     제목·설명·대표 사진으로 카드를 그린다. 결과는 이 폰에 저장(최대 200개, 성공 14일·실패 1일)해
     같은 링크를 다시 묻지 않는다. 함수가 아직 배포되지 않았으면(404) 6시간 동안 묻지 않고 링크만 보여 준다.
     카드 사진은 그 사이트에서 바로 받는다(Supabase 전송량과 무관). */
  var LINK_RE = /https?:\/\/[^\s<>"'`]+/gi;
  var LS_LINK_PREVIEW = 'couple-board:link-preview:v1';
  var LINK_PREVIEW_FN = 'link-preview';
  var LINK_CACHE_MAX = 200;
  var LINK_OK_TTL = 14 * 24 * 3600 * 1000;
  var LINK_FAIL_TTL = 24 * 3600 * 1000;
  var LINK_OFF_MS = 6 * 3600 * 1000;
  var LINK_SESSION_MAX = 40;          // 한 번 켤 때 새로 묻는 링크 수 상한
  var linkPrev = { cache: null, queue: [], busy: false, asked: 0, offUntil: 0 };
  /* v1.9.36: 유튜브 — 서버(데이터센터)에서 유튜브 페이지를 열면 구글 '로봇 확인' 화면(google.com/sorry)으로
     넘겨져 제목·사진을 못 읽었다. 그래서 유튜브 링크는 서버 함수를 거치지 않고, 폰이 유튜브 공식
     oEmbed 주소(브라우저에서 바로 불러도 되게 열려 있음)로 제목·채널을 받고 썸네일은 영상 번호로 만든다.
     oEmbed가 실패해도(비공개·네트워크) 썸네일과 'YouTube 동영상'으로 카드를 그린다(이때는 1일 뒤 다시 묻는다).
     Supabase 전송량과 무관하다. */
  var YT_HOSTS = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com)$/i;
  function youtubeId(url) {
    var m = /^https?:\/\/([^\/?#]+)([^?#]*)(\?[^#]*)?/i.exec(String(url || ''));
    if (!m) return '';
    var host = m[1].toLowerCase().replace(/:\d+$/, ''), path = m[2] || '', q = m[3] || '', id = '';
    if (host === 'youtu.be' || host === 'www.youtu.be') id = path.split('/')[1] || '';
    else if (YT_HOSTS.test(host)) {
      var pm = /^\/(?:shorts|live|embed|v)\/([^\/]+)/.exec(path);
      if (pm) id = pm[1];
      else if (path === '/watch' || path === '/watch/') id = (/[?&]v=([^&]+)/.exec(q) || [])[1] || '';
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
  }
  function youtubeEntry(id, d) {
    var ok = !!(d && typeof d === 'object' && d.title);
    return { t: Date.now(), ok: true, yt: 1, fb: ok ? 0 : 1,
      title: ok ? String(d.title).slice(0, 120) : 'YouTube 동영상',
      desc: ok ? String(d.author_name || '').slice(0, 200) : '',
      image: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', site: 'YouTube' };
  }
  function trimLink(u) {
    var s = String(u || '');
    // 문장 끝 문장부호·닫는 괄호(여는 괄호가 없을 때)는 주소에서 뺀다
    for (;;) {
      var last = s.charAt(s.length - 1);
      if (/[.,!?;:…'"”’」』>\]]/.test(last)) { s = s.slice(0, -1); continue; }
      if (last === ')' && (s.split('(').length - 1) < (s.split(')').length - 1)) { s = s.slice(0, -1); continue; }
      break;
    }
    return s;
  }
  function linksOf(text) {
    var out = [], m;
    LINK_RE.lastIndex = 0;
    while ((m = LINK_RE.exec(String(text || '')))) {
      var u = trimLink(m[0]);
      if (u.length > 10) out.push({ url: u, index: m.index });
    }
    return out;
  }
  function firstLinkOf(text) {
    var l = linksOf(text);
    return l.length ? l[0].url : '';
  }
  function linkifyText(text) {
    var t = String(text || '');
    var parts = [], pos = 0;
    linksOf(t).forEach(function (l) {
      if (l.index > pos) parts.push(t.slice(pos, l.index));
      parts.push(h('a', {
        className: 'msg-link', text: l.url,
        attrs: { href: l.url, target: '_blank', rel: 'noopener noreferrer' }
      }));
      pos = l.index + l.url.length;
    });
    if (pos < t.length) parts.push(t.slice(pos));
    return parts;
  }
  function linkCache() {
    if (linkPrev.cache) return linkPrev.cache;
    var c = {};
    try { c = JSON.parse(readLS(LS_LINK_PREVIEW) || '{}') || {}; } catch (e) { c = {}; }
    if (!c || typeof c !== 'object') c = {};
    linkPrev.cache = c;
    linkPrev.offUntil = Number(c.__off) || 0;
    return c;
  }
  function linkCacheSave() {
    var c = linkCache();
    var keys = Object.keys(c).filter(function (k) { return k !== '__off'; });
    if (keys.length > LINK_CACHE_MAX) {
      keys.sort(function (a, b) { return (Number(c[a].t) || 0) - (Number(c[b].t) || 0); });
      keys.slice(0, keys.length - LINK_CACHE_MAX).forEach(function (k) { delete c[k]; });
    }
    c.__off = linkPrev.offUntil || 0;
    try { writeLS(LS_LINK_PREVIEW, JSON.stringify(c)); } catch (e) { /* 저장 공간이 없으면 다음에 다시 묻는다 */ }
  }
  function linkEntry(url) {
    var e = linkCache()[url];
    if (!e || typeof e !== 'object') return null;
    if (!e.yt && youtubeId(url)) return null; // v1.9.36: 예전 서버 함수로 받은(대개 실패한) 유튜브 결과는 다시 묻는다
    var ttl = (e.ok && !e.fb) ? LINK_OK_TTL : LINK_FAIL_TTL;
    if (Date.now() - (Number(e.t) || 0) > ttl) return null;
    return e;
  }
  function safeHttpsUrl(v) {
    var s = String(v || '');
    return /^https:\/\/[^\s"'<>]+$/i.test(s) && s.length <= 1000 ? s : '';
  }
  function linkCardFor(url, it) {
    var e = linkEntry(url);
    if (!e) {
      if (it && !it._archived) queueLinkPreview(url, Number(it.createdAt) || 0);
      return null;
    }
    if (!e.ok || !(e.title || e.desc)) return null;
    var img = safeHttpsUrl(e.image);
    return h('a', {
      className: 'link-card' + (img ? ' with-img' : ''),
      attrs: { href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': (e.title || url) + ' 링크 열기' }
    }, [
      img ? h('img', { className: 'link-card-img', attrs: { src: img, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' },
        on: { error: function () { if (this.parentNode) this.parentNode.removeChild(this); } } }) : null,
      h('span', { className: 'link-card-text' }, [
        e.title ? h('span', { className: 'link-card-title', text: String(e.title).slice(0, 120) }) : null,
        e.desc ? h('span', { className: 'link-card-desc', text: String(e.desc).slice(0, 200) }) : null,
        h('span', { className: 'link-card-site', text: String(e.site || '').slice(0, 60) })
      ])
    ]);
  }
  function linkPreviewOn() {
    linkCache();
    if (!syncConfigured()) return false;
    if (linkPrev.offUntil && Date.now() < linkPrev.offUntil) return false;
    if (root.navigator && navigator.onLine === false) return false;
    return true;
  }
  function queueLinkPreview(url, at) {
    if (!linkPreviewOn() && !(youtubeId(url) && linkYoutubeOn())) return false; // v1.9.36: 유튜브는 서버 함수 없이도
    if (linkPrev.asked >= LINK_SESSION_MAX) return false;
    for (var i = 0; i < linkPrev.queue.length; i++) if (linkPrev.queue[i].url === url) return false;
    if (linkPrev.current === url) return false;
    linkPrev.queue.push({ url: url, at: at || 0 });
    // 최근 쪽지의 링크부터
    linkPrev.queue.sort(function (a, b) { return b.at - a.at; });
    setTimeout(runLinkQueue, 0);
    return true;
  }
  function linkYoutubeOn() {
    linkCache();
    return !(root.navigator && navigator.onLine === false) && typeof root.fetch === 'function';
  }
  function runLinkQueue() {
    if (linkPrev.busy || !linkPrev.queue.length) return;
    if (linkPrev.asked >= LINK_SESSION_MAX) { linkPrev.queue = []; return; }
    // v1.9.36: 서버 함수를 못 쓸 때(배포 전·로컬 모드)도 유튜브 링크는 폰이 바로 읽는다
    if (!linkPreviewOn()) linkPrev.queue = linkPrev.queue.filter(function (j) { return youtubeId(j.url) && linkYoutubeOn(); });
    if (!linkPrev.queue.length) return;
    var job = linkPrev.queue.shift();
    linkPrev.busy = true;
    linkPrev.current = job.url;
    linkPrev.asked += 1;
    var yt = youtubeId(job.url);
    var work = yt ? runYoutubePreview(job.url, yt) : runServerPreview(job);
    work.then(function () {
      linkPrev.busy = false;
      linkPrev.current = '';
      setTimeout(runLinkQueue, 0);
    });
  }
  function runYoutubePreview(url, id) {
    var o = 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id);
    return fetchJSON(o, { method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer' }, 8000).then(function (res) {
      return (res && res.ok && res.data) || null;
    }, function () { return null; }).then(function (d) {
      linkCache()[url] = youtubeEntry(id, d);
      linkCacheSave();
      paintLinkNotes(url);
    });
  }
  function runServerPreview(job) {
    return fetchJSON(sbBase() + '/functions/v1/' + LINK_PREVIEW_FN, {
      method: 'POST', headers: sbHeaders(), body: JSON.stringify({ url: job.url })
    }, 8000).then(function (res) {
      if (res && res.status === 404) { // 함수가 아직 없다
        linkPrev.offUntil = Date.now() + LINK_OFF_MS;
        linkPrev.queue = [];
        linkCacheSave();
        return;
      }
      var d = (res && res.ok && res.data) || null;
      var ok = !!(d && d.ok);
      linkCache()[job.url] = ok
        ? { t: Date.now(), ok: true, title: String(d.title || '').slice(0, 120), desc: String(d.desc || '').slice(0, 200),
            image: safeHttpsUrl(d.image), site: String(d.site || '').slice(0, 60) }
        : { t: Date.now(), ok: false };
      linkCacheSave();
      if (ok) paintLinkNotes(job.url);
    }, function () {
      linkCache()[job.url] = { t: Date.now(), ok: false };
      linkCacheSave();
    });
  }
  /* 미리보기가 도착하면 그 링크가 든 말풍선만 다시 그린다(맨 아래를 보고 있었으면 맨 아래 유지). */
  function paintLinkNotes(url) {
    if (ui.tab !== 'notes') return 0;
    var atEnd = chatAtEnd();
    var n = 0;
    (board.notes || []).forEach(function (it) {
      if (!it || it.deleted || !it.text || firstLinkOf(it.text) !== url) return;
      chatKeepScroll = true;
      try { if (paintNoteNode(it)) n++; } finally { chatKeepScroll = false; }
    });
    if (n && atEnd) scrollChatToEnd();
    return n;
  }

  /* ================= 새 메시지 ↓ (v1.8.73) =================
     위로 올려 지난 대화를 보는 동안 상대 쪽지가 오면 입력줄 위에 '새 메시지' 띠를 띄운다.
     누르면 맨 아래로 내려가고, 직접 맨 아래까지 내려가도 사라진다. */
  function showNewBelow(item) {
    var btn = $id('noteNewBelow');
    if (!btn || !item) return false;
    if (ui.tab !== 'notes') return false;
    if (chatAtEnd()) return false;
    var who = $id('noteNewBelowWho'), txt = $id('noteNewBelowText');
    if (who) who.textContent = String(item.author || '');
    if (txt) txt.textContent = notePreviewText(item, 30) || '새 메시지';
    btn.hidden = false;
    ui.newBelow = String(item.id || '');
    return true;
  }
  function hideNewBelow() {
    var btn = $id('noteNewBelow');
    if (btn) btn.hidden = true;
    ui.newBelow = '';
  }
  function latestPeerNote(b) {
    var best = null;
    ((b || board).notes || []).forEach(function (it) {
      if (!it || it.deleted || it.author === cfg.user) return;
      if (!best || (Number(it.createdAt) || 0) > (Number(best.createdAt) || 0)) best = it;
    });
    return best;
  }

  function noteItemNode(it) {
    var mine = it.author === cfg.user;
    var other = OTHER[cfg.user] || '';
    var meta = noteMetaNode(it, mine, other);
    /* v1.8.33: 사진이 준비되기 전에 보낸 쪽지는 blob:까지 담은 화면용 목록으로 그린다. */
    var live = pendingSendOf(it.id);
    /* v1.8.46: 상대가 먼저 보낸 미리보기 말풍선은 작은 미리보기 사진(없는 칸은 ⏳)으로 그린다.
       아래에서는 live와 똑같이 '보드 밖 말풍선'으로 다룬다(메뉴·답장 없음). */
    if (!live && peerPreviews.length) live = peerPreviewOf(it.id);
    var photos = !live ? C.notePhotos(it)
      : (live.thumbs ? live.thumbs.slice() : pendingSendPhotos(live));
    var quizCard = (it.quiz && !live) ? quizBubbleCard(it, mine) : null; // v1.9.22: 그림 퀴즈는 사진·글 대신 퀴즈 카드
    if (quizCard) photos = [];
    var stkArt = (!quizCard && !it.loc) ? stickerBubbleArt(it) : null; // v1.9.25: 이모티콘은 말풍선 없이 크게
    if (stkArt) photos = [];
    var bubbleKids = [];
    // v1.8.19: 답장이면 말풍선 맨 위에 인용 블록(누르면 원본으로 이동)
    if (it.replyTo) {
      var rx = it.replyTo;
      bubbleKids.push(h('button', {
        className: 'msg-quote',
        attrs: { type: 'button', 'data-quote': rx.id, 'aria-label': rx.author + ' 님의 채팅으로 이동' },
        on: { click: function () { scrollToNote(rx.id); } }
      }, [
        h('span', { className: 'q-who', text: rx.author }),
        h('span', { className: 'q-text', text: quotePreview(rx) })
      ]));
    }
    if (photos.length > 1) {
      // v1.8.13: 여러 장이면 말풍선 안 격자(2~3열)로, 장마다 누르면 그 사진이 크게 열린다
      // v1.8.14: 크게 보기에서 ‹ ›·손가락 넘김으로 이웃 사진을 이어서 본다(묶음 전체를 넘긴다)
      // v1.8.33: 아직 변환 중인 칸은 빈 자리(⏳)로 두어 장수·순서를 지킨다.
      bubbleKids.push(h('div', { className: 'msg-photos', attrs: { 'data-count': photos.length } },
        photos.map(function (src, idx) {
          if (!src) return photoWaitingTile(idx);
          var tile = photoThumb(src, it.author + ' 님 사진 ' + (idx + 1), photos, idx, !!live);
          return live ? tile : applyPhotoPlaceholder(tile, photoPlaceholderOf(it.id, idx)); // v1.8.55
        })));
    } else if (photos.length === 1) {
      var one = photos[0]
        ? naturalThumb(photoThumb(photos[0], it.author + ' 님 사진', undefined, 0, !!live), photos[0]) // v1.9.23: 한 장은 잘리지 않게
        : photoWaitingTile(0);
      bubbleKids.push((!live && photos[0]) ? applyPhotoPlaceholder(one, photoPlaceholderOf(it.id, 0)) : one); // v1.8.55
    }
    // v1.8.73: 글 속 링크는 누르면 열리고, 첫 링크는 미리보기 카드(제목·사진)를 말풍선 안에 붙인다.
    if (stkArt) bubbleKids.push(stkArt);
    var locCard = it.loc ? locBubbleCard(it) : (quizCard || stkArt || null); // v1.8.94: 위치 쪽지는 글(예전 앱용) 대신 위치 카드 · v1.9.22 퀴즈 카드도 같은 자리
    if (locCard && !stkArt) bubbleKids.push(locCard);
    var link = (it.text && !locCard) ? firstLinkOf(it.text) : '';
    if (it.text && !locCard) bubbleKids.push(link
      ? h('div', { className: 'body' }, linkifyText(it.text))
      : h('div', { className: 'body', text: it.text }));
    var card = link ? linkCardFor(link, it) : null;
    if (card) bubbleKids.push(card);
    var bubble = h('div', { className: 'bubble' + (photos.length ? ' photo' : '') + (photos.length && !it.text && !rx ? ' photo-only' : '') + (card ? ' has-link' : '') + (locCard ? (stkArt ? ' has-sticker' : (quizCard ? ' has-quiz' : ' has-loc')) : '') }, bubbleKids);
    /* v1.8.20: 꾹 누르면(0.45초) 이 쪽지의 이모지 고르개가 열린다.
       v1.8.30: 좌우로 밀면 답장 — 미는 동안 뒤에 ↩ 힌트가 보이도록 말풍선을 감싼다.
       v1.8.33: 아직 보드에 없는 전송 준비 중인 말풍선은 메뉴·답장을 달지 않는다. */
    // v1.8.51: 보관 쪽지는 보드에 없어 메뉴·답장·반응을 달지 않는다(읽기 전용).
    if (!live && !it._archived) bindBubbleLongPress(bubble, it.id);
    var bubbleWrap = h('div', { className: 'bubble-wrap' }, [
      h('span', { className: 'msg-swipe-hint', text: '↩', attrs: { 'aria-hidden': 'true' } }),
      bubble
    ]);
    var row = h('div', { className: 'msg-row' }, mine ? [meta, bubbleWrap] : [bubbleWrap, meta]);
    var kids = [];
    if (!mine) kids.push(avatarBtn(it.author, 'msg-av')); // v1.9.40: 상대 프로필 사진(묶음 첫 말풍선에만 보임)
    if (!mine) kids.push(h('div', { className: 'msg-who', text: it.author }));
    kids.push(row);
    kids.push(renderNoteReactions(it));
    var qweek = quizCard ? quizWeekLine(it) : null; // v1.9.22: 맞힌 퀴즈 아래 그 주 맞힌 수
    if (qweek) kids.push(qweek);
    return h('div', {
      className: 'msg ' + (mine ? 'mine' : 'theirs') + (it._archived ? ' archived' : ''),
      attrs: { 'data-note-id': it.id, 'data-g': chatGroupKey(it) } // v1.9.39: 같은 사람·같은 분 묶기
    }, kids);
  }

  /* ---- v1.9.39: 이어 보낸 메시지 묶기(카톡처럼) ----
     같은 사람이 같은 분(오전 10:15 같은 시각 글자가 같음)에 이어 보낸 말풍선은
       · 상대 이름(msg-who)을 첫 말풍선에만 — 뒤의 것은 .cont(이름 감춤·간격 좁힘)
       · 시각은 마지막 말풍선에만 — 앞의 것은 .tgrp(시각 감춤, 전송·읽음 표시는 그대로)
     사이에 날짜 구분선이 있거나 사람·분이 바뀌면 새 묶음. 목록을 그린 뒤·말풍선 1개를 붙이거나 바꾼 뒤
     목록을 한 번 훑어 표시만 다시 맞춘다(말풍선을 다시 만들지 않는다). */
  function chatGroupKey(it) {
    return String((it && it.author) || '') + '|' + chatDayKey(it && it.createdAt) + '|' + chatTime(it && it.createdAt);
  }
  function setCls(el, cls, on) {
    if (!el || !el.classList) return;
    if (on) { if (!el.classList.contains(cls)) el.classList.add(cls); } else if (el.classList.contains(cls)) el.classList.remove(cls);
  }
  function regroupChat() {
    var box = $id('noteList');
    if (!box || !box.children) return 0;
    var kids = box.children, prev = null, n = 0;
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      var g = el && el.getAttribute ? el.getAttribute('data-g') : null;
      if (!g || !el.getAttribute('data-note-id')) { // 날짜 구분선·입력 중 말풍선 등 → 묶음 끊김
        if (prev) setCls(prev, 'tgrp', false);
        prev = null;
        continue;
      }
      var same = !!prev && prev.getAttribute('data-g') === g;
      setCls(el, 'cont', same);
      if (prev) setCls(prev, 'tgrp', same);
      if (same) n++;
      prev = el;
    }
    if (prev) setCls(prev, 'tgrp', false);
    return n;
  }

  function renderNotes() {
    var box = $id('noteList');
    if (!box) return;
    // 답장 인용 미리보기는 보드가 바뀔 때마다 같이 맞춘다(원본이 지워져도 막대는 그대로).
    renderReplyBar();
    prunePeerPreviews(); // v1.8.46: 진짜 쪽지가 이미 들어온 미리보기는 정리
    // 오래된 것부터 아래로 쌓는다(맨 아래가 최신).
    var all = visible(board.notes).slice();
    /* v1.8.51: '이전 대화 더 보기'로 불러온 보관 쪽지(읽기 전용)도 같은 흐름에 시간 순서로 그린다. */
    var av = archiveViewNow();
    var hasArchive = !!(av.room && C.archiveBefore(board));
    if (av.items.length) {
      var inBoard = {};
      all.forEach(function (x) { inBoard[x.id] = true; });
      av.items.forEach(function (x) { if (!inBoard[x.id]) all.push(x); });
    }
    all.sort(function (a, b) {
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
    var q = String(ui.noteQuery || '').trim();
    /* v1.8.33: 사진이 아직 변환·업로드 중인 내 쪽지도 같은 목록에 시간 순서대로 그린다.
       (검색 중에는 보드에 없는 쪽지라 넣지 않는다) */
    if (!q) {
      // v1.8.46: 상대가 먼저 보낸 사진 쪽지 미리보기도 함께
      transientNoteItems().forEach(function (t) { all.push(t); });
      all.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    }
    // v1.8.24: 검색창이 열려 있으면 검색어에 맞는 쪽지만 그린다(닫으면 전체로 돌아온다).
    var list = C.searchNotes(all, q);
    /* v1.9.52: 그림 퀴즈의 정답을 쓰는 중이면 그 칸은 떼지 않고 둘레만 새로 그린다(키보드가 내려가지 않게) */
    var typing = document.activeElement;
    if (!list.length || !typing || !typing._quizSig || !box.contains || !box.contains(typing)) typing = null;
    var out = typing ? h('div') : box, top = box.scrollTop;
    if (!typing) clear(box);
    // v1.8.21: 고르개가 열려 있으면 목록 아래에 여유를 둬, 맨 아래 쪽지의 고르개도
    // 입력줄 위로 끝까지 올라와 온전히 보이게 한다(아래 .chat.has-picker 규칙).
    box.className = 'chat' + (list.length ? ' filled' : '') + (ui.reactOpen ? ' has-picker' : '');
    var count = $id('noteCount');
    var shown = list.filter(function (x) { return !x._archived; }).length;
    if (count) count.textContent = shown ? shown + '개' : '';
    var searchCount = $id('noteSearchCount');
    if (searchCount) searchCount.textContent = ui.searchOpen && q ? list.length + '건' : '';

    if (!list.length) {
      box.appendChild(q
        ? emptyBox('검색 결과가 없어요', '“' + q + '”에 맞는 채팅이 없어요.')
        : emptyBox('아직 채팅이 없어요', '짧은 한마디를 남겨 보세요.'));
      // v1.9.6: 빈 채팅 화면에 우리 둘 도트 캐릭터
      if (!q) { var cpn = coupleChatNode(); var eb = box.lastChild; if (cpn && eb) { eb.insertBefore(cpn, eb.firstChild); coupleMountChat(); } }
      // v1.8.23: 쪽지가 하나도 없어도 상대가 쓰는 중이면 맨 아래에 입력중 말풍선을 보여 준다.
      if (!q) renderTypingBubble();
      return;
    }
    var lastDay = '';
    list.forEach(function (it) {
      var key = chatDayKey(it.createdAt);
      if (key !== lastDay) {
        lastDay = key;
        out.appendChild(chatDayNode(it));
      }
      out.appendChild(noteItemNode(it));
    });
    if (typing) {
      var mark = Array.prototype.filter.call(out.querySelectorAll('.msg-quiz-guess input'), function (x) { return x._quizSig === typing._quizSig; })[0];
      if (!mark || !fillAround(box, out, typing, mark)) {
        typing = null;
        clear(box);
        while (out.firstChild) box.appendChild(out.firstChild);
      }
    }
    regroupChat(); // v1.9.39
    // v1.8.23: 상대가 입력 중이면 말풍선 흐름의 맨 끝에 '...' 말풍선을 붙인다(새 쪽지가 오면 자동 해제).
    renderTypingBubble();
    if (typing) box.scrollTop = top; // 정답을 쓰던 자리 그대로
    else if (!chatKeepScroll) scrollChatToEnd();
    if (!q && hasArchive) archiveFillIfShort(box); // v1.8.52
  }

  /* ================= 말풍선 1개만 붙이기·고치기 (v1.8.32) =================
     받은 쪽지·반응 한 건 때문에 보드 전체를 재정규화하고 네 탭을 모두 다시 그리면,
     보드가 커질수록(사진 포함 600KB대) 화면이 늦게 뜬다. 그래서 지금 보고 있는 채팅 탭에서
     목록 끝에 붙는 새 쪽지는 말풍선 1개만 붙이고, 반응은 그 쪽지의 반응 칸만 바꾼다.
     조건이 맞지 않으면(검색 중·중간에 끼는 쪽지·목록이 비어 있음) 예전처럼 renderNotes로 돌아간다. */

  /* 이전 노드를 새 노드로 바꿔 끼운다(브라우저 API가 없으면 실패로 알린다) */
  function replaceNode(oldNode, newNode) {
    var parent = oldNode && oldNode.parentNode;
    if (!parent || !newNode) return false;
    if (typeof parent.replaceChild === 'function') {
      parent.replaceChild(newNode, oldNode);
      return true;
    }
    if (typeof parent.insertBefore === 'function') {
      parent.insertBefore(newNode, oldNode);
      parent.removeChild(oldNode);
      return true;
    }
    return false;
  }

  function paintNoteCount() {
    var count = $id('noteCount');
    if (!count) return false;
    // v1.8.33: 전송 준비 중인 쪽지도 센다 · v1.8.46: 상대 미리보기도
    var n = visible(board.notes).length + pendingSends.length + peerPreviews.length;
    count.textContent = n ? n + '개' : '';
    return true;
  }

  /* 목록에 그려진 마지막 쪽지의 날짜 구분(새 날짜면 구분선을 먼저 붙인다) */
  function lastDayKeyOf(nodes) {
    if (!nodes || !nodes.length) return '';
    var id = nodes[nodes.length - 1].getAttribute('data-note-id');
    var it = findItem('notes', id);
    // v1.8.33: 아직 보드에 없는 전송 준비 중인 쪽지도 마지막 쪽지가 될 수 있다.
    if (!it) it = transientNoteOf(id); // v1.8.46: 상대 미리보기도
    return it ? chatDayKey(it.createdAt) : '';
  }

  /* 새 쪽지가 목록의 맨 끝(가장 최근)인지 — 중간에 끼면 순서를 지켜 전체를 다시 그린다. */
  function isNewestNote(it) {
    var list = visible(board.notes);
    var mine = Number(it.createdAt) || 0;
    var i;
    for (i = 0; i < list.length; i++) {
      if (!list[i] || String(list[i].id) === String(it.id)) continue;
      if ((Number(list[i].createdAt) || 0) > mine) return false;
    }
    // v1.8.33: 전송 준비 중인 내 쪽지도 목록에 있으니 함께 본다.
    // v1.8.46: 상대 미리보기도 목록에 있으니 함께 본다.
    var extra = transientNoteItems();
    for (i = 0; i < extra.length; i++) {
      if (String(extra[i].id) === String(it.id)) continue;
      if ((Number(extra[i].createdAt) || 0) > mine) return false;
    }
    return true;
  }

  /* 채팅 탭에서 목록 끝에 말풍선 1개만 붙인다(붙였으면 true).
     목록의 말풍선은 한 번만 훑어(중복·마지막 날짜 확인) DOM 탐색을 줄인다. */
  /* v1.9.10: 새 말풍선은 '입력 중' 말풍선(있으면) 앞에 붙인다 */
  function putBeforeTyping(box, node) {
    if (!node) return;
    var ty = typingNodeNow();
    if (ty && ty.parentNode === box && box.insertBefore) box.insertBefore(node, ty);
    else box.appendChild(node);
  }

  function appendNoteNode(it) {
    var box = $id('noteList');
    if (!box || !box.appendChild || !it) return false;
    if (ui.tab !== 'notes') return false;                        // 다른 탭을 보고 있으면 지금 그리지 않는다
    if (String(ui.noteQuery || '').trim() || ui.searchOpen) return false; // 검색 중이면 목록이 걸러져 있다
    if (!box.querySelectorAll) return false;
    var nodes = box.querySelectorAll('.msg[data-note-id]');
    if (!nodes.length) return false;                             // 빈 목록·안내문은 전체 다시 그리기
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].getAttribute('data-note-id') === String(it.id)) return false; // 이미 있는 쪽지
    }
    if (!isNewestNote(it)) return false;                         // 순서를 지켜야 하면 전체 다시 그리기
    // v1.9.10: '입력 중' 말풍선이 떠 있으면 그 앞에 넣는다(늘 맨 끝은 '입력 중')
    putBeforeTyping(box, chatDayKey(it.createdAt) !== lastDayKeyOf(nodes) ? chatDayNode(it) : null);
    putBeforeTyping(box, msgEnter(noteItemNode(it))); // v1.8.76
    regroupChat(); // v1.9.39: 앞 말풍선과 같은 묶음이면 앞의 시각을 감춘다
    paintNoteCount();
    if (!chatKeepScroll) scrollChatToEnd();
    return true;
  }

  /* v1.8.85: 방금 달린 반응 칩을 통 튀긴다. */
  function popReactChip(id, emoji) {
    var wraps = document.querySelectorAll ? document.querySelectorAll('.msg-react') : [];
    for (var i = 0; i < wraps.length; i++) {
      if (wraps[i].getAttribute('data-react-for') !== String(id)) continue;
      var chips = wraps[i].querySelectorAll('.react-chip');
      for (var j = 0; j < chips.length; j++) {
        if (chips[j].getAttribute('data-emoji') === emoji) return boing(chips[j], BOING_POP, 460);
      }
    }
    return false;
  }

  /* v1.8.76: 새로 붙는 말풍선에 '올라오며 나타나기'를 건다(CSS .msg-in, 움직임 줄이기면 CSS가 끈다). */
  function msgEnter(node) {
    if (node && node.classList) node.classList.add('msg-in');
    return node;
  }

  /* 이미 그려진 한 쪽지의 말풍선만 새 내용으로 바꾼다(수정·삭제 반영). */
  function paintNoteNode(it) {
    var node = noteNode(it && it.id);
    if (!node || !node.parentNode) return false;
    if (it.deleted) {
      node.parentNode.removeChild(node);
      regroupChat(); // v1.9.39
      paintNoteCount();
      return true;
    }
    var fresh = noteItemNode(it);
    if (!replaceNode(node, fresh)) return false;
    regroupChat(); // v1.9.39
    paintNoteCount();
    return true;
  }

  /* 전송 상태·안 읽음 표시만 바뀔 때: 그 쪽지의 시간 줄만 다시 만든다. */
  function paintNoteMeta(id) {
    var node = noteNode(id), it = findItem('notes', id);
    if (!node || !it || !node.querySelector) return false;
    var old = node.querySelector('.msg-meta');
    if (!old) return false;
    var mine = it.author === cfg.user;
    var fresh = noteMetaNode(it, mine, OTHER[cfg.user] || '');
    return replaceNode(old, fresh);
  }

  /* 반응 칸만 다시 만든다(전체 목록을 다시 그리지 않는다). */
  function paintNoteReactions(it) {
    if (!it || !it.id) return false;
    var node = noteNode(it.id);
    if (!node || !node.appendChild) return false;
    var old = node.querySelector ? node.querySelector('.msg-react') : null;
    var fresh = renderNoteReactions(it);
    if (old && old.parentNode) old.parentNode.removeChild(old);
    if (fresh) node.appendChild(fresh);
    return true;
  }

  /* ================= 사진이 준비되기 전에 보낸 쪽지 (v1.8.33) =================
     사진 변환·업로드가 끝나기 전에 전송을 눌러도 사용자를 막지 않는다.
     - 내 화면에는 고른 사진(blob: 또는 준비된 주소)으로 말풍선을 바로 띄운다.
     - 보드(board)에는 아직 넣지 않는다: 저장·DB·broadcast에 blob:이나 텅 빈 쪽지가 새지 않게.
     - 사진이 모두 준비되면 같은 id로 진짜 쪽지를 보드에 넣어 말풍선을 그 자리에서 바꾸고,
       rtSendNote·pushNoteNow(대기열)로 상대방·DB에 보낸다. */
  var pendingSends = [];

  function pendingSendOf(id) {
    var want = String(id || '');
    if (!want) return null;
    for (var i = 0; i < pendingSends.length; i++) {
      if (String(pendingSends[i].id) === want) return pendingSends[i];
    }
    return null;
  }

  /* ---- 상대가 먼저 보낸 사진 쪽지 미리보기 (v1.8.46) ----
     보드에는 넣지 않고 이 목록에만 둔다: { id, item, thumbs, timer }.
     같은 id의 진짜 쪽지가 오거나(실시간·동기화), 상대가 취소하거나, 3분이 지나면 거둔다. */
  var peerPreviews = [];
  var PEER_PREVIEW_TTL = 180000;

  /* v1.8.55: 미리보기 → 고화질로 바꿀 때 사진 칸이 잠깐 비지 않게, 미리보기를 칸의 배경으로 깔아 둔다.
     고화질 그림이 다 내려받아지면 그 위를 덮는다. 쪽지 id별로 5분만 들고 있는다(화면 전용). */
  var photoHolds = {};
  var PHOTO_HOLD_TTL = 5 * 60 * 1000;

  function holdPhotoPlaceholders(id, thumbs) {
    var list = (thumbs || []).map(function (t) { return (t && C.isDataPhoto(t)) ? t : ''; });
    if (!id || !list.some(function (t) { return !!t; })) return false;
    var key = String(id);
    if (photoHolds[key] && photoHolds[key].timer) clearTimeout(photoHolds[key].timer);
    photoHolds[key] = {
      thumbs: list,
      timer: setTimeout(function () { delete photoHolds[key]; }, PHOTO_HOLD_TTL)
    };
    return true;
  }

  function photoPlaceholderOf(id, index) {
    var hold = photoHolds[String(id || '')];
    return (hold && hold.thumbs[index]) || '';
  }

  /* 사진 칸(.thumb)에 미리보기를 배경으로 깐다(그 위에 고화질 img가 그려진다). */
  function applyPhotoPlaceholder(node, dataUrl) {
    if (!node || !node.style || !dataUrl) return node;
    try {
      node.style.backgroundImage = 'url("' + dataUrl + '")';
      node.style.backgroundSize = 'cover';
      node.style.backgroundPosition = 'center';
    } catch (e) { /* 무시 */ }
    return node;
  }

  function peerPreviewOf(id) {
    var want = String(id || '');
    if (!want) return null;
    for (var i = 0; i < peerPreviews.length; i++) {
      if (String(peerPreviews[i].id) === want) return peerPreviews[i];
    }
    return null;
  }

  /* 목록에서 미리보기 하나를 뺀다(말풍선은 건드리지 않는다). 뺐으면 그 항목. */
  function takePeerPreview(id) {
    var pv = peerPreviewOf(id);
    if (!pv) return null;
    peerPreviews.splice(peerPreviews.indexOf(pv), 1);
    if (pv.timer) { clearTimeout(pv.timer); pv.timer = 0; }
    holdPhotoPlaceholders(pv.id, pv.thumbs); // v1.8.55: 진짜 쪽지의 고화질이 뜰 때까지 밑에 깐다
    return pv;
  }

  /* 미리보기를 빼고 화면의 말풍선도 지운다. */
  function dropPeerPreview(id) {
    var pv = takePeerPreview(id);
    if (!pv) return false;
    if (findItem('notes', pv.id)) return true;     // 진짜 쪽지가 이미 그 자리에 있다
    var node = noteNode(pv.id);
    if (node && node.parentNode) node.parentNode.removeChild(node);
    paintNoteCount();
    return true;
  }

  /* 보드에 같은 id의 진짜 쪽지가 들어온 미리보기는 정리한다(전체 동기화로 먼저 들어온 경우). */
  function prunePeerPreviews() {
    if (!peerPreviews.length) return 0;
    var n = 0;
    peerPreviews.slice().forEach(function (pv) {
      if (findItem('notes', pv.id)) { takePeerPreview(pv.id); n++; }
    });
    return n;
  }

  function clearPeerPreviews() {
    peerPreviews.slice().forEach(function (pv) { takePeerPreview(pv.id); });
  }

  /* 상대가 보낸 미리보기 → 보드에 넣지 않고 말풍선만 바로 띄운다. */
  function rtOnPeerNotePreview(data) {
    if (!data || typeof data !== 'object') return false;
    var who = String(data.user || '');
    if (who !== '모고도리' && who !== '도리') return false; // 아는 사용자만
    if (who === cfg.user) return false;                    // 내 신호(다른 기기)는 무시
    var raw = data.item;
    if (!raw || typeof raw !== 'object') return false;
    var thumbs = (Array.isArray(data.thumbs) ? data.thumbs : []).slice(0, C.NOTE_PHOTOS_MAX).map(function (t) {
      var s = C.safePhoto(t);
      return (s && C.isDataPhoto(s) && s.length <= PREVIEW_MAX_LEN) ? s : '';
    });
    var real = thumbs.filter(function (t) { return !!t; });
    // id·글·답장 인용은 실시간 쪽지와 같은 관문(C.safeNote)으로 거른다.
    var item = C.safeNote({
      id: raw.id, author: who, text: raw.text, replyTo: raw.replyTo,
      createdAt: raw.createdAt, updatedAt: raw.updatedAt || raw.createdAt,
      photo: real[0] || '', photos: real
    });
    if (!item || item.author !== who) return false;
    if (findItem('notes', item.id) || peerPreviewOf(item.id)) return false; // 진짜 쪽지가 이미 왔다
    if (!thumbs.length && !item.text) return false;
    var pv = { id: item.id, item: item, thumbs: thumbs, timer: 0 };
    pv.timer = setTimeout(function () { pv.timer = 0; dropPeerPreview(pv.id); }, PEER_PREVIEW_TTL);
    peerPreviews.push(pv);
    var atEnd = chatAtEnd();
    rtHidePeerTyping(); // 새 쪽지가 오는 중이니 '...' 말풍선은 지운다
    chatKeepScroll = !atEnd;
    try {
      if (!appendNoteNode(item)) renderNotes();
    } finally { chatKeepScroll = false; }
    return true;
  }

  function rtOnPeerPreviewDrop(data) {
    if (!data || typeof data !== 'object') return false;
    var who = String(data.user || '');
    if (!who || who === cfg.user) return false;
    var pv = peerPreviewOf(data.id);
    if (!pv || pv.item.author !== who) return false;
    return dropPeerPreview(pv.id);
  }

  /* 화면에만 있는(보드 밖) 쪽지 — 내 전송 준비 중 + 상대 미리보기 */
  function transientNoteItems() {
    var out = pendingSends.map(pendingSendItem);
    peerPreviews.forEach(function (pv) { out.push(pv.item); });
    return out;
  }

  function transientNoteOf(id) {
    var p = pendingSendOf(id);
    if (p) return pendingSendItem(p);
    var pv = peerPreviewOf(id);
    return pv ? pv.item : null;
  }

  /* 전송 준비 중인 쪽지를 화면에 그릴 모양으로 — 사진은 지금 각 칸의 화면용 주소 */
  function pendingSendItem(entry) {
    return {
      id: entry.id,
      author: cfg.user,
      text: entry.text,
      createdAt: entry.createdAt,
      updatedAt: entry.createdAt,
      replyTo: entry.reply || null
    };
  }

  /* 말풍선 안 사진 칸들 — 아직 변환 중인 칸은 ''자리(자리표시)로 남겨 장수·순서를 지킨다. */
  function pendingSendPhotos(entry) {
    var out = [];
    (entry.slots || []).forEach(function (s) {
      if (!s || s.failed || s.dropped) return;
      out.push((s.src && !s.broken) ? s.src : '');
    });
    return out.slice(0, C.NOTE_PHOTOS_MAX);
  }

  function pendingSendUsesSlot(slot) {
    if (!slot) return false;
    for (var i = 0; i < pendingSends.length; i++) {
      if (pendingSends[i].slots.indexOf(slot) >= 0) return true;
    }
    return false;
  }

  /* 미리보기에서 뺀 칸을, 이미 보낸(전송 준비 중인) 쪽지에서도 뺀다. */
  function dropSlotFromPendingSends(slot) {
    if (!slot) return false;
    var hit = false;
    pendingSends.forEach(function (entry) {
      var i = entry.slots.indexOf(slot);
      if (i < 0) return;
      entry.slots.splice(i, 1);
      hit = true;
      paintPendingSend(entry);
    });
    return hit;
  }

  /* 사진이 준비되기 전에 보낸 쪽지를 화면에 붙이고, 모든 칸이 끝나면 실제 전송으로 넘긴다. */
  function startPendingSend(text, slots, reply) {
    var entry = {
      id: C.newId(),
      text: text,
      reply: reply || null,
      createdAt: Date.now(),
      slots: (slots || []).slice()
    };
    pendingSends.push(entry);
    perfSendStart(entry.id);            // A~E의 0점(전송 버튼을 누른 직후)
    if (!appendPendingSend(entry)) renderNotes();
    renderBadges();
    renderSummary();
    perfMark(entry.id, 'A');            // A: 버튼 → 내 화면에 말풍선
    sendNotePreview(entry);             // v1.8.46: 상대 화면에도 작은 미리보기를 먼저 띄운다
    Promise.all(entry.slots.map(function (s) {
      return (s && s.done) ? s.done : Promise.resolve('');
    })).then(function () { finishPendingSend(entry); }, function () { finishPendingSend(entry); });
    return entry;
  }

  /* ================= 사진 쪽지 미리보기 먼저 보내기 (v1.8.46) =================
     예전에는 사진 변환(HEIC면 1~3초)과 업로드가 모두 끝나야 상대 폰에 쪽지가 갔다.
     이제 전송을 누르면 각 사진의 작은 미리보기(320px·수십 KB data:)와 글을
     'note_preview' 신호로 먼저 보낸다. 상대 화면에는 흐린 사진이 곧바로 뜨고,
     진짜 쪽지('note')가 오면 같은 id의 말풍선이 고화질로 바뀐다.
     - 보내는 것은 data:만이다(blob:은 절대 내보내지 않는 v1.8.33 규칙 그대로).
     - 받는 쪽은 미리보기를 보드·폰 저장·DB에 넣지 않는다(화면 전용).
     - 예전 버전 앱은 모르는 신호라 그냥 무시한다(지금처럼 진짜 쪽지만 받는다). */
  /* v1.8.55: 미리보기를 320px → 640px로 키웠다(고화질이 오기 전에도 흐릿하지 않게).
     한 신호 예산(PREVIEW_BUDGET)을 장수로 나눠, 넘치면 480 → 320 → 240px로 줄인다. */
  var PREVIEW_STEPS = [[640, 0.7], [480, 0.62], [320, 0.6], [240, 0.5]];
  var PREVIEW_MAX_LEN = 120000;    // 한 장 data URL 최대 길이(약 90KB)
  var PREVIEW_BUDGET = 180000;     // 한 신호에 싣는 사진 전체 길이(Realtime 메시지 한도보다 넉넉히 작게)
  var PREVIEW_WAIT = 800;          // 썸네일이 아직이면 이만큼만 기다리고 보낸다(ms)

  /* 약속이 ms 안에 끝나지 않으면(또는 실패하면) fallback 값으로 끝낸다.
     v1.8.60: 예전 이름은 withTimeout이었는데, 아래 푸시 알림 쪽에 같은 이름의 '시간이 지나면 실패' 함수가
     있어 그쪽이 이 함수를 덮어썼다(나중 선언이 이김). 그래서 기다렸다 넘어가야 할 곳이 모두 실패로 끝나,
     HEIC 썸네일이 0.7초를 넘기면 느린 예비 변환기(heic2any)로 가고, 미리보기 준비가 늦으면 미리보기를
     아예 보내지 않았다. 이름을 나눠 둘 다 제 역할을 하게 했다. */
  function withTimeoutOr(p, ms, fallback) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve(fallback); } }, ms);
      Promise.resolve(p).then(function (v) {
        if (done) return;
        done = true; clearTimeout(timer); resolve(v);
      }, function () {
        if (done) return;
        done = true; clearTimeout(timer); resolve(fallback);
      });
    });
  }

  /* 화면에 그릴 수 있는 주소(blob:·data:·https:) → 미리보기 data URL(maxLen 이하). 못 하면 ''. */
  function makePreviewData(src, maxLen) {
    var limit = Math.min(PREVIEW_MAX_LEN, Number(maxLen) > 0 ? Number(maxLen) : PREVIEW_MAX_LEN);
    return new Promise(function (resolve) {
      if (!src || !root.Image || !document.createElement) { resolve(''); return; }
      var img = new root.Image();
      var settled = false;
      function finish(v) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(v);
      }
      var timer = setTimeout(function () { finish(''); }, 2000);
      img.onload = function () {
        var out = '';
        try {
          for (var k = 0; k < PREVIEW_STEPS.length; k++) {
            out = drawPhoto(img, PREVIEW_STEPS[k][0], PREVIEW_STEPS[k][1]);
            if (out && out.length <= limit) break;
          }
        } catch (e) { out = ''; }
        out = C.safePhoto(out);
        finish((out && C.isDataPhoto(out) && out.length <= limit) ? out : '');
      };
      img.onerror = function () { finish(''); };
      try { img.src = src; } catch (e) { finish(''); }
    });
  }

  /* 칸 하나의 미리보기 data URL — HEIC면 내장 썸네일을 잠깐 기다린다. */
  function slotPreviewData(slot, maxLen) {
    if (!slot || slot.failed || slot.dropped) return Promise.resolve('');
    var wait = (slot.heic && slot.thumbDone && !slot.src) ? slot.thumbDone : Promise.resolve('');
    return withTimeoutOr(wait, PREVIEW_WAIT, '').then(function () {
      var src = (slot.src && !slot.broken) ? slot.src : '';
      return src ? withTimeoutOr(makePreviewData(src, maxLen), 2500, '') : '';
    });
  }

  /* 전송 준비 중인 쪽지의 미리보기를 상대에게 보낸다(연결돼 있을 때만, 한 번). */
  function sendNotePreview(entry) {
    if (!entry || !rtConnected()) return false;
    var slots = (entry.slots || []).filter(function (s) { return !!(s && !s.failed && !s.dropped); })
      .slice(0, C.NOTE_PHOTOS_MAX);
    if (!slots.length) return false;
    var each = Math.floor(PREVIEW_BUDGET / slots.length); // v1.8.55: 장수만큼 예산을 나눈다
    Promise.all(slots.map(function (s) { return slotPreviewData(s, each); })).then(function (thumbs) {
      if (pendingSends.indexOf(entry) < 0) return; // 그사이 다 끝나 진짜 쪽지가 이미 갔다
      var used = 0;
      thumbs = thumbs.map(function (t) {
        if (!t || used + t.length > PREVIEW_BUDGET) return '';
        used += t.length;
        return t;
      });
      if (!entry.text && !used) return;            // 보여 줄 것이 없다 — 진짜 쪽지를 기다리게 둔다
      holdPhotoPlaceholders(entry.id, thumbs);     // v1.8.55: 내 화면도 고화질이 뜰 때까지 이걸 밑에 깐다
      var item = {
        id: entry.id, author: cfg.user, text: entry.text,
        createdAt: entry.createdAt, updatedAt: entry.createdAt
      };
      if (entry.reply) item.replyTo = entry.reply;
      if (rtBroadcast('note_preview', { user: cfg.user, item: item, thumbs: thumbs, sentAt: Date.now() })) {
        entry.previewSent = true;
      }
    });
    return true;
  }

  /* 목록 끝에 전송 준비 중인 말풍선 1개를 붙인다(붙였으면 true). */
  function appendPendingSend(entry) {
    var box = $id('noteList');
    if (!box || !box.appendChild || !entry) return false;
    if (ui.tab !== 'notes') return false;
    if (String(ui.noteQuery || '').trim() || ui.searchOpen) return false;
    if (!box.querySelectorAll) return false;
    var nodes = box.querySelectorAll('.msg[data-note-id]');
    if (!nodes.length) return false;                  // 빈 목록은 renderNotes가 안내문과 함께 그린다
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].getAttribute('data-note-id') === String(entry.id)) return false;
    }
    var it = pendingSendItem(entry);
    if (!isNewestNote(it)) return false;              // 순서를 지켜야 하면 전체 다시 그리기
    // v1.9.10: '입력 중' 말풍선이 떠 있으면 그 앞에 넣는다(늘 맨 끝은 '입력 중')
    putBeforeTyping(box, chatDayKey(it.createdAt) !== lastDayKeyOf(nodes) ? chatDayNode(it) : null);
    putBeforeTyping(box, msgEnter(noteItemNode(it))); // v1.8.76
    regroupChat(); // v1.9.39: 앞 말풍선과 같은 묶음이면 앞의 시각을 감춘다
    paintNoteCount();
    if (!chatKeepScroll) scrollChatToEnd();
    return true;
  }

  /* 전송 준비 중인 말풍선을 그 자리에서 새 모양으로 바꾼다. */
  function paintPendingSend(entry) {
    if (!entry) return false;
    var node = noteNode(entry.id);
    if (!node || !node.parentNode) return false;
    var ok = replaceNode(node, noteItemNode(pendingSendItem(entry)));
    if (ok) regroupChat(); // v1.9.39
    return ok;
  }

  /* 칸 하나가 바뀌었을 때, 그 칸을 기다리는 말풍선을 그 자리에서 고친다. */
  function paintPendingSendOf(slot) {
    if (!slot) return false;
    for (var i = 0; i < pendingSends.length; i++) {
      if (pendingSends[i].slots.indexOf(slot) >= 0) return paintPendingSend(pendingSends[i]);
    }
    return false;
  }

  /* 방을 바꾸면 전송 준비 중이던 쪽지는 새 방의 것이 아니다 — 화면에서 거두고 칸도 정리한다. */
  function cancelPendingSends() {
    clearPeerPreviews(); // v1.8.46: 다른 방의 미리보기도 함께 거둔다(목록은 방을 바꾸며 새로 그린다)
    if (!pendingSends.length) return false;
    var list = pendingSends.slice();
    pendingSends.length = 0;
    list.forEach(function (entry) {
      var node = noteNode(entry.id);
      if (node && node.parentNode) node.parentNode.removeChild(node);
      (entry.slots || []).forEach(function (s) {
        if (!s) return;
        s.dropped = true;
        releaseSlotBlob(s);
        slotSettle(s, '');
      });
    });
    paintNoteCount();
    return true;
  }

  /* 모든 칸의 변환·업로드가 끝났다 → 진짜 쪽지로 바꿔 끼우고 상대방·DB로 보낸다. */
  function finishPendingSend(entry) {
    if (!entry) return false;
    var i = pendingSends.indexOf(entry);
    if (i < 0) return false;                           // 이미 마무리됨
    pendingSends.splice(i, 1);
    var photos = [];
    (entry.slots || []).forEach(function (s) {
      if (s && s.finalSrc) photos.push(s.finalSrc);
    });
    photos = C.safePhotos(photos);                     // data:image/·https:만(blob:은 여기서 빠진다)
    (entry.slots || []).forEach(function (s) { releaseSlotBlob(s); });
    var it = {
      id: entry.id,
      author: cfg.user,
      text: entry.text,
      createdAt: entry.createdAt,
      updatedAt: Date.now(),
      photo: photos[0] || '',
      photos: photos
    };
    if (entry.reply) it.replyTo = entry.reply;
    if (!it.text && !photos.length) {
      // 사진을 하나도 살리지 못하고 글이 없으면 텅 빈 쪽지를 만들지 않는다.
      var dead = noteNode(entry.id);
      if (dead && dead.parentNode) dead.parentNode.removeChild(dead);
      // v1.8.46: 상대 화면에 미리보기를 이미 띄웠다면 거두게 알린다.
      if (entry.previewSent) rtBroadcast('note_preview_drop', { user: cfg.user, id: entry.id });
      paintNoteCount();
      renderBadges();
      renderSummary();
      toast('사진을 넣지 못했어요. 다른 사진으로 해 보세요');
      return false;
    }
    upsertNoteLocal(it);
    saveDataSoon();                                    // 저장은 화면을 그린 다음 차례로
    var painted = paintNoteNode(it);                   // 전송 준비 중이던 말풍선을 그 자리에서 교체
    if (!painted) { if (!appendNoteNode(it)) renderNotes(); }
    renderBadges();
    renderSummary();
    /* v1.8.29처럼 사진이 Storage 주소면 DB 저장을 기다리지 않고 상대 폰으로 바로 보낸다.
       data:로 남았으면(오프라인·실패) pushNoteNow가 다시 올린 뒤 보낸다. */
    if (!noteHasPendingPhoto(it)) rtSendNote(it);
    outboxQueue(it);
    // v1.8.38: 사진 변환이 끝나 전송까지 마쳤으니 새 버전을 기다리고 있었다면 지금이 빈틈인지 살핀다.
    maybeApplyPendingUpdate();
    return true;
  }

  /* ================= 쪽지 검색 (v1.8.24) =================
     헤더의 🔍를 누르면 목록 위에 검은 검색창이 열리고, 입력할 때마다 맞는 쪽지만 남는다.
     건수는 검색창 안에 'n건'으로 보여 주고, 닫으면 검색어를 비우고 전체로 돌아온다. */
  function noteSearchOpen() { return !!ui.searchOpen; }

  function openNoteSearch() {
    ui.searchOpen = true;
    var bar = $id('noteSearchBar'), btn = $id('noteSearchBtn'), input = $id('noteSearchInput');
    if (bar) bar.hidden = false;
    if (btn) btn.setAttribute('aria-pressed', 'true');
    if (input) {
      input.value = ui.noteQuery || '';
      try { input.focus(); } catch (e) { /* 무시 */ }
    }
    renderNotes();
    return true;
  }

  function closeNoteSearch() {
    ui.searchOpen = false;
    ui.noteQuery = '';
    var bar = $id('noteSearchBar'), btn = $id('noteSearchBtn'), input = $id('noteSearchInput');
    if (bar) bar.hidden = true;
    if (btn) btn.setAttribute('aria-pressed', 'false');
    if (input) input.value = '';
    renderNotes();
    return true;
  }

  function setNoteQuery(v) {
    ui.noteQuery = String(v === null || v === undefined ? '' : v).slice(0, 80);
    renderNotes();
    return ui.noteQuery;
  }

  /* ================= 사진 모아보기 (v1.8.24) =================
     쪽지·할일·데이트에 붙은 사진을 최신순 그자리표 모달로 모은다.
     사진을 누르면 지금의 풀스크린 보기(넘기기·핀치 확대)가 그 목록 그대로 열린다. */
  function galleryOpen() { return !!ui.galleryOpen; }

  function photoDateLabel(ts) {
    var d = new Date(ts);
    if (!isFinite(d.getTime())) return '';
    var now = new Date();
    var head = d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '. ';
    return head + (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }

  function renderGallery() {
    var grid = $id('galleryGrid');
    if (!grid) return 0;
    var list = C.photoEntries(board);
    clear(grid);
    var count = $id('galleryCount');
    if (count) count.textContent = list.length ? list.length + '장' : '';
    var empty = $id('galleryEmpty');
    if (empty) empty.hidden = list.length > 0;
    var srcs = list.map(function (e) { return e.src; });
    list.forEach(function (e, i) {
      grid.appendChild(h('button', {
        className: 'g-item',
        attrs: {
          type: 'button', 'data-from': e.from, 'data-at': String(e.at || ''),
          'aria-label': e.label + ' 사진 ' + (i + 1) + (e.at ? ' (' + photoDateLabel(e.at) + ')' : '') + ' 크게 보기'
        },
        on: {
          click: function () {
            // 갤러리를 엎혀 둔 채 기존 크게 보기를 연다(닫으면 갤러리로 돌아온다).
            openLightbox(srcs, i);
          }
        }
      }, [
        thumbImg(e.src, { alt: '', loading: 'lazy', decoding: 'async' }), // v1.8.58: 모아보기도 썸네일
        e.at ? h('span', { className: 'g-date', text: photoDateLabel(e.at) }) : null
      ]));
    });
    return list.length;
  }

  function openGallery() {
    var wasOpen = !!ui.galleryOpen;
    ui.galleryOpen = true;
    renderGallery();
    var sheet = $id('gallerySheet'), back = $id('galleryBackdrop');
    if (sheet) { sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false'); }
    if (back) back.classList.add('open');
    document.body.style.overflow = 'hidden';
    if (!wasOpen) backOpen('gallery', closeGallery); // v1.8.67
    return true;
  }

  function closeGallery(fromBack) {
    if (ui.galleryOpen && fromBack !== true) backClosed('gallery'); // v1.8.67
    ui.galleryOpen = false;
    var sheet = $id('gallerySheet'), back = $id('galleryBackdrop');
    if (sheet) { sheet.classList.remove('open'); sheet.setAttribute('aria-hidden', 'true'); }
    if (back) back.classList.remove('open');
    document.body.style.overflow = '';
    // v1.8.38: 사진 모아보기를 닫았으니 새 버전을 기다리고 있었다면 지금이 빈틈인지 살핀다.
    maybeApplyPendingUpdate();
    return true;
  }

  /* 말풍선 아래 반응 칩 (v1.8.20)
     - v1.8.19의 ＋ 버튼은 없어졌다: 말풍선을 0.45초 꾹 누르거나 ⋯ 메뉴의 '😊 반응 달기'로 고른다.
     - 달린 반응이 없고 고르개도 닫혀 있으면 아무것도 그리지 않는다(빈 줄이 남지 않게). */
  function renderNoteReactions(it) {
    var summary = C.reactionSummary(it, cfg.user);
    var open = ui.reactOpen === it.id;
    if (!summary.length && !open) return null;
    var wrap = h('div', {
      className: 'msg-react' + (open ? ' open' : ''),
      attrs: { 'data-react-for': it.id, 'data-open': open ? 'true' : 'false' }
    });
    summary.forEach(function (r) {
      wrap.appendChild(h('button', {
        className: 'react-chip' + (r.mine ? ' mine' : ''),
        attrs: {
          type: 'button', 'data-emoji': r.e, 'aria-pressed': r.mine ? 'true' : 'false',
          'aria-label': r.e + ' 반응 ' + r.n + '개' + (r.mine ? ' (누르면 취소)' : '')
        },
        on: { click: function () { setNoteReaction(it.id, r.e); } }
      }, [
        h('span', { className: 'e', text: r.e }),
        h('span', { className: 'n', text: String(r.n) })
      ]));
    });
    if (open) {
      /* v1.8.30: 꾹 누르면 이모지 고르개와 함께 수정·삭제가 한 메뉴로 뜬다.
         바깥(같은 줄 빈 공간 포함)을 누르면 닫히고, 고르개 높이가 아니라
         이 메뉴 전체(.msg-menu) 높이로 스크롤을 맞춘다. */
      var mineNow = C.reactionOf(it, cfg.user);
      wrap.appendChild(h('div', {
        className: 'msg-menu',
        attrs: { 'data-menu-for': it.id, role: 'group', 'aria-label': '채팅 메뉴' },
        // v1.8.31: 메뉴 안을 꾹 눌러도 OS 선택·도구창이 뜨지 않게
        on: { contextmenu: blockContextMenu }
      }, [
        h('div', { className: 'react-picker', attrs: { role: 'group', 'aria-label': '이모지 고르기' } },
          REACTIONS.map(function (e) {
            var on = mineNow === e;
            return h('button', {
              className: 'react-pick' + (on ? ' on' : ''), text: e,
              attrs: { type: 'button', 'data-pick': e, 'aria-pressed': on ? 'true' : 'false', 'aria-label': e + ' 반응' },
              on: { click: function () { setNoteReaction(it.id, e); } }
            });
          })),
        /* v1.8.73: 복사(글이 있을 때)·공지는 누구 쪽지든, 수정·삭제는 내가 보낸 쪽지에만(v1.8.69). */
        h('div', { className: 'msg-actions' }, [
          it.text ? h('button', {
            className: 'msg-act act-copy', text: '복사',
            attrs: { type: 'button', 'data-act': 'copy', 'aria-label': '채팅 글 복사' },
            on: { click: function () { copyNoteFromMenu(it.id); } }
          }) : null,
          h('button', {
            className: 'msg-act act-notice', text: noticeIsNote(it.id) ? '공지 내리기' : '공지',
            attrs: { type: 'button', 'data-act': 'notice', 'aria-label': noticeIsNote(it.id) ? '공지 내리기' : '채팅방 공지로 올리기' },
            on: { click: function () { noticeFromMenu(it.id); } }
          }),
          // v1.9.50: 이 채팅을 할 일·데이트로 담기(그림 퀴즈·이모티콘 빼고, 위치는 데이트로만)
          canPickNote(it, 'shopping') ? h('button', {
            className: 'msg-act act-todo', text: '할 일로',
            attrs: { type: 'button', 'data-act': 'todo', 'aria-label': '할 일로 담기' },
            on: { click: function () { pickFromMenu(it, 'shopping'); } }
          }) : null,
          canPickNote(it, 'plans') ? h('button', {
            className: 'msg-act act-plan', text: '데이트로',
            attrs: { type: 'button', 'data-act': 'plan', 'aria-label': '데이트로 담기' },
            on: { click: function () { pickFromMenu(it, 'plans'); } }
          }) : null,
          (isMyNote(it) && !it.loc && !it.quiz && !it.stk) ? h('button', { // v1.8.94: 위치 쪽지는 글을 고치지 않는다(v1.9.22 그림 퀴즈도)
            className: 'msg-act act-edit', text: '수정', // v1.8.70: 이모지 없이
            attrs: { type: 'button', 'data-act': 'edit', 'aria-label': '수정' },
            on: { click: function () { editNoteFromMenu(it.id); } }
          }) : null,
          isMyNote(it) ? h('button', {
            className: 'msg-act act-delete', text: '삭제',
            attrs: { type: 'button', 'data-act': 'delete', 'aria-label': '삭제' },
            on: { click: function () { deleteNoteFromMenu(it.id); } }
          }) : null
        ])
      ]));
    }
    return wrap;
  }

  /* ================= 채팅 미니 수정창 (v1.8.31) =================
     카톡처럼 입력줄 자리에 뜨는 작은 수정창. 전체 수정 시트(사진·반응·삭제) 대신
     이 쪽지에 필요한 것만 둔다.
       · 위: '메시지 수정' + 수정 전 원문 한 줄(넘치면 …) + 원형 ×
       · 아래: 원문이 채워진 입력칸 + 저장 (Enter 저장 · Shift+Enter 줄바꿈 · × / Esc 취소)
       · 저장하면 board.notes의 그 항목 text·updatedAt만 바꿔 commit({immediate:true})와
         rtSendNote로 상대 폰에 바로 반영한다(사진·반응·답장 인용은 그대로 둔다). */
  var noteEditState = { id: '', original: '' };

  function noteEditOpen() { return !!noteEditState.id; }
  function noteEditTextEl() { return $id('noteEditText'); }

  /* 미리보기는 한 줄로: 줄바꿈·연속 공백은 한 칸으로 줄인다 */
  function noteEditPreview(text) { return String(text || '').replace(/\s+/g, ' ').trim(); }

  function growNoteEditText() {
    var el = noteEditTextEl();
    if (!el || !el.style) return;
    el.style.height = 'auto';
    var hgt = Number(el.scrollHeight);
    if (!isFinite(hgt) || hgt < NOTE_MIN_H) hgt = NOTE_MIN_H;
    el.style.height = (hgt > NOTE_MAX_H ? NOTE_MAX_H : hgt) + 'px';
  }

  /* 통합 메뉴의 ✏️ 수정 — 메뉴를 닫고 그 쪽지의 하단 미니 수정창을 연다. */
  /* v1.8.69: 내가 보낸 쪽지인지. 수정·삭제는 이 쪽지에만 허용한다. */
  function isMyNote(it) {
    return !!it && String(it.author || '') === String(cfg.user || '');
  }

  function editNoteFromMenu(id) {
    if (ui.reactOpen) closeReactPicker();
    startNoteEdit(id);
    return true;
  }

  function startNoteEdit(id) {
    var it = findItem('notes', id);
    if (!isMyNote(it)) return false;
    if (ui.reactOpen) closeReactPicker();
    if (editState) closeEditSheet();   // 다른 항목의 수정 시트가 떠 있으면 닫는다
    if (ui.replyTo) cancelReply();     // 답장 중이었으면 인용 줄은 접고 수정에 집중한다
    if (stickerPanelOpen()) closeStickerPanel(); // v1.9.25
    noteEditState.id = String(it.id);
    noteEditState.original = String(it.text || '');
    var bar = $id('noteEditBar'), origin = $id('noteEditOrigin'), el = noteEditTextEl();
    if (origin) origin.textContent = noteEditPreview(noteEditState.original) || '사진만 있는 채팅';
    if (el) el.value = noteEditState.original;
    if (bar) bar.hidden = false;
    if (document.body && document.body.classList) document.body.classList.add('chat-editing');
    setChatTyping(true);   // 키보드가 올라오는 동안 탭바를 감춰 입력칸 자리를 넓힌다
    growNoteEditText();
    if (el && el.focus) { try { el.focus(); } catch (e) { /* 무시 */ } }
    return true;
  }

  /* 수정을 그만둔다(저장하지 않은 글은 버리고 원래 입력줄로 돌아간다). */
  function closeNoteEdit() {
    var id = noteEditState.id;
    noteEditState.id = '';
    noteEditState.original = '';
    var bar = $id('noteEditBar');
    if (bar) bar.hidden = true;
    var el = noteEditTextEl();
    if (el) {
      if (el.blur) { try { el.blur(); } catch (e) { /* 무시 */ } }
      el.value = '';
      if (el.style) el.style.height = '';
    }
    if (document.body && document.body.classList) document.body.classList.remove('chat-editing');
    setChatTyping(false);
    return id;
  }

  /* 저장 — text·updatedAt만 바꿔 곧바로 올린다(사진·반응·답장 인용은 그대로). */
  function saveNoteEdit() {
    var id = noteEditState.id;
    if (!id) return false;
    var it = findItem('notes', id);
    if (!it) { closeNoteEdit(); return false; }
    var el = noteEditTextEl();
    var text = String((el && el.value) || '').trim();
    var hasPhotos = C.notePhotos(it).length > 0;
    if (!text && !hasPhotos) {
      toast('메시지를 적어 주세요');
      if (el && el.focus) { try { el.focus(); } catch (e) { /* 무시 */ } }
      return false;
    }
    // 고친 것이 없으면 저장하지 않고 조용히 닫는다(쓸데없는 updatedAt·동기화를 만들지 않는다).
    if (text === String(it.text || '')) { closeNoteEdit(); return false; }
    board = C.updateItem(board, 'notes', id, { text: text }, Date.now());
    closeNoteEdit();
    commit({ immediate: true });
    rtSendNote(findItem('notes', id));
    return true;
  }

  /* 통합 메뉴의 🗑️ 삭제 — 메뉴를 닫고 확인창(커스텀 모달)을 띄운다. */
  /* ---- v1.8.73: 메뉴의 복사 ---- */
  function copyNoteFromMenu(id) {
    if (ui.reactOpen) closeReactPicker();
    var it = findItem('notes', id);
    var text = String((it && it.text) || '');
    if (!text) return false;
    copyText(text).then(function () { toast('복사했어요'); }, function () { toast('복사하지 못했어요'); });
    return true;
  }

  /* ---- v1.8.73: 채팅방 공지 ---- */
  function noticeIsNote(id) {
    var n = C.activeNotice(board);
    return !!n && String(n.id) === String(id);
  }
  function noticeFromMenu(id) {
    if (ui.reactOpen) closeReactPicker();
    if (noticeIsNote(id)) return clearNotice();
    var it = findItem('notes', id);
    if (!it) return false;
    var text = String(it.text || '').trim() || notePreviewText(it, 60);
    if (!text) return false;
    return setNotice({ id: String(it.id), text: text, author: it.author, by: cfg.user, createdAt: it.createdAt, updatedAt: Date.now() });
  }
  function setNotice(raw) {
    var n = C.normNotice(raw);
    if (!n) return false;
    board.notice = n;
    ui.noticeOpen = false;
    renderNotice();
    commit({ immediate: true, light: true });
    toast(n.off ? '공지를 내렸어요' : '공지로 올렸어요');
    return true;
  }
  function clearNotice() {
    if (!C.activeNotice(board)) return false;
    return setNotice({ off: true, updatedAt: Date.now() });
  }
  function renderNotice() {
    var bar = $id('noteNotice');
    if (!bar) return;
    var n = C.activeNotice(board);
    bar.hidden = !n;
    if (!n) { ui.noticeOpen = false; return; }
    var txt = $id('noteNoticeText');
    if (txt) txt.textContent = n.text;
    bar.classList.toggle('open', !!ui.noticeOpen);
    var openBtn = $id('noteNoticeOpen');
    if (openBtn) openBtn.setAttribute('aria-expanded', ui.noticeOpen ? 'true' : 'false');
    var go = $id('noteNoticeGo');
    if (go) go.hidden = !(ui.noticeOpen && findItem('notes', n.id));
  }
  function toggleNotice() {
    if (!C.activeNotice(board)) return false;
    ui.noticeOpen = !ui.noticeOpen;
    renderNotice();
    return ui.noticeOpen;
  }
  function confirmClearNotice() {
    if (!C.activeNotice(board)) return Promise.resolve(false);
    return showConfirm({
      title: '공지를 내릴까요?',
      message: '채팅 맨 위의 공지가 두 사람 화면에서 모두 사라져요. 채팅은 그대로예요.',
      confirmText: '내리기'
    }).then(function (ok) { return ok ? clearNotice() : false; });
  }

  function deleteNoteFromMenu(id) {
    if (ui.reactOpen) closeReactPicker();
    if (!isMyNote(findItem('notes', id))) return false;
    deleteItem('notes', id, '채팅');
    return true;
  }

  function openReactPicker(id) {
    if (!id || !findItem('notes', id)) return '';
    ui.reactOpen = String(id);
    chatKeepScroll = true;
    try { renderNotes(); } finally { chatKeepScroll = false; }
    afterPickerRender(ui.reactOpen);
    return ui.reactOpen;
  }

  function closeReactPicker() {
    if (!ui.reactOpen) return false;
    ui.reactOpen = '';
    chatKeepScroll = true;
    try { renderNotes(); } finally { chatKeepScroll = false; }
    return true;
  }

  /* ================= 고르개가 입력줄에 가리지 않게 (v1.8.21) =================
     맨 아래(또는 화면 아래쪽) 쪽지의 고르개는 말풍선 아래에 붙어 생기므로, 대화 위치를
     지키는 chatKeepScroll 때문에 스크롤이 따라 내려가지 않으면 입력줄(.chat-composer)
     뒤로 숨어 버린다. 그릴 때마다 고르개가 목록의 보이는 영역 밖으로 잘렸는지 보고,
     잘린 만큼만 스크롤을 옮긴다(보이던 자리는 그대로, 필요한 만큼만). */
  var PICKER_MARGIN = 12;   // 고르개와 목록 위/아래 가장자리 사이에 두는 여유(px)

  /* 그 쪽지에 달린 고르개 DOM (v1.8.30: 수정·삭제까지 포함한 통합 메뉴) */
  function reactPickerNode(id) {
    var node = noteNode(id);
    if (!node || !node.querySelector) return null;
    return node.querySelector('.msg-menu') || node.querySelector('.react-picker');
  }

  /* 그 쪽지에 달린 고르개가 목록의 보이는 영역 안에 다 들어오도록 스크롤을 맞춘다.
     v1.8.30: 고르개만이 아니라 수정·삭제 버튼까지 묶은 .msg-menu 전체 높이를 본다.
     반환값: 스크롤을 움직였으면 true. (측정이 안 되는 환경에서는 조용히 false) */
  function ensureReactPickerVisible(id) {
    var box = $id('noteList');
    if (!box || typeof box.scrollTop !== 'number') return false;
    var picker = reactPickerNode(id);
    if (!picker || typeof picker.getBoundingClientRect !== 'function') return false;
    if (typeof box.getBoundingClientRect !== 'function') return false;
    var pr, lr;
    try {
      pr = picker.getBoundingClientRect();
      lr = box.getBoundingClientRect();
    } catch (e) { return false; }
    if (!pr || !lr) return false;
    var delta = 0;
    if (lr.bottom - pr.bottom < PICKER_MARGIN) {
      delta = PICKER_MARGIN - (lr.bottom - pr.bottom);   // 아래로: 입력줄에 가려진 만큼
    } else if (pr.top - lr.top < PICKER_MARGIN) {
      delta = -(PICKER_MARGIN - (pr.top - lr.top));      // 위로: 위쪽이 잘린 만큼
    }
    if (!delta) return false;
    var next = (Number(box.scrollTop) || 0) + delta;
    if (next < 0) next = 0;
    var limit = Infinity;
    if (typeof box.scrollHeight === 'number' && typeof box.clientHeight === 'number') {
      limit = box.scrollHeight - box.clientHeight;
      if (!isFinite(limit) || limit < 0) limit = 0;
    }
    if (next > limit) next = limit;
    if (next === (Number(box.scrollTop) || 0)) return false;
    box.scrollTop = next;
    return true;
  }

  /* 그린 직후 한 번, 그리고 사진·글꼴이 자리를 잡은 다음 한 번 더 맞춘다. */
  function afterPickerRender(id) {
    if (!id) return false;
    var moved = ensureReactPickerVisible(id);
    if (typeof requestAnimationFrame === 'function') {
      try {
        requestAnimationFrame(function () { ensureReactPickerVisible(id); });
      } catch (e) { /* 무시 */ }
    }
    return moved;
  }

  function toggleReactPicker(id) {
    if (!id) return '';
    if (ui.reactOpen === id) { closeReactPicker(); return ''; }
    return openReactPicker(id);
  }

  /* ================= 말풍선 꾹 누르기 (v1.8.20) · 좌우 스와이프 답장 (v1.8.30) =================
     · 0.45초 꾹 누르면 그 쪽지의 통합 메뉴(이모지 고르개 + 수정·삭제)가 열린다.
     · 좌우로 밀면 답장 — 가로로만(|dx| > 12 && |dx| > |dy| * 1.4) 움직일 때만 시작하고,
       52px 넘게 밀고 놓으면 답장(입력창 포커스), 그 전에 놓으면 제자리로 돌아간다.
     · 스와이프가 시작되면 진행 중이던 꾹 누르기 타이머는 바로 취소한다.
     · 손가락이 10px 넘게 움직이면(스크롤) 꾹 누르기는 취소한다.
     · 화면에서는 CSS(-webkit-touch-callout·user-select)로 OS의 글자 선택을 막고,
       v1.8.31부터는 contextmenu(안드로이드 크롬·아이폰 사파리의 길게 누르기 도구창
       '복사·모두 선택·웹 검색·Gemini')를 시간 조건 없이 항상 막는다. */
  var LONGPRESS_MS = 450;
  var LONGPRESS_MOVE = 10;

  /* v1.8.31: 꾹 누를 때 OS의 선택·도구창이 끼어들지 않게 contextmenu를 늘 막는다.
     (.bubble·.msg-menu 등 꾹 누르기 대상에 붙인다) */
  function blockContextMenu(e) {
    if (e && e.preventDefault) e.preventDefault();
    return false;
  }
  /* v1.8.30: 좌우 스와이프 답장의 기준값 */
  var SWIPE_MIN_X = 12;     // 가로 이동을 시작하는 최소 거리(px)
  var SWIPE_RATIO = 1.4;    // 세로 이동의 이 배보다 더 가로로 움직여야 스와이프
  var SWIPE_REPLY_AT = 52;  // 이만큼 밀고 놓으면 답장(px)
  var SWIPE_MAX = 64;       // 말풍선이 손가락을 따라가는 최대 거리(px)
  /* v1.8.26: 꾹 누르기로 고르개를 연 뒤 손가락을 떼면 .bubble(또는 그 줄) 위에서 click이 한 번 생긴다.
     그 click을 바깥 누름으로 오해해 열자마자 닫히지 않도록, 꾹 누르기가 발동한 gesture의 click
     한 번만 건너뛴다(다음 pointerdown에서 다시 켜 둔다 — 진짜 바깥 누름은 그대로 닫힌다). */
  var swallowClick = false;
  var pressClosedPicker = null; // v1.8.71: 열린 반응 메뉴를 닫은 누름(pointerdown 이벤트)
  /* v1.8.30: 스와이프로 손을 뗀 직후의 click(사진 크게 보기 등)도 한 번은 무시한다. */
  var swipeAteClick = false;

  /* 말풍선을 감싼 .bubble-wrap 안의 ↩ 힌트 */
  function swipeHintOf(el) {
    var wrap = el && el.parentNode;
    return (wrap && wrap.querySelector) ? wrap.querySelector('.msg-swipe-hint') : null;
  }

  /* 미는 동안: 말풍선을 손가락 쪽으로(최대 ±64px) 옮기고 뒤에 ↩ 힌트를 보인다. */
  function paintSwipe(el, dx) {
    var amount = Math.abs(dx);
    if (amount > SWIPE_MAX) amount = SWIPE_MAX;
    if (el.style) el.style.transform = amount ? 'translateX(' + (dx < 0 ? -amount : amount) + 'px)' : '';
    var hint = swipeHintOf(el);
    if (!hint || !hint.classList) return;
    hint.classList.toggle('show', amount > 4);
    hint.classList.toggle('left', dx > 0);
    hint.classList.toggle('right', dx < 0);
    hint.classList.toggle('ready', Math.abs(dx) >= SWIPE_REPLY_AT);
  }

  /* 다시 그려져 말풍선 DOM이 갈렸을 때(예: 다른 쪽지 메뉴가 닫히며 다시 그림) 지금 화면의 그 말풍선.
     스와이프 도중 pointer 이벤트는 처음 누른 요소로 계속 오므로, 움직임은 새 요소에 그린다. */
  function liveBubble(el, id) {
    if (!el || el.isConnected !== false) return el;
    var node = noteNode(id);
    var fresh = (node && node.querySelector) ? node.querySelector('.bubble') : null;
    return fresh || el;
  }

  /* 손을 떼거나 끊기면 말풍선을 제자리로 돌리고 힌트를 감춘다(미는 중 클래스를 떼면 CSS 전환으로 부드럽게 돌아감). */
  function resetSwipe(el) {
    if (el.style) el.style.transform = '';
    if (el.classList) el.classList.remove('dragging');
    var hint = swipeHintOf(el);
    if (!hint || !hint.classList) return;
    hint.classList.remove('show');
    hint.classList.remove('left');
    hint.classList.remove('right');
    hint.classList.remove('ready');
  }

  function bindBubbleLongPress(el, id) {
    if (!el || !el.addEventListener) return;
    var timer = 0, sx = 0, sy = 0, held = false;
    var dragging = false, dx = 0;
    var closedByThis = false; // v1.8.71: 이 누름이 열린 메뉴를 닫았는지
    function stop() {
      if (timer) { clearTimeout(timer); timer = 0; }
      held = false;
    }
    el.addEventListener('pointerdown', function (e) {
      var ev = e || {};
      // 마우스는 왼쪽 버튼만(오른쪽 버튼은 브라우저 메뉴 그대로)
      if (ev.pointerType === 'mouse' && ev.button !== undefined && ev.button !== 0) return;
      stop();
      dragging = false;
      dx = 0;
      resetSwipe(el);
      held = true;
      /* v1.8.71: 메뉴가 열린 채 다른 말풍선을 누르면, 문서 쪽(capture)이 먼저 메뉴를 닫고
         목록을 다시 그려 이 말풍선 노드가 바뀐다. 손을 떼도 옛 노드에는 pointerup이 오지 않아
         타이머가 남고, 0.45초 뒤 짧게 탭한 쪽지의 메뉴가 다시 떴다. 메뉴를 닫은 누름은
         꾹 누르기로 치지 않는다(카톡처럼 바깥 탭은 닫기만). */
      closedByThis = !!pressClosedPicker && pressClosedPicker === e; // 같은 누름(같은 이벤트)일 때만
      sx = Number(ev.clientX) || 0;
      sy = Number(ev.clientY) || 0;
      timer = setTimeout(function () {
        timer = 0;
        if (!held) return;
        held = false;
        if (closedByThis) return;              // v1.8.71: 메뉴를 닫은 누름
        if (el.isConnected === false) return;  // v1.8.71: 다시 그려져 화면에서 빠진 옛 말풍선

        swallowClick = true; // v1.8.26: 손을 뗄 때 오는 click 한 번은 무시
        openReactPicker(id);
      }, LONGPRESS_MS);
    });
    el.addEventListener('pointermove', function (e) {
      var ev = e || {};
      var mx = (Number(ev.clientX) || 0) - sx;
      var my = (Number(ev.clientY) || 0) - sy;
      if (!dragging) {
        if (Math.abs(mx) > SWIPE_MIN_X && Math.abs(mx) > Math.abs(my) * SWIPE_RATIO) {
          stop();          // 스와이프가 시작되면 꾹 누르기 타이머는 바로 취소
          dragging = true;
          if (el.classList) el.classList.add('dragging');
        } else if (timer && (mx * mx + my * my) > LONGPRESS_MOVE * LONGPRESS_MOVE) {
          stop();          // 세로 스크롤: 꾹 누르기 취소
        }
        if (!dragging) return;
      }
      dx = mx;
      paintSwipe(liveBubble(el, id), dx);
    });
    el.addEventListener('pointerup', function () {
      if (dragging) {
        // 임계값 넘게 밀고 놓으면 답장 + 입력창 포커스(키보드 열림)
        var fire = Math.abs(dx) >= SWIPE_REPLY_AT;
        swipeAteClick = true; // 손을 뗸 뒤 오는 click(사진 크게 보기 등) 한 번은 무시
        dragging = false;
        dx = 0;
        resetSwipe(liveBubble(el, id));
        stop();
        if (fire) startReply(id);
        return;
      }
      stop();
    });
    el.addEventListener('pointercancel', function () {
      dragging = false;
      dx = 0;
      resetSwipe(liveBubble(el, id));
      stop();
    });
    el.addEventListener('pointerleave', function () {
      if (!dragging) stop();
    });
    el.addEventListener('contextmenu', blockContextMenu);
  }

  /* 누른 곳이 어느 쪽지(또는 어느 고르개) 안인지 — 바깥을 눌렀는지 판단한다.
     v1.8.26: 예전에는 data-react-for(.msg-react)·data-note-id(.msg)가 붙은 **가로 100% 줄 전체**를
     안쪽으로 봐서, 말풍선·고르개 옆 같은 라인의 빈 공간을 눌러도 고르개가 닫히지 않았다.
     이제는 실제로 누른 알맹이만 안쪽으로 본다 — 고르개 알약(.react-picker)과 반응 칩(.react-chip),
     그리고 고르개가 열린 그 쪽지의 말풍선(.bubble). 줄(.msg·.msg-react)의 가로 빈 공간은 바깥이다. */
  function reactOwnerOf(node) {
    var uid = String(ui.reactOpen || '');
    var n = node;
    while (n && n !== document) {
      if (n.classList && typeof n.classList.contains === 'function') {
        if (n.classList.contains('msg-menu') || n.classList.contains('react-picker') || n.classList.contains('react-chip')) return true;
        if (n.classList.contains('bubble')) {
          // 말풍선은 고르개가 열린 그 쪽지일 때만 안쪽(꾹 누른 뒤 손을 뗄 때 오는 click 대비)
          var owner = n.parentNode;
          while (owner && owner !== document) {
            if (typeof owner.getAttribute === 'function') {
              var id = owner.getAttribute('data-note-id');
              if (id) return id === uid ? id : false;
            }
            owner = owner.parentNode;
          }
          return false;
        }
      }
      n = n.parentNode;
    }
    return false;
  }

  /* 고르개 바깥을 누르면 즉시 닫는다(고르개·그 쪽지 자체를 누른 것은 제외). */
  function insideLink(node) {
    var n = node;
    while (n && n !== document) {
      if (n.tagName && String(n.tagName).toUpperCase() === 'A') return true;
      n = n.parentNode;
    }
    return false;
  }

  function outsideReactPicker(node) {
    var owner = reactOwnerOf(node);
    if (owner === true) return false;
    if (owner && owner === ui.reactOpen) return false;
    return true;
  }

  /* 반응 달기/바꾸기/취소. 새 반응이면 상대 폰으로 푸시(취소·내 쪽지면 보내지 않음). */
  function setNoteReaction(id, emoji) {
    var it = findItem('notes', id);
    if (!it || it.deleted) return false;
    if (REACTIONS.indexOf(emoji) < 0) return false;
    var before = C.reactionOf(it, cfg.user);
    // 같은 이모지를 다시 누르면 취소(core.nextReactions가 판단). 다른 이모지면 바꿈.
    var reactions = C.nextReactions(it.reactions, cfg.user, emoji, Date.now());
    var after = C.reactionOf({ reactions: reactions }, cfg.user);
    ui.reactOpen = '';
    var nowRe = Date.now();
    /* v1.8.32: 이 쪽지 한 건만 바꾸고, 화면도 그 쪽지의 반응 칸만 다시 그린다
       (전체 보드 재정규화·전체 목록 다시 그리기 없음). */
    var next = {};
    Object.keys(it).forEach(function (k) { next[k] = it[k]; });
    next.reactions = reactions;
    next.updatedAt = nowRe;
    upsertNoteLocal(next);
    // v1.8.29: 반응도 DB 저장을 기다리지 않고 상대 폰에 바로 띄운다(rtOnPeerReact).
    rtBroadcast('react', { user: cfg.user, id: id, reactions: reactions, updatedAt: nowRe, sentAt: Date.now() });
    // v1.8.28: 반응은 상대가 바로 보아야 하는 변경 — 900ms를 기다리지 않고 바로 올린다.
    paintNoteReactions(next);
    if (after) popReactChip(id, after); // v1.8.85
    commit({ immediate: true, light: true });
    if (after && after !== before) notifyReaction(next, after);
    return true;
  }

  /* ================= 쪽지 답장(인용) (v1.8.19) =================
     원본의 그때 모습을 작게 담아 입력줄 위에 보여 주고, 보낼 때 쪽지에 함께 저장한다. */
  function startReply(id) {
    var it = findItem('notes', id);
    if (!it) return false;
    var snap = C.replySnapshot(it);
    if (!snap) { toast('답장할 내용이 없는 채팅이에요'); return false; }
    ui.replyTo = snap;
    ui.reactOpen = '';
    renderNotes();
    renderReplyBar();
    var el = $id('noteText');
    if (el && el.focus) { try { el.focus(); } catch (e) { /* 무시 */ } }
    return true;
  }

  function cancelReply() {
    ui.replyTo = null;
    renderReplyBar();
    return true;
  }

  /* 입력줄 위 인용 미리보기 바 */
  function renderReplyBar() {
    var bar = $id('noteReplyBar');
    if (!bar) return;
    var q = ui.replyTo;
    bar.hidden = !q;
    var label = $id('noteReplyLabel'), body = $id('noteReplyText');
    if (!q) {
      if (label) label.textContent = '';
      if (body) body.textContent = '';
      return;
    }
    var who = (q.author === cfg.user) ? '내 메시지' : q.author;
    if (label) label.textContent = who + '에게 답장';
    if (body) body.textContent = quotePreview(q);
  }

  /* ================= 데이터 조작 ================= */
  function findItem(sec, id) {
    var arr = board[sec] || [];
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }
  function commit(opts) {
    if (!(opts && opts.light)) {
      board = C.normalizeBoard(board);
      saveData();
      renderAll();
    } else {
      /* v1.8.32: 반응처럼 한 군데만 바뀐 변경 — 전체 재정규화·전체 탭 다시 그리기를 건너뛴다
         (바뀐 말풍선 하나는 부른 쪽이 paintNoteReactions로 바로 맞춘다). */
      saveDataSoon();
    }
    if (opts && opts.silent) return;
    if (!syncConfigured()) return;
    sync.dirty = true; // v1.8.32: 아직 못 올린 변경이 있다(가벼운 확인을 막는 기준)
    /* v1.8.28: immediate — 쪽지·반응처럼 상대가 곧 보아야 하는 변경은 900ms 디바운스를
       기다리지 않고 바로 올린다(도는 동기화가 있으면 끝나자마자 이어서). */
    if (opts && opts.immediate) {
      clearTimeout(sync.pushTimer);
      sync.pushTimer = 0;
      syncNow({ silent: true, force: true, immediate: true });
      return;
    }
    schedulePush();
  }
  /* v1.8.32: 새 채팅 한 건 — 전체 보드 재정규화·네 탭 다시 그리기 없이 그 말풍선만 붙인다.
     예전에는 addItem → commit(silent)이 normalizeBoard + JSON.stringify + renderAll을 다 돌았다. */
  function addNoteOptimistic(data) {
    var now = Date.now();
    var item = { id: C.newId(), createdAt: now, updatedAt: now };
    Object.keys(data || {}).forEach(function (k) { item[k] = data[k]; });
    perfSendStart(item.id);                  // A~E의 0점(전송 버튼을 누른 직후)
    upsertNoteLocal(item);
    saveDataSoon();                          // 저장은 화면을 그린 다음 차례로
    if (!appendNoteNode(item)) renderNotes(); // 검색 중·빈 목록이면 목록만 다시 그린다
    renderBadges();
    renderSummary();
    perfMark(item.id, 'A');                  // A: 버튼 → 내 화면에 말풍선
    setTimeout(maybeAskPush, 700);           // v1.9.39: 알림이 꺼져 있으면 이때 한 번 묻는다
    return item;
  }
  function addItem(sec, data, opts) {
    var now = Date.now();
    var item = { id: C.newId(), createdAt: now, updatedAt: now };
    Object.keys(data).forEach(function (k) { item[k] = data[k]; });
    board[sec].push(item);
    commit(opts);
    // v1.8.24: 쪽지를 전송 대기열에 넣는 경우에는 여기서 알림을 보내지 않는다
    //   (대기열이 사진 업로드·서버 저장·알림을 한 번에 처리한다).
    if (!(opts && opts.deferNotify)) notifyOthers(sec, item);
    return item;
  }
  function deleteItem(sec, id, label) {
    var it = findItem(sec, id);
    if (!it) return;
    var name = it.name || it.title || it.text || '';
    /* v1.8.14: 사진만 있는 쪽지(빈 글)는 장수로 보여 준다. */
    if (!name && sec === 'notes') {
      var n = C.notePhotos(it).length;
      if (n) name = n > 1 ? '사진 ' + n + '장' : '사진';
    }
    var shown = name.length > 20 ? name.slice(0, 20) + '…' : name;
    showConfirm({
      danger: true, // v1.8.98: 삭제 확인창에 🗑️ 아이콘 없음
      title: label + ' 「' + shown + '」' + josa(shown) + ' 지울까요?',
      message: '지우면 목록에서 사라져요. 되돌릴 수 없어요.',
      confirmText: '지우기'
    }).then(function (ok) {
      if (!ok) return;
      // 확인을 기다리는 동안 동기화 머지로 보드가 새 객체로 바뀔 수 있다.
      // 잡아 둔 객체 대신 id로 지금 항목을 다시 찾아 지운다(지움이 조용히 사라지지 않게).
      var target = findItem(sec, id);
      if (!target) return;
      target.deleted = true;
      target.updatedAt = Date.now();
      // 수정 시트에서 지웠으면 시트도 함께 닫는다(모달은 시트 위에 뜬다).
      if (editState && editState.sec === sec && editState.id === id) closeEditSheet();
      commit();
      toast(label + josa(label) + ' 지웠어요');
    });
  }

  /* ================= 항목 수정 시트 (v1.7) =================
     카드의 ⋯ 를 누르면 이 시트가 열린다. 저장은 core.updateItem을 거쳐
     id·createdAt은 그대로 두고 updatedAt만 올린다(동기화 병합 호환). */
  function val(id) {
    var el = $id(id);
    return el && el.value !== undefined && el.value !== null ? String(el.value) : '';
  }

  function editInput(id, opts) {
    var o = opts || {};
    /* v1.8.78: 한 줄 글칸은 <input> 대신 한 줄짜리 <textarea> — 크롬(안드로이드)이 <input>에만
       키보드 위 자동완성 띠(열쇠·카드·위치)를 붙인다(채팅 입력칸은 textarea라 띠가 없었다). */
    if (!o.type || o.type === 'text') {
      var ta = h('textarea', {
        className: 'one-line' + (o.cls ? ' ' + o.cls : ''), // v1.8.99: 제목(edit-title)·카드 안 칸(edit-plain)
        attrs: {
          id: id, rows: '1', wrap: 'off',
          placeholder: o.placeholder || '',
          maxlength: o.maxlength || false,
          'aria-label': o.aria || o.placeholder || '',
          autocomplete: 'off', enterkeyhint: 'done'
        }
      });
      ta.value = oneLineText(o.value || '');
      return ta;
    }
    return h('input', {
      className: o.cls || '',
      attrs: {
        id: id,
        type: o.type || 'text',
        value: o.value || '',
        placeholder: o.placeholder || '',
        maxlength: o.maxlength || false,
        'aria-label': o.aria || o.placeholder || '',
        autocomplete: 'off'
      }
    });
  }

  /* ---- 한 줄 글칸 (v1.8.78) ----
     <textarea class="one-line">: 줄바꿈 없이 한 줄로만 쓴다.
     - Enter(한글 조합 중이 아닐 때): 폼 안이면 그 폼을 보낸다(예전 <input>의 Enter와 같게), 폼 밖이면 키보드를 내린다.
       칸에 따로 Enter 처리(장소 검색 등)가 있으면 그쪽이 먼저(preventDefault) — 여기서는 건드리지 않는다.
     - 붙여 넣은 글의 줄바꿈은 빈칸 하나로 바꾼다. */
  function oneLineText(v) { return String(v || '').replace(/[\r\n]+/g, ' '); }
  function isOneLine(el) {
    return !!(el && el.tagName && String(el.tagName).toUpperCase() === 'TEXTAREA' && el.classList && el.classList.contains('one-line'));
  }
  function onOneLineKeydown(e) {
    var el = e && e.target;
    if (!isOneLine(el) || e.key !== 'Enter') return;
    if (e.defaultPrevented) return;                    // 칸 자신의 Enter 처리(장소 검색 등)
    if (e.isComposing || e.keyCode === 229) return;    // 한글 조합 중
    if (e.preventDefault) e.preventDefault();          // 줄바꿈 대신
    var form = el.form;
    if (form) {
      if (typeof form.requestSubmit === 'function') form.requestSubmit();
      else if (form.dispatchEvent) form.dispatchEvent(new Event('submit', { cancelable: true }));
    } else if (el.blur) {
      el.blur();
    }
  }
  function onOneLineInput(e) {
    var el = e && e.target;
    if (!isOneLine(el)) return;
    var v = String(el.value || '');
    if (!/[\r\n]/.test(v)) return;
    var pos = typeof el.selectionStart === 'number' ? el.selectionStart : v.length;
    var fixed = oneLineText(v);
    el.value = fixed;
    try { el.setSelectionRange(Math.min(pos, fixed.length), Math.min(pos, fixed.length)); } catch (err) { /* 무시 */ }
  }
  function bindOneLineFields() {
    // 칸마다의 Enter 처리가 먼저 돌도록 문서에서 '거품 단계'로 받는다. 줄바꿈 지우기는 다른 input 처리보다 먼저(캡처).
    document.addEventListener('keydown', onOneLineKeydown, false);
    document.addEventListener('input', onOneLineInput, true);
  }

  /* 사진 한 장: 고르기 · 바꾸기 · 빼기 */
  function editPhotoField(multi) {
    // v1.8.99: 이름표 없이 카드 줄 안에 들어간다(📷 아이콘이 이름표 역할)
    return h('div', { className: 'photo-row' }, [
      h('input', {
        attrs: {
          type: 'file', id: 'editPhotoInput', class: 'photo-input',
          accept: 'image/*,.heic,.heif', hidden: true,
          multiple: multi ? 'multiple' : null
        }
      }),
      h('button', { className: 'btn small ghost photo-btn', attrs: { type: 'button', id: 'editPhotoBtn', 'aria-pressed': 'false', 'aria-label': multi ? '사진 붙이기 (최대 ' + C.NOTE_PHOTOS_MAX + '장)' : '사진 붙이기' } }, ['사진 붙이기']),
      h('div', { className: 'photo-preview', attrs: { id: 'editPhotoPreview', hidden: true } })
    ]);
  }

  /* v1.8.89: '둘 다'는 상대 폰도 이 버전 이상이어야 고를 수 있다.
     예전 앱은 '둘 다'를 몰라 '아무나'로 바꾸고 사람별 완료 기록을 지워 버린다. */
  var BOTH_MIN_VERSION = 'v1.8.89';
  function peerKnowsBoth() {
    var v = peerVersionNow().text;
    return !!v && C.versionScore(v) >= C.versionScore(BOTH_MIN_VERSION);
  }
  function bothAllowed() {
    if (peerKnowsBoth()) return true;
    var v = peerVersionNow().text;
    toast("'둘 다'는 " + (OTHER[cfg.user] || '상대') + '님 폰도 ' + BOTH_MIN_VERSION + ' 이상이어야 쓸 수 있어요' + (v ? ' (지금 ' + v + ')' : ''));
    return false;
  }

  function renderEditSeg(sec, it) {
    var btns = C.OWNERS.map(function (o) {
      return h('button', {
        className: 'owner-chip ' + ownerClass(o), // v1.8.99: 목록의 색 점과 같은 칩
        attrs: { type: 'button', 'data-eowner': o, 'aria-pressed': editState.owner === o ? 'true' : 'false' },
        on: {
          click: function () {
            if (o === C.BOTH && it.owner !== C.BOTH && !bothAllowed()) return;
            editState.owner = o;
            setPressed('#editBody [data-eowner]', 'data-eowner', o);
          }
        }
      }, [h('i', { className: 'odot', attrs: { 'aria-hidden': 'true' } }), o]);
    });
    return h('div', { className: 'seg', attrs: { role: 'group', 'aria-label': '담당자' } }, btns);
  }

  /* 예약 알림(선택): 날짜·시간을 넣어야 '알림 받을 사람' 선택이 나타난다. */
  function renderEditRemind(it) {
    var input = editInput('editRemind', { type: 'datetime-local', value: remindInputValue(it.remindAt), aria: '알림 날짜·시간' });
    var clearBtn = h('button', { className: 'btn small ghost remind-clear', text: '빼기',
      attrs: { type: 'button', id: 'editRemindClear', 'aria-label': '알림 빼기' } });
    editState.remindCtl = bindRemindDefault(input, clearBtn, editRepeatValue);
    var seg = h('div', {
      className: 'seg',
      attrs: { role: 'group', 'aria-label': '알림 받을 사람', id: 'editRemindTo' }
    }, C.REMIND_TO.map(function (v) {
      return h('button', {
        text: v,
        attrs: { type: 'button', 'data-rto': v, 'aria-pressed': editState.remindTo === v ? 'true' : 'false' },
        on: {
          click: function () {
            editState.remindTo = v;
            setPressed('#editRemindTo [data-rto]', 'data-rto', v);
            if (editState.onChange) editState.onChange(); // v1.8.99
          }
        }
      });
    }));
    var toRow = h('div', { className: 'remind-to', attrs: { id: 'editRemindToRow', hidden: !it.remindAt } }, [
      h('span', { className: 'remind-label', text: '알림 받을 사람' }),
      seg
    ]);
    function syncRow() {
      toRow.hidden = !String(input.value || '').trim();
      if (editState && editState.onChange) editState.onChange(); // v1.8.99: 접힌 줄의 지금값
    }
    input.addEventListener('input', syncRow);
    input.addEventListener('change', syncRow);
    return h('div', { className: 'edit-remind' }, [h('div', { className: 'remind-row' }, [input, clearBtn]), toRow]);
  }

  /* 반복(선택, v1.8.22): 안 함 · 매일 · 매주(요일 칩) · 매달(1~31일) */
  function renderEditRepeat() {
    var st = editState;
    var freqBtns = REPEAT_OPTIONS.map(function (o) {
      return h('button', {
        text: o[1],
        attrs: { type: 'button', 'data-repeat': o[0], 'aria-pressed': st.repeatFreq === o[0] ? 'true' : 'false' },
        on: {
          click: function () {
            // 매주로 바꿀 때 요일을 하나도 안 골랐으면 오늘 요일을 켜 둔다(빈 요일이 저장되지 않게).
            if (o[0] === 'weekly' && !st.repeatDays.length) {
              var w = C.weekdayOfKey(C.todayKey());
              st.repeatDays = [w < 0 ? 0 : w];
            }
            st.repeatFreq = o[0];
            sync();
          }
        }
      });
    });
    var dayBtns = DAY_LABELS.map(function (label, day) {
      return h('button', {
        text: label,
        attrs: { type: 'button', 'data-day': String(day), 'aria-pressed': st.repeatDays.indexOf(day) >= 0 ? 'true' : 'false' },
        on: {
          click: function () {
            var i = st.repeatDays.indexOf(day);
            if (i >= 0) {
              // 요일은 하나 이상 남긴다(모두 끄면 반복 규칙이 사라짐).
              if (st.repeatDays.length === 1) { toast('요일을 하나 이상 골라 주세요'); return; }
              st.repeatDays.splice(i, 1);
            } else {
              st.repeatDays.push(day);
            }
            st.repeatDays.sort(function (a, b) { return a - b; });
            sync();
          }
        }
      });
    });
    var daysRow = h('div', { className: 'repeat-pick', attrs: { id: 'editRepeatDaysRow' } }, [
      h('span', { className: 'remind-label', text: '요일' }),
      h('div', { className: 'seg days', attrs: { role: 'group', 'aria-label': '반복 요일', id: 'editRepeatDays' } }, dayBtns)
    ]);
    var daySel = h('select', { attrs: { id: 'editRepeatDay', 'aria-label': '매달 반복 날짜' } });
    fillRepeatDaySelect(daySel);
    daySel.value = String(st.repeatDay);
    daySel.addEventListener('change', function () { st.repeatDay = repeatDayValue(daySel.value); if (st.remindCtl) st.remindCtl.retarget(); });
    /* v1.8.99: 자주 쓰는 날(1·10·15·25일)은 칩으로, 나머지는 '직접' 고르기 */
    var QUICK_DAYS = [1, 10, 15, 25];
    var quickBtns = QUICK_DAYS.map(function (d) {
      return h('button', {
        text: d + '일',
        attrs: { type: 'button', 'data-qday': String(d), 'aria-pressed': st.repeatDay === d ? 'true' : 'false' },
        on: { click: function () { st.repeatDay = d; daySel.value = String(d); sync(); } }
      });
    });
    daySel.addEventListener('change', function () { sync(); });
    var dayRow = h('div', { className: 'repeat-pick', attrs: { id: 'editRepeatDayRow' } }, [
      h('div', { className: 'seg days', attrs: { role: 'group', 'aria-label': '매달 반복 날짜' } }, quickBtns),
      h('label', { className: 'day-pick' }, [h('span', { text: '직접' }), daySel])
    ]);
    function sync() {
      freqBtns.forEach(function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-repeat') === st.repeatFreq ? 'true' : 'false');
      });
      dayBtns.forEach(function (b) {
        b.setAttribute('aria-pressed', st.repeatDays.indexOf(Number(b.getAttribute('data-day'))) >= 0 ? 'true' : 'false');
      });
      daysRow.hidden = st.repeatFreq !== 'weekly';
      dayRow.hidden = st.repeatFreq !== 'monthly';
      quickBtns.forEach(function (b) { b.setAttribute('aria-pressed', Number(b.getAttribute('data-qday')) === st.repeatDay ? 'true' : 'false'); });
      if (st.remindCtl) st.remindCtl.retarget(); // v1.8.88
      if (st.onChange) st.onChange(); // v1.8.99
    }
    sync();
    return h('div', { className: 'repeat-edit' }, [
      h('div', { className: 'seg', attrs: { role: 'group', 'aria-label': '반복', id: 'editRepeat' } }, freqBtns),
      daysRow,
      dayRow
    ]);
  }

  /* 수정 시트의 반복 값을 저장할 모양으로(반복 끄면 null → core가 키를 지운다) */
  function editRepeatValue() {
    var st = editState;
    if (!st) return null;
    if (st.repeatFreq === 'daily') return { freq: 'daily' };
    if (st.repeatFreq === 'weekly') return { freq: 'weekly', days: st.repeatDays.slice() };
    if (st.repeatFreq === 'monthly') return { freq: 'monthly', day: st.repeatDay };
    return null;
  }

  /* ---- v1.8.99: 수정 창 구성 ----
     위: [취소] 수정 [저장](index.html 시트 머리) · 이름은 맨 위에 크게 · 나머지는 카드 안 한 줄씩.
     반복·알림·장소처럼 고를 게 많은 줄은 지금 값만 보이고, 누르면 그 자리에서 펼쳐 고친다.
     삭제는 맨 아래 작은 빨간 글자(누르면 확인창). */
  function editCard(rows) { return h('div', { className: 'edit-card' }, rows); }
  function editRow(icon, key, valueNode, opts) {
    var o = opts || {};
    var kids = [iconSvg(icon, 'edit-ic')];
    if (key) kids.push(h('span', { className: 'edit-k', text: key }));
    kids.push(h('div', { className: 'edit-v' }, [valueNode]));
    if (o.tail) kids.push(o.tail);
    return h('div', { className: 'edit-row' + (o.cls ? ' ' + o.cls : ''), attrs: o.attrs || {} }, kids);
  }
  /* 펼치는 줄: [아이콘 이름 지금값 ›] + 아래 펼침 칸(id+'Pane'). 지금값은 id+'Sum'에 적는다. */
  function editFold(icon, key, id, panel, withSub) {
    var pane = h('div', { className: 'edit-open', attrs: { id: id + 'Pane', hidden: true } }, [panel]);
    var row = h('button', {
      className: 'edit-row fold',
      attrs: { type: 'button', id: id + 'Row', 'aria-expanded': 'false', 'aria-controls': id + 'Pane' },
      on: { click: function () { setEditFold(id, pane.hidden); } }
    }, [
      iconSvg(icon, 'edit-ic'),
      h('span', { className: 'edit-k', text: key }),
      h('span', { className: 'edit-v' }, [
        h('span', { className: 'edit-sum', attrs: { id: id + 'Sum' } }),
        withSub ? h('small', { className: 'edit-sub', attrs: { id: id + 'Sub' } }) : null // v1.9.0: 둘째 줄(선택)
      ]),
      h('span', { className: 'edit-chev', text: '›', attrs: { 'aria-hidden': 'true' } })
    ]);
    return [row, pane];
  }
  function setEditFold(id, open) {
    var pane = $id(id + 'Pane'), row = $id(id + 'Row');
    if (pane) pane.hidden = !open;
    if (row) row.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function setEditText(id, text) { var el = $id(id); if (el) el.textContent = text; }
  function editSwitch(id, on, label, onToggle) {
    return h('button', {
      className: 'edit-switch',
      attrs: { type: 'button', id: id, role: 'switch', 'aria-checked': on ? 'true' : 'false', 'aria-pressed': on ? 'true' : 'false', 'aria-label': label },
      on: {
        click: function () {
          var next = this.getAttribute('aria-pressed') !== 'true';
          this.setAttribute('aria-pressed', next ? 'true' : 'false');
          this.setAttribute('aria-checked', next ? 'true' : 'false');
          onToggle(next);
        }
      }
    });
  }
  function editDeleteBlock() {
    return h('div', { className: 'edit-del-wrap' }, [
      h('button', { className: 'edit-delete', text: '삭제', attrs: { type: 'button', id: 'editDelete' } }), // v1.8.98: 이모지·항목 이름 없이
      h('p', { className: 'edit-meta', text: '두 분 기기에서 함께 사라져요' })
    ]);
  }

  /* 할 일: 반복·알림 줄의 지금값 */
  function paintEditShopSums() {
    if (!editState || editState.sec !== 'shopping') return;
    var rp = editRepeatValue();
    setEditText('editRepeatFoldSum', rp ? (C.formatRepeatLabel(rp) || '반복') : '안 함');
    var iso = remindFromInput(val('editRemind'));
    var txt = '없음';
    if (iso) {
      var dt = C.todoDueText({ remindAt: iso }, C.todayKey());
      var who = editState.remindTo === '모두' || !editState.remindTo ? '둘 다 받음' : editState.remindTo + ' 받음';
      txt = (dt ? dt.day + (dt.time ? ' ' + dt.time : '') : fmtRemind(iso)) + ' · ' + who;
    }
    setEditText('editRemindFoldSum', txt);
  }

  /* 데이트: 날짜 아래 'N일 남음' · 장소 줄 */
  function paintEditPlanSums() {
    if (!editState || editState.sec !== 'plans') return;
    var w = val('editWhen'), sub = '';
    if (w) {
      var diff = C.daysBetweenKeys ? C.daysBetweenKeys(C.todayKey(), w) : Math.round((Date.parse(w + 'T00:00') - Date.parse(C.todayKey() + 'T00:00')) / 86400000);
      sub = diff === 0 ? '오늘' : diff > 0 ? diff + '일 남음' : '지난 날';
    }
    var s = $id('editWhenSub');
    if (s) { s.textContent = sub; s.hidden = !sub; }
    var p = editState.place;
    setEditText('editPlaceName', p ? p.name : '장소 없음');
    var ad = $id('editPlaceAddr');
    if (ad) { ad.textContent = p && p.address ? p.address : ''; ad.hidden = !(p && p.address); }
    var nameEl = $id('editPlaceName');
    if (nameEl) nameEl.classList.toggle('empty', !p);
    setEditText('editPlaceToggle', p ? '바꾸기' : '추가');
  }

  /* 기념일: 날짜 아래 '다음: 2027년 1월 5일 (화) · D-31 · 32번째' */
  function paintEditAnnNext() {
    if (!editState || editState.sec !== 'anniversaries') return;
    var box = $id('editAnnNext');
    if (!box) return;
    var d = val('editAnnDate');
    var r = d ? C.annLine({ title: val('editTitle'), date: d, yearly: !!editState.yearly, lunar: !!editState.lunar, leap: !!editState.leap }, C.todayKey()) : null;
    if (!r || !r.date) { box.hidden = true; box.textContent = ''; return; }
    box.textContent = (editState.yearly ? '다음: ' : '') + r.date + (r.lunar ? ' (음력 ' + r.lunar + ')' : '') + ' · ' + r.dday.label + (r.nth && editState.yearly ? ' · ' + r.nth : '');
    box.hidden = false;
  }

  /* ---------- 기념일 미리 알림 (v1.9.0) ----------
     언제(여러 개)·몇 시에·누가 받나요. '언제'를 모두 끄면 알림 끔. */
  function annRemindDayLabel(d) {
    return d === 0 ? '당일' : d === 1 ? '하루 전' : d === 30 ? '한 달 전' : d + '일 전';
  }
  function annRemindHourLabel(hr) {
    if (hr === 12) return '낮 12시';
    if (hr === 0) return '밤 12시';
    if (hr < 12) return '오전 ' + hr + '시';
    return (hr >= 18 ? '저녁 ' : '오후 ') + (hr - 12) + '시';
  }
  function annRemindSummary(r) {
    if (!r || !r.days.length) return { main: '끔', sub: '' };
    return {
      main: r.days.map(annRemindDayLabel).join(' · '),
      sub: annRemindHourLabel(r.hour) + ' · ' + (r.to === '모두' ? '둘 다 받음' : r.to + ' 받음')
    };
  }
  function paintEditAnnRemind() {
    if (!editState || editState.sec !== 'anniversaries' || !editState.annRemind) return;
    var r = editState.annRemind;
    var sm = annRemindSummary(r);
    setEditText('editAnnRemindFoldSum', sm.main);
    var sub = $id('editAnnRemindFoldSub');
    if (sub) { sub.textContent = sm.sub; sub.hidden = !sm.sub; }
    setPressedBy('#editAnnRemindFoldPane [data-ard]', 'data-ard', function (v) { return r.days.indexOf(Number(v)) >= 0; });
    setPressedBy('#editAnnRemindFoldPane [data-arh]', 'data-arh', function (v) { return Number(v) === r.hour; });
    setPressedBy('#editAnnRemindFoldPane [data-art]', 'data-art', function (v) { return v === r.to; });
  }
  function setPressedBy(selector, attr, test) {
    Array.prototype.forEach.call(document.querySelectorAll(selector), function (b) {
      b.setAttribute('aria-pressed', test(b.getAttribute(attr)) ? 'true' : 'false');
    });
  }
  function renderEditAnnRemind() {
    function chips(label, attr, values, text, onPick) {
      return h('div', { className: 'ann-remind-group' }, [
        h('p', { className: 'edit-lab', text: label }),
        h('div', { className: 'seg chips', attrs: { role: 'group', 'aria-label': label } }, values.map(function (v) {
          var a = { type: 'button', 'aria-pressed': 'false' };
          a[attr] = String(v);
          return h('button', { text: text(v), attrs: a, on: { click: function () { onPick(v); paintEditAnnRemind(); } } });
        }))
      ]);
    }
    return h('div', { className: 'ann-remind' }, [
      chips('언제', 'data-ard', C.ANN_REMIND_DAYS, annRemindDayLabel, function (d) {
        var r = editState.annRemind, i = r.days.indexOf(d);
        if (i >= 0) r.days.splice(i, 1); else r.days.push(d);
        r.days.sort(function (a, b) { return b - a; });
      }),
      chips('몇 시에', 'data-arh', C.ANN_REMIND_HOURS, annRemindHourLabel, function (hr) { editState.annRemind.hour = hr; }),
      chips('누가 받나요', 'data-art', ['모두', '모고도리', '도리'], function (v) { return v === '모두' ? '둘 다' : v; },
        function (v) { editState.annRemind.to = v; }),
      h('p', { className: 'edit-hint', text: '알림을 켠 폰에만 와요 · \'언제\'를 다 빼면 꺼져요' })
    ]);
  }

  function renderEditBody() {
    var body = $id('editBody');
    if (!body || !editState) return;
    clear(body);
    var sec = editState.sec;
    var it = editState.draft || findItem(sec, editState.id); // v1.9.50: 채팅에서 담는 중이면 아직 보드에 없는 초안
    if (!it) return;
    var head = $id('h-edit'), cancel = $id('editCancel');
    // v1.8.98: 항목 이름 없이 '수정'만(v1.8.70부터 이모지 없음)
    if (head) head.textContent = '수정';
    if (head && editState.draft) head.textContent = sec === 'shopping' ? '할 일로 담기' : '데이트로 담기';
    if (head && editState.review) head.textContent = '어땠어요?';
    if (cancel) cancel.textContent = editState.review ? '건너뛰기' : '취소';
    if (editState.review) { renderReviewBody(body, it); return; }

    if (sec === 'shopping') {
      editState.owner = it.owner;
      editState.remindTo = it.remindTo || '모두';
      var rp = C.normRepeat(it.repeat);
      editState.repeatFreq = rp ? rp.freq : 'none';
      editState.repeatDays = (rp && rp.freq === 'weekly') ? rp.days.slice() : [];
      editState.repeatDay = (rp && rp.freq === 'monthly') ? rp.day : 1;
      editState.onChange = paintEditShopSums;
      body.appendChild(editInput('editName', { value: it.name, maxlength: 80, placeholder: '할 일', aria: '할 일', cls: 'edit-title' }));
      var repeatFold = editFold('repeat', '반복', 'editRepeatFold', renderEditRepeat());
      var remindFold = editFold('alarm-clock', '알림', 'editRemindFold', renderEditRemind(it));
      body.appendChild(editCard([
        editRow('user', '담당', renderEditSeg(sec, it), { cls: 'owner-row' }),
        repeatFold[0], repeatFold[1],
        remindFold[0], remindFold[1]
      ]));
      body.appendChild(editCard([
        editRow('pencil', '', editInput('editMemo', { value: it.memo, maxlength: 120, placeholder: '메모', aria: '메모', cls: 'edit-plain' })),
        editRow('camera', '', editPhotoField())
      ]));
      body.appendChild(editState.draft ? draftHint() : editDeleteBlock());
      paintEditShopSums();
    } else if (sec === 'plans') {
      editState.done = !!it.done;
      var placeBox = h('div', { className: 'place-first' }, [
        h('div', { className: 'row place-search' }, [
          editInput('editPlaceQuery', { maxlength: 60, placeholder: '장소 검색 (예: 성수 카페)', aria: '장소 검색어' }),
          h('button', { className: 'btn small', text: '검색', attrs: { type: 'button', id: 'editPlaceSearch' } })
        ]),
        h('p', { className: 'place-note', attrs: { id: 'editPlaceNote', hidden: true } }),
        h('div', { className: 'place-results', attrs: { id: 'editPlaceResults', hidden: true } }),
        h('div', { className: 'place-chip-row', attrs: { id: 'editPlaceChipRow', hidden: true } }, [
          h('div', { className: 'place-chip', attrs: { id: 'editPlaceChip' } })
        ])
      ]);
      body.appendChild(editInput('editTitle', { value: it.title, maxlength: 80, placeholder: '예: 남산 산책', aria: '제목', cls: 'edit-title' }));
      var whenWrap = h('div', { className: 'edit-two' }, [
        editInput('editWhen', { type: 'date', value: it.when || '', aria: '날짜' }),
        h('small', { className: 'edit-sub', attrs: { id: 'editWhenSub', hidden: true } })
      ]);
      var placeVal = h('div', { className: 'edit-two' }, [
        h('span', { className: 'edit-place-name', attrs: { id: 'editPlaceName' } }),
        h('small', { className: 'edit-sub', attrs: { id: 'editPlaceAddr', hidden: true } })
      ]);
      var placeBtn = h('button', {
        className: 'edit-mini', attrs: { type: 'button', id: 'editPlaceToggle', 'aria-controls': 'editPlacePane' },
        on: {
          click: function () {
            var pane = $id('editPlacePane');
            if (!pane) return;
            pane.hidden = !pane.hidden;
            if (!pane.hidden && $id('editPlaceQuery')) { try { $id('editPlaceQuery').focus(); } catch (e) { /* 무시 */ } }
          }
        }
      });
      body.appendChild(editCard([
        editRow('calendar-heart', '날짜', whenWrap),
        editRow('map-pin', '', placeVal, { tail: placeBtn }),
        h('div', { className: 'edit-open', attrs: { id: 'editPlacePane', hidden: true } }, [placeBox])
      ]));
      body.appendChild(editCard([
        editRow('pencil', '', editInput('editMemo', { value: it.memo, maxlength: 200, placeholder: '메모', aria: '메모', cls: 'edit-plain' })),
        editRow('camera', '', editPhotoField())
      ]));
      if (!editState.draft) {
        var rvRows = reviewRows(it);
        var showReview = function (on) { rvRows.forEach(function (x) { x.hidden = !on; }); }; // v1.9.50: 다녀온 곳만 후기를 적는다
        body.appendChild(editCard([
          editRow('check', '', h('span', { text: '다녀왔어요' }), { tail: editSwitch('editPlanDone', editState.done, '다녀왔어요', function (on) { editState.done = on; showReview(on); }) })
        ].concat(rvRows)));
        showReview(editState.done);
      }
      body.appendChild(editState.draft ? draftHint() : editDeleteBlock());
    } else if (sec === 'anniversaries') {
      editState.yearly = !!it.yearly;
      editState.lunar = !!it.lunar;
      editState.leap = !!it.leap;
      editState.annRemind = C.annRemindOf(it); // v1.9.0: 미리 알림(복사본)
      body.appendChild(editInput('editTitle', { value: it.title, maxlength: 80, placeholder: '예: 결혼기념일', aria: '기념일 이름', cls: 'edit-title' }));
      /* v1.8.43: 양력/음력 — 음력일 때만 윤달 버튼이 보인다. v1.8.99: 한 줄에 함께 */
      var cal = h('div', { className: 'seg ann-cal-seg', attrs: { role: 'group', 'aria-label': '달력 기준' } }, [
        h('button', {
          text: '양력',
          attrs: { type: 'button', id: 'editAnnSolar', 'aria-pressed': editState.lunar ? 'false' : 'true' },
          on: { click: function () { setEditCalendar(false); paintEditAnnNext(); } }
        }),
        h('button', {
          text: '음력',
          attrs: { type: 'button', id: 'editAnnLunar', 'aria-pressed': editState.lunar ? 'true' : 'false' },
          on: { click: function () { setEditCalendar(true); paintEditAnnNext(); } }
        }),
        h('button', {
          text: '윤달',
          attrs: { type: 'button', id: 'editAnnLeap', 'aria-pressed': editState.leap ? 'true' : 'false', hidden: !editState.lunar },
          on: { click: function () { setEditCalendar(!!(editState && editState.lunar), !(editState && editState.leap)); paintEditAnnNext(); } }
        })
      ]);
      body.appendChild(editCard([
        editRow('sun-moon', '달력', cal),
        editRow('calendar-heart', '날짜', editInput('editAnnDate', { type: 'date', value: it.date || '', aria: '날짜' })),
        h('div', { className: 'edit-open edit-preview' }, [
          h('p', { className: 'lunar-preview', attrs: { id: 'editAnnLunarPreview', hidden: true } }),
          h('p', { className: 'ann-next', attrs: { id: 'editAnnNext', hidden: true } })
        ]),
        editRow('repeat', '', h('span', { text: '매년 반복' }), {
          tail: editSwitch('editAnnYearly', editState.yearly, '매년 반복', function (on) {
            editState.yearly = on;
            setAnnPreview('edit');
            paintEditAnnNext();
          })
        })
      ].concat(editFold('bell', '알림', 'editAnnRemindFold', renderEditAnnRemind(), true))));
      body.appendChild(editDeleteBlock());
      paintEditAnnRemind();
      // 시트가 문서에 붙은 뒤라 음력이면 미리보기를 바로 계산해 둔다.
      setAnnPreview('edit');
      paintEditAnnNext();
    } else {
      body.appendChild(h('textarea', {
        className: 'edit-note-text',
        attrs: { id: 'editNoteText', 'aria-label': '채팅 내용', maxlength: 300, rows: 3, value: it.text }
      }));
      // v1.8.99: '반응 달기'는 꾹 누르기 메뉴에 있어 수정 창에서는 뺐다.
      body.appendChild(editCard([editRow('camera', '', editPhotoField(true))]));
      body.appendChild(editDeleteBlock());
    }

    // 시트를 새로 그렸으니 이벤트를 붙인다(요소가 방클 때마다 새로 만들어지므로).
    bindEditSheet();
  }

  function bindEditSheet() {
    // v1.8.99: 저장·취소는 시트 머리(index.html)에 고정이라 init에서 한 번만 붙인다. '반응 달기'는 뺐다.
    if ($id('editDelete')) $id('editDelete').addEventListener('click', deleteFromEdit);
    if ($id('editPlaceSearch')) $id('editPlaceSearch').addEventListener('click', function () { searchPlaces('edit'); });
    var q = $id('editPlaceQuery');
    if (q) {
      q.addEventListener('keydown', function (e) {
        if (e && e.key === 'Enter') {
          if (e.preventDefault) e.preventDefault();
          searchPlaces('edit');
        }
      });
    }
    var input = $id('editPhotoInput'), btn = $id('editPhotoBtn');
    if (btn) btn.addEventListener('click', function () { if (input) input.click(); });
    if (input) {
      input.addEventListener('change', function () {
        if (editState && editState.sec === 'notes') {
          // v1.8.13: 쪽지 수정에서도 사진을 여러 장 더하거나 뺄 수 있다
          pickEditPhotos(input.files);
        } else {
          handlePhotoPick('edit', input.files && input.files[0]);
        }
        input.value = '';
      });
    }
    var annDateEl = $id('editAnnDate');
    if (annDateEl) {
      annDateEl.addEventListener('input', function () { setAnnPreview('edit'); paintEditAnnNext(); });
      annDateEl.addEventListener('change', paintEditAnnNext);
    }
    var whenEl = $id('editWhen');
    if (whenEl) { whenEl.addEventListener('input', paintEditPlanSums); whenEl.addEventListener('change', paintEditPlanSums); }
    renderPhotoPreview('edit');
    renderPlaceChip('edit');
    renderPlaceResults('edit');
    paintEditPlanSums();
  }

  function openEditSheet() {
    var sheet = $id('editSheet'), back = $id('editBackdrop');
    if (!sheet) return;
    sheet.classList.add('open');
    sheet.setAttribute('aria-hidden', 'false');
    if (back) back.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  /* ---- v1.9.38: 시트를 손잡이로 끌어 내려 닫기 ----
     시트 맨 위에 손잡이(회색 막대)가 있어 아이폰 사용자는 끌어 내리면 닫힐 거라 여기는데, 예전에는 아무 일도
     없었다. 이제 손잡이·제목 줄(.handle)을 아래로 끌면 시트가 손가락을 따라 내려가고, 90px 넘게 끌었거나 빠르게
     튕기면 그 시트의 바깥(배경)을 누른 것과 똑같이 닫는다(각 시트의 닫기 함수가 그대로 돈다). 덜 끌면 제자리로.
     ✕ 같은 버튼을 누르는 것은 움직임이 6px 안이라 끌기로 치지 않는다. */
  var SHEET_DRAG = { start: 6, close: 90, flick: 0.4 }; // flick: px/ms(천천히 끌기 0.1~0.3 · 튕기기 0.5 이상)
  var SHEET_DRAG_PAIRS = [['editSheet', 'editBackdrop'], ['gameSheet', 'gameBackdrop'], ['qaSheet', 'qaBackdrop'], ['gallerySheet', 'galleryBackdrop'], ['profileSheet', 'profileBackdrop']]; // v1.9.40: 프로필
  /* v1.9.52: 손잡이가 그려져 있는데 끌리지 않던 창(위치 보내기·그림 퀴즈·날짜 고르기)도 같은 끌기를 쓴다.
     o.handle: 끄는 자리, o.hit: 그 안에서도 끌기가 되는 곳인지, o.isOpen, o.shut: 닫기(제자리로 되돌리는 함수를 받는다) */
  function bindSheetDrag(sheet, backdrop, o) {
    var opt = o || {};
    var handle = opt.handle || (sheet && sheet.querySelector ? sheet.querySelector('.handle') : null);
    if (!handle || !(backdrop || opt.shut) || handle._dragBound) return false;
    handle._dragBound = true;
    var d = null;
    function reset() {
      sheet.style.transition = '';
      sheet.style.transform = '';
      sheet.classList.remove('dragging');
    }
    handle.addEventListener('pointerdown', function (e) {
      if (opt.isOpen ? !opt.isOpen() : !sheet.classList.contains('open')) return;
      if (opt.hit && !opt.hit(e.target)) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      d = { id: e.pointerId, y: e.clientY, x: e.clientX, t: Date.now(), dy: 0, on: false, last: e.clientY, lastT: Date.now(), v: 0 };
    });
    handle.addEventListener('pointermove', function (e) {
      if (!d || e.pointerId !== d.id) return;
      var dy = e.clientY - d.y, dx = e.clientX - d.x;
      if (!d.on) {
        if (dy < SHEET_DRAG.start || Math.abs(dx) > dy) { if (Math.abs(dx) > SHEET_DRAG.start || dy < -SHEET_DRAG.start) d = null; return; }
        d.on = true;
        try { handle.setPointerCapture(e.pointerId); } catch (err) { /* 못 잡아도 끌기는 된다 */ }
        sheet.classList.add('dragging');
        sheet.style.transition = 'none';
      }
      var now = Date.now();
      if (now > d.lastT) { d.v = (e.clientY - d.last) / (now - d.lastT); d.last = e.clientY; d.lastT = now; }
      d.dy = Math.max(0, dy);
      sheet.style.transform = 'translateY(' + d.dy + 'px)';
      if (e.cancelable) e.preventDefault();
    });
    function end(e) {
      if (!d || (e && e.pointerId !== d.id)) return;
      var st = d; d = null;
      if (!st.on) return;
      var shut = e && e.type !== 'pointercancel' && (st.dy > SHEET_DRAG.close || (st.v > SHEET_DRAG.flick && st.dy > 20));
      // 손을 뗀 직후 생기는 click이 ✕나 제목 버튼을 누르지 않게 한 번 막는다
      //   (click이 안 오는 브라우저도 있으므로 0.4초 뒤에는 막기를 푼다)
      var stop = function (ev) { ev.stopPropagation(); ev.preventDefault(); handle.removeEventListener('click', stop, true); };
      handle.addEventListener('click', stop, true);
      setTimeout(function () { handle.removeEventListener('click', stop, true); }, 400);
      sheet.style.transition = '';
      if (shut && opt.shut) opt.shut(reset);
      else if (shut) {
        sheet.style.transform = '';
        sheet.classList.remove('dragging');
        backdrop.click();
      } else {
        reset();
      }
    }
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    return true;
  }
  /* hidden으로 여닫는 창: 끌던 자리에서 아래로 마저 내려간 뒤 닫는다 */
  function slideShut(sheet, reset, close) {
    sheet.style.transition = 'transform .18s ease-in';
    sheet.style.transform = 'translateY(105%)';
    setTimeout(function () { close(); reset(); }, 180);
  }
  /* 그리던 그림이 있으면 닫기 전에 묻는다(다시 열면 새 종이라 그림이 사라진다) */
  function askCloseDraw(go) {
    if (!draw.strokes.length) { go(); return; }
    showConfirm({ title: '그리던 그림을 지울까요?', message: '닫으면 지금 그린 그림이 사라져요.', confirmText: '지우고 닫기', cancelText: '계속 그리기' }).then(function (yes) { if (yes && draw.open) go(); });
  }
  function bindSheetDrags() {
    var n = 0;
    SHEET_DRAG_PAIRS.forEach(function (p) { if (bindSheetDrag($id(p[0]), $id(p[1]))) n++; });
    var loc = $id('locSheet'), dr = $id('drawSheet');
    if (loc && bindSheetDrag(loc, null, { handle: $id('locHandle'), isOpen: locSheetOpen, shut: function (reset) { slideShut(loc, reset, closeLocSheet); } })) n++;
    if (dr && bindSheetDrag(dr, null, { handle: $id('drawHandle'), isOpen: function () { return !dr.hidden; }, shut: function (reset) {
      if (draw.strokes.length) { reset(); askCloseDraw(function () { slideShut(dr, reset, closeDrawSheet); }); }
      else slideShut(dr, reset, closeDrawSheet);
    } })) n++;
    return n;
  }

  /* v1.9.48: 시트가 내려가는 0.2초 사이에 버튼·스위치를 누르면 editState가 이미 비어 오류가 났다.
     수정 중이 아닐 때 시트 안에서 생긴 누름·입력은 여기서 멈춘다. */
  function guardEditSheet() {
    var box = $id('editBody');
    if (!box || !box.addEventListener) return;
    ['click', 'input', 'change'].forEach(function (type) {
      box.addEventListener(type, function (e) { if (!editState) { e.stopPropagation(); e.preventDefault(); } }, true);
    });
  }
  /* v1.9.49: 고친 것이 있는지 — 열었을 때의 값과 지금 값을 견준다 */
  var EDIT_VALUE_IDS = ['editName', 'editTitle', 'editMemo', 'editWhen', 'editAnnDate', 'editRemind', 'editNoteText', 'editReviewText'];
  function editSnapshot() {
    var s = editState;
    return JSON.stringify([
      EDIT_VALUE_IDS.map(val), s.owner, s.remindTo, s.repeatFreq, s.repeatDays, s.repeatDay,
      s.yearly, s.lunar, s.leap, s.annRemind, s.done, s.again, s.place, ui.photos.edit, editPhotos
    ]);
  }
  /* 바깥 누르기·끌어 내리기·Escape·뒤로 가기: 고친 것이 있으면 버릴지 묻는다([취소]는 바로 닫는다). */
  function askCloseEdit() {
    var st = editState;
    if (!st || editSnapshot() === st.before) { closeEditSheet(); return; }
    if (confirmUI.open) return;
    showConfirm({
      danger: true, title: '고친 내용을 버릴까요?', message: '아직 저장하지 않았어요.',
      confirmText: '버리기', cancelText: '계속 고치기'
    }).then(function (ok) { if (ok && editState === st) closeEditSheet(); });
  }
  function backFromEdit() {
    if (!confirmUI.open && (!editState || editSnapshot() === editState.before)) { closeEditSheet(true); return; }
    backOpen('edit', backFromEdit); // 창은 그대로 두므로 걷힌 기록 칸을 다시 쌓는다
    if (confirmUI.open) closeConfirm(false); else askCloseEdit();
  }
  function closeEditSheet(fromBack) {
    var sheet = $id('editSheet'), back = $id('editBackdrop');
    if (!sheet) return;
    if (fromBack !== true) backClosed('edit');
    if (!sheet.classList.contains('open')) { editState = null; editPhotos = []; return; }
    if (editState && editState.checked) planDoneToast(editState.id); // v1.9.50: 후기는 건너뛰었다
    sheet.classList.remove('open');
    sheet.setAttribute('aria-hidden', 'true');
    if (back) back.classList.remove('open');
    editState = null;
    editPhotos = [];
    var light = $id('lightbox');
    var gallery = $id('gallerySheet');
    var otherOpen = (light && light.classList.contains('open')) || (gallery && gallery.classList.contains('open'));
    if (!otherOpen) document.body.style.overflow = '';
    // v1.8.38: 수정 창을 닫았으니 새 버전을 기다리고 있었다면 지금이 빈틈인지 살핀다.
    maybeApplyPendingUpdate();
  }

  /* ---- v1.9.50: 채팅에서 할 일·데이트로 담기 ----
     꾹 누르기 메뉴의 '할 일로·데이트로' → 내용을 미리 채운 수정 창(초안) → 저장해야 담긴다.
     문장 정리는 core.js의 chatToTodo·chatToPlan(폰 안에서만). 초안은 보드에 없으니 저장 전에는 상대에게 아무것도 가지 않는다. */
  function canPickNote(it, sec) {
    if (!it || it.deleted || it.quiz || it.stk) return false;
    if (it.loc) return sec === 'plans';
    return !!String(it.text || '').trim() || C.notePhotos(it).length > 0;
  }
  function draftHint() {
    return h('p', { className: 'edit-meta edit-draft-hint', text: '저장을 눌러야 담겨요. 채팅은 그대로 있어요.' });
  }
  function pickFromMenu(it, sec) {
    if (ui.reactOpen) closeReactPicker();
    if (!canPickNote(it, sec)) return false;
    var text = it.loc ? '' : String(it.text || ''), draft;
    if (sec === 'shopping') {
      var t = C.chatToTodo(text, it.author, it.createdAt, Date.now());
      draft = { name: t.name, owner: t.owner === C.BOTH && !peerKnowsBoth() ? '아무나' : t.owner, memo: t.memo, remindAt: remindFromInput(t.remind), remindTo: '모두' };
    } else {
      var link = firstLinkOf(text), le = link ? linkEntry(link) : null;
      var p = C.chatToPlan(text, it.createdAt, Date.now(), le && le.ok ? le.title : '');
      draft = { title: p.title, when: p.when, memo: p.memo };
      if (it.loc) {
        // 이름 없이 보낸 위치('보낸 위치')면 제목은 비워 두고 주소만 장소로
        var named = it.loc.name && it.loc.name !== '보낸 위치' ? it.loc.name : '';
        draft.title = named;
        draft.place = C.normPlace({ name: named || it.loc.addr || '보낸 위치', address: it.loc.addr || '', lat: it.loc.lat, lng: it.loc.lng });
      }
    }
    draft.photo = C.notePhotos(it)[0] || '';
    return openEditWith(sec, '', draft, { draft: draft });
  }

  /* 담은 뒤 안내 글의 '보기' — 그 탭으로 가서 방금 담은 것을 잠깐 밝힌다(접힌 묶음에 있으면 펴서) */
  function showAdded(sec, item) {
    switchTab(sec);
    if (sec === 'shopping' && C.todoGroup(item, C.todayKey()) === 'later' && !ui.todoLaterOpen) { ui.todoLaterOpen = true; renderShop(); }
    var el = document.querySelector('#view-' + sec + ' [data-item="' + item.id + '"]');
    if (!el) return false;
    if (el.scrollIntoView) { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* 무시 */ } }
    el.classList.add('flash');
    setTimeout(function () { el.classList.remove('flash'); }, 1600);
    return true;
  }

  /* ---- v1.9.50: 데이트 후기 ----
     '다녀왔어요'를 체크하면 한 줄 소감과 '또 갈래요'를 묻는다(건너뛰어도 된다). 사람마다 자기 것만 적고 고친다. */
  function myReview(it) {
    return (it && it.review && it.review[cfg.user]) || { text: '', again: false, t: 0 };
  }
  function reviewRows(it) {
    var mine = myReview(it), other = OTHER[cfg.user], theirs = (it.review && it.review[other]) || null;
    editState.again = mine.again;
    return [
      editRow('pencil', '', editInput('editReviewText', { value: mine.text, maxlength: C.REVIEW_MAX, placeholder: '한 줄 소감 (안 적어도 돼요)', aria: '한 줄 소감', cls: 'edit-plain' })),
      editRow('repeat', '', h('span', { text: '또 갈래요' }), { tail: editSwitch('editReviewAgain', mine.again, '또 갈래요', function (on) { editState.again = on; }) }),
      theirs && (theirs.text || theirs.again) ? editRow('user', '', reviewLine({ user: other, text: theirs.text, again: theirs.again })) : null
    ].filter(Boolean);
  }
  /* '도리 맛있었어 · 또 갈래요' 한 줄 */
  function reviewLine(r) {
    return h('p', { className: 'plan-rv ' + ownerClass(r.user), attrs: { 'data-review': r.user } }, [
      h('b', { text: r.user }), ' ' + r.text + (r.text && r.again ? ' ' : ''),
      r.again ? h('span', { className: 'rv-again', text: (r.text ? '· ' : '') + '또 갈래요' }) : null
    ]);
  }
  function renderReviewBody(body, it) {
    body.appendChild(h('p', { className: 'review-title', text: it.title }));
    body.appendChild(editCard(reviewRows(it)));
    if (editState.checked) body.appendChild(h('div', { className: 'edit-del-wrap' }, [
      h('button', {
        className: 'review-undo', text: '아직 안 다녀왔어요', attrs: { type: 'button', id: 'reviewUndo' },
        on: { click: function () { var id = editState.id; editState.checked = false; closeEditSheet(); undoDone('plans', id, togglePlan); } }
      })
    ]));
  }
  /* checked: 방금 체크해서 연 것 — 그때만 '아직 안 다녀왔어요'(되돌리기)를 보인다 */
  function openReview(id, checked) {
    var it = findItem('plans', id);
    return it && it.done ? openEditWith('plans', id, it, { review: true, checked: !!checked }) : null;
  }
  /* 내 후기가 바뀌었으면 새 review, 그대로면 null(시각만 바뀌어 상대 폰에 헛소식이 가지 않게) */
  function reviewPatch(it) {
    var mine = myReview(it), text = val('editReviewText').trim(), again = !!editState.again;
    if (text === mine.text && again === mine.again) return null;
    var out = {};
    Object.keys(it.review || {}).forEach(function (u) { out[u] = it.review[u]; });
    out[cfg.user] = { text: text, again: again, t: Date.now() };
    return out;
  }
  function saveReview() {
    var it = findItem('plans', editState.id), rv = it ? reviewPatch(it) : null;
    if (rv) { board = C.updateItem(board, 'plans', it.id, { review: rv }, Date.now()); commit(); editState.checked = false; }
    closeEditSheet();
    if (rv) toast('후기를 남겼어요');
  }

  function openEdit(sec, id) {
    var it = findItem(sec, id);
    return it ? openEditWith(sec, id, it) : undefined;
  }
  function openEditWith(sec, id, it, mode) {
    editState = {
      draft: (mode && mode.draft) || null, review: !!(mode && mode.review), checked: !!(mode && mode.checked), // v1.9.50
      sec: sec, id: id, owner: it.owner || '아무나', remindTo: it.remindTo || '모두',
      yearly: !!it.yearly, lunar: !!it.lunar, leap: !!it.leap,
      place: it.place || null, results: [], seq: 0
    };
    editPhotos = (sec === 'notes') ? C.notePhotos(it) : [];
    ui.photos.edit = it.photo || '';
    renderEditBody();
    editState.before = editSnapshot();
    openEditSheet();
    backOpen('edit', backFromEdit); // v1.9.49: 뒤로 가기는 수정 창만 닫는다
    return editState;
  }

  function saveEdit() {
    if (!editState) return;
    if (editState.review) { saveReview(); return; }
    var sec = editState.sec, id = editState.id, draft = editState.draft;
    var it = draft || findItem(sec, id);
    if (!it) { closeEditSheet(); return; }
    var patch = null;
    if (sec === 'shopping') {
      var name = val('editName').trim();
      if (!name) { toast('할 일을 적어 주세요'); return; }
      patch = {
        name: name,
        owner: editState.owner,
        memo: val('editMemo').trim(),
        remindAt: remindFromInput(val('editRemind')),
        remindTo: editState.remindTo || '모두',
        // v1.8.22: 반복을 끄면 null → core.normItem이 repeat 키를 지운다.
        repeat: editRepeatValue()
      };
    } else if (sec === 'plans') {
      var title = val('editTitle').trim();
      if (!title) { toast('제목을 적어 주세요'); return; }
      // link는 patch에 넣지 않는다: 예전에 적어 둔 링크는 그대로 남고(데이터 호환), 새 링크는 받지 않는다.
      patch = { title: title, when: val('editWhen'), memo: val('editMemo').trim(), place: editState.place || null, done: !!editState.done }; // v1.8.99: 다녀왔어요
      var rv = !draft && patch.done ? reviewPatch(it) : null; // v1.9.50
      if (rv) patch.review = rv;
    } else if (sec === 'anniversaries') {
      var at = val('editTitle').trim();
      var ad = val('editAnnDate');
      if (!at) { toast('기념일 이름을 적어 주세요'); return; }
      if (!ad) { toast('날짜를 골라 주세요'); return; }
      // v1.8.43: 양력이면 lunar·leap가 false로 가서 core.normItem이 두 키를 지운다.
      patch = {
        title: at, date: ad, yearly: !!editState.yearly,
        lunar: !!editState.lunar, leap: !!(editState.lunar && editState.leap)
      };
      // v1.9.0: 미리 알림 설정과, 서버가 알림 시각을 만들 앞으로의 양력 날짜
      patch.remind = C.normAnnRemind(editState.annRemind) || C.annRemindDefault();
      patch.annDates = C.annDates(patch, C.todayKey());
    } else {
      var text = val('editNoteText').trim();
      if (!text) { toast('채팅 내용을 적어 주세요'); return; }
      patch = { text: text };
    }
    if (sec === 'notes') {
      // v1.8.13: 쪽지 사진은 여러 장(photos). 빈 목록도 보내야 예전 photos가 남지 않는다.
      patch.photos = C.safePhotos(editPhotos);
      patch.photo = patch.photos[0] || '';
    } else if (sec === 'shopping' || sec === 'plans') {
      patch.photo = C.safePhoto(ui.photos.edit);
    }
    var added = null;
    if (draft) {
      // v1.9.50: 채팅에서 담기 — 추가 폼과 같은 길(addItem)로 넣어 상대에게도 알림이 간다. 지금 필터에 가려지면 '전체'로.
      patch.done = false;
      if (!patch.remindAt) delete patch.remindTo;
      if (sec === 'shopping' && !C.filterShopping([patch], ui.shopFilter, cfg.user).length) ui.shopFilter = 'all';
      if (sec === 'plans' && !C.filterPlans([patch], ui.planFilter).length) ui.planFilter = 'all';
      added = addItem(sec, patch);
    } else board = C.updateItem(board, sec, id, patch, Date.now());
    ui.photos.edit = '';
    editPhotos = [];
    if (!added) commit();
    closeEditSheet();
    if (added) toast(sec === 'shopping' ? '할 일에 담았어요' : '데이트에 담았어요', function () { showAdded(sec, added); }, '보기');
    else toast('수정했어요');
    if (sec === 'shopping' && patch.remindAt && !syncConfigured()) toast('알림은 ⚙️ 설정의 실시간 동기화를 켜야 도착해요');
    if (sec === 'anniversaries' && patch.remind.days.length && !syncConfigured()) toast('기념일 알림은 ⚙️ 설정의 실시간 동기화를 켜야 도착해요');
  }

  function deleteFromEdit() {
    if (!editState) return;
    var sec = editState.sec, id = editState.id;
    // 시트를 닫지 않고 바로 확인 모달을 띄운다(모달이 시트보다 위에 뜬다).
    deleteItem(sec, id, sec === 'shopping' ? '할 일' : sec === 'plans' ? '계획' : sec === 'anniversaries' ? '기념일' : '채팅');
  }

  /* ================= 상단 날짜·날씨 (v1.8.11) =================
     헤더의 '실시간 동기화' 배지 자리에 오늘 날짜와 지금 위치의 날씨를 보여 준다.
     - 날짜: 기기의 지역 시각(자정이 지나면 다음 날로 바뀐다).
     - 날씨: 기기 위치(geolocation) → Open-Meteo(무료·키 없음).
       30분 동안은 저장해 둔 값을 바로 보여 주고, 오래됐거나 화면에 다시 들어오면
       뒤에서 조용히 새로 받는다. 위치를 못 쓰면 날짜만 남기고 아무 오류도 띄우지 않는다. */
  var WEATHER_TTL = 30 * 60 * 1000;      // 이보다 오래된 날씨는 뒤에서 새로 받는다
  var WEATHER_TICK = 30 * 60 * 1000;     // 30분마다 날짜·날씨 확인(자정이 지나면 날짜도 바뀜)
  var GEO_TIMEOUT = 8000;
  var WEATHER_TIMEOUT = 8000;
  var WEATHER_API = 'https://api.open-meteo.com/v1/forecast';
  var weather = { lat: null, lon: null, temp: null, code: null, at: 0, busy: false, ticked: false,
    v: 0, max: null, min: null, pop: null, hours: [], open: false }; // v1.8.91: 최고·최저·비 확률·시간별(v=2)

  function loadWeather() {
    var raw = readLS(LS_WEATHER);
    if (!raw) return;
    try {
      var w = JSON.parse(raw);
      if (!w || typeof w !== 'object') return;
      var lat = Number(w.lat), lon = Number(w.lon);
      var t = (w.temp === null || w.temp === undefined || w.temp === '') ? NaN : Number(w.temp);
      var c = (w.code === null || w.code === undefined || w.code === '') ? NaN : Number(w.code);
      var at = Number(w.at);
      if (isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        weather.lat = lat; weather.lon = lon;
      }
      if (isFinite(t) && t > -90 && t < 60 && isFinite(c)) { weather.temp = t; weather.code = c; }
      weather.at = isFinite(at) && at > 0 ? at : 0;
      // v1.8.91: 자세한 날씨(저장본이 예전 모양이면 v=0 → 곧 새로 받는다)
      if (w.v === 2) {
        var det = C.weatherDetail({ daily: { temperature_2m_max: [w.max], temperature_2m_min: [w.min], precipitation_probability_max: [w.pop] } });
        weather.max = det.max; weather.min = det.min; weather.pop = det.pop;
        weather.hours = Array.isArray(w.hours) ? w.hours.filter(function (x) {
          return x && isFinite(Number(x.h)) && isFinite(Number(x.temp)) && isFinite(Number(x.code));
        }).slice(0, 12) : [];
        weather.v = 2;
      }
    } catch (e) { /* 깨진 값은 버린다 */ }
  }

  function saveWeather() {
    writeLS(LS_WEATHER, JSON.stringify({
      lat: weather.lat, lon: weather.lon, temp: weather.temp, code: weather.code, at: weather.at,
      v: weather.v, max: weather.max, min: weather.min, pop: weather.pop, hours: weather.hours
    }));
  }

  function weatherFresh() {
    return weather.temp !== null && weather.code !== null && weather.v === 2
      && weather.at > 0 && (Date.now() - weather.at) < WEATHER_TTL;
  }

  function renderDateWeather() {
    var dateEl = $id('headerDate');
    var dateText = C.headerDateKo(new Date());
    if (dateEl) dateEl.textContent = dateText;

    var parts = [];
    if (weather.temp !== null && weather.code !== null) {
      var emoji = C.weatherEmoji(weather.code);
      var temp = C.fmtTemp(weather.temp);
      if (emoji) parts.push(emoji);
      if (temp) parts.push(temp);
      var more = C.weatherHeadline(weather); // v1.8.91: ↑최고 ↓최저 (· ☔ 비 확률)
      if (more) parts.push(more);
    }
    var box = $id('headerWeather');
    if (box) { box.textContent = parts.join(' '); box.hidden = !parts.length; }
    var sep = $id('headerWeatherSep');
    if (sep) sep.hidden = !parts.length;

    var btn = $id('headerDateWeather');
    if (btn) {
      var label = dateText;
      if (parts.length) {
        label += ' · ' + C.weatherText(weather.code) + ' ' + C.fmtTemp(weather.temp);
        if (weather.max !== null && weather.min !== null) label += ' · 최고 ' + Math.round(weather.max) + '도 최저 ' + Math.round(weather.min) + '도';
        if (weather.pop !== null && weather.pop >= 30) label += ' · 비 올 확률 ' + Math.round(weather.pop) + '%';
      }
      btn.setAttribute('aria-label', label + (parts.length ? ' · 눌러서 시간별 날씨' : ' · 날씨 새로고침'));
      btn.setAttribute('aria-expanded', weather.open ? 'true' : 'false');
    }
    renderWeatherPanel();
    renderTodayWx(); // v1.9.17: 오늘 탭 날씨
  }

  /* v1.8.91: 날씨를 누르면 펼치는 시간별 예보(앞으로 12시간) — 같은 호출로 받은 값이라 추가 호출 없음 */
  function renderWeatherPanel() {
    var panel = $id('weatherPanel');
    if (!panel) return;
    var hours = weather.hours || [];
    panel.hidden = !(weather.open && hours.length);
    if (panel.hidden) return;
    clear(panel);
    var strip = h('div', { className: 'wx-strip', attrs: { role: 'list', 'aria-label': '시간별 날씨' } }, hours.map(function (x, i) {
      /* 첫 칸(지금)은 위 한 줄과 같은 '현재' 값을 써서 숫자가 어긋나지 않게 */
      if (i === 0 && weather.temp !== null && weather.code !== null) x = { h: x.h, temp: weather.temp, code: weather.code, pop: x.pop };
      var pop = x.pop === null || x.pop === undefined ? null : Math.round(x.pop);
      return h('div', { className: 'wx-hour' + (pop !== null && pop >= 30 ? ' wet' : ''), attrs: { role: 'listitem', 'aria-label': (i === 0 ? '지금' : x.h + '시') + ' ' + C.weatherText(x.code) + ' ' + Math.round(x.temp) + '도' + (pop !== null ? ' 비 ' + pop + '%' : '') } }, [
        h('span', { className: 'wx-h', text: i === 0 ? '지금' : x.h + '시' }),
        h('span', { className: 'wx-e', text: C.weatherEmoji(x.code) }),
        h('span', { className: 'wx-t', text: Math.round(x.temp) + '°' }),
        h('span', { className: 'wx-p', text: pop !== null && pop > 0 ? pop + '%' : '' })
      ]);
    }));
    var at = weather.at ? new Date(weather.at) : null;
    var foot = h('div', { className: 'wx-foot' }, [
      h('span', { text: at ? pad(at.getHours()) + ':' + pad(at.getMinutes()) + ' 기준 · Open-Meteo' : '' }),
      h('button', { className: 'wx-refresh', text: '↻ 새로고침', attrs: { type: 'button', id: 'weatherRefresh' },
        on: { click: function (e) { if (e && e.stopPropagation) e.stopPropagation(); refreshWeather(true); } } })
    ]);
    panel.appendChild(strip);
    panel.appendChild(foot);
  }

  /* 날씨를 누르면: 날씨가 있으면 시간별 예보를 펼치고/접고(오래됐으면 뒤에서 새로 받음),
     아직 날씨가 없으면 예전처럼 바로 다시 받는다(위치 안내 포함). */
  function toggleWeatherPanel() {
    if (weather.temp === null || weather.code === null) { refreshWeather(true); return; }
    weather.open = !weather.open;
    var noHours = !(weather.hours || []).length;
    if (weather.open && (noHours || !weatherFresh())) refreshWeather(noHours);
    renderDateWeather();
  }

  function geoAvailable() {
    return !!(root.navigator && root.navigator.geolocation
      && typeof root.navigator.geolocation.getCurrentPosition === 'function');
  }

  /* 지금 위치(한 번). 시간이 지나거나 거절당하면 null을 돌려준다.
     ?wx=37.5665,126.978 처럼 주소에 좌표를 넣으면 위치 권한 없이 그 자리 날씨를 보여 준다(미리보기·점검용). */
  /* 주소의 쿼리 값 하나(URLSearchParams가 없는 아주 오래된 웹뷰에서도 동작) */
  function queryValue(search, key) {
    var q = String(search === null || search === undefined ? '' : search);
    var mark = q.indexOf('?');
    if (mark >= 0) q = q.slice(mark + 1);
    var parts = q.split('&');
    for (var i = 0; i < parts.length; i++) {
      var eq = parts[i].indexOf('=');
      if (eq < 0) continue;
      if (parts[i].slice(0, eq) !== key) continue;
      var raw = parts[i].slice(eq + 1);
      try { return decodeURIComponent(raw); } catch (e) { return raw; }
    }
    return '';
  }

  function previewCoords() {
    try {
      var raw = queryValue(location.search, 'wx');
      var m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(String(raw).trim());
      if (!m) return null;
      var lat = Number(m[1]), lon = Number(m[2]);
      if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
      return { lat: lat, lon: lon };
    } catch (e) { return null; }
  }

  function currentCoords(cb) {
    var done = false;
    function finish(pos) { if (done) return; done = true; cb(pos); }
    var preview = previewCoords();
    if (preview) { finish(preview); return; }
    if (!geoAvailable()) { finish(null); return; }
    try {
      root.navigator.geolocation.getCurrentPosition(function (p) {
        var c = p && p.coords;
        var lat = c ? Number(c.latitude) : NaN;
        var lon = c ? Number(c.longitude) : NaN;
        if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) { finish(null); return; }
        finish({ lat: lat, lon: lon });
      }, function () { finish(null); }, {
        enableHighAccuracy: false,
        timeout: GEO_TIMEOUT,
        maximumAge: WEATHER_TTL
      });
    } catch (e) { finish(null); return; }
    // 브라우저가 콜백을 아예 주지 않는 경우(일부 웹뷰)를 위한 안전장치
    setTimeout(function () { finish(null); }, GEO_TIMEOUT + 1500);
  }

  function forecastUrl(lat, lon) {
    return WEATHER_API + '?latitude=' + lat.toFixed(3) + '&longitude=' + lon.toFixed(3)
      + '&current=temperature_2m,weather_code'
      // v1.8.91: 같은 한 번의 호출에 오늘 최고·최저·비 확률과 시간별(이틀치, 앞 12시간만 씀)을 함께 받는다
      + '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max'
      + '&hourly=temperature_2m,weather_code,precipitation_probability&forecast_days=2'
      + '&timezone=auto';
  }

  function fetchWeather(lat, lon) {
    if (typeof root.fetch !== 'function') return Promise.resolve(null);
    return new Promise(function (resolve) {
      var finished = false;
      var ctrl = null;
      function finish(v) { if (finished) return; finished = true; resolve(v); }
      var opts = { cache: 'no-store', credentials: 'omit' };
      if (root.AbortController) {
        try { ctrl = new root.AbortController(); opts.signal = ctrl.signal; } catch (e) { ctrl = null; }
      }
      setTimeout(function () {
        if (ctrl) { try { ctrl.abort(); } catch (e2) { /* 무시 */ } }
        finish(null);
      }, WEATHER_TIMEOUT);
      var req;
      try { req = root.fetch(forecastUrl(lat, lon), opts); } catch (e3) { finish(null); return; }
      if (!req || typeof req.then !== 'function') { finish(null); return; }
      req.then(function (res) {
        if (!res || !res.ok || typeof res.json !== 'function') { finish(null); return null; }
        return res.json().then(function (obj) { finish(obj); }, function () { finish(null); });
      }, function () { finish(null); });
    });
  }

  function applyWeather(obj, lat, lon) {
    var cur = obj && obj.current;
    if (!cur) return false;
    var t = cur.temperature_2m === null || cur.temperature_2m === undefined || cur.temperature_2m === ''
      ? NaN : Number(cur.temperature_2m);
    var code = cur.weather_code === null || cur.weather_code === undefined || cur.weather_code === ''
      ? NaN : Number(cur.weather_code);
    if (!isFinite(t) || t < -90 || t > 60 || !isFinite(code)) return false;
    weather.temp = t;
    weather.code = code;
    var det = C.weatherDetail(obj); // v1.8.91
    weather.max = det.max; weather.min = det.min; weather.pop = det.pop; weather.hours = det.hours;
    weather.v = 2;
    weather.lat = lat;
    weather.lon = lon;
    weather.at = Date.now();
    saveWeather();
    renderDateWeather();
    return true;
  }

  /* force=true(날짜·날씨를 누름)면 30분이 안 됐어도 다시 받는다. */
  function refreshWeather(force) {
    if (weather.busy) return;
    if (!force && weatherFresh()) return;
    weather.busy = true;
    currentCoords(function (pos) {
      var lat = pos ? pos.lat : weather.lat;
      var lon = pos ? pos.lon : weather.lon;
      if (lat === null || lon === null) {
        weather.busy = false;
        if (force) toast('위치를 허용하면 날씨도 보여드릴 수 있어요');
        return;
      }
      fetchWeather(lat, lon).then(function (obj) {
        var got = applyWeather(obj, lat, lon);
        weather.busy = false;
        if (!got && force) toast('날씨를 새로 고치지 못했어요');
      }, function () {
        weather.busy = false;
        if (force) toast('날씨를 새로 고치지 못했어요');
      });
    });
  }

  function startDateWeather() {
    renderDateWeather();
    refreshWeather(false);
    if (weather.ticked) return;
    weather.ticked = true;
    if (!root.setInterval) return;
    // 앱을 오래 켜 두어도 자정이 지나면 날짜가 바뀌고, 날씨도 30분마다 새로 받는다.
    root.setInterval(function () {
      renderDateWeather();
      refreshWeather(false);
    }, WEATHER_TICK);
  }

  /* ================= 상태 배지 ================= */
  function setSyncState(state, detail) {
    sync.state = state;
    if (detail !== undefined) sync.detail = detail;
    renderSyncStatus();
  }
  function renderSyncStatus() {
    var label = '로컬 모드';
    if (!syncConfigured()) label = '로컬 모드';
    else if (sync.state === 'live') label = '실시간 동기화';
    else if (sync.state === 'syncing') label = '동기화 중';
    else if (sync.state === 'error') label = '동기화 오류';
    else label = '동기화 대기';

    [['syncBadge2', 'syncText2']].forEach(function (pair) {
      var badge = $id(pair[0]);
      var text = $id(pair[1]);
      if (badge) badge.setAttribute('data-state', sync.state === 'off' ? 'local' : sync.state);
      if (text) text.textContent = label;
    });
    var detail = $id('syncDetail');
    if (detail) {
      if (!syncConfigured()) detail.textContent = '이 폰에만 저장 중';
      else if (sync.state === 'live') detail.textContent = '마지막 동기화 ' + timeHM(cfg.lastSyncAt || Date.now());
      else if (sync.state === 'syncing') detail.textContent = '서버와 맞추는 중…';
      else if (sync.state === 'error') { var fe = C.friendlySyncError(sync.lastError); detail.textContent = fe.length > 44 ? fe.split('. ')[0] : fe; } // v1.8.93: 영어 오류 대신 사람 말로(긴 안내는 위 '상태 한눈에'에)
      else detail.textContent = '곧 연결합니다';
      renderSyncHealth(); // v1.8.58
    }
    // 연결된 뒤에는 '지금 동기화' 한 줄만 두고, 입력칸은 '연결 설정' 접기 안에 둔다.
    var quick = $id('syncQuickRow');
    if (quick) quick.hidden = !syncConfigured();
    renderStatusCard(); // v1.8.93
  }

  /* ================= v1.8.93: 설정 '상태 한눈에' =================
     동기화 · 내 알림 · 상대 알림 · 상대 버전을 맨 위 한 카드에 점 색(초록 정상 · 노랑 주의 · 빨강 문제)으로.
     문제가 있으면 그 줄에 바로 누를 버튼(다시 시도·켜기·방법)을 붙이고, 카드 아래에 할 일을 사람 말로 적는다.
     상대 알림은 서버 함수 dory_push_status(schema.sql 17절)로 사람별 기기 수와 마지막 확인 시각만 받는다. */
  var LS_BACKUP_AT = 'couple-board:backup-at:v1';
  var LS_PUSH_SYNCED = 'couple-board:push-synced:v1';
  var PEER_PUSH_TTL = 10 * 60 * 1000;
  var PEER_PUSH_OLD_DAYS = 14;
  var BACKUP_WARN_DAYS = 30;
  var peerPush = { at: 0, busy: false, rows: null, missing: false, failed: false, help: false };

  function loadPeerPush(force) {
    if (!syncConfigured() || peerPush.busy) return Promise.resolve(false);
    if (!force && peerPush.at && Date.now() - peerPush.at < PEER_PUSH_TTL) return Promise.resolve(false);
    peerPush.busy = true;
    renderStatusCard();
    return rpcCall('dory_push_status', { p_room: roomCode() }, 8000).then(function (res) {
      peerPush.busy = false;
      peerPush.at = Date.now();
      var txt = '';
      try { txt = JSON.stringify(res.data || ''); } catch (e) { txt = ''; }
      if (res.ok && Array.isArray(res.data)) { peerPush.rows = res.data; peerPush.missing = false; peerPush.failed = false; }
      else if (res.status === 404 || /could not find the function|dory_push_status/i.test(txt)) peerPush.missing = true;
      else peerPush.failed = true;
      renderStatusCard();
      return true;
    }, function () {
      peerPush.busy = false;
      peerPush.at = Date.now();
      peerPush.failed = true;
      renderStatusCard();
      return false;
    });
  }

  function peerPushHelp(other) {
    return other + ' 폰에서 도리 보드 → 설정 → ‘이 기기에서 푸시 알림 받기’를 눌러 주세요. ' +
      '아이폰은 사파리가 아니라 홈 화면에 추가한 앱에서만 켤 수 있고, 아이폰 설정 > 알림 > 도리 보드도 켜져 있어야 해요. ' +
      '켜져 있는데도 안 오면 한 번 껐다가 다시 켜 주세요.';
  }

  /* 상태 한 줄의 모양: { key, level: ok|warn|err|idle, label, value, sub, fix: { text, run } } */
  function statusRows() {
    var rows = [];
    var other = OTHER[cfg.user] || '상대';
    var on = syncConfigured();
    // 동기화
    if (!on) rows.push({ key: 'sync', level: 'warn', label: '동기화', value: '이 폰에만 저장', sub: '',
      fix: { text: '연결', run: function () { setAccordion('syncMoreToggle', 'syncMore', true, '연결 설정 ▾', '연결 설정 ▴'); var u = $id('sbUrl'); if (u && u.focus) u.focus(); } } });
    else if (sync.state === 'error') rows.push({ key: 'sync', level: 'err', label: '동기화', value: '연결 안 됨', sub: '',
      fix: { text: '다시 시도', run: function () { syncNow({ force: true }); } } });
    else if (sync.state === 'live') {
      var last = Number(cfg.lastSyncAt) || 0;
      rows.push({ key: 'sync', level: 'ok', label: '동기화', value: '연결됨', sub: !last || Date.now() - last < 120000 ? '방금' : timeHM(last) });
    } else if (sync.state === 'syncing') rows.push({ key: 'sync', level: 'ok', label: '동기화', value: '맞추는 중', sub: '' });
    else rows.push({ key: 'sync', level: 'idle', label: '동기화', value: '연결 준비 중', sub: '' });
    // 내 알림
    var ps = push.state;
    if (ps === 'on') {
      var pw = permissionWarn('on');
      rows.push({ key: 'mypush', level: pw ? 'warn' : 'ok', label: '내 알림', value: '켜짐', sub: pw ? '권한 확인 필요' : '이 폰' });
    } else if (ps === 'blocked') rows.push({ key: 'mypush', level: 'err', label: '내 알림', value: '차단됨', sub: '브라우저 설정에서 허용' });
    else if (ps === 'ios') rows.push({ key: 'mypush', level: 'warn', label: '내 알림', value: '꺼짐', sub: '홈 화면 앱에서 켜기' });
    else if (ps === 'unsupported') rows.push({ key: 'mypush', level: 'idle', label: '내 알림', value: '지원 안 됨', sub: '' });
    else if (ps === 'busy') rows.push({ key: 'mypush', level: 'idle', label: '내 알림', value: '켜는 중', sub: '' });
    else rows.push({ key: 'mypush', level: 'warn', label: '내 알림', value: '꺼짐', sub: '',
      fix: on && pushSupported() ? { text: '켜기', run: function () { enablePush(); } } : null });
    // 상대 알림 (동기화가 켜져 있을 때만)
    if (on) {
      var lab = other + ' 알림';
      var helpFix = { text: '방법', run: function () { peerPush.help = !peerPush.help; renderStatusCard(); } };
      if (peerPush.missing) rows.push({ key: 'peerpush', level: 'warn', label: lab, value: '서버 준비 전', sub: 'schema.sql 17절' });
      else if (!peerPush.rows) rows.push({ key: 'peerpush', level: 'idle', label: lab, value: peerPush.failed ? '확인 못 함' : '확인 중…', sub: '',
        fix: peerPush.failed ? { text: '다시', run: function () { loadPeerPush(true); } } : null });
      else {
        var r = peerPush.rows.filter(function (x) { return x && x.user_name === other; })[0];
        var n = r ? Number(r.devices) || 0 : 0;
        if (!n) rows.push({ key: 'peerpush', level: 'err', label: lab, value: '꺼짐', sub: '등록된 기기 없음', fix: helpFix, help: true });
        else {
          var lastAt = Date.parse(r.last_at);
          var ago = C.daysAgo(lastAt);
          var old = ago !== null && ago > PEER_PUSH_OLD_DAYS;
          rows.push({ key: 'peerpush', level: old ? 'warn' : 'ok', label: lab, value: '켜짐',
            sub: (ago === null ? '' : C.daysAgoText(lastAt) + ' 확인') + (old ? ' · 오래됨' : '') + (n > 1 ? ' · 기기 ' + n + '대' : ''),
            fix: old ? helpFix : null });
        }
      }
    }
    // 상대 버전
    var pv = peerVersionNow();
    if (!pv.text) rows.push({ key: 'peerver', level: 'idle', label: other + ' 버전', value: '확인 전', sub: '' });
    else {
      var cmp = C.versionScore(pv.text) - C.versionScore(APP_VERSION);
      if (cmp === 0) rows.push({ key: 'peerver', level: 'ok', label: other + ' 버전', value: pv.text, sub: '같음' });
      else if (cmp < 0) rows.push({ key: 'peerver', level: 'warn', label: other + ' 버전', value: pv.text, sub: '업데이트 필요' });
      else rows.push({ key: 'peerver', level: 'warn', label: other + ' 버전', value: pv.text, sub: '내 앱이 예전 버전',
        fix: { text: '업데이트', run: function () { var b = $id('updateCheckBtn'); if (b) b.click(); } } });
    }
    return rows;
  }

  /* ---- v1.9.47: 알림 기록 보기(설정 > 상태 한눈에 아래) ----
     보낸 알림: 이 폰 localStorage(LS_PUSH_SENT). 받은 알림: 서비스 워커가 Cache Storage 한 칸에 남긴 것(sw.js pushLog).
     두 폰의 기록을 맞춰 보면 '안 보냄 / 보냈는데 서버가 실패 / 받았는데 바로 닫힘 / 아예 안 옴'이 갈린다. */
  var PUSH_RECV_CACHE = 'dory-pushlog-v1', PUSH_RECV_KEY = './__pushlog';
  function pushRecvList() {
    if (!root.caches || typeof root.caches.open !== 'function') return Promise.resolve([]);
    return root.caches.open(PUSH_RECV_CACHE).then(function (c) { return c.match(PUSH_RECV_KEY); })
      .then(function (r) { return r ? r.json() : []; })
      .then(function (v) { return Array.isArray(v) ? v : []; }, function () { return []; });
  }
  function pushLogTime(t) {
    var d = new Date(Number(t) || 0), p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
  }
  function pushLogLines() {
    return pushRecvList().then(function (recv) {
      var sent = pushSentList().slice().reverse(), got = recv.slice().reverse();
      return {
        sent: sent.map(function (e) { return pushLogTime(e.t) + ' · ' + (e.title || '') + ' · ' + (e.via || '') + ' → ' + (e.r || ''); }),
        got: got.map(function (e) { return pushLogTime(e.t) + ' · ' + (e.title || '') + ' → ' + (e.act || '') + (e.v ? ' · 열린 창 ' + e.v : ''); })
      };
    });
  }
  function renderPushLog(force) {
    var box = $id('pushLogBody'), det = $id('pushLog');
    if (!box || !det || (!det.open && !force)) return Promise.resolve(false);
    return pushLogLines().then(function (L) {
      clear(box);
      [['보낸 알림', L.sent, '아직 보낸 알림이 없어요'], ['받은 알림', L.got, '아직 받은 알림이 없어요(v1.9.47부터 남겨요)']].forEach(function (g) {
        box.appendChild(h('h4', { text: g[0] + ' ' + g[1].length }));
        box.appendChild(h('ol', { className: 'push-log-list' }, g[1].length ? g[1].slice(0, 20).map(function (t) { return h('li', { text: t }); }) : [h('li', { className: 'empty', text: g[2] })]));
      });
      return true;
    });
  }
  function copyPushLog() {
    return pushLogLines().then(function (L) {
      var txt = '도리 보드 ' + APP_VERSION + ' · ' + (cfg.user || '') + ' · 알림 기록\n[보낸 알림]\n' + (L.sent.join('\n') || '-') + '\n[받은 알림]\n' + (L.got.join('\n') || '-');
      var nav = root.navigator;
      if (nav && nav.clipboard && nav.clipboard.writeText) return nav.clipboard.writeText(txt).then(function () { toast('알림 기록을 복사했어요'); return txt; }, function () { toast('복사하지 못했어요'); return txt; });
      toast('이 브라우저는 복사를 지원하지 않아요');
      return txt;
    });
  }

  function renderStatusCard() {
    var box = $id('statusRows');
    if (!box || ui.tab !== 'settings' || !peerPush || !push) return; // 시작 중(아직 값이 없을 때)에는 건너뛴다
    var rows = statusRows();
    clear(box);
    rows.forEach(function (r) {
      box.appendChild(h('div', { className: 'st-row', attrs: { role: 'listitem', 'data-st': r.key, 'data-level': r.level } }, [
        h('span', { className: 'st-dot', attrs: { 'aria-hidden': 'true' } }),
        h('span', { className: 'st-k', text: r.label }),
        h('span', { className: 'st-v' }, [h('b', { text: r.value }), r.sub ? h('small', { text: ' · ' + r.sub }) : null]),
        r.fix ? h('button', { className: 'st-fix', text: r.fix.text, attrs: { type: 'button', 'data-st-fix': r.key }, on: { click: r.fix.run } }) : null
      ]));
    });
    // 카드 아래 한 마디: 동기화 오류가 먼저, 그다음 상대 알림 꺼짐(또는 '방법'을 누른 경우)
    var alert = $id('statusAlert');
    if (!alert) return;
    var other = OTHER[cfg.user] || '상대';
    var msg = '';
    var peerRow = rows.filter(function (r) { return r.key === 'peerpush'; })[0];
    if (syncConfigured() && sync.state === 'error') msg = C.friendlySyncError(sync.lastError);
    else if (peerRow && (peerRow.help || (peerPush.help && peerRow.fix))) msg = peerPushHelp(other);
    alert.textContent = msg;
    alert.hidden = !msg;
  }

  /* 데이터 칸: 마지막 백업(JSON 내보내기·공유 링크 복사) 날짜. 30일 넘었거나 한 번도 안 했으면 노랗게. */
  function renderBackupAge() {
    var el = $id('backupAge');
    if (!el) return;
    var at = Number(readLS(LS_BACKUP_AT)) || 0;
    var n = visible(board.shopping).length + visible(board.plans).length + visible(board.anniversaries).length + visible(board.notes).length;
    var ago = C.daysAgo(at);
    if (!at) { el.textContent = n ? '백업한 적 없음' : ''; el.setAttribute('data-warn', n ? 'true' : 'false'); }
    else {
      var old = ago > BACKUP_WARN_DAYS;
      el.textContent = '마지막 백업 ' + C.daysAgoText(at) + (old ? ' · 해 두세요' : '');
      el.setAttribute('data-warn', old ? 'true' : 'false');
    }
    el.hidden = !el.textContent;
  }

  /* ================= 설정 화면 ================= */
  function syncSettingsInputs() {
    var u = $id('sbUrl'), k = $id('sbKey'), r = $id('sbRoom');
    if (u && document.activeElement !== u) u.value = cfg.supa.url || '';
    if (k && document.activeElement !== k) k.value = cfg.supa.key || '';
    if (r && document.activeElement !== r) r.value = cfg.supa.room || DEFAULT_ROOM;
  }

  /* 설정은 v1.8.34부터 바텀시트가 아니라 다섯 번째 탭(#view-settings)이다.
     탭에 들어올 때마다 아래 값들을 지금 상태로 맞춰 두고, 나가는 것은 switchTab이 맡는다. */
  function showSettings() {
    syncSettingsInputs();
    renderSyncStatus();
    loadPushState();
    // 연결돼 있으면 '연결 설정'은 접어 두고, 아직이면 펼쳐 둔다.
    setAccordion('syncMoreToggle', 'syncMore', !syncConfigured(), '연결 설정 ▾', '연결 설정 ▴');
    setAccordion('dataMoreToggle', 'dataMore', false, '📦 데이터 백업·초기화 ▾', '📦 데이터 백업·초기화 ▴');
    renderSettingsVersions();
    renderBackupAge(); // v1.8.93: 마지막 백업
    renderRecapEntry(); // v1.9.51: 올해 돌아보기 다시 보기
    var inst = $id('installSection'); // v1.8.93: 홈 화면 앱으로 열었으면 설치 안내는 숨긴다
    if (inst) inst.hidden = isStandalone();
    renderStatusCard();
    loadPeerPush(false); // v1.8.93: 상대 알림 등록 상태(10분에 한 번)
    loadPhotoUsage(); // v1.8.80: 사진 저장 공간(6시간마다 새로)
    renderAdmin(); // v1.8.81: 관리자 칸(열어 둔 폰에서만)
    if (admin.key && !admin.rooms.length) adminLoadRooms();
    return true;
  }
  /* 설정 화면에서 다른 곳으로 돌아간다(Escape). 바로 전에 보던 탭으로 — 없으면 첫 탭. */
  function closeSettings() {
    if (ui.tab !== 'settings') return false;
    var back = (ui.lastTab && ui.lastTab !== 'settings' && C.TABS.indexOf(ui.lastTab) >= 0)
      ? ui.lastTab : 'today'; // v1.9.17: 설정은 오늘 탭 ⚙에서 들어온다
    switchTab(back);
    return true;
  }

  /* ---------- 설정 맨 아래: 내 버전 · 상대 버전 (v1.8.34) ----------
     - 내 버전: 이 앱의 APP_VERSION(보드에 적힌 값과 다르면 stampMyVersion이 곧 맞춘다).
     - 상대 버전: 지금 접속 중이면 presence가 실어 보낸 값, 아니면 board.versions에 남은
       그 사람이 마지막으로 켠 버전, 아직 없으면 '확인 전'. */
  /* v1.8.74: 상대 역할의 버전만 받아 둔다(더 높을 때만). 보드 지문(boardFingerprint)은 일부러
     versions를 빼므로, 내용이 그대로이고 상대가 새 버전으로 켜기만 했으면 fullSync가 보드를
     갈아끼우지 않아 상대 버전이 영영 이 폰에 안 왔다 → 새 버전 따라가기(v1.8.60)가 안 움직였다. */
  function adoptPeerVersions(map) {
    if (!map || typeof map !== 'object') return false;
    var cur = C.normVersions(board.versions), changed = false;
    Object.keys(map).forEach(function (u) {
      if (!u || u === cfg.user) return; // 내 버전은 stampMyVersion이 맡는다
      var v = C.normVersion(map[u]);
      if (!v || C.versionScore(v) <= C.versionScore(cur[u] || '')) return;
      cur[u] = v; changed = true;
    });
    if (!changed) return false;
    cur = C.normVersions(cur);
    board.versions = cur;
    saveData();
    renderSettingsVersions(); // 안에서 maybeFollowPeerVersion()도 부른다
    return true;
  }

  function peerVersionNow() {
    var other = OTHER[cfg.user] || '';
    if (!other) return { text: '', live: false };
    var live = C.normVersion(rtPresenceVersion(other));
    if (live) return { text: live, live: true };
    var saved = C.normVersion((board.versions || {})[other]);
    return { text: saved, live: false };
  }
  function renderSettingsVersions() {
    maybeFollowPeerVersion(); // v1.8.60: 상대 버전이 바뀌어 들어올 때마다 불린다 — 더 높으면 바로 새 버전 확인
    var other = OTHER[cfg.user] || '';
    var mine = $id('myVersionLabel'), myVal = $id('myVersionValue');
    if (mine) mine.textContent = '내 버전 (' + cfg.user + '):';
    if (myVal) { myVal.textContent = APP_VERSION; myVal.removeAttribute('data-unknown'); }
    var note = $id('appVersionNote'); // v1.8.58: 앱 설치 칸의 버전도 실제 버전으로(예전에는 v1.8.47로 고정돼 있었다)
    if (note) note.textContent = APP_VERSION;
    var peer = $id('peerVersionLabel'), peerVal = $id('peerVersionValue');
    if (peer) peer.textContent = '상대 버전 (' + (other || '상대') + '):';
    if (peerVal) {
      var v = peerVersionNow();
      peerVal.textContent = v.text || '확인 전';
      if (v.text) peerVal.removeAttribute('data-unknown'); else peerVal.setAttribute('data-unknown', '1');
      if (v.live) peerVal.setAttribute('data-live', '1'); else peerVal.removeAttribute('data-live');
    }
    renderStatusCard(); // v1.8.93
    return true;
  }

  /* 내 역할의 버전을 보드에 적는다 — 이미 같으면 아무것도 하지 않는다(불필요한 push 방지).
     앱을 켤 때·역할을 바꿀 때·동기화로 남의 보드를 받은 뒤에 부른다. */
  function stampMyVersion(opts) {
    var cur = (board.versions || {})[cfg.user];
    if (cur === APP_VERSION) return false;
    board.versions = C.normVersions(board.versions);
    board.versions[cfg.user] = APP_VERSION;
    saveData();
    renderSettingsVersions();
    if (syncConfigured()) {
      sync.dirty = true;
      sync.stampPending = true; // v1.8.34: 서버에 아직 내 버전이 없으면 다음 확인 때 함께 올린다
      if (opts && opts.immediate) syncNow({ silent: true, force: true, immediate: true });
      else schedulePush();
    }
    return true;
  }

  /* 아코디언을 코드에서 열고 닫는다(버튼 글자·aria-expanded 도 함께). */
  function setAccordion(btnId, boxId, open, closedText, openText) {
    var btn = $id(btnId), box = $id(boxId);
    if (!btn || !box) return;
    box.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? (openText || '접기') : (closedText || '펼치기');
  }

  /* ================= 관리자: 방 목록·보기·삭제 (v1.8.81) =================
     설정 맨 아래 '관리자' 칸. '내 버전' 줄을 7번 연달아 누르면 칸이 열리고, 관리자 비밀 문구를
     넣으면 서버 함수(schema.sql 15절)로 모든 방을 보고·열어 보고·지울 수 있다.
     - 권한은 서버가 비밀 문구로 확인한다(anon 키만으로는 아무것도 못 한다). 이 칸을 숨기는 건 겉모습일 뿐이다.
     - 문구는 이 폰에만 저장되고, '이 폰에서 잠그기'를 누르면 지운다.
     - 방 보기는 읽기 전용이다(그 방에 들어가 동기화하지 않는다 — 내 버전·읽음이 그 방에 적히지 않게).
     - 지금 이 폰이 쓰는 방은 지울 수 없다. */
  var LS_ADMIN = 'couple-board:admin:v1';
  var ADMIN_TAPS = 7;
  var ADMIN_TAP_GAP_MS = 1500;
  var admin = { key: '', shown: false, rooms: [], busy: false, taps: 0, tapAt: 0, viewRoom: '', allowed: null };

  function adminLoad() {
    var o = null;
    try { o = JSON.parse(readLS(LS_ADMIN) || 'null'); } catch (e) { o = null; }
    admin.key = (o && typeof o.key === 'string') ? o.key : '';
    admin.shown = !!admin.key || !!(o && o.shown === true);
  }
  function adminSave() {
    if (!admin.key && !admin.shown) { writeLS(LS_ADMIN, ''); return; }
    writeLS(LS_ADMIN, JSON.stringify({ key: admin.key, shown: admin.shown }));
  }
  function adminMsg(text, warn) {
    var m = $id('adminMsg');
    if (!m) return;
    m.textContent = text || '';
    m.hidden = !text;
    m.setAttribute('data-warn', warn ? 'true' : 'false');
  }
  function renderAdmin() {
    var sec = $id('adminSection');
    if (!sec) return;
    sec.hidden = !(admin.shown && syncConfigured());
    var login = $id('adminLogin'), panel = $id('adminPanel');
    if (login) login.hidden = !!admin.key;
    if (panel) panel.hidden = !admin.key;
    if (admin.key) renderAdminRooms();
  }
  /* '내 버전' 줄을 짧은 간격으로 7번 누르면 관리자 칸을 연다. */
  function adminTap() {
    var now = Date.now();
    admin.taps = (now - admin.tapAt <= ADMIN_TAP_GAP_MS) ? admin.taps + 1 : 1;
    admin.tapAt = now;
    if (admin.taps < ADMIN_TAPS || admin.shown) return false;
    admin.taps = 0;
    if (!syncConfigured()) { toast('먼저 서버 연결을 설정해 주세요'); return false; }
    admin.shown = true;
    adminSave();
    renderAdmin();
    var sec = $id('adminSection');
    if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: 'center' });
    return true;
  }
  function adminFail(res) {
    if (isMissingFn(res)) return '서버 준비(schema.sql 15절)가 아직이에요';
    return friendlyError(res && res.status, res && res.data);
  }
  function adminLogin() {
    var input = $id('adminKey');
    var key = String((input && input.value) || '').trim();
    if (key.length < 8) { adminMsg('비밀 문구를 8글자 이상 넣어 주세요', true); return Promise.resolve(false); }
    if (admin.busy) return Promise.resolve(false);
    admin.busy = true;
    adminMsg('확인하는 중…');
    return rpcCall('dory_admin_login', { p_key: key }).then(function (res) {
      admin.busy = false;
      var row = (res && res.ok && Array.isArray(res.data)) ? res.data[0] : null;
      if (!row) { adminMsg(adminFail(res), true); return false; }
      if (row.ok !== true) {
        adminMsg(row.locked === true ? '여러 번 틀려서 15분 동안 잠겼어요' : '비밀 문구가 맞지 않아요', true);
        return false;
      }
      if (input) input.value = '';
      admin.key = key;
      adminSave();
      adminMsg('');
      renderAdmin();
      return adminLoadRooms();
    }, function () { admin.busy = false; adminMsg('네트워크에 연결하지 못했어요', true); return false; });
  }
  /* 이 폰에서 문구를 지우고 칸을 닫는다(다시 열려면 7번 누르기부터). */
  function adminLock() {
    admin.key = '';
    admin.shown = false;
    admin.rooms = [];
    admin.allowed = null;
    adminSave();
    adminCloseView();
    adminMsg('');
    renderAdmin();
    return true;
  }
  function adminLoadRooms() {
    if (!admin.key || admin.busy) return Promise.resolve(false);
    admin.busy = true;
    adminMsg('방 목록을 받는 중…');
    return rpcCall('dory_admin_rooms', { p_key: admin.key }, 20000).then(function (res) {
      admin.busy = false;
      if (!res || !res.ok) { adminMsg(adminFail(res), true); return false; }
      var rows = Array.isArray(res.data) ? res.data : [];
      if (!rows.length) {
        // 이 폰의 방이라도 있어야 한다 → 문구가 바뀌었거나 잠겼다
        admin.key = '';
        adminSave();
        renderAdmin();
        adminMsg('비밀 문구가 바뀌었거나 잠겼어요. 다시 넣어 주세요', true);
        return false;
      }
      admin.rooms = rows;
      adminMsg('방 ' + rows.length + '개 · ' + timeHM(Date.now()) + ' 기준');
      return adminLoadAllowed().then(function () { renderAdminRooms(); return true; });
    }, function () { admin.busy = false; adminMsg('네트워크에 연결하지 못했어요', true); return false; });
  }
  /* v1.8.82: 허용한 방 목록(schema.sql 16절). 16절이 없으면 null → 허용 버튼을 숨긴다. */
  function adminTakeAllowed(res) {
    var row = (res && res.ok && Array.isArray(res.data)) ? res.data[0] : null;
    if (!row || row.ok !== true) return false;
    admin.allowed = (Array.isArray(row.rooms) ? row.rooms : []).map(String);
    return true;
  }
  function adminLoadAllowed() {
    if (!admin.key) return Promise.resolve(false);
    return rpcCall('dory_admin_allowed', { p_key: admin.key }).then(function (res) {
      if (!adminTakeAllowed(res)) admin.allowed = null;
      return true;
    }, function () { admin.allowed = null; return false; });
  }
  function adminGuardOn() { return !!(admin.allowed && admin.allowed.length); }
  function adminIsAllowed(room) { return !!admin.allowed && admin.allowed.indexOf(room) >= 0; }
  function renderAdminGuard() {
    var g = $id('adminGuard');
    if (!g) return;
    if (!admin.allowed) {
      g.hidden = true;
      return;
    }
    g.hidden = false;
    var on = adminGuardOn();
    g.setAttribute('data-on', on ? 'true' : 'false');
    g.textContent = on
      ? '🔒 허용한 방만 저장돼요: ' + admin.allowed.join(', ') + '. 다른 방 이름으로는 보드·채팅·사진·알림을 저장할 수 없어요.'
      : '⚠️ 지금은 누구나 새 방을 만들어 쓸 수 있어요. 이 폰의 방에서 \'이 방만 허용\'을 누르면 다른 방은 저장이 막혀요.';
  }
  /* 허용 켜기/끄기. 이 폰의 방이 막히는 경우(다른 방이 허용된 채 이 방만 끄기)는 막는다. */
  function adminSetAllowed(room, allow) {
    if (!admin.key || !room || !admin.allowed) return Promise.resolve(false);
    var mine = roomCode();
    var first = allow && !adminGuardOn();
    if (first && room !== mine) { toast('처음에는 이 폰의 방부터 허용해 주세요'); return Promise.resolve(false); }
    if (!allow && room === mine && admin.allowed.length > 1) { toast('이 폰의 방을 끄면 이 폰도 저장할 수 없게 돼요'); return Promise.resolve(false); }
    var others = admin.rooms.filter(function (r) { return r.room !== room && !adminIsAllowed(r.room); }).length;
    var opts = allow
      ? (first
        ? { icon: '🔒', title: '이 방만 허용할까요?', message: '「' + room + '」 말고 다른 방 이름으로는 이제 보드·채팅·사진·알림을 저장할 수 없어요.' +
            (others ? ' 지금 있는 다른 방 ' + others + '개는 막힌 채로 남으니, 확인한 뒤 지우면 돼요.' : ''), confirmText: '허용' }
        : { icon: '🔓', title: '「' + room + '」도 허용할까요?', message: '이 방 이름으로도 저장할 수 있게 돼요.', confirmText: '허용' })
      : (admin.allowed.length === 1
        ? { icon: '🔓', danger: true, title: '허용을 끌까요?', message: '허용 목록이 비면 다시 누구나 새 방을 만들어 쓸 수 있어요.', confirmText: '끄기' }
        : { icon: '🔒', danger: true, title: '「' + room + '」 허용을 끌까요?', message: '이 방 이름으로는 더 이상 저장할 수 없어요(읽기·지우기는 돼요).', confirmText: '끄기' });
    return showConfirm(opts).then(function (ok) {
      if (!ok) return false;
      adminMsg('바꾸는 중…');
      return rpcCall('dory_admin_allow_room', { p_key: admin.key, p_room: room, p_allow: !!allow }).then(function (res) {
        if (!adminTakeAllowed(res)) { adminMsg(res && res.ok ? '바꾸지 못했어요(비밀 문구를 다시 확인해 주세요)' : adminFail(res), true); return false; }
        adminMsg(allow ? '「' + room + '」 허용' : '「' + room + '」 허용 끔');
        renderAdminRooms();
        return true;
      }, function () { adminMsg('네트워크에 연결하지 못했어요', true); return false; });
    });
  }
  function adminWhen(v) {
    var t = typeof v === 'number' ? v : Date.parse(String(v || ''));
    if (!isFinite(t) || t <= 0) return '';
    var d = new Date(t);
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + timeHM(t) + ' (' + relTime(t) + ')';
  }
  function renderAdminRooms() {
    var box = $id('adminRooms');
    if (!box) return;
    clear(box);
    renderAdminGuard();
    var mine = roomCode();
    var guard = adminGuardOn();
    admin.rooms.forEach(function (r) {
      var room = String(r.room || '');
      var here = room === mine;
      var allowed = adminIsAllowed(room);
      var vers = r.versions && typeof r.versions === 'object' ? r.versions : {};
      var vText = Object.keys(vers).map(function (u) { return u + ' ' + vers[u]; }).join(' · ');
      var lines = [
        '마지막 저장 ' + (adminWhen(r.updated_at) || '없음') + (r.updated_by ? ' · ' + r.updated_by : ''),
        '할 일 ' + (Number(r.todos) || 0) + ' · 데이트 ' + (Number(r.plans) || 0) + ' · 기념일 ' + (Number(r.anniversaries) || 0) +
          ' · 채팅 ' + (Number(r.chats) || 0) + (r.last_chat_at ? ' (마지막 ' + relTime(Number(r.last_chat_at)) + ')' : ''),
        (vText || '버전 기록 없음') + ' · 알림 기기 ' + (Number(r.devices) || 0) + ' · 보드 ' + Math.ceil((Number(r.board_bytes) || 0) / 1024) + 'KB'
      ];
      var del = h('button', { className: 'btn small ghost danger', text: '삭제', attrs: { type: 'button', 'data-admin-del': room } });
      if (here) { del.disabled = true; del.setAttribute('title', '지금 이 폰이 쓰는 방은 지울 수 없어요'); }
      else if (allowed) { del.disabled = true; del.setAttribute('title', '허용한 방은 먼저 허용을 꺼 주세요'); }
      /* v1.8.82: 허용 버튼 — 16절이 있을 때만. 처음에는 이 폰의 방에만 보인다. */
      var allowBtn = null;
      if (admin.allowed) {
        if (allowed) {
          allowBtn = h('button', { className: 'btn small ghost', text: '허용 끄기', attrs: { type: 'button', 'data-admin-deny': room } });
          if (here && admin.allowed.length > 1) allowBtn.disabled = true;
        } else if (guard || here) {
          allowBtn = h('button', { className: 'btn small', text: guard ? '허용' : '이 방만 허용', attrs: { type: 'button', 'data-admin-allow': room } });
        }
      }
      box.appendChild(h('div', { className: 'admin-room', attrs: { 'data-admin-room': room, 'data-blocked': guard && !allowed ? 'true' : 'false' } }, [
        h('div', { className: 'admin-room-head' }, [
          h('span', { className: 'admin-room-name', text: room }),
          here ? h('span', { className: 'admin-room-tag', text: '이 폰의 방' }) : null,
          guard ? h('span', { className: 'admin-room-tag ' + (allowed ? 'ok' : 'blocked'), text: allowed ? '허용' : '막힘' }) : null
        ]),
        h('div', { className: 'admin-room-line', text: lines[0] }),
        h('div', { className: 'admin-room-line', text: lines[1] }),
        h('div', { className: 'admin-room-line', text: lines[2] }),
        h('div', { className: 'btn-row' }, [
          h('button', { className: 'btn small', text: '보기', attrs: { type: 'button', 'data-admin-view': room } }),
          allowBtn,
          del
        ])
      ]));
    });
  }
  function adminList(title, items, line) {
    var out = [h('h4', { text: title + ' ' + items.length })];
    if (!items.length) { out.push(h('div', { className: 'empty', text: '없음' })); return out; }
    out.push(h('ul', {}, items.map(line)));
    return out;
  }
  function adminViewRoom(room) {
    if (!admin.key || !room) return Promise.resolve(false);
    var layer = $id('adminView'), body = $id('adminViewBody'), title = $id('adminViewTitle');
    if (!layer || !body) return Promise.resolve(false);
    admin.viewRoom = room;
    if (title) title.textContent = room;
    clear(body);
    body.appendChild(h('div', { className: 'empty', text: '불러오는 중…' }));
    layer.hidden = false;
    return rpcCall('dory_admin_room', { p_key: admin.key, p_room: room, p_limit: 50 }, 20000).then(function (res) {
      if (admin.viewRoom !== room || layer.hidden) return false;
      clear(body);
      var row = (res && res.ok && Array.isArray(res.data)) ? res.data[0] : null;
      if (!row) {
        body.appendChild(h('div', { className: 'empty', text: res && res.ok ? '비밀 문구가 바뀌었거나 잠겼어요' : adminFail(res) }));
        return false;
      }
      var b = C.normalizeBoard(Object.assign({}, row.data || {}, { notes: Array.isArray(row.notes) ? row.notes : [] }));
      var live = function (list) { return (list || []).filter(function (x) { return x && !x.deleted; }); };
      var kids = [];
      kids = kids.concat(adminList('할 일', live(b.shopping), function (it) {
        return h('li', { className: it.done ? 'done' : '', text: (it.done ? '✓ ' : '') + (it.name || '') + (it.owner ? ' · ' + it.owner : '') });
      }));
      kids = kids.concat(adminList('데이트', live(b.plans), function (it) {
        return h('li', {}, [document.createTextNode((it.title || '') + (it.done ? ' (다녀옴)' : '')), h('span', { className: 'sub', text: it.date || '날짜 없음' })]);
      }));
      kids = kids.concat(adminList('기념일', live(b.anniversaries), function (it) {
        return h('li', {}, [document.createTextNode(it.title || ''), h('span', { className: 'sub', text: (it.date || '') + (it.lunar ? ' (음력)' : '') })]);
      }));
      kids = kids.concat(adminList('최근 채팅', live(b.notes), function (it) {
        var n = C.notePhotos(it).length;
        var text = (it.text || '') + (n ? (it.text ? ' ' : '') + '[사진 ' + n + '장]' : '');
        return h('li', {}, [document.createTextNode(text), h('span', { className: 'sub', text: (it.author || '') + ' · ' + adminWhen(Number(it.createdAt) || 0) })]);
      }));
      kids.forEach(function (k) { body.appendChild(k); });
      return true;
    }, function () {
      if (admin.viewRoom !== room) return false;
      clear(body);
      body.appendChild(h('div', { className: 'empty', text: '네트워크에 연결하지 못했어요' }));
      return false;
    });
  }
  function adminCloseView() {
    var layer = $id('adminView');
    admin.viewRoom = '';
    if (layer && !layer.hidden) { layer.hidden = true; return true; }
    return false;
  }
  function adminDeleteRoom(room) {
    if (!admin.key || !room) return Promise.resolve(false);
    if (room === roomCode()) { toast('지금 이 폰이 쓰는 방은 지울 수 없어요'); return Promise.resolve(false); }
    return showConfirm({
      icon: '🗑️',
      danger: true,
      title: '방 「' + room + '」' + josa(room) + ' 지울까요?',
      message: '보드·채팅·보관함·알림 구독이 모두 지워지고 되돌릴 수 없어요. 사진은 7일 뒤 정리돼요. ' +
        (adminGuardOn() ? '허용하지 않은 방이라 다시 만들어지지 않아요.'
          : '그 방을 쓰던 폰이 다시 열리면 그 폰에 남은 내용으로 방이 다시 생길 수 있어요(\'이 방만 허용\'을 켜면 막혀요).'),
      confirmText: '지우기'
    }).then(function (ok) {
      if (!ok) return false;
      adminMsg('지우는 중…');
      return rpcCall('dory_admin_delete_room', { p_key: admin.key, p_room: room, p_confirm: room }, 20000).then(function (res) {
        var row = (res && res.ok && Array.isArray(res.data)) ? res.data[0] : null;
        if (!row || row.ok !== true) { adminMsg(row ? '지우지 못했어요(비밀 문구를 다시 확인해 주세요)' : adminFail(res), true); return false; }
        var d = row.deleted || {};
        toast('방 「' + room + '」' + josa(room) + ' 지웠어요');
        adminMsg('지움: 보드 ' + (d.board || 0) + ' · 채팅 ' + (d.notes || 0) + ' · 보관 ' + (d.archive || 0) + ' · 알림 기기 ' + (d.push || 0));
        admin.rooms = admin.rooms.filter(function (r) { return r.room !== room; });
        renderAdminRooms();
        return true;
      }, function () { adminMsg('네트워크에 연결하지 못했어요', true); return false; });
    });
  }
  function bindAdmin() {
    var ver = $id('myVersionValue');
    var row = ver && ver.parentNode;
    if (row && row.addEventListener) row.addEventListener('click', adminTap);
    var on = function (id, fn) { var el = $id(id); if (el && el.addEventListener) el.addEventListener('click', fn); };
    on('adminLoginBtn', adminLogin);
    on('adminHideBtn', function () { admin.shown = false; adminSave(); adminMsg(''); renderAdmin(); });
    on('adminRefresh', adminLoadRooms);
    on('adminLock', adminLock);
    on('adminViewClose', adminCloseView);
    var key = $id('adminKey');
    if (key && key.addEventListener) key.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); adminLogin(); }
    });
    var rooms = $id('adminRooms');
    if (rooms && rooms.addEventListener) rooms.addEventListener('click', function (e) {
      var t = e.target;
      while (t && t !== rooms && !(t.getAttribute && (t.getAttribute('data-admin-view') || t.getAttribute('data-admin-del') ||
        t.getAttribute('data-admin-allow') || t.getAttribute('data-admin-deny')))) t = t.parentNode;
      if (!t || t === rooms || t.disabled) return;
      if (t.getAttribute('data-admin-view')) adminViewRoom(t.getAttribute('data-admin-view'));
      else if (t.getAttribute('data-admin-allow')) adminSetAllowed(t.getAttribute('data-admin-allow'), true);
      else if (t.getAttribute('data-admin-deny')) adminSetAllowed(t.getAttribute('data-admin-deny'), false);
      else adminDeleteRoom(t.getAttribute('data-admin-del'));
    });
    var layer = $id('adminView');
    if (layer && layer.addEventListener) layer.addEventListener('click', function (e) { if (e.target === layer) adminCloseView(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && admin.viewRoom && adminCloseView()) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  }

  /* ================= Supabase 동기화 ================= */
  function syncConfigured() {
    return !!(cfg.supa.url && cfg.supa.key && cfg.supa.room);
  }
  function sbBase() {
    return String(cfg.supa.url || '').trim().replace(/\/+$/, '');
  }
  function sbEndpoint() {
    return sbBase() + '/rest/v1/couple_board';
  }
  /* v1.8.14: anon 키는 이제 표(couple_board·push_subscriptions)에 직접 접근하지 못하고,
     서버의 SECURITY DEFINER 함수(RPC) dory_*만 부를 수 있다. schema.sql 9) 참고.
     (표를 직접 열어 두면 anon 키 + 방 코드를 아는 누구나 보드를 읽고 덮을 수 있었다) */
  function rpcURL(name) {
    return sbBase() + '/rest/v1/rpc/' + name;
  }
  function rpcCall(name, args, timeoutMs) {
    return fetchJSON(rpcURL(name), {
      method: 'POST',
      headers: sbHeaders(),
      body: JSON.stringify(args || {})
    }, timeoutMs);
  }
  function sbHeaders(extra) {
    var hh = {
      'apikey': cfg.supa.key,
      'Authorization': 'Bearer ' + cfg.supa.key,
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    };
    if (extra) Object.keys(extra).forEach(function (k) { hh[k] = extra[k]; });
    return hh;
  }
  function roomCode() {
    return String(cfg.supa.room || '').trim().toLowerCase().replace(/[^a-z0-9\-_]/g, '-').slice(0, 40) || DEFAULT_ROOM;
  }
  function friendlyError(status, body) {
    var msg = '';
    try { msg = (body && (body.message || body.hint || body.details)) || ''; } catch (e) { msg = ''; }
    var lower = String(msg).toLowerCase();
    if (status === 0) return '네트워크에 연결하지 못했어요';
    if (lower.indexOf('dory: blocked room') >= 0) return '허용되지 않은 방이에요. 방 코드를 확인해 주세요'; // v1.8.82
    if (lower.indexOf('dory: board too big') >= 0) return '보드가 너무 커서(2MB) 서버가 받지 않았어요. 완료한 할 일·지난 데이트를 정리해 주세요'; // v1.9.46
    if (status === 401 || status === 403 || lower.indexOf('invalid api key') >= 0) return 'Anon 키가 올바르지 않아요 (401)';
    /* v1.8.14: 함수(RPC) 오류를 사람이 읽을 수 있는 말로 바꿔 준다. */
    if (lower.indexOf('dory: room') >= 0) return '방 코드가 비어 있어요. 설정에서 방 코드를 채워 주세요';
    if (lower.indexOf('could not find the function') >= 0 || lower.indexOf('function public.dory') >= 0) {
      return '서버 준비(SQL)가 아직이에요. schema.sql(v1.8.14)을 실행해 주세요';
    }
    if (lower.indexOf('permission denied') >= 0) {
      return '서버가 이 요청을 막았어요. schema.sql(v1.8.14)의 함수·권한 부분을 확인해 주세요';
    }
    if (lower.indexOf('relation') >= 0 && lower.indexOf('does not exist') >= 0) return 'couple_board 테이블이 없어요. schema.sql을 실행해 주세요';
    if (status === 404) return '서버 함수를 찾지 못했어요. schema.sql(v1.8.14)을 실행해 주세요';
    if (lower.indexOf('row-level security') >= 0) return 'RLS 정책이 막고 있어요. schema.sql의 정책을 확인해 주세요';
    if (status === 400) return '요청 형식이 맞지 않아요 (400) ' + (msg ? '· ' + msg : '');
    return '동기화 실패 (' + status + ')' + (msg ? ' · ' + msg : '');
  }

  function fetchJSON(url, options, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error('timeout'));
      }, timeoutMs || 12000);
      root.fetch(url, options).then(function (res) {
        return res.text().then(function (txt) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          var data = null;
          try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = txt; }
          resolve({ ok: res.ok, status: res.status, data: data });
        });
      }).then(null, function (err) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  function pullRemote() {
    return rpcCall('dory_get_board', { p_room: roomCode() });
  }

  /* v1.8.12: 가벼운 확인용 — 행의 updated_at만 받는다(약 100바이트).
     바뀐 것이 없으면 큰 data를 내려받지 않는다(5초 폴링 통신량 절약).
     v1.8.14: 표 직접 읽기 대신 RPC(dory_get_board_stamp)로 받는다. */
  function pullRemoteStamp() {
    return rpcCall('dory_get_board_stamp', { p_room: roomCode() });
  }

  /* updated_at 비교용 키: 서버 표기(+00:00, 밀리초 생략 등)가 달라도 같은 순간이면
     같은 값이 되도록 시각(ms)으로 맞춘다. 읽을 수 없으면 글자 그대로 비교한다. */
  function stampKey(v) {
    var s = (v === null || v === undefined) ? '' : String(v);
    var t = Date.parse(s);
    return isFinite(t) ? String(t) : s;
  }

  /* 푸시가 성공하면 서버가 넣은 updated_at을 돌려받는다(return=representation&select=updated_at).
     updated_at은 서버 트리거가 now()로 다시 쓰므로 보낸 값이 아니라 돌려받은 값을 쓴다. */
  function pushedStamp(res) {
    var rows = (res && Array.isArray(res.data)) ? res.data : [];
    return rows.length ? rows[0].updated_at : '';
  }

  /* 서버와 지금 같은 상태라고 기억해 둔다.
     - lastRemoteAt: 서버 행의 updated_at(가벼운 확인의 비교 기준)
     - knownFp: 마지막으로 서버와 맞춘 보드 내용(이 기기에 아직 안 올린 변경이 있는지 판단) */
  function rememberSynced(stamp) {
    sync.lastRemoteAt = stampKey(stamp);
    sync.lastRemoteRoom = roomCode();
    sync.knownFp = C.boardFingerprint(board);
    sync.dirty = false;              // v1.8.32: 서버와 같은 상태라는 표시
    sync.sigs = boardSigs(board);    // v1.8.32: 구간별 지문도 지금 상태로
    sync.stampPending = false;       // v1.8.34: 내 버전은 올렸거나 서버에 이미 있다
  }
  function forgetRemote() {
    sync.lastRemoteAt = '';
    sync.lastRemoteRoom = '';
    sync.knownFp = '';
    sync.dirty = false;   // v1.8.32
    sync.sigs = null;     // v1.8.32: 구간별 지문도 같이 잊는다
  }

  /* v1.8.13: 방이 바뀔 때 이미 시작한 동기화(요청을 보내고 응답을 기다리는 중)는 버린다.
     응답이 늦게 도착해 옛 방 데이터를 새 방 보드에 병합하거나 새 방으로 올리는 일을 막는다. */
  function newSyncEpoch() {
    sync.epoch = (sync.epoch || 0) + 1;
    sync.inFlight = false;
    sync.inFlightPromise = null;
    sync.pendingChain = null;
    sync.pendingSync = false;
    return sync.epoch;
  }

  /* v1.8.32: 구간별 가벼운 지문 — 정규화·문자열화 없이 개수와 마지막 updatedAt만 본다.
     '동기화 신호'에 실어 보내, 받는 쪽이 "쪽지·반응만 바뀐 저장이고 나는 이미 받았다"를
     값싸게 알아보고 전체 보드를 다시 내려받지 않게 한다. */
  function sectionSig(list) {
    var n = 0, at = 0;
    for (var i = 0; i < (list || []).length; i++) {
      var it = list[i];
      if (!it || !it.id) continue;
      n++;
      var t = Number(it.updatedAt) || 0;
      if (t > at) at = t;
    }
    return n + ':' + at;
  }
  /* ---- v1.8.72: 할 일·데이트·기념일도 바뀐 항목만 실어 보내기 ----
     예전에는 이 세 구간이 바뀌면 '바뀌었어' 신호만 가고, 상대 폰은 보드 전체(약 45KB)를
     서버에서 다시 내려받았다(Supabase 전송량). 이제 저장 신호에 바뀐 항목(지움 표시 포함)과
     그 구간의 지문(개수:마지막 updatedAt)을 함께 싣는다. 받는 쪽은 항목을 합친 뒤 지문이
     같으면 내려받기를 건너뛰고, 하나라도 다르면 예전처럼 전체 동기화한다(정확성 우선). */
  var PEER_ITEM_SECS = ['shopping', 'plans', 'anniversaries'];
  var PEER_ITEMS_MAX = 30;          // 한 신호에 싣는 항목 수 상한(넘으면 예전처럼 전체 동기화)
  var PEER_ITEMS_MAX_CHARS = 48000; // 실을 항목 JSON 길이 상한(Realtime 메시지 크기 여유)
  function sigAt(sig) {
    var m = /:(\d+)$/.exec(String(sig || ''));
    return m ? Number(m[1]) : -1;
  }
  function itemHasLocalPhoto(it) {
    if (!it) return false;
    if (photoUploadable(it.photo) || isBlobUrl(it.photo)) return true;
    return Array.isArray(it.photos) && it.photos.some(function (src) { return photoUploadable(src) || isBlobUrl(src); });
  }
  /* 지난번 올린 뒤 바뀐 항목(updatedAt이 그때의 마지막 값보다 늦은 것). 실을 수 없으면 null. */
  function changedItemsOf(sec, prevSig) {
    var since = sigAt(prevSig);
    if (since < 0) return null;
    var out = [];
    var list = board[sec] || [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || !it.id) continue;
      if (!((Number(it.updatedAt) || 0) > since)) continue;
      if (itemHasLocalPhoto(it)) return null; // 아직 Storage에 안 올라간 사진은 싣지 않는다
      out.push(it);
    }
    return out;
  }
  function peerItemsHint(changed, prev, sig) {
    if (!prev) return null;
    var items = {}, sigs = {}, n = 0, any = false;
    for (var i = 0; i < changed.length; i++) {
      var sec = changed[i];
      if (PEER_ITEM_SECS.indexOf(sec) < 0) continue;
      var list = changedItemsOf(sec, prev[sec]);
      if (!list) return null;
      n += list.length;
      if (n > PEER_ITEMS_MAX) return null;
      items[sec] = list;
      sigs[sec] = sig[sec];
      any = true;
    }
    if (!any) return null;
    try { if (JSON.stringify(items).length > PEER_ITEMS_MAX_CHARS) return null; } catch (e) { return null; }
    return { items: items, sigs: sigs };
  }
  /* 받은 항목을 내 보드에 합치고, 바뀐 구간의 지문이 보낸 쪽과 같은지 본다. */
  function applyPeerItems(data, secs) {
    if (!secs.length) return true;
    var items = data && data.items, sigs = data && data.sigs;
    if (!items || typeof items !== 'object' || !sigs || typeof sigs !== 'object') return false;
    var part = {}, i;
    for (i = 0; i < secs.length; i++) {
      var sec = secs[i];
      if (PEER_ITEM_SECS.indexOf(sec) < 0) return false;
      if (!Array.isArray(items[sec]) || typeof sigs[sec] !== 'string') return false;
      if (items[sec].length > PEER_ITEMS_MAX) return false;
      part[sec] = items[sec];
    }
    var before = {};
    PEER_ITEM_SECS.forEach(function (k) { before[k] = sectionSig(board[k]); });
    var merged = C.mergeBoards(board, part);
    var touched = PEER_ITEM_SECS.some(function (k) { return sectionSig(merged[k]) !== before[k]; });
    if (touched) {
      var oldSecs = peerSecs(); // v1.9.39: 상대 소식(탭 점) 비교용
      // 쪽지·읽음 등 다른 값은 지금 보드 그대로 둔다(받은 세 구간만 바꿔 끼운다).
      PEER_ITEM_SECS.forEach(function (k) { board[k] = merged[k]; });
      notePeerNews(oldSecs);
      saveDataSoon();
      renderShop(); renderPlans(); renderAnn();
      renderSummary(); renderBadges();
      if (ui.galleryOpen) renderGallery();
      peerItems.applied += 1;
    }
    for (i = 0; i < secs.length; i++) {
      if (sectionSig(board[secs[i]]) !== sigs[secs[i]]) return false;
    }
    return true;
  }
  var peerItems = { applied: 0, covered: 0, fallback: 0 };
  /* v1.8.73: 신호에 실려 온 채팅방 공지를 합친다. 합친 값이 보낸 값과 같아야 '맞춤'이다. */
  function applyPeerNotice(data) {
    if (!data || !Object.prototype.hasOwnProperty.call(data, 'notice')) return false;
    var theirs = C.normNotice(data.notice);
    if (!theirs) return false;
    var before = noticeSig(board);
    var merged = C.mergeNotice(board.notice, theirs);
    if (merged) board.notice = merged;
    if (noticeSig(board) !== before) {
      saveDataSoon();
      renderNotice();
    }
    return noticeSig(board) === noticeSig({ notice: theirs });
  }

  function notesAtOf(list) {
    var at = 0;
    for (var i = 0; i < (list || []).length; i++) {
      var it = list[i];
      if (!it || !it.id) continue;
      var t = Number(it.updatedAt) || 0;
      if (t > at) at = t;
    }
    return at;
  }
  function boardSigs(b) {
    b = b || board;
    var notes = (b && b.notes) || [];
    return {
      shopping: sectionSig(b && b.shopping), plans: sectionSig(b && b.plans),
      anniversaries: sectionSig(b && b.anniversaries), notes: sectionSig(notes),
      bucket: sectionSig(b && b.bucket), balance: sectionSig(b && b.balance), // v1.9.17
      profile: sectionSig(b && b.profile), // v1.9.40
      hearts: sectionSig(b && b.hearts), // v1.9.43
      notesAt: notesAtOf(notes), noteCount: notes.length,
      notice: noticeSig(b) // v1.8.73: 채팅방 공지
    };
  }
  function noticeSig(b) {
    var n = C.normNotice(b && b.notice);
    return n ? (n.off ? 'off:' : n.id + ':') + n.updatedAt : '';
  }

  /* v1.8.48: 충돌 감지 저장.
     expected = 이번 동기화에서 읽은 서버 updated_at(서버 표기 그대로), 방이 없었으면 null.
     서버(dory_upsert_board_if)는 그 사이 다른 기기가 저장했으면 덮어쓰지 않고 conflict를 돌려준다.
     schema.sql을 아직 다시 실행하지 않은 서버(함수 없음)면 예전 저장(dory_upsert_board)으로 돌아간다. */
  var MAX_CONFLICT_RETRY = 3;
  function isMissingFn(res) {
    if (!res || res.ok) return false;
    var body = res.data || {};
    var msg = String((body && (body.message || body.hint || body.details)) || '').toLowerCase();
    return res.status === 404 || msg.indexOf('could not find the function') >= 0 || body.code === 'PGRST202';
  }
  function upsertBoard(expected) {
    var args = { p_room: roomCode(), p_data: boardForServer(), p_updated_by: cfg.user }; // v1.8.79: 갈라진 뒤에는 채팅을 빼고
    if (sync.casMissing) return rpcCall('dory_upsert_board', args);
    var casArgs = { p_room: args.p_room, p_data: args.p_data, p_updated_by: args.p_updated_by,
      p_expected: expected ? String(expected) : null };
    return rpcCall('dory_upsert_board_if', casArgs).then(function (res) {
      if (isMissingFn(res)) {
        sync.casMissing = true;
        return rpcCall('dory_upsert_board', args);
      }
      var rows = (res && res.ok && Array.isArray(res.data)) ? res.data : [];
      if (rows.length && rows[0].conflict === true) {
        return { ok: false, conflict: true, status: 409, data: res.data };
      }
      return res;
    });
  }
  function conflictError() {
    return new SyncError('다른 기기와 저장이 겹쳤어요. 잠시 뒤 다시 맞출게요');
  }
  /* 저장이 겹쳤으면 서버 보드를 다시 받아 합친 뒤 다시 저장한다(합치기는 항목 단위라 여러 번 해도 안전). */
  function retryAfterConflict(opts, epoch) {
    var n = (opts && opts._conflicts) || 0;
    if (n + 1 >= MAX_CONFLICT_RETRY) throw conflictError();
    var next = {};
    Object.keys(opts || {}).forEach(function (k) { next[k] = opts[k]; });
    next._conflicts = n + 1;
    return fullSync(next, epoch);
  }

  function pushRemote(expected) {
    /* v1.8.32: 이번에 올리는 보드에서 지난번 올린 때와 달라진 구간과 쪽지 상태 요약을
       함께 계산해 둔다(무거운 전체 지문 없이 배열 한 번씩만 훑는다). */
    var sig = boardSigs(board);
    var prev = sync.sigs;
    var changed = [];
    ['shopping', 'plans', 'anniversaries', 'notes', 'notice', 'bucket', 'balance', 'profile', 'hearts'].forEach(function (k) {
      // v1.9.17: 버킷리스트·밸런스 게임(상대는 항목이 실려 오지 않으니 전체 동기화로 받는다)
      if ((k === 'bucket' || k === 'balance' || k === 'profile' || k === 'hearts') && prev && prev[k] === undefined && sig[k] === '0:0') return;
      // v1.8.73: 공지는 실제로 바뀌었을 때만(처음 올릴 때 공지가 없으면 넣지 않는다)
      if (k === 'notice' && ((!prev && !sig.notice) || (prev && prev.notice === undefined))) return;
      if (!prev || prev[k] !== sig[k]) changed.push(k);
    });
    /* v1.8.37: 네 구간이 그대로면 읽음 시각(chatRead)·버전처럼 '상대가 이미 아는 값'만 바뀐 저장이다.
       그런 저장은 상대가 600KB대 보드를 다시 내려받을 이유가 없다(readOnly 힌트로 알린다). */
    var readOnly = !!prev && changed.length === 0;
    sync.dirty = true; // 올리는 중·올리지 못한 변경이 있다
    return upsertBoard(expected).then(function (res) {
      /* v1.8.23: 저장이 끝났으면 같은 방의 다른 기기에 '바뀌었어' 신호만 보낸다.
         (보드 내용은 싣지 않는다 — 상대는 신호를 받고 기존 RPC로 직접 내려받는다)
         v1.8.32: 무엇이 바뀌었는지(changed)와 쪽지 요약(notesAt·noteCount)·서버 시각(stamp)을
         함께 실어, 상대가 이미 받은 쪽지뿐이면 전체 재조회를 건너뛰게 한다. */
      if (res && res.ok) {
        sync.sigs = sig;
        sync.dirty = false;
        sync.readPending = false; // v1.8.37: 읽음 시각도 함께 올라갔다
        var hint = {
          changed: changed, notesAt: sig.notesAt, noteCount: sig.noteCount,
          stamp: pushedStamp(res), readOnly: readOnly,
          ver: APP_VERSION // v1.8.74: 상대가 바로 내 버전을 알게(새 버전 따라가기)
        };
        var extra = peerItemsHint(changed, prev, sig); // v1.8.72: 바뀐 할 일·데이트·기념일 항목
        if (extra) { hint.items = extra.items; hint.sigs = extra.sigs; }
        if (changed.indexOf('notice') >= 0) hint.notice = board.notice || null; // v1.8.73
        rtSendSync(hint);
      }
      return res;
    });
  }

  /* 조용한 자동 확인 + 서버 상태를 알고 있음 + 이 기기에 아직 안 올린 변경이 없을 때만
     가벼운 확인(updated_at만)을 한다. 처음 동기화·방 변경·수동 '지금 동기화'·로컬 변경은 전체 확인. */
  function canPollLight(opts) {
    if (opts.silent !== true) return false;
    if (opts.force === true) return false;
    if (!sync.lastRemoteAt) return false;
    if (sync.lastRemoteRoom !== roomCode()) return false;
    /* v1.8.32: 전체 지문(knownFp, 보드 전체 재정규화) 대신 '아직 못 올린 변경이 있는지'로 본다.
       받은 쪽지를 보드에 넣으면 지문이 어긋나 늘 전체를 다시 내려받던 문제도 같이 없어진다. */
    if (sync.dirty || sync.pushTimer) return false;
    return true;
  }

  function syncNow(options) {
    var opts = options || {};
    if (!syncConfigured()) {
      setSyncState('local');
      if (!opts.silent) toast('먼저 Supabase 정보를 저장해 주세요');
      return Promise.resolve(false);
    }
    if (sync.inFlight) {
      /* v1.8.28: 지금 도는 동기화가 있으면
         - 조용한 확인(폴링)은 그냥 건너뛴다(다음 차례에 한다).
         - force·immediate(상대 신호, 쪽지 전송, 즉시 반영)는 버리지 않고
           도는 동기화가 끝마치는 대로 이어서 실행하고 그 실제 결과를 돌려준다.
         예전에는 false를 돌려줘서, 그 사이 들어온 상대 신호는 사라지고
         전송 대기열의 쪽지는 '전송 대기 중'에 갇혔다. */
      if (!(opts.force === true || opts.immediate === true)) return Promise.resolve(false);
      return syncWhenIdle(opts);
    }
    sync.inFlight = true;
    var epoch = sync.epoch;
    setSyncState('syncing');
    var running = runSync(opts, epoch).then(function (v) {
      if (epoch === sync.epoch) sync.inFlight = false;
      if (v === true) scheduleMigrate(); // v1.8.50: 보드 안 사진을 Storage로
      if (v === true) maybeArchiveNotes(); // v1.8.51: 오래된 쪽지를 보관함으로
      if (v === true) refreshAnnDates(); // v1.9.0: 기념일 알림 날짜 채우기
      return v;
    }, function (err) {
      if (epoch !== sync.epoch) return false;
      sync.inFlight = false;
      sync.lastError = err && err.message === 'timeout' ? '서버 응답이 없어요 (시간 초과)' : (err && err.message) || '동기화 실패';
      setSyncState('error');
      if (!opts.silent) toast(sync.lastError);
      return false;
    });
    sync.inFlightPromise = running;
    return running;
  }

  /* 도는 동기화가 끝나기를 기다렸다가 바로 한 번 더 맞추고, 그 실제 결과를 돌려준다.
     기다리는 요청이 여럿이면 한 번의 후속 동기화로 합친다(결과는 모두 같은 값). */
  function syncWhenIdle(opts) {
    if (sync.pendingChain) return sync.pendingChain;
    sync.pendingSync = true;
    var wait = sync.inFlightPromise || Promise.resolve(true);
    function next() {
      if (sync.pendingChain === chain) { sync.pendingChain = null; sync.pendingSync = false; }
      return syncNow(opts);
    }
    var chain = wait.then(next, next);
    sync.pendingChain = chain;
    return chain;
  }

  function runSync(opts, epoch) {
    if (epoch === undefined) epoch = sync.epoch;
    // v1.8.79: 채팅 표(schema.sql 13)가 있으면 보드 시각과 채팅 번호를 한 번에 보고 나눠 맞춘다.
    if (chatWanted()) {
      return chatStamps().then(function (st) {
        if (epoch !== sync.epoch) return false;
        if (!st) return runSyncBoard(opts, epoch); // 서버 준비 전 → 예전 방식
        return runSyncChat(opts, epoch, st);
      });
    }
    return runSyncBoard(opts, epoch);
  }

  function runSyncBoard(opts, epoch) {
    if (epoch === undefined) epoch = sync.epoch;
    if (canPollLight(opts)) {
      return pullRemoteStamp().then(function (res) {
        if (epoch !== sync.epoch) return false; // 방이 바뀐 뒤 도착한 응답은 버린다
        if (!res.ok) {
          var why = friendlyError(res.status, res.data);
          if (res.status === 404) why += ' (room 열/테이블 확인)';
          throw new SyncError(why);
        }
        var rows = Array.isArray(res.data) ? res.data : [];
        if (rows.length === 1 && stampKey(rows[0].updated_at) === sync.lastRemoteAt) {
          // 바뀐 것이 없다 → data를 내려받지 않고 끝낸다.
          cfg.lastSyncAt = Date.now();
          saveCfg();
          setSyncState('live');
          /* v1.8.37: 읽음 시각만 바뀌었으면 서버가 그대로인 것을 확인했으니
             보드를 내려받지 않고 올리기만 한다(읽을 때마다 600KB대를 받지 않도록). */
          if (sync.readPending) return pushReadOnly(epoch, rows[0].updated_at, opts);
          return true;
        }
        // 상대가 고쳤거나 행이 생기거나 사라졌다 → 전체 확인
        return fullSync(opts, epoch);
      });
    }
    return fullSync(opts, epoch);
  }

  function fullSync(opts, epoch) {
    if (epoch === undefined) epoch = sync.epoch;
    return pullRemote().then(function (res) {
      if (epoch !== sync.epoch) return false; // 방이 바뀐 뒤 도착한 응답은 버린다
      if (!res.ok) {
        if (res.status === 404) throw new SyncError(friendlyError(res.status, res.data) + ' (room 열/테이블 확인)');
        throw new SyncError(friendlyError(res.status, res.data));
      }
      var rows = Array.isArray(res.data) ? res.data : [];
      if (!rows.length) {
        return pushRemote(null).then(function (pr) {
          if (epoch !== sync.epoch) return false;
          if (pr.conflict) return retryAfterConflict(opts, epoch); // v1.8.48: 그 사이 상대가 방을 만들었다
          if (!pr.ok) throw new SyncError(friendlyError(pr.status, pr.data));
          rememberSynced(pushedStamp(pr));
          cfg.lastSyncAt = Date.now();
          saveCfg();
          setSyncState('live');
          return true;
        });
      }
      var remote = C.normalizeBoard(rows[0].data);
      var remoteStamp = rows[0].updated_at;
      var remoteFp = C.boardFingerprint(remote);
      var merged = C.mergeBoards(board, remote);
      var mergedFp = C.boardFingerprint(merged);
      if (mergedFp !== C.boardFingerprint(board)) {
        var peerBefore = latestPeerNote(board); // v1.8.73: 새로 온 상대 쪽지가 있는지
        var wasAtEnd = chatAtEnd();
        var oldSecs = peerSecs(); // v1.9.39
        board = merged;
        notePeerNews(oldSecs);
        saveData();
        renderAll();
        var peerAfter = latestPeerNote(board);
        if (!wasAtEnd && peerAfter && (!peerBefore || (Number(peerAfter.createdAt) || 0) > (Number(peerBefore.createdAt) || 0))) {
          showNewBelow(peerAfter);
        }
      } else {
        adoptPeerVersions(remote.versions); // v1.8.74: 내용은 같고 상대 버전만 바뀐 경우
      }
      // v1.8.34: 새 기기·방에서 처음 받았거나 예전 앱이 버전을 지웠다면 내 버전을 다시 적는다
      //   (이미 같으면 아무 일도 하지 않는다 → 매번 push하지 않는다).
      stampMyVersion();
      // v1.8.34: 내 버전은 있는데 서버에 아직 없으면 이번에 함께 올린다.
      //   (지문에서는 버전을 빼 두었으므로 이 조건이 없으면 영영 안 올라간다.
      //    내 역할의 버전 하나만 보므로 두 기기가 서로 올리는 되풀이는 생기지 않는다)
      var mineHere = C.normVersion((board.versions || {})[cfg.user]);
      var mineThere = C.normVersion(((remote && remote.versions) || {})[cfg.user]);
      var needStampPush = !!sync.stampPending && mineHere === APP_VERSION && mineThere !== APP_VERSION;
      // v1.8.12: 쪽지를 보고 있는 중이면 지금 읽음으로 표시(상대의 '1'이 다음 동기화에 사라짐)
      //   v1.8.37: 여기서는 읽음을 알리기만 하고, 서버 저장은 이 동기화의 push가 함께 한다.
      var markedRead = markChatReadIfVisible({ noPush: true });
      /* v1.8.79: 갈라진 뒤에는 채팅·읽음은 채팅 표로 오가므로 보드 비교에서 뺀다.
         서버 보드에 채팅이 남아 있으면(예전 앱이 다시 넣음) 빼서 다시 올린다. */
      var needPush = mergedFp !== remoteFp || markedRead;
      if (chatSplitActive()) {
        needPush = C.boardFingerprint(stripChat(board)) !== C.boardFingerprint(stripChat(remote)) ||
          ((remote && remote.notes) || []).length > 0;
      }
      if (needPush || needStampPush) {
        return pushRemote(remoteStamp).then(function (pr) {
          if (epoch !== sync.epoch) return false;
          if (pr.conflict) return retryAfterConflict(opts, epoch); // v1.8.48: 읽은 뒤 상대가 저장했다
          if (!pr.ok) throw new SyncError(friendlyError(pr.status, pr.data));
          rememberSynced(pushedStamp(pr));
          cfg.lastSyncAt = Date.now();
          saveCfg();
          setSyncState('live');
          return true;
        });
      }
      rememberSynced(remoteStamp);
      cfg.lastSyncAt = Date.now();
      saveCfg();
      setSyncState('live');
      return true;
    });
  }

  function SyncError(message) { this.message = message; }

  /* v1.8.37: 읽음 시각만 올리는 저장 — 방금 가벼운 확인으로 '서버가 그대로'임을 확인했으므로
     전체 보드를 내려받지 않고 올리기만 한다(실패는 예전과 같이 오류 상태로 남긴다). */
  function pushReadOnly(epoch, stamp, opts) {
    return pushRemote(stamp).then(function (pr) {
      if (epoch !== sync.epoch) return false;
      if (pr && pr.conflict) return retryAfterConflict(opts || {}, epoch); // v1.8.48
      if (!pr || !pr.ok) throw new SyncError(friendlyError(pr && pr.status, pr && pr.data));
      rememberSynced(pushedStamp(pr));
      cfg.lastSyncAt = Date.now();
      saveCfg();
      setSyncState('live');
      return true;
    });
  }

  function schedulePush() {
    clearTimeout(sync.pushTimer);
    /* v1.8.32: 타이머가 울린 뒤에도 값이 남아 있으면 '안 올린 변경이 있다'로 계속 읽힌다
       (가벼운 확인이 영영 막힘). 울리는 순간 0로 되돌린다. */
    sync.pushTimer = setTimeout(function () {
      sync.pushTimer = 0;
      syncNow({ silent: true });
    }, 900);
  }

  /* 확인 한 번(폴링). 주기는 Realtime 연결 상태에 따라 달라진다(아래 currentPollMs). */
  function pollTick() {
    if (document.hidden) return;
    if (!syncConfigured()) return;
    syncNow({ silent: true });
    if (outbox.items.length) flushOutbox(); // v1.8.24: 대기 중인 쪽지도 다시 시도
  }

  function startPolling(opts) {
    var firstSilent = !(opts && opts.silent === false);
    stopPolling();
    if (!syncConfigured()) { setSyncState('local'); return; }
    setSyncState(sync.state === 'error' ? 'error' : 'syncing');
    syncNow({ silent: firstSilent });
    sync.pollMs = currentPollMs();
    sync.timer = setInterval(pollTick, sync.pollMs);
    rtStart(); // v1.8.23: Realtime(브로드캐스트)도 함께 붙여 본다
  }
  function stopPolling() {
    if (sync.timer) { clearInterval(sync.timer); sync.timer = null; }
    clearTimeout(sync.pushTimer);
    /* v1.8.51: 취소한 타이머 번호가 남아 있으면 '안 올린 변경이 있다'로 계속 읽혀
       가벼운 확인(updated_at만)이 영영 막히고 매번 보드 전체를 내려받았다. 0으로 되돌린다. */
    sync.pushTimer = 0;
    rtStop(); // v1.8.23: Realtime 연결도 함께 끊는다
  }

  /* Realtime 연결 상태가 바뀌면 확인 주기만 바꾼다(도는 타이머를 새 주기로 교체).
     연결 중이면 30초 안전망, 끊기면 5초 폴백. */
  function restPollTimer() {
    if (!sync.timer) return false;
    clearInterval(sync.timer);
    sync.pollMs = currentPollMs();
    sync.timer = setInterval(pollTick, sync.pollMs);
    return true;
  }

  /* ================= 채팅 따로 주고받기 (v1.8.79) =================
     채팅 한 건이 오갈 때마다 보드 JSON 전체(최대 수백 KB)를 받던 것을, 바뀐 채팅만 받게 한다.
     서버: schema.sql 13절(couple_chat·couple_notes와 dory_get_stamps 등). 설계: docs/chat-split.md
     - 5초 확인은 dory_get_stamps 하나로 보드 시각과 채팅 번호(head)를 함께 본다.
       채팅 번호가 바뀌었으면 dory_get_notes로 그 뒤에 바뀐 채팅만 받는다.
     - 내가 바꾼 채팅(새 채팅·수정·삭제·반응)은 dory_put_notes로 올린다.
       chat.known[id] = 서버에 있다고 아는 그 채팅의 updatedAt. 다르면 '올릴 것'이다.
     - 읽음 시각은 dory_mark_read로 따로 올린다.
     - 화면은 예전처럼 board.notes를 그린다(채팅을 받으면 board.notes에 합친다).
     - 두 사람 앱이 모두 v1.8.79 이상이면(board.versions) '갈라짐' 상태가 되어 보드 JSON에서
       채팅·읽음을 빼고 올린다. 그 전까지는 보드에도 채팅을 계속 써서 예전 앱도 채팅을 받는다.
     - 서버에 13절이 없으면(함수 없음) 예전 방식 그대로 돌고, 10분마다 다시 확인한다. */
  var CHAT_SPLIT_FROM = 'v1.8.79';
  var CHAT_PAGE = 300;          // 이후 변경 한 번에 받는 수
  var CHAT_FIRST_PAGE = 600;    // 처음 받기(보드에 있던 채팅 최대 550개를 한 번에 덮게)
  var CHAT_PUT_MAX = 100;       // 한 번에 올리는 수(서버 상한과 같음)
  var CHAT_RETRY_MS = 10 * 60 * 1000;
  var CHAT_LOCAL_KEEP = 500;    // 갈라진 뒤 폰에 두는 최근 채팅 수(나머지는 위로 올려 불러온다)
  var CHAT_LOCAL_SLACK = 50;
  var LS_CHAT = 'couple-board:chat:v1';
  var chat = {
    state: 'unknown', room: '', head: 0, synced: false, known: {}, readAt: 0, missingAt: 0,
    pulls: 0, puts: 0, putNotes: 0, rejected: 0, imports: 0, hints: 0
  };

  function chatLoad() {
    var raw = readLS(LS_CHAT), o = null;
    try { o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
    if (!o || typeof o !== 'object') return false;
    chat.room = String(o.room || '');
    chat.head = Math.max(0, Math.floor(Number(o.head) || 0));
    chat.synced = o.synced === true;
    chat.known = (o.known && typeof o.known === 'object' && !Array.isArray(o.known)) ? o.known : {};
    chat.readAt = Math.max(0, Math.floor(Number(o.readAt) || 0));
    return true;
  }
  function chatSave() {
    // 지금 보드에 있는 채팅만 기억한다(끝없이 커지지 않게)
    var keep = {}, list = board.notes || [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it && it.id && Object.prototype.hasOwnProperty.call(chat.known, it.id)) keep[it.id] = chat.known[it.id];
    }
    chat.known = keep;
    return writeLS(LS_CHAT, JSON.stringify({ room: chat.room, head: chat.head, synced: chat.synced, known: keep, readAt: chat.readAt }));
  }
  function chatReset(room) {
    chat.room = room; chat.head = 0; chat.synced = false; chat.known = {}; chat.readAt = 0;
  }
  function chatRoomCheck() {
    var r = roomCode();
    if (chat.room !== r) { chatReset(r); chatSave(); }
  }
  /* 이번 동기화에서 채팅 방식을 시도할지(서버에 함수가 없으면 10분 쉬었다 다시) */
  function chatWanted() {
    return !(chat.state === 'missing' && Date.now() - chat.missingAt < CHAT_RETRY_MS);
  }
  function chatOn() { return chat.state === 'on' && chat.room === roomCode(); }
  /* 두 사람 앱이 모두 채팅 표를 쓰는 버전이면 보드 JSON에서 채팅을 뺀다. */
  function chatSplitActive(b) {
    if (!chatOn()) return false;
    var v = ((b || board) && (b || board).versions) || {};
    var need = C.versionScore(CHAT_SPLIT_FROM);
    return C.USERS.every(function (u) { return C.versionScore(v[u]) >= need; });
  }
  function stripChat(b) {
    var out = {};
    Object.keys(b || {}).forEach(function (k) { out[k] = b[k]; });
    out.notes = [];
    out.chatRead = {};
    return out;
  }
  /* 서버 보드에 올릴 모양(갈라진 뒤에는 채팅·읽음을 뺀다) */
  function boardForServer() {
    return chatSplitActive() ? stripChat(board) : board;
  }
  /* 할 일·데이트·기념일·공지·버전처럼 보드에 남는 값을 이 기기에서 바꿨는지 */
  function localBoardChanged() {
    if (!sync.sigs || sync.stampPending) return true;
    var s = boardSigs(board);
    return ['shopping', 'plans', 'anniversaries', 'notice', 'bucket', 'balance', 'profile', 'hearts'].some(function (k) { return sync.sigs[k] !== undefined && s[k] !== sync.sigs[k]; }) ||
      ['bucket', 'balance', 'profile', 'hearts'].some(function (k) { return sync.sigs[k] === undefined && s[k] !== '0:0'; }); // v1.9.17
  }

  function chatStamps() {
    return rpcCall('dory_get_stamps', { p_room: roomCode() }).then(function (res) {
      var rows = (res && res.ok && Array.isArray(res.data)) ? res.data : null;
      if (rows && rows.length === 1 && rows[0] && Object.prototype.hasOwnProperty.call(rows[0], 'chat_head')) {
        chat.state = 'on';
        var h = rows[0].chat_head;
        return { boardAt: rows[0].updated_at || '', head: (h === null || h === undefined) ? null : Math.floor(Number(h) || 0) };
      }
      if (res && !res.ok && !isMissingFn(res)) throw new SyncError(friendlyError(res.status, res.data));
      chat.state = 'missing';
      chat.missingAt = Date.now();
      return null;
    });
  }

  function runSyncChat(opts, epoch, st) {
    chatRoomCheck();
    var split = chatSplitActive();
    var boardMoved = !st.boardAt || stampKey(st.boardAt) !== sync.lastRemoteAt || sync.lastRemoteRoom !== roomCode();
    var needBoard = split ? (boardMoved || opts.silent !== true || localBoardChanged())
      : (boardMoved || !canPollLight(opts));
    return chatPullIfNeeded(st.head, epoch).then(function (pulled) {
      if (pulled === false || epoch !== sync.epoch) return false;
      if (needBoard) return fullSync(opts, epoch);
      cfg.lastSyncAt = Date.now();
      saveCfg();
      if (!split && sync.readPending) return pushReadOnly(epoch, st.boardAt, opts);
      return true;
    }).then(function (v) {
      if (v !== true || epoch !== sync.epoch) return v;
      return chatPush(epoch).then(function (ok) {
        if (ok === false) return false;
        return chatMarkRead(epoch);
      }).then(function (ok) {
        if (ok === false || epoch !== sync.epoch) return false;
        if (chatSplitActive() && !needBoard && !localBoardChanged()) sync.dirty = false; // 채팅만 바뀐 저장은 끝났다
        if (chatTrimLocal()) saveDataSoon();
        setSyncState('live');
        return true;
      });
    });
  }

  function chatPullIfNeeded(head, epoch) {
    if (head === null) {
      // 이 방은 아직 채팅 표가 없다 → 보드의 채팅을 옮긴 뒤 처음부터 받는다
      return rpcCall('dory_import_board_notes', { p_room: roomCode() }, 20000).then(function (res) {
        if (epoch !== sync.epoch) return false;
        if (!res || !res.ok) throw new SyncError(friendlyError(res && res.status, res && res.data));
        chat.imports += 1;
        return chatPull(epoch, true, 0);
      });
    }
    if (chat.synced && chat.head > head) chatReset(roomCode()); // 서버가 새로 만들어졌다
    if (!chat.synced) return chatPull(epoch, true, 0);
    if (head === chat.head) return Promise.resolve(true);
    return chatPull(epoch, false, 0);
  }

  function chatPull(epoch, first, rounds) {
    var room = roomCode();
    var after = first ? 0 : chat.head;
    var limit = first ? CHAT_FIRST_PAGE : CHAT_PAGE;
    return rpcCall('dory_get_notes', { p_room: room, p_after: after, p_limit: limit }, 20000).then(function (res) {
      if (epoch !== sync.epoch || room !== roomCode()) return false;
      if (!res || !res.ok) throw new SyncError(friendlyError(res && res.status, res && res.data));
      chat.pulls += 1;
      var rows = Array.isArray(res.data) ? res.data : [];
      if (!rows.length) { chatReset(room); chatSave(); return true; } // 방 행이 사라졌다 → 다음에 옮기기부터
      var head = Math.floor(Number(rows[0].head) || 0);
      var items = [], maxSeq = after, oldest = 0;
      rows.forEach(function (r) {
        if (!r || !r.id || !r.data) return;
        items.push(r.data);
        var s = Math.floor(Number(r.seq) || 0);
        if (s > maxSeq) maxSeq = s;
        var c = Number(r.data.createdAt) || 0;
        if (c && (!oldest || c < oldest)) oldest = c;
      });
      chatTakeRead(rows[0].chat_read);
      chatApplyServer(items, { first: first, more: first && items.length >= limit ? oldest : 0 });
      var more = !first && items.length >= limit && maxSeq < head;
      chat.head = more ? maxSeq : head;
      chat.synced = true;
      chatSave();
      if (more && rounds < 20) return chatPull(epoch, false, rounds + 1);
      return true;
    });
  }

  /* 서버의 읽음 시각을 합친다(사용자별로 늦은 값). 상대가 더 읽었으면 내 말풍선의 '1'을 지운다. */
  function chatTakeRead(raw) {
    var srv = C.normChatRead(raw);
    if ((srv[cfg.user] || 0) > chat.readAt) chat.readAt = srv[cfg.user];
    var before = JSON.stringify(C.normChatRead(board.chatRead));
    var next = C.mergeChatRead(board.chatRead, srv);
    if (JSON.stringify(next) === before) return false;
    var other = OTHER[cfg.user] || '';
    var prevPeer = C.chatReadAt(board, other);
    board.chatRead = next;
    var nowPeer = C.chatReadAt(board, other);
    if (nowPeer > prevPeer) paintReadNotes(prevPeer, nowPeer);
    saveDataSoon();
    renderBadges();
    return true;
  }

  /* 서버에서 온 채팅을 board.notes에 합치고 바뀐 말풍선만 다시 그린다.
     내 폰의 판이 더 새로우면(아직 못 올림) 그대로 두고, 같거나 오래됐으면 서버 판을 쓴다. */
  function chatApplyServer(rawList, info) {
    var before = C.archiveBefore(board);
    var list = (board.notes || []).slice();
    var index = {};
    list.forEach(function (it, i) { if (it && it.id) index[it.id] = i; });
    var added = [], changed = [];
    (rawList || []).forEach(function (raw) {
      var s = C.safeNote(raw);
      if (!s) return;
      var at = Number(s.updatedAt) || 0;
      var i = index[s.id];
      var local = i === undefined ? null : list[i];
      var dead = local ? C.deletedWins('notes', local, s) : null; // v1.9.48: 한쪽만 지웠으면 지운 쪽을 남긴다
      if (!dead && local && (Number(local.updatedAt) || 0) > at) return; // 내 것이 더 새롭다 → 곧 올린다
      chat.known[s.id] = at;
      if (dead) {
        // 서버가 그 지운 판을 그대로 갖고 있지 않으면 '올릴 것'으로 남긴다(예전 서버가 되살린 경우 포함)
        if (!s.deleted) chat.known[s.id] = -1;
        s = C.safeNote(dead) || dead;
      }
      if (before && (Number(s.createdAt) || 0) < before) return; // 보관 기준보다 오래된 채팅
      if (local && (Number(local.updatedAt) || 0) === at && JSON.stringify(C.safeNote(local)) === JSON.stringify(s)) return;
      if (local) { list[i] = s; changed.push({ it: s, had: true }); }
      else { index[s.id] = list.length; list.push(s); added.push(s); }
    });
    if (info && info.more && chatSplitActive()) {
      // 처음 받기가 꽉 찼다 = 서버에 더 오래된 채팅이 있다 → 위로 올리면 불러오게 기준을 둔다
      if (info.more > before) { board.notesArchive = { before: info.more }; before = info.more; }
      list = list.filter(function (n) { return !n || (Number(n.createdAt) || 0) >= before; });
    }
    if (!added.length && !changed.length) { if (info && info.more) board.notes = list; return 0; }
    var peerBefore = latestPeerNote(board);
    var atEnd = chatAtEnd();
    board.notes = list;
    saveDataSoon();
    added.sort(function (a, b) { return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0); });
    var need = (info && info.first) || added.length + changed.length > 8;
    chatKeepScroll = !atEnd;
    try {
      if (!need) {
        changed.forEach(function (c) { if (!paintNoteNode(c.it)) need = true; });
        added.forEach(function (it) {
          var preview = takePeerPreview(it.id);
          var painted = preview ? paintNoteNode(it) : appendNoteNode(it);
          if (!painted) need = true;
        });
      } else {
        added.forEach(function (it) { takePeerPreview(it.id); });
      }
      if (need) renderNotes();
    } finally { chatKeepScroll = false; }
    if (added.some(function (it) { return it.author !== cfg.user; })) rtHidePeerTyping();
    var peerAfter = latestPeerNote(board);
    if (!atEnd && peerAfter && (!peerBefore || (Number(peerAfter.createdAt) || 0) > (Number(peerBefore.createdAt) || 0))) {
      showNewBelow(peerAfter);
    }
    markChatReadIfVisible({ defer: true });
    renderBadges();
    renderSummary();
    if (ui.galleryOpen) renderGallery();
    return added.length + changed.length;
  }

  /* 갈라진 뒤에는 오래된 채팅을 폰에서 덜어낸다(서버 채팅 표에 다 있고, 위로 올리면 불러온다).
     채팅을 보고 있는 중에는 화면이 흔들리지 않게 하지 않는다. */
  function chatTrimLocal() {
    if (!chatSplitActive() || ui.tab === 'notes') return false;
    var vis = visible(board.notes);
    if (vis.length <= CHAT_LOCAL_KEEP + CHAT_LOCAL_SLACK) return false;
    var times = vis.map(function (n) { return Number(n.createdAt) || 0; }).sort(function (a, b) { return b - a; });
    var cut = times[CHAT_LOCAL_KEEP - 1];
    if (!(cut > C.archiveBefore(board))) return false;
    board.notesArchive = { before: cut };
    board.notes = (board.notes || []).filter(function (n) { return !n || (Number(n.createdAt) || 0) >= cut; });
    return true;
  }

  /* 서버에 있다고 아는 판과 다른 채팅(새로 썼거나 고친 것). 아직 Storage에 안 올린 사진이 있는 채팅은 뺀다. */
  function chatDirtyNotes() {
    var out = [], before = C.archiveBefore(board);
    (board.notes || []).forEach(function (it) {
      if (!it || !it.id) return;
      if (Object.prototype.hasOwnProperty.call(chat.known, it.id) && (Number(it.updatedAt) || 0) === Number(chat.known[it.id])) return;
      if (before && (Number(it.createdAt) || 0) < before) return;
      if (noteHasPendingPhoto(it)) return;
      var s = C.safeNote(it);
      if (s) out.push(s);
    });
    return out;
  }

  function chatPush(epoch, rounds) {
    if (!chatOn()) return Promise.resolve(true);
    var all = chatDirtyNotes();
    if (!all.length) return Promise.resolve(true);
    var batch = all.slice(0, CHAT_PUT_MAX);
    var room = roomCode();
    var startHead = chat.head;
    return rpcCall('dory_put_notes', { p_room: room, p_notes: batch }, 20000).then(function (res) {
      if (epoch !== sync.epoch || room !== roomCode()) return false;
      if (!res || !res.ok) throw new SyncError(friendlyError(res && res.status, res && res.data));
      chat.puts += 1;
      chat.putNotes += batch.length;
      var rows = Array.isArray(res.data) ? res.data : [];
      var back = [], seqs = {}, nSeq = 0, head = 0;
      rows.forEach(function (r) {
        if (!r) return;
        head = Math.max(head, Math.floor(Number(r.head) || 0));
        if (r.seq === null || r.seq === undefined || !r.data) {
          // 서버가 받지 않은 채팅(사진 data URL·너무 큼 등) — 같은 판을 되풀이해 올리지 않는다
          var mine = findItem('notes', String(r.id || ''));
          if (mine) chat.known[mine.id] = Number(mine.updatedAt) || 0;
          chat.rejected += 1;
          return;
        }
        back.push(r.data);
        var s = Math.floor(Number(r.seq) || 0);
        if (s > startHead && !seqs[s]) { seqs[s] = true; nSeq += 1; }
      });
      chatApplyServer(back);
      // 그 사이 새로 매겨진 번호가 모두 이번 응답에 있으면 head를 바로 따라간다(다시 받을 것 없음)
      if (chat.synced && chat.head === startHead && head > startHead && nSeq === head - startHead) chat.head = head;
      chatSave();
      if (nSeq) rtBroadcast('chat', { user: cfg.user, head: head });
      if (all.length > batch.length && (rounds || 0) < 10) return chatPush(epoch, (rounds || 0) + 1);
      return true;
    });
  }

  function chatMarkRead(epoch) {
    if (!chatOn()) return Promise.resolve(true);
    var mine = C.chatReadAt(board, cfg.user);
    if (!(mine > chat.readAt)) {
      if (chatSplitActive()) sync.readPending = false;
      return Promise.resolve(true);
    }
    var room = roomCode(), startHead = chat.head;
    return rpcCall('dory_mark_read', { p_room: room, p_user: cfg.user, p_at: mine }).then(function (res) {
      if (epoch !== sync.epoch || room !== roomCode()) return false;
      if (!res || !res.ok) throw new SyncError(friendlyError(res && res.status, res && res.data));
      var row = Array.isArray(res.data) ? res.data[0] : null;
      if (mine > chat.readAt) chat.readAt = mine;
      if (row) {
        var h = Math.floor(Number(row.head) || 0);
        if (chat.synced && chat.head === startHead && h === startHead + 1) chat.head = h;
        chatTakeRead(row.chat_read);
      }
      if (chatSplitActive()) sync.readPending = false;
      chatSave();
      return true;
    });
  }

  /* 상대가 채팅을 올렸다는 신호 → 그 뒤 바뀐 채팅만 받는다(보드는 받지 않는다). */
  function rtOnPeerChat(data) {
    if (!data || typeof data !== 'object') return false;
    if (String(data.user || '') === cfg.user) return false;
    if (!syncConfigured() || !chatOn()) return false;
    var h = Math.floor(Number(data.head) || 0);
    if (!(h > chat.head)) return false;
    chat.hints += 1;
    syncNow({ silent: true, immediate: true });
    return true;
  }

  /* ================= 성능 측정 (v1.8.32) =================
     채팅 한 건이 오가는 길을 A~E로 남긴다(개발·점검용, 화면에는 보이지 않음).
       A: 전송 버튼 → 내 화면에 말풍선이 보임
       B: 전송 버튼 → 브로드캐스트(WebSocket) 호출
       C: 상대가 보낸 시각(sentAt) → 이 기기 수신  ← 두 폰의 벽시계 차이(시계 오차)가 섮인다
       D: 수신 → 상대 화면에 말풍선이 보임
       E: 전송 버튼 → DB 저장(서버 응답) 완료
     A·B·D·E는 한 기기 안에서 잰 값이라 시계 오차와 무관하다.
     C만 벽시계 차이이므로, 두 폰 시계가 어긎나 있으면 그만큼 크거나 작게(음수면 이 폰이 앞셈) 나온다. */
  var PERF_KEEP = 8;
  var perf = { seq: 0, cur: null, last: null, log: [], on: true, recv: null, lastRecv: null };

  function perfNow() {
    try {
      if (root.performance && typeof root.performance.now === 'function') return root.performance.now();
    } catch (e) { /* 무시 */ }
    return Date.now();
  }

  function perfLog(rec) {
    try {
      if (rec && root.console && typeof root.console.debug === 'function') {
        root.console.debug('[perf]', rec.dir || 'send', rec.id, rec.at);
      }
    } catch (e) { /* 무시 */ }
    return rec;
  }

  /* 전송 시작(버튼·Enter를 누른 자리) — 이 시점이 A~E의 0점이다. */
  function perfSendStart(id) {
    if (!id) return null;
    perf.seq++;
    var rec = { id: String(id), seq: perf.seq, t0: perfNow(), wall0: Date.now(), at: {}, dir: 'send' };
    perf.cur = rec;
    perf.last = rec;
    if (perf.on) {
      perf.log.push(rec);
      while (perf.log.length > PERF_KEEP) perf.log.shift();
    }
    return rec;
  }

  function perfFind(id) {
    var want = String(id || '');
    if (perf.cur && perf.cur.id === want) return perf.cur;
    for (var i = perf.log.length - 1; i >= 0; i--) if (perf.log[i].id === want) return perf.log[i];
    return null;
  }

  /* A·B·E 같은 송신 측 지점을 적는다(같은 이름은 처음 한 번만). */
  function perfMark(id, name) {
    var rec = perfFind(id);
    if (!rec || !name || rec.at[name] !== undefined) return null;
    rec.at[name] = Math.round(perfNow() - rec.t0);
    if (name === 'E' || name === 'A') perfLog(rec);
    return rec.at[name];
  }

  /* 수신 시작 — 상대가 실어 보낸 sentAt과 이 폰 시계를 비교해 C를 둔다. */
  function perfRecvStart(data) {
    if (!perf.on) return null;
    var sentAt = Number((data && data.sentAt) || 0);
    var rec = {
      id: String((data && (data.id || (data.item && data.item.id))) || ''),
      seq: ++perf.seq, t0: perfNow(), wallRecv: Date.now(), sentAt: sentAt,
      clickedAt: Number((data && data.clickAt) || 0), at: {}, dir: 'recv'
    };
    if (sentAt > 0) rec.at.C = rec.wallRecv - sentAt; // 벽시계 차이(음수면 이 폰 시계가 앞셈)
    perf.recv = rec;
    return rec;
  }

  /* 수신 → 화면 표시(D) */
  function perfRecvShown(rec) {
    if (!rec) return null;
    rec.at.D = Math.round(perfNow() - rec.t0);
    perf.lastRecv = rec;
    if (perf.on) perfLog(rec);
    return rec.at.D;
  }

  /* ================= Supabase Realtime (브로드캐스트) — v1.8.23 =================
     5초 폴링만으로는 상대가 쓴 쪽지·바꾼 할 일이 늦게 보였다. Realtime Broadcast로
     '바뀌었어' 신호만 곧바로 주고받아 상대 화면이 즉시 맞춰지게 하고, 폴링은 안전망
     (30초)으로 낮춘다.
     - 외부 CDN·라이브러리 없이 Phoenix Channels(vsn=1.0.0)를 직접 말한다(오프라인·
       서비스 워커 캐시와 100% 호환, 추가 다운로드 없음).
     - 채널 이름은 방 코드의 SHA-256 앞 16자다. 방 코드 평문이 서버·로그에 남지 않는다.
     - 보내는 것은 신호뿐이다. 보드·쪽지 내용은 싣지 않고, 받은 쪽은 기존 RPC로 내려받는다.
     - Realtime을 못 쓰거나(WebSocket 없음) 붙지 못하면 조용히 예전 5초 폴링으로 돌아간다.
     - v1.8.14의 RLS/REVOKE 잠금은 그대로다(이 채널은 표를 읽지 않는다). */
  var POLL_REALTIME_MS = 30000;  // Realtime 연결 중 안전망 확인 주기
  var RT_HEARTBEAT_MS = 25000;   // 서버가 25초 안에 heartbeat를 기다린다
  var RT_RETRY_MIN = 3000;       // 첫 재연결 대기(ms)
  var RT_RETRY_MAX = 30000;      // 재연결 대기 상한(ms)
  var RT_TYPING_THROTTLE = 1200; // '입력 중' 신호를 보내는 최소 간격
  var RT_TYPING_IDLE = 3000;     // 이만큼 입력이 없으면 '입력 그침'을 보낸다
  var RT_TYPING_SHOW = 3500;     // 받은 '입력 중' 말풍선을 유지하는 시간
  var RT_TYPING_OFF_GRACE = 800; // v1.9.10: '입력 그침'을 받고 말풍선을 접기까지 기다리는 시간

  var rt = {
    sock: null, state: 'off',        // off | connecting | joined
    ref: 0, joinRef: '', chan: '',
    joinPending: false,              // v1.8.32: phx_join을 보내고 응답을 기다리는 중
    hb: 0, retry: 0, retryTimer: 0, lastError: '',
    typing: { on: false, last: 0, timer: 0 },        // 내가 보내는 '입력 중'
    peer: { on: false, user: '', timer: 0, notes: 0, drawn: false }, // 받은 '입력 중' 말풍선(drawn: v1.9.10 이미 한 번 나타남)
    // v1.8.24: Phoenix Presence — 같은 채널에 붙어 있는 기기들의 상태(키 → metas 배열)
    presence: { map: {}, on: false, tracked: false, user: '' },
    queue: [],     // v1.8.56: 연결이 없을 때 보내려던 신호(다시 붙으면 보낸다)
    hiddenAt: 0    // v1.8.56: 화면이 가려진 시각
  };

  /* ---- 신호 대기열 · 화면 복귀 시 새로 붙기 (v1.8.56) ----
     아이폰 사파리는 앱이 잠깐 가려지면(사진 고르기·다른 앱) 소켓이 실제로는 끊겨도 한동안
     '연결됨'으로 남는다. 그 사이 보낸 미리보기·쪽지 신호는 조용히 사라져, 상대는 30초 안전망
     확인이나 5초 폴링으로 뒤늦게 받았다(사진 쪽지가 미리보기 없이 몇 초 뒤에 보임).
     - 화면이 RT_STALE_HIDDEN_MS보다 오래 가려졌다 돌아오면 상태를 믿지 않고 소켓을 새로 연다.
     - 연결이 없거나 보내기에 실패한 쪽지·미리보기·반응·읽음·동기화 신호는 모아 두었다가
       다시 붙는 즉시 보낸다(1분 지난 것은 버린다. '입력 중'은 지나면 의미가 없어 모으지 않는다).
     - 같은 쪽지가 신호와 DB로 두 번 와도 받는 쪽은 이미 있는 쪽지를 무시한다(updatedAt 비교). */
  var RT_STALE_HIDDEN_MS = 2000;
  var RT_QUEUE_TTL = 60000;
  var RT_QUEUE_MAX = 40;
  var RT_QUEUE_EVENTS = { note: 1, note_preview: 1, note_preview_drop: 1, react: 1, read: 1, sync: 1 };

  function rtQueuePush(name, payload) {
    if (!RT_QUEUE_EVENTS[name] || !syncConfigured()) return false;
    var now = Date.now();
    var chan = rt.chan || rtChannelName();
    rt.queue = rt.queue.filter(function (q) {
      if (now - q.at >= RT_QUEUE_TTL) return false;
      // 동기화·읽음 신호는 마지막 하나만 의미가 있다
      if ((name === 'sync' || name === 'read') && q.name === name) return false;
      return true;
    });
    rt.queue.push({ name: name, payload: payload || {}, at: now, chan: chan });
    if (rt.queue.length > RT_QUEUE_MAX) rt.queue.splice(0, rt.queue.length - RT_QUEUE_MAX);
    return true;
  }

  /* 다시 붙었을 때 모아 둔 신호를 차례대로 보낸다(다른 방의 것·1분 지난 것은 버린다). */
  function rtFlushQueue() {
    if (rt.state !== 'joined' || !rt.queue.length) return 0;
    var now = Date.now();
    var list = rt.queue;
    rt.queue = [];
    var sent = 0;
    list.forEach(function (q) {
      if (now - q.at >= RT_QUEUE_TTL || q.chan !== rt.chan) return;
      if (rtBroadcast(q.name, q.payload)) sent++;
    });
    return sent;
  }

  /* 상태를 믿지 않고 소켓을 새로 연다(화면 복귀·네트워크 변경). */
  function rtRestart() {
    if (!rtAvailable()) return false;
    if (rt.state === 'joined' || rt.state === 'connecting') {
      rtStopSocket();
      rtSetState('off');
    }
    if (rt.retryTimer) { clearTimeout(rt.retryTimer); rt.retryTimer = 0; }
    rt.retry = 0;
    return rtStart();
  }

  /* 화면으로 돌아왔을 때: 오래 가려져 있었으면 새로 붙고, 아니면 끊겼을 때만 붙는다. */
  function rtOnVisible() {
    var hiddenFor = rt.hiddenAt ? Date.now() - rt.hiddenAt : 0;
    rt.hiddenAt = 0;
    if (hiddenFor > RT_STALE_HIDDEN_MS) return rtRestart();
    /* v1.9.35: 가려질 때 '접속 중'을 내렸는데(untrack) 2초 안에 돌아오면 연결은 그대로라 다시 올리지 않았다.
       그러면 상대 폰은 나를 계속 '접속 안 함'으로 보고 채팅마다 알림을 보냈다(아이폰에서 알림 센터를 잠깐
       내리거나 앱 전환 화면을 스치기만 해도). 내 쪽 접속 목록도 비워졌으므로 새로 붙어 둘 다 다시 받는다. */
    if (rt.state === 'joined' && !rt.presence.tracked) return rtRestart();
    return rtStart();
  }

  /* ---- 방 코드 → 채널 이름 (SHA-256 앞 16자) ----
     crypto.subtle은 비동기이고 보안 컨텍스트에서만 쓸 수 있어, 두 폰이 서로 다른 채널
     이름을 만드는 일이 없도록 SHA-256을 직접 구현한다(방 코드는 [a-z0-9-_]만 쓰므로 ASCII). */
  var SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function rotr32(x, n) { return (x >>> n) | (x << (32 - n)); }
  function sha256Hex(text) {
    var s = String(text === null || text === undefined ? '' : text);
    var bytes = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    var bits = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    bytes.push(0, 0, 0, 0);
    bytes.push((bits >>> 24) & 255, (bits >>> 16) & 255, (bits >>> 8) & 255, bits & 255);

    var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a,
      h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    var w = new Array(64);
    for (var off = 0; off < bytes.length; off += 64) {
      for (i = 0; i < 16; i++) {
        w[i] = ((bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) |
          (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3]) | 0;
      }
      for (i = 16; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2];
        var s0 = (rotr32(w15, 7) ^ rotr32(w15, 18) ^ (w15 >>> 3)) | 0;
        var s1 = (rotr32(w2, 17) ^ rotr32(w2, 19) ^ (w2 >>> 10)) | 0;
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      var a = h0, b = h1, c2 = h2, d = h3, e = h4, f = h5, g = h6, hh = h7;
      for (i = 0; i < 64; i++) {
        var S1 = (rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)) | 0;
        var ch = ((e & f) ^ (~e & g)) | 0;
        var t1 = (hh + S1 + ch + SHA256_K[i] + w[i]) | 0;
        var S0 = (rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22)) | 0;
        var maj = ((a & b) ^ (a & c2) ^ (b & c2)) | 0;
        var t2 = (S0 + maj) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0;
        d = c2; c2 = b; b = a; a = (t1 + t2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c2) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + hh) | 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map(function (x) {
      return ('00000000' + (x >>> 0).toString(16)).slice(-8);
    }).join('');
  }

  /* 채널 이름: 방 코드 평문 대신 해시 앞 16자(64비트) */
  function rtChannelName() { return 'room:' + sha256Hex(roomCode()).slice(0, 16); }
  function rtTopic() { return 'realtime:' + rtChannelName(); }

  function rtUrl() {
    var base = sbBase();
    if (!base || !cfg.supa.key) return '';
    // https:// → wss://, http:// → ws:// (개발용 http 서버 포함)
    return base.replace(/^http/i, 'ws') + '/realtime/v1/websocket?apikey=' +
      encodeURIComponent(cfg.supa.key) + '&vsn=1.0.0';
  }
  function rtAvailable() { return !!(root.WebSocket && syncConfigured() && rtUrl()); }
  function rtConnected() { return rt.state === 'joined'; }
  function currentPollMs() { return rt.state === 'joined' ? POLL_REALTIME_MS : POLL_MS; }

  function rtSetState(state) {
    var was = rt.state;
    rt.state = state;
    if (was !== state) restPollTimer();
    if (state === 'joined' && was !== 'joined') { flushOutbox(); setTimeout(function () { pushRetryRun(true); }, 1500); } // v1.8.24: 붙었으면 대기열도 보낸다 · v1.9.47: 못 보낸 알림도
    return rt.state;
  }

  function rtSendMsg(msg) {
    var sock = rt.sock;
    if (!sock) return false;
    if (sock.readyState && sock.readyState !== 1) return false; // 1 = OPEN
    try { sock.send(JSON.stringify(msg)); return true; } catch (e) { return false; }
  }

  /* 채널 입장(Phoenix phx_join). 서버가 phx_reply(ok)를 주면 그때 '연결됨'이다.
     v1.8.32: 같은 소켓에서 입장을 두 번 보내면 같은 방을 중복 구독하게 되므로,
     응답을 기다리는 동안(joinPending)에는 다시 보내지 않는다. */
  function rtJoin() {
    if (!rt.sock) return false;
    if (rt.joinPending) return false;      // 이미 입장을 보냈다(중복 구독 방지)
    if (rt.state === 'joined') return false; // 이미 붙어 있다
    rt.joinPending = true;
    rt.ref = rt.ref + 1;
    var ref = String(rt.ref);
    rt.joinRef = ref;
    rtSendMsg({
      topic: rtTopic(),
      event: 'phx_join',
      payload: {
        config: {
          broadcast: { self: false, ack: false },  // 내가 보낸 신호는 나에게 돌아오지 않게
          // v1.8.24: 접속 중 표시(Phoenix Presence)를 쓰려면 입장 때 켠다.
          presence: { enabled: true },
          private: false
        }
      },
      ref: ref,
      join_ref: ref
    });
    rtBeatStart();
    return true;
  }

  function rtBeatStart() {
    rtBeatStop();
    rt.hb = setInterval(function () { rtHeartbeat(); }, RT_HEARTBEAT_MS);
    return rt.hb;
  }
  function rtBeatStop() {
    if (rt.hb) { clearInterval(rt.hb); rt.hb = 0; }
  }
  function rtHeartbeat() {
    rt.ref = rt.ref + 1;
    return rtSendMsg({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(rt.ref), join_ref: null });
  }

  /* 연결 시작. 브라우저에 WebSocket이 없거나 설정이 없으면 아무 것도 하지 않는다. */
  function rtStart() {
    if (!rtAvailable()) { rtStop(); return false; }
    if (rt.sock && (rt.state === 'connecting' || rt.state === 'joined')) return false;
    rtStopSocket();
    if (rt.retryTimer) { clearTimeout(rt.retryTimer); rt.retryTimer = 0; }
    var sock = null;
    try { sock = new root.WebSocket(rtUrl()); } catch (e) { rt.lastError = 'websocket'; rtScheduleRetry(); return false; }
    rt.sock = sock;
    rt.chan = rtChannelName();
    rt.joinPending = false;   // v1.8.32: 새 소켓이므로 입장 대기 표시를 새로 시작한다
    rtSetState('connecting');
    sock.onopen = function () { if (rt.sock === sock) rtJoin(); };
    sock.onmessage = function (ev) { if (rt.sock === sock) rtOnRaw(ev && ev.data); };
    sock.onerror = function () { rt.lastError = 'error'; };
    sock.onclose = function () {
      if (rt.sock !== sock) return; // 이미 새 연결로 바뀐 뒤 늦게 온 close
      rt.sock = null;
      rtBeatStop();
      rt.joinRef = '';
      rtSetState('off');
      rtScheduleRetry();
    };
    return true;
  }

  function rtStopSocket() {
    rtBeatStop();
    var sock = rt.sock;
    rt.sock = null;
    rt.joinRef = '';
    rt.joinPending = false;   // v1.8.32
    rtPresenceClear();
    if (sock && sock.close) { try { sock.close(); } catch (e) { /* 이미 닫힘 */ } }
    return true;
  }

  /* 모두 끊기(설정을 끄거나 방을 바꿀 때) */
  function rtStop() {
    rtUntrackPresence(); // v1.8.24: 끊기 전에 '접속 중'을 내린다
    rtStopSocket();
    if (rt.retryTimer) { clearTimeout(rt.retryTimer); rt.retryTimer = 0; }
    rt.retry = 0;
    rtSetState('off');
    rtPresenceClear();
    rtTypingClear();
    rtHidePeerTyping();
    rt.typing.on = false;
    return true;
  }

  /* 붙지 못했거나 끊겼을 때: 3초 → 6초 → … → 30초 간격으로 다시 시도한다.
     화면이 가려져 있으면 붙지 않고, 화면으로 돌아올 때 다시 붙는다. */
  function rtScheduleRetry() {
    if (rt.retryTimer) return false;
    if (!rtAvailable()) return false;
    rt.retry = Math.min(rt.retry + 1, 8);
    var wait = Math.min(RT_RETRY_MIN * Math.pow(2, rt.retry - 1), RT_RETRY_MAX);
    rt.retryTimer = setTimeout(function () {
      rt.retryTimer = 0;
      if (!documentIsVisible()) return; // 화면이 돌아올 때 다시 붙는다
      rtStart();
    }, wait);
    return true;
  }

  /* 서버가 보낸 메시지 한 줄 → 신호 처리. 테스트에서도 같은 함수를 쓴다. */
  function rtOnRaw(raw) {
    if (typeof raw !== 'string') return false; // 2.0.0 바이너리 프레임은 쓰지 않는다
    var msg = null;
    try { msg = JSON.parse(raw); } catch (e) { return false; }
    return rtOnMessage(msg);
  }

  function rtOnMessage(msg) {
    if (!msg || typeof msg !== 'object') return false;
    var ev = String(msg.event || '');
    if (ev === 'phx_reply' && rt.joinRef && String(msg.ref) === rt.joinRef) {
      var status = (msg.payload && msg.payload.status) || '';
      rt.joinPending = false;   // v1.8.32: 입장 응답이 왔다
      if (status === 'ok') {
        rt.retry = 0;
        rt.lastError = '';
        rtSetState('joined');
        rtTrackPresence(); // v1.8.24: '접속 중' 표시를 위해 내 상태를 올린다
        rtAnnounceRead();  // v1.8.37: 새로 붙으면 지금까지 읽은 위치를 한 번 알린다
        rtFlushQueue();    // v1.8.56: 끊긴 동안 보내려던 신호를 지금 보낸다
        return true;
      }
      rt.lastError = 'join ' + status;
      rtDrop();
      return true;
    }
    if (ev === 'phx_error' || ev === 'phx_close') { rtDrop(); return true; }
    if (ev === 'broadcast') return rtOnBroadcast(msg.payload);
    // v1.8.24: Presence — 서버가 보내는 전체 상태·변경분
    if (ev === 'presence_state') return rtOnPresenceState(msg.payload);
    if (ev === 'presence_diff') return rtOnPresenceDiff(msg.payload);
    return false;
  }

  /* v1.8.37: 채널에 새로 붙었을 때 — 쪽지 화면을 보고 있으면 '여기까지 읽었다'를 한 번 알린다.
     끊긴 동안 놓친 읽음 신호 때문에 상대 화면에 '1'이 남아 있는 것을 정리한다.
     새 쪽지가 있으면 markChatReadIfVisible이 그 값을 이미 보냈으므로 또 보내지 않는다. */
  function rtAnnounceRead() {
    if (ui.tab !== 'notes' || !chatOnScreen()) return false;
    if (markChatReadIfVisible()) return true;
    var at = C.chatReadAt(board, cfg.user);
    if (!(at > 0)) return false;
    return rtSendRead(at);
  }

  /* 채널이 닫히거나 입장이 거절됐을 때: 조용히 끊고 재연결을 예약한다. */
  function rtDrop() {
    rtBeatStop();
    var sock = rt.sock;
    rt.sock = null;
    rt.joinRef = '';
    rt.joinPending = false;   // v1.8.32
    rtPresenceClear(); // v1.8.24: 끊겼으면 '접속 중'도 지운다
    if (sock && sock.close) { try { sock.close(); } catch (e) { /* 이미 닫힘 */ } }
    rtSetState('off');
    rtScheduleRetry();
    return true;
  }

  /* ================= 상대방 접속 중 표시 — Phoenix Presence (v1.8.24) =================
     같은 채널(realtime:room:<해시>)에서 Presence를 쓴다.
       · 입장(phx_reply ok)하면 내 이름을 track → 서버가 presence_state/presence_diff를 보낸다.
       · 상태는 { 키: { metas: [{ user, at, phx_ref }] } } 모양이다(키는 서버가 정한다).
       · 상대(내 이름이 아닌 모고도리/도리)가 있으면 쪽지 헤더에 초록 점과 '도리 님 접속 중'.
       · 연결이 아닐 때·로컬 모드일 때는 숨긴다(새로 그릴 때마다 renderPresence가 판단).
       · 서버는 presence 메시지를 30초에 5번까지 받는다 → 입장 때 한 번, 화면을 떠날 때 한 번만 쓴다. */
  function rtPresenceMetas(state) {
    var out = [];
    if (!state || typeof state !== 'object') return out;
    Object.keys(state).forEach(function (key) {
      var v = state[key];
      var metas = (v && Array.isArray(v.metas)) ? v.metas : (Array.isArray(v) ? v : []);
      for (var i = 0; i < metas.length; i++) {
        var m = metas[i];
        if (!m || typeof m !== 'object') continue;
        out.push({
          key: String(key),
          user: String(m.user || ''),
          at: Number(m.at) || 0,
          ref: String(m.phx_ref || m.presence_ref || ''),
          ver: C.normVersion(m.ver) // v1.8.34: 상대가 켜 둔 앱 버전
        });
      }
    });
    return out;
  }

  function rtOnPresenceState(payload) {
    var map = {};
    if (payload && typeof payload === 'object') {
      Object.keys(payload).forEach(function (key) {
        var v = payload[key];
        var metas = (v && Array.isArray(v.metas)) ? v.metas : (Array.isArray(v) ? v : []);
        map[key] = metas.filter(function (m) { return m && typeof m === 'object'; });
      });
    }
    rt.presence.map = map;
    rtPresenceChanged();
    return true;
  }

  function presenceRefOf(m) { return String((m && (m.phx_ref || m.presence_ref)) || ''); }

  function rtOnPresenceDiff(payload) {
    var joins = rtPresenceMetas(payload && payload.joins);
    var leaves = rtPresenceMetas(payload && payload.leaves);
    var map = rt.presence.map || {};
    // 떠난 기기를 먼저 지운다(같은 키에 다른 기기가 남아 있을 수 있다).
    leaves.forEach(function (l) {
      var list = map[l.key];
      if (!list) return;
      map[l.key] = list.filter(function (m) { return presenceRefOf(m) !== l.ref; });
      if (!map[l.key].length) delete map[l.key];
    });
    joins.forEach(function (j) {
      var list = map[j.key] || [];
      for (var i = 0; i < list.length; i++) if (presenceRefOf(list[i]) === j.ref) return;
      list.push({ user: j.user, at: j.at, phx_ref: j.ref, ver: j.ver }); // v1.8.34: 버전도 함께
      map[j.key] = list;
    });
    rt.presence.map = map;
    rtPresenceChanged();
    return true;
  }

  /* 나와 다른 사람의 기기가 하나라도 붙어 있는지 */
  function rtPeerOnline() {
    var other = OTHER[cfg.user] || '';
    if (!other) return false;
    var map = rt.presence.map || {};
    return Object.keys(map).some(function (k) {
      var metas = map[k] || [];
      for (var i = 0; i < metas.length; i++) {
        if (String(metas[i].user || '') === other) return true;
      }
      return false;
    });
  }

  /* v1.8.34: 지금 접속 중인 상대가 알려 온 앱 버전(presence track의 ver). 없으면 ''. */
  function rtPresenceVersion(user) {
    var who = String(user || '');
    if (!who) return '';
    var map = rt.presence.map || {};
    var best = '', bestAt = -1;
    Object.keys(map).forEach(function (k) {
      var metas = map[k] || [];
      for (var i = 0; i < metas.length; i++) {
        var m = metas[i];
        if (String(m.user || '') !== who) continue;
        var v = C.normVersion(m.ver);
        if (!v) continue;
        var at = Number(m.at) || 0;
        if (at > bestAt) { best = v; bestAt = at; }
      }
    });
    return best;
  }

  function rtPresenceChanged() {
    var on = rt.state === 'joined' && rtPeerOnline();
    rt.presence.on = on;
    renderPresence();
    // v1.8.34: 상대가 붙거나 떠나면 설정 탭의 '상대 버전'도 바로 맞춘다.
    renderSettingsVersions();
    return on;
  }

  /* 쪽지 헤더의 '도리 님 접속 중' — 연결 중이고 상대가 있을 때만 보인다. */
  function renderPresence() {
    var el = $id('notePresence'), txt = $id('notePresenceText');
    if (!el) return false;
    var other = OTHER[cfg.user] || '';
    var on = !!rt.presence.on && rt.state === 'joined' && !!other;
    el.hidden = !on;
    el.setAttribute('data-on', on ? '1' : '0');
    if (txt) txt.textContent = on ? other + ' 님 접속 중' : '';
    return on;
  }

  function rtPresenceClear() {
    rt.presence.map = {};
    rt.presence.on = false;
    rt.presence.tracked = false;
    rt.presence.user = '';
    renderPresence();
    renderSettingsVersions(); // v1.8.34: 접속이 끊기면 저장된 마지막 버전으로 돌아간다
    return true;
  }

  /* 내가 접속 중이라고 알린다(presence track). */
  function rtTrackPresence() {
    if (rt.state !== 'joined') return false;
    rt.ref = rt.ref + 1;
    var ok = rtSendMsg({
      topic: rtTopic(),
      event: 'presence',
      payload: { type: 'presence', event: 'track', payload: { user: cfg.user, at: Date.now(), ver: APP_VERSION } },
      ref: String(rt.ref),
      join_ref: rt.joinRef
    });
    if (ok) { rt.presence.tracked = true; rt.presence.user = cfg.user; }
    return ok;
  }

  /* 화면을 떠날 때 '접속 중'을 내린다(untrack). 서버는 응답을 보내지 않는다. */
  function rtUntrackPresence() {
    if (rt.state !== 'joined' || !rt.presence.tracked) return false;
    rt.presence.tracked = false;
    rt.ref = rt.ref + 1;
    var ok = rtSendMsg({
      topic: rtTopic(),
      event: 'presence',
      payload: { type: 'presence', event: 'untrack' },
      ref: String(rt.ref),
      join_ref: rt.joinRef
    });
    rtPresenceClear();
    return ok;
  }

  /* 신호 보내기(브로드캐스트). 연결돼 있지 않으면 조용히 false. */
  function rtBroadcast(name, payload) {
    if (rt.state !== 'joined') { rtQueuePush(name, payload); return false; } // v1.8.56: 다시 붙으면 보낸다
    rt.ref = rt.ref + 1;
    var ok = rtSendMsg({
      topic: rtTopic(),
      event: 'broadcast',
      payload: { type: 'broadcast', event: String(name), payload: payload || {} },
      ref: String(rt.ref),
      join_ref: rt.joinRef
    });
    if (!ok) rtQueuePush(name, payload); // 소켓이 이미 닫혔다 — 다시 붙은 뒤 보낸다
    return ok;
  }
  /* 보드가 바뀌었다는 신호(내용 없음). v1.8.32: 무엇이 바뀌었는지 힌트를 함께 실을 수 있다. */
  function rtSendSync(hint) {
    var payload = { user: cfg.user, at: Date.now() };
    if (hint && typeof hint === 'object') {
      Object.keys(hint).forEach(function (k) { payload[k] = hint[k]; });
    }
    return rtBroadcast('sync', payload);
  }

  /* v1.8.37: '여기까지 읽었다' 신호 — 상대 화면의 내 쪽지 '1'을 그 자리에서 지운다.
     값은 내가 마지막으로 읽은 쪽지의 작성 시각(chatRead)이고, 보드 내용은 싣지 않는다. */
  function rtSendRead(ts) {
    var at = Math.floor(Number(ts) || 0);
    if (!(at > 0)) return false;
    return rtBroadcast('read', { user: cfg.user, at: at });
  }

  /* ---- 쪽지·반응을 DB 왕복 없이 바로 보내기 (v1.8.29) ----
     예전에는 쪽지를 보내면 서버 저장(syncNow)이 끝난 뒤에야 '보드가 바뀌었다'는 신호만 갔고,
     받는 쪽은 그 신호로 서버에서 다시 내려받아(왕복 두 번) 1초 넘게 기다렸습니다.
     이제 보낸 쪽지·반응 자체를 broadcast로 바로 띄우고, DB 저장은 뒤에서 그대로 돕니다. */
  function noteHasPendingPhoto(item) {
    /* v1.8.33: blob:(내 화면 표시용 임시 주소)도 아직 Storage·data:로 바뀌지 않은 사진이다.
       이런 쪽지는 절대 broadcast로 내보내지 않는다(보드에는 들어가지 않지만 안전판). */
    if (!item) return false;
    if (isBlobUrl(item.photo)) return true;
    if (Array.isArray(item.photos) && item.photos.some(isBlobUrl)) return true;
    return C.notePhotos(item).some(function (src) { return photoUploadable(src); });
  }
  /* 쪽지 한 건을 상대 폰으로 바로 보낸다. 아직 data: 사진이면 Storage에 올린 뒤에 보낸다.
     v1.8.32: sentAt(보낸 시각)·clickAt(버튼 누른 시각)을 함께 실어, 받는 폰이
     수신 지연(C)을 잴 수 있게 한다(두 폰 시계 오차 포함). */
  function rtSendNote(item) {
    if (!item || !item.id) return false;
    if (noteHasPendingPhoto(item)) return false;
    var rec = perfFind(item.id);
    var out = rtBroadcast('note', {
      user: cfg.user, item: item, sentAt: Date.now(),
      clickAt: rec ? rec.wall0 : 0,
      /* v1.8.41: 내가 어디까지 읽었는지도 함께 싣는다 — 받는 쪽은 이 쪽지를 받는 것만으로
         내 앞선 쪽지들이 읽힌 것을 안다(읽음 브로드캐스트를 놓쳐도). */
      readAt: C.chatReadAt(board, cfg.user)
    });
    if (out) perfMark(item.id, 'B'); // B: 버튼 → 브로드캐스트 호출
    return out;
  }

  function rtOnBroadcast(payload) {
    if (!payload || typeof payload !== 'object') return false;
    var name = String(payload.event || '');
    var data = (payload.payload && typeof payload.payload === 'object') ? payload.payload : {};
    // v1.8.23: 'board_updated'도 같은 뜻으로 받아 준다(이름이 바뀌어도 서로 맞춰지게)
    if (name === 'sync' || name === 'board_updated') return rtOnPeerSync(data);
    if (name === 'typing') return rtOnPeerTyping(data);
    // v1.8.29: 받은 쪽지·반응은 서버에서 다시 받지 않고 바로 화면에 붙인다.
    if (name === 'note') return rtOnPeerNote(data);
    // v1.8.46: 사진 쪽지의 미리보기(진짜 쪽지가 오기 전 화면 전용) — 와 그 취소
    if (name === 'note_preview') return rtOnPeerNotePreview(data);
    if (name === 'note_preview_drop') return rtOnPeerPreviewDrop(data);
    if (name === 'react') return rtOnPeerReact(data);
    // v1.8.37: 상대가 읽었다 — 내 쪽지의 '1'만 바로 지운다.
    if (name === 'read') return rtOnPeerRead(data);
    // v1.8.79: 상대가 채팅 표에 올렸다 — 바뀐 채팅만 받는다
    if (name === 'chat') return rtOnPeerChat(data);
    // v1.9.1: 상대가 오늘의 질문에 답했다(또는 하트) — 바뀐 답만 받는다
    if (name === 'qa') return rtOnPeerQa(data);
    if (name === 'game') return rtOnPeerGame(data); // v1.9.4: 미니게임 점수
    return false;
  }

  /* 상대가 저장했다 → 5초 폴링을 기다리지 않고 지금 서버에서 받아 맞춘다. */
  function rtOnPeerSync(data) {
    if (String((data && data.user) || '') === cfg.user) return false; // 내 기기가 보낸 신호
    if (!syncConfigured()) return false;
    if (data && data.ver && data.user) { var vm = {}; vm[String(data.user)] = data.ver; adoptPeerVersions(vm); } // v1.8.74
    // v1.8.32: 쪽지·반응만 바뀐 저장이고 그 쪽지를 broadcast로 이미 받았다면 전체 재조회를 건너뛴다
    if (peerSyncCovered(data)) return false;
    syncNow({ silent: true, force: true });
    return true;
  }

  /* v1.8.32: 받은 '바뀌었어' 신호가 이미 화면에 반영된 쪽지·반응뿐인지 판단한다.
     - 힌트가 있고, 바뀐 구간이 쪽지 하나뿐이고(또는 v1.8.37: 읽음 시각만 바뀌었고),
     - 쪽지 개수와 마지막 updatedAt이 상대가 올린 것과 같으면(지움·누락이 없으면)
       서버에서 600KB대 보드를 다시 내려받을 이유가 없다.
     지운 쪽지·놓친 쪽지·할 일·데이트·기념일 변경은 이 조건을 못 넘어서 그대로 전체 동기화된다. */
  function peerSyncCovered(data) {
    if (!data || typeof data !== 'object') return false;
    var changed = data.changed;
    /* v1.8.37: 읽음 시각만 바뀐 저장(readOnly)이고 내 쪽지에 지울 '1'이 남아 있지 않으면
       받을 것이 없다 — 읽음 신호는 이미 WebSocket으로 받았다. */
    if (data.readOnly === true) {
      if (hasUnreadMine()) return false;
    } else {
      if (!Array.isArray(changed) || !changed.length) return false;
      // v1.8.72: 쪽지 말고 바뀐 구간(할 일·데이트·기념일)은 실려 온 항목으로 맞춰 본다.
      var others = changed.filter(function (k) { return k !== 'notes' && k !== 'notice'; });
      // v1.8.73: 공지는 신호에 실린 값으로 맞춘다(없으면 예전처럼 전체 동기화).
      if (changed.indexOf('notice') >= 0 && !applyPeerNotice(data)) { peerItems.fallback += 1; return false; }
      if (others.length) {
        if (!applyPeerItems(data, others)) { peerItems.fallback += 1; return false; }
      }
    }
    var at = Number(data.notesAt) || 0;
    var n = Number(data.noteCount);
    /* v1.8.72: 쪽지가 바뀌지 않은 저장(할 일·데이트·기념일만)은 쪽지가 하나도 없어도(at = 0)
       개수·시각만 같으면 된다. 쪽지가 바뀐 저장·읽음 저장은 예전처럼 at이 있어야 한다. */
    var notesTouched = data.readOnly === true || (Array.isArray(changed) && changed.indexOf('notes') >= 0);
    if ((notesTouched && !at) || !isFinite(n) || n < 0) return false;
    var mine = boardSigs(board);
    if (mine.noteCount !== n) return false;
    if (mine.notesAt < at) return false;
    // 신호에 실린 서버 시각을 기억해 두면 다음 가벼운 확인이 '바뀐 것 없음'으로 끝난다.
    var stamp = data.stamp;
    if (stamp) {
      sync.lastRemoteAt = stampKey(stamp);
      sync.lastRemoteRoom = roomCode();
    }
    if (data.items) peerItems.covered += 1; // v1.8.72: 항목만으로 맞춰 내려받기를 건너뜀
    return true;
  }

  /* ---- 상대가 바로 보낸 쪽지·반응 (v1.8.29) ---- */
  /* v1.8.32: 쪽지 한 건만 보드에 넣거나 바꿉니다.
     예전 boardWithNote는 normalizeBoard로 보드 전체(네 구간)를 다시 정규화했는데,
     이미 C.safeNote·C.nextReactions를 지난 정규화된 항목 하나만 갈아 끼우면 됩니다.
     (넣는 항목의 id·모양은 이미 검증됐고, 다른 구간·읽음 시각은 그대로 둔다) */
  function upsertNoteLocal(item) {
    if (!item || !item.id) return null;
    var list = (board.notes || []).slice();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && String(list[i].id) === String(item.id)) {
        list[i] = item;
        board.notes = list;
        return item;
      }
    }
    list.push(item);
    board.notes = list;
    return item;
  }

  /* 상대가 보낸 쪽지 한 건을 지금 화면에 붙인다(0.1~0.3초).
     - 내가 보낸 신호는 무시하고(다른 기기 포함), C.safeNote를 통과한 것만 받는다.
     - 같은 id가 이미 있으면 updatedAt이 더 새로운 것만 반영해 중복을 막는다.
     - 폰에는 저장(saveData)하지만 서버로 다시 올리지는 않는다(보낸 쪽이 이미 올리는 중). */
  function rtOnPeerNote(data) {
    if (!data || typeof data !== 'object') return false;
    if (String(data.user || '') === cfg.user) return false;
    var item = C.safeNote(data.item);
    if (!item) return false;
    var existing = findItem('notes', item.id);
    var dead = existing ? C.deletedWins('notes', existing, item) : null; // v1.9.48: 지운 채팅은 되살아나지 않는다
    if (dead && existing.deleted) return false;
    if (dead) item = C.safeNote(dead) || dead;
    else if (existing && !(Number(item.updatedAt) > Number(existing.updatedAt))) return false;
    var atEnd = chatAtEnd();
    // v1.8.46: 먼저 받은 미리보기가 있으면 그 말풍선을 이 진짜 쪽지로 그 자리에서 바꾼다.
    var preview = takePeerPreview(item.id);
    var perfRecv = perfRecvStart(data); // v1.8.32: C(수신 시각) — 상대가 실어 보낸 sentAt과 비교
    rtHidePeerTyping(); // 새 쪽지가 왔으니 '...' 말풍선은 지운다
    upsertNoteLocal(item);
    if (!existing) coupleReact('chat', String(data.user || '')); // v1.9.6: 상대 캐릭터가 손 흔들기
    saveDataSoon();  // v1.8.32: 저장은 화면을 그린 다음 차례로(647KB 문자열화가 표시를 막지 않게)
    /* v1.8.41: 상대가 이 쪽지를 써서 보냈다 = 적어도 이 쪽지를 쓰기 전까지는 채팅을 읽고 보낸 것이다.
       상대 폰이 예전 버전이라 'read' 브로드캐스트(readAt)가 오지 않아도, 새 쪽지 하나만 도착하면
       앞선 내 쪽지들을 바로 'read'(채운 원 2개)로 바꾼다(말풍선은 그대로, 시간 줄만 교체). */
    var peer = String(data.user || '');
    var knownPeer = (peer === '모고도리' || peer === '도리'); // 모르는 이름은 읽음 시각을 건드리지 않는다
    var peerReadTs = Math.max(Math.floor(Number(data.readAt) || 0), Math.floor(Number(item.createdAt) || 0));
    var prevPeerRead = knownPeer ? C.chatReadAt(board, peer) : 0;
    if (knownPeer && peerReadTs > prevPeerRead) {
      board.chatRead = C.nextChatRead(board.chatRead, peer, peerReadTs);
      paintReadNotes(prevPeerRead, peerReadTs);
    }
    markChatReadIfVisible({ defer: true }); // 보고 있는 중이면 바로 읽음으로(상대 쪽지의 '1'이 빨리 사라짐)
    /* v1.8.32: 네 탭 전체를 다시 그리지 않고, 이 쪽지의 말풍선 1개만 붙이거나 바꿉니다.
       조건이 안 맞으면 예전처럼 renderNotes로 돌아갑니다(정확성 우선).
       위쪽에서 지난 글을 보고 있었거나 이미 있던 쪽지가 바뀐 것이면 대화 위치를 지킨다. */
    chatKeepScroll = !!existing || !atEnd;
    try {
      var painted = (existing || preview) ? paintNoteNode(item) : appendNoteNode(item);
      if (!painted) renderNotes();
    } finally { chatKeepScroll = false; }
    if (preview && atEnd) scrollChatToEnd(); // 미리보기 자리에서 커진 말풍선도 끝까지 보이게
    if (!atEnd && !existing) showNewBelow(item); // v1.8.73: 위를 보고 있었으면 '새 메시지' 띠
    renderBadges();
    renderSummary();
    if (ui.galleryOpen) renderGallery();
    perfRecvShown(perfRecv); // v1.8.32: D(수신 → 화면 표시)
    return true;
  }

  /* 상대가 누른 이모지 반응을 그 쪽지에 바로 붙인다.
     - 반응은 사용자별로 합쳐(mergeReactions) 두 사람 반응이 함께 남게 한다.
     - 쪽지의 updatedAt이 더 새로운 반응만 받는다(늦게 도착한 옛 반응 방지). */
  function rtOnPeerReact(data) {
    if (!data || typeof data !== 'object') return false;
    if (String(data.user || '') === cfg.user) return false;
    var id = String(data.id || '');
    if (!id) return false;
    var it = findItem('notes', id);
    if (!it || it.deleted) return false; // v1.9.48: 지운 채팅에 늦게 온 반응은 버린다
    var updated = Number(data.updatedAt) || 0;
    if (!(updated > Number(it.updatedAt))) return false;
    var rx = C.mergeReactions(it.reactions, data.reactions);
    if (!C.hasReactions(rx)) return false;
    var next = {};
    Object.keys(it).forEach(function (k) { next[k] = it[k]; });
    next.reactions = rx;
    next.updatedAt = updated;
    var perfRecv = perfRecvStart(data); // v1.8.32: C(수신 시각)
    upsertNoteLocal(next);
    saveDataSoon();
    /* v1.8.32: 그 쪽지의 반응 칸만 다시 그린다(목록·네 탭 다시 그리기 없음).
       반응만 바뀌었으므로 대화 위치는 그대로 둔다. */
    if (!paintNoteReactions(next)) renderNotes();
    var peerRx = C.reactionOf(next, String(data.user || ''));
    if (peerRx && peerRx !== C.reactionOf(it, String(data.user || ''))) popReactChip(id, peerRx); // v1.8.85
    if (ui.reactOpen === id) afterPickerRender(id);
    renderBadges();
    perfRecvShown(perfRecv); // v1.8.32: D(수신 → 화면 표시)
    return true;
  }

  /* ---- 상대가 읽었다 (v1.8.37) ---- */
  /* 내 쪽지 중 상대가 아직 안 읽은 것('1' 배지)이 하나라도 있는지 */
  function hasUnreadMine() {
    var other = OTHER[cfg.user] || '';
    var list = board.notes || [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || it.deleted || it.author !== cfg.user) continue;
      if (C.unreadBy(board.chatRead, other, it.createdAt)) return true;
    }
    return false;
  }

  /* 방금 읽힘으로 바뀐 내 말풍선들의 시간 줄(1 배지·시각)만 다시 그린다.
     - 전체 목록(renderNotes)·네 탭(renderAll)은 건드리지 않는다(v1.8.32 성능 유지).
     - prev보다 뒤·at 이하인 내 쪽지 = 이번에 '1'이 지워지는 쪽지뿐이다. */
  function paintReadNotes(prev, at) {
    var list = (board.notes || []).slice();
    var n = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || it.deleted || it.author !== cfg.user) continue;
      var t = Number(it.createdAt) || 0;
      if (t > at) continue;
      if (t <= prev) continue; // 이미 읽힘으로 보이던 쪽지는 그대로
      if (paintNoteMeta(it.id)) n++;
    }
    return n;
  }

  /* 상대가 보낸 '읽었다' 신호 → 내 쪽지의 '1'을 즉시 지운다.
     - 같은 이름·모르는 이름의 신호는 무시하고, 옛 값(이미 더 멀리 읽음)은 후퇴시키지 않는다.
     - 받은 값을 폰에도 남기고, 다음 동기화 때 서버 값과 큰 쪽으로 합쳐진다. */
  function rtOnPeerRead(data) {
    if (!data || typeof data !== 'object') return false;
    var who = String(data.user || '');
    if (who !== '모고도리' && who !== '도리') return false; // 아는 사용자만
    if (who === cfg.user) return false;                    // 내 신호(다른 기기)는 무시
    var at = Math.floor(Number(data.at) || 0);
    if (!(at > 0)) return false;
    var prev = C.chatReadAt(board, who);
    if (!(at > prev)) return false; // 옛 값 — 뒤로 되돌리지 않는다
    board.chatRead = C.nextChatRead(board.chatRead, who, at);
    saveDataSoon();
    paintReadNotes(prev, at);
    renderBadges();
    return true;
  }

  /* ---- 상대방 '입력 중(...)' ---- */
  function peerNoteCount() {
    return visible(board.notes).filter(function (it) { return it.author !== cfg.user; }).length;
  }

  function typingNode(who) {
    var label = who + ' 님이 입력 중';
    return h('div', { className: 'msg theirs typing', attrs: { 'data-typing': '1' } }, [
      avatarBtn(who, 'msg-av'), // v1.9.40
      h('div', { className: 'msg-who', text: who }),
      h('div', { className: 'msg-row' }, [
        h('div', { className: 'bubble typing-bubble', attrs: { role: 'status', 'aria-label': label } }, [
          h('span', { className: 'tdot', text: '•' }),
          h('span', { className: 'tdot', text: '•' }),
          h('span', { className: 'tdot', text: '•' })
        ])
      ])
    ]);
  }

  function typingNodeNow() {
    var box = $id('noteList');
    if (!box || !box.querySelector) return null;
    // 접히며 사라지는 중인 것(data-leaving)은 빼고
    var ns = box.querySelectorAll ? box.querySelectorAll('.msg.typing') : [];
    for (var i = 0; i < ns.length; i++) if (!ns[i].getAttribute('data-leaving')) return ns[i];
    return null;
  }

  /* v1.9.10: '입력 중' 말풍선이 생기고 없어질 때 대화가 61px씩 툭 튀거나(아이폰은 튕기며 떨림)
     다시 그릴 때마다 깜빡이던 것을 없앤다.
       · 생길 때: 높이 0 → 제 높이로 0.2초 동안 자라고, 끝을 보고 있었으면 그동안 매 프레임 끝에 붙여 둔다.
       · 없어질 때('입력 그침'·시간 끝): 0.2초 동안 접히며 사라진다. 진짜 쪽지가 오면 그 자리에서 바로 바꾼다.
       · 목록을 통째로 다시 그려도(동기화 등) 이미 떠 있던 말풍선은 움직임 없이 그대로 붙인다. */
  var TYPING_ANIM_MS = 200;
  var typingPin = { until: 0, raf: 0 };
  function typingPinEnd(ms) {
    typingPin.until = Date.now() + ms;
    var raf = root.requestAnimationFrame;
    if (typingPin.raf || typeof raf !== 'function') return;
    var step = function () {
      typingPin.raf = 0;
      scrollChatToEnd();
      if (Date.now() < typingPin.until) typingPin.raf = raf(step);
    };
    typingPin.raf = raf(step);
  }
  function typingGrow(node, pin) {
    if (!node || !node.style || !motionOK() || typeof node.offsetHeight !== 'number') return false;
    var h = node.offsetHeight;
    if (!(h > 0)) return false;
    node.classList.add('ty-anim');
    node.style.height = '0px'; node.style.marginTop = '-8px'; node.style.opacity = '0';
    void node.offsetHeight; // 시작 모습을 먼저 확정
    node.style.height = h + 'px'; node.style.marginTop = ''; node.style.opacity = '';
    setTimeout(function () { node.classList.remove('ty-anim'); node.style.height = ''; }, TYPING_ANIM_MS + 40);
    if (pin) typingPinEnd(TYPING_ANIM_MS + 60);
    return true;
  }
  function typingShrink(node) {
    if (!node || !node.parentNode) return false;
    if (!node.style || !motionOK() || typeof node.offsetHeight !== 'number' || !(node.offsetHeight > 0)) {
      node.parentNode.removeChild(node);
      return true;
    }
    node.setAttribute('data-leaving', '1');
    node.style.height = node.offsetHeight + 'px';
    node.classList.add('ty-anim');
    void node.offsetHeight;
    node.style.height = '0px'; node.style.marginTop = '-8px'; node.style.opacity = '0';
    setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, TYPING_ANIM_MS + 40);
    return true;
  }

  /* 지금 상태에 맞춰 목록 맨 끝(날짜·말풍선 흐름의 끝)에 입력중 말풍선을 붙이거나 지운다.
     renderNotes가 목록을 비우므로 그릴 때마다 맨 끝에서 다시 부른다. */
  function renderTypingBubble() {
    var box = $id('noteList');
    if (!box) return false;
    // 그 사이 상대의 새 쪽지가 도착했으면(상대 쪽지 수가 늘었으면) 말풍선은 지운다.
    if (rt.peer.on && peerNoteCount() !== rt.peer.notes) rtHidePeerTyping();
    var node = typingNodeNow();
    if (!rt.peer.on) {
      if (node && node.parentNode) node.parentNode.removeChild(node);
      return false;
    }
    if (node) { // 이미 떠 있으면 이름만 맞춘다(깜빡임 없음)
      var who = node.querySelector ? node.querySelector('.msg-who') : null;
      if (who && who.textContent !== rt.peer.user) who.textContent = rt.peer.user;
      return false;
    }
    var fresh = !rt.peer.drawn;
    var node2 = typingNode(rt.peer.user || OTHER[cfg.user] || '');
    if (!fresh) node2.classList.add('no-anim'); // 이미 떠 있던 말풍선을 다시 붙이는 것 — 깜빡이지 않게
    box.appendChild(node2);
    rt.peer.drawn = true;
    return fresh ? node2 : false;
  }

  function rtShowPeerTyping(who) {
    var name = String(who || '');
    if (!name || name === cfg.user) return false;
    var atEnd = chatAtEnd();
    rt.peer.user = name;
    rt.peer.on = true;
    rt.peer.notes = peerNoteCount();
    if (rt.peer.timer) clearTimeout(rt.peer.timer);
    rt.peer.timer = setTimeout(function () {
      rt.peer.timer = 0;
      rtHidePeerTyping(true);
    }, RT_TYPING_SHOW);
    var added = renderTypingBubble();
    if (added && atEnd) { typingGrow(added, true); scrollChatToEnd(); } // 맨 아래를 보고 있었으면 자라는 동안 따라 내려간다
    else if (added) typingGrow(added, false);
    return true;
  }

  /* soft: '입력 그침'·시간 끝 → 접히며 사라짐. 그 밖(진짜 쪽지 도착·연결 끊김) → 바로 지움(쪽지와 같은 프레임에 바뀜) */
  function rtHidePeerTyping(soft) {
    if (rt.peer.timer) { clearTimeout(rt.peer.timer); rt.peer.timer = 0; }
    var was = rt.peer.on;
    rt.peer.on = false;
    rt.peer.user = '';
    rt.peer.notes = 0;
    rt.peer.drawn = false;
    var box = $id('noteList');
    var nodes = box && box.querySelectorAll ? box.querySelectorAll('.msg.typing') : [];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (soft === true && !node.getAttribute('data-leaving')) typingShrink(node);
      else if (node.parentNode) node.parentNode.removeChild(node);
    }
    return was;
  }

  function rtOnPeerTyping(data) {
    var who = String((data && data.user) || '');
    if (who !== '모고도리' && who !== '도리') return false; // 아는 사용자만
    if (who === cfg.user) return false;                    // 내 신호(다른 기기)는 무시
    /* v1.8.37: 타이핑 신호에 함께 실린 읽음 시각도 반영한다(읽음 신호를 놓쳐도 여기서 지워진다). */
    if (data.readAt) rtOnPeerRead({ user: who, at: data.readAt });
    if (data.typing) {
      /* v1.8.41: 구버전(readAt 없음)이라도 상대가 채팅창에 입력 중이면 이미 채팅을 보고 있다.
         방금(1초 이내) 보낸 쪽지는 아직 못 봤을 수 있으니 그 앞까지만 읽음으로 올려
         앞선 내 쪽지가 '안 읽음'(빈 원 2개)으로 남지 않게 한다. */
      if (!data.readAt) rtOnPeerRead({ user: who, at: Math.max(0, Date.now() - 1000) });
      rtShowPeerTyping(who); return true;
    }
    // v1.9.10: 바로 지우지 않고 0.8초 뒤에 접는다(그사이 다시 '입력 중'이 오면 그대로 — 떴다 꺼졌다 반복 방지)
    if (rt.peer.on) {
      if (rt.peer.timer) clearTimeout(rt.peer.timer);
      rt.peer.timer = setTimeout(function () { rt.peer.timer = 0; rtHidePeerTyping(true); }, RT_TYPING_OFF_GRACE);
    }
    return true;
  }

  /* ---- 내가 보내는 '입력 중' ---- */
  function rtTypingClear() {
    if (rt.typing.timer) { clearTimeout(rt.typing.timer); rt.typing.timer = 0; }
  }

  function rtSendTyping(on) {
    on = !!on;
    var now = Date.now();
    if (on) {
      // 1.2초에 한 번만 보낸다(타이핑마다 보내면 통신이 낭비된다)
      if (rt.typing.on && now - rt.typing.last < RT_TYPING_THROTTLE) return false;
      rt.typing.on = true;
      rt.typing.last = now;
      /* v1.8.37: 답장을 치기 전에 이미 읽은 경우 — 읽음 시각도 함께 실어 보낸다.
         (보낼 값이 있을 때만 싣는다: 예전 앱·보드도 그대로 이해한다) */
      var payload = { user: cfg.user, typing: true };
      var at = C.chatReadAt(board, cfg.user);
      if (at) payload.readAt = at;
      return rtBroadcast('typing', payload);
    }
    var was = rt.typing.on;
    rt.typing.on = false;
    if (!was) return false;
    return rtBroadcast('typing', { user: cfg.user, typing: false });
  }

  /* 입력칸에 글자가 들어올 때: 보내고, 3초 동안 조용하면 '입력 그침'을 보낸다. */
  function rtNoteInput() {
    var el = $id('noteText');
    var text = el ? String(el.value || '') : '';
    rtTypingClear();
    if (!text.trim()) { rtSendTyping(false); return false; }
    rtSendTyping(true);
    rt.typing.timer = setTimeout(function () {
      rt.typing.timer = 0;
      rtSendTyping(false);
    }, RT_TYPING_IDLE);
    return true;
  }

  /* ================= 푸시 알림(Web Push) ================= */
  // VAPID 공개 키: 공개되어도 되는 값입니다. 개인 키는 Supabase Edge Function
  // 시크릿(VAPID_PRIVATE_KEY)에만 있고 이 저장소에는 없습니다.
  var VAPID_PUBLIC_KEY = 'BHe_sPg1LjIZeswkarhJZrX2O9rbcSLS2-d1QqRRXZpckzSF0pGkobdFrxb4zTYLFeJH-mZa_04B440sv4HV2UI';
  var push = { sub: null, state: 'unknown', busy: false, detail: '' };

  function urlBase64ToUint8Array(base64String) {
    var padding = new Array((4 - (base64String.length % 4)) % 4 + 1).join('=');
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var raw = root.atob(base64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  /* v1.8.3: 알림 준비 단계가 '알림을 준비하는 중…'에서 멈추지 않도록 모든 단계에 시간 제한을 둔다.
     (서비스 워커가 늦게 켜지거나 구독/저장 요청이 응답하지 않아도 화면이 잠기지 않게) */
  var SW_READY_TIMEOUT = 10000;
  var PUSH_STEP_TIMEOUT = 12000;
  /* v1.8.4: 권한 확인은 4~5초만 기다립니다. 삼성 인터넷(특히 홈 화면 웹앱)은
     Notification.requestPermission()이 창을 띄우지 않고 Promise가 영원히 pending으로
     남기 때문에, 응답이 없으면 실패로 끝내지 않고 구독(pushManager.subscribe)을 직접 시도한다. */
  var PUSH_ASK_TIMEOUT = 4500;
  var SW_TIMEOUT_MSG = '서비스 워커 준비 시간이 초과됐어요. 앱을 한 번 닫았다 다시 열어 주세요';
  var SW_REGISTER_FAIL_MSG = '앱 백그라운드 준비에 실패했어요. 잠시 뒤 다시 시도해 주세요';
  var PUSH_ASK_TIMEOUT_MSG = '알림 권한 확인이 응답하지 않아요. 잠시 뒤 다시 시도해 주세요';
  var PUSH_KEY_TIMEOUT_MSG = '기기 푸시 키 발급이 응답하지 않아요. 잠시 뒤 다시 시도해 주세요';
  var PUSH_SAVE_TIMEOUT_MSG = '서버에 알림을 등록하지 못했어요(응답 시간 초과). 잠시 뒤 다시 시도해 주세요';
  /* 차단 안내: 삼성 인터넷은 앱(웹앱) 알림과 사이트 알림이 따로 놀아서, 앱 권한만 켜고
     사이트 알림은 꺼져 있으면 구독이 막힌다. 두 곳을 다 확인하게 하고, 마지막 수단으로 크롬을 안내한다. */
  var PUSH_BLOCKED_HINT = '브라우저 설정에서 이 사이트 알림을 허용해 주세요';
  var PUSH_SAMSUNG_HINT = '삼성 인터넷 설정 → 사이트 및 다운로드 → 알림(또는 앱 정보 → 알림)에서 허용을 확인해 보세요. 그래도 막히면 크롬(Chrome)으로 열어 켜 보세요';

  /* promise가 ms 안에 끝나지 않으면 message 오류로 실패시킨다(끝난 뒤의 늦은 결과는 버린다). */
  function withTimeout(promise, ms, message) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error(message));
      }, ms);
      function settle(fn, value) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        fn(value);
      }
      Promise.resolve(promise).then(function (v) { settle(resolve, v); }, function (e) { settle(reject, e); });
    });
  }

  function pushSupported() {
    return !!(root.navigator && navigator.serviceWorker && root.PushManager && root.Notification);
  }
  function isIos() {
    var ua = String((root.navigator && navigator.userAgent) || '');
    return /iP(hone|ad|od)/.test(ua) || (root.navigator && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function isSamsung() {
    var ua = String((root.navigator && navigator.userAgent) || '');
    return /SamsungBrowser|Samsung Internet/i.test(ua);
  }
  function readPermission() {
    try { return (root.Notification && root.Notification.permission) || 'default'; }
    catch (e) { return 'default'; }
  }

  /* requestPermission()을 콜백형·Promise형 어느 쪽이든 하나의 Promise로 받는다.
     ⚠️ iOS 사파리는 이 호출이 클릭 핸들러 안에서 '동기'로 일어나야 권한 창을 띄운다.
     그래서 new Promise 실행부에서 곧바로 부르고, enablePush()에서는 Promise 체인에 넣지 않고
     가장 먼저 호출한다. 응답이 없으면 호출한 쪽의 시간 제한(withTimeout)이 끊는다. */
  function askPermission() {
    return new Promise(function (resolve) {
      var settled = false;
      function done(value) {
        if (settled) return;
        settled = true;
        resolve(value === 'granted' || value === 'denied' ? value : 'default');
      }
      var ret = null;
      try {
        ret = root.Notification.requestPermission(function (result) { done(result); });
      } catch (e) {
        done('default');
        return;
      }
      if (ret && typeof ret.then === 'function') {
        ret.then(function (r) { done(r); }, function () { done(readPermission()); });
      }
    });
  }

  /* 차단됨 안내: 삼성 인터넷이면 그 브라우저의 알림 설정 위치와 크롬 대안까지 같이 보여준다. */
  function markPushBlocked() {
    var samsung = isSamsung();
    setPushUI('blocked', samsung
      ? '알림이 차단돼 있어요 · ' + PUSH_SAMSUNG_HINT
      : '알림이 차단돼 있어요 · ' + PUSH_BLOCKED_HINT);
    toast(samsung
      ? '삼성 인터넷 알림 설정을 확인해 주세요 · 그래도 막히면 크롬(Chrome)으로 열어 켜 보세요'
      : '브라우저가 알림을 막았어요. 주소창 옆 설정에서 이 사이트 알림을 허용해 주세요');
  }
  function isStandalone() {
    try {
      if (root.matchMedia && root.matchMedia('(display-mode: standalone)').matches) return true;
    } catch (e) { /* 무시 */ }
    return !!(root.navigator && navigator.standalone === true);
  }

  function setPushUI(state, detail) {
    if (detail !== undefined) push.detail = detail;
    else if (push.state !== state) push.detail = '';
    push.state = state;
    var badge = $id('pushBadge'), text = $id('pushText'), info = $id('pushDetail');
    var labels = { on: '알림 켜짐', off: '꺼짐', busy: '켜는 중', blocked: '차단됨', unsupported: '지원 안 됨', ios: '홈 화면 앱에서 켜기' };
    var badgeState = { on: 'live', busy: 'syncing', blocked: 'error', off: 'local', unsupported: 'local', ios: 'local' }[state] || 'local';
    if (badge) badge.setAttribute('data-state', badgeState);
    if (text) text.textContent = labels[state] || '꺼짐';
    if (info) {
      if (push.detail) info.textContent = push.detail;
      else if (state === 'on') info.textContent = permissionWarn(state) || '이 기기로 새 항목 알림이 와요';
      else if (state === 'blocked') info.textContent = '브라우저 설정에서 이 사이트 알림을 허용해 주세요';
      else if (state === 'unsupported') info.textContent = '이 브라우저에서는 푸시 알림을 쓸 수 없어요';
      else if (state === 'ios') info.textContent = '홈 화면에 추가한 앱에서 켜 주세요';
      else if (state === 'busy') info.textContent = '알림을 준비하는 중…';
      else info.textContent = '이 기기에서는 아직 알림을 받지 않아요';
    }
    var enable = $id('pushEnable'), disable = $id('pushDisable');
    if (enable) enable.hidden = state === 'on' || state === 'busy';
    if (disable) disable.hidden = state !== 'on';
    var tester = $id('pushTest');
    if (tester) tester.hidden = state !== 'on';
    var iosHelp = $id('pushIosHelp');
    if (iosHelp) iosHelp.hidden = !(isIos() && !isStandalone());
    renderStatusCard(); // v1.8.93
  }

  /* v1.8.5: 켜짐인데 브라우저 권한이 'granted'가 아닌 경우(삼성 인터넷에서 requestPermission()이
     응답하지 않아 subscribe()만 성공한 상태)를 설정창에 바로 보이게 한다. 문제 없으면 ''. */
  function permissionWarn(state) {
    if (state !== 'on') return '';
    var perm = readPermission();
    if (perm === 'granted') return '';
    return '⚠️ 브라우저 알림 권한이 아직 꺼져 있어요(상태: ' + perm + ')';
  }

  function ensureSW() {
    if (!(root.navigator && navigator.serviceWorker)) {
      return Promise.reject(new Error('이 브라우저는 알림을 지원하지 않아요'));
    }
    var sw = navigator.serviceWorker;
    // v1.8.60: 업데이트 확인과 같은 옵션으로 등록한다(옵션 없이 다시 등록하면 기본값으로 돌아간다).
    var reg0;
    try { reg0 = sw.register('sw.js', { updateViaCache: 'none' }); } catch (eOpt) { reg0 = sw.register('sw.js'); }
    return Promise.resolve(reg0).then(function (reg) {
      // 이미 켜져 있으면 ready를 기다리지 않고 바로 쓴다(ready가 안 풀리는 경우의 멈춤 방지).
      if (reg && reg.active) return reg;
      return withTimeout(sw.ready, SW_READY_TIMEOUT, SW_TIMEOUT_MSG).then(function (readyReg) {
        return readyReg || reg;
      }, function (err) {
        if (reg && reg.active) return reg; // 늦게라도 켜졌으면 그대로 진행
        throw err;
      });
    }, function () {
      // sw.js 등록 자체가 거부된 경우(브라우저 정책·사생활 보호 모드 등)
      throw new Error(SW_REGISTER_FAIL_MSG);
    });
  }

  function loadPushState() {
    if (!pushSupported()) { setPushUI('unsupported'); return Promise.resolve(null); }
    if (isIos() && !isStandalone()) setPushUI('ios');
    if (root.Notification.permission === 'denied') { setPushUI('blocked'); return Promise.resolve(null); }
    return ensureSW().then(function (reg) {
      // PushManager가 없는 브라우저(오래된 사파리·일부 웹뷰)에서는 reg.pushManager가 없다.
      // 그대로 부르면 TypeError로 떨어지니 뜻이 통하는 오류로 바꿔 이 상태로 보낸다.
      if (!reg || !reg.pushManager) throw new Error('no-push-manager');
      return reg.pushManager.getSubscription();
    }).then(function (sub) {
      if (!sub && pushWanted() && !push.busy && !push.recovering) return recoverPush(); // v1.9.19: 켜 두었는데 구독이 사라짐(아이폰이 끊음)
      push.sub = sub || null;
      setPushUI(push.busy ? 'busy' : (sub ? 'on' : 'off'));
      if (sub) writeLS(LS_PUSH_WANT, '1');
      /* v1.8.11: 기기 OS로 고른 사용자가 구독에 적힌 이름과 다르면 한 번 맞춰 둔다.
         (개인 알림 대상이 이 기기를 찾을 수 있도록. 다음 열람부터는 건너뛴다) */
      /* v1.8.93: 하루 한 번은 구독을 서버에 다시 적는다 — 상대 폰 설정의 '마지막 확인' 날짜가 되고,
         아이폰처럼 구독 주소가 바뀌었는데 서버에는 옛 주소만 남은 경우도 저절로 고쳐진다. */
      var staleSub = Date.now() - (Number(readLS(LS_PUSH_SYNCED)) || 0) > 24 * 3600 * 1000;
      var epChanged = !!sub && readLS(LS_PUSH_EP) !== sub.endpoint; // v1.9.19: 주소가 바뀌었으면 바로 다시 적는다
      if (sub && syncConfigured() && !push.resync && (readLS(LS_PUSH_USER) !== cfg.user || staleSub || epChanged)) {
        push.resync = true; // v1.9.19: 켤 때 여러 번 불려도 한 번만 보낸다
        savePushSubscription(sub).then(function () { push.resync = false; }, function () { push.resync = false; /* 다음에 다시 시도 */ });
      }
      return push.sub;
    }, function () {
      setPushUI('off', '알림 등록을 확인하지 못했어요');
      return null;
    });
  }

  /* ---- v1.9.19: 아이폰에서 저절로 끊긴 알림 되살리기 ----
     아이폰(사파리)은 알림을 띄우지 못한 푸시가 몇 번 쌓이면 그 기기의 구독을 말없이 끊는다.
     서버는 그래도 '보냈음'으로 답을 받아 모르고, 폰에서는 알림 켜기가 '꺼짐'으로 돌아가 있었다.
     켜 둔 기기(LS_PUSH_WANT)인데 구독이 없으면: 권한이 그대로면 조용히 다시 구독해 서버에 적고,
     권한까지 사라졌으면 하루 한 번 '다시 켜 주세요' 안내를 띄운다. */
  function pushWanted() {
    var w = readLS(LS_PUSH_WANT);
    if (w === '1') return true;
    if (w === '0') return false;
    return !!readLS(LS_PUSH_USER); // 예전 버전에서 켠 기기(서버에 한 번이라도 적었음)
  }
  function pushLostNotice() {
    setPushUI('off', '⚠️ 알림이 저절로 꺼졌어요. [알림 켜기]를 다시 눌러 주세요');
    var day = C.todayKey();
    if (readLS(LS_PUSH_LOST) === day) return;
    writeLS(LS_PUSH_LOST, day);
    toast('🔔 이 기기 알림이 꺼져 있어요 · 설정에서 [알림 켜기]를 다시 눌러 주세요');
  }
  function recoverPush() {
    push.sub = null;
    push.recovering = true;
    return recoverPush0().then(function (v) { push.recovering = false; return v; });
  }
  function recoverPush0() {
    if (!syncConfigured() || (isIos() && !isStandalone())) { setPushUI(isIos() && !isStandalone() ? 'ios' : 'off'); return Promise.resolve(null); }
    if (readPermission() !== 'granted') { pushLostNotice(); return Promise.resolve(null); }
    setPushUI('busy', '끊긴 알림을 다시 잇는 중…');
    return ensureSW().then(function (reg) {
      if (!reg || !reg.pushManager) throw new Error('no-push-manager');
      return withTimeout(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) }), PUSH_STEP_TIMEOUT, PUSH_KEY_TIMEOUT_MSG);
    }).then(function (sub) {
      if (!sub) throw new Error('no-sub');
      push.sub = sub;
      return savePushSubscription(sub).then(function () {
        writeLS(LS_PUSH_WANT, '1');
        setPushUI('on');
        toast('🔔 끊겼던 알림을 다시 이었어요');
        return sub;
      });
    }).then(null, function () {
      pushLostNotice(); // 아이폰은 손으로 눌러야만 다시 구독되기도 한다
      return null;
    });
  }

  function pushError(status, data) {
    var msg = '';
    try { msg = (data && (data.message || data.hint || data.details)) || ''; } catch (e) { msg = ''; }
    var lower = String(msg).toLowerCase();
    if (lower.indexOf('could not find the function') >= 0 || lower.indexOf('function public.dory') >= 0) {
      return '서버 준비(SQL)가 아직이에요. schema.sql(v1.8.14)을 실행해 주세요';
    }
    if (lower.indexOf('dory: blocked room') >= 0) return '허용되지 않은 방이에요. 방 코드를 확인해 주세요'; // v1.8.82
    if (lower.indexOf('relation') >= 0 && lower.indexOf('does not exist') >= 0) return 'push_subscriptions 표가 없어요. schema.sql을 다시 실행해 주세요';
    if (status === 401 || status === 403) return '인증이 막혔어요 (401/403). 설정의 Anon 키를 확인해 주세요';
    if (status === 404) return '알림 저장 함수를 찾지 못했어요. schema.sql(v1.8.14)을 다시 실행해 주세요';
    return '알림 저장 실패 (' + status + ')' + (msg ? ' · ' + msg : '');
  }

  function savePushSubscription(sub) {
    if (!syncConfigured()) return Promise.reject(new Error('실시간 동기화를 먼저 켜 주세요'));
    var json = sub.toJSON ? sub.toJSON() : {};
    var keys = json.keys || {};
    if (!keys.p256dh || !keys.auth) return Promise.reject(new Error('구독 키를 읽지 못했어요'));
    /* v1.8.14: 표 직접 쓰기 대신 RPC(dory_upsert_push_sub). 기기 주소(endpoint)가 이미 있으면 갱쳌다. */
    return rpcCall('dory_upsert_push_sub', {
      p_room: roomCode(),
      p_user_name: cfg.user,
      p_endpoint: sub.endpoint,
      p_p256dh: keys.p256dh,
      p_auth: keys.auth
    }, PUSH_STEP_TIMEOUT).then(function (res) {
      if (!res.ok) throw new Error(pushError(res.status, res.data));
      writeLS(LS_PUSH_USER, cfg.user);
      writeLS(LS_PUSH_SYNCED, String(Date.now())); // v1.8.93
      // v1.9.19: 이 기기의 예전 구독 주소(아이폰이 끊은 것)는 서버에서 지운다 — 남겨 두면 계속 헛보냄
      var oldEp = readLS(LS_PUSH_EP);
      if (oldEp && oldEp !== sub.endpoint) deletePushSubscription(oldEp);
      writeLS(LS_PUSH_EP, sub.endpoint);
      return true;
    }, function (err) {
      if (err && err.message === 'timeout') throw new Error(PUSH_SAVE_TIMEOUT_MSG);
      throw err || new Error(PUSH_SAVE_TIMEOUT_MSG);
    });
  }

  function deletePushSubscription(endpoint) {
    if (!syncConfigured() || !endpoint) return Promise.resolve(false);
    /* v1.8.14: RPC(dory_delete_push_sub) — 이 방의 이 기기 구독만 지운다. */
    return rpcCall('dory_delete_push_sub', { p_room: roomCode(), p_endpoint: endpoint })
      .then(function (res) { return res.ok; }, function () { return false; });
  }

  /* ---- v1.9.39: 알림 켜기를 '필요한 순간'에 묻는다 ----
     설정 깊숙이 있던 [알림 켜기]를, 채팅을 보낸 직후(답장이 올 때 알림이 필요해지는 순간)
     입력창 위에 작은 띠로 한 번 보여 준다. [켜기]는 클릭 안에서 바로 enablePush()를 불러
     아이폰 권한 창 조건(사용자 동작 안에서 동기 호출)을 지킨다. [나중에]는 7일 동안 안 묻는다.
     이미 켰거나·차단됐거나·지원 안 되거나·동기화를 안 쓰면 묻지 않는다. */
  var LS_PUSH_ASK = 'couple-board:push-ask:v1';
  var PUSH_ASK_SNOOZE = 7 * 24 * 3600 * 1000;
  function pushAskWanted() {
    if (!syncConfigured() || !pushSupported() && !isIos()) return '';
    if (push.state === 'on' || push.busy || pushWanted()) return '';
    if (readPermission() === 'denied') return '';
    var t = Number(readLS(LS_PUSH_ASK)) || 0;
    if (t && Date.now() - t < PUSH_ASK_SNOOZE) return '';
    if (isIos() && !isStandalone()) return 'ios';
    return pushSupported() ? 'ask' : '';
  }
  function hidePushAsk() {
    var el = $id('pushAsk');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }
  function pushAskLater() {
    writeLS(LS_PUSH_ASK, String(Date.now()));
    hidePushAsk();
  }
  function maybeAskPush() {
    var kind = pushAskWanted();
    var form = $id('noteForm');
    if (!kind || !form || !form.parentNode || $id('pushAsk')) return '';
    var you = partnerOf(cfg.user);
    var msg = kind === 'ios'
      ? '🔔 ' + you + '가 답장하면 알림 받기 — 아이폰은 사파리 공유(⬆️) → 홈 화면에 추가한 앱에서 켤 수 있어요'
      : '🔔 ' + you + '가 답장하면 알림으로 알려 드릴까요?';
    var kids = [h('span', { className: 'push-ask-t', text: msg })];
    if (kind === 'ask') kids.push(h('button', { className: 'btn primary small', attrs: { type: 'button', id: 'pushAskOn' }, text: '켜기', on: { click: function () { writeLS(LS_PUSH_ASK, String(Date.now())); hidePushAsk(); enablePush(); } } }));
    kids.push(h('button', { className: 'push-ask-x', attrs: { type: 'button', id: 'pushAskLater', 'aria-label': '나중에' }, text: kind === 'ask' ? '나중에' : '닫기', on: { click: pushAskLater } }));
    var el = h('div', { className: 'push-ask', attrs: { id: 'pushAsk', role: 'status' } }, kids);
    form.parentNode.insertBefore(el, form);
    return kind;
  }

  function enablePush() {
    if (push.busy) return;
    if (!syncConfigured()) { toast('먼저 실시간 동기화를 저장해 주세요'); switchTab('settings'); return; }
    if (!pushSupported()) { toast('이 브라우저에서는 푸시 알림을 쓸 수 없어요'); setPushUI('unsupported'); return; }
    if (isIos() && !isStandalone()) {
      setPushUI('ios');
      toast('아이폰은 홈 화면에 추가한 앱에서 켜 주세요');
      return;
    }

    var perm = readPermission();
    if (perm === 'denied') {
      // 브라우저 설정에서 이미 막힌 상태: 권한 창을 다시 띄울 수 없으므로 바로 안내로 끝낸다.
      push.busy = false;
      markPushBlocked();
      return;
    }

    push.busy = true;
    setPushUI('busy', perm === 'granted' ? '앱 백그라운드 준비 중…' : '알림 권한 확인 중…');

    /* 권한 확인은 클릭 핸들러 안에서 바로 시작한다(iOS 사파리 요구).
       'granted'면 묻지 않고, 'default'면 4.5초만 기다린 뒤 응답이 없어도 구독을 직접 시도한다.
       사용자가 명시적으로 'denied'를 고른 경우에만 여기서 멈춘다. */
    var askOutcome = perm;
    var ask;
    if (perm === 'granted') {
      ask = Promise.resolve('granted');
    } else {
      ask = withTimeout(askPermission(), PUSH_ASK_TIMEOUT, PUSH_ASK_TIMEOUT_MSG)
        .then(function (result) { askOutcome = result; return result; },
              function () { askOutcome = 'timeout'; return 'timeout'; });
    }

    ask.then(function (result) {
      if (result === 'denied') throw new Error('alarm-denied');
      if (result === 'granted') setPushUI('busy', '앱 백그라운드 준비 중…');
      else setPushUI('busy', '권한 응답이 없어 바로 시도 중…');
      return ensureSW();
    }).then(function (reg) {
      setPushUI('busy', '기기 푸시 키 발급 중…');
      if (!reg || !reg.pushManager) throw new Error('이 브라우저에서는 푸시 알림을 쓸 수 없어요');
      return withTimeout(reg.pushManager.getSubscription().then(function (existing) {
        if (existing) return existing;
        return reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
        });
      }), PUSH_STEP_TIMEOUT, PUSH_KEY_TIMEOUT_MSG);
    }).then(function (sub) {
      if (!sub) throw new Error(PUSH_KEY_TIMEOUT_MSG);
      push.sub = sub;
      setPushUI('busy', '서버에 알림 등록 중…');
      return withTimeout(savePushSubscription(sub), PUSH_STEP_TIMEOUT, PUSH_SAVE_TIMEOUT_MSG);
    }).then(function () {
      push.busy = false;
      writeLS(LS_PUSH_WANT, '1'); // v1.9.19
      setPushUI('on');
      toast('이 기기에서 푸시 알림을 받아요 🔔');
    }).then(null, function (err) {
      push.busy = false;
      var m = (err && err.message) || '알림을 켜지 못했어요';
      var name = String((err && err.name) || '');
      var userDenied = m === 'alarm-denied';
      /* 브라우저가 구독 자체를 막은 경우(NotAllowedError): 사용자가 방금 권한 창을 그냥 닫았으면
         다시 눌러 허용할 수 있게 부드럽게 안내하고, 그 밖에는 '차단됨'으로 이유를 보여준다. */
      if (userDenied || name === 'NotAllowedError') {
        if (!userDenied && askOutcome === 'default') {
          setPushUI('off');
          toast('알림 허용을 누르면 켜져요');
        } else {
          markPushBlocked();
        }
      } else {
        setPushUI('off', m);
        toast(m);
      }
    });
  }

  function disablePush() {
    if (push.busy) return;
    push.busy = true;
    setPushUI('busy');
    var endpoint = (push.sub && push.sub.endpoint) || '';
    var sub = push.sub;
    // 삼성 인터넷·구형 크롬에서 unsubscribe()가 약속이 아니라 동기 오류를 던질 수 있다.
    // 그대로 두면 버튼이 '켜는 중'에서 잠겨 다시 누를 수 없게 된다.
    var unsub;
    try { unsub = sub && sub.unsubscribe ? sub.unsubscribe() : Promise.resolve(false); }
    catch (e) { unsub = Promise.resolve(false); }
    Promise.resolve(unsub).then(function () {
      return deletePushSubscription(endpoint);
    }).then(function () {
      push.busy = false;
      push.sub = null;
      writeLS(LS_PUSH_WANT, '0'); // v1.9.19: 일부러 끈 것 — 되살리지 않음
      writeLS(LS_PUSH_EP, '');
      setPushUI('off', '이 기기 알림을 껐어요');
      toast('이 기기에서는 더 이상 알림이 오지 않아요');
    }, function () {
      push.busy = false;
      setPushUI(push.sub ? 'on' : 'off');
      toast('알림을 끄지 못했어요. 잠시 뒤 다시 해 주세요');
    });
  }

  /* v1.8.5: 🔔 내 폰 알림 테스트 — 서버·구독과 상관없이 '이 폰이 알림을 띄울 수 있는지'만
     서비스 워커로 직접 확인한다. (앱이 꺼져 있어도 뜨는 로컬 알림 경로 점검용) */
  function testLocalNotification() {
    if (!pushSupported()) {
      toast('이 브라우저에서는 알림을 쓸 수 없어요');
      return;
    }
    var perm = readPermission();
    if (perm === 'denied') {
      var blockedMsg = isSamsung() ? PUSH_SAMSUNG_HINT : PUSH_BLOCKED_HINT;
      setPushUI(push.state, '⚠️ 알림이 차단돼 있어요 · ' + blockedMsg);
      toast('알림이 차단돼 있어요 · ' + blockedMsg);
      return;
    }

    setPushUI(push.state, '권한: ' + perm + ' · 테스트 알림 보내는 중…');
    ensureSW().then(function (reg) {
      if (!reg || typeof reg.showNotification !== 'function') {
        throw new Error('이 브라우저에서는 알림을 띄울 수 없어요');
      }
      return reg.showNotification('🔔 도리 보드 알림 테스트', {
        body: '이 기기에서 알림이 정상으로 떠요!',
        icon: './icon-192.png?v=18',
        badge: './badge-96.png?v=23',
        tag: 'dory-local-test',
        renotify: true,
        data: { url: './#tab=todo' }
      });
    }).then(function () {
      var msg = '권한: ' + readPermission() + ' · 테스트 알림을 띄웠어요';
      setPushUI(push.state, msg);
      toast(msg);
    }, function (err) {
      var m = (err && err.message) || '알 수 없는 오류';
      // 크롬 계열의 원문(No notification permission has been granted…)은 한국어 안내로 바꿔 준다.
      if (String(m).indexOf('No notification permission') >= 0) {
        m = '브라우저 알림 권한이 꺼져 있어 알림을 띄우지 못했어요 · 브라우저 설정에서 이 사이트 알림을 허용해 주세요';
      }
      setPushUI(push.state, '권한: ' + readPermission() + ' · 테스트 알림 실패: ' + m);
      toast('테스트 알림을 띄우지 못했어요 · ' + m);
    });
  }

  /* ================= 탭별 알림 분기·알림 정리 (v1.8.20) ================= */
  /* 지금 앱 창이 보이는 상태인지(보조 판단용) */
  function documentIsVisible() {
    if (typeof document.visibilityState === 'string') return document.visibilityState === 'visible';
    return !document.hidden;
  }

  /* 서비스 워커가 '지금 어느 탭을 보고 있나' 물을 때 그 자리에서 답한다.
     쪽지 탭을 보고 있으면 쪽지·반응 알림을 띄우지 않고 화면만 맞추는 데 쓴다. */
  function replyActiveTab(e) {
    var port = e && e.ports && e.ports[0];
    if (!port || typeof port.postMessage !== 'function') return false;
    try { port.postMessage({ visible: documentIsVisible(), tab: ui.tab || C.DEFAULT_TAB }); }
    catch (err) { return false; }
    return true;
  }

  /* 알림을 띄우지 않고 화면만 맞추라는 신호(서비스 워커가 보낸다).
     폴링(5초)을 기다리지 않고 바로 서버에서 내려받는다(pullRemote). */
  function onPushReceived(url) {
    if (!syncConfigured()) return Promise.resolve(false);
    if (/[#&]qa=1/.test(String(url || ''))) qaFetch(true); // v1.9.1: 오늘의 질문 알림
    if (/[#&]game=1/.test(String(url || ''))) gmFetch(true); // v1.9.4: 미니게임 알림
    return syncNow({ silent: true, force: true }).then(function (v) {
      // 쪽지 탭을 보고 있었다면 새로 온 쪽지까지 읽음으로 맞춘다.
      markChatReadIfVisible();
      return v;
    }, function () { return false; });
  }

  /* 한 번 보면 이전 알림은 모두 지운다.
     앱을 열 때·화면으로 돌아올 때·탭을 옮길 때 남아 있던 도리 보드 알림을 닫는다.
     서비스 워커의 알림만 나오므로 다른 앱의 알림은 건드리지 않는다. */
  function clearBoardNotifications() {
    var sw = root.navigator && navigator.serviceWorker;
    if (!sw) return Promise.resolve(0);
    var ready;
    try { ready = sw.ready; } catch (e) { return Promise.resolve(0); }
    if (!ready) return Promise.resolve(0);
    return Promise.resolve(ready).then(function (reg) {
      // v1.9.20: 서비스 워커에게도 지우라고 한다(아이폰)
      try { if (reg && reg.active && reg.active.postMessage) reg.active.postMessage({ type: 'CLEAR_NOTIFICATIONS' }); } catch (eMsg) { /* 무시 */ }
      if (!reg || typeof reg.getNotifications !== 'function') return 0;
      return reg.getNotifications().then(function (list) {
        var n = 0;
        Array.prototype.forEach.call(list || [], function (item) {
          if (!item || typeof item.close !== 'function') return;
          try { item.close(); n++; } catch (e) { /* 이미 닫힌 알림 */ }
        });
        return n;
      }, function () { return 0; });
    }).then(null, function () { return 0; });
  }

  // 새로 추가된 항목을 같은 방의 다른 기기에 알립니다. (실패해도 보드 저장은 그대로)
  /* v1.8.9: 알림 문구는 '누가 · 무엇을' 한 줄 제목 + 내용 한 줄로 통일한다.
     - 제목: ✅ 작성자 · 할 일 추가 / 🗺️ 작성자 · 데이트 장소 / 💬 작성자 · 새 채팅
     - 본문: 제목(내용) + 담당자·마감·메모를 ' · '로 간결하게 이어 붙임
     - url: 알림을 누르면 그 탭이 바로 열리도록 ./#tab=... 를 넘긴다. */
  var PUSH_TAB_URL = {
    shopping: './#tab=todo',
    plans: './#tab=date',
    anniversaries: './#tab=ann',
    // v1.8.20: 쪽지 알림 주소는 '#tab=notes' — 서비스 워커가 '쪽지·반응 알림'으로 알아보는 표시다.
    notes: './#tab=notes'
  };

  /* 알림 한 줄에 넣을 값: 공백을 하나로 줄이고, 길면 자른다. 빈 값은 ''. */
  function pushBrief(v, max) {
    var s = String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim();
    if (!s) return '';
    return s.length > max ? s.slice(0, max).trim() + '…' : s;
  }
  function pushJoin(parts) {
    return (parts || []).filter(function (x) { return !!x; }).join(' · ');
  }
  /* '2026-12-09' → '12/9' (본문에 짧게) */
  function pushDateKey(key) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
    return m ? Number(m[2]) + '/' + Number(m[3]) : '';
  }

  function pushMessageFor(sec, item) {
    if (!item || !PUSH_TAB_URL[sec]) return null;
    var who = cfg.user || '상대';
    var url = PUSH_TAB_URL[sec];
    var base = { tag: 'dory-' + sec, url: url, icon: './icon-192.png' };

    if (sec === 'shopping') {
      var name = pushBrief(item.name, 60);
      if (!name) return null;
      var bits = [];
      if (item.owner && item.owner !== '아무나') bits.push(item.owner + ' 담당');
      if (item.remindAt) bits.push('⏰ ' + fmtRemind(item.remindAt));
      if (item.memo) bits.push(pushBrief(item.memo, 40));
      base.title = '✅ ' + who + ' · 할 일 추가';
      base.body = pushJoin([name].concat(bits));
      return base;
    }
    if (sec === 'plans') {
      var title = pushBrief(item.title, 60);
      var place = item.place && item.place.name ? pushBrief(item.place.name, 40) : '';
      var head = place || title;
      if (!head) return null;
      var parts = [head];
      var when = pushDateKey(item.when);
      if (when) parts.push(when);
      if (place && item.place && item.place.address) parts.push(pushBrief(item.place.address, 30));
      else if (item.memo) parts.push(pushBrief(item.memo, 40));
      base.title = '🗺️ ' + who + ' · 데이트 장소';
      base.body = pushJoin(parts);
      return base;
    }
    if (sec === 'anniversaries') {
      var ann = pushBrief(item.title, 60);
      if (!ann) return null;
      // v1.8.43: 음력 기념일은 알림에도 음력 날짜와 그 해 양력 날짜를 함께 적는다.
      var date = pushDateKey(item.date);
      if (item.lunar) {
        var pv = C.lunarPreview(item.date, !!item.yearly, !!item.leap, C.todayKey());
        date = '🌙 음력 ' + C.lunarLabel(item.date, item.leap) + (pv ? ' → 양력 ' + pv.solar : '');
      }
      base.title = '🎉 ' + who + ' · 기념일';
      base.body = pushJoin([ann, date]);
      return base;
    }
    // 쪽지: 사진만 보낸 경우도 알린다. 글자가 없으면 사진 장수로 미리보기를 채운다(v1.8.14).
    // v1.8.29: 화면 문구를 '채팅'으로 바꾸면서 알림 제목도 💬 · 새 채팅으로 맞춘다.
    // v1.8.94: 위치 쪽지 — '📍 모고도리 · 위치를 보냈어요' / '성수동2가 근처'
    if (item.loc && item.loc.name) {
      base.title = '📍 ' + who + ' · 위치를 보냈어요';
      base.body = pushBrief(item.loc.name, 60);
      base.url = noteUrl(item.id);
      return base;
    }
    if (item.stk) { // v1.9.25: 이모티콘 — '💬 모고도리 · 이모티콘' / '사랑해'
      var sl = (root.DoryStickers && root.DoryStickers.info(item.stk)) || null;
      base.title = '💬 ' + who + ' · ' + (item.replyTo ? '답장' : '이모티콘');
      base.body = sl ? sl.text + ' (이모티콘)' : (pushBrief(item.text, 60) || '이모티콘');
      base.url = noteUrl(item.id);
      return base;
    }
    if (item.quiz) { // v1.9.22: 그림 퀴즈 — '🎨 모고도리 · 그림 퀴즈' / '음식 — 맞혀 봐요!'(v1.9.32: 글자 수는 빼고)
      base.title = '🎨 ' + who + ' · 그림 퀴즈';
      base.body = (C.quizHint(item.quiz) ? C.quizHint(item.quiz) + ' — ' : '') + '맞혀 봐요!'; // v1.9.32: 글자 수 없이
      base.url = noteUrl(item.id);
      return base;
    }
    var text = pushBrief(item.text, 80);
    var photos = C.notePhotos(item);
    if (!text && !photos.length) return null;
    var preview = text || (photos.length > 1 ? '📷 사진 ' + photos.length + '장' : '📷 사진');
    if (item.replyTo) {
      // v1.8.19: 답장은 새 쪽지와 구분되게 — 제목은 '답장', 본문 앞에 원문 한 토막.
      base.title = '💬 ' + who + ' · 답장';
      base.body = '↪ ' + pushBrief(quotePreview(item.replyTo), 30) + ' · ' + preview;
      base.url = noteUrl(item.id);
      return base;
    }
    base.title = '💬 ' + who + ' · 새 채팅';
    base.body = preview;
    base.url = noteUrl(item.id); // v1.9.48: 어느 채팅인지 실어, 같은 알림이 두 번 가도 받는 폰이 알아보게(sw.js)
    return base;
  }

  /* v1.8.19: 반응 알림 문구 — 제목 '❤️ 모고도리 · 채팅에 반응', 본문은 원래 쪽지 내용. */
  function pushMessageForReaction(item, emoji) {
    if (!item || REACTIONS.indexOf(emoji) < 0) return null;
    var who = cfg.user || '상대';
    return {
      title: emoji + ' ' + who + ' · 채팅에 반응',
      body: notePreviewText(item, 80) || '채팅',
      tag: 'dory-react-' + String(item.id || ''), // 같은 쪽지의 반응 알림은 하나로 묶는다
      url: noteUrl(item.id)
    };
  }

  /* ---- v1.9.47: 보낸 알림 기록 · 못 보낸 알림 다시 보내기 ----
     아이폰에서 알림이 가끔(이틀에 한 번쯤) 안 온다는 얘기가 있어, 어디서 끊기는지 보이게 한다.
       · 기록: 이 폰이 보낸 알림마다 한 줄(언제·무엇·어떻게 보냈나·서버 결과). 설정 > 상태 한눈에 > 알림 기록.
         결과가 오기 전에 앱이 멈추면 '보내는 중…'으로 남는다(그것도 단서).
       · 다시 보내기: 네트워크 실패·서버 오류(5xx)면 폰에 적어 두고 다시 보낸다(v1.9.48: 앱을 켜 두면 저절로도).
         상대가 그 채팅을 이미 읽었거나, 지웠거나, 너무 오래됐으면 보내지 않는다. */
  var LS_PUSH_SENT = 'couple-board:push-sent:v1', LS_PUSH_RETRY = 'couple-board:push-retry:v1';
  /* v1.9.48: 저절로 다시 보내기 — 예전에는 네트워크 복귀·화면 복귀 때만 봐서, 앱을 켜 둔 채 서버가 한 번
     오류를 내면 대기만 하고 끝났다. 이제 5초·15초·45초·2분·5분 간격으로 스스로 다시 해 본다.
     새 채팅·할 일·데이트·기념일은 하루까지(지하철에서 보낸 채팅이 늦게 올라가도 알림이 가게),
     반응·게임처럼 늦으면 헷갈리는 알림은 예전처럼 10분까지. 서버 오류(5xx)는 8번까지. */
  var PUSH_LOG_MAX = 40, PUSH_RETRY_MAX_MS = 10 * 60 * 1000, PUSH_RETRY_ITEM_MS = 24 * 3600 * 1000, PUSH_RETRY_TRIES = 8;
  var PUSH_RETRY_WAITS = [5000, 15000, 45000, 120000, 300000], PUSH_BUSY_MS = 20000;
  function readJSONList(key) {
    try { var v = JSON.parse(readLS(key) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function pushSentList() { return readJSONList(LS_PUSH_SENT); }
  /* 기록 한 줄의 이름: 제목 + 본문 앞부분(어느 채팅이었는지 맞춰 보게). 기록은 이 폰에만 남는다. */
  function pushLogTitle(body) {
    var t = String((body && body.title) || '').slice(0, 40), b = String((body && body.body) || '').replace(/\s+/g, ' ').slice(0, 20);
    return b ? t + ' "' + b + '"' : t;
  }
  function pushSentPut(entry) {
    var list = pushSentList().filter(function (e) { return e && e.id !== entry.id; });
    list.push(entry);
    writeLS(LS_PUSH_SENT, JSON.stringify(list.slice(-PUSH_LOG_MAX)));
    if (ui && ui.tab === 'settings') renderPushLog(false);
  }
  function pushSentNote(body, via, r) {
    pushSentPut({ id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t: Date.now(),
      title: pushLogTitle(body), via: via, r: r });
  }
  function notifyResultText(res) {
    var d = res && res.data;
    if (!res || !res.ok) return '서버 오류 ' + (res ? res.status : '?');
    if (!d || typeof d !== 'object') return '보냄';
    if (!d.targeted) return '받을 기기 없음(상대 알림 꺼짐)';
    var bad = (Array.isArray(d.results) ? d.results : []).filter(function (x) { return x && !x.ok; }).map(function (x) { return x.status; });
    return '보냄 ' + (d.sent || 0) + '/' + d.targeted + '대' + (bad.length ? ' · 실패 ' + bad.join(',') : '') + (d.removed ? ' · 끊긴 기기 ' + d.removed + '대 정리' : '');
  }
  function pushRetryList() { return readJSONList(LS_PUSH_RETRY); }
  function pushRetryWrite(list) { writeLS(LS_PUSH_RETRY, JSON.stringify(list.slice(-20))); }
  function pushRetryDrop(q) { pushRetryWrite(pushRetryList().filter(function (e) { return e && e.q !== q; })); }
  function pushRetryPut(entry) {
    var list = pushRetryList().filter(function (e) { return e && e.q !== entry.q; });
    list.push(entry);
    pushRetryWrite(list);
  }
  var pushRetryTimer = 0, pushRetryAt = 0;
  function pushRetrySoon(ms) {
    var at = Date.now() + ms;
    if (pushRetryTimer && pushRetryAt <= at) return; // 더 이른 예약이 있으면 그대로(새 실패가 앞 알림을 자꾸 미루지 않게)
    if (pushRetryTimer) clearTimeout(pushRetryTimer);
    pushRetryAt = at;
    pushRetryTimer = setTimeout(function () { pushRetryTimer = 0; pushRetryRun(); }, ms);
  }
  /* 대기 중인 알림이 아직 보낼 만한지. 보내지 않을 까닭이 있으면 그 글을 돌려준다. */
  function pushRetryStale(e, now) {
    if (!e.body || e.body.room !== roomCode()) return '방이 바뀌어 보내지 않음';
    if (now - (Number(e.first) || 0) > (e.sec ? PUSH_RETRY_ITEM_MS : PUSH_RETRY_MAX_MS)) return '오래돼서 보내지 않음';
    var other = OTHER[cfg.user] || '';
    if (e.at && other && C.chatReadAt(board, other) >= e.at) return '상대가 읽어서 보내지 않음';
    if (e.sec && e.item) {
      var it = findItem(e.sec, e.item);
      if (it && it.deleted) return '지워서 보내지 않음';
      if (it && it.done) return '이미 끝나서 보내지 않음';
    }
    return '';
  }
  /* force: 네트워크·화면이 돌아온 때처럼 기다리는 시간을 건너뛰고 바로 해 볼 때 */
  function pushRetryRun(force) {
    var list = pushRetryList();
    if (!list.length || !syncConfigured()) return 0;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0; // 'online' 때 다시 부른다
    var now = Date.now(), n = 0, next = 0;
    function wait(ms) { var t = Math.max(2000, ms); if (!next || t < next) next = t; }
    list.forEach(function (e) {
      if (!e) return;
      var why = pushRetryStale(e, now);
      if (why) { pushRetryDrop(e.q); if (e.body) pushSentNote(e.body, '다시 보내기', why); return; }
      var busyLeft = (Number(e.busy) || 0) + PUSH_BUSY_MS - now;
      if (busyLeft > 0) { wait(busyLeft); return; } // 지금 보내는 중(앱이 꺼졌으면 20초 뒤 여기로 다시 온다)
      if (!force && (Number(e.due) || 0) > now) { wait(e.due - now); return; }
      if (e.sec === 'notes' && e.item && outboxHas(e.item)) { wait(5000); return; } // 채팅이 아직 서버에 없다 → 올라간 다음에
      // 오래 끊겼다 돌아왔으면 먼저 맞춰서 '상대가 읽었나·지웠나'를 안 다음에 보낸다
      if (now - (Number(e.first) || 0) > 60000 && sync.state !== 'live') { wait(3000); return; }
      n++;
      postNotifyRoom(e.body, false, '다시 보냄(' + ((Number(e.tries) || 0) + 1) + '번째)',
        { q: e.q, at: e.at, first: e.first, tries: (Number(e.tries) || 0) + 1, sec: e.sec, item: e.item });
    });
    if (next) pushRetrySoon(Math.min(next, 300000));
    return n;
  }

  /* via: 어떻게 보냈나(기록용)
     retry: 다시 보내기 정보(at = 채팅 시각, first = 처음 시도, tries, sec·item = 어느 항목의 알림인지, q = 대기열 이름) */
  function postNotifyRoom(body, keepalive, via, retry) {
    var opts = { method: 'POST', headers: sbHeaders(), body: JSON.stringify(body) };
    if (keepalive) opts.keepalive = true; // v1.9.20: 앱을 내리는 순간에 보내도 끝까지 가게
    var id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var entry = { id: id, t: Date.now(), title: pushLogTitle(body), via: via || '바로', r: '보내는 중…' };
    pushSentPut(entry);
    var kept = body;
    if (body && C.isDataPhoto(body.photo)) { // 큰 사진 글자(data URL)는 폰 저장 공간에 쌓지 않는다
      kept = {};
      Object.keys(body).forEach(function (k) { if (k !== 'photo') kept[k] = body[k]; });
    }
    var tries = (retry && retry.tries) || 1;
    var wait = { q: (retry && retry.q) || id, body: kept, at: (retry && retry.at) || 0, first: (retry && retry.first) || entry.t, tries: tries,
      sec: (retry && retry.sec) || '', item: (retry && retry.item) || '', busy: entry.t };
    /* v1.9.48: 보내기 전에 먼저 적어 둔다 — 보내는 도중 앱이 꺼져도 다음에 열 때 이어서 보낸다.
       (앱을 내리며 보내는 keepalive는 브라우저가 끝까지 보내 주므로 실패했을 때만 적는다) */
    if (!keepalive) pushRetryPut(wait);
    function again(limited) {
      if (limited && tries >= PUSH_RETRY_TRIES) { pushRetryDrop(wait.q); return ' · 그만 시도'; }
      wait.busy = 0;
      wait.due = Date.now() + PUSH_RETRY_WAITS[Math.min(tries, PUSH_RETRY_WAITS.length) - 1];
      pushRetryPut(wait);
      pushRetrySoon(wait.due - Date.now());
      return ' · 나중에 다시 보냄';
    }
    return fetchJSON(sbBase() + '/functions/v1/notify-room', opts, 15000).then(function (res) {
      var tail = '';
      if (res && !res.ok && res.status >= 500) tail = again(true);
      else pushRetryDrop(wait.q);
      entry.r = notifyResultText(res) + tail;
      pushSentPut(entry);
      return res;
    }, function (err) {
      entry.r = '네트워크 실패(' + String((err && err.message) || err || '').slice(0, 30) + ')' + again(false);
      pushSentPut(entry);
      return null;
    });
  }

  /* ---- v1.9.20: 상대가 지금 앱을 보고 있으면 채팅 알림을 잠깐 미룬다 ----
     상대가 앱 화면을 보고 있는데(접속 중) 채팅 알림까지 오면 폰에 알림이 계속 쌓인다(특히 아이폰은
     앱이 알림을 지우지 못해 그대로 남는다). 그래서 상대가 접속 중이면 알림을 바로 보내지 않고 들고 있다가:
       · 상대가 그 채팅을 읽으면(읽음 표시) → 보내지 않음
       · 상대가 앱을 떠나면(접속 끊김) → 그때 보냄
       · 2분이 지나도록 안 읽었으면 → 보냄(접속 표시가 늦게 꺼지는 경우 대비)
       · 내가 앱을 내리면(화면 숨김·닫기) → 들고 있던 것을 바로 보냄(keepalive)
     반응 알림은 상대가 접속 중이면 보내지 않는다(화면에서 바로 보인다). */
  var PUSH_HOLD_MAX_MS = 120000, PUSH_HOLD_TICK_MS = 1500;
  var pushHold = { q: [], timer: 0 };
  function peerInApp() { return pushHold.force !== undefined ? !!pushHold.force : (rt.state === 'joined' && rtPeerOnline()); }
  function pushHoldTick() {
    var now = Date.now(), other = OTHER[cfg.user] || '', online = peerInApp();
    var readAt = other ? C.chatReadAt(board, other) : 0;
    pushHold.q = pushHold.q.filter(function (h0) {
      if (h0.at && readAt >= h0.at) { pushSentNote(h0.body, '미룸', '상대가 읽어서 보내지 않음'); return false; } // 읽었음 → 안 보냄
      if (!online || now - h0.queued >= PUSH_HOLD_MAX_MS) { postNotifyRoom(h0.body, false, online ? '미룬 뒤(2분)' : '미룬 뒤(상대 나감)', { at: h0.at, sec: 'notes', item: h0.item }); return false; }
      return true;
    });
    if (!pushHold.q.length && pushHold.timer) { clearInterval(pushHold.timer); pushHold.timer = 0; }
  }
  function pushHoldAdd(body, at, item) {
    pushHold.q.push({ body: body, at: at || 0, item: item || '', queued: Date.now() });
    if (!pushHold.timer) pushHold.timer = setInterval(pushHoldTick, PUSH_HOLD_TICK_MS);
  }
  function pushHoldFlush() {
    if (!pushHold.q.length) return 0;
    var other = OTHER[cfg.user] || '', readAt = other ? C.chatReadAt(board, other) : 0, n = 0;
    pushHold.q.forEach(function (h0) {
      if (h0.at && readAt >= h0.at) { pushSentNote(h0.body, '미룸', '상대가 읽어서 보내지 않음'); return; }
      postNotifyRoom(h0.body, true, '미룬 뒤(내가 앱을 내림)', { at: h0.at, sec: 'notes', item: h0.item }); n++;
    });
    pushHold.q = [];
    if (pushHold.timer) { clearInterval(pushHold.timer); pushHold.timer = 0; }
    return n;
  }

  function notifyOthers(sec, item) {
    if (!syncConfigured()) return;
    var msg = pushMessageFor(sec, item);
    if (!msg) return;
    var body = {
      room: roomCode(),
      exclude_endpoint: (push.sub && push.sub.endpoint) || '',
      title: msg.title,
      body: msg.body,
      tag: msg.tag,
      url: msg.url
    };
    // v1.8.9: 사진이 있으면 서버가 짧은 주소의 미리보기(image)로 바꿔 보낸다.
    //   (data URL을 push payload에 직접 넣으면 4KB 제한을 넘으므로 서버에 맡긴다)
    // v1.8.58: Storage 주소(https)도 보낸다 — notify-room이 그 공개 주소(썸네일이 있으면 썸네일)를 알림 사진으로 쓴다.
    //   (예전 notify-room은 주소를 무시하고 사진 없이 보낸다)
    var photo = C.safePhoto(item && item.photo);
    if (C.isDataPhoto(photo) || C.isPhotoUrl(photo)) body.photo = photo;
    var chatAt = sec === 'notes' ? Math.floor(Number(item.createdAt) || Date.now()) : 0;
    if (sec === 'notes' && peerInApp()) { pushHoldAdd(body, chatAt, item.id); return; } // v1.9.20
    postNotifyRoom(body, false, '바로', { at: chatAt, sec: sec, item: String((item && item.id) || '') }); // v1.9.47: 실패하면 다시 보낼 때 '읽었나'를 본다
  }

  /* v1.8.19: 상대 쪽지에 새 반응을 달거나 다른 이모지로 바꿨을 때만 상대 폰으로 알린다.
     - 취소할 때는 보내지 않는다(알림만 늘고 알 내용이 없다).
     - 내가 쓴 쪽지의 반응은 상대에게 알릴 일이 없다. */
  function notifyReaction(item, emoji) {
    if (!syncConfigured() || !item) return;
    if (item.author === cfg.user) return;
    var msg = pushMessageForReaction(item, emoji);
    if (!msg) return;
    if (peerInApp()) return; // v1.9.20: 상대가 앱을 보고 있으면 반응은 화면으로 충분
    postNotifyRoom({
      room: roomCode(),
      exclude_endpoint: (push.sub && push.sub.endpoint) || '',
      title: msg.title,
      body: msg.body,
      tag: msg.tag,
      url: msg.url
    });
  }

  /* ================= 오늘의 질문 (v1.9.1) =================
     채팅 탭 맨 위의 띠 → 질문 시트. 질문은 날짜로 정해지고(core.dailyQuestion), 답은 서버 표
     couple_answers(schema.sql 18)에 사람별로 둔다. 보드 JSON에 넣지 않아 동기화 전송량이 늘지 않는다.
       · 받기: 마지막으로 받은 시각 이후에 바뀐 답만(dory_answers_since). 채팅 탭에 들어올 때·화면 복귀·
         상대 신호(실시간 'qa')·알림을 받을 때. 20초 안에 다시 부르지 않는다.
       · 내가 그날 답하기 전에는 서버가 상대 답 글을 주지 않는다(answered만). 답하면 그날 두 답이 온다.
       · 폰에는 받은 답을 남겨 두어(LS_QA) 오프라인에서도 지난 답을 본다. */
  var LS_QA = 'couple-board:qa:v1';
  var QA_FETCH_GAP_MS = 20000;
  var QA_PAST_PAGE = 30;
  var qa = { room: '', since: '', rows: {}, busy: false, lastFetch: 0, open: false, view: '', filter: 'all',
    editing: '', saving: false, err: '', pastMax: QA_PAST_PAGE, drafts: {} };

  function qaPartner() { return cfg.user === '도리' ? '모고도리' : '도리'; }
  function qaLoad() {
    var raw = readLS(LS_QA), d = null;
    try { d = raw ? JSON.parse(raw) : null; } catch (e) { d = null; }
    qa.room = d && typeof d.room === 'string' ? d.room : '';
    qa.since = d && typeof d.since === 'string' ? d.since : '';
    qa.rows = d && d.rows && typeof d.rows === 'object' ? d.rows : {};
    qaCheckRoom();
  }
  function qaStore() {
    try { writeLS(LS_QA, JSON.stringify({ room: qa.room, since: qa.since, rows: qa.rows })); } catch (e) { /* 저장 공간이 없으면 다음에 다시 받는다 */ }
  }
  /* 방을 바꾸면 예전 방의 답은 버리고 처음부터 받는다 */
  function qaCheckRoom() {
    var room = syncConfigured() ? roomCode() : '';
    if (qa.room === room) return;
    qa.room = room; qa.since = ''; qa.rows = {}; qa.lastFetch = 0;
    qaStore();
  }
  /* 서버 행을 폰 기록에 합친다. 가린 답(answer 없음)은 '답했음'만 남긴다. */
  function qaApply(list) {
    var changed = 0;
    (Array.isArray(list) ? list : []).forEach(function (r) {
      if (!r || !r.day || (r.user_name !== '모고도리' && r.user_name !== '도리')) return;
      var day = String(r.day).slice(0, 10);
      var row = qa.rows[day] || (qa.rows[day] = {});
      var prev = row[r.user_name];
      var text = (r.answer === null || r.answer === undefined) ? null : String(r.answer);
      if (text === null && prev && prev.a && prev.u === r.updated_at) text = prev.a;
      row[r.user_name] = { a: text, h: r.heart === true, q: String(r.qid || ''), u: String(r.updated_at || '') };
      if (r.updated_at && (!qa.since || String(r.updated_at) > qa.since)) qa.since = String(r.updated_at);
      changed++;
    });
    if (changed) qaStore();
    return changed;
  }
  function qaSinceArg() {
    if (!qa.since) return null;
    var t = Date.parse(qa.since);
    // 거의 같은 순간에 커밋된 행을 놓치지 않게 1초 겹쳐 받는다(같은 행은 덮어쓸 뿐)
    return isFinite(t) ? new Date(t - 1000).toISOString() : null;
  }
  function qaServerMissing(res) {
    var body = res && res.data, msg = String((body && (body.message || body.hint)) || '').toLowerCase();
    return res && (res.status === 404 || (body && body.code === 'PGRST202') || msg.indexOf('could not find the function') >= 0);
  }
  function qaFetch(force) {
    if (!syncConfigured()) return Promise.resolve(false);
    qaCheckRoom();
    if (qa.busy) return Promise.resolve(false);
    if (!force && Date.now() - qa.lastFetch < QA_FETCH_GAP_MS) return Promise.resolve(false);
    qa.busy = true;
    qa.lastFetch = Date.now();
    var room = roomCode();
    return rpcCall('dory_answers_since', { p_room: room, p_user: cfg.user, p_since: qaSinceArg() }, 12000).then(function (res) {
      qa.busy = false;
      if (room !== roomCode()) return false;
      if (!res.ok) { qa.err = qaServerMissing(res) ? 'server' : 'net'; renderQa(); return false; }
      qa.err = '';
      qaApply(res.data);
      renderQa();
      return true;
    }, function () { qa.busy = false; qa.err = 'net'; renderQa(); return false; });
  }

  /* 그날 질문: 이미 답이 있으면 그 답이 가리킨 질문(목록이 바뀌어도 그대로), 없으면 날짜로 */
  function qaQuestionFor(day) {
    var q = C.dailyQuestion(day, board.anniversaries);
    var row = qa.rows[day] || {};
    var a = row[cfg.user] || row[qaPartner()];
    var saved = a && a.q ? C.qaQuestionText(a.q) : '';
    if (saved && a.q !== q.id) { q.id = a.q; q.text = saved; }
    return q;
  }
  function qaDayLabel(day) {
    var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || '');
    if (!p) return '';
    var wd = '일월화수목금토'.charAt(new Date(Number(p[1]), Number(p[2]) - 1, Number(p[3])).getDay());
    return Number(p[2]) + '월 ' + Number(p[3]) + '일 (' + wd + ')';
  }
  function qaState(day) {
    var row = qa.rows[day] || {};
    var me = row[cfg.user], you = row[qaPartner()];
    return { me: me || null, you: you || null, both: !!(me && you) };
  }

  /* ---- 채팅 탭 띠 ---- */
  function renderQaBar() {
    var bar = $id('qaBar');
    if (!bar) return;
    var today = C.todayKey();
    var q = qaQuestionFor(today), st = qaState(today);
    setEditText('qaBarText', q.text);
    var pill = $id('qaBarPill');
    if (!pill) return;
    var txt = '', cls = '';
    if (st.both) { txt = '둘 다 답함'; cls = 'done'; }
    else if (st.you && !st.me) { txt = qaPartner() + ' 답함'; cls = 'new'; }
    else if (st.me) { txt = '기다리는 중'; cls = 'wait'; }
    pill.textContent = txt;
    pill.hidden = !txt;
    pill.className = 'qa-pill ' + cls;
    // v1.9.39: 내가 답한 날은 띠를 작은 칩으로 접어 채팅 자리를 넓힌다(누르면 그대로 시트)
    bar.classList.toggle('mini', !!st.me);
    bar.setAttribute('aria-label', st.me ? '오늘의 질문 · ' + txt : '오늘의 질문 · ' + q.text);
    if ($id('todayQa')) renderTodayQa(today); // v1.9.17: 오늘 탭 질문 카드도
  }

  /* ---- 시트 ---- */
  function qaOpen(day) {
    var wasOpen = qa.open;
    qa.open = true;
    qa.view = day || C.todayKey();
    qa.editing = '';
    qa.pastMax = QA_PAST_PAGE;
    renderQaSheet();
    var sheet = $id('qaSheet'), back = $id('qaBackdrop');
    if (sheet) { sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false'); }
    if (back) back.classList.add('open');
    document.body.style.overflow = 'hidden';
    if (!wasOpen) backOpen('qa', qaClose);
    qaFetch(true);
    return true;
  }
  function qaClose(fromBack) {
    if (qa.open && fromBack !== true) backClosed('qa');
    qa.open = false;
    var sheet = $id('qaSheet'), back = $id('qaBackdrop');
    if (sheet) { sheet.classList.remove('open'); sheet.setAttribute('aria-hidden', 'true'); }
    if (back) back.classList.remove('open');
    document.body.style.overflow = '';
    maybeApplyPendingUpdate();
    return true;
  }
  function renderQa() {
    renderQaBar();
    if (qa.open) renderQaSheet();
  }
  function qaAnswerBlock(who, a, isMe, day, st) {
    var head = h('div', { className: 'qa-who' }, [
      h('i', { className: 'odot ' + ownerClass(who), attrs: { 'aria-hidden': 'true' } }),
      h('span', { text: who + (isMe ? ' (나)' : '') })
    ]);
    if (!a) {
      return h('div', { className: 'qa-ans empty' }, [head, h('p', { className: 'qa-text muted', text: isMe ? '' : '아직 답하지 않았어요' })]);
    }
    if (a.a === null) {
      return h('div', { className: 'qa-ans locked' }, [
        head,
        h('p', { className: 'qa-text blur', attrs: { 'aria-hidden': 'true' }, text: '답을 남겼어요 · 답을 남겼어요 · 답을 남겼어요' }),
        h('p', { className: 'qa-lock', text: '🔒 내 답을 쓰면 열려요' })
      ]);
    }
    var tail = null;
    if (!isMe && st.me) {
      tail = h('button', {
        className: 'qa-heart', text: a.h ? '❤️' : '🤍',
        attrs: { type: 'button', id: 'qaHeart', 'aria-pressed': a.h ? 'true' : 'false', 'aria-label': a.h ? '하트 빼기' : '하트 누르기' },
        on: { click: function () { qaHeart(day, !a.h); } }
      });
    } else if (isMe && a.h) {
      tail = h('span', { className: 'qa-got', text: '❤️', attrs: { 'aria-label': qaPartner() + '가 하트를 눌렀어요' } });
    }
    if (tail) head.appendChild(tail);
    var kids = [head, h('p', { className: 'qa-text', text: a.a })];
    if (isMe) {
      kids.push(h('button', {
        className: 'qa-edit', text: '수정',
        attrs: { type: 'button', id: 'qaEdit' },
        on: { click: function () { qa.editing = day; qa.drafts[day] = a.a; renderQaSheet(); var t = $id('qaInput'); if (t) { try { t.focus(); } catch (e) { /* 무시 */ } } } }
      }));
    }
    return h('div', { className: 'qa-ans' + (isMe ? ' mine' : '') }, kids);
  }
  /* v1.9.52: 답을 쓰는 중이면(같은 날) 입력칸은 그대로 두고 둘레만 바꾼다 — 창을 열 때 부른 서버 답이 늦게 오거나
     상대가 답하면 다시 그려지는데, 그때마다 입력칸을 새로 만들어 키보드가 내려갔다. */
  function renderQaSheet() {
    var body = $id('qaBody'), ta = $id('qaInput');
    if (!body) return;
    if (typingIn(ta) && ta.getAttribute('data-day') === (qa.view || C.todayKey())) {
      var next = h('div'), sc = body.scrollTop !== undefined && body.closest ? body.closest('.sheet') : null, top = sc ? sc.scrollTop : 0;
      drawQaSheet(next);
      var mark = next.querySelector('#qaInput');
      if (mark && fillAround(body, next, ta, mark)) { if (sc) sc.scrollTop = top; return; }
    }
    clear(body);
    drawQaSheet(body);
  }
  function drawQaSheet(body) {
    var today = C.todayKey();
    var day = qa.view || today;
    var q = qaQuestionFor(day), st = qaState(day);
    var streak = C.qaStreak(qa.rows, today);
    setEditText('qaStreak', streak > 0 ? '연속 ' + streak + '일 🔥' : '');

    if (day !== today) {
      body.appendChild(h('button', {
        className: 'qa-back', text: '‹ 오늘 질문으로',
        attrs: { type: 'button', id: 'qaToday' },
        on: { click: function () { qa.view = today; qa.editing = ''; renderQaSheet(); } }
      }));
    }
    var card = h('div', { className: 'qa-card' + (q.special ? ' special' : '') }, [
      h('div', { className: 'qa-meta' }, [
        h('span', { className: 'qa-no', text: '#' + q.no + ' · ' + qaDayLabel(day) }),
        h('span', { className: 'qa-cat', text: q.cat })
      ]),
      h('h3', { className: 'qa-q', attrs: { id: 'qaQuestion' }, text: q.text })
    ]);
    var partner = qaPartner();
    card.appendChild(qaAnswerBlock(partner, st.you, false, day, st));
    var writing = !st.me || qa.editing === day;
    if (st.me && !writing) card.appendChild(qaAnswerBlock(cfg.user, st.me, true, day, st));
    if (writing) {
      if (!syncConfigured()) {
        card.appendChild(h('p', { className: 'qa-note', text: '⚙️ 설정에서 실시간 동기화를 켜면 둘이 함께 답할 수 있어요.' }));
      } else if (qa.err === 'server') {
        card.appendChild(h('p', { className: 'qa-note', text: '서버 준비(SQL 18절)가 아직이에요. 준비되면 답할 수 있어요.' }));
      } else {
        if (st.you && st.you.a === null) card.appendChild(h('p', { className: 'qa-hint', text: '내 답을 쓰면 ' + partner + '의 답이 열려요' }));
        var ta = h('textarea', {
          className: 'qa-input',
          attrs: { id: 'qaInput', 'data-day': day, name: 'search_qa_answer', autocomplete: 'off', rows: 3, maxlength: 500, placeholder: '내 답 쓰기…', 'aria-label': '내 답', value: qa.drafts[day] || '' },
          on: { input: function () { qa.drafts[day] = this.value; } }
        });
        var row = h('div', { className: 'qa-actions' }, [
          qa.editing === day ? h('button', {
            className: 'btn ghost small', text: '취소',
            attrs: { type: 'button', id: 'qaCancel' },
            on: { click: function () { qa.editing = ''; delete qa.drafts[day]; renderQaSheet(); } }
          }) : null,
          h('button', {
            className: 'btn primary qa-submit', text: qa.saving ? '보내는 중…' : (st.me ? '저장' : (st.you ? '답하고 열어보기' : '답하기')),
            attrs: { type: 'button', id: 'qaSubmit', disabled: qa.saving },
            on: { click: function () { qaSubmit(day, q); } }
          })
        ]);
        card.appendChild(ta);
        card.appendChild(row);
      }
    }
    if (qa.err === 'net' && syncConfigured()) card.appendChild(h('p', { className: 'qa-note', text: '서버와 연결하지 못했어요. 잠시 뒤 다시 열어 주세요.' }));
    body.appendChild(card);

    /* 지난 질문 */
    var startKey = C.QA_START, days = [];
    for (var k = C.addDaysKey(today, -1); k >= startKey && days.length < 400; k = C.addDaysKey(k, -1)) days.push(k);
    if (!days.length) return;
    body.appendChild(h('p', { className: 'qa-sub', text: '지난 질문' }));
    var cats = ['all'];
    days.forEach(function (d) { var c = qaQuestionFor(d).cat; if (cats.indexOf(c) < 0) cats.push(c); });
    body.appendChild(h('div', { className: 'seg qa-filter', attrs: { role: 'group', 'aria-label': '분류' } }, cats.map(function (c) {
      return h('button', {
        text: c === 'all' ? '전체' : c,
        attrs: { type: 'button', 'data-qcat': c, 'aria-pressed': qa.filter === c ? 'true' : 'false' },
        on: { click: function () { qa.filter = c; qa.pastMax = QA_PAST_PAGE; renderQaSheet(); } }
      });
    })));
    var list = h('div', { className: 'qa-past', attrs: { id: 'qaPast' } });
    var shown = 0, total = 0;
    days.forEach(function (d) {
      var dq = qaQuestionFor(d);
      if (qa.filter !== 'all' && dq.cat !== qa.filter) return;
      total++;
      if (shown >= qa.pastMax) return;
      shown++;
      var s = qaState(d);
      var stTxt = s.both ? '둘 다 답함' : s.me ? '나만 답함' : s.you ? qaPartner() + '만 답함' : '아직';
      list.appendChild(h('button', {
        className: 'qa-past-row' + (s.both ? ' both' : ''),
        attrs: { type: 'button', 'data-qday': d },
        on: { click: function () { qa.view = d; qa.editing = ''; renderQaSheet(); var sb = $id('qaSheet'); var sc = sb && sb.querySelector ? sb.querySelector('.body') : null; if (sc) sc.scrollTop = 0; } }
      }, [
        h('span', { className: 'qa-past-q', text: dq.text }),
        h('small', { text: qaDayLabel(d) + ' · ' + stTxt }),
        h('span', { className: 'edit-chev', text: '›', attrs: { 'aria-hidden': 'true' } })
      ]));
    });
    body.appendChild(list);
    if (total > shown) {
      body.appendChild(h('button', {
        className: 'btn ghost small qa-more', text: '더 보기 (' + (total - shown) + ')',
        attrs: { type: 'button', id: 'qaMore' },
        on: { click: function () { qa.pastMax += QA_PAST_PAGE; renderQaSheet(); } }
      }));
    }
  }

  function qaSubmit(day, q) {
    var text = C.normQaAnswer(qa.drafts[day] || ($id('qaInput') && $id('qaInput').value) || '');
    if (!text) { toast('답을 적어 주세요'); return Promise.resolve(false); }
    if (!syncConfigured() || qa.saving) return Promise.resolve(false);
    var first = !qaState(day).me;
    qa.saving = true;
    renderQaSheet();
    var room = roomCode();
    return rpcCall('dory_answer_save', { p_room: room, p_day: day, p_user: cfg.user, p_qid: q.id, p_answer: text }, 12000).then(function (res) {
      qa.saving = false;
      if (!res.ok) {
        qa.err = qaServerMissing(res) ? 'server' : '';
        toast(friendlyError(res.status, res.data));
        renderQa();
        return false;
      }
      qa.err = '';
      qaApply(res.data);
      qa.editing = '';
      delete qa.drafts[day];
      renderQa();
      rtBroadcast('qa', { user: cfg.user, day: day });
      if (first) qaNotify(day, q);
      toast(first ? '답을 남겼어요' : '고쳤어요');
      return true;
    }, function () {
      qa.saving = false;
      toast('보내지 못했어요. 인터넷 연결을 확인해 주세요');
      renderQa();
      return false;
    });
  }
  function qaHeart(day, on) {
    if (!syncConfigured()) return Promise.resolve(false);
    return rpcCall('dory_answer_heart', { p_room: roomCode(), p_day: day, p_user: cfg.user, p_on: !!on }, 12000).then(function (res) {
      if (!res.ok) { toast(friendlyError(res.status, res.data)); return false; }
      qaApply(res.data);
      renderQa();
      rtBroadcast('qa', { user: cfg.user, day: day });
      return true;
    }, function () { toast('보내지 못했어요'); return false; });
  }
  /* 상대 폰으로 '답했어요' 알림(그날 처음 답할 때만) */
  function qaNotify(day, q) {
    if (!syncConfigured()) return;
    var you = qaState(day).you;
    postNotifyRoom({
      room: roomCode(),
      exclude_endpoint: (push.sub && push.sub.endpoint) || '',
      title: '💬 ' + cfg.user + ' · 오늘의 질문에 답했어요',
      body: (you ? '이제 서로의 답을 볼 수 있어요 · ' : '답하면 볼 수 있어요 · ') + String(q.text || '').slice(0, 60),
      tag: 'dory-qa-' + day,
      url: './#tab=notes&qa=1'
    });
  }
  function rtOnPeerQa(data) {
    if (String((data && data.user) || '') === cfg.user) return false;
    qaFetch(true);
    return true;
  }

  /* ================= 미니게임 (v1.9.4) =================
     채팅 탭 머리의 🎮 버튼 → 미니게임 시트. 게임 놀이는 games.js(DoryGames), 승패 세기는 core(gameDayResult·gameTally).
     점수는 couple_scores(schema.sql 19절)에 '방·날짜·사람·게임'마다 그날 최고 점수 한 줄만 둔다.
       · 그날 내 기록을 넘을 때만 서버에 보낸다(판마다 보내지 않음). 못 보내면 폰에 들고 있다가(LS_GAME pending) 다음에 보낸다.
       · 받기: 마지막으로 받은 시각 이후 바뀐 줄만(dory_scores_since). 시트를 열 때·채팅 탭·화면 복귀(20초 간격)·상대 신호('game').
       · 내가 그 게임에서 상대를 앞지르면 상대 폰에 알림(하루·게임마다 태그 하나라 쌓이지 않음). */
  var LS_GAME = 'couple-board:game:v1';
  var GM_FETCH_GAP_MS = 20000;
  var gm = { room: '', since: '', rows: {}, pending: {}, busy: false, flushing: false, lastFetch: 0, open: false,
    view: 'list', eng: null, err: '', last: null };

  function gmLoad() {
    var raw = readLS(LS_GAME), d = null;
    try { d = raw ? JSON.parse(raw) : null; } catch (e) { d = null; }
    gm.room = d && typeof d.room === 'string' ? d.room : '';
    gm.since = d && typeof d.since === 'string' ? d.since : '';
    gm.rows = d && d.rows && typeof d.rows === 'object' ? d.rows : {};
    gm.pending = d && d.pending && typeof d.pending === 'object' ? d.pending : {};
    gmCheckRoom();
  }
  function gmStore() {
    try { writeLS(LS_GAME, JSON.stringify({ room: gm.room, since: gm.since, rows: gm.rows, pending: gm.pending })); } catch (e) { /* 다음에 다시 받는다 */ }
  }
  /* 방을 바꾸면 예전 방 점수는 버린다. 동기화를 끈 채 이 폰에서만 한 기록(방 '')은 방이 생기면 올려 보낸다. */
  function gmCheckRoom() {
    var room = syncConfigured() ? roomCode() : '';
    if (gm.room === room) return;
    var keepLocal = gm.room === '' ? gm.pending : {};
    gm.room = room; gm.since = ''; gm.rows = {}; gm.lastFetch = 0; gm.pending = keepLocal;
    gmStore();
  }
  function gmPartner() { return cfg.user === '도리' ? '모고도리' : '도리'; }
  function gmScore(day, user, game) { return C.gameScoreOf(gm.rows, day, user, game); }
  function gmSet(day, user, game, s, u) {
    var d = gm.rows[day] || (gm.rows[day] = {});
    var p = d[user] || (d[user] = {});
    var prev = p[game];
    // 점수는 그날 올라가기만 한다: 늦게 도착한 예전 값이 더 높은 값을 덮지 않게
    if (prev && typeof prev.s === 'number' && prev.s > s) { if (u) prev.u = u; return false; }
    p[game] = { s: s, u: u || (prev && prev.u) || '' };
    return true;
  }
  function gmApply(list) {
    var n = 0;
    (Array.isArray(list) ? list : []).forEach(function (r) {
      if (!r || !r.day || (r.user_name !== '모고도리' && r.user_name !== '도리') || !C.gameInfo(r.game)) return;
      var day = String(r.day).slice(0, 10);
      gmSet(day, r.user_name, r.game, C.normGameScore(r.score), String(r.updated_at || ''));
      if (r.updated_at && (!gm.since || String(r.updated_at) > gm.since)) gm.since = String(r.updated_at);
      n++;
    });
    if (n) gmStore();
    return n;
  }
  function gmSinceArg() {
    if (!gm.since) return null;
    var t = Date.parse(gm.since);
    return isFinite(t) ? new Date(t - 1000).toISOString() : null;
  }
  function gmFetch(force) {
    if (!syncConfigured()) return Promise.resolve(false);
    gmCheckRoom();
    if (gm.busy) return Promise.resolve(false);
    if (!force && Date.now() - gm.lastFetch < GM_FETCH_GAP_MS) return Promise.resolve(false);
    gm.busy = true;
    gm.lastFetch = Date.now();
    var room = roomCode();
    return rpcCall('dory_scores_since', { p_room: room, p_since: gmSinceArg() }, 12000).then(function (res) {
      gm.busy = false;
      if (room !== roomCode()) return false;
      if (!res.ok) { gm.err = qaServerMissing(res) ? 'server' : 'net'; renderGame(); return false; }
      gm.err = '';
      gmApply(res.data);
      renderGame();
      gmFlush();
      return true;
    }, function () { gm.busy = false; gm.err = 'net'; renderGame(); return false; });
  }
  /* 한 판이 끝났을 때: 그날 내 기록을 넘었으면 적고 보낸다. 돌려주는 값: 새 기록인가 */
  function gmRecord(game, score) {
    var day = C.todayKey(), me = cfg.user;
    score = C.normGameScore(score);
    var prev = gmScore(day, me, game), you = gmScore(day, gmPartner(), game);
    if (prev !== null && score <= prev) return false;
    gmSet(day, me, game, score, '');
    // 앞지른 순간이면(상대 기록이 있고, 전에는 못 넘었는데 이제 넘음) 상대에게 알릴 것
    var lead = you !== null && (prev === null || prev <= you) && score > you;
    var key = day + '|' + game, old = gm.pending[key];
    gm.pending[key] = { s: Math.max(score, old ? old.s : 0), lead: !!(lead || (old && old.lead)) };
    gmStore();
    renderGameBtn();
    gmFlush();
    return true;
  }
  function gmFlush() {
    if (!syncConfigured() || gm.flushing) return Promise.resolve(false);
    gmCheckRoom();
    var keys = Object.keys(gm.pending);
    if (!keys.length) return Promise.resolve(true);
    gm.flushing = true;
    var room = roomCode();
    function next(i) {
      if (i >= keys.length) { gm.flushing = false; gmStore(); renderGame(); return Promise.resolve(true); }
      var key = keys[i], p = gm.pending[key], parts = key.split('|');
      if (!p || !C.gameInfo(parts[1]) || !C.parseDateKey(parts[0])) { delete gm.pending[key]; return next(i + 1); }
      return rpcCall('dory_score_save', { p_room: room, p_day: parts[0], p_user: cfg.user, p_game: parts[1], p_score: p.s }, 12000).then(function (res) {
        if (room !== roomCode()) { gm.flushing = false; return false; }
        if (!res.ok) {
          var msg = String((res.data && res.data.message) || '');
          // 지난 날(서버가 받지 않음)·깨진 값은 버리고, 그 밖(서버 준비 전·연결)은 다음에 다시
          if (msg.indexOf('dory: day') >= 0 || msg.indexOf('dory: score') >= 0 || msg.indexOf('dory: game') >= 0) { delete gm.pending[key]; return next(i + 1); }
          if (qaServerMissing(res)) gm.err = 'server';
          gm.flushing = false; gmStore(); renderGame();
          return false;
        }
        gmApply(res.data);
        delete gm.pending[key];
        rtBroadcast('game', { user: cfg.user, day: parts[0], game: parts[1] });
        if (p.lead && parts[0] === C.todayKey()) gmNotify(parts[1], p.s);
        return next(i + 1);
      }, function () { gm.flushing = false; gmStore(); return false; });
    }
    return next(0);
  }
  function gmNotify(game, score) {
    var g = C.gameInfo(game), day = C.todayKey();
    var you = gmScore(day, gmPartner(), game);
    if (!g || you === null || score <= you) return;
    postNotifyRoom({
      room: roomCode(),
      exclude_endpoint: (push.sub && push.sub.endpoint) || '',
      title: '🎮 ' + cfg.user + ' · ' + g.name + ' ' + score + g.unit + josaRo(g.unit) + ' 앞섰어요', // v1.9.45: 층으로·문장으로
      body: gmPartner() + ' ' + you + g.unit + ' — 다시 도전해 보세요',
      tag: 'dory-game-' + day + '-' + game,
      url: './#tab=notes&game=1'
    });
  }
  function rtOnPeerGame(data) {
    if (String((data && data.user) || '') === cfg.user) return false;
    gmFetch(true);
    return true;
  }

  /* ---- 채팅 머리의 🎮 버튼: 오늘 상대가 나보다 앞선 게임이 있으면 점 ---- */
  function renderGameBtn() {
    var btn = $id('noteGameBtn');
    if (!btn) return;
    var day = C.todayKey(), me = cfg.user, you = gmPartner(), behind = false;
    C.GAMES.forEach(function (g) {
      var a = gmScore(day, me, g.id), b = gmScore(day, you, g.id);
      if (b !== null && (a === null || a < b)) behind = true;
    });
    btn.classList.toggle('has-dot', behind);
    btn.setAttribute('aria-label', behind ? '미니게임 (' + you + '가 앞선 게임이 있어요)' : '미니게임');
    if ($id('todayVs')) { renderTodayVs(day); renderTodayGames(); } // v1.9.17: 오늘 탭 대결·게임 카드도
  }
  function renderGame() {
    renderGameBtn();
    if (gm.open && gm.view === 'list') renderGameList();
  }

  /* ---- 시트 ---- */
  function gmOpen(view) {
    var wasOpen = gm.open;
    gm.open = true;
    var sheet = $id('gameSheet'), back = $id('gameBackdrop');
    if (sheet) { sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false'); }
    if (back) back.classList.add('open');
    document.body.style.overflow = 'hidden';
    if (!wasOpen) backOpen('game', gmClose);
    if (view && C.gameInfo(view)) gmPlay(view); else gmList();
    gmFetch(true);
    return true;
  }
  function gmClose(fromBack) {
    if (gm.open && fromBack !== true) backClosed('game');
    gmStopEngine();
    gm.open = false;
    gm.view = 'list';
    var sheet = $id('gameSheet'), back = $id('gameBackdrop');
    if (sheet) { sheet.classList.remove('open'); sheet.setAttribute('aria-hidden', 'true'); }
    if (back) back.classList.remove('open');
    document.body.style.overflow = '';
    maybeApplyPendingUpdate();
    return true;
  }
  function gmStopEngine() {
    if (gm.eng) { try { gm.eng.destroy(); } catch (e) { /* 무시 */ } }
    gm.eng = null;
  }
  function gmList() {
    gmStopEngine();
    gm.view = 'list';
    setEditText('h-game', '미니게임');
    renderGameList();
  }
  function gmFmt(v, unit) { return v === null || v === undefined ? '–' : v + unit; }
  function gmAvatar(who, crown) {
    return h('span', { className: 'game-ava ' + ownerClass(who) + (crown ? ' crown' : ''), attrs: { 'aria-hidden': 'true' } }, [
      crown ? h('i', { className: 'game-crown', text: '👑' }) : null,
      h('b', { text: who === '도리' ? '도' : '모' })
    ]);
  }
  function renderGameList() {
    var body = $id('gameBody');
    if (!body) return;
    body.textContent = '';
    var day = C.todayKey(), me = cfg.user, you = gmPartner();
    var res = C.gameDayResult(gm.rows, day);
    var tally = C.gameTally(gm.rows, day);
    var lead = res.played && res.winner !== '무' ? res.winner : '';
    /* 오늘의 대결 점수판 */
    var board = h('div', { className: 'game-board' }, [
      h('p', { className: 'game-board-lab', text: '오늘의 대결' }),
      h('div', { className: 'game-vs' }, [
        h('div', { className: 'game-player' }, [gmAvatar(me, lead === me), h('span', { text: me })]),
        h('b', { className: 'game-vs-score', attrs: { id: 'gameVs' }, text: res.wins[me] + ' : ' + res.wins[you] }),
        h('div', { className: 'game-player' }, [gmAvatar(you, lead === you), h('span', { text: you })])
      ]),
      h('p', { className: 'game-board-msg', attrs: { id: 'gameTodayMsg' }, text: !res.played ? '둘 다 같은 게임을 하면 승부가 나요' : (res.winner === '무' ? '지금은 비기고 있어요' : (res.winner === me ? '내가 앞서고 있어요 🎉' : you + '가 앞서고 있어요 — 역전해 봐요!')) }),
      tally.days ? h('p', { className: 'game-board-tally', attrs: { id: 'gameTally' }, text: '지난 전적  ' + me + ' ' + tally[me] + '승 · ' + you + ' ' + tally[you] + '승' + (tally['무'] ? ' · 무 ' + tally['무'] : '') }) : null
    ]);
    body.appendChild(board);
    /* 게임 카드: 오른쪽에 그 게임의 그림, 왼쪽에 이름·설명·오늘 점수 */
    var list = h('div', { className: 'game-list' });
    C.GAMES.forEach(function (g) {
      var r = res.games[g.id], a = r[me], b = r[you];
      var crownMe = r.win === me, crownYou = r.win === you;
      // v1.9.45: 영어 한 문장 카드는 글자 그림(캔버스 게임이 아님)
      var art = g.kind === 'word'
        ? h('span', { className: 'game-card-art game-word-art', attrs: { 'aria-hidden': 'true' } }, [h('i', { attrs: { lang: 'en' }, text: 'Aa' }), h('i', { text: '✍️' })])
        : h('canvas', { className: 'game-card-art', attrs: { 'aria-hidden': 'true' } });
      var best = C.gameBest(gm.rows, me, g.id);
      list.appendChild(h('button', {
        className: 'game-card game-' + g.id, attrs: { type: 'button', 'data-game': g.id, 'aria-label': g.name + ' 하기' },
        on: { click: function () { gmPlay(g.id); } }
      }, [
        art,
        h('span', { className: 'game-card-main' }, [
          h('b', { className: 'game-card-name', text: g.name }),
          h('small', { className: 'game-card-desc', text: g.desc }),
          h('span', { className: 'game-scores' }, [
            h('span', { className: 'game-sc' + (crownMe ? ' win' : ''), text: '나 ' + gmFmt(a, g.unit) + (crownMe ? ' 👑' : '') }),
            h('span', { className: 'game-sc' + (crownYou ? ' win' : ''), text: you + ' ' + gmFmt(b, g.unit) + (crownYou ? ' 👑' : '') })
          ]),
          best ? h('small', { className: 'game-card-best', text: '내 최고 ' + best + g.unit }) : null
        ]),
        h('span', { className: 'game-card-play', attrs: { 'aria-hidden': 'true' } }, [h('i', { text: '▶' })])
      ]));
      if (g.kind !== 'word' && root.DoryGames && root.DoryGames.preview) {
        // 카드가 화면에 붙은 뒤 크기를 알아야 그릴 수 있다
        setTimeout(function () { try { root.DoryGames.preview(g.id, art); } catch (e) { /* 그림 없이 */ } }, 0);
      }
    });
    // v1.9.22: 그림 퀴즈 — 점수 대결이 아니라 채팅에서 둘이 같이 하는 놀이(누르면 채팅 탭에서 그리기 시트)
    var qt = C.quizWeekTally(visible(board.notes), Date.now());
    list.appendChild(h('button', {
      className: 'game-card game-quiz', attrs: { type: 'button', 'data-game': 'quiz', 'aria-label': '그림 퀴즈 내기' },
      on: { click: function () { quizStart(); } }
    }, [
      h('span', { className: 'game-card-art game-quiz-art', attrs: { 'aria-hidden': 'true' } }, [h('i', { text: '🎨' }), h('i', { text: '✏️' })]),
      h('span', { className: 'game-card-main' }, [
        h('b', { className: 'game-card-name', text: '그림 퀴즈' }),
        h('small', { className: 'game-card-desc', text: '제시어를 그려 채팅으로 보내면 ' + you + '가 맞혀요' }),
        h('span', { className: 'game-scores' }, [
          h('span', { className: 'game-sc', text: '이번 주 나 ' + (qt[me] || 0) + '문제' }),
          h('span', { className: 'game-sc', text: you + ' ' + (qt[you] || 0) + '문제 맞힘' })
        ])
      ]),
      h('span', { className: 'game-card-play', attrs: { 'aria-hidden': 'true' } }, [h('i', { text: '▶' })])
    ]));
    body.appendChild(list);
    if (!syncConfigured()) body.appendChild(h('p', { className: 'game-note', text: '⚙️ 설정에서 실시간 동기화를 켜면 둘이 점수를 겨룰 수 있어요. 지금 기록은 이 폰에만 남아요.' }));
    else if (gm.err === 'server') body.appendChild(h('p', { className: 'game-note', text: '서버 준비(SQL 19절)가 아직이에요. 기록은 폰에 두었다가 준비되면 보내요.' }));
    else if (Object.keys(gm.pending).length && gm.err === 'net') body.appendChild(h('p', { className: 'game-note', text: '아직 못 보낸 기록이 있어요. 연결되면 저절로 보내요.' }));
    body.appendChild(h('p', { className: 'game-note', text: '날마다 게임별로 그날 기록끼리 겨뤄요(탑 쌓기는 최고 층, 영어 한 문장은 맞은 문장 수). 더 많은 게임을 이긴 사람이 그날의 승자예요.' }));
  }
  function gmPlay(id) {
    var g = C.gameInfo(id);
    if (g && g.kind === 'word') return wordPlay(g); // v1.9.45: 영어 한 문장(캔버스 게임 아님)
    if (!g || !root.DoryGames) return false;
    gmStopEngine();
    gm.view = id;
    gm.last = null;
    setEditText('h-game', g.icon + ' ' + g.name);
    var body = $id('gameBody');
    if (!body) return false;
    body.textContent = '';
    var day = C.todayKey();
    var top = h('div', { className: 'game-top' }, [
      h('button', { className: 'qa-back', text: '‹ 목록', attrs: { type: 'button', id: 'gameToList' }, on: { click: function () { gmList(); } } }),
      h('span', { className: 'game-top-sc', attrs: { id: 'gameTopScore' } })
    ]);
    body.appendChild(top);
    var canvas = h('canvas', { className: 'game-canvas', attrs: { id: 'gameCanvas', 'aria-label': g.name + ' 게임 화면' } });
    var over = h('div', { className: 'game-over', attrs: { id: 'gameOver', hidden: true } });
    var stage = h('div', { className: 'game-stage', attrs: { id: 'gameStage', role: 'button', tabindex: '0', 'aria-label': '탭' } }, [canvas, over]);
    function onDown(e) {
      if (gm.eng && gm.eng.state() === 'over') return;
      if (e && e.cancelable) e.preventDefault();
      if (gm.eng) gm.eng.tap();
    }
    // v1.9.44: 남은 게임(탑 쌓기)은 탭 하나 — 꾹 누르기(풍선)·끌기(컬링) 처리는 게임과 함께 뺐다
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('keydown', function (e) { if (e && (e.key === ' ' || e.key === 'Enter') && !e.repeat) onDown(e); });
    stage.addEventListener('contextmenu', function (e) { e.preventDefault(); }); // 길게 누를 때 메뉴가 뜨지 않게
    body.appendChild(stage);
    body.appendChild(h('p', { className: 'game-note game-desc', text: g.desc }));
    function paintTop() {
      var a = gmScore(day, cfg.user, id), b = gmScore(day, gmPartner(), id);
      var box = $id('gameTopScore');
      if (!box) return;
      box.textContent = '';
      box.setAttribute('aria-label', '오늘 나 ' + gmFmt(a, g.unit) + ', ' + gmPartner() + ' ' + gmFmt(b, g.unit));
      box.appendChild(h('span', { className: 'game-chip ' + ownerClass(cfg.user) }, [h('i', { attrs: { 'aria-hidden': 'true' } }), h('span', { text: '나 ' + gmFmt(a, g.unit) })]));
      box.appendChild(h('span', { className: 'game-chip ' + ownerClass(gmPartner()) }, [h('i', { attrs: { 'aria-hidden': 'true' } }), h('span', { text: gmPartner() + ' ' + gmFmt(b, g.unit) })]));
    }
    paintTop();
    function start() {
      gmStopEngine();
      over.hidden = true;
      over.textContent = '';
      gm.eng = root.DoryGames.create(id, canvas, {
        best: gmScore(day, cfg.user, id) ? gmScore(day, cfg.user, id) + g.unit : '',
        onEnd: function (score) {
          var prevMine = gmScore(day, cfg.user, id);
          var isBest = gmRecord(id, score);
          gm.last = { game: id, score: score, best: isBest };
          paintTop();
          var you = gmScore(day, gmPartner(), id);
          var msg = isBest ? (prevMine === null ? '오늘 첫 기록!' : '오늘 최고 기록!') : '오늘 최고는 ' + prevMine + g.unit;
          if (you !== null) msg += score > you ? ' · ' + gmPartner() + '보다 ' + (score - you) + g.unit + ' 앞서요' : (score === you ? ' · ' + gmPartner() + '와 같아요' : ' · ' + gmPartner() + ' ' + you + g.unit);
          var mineBest = gmScore(day, cfg.user, id) || 0, top = Math.max(1, mineBest, you || 0);
          function bar(who, v, isMe) {
            return h('div', { className: 'game-bar ' + ownerClass(who) }, [
              h('span', { className: 'game-bar-who', text: isMe ? '나' : who }),
              h('span', { className: 'game-bar-track' }, [h('i', { attrs: { style: 'width:' + Math.round((v || 0) / top * 100) + '%' } })]),
              h('b', { text: v === null ? '–' : v + g.unit })
            ]);
          }
          over.textContent = '';
          over.appendChild(h('div', { className: 'game-over-card' + (isBest ? ' best' : '') }, [
            h('p', { className: 'game-over-tag', text: isBest ? '🏆 ' + (prevMine === null ? '오늘 첫 기록' : '오늘 최고 기록') : '한 판 끝!' }),
            h('b', { className: 'game-over-score', text: String(score) }, [h('small', { text: g.unit })]),
            h('p', { className: 'game-over-msg', attrs: { id: 'gameOverMsg' }, text: msg }),
            h('div', { className: 'game-bars', attrs: { 'aria-hidden': 'true' } }, [bar(cfg.user, mineBest, true), bar(gmPartner(), you, false)]),
            h('div', { className: 'game-over-actions' }, [
              h('button', { className: 'btn ghost', text: '목록', attrs: { type: 'button', id: 'gameBack' }, on: { click: function () { gmList(); } } }),
              h('button', { className: 'btn primary', text: '다시 하기', attrs: { type: 'button', id: 'gameAgain' }, on: { click: function () { start(); } } })
            ])
          ]));
          // 끝나자마자 연타로 '다시 하기'가 눌리지 않게 잠깐 뒤에 보인다
          setTimeout(function () { if (gm.view === id) over.hidden = false; }, 350);
        }
      });
    }
    start();
    return true;
  }

  /* ================= 영어 한 문장 (v1.9.45) =================
     미니게임 시트의 '영어 한 문장'. 오늘의 단어(둘이 같은 단어, core.dailyWordIndex)로 문장을 쓰면
     LanguageTool 공개 서버(api.languagetool.org/v2/check)로 철자·문법을 검사한다(폰에서 바로 — 서버 함수 없음).
       · 보내기 전에 앱이 먼저 본다: 영어만·세 단어 넘게·그 단어(바뀐 꼴 포함)가 들어 있는지(core.wordSentenceProblem).
       · [검사]를 눌렀을 때만 보낸다(자동 요청 금지 — LanguageTool 이용 조건). 3초 안에 다시 누르면 기다리게 한다.
       · 결과: 고칠 곳(철자·문법 등, 누르면 고칠 말로 바뀜) · 다듬기 제안 · 그 단어 예문 두 개('이렇게도 써요').
       · 고칠 곳이 없으면 맞은 문장. 그날 맞은 문장 수가 점수 — 미니게임 점수(couple_scores, 게임 'word')로 겨룬다.
       · 쓴 문장은 이 폰에만 둔다(LS_WORD, 14일). 보드 JSON에 넣지 않는다(전송량).
     단어장 words.js(1000개)는 처음 열 때 불러온다(서비스 워커가 미리 받아 둠). */
  var LT_URL = 'https://api.languagetool.org/v2/check';
  var LT_HOME = 'https://languagetool.org';
  var LT_PRIVACY = 'https://languagetool.org/legal/privacy';
  var LS_WORD = 'couple-board:word:v1';
  var WORD_GAP_MS = 3000;
  // words.js는 app.js와 같은 캐시 번호로 부른다(버전을 올릴 때 따로 고칠 곳이 없게)
  var WORD_JS_V = (function () {
    try { var cs = document.currentScript, m = cs && /[?&]v=(\d+)/.exec(cs.src); return m ? m[1] : '0'; } catch (e) { return '0'; }
  })();
  var wd = { loading: null, day: '', off: 0, busy: false, last: 0, res: null, text: '', err: '', checked: '' };

  function wordsReady() {
    if (root.DoryWords && root.DoryWords.length) return Promise.resolve(true);
    if (wd.loading) return wd.loading;
    wd.loading = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = 'words.js?v=' + WORD_JS_V;
      s.onload = function () { resolve(!!(root.DoryWords && root.DoryWords.length)); };
      s.onerror = function () { wd.loading = null; resolve(false); };
      document.head.appendChild(s);
    });
    return wd.loading;
  }
  function wordStore() {
    var raw = readLS(LS_WORD), d = null;
    try { d = raw ? JSON.parse(raw) : null; } catch (e) { d = null; }
    return d && d.days && typeof d.days === 'object' ? d : { days: {} };
  }
  function wordSave(d) {
    var keys = Object.keys(d.days).sort(), cut = C.addDaysKey(C.todayKey(), -14);
    keys.forEach(function (k) { if (k < cut) delete d.days[k]; });
    try { writeLS(LS_WORD, JSON.stringify(d)); } catch (e) { /* 저장 못 해도 이번 화면은 그대로 */ }
  }
  function wordDay(day) {
    var d = wordStore(), x = d.days[day];
    return { off: x && x.off > 0 ? Math.floor(x.off) : 0, items: x && Array.isArray(x.items) ? x.items : [] };
  }
  function wordNorm(t) { return String(t || '').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').replace(/[.!?\s]+$/, '').trim(); }
  function wordOkCount(day) {
    var seen = {};
    wordDay(day).items.forEach(function (it) { if (it && it.ok) seen[wordNorm(it.t)] = true; });
    return Object.keys(seen).length;
  }
  function wordNow() {
    var W = root.DoryWords || [], day = C.todayKey();
    if (wd.day !== day) { wd.day = day; wd.off = wordDay(day).off; wd.res = null; wd.text = ''; wd.checked = ''; }
    var i = C.dailyWordIndex(W.length, day, wd.off);
    return i >= 0 ? C.wordEntry(W[i]) : null;
  }
  /* 받침에 따라 '로'/'으로' (ㄹ 받침은 '로') */
  function josaRo(word) {
    var c = String(word || '').slice(-1).charCodeAt(0);
    if (c < 0xac00 || c > 0xd7a3) return '로';
    var jong = (c - 0xac00) % 28;
    return jong === 0 || jong === 8 ? '로' : '으로';
  }
  function wordSpeak(text) {
    try {
      if (!root.speechSynthesis || !root.SpeechSynthesisUtterance) return false;
      root.speechSynthesis.cancel();
      var u = new root.SpeechSynthesisUtterance(text);
      u.lang = 'en-US'; u.rate = 0.9;
      root.speechSynthesis.speak(u);
      return true;
    } catch (e) { return false; }
  }
  /* LanguageTool에 한 문장 보내기 → { ok, data | status } */
  function ltCheck(text) {
    if (!root.fetch) return Promise.resolve({ ok: false, status: 0 });
    var body = 'text=' + encodeURIComponent(text) + '&language=en-US&level=picky';
    var ctl = root.AbortController ? new root.AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 15000);
    return root.fetch(LT_URL, {
      method: 'POST', body: body, signal: ctl ? ctl.signal : undefined,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }
    }).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) return { ok: false, status: r.status };
      return r.json().then(function (j) { return { ok: true, data: j }; }, function () { return { ok: false, status: -1 }; });
    }, function () { clearTimeout(timer); return { ok: false, status: 0 }; });
  }
  function wordCheck() {
    var ent = wordNow(), inp = $id('wdInput');
    if (!ent || !inp || wd.busy) return Promise.resolve(false);
    var text = String(inp.value || '').replace(/\s+/g, ' ').trim();
    var why = C.wordSentenceProblem(text, ent.w, ent.f);
    if (why) { wd.err = why; wd.res = null; wordPaintResult(ent); try { inp.focus(); } catch (e) { /* 무시 */ } return Promise.resolve(false); }
    var wait = WORD_GAP_MS - (Date.now() - wd.last);
    if (wait > 0) { wd.err = '조금만 천천히요 — ' + Math.ceil(wait / 1000) + '초 뒤에 다시 눌러 주세요'; wordPaintResult(ent); return Promise.resolve(false); }
    if (root.navigator && root.navigator.onLine === false) { wd.err = '인터넷이 연결되면 검사할 수 있어요. 쓴 문장은 그대로 둘게요.'; wd.res = null; wordPaintResult(ent); return Promise.resolve(false); }
    wd.busy = true; wd.last = Date.now(); wd.err = ''; wd.res = null; wd.checked = text;
    wordPaintResult(ent);
    return ltCheck(text).then(function (r) {
      wd.busy = false;
      if (!r.ok) {
        wd.err = r.status === 429 ? '검사 서버가 바빠요. 1분쯤 뒤에 다시 해 주세요.' : (r.status === 0 ? '검사 서버에 닿지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.' : '지금은 검사할 수 없어요(' + r.status + '). 잠시 뒤에 다시 해 주세요.');
        wordPaintResult(ent);
        return false;
      }
      var res = C.ltSplit(r.data, text);
      res.text = text;
      wd.res = res;
      var day = C.todayKey(), d = wordStore(), x = d.days[day] || (d.days[day] = { off: wd.off, items: [] });
      var dup = res.ok && x.items.some(function (it) { return it && it.ok && wordNorm(it.t) === wordNorm(text); });
      res.dup = dup;
      x.items.push({ w: ent.w, t: text, ok: res.ok, n: res.err.length, at: Date.now() });
      if (x.items.length > 60) x.items = x.items.slice(-60);
      x.off = wd.off;
      wordSave(d);
      if (res.ok && !dup) {
        var n = wordOkCount(day);
        res.count = n;
        gmRecord('word', n);
        if (inp) inp.value = '';
        wordCount();
      }
      wordPaintResult(ent);
      wordPaintTop();
      wordPaintHistory();
      return res.ok;
    });
  }
  function wordCount() {
    var inp = $id('wdInput'), c = $id('wdCount');
    if (inp && c) c.textContent = String(inp.value || '').length + '/' + C.WORD_SENT_MAX;
  }
  function wordPaintTop() {
    var box = $id('gameTopScore'), g = C.gameInfo('word'), day = C.todayKey();
    if (!box || !g) return;
    var a = gmScore(day, cfg.user, 'word'), b = gmScore(day, gmPartner(), 'word');
    box.textContent = '';
    box.setAttribute('aria-label', '오늘 나 ' + gmFmt(a, g.unit) + ', ' + gmPartner() + ' ' + gmFmt(b, g.unit));
    box.appendChild(h('span', { className: 'game-chip ' + ownerClass(cfg.user) }, [h('i', { attrs: { 'aria-hidden': 'true' } }), h('span', { text: '나 ' + gmFmt(a, g.unit) })]));
    box.appendChild(h('span', { className: 'game-chip ' + ownerClass(gmPartner()) }, [h('i', { attrs: { 'aria-hidden': 'true' } }), h('span', { text: gmPartner() + ' ' + gmFmt(b, g.unit) })]));
  }
  /* 문장 안 고칠 곳·제안 자리에 밑줄 */
  function wordMarked(text, res) {
    var marks = res.err.map(function (x) { return { at: x.at, len: x.len, cls: 'wd-bad' }; })
      .concat(res.tip.map(function (x) { return { at: x.at, len: x.len, cls: 'wd-tipmark' }; }))
      .sort(function (a, b) { return a.at - b.at; });
    var kids = [], pos = 0;
    marks.forEach(function (m) {
      if (m.at < pos || m.len <= 0) return;
      if (m.at > pos) kids.push(text.slice(pos, m.at));
      kids.push(h('mark', { className: m.cls, text: text.substr(m.at, m.len) }));
      pos = m.at + m.len;
    });
    if (pos < text.length) kids.push(text.slice(pos));
    return h('p', { className: 'wd-sent', attrs: { lang: 'en' } }, kids);
  }
  function wordIssue(x, isErr) {
    var reps = x.reps.length ? h('span', { className: 'wd-reps' }, x.reps.map(function (v) {
      return h('button', {
        className: 'wd-rep', attrs: { type: 'button', lang: 'en', 'aria-label': (x.bad || '') + ' → ' + (v || '지우기') + '로 고치기' },
        text: v === '' ? '(지우기)' : v,
        on: { click: function () { wordApply(x, v); } }
      });
    })) : null;
    return h('li', { className: 'wd-issue' + (isErr ? ' err' : ' tip') }, [
      h('span', { className: 'wd-kind', text: x.kind }),
      h('span', { className: 'wd-issue-main' }, [
        h('span', { className: 'wd-fix' }, [h('s', { attrs: { lang: 'en' }, text: x.bad || '(빈칸)' }), reps ? ' → ' : null, reps]),
        x.msg ? h('small', { className: 'wd-msg', attrs: { lang: 'en' }, text: x.msg }) : null
      ])
    ]);
  }
  /* 고칠 말 누르면: 검사한 문장에서 그 자리를 바꿔 입력칸에 넣는다(다시 검사해야 점수) */
  function wordApply(x, v) {
    var inp = $id('wdInput');
    if (!inp || !wd.res) return;
    inp.value = C.applyFix(wd.res.text, x.at, x.len, v);
    wordCount();
    wd.res = null; wd.err = '';
    var ent = wordNow();
    wordPaintResult(ent, '고쳤어요 · [검사하기]를 다시 눌러 주세요');
    try { inp.focus(); } catch (e) { /* 무시 */ }
  }
  function wordPaintResult(ent, note) {
    var box = $id('wdResult');
    if (!box) return;
    box.textContent = '';
    var btn = $id('wdCheck');
    if (btn) { btn.disabled = !!wd.busy; btn.textContent = wd.busy ? '검사 중…' : '검사하기'; }
    if (wd.busy) { box.appendChild(h('p', { className: 'wd-wait', text: 'LanguageTool로 검사하고 있어요…' })); return; }
    if (note) { box.appendChild(h('p', { className: 'wd-note', text: note })); return; }
    if (wd.err) { box.appendChild(h('p', { className: 'wd-warn', attrs: { role: 'alert' }, text: wd.err })); return; }
    var res = wd.res;
    if (!res) return;
    var head = res.ok
      ? (res.dup ? '✅ 맞았어요 · 이미 맞힌 문장이라 점수는 그대로예요' : '✅ 맞았어요!' + (res.count ? ' 오늘 ' + res.count + '문장' : ''))
      : '✏️ 고칠 곳 ' + res.err.length + '개';
    box.appendChild(h('div', { className: 'wd-res ' + (res.ok ? 'ok' : 'no'), attrs: { role: 'status' } }, [
      h('b', { className: 'wd-res-head', text: head }),
      wordMarked(res.text, res),
      res.err.length ? h('ul', { className: 'wd-issues' }, res.err.map(function (x) { return wordIssue(x, true); })) : null,
      res.tip.length ? h('p', { className: 'wd-sub', text: '💡 다듬기 제안' }) : null,
      res.tip.length ? h('ul', { className: 'wd-issues' }, res.tip.map(function (x) { return wordIssue(x, false); })) : null,
      res.ok && !res.tip.length ? h('p', { className: 'wd-note', text: '철자·문법에서 고칠 곳을 찾지 못했어요. 뜻이 자연스러운지는 아래 예문과 비교해 보세요.' }) : null
    ]));
    if (ent && ent.e.length) {
      box.appendChild(h('div', { className: 'wd-ex' }, [h('p', { className: 'wd-sub', text: '📖 이렇게도 써요' })].concat(ent.e.map(function (s) {
        var u = C.findWordUse(s, ent.w, ent.f);
        return h('p', { className: 'wd-ex-s', attrs: { lang: 'en' } }, u ? [s.slice(0, u.at), h('b', { text: s.substr(u.at, u.len) }), s.slice(u.at + u.len)] : [s]);
      }))));
    }
  }
  function wordPaintHistory() {
    var box = $id('wdHist');
    if (!box) return;
    box.textContent = '';
    var items = wordDay(C.todayKey()).items.slice().reverse().slice(0, 12);
    if (!items.length) return;
    box.appendChild(h('p', { className: 'wd-sub', text: '오늘 쓴 문장' }));
    box.appendChild(h('ul', { className: 'wd-hist' }, items.map(function (it) {
      return h('li', { className: it.ok ? 'ok' : 'no' }, [
        h('span', { className: 'wd-hist-i', attrs: { 'aria-label': it.ok ? '맞음' : '고칠 곳 있음' }, text: it.ok ? '✅' : '✏️' }),
        h('span', { attrs: { lang: 'en' }, text: String(it.t || '') }),
        h('small', { text: String(it.w || '') })
      ]);
    })));
  }
  function wordNext() {
    var day = C.todayKey(), d = wordStore(), x = d.days[day] || (d.days[day] = { off: 0, items: [] });
    wd.off = (wd.off || 0) + 1;
    x.off = wd.off;
    wordSave(d);
    wd.res = null; wd.err = '';
    var inp = $id('wdInput');
    if (inp) inp.value = '';
    wordPaintCard();
  }
  function wordPaintCard() {
    var ent = wordNow(), box = $id('wdCard'), inp = $id('wdInput');
    if (!box) return;
    box.textContent = '';
    if (!ent) { box.appendChild(h('p', { className: 'wd-warn', text: '단어장을 불러오지 못했어요. 인터넷을 확인해 주세요.' })); return; }
    box.appendChild(h('div', { className: 'wd-card-top' }, [
      h('span', { className: 'wd-label', text: wd.off ? '연습 단어 ' + (wd.off + 1) : '오늘의 단어' }),
      h('button', { className: 'wd-more', attrs: { type: 'button', id: 'wdNext' }, text: '다른 단어 ›', on: { click: wordNext } })
    ]));
    box.appendChild(h('div', { className: 'wd-word-row' }, [
      h('b', { className: 'wd-word', attrs: { lang: 'en', id: 'wdWord' }, text: ent.w }),
      root.speechSynthesis ? h('button', { className: 'wd-say', attrs: { type: 'button', 'aria-label': ent.w + ' 발음 듣기' }, text: '🔊', on: { click: function () { wordSpeak(ent.w); } } }) : null
    ]));
    box.appendChild(h('p', { className: 'wd-mean' }, [ent.pos ? h('span', { className: 'wd-pos', text: ent.pos }) : null, ent.k]));
    if (inp) inp.setAttribute('placeholder', ent.w + ' — 이 단어로 영어 문장을 써 보세요');
    wordPaintResult(ent);
  }
  function wordPlay(g) {
    gmStopEngine();
    gm.view = g.id;
    gm.last = null;
    setEditText('h-game', g.icon + ' ' + g.name);
    var body = $id('gameBody');
    if (!body) return false;
    body.textContent = '';
    body.appendChild(h('div', { className: 'game-top' }, [
      h('button', { className: 'qa-back', text: '‹ 목록', attrs: { type: 'button', id: 'gameToList' }, on: { click: function () { gmList(); } } }),
      h('span', { className: 'game-top-sc', attrs: { id: 'gameTopScore' } })
    ]));
    wordPaintTop();
    var card = h('div', { className: 'wd-card', attrs: { id: 'wdCard' } }, [h('p', { className: 'wd-wait', text: '단어장을 여는 중…' })]);
    body.appendChild(card);
    var inp = h('textarea', {
      className: 'wd-input', attrs: { id: 'wdInput', rows: '3', maxlength: String(C.WORD_SENT_MAX), lang: 'en', spellcheck: 'false', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'sentences', enterkeyhint: 'done', 'aria-label': '영어 문장' },
      on: {
        input: function () { wordCount(); },
        keydown: function (e) { if (e && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); wordCheck(); } }
      }
    });
    body.appendChild(inp);
    body.appendChild(h('div', { className: 'wd-row' }, [
      h('small', { className: 'wd-count', attrs: { id: 'wdCount' }, text: '0/' + C.WORD_SENT_MAX }),
      h('button', { className: 'btn primary', attrs: { type: 'button', id: 'wdCheck' }, text: '검사하기', on: { click: function () { wordCheck(); } } })
    ]));
    body.appendChild(h('div', { className: 'wd-result', attrs: { id: 'wdResult', 'aria-live': 'polite' } }));
    body.appendChild(h('div', { attrs: { id: 'wdHist' } }));
    body.appendChild(h('p', { className: 'game-note wd-credit' }, [
      '맞춤법·문법 검사: ', h('a', { attrs: { href: LT_HOME, target: '_blank', rel: 'noopener' }, text: 'LanguageTool' }),
      ' · 쓴 문장은 검사를 위해 LanguageTool 서버로 보내져요(', h('a', { attrs: { href: LT_PRIVACY, target: '_blank', rel: 'noopener' }, text: '개인정보 처리방침' }), ').'
    ]));
    body.appendChild(h('p', { className: 'game-note', text: '날마다 둘이 같은 단어를 받아요. 고칠 곳 없이 맞은 문장 수로 겨뤄요.' }));
    wordPaintHistory();
    wordsReady().then(function () { if (gm.view === g.id) { wordPaintCard(); wordCount(); } });
    return true;
  }

  /* ================= 오늘 탭 (v1.9.17) =================
     오늘 홈 + 놀이를 한 탭에: 두 사람 캐릭터·함께한 날·날씨 → 다가오는 기념일·데이트 → 오늘의 질문 →
     오늘 할 일 → (놀이) 오늘의 대결·미니게임·밸런스 게임·버킷리스트.
     - 기념일·데이트·할 일·질문·게임은 이미 있는 데이터를 보여 주고 누르면 그 화면·시트로 간다.
     - 밸런스 게임·버킷리스트는 보드의 balance·bucket 구간(core.js EXTRA_SECS)에 담는다(서버 함수 변경 없음).
     - 설정은 아래 탭에서 빠지고 이 탭 오른쪽 위 ⚙로 들어간다. */
  var LS_START = 'couple-board:start-tab:v1'; // 'today'(기본) | 'last'
  var TODAY_GAME_BG = { stack: '#fdf0d8', word: '#e4f1ff' }; // v1.9.44: 탑 쌓기만 · v1.9.45: 영어 한 문장
  var tdy = { bucketInput: null, bucketShowDone: false, balShow: false };

  function startPref() { return readLS(LS_START) === 'last' ? 'last' : 'today'; }
  function partnerOf(user) { return user === '도리' ? '모고도리' : '도리'; }
  function todayDayWord(key, t) {
    var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || '');
    if (!p) return '';
    var wd = '일월화수목금토'.charAt(new Date(Number(p[1]), Number(p[2]) - 1, Number(p[3])).getDay());
    if (key === t) return '오늘 (' + wd + ')';
    if (key === C.addDaysKey(t, 1)) return '내일 (' + wd + ')';
    if (key === C.addDaysKey(t, 2)) return '모레 (' + wd + ')';
    return Number(p[2]) + '월 ' + Number(p[3]) + '일 (' + wd + ')';
  }
  function todaySecHead(title, link, onLink) {
    var kids = [h('b', { text: title })];
    if (link) kids.push(onLink ? h('button', { className: 'today-link', attrs: { type: 'button' }, text: link, on: { click: onLink } }) : h('span', { className: 'today-link', text: link }));
    return h('div', { className: 'today-sec' }, kids);
  }
  function fillBox(id, kids) {
    var box = $id(id);
    if (!box) return null;
    clear(box);
    (kids || []).forEach(function (k) { if (k) box.appendChild(k); });
    return box;
  }

  /* ---- 쓰던 칸은 떼지 않고 둘레만 새로 그리기 (v1.9.52) ----
     폰은 글을 쓰던 칸이 화면에서 떼어지는 순간 키보드를 내린다(바로 다시 붙이고 focus()해도 아이폰은 다시 올리지 않는다).
     그래서 oldBox 안의 쓰던 칸(keep)은 그대로 두고, 그 칸의 앞뒤만 newBox의 것으로 바꾼다. mark = newBox에서 같은 자리에 있는 칸. */
  function fillAround(oldBox, newBox, keep, mark) {
    function toward(box, el) { while (el && el.parentNode !== box) el = el.parentNode; return el; }
    var o = toward(oldBox, keep), n = toward(newBox, mark), k;
    if (!o || !n) return false;
    while ((k = oldBox.firstChild) && k !== o) oldBox.removeChild(k);
    while ((k = oldBox.lastChild) && k !== o) oldBox.removeChild(k);
    while ((k = newBox.firstChild) && k !== n) oldBox.insertBefore(k, o);
    while ((k = n.nextSibling)) oldBox.appendChild(k);
    if (o === keep) return true;
    if (o.className !== n.className) o.className = n.className;
    return fillAround(o, n, keep, mark);
  }
  function typingIn(el) { return !!el && document.activeElement === el; }

  function renderToday() {
    if (!$id('view-today')) return;
    var t = C.todayKey();
    var hr = new Date().getHours();
    setEditText('todayEmoji', hr >= 6 && hr < 18 ? '☀️' : '🌙');
    renderTodayRecap(t); // v1.9.51: 올해 돌아보기(12월 20일~1월 7일)
    renderTodayHero(t);
    renderTodayWx();
    renderTodayTwo(t);
    renderTodayQa(t);
    renderTodayTodos(t);
    renderTodayVs(t);
    renderTodayGames();
    renderTodayBalance(t);
    renderTodayBucket();
  }

  function renderTodayHero(t) {
    var box = $id('todayDays');
    if (!box) return;
    clear(box);
    var tg = C.togetherSince(visible(board.anniversaries), t);
    if (tg) {
      box.className = 'today-days';
      // v1.9.32: 오른쪽 좁은 칸에 두 줄로 — '함께한 지' / '1,012일째'(크게). 글 내용은 그대로
      box.appendChild(document.createTextNode('함께한 지 '));
      box.appendChild(h('span', { className: 'td-big' }, [h('em', { text: tg.days.toLocaleString('ko-KR') }), document.createTextNode('일째')]));
      box.setAttribute('title', tg.title + ' ' + tg.date + '부터');
    } else {
      box.className = 'today-days hint';
      box.appendChild(h('button', { className: 'today-link', attrs: { type: 'button' }, text: "기념일에 '사귄 날'을 넣으면 함께한 날을 세어 드려요 ›", on: { click: function () { switchTab('ann'); } } }));
    }
  }

  function renderTodayWx() {
    var box = $id('todayWx');
    if (!box) return;
    clear(box);
    if (weather.temp === null || weather.code === null) { box.hidden = true; return; }
    var main = [C.weatherEmoji(weather.code), C.weatherText(weather.code), C.fmtTemp(weather.temp)].filter(Boolean).join(' ');
    box.appendChild(h('button', { attrs: { type: 'button' }, text: main, on: { click: toggleWeatherPanel } }));
    var more = C.weatherHeadline(weather);
    if (more) box.appendChild(h('span', { text: more }));
    box.hidden = false;
  }

  function renderTodayTwo(t) {
    var s = C.summaryLists(board, { today: t, user: cfg.user });
    var ann = (s.anns || []).filter(function (a) { return a.days >= 0; })[0] || null;
    var plan = (s.plans || []).filter(function (p) { return p.days !== null && p.days >= 0; })[0] || null;
    function dd(days, cls) { return h('span', { className: 'dd ' + cls, text: days === 0 ? 'D-DAY' : 'D-' + days }); }
    var annCard = h('button', { className: 'today-mini', attrs: { type: 'button', id: 'todayAnnCard' }, on: { click: function () { switchTab('ann'); } } }, ann ? [
      h('i', { text: '다가오는 기념일' }),
      h('b', {}, [h('span', { className: 'tm-title', text: ann.title }), dd(ann.days, 'p')]),
      h('small', { text: todayDayWord(ann.solar || ann.date, t) + (ann.lunar ? ' · 🌙 음력' : '') })
    ] : [h('i', { text: '다가오는 기념일' }), h('b', { className: 'muted', text: '아직 없어요' }), h('small', { text: '기념일 탭에서 추가 ›' })]);
    var planItem = plan ? findItem('plans', plan.id) : null;
    var planCard = h('button', { className: 'today-mini', attrs: { type: 'button', id: 'todayPlanCard' }, on: { click: function () { switchTab('plans'); } } }, plan ? [
      h('i', { text: '다음 데이트' }),
      h('b', {}, [h('span', { className: 'tm-title', text: plan.title }), dd(plan.days, 'r')]),
      h('small', { text: todayDayWord(plan.when, t) + (planItem && planItem.place && planItem.place.name ? ' · ' + planItem.place.name : '') })
    ] : [h('i', { text: '다음 데이트' }), h('b', { className: 'muted', text: '날짜 정한 계획 없음' }), h('small', { text: '데이트 탭에서 추가 ›' })]);
    fillBox('todayTwo', [annCard, planCard]);
  }

  function renderTodayQa(t) {
    var q = qaQuestionFor(t), st = qaState(t), you = qaPartner();
    var me = cfg.user;
    var btnText = st.both ? '둘 다 답했어요 · 같이 보기' : (st.me ? you + '가 답하면 같이 보기' : (st.you ? you + '는 답했어요 · 나도 답하기' : '답하러 가기'));
    // v1.9.39: 내가 답한 날은 한 줄로 접는다(질문 + 상태 + 작은 버튼) — 할 일이 남은 카드만 크게
    var card = $id('todayQa');
    if (card) card.classList.toggle('compact', !!st.me);
    if (st.me) {
      fillBox('todayQa', [
        todaySecHead('💬 오늘의 질문', st.both ? '✓ 둘 다 답했어요' : '⏳ ' + you + ' 기다리는 중'),
        h('p', { className: 'today-q', text: q.text }),
        h('button', { className: 'today-more', attrs: { type: 'button', id: 'todayQaBtn' }, text: st.both ? '서로 답 같이 보기 ›' : '내 답 보기 ›', on: { click: function () { qaOpen(t); } } })
      ]);
      return;
    }
    fillBox('todayQa', [
      todaySecHead('💬 오늘의 질문', '지난 질문 ›', function () { qaOpen(t); }),
      h('p', { className: 'today-q', text: q.text }),
      h('div', { className: 'today-who' }, [
        h('span', { className: st.me ? 'y' : '', text: st.me ? '✓ ' + me + ' 답했어요' : '⏳ ' + me + ' 아직' }),
        h('span', { className: st.you ? 'y' : '', text: st.you ? '✓ ' + you + ' 답했어요' : '⏳ ' + you + ' 기다리는 중' })
      ]),
      h('button', { className: 'btn primary wide today-btn' + (st.me && !st.you ? ' soft' : ''), attrs: { type: 'button', id: 'todayQaBtn' }, text: btnText, on: { click: function () { qaOpen(t); } } })
    ]);
  }

  function renderTodayTodos(t) {
    var open = visible(board.shopping).filter(function (x) { return !C.doneFor(x, cfg.user); });
    open.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var g = C.groupTodos(open, t);
    var list = g.over.concat(g.today, g.soon, g.any);
    var rows = list.slice(0, 4).map(function (it) {
      var due = C.todoDueText(it, t);
      var right = due ? (due.day === '오늘' && due.time ? '⏰ ' + due.time : due.day + (due.time ? ' ' + due.time : '')) : (it.owner && it.owner !== '아무나' ? it.owner : '');
      return h('div', { className: 'today-todo' + (g.over.indexOf(it) >= 0 ? ' over' : ''), attrs: { 'data-today-item': it.id } }, [
        h('button', { className: 'today-cb', attrs: { type: 'button', 'aria-label': (it.name || '') + ' 완료' }, on: { click: function () { toggleShopping(it.id); } } }),
        h('button', { className: 'today-todo-t', attrs: { type: 'button' }, text: it.name, on: { click: function () { openEdit('shopping', it.id); } } }),
        right ? h('small', { text: right }) : null
      ]);
    });
    var more = list.length - rows.length;
    var kids = [todaySecHead('✅ 오늘 할 일', '할 일 탭 ›', function () { switchTab('shopping'); })];
    if (!rows.length) kids.push(h('p', { className: 'today-empty', text: open.length ? '급한 할 일은 없어요 · 나중에 할 일 ' + open.length + '개' : '할 일이 없어요 🎉' }));
    kids = kids.concat(rows);
    if (more > 0) kids.push(h('button', { className: 'today-more', attrs: { type: 'button' }, text: '+ ' + more + '개 더 보기', on: { click: function () { switchTab('shopping'); } } }));
    fillBox('todayTodos', kids);
  }

  /* 오늘의 대결: 둘 다 한 게임 → 한 사람이라도 한 게임 → 첫 게임 */
  function todayVsGame(t) {
    var both = null, any = null;
    C.GAMES.forEach(function (g) {
      var a = gmScore(t, '모고도리', g.id), b = gmScore(t, '도리', g.id);
      if (a !== null && b !== null && !both) both = g;
      if ((a !== null || b !== null) && !any) any = g;
    });
    return both || any || C.GAMES[0];
  }
  function renderTodayVs(t) {
    var g = todayVsGame(t);
    var a = gmScore(t, '모고도리', g.id), b = gmScore(t, '도리', g.id);
    var now = new Date(), end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    var left = Math.max(0, end - now), hrs = Math.floor(left / 3600000);
    var leftText = hrs >= 1 ? hrs + '시간 남음' : Math.max(1, Math.ceil(left / 60000)) + '분 남음';
    var mine = cfg.user === '도리' ? b : a, yours = cfg.user === '도리' ? a : b;
    var win = (a !== null && b !== null) ? (a > b ? '모고도리' : (b > a ? '도리' : '')) : '';
    function side(user, v) {
      return h('div', { className: 'today-vs-p' + (win === user ? ' win' : '') }, [h('i', { text: user }), h('b', { text: v === null ? '–' : String(v) })]);
    }
    var total = (a || 0) + (b || 0);
    var bar = total ? h('div', { className: 'today-bar' }, [h('div', { attrs: { style: 'width:' + Math.round((a || 0) / total * 100) + '%' } })]) : null;
    var btn;
    if (mine === null) btn = '한 판 하러 가기';
    else if (yours !== null && mine < yours) btn = '한 판 더 해서 뒤집기';
    else if (yours === null) btn = '한 판 더 · ' + partnerOf(cfg.user) + '는 아직';
    else btn = mine === yours ? '비겼어요 · 한 판 더' : '내가 앞서요 · 한 판 더';
    fillBox('todayVs', [
      todaySecHead('🏆 오늘의 대결 · ' + g.name, leftText),
      h('div', { className: 'today-vs' }, [side('모고도리', a), h('span', { className: 'today-vs-x', text: 'VS' }), side('도리', b)]),
      bar,
      h('button', { className: 'btn primary wide today-btn', attrs: { type: 'button', id: 'todayVsBtn' }, text: btn, on: { click: function () { gmOpen(g.id); } } })
    ]);
  }

  function renderTodayGames() {
    fillBox('todayGames', C.GAMES.map(function (g) {
      var best = C.gameBest(gm.rows, cfg.user, g.id);
      return h('button', { className: 'today-game', attrs: { type: 'button', 'data-today-game': g.id }, on: { click: function () { gmOpen(g.id); } } }, [
        h('span', { className: 'today-game-ic', attrs: { style: 'background:' + (TODAY_GAME_BG[g.id] || 'var(--surface-2)') }, text: g.icon }),
        h('b', { text: g.name }),
        h('small', { text: best ? '내 최고 ' + best + g.unit : '아직 기록 없음' })
      ]);
    }).concat([
      // v1.9.22: 그림 퀴즈(채팅에서 같이)
      h('button', { className: 'today-game', attrs: { type: 'button', 'data-today-game': 'quiz' }, on: { click: function () { quizStart(); } } }, [
        h('span', { className: 'today-game-ic', attrs: { style: 'background:#ffe6f0' }, text: '🎨' }),
        h('b', { text: '그림 퀴즈' }),
        h('small', { text: '그려서 채팅으로' })
      ])
    ]));
  }

  function setBalancePick(day, q, pick) {
    var id = C.balanceId(day, cfg.user);
    if (!board.balance) board.balance = [];
    var it = findItem('balance', id), now = Date.now();
    var first = !it || !!it.deleted || !it.pick; // v1.9.24: 그날 처음 고름 → 알림
    if (it) {
      if (it.pick === pick && !it.deleted) return;
      it.pick = pick; it.q = q; it.deleted = false; delete it.deleted; it.updatedAt = now;
    } else {
      board.balance.push({ id: id, day: day, user: cfg.user, q: q, pick: pick, createdAt: now, updatedAt: now });
    }
    // 오래된 날(14일 넘은 것)은 지움 표시로 정리(보드가 커지지 않게)
    var cut = C.addDaysKey(day, -14);
    board.balance.forEach(function (x) { if (x && !x.deleted && x.day && x.day < cut) { x.deleted = true; x.updatedAt = now; } });
    commit(first ? { immediate: true } : undefined);
    if (first) balanceNotify(day, pick);
  }
  function renderTodayBalance(t) {
    var q = C.dailyBalance(t), picks = C.balancePicks(board.balance, t);
    var me = cfg.user, you = partnerOf(me), mp = picks[me], yp = picks[you];
    function opt(k, text) {
      var who = [];
      if (mp === k) who.push(me + ' ✓');
      if (mp && yp === k) who.push(you + ' ✓');
      return h('button', { className: 'today-bal-o' + (mp === k ? ' me' : '') + (mp && yp === k ? ' you' : ''), attrs: { type: 'button', 'data-pick': k, 'aria-pressed': mp === k ? 'true' : 'false' },
        on: { click: function () { setBalancePick(t, q.id, k); } } }, [h('span', { text: text }), h('small', { text: who.join(' · ') || ' ' })]);
    }
    var note;
    if (!mp) note = yp ? you + '는 골랐어요 · 나도 고르면 보여요' : '골라 보세요 · 둘 다 고르면 서로 뭘 골랐는지 보여요';
    else if (!yp) note = you + '가 고르면 서로 뭘 골랐는지 보여요';
    else note = mp === yp ? '통했다! 둘 다 ' + (mp === 'a' ? q.a : q.b) + ' 💕' : '서로 달라요 😆 오늘 저녁 이야깃거리!';
    // v1.9.39: 둘 다 고른 날은 결과 한 줄만 — 고른 것 보기를 누르면 펼친다
    var both = !!(mp && yp), card = $id('todayBalance');
    if (card) card.classList.toggle('compact', both && !tdy.balShow);
    if (both && !tdy.balShow) {
      fillBox('todayBalance', [
        todaySecHead('⚖️ 밸런스 게임', '오늘 끝!'),
        h('p', { className: 'today-note', attrs: { id: 'todayBalNote' }, text: note }),
        h('button', { className: 'today-more', attrs: { type: 'button', id: 'todayBalShow' }, text: q.a + ' vs ' + q.b + ' · 고른 것 보기', on: { click: function () { tdy.balShow = true; renderTodayBalance(t); } } })
      ]);
      return;
    }
    fillBox('todayBalance', [
      todaySecHead('⚖️ 밸런스 게임', '오늘의 한 문제'),
      h('div', { className: 'today-bal' }, [opt('a', q.a), h('i', { text: 'vs' }), opt('b', q.b)]),
      h('p', { className: 'today-note', attrs: { id: 'todayBalNote' }, text: note }),
      both ? h('button', { className: 'today-more', attrs: { type: 'button', id: 'todayBalShow' }, text: '접기', on: { click: function () { tdy.balShow = false; renderTodayBalance(t); } } }) : null
    ]);
  }

  function bucketAdd() {
    var inp = tdy.bucketInput;
    var v = inp ? String(inp.value || '').trim() : '';
    if (!v) { if (inp) inp.focus(); return; }
    if (!board.bucket) board.bucket = [];
    var now = Date.now();
    board.bucket.push({ id: C.newId(), title: v.slice(0, 80), done: false, by: cfg.user, createdAt: now, updatedAt: now });
    inp.value = '';
    commit({ immediate: true }); // v1.9.24: 알림을 받고 열었을 때 바로 보이게 곧장 올린다
    toast('버킷리스트에 담았어요');
    todayNotify('🪣 ' + cfg.user + ' · 버킷리스트 추가', v.slice(0, 80) + ' — 같이 해 봐요!', 'dory-bucket'); // v1.9.24
  }
  /* v1.9.24: 오늘 탭(버킷리스트·밸런스 게임) 알림 — 상대가 앱을 보고 있으면 화면으로 충분(실시간으로 바로 보인다) */
  function todayNotify(title, body, tag) {
    if (!syncConfigured()) return false;
    if (peerInApp()) return false;
    postNotifyRoom({
      room: roomCode(),
      exclude_endpoint: (push.sub && push.sub.endpoint) || '',
      title: title, body: body, tag: tag, url: './#tab=today'
    });
    return true;
  }
  /* 밸런스 게임: 그날 처음 고를 때만 알린다(바꿀 때는 안 보냄). 상대가 먼저 골랐으면 결과까지 */
  function balanceNotify(day, pick) {
    var q = C.dailyBalance(day), you = partnerOf(cfg.user);
    var yp = C.balancePicks(board.balance, day)[you];
    var body;
    if (!yp) body = '나도 고르면 서로 뭘 골랐는지 보여요 · ' + q.a + ' vs ' + q.b;
    else if (yp === pick) body = '통했다! 둘 다 ' + (pick === 'a' ? q.a : q.b) + ' 💕';
    else body = '서로 달라요 😆 ' + cfg.user + ' ' + (pick === 'a' ? q.a : q.b) + ' · ' + you + ' ' + (yp === 'a' ? q.a : q.b);
    return todayNotify('⚖️ ' + cfg.user + ' · 밸런스 게임 골랐어요', body, 'dory-balance-' + day);
  }
  function bucketToggle(id) {
    var it = findItem('bucket', id);
    if (!it) return;
    it.done = !it.done;
    if (it.done) it.doneAt = Date.now(); else delete it.doneAt;
    it.updatedAt = Date.now();
    commit();
    if (it.done) { coupleReact('done', cfg.user); toast('했어요! 🎉', function () { undoDone('bucket', id, bucketToggle); }); }
  }
  function renderTodayBucket() {
    var items = visible(board.bucket || []);
    var open = items.filter(function (x) { return !x.done; }).sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    var done = items.filter(function (x) { return x.done; }).sort(function (a, b) { return (b.doneAt || b.updatedAt || 0) - (a.doneAt || a.updatedAt || 0); });
    function row(it) {
      var y = it.done && it.doneAt ? new Date(it.doneAt).getFullYear() : 0;
      return h('div', { className: 'today-bk' + (it.done ? ' done' : ''), attrs: { 'data-bucket': it.id } }, [
        h('button', { className: 'today-cb' + (it.done ? ' on' : ''), attrs: { type: 'button', 'aria-pressed': it.done ? 'true' : 'false', 'aria-label': it.title + (it.done ? ' 안 한 걸로' : ' 했어요') }, on: { click: function () { bucketToggle(it.id); } } }),
        h('span', { className: 'today-bk-t', text: it.title + (y ? ' (' + y + ')' : '') }),
        h('button', { className: 'today-bk-x', attrs: { type: 'button', 'aria-label': it.title + ' 지우기' }, text: '✕', on: { click: function () { deleteItem('bucket', it.id, '버킷리스트'); } } })
      ]);
    }
    if (!tdy.bucketInput) {
      tdy.bucketInput = h('textarea', { className: 'one-line today-bk-in', attrs: { id: 'bucketInput', rows: '1', wrap: 'off', maxlength: '80', placeholder: '같이 해 보고 싶은 것 (예: 오로라 보러 가기)', 'aria-label': '버킷리스트에 담기', enterkeyhint: 'done', autocomplete: 'off' } });
      tdy.bucketInput.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); bucketAdd(); } });
    }
    var kids = [todaySecHead('🪣 우리 버킷리스트', items.length ? items.length + '개 중 ' + done.length + '개 ✓' : '')];
    if (items.length) kids.push(h('div', { className: 'today-bar ok' }, [h('div', { attrs: { style: 'width:' + Math.round(done.length / items.length * 100) + '%' } })]));
    open.forEach(function (it) { kids.push(row(it)); });
    if (done.length) {
      if (tdy.bucketShowDone || !open.length) done.forEach(function (it) { kids.push(row(it)); });
      if (open.length) kids.push(h('button', { className: 'today-more', attrs: { type: 'button', id: 'bucketDoneToggle' }, text: tdy.bucketShowDone ? '한 것 접기' : '한 것 ' + done.length + '개 보기', on: { click: function () { tdy.bucketShowDone = !tdy.bucketShowDone; renderTodayBucket(); } } }));
    }
    if (!items.length) kids.push(h('p', { className: 'today-empty', text: '둘이 언젠가 꼭 해 보고 싶은 것을 담아 두세요.' }));
    var typing = typingIn(tdy.bucketInput) && $id('todayBucket'); // v1.9.52: 쓰는 중이면 칸을 떼지 않는다(키보드가 내려가지 않게)
    var spot = typing ? h('span') : tdy.bucketInput;
    kids.push(h('div', { className: 'today-bk-add' }, [spot, h('button', { className: 'btn primary small', attrs: { type: 'button', id: 'bucketAdd' }, text: '담기', on: { click: bucketAdd } })]));
    if (typing && fillAround(typing, h('div', {}, kids), tdy.bucketInput, spot)) return;
    if (typing) kids[kids.length - 1].replaceChild(tdy.bucketInput, spot);
    fillBox('todayBucket', kids);
  }

  /* ================= 사용자 프로필 (v1.9.40) =================
     사람마다 프로필 하나: 사진(없으면 도트 캐릭터 얼굴)과 상태 메시지 한 줄.
       · 데이터: 보드 profile 구간(core.js EXTRA_SECS) — id 'prof-m'·'prof-d', status, photo(Storage 주소만)
       · 사진: 폰에서 가운데를 정사각형 256px로 잘라 upload-photo로 올리고 주소만 보드에 적는다
               (보드에 data URL을 넣지 않는다 · 쓰지 않게 된 옛 사진은 cleanup-photos가 7일 뒤 지운다)
       · 기본 사진: couple.js DoryCouple.face() — 화면에서만 그린다(서버·보드 전송 없음)
       · 채팅: 상대 말풍선 묶음의 첫 줄 왼쪽에 동그란 사진 → 누르면 프로필 시트
       · 설정 '현재 사용자' 카드의 [내 프로필] → 같은 시트에서 내 상태 메시지·사진을 바꾼다 */
  var AVATAR_SIDE = 256;
  var prof = { open: false, who: '', busy: false, draft: null };
  var avBroken = {}; // 받지 못한 사진 주소 — 다시 그릴 때 또 받으러 가지 않고 도트 얼굴로
  function profileFor(user) { return C.profileOf(board.profile, user); }
  function faceSrc(user) {
    try { return (root.DoryCouple && root.DoryCouple.face) ? root.DoryCouple.face(user, 108) : ''; } catch (e) { return ''; }
  }
  function avatarSrc(user) {
    var p = profileFor(user);
    return (p.photo && !avBroken[p.photo]) ? viewSrc(p.photo) : faceSrc(user);
  }
  function avatarImg(user, cls) {
    var src = avatarSrc(user);
    var img = h('img', { className: 'av-img' + (cls ? ' ' + cls : ''), attrs: { alt: '', 'data-av': user, src: src, decoding: 'async', draggable: 'false' } });
    img.addEventListener('error', function () { // 사진을 못 받으면 도트 얼굴로
      var f = faceSrc(user), bad = img.getAttribute('src') || '';
      if (bad && bad.indexOf('data:') !== 0) avBroken[bad.split('?')[0]] = true;
      if (f && img.getAttribute('src') !== f) { img.setAttribute('src', f); img.classList.add('face'); }
    });
    if (src && src.indexOf('data:image/png') === 0 && !profileFor(user).photo) img.classList.add('face');
    return img;
  }
  function avatarBtn(user, cls) {
    return h('button', { className: 'av ' + (cls || ''), attrs: { type: 'button', 'aria-label': user + ' 프로필 보기' }, on: { click: function (e) { if (e && e.stopPropagation) e.stopPropagation(); openProfile(user); } } }, [avatarImg(user)]);
  }
  /* 보드가 바뀐 뒤: 화면에 있는 프로필 사진만 주소를 맞춘다(말풍선을 다시 만들지 않는다) */
  function renderProfiles() {
    if (!root.document || !document.querySelectorAll) return;
    var cache = {};
    Array.prototype.forEach.call(document.querySelectorAll('img[data-av]'), function (img) {
      var u = img.getAttribute('data-av');
      if (!(u in cache)) { var pu = profileFor(u).photo; cache[u] = { src: avatarSrc(u), photo: !!pu && !avBroken[pu] }; }
      if (img.getAttribute('src') !== cache[u].src) img.setAttribute('src', cache[u].src);
      setCls(img, 'face', !cache[u].photo);
    });
    var me = profileFor(cfg.user), st = $id('myProfileStatus');
    if (st) st.textContent = me.status || '상태 메시지·사진 바꾸기';
    var bx = $id('myProfileAv');
    if (bx && !bx.firstChild) bx.appendChild(avatarImg(cfg.user));
    if (bx && bx.firstChild) bx.firstChild.setAttribute('data-av', cfg.user);
    if (bx && bx.firstChild && bx.firstChild.getAttribute('src') !== avatarSrc(cfg.user)) bx.firstChild.setAttribute('src', avatarSrc(cfg.user));
    // 내가 상태 메시지를 쓰는 중이면 시트를 다시 그리지 않는다(입력 칸 포커스가 날아가지 않게)
    var typing = document.activeElement && document.activeElement.id === 'profileStatusInput';
    if (prof.open && !prof.busy && !typing) renderProfileSheet();
  }
  function setMyProfile(fields) {
    if (!board.profile) board.profile = [];
    var id = C.profileId(cfg.user), it = findItem('profile', id), now = Date.now();
    if (!it) { it = { id: id, user: cfg.user, status: '', createdAt: now, updatedAt: now }; board.profile.push(it); }
    var changed = false;
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (k === 'photo' && !v) { if (it.photo) { delete it.photo; changed = true; } return; }
      if (it[k] !== v) { it[k] = v; changed = true; }
    });
    if (it.deleted) { delete it.deleted; changed = true; }
    if (!changed) return false;
    it.user = cfg.user;
    it.updatedAt = now;
    commit({ immediate: true });
    return true;
  }
  /* 고른 사진 → 가운데 정사각형 256px(webp, 안 되면 jpeg) data URL */
  function avatarCrop(dataUrl, rect) {
    return new Promise(function (resolve) {
      if (!dataUrl || !root.Image) { resolve(''); return; }
      var img = new root.Image();
      img.onload = function () {
        var w = img.naturalWidth || img.width, hh = img.naturalHeight || img.height;
        if (!w || !hh) { resolve(''); return; }
        var side = Math.min(w, hh), out = '';
        // v1.9.42: 위치 맞추기에서 고른 정사각형(원본 픽셀) — 없으면 가운데
        var sx = (w - side) / 2, sy = (hh - side) / 2;
        if (rect && rect.side > 0) { side = Math.min(rect.side, w, hh); sx = Math.max(0, Math.min(w - side, rect.sx)); sy = Math.max(0, Math.min(hh - side, rect.sy)); }
        var c = document.createElement('canvas');
        c.width = c.height = AVATAR_SIDE;
        try {
          var x = c.getContext('2d');
          x.fillStyle = '#ffffff'; x.fillRect(0, 0, AVATAR_SIDE, AVATAR_SIDE);
          x.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIDE, AVATAR_SIDE);
          out = webpEncodable() ? c.toDataURL('image/webp', 0.85) : '';
          if (out.indexOf('data:image/webp') !== 0) out = c.toDataURL('image/jpeg', 0.85);
        } catch (e) { out = ''; }
        releaseCanvas(c);
        resolve(C.safePhoto(out));
      };
      img.onerror = function () { resolve(''); };
      img.src = dataUrl;
    });
  }
  function pickProfilePhoto(file) {
    if (!file || prof.busy) return Promise.resolve(false);
    if (!syncConfigured()) { toast('사진은 실시간 동기화를 켜면 올릴 수 있어요'); return Promise.resolve(false); }
    prof.busy = true;
    renderProfileSheet(true);
    var picked = '';
    return preparePhoto(file).then(function (data) {
      if (!data) throw new Error('read');
      picked = data;
      // v1.9.42: 동그라미 안에 보일 자리를 손가락으로 맞춘 뒤 올린다(취소하면 그대로 끝)
      prof.busy = false;
      renderProfileSheet(true);
      return openAvCrop(data);
    }).then(function (rect) {
      if (!rect) throw new Error('cancel');
      prof.busy = true;
      renderProfileSheet(true);
      return avatarCrop(picked, rect);
    }).then(function (small) {
      if (!small) throw new Error('read');
      return uploadPhoto(small).then(function (r) {
        if (!r || !C.isPhotoUrl(r.src)) throw new Error(r && r.error === 'offline' ? 'offline' : 'upload');
        rememberLocalView(r.src, small);
        return r.src;
      });
    }).then(function (url) {
      prof.busy = false;
      setMyProfile({ photo: url });
      renderProfileSheet();
      toast('프로필 사진을 바꿨어요');
      return true;
    }, function (err) {
      prof.busy = false;
      renderProfileSheet();
      var m = err && err.message;
      if (m === 'cancel') return false;
      toast(m === 'read' ? '사진을 읽지 못했어요' : m === 'offline' ? '인터넷이 연결되면 다시 해 주세요' : '사진을 올리지 못했어요');
      return false;
    });
  }
  /* ---- v1.9.42: 프로필 사진 위치 맞추기 ----
     사진을 고르면 화면 가득 편집 칸이 뜬다. 정사각형 무대에 사진을 '꽉 차게' 깔고, 동그라미 밖은 어둡게 —
     상대 채팅·프로필에서 보일 부분이 동그라미 안이다. 한 손가락으로 옮기고, 두 손가락(또는 아래 막대·휠)으로
     1~4배 늘리거나 줄인다. 사진이 동그라미 칸을 늘 꽉 채우게(빈틈이 안 생기게) 위치를 막아 둔다.
     아래에 채팅 말풍선·프로필 크기 미리보기를 같이 움직여 '상대에게 이렇게 보인다'를 바로 본다.
     [완료] → 원본 픽셀의 정사각형 { sx, sy, side }를 돌려주고 avatarCrop이 그 칸을 256px로 자른다. */
  var AVC_MAX = 4;
  var avc = { open: false, img: null, w: 0, hh: 0, S: 0, base: 1, z: 1, x: 0, y: 0, pts: {}, g: null, done: null };
  function avcClamp() {
    var k = avc.base * avc.z, dw = avc.w * k, dh = avc.hh * k;
    avc.x = Math.min(0, Math.max(avc.S - dw, avc.x));
    avc.y = Math.min(0, Math.max(avc.S - dh, avc.y));
  }
  function avcPaintImg(img, size) {
    if (!img || !avc.S) return;
    var r = size / avc.S, k = avc.base * avc.z;
    img.style.width = (avc.w * k * r) + 'px';
    img.style.height = (avc.hh * k * r) + 'px';
    img.style.transform = 'translate(' + (avc.x * r) + 'px,' + (avc.y * r) + 'px)';
  }
  function avcPaint() {
    avcClamp();
    avcPaintImg($id('avCropImg'), avc.S);
    Array.prototype.forEach.call(document.querySelectorAll('#avCrop .avp img'), function (im) {
      var box = im.parentNode, sz = box && box.getBoundingClientRect ? box.getBoundingClientRect().width : 0;
      if (sz) avcPaintImg(im, sz);
    });
    var zr = $id('avCropZoom');
    if (zr && Math.abs(Number(zr.value) - avc.z) > 0.001) zr.value = String(avc.z);
  }
  /* 무대의 한 점(px, py)을 고정한 채 배율을 바꾼다(두 손가락 가운데·막대는 무대 가운데) */
  function avcZoomAt(z, px, py) {
    z = Math.max(1, Math.min(AVC_MAX, z));
    var k0 = avc.base * avc.z, k1 = avc.base * z;
    var ix = (px - avc.x) / k0, iy = (py - avc.y) / k0;
    avc.z = z;
    avc.x = px - ix * k1; avc.y = py - iy * k1;
    avcPaint();
  }
  function avcRect() {
    var k = avc.base * avc.z;
    return { sx: Math.max(0, -avc.x / k), sy: Math.max(0, -avc.y / k), side: avc.S / k };
  }
  function avcMeasure() {
    var stage = $id('avCropStage');
    var S = stage && stage.getBoundingClientRect ? stage.getBoundingClientRect().width : 0;
    if (!S || !avc.w) return false;
    if (avc.S && Math.abs(S - avc.S) > 0.5) { var r = S / avc.S; avc.x *= r; avc.y *= r; } // 화면 크기가 바뀌면 같은 자리 그대로
    avc.S = S;
    avc.base = S / Math.min(avc.w, avc.hh);
    return true;
  }
  function openAvCrop(dataUrl) {
    return new Promise(function (resolve) {
      var box = $id('avCrop'), im = $id('avCropImg');
      if (!box || !im || !root.Image) { resolve({ sx: -1, sy: -1, side: 0 }); return; } // 편집 칸이 없으면 가운데로
      var pre = new root.Image();
      pre.onload = function () {
        avc.w = pre.naturalWidth || pre.width; avc.hh = pre.naturalHeight || pre.height;
        if (!avc.w || !avc.hh) { resolve(null); return; }
        avc.open = true; avc.z = 1; avc.S = 0; avc.pts = {}; avc.g = null; avc.done = resolve;
        im.src = dataUrl;
        Array.prototype.forEach.call(document.querySelectorAll('#avCrop .avp img'), function (x) { x.src = dataUrl; });
        Array.prototype.forEach.call(document.querySelectorAll('#avCrop .avcrop-chat-n'), function (n) { n.textContent = cfg.user; });
        box.hidden = false;
        box.setAttribute('aria-hidden', 'false');
        backOpen('avcrop', function () { closeAvCrop(null, true); });
        avcMeasure();
        avc.x = (avc.S - avc.w * avc.base) / 2; avc.y = (avc.S - avc.hh * avc.base) / 2; // 가운데
        avcPaint();
      };
      pre.onerror = function () { resolve(null); };
      pre.src = dataUrl;
    });
  }
  function closeAvCrop(result, fromBack) {
    if (!avc.open) return false;
    if (fromBack !== true) backClosed('avcrop');
    avc.open = false; avc.pts = {}; avc.g = null;
    var box = $id('avCrop');
    if (box) { box.hidden = true; box.setAttribute('aria-hidden', 'true'); }
    var done = avc.done; avc.done = null;
    if (done) done(result || null);
    return true;
  }
  function avcPointer(e) {
    var stage = $id('avCropStage');
    if (!avc.open || !stage) return;
    var r = stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (e.type === 'pointerdown') {
      if (stage.setPointerCapture) { try { stage.setPointerCapture(e.pointerId); } catch (er) { /* 무시 */ } }
      avc.pts[e.pointerId] = { x: x, y: y };
      avc.g = null;
      if (e.preventDefault) e.preventDefault();
      return;
    }
    if (!avc.pts[e.pointerId]) return;
    if (e.type === 'pointermove') {
      var prev = avc.pts[e.pointerId];
      avc.pts[e.pointerId] = { x: x, y: y };
      var ids = Object.keys(avc.pts);
      if (ids.length >= 2) {
        var a = avc.pts[ids[0]], b = avc.pts[ids[1]];
        var d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if (avc.g) {
          avc.x += mx - avc.g.mx; avc.y += my - avc.g.my;  // 두 손가락을 같이 움직이면 옮기기
          avcZoomAt(avc.z * d / avc.g.d, mx, my);
        }
        avc.g = { d: d, mx: mx, my: my };
      } else {
        avc.x += x - prev.x; avc.y += y - prev.y;
        avcPaint();
      }
      if (e.preventDefault) e.preventDefault();
      return;
    }
    delete avc.pts[e.pointerId]; // up·cancel
    avc.g = null;
  }
  function bindAvCrop() {
    var stage = $id('avCropStage');
    if (!stage || stage._avcBound) return;
    stage._avcBound = true;
    ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'].forEach(function (t) { stage.addEventListener(t, avcPointer); });
    stage.addEventListener('wheel', function (e) {
      if (!avc.open) return;
      e.preventDefault();
      var r = stage.getBoundingClientRect();
      avcZoomAt(avc.z * Math.exp(-e.deltaY / 400), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    var zr = $id('avCropZoom');
    if (zr) zr.addEventListener('input', function () { avcZoomAt(Number(zr.value) || 1, avc.S / 2, avc.S / 2); });
    if ($id('avCropCancel')) $id('avCropCancel').addEventListener('click', function () { closeAvCrop(null); });
    if ($id('avCropOk')) $id('avCropOk').addEventListener('click', function () { closeAvCrop(avcRect()); });
    if (root.addEventListener) root.addEventListener('resize', function () { if (avc.open && avcMeasure()) avcPaint(); });
  }

  function profileStatusSave() {
    var inp = $id('profileStatusInput');
    if (!inp) return false;
    var v = String(inp.value || '').replace(/[\r\n]+/g, ' ').trim().slice(0, C.PROFILE_STATUS_MAX);
    prof.draft = null;
    var ok = setMyProfile({ status: v });
    if (ok) toast(v ? '상태 메시지를 바꿨어요' : '상태 메시지를 지웠어요');
    renderProfileSheet();
    return ok;
  }
  function renderProfileSheet(keepInput) {
    var body = $id('profileBody');
    if (!body || !prof.who) return;
    var who = prof.who, mine = who === cfg.user, p = profileFor(who);
    var title = $id('h-profile');
    if (title) title.textContent = mine ? '내 프로필' : who + ' 프로필';
    if (keepInput && $id('profileStatusInput')) prof.draft = $id('profileStatusInput').value;
    var big = avatarImg(who, 'big');
    var kids = [h('div', { className: 'prof-top' }, [
      h('button', { className: 'prof-av', attrs: { type: 'button', 'aria-label': who + ' 사진 크게 보기' }, on: { click: function () { if (p.photo) openLightbox(viewSrc(p.photo)); } } }, [big]),
      h('b', { className: 'prof-name', text: who }),
      h('p', { className: 'prof-status' + (p.status ? '' : ' muted'), attrs: { id: 'profileStatusText' }, text: p.status || (mine ? '상태 메시지를 적어 보세요' : '상태 메시지가 없어요') })
    ])];
    var tg = C.togetherSince(visible(board.anniversaries), C.todayKey());
    if (tg) kids.push(h('p', { className: 'prof-days', text: '💞 함께한 지 ' + tg.days.toLocaleString('ko-KR') + '일째' }));
    if (mine) {
      var inp = h('input', { className: 'prof-in', attrs: { id: 'profileStatusInput', type: 'text', maxlength: String(C.PROFILE_STATUS_MAX), placeholder: '예: 오늘 야근 😵', 'aria-label': '상태 메시지', enterkeyhint: 'done', autocomplete: 'off' } });
      inp.value = prof.draft !== null ? prof.draft : p.status;
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); profileStatusSave(); } });
      inp.addEventListener('input', function () { prof.draft = inp.value; });
      kids.push(h('div', { className: 'prof-edit' }, [inp, h('button', { className: 'btn primary small', attrs: { type: 'button', id: 'profileStatusSave' }, text: '저장', on: { click: profileStatusSave } })]));
      var canPhoto = syncConfigured();
      var row = [h('button', { className: 'btn', attrs: { type: 'button', id: 'profilePhotoBtn', disabled: (!canPhoto || prof.busy) ? 'disabled' : null }, text: prof.busy ? '사진 올리는 중…' : '📷 사진 바꾸기', on: { click: function () { var f = $id('profilePhotoInput'); if (f) { f.value = ''; f.click(); } } } })];
      if (p.photo) row.push(h('button', { className: 'btn', attrs: { type: 'button', id: 'profileFaceBtn', disabled: prof.busy ? 'disabled' : null }, text: '도트 캐릭터로', on: { click: function () { if (setMyProfile({ photo: '' })) toast('도트 캐릭터 얼굴로 바꿨어요'); renderProfileSheet(); } } }));
      kids.push(h('div', { className: 'prof-btns' }, row));
      if (!canPhoto) kids.push(h('p', { className: 'note-text', text: '사진은 실시간 동기화를 켜면 올릴 수 있어요. 지금은 도트 캐릭터 얼굴이 보여요.' }));
    }
    clear(body);
    kids.forEach(function (k) { body.appendChild(k); });
  }
  function openProfile(user) {
    var who = user === '도리' ? '도리' : '모고도리';
    var was = prof.open;
    prof.open = true; prof.who = who; prof.draft = null;
    renderProfileSheet();
    var sheet = $id('profileSheet'), back = $id('profileBackdrop');
    if (sheet) { sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false'); }
    if (back) back.classList.add('open');
    document.body.style.overflow = 'hidden';
    if (!was) backOpen('profile', closeProfile);
    return true;
  }
  function closeProfile(fromBack) {
    if (prof.open && fromBack !== true) backClosed('profile');
    prof.open = false; prof.draft = null;
    var sheet = $id('profileSheet'), back = $id('profileBackdrop');
    if (sheet) { sheet.classList.remove('open'); sheet.setAttribute('aria-hidden', 'true'); }
    if (back) back.classList.remove('open');
    if (document.activeElement && document.activeElement.blur && sheet && sheet.contains(document.activeElement)) document.activeElement.blur();
    document.body.style.overflow = '';
    return true;
  }
  function bindProfile() {
    if ($id('profileClose')) $id('profileClose').addEventListener('click', function () { closeProfile(); });
    if ($id('profileBackdrop')) $id('profileBackdrop').addEventListener('click', function () { closeProfile(); });
    if ($id('myProfileBtn')) $id('myProfileBtn').addEventListener('click', function () { openProfile(cfg.user); });
    bindAvCrop(); // v1.9.42
    var f = $id('profilePhotoInput');
    if (f) f.addEventListener('change', function () { var file = f.files && f.files[0]; if (file) pickProfilePhoto(file); });
  }

  /* 오늘 탭에 처음 들어올 때 큰 캐릭터 무대를 띄운다(보이는 상태에서 재야 크기가 맞다) */
  function coupleMountToday() {
    var el = $id('coupleToday');
    if (!el || cp.today || !root.DoryCouple) return;
    try { cp.today = root.DoryCouple.mount(el, { scale: 3, me: cfg.user, bleed: { l: 0, r: 0, t: 0 } }); } catch (e) { cp.today = null; }
  }

  /* ================= 올해 돌아보기 (v1.9.51) =================
     쌓인 기록을 전체 화면 카드로 한 장씩 넘겨 본다: 표지 · 채팅 · 데이트 · 사진 · 오늘의 질문 · 같이 해낸 것 · 마지막 장(이미지).
     - 12월 20일~1월 7일에 오늘 탭 맨 위에 카드가 뜬다(✕로 숨김). 그 뒤에는 설정에서 다시 본다.
     - 세는 규칙은 core.js(recapStats 등). 기록이 없는 카드는 넣지 않는다.
     - 폰에는 최근 채팅만 있어서, 그보다 오래된 채팅은 처음 열 때 서버에서 한 번 훑어 '숫자와 사진 주소'만 폰에 남긴다(LS_RECAP).
       다음에 열면 그 뒤에 늘어난 만큼만 받는다(전송량). 채팅 글은 화면에도, 폰 기록에도 남기지 않는다.
     - 누가 더 많이 보냈는지 같은 비교는 하지 않는다. 마지막 장 이미지에는 숫자와 도트만 넣는다. */
  var LS_RECAP = 'couple-board:recap:v1';
  var LS_RECAP_OFF = 'couple-board:recap-off:v1'; // 숨긴 해
  var RECAP_PAGE = 200, RECAP_PAGES_MAX = 300;
  var RECAP_W = 1080, RECAP_H = 1350;
  var rcp = { open: false, year: 0, i: 0, cards: [], st: null, mem: null, count: { state: '', n: 0 }, run: null, card: null, peek: null, land: 0, blob: null, canvas: null, sent: false, swipedAt: 0 };

  function recapRoom() { return syncConfigured() ? roomCode() : ''; }
  function recapSaved(year) {
    var o = rcp.mem;
    if (!o) { try { o = JSON.parse(readLS(LS_RECAP) || 'null'); } catch (e) { o = null; } }
    if (!o || typeof o !== 'object' || o.room !== recapRoom() || o.year !== year) return { room: recapRoom(), year: year, before: 0, tally: null, todos: 0 };
    return { room: o.room, year: o.year, before: Number(o.before) || 0, tally: o.tally || null, todos: Number(o.todos) || 0 };
  }
  /* 폰 저장 공간이 꽉 차 적지 못하면, 앱을 닫을 때까지는 들고 있는다(다 세고도 줄어 보이지 않게) */
  function recapKeep(o) { rcp.mem = writeLS(LS_RECAP, JSON.stringify(o)) ? null : o; }
  /* 그 해에 적은 것이 하나라도 있나(없으면 카드도 설정 줄도 없다) */
  function recapHasAny(year) {
    var r = C.recapRange(year);
    return ['notes', 'plans', 'shopping'].some(function (sec) {
      return (board[sec] || []).some(function (it) { return !it.deleted && it.createdAt >= r.from && it.createdAt < r.to; });
    });
  }

  function renderTodayRecap(t) {
    var box = $id('todayRecap');
    if (!box) return;
    var w = C.recapWhen(t);
    var show = w.season && readLS(LS_RECAP_OFF) !== String(w.year) && recapHasAny(w.year);
    if (!show) { box.hidden = true; clear(box); return; }
    if (!box.hidden && box.getAttribute('data-year') === String(w.year)) return;
    box.setAttribute('data-year', String(w.year));
    fillBox('todayRecap', [
      h('button', { className: 'trc-open', attrs: { type: 'button', id: 'todayRecapOpen', 'aria-haspopup': 'dialog' }, on: { click: function () { openRecap(w.year); } } }, [
        h('span', { className: 'trc-ic', text: '🎞️', attrs: { 'aria-hidden': 'true' } }),
        h('span', { className: 'trc-t' }, [h('b', { text: '우리의 ' + w.year }), h('small', { text: '한 해 기록을 한 장씩 넘겨 봐요 ›' })])
      ]),
      h('button', { className: 'trc-x', text: '✕', attrs: { type: 'button', id: 'todayRecapHide', 'aria-label': '올해 돌아보기 숨기기' }, on: { click: function () {
        writeLS(LS_RECAP_OFF, String(w.year));
        renderTodayRecap(C.todayKey());
        toast('설정에서 다시 볼 수 있어요', function () { writeLS(LS_RECAP_OFF, ''); renderTodayRecap(C.todayKey()); });
      } } })
    ]);
    box.hidden = false;
  }
  function renderRecapEntry() {
    var sec = $id('recapSection');
    if (!sec) return;
    var w = C.recapWhen(C.todayKey());
    sec.hidden = !recapHasAny(w.year);
    setEditText('recapEntryTitle', '우리의 ' + w.year);
  }

  /* ---- 세기 ---- */
  function recapRefresh() {
    var sv = recapSaved(rcp.year), r = C.recapRange(rcp.year);
    var t = C.recapTally(sv.tally);
    C.recapAdd(t, visible(board.notes), Math.max(r.from, sv.before), r.to, {});
    // 그 뒤에 지운 채팅의 사진은 빼고 보여 준다
    var gone = {};
    (board.notes || []).forEach(function (n) { if (n.deleted) gone[n.id] = 1; });
    t.photos = t.photos.filter(function (p) { return p && !gone[p.id]; });
    var st = C.recapStats(board, { year: rcp.year, today: C.todayKey(), tally: t, qa: qa.rows });
    // 비운 할 일은 30일 뒤 기록에서 사라지므로, 세어 둔 수보다 줄지 않게 한다
    if (st.did.todos > sv.todos) { sv.todos = st.did.todos; recapKeep(sv); }
    st.did.todos = sv.todos;
    rcp.st = st;
    var d = st.did;
    rcp.cards = ['cover', st.chat.n && 'chat', st.dates.n && 'dates', st.photos.list.length && 'photos', st.qa.n && 'qa',
      (d.todos || d.bucket.length || d.hearts || d.quiz) && 'did', 'end'].filter(Boolean);
    return st;
  }
  /* 폰에 없는 예전 채팅을 끝까지 훑어 센다. 이미 센 데까지는 다시 받지 않는다. */
  function recapCount() {
    if (rcp.run) return rcp.run;
    var year = rcp.year, room = recapRoom(), sv = recapSaved(year), r = C.recapRange(year);
    var start = Math.min(C.archiveBefore(board) || 0, r.to), low = Math.max(r.from, sv.before);
    if (!room || !start || start <= low) { rcp.count = { state: 'ok', n: 0 }; return Promise.resolve(true); }
    if (isOffline()) { rcp.count = { state: 'fail', n: 0 }; return Promise.resolve(false); }
    var t = C.recapTally(sv.tally), seen = {}, pages = 0;
    rcp.count = { state: 'busy', n: 0 };
    function page(before) {
      if (++pages > RECAP_PAGES_MAX) throw new Error('too many');
      return rpcCall(chatOn() ? 'dory_get_notes_before' : 'dory_get_archived_notes', { p_room: room, p_before: before, p_limit: RECAP_PAGE }, 20000).then(function (res) {
        if (room !== recapRoom() || year !== rcp.year) throw new Error('stale');
        if (!res || !res.ok || !Array.isArray(res.data)) throw new Error('failed');
        var raws = [], oldest = before;
        res.data.forEach(function (x) {
          if (!x || !x.data || typeof x.data !== 'object') return;
          raws.push(x.data);
          var c = Number(x.data.createdAt) || 0;
          if (c && c < oldest) oldest = c;
        });
        C.recapAdd(t, C.normalizeBoard({ notes: raws }).notes, low, start, seen);
        rcp.count.n = Object.keys(seen).length;
        setEditText('recapCountN', rcp.count.n.toLocaleString('ko-KR') + '개째');
        if (res.data.length < RECAP_PAGE || oldest < low || oldest >= before) return true;
        // 같은 시각에 쓴 채팅이 쪽 사이에서 빠지지 않게 1ms 겹쳐 받는다(같은 id는 한 번만 센다)
        return page(oldest + 1 < before ? oldest + 1 : oldest);
      });
    }
    var run = Promise.resolve().then(function () { return page(start); }).then(function () {
      t.photos = t.photos.filter(function (p) { return C.isPhotoUrl(p.u); });
      sv = recapSaved(year);
      sv.before = start; sv.tally = t;
      recapKeep(sv);
      return true;
    }).then(null, function () { return false; }).then(function (ok) {
      if (rcp.run === run) rcp.run = null;
      if (room !== recapRoom() || year !== rcp.year) return false;
      rcp.count.state = ok ? 'ok' : 'fail';
      recapRepaint();
      return ok;
    });
    rcp.run = run;
    return run;
  }
  /* 숫자가 바뀌었을 때: 보던 카드는 그대로 두고 값만 새로 그린다 */
  function recapRepaint() {
    if (!rcp.open) return;
    var key = rcp.cards[rcp.i];
    recapRefresh();
    var at = rcp.cards.indexOf(key);
    rcp.i = at >= 0 ? at : Math.min(rcp.i, rcp.cards.length - 1);
    paintRecap(true);
  }

  /* ---- 카드 ---- */
  function rcNum(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function rcBig(n, unit, id) { return h('p', { className: 'rc-big', attrs: { id: id } }, [h('b', { text: rcNum(n) }), unit]); }
  function rcHead(text) { return h('h3', { className: 'rc-h', text: text }); }
  function rcText(text, cls) { return h('p', { className: cls || 'rc-p', text: text }); }
  function rcTogether(st) {
    if (!st.together) return '';
    var n = rcNum(st.together.days);
    return st.asof === C.todayKey() ? '함께한 지 ' + n + '일째' : '이날까지 ' + n + '일을 함께했어요';
  }
  var RECAP_CARDS = {
    cover: function (st) {
      var c = h('canvas', { className: 'rc-art', attrs: { 'aria-hidden': 'true' } });
      recapArtFit(c, 'hold', 6);
      return [
        rcText(st.span ? '도리보드에 담은 ' + rcNum(st.span) + '일' : '도리보드', 'rc-eyebrow'),
        h('h3', { className: 'rc-title' }, ['우리의', h('b', { text: String(st.year) })]),
        c,
        st.together ? rcText(rcTogether(st), 'rc-lead') : null,
        rcText('눌러서 넘겨 보세요', 'rc-hint')
      ];
    },
    chat: function (st, o) {
      var ch = st.chat, busy = rcp.count.state === 'busy', fail = rcp.count.state === 'fail';
      if (busy) return [rcHead('주고받은 채팅'), h('p', { className: 'rc-big wait' }, [h('b', { text: '세는 중…' })]),
        h('p', { className: 'rc-p' }, ['지난 채팅을 훑고 있어요 · ', h('span', { text: rcNum(rcp.count.n) + '개째', attrs: { id: 'recapCountN' } })])];
      var top = ch.stickers.filter(function (s) { return stickersReady() && root.DoryStickers.has(s.id); })[0];
      var cv = null;
      if (top) { cv = h('canvas', { className: 'rc-stk', attrs: { 'aria-hidden': 'true' } }); o.mount = root.DoryStickers.mount(cv, top.id); }
      return [
        rcHead('주고받은 채팅'), rcBig(ch.n, '개'),
        fail ? h('p', { className: 'rc-p' }, ['최근 채팅만 센 숫자예요 ', h('button', { className: 'rc-retry', text: '다시 세기', attrs: { type: 'button', id: 'recapRetry' }, on: { click: function () { recapCount(); recapRepaint(); } } })]) : null,
        ch.day ? h('div', { className: 'rc-box' }, [h('small', { text: '가장 수다스러웠던 날' }), h('b', { text: qaDayLabel(ch.day) }), h('span', { text: rcNum(ch.dayN) + '개' })]) : null,
        top ? h('div', { className: 'rc-box rc-box-stk' }, [cv, h('div', {}, [h('small', { text: '가장 많이 쓴 이모티콘' }), h('b', { text: stkText(top.id) }), h('span', { text: rcNum(top.n) + '번' })])]) : null
      ];
    },
    dates: function (st) {
      var d = st.dates, show = d.titles.slice(-8).reverse(), more = d.n - show.length;
      return [
        rcHead('함께 다녀온 데이트'), rcBig(d.n, '곳'),
        h('ul', { className: 'rc-chips' }, show.map(function (x) { return h('li', { text: x }); }).concat(more > 0 ? [h('li', { className: 'more', text: '외 ' + more + '곳' })] : [])),
        d.best ? h('div', { className: 'rc-box rc-quote' }, [h('small', { text: d.best.title })].concat(d.best.reviews.filter(function (r) { return r.text; }).map(reviewLine))) : null,
        d.again ? rcText('또 가고 싶은 곳 ' + d.again + '곳', 'rc-lead') : null
      ];
    },
    photos: function (st) {
      var n = st.photos.list.length, want = n >= 9 ? 9 : n >= 6 ? 6 : n >= 4 ? 4 : n;
      var grid = h('div', { className: 'rc-photos n' + want, attrs: { role: 'img', 'aria-label': '사진 ' + want + '장' } });
      C.recapPick(st.photos.list, want).forEach(function (p) {
        var img = thumbImg(p.u, { alt: '', draggable: 'false' }), left = img.getAttribute('src') === p.u ? 1 : 2;
        var tile = h('span', {}, [img]);
        img.addEventListener('error', function () { if (--left <= 0 && tile.parentNode) tile.parentNode.removeChild(tile); }); // 지워진 사진은 칸째 뺀다
        grid.appendChild(tile);
      });
      return [rcHead('함께 남긴 사진'), rcp.count.state === 'busy' ? null : rcBig(st.photos.n, '장'), grid];
    },
    qa: function (st) {
      var l = st.qa.loved;
      return [
        rcHead('둘 다 오늘의 질문에 답한 날'), rcBig(st.qa.n, '일'),
        l ? h('div', { className: 'rc-box rc-qa' }, [
          h('small', { text: '❤️ 하트를 받은 답 · ' + qaDayLabel(l.day) }),
          l.q ? h('b', { text: l.q }) : null,
          h('p', { className: 'plan-rv ' + ownerClass(l.user) }, [h('b', { text: l.user }), ' ' + (l.text.length > 140 ? l.text.slice(0, 140).trim() + '…' : l.text)])
        ]) : null
      ];
    },
    did: function (st) {
      var d = st.did;
      function row(ic, label, n, unit, sub) {
        return n ? h('li', {}, [h('i', { text: ic, attrs: { 'aria-hidden': 'true' } }), h('span', {}, [label, sub ? h('small', { text: sub }) : null]), h('b', { text: rcNum(n) + unit })]) : null;
      }
      var bs = d.bucket.slice(-3).join(' · ') + (d.bucket.length > 3 ? ' 외 ' + (d.bucket.length - 3) + '개' : '');
      return [rcHead('같이 해낸 것'), h('ul', { className: 'rc-did' }, [
        row('✅', '끝낸 할 일', d.todos, '개'),
        row('⭐', '이룬 버킷리스트', d.bucket.length, '개', bs),
        row('❤️', '달력에 붙인 하트', d.hearts, '개'),
        row('🎨', '맞힌 그림 퀴즈', d.quiz, '개')
      ])];
    },
    end: function (st, o) {
      var busy = rcp.count.state === 'busy';
      var nums = recapNumbers(st);
      var cv = o.canvas = recapDrawImage(st, nums);
      if (cv) { cv.className = 'rc-image'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', '우리의 ' + st.year + '. ' + nums.map(function (x) { return x.label + ' ' + x.n + x.unit; }).join(', ')); }
      return [
        cv,
        h('div', { className: 'rc-actions' }, [
          h('button', { className: 'btn rc-btn', text: busy ? '채팅을 세는 중…' : '이미지로 저장', attrs: { type: 'button', id: 'recapSave', disabled: busy || !cv }, on: { click: recapSave } }),
          h('button', { className: 'btn primary rc-btn', text: rcp.sent ? '보냈어요 ✓' : '채팅에 보내기', attrs: { type: 'button', id: 'recapSend', disabled: busy || !cv || rcp.sent }, on: { click: recapSend } })
        ])
      ];
    }
  };
  /* 마지막 장의 대표 숫자(최대 4개). 채팅을 다 세지 못했으면 채팅·사진 수는 넣지 않는다. */
  function recapNumbers(st) {
    var whole = rcp.count.state === 'ok';
    return [
      { label: '함께한 날', n: st.together ? st.together.days : 0, unit: '일' },
      { label: '주고받은 채팅', n: whole ? st.chat.n : 0, unit: '개' },
      { label: '다녀온 데이트', n: st.dates.n, unit: '곳' },
      { label: '남긴 사진', n: whole ? st.photos.n : 0, unit: '장' },
      { label: '함께 답한 질문', n: st.qa.n, unit: '일' },
      { label: '끝낸 할 일', n: st.did.todos, unit: '개' },
      { label: '달력에 붙인 하트', n: st.did.hearts, unit: '개' }
    ].filter(function (x) { return x.n > 0; }).slice(0, 4).map(function (x) { return { label: x.label, n: rcNum(x.n), unit: x.unit }; });
  }

  /* ---- 그림 ---- */
  /* 두 사람과 고슴도치를 가운데(cx)·바닥(bottom)에 맞춰 그린다. s = 한 칸 크기 */
  function recapArtSize(s) { var D = root.DoryCouple, p = Math.max(1, Math.round(s * 0.7)); return { p: p, w: D.GW * 2 * s + s * 2 + 24 * p, h: D.GH * s + s * 2 }; }
  function recapArt(x, cx, bottom, s, pose) {
    var D = root.DoryCouple;
    if (!D) return;
    var z = recapArtSize(s), left = Math.round(cx - z.w / 2);
    function put(g, ox, oy, q) {
      for (var j = 0; j < g.length; j++) for (var i = 0; i < g[j].length; i++) if (g[j][i]) { x.fillStyle = g[j][i]; x.fillRect(ox + i * q, oy + j * q, q, q); }
    }
    put(D.paint('모고도리', { pose: pose, holdSide: 1, frame: 0, look: 1 }), left, bottom - D.GH * s, s);
    put(D.paint('도리', { pose: pose, holdSide: -1, frame: 0, look: -1 }), left + D.GW * s, bottom - D.GH * s, s);
    var pet = D.paintPet({ pose: 'happy', frame: 0 });
    put(pet, left + D.GW * 2 * s + s * 2, bottom - pet.length * z.p, z.p);
  }
  function recapArtFit(c, pose, s) {
    if (!root.DoryCouple || !c.getContext) return;
    var z = recapArtSize(s), x;
    c.width = z.w; c.height = z.h;
    x = c.getContext('2d');
    if (x) recapArt(x, z.w / 2, z.h, s, pose);
  }
  function recapRound(x, l, t, w, hh, r) {
    x.beginPath();
    x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + hh, r); x.arcTo(l + w, t + hh, l, t + hh, r); x.arcTo(l, t + hh, l, t, r); x.arcTo(l, t, l + w, t, r);
    x.closePath();
  }
  function recapDrawImage(st, nums) {
    var c = h('canvas'), x = c.getContext && c.getContext('2d');
    if (!x || !x.createLinearGradient) return null;
    c.width = RECAP_W; c.height = RECAP_H;
    var F = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", sans-serif';
    var bg = x.createLinearGradient(0, 0, RECAP_W * 0.4, RECAP_H);
    bg.addColorStop(0, '#ffe3e8'); bg.addColorStop(0.55, '#fff1e2'); bg.addColorStop(1, '#ffe9c9');
    x.fillStyle = bg; x.fillRect(0, 0, RECAP_W, RECAP_H);
    x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    function text(s, cx, y, size, weight, color, max) {
      do { x.font = weight + ' ' + size + 'px ' + F; size -= 2; } while (max && size > 20 && x.measureText(s).width > max);
      x.fillStyle = color; x.fillText(s, cx, y);
    }
    text('모고도리 ♥ 도리', RECAP_W / 2, 118, 38, '700', '#bf2f49');
    text('우리의 ' + st.year, RECAP_W / 2, 236, 112, '800', '#2c2226');
    var tiles = Math.ceil(nums.length / 2), tileH = 220, gap = 28, side = 70;
    var tilesTop = RECAP_H - 120 - (tiles * tileH + Math.max(0, tiles - 1) * gap);
    var floor = tilesTop - 44, s = Math.min(12, Math.floor((floor - 290) / 36));
    x.fillStyle = 'rgba(191, 47, 73, .1)';
    x.beginPath(); if (x.ellipse) x.ellipse(RECAP_W / 2, floor, 400, 20, 0, 0, Math.PI * 2); x.fill();
    recapArt(x, RECAP_W / 2, floor, s, 'cheer');
    nums.forEach(function (n, i) {
      var alone = i === nums.length - 1 && nums.length % 2 === 1;
      var w = alone ? RECAP_W - side * 2 : (RECAP_W - side * 2 - gap) / 2;
      var l = side + (i % 2) * (w + gap), t = tilesTop + Math.floor(i / 2) * (tileH + gap);
      x.fillStyle = 'rgba(255, 255, 255, .82)'; recapRound(x, l, t, w, tileH, 40); x.fill();
      text(n.label, l + w / 2, t + 74, 36, '600', '#73666b', w - 40);
      text(n.n + n.unit, l + w / 2, t + 164, 80, '800', '#bf2f49', w - 40);
    });
    text('도리보드' + (st.span ? '에 담은 ' + rcNum(st.span) + '일' : ''), RECAP_W / 2, RECAP_H - 48, 32, '600', '#73666b');
    return c;
  }
  function recapDownload(blob) {
    var url = URL.createObjectURL(blob), a = h('a', { attrs: { href: url, download: 'dory-' + rcp.year + '.png', rel: 'noopener' } });
    document.body.appendChild(a);
    try { a.click(); } catch (e) { /* 아래 정리로 */ }
    setTimeout(function () { if (a.parentNode) a.parentNode.removeChild(a); URL.revokeObjectURL(url); }, 4000);
    toast('이미지를 저장했어요');
  }
  /* 아이폰은 공유 창의 '이미지 저장'이 사진 앱으로 가는 길이라 그 창을 띄우고, 나머지는 바로 내려받는다 */
  function recapSave() {
    var b = rcp.blob, nav = root.navigator || {};
    if (!b) { toast('이미지를 만드는 중이에요. 잠시 뒤 다시 눌러 주세요'); return false; }
    var file = null;
    try { file = new root.File([b], 'dory-' + rcp.year + '.png', { type: 'image/png' }); } catch (e) { file = null; }
    if (isIos() && file && nav.share && nav.canShare && nav.canShare({ files: [file] })) {
      nav.share({ files: [file] }).then(null, function (err) { if (!err || err.name !== 'AbortError') recapDownload(b); });
      return true;
    }
    recapDownload(b);
    return true;
  }
  function recapSend() {
    if (rcp.sent || !rcp.canvas) return false;
    var url = '';
    [0.9, 0.75, 0.6].some(function (q) {
      try { url = C.safePhoto(rcp.canvas.toDataURL('image/jpeg', q)); } catch (e) { url = ''; }
      return !!url;
    });
    if (!url) { toast('이미지를 만들지 못했어요'); return false; }
    rcp.sent = true;
    var item = addNoteOptimistic({ author: cfg.user, text: '우리의 ' + rcp.year, photo: url, photos: [url] });
    if (!noteHasPendingPhoto(item)) rtSendNote(item);
    outboxQueue(item);
    var b = $id('recapSend');
    if (b) { b.textContent = '보냈어요 ✓'; b.disabled = true; }
    toast('채팅에 보냈어요', function () { closeRecap(); switchTab('notes'); }, '보기');
    return item;
  }

  /* ---- 화면 ---- */
  /* 카드 한 장을 만든다. 화면에 앉히기 전(옆에서 끌려 들어오는 중)일 수도 있어, 이모티콘·이미지는 카드에 달아 둔다. */
  function recapCard(key, moving) {
    var o = { mount: null, canvas: null };
    o.el = h('div', { className: 'rc-card rc-c-' + key + (moving ? ' in' : '') }, RECAP_CARDS[key](rcp.st, o).filter(Boolean));
    return o;
  }
  function recapUnmount(o) { if (o && o.mount) { try { o.mount.destroy(); } catch (e) { /* 무시 */ } o.mount = null; } }
  function recapSeat(c) {
    var stage = $id('recapStage'), cv = c.canvas;
    recapUnmount(rcp.card);
    rcp.card = c;
    rcp.canvas = cv; rcp.blob = null;
    clear(stage);
    stage.appendChild(c.el);
    stage.scrollTop = 0;
    if (cv && rcp.count.state !== 'busy' && cv.toBlob) cv.toBlob(function (b) { if (rcp.canvas === cv) rcp.blob = b; }, 'image/png'); // 누르자마자 공유 창이 뜨게 미리 만든다
  }
  function paintRecapHead() {
    $id('recap').setAttribute('data-card', rcp.cards[rcp.i]);
    setEditText('h-recap', '우리의 ' + rcp.year);
    fillBox('recapBars', rcp.cards.map(function (k, i) { return h('i', { className: i <= rcp.i ? 'on' : '' }); }));
    setEditText('recapPos', (rcp.i + 1) + ' / ' + rcp.cards.length);
    if ($id('recapPrev')) $id('recapPrev').disabled = rcp.i === 0;
    if ($id('recapNext')) $id('recapNext').disabled = rcp.i === rcp.cards.length - 1;
  }
  function paintRecap(still) {
    if (!$id('recapStage') || !$id('recap') || !rcp.st) return;
    recapDragClear();
    paintRecapHead();
    recapSeat(recapCard(rcp.cards[rcp.i], !still));
  }
  function recapGo(d) {
    if (rcp.land) recapLand(); // 넘어가는 중이면 먼저 앉히고
    var to = Math.max(0, Math.min(rcp.cards.length - 1, rcp.i + d));
    if (!rcp.open || to === rcp.i) return false;
    rcp.i = to;
    paintRecap();
    return true;
  }

  /* ---- 손가락을 따라 넘기기 (v1.9.52, 판정은 사진 크게 보기와 같은 SWIPE) ---- */
  function recapWide() { return ($id('recapStage').clientWidth || 0) + 16; }
  function recapDragClear() {
    if (rcp.land) { clearTimeout(rcp.land); rcp.land = 0; }
    if (rcp.peek) { recapUnmount(rcp.peek.card); if (rcp.peek.box.parentNode) rcp.peek.box.parentNode.removeChild(rcp.peek.box); rcp.peek = null; }
    if (rcp.card) { rcp.card.el.style.transition = ''; rcp.card.el.style.transform = ''; }
  }
  function recapShift(dx, ms) {
    var t = ms ? 'transform ' + ms + 'ms ' + SWIPE.ease : 'none';
    rcp.card.el.style.transition = t;
    rcp.card.el.style.transform = 'translateX(' + dx + 'px)';
    if (rcp.peek) { rcp.peek.box.style.transition = t; rcp.peek.box.style.transform = 'translateX(' + (dx + rcp.peek.side * recapWide()) + 'px)'; }
  }
  function recapFollow(s) {
    if (s.axis !== 'x' || !rcp.card) return;
    var side = s.dx < 0 ? 1 : -1, key = rcp.cards[rcp.i + side], stage = $id('recapStage');
    if (rcp.peek && rcp.peek.side !== side) recapDragClear();
    if (!rcp.peek && key) {
      var card = recapCard(key);
      rcp.peek = { side: side, card: card, box: h('div', { className: 'rc-peek', attrs: { 'aria-hidden': 'true' } }, [card.el]) };
      rcp.peek.box.style.top = stage.scrollTop + 'px';
      stage.appendChild(rcp.peek.box);
      recapShift(0);
    }
    recapShift(key ? s.dx : swipeResist(s.dx, recapWide()));
  }
  function recapRelease(s) {
    var side = s.dx < 0 ? 1 : -1, ms = calmMotion() ? 1 : SWIPE.ms;
    if (s.axis !== 'x' || !rcp.card) return false;
    if (!rcp.peek || !swipePasses(s.dx, s.vx, recapWide(), s)) {
      recapShift(0, ms);
      rcp.land = setTimeout(recapDragClear, ms);
      return false;
    }
    rcp.i += side;
    rcp.peek.go = true;
    paintRecapHead();
    recapShift(-side * recapWide(), ms);
    rcp.land = setTimeout(recapLand, ms);
    return true;
  }
  /* 옆에서 들어온 카드를 그대로 앉힌다(다시 만들면 사진이 깜빡인다) */
  function recapLand() {
    var p = rcp.peek;
    clearTimeout(rcp.land); rcp.land = 0;
    if (!p || !p.go) { recapDragClear(); return; }
    rcp.peek = null;
    recapSeat(p.card);
  }
  function openRecap(year) {
    var box = $id('recap');
    if (!box || rcp.open) return false;
    rcp.open = true;
    rcp.year = year || C.recapWhen(C.todayKey()).year;
    rcp.i = 0; rcp.sent = false;
    recapCount();
    recapRefresh();
    paintRecap();
    box.hidden = false;
    box.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    backOpen('recap', closeRecap);
    qaFetch(true).then(function (ok) { if (ok) recapRepaint(); });
    var x = $id('recapClose');
    if (x && x.focus) { try { x.focus({ preventScroll: true }); } catch (e) { /* 무시 */ } }
    return true;
  }
  function closeRecap(fromBack) {
    var box = $id('recap');
    if (!rcp.open) return false;
    if (fromBack !== true) backClosed('recap');
    rcp.open = false;
    recapDragClear();
    recapUnmount(rcp.card);
    rcp.card = null;
    rcp.blob = rcp.canvas = null;
    if (box) { box.hidden = true; box.setAttribute('aria-hidden', 'true'); clear($id('recapStage')); }
    document.body.style.overflow = '';
    maybeApplyPendingUpdate();
    return true;
  }
  function bindRecap() {
    var box = $id('recap');
    if (!box) return;
    if ($id('recapOpen')) $id('recapOpen').addEventListener('click', function () { openRecap(); });
    $id('recapClose').addEventListener('click', function () { closeRecap(); });
    $id('recapPrev').addEventListener('click', function () { recapGo(-1); });
    $id('recapNext').addEventListener('click', function () { recapGo(1); });
    // 화면 누르기: 왼쪽 3분의 1은 앞 장, 나머지는 다음 장
    box.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('button, a, .rc-nav, .rc-top')) return;
      if (Date.now() - rcp.swipedAt < 400) return;
      recapGo(e.clientX < box.clientWidth / 3 ? -1 : 1);
    });
    /* v1.9.52: 손가락을 따라 넘어간다. 위아래 스크롤은 브라우저가 한다(touch-action: pan-y).
       움직임은 손가락이 처음 닿은 것(tg)에서 직접 듣는다 — 넘어가는 중에 또 밀면 그 카드가 화면에서 빠지는데,
       빠진 것에 온 신호는 바깥(box)까지 올라오지 않는다. */
    var drag = null, tg = null;
    function settle() { if (rcp.card) { recapShift(0, SWIPE.ms); rcp.land = setTimeout(recapDragClear, SWIPE.ms); } }
    function hear(on) {
      if (!tg) return;
      var fn = on ? 'addEventListener' : 'removeEventListener';
      tg[fn]('touchmove', onMove, { passive: true }); tg[fn]('touchend', onEnd, { passive: true }); tg[fn]('touchcancel', onCancel, { passive: true });
      if (!on) tg = null;
    }
    function onMove(e) {
      var p = drag && e.touches && e.touches[0];
      if (p && rcp.open) recapFollow(swipeMove(drag, p.clientX, p.clientY));
    }
    function onEnd(e) {
      var p = e.changedTouches && e.changedTouches[0], s = drag;
      drag = null; hear(false);
      if (!s || !p || !rcp.open) return;
      if (!s.axis) swipeMove(s, p.clientX, p.clientY);
      if (s.axis !== 'x') return;
      rcp.swipedAt = Date.now();
      if (!rcp.peek) recapFollow(s);
      recapRelease(s);
    }
    function onCancel() { if (drag && drag.axis === 'x') settle(); drag = null; hear(false); }
    box.addEventListener('touchstart', function (e) {
      var p = e.touches && e.touches.length === 1 ? e.touches[0] : null;
      if (rcp.land) recapLand();
      if (drag && drag.axis === 'x') settle(); // 밀다가 두 번째 손가락이 닿음
      hear(false);
      drag = p ? swipeStart(p.clientX, p.clientY) : null;
      if (p) { tg = e.target; hear(true); }
    }, { passive: true });
    document.addEventListener('keydown', function (e) {
      if (!rcp.open || !e || e.doryConfirmClosed) return;
      if (e.key === 'ArrowRight') recapGo(1);
      else if (e.key === 'ArrowLeft') recapGo(-1);
      else if (e.key === 'Escape') closeRecap();
    });
  }

  /* ================= 우리 둘 도트 캐릭터 (v1.9.6) =================
     couple.js(window.DoryCouple)의 작은 무대를 두 군데 띄운다.
       · 맨 위 머리줄 오른쪽(#coupleTop) — 늘 걸어 다니다 가끔 손잡기
       · 채팅이 하나도 없을 때 빈 화면 안 — 같은 무대를 크게(한 번 만들어 두고 빈 상자에 옮겨 붙임)
     할 일·데이트 완료, 상대 채팅, 기념일 당일(하루 한 번)에 반응한다. 서버 통신 없음. */
  var LS_COUPLE_ANN = 'couple-board:couple-ann:v1';
  var cp = { top: null, chatEl: null, chat: null, today: null }; // v1.9.17: 오늘 탭 큰 무대
  function coupleMountTop() {
    var el = $id('coupleTop');
    if (!el || cp.top || !root.DoryCouple) return;
    // v1.9.12: 머리 위 자리가 없어 말풍선은 무대 왼쪽으로 조금 넘쳐 그린다(bleed)
    try { cp.top = root.DoryCouple.mount(el, { scale: 2, me: cfg.user, bleed: { l: 96, r: 10 } }); } catch (e) { cp.top = null; }
  }
  function coupleChatNode() {
    if (!root.DoryCouple || !root.document) return null;
    if (!cp.chatEl) {
      cp.chatEl = h('div', { className: 'couple-stage couple-stage-chat', attrs: { 'aria-hidden': 'true' } });
    }
    return cp.chatEl;
  }
  function coupleMountChat() {
    if (cp.chat || !cp.chatEl || !cp.chatEl.isConnected) return;
    try { cp.chat = root.DoryCouple.mount(cp.chatEl, { scale: 4, me: cfg.user }); } catch (e) { cp.chat = null; }
  }
  function coupleReact(kind, who) {
    [cp.top, cp.chat, cp.today].forEach(function (st) { if (st) { try { st.react(kind, who); } catch (e) { /* 그림은 덤 */ } } });
  }
  /* 오늘이 기념일이면 하루 한 번 둘이 만세 */
  function coupleAnnCheck() {
    if (!cp.top) return;
    var today = C.todayKey();
    var s = C.summaryLists(board, { today: today, user: cfg.user });
    var hit = (s.anns || []).some(function (a) { return a.days === 0; });
    if (!hit || readLS(LS_COUPLE_ANN) === today) return;
    writeLS(LS_COUPLE_ANN, today);
    setTimeout(function () { coupleReact('ann'); }, 900);
  }

  /* ================= 오프라인 전송 대기열 (v1.8.24) =================
     네트워크가 끊겼거나 서버가 받지 못했을 때 쪽지를 잃지 않게 한다.
       · 보낸 쪽지는 먼저 폰의 보드에 들어가고, 대기열(couple-board:outbox:v1)에 id가 적힌다.
       · 화면에는 말풍선 옆에 '전송 대기 중'이 붙고, 연결이 돌아오면 저절로 보내진다.
       · 보낼 때 사진이 data URL이면 upload-photo로 올려 주소로 바꾼 뒤 보드·서버에 쓴다.
       · 성공해야만 대기열에서 지운다(순서 유지: 앞의 것이 실패하면 뒤는 기다린다).
     대기열에는 id·방·시각만 담는다(글·사진은 이미 보드에 있다). */
  var OUTBOX_MAX = 30;          // 한 번에 들고 있는 대기 쪽지 수
  var OUTBOX_RETRY_MS = 15000;  // 실패 뒤 다시 해 보는 간격
  var outbox = { items: [], busy: false, timer: 0, sending: '', lastErr: '' };

  function outboxSave() {
    try { return writeLS(LS_OUTBOX, JSON.stringify(outbox.items)); } catch (e) { return false; }
  }

  function outboxLoad() {
    var raw = readLS(LS_OUTBOX);
    var list = [];
    try { list = raw ? JSON.parse(raw) : []; } catch (e) { list = []; }
    outbox.items = (Array.isArray(list) ? list : []).filter(function (e) {
      return e && typeof e === 'object' && /^[A-Za-z0-9_-]{1,40}$/.test(String(e.id || ''));
    }).slice(-OUTBOX_MAX).map(function (e) {
      return { id: String(e.id), room: String(e.room || ''), at: Number(e.at) || 0, notified: e.notified === true };
    });
    return outbox.items.length;
  }

  function outboxHas(id) {
    for (var i = 0; i < outbox.items.length; i++) if (outbox.items[i].id === id) return true;
    return false;
  }

  function outboxCount() { return outbox.items.length; }

  function outboxAdd(id) {
    if (!id || !syncConfigured()) return false;
    if (!outboxHas(id)) {
      outbox.items.push({ id: String(id), room: roomCode(), at: Date.now(), notified: false });
      if (outbox.items.length > OUTBOX_MAX) outbox.items = outbox.items.slice(outbox.items.length - OUTBOX_MAX);
      outboxSave();
    }
    if (ui.tab === 'notes') renderNotes();
    return true;
  }

  /* 이미 알림을 보냈던 쪽지는 전송이 끝나도 다시 알리지 않는다(중복 알림 방지). */
  function outboxEntry(id) {
    for (var i = 0; i < outbox.items.length; i++) if (outbox.items[i].id === id) return outbox.items[i];
    return null;
  }

  function outboxMarkNotified(id) {
    var entry = outboxEntry(id);
    if (!entry || entry.notified) return false;
    entry.notified = true;
    outboxSave();
    return true;
  }

  function outboxDrop(id) {
    var before = outbox.items.length;
    outbox.items = outbox.items.filter(function (e) { return e.id !== id; });
    if (outbox.items.length === before) return false;
    outboxSave();
    if (ui.tab === 'notes') renderNotes();
    return true;
  }

  function outboxSchedule(ms) {
    if (!outbox.items.length || outbox.timer || !syncConfigured()) return false;
    var wait = (typeof ms === 'number' && ms >= 0) ? ms : OUTBOX_RETRY_MS;
    outbox.timer = setTimeout(function () { outbox.timer = 0; flushOutbox(); }, wait);
    return true;
  }

  /* 막 보낸 쪽지를 대기열에 넣고 바로 보내 본다. (로컬 모드면 대기열을 쓰지 않는다)
     온라인이면 예전처럼 지금 바로 알림도 보낸다 — 서버 저장이 늦어져도 상대 폰은 바로 안다.
     (전송이 끝난 뒤 같은 쪽지로 알림을 또 보내지 않으려고 notified를 적어 둔다) */
  function outboxQueue(item) {
    if (!item || !item.id || !syncConfigured()) return false;
    outboxAdd(item.id);
    var online = !(root.navigator && root.navigator.onLine === false);
    if (online) {
      notifyOthers('notes', item);
      outboxMarkNotified(item.id);
    }
    flushOutbox();
    return true;
  }

  /* 대기 중인 쪽지 하나를 서버에 올린다. 사진이 data URL이면 먼저 Storage로 올린다.
     성공하면 true, 다시 시도해야 하면 false. */
  function pushNoteNow(item, entry) {
    var photos = C.notePhotos(item);
    var need = photos.some(photoUploadable);
    var work = need ? uploadPhotos(photos)
      : Promise.resolve({ ok: true, photos: photos, retry: false, error: '' });
    return work.then(function (st) {
      if (!st || !st.ok) { outbox.lastErr = (st && st.error) || 'upload'; return false; }
      var srcs = (st.photos && st.photos.length) ? st.photos : photos;
      if (need && srcs.join('\n') !== photos.join('\n')) {
        board = C.updateItem(board, 'notes', item.id, { photo: srcs[0] || '', photos: srcs }, Date.now());
        saveData();
        renderAll();
      }
      var fresh = findItem('notes', item.id);
      if (!fresh) return true; // 보내는 사이 지워짐 — 대기열에서 빼면 된다
      // v1.8.29: 사진을 Storage 주소로 바꾼 직후(DB 저장 전) 상대 폰으로 바로 보낸다.
      //   받는 쪽은 같은 id면 updatedAt이 더 새로울 때만 반영하므로 두 번 가도 안전하다.
      rtSendNote(fresh);
      return syncNow({ silent: true, force: true }).then(function (ok) {
        // v1.8.32: E = 전송 버튼 → DB 저장(서버 응답) 완료
        if (ok) perfMark(item.id, 'E');
        if (!ok) { outbox.lastErr = sync.lastError || 'sync'; return false; }
        if (!entry || !entry.notified) notifyOthers('notes', fresh);
        return true;
      });
    });
  }

  /* 대기열을 순서대로 보낸다. 실패한 항목에서 멈춰 순서를 지킨다. */
  function flushOutbox() {
    if (outbox.busy) return Promise.resolve(0);
    if (!outbox.items.length) return Promise.resolve(0);
    if (!syncConfigured()) return Promise.resolve(0);
    if (root.navigator && root.navigator.onLine === false) { outbox.lastErr = 'offline'; return Promise.resolve(0); }
    outbox.busy = true;
    if (outbox.timer) { clearTimeout(outbox.timer); outbox.timer = 0; }
    var sent = 0;
    var stopped = false; // 한 건이라도 실패해 멈췄는지
    var queue = outbox.items.slice();
    function finish() {
      outbox.busy = false;
      outbox.sending = '';
      /* v1.8.32: 전체 채팅 목록을 다시 그리지 않고, 대기 표시가 달라지는 쪽지의 시간 줄만 고친다. */
      if (ui.tab === 'notes') {
        for (var k = 0; k < outbox.items.length; k++) paintNoteMeta(outbox.items[k].id);
      }
      if (outbox.items.length) {
        /* v1.8.28: 보내는 도중에 들어온 쪽지가 있으면 15초를 기다리지 않고 바로 이어서 보낸다.
           (실패해서 멈춘 것이면 예전처럼 잠시 뒤 다시 해 본다) */
        if (sent > 0 && !stopped) { outbox.timer = 0; flushOutbox(); }
        else outboxSchedule(OUTBOX_RETRY_MS);
      }
      return sent;
    }
    function step(i) {
      if (i >= queue.length) return Promise.resolve();
      var entry = queue[i];
      if (!entry || !outboxHas(entry.id)) return step(i + 1);
      if (entry.room && entry.room !== roomCode()) { outboxDrop(entry.id); return step(i + 1); }
      var item = findItem('notes', entry.id);
      if (!item || item.deleted) { outboxDrop(entry.id); return step(i + 1); }
      outbox.sending = entry.id;
      /* v1.8.32: '전송 대기 중' 표시가 사라지는 것뿐이므로 그 쪽지의 시간 줄만 다시 만든다. */
      if (ui.tab === 'notes') paintNoteMeta(entry.id);
      return pushNoteNow(item, entry).then(function (ok) {
        if (!ok) { stopped = true; return undefined; } // 여기서 멈춘다(다음 기회에 앞의 것부터)
        outboxDrop(entry.id);
        sent++;
        if (pushRetryList().length) pushRetrySoon(1000); // v1.9.48: 늦게 올라간 채팅의 못 보낸 알림도 이때
        return step(i + 1);
      });
    }
    return step(0).then(finish, function () { return finish(); });
  }

  /* ================= 가져오기 / 내보내기 ================= */
  function download(filename, text) {
    var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    // click()이 예외를 던져도 만든 blob 주소는 반드시 풀어 준다(사파리는 대용량에서 드물게 던진다).
    try { a.click(); } catch (e) { /* 아래 정리로 넘어간다 */ }
    setTimeout(function () {
      try { if (a.parentNode) document.body.removeChild(a); } catch (e2) { /* 무시 */ }
      try { URL.revokeObjectURL(url); } catch (e3) { /* 무시 */ }
    }, 300);
  }

  function exportJSON() {
    var obj = C.exportObject(board);
    download('도리보드-' + C.todayKey() + '.json', JSON.stringify(obj, null, 2));
    writeLS(LS_BACKUP_AT, String(Date.now())); // v1.8.93: 마지막 백업 날짜
    renderBackupAge();
    toast('JSON 파일로 내보냈어요');
  }

  function importFromText(text) {
    var obj;
    try { obj = JSON.parse(text); } catch (e) {
      var dec = C.decodeShare(String(text).trim());
      if (!dec) { toast('JSON 형식이 아니에요'); return; }
      obj = { data: dec };
    }
    var incoming = C.importObject(obj);
    if (!incoming) { toast('도리 보드 데이터가 아니에요'); return; }
    var before = visible(board.shopping).length + visible(board.plans).length + visible(board.anniversaries).length + visible(board.notes).length;
    board = C.mergeBoards(board, incoming);
    commit();
    var after = visible(board.shopping).length + visible(board.plans).length + visible(board.anniversaries).length + visible(board.notes).length;
    toast('가져왔어요 · 항목 ' + before + ' → ' + after + '개');
  }

  function shareLink() {
    var code = C.encodeShare(board);
    var base = location.origin + location.pathname;
    return base + '#d=' + code;
  }

  function copyText(text) {
    if (root.navigator && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = null;
      try {
        ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        resolve();
      } catch (e) { reject(e); }
      // execCommand가 던지더라도 화면에 남은 임시 입력칸은 반드시 치운다.
      finally {
        try { if (ta && ta.parentNode) document.body.removeChild(ta); } catch (e2) { /* 무시 */ }
      }
    });
  }

  function handleShareLink() {
    var m = /[#&]d=([A-Za-z0-9\-_]+)/.exec(location.hash || '');
    if (!m) return;
    var incoming = C.decodeShare(m[1]);
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; }
    if (!incoming) return;
    var n = visible(incoming.shopping).length + visible(incoming.plans).length + visible(incoming.anniversaries).length + visible(incoming.notes).length;
    showConfirm({
      icon: '🔗',
      title: '공유 보드' + josa('보드') + ' 합칠까요?',
      message: '공유 링크의 보드(' + n + '개 항목)' + josa('항목') + ' 이 폰에 합쳐요. 지금 항목은 그대로 남아요.',
      confirmText: '합치기'
    }).then(function (ok) {
      if (!ok) return;
      board = C.mergeBoards(board, incoming);
      commit();
      toast('공유 보드' + josa('보드') + ' 합쳤어요');
    });
  }

  /* ================= 탭 전환 ================= */
  /* 주소에 탭을 적어 둔다: #tab=plans (기본 탭이면 지운다).
     replaceState를 쓰므로 뒤로가기 기록은 쌓지 않는다.
     앱 바로가기가 붙인 ?tab=... 는 해시로 옮긴 뒤 주소에서 지운다. */
  function cleanSearch(search) {
    var s = search || '';
    if (!/(?:^|[?&;])tab=/i.test(s)) return s;
    s = s.replace(/([?&;])tab=[a-z]*/ig, '$1').replace(/[?&;]+$/, '').replace(/([?&])&+/g, '$1');
    return s;
  }

  function setUrlTab(tab) {
    var want = (tab === C.DEFAULT_TAB) ? '' : C.tabHash(tab);
    var search = cleanSearch(location.search);
    if ((location.hash || '') === want && (location.search || '') === search) return;
    try {
      var url = location.pathname + search + want;
      if (root.history && typeof history.replaceState === 'function') history.replaceState(null, '', url);
    } catch (e) { /* 구형 브라우저/file:// — 아래에서 hash만 맞춘다 */ }
    try {
      // replaceState가 반영되지 않는 환경(테스트 포함)에서도 상태를 맞춰 둔다.
      // 브라우저에서는 이미 같은 값이라 이동이 일어나지 않는다.
      if ((location.hash || '') !== want) location.hash = want;
    } catch (e) { /* 무시 */ }
  }

  function rememberTab(tab) {
    writeLS(LS_TAB, tab);
    setUrlTab(tab);
  }

  function switchTab(tab) {
    if (!tab) return;
    if (C.TABS.indexOf(tab) < 0) return;
    // v1.8.34: 설정도 다른 탭과 똑같이 다룬다(시트를 여는 게 아니라 화면을 바꾸는 것).
    if (tab !== ui.tab) ui.lastTab = ui.tab; // 설정에서 Escape로 돌아갈 곳
    // v1.8.31: 채팅을 떠나면 미니 수정창은 접는다(저장하지 않은 글은 버린다).
    if (tab !== 'notes' && noteEditOpen()) closeNoteEdit();
    if (tab !== 'notes') hideNewBelow(); // v1.8.73
    // v1.8.42: 다른 탭으로 가면 사진 붙이기 메뉴도 접는다.
    if (tab !== 'notes' && notePhotoMenuOpen()) closeNotePhotoMenu();
    if (tab !== 'notes' && stickerPanelOpen()) closeStickerPanel(); // v1.9.25
    ui.tab = tab;
    if (seeTabNews(tab)) renderBadges(); // v1.9.39: 열어 본 탭의 '새 소식' 점은 끈다
    // v1.8.16: 다른 탭으로 가면 쪽지 입력 중(탭바 감춤) 상태를 바로 푼다.
    if (tab !== 'notes') setChatTyping(false);
    navShow(); // v1.8.96: 탭을 옮기면 탭바는 다시 보인다
    if (tab !== 'notes' && noteCamOpen()) closeNoteCam(); // v1.8.66: 다른 탭이면 카메라를 끈다
    if (tab !== 'notes') resetArchiveView(); // v1.8.53: 다시 들어오면 최근 쪽지만
    var prevTab = ui.lastTab;
    Array.prototype.forEach.call(document.querySelectorAll('.view'), function (v) { v.classList.remove('active'); });
    var target = $id('view-' + tab);
    if (target) {
      /* v1.8.76: 오른쪽 탭으로 가면 오른쪽에서, 왼쪽 탭이면 왼쪽에서 들어온다. */
      var order = ['today', 'shopping', 'plans', 'ann', 'notes', 'settings'];
      var from = order.indexOf(prevTab), to = order.indexOf(tab);
      if (from >= 0 && to >= 0 && from !== to) target.setAttribute('data-enter', to > from ? 'next' : 'prev');
      else target.removeAttribute('data-enter');
      target.classList.add('active');
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (b) {
      var on = b.getAttribute('data-tab') === tab;
      // v1.8.85: 새로 고른 탭의 아이콘이 통! 튄다(같은 탭을 다시 누르면 그대로)
      if (on && prevTab !== tab && !b.classList.contains('active') && b.parentNode && b.parentNode.classList && b.parentNode.classList.contains('tabbar')) {
        boing(b.querySelector && b.querySelector('.ico'), [{ transform: 'scale(.7) translateY(2px)' }, { transform: 'scale(1.18) translateY(-3px)', offset: 0.5 }, { transform: 'none' }], 460);
      }
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      // v1.8.34: 탭패널의 활성 표시도 함께 맞춘다(설정 포함 모든 탭).
      if (on) b.setAttribute('aria-selected', 'true'); else b.setAttribute('aria-selected', 'false');
    });
    rememberTab(tab);
    // v1.8.20: 탭에 들어오면 그때까지 남아 있던 알림은 지운다(이미 본 것).
    clearBoardNotifications();
    if (tab === 'settings') showSettings(); // v1.8.34: 설정 상태·버전을 지금 값으로
    if (tab === 'today') { // v1.9.17: 오늘 탭 — 캐릭터 무대·질문 답·게임 점수를 지금 값으로
      coupleMountToday();
      qaFetch(false);
      gmFetch(false);
      renderToday();
    }
    if (tab === 'notes') {
      qaFetch(false); // v1.9.1: 오늘의 질문 답(20초 안에는 다시 안 부름)
      gmFetch(false); // v1.9.4: 미니게임 점수(20초 안에는 다시 안 부름)
      markNotesSeen();
      preloadHeicLib(); // v1.8.44: 첫 HEIC 사진에서 라이브러리를 기다리지 않게 미리 받아 둔다
      // v1.8.12: 쪽지를 열면 그 자리에서 읽음으로 남기고(상대 기기의 '1' 제거) 바로 동기화
      if (markChatReadIfVisible() && syncConfigured()) schedulePush();
      renderBadges();
      scrollChatToEnd();
      /* v1.8.52: 목록은 탭이 숨겨진 채(높이 0) 그려졌을 수 있다. 탭이 보인 뒤에 화면이 덜 찼는지 다시 본다. */
      setTimeout(function () { archiveFillIfShort($id('noteList')); }, 0);
    }
    if (root.scrollTo) root.scrollTo({ top: 0, behavior: 'smooth' });
    // v1.8.18: 화면마다 자기 안에서 스크롤한다(문서는 고정). 탭을 바꾸면 새 화면은 맨 위부터.
    var scrolled = $id('view-' + tab);
    if (scrolled && typeof scrolled.scrollTop === 'number') scrolled.scrollTop = 0;
    // v1.8.38: 탭을 옮겼으니(설정 → 다른 탭 등) 새 버전을 기다리고 있었다면 지금이 빈틈인지 살핀다.
    maybeApplyPendingUpdate();
  }

  /* ＋ 옵션 · 설정 아코디언 버튼: 숨은 영역을 열고 닫는다. */
  function bindAccordion(btnId, boxId, word, openText, closeText) {
    var btn = $id(btnId), box = $id(boxId);
    if (!btn || !box) return;
    btn.addEventListener('click', function () {
      var open = !!box.hidden;
      box.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      var mark = btn.querySelector('.opt-mark');
      if (mark) { mark.textContent = (open ? '－ ' : '＋ ') + (word || '옵션'); return; }
      btn.textContent = (open ? (openText || '접기') : (closeText || '펼치기'));
    });
  }

  /* ＝ 옵션 버튼: 숨은 영역을 열고 닫는다. */
  function bindOptionToggle(btnId, boxId, label) {
    var btn = $id(btnId), box = $id(boxId);
    if (!btn || !box) return;
    var word = label || '옵션';
    btn.addEventListener('click', function () {
      var open = !!box.hidden;
      box.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      var mark = btn.querySelector('.opt-mark');
      if (mark) mark.textContent = (open ? '－ ' : '＋ ') + word;
    });
  }

  /* ================= 이벤트 연결 ================= */
  function bind() {
    bindRecap(); // v1.9.51: 올해 돌아보기
    // v1.9.47: 알림 기록 — 펼칠 때 그리고, 복사 단추
    if ($id('pushLog')) $id('pushLog').addEventListener('toggle', function () { renderPushLog(false); });
    if ($id('pushLogCopy')) $id('pushLogCopy').addEventListener('click', function () { copyPushLog(); });
    // 확인 모달 (v1.8.8): 확인/취소 · 배경 클릭 · Escape
    if ($id('confirmOk')) $id('confirmOk').addEventListener('click', function () { closeConfirm(true); });
    if ($id('confirmCancel')) $id('confirmCancel').addEventListener('click', function () { closeConfirm(false); });
    if ($id('confirmDialog')) {
      $id('confirmDialog').addEventListener('click', function (e) {
        if (e && e.target && e.target.id === 'confirmDialog') closeConfirm(false);
      });
    }
    document.addEventListener('keydown', function (e) {
      if (!confirmUI.open || !e) return;
      if (e.key === 'Escape') {
        if (e.preventDefault) e.preventDefault();
        // 이 Escape는 확인 모달이 가져갔다고 표시한다. 같은 이벤트를 받는
        // 아래 일반 Escape 핸들러가 뒤의 시트까지 닫지 않게(고친 내용을 잃지 않게).
        e.doryConfirmClosed = true;
        closeConfirm(false);
        return;
      }
      // 확인 창 안에서만 Tab이 돌도록 두 버튼 사이를 오간다.
      if (e.key === 'Tab') {
        var p = confirmParts();
        if (!p.ok || !p.cancel) return;
        if (e.preventDefault) e.preventDefault();
        var next = document.activeElement === p.ok ? p.cancel : p.ok;
        if (next && next.focus) { try { next.focus(); } catch (e2) { /* 무시 */ } }
      }
    });

    // 사용자 전환 (설정 > 현재 사용자)
    function useUser(u) {
      cfg.user = C.normUser(u);
      cfg.userManual = true; // 기기 OS 판별보다 직접 고른 값을 우선한다
      saveCfg();
      // 이 기기의 알림 구독에도 지금 쓰는 사람을 적어 둔다(개인 알림 대상이 나를 찾을 수 있게).
      if (push.sub) savePushSubscription(push.sub).then(null, function () { /* 구독이 없으면 그만 */ });
      // ‘내 담당’ 필터·배지도 지금 사용자를 따라가므로 목록까지 다시 그린다.
      renderAll();
      stampMyVersion(); // v1.8.34: 바꾼 역할의 버전도 보드에 남긴다
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-user]'), function (btn) {
      btn.addEventListener('click', function () {
        var prev = cfg.user;
        useUser(btn.getAttribute('data-user'));
        toast('지금 사용자: ' + cfg.user, prev === cfg.user ? null : function () { useUser(prev); });
      });
    });

    // 화면 테마 (시스템 · 라이트 · 다크) — v1.8.12
    // v1.9.17: 오늘 탭 ⚙ → 설정, 설정 ‹ → 돌아가기, '앱을 열면' 고르기
    // (오늘 탭 ⚙는 data-tab="settings"라 다른 탭 버튼과 같은 길로 설정을 연다)
    if ($id('settingsBack')) $id('settingsBack').addEventListener('click', function () { closeSettings(); });
    function paintStartPref() { setPressed('#startTabSwitch [data-start]', 'data-start', startPref()); }
    Array.prototype.forEach.call(document.querySelectorAll('#startTabSwitch [data-start]'), function (btn) {
      btn.addEventListener('click', function () {
        writeLS(LS_START, btn.getAttribute('data-start') === 'last' ? 'last' : 'today');
        paintStartPref();
      });
    });
    paintStartPref();
    Array.prototype.forEach.call(document.querySelectorAll('[data-theme-opt]'), function (btn) {
      btn.addEventListener('click', function () { setTheme(btn.getAttribute('data-theme-opt')); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-fs]'), function (btn) { // v1.9.41: 글자 크기
      btn.addEventListener('click', function () { setFontScale(btn.getAttribute('data-fs')); });
    });

    // 상단 날짜·날씨를 누르면 날씨를 바로 새로 받는다(위치 재시도 포함).
    var dwBtn = $id('headerDateWeather');
    if (dwBtn) dwBtn.addEventListener('click', toggleWeatherPanel); // v1.8.91: 누르면 시간별 날씨

    // 탭
    Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-tab')); });
    });

    // 주소의 #tab=... 이 바뀌면 그 탭으로 (북마크·링크로 열 때, 주소를 손으로 고쳤을 때)
    root.addEventListener('hashchange', function () {
      var h = location.hash || '';
      if (/[#&]d=/.test(h)) return; // 공유 코드(#d=...)는 탭 지시가 아니다
      // v1.8.19: 반응·답장 알림이 연 쪽지(#tab=notes&n=...). 탭을 바꾸기 전에 id를 잡아 둔다
      //   (switchTab이 주소를 #tab=notes로 정리해 n=이 사라지므로).
      var anchor = noteAnchorId(h);
      var qaLink = /[#&]qa=1/.test(h); // v1.9.1: 오늘의 질문 알림
      var gameLink = /[#&]game=1/.test(h); // v1.9.4: 미니게임 알림
      var t = C.parseTabHash(h);
      if (t && t !== ui.tab) switchTab(t);
      if (anchor) scrollToNoteSoon(anchor); // v1.9.30: 아직 안 받은 쪽지면 잠깐 기다림
      if (qaLink) qaOpen();
      if (gameLink) gmOpen();
    });

    // ↶ 옵션 접기/펴기 (할 일: 담당자·메모·알림·사진)
    bindOptionToggle('shopOptToggle', 'shopOptions', '옵션');
    if ($id('shopOptToggle')) $id('shopOptToggle').addEventListener('click', paintShopOptHint);
    // 설정 시트 아코디언 (v1.8)
    bindAccordion('syncMoreToggle', 'syncMore', '', '연결 설정 ▴', '연결 설정 ▾');
    bindAccordion('dataMoreToggle', 'dataMore', '', '📦 데이터 백업·초기화 ▴', '📦 데이터 백업·초기화 ▾');

    // 예약 알림(v1.8): 날짜·시간을 넣어야 ‘알림 받을 사람’ 선택지가 나타난다.
    if ($id('shopRemind')) {
      var syncRemindRow = function () {
        var row = $id('shopRemindToRow');
        if (row) row.hidden = !String($id('shopRemind').value || '').trim();
      };
      $id('shopRemind').addEventListener('input', syncRemindRow);
      $id('shopRemind').addEventListener('change', syncRemindRow);
    }
    if ($id('shopRemind')) shopRemindCtl = bindRemindDefault($id('shopRemind'), $id('shopRemindClear'), shopRepeatValue);
    Array.prototype.forEach.call(document.querySelectorAll('#shopRemindTo [data-rto]'), function (btn) {
      btn.addEventListener('click', function () {
        ui.shopRemindTo = btn.getAttribute('data-rto');
        setPressed('#shopRemindTo [data-rto]', 'data-rto', ui.shopRemindTo);
      });
    });

    // 반복(v1.8.22): 안 함 · 매일 · 매주 · 매달 → 매주는 요일 칩, 매달은 1~31일
    Array.prototype.forEach.call(document.querySelectorAll('#shopRepeat [data-repeat]'), function (btn) {
      btn.addEventListener('click', function () {
        var f = btn.getAttribute('data-repeat');
        // 매주로 바꾸면 요일을 하나도 고르지 않았을 때 오늘 요일을 켜 둔다(저장할 때 빈 요일이 되지 않게).
        if (f === 'weekly' && !ui.shopRepeat.days.length) {
          var w = C.weekdayOfKey(C.todayKey());
          ui.shopRepeat.days = [w < 0 ? 0 : w];
        }
        ui.shopRepeat.freq = f;
        renderShopRepeatDraft();
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('#shopRepeatDays [data-day]'), function (btn) {
      btn.addEventListener('click', function () {
        var day = Number(btn.getAttribute('data-day'));
        var list = ui.shopRepeat.days;
        var i = list.indexOf(day);
        if (i >= 0) {
          if (list.length === 1) { toast('요일을 하나 이상 골라 주세요'); return; }
          list.splice(i, 1);
        } else {
          list.push(day);
        }
        list.sort(function (a, b) { return a - b; });
        renderShopRepeatDraft();
      });
    });
    if ($id('shopRepeatDay')) {
      fillRepeatDaySelect($id('shopRepeatDay'));
      $id('shopRepeatDay').addEventListener('change', function () {
        ui.shopRepeat.day = repeatDayValue($id('shopRepeatDay').value);
        if (shopRemindCtl) shopRemindCtl.retarget();
      });
    }
    renderShopRepeatDraft();

    // 필터 칩
    Array.prototype.forEach.call(document.querySelectorAll('#shopFilter [data-filter]'), function (btn) {
      btn.addEventListener('click', function () {
        ui.shopFilter = btn.getAttribute('data-filter');
        renderShop();
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('#planFilter [data-pfilter]'), function (btn) {
      btn.addEventListener('click', function () {
        ui.planFilter = btn.getAttribute('data-pfilter');
        renderPlans();
      });
    });

    // 완료한 항목 접기/펴기
    if ($id('shopDoneToggle')) $id('shopDoneToggle').addEventListener('click', function () {
      ui.doneOpen = !ui.doneOpen;
      renderShop();
    });

    // 오늘 요약 배너 → 해당 화면으로
    Array.prototype.forEach.call(document.querySelectorAll('[data-sum]'), function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-sum')); });
    });

    // 담당자 선택
    Array.prototype.forEach.call(document.querySelectorAll('#shopOwner [data-owner]'), function (btn) {
      btn.addEventListener('click', function () {
        if (btn.getAttribute('data-owner') === C.BOTH && !bothAllowed()) return; // v1.8.89
        setShopOwner(btn.getAttribute('data-owner'));
      });
    });

    // 할 일 추가
    $id('shopForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var nameEl = $id('shopName'), memoEl = $id('shopMemo'), remindEl = $id('shopRemind');
      var name = (nameEl.value || '').trim();
      if (!name) { nameEl.focus(); toast('할 일을 적어 주세요'); return; }
      var opts = $id('shopOptions');
      var open = !!(opts && !opts.hidden);
      var data = {
        name: name, owner: ui.shopOwner, memo: (memoEl.value || '').trim(), done: false,
        photo: takePendingPhoto('shopping')
      };
      var remindAt = remindFromInput(remindEl && remindEl.value);
      if (remindAt) {
        data.remindAt = remindAt;
        data.remindTo = ui.shopRemindTo;
      }
      var repeat = shopRepeatValue();
      if (repeat) data.repeat = repeat;
      // v1.9.49: 지금 필터에 안 걸리는 것을 넣으면 '전체'로 — 방금 넣은 것이 안 보이지 않게
      if (!C.filterShopping([data], ui.shopFilter, cfg.user).length) ui.shopFilter = 'all';
      var added = addItem('shopping', data);
      nameEl.value = '';
      memoEl.value = '';
      if (remindEl) remindEl.value = '';
      var toRow = $id('shopRemindToRow');
      if (toRow) toRow.hidden = true;
      if (shopRemindCtl) shopRemindCtl.reset();
      resetShopRepeatDraft();
      // 담당자는 옵션을 펴 둔 동안만 이어서 쓴다(여러 개를 같은 사람에게). 접어 두었으면 다음 것은 '아무나'부터.
      if (!open) setShopOwner('아무나');
      paintShopOptHint();
      nameEl.focus();
      // 예약 알림은 서버가 보낸다: 동기화를 꺼 둔 폰에서는 도착하지 않는다.
      if (remindAt && !syncConfigured()) toast('알림은 ⚙️ 설정의 실시간 동기화를 켜야 도착해요');
      else toast(C.todoGroup(added, C.todayKey()) === 'later' ? "추가했어요 · 아래 '나중에'에 있어요" : '할 일을 추가했어요');
    });
    $id('shopClearDone').addEventListener('click', clearCompletedShopping);

    // 계획 폼 토글 + 추가
    $id('planToggle').addEventListener('click', function () {
      var form = $id('planForm');
      var open = form.hidden;
      form.hidden = !open;
      this.setAttribute('aria-expanded', open ? 'true' : 'false');
      this.textContent = open ? '－ 접기' : '＋ 추가';
      if (open) $id('planPlaceQuery').focus();
    });

    // 장소 검색(카카오맵) · 고른 장소 칩 · 지도 토글
    renderPlaceChip();
    if ($id('planPlaceSearch')) $id('planPlaceSearch').addEventListener('click', function () { searchPlaces(); });
    if ($id('planPlaceQuery')) {
      $id('planPlaceQuery').addEventListener('keydown', function (e) {
        // 폼 안의 입력칸이라 Enter를 그냥 두면 계획이 추가된다. 검색으로 돌린다.
        if (e && e.key === 'Enter') {
          if (e.preventDefault) e.preventDefault();
          searchPlaces();
        }
      });
    }
    if ($id('planMapToggle')) $id('planMapToggle').addEventListener('click', function () { togglePlanMap(); });
    bindPlanMapSheet(); // v1.8.90: 전체 화면 지도 시트
    bindStickers(); // v1.9.25: 이모티콘 판

    $id('planForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var t = $id('planTitle'), when = $id('planWhen'), memo = $id('planMemo');
      var title = (t.value || '').trim();
      if (!title) { t.focus(); toast('제목을 적어 주세요'); return; }
      // v1.9.49: '다녀온 곳'에서 추가하면 '전체'로 — 방금 넣은 것이 안 보이지 않게
      if (ui.planFilter === 'done' || ui.planFilter === 'again') ui.planFilter = 'all';
      var isPast = ui.planFilter === 'all' && !!when.value && when.value < C.todayKey();
      // 지도는 고른 장소(place)로만 연다: 지도 링크를 손으로 적는 칸은 v1.7.1에서 없앴다.
      addItem('plans', { title: title, when: when.value || '', memo: (memo.value || '').trim(), place: mapState.place, done: false, photo: takePendingPhoto('plans') });
      t.value = ''; when.value = ''; memo.value = '';
      var placeQuery = $id('planPlaceQuery');
      if (placeQuery) placeQuery.value = '';
      clearSelectedPlace();
      $id('planForm').hidden = true;
      $id('planToggle').setAttribute('aria-expanded', 'false');
      $id('planToggle').textContent = '＋ 추가';
      toast(isPast ? "추가했어요 · 아래 '지난 데이트'에 있어요" : '계획을 추가했어요');
    });

    // 기념일
    $id('annToggle').addEventListener('click', function () {
      var form = $id('annForm');
      var open = form.hidden;
      form.hidden = !open;
      this.setAttribute('aria-expanded', open ? 'true' : 'false');
      this.textContent = open ? '－ 접기' : '＋ 기념일 추가';
      if (open) {
        paintAnnCalendar();   // v1.8.43: 열 때 지금 고른 양력/음력 상태와 미리보기를 맞춘다
        $id('annTitle').focus();
      }
    });
    $id('annYearly').addEventListener('click', function () {
      ui.annYearly = !ui.annYearly;
      this.setAttribute('aria-pressed', ui.annYearly ? 'true' : 'false');
      setAnnPreview('add');
    });
    // v1.8.43: 양력/음력 선택 — 음력이면 그 해 양력 날짜를 미리 보여 준다.
    $id('annSolar').addEventListener('click', function () {
      ui.annLunar = false; ui.annLeap = false;
      paintAnnCalendar();
    });
    $id('annLunar').addEventListener('click', function () {
      ui.annLunar = true;
      paintAnnCalendar();
    });
    $id('annLeap').addEventListener('click', function () {
      if (!ui.annLunar) return;
      ui.annLeap = !ui.annLeap;
      paintAnnCalendar();
    });
    $id('annDate').addEventListener('input', function () { setAnnPreview('add'); });
    $id('annForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var t = $id('annTitle'), d = $id('annDate');
      var title = (t.value || '').trim();
      if (!title) { t.focus(); toast('기념일 이름을 적어 주세요'); return; }
      if (!d.value) { d.focus(); toast('날짜를 골라 주세요'); return; }
      var annNew = {
        title: title, date: d.value, yearly: !!ui.annYearly,
        lunar: !!ui.annLunar, leap: !!(ui.annLunar && ui.annLeap)
      };
      annNew.annDates = C.annDates(annNew, C.todayKey()); // v1.9.0: 미리 알림(기본: 7일 전·하루 전·당일 9시)
      addItem('anniversaries', annNew);
      t.value = ''; d.value = '';
      $id('annForm').hidden = true;
      $id('annToggle').setAttribute('aria-expanded', 'false');
      $id('annToggle').textContent = '＋ 기념일 추가';
      toast('기념일을 추가했어요');
    });

    // 쪽지
    // v1.8.16: Enter(Shift 없이)·전송 버튼 모두 같은 함수로 보낸다.
    function submitNote() {
      var el = $id('noteText');
      var text = (el.value || '').trim();
      // v1.9.26: 이모티콘 미리 보기가 떠 있으면 전송 버튼으로 그 이모티콘을 보낸다.
      //   입력칸에 쓴 글·고른 사진이 있으면 카톡처럼 이모티콘 다음에 이어서 보낸다.
      if (stk.sel) {
        var sentStk = sendSticker(stk.sel);
        if (!text && !notePicker.length) return !!sentStk;
      }
      /* v1.8.33: 고른 사진이 아직 변환·업로드 중이어도 전송을 막지 않는다.
         - 사진이 모두 준비된 경우: 예전(v1.8.32)과 똑같이 바로 보낸다.
         - 준비 중인 사진이 있으면: 내 화면에는 지금 고른 사진으로 말풍선을 띄우고,
           사진이 끝난 뒤에 실제 주소로 갈아 끼우고 상대방·DB에 보낸다(startPendingSend). */
      var slots = notePicker.slice();
      var usable = slots.filter(function (s) { return !!(s && !s.failed && !s.dropped); });
      // v1.8.14: 글자 없이 사진만 보내도 된다. 둘 다 비어 있으면 보내지 않고 입력칸으로 안내.
      if (!text && !usable.length) { el.focus(); return false; }
      // v1.8.19: 답장이면 원본 인용 스냅샷을 함께 저장한다(원본이 나중에 지워져도 맥락 유지).
      var reply = ui.replyTo;
      var busy = usable.some(function (s) { return !s.settled; });
      if (busy) {
        // 사진이 준비되기를 기다리지 않고 내 화면에 먼저 띄운다(보드에는 아직 넣지 않는다).
        detachNoteSlots();
        if (reply) { ui.replyTo = null; renderReplyBar(); }
        markChatReadIfVisible({ defer: true, noPush: true });
        el.value = '';
        resetNoteText();
        rtSendTyping(false);
        startPendingSend(text, usable, reply);
        el.focus();
        return true;
      }
      // v1.8.13: 사진은 보낼 때 한 번에 꺼낸다(여러 장이면 photos 배열, 첫 장은 photo로도 남김)
      var picked = takeNotePhotos();
      if (!text && !picked.length) { el.focus(); return false; }
      var data = { author: cfg.user, text: text, photo: picked[0] || '', photos: picked };
      if (reply) data.replyTo = reply;
      /* v1.8.32: 보낸 쪽지는 내 화면에 그 말풍선 하나만 붙이고(전체 탭 다시 그리기 없음),
         저장은 화면을 그린 다음 차례로 미룬다. 아래에서 곧바로 브로드캐스트·대기열로 넘긴다. */
      var item = addNoteOptimistic(data);
      if (reply) { ui.replyTo = null; renderReplyBar(); }
      markChatReadIfVisible({ defer: true, noPush: true }); // 내가 보낸 쪽지까지는 읽은 것으로 쳐서 내 쪽지 '1'이 엉키지 않게(이 쪽지의 저장이 읽음 시각도 함께 올린다)
      el.value = '';
      resetNoteText(); // 늘어난 높이를 한 줄로 되돌린다
      rtSendTyping(false); // v1.8.23: 보냈으니 상대의 '...'는 지운다
      // v1.8.29: 사진이 이미 Storage 주소인 쪽지(글만·올린 사진)는 DB 저장을 기다리지 않고
      //   상대 폰으로 바로 보낸다. data: 사진이 남아 있으면 pushNoteNow가 올린 직후 보낸다.
      if (!noteHasPendingPhoto(item)) rtSendNote(item);
      outboxQueue(item);   // v1.8.24: 대기열에 넣고 바로 보내 본다(실패하면 화면에 대기 표시)
      el.focus();      // 모바일 대화창처럼 키보드는 그대로 둔다(탭바도 숨긴 채)
      // v1.8.31: 보내자마자 말풍선이 바로 뜨므로 '채팅을 남겼어요' 토스트는 띄우지 않는다.
      // v1.8.38: 보내고 나면 새 버전을 기다리던 중이어도 잃을 글이 없다(입력칸은 비었다).
      maybeApplyPendingUpdate();
      return true;
    }

    $id('noteForm').addEventListener('submit', function (e) {
      e.preventDefault();
      submitNote();
    });

    // v1.8.94: 내 위치 보내기 · 받은 위치 지도
    if ($id('noteLocBtn')) $id('noteLocBtn').addEventListener('click', function () { openLocSheet(); });
    if ($id('locSend')) $id('locSend').addEventListener('click', function () { sendLocNote(); });
    if ($id('locCancel')) $id('locCancel').addEventListener('click', function () { closeLocSheet(); });
    if ($id('locDim')) $id('locDim').addEventListener('click', function () { closeLocSheet(); });
    if ($id('locViewClose')) $id('locViewClose').addEventListener('click', function () { closeLocView(); });

    // v1.8.24: 쪽지 검색 · 사진 모아보기
    if ($id('noteSearchBtn')) {
      $id('noteSearchBtn').addEventListener('click', function () {
        if (noteSearchOpen()) closeNoteSearch();
        else openNoteSearch();
      });
    }
    if ($id('noteSearchClose')) {
      $id('noteSearchClose').addEventListener('click', function () { closeNoteSearch(); });
    }
    if ($id('noteSearchInput')) {
      var searchInput = $id('noteSearchInput');
      searchInput.addEventListener('input', function () { setNoteQuery(searchInput.value); });
      searchInput.addEventListener('keydown', function (e) {
        if (e && e.key === 'Escape') { if (e.preventDefault) e.preventDefault(); closeNoteSearch(); }
      });
    }
    if ($id('noteGalleryBtn')) {
      $id('noteGalleryBtn').addEventListener('click', function () { openGallery(); });
    }
    if ($id('galleryClose')) {
      $id('galleryClose').addEventListener('click', function () { closeGallery(); });
    }
    if ($id('galleryBackdrop')) {
      $id('galleryBackdrop').addEventListener('click', function () { closeGallery(); });
    }
    bindSheetDrags(); // v1.9.38: 시트 손잡이를 끌어 내려 닫기
    // v1.9.1: 오늘의 질문
    if ($id('qaBar')) $id('qaBar').addEventListener('click', function () { qaOpen(); });
    bindProfile(); // v1.9.40
    if ($id('qaClose')) $id('qaClose').addEventListener('click', function () { qaClose(); });
    if ($id('qaBackdrop')) $id('qaBackdrop').addEventListener('click', function () { qaClose(); });
    // v1.9.4: 미니게임
    if ($id('noteGameBtn')) $id('noteGameBtn').addEventListener('click', function () { gmOpen(); });
    if ($id('gameClose')) $id('gameClose').addEventListener('click', function () { gmClose(); });
    if ($id('gameBackdrop')) $id('gameBackdrop').addEventListener('click', function () { gmClose(); });
    document.addEventListener('keydown', function (e) {
      if (!e || e.key !== 'Escape') return;
      if (galleryOpen() && !lightboxOpen()) closeGallery();
      else if (qa.open) qaClose(); // v1.9.1
      else if (gm.open) gmClose(); // v1.9.4
    });

    // v1.8.19: 답장 인용 줄의 × — 답장을 그만둔다(입력한 글·사진은 그대로).
    if ($id('noteReplyCancel')) {
      $id('noteReplyCancel').addEventListener('click', function () { cancelReply(); });
    }

    // v1.8.16: textarea라 Enter가 줄바꿈이 된다 → 조합 중이 아닐 때 Enter는 전송.
    //   Shift+Enter는 줄바꿈으로 남기고, 한글 조합 중(e.isComposing·keyCode 229)은 건드리지 않는다.
    // v1.9.33: 화면 키보드(폰 자판)의 Enter는 줄바꿈 — 보내기는 [전송] 버튼으로(카톡처럼).
    //   물리 키보드(화면 키보드가 안 떠 있음)일 때만 Enter = 전송, Shift+Enter = 줄바꿈.
    $id('noteText').addEventListener('keydown', function (e) {
      if (!e || e.key !== 'Enter') return;
      if (e.shiftKey || e.isComposing || e.keyCode === 229) return;
      if (enterIsNewline()) return;
      if (e.preventDefault) e.preventDefault();
      submitNote();
    });

    // v1.8.16: 내용이 넘치면 입력칸이 두세 줄까지 늘어난다.
    $id('noteText').addEventListener('input', function () {
      growNoteText();
      rtNoteInput(); // v1.8.23: 상대에게 '입력 중(...)'을 알린다
    });

    // v1.8.16: 입력 중에는 하단 탭바를 숨긴다(키보드 위 공간을 입력줄에).
    $id('noteText').addEventListener('focus', function () {
      if (typingTimer) { clearTimeout(typingTimer); typingTimer = 0; }
      if (ui.tab === 'notes') setChatTyping(true);
    });
    $id('noteText').addEventListener('blur', function () {
      if (typingTimer) { clearTimeout(typingTimer); typingTimer = 0; }
      rtSendTyping(false); // v1.8.23: 입력칸을 떠나면 상대의 '...'를 지운다
      // 120ms 뒤에 다시 본다: 그 사이 전송·📷 버튼을 눌러 포커스가 돌아오면 그대로 둔다.
      typingTimer = setTimeout(function () {
        typingTimer = 0;
        if (document.activeElement === $id('noteText')) return;
        setChatTyping(false);
      }, CHAT_TYPING_DELAY);
    });

    // v1.8.31: 채팅 미니 수정창 — Enter 저장(Shift+Enter는 줄바꿈), × / Esc 취소
    if ($id('noteEditSave')) {
      $id('noteEditSave').addEventListener('click', function () { saveNoteEdit(); });
    }
    if ($id('noteEditCancel')) {
      $id('noteEditCancel').addEventListener('click', function () { closeNoteEdit(); });
    }
    if ($id('noteEditText')) {
      $id('noteEditText').addEventListener('keydown', function (e) {
        if (!e) return;
        if (e.key === 'Escape') {
          if (e.preventDefault) e.preventDefault();
          closeNoteEdit();
          return;
        }
        if (e.key !== 'Enter') return;
        if (e.shiftKey || e.isComposing || e.keyCode === 229) return;
        if (enterIsNewline()) return; // v1.9.33: 화면 키보드면 줄바꿈(저장은 ✓ 버튼)
        if (e.preventDefault) e.preventDefault();
        saveNoteEdit();
      });
      $id('noteEditText').addEventListener('input', growNoteEditText);
    }

    // 키보드가 올라오고 내려갈 때(visualViewport)
    // v1.8.18: 보이는 높이가 줄면 .app 높이도 그만큼 줄여 입력줄이 키보드 위로 내려간다(안드로이드·아이폰 공통).
    var vv = root.visualViewport;
    if (vv && vv.addEventListener) {
      vv.addEventListener('resize', function () {
        syncViewportHeight();
        if (keyboardClosedWhileTyping()) return; // v1.9.11: 뒤로 가기로 키보드만 내린 경우 → 탭바 되살림
        if (!chatTypingOn()) return;
        if (typingNearEnd) scrollChatToEnd();
      });
      vv.addEventListener('scroll', function () { syncViewportHeight(); });
    }
    root.addEventListener('resize', function () { syncViewportHeight(); });
    root.addEventListener('orientationchange', function () { syncViewportHeight(); });
    syncViewportHeight();
    keyboardClosedWhileTyping(); // v1.9.11: 키보드 없는 처음 높이를 기준으로 잡아 둔다
    // v1.8.73: 채팅방 공지 · 새 메시지 띠
    if ($id('noteNoticeOpen')) $id('noteNoticeOpen').addEventListener('click', toggleNotice);
    if ($id('noteNoticeClose')) $id('noteNoticeClose').addEventListener('click', confirmClearNotice);
    if ($id('noteNoticeGo')) $id('noteNoticeGo').addEventListener('click', function () {
      var n = C.activeNotice(board);
      if (!n) return;
      ui.noticeOpen = false;
      renderNotice();
      scrollToNote(n.id);
    });
    if ($id('noteNewBelow')) $id('noteNewBelow').addEventListener('click', function () {
      hideNewBelow();
      scrollChatToEnd();
    });
    bindNavAutoHide(); // v1.8.96: 스크롤하면 탭바 숨기기
    var chatBox = $id('noteList');
    if (chatBox && chatBox.addEventListener) {
      chatBox.addEventListener('scroll', function () {
        if (chatTypingOn()) typingNearEnd = chatAtEnd();
        if (ui.newBelow && chatAtEnd()) hideNewBelow(); // v1.8.73
        onChatScrollArchive(); // v1.8.52: 맨 위 근처면 이전 대화를 불러온다
      }, { passive: true });
    }

    // v1.8.34: 설정은 탭이라 닫기(×)·배경 클릭 없이 탭바로만 오간다.

    // 항목 수정 시트
    // v1.8.99: 시트 머리 [취소] 수정 [저장]
    if ($id('editCancel')) $id('editCancel').addEventListener('click', closeEditSheet);
    if ($id('editSave')) $id('editSave').addEventListener('click', saveEdit);
    if ($id('editBackdrop')) $id('editBackdrop').addEventListener('click', askCloseEdit);

    document.addEventListener('keydown', function (e) {
      // 크게 보기가 떠 있으면 ← → 로 사진을 넘긴다(입력칸에서는 동작하지 않는다).
      if (lightboxOpen()) {
        if (e.key === 'ArrowRight') { if (lbStep(1) && e.preventDefault) e.preventDefault(); return; }
        if (e.key === 'ArrowLeft') { if (lbStep(-1) && e.preventDefault) e.preventDefault(); return; }
      }
      if (e.key !== 'Escape') return;
      // 확인 모달이 떠 있는 Escape는 그 모달만 닫는다(위 핸들러).
      // 그대로 두면 삭제 확인을 취소했는데 뒤의 수정 시트까지 닫혀 고친 내용을 잃는다.
      if (confirmUI.open || e.doryConfirmClosed) return;
      // v1.8.42: 사진 붙이기 메뉴가 떠 있으면 Escape는 그것만 닫는다.
      if (notePhotoMenuOpen()) { closeNotePhotoMenu(); return; }
      // v1.8.94: 위치 지도·위치 보내기 창은 Escape로 그것만 닫는다.
      if (locViewOpen()) { closeLocView(); return; }
      if (locSheetOpen()) { closeLocSheet(); return; }
      // v1.8.31: 미니 수정창이 떠 있으면 Escape는 그것만 닫는다.
      if (noteEditOpen()) { closeNoteEdit(); return; }
      closeLightbox();
      askCloseEdit();
      closeSettings();
      // v1.8.19: 답장 중이면 Escape로 답장만 먼저 그만둔다(입력한 글은 남긴다).
      if (ui.replyTo) cancelReply();
    });

    // 사진 첨부 (할 일 · 데이트 · 한줄 쪽지, 각 1장)
    Object.keys(PHOTO_IDS).forEach(function (sec) {
      var ids = PHOTO_IDS[sec];
      var input = $id(ids.input), btn = $id(ids.btn);
      if (btn) {
        btn.addEventListener('click', function () {
          /* v1.8.42: 쪽지 사진 버튼은 촬영·앨범을 고르는 메뉴를 연다 */
          if (sec === 'notes') { toggleNotePhotoMenu(); return; }
          if (input) input.click();
        });
      }
      if (input) {
        input.addEventListener('change', function () {
          if (sec === 'notes') {
            // v1.8.13: 쪽지는 한 번에 여러 장을 고를 수 있다(input multiple).
            pickNotePhotos(input.files);
          } else {
            handlePhotoPick(sec, input.files && input.files[0]);
          }
          input.value = '';
        });
      }
      renderPhotoPreview(sec);
    });

    /* v1.8.42: 사진 촬영 · 앨범에서 선택 메뉴 */
    var photoCamBtn = $id('notePhotoCamBtn'), photoAlbumBtn = $id('notePhotoAlbumBtn');
    if (photoCamBtn) photoCamBtn.addEventListener('click', startNoteCamera);
    /* v1.8.66: 화면 속 카메라 버튼 */
    if ($id('noteCamClose')) $id('noteCamClose').addEventListener('click', closeNoteCam);
    if ($id('noteCamShutter')) $id('noteCamShutter').addEventListener('click', function () { captureNoteCam(); });
    if ($id('noteCamFlip')) $id('noteCamFlip').addEventListener('click', function () { flipNoteCam(); });
    if ($id('noteCamFallback')) $id('noteCamFallback').addEventListener('click', function () { closeNoteCam(); openCameraApp(); });
    if (photoAlbumBtn) photoAlbumBtn.addEventListener('click', startNoteAlbum);
    var photoCamInput = $id('noteCameraInput');
    if (photoCamInput) {
      photoCamInput.addEventListener('change', function () {
        /* 찍은 사진도 앨범과 같은 길: 고른 즉시 미리보기 칸 → 뒤에서 축소·업로드 */
        pickNotePhotos(photoCamInput.files);
        photoCamInput.value = '';
      });
    }
    /* 메뉴 바깥(대화 목록·입력줄 다른 곳·탭바)을 누르면 닫는다 */
    document.addEventListener('click', function (e) {
      if (!notePhotoMenuOpen()) return;
      var t = e && e.target;
      if (nodeWithin(t, notePhotoMenuEl()) || nodeWithin(t, $id('notePhotoBtn'))) return;
      closeNotePhotoMenu();
    });

    // v1.8.67: 뒤로 가기 → 맨 위 창(사진 크게 보기·사진 모아보기·카메라)만 닫는다
    if (root.addEventListener) root.addEventListener('popstate', onBackPop);

    // 사진 크게 보기: 배경 탭·✕·‹ ›·손가락 넘김(v1.8.14) · 핀치/더블 탭 확대·끌기(v1.8.15)
    var lightbox = $id('lightbox');
    if (lightbox) {
      lightbox.addEventListener('click', function (e) {
        if (!e || e.target !== lightbox) return;      // 사진·화살표·개수를 눌러도 닫히지 않는다
        if (Date.now() - lbSwipedAt < 450) return;    // 넘기거나 확대한 손가락이 만든 클릭으로 닫히지 않게
        if (lightboxZoomed()) { resetLightboxZoom(); return; } // 확대 중에는 닫지 않고 원래 크기로
        closeLightbox();
      });

      lightbox.addEventListener('touchstart', function (e) {
        var touches = (e && e.touches) || [];
        // v1.9.52: 넘어가는 중에 다시 짚으면 그 자리에서 마무리하고, 두 번째 손가락이 닿으면 끌던 사진을 제자리로
        if (lbMove) { if (lbGhost && lbTouch === null) { clearTimeout(lbMove); lbSnap(showLightboxPhoto); } else lbSnap(function () { lbMoveClear(); applyLightboxZoom(); }); }
        else if (touches.length >= 2 && lbTouch && lbTouch.mode === 'swipe') { lbMoveClear(); applyLightboxZoom(); }
        /* v1.8.67: ✕ ‹ › 버튼 위에서 시작한 터치는 사진 제스처로 다루지 않는다.
           (확대 중에는 '옮기기'로 처리하며 클릭을 막아, 확대한 채로는 ✕가 눌리지 않았다) */
        var tg = e && e.target;
        if (nodeWithin(tg, $id('lightboxClose')) || nodeWithin(tg, $id('lightboxPrev')) || nodeWithin(tg, $id('lightboxNext'))) {
          lbTouch = null;
          return;
        }
        if (touches.length >= 2) {
          // 두 손가락: 핀치 확대. 시작 거리·가운데 지점·배율·이동을 기억한다.
          var mid = lbTouchMid(touches[0], touches[1]);
          lbTouch = {
            mode: 'pinch',
            dist: lbTouchDist(touches[0], touches[1]) || 1,
            scale: lbScale,
            midX: mid.x, midY: mid.y,
            panX: lbPanX, panY: lbPanY
          };
          lbLastTap = null; // 핀치 뒤에는 더블 탭으로 보지 않는다
          if (lightbox.classList.add) lightbox.classList.add('lb-dragging');
          return;
        }
        var t = touches[0];
        if (!t) { lbTouch = null; return; }
        if (lightboxZoomed()) {
          lbTouch = { mode: 'pan', x: Number(t.clientX) || 0, y: Number(t.clientY) || 0, panX: lbPanX, panY: lbPanY };
        } else {
          lbTouch = { mode: 'swipe', x: Number(t.clientX) || 0, y: Number(t.clientY) || 0, s: swipeStart(Number(t.clientX) || 0, Number(t.clientY) || 0) };
        }
      }, { passive: false });

      lightbox.addEventListener('touchmove', function (e) {
        var st = lbTouch;
        var touches = (e && e.touches) || [];
        if (!st) return;
        if (st.mode === 'pinch') {
          if (touches.length < 2) return;
          var d = lbTouchDist(touches[0], touches[1]) || 1;
          var mid = lbTouchMid(touches[0], touches[1]);
          setLightboxZoom(st.scale * (d / st.dist), st.panX + (mid.x - st.midX), st.panY + (mid.y - st.midY));
          if (e.preventDefault) e.preventDefault();
          return;
        }
        if (st.mode === 'pan' && touches.length === 1) {
          // 한 손가락 끌기 = 확대한 사진 옮기기(사진 넘기기 아님)
          var t = touches[0];
          setLightboxZoom(lbScale, st.panX + ((Number(t.clientX) || 0) - st.x), st.panY + ((Number(t.clientY) || 0) - st.y));
          if (e.preventDefault) e.preventDefault();
          return;
        }
        if (st.mode === 'swipe' && touches.length === 1) {
          if (st.s) lbFollow(swipeMove(st.s, Number(touches[0].clientX) || 0, Number(touches[0].clientY) || 0)); // v1.9.52: 손가락을 따라온다
          if (e.preventDefault) e.preventDefault(); // touch-action: none과 함께 브라우저 확대·스크롤을 막는다
        }
      }, { passive: false });

      lightbox.addEventListener('touchend', function (e) {
        var st = lbTouch;
        var changed = (e && e.changedTouches) || [];
        var t = changed[0];
        var remaining = (e && e.touches) ? e.touches.length : 0;

        if (st && st.mode === 'pinch') {
          if (remaining > 0) {
            // 한 손가락만 떼면 남은 손가락으로 이어서 끌 수 있게 전환한다.
            var left = e.touches[0];
            lbTouch = lightboxZoomed()
              ? { mode: 'pan', x: Number(left.clientX) || 0, y: Number(left.clientY) || 0, panX: lbPanX, panY: lbPanY, fromPinch: true }
              : { mode: 'swipe', x: Number(left.clientX) || 0, y: Number(left.clientY) || 0, fromPinch: true };
          } else {
            lbTouch = null;
            if (lbScale <= 1.05) setLightboxZoom(LB_MIN_SCALE, 0, 0); // 거의 안 키웠으면 원래 크기로
            lbSwipedAt = Date.now();
            if (lightbox.classList.remove) lightbox.classList.remove('lb-dragging');
          }
          if (e.preventDefault) e.preventDefault();
          return;
        }

        lbTouch = null;
        if (lightbox.classList.remove) lightbox.classList.remove('lb-dragging');
        if (!st || !t) return;
        var dx = (Number(t.clientX) || 0) - st.x;
        var dy = (Number(t.clientY) || 0) - st.y;
        var moved = Math.abs(dx) > LB_TAP_SLOP || Math.abs(dy) > LB_TAP_SLOP;

        if (st.mode === 'pan') {
          // 확대 중: 끌어도 사진이 넘어가지 않고, 탭해도 닫히지 않는다.
          lbSwipedAt = Date.now();
          if (e.preventDefault) e.preventDefault();
          if (!moved && !st.fromPinch) lightboxTap(Number(t.clientX) || 0, Number(t.clientY) || 0); // 더블 탭이면 배율 토글
          return;
        }

        if (st.s && st.s.axis) { // v1.9.52: 끌고 있었으면 넘기기·닫기·제자리 중 하나로
          lbSwipedAt = Date.now();
          lbLastTap = null;
          if (e.preventDefault) e.preventDefault();
          lbRelease(st.s);
          return;
        }
        if (moved) {
          lbSwipedAt = Date.now(); // 따라오는 클릭으로 닫히지 않게
          if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
            if (e.preventDefault) e.preventDefault();   // 끌어 넘긴 뒤 따라오는 클릭을 막는다
            lightboxSwipe(dx, dy);
            lbLastTap = null;
          }
          return;
        }

        // 거의 움직이지 않은 한 손가락 탭: 300ms 안에 한 번 더 탭하면 확대/원래 크기
        lbSwipedAt = Date.now(); // 이 탭이 만든 클릭으로 닫히지 않게
        /* v1.8.67: 사진 그림 바깥(어두운 배경)을 탭하면 닫는다. 예전에는 위 표시 때문에 따라오는
           클릭이 늘 무시되어 손가락 탭으로는 닫히지 않았다(마우스에서만 닫혔다). 버튼(✕ ‹ ›)은 그대로. */
        if (lightboxTapOutside(e && e.target, Number(t.clientX) || 0, Number(t.clientY) || 0)) {
          if (e.preventDefault) e.preventDefault();
          lbLastTap = null;
          if (lightboxZoomed()) resetLightboxZoom(); // 확대 중이면 닫지 않고 원래 크기로
          else closeLightbox();
          return;
        }
        if (lightboxTap(Number(t.clientX) || 0, Number(t.clientY) || 0)) {
          if (e.preventDefault) e.preventDefault();
        }
      }, { passive: false });

      lightbox.addEventListener('touchcancel', function () {
        lbTouch = null;
        if (lightbox.classList.remove) lightbox.classList.remove('lb-dragging');
        if (lbScale <= 1.05) { if (lbGhost || lightbox.style.background) lbBack(); else setLightboxZoom(LB_MIN_SCALE, 0, 0); }
        lbSwipedAt = Date.now();
      }, { passive: true });

      // 데스크톱(마우스): 사진을 300ms 안에 두 번 누르면 더블 탭과 같게 확대/원래 크기
      var lbImg = $id('lightboxImg');
      if (lbImg && lbImg.addEventListener) {
        lbImg.addEventListener('click', function (e) {
          if (Date.now() - lbSwipedAt < 450) return; // 터치 탭·끌기는 위에서 처리했다
          lightboxTap(e && e.clientX, e && e.clientY);
        });
      }
    }
    if ($id('lightboxClose')) $id('lightboxClose').addEventListener('click', closeLightbox);
    if ($id('lightboxPrev')) $id('lightboxPrev').addEventListener('click', function () { lbStep(-1); });
    if ($id('lightboxNext')) $id('lightboxNext').addEventListener('click', function () { lbStep(1); });

    // 동기화 설정
    $id('sbSave').addEventListener('click', function () {
      var url = ($id('sbUrl').value || '').trim();
      var key = ($id('sbKey').value || '').trim();
      var room = ($id('sbRoom').value || '').trim() || DEFAULT_ROOM;
      if (!/^https?:\/\/[^\s]+$/i.test(url)) { toast('Project URL을 https://… 형식으로 넣어 주세요'); $id('sbUrl').focus(); return; }
      if (key.length < 20) { toast('Anon Key를 붙여넣어 주세요'); $id('sbKey').focus(); return; }
      // v1.8.13: 바꾸기 전 상태를 먼저 기억한다(방을 바꾼 것인지, 처음 연결하는 것인지).
      var wasConfigured = syncConfigured();
      var prevRoom = roomCode();
      var prevUrl = String(cfg.supa.url || '').trim();
      var prevKey = String(cfg.supa.key || '');
      cfg.supa.url = url;
      cfg.supa.key = key;
      cfg.supa.room = room;
      saveCfg();
      forgetRemote(); // 방이 바뀌었을 수 있으니 서버 상태 기억을 지운다(첫 동기화는 항상 전체 확인)
      /* v1.8.13: 이미 연결된 보드에서 방(또는 Supabase 프로젝트)을 바꾸면 새 방은 처음 보는 보드다.
         이전 방의 항목을 새 방으로 복사·병합하지 않도록 이 기기 보드를 비운 뒤 서버에서 받는다.
         (로컬 모드에서 처음 연결할 때는 이 폰에서 만든 항목을 잃지 않도록 그대로 둔다) */
      if (wasConfigured && (prevRoom !== roomCode() || prevUrl !== url || prevKey !== key)) {
        // v1.8.33: 사진이 준비되기 전에 보낸 쪽지는 새 방으로 넘기지 않는다.
        cancelPendingSends();
        board = C.emptyBoard();
        saveData();
        renderAll();
        stampMyVersion(); // v1.8.34: 새 방에도 내 버전을 적어 둔다
      }
      newSyncEpoch(); // 방을 바꾸기 전에 시작한 동기화 응답은 버린다
      sync.state = 'syncing';
      startPolling({ silent: false });
      // 방이 바뀌었을 수 있으니 이 기기의 알림 구독을 새 방으로 옮겨 둡니다.
      if (push.sub) savePushSubscription(push.sub).then(null, function () {});
      toast('저장했어요. 서버와 맞추는 중…');
    });
    var updBtn = $id('updateCheckBtn'); // v1.8.74
    if (updBtn) updBtn.addEventListener('click', function () { manualUpdateCheck(); });
    $id('sbTest').addEventListener('click', function () {
      var url = ($id('sbUrl').value || '').trim();
      var key = ($id('sbKey').value || '').trim();
      var room = ($id('sbRoom').value || '').trim() || DEFAULT_ROOM;
      if (!/^https?:\/\/[^\s]+$/i.test(url) || key.length < 20) { toast('URL과 Anon Key를 먼저 채워 주세요'); return; }
      var prev = { url: cfg.supa.url, key: cfg.supa.key, room: cfg.supa.room };
      cfg.supa.url = url; cfg.supa.key = key; cfg.supa.room = room;
      pullRemote().then(function (res) {
        if (res.ok) {
          var n = Array.isArray(res.data) ? res.data.length : 0;
          toast(n ? '연결 성공 · 방에 저장된 보드가 있어요' : '연결 성공 · 이 방은 아직 비어 있어요');
        } else {
          toast(friendlyError(res.status, res.data));
        }
        cfg.supa.url = prev.url; cfg.supa.key = prev.key; cfg.supa.room = prev.room;
      }, function () {
        toast('서버에 연결하지 못했어요. URL을 확인해 주세요');
        cfg.supa.url = prev.url; cfg.supa.key = prev.key; cfg.supa.room = prev.room;
      });
    });
    $id('sbNow').addEventListener('click', function () {
      if (!syncConfigured()) { toast('먼저 저장해 주세요'); return; }
      syncNow({}).then(function (ok) { if (ok) toast('동기화 완료 ' + timeHM(Date.now())); });
    });
    $id('sbOff').addEventListener('click', function () {
      if (!syncConfigured()) { toast('지금은 로컬 모드예요'); return; }
      showConfirm({
        icon: '☁️',
        title: '실시간 동기화' + josa('동기화') + ' 끌까요?',
        message: '이 폰의 데이터는 그대로 남아요. 나중에 다시 연결할 수 있어요.',
        confirmText: '끄기'
      }).then(function (ok) {
        if (!ok) return;
        if (push.sub) deletePushSubscription(push.sub.endpoint);
        cfg.supa.url = ''; cfg.supa.key = '';
        saveCfg();
        forgetRemote();
        stopPolling();
        newSyncEpoch();
        setSyncState('local');
        toast('로컬 모드로 바꿨어요');
      });
    });

    // 푸시 알림
    if ($id('pushEnable')) $id('pushEnable').addEventListener('click', enablePush);
    if ($id('pushDisable')) $id('pushDisable').addEventListener('click', disablePush);
    if ($id('pushTest')) $id('pushTest').addEventListener('click', testLocalNotification);
    if (root.navigator && navigator.serviceWorker && navigator.serviceWorker.addEventListener) {
      navigator.serviceWorker.addEventListener('message', function (e) {
        var d = (e && e.data) || null;
        if (!d) return;
        if (d.type === 'PUSH_SUBSCRIPTION_CHANGED') { loadPushState(); return; }
        // v1.8.20: 서비스 워커가 '지금 어느 탭을 봐?'라고 물을 때 그 자리에서 답한다.
        if (d.type === 'QUERY_ACTIVE_TAB') { replyActiveTab(e); return; }
        // v1.8.20: 알림을 띄우지 않은 경우에도 화면만 바로 맞춘다(5초 폴링을 기다리지 않음).
        if (d.type === 'PUSH_RECEIVED') { onPushReceived(d.url); return; }
      });
    }
    // v1.8.20: 이모지 고르개가 열려 있으면 바깥을 누를 때 바로 닫는다.
    document.addEventListener('pointerdown', function (e) {
      swallowClick = false; // v1.8.26: 새로 누르는 gesture면 꾹 누르기 click 무시는 끝
      swipeAteClick = false; // v1.8.30: 같은 식으로 스와이프 click 무시도 새 누름에서 끝
      pressClosedPicker = null; // v1.8.71: 이 누름이 메뉴를 닫는지(말풍선 꾹 누르기가 읽는다)
      if (!ui.reactOpen) return;
      if (!outsideReactPicker(e && e.target)) return;
      pressClosedPicker = e || null;
      closeReactPicker();
    }, true);
    document.addEventListener('click', function (e) {
      // v1.8.30: 스와이프로 손을 뗀 직후의 click(사진 크게 보기 등)은 한 번은 누른 곳으로 치지 않는다.
      if (swipeAteClick) {
        swipeAteClick = false;
        if (e && e.stopPropagation) e.stopPropagation();
        if (e && e.preventDefault) e.preventDefault();
        return;
      }
      // v1.8.26: 꾹 누른 손가락을 떼며 생긴 click 한 번은 누른 곳으로 치지 않는다.
      if (swallowClick) {
        swallowClick = false;
        /* v1.8.71: 메뉴가 손가락 밑에 생기면 손을 떼며 생긴 click이 이모지·수정·삭제를 눌러 버릴 수 있다.
           그 click은 메뉴 안까지 보내지 않는다. */
        if (reactOwnerOf(e && e.target) === true) {
          if (e && e.stopPropagation) e.stopPropagation();
          if (e && e.preventDefault) e.preventDefault();
        } else if (insideLink(e && e.target)) {
          // v1.8.73: 링크를 꾹 눌러 메뉴를 연 손을 떼며 생긴 click이 링크를 열지 않게
          if (e && e.preventDefault) e.preventDefault();
        }
        return;
      }
      if (!ui.reactOpen) return;
      if (!outsideReactPicker(e && e.target)) return;
      closeReactPicker();
    }, true);
    root.addEventListener('pageshow', function () { if (push.state === 'on') loadPushState(); });
    // v1.9.19: 앱으로 돌아올 때도 구독이 살아 있는지 본다(기기 안에서만 확인 — 서버 통신은 끊겼을 때만)
    if (root.document) root.document.addEventListener('visibilitychange', function () {
      if (root.document.visibilityState === 'visible' && push.state === 'on' && !push.busy) loadPushState();
    });

    // 데이터
    $id('dataExport').addEventListener('click', exportJSON);
    $id('dataImport').addEventListener('click', function () { $id('importFile').click(); });
    $id('importFile').addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () { importFromText(String(reader.result || '')); };
      reader.onerror = function () { toast('파일을 읽지 못했어요'); };
      reader.readAsText(file);
      this.value = '';
    });
    $id('dataShare').addEventListener('click', function () {
      var link = shareLink();
      copyText(link).then(function () {
        writeLS(LS_BACKUP_AT, String(Date.now())); renderBackupAge(); // v1.8.93: 공유 링크도 백업으로 친다
        toast(link.length > 12000 ? '링크를 복사했어요 (길어서 메신저에서는 잘릴 수 있어요)' : '공유 링크를 복사했어요');
      }, function () {
        root.prompt('아래 링크를 복사해 주세요', link);
      });
    });
    $id('dataClear').addEventListener('click', function () {
      var n = visible(board.shopping).length + visible(board.plans).length + visible(board.anniversaries).length + visible(board.notes).length;
      if (!n) { toast('비울 항목이 없어요'); return; }
      showConfirm({
        icon: '🧺',
        danger: true,
        title: '모든 항목(' + n + '개)' + josa('개') + ' 비울까요?',
        message: '할 일·데이트·기념일·채팅' + josa('채팅') + ' 모두 지워요. 되돌릴 수 없어요.',
        confirmText: '비우기'
      }).then(function (ok) {
        if (!ok) return;
        showConfirm({
          icon: '⚠️',
          danger: true,
          title: '정말 비울까요?',
          message: '마지막 확인이에요. 지금 비우면 되돌릴 수 없어요.',
          confirmText: '모두 지우기'
        }).then(function (ok2) {
          if (!ok2) return;
          var now = Date.now();
          ['shopping', 'plans', 'anniversaries', 'notes', 'bucket', 'balance', 'hearts'].forEach(function (sec) { // v1.9.43: 하트도
            (board[sec] || []).forEach(function (it) { it.deleted = true; it.updatedAt = now; }); // v1.9.17: 버킷리스트·밸런스도
          });
          commit();
          toast('모두 비웠어요');
        });
      });
    });

    // 새 버전 안내 (v1.8.17 띠 → v1.8.38 화면 정중앙 모달) — 12초 넘게 입력 중일 때만 뜬다
    if ($id('updateApplyBtn')) {
      $id('updateApplyBtn').addEventListener('click', function () { applyPendingUpdate(); });
    }
    if ($id('updateDismissBtn')) {
      $id('updateDismissBtn').addEventListener('click', function () { dismissUpdateBanner(); });
    }
    /* v1.8.38: 새 버전을 기다리는 중이면 입력이 끝나는 순간을 바로 잡는다
       — 입력칸에서 손을 떼거나(focusout) 글을 비우면(input) 그 자리에서 다시 살핀다.
       아직 입력 중이면 아무 일도 없고, 모달이 떠 있으면 사용자의 선택을 기다린다. */
    document.addEventListener('focusout', function () {
      if (swUpdatePending) maybeApplyPendingUpdate();
    });
    document.addEventListener('input', function () {
      if (swUpdatePending) maybeApplyPendingUpdate();
    });

    // 설치
    root.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      ui.installPrompt = e;
      var btn = $id('installBtn');
      if (btn) btn.hidden = false;
    });
    $id('installBtn').addEventListener('click', function () {
      if (!ui.installPrompt) { toast('브라우저 메뉴에서 홈 화면에 추가를 눌러 주세요'); return; }
      ui.installPrompt.prompt();
      ui.installPrompt = null;
      this.hidden = true;
    });
    root.addEventListener('appinstalled', function () {
      var btn = $id('installBtn');
      if (btn) btn.hidden = true;
      toast('홈 화면에 추가했어요 🎉');
    });

    // 화면 복귀/네트워크 복귀 시 동기화 + 날짜·날씨 새로고침
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        rt.hiddenAt = Date.now(); // v1.8.56: 오래 가려졌다 돌아오면 Realtime을 새로 붙인다
        if (noteCamOpen()) closeNoteCam(); // v1.8.66: 가려지면 카메라를 끈다(배터리·개인정보)
        flushSaveData(); // v1.8.32: 미뤄 둔 저장을 먼저 폰에 쓴다(가려지기 전에)
        pushHoldFlush(); // v1.9.20: 미뤄 둔 채팅 알림은 내가 앱을 내리기 전에 보낸다
        rtSendTyping(false); // v1.8.23: 가려지면 '...'를 지운다
        rtUntrackPresence(); // v1.8.24: 가려지면 '접속 중'을 내린다(다른 앱을 쓰는 중이므로)
        sumCycleStop(); // v1.8.36: 가려진 동안에는 배지의 흐르는 글자·순환을 멈춘다
        return;
      }
      // v1.8.12: 쪽지를 보던 중에 돌아오면 새로 온 쪽지까지 읽음으로 남긴다
      markChatReadIfVisible();
      // v1.8.20: 화면으로 돌아왔으면 남아 있던 도리 보드 알림은 모두 지운다.
      clearBoardNotifications();
      renderDateWeather();
      refreshWeather(false);
      renderQaBar(); // v1.9.1: 날짜가 바뀌었으면 오늘 질문도 바뀐다
      if (ui.tab === 'notes' || ui.tab === 'today' || qa.open) qaFetch(false);
      renderGameBtn(); // v1.9.4
      if (ui.tab === 'notes' || ui.tab === 'today' || gm.open) gmFetch(false);
      renderToday(); // v1.9.17: 날짜가 바뀌었으면 오늘 탭도
      if (syncConfigured()) rtOnVisible(); // v1.8.23 · v1.8.56: 오래 가려졌으면 '연결됨'을 믿지 않고 새로 붙는다
      if (syncConfigured()) syncNow({ silent: true });
      flushOutbox(); // v1.8.24: 돌아오면 대기 중인 쪽지를 보낸다
      setTimeout(function () { pushRetryRun(true); }, 1500); // v1.9.47: 못 보낸 알림 다시 보내기
      sumCycleSync(); // v1.8.36: 돌아오면 배지 순환을 다시 켠다
    });
    root.addEventListener('online', function () {
      if (syncConfigured()) rtRestart(); // v1.8.23 · v1.8.56: 네트워크가 바뀌면 예전 소켓은 믿지 않고 새로 붙는다
      if (syncConfigured()) syncNow({ silent: true });
      flushOutbox(); // v1.8.24: 네트워크가 돌아오면 대기 중인 쪽지를 보낸다
      setTimeout(function () { pushRetryRun(true); }, 1500); // v1.9.47: 못 보낸 알림(동기화가 먼저 돌아 '읽음'을 받은 뒤에)
    });
    // v1.8.32: 앱을 닫거나 다른 화면으로 갈 때 미뤄 둔 저장을 확실히 쓴다
    root.addEventListener('pagehide', flushSaveData);
    root.addEventListener('pagehide', pushHoldFlush); // v1.9.20: 미뤄 둔 채팅 알림은 떠나기 전에 보냄
  }

  /* ================= 새 버전 감지 · 안전한 새로 고침 (v1.8.17 → v1.8.38) =================
     홈 화면 앱(삼성 인터넷·크롬 웹앱)은 앱을 닫아도 화면을 메모리에 그대로 두는 일이 많아,
     새 버전을 올려도 예전 화면이 한참 그대로 남는다. 그래서 화면으로 돌아올 때마다
     서비스 워커에게 새 버전이 있는지 물어보고(swReg.update), 새 서비스 워커가 자리를 잡으면
     (controllerchange) 이렇게 처리한다.
       ① 입력 중이 아니면 — 지금처럼 그 자리에서 조용히 새로 고침.
       ② 입력 중이면 — 곧바로 방해하지 않고 기다렸다가, 입력이 끝나는 순간(전송 완료·
          입력칸에서 손 뗌·글 비움·창 닫힘·탭 이동·사진 변환 끝 등) 조용히 새로 고침한다.
       ③ 그렇게 미루는 채로 12초가 넘어가면(설정 탭에 오래 머묾·긴 글 작성 등) — 더는
          조용히 미룰 수 없으니 화면 정중앙 최상단 모달로 한 번 묻는다.
     입력 중에 새로 고치면 쓰던 글이나 열어 둔 창이 사라지기 때문이다. */
  var SW_UPDATE_MIN_GAP = 30000; // 새 버전 확인은 30초에 한 번만
  var SW_UPDATE_MODAL_DELAY = 12000; // v1.8.38: 이만큼 계속 바빠 미루면 모달로 묻는다
  var swReg = null;              // navigator.serviceWorker.register('sw.js')가 돌려준 등록
  var swHadController = false;   // 앱을 열 때 이미 서비스 워커가 조종하고 있었는지
  var swReloading = false;       // 새로 고침은 한 번만(되풀이 방지)
  var swCheckedAt = 0;           // 마지막으로 새 버전을 확인한 시각
  var swUpdatePending = false;   // v1.8.38: 새 버전이 와서 적용을 기다리는 중
  var swUpdateModalShown = false;    // 지금 모달이 떠 있는지
  var swUpdateModalDismissed = false; // 이번 버전에서 '나중에'를 눌렀는지(다시 묻지 않음)
  var swUpdateTimer = 0;         // 12초 모달 타이머
  var swUpdateTick = 0;          // 1초마다 빈틈을 살피는 타이머

  function isPanelOpen(id) {
    var el = $id(id);
    return !!(el && el.classList && el.classList.contains('open'));
  }

  /* 지금 새로 고쳐도 잃을 게 없는지 본다. 하나라도 걸리면 자동 새로 고침을 하지 않는다. */
  function settingsFormDirty() {
    var supa = cfg.supa || {};
    var pairs = [['sbUrl', supa.url], ['sbKey', supa.key], ['sbRoom', supa.room || DEFAULT_ROOM]];
    for (var i = 0; i < pairs.length; i++) {
      var box = $id(pairs[i][0]);
      if (box && String(box.value || '').trim() !== String(pairs[i][1] || '').trim()) return true;
    }
    return false;
  }

  function isBusyForReload() {
    var el = document.activeElement;
    var tag = el && el.tagName ? String(el.tagName).toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    var note = $id('noteText');
    if (note && String(note.value || '').trim()) return true;
    // v1.8.31: 채팅 미니 수정창이 떠 있거나 고친 글이 남아 있으면 아직 입력 중이다.
    if (noteEditOpen()) return true;
    // v1.8.33: 고른 사진이 변환 중이거나, 사진이 준비되기 전에 보낸 쪽지가 있으면 아직 작업 중이다.
    if (notePicker.length > 0 || pendingSends.length > 0) return true;
    if (isPanelOpen('editSheet') || isPanelOpen('editDialog')
      || isPanelOpen('lightbox') || isPanelOpen('gallerySheet')) return true;
    if (rcp.open) return true; // v1.9.51: 올해 돌아보기를 보는 중
    if (qa.open && $id('qaInput') && String($id('qaInput').value || '').trim()) return true; // v1.9.52: 쓰던 답이 날아가지 않게
    if (gm.eng && gm.eng.state() === 'play') return true; // v1.9.4: 게임 중에는 새로 고치지 않는다
    /* v1.8.34: 설정 탭(연결 설정·방 코드 입력 중일 수 있음)에서는 자동 새로 고침을 미뤘다.
       v1.8.74: 그런데 버전을 확인하려고 설정 탭을 열어 두면 새 버전이 영영 적용되지 않았다.
       이제는 연결 설정 칸에 저장 안 한 글이 남아 있을 때만 미룬다. */
    if (ui.tab === 'settings' && settingsFormDirty()) return true;
    var confirmBox = $id('confirmDialog');
    if (confirmBox && confirmBox.hidden === false) return true;
    /* 할 일·데이트·기념일의 한 줄 추가 입력칸에 쓰던 글이 있으면 아직 입력 중이다. */
    var inputs = ['shopName', 'todoText', 'shopMemo', 'planPlaceQuery', 'planTitle', 'planMemo', 'annTitle'];
    for (var i = 0; i < inputs.length; i++) {
      var box = $id(inputs[i]);
      if (box && String(box.value || '').trim()) return true;
    }
    return false;
  }

  /* 새로 고침은 이 한 곳만 거친다(테스트에서 갈아끼울 수 있게). */
  function reloadPage() {
    try { root.location.reload(); } catch (e) { /* 무시 */ }
  }

  /* v1.8.38: 새 버전 적용을 기다리는 중인지(테스트·점검용으로도 읽는다). */
  function hasPendingSwUpdate() { return !!swUpdatePending; }

  function clearUpdateTimer() {
    if (swUpdateTimer) { try { clearTimeout(swUpdateTimer); } catch (e) { /* 무시 */ } }
    swUpdateTimer = 0;
  }

  function clearUpdateTick() {
    if (swUpdateTick) { try { clearTimeout(swUpdateTick); } catch (e) { /* 무시 */ } }
    swUpdateTick = 0;
  }

  /* 12초가 지났는데도 아직 입력 중이다 — 이제는 모달로 묻는다.
     (그사이 입력이 끝났으면 조용히 새로 고침한다.) */
  function onUpdateModalTimer() {
    swUpdateTimer = 0;
    if (!swUpdatePending || swReloading) return false;
    if (!isBusyForReload()) return applyPendingUpdate();
    return showUpdateBanner();
  }

  /* 12초 뒤 모달을 띄울 타이머(한 번만). '나중에'를 이미 눌렀으면 다시 걸지 않는다. */
  function scheduleUpdateModal() {
    if (swUpdateTimer || swUpdateModalShown || swUpdateModalDismissed) return false;
    swUpdateTimer = setTimeout(onUpdateModalTimer, SW_UPDATE_MODAL_DELAY);
    return true;
  }

  /* 1초마다 '지금 새로 고쳐도 잃을 게 없는지' 살핀다 — 입력이 끝나는 순간을 놓치지 않게.
     (버튼·모달 닫기 같은 손이 닿는 곳은 아래 hook이 바로 확인하고, 이 타이머는 안전망이다.) */
  function scheduleUpdateTick() {
    if (swUpdateTick || swReloading || swUpdateModalShown || swUpdateModalDismissed) return false;
    swUpdateTick = setTimeout(function () {
      swUpdateTick = 0;
      if (!swUpdatePending || swReloading) return;
      if (maybeApplyPendingUpdate()) return;
      if (!swUpdateModalShown && !swUpdateModalDismissed) scheduleUpdateTick();
    }, 1000);
    return true;
  }

  /* 기다리던 새 버전을 지금 적용한다(조용한 새로 고침 한 곳). */
  function applyPendingUpdate() {
    if (swReloading) return false;
    swUpdatePending = false;
    swUpdateModalShown = false;
    swUpdateModalDismissed = true; // 다시 묻지 않는다(이 화면은 곧 사라진다)
    clearUpdateTimer();
    clearUpdateTick();
    hideUpdateBanner();
    /* v1.8.38: 미뤄 둔 폰 저장은 새로 고침 전에 확실히 쓴다(방금 한 일이 사라지지 않게). */
    flushSaveData();
    swReloading = true;
    reloadPage();
    return true;
  }

  /* v1.8.38: 적용을 기다리는 새 버전이 있으면 지금이 빈틈인지 본다.
     빈틈이면 조용히 새로 고침하고, 아직 입력 중이면 12초 타이머·1초 살피기를 걸어 둔다.
     모달이 떠 있으면 사용자가 고를 때까지 기다린다(모달을 띄워 놓고 제멋대로 새로 고치지 않게). */
  function maybeApplyPendingUpdate() {
    if (!swUpdatePending || swReloading) return false;
    if (swUpdateModalShown) return false;
    if (isBusyForReload()) { scheduleUpdateModal(); scheduleUpdateTick(); return false; }
    return applyPendingUpdate();
  }

  /* 화면 정중앙 최상단 모달을 띄운다(이름은 v1.8.17의 띠와 호환). */
  function showUpdateBanner() {
    var box = $id('updateBanner');
    if (!box || swUpdateModalDismissed) return false;
    box.hidden = false;
    box.setAttribute('aria-hidden', 'false');
    swUpdateModalShown = true;
    clearUpdateTimer();
    clearUpdateTick();
    /* 키보드가 올라와 있으면 내리고, 모달의 '지금 적용'에 초점을 둔다. */
    var apply = $id('updateApplyBtn');
    if (apply && apply.focus) { try { apply.focus(); } catch (e) { /* 무시 */ } }
    return true;
  }

  function hideUpdateBanner() {
    var box = $id('updateBanner');
    if (box) {
      box.hidden = true;
      box.setAttribute('aria-hidden', 'true');
    }
    swUpdateModalShown = false;
  }

  /* '나중에' — 모달만 닫고, 입력이 끝나는 대로(또는 앱을 다시 열 때) 적용한다.
     같은 버전에서는 다시 묻지 않아 입력 중에 또 방해하지 않는다. */
  function dismissUpdateBanner() {
    swUpdateModalDismissed = true;
    hideUpdateBanner();
    scheduleUpdateTick();
    return true;
  }

  /* 새 서비스 워커가 자리를 잡았을 때(sw.js의 skipWaiting + clients.claim). */
  function onSwControllerChange() {
    if (!swHadController) { swHadController = true; return; } // 처음 설치: 다시 그릴 게 없다
    if (swReloading) return;
    if (!isBusyForReload()) { swReloading = true; reloadPage(); return; }
    /* v1.8.38: 입력 중 — 바로 방해하지 않고 입력이 끝나는 순간을 기다린다. */
    swUpdatePending = true;
    scheduleUpdateModal();
    scheduleUpdateTick();
  }

  /* 새 버전이 있는지 서비스 워커에게 묻는다. 30초에 한 번만 묻는다(force면 바로). */
  function checkForSwUpdate(force) {
    if (!swReg || typeof swReg.update !== 'function') return false;
    var now = Date.now();
    if (!force && swCheckedAt && now - swCheckedAt < SW_UPDATE_MIN_GAP) return false;
    swCheckedAt = now;
    try {
      var p = swReg.update();
      if (p && typeof p.catch === 'function') p.catch(function () { /* 오프라인 등: 다음에 다시 */ });
    } catch (e) { /* 무시 */ }
    return true;
  }

  /* ---- 상대가 새 버전이면 나도 바로 (v1.8.60) ----
     보통 한 폰(갤럭시 크롬 웹앱)이 먼저 새 버전을 열고, 다른 폰(아이폰 사파리 웹앱)은 화면으로
     돌아올 때만 확인해서 한참 예전 버전에 머물렀다. 그런데 상대 버전은 실시간 접속 정보(Presence)와
     보드(board.versions)로 몇 초 안에 이미 이 폰에 와 있다. 상대 버전이 내 버전보다 높으면
     30초 제한 없이 바로 새 버전을 확인한다. GitHub Pages는 올린 뒤 최대 10분쯤 예전 파일을 줄 수
     있어, 못 받았으면 1분마다 다시 묻고 15분이 지나면 멈춘다(다음에 화면으로 돌아올 때 또 확인).
     받은 뒤의 적용은 지금처럼 입력 중이 아닐 때 조용히(바쁘면 기다렸다가). */
  var PEER_UPDATE_RETRY_MS = 60000;
  var PEER_UPDATE_GIVEUP_MS = 15 * 60000;
  var SW_FOREGROUND_CHECK_MS = 10 * 60000; // 화면을 켜 둔 동안에도 10분마다 확인
  var peerUpdate = { want: '', since: 0, lastAt: 0, tries: 0 };

  function versionParts(v) {
    var m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v || '').trim());
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  }
  function versionNewer(a, b) { // a가 b보다 높으면 true
    var x = versionParts(a), y = versionParts(b);
    if (!x || !y) return false;
    for (var i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i]; }
    return false;
  }

  function maybeFollowPeerVersion() {
    var peer = '';
    try { peer = peerVersionNow().text; } catch (e) { peer = ''; }
    if (!peer || !versionNewer(peer, APP_VERSION)) return false;
    if (swReloading || swUpdatePending) return false;          // 이미 받아서 적용을 기다리는 중
    if (!documentIsVisible()) return false;                    // 화면이 보일 때만(돌아오면 다시 본다)
    var now = Date.now();
    if (peerUpdate.want !== peer) peerUpdate = { want: peer, since: now, lastAt: 0, tries: 0 };
    if (now - peerUpdate.since > PEER_UPDATE_GIVEUP_MS) {
      /* v1.8.74: 15분 전에 포기했어도, 화면을 다시 연 지금은 새로 시작한다
         (아이폰은 앱을 닫지 않고 며칠씩 살려 두므로 예전 since가 그대로 남아 있었다). */
      if (!(peerUpdate.resumeAt > peerUpdate.since + PEER_UPDATE_GIVEUP_MS)) return false; // 포기한 뒤에 화면으로 돌아왔을 때만
      peerUpdate = { want: peer, since: now, lastAt: 0, tries: 0, resumeAt: 0 };
    }
    if (peerUpdate.lastAt && now - peerUpdate.lastAt < PEER_UPDATE_RETRY_MS) return false;
    peerUpdate.lastAt = now;
    peerUpdate.tries++;
    return checkForSwUpdate(true);
  }

  /* v1.8.74: 화면으로 돌아왔을 때 — 상대가 새 버전이면 포기 시계를 새로 돌리고 바로 확인한다. */
  function onForegroundUpdateCheck() {
    peerUpdate.resumeAt = Date.now() + 1;
    if (!maybeFollowPeerVersion()) checkForSwUpdate();
  }

  /* v1.8.74: 새 서비스 워커가 자리를 잡았는데 controllerchange가 오지 않는 경우(아이폰 홈 화면 앱에서
     드물게 보임)를 대비한다. 새 워커가 activated가 된 뒤 잠깐 기다려도 적용이 시작되지 않았으면
     controllerchange가 온 것처럼 똑같이 처리한다(입력 중이면 기다렸다가). */
  var SW_ACTIVATED_FALLBACK_MS = 2500;
  function watchSwRegistration(reg) {
    if (!reg || typeof reg.addEventListener !== 'function') return;
    function track(worker) {
      if (!worker || typeof worker.addEventListener !== 'function') return;
      var hadController = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
      worker.addEventListener('statechange', function () {
        if (worker.state !== 'activated' || !hadController) return;
        setTimeout(function () {
          if (swReloading || swUpdatePending) return;
          swHadController = true;
          onSwControllerChange();
        }, SW_ACTIVATED_FALLBACK_MS);
      });
    }
    reg.addEventListener('updatefound', function () { track(reg.installing); });
    if (reg.installing) track(reg.installing);
    /* 예전 워커가 대기 중으로 남아 있으면 바로 자리를 넘기게 한다(sw.js의 SKIP_WAITING). */
    if (reg.waiting && typeof reg.waiting.postMessage === 'function') {
      try { reg.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch (e) { /* 무시 */ }
    }
  }

  /* v1.8.74: 설정 탭 '업데이트 확인' — 지금 바로 묻고 결과를 글로 보여 준다. */
  var manualUpdate = { busy: false, text: '' };
  function setUpdateCheckText(t) {
    manualUpdate.text = t;
    var el = $id('updateCheckStatus');
    if (el) { el.textContent = t; el.hidden = !t; }
  }
  function manualUpdateCheck() {
    if (manualUpdate.busy) return false;
    if (!swReg || typeof swReg.update !== 'function') {
      setUpdateCheckText('이 브라우저에서는 확인할 수 없어요. 앱을 완전히 닫았다가 다시 열어 주세요.');
      return false;
    }
    manualUpdate.busy = true;
    setUpdateCheckText('확인 중…');
    swCheckedAt = Date.now();
    var done = function (ok) {
      manualUpdate.busy = false;
      if (swReloading || swUpdatePending) { setUpdateCheckText('새 버전을 적용하는 중…'); return; }
      if (swReg.installing || swReg.waiting) { setUpdateCheckText('새 버전을 받는 중… 잠시 뒤 저절로 새로 고칩니다.'); return; }
      if (!ok) { setUpdateCheckText('확인하지 못했어요(인터넷 연결을 확인해 주세요).'); return; }
      var peer = '';
      try { peer = peerVersionNow().text; } catch (e) { peer = ''; }
      if (peer && versionNewer(peer, APP_VERSION)) {
        setUpdateCheckText('아직 ' + peer + '를 받지 못했어요. 올린 직후면 GitHub에 반영되기까지 최대 10분쯤 걸려요.');
      } else {
        setUpdateCheckText('최신 버전이에요 (' + APP_VERSION + ').');
      }
    };
    try {
      var p = swReg.update();
      if (p && typeof p.then === 'function') p.then(function () { done(true); }, function () { done(false); });
      else done(true);
    } catch (e) { done(false); }
    return true;
  }

  function setupSwUpdates() {
    if (!(root.navigator && navigator.serviceWorker)) return;
    var sw = navigator.serviceWorker;
    swHadController = !!sw.controller;
    if (sw.addEventListener) sw.addEventListener('controllerchange', onSwControllerChange);
    /* 화면으로 돌아올 때(앱 전환·잠금 해제) 새 버전을 확인한다. */
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      if (typeof document.visibilityState === 'string' && document.visibilityState !== 'visible') return;
      onForegroundUpdateCheck();
    });
    /* 홈 화면 앱을 다시 열었거나 뒤로 가기로 살아난 화면일 때도 확인한다. */
    root.addEventListener('pageshow', function () { onForegroundUpdateCheck(); });
    /* v1.8.60: 화면을 켜 둔 동안에도 10분마다 확인하고, 상대가 새 버전이면 1분마다 다시 확인한다. */
    setInterval(function () {
      if (!documentIsVisible()) return;
      if (!maybeFollowPeerVersion() && Date.now() - swCheckedAt >= SW_FOREGROUND_CHECK_MS) checkForSwUpdate(true);
    }, PEER_UPDATE_RETRY_MS);
    try {
      /* v1.8.60: 새 버전을 확인할 때 sw.js를 HTTP 캐시에서 꺼내지 않게(사파리가 예전 파일을 쥐고 있지 않게). */
      var p;
      try { p = sw.register('sw.js', { updateViaCache: 'none' }); } catch (eOpt) { p = sw.register('sw.js'); }
      if (p && typeof p.then === 'function') {
        p.then(function (reg) { swReg = reg; watchSwRegistration(reg); }, function () { /* file:// 등에서는 무시 */ });
      }
    } catch (e) { /* 서비스 워커를 못 쓰는 브라우저 */ }
  }

  /* ================= 시작 ================= */
  function init() {
    loadAll();
    chatLoad(); // v1.8.79: 채팅 표 받기 위치(head)·아는 판
    adminLoad(); // v1.8.81: 관리자 문구(이 폰에만)
    applyTheme(themeMode()); // 화면 테마를 다른 것보다 먼저 맞춘다(첫 화면 깜빡임 방지와 한 쌍)
    if (!readLS(LS_DATA)) {
      // 첫 실행: 빈 보드 저장
      saveData();
    }
    outboxLoad(); // v1.8.24: 지난번에 못 보낸 쪽지가 있으면 이어서 보낸다
    renderAll();
    bind();
    guardEditSheet(); // v1.9.48
    bindOneLineFields(); // v1.8.78: 한 줄 글칸(textarea)의 Enter·줄바꿈
    bindAdmin(); // v1.8.81: 관리자 칸
    // v1.8.34: 앱을 켤 때 내 역할의 버전을 보드에 적는다(이미 같으면 아무 일도 없음).
    stampMyVersion();
    // v1.8.34: 시스템 테마를 쓰는 중에 기기 화면이 바뀌면 웹뷰 배경·theme-color도 따라간다.
    try {
      var mqDark = root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)');
      if (mqDark && mqDark.addEventListener) mqDark.addEventListener('change', function () { applyTheme(themeMode()); });
      else if (mqDark && mqDark.addListener) mqDark.addListener(function () { applyTheme(themeMode()); });
    } catch (eMq) { /* 무시 */ }
    renderThemeButtons();
    applyFontScale(fontScale()); // v1.9.41: 첫 페인트 스크립트와 같은 값(못 돌았어도 맞춘다)
    renderFontScale();
    handleShareLink();

    // 시작 탭: 주소(#tab= / ?tab=) → 저장된 마지막 탭 → 기본(할 일)
    // 새로고침·홈 화면 앱 재실행 때 보던 탭이 그대로 남는다.
    var wanted = '';
    try { wanted = (new URLSearchParams(location.search)).get('tab') || ''; } catch (e) { wanted = ''; }
    // v1.9.17: 주소에 탭이 없으면 '오늘'부터(설정 '앱을 열면'에서 '마지막에 본 탭'을 고르면 예전처럼)
    var startTab = C.resolveInitialTab({
      hash: location.hash,
      search: location.search,
      saved: startPref() === 'last' ? readLS(LS_TAB) : 'today'
    });
    // 앱 바로가기(manifest shortcuts)에서 ?tab=settings 로 들어오는 경우
    // v1.8.34: 설정도 탭이므로 resolveInitialTab이 ?tab=settings·#tab=settings를 그대로 고른다.
    //   (예전에는 시트를 여는 특별 처리였는데, 이제 switchTab이 화면을 바꾼다)
    // v1.8.19: 반응·답장 알림은 그 쪽지로 바로 연다(#tab=notes&n=<id>).
    //   switchTab이 주소를 #tab=notes로 정리하므로 id는 미리 잡아 둔다.
    var anchorId = noteAnchorId(location.hash);
    var qaLinkAtStart = /[#&]qa=1/.test(location.hash || ''); // v1.9.1
    var gameLinkAtStart = /[#&]game=1/.test(location.hash || ''); // v1.9.4
    qaLoad();
    gmLoad();
    coupleMountTop(); // v1.9.6
    switchTab(startTab);
    coupleAnnCheck();
    if (anchorId) scrollToNoteSoon(anchorId); // v1.9.30
    if (qaLinkAtStart) qaOpen();
    else if (gameLinkAtStart) gmOpen();

    setupPickers(); // v1.9.16: 날짜 선택기
    var dayEl = $id('annDate');
    if (dayEl) dayEl.value = '';

    if (syncConfigured()) startPolling(); else setSyncState('local');
    if (syncConfigured() && outbox.items.length) outboxSchedule(0); // 앱을 다시 열면 바로 시도
    if (pushRetryList().length) pushRetrySoon(4000); // v1.9.48: 지난번에 못 보낸 알림도 이어서
    startDateWeather();
    loadPushState();

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) setupSwUpdates();
    // v1.8.20: 앱을 열었으면 남아 있던 도리 보드 알림은 지운다(한 번 보면 이전 알림 삭제).
    clearBoardNotifications();
  }

  root.CoupleBoardApp = {
    init: init,
    _debug: {
      board: function () { return board; },
      photoEdit: { // v1.9.23: 사진 편집 점검용
        open: function (i) { return openPhotoEdit(notePicker[i || 0]); }, isOpen: photoEditOpen, mode: peSetMode, done: finishPhotoEdit, cancel: closePhotoEdit, undo: peUndo,
        state: function () { var c = peCanvas(); return { mode: pe.mode, w: c && c.width, h: c && c.height, crop: pe.crop, ratio: pe.ratio, undo: pe.undo.length, edited: pe.edited }; },
        setCrop: function (k) { pe.crop = k; pePaintCrop(); },
        slots: function () { return notePicker.map(function (x) { return { key: x.key, state: x.state, edited: !!x.edited, src: String(x.src || '').slice(0, 30), settled: x.settled }; }); },
        ratio: photoRatioOf, addSlot: function (src) { var sl = readyNoteSlot(src); if (sl) { sl.editSrc = src; notePicker.push(sl); renderNotePhotoStrip(); } return !!sl; }
      },
      stickers: { // v1.9.25: 이모티콘 점검용
        open: openStickerPanel, close: closeStickerPanel, isOpen: stickerPanelOpen, pick: pickSticker, send: sendSticker,
        state: function () { return { open: stk.open, tab: stk.tab, sel: stk.sel, mounts: stk.mounts.length }; },
        recent: stkRecent, push: function (it) { return pushMessageFor('notes', it); }, recv: rtOnBroadcast,
        back: function () { return backStack.map(function (x) { return x.name; }); }
      },
      quiz: { // v1.9.22: 그림 퀴즈 점검용
        start: quizStart, open: openDrawSheet, close: closeDrawSheet, isOpen: drawSheetOpen,
        draw: function () { return { word: draw.word, cat: draw.cat, own: draw.own, strokes: draw.strokes.length, eraser: draw.eraser, color: draw.color }; },
        recv: rtOnBroadcast, back: function () { return backStack.map(function (x) { return x.name; }); }
      },
      both: { toggle: toggleShopping, allowed: bothAllowed }, // v1.8.89: '둘 다' 할 일 점검용
      rtq: { // v1.8.56
        queue: function () { return rt.queue.map(function (q) { return q.name; }); },
        state: function () { return rt.state; },
        visible: rtOnVisible,
        setHiddenAt: function (t) { rt.hiddenAt = t; },
        restart: rtRestart,
        flush: rtFlushQueue,
        broadcast: rtBroadcast
      },
      strip: { // v1.8.62: 미리보기 칸이 보여 줄 그림
        showSrc: stripShowSrc
      },
      cam: { // v1.8.66: 화면 속 카메라
        open: openNoteCam,
        close: closeNoteCam,
        capture: captureNoteCam,
        flip: flipNoteCam,
        isOpen: noteCamOpen,
        supported: camSupported,
        state: function () { return { facing: cam.facing, streaming: !!cam.stream, busy: cam.busy }; }
      },
      chatExtras: { // v1.8.73: 복사·공지·새 메시지 띠·링크 미리보기
        copy: copyNoteFromMenu,
        notice: function () { return C.activeNotice(board); },
        noticeFromMenu: noticeFromMenu,
        clearNotice: clearNotice,
        toggleNotice: toggleNotice,
        newBelow: function () { return ui.newBelow || ''; },
        showNewBelow: function (id) { return showNewBelow(findItem('notes', id)); },
        links: function (t) { return linksOf(t).map(function (l) { return l.url; }); },
        regroup: regroupChat, // v1.9.39
        linkEntry: linkEntry,
        youtubeId: youtubeId, // v1.9.36
        linkQueue: function () { return { queue: linkPrev.queue.map(function (j) { return j.url; }), busy: linkPrev.busy, asked: linkPrev.asked, offUntil: linkPrev.offUntil }; },
        resetLinks: function () { linkPrev.cache = {}; linkPrev.queue = []; linkPrev.asked = 0; linkPrev.offUntil = 0; linkPrev.busy = false; }
      },
      peerItems: { // v1.8.72: 바뀐 할 일·데이트·기념일 항목을 신호에 실어 보내기
        stats: function () { return { applied: peerItems.applied, covered: peerItems.covered, fallback: peerItems.fallback }; },
        hint: function (changed, prev, sig) { return peerItemsHint(changed, prev, sig); },
        sigs: function () { return boardSigs(board); },
        onSync: function (data) { return rtOnPeerSync(data); },
        maxItems: PEER_ITEMS_MAX
      },
      localView: { // v1.8.68: 방금 올린 사진의 폰 쪽 그림
        of: localViewOf,
        remember: rememberLocalView,
        size: function () { return localView.order.length; }
      },
      back: { // v1.8.67: 뒤로 가기로 창 닫기
        stack: function () { return backStack.map(function (x) { return x.name; }); },
        pop: onBackPop,
        tapOutside: lightboxTapOutside
      },
      peerUpdate: { // v1.8.60
        state: function () { return { want: peerUpdate.want, tries: peerUpdate.tries, lastAt: peerUpdate.lastAt, since: peerUpdate.since }; },
        follow: maybeFollowPeerVersion,
        adopt: adoptPeerVersions,           // v1.8.74
        foreground: onForegroundUpdateCheck, // v1.8.74
        watch: watchSwRegistration,         // v1.8.74
        manual: manualUpdateCheck,          // v1.8.74
        manualText: function () { return manualUpdate.text; },
        settingsDirty: settingsFormDirty,   // v1.8.74
        busy: isBusyForReload,
        setReg: function (r) { swReg = r; },
        setSince: function (t) { peerUpdate.since = t; },
        newer: versionNewer,
        swReg: function () { return swReg; },
        timeoutOr: withTimeoutOr,
        timeout: withTimeout
      },
      thumbs: { // v1.8.58
        url: thumbUrlOf,
        make: makeThumbData,
        draw: drawPhoto,                 // v1.8.75
        blankCheck: canvasLooksBlank,    // v1.8.75
        drawStats: function () { return { blank: photoDraw.blank, retried: photoDraw.retried }; },
        missing: function () { return Object.keys(thumbMissingSet()); },
        health: photoHealth,
        noteUpload: notePhotoUpload,
        upload: uploadPhoto
      },
      photoPipe: { // v1.8.55
        prepare: preparePhoto,
        previewData: makePreviewData,
        peerPreview: rtOnPeerNotePreview,
        peerNote: rtOnPeerNote,
        holds: function () { return Object.keys(photoHolds); },
        placeholder: photoPlaceholderOf
      },
      archive: {
        run: function () { writeLS(LS_ARCHIVE_TRY, '0'); return maybeArchiveNotes(); },
        more: loadOlderNotes,
        why: function () {
          return { busy: archiveRun.busy, missing: archiveRun.missing, notes: visible(board.notes).length,
            dirty: !!sync.dirty, pushTimer: !!sync.pushTimer, outbox: outbox.items.length,
            last: Number(readLS(LS_ARCHIVE_TRY)) || 0 };
        },
        view: function () { var av = archiveViewNow(); return { items: av.items.length, done: av.done, loading: av.loading, error: av.error, before: C.archiveBefore(board) }; }
      },
      migrate: {
        jobs: function () { return inlinePhotoJobs().length; },
        run: function () { migrate.waitUntil = 0; return migrateInlinePhotos(); },
        state: function () { return { busy: migrate.busy, moved: migrate.moved, waitUntil: migrate.waitUntil }; }
      },
      cfg: function () { return cfg; },
      tab: function () { return ui.tab; },
      setTab: switchTab,
      savedTab: function () { return readLS(LS_TAB); },
      render: renderAll,
      setBoard: function (b) { board = C.normalizeBoard(b); renderAll(); },
      syncState: function () { return sync.state; },
      /* v1.8.12: 동기화 점증 확인(updated_at만 보기) 점검용 */
      // v1.8.79: 채팅 따로 주고받기
      // v1.8.85: 통통 튀는 움직임
      motion: { burst: popBurst, boing: boing, react: popReactChip, ok: motionOK },
      // v1.8.81: 관리자
      admin: {
        state: function () { return { shown: admin.shown, hasKey: !!admin.key, rooms: admin.rooms.length, viewRoom: admin.viewRoom, allowed: admin.allowed ? admin.allowed.slice() : null }; },
        tap: adminTap, login: adminLogin, lock: adminLock, rooms: adminLoadRooms,
        view: adminViewRoom, close: adminCloseView, del: adminDeleteRoom, allow: adminSetAllowed
      },
      // v1.8.80: 사진 저장 공간·보드 크기 표시
      usage: {
        load: loadPhotoUsage,
        line: photoUsageLine,
        fmt: fmtBytes,
        utf8: utf8Bytes,
        health: function () { renderSyncHealth(); var b = $id('syncHealth'); return b ? { text: b.textContent, hidden: b.hidden, warn: b.getAttribute('data-warn') } : null; }
      },
      chatSplit: {
        info: function () {
          return { state: chat.state, room: chat.room, head: chat.head, synced: chat.synced, readAt: chat.readAt,
            known: Object.keys(chat.known).length, pulls: chat.pulls, puts: chat.puts, putNotes: chat.putNotes,
            rejected: chat.rejected, imports: chat.imports, hints: chat.hints };
        },
        split: function () { return chatSplitActive(); },
        dirty: function () { return chatDirtyNotes().map(function (n) { return n.id; }); },
        serverBoard: function () { return boardForServer(); },
        trim: function () { return chatTrimLocal(); },
        peerChat: function (d) { return rtOnPeerChat(d); },
        setMissingAt: function (t) { chat.missingAt = Number(t) || 0; }
      },
      sync: {
        now: syncNow,
        light: canPollLight,
        lastRemoteAt: function () { return sync.lastRemoteAt; },
        knownFp: function () { return sync.knownFp; },
        forget: forgetRemote,
        pull: pullRemote,
        stamp: pullRemoteStamp,
        /* v1.8.28: 즉시 반영·대기 후 재동기화 점검용 */
        commit: commit,
        schedule: schedulePush,
        busy: function () { return !!sync.inFlight; },
        pending: function () { return !!sync.pendingSync; },
        chain: function () { return !!sync.pendingChain; },
        promise: function () { return !!sync.inFlightPromise; },
        /* v1.8.32: 가벼운 확인·힌트 점검용 */
        dirty: function () { return !!sync.dirty; },
        sigs: function () { return sync.sigs; },
        covered: peerSyncCovered,
        readPending: function () { return !!sync.readPending; }
      },
      /* v1.8.32: 채팅 전송·수신 성능(A~E) 점검용 */
      perf: {
        last: function () { return perf.last; },
        recv: function () { return perf.lastRecv || perf.recv; },
        log: function () { return perf.log.slice(); },
        marks: function (id) {
          var rec = perfFind(id);
          return rec ? { id: rec.id, at: rec.at, dir: rec.dir } : null;
        },
        start: perfSendStart,
        mark: perfMark,
        on: function (v) { if (v !== undefined) perf.on = !!v; return perf.on; },
        reset: function () {
          perf.cur = null; perf.last = null; perf.recv = null; perf.lastRecv = null;
          perf.log.length = 0;
          return true;
        },
        keep: PERF_KEEP
      },
      /* v1.8.32: 저장 미루기(다음 그림 뒤 저장) 점검용 */
      save: {
        soon: saveDataSoon,
        flush: flushSaveData,
        queued: function () { return !!saveDefer.queued; }
      },
      /* v1.8.11: 헤더 날짜·날씨 */
      // v1.8.93: 설정 '상태 한눈에'
      status: {
        rows: function () { return statusRows().map(function (r) { return { key: r.key, level: r.level, value: r.value, sub: r.sub, fix: r.fix ? r.fix.text : '' }; }); },
        loadPeer: loadPeerPush,
        peer: function () { return peerPush; },
        backup: renderBackupAge
      },
      // v1.8.96: 스크롤하면 탭바 숨기기
      nav: {
        hidden: navHidden,
        scroll: navScroll,
        show: navShow,
        reset: function () { nav.hidden = false; nav.last = {}; nav.acc = 0; nav.dir = 0; nav.lockUntil = 0; if (document.body) document.body.classList.remove('nav-hidden'); }
      },
      // v1.8.94: 채팅 내 위치 보내기
      loc: {
        open: openLocSheet,
        send: sendLocNote,
        close: closeLocSheet,
        view: openLocView,
        closeView: closeLocView,
        sheetOpen: locSheetOpen,
        viewOpen: locViewOpen,
        current: function () { return locState.loc; }
      },
      dateWeather: {
        dateText: function (ts) { return C.headerDateKo(ts === undefined ? new Date() : ts); },
        line: function () {
          var box = $id('headerWeather');
          var dateEl = $id('headerDate');
          var date = dateEl ? dateEl.textContent : '';
          var extra = box && !box.hidden ? box.textContent : '';
          return extra ? date + ' · ' + extra : date;
        },
        state: function () {
          return { lat: weather.lat, lon: weather.lon, temp: weather.temp, code: weather.code, at: weather.at, busy: weather.busy };
        },
        refresh: refreshWeather,
        /* 테스트용: 저장된 날씨를 오래된 것처럼 만든다(30분 지난 상태 재현) */
        age: function (ms) {
          var gap = Number(ms);
          if (!isFinite(gap)) gap = WEATHER_TTL + 1000;
          weather.at = Math.max(0, weather.at - gap);
          return weather.at;
        },
        reset: function () {
          weather.lat = null; weather.lon = null; weather.temp = null;
          weather.code = null; weather.at = 0; weather.busy = false;
          if (root.localStorage) { try { root.localStorage.removeItem(LS_WEATHER); } catch (e) { /* 무시 */ } }
          renderDateWeather();
          return true;
        },
        url: forecastUrl
      },
      /* v1.8.11: 현재 사용자(기기 자동/직접 선택) */
      user: {
        who: function () { return cfg.user; },
        manual: function () { return !!cfg.userManual; },
        hint: function () { var el = $id('userHint'); return el ? el.textContent : ''; },
        device: deviceUser
      },
      /* v1.8.12: 화면 테마(시스템·라이트·다크) */
      theme: {
        current: themeMode,
        set: setTheme,
        apply: applyTheme,
        attr: function () { var el = themeRoot(); return el && el.getAttribute ? (el.getAttribute('data-theme') || '') : ''; },
        scheme: function () { var el = themeRoot(); return el && el.style ? (el.style.colorScheme || '') : ''; },
        hint: function () { var el = $id('themeHint'); return el ? el.textContent : ''; }
      },
      /* v1.8.12: 쪽지 읽음 표시 */
      chat: {
        readAt: function (u) { return C.chatReadAt(board, u); },
        mark: markChatReadIfVisible,
        /* v1.8.37: 읽음 시각의 서버 저장 대기 여부·내 쪽지의 '1' 유무 점검용 */
        readPending: function () { return !!sync.readPending; },
        unreadMine: hasUnreadMine,
        unreadCount: function () {
          var other = OTHER[cfg.user] || '';
          return (board.notes || []).filter(function (it) {
            return it && !it.deleted && it.author === cfg.user && C.unreadBy(board.chatRead, other, it.createdAt);
          }).length;
        },
        unread: function (id) {
          var it = findItem('notes', id);
          return !!it && C.unreadBy(board.chatRead, OTHER[cfg.user], it.createdAt);
        },
        /* v1.8.40: 말풍선 상태(pending·sent·read)를 데이터로 본 값 */
        status: function (id) {
          var it = findItem('notes', id);
          if (!it) return '';
          return noteStatusState(it, it.author === cfg.user, OTHER[cfg.user] || '');
        },
        onScreen: chatOnScreen
      },
      /* v1.8.16: 입력 중 키보드 공간(탭바 감춤·입력칸 늘어남) */
      chatTyping: {
        on: chatTypingOn,
        set: setChatTyping,
        delay: CHAT_TYPING_DELAY,
        pending: function () { return !!typingTimer; },
        nearEnd: function () { return typingNearEnd; },
        atEnd: chatAtEnd,
        inputHeight: function () { var el = $id('noteText'); return el && el.style ? el.style.height : ''; }
      },
      /* v1.8.18: 키보드에 가려진 높이를 .app에 반영하는지 점검용 */
      kb: { // v1.9.11: 키보드 열림·닫힘 감지 점검용
        check: keyboardClosedWhileTyping,
        state: function () { return { base: kbWatch.base, width: kbWatch.width, open: kbWatch.open }; },
        reset: function () { kbWatch.base = 0; kbWatch.width = 0; kbWatch.open = false; }
      },
      viewport: {
        sync: syncViewportHeight,
        keyMin: VV_KEYBOARD_MIN
      },
      /* v1.8.17: 새 버전 감지·안전한 새로 고침 점검용 (v1.8.38: 기다렸다 적용·모달) */
      update: {
        check: checkForSwUpdate,
        busy: isBusyForReload,
        reload: reloadPage,
        bannerShown: function () { var b = $id('updateBanner'); return !!(b && !b.hidden); },
        hadController: function () { return swHadController; },
        reloading: function () { return swReloading; },
        reg: function () { return swReg; },
        lastCheck: function () { return swCheckedAt; },
        setLastCheck: function (ms) { swCheckedAt = ms || 0; },
        gap: SW_UPDATE_MIN_GAP,
        /* v1.8.38: 기다리던 새 버전·모달·빈틈 판단 점검용 */
        pending: hasPendingSwUpdate,
        modalShown: function () { return !!swUpdateModalShown; },
        dismissed: function () { return !!swUpdateModalDismissed; },
        maybeApply: maybeApplyPendingUpdate,
        apply: applyPendingUpdate,
        dismiss: dismissUpdateBanner,
        onModalTimer: onUpdateModalTimer,
        modalDelay: SW_UPDATE_MODAL_DELAY
      },
      /* v1.8.19: 쪽지 반응·답장 점검용 */
      note: {
        react: setNoteReaction,
        picker: toggleReactPicker,
        pickerOpen: function () { return ui.reactOpen; },
        /* v1.8.20: 고르개 열기/닫기·바깥 클릭 판단 */
        openPicker: openReactPicker,
        closePicker: closeReactPicker,
        outside: outsideReactPicker,
        /* v1.8.26: 꾹 누른 뒤 click 한 번을 건너뛰는지 점검용 */
        swallow: function () { return swallowClick; },
        owner: reactOwnerOf,
        /* v1.8.21: 고르개가 입력줄에 가려지지 않게 스크롤을 맞추는지 점검용 */
        ensure: ensureReactPickerVisible,
        pickerMargin: PICKER_MARGIN,
        longPressMs: LONGPRESS_MS,
        longPressMove: LONGPRESS_MOVE,
        /* v1.8.30: 좌우 스와이프 답장 점검용 */
        swipe: {
          minX: SWIPE_MIN_X, ratio: SWIPE_RATIO, replyAt: SWIPE_REPLY_AT, max: SWIPE_MAX
        },
        swipeHint: function (id) {
          var n = noteNode(id);
          return n && n.querySelector ? n.querySelector('.msg-swipe-hint') : null;
        },
        swipeAte: function () { return swipeAteClick; },
        menu: function (id) {
          var n = noteNode(id);
          return n && n.querySelector ? n.querySelector('.msg-menu') : null;
        },
        emojis: function () { return REACTIONS.slice(); },
        reactionOf: function (id, u) { return C.reactionOf(findItem('notes', id), u || cfg.user); },
        reactions: function (id) { return C.normReactions((findItem('notes', id) || {}).reactions); },
        summary: function (id) { return C.reactionSummary(findItem('notes', id), cfg.user); },
        reply: startReply,
        cancelReply: cancelReply,
        replyTo: function () { return ui.replyTo; },
        replyBar: function () { var b = $id('noteReplyBar'); return !!b && !b.hidden; },
        replyLabel: function () { var e = $id('noteReplyLabel'); return e ? e.textContent : ''; },
        replyText: function () { var e = $id('noteReplyText'); return e ? e.textContent : ''; },
        quoteOf: function (id) {
          var n = noteNode(id);
          var q = n && n.querySelector ? n.querySelector('.msg-quote') : null;
          return q ? q.textContent : '';
        },
        node: noteNode,
        scrollTo: scrollToNote,
        flashing: function (id) { var n = noteNode(id); return !!(n && n.classList && n.classList.contains('flash')); },
        anchor: noteAnchorId,
        url: noteUrl,
        reactionPush: pushMessageForReaction,
        notifyReaction: notifyReaction,
        preview: notePreviewText,
        /* v1.8.31: 채팅 미니 수정창·꾹 누르기 도구창 차단 점검용 */
        editOpen: noteEditOpen,
        editStart: startNoteEdit,
        delMenu: deleteNoteFromMenu,
        isMine: function (id) { return isMyNote(findItem('notes', id)); },
        editSave: saveNoteEdit,
        editCancel: closeNoteEdit,
        editId: function () { return noteEditState.id; },
        editBar: function () { var b = $id('noteEditBar'); return !!b && !b.hidden; },
        editOrigin: function () { var e = $id('noteEditOrigin'); return e ? e.textContent : ''; },
        editDraft: function () { var el = noteEditTextEl(); return el ? String(el.value || '') : ''; },
        editText: function (v) {
          var el = noteEditTextEl();
          if (el && v !== undefined) el.value = String(v);
          return el ? String(el.value || '') : '';
        },
        editing: function () { return !!(document.body && document.body.classList && document.body.classList.contains('chat-editing')); },
        blockMenu: blockContextMenu,
        /* v1.8.32: 증분 그리기 점검용 */
        paint: paintNoteReactions,
        paintMeta: paintNoteMeta,
        append: appendNoteNode,
        paintNode: paintNoteNode,
        newest: isNewestNote,
        /* v1.8.44: HEIC 내장 JPEG 썸네일 추출·heic2any 미리 받기·줄 열림 스크롤 점검용 */
        heic: {
          extract: extractEmbeddedJpeg,
          scanBytes: THUMB_SCAN_BYTES,
          minBytes: THUMB_MIN_BYTES,
          preload: preloadHeicLib,
          preloaded: function () { return heicPreloadArmed; },
          resetPreload: function () { heicPreloadArmed = false; heicLibPromise = null; },
          strip: function () { return noteStripShown; },
          atEnd: chatAtEnd,
          scrollEnd: scrollChatToEnd,
          scrollEndFrame: scrollChatToEndNextFrame
        }
      },
      pushState: function () { return push.state; },
      /* v1.8.20: 탭별 알림 분기·알림 정리 점검용 */
      notify: {
        clear: clearBoardNotifications,
        received: onPushReceived,
        replyTab: replyActiveTab,
        visible: documentIsVisible,
        tab: function () { return ui.tab; },
        hash: function () { return location.hash || ''; }
      },
      pushSub: function () { return push.sub; },
      pushDetail: function () { return push.detail; },
      testLocalNotification: testLocalNotification,
      permissionWarn: permissionWarn,
      setPushSub: function (s) { push.sub = s; setPushUI(s ? 'on' : 'off'); },
      enablePush: enablePush,
      notifyOthers: notifyOthers,
      pushMessageFor: pushMessageFor,
      pushTabUrl: PUSH_TAB_URL,
      loadPushState: loadPushState,
      importText: importFromText,
      copyText: copyText,
      shareCode: function () { return C.encodeShare(board); },
      setPendingPhoto: function (sec, url) {
        if (sec === 'notes') {
          var one = C.safePhoto(url);
          notePicker = one ? [readyNoteSlot(one)] : [];
          renderNotePhotoStrip();
          return one;
        }
        ui.photos[sec] = C.safePhoto(url);
        renderPhotoPreview(sec);
        return ui.photos[sec] || '';
      },
      pendingPhoto: function (sec) {
        if (sec === 'notes') return (notePicker[0] && notePicker[0].src) || '';
        return ui.photos[sec] || '';
      },
      /* v1.8.13: 쪽지 사진 여러 장 점검용(v1.8.33: 칸(slot) 목록) */
      notePhotos: function () { return noteSafeSources(notePicker); },
      setNotePhotos: function (list) {
        notePicker = C.safePhotos(list).map(readyNoteSlot).filter(function (s) { return !!s; });
        renderNotePhotoStrip();
        return noteSafeSources(notePicker);
      },
      /* v1.8.33: 고른 즉시 미리보기·전송 준비 중 쪽지 점검용 */
      noteStrip: function () {
        return notePicker.map(function (s) {
          return { key: s.key, src: s.src, state: s.state, failed: !!s.failed, blob: isBlobUrl(s.src), settled: !!s.settled };
        });
      },
      noteBusy: function () { return noteSlotBusy(notePicker); },
      removeNoteSlot: removeNoteSlot,
      pendingSends: function () {
        return pendingSends.map(function (e) {
          return {
            id: e.id, text: e.text, at: e.createdAt,
            photos: pendingSendPhotos(e), slots: e.slots.length,
            inBoard: !!findItem('notes', e.id)
          };
        });
      },
      pickNotePhotos: pickNotePhotos,
      pickEditPhotos: pickEditPhotos,
      preparePhoto: preparePhoto,
      shrinkPhoto: shrinkPhoto,
      isHeicFile: isHeicFile,
      loadHeicLib: loadHeicLib,
      convertHeic: convertHeic,
      openLightbox: openLightbox,
      closeLightbox: closeLightbox,
      lightboxOpen: lightboxOpen,
      /* v1.8.14: 여러 장 사진 크게 보기 — 테스트·진단용 */
      lightbox: {
        step: lbStep,
        swipe: lightboxSwipe,
        /* v1.8.15: 확대·끌기 점검용 */
        zoom: function () { return lbScale; },
        setZoom: function (s, x, y) { return setLightboxZoom(s, x, y); },
        resetZoom: function () { resetLightboxZoom(); return lbScale; },
        pan: function () { return { x: lbPanX, y: lbPanY }; },
        panLimit: function (s) { return lbPanLimit(s === undefined ? lbScale : s); },
        zoomed: function () { return lightboxZoomed(); },
        state: function () {
          var count = $id('lightboxCount'), prev = $id('lightboxPrev'), next = $id('lightboxNext'), img = $id('lightboxImg');
          return {
            open: lightboxOpen(),
            total: lbPhotos.length,
            index: lbIndex,
            count: count ? count.textContent : '',
            countHidden: count ? !!count.hidden : true,
            prevHidden: prev ? !!prev.hidden : true,
            nextHidden: next ? !!next.hidden : true,
            src: img && img.hasAttribute('src') ? img.getAttribute('src') : '',
            scale: lbScale,
            panX: lbPanX,
            panY: lbPanY,
            transform: img && img.style ? (img.style.transform || '') : ''
          };
        }
      },
      /* v1.8.8: 확인 모달 */
      confirmOpen: function () { return confirmUI.open; },
      confirmQueued: function () { return confirmUI.queue.length; },
      confirmAnswer: function (ok) { closeConfirm(!!ok); },
      showConfirm: showConfirm,
      josa: josa,
      /* v1.7: 필터 · 완료 접기 · 배지 · 요약 · 수정 */
      shopFilter: function () { return ui.shopFilter; },
      setShopFilter: function (f) { ui.shopFilter = f; renderShop(); return ui.shopFilter; },
      planFilter: function () { return ui.planFilter; },
      setPlanFilter: function (f) { ui.planFilter = f; renderPlans(); return ui.planFilter; },
      doneOpen: function () { return ui.doneOpen; },
      setDoneOpen: function (v) { ui.doneOpen = !!v; renderShop(); return ui.doneOpen; },
      summary: function () { return C.summary(board, { today: C.todayKey() }); },
      /* v1.8.35 → v1.8.36: 상단 요약 배지 순환·흐르는 글자 점검용 */
      summaryRot: {
        lists: function () { return C.summaryLists(board, { today: C.todayKey() }); },
        tick: sumCycleTick,
        paint: paintRotatingChips,
        on: function () { return sumRot.on; },
        needed: sumCycleNeeded,
        idx: function (sec) { return sec ? sumRot.idx[sec] : { plans: sumRot.idx.plans, ann: sumRot.idx.ann }; },
        len: function (sec) { return sec ? sumRot.len[sec] : { plans: sumRot.len.plans, ann: sumRot.len.ann }; },
        sync: sumCycleSync,
        render: renderSummary,
        chipText: function (id) {
          var el = $id(id);
          var tx = el && el.querySelector ? el.querySelector('.sum-text') : null;
          return tx ? tx.textContent : '';
        },
        chipClass: function (id) {
          var el = $id(id);
          var tx = el && el.querySelector ? el.querySelector('.sum-text') : null;
          return tx ? String(tx.className || '') : '';
        },
        phase: function (sec) { return sumRot.phase[sec] || ''; },
        plan: sumPlanOf,
        restart: function (sec) { return sumStartCycle(sec || 'plans'); },
        advance: function (sec) { return sumAdvance(sec || 'plans'); },
        timers: function () { return { plans: sumRot.timer.plans !== null, ann: sumRot.timer.ann !== null }; },
        ms: SUM_ROTATE_MS,
        holdMs: SUM_HOLD_MS,
        itemMs: SUM_ITEM_MS
      },
      counts: function () { return C.tabCounts(board, C.todayKey(), { user: cfg.user, notesSeenAt: currentNotesSeen() }); },
      notesSeen: function () { markNotesSeen(); renderBadges(); return notesSeenAt(); },
      couple: { // v1.9.6: 도트 캐릭터 점검 훅
        top: function () { return cp.top; },
        chat: function () { return cp.chat; },
        today: function () { return cp.today; }, // v1.9.28
        react: coupleReact,
        annCheck: coupleAnnCheck
      },
      game: { // v1.9.4: 미니게임 점검 훅
        open: gmOpen, close: gmClose, isOpen: function () { return !!gm.open; }, view: function () { return gm.view; },
        play: gmPlay, list: gmList, engine: function () { return gm.eng; }, record: gmRecord, apply: function (l) { var n = gmApply(l); renderGame(); return n; },
        fetch: gmFetch, flush: gmFlush, rows: function () { return JSON.parse(JSON.stringify(gm.rows)); },
        pending: function () { return JSON.parse(JSON.stringify(gm.pending)); }, last: function () { return gm.last; },
        reset: function () { gmStopEngine(); gm.rows = {}; gm.since = ''; gm.pending = {}; gm.lastFetch = 0; gmStore(); renderGame(); }
      },
      word: { check: wordCheck, now: function () { return wordNow(); }, ready: wordsReady, next: wordNext, // v1.9.45: 영어 한 문장
        state: function () { return { busy: wd.busy, err: wd.err, res: wd.res, off: wd.off, day: wd.day }; }, day: function (d) { return wordDay(d || C.todayKey()); },
        okCount: function (d) { return wordOkCount(d || C.todayKey()); }, gap: function (ms) { if (ms !== undefined) WORD_GAP_MS = ms; return WORD_GAP_MS; }, josa: josaRo },
      recap: { open: openRecap, close: closeRecap, go: recapGo, count: recapCount, isOpen: function () { return rcp.open; }, // v1.9.51: 올해 돌아보기
        state: function () { return { year: rcp.year, i: rcp.i, cards: rcp.cards.slice(), st: rcp.st, count: rcp.count, blob: rcp.blob ? rcp.blob.size : 0 }; } },
      pushAsk: { show: maybeAskPush, wanted: pushAskWanted }, // v1.9.39
      avcrop: { open: function () { return avc.open; }, state: function () { return { z: avc.z, x: avc.x, y: avc.y, S: avc.S, w: avc.w, h: avc.hh, base: avc.base }; }, rect: avcRect, zoom: avcZoomAt, pan: function (dx, dy) { avc.x += dx; avc.y += dy; avcPaint(); } }, // v1.9.42
      hearts: { toggle: toggleHeart, days: function () { return C.heartDays(board.hearts); }, cal: function () { return annCal; } }, // v1.9.43: 하트 달력
      profile: { open: openProfile, close: closeProfile, isOpen: function () { return !!prof.open; }, who: function () { return prof.who; }, of: profileFor, set: setMyProfile, face: faceSrc, busy: function () { return !!prof.busy; } }, // v1.9.40
      news: { peer: function (sec, it) { var o = peerSecs(); board[sec] = (board[sec] || []).concat([it]); notePeerNews(o); renderShop(); renderPlans(); renderAnn(); renderBadges(); }, count: function (sec) { return peerNewsCount(sec); } }, // v1.9.39: 탭 점 점검
      qa: { // v1.9.1: 오늘의 질문 점검 훅
        open: qaOpen, close: qaClose, isOpen: function () { return !!qa.open; },
        fetch: qaFetch, apply: function (l) { var n = qaApply(l); renderQaBar(); if (qa.open) renderQa(); return n; }, submit: function (day) { return qaSubmit(day || C.todayKey(), qaQuestionFor(day || C.todayKey())); },
        draft: function (day, text) { qa.drafts[day || C.todayKey()] = text; },
        heart: qaHeart, rows: function () { return JSON.parse(JSON.stringify(qa.rows)); },
        since: function () { return qa.since; }, view: function (d) { if (d) { qa.view = d; renderQa(); } return qa.view; },
        question: function (d) { return qaQuestionFor(d || C.todayKey()); }, reset: function () { qa.rows = {}; qa.since = ''; qa.lastFetch = 0; qaStore(); }
      },
      edit: {
        open: openEdit,
        save: saveEdit,
        close: function () { closeEditSheet(); return editState; },
        remove: deleteFromEdit,
        annRemind: function () { return editState && editState.annRemind ? JSON.parse(JSON.stringify(editState.annRemind)) : null; }, // v1.9.0
        refreshAnnDates: function () { return refreshAnnDates(); }, // v1.9.0
        current: function () {
          if (!editState) return null;
          return {
            sec: editState.sec, id: editState.id, owner: editState.owner, yearly: !!editState.yearly, place: editState.place,
            repeatFreq: editState.repeatFreq, repeatDays: editState.repeatDays, repeatDay: editState.repeatDay
          };
        },
        isOpen: function () { var s = $id('editSheet'); return !!(s && s.classList.contains('open')); }
      },
      /* v1.8.22: 반복 할 일 점검용 */
      repeat: {
        draft: function () { return { freq: ui.shopRepeat.freq, days: ui.shopRepeat.days.slice(), day: ui.shopRepeat.day }; },
        label: function (it) { return C.formatRepeatLabel(it && it.repeat); },
        next: function (it, key) { return C.nextRepeatDate(it && it.repeat, key || C.todayKey()); },
        childId: function (id, key) { return C.repeatChildId(id, key); },
        spawn: spawnRepeatNext,
        value: shopRepeatValue
      },
      /* v1.8.23: Realtime(브로드캐스트)·입력중 말풍선 점검용 */
      realtime: {
        state: function () { return rt.state; },
        joined: rtConnected,
        channel: rtChannelName,
        topic: rtTopic,
        url: rtUrl,
        hash: sha256Hex,
        pollMs: currentPollMs,
        pollTimerMs: function () { return sync.pollMs || 0; },
        basePollMs: function () { return POLL_MS; },
        safeMs: function () { return POLL_REALTIME_MS; },
        start: rtStart,
        stop: rtStop,
        drop: rtDrop,
        retry: function () { return { n: rt.retry, timer: !!rt.retryTimer }; },
        send: rtSendMsg,
        broadcast: rtBroadcast,
        sync: rtSendSync,
        peerSync: rtOnPeerSync, // v1.8.28: 상대 신호 수신 점검용
        sendNote: rtSendNote,   // v1.8.29: 쪽지 즉시 송신 점검용
        peerNote: rtOnPeerNote, // v1.8.29: 쪽지 즉시 수신 점검용
        peerTyping: rtOnPeerTyping, // v1.8.41: 상대 '입력 중' 신호 수신 점검용
        peerReact: rtOnPeerReact, // v1.8.29: 반응 즉시 수신 점검용
        sendRead: rtSendRead,   // v1.8.37: 읽음 즉시 송신 점검용
        peerRead: rtOnPeerRead, // v1.8.37: 읽음 즉시 수신 점검용
        announce: rtAnnounceRead, // v1.8.37: 붙을 때 읽은 위치 알림
        pendingPhoto: noteHasPendingPhoto,
        beat: rtHeartbeat,
        msg: rtOnMessage,
        raw: rtOnRaw,
        socket: function () { return rt.sock; },
        joinRef: function () { return rt.joinRef; },
        lastError: function () { return rt.lastError; },
        timing: function () {
          return { throttle: RT_TYPING_THROTTLE, idle: RT_TYPING_IDLE, show: RT_TYPING_SHOW, heartbeat: RT_HEARTBEAT_MS };
        },
        typing: {
          send: rtSendTyping,
          input: rtNoteInput,
          on: function () { return !!rt.typing.on; },
          pending: function () { return !!rt.typing.timer; }
        },
        peer: {
          show: rtShowPeerTyping,
          hide: rtHidePeerTyping,
          on: function () { return !!rt.peer.on; },
          user: function () { return rt.peer.user; },
          showMs: function () { return rt.peer.timer ? RT_TYPING_SHOW : 0; },
          graceMs: function () { return RT_TYPING_OFF_GRACE; }, // v1.9.10: '입력 그침' 뒤 접기까지
          text: function () { var n = typingNodeNow(); return n ? n.textContent : ''; },
          who: function () {
            var n = typingNodeNow();
            var w = n && n.querySelector ? n.querySelector('.msg-who') : null;
            return w ? w.textContent : '';
          },
          dots: function () { var n = typingNodeNow(); return n && n.querySelectorAll ? n.querySelectorAll('.tdot').length : 0; },
          isLast: function () {
            var box = $id('noteList');
            var n = typingNodeNow();
            if (!box || !n || !box.childNodes || !box.childNodes.length) return false;
            return box.childNodes[box.childNodes.length - 1] === n;
          }
        }
      },
      /* v1.9.20: 상대가 앱을 볼 때 채팅 알림 미루기 점검용 */
      pushHold: {
        q: function () { return pushHold.q; }, tick: pushHoldTick, flush: pushHoldFlush,
        forceOnline: function (v) { pushHold.force = v; }, notify: notifyOthers, react: notifyReaction, peerRead: rtOnPeerRead,
        online: peerInApp // v1.9.35
      },
      /* v1.9.47: 알림 기록·다시 보내기 점검용 */
      pushLog: {
        sent: pushSentList, retry: pushRetryList, run: function () { return pushRetryRun(true); }, render: renderPushLog, lines: pushLogLines, copy: copyPushLog
      },
      /* v1.8.24: 접속 중 표시(Presence) 점검용 */
      presence: {
        on: function () { return !!rt.presence.on; },
        peerOnline: rtPeerOnline,
        state: function () { return rt.presence.map; },
        map: function () { return rt.presence.map; },
        track: rtTrackPresence,
        untrack: rtUntrackPresence,
        clear: rtPresenceClear,
        msg: function (payload) { return rtOnMessage(payload); },
        stateMsg: rtOnPresenceState,
        diffMsg: rtOnPresenceDiff,
        render: renderPresence,
        hidden: function () { var el = $id('notePresence'); return !el || !!el.hidden; },
        text: function () { var el = $id('notePresenceText'); return el ? el.textContent : ''; },
        dotCount: function () {
          var el = $id('notePresence');
          var dot = el && el.querySelector ? el.querySelector('.dot') : null;
          return dot ? 1 : 0;
        },
        /* v1.8.34: presence가 실어 보낸 상대 앱 버전 */
        version: rtPresenceVersion
      },
      /* v1.8.34: 설정 탭 · 버전 표시 점검용 */
      version: {
        app: function () { return APP_VERSION; },
        mine: function () { return APP_VERSION; },
        stamp: stampMyVersion,
        peer: function () { return peerVersionNow(); },
        stored: function (u) { return (board.versions || {})[u || OTHER[cfg.user]] || ''; },
        all: function () { return C.normVersions(board.versions); },
        render: renderSettingsVersions,
        myText: function () { var e = $id('myVersionValue'); return e ? e.textContent : ''; },
        peerText: function () { var e = $id('peerVersionValue'); return e ? e.textContent : ''; },
        peerLabel: function () { var e = $id('peerVersionLabel'); return e ? e.textContent : ''; },
        myLabel: function () { var e = $id('myVersionLabel'); return e ? e.textContent : ''; }
      },
      /* v1.8.34: 설정 탭 전환 점검용 */
      settings: {
        show: showSettings,
        close: closeSettings,
        tab: function () { var v = $id('view-settings'); return !!(v && v.classList.contains('active')); },
        btnActive: function () { var b = document.querySelector('[data-tab="settings"]'); return !!(b && b.classList.contains('active')); },
        btnSelected: function () { var b = document.querySelector('[data-tab="settings"]'); return b ? b.getAttribute('aria-selected') : null; }
      },
      /* v1.8.24: 고화질 사진 · Storage 업로드 점검용 */
      photo: {
        maxSide: PHOTO_MAX_SIDE,
        quality: PHOTO_QUALITY,
        target: PHOTO_TARGET,
        tries: function () { return PHOTO_TRIES.map(function (t) { return t.slice(); }); },
        maxLen: C.PHOTO_MAX_LEN,
        upload: uploadPhoto,
        uploads: uploadPhotos,
        remote: remotePhoto,
        uploadable: photoUploadable,
        isData: C.isDataPhoto,
        isUrl: C.isPhotoUrl,
        safe: C.safePhoto,
        entries: function () { return C.photoEntries(board); },
        uploadUrl: function () { return sbBase() + '/functions/v1/' + UPLOAD_FN; },
        maxUploadLen: UPLOAD_MAX_LEN,
        /* v1.8.28: 여러 장 동시 준비(createObjectURL) 점검용 */
        parallel: PHOTO_PARALLEL,
        prepareList: preparePhotoList,
        objectUrl: objectUrlOf
      },
      /* v1.8.24: 오프라인 전송 대기열 점검용 */
      outbox: {
        load: outboxLoad,
        save: outboxSave,
        add: outboxAdd,
        drop: outboxDrop,
        queue: outboxQueue,
        flush: flushOutbox,
        schedule: outboxSchedule,
        push: pushNoteNow,
        items: function () { return outbox.items.map(function (e) { return { id: e.id, room: e.room, at: e.at }; }); },
        ids: function () { return outbox.items.map(function (e) { return e.id; }); },
        count: outboxCount,
        has: outboxHas,
        busy: function () { return !!outbox.busy; },
        sending: function () { return outbox.sending; },
        lastErr: function () { return outbox.lastErr; },
        timer: function () { return !!outbox.timer; },
        storageKey: LS_OUTBOX,
        /* v1.8.40: 말풍선 상태 아이콘의 상태(pending·sent·read)·안내 문구 */
        status: function (id) {
          var n = noteNode(id);
          var el = n && n.querySelector ? n.querySelector('.msg-status') : null;
          return el ? String(el.getAttribute('data-state') || '') : '';
        },
        label: function (id) {
          var n = noteNode(id);
          var el = n && n.querySelector ? n.querySelector('.msg-status') : null;
          return el ? String(el.getAttribute('aria-label') || '') : '';
        }
      },
      /* v1.8.24: 쪽지 검색·사진 모아보기 점검용 */
      gallery: {
        open: openGallery,
        close: closeGallery,
        isOpen: galleryOpen,
        render: renderGallery,
        entries: function () { return C.photoEntries(board); },
        count: function () { var el = $id('galleryCount'); return el ? el.textContent : ''; },
        items: function () {
          var grid = $id('galleryGrid');
          if (!grid) return 0;
          return grid.querySelectorAll('.g-item').length;
        },
        dateLabels: function () {
          var grid = $id('galleryGrid');
          if (!grid) return [];
          return grid.querySelectorAll('.g-date').map(function (n) { return n.textContent; });
        },
        emptyShown: function () { var el = $id('galleryEmpty'); return !!(el && !el.hidden); },
        sheetOpen: function () { var s = $id('gallerySheet'); return !!(s && s.classList.contains('open')); }
      },
      search: {
        open: openNoteSearch,
        close: closeNoteSearch,
        set: setNoteQuery,
        isOpen: noteSearchOpen,
        query: function () { return ui.noteQuery; },
        resultCount: function () { return C.searchNotes(visible(board.notes), ui.noteQuery).length; },
        countText: function () { var el = $id('noteSearchCount'); return el ? el.textContent : ''; },
        barShown: function () { var el = $id('noteSearchBar'); return !!(el && !el.hidden); },
        inputValue: function () { var el = $id('noteSearchInput'); return el ? el.value : ''; },
        listIds: function () {
          var box = $id('noteList');
          if (!box) return [];
          return box.querySelectorAll('.msg[data-note-id]').map(function (n) { return n.getAttribute('data-note-id'); });
        }
      },
      /* 카카오맵: 테스트·점검용 */
      place: {
        status: function () { return mapState.status; },
        selected: function () { return mapState.place; },
        results: function () { return mapState.results; },
        search: searchPlaces,
        searchFor: function (t) { searchPlaces(t); },
        select: selectPlace,
        selectFor: function (t, raw) { selectPlace(t, raw); },
        clear: clearSelectedPlace,
        setQuery: function (q) {
          var el = $id('planPlaceQuery');
          if (el) el.value = String(q === null || q === undefined ? '' : q);
          return el ? el.value : '';
        },
        openMap: openPlanMap,
        toggleMap: togglePlanMap,
        mapOpen: function () { var w = $id('planMapWrap'); return !!(w && !w.hidden); },
        infoHtml: function () { return mapState.infoHtml; },
        selectedMarker: function () { return mapState.selected; },
        closeMap: closePlanMap,
        selectMarker: selectMapMarker,
        cards: function () { var b = $id('planMapCard'); return b ? Array.prototype.map.call(b.querySelectorAll('[data-map-card]'), function (c) { return c.getAttribute('data-map-card'); }) : []; },
        markers: function () {
          return mapState.markers.map(function (m) {
            return { id: m.id, title: m.title, name: m.place.name, address: m.place.address, done: m.done };
          });
        },
        sdkUrl: function () { return KAKAO_SDK_URL; }
      }
    }
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

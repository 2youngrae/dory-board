/* ==========================================================================
   도리 보드 (couple-board) — core.js
   DOM을 전혀 쓰지 않는 순수 로직: 날짜/D-Day 계산, 데이터 정규화, 병합,
   공유 링크 인코딩, 샘플 데이터. 브라우저와 테스트(quickjs) 양쪽에서 동작.
   ========================================================================== */
(function (root) {
  'use strict';

  var APP_ID = 'couple-board';
  var DATA_VERSION = 1;
  var USERS = ['모고도리', '도리'];
  var BOTH = '둘 다'; // v1.8.89: 두 사람이 각자 완료해야 끝나는 할 일
  var OWNERS = ['아무나', '모고도리', '도리', BOTH];
  var DAY = 86400000;
  var TOMBSTONE_DAYS = 30;

  /* ---------- 기본 유틸 ---------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function str(v, max) {
    var s = (v === null || v === undefined) ? '' : String(v);
    s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    s = s.replace(/\s+\n/g, '\n').replace(/[ \t]{2,}/g, ' ');
    if (max && s.length > max) s = s.slice(0, max);
    return s;
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }

  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function todayKey(now) {
    var d = now ? new Date(now) : new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function parseDateKey(key) {
    if (typeof key !== 'string') return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key.trim());
    if (!m) return null;
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var probe = new Date(Date.UTC(y, mo - 1, d));
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
    return { y: y, m: mo, d: d };
  }

  function keyOf(p) { return p.y + '-' + pad2(p.m) + '-' + pad2(p.d); }

  function addDaysKey(key, days) {
    var p = parseDateKey(key);
    if (!p) return '';
    var t = new Date(Date.UTC(p.y, p.m - 1, p.d) + days * DAY);
    return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate());
  }

  /* 연도별 실제 발생일(2월 29일은 평년이면 3월 1일로) */
  function occurrenceKey(year, m, d) {
    if (m === 2 && d === 29 && !isLeap(year)) return year + '-03-01';
    return year + '-' + pad2(m) + '-' + pad2(d);
  }

  /* ---------- 음력 → 양력 (v1.8.43) ----------
     기념일을 음력으로 등록하면 매년 그해 양력 날짜로 바꿔 D-day·배지·알림에 쓴다.
     외부 라이브러리·네트워크 없이 브라우저·quickjs에서 똑같이 도는 순수 계산이다.
     LUNAR_INFO[year-1900] 은 그 음력해를 32비트 하나로 적은 값이다.
       - 아래 4비트           : 윤달 번호(0이면 그 해에 윤달 없음)
       - 0x10000 비트         : 윤달이 30일이면 1 (29일이면 0)
       - 0x8000 ~ 0x0010 비트 : 1~12월이 각각 30일이면 1 (29일이면 0)
     기준점: 1900-01-31 = 음력 1900년 1월 1일. 표는 1900~2100년(201개)을 덮는다. */
  var LUNAR_FIRST_YEAR = 1900;
  var LUNAR_LAST_YEAR = 2100;
  var LUNAR_BASE_UTC = Date.UTC(1900, 0, 31);
  var LUNAR_INFO = [
    0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
    0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
    0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
    0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
    0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
    0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0,
    0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
    0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b5a0, 0x195a6,
    0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
    0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x05ac0, 0x0ab60, 0x096d5, 0x092e0,
    0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
    0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
    0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
    0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
    0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
    0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0,
    0x092e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
    0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
    0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
    0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
    0x0d520
  ];

  /* 그 해 음력 값(표 범위 밖이면 0) */
  function lunarInfoOf(year) {
    var y = Math.floor(Number(year));
    if (!isFinite(y) || y < LUNAR_FIRST_YEAR || y > LUNAR_LAST_YEAR) return 0;
    return LUNAR_INFO[y - LUNAR_FIRST_YEAR] || 0;
  }

  /* 그 해 윤달 번호(1~12), 윤달이 없으면 0 */
  function lunarLeapMonth(year) {
    return lunarInfoOf(year) & 0xf;
  }

  /* 음력 한 달의 날수(29 또는 30). 읽을 수 없으면 0 */
  function lunarMonthDays(year, month, isLeap) {
    var info = lunarInfoOf(year);
    var m = Math.floor(Number(month));
    if (!info || !isFinite(m) || m < 1 || m > 12) return 0;
    if (isLeap) return (info & 0x10000) ? 30 : 29;
    return (info & (0x10000 >> m)) ? 30 : 29;
  }

  /* 음력 한 해의 날수(354~385) */
  function lunarYearDays(year) {
    var info = lunarInfoOf(year);
    if (!info) return 0;
    var n = 0, leap = info & 0xf;
    for (var m = 1; m <= 12; m++) {
      n += (info & (0x10000 >> m)) ? 30 : 29;
      if (m === leap) n += (info & 0x10000) ? 30 : 29;
    }
    return n;
  }

  /* 음력 날짜 → 양력 날짜('YYYY-MM-DD'). 읽을 수 없으면 ''
     - isLeap: 그 해에 그 번호의 윤달이 있으면 윤달로 보고, 없으면 평달로 본다(안전 폴백).
     - 그 달에 없는 날(29일까지인 달의 30일)은 ''를 돌려준다(부르는 쪽이 말일 보정). */
  function lunarToSolar(year, month, day, isLeap) {
    var y = Math.floor(Number(year)), m = Math.floor(Number(month)), d = Math.floor(Number(day));
    if (!isFinite(y) || !isFinite(m) || !isFinite(d)) return '';
    if (y < LUNAR_FIRST_YEAR || y > LUNAR_LAST_YEAR) return '';
    if (m < 1 || m > 12) return '';
    var leapMonth = lunarLeapMonth(y);
    var lp = !!isLeap && leapMonth === m;
    var dim = lunarMonthDays(y, m, lp);
    if (d < 1 || d > dim) return '';
    var offset = 0;
    for (var yy = LUNAR_FIRST_YEAR; yy < y; yy++) offset += lunarYearDays(yy);
    for (var mm = 1; mm < m; mm++) {
      offset += lunarMonthDays(y, mm, false);
      if (mm === leapMonth) offset += lunarMonthDays(y, mm, true);
    }
    if (lp) offset += lunarMonthDays(y, m, false);  // 윤달은 같은 번호의 평달 다음에 온다
    offset += d - 1;
    var t = new Date(LUNAR_BASE_UTC + offset * DAY);
    return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate());
  }

  /* 기념일(item: {date, lunar, leap})이 그 해에 돌아오는 양력 날짜.
     - 양력: 2월 29일은 평년이면 3월 1일(예전과 같다).
     - 음력: 그 달에 그 날이 없으면(29일까지인 달의 30일) 그 달 말일로 보정해
       해마다 빠짐없이 챙길 수 있게 한다. */
  function anniversaryOccurrence(item, year) {
    var p = parseDateKey(item && item.date);
    if (!p) return '';
    if (!item.lunar) return occurrenceKey(year, p.m, p.d);
    var leap = !!item.leap;
    var k = lunarToSolar(year, p.m, p.d, leap);
    if (k) return k;
    var dim = lunarMonthDays(year, p.m, leap && lunarLeapMonth(year) === p.m);
    if (dim && p.d > dim) return lunarToSolar(year, p.m, dim, leap);
    return '';
  }

  /* 오늘 이후로 돌아오는 다음 양력 날짜: { key, year, isNextYear } (없으면 null)
     - 매년 반복: 오늘 연도부터 3년 안에서 찾는다(올해 양력 날짜가 이미 지났으면 내년).
     - 반복 아님: 원년(날짜의 연도) 기준 양력으로 한 번만. */
  function nextAnniversaryOccurrence(item, todayStr) {
    var p = parseDateKey(item && item.date);
    var t = parseDateKey(todayStr || todayKey());
    if (!p || !t) return null;
    if (!item.yearly) {
      var once = anniversaryOccurrence(item, p.y);
      return once ? { key: once, year: p.y, isNextYear: false } : null;
    }
    var today = keyOf(t);
    for (var i = 0; i < 3; i++) {
      var y = t.y + i;
      var k = anniversaryOccurrence(item, y);
      if (!k) continue;
      if (i === 0 && k < today) continue;   // 올해 음력 기념일은 이미 지났다 → 내년
      return { key: k, year: y, isNextYear: i > 0 };
    }
    return null;
  }

  /* 음력 날짜를 화면 글자로: 8.15 (윤달이면 '윤8.15') */
  function lunarLabel(dateKey, leap) {
    var p = parseDateKey(dateKey);
    if (!p) return '';
    return (leap ? '윤' : '') + p.m + '.' + p.d;
  }

  /* 음력 날짜 미리보기(기념일 추가·수정 화면).
     반환: { lunar: '8.15', solar: '2026-09-25', year: 2026, offset: 0, days: 70 } 또는 null
     - offset 0 = 올해, 1 = 내년 (매년 반복일 때). 반복 아님은 고른 날짜의 해 기준. */
  function lunarPreview(dateKey, yearly, leap, todayStr) {
    var p = parseDateKey(dateKey);
    var t = parseDateKey(todayStr || todayKey());
    if (!p || !t) return null;
    var item = { date: dateKey, lunar: true, leap: !!leap, yearly: !!yearly };
    var next = nextAnniversaryOccurrence(item, keyOf(t));
    if (!next) return null;
    var q = parseDateKey(next.key);
    var days = Math.round((Date.UTC(q.y, q.m - 1, q.d) - Date.UTC(t.y, t.m - 1, t.d)) / DAY);
    return {
      lunar: lunarLabel(dateKey, leap),
      solar: next.key,
      year: next.year,
      offset: next.year - t.y,
      days: days
    };
  }

  /* ---------- D-Day ---------- */
  /* 반환: { days, label, targetKey, targetYear, isNextYear }
     days > 0  : D-12
     days === 0: D-DAY
     days < 0  : D+100 (지난 한 번짜리 일정) */
  /* lunar·leap(선택): 음력 기념일이면 그 해 양력 날짜로 바꿔 계산한다(v1.8.43). */
  function computeDday(dateKey, yearly, todayStr, lunar, leap) {
    var p = parseDateKey(dateKey);
    var t = parseDateKey(todayStr || todayKey());
    if (!p || !t) return null;

    var todayUtc = Date.UTC(t.y, t.m - 1, t.d);
    var next = nextAnniversaryOccurrence(
      { date: dateKey, yearly: !!yearly, lunar: !!lunar, leap: !!leap }, keyOf(t));
    if (!next) return null;
    var targetKey = next.key, targetYear = next.year, isNextYear = next.isNextYear;

    var tp = parseDateKey(targetKey);
    var targetUtc = Date.UTC(tp.y, tp.m - 1, tp.d);
    var days = Math.round((targetUtc - todayUtc) / DAY);

    var label;
    if (days === 0) label = 'D-DAY';
    else if (days > 0) label = 'D-' + days;
    else label = 'D+' + (-days);

    return {
      days: days,
      label: label,
      targetKey: targetKey,
      targetYear: targetYear,
      isNextYear: isNextYear
    };
  }

  /* 가까운 순: 다가오는 일정(days>=0) 오름차순 → 지난 일정은 최근 것부터 */
  function ddaySortKey(item, todayStr) {
    var r = computeDday(item && item.date, !!(item && item.yearly), todayStr,
      !!(item && item.lunar), !!(item && item.leap));
    if (!r) return Infinity;
    return r.days >= 0 ? r.days : 1000000 + (-r.days);
  }

  function sortAnniversaries(list, todayStr) {
    return (list || []).filter(function (x) { return !x.deleted; }).sort(function (a, b) {
      var ka = ddaySortKey(a, todayStr), kb = ddaySortKey(b, todayStr);
      if (ka !== kb) return ka - kb;
      return String(a.title || '').localeCompare(String(b.title || ''), 'ko');
    });
  }

  /* ---------- 보드 구조 ---------- */
  function emptyBoard() {
    return { shopping: [], plans: [], anniversaries: [], notes: [], versions: {} };
  }

  /* ---------- 역할별 앱 버전(v1.8.34) ----------
     설정 탭 맨 아래에 '내 버전 · 상대 버전'을 보여 주려고, 각 사람이 앱을 켤 때
     자기 역할의 버전만 board.versions 에 적어 둔다. 값은 'v1.8.34' 같은 짧은 문자열뿐이라
     Supabase JSONB·공유 링크·내보내기 어디에도 그대로 실려 예전 형식과 호환된다.
     - unknown 키·문자열 아닌 값·이상한 모양은 버린다(XSS·용량 걱정 없음).
     - boardFingerprint 와 mergeBoards 의 '바뀌었나' 판단에는 넣지 않는다(아래 설명). */
  var VERSION_RE = /^v?\d{1,3}(?:\.\d{1,3}){0,3}$/;
  function normVersion(v) {
    if (typeof v !== 'string') return '';
    var s = v.trim().slice(0, 20);
    return VERSION_RE.test(s) ? s : '';
  }
  function normVersions(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object') return out;
    USERS.forEach(function (u) {
      var s = normVersion(raw[u]);
      if (s) out[u] = s;
    });
    return out;
  }
  /* v1.8.34 > v1.8.33 처럼 자리별 숫자로 크기를 비교한다(비교용 점수). */
  function versionScore(v) {
    var s = normVersion(v).replace(/^v/i, '');
    if (!s) return -1;
    var parts = s.split('.');
    var n = 0;
    for (var i = 0; i < 3; i++) n = n * 1000 + (Number(parts[i]) || 0);
    return n;
  }
  /* 두 기기가 가진 역할별 버전을 합친다 — 역할마다 더 높은 버전을 남긴다(되돌아가지 않음). */
  function mergeVersions(a, b) {
    var A = normVersions(a), B = normVersions(b), out = {};
    USERS.forEach(function (u) {
      if (!A[u] && !B[u]) return;
      if (!A[u]) { out[u] = B[u]; return; }
      if (!B[u]) { out[u] = A[u]; return; }
      out[u] = versionScore(B[u]) > versionScore(A[u]) ? B[u] : A[u];
    });
    return out;
  }

  function normOwner(v) { return OWNERS.indexOf(v) >= 0 ? v : '아무나'; }

  /* 알림 받을 사람(예약 알림): 모두 | 모고도리 | 도리. 기본은 모두. */
  var REMIND_TO = ['모두', '모고도리', '도리'];
  function normRemindTo(v) { return REMIND_TO.indexOf(v) >= 0 ? v : '모두'; }

  /* 'YYYY-MM-DDTHH:mm[:ss]' · 'YYYY-MM-DD HH:mm[:ss]' 를 기기 지역 시각으로 직접 읽는다.
     - 이 형식(특히 초가 없는 datetime-local 값)은 ECMAScript 표준 날짜 형식이 아니라서
       Date.parse가 엔진마다 다르게(또는 실패로) 끝날 수 있다. 사파리에서 실패하면 알림이
       조용히 사라지므로 연·월·일·시·분을 직접 읽어 만든다.
     - 끝에 Z나 오프셋이 붙은 ISO 형식은 표준이므로 Date.parse에 맡긴다.
     - 읽지 못하거나 13월·32일처럼 Date가 넘겨 버리는 값이면 NaN. */
  var LOCAL_DT_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;
  function parseLocalDateTime(s) {
    var m = LOCAL_DT_RE.exec(String(s === null || s === undefined ? '' : s).trim());
    if (!m) return NaN;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]),
      Number(m[4]), Number(m[5]), Number(m[6] || 0), 0);
    var t = d.getTime();
    if (!isFinite(t)) return NaN;
    if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return NaN;
    return t;
  }

  /* 예약 알림 시각: 기기에서 고른 local 시각(date-time)을 절대 시각(UTC ISO)으로 담는다.
     - 해석할 수 없거나, 2000~2100년 밖이면 버린다(깨진 값이 서버까지 가지 않게).
     - 저장 형태는 항상 toISOString() 하나로 고정한다(두 폰·서버가 같은 순간을 본다). */
  function normRemindAt(v) {
    var s = (v === null || v === undefined) ? '' : String(v).trim();
    if (!s) return '';
    var t;
    if (LOCAL_DT_RE.test(s)) {
      // 모양은 맞는데 13월·32일처럼 값이 틀리면 엔진이 다음 해로 넘겨 버릴 수 있어
      // 직접 읽어 확인하고, 틀리면 그대로 버린다(Date.parse로 넘기지 않는다).
      t = parseLocalDateTime(s);
      if (!isFinite(t)) return '';
    } else {
      t = Date.parse(s);
      if (!isFinite(t)) return '';
    }
    if (t < Date.UTC(2000, 0, 1) || t > Date.UTC(2100, 0, 1)) return '';
    return new Date(t).toISOString();
  }
  function normUser(v) { return USERS.indexOf(v) >= 0 ? v : USERS[0]; }
  function safeLink(v) {
    var s = str(v, 500).trim();
    if (!s) return '';
    if (!/^https?:\/\/[^\s]+$/i.test(s)) return '';
    return s;
  }

  /* 사진은 두 가지 모양만 허용한다(v1.8.24).
     1) data URL — 앱이 줄인 사진(업로드가 안 될 때의 폴백·예전 저장본).
        - data:image/ 접두사가 아니면(예: javascript:, http:, svg) 모두 버린다.
        - 래스터(jpeg/png/webp)만: SVG는 스크립트를 품을 수 있어 제외.
        - 상한을 넘으면(동기화 JSON이 커짐) 버린다.
     2) Supabase Storage 공개 주소 — board-photos 버킷에 올린 고화질 사진.
        - https + *.supabase.co + /storage/v1/object/public/board-photos/<방해시>/<파일>만.
        - 다른 호스트·다른 버킷·경로 조작(../)은 통째로 버린다(이미지 태그 src로 쓰이므로).
     v1.8.24: 고화질 사진(최대 450KB)을 담을 수 있게 data URL 상한을 올렸다. */
  var PHOTO_MAX_LEN = 560000;
  var PHOTO_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  var PHOTO_URL_MAX_LEN = 600;
  var PHOTO_URL_RE = /^https:\/\/[a-z0-9][a-z0-9-]{2,62}\.supabase\.co\/storage\/v1\/object\/public\/board-photos\/[A-Za-z0-9_-]{1,40}\/[A-Za-z0-9_-]{1,80}\.(?:webp|jpe?g|png)$/i;

  function isDataPhoto(v) {
    var s = (v === null || v === undefined) ? '' : String(v);
    return !!s && s.indexOf('data:image/') === 0;
  }

  function isPhotoUrl(v) {
    var s = (v === null || v === undefined) ? '' : String(v);
    if (!s || s.length > PHOTO_URL_MAX_LEN) return false;
    return PHOTO_URL_RE.test(s);
  }

  function safePhoto(v) {
    var s = (v === null || v === undefined) ? '' : String(v);
    if (!s) return '';
    if (s.indexOf('data:image/') === 0) {
      if (s.length > PHOTO_MAX_LEN) return '';
      return PHOTO_RE.test(s) ? s : '';
    }
    return isPhotoUrl(s) ? s : '';
  }

  function normPhoto(raw) {
    var p = safePhoto(raw && raw.photo);
    return p || '';
  }

  /* 쪽지 사진은 여러 장(v1.8.13, 최대 6장)까지 붙일 수 있다.
     - 새 형식: photos 배열(각 장이 safePhoto 검사를 통과한 data URL)
     - 예전 형식: photo 한 장 → photos:[photo]로 읽는다(백업·공유 링크·예전 앱 호환)
     - 항목에는 늘 photo(첫 장)도 함께 남겨 예전 앱·푸시 미리보기가 그대로 동작한다. */
  var NOTE_PHOTOS_MAX = 6;

  function safePhotos(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length && out.length < NOTE_PHOTOS_MAX; i++) {
      var p = safePhoto(list[i]);
      if (p) out.push(p);
    }
    return out;
  }

  /* 쪽지 한 건의 사진 목록(항상 배열). 예전 photo 한 장짜리 쪽지도 한 원소로 돌려준다. */
  function notePhotos(item) {
    if (!item || typeof item !== 'object') return [];
    if (Array.isArray(item.photos)) return safePhotos(item.photos);
    var one = safePhoto(item.photo);
    return one ? [one] : [];
  }

  /* ---------- 실시간으로 받은 쪽지 검증 (v1.8.29) ----------
     상대가 WebSocket(broadcast)으로 바로 보낸 쪽지 한 건을 DB 왕복(syncNow)을 기다리지 않고
     화면에 붙이기 전에 거르는 관문. 정규화는 normalizeBoard와 같은 normItem을 쓴다.
     - id: 40자 이하 문자열. normItem은 id가 비면 새로 만들므로, 정규화 뒤에도 같은 id여야 한다.
     - createdAt·updatedAt: 0보다 큰 유한한 수(서버에 저장된 그 항목인지 확인하는 값).
     - 글도 사진도 없고 지운 표시도 아니면 버린다(빈 쪽지).
     통과하면 정규화된 쪽지 한 건, 아니면 null. */
  function safeNote(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var id = str(raw.id, 40).trim();
    var created = num(raw.createdAt), updated = num(raw.updatedAt);
    if (!id || !isFinite(created) || created <= 0 || !isFinite(updated) || updated <= 0) return null;
    var it = normItem('notes', raw);
    if (!it || it.id !== id) return null;
    var keep = !!it.text || !!it.deleted || notePhotos(it).length > 0;
    if (!keep) return null;
    return it;
  }

  /* ---------- 쪽지 반응 (v1.8.19) ----------
     쪽지 한 건에 '사용자별 반응'을 하나씩 담는다:
       reactions = { '모고도리': { e: '❤️', t: 1699999999999 }, '도리': { e: '😂', t: ... } }
     - 허용 이모지는 REACTIONS 다섯 개뿐이다(그 밖의 값·긴 문자열은 버린다).
     - 반응을 취소하면 e를 빈 값으로 두고 시각(t)만 남긴다. 그래야 오래된 기기가
       취소 전 상태로 들어와도 병합에서 반응이 되살아나지 않는다.
     - 예전 저장본·백업에는 이 키가 없으므로 없으면 {} (하위 호환).
     - 사용자별로 t를 두는 이유: 두 기기가 동시에 서로 다른 반응을 달았을 때
       항목 전체를 최신 하나로 고르는 규칙(updatedAt)만 쓰면 한쪽 반응이 사라진다.
       mergeBoards는 이 t로 사용자별 값을 따로 골라 둘 다 남긴다. */
  var REACTIONS = ['❤️', '👍', '😂', '😮', '😢'];
  var MAX_T = 9007199254740991; // 2^53-1 (Number로 정확히 다루는 최대 정수)

  function normReactions(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    USERS.forEach(function (u) {
      var v = raw[u];
      if (v === null || v === undefined) return;
      var e = '', t = 0;
      if (typeof v === 'string') e = v;
      else if (typeof v === 'object') { e = str(v.e, 8).trim(); t = Math.floor(num(v.t)); }
      // 모르는 이모지는 반응이 아니다 — 반응 자체를 버리고 취소 기록도 만들지 않는다.
      // (e가 빈 값인 것은 '취소'라는 뜻이므로 그대로 둔다)
      if (e && REACTIONS.indexOf(e) < 0) return;
      if (!isFinite(t) || t < 0 || t > MAX_T) t = 0;
      if (!e && !t) return;
      out[u] = { e: e, t: t };
    });
    return out;
  }

  /* 반응 맵에 값이 하나라도 있는지(취소 기록 포함) */
  function hasReactions(map) {
    var m = normReactions(map);
    for (var k in m) { if (Object.prototype.hasOwnProperty.call(m, k)) return true; }
    return false;
  }

  /* 두 기기의 반응을 사용자별로 합친다. 같은 사용자의 값이 다르면 늦은 쪽(t)이 이기고,
     시각까지 같으면 취소('')를 우선해 반응이 되살아나지 않게 한다. */
  function mergeReactions(a, b) {
    var A = normReactions(a), B = normReactions(b), out = {};
    USERS.forEach(function (u) {
      var x = A[u], y = B[u];
      if (!x) { if (y) out[u] = y; return; }
      if (!y) { out[u] = x; return; }
      if (y.t > x.t) out[u] = y;
      else if (x.t > y.t) out[u] = x;
      else out[u] = (!y.e ? y : x);
    });
    return out;
  }

  /* ---------- '둘 다' 할 일의 사람별 완료 (v1.8.89) ----------
     doneBy = { 모고도리: { d: true, t: 완료 시각 }, 도리: { d: false, t: 취소 시각 } }
     - d: 그 사람이 끝냈는지, t: 마지막으로 바꾼 시각(ms). 취소도 기록으로 남겨 되살아나지 않게 한다.
     - 두 사람이 모두 d면 항목 전체가 완료(done)다. */
  function normDoneBy(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    USERS.forEach(function (u) {
      var v = raw[u];
      if (!v || typeof v !== 'object') return;
      var t = Math.floor(num(v.t));
      if (!isFinite(t) || t <= 0 || t > MAX_T) return;
      out[u] = { d: v.d === true, t: t };
    });
    return out;
  }
  function hasDoneBy(map) {
    for (var k in (map || {})) { if (Object.prototype.hasOwnProperty.call(map, k)) return true; }
    return false;
  }
  /* 사람별로 늦게 바꾼 쪽이 이긴다. 시각까지 같으면 '취소'를 우선한다(완료가 되살아나지 않게). */
  function mergeDoneBy(a, b) {
    var A = normDoneBy(a), B = normDoneBy(b), out = {};
    USERS.forEach(function (u) {
      var x = A[u], y = B[u];
      if (!x) { if (y) out[u] = y; return; }
      if (!y) { out[u] = x; return; }
      if (y.t > x.t) out[u] = y;
      else if (x.t > y.t) out[u] = x;
      else out[u] = (!y.d ? y : x);
    });
    return out;
  }
  /* 사람별 기록이 있으면 '두 사람 모두 끝냈는지'로 전체 완료를 정한다. 기록이 없으면 받은 값 그대로. */
  function bothDone(doneBy, fallback) {
    var m = normDoneBy(doneBy);
    if (!hasDoneBy(m)) return !!fallback;
    return USERS.every(function (u) { return !!(m[u] && m[u].d); });
  }
  /* 이 사람 기준으로 끝난 할 일인지: 전체 완료이거나, '둘 다' 할 일에서 이 사람이 끝냈으면 true */
  function doneFor(it, user) {
    if (!it) return false;
    if (it.done) return true;
    if (it.owner !== BOTH) return false;
    var m = normDoneBy(it.doneBy)[normUser(user)];
    return !!(m && m.d);
  }
  /* '둘 다' 할 일에서 사람별 완료 상태(화면 표시용): [{ user, d, t }] — 두 사람 순서 고정 */
  function bothProgress(it) {
    if (!it || it.owner !== BOTH) return [];
    var m = normDoneBy(it.doneBy);
    var legacy = !!it.done && !hasDoneBy(m); // 사람별 기록 없이 완료된 예전 항목
    return USERS.map(function (u) {
      var e = m[u];
      if (e) return { user: u, d: e.d, t: e.d ? e.t : 0 };
      return { user: u, d: legacy, t: legacy ? num(it.updatedAt) : 0 };
    });
  }
  /* '둘 다' 할 일에서 이 사람의 완료를 뒤집은 새 doneBy와 전체 완료값. 예전(기록 없는) 완료는 먼저 사람별로 풀어 적는다. */
  function toggleDoneBy(it, user, now) {
    var me = normUser(user);
    var t = num(now) || Date.now();
    var m = normDoneBy(it && it.doneBy);
    bothProgress(it).forEach(function (p) {
      if (!m[p.user] && p.d) m[p.user] = { d: true, t: Math.min(p.t || t, t) };
    });
    var mine = !!(m[me] && m[me].d);
    m[me] = { d: !mine, t: t };
    return { doneBy: m, done: bothDone(m, false), mine: !mine };
  }

  /* ---------- 쪽지 검색 (v1.8.24) ----------
     쪽지 탭의 검색창이 쓰는 순수 함수. 지워진 쪽지는 빼고, 글자·작성자·답장 인용문에서
     찾는다(대소문자 무시, 앞뒤 공백 무시). 검색어가 비면 전체를 그대로 돌려준다.
     순서는 들어온 그대로라 화면이 정한 시간순이 유지된다. */
  function searchNotes(list, query) {
    var q = str(query, 80).trim().toLowerCase();
    var arr = (list || []).filter(function (x) { return x && !x.deleted; });
    if (!q) return arr;
    return arr.filter(function (it) {
      var rp = normReplyTo(it.replyTo);
      var hay = [it.text, it.author, rp ? rp.text : ''].join('\n').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  /* ---------- 사진 모아보기 (v1.8.24) ----------
     보드 전체(쪽지·할 일·데이트)에 붙은 사진을 최신순 한 목록으로 모은다.
       [{ src, at, from, id, index, label }]
     - from: 'notes' | 'shopping' | 'plans'  (화면은 출처를 표시하지 않아도 된다)
     - at  : 만든 시각(ms). 같은 시각이면 id→index 순으로 안정되게 정렬한다.
     - index: 그 항목 안에서 사진 순번(라이트박스가 넘길 목록과 같은 순서).
     지운 항목의 사진은 넣지 않는다. */
  var PHOTO_FROM_LABEL = { notes: '채팅', shopping: '할 일', plans: '데이트' };
  function photoEntries(rawBoard) {
    var b = normalizeBoard(rawBoard);
    var out = [];
    function push(sec, item, src, index) {
      var s = safePhoto(src);
      if (!s) return;
      out.push({
        src: s, at: num(item.createdAt), from: sec, id: String(item.id || ''), index: index,
        label: (PHOTO_FROM_LABEL[sec] || '사진')
      });
    }
    (b.notes || []).forEach(function (it) {
      notePhotos(it).forEach(function (src, i) { push('notes', it, src, i); });
    });
    ['shopping', 'plans'].forEach(function (sec) {
      (b[sec] || []).forEach(function (it) { if (it.photo) push(sec, it, it.photo, 0); });
    });
    out.sort(function (a, b2) {
      if (b2.at !== a.at) return b2.at - a.at;
      if (a.id !== b2.id) return a.id < b2.id ? -1 : 1;
      return a.index - b2.index;
    });
    return out;
  }

  /* 이 사용자의 반응 이모지(없거나 취소했으면 '') */
  function reactionOf(item, user) {
    if (!item || typeof item !== 'object') return '';
    var m = normReactions(item.reactions);
    var r = m[normUser(user)];
    return r ? r.e : '';
  }

  /* 화면용 칩 목록 [{ e, n, mine }] — 이모지 순서는 REACTIONS 순서대로 */
  function reactionSummary(item, user) {
    var m = normReactions(item && item.reactions);
    var me = m[normUser(user)];
    var counts = {};
    USERS.forEach(function (u) {
      if (!m[u] || !m[u].e) return;
      counts[m[u].e] = (counts[m[u].e] || 0) + 1;
    });
    var out = [];
    REACTIONS.forEach(function (e) {
      if (!counts[e]) return;
      out.push({ e: e, n: counts[e], mine: !!me && me.e === e });
    });
    return out;
  }

  /* 반응을 달거나(같은 이모지를 다시 누르면) 취소한 새 반응 맵을 돌려준다.
     다른 사용자의 값은 그대로 두고 내 것만 바꾼다(그대로 updateItem의 patch로 넘긴다). */
  function nextReactions(rawReactions, user, emoji, now) {
    var m = normReactions(rawReactions), out = {}, u = normUser(user);
    USERS.forEach(function (k) { if (m[k]) out[k] = { e: m[k].e, t: m[k].t }; });
    var e = REACTIONS.indexOf(emoji) >= 0 ? emoji : '';
    var cur = m[u] ? m[u].e : '';
    var t = Math.floor(num(now) || Date.now());
    out[u] = { e: (e && cur === e) ? '' : e, t: t };
    return out;
  }

  /* ---------- 쪽지 답장(인용) (v1.8.19) ----------
     답장 쪽지에는 원본의 '그때 모습'을 작게 담아 둔다(replyTo).
       { id, author, text, photoCount }
     - 원본이 나중에 지워져도 말풍선 위 인용 블록에 맥락이 남는다.
     - 사진 자체는 담지 않는다(같은 사진이 두 쪽지에 중복 저장되어 동기화 용량이 두 배가 되므로).
     - 예전 저장본에는 이 키가 없으므로 없으면 키 자체를 두지 않는다(하위 호환). */
  function normReplyTo(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var id = str(raw.id, 40).trim();
    if (!id) return null;
    var text = str(raw.text, 120).replace(/\s+/g, ' ').trim();
    var n = Math.floor(num(raw.photoCount));
    if (!isFinite(n) || n < 0) n = 0;
    if (n > NOTE_PHOTOS_MAX) n = NOTE_PHOTOS_MAX;
    if (!text && !n) return null;
    return { id: id, author: normUser(raw.author), text: text, photoCount: n };
  }

  /* 쪽지 한 건에서 답장 인용 스냅샷을 만든다(사진은 장수만). */
  function replySnapshot(item) {
    if (!item || typeof item !== 'object') return null;
    return normReplyTo({
      id: item.id,
      author: item.author,
      text: item.text,
      photoCount: notePhotos(item).length
    });
  }

  /* 카카오맵 장소(선택): 데이트 항목에만 붙는다.
     저장되는 모양은 { name, address, lat, lng, url } 하나로 고정한다.
     - lat/lng는 유한한 숫자이고 위도 ±90·경도 ±180 안이어야 한다(아니면 장소 전체를 버린다).
     - url은 http/https만(지도 링크 정책과 같다).
     - 이름이 비면 주소로 대신하고, 둘 다 비면 버린다. */
  function coord(v, lo, hi) {
    var n = Number(v);
    if (!isFinite(n) || n < lo || n > hi) return null;
    return Math.round(n * 1000000) / 1000000;
  }

  function normPlace(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var name = str(raw.name, 80).trim();
    var address = str(raw.address, 160).trim();
    var lat = coord(raw.lat, -90, 90);
    var lng = coord(raw.lng, -180, 180);
    if (lat === null || lng === null) return null;
    if (!name && !address) return null;
    return {
      name: name || address,
      address: address,
      lat: lat,
      lng: lng,
      url: safeLink(raw.url)
    };
  }

  /* 장소에서 바로 열 수 있는 지도 주소: 카카오가 준 place_url이 있으면 그것,
     없으면 카카오맵 링크 형식(이름,위도,경도)으로 만든다. */
  function placeLink(raw) {
    var p = normPlace(raw);
    if (!p) return '';
    if (p.url) return p.url;
    return 'https://map.kakao.com/link/map/' + encodeURIComponent(p.name) + ',' + p.lat + ',' + p.lng;
  }

  /* ---------- v1.8.94: 채팅 '내 위치 보내기' ----------
     쪽지 한 건에 loc = { lat, lng, name, addr, acc } 를 담는다.
       name: '성수동2가 근처'처럼 짧은 이름, addr: 도로명(없으면 지번) 주소, acc: 정확도(m, 선택)
     글(text)에는 같은 내용을 글자 + 카카오맵 링크로 넣어 둔다 → 예전 앱은 링크 달린 글로 보인다. */
  function normNoteLoc(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var lat = coord(raw.lat, -90, 90), lng = coord(raw.lng, -180, 180);
    if (lat === null || lng === null) return null;
    var out = { lat: lat, lng: lng, name: str(raw.name, 40).trim() || '보낸 위치', addr: str(raw.addr, 120).trim() };
    var acc = Number(raw.acc);
    if (isFinite(acc) && acc > 0) out.acc = Math.min(100000, Math.round(acc));
    if (!out.addr) delete out.addr;
    return out;
  }
  function locMapLink(loc) {
    var l = normNoteLoc(loc);
    if (!l) return '';
    return 'https://map.kakao.com/link/map/' + encodeURIComponent(l.name.slice(0, 16)) + ',' + l.lat + ',' + l.lng;
  }
  function locRouteLink(loc) {
    var l = normNoteLoc(loc);
    if (!l) return '';
    return 'https://map.kakao.com/link/to/' + encodeURIComponent(l.name.slice(0, 16)) + ',' + l.lat + ',' + l.lng;
  }
  /* 예전 앱·검색·알림 미리보기용 글: '📍 성수동2가 근처\n서울 성동구 …\nhttps://map.kakao.com/link/map/…' (300자 안) */
  function locNoteText(loc) {
    var l = normNoteLoc(loc);
    if (!l) return '';
    var lines = ['📍 ' + l.name];
    if (l.addr && l.addr !== l.name) lines.push(l.addr);
    lines.push(locMapLink(l));
    return lines.join('\n').slice(0, 300);
  }
  /* 카카오 coord2Address 결과 → { name, addr }. 건물 이름이 있으면 그것, 없으면 '○○동 근처'. */
  function locNameFromAddress(res) {
    var r = Array.isArray(res) ? res[0] : res;
    if (!r || typeof r !== 'object') return null;
    var road = r.road_address || null, jibun = r.address || null;
    var addr = str((road && road.address_name) || (jibun && jibun.address_name), 120).trim();
    var bld = str(road && road.building_name, 30).trim();
    var dong = str((jibun && jibun.region_3depth_name) || (road && road.region_3depth_name), 20).trim();
    var name = bld ? bld + ' 근처' : (dong ? dong + ' 근처' : '');
    if (!name && !addr) return null;
    return { name: name || addr, addr: addr };
  }
  /* 두 점 사이 거리(m) — 하버사인 */
  function distanceM(a, b) {
    var la1 = Number(a && a.lat), lo1 = Number(a && a.lng), la2 = Number(b && b.lat), lo2 = Number(b && b.lng);
    if (![la1, lo1, la2, lo2].every(isFinite)) return null;
    var R = 6371000, rad = Math.PI / 180;
    var dLa = (la2 - la1) * rad, dLo = (lo2 - lo1) * rad;
    var x = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(la1 * rad) * Math.cos(la2 * rad) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  /* 120 → '약 120m', 1234 → '약 1.2km', 12345 → '약 12km', 50m 안 → '바로 근처' */
  function fmtDistance(m) {
    var d = Number(m);
    if (!isFinite(d) || d < 0) return '';
    if (d < 50) return '바로 근처';
    if (d < 1000) return '약 ' + (Math.round(d / 10) * 10) + 'm';
    if (d < 10000) return '약 ' + (Math.round(d / 100) / 10) + 'km';
    return '약 ' + Math.round(d / 1000) + 'km';
  }

  function normItem(sec, raw) {
    var now = Date.now();
    var it = {};
    it.id = str(raw.id, 40).trim() || newId();
    if (sec === 'shopping') {
      it.name = str(raw.name, 80).trim();
      it.owner = normOwner(raw.owner);
      it.memo = str(raw.memo, 120).trim();
      it.done = !!raw.done;
      // v1.8.89: '둘 다' 할 일은 사람별 완료(doneBy)를 담고, 두 사람이 모두 끝냈을 때만 done이다.
      if (it.owner === BOTH) {
        var db = normDoneBy(raw.doneBy);
        if (hasDoneBy(db)) {
          it.doneBy = db;
          it.done = bothDone(db, it.done);
        }
      }
      // v1.8.22: 반복(선택). 없으면 키를 만들지 않아 예전 저장본·백업과 모양이 같다.
      var rp = normRepeat(raw.repeat, todayKey(num(raw.createdAt) || undefined));
      if (rp) {
        it.repeat = rp;
        // 다음 회차를 이미 만든 항목 표시(점검·중복 방지 참고용). 반복이 없으면 함께 버린다.
        if (raw.repeatSpawned === true) it.repeatSpawned = true;
        // v1.8.86: 이 항목을 완료해서 만든 다음 회차의 id(완료를 취소하면 그 회차를 거둬들인다)
        var rc = str(raw.repeatChild, 40).trim();
        if (rc) it.repeatChild = rc;
      }
      // 예약 알림(선택): 시각이 있을 때만 담고, 받을 사람은 그때 함께 담는다.
      var ra = normRemindAt(raw.remindAt);
      if (ra) {
        it.remindAt = ra;
        it.remindTo = normRemindTo(raw.remindTo);
      }
    } else if (sec === 'plans') {
      it.title = str(raw.title, 80).trim();
      // 날짜는 항상 'YYYY-MM-DD'로 다시 적는다(앞뒤 공백·다른 표기가 들어오면
      // 문자열 비교로 하는 정렬·지난 날짜 판정이 어긋나기 때문)
      var when = parseDateKey(raw.when);
      it.when = when ? keyOf(when) : '';
      it.memo = str(raw.memo, 200).trim();
      it.link = safeLink(raw.link);
      var pl = normPlace(raw.place);
      if (pl) it.place = pl;
      it.done = !!raw.done;
    } else if (sec === 'anniversaries') {
      it.title = str(raw.title, 80).trim();
      var date = parseDateKey(raw.date);
      it.date = date ? keyOf(date) : '';
      it.yearly = !!raw.yearly;
      // v1.8.43: 음력 기념일(선택). 양력이면 키를 만들지 않아 예전 저장본·백업과 모양이 같다.
      //   date는 그대로 두고(음력일 때는 고른 음력 월·일) lunar·leap로 기준을 표시한다.
      if (raw.lunar === true) {
        it.lunar = true;
        if (raw.leap === true) it.leap = true;
      }
    } else {
      it.author = normUser(raw.author);
      it.text = str(raw.text, 300).trim();
      // v1.8.19: 반응·답장(인용). 없으면 키를 만들지 않아 예전 저장본과 모양이 같다.
      var rx = normReactions(raw.reactions);
      if (hasReactions(rx)) it.reactions = rx;
      var rp = normReplyTo(raw.replyTo);
      if (rp) it.replyTo = rp;
      // v1.8.94: 채팅으로 보낸 내 위치(한 번). 없으면 키를 만들지 않는다.
      var lc = normNoteLoc(raw.loc);
      if (lc) it.loc = lc;
    }
    // 사진(선택). 쪽지는 v1.8.13부터 여러 장(최대 6장)을 photos 배열로 담고,
    // 예전처럼 photo 한 장만 있는 쪽지·할 일·데이트도 그대로 읽는다.
    if (sec === 'notes') {
      var ps = notePhotos(raw);
      if (ps.length) {
        it.photo = ps[0];                 // 첫 장은 예전 앱·푸시 미리보기·공유 링크용
        if (ps.length > 1) it.photos = ps; // 여러 장이면 목록도 함께
      }
    } else if (sec === 'shopping' || sec === 'plans') {
      var ph = normPhoto(raw);
      if (ph) it.photo = ph;
    }
    it.createdAt = num(raw.createdAt) || now;
    it.updatedAt = num(raw.updatedAt) || it.createdAt;
    if (raw.deleted === true) it.deleted = true;
    // 지운 항목의 사진은 30일 삭제 기록에 남겨 두지 않는다(동기화 용량만 차지).
    if (it.deleted) { delete it.photo; delete it.photos; }
    return it;
  }

  /* ---------- 반복 할 일 (v1.8.22) ----------
     할 일(shopping)에 선택적 repeat 필드를 둔다. 반복을 끄면 키 자체가 없어서
     예전 저장본·백업·예전 앱과 모양이 같다(하위 호환).
       { freq: 'daily' }                 매일
       { freq: 'weekly', days: [0..6] }  매주, 요일 1개 이상 (0=일 … 6=토, 오름차순·중복 없음)
       { freq: 'monthly', day: 1..31 }   매달 그 날 (그 달에 그 날이 없으면 말일로 보정)
     반복 항목을 완료하면 같은 내용의 다음 회차를 새 미완료 항목으로 만든다.
     다음 회차 id는 '부모 id + 다음 날짜'에서 만든 고정값이라, 두 기기가 동시에
     완료하거나 체크를 풀었다 다시 해도 같은 항목 하나만 생긴다. */
  var REPEAT_FREQS = ['daily', 'weekly', 'monthly'];
  var DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];

  /* 요일 목록: 0~6 정수만, 중복 없이, 오름차순 */
  function normRepeatDays(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var d = Number(list[i]);
      if (!isFinite(d)) continue;
      d = Math.floor(d);
      if (d < 0 || d > 6) continue;
      if (out.indexOf(d) < 0) out.push(d);
    }
    out.sort(function (a, b) { return a - b; });
    return out;
  }

  /* 'YYYY-MM-DD'의 요일(0=일). 읽을 수 없으면 -1 */
  function weekdayOfKey(key) {
    var p = parseDateKey(key);
    if (!p) return -1;
    return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  }

  /* 반복 정규화. 잘못된 값은 null(반복 없음).
     - 매주에 요일이 하나도 없으면 refKey(만든 날, 없으면 오늘)의 요일로 시작한다.
     - 매달 날짜는 1~31 밖이면 버린다(0·32는 규칙이 될 수 없음). */
  function normRepeat(raw, refKey) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var freq = str(raw.freq, 12).trim();
    if (REPEAT_FREQS.indexOf(freq) < 0) return null;
    if (freq === 'daily') return { freq: 'daily' };
    if (freq === 'weekly') {
      var days = normRepeatDays(raw.days);
      if (!days.length) {
        var w = weekdayOfKey(refKey || todayKey());
        days = [w < 0 ? 0 : w];
      }
      return { freq: 'weekly', days: days };
    }
    var day = Math.floor(num(raw.day));
    if (!isFinite(day) || day < 1 || day > 31) return null;
    return { freq: 'monthly', day: day };
  }

  /* 카드 배지 글자: '매일' · '매주 수·토' · '매달 15일' (반복 없으면 '') */
  function formatRepeatLabel(raw) {
    var r = normRepeat(raw);
    if (!r) return '';
    if (r.freq === 'daily') return '매일';
    if (r.freq === 'monthly') return '매달 ' + r.day + '일';
    // 요일을 모두 골랐으면 매일과 같다.
    if (r.days.length >= 7) return '매일';
    return '매주 ' + r.days.map(function (d) { return DAY_NAMES[d]; }).join('·');
  }

  function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

  /* 매달 반복: 그 달에 날짜가 없으면(31일인데 30일까지 등) 말일로 보정 */
  function monthlyKey(y, m, day) {
    var dim = daysInMonth(y, m);
    var d = day > dim ? dim : day;
    return y + '-' + pad2(m) + '-' + pad2(d);
  }

  /* fromKey 다음 회차 날짜(항상 fromKey보다 뒤). 읽을 수 없으면 '' */
  function nextRepeatDate(raw, fromKey) {
    var r = normRepeat(raw);
    var p = parseDateKey(fromKey);
    if (!r || !p) return '';
    if (r.freq === 'daily') return addDaysKey(fromKey, 1);
    if (r.freq === 'weekly') {
      for (var i = 1; i <= 7; i++) {
        var k = addDaysKey(fromKey, i);
        if (r.days.indexOf(weekdayOfKey(k)) >= 0) return k;
      }
      return addDaysKey(fromKey, 7); // 요일이 모두 비어 있을 때(정규화로는 생기지 않음)
    }
    var thisMonth = monthlyKey(p.y, p.m, r.day);
    if (thisMonth > fromKey) return thisMonth;
    var ny = p.m === 12 ? p.y + 1 : p.y;
    var nm = p.m === 12 ? 1 : p.m + 1;
    return monthlyKey(ny, nm, r.day);
  }

  /* 예약 알림 이월: 다음 회차 날짜의 '같은 시·분'(기기 지역 시각)으로 옮긴다.
     옮긴 시각이 이미 지났으면 하루씩 미뤄 과거 알림이 되지 않게 한다. */
  function nextRepeatRemindAt(remindAt, nextKey, now) {
    var t0 = Date.parse(String(remindAt === null || remindAt === undefined ? '' : remindAt));
    var key = nextKey;
    if (!isFinite(t0) || !parseDateKey(key)) return '';
    var src = new Date(t0);
    var hh = src.getHours(), mm = src.getMinutes();
    var nowMs = num(now) || Date.now();
    var t = NaN;
    for (var i = 0; i < 400; i++) {
      var p = parseDateKey(key);
      if (!p) return '';
      t = new Date(p.y, p.m - 1, p.d, hh, mm, 0, 0).getTime();
      if (!isFinite(t)) return '';
      if (t > nowMs) return normRemindAt(new Date(t).toISOString());
      key = addDaysKey(key, 1);
    }
    return normRemindAt(new Date(t).toISOString());
  }

  /* v1.8.88: 반복 할 일에 알림을 처음 넣을 때 보여 줄 기본 날짜·시각(datetime-local 값, 기기 지역 시각).
     규칙에 맞는 가장 가까운 회차 — 오늘이 규칙에 맞고 그 시각이 아직 안 지났으면 오늘, 아니면 다음 회차.
     hhmm은 'HH:MM'(없으면 09:00). 반복이 없거나 읽을 수 없으면 ''. */
  function repeatRemindDefault(raw, hhmm, now) {
    var r = normRepeat(raw);
    if (!r) return '';
    var m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ''));
    var hh = m ? parseInt(m[1], 10) : 9, mm = m ? parseInt(m[2], 10) : 0;
    if (hh > 23 || mm > 59) { hh = 9; mm = 0; }
    var nowMs = num(now) || Date.now();
    var today = todayKey(nowMs);
    var p = parseDateKey(today);
    var fits = r.freq === 'daily'
      || (r.freq === 'weekly' && r.days.indexOf(weekdayOfKey(today)) >= 0)
      || (r.freq === 'monthly' && monthlyKey(p.y, p.m, r.day) === today);
    var key = (fits && new Date(p.y, p.m - 1, p.d, hh, mm, 0, 0).getTime() > nowMs)
      ? today : nextRepeatDate(r, today);
    if (!key) return '';
    return key + 'T' + pad2(hh) + ':' + pad2(mm);
  }

  function hash36(s) {
    var h = 5381, x = String(s);
    for (var i = 0; i < x.length; i++) h = ((h * 33) ^ x.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  /* 다음 회차 id: 같은 부모·같은 날짜면 언제나 같은 값(중복 생성 방지) */
  function repeatChildId(parentId, nextKey) {
    var seed = 'repeat|' + str(parentId, 40) + '|' + str(nextKey, 10);
    return 'r' + hash36(seed) + hash36(seed + '#');
  }

  /* v1.8.86: 같은 반복 묶음인지 — 이름과 반복 규칙이 같으면 같은 할 일의 회차로 본다.
     (다음 회차는 새 id를 받으므로 id로는 묶을 수 없다. 예전 버전이 만든 중복도 이 기준으로 찾는다) */
  function sameRepeatSeries(a, b) {
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    var ra = normRepeat(a.repeat), rb = normRepeat(b.repeat);
    if (!ra || !rb) return false;
    if (String(a.name || '').trim() !== String(b.name || '').trim()) return false;
    return JSON.stringify(ra) === JSON.stringify(rb);
  }

  /* 반복 할 일의 다음 회차 항목(정규화된 shopping 항목)을 만든다. 반복이 없으면 null.
     - 이름·담당자·메모·반복·사진은 그대로, 완료는 풀고 새 id·시각을 준다.
     - 예약 알림이 있었으면 다음 회차 날짜의 같은 시·분으로 옮기고 받을 사람도 함께 옮긴다. */
  function spawnNextRepeatTodo(rawItem, now) {
    if (!rawItem || typeof rawItem !== 'object') return null;
    var nowMs = num(now) || Date.now();
    var it = normItem('shopping', rawItem);
    if (!it.repeat) return null;
    var nextKey = nextRepeatDate(it.repeat, todayKey(nowMs));
    if (!nextKey) return null;
    var out = {
      id: repeatChildId(it.id, nextKey),
      name: it.name,
      owner: it.owner,
      memo: it.memo || '',
      repeat: it.repeat,
      done: false,
      createdAt: nowMs,
      updatedAt: nowMs
    };
    if (it.photo) out.photo = it.photo;
    if (it.remindAt) {
      var ra = nextRepeatRemindAt(it.remindAt, nextKey, nowMs);
      if (ra) {
        out.remindAt = ra;
        out.remindTo = it.remindTo || '모두';
      }
    }
    return normItem('shopping', out);
  }

  /* ---------- 쪽지 읽음 시각 (v1.8.12) ----------
     사용자별로 '쪽지를 마지막으로 읽은 시각'(ms)을 보드 데이터 안에 함께 둔다.
     같은 방을 쓰는 두 기기가 동기화하므로, 상대가 쪽지를 열어 읽으면 내가 보낸 쪽지의
     '1'(안 읽음) 표시가 다음 동기화에 사라진다.
     - 예전 저장본·백업에는 이 키가 없으므로 없으면 {}로 시작한다(하위 호환).
     - 두 기기 값이 다르면 항상 더 늦은 시각(Math.max)을 쓴다. 오래된 기기가
       새 읽음 시각을 덮어써 '1'이 되살아나는 일을 막는다. */
  function normChatRead(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object') return out;
    USERS.forEach(function (u) {
      var t = num(raw[u]);
      if (t > 0) out[u] = Math.floor(t);
    });
    return out;
  }

  function mergeChatRead(a, b) {
    var A = normChatRead(a), B = normChatRead(b), out = {};
    USERS.forEach(function (u) {
      var m = Math.max(A[u] || 0, B[u] || 0);
      if (m > 0) out[u] = m;
    });
    return out;
  }

  /* ---------- 채팅방 공지 (v1.8.73) ----------
     채팅 하나를 골라 채팅 맨 위에 고정해 둔다. 보드에는 그 채팅의 id와 그때 글(미리보기)만 담아,
     원본이 보관함으로 옮겨지거나 지워져도 공지 글은 남는다.
     내리면 { off: true, updatedAt }만 남겨 다른 폰의 예전 공지가 되살아나지 않게 한다.
     두 폰의 값은 updatedAt이 늦은 쪽을 남긴다. */
  var NOTICE_TEXT_MAX = 300;
  function normNotice(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var at = num(raw.updatedAt);
    if (!(at > 0)) return null;
    if (raw.off === true) return { off: true, updatedAt: at };
    var id = str(raw.id).slice(0, 80);
    // 줄바꿈은 살리고(펼치면 그대로 보이게) 가로 공백·빈 줄만 줄인다
    var text = str(raw.text).replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, NOTICE_TEXT_MAX);
    if (!id || !text) return null;
    var out = { id: id, text: text, updatedAt: at };
    if (raw.author) out.author = normUser(raw.author);
    if (raw.by) out.by = normUser(raw.by);
    var created = num(raw.createdAt);
    if (created > 0) out.createdAt = created;
    return out;
  }
  function mergeNotice(a, b) {
    var A = normNotice(a), B = normNotice(b);
    if (!A) return B;
    if (!B) return A;
    if (B.updatedAt > A.updatedAt) return B;
    if (A.updatedAt > B.updatedAt) return A;
    // 같은 시각이면 내림(off)을 우선하고, 그다음은 문자열 비교로 결정적으로
    if (!!A.off !== !!B.off) return A.off ? A : B;
    return JSON.stringify(A) >= JSON.stringify(B) ? A : B;
  }
  /* 지금 보여 줄 공지(내린 상태면 null) */
  function activeNotice(board) {
    var n = normNotice(board && board.notice);
    return (n && !n.off) ? n : null;
  }

  /* 이 사용자가 마지막으로 읽은 시각(없으면 0) */
  function chatReadAt(board, user) {
    var c = normChatRead(board && board.chatRead);
    return c[normUser(user)] || 0;
  }

  /* 읽음 시각을 앞으로만 옮긴다(뒤로 되돌리지 않는다) */
  function nextChatRead(rawChatRead, user, ts) {
    var out = normChatRead(rawChatRead);
    var u = normUser(user);
    var t = Math.floor(num(ts));
    if (t > (out[u] || 0)) out[u] = t;
    return out;
  }

  /* 지워지지 않은 쪽지 중 가장 늦은 작성 시각(쪽지가 없으면 0) */
  function latestNoteTs(list) {
    var latest = 0;
    (list || []).forEach(function (x) {
      if (!x || x.deleted) return;
      var t = num(x.createdAt);
      if (t > latest) latest = t;
    });
    return latest;
  }

  /* user의 읽음 시각보다 나중에 쓴 쪽지인지(= user가 아직 안 읽음) */
  function unreadBy(chatRead, user, ts) {
    var c = normChatRead(chatRead);
    return num(ts) > (c[normUser(user)] || 0);
  }

  /* 저장/가져오기/동기화 전에 항상 통과시키는 정규화 */
  function normalizeBoard(raw) {
    var out = emptyBoard();
    if (!raw || typeof raw !== 'object') { out.chatRead = {}; return out; }
    var sections = { shopping: 'name', plans: 'title', anniversaries: 'date', notes: 'text' };
    Object.keys(sections).forEach(function (sec) {
      var arr = Array.isArray(raw[sec]) ? raw[sec] : [];
      var seen = {};
      var list = [];
      for (var i = 0; i < arr.length; i++) {
        var it = arr[i];
        if (!it || typeof it !== 'object') continue;
        var n = normItem(sec, it);
        if (!n.id || seen[n.id]) n.id = newId();
        seen[n.id] = true;
        // 필수 값이 비어 있는 항목은 버린다(삭제 표시는 유지)
        // v1.8.14: 쪽지는 글이 비어 있어도 사진이 있으면 살린다(사진만 보낸 쪽지).
        var must = sections[sec];
        var keep = !!n[must] || !!n.deleted;
        if (!keep && sec === 'notes') keep = !!(n.photo || (n.photos && n.photos.length));
        if (!keep) continue;
        list.push(n);
      }
      out[sec] = list;
    });
    // 역할별 앱 버전(v1.8.34) — 문자열만 통과시키고, 없으면 빈 객체.
    out.versions = normVersions(raw.versions);
    // 쪽지 읽음 시각(사용자별). 없거나 깨진 값은 빈 값으로 두고 나머지는 살린다.
    out.chatRead = normChatRead(raw.chatRead);
    // v1.8.73: 채팅방 공지(없으면 키를 두지 않는다 — 예전 보드와 모양이 같게)
    var notice = normNotice(raw.notice);
    if (notice) out.notice = notice;
    // v1.8.51: 쪽지 보관 기준 — 이 시각보다 먼저 쓴 쪽지는 서버 보관함에 있다(보드에서 뺀다).
    var before = archiveBefore(raw);
    if (before) {
      out.notesArchive = { before: before };
      out.notes = dropArchivedNotes(out.notes, before);
    }
    return out;
  }

  /* ---------- 쪽지 보관함 (v1.8.51) ----------
     오래된 쪽지는 서버 함수 dory_archive_notes가 보드에서 빼서 따로 보관한다.
     보드에는 기준 시각 notesArchive.before만 남는다. 두 폰의 보드를 합칠 때
     (항목 합집합) 상대 폰에 남은 오래된 쪽지가 되살아나지 않도록, 이 시각보다 먼저 쓴
     쪽지는 언제나 보드에서 뺀다. 기준은 늘 더 늦은 쪽으로만 움직인다. */
  function archiveBefore(b) {
    var a = b && b.notesArchive;
    if (!a || typeof a !== 'object') return 0;
    var t = Math.floor(num(a.before));
    // 2020년 이후 · 지금부터 하루 뒤까지만 받는다(깨진 값이 쪽지를 모두 숨기지 않게)
    if (!isFinite(t) || t < 1577836800000 || t > Date.now() + DAY) return 0;
    return t;
  }

  function dropArchivedNotes(list, before) {
    if (!before) return list || [];
    return (list || []).filter(function (n) { return !n || num(n.createdAt) >= before; });
  }

  /* ---------- 병합 (항목 단위 최신 우선 + 30일 삭제 기록) ---------- */
  function canonical(item) {
    // 정규화된 항목은 키 순서가 고정이므로 문자열 비교로 결정적 tie-break 가능
    return JSON.stringify(item);
  }

  function mergeBoards(base, incoming, now) {
    var nowMs = num(now) || Date.now();
    var cutoff = nowMs - TOMBSTONE_DAYS * DAY;
    var merged = emptyBoard();
    ['shopping', 'plans', 'anniversaries', 'notes'].forEach(function (sec) {
      var map = {}, order = [];
      function take(list) {
        (list || []).forEach(function (raw) {
          if (!raw || !raw.id) return;
          var item = normItem(sec, raw);
          var prev = map[item.id];
          if (!prev) {
            map[item.id] = item;
            order.push(item.id);
            return;
          }
          var a = num(prev.updatedAt), b = num(item.updatedAt);
          var newer = b > a;
          if (b === a) {
            // 같은 시각이면 삭제를 우선하고, 그다음은 문자열 비교로 결정적으로 수렴시킨다
            if (item.deleted && !prev.deleted) newer = true;
            else if (!!item.deleted === !!prev.deleted) newer = canonical(item) > canonical(prev);
          }
          var win = newer ? item : prev;
          /* v1.8.19: 쪽지 반응은 사용자별로 따로 합친다.
             두 기기가 거의 동시에 서로 다른 반응을 달면 항목 전체는 최신 하나만 남아
             한쪽 반응이 사라졌다. 사용자별 시각(t)으로 고르면 둘 다 남는다. */
          // v1.8.89: '둘 다' 할 일의 사람별 완료도 사람별로 합친다(두 폰이 거의 동시에 체크해도 둘 다 남게).
          if (sec === 'shopping' && win.owner === BOTH && (prev.doneBy || item.doneBy)) {
            var db = mergeDoneBy(prev.doneBy, item.doneBy);
            if (hasDoneBy(db)) { win.doneBy = db; win.done = bothDone(db, win.done); }
          }
          if (sec === 'notes') {
            var rx = mergeReactions(prev.reactions, item.reactions);
            if (hasReactions(rx)) win.reactions = rx;
            else delete win.reactions;
          }
          map[item.id] = win;
        });
      }
      take(base && base[sec]);
      take(incoming && incoming[sec]);
      var out = [];
      order.forEach(function (id) {
        var it = map[id];
        if (it.deleted) {
          if (num(it.updatedAt) >= cutoff) out.push(it); // 오래된 삭제 기록은 정리
          return;
        }
        out.push(it);
      });
      merged[sec] = out;
    });
    // 역할별 앱 버전: 역할마다 더 높은 값을 남긴다(낮은 버전 기기가 되돌리지 못하게).
    merged.versions = mergeVersions(base && base.versions, incoming && incoming.versions);
    // 쪽지 읽음 시각: 사용자별로 더 늦은 값을 남긴다(오래된 기기가 되돌리지 못하게).
    merged.chatRead = mergeChatRead(base && base.chatRead, incoming && incoming.chatRead);
    // v1.8.73: 채팅방 공지는 늦게 바꾼 쪽
    var notice = mergeNotice(base && base.notice, incoming && incoming.notice);
    if (notice) merged.notice = notice;
    // v1.8.51: 보관 기준은 더 늦은 쪽을 남기고, 그보다 먼저 쓴 쪽지는 합친 보드에서 뺀다.
    var before = Math.max(archiveBefore(base), archiveBefore(incoming));
    if (before) {
      merged.notesArchive = { before: before };
      merged.notes = dropArchivedNotes(merged.notes, before);
    }
    return merged;
  }

  /* 변경 감지를 위한 지문(항목 순서에 흔들리지 않게 id 정렬) */
  function boardFingerprint(board) {
    var b = normalizeBoard(board || {});
    ['shopping', 'plans', 'anniversaries', 'notes'].forEach(function (sec) {
      b[sec].sort(function (x, y) { return x.id < y.id ? -1 : x.id > y.id ? 1 : 0; });
    });
    /* v1.8.34: 역할별 앱 버전(versions)은 '무엇이 바뀌었나' 지문에서 뺀다.
       넣으면 버전을 모르는 예전 앱(v1.8.33 이하)이 정규화하며 versions를 버리고,
       그 차이 때문에 두 기기가 서로 자기 보드를 다시 올리는 되풀이가 생긴다.
       버전은 각자 앱을 켤 때 한 번만 올리고(stampMyVersion), 나머지는 그 값을 읽어 쓴다. */
    delete b.versions;
    return JSON.stringify(b);
  }

  /* ---------- 공유 링크 (Base64URL, 외부 라이브러리 없이) ---------- */
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  function utf8Encode(s) {
    var bytes = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) {
        var c2 = s.charCodeAt(i + 1);
        if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
          c = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
          i++;
        }
      }
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) bytes.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else bytes.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return bytes;
  }

  function utf8Decode(bytes) {
    var out = '', i = 0;
    while (i < bytes.length) {
      var b = bytes[i++];
      var c;
      if (b < 0x80) c = b;
      else if (b >= 0xC0 && b < 0xE0) c = ((b & 31) << 6) | (bytes[i++] & 63);
      else if (b >= 0xE0 && b < 0xF0) c = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
      else c = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
      if (c > 0xFFFF) {
        c -= 0x10000;
        out += String.fromCharCode(0xD800 + (c >> 10), 0xDC00 + (c & 1023));
      } else out += String.fromCharCode(c);
    }
    return out;
  }

  function b64UrlEncode(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
      var b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
      out += B64[b0 >> 2];
      out += B64[((b0 & 3) << 4) | ((b1 === undefined ? 0 : b1) >> 4)];
      if (b1 === undefined) break;
      out += B64[((b1 & 15) << 2) | ((b2 === undefined ? 0 : b2) >> 6)];
      if (b2 === undefined) break;
      out += B64[b2 & 63];
    }
    return out;
  }

  function b64UrlDecode(s) {
    var clean = String(s || '').replace(/[^A-Za-z0-9\-_]/g, '');
    var bytes = [];
    for (var i = 0; i < clean.length; i += 4) {
      var c0 = B64.indexOf(clean[i]);
      var c1 = B64.indexOf(clean[i + 1]);
      var c2 = clean[i + 2] === undefined ? -1 : B64.indexOf(clean[i + 2]);
      var c3 = clean[i + 3] === undefined ? -1 : B64.indexOf(clean[i + 3]);
      if (c0 < 0 || c1 < 0) break;
      bytes.push((c0 << 2) | (c1 >> 4));
      if (c2 >= 0) bytes.push(((c1 & 15) << 4) | (c2 >> 2));
      if (c3 >= 0) bytes.push(((c2 & 3) << 6) | c3);
    }
    return bytes;
  }

  function encodeShare(board) {
    var payload = { a: APP_ID, v: DATA_VERSION, d: normalizeBoard(board) };
    return b64UrlEncode(utf8Encode(JSON.stringify(payload)));
  }

  function decodeShare(code) {
    try {
      var obj = JSON.parse(utf8Decode(b64UrlDecode(code)));
      if (!obj || obj.a !== APP_ID || !obj.d) return null;
      return normalizeBoard(obj.d);
    } catch (e) { return null; }
  }

  /* JSON 내보내기/가져오기 형식 */
  function exportObject(board) {
    return {
      app: APP_ID,
      version: DATA_VERSION,
      exportedAt: new Date().toISOString(),
      data: normalizeBoard(board)
    };
  }

  function importObject(obj) {
    if (!obj || typeof obj !== 'object') return null;
    var d = obj.data || obj.board || (obj.shopping || obj.plans || obj.anniversaries || obj.notes ? obj : null);
    if (!d) return null;
    return normalizeBoard(d);
  }

  /* ---------- 샘플 데이터 (모두 '샘플' 표기, 언제든 지울 수 있음) ---------- */
  function sampleBoard(todayStr) {
    var base = parseDateKey(todayStr || todayKey()) ? (todayStr || todayKey()) : todayKey();
    var now = Date.now();
    var mk = function (o) {
      o.createdAt = o.createdAt || now;
      o.updatedAt = o.updatedAt || now;
      return o;
    };
    return normalizeBoard({
      shopping: [
        mk({ id: 'sample-shop-1', name: '우유 1L', owner: '아무나', memo: '저지방으로' }),
        mk({ id: 'sample-shop-2', name: '계란 한 판', owner: '모고도리', memo: '' }),
        mk({ id: 'sample-shop-3', name: '주말 김치거리', owner: '도리', memo: '대형마트' })
      ],
      plans: [
        mk({ id: 'sample-plan-1', title: '이번 주말 남산 둘레길 산책', when: addDaysKey(base, 2), memo: '날씨 보구 오전에 출발', link: '' }),
        mk({ id: 'sample-plan-2', title: '샘플: 가 보고 싶은 파스타집', when: '', memo: '주말 저녁 예약해 보기', link: '' })
      ],
      anniversaries: [
        mk({ id: 'sample-ann-1', title: '샘플 기념일 (날짜를 고쳐 주세요)', date: addDaysKey(base, 30), yearly: false })
      ],
      notes: [
        mk({ id: 'sample-note-1', author: '모고도리', text: '샘플 채팅이에요. 자유롭게 지우고 쓰세요 :)' })
      ]
    });
  }

  /* ---------- 탭 기억(새로고침·앱 재실행 시 마지막 탭 복원) ----------
     URL  #tab=plans  또는  ?tab=plans  → 저장된 마지막 탭 → 기본(할 일) 순서로 고른다.
     '설정'은 탭이 아니라 시트라서 여기 들어오지 않는다(앱이 따로 처리). */
  var TABS = ['shopping', 'plans', 'ann', 'notes', 'settings'];
  var DEFAULT_TAB = 'shopping';
  /* 첫 탭은 v1.8에서 화면 이름이 '할 일'로 바뀌었지만 내부 id는 'shopping' 그대로다
     (Supabase JSONB 키·localStorage·기존 링크 호환). 새 이름의 주소도 받아 준다. */
  /* v1.8.34: '설정'도 바텀시트가 아니라 다섯 번째 탭이 됐다 → TABS에 넣어
     #tab=settings 주소·마지막 탭 기억·앱 바로가기가 다른 탭과 똑같이 동작한다. */
  /* v1.8.9: 알림에서 바로 넘길 짧은 이름도 받아 준다(date→데이트, note→쪽지). */
  var TAB_ALIASES = {
    todos: 'shopping', todo: 'shopping',
    date: 'plans', dates: 'plans', plan: 'plans',
    note: 'notes', memo: 'notes',
    anniv: 'ann', anniversary: 'ann'
  };

  function normTab(v) {
    var s = (v === null || v === undefined) ? '' : String(v).trim().toLowerCase();
    if (TAB_ALIASES[s]) s = TAB_ALIASES[s];
    return TABS.indexOf(s) >= 0 ? s : '';
  }

  function parseTabHash(hash) {
    var h = (hash === null || hash === undefined) ? '' : String(hash).replace(/^#/, '');
    if (!h) return '';
    var m = /(?:^|[&;])tab=([a-z]+)/i.exec(h);
    if (m) return normTab(m[1]);
    // 색인(#plans 같은 짧은 형태)도 받아 준다. '#d=공유코드'는 해당 없음.
    if (h.indexOf('=') < 0) return normTab(h);
    return '';
  }

  function parseTabQuery(search) {
    var s = (search === null || search === undefined) ? '' : String(search).replace(/^\?/, '');
    if (!s) return '';
    var m = /(?:^|[&;])tab=([a-z]+)/i.exec(s);
    return m ? normTab(m[1]) : '';
  }

  function tabHash(tab) {
    var t = normTab(tab);
    return t ? '#tab=' + t : '';
  }

  /* opt: { hash, search, saved } → 유효한 탭 id */
  function resolveInitialTab(opt) {
    var o = opt || {};
    return parseTabHash(o.hash) || parseTabQuery(o.search) || normTab(o.saved) || DEFAULT_TAB;
  }

  /* ---------- 카운트/표시 도우미 ---------- */
  /* user를 주면 그 사람 기준(v1.8.89: 내가 끝낸 '둘 다' 할 일은 빼고 센다) */
  function remainingCount(list, user) {
    return (list || []).filter(function (x) { return x && !x.deleted && !(user ? doneFor(x, user) : x.done); }).length;
  }
  function doneCount(list) {
    return (list || []).filter(function (x) { return !x.deleted && x.done; }).length;
  }

  /* ---------- 항목 수정 (v1.7) ----------
     원본 보드를 그대로 두고, 고친 항목만 바꾼 새 보드를 돌려준다.
     - id·createdAt은 그대로 두고 updatedAt만 지금 시각으로 올린다(동기화 병합 호환).
     - 값은 normItem을 그대로 통과시켜 XSS·정규화 규칙(길이 제한, 링크/사진/장소 정책)을 지킨다.
     - 이름/제목/날짜/내용 같은 필수 값이 비면 아무것도 바꾸지 않는다. */
  var MUST_KEY = { shopping: 'name', plans: 'title', anniversaries: 'date', notes: 'text' };

  function updateItem(rawBoard, sec, id, patch, now) {
    var out = normalizeBoard(rawBoard);
    var list = out[sec];
    if (!list || !patch || typeof patch !== 'object') return out;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id !== id) continue;
      var cur = list[i];
      var raw = {};
      Object.keys(cur).forEach(function (k) { raw[k] = cur[k]; });
      Object.keys(patch).forEach(function (k) { raw[k] = patch[k]; });
      var next = normItem(sec, raw);
      next.id = cur.id;
      next.createdAt = num(cur.createdAt) || next.createdAt;
      next.updatedAt = num(now) || Date.now();
      if (cur.deleted) next.deleted = true;
      // v1.8.14: 쪽지는 글이 비어 있어도 사진이 있으면 고칠 수 있다.
      var mustOk = !!next[MUST_KEY[sec]];
      if (!mustOk && sec === 'notes') mustOk = !!(next.photo || (next.photos && next.photos.length));
      if (!mustOk) return out;
      list[i] = next;
      return out;
    }
    return out;
  }

  /* ---------- 목록 필터·완료 접기·요약 (v1.7) ---------- */
  function itemName(it) {
    return String((it && (it.name || it.title || it.text)) || '').trim();
  }

  /* 할 일 필터: all | mine(지금 사용자 담당) | anyone(아무나) */
  function filterShopping(list, filter, user) {
    var f = (filter === 'mine' || filter === 'anyone') ? filter : 'all';
    var me = normUser(user);
    return (list || []).filter(function (x) {
      if (!x || x.deleted) return false;
      if (f === 'all') return true;
      if (f === 'anyone') return x.owner === '아무나';
      return x.owner === me || x.owner === BOTH; // v1.8.89: '둘 다'는 내 담당이기도 하다
    });
  }

  /* 데이트 필터: all | todo(갈 곳) | done(다녀온 곳) */
  function filterPlans(list, filter) {
    var f = (filter === 'todo' || filter === 'done') ? filter : 'all';
    return (list || []).filter(function (x) {
      if (!x || x.deleted) return false;
      if (f === 'all') return true;
      if (f === 'done') return !!x.done;
      return !x.done;
    });
  }

  /* 완료 안 된 계획을 보기 좋은 순서로: 다가오는 날짜 → 지난 날짜 → 날짜 미정 */
  function upcomingPlans(list, todayStr) {
    var t = todayStr || todayKey();
    var open = (list || []).filter(function (x) { return x && !x.deleted && !x.done; });
    function byWhen(a, b) {
      if (a.when !== b.when) return a.when < b.when ? -1 : 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    }
    var future = [], past = [], undated = [];
    open.forEach(function (x) {
      if (!parseDateKey(x.when)) undated.push(x);
      else if (x.when >= t) future.push(x);
      else past.push(x);
    });
    future.sort(byWhen);
    past.sort(byWhen);
    undated.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    return future.concat(past, undated);
  }

  /* 가장 가까운(오늘 이후) 계획 하나 */
  function nearestPlan(list, todayStr) {
    var t = todayStr || todayKey();
    var dated = upcomingPlans(list, t).filter(function (x) { return parseDateKey(x.when) && x.when >= t; });
    if (!dated.length) return null;
    var it = dated[0];
    var d = computeDday(it.when, false, t);
    return { item: it, title: itemName(it), days: d ? d.days : 0, label: d ? d.label : '', when: it.when };
  }

  /* 가장 가까운(오늘 이후) 기념일 하나 */
  function nearestAnniversary(list, todayStr) {
    var t = todayStr || todayKey();
    var best = null;
    (list || []).forEach(function (x) {
      if (!x || x.deleted) return;
      var d = computeDday(x.date, !!x.yearly, t, !!x.lunar, !!x.leap);
      if (!d || d.days < 0) return;
      if (!best || d.days < best.days) {
        best = { item: x, title: itemName(x), days: d.days, label: d.label, date: x.date };
      }
    });
    return best;
  }

  function anniversariesWithin(list, todayStr, days) {
    var t = todayStr || todayKey();
    var max = num(days) || 30;
    return (list || []).filter(function (x) {
      if (!x || x.deleted) return false;
      var d = computeDday(x.date, !!x.yearly, t, !!x.lunar, !!x.leap);
      return !!d && d.days >= 0 && d.days <= max;
    });
  }

  /* 상대가 남긴, 마지막으로 쪽지 탭을 연 뒤에 온 쪽지 */
  function unreadNotes(list, seenAt, user) {
    var since = num(seenAt);
    var me = normUser(user);
    return (list || []).filter(function (x) {
      if (!x || x.deleted) return false;
      if (x.author === me) return false;
      return num(x.createdAt) > since;
    });
  }

  /* 하단 탭 배지 숫자 (0이면 표시하지 않음) */
  function tabCounts(rawBoard, todayStr, opt) {
    var b = rawBoard || {};
    var o = opt || {};
    var t = todayStr || todayKey();
    return {
      shopping: remainingCount(b.shopping, o.user),
      plans: (b.plans || []).filter(function (x) { return x && !x.deleted && !x.done; }).length,
      ann: anniversariesWithin(b.anniversaries, t, o.annDays || 30).length,
      notes: unreadNotes(b.notes, o.notesSeenAt || 0, o.user).length
    };
  }

  /* 상단 1줄 요약 배너에 쓰는 값 */
  function summary(rawBoard, opt) {
    var b = rawBoard || {};
    var o = opt || {};
    var t = o.today || todayKey();
    var np = nearestPlan(b.plans, t);
    var na = nearestAnniversary(b.anniversaries, t);
    return {
      shopping: remainingCount(b.shopping, o.user),
      plan: np ? { title: np.title, days: np.days, label: np.label, when: np.when } : null,
      ann: na ? { title: na.title, days: na.days, label: na.label, date: na.date } : null
    };
  }

  /* 상단 요약 배지 순환용 목록 (v1.8.35, v1.8.36에서 날짜 미정 데이트 포함)
     - plans: 아직 안 한 데이트 중 날짜가 오늘 이후인 것(가까운 날 D-day 순) 뒤에
       날짜 미정(!when, done 아님) 데이트를 붙인다 — 새로 담은 것부터, 같은 시각이면 제목 순.
       날짜 미정 항목은 days:null, label:'날짜 미정'으로 두어 화면이 그대로 제목과 함께 보여 준다.
     - 지난 날짜 계획은 예전처럼 여기 넣지 않는다(개수 칩 '계획 N개'가 알린다).
     - anns: 등록된 기념일 전체를 기념일 화면과 같은 D-day 순(가까운 날 먼저, 지난 것은 뒤)으로.
     기존 summary()는 그대로 두어 예전 화면·공유 링크와 호환된다. */
  function summaryLists(rawBoard, opt) {
    var b = rawBoard || {};
    var o = opt || {};
    var t = o.today || todayKey();
    var plans = [];
    var undated = [];
    (b.plans || []).forEach(function (x) {
      if (!x || x.deleted || x.done) return;
      if (!parseDateKey(x.when)) {
        undated.push({
          createdAt: num(x.createdAt),
          out: { id: x.id, title: itemName(x), days: null, label: '날짜 미정', when: '', undated: true }
        });
        return;
      }
      var d = computeDday(x.when, false, t);
      if (!d || d.days < 0) return;
      plans.push({ id: x.id, title: itemName(x), days: d.days, label: d.label, when: x.when });
    });
    plans.sort(function (a, c) {
      if (a.days !== c.days) return a.days - c.days;
      if (a.when !== c.when) return a.when < c.when ? -1 : 1;
      return String(a.title).localeCompare(String(c.title), 'ko');
    });
    undated.sort(function (a, c) {
      if (a.createdAt !== c.createdAt) return c.createdAt - a.createdAt;
      return String(a.out.title).localeCompare(String(c.out.title), 'ko');
    });
    undated.forEach(function (u) { plans.push(u.out); });
    var anns = [];
    sortAnniversaries(b.anniversaries, t).forEach(function (x) {
      var d = computeDday(x.date, !!x.yearly, t, !!x.lunar, !!x.leap);
      if (!d) return;
      anns.push({
        id: x.id,
        // v1.8.84: 상단 배지에서는 음력 달 표시(🌙)를 빼고 제목만(음력 여부는 lunar로 남김).
        title: itemName(x),
        days: d.days, label: d.label, date: x.date, yearly: !!x.yearly,
        lunar: !!x.lunar, leap: !!x.leap, solar: d.targetKey
      });
    });
    return { shopping: remainingCount(b.shopping, (opt || {}).user), plans: plans, anns: anns };
  }

  /* 상단 배지의 흐르는 글자 계획 (v1.8.36)
     배지 안쪽 보이는 폭(viewW)과 글자 전체 폭(textW)만 보고 '어떻게 흐를지'를 정하는 순수 함수다.
     - 글자가 다 들어가면 흐르지 않는다(scroll:false) → 왼쪽 끝에 그대로 두고 total 뒤에 다음 항목.
     - 넘치면 ① 오른쪽 끝에서 들어와(enter) ② 왼쪽 끝에서 hold 동안 멈추고 ③ 왼쪽 밖으로(out) 나간다.
       들어오는 거리(viewW)와 나가는 거리(textW)에 move(ms)를 비율로 나눠 '전체 이동'이 move가 되게 한다.
     - gap: 들어오기 시작할 때 글자 왼쪽을 두는 거리(= 보이는 폭).
     반환: { scroll, enter, hold, out, total, gap } */
  function sumMarqueePlan(viewW, textW, opt) {
    var o = opt || {};
    var move = num(o.move) > 0 ? num(o.move) : 5000;
    var hold = (o.hold === undefined || o.hold === null) ? 1000 : Math.max(0, Math.round(num(o.hold)));
    var vw = Math.max(0, Math.round(num(viewW)));
    var tw = Math.max(0, Math.round(num(textW)));
    if (vw < 1 || tw < 1) {
      return { scroll: false, enter: 0, hold: hold, out: 0, total: move + hold, gap: 0 };
    }
    /* v1.8.87: 배지 안에 다 들어가는 짧은 글자도 흐른다(배지를 넓힌 뒤 대부분 짧아져 멈춰 보였다).
       긴 글자와 비슷한 빠르기(약 60px/초)로 들어오고, 남는 시간만큼 왼쪽 끝에서 더 오래 멈춘다
       → 한 항목 시간(이동+정지)은 긴 글자와 같다. */
    if (tw <= vw + 1) {
      var mv = Math.min(move, Math.max(600, Math.round((vw + tw) / 0.06)));
      var en = Math.max(1, Math.round(mv * vw / (vw + tw)));
      var ou = Math.max(1, Math.round(mv * tw / (vw + tw)));
      var hd = hold + (move - (en + ou));
      return { scroll: true, fit: true, enter: en, hold: hd, out: ou, total: en + hd + ou, gap: vw };
    }
    var enter = Math.round(move * vw / (vw + tw));
    if (enter < 1) enter = 1;
    var out = Math.round(move * tw / (vw + tw));
    if (out < 1) out = 1;
    return { scroll: true, enter: enter, hold: hold, out: out, total: enter + hold + out, gap: vw };
  }

  function formatDateKo(key) {
    var p = parseDateKey(key);
    if (!p) return '';
    var d = new Date(Date.UTC(p.y, p.m - 1, p.d));
    var wd = ['일', '월', '화', '수', '목', '금', '토'][d.getUTCDay()];
    return p.y + '.' + pad2(p.m) + '.' + pad2(p.d) + ' (' + wd + ')';
  }

  /* ---------- v1.8.92: 할 일 묶음 · 기념일 날짜 줄 ----------
     할 일은 '언제 할지'로 묶는다.
       over  지났어요  : 알림(또는 반복 차례) 날짜가 오늘보다 앞
       today 오늘
       soon  다가오는 7일 : 내일~6일 뒤
       later 나중에     : 7일 뒤부터(접어 둔다)
       any   언제든     : 알림도 반복도 없음
     날짜는 알림 시각이 있으면 그 시각(기기 지역 날짜), 없고 반복만 있으면 오늘 포함 가장 가까운 반복 날. */
  var TODO_GROUPS = ['over', 'today', 'soon', 'any', 'later'];
  function todoDue(it, todayStr) {
    var today = parseDateKey(todayStr) ? todayStr : todayKey();
    if (it && it.remindAt) {
      var t = Date.parse(it.remindAt);
      if (isFinite(t)) return { key: todayKey(t), t: t, timed: true };
    }
    if (it && it.repeat) {
      var k = nextRepeatDate(it.repeat, addDaysKey(today, -1));
      if (k) { var p = parseDateKey(k); return { key: k, t: new Date(p.y, p.m - 1, p.d).getTime(), timed: false }; }
    }
    return null;
  }
  function todoGroup(it, todayStr) {
    var today = parseDateKey(todayStr) ? todayStr : todayKey();
    var due = todoDue(it, today);
    if (!due) return 'any';
    if (due.key < today) return 'over';
    if (due.key === today) return 'today';
    if (due.key <= addDaysKey(today, 6)) return 'soon';
    return 'later';
  }
  /* 묶음별 목록. 날짜가 있는 묶음은 이른 순, '언제든'은 받은 순서 그대로. */
  function groupTodos(list, todayStr) {
    var today = parseDateKey(todayStr) ? todayStr : todayKey();
    var out = { over: [], today: [], soon: [], any: [], later: [] };
    (list || []).forEach(function (it) { out[todoGroup(it, today)].push(it); });
    ['over', 'today', 'soon', 'later'].forEach(function (g) {
      out[g] = out[g].map(function (it, i) { return { it: it, d: todoDue(it, today), i: i }; })
        .sort(function (a, b) { return (a.d.t - b.d.t) || (a.i - b.i); })
        .map(function (x) { return x.it; });
    });
    return out;
  }
  /* 할 일 오른쪽 시각 글자: 오늘 18:00 → '18:00', 내일 → '내일 (일)', 어제 → '어제', 그 밖 '12/10 (목)'.
     알림 시각이 있으면 둘째 값(time)으로 'HH:MM'을 준다. */
  function todoDueText(it, todayStr) {
    var today = parseDateKey(todayStr) ? todayStr : todayKey();
    var due = todoDue(it, today);
    if (!due) return null;
    var p = parseDateKey(due.key);
    var wd = WEEKDAY_KO[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()];
    var day;
    if (due.key === today) day = '오늘';
    else if (due.key === addDaysKey(today, 1)) day = '내일 (' + wd + ')';
    else if (due.key === addDaysKey(today, -1)) day = '어제';
    else day = p.m + '/' + p.d + ' (' + wd + ')';
    var time = '';
    if (due.timed) { var d = new Date(due.t); time = pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
    return { day: day, time: time };
  }

  /* 기념일 한 줄: 다음에 돌아오는 날짜(그날 요일) · 몇 번째/몇 주년.
     group: month(이번 달) / soon(다가오는) / past(지난 한 번짜리) */
  var BIRTHDAY_RE = /생일|생신|탄신|birthday/i;
  function annLine(it, todayStr) {
    var today = parseDateKey(todayStr) ? todayStr : todayKey();
    var t = parseDateKey(today);
    var d = computeDday(it && it.date, !!(it && it.yearly), today, !!(it && it.lunar), !!(it && it.leap));
    if (!d) return null;
    var p = parseDateKey(d.targetKey);
    var wd = WEEKDAY_KO[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()];
    var showYear = d.days < 0 || (p.y !== t.y && d.days > 180);
    var date = (showYear ? p.y + '년 ' : '') + p.m + '월 ' + p.d + '일 (' + wd + ')';
    var nth = '';
    if (it.yearly) {
      var n = d.targetYear - parseDateKey(it.date).y;
      var baseY = parseDateKey(it.date).y;
      // 음력은 날짜 칸의 해가 입력한 해일 때가 많아, 2년 넘게 지난 해일 때만 '몇 번째'를 붙인다.
      if (it.lunar && baseY >= t.y - 1) n = 0;
      if (n > 0) nth = BIRTHDAY_RE.test(it.title || '') ? n + '번째' : n + '주년';
      else nth = '매년';
    } else if (d.days > 0) nth = '한 번';
    var group = d.days < 0 ? 'past' : (p.y === t.y && p.m === t.m ? 'month' : 'soon');
    return { dday: d, date: date, nth: nth, lunar: it.lunar ? lunarLabel(it.date, it.leap) : '', group: group };
  }

  /* ---------- v1.8.93: 설정 '상태 한눈에' 도움 함수 ---------- */
  /* 동기화 오류를 사람 말로. 브라우저마다 다른 네트워크 오류 글자(Failed to fetch · Load failed ·
     NetworkError …)는 '연결하지 못했어요'로 모은다. 이미 한국어면 그대로. */
  function friendlySyncError(msg) {
    var m = String(msg === null || msg === undefined ? '' : msg).trim();
    var low = m.toLowerCase();
    if (!m) return '서버와 맞추지 못했어요. 잠시 뒤 다시 시도해 주세요';
    if (/failed to fetch|load failed|networkerror|network request failed|network error|err_internet|err_network|the internet connection appears to be offline/.test(low)) {
      return '인터넷이나 서버에 연결하지 못했어요. 와이파이·데이터를 확인해 주세요. 그동안 적은 내용은 이 폰에 저장되고, 연결되면 자동으로 보내요';
    }
    if (low === 'timeout' || low.indexOf('timed out') >= 0) return '서버 응답이 없어요 (시간 초과). 잠시 뒤 다시 시도해 주세요';
    if (/\b(401|403)\b/.test(low) || low.indexOf('jwt') >= 0 || low.indexOf('invalid api key') >= 0) return '서버가 접속을 거절했어요. 연결 설정의 Anon 키를 확인해 주세요';
    if (/\b5\d\d\b/.test(low)) return '서버에 잠시 문제가 있어요. 조금 뒤 저절로 다시 시도해요';
    return m;
  }
  /* 지난 날 수를 글자로: 오늘 · 어제 · N일 전 (기기 지역 날짜 기준). 값이 없으면 '' */
  function daysAgo(ts, now) {
    var t = Number(ts);
    if (!isFinite(t) || t <= 0) return null;
    var a = parseDateKey(todayKey(t)), b = parseDateKey(todayKey(now === undefined ? Date.now() : now));
    return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / DAY);
  }
  function daysAgoText(ts, now) {
    var n = daysAgo(ts, now);
    if (n === null) return '';
    return n <= 0 ? '오늘' : n === 1 ? '어제' : n + '일 전';
  }

  /* ---------- 헤더 날짜·날씨 (v1.8.11) ----------
     상단 '실시간 동기화' 배지 자리에 오늘 날짜와 지금 위치의 날씨를 보여 준다.
     날짜는 기기의 지역 시각, 날씨는 Open-Meteo의 WMO weather_code를 쓴다. */
  var WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

  /* 2026-11-30 → '11월 30일 (월)' */
  function headerDateKo(now) {
    var d = now === undefined || now === null ? new Date() : new Date(now);
    if (!isFinite(d.getTime())) d = new Date();
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + WEEKDAY_KO[d.getDay()] + ')';
  }

  /* WMO weather_code → [이모지, 짧은 설명] */
  var WEATHER_CODES = {
    0: ['☀️', '맑음'],
    1: ['⛅', '대체로 맑음'],
    2: ['⛅', '구름 조금'],
    3: ['☁️', '흐림'],
    45: ['🌫️', '안개'],
    48: ['🌫️', '짙은 안개'],
    51: ['🌦️', '약한 이슬비'],
    53: ['🌦️', '이슬비'],
    55: ['🌦️', '강한 이슬비'],
    56: ['🌦️', '어는 이슬비'],
    57: ['🌦️', '어는 이슬비'],
    61: ['🌧️', '약한 비'],
    63: ['🌧️', '비'],
    65: ['🌧️', '강한 비'],
    66: ['🌧️', '어는 비'],
    67: ['🌧️', '어는 비'],
    71: ['❄️', '약한 눈'],
    73: ['❄️', '눈'],
    75: ['❄️', '강한 눈'],
    77: ['❄️', '싸락눈'],
    80: ['🌦️', '약한 소나기'],
    81: ['🌦️', '소나기'],
    82: ['🌦️', '강한 소나기'],
    85: ['❄️', '약한 눈 소나기'],
    86: ['❄️', '눈 소나기'],
    95: ['⛈️', '천둥번개'],
    96: ['⛈️', '우박 동반 천둥번개'],
    99: ['⛈️', '강한 우박 동반 천둥번개']
  };

  function weatherCodeValue(code) {
    if (code === null || code === undefined || code === '') return NaN;
    var c = Number(code);
    return isFinite(c) ? Math.round(c) : NaN;
  }

  /* 모르는 코드는 숫자 범위로 묶어서라도 이모지를 돌려준다(빈 칸 방지). */
  function weatherEmoji(code) {
    var c = weatherCodeValue(code);
    if (!isFinite(c)) return '';
    if (WEATHER_CODES[c]) return WEATHER_CODES[c][0];
    if (c >= 95) return '⛈️';
    if (c >= 85) return '❄️';
    if (c >= 80) return '🌦️';
    if (c >= 71) return '❄️';
    if (c >= 66) return '🌧️';
    if (c >= 61) return '🌧️';
    if (c >= 51) return '🌦️';
    if (c >= 45) return '🌫️';
    if (c >= 3) return '☁️';
    return '⛅';
  }

  function weatherText(code) {
    var c = weatherCodeValue(code);
    if (!isFinite(c)) return '';
    if (WEATHER_CODES[c]) return WEATHER_CODES[c][1];
    var e = weatherEmoji(c);
    return e === '☀️' ? '맑음' : e === '⛅' ? '구름 조금' : e === '☁️' ? '흐림'
      : e === '🌫️' ? '안개' : e === '🌧️' ? '비' : e === '🌦️' ? '비' : e === '❄️' ? '눈'
      : e === '⛈️' ? '천둥번개' : '';
  }

  /* 8.6 → '9°C', -3.4 → '-3°C' (정수 반올림) */
  function fmtTemp(celsius) {
    if (celsius === null || celsius === undefined || celsius === '') return '';
    var n = Number(celsius);
    if (!isFinite(n)) return '';
    return Math.round(n) + '°C';
  }

  /* ---------- 날씨 자세히 (v1.8.91) ----------
     Open-Meteo 응답(current·daily·hourly 한 번 호출)에서 오늘 최고·최저·비 올 확률과
     지금 시각부터 12시간의 시간별 예보를 뽑는다. 값이 없거나 이상하면 그 칸만 비운다.
     → { max, min, pop, hours: [{ h: 0~23, temp, code, pop }] } */
  function wxNum(v, lo, hi) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return (isFinite(n) && n >= lo && n <= hi) ? n : null;
  }
  function weatherDetail(obj) {
    var out = { max: null, min: null, pop: null, hours: [] };
    if (!obj || typeof obj !== 'object') return out;
    var d = obj.daily;
    if (d && typeof d === 'object') {
      out.max = wxNum(d.temperature_2m_max && d.temperature_2m_max[0], -90, 60);
      out.min = wxNum(d.temperature_2m_min && d.temperature_2m_min[0], -90, 60);
      out.pop = wxNum(d.precipitation_probability_max && d.precipitation_probability_max[0], 0, 100);
    }
    var hr = obj.hourly;
    if (hr && typeof hr === 'object' && Array.isArray(hr.time)) {
      var cur = String((obj.current && obj.current.time) || '').slice(0, 13); // 'YYYY-MM-DDTHH'
      var start = 0;
      if (cur.length === 13) {
        for (var i = 0; i < hr.time.length; i++) { if (String(hr.time[i]).slice(0, 13) >= cur) { start = i; break; } }
      }
      for (var j = start; j < hr.time.length && out.hours.length < 12; j++) {
        var hh = Number(String(hr.time[j]).slice(11, 13));
        var t = wxNum(hr.temperature_2m && hr.temperature_2m[j], -90, 60);
        var c = wxNum(hr.weather_code && hr.weather_code[j], 0, 99);
        if (!isFinite(hh) || t === null || c === null) continue;
        out.hours.push({ h: hh, temp: t, code: c, pop: wxNum(hr.precipitation_probability && hr.precipitation_probability[j], 0, 100) });
      }
    }
    return out;
  }
  /* 상단 한 줄 뒤에 붙는 글자: '↑7° ↓-2°' (+ 비 올 확률 30% 이상이면 ' · ☔ 70%') */
  function weatherHeadline(w) {
    if (!w) return '';
    var parts = [];
    if (w.max !== null && w.max !== undefined && w.min !== null && w.min !== undefined) {
      parts.push('↑' + Math.round(w.max) + '° ↓' + Math.round(w.min) + '°');
    }
    var out = parts.join('');
    if (w.pop !== null && w.pop !== undefined && w.pop >= 30) out += (out ? ' · ' : '') + '☔ ' + Math.round(w.pop) + '%';
    return out;
  }

  /* v1.8.11: 기기 OS로 현재 사용자를 고른다.
     아이폰·아이패드(iPadOS 13+는 Macintosh + 터치) = '도리', 안드로이드·그 밖 = '모고도리' */
  function detectDeviceUser(ua, maxTouchPoints) {
    var s = (ua === null || ua === undefined) ? '' : String(ua);
    var ios = /iPhone|iPad|iPod/i.test(s);
    if (!ios && /Macintosh/i.test(s) && Number(maxTouchPoints) > 1) ios = true;
    return ios ? '도리' : '모고도리';
  }

  var Core = {
    APP_ID: APP_ID,
    DATA_VERSION: DATA_VERSION,
    USERS: USERS,
    OWNERS: OWNERS,
    BOTH: BOTH,
    normDoneBy: normDoneBy,
    mergeDoneBy: mergeDoneBy,
    doneFor: doneFor,
    bothProgress: bothProgress,
    toggleDoneBy: toggleDoneBy,
    TOMBSTONE_DAYS: TOMBSTONE_DAYS,
    DAY: DAY,
    pad2: pad2,
    newId: newId,
    todayKey: todayKey,
    parseDateKey: parseDateKey,
    addDaysKey: addDaysKey,
    computeDday: computeDday,
    ddaySortKey: ddaySortKey,
    sortAnniversaries: sortAnniversaries,
    emptyBoard: emptyBoard,
    normalizeBoard: normalizeBoard,
    mergeBoards: mergeBoards,
    boardFingerprint: boardFingerprint,
    normVersion: normVersion,
    normVersions: normVersions,
    mergeVersions: mergeVersions,
    versionScore: versionScore,
    encodeShare: encodeShare,
    decodeShare: decodeShare,
    exportObject: exportObject,
    importObject: importObject,
    sampleBoard: sampleBoard,
    updateItem: updateItem,
    filterShopping: filterShopping,
    filterPlans: filterPlans,
    upcomingPlans: upcomingPlans,
    nearestPlan: nearestPlan,
    nearestAnniversary: nearestAnniversary,
    anniversariesWithin: anniversariesWithin,
    lunarToSolar: lunarToSolar,
    lunarLeapMonth: lunarLeapMonth,
    lunarMonthDays: lunarMonthDays,
    lunarYearDays: lunarYearDays,
    lunarLabel: lunarLabel,
    lunarPreview: lunarPreview,
    anniversaryOccurrence: anniversaryOccurrence,
    nextAnniversaryOccurrence: nextAnniversaryOccurrence,
    LUNAR_FIRST_YEAR: LUNAR_FIRST_YEAR,
    LUNAR_LAST_YEAR: LUNAR_LAST_YEAR,
    normChatRead: normChatRead,
    mergeChatRead: mergeChatRead,
    normNotice: normNotice,
    mergeNotice: mergeNotice,
    activeNotice: activeNotice,
    chatReadAt: chatReadAt,
    nextChatRead: nextChatRead,
    latestNoteTs: latestNoteTs,
    unreadBy: unreadBy,
    unreadNotes: unreadNotes,
    tabCounts: tabCounts,
    summary: summary,
    summaryLists: summaryLists,
    sumMarqueePlan: sumMarqueePlan,
    remainingCount: remainingCount,
    doneCount: doneCount,
    formatDateKo: formatDateKo,
    headerDateKo: headerDateKo,
    weatherEmoji: weatherEmoji,
    weatherText: weatherText,
    fmtTemp: fmtTemp,
    weatherDetail: weatherDetail,
    weatherHeadline: weatherHeadline,
    TODO_GROUPS: TODO_GROUPS,
    todoDue: todoDue,
    todoGroup: todoGroup,
    groupTodos: groupTodos,
    todoDueText: todoDueText,
    annLine: annLine,
    normNoteLoc: normNoteLoc,
    locMapLink: locMapLink,
    locRouteLink: locRouteLink,
    locNoteText: locNoteText,
    locNameFromAddress: locNameFromAddress,
    distanceM: distanceM,
    fmtDistance: fmtDistance,
    friendlySyncError: friendlySyncError,
    daysAgo: daysAgo,
    daysAgoText: daysAgoText,
    detectDeviceUser: detectDeviceUser,
    REMIND_TO: REMIND_TO,
    REPEAT_FREQS: REPEAT_FREQS,
    DAY_NAMES: DAY_NAMES,
    normRepeat: normRepeat,
    normRepeatDays: normRepeatDays,
    weekdayOfKey: weekdayOfKey,
    formatRepeatLabel: formatRepeatLabel,
    nextRepeatDate: nextRepeatDate,
    nextRepeatRemindAt: nextRepeatRemindAt,
    repeatRemindDefault: repeatRemindDefault,
    repeatChildId: repeatChildId,
    spawnNextRepeatTodo: spawnNextRepeatTodo,
    sameRepeatSeries: sameRepeatSeries,
    normRemindAt: normRemindAt,
    normRemindTo: normRemindTo,
    parseLocalDateTime: parseLocalDateTime,
    TABS: TABS,
    DEFAULT_TAB: DEFAULT_TAB,
    normTab: normTab,
    parseTabHash: parseTabHash,
    parseTabQuery: parseTabQuery,
    tabHash: tabHash,
    resolveInitialTab: resolveInitialTab,
    normUser: normUser,
    REACTIONS: REACTIONS,
    normReactions: normReactions,
    hasReactions: hasReactions,
    mergeReactions: mergeReactions,
    reactionOf: reactionOf,
    reactionSummary: reactionSummary,
    nextReactions: nextReactions,
    normReplyTo: normReplyTo,
    replySnapshot: replySnapshot,
    safeLink: safeLink,
    normPlace: normPlace,
    placeLink: placeLink,
    safePhoto: safePhoto,
    isDataPhoto: isDataPhoto,
    isPhotoUrl: isPhotoUrl,
    PHOTO_MAX_LEN: PHOTO_MAX_LEN,
    NOTE_PHOTOS_MAX: NOTE_PHOTOS_MAX,
    safePhotos: safePhotos,
    notePhotos: notePhotos,
    searchNotes: searchNotes,
    archiveBefore: archiveBefore,
    safeNote: safeNote,
    photoEntries: photoEntries
  };

  root.CoupleBoardCore = Core;
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
})(typeof globalThis !== 'undefined' ? globalThis : this);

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

  /* ---------- 기념일 미리 알림 (v1.9.0) ----------
     remind: { days: [7, 1, 0], hour: 9, to: '모두' }  — 며칠 전(0=당일)·몇 시(한국 시각)·받을 사람
       · 키가 없으면 기본값(7일 전·하루 전·당일, 오전 9시, 둘 다)으로 본다.
       · days가 빈 배열이면 알림 끔.
     annDates: ['2026-01-05', '2027-01-24', …]  — 앞으로 돌아오는 양력 날짜(최대 20개)
       · 음력·윤달·2월 29일 계산은 앱이 해서 적어 두고, 서버(schema.sql 12 dory_due_reminders)는
         이 날짜와 remind만 보고 알림 시각을 만든다(서버에 음력 표를 두지 않는다).
       · 날짜를 고치면 저장할 때 새로 적고, 예전 항목·오래된 목록은 동기화 뒤 채운다(refreshAnnDates). */
  var ANN_REMIND_DAYS = [30, 7, 3, 1, 0];
  var ANN_REMIND_HOURS = [8, 9, 12, 20];
  var ANN_DATES_MAX = 20;
  function annRemindDefault() { return { days: [7, 1, 0], hour: 9, to: '모두' }; }
  function normAnnRemind(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var days = [];
    (Array.isArray(raw.days) ? raw.days : []).forEach(function (v) {
      var d = Number(v);
      if (isFinite(d) && d === Math.floor(d) && d >= 0 && d <= 60 && days.indexOf(d) < 0) days.push(d);
    });
    days.sort(function (a, b) { return b - a; });
    var hr = Number(raw.hour);
    if (!isFinite(hr) || hr !== Math.floor(hr) || hr < 0 || hr > 23) hr = 9;
    return { days: days.slice(0, 6), hour: hr, to: normRemindTo(raw.to) };
  }
  function annRemindOf(item) {
    return normAnnRemind(item && item.remind) || annRemindDefault();
  }
  function normAnnDates(raw) {
    if (!Array.isArray(raw)) return null;
    var out = [];
    raw.forEach(function (v) {
      var p = parseDateKey(v);
      if (!p) return;
      var k = keyOf(p);
      if (out.indexOf(k) < 0) out.push(k);
    });
    out.sort();
    return out.slice(0, ANN_DATES_MAX + 5);
  }
  /* 앞으로 돌아오는 양력 날짜: 매년이면 올해부터 20번, 한 번이면 그날 하나 */
  function annDates(item, todayStr) {
    var p = parseDateKey(item && item.date);
    var t = parseDateKey(todayStr || todayKey());
    if (!p || !t) return [];
    if (!item.yearly) {
      var once = anniversaryOccurrence(item, p.y);
      return once ? [once] : [];
    }
    // 음력 섣달 기념일은 지난해 음력이 올해 1~2월 양력으로 오기도 해서 한 해 앞부터 본다.
    var out = [], today = keyOf(t);
    for (var y = t.y - 1; out.length < ANN_DATES_MAX && y <= t.y + ANN_DATES_MAX && y <= LUNAR_LAST_YEAR; y++) {
      var k = anniversaryOccurrence(item, y);
      if (k && k >= today && out.indexOf(k) < 0) out.push(k);
    }
    return out;
  }
  /* 다시 적어야 하나: 없거나, 매년 기념일인데 남은 날짜가 1년도 안 남았을 때 */
  function annDatesStale(item, todayStr) {
    if (!item || item.deleted) return false;
    if (!Array.isArray(item.annDates)) return true;
    if (!item.yearly || !item.annDates.length) return false;
    var last = item.annDates[item.annDates.length - 1];
    return last < addDaysKey(todayStr || todayKey(), 366);
  }
  /* 두 기기가 같은 시각(updatedAt)으로 따로 채운 목록은 더 멀리까지 적힌 쪽으로 모은다.
     날짜 칸이 서로 다르면(한쪽이 날짜를 고쳤으면) 옮기지 않는다. */
  function sameAnnDate(a, b) {
    return a.date === b.date && !!a.yearly === !!b.yearly && !!a.lunar === !!b.lunar && !!a.leap === !!b.leap;
  }
  function betterAnnDates(a, b) {
    var aa = Array.isArray(a) ? a : null, bb = Array.isArray(b) ? b : null;
    if (!aa) return bb;
    if (!bb) return aa;
    var la = aa.length ? aa[aa.length - 1] : '', lb = bb.length ? bb[bb.length - 1] : '';
    if (la !== lb) return la > lb ? aa : bb;
    return JSON.stringify(aa) >= JSON.stringify(bb) ? aa : bb;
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
  /* v1.9.17: '오늘' 탭의 버킷리스트(bucket)·밸런스 게임(balance). 항목이 있을 때만 보드에 키가 생긴다. */
  /* v1.9.40: 사용자 프로필(profile) — 사람마다 한 줄(id 'prof-m'·'prof-d'): 상태 메시지·사진 주소 */
  /* v1.9.43: 기념일 탭 달력의 하트(hearts) — 날짜마다 한 줄(id 'heart-YYYY-MM-DD'), 붙인 사람(by). 빼면 지움 표시 */
  var EXTRA_SECS = ['bucket', 'balance', 'profile', 'hearts'];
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
  /* v1.9.33: 채팅 한 개의 글자 수 한도(예전 300). 서버는 쪽지 한 개를 16KB까지 받으므로 한글 1000자(약 3KB)도 넉넉하다. */
  var NOTE_TEXT_MAX = 1000;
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
  /* ---------- v1.9.22: 채팅 그림 퀴즈 ----------
     쪽지 한 건에 그림(photo — 보낼 때 Storage로 올라간다)과 quiz를 담는다.
       quiz = { a: 감춘 정답, cat: 분류, len: 글자 수(띄어쓰기 뺀),
                tries: [{ g: 틀린 답, at }] (최근 20개), res: { by, at, n: 몇 번째에, gave: 포기 } }
     정답은 화면에서만 감춘다(보드 JSON을 직접 열면 풀 수 있는 정도 — 둘만의 놀이라 이걸로 충분).
     글(text)에는 '🎨 그림 퀴즈 (음식 · 3글자)'를 넣어 예전 앱·알림·검색에서도 무엇인지 보인다. */
  var QUIZ_WORDS = {
    '음식': ['붕어빵', '떡볶이', '김밥', '라면', '치킨', '피자', '햄버거', '수박', '딸기', '바나나', '아이스크림', '케이크', '도넛', '호떡', '만두', '계란후라이', '팝콘', '솜사탕'],
    '동물': ['고슴도치', '고양이', '강아지', '토끼', '펭귄', '기린', '코끼리', '거북이', '문어', '오리', '돼지', '판다', '다람쥐', '사자', '부엉이', '고래'],
    '물건': ['우산', '안경', '시계', '가방', '모자', '장갑', '열쇠', '칫솔', '선풍기', '냉장고', '자전거', '풍선', '연필', '양말', '전화기', '카메라'],
    '자연': ['무지개', '눈사람', '해바라기', '선인장', '구름', '번개', '보름달', '별똥별', '바다', '등산', '나무', '꽃다발', '눈꽃', '화산'],
    '장소': ['우리집', '학교', '병원', '놀이터', '바닷가', '캠핑', '영화관', '카페', '지하철', '놀이공원'],
    '행동': ['잠자기', '요리', '수영', '달리기', '노래', '청소', '사진찍기', '양치', '산책', '포옹']
  };
  var QUIZ_ANSWER_MAX = 12;
  var QUIZ_TRIES_MAX = 20;
  var QUIZ_KEY = 'dory-quiz';
  function quizCats() { return Object.keys(QUIZ_WORDS); }
  /* 제시어 하나 고르기(rand: 0~1 함수, 없으면 Math.random). not: 방금 나온 단어는 피한다 */
  function quizPick(rand, not) {
    var r = typeof rand === 'function' ? rand : Math.random;
    var all = [];
    quizCats().forEach(function (c) { QUIZ_WORDS[c].forEach(function (w) { all.push({ word: w, cat: c }); }); });
    for (var i = 0; i < 6; i++) {
      var p = all[Math.floor(r() * all.length) % all.length];
      if (!not || p.word !== not) return p;
    }
    return all[0].word === not ? all[1] : all[0];
  }
  /* 맞히기 비교용: 띄어쓰기·문장부호를 빼고 소문자로 */
  function quizClean(v) {
    return str(v, 40).toLowerCase().replace(/[\s.,!?~'"·\-_]/g, '');
  }
  /* 보낼 정답 다듬기: 앞뒤 공백·여러 칸 공백 정리, 12자까지 */
  function quizAnswerText(v) {
    return Array.from(str(v, 60).replace(/\s+/g, ' ').trim()).slice(0, QUIZ_ANSWER_MAX).join('');
  }
  function quizLen(v) { return Array.from(quizClean(v)).length; }
  function quizEncode(answer) {
    var s = quizAnswerText(answer), out = '';
    for (var i = 0; i < s.length; i++) {
      var c = (s.charCodeAt(i) ^ QUIZ_KEY.charCodeAt(i % QUIZ_KEY.length)) & 0xffff;
      out += ('000' + c.toString(16)).slice(-4);
    }
    return out;
  }
  function quizDecode(code) {
    var s = str(code, QUIZ_ANSWER_MAX * 4 + 8);
    if (!/^(?:[0-9a-f]{4})+$/.test(s)) return '';
    var out = '';
    for (var i = 0; i < s.length / 4; i++) {
      out += String.fromCharCode((parseInt(s.substr(i * 4, 4), 16) ^ QUIZ_KEY.charCodeAt(i % QUIZ_KEY.length)) & 0xffff);
    }
    return quizAnswerText(out);
  }
  function normNoteQuiz(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var answer = quizDecode(raw.a);
    if (!answer || !quizClean(answer)) return null;
    // v1.9.32: 글자 수(len)는 담지 않는다 — 상대에게 힌트가 되지 않게(내 화면에선 정답에서 센다)
    var out = { a: quizEncode(answer), cat: str(raw.cat, 10).trim() };
    if (!out.cat) delete out.cat;
    var tries = Array.isArray(raw.tries) ? raw.tries : [];
    out.tries = tries.map(function (t) {
      if (!t || typeof t !== 'object') return null;
      var g = Array.from(str(t.g, 40).trim()).slice(0, 20).join('');
      return g ? { g: g, at: Math.max(0, Math.floor(Number(t.at) || 0)) } : null;
    }).filter(Boolean).slice(-QUIZ_TRIES_MAX);
    if (!out.tries.length) delete out.tries;
    var rs = raw.res;
    if (rs && typeof rs === 'object' && !Array.isArray(rs)) {
      var by = normUser(rs.by), at = Math.floor(Number(rs.at) || 0);
      if (by && at > 0) {
        out.res = { by: by, at: at, n: Math.max(1, Math.min(999, Math.floor(Number(rs.n) || 1))) };
        if (rs.gave) out.res.gave = true;
      }
    }
    return out;
  }
  /* 새 퀴즈(보낼 때). 정답이 비면 null */
  function newNoteQuiz(answer, cat) {
    return normNoteQuiz({ a: quizEncode(answer), cat: cat });
  }
  function quizAnswer(quiz) { return quiz ? quizDecode(quiz.a) : ''; }
  /* v1.9.32: 상대에게 보이는 힌트는 분류(있을 때)만 — 글자 수는 알려 주지 않는다 */
  function quizHint(quiz) {
    return quiz && quiz.cat ? String(quiz.cat) : '';
  }
  /* v1.9.25: 이모티콘 쪽지 — 그림은 stickers.js가 그리고, 쪽지에는 이름('h.love')만 담는다.
     v1.9.29: 고슴도치 h.* 42종 + 예전 'p.roll'(데굴데굴)만 남김. 예전 이름(m.·d.·b.·p.)도 그대로 남겨 두고, 그림이 없으면 화면에서 글로 보인다.
     예전 앱·알림·검색·답장 인용은 text('[이모티콘] 사랑해')로 본다. */
  function normNoteSticker(raw) {
    var v = typeof raw === 'string' ? raw.trim() : '';
    return /^[mdbph]\.[a-z]{2,12}$/.test(v) ? v : '';
  }
  function stickerNoteText(label) {
    var t = String(label == null ? '' : label).replace(/\s+/g, ' ').trim().slice(0, 20);
    return '[이모티콘]' + (t ? ' ' + t : '');
  }
  /* 예전 앱·알림·검색용 글 */
  function quizNoteText(quiz) {
    var q = normNoteQuiz(quiz);
    if (!q) return '';
    if (q.res) return '🎨 그림 퀴즈 — 정답: ' + quizAnswer(q) + (q.res.gave ? '' : ' (' + q.res.by + ' ' + q.res.n + '번 만에 맞힘)');
    var hint = quizHint(q);
    return '🎨 그림 퀴즈' + (hint ? ' (' + hint + ')' : '');
  }
  /* 맞히기 한 번 → { quiz: 다음 상태, ok: 맞혔나 } (이미 끝났거나 빈 답이면 null) */
  function quizGuess(quiz, user, guess, now) {
    var q = normNoteQuiz(quiz);
    var g = Array.from(str(guess, 40).trim()).slice(0, 20).join('');
    if (!q || q.res || !quizClean(g)) return null;
    var at = Math.floor(Number(now) || Date.now());
    var n = (q.tries ? q.tries.length : 0) + 1;
    if (quizClean(g) === quizClean(quizAnswer(q))) {
      q.res = { by: normUser(user) || str(user, 20), at: at, n: n };
      return { quiz: normNoteQuiz(q), ok: true };
    }
    q.tries = (q.tries || []).concat([{ g: g, at: at }]).slice(-QUIZ_TRIES_MAX);
    return { quiz: normNoteQuiz(q), ok: false, n: n };
  }
  function quizGiveUp(quiz, user, now) {
    var q = normNoteQuiz(quiz);
    if (!q || q.res) return null;
    q.res = { by: normUser(user) || str(user, 20), at: Math.floor(Number(now) || Date.now()), n: (q.tries ? q.tries.length : 0) + 1, gave: true };
    return normNoteQuiz(q);
  }
  /* 걸린 시간 '1분 12초' · '40초' · '2시간 5분' */
  function quizDurText(ms) {
    var s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    if (s < 60) return s + '초';
    var m = Math.floor(s / 60);
    if (m < 60) return m + '분' + (s % 60 ? ' ' + (s % 60) + '초' : '');
    var hh = Math.floor(m / 60);
    if (hh < 48) return hh + '시간' + (m % 60 ? ' ' + (m % 60) + '분' : '');
    return Math.floor(hh / 24) + '일';
  }
  function quizWeekStart(ts) {
    var d = new Date(Number(ts) || 0);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // 월요일부터
    return d.getTime();
  }
  /* 그 주(월~일)에 맞힌 문제 수 — upto(맞힌 시각)까지만 센다 → { 이름: n } */
  function quizWeekTally(notes, upto) {
    var end = Math.floor(Number(upto) || 0), start = quizWeekStart(end), out = {};
    (Array.isArray(notes) ? notes : []).forEach(function (it) {
      if (!it || it.deleted || !it.quiz || !it.quiz.res || it.quiz.res.gave) return;
      var at = Number(it.quiz.res.at) || 0;
      if (at < start || at > end) return;
      var by = it.quiz.res.by;
      out[by] = (out[by] || 0) + 1;
    });
    return out;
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
      var rv = normReview(raw.review); // v1.9.50: 사람별 후기(없으면 키를 만들지 않는다)
      if (rv) it.review = rv;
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
      // v1.9.0: 미리 알림 설정·앞으로의 양력 날짜(없으면 키를 만들지 않는다)
      var arm = normAnnRemind(raw.remind);
      if (arm) it.remind = arm;
      var ads = normAnnDates(raw.annDates);
      if (ads) it.annDates = ads;
    } else if (sec === 'bucket') {
      // v1.9.17: 우리 버킷리스트 — 한 줄 제목 · 했어요(done) · 한 날(doneAt) · 적은 사람(by)
      it.title = str(raw.title, 80).trim();
      it.done = !!raw.done;
      var bda = num(raw.doneAt);
      if (it.done && bda) it.doneAt = bda;
      it.by = normUser(raw.by);
    } else if (sec === 'balance') {
      // v1.9.17: 밸런스 게임 고른 것 — 하루·사람마다 한 줄(id 'bal-날짜-사람'), 질문 id(q)와 고른 쪽(a·b)
      var bd0 = parseDateKey(raw.day);
      it.day = bd0 ? keyOf(bd0) : '';
      it.user = normUser(raw.user);
      it.q = str(raw.q, 12).trim();
      it.pick = raw.pick === 'a' || raw.pick === 'b' ? raw.pick : '';
    } else if (sec === 'profile') {
      // v1.9.40: 프로필 — 사진은 Storage 주소만(보드에 data URL을 넣지 않는다 · 전송량)
      it.user = normUser(raw.user);
      it.status = str(raw.status, 200).replace(/[\r\n]+/g, ' ').trim().slice(0, PROFILE_STATUS_MAX).trim();
      var pph = str(raw.photo, PHOTO_URL_MAX_LEN);
      if (isPhotoUrl(pph)) it.photo = pph;
    } else if (sec === 'hearts') {
      // v1.9.43: 달력 하트 — 날짜와 붙인 사람만
      var hd0 = parseDateKey(raw.date);
      it.date = hd0 ? keyOf(hd0) : '';
      it.by = normUser(raw.by);
    } else {
      it.author = normUser(raw.author);
      it.text = str(raw.text, NOTE_TEXT_MAX).trim(); // v1.9.33: 300자 → 1000자
      // v1.8.19: 반응·답장(인용). 없으면 키를 만들지 않아 예전 저장본과 모양이 같다.
      var rx = normReactions(raw.reactions);
      if (hasReactions(rx)) it.reactions = rx;
      var rp = normReplyTo(raw.replyTo);
      if (rp) it.replyTo = rp;
      // v1.8.94: 채팅으로 보낸 내 위치(한 번). 없으면 키를 만들지 않는다.
      var lc = normNoteLoc(raw.loc);
      if (lc) it.loc = lc;
      // v1.9.22: 그림 퀴즈. 없으면 키를 만들지 않는다.
      var qz = normNoteQuiz(raw.quiz);
      if (qz) it.quiz = qz;
      // v1.9.25: 이모티콘(이름만). 없으면 키를 만들지 않는다.
      var sk = normNoteSticker(raw.stk);
      if (sk) it.stk = sk;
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
    if (it.deleted) delete it.review; // v1.9.50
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
    var sections = { shopping: 'name', plans: 'title', anniversaries: 'date', notes: 'text', bucket: 'title', balance: 'pick', profile: 'user', hearts: 'date' };
    Object.keys(sections).forEach(function (sec) {
      // v1.9.17: 버킷리스트·밸런스 게임은 있을 때만 키를 둔다(예전 보드·백업과 모양이 같게)
      if (EXTRA_SECS.indexOf(sec) >= 0 && !(Array.isArray(raw[sec]) && raw[sec].length)) return;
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
        if (keep && sec === 'balance' && !n.deleted && !n.day) keep = false;
        if (keep && sec === 'profile' && n.id !== profileId(n.user)) keep = false; // v1.9.40: 사람마다 한 줄
        if (keep && sec === 'hearts' && n.id !== heartId(n.date)) keep = false; // v1.9.43: 날짜마다 한 줄
        if (!keep) continue;
        list.push(n);
      }
      if (EXTRA_SECS.indexOf(sec) >= 0 && !list.length) return;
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

  /* v1.9.48: 지운 것이 이긴다.
     한쪽이 지웠는데 상대가 그걸 모르고 나중에 반응·체크를 하면, 늦은 쪽(살아 있는 판)이 이겨서
     지운 채팅·할 일이 두 폰에 되살아났다. 한쪽만 지워진 짝이면 지운 판을 남기고, 시각은 둘 중
     늦은 값으로 맞춘다(예전 버전 폰·서버도 이 지운 판을 받아들이게).
     - 지운 뒤에 '새로 만든' 항목(반복 할 일의 같은 회차: createdAt이 다르고 지운 때보다 늦음)은 되살아나는 것이 맞다.
     - 하트·밸런스·프로필은 같은 id를 껐다 켜는 자료라 예전 규칙(늦은 쪽) 그대로.
     돌려주는 값: 지운 판(새 객체) 또는 null(이 규칙과 상관없음) */
  var DELETE_WINS = { shopping: true, plans: true, anniversaries: true, notes: true, bucket: true };
  function deletedWins(sec, a, b) {
    if (!DELETE_WINS[sec] || !a || !b || !!a.deleted === !!b.deleted) return null;
    var dead = a.deleted ? a : b, live = a.deleted ? b : a;
    var dc = num(dead.createdAt), lc = num(live.createdAt), du = num(dead.updatedAt), lu = num(live.updatedAt);
    if (sec !== 'notes' && lc !== dc && lc >= du) return null;
    var out = {};
    Object.keys(dead).forEach(function (k) { out[k] = dead[k]; });
    out.updatedAt = Math.max(du, lu);
    return out;
  }

  function mergeBoards(base, incoming, now) {
    var nowMs = num(now) || Date.now();
    var cutoff = nowMs - TOMBSTONE_DAYS * DAY;
    var merged = emptyBoard();
    ['shopping', 'plans', 'anniversaries', 'notes'].concat(EXTRA_SECS).forEach(function (sec) {
      // v1.9.17: 버킷리스트·밸런스 게임은 어느 쪽에든 있을 때만
      if (EXTRA_SECS.indexOf(sec) >= 0 && !((base && Array.isArray(base[sec]) && base[sec].length) || (incoming && Array.isArray(incoming[sec]) && incoming[sec].length))) return;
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
          var win = deletedWins(sec, prev, item) || (newer ? item : prev); // v1.9.48
          /* v1.8.19: 쪽지 반응은 사용자별로 따로 합친다.
             두 기기가 거의 동시에 서로 다른 반응을 달면 항목 전체는 최신 하나만 남아
             한쪽 반응이 사라졌다. 사용자별 시각(t)으로 고르면 둘 다 남는다. */
          // v1.8.89: '둘 다' 할 일의 사람별 완료도 사람별로 합친다(두 폰이 거의 동시에 체크해도 둘 다 남게).
          if (sec === 'shopping' && win.owner === BOTH && (prev.doneBy || item.doneBy)) {
            var db = mergeDoneBy(prev.doneBy, item.doneBy);
            if (hasDoneBy(db)) { win.doneBy = db; win.done = bothDone(db, win.done); }
          }
          // v1.9.50: 데이트 후기도 사람별로 합친다(한쪽이 제목을 고치는 사이 적은 후기가 사라지지 않게).
          if (sec === 'plans' && !win.deleted && (prev.review || item.review)) {
            var rv = mergeReview(prev.review, item.review);
            if (rv) win = normItem(sec, Object.assign({}, win, { review: rv }));
          }
          // v1.9.0: 기념일의 앞으로 날짜 목록은 날짜 칸이 같을 때 더 멀리 적힌 쪽을 남긴다.
          if (sec === 'anniversaries' && sameAnnDate(prev, item) && (prev.annDates || item.annDates)) {
            var lose = win === item ? prev : item;
            var bestAd = betterAnnDates(win.annDates, lose.annDates);
            if (bestAd && bestAd !== win.annDates) win = normItem(sec, Object.assign({}, win, { annDates: bestAd.slice() })); // 키 순서를 정규형으로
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
      if (EXTRA_SECS.indexOf(sec) >= 0 && !out.length) return;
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
    ['shopping', 'plans', 'anniversaries', 'notes'].concat(EXTRA_SECS).forEach(function (sec) {
      if (!b[sec]) return;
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
  // v1.9.17: '오늘'(today)을 맨 앞에. 설정은 아래 탭에서 빠지고 오늘 탭 ⚙로 들어가지만 주소·기억은 그대로.
  var TABS = ['today', 'shopping', 'plans', 'ann', 'notes', 'settings'];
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
    anniv: 'ann', anniversary: 'ann',
    home: 'today', play: 'today'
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

  /* ---------- 데이트 후기 (v1.9.50) ----------
     review = { 모고도리: { text: 한 줄 소감, again: 또 갈래요, t: 적은 시각 }, 도리: {…} }
     - 사람마다 따로 적고 따로 합친다(두 폰에서 거의 동시에 적어도 둘 다 남게). 비운 것도 시각과 함께 남아 되살아나지 않는다.
     - 아무도 안 적었으면 키를 만들지 않아 예전 저장본·백업과 모양이 같다. */
  var REVIEW_MAX = 60;
  function normReview(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var out = {}, any = false;
    USERS.forEach(function (u) {
      var v = raw[u];
      if (!v || typeof v !== 'object') return;
      var t = Math.floor(num(v.t));
      if (!isFinite(t) || t <= 0 || t > MAX_T) return;
      out[u] = { text: str(v.text, REVIEW_MAX).trim(), again: v.again === true, t: t };
      any = true;
    });
    return any ? out : null;
  }
  function mergeReview(a, b) {
    var A = normReview(a) || {}, B = normReview(b) || {}, out = {};
    USERS.forEach(function (u) {
      var x = A[u], y = B[u];
      if (!x || !y) { if (x || y) out[u] = x || y; return; }
      out[u] = y.t > x.t || (y.t === x.t && canonical(y) > canonical(x)) ? y : x;
    });
    return normReview(out);
  }
  /* 화면에 보일 후기: [{ user, text, again }] — 다녀온 곳에서만, 적은 사람만 */
  function planReviews(it) {
    var m = it && it.done ? normReview(it.review) || {} : {};
    return USERS.filter(function (u) { return m[u] && (m[u].text || m[u].again); })
      .map(function (u) { return { user: u, text: m[u].text, again: m[u].again }; });
  }
  /* 또 갈 곳: 다녀왔고 한 사람이라도 '또 갈래요' */
  function wantAgain(it) { return planReviews(it).some(function (r) { return r.again; }); }

  /* 데이트 필터: all | todo(갈 곳) | done(다녀온 곳) | again(또 갈 곳, v1.9.50) */
  function filterPlans(list, filter) {
    var f = (filter === 'todo' || filter === 'done' || filter === 'again') ? filter : 'all';
    return (list || []).filter(function (x) {
      if (!x || x.deleted) return false;
      if (f === 'all') return true;
      if (f === 'done') return !!x.done;
      if (f === 'again') return wantAgain(x);
      return !x.done;
    });
  }

  /* ================= 채팅에서 담기 (v1.9.50) =================
     채팅 글에서 할 일·데이트 칸을 미리 채운다. AI나 바깥 서버 없이 폰 안에서 규칙으로만 한다.
     - 말투는 바꾸지 않는다('~하기'로 고치면 어색하거나 뜻이 빠진다). 날짜·시간·담당만 문장에서 빼내 각자 칸에 넣는다.
     - 날짜는 채팅을 '보낸 날'이 기준이다('내일' = 보낸 날의 다음 날). '주말'처럼 하루로 정해지지 않으면 비워 둔다.
     - 결과는 저장 전에 사람이 보고 고치는 초안이다. 그래서 애매하면 건드리지 않는다. */
  var PICK_DAYS = '일월화수목금토';
  var PICK_TAIL = '(?:까지는|까지|에는|부터|에|은|는|날)?(?=[\\s,]|$)';
  var PICK_HEAD = /^(?:자기야|여보야|여보|오빠|도리야|모고도리야|모고야|아 ?맞다|맞다|아|앗|참|근데|그리고|그럼|그러면|혹시|있잖아|저기|우리|내가|나는|난|나)[\s,]+/;
  var PICK_NOISE = /^(?:아 ?맞다|맞다|아|앗|헐|참|음|오|와|자기야|여보|도리야|모고도리야|고마워|고마웡|땡큐|알겠지|알았지|알았어|오케이|응|엉|네|넵|미안|사랑해|부탁해)$/;

  function pickOneLine(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  /* 끝 글자의 받침이 ㄹ인지(갈·할·볼) */
  function pickEndsL(s) {
    var c = s.charCodeAt(s.length - 1) - 0xAC00;
    return c >= 0 && c <= 11171 && c % 28 === 8;
  }
  /* 주소·이모지·ㅋㅋ·~!를 걷어 내고 문장으로 나눈다 */
  function pickSentences(text) {
    return String(text || '')
      .replace(/https?:\/\/\S+/g, '\n')
      .replace(/(\d)\s*~\s*(\d)/g, '$1-$2') // 7~8시
      .replace(/[\uD83C-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u200D\u20E3\u2661]/g, ' ')
      .replace(/[\u3131-\u318E]+|[~!^]+|…|\.{2,}|\?+|\.(?=\s|$)/g, '\n') // ㅋㅋ·ㅠㅠ·~·!·?도 문장 끝
      .split('\n').map(function (x) { return pickOneLine(x).replace(/^[,.\s]+|[,.\s]+$/g, ''); })
      .filter(function (x) { return !!x && !PICK_NOISE.test(x); });
  }

  /* 문장 끝을 보고: ask 부탁(~해줘) · me 내가 함(~할게) · we 같이(~하자·~할까) · must 해야 함 */
  function pickKind(s) {
    var u = s.replace(/요$/, '');
    if (/(?:줘|줄래|주라|주셈|주삼|주세|줄 ?수 ?있(?:어|나)|부탁(?:해|할게|드려)?|챙겨|사 ?와|가져 ?와|갖고 ?와|가져 ?가|해 ?놔|(?:하지|잊지|까먹지) ?마)$/.test(u)) return 'ask';
    if (/줄까$/.test(u)) return 'me';
    if (/게$/.test(u) && pickEndsL(u.slice(0, -1))) return 'me';
    if (/[까래]$/.test(u) && pickEndsL(u.slice(0, -1))) return 'we';
    if (/[가-힣]자$/.test(u) && !/(?:피자|과자|의자|혼자|남자|여자|감자|모자|상자|그림자|각자|액자|탁자|유자|환자|부자)$/.test(u)) return 'we';
    if (/야 ?(?:돼|되|해|하는데|되는데|지|겠다|겠어|함|됨)$/.test(u)) return 'must';
    return '';
  }

  /* 이 문장의 날짜·시간. 빼내도 말이 되는 꼴(끝이 '까지·에' 등)만 글에서 지운다. */
  function pickWhen(sentence, sentAt) {
    var base = todayKey(sentAt), bp = parseDateKey(base);
    var out = { text: sentence, day: '', time: '' };
    if (!bp || /매주|매달|매월|매일|마다/.test(sentence)) return out; // 되풀이되는 일은 하루로 정하지 않는다
    var t = ' ' + sentence + ' ';
    function take(core, use) {
      var m = new RegExp('(^|[\\s,(])' + core).exec(t);
      if (!m || /(?:지난|저번) ?(?:주|달)? ?$/.test(t.slice(0, m.index + m[1].length))) return false;
      if (!use(m.slice(2))) return false;
      var from = m.index + m[1].length, rest = t.slice(from + m[0].length - m[1].length);
      var tail = new RegExp('^' + PICK_TAIL).exec(rest);
      if (tail) t = t.slice(0, from) + ' ' + rest.slice(tail[0].length);
      return true;
    }
    function monthDay(mo, d) {
      var y = bp.y, k = y + '-' + pad2(mo) + '-' + pad2(d);
      if (parseDateKey(k) && k < base) k = (y + 1) + '-' + pad2(mo) + '-' + pad2(d);
      if (!parseDateKey(k)) return false;
      out.day = k;
      return true;
    }
    var WD = '(?: ?(?:\\([' + PICK_DAYS + ']\\)|[' + PICK_DAYS + '](?:요일|욜)))?';
    take('(\\d{1,2})일 ?(?:뒤|후)', function (g) { out.day = addDaysKey(base, +g[0]); return true; })
      || take('(이번|다음|담) ?달 ?(\\d{1,2})일' + WD, function (g) {
        var next = g[0] !== '이번', k = (next && bp.m === 12 ? bp.y + 1 : bp.y) + '-' + pad2(next ? bp.m % 12 + 1 : bp.m) + '-' + pad2(+g[1]);
        if (!parseDateKey(k) || k < base) return false;
        out.day = k;
        return true;
      })
      || take('(\\d{1,2})월 ?(\\d{1,2})일' + WD, function (g) { return monthDay(+g[0], +g[1]); })
      || take('(\\d{1,2})/(\\d{1,2})(?![\\d/])' + WD, function (g) { return monthDay(+g[0], +g[1]); })
      || take('(\\d{1,2})일(?=까지|에(?! ?한)|날| ?\\([' + PICK_DAYS + ']\\)| ?[' + PICK_DAYS + ']요일)' + WD, function (g) {
        var mo = bp.m, d = +g[0];
        if (d < bp.d) mo = mo === 12 ? 1 : mo + 1;
        return monthDay(mo, d);
      })
      || take('(다다음 ?주|다음 ?주|담 ?주|이번 ?주|다음|이번)? ?([' + PICK_DAYS + '])(?:요일|욜)', function (g) {
        var q = (g[0] || '').replace(' ', ''), wd = PICK_DAYS.indexOf(g[1]), now = weekdayOfKey(base), k;
        if (q && q !== '이번') { // 주는 월요일부터
          var week = q === '이번주' ? 0 : q === '다다음주' ? 14 : 7;
          k = addDaysKey(base, week - (now + 6) % 7 + (wd + 6) % 7);
        } else {
          k = addDaysKey(base, (wd - now + 7) % 7 || (q ? 0 : 7));
        }
        if (k < base) return false; // '이번 주 월요일'이 이미 지났다
        out.day = k;
        return true;
      })
      || take('(오늘(?!의|따라)|내일모레|낼모레|모레|내일|낼(?=[\\s까])|글피)', function (g) {
        out.day = addDaysKey(base, { '오늘': 0, '내일': 1, '낼': 1, '글피': 3 }[g[0]] === undefined ? 2 : { '오늘': 0, '내일': 1, '낼': 1, '글피': 3 }[g[0]]);
        return true;
      });

    var early = /깨워|일어나|기상|출근|아침/.test(sentence);
    var PART = '(?:(오전|오후|아침|점심|낮|저녁|밤|새벽)(?:에)? ?)?';
    var said = out.day;
    function clock(part, hh, mm) {
      if (hh > 24 || mm > 59) return false;
      var sent = new Date(sentAt), nowHM = pad2(sent.getHours()) + ':' + pad2(sent.getMinutes());
      var day = said || base, h = hh;
      if (part === '밤' && (h === 12 || h < 5)) { h = h % 12; day = addDaysKey(day, 1); } // 밤 12시 = 다음 날 0시
      else if (part === '저녁' && h === 12) { h = 0; day = addDaysKey(day, 1); }
      else if (/오후|저녁|밤|낮|점심/.test(part || '') && h < 12 && !(/낮|점심/.test(part) && h > 9)) h += 12;
      else if ((part === '오전' || part === '새벽') && h === 12) h = 0;
      else if (!part && h > 0 && h < 9 && !early) h += 12; // 그냥 '7시'는 저녁
      if (h === 24) { h = 0; day = addDaysKey(day, 1); }
      var hm = pad2(h) + ':' + pad2(mm);
      if (day === base && hm <= nowHM) {
        if (!part && !early && h < 12 && pad2(h + 12) + ':' + pad2(mm) > nowHM) hm = pad2(h + 12) + ':' + pad2(mm);
        else if (!said) day = addDaysKey(day, 1); // 밤 11시에 '7시에 깨워줘' = 내일
      }
      out.day = day; out.time = hm;
      return true;
    }
    take(PART + '(\\d{1,2})(?: ?- ?\\d{1,2})? ?시(?!간)(?: ?(\\d{1,2}) ?분| ?(반)(?=[\\s에쯤까부은]))?(?: ?(?:쯤|정도|경))?', function (g) {
      return clock(g[0], +g[1], g[3] ? 30 : +(g[2] || 0));
    }) || take(PART + '(\\d{1,2}):(\\d{2})(?!\\d)(?: ?(?:쯤|정도|경))?', function (g) { return clock(g[0], +g[1], +g[2]); });

    out.text = pickOneLine(t.replace(/\s+,/g, ','));
    return out;
  }

  function pickMain(text, sentAt) {
    var list = pickSentences(text).map(function (s) {
      var w = pickWhen(s, sentAt), kind = pickKind(w.text) || pickKind(s);
      return { raw: s, text: w.text, day: w.day, time: w.time, kind: kind, score: (kind ? 2 : 0) + (w.day ? 1 : 0) };
    });
    var best = null;
    list.forEach(function (x) { if (!best || x.score > best.score) best = x; });
    return { best: best, list: list };
  }
  function pickStripHead(s) {
    for (var i = 0; i < 3 && PICK_HEAD.test(s); i++) s = s.replace(PICK_HEAD, '');
    return s;
  }

  /* 할 일 초안: { name, owner, memo, remind: 'YYYY-MM-DDTHH:MM' 또는 '' } */
  function chatToTodo(text, author, sentAt, now) {
    var at = num(sentAt) || Date.now(), nowMs = num(now) || Date.now();
    var picked = pickMain(text, at), b = picked.best, who = normUser(author);
    var out = { name: '', owner: '아무나', memo: '', remind: '' };
    if (!b) return out;
    var full = pickOneLine(text);
    out.name = (pickStripHead(b.text) || b.raw).slice(0, 80).trim();
    // 주소가 있거나, 할 말이 더 있던 글('…가야 돼. 보험증도 챙겨줘')이면 잃는 말이 없게 원래 글을 메모로
    var more = picked.list.some(function (x) { return x !== b && !!x.kind; });
    if (more || /https?:\/\//.test(full) || b.text.length > 80) out.memo = full.slice(0, 120).trim();
    if (b.kind === 'ask') out.owner = who === USERS[0] ? USERS[1] : USERS[0];
    else if (b.kind === 'me' || /(?:^|\s)내가\s|^(?:나|난|나는)\s/.test(b.raw)) out.owner = who;
    else if (b.kind === 'we' || /(?:^|\s)(?:우리|같이|둘이)(?=\s|$)/.test(b.raw)) out.owner = BOTH;
    if (b.day) {
      var today = todayKey(nowMs), hm = new Date(nowMs), nowHM = pad2(hm.getHours()) + ':' + pad2(hm.getMinutes());
      var time = b.time || (b.day === today && nowHM >= '09:00' ? '18:00' : '09:00'); // 시간이 없으면 아침 9시, 오늘 것인데 지났으면 저녁 6시
      if (b.day > today || (b.day === today && time > nowHM)) out.remind = b.day + 'T' + time;
      else if (b.day === today) out.name = (pickStripHead(b.raw) || b.raw).slice(0, 80).trim(); // 오늘 것인데 시각이 지났다: '오늘'을 이름에 남긴다
    }
    return out;
  }

  /* 링크 미리보기 제목에서 사이트 이름을 뗀다('어니언 성수 | 카카오맵' → '어니언 성수'). 사이트 이름뿐이면 '' */
  function pickLinkTitle(v) {
    var SITE = '(?:카카오 ?맵|카카오 ?지도|네이버 ?(?:지도|플레이스|블로그|예약|카페)?|Naver Map|NAVER|Instagram|인스타그램|YouTube|Google Maps|망고플레이트|캐치테이블)';
    var s = pickOneLine(v).replace(new RegExp('\\s*[|:·\\-–—]\\s*' + SITE + '\\s*$', 'i'), '').trim();
    return new RegExp('^' + SITE + '(?: 동영상)?$', 'i').test(s) ? '' : s.slice(0, 80).trim();
  }

  /* 데이트 제목: '~에 가자'를 떼고 장소·할 것만 남긴다 */
  function pickPlanTitle(s) {
    var u = pickOneLine(s.replace(/요$/, '').replace(/까 ?말까$/, '까').replace(/(^|\s)(?:(?:이번|다음) ?주말(?:에|엔)?|주말(?:에|엔)|(?:다음|이번|담) ?주(?:에|엔)?|나중에|언젠가|조만간|다음에|이번에는?|이번엔)(?=\s)/g, ' '));
    var ADV = '(?:(?:한 ?번|꼭|같이|또|다시|진짜|제발|좀|언제)\\s+)*';
    var GO = '가 ?(?:보)?자|가(?=$)|갈까|가 ?볼까|갈래|가 ?볼래|가 ?(?:보)?고 ?싶(?:다|어|은데|네|음)|가야지|가 ?봐야지|가야겠다|가 ?봐야겠다|가면 좋겠다|가 ?보면 좋겠다|가는 ?거 어때|가 ?보는 ?거 어때|어때';
    var m = new RegExp('^(?:(.*?)\\s)??(?:(\\S+?)러\\s*)?' + ADV + '(?:' + GO + ')$').exec(u);
    var t = u;
    if (m) {
      var eat = m[2] && m[2] !== '놀' && m[2] !== '하'; // '놀러·하러 가자'는 그 앞말만
      t = pickOneLine((m[1] || '').replace(/(^|\s)같이(?=\s|$)/g, ' ')) + (eat ? ' ' + m[2].replace(/(.)으$/, '$1') + '기' : '');
      t = pickOneLine(t).replace(new RegExp('(?:\\s+(?:한 ?번|꼭|같이|또|다시|진짜|좀|언제))+$'), '');
      if (!eat) t = t.replace(/([가-힣A-Za-z0-9])(?:으로|에)$/, '$1');
    } else if (pickKind(u) === 'we') {
      if (/자$/.test(u)) t = u.slice(0, -1) + '기';
      else {
        var st = u.slice(0, -1); // '까·래' 앞
        t = /(?:만들|놀)$/.test(st) ? st + '기'
          : /[가-힣]을$/.test(st) ? st.slice(0, -1) + '기'
          : st.slice(0, -1) + String.fromCharCode(st.charCodeAt(st.length - 1) - 8) + '기';
      }
    } else {
      t = u.replace(/고 ?싶(?:다|어|은데|네|음)$/, '기').replace(/만나$/, '만나기');
    }
    t = pickOneLine(t);
    if (/^(?:보|만나)기$/.test(t)) return '만나기';
    return /^(?:여기|거기|저기|이거|요기|이곳)(?:도|에|로|는)?$|^가기$/.test(t) ? '' : t;
  }

  /* 데이트 초안: { title, when, memo } — linkTitle은 그 채팅 링크의 미리보기 제목(있으면) */
  function chatToPlan(text, sentAt, now, linkTitle) {
    var at = num(sentAt) || Date.now(), today = todayKey(num(now) || Date.now());
    var picked = pickMain(text, at), b = picked.best;
    var out = { title: '', when: '', memo: '' };
    var link = pickLinkTitle(linkTitle), full = pickOneLine(text);
    if (b) {
      out.title = pickPlanTitle(pickStripHead(b.text) || b.raw).slice(0, 80).trim();
      var day = b.day;
      // '내일 시간 돼? 영화 보러 가자' — 고른 문장에 날짜가 없으면 다른 문장의 앞날을 쓴다
      if (!day) picked.list.forEach(function (x) { if (!day && x.day > todayKey(at)) day = x.day; });
      if (day >= today) out.when = day;
    }
    if (link && (!out.title || /^(?:여기|거기|저기|이거|요기|이곳)/.test(out.title))) out.title = link;
    if (full !== out.title) {
      var url = (/https?:\/\/\S+/.exec(full) || [''])[0];
      // 긴 글이라 잘리면 주소가 깨지지 않게 주소를 남기고 글을 줄인다
      out.memo = full.length > 200 && url && url.length < 190 ? pickOneLine(full.replace(url, ' ')).slice(0, 199 - url.length) + ' ' + url : full.slice(0, 200).trim();
    }
    return out;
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

  /* ---------- 오늘의 질문 (v1.9.1) ----------
     질문 목록은 앱 안에 있고, '오늘 무슨 질문인지'는 날짜만으로 정한다(두 폰이 서버 없이 같은 질문).
       · 시작일(QA_START)부터 하루에 하나씩 QA_ORDER 순서로 돈다. 첫 주는 ⭐ 질문, 그다음은 분류를 번갈아.
       · 새해·설날·추석·계절·연말, 결혼기념일·생일(기념일 탭)에는 그날 질문(QA_SPECIAL)이 먼저 나온다.
       · 종교 기념일 질문은 넣지 않는다(tests/test_core.py가 단어를 걸러 본다).
     답은 서버 표 couple_answers(schema.sql 18)에 사람별로 한 행씩 둔다. */
  var QA_START = '2026-12-05';
  var QA_CATS = ["우리의 시작", "결혼·신혼", "요즘 우리", "고마움·마음", "취향", "음식", "여행·데이트", "어린 시절·나", "미래·버킷리스트", "상상·밸런스 게임", "가볍게", "우리 집·생활 습관", "둘이서 해 보기"];
  /* [분류 번호, 질문, 첫 주에 먼저(1)] — 순서를 바꾸지 말고 끝에만 더한다(질문 id = 'q' + 자리) */
  var QA_LIST = [
    [0, "처음 만난 날, 서로의 첫인상은 어땠어?", 1],
    [0, "나한테 처음 반한 순간이 언제야?"],
    [0, "우리 첫 데이트에서 제일 기억나는 장면은?"],
    [0, "사귀자고 했을 때(들었을 때) 어떤 기분이었어?"],
    [0, "연애 초반에 나한테 잘 보이려고 했던 행동이 있어?"],
    [0, "연애할 때 제일 설렜던 날은?"],
    [0, "처음 손잡았던 날 기억나?"],
    [0, "연애할 때 가장 크게 싸운 일은 뭐였어? 지금 생각하면?"],
    [0, "처음 \"이 사람이랑 결혼하겠다\" 생각한 순간은?"],
    [0, "연애 시절 나한테 받은 선물 중 제일 기억나는 건?"],
    [0, "연애할 때 우리만의 데이트 코스가 있었다면?"],
    [0, "처음 내 친구들을 만났을 때 어땠어?"],
    [0, "연애 때 내가 했던 말 중 아직도 기억나는 말은?"],
    [0, "우리가 처음 같이 본 영화(드라마) 기억나?"],
    [0, "연애 초반에 몰랐다가 나중에 알게 된 내 모습은?"],
    [0, "처음 만난 날로 돌아간다면 나한테 뭐라고 말해 줄래?"],
    [0, "우리 연애를 영화 제목으로 지으면?"],
    [0, "연애할 때 가장 오래 통화했던 날 기억나?"],
    [0, "처음 나한테 \"사랑해\"라고 했던(들었던) 순간은?"],
    [0, "연애 시절 가장 웃겼던 에피소드는?"],
    [0, "우리가 처음 같이 간 여행지는 어땠어?"],
    [0, "연애할 때 몰래 준비했던 이벤트가 있어?"],
    [0, "연애 시절과 지금, 내가 제일 달라진 점은?"],
    [0, "우리 연애에서 다시 해 보고 싶은 데이트는?"],
    [0, "우리가 안 만났다면 지금 뭐 하고 있을 것 같아?"],
    [1, "프러포즈 하던(받던) 날, 기억나는 장면 하나만 말해 줘", 1],
    [1, "결혼식 날 가장 기억에 남는 순간은?"],
    [1, "결혼 준비하면서 제일 힘들었던 건?"],
    [1, "결혼 준비할 때 제일 재밌었던 건?"],
    [1, "결혼하고 나서 처음 \"아, 우리 부부구나\" 느낀 순간은?"],
    [1, "같이 살면서 처음 알게 된 내 습관은?"],
    [1, "신혼집에서 제일 좋아하는 공간은?"],
    [1, "결혼 전에 걱정했는데 막상 괜찮았던 것은?"],
    [1, "결혼 전엔 몰랐는데 결혼해서 좋은 점 하나는?"],
    [1, "우리 집만의 규칙이 있다면 뭐가 있을까?"],
    [1, "신혼여행에서 제일 좋았던 순간은?"],
    [1, "결혼식을 다시 한다면 바꾸고 싶은 것 하나는?"],
    [1, "결혼하고 생긴 새로운 취미나 습관이 있어?"],
    [1, "처음 같이 장 봤던 날 기억나?"],
    [1, "같이 산 물건 중에 제일 잘 산 건?"],
    [1, "결혼하고 나서 내가 제일 고마웠던 날은?"],
    [1, "결혼생활을 한 단어로 표현하면?"],
    [1, "우리 부부를 동물에 비유하면?"],
    [1, "결혼하고 가장 많이 웃었던 날은?"],
    [1, "결혼하고 처음 같이 맞은 휴일은 뭐 하고 보냈어?"],
    [1, "결혼기념일에 꼭 하고 싶은 우리만의 전통은?"],
    [1, "결혼 전 나에게 해 주고 싶은 조언은?"],
    [1, "결혼하고 나서 내가 제일 의지가 됐던 순간은?"],
    [1, "우리 집에 손님이 온다면 꼭 자랑하고 싶은 것은?"],
    [1, "10년 뒤 오늘, 우리 결혼생활은 어떤 모습일까?"],
    [2, "요즘 하루 중 제일 좋아하는 시간은?", 1],
    [2, "이번 주에 제일 웃겼던 일은?"],
    [2, "요즘 나랑 같이 하고 싶은 게 있어?"],
    [2, "요즘 제일 피곤한 이유는?"],
    [2, "오늘 하루를 점수로 매기면 몇 점? 이유는?"],
    [2, "요즘 빠져 있는 것(음식·노래·영상)은?"],
    [2, "이번 주말에 하고 싶은 것 딱 하나는?"],
    [2, "요즘 나한테 제일 듣고 싶은 말은?"],
    [2, "요즘 혼자만의 시간이 충분해?"],
    [2, "이번 달에 제일 잘한 일은?"],
    [2, "요즘 걱정되는 게 있다면?"],
    [2, "요즘 우리 대화가 충분하다고 느껴?"],
    [2, "요즘 우리 집에서 바꾸고 싶은 것 하나는?"],
    [2, "이번 주에 나한테 서운했던 거 있어? (솔직하게)"],
    [2, "요즘 내가 제일 멋있어(예뻐) 보였던 순간은?"],
    [2, "요즘 제일 자주 하는 생각은?"],
    [2, "오늘 아침에 눈뜨자마자 무슨 생각 했어?"],
    [2, "요즘 가장 갖고 싶은 것은?"],
    [2, "최근에 새로 배우고 싶어진 게 있어?"],
    [2, "요즘 잠은 잘 자?"],
    [2, "이번 달 우리 둘의 목표를 하나 정한다면?"],
    [2, "요즘 직장(일)에서 제일 신경 쓰이는 건?"],
    [2, "요즘 나 덕분에 편해진 게 있다면?"],
    [2, "이번 주에 같이 먹고 싶은 메뉴는?"],
    [2, "요즘 우리 사이를 날씨로 표현하면?"],
    [3, "요즘 나한테 고마웠던 순간 하나는?", 1],
    [3, "내가 해 주면 제일 기분 좋아지는 행동은?"],
    [3, "힘들 때 내가 어떻게 해 주면 좋겠어?"],
    [3, "나한테 사랑받는다고 느끼는 순간은?"],
    [3, "내 말 중에 힘이 됐던 말이 있어?"],
    [3, "나한테 아직 말 못 한 고마운 일이 있어?"],
    [3, "내가 제일 듬직해 보일 때는?"],
    [3, "우리가 서로 닮아 가는 점은?"],
    [3, "나한테 배우고 싶은 점은?"],
    [3, "나의 어떤 점을 제일 자랑하고 싶어?"],
    [3, "싸운 뒤에 내가 어떻게 화해를 청하면 좋겠어?"],
    [3, "나한테 미안했던 일이 있다면?"],
    [3, "내가 모르는 사이에 날 위해 해 준 일이 있어?"],
    [3, "나랑 있을 때 제일 편한 순간은?"],
    [3, "칭찬 하나만 해 줘. 구체적으로!"],
    [3, "나한테 위로받았던 기억이 있어?"],
    [3, "내가 꼭 알아줬으면 하는 너의 노력은?"],
    [3, "서운할 때 어떻게 말해 주면 좋겠어?"],
    [3, "우리 관계에서 제일 자랑스러운 점은?"],
    [3, "나를 한 문장으로 소개한다면?"],
    [3, "오늘 나한테 하고 싶은 말 한마디는?"],
    [3, "내가 아플 때 제일 해 주고 싶은 건?"],
    [3, "\"이 사람이라 다행이다\" 느낀 순간은?"],
    [3, "나한테 듣고 감동받은 말은?"],
    [3, "내가 웃을 때 어떤 기분이 들어?"],
    [4, "요즘 제일 자주 듣는 노래는?"],
    [4, "인생 영화 하나만 꼽는다면?"],
    [4, "다시 보고 싶은 드라마는?"],
    [4, "아침형이야, 저녁형이야?"],
    [4, "제일 좋아하는 계절과 이유는?"],
    [4, "비 오는 날 하고 싶은 것은?"],
    [4, "선물 받을 때 제일 기분 좋은 종류는?"],
    [4, "집에서 제일 좋아하는 자리는?"],
    [4, "좋아하는 향기는?"],
    [4, "제일 좋아하는 색은? 요즘도 같아?"],
    [4, "여행 가면 계획형이야, 즉흥형이야?"],
    [4, "쉬는 날 이상적인 하루 일정은?"],
    [4, "혼자 있을 때 주로 뭐 해?"],
    [4, "좋아하는 옷 스타일은?"],
    [4, "운동 중에 해 보고 싶은 건?"],
    [4, "가장 좋아하는 시간대는?"],
    [4, "바다파야, 산파야?"],
    [4, "좋아하는 꽃이 있어?"],
    [4, "카페 가면 늘 시키는 메뉴는?"],
    [4, "요즘 꽂힌 유튜브(채널)는?"],
    [4, "제일 좋아하는 동물은?"],
    [4, "책 한 권 추천한다면?"],
    [4, "노래방 18번은?"],
    [4, "좋아하는 날씨는?"],
    [4, "사진 찍히는 거 좋아해, 찍는 거 좋아해?"],
    [5, "평생 한 가지 음식만 먹는다면?", 1],
    [5, "내가 해 준 음식 중 제일 맛있었던 건?"],
    [5, "우리 단골집 중 최고는?"],
    [5, "어릴 때 엄마(아빠)가 해 주던 음식 중 그리운 건?"],
    [5, "기분 안 좋을 때 땡기는 음식은?"],
    [5, "야식으로 제일 좋아하는 건?"],
    [5, "못 먹는(싫어하는) 음식은?"],
    [5, "같이 배워 보고 싶은 요리는?"],
    [5, "마지막 만찬을 고른다면?"],
    [5, "짜장 vs 짬뽕, 그리고 이유는?"],
    [5, "라면 끓일 때 꼭 넣는 재료는?"],
    [5, "다음 기념일에 먹고 싶은 코스는?"],
    [5, "집밥 중 제일 자신 있는 메뉴는?"],
    [5, "해외 음식 중 다시 먹고 싶은 건?"],
    [5, "디저트 하나만 고른다면?"],
    [5, "매운 거 어디까지 먹을 수 있어?"],
    [5, "아침밥 먹는 파야 안 먹는 파야?"],
    [5, "우리 집 냉장고에 늘 있었으면 하는 것은?"],
    [5, "둘이서 맛집 투어 간다면 어느 지역?"],
    [5, "술 마시면 제일 땡기는 안주는?"],
    [5, "둘이 처음 같이 해 먹은 요리는 뭐였지?"],
    [5, "우리 집 대표 메뉴를 하나 정한다면?"],
    [5, "배달 앱에서 제일 자주 시키는 메뉴는?"],
    [5, "편의점에서 꼭 사는 조합이 있어?"],
    [5, "비 오는 날엔 파전? 아니면 다른 거?"],
    [6, "지금 당장 떠날 수 있다면 어디로 가고 싶어?", 1],
    [6, "우리 여행 중 최고의 순간은?"],
    [6, "다시 가고 싶은 여행지는?"],
    [6, "국내에서 꼭 같이 가 보고 싶은 곳은?"],
    [6, "해외에서 꼭 가 보고 싶은 나라는?"],
    [6, "여행 가서 제일 중요하게 생각하는 건? (숙소·음식·풍경)"],
    [6, "우리 여행 중 제일 고생한 날은?"],
    [6, "캠핑 vs 호텔?"],
    [6, "한 달 살기 해 보고 싶은 곳은?"],
    [6, "다음 데이트 때 해 보고 싶은 것은?"],
    [6, "동네에서 같이 가 보고 싶은 곳은?"],
    [6, "비 오는 날 데이트 코스를 짠다면?"],
    [6, "둘이서 하는 하루 여행 코스를 짜 줘"],
    [6, "여행 사진 중 제일 좋아하는 사진은?"],
    [6, "기차 여행 vs 자동차 여행?"],
    [6, "여행지에서 사 온 물건 중 제일 아끼는 건?"],
    [6, "신혼여행지를 다시 고른다면?"],
    [6, "한 번쯤 해 보고 싶은 액티비티는?"],
    [6, "최고의 야경을 본 곳은?"],
    [6, "같이 보고 싶은 공연(콘서트·뮤지컬)은?"],
    [6, "여행 가면 꼭 하는 루틴이 있어?"],
    [6, "일출 보러 가기 vs 늦잠 자기?"],
    [6, "계절마다 가고 싶은 곳을 하나씩 꼽는다면?"],
    [6, "집에서 하는 데이트로 해 보고 싶은 것은?"],
    [6, "버킷리스트 여행 1순위는?"],
    [7, "어릴 때 꿈은 뭐였어?"],
    [7, "어린 시절 제일 행복했던 기억은?"],
    [7, "학창 시절 별명은?"],
    [7, "어릴 때 제일 좋아했던 놀이는?"],
    [7, "처음 번 돈으로 뭐 했어?"],
    [7, "학창 시절 제일 좋아했던 과목은?"],
    [7, "어릴 때 혼났던 기억 중 웃긴 건?"],
    [7, "첫 휴대폰 기억나?"],
    [7, "어릴 때 살던 동네는 어떤 곳이었어?"],
    [7, "어릴 때 제일 좋아했던 만화는?"],
    [7, "나를 가장 많이 바꾼 경험은?"],
    [7, "지금의 나를 만든 사람 한 명은?"],
    [7, "10대의 나에게 한마디 해 준다면?"],
    [7, "학창 시절 가장 기억에 남는 선생님은?"],
    [7, "어릴 때 무서워했던 것은?"],
    [7, "처음 혼자 여행 갔던 기억은?"],
    [7, "어릴 때 가족과의 추억 중 하나만 말해 줘"],
    [7, "내가 모르는 너의 흑역사 하나는?"],
    [7, "학창 시절 가장 친했던 친구는 지금 뭐 해?"],
    [7, "어렸을 때 갖고 싶었는데 못 가졌던 것은?"],
    [7, "지금까지 가장 용기 냈던 일은?"],
    [7, "스스로 제일 자랑스러운 순간은?"],
    [7, "인생에서 가장 힘들었던 시기와 이겨낸 방법은?"],
    [7, "내가 제일 잘하는 것과 못하는 것은?"],
    [7, "다시 태어나도 지금의 나로 살고 싶어?"],
    [8, "10년 뒤 우리는 어디에서 어떻게 살고 있을까?", 1],
    [8, "올해 안에 같이 꼭 해 보고 싶은 것은?"],
    [8, "죽기 전에 꼭 해 보고 싶은 것 세 가지는?"],
    [8, "같이 배워 보고 싶은 것은?"],
    [8, "노년에 살고 싶은 집은?"],
    [8, "5년 뒤 나에게 편지를 쓴다면 첫 문장은?"],
    [8, "우리 둘이 같이 이루고 싶은 목표는?"],
    [8, "은퇴하면 제일 먼저 하고 싶은 것은?"],
    [8, "언젠가 꼭 키우고 싶은 것(식물·동물)은?"],
    [8, "우리 집에 꼭 있었으면 하는 공간은?"],
    [8, "같이 도전해 보고 싶은 대회나 기록은?"],
    [8, "다음 결혼기념일엔 뭘 할까?"],
    [8, "할머니·할아버지가 된 우리는 어떤 모습일까?"],
    [8, "같이 모으고 싶은 것(사진·물건)은?"],
    [8, "1년 동안 쉴 수 있다면 뭘 할래?"],
    [8, "새로 시작하고 싶은 일이나 직업이 있어?"],
    [8, "언젠가 살아 보고 싶은 도시는?"],
    [8, "우리 둘만의 버킷리스트 1번을 정한다면?"],
    [8, "내년 이맘때 우리는 뭘 하고 있을까?"],
    [8, "함께 남기고 싶은 기록은?"],
    [8, "둘이 같이 운동 목표를 정한다면?"],
    [8, "10년 뒤에도 지키고 싶은 우리 습관은?"],
    [8, "꿈의 자동차가 있다면?"],
    [8, "결혼 10주년에는 무엇을 하고 싶어?"],
    [8, "우리 이야기를 책으로 낸다면 마지막 장 제목은?"],
    [9, "평생 여름 vs 평생 겨울?"],
    [9, "투명인간 되기 vs 하늘 날기?"],
    [9, "과거로 가기 vs 미래로 가기?"],
    [9, "하루 동안 서로 몸이 바뀐다면 제일 먼저 할 일은?"],
    [9, "무인도에 세 가지만 가져간다면?"],
    [9, "로또 1등 당첨되면 제일 먼저 할 일은?"],
    [9, "동물과 대화할 수 있다면 어떤 동물이랑?"],
    [9, "하루만 다른 직업을 해 본다면?"],
    [9, "평생 한 계절만 산다면?"],
    [9, "기억 하나를 지울 수 있다면?"],
    [9, "초능력 하나만 고른다면?"],
    [9, "10년 전으로 돌아가면 뭘 바꿀래?"],
    [9, "우리가 드라마 주인공이면 장르는?"],
    [9, "평생 짜장면 무료 vs 평생 치킨 무료?"],
    [9, "바닷가 집 vs 산속 집?"],
    [9, "1년 동안 휴대폰 없이 살면 1억, 할래?"],
    [9, "유명인 한 명과 저녁 먹는다면 누구?"],
    [9, "우리 집이 갑자기 두 배로 커지면 뭘 둘래?"],
    [9, "우리가 학창 시절 같은 반이었다면 어떤 사이였을까?"],
    [9, "시간을 멈출 수 있다면 언제 멈출래?"],
    [9, "매일 같은 옷 입기 vs 매일 같은 음식 먹기?"],
    [9, "하루 동안 아무 나라나 갈 수 있다면?"],
    [9, "좀비가 나타나면 우리 집 생존 전략은?"],
    [9, "둘 중 한 명만 요리 실력 만렙이 된다면 누가?"],
    [9, "우리를 캐릭터로 만들면 어떤 능력을 가졌을까?"],
    [9, "평생 아침형 인간 vs 평생 저녁형 인간?"],
    [9, "말하는 고양이 vs 말하는 강아지, 키운다면?"],
    [9, "1년 내내 여행 다니기 vs 1년 내내 집에서 푹 쉬기?"],
    [9, "마음 읽는 능력 vs 미래 보는 능력?"],
    [9, "평생 노래 못 듣기 vs 평생 영화 못 보기?"],
    [9, "순간이동 하기 vs 하루 48시간 쓰기?"],
    [9, "우리 둘이 같이 무인도에 갇히면 누가 더 오래 버틸까?"],
    [9, "10살로 돌아가기 vs 70살로 미리 가 보기?"],
    [9, "평생 겨울 바다 vs 평생 여름 계곡?"],
    [9, "우주여행 티켓 1장 vs 세계일주 티켓 2장?"],
    [9, "우리가 같이 밴드를 한다면 각자 맡을 악기는?"],
    [9, "아무 동물로 하루 살 수 있다면?"],
    [9, "평생 매운맛만 vs 평생 단맛만?"],
    [9, "유명해지기 vs 아주 부자 되기?"],
    [9, "영화 속 한 장면에 들어갈 수 있다면 어떤 장면?"],
    [9, "꿈을 마음대로 고를 수 있다면 오늘 밤 꿈은?"],
    [9, "휴대폰 1주일 없이 살기 vs 커피 1달 없이 살기?"],
    [9, "우리 집에 비밀의 방이 하나 생긴다면 뭘로 쓸래?"],
    [9, "하루 동안 아무 능력이나 빌릴 수 있다면 누구의 어떤 능력?"],
    [9, "평생 비 오는 도시 vs 평생 바람 부는 도시?"],
    [9, "우리가 요리 경연 대회에 나간다면 대표 메뉴는?"],
    [9, "1년 동안 말 대신 노래로만 말하기 vs 춤으로만 표현하기?"],
    [9, "타임캡슐에 지금 하나만 넣는다면?"],
    [9, "똑같은 하루가 반복된다면 그날 뭘 할래?"],
    [9, "우리 둘의 영화가 나온다면 주인공 배우는 누구로?"],
    [10, "오늘 점심 뭐 먹었어?"],
    [10, "오늘 입은 옷 중 제일 마음에 드는 건?"],
    [10, "지금 기분을 이모지 하나로 표현하면?"],
    [10, "최근에 산 것 중 제일 잘 산 건?"],
    [10, "요즘 내 휴대폰 사진첩에서 제일 많은 사진은?"],
    [10, "오늘 하루 중 가장 맛있었던 것은?"],
    [10, "최근 본 웃긴 영상 하나 공유해 줘"],
    [10, "지금 제일 먹고 싶은 간식은?"],
    [10, "오늘 퇴근(하루 끝) 후에 제일 하고 싶은 것은?"],
    [10, "내 잠버릇 중 제일 웃긴 건?"],
    [10, "요즘 자주 쓰는 말버릇은?"],
    [10, "오늘 날씨에 어울리는 노래는?"],
    [10, "내가 제일 잘 따라 하는 너의 표정은?"],
    [10, "지금 손에 닿는 물건 하나로 나를 표현하면?"],
    [10, "최근에 들은 좋은 소식이 있어?"],
    [10, "이번 주 최고의 순간과 최악의 순간은?"],
    [10, "오늘 나 생각난 순간이 있었어?"],
    [10, "마지막으로 크게 웃은 게 언제야?"],
    [10, "요즘 꽂힌 단어나 유행어는?"],
    [10, "오늘 저녁 메뉴 추천해 줘"],
    [10, "내 휴대폰에 저장된 너의 이름은?"],
    [10, "요즘 제일 자주 보는 앱은?"],
    [10, "오늘 하루 칭찬해 주고 싶은 나의 행동은?"],
    [10, "지금 듣고 있는(듣고 싶은) 노래는?"],
    [10, "자기 전에 꼭 하는 습관은?"],
    [11, "우리 집에서 제일 아끼는 물건은?"],
    [11, "집에 오면 제일 먼저 하는 일은?"],
    [11, "우리 집 인테리어에서 하나만 바꾼다면?"],
    [11, "주말 아침 이상적인 모습은?"],
    [11, "둘 중 누가 더 정리정돈을 잘하는 것 같아?"],
    [11, "자기 전 우리 둘만의 루틴을 만든다면?"],
    [11, "집에 꼭 들이고 싶은 가전이나 가구는?"],
    [11, "우리 집에서 제일 아늑한 시간은?"],
    [11, "이불 정리는 아침에 하는 파야, 안 하는 파야?"],
    [11, "같이 보는 프로그램 중 제일 좋아하는 건?"],
    [11, "집에서 제일 자주 듣는 소리는?"],
    [11, "우리 집 냄새를 표현한다면?"],
    [11, "집에 화분을 하나 들인다면 뭘로?"],
    [11, "리모컨 주도권은 누구한테 있는 것 같아?"],
    [11, "집에서 하는 운동 중 같이 해 보고 싶은 건?"],
    [11, "휴일에 늦잠 자는 사람은 누구?"],
    [11, "우리 집 사진을 한 장 남긴다면 어느 곳?"],
    [11, "같이 사는 게 제일 좋은 순간은?"],
    [11, "우리 집 창밖 풍경 중 제일 좋은 때는?"],
    [11, "우리 집에 이름을 붙인다면?"],
    [12, "오늘 서로에게 칭찬 세 가지씩 해 볼까? 먼저 너부터!"],
    [12, "이번 주에 같이 산책할 시간을 정한다면 언제?"],
    [12, "서로에게 손편지 쓴다면 첫 줄은?"],
    [12, "이번 주말 데이트를 내가 짠다면 원하는 것 하나는?"],
    [12, "오늘 저녁 휴대폰 없이 30분, 뭐 하고 싶어?"],
    [12, "같이 찍고 싶은 사진 콘셉트는?"],
    [12, "둘이 같이 정하는 이달의 노래는?"],
    [12, "오늘 나한테 부탁하고 싶은 거 하나는?"],
    [12, "같이 해 볼 새로운 요리 하나 골라 줘"],
    [12, "이번 달 '우리 날'을 하루 정한다면 언제?"],
    [12, "서로 안마 해 주기, 어디를 해 줬으면 좋겠어?"],
    [12, "같이 볼 영화 한 편을 고른다면?"],
    [12, "오늘 나에게 주고 싶은 작은 선물은?"],
    [12, "같이 도전할 30일 챌린지를 정한다면?"],
    [12, "우리 사진첩에서 다시 보고 싶은 사진 하나 골라 줘"],
    [12, "다음에 같이 가 볼 새 동네는?"],
    [12, "서로의 하루를 3줄로 요약해 보기, 너의 오늘은?"],
    [12, "같이 배워 볼 보드게임이나 게임은?"],
    [12, "내일 아침 나를 깨우는 방법을 정해 줘"],
    [12, "지금 나한테 하고 싶은 행동 하나는? (포옹 같은 거!)"]
  ];
  /* 그날·그 시기에 먼저 나오는 질문(id = 's:' + 키) */
  var QA_SPECIAL = {
    ny1: "올해 우리 부부의 목표 세 가지는?",
    ny2: "작년에 제일 고마웠던 일은?",
    ny3: "올해 꼭 가고 싶은 곳은?",
    seol1: "이번 설에 제일 기대되는 건?",
    seol2: "어릴 때 설날 추억 하나만 말해 줘",
    spring1: "봄에 같이 하고 싶은 것은?",
    spring2: "벚꽃 보러 어디 가고 싶어?",
    summer1: "여름휴가로 가고 싶은 곳은?",
    summer2: "여름에 제일 생각나는 음식은?",
    chu1: "이번 추석에 양가에 해 드리고 싶은 것은?",
    chu2: "추석 연휴에 둘이서 꼭 하고 싶은 것은?",
    fall1: "가을 하면 떠오르는 우리 추억은?",
    fall2: "단풍 구경 가고 싶은 곳은?",
    winter1: "첫눈 오면 뭐 하고 싶어?",
    winter2: "겨울에 제일 좋아하는 간식은?",
    ye1: "올해 우리 부부 10대 뉴스를 꼽는다면?",
    ye2: "올해 서로에게 주는 상 이름은?",
    ye3: "올해 가장 잘한 선택은?",
    ye4: "내년의 우리에게 한마디 해 줘",
    wed1: "결혼하고 1년 동안 제일 행복했던 순간은?",
    wed2: "우리 결혼생활에 점수를 준다면? 이유는?",
    wed3: "앞으로 1년 동안 더 잘하고 싶은 것은?",
    bd1: "올해 생일에 제일 받고 싶은 선물은?",
    bd2: "지난 1년 동안 스스로 가장 칭찬하고 싶은 것은?",
    bd3: "생일 맞은 사람에게 하고 싶은 말은?"
  };

  var QA_SPECIAL_LABEL = {
    ny: '새해', seol: '설날', chu: '추석', spring: '봄', summer: '여름', fall: '가을', winter: '겨울', ye: '연말', wed: '결혼기념일'
  };
  var QA_WEDDING_RE = /결혼/;
  var qaOrderCache = null;
  /* 도는 순서: ⭐ 질문을 먼저, 나머지는 분류를 하나씩 번갈아(같은 분류가 이어서 나오지 않게) */
  function qaOrder() {
    if (qaOrderCache) return qaOrderCache;
    var stars = [], buckets = QA_CATS.map(function () { return []; });
    QA_LIST.forEach(function (q, i) { if (q[2]) stars.push(i); else buckets[q[0]].push(i); });
    /* 분류마다 개수가 달라(밸런스 게임 50개) 단순히 번갈면 끝에 한 분류만 몰린다.
       분류 안에서 j번째 질문을 (j + 0.5) / 개수 자리에 놓고 그 자리 순으로 섞어 고르게 편다. */
    var slots = [];
    buckets.forEach(function (b, c) {
      b.forEach(function (i, j) { slots.push({ i: i, c: c, at: (j + 0.5) / b.length }); });
    });
    slots.sort(function (a, b) { return a.at - b.at || a.c - b.c; });
    qaOrderCache = stars.concat(slots.map(function (x) { return x.i; }));
    return qaOrderCache;
  }
  function qaDayNumber(dayKey) {
    var a = parseDateKey(QA_START), b = parseDateKey(dayKey);
    if (!a || !b) return 0;
    return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / DAY);
  }
  function qaDiffDays(fromKey, toKey) {
    var a = parseDateKey(fromKey), b = parseDateKey(toKey);
    if (!a || !b) return NaN;
    return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / DAY);
  }
  /* 그날의 특별 질문: { key, label } 또는 null.
     기념일(결혼·생일)은 전날·당일·다음 날, 설날·추석은 전날·당일. 겹치면 기념일 > 명절 > 새해·연말 > 계절. */
  function qaSpecial(dayKey, anniversaries) {
    var p = parseDateKey(dayKey);
    if (!p) return null;
    var personal = null;
    (anniversaries || []).forEach(function (it) {
      if (personal || !it || it.deleted || !it.yearly) return;
      var bd = BIRTHDAY_RE.test(it.title || ''), wd = !bd && QA_WEDDING_RE.test(it.title || '');
      if (!bd && !wd) return;
      for (var y = p.y - 1; y <= p.y + 1 && !personal; y++) {
        var occ = anniversaryOccurrence(it, y);
        var diff = occ ? qaDiffDays(occ, dayKey) : NaN; // -1 전날 · 0 당일 · 1 다음 날
        if (diff === -1 || diff === 0 || diff === 1) {
          var n = diff + 2;
          personal = bd ? { key: 'bd' + [1, 3, 2][n - 1], label: str(it.title, 20).trim() || '생일' }
                        : { key: 'wed' + n, label: QA_SPECIAL_LABEL.wed };
        }
      }
    });
    if (personal) return personal;
    var md = p.m * 100 + p.d;
    var seol = lunarToSolar(p.y, 1, 1, false), chu = lunarToSolar(p.y, 8, 15, false);
    if (seol) { var ds = qaDiffDays(seol, dayKey); if (ds === -1 || ds === 0) return { key: 'seol' + (ds + 2), label: QA_SPECIAL_LABEL.seol }; }
    if (chu) { var dc = qaDiffDays(chu, dayKey); if (dc === -1 || dc === 0) return { key: 'chu' + (dc + 2), label: QA_SPECIAL_LABEL.chu }; }
    var fixed = { 101: 'ny1', 102: 'ny2', 103: 'ny3', 1228: 'ye1', 1229: 'ye2', 1230: 'ye3', 1231: 'ye4',
      321: 'spring1', 401: 'spring2', 621: 'summer1', 720: 'summer2', 923: 'fall1', 1020: 'fall2', 1201: 'winter1', 120: 'winter2' };
    var k = fixed[md];
    if (!k) return null;
    return { key: k, label: QA_SPECIAL_LABEL[k.replace(/\d+$/, '')] };
  }
  /* 그날의 질문: { day, id, text, cat, no, special } */
  function dailyQuestion(dayKey, anniversaries) {
    var day = parseDateKey(dayKey) ? keyOf(parseDateKey(dayKey)) : todayKey();
    var n = qaDayNumber(day);
    var sp = qaSpecial(day, anniversaries);
    if (sp && QA_SPECIAL[sp.key]) {
      return { day: day, id: 's:' + sp.key, text: QA_SPECIAL[sp.key], cat: sp.label, no: Math.max(1, n + 1), special: true };
    }
    var order = qaOrder();
    var i = order[((n % order.length) + order.length) % order.length];
    return { day: day, id: 'q' + i, text: QA_LIST[i][1], cat: QA_CATS[QA_LIST[i][0]], no: Math.max(1, n + 1), special: false };
  }
  /* 저장된 질문 id로 글 찾기(목록이 늘어도 예전 답의 질문이 그대로 보이게) */
  function qaQuestionText(id) {
    var s = String(id || '');
    if (/^q\d+$/.test(s)) { var q = QA_LIST[Number(s.slice(1))]; return q ? q[1] : ''; }
    if (s.indexOf('s:') === 0) return QA_SPECIAL[s.slice(2)] || '';
    return '';
  }
  /* 연속 일수: 둘 다 답한 날이 오늘(또는 어제)부터 며칠 이어졌나.
     rows: { 'YYYY-MM-DD': { '모고도리': {...}, '도리': {...} } } */
  function qaStreak(rows, todayStr) {
    var t = parseDateKey(todayStr) ? todayStr : todayKey();
    function both(k) { var r = rows && rows[k]; return !!(r && r[USERS[0]] && r[USERS[1]]); }
    var k = both(t) ? t : addDaysKey(t, -1), n = 0;
    while (both(k) && n < 3660) { n++; k = addDaysKey(k, -1); }
    return n;
  }
  /* 답 글 정리: 앞뒤 공백, 500자 */
  function normQaAnswer(v) { return str(v, 500).trim(); }

  /* ---------- v1.9.4: 미니게임 겨루기 ----------
     게임 놀이 자체는 games.js, 여기는 점수로 '누가 이겼나'를 세는 순수 함수만.
     rows 모양: rows[날짜][사람][게임] = { s: 점수, u: 서버 시각 } — 그날 그 게임의 최고 점수. */
  var GAMES = [
    // v1.9.44: 탑 쌓기만 남겼다(도리 점프·하트 타이밍·고슴도치 날기·풍선 불기·달까지 점프·고슴도치 컬링은 뺌).
    //   서버(couple_scores)에 남은 옛 게임 점수는 gameInfo가 모르는 게임이라 읽지 않는다.
    { id: 'stack', name: '탑 쌓기', icon: '🧱', unit: '층', desc: '움직이는 블록을 딱 맞춰 떨어뜨려요' },
    // v1.9.45: 오늘의 영어 단어로 문장 쓰기 — 점수는 그날 맞은 문장 수(캔버스 게임이 아니라 kind 'word')
    { id: 'word', name: '영어 한 문장', icon: '✍️', unit: '문장', desc: '오늘의 영어 단어로 문장을 쓰면 맞았는지 봐 줘요', kind: 'word' }
  ];
  function gameInfo(id) {
    for (var i = 0; i < GAMES.length; i++) if (GAMES[i].id === id) return GAMES[i];
    return null;
  }
  /* 점수 정리: 0 이상 정수, 100만 이하 */
  function normGameScore(v) {
    var n = Math.floor(Number(v));
    if (!isFinite(n) || n < 0) return 0;
    return Math.min(n, 1000000);
  }
  function gameScoreOf(rows, day, user, game) {
    var r = rows && rows[day] && rows[day][user] && rows[day][user][game];
    return r && typeof r.s === 'number' ? r.s : null;
  }
  /* 그날 결과: 둘 다 한 게임만 비교(한 사람만 했으면 아직 승부 없음). 같은 점수는 무승부.
     게임을 더 많이 이긴 사람이 그날의 승자(같으면 무승부, 비교한 게임이 없으면 null). */
  function gameDayResult(rows, day) {
    var out = { games: {}, wins: {}, winner: null, played: 0 };
    out.wins[USERS[0]] = 0; out.wins[USERS[1]] = 0;
    GAMES.forEach(function (g) {
      var a = gameScoreOf(rows, day, USERS[0], g.id), b = gameScoreOf(rows, day, USERS[1], g.id);
      var win = null;
      if (a !== null && b !== null) {
        out.played++;
        win = a > b ? USERS[0] : (b > a ? USERS[1] : '무');
        if (win !== '무') out.wins[win]++;
      }
      var row = {}; row[USERS[0]] = a; row[USERS[1]] = b; row.win = win;
      out.games[g.id] = row;
    });
    if (out.played) {
      var x = out.wins[USERS[0]], y = out.wins[USERS[1]];
      out.winner = x > y ? USERS[0] : (y > x ? USERS[1] : '무');
    }
    return out;
  }
  /* 지금까지 전적: 오늘 전(끝난 날)만 센다. 오늘은 아직 바뀔 수 있으니 따로 보여 준다. */
  function gameTally(rows, todayStr) {
    var t = parseDateKey(todayStr) ? todayStr : todayKey();
    var out = { '무': 0, days: 0 };
    out[USERS[0]] = 0; out[USERS[1]] = 0;
    Object.keys(rows || {}).forEach(function (day) {
      if (!parseDateKey(day) || day >= t) return;
      var r = gameDayResult(rows, day);
      if (!r.winner) return;
      out[r.winner]++;
      out.days++;
    });
    return out;
  }
  /* 한 사람의 그 게임 역대 최고 점수(없으면 0) */
  function gameBest(rows, user, game) {
    var best = 0;
    Object.keys(rows || {}).forEach(function (day) {
      var s = gameScoreOf(rows, day, user, game);
      if (s !== null && s > best) best = s;
    });
    return best;
  }

  /* ---------- v1.9.45: 영어 한 문장 ----------
     오늘의 단어(둘이 같은 단어) → 내가 쓴 문장에 그 단어(바뀐 꼴 포함)가 있는지 → LanguageTool 결과 나누기.
     단어장은 words.js(DoryWords), 검사는 app.js가 LanguageTool 공개 서버에 보낸다. 여기는 순수 함수만. */
  var WORD_EPOCH = Date.UTC(2026, 0, 1);
  /* 단어 순서: 날마다 1000개를 한 바퀴 돌되 알파벳·주제 순으로 이어지지 않게 섞는다(고정된 섞기라 두 폰이 같다). */
  function wordOrder(n) {
    var a = [], i, s = 20261216;
    for (i = 0; i < n; i++) a.push(i);
    for (i = n - 1; i > 0; i--) {
      s = (s * 1103515245 + 12345) % 2147483648;
      var j = Math.floor(s / 2147483648 * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  var wordOrderCache = { n: 0, a: [] };
  /* dayKey 날의 단어 번호(offset: 그날 '다른 단어' 몇 번째) */
  function dailyWordIndex(n, dayKey, offset) {
    n = Math.floor(num(n));
    if (n <= 0) return -1;
    if (wordOrderCache.n !== n) wordOrderCache = { n: n, a: wordOrder(n) };
    var d = parseDateKey(dayKey) || parseDateKey(todayKey());
    var day = Math.floor((Date.UTC(d.y, d.m - 1, d.d) - WORD_EPOCH) / DAY);
    var k = (((day + Math.floor(num(offset)) * 7919) % n) + n) % n;
    return wordOrderCache.a[k];
  }
  /* 한 줄(배열)을 쓰기 좋은 모양으로 */
  var WORD_POS = { v: '동사', n: '명사', a: '형용사', d: '부사', c: '접속사' };
  function wordEntry(row) {
    if (!Array.isArray(row) || !row[0]) return null;
    return { w: String(row[0]), p: String(row[1] || ''), pos: WORD_POS[row[1]] || '', k: String(row[2] || ''),
      f: String(row[3] || '') ? String(row[3]).split('|') : [], e: [String(row[4] || ''), String(row[5] || '')].filter(Boolean) };
  }
  /* 단어의 꼴(규칙 + 불규칙). 넉넉하게 만든다 — 틀린 철자는 LanguageTool이 잡는다. */
  function wordForms(w, irregular) {
    w = String(w || '').toLowerCase();
    var out = {}, last = w.slice(-1);
    function add(x) { if (x) out[x] = true; }
    if (!w) return out;
    ['', 's', 'es', 'ed', 'd', 'ing', 'er', 'est', 'ly'].forEach(function (x) { add(w + x); });
    if (/[^aeiou]y$/.test(w)) { var b = w.slice(0, -1); ['ies', 'ied', 'ier', 'iest', 'ily'].forEach(function (x) { add(b + x); }); }
    if (/e$/.test(w)) { var c = w.slice(0, -1); ['ing', 'er', 'est'].forEach(function (x) { add(c + x); }); }
    if (/ie$/.test(w)) add(w.slice(0, -2) + 'ying');
    if (/le$/.test(w)) add(w.slice(0, -1) + 'y');
    if (/[bcdfghjklmnpqrstvz]/.test(last)) ['ed', 'ing', 'er', 'est'].forEach(function (x) { add(w + last + x); });
    if (/ic$/.test(w)) { add(w + 'ked'); add(w + 'king'); }
    (irregular || []).forEach(function (x) { add(String(x || '').toLowerCase()); });
    return out;
  }
  /* 문장에 그 단어가 들어 있나. 들어 있으면 { at, len }(문장 안 위치), 없으면 null */
  function findWordUse(sentence, w, irregular) {
    var text = String(sentence || ''), forms = wordForms(w, irregular), re = /[A-Za-z]+(?:['’][A-Za-z]+)*/g, m;
    while ((m = re.exec(text))) {
      var tok = m[0].toLowerCase().replace(/’/g, "'"), head = tok.split("'")[0];
      if (forms[tok] || forms[tok.replace(/'s$/, '')] || forms[head]) return { at: m.index, len: (forms[tok] ? m[0].length : head.length) };
    }
    return null;
  }
  /* 쓰기 전 확인: '' 이면 검사해도 됨, 아니면 사람 말 */
  var WORD_SENT_MAX = 200;
  function wordSentenceProblem(sentence, w, irregular) {
    var t = String(sentence || '').trim();
    if (!t) return '문장을 써 주세요';
    if (t.length > WORD_SENT_MAX) return WORD_SENT_MAX + '자까지 쓸 수 있어요';
    if (/[ㄱ-ㆎ가-힣]/.test(t)) return '영어로만 써 주세요';
    if ((t.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) || []).length < 3) return '세 단어 넘게 써 주세요';
    if (!findWordUse(t, w, irregular)) return '문장에 오늘의 단어가 없어요: ' + w;
    return '';
  }
  /* LanguageTool 결과 나누기: 고칠 곳(err)과 다듬기 제안(tip). 둘 다 없거나 tip만 있으면 맞은 문장.
     따옴표 모양(TYPOGRAPHY)·'세 문장 연속' 같은 글 전체 문체는 버린다. */
  var LT_ERR_CATS = { TYPOS: '철자', GRAMMAR: '문법', CASING: '대소문자', CONFUSED_WORDS: '헷갈리는 단어', COLLOCATIONS: '어울리는 말', MISC: '문법', SEMANTICS: '뜻', NONSTANDARD_PHRASES: '표현', COMPOUNDING: '붙여 쓰기', PUNCTUATION: '문장부호' };
  var LT_SKIP_CATS = { TYPOGRAPHY: 1, REPETITIONS_STYLE: 1 };
  function ltSplit(res, text) {
    var out = { err: [], tip: [], ok: true };
    var src = String(text || '');
    ((res && Array.isArray(res.matches)) ? res.matches : []).forEach(function (m) {
      if (!m || typeof m.offset !== 'number' || typeof m.length !== 'number') return;
      if (m.offset < 0 || m.offset + m.length > src.length) return;
      var cat = String((m.rule && m.rule.category && m.rule.category.id) || '');
      if (LT_SKIP_CATS[cat]) return;
      // 문장 끝 마침표만 빠진 것은 채팅처럼 쓴 문장이라 제안으로만
      var rid = String((m.rule && m.rule.id) || '');
      var isErr = !!LT_ERR_CATS[cat] && rid !== 'PUNCTUATION_PARAGRAPH_END';
      var reps = (Array.isArray(m.replacements) ? m.replacements : []).map(function (r) { return r && typeof r.value === 'string' ? r.value : null; })
        .filter(function (v) { return v !== null; }).slice(0, 3);
      var item = { at: m.offset, len: m.length, bad: src.substr(m.offset, m.length), msg: String(m.message || m.shortMessage || '').slice(0, 300),
        reps: reps, kind: isErr ? (LT_ERR_CATS[cat] || '문법') : '다듬기', rule: rid };
      (isErr ? out.err : out.tip).push(item);
    });
    out.ok = !out.err.length;
    return out;
  }
  /* 고칠 말 넣기(그 자리만 바꾼다) */
  function applyFix(text, at, len, value) {
    var s = String(text || '');
    at = Math.max(0, Math.min(s.length, Math.floor(num(at))));
    len = Math.max(0, Math.min(s.length - at, Math.floor(num(len))));
    return s.slice(0, at) + String(value || '') + s.slice(at + len);
  }

  /* ---------- v1.9.17: 오늘 탭 — 밸런스 게임 · 함께한 날 ----------
     밸런스 게임은 하루 한 문제(둘이 같은 문제). 고른 것은 보드 balance 구간에 하루·사람마다 한 줄. */
  var BALANCE = [
    ['바다 여행', '산 여행'], ['평생 여름', '평생 겨울'], ['떡볶이', '치킨'], ['아침형 인간', '저녁형 인간'],
    ['집에서 영화', '영화관 가기'], ['짜장면', '짬뽕'], ['계획 여행', '즉흥 여행'], ['카톡 10번', '전화 1번'],
    ['강아지', '고양이'], ['비 오는 날 집콕', '맑은 날 산책'], ['단짠 디저트', '매운 야식'], ['캠핑', '호캉스'],
    ['깜짝 선물', '고른 선물'], ['같이 요리', '같이 외식'], ['놀이공원', '전시회'], ['새벽 드라이브', '한낮 피크닉'],
    ['부먹', '찍먹'], ['커피', '차'], ['일출 보기', '일몰 보기'], ['손편지', '깜짝 이벤트'],
    ['국내 한 달', '해외 일주일'], ['라면에 계란', '라면에 치즈'], ['노래방', 'PC방'], ['기차 여행', '자동차 여행'],
    ['민초 좋아', '민초 싫어'], ['같은 취미', '각자 취미'], ['아이스 아메리카노', '따뜻한 라떼'], ['한식', '양식'],
    ['방탈출', '보드게임'], ['봄', '가을'], ['피자 도우 끝 먹기', '안 먹기'], ['10분 일찍', '딱 맞춰'],
    ['커플 잠옷', '커플 신발'], ['영화는 공포', '영화는 로맨스'], ['초밥', '삼겹살'], ['집순이·집돌이', '밖순이·밖돌이'],
    ['자전거', '걷기'], ['사진 많이', '눈으로만'], ['콘서트', '뮤지컬'], ['과일 빙수', '팥빙수'],
    ['아침밥 꼭', '아침밥 패스'], ['문자로 싸우기', '만나서 풀기'], ['쇼핑은 같이', '쇼핑은 혼자'], ['바닷가 마을', '숲속 오두막'],
    ['낮잠 30분', '야식 한 그릇'], ['눈 오는 날', '벚꽃 피는 날'], ['큰 생일 파티', '둘만 조용히'], ['라디오', '팟캐스트'],
    ['탕수육', '깐풍기'], ['수영장', '찜질방'], ['제주도', '부산'], ['아이돌 노래', '발라드'],
    ['정리 잘하기', '요리 잘하기'], ['순두부찌개', '김치찌개'], ['아쿠아리움', '동물원'], ['편지 쓰기', '영상 편지'],
    ['나만 아는 맛집', '줄 서는 맛집'], ['아침 데이트', '저녁 데이트'], ['비행기 창가', '비행기 복도'], ['모닝콜 해 주기', '굿나잇 인사']
  ];
  var BALANCE_START = '2026-01-01';
  /* 그날의 밸런스 문제: { day, id: 'b<번호>', a, b } — 두 폰이 같은 날 같은 문제 */
  function dailyBalance(dayKey) {
    var day = parseDateKey(dayKey) ? keyOf(parseDateKey(dayKey)) : todayKey();
    var n = qaDiffDays(BALANCE_START, day);
    if (!isFinite(n)) n = 0;
    var i = (((n * 37) % BALANCE.length) + BALANCE.length) % BALANCE.length; // 37은 60과 서로소 → 60일 동안 겹치지 않음
    return { day: day, id: 'b' + i, a: BALANCE[i][0], b: BALANCE[i][1] };
  }
  function balanceText(id) {
    var m = /^b(\d+)$/.exec(String(id || ''));
    var q = m && BALANCE[Number(m[1])];
    return q ? { a: q[0], b: q[1] } : null;
  }
  /* 그날 두 사람이 고른 것: { '모고도리': 'a'|'b'|'', '도리': … } */
  function balancePicks(list, dayKey) {
    var out = {}; out[USERS[0]] = ''; out[USERS[1]] = '';
    (list || []).forEach(function (it) {
      if (!it || it.deleted || it.day !== dayKey || !it.pick) return;
      if (out.hasOwnProperty(it.user)) out[it.user] = it.pick;
    });
    return out;
  }
  function balanceId(dayKey, user) { return 'bal-' + dayKey + '-' + (normUser(user) === USERS[1] ? 'd' : 'm'); }
  /* v1.9.40: 사용자 프로필 — 사람마다 한 줄. 없으면 빈 프로필(사진 없음 = 도트 얼굴) */
  var PROFILE_STATUS_MAX = 40;
  function profileId(user) { return 'prof-' + (normUser(user) === USERS[1] ? 'd' : 'm'); }
  function profileOf(list, user) {
    var u = normUser(user), id = profileId(u), found = null;
    (list || []).forEach(function (it) { if (it && !it.deleted && it.id === id) found = it; });
    return { user: u, status: found ? String(found.status || '') : '', photo: found && isPhotoUrl(found.photo) ? found.photo : '', updatedAt: found ? num(found.updatedAt) : 0 };
  }
  /* v1.9.43: 달력 하트 — 날짜마다 한 줄. heartDays는 { 'YYYY-MM-DD': 붙인 사람 } (지운 건 빼고) */
  function heartId(dateKey) { return 'heart-' + String(dateKey || '').slice(0, 10); }
  function heartDays(list) {
    var out = {};
    (list || []).forEach(function (it) {
      if (it && !it.deleted && it.date && it.id === heartId(it.date)) out[it.date] = it.by || '';
    });
    return out;
  }
  /* 함께한 날: 제목에 사귄·만난·연애·커플·처음·결혼이 들어간 양력 기념일 중 가장 이른 날부터 오늘까지(첫날 = 1일째).
     없으면 null. { days, title, date } */
  var TOGETHER_RE = /사귄|사귐|만난|연애|커플|처음|교제|결혼/;
  function togetherSince(anniversaries, todayStr) {
    var t = parseDateKey(todayStr) ? todayStr : todayKey();
    var best = null;
    (anniversaries || []).forEach(function (it) {
      if (!it || it.deleted || it.lunar || !TOGETHER_RE.test(it.title || '')) return;
      if (BIRTHDAY_RE.test(it.title || '')) return;
      var d = parseDateKey(it.date);
      if (!d || it.date > t) return;
      if (!best || it.date < best.date) best = { date: keyOf(d), title: str(it.title, 40).trim() };
    });
    if (!best) return null;
    best.days = qaDiffDays(best.date, t) + 1;
    return best;
  }

  /* ---------- 올해 돌아보기 (v1.9.51) ----------
     채팅은 '숫자'만 센다(tally). 글 내용은 담지 않는다 — 폰에 남겨 두는 것도 이 숫자와 사진 주소뿐이다.
     tally = { n, days: { 날짜: 개수 }, stk: { 이모티콘: 개수 }, photoN, photos: [{ u, t, id }], quiz, first } */
  var RECAP_PHOTOS_A_DAY = 2;
  /* 카드를 띄우는 때: 12월 20일 ~ 1월 7일. 그 밖에는 지난해 것을 설정에서 다시 본다. */
  function recapWhen(todayStr) {
    var t = parseDateKey(todayStr) ? todayStr : todayKey();
    var y = Number(t.slice(0, 4)), md = t.slice(5);
    if (md >= '12-20') return { year: y, season: true };
    return { year: y - 1, season: md <= '01-07' };
  }
  function recapRange(year) { return { from: new Date(year, 0, 1).getTime(), to: new Date(year + 1, 0, 1).getTime() }; }
  function recapTally(from) {
    var f = from && typeof from === 'object' ? from : {};
    var o = { n: num(f.n), days: {}, stk: {}, photoN: num(f.photoN), photos: Array.isArray(f.photos) ? f.photos.slice() : [], quiz: num(f.quiz), first: num(f.first) };
    ['days', 'stk'].forEach(function (k) { Object.keys(f[k] || {}).forEach(function (x) { o[k][x] = num(f[k][x]); }); });
    return o;
  }
  /* 채팅 목록을 더해 센다. low 이상 high 미만에 쓴 것만, seen에 있는 id는 건너뛴다. 새로 센 수를 돌려준다. */
  function recapAdd(tally, notes, low, high, seen) {
    var got = 0;
    (Array.isArray(notes) ? notes : []).forEach(function (it) {
      var at = it && num(it.createdAt);
      if (!it || it.deleted || !it.id || at < low || at >= high || seen[it.id]) return;
      seen[it.id] = 1;
      got++;
      tally.n++;
      var day = todayKey(at);
      tally.days[day] = (tally.days[day] || 0) + 1;
      if (!tally.first || at < tally.first) tally.first = at;
      if (it.stk) tally.stk[it.stk] = (tally.stk[it.stk] || 0) + 1;
      if (it.quiz) { if (it.quiz.res && !it.quiz.res.gave) tally.quiz++; return; } // 퀴즈 그림은 사진으로 세지 않는다
      notePhotos(it).forEach(function (u) {
        tally.photoN++;
        var same = tally.photos.filter(function (p) { return todayKey(p.t) === day; }).length;
        if (same < RECAP_PHOTOS_A_DAY) tally.photos.push({ u: u, t: at, id: it.id });
      });
    });
    return got;
  }
  /* 사진 n장을 한 해에 고루 — 시간순으로 늘어놓고 같은 간격으로 고른다(처음과 끝은 꼭 들어간다) */
  function recapPick(list, n) {
    var a = (list || []).slice().sort(function (x, y) { return x.t - y.t || (x.u < y.u ? -1 : 1); });
    if (a.length <= n) return a;
    if (n < 2) return a.slice(-1);
    var out = [];
    for (var i = 0; i < n; i++) out.push(a[Math.round(i * (a.length - 1) / (n - 1))]);
    return out;
  }
  /* 보드·질문 답·채팅 숫자 → 카드에 쓸 값. 기록이 없는 것은 0이나 빈 목록이다(화면에서 카드를 뺀다). */
  function recapStats(rawBoard, opt) {
    var o = opt || {}, b = rawBoard || {}, year = Number(o.year), Y = String(year);
    var t = parseDateKey(o.today) ? o.today : todayKey();
    var end = Y + '-12-31', asof = t < end ? t : end;
    var tl = recapTally(o.tally), r = recapRange(year);
    var firstDay = '';
    function live(sec) { return (Array.isArray(b[sec]) ? b[sec] : []).filter(function (x) { return x && !x.deleted; }); }
    function inYear(key) { return String(key || '').slice(0, 4) === Y; }
    function seenDay(key) { if (inYear(key) && key <= asof && (!firstDay || key < firstDay)) firstDay = key; }
    function madeIn(it) { var at = num(it.createdAt); return at >= r.from && at < r.to; }
    ['shopping', 'plans', 'anniversaries', 'bucket'].forEach(function (sec) { live(sec).forEach(function (it) { if (madeIn(it)) seenDay(todayKey(num(it.createdAt))); }); });
    if (tl.first) seenDay(todayKey(tl.first));

    // 채팅: 가장 수다스러웠던 날(같으면 늦은 날), 이모티콘은 많이 쓴 순서
    var top = { day: '', n: 0 };
    Object.keys(tl.days).sort().forEach(function (d) { if (tl.days[d] >= top.n) top = { day: d, n: tl.days[d] }; });
    var stickers = Object.keys(tl.stk).map(function (k) { return { id: k, n: tl.stk[k] }; })
      .sort(function (x, y) { return y.n - x.n || (x.id < y.id ? -1 : 1); });

    // 데이트: 다녀온 것만. 날짜가 없으면 적은 해로 본다
    var dates = live('plans').filter(function (p) { return p.done && (p.when ? inYear(p.when) : madeIn(p)); })
      .map(function (p) { return { id: p.id, title: p.title, when: p.when || '', key: p.when || todayKey(num(p.createdAt)), reviews: planReviews(p), again: wantAgain(p), photo: p.photo || '' }; })
      .sort(function (x, y) { return x.key < y.key ? -1 : x.key > y.key ? 1 : 0; });
    // 보여 줄 후기: 두 사람 다 글을 남긴 곳 → 한 사람이라도 남긴 곳, 같으면 최근
    var best = null, bestN = 0;
    dates.forEach(function (p) {
      var n = p.reviews.filter(function (x) { return x.text; }).length;
      if (n && n >= bestN) { best = p; bestN = n; }
    });

    // 사진: 채팅 + 할 일 + 데이트
    var photos = tl.photos.slice(), photoN = tl.photoN;
    ['shopping', 'plans'].forEach(function (sec) {
      live(sec).forEach(function (it) {
        var u = safePhoto(it.photo);
        if (!u || !madeIn(it)) return;
        photoN++;
        photos.push({ u: u, t: num(it.createdAt), id: it.id });
      });
    });
    var used = {};
    photos = photos.filter(function (p) { if (!p || !safePhoto(p.u) || used[p.u]) return false; used[p.u] = 1; return true; });

    // 오늘의 질문: 둘 다 답한 날. 하트를 받은 답은 가장 최근 것 하나
    var both = 0, loved = null, rows = o.qa || {};
    Object.keys(rows).sort().forEach(function (d) {
      if (!inYear(d) || d > asof || !rows[d]) return;
      var m = rows[d][USERS[0]], w = rows[d][USERS[1]];
      if (m || w) seenDay(d);
      if (!m || !w) return;
      both++;
      USERS.forEach(function (u) {
        var a = rows[d][u];
        if (a.h && a.a) loved = { day: d, user: u, text: String(a.a), q: qaQuestionText(a.q) };
      });
    });

    // 같이 해낸 것
    // 끝낸 할 일은 '완료한 것 비우기'로 지웠어도 센다(지운 표시는 30일 남는다)
    var todos = (Array.isArray(b.shopping) ? b.shopping : []).filter(function (x) { if (!x) return false; var at = num(x.updatedAt) || num(x.createdAt); return x.done && at >= r.from && at < r.to; }).length;
    var bucket = live('bucket').filter(function (x) { var at = num(x.doneAt) || num(x.updatedAt); return x.done && at >= r.from && at < r.to; }).map(function (x) { return x.title; });
    var hearts = Object.keys(heartDays(live('hearts'))).filter(inYear).length;

    return {
      year: year, asof: asof, first: firstDay, span: firstDay ? qaDiffDays(firstDay, asof) + 1 : 0,
      together: togetherSince(live('anniversaries'), asof),
      chat: { n: tl.n, day: top.day, dayN: top.n, stickers: stickers },
      dates: { n: dates.length, titles: dates.map(function (p) { return p.title; }), again: dates.filter(function (p) { return p.again; }).length, best: best },
      photos: { n: photoN, list: photos },
      qa: { n: both, loved: loved },
      did: { todos: todos, bucket: bucket, hearts: hearts, quiz: tl.quiz }
    };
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
    chatToTodo: chatToTodo,
    chatToPlan: chatToPlan,
    REVIEW_MAX: REVIEW_MAX,
    normReview: normReview,
    mergeReview: mergeReview,
    planReviews: planReviews,
    wantAgain: wantAgain,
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
    ANN_REMIND_DAYS: ANN_REMIND_DAYS,
    ANN_REMIND_HOURS: ANN_REMIND_HOURS,
    annRemindDefault: annRemindDefault,
    normAnnRemind: normAnnRemind,
    annRemindOf: annRemindOf,
    annDates: annDates,
    annDatesStale: annDatesStale,
    QA_START: QA_START,
    QA_CATS: QA_CATS,
    QA_LIST: QA_LIST,
    QA_SPECIAL: QA_SPECIAL,
    qaOrder: qaOrder,
    qaSpecial: qaSpecial,
    dailyQuestion: dailyQuestion,
    qaQuestionText: qaQuestionText,
    qaStreak: qaStreak,
    dailyWordIndex: dailyWordIndex, wordEntry: wordEntry, wordForms: wordForms, findWordUse: findWordUse, // v1.9.45
    wordSentenceProblem: wordSentenceProblem, WORD_SENT_MAX: WORD_SENT_MAX, ltSplit: ltSplit, applyFix: applyFix,
    GAMES: GAMES, gameInfo: gameInfo, normGameScore: normGameScore, gameScoreOf: gameScoreOf,
    gameDayResult: gameDayResult, gameTally: gameTally, gameBest: gameBest,
    normQaAnswer: normQaAnswer,
    normNoteLoc: normNoteLoc,
    QUIZ_WORDS: QUIZ_WORDS,
    quizPick: quizPick,
    quizClean: quizClean,
    quizAnswerText: quizAnswerText,
    quizLen: quizLen,
    normNoteQuiz: normNoteQuiz,
    newNoteQuiz: newNoteQuiz,
    quizAnswer: quizAnswer,
    quizHint: quizHint,
    quizNoteText: quizNoteText,
    normNoteSticker: normNoteSticker,
    stickerNoteText: stickerNoteText,
    quizGuess: quizGuess,
    quizGiveUp: quizGiveUp,
    quizDurText: quizDurText,
    quizWeekTally: quizWeekTally,
    quizWeekStart: quizWeekStart,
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
    deletedWins: deletedWins,
    safeNote: safeNote,
    photoEntries: photoEntries,
    EXTRA_SECS: EXTRA_SECS,
    PROFILE_STATUS_MAX: PROFILE_STATUS_MAX,
    profileId: profileId,
    profileOf: profileOf,
    heartId: heartId,
    heartDays: heartDays,
    BALANCE: BALANCE,
    dailyBalance: dailyBalance,
    balanceText: balanceText,
    balancePicks: balancePicks,
    balanceId: balanceId,
    togetherSince: togetherSince,
    recapWhen: recapWhen,
    recapRange: recapRange,
    recapTally: recapTally,
    recapAdd: recapAdd,
    recapPick: recapPick,
    recapStats: recapStats
  };

  root.CoupleBoardCore = Core;
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
})(typeof globalThis !== 'undefined' ? globalThis : this);

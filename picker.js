/* 도리 보드 — 날짜 선택기 (v1.9.16)
   폰 기본 날짜·시간 선택기 대신 쓰는 아래에서 올라오는 시트. 서버 통신 없음.
     · mode 'date'   : 데이트 계획 날짜 — 빠른 버튼(오늘·내일·이번 주말·다음 주·한 달 뒤) + 달력(그날 일정 점)
     · mode 'ann'    : 기념일 날짜 — 양력/음력, 연·월 빠르게 고르기, 음력은 1~30 숫자판 + 윤달 + 바뀐 양력 미리보기
     · mode 'remind' : 할 일 알림 — 빠른 버튼(1시간 뒤·오늘 저녁 9시·내일 아침 9시·주말 오전 10시),
                       날짜 띠(14일, 달력 보기) + 오전/오후·시·분(10분 단위)
   값 형식은 기본 입력칸과 같다: 'YYYY-MM-DD' / 'YYYY-MM-DDTHH:MM'(지역 시각) / ''(비움).

   쓰는 법:
     var h = DoryPicker.open({ mode: 'date', value: '2026-12-12', today: '2026-12-06',
       marks: function (key) { return '#e8556d' | null; },             // 달력 점(선택)
       lunar: false, leap: false, preview: function (key, leap) { return '…'; },   // 기념일(선택)
       onPick: function (r) { r.value, r.lunar, r.leap },  onClose: function () {} });
     h.close();
   v1.9.43: DoryPicker.calendar(host, opts) — 시트가 아니라 화면에 붙는 달력(기념일 탭 하트 달력). 아래 설명 참고. */
(function (root) {
  'use strict';
  var doc = root.document;
  var WD = ['일', '월', '화', '수', '목', '금', '토'];

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function keyOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseKey(k) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(k || ''));
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    return isNaN(d.getTime()) ? null : d;
  }
  function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return x; }
  function addMonths(d, n) {
    var y = d.getFullYear(), m = d.getMonth() + n, last = new Date(y, m + 1, 0).getDate();
    return new Date(y, m, Math.min(d.getDate(), last));
  }
  function ampm(h, m) { return (h < 12 ? '오전 ' : '오후 ') + ((h % 12) || 12) + ':' + pad(m); }
  /* 'YYYY-MM-DD' → '12월 12일 토요일' (올해가 아니면 연도도) */
  function dateLong(k, today) {
    var d = parseKey(k); if (!d) return '';
    var t = parseKey(today);
    return (t && t.getFullYear() === d.getFullYear() ? '' : d.getFullYear() + '년 ') + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + WD[d.getDay()] + '요일';
  }
  /* 오늘·내일·모레, 아니면 '12월 12일(토)' */
  function dayShort(k, today) {
    var d = parseKey(k), t = parseKey(today); if (!d) return '';
    var diff = t ? Math.round((d - t) / 864e5) : 99;
    if (diff === 0) return '오늘';
    if (diff === 1) return '내일(' + WD[d.getDay()] + ')';
    if (diff === 2) return '모레(' + WD[d.getDay()] + ')';
    return (t && t.getFullYear() !== d.getFullYear() ? d.getFullYear() + '년 ' : '') + (d.getMonth() + 1) + '월 ' + d.getDate() + '일(' + WD[d.getDay()] + ')';
  }
  function dday(k, today) {
    var d = parseKey(k), t = parseKey(today); if (!d || !t) return '';
    var n = Math.round((d - t) / 864e5);
    return n === 0 ? 'D-DAY' : n > 0 ? 'D-' + n : 'D+' + (-n);
  }
  /* 기본 입력칸에 보여 줄 짧은 글(app.js가 칸 모양에 쓴다) */
  function label(mode, value, today, lunar, leap) {
    if (!value) return '';
    if (mode === 'remind') {
      var dk = value.slice(0, 10), hm = /T(\d{2}):(\d{2})/.exec(value);
      return dayShort(dk, today) + (hm ? ' ' + ampm(+hm[1], +hm[2]) : '');
    }
    var d = parseKey(value); if (!d) return value;
    if (mode === 'ann' && lunar) return '🌙 음력 ' + d.getFullYear() + '년 ' + (leap ? '윤' : '') + (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
    if (mode === 'ann') return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + WD[d.getDay()] + ')';
    return dateLong(value, today).replace(/요일$/, '') .replace(/ (.)$/, ' ($1)');
  }

  function el(tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function btn(cls, text, onClick) {
    var b = el('button', cls, text);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }

  var current = null;

  function open(opts) {
    opts = opts || {};
    if (!doc || !doc.body) return null;
    if (current) current.close();
    var mode = opts.mode === 'ann' || opts.mode === 'remind' ? opts.mode : 'date';
    var todayK = opts.today || keyOf(new Date());
    var today = parseKey(todayK);
    var val = String(opts.value || '');
    var st = {
      date: val.slice(0, 10) && parseKey(val.slice(0, 10)) ? val.slice(0, 10) : '',
      h: null, m: null,
      lunar: !!opts.lunar, leap: !!opts.leap,
      ym: false, cal: false, yearPage: 0
    };
    var hm = /T(\d{2}):(\d{2})/.exec(val);
    if (hm) { st.h = +hm[1]; st.m = +hm[2]; }
    if (mode === 'remind' && st.h == null) { st.h = 9; st.m = 0; }
    var base = parseKey(st.date) || today;
    st.vy = base.getFullYear(); st.vm = base.getMonth();   // 달력에 보이는 해·달
    if (mode === 'ann' && !st.date) st.ym = true;           // 기념일은 연·월부터(몇십 년 전 날짜도 금방)
    st.yearPage = Math.floor((st.vy - 1900) / 12);

    var dim = el('div', 'dp-dim');
    var sheet = el('div', 'dp-sheet');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', mode === 'remind' ? '알림 날짜·시간 고르기' : '날짜 고르기');
    var closed = false;

    function value() {
      if (!st.date) return '';
      if (mode === 'remind') return st.date + 'T' + pad(st.h == null ? 9 : st.h) + ':' + pad(st.m == null ? 0 : st.m);
      return st.date;
    }
    function close() {
      if (closed) return;
      closed = true;
      sheet.classList.remove('in'); dim.classList.remove('in');
      root.setTimeout(function () { if (sheet.parentNode) sheet.parentNode.removeChild(sheet); if (dim.parentNode) dim.parentNode.removeChild(dim); }, 300); // CSS --mo-open(.28s)이 끝난 뒤
      doc.removeEventListener('keydown', onKey);
      if (current && current.sheet === sheet) current = null;
      if (opts.onClose) { try { opts.onClose(); } catch (e) { /* 무시 */ } }
    }
    function pick(v) {
      var r = { value: v, lunar: mode === 'ann' ? st.lunar : false, leap: mode === 'ann' ? (st.lunar && st.leap) : false };
      close();
      if (opts.onPick) opts.onPick(r);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    dim.addEventListener('click', close);
    doc.addEventListener('keydown', onKey);

    /* ---- 그리기(바뀔 때마다 시트 안을 새로) ---- */
    function render() {
      var scrollY = sheet.scrollTop;
      sheet.textContent = '';
      sheet.appendChild(el('div', 'dp-grab'));
      var hd = el('div', 'dp-hd');
      hd.appendChild(el('span', 'dp-t', opts.title || (mode === 'remind' ? '⏰ 알림' : mode === 'ann' ? '기념일 날짜' : '날짜 고르기')));
      hd.appendChild(btn('dp-x', mode === 'remind' ? '알림 없음' : '지우기', function () { pick(''); }));
      sheet.appendChild(hd);
      if (mode === 'ann') sheet.appendChild(segLunar());
      sheet.appendChild(bigLine());
      if (mode === 'date') sheet.appendChild(chipsDate());
      if (mode === 'remind') sheet.appendChild(chipsRemind());
      if (mode === 'remind' && !st.cal) {
        sheet.appendChild(strip());
        sheet.appendChild(timePicker());
      } else if (mode === 'ann' && st.lunar) {
        sheet.appendChild(lunarPad());
      } else {
        sheet.appendChild(monthHead());
        if (st.ym) sheet.appendChild(ymPanel());
        sheet.appendChild(calendar());
        if (mode === 'date' && opts.marks) sheet.appendChild(el('p', 'dp-note', '• 점: 그날 이미 있는 계획·기념일'));
      }
      if (mode === 'ann' && st.lunar && st.date && opts.preview) {
        var pv = '';
        try { pv = opts.preview(st.date, st.leap) || ''; } catch (e) { pv = ''; }
        sheet.appendChild(el('p', 'dp-pv' + (pv ? '' : ' warn'), pv || '그 달에는 이 날짜가 없어요'));
      }
      if (mode === 'remind' && st.date) {
        var t = new Date(+st.date.slice(0, 4), +st.date.slice(5, 7) - 1, +st.date.slice(8, 10), st.h, st.m);
        if (t.getTime() < Date.now()) sheet.appendChild(el('p', 'dp-pv warn', '이미 지난 시각이에요'));
      }
      var foot = el('div', 'dp-foot');
      foot.appendChild(btn('dp-btn', '취소', close));
      var ok = btn('dp-btn p', okText(), function () { if (st.date) pick(value()); });
      ok.disabled = !st.date;
      foot.appendChild(ok);
      sheet.appendChild(foot);
      sheet.scrollTop = scrollY;
    }
    function okText() {
      if (!st.date) return '날짜를 골라 주세요';
      if (mode === 'remind') return '알림 맞추기';
      if (mode === 'ann') return st.lunar ? '정하기' : (+st.date.slice(0, 4)) + '년 ' + (+st.date.slice(5, 7)) + '월 ' + (+st.date.slice(8, 10)) + '일';
      return (+st.date.slice(5, 7)) + '월 ' + (+st.date.slice(8, 10)) + '일로 정하기';
    }
    function bigLine() {
      var b = el('div', 'dp-big');
      if (!st.date) { b.textContent = mode === 'remind' ? '언제 알려 줄까요?' : '날짜를 골라 주세요'; b.classList.add('empty'); return b; }
      if (mode === 'remind') { b.textContent = dayShort(st.date, todayK) + ' ' + ampm(st.h, st.m); return b; }
      if (mode === 'ann' && st.lunar) { b.textContent = '음력 ' + (st.leap ? '윤' : '') + (+st.date.slice(5, 7)) + '월 ' + (+st.date.slice(8, 10)) + '일'; return b; }
      b.textContent = mode === 'ann' ? (+st.date.slice(0, 4)) + '년 ' + (+st.date.slice(5, 7)) + '월 ' + (+st.date.slice(8, 10)) + '일 ' + WD[parseKey(st.date).getDay()] + '요일' : dateLong(st.date, todayK);
      if (mode === 'date') b.appendChild(el('small', '', dday(st.date, todayK)));
      return b;
    }
    function chip(text, on, fn, disabled) {
      var c = btn('dp-chip' + (on ? ' on' : ''), text, fn);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (disabled) c.disabled = true;
      return c;
    }
    function setDate(k) { st.date = k; var d = parseKey(k); if (d) { st.vy = d.getFullYear(); st.vm = d.getMonth(); } }
    function chipsDate() {
      var w = el('div', 'dp-chips');
      var dow = today.getDay();
      var weekend = dow === 6 || dow === 0 ? today : addDays(today, 6 - dow);
      [['오늘', today], ['내일', addDays(today, 1)], ['이번 주말', weekend], ['다음 주', addDays(today, 7)], ['한 달 뒤', addMonths(today, 1)]].forEach(function (q) {
        var k = keyOf(q[1]);
        w.appendChild(chip(q[0], st.date === k, function () { setDate(k); render(); }));
      });
      return w;
    }
    function chipsRemind() {
      var w = el('div', 'dp-chips');
      var now = new Date();
      var in1 = new Date(now.getTime() + 60 * 60000);
      in1 = new Date(in1.getFullYear(), in1.getMonth(), in1.getDate(), in1.getHours(), Math.ceil(in1.getMinutes() / 10) * 10);
      var dow = today.getDay(), sat = addDays(today, (6 - dow + 7) % 7);
      if (dow === 6 && now.getHours() >= 10) sat = addDays(today, 7);
      var list = [
        ['1시간 뒤', keyOf(in1), in1.getHours(), in1.getMinutes(), false],
        ['오늘 저녁 9시', todayK, 21, 0, now.getHours() >= 21],
        ['내일 아침 9시', keyOf(addDays(today, 1)), 9, 0, false],
        ['주말 오전 10시', keyOf(sat), 10, 0, false]
      ];
      list.forEach(function (q) {
        if (q[4]) return;   // 이미 지난 '오늘 저녁 9시'는 빼고
        var on = st.date === q[1] && st.h === q[2] && st.m === q[3];
        w.appendChild(chip(q[0], on, function () { setDate(q[1]); st.h = q[2]; st.m = q[3]; st.cal = false; render(); }));
      });
      return w;
    }
    function segLunar() {
      var s = el('div', 'dp-seg');
      s.setAttribute('role', 'group'); s.setAttribute('aria-label', '달력 기준');
      [['양력', false], ['음력', true]].forEach(function (q) {
        var on = st.lunar === q[1];
        var b = btn(on ? 'on' : '', q[0], function () { st.lunar = q[1]; if (!q[1]) st.leap = false; render(); });
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        s.appendChild(b);
      });
      return s;
    }
    function monthHead(lunarHead) {
      var m = el('div', 'dp-mon');
      var t = btn('dp-ym', (lunarHead ? '음력 ' : '') + st.vy + '년 ' + (st.vm + 1) + '월', function () { st.ym = !st.ym; st.yearPage = Math.floor((st.vy - 1900) / 12); render(); });
      t.appendChild(el('i', '', st.ym ? '▴' : '▾'));
      t.setAttribute('aria-expanded', st.ym ? 'true' : 'false');
      m.appendChild(t);
      var r = el('div', 'dp-arr');
      if (lunarHead) {
        var lp = btn('dp-chip sm' + (st.leap ? ' on' : ''), '윤달', function () { st.leap = !st.leap; render(); });
        lp.setAttribute('aria-pressed', st.leap ? 'true' : 'false');
        r.appendChild(lp);
      }
      r.appendChild(btn('', '‹', function () { shift(-1); }));
      r.lastChild.setAttribute('aria-label', '이전 달');
      r.appendChild(btn('', '›', function () { shift(1); }));
      r.lastChild.setAttribute('aria-label', '다음 달');
      m.appendChild(r);
      return m;
    }
    function shift(n) {
      var d = new Date(st.vy, st.vm + n, 1);
      st.vy = d.getFullYear(); st.vm = d.getMonth();
      if (mode === 'ann' && st.lunar && st.date) {   // 음력 숫자판은 고른 날도 그 달로 옮긴다
        st.date = st.vy + '-' + pad(st.vm + 1) + '-' + st.date.slice(8, 10);
      }
      render();
    }
    function ymPanel() {
      var p = el('div', 'dp-ympanel');
      var yh = el('div', 'dp-mon sub');
      var y0 = 1900 + st.yearPage * 12;
      yh.appendChild(el('b', '', '연도 ')).appendChild(el('i', '', y0 + ' – ' + (y0 + 11)));
      var ar = el('div', 'dp-arr');
      ar.appendChild(btn('', '‹', function () { st.yearPage = Math.max(0, st.yearPage - 1); render(); }));
      ar.lastChild.setAttribute('aria-label', '이전 연도들');
      ar.appendChild(btn('', '›', function () { st.yearPage = Math.min(16, st.yearPage + 1); render(); }));
      ar.lastChild.setAttribute('aria-label', '다음 연도들');
      yh.appendChild(ar);
      p.appendChild(yh);
      var yg = el('div', 'dp-yg');
      for (var y = y0; y < y0 + 12; y++) (function (y) {
        var b = btn(y === st.vy ? 'on' : '', String(y), function () { st.vy = y; if (mode === 'ann' && st.lunar && st.date) st.date = y + st.date.slice(4); render(); });
        if (y === today.getFullYear()) b.classList.add('now');
        yg.appendChild(b);
      })(y);
      p.appendChild(yg);
      var mg = el('div', 'dp-mg');
      for (var mo = 0; mo < 12; mo++) (function (mo) {
        mg.appendChild(btn(mo === st.vm ? 'on' : '', (mo + 1) + '월', function () {
          st.vm = mo; st.ym = false;
          if (mode === 'ann' && st.lunar && st.date) st.date = st.vy + '-' + pad(mo + 1) + '-' + st.date.slice(8, 10);
          render();
        }));
      })(mo);
      p.appendChild(mg);
      return p;
    }
    function calendar() {
      var wrap = el('div', 'dp-cal');
      var wk = el('div', 'dp-wk');
      WD.forEach(function (w) { wk.appendChild(el('span', '', w)); });
      wrap.appendChild(wk);
      var g = el('div', 'dp-days');
      var first = new Date(st.vy, st.vm, 1).getDay(), n = new Date(st.vy, st.vm + 1, 0).getDate();
      var cells = [];
      for (var i = first; i > 0; i--) cells.push(new Date(st.vy, st.vm, 1 - i));
      for (var d = 1; d <= n; d++) cells.push(new Date(st.vy, st.vm, d));
      while (cells.length % 7) cells.push(new Date(st.vy, st.vm + 1, cells.length - n - first + 1));
      cells.forEach(function (c, idx) {
        var k = keyOf(c), other = c.getMonth() !== st.vm;
        var b = btn('', String(c.getDate()), function () {
          setDate(k);
          if (mode === 'remind') st.cal = false;   // 날을 고르면 시간 고르기로
          render();
        });
        var cls = [];
        if (other) cls.push('o');
        if (idx % 7 === 0) cls.push('su');
        if (idx % 7 === 6) cls.push('sa');
        if (k === todayK) cls.push('today');
        if (k === st.date) cls.push('sel');
        var mk = null;
        if (opts.marks && !other) { try { mk = opts.marks(k); } catch (e) { mk = null; } }
        if (mk) { cls.push('dot'); b.style.setProperty('--dot', mk); }
        b.className = cls.join(' ');
        b.setAttribute('aria-label', (c.getMonth() + 1) + '월 ' + c.getDate() + '일 ' + WD[c.getDay()] + '요일' + (k === todayK ? ', 오늘' : '') + (mk ? ', 일정 있음' : ''));
        if (k === st.date) b.setAttribute('aria-pressed', 'true');
        g.appendChild(b);
      });
      wrap.appendChild(g);
      return wrap;
    }
    function lunarPad() {
      var w = el('div', 'dp-lunar');
      w.appendChild(monthHead(true));
      if (st.ym) w.appendChild(ymPanel());
      w.appendChild(el('p', 'dp-note', '음력 날짜는 요일이 없어 숫자만 골라요'));
      var g = el('div', 'dp-pad');
      var selD = st.date && +st.date.slice(0, 4) === st.vy && +st.date.slice(5, 7) === st.vm + 1 ? +st.date.slice(8, 10) : 0;
      for (var d = 1; d <= 30; d++) (function (d) {
        var b = btn(d === selD ? 'on' : '', String(d), function () { st.date = st.vy + '-' + pad(st.vm + 1) + '-' + pad(d); render(); });
        b.setAttribute('aria-label', '음력 ' + (st.vm + 1) + '월 ' + d + '일');
        g.appendChild(b);
      })(d);
      w.appendChild(g);
      return w;
    }
    function strip() {
      var w = el('div', 'dp-strip-wrap');
      var s = el('div', 'dp-strip');
      var selIdx = -1;
      for (var i = 0; i < 14; i++) (function (i) {
        var d = addDays(today, i), k = keyOf(d);
        var b = btn(k === st.date ? 'sel' : '', '', function () { st.date = k; render(); });
        b.appendChild(el('i', '', i === 0 ? '오늘' : WD[d.getDay()]));
        b.appendChild(doc.createTextNode(String(d.getDate())));
        if (d.getDay() === 0) b.classList.add('su');
        if (d.getDay() === 6) b.classList.add('sa');
        b.setAttribute('aria-label', (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + WD[d.getDay()] + '요일');
        if (k === st.date) selIdx = i;
        s.appendChild(b);
      })(i);
      w.appendChild(s);
      var more = btn('dp-more', st.date && selIdx < 0 ? dayShort(st.date, todayK) + ' · 달력 보기 ›' : '다른 날 · 달력 보기 ›', function () { st.cal = true; var d = parseKey(st.date) || today; st.vy = d.getFullYear(); st.vm = d.getMonth(); render(); });
      w.appendChild(more);
      root.setTimeout(function () { if (selIdx > 2 && s.children[selIdx]) s.scrollLeft = s.children[selIdx].offsetLeft - 60; }, 0);
      return w;
    }
    function timePicker() {
      var w = el('div', 'dp-time');
      var row = el('div', 'dp-trow');
      var seg = el('div', 'dp-seg small');
      [['오전', 0], ['오후', 12]].forEach(function (q) {
        var on = (st.h >= 12) === (q[1] === 12);
        var b = btn(on ? 'on' : '', q[0], function () { st.h = (st.h % 12) + q[1]; render(); });
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        seg.appendChild(b);
      });
      row.appendChild(seg);
      row.appendChild(el('b', 'dp-lab', '시'));
      w.appendChild(row);
      var hg = el('div', 'dp-hg');
      [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].forEach(function (h12) {
        var h24 = (h12 % 12) + (st.h >= 12 ? 12 : 0);
        var b = btn(h24 === st.h ? 'on' : '', String(h12), function () { st.h = h24; render(); });
        b.setAttribute('aria-label', (st.h >= 12 ? '오후 ' : '오전 ') + h12 + '시');
        hg.appendChild(b);
      });
      w.appendChild(hg);
      w.appendChild(el('b', 'dp-lab', '분'));
      var mg = el('div', 'dp-hg');
      [0, 10, 20, 30, 40, 50].forEach(function (mm) {
        var b = btn(mm === st.m ? 'on' : '', pad(mm), function () { st.m = mm; render(); });
        b.setAttribute('aria-label', mm + '분');
        mg.appendChild(b);
      });
      w.appendChild(mg);
      return w;
    }

    render();
    doc.body.appendChild(dim);
    doc.body.appendChild(sheet);
    root.requestAnimationFrame ? root.requestAnimationFrame(function () { dim.classList.add('in'); sheet.classList.add('in'); }) : (dim.className += ' in', sheet.className += ' in');
    var handle = {
      close: close, sheet: sheet,
      state: function () { return { mode: mode, value: value(), date: st.date, h: st.h, m: st.m, lunar: st.lunar, leap: st.leap, ym: st.ym, cal: st.cal, view: st.vy + '-' + pad(st.vm + 1) }; }
    };
    current = handle;
    var first = sheet.querySelector('.dp-days .sel, .dp-pad .on, .dp-strip .sel, .dp-chip, .dp-btn');
    if (first && first.focus) { try { first.focus({ preventScroll: true }); } catch (e) { /* 무시 */ } }
    return handle;
  }

  /* v1.9.43: 화면에 붙어 있는 달력(기념일 탭). 기념일 날짜 고르기 달력과 같은 모양(.dp-mon·.dp-ympanel·.dp-cal)을
     host 안에 그린다. 날짜를 누르면 opts.onDay(key)를 부르고, 칸 모양은 opts.mark(key) → { heart, dot }로 정한다.
       var c = DoryPicker.calendar(host, { today: '2026-12-14', onDay: fn, mark: fn, foot: fn(vy, vm) → 글 });
       c.render(); c.show('2027-02'); c.state(); */
  /* 하트는 SVG로 그린다(♥ 글자는 아이폰에서 빨간 이모지로 바뀌기도 한다) */
  function heartIcon() {
    var NS = 'http://www.w3.org/2000/svg';
    var sv = doc.createElementNS(NS, 'svg');
    sv.setAttribute('class', 'dp-h');
    sv.setAttribute('viewBox', '0 0 24 22');
    sv.setAttribute('aria-hidden', 'true');
    var pth = doc.createElementNS(NS, 'path');
    pth.setAttribute('d', 'M12 21.2l-1.5-1.3C5.2 15.1 1.7 12 1.7 7.9 1.7 4.6 4.3 2 7.6 2c1.8 0 3.6.9 4.4 2.3C12.8 2.9 14.6 2 16.4 2c3.3 0 5.9 2.6 5.9 5.9 0 4.1-3.5 7.2-8.8 12l-1.5 1.3z');
    sv.appendChild(pth);
    return sv;
  }
  function calendar(host, opts) {
    opts = opts || {};
    if (!host) return null;
    var todayK = opts.today || keyOf(new Date());
    var t0 = parseKey(todayK) || new Date();
    var st = { vy: t0.getFullYear(), vm: t0.getMonth(), ym: false, yearPage: 0, pop: '' };
    function today() { return opts.today || keyOf(new Date()); }
    function render() {
      var tk = today(), tdy = parseKey(tk) || new Date();
      host.textContent = '';
      host.classList.add('dp-inline');
      var m = el('div', 'dp-mon');
      var t = btn('dp-ym', st.vy + '년 ' + (st.vm + 1) + '월', function () { st.ym = !st.ym; st.yearPage = Math.floor((st.vy - 1900) / 12); render(); });
      t.appendChild(el('i', '', st.ym ? '▴' : '▾'));
      t.setAttribute('aria-expanded', st.ym ? 'true' : 'false');
      m.appendChild(t);
      var r = el('div', 'dp-arr');
      if (st.vy !== tdy.getFullYear() || st.vm !== tdy.getMonth()) {
        r.appendChild(btn('dp-chip sm dp-today', '오늘', function () { st.vy = tdy.getFullYear(); st.vm = tdy.getMonth(); st.ym = false; render(); }));
      }
      r.appendChild(btn('', '‹', function () { shift(-1); }));
      r.lastChild.setAttribute('aria-label', '이전 달');
      r.appendChild(btn('', '›', function () { shift(1); }));
      r.lastChild.setAttribute('aria-label', '다음 달');
      m.appendChild(r);
      host.appendChild(m);
      if (st.ym) host.appendChild(ymPanel(tdy));
      var wrap = el('div', 'dp-cal');
      var wk = el('div', 'dp-wk');
      WD.forEach(function (w) { wk.appendChild(el('span', '', w)); });
      wrap.appendChild(wk);
      var g = el('div', 'dp-days');
      var first = new Date(st.vy, st.vm, 1).getDay(), n = new Date(st.vy, st.vm + 1, 0).getDate();
      var cells = [];
      for (var i = first; i > 0; i--) cells.push(new Date(st.vy, st.vm, 1 - i));
      for (var d = 1; d <= n; d++) cells.push(new Date(st.vy, st.vm, d));
      while (cells.length % 7) cells.push(new Date(st.vy, st.vm + 1, cells.length - n - first + 1));
      cells.forEach(function (c, idx) {
        var k = keyOf(c), other = c.getMonth() !== st.vm;
        var mk = null;
        if (opts.mark) { try { mk = opts.mark(k) || null; } catch (e) { mk = null; } }
        var b = btn('', '', function () {
          if (other) { st.vy = c.getFullYear(); st.vm = c.getMonth(); }
          st.pop = !(mk && mk.heart) ? k : '';
          if (opts.onDay) { try { opts.onDay(k); } catch (e) { /* 무시 */ } }
          render();
        });
        if (mk && mk.heart) b.appendChild(heartIcon());
        b.appendChild(doc.createTextNode(String(c.getDate())));
        var cls = [];
        if (other) cls.push('o');
        if (idx % 7 === 0) cls.push('su');
        if (idx % 7 === 6) cls.push('sa');
        if (k === tk) cls.push('today');
        if (mk && mk.heart) cls.push('hrt');
        if (mk && mk.heart && st.pop === k) cls.push('pop');
        if (mk && mk.dot && !other) { cls.push('dot'); b.style.setProperty('--dot', mk.dot); }
        b.className = cls.join(' ');
        b.setAttribute('data-day', k);
        b.setAttribute('aria-pressed', mk && mk.heart ? 'true' : 'false');
        b.setAttribute('aria-label', (c.getMonth() + 1) + '월 ' + c.getDate() + '일 ' + WD[c.getDay()] + '요일' + (k === tk ? ', 오늘' : '') + (mk && mk.label ? ', ' + mk.label : '') + (mk && mk.heart ? ', 하트' : ''));
        g.appendChild(b);
      });
      st.pop = '';
      wrap.appendChild(g);
      host.appendChild(wrap);
      if (opts.foot) {
        var ft = '';
        try { ft = opts.foot(st.vy, st.vm) || ''; } catch (e) { ft = ''; }
        if (ft) host.appendChild(el('p', 'dp-note', ft));
      }
    }
    function shift(n) {
      var d = new Date(st.vy, st.vm + n, 1);
      st.vy = d.getFullYear(); st.vm = d.getMonth();
      render();
    }
    function ymPanel(tdy) {
      var p = el('div', 'dp-ympanel');
      var yh = el('div', 'dp-mon sub');
      var y0 = 1900 + st.yearPage * 12;
      yh.appendChild(el('b', '', '연도 ')).appendChild(el('i', '', y0 + ' – ' + (y0 + 11)));
      var ar = el('div', 'dp-arr');
      ar.appendChild(btn('', '‹', function () { st.yearPage = Math.max(0, st.yearPage - 1); render(); }));
      ar.lastChild.setAttribute('aria-label', '이전 연도들');
      ar.appendChild(btn('', '›', function () { st.yearPage = Math.min(16, st.yearPage + 1); render(); }));
      ar.lastChild.setAttribute('aria-label', '다음 연도들');
      yh.appendChild(ar);
      p.appendChild(yh);
      var yg = el('div', 'dp-yg');
      for (var y = y0; y < y0 + 12; y++) (function (y) {
        var b = btn(y === st.vy ? 'on' : '', String(y), function () { st.vy = y; render(); });
        if (y === tdy.getFullYear()) b.classList.add('now');
        yg.appendChild(b);
      })(y);
      p.appendChild(yg);
      var mg = el('div', 'dp-mg');
      for (var mo = 0; mo < 12; mo++) (function (mo) {
        mg.appendChild(btn(mo === st.vm ? 'on' : '', (mo + 1) + '월', function () { st.vm = mo; st.ym = false; render(); }));
      })(mo);
      p.appendChild(mg);
      return p;
    }
    render();
    return {
      render: render,
      show: function (ym) { var x = /^(\d{4})-(\d{2})/.exec(String(ym || '')); if (x) { st.vy = +x[1]; st.vm = +x[2] - 1; st.ym = false; render(); } },
      state: function () { return { view: st.vy + '-' + pad(st.vm + 1), ym: st.ym }; }
    };
  }

  root.DoryPicker = { open: open, calendar: calendar, label: label, isOpen: function () { return !!current; }, current: function () { return current; } };
})(typeof window !== 'undefined' ? window : globalThis);

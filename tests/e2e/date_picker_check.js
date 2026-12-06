const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 날짜 선택기(v1.9.16, picker.js) 점검: 데이트 날짜·기념일(양력/음력)·할 일 알림·수정 창, 라이트·다크
// node tests/e2e/date_picker_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8797);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul' });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => { const d = new Date(); const tk = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({
        shopping: [], plans: [{ id: 'p', title: '성수 카페', when: tk, createdAt: 1, updatedAt: 1 }],
        anniversaries: [], notes: [] })); });
    await pg.goto('http://127.0.0.1:8797/#tab=plans'); await sleep(900);
    const K = await pg.evaluate(() => { const p = n => String(n).padStart(2, '0'); const k = d => d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); const t = new Date(); const tm = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1); return { today: k(t), tomorrow: k(tm), y: t.getFullYear(), m: t.getMonth() + 1 }; });
    const sheetInfo = () => pg.evaluate(() => { const s = document.querySelector('.dp-sheet.in'); if (!s) return null; const r = s.getBoundingClientRect();
      const over = [...s.querySelectorAll('*')].filter(e => { const q = e.getBoundingClientRect(); return q.width && !e.closest('.dp-strip') && (q.right > innerWidth + 1 || q.left < -1); }).length;
      return { t: s.querySelector('.dp-t').textContent, big: (s.querySelector('.dp-big') || {}).textContent || '', ok: s.querySelector('.dp-btn.p').textContent, okDis: s.querySelector('.dp-btn.p').disabled, top: r.top, bottom: r.bottom, over, sw: s.scrollWidth, cw: s.clientWidth, docW: document.documentElement.scrollWidth }; });
    const clickIn = (sel, text) => pg.evaluate(([sel, text]) => { const x = [...document.querySelectorAll('.dp-sheet.in ' + sel)].find(e => text == null || e.textContent.trim() === text); if (!x) return false; x.click(); return true; }, [sel, text]);
    const gone = async () => { await sleep(320); return pg.evaluate(() => !document.querySelector('.dp-sheet') && !document.querySelector('.dp-dim')); };

    // ---- 1. 데이트 날짜 ----
    await pg.click('#planToggle'); await sleep(250);
    const f1 = await pg.evaluate(() => { const i = document.getElementById('planWhen'), f = i.nextElementSibling; const cs = getComputedStyle(i);
      window.__ev = []; i.addEventListener('input', () => __ev.push('input')); i.addEventListener('change', () => __ev.push('change'));
      return { cls: f && f.className, txt: f && f.textContent, hidden: cs.opacity === '0' && i.getBoundingClientRect().width <= 1, h: f && f.getBoundingClientRect().height }; });
    ok(f1.cls === 'dp-field' && f1.hidden, scheme + ' 데이트: 기본 날짜칸은 숨기고 누르는 칸', JSON.stringify(f1));
    ok(/날짜 \(선택\)/.test(f1.txt) && f1.h >= 44, scheme + ' 데이트: 빈 칸 안내 글씨·44px', f1.txt + ' ' + f1.h);
    await pg.click('#planWhen + .dp-field'); await sleep(350);
    let s = await sheetInfo();
    ok(s && /언제 갈까요/.test(s.t) && s.okDis, scheme + ' 데이트: 선택기 열림(아직 안 골라 정하기 꺼짐)', JSON.stringify(s && [s.t, s.ok, s.okDis]));
    ok(s && s.over === 0 && s.sw <= s.cw && s.docW <= 390 && s.top >= 0 && s.bottom <= 845, scheme + ' 데이트: 가로로 넘치지 않고 화면 안', JSON.stringify(s));
    const chips = await pg.evaluate(() => [...document.querySelectorAll('.dp-sheet.in .dp-chip')].map(e => e.textContent));
    ok(chips.join(',') === '오늘,내일,이번 주말,다음 주,한 달 뒤', scheme + ' 데이트: 빠른 칩 5개', chips.join(','));
    const dot = await pg.evaluate(t => { const sel = [...document.querySelectorAll('.dp-sheet.in .dp-days button.today')][0]; return sel ? [sel.classList.contains('dot'), getComputedStyle(sel, '::after').backgroundColor] : null; }, K.today);
    ok(dot && dot[0], scheme + ' 데이트: 이미 계획 있는 날(오늘)에 점', JSON.stringify(dot));
    await clickIn('.dp-chip', '내일'); await sleep(120);
    s = await sheetInfo();
    ok(/D-1/.test(s.big) && !s.okDis && /로 정하기$/.test(s.ok), scheme + ' 데이트: 내일 → D-1·정하기 켜짐', s.big + ' / ' + s.ok);
    if (scheme === 'light' || scheme === 'dark') await pg.screenshot({ path: OUT + '-' + scheme + '-date.png' });
    await clickIn('.dp-btn.p');
    ok(await gone(), scheme + ' 데이트: 정하면 닫힘');
    const v1 = await pg.evaluate(() => ({ v: document.getElementById('planWhen').value, f: document.querySelector('#planWhen + .dp-field').textContent, ev: __ev.join(',') }));
    ok(v1.v === K.tomorrow && v1.ev === 'input,change' && /내일|\(/.test(v1.f) && !/선택/.test(v1.f), scheme + ' 데이트: 값·input/change·칸 글씨', JSON.stringify(v1));
    // 달력에서 직접 고르기 + 뒤로 가기
    await pg.click('#planWhen + .dp-field'); await sleep(300);
    await clickIn('.dp-days button:not(.o)', '15'); await sleep(100);
    s = await sheetInfo();
    ok(/15일/.test(s.big), scheme + ' 데이트: 달력에서 15일 고름', s.big);
    await pg.evaluate(() => history.back());
    ok(await gone(), scheme + ' 데이트: 뒤로 가기 → 선택기만 닫힘');
    const v2 = await pg.evaluate(() => [document.getElementById('planWhen').value, document.getElementById('planForm').hidden, location.hash]);
    ok(v2[0] === K.tomorrow && v2[1] === false, scheme + ' 데이트: 뒤로 가기로 닫으면 값 그대로·폼 열린 채', JSON.stringify(v2));
    await pg.click('#planWhen + .dp-field'); await sleep(300);
    await clickIn('.dp-x'); await gone();
    ok(await pg.evaluate(() => document.getElementById('planWhen').value === '' && /날짜 \(선택\)/.test(document.querySelector('#planWhen + .dp-field').textContent)), scheme + ' 데이트: 지우기 → 빈 값·안내 글씨');
    // 바깥(어두운 막) 누르면 닫힘 + 뒤로 가기 칸도 걷힘
    const hl0 = await pg.evaluate(() => history.length);
    await pg.click('#planWhen + .dp-field'); await sleep(300);
    await pg.mouse.click(195, 40);
    ok(await gone(), scheme + ' 데이트: 바깥을 누르면 닫힘');
    await sleep(200);
    ok(await pg.evaluate(() => !document.getElementById('planForm').hidden), scheme + ' 데이트: 바깥으로 닫아도 폼은 그대로(뒤로 칸 걷힘)', String(hl0));
    // 저장할 때 날짜가 꼭 필요한 칸: input.focus() → 누르는 칸이 흔들림
    await pg.evaluate(() => document.getElementById('planWhen').focus());
    ok(await pg.evaluate(() => document.activeElement === document.querySelector('#planWhen + .dp-field') && document.activeElement.classList.contains('dp-ask')), scheme + ' 데이트: focus() → 누르는 칸에 초점·흔들기');

    // ---- 2. 기념일 (양력 → 음력) ----
    await pg.evaluate(() => document.querySelector('[data-tab="ann"]').click()); await sleep(400);
    await pg.click('#annToggle'); await sleep(250);
    await pg.click('#annDate + .dp-field'); await sleep(350);
    s = await sheetInfo();
    const ym = await pg.evaluate(() => !!document.querySelector('.dp-sheet.in .dp-ympanel') && document.querySelectorAll('.dp-sheet.in .dp-yg button').length);
    ok(s && /기념일/.test(s.t) && ym === 12, scheme + ' 기념일: 빈 칸이면 연·월 고르기부터(12년씩)', JSON.stringify([s && s.t, ym]));
    // 1995년까지 ‹로 넘기기
    for (let i = 0; i < 6; i++) { const has = await pg.evaluate(() => [...document.querySelectorAll('.dp-sheet.in .dp-yg button')].some(e => e.textContent === '1995')); if (has) break; await pg.evaluate(() => document.querySelector('.dp-sheet.in .dp-ympanel .dp-arr button').click()); await sleep(60); }
    await clickIn('.dp-yg button', '1995'); await clickIn('.dp-mg button', '3월'); await sleep(80);
    await clickIn('.dp-days button:not(.o)', '14'); await sleep(80);
    s = await sheetInfo();
    ok(/1995년 3월 14일/.test(s.ok), scheme + ' 기념일: 1995년 3월 14일 고름', s.ok);
    await pg.screenshot({ path: OUT + '-' + scheme + '-ann.png' });
    await clickIn('.dp-seg button', '음력'); await sleep(100);
    const lp = await pg.evaluate(() => ({ pad: document.querySelectorAll('.dp-sheet.in .dp-pad button').length, on: (document.querySelector('.dp-sheet.in .dp-pad button.on') || {}).textContent, leap: !!document.querySelector('.dp-sheet.in .dp-chip.sm'), pv: (document.querySelector('.dp-sheet.in .dp-pv') || {}).textContent || '' }));
    ok(lp.pad === 30 && lp.on === '14' && lp.leap, scheme + ' 기념일: 음력이면 1~30 숫자판·윤달', JSON.stringify(lp));
    ok(/변환된 양력/.test(lp.pv), scheme + ' 기념일: 음력 → 양력 미리보기', lp.pv);
    await clickIn('.dp-pad button', '10'); await sleep(80);
    await pg.screenshot({ path: OUT + '-' + scheme + '-lunar.png' });
    s = await sheetInfo(); ok(s.over === 0 && s.docW <= 390, scheme + ' 기념일: 음력 화면도 넘치지 않음', JSON.stringify(s));
    await clickIn('.dp-btn.p'); await gone();
    const a1 = await pg.evaluate(() => ({ v: document.getElementById('annDate').value, lunar: document.getElementById('annLunar').getAttribute('aria-pressed'), f: document.querySelector('#annDate + .dp-field').textContent, pv: document.getElementById('annLunarPreview').hidden ? '' : document.getElementById('annLunarPreview').textContent }));
    ok(a1.v === '1995-03-10' && a1.lunar === 'true' && /🌙 음력 1995년 3월 10일/.test(a1.f), scheme + ' 기념일: 음력 값·폼 음력 버튼·칸 글씨', JSON.stringify(a1));
    ok(/변환된 양력/.test(a1.pv), scheme + ' 기념일: 폼 미리보기도 따라옴', a1.pv);
    // 폼의 양력 버튼을 직접 누르면 칸 글씨가 양력으로
    await pg.click('#annSolar'); await sleep(80);
    ok(await pg.evaluate(() => /1995년 3월 10일 \(/.test(document.querySelector('#annDate + .dp-field').textContent)), scheme + ' 기념일: 폼에서 양력으로 바꾸면 칸 글씨도');
    // 선택기에서 다시 음력+윤달
    await pg.click('#annDate + .dp-field'); await sleep(300);
    await clickIn('.dp-seg button', '음력'); await clickIn('.dp-chip.sm', '윤달'); await sleep(60); await clickIn('.dp-btn.p'); await gone();
    ok(await pg.evaluate(() => document.getElementById('annLunar').getAttribute('aria-pressed') === 'true' && document.getElementById('annLeap').getAttribute('aria-pressed') === 'true' && /윤3월/.test(document.querySelector('#annDate + .dp-field').textContent)), scheme + ' 기념일: 선택기의 윤달이 폼 윤달 버튼에');

    // ---- 3. 할 일 알림 ----
    await pg.evaluate(() => document.querySelector('[data-tab="shopping"]').click()); await sleep(400);
    await pg.click('#shopOptToggle'); await sleep(250);
    await pg.click('#shopRemind + .dp-field'); await sleep(350);
    s = await sheetInfo();
    const rm = await pg.evaluate(() => ({ strip: document.querySelectorAll('.dp-sheet.in .dp-strip button').length, hours: document.querySelectorAll('.dp-sheet.in .dp-hg')[0].children.length, mins: [...document.querySelectorAll('.dp-sheet.in .dp-hg')[1].children].map(e => e.textContent).join(','), chips: [...document.querySelectorAll('.dp-sheet.in .dp-chip')].map(e => e.textContent).join(','), x: document.querySelector('.dp-sheet.in .dp-x').textContent }));
    ok(/알려 줄까요/.test(s.t) && rm.strip === 14 && rm.hours === 12 && rm.mins === '00,10,20,30,40,50', scheme + ' 알림: 14일 띠·시 12칸·분 10분 단위', JSON.stringify(rm));
    ok(/1시간 뒤/.test(rm.chips) && /내일 아침 9시/.test(rm.chips) && /주말 오전 10시/.test(rm.chips) && rm.x === '알림 없음', scheme + ' 알림: 빠른 칩·알림 없음', rm.chips);
    ok(s.over === 0 && s.docW <= 390 && s.bottom <= 845, scheme + ' 알림: 넘치지 않음', JSON.stringify(s));
    await clickIn('.dp-chip', '내일 아침 9시'); await sleep(80);
    await pg.screenshot({ path: OUT + '-' + scheme + '-remind.png' });
    await clickIn('.dp-btn.p'); await gone();
    const r1 = await pg.evaluate(() => ({ v: document.getElementById('shopRemind').value, row: document.getElementById('shopRemindToRow').hidden, clr: document.getElementById('shopRemindClear').hidden, f: document.querySelector('#shopRemind + .dp-field').textContent }));
    ok(r1.v === K.tomorrow + 'T09:00' && r1.row === false && r1.clr === false && /오전 9:00/.test(r1.f), scheme + ' 알림: 내일 9시 → 값·받을 사람 줄·빼기 버튼', JSON.stringify(r1));
    await pg.click('#shopRemind + .dp-field'); await sleep(300);
    await clickIn('.dp-seg.small button', '오후'); await clickIn('.dp-hg button', '7'); await clickIn('.dp-hg button', '30'); await sleep(60);
    await clickIn('.dp-btn.p'); await gone();
    ok(await pg.evaluate(t => document.getElementById('shopRemind').value === t + 'T19:30', K.tomorrow), scheme + ' 알림: 오후 7시 30분');
    await pg.click('#shopRemind + .dp-field'); await sleep(300);
    await clickIn('.dp-x'); await gone();
    const r2 = await pg.evaluate(() => [document.getElementById('shopRemind').value, document.getElementById('shopRemindToRow').hidden, document.getElementById('shopRemindClear').hidden].join('|'));
    ok(r2 === '|true|true', scheme + ' 알림: 알림 없음 → 비우고 줄·빼기 숨김', r2);
    // 반복(매일)이면 열 때 기본 알림(다음 날 09:00)을 미리 채움
    await pg.evaluate(() => { const x = document.querySelector('#shopRepeat [data-repeat="daily"]'); if (x) x.click(); }); await sleep(80);
    await pg.click('#shopRemind + .dp-field'); await sleep(300);
    s = await sheetInfo();
    ok(/오전 9:00/.test(s.big) && !s.okDis, scheme + ' 알림: 반복이 있으면 기본 09:00이 미리', s.big);
    await pg.evaluate(() => history.back()); await gone();
    await pg.evaluate(() => { const x = document.querySelector('#shopRepeat [data-repeat="none"]'); if (x) x.click(); const c = document.getElementById('shopRemindClear'); if (!c.hidden) c.click(); });

    // ---- 4. 수정 창 ----
    await pg.evaluate(() => CoupleBoardApp._debug.edit.open('plans', 'p')); await sleep(500);
    const e1 = await pg.evaluate(t => { const i = document.getElementById('editWhen'); const f = i && i.nextElementSibling; return { f: f && f.className, txt: f && f.textContent, v: i && i.value }; }, K.today);
    ok(e1.f === 'dp-field' && e1.v === K.today && /월 \d+일 \(.\)/.test(e1.txt), scheme + ' 수정 창: 날짜 칸도 선택기', JSON.stringify(e1));
    await pg.click('#editWhen + .dp-field'); await sleep(350);
    s = await sheetInfo(); ok(!!s, scheme + ' 수정 창: 선택기가 수정 창 위로');
    await pg.screenshot({ path: OUT + '-' + scheme + '-edit.png' });
    await pg.evaluate(() => history.back()); await gone();
    ok(await pg.evaluate(() => CoupleBoardApp._debug.edit.isOpen()), scheme + ' 수정 창: 뒤로 가기는 선택기만 닫고 수정 창은 그대로');
    await pg.click('#editWhen + .dp-field'); await sleep(300);
    await clickIn('.dp-chip', '내일'); await clickIn('.dp-btn.p'); await gone();
    const e2 = await pg.evaluate(() => ({ v: document.getElementById('editWhen').value, sub: (document.getElementById('editWhenSub') || {}).textContent || '' }));
    ok(e2.v === K.tomorrow, scheme + ' 수정 창: 고른 날이 칸에', JSON.stringify(e2));
    await pg.click('#editSave'); await sleep(400);
    ok(await pg.evaluate(t => JSON.parse(localStorage.getItem('couple-board:data:v1')).plans[0].when === t, K.tomorrow), scheme + ' 수정 창: 저장하면 바뀐 날짜로');

    ok(errs.length === 0, scheme + ' 페이지 오류 없음', errs.join(' | '));
    await ctx.close();
  }
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// UX 다듬기 점검(v1.9.39):
//   1) 채팅 연속 메시지: 같은 사람·같은 분이면 이름은 첫 말풍선만, 시간은 마지막만
//   2) 탭 빨간 점: 남은 개수가 아니라 상대가 새로 넣거나 바꾼 것이 있을 때만 · 그 탭을 보면 꺼짐
//   5) 데이트 탭: 다가오는 것 먼저(지난 날짜는 아래 접힘), 다가오는 게 없으면 안내 + 펼침
//   7) 오늘 탭: 내가 답한 질문·둘 다 고른 밸런스 게임은 짧게 접힘
//   8) 채팅을 보낸 뒤 알림이 꺼져 있으면 입력창 위에 한 번 묻기(아이폰 사파리는 홈 화면 안내)
//   + 채팅 '오늘의 질문' 띠: 내가 답한 날은 작은 칩
// node tests/e2e/ux_more_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.webp') ? 'image/webp' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8805);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const T = Date.now(), D = n => new Date(T + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10); // 서울 날짜
const base = Math.floor((T - 3 * 3600e3) / 60000) * 60000; // 분의 시작 — 같은 분 묶음이 흔들리지 않게
const seq = [['도리', 0], ['도리', 1], ['도리', 2], ['모고도리', 60e3], ['모고도리', 60e3 + 1], ['도리', 120e3], ['도리', 180e3]];
const notes = seq.map(([a, t], i) => ({ id: 'n' + i, author: a, text: '말 ' + i, createdAt: base + t, updatedAt: base + t }));
const mkBoard = () => ({ shopping: [{ id: 's1', name: '우유', owner: '아무나', createdAt: T, updatedAt: T }, { id: 's2', name: '빨래', owner: '아무나', createdAt: T, updatedAt: T }],
  plans: [{ id: 'p0', title: '지난주 전시회', when: D(-6), createdAt: T, updatedAt: T }, { id: 'p1', title: '어제 카페', when: D(-1), createdAt: T, updatedAt: T },
    { id: 'p2', title: '주말 남산', when: D(3), createdAt: T, updatedAt: T }, { id: 'p3', title: '오늘 파스타', when: D(0), createdAt: T, updatedAt: T },
    { id: 'p4', title: '언젠가 제주도', when: '', createdAt: T, updatedAt: T }, { id: 'p5', title: '다녀온 맛집', when: D(-10), done: true, createdAt: T, updatedAt: T }],
  anniversaries: [{ id: 'a1', title: '사귄 날', date: D(-400), createdAt: T, updatedAt: T }], notes,
  balance: [{ id: 'bal-' + D(0) + '-d', day: D(0), user: '도리', q: 'x', pick: 'a', createdAt: T, updatedAt: T }] });
const ROUTES = /open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase|youtube|ytimg/;

async function page(b, dev, init) {
  const ctx = await b.newContext({ ...dev, serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
  await ctx.route(ROUTES, r => r.abort());
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript(init.fn, init.arg);
  return { ctx, pg, errs };
}

(async () => {
  const b = await chromium.launch();
  // ================= A. 아이폰 크기 · 동기화 없음 =================
  const A = await page(b, devices['iPhone 13'], { fn: bd => { if (localStorage.getItem('couple-board:data:v1')) return; localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true })); localStorage.setItem('couple-board:data:v1', JSON.stringify(bd)); }, arg: mkBoard() });
  const pg = A.pg;
  await pg.goto('http://127.0.0.1:8805/#tab=notes'); await sleep(1500);

  // ---- 1) 채팅 묶기
  const g = await pg.evaluate(() => Array.from(document.querySelectorAll('#noteList .msg[data-note-id]')).map(m => ({ id: m.getAttribute('data-note-id'), cont: m.classList.contains('cont'), tgrp: m.classList.contains('tgrp'),
    who: !!m.querySelector('.msg-who') && getComputedStyle(m.querySelector('.msg-who')).display !== 'none',
    time: !!m.querySelector('.msg-meta .time') && getComputedStyle(m.querySelector('.msg-meta .time')).display !== 'none' })));
  const by = id => g.find(x => x.id === id) || {};
  ok(g.length === 7, '채팅 7개 그려짐', String(g.length));
  ok(by('n0').who && !by('n0').cont && by('n0').tgrp && !by('n0').time, '묶음 첫 말풍선: 이름 보임 · 시간 숨김');
  ok(!by('n1').who && by('n1').cont && !by('n1').time, '묶음 가운데: 이름·시간 둘 다 숨김');
  ok(!by('n2').who && by('n2').cont && !by('n2').tgrp && by('n2').time, '묶음 마지막: 시간만 보임');
  ok(!by('n3').cont && by('n3').tgrp && by('n4').cont && by('n4').time, '내 말풍선도 같은 분이면 묶이고 시간은 마지막에');
  ok(by('n5').who && !by('n5').cont && by('n5').time && by('n6').who && !by('n6').cont, '분이 다르면 따로(이름·시간 다 보임)');
  // 새 메시지가 오면 앞 말풍선의 시간이 걷힌다(같은 분일 때)
  const regrouped = await pg.evaluate(() => {
    const list = document.getElementById('noteList'); const last = list.querySelector('.msg[data-note-id="n6"]');
    const c = last.cloneNode(true); c.setAttribute('data-note-id', 'nx'); last.after(c); CoupleBoardApp._debug.chatExtras.regroup();
    const r = [last.classList.contains('tgrp'), c.classList.contains('cont')]; c.remove(); CoupleBoardApp._debug.chatExtras.regroup(); return r.concat([last.classList.contains('tgrp')]);
  });
  ok(regrouped[0] && regrouped[1] && !regrouped[2], '이어 붙으면 다시 묶이고, 빠지면 원래대로', JSON.stringify(regrouped));

  // ---- 2) 탭 점
  const dot = id => pg.evaluate(id => { const e = document.getElementById(id); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; }, id);
  ok(!(await dot('tabBadgeShopping')) && !(await dot('tabBadgePlans')) && !(await dot('tabBadgeAnn')), '할 일·데이트가 남아 있어도 새 소식이 없으면 점 없음');
  await pg.evaluate(t => CoupleBoardApp._debug.news.peer('shopping', { id: 'sNew', name: '도리가 넣은 할 일', owner: '아무나', createdAt: t, updatedAt: t }), Date.now());
  await sleep(200);
  ok(await dot('tabBadgeShopping'), '상대가 할 일을 넣으면 할 일 탭에 점');
  ok(!(await dot('tabBadgePlans')), '다른 탭에는 점 없음');
  await pg.click('.tabbar [data-tab="shopping"]'); await sleep(600);
  ok(!(await dot('tabBadgeShopping')), '할 일 탭을 열어 보면 점 꺼짐');
  await pg.evaluate(t => CoupleBoardApp._debug.news.peer('shopping', { id: 'sNew2', name: '또 하나', owner: '아무나', createdAt: t, updatedAt: t }), Date.now());
  await sleep(200);
  ok(!(await dot('tabBadgeShopping')), '보고 있는 탭에 들어온 것은 점을 켜지 않음');
  await pg.reload(); await sleep(1300);
  ok(!(await dot('tabBadgeShopping')), '다시 열어도 점 없음(본 것은 기억)');

  // ---- 5) 데이트 탭
  await pg.click('.tabbar [data-tab="plans"]'); await sleep(700);
  const order = () => pg.evaluate(() => Array.from(document.querySelectorAll('#planList [data-item]')).map(e => e.getAttribute('data-item')));
  let o = await order();
  ok(o.slice(0, 3).join(',') === 'p3,p2,p4', '다가오는 데이트가 먼저(오늘 → 주말 → 날짜 없음)', o.join(','));
  ok(o.indexOf('p1') < 0 && o.indexOf('p0') < 0 && o.indexOf('p5') < 0, '지난 데이트·다녀온 곳은 접혀서 안 보임', o.join(','));
  const fold = await pg.evaluate(() => { const f = document.getElementById('planPastToggle'); return f ? { t: f.textContent, e: f.getAttribute('aria-expanded') } : null; });
  ok(fold && /3/.test(fold.t) && fold.e === 'false', '"지난 데이트 · 다녀온 곳 3" 접힘 버튼', JSON.stringify(fold));
  ok(/1개 예정|3개 예정/.test(await pg.textContent('#planCount')), '위 숫자는 예정 개수', await pg.textContent('#planCount'));
  await pg.tap('#planPastToggle'); await sleep(400);
  o = await order();
  ok(o.indexOf('p1') > o.indexOf('p4') && o.indexOf('p0') > o.indexOf('p1') && o.indexOf('p5') > o.indexOf('p0'), '펼치면 지난 것(최근 순) → 다녀온 곳', o.join(','));
  ok(await pg.getAttribute('#planPastToggle', 'aria-expanded') === 'true', '펼침 상태가 aria-expanded에');
  await pg.screenshot({ path: OUT + '-plans.png' });

  // ---- 7) 오늘 탭 접기 + 오늘의 질문 띠
  await pg.click('.tabbar [data-tab="today"]'); await sleep(700);
  const hgt = id => pg.evaluate(id => Math.round(document.getElementById(id).getBoundingClientRect().height), id);
  const qaBefore = await hgt('todayQa'), balBefore = await hgt('todayBalance');
  ok(!(await pg.evaluate(() => document.getElementById('todayQa').classList.contains('compact'))), '답하기 전 질문 카드는 크게');
  const q = await pg.evaluate(() => CoupleBoardApp._debug.qa.question());
  await pg.evaluate(([d, qid]) => CoupleBoardApp._debug.qa.apply([{ day: d, user_name: '모고도리', answer: '바다', qid, updated_at: new Date().toISOString() }]), [D(0), q.id]);
  await sleep(300);
  const qaAfter = await hgt('todayQa');
  ok(await pg.evaluate(() => document.getElementById('todayQa').classList.contains('compact')) && qaAfter < qaBefore - 30, '내가 답하면 질문 카드가 접힘', qaBefore + '→' + qaAfter);
  ok(/도리 기다리는 중/.test(await pg.textContent('#todayQa')) && /내 답 보기/.test(await pg.textContent('#todayQaBtn')), '접힌 카드: 상대 기다리는 중 + 내 답 보기');
  await pg.click('#todayQaBtn'); await sleep(700);
  ok(await pg.evaluate(() => CoupleBoardApp._debug.qa.isOpen()), '접힌 카드 버튼으로 질문 시트 열림');
  await pg.evaluate(() => CoupleBoardApp._debug.qa.close()); await sleep(300);
  // 밸런스: 도리만 고른 상태 → 내가 고르면 접힘
  ok(!(await pg.evaluate(() => document.getElementById('todayBalance').classList.contains('compact'))), '한쪽만 고른 밸런스 게임은 그대로');
  await pg.click('#todayBalance .today-bal-o[data-pick="b"]'); await sleep(400);
  const balAfter = await hgt('todayBalance');
  ok(await pg.evaluate(() => document.getElementById('todayBalance').classList.contains('compact')) && balAfter < balBefore - 30, '둘 다 고르면 결과 한 줄로 접힘', balBefore + '→' + balAfter);
  ok(/서로 달라요/.test(await pg.textContent('#todayBalNote')), '접혀도 결과 문장은 보임');
  await pg.click('#todayBalShow'); await sleep(300);
  ok(await pg.$$eval('#todayBalance .today-bal-o', l => l.length) === 2, '"고른 것 보기"로 다시 펼침');
  await pg.click('#todayBalShow'); await sleep(300);
  ok(await pg.evaluate(() => document.getElementById('todayBalance').classList.contains('compact')), '"접기"로 다시 접힘');
  await pg.screenshot({ path: OUT + '-today.png', fullPage: true });
  // 채팅 띠
  await pg.click('.tabbar [data-tab="notes"]'); await sleep(600);
  const bar = await pg.evaluate(() => { const b = document.getElementById('qaBar'); const r = b.getBoundingClientRect(); return { mini: b.classList.contains('mini'), w: r.width, h: r.height, txt: getComputedStyle(document.getElementById('qaBarText')).display, lw: document.getElementById('noteList').getBoundingClientRect().width }; });
  ok(bar.mini && bar.txt === 'none' && bar.w < bar.lw * 0.7 && bar.h < 36, '내가 답한 날: 채팅 위 질문 띠가 작은 칩', JSON.stringify(bar));
  await pg.click('#qaBar'); await sleep(700);
  ok(await pg.evaluate(() => CoupleBoardApp._debug.qa.isOpen()), '작은 칩을 눌러도 질문 시트');
  await pg.evaluate(() => CoupleBoardApp._debug.qa.close()); await sleep(300);
  await pg.screenshot({ path: OUT + '-chat.png' });
  // 동기화 안 쓰면 알림 묻기 없음
  ok(await pg.evaluate(() => CoupleBoardApp._debug.pushAsk.wanted()) === '', '동기화를 안 쓰면 알림을 묻지 않음');
  ok(A.errs.length === 0, '페이지 오류 없음(A)', A.errs.join('|'));
  await A.ctx.close();

  // ================= B. 알림 묻기 (동기화 사용, 알림 꺼짐) =================
  const initB = { fn: o => {
    window.__ask = 0;
    try { Object.defineProperty(Notification, 'permission', { get: () => o.perm, configurable: true }); Notification.requestPermission = () => { window.__ask++; return new Promise(() => {}); }; } catch (e) {}
    if (o.standalone !== undefined) Object.defineProperty(Navigator.prototype, 'standalone', { get: () => o.standalone, configurable: true });
    if (localStorage.getItem('couple-board:data:v1')) return;
    localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true, supa: { url: 'https://fake.supabase.co', key: 'eyJfake', room: 'mogo-dori' } }));
    localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [] }));
  } };
  const send = async (p, txt) => { await p.fill('#noteText', txt); await p.click('#noteForm button[type=submit]'); await sleep(1100); };
  {
    const B = await page(b, devices['Pixel 7'], { fn: initB.fn, arg: { perm: 'default' } });
    await B.pg.goto('http://127.0.0.1:8805/#tab=notes'); await sleep(1400);
    ok(!(await B.pg.$('#pushAsk')), '처음 열 때는 묻지 않음');
    await send(B.pg, '안녕');
    const t = await B.pg.evaluate(() => { const e = document.getElementById('pushAsk'); return e ? e.textContent : ''; });
    ok(/도리가 답장하면 알림/.test(t) && !!(await B.pg.$('#pushAskOn')), '채팅을 보내면 입력창 위에 "알림 켜기" 묻기', t);
    ok(await B.pg.evaluate(() => { const a = document.getElementById('pushAsk'), f = document.getElementById('noteForm'); return a.nextElementSibling === f && a.getBoundingClientRect().bottom <= f.getBoundingClientRect().top + 1; }), '입력창 바로 위');
    await B.pg.click('#pushAskLater'); await sleep(300);
    ok(!(await B.pg.$('#pushAsk')), '[나중에]를 누르면 사라짐');
    await send(B.pg, '또');
    ok(!(await B.pg.$('#pushAsk')), '나중에 뒤에는 또 보내도 안 물음(7일)');
    await B.pg.evaluate(() => localStorage.setItem('couple-board:push-ask:v1', String(Date.now() - 8 * 864e5)));
    await send(B.pg, '일주일 뒤');
    ok(!!(await B.pg.$('#pushAsk')), '7일이 지나면 다시 물음');
    await B.pg.click('#pushAskOn'); await sleep(400);
    ok(!(await B.pg.$('#pushAsk')) && await B.pg.evaluate(() => window.__ask) === 1, '[켜기]는 곧바로 권한 요청(클릭 안에서)', String(await B.pg.evaluate(() => window.__ask)));
    await B.pg.screenshot({ path: OUT + '-pushask.png' });
    ok(B.errs.length === 0, '페이지 오류 없음(B)', B.errs.join('|'));
    await B.ctx.close();
  }
  {
    const B = await page(b, devices['Pixel 7'], { fn: initB.fn, arg: { perm: 'denied' } });
    await B.pg.goto('http://127.0.0.1:8805/#tab=notes'); await sleep(1400);
    await send(B.pg, '안녕');
    ok(!(await B.pg.$('#pushAsk')), '알림이 차단된 기기에는 묻지 않음');
    await B.ctx.close();
  }
  {
    const B = await page(b, devices['iPhone 13'], { fn: initB.fn, arg: { perm: 'default', standalone: false } });
    await B.pg.goto('http://127.0.0.1:8805/#tab=notes'); await sleep(1400);
    const k = await B.pg.evaluate(() => CoupleBoardApp._debug.pushAsk.wanted());
    await send(B.pg, '안녕');
    const t = await B.pg.evaluate(() => { const e = document.getElementById('pushAsk'); return e ? e.textContent : ''; });
    ok(k === 'ios' && /홈 화면에 추가/.test(t) && !(await B.pg.$('#pushAskOn')), '아이폰 사파리(홈 화면 앱 아님): 켜기 대신 홈 화면 추가 안내', k + ' / ' + t);
    await B.ctx.close();
  }
  {
    const B = await page(b, devices['Pixel 7'], { fn: o => { localStorage.setItem('couple-board:push-want:v1', '1'); }, arg: {} });
    await B.pg.addInitScript(initB.fn, { perm: 'default' });
    await B.pg.goto('http://127.0.0.1:8805/#tab=notes'); await sleep(1400);
    await send(B.pg, '안녕');
    ok(!(await B.pg.$('#pushAsk')), '이 기기에서 알림을 켜 둔 적 있으면 묻지 않음');
    await B.ctx.close();
  }

  await b.close(); srv.close();
  const fails = res.filter(x => !x).length;
  console.log(res.length + ' checks, ' + fails + ' failures');
  process.exit(fails ? 1 : 0);
})();

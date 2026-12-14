const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 기념일 탭 우리 달력 점검(v1.9.43):
//   · 기념일 탭 맨 위에 달력. 모양은 기념일 날짜 고르기 달력(picker.js)과 같은 칸·글자·크기
//   · 날짜를 누르면 하트(SVG)가 붙고 보드 hearts에 'heart-날짜' 한 줄 → 서버에 올림, 또 누르면 빠짐(지움 표시), 다시 누르면 다시 붙음
//   · 달 넘기기·오늘·연월 고르기, 다른 달 날짜를 누르면 그 달로, 그 달 하트 개수, 기념일 날 점
//   · 상대가 붙인 하트가 동기화로 들어오면 바로 보임, 두 폰이 같은 날을 눌러도 한 줄로 합쳐짐, 다시 열어도 남음
// node tests/e2e/heart_cal_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8817);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const T = Date.now();
const pad = n => (n < 10 ? '0' : '') + n;
const now = new Date(T + 9 * 36e5); // Asia/Seoul
const Y = now.getUTCFullYear(), M = now.getUTCMonth() + 1;
const YM = Y + '-' + pad(M);
const D10 = YM + '-10', D11 = YM + '-11', D20 = YM + '-20';
let SERVER = { shopping: [], plans: [], anniversaries: [{ id: 'a1', title: '첫 만남', date: D20, yearly: true, createdAt: T, updatedAt: T }], notes: [] };

(async () => {
  const b = await chromium.launch();
  const upserts = [];
  const ctx = await b.newContext({ ...devices['iPhone 14 Pro'], serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
  await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis/, x => x.abort());
  await ctx.route(/fake\.supabase\.co/, x => {
    const u = x.request().url();
    const fn = (u.split('/rpc/')[1] || '').split('?')[0];
    if (fn === 'dory_get_board') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ room: 'mogo-dori', data: SERVER, updated_at: new Date().toISOString() }]) });
    if (fn === 'dory_upsert_board' || fn === 'dory_upsert_board_if') { try { upserts.push(x.request().postData() || ''); } catch (e) {} return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ updated_at: new Date().toISOString(), conflict: false }]) }); }
    return x.fulfill({ contentType: 'application/json', body: '[]' });
  });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript(bd => {
    if (localStorage.getItem('couple-board:data:v1')) return;
    localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true, supa: { url: 'https://fake.supabase.co', key: 'eyJfake', room: 'mogo-dori' } }));
    localStorage.setItem('couple-board:data:v1', JSON.stringify(bd));
  }, SERVER);
  await pg.goto('http://127.0.0.1:8817/#tab=ann'); await sleep(1600);
  const D = 'CoupleBoardApp._debug';
  const cell = k => `#annCal .dp-days button[data-day="${k}"]`;
  const info = k => pg.evaluate(s => { const e = document.querySelector(s); if (!e) return null; return { heart: !!e.querySelector('svg.dp-h'), pressed: e.getAttribute('aria-pressed'), cls: e.className, label: e.getAttribute('aria-label') }; }, cell(k));
  const hearts = () => pg.evaluate(D => eval(D).hearts.days(), D);
  const item = id => pg.evaluate(id => (JSON.parse(localStorage.getItem('couple-board:data:v1')).hearts || []).find(x => x.id === id) || null, id);

  // ---- 자리와 모양
  const lay = await pg.evaluate(() => {
    const box = document.getElementById('annCalBox'), tg = document.getElementById('annToggle');
    return { vis: !!box && !box.hidden && box.getBoundingClientRect().height > 200, above: box.getBoundingClientRect().bottom <= tg.getBoundingClientRect().top + 1,
      ym: document.querySelector('#annCal .dp-ym').textContent, wk: document.querySelectorAll('#annCal .dp-wk span').length, days: document.querySelectorAll('#annCal .dp-days button').length,
      overflow: document.documentElement.scrollWidth > innerWidth, full: document.querySelector('#annCal .dp-days').getBoundingClientRect().width >= box.getBoundingClientRect().width - 40 };
  });
  ok(lay.vis && lay.above, '기념일 탭 맨 위(＋ 기념일 추가 위)에 달력', JSON.stringify(lay));
  ok(lay.ym.indexOf(Y + '년 ' + M + '월') === 0 && lay.wk === 7 && lay.days % 7 === 0 && lay.days >= 28, '이번 달·요일 일곱 칸·날짜 칸', JSON.stringify(lay));
  ok(!lay.overflow && lay.full, '카드 폭을 꽉 채움 · 가로 넘침 없음', JSON.stringify(lay));
  const st = sel => pg.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e), r = e.getBoundingClientRect(); return { fs: c.fontSize, fw: c.fontWeight, h: Math.round(r.height) }; }, sel);
  const mine = { day: await st('#annCal .dp-days button:not(.o)'), ym: await st('#annCal .dp-ym'), arr: await st('#annCal .dp-arr > button:not(.dp-chip)'), wk: await st('#annCal .dp-wk span') };
  await pg.click('#annToggle'); await sleep(300);
  await pg.click('#annDate + .dp-field'); await sleep(500);
  if (await pg.$('.dp-sheet .dp-ympanel')) { await pg.click('.dp-sheet .dp-ym'); await sleep(300); }
  const theirs = { day: await st('.dp-sheet .dp-days button:not(.o)'), ym: await st('.dp-sheet .dp-ym'), arr: await st('.dp-sheet .dp-arr > button:not(.dp-chip)'), wk: await st('.dp-sheet .dp-wk span') };
  ok(JSON.stringify(mine) === JSON.stringify(theirs), '기념일 날짜 고르기 달력과 같은 글자·두께·높이', JSON.stringify(mine) + ' / ' + JSON.stringify(theirs));
  await pg.click('.dp-sheet .dp-foot .dp-btn'); await sleep(400);
  await pg.click('#annToggle'); await sleep(300);
  ok(!!(await info(D20)) && /dot/.test((await info(D20)).cls), '기념일 날에 점', JSON.stringify(await info(D20)));
  await pg.screenshot({ path: OUT + '-heart-empty.png' });

  // ---- 누르면 하트, 또 누르면 빠짐
  const up0 = upserts.length;
  await pg.tap(cell(D10)); await sleep(400);
  let i10 = await info(D10);
  ok(i10.heart && i10.pressed === 'true' && /hrt/.test(i10.cls) && /하트/.test(i10.label), '날짜를 누르면 하트', JSON.stringify(i10));
  let it = await item('heart-' + D10);
  ok(it && it.date === D10 && it.by === '모고도리' && !it.deleted, '보드 hearts에 heart-날짜 한 줄(붙인 사람)', JSON.stringify(it));
  ok(/♥|하트/.test(await pg.textContent('#annCal .dp-note')) && /하트 1개/.test(await pg.textContent('#annCal .dp-note')), '그 달 하트 개수', await pg.textContent('#annCal .dp-note'));
  await sleep(1800);
  ok(upserts.length > up0 && upserts.slice(up0).some(x => x.indexOf('heart-' + D10) >= 0), '서버에 올림');
  await pg.tap(cell(D11)); await sleep(300);
  ok(Object.keys(await hearts()).sort().join() === [D10, D11].join(), '다른 날도 붙음(두 개)');
  await pg.screenshot({ path: OUT + '-heart-on.png' });
  await pg.tap(cell(D10)); await sleep(400);
  i10 = await info(D10); it = await item('heart-' + D10);
  ok(!i10.heart && i10.pressed === 'false' && it && it.deleted === true, '또 누르면 하트 빠짐(지움 표시)', JSON.stringify(it));
  await pg.tap(cell(D10)); await sleep(400);
  i10 = await info(D10); it = await item('heart-' + D10);
  ok(i10.heart && it && !it.deleted, '다시 누르면 다시 붙음', JSON.stringify(it));
  ok((await pg.evaluate(() => (JSON.parse(localStorage.getItem('couple-board:data:v1')).hearts || []).length)) === 2, '같은 날은 늘 한 줄');

  // ---- 달 넘기기·오늘·연월
  await pg.tap('#annCal .dp-arr button[aria-label="다음 달"]'); await sleep(250);
  const nx = new Date(Y, M, 1), NY = nx.getFullYear(), NM = nx.getMonth() + 1;
  ok((await pg.textContent('#annCal .dp-ym')).indexOf(NY + '년 ' + NM + '월') === 0 && !!(await pg.$('#annCal .dp-today')), '다음 달 → 오늘 버튼 생김');
  const nk = NY + '-' + pad(NM) + '-05';
  await pg.tap(cell(nk)); await sleep(300);
  ok((await pg.textContent('#annCal .dp-ym')).indexOf(NY + '년 ' + NM + '월') === 0 && (await info(nk)).heart, '하트를 붙여도 보던 달 그대로');
  await pg.tap('#annCal .dp-today'); await sleep(250);
  ok((await pg.textContent('#annCal .dp-ym')).indexOf(Y + '년 ' + M + '월') === 0 && !(await pg.$('#annCal .dp-today')), '오늘 → 이번 달');
  await pg.tap('#annCal .dp-ym'); await sleep(250);
  ok(!!(await pg.$('#annCal .dp-ympanel')), '연·월 누르면 연도·달 고르기');
  await pg.tap('#annCal .dp-yg button:first-child'); await sleep(200);
  await pg.tap('#annCal .dp-mg button:nth-child(3)'); await sleep(250);
  const yy = await pg.evaluate(D => eval(D).hearts.cal().state(), D);
  ok(/-03$/.test(yy.view) && !yy.ym, '연도·달 고르면 그 달로', JSON.stringify(yy));
  await pg.evaluate(([D, ym]) => eval(D).hearts.cal().show(ym), [D, YM]); await sleep(200);
  // 달력 앞뒤 회색 날짜를 누르면 그 달로 넘어가며 하트
  const oth = await pg.evaluate(() => { const e = document.querySelector('#annCal .dp-days button.o'); return e ? e.getAttribute('data-day') : ''; });
  if (oth) {
    await pg.tap(cell(oth)); await sleep(300);
    const v = await pg.evaluate(D => eval(D).hearts.cal().state().view, D);
    ok(v === oth.slice(0, 7) && (await info(oth)).heart, '회색 날짜를 누르면 그 달로 넘어가며 하트', v + ' ' + oth);
    await pg.tap(cell(oth)); await sleep(200);
    await pg.evaluate(([D, ym]) => eval(D).hearts.cal().show(ym), [D, YM]); await sleep(200);
  } else ok(true, '회색 날짜 없음(달이 딱 맞음)');

  // ---- 상대 하트가 동기화로 들어옴 + 같은 날 동시 누름 합치기
  const D15 = YM + '-15';
  SERVER = Object.assign({}, SERVER, { hearts: [{ id: 'heart-' + D15, date: D15, by: '도리', createdAt: T, updatedAt: T + 1000 }] });
  await pg.evaluate(D => eval(D).sync.now({ force: true }), D); await sleep(1500);
  const i15 = await info(D15);
  ok(i15 && i15.heart, '상대가 붙인 하트가 동기화로 바로 보임', JSON.stringify(i15));
  ok(Object.keys(await hearts()).indexOf(D10) >= 0, '내 하트도 그대로');
  const mg = await pg.evaluate(() => {
    const C = window.CoupleBoardCore, d = '2026-02-14', id = C.heartId(d);
    const a = { hearts: [{ id, date: d, by: '모고도리', createdAt: 1, updatedAt: 100 }] };
    const b2 = { hearts: [{ id, date: d, by: '도리', createdAt: 1, updatedAt: 120 }] };
    const m1 = C.mergeBoards(a, b2, 200), m2 = C.mergeBoards(b2, a, 200);
    const off = C.mergeBoards(m1, { hearts: [{ id, date: d, by: '도리', deleted: true, createdAt: 1, updatedAt: 150 }] }, 200);
    const bad = C.normalizeBoard({ hearts: [{ id: 'x1', date: d }, { id: 'heart-2026-13-40', date: '2026-13-40' }] });
    return { n: m1.hearts.length, same: JSON.stringify(m1.hearts) === JSON.stringify(m2.hearts), off: Object.keys(C.heartDays(off.hearts)).length, offKept: off.hearts.length, bad: bad.hearts === undefined, none: C.normalizeBoard({}).hearts === undefined };
  });
  ok(mg.n === 1 && mg.same, '두 폰이 같은 날을 눌러도 한 줄로 같게 합쳐짐', JSON.stringify(mg));
  ok(mg.off === 0 && mg.offKept === 1, '늦게 뺀 쪽이 이김(지움 표시 남김)');
  ok(mg.bad && mg.none, 'id·날짜가 이상한 하트는 버림 · 하트 없으면 보드에 키 없음');

  // ---- 다시 열어도 남음
  await pg.reload(); await sleep(1600);
  ok((await info(D10)).heart && (await info(D11)).heart && (await info(D15)).heart, '다시 열어도 하트 남음');
  await pg.screenshot({ path: OUT + '-heart-sync.png' });
  ok(!errs.length, '페이지 오류 없음', errs.join(' | '));

  await b.close(); srv.close();
  console.log(`\n${res.length} checks, ${res.filter(x => !x).length} failure(s)`);
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

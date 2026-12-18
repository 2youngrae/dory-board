const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 손가락이 닿는 칸 점검(v1.9.46, 아이폰 14 Pro):
//   · 겉모습은 그대로 두고 보이지 않는 칸만 넓혔는지 — 단추 바깥 몇 px을 눌러도 그 단추가 받는지(elementFromPoint)
//   · 머리말 날짜·배지, 할 일·데이트 필터, 오늘 탭 설정, 채팅 도구, 기념일 달력 ‹ ›, 설정의 고르기 단추
//   · 배지 줄의 빈 곳은 아래 화면으로 지나감, 흐르는 배지 글자는 여전히 배지 안에서 잘림
//   · 아래 탭 이름 10px → 11px(탭 높이는 1px 남짓만 늘어남)
// node tests/e2e/hit_area_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8834);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const T = Date.now(), day = k => new Date(T + k * 864e5 + 9 * 36e5).toISOString().slice(0, 10);
const BOARD = { shopping: [{ id: 's1', name: '우유', createdAt: T, updatedAt: T }], plans: [{ id: 'p1', title: '성수동 카페', date: day(2), createdAt: T, updatedAt: T }],
  anniversaries: [{ id: 'a1', title: '처음 만난 날', date: '2024-03-02', yearly: true, createdAt: T, updatedAt: T }], notes: [] };

/* 요소 el 바깥(dx, dy 만큼 떨어진 곳)을 누르면 el(또는 그 안)이 받는지 */
const hitsAt = (pg, sel, where, px) => pg.evaluate(([sel, where, px]) => {
  const e = document.querySelector(sel); if (!e) return 'no-el';
  const r = e.getBoundingClientRect(); let x = r.left + r.width / 2, y = r.top + r.height / 2;
  if (where === 'above') y = r.top - px; if (where === 'below') y = r.bottom + px - 1;
  if (where === 'left') x = r.left - px; if (where === 'right') x = r.right + px - 1;
  const t = document.elementFromPoint(x, y);
  return t && (t === e || e.contains(t)) ? 'ok' : (t ? (t.id || t.className || t.tagName).toString().slice(0, 30) : '-');
}, [sel, where, px]);

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 14 Pro'], serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
  await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, x => x.abort());
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript(bd => {
    if (localStorage.getItem('couple-board:data:v1')) return;
    localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
    localStorage.setItem('couple-board:data:v1', JSON.stringify(bd));
  }, BOARD);
  await pg.goto('http://127.0.0.1:8834/#tab=today'); await sleep(1500);
  const tab = async t => { await pg.evaluate(t => document.querySelector('.tabbar [data-tab="' + t + '"]').click(), t); await sleep(500); };

  // 머리말
  ok(await hitsAt(pg, '#sumPlans', 'below', 6) === 'ok', '데이트 배지: 아래 6px을 눌러도 배지', await hitsAt(pg, '#sumPlans', 'below', 6));
  ok(await hitsAt(pg, '#sumAnn', 'below', 6) === 'ok', '기념일 배지: 아래 6px을 눌러도 배지');
  const dw = await pg.evaluate(() => ({ h: Math.round(document.getElementById('headerDateWeather').getBoundingClientRect().height), top: Math.round(document.getElementById('headerDate').getBoundingClientRect().top), main: Math.round(document.querySelector('main').getBoundingClientRect().top) }));
  ok(dw.h >= 23 && dw.top === 8 && dw.main === 57, '날짜·날씨: 누르는 칸만 위로 넓어짐(18→23px, 글자 8px·아래 화면 57px 자리는 v1.9.45와 같음)', JSON.stringify(dw));
  const chip = await pg.evaluate(() => { const e = document.getElementById('sumPlans'), r = e.getBoundingClientRect(), v = e.querySelector('.sum-view');
    return { h: Math.round(r.height), view: v ? getComputedStyle(v).overflow : '', bar: getComputedStyle(document.getElementById('summaryBanner')).pointerEvents, chip: getComputedStyle(e).pointerEvents }; });
  ok(chip.h === 22 && chip.view === 'hidden', '배지 겉모습은 그대로(높이 22px) · 흐르는 글자는 배지 안에서 잘림', JSON.stringify(chip));
  ok(chip.bar === 'none' && chip.chip === 'auto', '배지 줄의 빈 곳은 눌러도 아래로 지나감', JSON.stringify(chip));

  // 오늘 탭 설정
  ok(await hitsAt(pg, '#todaySettings', 'above', 2) === 'ok' && await hitsAt(pg, '#todaySettings', 'below', 2) === 'ok', '오늘 탭 ⚙︎: 둘레 3px까지');

  // 할 일·데이트 필터
  await tab('shopping');
  const f1 = '#shopFilter button:first-child';
  ok(await hitsAt(pg, f1, 'above', 5) === 'ok' && await hitsAt(pg, f1, 'below', 5) === 'ok', '할 일 필터: 위아래 5px', (await hitsAt(pg, f1, 'above', 5)) + '/' + (await hitsAt(pg, f1, 'below', 5)));
  ok(await hitsAt(pg, '#shopOptToggle', 'above', 4) === 'ok', '할 일 + 옵션: 위 4px');
  const fh = await pg.evaluate(() => Math.round(document.querySelector('#shopFilter button').getBoundingClientRect().height));
  ok(fh === 32, '필터 단추 겉모습은 그대로(32px)', String(fh));
  await pg.screenshot({ path: OUT + '-shopping.png' });
  await tab('plans');
  ok(await hitsAt(pg, '#planFilter button:first-child', 'below', 5) === 'ok', '데이트 필터: 아래 5px');

  // 기념일 달력 ‹ ›
  await tab('ann');
  ok(await hitsAt(pg, '#annCal .dp-arr > button', 'below', 5) === 'ok', '우리 달력 ‹: 아래 5px', await hitsAt(pg, '#annCal .dp-arr > button', 'below', 5));

  // 채팅 도구
  await tab('notes');
  ok(await hitsAt(pg, '#noteGalleryBtn', 'below', 5) === 'ok', '채팅 사진 모아보기: 아래 5px', await hitsAt(pg, '#noteGalleryBtn', 'below', 5));

  // 설정 고르기 단추
  await pg.evaluate(() => { location.hash = '#tab=settings'; }); await sleep(700);
  const seg = '#themeSwitch button:first-child';
  const segHit = await hitsAt(pg, seg, 'above', 2);
  ok(segHit === 'ok', '설정 테마 단추: 위 2px', segHit);

  // 탭 이름
  const nav = await pg.evaluate(() => { const bt = document.querySelector('.tabbar button'), l = bt.querySelector('.lbl'); return { fs: getComputedStyle(l).fontSize, h: Math.round(bt.getBoundingClientRect().height) }; });
  ok(nav.fs === '11px' && nav.h >= 44 && nav.h <= 52, '아래 탭 이름 11px · 탭 높이는 거의 그대로(전 50px)', JSON.stringify(nav));
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '가로 넘침 없음');
  ok(errs.length === 0, '페이지 오류 없음', errs.join(' | '));
  await b.close(); srv.close();
  const f = res.filter(x => !x).length; console.log(res.length + ' checks, ' + f + ' failure(s)'); process.exit(f ? 1 : 0);
})();

const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 접힌 목록을 펼칠 때 항목이 화면 맨 위에서 떨어져 내려오지 않는지(v1.8.97)
// '✓ 완료 N'과 '⏳ 나중에'를 펼친 직후 애니메이션 도중의 항목 위치를 잰다.
// node tests/e2e/todo_fold_anim_check.js <저장소>
const ROOT = process.argv[2];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8796);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
  await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript(() => {
    const later = new Date(); later.setDate(later.getDate() + 20); later.setHours(9, 0, 0, 0);
    const shopping = [
      { id: 'a1', name: '우유', owner: '아무나', createdAt: 1, updatedAt: 1 },
      { id: 'l1', name: '관리비', owner: '아무나', remindAt: later.toISOString(), createdAt: 2, updatedAt: 2 },
      { id: 'l2', name: '차 점검', owner: '아무나', remindAt: later.toISOString(), createdAt: 3, updatedAt: 3 }
    ].concat(Array.from({ length: 5 }, (_, i) => ({ id: 'd' + i, name: '끝낸 일 ' + i, owner: '아무나', done: true, createdAt: 10 + i, updatedAt: 10 + i })));
    localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
    localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping, plans: [], anniversaries: [], notes: [] }));
  });
  await pg.goto('http://127.0.0.1:8796/#tab=shopping'); await sleep(1200);
  // 한 번 다른 그리기를 거쳐 '첫 그리기라 움직임 없음' 조건을 넘긴다
  await pg.evaluate(() => CoupleBoardApp._debug.setTab('plans')); await sleep(200);
  await pg.evaluate(() => CoupleBoardApp._debug.setTab('shopping')); await sleep(400);
  async function minTopDuring(clickSel, itemSel) {
    return pg.evaluate(async ([c, s]) => {
      const btn = document.querySelector(c);
      const floor = btn.getBoundingClientRect().bottom;
      btn.click();
      let min = Infinity, n = 0;
      const t0 = performance.now();
      while (performance.now() - t0 < 300) {
        document.querySelectorAll(s).forEach(el => { const r = el.getBoundingClientRect(); if (r.height) { min = Math.min(min, r.top); n++; } });
        await new Promise(r => requestAnimationFrame(r));
      }
      return { min: Math.round(min), floor: Math.round(floor), n };
    }, [clickSel, itemSel]);
  }
  const d = await minTopDuring('#shopDoneToggle', '#shopDoneList [data-item]');
  ok(d.n > 0, '완료 펼침: 항목이 보임', JSON.stringify(d));
  ok(d.min >= d.floor - 8, '완료 펼침: 항목이 버튼 위(화면 맨 위)에서 내려오지 않음', '가장 높이 간 곳 ' + d.min + ' / 버튼 아래 ' + d.floor);
  const l = await minTopDuring('#todoLaterToggle', '.g-later [data-item]');
  ok(l.n > 0, '나중에 펼침: 항목이 보임', JSON.stringify(l));
  ok(l.min >= l.floor - 8, '나중에 펼침: 항목이 위에서 내려오지 않음', '가장 높이 간 곳 ' + l.min + ' / 머리 아래 ' + l.floor);
  ok(errs.length === 0, '페이지 오류 없음', errs.join(' | '));
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

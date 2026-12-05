const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 탭바 얇게 · 스크롤하면 숨기기 화면 점검(v1.8.96)
// node tests/e2e/nav_autohide_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8795);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul', hasTouch: false });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => {
      if (localStorage.getItem('couple-board:data:v1')) return;
      const t = Date.now();
      const shopping = Array.from({ length: 24 }, (_, i) => ({ id: 's' + i, name: '할 일 ' + (i + 1), owner: '아무나', createdAt: i + 1, updatedAt: i + 1 }));
      const notes = Array.from({ length: 40 }, (_, i) => ({ id: 'n' + i, author: i % 2 ? '모고도리' : '도리', text: '채팅 ' + (i + 1), createdAt: t - (40 - i) * 60000, updatedAt: t - (40 - i) * 60000 }));
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping, plans: [], anniversaries: [], notes, chatRead: { '모고도리': t } }));
    });
    await pg.goto('http://127.0.0.1:8795/#tab=shopping'); await sleep(1200);
    const navH = () => pg.evaluate(() => Math.round(document.querySelector('.tabbar').getBoundingClientRect().height));
    const navTop = () => pg.evaluate(() => Math.round(document.querySelector('.tabbar').getBoundingClientRect().top));
    const hidden = () => pg.evaluate(() => document.body.classList.contains('nav-hidden'));
    const viewH = sel => pg.evaluate(s => Math.round(document.querySelector(s).clientHeight), sel);
    const h0 = await navH();
    ok(h0 <= 58 && h0 >= 50, scheme + ' 탭바 얇게(약 55px)', h0 + 'px');
    const v0 = await viewH('#view-shopping');
    await pg.mouse.move(195, 500);
    for (let i = 0; i < 4; i++) { await pg.mouse.wheel(0, 120); await sleep(60); }
    await sleep(500);
    ok(await hidden(), scheme + ' 목록을 내리면 숨김');
    ok((await navTop()) >= 844, scheme + ' 탭바가 화면 아래로 내려감', String(await navTop()));
    const v1 = await viewH('#view-shopping');
    ok(v1 - v0 >= 45, scheme + ' 목록 칸이 넓어짐', v0 + ' → ' + v1);
    await pg.screenshot({ path: OUT + '-' + scheme + '-hidden.png' });
    await pg.mouse.wheel(0, -40); await sleep(500);
    ok(!(await hidden()), scheme + ' 살짝 올리면 다시 보임');
    // 맨 아래까지 내렸을 때 깜빡이지 않는지(보임으로 멈춤)
    for (let i = 0; i < 20; i++) { await pg.mouse.wheel(0, 200); await sleep(40); }
    await sleep(600);
    const flips = await pg.evaluate(() => new Promise(res => { let n = 0; const o = new MutationObserver(() => n++); o.observe(document.body, { attributes: true, attributeFilter: ['class'] }); setTimeout(() => { o.disconnect(); res(n); }, 900); }));
    ok(!(await hidden()) && flips === 0, scheme + ' 맨 아래에서는 보인 채 멈춤(깜빡임 없음)', 'hidden=' + (await hidden()) + ' flips=' + flips);
    // 숨긴 뒤 탭 이동하면 다시 보임
    await pg.evaluate(() => { const v = document.getElementById('view-shopping'); v.scrollTop = 0; }); await sleep(450);
    for (let i = 0; i < 3; i++) { await pg.mouse.wheel(0, 120); await sleep(60); }
    await sleep(450);
    ok(await hidden(), scheme + ' 다시 숨김');
    await pg.evaluate(() => CoupleBoardApp._debug.setTab('notes')); await sleep(700);
    ok(!(await hidden()), scheme + ' 탭을 옮기면 보임');
    // 채팅: 위로 올리면 숨김, 끝으로 오면 보임
    await pg.mouse.move(195, 400);
    for (let i = 0; i < 4; i++) { await pg.mouse.wheel(0, -120); await sleep(60); }
    await sleep(500);
    ok(await hidden(), scheme + ' 채팅에서 지난 대화로 올리면 숨김');
    await pg.screenshot({ path: OUT + '-' + scheme + '-chat.png' });
    for (let i = 0; i < 10; i++) { await pg.mouse.wheel(0, 200); await sleep(40); }
    await sleep(600);
    ok(!(await hidden()), scheme + ' 최신으로 내려오면 보임');
    ok(await pg.evaluate(() => document.documentElement.scrollWidth <= 390), scheme + ' 가로 넘침 없음');
    ok(errs.length === 0, scheme + ' 페이지 오류 없음', errs.join(' | '));
    await ctx.close();
  }
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

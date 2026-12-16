const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 미니게임 목록 ▶ 버튼 점검(v1.9.37): 목록을 위아래로 움직여도 ▶가 카드 오른쪽 아래에 붙어 있어야 한다.
//   아이폰 사파리는 스크롤 칸 안에서 overflow:hidden·둥근 카드 속의 position:absolute + z-index 요소를
//   따로 떼어 그리다가 관성 스크롤 때 카드와 어긋나게 움직인다. 그래서 ▶는 카드의 흐름(flex) 안에 두고,
//   카드는 자기 층(isolation·translateZ)을 갖게 했다. 크로미움으로는 그 어긋남 자체를 재현할 수 없어
//   여기서는 배치(카드 오른쪽 아래 12px)·구조(▶가 absolute 아님)·스크롤 중 위치를 확인한다.
// node tests/e2e/game_list_scroll_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.webp') ? 'image/webp' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8801);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul', hasTouch: true });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => {
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [] }));
    });
    await pg.goto('http://127.0.0.1:8801/#tab=notes'); await sleep(1200);
    await pg.click('#noteGameBtn'); await sleep(700);
    const geo = () => pg.evaluate(() => [...document.querySelectorAll('.game-card')].map(c => {
      const p = c.querySelector('.game-card-play'), a = c.getBoundingClientRect(), q = p.getBoundingClientRect();
      return { id: c.dataset.game, r: Math.round(a.right - q.right), b: Math.round(a.bottom - q.bottom), w: Math.round(q.width), h: Math.round(q.height), pos: getComputedStyle(p).position, iso: getComputedStyle(c).isolation, tf: getComputedStyle(c).transform };
    }));
    let g = await geo();
    ok(g.length === 3, scheme + ' 카드 3개(탑 쌓기·영어 한 문장·그림 퀴즈, v1.9.45)', String(g.length));
    ok(g.every(x => x.r === 12 && x.b === 12 && x.w === 40 && x.h === 40), scheme + ' ▶는 모든 카드 오른쪽 아래 12px · 40×40', JSON.stringify(g.map(x => [x.id, x.r, x.b, x.w, x.h])));
    ok(g.every(x => x.pos !== 'absolute' && x.pos !== 'fixed'), scheme + ' ▶는 떠 있는(absolute) 요소가 아님 — 카드 흐름 안', JSON.stringify(g.map(x => x.pos)));
    ok(g.every(x => x.iso === 'isolate' && x.tf !== 'none'), scheme + ' 카드는 자기 층(isolation·translateZ)', JSON.stringify(g.map(x => [x.iso, x.tf])));
    // 위아래로 여러 번 굴린 뒤에도 그대로
    for (let i = 0; i < 6; i++) { await pg.mouse.move(195, 500); await pg.mouse.wheel(0, i % 2 ? -400 : 400); await sleep(120); }
    g = await geo();
    ok(g.every(x => x.r === 12 && x.b === 12), scheme + ' 위아래로 굴린 뒤에도 ▶ 제자리', JSON.stringify(g.map(x => [x.r, x.b])));
    await pg.evaluate(() => { const s = document.getElementById('gameSheet'); s.scrollTop = 180; }); await sleep(200);
    await pg.screenshot({ path: OUT + '-' + scheme + '-games.png' });
    // 글이 긴 카드(점수·최고 기록 줄)에서도 ▶가 글자와 겹치지 않음
    const overlap = await pg.evaluate(() => [...document.querySelectorAll('.game-card')].some(c => { const p = c.querySelector('.game-card-play').getBoundingClientRect(); return [...c.querySelectorAll('.game-card-main > *')].some(t => { const r = t.getBoundingClientRect(); return r.right > p.left && r.left < p.right && r.bottom > p.top && r.top < p.bottom; }); }));
    ok(!overlap, scheme + ' ▶가 카드 글자와 겹치지 않음');
    ok(errs.length === 0, scheme + ' 오류 없음', errs.join(' | '));
    await ctx.close();
  }
  await b.close(); srv.close();
  const f = res.filter(x => !x).length; console.log(res.length + ' checks, ' + f + ' failure(s)'); process.exit(f ? 1 : 0);
})();

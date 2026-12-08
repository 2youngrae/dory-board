const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 키보드가 열린 채 '뒤로 가기'로 키보드만 내렸을 때 하단 탭바가 돌아오는지(v1.9.11) · 물리 키보드로 계속 입력되는지(v1.9.31)
// 안드로이드는 이때 입력칸 포커스가 그대로라 blur가 오지 않는다 → 보이는 높이(visualViewport)를 흉내 내어 점검.
// node tests/e2e/keyboard_back_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8800);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  for (const mode of ['visual', 'layout']) { // visual: 크롬(보이는 높이만 줄어듦) / layout: 화면 자체가 줄어드는 브라우저
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', hasTouch: true });
    await ctx.route(/open-meteo|kakao|daum|supabase|googleapis|jsdelivr|unpkg/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => {
      // 키보드 흉내: visualViewport.height(와 layout 모드면 innerHeight)를 바꾸고 resize를 보낸다
      window.__kbH = 0;
      const vv = window.visualViewport, realH = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height').get;
      Object.defineProperty(vv, 'height', { configurable: true, get() { return realH.call(vv) - window.__kbH; } });
      const t = Date.now();
      const notes = Array.from({ length: 20 }, (_, i) => ({ id: 'n' + i, author: i % 2 ? '모고도리' : '도리', text: '채팅 ' + (i + 1), createdAt: t - (20 - i) * 60000, updatedAt: t - (20 - i) * 60000 }));
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes }));
    });
    await pg.goto('http://127.0.0.1:8800/#tab=notes'); await sleep(1000);
    const kb = async h => { if (mode === 'layout') await pg.setViewportSize({ width: 390, height: 844 - h }); else await pg.evaluate(x => { window.__kbH = x; }, h); await pg.evaluate(() => window.visualViewport.dispatchEvent(new Event('resize'))); await sleep(250); };
    const st = () => pg.evaluate(() => ({ typing: document.body.classList.contains('chat-typing'), focus: document.activeElement === document.getElementById('noteText'), bar: Math.round(document.querySelector('.tabbar').getBoundingClientRect().height) > 0 && getComputedStyle(document.querySelector('.tabbar')).display !== 'none' }));
    // 1) 입력칸을 누름 → 키보드 열림 → 탭바 숨김
    await pg.tap('#noteText'); for (const h of [120, 260, 300]) await kb(h);
    let s = await st();
    ok(s.typing && s.focus && !s.bar, mode + ': 입력칸 누르고 키보드 열리면 탭바 숨김', JSON.stringify(s));
    // 2) 뒤로 가기로 키보드만 내림(포커스는 그대로 = blur 없음)
    for (const h of [200, 80, 0]) await kb(h);
    s = await st();
    ok(!s.typing && s.focus && s.bar, mode + ': 키보드만 내려가도 탭바가 다시 보임(입력칸 커서는 그대로 — v1.9.31)', JSON.stringify(s));
    if (mode === 'visual') await pg.screenshot({ path: OUT + '-after.png' });
    // 2-1) v1.9.31: 물리 키보드 — 화면 키보드가 떴다가 저절로 내려가도 친 글자가 입력칸에 들어간다
    await pg.keyboard.type('물리키보드');
    s = await st();
    const typed = await pg.evaluate(() => document.getElementById('noteText').value);
    ok(typed === '물리키보드' && s.focus, mode + ': 키보드가 내려간 뒤에도 물리 키보드로 친 글자가 들어감', JSON.stringify([typed, s]));
    await pg.keyboard.press('Enter'); await sleep(300);
    const lastTxt = await pg.evaluate(() => CoupleBoardApp._debug.board().notes.slice().sort((a, b) => a.createdAt - b.createdAt).pop().text);
    ok(lastTxt === '물리키보드' && (await pg.evaluate(() => document.getElementById('noteText').value)) === '', mode + ': 물리 키보드 Enter로 전송', lastTxt);
    // 3) 다시 입력칸을 누르면 또 입력 모드(커서가 남아 있어도 키보드가 올라오면)
    await pg.tap('#noteText'); for (const h of [150, 300]) await kb(h);
    s = await st();
    ok(s.typing && s.focus && !s.bar, mode + ': 다시 누르면 다시 입력 모드', JSON.stringify(s));
    // 4) 키보드가 열린 채 보내기를 눌러도(키보드 유지) 입력 모드 그대로
    await pg.fill('#noteText', '안녕'); await pg.keyboard.press('Enter'); await sleep(300);
    s = await st();
    ok(s.typing && !s.bar, mode + ': 보내도 키보드가 있으면 그대로', JSON.stringify(s));
    await kb(0);
    s = await st();
    ok(!s.typing && s.bar, mode + ': 그 뒤 키보드를 내리면 탭바 복귀', JSON.stringify(s));
    ok(errs.length === 0, mode + ': 페이지 오류 없음', errs.join(' | '));
    await ctx.close();
  }
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

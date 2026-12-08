const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 채팅 입력줄 아이콘 점검(v1.9.34): 이모티콘 버튼은 선 아이콘(흐린 글자색), 전송은 종이비행기 동그란 버튼(40px).
// node tests/e2e/composer_icons_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.webp') ? 'image/webp' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8797);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul' });
    await ctx.route(/open-meteo|daumcdn|jsdelivr|unpkg|googleapis|supabase|kakao/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => {
      if (localStorage.getItem('couple-board:data:v1')) return;
      const t = Date.now();
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [
        { id: 'n1', author: '도리', text: '퇴근했어?', createdAt: t - 600000, updatedAt: t - 600000 } ] }));
    });
    await pg.goto('http://127.0.0.1:8797/#tab=notes'); await sleep(1300);
    const m = await pg.evaluate(() => {
      const f = document.getElementById('noteForm'), send = f.querySelector('.btn.send'), stk = document.getElementById('stkBtn'), plus = document.getElementById('notePhotoBtn');
      const r = el => el.getBoundingClientRect(), cs = el => getComputedStyle(el);
      return { sendW: Math.round(r(send).width), sendH: Math.round(r(send).height), sendText: send.textContent.trim(), sendLabel: send.getAttribute('aria-label'),
        sendIcon: !!send.querySelector('use[href="#i-send"]'), stkText: stk.textContent.trim(), stkIcon: !!stk.querySelector('use[href="#i-smile"]'),
        stkColor: cs(stk).color, plusColor: cs(plus).color, text: Math.round(r(document.getElementById('noteText')).width) };
    });
    ok(m.sendIcon && m.sendText === '' && m.sendLabel === '전송', scheme + ' 전송: 글자 없이 종이비행기 아이콘 + aria-label', JSON.stringify([m.sendText, m.sendLabel]));
    ok(m.sendW === 40 && m.sendH === 40, scheme + ' 전송 버튼 40×40', m.sendW + 'x' + m.sendH);
    ok(m.stkIcon && m.stkText === '', scheme + ' 이모티콘: 컬러 😊 대신 선 아이콘');
    ok(m.stkColor === m.plusColor, scheme + ' 이모티콘 아이콘 색 = [+] 아이콘 색', m.stkColor + ' / ' + m.plusColor);
    ok(m.text >= 216, scheme + ' 입력칸 넓어짐(예전 196px)', m.text + 'px');
    await (await pg.$('#noteForm')).screenshot({ path: OUT + '-' + scheme + '.png' });
    await pg.fill('#noteText', '오늘 저녁 뭐 먹을까?');
    await (await pg.$('#noteForm')).screenshot({ path: OUT + '-' + scheme + '-typed.png' });
    await pg.click('#stkBtn'); await sleep(300);
    ok((await pg.getAttribute('#stkBtn', 'aria-expanded')) === 'true', scheme + ' 이모티콘 판 열림');
    await pg.screenshot({ path: OUT + '-' + scheme + '-open.png' });
    await pg.fill('#noteText', '');
    ok(errs.length === 0, scheme + ' 오류 없음', errs.join(' | '));
    await ctx.close();
  }
  await b.close(); srv.close();
  const f = res.filter(x => !x).length; console.log(res.length + ' checks, ' + f + ' failure(s)'); process.exit(f ? 1 : 0);
})();

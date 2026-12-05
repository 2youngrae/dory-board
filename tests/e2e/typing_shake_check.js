const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 상대 '입력 중' 말풍선 때문에 채팅이 떨리던 것 점검(v1.9.10)
// 프레임마다 기준 말풍선의 화면 위치를 재서, 한 프레임에 크게 튀지 않는지·다시 그릴 때 깜빡이지 않는지 본다.
// node tests/e2e/typing_shake_check.js <저장소> <스크린샷 경로 앞부분(안 씀)>
const ROOT = process.argv[2];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8799);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', hasTouch: true });
  await ctx.route(/open-meteo|kakao|daum|supabase|googleapis|jsdelivr|unpkg/, r => r.abort());
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript(() => {
    const t = Date.now();
    const notes = Array.from({ length: 40 }, (_, i) => ({ id: 'n' + i, author: i % 2 ? '모고도리' : '도리', text: '채팅 ' + (i + 1), createdAt: t - (40 - i) * 60000, updatedAt: t - (40 - i) * 60000 }));
    localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
    localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes, chatRead: { '모고도리': t, '도리': t } }));
  });
  await pg.goto('http://127.0.0.1:8799/#tab=notes'); await sleep(1200);
  await pg.evaluate(() => {
    window.__rec = []; const box = document.getElementById('noteList');
    (function f() { const a = box.querySelector('[data-note-id="n39"]'); const ty = box.querySelector('.msg.typing');
      window.__rec.push({ y: a ? a.getBoundingClientRect().top : 0, ty: ty ? +getComputedStyle(ty).opacity : -1 }); requestAnimationFrame(f); })();
  });
  const T = on => pg.evaluate(o => CoupleBoardApp._debug.realtime.peerTyping({ user: '도리', typing: o, readAt: Date.now() }), on);
  const bottom = off => pg.evaluate(o => { const b = document.getElementById('noteList'); b.scrollTop = b.scrollHeight - b.clientHeight - o; }, off);
  const take = async fn => { await pg.evaluate(() => { window.__rec.length = 0; }); await fn(); await sleep(300); return pg.evaluate(() => window.__rec.slice()); };
  const maxStep = r => { let m = 0; for (let i = 1; i < r.length; i++) m = Math.max(m, Math.abs(r[i].y - r[i - 1].y)); return Math.round(m); };
  for (const off of [0, 50]) {
    await bottom(off); await sleep(400);
    const r = await take(async () => { await T(true); await sleep(700); await T(false); await sleep(1400); });
    const m = maxStep(r);
    ok(m <= 20, '끝에서 ' + off + 'px: 입력 중 생기고 접힐 때 한 프레임에 크게 튀지 않음(예전 61px)', m + 'px');
    ok(r[r.length - 1].ty === -1, '끝에서 ' + off + 'px: 입력 그침 뒤 말풍선 없어짐');
  }
  // 잠깐 멈췄다 다시 쓰면(0.5초) 떴다 꺼졌다 하지 않음
  await bottom(0); await sleep(300);
  const r2 = await take(async () => { for (let i = 0; i < 3; i++) { await T(true); await sleep(500); await T(false); await sleep(400); } await T(true); await sleep(300); });
  const ys = r2.map(x => Math.round(x.y)); let flips = 0, dir = 0; for (let i = 1; i < ys.length; i++) { const d = Math.sign(ys[i] - ys[i - 1]); if (d && dir && d !== dir) flips++; if (d) dir = d; }
  ok(flips === 0, '잠깐 멈췄다 다시 쓰면 그대로(오르내림 없음)', 'flips=' + flips);
  // 목록을 통째로 다시 그려도(동기화) 말풍선이 깜빡이지 않음
  const r3 = await take(async () => { await pg.evaluate(() => { const d = CoupleBoardApp._debug; d.setBoard(JSON.parse(JSON.stringify(d.board()))); }); await sleep(400); });
  ok(r3.every(x => x.ty === 1) && maxStep(r3) === 0, '다시 그려도 입력 중 말풍선이 깜빡이거나 움직이지 않음', JSON.stringify(r3.slice(0, 6).map(x => x.ty)));
  // 입력 중일 때 내가 보내면 내 말풍선은 '입력 중' 앞에(맨 끝은 늘 입력 중)
  await T(true);
  await pg.fill('#noteText', '나도 보냄'); await pg.keyboard.press('Enter'); await sleep(400);
  const order = await pg.evaluate(() => { const k = [...document.querySelectorAll('#noteList > .msg')]; return { last: k[k.length - 1].className, prev: k[k.length - 2].textContent.indexOf('나도 보냄') >= 0 }; });
  ok(/typing/.test(order.last) && order.prev, '내가 보낸 말풍선은 입력 중 앞에', JSON.stringify(order));
  // 상대 쪽지가 오면 입력 중 자리에서 바로 바뀜(같은 프레임)
  const t = Date.now();
  await T(true); await sleep(300);
  const r4 = await take(async () => { await pg.evaluate(a => CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'zz1', author: '도리', text: '왔어', createdAt: a, updatedAt: a }, readAt: a }), t); await sleep(500); });
  ok(r4[r4.length - 1].ty === -1 && await pg.evaluate(() => !!document.querySelector('[data-note-id="zz1"]')), '상대 쪽지가 오면 입력 중은 바로 없어지고 쪽지가 붙음');
  ok(errs.length === 0, '페이지 오류 없음', errs.join(' | '));
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

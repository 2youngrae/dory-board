const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 글자 크기 점검(v1.9.41, 아이폰 14 Pro 크기):
//   · 설정 '글자 크기' 다섯 단계 → html 글자 크기 16px × 단계, 글자·버튼·말풍선·탭바가 같은 비율로
//   · 보통에서는 예전과 같은 크기(16px·본문 15px·탭바 54px), 이 폰에만 저장, 다시 열어도 유지
//   · app.js보다 먼저(첫 페인트 스크립트) 적용, 작게 하면 채팅 한 줄에 더 많이 들어감
//   · 아주 크게에서도 어느 탭이든 가로로 넘치지 않음, 채팅은 맨 아래 그대로, 입력 칸 최대 높이도 비율대로
// node tests/e2e/font_scale_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.webp') ? 'image/webp' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8810);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const T = Date.now();
const LONG = '오늘 저녁에 같이 파스타 먹으러 갈래? 역 앞에 새로 생긴 집이 맛있대. 7시쯤 어때?';
const notes = Array.from({ length: 14 }, (_, i) => ({ id: 'n' + i, author: i % 2 ? '도리' : '모고도리', text: i === 13 ? LONG : '말 ' + i, createdAt: T - (14 - i) * 3e5, updatedAt: T }));
const BOARD = { shopping: [{ id: 's1', name: '우유 사기', owner: '도리', createdAt: T, updatedAt: T }], plans: [{ id: 'p1', title: '남산 데이트', when: '2099-12-20', createdAt: T, updatedAt: T }], anniversaries: [{ id: 'a1', title: '사귄 날', date: '2023-05-01', createdAt: T, updatedAt: T }], notes };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 14 Pro'], serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
  await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, x => x.abort());
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript(bd => { if (localStorage.getItem('couple-board:data:v1')) return; localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true })); localStorage.setItem('couple-board:data:v1', JSON.stringify(bd)); }, BOARD);
  const px = (sel, prop) => pg.evaluate(([s, p]) => { const e = document.querySelector(s); return e ? parseFloat(getComputedStyle(e)[p]) : -1; }, [sel, prop]);
  const longH = () => pg.evaluate(() => Math.round(document.querySelector('.msg[data-note-id="n13"] .bubble').getBoundingClientRect().height));
  const longLines = () => pg.evaluate(() => { const b = document.querySelector('.msg[data-note-id="n13"] .body'); return Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight)); });

  // ---- 보통(처음)
  await pg.goto('http://127.0.0.1:8810/#tab=notes'); await sleep(1500);
  ok(await px('html', 'fontSize') === 16 && await px('body', 'fontSize') === 15, '보통: html 16px · 본문 15px(예전과 같음)');
  const tab100 = await px('.tabbar', 'height'), in100 = await px('#noteText', 'fontSize');
  ok(tab100 >= 54 && in100 >= 15, '보통: 탭바·입력 칸 크기 그대로', tab100 + ' / ' + in100);
  const h100 = await longH(), l100 = await longLines(), bubFont100 = await px('.msg[data-note-id="n13"] .body', 'fontSize');
  // ---- 설정에서 아주 작게
  await pg.evaluate(() => { location.hash = '#tab=settings'; }); await sleep(700);
  ok(await pg.getAttribute('[data-fs="1"]', 'aria-pressed') === 'true' && /보통 \(100%\)/.test(await pg.textContent('#fontScaleHint')), '설정: 처음은 보통(100%) 눌림');
  await pg.click('[data-fs="0.85"]'); await sleep(400);
  ok(Math.abs(await px('html', 'fontSize') - 13.6) < 0.01, '아주 작게: html 13.6px(16 × 0.85)', String(await px('html', 'fontSize')));
  ok(await pg.getAttribute('[data-fs="0.85"]', 'aria-pressed') === 'true' && await pg.getAttribute('[data-fs="1"]', 'aria-pressed') === 'false' && /아주 작게 \(85%\)/.test(await pg.textContent('#fontScaleHint')), '눌린 단계·안내 문구');
  ok(await pg.evaluate(() => localStorage.getItem('couple-board:font-scale:v1')) === '0.85', '이 폰에 저장(localStorage)');
  ok(await pg.evaluate(() => !JSON.stringify(CoupleBoardApp._debug.board()).includes('font')), '보드(서버로 가는 것)에는 안 실림');
  await pg.evaluate(() => { location.hash = '#tab=notes'; }); await sleep(800);
  const f85 = await px('.msg[data-note-id="n13"] .body', 'fontSize');
  ok(Math.abs(f85 - bubFont100 * 0.85) < 0.05, '말풍선 글자도 85%', bubFont100 + '→' + f85);
  const tab85 = await px('.tabbar', 'height'), in85 = await px('#noteText', 'fontSize');
  ok(Math.abs(tab85 - tab100 * 0.85) < 2 && Math.abs(in85 - in100 * 0.85) < 0.05, '탭바 높이·입력 칸 글자도 같은 비율', tab100 + '→' + tab85 + ' / ' + in100 + '→' + in85);
  const l85 = await longLines(), h85 = await longH();
  ok(l85 < l100 || h85 < h100 * 0.8, '작게 하면 긴 말풍선이 더 짧아짐(한 줄에 더 많이)', `${l100}줄 ${h100}px → ${l85}줄 ${h85}px`);
  ok(await pg.evaluate(() => { const b = document.getElementById('noteList'); return b.scrollHeight - b.scrollTop - b.clientHeight < 80; }), '크기를 바꿔도 채팅은 맨 아래 그대로');
  await pg.screenshot({ path: OUT + '-85.png' });
  // ---- 다시 열어도 유지 + app.js 전에 적용(첫 페인트 스크립트)
  await pg.reload(); await sleep(1300);
  ok(Math.abs(await px('html', 'fontSize') - 13.6) < 0.01, '다시 열어도 아주 작게 유지');
  {
    const p2 = await ctx.newPage(); await p2.route(/app\.js/, x => x.abort());
    await p2.goto('http://127.0.0.1:8810/#tab=notes'); await sleep(500);
    ok(await p2.evaluate(() => document.documentElement.style.getPropertyValue('--fs') === '0.85' && Math.abs(parseFloat(getComputedStyle(document.documentElement).fontSize) - 13.6) < 0.01), 'app.js 없이도 첫 페인트 스크립트가 먼저 적용');
    await p2.close();
  }
  // ---- 아주 크게: 가로 넘침 없음
  await pg.evaluate(() => { location.hash = '#tab=settings'; }); await sleep(600);
  await pg.click('[data-fs="1.2"]'); await sleep(500);
  ok(Math.abs(await px('html', 'fontSize') - 19.2) < 0.01, '아주 크게: html 19.2px');
  const over = [];
  for (const t of ['today', 'shopping', 'plans', 'ann', 'notes', 'settings']) {
    await pg.evaluate(t => { location.hash = '#tab=' + t; }, t); await sleep(700);
    const o = await pg.evaluate(() => {
      const W = innerWidth, bad = [];
      if (document.documentElement.scrollWidth > W + 1) bad.push('doc ' + document.documentElement.scrollWidth);
      document.querySelectorAll('.view.active *, .tabbar, header').forEach(e => { if (e.closest('.sum-marquee, .couple-stage, .msg-photos, [hidden]')) return; const r = e.getBoundingClientRect(); if (r.width && (r.right > W + 1.5 || r.left < -1.5) && getComputedStyle(e).position !== 'fixed') bad.push((e.id || e.className || e.tagName) + ' ' + Math.round(r.left) + '~' + Math.round(r.right)); });
      return bad.slice(0, 5);
    });
    if (o.length) over.push(t + ': ' + o.join(', '));
    if (t === 'today' || t === 'notes') await pg.screenshot({ path: OUT + '-120-' + t + '.png' });
  }
  ok(!over.length, '아주 크게에서도 어느 탭이든 화면 밖으로 안 넘침(아이폰 14 Pro 393px)', over.join(' / '));
  // 입력 칸 최대 높이도 비율대로
  await pg.evaluate(() => { location.hash = '#tab=notes'; }); await sleep(600);
  await pg.fill('#noteText', '한 줄\n두 줄\n세 줄\n네 줄\n다섯 줄\n여섯 줄\n일곱 줄'); await sleep(300);
  const th = await px('#noteText', 'height');
  ok(th > 96 + 5 && th <= Math.round(96 * 1.2) + 1, '입력 칸 최대 높이도 1.2배(96 → 115px)', String(th));
  await pg.fill('#noteText', ''); await sleep(200);
  // 보통으로 되돌리면 그대로
  await pg.evaluate(() => { location.hash = '#tab=settings'; }); await sleep(500);
  await pg.click('[data-fs="1"]'); await sleep(400);
  ok(await px('html', 'fontSize') === 16 && await pg.evaluate(() => document.documentElement.style.getPropertyValue('--fs')) === '', '보통으로 되돌리면 16px(인라인 값도 지움)');
  ok(errs.length === 0, '페이지 오류 없음', errs.join('|'));
  await b.close(); srv.close();
  const fails = res.filter(x => !x).length;
  console.log(res.length + ' checks, ' + fails + ' failures');
  process.exit(fails ? 1 : 0);
})();

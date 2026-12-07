const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 보내기 전 사진 편집(v1.9.23) + 채팅 사진 한 장 원래 비율 점검.
// node tests/e2e/photo_edit_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8798);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const D = 'CoupleBoardApp._debug.photoEdit';
(async () => {
  const b = await chromium.launch();
  // 시험용 사진: 1200×800 가로 사진(색 띠 + 글자) — 브라우저에서 PNG로 만든다
  const mk = await b.newPage();
  const png = await mk.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 1200, 800); g.addColorStop(0, '#2a6f97'); g.addColorStop(1, '#ffd166'); x.fillStyle = g; x.fillRect(0, 0, 1200, 800);
    x.fillStyle = '#fff'; x.font = 'bold 160px sans-serif'; x.fillText('23:44', 300, 300); x.fillStyle = '#e8556d'; x.fillRect(500, 500, 200, 200); return c.toDataURL('image/png').split(',')[1]; });
  await mk.close();
  const file = { name: 'sea.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul' });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => {
      if (localStorage.getItem('couple-board:data:v1')) return;
      const t = Date.now();
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [{ id: 'n1', author: '도리', text: '사진 보내 봐', createdAt: t - 60000, updatedAt: t - 60000 }] }));
    });
    await pg.goto('http://127.0.0.1:8798/#tab=notes'); await sleep(1200);
    await pg.setInputFiles('#notePhoto', file);
    await pg.waitForFunction(() => document.querySelector('#notePhotoPreview .strip-edit'), null, { timeout: 10000 });
    ok(true, scheme + ' 사진을 붙이면 칸에 ✏️ 편집 버튼');
    await pg.screenshot({ path: OUT + '-' + scheme + '-strip.png' });
    await pg.click('#notePhotoPreview .strip-edit'); await sleep(400);
    let st = await pg.evaluate(D => eval(D).state(), D);
    ok(await pg.evaluate(D => eval(D).isOpen(), D) && st.mode === 'crop' && st.w === 1200 && st.h === 800, scheme + ' 편집기 열림(자르기, 원본 크기)', JSON.stringify(st));
    ok(await pg.isVisible('#peCrop') && await pg.evaluate(() => document.querySelectorAll('#peOpts [data-ratio]').length === 5), scheme + ' 자르기 틀·비율 다섯 개');
    // v1.9.26: 자유 비율 — 위·아래·왼쪽·오른쪽 선을 잡고 한 방향으로만 늘이고 줄이기
    ok(await pg.evaluate(() => ['n', 's', 'w', 'e'].every(h => { const el = document.querySelector('#peCrop .pe-h[data-h="' + h + '"]'); const r = el && el.getBoundingClientRect(); return r && r.width > 20 && r.height > 20; })), scheme + ' 선 네 개에 잡는 곳');
    const drag = async (h, dx, dy) => { const bb = await pg.locator('#peCrop .pe-h[data-h="' + h + '"]').boundingBox(); await pg.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await pg.mouse.down(); await pg.mouse.move(bb.x + bb.width / 2 + dx, bb.y + bb.height / 2 + dy, { steps: 5 }); await pg.mouse.up(); return pg.evaluate(D => eval(D).state().crop, D); };
    let ec = await drag('e', -60, 25);
    ok(ec.x === 0 && ec.y === 0 && ec.h === 800 && ec.w < 1200 && ec.w > 900, scheme + ' 오른쪽 선: 폭만 줄고 왼쪽·높이 그대로', JSON.stringify(ec));
    ec = await drag('n', 30, 50);
    ok(ec.y > 0 && ec.y + ec.h === 800 && ec.x === 0 && ec.w < 1200 && ec.w > 900, scheme + ' 위 선: 높이만 줄고 아래·폭 그대로', JSON.stringify(ec));
    const w0 = ec.w; ec = await drag('w', 40, 0);
    ok(ec.x > 0 && ec.x + ec.w === w0 && ec.h === 800 - (await pg.evaluate(D => eval(D).state().crop.y, D)), scheme + ' 왼쪽 선: 오른쪽 고정', JSON.stringify(ec));
    const h0 = ec.y + ec.h; ec = await drag('s', 0, -40);
    ok(ec.y + ec.h < h0 && ec.y + ec.h > 0, scheme + ' 아래 선: 위 고정·높이 줄어듦', JSON.stringify(ec));
    ec = await drag('e', 900, 0);
    ok(ec.x + ec.w === 1200, scheme + ' 선을 사진 밖으로 끌어도 사진 끝에서 멈춤', JSON.stringify(ec));
    await pg.click('#peOpts [data-ratio="free"]');
    // 1:1 비율 → 가운데 정사각형
    // 1:1 비율 → 가운데 정사각형
    await pg.click('#peOpts [data-ratio="1"]');
    st = await pg.evaluate(D => eval(D).state(), D);
    ok(st.crop.w === 800 && st.crop.h === 800 && st.crop.x === 200, scheme + ' 1:1 → 가운데 800×800', JSON.stringify(st.crop));
    // 오른쪽 아래 모서리를 끌어 줄이기(비율 유지)
    const se = await pg.locator('#peCrop .pe-h[data-h="se"]').boundingBox();
    await pg.mouse.move(se.x + se.width / 2, se.y + se.height / 2); await pg.mouse.down(); await pg.mouse.move(se.x - 60, se.y - 30, { steps: 5 }); await pg.mouse.up();
    st = await pg.evaluate(D => eval(D).state(), D);
    ok(st.crop.w === st.crop.h && st.crop.w < 800 && st.crop.x === 200 && st.crop.y === 0, scheme + ' 모서리 끌기: 정사각형 유지·반대쪽 고정', JSON.stringify(st.crop));
    // v1.9.26: 비율이 정해져 있으면 선을 끌어도 그 비율(정사각형) 유지
    const sq = st.crop; const sl = await drag('w', -40, 0);
    ok(sl.w === sl.h && sl.x + sl.w === sq.x + sq.w && sl.w > sq.w, scheme + ' 1:1에서 왼쪽 선: 정사각형 유지·오른쪽 고정', JSON.stringify(sl));
    // 틀 가운데를 끌어 옮기기
    const cb = await pg.locator('#peCrop').boundingBox();
    await pg.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2); await pg.mouse.down(); await pg.mouse.move(cb.x + cb.width / 2 + 500, cb.y + cb.height / 2 + 500, { steps: 5 }); await pg.mouse.up();
    st = await pg.evaluate(D => eval(D).state(), D);
    ok(st.crop.x + st.crop.w === 1200 && st.crop.y + st.crop.h === 800, scheme + ' 틀 옮기기는 사진 안에서 멈춤', JSON.stringify(st.crop));
    await pg.screenshot({ path: OUT + '-' + scheme + '-crop.png' });
    // 모자이크로 넘어가면 자르기 적용
    const cw = st.crop.w;
    await pg.click('.pe-mode[data-mode="mosaic"]'); await sleep(200);
    st = await pg.evaluate(D => eval(D).state(), D);
    ok(st.mode === 'mosaic' && st.w === cw && st.h === cw && st.undo === 1, scheme + ' 모자이크로 바꾸면 자른 크기 적용', JSON.stringify(st));
    ok(await pg.evaluate(() => document.querySelectorAll('#peOpts [data-size]').length === 3) && !(await pg.isVisible('#peCrop')), scheme + ' 모자이크: 굵기 세 가지·자르기 틀 숨김');
    const wb = await pg.locator('#peCanvas').boundingBox();
    const px = (x, y) => pg.evaluate(([x, y]) => Array.from(document.getElementById('peCanvas').getContext('2d').getImageData(x, y, 1, 1).data).slice(0, 3), [x, y]);
    // 문지르기 전후로 줄무늬 경계 근처 한 점이 바뀌는지
    const before = await pg.evaluate(() => { const c = document.getElementById('peCanvas'); return c.toDataURL().length; });
    await pg.mouse.move(wb.x + wb.width * 0.2, wb.y + wb.height * 0.3); await pg.mouse.down();
    await pg.mouse.move(wb.x + wb.width * 0.8, wb.y + wb.height * 0.4, { steps: 12 }); await pg.mouse.up();
    const after = await pg.evaluate(() => document.getElementById('peCanvas').toDataURL().length);
    ok(after !== before, scheme + ' 문지른 곳이 모자이크로 바뀜', before + ' → ' + after);
    st = await pg.evaluate(D => eval(D).state(), D);
    ok(st.undo === 2, scheme + ' 모자이크 한 획 = 되돌리기 한 번');
    await pg.screenshot({ path: OUT + '-' + scheme + '-mosaic.png' });
    // 그리기
    await pg.click('.pe-mode[data-mode="draw"]'); await sleep(150);
    ok(await pg.evaluate(() => document.querySelectorAll('#peOpts [data-color]').length === 6), scheme + ' 그리기: 색 여섯 개');
    await pg.click('#peOpts [data-color="#5cc48a"]');
    await pg.mouse.move(wb.x + wb.width * 0.3, wb.y + wb.height * 0.75); await pg.mouse.down(); await pg.mouse.move(wb.x + wb.width * 0.7, wb.y + wb.height * 0.75, { steps: 8 }); await pg.mouse.up();
    const g = await pg.evaluate(() => { const c = document.getElementById('peCanvas'); return Array.from(c.getContext('2d').getImageData(Math.round(c.width * 0.5), Math.round(c.height * 0.75), 1, 1).data).slice(0, 3); });
    ok(Math.abs(g[0] - 0x5c) < 8 && Math.abs(g[1] - 0xc4) < 8 && Math.abs(g[2] - 0x8a) < 8, scheme + ' 고른 색으로 그려짐', g.join(','));
    await pg.screenshot({ path: OUT + '-' + scheme + '-draw.png' });
    // 되돌리기: 그리기 지움
    await pg.click('#peUndo');
    const g2 = await pg.evaluate(() => { const c = document.getElementById('peCanvas'); return Array.from(c.getContext('2d').getImageData(Math.round(c.width * 0.5), Math.round(c.height * 0.75), 1, 1).data).slice(0, 3); });
    ok(!(Math.abs(g2[0] - 0x5c) < 8 && Math.abs(g2[1] - 0xc4) < 8), scheme + ' 되돌리기 → 그린 선 사라짐', g2.join(','));
    // 완료 → 칸이 편집본으로 바뀜
    await pg.click('#peDone'); await sleep(500);
    const slots = await pg.evaluate(D => eval(D).slots(), D);
    ok(!(await pg.evaluate(D => eval(D).isOpen(), D)) && slots.length === 1 && slots[0].edited && slots[0].state === 'ready', scheme + ' 완료 → 편집기 닫히고 칸은 편집본', JSON.stringify(slots));
    // 취소는 바꾸지 않음
    await pg.click('#notePhotoPreview .strip-edit'); await sleep(300);
    st = await pg.evaluate(D => eval(D).state(), D);
    ok(st.w === cw && st.h === cw, scheme + ' 다시 열면 편집본(정사각형)', st.w + 'x' + st.h);
    await pg.click('.pe-mode[data-mode="draw"]');
    await pg.mouse.move(wb.x + 40, wb.y + 40); await pg.mouse.down(); await pg.mouse.move(wb.x + 120, wb.y + 90, { steps: 4 }); await pg.mouse.up();
    await pg.click('#peCancel'); await sleep(200);
    const key2 = (await pg.evaluate(D => eval(D).slots(), D))[0].key;
    ok(key2 === slots[0].key, scheme + ' 취소하면 그대로');
    // 보내기 → 말풍선 사진은 정사각형(편집본) 그대로, 잘리지 않음
    await pg.fill('#noteText', '');
    await pg.click('#noteForm button[type="submit"]'); await sleep(900);
    const bub = await pg.evaluate(() => { const t = [...document.querySelectorAll('.msg.mine .bubble .thumb')].pop(); if (!t) return null; const r = t.getBoundingClientRect(); const im = t.querySelector('img'); return { w: Math.round(r.width), h: Math.round(r.height), nat: t.classList.contains('natural') && t.classList.contains('has-ratio'), iw: im.naturalWidth, ih: im.naturalHeight }; });
    ok(bub && bub.nat && Math.abs(bub.w - bub.h) <= 2 && bub.iw === bub.ih, scheme + ' 보낸 사진 = 편집본(정사각형)', JSON.stringify(bub));
    // 가로 사진 그대로 보내기 → 3:2로 보임(잘리지 않음)
    await pg.setInputFiles('#notePhoto', file);
    await pg.waitForFunction(() => document.querySelector('#notePhotoPreview .strip-edit'), null, { timeout: 10000 });
    await pg.click('#noteForm button[type="submit"]'); await sleep(900);
    const wide = await pg.evaluate(() => { const t = [...document.querySelectorAll('.msg.mine .bubble .thumb')].pop(); const r = t.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });
    ok(Math.abs(wide.w / wide.h - 1.5) < 0.03, scheme + ' 가로 사진은 원래 비율(3:2) 그대로', JSON.stringify(wide));
    // 세로로 아주 긴 사진(1:4) — 높이 360px까지, 폭이 줄어든다
    const tall = await pg.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 1200; const x = c.getContext('2d'); x.fillStyle = '#6fb7ff'; x.fillRect(0, 0, 300, 1200); return c.toDataURL('image/jpeg', 0.8); });
    await pg.evaluate(src => { const it = { id: 'tall1', author: '도리', text: '', photo: src, createdAt: Date.now(), updatedAt: Date.now() }; CoupleBoardApp._debug.quiz.recv({ event: 'note', payload: { user: '도리', item: it, sentAt: Date.now() } }); }, tall); await sleep(600);
    const tb = await pg.evaluate(() => { const t = document.querySelector('[data-note-id="tall1"] .thumb'); const r = t.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });
    ok(tb.h <= 362 && tb.h >= 340 && Math.abs(tb.w / tb.h - 0.25) < 0.02, scheme + ' 아주 긴 사진은 높이 360px까지(잘리지 않음)', JSON.stringify(tb));
    ok(await pg.evaluate(() => document.documentElement.scrollWidth <= 390), scheme + ' 가로 넘침 없음');
    await pg.screenshot({ path: OUT + '-' + scheme + '-chat.png' });
    ok(!errs.length, scheme + ' 페이지 오류 없음', errs.join(' | '));
    await ctx.close();
  }
  await b.close(); srv.close();
  const fail = res.filter(x => !x).length;
  console.log(res.length + ' checks, ' + fail + ' failure(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

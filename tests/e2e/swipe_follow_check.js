const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 손가락을 따라오는 넘기기(사진 크게 보기·올해 돌아보기)와 끌어 내려 닫기(위치·그림 퀴즈·날짜 고르기) 점검(v1.9.52)
// 손가락은 CDP Input.dispatchTouchEvent로 진짜처럼 움직인다. node tests/e2e/swipe_follow_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3], PORT = 8825;
http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.webp') ? 'image/webp' : p.endsWith('.png') ? 'image/png' : 'text/html' }); r.end(d); }); }).listen(PORT);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x !== undefined ? '  ' + JSON.stringify(x) : '')); };
const M = '모고도리', D = '도리';
(async () => {
  const b = await chromium.launch();
  for (const [name, calm] of [['iPhone 14 Pro', false], ['Galaxy S9+', false], ['iPhone 14 Pro', true]]) {
    const T = s => name + (calm ? '(움직임 줄이기)' : '') + ': ' + s;
    const ctx = await b.newContext({ ...devices[name], deviceScaleFactor: 1, serviceWorkers: 'block', timezoneId: 'Asia/Seoul', locale: 'ko-KR', reducedMotion: calm ? 'reduce' : 'no-preference', permissions: ['geolocation'], geolocation: { latitude: 37.5, longitude: 127 } });
    await ctx.route(u => u.hostname !== '127.0.0.1', r => r.abort());
    const pg = await ctx.newPage(); pg.setDefaultTimeout(6000); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(([m, d]) => {
      if (localStorage.getItem('couple-board:config:v1')) return;
      const at = new Date(new Date().getFullYear() - (new Date().getMonth() === 11 && new Date().getDate() >= 20 ? 0 : 1), 11, 15).getTime();
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: m, userManual: true }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [{ id: 's', name: '분리수거', done: true, createdAt: at, updatedAt: at }], plans: [{ id: 'p', title: '성수 산책', done: true, createdAt: at, updatedAt: at }], anniversaries: [{ id: 'a', title: '사귄 날', date: '2024-03-02', createdAt: 1, updatedAt: 1 }],
        notes: [1, 2, 3].map(i => ({ id: 'n' + i, author: d, text: '채팅', stk: i === 1 ? 'h.love' : undefined, createdAt: at + i, updatedAt: at + i })) }));
    }, [M, D]);
    await pg.goto('http://127.0.0.1:' + PORT + '/#tab=notes'); await sleep(900);
    const cdp = await ctx.newCDPSession(pg), W = pg.viewportSize().width, H = pg.viewportSize().height;
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [].concat(x).map((p, i) => Array.isArray(p) ? { x: p[0], y: p[1], id: i } : { x: p, y, id: 0 }) });
    /* 천천히 끌고 멈춘 뒤 뗀다. mid에서 화면을 본다 */
    const drag = async (x0, y0, x1, y1, o = {}) => {
      await touch('touchStart', x0, y0); const n = 10;
      for (let i = 1; i <= n; i++) { await touch('touchMove', x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n); await sleep(12); }
      await sleep(130); const mid = o.mid ? await o.mid() : null; if (!o.keep) await touch('touchEnd'); return mid;
    };
    /* 튕기기: CDP는 신호 하나에 수십 ms가 걸려 빠른 손짓을 못 만든다 → 페이지 안에서 8ms 간격으로 */
    const flick = (x, y, dx) => pg.evaluate(async ([x, y, dx]) => { const el = document.elementFromPoint(x, y), T = X => new Touch({ identifier: 7, target: el, clientX: X, clientY: y }), f = (k, X) => el.dispatchEvent(new TouchEvent(k, { bubbles: true, cancelable: true, touches: k === 'touchend' ? [] : [T(X)], changedTouches: [T(X)] }));
      f('touchstart', x); for (let i = 1; i <= 5; i++) { await new Promise(r => setTimeout(r, 8)); f('touchmove', x + dx * i / 5); } f('touchend', x + dx); }, [x, y, dx]);
    const settle = () => sleep(480);

    // ---------- 사진 크게 보기 ----------
    const pics = ['icon-192.png', 'icon-512.png', 'logo-72.png'].map(f => 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, f)).toString('base64'));
    const openLb = i => pg.evaluate(([p, i]) => CoupleBoardApp._debug.openLightbox(p, i), [pics, i]);
    const lb = () => pg.evaluate(p => { const im = document.getElementById('lightboxImg'), m = new DOMMatrix(getComputedStyle(im).transform), g = document.querySelector('.lb-ghost'); const gm = g && new DOMMatrix(getComputedStyle(g).transform), bx = document.getElementById('lightbox');
      return { open: bx.classList.contains('open'), n: document.getElementById('lightboxCount').textContent, i: p.indexOf(im.getAttribute('src')), x: Math.round(m.e), y: Math.round(m.f), s: +m.a.toFixed(2), ghost: g ? Math.round(gm.e) : null, gi: g ? p.indexOf(g.querySelector('img').getAttribute('src')) : null, bg: bx.style.background, op: bx.style.opacity }; }, pics);
    const clean = s => s.x === 0 && s.y === 0 && s.s === 1 && s.ghost === null && !s.bg && !s.op;
    await openLb(1); await sleep(250); let mid, s;
    mid = await drag(W * .6, H / 2, W * .6 - 60, H / 2 + 4, { mid: lb }); if (OUT && !calm) { await drag(W * .8, H / 2, W * .3, H / 2, { keep: true }); await pg.screenshot({ path: OUT + '-lb-' + name.slice(0, 3) + '.png' }); await touch('touchCancel'); }
    ok(mid.x === -60 && mid.gi === 2 && mid.ghost > 0, T('사진: 손가락만큼 따라오고 다음 사진이 옆에서 들어옴'), mid);
    await settle(); s = await lb(); ok(s.i === 1 && clean(s), T('사진: 살짝 밀면 제자리'), s);
    await drag(W * .8, H / 2, W * .3, H / 2); await settle(); s = await lb(); ok(s.i === 2 && s.n === '3 / 3' && clean(s), T('사진: 4분의 1 넘게 밀면 다음'), s);
    mid = await drag(W * .8, H / 2, W * .2, H / 2, { mid: lb }); await settle(); s = await lb(); ok(mid.x > -W * .2 && mid.x < 0 && mid.ghost === null && s.i === 2 && clean(s), T('사진: 마지막 장은 살짝만 끌리다 돌아옴'), [mid.x, s.i]);
    await flick(W * .4, H / 2, W * .4 + 60 - (W * .4)); await settle(); s = await lb(); ok(s.i === 1 && clean(s), T('사진: 짧아도 빠르게 튕기면 앞 장'), s);
    // 넘어가는 중에 또 밀기
    await flick(W * .4, H / 2, W * .8 - (W * .4)); await flick(W * .7, H / 2, W * .2 - (W * .7)); await settle(); s = await lb(); ok(s.i === 1 && s.n === '2 / 3' && clean(s), T('사진: 잇달아 밀어도 꼬이지 않음'), s);
    // 밀다가 두 손가락 → 확대
    await touch('touchStart', W / 2, H / 2); for (let i = 1; i < 6; i++) await touch('touchMove', W / 2 - i * 8, H / 2);
    await touch('touchStart', [[W / 2 - 40, H / 2], [W / 2 + 40, H / 2]]); await touch('touchMove', [[W / 2 - 100, H / 2], [W / 2 + 100, H / 2]]); await sleep(60); await touch('touchEnd'); await sleep(200);
    s = await lb(); ok(s.s > 2 && s.ghost === null && s.i === 1, T('사진: 밀다가 두 손가락을 대면 확대'), s);
    await drag(W / 2, H / 2, W / 2 - 60, H / 2); s = await lb(); ok(s.i === 1 && s.s > 2 && s.x < 0, T('사진: 확대 중에는 넘기지 않고 옮김'), s);
    await pg.evaluate(() => document.getElementById('lightboxClose').click()); await sleep(200); await openLb(0); await sleep(500);
    mid = await drag(W / 2, H * .4, W / 2 + 6, H * .4 + 90, { mid: lb }); await settle(); s = await lb(); ok(mid.y === 90 && /rgba/.test(mid.bg) && s.open && clean(s), T('사진: 아래로 조금 끌면 제자리'), [mid, s]);
    await drag(W / 2, H * .7, W / 2, H * .3); await settle(); s = await lb(); ok(s.open && clean(s), T('사진: 위로는 닫히지 않음'), s);
    await drag(W / 2, H * .3, W / 2, H * .3 + 260); await settle(); s = await lb(); ok(!s.open && clean(s), T('사진: 아래로 끌어내리면 닫힘'), s);
    await openLb(0); await sleep(500); s = await lb(); ok(s.open && s.i === 0 && clean(s), T('사진: 다시 열면 멀쩡함'), s);
    await touch('touchStart', W / 2, H / 2); await touch('touchMove', W / 2 + 2, H / 2 + 1); await touch('touchEnd'); await sleep(60); await touch('touchStart', W / 2, H / 2); await touch('touchEnd'); await sleep(480); s = await lb(); ok(s.s === 2.5, T('사진: 두 번 누르면 확대는 그대로'), s.s);
    await pg.evaluate(() => document.getElementById('lightboxClose').click()); await sleep(300);

    // ---------- 올해 돌아보기 ----------
    await pg.evaluate(() => CoupleBoardApp._debug.recap.open()); await sleep(800);
    const rc = () => pg.evaluate(() => { const st = CoupleBoardApp._debug.recap.state(), c = document.querySelector('#recapStage > .rc-card'), p = document.querySelector('.rc-peek'); return { open: CoupleBoardApp._debug.recap.isOpen(), card: st.cards[st.i], cls: c.className, x: Math.round(new DOMMatrix(getComputedStyle(c).transform).e), peek: p ? p.firstChild.className : null, px: p ? Math.round(new DOMMatrix(getComputedStyle(p).transform).e) : null, n: document.querySelectorAll('#recapStage .rc-card').length, bg: document.getElementById('recap').getAttribute('data-card'), pos: document.getElementById('recapPos').textContent, sx: document.getElementById('recapStage').scrollWidth - document.getElementById('recapStage').clientWidth, blob: st.blob }; });
    const flat = r => r.x === 0 && r.peek === null && r.n === 1;
    let r = await rc(); const total = +r.pos.split('/')[1]; ok(r.card === 'cover' && total >= 4, T('돌아보기: 열림'), r.pos);
    mid = await drag(W * .4, H / 2, W * .9, H / 2, { mid: rc }); await settle(); r = await rc(); ok(mid.x > 0 && mid.x < W * .2 && mid.peek === null && r.card === 'cover' && r.open && flat(r), T('돌아보기: 첫 장은 살짝만 끌리다 돌아옴'), mid.x);
    mid = await drag(W * .6, H / 2, W * .6 - 60, H / 2, { mid: rc }); await settle(); r = await rc(); ok(mid.x === -60 && /rc-c-chat/.test(mid.peek) && mid.px > 0 && r.card === 'cover' && flat(r), T('돌아보기: 따라오고, 살짝 밀면 제자리'), mid);
    if (OUT && !calm) { await drag(W * .8, H / 2, W * .35, H / 2, { keep: true }); await pg.screenshot({ path: OUT + '-rc-' + name.slice(0, 3) + '.png' }); await touch('touchCancel'); await settle(); }
    await drag(W * .8, H / 2, W * .3, H / 2); await settle(); r = await rc(); ok(r.card === 'chat' && r.bg === 'chat' && /rc-c-chat/.test(r.cls) && r.pos === '2 / ' + total && flat(r), T('돌아보기: 밀면 다음 장'), r);
    ok(await pg.evaluate(() => { const c = document.querySelector('.rc-stk'); if (!c) return false; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; return d.some(v => v > 0); }), T('돌아보기: 끌어서 넘긴 카드의 이모티콘이 그려져 있음'));
    await flick(W * .6, H / 2, W * .6 - 50 - (W * .6)); await flick(W * .6, H / 2, W * .6 - 50 - (W * .6)); await settle(); r = await rc(); ok(r.pos === '4 / ' + total && flat(r), T('돌아보기: 빠르게 두 번 튕기면 두 장'), r.pos);
    for (let i = 4; i < total; i++) { await drag(W * .8, H / 2, W * .3, H / 2); await settle(); } await sleep(300);
    r = await rc(); ok(r.card === 'end' && r.blob > 10000 && flat(r), T('돌아보기: 끌어서 간 마지막 장도 이미지가 준비됨'), [r.pos, r.blob]);
    await drag(W * .5, H * .5, W * .5 + 5, H * .3); r = await rc(); ok(r.card === 'end' && flat(r), T('돌아보기: 위아래로는 넘어가지 않음'));
    await pg.touchscreen.tap(W * .1, H * .15); await sleep(300); r = await rc(); ok(r.pos === (total - 1) + ' / ' + total, T('돌아보기: 눌러서 넘기기는 그대로'), r.pos);
    ok(r.sx <= 0, T('돌아보기: 가로 스크롤 없음'), r.sx); await pg.tap('#recapClose'); await sleep(300);

    if (calm) { ok(!errs.length, T('앱 오류 없음'), errs); await ctx.close(); continue; }
    // ---------- 끌어 내려 닫기 ----------
    const at = async sel => { const q = await (await pg.$(sel)).boundingBox(); return [q.x + q.width / 2, q.y + q.height / 2]; };
    const back = () => pg.evaluate(() => (history.state && history.state.doryBack) || '');
    await pg.evaluate(() => CoupleBoardApp._debug.setTab('notes')); await sleep(300);
    await pg.click('#notePhotoBtn'); await sleep(250); await pg.click('#noteLocBtn'); await sleep(600);
    const hid = id => pg.evaluate(id => { const e = document.getElementById(id); return e.hidden && !e.style.transform; }, id);
    let [x, y] = await at('#locSheet .loc-grab');
    mid = await drag(x, y, x, y + 50, { mid: () => pg.evaluate(() => document.getElementById('locSheet').style.transform) }); await settle(); ok(/50px/.test(mid) && !(await hid('locSheet')) && await pg.evaluate(() => !document.getElementById('locSheet').style.transform), T('위치 창: 조금 끌면 제자리'), mid);
    await drag(x, y, x, y + 160); await settle(); ok(await hid('locSheet') && await hid('locDim') && (await back()) !== 'loc', T('위치 창: 끌어내리면 닫힘'));
    await pg.evaluate(() => CoupleBoardApp._debug.quiz.start()); await sleep(600);
    [x, y] = await at('#drawSheet .loc-grab'); await drag(x, y, x, y + 160); await settle(); ok(await hid('drawSheet'), T('그림 퀴즈: 안 그렸으면 바로 닫힘'));
    await pg.evaluate(() => CoupleBoardApp._debug.quiz.start()); await sleep(600);
    const [px, py] = await at('#drawPad'); await drag(px, py - 40, px + 30, py + 60); await sleep(250); ok(!(await hid('drawSheet')) && await pg.evaluate(() => !document.getElementById('drawSend').disabled), T('그림 퀴즈: 그림판에서 아래로 그어도 창은 그대로'));
    [x, y] = await at('#drawSheet .loc-grab'); await drag(x, y, x, y + 160); await settle(); ok(await pg.isVisible('#confirmDialog') && !(await hid('drawSheet')), T('그림 퀴즈: 그리던 게 있으면 먼저 물어봄'), await pg.textContent('#confirmDialog')); if (OUT && !calm) await pg.screenshot({ path: OUT + '-draw-' + name.slice(0, 3) + '.png' });
    await pg.click('#confirmDialog button:has-text("계속 그리기")'); await sleep(250); ok(!(await hid('drawSheet')) && await pg.evaluate(() => !document.getElementById('drawSend').disabled), T('그림 퀴즈: 계속 그리기'));
    await drag(x, y, x, y + 160); await settle(); await pg.click('#confirmDialog button:has-text("지우고 닫기")'); await sleep(450); ok(await hid('drawSheet') && (await back()) !== 'draw', T('그림 퀴즈: 지우고 닫기'));
    // 날짜 고르기: 수정 창 위에서
    await pg.evaluate(() => { CoupleBoardApp._debug.setTab('ann'); }); await sleep(300); await pg.evaluate(() => CoupleBoardApp._debug.edit.open('anniversaries', 'a')); await sleep(500);
    const val = () => pg.inputValue('#editAnnDate'); const v0 = await val();
    await pg.evaluate(() => document.getElementById('editAnnDate')._dpField.click()); await sleep(500);
    const days = await pg.$$('.dp-sheet .dp-days button:not([disabled]):not(.sel)'); if (days.length) { await days[Math.min(12, days.length - 1)].click(); await sleep(100); }
    [x, y] = await at('.dp-grab'); await drag(x, y, x, y + 50); await settle(); ok(await pg.isVisible('.dp-sheet.in'), T('날짜 고르기: 조금 끌면 제자리'));
    await drag(x, y, x, y + 170); await sleep(500); ok(!(await pg.$('.dp-sheet')) && (await val()) === v0 && await pg.evaluate(() => document.getElementById('editSheet').classList.contains('open')) && (await back()) === 'edit', T('날짜 고르기: 끌어내리면 취소(날짜 그대로, 수정 창은 남음)'), [v0, await val(), await back()]);
    ok(!errs.length, T('앱 오류 없음'), errs); await ctx.close();
  }
  await b.close(); const f = res.filter(x => !x).length; console.log(res.length + ' checks, ' + f + ' failure(s)'); process.exit(f ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

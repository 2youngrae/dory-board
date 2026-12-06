const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 미니게임 화면 점검(v1.9.4): 가짜 서버(점수 표, schema.sql 19절 규칙)로 두 사람이 번갈아 게임한다.
// node tests/e2e/game_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8794);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
// 가짜 서버: 그날 최고 점수만, 높을 때만 바뀜
const DB = []; let clock = Date.parse('2026-12-05T00:00:00Z'); let saves = 0;
function stamp() { clock += 1000; return new Date(clock).toISOString(); }
function rpc(name, a) {
  if (name === 'dory_scores_since') return DB.filter(x => !a.p_since || x.updated_at > a.p_since);
  if (name === 'dory_score_save') {
    saves++;
    let row = DB.find(x => x.day === a.p_day && x.user_name === a.p_user && x.game === a.p_game);
    if (!row) { row = { day: a.p_day, user_name: a.p_user, game: a.p_game, score: a.p_score, updated_at: stamp() }; DB.push(row); }
    else if (a.p_score > row.score) { row.score = a.p_score; row.updated_at = stamp(); }
    return DB.filter(x => x.day === a.p_day && x.game === a.p_game);
  }
  return null;
}
(async () => {
  const b = await chromium.launch();
  async function phone(user, scheme) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul', hasTouch: true });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis/, r => r.abort());
    await ctx.route(/gm-test\.supabase\.co/, async r => {
      const u = r.request().url(); const m = /\/rest\/v1\/rpc\/(dory_score[a-z_]*)/.exec(u);
      if (m) { const out = rpc(m[1], JSON.parse(r.request().postData() || '{}')); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) }); }
      return r.abort();
    });
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(u => {
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: u, userManual: true, supa: { url: 'https://gm-test.supabase.co', key: 'anon-key-for-test-0123456789abcdef', room: 'gm-room' } }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [] }));
    }, user);
    await pg.goto('http://127.0.0.1:8794/#tab=notes'); await sleep(1200);
    return { ctx, pg, errs };
  }
  for (const scheme of ['light', 'dark']) {
    DB.length = 0; saves = 0;
    const A = await phone('모고도리', scheme), B = await phone('도리', scheme);
    ok(await A.pg.evaluate(() => !!document.getElementById('noteGameBtn').getBoundingClientRect().width), scheme + ' 채팅 머리에 🎮 버튼');
    await A.pg.click('#noteGameBtn'); await sleep(500);
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.game.isOpen() && document.querySelectorAll('.game-card').length === 8), scheme + ' 누르면 게임 일곱 개 + 그림 퀴즈 목록(v1.9.22)');
    ok(await A.pg.evaluate(() => document.getElementById('gameVs').textContent) === '0 : 0', scheme + ' 오늘의 대결 0 : 0');
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-list.png' });
    // 탑 쌓기 한 판: 실제 탭으로 시작 → 바로 탭(겹침) 몇 번
    await A.pg.click('[data-game="stack"]'); await sleep(400);
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.game.view()) === 'stack', scheme + ' 탑 쌓기 화면');
    const box = await A.pg.locator('#gameStage').boundingBox();
    ok(box && box.width > 300 && box.height > 300, scheme + ' 게임 판 크기', box && Math.round(box.width) + 'x' + Math.round(box.height));
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-ready.png' });
    await A.pg.locator('#gameStage').tap(); await sleep(200); // 시작
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.game.engine().state()) === 'play', scheme + ' 탭하면 시작');
    // 잘 맞춰 쌓는 봇(엔진 상태를 보고 탭) — 5층
    for (let n = 0; n < 5; n++) {
      await A.pg.waitForFunction(() => { const p = CoupleBoardApp._debug.game.engine().peek(); return Math.abs(p.movX - p.topX) < 6; }, null, { timeout: 5000 });
      await A.pg.locator('#gameStage').tap();
    }
    await sleep(300);
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.game.engine().score()) === 5, scheme + ' 5층 쌓음');
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-play.png' });
    // 일부러 빗나가게: 블록이 가장 멀 때 탭
    // 일부러 어긋나게: 블록이 멀리 있을 때 탭해서 깎아 내다 보면 빗나가 끝난다(5층 넘게 쌓이면 점수가 바뀌므로 깎기 전 점수만 본다)
    for (let n = 0; n < 30 && await A.pg.evaluate(() => CoupleBoardApp._debug.game.engine().state()) === 'play'; n++) {
      await A.pg.waitForFunction(() => { const e = CoupleBoardApp._debug.game.engine(); if (e.state() !== 'play') return true; const p = e.peek(); return Math.abs(p.movX - p.topX) > 0.85 * Math.max(p.topX, 360 - p.movW - p.topX); }, null, { timeout: 8000 });
      await A.pg.locator('#gameStage').tap(); await sleep(60);
    }
    await sleep(700);
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.game.engine().state()) === 'over', scheme + ' 빗나가면 끝');
    const over = await A.pg.evaluate(() => ({ hidden: document.getElementById('gameOver').hidden, msg: document.getElementById('gameOverMsg').textContent }));
    ok(!over.hidden && over.msg.indexOf('오늘 첫 기록') === 0, scheme + ' 끝 화면: 오늘 첫 기록', over.msg);
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-over.png' });
    await sleep(300);
    const final = await A.pg.evaluate(() => CoupleBoardApp._debug.game.last().score);
    ok(final >= 5 && DB.some(x => x.user_name === '모고도리' && x.game === 'stack' && x.score === final), scheme + ' 서버에 그 점수 저장', String(final));
    // 다시 하기 → 낮은 점수면 서버에 안 보냄
    const before = saves;
    await A.pg.click('#gameAgain'); await sleep(200);
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.game.engine().state()) === 'ready', scheme + ' 다시 하기 → 새 판');
    await A.pg.evaluate(() => CoupleBoardApp._debug.game.record('stack', 3)); await sleep(200);
    ok(saves === before, scheme + ' 기록보다 낮으면 서버에 안 보냄');
    // 도리: 같은 게임에서 더 높게 → 앞섬, 모고도리 쪽에 점 표시
    await B.pg.click('#noteGameBtn'); await sleep(400);
    await B.pg.evaluate(() => CoupleBoardApp._debug.game.record('stack', 99)); await sleep(400);
    await B.pg.evaluate(() => CoupleBoardApp._debug.game.list()); await sleep(200);
    const bres = await B.pg.evaluate(() => ({ vs: document.getElementById('gameVs').textContent, msg: document.getElementById('gameTodayMsg').textContent }));
    ok(bres.vs === '1 : 0' && bres.msg.indexOf('내가 앞서') === 0, scheme + ' 도리: 1 : 0 앞섬', JSON.stringify(bres));
    await A.pg.click('#gameToList').catch(() => {}); await A.pg.evaluate(() => CoupleBoardApp._debug.game.list());
    await A.pg.click('#gameClose'); await sleep(200);
    await A.pg.evaluate(() => CoupleBoardApp._debug.game.fetch(true)); await sleep(400);
    ok(await A.pg.evaluate(() => document.getElementById('noteGameBtn').classList.contains('has-dot')), scheme + ' 모고도리: 🎮 버튼에 점(도리가 앞섬)');
    await A.pg.click('#noteGameBtn'); await sleep(400);
    const ares = await A.pg.evaluate(() => ({ vs: document.getElementById('gameVs').textContent, rowTxt: document.querySelector('[data-game="stack"]').textContent }));
    ok(ares.vs === '0 : 1' && ares.rowTxt.indexOf('도리 99층 👑') >= 0, scheme + ' 모고도리: 0 : 1, 도리 99층 👑', JSON.stringify(ares));
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-vs.png' });
    // 점프·하트 타이밍도 열고 시작해서 끝까지 가는지(아무것도 안 하면 금방 끝남)
    for (const id of ['jump', 'tap']) {
      await A.pg.evaluate(g => CoupleBoardApp._debug.game.play(g), id); await sleep(200);
      await A.pg.locator('#gameStage').tap(); // 시작
      if (id === 'tap') { for (let i = 0; i < 3; i++) { await A.pg.waitForFunction(() => { const p = CoupleBoardApp._debug.game.engine().peek(); return Math.abs(p.p - p.zc) > p.zw; }); await A.pg.locator('#gameStage').tap(); await sleep(450); } }
      await A.pg.waitForFunction(() => CoupleBoardApp._debug.game.engine().state() === 'over', null, { timeout: 15000 });
      ok(true, scheme + ' ' + id + ': 시작해서 끝남');
      if (id === 'jump') { await sleep(400); await A.pg.screenshot({ path: OUT + '-' + scheme + '-jump-over.png' }); }
    }
    // v1.9.18: 새 게임 셋 — 목록 카드 6개(그림이 그려졌는지), 날기·달 점프는 끝까지, 풍선은 진짜 꾹 누르기/떼기
    await A.pg.evaluate(() => CoupleBoardApp._debug.game.list ? CoupleBoardApp._debug.game.list() : null); await sleep(300);
    const cards = await A.pg.evaluate(() => [...document.querySelectorAll('#gameBody [data-game]')].map(b => b.dataset.game));
    ok(['fly', 'balloon', 'moon'].every(id => cards.indexOf(id) >= 0) && cards.join(',') === 'jump,stack,tap,fly,balloon,moon,curl,quiz', scheme + ' 목록에 게임 7개 + 그림 퀴즈', cards.join(','));
    const artOk = await A.pg.evaluate(() => ['fly', 'balloon', 'moon'].every(id => {
      const c = document.querySelector('#gameBody [data-game="' + id + '"] canvas'); if (!c || !c.width) return false;
      const d = c.getContext('2d').getImageData(c.width - 4, Math.floor(c.height / 2), 1, 1).data; return d[3] > 0;
    }));
    ok(artOk, scheme + ' 새 게임 카드 그림이 그려짐');
    for (const id of ['fly', 'moon']) {
      await A.pg.evaluate(g => CoupleBoardApp._debug.game.play(g), id); await sleep(200);
      await A.pg.locator('#gameStage').tap(); // 시작
      if (id === 'moon') { // 발판이 비켜 있을 때 탭 → 떨어져 끝
        await A.pg.waitForFunction(() => { const p = CoupleBoardApp._debug.game.engine().peek(); return Math.abs(p.nx - p.hx) > p.nw / 2 + 20; });
        await A.pg.locator('#gameStage').tap();
      }
      await A.pg.waitForFunction(() => CoupleBoardApp._debug.game.engine().state() === 'over', null, { timeout: 15000 });
      ok(true, scheme + ' ' + id + ': 시작해서 끝남');
    }
    await A.pg.evaluate(() => CoupleBoardApp._debug.game.play('balloon')); await sleep(200);
    const sbox = await A.pg.locator('#gameStage').boundingBox();
    const cx = sbox.x + sbox.width / 2, cy = sbox.y + sbox.height / 2;
    await A.pg.mouse.click(cx, cy); await sleep(100); // 시작
    await A.pg.mouse.move(cx, cy); await A.pg.mouse.down(); await sleep(450);
    const mid = await A.pg.evaluate(() => CoupleBoardApp._debug.game.engine().peek());
    ok(mid.phase === 'blow' && mid.r > mid.min + 5, scheme + ' 풍선: 누르는 동안 커짐', JSON.stringify(mid));
    await A.pg.mouse.move(cx + 400, cy + 400); // 무대 밖으로 미끄러져도
    await A.pg.mouse.up(); await sleep(150);
    const got = await A.pg.evaluate(() => ({ s: CoupleBoardApp._debug.game.engine().score(), p: CoupleBoardApp._debug.game.engine().peek().phase }));
    ok(got.s > 0 && got.p !== 'blow', scheme + ' 풍선: 손 떼면 점수(무대 밖에서 떼도)', JSON.stringify(got));
    for (let i = 0; i < 3; i++) { // 계속 누르고 있으면 펑 → 셋 다 터지면 끝
      await A.pg.waitForFunction(() => CoupleBoardApp._debug.game.engine().peek().phase === 'idle', null, { timeout: 5000 });
      await A.pg.mouse.move(cx, cy); await A.pg.mouse.down();
      await A.pg.waitForFunction(() => CoupleBoardApp._debug.game.engine().peek().phase !== 'blow', null, { timeout: 8000 });
      await A.pg.mouse.up();
    }
    await A.pg.waitForFunction(() => CoupleBoardApp._debug.game.engine().state() === 'over', null, { timeout: 5000 });
    ok(true, scheme + ' 풍선: 세 번 터지면 끝');
    await sleep(500); await A.pg.screenshot({ path: OUT + '-' + scheme + '-balloon-over.png' });
    // v1.9.22: 고슴도치 컬링 — 진짜 마우스로 뒤로 끌었다 놓기 다섯 번
    await A.pg.evaluate(() => CoupleBoardApp._debug.game.play('curl')); await sleep(200);
    const cb = await A.pg.locator('#gameCanvas').boundingBox();
    const toScr = (x, y) => [cb.x + x / 360 * cb.width, cb.y + y / 440 * cb.height];
    await A.pg.mouse.click(cb.x + cb.width / 2, cb.y + cb.height / 2); await sleep(100); // 시작
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.game.engine().state()) === 'play' && await A.pg.evaluate(() => CoupleBoardApp._debug.game.engine().drag), scheme + ' 컬링: 끌기 게임으로 시작');
    for (let i = 0; i < 5; i++) {
      await A.pg.waitForFunction(() => { const e = CoupleBoardApp._debug.game.engine(); return e.state() !== 'play' || e.peek().phase === 'aim'; }, null, { timeout: 15000 });
      const p = await A.pg.evaluate(() => CoupleBoardApp._debug.game.engine().peek());
      const [sx, sy] = toScr(p.bx, p.by);
      await A.pg.mouse.move(sx, sy); await A.pg.mouse.down();
      await A.pg.mouse.move(sx + (i - 2) * 4, sy + 30, { steps: 4 });
      if (i === 0) { await sleep(50); await A.pg.screenshot({ path: OUT + '-' + scheme + '-curl-aim.png' }); }
      await A.pg.mouse.move(sx + (i - 2) * 8, sy + 70 + i * 6, { steps: 4 }); // 무대 밖으로 나가도 끌기는 이어진다
      await A.pg.mouse.up();
      if (i === 0) {
        await sleep(60);
        ok(await A.pg.evaluate(() => CoupleBoardApp._debug.game.engine().peek().phase) === 'slide', scheme + ' 컬링: 놓으면 굴러감');
      }
    }
    await A.pg.waitForFunction(() => CoupleBoardApp._debug.game.engine().state() === 'over', null, { timeout: 20000 });
    const cs = await A.pg.evaluate(() => ({ s: CoupleBoardApp._debug.game.engine().score(), left: CoupleBoardApp._debug.game.engine().peek().left }));
    ok(cs.left === 0 && cs.s >= 0, scheme + ' 컬링: 다섯 번 굴리면 끝', JSON.stringify(cs));
    await sleep(500); await A.pg.screenshot({ path: OUT + '-' + scheme + '-curl-over.png' });
    const w = await A.pg.evaluate(() => document.documentElement.scrollWidth);
    ok(w <= 390, scheme + ' 가로 넘침 없음', String(w));
    await A.pg.click('#gameClose'); await sleep(300);
    ok(!(await A.pg.evaluate(() => CoupleBoardApp._debug.game.isOpen())) && !(await A.pg.evaluate(() => CoupleBoardApp._debug.game.engine())), scheme + ' 닫으면 게임도 멈춤');
    ok(A.errs.length === 0 && B.errs.length === 0, scheme + ' 페이지 오류 없음', A.errs.concat(B.errs).join(' | '));
    await A.ctx.close(); await B.ctx.close();
  }
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 도트 캐릭터 점검(v1.9.6): 머리줄·빈 채팅 무대, 걷기·손잡기·반응·누르기, 가려지면 멈춤, 동작 줄이기.
// node tests/e2e/couple_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8795);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  async function phone(scheme, opt) {
    opt = opt || {};
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, reducedMotion: opt.reduce ? 'reduce' : 'no-preference', timezoneId: 'Asia/Seoul', hasTouch: true });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(o => {
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
      const t = new Date(); const k = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [{ id: 's1', name: '우유 사기', owner: '모고도리', done: false, createdAt: 1, updatedAt: 1 }], plans: [], anniversaries: o.ann ? [{ id: 'a1', title: '결혼기념일', date: k, yearly: true, createdAt: 1, updatedAt: 1 }] : [], notes: [] }));
    }, { ann: !!opt.ann });
    await pg.goto('http://127.0.0.1:8795/#tab=' + (opt.tab || 'shopping')); await sleep(900);
    return { ctx, pg, errs };
  }
  for (const scheme of ['light', 'dark']) {
    const A = await phone(scheme);
    const top = await A.pg.evaluate(() => { const c = document.querySelector('#coupleTop canvas'); const r = c && c.getBoundingClientRect(); return r && { w: r.width, h: r.height, right: r.right }; });
    ok(top && top.w >= 100 && top.h >= 40 && top.right <= 390, scheme + ' 머리줄에 무대', JSON.stringify(top));
    const st0 = await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state());
    ok(st0.running && !st0.still && st0.chars.length === 2, scheme + ' 움직이는 중', JSON.stringify(st0));
    await sleep(2500);
    const xs = await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state().chars.map(c => c.x));
    ok(xs[0] !== st0.chars[0].x || xs[1] !== st0.chars[1].x, scheme + ' 걸어 다님', JSON.stringify([st0.chars.map(c => c.x), xs]));
    // v1.9.8: 늘 상대 쪽을 본다(걷는 중에도) — 여러 순간을 찍어 보고, 그림의 눈 위치도 확인
    const looks = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); const out = []; for (let i = 0; i < 150; i++) { s.step(0.1); const st = s.state(); const [m, d] = st.chars; const near = Math.abs(d.x - m.x) <= 3; out.push(near || m.look === Math.sign(d.x - m.x), near || d.look === Math.sign(m.x - d.x), m.pose === 'walk' || d.pose === 'walk'); } return out; });
    ok(looks.filter((v, i) => i % 3 !== 2).every(Boolean) && looks.filter((v, i) => i % 3 === 2).some(Boolean), scheme + ' 걷는 중에도 늘 상대 쪽을 봄');
    const eyes = await A.pg.evaluate(() => { const col = (who, look) => { const g = DoryCouple.paint(who, { pose: 'walk', frame: 1, look }); for (let x = 0; x < 16; x++) for (let y = 0; y < 20; y++) if (g[y][x] === '#2b2030') return x; return -1; }; return ['모고도리', '도리'].map(w => [col(w, -1), col(w, 0), col(w, 1)]); });
    ok(eyes.every(([l, f, r]) => l < f && f < r), scheme + ' 그림: 왼쪽/앞/오른쪽 볼 때 눈 위치가 다름', JSON.stringify(eyes));
    // v1.9.8: 고슴도치 펫 — 주인을 따라다니고, 서 있으면 주인 쪽을 보고, 누르면 몸을 말고 폴짝
    const follow = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); let walked = false, near = 0, n = 0; for (let i = 0; i < 200; i++) { s.step(0.1); const st = s.state(); if (st.pet.pose === 'walk') walked = true; const o = st.chars.find(c => c.who === st.pet.owner); n++; if (Math.abs((o.x + 16) - (st.pet.x + 14)) < 60) near++; } return { walked, ratio: near / n }; });
    ok(follow.walked && follow.ratio > 0.6, scheme + ' 고슴도치가 주인을 졸졸 따라다님', JSON.stringify(follow));
    const pt = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); s.step(1.5); const p = s.state().pet; const r = document.querySelector('#coupleTop canvas').getBoundingClientRect(); return { x: r.left + p.x + 14, y: r.bottom - 8 }; });
    await A.pg.touchscreen.tap(pt.x, pt.y); await sleep(60);
    const pp = await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state().pet);
    ok(pp.pose === 'ball' && pp.jump > 0 && pp.say, scheme + ' 고슴도치를 누르면 몸 말고 폴짝 + 한마디', JSON.stringify(pp));
    await sleep(1200);
    // 손잡기
    const held = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); s.meet(); for (let i = 0; i < 200; i++) { s.step(0.1); if (s.state().mode === 'hold') return s.state(); } return s.state(); });
    ok(held.mode === 'hold' && held.chars.every(c => c.pose === 'hold') && held.hearts >= 1, scheme + ' 가운데서 만나 손잡고 하트', JSON.stringify(held));
    const petHold = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); s.step(2); return s.state(); });
    ok(petHold.mode !== 'hold' || (petHold.pet.pose === 'happy' && Math.abs(petHold.pet.x + 14 - (petHold.chars[0].x + petHold.chars[1].x + 32) / 2) < 12), scheme + ' 손잡으면 고슴도치가 둘 사이 발치로', JSON.stringify(petHold.pet));
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-top.png', clip: { x: 0, y: 0, width: 390, height: 90 } });
    // 할 일 완료 → 폴짝
    await A.pg.click('#view-shopping button.check');
    await sleep(120);
    const dn = await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state().chars[0]);
    ok(dn.jump > 0 || ['해냈다!', '끝!', '잘했지?', '최고야!'].includes(dn.say), scheme + ' 할 일 완료 → 모고도리 폴짝', JSON.stringify(dn));
    // 누르기
    await sleep(1800);
    const dori = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); const c = s.state().chars[1]; const r = document.querySelector('#coupleTop canvas').getBoundingClientRect(); return { x: r.left + c.x + 16, y: r.top + r.height - 34 }; }); // 머리 쪽(발치는 고슴도치 자리)
    await A.pg.touchscreen.tap(dori.x, dori.y); await sleep(80);
    const tp = await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state().chars[1]);
    ok(tp.say && tp.jump > 0, scheme + ' 도리를 누르면 폴짝 + 한마디', JSON.stringify(tp));
    // 상대 채팅 반응(폴짝이 끝난 뒤)
    await sleep(900);
    await A.pg.evaluate(() => CoupleBoardApp._debug.couple.react('chat', '도리')); await sleep(100);
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state().chars[1].pose) === 'wave', scheme + ' 채팅 오면 손 흔들기');
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-react.png', clip: { x: 0, y: 0, width: 390, height: 90 } });
    // 빈 채팅 화면
    await A.pg.evaluate(() => { location.hash = '#tab=notes'; }); await sleep(700);
    const chat = await A.pg.evaluate(() => { const c = document.querySelector('.empty .couple-stage-chat canvas'); const r = c && c.getBoundingClientRect(); return r && { w: r.width, h: r.height, run: CoupleBoardApp._debug.couple.chat().state().running }; });
    ok(chat && chat.w >= 200 && chat.h >= 100 && chat.run, scheme + ' 빈 채팅에 큰 무대', JSON.stringify(chat));
    await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.chat(); s.meet(); for (let i = 0; i < 200 && s.state().mode !== 'hold'; i++) s.step(0.1); });
    await sleep(100);
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-chat.png' });
    // 다른 탭으로 가면 채팅 무대는 멈춤
    await A.pg.evaluate(() => { location.hash = '#tab=shopping'; }); await sleep(500);
    ok(!(await A.pg.evaluate(() => CoupleBoardApp._debug.couple.chat().state().running)), scheme + ' 안 보이는 채팅 무대는 멈춤');
    const w = await A.pg.evaluate(() => document.documentElement.scrollWidth);
    ok(w <= 390, scheme + ' 가로 넘침 없음', String(w));
    ok(A.errs.length === 0, scheme + ' 페이지 오류 없음', A.errs.join(' | '));
    await A.ctx.close();
  }
  // 기념일 당일: 하루 한 번 만세
  const D = await phone('light', { ann: true }); await sleep(400);
  const an = await D.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state());
  ok(an.chars.every(c => c.pose === 'cheer' || c.pose === 'jump') && an.hearts > 3, '기념일 당일 둘이 만세 + 하트', JSON.stringify(an));
  await D.pg.screenshot({ path: OUT + '-ann.png', clip: { x: 0, y: 0, width: 390, height: 90 } });
  await D.pg.reload(); await sleep(1400);
  const an2 = await D.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state());
  ok(an2.hearts === 0 || an2.chars.every(c => c.pose !== 'cheer'), '같은 날 다시 열면 만세 안 함', JSON.stringify(an2));
  await D.ctx.close();
  // 동작 줄이기
  const R = await phone('light', { reduce: true });
  const x1 = await R.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state()); await sleep(1500);
  const x2 = await R.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state());
  ok(x1.still && x1.chars[0].x === x2.chars[0].x && x1.chars[1].x === x2.chars[1].x, '동작 줄이기면 걷지 않음');
  ok(R.errs.length === 0, '동작 줄이기 페이지 오류 없음', R.errs.join(' | '));
  await R.ctx.close();
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 손가락으로 쓰기 점검(v1.9.38):
//   · 시트(수정·미니게임·오늘의 질문·사진 모아보기)를 손잡이로 끌어 내리면 닫힘, 덜 끌면 제자리, ✕는 그대로
//   · 작은 버튼(체크 동그라미·⋯·오늘 탭 체크·설정 뒤로)의 누르는 자리가 둘레까지 넓어짐(보이는 크기는 그대로)
//   · 시트·문서는 끝에서 더 굴려도 뒤로 넘어가지 않음, 오늘 무대는 자기 층
// node tests/e2e/touch_ux_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.webp') ? 'image/webp' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8804);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const T = Date.now(), D = n => new Date(T + n * 864e5).toISOString().slice(0, 10);
const board = { shopping: Array.from({ length: 6 }, (_, i) => ({ id: 's' + i, name: '할 일 ' + i, owner: '아무나', memo: '', done: false, createdAt: T - i, updatedAt: T - i })),
  plans: Array.from({ length: 4 }, (_, i) => ({ id: 'p' + i, title: '데이트 ' + i, when: D(i * 3 + 1), memo: '', link: '', createdAt: T, updatedAt: T })),
  anniversaries: [], notes: [{ id: 'n1', author: '도리', text: '안녕', createdAt: T - 1000, updatedAt: T - 1000 }] };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
  await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase|youtube|ytimg/, r => r.abort());
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript(bd => { if (localStorage.getItem('couple-board:data:v1')) return; localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true })); localStorage.setItem('couple-board:data:v1', JSON.stringify(bd)); }, board);
  await pg.goto('http://127.0.0.1:8804/#tab=notes'); await sleep(1500);

  // 손가락 끌기(CDP 터치) — 시작점에서 dy만큼 steps번에 나눠 내린다
  const cdp = await ctx.newCDPSession(pg);
  const drag = async (x, y, dy, steps = 8, ms = 16) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + dy * i / steps }] }); await sleep(ms); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(450);
  };
  const isOpen = id => pg.evaluate(id => document.getElementById(id).classList.contains('open'), id);
  const handleAt = id => pg.evaluate(id => { const r = document.querySelector('#' + id + ' .handle .bar').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 + 4 }; }, id);

  // 1) 미니게임: 많이 끌면 닫힘
  await pg.click('#noteGameBtn'); await sleep(700);
  ok(await isOpen('gameSheet'), '미니게임 시트 열림');
  let h = await handleAt('gameSheet');
  await drag(h.x, h.y, 40, 4, 60); // 덜 끌기(천천히 40px)
  ok(await isOpen('gameSheet') && await pg.evaluate(() => document.getElementById('gameSheet').style.transform === ''), '조금만 끌면 제자리로(안 닫힘)');
  await drag(h.x, h.y, 200);
  ok(!(await isOpen('gameSheet')) && !(await pg.evaluate(() => CoupleBoardApp._debug.game.isOpen())), '손잡이를 200px 끌어 내리면 미니게임 닫힘');
  ok(await pg.evaluate(() => { const s = document.getElementById('gameSheet'); return s.style.transform === '' && s.style.transition === '' && !s.classList.contains('dragging'); }), '닫힌 뒤 끌기 흔적(인라인 스타일) 없음');
  // 다시 열어 ✕로 닫기 — 끌기 뒤에도 ✕가 그대로 눌림
  await pg.click('#noteGameBtn'); await sleep(700);
  ok(await isOpen('gameSheet'), '다시 열림(닫힌 뒤 다시 열기 정상)');
  await sleep(500); await pg.tap('#gameClose'); await sleep(500);
  ok(!(await isOpen('gameSheet')), '✕ 버튼은 그대로 닫힘');
  // 빠르게 튕기면(짧게) 닫힘
  await pg.click('#noteGameBtn'); await sleep(700); h = await handleAt('gameSheet');
  await drag(h.x, h.y, 70, 2, 0);
  ok(!(await isOpen('gameSheet')), '빠르게 튕겨 내리면(70px) 닫힘');

  // 2) 사진 모아보기 · 오늘의 질문
  await pg.click('#noteGalleryBtn'); await sleep(700); h = await handleAt('gallerySheet');
  await drag(h.x, h.y, 180);
  ok(!(await isOpen('gallerySheet')), '사진 모아보기도 끌어 내려 닫힘');
  await pg.click('#qaBar'); await sleep(800); h = await handleAt('qaSheet');
  await drag(h.x, h.y, 180);
  ok(!(await isOpen('qaSheet')), '오늘의 질문도 끌어 내려 닫힘');
  // 위로 끌거나 옆으로 끌면 아무 일 없음
  await pg.click('#qaBar'); await sleep(800); h = await handleAt('qaSheet');
  await drag(h.x, h.y, -120); await drag(h.x, h.y, 0, 6); 
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: h.x, y: h.y }] });
  for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: h.x + i * 25, y: h.y + i * 4 }] }); await sleep(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(400);
  ok(await isOpen('qaSheet'), '위로·옆으로 끌면 그대로 열려 있음');
  await pg.tap('#qaClose'); await sleep(500);

  // 3) 수정 시트(할 일)
  await pg.evaluate(() => { location.hash = '#tab=shopping'; }); await sleep(800);
  await pg.tap('#shopList .icon-btn.more'); await sleep(700);
  const edOpen = await isOpen('editSheet');
  if (!edOpen) { const mi = await pg.$('[role=menuitem]'); if (mi) { await mi.tap(); await sleep(700); } }
  ok(await isOpen('editSheet'), '할 일 수정 시트 열림');
  h = await handleAt('editSheet'); await drag(h.x, h.y, 200);
  ok(!(await isOpen('editSheet')), '수정 시트도 끌어 내려 닫힘');
  await pg.evaluate(() => document.querySelectorAll('[role=menu]').forEach(m => m.hidden = true)); await sleep(200);

  // 4) 누르는 자리 넓히기 — 버튼 둘레 6px 바깥을 눌러도 그 버튼
  const hit = sel => pg.evaluate(sel => { const el = document.querySelector(sel); if (!el) return 'none'; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); const pts = [[r.left - 6, r.top + r.height / 2], [r.right + 6, r.top + r.height / 2], [r.left + r.width / 2, r.top - 6], [r.left + r.width / 2, r.bottom + 6]];
    return { size: Math.round(r.width) + '×' + Math.round(r.height), hits: pts.map(([x, y]) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t)); }) }; }, sel);
  let x = await hit('#shopList .check'); ok(x.hits && x.hits.every(Boolean) && x.size === '26×26', '할 일 체크: 보이는 크기 26px 그대로, 둘레 6px 밖도 체크가 눌림', JSON.stringify(x));
  // ⋯는 카드 오른쪽 끝에 붙어 있어 오른쪽은 카드 밖(눌릴 것이 없음) — 왼쪽·위·아래만 본다
  x = await hit('#shopList .icon-btn.more'); ok(x.hits && x.hits[0] && x.hits[2] && x.hits[3], '할 일 ⋯: 둘레 6px 밖도 눌림(왼쪽·위·아래)', JSON.stringify(x));
  // 넓힌 자리로 실제 체크가 바뀜(제목 대신)
  const cr = await pg.evaluate(() => { const c = document.querySelector('#shopList .check'); c.scrollIntoView({ block: 'center' }); const r = c.getBoundingClientRect(); return { x: r.right + 5, y: r.top + r.height / 2, id: c.closest('[data-item]').getAttribute('data-item') }; });
  await pg.touchscreen.tap(cr.x, cr.y); await sleep(500);
  const done = await pg.evaluate(id => { const it = CoupleBoardApp._debug.board().shopping.find(x => x.id === id); return !!(it && (it.done || (it.doneBy && Object.keys(it.doneBy).length))); }, cr.id);
  ok(await isOpen('editSheet') === false && done, '체크 오른쪽 5px을 눌러도 체크됨(수정 창 안 열림)', cr.id + ' ' + done);
  await pg.evaluate(() => { location.hash = '#tab=plans'; }); await sleep(700);
  x = await hit('#planList .check'); ok(x.hits && x.hits.every(Boolean), '데이트 체크: 둘레도 눌림', JSON.stringify(x));
  await pg.evaluate(() => { location.hash = '#tab=today'; }); await sleep(800);
  x = await hit('.today-cb'); ok(x.hits && x.hits.every(Boolean) && x.size === '24×24', '오늘 탭 체크: 24px 그대로, 둘레도 눌림', JSON.stringify(x));
  await pg.evaluate(() => { location.hash = '#tab=settings'; }); await sleep(800);
  // 뒤로는 화면 왼쪽 위 구석(스크롤 칸 가장자리)이라 왼쪽·위는 칸 밖 — 오른쪽·아래만 본다
  x = await hit('#settingsBack'); ok(x.hits && x.hits[1] && x.hits[3], '설정 뒤로: 둘레도 눌림(오른쪽·아래)', JSON.stringify(x));

  // 5) 스타일
  await pg.evaluate(() => { location.hash = '#tab=today'; }); await sleep(700);
  const st = await pg.evaluate(() => ({ sheet: getComputedStyle(document.getElementById('gameSheet')).overscrollBehaviorY, html: getComputedStyle(document.documentElement).overscrollBehaviorY, handle: getComputedStyle(document.querySelector('#gameSheet .handle')).touchAction,
    hero: (() => { const e = document.getElementById('todayHero'); if (!e) return 'none'; const s = getComputedStyle(e); return s.isolation + ' ' + (s.transform !== 'none'); })() }));
  ok(st.sheet === 'contain' && st.html === 'contain' && st.handle === 'none', '시트·문서 끝에서 뒤로 안 넘어감 · 손잡이는 끌기 전용', JSON.stringify(st));
  ok(st.hero === 'isolate true', '오늘 무대(말풍선 그림 포함)는 자기 층', st.hero);
  await pg.evaluate(() => { location.hash = '#tab=today'; }); await sleep(600);
  await pg.screenshot({ path: OUT + '-today.png' });
  ok(errs.length === 0, '오류 없음', errs.join(' | '));
  await b.close(); srv.close();
  const f = res.filter(x => !x).length; console.log(res.length + ' checks, ' + f + ' failure(s)'); process.exit(f ? 1 : 0);
})();

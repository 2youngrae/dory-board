const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 채팅에서 담기 · 데이트 후기 점검(v1.9.50): 꾹 눌러 할 일로·데이트로 → 채워진 창 → 저장 / 다녀왔어요 → 한 줄 소감·또 갈래요 → 또 갈 곳
// node tests/e2e/pick_review_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3], PORT = 8822;
http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(PORT);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x !== undefined ? '  ' + JSON.stringify(x) : '')); };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
(async () => {
  const b = await chromium.launch();
  for (const [name, scheme, peer] of [['iPhone 14 Pro', 'light', 'v1.9.50'], ['Galaxy S9+', 'dark', '']]) {
    const T = s => name + ': ' + s;
    const ctx = await b.newContext({ ...devices[name], serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
    const asked = [];
    await ctx.route(u => !/^(127\.0\.0\.1|localhost)$/.test(u.hostname), r => { asked.push(r.request().postData() || r.request().url()); r.abort(); });
    const pg = await ctx.newPage(); pg.setDefaultTimeout(5000); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    const day = n => new Date(Date.now() + n * 86400000 + 9 * 3600000).toISOString().slice(0, 10);
    const sentNext = new Date(Date.now() - 30 * 60000 + 86400000 + 9 * 3600000).toISOString().slice(0, 10); // '내일'은 그 말을 보낸 날(30분 전) 기준 — 자정 직후에 돌려도 맞게
    await pg.addInitScript(([png, peer, d3]) => { if (localStorage.getItem('couple-board:data:v1')) return;
      const now = Date.now(), D = '도리', M = '모고도리'; let i = 0;
      const n = (id, author, text, more) => Object.assign({ id, author, text, createdAt: now - 60000 * (30 - i), updatedAt: now - 60000 * (30 - i++) }, more);
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: M, userManual: true }));
      localStorage.setItem('couple-board:link-preview:v1', JSON.stringify({ 'https://place.example.com/1': { t: now, ok: true, title: '어니언 성수 | 카카오맵', site: '카카오맵' } }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({
        versions: peer ? { [D]: peer, [M]: peer } : {}, anniversaries: [],
        shopping: [{ id: 's0', name: '도리 일', owner: D, createdAt: 1, updatedAt: 1 }],
        plans: [{ id: 'p1', title: '성수 산책', when: d3, createdAt: 1, updatedAt: 1, place: { name: '서울숲', address: '서울 성동구 뚝섬로 273', lat: 37.54, lng: 127.04 } },
          { id: 'p2', title: '을지로 노포', when: '2026-01-10', done: true, createdAt: 2, updatedAt: 2, place: { name: '노포', address: '서울 중구 을지로 1', lat: 37.56, lng: 126.99 }, review: { [D]: { text: '국물이 끝내줬어', again: true, t: 5 } } },
          { id: 'p3', title: '비 온 캠핑', when: '2026-01-03', done: true, createdAt: 3, updatedAt: 3 }],
        notes: [n('n1', D, '내일 세탁소에서 코트 찾아와줘 ㅠㅠ'), n('n2', D, '우리 여행 가기 전에 숙소 예약하자'), n('n3', D, '여기 가보고 싶다 https://place.example.com/1'),
          n('n4', M, '담주 토요일에 고기 먹으러 가자 ㅎㅎ'), n('n5', D, '', { photo: png, photos: [png] }),
          n('n6', M, '📍 뚝섬역', { loc: { lat: 37.547, lng: 127.047, name: '뚝섬역', addr: '서울 성동구 아차산로 18' } }), n('n7', D, '관리비 내야 돼'),
          n('n8', D, '이모티콘', { stk: 'm.hello' })] })); }, [PNG, peer, day(-3)]);
    await pg.goto('http://127.0.0.1:' + PORT + '/#tab=notes'); await sleep(1100);
    const board = () => pg.evaluate(() => CoupleBoardApp._debug.board());
    const live = async sec => (await board())[sec].filter(x => !x.deleted);
    const last = async sec => { const l = await live(sec); return l[l.length - 1]; };
    const toast = () => pg.evaluate(() => { const t = document.getElementById('toast'); return t.classList.contains('show') ? t.textContent : ''; });
    const tab = async t => { await pg.tap('.tabbar [data-tab="' + t + '"]'); await sleep(400); };
    const sheet = () => pg.evaluate(() => document.getElementById('editSheet').classList.contains('open'));
    const dialog = () => pg.evaluate(() => document.getElementById('confirmDialog').hidden ? '' : document.getElementById('confirmTitle').textContent);
    const here = () => pg.evaluate(() => document.querySelector('.view.active').id);
    const acts = id => pg.evaluate(id => { CoupleBoardApp._debug.note.openPicker(id); return [...document.querySelectorAll('.msg-menu[data-menu-for="' + id + '"] .msg-act')].map(x => x.textContent); }, id);
    const pick = async (id, act) => { await acts(id); await sleep(150); await pg.tap('.msg-menu[data-menu-for="' + id + '"] [data-act="' + act + '"]'); await sleep(400); };
    const V = id => pg.inputValue('#' + id);
    const txt = sel => pg.textContent(sel);
    const shot = async s => { if (OUT) await pg.screenshot({ path: OUT + '-' + s + '-' + scheme + '.png' }); };

    // --- 메뉴: 손가락으로 꾹 누르면 뜬다 · 화면 밖으로 안 나간다
    const bub = await pg.evaluate(() => { const n = document.querySelector('.msg[data-note-id="n4"] .bubble'); n.scrollIntoView({ block: 'center' }); const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await pg.mouse.move(bub.x, bub.y); await pg.mouse.down(); await sleep(650); await pg.mouse.up(); await sleep(300);
    const menu = await pg.evaluate(() => { const m = document.querySelector('.msg-menu'); if (!m) return null; const w = innerWidth; const bs = [...m.querySelectorAll('.msg-act')]; return { t: bs.map(x => x.textContent), fit: bs.every(x => { const r = x.getBoundingClientRect(); return r.left >= 0 && r.right <= w && r.height >= 30; }), rows: new Set(bs.map(x => Math.round(x.getBoundingClientRect().top))).size }; });
    ok(menu && menu.t.join() === '복사,공지,할 일로,데이트로,수정,삭제' && menu.fit && menu.rows <= 2, T('꾹 누르면 할 일로·데이트로가 있고 화면 안에 들어온다'), menu);
    await shot('menu');
    ok((await acts('n1')).join() === '복사,공지,할 일로,데이트로', T('상대 채팅도 담을 수 있다'));
    ok((await acts('n6')).join() === '복사,공지,데이트로,삭제', T('위치는 데이트로만'), await acts('n6'));
    ok(!(await acts('n8')).some(x => /할 일로|데이트로/.test(x)), T('이모티콘은 담지 않는다'));

    // --- 할 일로: 채워진 창, 저장해야 담긴다
    const n0 = (await live('shopping')).length;
    await pick('n1', 'todo');
    ok(await sheet() && (await txt('#h-edit')) === '할 일로 담기' && !(await pg.$('.msg-menu')), T('메뉴가 닫히고 담기 창이 뜬다'), await txt('#h-edit'));
    ok((await V('editName')) === '세탁소에서 코트 찾아와줘' && (await pg.getAttribute('#editBody [data-eowner="모고도리"]', 'aria-pressed')) === 'true', T('이름은 말투 그대로, 부탁받은 사람이 담당'), await V('editName'));
    ok((await V('editRemind')) === sentNext + 'T09:00', T('내일 → 알림 다음 날 오전 9시'), [await V('editRemind'), await txt('#editRemindFoldSum')]);
    ok(!(await pg.$('#editDelete')) && (await txt('#editBody')).includes('저장을 눌러야'), T('지우기 대신 안내'));
    await shot('todo');
    await pg.tap('#editCancel'); await sleep(350);
    ok((await live('shopping')).length === n0 && !(await sheet()) && (await here()) === 'view-notes', T('취소하면 아무것도 안 담긴다'));
    await pick('n1', 'todo'); await pg.touchscreen.tap(150, 20); await sleep(350);
    ok(!(await sheet()) && !(await dialog()), T('안 고쳤으면 바깥을 눌러 바로 닫힘'));
    await pick('n1', 'todo'); await pg.fill('#editName', ''); await pg.tap('#editSave'); await sleep(200);
    ok(await sheet() && (await toast()).includes('할 일을 적어'), T('빈 이름은 막는다'), await toast());
    await pg.fill('#editName', '코트 찾기'); await pg.evaluate(() => history.back()); await sleep(400);
    ok(await sheet() && (await dialog()).includes('버릴까요'), T('고쳤으면 뒤로 가기도 먼저 묻는다')); await pg.tap('#confirmCancel'); await sleep(250);
    await pg.tap('#editSave'); await sleep(400);
    let it = await last('shopping');
    ok(it.name === '코트 찾기' && it.owner === '모고도리' && it.remindAt === new Date(sentNext + 'T09:00:00+09:00').toISOString() && it.remindTo === '모두' && !it.done && it.id, T('저장하면 고친 대로 담긴다'), it);
    ok((await live('shopping')).length === n0 + 1 && (await live('notes')).length === 8 && (await here()) === 'view-notes', T('하나만 담기고 채팅은 그대로'));
    const tb = await toast(); await shot('added');
    ok(/담았어요|동기화/.test(tb), T('담았다고 알려 준다'), tb);
    await pick('n2', 'todo');
    ok((await V('editName')) === '여행 가기 전에 숙소 예약하자' && (await pg.getAttribute('#editBody [data-eowner="' + (peer ? '둘 다' : '아무나') + '"]', 'aria-pressed')) === 'true', T(peer ? '~하자 → 둘 다' : '상대 버전을 모르면 둘 다 대신 아무나'));
    await pg.tap('#editSave'); await sleep(400);
    ok((await toast()).includes('할 일에 담았어요'), T('담은 곳을 알려 준다'), await toast());
    await pg.tap('#toast .toast-undo'); await sleep(500); it = await last('shopping');
    ok((await here()) === 'view-shopping' && await pg.isVisible('#shopList [data-item="' + it.id + '"]') && !(await toast()), T("'보기'로 가면 방금 담은 것이 보인다"), await here());
    await pg.tap('#shopFilter [data-filter="mine"]').catch(() => {}); await tab('notes');
    await pick('n5', 'todo'); ok((await V('editName')) === '' && !(await pg.getAttribute('#editPhotoPreview', 'hidden')), T('사진만 있는 채팅: 사진을 붙이고 이름은 비워 둔다'));
    await pg.fill('#editName', '사진 속 물건 사기'); await pg.tap('#editSave'); await sleep(400); it = await last('shopping');
    ok(it.name === '사진 속 물건 사기' && /^data:image/.test(it.photo || ''), T('사진도 함께 담긴다'));
    await pg.tap('#toast .toast-undo'); await sleep(500); ok(await pg.isVisible('#shopList [data-item="' + it.id + '"]'), T('필터에 가려질 것이면 전체로 바꿔 보여 준다')); await tab('notes');

    // --- 데이트로
    await pick('n4', 'plan');
    ok((await txt('#h-edit')) === '데이트로 담기' && (await V('editTitle')) === '고기 먹기' && (await V('editMemo')) === '담주 토요일에 고기 먹으러 가자 ㅎㅎ' && /^\d{4}-\d\d-\d\d$/.test(await V('editWhen')) && new Date(await V('editWhen')).getUTCDay() === 6 && !(await pg.$('#editPlanDone')), T('할 것만 제목으로, 날짜는 칸에, 원래 말은 메모에'), [await V('editTitle'), await V('editWhen')]);
    await shot('plan'); await pg.tap('#editSave'); await sleep(400); it = await last('plans');
    ok(it.title === '고기 먹기' && !it.done && it.when && !('review' in it), T('데이트에 담긴다'), it); ok((await toast()).includes('데이트에 담았어요'), T('데이트 안내'), await toast());
    await pick('n3', 'plan'); ok((await V('editTitle')) === '어니언 성수', T('여기 + 링크: 미리보기 제목으로'), await V('editTitle')); await pg.tap('#editSave'); await sleep(400);
    const lk = (await last('plans')).id;
    await pick('n6', 'plan'); ok((await V('editTitle')) === '뚝섬역' && (await txt('#editPlaceName')).includes('뚝섬역'), T('위치: 장소까지 채워진다')); await pg.tap('#editSave'); await sleep(400); it = await last('plans');
    ok(it.place && it.place.lat === 37.547 && it.place.address === '서울 성동구 아차산로 18', T('장소가 함께 담긴다'), it.place);
    await tab('plans');
    ok((await pg.getAttribute('#planList [data-item="' + lk + '"] .memo-line a', 'href')) === 'https://place.example.com/1', T('메모의 링크를 카드에서 열 수 있다'));

    // --- 다녀왔어요 → 후기
    ok(await pg.isVisible('#planFilter [data-pfilter="again"]'), T("'또 갈래요'가 있으면 또 갈 곳 칩"));
    if (await pg.getAttribute('#planPastToggle', 'aria-expanded') === 'false') { await pg.tap('#planPastToggle'); await sleep(300); }
    ok((await txt('[data-item="p2"] .plan-rv')).trim() === '도리 국물이 끝내줬어 · 또 갈래요', T('상대 후기가 카드에'), await txt('[data-item="p2"] .plan-rv'));
    ok(await pg.isVisible('[data-item="p2"] .review-add') && !(await pg.$('[data-item="p1"] .review-add')), T('다녀온 곳에만 후기 남기기'));
    await pg.evaluate(() => document.querySelector('[data-item="p1"] .check').scrollIntoView({ block: 'center' })); await pg.tap('[data-item="p1"] .check'); await sleep(400);
    ok(await sheet() && (await txt('#h-edit')) === '어땠어요?' && (await txt('#editCancel')) === '건너뛰기' && (await txt('.review-title')) === '성수 산책', T('다녀왔어요 → 바로 후기 창'));
    const lay = await pg.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const c = r('#editCancel'), t = r('#h-edit'), s = r('#editSave'); return { row: Math.abs(c.top + c.height / 2 - (s.top + s.height / 2)) < 6, gap: t.left >= c.right && s.left >= t.right, one: c.height < 44, undo: r('#reviewUndo').height >= 39 }; });
    ok(lay.row && lay.gap && lay.one && lay.undo, T('머리 줄이 겹치지 않는다'), lay);
    ok(!(await toast()), T('안내 글이 후기 창을 가리지 않는다'), await toast());
    await shot('review');
    await pg.tap('#reviewUndo'); await sleep(400);
    const p1 = async () => (await live('plans')).find(x => x.id === 'p1');
    ok(!(await p1()).done && !(await sheet()), T('잘못 눌렀으면 두 번에 되돌린다'));
    await pg.tap('[data-item="p1"] .check'); await sleep(400); await pg.tap('#editCancel'); await sleep(400);
    ok((await toast()).includes('다녀온 곳') && await pg.isVisible('#toast .toast-undo'), T('건너뛰면 옮겼다고 알리고 되돌릴 수 있다'), await toast());
    ok((await p1()).done && !(await p1()).review && (await txt('#planCount')) !== null, T('건너뛰어도 다녀온 곳, 후기는 없음'));
    await pg.evaluate(() => document.querySelector('[data-item="p1"] .review-add').scrollIntoView({ block: 'center' })); await pg.tap('[data-item="p1"] .review-add'); await sleep(400);
    ok(await sheet() && !(await pg.$('#reviewUndo')), T('나중에 남길 때는 되돌리기 단추가 없다'));
    await pg.fill('#editReviewText', '노을이 예뻤어'); await pg.tap('#editReviewAgain'); await pg.touchscreen.tap(150, 20); await sleep(300);
    ok(await sheet() && (await dialog()).includes('버릴까요'), T('쓰던 후기는 바깥을 눌러도 먼저 묻는다')); await pg.tap('#confirmCancel'); await sleep(250);
    await pg.tap('#editSave'); await sleep(400);
    let rv = (await p1()).review; ok(rv && rv['모고도리'].text === '노을이 예뻤어' && rv['모고도리'].again && !rv['도리'], T('후기는 내 이름으로 남는다'), rv);
    ok((await toast()).includes('후기를 남겼어요') && !(await pg.$('[data-item="p1"] .review-add')), T('남기고 나면 남기기 단추는 사라진다'));
    await pg.evaluate(() => document.querySelector('[data-item="p2"]').scrollIntoView({ block: 'center' })); await pg.tap('[data-item="p2"] .title'); await sleep(400);
    ok(await pg.isVisible('#editReviewText') && (await txt('#editBody .plan-rv')).includes('국물이 끝내줬어'), T('수정 창에서도 후기를 적고, 상대 것은 보기만'));
    await shot('edit-done');
    const at = (await live('plans')).find(x => x.id === 'p2').review['도리'].t;
    await pg.fill('#editReviewText', '줄이 길었어'); await pg.tap('#editSave'); await sleep(400);
    const p2 = (await live('plans')).find(x => x.id === 'p2'); ok(p2.review['도리'].t === at && p2.review['도리'].text === '국물이 끝내줬어' && p2.review['모고도리'].text === '줄이 길었어' && !p2.review['모고도리'].again, T('상대 후기는 그대로'), p2.review);
    await pg.evaluate(() => document.querySelector('[data-item="p1"]').scrollIntoView({ block: 'center' })); await sleep(2800); await shot('cards');

    ok(await pg.evaluate(() => { const v = document.getElementById('view-plans'); return v.scrollWidth <= v.clientWidth; }), T('데이트 탭이 옆으로 밀리지 않는다'));

    // --- 또 갈 곳
    await pg.evaluate(() => document.querySelector('#planFilter').scrollIntoView({ block: 'center' })); await pg.tap('#planFilter [data-pfilter="again"]'); await sleep(300);
    ok((await pg.$$eval('#planList [data-item]', l => l.map(x => x.getAttribute('data-item')).sort().join())) === 'p1,p2', T('또 갈 곳만 모아 본다'));
    const chips = await pg.evaluate(() => { const p = document.querySelector('#planFilter'); return { over: p.scrollWidth - p.clientWidth }; }); ok(chips.over <= 1, T('칩 네 개가 한 줄에'), chips);
    await pg.tap('#planMapToggle'); await sleep(500);
    const mc = await pg.evaluate(() => { const b = document.querySelector('#planMapFilter [data-mfilter="again"]'), r = b.getBoundingClientRect(); return { t: b.textContent, on: b.getAttribute('aria-pressed'), right: b.parentNode.scrollWidth <= b.parentNode.clientWidth + 1, hidden: b.hidden }; });
    ok(mc.t === '또 갈 곳 2' && mc.on === 'true' && mc.right && !mc.hidden, T('지도에도 또 갈 곳 칩'), mc);
    await shot('map'); await pg.tap('#planMapClose'); await sleep(500);
    await pg.reload(); await sleep(900); await tab('plans');
    ok((await p1()).review['모고도리'].text === '노을이 예뻤어', T('다시 켜도 후기가 남아 있다'));

    ok(!errs.length, T('앱 오류 없음'), errs); ok(!asked.some(x => /세탁소|코트|고기/.test(decodeURIComponent(String(x)))), T('채팅 문장을 바깥으로 보내지 않는다'));
    await ctx.close();
  }
  await b.close(); const bad = res.filter(x => !x).length; console.log(res.length + ' checks, ' + bad + ' failure(s)'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

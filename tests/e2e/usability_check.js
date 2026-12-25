const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 사용성 점검(v1.9.49): 되돌리기 · 줄 눌러 수정 · 수정 창 지키기(바깥·뒤로 가기) · 추가한 것이 보이는지 · 빈 칸 안내
// node tests/e2e/usability_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3], PORT = 8821;
http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(PORT);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x !== undefined ? '  ' + JSON.stringify(x) : '')); };
(async () => {
  const b = await chromium.launch();
  for (const [name, scheme] of [['iPhone 14 Pro', 'light'], ['Galaxy S9+', 'dark']]) {
    const T = s => name + ': ' + s;
    const ctx = await b.newContext({ ...devices[name], serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); pg.setDefaultTimeout(5000); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    const day = n => { const d = new Date(Date.now() + n * 86400000 + 9 * 3600000); return d.toISOString().slice(0, 10); };
    await pg.addInitScript(([d2, past]) => { if (localStorage.getItem('couple-board:data:v1')) return;
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({
        shopping: [{ id: 's1', name: '분리수거', owner: '모고도리', createdAt: 3, updatedAt: 3 }, { id: 's2', name: '물 주기', owner: '도리', repeat: { freq: 'daily' }, createdAt: 2, updatedAt: 2 }, { id: 's3', name: '장보기', owner: '둘 다', createdAt: 1, updatedAt: 1 }],
        plans: [{ id: 'p1', title: '저녁 약속', when: d2, createdAt: 1, updatedAt: 1 }, { id: 'p2', title: '옛 데이트', when: past, done: true, createdAt: 1, updatedAt: 1 }],
        anniversaries: [{ id: 'a1', title: '처음 만난 날', date: '2024-05-05', yearly: true, createdAt: 1, updatedAt: 1 }],
        bucket: [{ id: 'b1', title: '오로라', createdAt: 1, updatedAt: 1 }], notes: [] })); }, [day(0), day(-9)]);
    await pg.goto('http://127.0.0.1:' + PORT + '/#tab=shopping'); await sleep(900);
    const board = () => pg.evaluate(() => CoupleBoardApp._debug.board());
    const one = async (sec, id) => (await board())[sec].find(x => x.id === id);
    const live = async sec => (await board())[sec].filter(x => !x.deleted);
    const toast = () => pg.evaluate(() => { const t = document.getElementById('toast'); return t.classList.contains('show') ? t.textContent : ''; });
    const undo = async () => { await pg.tap('#toast .toast-undo'); await sleep(350); };
    const tab = async t => { await pg.tap('.tabbar [data-tab="' + t + '"]'); await sleep(400); };
    const sheet = () => pg.evaluate(() => document.getElementById('editSheet').classList.contains('open'));
    const dialog = () => pg.evaluate(() => document.getElementById('confirmDialog').hidden ? '' : document.getElementById('confirmTitle').textContent);
    const back = async () => { await pg.evaluate(() => history.back()); await sleep(400); };
    const here = () => pg.evaluate(() => document.querySelector('.view.active').id);

    // --- 체크 되돌리기
    await pg.tap('[data-item="s1"] .check'); await sleep(350);
    ok((await one('shopping', 's1')).done && (await toast()).includes('완료했어요'), T('체크하면 알려 준다'), await toast());
    if (OUT) await pg.screenshot({ path: OUT + '-undo-' + scheme + '.png' });
    const box = await pg.evaluate(() => { const r = document.querySelector('.toast-undo').getBoundingClientRect(), t = document.querySelector('.tabbar').getBoundingClientRect(); return { h: r.height, one: document.getElementById('toast').getBoundingClientRect().height < 56, over: r.bottom > t.top, right: r.right <= innerWidth }; });
    ok(box.h >= 39 && box.one && !box.over && box.right, T('되돌리기: 한 줄 · 누르는 칸 넉넉 · 탭바를 안 가림'), box);
    await undo(); ok(!(await one('shopping', 's1')).done, T('되돌리기로 완료가 풀린다'));
    await pg.tap('[data-item="s2"] .check'); await sleep(350);
    ok((await live('shopping')).filter(x => x.name === '물 주기').length === 2, T('반복 할 일은 다음 회차가 생기고'), await toast());
    await undo(); const wat = (await live('shopping')).filter(x => x.name === '물 주기');
    ok(wat.length === 1 && !wat[0].done, T('되돌리면 다음 회차도 거둬들인다'), wat.length);
    await pg.tap('[data-item="s3"] .check'); await sleep(350);
    ok((await toast()).includes('내 몫 완료'), T('둘 다: 내 몫 안내'), await toast());
    await undo(); const both = await one('shopping', 's3'); ok(!both.done && !((both.doneBy || {})['모고도리'] || {}).d, T('둘 다: 내 몫만 풀린다'), both.doneBy);

    // --- 줄 눌러 수정
    await pg.tap('[data-item="s1"] .title'); await sleep(350); ok(await sheet(), T('할 일 이름을 눌러 수정'));
    await pg.tap('#editCancel'); await sleep(350); ok(!(await sheet()) && (await here()) === 'view-shopping', T('취소하면 그 탭 그대로'), await here());

    // --- 수정 창 지키기
    await pg.tap('[data-item="s1"] .title'); await sleep(350);
    await pg.touchscreen.tap(150, 20); await sleep(350); ok(!(await sheet()) && !(await dialog()), T('안 고쳤으면 바깥을 눌러 바로 닫힘'));
    await pg.tap('[data-item="s1"] .title'); await sleep(350); await pg.fill('#editName', '고치는 중');
    await pg.touchscreen.tap(150, 20); await sleep(350);
    ok((await sheet()) && (await dialog()).includes('버릴까요'), T('고쳤으면 바깥을 눌러도 먼저 묻는다'), await dialog());
    if (OUT) await pg.screenshot({ path: OUT + '-discard-' + scheme + '.png' });
    await pg.tap('#confirmCancel'); await sleep(250);
    ok((await sheet()) && (await pg.inputValue('#editName')) === '고치는 중', T('계속 고치기: 쓴 글 그대로'));
    await back(); ok((await sheet()) && (await dialog()).includes('버릴까요'), T('뒤로 가기도 먼저 묻는다'));
    await back(); ok((await sheet()) && !(await dialog()), T('물음 창에서 뒤로 가기: 물음만 닫힌다'));
    await pg.tap('#editSave'); await sleep(400); ok((await one('shopping', 's1')).name === '고치는 중' && !(await sheet()), T('저장은 묻지 않는다'));
    await pg.tap('[data-item="s1"] .title'); await sleep(350); await back();
    ok(!(await sheet()) && (await here()) === 'view-shopping', T('안 고쳤으면 뒤로 가기는 창만 닫는다'), await here());
    await pg.tap('[data-item="s1"] .title'); await sleep(350); await pg.tap('#editBody [data-eowner="도리"]'); await back();
    ok(await dialog(), T('담당만 바꿔도 묻는다')); await pg.tap('#confirmOk'); await sleep(400);
    ok(!(await sheet()) && (await one('shopping', 's1')).owner === '모고도리', T('버리기: 저장 안 됨'));
    // 창을 연 채 알림으로 채팅이 열린 뒤 창을 닫아도 채팅에 머문다
    await pg.tap('[data-item="s1"] .title'); await sleep(350); await pg.evaluate(() => CoupleBoardApp._debug.switchTab ? CoupleBoardApp._debug.switchTab('notes') : document.querySelector('.tabbar [data-tab="notes"]').click()); await sleep(300);
    await pg.evaluate(() => document.getElementById('editCancel').click()); await sleep(500);
    ok((await here()) === 'view-notes', T('창을 닫아도 옛 탭으로 되돌아가지 않는다'), await here());

    // --- 추가한 것이 보이는지
    await tab('shopping'); await pg.tap('#shopFilter [data-filter="mine"]');
    await pg.tap('#shopForm button[type=submit]'); await sleep(250); ok((await toast()).includes('할 일을 적어'), T('빈 할 일: 앱 안내'), await toast());
    await pg.fill('#shopName', '새 일'); await pg.tap('#shopForm button[type=submit]'); await sleep(350);
    ok(await pg.isVisible('#shopList >> text=새 일') && (await toast()).includes('추가했어요'), T('내 담당 필터에서 추가해도 보인다'), await toast());
    await pg.evaluate(() => document.activeElement.blur()); await sleep(250);
    await pg.tap('#shopOptToggle'); await pg.tap('#shopOwner [data-owner="도리"]'); await pg.tap('#shopRepeat [data-repeat="daily"]'); await pg.fill('#shopMemo', '메모'); await pg.tap('#shopOptToggle');
    const hint = await pg.textContent('#shopOptToggle .opt-hint'); ok(hint === '도리 · 메모 · 매일', T('접은 옵션 줄에 고른 값'), hint);
    if (OUT) await pg.screenshot({ path: OUT + '-options-' + scheme + '.png' });
    await pg.fill('#shopName', '도리 일'); await pg.tap('#shopForm button[type=submit]'); await sleep(350);
    const d1 = (await live('shopping')).find(x => x.name === '도리 일'); ok(d1.owner === '도리' && d1.memo === '메모' && d1.repeat && d1.repeat.freq === 'daily', T('접고 추가해도 담당·반복·메모가 저장된다'), d1);
    ok((await pg.textContent('#shopOptToggle .opt-hint')).startsWith('담당자'), T('추가하면 옵션은 처음대로'));
    await pg.fill('#shopName', '다음 일'); await pg.tap('#shopForm button[type=submit]'); await sleep(350);
    ok((await live('shopping')).find(x => x.name === '다음 일').owner === '아무나', T('다음 할 일에 담당이 몰래 이어지지 않는다'));
    await pg.evaluate(() => document.activeElement.blur());

    // --- 데이트
    await tab('plans'); await pg.tap('#planList [data-item="p1"] .title'); await sleep(350); ok(await sheet(), T('데이트 카드를 눌러 수정')); await pg.tap('#editCancel'); await sleep(350);
    await pg.tap('#planList [data-item="p1"] .check'); await sleep(400); await pg.tap('#editCancel'); await sleep(350); ok((await toast()).includes('다녀온 곳'), T('다녀옴 안내(v1.9.50: 후기 창을 건너뛴 뒤)'), await toast());
    await undo(); ok(!(await one('plans', 'p1')).done, T('다녀옴 되돌리기'));
    await pg.tap('#planFilter [data-pfilter="done"]'); await pg.tap('#planToggle'); await sleep(250); await pg.tap('#planForm button[type=submit]'); await sleep(250);
    ok((await toast()).includes('제목'), T('빈 제목: 앱 안내'), await toast());
    await pg.fill('#planTitle', '새 데이트'); await pg.tap('#planForm button[type=submit]'); await sleep(350);
    ok(await pg.isVisible('#planList >> text=새 데이트'), T('다녀온 곳 필터에서 추가해도 보인다'));

    await pg.tap('#planToggle'); await sleep(200); await pg.fill('#planTitle', '지난 곳'); await pg.evaluate(d => { document.getElementById('planWhen').value = d; }, day(-3)); await pg.tap('#planForm button[type=submit]'); await sleep(300);
    ok((await toast()).includes('지난 데이트'), T('지난 날짜로 추가하면 어디 있는지 알려 준다'), await toast());

    // --- 기념일
    await tab('ann'); await pg.tap('#annCal button[data-day="' + day(0) + '"]'); await sleep(350);
    ok((await toast()).includes('붙였어요') && (await toast()).includes('저녁 약속'), T('하트: 날짜와 그날 일정을 알려 준다'), await toast());
    if (OUT) await pg.screenshot({ path: OUT + '-heart-' + scheme + '.png' });
    await undo(); ok((await live('hearts')).length === 0, T('하트 되돌리기'));
    await pg.evaluate(() => document.querySelector('#annList [data-item="a1"] .title').scrollIntoView({ block: 'center' })); await pg.tap('#annList [data-item="a1"] .title'); await sleep(350); ok(await sheet(), T('기념일 줄을 눌러 수정')); await pg.tap('#editCancel'); await sleep(350);
    await pg.tap('#annToggle'); await sleep(250); await pg.fill('#annTitle', '음력 생일'); await pg.tap('#annLunar'); await pg.tap('#annYearly'); await pg.tap('#annForm button[type=submit]'); await sleep(300);
    ok((await toast()).includes('날짜를 골라') && await pg.evaluate(() => document.activeElement.classList.contains('dp-field')), T('날짜를 빼먹으면 그 칸을 짚어 준다'), await toast());
    await pg.evaluate(() => { document.getElementById('annDate').value = '1994-03-03'; }); await pg.tap('#annForm button[type=submit]'); await sleep(350);
    const an = (await live('anniversaries')).find(x => x.title === '음력 생일'); ok(an && an.lunar && !an.yearly, T('고른 대로 저장'), an);

    // --- 오늘 탭 · 사용자
    await tab('today'); await pg.tap('[data-bucket="b1"] .today-cb'); await sleep(350); await undo(); ok(!(await one('bucket', 'b1')).done, T('버킷리스트 되돌리기'));
    const tid = await pg.getAttribute('.today-todo', 'data-today-item'); await pg.tap('[data-today-item="' + tid + '"] .today-cb'); await sleep(350); ok(!(await pg.isVisible('[data-today-item="' + tid + '"]')), T('오늘 탭에서 체크하면 빠지고')); await undo(); ok(await pg.isVisible('[data-today-item="' + tid + '"]'), T('되돌리면 다시 보인다'));
    await pg.tap('#todaySettings'); await sleep(350); await pg.tap('#userSwitch [data-user="도리"]'); await sleep(300); await undo();
    ok(await pg.evaluate(() => JSON.parse(localStorage.getItem('couple-board:config:v1')).user) === '모고도리', T('사용자 잘못 바꿈 되돌리기'));
    ok(await pg.evaluate(() => { const e = document.documentElement, t = document.getElementById('toast'), a = parseFloat(getComputedStyle(t).bottom); e.style.setProperty('--kb', '300px'); const z = parseFloat(getComputedStyle(t).bottom); e.style.removeProperty('--kb'); return Math.round(z - a); }) === 300, T('키보드만큼 안내 글이 올라온다'));
    ok(!errs.length, T('오류 없음'), errs); await ctx.close();
  }
  await b.close(); const bad = res.filter(x => !x).length; console.log(res.length + ' checks, ' + bad + ' failure(s)'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

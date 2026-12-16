process.env.TZ = 'Asia/Seoul'; // 브라우저(timezoneId Asia/Seoul)와 같은 날짜로 시험 데이터를 만든다(자정~오전 9시에 날짜가 어긋나던 것)
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// '오늘' 탭(v1.9.17: 오늘 홈 + 놀이) 점검 — 라이트·다크
// node tests/e2e/today_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8792);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const DATA = () => { const t = Date.now(); const k = d => { const x = new Date(t + d * 864e5); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  return {
    shopping: [{ id: 's1', name: '관리비 내기', owner: '모고도리', createdAt: 1, updatedAt: 1, remindAt: new Date(new Date().setHours(0, 5, 0, 0)).toISOString() },
      { id: 's2', name: '택배 부치기', owner: '아무나', createdAt: 2, updatedAt: 2 }],
    plans: [{ id: 'p', title: '성수 카페', when: k(1), place: { name: '어니언 성수', address: '서울', lat: 37.5, lng: 127 }, createdAt: 1, updatedAt: 1 }],
    anniversaries: [{ id: 'a', title: '도리 생일', date: k(12).replace(/^\d{4}/, '1995'), yearly: true, createdAt: 1, updatedAt: 1 }, { id: 'b', title: '사귄 날', date: k(-9), createdAt: 1, updatedAt: 1 }],
    bucket: [{ id: 'k1', title: '제주도 한 달 살기', done: true, doneAt: Date.parse('2025-07-01'), by: '도리', createdAt: 1, updatedAt: 1 }, { id: 'k2', title: '오로라 보러 가기', by: '모고도리', createdAt: 2, updatedAt: 2 }],
    notes: [] }; };
(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul' });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    const data = DATA();
    await pg.addInitScript(d => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
      localStorage.setItem('couple-board:tab:v1', 'notes');
      localStorage.setItem('couple-board:weather:v1', JSON.stringify({ lat: 37.5, lon: 127, temp: 3.2, code: 0, at: Date.now() }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify(d)); }, data);
    await pg.goto('http://127.0.0.1:8792/'); await sleep(1200);
    const B = () => pg.evaluate(() => JSON.parse(localStorage.getItem('couple-board:data:v1')));

    // ---- 1. 처음 화면·아래 탭 ----
    const t0 = await pg.evaluate(() => ({ view: document.querySelector('.view.active').id, tabs: [...document.querySelectorAll('.tabbar [data-tab]')].map(e => e.getAttribute('data-tab') + ':' + e.querySelector('.lbl').textContent.trim()), on: document.querySelector('.tabbar .active').getAttribute('data-tab') }));
    ok(t0.view === 'view-today' && t0.on === 'today', scheme + ' 마지막 탭이 채팅이어도 오늘부터 열림', JSON.stringify(t0));
    ok(t0.tabs.join(',') === 'today:오늘,shopping:할 일,plans:데이트,ann:기념일,notes:채팅', scheme + ' 아래 탭: 오늘·할 일·데이트·기념일·채팅(설정 없음)', t0.tabs.join(','));
    const tb = await pg.evaluate(() => [...document.querySelectorAll('.tabbar [data-tab]')].map(e => Math.round(e.getBoundingClientRect().width)));
    ok(Math.min(...tb) >= 70, scheme + ' 아래 탭 칸 너비 넉넉', tb.join(','));

    // ---- 2. 맨 위 카드들 ----
    const top = await pg.evaluate(() => ({ days: document.getElementById('todayDays').textContent, wx: document.getElementById('todayWx').hidden ? '' : document.getElementById('todayWx').textContent,
      ann: document.getElementById('todayAnnCard').textContent, plan: document.getElementById('todayPlanCard').textContent,
      cv: !!document.querySelector('#coupleToday canvas'), cvw: (document.querySelector('#coupleToday canvas') || { width: 0 }).width,
      q: document.querySelector('#todayQa .today-q').textContent, todos: [...document.querySelectorAll('#todayTodos .today-todo-t')].map(e => e.textContent) }));
    ok(top.days === '함께한 지 10일째', scheme + ' 함께한 날(사귄 날부터, 첫날 1일째)', top.days);
    ok(/맑음/.test(top.wx) && /3/.test(top.wx), scheme + ' 날씨 칩', top.wx);
    ok(/도리 생일/.test(top.ann) && /D-12/.test(top.ann), scheme + ' 다가오는 기념일 D-12', top.ann);
    ok(/성수 카페/.test(top.plan) && /D-1/.test(top.plan) && /내일/.test(top.plan) && /어니언 성수/.test(top.plan), scheme + ' 다음 데이트 D-1·장소', top.plan);
    ok(top.cv && top.cvw > 300, scheme + ' 큰 캐릭터 무대', String(top.cvw));
    ok(top.q.length > 3, scheme + ' 오늘의 질문 글', top.q);
    ok(top.todos.join(',') === '관리비 내기,택배 부치기', scheme + ' 오늘 할 일(오늘 알림 먼저)', top.todos.join(','));
    const over = await pg.evaluate(() => [document.documentElement.scrollWidth, [...document.querySelectorAll('#view-today *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).map(e => e.id || e.className).slice(0, 5)]);
    ok(over[0] <= 390 && over[1].length === 0, scheme + ' 가로로 넘치는 것 없음', JSON.stringify(over));
    await pg.screenshot({ path: OUT + '-' + scheme + '-top.png' });

    // ---- 3. 할 일 체크·카드 이동 ----
    await pg.click('#todayTodos .today-cb'); await sleep(250);
    ok((await B()).shopping.find(x => x.id === 's1').done === true, scheme + ' 오늘 카드에서 할 일 체크하면 완료');
    ok(await pg.evaluate(() => [...document.querySelectorAll('#todayTodos .today-todo-t')].map(e => e.textContent).join(',') === '택배 부치기'), scheme + ' 끝낸 할 일은 오늘 카드에서 빠짐');
    await pg.click('#todayPlanCard'); await sleep(250);
    ok(await pg.evaluate(() => document.querySelector('.view.active').id === 'view-plans'), scheme + ' 다음 데이트 카드 → 데이트 탭');
    await pg.click('.tabbar [data-tab="today"]'); await sleep(300);

    // ---- 4. 설정 ⚙·뒤로 ----
    await pg.click('#todaySettings'); await sleep(300);
    ok(await pg.evaluate(() => document.querySelector('.view.active').id === 'view-settings' && !!document.getElementById('startTabSwitch')), scheme + ' ⚙ → 설정');
    await pg.click('#settingsBack'); await sleep(300);
    ok(await pg.evaluate(() => document.querySelector('.view.active').id === 'view-today'), scheme + ' 설정 ‹ → 오늘로 돌아옴');

    // ---- 5. 놀이: 대결·게임·밸런스 ----
    const vs = await pg.evaluate(() => ({ head: document.querySelector('#todayVs .today-sec').textContent, btn: document.getElementById('todayVsBtn').textContent, games: [...document.querySelectorAll('#todayGames [data-today-game]')].map(e => e.getAttribute('data-today-game')).join(',') }));
    ok(/오늘의 대결/.test(vs.head) && /(시간|분) 남음/.test(vs.head) && vs.btn === '한 판 하러 가기', scheme + ' 오늘의 대결 카드', JSON.stringify(vs));
    ok(vs.games === 'stack,word,quiz', scheme + ' 미니게임: 탑 쌓기 + 영어 한 문장 + 그림 퀴즈(v1.9.45)', vs.games);
    await pg.click('#todayGames [data-today-game="stack"]'); await sleep(400);
    ok(await pg.evaluate(() => document.getElementById('gameSheet').classList.contains('open')), scheme + ' 게임 카드 → 게임 시트');
    await pg.evaluate(() => history.back()); await sleep(400);
    ok(await pg.evaluate(() => !document.getElementById('gameSheet').classList.contains('open') && document.querySelector('.view.active').id === 'view-today'), scheme + ' 뒤로 가기 → 게임만 닫히고 오늘 그대로');
    await pg.evaluate(() => document.getElementById('todayBalance').scrollIntoView({ block: 'center' })); await sleep(150);
    await pg.click('#todayBalance [data-pick="b"]'); await sleep(250);
    const bal = await B();
    const bp = (bal.balance || []).filter(x => !x.deleted);
    ok(bp.length === 1 && bp[0].user === '모고도리' && bp[0].pick === 'b' && /^bal-\d{4}-\d{2}-\d{2}-m$/.test(bp[0].id), scheme + ' 밸런스 고르면 보드에 한 줄', JSON.stringify(bp));
    const bn = await pg.evaluate(() => ({ note: document.getElementById('todayBalNote').textContent, me: document.querySelector('#todayBalance [data-pick="b"]').classList.contains('me') }));
    ok(bn.me && /도리가 고르면/.test(bn.note), scheme + ' 내가 고른 쪽 표시·상대 기다림', JSON.stringify(bn));
    // 상대도 고른 것으로(같은 쪽)
    await pg.evaluate(() => { const d = JSON.parse(localStorage.getItem('couple-board:data:v1')); const me = d.balance[0]; CoupleBoardApp._debug.setBoard(Object.assign({}, d, { balance: d.balance.concat([{ id: me.id.replace(/-m$/, '-d'), day: me.day, user: '도리', q: me.q, pick: 'b', createdAt: Date.now(), updatedAt: Date.now() }]) })); });
    await sleep(200);
    // v1.9.39: 둘 다 고르면 카드가 접힌다 → '고른 것 보기'로 펼쳐서 본다
    ok(await pg.evaluate(() => document.getElementById('todayBalance').classList.contains('compact') && !!document.getElementById('todayBalShow')), scheme + ' 둘 다 고르면 밸런스 카드 접힘(v1.9.39)');
    await pg.click('#todayBalShow'); await sleep(200);
    const bn2 = await pg.evaluate(() => ({ note: document.getElementById('todayBalNote').textContent, you: document.querySelector('#todayBalance [data-pick="b"]').classList.contains('you'), who: document.querySelector('#todayBalance [data-pick="b"] small').textContent }));
    ok(/통했다/.test(bn2.note) && bn2.you && /도리 ✓/.test(bn2.who), scheme + ' 둘 다 같은 쪽이면 통했다', JSON.stringify(bn2));
    await pg.click('#todayBalance [data-pick="a"]'); await sleep(250);
    ok(await pg.evaluate(() => /서로 달라요/.test(document.getElementById('todayBalNote').textContent)), scheme + ' 바꾸면 서로 달라요');
    ok((await B()).balance.filter(x => !x.deleted).length === 2, scheme + ' 바꿔도 사람마다 한 줄');

    // ---- 6. 버킷리스트 ----
    await pg.evaluate(() => document.getElementById('todayBucket').scrollIntoView({ block: 'center' })); await sleep(150);
    const bk0 = await pg.evaluate(() => ({ head: document.querySelector('#todayBucket .today-sec').textContent, rows: [...document.querySelectorAll('#todayBucket .today-bk-t')].map(e => e.textContent), more: (document.getElementById('bucketDoneToggle') || {}).textContent }));
    ok(/2개 중 1개/.test(bk0.head) && bk0.rows.join(',') === '오로라 보러 가기' && /한 것 1개 보기/.test(bk0.more), scheme + ' 버킷: 진행·안 한 것만·한 것 접힘', JSON.stringify(bk0));
    await pg.click('#bucketDoneToggle'); await sleep(150);
    ok(await pg.evaluate(() => [...document.querySelectorAll('#todayBucket .today-bk-t')].map(e => e.textContent).join(',') === '오로라 보러 가기,제주도 한 달 살기 (2025)'), scheme + ' 한 것 펼치면 해(2025)와 함께');
    await pg.fill('#bucketInput', '둘이 같은 날 마라톤 완주'); await pg.press('#bucketInput', 'Enter'); await sleep(250);
    let bd = await B();
    ok(bd.bucket.filter(x => !x.deleted).length === 3 && bd.bucket.some(x => x.title === '둘이 같은 날 마라톤 완주' && x.by === '모고도리'), scheme + ' 엔터로 담기(적은 사람 함께)');
    ok(await pg.evaluate(() => document.getElementById('bucketInput').value === ''), scheme + ' 담으면 입력칸 비움');
    await pg.click('#todayBucket [data-bucket="k2"] .today-cb'); await sleep(250);
    bd = await B();
    const k2 = bd.bucket.find(x => x.id === 'k2');
    ok(k2.done === true && k2.doneAt > 0, scheme + ' 체크하면 했어요·한 날', JSON.stringify(k2));
    await pg.screenshot({ path: OUT + '-' + scheme + '-play.png' });
    await pg.click('#todayBucket [data-bucket="k1"] .today-bk-x'); await sleep(300);
    const conf = await pg.evaluate(() => { const m = document.querySelector('.confirm-modal.open, #confirmModal:not([hidden]), [role="alertdialog"]'); return m ? m.textContent : ''; });
    ok(/제주도 한 달 살기/.test(conf), scheme + ' 지우기는 확인창', conf.replace(/\s+/g, ' ').trim().slice(0, 40));
    await pg.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === '지우기' && x.offsetParent); if (b) b.click(); }); await sleep(300);
    bd = await B();
    ok(bd.bucket.find(x => x.id === 'k1').deleted === true, scheme + ' 확인하면 지움 표시(동기화용)');

    // ---- 7. 앱을 열면: 마지막에 본 탭 ----
    await pg.click('#todaySettings'); await sleep(250);
    await pg.click('#startTabSwitch [data-start="last"]'); await sleep(100);
    ok(await pg.evaluate(() => localStorage.getItem('couple-board:start-tab:v1') === 'last' && document.querySelector('#startTabSwitch [data-start="last"]').getAttribute('aria-pressed') === 'true'), scheme + " 설정 '마지막에 본 탭' 저장");
    await pg.click('.tabbar [data-tab="ann"]'); await sleep(250);
    await pg.evaluate(() => { history.replaceState(null, '', location.pathname); }); await pg.reload(); await sleep(1000);
    ok(await pg.evaluate(() => document.querySelector('.view.active').id === 'view-ann'), scheme + ' 다시 열면 마지막에 본 탭(기념일)');
    await pg.evaluate(() => { localStorage.setItem('couple-board:start-tab:v1', 'today'); history.replaceState(null, '', location.pathname); }); await pg.reload(); await sleep(1000);
    ok(await pg.evaluate(() => document.querySelector('.view.active').id === 'view-today'), scheme + " '오늘부터'로 돌리면 다시 오늘");
    await pg.goto('http://127.0.0.1:8792/#tab=plans'); await sleep(900);
    ok(await pg.evaluate(() => document.querySelector('.view.active').id === 'view-plans'), scheme + ' 주소에 탭이 있으면 그 탭(알림 링크)');

    ok(errs.length === 0, scheme + ' 페이지 오류 없음', errs.join(' | '));
    await ctx.close();
  }
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

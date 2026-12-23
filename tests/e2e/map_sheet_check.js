const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 데이트 지도 시트 화면 점검(v1.8.90): 카카오 SDK 대신 같은 폴더의 fake_kakao.js를 싣는다.
// node tests/e2e/map_sheet_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3], S = __dirname;
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8786);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', timezoneId: 'Asia/Seoul', permissions: ['geolocation'], geolocation: { latitude: 37.545, longitude: 127.0 } });
  await ctx.route(/dapi\.kakao\.com/, r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(S, 'fake_kakao.js'), 'utf8') }));
  await ctx.route(/open-meteo|daumcdn|jsdelivr|unpkg|googleapis/, r => r.abort());
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript(() => { if (localStorage.getItem('couple-board:data:v1')) return;
    const P = (id, title, name, addr, lat, lng, extra) => Object.assign({ id, title, memo: '', when: '', done: false, createdAt: 1, updatedAt: 1, place: { name, address: addr, lat, lng, url: '' } }, extra || {});
    localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], anniversaries: [], notes: [], plans: [
      P('p1', '성수 카페 투어', '어니언 성수', '서울 성동구 아차산로9길 8', 37.5447, 127.0583, { when: '2099-12-20', memo: '2층 창가 자리' }),
      P('p2', '망원 한강 피크닉', '망원한강공원', '서울 마포구 마포나루길 467', 37.5554, 126.8950, {}),
      P('p3', '을지로 노포', '을지면옥', '서울 중구 충무로14길 2-1', 37.5665, 126.9910, { when: '2026-12-27' }),
      P('p4', '연남동 파스타', '파스타집 연남', '서울 마포구 동교로 262', 37.5620, 126.9250, { done: true, when: '2026-11-16', updatedAt: 5 }),
      P('p5', '서울숲 산책', '서울숲', '서울 성동구 뚝섬로 273', 37.5444, 127.0374, { done: true, when: '2026-11-02', updatedAt: 4 })
    ] })); });
  await pg.goto('http://127.0.0.1:8786/'); await sleep(1200);
  await pg.click('[data-tab=plans]'); await sleep(500);
  await pg.click('#planMapToggle'); await sleep(900);
  ok(await pg.isVisible('#planMapWrap'), '지도 시트 열림');
  ok((await pg.$$('.map-pin')).length === 5, '핀 5개');
  ok((await pg.$$('.map-card')).length === 5, '카드 5장');
  const box = await pg.evaluate(() => { const r = document.getElementById('planMapWrap').getBoundingClientRect(); return [r.width, r.height]; });
  ok(box[0] === 390 && box[1] === 844, '전체 화면', box.join('x'));
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= 390), '가로 넘침 없음');
  await pg.screenshot({ path: OUT + '-1.png' });
  // 카드 넘기기 → 고른 핀이 바뀜
  await pg.evaluate(() => { const b = document.getElementById('planMapCard'); const c = b.querySelectorAll('.map-card')[3]; b.scrollTo({ left: c.offsetLeft - 16 }); });
  await sleep(900);
  const sel = await pg.evaluate(() => CoupleBoardApp._debug.place.selectedMarker());
  ok(sel === 'p4', '카드를 넘기면 그 핀이 골라짐', sel);
  await pg.screenshot({ path: OUT + '-2.png' });
  // 핀 누르기 → 카드 이동
  await pg.click('.map-pin[data-map-pin="p2"]'); await sleep(900);
  ok(await pg.evaluate(() => { const b = document.getElementById('planMapCard'); const c = b.querySelector('.map-card.sel'); return !!c && c.getAttribute('data-map-card') === 'p2' && Math.abs(c.offsetLeft - 16 - b.scrollLeft) < 4; }), '핀을 누르면 그 카드로 넘어감');
  await pg.click('#planMapFilter [data-mfilter="done"]'); await sleep(500);
  ok((await pg.$$('.map-pin')).length === 2, "'다녀온 곳' 칩: 핀 2개");
  ok(await pg.getAttribute('#planFilter [data-pfilter="done"]', 'aria-pressed') === 'true', '목록 필터도 같이');
  await pg.screenshot({ path: OUT + '-3.png' });
  await pg.click('#planMapFilter [data-mfilter="all"]'); await sleep(300);
  await pg.click('#planMapLocate'); await sleep(500);
  ok(!!(await pg.$('.map-me')), '◎ 내 위치 점');
  await pg.keyboard.press('Escape'); await sleep(300);
  ok(await pg.isHidden('#planMapWrap'), 'Esc로 닫힘');
  // 📍에서 열기
  await pg.click('#planList [data-item="p3"] .map-link'); await sleep(700);
  ok(await pg.evaluate(() => CoupleBoardApp._debug.place.selectedMarker()) === 'p3', '📍로 열면 그 장소');
  await pg.click('[data-map-edit="p3"]'); await sleep(500);
  ok(await pg.isHidden('#planMapWrap') && await pg.evaluate(() => document.getElementById('editSheet').classList.contains('open')), '수정: 지도 닫고 수정 창');
  await pg.goBack(); await sleep(400); // v1.9.49: 지도에서 바로 넘어온 수정 창도 뒤로 가기로 창만 닫힌다
  ok(pg.url().includes('127.0.0.1') && await pg.evaluate(() => !document.getElementById('editSheet').classList.contains('open') && document.querySelector('.view.active').id === 'view-plans'), '수정 창: 뒤로 가기로 창만 닫힘');
  await pg.click('#planList [data-item="p3"] .map-link'); await sleep(700); await pg.click('[data-map-edit="p3"]'); await sleep(500);
  await pg.click('#editCancel'); await sleep(400);
  ok(pg.url().includes('127.0.0.1') && await pg.isVisible('#planMapToggle'), '수정 창: 취소해도 앱 안에 그대로');
  // 뒤로 가기로 닫기
  await pg.click('#planMapToggle'); await sleep(500);
  await pg.goBack(); await sleep(500);
  ok(await pg.isHidden('#planMapWrap') && pg.url().includes('127.0.0.1'), '뒤로 가기로 지도만 닫힘');
  // 다크 모드
  await pg.emulateMedia({ colorScheme: 'dark' });
  await pg.click('#planMapToggle'); await sleep(700);
  await pg.screenshot({ path: OUT + '-dark.png' });
  ok(errs.length === 0, '페이지 오류 없음', errs.join(' | '));
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });

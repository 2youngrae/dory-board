const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 채팅 '내 위치 보내기' 화면 점검(v1.8.94): 카카오 SDK 대신 같은 폴더의 fake_kakao.js를 싣는다.
// node tests/e2e/chat_location_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3], S = __dirname;
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8793);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul',
      permissions: ['geolocation'], geolocation: { latitude: 37.5547, longitude: 127.0559, accuracy: 20 } }); // 받은 위치(성수역)에서 1.1km 북쪽
    await ctx.route(/dapi\.kakao\.com/, r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(S, 'fake_kakao.js'), 'utf8') }));
    await ctx.route(/open-meteo|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => {
      if (localStorage.getItem('couple-board:data:v1')) return;
      const t = Date.now();
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [
        { id: 'n1', author: '도리', text: '퇴근했어? 어디쯤이야?', createdAt: t - 600000, updatedAt: t - 600000 },
        { id: 'n2', author: '도리', text: '📍 성수역 근처\n서울 성동구 아차산로 100\nhttps://map.kakao.com/link/map/x,37.5446,127.0559', createdAt: t - 300000, updatedAt: t - 300000,
          loc: { lat: 37.5446, lng: 127.0559, name: '성수역 근처', addr: '서울 성동구 아차산로 100' } }
      ] }));
    });
    await pg.goto('http://127.0.0.1:8793/#tab=notes'); await sleep(1300);
    // v1.8.95: 입력줄은 [+] 하나 → 메뉴(촬영 · 앨범 · 내 위치)
    ok(!(await pg.isVisible('#noteLocBtn')), scheme + ' 내 위치는 처음엔 메뉴 안에 숨어 있음');
    await pg.click('#notePhotoBtn'); await sleep(300);
    ok(await pg.isVisible('#noteLocBtn'), scheme + ' [+] 누르면 내 위치 항목 보임');
    ok((await pg.$$eval('#notePhotoMenu [role=menuitem]', els => els.map(e => e.textContent.trim()).join('|'))) === '사진 촬영|앨범에서 선택|내 위치 보내기', scheme + ' 메뉴 순서');
    await pg.screenshot({ path: OUT + '-' + scheme + '-menu.png' });
    const row = await pg.evaluate(() => { const t = document.getElementById('noteText').getBoundingClientRect(); return Math.round(t.width); });
    ok(row >= 185, scheme + ' 입력칸 너비 충분([+] 하나 · v1.9.25 😊 더함)', row + 'px');
    ok((await pg.$$('.msg-loc')).length === 1, scheme + ' 받은 위치는 위치 카드');
    await pg.click('#noteLocBtn'); await sleep(1200);
    ok(!(await pg.isVisible('#notePhotoMenu')), scheme + ' 위치를 고르면 메뉴는 닫힘');
    ok(await pg.isVisible('#locSheet'), scheme + ' 확인 창 열림');
    ok((await pg.textContent('#locName')) === '성수동2가 근처', scheme + ' 동네 이름', await pg.textContent('#locName'));
    ok(!(await pg.isDisabled('#locSend')), scheme + ' 보내기 열림');
    await pg.screenshot({ path: OUT + '-' + scheme + '-sheet.png' });
    await pg.click('#locSend'); await sleep(600);
    ok(!(await pg.isVisible('#locSheet')), scheme + ' 보내면 닫힘');
    ok((await pg.$$('.msg.mine .msg-loc')).length === 1, scheme + ' 내 위치 말풍선');
    ok(await pg.evaluate(() => document.documentElement.scrollWidth <= 390), scheme + ' 가로 넘침 없음');
    await pg.screenshot({ path: OUT + '-' + scheme + '-chat.png' });
    // 받은 위치를 지도에서 보기
    await pg.click('.msg.theirs .msg-loc-btn[data-loc-view]'); await sleep(1300);
    ok(await pg.isVisible('#locView'), scheme + ' 위치 지도 열림');
    const box = await pg.evaluate(() => { const r = document.getElementById('locView').getBoundingClientRect(); return [r.width, r.height]; });
    ok(box[0] === 390 && box[1] === 844, scheme + ' 전체 화면', box.join('x'));
    ok((await pg.textContent('#locViewDist')) === '나와 약 1.1km', scheme + ' 나와 거리', await pg.textContent('#locViewDist'));
    ok((await pg.$$('#locViewMap .loc-pin')).length === 1 && (await pg.$$('#locViewMap .map-me')).length === 1, scheme + ' 핀과 내 점');
    await pg.screenshot({ path: OUT + '-' + scheme + '-view.png' });
    await pg.goBack(); await sleep(500);
    ok(!(await pg.isVisible('#locView')), scheme + ' 뒤로 가기로 닫힘');
    ok(errs.length === 0, scheme + ' 페이지 오류 없음', errs.join(' | '));
    await ctx.close();
  }
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

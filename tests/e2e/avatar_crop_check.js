const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib');
// 프로필 사진 위치 맞추기 점검(v1.9.42):
//   · 사진을 고르면 '사진 위치 맞추기' 칸이 뜨고(아직 안 올림), 동그라미 밖은 어둡게, 채팅·프로필 미리보기
//   · [취소]·뒤로 가기 → 아무것도 안 올림 · [완료] → 고른 칸을 256px로 잘라 올림
//   · 손가락 끌기로 옮기기(사진이 동그라미 칸을 늘 꽉 채우게 막힘), 두 손가락으로 늘리기, 막대로 늘리기
//   · 미리보기가 무대와 같은 자리를 보여 줌
// node tests/e2e/avatar_crop_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.webp') ? 'image/webp' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8816);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
// 600×300 PNG: 왼쪽 1/3 빨강 · 가운데 초록 · 오른쪽 파랑
function png(w, hgt, colAt) {
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(hgt, 4); ih[8] = 8; ih[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * hgt); for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3, c = colAt(x, y); raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PIC = png(600, 300, x => x < 200 ? [230, 30, 30] : x < 400 ? [30, 200, 60] : [30, 60, 230]);
const URL1 = 'https://fake.supabase.co/storage/v1/object/public/board-photos/aabbccdd11223344/prof-crop.webp';
const T = Date.now();
const BOARD = { shopping: [], plans: [], anniversaries: [], notes: [] };

(async () => {
  const b = await chromium.launch();
  const uploads = [];
  const ctx = await b.newContext({ ...devices['iPhone 14 Pro'], serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
  await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis/, x => x.abort());
  await ctx.route(/fake\.supabase\.co/, x => {
    const u = x.request().url();
    if (u.indexOf('/functions/v1/upload-photo') >= 0) { let bd = {}; try { bd = JSON.parse(x.request().postData() || '{}'); } catch (e) {} uploads.push(bd); return x.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, url: URL1 }) }); }
    const fn = (u.split('/rpc/')[1] || '').split('?')[0];
    if (fn === 'dory_get_board') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ room: 'mogo-dori', data: BOARD, updated_at: new Date(T).toISOString() }]) });
    if (fn === 'dory_upsert_board' || fn === 'dory_upsert_board_if') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ updated_at: new Date().toISOString(), conflict: false }]) });
    return x.fulfill({ contentType: 'application/json', body: '[]' });
  });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript(bd => {
    if (localStorage.getItem('couple-board:data:v1')) return;
    localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true, supa: { url: 'https://fake.supabase.co', key: 'eyJfake', room: 'mogo-dori' } }));
    localStorage.setItem('couple-board:data:v1', JSON.stringify(bd));
  }, BOARD);
  await pg.goto('http://127.0.0.1:8816/#tab=settings'); await sleep(1400);
  await pg.click('#myProfileBtn'); await sleep(500);
  const cdp = await ctx.newCDPSession(pg);
  const isOpen = () => pg.evaluate(() => CoupleBoardApp._debug.avcrop.open() && !document.getElementById('avCrop').hidden);
  const st = () => pg.evaluate(() => CoupleBoardApp._debug.avcrop.state());
  const pick = async () => { await pg.setInputFiles('#profilePhotoInput', { name: 'p.png', mimeType: 'image/png', buffer: PIC }); await sleep(1200); };
  // 올린 사진의 크기와 가운데·왼쪽 끝 색
  const probe = src => pg.evaluate(src => new Promise(r => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const px = (a, b) => Array.from(x.getImageData(a, b, 1, 1).data.slice(0, 3)); const col = p => p[0] > 150 && p[1] < 100 ? 'R' : p[1] > 150 && p[0] < 100 ? 'G' : p[2] > 150 && p[0] < 100 ? 'B' : '?'; r({ w: i.naturalWidth, h: i.naturalHeight, mid: col(px(128, 128)), left: col(px(4, 128)), right: col(px(251, 128)) }); }; i.onerror = () => r(null); i.src = src; }), src);

  // ---- 1) 고르면 위치 맞추기 칸, 취소하면 안 올림
  await pick();
  ok(await isOpen() && uploads.length === 0, '사진을 고르면 위치 맞추기 칸이 뜨고 아직 안 올림');
  const geo = await pg.evaluate(() => { const s = document.getElementById('avCropStage').getBoundingClientRect(), r = document.querySelector('.avcrop-ring').getBoundingClientRect(); return { sw: s.width, sh: s.height, rw: r.width, rr: getComputedStyle(document.querySelector('.avcrop-ring')).borderRadius, vw: innerWidth }; });
  ok(Math.abs(geo.sw - geo.sh) < 1 && Math.abs(geo.rw - geo.sw) < 1 && geo.rr === '50%' && geo.sw <= geo.vw, '정사각형 무대 위에 동그라미(밖은 어둡게)', JSON.stringify(geo));
  let s0 = await st();
  ok(Math.abs(s0.z - 1) < 1e-6 && Math.abs(s0.x - (s0.S - 600 * s0.base) / 2) < 0.5 && s0.y === 0, '처음엔 꽉 차게 가운데', JSON.stringify(s0));
  ok(await pg.evaluate(() => document.querySelector('.avcrop-chat-n').textContent) === '모고도리' && await pg.evaluate(() => Array.from(document.querySelectorAll('#avCrop .avp img')).every(i => i.src.indexOf('data:image/') === 0)), '채팅·프로필 미리보기에 고른 사진과 내 이름');
  await pg.screenshot({ path: OUT + '-open.png' });
  await pg.click('#avCropCancel'); await sleep(500);
  ok(!(await isOpen()) && uploads.length === 0 && !(await pg.evaluate(() => CoupleBoardApp._debug.profile.busy())), '[취소] → 닫히고 아무것도 안 올림');
  ok(await pg.evaluate(() => CoupleBoardApp._debug.profile.isOpen()) && !(await pg.evaluate(() => document.getElementById('profilePhotoBtn').disabled)), '프로필 시트로 돌아가 다시 고를 수 있음');

  // ---- 2) 그대로 완료 → 가운데(초록)
  await pick();
  await pg.click('#avCropOk'); await sleep(1800);
  ok(uploads.length === 1, '[완료] → 한 번 올림', String(uploads.length));
  let pr = uploads[0] ? await probe(uploads[0].photo) : null;
  ok(pr && pr.w === 256 && pr.h === 256 && pr.mid === 'G' && pr.left === 'R' && pr.right === 'B', '그대로면 가운데 정사각형(가로 150~450: 빨강 끝 · 초록 · 파랑 끝)', JSON.stringify(pr));
  ok((await pg.evaluate(() => CoupleBoardApp._debug.profile.of('모고도리'))).photo === URL1, '프로필 사진 주소 저장');

  // ---- 3) 손가락으로 오른쪽 끝까지 끌기 → 왼쪽(빨강)이 보임, 더 끌어도 빈틈 없음
  await pick();
  const box = await pg.evaluate(() => { const r = document.getElementById('avCropStage').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; });
  const cx = box.x + box.w / 2, cy = box.y + box.w / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] });
  for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx + i * 40, y: cy + i * 5, id: 1 }] }); await sleep(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(200);
  s0 = await st();
  ok(Math.abs(s0.x) < 0.5 && s0.y === 0, '끌면 옮겨지고, 끝에서 멈춰 빈틈이 안 생김', JSON.stringify(s0));
  const prevOk = await pg.evaluate(() => { const s = CoupleBoardApp._debug.avcrop.state(); const im = document.querySelector('#avCrop .avp-big img'), bx = im.parentNode.getBoundingClientRect().width; return Math.abs(parseFloat(im.style.width) - 600 * s.base * s.z * bx / s.S) < 0.5 && /translate\(0px/.test(im.style.transform); });
  ok(prevOk, '미리보기도 같은 자리(왼쪽 끝)를 보여 줌');
  await pg.click('#avCropOk'); await sleep(1800);
  pr = uploads[1] ? await probe(uploads[1].photo) : null;
  ok(pr && pr.left === 'R' && pr.mid === 'R' && pr.right === 'G', '옮긴 자리로 잘림(왼쪽 빨강~초록)', JSON.stringify(pr));

  // ---- 4) 두 손가락으로 늘리기 → 가운데 확대(초록만)
  await pick();
  const p1 = (d) => [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: p1(30) });
  for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: p1(30 + i * 9) }); await sleep(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(200);
  s0 = await st();
  ok(s0.z > 2.5 && s0.z < 4.01, '두 손가락을 벌리면 늘어남', s0.z.toFixed(2));
  ok(Math.abs(Number(await pg.inputValue('#avCropZoom')) - s0.z) < 0.02, '아래 막대도 같은 배율');
  const rc = await pg.evaluate(() => CoupleBoardApp._debug.avcrop.rect());
  ok(Math.abs(rc.side - 300 / s0.z) < 1 && Math.abs(rc.sx + rc.side / 2 - 300) < 6 && Math.abs(rc.sy + rc.side / 2 - 150) < 6, '가운데를 중심으로 늘어남', JSON.stringify(rc));
  // 너무 많이 벌려도 4배까지, 오므리면 1배 아래로 안 줄어듦
  await pg.evaluate(() => CoupleBoardApp._debug.avcrop.zoom(9, 100, 100));
  ok((await st()).z === 4, '최대 4배');
  await pg.evaluate(() => CoupleBoardApp._debug.avcrop.zoom(0.2, 100, 100));
  s0 = await st();
  ok(s0.z === 1 && s0.y === 0 && s0.x <= 0 && s0.x >= s0.S - 600 * s0.base, '1배 아래로는 안 줄어들고 빈틈 없음');
  // 막대로 2배
  await pg.$eval('#avCropZoom', el => { el.value = '2'; el.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(100);
  ok(Math.abs((await st()).z - 2) < 1e-6, '막대로 2배');
  await pg.screenshot({ path: OUT + '-zoom.png' });
  await pg.click('#avCropOk'); await sleep(1800);
  pr = uploads[2] ? await probe(uploads[2].photo) : null;
  ok(pr && pr.w === 256 && pr.mid === 'G', '늘린 자리로 잘림', JSON.stringify(pr));

  // ---- 5) 뒤로 가기 → 취소
  await pick();
  await pg.goBack(); await sleep(500);
  ok(!(await isOpen()) && uploads.length === 3, '뒤로 가기는 취소(안 올림)');
  ok(errs.length === 0, '페이지 오류 없음', errs.join('|'));
  await b.close(); srv.close();
  const fails = res.filter(x => !x).length;
  console.log(res.length + ' checks, ' + fails + ' failures');
  process.exit(fails ? 1 : 0);
})();

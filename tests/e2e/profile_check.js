const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib');
// 사용자 프로필 점검(v1.9.40):
//   · 채팅: 상대 말풍선 묶음 첫 줄 왼쪽에 동그란 사진(없으면 도트 캐릭터 얼굴), 이어지는 말풍선은 사진 없음, 입력 중 말풍선에도
//   · 사진을 누르면 상대 프로필 시트(이름·상태 메시지·함께한 날), 설정 [내 프로필]은 내 것을 고치는 시트
//   · 상태 메시지 저장 → 보드 profile 구간(id prof-m) · 사진 바꾸기 → 256px 정사각형으로 잘라 upload-photo → 보드에는 주소만
//   · 도트 캐릭터로 되돌리기, 상대 프로필이 동기화로 바뀌면 채팅 사진·시트가 바로 바뀜, 동기화 없으면 사진 버튼 잠김
// node tests/e2e/profile_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.webp') ? 'image/webp' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8809);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
// 진짜 PNG(가로로 긴 600×300 단색) — 정사각형 자르기 확인용
function png(w, hgt, rgb) {
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(hgt, 4); ih[8] = 8; ih[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * hgt); for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2]; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PIC = png(600, 300, [255, 120, 40]);
const URL1 = 'https://fake.supabase.co/storage/v1/object/public/board-photos/aabbccdd11223344/prof-one.webp';
const URL_PEER = 'https://fake.supabase.co/storage/v1/object/public/board-photos/aabbccdd11223344/prof-peer.png';
const T = Date.now();
const notes = [['도리', 0], ['도리', 1000], ['모고도리', 120e3], ['도리', 240e3]].map(([a, dt], i) => ({ id: 'n' + i, author: a, text: '말 ' + i, createdAt: Math.floor((T - 36e5) / 6e4) * 6e4 + dt, updatedAt: T }));
const BOARD = { shopping: [], plans: [], anniversaries: [{ id: 'a1', title: '사귄 날', date: '2023-05-01', createdAt: T, updatedAt: T }], notes };

(async () => {
  const b = await chromium.launch();
  const uploads = [], upserts = [];
  const ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
  await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis/, x => x.abort());
  await ctx.route(/fake\.supabase\.co/, x => {
    const u = x.request().url();
    if (u.indexOf('/storage/v1/object/public/board-photos/') >= 0) return x.fulfill({ contentType: 'image/png', body: png(64, 64, [40, 160, 90]) });
    if (u.indexOf('/functions/v1/upload-photo') >= 0) { let bd = {}; try { bd = JSON.parse(x.request().postData() || '{}'); } catch (e) {} uploads.push(bd); return x.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, url: URL1 }) }); }
    const fn = (u.split('/rpc/')[1] || '').split('?')[0];
    if (fn === 'dory_get_board') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ room: 'mogo-dori', data: BOARD, updated_at: new Date(T).toISOString() }]) });
    if (fn === 'dory_upsert_board' || fn === 'dory_upsert_board_if') { try { upserts.push(x.request().postData() || ''); } catch (e) {} return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ updated_at: new Date().toISOString(), conflict: false }]) }); }
    return x.fulfill({ contentType: 'application/json', body: '[]' });
  });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript(bd => {
    if (localStorage.getItem('couple-board:data:v1')) return;
    localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true, supa: { url: 'https://fake.supabase.co', key: 'eyJfake', room: 'mogo-dori' } }));
    localStorage.setItem('couple-board:data:v1', JSON.stringify(bd));
  }, BOARD);
  await pg.goto('http://127.0.0.1:8809/#tab=notes'); await sleep(1600);
  const D = 'CoupleBoardApp._debug';

  // ---- 채팅 사진
  const av = await pg.evaluate(() => Array.from(document.querySelectorAll('#noteList .msg[data-note-id]')).map(m => { const a = m.querySelector(':scope > .msg-av'); return { id: m.getAttribute('data-note-id'), has: !!a, vis: !!a && getComputedStyle(a).display !== 'none', src: a ? a.querySelector('img').getAttribute('src').slice(0, 22) : '', w: a ? Math.round(a.getBoundingClientRect().width) : 0 }; }));
  const A = id => av.find(x => x.id === id) || {};
  ok(A('n0').vis && A('n0').w === 36 && A('n0').src.indexOf('data:image/png') === 0, '상대 첫 말풍선: 36px 사진(없으면 도트 얼굴)', JSON.stringify(A('n0')));
  ok(A('n1').has && !A('n1').vis, '같은 묶음 이어지는 말풍선은 사진 없음');
  ok(!A('n2').has, '내 말풍선에는 사진 없음');
  ok(A('n3').vis, '다음 묶음 첫 말풍선은 다시 사진');
  ok(await pg.evaluate(() => { const m = document.querySelector('.msg[data-note-id="n0"]'); const a = m.querySelector('.msg-av').getBoundingClientRect(), bb = m.querySelector('.bubble').getBoundingClientRect(); return a.right <= bb.left; }), '사진과 말풍선이 겹치지 않음');
  const faces = await pg.evaluate(D => { const p = eval(D).profile; return [p.face('모고도리'), p.face('도리')]; }, D);
  ok(faces[0] && faces[1] && faces[0] !== faces[1], '두 사람 도트 얼굴이 서로 다름');

  // ---- 상대 프로필 시트
  await pg.tap('.msg[data-note-id="n0"] .msg-av'); await sleep(600);
  ok(await pg.evaluate(D => eval(D).profile.isOpen() && eval(D).profile.who() === '도리', D), '사진을 누르면 도리 프로필 시트');
  const peerTxt = await pg.textContent('#profileBody');
  ok(/도리/.test(peerTxt) && /상태 메시지가 없어요/.test(peerTxt) && /함께한 지 [\d,]+일째/.test(peerTxt), '이름·상태 메시지 없음·함께한 날', peerTxt);
  ok(!(await pg.$('#profileStatusInput')) && !(await pg.$('#profilePhotoBtn')), '상대 프로필은 고치는 칸 없음');
  await pg.tap('#profileClose'); await sleep(400);
  ok(!(await pg.evaluate(D => eval(D).profile.isOpen(), D)), '✕로 닫힘');

  // ---- 내 프로필(설정)
  await pg.evaluate(() => { location.hash = '#tab=settings'; }); await sleep(900);
  ok(await pg.evaluate(() => !!document.querySelector('#myProfileAv img[data-av="모고도리"]')), '설정 [내 프로필] 줄에 내 사진');
  await pg.click('#myProfileBtn'); await sleep(600);
  ok(await pg.evaluate(D => eval(D).profile.who() === '모고도리', D) && /내 프로필/.test(await pg.textContent('#h-profile')), '[내 프로필] → 내 프로필 시트');
  await pg.fill('#profileStatusInput', '  오늘 야근 😵\n늦게 끝나요  ');
  await pg.click('#profileStatusSave'); await sleep(500);
  let me = await pg.evaluate(D => eval(D).profile.of('모고도리'), D);
  ok(me.status === '오늘 야근 😵 늦게 끝나요', '상태 메시지 저장(줄바꿈은 한 칸, 앞뒤 공백 정리)', JSON.stringify(me));
  ok(/오늘 야근/.test(await pg.textContent('#profileStatusText')) && /오늘 야근/.test(await pg.textContent('#myProfileStatus')), '시트·설정 줄에 바로 보임');
  ok(await pg.evaluate(() => { const b = JSON.parse(localStorage.getItem('couple-board:data:v1')); return (b.profile || []).some(p => p.id === 'prof-m' && p.user === '모고도리' && /야근/.test(p.status)); }), '보드 profile 구간에 prof-m으로 저장');
  // 40자 제한
  await pg.fill('#profileStatusInput', 'ㄱ'.repeat(60)); await pg.press('#profileStatusInput', 'Enter'); await sleep(400);
  me = await pg.evaluate(D => eval(D).profile.of('모고도리'), D);
  ok(me.status.length === 40, '상태 메시지는 40자까지(Enter로도 저장)', String(me.status.length));

  // 사진 바꾸기
  const upBefore = upserts.length;
  await pg.setInputFiles('#profilePhotoInput', { name: 'me.png', mimeType: 'image/png', buffer: PIC }); await sleep(1200);
  await pg.click('#avCropOk'); await sleep(1800); // v1.9.42: 위치 맞추기 → 그대로 완료
  ok(uploads.length === 1, 'upload-photo로 한 번 올림', String(uploads.length));
  const dim = uploads[0] ? await pg.evaluate(src => new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight, src.length]); i.onerror = () => r([0, 0, 0]); i.src = src; }), uploads[0].photo) : [0, 0, 0];
  ok(dim[0] === 256 && dim[1] === 256 && dim[2] < 60000, '가운데를 256px 정사각형으로 잘라 작게 올림', JSON.stringify(dim));
  me = await pg.evaluate(D => eval(D).profile.of('모고도리'), D);
  ok(me.photo === URL1, '보드에는 Storage 주소만', me.photo);
  ok(await pg.evaluate(() => localStorage.getItem('couple-board:data:v1').indexOf('data:image') < 0), '보드 저장본에 data URL 없음');
  await sleep(1500);
  const lastUp = upserts.slice(upBefore).join('\n');
  ok(lastUp.indexOf('prof-one.webp') >= 0 && lastUp.indexOf('data:image') < 0, '서버로 올린 보드에도 주소만(사진 자체 없음)', String(upserts.length - upBefore));
  ok(await pg.evaluate(() => { const i = document.querySelector('#profileBody .prof-av img'); return !!i && i.getAttribute('src').indexOf('data:image/') === 0 && !i.classList.contains('face'); }), '내 폰에서는 방금 고른 사진을 바로 보여 줌(다시 받지 않음)');
  ok(!!(await pg.$('#profileFaceBtn')), '사진이 있으면 [도트 캐릭터로] 버튼');
  await pg.screenshot({ path: OUT + '-me.png' });
  await pg.tap('#profileFaceBtn'); await sleep(500);
  me = await pg.evaluate(D => eval(D).profile.of('모고도리'), D);
  ok(me.photo === '' && !(await pg.$('#profileFaceBtn')), '[도트 캐릭터로] → 사진 지움', JSON.stringify(me));
  await pg.evaluate(D => eval(D).profile.close(), D); await sleep(300);

  // ---- 상대 프로필이 동기화로 바뀜 → 채팅 사진·열린 시트가 바로 바뀜
  await pg.evaluate(() => { location.hash = '#tab=notes'; }); await sleep(700);
  await pg.evaluate(D => eval(D).profile.open('도리'), D); await sleep(400);
  await pg.evaluate(([D, url]) => { const B = eval(D).board(); B.profile = (B.profile || []).concat([{ id: 'prof-d', user: '도리', status: '보고 싶다', photo: url, createdAt: Date.now(), updatedAt: Date.now() }]); eval(D).setBoard(B); }, [D, URL_PEER]);
  await sleep(800);
  ok(await pg.evaluate(u => Array.from(document.querySelectorAll('#noteList img[data-av="도리"]')).every(i => i.getAttribute('src') === u), URL_PEER), '채팅의 도리 사진이 모두 새 주소로');
  ok(/보고 싶다/.test(await pg.textContent('#profileBody')), '열려 있던 도리 프로필 시트도 바로 바뀜');
  ok(await pg.evaluate(() => { const i = document.querySelector('#noteList img[data-av="도리"]'); return i.complete && i.naturalWidth === 64; }), '도리 사진을 받아 그림');
  await pg.evaluate(D => eval(D).profile.close(), D); await sleep(300);
  // 사진을 못 받으면 도트 얼굴로
  await pg.evaluate(([D]) => { const B = eval(D).board(); B.profile.forEach(p => { if (p.id === 'prof-d') { p.photo = 'https://fake.supabase.co/storage/v1/object/public/board-photos/aabbccdd11223344/gone.png'; p.updatedAt = Date.now(); } }); eval(D).setBoard(B); }, [D]);
  await ctx.unroute(/fake\.supabase\.co/); await ctx.route(/fake\.supabase\.co/, x => x.fulfill({ status: 404, body: '' }));
  await pg.evaluate(() => { document.querySelectorAll('#noteList img[data-av="도리"]').forEach(i => { const s = i.getAttribute('src'); i.setAttribute('src', s + '?x'); }); }); await sleep(800);
  ok(await pg.evaluate(() => { const i = document.querySelector('#noteList img[data-av="도리"]'); return i.getAttribute('src').indexOf('data:image/png') === 0 && i.classList.contains('face'); }), '사진을 못 받으면 도트 얼굴로 바꿔 그림');
  // 다시 그려도 못 받은 주소를 또 받으러 가지 않음
  let refetch = 0; await ctx.unroute(/fake\.supabase\.co/); await ctx.route(/fake\.supabase\.co/, x => { if (x.request().url().indexOf('gone.png') >= 0) refetch++; return x.fulfill({ status: 404, body: '' }); });
  await pg.evaluate(D => { const B = eval(D).board(); eval(D).setBoard(B); }, D); await sleep(600);
  ok(refetch === 0 && await pg.evaluate(() => document.querySelector('#noteList img[data-av="도리"]').classList.contains('face')), '다시 그려도 못 받은 사진을 또 받지 않고 도트 얼굴 유지', String(refetch));
  // 뒤로 가기로 닫힘
  await pg.evaluate(D => eval(D).profile.open('도리'), D); await sleep(300);
  await pg.goBack(); await sleep(500);
  ok(!(await pg.evaluate(D => eval(D).profile.isOpen(), D)), '뒤로 가기로 프로필 시트 닫힘');
  await pg.screenshot({ path: OUT + '-chat.png' });
  ok(errs.length === 0, '페이지 오류 없음', errs.join('|'));
  await ctx.close();

  // ---- 동기화 없음: 사진 버튼 잠김
  {
    const c2 = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
    await c2.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, x => x.abort());
    const p2 = await c2.newPage(); const e2 = []; p2.on('pageerror', e => e2.push(String(e)));
    await p2.addInitScript(bd => { if (localStorage.getItem('couple-board:data:v1')) return; localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '도리', userManual: true })); localStorage.setItem('couple-board:data:v1', JSON.stringify(bd)); }, BOARD);
    await p2.goto('http://127.0.0.1:8809/#tab=settings'); await sleep(1300);
    await p2.click('#myProfileBtn'); await sleep(500);
    ok(await p2.evaluate(() => document.getElementById('profilePhotoBtn').disabled) && /동기화를 켜면/.test(await p2.textContent('#profileBody')), '동기화 없으면 사진 버튼 잠김 + 안내');
    await p2.fill('#profileStatusInput', '혼자 써도 돼요'); await p2.click('#profileStatusSave'); await sleep(300);
    ok((await p2.evaluate(() => CoupleBoardApp._debug.profile.of('도리'))).status === '혼자 써도 돼요', '동기화 없어도 상태 메시지는 저장');
    ok(e2.length === 0, '페이지 오류 없음(동기화 없음)', e2.join('|'));
    await c2.close();
  }
  await b.close(); srv.close();
  const fails = res.filter(x => !x).length;
  console.log(res.length + ' checks, ' + fails + ' failures');
  process.exit(fails ? 1 : 0);
})();

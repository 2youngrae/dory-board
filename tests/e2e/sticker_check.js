const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 이모티콘 점검(v1.9.25 · v1.9.29 고슴도치 42종 그림): 😊 → 이모티콘 판(탭·그림) → 누르면 미리 보기 → 한 번 더 누르면 전송 → 말풍선 없이 움직이는 그림
//   → 상대 폰에서 받기 · 답장 · 알림 글 · 예전 앱용 글 · 최근 탭 · 뒤로 가기 · 탭 이동 시 닫힘
// node tests/e2e/sticker_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : p.endsWith('.webp') ? 'image/webp' : 'text/html' }); r.end(d); }); }).listen(8798);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  async function phone(user, scheme) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul' });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(u => {
      const t = Date.now();
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: u, userManual: true }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [
        { id: 'n1', author: '도리', text: '퇴근했다!!', createdAt: t - 300000, updatedAt: t - 300000 },
        { id: 'n2', author: '모고도리', text: '고생했어 ㅎㅎ', createdAt: t - 200000, updatedAt: t - 200000 }
      ] }));
    }, user);
    await pg.goto('http://127.0.0.1:8798/#tab=notes'); await sleep(1200);
    return { ctx, pg, errs };
  }
  // 그림이 실제로 칠해졌는지(투명이 아닌 칸 수)
  const inked = sel => [sel => { const c = document.querySelector(sel); if (!c || !c.width) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; }, sel];
  for (const scheme of ['light', 'dark']) {
    const A = await phone('모고도리', scheme), B = await phone('도리', scheme);
    await A.pg.evaluate(() => DoryStickers.load());
    await A.pg.waitForFunction(() => DoryStickers.ready(), null, { timeout: 5000 });
    const list = await A.pg.evaluate(() => DoryStickers.list());
    const ids = list.map(s => s.id);
    ok(list.length === 43 && ids.filter(i => /^h\.[a-z]{2,12}$/.test(i)).length === 42 && ids[42] === 'p.roll' && new Set(ids).size === 43 && list.every(s => s.text), scheme + ' 이모티콘 43개(고슴도치 그림 42 + 예전 데굴데굴 p.roll, 이름 겹치지 않음, 글 있음)', list.length);
    ok(await A.pg.evaluate(() => DoryStickers.info('p.roll').text === '데굴데굴' && !DoryStickers.has('p.run') && !DoryStickers.has('m.hi') && !DoryStickers.has('b.love')), scheme + ' 예전 이모티콘은 데굴데굴만 남음');
    ok(await A.pg.evaluate(ids => ids.every(id => CoupleBoardCore.normalizeBoard({ notes: [{ id: 'q', author: '도리', text: 'x', stk: id }] }).notes[0].stk === id), ids), scheme + ' 43개 이름 모두 core 모양 검사 통과');
    const blank = await A.pg.evaluate(ids => ids.filter(id => { const c = document.createElement('canvas'); c.width = c.height = 160; const x = c.getContext('2d'); DoryStickers.draw(x, id, 0.4); const d = x.getImageData(0, 0, 160, 160).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n < 2500; }), ids);
    ok(!blank.length, scheme + ' 43개 모두 그려짐', blank.join(','));
    const moving = await A.pg.evaluate(ids => ids.filter(id => { const f = t => { const c = document.createElement('canvas'); c.width = c.height = 160; const x = c.getContext('2d'); DoryStickers.draw(x, id, t); return c.toDataURL(); }; return f(0.1) === f(0.35) && f(0.35) === f(0.6); }), ids);
    ok(!moving.length, scheme + ' 모두 움직임(시각마다 그림이 다름)', moving.join(','));
    ok(await A.pg.evaluate(() => !DoryStickers.has('x.none') && DoryStickers.info('h.love').text === '사랑해' && !DoryStickers.has('p.love')), scheme + ' info·has');

    // 😊 → 판 열림
    ok(await A.pg.isVisible('#stkBtn') && await A.pg.isHidden('#stkPanel'), scheme + ' 입력줄에 😊, 판은 닫혀 있음');
    await A.pg.click('#stkBtn'); await sleep(300);
    let st = await A.pg.evaluate(() => ({ s: CoupleBoardApp._debug.stickers.state(), back: CoupleBoardApp._debug.stickers.back(), exp: document.getElementById('stkBtn').getAttribute('aria-expanded'), body: document.body.classList.contains('stk-open'), tabs: [...document.querySelectorAll('#stkPanel .stk-tab')].map(t => t.dataset.stkTab).join(','), cells: [...document.querySelectorAll('#stkPanel .stk-cell')].map(c => c.dataset.stk) }));
    ok(st.s.open && st.exp === 'true' && st.body && st.back.join(',') === 'stickers', scheme + ' 😊 → 판 열림(탭바 감춤·뒤로 가기 칸)', JSON.stringify(st.back));
    ok(st.tabs === 'recent,h' && st.s.tab === 'h' && st.cells.length === 43 && st.cells[42] === 'p.roll', scheme + ' 탭: 최근·🦔 — 최근이 비어 고슴도치부터(43칸, 데굴데굴은 끝)', st.tabs + ' / ' + st.s.tab);
    ok(await A.pg.isHidden('.tabbar') || !(await A.pg.$('.tabbar')), scheme + ' 판이 열린 동안 하단 탭바 감춤');
    ok(await A.pg.evaluate(...inked('#stkPanel .stk-cell-art')) > 1000, scheme + ' 판 칸에 그림');
    const pb = await A.pg.locator('#stkPanel').boundingBox(), cb = await A.pg.locator('.chat-composer').boundingBox();
    ok(pb && cb && pb.y >= cb.y + cb.height - 1 && pb.y + pb.height <= 844 + 1 && pb.height > 200, scheme + ' 판은 입력줄 아래(키보드 자리)', pb && JSON.stringify([Math.round(pb.y), Math.round(pb.height), Math.round(cb.y + cb.height)]));
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-panel.png' });
    // 한 번 누르면 미리 보기
    await A.pg.click('#stkPanel [data-stk="h.love"]'); await sleep(300);
    st = await A.pg.evaluate(() => ({ s: CoupleBoardApp._debug.stickers.state(), n: CoupleBoardApp._debug.board().notes.length }));
    ok(st.s.sel === 'h.love' && await A.pg.isVisible('#stkPreview') && st.n === 2, scheme + ' 한 번 누르면 미리 보기만(아직 안 보냄)');
    ok(await A.pg.evaluate(() => document.querySelector('#stkPanel [data-stk="h.love"]').classList.contains('sel')), scheme + ' 고른 칸 표시');
    const pv1 = await A.pg.evaluate(() => document.querySelector('.stk-preview-art').toDataURL()); await sleep(350);
    const pv2 = await A.pg.evaluate(() => document.querySelector('.stk-preview-art').toDataURL());
    ok(pv1 !== pv2, scheme + ' 미리 보기는 움직임');
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-preview.png' });
    // v1.9.26: 미리 보기가 떠 있을 때 입력줄 전송 버튼 → 그 이모티콘 전송
    await A.pg.click('#noteForm .btn.send'); await sleep(400);
    let viaSend = await A.pg.evaluate(() => CoupleBoardApp._debug.board().notes.filter(x => x.stk));
    ok(viaSend.length === 1 && viaSend[0].stk === 'h.love' && await A.pg.isHidden('#stkPreview') && await A.pg.evaluate(() => CoupleBoardApp._debug.stickers.state().open), scheme + ' 미리 보기 중 전송 버튼 → 이모티콘 전송(판은 열린 채)', viaSend.map(x => x.stk).join(','));
    await A.pg.click('#stkPanel [data-stk="h.love"]'); await sleep(200);
    // 다른 걸 누르면 미리 보기가 바뀜, × 닫기
    await A.pg.click('#stkPanel [data-stk="h.run"]'); await sleep(200);
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.stickers.state().sel) === 'h.run', scheme + ' 다른 걸 누르면 미리 보기 바뀜');
    await A.pg.click('.stk-preview-close'); await sleep(200);
    ok(await A.pg.isHidden('#stkPreview') && await A.pg.evaluate(() => CoupleBoardApp._debug.stickers.state().sel) === '', scheme + ' × → 미리 보기 닫힘');
    // 같은 걸 두 번 누르면 전송
    await A.pg.click('#stkPanel [data-stk="h.love"]'); await sleep(150);
    await A.pg.click('#stkPanel [data-stk="h.love"]'); await sleep(500);
    const sent = await A.pg.evaluate(() => CoupleBoardApp._debug.board().notes.filter(x => x.stk)[1]);
    ok(sent && sent.stk === 'h.love' && sent.text === '[이모티콘] 사랑해' && sent.author === '모고도리' && !sent.photo, scheme + ' 두 번 누르면 전송: 이름 + 예전 앱용 글(사진 없음)', JSON.stringify(sent));
    ok(JSON.stringify(sent).length < 260, scheme + ' 쪽지 크기 작음', JSON.stringify(sent).length + 'B');
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.stickers.state().open) && await A.pg.isHidden('#stkPreview'), scheme + ' 보낸 뒤에도 판은 열린 채(연달아 보내기)');
    const bub = await A.pg.evaluate(() => { const m = document.querySelector('.msg.mine:last-of-type .bubble.has-sticker') || [...document.querySelectorAll('.bubble.has-sticker')].pop(); if (!m) return null; const cs = getComputedStyle(m); const c = m.querySelector('canvas.msg-sticker'); return { bg: cs.backgroundColor, bd: cs.borderTopColor, w: c && c.getBoundingClientRect().width, body: !!m.querySelector('.body'), label: c && c.getAttribute('aria-label') }; });
    ok(bub && /rgba\(0, 0, 0, 0\)|transparent/.test(bub.bg) && bub.w === 120 && !bub.body && bub.label === '사랑해 이모티콘', scheme + ' 말풍선 틀 없이 120px 그림(글은 안 보임)', JSON.stringify(bub));
    const m1 = await A.pg.evaluate(() => [...document.querySelectorAll('canvas.msg-sticker')].pop().toDataURL()); await sleep(350);
    const m2 = await A.pg.evaluate(() => [...document.querySelectorAll('canvas.msg-sticker')].pop().toDataURL());
    ok(m1 !== m2, scheme + ' 채팅 속 이모티콘이 움직임');
    // 최근 탭
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.stickers.recent().join(',')) === 'h.love', scheme + ' 최근에 기억');
    await A.pg.click('#stkPanel [data-stk-tab="recent"]'); await sleep(150);
    ok(await A.pg.evaluate(() => [...document.querySelectorAll('#stkPanel .stk-cell')].map(c => c.dataset.stk).join(',')) === 'h.love', scheme + ' 최근 탭에 보낸 것');
    // 미리 보기 눌러서 보내기(고슴도치 탭)
    await A.pg.click('#stkPanel [data-stk-tab="h"]'); await sleep(150);
    await A.pg.click('#stkPanel [data-stk="h.hug"]'); await sleep(150);
    await A.pg.click('.stk-preview-send'); await sleep(400);
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.board().notes.filter(x => x.stk).map(x => x.stk).join(',')) === 'h.love,h.love,h.hug', scheme + ' 미리 보기를 눌러도 전송');
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.stickers.recent().join(',')) === 'h.hug,h.love', scheme + ' 최근은 새것이 앞');
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-sent.png' });
    // 알림 글
    const push = await A.pg.evaluate(it => CoupleBoardApp._debug.stickers.push(it), sent);
    ok(push && push.title === '💬 모고도리 · 이모티콘' && push.body === '사랑해 (이모티콘)', scheme + ' 알림: 💬 모고도리 · 이모티콘 / 사랑해 (이모티콘)', push && push.title + ' / ' + push.body);
    // v1.9.26: 글을 써 둔 채 이모티콘을 골라 전송 → 이모티콘 다음에 글
    await A.pg.evaluate(() => { document.getElementById('noteText').value = '같이 먹자'; });
    await A.pg.click('#stkPanel [data-stk-tab="h"]'); await sleep(100);
    await A.pg.click('#stkPanel [data-stk="h.yum"]'); await sleep(150);
    await A.pg.click('#noteForm .btn.send'); await sleep(400);
    const tail2 = await A.pg.evaluate(() => CoupleBoardApp._debug.board().notes.slice().sort((a, b) => a.createdAt - b.createdAt).slice(-2).map(n => n.stk || n.text).join(','));
    ok(tail2 === 'h.yum,같이 먹자' && await A.pg.evaluate(() => document.getElementById('noteText').value) === '', scheme + ' 글 + 이모티콘 → 이모티콘 다음 글', tail2);
    if (await A.pg.evaluate(() => !CoupleBoardApp._debug.stickers.state().open)) { await A.pg.click('#stkBtn'); await sleep(150); }
    // 입력칸을 누르면 판이 닫힘
    await A.pg.click('#noteText'); await sleep(250);
    ok(!(await A.pg.evaluate(() => CoupleBoardApp._debug.stickers.state().open)) && await A.pg.isHidden('#stkPanel') && await A.pg.evaluate(() => CoupleBoardApp._debug.stickers.back().length) === 0, scheme + ' 입력칸을 누르면 판 닫힘(뒤로 가기 칸도 걷음)');
    // 뒤로 가기
    await A.pg.click('#stkBtn'); await sleep(200);
    await A.pg.goBack(); await sleep(300);
    ok(!(await A.pg.evaluate(() => CoupleBoardApp._debug.stickers.state().open)) && (await A.pg.evaluate(() => location.hash)).indexOf('notes') >= 0, scheme + ' 뒤로 가기 → 판만 닫힘');
    // 😊 다시 누르면 닫힘
    await A.pg.click('#stkBtn'); await sleep(150); await A.pg.click('#stkBtn'); await sleep(150);
    ok(!(await A.pg.evaluate(() => CoupleBoardApp._debug.stickers.state().open)), scheme + ' 😊 한 번 더 → 닫힘');
    // 탭 이동 → 닫힘
    await A.pg.click('#stkBtn'); await sleep(150);
    await A.pg.evaluate(() => { location.hash = '#tab=today'; }); await sleep(300);
    ok(!(await A.pg.evaluate(() => CoupleBoardApp._debug.stickers.state().open)) && !(await A.pg.evaluate(() => document.body.classList.contains('stk-open'))), scheme + ' 다른 탭으로 가면 닫힘');
    await A.pg.evaluate(() => { location.hash = '#tab=notes'; }); await sleep(300);
    // 꾹 누른 메뉴: 수정 없음
    await A.pg.evaluate(id => CoupleBoardApp._debug.note.openPicker(id), sent.id); await sleep(300);
    const menu = await A.pg.evaluate(id => { const m = CoupleBoardApp._debug.note.menu(id); return m ? [...m.querySelectorAll('button')].map(b => b.textContent.trim()).join('|') : ''; }, sent.id);
    ok(menu && menu.indexOf('삭제') >= 0 && menu.indexOf('수정') < 0, scheme + ' 꾹 누른 메뉴: 삭제는 있고 수정은 없음', menu);
    await A.pg.keyboard.press('Escape'); await sleep(200);

    // 상대 폰에서 받기
    await B.pg.evaluate(item => CoupleBoardApp._debug.stickers.recv({ event: 'note', payload: { user: '모고도리', item: item, sentAt: Date.now() } }), sent); await sleep(500);
    const rb = await B.pg.evaluate(id => { const m = document.querySelector('[data-note-id="' + id + '"]'); if (!m) return null; const c = m.querySelector('canvas.msg-sticker'); return { theirs: m.classList.contains('theirs'), c: !!c, who: (m.querySelector('.msg-who') || {}).textContent }; }, sent.id);
    ok(rb && rb.theirs && rb.c && rb.who === '모고도리', scheme + ' 상대 폰: 받은 이모티콘이 그림으로', JSON.stringify(rb));
    ok(await B.pg.evaluate(id => { const c = document.querySelector('[data-note-id="' + id + '"] canvas.msg-sticker'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; }, sent.id) > 2000, scheme + ' 상대 폰: 그림이 칠해짐');
    // 상대 판도 같은 고슴도치 판
    await B.pg.click('#stkBtn'); await sleep(200);
    ok(await B.pg.evaluate(() => [...document.querySelectorAll('#stkPanel .stk-tab')].map(t => t.dataset.stkTab).join(',') + '/' + CoupleBoardApp._debug.stickers.state().tab) === 'recent,h/h', scheme + ' 도리 폰: 같은 판(최근·🦔)');
    // 답장으로 이모티콘
    await B.pg.evaluate(() => CoupleBoardApp._debug.stickers.close());
    await B.pg.evaluate(id => CoupleBoardApp._debug.note.reply(id), sent.id);
    const hasReplyFn = await B.pg.evaluate(() => typeof CoupleBoardApp._debug.note.reply === 'function');
    if (hasReplyFn) {
      await B.pg.click('#stkBtn'); await sleep(150);
      await B.pg.click('#stkPanel [data-stk="h.best"]'); await sleep(100);
      await B.pg.click('#stkPanel [data-stk="h.best"]'); await sleep(400);
      const rep = await B.pg.evaluate(() => CoupleBoardApp._debug.board().notes.filter(x => x.stk === 'h.best')[0]);
      ok(rep && rep.replyTo && rep.replyTo.id === sent.id && rep.replyTo.text === '[이모티콘] 사랑해', scheme + ' 답장으로 보낸 이모티콘(인용 = 예전 앱용 글)', JSON.stringify(rep && rep.replyTo));
      const rp = await B.pg.evaluate(it => CoupleBoardApp._debug.stickers.push(it), rep);
      ok(rp && rp.title === '💬 도리 · 답장', scheme + ' 답장 이모티콘 알림 제목', rp && rp.title);
      ok(await B.pg.evaluate(id => !!document.querySelector('[data-note-id="' + id + '"] .bubble.has-sticker .msg-quote'), rep.id), scheme + ' 답장 이모티콘 위에 인용');
      await B.pg.screenshot({ path: OUT + '-' + scheme + '-reply.png' });
    } else ok(false, scheme + ' _debug.startReply 없음');
    // 모르는 이름(새 앱에서 더한 이모티콘)이면 글로
    await B.pg.evaluate(() => CoupleBoardApp._debug.stickers.recv({ event: 'note', payload: { user: '모고도리', item: { id: 'zz1', author: '모고도리', text: '[이모티콘] 새로운 것', stk: 'm.future', createdAt: Date.now(), updatedAt: Date.now() }, sentAt: Date.now() } })); await sleep(400);
    ok(await B.pg.evaluate(() => { const m = document.querySelector('[data-note-id="zz1"]'); return m && !m.querySelector('canvas.msg-sticker') && (m.querySelector('.body') || {}).textContent === '[이모티콘] 새로운 것'; }), scheme + ' 모르는 이모티콘은 글로 보임');
    // v1.9.29: 예전 이모티콘(p.·d.·b.)으로 보낸 쪽지 → 글로 보임
    await B.pg.evaluate(() => CoupleBoardApp._debug.stickers.recv({ event: 'note', payload: { user: '모고도리', item: { id: 'old1', author: '모고도리', text: '[이모티콘] 좋아해', stk: 'p.love', createdAt: Date.now(), updatedAt: Date.now() }, sentAt: Date.now() } })); await sleep(400);
    ok(await B.pg.evaluate(() => { const m = document.querySelector('[data-note-id="old1"]'); return m && !m.querySelector('canvas.msg-sticker') && (m.querySelector('.body') || {}).textContent === '[이모티콘] 좋아해'; }), scheme + ' 예전 이모티콘(p.love)은 글로 보임');
    // 예전에 보낸 데굴데굴은 지금도 그림으로
    await B.pg.evaluate(() => CoupleBoardApp._debug.stickers.recv({ event: 'note', payload: { user: '모고도리', item: { id: 'old2', author: '모고도리', text: '[이모티콘] 데굴데굴', stk: 'p.roll', createdAt: Date.now(), updatedAt: Date.now() }, sentAt: Date.now() } })); await sleep(400);
    ok(await B.pg.evaluate(() => { const c = document.querySelector('[data-note-id="old2"] canvas.msg-sticker'); if (!c) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; }) > 2000, scheme + ' 예전에 보낸 데굴데굴(p.roll)은 그림으로 움직임');
    // 예전 '최근' 기록(p.·m.)은 판에서 빠짐
    ok(await B.pg.evaluate(() => { localStorage.setItem('dory.stkRecent', JSON.stringify(['p.love', 'h.cry', 'p.roll', 'm.hi'])); return CoupleBoardApp._debug.stickers.recent().join(','); }) === 'h.cry,p.roll', scheme + ' 예전 최근 기록은 걸러짐');
    // v1.9.30: 판을 내려 고르고 미리 보기를 닫거나 보내도 보던 자리 그대로
    await B.pg.evaluate(() => { location.hash = '#tab=notes'; }); await sleep(200);
    if (await B.pg.evaluate(() => !CoupleBoardApp._debug.stickers.state().open)) { await B.pg.click('#stkBtn'); await sleep(200); }
    await B.pg.click('#stkPanel [data-stk-tab="h"]'); await sleep(200);
    await B.pg.evaluate(() => { document.querySelector('#stkPanel .stk-grid').scrollTop = 400; }); await sleep(150);
    const top0 = await B.pg.evaluate(() => document.querySelector('#stkPanel .stk-grid').scrollTop);
    await B.pg.evaluate(() => document.querySelector('#stkPanel [data-stk="h.gasp"]').click()); await sleep(200);
    await B.pg.click('.stk-preview-close'); await sleep(200);
    const top1 = await B.pg.evaluate(() => document.querySelector('#stkPanel .stk-grid').scrollTop);
    ok(top0 > 300 && Math.abs(top1 - top0) < 2, scheme + ' 미리 보기 × 닫아도 판 스크롤 그대로', top0 + ' → ' + top1);
    await B.pg.evaluate(() => document.querySelector('#stkPanel [data-stk="h.gasp"]').click()); await sleep(150);
    await B.pg.click('.stk-preview-send'); await sleep(400);
    const top2 = await B.pg.evaluate(() => document.querySelector('#stkPanel .stk-grid').scrollTop);
    ok(Math.abs(top2 - top0) < 2, scheme + ' 보낸 뒤에도 판 스크롤 그대로', top0 + ' → ' + top2);
    await B.pg.click('#stkPanel [data-stk-tab="recent"]'); await sleep(150);
    await B.pg.evaluate(() => document.querySelector('#stkPanel [data-stk="h.gasp"]').click()); await sleep(150);
    await B.pg.click('.stk-preview-send'); await sleep(400);
    ok(await B.pg.evaluate(() => [...document.querySelectorAll('#stkPanel .stk-cell')].map(c => c.dataset.stk)[0]) === 'h.gasp', scheme + ' 최근 탭에서 보내도 판 정상');
    await B.pg.click('#stkPanel [data-stk-tab="h"]'); await sleep(150);
    ok(await B.pg.evaluate(() => document.querySelector('#stkPanel .stk-grid').scrollTop) === 0, scheme + ' 탭을 바꾸면 맨 위부터');
    await B.pg.evaluate(() => CoupleBoardApp._debug.stickers.close());
    // v1.9.30: 알림을 눌러 열었는데 그 쪽지가 아직 안 왔으면 '지워졌어요' 대신 잠깐 기다렸다가 이동
    await B.pg.evaluate(() => { const t = document.getElementById('toast'); if (t) t.textContent = ''; location.hash = '#tab=notes&n=late1'; }); await sleep(900);
    const t1 = await B.pg.evaluate(() => (document.getElementById('toast') || {}).textContent || '');
    ok(t1.indexOf('지워졌어요') < 0, scheme + ' 알림으로 연 쪽지가 아직 없으면 바로 지워졌다고 하지 않음', t1);
    await B.pg.evaluate(() => CoupleBoardApp._debug.stickers.recv({ event: 'note', payload: { user: '모고도리', item: { id: 'late1', author: '모고도리', text: '[이모티콘] 헉!', stk: 'h.gasp', createdAt: Date.now(), updatedAt: Date.now() }, sentAt: Date.now() } })); await sleep(900);
    const lt = await B.pg.evaluate(() => ({ toast: (document.getElementById('toast') || {}).textContent || '', flash: !!document.querySelector('[data-note-id="late1"].flash') }));
    ok(lt.flash && lt.toast.indexOf('지워졌어요') < 0, scheme + ' 쪽지가 도착하면 그리로 이동(강조)', JSON.stringify(lt));
    ok(!A.errs.length && !B.errs.length, scheme + ' 페이지 오류 없음', A.errs.concat(B.errs).join(' | '));
    await A.ctx.close(); await B.ctx.close();
  }
  await b.close(); srv.close();
  const f = res.filter(x => !x).length; console.log(res.length + ' checks, ' + f + ' failure(s)'); process.exit(f ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

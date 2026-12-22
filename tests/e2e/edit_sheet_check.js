const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 수정 창 구성 화면 점검(v1.8.99 · v1.9.0 기념일 알림 줄): 라이트·다크에서 할 일·데이트·기념일·채팅 수정 창
// node tests/e2e/edit_sheet_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8799);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul' });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => { const t = Date.now(); const w = new Date(t + 15 * 86400000); const wk = w.getFullYear() + '-' + String(w.getMonth() + 1).padStart(2, '0') + '-' + String(w.getDate()).padStart(2, '0');
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({
        shopping: [{ id: 's', name: '관리비 내기', owner: '모고도리', memo: '25일까지', remindAt: new Date(t + 86400000).toISOString(), repeat: { freq: 'monthly', day: 25 }, createdAt: 1, updatedAt: 1 }],
        plans: [{ id: 'p', title: '성수 카페 투어', when: wk, memo: '2층 창가', place: { name: '어니언 성수', address: '서울 성동구 아차산로9길 8', lat: 37.5447, lng: 127.0583, url: '' }, createdAt: 1, updatedAt: 1 }],
        anniversaries: [{ id: 'a', title: '도리 생일', date: '1995-11-28', yearly: true, lunar: true, createdAt: 1, updatedAt: 1 }],
        notes: [{ id: 'n', author: '모고도리', text: '오늘 고마웠어', createdAt: t, updatedAt: t }] })); });
    await pg.goto('http://127.0.0.1:8799/#tab=shopping'); await sleep(1000);
    for (const [sec, id] of [['shopping', 's'], ['plans', 'p'], ['anniversaries', 'a'], ['notes', 'n']]) {
      await pg.evaluate(([s, i]) => CoupleBoardApp._debug.edit.open(s, i), [sec, id]); await sleep(500);
      if (sec === 'shopping') { await pg.click('#editRepeatFoldRow'); await sleep(150); }
      if (sec === 'anniversaries') { await pg.click('#editAnnRemindFoldRow'); await sleep(150); } // v1.9.0: 알림 줄 펼침
      const m = await pg.evaluate(() => {
        const R = id => { const e = document.getElementById(id); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; };
        const chips = [...document.querySelectorAll('#editBody [data-eowner]')].map(e => Math.round(e.getBoundingClientRect().top));
        const sheet = document.getElementById('editSheet').getBoundingClientRect();
        const over = [...document.querySelectorAll('#editSheet *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > sheet.right + 1 || r.left < sheet.left - 1); }).map(e => e.id || e.className).slice(0, 5);
        return { cancel: R('editCancel'), save: R('editSave'), del: R('editDelete'), chips, over, sheetTop: sheet.top };
      });
      ok(m.cancel && m.save && Math.abs((m.cancel.t + m.cancel.b) - (m.save.t + m.save.b)) < 4 && m.save.r <= 390 && m.cancel.l >= 0, scheme + ' ' + sec + ': 취소·저장이 한 줄 머리에', JSON.stringify([m.cancel, m.save]));
      ok(m.over.length === 0, scheme + ' ' + sec + ': 시트 밖으로 넘치는 칸 없음', m.over.join(','));
      ok(!!m.del, scheme + ' ' + sec + ': 아래 삭제 글자 버튼');
      if (sec === 'shopping') ok(new Set(m.chips).size === 1, scheme + ' 할 일: 담당 칩 네 개가 한 줄', m.chips.join(','));
      if (sec === 'anniversaries') {
        const ar = await pg.evaluate(() => ({ open: !document.getElementById('editAnnRemindFoldPane').hidden, sum: document.getElementById('editAnnRemindFoldSum').textContent, chips: [...document.querySelectorAll('#editAnnRemindFoldPane [data-ard]')].map(e => Math.round(e.getBoundingClientRect().top)) }));
        ok(ar.open && ar.sum === '7일 전 · 하루 전 · 당일', scheme + ' 기념일: 알림 줄 펼침·기본값', JSON.stringify(ar.sum));
        ok(new Set(ar.chips).size === 1, scheme + ' 기념일: 언제 칩 다섯 개가 한 줄', ar.chips.join(','));
      }
      await pg.screenshot({ path: OUT + '-' + scheme + '-' + sec + '.png' });
      if (scheme === 'light') { // v1.9.48: 시트가 내려가는 사이에 안의 버튼을 눌러도 오류가 없음
        await pg.evaluate(() => { const bs = [...document.querySelectorAll('#editBody button, #editBody input[type=checkbox], #editBody [role=switch]')]; document.getElementById('editCancel').click(); bs.forEach(b => b.click()); }); await sleep(300);
        ok(errs.length === 0 && !(await pg.evaluate(() => CoupleBoardApp._debug.edit.isOpen())), sec + ': 닫히는 동안 눌러도 오류 없음', errs.join(' | '));
        await pg.evaluate(([s, i]) => CoupleBoardApp._debug.edit.open(s, i), [sec, id]); await sleep(400);
      }
      await pg.click('#editCancel'); await sleep(300);
      ok(!(await pg.evaluate(() => CoupleBoardApp._debug.edit.isOpen())), scheme + ' ' + sec + ': 취소하면 닫힘');
    }
    ok(errs.length === 0, scheme + ' 페이지 오류 없음', errs.join(' | '));
    await ctx.close();
  }
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

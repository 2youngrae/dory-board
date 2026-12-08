const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8791);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  for (const mode of ['ok', 'bad']) {
    for (const scheme of ['light', 'dark']) {
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul' });
      await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis/, r => r.abort());
      await ctx.route(/fake\.supabase\.co/, r => {
        const u = r.request().url(); const fn = (u.split('/rpc/')[1] || '').split('?')[0];
        if (fn === 'dory_push_status') return r.fulfill({ contentType: 'application/json', body: JSON.stringify(mode === 'ok' ? [{ user_name: '도리', devices: 1, last_at: new Date(Date.now() - 86400000).toISOString() }, { user_name: '모고도리', devices: 1, last_at: new Date().toISOString() }] : [{ user_name: '모고도리', devices: 1, last_at: new Date().toISOString() }]) });
        if (mode === 'bad') return r.abort('internetdisconnected');
        if (fn === 'dory_get_board') return r.fulfill({ contentType: 'application/json', body: JSON.stringify([{ room: 'mogo-dori', data: { shopping: [{ id: 'x', name: '우유', createdAt: 1, updatedAt: 1 }], plans: [], anniversaries: [], notes: [], versions: { '도리': 'v1.8.93' } }, updated_at: new Date().toISOString() }]) });
        if (fn === 'dory_upsert_board' || fn === 'dory_upsert_board_if') return r.fulfill({ contentType: 'application/json', body: JSON.stringify([{ updated_at: new Date().toISOString(), conflict: false }]) });
        return r.fulfill({ contentType: 'application/json', body: '[]' });
      });
      const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
      await pg.addInitScript(() => {
        localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true, supa: { url: 'https://fake.supabase.co', key: 'eyJfake', room: 'mogo-dori' } }));
        localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [{ id: 'x', name: '우유', createdAt: 1, updatedAt: 1 }], plans: [], anniversaries: [], notes: [], versions: { '도리': 'v1.8.90' } }));
        if (!localStorage.getItem('couple-board:backup-at:v1')) localStorage.setItem('couple-board:backup-at:v1', String(Date.now() - (location.hash.indexOf('old') >= 0 ? 41 : 23) * 86400000));
      });
      await pg.goto('http://127.0.0.1:8791/#tab=settings' + (mode === 'bad' ? '&old' : '')); await sleep(2500);
      const rows = await pg.$$eval('#statusRows .st-row', els => els.map(e => e.getAttribute('data-st') + ':' + e.getAttribute('data-level') + ':' + e.querySelector('.st-v').textContent));
      console.log(mode, scheme, rows.join(' / '));
      if (mode === 'ok') ok(rows.length === 4 && rows[2].startsWith('peerpush:ok') && rows[2].includes('어제 확인'), scheme + ' 정상: 도리 알림 켜짐 · 어제 확인');
      else {
        ok(rows[0].startsWith('sync:err'), scheme + ' 문제: 동기화 빨강', rows[0]);
        ok(rows[2].startsWith('peerpush:err'), scheme + ' 문제: 도리 알림 꺼짐', rows[2]);
        ok(/인터넷이나 서버/.test(await pg.textContent('#statusAlert')), scheme + ' 문제: 사람 말 안내');
      }
      ok(await pg.evaluate(() => document.documentElement.scrollWidth <= 390), scheme + ' 가로 넘침 없음');
      // v1.9.32: 두 칸씩 나란히 — 칸이 화면 밖으로 넘치지 않고, 4개여도 두 줄
      const lay = await pg.evaluate(() => { const els = [...document.querySelectorAll('#statusRows .st-row')]; const rs = els.map(e => e.getBoundingClientRect()); const card = document.querySelector('.status-card').getBoundingClientRect();
        return { tops: [...new Set(rs.map(r => Math.round(r.top)))].length, n: els.length, inside: rs.every(r => r.left >= card.left - 0.5 && r.right <= card.right + 0.5), fixIn: [...document.querySelectorAll('#statusRows .st-fix')].every(f => { const a = f.getBoundingClientRect(), p = f.closest('.st-row').getBoundingClientRect(); return a.right <= p.right + 0.5 && a.left >= p.left; }), h: Math.round(document.getElementById('statusSection').getBoundingClientRect().height) }; });
      console.log('     ', mode, scheme, '상태 한눈에 높이', lay.h + 'px');
      ok(lay.tops === Math.ceil(lay.n / 2) && lay.inside && lay.fixIn, scheme + ' 상태 칸 두 개씩 나란히(' + lay.n + '개 → ' + lay.tops + '줄)·버튼이 칸 안', JSON.stringify(lay));
      if (mode === 'ok' && scheme === 'light') await pg.locator('#statusSection').screenshot({ path: OUT + '-status.png' });
      ok(errs.length === 0, scheme + ' 페이지 오류 없음', errs.join(' | '));
      await pg.screenshot({ path: OUT + '-' + mode + '-' + scheme + '.png' });
      await pg.evaluate(() => { const v = document.getElementById('view-settings'); v.scrollTop = 99999; }); await sleep(300);
      await pg.screenshot({ path: OUT + '-' + mode + '-' + scheme + '-2.png' });
      await ctx.close();
    }
  }
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });

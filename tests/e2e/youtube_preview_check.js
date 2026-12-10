const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 유튜브 링크 미리보기 점검(v1.9.36): 유튜브는 서버 함수(link-preview) 대신 폰이 유튜브 oEmbed로 바로 읽는다.
//   (서버에서 유튜브를 열면 구글 '로봇 확인' 화면으로 넘겨져 카드가 안 나왔다)
// node tests/e2e/youtube_preview_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.webp') ? 'image/webp' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8799);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
// 64×48 분홍 PNG(썸네일 대신)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAAU0lEQVR4nO3PQQ3AIADAQEA1b9QhayJ4XJb0FLTz7jP+bOmAVw1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgfimwCIt5qIQUAAAAASUVORK5CYII=', 'base64');
const T = Date.now();
const notes = [
  { id: 'y1', author: '도리', text: '이거 봐 https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s', createdAt: T - 50000, updatedAt: T - 50000 },
  { id: 'y2', author: '모고도리', text: 'https://youtu.be/aqz-KE-bpKQ?si=abc', createdAt: T - 40000, updatedAt: T - 40000 },
  { id: 'y3', author: '도리', text: '쇼츠 https://youtube.com/shorts/xxxxxxxxxxx', createdAt: T - 30000, updatedAt: T - 30000 },
  { id: 'n1', author: '도리', text: '블로그 https://blog.naver.com/dory/123', createdAt: T - 20000, updatedAt: T - 20000 }
];

(async () => {
  const b = await chromium.launch();
  for (const mode of ['sync', 'local']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
    const fnCalls = [], oe = [];
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis/, x => x.abort());
    await ctx.route(/i\.ytimg\.com/, x => x.fulfill({ contentType: 'image/png', body: PNG }));
    await ctx.route(/www\.youtube\.com\/oembed/, x => {
      const u = new URL(x.request().url()); const v = new URL(u.searchParams.get('url')).searchParams.get('v'); oe.push(v);
      if (v === 'xxxxxxxxxxx') return x.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found', headers: { 'access-control-allow-origin': '*' } });
      return x.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ title: v === 'dQw4w9WgXcQ' ? '도리가 좋아하는 노래 (공식 영상)' : '고슴도치 브이로그', author_name: v === 'dQw4w9WgXcQ' ? '노래 채널' : '도치TV', thumbnail_url: 'https://i.ytimg.com/vi/' + v + '/hqdefault.jpg' }) });
    });
    await ctx.route(/fake\.supabase\.co/, x => {
      const u = x.request().url();
      if (u.indexOf('/functions/v1/link-preview') >= 0) { let bd = {}; try { bd = JSON.parse(x.request().postData() || '{}'); } catch (e) {} fnCalls.push(bd.url);
        if (/youtu/.test(bd.url)) return x.fulfill({ contentType: 'application/json', body: '{"ok":false,"error":"no_meta"}' });
        return x.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, url: bd.url, title: '도리 블로그 글', desc: '맛집 후기', image: '', site: 'blog.naver.com' }) }); }
      const fn = (u.split('/rpc/')[1] || '').split('?')[0];
      if (fn === 'dory_get_board') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ room: 'mogo-dori', data: { shopping: [], plans: [], anniversaries: [], notes }, updated_at: new Date().toISOString() }]) });
      if (fn === 'dory_upsert_board' || fn === 'dory_upsert_board_if') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ updated_at: new Date().toISOString(), conflict: false }]) });
      return x.fulfill({ contentType: 'application/json', body: '[]' });
    });
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(([mode, notes]) => {
      if (localStorage.getItem('couple-board:data:v1')) return;
      const cfg = { user: '모고도리', userManual: true }; if (mode === 'sync') cfg.supa = { url: 'https://fake.supabase.co', key: 'eyJfake', room: 'mogo-dori' };
      localStorage.setItem('couple-board:config:v1', JSON.stringify(cfg));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes }));
      // 예전 버전이 서버 함수로 물었다가 실패해 저장해 둔 유튜브 결과(다시 물어야 함)
      localStorage.setItem('couple-board:link-preview:v1', JSON.stringify({ 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s': { t: Date.now() - 1000, ok: false } }));
    }, [mode, notes]);
    await pg.goto('http://127.0.0.1:8799/#tab=notes'); await sleep(2500);
    const X = await pg.evaluate(() => CoupleBoardApp._debug.chatExtras);
    const ids = await pg.evaluate(() => { const f = CoupleBoardApp._debug.chatExtras.youtubeId; return [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?si=x', 'https://www.youtube.com/shorts/aqz-KE-bpKQ',
      'https://youtube.com/live/aqz-KE-bpKQ?feature=share', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RD', 'https://www.youtube.com/embed/dQw4w9WgXcQ',
      'https://www.youtube.com/@RickAstleyYT', 'https://www.youtube.com/watch?v=short', 'https://notyoutube.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ'].map(f).join(','); });
    if (mode === 'sync') ok(ids === 'dQw4w9WgXcQ,dQw4w9WgXcQ,dQw4w9WgXcQ,aqz-KE-bpKQ,aqz-KE-bpKQ,dQw4w9WgXcQ,dQw4w9WgXcQ,,,,', '영상 번호 읽기(watch·m·youtu.be·shorts·live·music·embed / 채널·잘못된 번호·다른 사이트는 아님)', ids);
    const cards = await pg.$$eval('.msg', els => els.map(e => { const c = e.querySelector('.link-card'); return c ? { t: (c.querySelector('.link-card-title') || {}).textContent || '', d: (c.querySelector('.link-card-desc') || {}).textContent || '', s: (c.querySelector('.link-card-site') || {}).textContent || '', img: (c.querySelector('img') || {}).src || '' } : null; }));
    const [c1, c2, c3, c4] = cards.slice(-4);
    ok(c1 && c1.t === '도리가 좋아하는 노래 (공식 영상)' && c1.d === '노래 채널' && c1.s === 'YouTube' && c1.img === 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', mode + ' watch 링크: 제목·채널·썸네일 카드(예전 실패 기록은 다시 물음)', JSON.stringify(c1));
    ok(c2 && c2.t === '고슴도치 브이로그' && c2.img === 'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg', mode + ' youtu.be 링크 카드', JSON.stringify(c2));
    ok(c3 && c3.t === 'YouTube 동영상' && c3.s === 'YouTube' && /xxxxxxxxxxx\/hqdefault/.test(c3.img), mode + ' oEmbed 실패해도 썸네일 + YouTube 동영상 카드', JSON.stringify(c3));
    ok(!fnCalls.some(u => /youtu/.test(u)), mode + ' 유튜브는 서버 함수(link-preview)를 부르지 않음', JSON.stringify(fnCalls));
    if (mode === 'sync') ok(c4 && c4.t === '도리 블로그 글' && fnCalls.length === 1, '다른 링크는 예전처럼 서버 함수로', JSON.stringify([c4, fnCalls]));
    else ok(!c4 && fnCalls.length === 0, 'local: 다른 링크는 서버가 없으니 카드 없음(예전과 같음)', JSON.stringify(c4));
    const e3 = await pg.evaluate(() => CoupleBoardApp._debug.chatExtras.linkEntry('https://youtube.com/shorts/xxxxxxxxxxx'));
    ok(e3 && e3.fb === 1, mode + ' 대신 그린 카드는 하루 뒤 다시 묻게 표시');
    const n0 = oe.length;
    await pg.reload(); await sleep(2000);
    ok(oe.length === n0 && (await pg.$$('.link-card')).length === (mode === 'sync' ? 4 : 3), mode + ' 다시 열면 저장된 결과로(추가 요청 0)', oe.length + ' / ' + n0);
    if (mode === 'sync') await pg.screenshot({ path: OUT + '-youtube.png' });
    ok(errs.length === 0, mode + ' 오류 없음', errs.join(' | '));
    await ctx.close();
  }
  await b.close(); srv.close();
  const f = res.filter(x => !x).length; console.log(res.length + ' checks, ' + f + ' failure(s)'); process.exit(f ? 1 : 0);
})();

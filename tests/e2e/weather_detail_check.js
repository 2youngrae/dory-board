const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8787);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const now = new Date(); const pad = n => ('0' + n).slice(-2);
const day = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
const ht = [], tt = [], cc = [], pp = [];
for (let i = 0; i < 48; i++) { const d = new Date(base.getTime() + i * 3600e3); ht.push(day(d) + 'T' + pad(d.getHours()) + ':00');
  tt.push(Math.round((3 + 4 * Math.sin((i - 9) / 24 * 2 * Math.PI)) * 10) / 10); const hr = i % 24; const wet = hr >= 18 && hr <= 22 || hr <= 2; cc.push(wet ? 61 : hr > 16 ? 3 : 0); pp.push(wet ? 70 : hr > 15 ? 20 : 0); }
const body = { current: { time: day(now) + 'T' + pad(now.getHours()) + ':' + pad(now.getMinutes()), temperature_2m: 3.2, weather_code: 0 },
  daily: { temperature_2m_max: [7.4, 6], temperature_2m_min: [-2.2, -3], precipitation_probability_max: [70, 10] },
  hourly: { time: ht, temperature_2m: tt, weather_code: cc, precipitation_probability: pp } };
(async () => {
  const b = await chromium.launch(); let calls = 0;
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'UTC', permissions: ['geolocation'], geolocation: { latitude: 37.5665, longitude: 126.978 } });
    await ctx.route(/open-meteo/, r => { calls++; r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) }); });
    await ctx.route(/dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.goto('http://127.0.0.1:8787/'); await sleep(1500);
    const txt = await pg.textContent('#headerWeather');
    ok(txt === '☀️ 3°C ↑7° ↓-2° · ☔ 70%', scheme + ': 헤더 한 줄', txt);
    const hb = await pg.evaluate(() => { const r = document.getElementById('headerDateWeather').getBoundingClientRect(); return [r.right, r.height]; });
    ok(hb[0] <= 390, scheme + ': 헤더 안 넘침', hb.join(','));
    await pg.screenshot({ path: OUT + '-' + scheme + '-1.png', clip: { x: 0, y: 0, width: 390, height: 300 } });
    await pg.click('#headerDateWeather'); await sleep(400);
    ok(await pg.isVisible('#weatherPanel'), scheme + ': 펼침');
    ok((await pg.$$('.wx-hour')).length === 12, scheme + ': 12칸');
    ok(await pg.evaluate(() => document.documentElement.scrollWidth <= 390), scheme + ': 가로 넘침 없음');
    await pg.screenshot({ path: OUT + '-' + scheme + '-2.png', clip: { x: 0, y: 0, width: 390, height: 400 } });
    const before = calls; await pg.click('#weatherRefresh'); await sleep(500);
    ok(calls === before + 1 && await pg.isVisible('#weatherPanel'), scheme + ': 새로고침 버튼이 새로 받고 펼친 채', calls + '/' + before);
    await pg.click('#headerDateWeather'); await sleep(300);
    ok(await pg.isHidden('#weatherPanel'), scheme + ': 다시 누르면 접힘');
    ok(errs.length === 0, scheme + ': 페이지 오류 없음', errs.join(' | '));
    await ctx.close();
  }
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });

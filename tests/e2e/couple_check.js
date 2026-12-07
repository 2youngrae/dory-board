const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 도트 캐릭터 점검(v1.9.6): 머리줄·빈 채팅 무대, 걷기·손잡기·반응·누르기, 가려지면 멈춤, 동작 줄이기.
// v1.9.12: 세밀한 도트(27×34칸)·둘이 알아서 주고받는 말(말풍선 하나씩, 말하는 캐릭터를 따라감).
// v1.9.14: 무작위 움직임, 고슴도치 몸 말고 가만히·굴러다니기.
// v1.9.15: 먼저 말할 사람이 정해진 대화.
// node tests/e2e/couple_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8795);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  async function phone(scheme, opt) {
    opt = opt || {};
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, reducedMotion: opt.reduce ? 'reduce' : 'no-preference', timezoneId: 'Asia/Seoul', hasTouch: true });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(o => {
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true }));
      const t = new Date(); const k = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [{ id: 's1', name: '우유 사기', owner: '모고도리', done: false, createdAt: 1, updatedAt: 1 }], plans: [], anniversaries: o.ann ? [{ id: 'a1', title: '결혼기념일', date: k, yearly: true, createdAt: 1, updatedAt: 1 }] : [], notes: [] }));
    }, { ann: !!opt.ann });
    await pg.goto('http://127.0.0.1:8795/#tab=' + (opt.tab || 'shopping')); await sleep(900);
    return { ctx, pg, errs };
  }
  for (const scheme of ['light', 'dark']) {
    const A = await phone(scheme);
    const top = await A.pg.evaluate(() => { const c = document.querySelector('#coupleTop canvas'); const r = c && c.getBoundingClientRect(); return r && { w: r.width, h: r.height, right: r.right }; });
    ok(top && top.w >= 100 && top.h >= 40 && top.right <= 390, scheme + ' 머리줄에 무대', JSON.stringify(top));
    const st0 = await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state());
    ok(st0.running && !st0.still && st0.chars.length === 2, scheme + ' 움직이는 중', JSON.stringify(st0));
    // v1.9.28(배터리): 초당 30장까지만 · 바뀐 게 없으면 다시 그리지 않음
    const d0 = await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().draws()); await sleep(2000);
    const d1 = await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().draws());
    ok(A.pg && (await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().fps)) === 30 && d1 - d0 > 0 && d1 - d0 <= 64, scheme + ' 맨 위 무대: 초당 30장 이하로 그림', (d1 - d0) / 2 + '장/초');
    await sleep(1500);
    // v1.9.14부터 둘 다 한참 서 있을 수도 있어(무작위) 실제 시간 + 흉내 시간(최대 20초) 안에 걸으면 통과
    const xs = await A.pg.evaluate((x0) => { const s = CoupleBoardApp._debug.couple.top(); for (let i = 0; i < 400; i++) { const x = s.state().chars.map(c => c.x); if (x[0] !== x0[0] || x[1] !== x0[1]) return x; s.step(0.05); } return s.state().chars.map(c => c.x); }, st0.chars.map(c => c.x));
    ok(xs[0] !== st0.chars[0].x || xs[1] !== st0.chars[1].x, scheme + ' 걸어 다님', JSON.stringify([st0.chars.map(c => c.x), xs]));
    // v1.9.8: 늘 상대 쪽을 본다(걷는 중에도) — 여러 순간을 찍어 보고, 그림의 눈 위치도 확인
    const looks = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); const out = []; for (let i = 0; i < 150; i++) { s.step(0.1); const st = s.state(); const [m, d] = st.chars; const near = Math.abs(d.x - m.x) <= 3; out.push(near || m.look === Math.sign(d.x - m.x), near || d.look === Math.sign(m.x - d.x), m.pose === 'walk' || d.pose === 'walk'); } return out; });
    ok(looks.filter((v, i) => i % 3 !== 2).every(Boolean) && looks.filter((v, i) => i % 3 === 2).some(Boolean), scheme + ' 걷는 중에도 늘 상대 쪽을 봄');
    const eyes = await A.pg.evaluate(() => { const col = (who, look) => { const g = DoryCouple.paint(who, { pose: 'walk', frame: 1, look }); for (let x = 0; x < DoryCouple.GW; x++) for (let y = 0; y < DoryCouple.GH; y++) if (g[y][x] === DoryCouple.LOOK[who].e) return x; return -1; }; return ['모고도리', '도리'].map(w => [col(w, -1), col(w, 0), col(w, 1)]); });
    ok(eyes.every(([l, f, r]) => l < f && f < r), scheme + ' 그림: 왼쪽/앞/오른쪽 볼 때 눈 위치가 다름', JSON.stringify(eyes));
    // v1.9.12: 둘이 알아서 이야기 — 번갈아 말하고, 말풍선은 한 번에 하나, 말하는 캐릭터 곁에 무대 안에
    const tk = await A.pg.evaluate(() => {
      const s = CoupleBoardApp._debug.couple.top(); const seen = []; let two = 0, outside = 0, far = 0, moved = 0, last = null, frames = 0, onFace = 0;
      for (let i = 0; i < 900; i++) {
        s.step(0.05); const st = s.state(); const sp = st.chars.filter(c => c.say).concat(st.pet.say ? [Object.assign({ who: 'pet' }, st.pet)] : []);
        if (sp.length > 1) two++;
        sp.forEach(c => {
          if (!seen.length || seen[seen.length - 1].say !== c.say || seen[seen.length - 1].who !== c.who) seen.push({ who: c.who, say: c.say });
          const b = c.bub; if (!b) return;
          if (b.x < -st.size.bl || b.y < -st.size.bt || b.x + b.w > st.size.cw + st.size.br + 0.5 || b.y + b.h > st.size.ch + 0.5) outside++;
          const w = c.who === 'pet' ? 24 * st.size.q : st.size.w, cx = c.x + w / 2, bx = b.x + b.w / 2;
          if (Math.abs(cx - bx) > b.w / 2 + w) far++;
          // v1.9.13: 말풍선이 얼굴(두 사람, 앞머리 아래~턱)을 가리는 프레임
          frames++; const q = st.size.q;
          if (st.chars.some(k => { const ty = st.size.ch - st.size.h - k.jump; return Math.min(b.x + b.w, k.x + 23 * q) - Math.max(b.x, k.x + 4 * q) > 2 && Math.min(b.y + b.h, ty + 21 * q) - Math.max(b.y, ty + 10 * q) > 2; })) onFace++;
          if (last && last.who === c.who && last.say === c.say && last.cx !== cx && last.bx !== bx) moved++;
          last = { who: c.who, say: c.say, cx, bx };
        });
      }
      return { seen, two, outside, far, moved, frames, onFace };
    });
    const pair = tk.seen.some((a, i) => i > 0 && a.who !== 'pet' && tk.seen[i - 1].who !== 'pet' && a.who !== tk.seen[i - 1].who);
    ok(tk.seen.length >= 2 && pair, scheme + ' 걸어 다니며 둘이 번갈아 이야기', JSON.stringify(tk.seen));
    ok(tk.two === 0 && tk.outside === 0 && tk.far === 0, scheme + ' 말풍선은 하나씩, 말하는 캐릭터 곁에, 무대 안에', JSON.stringify(tk));
    ok(tk.frames > 20 && tk.onFace / tk.frames < 0.1, scheme + ' 말풍선이 얼굴을 거의 가리지 않음(빈 곳 쪽)', tk.onFace + '/' + tk.frames);
    // 둘이 바짝 붙어 있을 때: 말풍선은 상대 반대쪽(바깥)으로
    const nb = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); s.meet(); for (let i = 0; i < 300 && s.state().mode !== 'hold'; i++) s.step(0.1); const out = []; [0, 1].forEach(f => { s.talk(['안녕?'], f); s.step(0.06); const st = s.state(); const c = st.chars[f], o = st.chars[1 - f]; out.push({ who: c.who, side: c.bub && c.bub.side, away: Math.sign(c.x - o.x), bx: c.bub && c.bub.x, cx: c.x, ox: o.x }); }); return out; });
    ok(nb.every(v => v.side === v.away || v.side === 0), scheme + ' 붙어 있으면 말풍선은 상대 반대쪽으로', JSON.stringify(nb));
    const fol = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); s.talk(['오늘 뭐 먹을까?', '떡볶이!'], 0); s.step(0.1); const out = []; for (let i = 0; i < 12; i++) { const st = s.state(); const c = st.chars.find(k => k.say === '오늘 뭐 먹을까?'); if (c && c.bub) out.push([c.x, c.bub.x]); s.step(0.1); } return out; });
    ok(fol.length >= 5 && (new Set(fol.map(v => v[0])).size === 1 || fol.every((v, i) => !i || Math.sign(v[0] - fol[i - 1][0]) === Math.sign(v[1] - fol[i - 1][1]) || v[1] === fol[i - 1][1])), scheme + ' 말풍선이 말하는 캐릭터를 따라 움직임', JSON.stringify(fol));
    const cut = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); s.talk(['산책 갈래?', '좋아!'], 0); s.step(0.1); s.react('tap', '모고도리'); const a = s.state(); s.step(3); const b = s.state(); return { talk: a.talk, says: a.chars.map(c => c.say), later: b.chars.map(c => c.say) }; });
    ok(cut.talk === 0 && cut.says[1] === '' && !cut.later.includes('좋아!'), scheme + ' 누르면 하던 이야기를 접고 반응 말풍선만', JSON.stringify(cut));
    // v1.9.15: 먼저 말할 사람이 정해진 대화('오늘 예쁘다'는 늘 모고도리가 먼저)
    const fx = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); const t = DoryCouple.TALKS.find(v => v.lines && v.lines[0] === '오늘 예쁘다'); const out = []; for (let k = 0; k < 8; k++) { s.talk(t); s.step(0.06); const seq = []; for (let i = 0; i < 200 && seq.length < 3; i++) { const st = s.state(); st.chars.forEach(c => { if (c.say && (!seq.length || seq[seq.length - 1][1] !== c.say)) seq.push([c.who, c.say]); }); s.step(0.05); } out.push(seq); } return { first: t && t.first, out }; });
    ok(fx.first === '모고도리' && fx.out.every(q => q.length === 3 && q[0][0] === '모고도리' && q[1][0] === '도리' && q[2][0] === '모고도리'), scheme + " '오늘 예쁘다'는 늘 모고도리가 먼저", JSON.stringify(fx.out.find(q => !(q.length === 3 && q[0][0] === '모고도리' && q[1][0] === '도리' && q[2][0] === '모고도리')) || fx.out[0]));
    // v1.9.14: 무작위 움직임 — 사람은 여러 행동, 고슴도치는 따라가기·산책·몸 말고 가만히·몸 말고 굴러다니기
    const rnd = await A.pg.evaluate(() => {
      const s = CoupleBoardApp._debug.couple.top(); const acts = new Set(), sts = new Set(), rollFrames = new Set(); let holds = 0, prevMode = '', curlMoved = 0, curlN = 0, rollMoved = 0, rollN = 0, curlNotBall = 0, walkPose = 0, prev = null; const holdAt = []; let t = 0;
      for (let i = 0; i < 6000; i++) {
        s.step(0.05); t += 0.05; const st = s.state(); st.chars.forEach(c => acts.add(c.act)); sts.add(st.pet.st);
        if (st.mode === 'hold' && prevMode !== 'hold') { holds++; holdAt.push(Math.round(t)); } prevMode = st.mode;
        const p = st.pet;
        if (prev && st.mode !== 'hold' && p.st === prev.st && !p.jump) {
          if (p.st === 'curl') { curlN++; if (p.x !== prev.x) curlMoved++; if (p.pose !== 'ball') curlNotBall++; }
          if (p.st === 'roll') { rollN++; if (p.x !== prev.x) rollMoved++; if (p.pose === 'ball') rollFrames.add(p.frame); }
          if (p.st !== 'curl' && p.st !== 'roll' && p.pose === 'walk') walkPose++;
        }
        prev = p;
      }
      const gaps = holdAt.slice(1).map((v, i) => v - holdAt[i]);
      return { acts: [...acts], sts: [...sts], holds, gaps, curlN, curlMoved, curlNotBall, rollN, rollMoved, rollFrames: [...rollFrames], walkPose };
    });
    ok(rnd.acts.length >= 5, scheme + ' 사람 움직임이 여러 가지(무작위)', JSON.stringify(rnd.acts));
    ok(rnd.holds >= 2 && new Set(rnd.gaps).size >= Math.min(2, rnd.gaps.length), scheme + ' 손잡기는 정해진 간격 없이 가끔', JSON.stringify({ holds: rnd.holds, gaps: rnd.gaps }));
    ok(['follow', 'roam', 'curl', 'roll'].every(k => rnd.sts.includes(k)) && rnd.walkPose > 0, scheme + ' 고슴도치: 따라가기·산책·몸 말기·굴러다니기 모두', JSON.stringify(rnd.sts));
    ok(rnd.curlN > 20 && rnd.curlMoved === 0 && rnd.curlNotBall === 0, scheme + ' 몸 말면 공 모양으로 가만히', JSON.stringify({ n: rnd.curlN, moved: rnd.curlMoved, notBall: rnd.curlNotBall }));
    ok(rnd.rollN > 20 && rnd.rollMoved > rnd.rollN * 0.4 && rnd.rollFrames.length >= 5, scheme + ' 몸 말고 굴러다님(공이 돌아감)', JSON.stringify({ n: rnd.rollN, moved: rnd.rollMoved, frames: rnd.rollFrames }));
    // v1.9.8: 고슴도치 펫 — 주인을 따라다니고, 서 있으면 주인 쪽을 보고, 누르면 몸을 말고 폴짝
    const follow = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); let walked = false, near = 0, n = 0; for (let i = 0; i < 200; i++) { s.step(0.1); const st = s.state(); if (st.pet.pose === 'walk') walked = true; const o = st.chars.find(c => c.who === st.pet.owner); n++; if (Math.abs((o.x + st.size.w / 2) - (st.pet.x + 12 * st.size.q)) < 60) near++; } return { walked, ratio: near / n }; });
    ok(follow.walked && follow.ratio > 0.6, scheme + ' 고슴도치가 주인을 졸졸 따라다님', JSON.stringify(follow));
    const pt = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); s.step(1.5); const p = s.state().pet; const r = document.querySelector('#coupleTop canvas').getBoundingClientRect(); return { x: r.left + p.x + 12 * s.state().size.q, y: r.bottom - 8 }; });
    await A.pg.touchscreen.tap(pt.x, pt.y); await sleep(60);
    const pp = await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state().pet);
    ok(pp.pose === 'ball' && pp.jump > 0 && pp.say, scheme + ' 고슴도치를 누르면 몸 말고 폴짝 + 한마디', JSON.stringify(pp));
    await sleep(1200);
    // 손잡기
    const held = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); s.meet(); for (let i = 0; i < 200; i++) { s.step(0.1); if (s.state().mode === 'hold') return s.state(); } return s.state(); });
    ok(held.mode === 'hold' && held.chars.every(c => c.pose === 'hold') && held.hearts >= 1, scheme + ' 가운데서 만나 손잡고 하트', JSON.stringify(held));
    // 손잡을 때 내민 손(피부색 칸)이 실제로 맞닿는지: 둘 사이 간격(칸)만큼 옮겨 겹쳐 봄
    const touch = await A.pg.evaluate((held) => { const gap = Math.round((held.chars[1].x - held.chars[0].x) / held.size.q); const a = DoryCouple.paint('모고도리', { pose: 'hold', holdSide: 1, look: 1 }), d = DoryCouple.paint('도리', { pose: 'hold', holdSide: -1, look: -1 }); const sk = DoryCouple.LOOK['모고도리'].s; let n = 0; for (let y = 17; y < DoryCouple.GH; y++) for (let x = 0; x < DoryCouple.GW; x++) { const X = x - gap; if (a[y][x] === sk && X >= 0 && (d[y][X] === sk || (d[y][X + 1] === sk) || (X > 0 && d[y][X - 1] === sk))) n++; } return { gap, n }; }, held);
    ok(touch.n > 0 && Math.abs(touch.gap - 20) <= 1, scheme + ' 손잡을 때 두 손이 맞닿음', JSON.stringify(touch));
    const petHold = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); s.step(2); return s.state(); });
    ok(petHold.mode !== 'hold' || (petHold.pet.pose === 'happy' && Math.abs(petHold.pet.x + 12 * petHold.size.q - (petHold.chars[0].x + petHold.chars[1].x + petHold.size.w) / 2) < 12), scheme + ' 손잡으면 고슴도치가 둘 사이 발치로', JSON.stringify(petHold.pet));
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-top.png', clip: { x: 0, y: 0, width: 390, height: 90 } });
    // 할 일 완료 → 폴짝
    await A.pg.click('#view-shopping button.check');
    await sleep(120);
    const dn = await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state().chars[0]);
    ok(dn.jump > 0 || ['해냈다!', '끝!', '잘했지?', '최고야!'].includes(dn.say), scheme + ' 할 일 완료 → 모고도리 폴짝', JSON.stringify(dn));
    // 누르기
    await sleep(1800);
    const dori = await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.top(); const c = s.state().chars[1]; const r = document.querySelector('#coupleTop canvas').getBoundingClientRect(); const st = s.state().size; return { x: r.left + c.x + st.w / 2, y: r.bottom - st.h * 0.85 }; }); // 머리 쪽(발치는 고슴도치 자리)
    await A.pg.touchscreen.tap(dori.x, dori.y); await sleep(80);
    const tp = await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state().chars[1]);
    ok(tp.say && tp.jump > 0, scheme + ' 도리를 누르면 폴짝 + 한마디', JSON.stringify(tp));
    // 상대 채팅 반응(폴짝이 끝난 뒤)
    await sleep(900);
    await A.pg.evaluate(() => CoupleBoardApp._debug.couple.react('chat', '도리')); await sleep(100);
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state().chars[1].pose) === 'wave', scheme + ' 채팅 오면 손 흔들기');
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-react.png', clip: { x: 0, y: 0, width: 390, height: 90 } });
    // 빈 채팅 화면
    await A.pg.evaluate(() => { location.hash = '#tab=notes'; }); await sleep(700);
    const chat = await A.pg.evaluate(() => { const c = document.querySelector('.empty .couple-stage-chat canvas'); const r = c && c.getBoundingClientRect(); return r && { w: r.width, h: r.height, run: CoupleBoardApp._debug.couple.chat().state().running }; });
    ok(chat && chat.w >= 200 && chat.h >= 100 && chat.run, scheme + ' 빈 채팅에 큰 무대', JSON.stringify(chat));
    await A.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.chat(); s.meet(); for (let i = 0; i < 200 && s.state().mode !== 'hold'; i++) s.step(0.1); });
    await sleep(100);
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-chat.png' });
    // 다른 탭으로 가면 채팅 무대는 멈춤
    await A.pg.evaluate(() => { location.hash = '#tab=shopping'; }); await sleep(500);
    ok(!(await A.pg.evaluate(() => CoupleBoardApp._debug.couple.chat().state().running)), scheme + ' 안 보이는 채팅 무대는 멈춤');
    const w = await A.pg.evaluate(() => document.documentElement.scrollWidth);
    ok(w <= 390, scheme + ' 가로 넘침 없음', String(w));
    ok(A.errs.length === 0, scheme + ' 페이지 오류 없음', A.errs.join(' | '));
    await A.ctx.close();
  }
  // 기념일 당일: 하루 한 번 만세
  const D = await phone('light', { ann: true }); await sleep(400);
  const an = await D.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state());
  ok(an.chars.every(c => c.pose === 'cheer' || c.pose === 'jump') && an.hearts > 3, '기념일 당일 둘이 만세 + 하트', JSON.stringify(an));
  await D.pg.screenshot({ path: OUT + '-ann.png', clip: { x: 0, y: 0, width: 390, height: 90 } });
  await D.pg.reload(); await sleep(1400);
  const an2 = await D.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state());
  ok(an2.hearts === 0 || an2.chars.every(c => c.pose !== 'cheer'), '같은 날 다시 열면 만세 안 함', JSON.stringify(an2));
  await D.ctx.close();
  // 동작 줄이기
  const R = await phone('light', { reduce: true });
  const x1 = await R.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state()); await sleep(1500);
  const x2 = await R.pg.evaluate(() => CoupleBoardApp._debug.couple.top().state());
  ok(x1.still && x1.chars[0].x === x2.chars[0].x && x1.chars[1].x === x2.chars[1].x, '동작 줄이기면 걷지 않음');
  // v1.9.28: 가만히 서 있으면(동작 줄이기) 거의 다시 그리지 않음(눈 깜빡임 셋이 각각 2.5~6초마다 두 번씩 · 말풍선)
  const r0 = await R.pg.evaluate(() => CoupleBoardApp._debug.couple.top().draws()); await sleep(2000);
  const r1 = await R.pg.evaluate(() => CoupleBoardApp._debug.couple.top().draws());
  ok(r1 - r0 <= 16, '가만히 서 있으면 거의 다시 그리지 않음(2초에 ' + (r1 - r0) + '번 — 눈 깜빡임·말풍선 때만, 예전엔 120번)');
  // v1.9.28: 오늘 탭 캐릭터 무대도 같은 규칙
  const T = await phone('light', { tab: 'today' });
  const t0 = await T.pg.evaluate(() => { const s = CoupleBoardApp._debug.couple.today(); return s && { fps: s.fps, d: s.draws(), run: s.state().running }; }); await sleep(2000);
  const t1 = await T.pg.evaluate(() => CoupleBoardApp._debug.couple.today().draws());
  ok(t0 && t0.fps === 30 && t0.run && t1 - t0.d > 0 && t1 - t0.d <= 64, '오늘 탭 무대: 초당 30장 이하로 그림', t0 && (t1 - t0.d) / 2 + '장/초');
  ok(T.errs.length === 0, '오늘 탭 무대 페이지 오류 없음', T.errs.join(' | '));
  await T.ctx.close();
  ok(R.errs.length === 0, '동작 줄이기 페이지 오류 없음', R.errs.join(' | '));
  await R.ctx.close();
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

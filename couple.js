/* 도리 보드 — 우리 둘 도트 캐릭터 (v1.9.6)
   모고도리(짧은 머리·파란 옷)와 도리(긴 머리·분홍 옷)가 작은 무대(캔버스)에서 걸어 다닌다.
     · 평소: 각자 이리저리 걷다가 가끔 가운데서 만나 손을 잡고 하트를 띄운다.
     · 반응: react('done', 누가) 폴짝 + 반짝, react('chat', 누가) 손 흔들며 말풍선,
             react('ann') 둘이 만세 + 하트 비, 캐릭터를 누르면 폴짝 + 하트 + 한마디.
   그림은 16×20 칸 도트를 코드로 칠하고, 바깥 테두리는 자동으로 둘러 그린다(칸마다 정수 배 확대라 선명).
   화면에 안 보이거나(IntersectionObserver) 앱이 가려지면 멈춘다. '동작 줄이기' 설정이면 걷지 않고 서 있기만.

   쓰는 법:
     var st = DoryCouple.mount(divEl, { scale: 2, me: '모고도리' });
     st.react('done', '모고도리');  st.destroy(); */
(function (root) {
  'use strict';

  var GW = 16, GH = 20;              // 한 캐릭터 도트 칸 크기
  var OUTLINE = '#3b2632';
  var LOOK = {
    '모고도리': { hair: '#3b3142', hairHi: '#5a4b63', top: '#5b8def', topHi: '#86aef5', bottom: '#38476e', shoe: '#2c2433', long: false, accent: '#ffffff' },
    '도리':     { hair: '#8a5638', hairHi: '#b37650', top: '#ff8fab', topHi: '#ffb8c9', bottom: '#e8708f', shoe: '#7a3b4b', long: true, accent: '#ff5c8a' }
  };
  var SKIN = '#ffdcc4', SKIN_SH = '#f3bfa3', EYE = '#2b2030', CHEEK = '#ff9db0', MOUTH = '#c9506b';
  var LINES = ['사랑해!', '헤헤', '오늘도 화이팅!', '배고파…', '같이 놀자!', '보고 싶었어', '최고야 👍', '뭐 해?', '산책 갈래?'];
  var LINES_DONE = ['해냈다!', '끝!', '잘했지?', '최고야!'];
  var LINES_CHAT = ['안녕!', '나 왔어~', '톡 왔어!', '여기 봐!'];

  /* ---------- 도트 칠하기 ---------- */
  function grid() { var g = []; for (var y = 0; y < GH; y++) { g.push(new Array(GW).fill(null)); } return g; }
  function px(g, x, y, c) { if (x >= 0 && x < GW && y >= 0 && y < GH) g[y][x] = c; }
  function rect(g, x, y, w, h, c) { for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) px(g, x + i, y + j, c); }

  /* pose: 'idle' | 'walk' | 'wave' | 'cheer' | 'hold' | 'jump'
     frame: 걷기 0~3, 눈: blink, look: -1 왼쪽 / 0 앞 / 1 오른쪽, holdSide: 손 내미는 쪽(-1/1) */
  function paint(who, o) {
    var L = LOOK[who] || LOOK['모고도리'];
    var g = grid();
    var bob = (o.pose === 'walk' && (o.frame === 1 || o.frame === 3)) ? -1 : 0;
    var hy = 1 + bob; // 머리 위치
    // 긴 머리는 몸 뒤로 먼저
    if (L.long) { rect(g, 2, hy + 4, 2, 9, L.hair); rect(g, 12, hy + 4, 2, 9, L.hair); }
    // 다리·신발
    var lUp = o.pose === 'walk' && o.frame === 1, rUp = o.pose === 'walk' && o.frame === 3;
    if (o.pose === 'jump') { lUp = rUp = true; }
    if (L.long) {
      rect(g, 6, 16, 1, lUp ? 1 : 2, SKIN); rect(g, 9, 16, 1, rUp ? 1 : 2, SKIN);
      rect(g, 5, lUp ? 17 : 18, 2, 1, L.shoe); rect(g, 9, rUp ? 17 : 18, 2, 1, L.shoe);
    } else {
      rect(g, 5, 15, 2, lUp ? 2 : 3, L.bottom); rect(g, 9, 15, 2, rUp ? 2 : 3, L.bottom);
      rect(g, 5, lUp ? 17 : 18, 2, 1, L.shoe); rect(g, 9, rUp ? 17 : 18, 2, 1, L.shoe);
    }
    // 몸(윗옷)
    var by = 11 + bob;
    rect(g, 5, by, 6, 4, L.top);
    rect(g, 6, by, 4, 1, L.topHi);
    if (L.long) { rect(g, 4, by + 3, 8, 2, L.bottom); rect(g, 5, by + 2, 6, 1, L.bottom); px(g, 7, by + 1, L.accent); px(g, 8, by + 1, L.accent); }
    else { px(g, 7, by, L.accent); px(g, 8, by, L.accent); rect(g, 5, by + 3, 6, 1, L.bottom); }
    // 팔
    function armDown(x) { rect(g, x, by, 1, 3, L.top); px(g, x, by + 3, SKIN); }
    function armUp(x) { rect(g, x, by - 3, 1, 3, L.top); px(g, x, by - 4, SKIN); }
    function armSide(x, dir) { rect(g, dir > 0 ? x : x - 2, by + 1, 3, 1, L.top); px(g, dir > 0 ? x + 3 : x - 3, by + 1, SKIN); }
    var left = 4, right = 11;
    if (o.pose === 'cheer') { armUp(left); armUp(right); }
    else if (o.pose === 'wave') { armDown(left); armUp(right); if (o.frame % 2) { px(g, right + 1, by - 4, SKIN); px(g, right, by - 4, null); } }
    else if (o.pose === 'hold') { if (o.holdSide > 0) { armDown(left); armSide(right, 1); } else { armSide(left, -1); armDown(right); } }
    else if (o.pose === 'jump') { armUp(left); armUp(right); }
    else if (o.pose === 'walk') { rect(g, left, by + (o.frame === 1 ? 1 : 0), 1, 3, L.top); px(g, left, by + (o.frame === 1 ? 4 : 3), SKIN); rect(g, right, by + (o.frame === 3 ? 1 : 0), 1, 3, L.top); px(g, right, by + (o.frame === 3 ? 4 : 3), SKIN); }
    else { armDown(left); armDown(right); }
    // 머리(살짝 둥근 네모)
    rect(g, 4, hy + 1, 8, 9, SKIN);
    rect(g, 3, hy + 2, 10, 7, SKIN);
    rect(g, 4, hy + 9, 8, 1, SKIN_SH);
    // 머리카락
    rect(g, 4, hy, 8, 1, L.hair);
    rect(g, 3, hy + 1, 10, 2, L.hair);
    rect(g, 3, hy + 3, 1, L.long ? 6 : 3, L.hair);
    rect(g, 12, hy + 3, 1, L.long ? 6 : 3, L.hair);
    px(g, 6, hy + 1, L.hairHi); px(g, 7, hy + 1, L.hairHi);
    if (L.long) { rect(g, 4, hy + 3, 3, 1, L.hair); rect(g, 10, hy + 3, 2, 1, L.hair); px(g, 11, hy + 1, L.accent); px(g, 12, hy + 1, L.accent); px(g, 12, hy, L.accent); }
    else { var fx = o.look || 0; px(g, 4 + fx, hy + 3, L.hair); px(g, 6 + fx, hy + 3, L.hair); px(g, 7 + fx, hy + 3, L.hair); px(g, 9 + fx, hy + 3, L.hair); px(g, 11 + fx, hy + 3, L.hair); }
    // 옆을 보면 반대쪽(뒤통수 쪽) 머리가 한 칸 더 보인다
    if (o.look) { var bx = o.look > 0 ? 3 : 12; rect(g, bx, hy + 3, 1, L.long ? 7 : 5, L.hair); }
    // 눈(보는 쪽으로 한 칸)·볼·입
    var ex = o.look || 0;
    var happy = o.pose === 'cheer' || o.pose === 'jump' || o.pose === 'hold';
    if (o.blink) { px(g, 5 + ex, hy + 6, EYE); px(g, 6 + ex, hy + 6, EYE); px(g, 9 + ex, hy + 6, EYE); px(g, 10 + ex, hy + 6, EYE); }
    else if (happy) { px(g, 5 + ex, hy + 6, EYE); px(g, 6 + ex, hy + 5, EYE); px(g, 7 + ex, hy + 6, EYE); px(g, 8 + ex, hy + 6, EYE); px(g, 9 + ex, hy + 5, EYE); px(g, 10 + ex, hy + 6, EYE); px(g, 7 + ex, hy + 6, null); px(g, 8 + ex, hy + 6, null); px(g, 7 + ex, hy + 6, SKIN); px(g, 8 + ex, hy + 6, SKIN); }
    else { rect(g, 6 + ex, hy + 5, 1, 2, EYE); rect(g, 9 + ex, hy + 5, 1, 2, EYE); }
    px(g, 4 + ex, hy + 7, CHEEK); px(g, 11 + ex, hy + 7, CHEEK);
    if (happy) { rect(g, 7 + ex, hy + 8, 2, 1, MOUTH); }
    else { px(g, 7 + ex, hy + 8, MOUTH); px(g, 8 + ex, hy + 8, MOUTH); }
    // 바깥 테두리: 칠한 칸과 맞닿은 빈 칸
    var out = grid();
    for (var y = 0; y < GH; y++) for (var x = 0; x < GW; x++) {
      if (g[y][x]) { out[y][x] = g[y][x]; continue; }
      if ((y > 0 && g[y - 1][x]) || (y < GH - 1 && g[y + 1][x]) || (x > 0 && g[y][x - 1]) || (x < GW - 1 && g[y][x + 1])) out[y][x] = OUTLINE;
    }
    return out;
  }
  /* ---------- 고슴도치(펫, v1.9.8 · 세밀하게 다시 v1.9.9) ----------
     옆모습(오른쪽을 봄) 22×13칸 몸 + 다리, 테두리 여백 포함 24×17칸. 사람보다 칸을 작게(사람 칸의 약 0.6) 그려
     크기는 비슷하게 두고 더 세세하게: 가시 결(진한·중간·밝은·끝), 귀, 눈 하이라이트, 볼, 코, 입, 배, 살구색 다리.
     왼쪽으로 갈 때는 그림을 좌우로 뒤집는다(옆모습이라 맞음).
     L 가시 끝 · M 가시 · D 진한 가시 · H 밝은 가시 · F 얼굴 · f 얼굴 그늘·다리 · B 배 · R 귀 안쪽 · E 눈 · w 눈 빛 · P 볼 · N 코 · m 입 · T 발 */
  var PW = 24, PH = 17;
  var PET_ART = {
    body: [
      '......L..L..L.........',
      '...L.MMMMMMMMM.L......',
      '..MMMDMMDMMDMMMM......',
      '.LMDMMHMMDMMHMMMM.RR..',
      '.MDMMDMMMMDMMDMMFFRF..',
      'LMMMHMMDMMMHMMMFFFFFF.',
      'MMDMMMMMDMMMMFFFFwEFF.',
      'MDMMHMMDMMMHMFFFFEEFFF',
      'MMMDMMMMMDMMMFFPPFFFFN',
      'LMMMMDMMMMMMMFFFFFFmF.',
      '.MDMMMMHMMDMMfFFFFf...',
      '..MMDMMMMMMMMBfff.....',
      '...BBBBBBBBBBBB.......'],
    ball: [
      '......................',
      '......L..L..L.........',
      '....L.MMMMMMMM.L......',
      '...MMMDMMDMMDMMM......',
      '..LMDMMHMMDMMHMMM.....',
      '..MDMMDMMMMDMMDMMM....',
      '..MMMHMMDMMMHMMMMM....',
      '..MDMMMMMDMMMMDMMM....',
      '..MMMDMMHMMMDMMMML....',
      '...MDMMMMMDMMHMMM.....',
      '....MMMDMMMMMMMM......',
      '.....LMMMMMMMML.......',
      '......................']
  };
  var PET_COL = { L: '#c99766', M: '#8d5c3c', D: '#6a4230', H: '#d8aa7c', F: '#f7dcb8', f: '#e7c096', B: '#f0cda4', R: '#e9a48a', E: '#241820', w: '#ffffff', P: '#ff9db0', N: '#3a2028', m: '#b5606e', T: '#c9876a' };
  var PET_LINES = ['킁킁', '♪', '꼬물꼬물', '!', '헤헤'];
  /* pose: 'walk' | 'idle' | 'happy' | 'ball',  frame: 걷기 0/1, 킁킁(idle) 0/1 */
  function paintPet(o) {
    var C = PET_COL;
    var g = []; for (var y = 0; y < PH; y++) g.push(new Array(PW).fill(null));
    var art = o.pose === 'ball' ? PET_ART.ball : PET_ART.body;
    for (var j = 0; j < art.length; j++) for (var i = 0; i < art[j].length; i++) {
      var k = art[j][i]; if (k !== '.') g[j + (o.pose === 'ball' ? 4 : 1)][i + 1] = C[k];   // 몸 만 공은 바닥까지 내림
    }
    if (o.pose !== 'ball') {
      if (o.pose === 'happy' || o.blink) {           // 눈: 웃는 눈(^) / 깜빡
        g[6][18] = g[6][19] = g[7][18] = g[7][19] = C.F;
        if (o.pose === 'happy') { g[7][17] = C.E; g[6][18] = C.E; g[7][19] = C.E; }
        else { g[7][18] = g[7][19] = C.E; }
      }
      if (o.pose === 'idle' && o.frame) { g[9][22] = null; g[8][22] = C.N; }   // 코를 킁킁(살짝 들기)
      // 다리 네 개(앞뒤로 번갈아 한 칸 들기): 살구색 두 칸 + 발 한 칸
      var a = o.pose === 'walk' && o.frame;
      [[3, a], [6, !a], [11, a], [14, !a]].forEach(function (lg) {
        var t = lg[1] ? 13 : 14;
        for (var dx = 0; dx < 2; dx++) {
          var x = lg[0] + dx;
          if (!g[t - 1][x]) g[t - 1][x] = C.f;
          g[t][x] = C.f; g[t + 1][x] = C.T;
        }
      });
    }
    var out = []; for (var y3 = 0; y3 < PH; y3++) out.push(new Array(PW).fill(null));
    for (var y4 = 0; y4 < PH; y4++) for (var x4 = 0; x4 < PW; x4++) {
      if (g[y4][x4]) { out[y4][x4] = g[y4][x4]; continue; }
      if ((y4 > 0 && g[y4 - 1][x4]) || (y4 < PH - 1 && g[y4 + 1][x4]) || (x4 > 0 && g[y4][x4 - 1]) || (x4 < PW - 1 && g[y4][x4 + 1])) out[y4][x4] = OUTLINE;
    }
    return out;
  }
  var HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
  var SPARK = ['..#..', '..#..', '##.##', '..#..', '..#..'];

  /* 같은 모습은 다시 칠하지 않게 작은 캔버스로 기억해 둔다 */
  var cache = {};
  function sprite(who, o) {
    var key = [who, o.pose, o.frame, o.blink ? 1 : 0, o.look || 0, o.holdSide || 0].join('|');
    if (cache[key]) return cache[key];
    var pet = who === 'pet';
    var g = pet ? paintPet(o) : paint(who, o), c = null, W = pet ? PW : GW, H = pet ? PH : GH;
    try {
      c = root.document.createElement('canvas');
      c.width = W; c.height = H;
      var x = c.getContext('2d');
      for (var yy = 0; yy < H; yy++) for (var xx = 0; xx < W; xx++) if (g[yy][xx]) { x.fillStyle = g[yy][xx]; x.fillRect(xx, yy, 1, 1); }
    } catch (e) { c = null; }
    cache[key] = c;
    return c;
  }

  function reducedMotion() {
    try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }

  /* ---------- 무대 ---------- */
  function mount(el, opts) {
    opts = opts || {};
    if (!el || !root.document) return null;
    var S = Math.max(1, Math.round(opts.scale || 2));       // 도트 한 칸 = S px
    var canvas = root.document.createElement('canvas');
    canvas.className = 'couple-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    el.appendChild(canvas);
    var ctx = canvas.getContext ? canvas.getContext('2d') : null;
    var still = reducedMotion();
    var me = opts.me || '모고도리';
    var cw = 0, ch = 0, dpr = 1;
    var QD = 1, Q = 1;   // v1.9.9: 고슴도치 한 칸(기기 화소 QD, css Q) — 사람 칸의 약 0.6, 기기 화소 정수라 흐리지 않음
    var chars = ['모고도리', '도리'].map(function (who, i) {
      return { who: who, x: 0, tx: 0, dir: i ? -1 : 1, pose: 'idle', frame: 0, ft: 0, wait: 0.5 + i, jump: 0, vy: 0, busy: 0, say: '', sayT: 0, blinkT: 2 + i * 1.3, blink: 0 };
    });
    // 고슴도치: 두 사람 중 한 명(owner)을 졸졸 따라다니고, 가끔 혼자 킁킁 돌아다닌다
    var pet = { x: 0, tx: 0, dir: 1, pose: 'idle', frame: 0, ft: 0, jump: 0, vy: 0, busy: 0, ball: 0, owner: 0, side: -1, followT: 6, roam: 0, say: '', sayT: 0, blinkT: 3, blink: 0 };
    var hearts = [], sparks = [];
    var state = { mode: 'wander', modeT: 6, meetX: 0, holdT: 0, alive: true, visible: true, raf: 0, last: 0, placed: false, cycles: 0 };

    function size() {
      dpr = Math.max(1, Math.min(3, root.devicePixelRatio || 1));
      QD = Math.max(1, Math.round(S * dpr * 0.6)); Q = QD / dpr;
      var r = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 120, height: 40 };
      cw = Math.max(60, Math.round(r.width || 120)); ch = Math.max(GH * S, Math.round(r.height || GH * S));
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
      canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
      if (!state.placed) {
        var w = GW * S;
        chars[0].x = cw * 0.3 - w / 2; chars[1].x = cw * 0.7 - w / 2;
        chars[0].tx = chars[0].x; chars[1].tx = chars[1].x;
        pet.x = pet.tx = cw * 0.5 - PW * Q / 2;
        state.placed = true;
      }
      clampAll();
    }
    function minX() { return 0; }
    function maxX() { return Math.max(0, cw - GW * S); }
    function petMax() { return Math.max(0, cw - PW * Q); }
    function clampAll() { pet.x = Math.min(petMax(), Math.max(0, pet.x)); pet.tx = Math.min(petMax(), Math.max(0, pet.tx)); chars.forEach(function (c) { c.x = Math.min(maxX(), Math.max(minX(), c.x)); c.tx = Math.min(maxX(), Math.max(minX(), c.tx)); }); }
    function rnd(a, b) { return a + Math.random() * (b - a); }
    function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
    function byWho(who) { return chars[who === '도리' ? 1 : 0]; }
    function say(c, text, t) { c.say = text; c.sayT = t || 1.8; }
    function heartAt(x, y, n, spread) {
      for (var i = 0; i < (n || 1); i++) hearts.push({ x: x + (spread ? rnd(-spread, spread) : 0), y: y, vy: -rnd(14, 26), life: rnd(1.2, 1.9), max: 1.9, sway: rnd(0, 6) });
    }

    /* 평소 움직임: 걷다가 쉬다가, 몇 번에 한 번은 가운데서 만나 손잡기 */
    function director(dt) {
      if (still) return;
      state.modeT -= dt;
      if (state.mode === 'wander') {
        chars.forEach(function (c) {
          if (c.busy > 0) return;
          if (Math.abs(c.tx - c.x) < 1) {
            c.wait -= dt;
            if (c.wait <= 0) { c.tx = rnd(minX(), maxX()); c.wait = rnd(1.2, 3.5); }
          }
        });
        if (state.modeT <= 0) {
          state.cycles++;
          if (state.cycles % 2 === 0 && chars.every(function (c) { return c.busy <= 0; })) {
            state.mode = 'meet';
            var w = GW * S, mid = cw / 2;
            state.meetX = mid;
            chars[0].tx = Math.max(minX(), mid - w + S);   // 손이 맞닿게 한 칸 겹침
            chars[1].tx = Math.min(maxX(), mid - S);
            state.modeT = 8;
          } else state.modeT = rnd(5, 9);
        }
      } else if (state.mode === 'meet') {
        var arrived = chars.every(function (c) { return Math.abs(c.tx - c.x) < 1; });
        if (arrived) { state.mode = 'hold'; state.holdT = 2.8; heartAt(state.meetX, ch - GH * S - 2, 1, 0); }
        else if (state.modeT <= 0) { state.mode = 'wander'; state.modeT = rnd(5, 9); }
      } else if (state.mode === 'hold') {
        state.holdT -= dt;
        if (state.holdT > 0.8 && Math.random() < dt * 0.9) heartAt(state.meetX, ch - GH * S - 4, 1, 6);
        if (state.holdT <= 0) {
          state.mode = 'wander'; state.modeT = rnd(6, 10);
          chars[0].tx = rnd(minX(), cw / 2 - GW * S); chars[1].tx = rnd(cw / 2, maxX());
          chars.forEach(function (c) { c.wait = rnd(0.5, 1.5); });
        }
      }
    }

    function update(dt) {
      director(dt);
      var speed = 16 * (S / 2) + 6; // px/s
      chars.forEach(function (c, i) {
        c.ft += dt;
        c.blinkT -= dt;
        if (c.blinkT <= 0) { c.blink = 0.12; c.blinkT = rnd(2.5, 5); }
        c.blink = Math.max(0, c.blink - dt);
        if (c.sayT > 0) { c.sayT -= dt; if (c.sayT <= 0) c.say = ''; }
        if (c.jump > 0 || c.vy) {
          c.vy += 420 * (S / 2) * dt; c.jump -= c.vy * dt;
          if (c.jump <= 0) { c.jump = 0; c.vy = 0; }
        }
        if (c.busy > 0) { c.busy -= dt; if (c.busy <= 0) c.react = ''; }
        var moving = false;
        if (!still && c.busy <= 0 && Math.abs(c.tx - c.x) >= 1) {
          var d = c.tx - c.x;
          c.dir = d > 0 ? 1 : -1;
          c.x += c.dir * Math.min(Math.abs(d), speed * dt);
          moving = true;
        }
        if (c.jump > 0) c.pose = 'jump';
        else if (c.react === 'cheer') c.pose = 'cheer';
        else if (c.react === 'wave') c.pose = 'wave';
        else if (state.mode === 'hold') { c.pose = 'hold'; c.holdSide = i === 0 ? 1 : -1; c.dir = i === 0 ? 1 : -1; }
        else if (moving) c.pose = 'walk';
        else c.pose = 'idle';
        c.frame = c.pose === 'walk' ? Math.floor(c.ft / 0.14) % 4 : (c.pose === 'wave' ? Math.floor(c.ft / 0.25) % 2 : 0);
      });
      updatePet(dt, speed);
      hearts.forEach(function (hh) { hh.life -= dt; hh.y += hh.vy * dt; hh.sway += dt * 3; });
      hearts = hearts.filter(function (hh) { return hh.life > 0; });
      sparks.forEach(function (sp) { sp.life -= dt; });
      sparks = sparks.filter(function (sp) { return sp.life > 0; });
    }

    function updatePet(dt, speed) {
      var p = pet;
      p.ft += dt;
      p.blinkT -= dt; if (p.blinkT <= 0) { p.blink = 0.12; p.blinkT = rnd(3, 6); } p.blink = Math.max(0, p.blink - dt);
      if (p.sayT > 0) { p.sayT -= dt; if (p.sayT <= 0) p.say = ''; }
      if (p.jump > 0 || p.vy) { p.vy += 420 * (S / 2) * dt; p.jump -= p.vy * dt; if (p.jump <= 0) { p.jump = 0; p.vy = 0; } }
      if (p.busy > 0) p.busy -= dt;
      if (p.ball > 0) p.ball -= dt;
      if (!still) {
        if (state.mode === 'hold') {
          // 손잡은 두 사람 발치 가운데로 와서 좋아한다
          p.tx = Math.min(petMax(), Math.max(0, state.meetX - PW * Q / 2));
        } else if (p.roam > 0) {
          p.roam -= dt;
        } else {
          p.followT -= dt;
          if (p.followT <= 0) {
            p.followT = rnd(6, 11);
            if (Math.random() < 0.3) { p.roam = rnd(2.5, 4); p.tx = rnd(0, petMax()); }   // 혼자 킁킁 산책
            else { p.owner = Math.random() < 0.5 ? 0 : 1; p.side = Math.random() < 0.5 ? -1 : 1; }
          }
          if (p.roam <= 0) {
            var o = chars[p.owner];
            var want = o.x + GW * S / 2 + p.side * GW * S * 0.55 - PW * Q / 2;
            want = Math.min(petMax(), Math.max(0, want));
            if (Math.abs(want - p.x) > 5 * S || Math.abs(p.tx - p.x) >= 1) p.tx = want; // 조금 떨어지면 그제야 따라감
          }
        }
      }
      var moving = false;
      if (!still && p.busy <= 0 && p.ball <= 0 && Math.abs(p.tx - p.x) >= 1) {
        var d = p.tx - p.x; p.dir = d > 0 ? 1 : -1;
        p.x += p.dir * Math.min(Math.abs(d), (speed + 4 * S) * dt);   // 사람보다 살짝 빠른 총총걸음
        moving = true;
      } else if (!moving && state.mode === 'hold') {
        p.dir = (chars[0].x + chars[1].x) / 2 + GW * S / 2 > p.x + PW * Q / 2 ? 1 : -1;
      } else if (!moving && p.roam <= 0) {
        var oc = chars[p.owner].x + GW * S / 2, pc = p.x + PW * Q / 2;
        if (Math.abs(oc - pc) > S) p.dir = oc > pc ? 1 : -1;      // 서 있으면 주인 쪽을 본다
      }
      if (p.ball > 0) p.pose = 'ball';
      else if (state.mode === 'hold' && !moving) p.pose = 'happy';
      else if (moving) p.pose = 'walk';
      else p.pose = p.busy > 0 ? 'happy' : 'idle';
      p.frame = p.pose === 'walk' ? Math.floor(p.ft / 0.11) % 2 : (p.pose === 'idle' ? (Math.floor(p.ft / 0.35) % 6 < 2 ? 1 : 0) : 0);
    }
    function petReact(kind) {
      var top = ch - PH * Q;
      if (kind === 'tap') {
        p_hop(10 * S); pet.ball = 0.9; pet.busy = 0.3; say(pet, pick(PET_LINES), 1.4);
        heartAt(pet.x + PW * Q / 2, top - 2, 1, 0);
      } else { p_hop(6 * S); pet.busy = 0.8; }
    }
    function p_hop(h) { if (pet.jump <= 0) { pet.vy = -Math.sqrt(2 * 420 * (S / 2) * h); pet.jump = 0.01; } }

    /* 상대가 있는 쪽: -1 왼쪽 / 1 오른쪽 / 0 바로 옆(겹칠 만큼 가까우면 앞을 봄) */
    function lookAt(c) {
      var o = chars[0] === c ? chars[1] : chars[0];
      var d = o.x - c.x;
      return Math.abs(d) < S ? 0 : (d > 0 ? 1 : -1);
    }
    function drawPix(pattern, x, y, color, s) {
      ctx.fillStyle = color;
      for (var j = 0; j < pattern.length; j++) for (var i = 0; i < pattern[j].length; i++) if (pattern[j][i] === '#') ctx.fillRect(Math.round(x + i * s), Math.round(y + j * s), s, s);
    }
    function draw() {
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, cw, ch);
      var baseY = ch - GH * S;
      // 그림자
      chars.forEach(function (c) {
        ctx.fillStyle = 'rgba(60, 30, 50, ' + (c.jump > 0 ? 0.08 : 0.14) + ')';
        ctx.fillRect(Math.round(c.x + 4 * S), ch - S, 8 * S, S);
      });
      ctx.fillStyle = 'rgba(60, 30, 50, ' + (pet.jump > 0 ? 0.08 : 0.14) + ')';
      ctx.fillRect(Math.round(pet.x + 4 * Q), ch - S, 16 * Q, S);
      // 손잡기 때 오른쪽 사람(도리)이 위에 오게: x 순서로 그림
      chars.slice().sort(function (a, b) { return a.x - b.x; }).forEach(function (c) {
        // v1.9.8: 걸을 때도 서 있을 때도 늘 상대 쪽을 본다(예전엔 왼쪽으로 걸을 때 그림을 뒤집어 눈이 도로 오른쪽을 봤다)
        var sp = sprite(c.who, { pose: c.pose, frame: c.frame, blink: c.blink > 0 && c.pose !== 'jump', look: lookAt(c), holdSide: c.holdSide });
        if (!sp) return;
        var x = Math.round(c.x), y = Math.round(baseY - c.jump);
        ctx.drawImage(sp, x, y, GW * S, GH * S);
      });
      // 고슴도치는 두 사람 앞(발치)에. 옆모습이라 왼쪽으로 갈 땐 뒤집는다.
      var ps = sprite('pet', { pose: pet.pose, frame: pet.frame, blink: pet.blink > 0 });
      if (ps) {
        // 기기 화소 좌표로 그려 칸마다 정확히 QD 화소(맨 아래 빈 줄 한 칸은 그림자와 겹치게)
        var px0 = Math.round(pet.x * dpr), py0 = Math.round((ch - pet.jump) * dpr) - (PH - 1) * QD;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (pet.dir < 0) { ctx.translate(px0 + PW * QD, py0); ctx.scale(-1, 1); ctx.drawImage(ps, 0, 0, PW * QD, PH * QD); }
        else ctx.drawImage(ps, px0, py0, PW * QD, PH * QD);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      hearts.forEach(function (hh) {
        ctx.globalAlpha = Math.min(1, hh.life / 0.5);
        var s = Math.max(1, Math.round(S * 0.75));
        drawPix(HEART, hh.x - 3.5 * s + Math.sin(hh.sway) * 2, hh.y, '#ff4d7d', s);
      });
      sparks.forEach(function (sp) {
        ctx.globalAlpha = Math.min(1, sp.life / 0.3);
        var s = Math.max(1, Math.round(S * 0.6));
        drawPix(SPARK, sp.x - 2.5 * s, sp.y - 2.5 * s, sp.color, s);
      });
      ctx.globalAlpha = 1;
      // 말풍선
      chars.concat([pet]).forEach(function (c) {
        if (!c.say) return;
        var isPet = c === pet;
        var fs = Math.max(10, Math.round(5 * S + 1));
        ctx.font = '700 ' + fs + 'px ui-rounded, "Apple SD Gothic Neo", system-ui, sans-serif';
        var tw = ctx.measureText(c.say).width, bw = tw + 12, bh = fs + 8;
        var bx = Math.min(cw - bw - 1, Math.max(1, c.x + (isPet ? PW : GW) * S / 2 - bw / 2));
        var by = Math.max(1, (isPet ? ch - PH * Q : baseY) - c.jump - bh - 2);
        ctx.fillStyle = 'rgba(255,255,255,.96)';
        ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1;
        if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(bx + 0.5, by + 0.5, bw, bh, 6); ctx.fill(); ctx.stroke(); }
        else { ctx.fillRect(bx, by, bw, bh); ctx.strokeRect(bx + 0.5, by + 0.5, bw, bh); }
        ctx.fillStyle = '#3b2632'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(c.say, bx + bw / 2, by + bh / 2 + 0.5);
      });
    }

    function loop(now) {
      if (!state.alive) return;
      state.raf = 0;
      if (!state.visible) return;
      var dt = state.last ? Math.min(0.1, (now - state.last) / 1000) : 0;
      state.last = now;
      update(dt);
      draw();
      state.raf = root.requestAnimationFrame(loop);
    }
    function run() {
      if (!state.alive || state.raf || !root.requestAnimationFrame) return;
      state.last = 0;
      state.raf = root.requestAnimationFrame(loop);
    }
    function pause() { if (state.raf && root.cancelAnimationFrame) root.cancelAnimationFrame(state.raf); state.raf = 0; }

    var io = null;
    if (root.IntersectionObserver) {
      io = new root.IntersectionObserver(function (es) { es.forEach(function (e) { state.visible = e.isIntersecting && !root.document.hidden; if (state.visible) run(); else pause(); }); });
      io.observe(el);
    }
    function onVis() { state.visible = !root.document.hidden; if (state.visible) run(); else pause(); }
    root.document.addEventListener('visibilitychange', onVis);
    var ro = null;
    if (root.ResizeObserver) { ro = new root.ResizeObserver(function () { size(); draw(); }); ro.observe(el); }

    /* 누르기: 맞은 캐릭터가 폴짝 + 하트 + 한마디 */
    function hit(ev) {
      var r = canvas.getBoundingClientRect();
      var x = ev.clientX - r.left, y = ev.clientY - r.top;
      var pc = pet.x + PW * Q / 2;
      if (Math.abs(pc - x) < PW * Q * 0.6 && y > ch - PH * Q * 1.5) {
        if (ev.cancelable) ev.preventDefault();
        api.react('tap', 'pet');
        return;
      }
      var c = null, best = 1e9;
      chars.forEach(function (k) {
        var cx = k.x + GW * S / 2, d = Math.abs(cx - x);
        if (d < GW * S * 0.75 && d < best) { best = d; c = k; }
      });
      void y;
      if (!c) return;
      if (ev.cancelable) ev.preventDefault();
      api.react('tap', c.who);
    }
    canvas.addEventListener('pointerdown', hit);

    function hop(c, h) { if (c.jump <= 0) { c.vy = -Math.sqrt(2 * 420 * (S / 2) * (h || 7 * S)); c.jump = 0.01; } }
    var api = {
      react: function (kind, who) {
        if (who === 'pet') { petReact(kind); draw(); run(); return true; }
        if (kind === 'done' || kind === 'ann') petReact(kind);   // 기쁜 일엔 고슴도치도 폴짝
        var c = byWho(who || me), other = byWho(c.who === '도리' ? '모고도리' : '도리');
        var top = ch - GH * S;
        if (kind === 'done') {
          hop(c); c.busy = 0.8; say(c, pick(LINES_DONE), 1.6);
          for (var i = 0; i < 3; i++) sparks.push({ x: c.x + GW * S / 2 + rnd(-GW * S * 0.6, GW * S * 0.6), y: top + rnd(0, GH * S * 0.5), life: 0.6 + i * 0.15, color: i % 2 ? '#ffd166' : '#ffffff' });
        } else if (kind === 'chat') {
          c.react = 'wave'; c.busy = 1.6; c.ft = 0; say(c, pick(LINES_CHAT), 1.8);
        } else if (kind === 'ann') {
          [c, other].forEach(function (k) { k.react = 'cheer'; k.busy = 3.2; hop(k, 5 * S); });
          heartAt(cw / 2, top - 2, 7, cw * 0.35);
          say(byWho('도리'), '축하해! 🎉', 2.4);
        } else {
          hop(c); c.busy = 0.6; heartAt(c.x + GW * S / 2, top - 2, 1, 0);
          say(c, pick(LINES), 1.6);
        }
        draw();
        run();
        return true;
      },
      setMe: function (v) { me = v || me; },
      state: function () { return { mode: state.mode, chars: chars.map(function (c) { return { who: c.who, x: Math.round(c.x), look: lookAt(c), pose: c.pose, say: c.say, jump: Math.round(c.jump) }; }), pet: { x: Math.round(pet.x), dir: pet.dir, pose: pet.pose, owner: chars[pet.owner].who, jump: Math.round(pet.jump), say: pet.say }, hearts: hearts.length, running: !!state.raf, still: still }; },
      step: function (sec) { var n = Math.ceil(sec / 0.05); for (var i = 0; i < n; i++) update(0.05); draw(); }, // 점검용
      meet: function () { state.mode = 'wander'; state.modeT = 0; state.cycles = 1; chars.forEach(function (c) { c.busy = 0; }); }, // 점검용: 다음 차례에 만나기
      destroy: function () {
        state.alive = false; pause();
        if (io) io.disconnect(); if (ro) ro.disconnect();
        root.document.removeEventListener('visibilitychange', onVis);
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      },
      el: el
    };
    size();
    draw();
    run();
    return api;
  }

  root.DoryCouple = { mount: mount, paint: paint, paintPet: paintPet, GW: GW, GH: GH };
})(typeof window !== 'undefined' ? window : globalThis);

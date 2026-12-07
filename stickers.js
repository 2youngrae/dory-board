/* 도리 보드 — 고슴도치 이모티콘 (v1.9.29)
   그림 한 장(stickers-hog1.webp, 약 200KB · 앱과 함께 받아 두고 서비스 워커가 보관)에 42종이 조각으로 들어 있다.
   각 이모티콘은 '몸' 조각 하나와 '장식' 조각(글자·하트·반짝이·빗방울…)으로 나뉘어 따로 움직인다.
   채팅에는 이모티콘 이름(예: 'h.love')만 저장한다 — 서버 전송량은 그대로.
     id = 'h.<이름>'
   쓰는 법:
     DoryStickers.list()                 → [{ id, who, name, text }]
     DoryStickers.draw(ctx, id, t)       → 160×160 판에 t초 때 모습을 그린다(ctx는 이미 배율을 맞춘 상태) · 그림을 아직 못 받았으면 false
     DoryStickers.mount(canvas, id, opt) → 움직이는 그림(화면에 보일 때만 돈다) · 돌려준 객체.destroy()
     DoryStickers.load() / ready()       → 그림 받기 시작 / 받았는지
   예전 도트 이모티콘 중 '데굴데굴'(p.roll)만 남겼다 — couple.js의 공처럼 말린 고슴도치를 코드로 그린다(그림 파일 없음).
*/
(function (root) {
  'use strict';
  var S = 160;
  var ATLAS = 'stickers-hog1.webp'; // 그림이 바뀌면 파일 이름(hog2…)을 바꾸고 sw.js PRECACHE도 같이 바꾼다
  var TAU = Math.PI * 2, sin = Math.sin, abs = Math.abs;
  function fr(x) { return x - Math.floor(x); }

  /* 몸 움직임 — 발바닥(아래 가운데)을 기준으로 { dx, dy, rot, sx, sy } */
  var BODY = {
    wave: function (t) { return { rot: 0.07 * sin(TAU * t * 1.2) }; },
    peek: function (t) { var p = Math.max(0, sin(TAU * t * 0.6)); return { dy: -4 * p, sy: 1 + 0.03 * p }; },
    jelly: function (t) { var s = sin(TAU * t * 1.3); return { sx: 1 + 0.045 * s, sy: 1 - 0.045 * s }; },
    bounce: function (t) { var u = fr(t * 1.4), p = sin(Math.PI * u), sq = u < 0.12 ? (0.12 - u) / 0.12 : (u > 0.9 ? (u - 0.9) / 0.1 : 0); return { dy: -12 * p, sx: 1 + 0.08 * sq, sy: 1 - 0.08 * sq + 0.03 * p }; },
    wiggle: function (t) { return { rot: 0.06 * sin(TAU * t * 1.6), sy: 1 + 0.02 * sin(TAU * t * 3.2) }; },
    sigh: function (t) { var p = 0.5 + 0.5 * sin(TAU * t * 0.45); return { sx: 1 + 0.03 * p, sy: 1 - 0.05 * p }; },
    run: function (t) { var u = TAU * t * 5; return { dx: 1.5 * sin(u), dy: -3 * abs(sin(u)), rot: -0.04 + 0.03 * sin(u) }; },
    peekx: function (t) { var p = 0.5 + 0.5 * sin(TAU * t * 0.5); return { rot: 0.05 * (p - 0.5), dx: 3 * (p - 0.5) }; },
    shake: function (t) { return { dx: 2.2 * sin(TAU * t * 9), sy: 1 + 0.02 * sin(TAU * t * 4.5) }; },
    sob: function (t) { var u = TAU * t * 2.2; return { sy: 1 + 0.035 * abs(sin(u)), dx: 0.8 * sin(u * 4) }; },
    breathe: function (t) { var s = sin(TAU * t * 0.55); return { sx: 1 + 0.025 * s, sy: 1 + 0.02 * s }; },
    tilt: function (t) { return { rot: 0.13 * sin(TAU * t * 0.45) }; },
    roll: function (t) { return { rot: 0.05 * sin(TAU * t * 0.8), dx: 4 * sin(TAU * t * 0.8) }; },
    sway2: function (t) { return { rot: 0.05 * sin(TAU * t * 0.9) }; },
    boxpop: function (t) { var u = fr(t * 0.7), p = u < 0.3 ? sin(Math.PI * u / 0.3) : 0; return { dy: -7 * p, sy: 1 + 0.05 * p }; },
    cheer: function (t) { var u = TAU * t * 2.2; return { dy: -5 * abs(sin(u)), rot: 0.06 * sin(u) }; },
    giggle: function (t) { var u = TAU * t * 4; return { sy: 1 + 0.02 * abs(sin(u)), rot: 0.02 * sin(u) }; },
    chew: function (t) { var u = TAU * t * 2.6; return { sx: 1 + 0.03 * sin(u), sy: 1 - 0.03 * sin(u) }; },
    toast: function (t) { var u = fr(t * 0.9), p = u < 0.25 ? sin(Math.PI * u / 0.25) : 0; return { rot: 0.1 * p, dy: -2 * p }; },
    sleepy: function (t) { var s = sin(TAU * t * 0.4); return { sx: 1 + 0.03 * s, sy: 1 + 0.025 * s, rot: 0.02 * s }; },
    dash: function (t) { var u = TAU * t * 6; return { dx: 2 * sin(u), dy: -1.5 * abs(sin(u)), rot: -0.03 }; },
    sway: function (t) { return { rot: 0.07 * sin(TAU * t * 0.8) }; },
    tremble: function (t) { return { dx: sin(TAU * t * 13), sy: 1 - 0.015 * abs(sin(TAU * t * 2)) }; },
    gasp: function (t) { var u = fr(t * 0.6), p = u < 0.18 ? sin(Math.PI * u / 0.18) : 0; return { dy: -9 * p, sx: 1 - 0.04 * p, sy: 1 + 0.06 * p, dx: u > 0.18 ? 0.6 * sin(TAU * t * 12) : 0 }; },
    gloom: function (t) { var p = 0.5 + 0.5 * sin(TAU * t * 0.35); return { sx: 1 + 0.03 * p, sy: 1 - 0.06 * p }; },
    belly: function (t) { var s = sin(TAU * t * 0.7); return { sx: 1 + 0.04 * s, sy: 1 + 0.015 * s }; },
    fume: function (t) { return { dx: 1.6 * sin(TAU * t * 10), sy: 1 + 0.03 * abs(sin(TAU * t * 2.5)) }; }
  };
  /* 장식 움직임 — 조각 가운데를 기준으로 { dx, dy, rot, s, a } · ph: 조각마다 어긋나게 */
  var DECO = {
    float: function (t, ph) { var u = fr(t * 0.55 + ph); return { dy: 3 - 10 * u, a: Math.min(1, sin(Math.PI * u) * 1.6), s: 0.85 + 0.25 * u }; },
    pop: function (t, ph) { var u = fr(t * 0.8 + ph * 0.3), p = u < 0.25 ? sin(Math.PI * u / 0.25) : 0; return { s: 1 + 0.18 * p, rot: 0.08 * p }; },
    twinkle: function (t, ph) { var p = 0.5 + 0.5 * sin(TAU * (t * 1.4 + ph)); return { s: 0.7 + 0.4 * p, a: 0.45 + 0.55 * p }; },
    bob: function (t, ph) { return { dy: 2.5 * sin(TAU * (t * 0.8 + ph)) }; },
    rain: function (t, ph) { var u = fr(t * 1.1 + ph); return { dy: 14 * u - 7, a: Math.min(1, sin(Math.PI * u) * 2) }; },
    spin: function (t) { return { rot: TAU * t * 0.6 }; },
    flicker: function (t, ph) { var p = 0.5 + 0.5 * sin(TAU * (t * 4 + ph)); return { s: 0.9 + 0.15 * p, a: 0.6 + 0.4 * p, dx: -2 * p }; },
    swing: function (t, ph) { var u = TAU * (t * 0.7 + ph); return { rot: 0.18 * sin(u), dy: 1.5 * sin(u) }; }
  };

  /* [이름, 글, 몸 움직임, 장식 움직임, 칸 너비, 칸 높이, 조각들[[그림 x, 그림 y, 너비, 높이, 칸 x, 칸 y]…]] — 첫 조각이 몸 */
  var DEF = [
    ['hi', '안녕!', 'wave', 'twinkle', 145, 153, [[259,371,115,102,26,48],[342,661,76,36,29,3],[231,661,24,42,3,53],[183,723,16,26,126,35]]],
    ['huh', '?!', 'peek', 'pop', 163, 159, [[438,263,157,105,3,51],[303,661,37,38,107,3]]],
    ['hug', '꼭 안기', 'jelly', 'float', 126, 129, [[625,0,119,123,3,3]]],
    ['best', '최고야!', 'bounce', 'twinkle', 165, 156, [[527,371,137,100,25,53],[0,661,116,60,22,3],[219,723,25,25,4,51],[246,723,23,25,138,47],[507,723,16,21,3,82]]],
    ['flutter', '두근', 'wiggle', 'float', 131, 147, [[0,0,125,141,3,3]]],
    ['sigh', '하아…', 'sigh', 'float', 162, 112, [[605,576,156,72,3,37],[271,723,78,25,38,3]]],
    ['run', '달려!', 'run', 'flicker', 184, 129, [[145,143,161,115,3,11],[764,723,17,15,158,3],[847,723,17,9,164,21]]],
    ['love', '사랑해', 'jelly', 'float', 157, 116, [[719,263,130,104,12,9],[351,723,29,25,125,3],[525,723,23,21,3,11]]],
    ['peek', '빼꼼…?', 'peekx', 'pop', 131, 141, [[127,0,93,135,3,3],[616,661,17,31,111,5],[803,723,24,10,89,29]]],
    ['angry', '부글부글', 'shake', 'pop', 166, 125, [[599,143,137,112,3,10],[706,661,32,30,131,3]]],
    ['cry', '엉엉', 'sob', 'pop', 143, 112, [[0,263,137,106,3,3]]],
    ['night', '잘 자~', 'breathe', 'swing', 156, 135, [[127,476,150,95,3,37],[740,661,77,30,36,4],[900,661,30,29,122,3]]],
    ['sip', '쪼옥', 'wiggle', 'float', 152, 127, [[139,263,128,106,3,18],[126,723,23,27,126,3]]],
    ['what', '갸웃?', 'tilt', 'pop', 123, 139, [[799,371,114,98,3,38],[420,661,27,36,93,3]]],
    ['lazy', '뒹굴', 'roll', 'float', 173, 89, [[0,576,167,83,3,3]]],
    ['together', '둘이', 'sway2', 'float', 172, 119, [[431,143,166,113,3,3],[550,723,26,21,101,8]]],
    ['box', '뽁!', 'boxpop', 'pop', 147, 131, [[279,476,141,94,3,34],[151,723,30,27,97,3]]],
    ['rain', '비 와', 'breathe', 'rain', 167, 138, [[222,0,141,132,23,3],[578,723,7,20,26,27],[587,723,8,20,54,15],[616,723,7,19,19,50],[625,723,7,19,3,82],[634,723,7,19,152,78]]],
    ['cheer', '응원해!', 'cheer', 'pop', 155, 107, [[376,371,149,101,3,3]]],
    ['shine', '반짝', 'jelly', 'twinkle', 153, 129, [[661,476,121,93,11,33],[720,723,10,18,67,3],[86,723,38,28,16,5],[732,723,11,18,91,5],[819,661,32,30,111,13],[783,723,18,12,3,36],[829,723,16,10,134,49]]],
    ['yay', '신나!', 'bounce', 'twinkle', 139, 125, [[0,371,122,103,6,19],[932,661,34,29,102,3],[643,723,16,19,3,24]]],
    ['fun', '재밌다!', 'giggle', 'bob', 128, 128, [[169,576,122,82,3,43],[0,723,84,29,25,3]]],
    ['yum', '냠냠', 'chew', 'float', 136, 126, [[422,476,118,94,3,29],[438,723,30,24,86,3],[661,723,21,19,112,29]]],
    ['cheers', '짠!', 'toast', 'pop', 141, 121, [[666,371,131,99,3,19],[635,661,43,31,95,3]]],
    ['hmm', '음…', 'breathe', 'bob', 133, 135, [[365,0,127,129,3,3]]],
    ['sleepy', '졸려…', 'sleepy', 'float', 156, 127, [[458,576,145,81,3,43],[118,661,111,45,42,3]]],
    ['flop', '엎드려', 'breathe', 'bob', 169, 88, [[293,576,163,82,3,3]]],
    ['dash', '슝!', 'dash', 'flicker', 173, 112, [[269,263,167,106,3,3]]],
    ['rest', '쉬는 중', 'breathe', 'float', 147, 125, [[746,0,141,119,3,3]]],
    ['hum', '흥얼', 'sway', 'float', 139, 123, [[784,476,133,93,3,27],[382,723,25,25,108,3]]],
    ['sweat', '식은땀', 'tremble', 'rain', 142, 111, [[597,263,120,105,19,3],[201,723,16,26,11,6],[684,723,12,19,3,33]]],
    ['like', '좋아', 'jelly', 'pop', 139, 121, [[868,143,133,108,3,10],[409,723,27,25,106,3]]],
    ['gasp', '헉!', 'gasp', 'pop', 131, 126, [[0,476,125,98,3,25],[501,661,36,32,27,3]]],
    ['gloom', '우울', 'gloom', 'rain', 146, 110, [[851,263,140,104,3,3],[486,723,19,22,17,17]]],
    ['flower', '꽃 줄게', 'sway', 'bob', 134, 116, [[738,143,128,110,3,3]]],
    ['full', '배불러~', 'belly', 'float', 135, 125, [[889,0,120,119,3,3],[698,723,20,19,112,11]]],
    ['again', '또야?', 'breathe', 'twinkle', 162, 151, [[124,371,133,103,3,45],[539,661,75,32,70,3],[680,661,24,31,135,52],[470,723,14,23,14,52]]],
    ['blank', '멍…', 'breathe', 'spin', 168, 121, [[763,576,162,66,3,52],[257,661,44,41,83,3]]],
    ['star', '별 받아', 'bounce', 'twinkle', 153, 121, [[308,143,121,115,29,3],[597,723,17,20,13,9],[745,723,17,18,3,42]]],
    ['poke', '쿡', 'peekx', 'pop', 135, 131, [[494,0,129,125,3,3],[475,661,24,35,30,5]]],
    ['mad', '화났어', 'fume', 'flicker', 149, 124, [[0,143,143,118,3,3]]],
    ['eh', '응?', 'tilt', 'pop', 152, 132, [[542,476,117,94,3,35],[449,661,24,36,125,38],[853,661,45,30,88,3]]]
  ];
  /* ---------- 예전 도트 고슴도치 '데굴데굴'(v1.9.25 그대로) ---------- */
  var PQ = 5, PPY = S - 17 * PQ - 8;
  function grid(ctx, g, x0, y0, q, flip) {
    var h = g.length, w = g[0].length;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var c = g[y][x];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(Math.round(x0 + (flip ? w - 1 - x : x) * q), Math.round(y0 + y * q), q, q);
    }
  }
  function label(ctx, str, y, size, color) {
    var K = S / 144;
    ctx.save();
    ctx.font = '900 ' + Math.round(size * K) + 'px "Jua", "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.lineWidth = 6; ctx.strokeStyle = '#ffffff';
    var yy = Math.round(y * K);
    ctx.strokeText(str, S / 2, yy);
    ctx.fillStyle = color;
    ctx.fillText(str, S / 2, yy);
    ctx.restore();
  }
  var CODE = [
    { id: 'p.roll', name: 'roll', text: '데굴데굴', fn: function (ctx, t) {
      var k = (t * 0.5) % 2, x = k < 1 ? k : 2 - k;
      grid(ctx, root.DoryCouple.paintPet({ pose: 'ball', frame: Math.floor(t * 10) % 8 }), 2 + x * (S - 18 * PQ), PPY - 10, PQ, k >= 1);
      label(ctx, '데굴데굴', 16, 21, '#8d5c3c');
    } }
  ];

  var BY_ID = {}, LIST = [];
  DEF.forEach(function (d) {
    var body = d[6][0];
    var it = { id: 'h.' + d[0], who: '고슴도치', name: d[0], text: d[1], body: BODY[d[2]], deco: DECO[d[3]], w: d[4], h: d[5] };
    it.parts = d[6].map(function (p, k) {
      // 몸보다 위에 있는 넓은 조각은 글자 → 살짝 둥실거리기만
      return { p: p, body: k === 0, ph: k * 0.37, text: k > 0 && p[2] >= 28 && p[5] + p[3] < body[5] + 14 };
    });
    BY_ID[it.id] = it; LIST.push(it);
  });
  CODE.forEach(function (c) { var it = { id: c.id, who: '고슴도치', name: c.name, text: c.text, fn: c.fn }; BY_ID[it.id] = it; LIST.push(it); });

  var img = null, ready = false, waiters = [];
  function load() {
    if (img || typeof root.Image !== 'function') return;
    img = new root.Image();
    img.decoding = 'async';
    img.onload = function () { ready = true; var w = waiters; waiters = []; w.forEach(function (fn) { try { fn(); } catch (e) { /* 무시 */ } }); };
    img.onerror = function () { img = null; }; // 다음 그리기 때 다시 받아 본다
    img.src = ATLAS;
  }
  function piece(ctx, p, f, k) {
    ctx.save();
    if (f.a != null) ctx.globalAlpha = Math.max(0, Math.min(1, f.a));
    ctx.translate(p[4] + p[2] / 2 + (f.dx || 0), p[5] + p[3] / 2 + (f.dy || 0));
    if (f.rot) ctx.rotate(f.rot);
    var s = f.s || 1;
    ctx.scale(s, s);
    ctx.drawImage(img, p[0], p[1], p[2], p[3], -p[2] / 2, -p[3] / 2, p[2], p[3]);
    ctx.restore();
  }
  function draw(ctx, id, t) {
    var it = BY_ID[id];
    if (!it) return false;
    ctx.clearRect(0, 0, S, S);
    if (it.fn) {
      if (!root.DoryCouple) return false;
      ctx.imageSmoothingEnabled = false;
      it.fn(ctx, Math.max(0, Number(t) || 0));
      return true;
    }
    if (!ready) { load(); return false; }
    t = Math.max(0, Number(t) || 0);
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    var k = Math.min(S / (it.w + 16), S / (it.h + 20));
    ctx.save();
    ctx.translate((S - it.w * k) / 2, S - 6 - it.h * k);
    ctx.scale(k, k);
    it.parts.forEach(function (q) {
      var p = q.p;
      if (q.body) {
        var f = it.body(t) || {};
        ctx.save();
        ctx.translate(p[4] + p[2] / 2 + (f.dx || 0), p[5] + p[3] + (f.dy || 0));
        if (f.rot) ctx.rotate(f.rot);
        ctx.scale(f.sx || 1, f.sy || 1);
        ctx.drawImage(img, p[0], p[1], p[2], p[3], -p[2] / 2, -p[3], p[2], p[3]);
        ctx.restore();
      } else piece(ctx, p, q.text ? DECO.bob(t, q.ph) : it.deco(t, q.ph));
    });
    ctx.restore();
    return true;
  }
  /* 움직이는 그림 붙이기 — 화면에 보일 때만 돌고(IntersectionObserver), 동작 줄이기 설정이면 첫 장면만.
     초당 30장까지만 그리고, 캔버스가 화면(DOM)에서 빠지면 스스로 멈춘다. 그림을 아직 못 받았으면 받는 대로 그린다. */
  var FPS = 30;
  function canDraw(id) { var it = BY_ID[id]; return !!it && (it.fn ? !!root.DoryCouple : ready); }
  function mount(canvas, id, opt) {
    opt = opt || {};
    var dpr = Math.min(3, root.devicePixelRatio || 1);
    canvas.width = Math.round(S * dpr); canvas.height = Math.round(S * dpr);
    var ctx = canvas.getContext('2d');
    var still = !!opt.still || !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var raf = 0, t0 = 0, seen = true, io = null, dead = false, last = -1, was = false;
    var t1 = opt.t == null ? 0.3 : opt.t;
    function paint(t) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return draw(ctx, id, t); }
    function destroy() { dead = true; if (raf) root.cancelAnimationFrame(raf); raf = 0; if (io) io.disconnect(); io = null; }
    function loop(now) {
      raf = 0;
      if (dead || !seen) return;
      if (canvas.isConnected === false) { if (was) { destroy(); return; } } else was = true;
      if (!t0) t0 = now;
      var f = Math.floor((now - t0) / 1000 * FPS);
      var can = canDraw(id);
      if (f !== last && can) { last = f; paint(t1 + f / FPS); }
      if (can) raf = root.requestAnimationFrame(loop);
    }
    function go() { if (!dead && !raf && seen && !still && root.requestAnimationFrame) raf = root.requestAnimationFrame(loop); }
    if (!paint(t1)) waiters.push(function () { if (!dead) { paint(t1); go(); } });
    if (!still && root.requestAnimationFrame) {
      if (root.IntersectionObserver) {
        io = new root.IntersectionObserver(function (en) {
          if (canvas.isConnected) was = true;
          else if (was) { destroy(); return; }
          seen = en.some(function (e) { return e.isIntersecting; });
          if (seen && canDraw(id)) go();
        });
        io.observe(canvas);
      } else if (canDraw(id)) go();
    }
    return { destroy: destroy };
  }
  function info(id) { var it = BY_ID[id]; return it ? { id: it.id, who: it.who, name: it.name, text: it.text } : null; }
  function list() { return LIST.map(function (it) { return info(it.id); }); }

  root.DoryStickers = { S: S, list: list, info: info, draw: draw, mount: mount, load: load, ready: function () { return ready; }, has: function (id) { return !!BY_ID[id]; } };
})(typeof window !== 'undefined' ? window : this);

/* 도리 보드 — 우리 둘 이모티콘 (v1.9.25)
   couple.js의 도트 캐릭터(모고도리·도리·고슴도치)에 표정·소품·글을 덧그려 움직이는 이모티콘을 만든다.
   그림 파일이 없다 — 채팅에는 이모티콘 이름(예: 'd.love')만 저장하고, 화면에서 코드로 그린다(전송량·저장 공간 0).
     id = '<누구>.<이름>'  누구: m 모고도리 · d 도리 · b 둘 다 · p 고슴도치
   쓰는 법:
     DoryStickers.list()                 → [{ id, who, name, text }]
     DoryStickers.draw(ctx, id, t)       → 160×160 판에 t초 때 모습을 그린다(ctx는 이미 배율을 맞춘 상태)
     DoryStickers.mount(canvas, id, opt) → 움직이는 그림(화면에 보일 때만 돈다) · 돌려준 객체.destroy()
*/
(function (root) {
  'use strict';
  var S = 160;          // 이모티콘 한 장(논리 px)
  var Q = 4;            // 도트 한 칸 = 4px
  var K = S / 144;      // 소품 자리는 144 판 기준으로 적고 이만큼 늘린다
  var OUT = '#3b2632';
  var FONT = '"Jua", "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
  var WHO = { m: '모고도리', d: '도리' };

  /* ---------- 도트 소품(글자 그림) ---------- */
  var ART = {
    heart: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'],
    bigHeart: ['..###...###..', '.#####.#####.', '#############', '#############', '#############', '.###########.', '..#########..', '...#######...', '....#####....', '.....###.....', '......#......'],
    spark: ['..#..', '..#..', '##.##', '..#..', '..#..'],
    drop: ['.#.', '.#.', '###', '###', '.#.'],
    tear: ['#', '#', '#'],
    anger: ['.#...#.', '##...##', '.......', '.......', '##...##', '.#...#.'],
    q: ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
    z: ['####', '..#.', '.#..', '####'],
    bowl: ['...w.w...', '..w.w.w..', '.wwwwwww.', 'bbbbbbbbb', 'bBbbbbbBb', '.bbbbbbb.', '..bbbbb..'],
    thumb: ['..##...', '..##...', '..##...', '.######', '#######', '######.', '#######', '.#####.'],
    note: ['..###', '..#.#', '..#..', '###..', '###..'],
    ok: ['.###..#...#', '#...#.#..#.', '#...#.#.#..', '#...#.##...', '#...#.#.#..', '#...#.#..#.', '.###..#...#'],
    flower: ['.#.#.', '##o##', '.#.#.']
  };
  /* 글자 그림을 칸 크기 q로 칠한다. 바깥 한 칸 테두리(outline=true면). col: 한 색 또는 { '#': 색, o: 색 } */
  function art(ctx, rows, x0, y0, col, q, outline, abs) {
    q = Math.max(1, Math.round((q || 3) * (abs ? 1 : K)));
    if (!abs) { x0 = x0 * K; y0 = y0 * K; }
    var cmap = typeof col === 'string' ? { '#': col } : col;
    var h = rows.length, w = rows[0].length, x, y;
    function on(xx, yy) { return yy >= 0 && yy < h && xx >= 0 && xx < w && rows[yy][xx] !== '.'; }
    if (outline !== false) {
      ctx.fillStyle = OUT;
      for (y = -1; y <= h; y++) for (x = -1; x <= w; x++) {
        if (on(x, y)) continue;
        if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) ctx.fillRect(Math.round(x0 + x * q), Math.round(y0 + y * q), q, q);
      }
    }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var k = rows[y][x];
      if (k === '.') continue;
      ctx.fillStyle = cmap[k] || cmap['#'];
      ctx.fillRect(Math.round(x0 + x * q), Math.round(y0 + y * q), q, q);
    }
  }
  function grid(ctx, g, x0, y0, q, flip) {
    q = q || Q;
    var h = g.length, w = g[0].length;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var c = g[y][x];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(Math.round(x0 + (flip ? w - 1 - x : x) * q), Math.round(y0 + y * q), q, q);
    }
  }
  /* 맨 위 글: 흰 테두리 + 진한 글씨 */
  function label(ctx, str, y, size, color) {
    ctx.save();
    ctx.font = '900 ' + Math.round((size || 22) * K) + 'px ' + FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.lineWidth = 6; ctx.strokeStyle = '#ffffff';
    var yy = Math.round((y || 16) * K);
    ctx.strokeText(str, S / 2, yy);
    ctx.fillStyle = color || '#3b2632';
    ctx.fillText(str, S / 2, yy);
    ctx.restore();
  }

  /* ---------- 사람 그림 + 표정 ---------- */
  function person(who, o) {
    var C = root.DoryCouple;
    var g = C.paint(who, o).map(function (r) { return r.slice(); });
    return g;
  }
  function looks(who) { return root.DoryCouple.LOOK[who]; }
  /* 얼굴 칸 고치기: 눈(9·16, 13~16줄) · 입(13~14, 18줄). hy = 머리 들썩 */
  function face(g, who, kind, hy) {
    var L = looks(who), s = L.s, e = L.e, y0 = 13 + (hy || 0);
    function P(x, y, c) { if (g[y] && x >= 0 && x < g[y].length) g[y][x] = c; }
    function clearEyes() { for (var y = y0; y <= y0 + 3; y++) for (var x = 9; x <= 18; x++) if (x <= 11 || x >= 16) P(x, y, s); }
    function clearMouth() { for (var x = 12; x <= 15; x++) for (var y = y0 + 4; y <= y0 + 6; y++) P(x, y, y >= 19 + (hy || 0) ? L.z : s); }
    if (kind === 'closed') { clearEyes(); [9, 16].forEach(function (ex) { P(ex, y0 + 2, e); P(ex + 1, y0 + 2, e); P(ex + 2, y0 + 2, e); }); }
    if (kind === 'squeeze') { // > <
      clearEyes();
      P(9, y0 + 1, e); P(10, y0 + 2, e); P(9, y0 + 3, e);
      P(18, y0 + 1, e); P(17, y0 + 2, e); P(18, y0 + 3, e);
      clearMouth(); P(13, y0 + 5, '#c9506b'); P(14, y0 + 5, '#c9506b');
    }
    if (kind === 'cry') { // ㅠㅠ
      clearEyes();
      [9, 16].forEach(function (ex) { P(ex, y0 + 1, e); P(ex + 1, y0 + 1, e); P(ex + 2, y0 + 1, e); P(ex + 1, y0 + 2, '#7ec8ff'); P(ex + 1, y0 + 3, '#7ec8ff'); });
      clearMouth(); P(13, y0 + 5, '#c9506b'); P(14, y0 + 5, '#c9506b'); P(12, y0 + 6, '#c9506b'); P(15, y0 + 6, '#c9506b');
    }
    if (kind === 'angry') { // 눈썹 \ /
      P(8, y0 - 1, e); P(9, y0 - 1, e); P(10, y0, e); P(11, y0, e);
      P(19, y0 - 1, e); P(18, y0 - 1, e); P(17, y0, e); P(16, y0, e);
      clearMouth(); P(12, y0 + 5, '#c9506b'); P(13, y0 + 5, '#c9506b'); P(14, y0 + 5, '#c9506b'); P(15, y0 + 5, '#c9506b');
    }
    if (kind === 'hungry') { clearMouth(); for (var x = 12; x <= 15; x++) { P(x, y0 + 4, '#c9506b'); P(x, y0 + 5, x === 12 || x === 15 ? '#c9506b' : '#ff8aa0'); } P(15, y0 + 6, '#bfe6ff'); }
    if (kind === 'heart') { // 하트 눈
      clearEyes();
      [9, 16].forEach(function (ex) { P(ex, y0 + 1, '#ff4f7b'); P(ex + 2, y0 + 1, '#ff4f7b'); P(ex, y0 + 2, '#ff4f7b'); P(ex + 1, y0 + 2, '#ff4f7b'); P(ex + 2, y0 + 2, '#ff4f7b'); P(ex + 1, y0 + 3, '#ff4f7b'); });
    }
    if (kind === 'happy') { clearEyes(); [9, 16].forEach(function (ex) { P(ex, y0 + 2, e); P(ex + 1, y0 + 1, e); P(ex + 2, y0 + 2, e); }); }
    if (kind === 'oh') { clearMouth(); P(13, y0 + 4, '#c9506b'); P(14, y0 + 4, '#c9506b'); P(13, y0 + 5, '#c9506b'); P(14, y0 + 5, '#c9506b'); }
    return g;
  }
  var GW = 27, GH = 34, PX = (S - GW * Q) / 2, PY = S - GH * Q;
  function drawPerson(ctx, who, o, kind, dx, dy, flip) {
    var g = person(who, o);
    if (kind) face(g, who, kind, 0);
    grid(ctx, g, PX + (dx || 0), PY + (dy || 0), Q, flip);
  }
  function wob(t, hz, amp) { return Math.round(Math.sin(t * Math.PI * 2 * hz) * amp); }
  function step(t, fps, n) { return Math.floor(t * fps) % n; }

  /* ---------- 사람 이모티콘(모고도리·도리 각각) ---------- */
  var PEOPLE = [
    { name: 'hi', text: '안녕!', draw: function (ctx, who, t) {
      drawPerson(ctx, who, { pose: 'wave', frame: step(t, 4, 2) }, null, 0, 0);
      art(ctx, ART.note, 108 + wob(t, 1, 2), 36 - (t * 12 % 10), '#ff9ab5', 3);
      label(ctx, '안녕!');
    } },
    { name: 'thanks', text: '고마워', draw: function (ctx, who, t) {
      var nod = step(t, 2, 2) ? 4 : 0;
      drawPerson(ctx, who, { pose: 'idle' }, 'happy', 0, nod);
      art(ctx, ART.heart, 14, 46 - wob(t, 1, 3), '#ff5c8a', 3);
      art(ctx, ART.heart, 112, 60 + wob(t, 1, 3), '#ffa8c2', 2);
      label(ctx, '고마워');
    } },
    { name: 'sorry', text: '미안해…', draw: function (ctx, who, t) {
      var nod = step(t, 2, 2) ? 5 : 0;
      drawPerson(ctx, who, { pose: 'idle' }, 'squeeze', 0, nod);
      art(ctx, ART.drop, 104, 44 + nod + (t * 10 % 6), '#7ec8ff', 3);
      label(ctx, '미안해…', 16, 21, '#4a5aa0');
    } },
    { name: 'night', text: '잘 자', draw: function (ctx, who, t) {
      drawPerson(ctx, who, { pose: 'idle' }, 'closed', wob(t, 0.5, 2), 0);
      var k = (t * 0.6) % 1;
      art(ctx, ART.z, 100 + k * 18, 56 - k * 26, '#8b7bb8', 3);
      art(ctx, ART.z, 116 - k * 8, 36 - k * 14, '#b9a8ff', 2);
      label(ctx, '잘 자', 16, 22, '#5a4a9a');
    } },
    { name: 'hungry', text: '배고파…', draw: function (ctx, who, t) {
      drawPerson(ctx, who, { pose: 'idle' }, 'hungry', 0, 0);
      art(ctx, ART.bowl, 100, 98 + wob(t, 1.5, 2), { w: '#ffffff', b: '#ff9ab5', B: '#ffd0dc' }, 3);
      if (step(t, 2, 2)) art(ctx, ['.#.', '#.#', '.#.'], 110, 82, '#cccccc', 2, false);
      label(ctx, '배고파…');
    } },
    { name: 'best', text: '최고!', draw: function (ctx, who, t) {
      var j = step(t, 3, 2) ? -4 : 0;
      drawPerson(ctx, who, { pose: 'idle' }, 'happy', 0, j);
      art(ctx, ART.thumb, 104, 66 + j, '#ffe1cc', 3);
      if (step(t, 3, 2)) { art(ctx, ART.spark, 14, 40, '#ffd166', 3); art(ctx, ART.spark, 120, 44, '#ffd166', 2); }
      label(ctx, '최고!', 16, 22, '#e8556d');
    } },
    { name: 'cry', text: '엉엉', draw: function (ctx, who, t) {
      drawPerson(ctx, who, { pose: 'idle' }, 'cry', wob(t, 3, 1), 0);
      var k = (t * 1.5) % 1;
      art(ctx, ART.tear, PX + 10 * Q, PY + 17 * Q + k * 36, '#7ec8ff', Q, false, true);
      art(ctx, ART.tear, PX + 17 * Q, PY + 17 * Q + ((k + 0.5) % 1) * 36, '#7ec8ff', Q, false, true);
      label(ctx, '엉엉 ㅠㅠ', 16, 21, '#4a7ab0');
    } },
    { name: 'angry', text: '흥!', draw: function (ctx, who, t) {
      drawPerson(ctx, who, { pose: 'idle' }, 'angry', wob(t, 6, 2), 0);
      art(ctx, ART.anger, 102, 38 + (step(t, 4, 2) ? -2 : 0), '#ff4f5e', 3);
      label(ctx, '흥!', 16, 24, '#d83a4e');
    } },
    { name: 'what', text: '뭐 해?', draw: function (ctx, who, t) {
      drawPerson(ctx, who, { pose: 'idle', look: 1 }, 'oh', 0, 0);
      art(ctx, ART.q, 110, 34 + wob(t, 1.2, 3), '#6fb7ff', 3);
      label(ctx, '뭐 해?');
    } },
    { name: 'miss', text: '보고 싶어', draw: function (ctx, who, t) {
      drawPerson(ctx, who, { pose: 'idle' }, 'heart', 0, wob(t, 1, 1));
      var k = (t * 0.7) % 1;
      ctx.globalAlpha = 1 - k; art(ctx, ART.heart, 108, 70 - k * 40, '#ff5c8a', 3); ctx.globalAlpha = 1;
      art(ctx, ART.heart, 14, 60 + wob(t, 1, 3), '#ffa8c2', 2);
      label(ctx, '보고 싶어', 16, 20);
    } },
    { name: 'yay', text: '축하해!', draw: function (ctx, who, t) {
      var up = step(t, 4, 2);
      drawPerson(ctx, who, { pose: up ? 'jump' : 'cheer' }, null, 0, up ? -6 : 0);
      var cols = ['#ff5c8a', '#ffd166', '#6fb7ff', '#5cc48a', '#b28dff'];
      for (var i = 0; i < 10; i++) {
        var px = (i * 37 + 11) % S, py = ((t * 50 + i * 29) % 110) + 26;
        ctx.fillStyle = cols[i % cols.length]; ctx.fillRect(Math.round(px), Math.round(py), 4, i % 2 ? 4 : 7);
      }
      label(ctx, '축하해!', 16, 22, '#e8556d');
    } },
    { name: 'ok', text: '오케이~', draw: function (ctx, who, t) {
      drawPerson(ctx, who, { pose: 'wave', frame: 0 }, 'happy', 0, 0);
      art(ctx, ART.ok, 114, 48 + wob(t, 1.5, 3), '#5cc48a', 2);
      label(ctx, '오케이~');
    } }
  ];

  /* ---------- 둘이 같이 ---------- */
  var BOTH = [
    { name: 'love', text: '사랑해', draw: function (ctx, t) {
      var q2 = 3, gap = 20 * q2, x0 = Math.round((S - gap - GW * q2) / 2), y2 = S - GH * q2;
      grid(ctx, person('모고도리', { pose: 'hold', holdSide: 1 }), x0, y2, q2);
      grid(ctx, person('도리', { pose: 'hold', holdSide: -1 }), x0 + gap, y2, q2);
      var pulse = step(t, 2.5, 2);
      var hq = pulse ? 4 : 3;
      art(ctx, ART.bigHeart, Math.round(S / 2 - 13 * hq / 2), Math.round(34 * K) - (pulse ? 4 : 0), '#ff4f7b', hq, true, true);
      label(ctx, '사랑해', 16, 22, '#e8556d');
    } },
    { name: 'walk', text: '같이 가자', draw: function (ctx, t) {
      var q2 = 3, gap = 20 * q2, x0 = Math.round((S - gap - GW * q2) / 2), y2 = S - GH * q2, f = step(t, 6, 4);
      grid(ctx, person('모고도리', { pose: 'hold', holdSide: 1, frame: f }), x0, y2 + (f % 2 ? -3 : 0), q2);
      grid(ctx, person('도리', { pose: 'hold', holdSide: -1, frame: f }), x0 + gap, y2 + (f % 2 ? 0 : -3), q2);
      art(ctx, ART.heart, 62, 36 - ((t * 20) % 14), '#ff9ab5', 3);
      label(ctx, '같이 가자!');
    } }
  ];

  /* ---------- 고슴도치 ---------- */
  var PQ = 5, PWW = 24, PHH = 17, PPX = (S - PWW * PQ) / 2, PPY = S - PHH * PQ - 8;
  var PC = { F: '#f7dcb8', E: '#241820', w: '#ffffff', P: '#ff9db0', m: '#b5606e', N: '#3a2028', H: '#ff4f7b', R: '#ff6b6b' };
  var PART = {
    apple: ['..g..', '.gr..', '.rrr.', 'rrwrr', 'rrrrr', 'rrrrr', '.r.r.'],
    berry: ['.ggg.', 'rrrrr', 'rwrrr', 'rrrwr', '.rrr.', '..r..'],
    bang: ['#', '#', '#', '#', '.', '#'],
    puff: ['.##.', '####', '.##.'],
    flag: ['#yyyy', '#yyyyy', '#yyyy', '#....', '#....', '#....', '#....']
  };
  /* 고슴도치 얼굴 바꾸기 — 눈(7~8줄, 18~19칸) · 볼(9줄 16~17칸) · 입(10줄 20칸) */
  function petFace(g, kind) {
    function P(x, y, c) { if (g[y] && x >= 0 && x < g[y].length) g[y][x] = c; }
    for (var y = 6; y <= 8; y++) for (var x = 17; x <= 20; x++) if (g[y][x] === PC.E || g[y][x] === PC.w) P(x, y, PC.F);
    if (kind === 'heart') petBlush(g, true);
    if (kind === 'happy') { P(17, 8, PC.E); P(18, 7, PC.E); P(19, 8, PC.E); }
    else if (kind === 'closed') { P(17, 8, PC.E); P(18, 8, PC.E); P(19, 8, PC.E); }
    else if (kind === 'heart') { P(17, 7, PC.H); P(19, 7, PC.H); P(17, 8, PC.H); P(18, 8, PC.H); P(19, 8, PC.H); P(18, 9, PC.H); }
    else if (kind === 'angry') { P(17, 7, PC.E); P(18, 7, PC.E); P(18, 8, PC.E); P(19, 8, PC.E); }
    else if (kind === 'wow') { P(18, 6, PC.E); P(19, 6, PC.E); P(18, 7, PC.w); P(19, 7, PC.E); P(18, 8, PC.E); P(19, 8, PC.E); P(20, 7, PC.E); }
    else { P(18, 7, PC.w); P(19, 7, PC.E); P(18, 8, PC.E); P(19, 8, PC.E); }
  }
  function petMouth(g, kind) {
    function P(x, y, c) { if (g[y] && x >= 0 && x < g[y].length) g[y][x] = c; }
    if (kind === 'open') { P(20, 10, PC.m); P(21, 10, PC.m); P(20, 11, PC.m); }
    else if (kind === 'o') { P(20, 10, PC.m); P(21, 10, PC.E); }
  }
  function petBlush(g, big) {
    function P(x, y, c) { if (g[y] && x >= 0 && x < g[y].length) g[y][x] = c; }
    P(16, 9, PC.P); P(17, 9, PC.P);
    if (big) { P(15, 9, PC.P); P(18, 9, PC.P); P(16, 10, PC.P); P(17, 10, PC.P); }
  }
  function pet(o, face, extra) {
    var g = root.DoryCouple.paintPet(o).map(function (r) { return r.slice(); });
    if (o.pose !== 'ball') petFace(g, face);
    if (extra) extra(g);
    return g;
  }
  function drawPet(ctx, g, dx, dy, flip) { grid(ctx, g, PPX + (dx || 0), PPY + (dy || 0), PQ, flip); }
  function hop(t, hz, h) { return -Math.round(Math.abs(Math.sin(t * Math.PI * hz)) * h); }
  var BROWN = '#8d5c3c';
  var PET = [
    { name: 'hi', text: '안녕!', draw: function (ctx, t) {
      var j = hop(t, 2, 12);
      drawPet(ctx, pet({ pose: 'idle' }, j < -6 ? 'happy' : 'open', function (g) { petMouth(g, 'open'); }), 0, j);
      art(ctx, ART.note, 16 + wob(t, 1, 2), 44 - (t * 12 % 10), '#ff9ab5', 3);
      label(ctx, '안녕!', 16, 22, BROWN);
    } },
    { name: 'sniff', text: '킁킁', draw: function (ctx, t) {
      drawPet(ctx, pet({ pose: 'idle', frame: step(t, 3, 2) }));
      label(ctx, '킁킁', 16, 22, BROWN);
      if (step(t, 3, 2)) art(ctx, ART.spark, 122, 60, '#ffd166', 2);
    } },
    { name: 'eat', text: '냠냠', draw: function (ctx, t) {
      var o = step(t, 4, 2);
      drawPet(ctx, pet({ pose: 'idle' }, o ? 'happy' : 'closed', function (g) { petMouth(g, o ? 'open' : ''); petBlush(g); }), -14, 0);
      art(ctx, PART.berry, 132, 104 + (o ? 2 : 0), { r: '#ff4f6a', g: '#5cc48a', w: '#ffe2e8' }, 4, true, true);
      if (o) art(ctx, ART.spark, 20, 60, '#ffd166', 2);
      label(ctx, '냠냠', 16, 22, BROWN);
    } },
    { name: 'sleep', text: '쿨쿨', draw: function (ctx, t) {
      var b = step(t, 1.5, 2);
      grid(ctx, root.DoryCouple.paintPet({ pose: 'ball', frame: 0 }), 24, PPY - 6 + b * 2, PQ);
      var k = (t * 0.6) % 1;
      ctx.globalAlpha = 1 - k * 0.6;
      art(ctx, ART.z, 104 + k * 16, 70 - k * 28, '#8b7bb8', 3);
      art(ctx, ART.z, 124 - k * 6, 44 - k * 12, '#b9a8ff', 2);
      ctx.globalAlpha = 1;
      label(ctx, '쿨쿨', 16, 22, '#6b5a9a');
    } },
    { name: 'love', text: '좋아해', draw: function (ctx, t) {
      var b = step(t, 3, 2);
      drawPet(ctx, pet({ pose: 'idle' }, 'heart', function (g) { petMouth(g, b ? 'open' : ''); }), 0, b ? -2 : 0);
      for (var i = 0; i < 3; i++) {
        var k = (t * 0.7 + i / 3) % 1;
        ctx.globalAlpha = 1 - k;
        art(ctx, ART.heart, 18 + i * 46 + wob(t + i, 1, 4), 70 - k * 34, i === 1 ? '#ffa8c2' : '#ff5c8a', i === 1 ? 2 : 3);
      }
      ctx.globalAlpha = 1;
      label(ctx, '좋아해', 16, 22, '#e8456b');
    } },
    { name: 'shy', text: '부끄부끄', draw: function (ctx, t) {
      var sx = wob(t, 1.2, 4);
      drawPet(ctx, pet({ pose: 'idle' }, 'happy', function (g) { petBlush(g, true); }), sx, 0);
      if (step(t, 2, 2)) { art(ctx, ART.heart, 118, 58, '#ffa8c2', 2); } else { art(ctx, ART.heart, 128, 48, '#ff7fa3', 2); }
      label(ctx, '부끄부끄', 16, 21, '#e8456b');
    } },
    { name: 'cry', text: '엉엉', draw: function (ctx, t) {
      drawPet(ctx, pet({ pose: 'idle' }, 'closed', function (g) { petMouth(g, step(t, 3, 2) ? 'open' : 'o'); }), 0, step(t, 3, 2));
      for (var i = 0; i < 2; i++) {
        var k = (t * 1.2 + i / 2) % 1;
        ctx.globalAlpha = 1 - k * 0.5;
        art(ctx, ART.drop, PPX + 17 * PQ + (i ? 8 : -2), PPY + 9 * PQ + k * 34, '#7ec8ff', 3, true, true);
        ctx.globalAlpha = 1;
      }
      label(ctx, '엉엉', 16, 22, '#4c8ed9');
    } },
    { name: 'angry', text: '뾰족!', draw: function (ctx, t) {
      var sh = step(t, 12, 2) ? 2 : -2;
      drawPet(ctx, pet({ pose: 'idle' }, 'angry', function (g) { petMouth(g, 'o'); }), sh, 0);
      art(ctx, ART.anger, 108, 46 + (step(t, 4, 2) ? -2 : 0), '#ff4f5e', 3);
      label(ctx, '뾰족!', 16, 22, '#e0414f');
    } },
    { name: 'wow', text: '깜짝!', draw: function (ctx, t) {
      var k = t % 1.2, j = k < 0.25 ? -Math.round(Math.sin(k / 0.25 * Math.PI) * 16) : 0;
      drawPet(ctx, pet({ pose: 'idle' }, 'wow', function (g) { petMouth(g, 'o'); }), 0, j);
      art(ctx, PART.bang, 118, 44 + j, '#ff4f5e', 4);
      art(ctx, PART.bang, 132, 52 + j, '#ffb020', 3);
      label(ctx, '깜짝!', 16, 22, '#e0414f');
    } },
    { name: 'run', text: '달려갈게!', draw: function (ctx, t) {
      var f = step(t, 10, 2), x = 8 + wob(t, 0.5, 6);
      for (var i = 0; i < 3; i++) {
        var k = (t * 2.5 + i / 3) % 1;
        ctx.globalAlpha = 1 - k;
        art(ctx, PART.puff, PPX + x - 6 - k * 30, PPY + 62 - k * 8 - i * 6, '#d9ccd3', 3, true, true);
        ctx.fillStyle = '#c9b6c0'; ctx.fillRect(Math.round(4 + ((1 - k) * 20)), PPY + 20 + i * 14, 14, 3);
      }
      ctx.globalAlpha = 1;
      drawPet(ctx, pet({ pose: 'walk', frame: f }, 'happy', function (g) { petMouth(g, 'open'); }), x, f ? -3 : 0);
      label(ctx, '달려갈게!', 16, 20, BROWN);
    } },
    { name: 'gift', text: '선물이야', draw: function (ctx, t) {
      var j = hop(t, 1.5, 6);
      drawPet(ctx, pet({ pose: 'idle' }, 'happy', function (g) { petBlush(g); }), 0, j);
      art(ctx, PART.apple, 56, PPY - 22 + j, { r: '#ff4f5e', g: '#5cc48a', w: '#ffd0d6' }, 5, true, true);
      if (step(t, 2, 2)) art(ctx, ART.spark, 104, 46, '#ffd166', 2);
      label(ctx, '선물이야', 16, 21, '#e0414f');
    } },
    { name: 'cheer', text: '힘내!', draw: function (ctx, t) {
      var j = hop(t, 2, 10), fw = step(t, 4, 2);
      drawPet(ctx, pet({ pose: 'idle' }, 'happy', function (g) { petMouth(g, 'open'); }), 0, j);
      art(ctx, fw ? PART.flag : PART.flag.map(function (r, i) { return i < 3 ? r.slice(0, 1) + '.' + r.slice(1, -1) : r; }), 64, PPY - 30 + j, { '#': '#8d5c3c', y: '#ffd166' }, 4, true, true);
      art(ctx, ART.spark, 14, 54 + wob(t, 1, 3), '#ffd166', 3);
      art(ctx, ART.spark, 124, 50 - wob(t, 1, 3), '#ff9ab5', 2);
      label(ctx, '힘내!', 16, 22, '#e0414f');
    } },
    { name: 'roll', text: '데굴데굴', draw: function (ctx, t) {
      var k = (t * 0.5) % 2, x = k < 1 ? k : 2 - k;
      grid(ctx, root.DoryCouple.paintPet({ pose: 'ball', frame: step(t, 10, 8) }), 2 + x * (S - 18 * PQ), PPY - 10, PQ, k >= 1);
      label(ctx, '데굴데굴', 16, 21, BROWN);
    } },
    { name: 'proud', text: '뿌듯', draw: function (ctx, t) {
      drawPet(ctx, pet({ pose: 'idle' }, 'happy'), 0, step(t, 2, 2) ? -4 : 0);
      art(ctx, ART.spark, 12, 50 + wob(t, 1, 3), '#ffd166', 3);
      art(ctx, ART.spark, 118, 44 - wob(t, 1, 3), '#ffd166', 3);
      art(ctx, ART.flower, 64, 40 + wob(t, 0.8, 2), { '#': '#ff9ab5', o: '#ffd166' }, 3);
      label(ctx, '뿌듯', 16, 22, BROWN);
    } }
  ];

  var BY_ID = {}, LIST = [];
  ['m', 'd'].forEach(function (k) {
    PEOPLE.forEach(function (p) {
      var it = { id: k + '.' + p.name, who: WHO[k], name: p.name, text: p.text, fn: function (ctx, t) { p.draw(ctx, WHO[k], t); } };
      BY_ID[it.id] = it; LIST.push(it);
    });
  });
  BOTH.forEach(function (p) { var it = { id: 'b.' + p.name, who: '둘이', name: p.name, text: p.text, fn: p.draw }; BY_ID[it.id] = it; LIST.push(it); });
  PET.forEach(function (p) { var it = { id: 'p.' + p.name, who: '고슴도치', name: p.name, text: p.text, fn: p.draw }; BY_ID[it.id] = it; LIST.push(it); });

  function draw(ctx, id, t) {
    var it = BY_ID[id];
    if (!it || !root.DoryCouple) return false;
    ctx.clearRect(0, 0, S, S);
    ctx.imageSmoothingEnabled = false;
    it.fn(ctx, Math.max(0, Number(t) || 0));
    return true;
  }
  /* 움직이는 그림 붙이기 — 화면에 보일 때만 돌고(IntersectionObserver), 동작 줄이기 설정이면 첫 장면만 */
  /* 움직이는 그림 붙이기 — 화면에 보일 때만 돌고(IntersectionObserver), 동작 줄이기 설정이면 첫 장면만.
     초당 12장만 그리고, 캔버스가 화면(DOM)에서 빠지면 스스로 멈춘다. */
  var FPS = 12;
  function mount(canvas, id, opt) {
    opt = opt || {};
    var dpr = Math.min(3, root.devicePixelRatio || 1);
    canvas.width = Math.round(S * dpr); canvas.height = Math.round(S * dpr);
    var ctx = canvas.getContext('2d');
    var still = !!opt.still || !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var raf = 0, t0 = 0, seen = true, io = null, dead = false, last = -1, was = false;
    function paint(t) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); draw(ctx, id, t); }
    function destroy() { dead = true; if (raf) root.cancelAnimationFrame(raf); raf = 0; if (io) io.disconnect(); io = null; }
    function loop(now) {
      raf = 0;
      if (dead || !seen) return;
      if (canvas.isConnected === false) { if (was) { destroy(); return; } } else was = true;
      if (!t0) t0 = now;
      var f = Math.floor((now - t0) / 1000 * FPS);
      if (f !== last) { last = f; paint(f / FPS); }
      raf = root.requestAnimationFrame(loop);
    }
    paint(opt.t == null ? 0.3 : opt.t);
    if (!still && root.requestAnimationFrame) {
      if (root.IntersectionObserver) {
        io = new root.IntersectionObserver(function (en) {
          if (canvas.isConnected) was = true;
          else if (was) { destroy(); return; }
          seen = en.some(function (e) { return e.isIntersecting; });
          if (seen && !raf && !dead) raf = root.requestAnimationFrame(loop);
        });
        io.observe(canvas);
      } else raf = root.requestAnimationFrame(loop);
    }
    return { destroy: destroy };
  }
  function info(id) { var it = BY_ID[id]; return it ? { id: it.id, who: it.who, name: it.name, text: it.text } : null; }
  function list() { return LIST.map(function (it) { return info(it.id); }); }

  root.DoryStickers = { S: S, list: list, info: info, draw: draw, mount: mount, has: function (id) { return !!BY_ID[id]; } };
})(typeof window !== 'undefined' ? window : this);

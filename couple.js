/* 도리 보드 — 우리 둘 도트 캐릭터 (v1.9.6 · 세밀한 도트·둘이 주고받는 말 v1.9.12)
   모고도리(짧은 머리·파란 옷)와 도리(긴 머리·분홍 옷)가 작은 무대(캔버스)에서 걸어 다닌다.
     · 평소: 각자 이리저리 걷다가 가끔 가운데서 만나 손을 잡고 하트를 띄운다.
     · 이야기(v1.9.12): 8~15초마다 둘이 한마디씩 주고받는다(아침·밤엔 그때 말, 만나러 갈 때 말). 말풍선은 한 번에 하나, 말하는 캐릭터를 따라간다.
     · 반응: react('done', 누가) 폴짝 + 반짝, react('chat', 누가) 손 흔들며 말풍선,
             react('ann') 둘이 만세 + 하트 비, 캐릭터를 누르면 폴짝 + 하트 + 한마디.
   그림은 27×34 칸 도트를(v1.9.12, 고슴도치와 같은 작은 칸) 코드로 칠하고, 바깥 테두리는 자동으로 둘러 그린다(칸마다 정수 배 확대라 선명).
   화면에 안 보이거나(IntersectionObserver) 앱이 가려지면 멈춘다. '동작 줄이기' 설정이면 걷지 않고 서 있기만.
   v1.9.28(배터리): 초당 30장까지만 움직이고(opts.fps, 0이면 화면 주사율대로), 바뀐 게 없으면(가만히 서 있을 때) 다시 그리지 않는다.

   쓰는 법:
     var st = DoryCouple.mount(divEl, { scale: 2, me: '모고도리' });
     st.react('done', '모고도리');  st.destroy(); */
(function (root) {
  'use strict';

  /* v1.9.12: 사람도 고슴도치처럼 작은 칸(예전 사람 칸의 약 0.6)으로 세밀하게, 귀엽게(시안 B) — 27×34칸.
     둥글고 큰 머리(아기 비율)·이마를 덮는 앞머리 결·머리 빛 고리·동글 눈·큰 볼터치·작은 입.
     머리·얼굴은 타원으로, 몸·팔·다리는 자세마다 코드로 칠한다.
     h 머리 · i 머리 빛 · k 머리 그늘 · s 피부 · z 피부 그늘 · b/B/l 옷 · p 바지 · x/X 신발 · e 눈 · R/r 리본 */
  var GW = 27, GH = 34;              // 한 캐릭터 도트 칸 크기(테두리 포함)
  var OUTLINE = '#3b2632';
  var LOOK = {
    '모고도리': { h: '#3a3150', i: '#6a5d86', k: '#272036', s: '#ffe1cc', z: '#f6c6aa', b: '#6c9cf2', B: '#4f7fe0', l: '#a9c8ff', p: '#3b4a74', x: '#33293d', X: '#54465f', e: '#2e2440', long: false },
    '도리':     { h: '#9a6040', i: '#c98d63', k: '#734428', s: '#ffe1cc', z: '#f6c6aa', b: '#ff9ab5', B: '#f27499', l: '#ffd0dc', p: '#ff9ab5', x: '#8a4256', X: '#b25e75', e: '#3a2228', R: '#ff5c8a', r: '#ffa8c2', long: true }
  };
  var EYE_HI = '#ffffff', CHEEK = '#ffadc0', MOUTH = '#c9506b', TONGUE = '#ff8aa0';
  var LINES = ['사랑해!', '헤헤', '오늘도 화이팅!', '배고파…', '같이 놀자!', '보고 싶었어', '최고야 👍', '뭐 해?', '산책 갈래?'];
  var LINES_DONE = ['해냈다!', '끝!', '잘했지?', '최고야!'];
  var LINES_CHAT = ['안녕!', '나 왔어~', '톡 왔어!', '여기 봐!'];
  /* v1.9.12: 둘이 걸어 다니며 주고받는 말(첫 줄을 한 사람이, 다음 줄을 다른 사람이 번갈아). 먼저 말하는 사람은 무작위.
     v1.9.15: { first: '모고도리' | '도리', lines: [...] } 로 쓰면 그 사람이 늘 먼저 말한다. */
  var TALKS = [
    ['오늘 뭐 먹을까?', '떡볶이!'], ['나 보고 싶었어?', '맨날 보고 싶지'], ['산책 갈래?', '좋아!'],
    ['사랑해', '나도 사랑해'], ['배고파…', '뭐 시켜 먹자'], { first: '모고도리', lines: ['오늘 예쁘다', '오늘만?', '맨날!'] },
    ['주말에 뭐 해?', '데이트하자!'], ['손 시려', '내 주머니에 넣어'], ['고슴도치 귀엽다', '너만큼?'],
    ['오늘 고마웠어', '내가 더 고마워'], ['심심해', '나랑 놀자!'], ['우리 어디 갈까?', '너 가는 데면 다 좋아'],
    ['나 오늘 열심히 했다', '잘했어 👍'], ['커피 마실래?', '달달한 걸로!']
  ];
  var TALKS_MORNING = [['잘 잤어?', '응, 너는?'], ['좋은 아침!', '굿모닝~'], ['아침 먹었어?', '아직…']];
  var TALKS_NIGHT = [['졸려…', '이제 자자'], ['잘 자', '좋은 꿈 꿔'], ['오늘 하루 어땠어?', '너 있어서 좋았지']];
  var TALKS_MEET = [['손 잡자!', '응!'], ['이리 와~', '헤헤'], ['같이 걷자', '좋아']];
  var TALKS_PET = ['킁킁', '♪', '꼬물'];
  var HOLD_GAP = 20;   // 손잡을 때 두 사람 x 간격(칸): 모고도리 오른손과 도리 왼손이 한 칸 겹쳐 맞잡음

  /* ---------- 도트 칠하기 ---------- */
  function grid() { var g = []; for (var y = 0; y < GH; y++) { g.push(new Array(GW).fill(null)); } return g; }
  function px(g, x, y, c) { if (c && x >= 0 && x < GW && y >= 0 && y < GH) g[y][x] = c; }
  function rect(g, x, y, w, h, c) { for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) px(g, x + i, y + j, c); }

  /* pose: 'idle' | 'walk' | 'wave' | 'cheer' | 'hold' | 'jump'
     frame: 걷기 0~3, 눈: blink, look: -1 왼쪽 / 0 앞 / 1 오른쪽, holdSide: 손 내미는 쪽(-1/1) */
  function paint(who, o) {
    var L = LOOK[who] || LOOK['모고도리'];
    var g = grid();
    function P(x, y, c) { px(g, x, y, c); }
    function R(x, y, w, h, c) { rect(g, x, y, w, h, c); }
    function inE(x, y, cx, cy, rx, ry) { var dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry; return dx * dx + dy * dy <= 1; }
    var bob = (o.pose === 'walk' && (o.frame === 1 || o.frame === 3)) ? -1 : 0;   // 걸을 때 몸이 한 칸 들썩(발은 땅에)
    var hy = bob, lk = o.look || 0;
    var lu = (o.pose === 'walk' && o.frame === 1) || o.pose === 'jump', ru = (o.pose === 'walk' && o.frame === 3) || o.pose === 'jump';
    var HCX = 13.5;
    var x, y, k;
    // 긴 머리(몸 뒤로 먼저), 끝은 살짝 갈래
    if (L.long) {
      for (y = 9; y <= 27; y++) for (x = 3; x <= 23; x++) {
        var hw = y < 24 ? 10.4 : 10.4 - (y - 23) * 0.9;
        if (Math.abs(x + 0.5 - HCX) <= hw) P(x, y + hy, (x <= 4 || x >= 22) ? L.k : L.h);
      }
      g[27 + hy][7] = g[27 + hy][13] = g[27 + hy][19] = null;
    }
    var by = 20 + bob, fy = 20;   // 몸 위·발 기준
    // 다리·신발: 몸 아래부터 신발 위까지, 신발은 땅 — 든 발은 한 칸 위
    function leg(lx0, w, up, col) { var sy = fy + (up ? 10 : 11); R(lx0, by + 8, w, sy - (by + 8), col); R(lx0 - 1, sy, w + 1, 2, L.x); R(lx0 - 1, sy, w + 1, 1, L.X); }
    if (!L.long) {   // 셔츠(깃) + 바지
      R(9, by, 9, 6, L.b); R(9, by, 9, 1, L.l); R(17, by + 1, 1, 5, L.B);
      P(12, by, '#fff'); P(14, by, '#fff'); P(13, by + 1, '#fff');
      R(9, by + 6, 9, 2, L.p);
      leg(10, 3, lu, L.p); leg(15, 3, ru, L.p);
    } else {         // 원피스(레이스 점) + 다리
      R(10, by, 7, 3, L.b); R(10, by, 7, 1, L.l); P(13, by + 1, L.R);
      R(9, by + 3, 9, 2, L.b); R(8, by + 5, 11, 2, L.b); R(8, by + 7, 11, 1, L.B); R(8, by + 3, 1, 4, L.B); R(17, by + 4, 1, 3, L.B);
      P(10, by + 7, L.l); P(13, by + 7, L.l); P(16, by + 7, L.l);
      leg(11, 2, lu, L.s); leg(15, 2, ru, L.s);
    }
    // 팔: 소매(2칸) + 손(2×2)
    var lx = 7, rx = 18;
    function armD(ax, d) { d = d || 0; R(ax, by + 1 + d, 2, 3, L.b); R(ax, by + 4 + d, 2, 2, L.s); }
    function armUp(ax) { R(ax, by - 3, 2, 4, L.b); R(ax, by - 5, 2, 2, L.s); }
    function armSide(ax, d) { R(d > 0 ? ax : ax - 2, by + 2, 4, 2, L.b); R(d > 0 ? ax + 4 : ax - 4, by + 2, 2, 2, L.s); }
    var up = o.pose === 'cheer' || o.pose === 'jump';
    if (o.pose === 'hold') { if (o.holdSide > 0) { armD(lx); armSide(rx, 1); } else { armSide(lx, -1); armD(rx); } }
    else if (o.pose === 'wave') { armD(lx); armUp(rx + 1 + (o.frame % 2 ? 1 : 0)); }
    else if (o.pose === 'walk') { armD(lx, o.frame === 1 ? 1 : 0); armD(rx, o.frame === 3 ? 1 : 0); }
    else if (!up) { armD(lx); armD(rx); }
    // 머리카락: 둥근 덩어리(짧은 머리는 귀 밑까지)
    for (y = 0; y < 22; y++) for (x = 0; x < GW; x++) {
      if (inE(x, y, HCX, 10.5, 10.6, 9.6) && (L.long || y <= 15)) P(x, y + hy, L.h);
    }
    // 얼굴: 앞머리 선 아래만, 긴 머리는 얼굴 옆을 머리카락이 감싼다
    var FCX = 13.5 + lk * 0.6;
    var bang = L.long
      ? [12, 11, 11, 10, 10, 10, 11, 11, 10, 10, 10, 11, 12, 11, 10, 10, 10, 10, 11, 11, 12, 13]   // 도리: 옆으로 넘긴 앞머리
      : [12, 11, 11, 10, 10, 11, 12, 11, 10, 10, 11, 12, 11, 10, 10, 11, 12, 11, 11, 12, 12, 13]; // 모고도리: 삐죽 앞머리
    for (y = 5; y < 22; y++) for (x = 3; x < 25; x++) {
      if (!inE(x, y, FCX, 13.2, 8.7, 7.2)) continue;
      if (y < bang[Math.max(0, Math.min(bang.length - 1, x - 3 - lk))]) continue;
      if (L.long && y < 19 && (x <= 5 + (lk < 0 ? -1 : 0) || x >= 21 + (lk > 0 ? 1 : 0))) continue;
      P(x, y + hy, y >= 19 ? L.z : L.s);
    }
    // 머리 빛(천사 고리)
    [[8, 3], [9, 3], [10, 2], [11, 2], [12, 2], [7, 4], [8, 4], [16, 3], [17, 3]].forEach(function (q) { P(q[0] + lk, q[1] + hy, L.i); });
    // 리본
    if (L.long) { R(19, 1 + hy, 2, 3, L.R); R(23, 1 + hy, 2, 3, L.R); R(21, 2 + hy, 2, 1, L.r); P(21, 1 + hy, L.R); P(22, 3 + hy, L.R); P(19, 1 + hy, L.r); }
    // 얼굴: 동글 눈(빛 한 칸)·큰 볼터치·작은 입 — 보는 쪽으로 한 칸
    var ey = 13 + hy, exL = 9 + lk, exR = 16 + lk;
    var happy = o.pose === 'hold' || up;
    function eye(ex) {
      if (o.blink) R(ex, ey + 2, 3, 1, L.e);
      else if (happy) { P(ex, ey + 2, L.e); P(ex + 1, ey + 1, L.e); P(ex + 2, ey + 2, L.e); }   // 웃는 눈 ^
      else { R(ex, ey + 1, 2, 3, L.e); P(ex, ey + 1, EYE_HI); }
    }
    eye(exL); eye(exR);
    R(exL - 2, ey + 3, 3, 2, CHEEK); R(exR + 2, ey + 3, 3, 2, CHEEK);
    var mx = 13 + lk, my = ey + 5;
    if (happy) { R(mx, my - 1, 2, 1, MOUTH); R(mx, my, 2, 1, TONGUE); }
    else R(mx, my, 2, 1, MOUTH);
    // 만세 팔: 어깨에서 비스듬히 위로(V) — 머리 다음에 그려야 보인다
    if (up) {
      for (k = 0; k < 4; k++) { R(lx - k, by - k, 2, 2, L.b); R(rx + k, by - k, 2, 2, L.b); }
      R(lx - 5, by - 5, 2, 2, L.s); R(rx + 4, by - 5, 2, 2, L.s);
    }
    // 바깥 테두리: 칠한 칸과 맞닿은 빈 칸
    var out = grid();
    for (y = 0; y < GH; y++) for (x = 0; x < GW; x++) {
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
      '...BBBBBBBBBBBB.......']
  };
  var PET_COL = { L: '#c99766', M: '#8d5c3c', D: '#6a4230', H: '#d8aa7c', F: '#f7dcb8', f: '#e7c096', B: '#f0cda4', R: '#e9a48a', E: '#241820', w: '#ffffff', P: '#ff9db0', N: '#3a2028', m: '#b5606e', T: '#c9876a' };
  var PET_LINES = ['킁킁', '♪', '꼬물꼬물', '!', '헤헤'];
  /* v1.9.14: 몸을 만 공 — 둥근 공에 가시가 소용돌이로 나 있고, 얼굴(코·발)이 살짝 보인다.
     frame 0~7: 굴러갈 때 1/8바퀴씩 돌린 모습(가시 결·얼굴이 함께 돈다). 가만히 있을 땐 0(얼굴이 오른쪽 아래). */
  var BALL_FRAMES = 8;
  var BALL_TEX = ['MDMMHMMDMMMHM', 'MMHMMDMMMHMMD', 'DMMMDMMHMMDMM', 'MMDMMMHMMDMMH', 'HMMDMMMMDMMHM', 'MDMMHMDMMMHMM', 'MMMDMMMMHMDMM'];
  function paintBall(g, frame) {
    var C = PET_COL, TAU = Math.PI * 2, ph = (frame % BALL_FRAMES) / BALL_FRAMES * TAU;
    var cx = 12, cy = 10, R = 6, cs = Math.cos(-ph), sn = Math.sin(-ph), a = Math.PI / 4 + ph;
    function angDiff(t1, t2) { var d = ((t1 - t2) % TAU + TAU * 1.5) % TAU - TAU / 2; return Math.abs(d); }
    for (var y = 2; y <= 15; y++) for (var x = 3; x < 21; x++) {
      var dx = x + 0.5 - cx, dy = y + 0.5 - cy, r = Math.sqrt(dx * dx + dy * dy), t = Math.atan2(dy, dx);
      if (r <= R) {
        if (r > 2.6 && angDiff(t, a) < 0.62) { g[y][x] = r > 5.2 ? C.f : C.F; continue; }   // 웅크린 얼굴(배 쪽)
        // 가시 무늬는 공과 함께 돈다(거꾸로 돌려 무늬 칸을 찾음)
        var tx = Math.floor(dx * cs - dy * sn + 6.5), ty = Math.floor(dx * sn + dy * cs + 6.5);
        var row = BALL_TEX[((ty % 7) + 7) % 7], k = row[((tx % 13) + 13) % 13];
        g[y][x] = r > 5.3 && k === 'M' ? C.M : C[k];
      } else if (r <= R + 1.2 && angDiff(t, a) > 0.8) {
        var u = (((t - ph) / TAU * 10) % 1 + 1) % 1;
        if (u < 0.38) g[y][x] = C.L;                                                           // 가시 끝(얼굴 쪽엔 없음)
      }
    }
    function polar(rr, da, col) { var px2 = Math.floor(cx + Math.cos(a + da) * rr), py2 = Math.floor(cy + Math.sin(a + da) * rr); if (py2 >= 0 && py2 < PH && px2 >= 0 && px2 < PW) g[py2][px2] = col; }
    polar(6.3, 0, C.N);                       // 코
    polar(4.3, -0.42, C.E); polar(4.3, 0.42, C.E);   // 감은 눈 두 개(쿨쿨)
    polar(3.4, 0, C.P);                       // 볼
  }
  /* pose: 'walk' | 'idle' | 'happy' | 'ball',  frame: 걷기 0/1, 킁킁(idle) 0/1, 공 0~7 */
  function paintPet(o) {
    var C = PET_COL;
    var g = []; for (var y = 0; y < PH; y++) g.push(new Array(PW).fill(null));
    if (o.pose === 'ball') paintBall(g, o.frame || 0);
    else {
      var art = PET_ART.body;
      for (var j = 0; j < art.length; j++) for (var i = 0; i < art[j].length; i++) {
        var k = art[j][i]; if (k !== '.') g[j + 1][i + 1] = C[k];
      }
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

  function rnd0(a, b) { return a + Math.random() * (b - a); }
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
    /* v1.9.12: 말풍선은 따로 겹친 투명 캔버스에 — 무대 밖(bleed: 왼쪽 l·오른쪽 r·위 t px)까지 넘쳐 그릴 수 있고 터치는 통과 */
    var bl = Math.max(0, (opts.bleed && opts.bleed.l) || 0), br = Math.max(0, (opts.bleed && opts.bleed.r) || 0), bt = Math.max(0, (opts.bleed && opts.bleed.t) || 0);
    var bcan = root.document.createElement('canvas');
    bcan.className = 'couple-bubbles';
    bcan.setAttribute('aria-hidden', 'true');
    bcan.style.left = -bl + 'px'; bcan.style.top = -bt + 'px';
    el.appendChild(bcan);
    var bctx = bcan.getContext ? bcan.getContext('2d') : null;
    var still = reducedMotion();
    var me = opts.me || '모고도리';
    var cw = 0, ch = 0, dpr = 1;
    var QD = 1, Q = 1;   // v1.9.9: 고슴도치 한 칸(기기 화소 QD, css Q) — 예전 사람 칸의 약 0.6, 기기 화소 정수라 흐리지 않음
    var MW = GW, MH = GH; // v1.9.12: 사람도 같은 칸 → 사람 한 명의 css 너비·높이(MW=GW·Q, MH=GH·Q)
    var chars = ['모고도리', '도리'].map(function (who, i) {
      return { who: who, x: 0, tx: 0, dir: i ? -1 : 1, act: 'rest', spd: 1, pose: 'idle', frame: 0, ft: 0, wait: 0.5 + i, jump: 0, vy: 0, busy: 0, say: '', sayT: 0, blinkT: 2 + i * 1.3, blink: 0 };
    });
    // 고슴도치: 두 사람 중 한 명(owner)을 졸졸 따라다니고, 가끔 혼자 킁킁 돌아다닌다
    var pet = { x: 0, tx: 0, dir: 1, pose: 'idle', frame: 0, ft: 0, jump: 0, vy: 0, busy: 0, ball: 0, owner: 0, side: -1, st: 'follow', stT: rnd0(3, 7), rollA: 0, pause: 0, say: '', sayT: 0, blinkT: 3, blink: 0 };
    var hearts = [], sparks = [];
    var FPS = opts.fps == null ? 30 : Math.max(0, Number(opts.fps) || 0);   // v1.9.28: 초당 최대 장수(0 = 제한 없음)
    var lastSig = '', drawn = 0;                                           // v1.9.28: 마지막으로 그린 모습(같으면 건너뜀) · 그린 횟수(점검용)
    var state = { mode: 'wander', modeT: 6, meetX: 0, holdT: 0, alive: true, visible: true, raf: 0, last: 0, placed: false, cycles: 0, talkT: rnd0(3, 6) };

    function size() {
      dpr = Math.max(1, Math.min(3, root.devicePixelRatio || 1));
      QD = Math.max(1, Math.round(S * dpr * 0.6)); Q = QD / dpr; MW = GW * Q; MH = GH * Q;
      var r = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 120, height: 40 };
      cw = Math.max(60, Math.round(r.width || 120)); ch = Math.max(Math.ceil(MH), Math.round(r.height || MH));
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
      canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
      bcan.width = Math.round((cw + bl + br) * dpr); bcan.height = Math.round((ch + bt) * dpr);
      bcan.style.width = (cw + bl + br) + 'px'; bcan.style.height = (ch + bt) + 'px';
      if (!state.placed) {
        var w = MW;
        chars[0].x = cw * 0.3 - w / 2; chars[1].x = cw * 0.7 - w / 2;
        chars[0].tx = chars[0].x; chars[1].tx = chars[1].x;
        pet.x = pet.tx = cw * 0.5 - PW * Q / 2;
        state.placed = true;
      }
      clampAll();
    }
    function minX() { return 0; }
    function maxX() { return Math.max(0, cw - MW); }
    function petMax() { return Math.max(0, cw - PW * Q); }
    function clampAll() { pet.x = Math.min(petMax(), Math.max(0, pet.x)); pet.tx = Math.min(petMax(), Math.max(0, pet.tx)); chars.forEach(function (c) { c.x = Math.min(maxX(), Math.max(minX(), c.x)); c.tx = Math.min(maxX(), Math.max(minX(), c.tx)); }); }
    function rnd(a, b) { return a + Math.random() * (b - a); }
    function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
    function byWho(who) { return chars[who === '도리' ? 1 : 0]; }
    function say(c, text, t) { c.say = text; c.sayT = t || 1.8; c.bubSide = null; }
    /* v1.9.12: 둘이 알아서 주고받는 말. 줄마다 번갈아 말하고, 앞 말풍선이 사라진 뒤 다음 줄(한 번에 말풍선 하나) */
    var talkQ = [], talkGap = 0;
    function talk(lines, delay, first) {
      if (lines && !lines.length && lines.lines) { if (first == null && lines.first) first = lines.first === '도리' ? 1 : 0; lines = lines.lines; }   // v1.9.15: 먼저 말할 사람이 정해진 대화
      var f = first == null ? (Math.random() < 0.5 ? 0 : 1) : first;
      talkQ = lines.map(function (t, i) { return { c: chars[(f + i) % 2], text: t }; });
      talkGap = delay || 0;
    }
    function saying() { return chars.some(function (c) { return !!c.say; }) || !!pet.say; }
    function talkPool() {
      var h = new Date().getHours();
      if (h >= 5 && h < 11 && Math.random() < 0.5) return TALKS_MORNING;
      if ((h >= 22 || h < 4) && Math.random() < 0.5) return TALKS_NIGHT;
      return TALKS;
    }
    function updateTalk(dt) {
      if (saying()) return;
      if (talkQ.length) {
        talkGap -= dt; if (talkGap > 0) return;
        var it = talkQ.shift();
        say(it.c, it.text, 1.5 + it.text.length * 0.08);
        talkGap = 0.35;
        if (!talkQ.length) state.talkT = rnd(8, 15);
        return;
      }
      state.talkT -= dt;
      if (state.talkT > 0) return;
      state.talkT = rnd(8, 15);
      // 고슴도치 혼잣말은 두 사람과 떨어져 있을 때만(바로 옆이면 말풍선이 사람 얼굴을 가린다)
      var pc = pet.x + PW * Q / 2, clear = chars.every(function (k) { return Math.abs(k.x + MW / 2 - pc) > MW * 1.1; });
      if (clear && Math.random() < 0.25) say(pet, pick(TALKS_PET), 1.2);
      else talk(pick(talkPool()));
    }
    function heartAt(x, y, n, spread) {
      for (var i = 0; i < (n || 1); i++) hearts.push({ x: x + (spread ? rnd(-spread, spread) : 0), y: y, vy: -rnd(14, 26), life: rnd(1.2, 1.9), max: 1.9, sway: rnd(0, 6) });
    }

    /* v1.9.14: 평소 움직임은 사람마다 따로, 매번 무작위로 고른다(정해진 순서 없음).
       멀리 걷기·조금 걷기·한참 서 있기·상대 곁으로 가기·제자리 폴짝·손 흔들기 중 하나를 무게대로 뽑고, 걷는 빠르기도 그때그때.
       가운데서 만나 손잡기도 정해진 차례가 아니라 가끔(확률). */
    function wpick(list) {   // [[무게, 값], ...]
      var sum = 0, i; for (i = 0; i < list.length; i++) sum += list[i][0];
      var r = Math.random() * sum; for (i = 0; i < list.length; i++) { r -= list[i][0]; if (r < 0) return list[i][1]; }
      return list[list.length - 1][1];
    }
    function nextMove(c) {
      var o = chars[0] === c ? chars[1] : chars[0];
      var act = wpick([[34, 'far'], [20, 'step'], [18, 'rest'], [12, 'near'], [8, 'hop'], [5, 'wave'], [3, 'pace']]);
      c.act = act; c.spd = rnd(0.7, 1.35);
      if (act === 'far') { c.tx = rnd(minX(), maxX()); c.wait = rnd(0.6, 3); }
      else if (act === 'step') { c.tx = Math.min(maxX(), Math.max(minX(), c.x + (Math.random() < 0.5 ? -1 : 1) * rnd(6, 22) * Q)); c.wait = rnd(0.8, 2.5); c.spd = rnd(0.5, 0.9); }
      else if (act === 'rest') { c.wait = rnd(3, 7); }
      else if (act === 'near') { var sd = c.x < o.x ? -1 : 1; c.tx = Math.min(maxX(), Math.max(minX(), o.x + sd * rnd(24, 34) * Q)); c.wait = rnd(1.5, 4); }
      else if (act === 'hop') { hop(c, rnd(4, 8) * S); c.wait = rnd(0.8, 2); }
      else if (act === 'wave') { c.react = 'wave'; c.busy = rnd(1, 1.6); c.ft = 0; c.wait = rnd(0.6, 1.5); }
      else { c.tx = c.x < cw / 2 ? maxX() : minX(); c.spd = rnd(1.3, 1.6); c.wait = rnd(0.5, 1.5); }   // 끝까지 총총
    }
    function director(dt) {
      if (still) return;
      state.modeT -= dt;
      if (state.mode === 'wander') {
        chars.forEach(function (c) {
          if (c.busy > 0) return;
          if (Math.abs(c.tx - c.x) < 1) {
            c.wait -= dt;
            if (c.wait <= 0) nextMove(c);
          }
        });
        if (state.modeT <= 0) {
          state.cycles++;
          if ((state.cycles === 1 || Math.random() < 0.3) && chars.every(function (c) { return c.busy <= 0; })) {
            state.mode = 'meet';
            var mid = cw / 2, gap = HOLD_GAP * Q;   // 두 사람 사이 HOLD_GAP칸: 내민 손끼리 맞닿는 거리
            state.meetX = mid;
            chars[0].tx = Math.max(minX(), mid - (MW + gap) / 2);
            chars[1].tx = Math.min(maxX(), chars[0].tx + gap);
            if (!talkQ.length && !saying() && Math.random() < 0.5) talk(pick(TALKS_MEET), 0.3);   // v1.9.15: 하던 이야기는 끊지 않음
            state.modeT = 8;
          } else state.modeT = rnd(4, 12);
        }
      } else if (state.mode === 'meet') {
        var arrived = chars.every(function (c) { return Math.abs(c.tx - c.x) < 1; });
        if (arrived) { chars.forEach(function (c) { c.x = c.tx; }); state.mode = 'hold';   // 손이 정확히 맞닿게 자리 맞춤
 state.holdT = rnd(2.2, 4); heartAt(state.meetX, ch - MH - 2, 1, 0); }
        else if (state.modeT <= 0) { state.mode = 'wander'; state.modeT = rnd(4, 12); }
      } else if (state.mode === 'hold') {
        state.holdT -= dt;
        if (state.holdT > 0.8 && Math.random() < dt * 0.9) heartAt(state.meetX, ch - MH - 4, 1, 6);
        if (state.holdT <= 0) {
          state.mode = 'wander'; state.modeT = rnd(5, 12);
          chars.forEach(function (c) { c.wait = rnd(0.3, 2.5); });   // 손을 놓고 각자 아무 데로(다음 움직임은 무작위)
        }
      }
    }

    function update(dt) {
      director(dt);
      updateTalk(dt);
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
          c.x += c.dir * Math.min(Math.abs(d), speed * (state.mode === 'wander' ? (c.spd || 1) : 1) * dt);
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
      /* v1.9.14: 고슴도치 행동도 무작위 — 주인 따라가기 / 혼자 킁킁 산책 / 몸 말고 가만히 / 몸 말고 굴러다니기.
         행동마다 길이도 그때그때, 끝나면 무게대로 다음 행동을 뽑는다. */
      if (!still) {
        if (state.mode === 'hold') {
          // 손잡은 두 사람 발치 가운데로 와서 좋아한다(말았던 몸도 편다)
          if (p.st === 'curl' || p.st === 'roll') p.st = 'follow';
          p.tx = Math.min(petMax(), Math.max(0, state.meetX - PW * Q / 2));
        } else {
          p.stT -= dt;
          if (p.stT <= 0) {
            p.st = wpick([[40, 'follow'], [22, 'roam'], [20, 'curl'], [18, 'roll']].filter(function (w) { return w[1] !== p.st || w[1] === 'follow'; }));
            p.stT = p.st === 'follow' ? rnd(4, 10) : p.st === 'roam' ? rnd(3, 7) : p.st === 'curl' ? rnd(2.5, 6) : rnd(2.5, 5);
            if (p.st === 'follow') { p.owner = Math.random() < 0.5 ? 0 : 1; p.side = Math.random() < 0.5 ? -1 : 1; }
            if (p.st === 'curl') p.tx = p.x;
            if (p.st === 'roam' || p.st === 'roll') p.tx = rnd(0, petMax());
          }
          if (p.st === 'follow') {
            var o = chars[p.owner];
            var want = o.x + MW / 2 + p.side * MW * 0.6 - PW * Q / 2;
            want = Math.min(petMax(), Math.max(0, want));
            if (Math.abs(want - p.x) > 5 * S || Math.abs(p.tx - p.x) >= 1) p.tx = want; // 조금 떨어지면 그제야 따라감
          } else if ((p.st === 'roam' || p.st === 'roll') && Math.abs(p.tx - p.x) < 1) {
            p.pause = (p.pause || 0) + dt;
            if (p.pause > (p.st === 'roll' ? 0.3 : rnd(0.4, 1.6))) { p.pause = 0; p.tx = rnd(0, petMax()); }   // 다음 자리로
          }
        }
      }
      var curled = p.st === 'curl' || p.st === 'roll';
      var moving = false;
      if (!still && p.busy <= 0 && p.ball <= 0 && p.st !== 'curl' && Math.abs(p.tx - p.x) >= 1) {
        var d = p.tx - p.x; p.dir = d > 0 ? 1 : -1;
        var step = Math.min(Math.abs(d), (p.st === 'roll' ? speed * 1.9 : speed + 4 * S) * dt);   // 사람보다 살짝 빠른 총총걸음, 구를 땐 더 빨리
        p.x += p.dir * step;
        if (p.st === 'roll') p.rollA = (p.rollA || 0) + p.dir * step / (6 * Q);   // 굴러간 거리만큼 공이 돈다
        moving = true;
      } else if (!moving && state.mode === 'hold') {
        p.dir = (chars[0].x + chars[1].x) / 2 + MW / 2 > p.x + PW * Q / 2 ? 1 : -1;
      } else if (!moving && p.st === 'follow') {
        var oc = chars[p.owner].x + MW / 2, pc = p.x + PW * Q / 2;
        if (Math.abs(oc - pc) > S) p.dir = oc > pc ? 1 : -1;      // 서 있으면 주인 쪽을 본다
      }
      if (p.ball > 0 || (curled && state.mode !== 'hold')) {
        p.pose = 'ball';
        p.frame = p.ball > 0 ? 0 : ((Math.floor((p.rollA || 0) / (Math.PI * 2) * BALL_FRAMES) % BALL_FRAMES) + BALL_FRAMES) % BALL_FRAMES;
        return;
      }
      if (state.mode === 'hold' && !moving) p.pose = 'happy';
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
      drawn++;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, cw, ch);
      // 그림자
      chars.forEach(function (c) {
        ctx.fillStyle = 'rgba(60, 30, 50, ' + (c.jump > 0 ? 0.08 : 0.14) + ')';
        ctx.fillRect(Math.round(c.x + 7 * Q), ch - S, Math.round(12 * Q), S);
      });
      ctx.fillStyle = 'rgba(60, 30, 50, ' + (pet.jump > 0 ? 0.08 : 0.14) + ')';
      ctx.fillRect(Math.round(pet.x + 4 * Q), ch - S, 16 * Q, S);
      // 손잡기 때 오른쪽 사람(도리)이 위에 오게: x 순서로 그림
      chars.slice().sort(function (a, b) { return a.x - b.x; }).forEach(function (c) {
        // v1.9.8: 걸을 때도 서 있을 때도 늘 상대 쪽을 본다(예전엔 왼쪽으로 걸을 때 그림을 뒤집어 눈이 도로 오른쪽을 봤다)
        var sp = sprite(c.who, { pose: c.pose, frame: c.frame, blink: c.blink > 0 && c.pose !== 'jump', look: lookAt(c), holdSide: c.holdSide });
        if (!sp) return;
        // v1.9.12: 고슴도치처럼 기기 화소 좌표로 그려 칸마다 정확히 QD 화소(맨 아래 테두리 줄이 무대 바닥)
        var x0 = Math.round(c.x * dpr), y0 = Math.round((ch - c.jump) * dpr) - GH * QD;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(sp, x0, y0, GW * QD, GH * QD);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      });
      // 고슴도치는 두 사람 앞(발치)에. 옆모습이라 왼쪽으로 갈 땐 뒤집는다.
      var ps = sprite('pet', { pose: pet.pose, frame: pet.frame, blink: pet.blink > 0 });
      if (ps) {
        // 기기 화소 좌표로 그려 칸마다 정확히 QD 화소(맨 아래 빈 줄 한 칸은 그림자와 겹치게)
        var px0 = Math.round(pet.x * dpr), py0 = Math.round((ch - pet.jump) * dpr) - (PH - 1) * QD;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (pet.dir < 0 && pet.pose !== 'ball') { ctx.translate(px0 + PW * QD, py0); ctx.scale(-1, 1); ctx.drawImage(ps, 0, 0, PW * QD, PH * QD); }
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
      drawBubbles();
    }
    /* 말풍선: 말하는 캐릭터를 따라다닌다(겹친 캔버스, 좌표는 무대 기준 + bleed).
       머리 위에 자리가 있으면 위, 없으면(상단 작은 무대) 머리 옆 — 옆은 말이 끝날 때까지 같은 쪽(좌우로 튀지 않게). */
    function drawBubbles() {
      if (!bctx) return;
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.clearRect(0, 0, cw + bl + br, ch + bt);
      bctx.translate(bl, bt);
      var L = -bl, R = cw + br, T = -bt, B = ch;
      chars.concat([pet]).forEach(function (c) {
        if (!c.say) { c.bub = null; return; }
        var isPet = c === pet;
        var sw = isPet ? PW * Q : MW, sh = isPet ? PH * Q : MH;
        var top = ch - sh - c.jump + (isPet ? 0 : Q);   // 머리 꼭대기
        var fs = Math.max(10, Math.round(4.5 * S + 1));
        bctx.font = '700 ' + fs + 'px ui-rounded, "Apple SD Gothic Neo", system-ui, sans-serif';
        var tw = bctx.measureText(c.say).width, bw = Math.min(R - L - 2, Math.ceil(tw + 12)), bh = fs + 8, tail = 4;
        var hl = c.x + (isPet ? 0 : 3 * Q), hr = c.x + (isPet ? sw : 23 * Q);   // 머리 왼쪽·오른쪽 끝
        // v1.9.13: 빈 곳 쪽으로 — 자리 후보(위 / 머리 왼쪽 / 머리 오른쪽)마다 얼굴(두 사람 머리)·고슴도치와
        // 겹치는 넓이(얼굴·고슴도치는 무겁게, 머리카락은 가볍게)를 재서 가장 덜 가리는 곳. 같으면 위 → 상대 반대쪽(바깥) → 넓은 쪽.
        // 좁은 머리줄에서 양옆이 다 막히면 위(무대 위 끝, 머리카락만 살짝 덮음)로.
        // 말하는 동안 상대가 다가와 가리게 되면 훨씬 나은 자리로 옮긴다.
        function spot(k) {
          var sd = k.sd;
          var x0 = !sd ? c.x + sw / 2 - bw / 2 : (sd > 0 ? hr + tail : hl - tail - bw);
          var y0 = !sd ? top - bh - tail : top + (isPet ? 0 : 2 * Q);
          return { x: Math.round(Math.min(R - bw - 1, Math.max(L + 1, x0))), y: Math.round(Math.min(B - bh - 1, Math.max(T + 1, y0))) };
        }
        function cover(sp) {
          var n = 0;
          function ov(x1, y1, x2, y2, wgt) { var w = Math.min(sp.x + bw, x2) - Math.max(sp.x, x1), h = Math.min(sp.y + bh, y2) - Math.max(sp.y, y1); if (w > 0 && h > 0) n += w * h * wgt; }
          chars.forEach(function (k) {
            var ty = ch - MH - k.jump;
            ov(k.x + 4 * Q, ty + 10 * Q, k.x + 23 * Q, ty + 21 * Q, 10);   // 얼굴(앞머리 아래~턱): 가장 피한다
            ov(k.x + 3 * Q, ty, k.x + 24 * Q, ty + 21 * Q, 1);             // 머리카락까지: 되도록 빈 곳
          });
          if (!isPet) { var py = ch - PH * Q - pet.jump; ov(pet.x, py, pet.x + PW * Q, ch, 6); }   // 고슴도치도 가리지 않게
          return n;
        }
        var cands = [{ sd: -1 }, { sd: 1 }];
        cands.unshift({ sd: 0 });   // 위: 자리가 모자라면 무대 위 끝에 붙고, 꼬리는 머리카락에 살짝 겹친다
        var away = isPet ? -pet.dir : -(lookAt(c) || (c.x + sw / 2 < cw / 2 ? 1 : -1));
        var key = function (k) { return String(k.sd); };
        var room = function (k) { return !k.sd ? 1e9 : (k.sd > 0 ? R - hr : hl - L); };
        var score = {};
        cands.forEach(function (k) { k.n = cover(spot(k)); score[key(k)] = k.n; });
        var best = cands.slice().sort(function (p1, p2) {
          return (p1.n - p2.n) || ((p1.sd ? 1 : 0) - (p2.sd ? 1 : 0)) ||
            ((p1.sd === away ? 0 : 1) - (p2.sd === away ? 0 : 1)) || (room(p2) - room(p1));
        })[0];
        var cur = c.bubSide == null ? null : score[c.bubSide];
        if (cur == null || (cur > 0 && best.n < cur * 0.5)) c.bubSide = key(best);
        var curK = cands.filter(function (k) { return key(k) === c.bubSide; })[0];
        var side = curK.sd, at = spot(curK), bx = at.x, by = at.y;
        c.bub = { x: bx, y: by, w: bw, h: bh, side: side, cover: Math.round(curK.n), best: Math.round(best.n) };
        bctx.fillStyle = 'rgba(255,255,255,.96)';
        bctx.strokeStyle = OUTLINE; bctx.lineWidth = 1;
        if (bctx.roundRect) { bctx.beginPath(); bctx.roundRect(bx + 0.5, by + 0.5, bw, bh, 6); bctx.fill(); bctx.stroke(); }
        else { bctx.fillRect(bx, by, bw, bh); bctx.strokeRect(bx + 0.5, by + 0.5, bw, bh); }
        // 꼬리(작은 세모)가 말하는 캐릭터 쪽을 가리킨다
        var tx, ty;
        bctx.beginPath();
        if (!side) {
          tx = Math.round(Math.min(bx + bw - 8, Math.max(bx + 8, c.x + sw / 2)));
          bctx.moveTo(tx - 3.5, by + bh + 0.5); bctx.lineTo(tx + 0.5, by + bh + tail + 0.5); bctx.lineTo(tx + 3.5, by + bh + 0.5);
        } else {
          ty = by + Math.round(bh / 2);
          var ex = side > 0 ? bx + 0.5 : bx + bw + 0.5;
          bctx.moveTo(ex, ty - 3); bctx.lineTo(ex - side * tail, ty + 1); bctx.lineTo(ex, ty + 3);
        }
        bctx.fill(); bctx.stroke();
        bctx.fillStyle = 'rgba(255,255,255,.96)';   // 꼬리와 풍선 사이 테두리 지우기
        if (!side) bctx.fillRect(tx - 3, by + bh - 1, 7, 2);
        else bctx.fillRect(side > 0 ? bx : bx + bw - 1, ty - 2, 2, 5);
        bctx.fillStyle = '#3b2632'; bctx.textAlign = 'center'; bctx.textBaseline = 'middle';
        bctx.fillText(c.say, bx + bw / 2, by + bh / 2 + 0.5);
      });
    }

    function loop(now) {
      if (!state.alive) return;
      state.raf = 0;
      if (!state.visible) return;
      // v1.9.28: 초당 FPS장까지만(120Hz 화면에서도 30장). 2ms 여유는 60Hz 화면에서 한 장 걸러 정확히 30장이 되게.
      if (FPS && state.last && now - state.last < 1000 / FPS - 2) { state.raf = root.requestAnimationFrame(loop); return; }
      var dt = state.last ? Math.min(0.1, (now - state.last) / 1000) : 0;
      state.last = now;
      update(dt);
      // v1.9.28: 지난번과 똑같은 모습이면(가만히 서 있음) 그리지 않는다. 하트·반짝이가 떠 있으면 늘 그린다.
      var sig = drawSig();
      if (sig === null || sig !== lastSig) { draw(); lastSig = sig; }
      state.raf = root.requestAnimationFrame(loop);
    }
    /* v1.9.28: 화면에 보이는 모든 것을 기기 화소 단위로 적은 한 줄 — 같으면 그림도 같다 */
    function drawSig() {
      if (hearts.length || sparks.length) return null;
      var out = [cw, ch, dpr];
      chars.forEach(function (c) { out.push(Math.round(c.x * dpr), Math.round(c.jump * dpr), c.pose, c.frame, c.blink > 0 ? 1 : 0, lookAt(c), c.holdSide || 0, c.say || '', c.bubSide == null ? '' : c.bubSide); });
      out.push(Math.round(pet.x * dpr), Math.round(pet.jump * dpr), pet.pose, pet.frame, pet.blink > 0 ? 1 : 0, pet.dir, pet.say || '', pet.bubSide == null ? '' : pet.bubSide);
      return out.join('|');
    }
    function run() {
      if (!state.alive || state.raf || !root.requestAnimationFrame) return;
      state.last = 0; lastSig = '';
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
        var cx = k.x + MW / 2, d = Math.abs(cx - x);
        if (d < MW * 0.6 && d < best) { best = d; c = k; }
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
        // 누르거나 일이 생기면 하던 이야기는 접고 그 반응 말풍선만(겹치지 않게)
        talkQ = []; state.talkT = rnd(6, 10);
        chars.concat([pet]).forEach(function (k) { k.say = ''; k.sayT = 0; });
        if (who === 'pet') { petReact(kind); draw(); run(); return true; }
        if (kind === 'done' || kind === 'ann') petReact(kind);   // 기쁜 일엔 고슴도치도 폴짝
        var c = byWho(who || me), other = byWho(c.who === '도리' ? '모고도리' : '도리');
        var top = ch - MH;
        if (kind === 'done') {
          hop(c); c.busy = 0.8; say(c, pick(LINES_DONE), 1.6);
          for (var i = 0; i < 3; i++) sparks.push({ x: c.x + MW / 2 + rnd(-MW * 0.6, MW * 0.6), y: top + rnd(0, MH * 0.5), life: 0.6 + i * 0.15, color: i % 2 ? '#ffd166' : '#ffffff' });
        } else if (kind === 'chat') {
          c.react = 'wave'; c.busy = 1.6; c.ft = 0; say(c, pick(LINES_CHAT), 1.8);
        } else if (kind === 'ann') {
          [c, other].forEach(function (k) { k.react = 'cheer'; k.busy = 3.2; hop(k, 5 * S); });
          heartAt(cw / 2, top - 2, 7, cw * 0.35);
          say(byWho('도리'), '축하해! 🎉', 2.4);
        } else {
          hop(c); c.busy = 0.6; heartAt(c.x + MW / 2, top - 2, 1, 0);
          say(c, pick(LINES), 1.6);
        }
        draw();
        run();
        return true;
      },
      setMe: function (v) { me = v || me; },
      state: function () { return { mode: state.mode, chars: chars.map(function (c) { return { who: c.who, act: c.act, x: Math.round(c.x), look: lookAt(c), pose: c.pose, say: c.say, bub: c.bub || null, jump: Math.round(c.jump) }; }), pet: { x: Math.round(pet.x), dir: pet.dir, st: pet.st, frame: pet.frame, pose: pet.pose, owner: chars[pet.owner].who, jump: Math.round(pet.jump), say: pet.say, bub: pet.bub || null }, talk: talkQ.length, talkT: state.talkT, size: { w: MW, h: MH, cw: cw, ch: ch, q: Q, bl: bl, br: br, bt: bt }, hearts: hearts.length, running: !!state.raf, still: still }; },
      draws: function () { return drawn; }, fps: FPS, // v1.9.28 점검용
      step: function (sec) { var n = Math.ceil(sec / 0.05); for (var i = 0; i < n; i++) update(0.05); draw(); }, // 점검용
      talk: function (lines, first) { chars.concat([pet]).forEach(function (k) { k.say = ''; k.sayT = 0; }); talk(lines || pick(TALKS), 0, first); }, // 점검용: 이야기 바로 시작
      meet: function () { state.mode = 'wander'; state.modeT = 0; state.cycles = 0; chars.forEach(function (c) { c.busy = 0; c.react = ''; }); }, // 점검용: 다음 차례에 만나기
      destroy: function () {
        state.alive = false; pause();
        if (io) io.disconnect(); if (ro) ro.disconnect();
        root.document.removeEventListener('visibilitychange', onVis);
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
        if (bcan.parentNode) bcan.parentNode.removeChild(bcan);
      },
      el: el
    };
    size();
    draw();
    run();
    return api;
  }

  /* v1.9.40: 프로필 기본 사진 — 서 있는 모습의 머리·어깨를 잘라 동그란 바탕 위에 그린 PNG(data URL).
     화면에만 쓴다(보드에 넣지 않는다). 사람마다 한 번만 만들어 기억한다. */
  var FACE_BG = { '모고도리': '#dfe9ff', '도리': '#ffe3ea' };
  var faceCache = {};
  function face(who, size) {
    who = who === '도리' ? '도리' : '모고도리';
    size = Math.max(16, Math.min(512, Math.round(size || 96)));
    var key = who + '|' + size;
    if (faceCache[key]) return faceCache[key];
    var url = '';
    try {
      var g = paint(who, { pose: 'idle', frame: 0, look: 0 });
      var c = root.document.createElement('canvas');
      c.width = c.height = size;
      var x = c.getContext('2d');
      x.fillStyle = FACE_BG[who];
      x.fillRect(0, 0, size, size);
      var box = 27, ox = 0, oy = -2, sc = size / box;   // 머리(0~22줄)와 어깨 조금 · 위로 두 칸 여유
      for (var yy = 0; yy < box; yy++) for (var xx = 0; xx < box; xx++) {
        var col = g[oy + yy] && g[oy + yy][ox + xx];
        if (col) { x.fillStyle = col; x.fillRect(Math.floor(xx * sc), Math.floor(yy * sc), Math.ceil(sc), Math.ceil(sc)); }
      }
      url = c.toDataURL('image/png');
    } catch (e) { url = ''; }
    faceCache[key] = url;
    return url;
  }

  root.DoryCouple = { mount: mount, paint: paint, paintPet: paintPet, face: face, GW: GW, GH: GH, LOOK: LOOK, TALKS: TALKS };
})(typeof window !== 'undefined' ? window : globalThis);

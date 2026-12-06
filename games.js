/* 도리 보드 — 미니게임 (v1.9.4, 그림 다시 그림 v1.9.5)
   탭 하나로 하는 짧은 게임 세 개. 캔버스에 그리고, 점수가 나면 앱(app.js)에 알려 준다.
   점수 저장·겨루기는 app.js(미니게임 구역)와 core.js(gameDayResult 등)가 맡는다.

   쓰는 법:
     var g = DoryGames.create('jump', canvas, { onScore: fn(n), onEnd: fn(n), best: 12 });
     g.tap();      // 시작 전이면 시작, 하는 중이면 그 게임의 탭 동작
     g.destroy();  // 그리기 멈춤
     DoryGames.preview('stack', canvas);  // 목록 카드용 멈춘 그림 한 장
   점검용: opts.manual = true면 스스로 돌지 않고 g.step(ms)로만 움직인다. opts.seed로 같은 판을 다시 만든다.
   게임 화면은 논리 크기 W×H(360×440)로 계산하고, 캔버스 실제 크기에 맞춰 늘려 그린다.
   게임마다 앱 색과 따로 자기 색(낮/밤 두 벌)을 쓴다. 다크 모드면 밤 색. */
(function (root) {
  'use strict';

  var W = 360, H = 440;
  var FONT = 'ui-rounded, "SF Pro Rounded", "Apple SD Gothic Neo", "Noto Sans KR", system-ui, -apple-system, sans-serif';
  var TAU = Math.PI * 2;

  function rng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function isDark() {
    try {
      var d = root.document && root.document.documentElement;
      var th = d && d.getAttribute('data-theme');
      if (th === 'dark') return true;
      if (th === 'light') return false;
      return !!(root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (e) { return false; }
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function hexRgb(h) { var n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function mix(c1, c2, t) {
    var a = hexRgb(c1), b = hexRgb(c2);
    return 'rgb(' + Math.round(lerp(a[0], b[0], t)) + ',' + Math.round(lerp(a[1], b[1], t)) + ',' + Math.round(lerp(a[2], b[2], t)) + ')';
  }
  function ease(t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3); }

  /* ---------- 그리기 도우미 ---------- */
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function heartPath(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.42);
    ctx.bezierCurveTo(x - s * 1.05, y - s * 0.2, x - s * 0.55, y - s * 1.0, x, y - s * 0.45);
    ctx.bezierCurveTo(x + s * 0.55, y - s * 1.0, x + s * 1.05, y - s * 0.2, x, y + s * 0.42);
    ctx.closePath();
  }
  function vgrad(ctx, y0, y1, stops) {
    var g = ctx.createLinearGradient(0, y0, 0, y1);
    stops.forEach(function (s, i) { g.addColorStop(i / (stops.length - 1), s); });
    return g;
  }
  function text(ctx, str, x, y, size, color, weight, align) {
    ctx.font = (weight || 800) + ' ' + size + 'px ' + FONT;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }
  /* 점수: 흰 숫자 + 부드러운 테두리, 바뀔 때 톡 튀어 오름 */
  function drawScore(ctx, n, pop, y) {
    var k = 1 + 0.35 * pop;
    ctx.save();
    ctx.translate(W / 2, y || 62);
    ctx.scale(k, k);
    ctx.font = '900 52px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(40, 20, 40, .22)';
    ctx.strokeText(String(n), 0, 3);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(n), 0, 0);
    ctx.restore();
  }
  function drawStar(ctx, x, y, r) {
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
      if (i) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
  }

  /* ---------- 효과: 조각(파티클) · 떠오르는 글자 · 화면 흔들림 · 번쩍임 ---------- */
  function makeFx(R) {
    var fx = { parts: [], pops: [], shake: 0, flash: 0, flashColor: '#ffffff' };
    fx.burst = function (x, y, n, o) {
      o = o || {};
      for (var i = 0; i < n; i++) {
        var a = (o.angle !== undefined ? o.angle : -Math.PI / 2) + (R() - 0.5) * (o.spread !== undefined ? o.spread : TAU);
        var sp = (o.speed || 160) * (0.45 + R() * 0.75);
        var life = (o.life || 0.7) * (0.6 + R() * 0.6);
        fx.parts.push({
          x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: o.gravity !== undefined ? o.gravity : 500,
          life: life, max: life, size: (o.size || 4) * (0.6 + R() * 0.8),
          color: o.colors ? o.colors[Math.floor(R() * o.colors.length)] : (o.color || '#fff'),
          shape: o.shape || 'circle', rot: R() * TAU, vr: (R() - 0.5) * 8
        });
      }
    };
    fx.pop = function (str, x, y, o) {
      o = o || {};
      fx.pops.push({ t: str, x: x, y: y, life: o.life || 0.9, max: o.life || 0.9, size: o.size || 22, color: o.color || '#fff', rise: o.rise || 46 });
    };
    fx.update = function (dt) {
      for (var i = fx.parts.length - 1; i >= 0; i--) {
        var p = fx.parts[i];
        p.life -= dt;
        if (p.life <= 0) { fx.parts.splice(i, 1); continue; }
        p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        p.vx *= 1 - 1.2 * dt;
      }
      for (var j = fx.pops.length - 1; j >= 0; j--) { fx.pops[j].life -= dt; if (fx.pops[j].life <= 0) fx.pops.splice(j, 1); }
      fx.shake = Math.max(0, fx.shake - dt * 2.4);
      fx.flash = Math.max(0, fx.flash - dt * 2.2);
    };
    fx.drawParts = function (ctx) {
      fx.parts.forEach(function (p) {
        var a = clamp(p.life / p.max, 0, 1);
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        if (p.shape === 'heart') { heartPath(ctx, p.x, p.y, p.size); ctx.fill(); }
        else if (p.shape === 'star') { drawStar(ctx, p.x, p.y, p.size); ctx.fill(); }
        else { ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * a), 0, TAU); ctx.fill(); }
      });
      ctx.globalAlpha = 1;
    };
    fx.drawPops = function (ctx) {
      fx.pops.forEach(function (p) {
        var k = 1 - p.life / p.max;
        ctx.save();
        ctx.globalAlpha = clamp(p.life / p.max * 1.6, 0, 1);
        var sc = k < 0.15 ? 0.6 + k / 0.15 * 0.5 : 1.1 - Math.min(0.1, (k - 0.15));
        ctx.translate(p.x, p.y - ease(k) * p.rise);
        ctx.scale(sc, sc);
        ctx.font = '900 ' + p.size + 'px ' + FONT;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round'; ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(40, 20, 40, .28)';
        ctx.strokeText(p.t, 0, 2);
        ctx.fillStyle = p.color; ctx.fillText(p.t, 0, 0);
        ctx.restore();
      });
    };
    fx.applyShake = function (ctx) {
      if (fx.shake <= 0) return;
      var m = fx.shake * fx.shake * 9;
      ctx.translate((R() - 0.5) * m, (R() - 0.5) * m);
    };
    fx.drawFlash = function (ctx) {
      if (fx.flash <= 0) return;
      ctx.globalAlpha = fx.flash * 0.5;
      ctx.fillStyle = fx.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    };
    return fx;
  }

  /* ---------- v1.9.18: 도트 고슴도치(couple.js의 펫 그림을 그대로) ----------
     DoryCouple.paintPet(24×17칸)을 작은 캔버스로 한 번 칠해 두고, 게임에서는 확대해서 찍는다(흐림 끔).
     pose: 'walk'(frame 0/1) · 'idle' · 'happy' · 'ball'(frame 0~7, 몸을 만 공).
     couple.js가 없으면(점검용 node 등) null → 부르는 쪽이 옛 벡터 그림으로 그린다. */
  var dotCache = {};
  function dotSprite(pose, frame, blink) {
    var key = pose + '|' + (frame || 0) + '|' + (blink ? 1 : 0);
    if (key in dotCache) return dotCache[key];
    var spr = null;
    try {
      var DC = root.DoryCouple;
      if (DC && DC.paintPet && root.document) {
        var g = DC.paintPet({ pose: pose, frame: frame || 0, blink: !!blink });
        spr = root.document.createElement('canvas');
        spr.height = g.length; spr.width = g[0].length;
        var x = spr.getContext('2d');
        for (var j = 0; j < g.length; j++) for (var i = 0; i < g[j].length; i++) if (g[j][i]) { x.fillStyle = g[j][i]; x.fillRect(i, j, 1, 1); }
      }
    } catch (e) { spr = null; }
    dotCache[key] = spr;
    return spr;
  }
  /* 몸 가운데(x, y), 반지름 r 정도 크기로. 발끝이 y + r 근처. 그렸으면 true */
  function drawDot(ctx, x, y, r, pose, frame, blink, o) {
    var spr = dotSprite(pose, frame, blink);
    if (!spr) return false;
    o = o || {};
    var q = r * 2.9 / 22; // 몸통 22칸 ≈ 지름 2.9r
    ctx.save();
    ctx.translate(x, y);
    if (o.rot) ctx.rotate(o.rot);
    ctx.scale(o.sx || 1, o.sy || 1);
    var sm = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(spr, -12 * q, -8.6 * q, spr.width * q, spr.height * q);
    ctx.imageSmoothingEnabled = sm;
    ctx.restore();
    return true;
  }

  /* =====================================================================
     1) 도리 점프 — 탭하면 점프, 굴러오는 밤송이를 넘는다
     ===================================================================== */
  function makeJump(R, night) {
    var GROUND = H - 92, PX = 84, PR = 19, G = 2300, JV = -800;
    var P = night ? {
      sky: ['#151a3d', '#2d2656', '#5b3a6b'], sun: '#fff4d6', glow: 'rgba(255, 240, 200, .18)',
      far: '#2a2950', mid: '#3a2d5c', near: '#4b3365', grass: '#3d8a6a', grassDark: '#2c6a51', dirt: '#5a3f3a', dirtDark: '#4a3330', cloud: 'rgba(255,255,255,.08)'
    } : {
      sky: ['#7cc4ff', '#bfe0ff', '#ffe3ec'], sun: '#fff6c9', glow: 'rgba(255, 236, 160, .45)',
      far: '#b9c9ff', mid: '#f3b8d4', near: '#ee9cc0', grass: '#7fd38e', grassDark: '#5cb873', dirt: '#f2c597', dirtDark: '#e3ab79', cloud: 'rgba(255,255,255,.9)'
    };
    var fx = makeFx(R);
    var s = { y: GROUND - PR, vy: 0, obs: [], speed: 250, next: 360, score: 0, t: 0, dist: 0, clouds: [], stars: [], squash: 0, air: false, pop: 0 };
    for (var i = 0; i < 5; i++) s.clouds.push({ x: R() * W, y: 40 + R() * 130, w: 44 + R() * 56 });
    for (var k = 0; k < 40; k++) s.stars.push({ x: R() * W, y: R() * GROUND * 0.7, r: 0.6 + R() * 1.4, tw: R() * TAU });
    function spawn() {
      var r = 13 + R() * 8;
      s.obs.push({ x: W + r + 10, r: r, spin: 0, passed: false });
      if (s.score >= 6 && R() < 0.22) s.obs.push({ x: W + r * 3.1 + 10, r: 11 + R() * 4, spin: 0, passed: false });
      s.next = (210 + R() * 230) * (0.85 + s.speed / 900);
    }
    function hills(ctx, color, base, amp, freq, scroll) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (var x = 0; x <= W + 10; x += 10) {
        var u = (x + scroll) * freq;
        ctx.lineTo(x, base - amp * (0.55 * Math.sin(u) + 0.3 * Math.sin(u * 2.3 + 1.7) + 0.15 * Math.sin(u * 5.1)));
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();
    }
    function hedgehog(ctx, x, y, r) {
      // 땅 그림자(높이 뛰면 작고 옅게)
      var hgt = clamp((GROUND - PR - y) / 140, 0, 1);
      ctx.fillStyle = 'rgba(40, 20, 30, ' + (0.22 * (1 - hgt * 0.7)) + ')';
      ctx.beginPath(); ctx.ellipse(x + 2, GROUND + 2, r * (1.1 - hgt * 0.5), r * 0.28 * (1 - hgt * 0.5), 0, 0, TAU); ctx.fill();
      ctx.save();
      ctx.translate(x, y + r);
      var sq = s.squash; // +: 눌림, -: 늘어남
      ctx.scale(1 + sq * 0.22, 1 - sq * 0.22);
      ctx.rotate(s.air ? clamp(s.vy / 2600, -0.25, 0.3) : 0);
      ctx.translate(0, -r);
      // v1.9.18: 도트 고슴도치(달릴 땐 걷기 두 장, 뛰면 웃는 얼굴, 부딪히면 공처럼 말림)
      var dotPose = s.dead ? 'ball' : (s.air ? 'happy' : 'walk');
      if (drawDot(ctx, 0, 0, r, dotPose, dotPose === 'walk' ? Math.floor(s.t * 12) % 2 : (dotPose === 'ball' ? Math.floor(s.t * 14) % 8 : 0), false)) { ctx.restore(); return; }
      // 가시(등)
      var sg = ctx.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.2, 0, 0, r * 1.5);
      sg.addColorStop(0, '#a87650'); sg.addColorStop(1, '#6b4426');
      ctx.fillStyle = sg;
      ctx.beginPath();
      var n = 13;
      for (var i = 0; i <= n; i++) {
        var a = Math.PI * (0.88 + 1.24 * i / n);
        var rr = i % 2 ? r * 1.42 : r * 1.0;
        var px = Math.cos(a) * rr - r * 0.15, py = Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
      // 몸
      var bg = ctx.createRadialGradient(r * 0.2, -r * 0.1, r * 0.1, r * 0.1, r * 0.1, r * 1.1);
      bg.addColorStop(0, '#fbe3c2'); bg.addColorStop(1, '#efc697');
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.ellipse(r * 0.28, r * 0.16, r * 0.86, r * 0.76, 0, 0, TAU); ctx.fill();
      // 코
      ctx.fillStyle = '#3a2a2a';
      ctx.beginPath(); ctx.arc(r * 1.1, r * 0.12, r * 0.14, 0, TAU); ctx.fill();
      // 눈 + 반짝
      ctx.beginPath(); ctx.arc(r * 0.55, -r * 0.08, r * 0.13, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(r * 0.59, -r * 0.13, r * 0.05, 0, TAU); ctx.fill();
      // 볼
      ctx.fillStyle = 'rgba(255, 130, 150, .55)';
      ctx.beginPath(); ctx.ellipse(r * 0.48, r * 0.28, r * 0.17, r * 0.11, 0, 0, TAU); ctx.fill();
      // 발
      ctx.fillStyle = '#8a5a36';
      var step = s.air ? 0 : Math.sin(s.t * 22) * r * 0.2;
      ctx.beginPath(); ctx.ellipse(-r * 0.12 + step, r * 0.9, r * 0.2, r * 0.13, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(r * 0.55 - step, r * 0.9, r * 0.2, r * 0.13, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    function chestnut(ctx, o) {
      var cy = GROUND - o.r;
      ctx.fillStyle = 'rgba(40, 20, 30, .18)';
      ctx.beginPath(); ctx.ellipse(o.x, GROUND + 2, o.r * 0.95, o.r * 0.25, 0, 0, TAU); ctx.fill();
      ctx.save();
      ctx.translate(o.x, cy);
      ctx.rotate(o.spin);
      ctx.strokeStyle = night ? '#6f9a45' : '#7fae3f';
      ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      for (var i = 0; i < 16; i++) {
        var a = i / 16 * TAU;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * o.r * 0.72, Math.sin(a) * o.r * 0.72);
        ctx.lineTo(Math.cos(a) * o.r * 1.22, Math.sin(a) * o.r * 1.22);
        ctx.stroke();
      }
      var g = ctx.createRadialGradient(-o.r * 0.3, -o.r * 0.3, o.r * 0.1, 0, 0, o.r);
      g.addColorStop(0, night ? '#9cc35a' : '#b6e06a'); g.addColorStop(1, night ? '#5b8a2f' : '#6fa335');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, o.r * 0.84, 0, TAU); ctx.fill();
      ctx.fillStyle = '#8a4f28';
      ctx.beginPath(); ctx.arc(o.r * 0.12, -o.r * 0.06, o.r * 0.38, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.beginPath(); ctx.arc(o.r * 0.02, -o.r * 0.2, o.r * 0.12, 0, TAU); ctx.fill();
      ctx.restore();
    }
    var dust = night ? 'rgba(220,200,255,.5)' : 'rgba(255,255,255,.95)';
    return {
      fx: fx,
      tap: function () {
        if (!s.air) {
          s.vy = JV; s.air = true; s.squash = -0.9;
          fx.burst(PX - 6, GROUND - 2, 7, { angle: Math.PI, spread: 1.4, speed: 120, gravity: 300, life: 0.45, size: 4, color: dust });
        }
      },
      step: function (dt, ev) {
        s.t += dt;
        s.pop = Math.max(0, s.pop - dt * 4);
        s.vy += G * dt;
        s.y += s.vy * dt;
        if (s.y >= GROUND - PR) {
          if (s.air) {
            s.squash = 0.8;
            fx.burst(PX, GROUND - 2, 8, { angle: -Math.PI / 2, spread: 2.6, speed: 110, gravity: 380, life: 0.4, size: 3.5, color: dust });
          }
          s.y = GROUND - PR; s.vy = 0; s.air = false;
        }
        s.squash *= Math.pow(0.0015, dt);
        var dx = s.speed * dt;
        s.dist += dx;
        s.next -= dx;
        if (s.next <= 0) spawn();
        s.clouds.forEach(function (c) { c.x -= dx * 0.12; if (c.x < -c.w) { c.x = W + c.w; c.y = 40 + R() * 130; } });
        for (var i = s.obs.length - 1; i >= 0; i--) {
          var o = s.obs[i];
          o.x -= dx;
          o.spin -= dx / o.r;
          var oy = GROUND - o.r;
          var ddx = o.x - PX, ddy = oy - s.y;
          if (Math.sqrt(ddx * ddx + ddy * ddy) < o.r + PR - 6) {
            fx.shake = 1; fx.flash = 0.8; fx.flashColor = '#ff6b81';
            fx.burst(PX, s.y, 14, { speed: 220, life: 0.6, size: 4, colors: ['#ffd166', '#ff8fa3', '#fff'], shape: 'star' });
            s.dead = true; ev.end(); return;
          }
          if (!o.passed && o.x + o.r < PX - PR) {
            o.passed = true;
            s.score++; s.pop = 1;
            s.speed = Math.min(570, 250 + s.score * 9);
            fx.pop('+1', PX + 6, s.y - 34, { size: 20, color: '#fff' });
            if (s.score % 10 === 0) {
              fx.pop(s.score + '개 돌파!', W / 2, 128, { size: 24, color: '#ffd166', life: 1.2, rise: 20 });
              fx.burst(W / 2, 120, 22, { speed: 240, life: 0.9, size: 3.5, colors: ['#ffd166', '#ff8fa3', '#9bf6ff', '#fff'], shape: 'star' });
            }
            ev.score(s.score);
          }
          if (o.x < -40) s.obs.splice(i, 1);
        }
        fx.update(dt);
      },
      draw: function (ctx) {
        ctx.save();
        fx.applyShake(ctx);
        ctx.fillStyle = vgrad(ctx, 0, GROUND, P.sky);
        ctx.fillRect(-10, -10, W + 20, H + 20);
        if (night) {
          s.stars.forEach(function (st) {
            ctx.globalAlpha = 0.45 + 0.45 * Math.sin(s.t * 2 + st.tw);
            ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, TAU); ctx.fill();
          });
          ctx.globalAlpha = 1;
        }
        // 해 / 달
        var sx = W - 78, sy = 92;
        var gl = ctx.createRadialGradient(sx, sy, 10, sx, sy, 90);
        gl.addColorStop(0, P.glow); gl.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gl; ctx.fillRect(sx - 100, sy - 100, 200, 200);
        ctx.fillStyle = P.sun; ctx.beginPath(); ctx.arc(sx, sy, 26, 0, TAU); ctx.fill();
        if (night) { ctx.fillStyle = P.sky[0]; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(sx + 11, sy - 7, 22, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; }
        // 구름
        ctx.fillStyle = P.cloud;
        s.clouds.forEach(function (c) {
          ctx.beginPath();
          ctx.arc(c.x, c.y, c.w * 0.22, 0, TAU);
          ctx.arc(c.x + c.w * 0.25, c.y - c.w * 0.12, c.w * 0.26, 0, TAU);
          ctx.arc(c.x + c.w * 0.52, c.y, c.w * 0.2, 0, TAU);
          ctx.fill();
          roundRect(ctx, c.x - c.w * 0.1, c.y - 2, c.w * 0.72, c.w * 0.2, c.w * 0.1); ctx.fill();
        });
        // 언덕 세 겹(멀수록 천천히)
        hills(ctx, P.far, GROUND - 92, 26, 0.012, s.dist * 0.08);
        hills(ctx, P.mid, GROUND - 52, 22, 0.018, s.dist * 0.2);
        hills(ctx, P.near, GROUND - 18, 14, 0.026, s.dist * 0.45);
        // 땅: 흙 + 흘러가는 돌 무늬 + 풀 띠
        ctx.fillStyle = vgrad(ctx, GROUND, H, [P.dirt, P.dirtDark]);
        ctx.fillRect(-10, GROUND, W + 20, H - GROUND + 10);
        ctx.fillStyle = P.dirtDark;
        var off = s.dist % 46;
        for (var x = -off; x < W + 46; x += 46) {
          ctx.beginPath(); ctx.ellipse(x + 10, GROUND + 34, 6, 3, 0, 0, TAU); ctx.fill();
          ctx.beginPath(); ctx.ellipse(x + 32, GROUND + 58, 4, 2.4, 0, 0, TAU); ctx.fill();
        }
        ctx.fillStyle = P.grass;
        ctx.fillRect(-10, GROUND - 2, W + 20, 14);
        ctx.fillStyle = P.grassDark;
        var go = s.dist % 18;
        for (var gx = -go; gx < W + 18; gx += 18) { ctx.beginPath(); ctx.arc(gx + 9, GROUND + 12, 9, 0, Math.PI); ctx.fill(); }
        // 빨라지면 속도선
        if (s.speed > 380) {
          ctx.strokeStyle = 'rgba(255,255,255,' + ((s.speed - 380) / 600) + ')';
          ctx.lineWidth = 2;
          for (var l = 0; l < 6; l++) {
            var ly = 150 + ((l * 53 + s.dist * 0.7) % 170), lx = W - ((s.dist * 1.6 + l * 97) % (W + 80));
            ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 40, ly); ctx.stroke();
          }
        }
        s.obs.forEach(function (o) { chestnut(ctx, o); });
        hedgehog(ctx, PX, s.y, PR);
        fx.drawParts(ctx);
        fx.drawPops(ctx);
        ctx.restore();
        fx.drawFlash(ctx);
      },
      hud: function (ctx) { drawScore(ctx, s.score, s.pop); },
      preview: function () {
        s.obs = [{ x: 200, r: 16, spin: 0.6, passed: false }, { x: 318, r: 13, spin: 1.2, passed: false }];
        s.y = GROUND - PR - 38; s.air = true; s.vy = -200; s.dist = 140;
      },
      score: function () { return s.score; },
      peek: function () { return { y: s.y, ground: GROUND - PR, px: PX, obs: s.obs.map(function (o) { return { x: o.x, r: o.r }; }), speed: s.speed }; }
    };
  }

  /* =====================================================================
     2) 탑 쌓기 — 좌우로 움직이는 블록을 탭해서 떨어뜨린다. 겹친 만큼만 남는다
     ===================================================================== */
  function makeStack(R, night) {
    var BH = 26, BASE_Y = H - 70, DEPTH = 9;
    var hue0 = 330 + Math.floor(R() * 40);
    var fx = makeFx(R);
    // [아래층 하늘, 높은 하늘] — 높이 올라갈수록 저녁·밤으로
    var SKY = night ? [['#1d1b3f', '#3b2a5e', '#6b3f72'], ['#0d1030', '#1d1b4a', '#3b2a5e']]
                    : [['#9ad0ff', '#cfe6ff', '#ffe1ec'], ['#3b3f8f', '#7a5bb0', '#f4a6c6']];
    var s = {
      blocks: [{ x: (W - 190) / 2, w: 190 }],
      mov: { x: 0, w: 190, dir: 1 },
      speed: 170, score: 0, cam: 0, camT: 0, falls: [], combo: 0, t: 0, pop: 0, ripples: [],
      clouds: [], stars: []
    };
    for (var i = 0; i < 8; i++) s.clouds.push({ x: R() * W, wy: 120 + i * 260 + R() * 120, w: 50 + R() * 60, v: 6 + R() * 10 });
    for (var k = 0; k < 60; k++) s.stars.push({ x: R() * W, y: R() * H, r: 0.6 + R() * 1.3, tw: R() * TAU });
    function hsl(i, l) { return 'hsl(' + ((hue0 + i * 9) % 360) + ', 78%, ' + (l || 66) + '%)'; }
    function yOf(i) { return BASE_Y - (i + 1) * BH; }
    /* 블록 한 장: 앞면(그라데이션) + 윗면 + 옆면으로 살짝 입체 */
    function slab(ctx, x, y, w, i, alpha) {
      if (w <= 0) return;
      ctx.globalAlpha = alpha === undefined ? 1 : alpha;
      ctx.fillStyle = hsl(i, 82);
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + DEPTH, y - DEPTH * 0.6); ctx.lineTo(x + w + DEPTH, y - DEPTH * 0.6); ctx.lineTo(x + w, y);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = hsl(i, 50);
      ctx.beginPath();
      ctx.moveTo(x + w, y); ctx.lineTo(x + w + DEPTH, y - DEPTH * 0.6); ctx.lineTo(x + w + DEPTH, y + BH - DEPTH * 0.6); ctx.lineTo(x + w, y + BH);
      ctx.closePath(); ctx.fill();
      var g = ctx.createLinearGradient(0, y, 0, y + BH);
      g.addColorStop(0, hsl(i, 70)); g.addColorStop(1, hsl(i, 58));
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, BH);
      ctx.fillStyle = 'rgba(255,255,255,.28)';
      ctx.fillRect(x, y + 2, w, 3);
      ctx.globalAlpha = 1;
    }
    return {
      fx: fx,
      tap: function (ev) {
        var top = s.blocks[s.blocks.length - 1], m = s.mov;
        var l = Math.max(top.x, m.x), r = Math.min(top.x + top.w, m.x + m.w);
        var over = r - l;
        var y = yOf(s.blocks.length);
        if (over <= 0) {
          s.falls.push({ x: m.x, w: m.w, y: y, vy: 0, i: s.blocks.length, rot: 0, vr: (m.x < top.x ? -1 : 1) * 1.5 });
          s.mov = { x: m.x, w: 0, dir: m.dir };
          fx.shake = 0.9;
          ev.end();
          return;
        }
        var nx = l, nw = over;
        if (Math.abs(m.x - top.x) <= 4) {
          nx = top.x; nw = top.w; s.combo++;
          s.ripples.push({ x: nx, y: y, w: nw, t: 0 });
          fx.burst(nx + nw / 2, y + s.cam, 14 + Math.min(10, s.combo * 2), { speed: 200, life: 0.7, size: 3.2, colors: ['#fff', '#ffe08a', hsl(s.blocks.length, 75)], shape: 'star', spread: Math.PI, angle: -Math.PI / 2 });
          fx.pop(s.combo > 1 ? '딱 맞음! ×' + s.combo : '딱 맞음!', W / 2, 112, { size: 22, color: '#ffe08a', life: 0.9, rise: 18 });
        } else {
          s.combo = 0;
          if (m.x < top.x) s.falls.push({ x: m.x, w: top.x - m.x, y: y, vy: 0, i: s.blocks.length, rot: 0, vr: -2 });
          else s.falls.push({ x: top.x + top.w, w: m.x + m.w - (top.x + top.w), y: y, vy: 0, i: s.blocks.length, rot: 0, vr: 2 });
        }
        s.blocks.push({ x: nx, w: nw, land: 1 });
        s.score++; s.pop = 1;
        s.speed = Math.min(430, 170 + s.score * 8);
        s.mov = { x: s.score % 2 ? W - nw - DEPTH : 0, w: nw, dir: s.score % 2 ? -1 : 1 };
        s.camT = Math.max(0, (s.blocks.length + 1) * BH - H * 0.46);
        ev.score(s.score);
      },
      step: function (dt) {
        s.t += dt;
        s.pop = Math.max(0, s.pop - dt * 4);
        var m = s.mov;
        m.x += m.dir * s.speed * dt;
        if (m.x + m.w + DEPTH > W) { m.x = W - m.w - DEPTH; m.dir = -1; }
        if (m.x < 0) { m.x = 0; m.dir = 1; }
        s.cam += (s.camT - s.cam) * Math.min(1, dt * 6);
        s.blocks.forEach(function (b) { if (b.land) b.land = Math.max(0, b.land - dt * 5); });
        s.ripples.forEach(function (rp) { rp.t += dt; });
        s.ripples = s.ripples.filter(function (rp) { return rp.t < 0.5; });
        s.clouds.forEach(function (c) { c.x += c.v * dt; if (c.x > W + c.w) c.x = -c.w; });
        for (var i = s.falls.length - 1; i >= 0; i--) {
          var f = s.falls[i];
          f.vy += 1800 * dt; f.y += f.vy * dt; f.rot += f.vr * dt;
          if (f.y + s.cam > H + 80) s.falls.splice(i, 1);
        }
        fx.update(dt);
      },
      draw: function (ctx) {
        ctx.save();
        fx.applyShake(ctx);
        var t = clamp(s.cam / 900, 0, 1);
        ctx.fillStyle = vgrad(ctx, 0, H, [mix(SKY[0][0], SKY[1][0], t), mix(SKY[0][1], SKY[1][1], t), mix(SKY[0][2], SKY[1][2], t)]);
        ctx.fillRect(-10, -10, W + 20, H + 20);
        var starA = night ? 0.9 : clamp((s.cam - 300) / 600, 0, 0.9);
        if (starA > 0) {
          s.stars.forEach(function (st) {
            ctx.globalAlpha = starA * (0.5 + 0.5 * Math.sin(s.t * 2 + st.tw));
            ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(st.x, (st.y + s.cam * 0.1) % H, st.r, 0, TAU); ctx.fill();
          });
          ctx.globalAlpha = 1;
        }
        // 구름(탑보다 느리게 따라 내려감)
        ctx.fillStyle = night ? 'rgba(255,255,255,.07)' : 'rgba(255,255,255,.75)';
        s.clouds.forEach(function (c) {
          var cy = BASE_Y - c.wy + s.cam * 0.6;
          if (cy < -40 || cy > H + 40) return;
          ctx.beginPath();
          ctx.arc(c.x, cy, c.w * 0.22, 0, TAU);
          ctx.arc(c.x + c.w * 0.25, cy - c.w * 0.1, c.w * 0.25, 0, TAU);
          ctx.arc(c.x + c.w * 0.5, cy, c.w * 0.2, 0, TAU);
          ctx.fill();
        });
        ctx.save();
        ctx.translate(0, s.cam);
        // 받침(땅)
        ctx.fillStyle = night ? '#2c2448' : '#f6c9d9';
        roundRect(ctx, -20, BASE_Y, W + 40, 200, 26); ctx.fill();
        ctx.fillStyle = night ? '#3a2f5c' : '#ffdbe7';
        roundRect(ctx, 20, BASE_Y + 6, W - 40, 12, 6); ctx.fill();
        var top = s.blocks[s.blocks.length - 1];
        s.blocks.forEach(function (b, i) {
          var land = b.land || 0;
          ctx.save();
          if (land && i === s.blocks.length - 1) { ctx.translate(b.x + b.w / 2, yOf(i) + BH); ctx.scale(1 + land * 0.05, 1 - land * 0.12); ctx.translate(-(b.x + b.w / 2), -(yOf(i) + BH)); }
          slab(ctx, b.x, yOf(i), b.w, i);
          ctx.restore();
        });
        s.ripples.forEach(function (rp) {
          var k = rp.t / 0.5;
          ctx.strokeStyle = 'rgba(255,255,255,' + (1 - k) + ')';
          ctx.lineWidth = 3;
          roundRect(ctx, rp.x - k * 18, rp.y - k * 12, rp.w + k * 36, BH + k * 24, 8); ctx.stroke();
        });
        s.falls.forEach(function (f) {
          ctx.save();
          ctx.translate(f.x + f.w / 2, f.y + BH / 2);
          ctx.rotate(f.rot);
          ctx.translate(-(f.x + f.w / 2), -(f.y + BH / 2));
          slab(ctx, f.x, f.y, f.w, f.i, 0.9);
          ctx.restore();
        });
        // 움직이는 블록 + 맞출 자리 안내선
        var m = s.mov, my = yOf(s.blocks.length);
        if (m.w > 0) {
          ctx.strokeStyle = 'rgba(255,255,255,.6)';
          ctx.setLineDash([4, 5]); ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(top.x, my - 6); ctx.lineTo(top.x, my + BH);
          ctx.moveTo(top.x + top.w, my - 6); ctx.lineTo(top.x + top.w, my + BH);
          ctx.stroke(); ctx.setLineDash([]);
          slab(ctx, m.x, my - Math.abs(Math.sin(s.t * 3)) * 3, m.w, s.blocks.length);
        }
        ctx.restore();
        fx.drawParts(ctx);
        fx.drawPops(ctx);
        ctx.restore();
        fx.drawFlash(ctx);
      },
      hud: function (ctx) { drawScore(ctx, s.score, s.pop); },
      preview: function () {
        var x = (W - 170) / 2;
        s.blocks = [{ x: (W - 190) / 2, w: 190 }];
        for (var i = 0; i < 6; i++) s.blocks.push({ x: x + (i % 2 ? 6 : -4) + i * 4, w: 170 - i * 8 });
        s.mov = { x: 40, w: 128, dir: 1 };
        s.cam = s.camT = Math.max(0, (s.blocks.length + 1) * BH - H * 0.46);
      },
      score: function () { return s.score; },
      peek: function () { var t = s.blocks[s.blocks.length - 1]; return { topX: t.x, topW: t.w, movX: s.mov.x, movW: s.mov.w }; }
    };
  }

  /* =====================================================================
     3) 하트 타이밍 — 오가는 하트가 칸 안에 있을 때 탭. 세 번 놓치면 끝
     ===================================================================== */
  function makeTap(R, night) {
    var TX = 34, TW = W - 68, TY = H * 0.56;
    var P = night ? { bg: ['#2a1238', '#3d1a4a', '#1a1230'], track: '#2b1d3a', trackLine: 'rgba(255,255,255,.1)', zone: ['#ff8fb8', '#c77dff'], heart: '#ff5c8a', bokeh: 'rgba(255,150,200,.10)', hint: 'rgba(255,255,255,.55)' }
                  : { bg: ['#ffd6ea', '#f3d0ff', '#ffe9f2'], track: '#ffffff', trackLine: 'rgba(160,60,110,.12)', zone: ['#ff8fb8', '#c77dff'], heart: '#ff4d7d', bokeh: 'rgba(255,255,255,.55)', hint: 'rgba(120,40,90,.55)' };
    var fx = makeFx(R);
    var s = { p: 0, dir: 1, speed: 0.6, zc: 0.5, zw: 0.24, lives: 3, score: 0, hit: 0, miss: 0, t: 0, pop: 0, combo: 0, trail: [], lost: -1, lostT: 0, bokeh: [] };
    for (var i = 0; i < 16; i++) s.bokeh.push({ x: R() * W, y: R() * H, r: 6 + R() * 18, v: 8 + R() * 18, heart: R() < 0.5 });
    function newZone() {
      s.zw = Math.max(0.07, s.zw * 0.93);
      var c;
      do { c = s.zw / 2 + R() * (1 - s.zw); } while (Math.abs(c - s.p) < 0.18);
      s.zc = c;
    }
    return {
      fx: fx,
      tap: function (ev) {
        var d = Math.abs(s.p - s.zc), hx = TX + s.p * TW;
        if (d <= s.zw / 2 + 0.008) {
          s.score++; s.hit = 0.3; s.pop = 1; s.combo++;
          s.speed = Math.min(1.7, 0.6 + s.score * 0.045);
          var perfect = d <= s.zw * 0.18;
          fx.burst(hx, TY, perfect ? 16 : 10, { speed: perfect ? 230 : 170, life: 0.75, size: perfect ? 6 : 5, colors: ['#ff4d7d', '#ff8fb8', '#ffd1e3', '#fff'], shape: 'heart', gravity: 260 });
          fx.pop(perfect ? '완벽해요!' : '+1', hx, TY - 46, { size: perfect ? 22 : 20, color: perfect ? '#ffe08a' : '#fff' });
          if (s.combo > 0 && s.combo % 5 === 0) fx.pop(s.combo + '연속!', W / 2, 176, { size: 24, color: '#ffe08a', life: 1.1, rise: 16 });
          newZone();
          ev.score(s.score);
        } else {
          s.lives--; s.miss = 0.45; s.combo = 0; s.lost = s.lives; s.lostT = 0.6;
          fx.shake = 0.8; fx.flash = 0.7; fx.flashColor = '#ff3b5c';
          fx.pop('앗!', hx, TY - 46, { size: 22, color: '#fff' });
          if (s.lives <= 0) ev.end();
        }
      },
      step: function (dt) {
        s.t += dt;
        s.pop = Math.max(0, s.pop - dt * 4);
        s.p += s.dir * s.speed * dt;
        if (s.p > 1) { s.p = 2 - s.p; s.dir = -1; }
        if (s.p < 0) { s.p = -s.p; s.dir = 1; }
        s.trail.unshift(s.p); if (s.trail.length > 7) s.trail.pop();
        s.hit = Math.max(0, s.hit - dt);
        s.miss = Math.max(0, s.miss - dt);
        s.lostT = Math.max(0, s.lostT - dt);
        s.bokeh.forEach(function (b) { b.y -= b.v * dt; if (b.y < -30) { b.y = H + 30; b.x = R() * W; } });
        fx.update(dt);
      },
      draw: function (ctx) {
        ctx.save();
        fx.applyShake(ctx);
        ctx.fillStyle = vgrad(ctx, 0, H, P.bg);
        ctx.fillRect(-10, -10, W + 20, H + 20);
        ctx.fillStyle = P.bokeh;
        s.bokeh.forEach(function (b) { if (b.heart) { heartPath(ctx, b.x, b.y, b.r * 0.7); ctx.fill(); } else { ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.6, 0, TAU); ctx.fill(); } });
        // 목숨 하트 셋(잃으면 흔들리며 회색)
        for (var i = 0; i < 3; i++) {
          var lx = W / 2 - 40 + i * 40, ly = 128;
          var alive = i < s.lives;
          ctx.save();
          if (i === s.lost && s.lostT > 0) { var k = s.lostT / 0.6; ctx.translate(lx, ly); ctx.rotate(Math.sin(k * 30) * 0.3 * k); ctx.scale(1 + k * 0.4, 1 + k * 0.4); ctx.translate(-lx, -ly); }
          ctx.fillStyle = alive ? '#ff4d7d' : (night ? 'rgba(255,255,255,.14)' : 'rgba(150,80,120,.18)');
          if (alive) { ctx.shadowColor = 'rgba(255,77,125,.45)'; ctx.shadowBlur = 10; }
          heartPath(ctx, lx, ly, 15); ctx.fill();
          ctx.shadowBlur = 0;
          if (alive) { ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.ellipse(lx - 6, ly - 6, 3.5, 2.4, -0.6, 0, TAU); ctx.fill(); }
          ctx.restore();
        }
        // 길(트랙)
        ctx.save();
        ctx.shadowColor = night ? 'rgba(0,0,0,.4)' : 'rgba(170,60,120,.18)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
        ctx.fillStyle = P.track;
        roundRect(ctx, TX - 12, TY - 34, TW + 24, 68, 34); ctx.fill();
        ctx.restore();
        ctx.strokeStyle = P.trackLine; ctx.lineWidth = 2;
        for (var tk = 1; tk < 10; tk++) { var tx = TX + TW * tk / 10; ctx.beginPath(); ctx.moveTo(tx, TY - 6); ctx.lineTo(tx, TY + 6); ctx.stroke(); }
        // 칸(맞출 곳) — 빛나는 띠
        var zx = TX + (s.zc - s.zw / 2) * TW, zw = s.zw * TW;
        var zg = ctx.createLinearGradient(zx, 0, zx + zw, 0);
        zg.addColorStop(0, s.hit > 0 ? '#5ee6a8' : P.zone[0]); zg.addColorStop(1, s.hit > 0 ? '#3ccf8e' : P.zone[1]);
        ctx.save();
        ctx.shadowColor = s.hit > 0 ? 'rgba(60,207,142,.7)' : 'rgba(255,120,180,.6)';
        ctx.shadowBlur = 14 + 6 * Math.sin(s.t * 6);
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = zg;
        roundRect(ctx, zx, TY - 26, zw, 52, 22); ctx.fill();
        ctx.restore();
        ctx.fillStyle = 'rgba(255,255,255,.35)';
        roundRect(ctx, zx + 4, TY - 22, Math.max(0, zw - 8), 10, 5); ctx.fill();
        // 꼬리 + 하트
        for (var j = s.trail.length - 1; j >= 1; j--) {
          ctx.globalAlpha = 0.18 * (1 - j / s.trail.length);
          ctx.fillStyle = P.heart;
          heartPath(ctx, TX + s.trail[j] * TW, TY + 2, 22); ctx.fill();
        }
        ctx.globalAlpha = 1;
        var hx = TX + s.p * TW, sc = 24 + (s.hit > 0 ? 10 * s.hit / 0.3 : 0) + Math.sin(s.t * 10) * 1.2;
        ctx.save();
        ctx.shadowColor = 'rgba(255,60,110,.6)'; ctx.shadowBlur = 16;
        var hg = ctx.createRadialGradient(hx - 6, TY - 8, 2, hx, TY, sc * 1.2);
        hg.addColorStop(0, '#ff8fb0'); hg.addColorStop(1, P.heart);
        ctx.fillStyle = hg;
        heartPath(ctx, hx, TY + 2, sc); ctx.fill();
        ctx.restore();
        ctx.fillStyle = 'rgba(255,255,255,.7)';
        ctx.beginPath(); ctx.ellipse(hx - sc * 0.38, TY - sc * 0.38, sc * 0.18, sc * 0.11, -0.6, 0, TAU); ctx.fill();
        text(ctx, s.combo >= 2 ? s.combo + '연속 성공 중' : '칸 안에서 탭!', W / 2, TY + 70, 14, P.hint, 700);
        fx.drawParts(ctx);
        fx.drawPops(ctx);
        ctx.restore();
        fx.drawFlash(ctx);
      },
      hud: function (ctx) { drawScore(ctx, s.score, s.pop); },
      preview: function () { s.p = 0.62; s.zc = 0.66; s.zw = 0.2; s.trail = [0.62, 0.6, 0.58, 0.56, 0.54]; },
      score: function () { return s.score; },
      peek: function () { return { p: s.p, zc: s.zc, zw: s.zw, lives: s.lives }; }
    };
  }

  /* ---------- v1.9.18: 새 게임들이 함께 쓰는 고슴도치(옆모습, 오른쪽을 봄) ----------
     o: { rot, sx, sy(눌림·늘어남 배율), step(발 흔들림 -1~1), blink(0~1), cheek } */
  function drawHog(ctx, x, y, r, o) {
    o = o || {};
    if (drawDot(ctx, x, y, r, o.pose || 'idle', o.frame || 0, o.blink, o)) return; // 도트 그림이 있으면 그것으로
    ctx.save();
    ctx.translate(x, y);
    if (o.rot) ctx.rotate(o.rot);
    ctx.scale(o.sx || 1, o.sy || 1);
    var sg = ctx.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.2, 0, 0, r * 1.5);
    sg.addColorStop(0, '#a87650'); sg.addColorStop(1, '#6b4426');
    ctx.fillStyle = sg;
    ctx.beginPath();
    var n = 13;
    for (var i = 0; i <= n; i++) {
      var a = Math.PI * (0.88 + 1.24 * i / n);
      var rr = i % 2 ? r * 1.42 : r * 1.0;
      var px = Math.cos(a) * rr - r * 0.15, py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
    var bg = ctx.createRadialGradient(r * 0.2, -r * 0.1, r * 0.1, r * 0.1, r * 0.1, r * 1.1);
    bg.addColorStop(0, '#fbe3c2'); bg.addColorStop(1, '#efc697');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.ellipse(r * 0.28, r * 0.16, r * 0.86, r * 0.76, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#3a2a2a';
    ctx.beginPath(); ctx.arc(r * 1.1, r * 0.12, r * 0.14, 0, TAU); ctx.fill();
    if (o.blink > 0.5) {
      ctx.strokeStyle = '#3a2a2a'; ctx.lineWidth = r * 0.07; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(r * 0.55, -r * 0.1, r * 0.11, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(r * 0.55, -r * 0.08, r * 0.13, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(r * 0.59, -r * 0.13, r * 0.05, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255, 130, 150, ' + (o.cheek || 0.55) + ')';
    ctx.beginPath(); ctx.ellipse(r * 0.48, r * 0.28, r * 0.17, r * 0.11, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#8a5a36';
    var st = (o.step || 0) * r * 0.2;
    ctx.beginPath(); ctx.ellipse(-r * 0.12 + st, r * 0.9, r * 0.2, r * 0.13, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(r * 0.55 - st, r * 0.9, r * 0.2, r * 0.13, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }
  function cloud(ctx, c) {
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.w * 0.22, 0, TAU);
    ctx.arc(c.x + c.w * 0.25, c.y - c.w * 0.12, c.w * 0.26, 0, TAU);
    ctx.arc(c.x + c.w * 0.52, c.y, c.w * 0.2, 0, TAU);
    ctx.fill();
    roundRect(ctx, c.x - c.w * 0.1, c.y - 2, c.w * 0.72, c.w * 0.2, c.w * 0.1); ctx.fill();
  }

  /* =====================================================================
     4) 고슴도치 날기 — 민들레 씨앗을 잡은 고슴도치. 탭할 때마다 바람을 타고 퐁 떠오르고,
        위에서 내려온 덩굴과 아래에서 자란 꽃줄기 사이 틈을 빠져나간다.
     ===================================================================== */
  function makeFly(R, night) {
    var PX = 96, PR = 15, G = 1500, FLAP = -430, GAP0 = 168, GROUND = H - 34;
    var P = night ? {
      sky: ['#131838', '#262457', '#4a3168'], cloud: 'rgba(255,255,255,.07)', far: '#25264d', near: '#2f2b58',
      vine: '#3f8a5f', vineDark: '#2b6646', leaf: '#5cb07c', stem: '#4d9a6a', petal: ['#ff9ec4', '#c9a2ff', '#ffd59e'], ground: '#2c5a48', seed: 'rgba(255,255,255,.9)'
    } : {
      sky: ['#8fd3ff', '#c9ecff', '#fff1d6'], cloud: 'rgba(255,255,255,.92)', far: '#cfe8c8', near: '#b2dcae',
      vine: '#5fae5a', vineDark: '#468f43', leaf: '#8ad37a', stem: '#6bbd62', petal: ['#ff8fb3', '#b79cff', '#ffc66b'], ground: '#88cc7a', seed: '#ffffff'
    };
    var fx = makeFx(R);
    var s = { y: H * 0.42, vy: 0, t: 0, dist: 0, score: 0, pop: 0, cols: [], next: 120, clouds: [], stars: [], puff: 0, dead: false, speed: 150 };
    for (var i = 0; i < 5; i++) s.clouds.push({ x: R() * W, y: 40 + R() * 200, w: 40 + R() * 50 });
    for (var k = 0; k < 40; k++) s.stars.push({ x: R() * W, y: R() * H * 0.8, r: 0.6 + R() * 1.3, tw: R() * TAU });
    function gap() { return Math.max(112, GAP0 - s.score * 2.6); }
    function spawn() {
      var g = gap(), top = 70 + R() * (GROUND - 70 - g - 60);
      s.cols.push({ x: W + 30, top: top, g: g, passed: false, sway: R() * TAU, flower: Math.floor(R() * 3) });
      s.next = 190 + R() * 40;
    }
    function vine(ctx, x, len, sway) {
      // 위에서 늘어진 덩굴: 굵은 줄기 + 번갈아 붙은 잎
      var w = 26;
      ctx.fillStyle = P.vineDark;
      roundRect(ctx, x - w / 2, -20, w, len + 20, 12); ctx.fill();
      ctx.fillStyle = P.vine;
      roundRect(ctx, x - w / 2 + 3, -20, w - 9, len + 18, 10); ctx.fill();
      ctx.fillStyle = P.leaf;
      for (var y = 20; y < len - 6; y += 30) {
        var side = (Math.floor(y / 30) % 2) ? 1 : -1, a = Math.sin(s.t * 2 + sway + y * 0.05) * 0.2;
        ctx.save(); ctx.translate(x + side * w * 0.45, y); ctx.rotate(side * 0.7 + a);
        ctx.beginPath(); ctx.ellipse(side * 9, 0, 11, 5.5, 0, 0, TAU); ctx.fill(); ctx.restore();
      }
      // 끝에 둥근 잎 뭉치
      ctx.fillStyle = P.leaf;
      ctx.beginPath(); ctx.arc(x - 8, len, 10, 0, TAU); ctx.arc(x + 8, len + 2, 10, 0, TAU); ctx.arc(x, len + 9, 10, 0, TAU); ctx.fill();
    }
    function stem(ctx, x, y0, fl) {
      // 아래에서 자란 꽃줄기 + 꼭대기 큰 꽃
      var w = 24;
      ctx.fillStyle = P.vineDark;
      roundRect(ctx, x - w / 2, y0 + 10, w, H - y0, 12); ctx.fill();
      ctx.fillStyle = P.stem;
      roundRect(ctx, x - w / 2 + 3, y0 + 10, w - 9, H - y0, 10); ctx.fill();
      var c = P.petal[fl];
      ctx.fillStyle = c;
      for (var i = 0; i < 6; i++) { var a = i / 6 * TAU + s.t * 0.4; ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * 13, y0 + 6 + Math.sin(a) * 13, 10, 8, a, 0, TAU); ctx.fill(); }
      ctx.fillStyle = '#ffe27a';
      ctx.beginPath(); ctx.arc(x, y0 + 6, 9, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      ctx.beginPath(); ctx.arc(x - 3, y0 + 3, 3, 0, TAU); ctx.fill();
    }
    function dandelion(ctx, x, y) {
      // 고슴도치가 두 손으로 잡은 민들레 씨앗(바람을 타면 살짝 부풀었다가 돌아온다)
      var k = 1 + s.puff * 0.25;
      ctx.strokeStyle = night ? 'rgba(255,255,255,.7)' : '#d9c9a8'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 2, y - 30); ctx.stroke();
      ctx.save(); ctx.translate(x + 2, y - 34); ctx.scale(k, k);
      ctx.strokeStyle = P.seed; ctx.lineWidth = 1.3;
      for (var i = 0; i < 14; i++) {
        var a = -Math.PI + i / 13 * Math.PI;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 17, Math.sin(a) * 15); ctx.stroke();
        ctx.fillStyle = P.seed; ctx.beginPath(); ctx.arc(Math.cos(a) * 17, Math.sin(a) * 15, 2.2, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = night ? '#e8dcc0' : '#c9b48a';
      ctx.beginPath(); ctx.arc(0, 0, 3, 0, TAU); ctx.fill();
      ctx.restore();
    }
    return {
      fx: fx,
      tap: function () {
        if (s.dead) return;
        s.vy = FLAP; s.puff = 1;
        fx.burst(PX - 10, s.y + 10, 5, { angle: Math.PI * 0.75, spread: 0.9, speed: 90, gravity: 60, life: 0.6, size: 2.6, color: P.seed });
      },
      step: function (dt, ev) {
        s.t += dt;
        s.pop = Math.max(0, s.pop - dt * 4);
        s.puff = Math.max(0, s.puff - dt * 3);
        if (!s.dead) {
          s.vy = Math.min(560, s.vy + G * dt);
          s.y += s.vy * dt;
          var dx = s.speed * dt;
          s.dist += dx; s.next -= dx;
          if (s.next <= 0) spawn();
          s.clouds.forEach(function (c) { c.x -= dx * 0.2; if (c.x < -c.w) { c.x = W + c.w; c.y = 40 + R() * 200; } });
          var hit = s.y - PR < 4 || s.y + PR > GROUND;
          for (var i = s.cols.length - 1; i >= 0; i--) {
            var c = s.cols[i];
            c.x -= dx;
            if (Math.abs(c.x - PX) < 13 + PR - 4 && (s.y - PR + 5 < c.top + 10 || s.y + PR - 5 > c.top + c.g)) hit = true;
            if (!c.passed && c.x + 13 < PX - PR) {
              c.passed = true; s.score++; s.pop = 1;
              s.speed = Math.min(240, 150 + s.score * 3);
              fx.pop('+1', PX + 4, s.y - 36, { size: 20 });
              fx.burst(c.x + 12, c.top + c.g / 2, 8, { speed: 120, life: 0.7, size: 4, colors: P.petal, shape: 'heart', gravity: 120 });
              if (s.score % 10 === 0) fx.pop(s.score + '개 통과!', W / 2, 128, { size: 24, color: '#ffd166', life: 1.2, rise: 20 });
              ev.score(s.score);
            }
            if (c.x < -40) s.cols.splice(i, 1);
          }
          if (hit) {
            s.dead = true; s.vy = -260;
            fx.shake = 1; fx.flash = 0.8; fx.flashColor = '#ff6b81';
            fx.burst(PX, s.y, 18, { speed: 200, life: 0.9, size: 3, color: P.seed, gravity: 40 });
            ev.end();
          }
        } else {
          s.vy += G * dt; s.y = Math.min(GROUND - PR, s.y + s.vy * dt);
        }
        fx.update(dt);
      },
      draw: function (ctx) {
        ctx.save();
        fx.applyShake(ctx);
        ctx.fillStyle = vgrad(ctx, 0, H, P.sky);
        ctx.fillRect(-10, -10, W + 20, H + 20);
        if (night) {
          s.stars.forEach(function (st) { ctx.globalAlpha = 0.4 + 0.4 * Math.sin(s.t * 2 + st.tw); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, TAU); ctx.fill(); });
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = P.cloud;
        s.clouds.forEach(function (c) { cloud(ctx, c); });
        // 멀리 숲(둥근 나무 줄)
        [[P.far, 0.1, GROUND - 40, 34], [P.near, 0.3, GROUND - 14, 26]].forEach(function (L) {
          ctx.fillStyle = L[0];
          var off = (s.dist * L[1]) % 60;
          for (var x = -off - 30; x < W + 60; x += 60) { ctx.beginPath(); ctx.arc(x, L[2], L[3], Math.PI, 0); ctx.arc(x + 30, L[2] + 6, L[3] * 0.8, Math.PI, 0); ctx.fill(); }
          ctx.fillRect(-10, L[2], W + 20, H);
        });
        s.cols.forEach(function (c) { vine(ctx, c.x, c.top, c.sway); stem(ctx, c.x, c.top + c.g, c.flower); });
        ctx.fillStyle = P.ground;
        ctx.fillRect(-10, GROUND, W + 20, H - GROUND + 10);
        var rot = clamp(s.vy / 900, -0.4, s.dead ? 1.4 : 0.6);
        ctx.save(); ctx.translate(PX, s.y); ctx.rotate(rot * 0.6);
        dandelion(ctx, 0, -PR * 0.5);
        ctx.restore();
        drawHog(ctx, PX, s.y, PR, { rot: s.dead ? 0 : rot * 0.6, step: s.dead ? 0 : Math.sin(s.t * 18), blink: s.dead ? 1 : 0,
          pose: s.dead ? 'ball' : (s.puff > 0.3 ? 'happy' : 'walk'), frame: s.dead ? Math.floor(s.t * 14) % 8 : Math.floor(s.t * 14) % 2 });
        fx.drawParts(ctx);
        fx.drawPops(ctx);
        ctx.restore();
        fx.drawFlash(ctx);
      },
      hud: function (ctx) { drawScore(ctx, s.score, s.pop); },
      preview: function () {
        s.cols = [{ x: 210, top: 120, g: 160, passed: false, sway: 0, flower: 0 }, { x: 400, top: 170, g: 160, passed: false, sway: 1, flower: 1 }];
        s.y = 205; s.vy = -200; s.puff = 0.6; s.dist = 90;
      },
      score: function () { return s.score; },
      peek: function () { return { y: s.y, vy: s.vy, px: PX, r: PR, cols: s.cols.map(function (c) { return { x: c.x, top: c.top, g: c.g }; }) }; }
    };
  }

  /* =====================================================================
     5) 풍선 불기 — 꾹 누르는 동안 풍선이 커진다. 터지기 직전에 손을 떼면 그 크기만큼 점수.
        풍선마다 터지는 크기가 다르고(보이지 않음), 가까워질수록 풍선이 바들바들 떤다.
        터지면 목숨(풍선 셋) 하나. 셋 다 터뜨리면 끝.
     ===================================================================== */
  function makeBalloon(R, night) {
    var BX = W / 2, BY = H * 0.5, MIN = 22, MAXR = 118, MAXN = 10; // v1.9.22: 한 판에 풍선 10개
    var COLORS = ['#ff6f91', '#ffb347', '#7ec8ff', '#b28dff', '#6fd6a8', '#ff8fc7'];
    var P = night ? { bg: ['#1d1636', '#33224f', '#4a2b56'], line: 'rgba(255,255,255,.12)', hint: 'rgba(255,255,255,.6)', pump: '#8b7bb8', pumpDark: '#6a5c96', floor: '#2a2040' }
                  : { bg: ['#fff3c9', '#ffe1ec', '#e7e4ff'], line: 'rgba(120,60,90,.12)', hint: 'rgba(110,50,80,.6)', pump: '#ff9db5', pumpDark: '#e97c98', floor: '#ffd9e4' };
    var fx = makeFx(R);
    var s = { r: MIN, limit: 0, holding: false, color: 0, lives: 3, score: 0, pop: 0, t: 0, got: 0, last: 0, phase: 'idle', float: [], gone: 0, lost: -1, lostT: 0, count: 0 };
    function newBalloon() {
      s.count++;
      s.r = MIN; s.phase = 'idle';
      // 터지는 크기: 처음엔 넉넉하게, 갈수록 들쭉날쭉(70%~100%)
      var lo = s.count < 3 ? 0.82 : 0.66;
      s.limit = MIN + (MAXR - MIN) * (lo + R() * (1 - lo));
      s.color = (s.color + 1 + Math.floor(R() * (COLORS.length - 1))) % COLORS.length;
    }
    newBalloon();
    function pts() { return Math.max(1, Math.round((s.r - MIN) / (MAXR - MIN) * 20)); }
    function balloon(ctx, x, y, r, col, shake, face) {
      var jx = shake ? (R() - 0.5) * shake : 0, jy = shake ? (R() - 0.5) * shake : 0;
      x += jx; y += jy;
      // 끈
      ctx.strokeStyle = night ? 'rgba(255,255,255,.55)' : 'rgba(110,60,80,.5)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x, y + r * 1.12);
      ctx.bezierCurveTo(x - 10, y + r * 1.12 + 26, x + 10, y + r * 1.12 + 44, x, BY + MAXR + 34); ctx.stroke();
      // 몸(살짝 세로로 긴 물방울)
      var g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.1, x, y, r * 1.15);
      g.addColorStop(0, mix(col, '#ffffff', 0.45)); g.addColorStop(1, col);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(x, y, r * 0.92, r * 1.05, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x - r * 0.12, y + r * 1.02); ctx.lineTo(x + r * 0.12, y + r * 1.02); ctx.lineTo(x, y + r * 1.14); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.beginPath(); ctx.ellipse(x - r * 0.4, y - r * 0.48, r * 0.16, r * 0.26, -0.5, 0, TAU); ctx.fill();
      if (face) {
        var k = r / 60, worry = face === 'worry';
        ctx.fillStyle = 'rgba(60,20,40,.75)';
        ctx.beginPath(); ctx.arc(x - 14 * k, y - 4 * k, 4 * k, 0, TAU); ctx.arc(x + 14 * k, y - 4 * k, 4 * k, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(60,20,40,.75)'; ctx.lineWidth = 2.4 * k; ctx.lineCap = 'round';
        ctx.beginPath();
        if (worry) { ctx.ellipse(x, y + 12 * k, 5 * k, 6 * k, 0, 0, TAU); ctx.stroke(); }
        else { ctx.arc(x, y + 6 * k, 8 * k, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); }
        ctx.fillStyle = 'rgba(255,255,255,.35)';
        ctx.beginPath(); ctx.ellipse(x - 22 * k, y + 8 * k, 6 * k, 3.5 * k, 0, 0, TAU); ctx.ellipse(x + 22 * k, y + 8 * k, 6 * k, 3.5 * k, 0, 0, TAU); ctx.fill();
        if (worry) { ctx.fillStyle = '#7ec8ff'; ctx.beginPath(); ctx.ellipse(x + r * 0.62, y - r * 0.35, 4 * k, 6 * k, 0.3, 0, TAU); ctx.fill(); }
      }
    }
    return {
      fx: fx,
      tap: function () { if (s.phase === 'idle') { s.holding = true; s.phase = 'blow'; } },
      release: function (ev) {
        if (s.phase !== 'blow') return;
        s.holding = false;
        var p = pts();
        s.score += p; s.pop = 1; s.got = 1; s.last = p;
        var near = (s.limit - s.r) / (s.limit - MIN) < 0.12;
        fx.pop(near ? '아슬아슬! +' + p : '+' + p, BX, Math.max(140, BY - s.r - 30), { size: near ? 24 : 22, color: near ? '#ffd166' : '#fff', life: 1 });
        fx.burst(BX, BY - s.r, near ? 18 : 10, { speed: 180, life: 0.8, size: 5, colors: [COLORS[s.color], '#ffd166', '#fff'], shape: near ? 'star' : 'heart', gravity: 200 });
        s.float.push({ x: BX, y: BY, r: s.r, c: COLORS[s.color], vy: -40, vx: (R() - 0.5) * 30 });
        s.phase = 'next'; s.gone = 0.55;
        if (ev) ev.score(s.score);
      },
      step: function (dt, ev) {
        s.t += dt;
        s.pop = Math.max(0, s.pop - dt * 4);
        s.lostT = Math.max(0, s.lostT - dt);
        if (s.phase === 'blow') {
          var sp = 46 + s.count * 1.5 + (s.r - MIN) * 0.35; // 커질수록 빨리
          s.r += sp * dt;
          if (s.r >= s.limit) {
            s.lives--; s.lost = s.lives; s.lostT = 0.6;
            fx.shake = 1; fx.flash = 0.8; fx.flashColor = '#ff6b81';
            fx.burst(BX, BY, 26, { speed: 300, life: 0.7, size: 5, color: COLORS[s.color], gravity: 300 });
            fx.pop('펑!', BX, BY, { size: 32, color: '#fff', life: 0.8, rise: 20 });
            s.phase = 'next'; s.gone = 0.8; s.holding = false; s.r = 0;
            if (s.lives <= 0) { ev.end(); return; }
          }
        } else if (s.phase === 'next') {
          s.gone -= dt;
          if (s.gone <= 0) {
            if (s.count >= MAXN) { ev.end(); return; } // 열 개를 다 불었다
            newBalloon();
          }
        }
        s.float.forEach(function (f) { f.vy -= 60 * dt; f.y += f.vy * dt; f.x += f.vx * dt; });
        s.float = s.float.filter(function (f) { return f.y > -f.r * 3; });
        fx.update(dt);
      },
      draw: function (ctx) {
        ctx.save();
        fx.applyShake(ctx);
        ctx.fillStyle = vgrad(ctx, 0, H, P.bg);
        ctx.fillRect(-10, -10, W + 20, H + 20);
        // 크기 눈금(오른쪽)
        ctx.strokeStyle = P.line; ctx.lineWidth = 2;
        for (var i = 1; i <= 5; i++) { var gy = BY + MAXR - i * (MAXR * 2) / 5.4; ctx.beginPath(); ctx.moveTo(W - 34, gy); ctx.lineTo(W - 20, gy); ctx.stroke(); }
        // 목숨 풍선 셋
        for (var l = 0; l < 3; l++) {
          var lx = 26 + l * 26, ly = 34, alive = l < s.lives;
          ctx.save();
          if (l === s.lost && s.lostT > 0) { var kk = s.lostT / 0.6; ctx.translate(lx, ly); ctx.scale(1 + kk * 0.5, 1 + kk * 0.5); ctx.translate(-lx, -ly); }
          ctx.globalAlpha = alive ? 1 : 0.22;
          ctx.fillStyle = alive ? COLORS[(l * 2) % COLORS.length] : (night ? '#fff' : '#a07080');
          ctx.beginPath(); ctx.ellipse(lx, ly, 9, 11, 0, 0, TAU); ctx.fill();
          ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(lx, ly + 11); ctx.lineTo(lx, ly + 20); ctx.stroke();
          ctx.restore();
        }
        // 남은 풍선 수(오른쪽 위)
        var left = MAXN - s.count + (s.phase === 'next' ? 0 : 1);
        ctx.fillStyle = COLORS[s.color]; ctx.globalAlpha = 0.9;
        ctx.beginPath(); ctx.ellipse(W - 62, 34, 7, 9, 0, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
        text(ctx, '남은 ' + left, W - 30, 35, 14, P.hint, 800);
        // 날아가는 풍선(받은 것)
        s.float.forEach(function (f) { ctx.globalAlpha = 0.85; balloon(ctx, f.x, f.y, f.r * 0.9, f.c, 0, 'smile'); ctx.globalAlpha = 1; });
        // 바닥·펌프
        ctx.fillStyle = P.floor; ctx.fillRect(-10, H - 40, W + 20, 50);
        var down = s.phase === 'blow' ? Math.abs(Math.sin(s.t * 14)) * 10 : 0;
        ctx.fillStyle = P.pumpDark; roundRect(ctx, BX - 26, H - 86, 52, 50, 10); ctx.fill();
        ctx.fillStyle = P.pump; roundRect(ctx, BX - 22, H - 82, 44, 42, 8); ctx.fill();
        ctx.fillStyle = P.pumpDark; roundRect(ctx, BX - 4, H - 112 + down, 8, 30, 3); ctx.fill();
        roundRect(ctx, BX - 22, H - 118 + down, 44, 9, 4); ctx.fill();
        // 지금 풍선
        if (s.phase !== 'next' || s.r > 0) {
          if (s.phase !== 'next') {
            var danger = clamp(1 - (s.limit - s.r) / 26, 0, 1);
            var face = danger > 0.35 ? 'worry' : 'smile';
            balloon(ctx, BX, BY + (MAXR - s.r) * 0.55, s.r, COLORS[s.color], danger * danger * 7, face);
          }
        }
        text(ctx, s.phase === 'blow' ? '떨리면 손을 떼요!' : (s.phase === 'idle' ? '꾹 눌러서 불기' : ''), W / 2, H - 20, 14, P.hint, 700);
        fx.drawParts(ctx);
        fx.drawPops(ctx);
        ctx.restore();
        fx.drawFlash(ctx);
      },
      hud: function (ctx) { drawScore(ctx, s.score, s.pop); },
      preview: function () { s.r = 70; s.phase = 'blow'; s.limit = 120; },
      score: function () { return s.score; },
      peek: function () { return { r: s.r, limit: s.limit, phase: s.phase, lives: s.lives, min: MIN, max: MAXR, count: s.count, maxn: MAXN }; }
    };
  }

  /* =====================================================================
     6) 달까지 점프 — 위 발판이 좌우로 오간다. 탭하면 고슴도치가 위로 폴짝,
        발판 위에 내려앉으면 한 층. 발판을 놓치면 떨어져 끝. 올라갈수록 하늘이 밤으로, 달이 커진다.
     ===================================================================== */
  function makeMoon(R, night) {
    var STEP = 92, PR = 15, PW0 = 112, BASE = H - 70;
    var fx = makeFx(R);
    var s = { floor: 0, score: 0, pop: 0, t: 0, cam: 0, camT: 0, hx: W / 2, hy: BASE - 14 - PR, vy: 0, jumping: false, falling: false, plats: [], stars: [], clouds: [] };
    for (var k = 0; k < 70; k++) s.stars.push({ x: R() * W, y: R() * 3000, r: 0.6 + R() * 1.5, tw: R() * TAU });
    for (var c = 0; c < 6; c++) s.clouds.push({ x: R() * W, y: BASE - 80 - R() * 600, w: 50 + R() * 50 });
    function addPlat(i) {
      var w = Math.max(54, PW0 - i * 2.2), sp = Math.min(260, 90 + i * 6);
      s.plats.push({ i: i, y: BASE - i * STEP, x: i === 0 ? W / 2 : (R() < 0.5 ? w / 2 + 8 : W - w / 2 - 8), w: w, dir: R() < 0.5 ? 1 : -1, sp: i === 0 ? 0 : sp, land: 0, kind: i && i % 10 === 0 ? 'star' : 'cloud' });
    }
    addPlat(0); addPlat(1);
    function cur() { return s.plats[s.plats.length - 2]; }
    function nxt() { return s.plats[s.plats.length - 1]; }
    var DAY = ['#9ad8ff', '#cdeeff', '#ffe9f0'], DUSK = ['#ff9fb3', '#ffc79a', '#ffe7b0'], NIGHT = ['#0e1233', '#24205a', '#4b2f72'];
    function skyAt(f) {
      // 층수에 따라 낮 → 노을 → 밤 (다크 모드면 처음부터 밤)
      if (night) return NIGHT;
      var t = clamp(f / 30, 0, 1);
      return t < 0.5 ? DAY.map(function (c, i) { return mix(c, DUSK[i], t * 2); }) : DUSK.map(function (c, i) { return mix(c, NIGHT[i], (t - 0.5) * 2); });
    }
    function plat(ctx, p, y) {
      var x = p.x - p.w / 2, sq = p.land * 4;
      ctx.fillStyle = 'rgba(40,20,60,.15)';
      roundRect(ctx, x + 4, y + 8, p.w, 16, 8); ctx.fill();
      if (p.kind === 'star') {
        var g = ctx.createLinearGradient(0, y, 0, y + 18); g.addColorStop(0, '#ffe58a'); g.addColorStop(1, '#ffc23d');
        ctx.fillStyle = g; roundRect(ctx, x, y + sq, p.w, 18 - sq, 9); ctx.fill();
        ctx.fillStyle = '#fff6c9'; drawStar(ctx, p.x, y + 9, 6); ctx.fill();
      } else {
        ctx.fillStyle = '#ffffff';
        roundRect(ctx, x, y + sq, p.w, 18 - sq, 9); ctx.fill();
        ctx.beginPath(); ctx.arc(x + p.w * 0.3, y + 2 + sq, 11, Math.PI, 0); ctx.arc(x + p.w * 0.62, y + sq, 14, Math.PI, 0); ctx.fill();
        ctx.fillStyle = 'rgba(180,200,255,.45)'; roundRect(ctx, x + 4, y + 11, p.w - 8, 5, 3); ctx.fill();
      }
    }
    return {
      fx: fx,
      tap: function () {
        if (s.jumping || s.falling) return;
        s.jumping = true; s.vy = -Math.sqrt(2 * 1900 * (STEP + 26));
        nxt().sp = 0; // 탭한 순간 발판이 멈춘다: 그 자리에 겹치면 성공
        fx.burst(s.hx, s.hy + PR, 6, { angle: Math.PI / 2, spread: 2.2, speed: 90, gravity: 200, life: 0.4, size: 3, color: '#ffffff' });
      },
      step: function (dt, ev) {
        s.t += dt;
        s.pop = Math.max(0, s.pop - dt * 4);
        var n = nxt();
        if (!s.falling) {
          n.x += n.dir * n.sp * dt;
          if (n.x > W - n.w / 2 - 4) { n.x = W - n.w / 2 - 4; n.dir = -1; }
          if (n.x < n.w / 2 + 4) { n.x = n.w / 2 + 4; n.dir = 1; }
        }
        s.plats.forEach(function (p) { p.land = Math.max(0, p.land - dt * 5); });
        if (s.jumping || s.falling) {
          var prevY = s.hy;
          s.vy += 1900 * dt; s.hy += s.vy * dt;
          var top = n.y - PR;
          if (s.jumping && s.vy > 0 && prevY <= top && s.hy >= top) {
            if (Math.abs(s.hx - n.x) <= n.w / 2 + 4) {
              // 내려앉음: 한 층 올라가고 다음 발판을 만든다
              s.hy = top; s.vy = 0; s.jumping = false; n.land = 1; n.sp = 0;
              var perfect = Math.abs(s.hx - n.x) < 6;
              s.floor++; s.score += perfect ? 2 : 1; s.pop = 1;
              fx.pop(perfect ? '딱 가운데! +2' : '+1', s.hx, top - 40, { size: perfect ? 22 : 20, color: perfect ? '#ffd166' : '#fff' });
              fx.burst(s.hx, top + PR, 10, { angle: -Math.PI / 2, spread: 2.4, speed: 120, gravity: 260, life: 0.5, size: 3.5, colors: ['#fff', '#ffd166', '#bde0ff'] });
              if (n.kind === 'star') { fx.pop('별 발판!', W / 2, 140, { size: 24, color: '#ffd166', life: 1.1, rise: 18 }); fx.burst(n.x, top, 20, { speed: 220, life: 0.9, size: 4, colors: ['#ffd166', '#fff'], shape: 'star' }); }
              addPlat(n.i + 1);
              if (s.plats.length > 6) s.plats.shift();
              ev.score(s.score);
            } else {
              s.jumping = false; s.falling = true;
              fx.shake = 0.8; fx.flash = 0.6; fx.flashColor = '#7ea6ff';
              ev.end();
            }
          }
          var c0 = cur();
          if (s.jumping && s.vy > 0 && s.hy >= c0.y - PR && s.hy < n.y) { s.hy = c0.y - PR; s.vy = 0; s.jumping = false; } // 위에 못 닿고 제자리로
        }
        // 카메라: 지금 서 있는 발판이 아래쪽 1/3에 오게
        var want = Math.max(0, (BASE - (cur().y)) - 10);
        if (!s.jumping && !s.falling) want = Math.max(0, BASE - nxt().y - STEP);
        s.cam += (want - s.cam) * Math.min(1, dt * 5);
        fx.update(dt);
      },
      draw: function (ctx) {
        ctx.save();
        fx.applyShake(ctx);
        var sky = skyAt(s.floor);
        ctx.fillStyle = vgrad(ctx, 0, H, sky);
        ctx.fillRect(-10, -10, W + 20, H + 20);
        var starA = night ? 1 : clamp((s.floor - 12) / 14, 0, 1);
        if (starA > 0) {
          s.stars.forEach(function (st) {
            var y = ((st.y + s.cam * 0.3) % 3000) - 2560; if (y < -10 || y > H) return;
            ctx.globalAlpha = starA * (0.4 + 0.4 * Math.sin(s.t * 2 + st.tw)); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(st.x, y, st.r, 0, TAU); ctx.fill();
          });
          ctx.globalAlpha = 1;
        }
        // 달(올라갈수록 커지고 내려온다)
        var mr = 20 + Math.min(34, s.floor * 1.1), mx = W - 64, my = 74 + Math.min(20, s.floor * 0.5);
        var gl = ctx.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 2.4);
        gl.addColorStop(0, 'rgba(255,245,200,.35)'); gl.addColorStop(1, 'rgba(255,245,200,0)');
        ctx.fillStyle = gl; ctx.fillRect(mx - mr * 2.5, my - mr * 2.5, mr * 5, mr * 5);
        ctx.fillStyle = '#fff4cf'; ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(220,200,150,.45)';
        [[-0.3, -0.2, 0.18], [0.25, 0.1, 0.13], [-0.05, 0.35, 0.1]].forEach(function (d) { ctx.beginPath(); ctx.arc(mx + d[0] * mr, my + d[1] * mr, d[2] * mr, 0, TAU); ctx.fill(); });
        // 구름(배경)
        ctx.fillStyle = night ? 'rgba(255,255,255,.06)' : 'rgba(255,255,255,' + (0.8 - starA * 0.6) + ')';
        s.clouds.forEach(function (c) { var y = c.y + s.cam * 0.5; while (y > H + 40) y -= 700; cloud(ctx, { x: c.x, y: y, w: c.w }); });
        // 땅(처음에만)
        var gy = BASE + 14 + s.cam;
        if (gy < H + 10) { ctx.fillStyle = night ? '#2c5a48' : '#8ed38a'; ctx.fillRect(-10, gy, W + 20, H); }
        s.plats.forEach(function (p) { var y = p.y + s.cam; if (y > -30 && y < H + 30) plat(ctx, p, y); });
        drawHog(ctx, s.hx, s.hy + s.cam, PR, { sx: s.jumping ? 0.94 : 1, sy: s.jumping ? 1.08 : 1, blink: s.falling ? 1 : 0, step: s.jumping ? 0.6 : 0,
          pose: s.falling ? 'ball' : (s.jumping ? 'happy' : 'idle'), frame: s.falling ? Math.floor(s.t * 14) % 8 : Math.floor(s.t * 1.5) % 2 });
        fx.drawParts(ctx);
        fx.drawPops(ctx);
        ctx.restore();
        fx.drawFlash(ctx);
      },
      hud: function (ctx) { drawScore(ctx, s.score, s.pop); },
      preview: function () { s.floor = 14; var n = nxt(); n.x = W / 2 + 40; },
      score: function () { return s.score; },
      peek: function () { var n = nxt(); return { hx: s.hx, hy: s.hy, nx: n.x, nw: n.w, ny: n.y, jumping: s.jumping, falling: s.falling, floor: s.floor }; }
    };
  }

  /* =====================================================================
     7) 고슴도치 컬링 — 얼어붙은 연못. 고슴도치를 뒤로 끌었다 놓으면 몸을 말아 데굴데굴 미끄러진다.
        다섯 번 굴리고, 다 멈춘 뒤 과녁 안에 있는 고슴도치들의 점수를 모두 더한다(10·5·3·1).
        먼저 굴린 고슴도치를 맞혀 밀어낼 수도 있다. 끌기(down·move·up)로 하는 게임.
     ===================================================================== */
  function makeCurl(R, night) {
    var TX = W / 2, TY = 150, RINGS = [[20, 10], [40, 5], [60, 3], [82, 1]];
    var SX = W / 2, SY = H - 66, BR = 14, MU = 170, KPOW = 3.7, MAXPULL = 115, THROWS = 5;
    var P = night ? {
      ice: ['#1b2447', '#263463', '#33437a'], shine: 'rgba(255,255,255,.06)', edge: '#121a36', snow: '#3a4673',
      ring: ['#ff7aa2', '#f4f1ff', '#8ab4ff', '#f4f1ff'], ringLine: 'rgba(255,255,255,.22)', aim: 'rgba(255,255,255,.75)', hint: 'rgba(255,255,255,.65)', line: 'rgba(255,255,255,.18)'
    } : {
      ice: ['#dff4ff', '#c4e8fb', '#b3dcf5'], shine: 'rgba(255,255,255,.55)', edge: '#9cc9e4', snow: '#ffffff',
      ring: ['#ff6f91', '#ffffff', '#7eb6ff', '#ffffff'], ringLine: 'rgba(60,90,140,.22)', aim: 'rgba(40,60,110,.7)', hint: 'rgba(40,60,110,.6)', line: 'rgba(60,110,170,.25)'
    };
    var fx = makeFx(R);
    var s = { t: 0, balls: [], left: THROWS, phase: 'aim', drag: null, score: 0, pop: 0, settle: 0, cracks: [], flakes: [] };
    for (var i = 0; i < 26; i++) s.cracks.push({ x: R() * W, y: R() * H, l: 10 + R() * 30, a: R() * Math.PI });
    for (var k = 0; k < 18; k++) s.flakes.push({ x: R() * W, y: R() * H, r: 1 + R() * 2, v: 8 + R() * 14 });
    function ringOf(b) {
      var d = Math.hypot(b.x - TX, b.y - TY);
      for (var i = 0; i < RINGS.length; i++) if (d <= RINGS[i][0] + BR * 0.4) return RINGS[i][1];
      return 0;
    }
    function total() { return s.balls.reduce(function (a, b) { return a + (b.out ? 0 : ringOf(b)); }, 0); }
    function newBall() { s.balls.push({ x: SX, y: SY, vx: 0, vy: 0, rot: 0, out: false, live: true, pts: 0 }); s.phase = 'aim'; }
    newBall();
    function cur() { return s.balls[s.balls.length - 1]; }
    function pull() {
      if (!s.drag) return null;
      var dx = s.drag.x0 - s.drag.x, dy = s.drag.y0 - s.drag.y, len = Math.hypot(dx, dy);
      if (len < 1) return { dx: 0, dy: -1, p: 0 };
      var p = Math.min(MAXPULL, len);
      return { dx: dx / len, dy: dy / len, p: p };
    }
    function collide(a, b) {
      var dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d >= BR * 2 || d === 0) return;
      var nx = dx / d, ny = dy / d, ov = BR * 2 - d;
      a.x -= nx * ov / 2; a.y -= ny * ov / 2; b.x += nx * ov / 2; b.y += ny * ov / 2;
      var rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (rel <= 0) return;
      var j = rel * 0.92; // 거의 탄성 충돌(같은 무게)
      a.vx -= j * nx; a.vy -= j * ny; b.vx += j * nx; b.vy += j * ny;
      fx.burst((a.x + b.x) / 2, (a.y + b.y) / 2, 8, { speed: 120, life: 0.4, size: 3, color: '#ffffff', gravity: 0 });
      fx.shake = Math.max(fx.shake, Math.min(0.5, rel / 500));
    }
    function drawTarget(ctx) {
      for (var i = RINGS.length - 1; i >= 0; i--) {
        ctx.fillStyle = P.ring[i];
        ctx.globalAlpha = night ? 0.55 : 0.85;
        ctx.beginPath(); ctx.arc(TX, TY, RINGS[i][0], 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = P.ringLine; ctx.lineWidth = 1.5; ctx.stroke();
      }
      ctx.fillStyle = '#ff4f7b';
      heartPath(ctx, TX, TY - 1, 9); ctx.fill();
      // 고리 점수
      [[40, '5'], [60, '3'], [82, '1']].forEach(function (q) { text(ctx, q[1], TX + q[0] - 9, TY, 11, P.hint, 800); });
    }
    return {
      fx: fx,
      tap: function () { /* 끌기로 한다 */ },
      down: function (x, y) {
        if (s.phase !== 'aim') return;
        s.drag = { x0: x, y0: y, x: x, y: y };
      },
      move: function (x, y) { if (s.drag) { s.drag.x = x; s.drag.y = y; } },
      up: function (x, y) {
        if (!s.drag || s.phase !== 'aim') { s.drag = null; return; }
        if (isFinite(x) && isFinite(y)) { s.drag.x = x; s.drag.y = y; } // 취소(좌표 없음)면 마지막 위치로
        var q = pull(); s.drag = null;
        if (!q || q.p < 14) return; // 살짝 건드린 건 무시
        var b = cur(), v = q.p * KPOW;
        b.vx = q.dx * v; b.vy = q.dy * v;
        s.left--; s.phase = 'slide';
        fx.burst(b.x, b.y + BR, 10, { angle: Math.PI / 2, spread: 1.6, speed: 110, gravity: 0, life: 0.5, size: 3, color: '#ffffff' });
      },
      step: function (dt, ev) {
        s.t += dt;
        s.pop = Math.max(0, s.pop - dt * 4);
        s.flakes.forEach(function (f) { f.y += f.v * dt; f.x += Math.sin(s.t + f.r) * 6 * dt; if (f.y > H + 4) { f.y = -4; f.x = R() * W; } });
        if (s.phase === 'slide') {
          var moving = false;
          s.balls.forEach(function (b) {
            if (b.out) return;
            var sp = Math.hypot(b.vx, b.vy);
            if (sp > 0) {
              var ns = Math.max(0, sp - MU * dt);
              b.vx *= ns / sp; b.vy *= ns / sp;
              b.x += b.vx * dt; b.y += b.vy * dt; b.rot += ns * dt / BR;
              if (ns > 4) moving = true; else { b.vx = 0; b.vy = 0; }
            }
            if (b.x < BR) { b.x = BR; b.vx = Math.abs(b.vx) * 0.55; }
            if (b.x > W - BR) { b.x = W - BR; b.vx = -Math.abs(b.vx) * 0.55; }
            if (b.y < -BR || b.y > H + BR) { b.out = true; b.vx = b.vy = 0; fx.pop('풍덩!', clamp(b.x, 40, W - 40), b.y < 0 ? 40 : H - 40, { size: 18, color: '#7ec8ff' }); }
          });
          for (var i = 0; i < s.balls.length; i++) for (var j = i + 1; j < s.balls.length; j++) if (!s.balls[i].out && !s.balls[j].out) collide(s.balls[i], s.balls[j]);
          var t = total();
          if (t !== s.score) { s.score = t; s.pop = 1; ev.score(t); }
          if (!moving) { s.phase = 'settle'; s.settle = 0.45; }
        } else if (s.phase === 'settle') {
          s.settle -= dt;
          if (s.settle <= 0) {
            var b = cur(), p = b.out ? 0 : ringOf(b);
            if (p === 10) { fx.pop('한가운데! +10', b.x, b.y - 30, { size: 22, color: '#ffd166', life: 1.1 }); fx.burst(b.x, b.y, 22, { speed: 200, life: 0.9, size: 4, colors: ['#ff6f91', '#ffd166', '#fff'], shape: 'heart', gravity: 60 }); }
            else if (p) fx.pop('+' + p, b.x, b.y - 28, { size: 20 });
            else if (!b.out) fx.pop('아쉽다!', b.x, b.y - 28, { size: 18, color: '#cfe3ff' });
            if (s.left <= 0) { s.phase = 'done'; ev.end(); }
            else newBall();
          }
        }
        fx.update(dt);
      },
      draw: function (ctx) {
        ctx.save();
        fx.applyShake(ctx);
        ctx.fillStyle = vgrad(ctx, 0, H, P.ice);
        ctx.fillRect(-10, -10, W + 20, H + 20);
        // 얼음 결·반짝
        ctx.strokeStyle = P.shine; ctx.lineWidth = 1.2;
        s.cracks.forEach(function (c) { ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x + Math.cos(c.a) * c.l, c.y + Math.sin(c.a) * c.l); ctx.stroke(); });
        // 양옆 눈 둑
        ctx.fillStyle = P.snow;
        for (var y = -10; y < H + 20; y += 26) { ctx.beginPath(); ctx.arc(-6, y, 16, 0, TAU); ctx.arc(W + 6, y + 13, 16, 0, TAU); ctx.fill(); }
        // 던지는 선
        ctx.strokeStyle = P.line; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
        ctx.beginPath(); ctx.moveTo(24, SY - 30); ctx.lineTo(W - 24, SY - 30); ctx.stroke(); ctx.setLineDash([]);
        drawTarget(ctx);
        // 조준선(당긴 반대쪽으로 점선, 길이 = 힘)
        var q = pull();
        if (s.phase === 'aim' && q && q.p > 4) {
          var b0 = cur(), L = q.p * 1.6;
          ctx.strokeStyle = P.aim; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.setLineDash([2, 9]);
          ctx.beginPath(); ctx.moveTo(b0.x, b0.y); ctx.lineTo(b0.x + q.dx * L, b0.y + q.dy * L); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = P.aim; ctx.beginPath(); ctx.arc(b0.x + q.dx * L, b0.y + q.dy * L, 4, 0, TAU); ctx.fill();
          // 힘 막대
          var pw = q.p / MAXPULL;
          ctx.fillStyle = 'rgba(0,0,0,.12)'; roundRect(ctx, W - 30, SY - 70, 10, 70, 5); ctx.fill();
          ctx.fillStyle = pw > 0.85 ? '#ff6f91' : (pw > 0.5 ? '#ffb347' : '#6fd6a8'); roundRect(ctx, W - 30, SY - 70 * pw, 10, 70 * pw, 5); ctx.fill();
        }
        // 고슴도치들(멈춰 있으면 웃는 얼굴, 구르는 중엔 공)
        s.balls.forEach(function (b, i) {
          if (b.out) return;
          var sp = Math.hypot(b.vx, b.vy), last = i === s.balls.length - 1;
          ctx.fillStyle = 'rgba(30,50,90,.18)'; ctx.beginPath(); ctx.ellipse(b.x + 2, b.y + BR * 0.8, BR * 0.9, BR * 0.32, 0, 0, TAU); ctx.fill();
          if (sp > 4 || (last && s.drag)) {
            if (!drawDot(ctx, b.x, b.y, BR * 0.95, 'ball', Math.floor(b.rot * 2.5) % 8, false)) { ctx.fillStyle = '#8d5c3c'; ctx.beginPath(); ctx.arc(b.x, b.y, BR, 0, TAU); ctx.fill(); }
          } else {
            var pose = (s.phase === 'aim' && last) ? 'idle' : 'happy';
            if (!drawDot(ctx, b.x, b.y - 2, BR, pose, Math.floor(s.t * 1.5) % 2, false)) { ctx.fillStyle = '#8d5c3c'; ctx.beginPath(); ctx.arc(b.x, b.y, BR, 0, TAU); ctx.fill(); }
            var pt = ringOf(b);
            if (pt && !(s.phase === 'aim' && last)) { ctx.fillStyle = pt === 10 ? '#ffd166' : '#ffffff'; roundRect(ctx, b.x - 11, b.y - BR - 18, 22, 14, 7); ctx.fill(); text(ctx, String(pt), b.x, b.y - BR - 11, 10, '#5a2a3c', 900); }
          }
        });
        for (var n = 0; n < s.left - (s.phase === 'aim' ? 1 : 0); n++) drawDot(ctx, W - 26 - n * 22, H - 22, 8, 'idle', 0, false); // 남은 고슴도치(오른쪽 아래)
        if (s.phase === 'aim' && !s.drag) text(ctx, s.left === THROWS ? '뒤로 끌었다 놓아요' : '남은 고슴도치 ' + s.left, 92, H - 20, 13, P.hint, 700);
        s.flakes.forEach(function (f) { ctx.fillStyle = night ? 'rgba(255,255,255,.5)' : 'rgba(255,255,255,.9)'; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, TAU); ctx.fill(); });
        fx.drawParts(ctx);
        fx.drawPops(ctx);
        ctx.restore();
        fx.drawFlash(ctx);
      },
      hud: function (ctx) { drawScore(ctx, s.score, s.pop, 34); },
      preview: function () {
        s.balls = [{ x: TX - 12, y: TY + 6, vx: 0, vy: 0, rot: 0 }, { x: TX + 46, y: TY - 20, vx: 0, vy: 0, rot: 0 }, { x: SX, y: SY, vx: 0, vy: 0, rot: 0 }];
        s.drag = { x0: SX, y0: SY + 10, x: SX - 20, y: SY + 80 };
      },
      score: function () { return s.score; },
      peek: function () { var b = cur(); return { phase: s.phase, left: s.left, bx: b.x, by: b.y, tx: TX, ty: TY, n: s.balls.length, score: s.score, out: s.balls.filter(function (x) { return x.out; }).length }; }
    };
  }

  var MAKERS = { jump: makeJump, stack: makeStack, tap: makeTap, fly: makeFly, balloon: makeBalloon, moon: makeMoon, curl: makeCurl };

  /* 시작 화면: 장면 위로 옅은 막 + '탭해서 시작' 알약(숨 쉬듯 커졌다 작아짐) + 오늘 최고 */
  function drawReady(ctx, t, best) {
    var g = ctx.createLinearGradient(0, H * 0.3, 0, H);
    g.addColorStop(0, 'rgba(20,10,30,0)'); g.addColorStop(1, 'rgba(20,10,30,.38)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    var k = 1 + 0.05 * Math.sin(t * 4);
    ctx.save();
    ctx.translate(W / 2, H * 0.5);
    ctx.scale(k, k);
    ctx.shadowColor = 'rgba(60,20,50,.3)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, -96, -27, 192, 54, 27); ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    text(ctx, '👆 탭해서 시작', 0, 1, 19, '#e8556d', 800);
    ctx.restore();
    if (best) {
      ctx.save();
      ctx.shadowColor = 'rgba(30,10,30,.5)'; ctx.shadowBlur = 6;
      text(ctx, '오늘 내 최고 ' + best, W / 2, H * 0.5 + 52, 14, '#ffffff', 700);
      ctx.restore();
    }
  }

  function create(id, canvas, opts) {
    opts = opts || {};
    var maker = MAKERS[id];
    if (!maker) throw new Error('unknown game ' + id);
    var R = rng(opts.seed !== undefined ? opts.seed : (Date.now() ^ Math.floor(Math.random() * 1e9)));
    var night = opts.night !== undefined ? !!opts.night : isDark();
    var game = maker(R, night);
    var ctx = null;
    try { ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null; } catch (e) { ctx = null; }
    var state = 'ready', raf = 0, last = 0, alive = true, tReady = 0;
    var ev = {
      score: function (n) { if (opts.onScore) { try { opts.onScore(n); } catch (e) { /* 무시 */ } } },
      end: function () {
        if (state !== 'play') return;
        state = 'over';
        if (opts.onEnd) { try { opts.onEnd(game.score()); } catch (e) { /* 무시 */ } }
      }
    };
    function fit() {
      if (!canvas || !ctx) return 1;
      var dpr = Math.max(1, Math.min(3, root.devicePixelRatio || 1));
      var cw = canvas.clientWidth || W;
      var pw = Math.round(cw * dpr), ph = Math.round(cw * H / W * dpr);
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      return pw / W;
    }
    function draw() {
      if (!ctx) return;
      var k = fit();
      ctx.setTransform(k, 0, 0, k, 0, 0);
      game.draw(ctx);
      if (state === 'ready') drawReady(ctx, tReady, opts.best);
      else game.hud(ctx);
    }
    function step(ms) {
      var dt = Math.min(0.05, Math.max(0, ms / 1000));
      if (state === 'play') game.step(dt, ev);
      else if (state === 'over') { game.fx.update(dt); if (id === 'stack') game.step(dt, ev); } // 효과·떨어지는 조각만 마저
      else tReady += dt;
    }
    function loop(now) {
      if (!alive) return;
      if (!last) last = now;
      var ms = Math.min(100, now - last); last = now;
      // 화면이 꺼졌다 돌아오면(프레임이 멈췄다 재개) 그동안을 몰아서 돌리지 않는다: 최대 0.1초만
      while (ms > 0) { step(Math.min(ms, 16.7)); ms -= 16.7; }
      draw();
      raf = root.requestAnimationFrame(loop);
    }
    if (!opts.manual && root.requestAnimationFrame) raf = root.requestAnimationFrame(loop);
    else draw();
    return {
      id: id,
      tap: function () {
        if (!alive) return;
        if (state === 'ready') { state = 'play'; return; }
        if (state === 'play') game.tap(ev);
      },
      // 꾹 누르는 게임(풍선)용: 손을 뗐을 때. 다른 게임은 아무 일 없음
      release: function () {
        if (!alive || state !== 'play' || !game.release) return;
        game.release(ev);
      },
      hold: !!game.release,
      // v1.9.20: 끌기 게임(컬링)용 — 게임 판 안 좌표(W×H 기준). 시작 전이면 첫 누름은 '시작'
      drag: !!game.down,
      down: function (x, y) {
        if (!alive) return;
        if (state === 'ready') { state = 'play'; return; }
        if (state === 'play' && game.down) game.down(x, y, ev);
      },
      move: function (x, y) { if (alive && state === 'play' && game.move) game.move(x, y, ev); },
      up: function (x, y) { if (alive && state === 'play' && game.up) game.up(x, y, ev); },
      step: function (ms) { var n = Math.ceil(ms / 16.7); for (var i = 0; i < n; i++) step(Math.min(16.7, ms - i * 16.7)); if (opts.manual) draw(); },
      state: function () { return state; },
      score: function () { return game.score(); },
      peek: function () { return game.peek(); }, // 점검용
      destroy: function () { alive = false; if (raf && root.cancelAnimationFrame) root.cancelAnimationFrame(raf); }
    };
  }

  /* 목록 카드용 멈춘 그림 한 장(움직이지 않음). 장면을 칸에 꽉 차게(cover) 그린다. */
  function preview(id, canvas, opts) {
    opts = opts || {};
    var maker = MAKERS[id];
    if (!maker || !canvas || !canvas.getContext) return false;
    var ctx = null;
    try { ctx = canvas.getContext('2d'); } catch (e) { ctx = null; }
    if (!ctx) return false;
    var night = opts.night !== undefined ? !!opts.night : isDark();
    var game = maker(rng(7), night);
    game.preview();
    var dpr = Math.max(1, Math.min(3, root.devicePixelRatio || 1));
    var cw = canvas.clientWidth || 120, ch = canvas.clientHeight || 120;
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    // 게임마다 볼거리(고슴도치·탑·하트) 둘레만 잘라 크게: cx·cy가 가운데, 가로 fw만큼 보이게
    var FR = { jump: { cx: 168, cy: 300, fw: 240 }, stack: { cx: 175, cy: 262, fw: 300 }, tap: { cx: 228, cy: 238, fw: 210 }, fly: { cx: 150, cy: 210, fw: 240 }, balloon: { cx: 180, cy: 240, fw: 260 }, moon: { cx: 180, cy: 300, fw: 260 }, curl: { cx: 180, cy: 200, fw: 300 } }[id];
    var k = Math.max(canvas.width / FR.fw, canvas.height / H * 1.2);
    var ox = canvas.width / 2 - FR.cx * k, oy = canvas.height / 2 - FR.cy * k;
    ox = Math.min(0, Math.max(canvas.width - W * k, ox));
    oy = Math.min(0, Math.max(canvas.height - H * k, oy));
    ctx.setTransform(k, 0, 0, k, ox, oy);
    game.draw(ctx);
    return true;
  }

  root.DoryGames = { W: W, H: H, ids: Object.keys(MAKERS), create: create, preview: preview };
})(typeof window !== 'undefined' ? window : globalThis);

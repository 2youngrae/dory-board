/* ==========================================================================
   Phase 5: HEIC/HEIF 사진 — 감지, 지연 로드(vendor/heic2any.min.js), 변환, 실패 안내
   app_tests.js 뒤에 이어 붙여 실행한다(같은 quickjs 컨텍스트).
   ========================================================================== */

var HEIC_FILE = { type: 'image/heic', name: 'IMG_0001.HEIC', size: 2400000 };
var HEIC_FILE_EMPTY_TYPE = { type: '', name: '사진.heic', size: 2400000 };
var JPEG_FILE = { type: 'image/jpeg', name: 'photo.jpg', size: 90000 };
var JPEG_FROM_HEIC = 'data:image/jpeg;base64,FROMHEIC';

/* Image: HEIC data URL은 못 읽고(안드로이드 크롬 등) JPEG/PNG/WebP는 읽는다.
   native=true면 HEIC도 읽는다(아이폰 사파리). */
function heicImageStub(cfg) {
  globalThis.Image = function () {
    var self = this;
    self.naturalWidth = 1600;
    self.naturalHeight = 1200;
    var src = '';
    Object.defineProperty(self, 'src', {
      get: function () { return src; },
      set: function (v) {
        src = v;
        Promise.resolve().then(function () {
          var heic = String(v).indexOf('data:image/heic') === 0 || String(v).indexOf('data:image/heif') === 0;
          if (heic && !cfg.native) { if (self.onerror) self.onerror(); return; }
          if (self.onload) self.onload();
        });
      }
    });
  };
}

function heicFileReaderStub() {
  globalThis.FileReader = function () {
    var self = this;
    self.result = '';
    self.onload = null;
    self.onerror = null;
    self.readAsDataURL = function (blob) {
      Promise.resolve().then(function () {
        if (blob && blob.__converted) self.result = JPEG_FROM_HEIC;
        else if (blob === HEIC_FILE) self.result = 'data:image/heic;base64,AAAA';
        else if (blob === HEIC_FILE_EMPTY_TYPE) self.result = 'data:image/heif;base64,AAAA';
        else self.result = 'data:image/jpeg;base64,FROMFILE';
        if (self.onload) self.onload();
      });
    };
  };
}

/* document.createElement('canvas'), document.head.appendChild(script), heic2any 스텁을 한꺼번에 */
function setupHeicStub(cfg) {
  cfg = cfg || {};
  if (!globalThis.__REAL_CREATE_H) globalThis.__REAL_CREATE_H = document.createElement;
  if (!globalThis.__REAL_APPEND_H) globalThis.__REAL_APPEND_H = document.head.appendChild;
  var realCreate = globalThis.__REAL_CREATE_H;

  globalThis.__CANVAS = { log: [] };
  document.createElement = function (tag) {
    if (String(tag).toLowerCase() !== 'canvas') return realCreate.call(document, tag);
    var c = {
      width: 0,
      height: 0,
      getContext: function () { return { fillStyle: '', fillRect: function () {}, drawImage: function () {} }; },
      toDataURL: function (type, quality) {
        __CANVAS.log.push({ w: c.width, h: c.height, type: type, quality: quality });
        if (type === 'image/webp') return 'data:image/webp;base64,' + new Array(120).join('A');
        return 'data:image/jpeg;base64,' + new Array(150).join('B');
      }
    };
    return c;
  };

  globalThis.__HEIC_SCRIPTS = [];
  globalThis.__HT_CALLS = [];
  globalThis.__HT_CLOSED = 0;
  document.head.appendChild = function (node) {
    if (node && String(node.tagName || '').toUpperCase() === 'SCRIPT') {
      var url = String(node.src || node.getAttribute('src') || '');
      __HEIC_SCRIPTS.push(url);
      var pickBtn = document.getElementById('shopPhotoBtn');
      __BTN_AT_LOAD = pickBtn ? pickBtn.textContent : null; // 변환을 시작한 순간의 버튼 문구
      Promise.resolve().then(function () {
        if (cfg.lib !== 'ok') { if (node.onerror) node.onerror(); return; }
        /* v1.8.46: 빠른 변환기(heic-to)는 전역 HeicTo, 예비(heic2any)는 전역 heic2any를 남긴다.
           cfg.fast가 아니면 heic-to가 아무것도 남기지 않아 앱이 예비 변환기로 넘어간다. */
        if (url.indexOf('heic-to') >= 0) {
          if (cfg.fast) globalThis.HeicTo = globalThis.__HEICTO_STUB;
        } else {
          globalThis.heic2any = globalThis.__HEIC2ANY_STUB;
        }
        if (node.onload) node.onload();
      });
      return node;
    }
    return globalThis.__REAL_APPEND_H.call(document.head, node);
  };

  heicImageStub(cfg);
  heicFileReaderStub();

  globalThis.__H2A_CALLS = [];
  globalThis.__BTN_DURING_CONVERT = null;
  globalThis.__HEIC2ANY_STUB = function (opts) {
    var btn = document.getElementById('shopPhotoBtn');
    __BTN_DURING_CONVERT = btn ? btn.textContent : null;
    __H2A_CALLS.push({
      blobIsHeicFile: !!(opts && opts.blob === HEIC_FILE),
      toType: opts && opts.toType,
      quality: opts && opts.quality
    });
    var out = { type: 'image/jpeg', __converted: true };
    return opts && opts.multiple === false ? out : [out]; // heic2any는 여러 장이면 배열로 준다
  };
  /* v1.8.46: heic-to는 { blob, type: 'bitmap' }으로 부르면 ImageBitmap을 준다. */
  globalThis.__HEICTO_STUB = function (opts) {
    __HT_CALLS.push({ blobIsHeicFile: !!(opts && opts.blob === HEIC_FILE), type: opts && opts.type });
    return Promise.resolve({
      width: 1600, height: 1200,
      close: function () { __HT_CLOSED++; }
    });
  };
}

function restoreHeicStub() {
  if (globalThis.__REAL_CREATE_H) document.createElement = globalThis.__REAL_CREATE_H;
  if (globalThis.__REAL_APPEND_H) document.head.appendChild = globalThis.__REAL_APPEND_H;
  delete globalThis.Image;
  delete globalThis.FileReader;
  /* v1.8.46: 변환기 스텁도 지운다(다음 단계는 새 화면처럼) */
  delete globalThis.HeicTo;
}

/* ---------- 5a: 파일 판별(동기) ---------- */
function runPhase5a() {
  __T = [];
  eq('HEIC 감지: image/heic', app().isHeicFile({ type: 'image/heic' }), true);
  eq('HEIC 감지: image/heif', app().isHeicFile({ type: 'image/heif' }), true);
  eq('HEIC 감지: 대문자 형식', app().isHeicFile({ type: 'IMAGE/HEIC' }), true);
  eq('HEIC 감지: 다중 이미지 형식', app().isHeicFile({ type: 'image/heic-sequence' }), true);
  eq('HEIC 감지: 형식 비고 확장자 .HEIC', app().isHeicFile(HEIC_FILE_EMPTY_TYPE), true);
  eq('HEIC 감지: 엉뚱한 형식 + .heif 확장자', app().isHeicFile({ type: 'application/octet-stream', name: 'a.heif' }), true);
  eq('HEIC 감지: JPEG는 아님', app().isHeicFile(JPEG_FILE), false);
  eq('HEIC 감지: 이름에 heic가 들어간 JPEG', app().isHeicFile({ type: 'image/jpeg', name: 'photo.heic.jpg' }), false);
  eq('HEIC 감지: 파일 없음', app().isHeicFile(null), false);

  // 파일 선택 창의 accept에 HEIC가 들어갔는지(브라우저가 HEIC를 목록에 보여 주려면 필요)
  var acc = ['shopPhoto', 'planPhoto', 'notePhoto'].map(function (id) {
    var el = byId(id);
    return el ? el.getAttribute('accept') : 'MISSING';
  });
  eq('HEIC: 세 입력 모두 accept에 heic/heif', acc, [
    'image/*,.heic,.heif', 'image/*,.heic,.heif', 'image/*,.heic,.heif'
  ]);
  return __T;
}

/* ---------- 5b: 라이브러리를 못 받았을 때 → 안내 문구와 버튼 복구, 실패는 캐시하지 않음 ---------- */
function runPhase5b() {
  __T = [];
  setupHeicStub({ native: false, lib: 'fail' });
  globalThis.__PREP_FAIL = 'pending';
  globalThis.__FAIL_TOAST = '';
  byId('shopPhoto').files = [HEIC_FILE];
  byId('shopPhoto').dispatchEvent({ type: 'change' });
  return { started: true };
}

function checkPhase5b() {
  __T = [];
  eq('HEIC 실패: 사진 대기값 비움', app().pendingPhoto('shopping'), '');
  eq('HEIC 실패: 미리보기 숨김', byId('shopPhotoPreview').hidden, true);
  eq('HEIC 실패: 버튼 원래대로', byId('shopPhotoBtn').textContent, '사진'); // v1.8.76: 📷는 아이콘
  eq('HEIC 실패: 버튼 다시 누를 수 있음', byId('shopPhotoBtn').disabled, false);
  has('HEIC 실패: 안내 문구', byId('toast').textContent, 'HEIC 사진을 바꾸지 못했어요');
  eq('HEIC 실패: 스크립트는 시도함', __HEIC_SCRIPTS, ['vendor/heic-to.js', 'vendor/heic2any.min.js']);
  eq('HEIC 실패: 변환하는 동안 버튼 안내', __BTN_AT_LOAD, '변환 중…');

  // 실패한 로드는 기억하지 않고 다음 사진에서 다시 시도한다
  globalThis.__HEIC_SCRIPTS = [];
  globalThis.__RETRY = 'pending';
  app().loadHeicLib().then(null, function () { globalThis.__RETRY = 'rejected'; });
  return __T;
}

function checkPhase5b2() {
  __T = [];
  eq('HEIC 실패: 다음 시도에 다시 로드', __HEIC_SCRIPTS, ['vendor/heic2any.min.js']);
  eq('HEIC 실패: 약속은 거절로 끝남', __RETRY, 'rejected');
  restoreHeicStub();
  return __T;
}

/* ---------- 5c: 브라우저가 못 읽음 → 라이브러리 지연 로드 후 JPEG→WebP ---------- */
function runPhase5c() {
  __T = [];
  setupHeicStub({ native: false, lib: 'ok' });
  globalThis.__PREP_HEIC = 'pending';
  globalThis.__CONVERT_HINT = [];
  app().preparePhoto(HEIC_FILE, { onConvert: function () { __CONVERT_HINT.push(1); } })
    .then(function (u) { globalThis.__PREP_HEIC = u; });
  return { started: true };
}

function checkPhase5c() {
  __T = [];
  eq('HEIC 변환: 최종 저장은 webp data URL', String(__PREP_HEIC).indexOf('data:image/webp') === 0, true);
  t('HEIC 변환: safePhoto(보안 정책) 통과', function () {
    return { ok: CoupleBoardCore.safePhoto(__PREP_HEIC) === __PREP_HEIC, info: String(__PREP_HEIC).slice(0, 30) };
  });
  eq('HEIC 변환: 빠른 변환기 → 예비 변환기 순서로 로드', __HEIC_SCRIPTS, ['vendor/heic-to.js', 'vendor/heic2any.min.js']);
  eq('HEIC 변환: heic2any 호출 1회', __H2A_CALLS.length, 1);
  t('HEIC 변환: 원본 HEIC Blob을 넘김', function () {
    return { ok: !!__H2A_CALLS[0] && __H2A_CALLS[0].blobIsHeicFile, info: JSON.stringify(__H2A_CALLS[0]) };
  });
  eq('HEIC 변환: JPEG로 요청', __H2A_CALLS[0] && __H2A_CALLS[0].toType, 'image/jpeg');
  eq('HEIC 변환: 변환 안내 콜백 1회', __CONVERT_HINT.length, 1);
  t('HEIC 변환: 캔버스는 1600px 이하 (v1.8.24 고화질)', function () {
    var f = __CANVAS.log[0];
    return { ok: !!f && f.w === 1600 && f.h === 1200, info: JSON.stringify(__CANVAS.log[0]) };
  });

  // 두 번째 HEIC 사진: 라이브러리를 다시 받지 않는다
  globalThis.__PREP_HEIC2 = 'pending';
  app().preparePhoto(HEIC_FILE).then(function (u) { globalThis.__PREP_HEIC2 = u; });
  return __T;
}

function checkPhase5c2() {
  __T = [];
  eq('HEIC 두 번째 사진도 변환됨', String(__PREP_HEIC2).indexOf('data:image/webp') === 0, true);
  /* 빠른 변환기는 비어 있어 실패했으니 다음 사진에서 다시 시도한다(예비 heic2any는 다시 받지 않음) */
  eq('HEIC 재사용: 예비 변환기는 다시 받지 않음', __HEIC_SCRIPTS.filter(function (u) {
    return u.indexOf('heic2any') >= 0;
  }).length, 1);
  eq('HEIC 재사용: heic2any 호출은 2회', __H2A_CALLS.length, 2);
  restoreHeicStub();
  return __T;
}

/* ---------- 5d: 브라우저가 직접 읽는 경우(아이폰 사파리)와 일반 사진은 라이브러리를 부르지 않음 ---------- */
function runPhase5d() {
  __T = [];
  setupHeicStub({ native: true, lib: 'ok' });
  delete globalThis.heic2any; // 새로 연 화면처럼
  globalThis.__PREP_NATIVE = 'pending';
  globalThis.__PREP_JPEG = 'pending';
  app().preparePhoto(HEIC_FILE_EMPTY_TYPE).then(function (u) { globalThis.__PREP_NATIVE = u; });
  app().preparePhoto(JPEG_FILE).then(function (u) { globalThis.__PREP_JPEG = u; });
  return { started: true };
}

function checkPhase5d() {
  __T = [];
  eq('HEIC 네이티브: 형식이 비어도 webp로 축소', String(__PREP_NATIVE).indexOf('data:image/webp') === 0, true);
  eq('HEIC 네이티브: 라이브러리 로드 없음', __HEIC_SCRIPTS, []);
  eq('HEIC 네이티브: heic2any 호출 없음', __H2A_CALLS.length, 0);
  eq('JPEG: 그대로 축소', String(__PREP_JPEG).indexOf('data:image/webp') === 0, true);
  eq('JPEG: 라이브러리 로드 없음', __HEIC_SCRIPTS, []);
  restoreHeicStub();
  return __T;
}

/* ---------- 5e: v1.8.46 빠른 변환기(heic-to)가 있으면 그 길로 한 번에 (예비 heic2any는 부르지 않음) ---------- */
function runPhase5e() {
  __T = [];
  setupHeicStub({ native: false, lib: 'ok', fast: true });
  globalThis.__PREP_FAST = 'pending';
  app().preparePhoto(HEIC_FILE).then(function (u) { globalThis.__PREP_FAST = u; });
  return { started: true };
}

function checkPhase5e() {
  __T = [];
  eq('v1.8.46 빠른 변환: webp data URL', String(__PREP_FAST).indexOf('data:image/webp') === 0, true);
  eq('v1.8.46 빠른 변환: heic-to만 부름(예비는 안 부름)', __HEIC_SCRIPTS, ['vendor/heic-to.js']);
  eq('v1.8.46 빠른 변환: heic2any 호출 없음', __H2A_CALLS.length, 0);
  eq('v1.8.46 빠른 변환: HeicTo에 bitmap으로 요청', __HT_CALLS.length === 1 && __HT_CALLS[0].type, 'bitmap');
  t('v1.8.46 빠른 변환: 원본 HEIC Blob을 넘김', function () {
    return { ok: !!__HT_CALLS[0] && __HT_CALLS[0].blobIsHeicFile, info: JSON.stringify(__HT_CALLS[0]) };
  });
  eq('v1.8.46 빠른 변환: 쓴 bitmap은 닫음', __HT_CLOSED, 1);
  t('v1.8.46 빠른 변환: 캔버스는 1600px 이하', function () {
    var f = __CANVAS.log[__CANVAS.log.length - 1];
    return { ok: !!f && f.w === 1600 && f.h === 1200, info: JSON.stringify(__CANVAS.log) };
  });
  restoreHeicStub();
  return __T;
}

/* ==========================================================================
   v1.8.44: 사진 미리보기 줄이 마지막 채팅을 가리지 않게 · HEIC 내장 JPEG 썸네일 즉시 표시
   ========================================================================== */

/* --- 사진 줄이 열릴 때 대화창 스크롤(맨 아래를 보던 중 / 위를 보던 중) --- */
function v1844ScrollSetup(opt) {
  var o = opt || {};
  setup33({});
  var box = byId('noteList');
  box.scrollHeight = 900;
  box.clientHeight = 400;
  box.scrollTop = o.up ? 120 : 500; // 위를 보는 중 / 맨 아래를 보는 중
  globalThis.__RAF44 = [];
  globalThis.requestAnimationFrame = function (fn) { __RAF44.push(fn); return __RAF44.length; };
}

function runPhaseV1844a() {
  __T = [];
  app().setNotePhotos([]);
  v1844ScrollSetup({});
  pickFiles33([{ type: 'image/jpeg', size: 900, name: 'a.jpg' }]);
  return __T;
}

function checkPhaseV1844a() {
  __T = [];
  var box = byId('noteList');
  eq('v1.8.44 스크롤: 미리보기 줄이 열림', byId('notePhotoPreview').querySelectorAll('.strip-item').length, 1);
  eq('v1.8.44 스크롤: 맨 아래였으면 줄이 열려도 맨 아래', box.scrollTop, 900);
  eq('v1.8.44 스크롤: 다음 프레임에 한 번 더 맞춤', __RAF44.length, 1);
  box.scrollHeight = 960; // 키보드·레이아웃이 한 박자 늦게 반영된 경우
  if (__RAF44[0]) __RAF44[0]();
  eq('v1.8.44 스크롤: 프레임 콜백이 맨 아래를 다시 맞춤', box.scrollTop, 960);
  app().setNotePhotos([]);
  return __T;
}

function runPhaseV1844b() {
  __T = [];
  app().setNotePhotos([]);
  v1844ScrollSetup({ up: true });
  pickFiles33([{ type: 'image/jpeg', size: 900, name: 'b.jpg' }]);
  return __T;
}

function checkPhaseV1844b() {
  __T = [];
  var box = byId('noteList');
  eq('v1.8.44 스크롤: 위를 보던 중이면 줄이 열려도 그 자리', box.scrollTop, 120);
  eq('v1.8.44 스크롤: 위를 보던 중에는 프레임도 잡지 않음', __RAF44.length, 0);
  app().setNotePhotos([]);
  return __T;
}

/* --- 가짜 HEIC: 앞부분에 JPEG(FF D8 FF … FF D9)가 들어 있거나 없거나 --- */
function v1844HeicBytes(withJpeg) {
  var bytes = [0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63];
  if (withJpeg) {
    bytes.push(0xFF, 0xD8, 0xFF, 0xE0);
    for (var j = 0; j < 1400; j++) bytes.push(0x11 + (j % 7)); // 0xFF가 섞이지 않는 몸통
    bytes.push(0xFF, 0xD9);
  }
  for (var k = 0; k < 40; k++) bytes.push(0x02);
  return bytes;
}

function v1844FileFrom(bytes, name) {
  return {
    type: 'image/heic', name: name || 'IMG_0044.HEIC', size: bytes.length,
    slice: function (a, b) {
      var end = Math.min(b, bytes.length);
      var buf = new ArrayBuffer(Math.max(0, end - a));
      var view = new Uint8Array(buf);
      for (var i = 0; i < view.length; i++) view[i] = bytes[a + i];
      return { size: view.length, arrayBuffer: function () { return Promise.resolve(buf); } };
    }
  };
}

function v1844HeicFile(withJpeg) {
  return v1844FileFrom(v1844HeicBytes(withJpeg));
}

/* Blob·createObjectURL 스텁 — 무엇을 잘라 냈는지·무엇을 정리했는지 남긴다. */
function setupHeicPickStub() {
  globalThis.__H44 = { made: [], revoked: [], blobs: [] };
  globalThis.Blob = function (parts, opts) {
    var p = parts && parts[0], arr = [];
    if (p && typeof p.length === 'number') for (var i = 0; i < p.length; i++) arr.push(p[i]);
    this.parts = [arr];
    this.type = (opts && opts.type) || '';
    this.size = arr.length;
    __H44.blobs.push(this);
  };
  globalThis.URL = {
    createObjectURL: function (b) {
      var u = 'blob:h44/' + (__H44.made.length + 1);
      __H44.made.push({ url: u, type: b && b.type, size: b && b.size });
      return u;
    },
    revokeObjectURL: function (u) { __H44.revoked.push(String(u)); }
  };
  /* v1.8.46: 이 기기에는 빠른 변환기(heic-to)가 이미 있다고 본다. 변환이 실제로 1~2초 걸리는 것을
     흉내 내려고 결과를 잡아 두고, releaseHeicAt()으로 풀어 준다. */
  globalThis.__H44FAST = { waits: [], calls: 0, closed: 0 };
  globalThis.HeicTo = function () {
    __H44FAST.calls++;
    return new Promise(function (resolve) {
      __H44FAST.waits.push({
        fire: function () {
          resolve({ width: 1600, height: 1200, close: function () { __H44FAST.closed++; } });
        }
      });
    });
  };
}

/* 잡아 둔 HEIC 고화질 변환을 끝낸다(0 → 첫 장). */
function releaseHeicAt(i) {
  var w = __H44FAST.waits[i];
  if (!w || w.fired) return false;
  w.fired = true;
  w.fire();
  return true;
}

function runPhaseV1844c() {
  __T = [];
  app().setNotePhotos([]);
  setup33({});          // 노트 탭 · 보드 · 변환은 손으로 풀 때까지 붙잡아 둔다
  setupHeicPickStub();
  app().pickNotePhotos([v1844HeicFile(true)]);
  return __T;
}

function checkPhaseV1844c() {
  __T = [];
  var s = app().noteStrip()[0] || {};
  eq('v1.8.44 HEIC 썸네일: 고른 즉시 그림 한 칸', byId('notePhotoPreview').querySelectorAll('img').length, 1);
  t('v1.8.44 HEIC 썸네일: 칸 주소는 내장 JPEG blob', function () {
    return { ok: /^blob:h44\/1$/.test(String(s.src)) && s.state === 'converting', info: JSON.stringify(s) };
  });
  eq('v1.8.44 HEIC 썸네일: 기다림 칸은 없음', byId('notePhotoPreview').querySelectorAll('.strip-wait').length, 0);
  eq('v1.8.44 HEIC 썸네일: 잘라 낸 조각은 image/jpeg', __H44.made[0] && __H44.made[0].type, 'image/jpeg');
  eq('v1.8.44 HEIC 썸네일: JPEG 크기만큼(1KB 이상)', __H44.made[0] && __H44.made[0].size, 1406);
  t('v1.8.44 HEIC 썸네일: SOI부터 EOI까지만 잘라 냄', function () {
    var arr = __H44.blobs[0] ? __H44.blobs[0].parts[0] : [];
    var head = [arr[0], arr[1], arr[2]];
    var tail = [arr[arr.length - 2], arr[arr.length - 1]];
    return { ok: head.join(',') === '255,216,255' && tail.join(',') === '255,217', info: head + ' / ' + tail };
  });
  eq('v1.8.44 HEIC 썸네일: 저장·전송용 값에는 아직 없음', app().notePhotos().length, 0);
  return __T;
}

function runPhaseV1844d() {
  __T = [];
  releaseHeicAt(0); // 고화질 변환이 이제 끝난다
  return __T;
}

function checkPhaseV1844d() {
  __T = [];
  var s = app().noteStrip()[0] || {};
  t('v1.8.44 HEIC 교체: 변환 끝나면 고화질 본으로', function () {
    return { ok: /^https:\/\/testproj/.test(String(s.src)) || /^data:image\//.test(String(s.src)), info: String(s.src).slice(0, 50) };
  });
  eq('v1.8.44 HEIC 교체: 임시 썸네일 주소는 정리', __H44.revoked.indexOf('blob:h44/1') >= 0, true);
  t('v1.8.44 HEIC 교체: 저장용 값은 실제 주소', function () {
    var n = app().notePhotos();
    return { ok: n.length === 1 && !/^blob:/.test(String(n[0])), info: JSON.stringify(n).slice(0, 80) };
  });
  eq('v1.8.44 HEIC 교체: 변환 중 배지 사라짐', byId('notePhotoPreview').querySelectorAll('.strip-badge').length, 0);
  return __T;
}

function runPhaseV1844e() {
  __T = [];
  app().setNotePhotos([]);
  setup33({});
  setupHeicPickStub();
  app().pickNotePhotos([v1844HeicFile(false)]); // 내장 JPEG가 없는 HEIC
  return __T;
}

function checkPhaseV1844e() {
  __T = [];
  eq('v1.8.44 HEIC 폴백: 그림이 없으면 칸을 숨김(v1.8.64)', byId('notePhotoPreview').querySelectorAll('.strip-item').length, 0);
  eq('v1.8.44 HEIC 폴백: 그림 없음', byId('notePhotoPreview').querySelectorAll('img').length, 0);
  eq('v1.8.44 HEIC 폴백: blob 주소를 만들지 않음', __H44.made.length, 0);
  eq('v1.8.44 HEIC 폴백: 변환 중 배지 없음(v1.8.63)', byId('notePhotoPreview').querySelectorAll('.strip-badge').length, 0);
  releaseHeicAt(0);
  return __T;
}

function checkPhaseV1844e2() {
  __T = [];
  eq('v1.8.44 HEIC 폴백: 변환 끝나면 사진 표시', byId('notePhotoPreview').querySelectorAll('img').length, 1);
  eq('v1.8.44 HEIC 폴백: 기다림 칸 사라짐', byId('notePhotoPreview').querySelectorAll('.strip-wait').length, 0);
  app().setNotePhotos([]);
  restorePhotoPrepStub();
  return __T;
}

/* --- heic2any 미리 받기: 쪽지 탭 진입 시 유휴 시간에 한 번 --- */
function runPhaseV1844f() {
  __T = [];
  app().note.heic.resetPreload();
  delete globalThis.heic2any; // 새로 연 화면처럼
  globalThis.__PRE44 = { scripts: [], idle: 0 };
  globalThis.requestIdleCallback = function (fn) { __PRE44.idle++; fn(); return 1; };
  globalThis.__PRE44_REAL_APPEND = document.head.appendChild;
  var realAppend = globalThis.__PRE44_REAL_APPEND;
  document.head.appendChild = function (node) {
    if (node && String(node.tagName || '').toUpperCase() === 'SCRIPT') {
      var u = String(node.src || node.getAttribute('src') || '');
      __PRE44.scripts.push(u);
      /* v1.8.46: 미리 받는 것은 빠른 변환기(heic-to → 전역 HeicTo)다 */
      if (u.indexOf('heic-to') >= 0) globalThis.HeicTo = function () { return Promise.resolve(null); };
      else globalThis.heic2any = function () { return Promise.resolve(null); };
      Promise.resolve().then(function () { if (node.onload) node.onload(); });
      return node;
    }
    return realAppend.call(document.head, node);
  };
  app().setTab('shopping');
  app().setTab('notes'); // 쪽지 탭 진입 → 미리 받기
  return __T;
}

function checkPhaseV1844f() {
  __T = [];
  eq('v1.8.44 미리 받기: 유휴 콜백 한 번', __PRE44.idle, 1);
  eq('v1.8.44 미리 받기: 빠른 변환기 스크립트', __PRE44.scripts, ['vendor/heic-to.js']);
  eq('v1.8.44 미리 받기: 받아 뒀다고 기억', app().note.heic.preloaded(), true);
  app().setTab('shopping');
  app().setTab('notes');
  eq('v1.8.44 미리 받기: 두 번째 진입은 다시 받지 않음', __PRE44.scripts.length, 1);
  eq('v1.8.44 미리 받기: 유휴 콜백도 다시 잡지 않음', __PRE44.idle, 1);
  eq('v1.8.44 미리 받기: 직접 불러도 false', app().note.heic.preload(), false);
  document.head.appendChild = __PRE44_REAL_APPEND;
  delete globalThis.requestIdleCallback;
  // 썸네일 탐색 범위·최소 크기(0.05초 목표의 근거)
  eq('v1.8.44 썸네일: 앞 512KB만 읽음', app().note.heic.scanBytes, 512 * 1024);
  eq('v1.8.44 썸네일: 1KB 미만 조각은 무시', app().note.heic.minBytes, 1024);
  return __T;
}

/* --- 유휴 API가 없는 브라우저: 1.2초 뒤로 미루고, 실패(오프라인)는 조용히 넘어간다 --- */
function runPhaseV1844g() {
  __T = [];
  app().note.heic.resetPreload();
  delete globalThis.heic2any;
  delete globalThis.HeicTo;   // 새로 연 화면처럼(44f에서 스텁이 세워졌다)
  delete globalThis.requestIdleCallback;
  globalThis.__TM44 = [];
  globalThis.__TM44_REAL = globalThis.setTimeout;
  globalThis.setTimeout = function (fn, ms) { __TM44.push({ fn: fn, ms: Number(ms) || 0 }); return __TM44.length; };
  app().note.heic.preload();
  return __T;
}

function checkPhaseV1844g() {
  __T = [];
  eq('v1.8.44 미리 받기: 유휴 API가 없으면 1.2초 뒤', __TM44.length === 1 && __TM44[0].ms === 1200, true);
  globalThis.setTimeout = __TM44_REAL;
  // 오프라인: 스크립트가 실패해도 앱은 조용하다
  globalThis.__PRE44_REAL_APPEND2 = document.head.appendChild;
  var realAppend = globalThis.__PRE44_REAL_APPEND2;
  document.head.appendChild = function (node) {
    if (node && String(node.tagName || '').toUpperCase() === 'SCRIPT') {
      Promise.resolve().then(function () { if (node.onerror) node.onerror(); });
      return node;
    }
    return realAppend.call(document.head, node);
  };
  __TM44[0].fn(); // 미뤄 둔 미리 받기를 이제 실행
  return __T;
}

function checkPhaseV1844g2() {
  __T = [];
  eq('v1.8.44 미리 받기: 오프라인이어도 앱은 그대로', app().note.heic.preloaded(), true);
  eq('v1.8.44 미리 받기: 실패해도 빠른 변환기는 없음', typeof globalThis.HeicTo, 'undefined');
  document.head.appendChild = __PRE44_REAL_APPEND2;
  app().note.heic.resetPreload();
  return __T;
}

/* --- 앞부분에 JPEG가 여럿이면 가장 큰 조각 / 끝(FF D9)이 없으면 포기 --- */
function runPhaseV1844h() {
  __T = [];
  setupHeicPickStub();
  var two = [0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70];
  function pushJpeg(n, tag) {
    two.push(0xFF, 0xD8, 0xFF, 0xE0);
    for (var i = 0; i < n; i++) two.push(tag + (i % 5));
    two.push(0xFF, 0xD9);
  }
  pushJpeg(1200, 0x21); // 작은 조각 1206바이트
  pushJpeg(2000, 0x31); // 큰 조각 2006바이트
  globalThis.__EXT44_A = 'pending';
  app().note.heic.extract(v1844FileFrom(two, 'two.HEIC')).then(function (u) { __EXT44_A = u; });
  // SOI는 있지만 FF D9가 없는(잘린) 경우
  var cut = [0x00, 0x00, 0xFF, 0xD8, 0xFF, 0xE0];
  for (var i = 0; i < 1500; i++) cut.push(0x41);
  globalThis.__EXT44_B = 'pending';
  app().note.heic.extract(v1844FileFrom(cut, 'cut.HEIC')).then(function (u) { __EXT44_B = u; });
  // 파일이 없으면 빈 값
  globalThis.__EXT44_C = 'pending';
  app().note.heic.extract(null).then(function (u) { __EXT44_C = u; });
  return __T;
}

function checkPhaseV1844h() {
  __T = [];
  eq('v1.8.44 썸네일 추출: 여럿이면 가장 큰 조각', __EXT44_A, 'blob:h44/1');
  eq('v1.8.44 썸네일 추출: 고른 조각은 큰 쪽(2006바이트)', __H44.made[0] && __H44.made[0].size, 2006);
  eq('v1.8.44 썸네일 추출: 끝(FF D9)이 없으면 포기', __EXT44_B, '');
  eq('v1.8.44 썸네일 추출: 파일이 없으면 빈 값', __EXT44_C, '');
  eq('v1.8.44 썸네일 추출: 포기한 파일은 blob도 안 만듦', __H44.made.length, 1);
  return __T;
}

/* ==========================================================================
   v1.8.45: HEIC 내장 JPEG — 앞 512KB에 없으면 뒤 512KB까지 찾는다
   ========================================================================== */

/* size만큼 0xFF가 없는 바이트를 채우고, jpegAt 위치에 JPEG 조각(FF D8 FF … FF D9)을 심는다. */
function v1845Bytes(size, jpegAt, jpegLen) {
  var bytes = [];
  for (var i = 0; i < size; i++) bytes.push(0x11 + (i % 5));
  bytes[0] = 0x00; bytes[1] = 0x00; bytes[2] = 0x00; bytes[3] = 0x18;
  if (jpegAt >= 0) {
    bytes[jpegAt] = 0xFF; bytes[jpegAt + 1] = 0xD8; bytes[jpegAt + 2] = 0xFF; bytes[jpegAt + 3] = 0xE1;
    for (var j = 4; j < jpegLen - 2; j++) bytes[jpegAt + j] = 0x30 + (j % 7);
    bytes[jpegAt + jpegLen - 2] = 0xFF; bytes[jpegAt + jpegLen - 1] = 0xD9;
  }
  return bytes;
}

/* slice·arrayBuffer 호출을 기록하는 가짜 파일 — 몇 번, 어느 구간을 읽었는지 본다. */
function v1845File(bytes, name) {
  var reads = [];
  var f = {
    type: 'image/heic', name: name || 'IMG_0045.HEIC', size: bytes.length, reads: reads,
    slice: function (a, b) {
      var start = Math.max(0, a);
      var end = Math.min(b, bytes.length);
      reads.push([start, end]);
      var buf = new ArrayBuffer(Math.max(0, end - start));
      var view = new Uint8Array(buf);
      for (var i = 0; i < view.length; i++) view[i] = bytes[start + i];
      return { size: view.length, arrayBuffer: function () { return Promise.resolve(buf); } };
    }
  };
  return f;
}

/* --- 45a: 512KB 초과 파일, 앞에는 JPEG 없고 뒤(끝 512KB 안)에 있음 --- */
function runPhaseV1845a() {
  __T = [];
  app().setNotePhotos([]);
  setup33({});
  setupHeicPickStub();
  var f = v1845File(v1845Bytes(600 * 1024, 560000, 1406));
  globalThis.__F45A = f;
  app().pickNotePhotos([f]);
  return __T;
}

function checkPhaseV1845a() {
  __T = [];
  var s = app().noteStrip()[0] || {};
  eq('v1.8.45 뒤쪽 JPEG: 고른 즉시 그림 한 칸', byId('notePhotoPreview').querySelectorAll('img').length, 1);
  t('v1.8.45 뒤쪽 JPEG: 칸 주소는 내장 JPEG blob', function () {
    return { ok: /^blob:h44\/1$/.test(String(s.src)) && s.state === 'converting', info: JSON.stringify(s) };
  });
  eq('v1.8.45 뒤쪽 JPEG: 기다림 칸은 없음', byId('notePhotoPreview').querySelectorAll('.strip-wait').length, 0);
  eq('v1.8.45 뒤쪽 JPEG: 잘라 낸 조각은 image/jpeg', __H44.made[0] && __H44.made[0].type, 'image/jpeg');
  eq('v1.8.45 뒤쪽 JPEG: JPEG 크기만큼(1406)', __H44.made[0] && __H44.made[0].size, 1406);
  /* v1.8.47: 고르면 맨 위 16바이트를 먼저 보고 HEVC 썸네일 상자를 찾는다(작은 탐침) */
  eq('v1.8.47 HEVC 썸네일: 맨 위 16바이트만 먼저 본다', __F45A.reads[0] && __F45A.reads[0].join(','), '0,16');
  var _scan45a = __F45A.reads.filter(function (r) { return r[1] - r[0] > 16; });
  eq('v1.8.45 뒤쪽 JPEG: 본문은 앞·뒤 두 번만 읽음', _scan45a.length, 2);
  t('v1.8.45 뒤쪽 JPEG: 두 번째는 파일 끝 512KB', function () {
    var r = _scan45a[1] || [];
    return { ok: r[0] === 600 * 1024 - 512 * 1024 && r[1] === 600 * 1024, info: JSON.stringify(__F45A.reads) };
  });
  t('v1.8.45 뒤쪽 JPEG: SOI부터 EOI까지만 잘라 냄', function () {
    var arr = __H44.blobs[0] ? __H44.blobs[0].parts[0] : [];
    var head = [arr[0], arr[1], arr[2]];
    var tail = [arr[arr.length - 2], arr[arr.length - 1]];
    return { ok: head.join(',') === '255,216,255' && tail.join(',') === '255,217', info: head + ' / ' + tail };
  });
  eq('v1.8.45 뒤쪽 JPEG: 저장·전송용 값에는 아직 없음', app().notePhotos().length, 0);
  releaseHeicAt(0);
  return __T;
}

/* --- 45b: 512KB 이하 파일 — 앞 한 번만 읽는다 --- */
function runPhaseV1845b() {
  __T = [];
  app().setNotePhotos([]);
  setup33({});
  setupHeicPickStub();
  var f = v1845File(v1845Bytes(300 * 1024, 100, 1406), 'IMG_0045B.HEIC');
  globalThis.__F45B = f;
  app().pickNotePhotos([f]);
  return __T;
}

function checkPhaseV1845b() {
  __T = [];
  eq('v1.8.45 작은 파일: 고른 즉시 그림', byId('notePhotoPreview').querySelectorAll('img').length, 1);
  eq('v1.8.45 작은 파일: JPEG 크기만큼', __H44.made[0] && __H44.made[0].size, 1406);
  var _scan45b = __F45B.reads.filter(function (r) { return r[1] - r[0] > 16; });
  eq('v1.8.45 작은 파일: 본문은 한 번만 읽음', _scan45b.length, 1);
  t('v1.8.45 작은 파일: 읽은 구간은 처음부터', function () {
    var r = _scan45b[0] || [];
    return { ok: r[0] === 0 && r[1] === 300 * 1024, info: JSON.stringify(__F45B.reads) };
  });
  releaseHeicAt(0);
  return __T;
}

/* --- 45c: 앞에서 찾았으면 뒤는 읽지 않는다 --- */
function runPhaseV1845c() {
  __T = [];
  app().setNotePhotos([]);
  setup33({});
  setupHeicPickStub();
  var f = v1845File(v1845Bytes(600 * 1024, 1000, 1406), 'IMG_0045C.HEIC');
  globalThis.__F45C = f;
  app().pickNotePhotos([f]);
  return __T;
}

function checkPhaseV1845c() {
  __T = [];
  eq('v1.8.45 앞쪽 JPEG: 고른 즉시 그림', byId('notePhotoPreview').querySelectorAll('img').length, 1);
  eq('v1.8.45 앞쪽 JPEG: 조각 크기(1406)', __H44.made[0] && __H44.made[0].size, 1406);
  eq('v1.8.45 앞쪽 JPEG: 뒤는 읽지 않음(본문 한 번)', __F45C.reads.filter(function (r) {
    return r[1] - r[0] > 16;
  }).length, 1);
  releaseHeicAt(0);
  return __T;
}

/* --- 45d: 512KB 초과 파일에 JPEG가 어디에도 없으면 두 번 보고 ⏳ 폴백 --- */
function runPhaseV1845d() {
  __T = [];
  app().setNotePhotos([]);
  setup33({});
  setupHeicPickStub();
  var f = v1845File(v1845Bytes(600 * 1024, -1, 0), 'IMG_0045D.HEIC');
  globalThis.__F45D = f;
  app().pickNotePhotos([f]);
  return __T;
}

function checkPhaseV1845d() {
  __T = [];
  eq('v1.8.45 없는 파일: 그림이 없으면 칸을 숨김(v1.8.64)', byId('notePhotoPreview').querySelectorAll('.strip-item').length, 0);
  eq('v1.8.45 없는 파일: 그림 없음', byId('notePhotoPreview').querySelectorAll('img').length, 0);
  eq('v1.8.45 없는 파일: blob 주소를 만들지 않음', __H44.made.length, 0);
  eq('v1.8.45 없는 파일: 본문은 앞·뒤 두 번 읽음', __F45D.reads.filter(function (r) {
    return r[1] - r[0] > 16;
  }).length, 2);
  releaseHeicAt(0);
  return __T;
}

/* --- 45e: 꼭 512KB인 파일도 한 번만 읽는다(경계) --- */
function runPhaseV1845e() {
  __T = [];
  app().setNotePhotos([]);
  setup33({});
  setupHeicPickStub();
  var f = v1845File(v1845Bytes(512 * 1024, -1, 0), 'IMG_0045E.HEIC');
  globalThis.__F45E = f;
  app().pickNotePhotos([f]);
  return __T;
}

function checkPhaseV1845e() {
  __T = [];
  eq('v1.8.45 경계: 꼭 512KB는 본문 한 번만 읽음', __F45E.reads.filter(function (r) {
    return r[1] - r[0] > 16;
  }).length, 1);
  eq('v1.8.45 경계: JPEG 없으니 칸을 숨김(v1.8.64)', byId('notePhotoPreview').querySelectorAll('.strip-item').length, 0);
  releaseHeicAt(0);
  try { delete globalThis.HeicTo; } catch (e) { globalThis.HeicTo = undefined; }
  return __T;
}

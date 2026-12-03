/* quickjs용 아주 작은 DOM 스텁 — index.html 트리(__DOC__)를 실제 노드처럼 흉내낸다. */
(function () {
  'use strict';

  var registry = {};

  function Node(tag, attrs) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.nodeName = this.tagName;
    this.attributes = {};
    var a = attrs || {};
    for (var k in a) {
      if (Object.prototype.hasOwnProperty.call(a, k)) this.attributes[k] = String(a[k]);
    }
    this.childNodes = [];
    this.parentNode = null;
    this._text = '';
    this._listeners = {};
    /* v1.8.18: app.js가 CSS 변수(--vvh)를 넣고 지우는 통로도 흥내낸다 */
    this.style = {
      _props: {},
      setProperty: function (k, v) { this._props[k] = String(v); },
      removeProperty: function (k) { var had = Object.prototype.hasOwnProperty.call(this._props, k); delete this._props[k]; return had ? '' : ''; },
      getPropertyValue: function (k) { return Object.prototype.hasOwnProperty.call(this._props, k) ? this._props[k] : ''; },
      cssText: ''
    };
    this.hidden = Object.prototype.hasOwnProperty.call(this.attributes, 'hidden');
    this.value = this.attributes.value || '';
    this.files = null;
    this.checked = Object.prototype.hasOwnProperty.call(this.attributes, 'checked');
    this.className = this.attributes['class'] || '';
    this.id = this.attributes['id'] || '';
    if (this.id) registry[this.id] = this;
  }

  Object.defineProperty(Node.prototype, 'firstChild', {
    get: function () { return this.childNodes.length ? this.childNodes[0] : null; }
  });

  Object.defineProperty(Node.prototype, 'textContent', {
    get: function () {
      if (this.tagName === '#TEXT') return this._text;
      var out = this._text;
      for (var i = 0; i < this.childNodes.length; i++) out += this.childNodes[i].textContent;
      return out;
    },
    set: function (v) {
      this.childNodes = [];
      this._text = v === null || v === undefined ? '' : String(v);
    }
  });

  Object.defineProperty(Node.prototype, 'innerHTML', {
    get: function () { return ''; },
    set: function () { this.childNodes = []; this._text = ''; }
  });

  Object.defineProperty(Node.prototype, 'classList', {
    get: function () {
      var self = this;
      function list() { return String(self.className || '').split(/\s+/).filter(Boolean); }
      function save(arr) { self.className = arr.join(' '); }
      return {
        add: function (c) { var l = list(); if (l.indexOf(c) < 0) { l.push(c); save(l); } },
        remove: function (c) { save(list().filter(function (x) { return x !== c; })); },
        contains: function (c) { return list().indexOf(c) >= 0; },
        toggle: function (c, force) {
          var has = list().indexOf(c) >= 0;
          var want = force === undefined ? !has : !!force;
          if (want && !has) { var l = list(); l.push(c); save(l); }
          if (!want && has) save(list().filter(function (x) { return x !== c; }));
          return want;
        }
      };
    }
  });

  Object.defineProperty(Node.prototype, 'dataset', {
    get: function () {
      var out = {};
      for (var k in this.attributes) {
        if (k.indexOf('data-') === 0) {
          var name = k.slice(5).replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); });
          out[name] = this.attributes[k];
        }
      }
      return out;
    }
  });

  Node.prototype.appendChild = function (child) {
    if (!child) return child;
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  };
  Node.prototype.removeChild = function (child) {
    var i = this.childNodes.indexOf(child);
    if (i >= 0) { this.childNodes.splice(i, 1); child.parentNode = null; }
    return child;
  };
  /* v1.8.32: 브라우저처럼 끼워넣기·바꿔끼우기 (증분 그리기 점검에 쓴다) */
  Node.prototype.insertBefore = function (child, ref) {
    if (!child) return child;
    if (!ref) return this.appendChild(child);
    var i = this.childNodes.indexOf(ref);
    if (i < 0) return this.appendChild(child);
    child.parentNode = this;
    this.childNodes.splice(i, 0, child);
    return child;
  };
  Node.prototype.replaceChild = function (newChild, oldChild) {
    var i = this.childNodes.indexOf(oldChild);
    if (i < 0) return oldChild;
    if (newChild) newChild.parentNode = this;
    oldChild.parentNode = null;
    this.childNodes[i] = newChild;
    return oldChild;
  };
  Node.prototype.setAttribute = function (k, v) {
    this.attributes[k] = String(v);
    if (k === 'class') this.className = String(v);
    if (k === 'id') { this.id = String(v); registry[this.id] = this; }
    if (k === 'value') this.value = String(v);
    if (k === 'hidden') this.hidden = true;
  };
  Node.prototype.getAttribute = function (k) {
    return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null;
  };
  Node.prototype.hasAttribute = function (k) {
    return Object.prototype.hasOwnProperty.call(this.attributes, k);
  };
  Node.prototype.removeAttribute = function (k) {
    delete this.attributes[k];
    if (k === 'class') this.className = '';
  };
  Node.prototype.addEventListener = function (type, fn) {
    (this._listeners[type] = this._listeners[type] || []).push(fn);
  };
  Node.prototype.removeEventListener = function (type, fn) {
    var l = this._listeners[type];
    if (!l) return;
    var i = l.indexOf(fn);
    if (i >= 0) l.splice(i, 1);
  };
  Node.prototype.dispatchEvent = function (ev) {
    ev = ev || {};
    ev.type = ev.type || 'event';
    ev.target = ev.target || this;
    ev.preventDefault = ev.preventDefault || function () { ev.defaultPrevented = true; };
    ev.stopPropagation = ev.stopPropagation || function () {};
    var l = (this._listeners[ev.type] || []).slice();
    for (var i = 0; i < l.length; i++) l[i].call(this, ev);
    return true;
  };
  Node.prototype.click = function () { return this.dispatchEvent({ type: 'click' }); };
  Node.prototype.focus = function () { document.activeElement = this; };
  Node.prototype.blur = function () { if (document.activeElement === this) document.activeElement = null; };
  Node.prototype.select = function () {};
  Node.prototype.scrollIntoView = function () {};
  Node.prototype.querySelectorAll = function (sel) { return querySelectorAll(sel, this); };
  Node.prototype.querySelector = function (sel) { var r = querySelectorAll(sel, this); return r.length ? r[0] : null; };

  /* --- 선택자 (태그 / #id / .class / [attr] / [attr="v"] + 자손 결합) --- */
  function matchPart(node, part) {
    if (!node || !node.tagName || node.tagName === '#TEXT') return false;
    var i = 0;
    while (i < part.length) {
      var c = part[i];
      if (c === '#') {
        i++;
        var s = i;
        while (i < part.length && /[\w-]/.test(part[i])) i++;
        if (node.id !== part.slice(s, i)) return false;
      } else if (c === '.') {
        i++;
        var s2 = i;
        while (i < part.length && /[\w-]/.test(part[i])) i++;
        var cls = part.slice(s2, i);
        if (String(node.className || '').split(/\s+/).indexOf(cls) < 0) return false;
      } else if (c === '[') {
        var close = part.indexOf(']', i);
        if (close < 0) return false;
        var body = part.slice(i + 1, close);
        var eq = body.indexOf('=');
        if (eq < 0) {
          if (!node.hasAttribute(body.trim())) return false;
        } else {
          var name = body.slice(0, eq).trim();
          var val = body.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
          if (node.getAttribute(name) !== val) return false;
        }
        i = close + 1;
      } else if (/[a-zA-Z*]/.test(c)) {
        var s3 = i;
        while (i < part.length && /[\w*-]/.test(part[i])) i++;
        var tag = part.slice(s3, i).toLowerCase();
        if (tag !== '*' && node.tagName.toLowerCase() !== tag) return false;
      } else {
        i++;
      }
    }
    return true;
  }

  function descendants(node, out) {
    for (var i = 0; i < node.childNodes.length; i++) {
      var c = node.childNodes[i];
      if (c.tagName === '#TEXT') continue;
      out.push(c);
      descendants(c, out);
    }
    return out;
  }

  function querySelectorAll(sel, scope) {
    var parts = String(sel || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return [];
    var all = descendants(scope, []);
    var last = parts[parts.length - 1];
    var candidates = all.filter(function (n) { return matchPart(n, last); });
    if (parts.length === 1) return candidates;
    return candidates.filter(function (node) {
      var idx = parts.length - 2;
      var p = node.parentNode;
      while (p && idx >= 0) {
        if (matchPart(p, parts[idx])) idx--;
        p = p.parentNode;
      }
      return idx < 0;
    });
  }

  /* --- 트리 구성 --- */
  function build(data) {
    if (data.text !== undefined) {
      var t = new Node('#text', {});
      t.tagName = '#TEXT';
      t._text = data.text;
      return t;
    }
    var n = new Node(data.tag, data.attrs);
    (data.children || []).forEach(function (child) { n.appendChild(build(child)); });
    return n;
  }

  var htmlNode = build(globalThis.__DOC__);
  var bodyNode = querySelectorAll('body', htmlNode)[0] || new Node('body', {});
  var headNode = querySelectorAll('head', htmlNode)[0] || new Node('head', {});

  var document = {
    readyState: 'complete',
    activeElement: null,
    hidden: false,
    documentElement: htmlNode,
    body: bodyNode,
    head: headNode,
    createElement: function (tag) { return new Node(tag, {}); },
    /* v1.8.40: 인라인 SVG(동그라미 체크 상태 아이콘)를 앱이 createElementNS로 만든다 */
    createElementNS: function (ns, tag) {
      var n = new Node(tag, {});
      n.namespaceURI = ns;
      return n;
    },
    createTextNode: function (text) {
      var t = new Node('#text', {});
      t.tagName = '#TEXT';
      t._text = String(text);
      return t;
    },
    getElementById: function (id) { return registry[id] || null; },
    querySelector: function (sel) { var r = querySelectorAll(sel, htmlNode); return r.length ? r[0] : null; },
    querySelectorAll: function (sel) { return querySelectorAll(sel, htmlNode); },
    addEventListener: function (type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    removeEventListener: function () {},
    dispatchEvent: function (ev) {
      ev = ev || {};
      ev.type = ev.type || 'event';
      ev.target = ev.target || this;
      ev.preventDefault = ev.preventDefault || function () { ev.defaultPrevented = true; };
      var l = (this._listeners[ev.type] || []).slice();
      for (var i = 0; i < l.length; i++) l[i].call(this, ev);
      return true;
    },
    _listeners: {}
  };

  globalThis.document = document;
  globalThis.__REGISTRY__ = registry;
  globalThis.__ALL_NODES__ = function () { return descendants(htmlNode, [htmlNode]); };
})();

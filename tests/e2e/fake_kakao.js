// 화면 점검용 가짜 카카오 지도 SDK: 위경도를 화면 좌표로 단순 변환해 오버레이를 얹는다.
(function () {
  function LatLng(lat, lng) { this.lat = lat; this.lng = lng; }
  function Bounds() { this.pts = []; this.extend = p => this.pts.push(p); }
  function Map(el, o) {
    const self = this; self.el = el; self.center = o.center; self.level = o.level || 5; self.ovs = [];
    el.style.background = '#eef0e9'; el.style.overflow = 'hidden';
    el.innerHTML = '<div style="position:absolute;inset:0;background:repeating-linear-gradient(0deg,transparent 0 118px,#fff 118px 126px),repeating-linear-gradient(90deg,transparent 0 150px,#fff 150px 158px)"></div>' +
      '<div style="position:absolute;left:-10%;right:-10%;top:58%;height:80px;background:#c4dcf2;transform:rotate(-10deg)"></div>' +
      '<div style="position:absolute;left:55%;top:36%;width:150px;height:110px;background:#d4e8c8;border-radius:30px"></div>';
    self.scale = 9000;
    self.px = p => { const w = el.clientWidth, h = el.clientHeight; return [w / 2 + (p.lng - self.center.lng) * self.scale, h * 0.42 - (p.lat - self.center.lat) * self.scale * 1.25]; };
    self.layout = () => self.ovs.forEach(o => { const xy = self.px(o.position); o.content.style.left = xy[0] + 'px'; o.content.style.top = xy[1] + 'px'; });
    self.setCenter = p => { self.center = p; self.layout(); };
    self.panTo = p => { self.center = p; self.layout(); };
    self.setLevel = n => { self.level = n; };
    self.setBounds = b => {
      const la = b.pts.map(p => p.lat), ln = b.pts.map(p => p.lng);
      self.center = new LatLng((Math.min(...la) + Math.max(...la)) / 2, (Math.min(...ln) + Math.max(...ln)) / 2);
      const span = Math.max(Math.max(...ln) - Math.min(...ln), (Math.max(...la) - Math.min(...la)) * 1.4, 0.005);
      self.scale = (el.clientWidth * 0.7) / span; self.layout();
    };
    self.relayout = () => self.layout();
  }
  function CustomOverlay(o) {
    const self = this;
    self.position = o.position; self.content = o.content;
    self.content.style.position = 'absolute'; self.content.style.transform = 'translate(-50%,-100%)'; self.content.style.zIndex = o.zIndex || 0;
    self.setMap = m => {
      if (self.map) { self.map.ovs = self.map.ovs.filter(x => x !== self); if (self.content.parentNode) self.content.parentNode.removeChild(self.content); }
      self.map = m;
      if (m) { m.ovs.push(self); m.el.appendChild(self.content); m.layout(); }
    };
    self.setZIndex = z => { self.content.style.zIndex = z; };
    self.setPosition = p => { self.position = p; if (self.map) self.map.layout(); };
  }
  window.kakao = { maps: { load: cb => cb(), LatLng, LatLngBounds: Bounds, Map, CustomOverlay, Marker: function () {},
    event: { addListener() {} },
    services: { Status: { OK: 'OK', ZERO_RESULT: 'ZERO_RESULT' }, Places: function () { this.keywordSearch = (q, cb) => cb([], 'ZERO_RESULT'); },
      // v1.8.94: 좌표 → 주소
      Geocoder: function () { this.coord2Address = (lng, lat, cb) => setTimeout(() => cb([{ address: { address_name: '서울 성동구 성수동2가 289-10', region_3depth_name: '성수동2가' }, road_address: { address_name: '서울 성동구 성수이로 113', building_name: '' } }], 'OK'), 200); } } } };
})();

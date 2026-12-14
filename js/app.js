// =====================================================================
// 旅游地图主程序：地图、地区、行程、周边、我的行程、管理后台
// =====================================================================
(function () {
  const { $, t, L, esc, hint, busy, toast, km, gmapsPlace, gmapsRoute, db, store } = Core;
  const REGIONS = window.REGIONS;
  const regionById = id => REGIONS.find(r => r.id === id) || REGIONS[0];
  const DAY_COLORS = ['#E84A3B', '#2F6FED', '#14A37F', '#D9822B', '#8E44AD', '#C2185B', '#00897B'];
  const JAPAN = [[127.5, 30.0], [146.2, 45.7]];
  const isMobile = () => window.innerWidth <= 860;

  // ---------------- 状态 ----------------
  let tours = window.SAMPLE_TOURS.slice();
  let user = null, isAdmin = false;
  let stack = [];                      // 面板的"返回"记录
  let homeFilter = 'all', regionFilter = 'all';
  let trip = loadDraft();
  let curDay = 0;
  let pickMode = null;                 // 'plan' 或 { admin: 序号 }
  let adminTours = [], editing = null;

  function loadDraft() {
    try { const d = JSON.parse(store.get('tripDraft') || 'null'); if (d && Array.isArray(d.days) && d.days.length) return d; } catch (e) {}
    return { id: null, title: '', days: [[]], dirty: false };
  }
  function saveDraft() { store.set('tripDraft', JSON.stringify(trip)); if (typeof updateTripUI === 'function') updateTripUI(); }

  // ================= 地图 =================
  const map = new maplibregl.Map({
    container: 'map',
    style: 'https://tiles.openfreemap.org/styles/positron',
    bounds: JAPAN,
    fitBoundsOptions: { padding: pad() },
    attributionControl: { compact: true },
    maxBounds: [[115, 18], [160, 52]]
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  try { map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false }), 'bottom-right'); } catch (e) {}

  function pad() {
    if (isMobile()) return { top: 80, left: 30, right: 30, bottom: Math.round(window.innerHeight * 0.5) };
    return { top: 100, left: 480, right: 60, bottom: 60 };
  }
  function fit(bounds, maxZoom) {
    try { map.fitBounds(bounds, { padding: pad(), maxZoom: maxZoom || 14, duration: 900 }); } catch (e) {}
  }
  function fitPoints(pts, maxZoom) {
    if (!pts.length) return;
    if (pts.length === 1) return map.flyTo({ center: [pts[0].lng, pts[0].lat], zoom: maxZoom || 14, padding: pad(), duration: 900 });
    const b = new maplibregl.LngLatBounds();
    pts.forEach(p => b.extend([p.lng, p.lat]));
    fit(b, maxZoom);
  }

  // ---- 标记分组 ----
  const groups = { regions: [], tours: [], stops: [], nearby: [], plan: [] };
  function clear(g) { groups[g].forEach(m => m.remove()); groups[g] = []; }
  function addMarker(g, el, lng, lat, anchor) {
    const m = new maplibregl.Marker({ element: el, anchor: anchor || 'center' }).setLngLat([lng, lat]).addTo(map);
    groups[g].push(m); return m;
  }
  function el(cls, html) { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; }

  // ---- 路线线条 ----
  let mapReady = false, pendingRoute = null;
  map.on('load', () => {
    mapReady = true;
    addSpotLayers();
    map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'route-glow', type: 'line', source: 'route', paint: { 'line-color': ['get', 'color'], 'line-width': 10, 'line-opacity': 0.15 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': ['get', 'opacity'], 'line-dasharray': [2, 1.5] }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
    if (pendingRoute) setRoute(pendingRoute);
    addFeaturedLayers();
  });

  // ================= 地图上的全部景点 =================
  // 1) 所有景点：来自开放地图数据（放大后显示），类别：名胜、博物馆、城堡、寺社、动物园/水族馆/主题乐园等
  // 2) 精选景点：所有行程里的地点（★，缩小时也显示）
  const SPOT_CLASSES = ['attraction', 'museum', 'castle', 'monument', 'zoo', 'aquarium', 'theme_park', 'theatre'];
  const SPOT_FILTER = ['all', ['has', 'name'], ['any',
    ['in', ['get', 'class'], ['literal', SPOT_CLASSES]],
    ['all', ['==', ['get', 'class'], 'art_gallery'], ['!=', ['get', 'subclass'], 'artwork']]]];
  const WORSHIP_FILTER = ['all', ['has', 'name'], ['==', ['get', 'class'], 'place_of_worship']];
  const SPOT_COLOR = ['match', ['get', 'class'],
    'attraction', '#E84A3B', 'museum', '#7A5BA6', 'art_gallery', '#7A5BA6', 'theatre', '#7A5BA6',
    'castle', '#8D6E63', 'monument', '#8D6E63', 'place_of_worship', '#D9822B',
    'zoo', '#14A37F', 'aquarium', '#14A37F', 'theme_park', '#14A37F', '#555'];
  const poiName = () => Core.lang === 'ja'
    ? ['coalesce', ['get', 'name:ja'], ['get', 'name']]
    : Core.lang === 'en'
      ? ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']]
      : ['coalesce', ['get', 'name:zh-Hans'], ['get', 'name:zh'], ['get', 'name:ja'], ['get', 'name']];
  const labelKey = () => Core.lang === 'ja' ? 'ja' : Core.lang === 'en' ? 'en' : 'zh';
  const FOOD_CLASSES = ['restaurant', 'cafe', 'fast_food', 'bar', 'beer', 'ice_cream', 'bakery'];
  const FOOD_FILTER = ['all', ['has', 'name'], ['in', ['get', 'class'], ['literal', FOOD_CLASSES]]];
  function addSpotLayers() {
    try {
      const src = 'openmaptiles', sl = 'poi';
      // 餐厅・美食：放大到街道级别才显示（数量很多）
      map.addLayer({ id: 'food-dot', type: 'circle', source: src, 'source-layer': sl, minzoom: 14, filter: FOOD_FILTER,
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 2.5, 17, 5], 'circle-color': '#F08C00', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2 } });
      map.addLayer({ id: 'food-label', type: 'symbol', source: src, 'source-layer': sl, minzoom: 16, filter: FOOD_FILTER,
        layout: { 'text-field': poiName(), 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 0.8], 'text-anchor': 'top', 'text-optional': true },
        paint: { 'text-color': '#9a5a00', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
      map.addLayer({ id: 'spot-dot', type: 'circle', source: src, 'source-layer': sl, minzoom: 11, filter: SPOT_FILTER,
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3, 15, 6], 'circle-color': SPOT_COLOR, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
      map.addLayer({ id: 'worship-dot', type: 'circle', source: src, 'source-layer': sl, minzoom: 15, filter: WORSHIP_FILTER,
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 15, 3, 17, 5], 'circle-color': '#D9822B', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2 } });
      map.addLayer({ id: 'spot-label', type: 'symbol', source: src, 'source-layer': sl, minzoom: 13, filter: ['any', SPOT_FILTER, ['all', WORSHIP_FILTER, ['>=', ['zoom'], 16]]],
        layout: { 'text-field': poiName(), 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 0.9], 'text-anchor': 'top', 'text-max-width': 8, 'text-optional': true },
        paint: { 'text-color': '#3a3d48', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
      ['spot-dot', 'worship-dot', 'food-dot'].forEach(id => {
        map.on('click', id, e => { if (e.features.length) onSpotClick(e.features[0], false); });
        map.on('mouseenter', id, () => { if (!pickMode) map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', id, () => { if (!pickMode) map.getCanvas().style.cursor = ''; });
      });
    } catch (e) { console.warn('spot layers', e); }
  }
  function featuredGeo() {
    const seen = {}, features = [];
    tours.forEach(tr => (tr.stops || []).forEach(s => {
      if (!s.lat || !s.lng) return;
      const key = s.lat.toFixed(3) + ',' + s.lng.toFixed(3);
      if (seen[key]) { if (!seen[key].properties.tours.includes(tr.id)) seen[key].properties.tours += ',' + tr.id; return; }
      const f = { type: 'Feature', geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
        properties: { zh: (s.name && s.name.zh) || L(s.name), ja: (s.name && s.name.ja) || L(s.name), en: (s.name && (s.name.en || s.name.ja)) || L(s.name), type: s.type || 'sight', tours: tr.id, color: regionById(tr.region).color } };
      seen[key] = f; features.push(f);
    }));
    return { type: 'FeatureCollection', features };
  }
  function addFeaturedLayers() {
    map.addSource('wide', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'wide-dot', type: 'circle', source: 'wide', minzoom: 4, maxzoom: 11,
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 8, 3.5, 10, 5], 'circle-color': SPOT_COLOR, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } });
    map.addLayer({ id: 'wide-label', type: 'symbol', source: 'wide', minzoom: 9, maxzoom: 11,
      layout: { 'text-field': ['get', labelKey()], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 0.8], 'text-anchor': 'top', 'text-optional': true },
      paint: { 'text-color': '#3a3d48', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
    map.on('click', 'wide-dot', e => { if (e.features.length) onSpotClick(e.features[0], false); });
    map.on('mouseenter', 'wide-dot', () => { if (!pickMode) map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'wide-dot', () => { if (!pickMode) map.getCanvas().style.cursor = ''; });
    loadSpotData();
    map.addSource('featured', { type: 'geojson', data: featuredGeo() });
    map.addLayer({ id: 'featured-halo', type: 'circle', source: 'featured', minzoom: 5.5,
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 6, 14, 11], 'circle-color': ['get', 'color'], 'circle-opacity': 0.18 } });
    map.addLayer({ id: 'featured-dot', type: 'circle', source: 'featured', minzoom: 5.5,
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 4, 14, 7], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
    map.addLayer({ id: 'featured-label', type: 'symbol', source: 'featured', minzoom: 9,
      layout: { 'text-field': ['get', labelKey()], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true },
      paint: { 'text-color': '#15161d', 'text-halo-color': '#fff', 'text-halo-width': 2 } });
    map.on('click', 'featured-dot', e => { if (e.features.length) onSpotClick(e.features[0], true); });
    map.on('mouseenter', 'featured-dot', () => { if (!pickMode) map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'featured-dot', () => { if (!pickMode) map.getCanvas().style.cursor = ''; });
    applyCatFilters();
  }
  function refreshSpots() {
    if (!mapReady) return;
    try {
      if (map.getSource('featured')) map.getSource('featured').setData(featuredGeo());
      if (map.getLayer('featured-label')) map.setLayoutProperty('featured-label', 'text-field', ['get', labelKey()]);
      if (map.getLayer('spot-label')) map.setLayoutProperty('spot-label', 'text-field', poiName());
      if (map.getLayer('food-label')) map.setLayoutProperty('food-label', 'text-field', poiName());
      if (map.getLayer('wide-label')) map.setLayoutProperty('wide-label', 'text-field', ['get', labelKey()]);
    } catch (e) {}
  }
  let featuredVisible = true;
  function setFeaturedVisible(v) {
    featuredVisible = v;
    if (!mapReady) return;
    const show = v && !hiddenCats.has('featured');
    ['featured-halo', 'featured-dot', 'featured-label'].forEach(id => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', show ? 'visible' : 'none'); });
  }

  // ---- 图例：点一下显示 / 隐藏这一类景点 ----
  const CAT_GROUPS = { food: FOOD_CLASSES, attraction: ['attraction'], museum: ['museum', 'art_gallery', 'theatre'], history: ['castle', 'monument'], worship: ['place_of_worship'], fun: ['zoo', 'aquarium', 'theme_park'] };
  const hiddenCats = new Set();
  const hiddenClasses = () => [...hiddenCats].flatMap(c => CAT_GROUPS[c] || []);
  function applyCatFilters() {
    document.querySelectorAll('#mapLegend [data-cat]').forEach(b => b.classList.toggle('on', !hiddenCats.has(b.dataset.cat)));
    $('legendAll').classList.toggle('hidden', hiddenCats.size === 0);
    if (!mapReady) return;
    const notHidden = ['!', ['in', ['get', 'class'], ['literal', hiddenClasses()]]];
    try {
      if (map.getLayer('spot-dot')) map.setFilter('spot-dot', ['all', SPOT_FILTER, notHidden]);
      if (map.getLayer('worship-dot')) map.setLayoutProperty('worship-dot', 'visibility', hiddenCats.has('worship') ? 'none' : 'visible');
      if (map.getLayer('spot-label')) map.setFilter('spot-label', ['all', ['any', SPOT_FILTER, ['all', WORSHIP_FILTER, ['>=', ['zoom'], 16]]], notHidden]);
      if (map.getLayer('food-dot')) map.setLayoutProperty('food-dot', 'visibility', hiddenCats.has('food') ? 'none' : 'visible');
      if (map.getLayer('food-label')) map.setLayoutProperty('food-label', 'visibility', hiddenCats.has('food') ? 'none' : 'visible');
      if (map.getLayer('wide-dot')) map.setFilter('wide-dot', notHidden);
      if (map.getLayer('wide-label')) map.setFilter('wide-label', notHidden);
    } catch (e) {}
    setFeaturedVisible(featuredVisible);
    wideVis();
    setTimeout(updateSpotList, 200);
  }
  // 单击：显示 / 隐藏这一类（全部都隐藏了就自动恢复全部）
  // 双击：只看这一类；已经是"只看这一类"时再双击 = 恢复全部
  const ALL_CATS = () => Object.keys(CAT_GROUPS).concat('featured');
  function showAllCats() { hiddenCats.clear(); applyCatFilters(); }
  let legendTimer = null;
  document.querySelectorAll('#mapLegend [data-cat]').forEach(b => {
    b.onclick = () => {
      clearTimeout(legendTimer);
      legendTimer = setTimeout(() => {
        const c = b.dataset.cat;
        hiddenCats.has(c) ? hiddenCats.delete(c) : hiddenCats.add(c);
        if (ALL_CATS().every(x => hiddenCats.has(x))) { hiddenCats.clear(); toast(t('spot.allShown')); }
        applyCatFilters();
      }, 260);
    };
    b.ondblclick = () => {
      clearTimeout(legendTimer);
      const c = b.dataset.cat;
      const isSolo = !hiddenCats.has(c) && ALL_CATS().filter(x => x !== c).every(x => hiddenCats.has(x));
      if (isSolo) { hiddenCats.clear(); toast(t('spot.allShown')); }
      else { hiddenCats.clear(); ALL_CATS().forEach(x => { if (x !== c) hiddenCats.add(x); }); }
      applyCatFilters();
    };
  });
  $('legendAll').onclick = () => { clearTimeout(legendTimer); showAllCats(); };

  // ---- 景点弹窗 ----
  let popup = null;
  function closePopup() { if (popup) { popup.remove(); popup = null; } }
  const CAT = { restaurant: 'cat.food', cafe: 'cat.food', fast_food: 'cat.food', bar: 'cat.food', beer: 'cat.food', ice_cream: 'cat.food', bakery: 'cat.food', attraction: 'cat.attraction', museum: 'cat.museum', art_gallery: 'cat.museum', theatre: 'cat.museum', castle: 'cat.history', monument: 'cat.history', place_of_worship: 'cat.worship', zoo: 'cat.fun', aquarium: 'cat.fun', theme_park: 'cat.fun' };
  function showPopup(lngLat, html, bind) {
    closePopup();
    const node = document.createElement('div'); node.className = 'spotPop'; node.innerHTML = html;
    bind(node);
    popup = new maplibregl.Popup({ offset: 12, maxWidth: '280px', closeButton: true }).setLngLat(lngLat).setDOMContent(node).addTo(map);
  }
  function spotButtons(place) {
    return '<div class="popBtns"><button class="mini" data-pop="near">📍 ' + t('tour.nearby') + '</button><button class="mini" data-pop="add">＋ ' + t('tour.add') + '</button>' +
      '<a class="mini" target="_blank" rel="noopener" href="' + gmapsPlace(place) + '">Google ↗</a></div>';
  }
  function bindSpotButtons(node, place) {
    node.querySelector('[data-pop=near]').onclick = () => { closePopup(); go('nearby', place); };
    const btn = node.querySelector('[data-pop=add]');
    const had = findInTrip(place);
    if (had) setAddBtn(btn, had);
    else btn.onclick = () => { const r = addToPlan(place, true); if (r) setAddBtn(btn, r); };
  }
  function placeFromPoi(f) {
    const p = f.properties, c = f.geometry.coordinates;
    const name = { zh: p['name:zh-Hans'] || p['name:zh'] || p['name:ja'] || p.name, ja: p['name:ja'] || p.name, en: p['name:en'] || p.name_en || p.en || p['name:latin'] || p['name:ja'] || p.name };
    return { name, lat: +c[1].toFixed(5), lng: +c[0].toFixed(5), type: FOOD_CLASSES.includes(p.class) ? 'food' : 'sight' };
  }
  function placeFromFeatured(f) {
    const p = f.properties, c = f.geometry.coordinates;
    return { name: { zh: p.zh, ja: p.ja, en: p.en || p.ja }, lat: +(+c[1]).toFixed(5), lng: +(+c[0]).toFixed(5), type: p.type || 'sight' };
  }
  // 点地图上的景点：串联模式下直接加入行程，否则弹出介绍
  function onSpotClick(f, featured) {
    if (pickMode) return;
    const place = featured ? placeFromFeatured(f) : placeFromPoi(f);
    if (chainMode) return chainAdd(place);
    featured ? openFeaturedPopup(f) : openPoiPopup(f);
  }
  function openPoiPopup(f) {
    const p = f.properties, c = f.geometry.coordinates;
    const place = placeFromPoi(f);
    showPopup(c, '<small class="spotCat">' + t(CAT[p.class] || 'cat.attraction') + '</small><b>' + esc(L(place.name)) + '</b>' + hoursBox() + spotButtons(place), node => { bindSpotButtons(node, place); fillHours(node, place); });
  }
  function openFeaturedPopup(f) {
    const p = f.properties, c = f.geometry.coordinates;
    const place = placeFromFeatured(f); const name = place.name;
    const inTours = String(p.tours).split(',').map(id => tours.find(x => x.id === id)).filter(Boolean);
    const html = '<small class="spotCat">◉ ' + t('spot.featured') + '</small><b>' + esc(L(name)) + '</b>' +
      (inTours.length ? '<div class="popTours"><small>' + t('spot.inTour') + '</small>' + inTours.map(tr => '<button data-tour-pop="' + esc(tr.id) + '">' + esc(tr.emoji || '') + ' ' + esc(L(tr.title)) + ' →</button>').join('') + '</div>' : '') +
      hoursBox() + spotButtons(place);
    showPopup(c, html, node => {
      bindSpotButtons(node, place); fillHours(node, place);
      node.querySelectorAll('[data-tour-pop]').forEach(b => b.onclick = () => { closePopup(); go('tour', b.dataset.tourPop); });
    });
  }
  function setRoute(lines) {   // lines: [{ pts:[{lat,lng}], color, opacity }]
    const data = { type: 'FeatureCollection', features: lines.filter(l => (l.coords || l.pts).length > 1).map(l => ({ type: 'Feature', properties: { color: l.color, opacity: l.opacity == null ? 0.9 : l.opacity }, geometry: { type: 'LineString', coordinates: l.coords || l.pts.map(p => [p.lng, p.lat]) } })) };
    if (!mapReady) { pendingRoute = lines; return; }
    map.getSource('route').setData(data);
  }

  // 缩小时显示地区标签，放大后隐藏
  const zoomClass = () => $('map').classList.toggle('zoomed', map.getZoom() > 6.3);
  map.on('zoom', zoomClass);

  // 点选模式：在地图上点一个位置
  map.on('click', async e => {
    if (!pickMode) return;
    const { lng, lat } = e.lngLat;
    const mode = pickMode; setPick(null);
    if (mode === 'plan') {
      const name = await reverseName(lat, lng);
      addToPlan({ name, lat: +lat.toFixed(5), lng: +lng.toFixed(5), type: 'custom' });
    } else if (mode && mode.admin != null) {
      const row = $('adminForm').querySelector('[data-stop="' + mode.admin + '"]');
      if (row) { row.querySelector('[name=lat]').value = lat.toFixed(5); row.querySelector('[name=lng]').value = lng.toFixed(5); }
    }
  });
  function setPick(mode) {
    pickMode = mode;
    $('pickHint').textContent = t('plan.picking');
    $('pickHint').classList.toggle('hidden', !mode);
    map.getCanvas().style.cursor = mode ? 'crosshair' : '';
  }
  $('pickHint').onclick = () => setPick(null);

  // ================= 面板导航 =================
  const VIEWS = ['home', 'region', 'tour', 'nearby', 'random', 'planner', 'admin'];
  function go(name, arg, push) {
    if (push !== false && stack.length) { const top = stack[stack.length - 1]; if (top.name === name && top.arg === arg) push = false; }
    if (push !== false) stack.push({ name, arg });
    VIEWS.forEach(v => $('v-' + v).classList.toggle('hidden', v !== name));
    document.querySelectorAll('.navBtn').forEach(b => b.classList.toggle('on', b.dataset.go === name || (name === 'region' && b.dataset.go === 'home') || (name === 'tour' && b.dataset.go === 'tours')));
    $('panelBody').scrollTop = 0;
    $('panel').classList.remove('min');
    if (name !== 'nearby') clear('nearby');
    if (name !== 'planner' && name !== 'random') clear('plan');
    if (name !== 'tour') clear('stops');
    closePopup();
    setFeaturedVisible(!(name === 'tour' || name === 'planner'));
    ({ home: viewHome, region: viewRegion, tour: viewTour, nearby: viewNearby, random: viewRandom, planner: viewPlanner, admin: viewAdmin })[name](arg);
    if (chainMode && name !== 'planner') drawPlanOnMap(false);
    updateTripUI();
  }
  function back() { stack.pop(); const p = stack.pop() || { name: 'home' }; go(p.name, p.arg); }
  document.querySelectorAll('[data-back]').forEach(b => b.onclick = back);
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
    $('userMenu').classList.add('hidden');
    const g = b.dataset.go;
    if (g === 'tours') { go('home'); setTimeout(() => $('homeTours').scrollIntoView({ behavior: 'smooth' }), 50); }
    else go(g);
  }));
  $('brandLink').onclick = e => { e.preventDefault(); stack = []; go('home'); };
  $('grip').onclick = () => $('panel').classList.toggle('min');

  // ================= 通用卡片 =================
  function tourMeta(tr) {
    return esc(L(regionById(tr.region).name)) + ' · ' + t('common.days', { n: tr.days }) + ' · ' + t('common.stops', { n: (tr.stops || []).length });
  }
  function tourCard(tr) {
    const r = regionById(tr.region);
    return '<button class="card" data-tour="' + esc(tr.id) + '" style="--c:' + r.color + '">' +
      '<span class="cardIcon">' + esc(tr.emoji || '📍') + '</span>' +
      '<span class="cardBody"><b>' + esc(L(tr.title)) + '</b><small>' + tourMeta(tr) + '</small><span class="cardSum">' + esc(L(tr.summary)) + '</span></span>' +
      '<span class="cardDays">' + tr.days + '<i>' + (Core.lang === 'ja' ? '日' : Core.lang === 'en' ? 'd' : '天') + '</i></span></button>';
  }
  function bindCards(root) { root.querySelectorAll('[data-tour]').forEach(b => b.onclick = () => go('tour', b.dataset.tour)); }
  function filterChips(container, current, onPick) {
    container.innerHTML = ['all', 'day', 'multi'].map(k => '<button class="chip' + (k === current ? ' on' : '') + '" data-f="' + k + '">' + t('filter.' + k) + '</button>').join('');
    container.querySelectorAll('[data-f]').forEach(b => b.onclick = () => onPick(b.dataset.f));
  }
  const byFilter = f => tr => f === 'all' || (f === 'day' ? tr.days === 1 : tr.days > 1);

  // 地图上：地区标签 + 行程图钉
  function showRegionPins() {
    clear('regions');
    REGIONS.forEach(r => {
      const n = tours.filter(tr => tr.region === r.id).length;
      const e = el('regionPin', '<b>' + esc(L(r.name)) + '</b><small>' + r.en + (n ? ' · ' + n : '') + '</small>');
      e.style.setProperty('--c', r.color);
      e.onclick = ev => { ev.stopPropagation(); go('region', r.id); };
      addMarker('regions', e, r.center[0], r.center[1]);
    });
    zoomClass();
  }
  function showTourPins(list) {
    clear('tours');
    list.forEach(tr => {
      const s = (tr.stops || [])[0]; if (!s) return;
      const e = el('tourPin', '<span>' + esc(tr.emoji || '📍') + '</span><b>' + esc(L(tr.title)) + '</b>');
      e.style.setProperty('--c', regionById(tr.region).color);
      e.onclick = ev => { ev.stopPropagation(); go('tour', tr.id); };
      addMarker('tours', e, s.lng, s.lat, 'bottom');
    });
  }

  // ================= 首页 =================
  function viewHome() {
    $('regionGrid').innerHTML = REGIONS.map(r => {
      const n = tours.filter(tr => tr.region === r.id).length;
      return '<button class="regionCard" data-region="' + r.id + '" style="--c:' + r.color + '"><span class="rk">' + esc(r.name.ja) + '</span><b>' + esc(L(r.name)) + '</b><small>' + r.en + '</small><i>' + n + '</i></button>';
    }).join('');
    $('regionGrid').querySelectorAll('[data-region]').forEach(b => b.onclick = () => go('region', b.dataset.region));
    const list = tours;
    $('homeTours').innerHTML = list.map(tourCard).join('');
    bindCards($('homeTours'));
    showRegionPins(); showTourPins(list); setRoute([]);
    fit(JAPAN, 5);
  }

  // ================= 地区 =================
  let regionTab = 'spots', curRegion = null;
  function viewRegion(id) {
    const r = regionById(id); curRegion = id;
    const all = tours.filter(tr => tr.region === id);
    $('regionHero').innerHTML = '<div class="bigKanji" style="--c:' + r.color + '">' + esc(r.name.ja) + '</div><div class="kicker">' + r.en + '</div><h2 class="h1">' + esc(L(r.name)) + '</h2><p class="lead">' + t('region.tours', { n: all.length }) + '</p>';
    $('regionTabs').querySelectorAll('[data-rtab]').forEach(b => {
      b.classList.toggle('on', b.dataset.rtab === regionTab);
      b.onclick = () => { regionTab = b.dataset.rtab; viewRegion(id); };
    });
    $('rPaneSpots').classList.toggle('hidden', regionTab !== 'spots');
    $('rPaneTours').classList.toggle('hidden', regionTab !== 'tours');
    // 行程
    const list = all;
    $('regionTours').innerHTML = list.length ? list.map(tourCard).join('') : '<p class="empty">' + t('region.none') + '</p>';
    bindCards($('regionTours'));
    // 城市快捷按钮
    $('cityChips').innerHTML = (r.cities || []).map((c, i) => '<button class="chip" data-city="' + i + '">📍 ' + esc(L(c)) + '</button>').join('');
    $('cityChips').querySelectorAll('[data-city]').forEach(b => b.onclick = () => {
      const c = r.cities[+b.dataset.city];
      map.flyTo({ center: c.c, zoom: 13.5, padding: pad(), duration: 1200 });
    });
    showRegionPins(); showTourPins(all); setRoute([]);
    fit(r.bounds, 9);
    updateSpotList();
  }

  // 景点列表：精选景点 + 当前地图范围里能看到的所有景点（跟着地图移动更新）
  function regionFeatured(id) {
    const seen = {}, out = [];
    tours.filter(tr => tr.region === id).forEach(tr => (tr.stops || []).forEach(s => {
      const k = s.lat.toFixed(3) + ',' + s.lng.toFixed(3); if (seen[k]) return; seen[k] = 1;
      out.push({ name: s.name, lat: s.lat, lng: s.lng, cls: 'featured', tour: tr }); }));
    return out;
  }
  function spotItem(x, i) {
    const color = x.cls === 'featured' ? regionById(x.tour.region).color : ({ attraction: '#E84A3B', museum: '#7A5BA6', art_gallery: '#7A5BA6', theatre: '#7A5BA6', castle: '#8D6E63', monument: '#8D6E63', place_of_worship: '#D9822B', zoo: '#14A37F', aquarium: '#14A37F', theme_park: '#14A37F' }[x.cls] || '#555');
    const sub = x.cls === 'featured' ? '◉ ' + esc(L(x.tour.title)) : t(CAT[x.cls] || 'cat.attraction');
    return '<div class="sItem" data-si="' + i + '"><span class="sDot' + (x.cls === 'featured' ? ' big' : '') + '" style="background:' + color + '"></span>' +
      '<div><b>' + esc(L(x.name)) + '</b><small>' + sub + '</small></div>' +
      '<button class="mini" data-snear="' + i + '" title="' + t('tour.nearby') + '">📍</button><button class="mini" data-sadd="' + i + '" title="' + t('tour.add') + '">＋</button></div>';
  }
  function bindSpotItems(root, arr) {
    root.querySelectorAll('[data-si]').forEach(row => row.onclick = () => {
      const x = arr[+row.dataset.si];
      map.flyTo({ center: [x.lng, x.lat], zoom: Math.max(map.getZoom(), 15), padding: pad(), duration: 800 });
      if (x.cls === 'featured') setTimeout(() => openFeaturedPopup({ properties: { zh: x.name.zh || L(x.name), ja: x.name.ja || L(x.name), tours: x.tour.id, type: 'sight' }, geometry: { coordinates: [x.lng, x.lat] } }), 850);
      else if (x.f) setTimeout(() => openPoiPopup(x.f), 850);
    });
    root.querySelectorAll('[data-snear]').forEach(b => b.onclick = e => { e.stopPropagation(); const x = arr[+b.dataset.snear]; go('nearby', { name: x.name, lat: x.lat, lng: x.lng }); });
    root.querySelectorAll('[data-sadd]').forEach(b => b.onclick = e => { e.stopPropagation(); const x = arr[+b.dataset.sadd]; addToPlan({ name: x.name, lat: x.lat, lng: x.lng, type: 'sight' }, true); });
  }
  function updateSpotList() {
    if ($('v-region').classList.contains('hidden') || regionTab !== 'spots' || !curRegion) return;
    const featured = hiddenCats.has('featured') ? [] : regionFeatured(curRegion);
    let inView = [];
    if (mapReady && map.getZoom() >= 11) {
      let fs = [];
      try { fs = map.queryRenderedFeatures({ layers: ['spot-dot', 'worship-dot'].filter(l => map.getLayer(l)) }); } catch (e) {}
      const seen = new Set(featured.map(x => L(x.name)));
      const order = { attraction: 0, castle: 1, museum: 2, zoo: 3, aquarium: 3, theme_park: 3, monument: 4, art_gallery: 5, theatre: 5, place_of_worship: 6 };
      fs.forEach(f => {
        const p = f.properties, c = f.geometry.coordinates;
        const name = { zh: p['name:zh-Hans'] || p['name:zh'] || p['name:ja'] || p.name, ja: p['name:ja'] || p.name, en: p['name:en'] || p.name_en || p['name:ja'] || p.name };
        const key = L(name); if (!key || seen.has(key)) return; seen.add(key);
        inView.push({ name, lat: +c[1].toFixed(5), lng: +c[0].toFixed(5), cls: p.class, rank: p.rank || 99, f });
      });
      inView.sort((a, b) => (order[a.cls] ?? 9) - (order[b.cls] ?? 9) || a.rank - b.rank);
      inView = inView.slice(0, 120);
    } else if (wideAll) {
      const hide = new Set(hiddenClasses()), seen = new Set(featured.map(x => L(x.name)));
      let bounds = null; try { bounds = map.getBounds(); } catch (e) {}
      const order = { attraction: 0, castle: 1, museum: 2, zoo: 3, aquarium: 3, theme_park: 3, monument: 4, art_gallery: 5, theatre: 5, place_of_worship: 6 };
      wideAll.features.forEach(f => {
        const p = f.properties, c = f.geometry.coordinates;
        if (hide.has(p.class)) return;
        if (bounds && bounds.contains && !bounds.contains(c)) return;
        const name = { zh: p.zh, ja: p.ja, en: p.en || p.ja }; const key = L(name);
        if (seen.has(key)) return; seen.add(key);
        inView.push({ name, lat: +c[1].toFixed(5), lng: +c[0].toFixed(5), cls: p.class, rank: 99, f });
      });
      inView.sort((a, b) => (order[a.cls] ?? 9) - (order[b.cls] ?? 9));
      inView = inView.slice(0, 150);
    }
    const all = featured.concat(inView);
    let html = '<h3 class="secTitle">' + t('spot.featuredHere') + '</h3>' + (featured.length ? featured.map((x, i) => spotItem(x, i)).join('') : '<p class="empty">—</p>');
    html += '<h3 class="secTitle">' + t('spot.inView', { n: inView.length }) + '</h3>';
    html += inView.length ? inView.map((x, i) => spotItem(x, featured.length + i)).join('') + '<p class="fine">' + t('spot.moreInView') + '</p>'
      : '<p class="empty">' + (wideLoading ? t('spot.loadingRegion') : t('spot.zoomMore')) + '</p>';
    $('spotList').innerHTML = html;
    bindSpotItems($('spotList'), all);
  }
  map.on('moveend', () => setTimeout(updateSpotList, 300));

  // ================= 行程详情 =================
  function viewTour(id) {
    const tr = tours.find(x => x.id === id);
    if (!tr) return go('home', null, false);
    const r = regionById(tr.region);
    const days = Math.max(tr.days || 1, ...(tr.stops || []).map(s => s.day || 1));
    let html = '<div class="tourHero" style="--c:' + r.color + '"><span class="tourEmoji">' + esc(tr.emoji || '📍') + '</span>' +
      '<div><div class="kicker">' + tourMeta(tr) + '</div><h2 class="h1">' + esc(L(tr.title)) + '</h2></div></div>' +
      '<p class="lead">' + esc(L(tr.summary)) + '</p>' +
      '<div class="btnRow"><button class="primaryBtn" id="addAll">' + t('tour.addAll') + '</button>' +
      '<a class="ghostBtn" target="_blank" rel="noopener" href="' + gmapsRoute(tr.stops || []) + '">' + t('tour.gmaps') + ' ↗</a></div>';
    for (let d = 1; d <= days; d++) {
      const stops = (tr.stops || []).map((s, i) => ({ s, i })).filter(x => (x.s.day || 1) === d);
      if (!stops.length) continue;
      if (days > 1) html += '<h3 class="dayHead" style="--c:' + DAY_COLORS[(d - 1) % DAY_COLORS.length] + '">' + t('common.day', { n: d }) + '</h3>';
      html += '<ol class="timeline">' + stops.map(({ s, i }) => '<li style="--c:' + DAY_COLORS[(d - 1) % DAY_COLORS.length] + '">' +
        '<span class="tlDot">' + (i + 1) + '</span><div class="tlBody">' +
        '<div class="tlTop"><span class="time">' + esc(s.time || '') + '</span><span class="badge">' + t('type.' + (s.type || 'sight')) + '</span></div>' +
        '<button class="tlName" data-fly="' + i + '">' + esc(L(s.name)) + '</button>' +
        '<p>' + esc(L(s.note)) + '</p>' +
        '<div class="tlBtns"><button class="mini" data-near="' + i + '">📍 ' + t('tour.nearby') + '</button><button class="mini" data-add="' + i + '">＋ ' + t('tour.add') + '</button></div>' +
        '</div></li>').join('') + '</ol>';
    }
    const tips = tr.tips || {};
    html += '<h3 class="secTitle">' + t('tour.tips') + '</h3><div class="tips">' +
      [['food', '🍜'], ['stay', '🛏️'], ['transport', '🚃']].map(([k, ic]) => L(tips[k]) ? '<div class="tip"><span>' + ic + '</span><b>' + t('tips.' + k) + '</b><p>' + esc(L(tips[k])) + '</p></div>' : '').join('') + '</div>';
    $('tourBody').innerHTML = html;

    const stops = tr.stops || [];
    $('addAll').onclick = () => {
      if (trip.days.some(d => d.length) && trip.dirty !== false && !confirm(t('plan.confirmNew'))) return;
      trip = { id: null, title: L(tr.title), days: [], dirty: true };
      for (let d = 1; d <= days; d++) trip.days.push(stops.filter(s => (s.day || 1) === d).map(s => ({ name: s.name, lat: s.lat, lng: s.lng, type: s.type || 'sight' })));
      if (!trip.days.length) trip.days = [[]];
      curDay = 0; saveDraft(); go('planner');
    };
    $('tourBody').querySelectorAll('[data-fly]').forEach(b => b.onclick = () => { const s = stops[+b.dataset.fly]; map.flyTo({ center: [s.lng, s.lat], zoom: 15, padding: pad() }); });
    $('tourBody').querySelectorAll('[data-near]').forEach(b => b.onclick = () => { const s = stops[+b.dataset.near]; go('nearby', { name: s.name, lat: s.lat, lng: s.lng }); });
    $('tourBody').querySelectorAll('[data-add]').forEach(b => b.onclick = () => { const s = stops[+b.dataset.add]; addToPlan({ name: s.name, lat: s.lat, lng: s.lng, type: s.type || 'sight' }, true); });

    // 地图：编号图钉 + 每天一条线
    clear('tours'); clear('stops');
    stops.forEach((s, i) => {
      const e = el('stopPin', '<b>' + (i + 1) + '</b>');
      e.style.setProperty('--c', DAY_COLORS[((s.day || 1) - 1) % DAY_COLORS.length]);
      e.title = L(s.name);
      e.onclick = ev => { ev.stopPropagation(); const li = $('tourBody').querySelector('[data-fly="' + i + '"]'); if (li) li.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
      addMarker('stops', e, s.lng, s.lat);
    });
    const lines = [];
    for (let d = 1; d <= days; d++) lines.push({ pts: stops.filter(s => (s.day || 1) === d), color: DAY_COLORS[(d - 1) % DAY_COLORS.length] });
    setRoute(lines);
    fitPoints(stops, 13);
  }

  // ---- OpenStreetMap 查询（公共服务器偶尔会忙，依次尝试几个镜像）----
  // 依次（错开 2.5 秒）向几个服务器同时发请求，谁先回答就用谁
  async function overpass(q, ms) {
    const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
      'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
    const ctrls = [];
    const one = (url, i) => new Promise((ok, bad) => setTimeout(async () => {
      if (ctrls.done) return bad(new Error('done'));
      const ctrl = new AbortController(); ctrls.push(ctrl); const timer = setTimeout(() => ctrl.abort(), ms || 15000);
      try {
        const res = await fetch(url, { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const j = await res.json(); if (j.remark && /error|timed out/i.test(j.remark) && !(j.elements || []).length) throw new Error(j.remark);
        ok(j);
      } catch (e) { bad(e); } finally { clearTimeout(timer); }
    }, i * 2500));
    try { const j = await Promise.any(SERVERS.map(one)); ctrls.done = true; ctrls.forEach(c => c.abort()); return j; }
    catch (e) { throw new Error('overpass'); }
  }


  // ---- 全日本知名景点数据（data/spots-*.csv，由 build-spots.sh 从 Wikidata 生成）----
  // 缩小看地区时也能显示；放大到城市后由地图自带的详细景点接手
  const SPOT_FILES = { museum: 'museum', castle: 'castle', worship: 'place_of_worship', fun: 'zoo', attraction: 'attraction' };
  let wideAll = null, wideLoading = false;
  function parseCSV(text) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += c;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }
  async function loadSpotData() {
    if (wideAll || wideLoading) return;
    wideLoading = true;
    const features = [], seen = new Set();
    await Promise.all(Object.keys(SPOT_FILES).map(async f => {
      try {
        const res = await fetch('data/spots-' + f + '.csv', { cache: 'force-cache' });
        if (!res.ok) return;
        const rows = parseCSV(await res.text()); const h = rows.shift() || [];
        const ix = k => h.indexOf(k);
        const iI = ix('item'), iJ = ix('ja'), iZ = ix('zh'), iE = ix('en'), iLa = ix('lat'), iLo = ix('lon');
        rows.forEach(r => {
          const lat = +r[iLa], lng = +r[iLo], ja = r[iJ];
          if (!ja || !isFinite(lat) || !isFinite(lng) || seen.has(r[iI])) return;
          seen.add(r[iI]);
          features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] },
            properties: { class: SPOT_FILES[f], name: ja, 'name:ja': ja, 'name:zh': r[iZ] || '', 'name:en': (iE >= 0 && r[iE]) || '', zh: r[iZ] || ja, ja, en: (iE >= 0 && r[iE]) || ja } });
        });
      } catch (e) {}
    }));
    wideAll = { type: 'FeatureCollection', features };
    wideLoading = false;
    setWide(wideAll);
    updateSpotList();
  }
  function setWide(data) {
    if (mapReady && map.getSource('wide')) map.getSource('wide').setData(data || { type: 'FeatureCollection', features: [] });
  }
  // 看全日本时点太多：默认放大到地区才显示；如果用图例选了类别，就全日本都显示
  function wideVis() {
    if (!mapReady) return;
    const v = map.getZoom() >= 6.3 || hiddenCats.size > 0;
    ['wide-dot', 'wide-label'].forEach(id => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none'); });
  }
  map.on('zoomend', () => wideVis());

  // ================= 周边：餐厅 / 交通 / 住宿 =================
  const nearbyCache = {};
  let nearbyTab = 'food';
  async function fetchNearby(p) {
    const key = p.lat.toFixed(4) + ',' + p.lng.toFixed(4);
    if (nearbyCache[key]) return nearbyCache[key];
    const a = '(around:{r},' + p.lat + ',' + p.lng + ')';
    const q = '[out:json][timeout:25];(' +
      'nwr' + a.replace('{r}', 700) + '[amenity~"^(restaurant|cafe|fast_food|izakaya|food_court)$"];' +
      'node' + a.replace('{r}', 600) + '[highway=bus_stop];' +
      'nwr' + a.replace('{r}', 1500) + '[railway=station];' +
      'nwr' + a.replace('{r}', 1500) + '[tourism~"^(hotel|hostel|guest_house|motel|apartment)$"];' +
      ');out center tags 300;';
    const json = await overpass(q, 15000);
    const out = { food: [], transit: [], stay: [] };
    const seen = new Set();
    (json.elements || []).forEach(x => {
      const lat = x.lat != null ? x.lat : x.center && x.center.lat, lng = x.lon != null ? x.lon : x.center && x.center.lon;
      if (lat == null) return;
      const g = x.tags || {};
      const cat = g.amenity ? 'food' : (g.tourism ? 'stay' : 'transit');
      const name = { zh: g['name:zh'] || g['name:zh-Hans'] || g.name || g['name:en'] || '', ja: g['name:ja'] || g.name || g['name:en'] || '', en: g['name:en'] || g.name || '' };
      const dedupe = cat + (name.ja || name.zh) ;
      if (cat === 'transit' && seen.has(dedupe)) return; seen.add(dedupe);
      let sub = '';
      if (cat === 'transit') sub = g.railway === 'station' ? t('nearby.station') : t('nearby.bus');
      if (cat === 'food') sub = (g.cuisine || g.amenity || '').replace(/_/g, ' ').replace(/;/g, ' / ');
      if (cat === 'stay') sub = g.tourism;
      out[cat].push({ name, lat, lng, sub, cat, oh: g.opening_hours || '', d: km(p, { lat, lng }) });
    });
    Object.keys(out).forEach(k => { out[k].sort((a, b) => a.d - b.d); out[k] = out[k].slice(0, 40); });
    nearbyCache[key] = out;
    return out;
  }
  async function viewNearby(p) {
    if (!p) return go('home', null, false);
    $('nearbyPlace').textContent = L(p.name);
    $('nearbyList').innerHTML = '<p class="empty">' + t('common.loading') + '</p>';
    $('nearbyTabs').innerHTML = '';
    clear('nearby');
    const c = el('centerPin', '<span></span>'); addMarker('nearby', c, p.lng, p.lat);
    map.flyTo({ center: [p.lng, p.lat], zoom: 15, padding: pad(), duration: 900 });
    let data;
    try { data = await fetchNearby(p); }
    catch (e) {
      $('nearbyList').innerHTML = '<p class="empty err">' + t('nearby.error') + '</p><button class="ghostBtn small" id="nearRetry">↻</button>';
      $('nearRetry').onclick = () => viewNearby(p); return;
    }
    if ($('v-nearby').classList.contains('hidden')) return;
    const draw = () => {
      $('nearbyTabs').innerHTML = [['food', '🍜'], ['transit', '🚏'], ['stay', '🛏️']].map(([k, ic]) =>
        '<button class="tab' + (k === nearbyTab ? ' on' : '') + '" data-tab="' + k + '">' + ic + ' ' + t('nearby.' + k) + ' <i>' + data[k].length + '</i></button>').join('');
      $('nearbyTabs').querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { nearbyTab = b.dataset.tab; draw(); });
      const list = data[nearbyTab];
      $('nearbyList').innerHTML = list.length ? list.map((x, i) => '<div class="nItem" data-i="' + i + '"><span class="nDot ' + x.cat + '"></span><div><b>' + esc(L(x.name) || '—') + '</b><small>' + esc(x.sub || '') + ' · ' + (x.d < 1 ? Math.round(x.d * 1000) + 'm' : x.d.toFixed(1) + 'km') + '</small>' + (x.oh ? '<small class="nHours">' + todayHours(x.oh) + '</small>' : '') + '</div>' +
        '<a class="mini" target="_blank" rel="noopener" href="' + gmapsPlace(x) + '">' + t('nearby.open') + ' ↗</a>' +
        '<button class="mini" data-addn="' + i + '">＋</button></div>').join('') : '<p class="empty">' + t('nearby.empty') + '</p>';
      $('nearbyList').querySelectorAll('[data-addn]').forEach(b => b.onclick = e => { e.stopPropagation(); const x = list[+b.dataset.addn]; addToPlan({ name: x.name, lat: x.lat, lng: x.lng, type: x.cat === 'food' ? 'food' : x.cat === 'stay' ? 'stay' : 'custom' }, true); });
      $('nearbyList').querySelectorAll('.nItem').forEach(row => row.onclick = () => { const x = list[+row.dataset.i]; map.flyTo({ center: [x.lng, x.lat], zoom: 17, padding: pad() }); });
      // 地图
      groups.nearby.slice(1).forEach(m => m.remove()); groups.nearby = groups.nearby.slice(0, 1);
      list.forEach(x => { const e = el('nPin ' + x.cat, ''); e.title = L(x.name); addMarker('nearby', e, x.lng, x.lat); });
    };
    draw();
  }

  // ================= 我的行程 =================
  function planPoints(d) { return (trip.days[d] || []); }
  // 找这个地点是否已经在行程里（同名或 40 米以内）→ 返回 {d, i}
  function findInTrip(item) {
    const nm = L(item.name);
    for (let d = 0; d < trip.days.length; d++) for (let i = 0; i < trip.days[d].length; i++) {
      const s = trip.days[d][i];
      if ((nm && L(s.name) === nm && km(s, item) < 0.3) || km(s, item) < 0.04) return { d, i };
    }
    return null;
  }
  function addToPlan(item, stay) {
    if (!trip.days[curDay]) curDay = 0;
    const had = findInTrip(item);
    if (had && stay) { toast(t('tour.already', { n: had.d + 1, k: had.i + 1 }), () => { curDay = had.d; go('planner'); }); return { dup: true, d: had.d, i: had.i }; }
    trip.days[curDay].push(item); trip.dirty = true; saveDraft();
    const res = { dup: false, d: curDay, i: trip.days[curDay].length - 1 };
    toast(t('tour.addedGo', { n: curDay + 1 }), () => { curDay = res.d; go('planner'); });
    const bar = $('tripBar'); bar.classList.remove('bump'); void bar.offsetWidth; bar.classList.add('bump');
    if (!stay || !$('v-planner').classList.contains('hidden')) go('planner', null, $('v-planner').classList.contains('hidden'));
    return res;
  }
  // 弹窗里的“加入行程”按钮：显示是否已加入，加入后变成“查看”
  function setAddBtn(btn, at) {
    btn.classList.add('added');
    btn.textContent = t('tour.inTrip', { n: at.d + 1, k: at.i + 1 });
    btn.onclick = () => { closePopup(); curDay = at.d; go('planner'); };
  }
  function viewPlanner() {
    $('tripTitle').value = trip.title || '';
    $('tripDate').value = trip.startDate || '';
    $('dayTabs').innerHTML = trip.days.map((d, i) => '<button class="tab' + (i === curDay ? ' on' : '') + '" data-day="' + i + '" style="--c:' + DAY_COLORS[i % DAY_COLORS.length] + '">' + t('common.day', { n: i + 1 }) + (dayDate(i) ? ' · ' + fmtDate(dayDate(i)) : '') + ' <i>' + d.length + '</i></button>').join('') +
      '<button class="tab add" id="addDay">' + t('plan.addDay') + '</button>';
    $('dayTabs').querySelectorAll('[data-day]').forEach(b => b.onclick = () => { curDay = +b.dataset.day; bulk.sel.clear(); viewPlanner(); });
    $('addDay').onclick = () => { trip.days.push([]); curDay = trip.days.length - 1; trip.dirty = true; saveDraft(); viewPlanner(); };
    const items = planPoints(curDay);
    renderMoveBar();
    $('planList').innerHTML = items.length ? items.map((s, i) => (i ? '<li class="legRow" id="leg-' + i + '"><span class="legLine"></span><span class="legTxt">' + t('mv.calc') + '</span></li>' : '') +
      '<li data-row="' + i + '" class="' + (bulk.on && bulk.sel.has(i) ? 'sel' : '') + '" style="--c:' + DAY_COLORS[curDay % DAY_COLORS.length] + '">' + (bulk.on ? '<input type="checkbox" class="bulkChk" data-chk="' + i + '"' + (bulk.sel.has(i) ? ' checked' : '') + '>' : '') + '<span class="tlDot">' + (i + 1) + '</span>' +
      '<div class="pBody"><b data-fly="' + i + '">' + esc(L(s.name)) + '</b><small>' + t('type.' + (s.type || 'custom')) + '</small>' +
      '<small class="pTime" id="pt-' + i + '"></small>' +
      '<small class="pHours" id="ph-' + i + '">' + planHoursText(s, dayDate(curDay)) + '</small>' +
      '<label class="stayRow">' + t('mv.stayFor') + ' <select data-stay="' + i + '">' + STAY_OPTS.map(m => '<option value="' + m + '"' + (m === stayOf(s) ? ' selected' : '') + '>' + fmtDur(m) + '</option>').join('') + '</select></label></div>' +
      '<div class="pBtns"><button class="mini" data-up="' + i + '" ' + (i ? '' : 'disabled') + '>▲</button><button class="mini" data-down="' + i + '" ' + (i < items.length - 1 ? '' : 'disabled') + '>▼</button>' +
      '<button class="mini" data-near="' + i + '">📍</button><button class="mini danger" data-del="' + i + '">✕ ' + t('plan.cancel') + '</button></div></li>').join('')
      : '<p class="empty">' + t('plan.empty') + '</p>';
    const list = $('planList');
    list.classList.toggle('bulk', bulk.on);
    renderBulkBar(items);
    if (bulk.on) list.querySelectorAll('li[data-row]').forEach(li => li.onclick = ev => {
      if (ev.target.closest('select,button:not(.bulkChk)')) return;
      const i = +li.dataset.row; bulk.sel.has(i) ? bulk.sel.delete(i) : bulk.sel.add(i);
      li.classList.toggle('sel', bulk.sel.has(i)); li.querySelector('.bulkChk').checked = bulk.sel.has(i); renderBulkBar(items);
    });
    const move = (i, j) => { const a = trip.days[curDay]; [a[i], a[j]] = [a[j], a[i]]; trip.dirty = true; saveDraft(); viewPlanner(); };
    list.querySelectorAll('[data-up]').forEach(b => b.onclick = () => move(+b.dataset.up, +b.dataset.up - 1));
    list.querySelectorAll('[data-down]').forEach(b => b.onclick = () => move(+b.dataset.down, +b.dataset.down + 1));
    list.querySelectorAll('[data-del]').forEach(b => b.onclick = () => removeStop(curDay, +b.dataset.del));
    list.querySelectorAll('[data-near]').forEach(b => b.onclick = () => { const s = items[+b.dataset.near]; go('nearby', { name: s.name, lat: s.lat, lng: s.lng }); });
    list.querySelectorAll('[data-fly]').forEach(b => b.onclick = () => { const s = items[+b.dataset.fly]; map.flyTo({ center: [s.lng, s.lat], zoom: 15, padding: pad() }); });
    list.querySelectorAll('[data-stay]').forEach(sel => sel.onchange = () => { items[+sel.dataset.stay].stay = +sel.value; trip.dirty = true; saveDraft(); renderTimes(curDay); });
    $('planMeta').textContent = '';
    renderTimes(curDay);
    computeDay(curDay);
    $('removeDay').classList.toggle('hidden', trip.days.length < 2);
    hint($('planMsg'), '');
    renderSaved();
    loadPlanHours(curDay);
    drawPlanOnMap(true);
  }
  // 地图：所有天的点，当前这一天高亮（串联模式时在其他页面也显示）
  function drawPlanOnMap(fitIt) {
    const items = planPoints(curDay);
    drawDays(trip.days, curDay, false);
    // 点图钉：显示营业时间 / 取消
    let idx = 0;
    trip.days.forEach((d, di) => d.forEach((s, i) => { const m = groups.plan[idx++]; const e = m && m.getElement(); if (e) e.onclick = ev => { ev.stopPropagation(); openPlanPinPopup(di, i); }; }));
    const pts = items.length ? items : trip.days.flat();
    if (fitIt && pts.length) fitPoints(pts, 14);
  }


  // ================= 批量取消 =================
  const bulk = { on: false, sel: new Set() };
  // 同一天里重复的地点（第 2 次以后出现的）
  function dupIdx(items) {
    const out = [];
    items.forEach((s, i) => { if (items.slice(0, i).some(a => (L(a.name) === L(s.name) && km(a, s) < 0.3) || km(a, s) < 0.04)) out.push(i); });
    return out;
  }
  function removeMany(idx) {
    if (!idx.length) return;
    const set = new Set(idx);
    trip.days[curDay] = trip.days[curDay].filter((s, i) => !set.has(i));
    trip.dirty = true; bulk.sel.clear(); saveDraft();
    toast(t('bulk.removed', { n: set.size }));
    viewPlanner();
  }
  function renderBulkBar(items) {
    const bar = $('bulkBar'), dups = dupIdx(items), n = bulk.sel.size;
    if (!items.length) { bar.innerHTML = ''; bulk.on = false; return; }
    bar.innerHTML = bulk.on
      ? '<button class="mini" data-b="all">' + (n === items.length ? t('bulk.none') : t('bulk.all')) + '</button>' +
        (dups.length ? '<button class="mini" data-b="seldup">' + t('bulk.selDup', { n: dups.length }) + '</button>' : '') +
        '<button class="mini danger strong" data-b="del"' + (n ? '' : ' disabled') + '>✕ ' + t('bulk.del', { n }) + '</button>' +
        '<button class="mini" data-b="done">' + t('bulk.done') + '</button>'
      : '<button class="mini" data-b="on">☑ ' + t('bulk.on') + '</button>' +
        (dups.length ? '<button class="mini warn" data-b="dedup">🧹 ' + t('bulk.dedup', { n: dups.length }) + '</button>' : '');
    const on = (k, f) => { const b = bar.querySelector('[data-b=' + k + ']'); if (b) b.onclick = f; };
    on('on', () => { bulk.on = true; bulk.sel.clear(); viewPlanner(); });
    on('done', () => { bulk.on = false; bulk.sel.clear(); viewPlanner(); });
    on('all', () => { if (bulk.sel.size === items.length) bulk.sel.clear(); else items.forEach((_, i) => bulk.sel.add(i)); viewPlanner(); });
    on('seldup', () => { bulk.sel = new Set(dups); viewPlanner(); });
    on('dedup', () => removeMany(dups));
    on('del', () => { if (confirm(t('bulk.confirm', { n: bulk.sel.size }))) { removeMany([...bulk.sel]); bulk.on = false; viewPlanner(); } });
  }

  // ================= 取消地点 / 行程图钉弹窗 =================
  function removeStop(di, i) {
    const d = trip.days[di]; if (!d || !d[i]) return;
    const gone = d.splice(i, 1)[0]; trip.dirty = true; saveDraft();
    toast(t('plan.removed', { name: L(gone.name) }));
    closePopup();
    if (!$('v-planner').classList.contains('hidden')) viewPlanner(); else if (chainMode) drawPlanOnMap(false);
  }
  function openPlanPinPopup(di, i) {
    const s = trip.days[di][i]; if (!s) return;
    showPopup([s.lng, s.lat], '<small class="spotCat">' + t('common.day', { n: di + 1 }) + (dayDate(di) ? ' · ' + fmtDate(dayDate(di)) : '') + ' · #' + (i + 1) + '</small><b>' + esc(L(s.name)) + '</b>' + hoursBox() +
      '<div class="popBtns"><button class="mini" data-pop="near">📍 ' + t('tour.nearby') + '</button><button class="mini danger" data-pop="rm">✕ ' + t('pin.remove') + '</button></div>', node => {
        fillHours(node, s, dayDate(di));
        node.querySelector('[data-pop=near]').onclick = () => { closePopup(); go('nearby', { name: s.name, lat: s.lat, lng: s.lng }); };
        node.querySelector('[data-pop=rm]').onclick = () => removeStop(di, i);
      });
  }
  function todayHours(oh) {
    const p = Hours.parse(oh);
    if (!p || !p.rules) return '🕘 ' + esc(oh);
    const ts = Hours.forDay(p, new Date().getDay());
    return '🕘 ' + t('hours.today') + ' ' + (ts && ts.length ? Hours.fmtTimes(ts) : t('hours.closedShort'));
  }

  // ================= 通用：选地点（搜索 / 当前位置 / 城市） =================
  async function nominatim(q) {
    const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=jp&accept-language=' + Core.acceptLang() + '&q=' + encodeURIComponent(q);
    const res = await fetch(url); return res.json();
  }
  function placePicker(box, opts) {
    let value = null;
    box.className = 'picker';
    const render = () => {
      if (value) {
        box.innerHTML = '<div class="picked"><span>📍</span><b>' + esc(L(value.name)) + '</b>' +
          (opts.addable && value.kind !== 'city' ? '<button class="mini addNow" data-add>' + t('rand.addNow') + '</button>' : '') + '<button class="mini" data-x>✕</button></div>' +
          (opts.addable && value.kind !== 'city' ? '<small class="hint ok">' + t('rand.mustInclude') + '</small>' : '');
        box.querySelector('[data-x]').onclick = () => { value = null; render(); opts.onChange && opts.onChange(null); };
        const ad = box.querySelector('[data-add]');
        if (ad) ad.onclick = () => addToPlan({ name: value.name, lat: value.lat, lng: value.lng, type: 'sight' }, true);
        return;
      }
      box.innerHTML = '<div class="pickRow"><input placeholder="' + esc(t('rand.search')) + '">' +
        (opts.geo ? '<button class="mini" data-geo>📍 ' + t('rand.myLoc') + '</button>' : '') + '</div><div class="searchResults hidden"></div><small class="hint pickMsg"></small>';
      const input = box.querySelector('input'), results = box.querySelector('.searchResults'), msg = box.querySelector('.pickMsg');
      input.addEventListener('keydown', async e => {
        if (e.key !== 'Enter') return;
        const q = input.value.trim(); if (q.length < 2) return;
        results.classList.remove('hidden'); results.innerHTML = '<p class="empty">' + t('common.loading') + '</p>';
        try {
          const list = await nominatim(q);
          if (!list.length) { results.innerHTML = '<p class="empty">' + t('plan.noResult') + '</p>'; return; }
          results.innerHTML = list.map((r, i) => '<button data-r="' + i + '"><b>' + esc(r.name || r.display_name.split(',')[0]) + '</b><small>' + esc(r.display_name) + '</small></button>').join('');
          results.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { const r = list[+b.dataset.r]; set({ name: r.name || r.display_name.split(',')[0], lat: +(+r.lat).toFixed(5), lng: +(+r.lon).toFixed(5) }); });
        } catch (err) { results.innerHTML = '<p class="empty err">' + t('nearby.error') + '</p>'; }
      });
      const g = box.querySelector('[data-geo]');
      if (g) g.onclick = () => {
        if (!navigator.geolocation) return hint(msg, t('rand.locFail'), 'err');
        hint(msg, t('rand.locating'));
        navigator.geolocation.getCurrentPosition(async pos => {
          const lat = +pos.coords.latitude.toFixed(5), lng = +pos.coords.longitude.toFixed(5);
          set({ name: await reverseName(lat, lng), lat, lng });
        }, () => hint(msg, t('rand.locFail'), 'err'), { enableHighAccuracy: true, timeout: 10000 });
      };
    };
    function set(v) { value = v; render(); opts.onChange && opts.onChange(v); }
    render();
    return { get: () => value, set, render };
  }

  // ================= 随机行程 =================
  const rp = { cats: new Set(['attraction', 'history', 'museum', 'fun']), result: null, built: false };
  const RP_CATS = { attraction: ['attraction'], history: ['castle', 'monument'], museum: ['museum', 'art_gallery', 'theatre'], worship: ['place_of_worship'], fun: ['zoo', 'aquarium', 'theme_park'] };
  function viewRandom() {
    if (!rp.built) {
      rp.built = true;
      rp.startP = placePicker($('rpStart'), { geo: true });
      rp.destP = placePicker($('rpDest'), { geo: true, addable: true, onChange: v => { if (v) map.flyTo({ center: [v.lng, v.lat], zoom: 11, padding: pad() }); } });
      rp.stayP = placePicker($('rpStay'), { geo: false });
      $('rpDays').innerHTML = [1, 2, 3, 4, 5, 6, 7].map(n => '<option value="' + n + '">' + n + '</option>').join('');
      $('rpPer').innerHTML = [2, 3, 4, 5, 6].map(n => '<option value="' + n + '"' + (n === 4 ? ' selected' : '') + '>' + n + '</option>').join('');
    } else { rp.startP.render(); rp.destP.render(); rp.stayP.render(); }
    renderRpRegions();
    $('rpCats').innerHTML = Object.keys(RP_CATS).map(k => '<button class="chip' + (rp.cats.has(k) ? ' on' : '') + '" data-cat="' + k + '">' + t('cat.' + k) + '</button>').join('');
    $('rpCats').querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { const k = b.dataset.cat; rp.cats.has(k) ? rp.cats.delete(k) : rp.cats.add(k); b.classList.toggle('on', rp.cats.has(k)); });
    if (rp.result) showRandomPreview(); else { $('rpPreview').classList.add('hidden'); clear('plan'); setRoute([]); }
  }

  // 目的地：先选地区，再选城市（也可以让它随机挑一个城市）
  function renderRpRegions() {
    const box = $('rpCities');
    box.className = 'rpRegions';
    box.innerHTML = '<div class="rpRegionGrid">' + REGIONS.map(r => '<button class="rpRegion' + (rp.region === r.id ? ' on' : '') + '" data-rr="' + r.id + '" style="--c:' + r.color + '"><b>' + esc(L(r.name)) + '</b><small>' + r.en + '</small></button>').join('') + '</div>' +
      (rp.region ? '<div class="rpCityRow"><span class="muted">' + t('rand.pickCity') + '</span>' +
        (regionById(rp.region).cities || []).map((c, i) => '<button class="chip" data-rc="' + i + '">📍 ' + esc(L(c)) + '</button>').join('') +
        '<button class="chip dice" data-rc="rand">🎲 ' + t('rand.anyCity') + '</button></div>' : '');
    box.querySelectorAll('[data-rr]').forEach(b => b.onclick = () => {
      rp.region = rp.region === b.dataset.rr ? null : b.dataset.rr;
      renderRpRegions();
      if (rp.region) fit(regionById(rp.region).bounds, 9);
    });
    box.querySelectorAll('[data-rc]').forEach(b => b.onclick = () => {
      const cities = regionById(rp.region).cities || [];
      const c = b.dataset.rc === 'rand' ? cities[Math.floor(Math.random() * cities.length)] : cities[+b.dataset.rc];
      if (!c) return;
      rp.destP.set({ name: { zh: c.zh, ja: c.ja, en: c.en }, lat: c.c[1], lng: c.c[0], kind: 'city' });
      box.querySelectorAll('[data-rc]').forEach(x => x.classList.toggle('on', x === b || (b.dataset.rc === 'rand' && false)));
    });
  }
  function candidatesNear(dest, radiusKm) {
    const allowed = new Set([].concat(...[...rp.cats].map(k => RP_CATS[k])));
    const out = [], seen = new Set();
    tours.forEach(tr => (tr.stops || []).forEach(s => {
      if (km(dest, s) > radiusKm) return; const k = L(s.name); if (seen.has(k)) return; seen.add(k);
      out.push({ name: s.name, lat: s.lat, lng: s.lng, type: s.type || 'sight', w: 4 });
    }));
    (wideAll ? wideAll.features : []).forEach(f => {
      const p = f.properties, c = f.geometry.coordinates;
      if (!allowed.has(p.class)) return;
      const pt = { lat: c[1], lng: c[0] }; if (km(dest, pt) > radiusKm) return;
      const name = { zh: p.zh, ja: p.ja, en: p.en || p.ja }; const k = L(name); if (seen.has(k)) return; seen.add(k);
      const w = { attraction: 2.5, castle: 2.5, museum: 1.5, art_gallery: 1.2, zoo: 2, aquarium: 2, theme_park: 2, monument: 1, place_of_worship: 1.2 }[p.class] || 1;
      out.push({ name, lat: +c[1].toFixed(5), lng: +c[0].toFixed(5), type: 'sight', w });
    });
    return out;
  }
  function weightedPick(arr, n) {
    const pool = arr.slice(), out = [];
    while (out.length < n && pool.length) {
      const total = pool.reduce((a, x) => a + x.w, 0); let r = Math.random() * total, i = 0;
      while (i < pool.length - 1 && (r -= pool[i].w) > 0) i++;
      out.push(pool.splice(i, 1)[0]);
    }
    return out;
  }
  function generateRandom() {
    const dest = rp.destP.get(); if (!dest) { hint($('rpMsg'), t('rand.needDest'), 'err'); return null; }
    if (!rp.cats.size) { hint($('rpMsg'), t('rand.needCat'), 'err'); return null; }
    const start = rp.startP.get(), stay = rp.stayP.get();
    const days = +$('rpDays').value, per = +$('rpPer').value, need = days * per;
    let cands = [];
    for (const r of [8, 15, 30, 60]) { cands = candidatesNear(dest, r); if (cands.length >= need * 1.6) break; }
    if (!cands.length) { hint($('rpMsg'), t('rand.noSpots'), 'err'); return null; }
    // 搜索选的具体地点（不是城市按钮）一定会排进行程
    const must = dest.kind !== 'city' ? { name: dest.name, lat: dest.lat, lng: dest.lng, type: 'sight', w: 99 } : null;
    if (must) cands = cands.filter(x => km(x, must) > 0.15 && L(x.name) !== L(must.name));
    const pool = (must ? [must] : []).concat(weightedPick(cands, Math.min(cands.length, need - (must ? 1 : 0))));
    const result = [];
    for (let d = 0; d < days && pool.length; d++) {
      const day = [];
      let cur = d === 0 ? (start || stay || dest) : (stay || dest);
      if (d === 0 && start) day.push({ name: start.name, lat: start.lat, lng: start.lng, type: 'start' });
      else if (d > 0 && stay) day.push({ name: stay.name, lat: stay.lat, lng: stay.lng, type: 'stay' });
      for (let k = 0; k < per && pool.length; k++) {
        let bi = 0, bd = Infinity; pool.forEach((x, i) => { const dd = km(cur, x); if (dd < bd) { bd = dd; bi = i; } });
        const x = pool.splice(bi, 1)[0]; day.push({ name: x.name, lat: x.lat, lng: x.lng, type: x.type }); cur = x;
      }
      if (stay) day.push({ name: stay.name, lat: stay.lat, lng: stay.lng, type: 'stay' });
      result.push(day);
    }
    hint($('rpMsg'), cands.length < need ? t('rand.few', { n: cands.length }) : '', cands.length < need ? 'err' : '');
    return { title: t('rand.tripTitle', { place: L(dest.name) }), days: result };
  }
  function showRandomPreview() {
    const r = rp.result; $('rpPreview').classList.remove('hidden');
    $('rpList').innerHTML = r.days.map((d, di) => '<h3 class="dayHead" style="--c:' + DAY_COLORS[di % DAY_COLORS.length] + '">' + t('common.day', { n: di + 1 }) + '</h3><ol class="planList">' +
      d.map((s, i) => '<li style="--c:' + DAY_COLORS[di % DAY_COLORS.length] + '"><span class="tlDot">' + (i + 1) + '</span><div class="pBody"><b>' + esc(L(s.name)) + '</b><small>' + t('type.' + (s.type || 'sight')) + (i ? ' · ' + km(d[i - 1], s).toFixed(1) + 'km' : '') + '</small><small class="pHours" id="rh-' + di + '-' + i + '">' + (s.type === 'start' || s.type === 'stay' ? '' : planHoursText(s, null)) + '</small></div>' +
        '<div class="pBtns"><button class="mini danger" data-rrm="' + di + '-' + i + '">✕ ' + t('plan.cancel') + '</button></div></li>').join('') + '</ol>').join('');
    $('rpList').querySelectorAll('[data-rrm]').forEach(b => b.onclick = () => { const [di, i] = b.dataset.rrm.split('-').map(Number); r.days[di].splice(i, 1); showRandomPreview(); });
    drawDays(r.days, -1, true);
    loadPreviewHours();
  }
  async function loadPreviewHours() {
    const r = rp.result;
    for (let di = 0; di < r.days.length; di++) for (let i = 0; i < r.days[di].length; i++) {
      const s = r.days[di][i]; if (s.oh !== undefined || s.type === 'start' || s.type === 'stay') continue;
      const oh = await lookupHours(s); if (rp.result !== r) return; if (oh == null) continue;
      s.oh = oh; const e = $('rh-' + di + '-' + i); if (e) e.innerHTML = planHoursText(s, null);
    }
  }
  $('randomCta').onclick = () => go('random');
  $('rpGo').onclick = () => { const r = generateRandom(); if (r) { rp.result = r; showRandomPreview(); } };
  $('rpAgain').onclick = () => { const r = generateRandom(); if (r) { rp.result = r; showRandomPreview(); } };
  $('rpUse').onclick = () => {
    if (trip.days.some(d => d.length) && trip.dirty && !confirm(t('plan.confirmNew'))) return;
    trip = { id: null, title: rp.result.title, days: rp.result.days.map(d => d.slice()), dirty: true, startDate: trip.startDate || '' };
    curDay = 0; saveDraft(); go('planner');
  };

  // 地图上画多天路线（我的行程、随机行程预览共用）
  function drawDays(days, hi, fitIt) {
    clear('plan'); clear('tours'); clear('stops');
    const lines = [];
    days.forEach((d, di) => {
      const color = DAY_COLORS[di % DAY_COLORS.length];
      d.forEach((s, i) => {
        const e = el('stopPin' + (hi < 0 || di === hi ? '' : ' faded'), '<b>' + (s.type === 'stay' ? '🛏' : s.type === 'start' ? '▶' : i + 1) + '</b>');
        e.style.setProperty('--c', color); e.title = L(s.name);
        addMarker('plan', e, s.lng, s.lat);
      });
      const geom = days === trip.days && dayGeom[di] && dayGeom[di].n === d.length ? dayGeom[di].coords : null;
      lines.push({ pts: d, coords: geom, color, opacity: hi < 0 || di === hi ? 0.95 : 0.3 });
    });
    setRoute(lines);
    const pts = days.flat(); if (fitIt && pts.length) fitPoints(pts, 14);
  }

  // ================= 分享行程 =================
  function encodeTrip() {
    const o = { t: trip.title || '', s: trip.startDate || '', m: trip.modes || [], h: trip.times || [],
      d: trip.days.map(d => d.map(x => [typeof x.name === 'string' ? x.name : [x.name.zh || '', x.name.ja || '', x.name.en || ''], x.lat, x.lng, x.type || '', x.stay == null ? '' : x.stay, x.legMode || '', x.legMin == null ? '' : x.legMin])) };
    return btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeTrip(str) {
    const b = str.replace(/-/g, '+').replace(/_/g, '/');
    const o = JSON.parse(decodeURIComponent(escape(atob(b))));
    return { id: null, title: o.t || '', startDate: o.s || '', modes: o.m || [], times: o.h || [], dirty: true,
      days: (o.d && o.d.length ? o.d : [[]]).map(d => d.map(x => {
        const it = { name: Array.isArray(x[0]) ? { zh: x[0][0], ja: x[0][1], en: x[0][2] || x[0][1] } : x[0], lat: +x[1], lng: +x[2], type: x[3] || 'sight' };
        if (x[4] !== '' && x[4] != null) it.stay = +x[4];
        if (x[5]) it.legMode = x[5];
        if (x[6] !== '' && x[6] != null) it.legMin = +x[6];
        return it;
      })) };
  }
  function shareLink() { return Core.PAGE_URL + '#trip=' + encodeTrip(); }
  function shareTextBody() {
    const lines = ['【' + Core.BRAND + '】' + (trip.title || t('plan.untitled'))];
    if (trip.startDate) lines.push(t('plan.startDate') + '：' + trip.startDate);
    trip.days.forEach((d, di) => {
      if (!d.length) return;
      lines.push(''); lines.push('■ ' + t('common.day', { n: di + 1 }) + (dayDate(di) ? ' ' + fmtDate(dayDate(di)) : ''));
      const sc = lastSchedule[di] && lastSchedule[di].sched.length === d.length ? lastSchedule[di].sched : null;
      d.forEach((s, i) => {
        if (sc && i && sc[i].leg) lines.push('   ↓ ' + sc[i].leg);
        let h = '';
        if (s.oh) { const p = Hours.parse(s.oh); const date = dayDate(di) || new Date(); const ts = p && p.rules ? Hours.forDay(p, date.getDay()) : null; if (ts) h = ts.length ? '（' + Hours.fmtTimes(ts) + '）' : '（' + t('hours.closedShort') + '）'; }
        lines.push((i + 1) + '. ' + (sc ? hhmm(sc[i].arr) + ' ' : '') + L(s.name) + h + '  ' + gmapsPlace(s));
      });
    });
    return lines.join('\n');
  }
  function openShare() {
    if (!trip.days.some(d => d.length)) { hint($('planMsg'), t('share.empty'), 'err'); return; }
    const link = shareLink(), text = shareTextBody(), subject = '【' + Core.BRAND + '】' + (trip.title || t('plan.untitled'));
    const full = text + '\n\n' + t('share.link') + '：' + link;
    $('shareText').value = full;
    $('shLine').href = 'https://line.me/R/msg/text/?' + encodeURIComponent(full);
    $('shEmail').href = 'mailto:?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(full);
    $('shWhatsapp').href = 'https://wa.me/?text=' + encodeURIComponent(full);
    $('shX').href = 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(subject) + '&url=' + encodeURIComponent(link);
    $('shFacebook').href = 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(link);
    $('shSystem').classList.toggle('hidden', !navigator.share);
    $('shSystem').onclick = () => navigator.share({ title: subject, text, url: link }).catch(() => {});
    $('shWechatBox').classList.add('hidden'); hint($('shareMsg'), '');
    $('shWechat').onclick = async () => {
      $('shQr').src = 'https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=8&data=' + encodeURIComponent(link);
      $('shWechatBox').classList.remove('hidden');
      await copy(full); hint($('shareMsg'), t('share.copied'), 'ok');
    };
    $('shCopyText').onclick = async () => { await copy(full); hint($('shareMsg'), t('share.copied'), 'ok'); };
    $('shCopyLink').onclick = async () => { await copy(link); hint($('shareMsg'), t('share.copied'), 'ok'); };
    $('shareModal').classList.remove('hidden');
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) { const ta = $('shareText'); const old = ta.value; ta.value = text; ta.select(); document.execCommand('copy'); ta.value = old; }
  }
  $('shareTrip').onclick = openShare;
  $('closeShare').onclick = () => $('shareModal').classList.add('hidden');
  $('shareModal').addEventListener('mousedown', e => { if (e.target.id === 'shareModal') $('shareModal').classList.add('hidden'); });

  // 打开别人分享的链接：把行程导入"我的行程"
  function importFromHash() {
    const m = /#trip=([A-Za-z0-9_-]+)/.exec(location.hash); if (!m) return false;
    try {
      const shared = decodeTrip(m[1]);
      history.replaceState(null, '', location.pathname + location.search);
      if (trip.days.some(d => d.length) && trip.dirty && !confirm(t('share.importConfirm'))) return false;
      trip = shared; curDay = 0; saveDraft();
      toast(t('share.imported'));
      setTimeout(() => go('planner'), 300);
      return true;
    } catch (e) { return false; }
  }


  // ================= 交通时间 & 时间表 =================
  const STAY_DEF = { sight: 90, food: 60, shop: 60, custom: 60, stay: 0, start: 0 };
  const STAY_OPTS = [0, 15, 30, 45, 60, 90, 120, 150, 180, 240];
  const stayOf = s => s.stay != null ? s.stay : (STAY_DEF[s.type || 'custom'] ?? 60);
  const modeOf = di => (trip.modes && trip.modes[di]) || 'transit';
  const startOf = di => (trip.times && trip.times[di]) || '09:00';
  const dayGeom = {};          // 当天道路路线（画在地图上）
  const lastSchedule = {};     // 最近一次算出的时间表（分享时用）
  function fmtDur(m) {
    m = Math.round(m);
    if (m < 60) return t('dur.m', { m });
    const h = Math.floor(m / 60), r = m % 60;
    return r ? t('dur.hm', { h, m: r }) : t('dur.h', { h });
  }
  const hhmm = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(Math.round(m) % 60).padStart(2, '0');
  const routeCache = {};
  async function osrm(profile, items) {
    const pts = items.map(p => (+p.lng).toFixed(5) + ',' + (+p.lat).toFixed(5)).join(';');
    const key = profile + pts;
    if (routeCache[key]) return routeCache[key];
    const url = profile === 'foot'
      ? 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/' + pts + '?overview=full&geometries=geojson'
      : 'https://routing.openstreetmap.de/routed-car/route/v1/driving/' + pts + '?overview=full&geometries=geojson';
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetch(url, { signal: ctrl.signal }); const j = await res.json();
      if (j.code !== 'Ok' || !j.routes || !j.routes.length) return null;
      const r = j.routes[0];
      return (routeCache[key] = { legs: r.legs.map(l => ({ min: l.duration / 60, km: l.distance / 1000 })), coords: r.geometry.coordinates });
    } catch (e) { return null; } finally { clearTimeout(timer); }
  }
  // 每一段路的三种交通时间（开车、公共交通估算、步行）
  function legTimes(di, i, car, foot) {
    const items = trip.days[di], a = items[i - 1], b = items[i];
    const straight = km(a, b);
    const c = car && car.legs[i - 1] ? car.legs[i - 1] : { min: straight * 1.3 / 30 * 60 + 3, km: straight * 1.3, est: true };
    const f = foot && foot.legs[i - 1] ? foot.legs[i - 1] : { min: straight * 1.25 / 4.5 * 60, km: straight * 1.25, est: true };
    // 公共交通：近的直接走路；远的按"步行+等车 10 分钟 + 平均时速约 22 公里"估算
    const tr = f.km <= 1.2 ? { min: f.min, walk: true } : { min: Math.max(10, Math.round((10 + c.km / 22 * 60) / 5) * 5), est: true };
    // 打车：开车时间 + 叫车等候约 5 分钟；车费按东京标准估算（起步约 1.1 公里 500 日元，之后每 255 米 100 日元）
    const taxiFare = Math.round((500 + Math.max(0, c.km - 1.096) / 0.255 * 100) / 100) * 100;
    const tx = { min: c.min + 5, km: c.km, fare: taxiFare, est: true };
    // 飞机：飞行（时速约 700 公里）+ 提前到机场和安检约 60 分钟 + 往返机场约 60 分钟
    const fl = { min: Math.round((straight / 700 * 60 + 30 + 60 + 60) / 5) * 5, km: straight, est: true };
    // 轮船：航行（时速约 30 公里）+ 登船等候约 30 分钟
    const fe = { min: Math.round((straight * 1.15 / 30 * 60 + 30) / 5) * 5, km: straight * 1.15, est: true };
    return { car: c, taxi: tx, transit: tr, walk: f, flight: fl, ferry: fe, straight };
  }
  const LEG_MODES = [['car', '🚗'], ['taxi', '🚕'], ['transit', '🚇'], ['walk', '🚶'], ['flight', '✈️'], ['ferry', '⛴️']];
  // 这一段用什么交通：客人单独选的 > 距离很远自动用飞机 > 当天默认
  function legModeOf(di, i, L3) {
    const s = trip.days[di][i];
    if (s.legMode) return s.legMode;
    if (L3.straight > 500) return 'flight';
    return modeOf(di);
  }
  const routeData = {};
  async function computeDay(di) {
    const items = trip.days[di]; if (!items || items.length < 2) return;
    const sig = items.map(p => p.lat + ',' + p.lng).join(';');
    const [car, foot] = await Promise.all([osrm('car', items), osrm('foot', items)]);
    routeData[di] = { sig, car, foot };
    if (di === curDay && !$('v-planner').classList.contains('hidden')) { renderTimes(di); drawPlanOnMap(false); }
  }
  function renderTimes(di) {
    const items = trip.days[di] || []; const mode = modeOf(di);
    const sig = items.map(p => p.lat + ',' + p.lng).join(';');
    const rd = routeData[di] && routeData[di].sig === sig ? routeData[di] : null;
    const date = dayDate(di);
    let tnow = (() => { const [h, m] = startOf(di).split(':').map(Number); return h * 60 + (m || 0); })();
    let move = 0, stayT = 0, hasAirSea = false; const sched = [];
    items.forEach((s, i) => {
      let legShort = '';
      if (i) {
        const L3 = legTimes(di, i, rd && rd.car, rd && rd.foot);
        const lm = legModeOf(di, i, L3);
        if (lm === 'flight' || lm === 'ferry') hasAirSea = true;
        const auto = lm === 'transit' ? L3.transit : L3[lm];
        const custom = s.legMin != null && s.legMin !== '' ? +s.legMin : null;
        const min = custom != null ? custom : auto.min;
        move += min; tnow += min;
        const icon = k => LEG_MODES.find(x => x[0] === k)[1];
        legShort = icon(lm) + ' ' + t('mv.' + lm) + ' ' + (custom == null && auto.est ? t('mv.est') : '') + fmtDur(min);
        const e = $('leg-' + i);
        if (e && di === curDay) {
          const chips = LEG_MODES.map(([k]) => { const v = k === 'transit' ? L3.transit : L3[k];
            return '<button class="legChip' + (k === lm ? ' on' : '') + '" data-lm="' + k + '" title="' + t('mv.' + k) + '">' + icon(k) + ' ' + (v.est && (k !== 'car' && k !== 'walk' || !rd) ? t('mv.est') : '') + fmtDur(v.min) + '</button>'; }).join('');
          const info = '<b>' + icon(lm) + ' ' + t('mv.' + lm) + ' · ' + (custom != null ? '' : (auto.est ? t('mv.est') : '')) + fmtDur(min) + (auto.km && lm !== 'transit' ? ' · ' + auto.km.toFixed(auto.km > 100 ? 0 : 1) + 'km' : '') + (lm === 'taxi' ? ' · ' + t('mv.fare', { y: L3.taxi.fare.toLocaleString() }) : '') + '</b>' +
            (lm === 'transit' && L3.transit.walk ? ' <span class="tag">' + t('mv.walkable') + '</span>' : '') +
            (custom != null ? ' <span class="tag">' + t('mv.customTag') + '</span>' : '') +
            ' <button class="linkBtn" data-edit>✏️ ' + t('mv.custom') + '</button>' +
            (s.legMode || custom != null ? ' <button class="linkBtn" data-reset>↺ ' + t('mv.reset') + '</button>' : '') +
            '<span class="legEdit hidden"><input type="number" min="0" step="5" value="' + Math.round(min) + '"> ' + t('mv.minUnit') + ' <button class="mini" data-ok>OK</button></span>' +
            (lm === 'flight' ? '<small class="muted">' + t('mv.flightNote') + '</small>' : lm === 'ferry' ? '<small class="muted">' + t('mv.ferryNote') + '</small>' : lm === 'taxi' ? '<small class="muted">' + t('mv.taxiNote') + '</small>' : '') +
            (rd ? '' : ' <i class="muted">' + t('mv.calc') + '</i>');
          e.querySelector('.legTxt').innerHTML = '<div class="legChips">' + chips + '</div><div class="legInfo">' + info + '</div>';
          e.querySelectorAll('[data-lm]').forEach(b => b.onclick = () => { s.legMode = b.dataset.lm; s.legMin = null; trip.dirty = true; saveDraft(); renderTimes(di); drawPlanOnMap(false); });
          e.querySelector('[data-edit]').onclick = () => { e.querySelector('.legEdit').classList.toggle('hidden'); e.querySelector('.legEdit input').focus(); };
          e.querySelector('[data-ok]').onclick = () => { const v = e.querySelector('.legEdit input').value; s.legMin = v === '' ? null : Math.max(0, +v); trip.dirty = true; saveDraft(); renderTimes(di); };
          e.querySelector('.legEdit input').onkeydown = ev => { if (ev.key === 'Enter') e.querySelector('[data-ok]').click(); };
          const rs = e.querySelector('[data-reset]'); if (rs) rs.onclick = () => { delete s.legMode; s.legMin = null; trip.dirty = true; saveDraft(); renderTimes(di); drawPlanOnMap(false); };
        }
      }
      const arr = tnow, st = stayOf(s); stayT += st; tnow += st;
      let warn = '';
      if (s.oh) { const p = Hours.parse(s.oh); if (p && p.rules) { const ts = Hours.forDay(p, (date || new Date()).getDay()); if (ts && !ts.some(([a, b]) => arr >= a && arr < b)) warn = ' <b class="warn">' + t('mv.notOpen') + '</b>'; } }
      const pe = $('pt-' + i);
      if (pe && di === curDay) pe.innerHTML = '🕘 ' + hhmm(arr) + (st ? '–' + hhmm(arr + st) : '') + warn;
      sched.push({ arr, dep: arr + st, leg: legShort });
    });
    lastSchedule[di] = { sched, mode, start: startOf(di) };
    if (rd) { const r = mode === 'walk' ? (rd.foot || rd.car) : (rd.car || rd.foot); dayGeom[di] = { n: items.length, coords: r && !hasAirSea ? r.coords : null }; }
    else if (hasAirSea) dayGeom[di] = { n: items.length, coords: null };
    if (di === curDay && items.length) {
      $('planMeta').innerHTML = items.length > 1
        ? '<div class="daySum"><span>🚦 ' + t('mv.move') + ' <b>' + fmtDur(move) + '</b></span><span>📍 ' + t('mv.stay') + ' <b>' + fmtDur(stayT) + '</b></span><span>🏁 ' + t('mv.end') + ' <b>' + hhmm(tnow) + '</b></span></div>' +
          (mode === 'transit' ? '<small class="muted">' + t('mv.transitNote') + '</small>' : '')
        : '';
    }
  }
  function renderMoveBar() {
    const mode = modeOf(curDay);
    $('moveBar').innerHTML = '<div class="segTabs four">' + [['car', '🚗'], ['taxi', '🚕'], ['transit', '🚇'], ['walk', '🚶']].map(([k, ic]) => '<button data-mv="' + k + '" class="' + (k === mode ? 'on' : '') + '">' + ic + ' ' + t('mv.' + k) + '</button>').join('') + '</div>' +
      '<label class="dateRow">' + t('mv.startAt') + ' <input type="time" id="dayStart" value="' + startOf(curDay) + '"><small>' + t('mv.legTip') + '</small></label>';
    $('moveBar').querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { trip.modes = trip.modes || []; trip.modes[curDay] = b.dataset.mv; trip.dirty = true; saveDraft(); renderMoveBar(); renderTimes(curDay); drawPlanOnMap(false); });
    $('dayStart').onchange = () => { trip.times = trip.times || []; trip.times[curDay] = $('dayStart').value || '09:00'; trip.dirty = true; saveDraft(); renderTimes(curDay); };
  }
  // ================= 日期 & 营业时间 =================
  function dayDate(i) {
    if (!trip.startDate) return null;
    const d = new Date(trip.startDate + 'T00:00:00'); if (isNaN(d)) return null;
    d.setDate(d.getDate() + i); return d;
  }
  function fmtDate(d) { return (d.getMonth() + 1) + '/' + d.getDate() + '(' + t('wk.' + d.getDay()) + ')'; }
  $('tripDate').addEventListener('change', () => { trip.startDate = $('tripDate').value; trip.dirty = true; saveDraft(); viewPlanner(); });

  const hoursCache = {};
  async function lookupHours(place) {
    const key = (+place.lat).toFixed(4) + ',' + (+place.lng).toFixed(4);
    if (key in hoursCache) return hoursCache[key];
    const q = '[out:json][timeout:15];nwr(around:150,' + place.lat + ',' + place.lng + ')["opening_hours"]["name"];out center tags 30;';
    let val = '';
    try {
      const j = await overpass(q, 12000);
      const names = [place.name && place.name.ja, place.name && place.name.zh, place.name && place.name.en, typeof place.name === 'string' ? place.name : ''].filter(Boolean);
      const cands = (j.elements || []).map(x => {
        const g = x.tags || {}, lat = x.lat != null ? x.lat : x.center && x.center.lat, lng = x.lon != null ? x.lon : x.center && x.center.lon;
        const nm = [g.name, g['name:ja'], g['name:zh']].filter(Boolean);
        const match = nm.some(a => names.some(b => a === b || a.includes(b) || b.includes(a)));
        return { oh: g.opening_hours, match, d: km(place, { lat, lng }) };
      }).sort((a, b) => (b.match - a.match) || a.d - b.d);
      const best = cands.find(c => c.match) || cands.find(c => c.d < 0.04);
      val = best ? best.oh : '';
    } catch (e) { return null; }       // 查询失败：不缓存，下次再试
    hoursCache[key] = val;
    return val;
  }
  function hoursBox() { return '<div class="popHours" data-hours><span class="muted">' + t('hours.loading') + '</span></div>'; }
  function weekTable(p) {
    const order = [1, 2, 3, 4, 5, 6, 0], today = new Date().getDay();
    return '<table class="wk">' + order.map(d => { const ts = Hours.forDay(p, d); return '<tr' + (d === today ? ' class="today"' : '') + '><td>' + t('wk.' + d) + '</td><td>' + (ts && ts.length ? Hours.fmtTimes(ts) : '<span class="off">' + t('hours.closedShort') + '</span>') + '</td></tr>'; }).join('') + '</table>';
  }
  async function fillHours(node, place, date) {
    const box = node.querySelector('[data-hours]'); if (!box) return;
    const oh = await lookupHours(place);
    if (oh == null) {
      box.innerHTML = '<span class="muted">' + t('hours.fail') + '</span> <button class="linkBtn" data-retry>' + t('hours.retry') + '</button> <a target="_blank" rel="noopener" href="' + gmapsPlace(place) + '">' + t('hours.checkG') + '</a>';
      box.querySelector('[data-retry]').onclick = () => { box.innerHTML = '<span class="muted">' + t('hours.loading') + '</span>'; fillHours(node, place, date); };
      return;
    }
    if (!oh) { box.innerHTML = '<span class="muted">' + t('hours.none') + '</span> <a target="_blank" rel="noopener" href="' + gmapsPlace(place) + '">' + t('hours.checkG') + '</a>'; return; }
    const p = Hours.parse(oh);
    let html = '<b class="hTitle">🕘 ' + t('hours.title') + '</b>';
    if (!p || !p.rules) html += '<div class="raw">' + esc(oh) + '</div>';
    else {
      const now = Hours.openNow(p, new Date());
      if (date) { const ts = Hours.forDay(p, date.getDay()); html += '<span class="hNow ' + (ts.length ? 'open' : 'closed') + '">' + fmtDate(date) + ' ' + (ts.length ? Hours.fmtTimes(ts) : t('hours.closedShort')) + '</span>'; }
      else html += '<span class="hNow ' + (now ? 'open' : 'closed') + '">' + (now ? t('hours.openNow') : t('hours.closedNow')) + '</span>';
      html += weekTable(p);
    }
    html += '<small class="muted">' + t('hours.note') + '</small>';
    box.innerHTML = html;
  }
  function planHoursText(s, date) {
    if (s.oh === undefined) return date ? '🕘 ' + t('hours.loading') : '';
    if (!s.oh) return '';
    const p = Hours.parse(s.oh);
    if (!p || !p.rules) return '🕘 ' + esc(s.oh);
    if (!date) return '🕘 ' + t('hours.today') + ' ' + ((Hours.forDay(p, new Date().getDay()) || []).length ? Hours.fmtTimes(Hours.forDay(p, new Date().getDay())) : t('hours.closedShort'));
    const ts = Hours.forDay(p, date.getDay());
    return ts && ts.length ? '🕘 ' + fmtDate(date) + ' ' + Hours.fmtTimes(ts) : '<span class="warn">⚠️ ' + fmtDate(date) + ' ' + t('hours.closedDay') + '</span>';
  }
  let hoursBusy = false;
  async function loadPlanHours(di) {
    if (hoursBusy) return; hoursBusy = true;
    try {
      const items = trip.days[di] || [];
      for (let i = 0; i < items.length; i++) {
        const s = items[i]; if (s.oh !== undefined) continue;
        const oh = await lookupHours(s);
        if (oh == null) continue;
        s.oh = oh; store.set('tripDraft', JSON.stringify(trip));
        if (di === curDay && !$('v-planner').classList.contains('hidden') && trip.days[di][i] === s) {
          const elx = $('ph-' + i); if (elx) elx.innerHTML = planHoursText(s, dayDate(di));
        }
      }
    } finally { hoursBusy = false; }
  }

  // ================= 串联模式：依次点地图上的景点，连成路线 =================
  let chainMode = false;
  function setChain(on) {
    chainMode = on; closePopup();
    $('chainBar').classList.toggle('hidden', !on);
    document.body.classList.toggle('chaining', on);
    if (on) { if (isMobile()) $('panel').classList.add('min'); drawPlanOnMap(false); toast(t('chain.tip')); }
    else { const top = stack[stack.length - 1] || { name: 'home' }; if (top.name !== 'planner') { clear('plan'); go(top.name, top.arg, false); } }
    updateTripUI();
  }
  function chainAdd(place) {
    if (!trip.days[curDay]) curDay = 0;
    const d = trip.days[curDay], last = d[d.length - 1];
    if (last && Math.abs(last.lat - place.lat) < 1e-5 && Math.abs(last.lng - place.lng) < 1e-5) return;
    d.push(place); trip.dirty = true; saveDraft();
    if (!$('v-planner').classList.contains('hidden')) viewPlanner(); else drawPlanOnMap(false);
    const k = d.length;
    showPopup([place.lng, place.lat], '<small class="spotCat">✅ ' + t('chain.added', { n: curDay + 1, k }) + '</small><b>' + esc(L(place.name)) + '</b>' + hoursBox() +
      '<div class="popBtns"><button class="mini danger" data-pop="undo">✕ ' + t('plan.cancel') + '</button></div>', node => {
        fillHours(node, place);
        node.querySelector('[data-pop=undo]').onclick = () => { const i = d.indexOf(place); if (i >= 0) removeStop(curDay, i); closePopup(); };
      });
  }
  $('chainUndo').onclick = () => { const d = trip.days[curDay]; if (d && d.length) { d.pop(); trip.dirty = true; saveDraft(); if (!$('v-planner').classList.contains('hidden')) viewPlanner(); else drawPlanOnMap(false); } };
  $('chainDone').onclick = () => { setChain(false); go('planner'); };
  $('chainBtn').onclick = () => setChain(!chainMode);
  $('tripBarChain').onclick = e => { e.stopPropagation(); setChain(true); };
  $('tripBar').onclick = () => go('planner');

  // 行程入口：导航上的数字 + 地图底部的行程条
  function updateTripUI() {
    const n = trip.days.reduce((a, d) => a + d.length, 0);
    document.querySelectorAll('[data-go=planner]').forEach(b => {
      let badge = b.querySelector('.badge'); if (!badge) { badge = document.createElement('i'); badge.className = 'badge'; b.appendChild(badge); }
      badge.textContent = n; badge.classList.toggle('hidden', !n);
    });
    const inPlanner = !$('v-planner').classList.contains('hidden');
    $('tripBar').classList.toggle('hidden', !n || inPlanner || chainMode);
    const d = trip.days[curDay] || [];
    $('tripBarText').textContent = t('trip.bar', { n, d: trip.days.length });
    $('chainText').textContent = t('chain.on', { n: curDay + 1, c: d.length });
    $('chainBtn').textContent = chainMode ? t('chain.stop') : t('chain.start');
  }
  $('tripTitle').addEventListener('input', () => { trip.title = $('tripTitle').value; trip.dirty = true; saveDraft(); });
  $('removeDay').onclick = () => { if (trip.days.length < 2) return; trip.days.splice(curDay, 1); curDay = Math.max(0, curDay - 1); trip.dirty = true; saveDraft(); viewPlanner(); };
  $('newTrip').onclick = () => {
    if (trip.dirty && trip.days.some(d => d.length) && !confirm(t('plan.confirmNew'))) return;
    trip = { id: null, title: '', days: [[]], dirty: false }; curDay = 0; saveDraft(); viewPlanner();
  };
  $('navDay').onclick = () => { const pts = planPoints(curDay); if (pts.length) window.open(gmapsRoute(pts), '_blank', 'noopener'); };
  $('pickBtn').onclick = () => setPick(pickMode ? null : 'plan');

  // 搜索地点（按回车搜索；使用 OpenStreetMap 的 Nominatim）
  async function searchPlace() {
    const q = $('placeSearch').value.trim(); const box = $('searchResults');
    if (q.length < 2) return box.classList.add('hidden');
    box.classList.remove('hidden'); box.innerHTML = '<p class="empty">' + t('common.loading') + '</p>';
    try {
      const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=jp&accept-language=' + Core.acceptLang() + '&q=' + encodeURIComponent(q);
      const res = await fetch(url); const list = await res.json();
      if (!list.length) { box.innerHTML = '<p class="empty">' + t('plan.noResult') + '</p>'; return; }
      box.innerHTML = list.map((r, i) => '<button data-r="' + i + '"><b>' + esc(r.name || r.display_name.split(',')[0]) + '</b><small>' + esc(r.display_name) + '</small></button>').join('');
      box.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
        const r = list[+b.dataset.r];
        addToPlan({ name: r.name || r.display_name.split(',')[0], lat: +(+r.lat).toFixed(5), lng: +(+r.lon).toFixed(5), type: 'custom' });
        box.classList.add('hidden'); $('placeSearch').value = '';
      });
    } catch (e) { box.innerHTML = '<p class="empty err">' + t('nearby.error') + '</p>'; }
  }
  $('placeSearch').addEventListener('keydown', e => { if (e.key === 'Enter') searchPlace(); });
  async function reverseName(lat, lng) {
    try {
      const res = await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=' + lat + '&lon=' + lng + '&accept-language=' + Core.acceptLang());
      const j = await res.json();
      return j.name || (j.address && (j.address.tourism || j.address.amenity || j.address.road || j.address.suburb)) || t('plan.pinned');
    } catch (e) { return t('plan.pinned'); }
  }

  // 保存 / 读取（需要登录）
  $('saveTrip').onclick = () => {
    if (!user) { hint($('planMsg'), t('plan.loginToSave'), 'err'); return Auth.open('loginView'); }
    return busy($('saveTrip'), t('auth.saving'), async () => {
      const row = { title: trip.title || t('plan.untitled'), data: { days: trip.days }, updated_at: new Date().toISOString() };
      const q = trip.id ? db.from('trips').update(row).eq('id', trip.id).select('id').single() : db.from('trips').insert(row).select('id').single();
      const { data, error } = await q;
      if (error) return hint($('planMsg'), '❌ ' + error.message, 'err');
      trip.id = data.id; trip.dirty = false; saveDraft();
      hint($('planMsg'), t('plan.saved'), 'ok'); renderSaved();
    });
  };
  async function renderSaved() {
    const box = $('savedTrips');
    if (!user) { box.innerHTML = '<p class="empty"><a class="a" id="savedLogin">' + t('nav.login') + '</a> · ' + t('plan.loginToSave') + '</p>'; $('savedLogin').onclick = () => Auth.open('loginView'); return; }
    const { data, error } = await db.from('trips').select('id,title,data,updated_at').order('updated_at', { ascending: false }).limit(30);
    if (error) { box.innerHTML = '<p class="empty err">' + esc(error.message) + '</p>'; return; }
    box.innerHTML = data.length ? data.map(r => '<div class="savedItem' + (r.id === trip.id ? ' on' : '') + '"><button data-load="' + r.id + '"><b>' + esc(r.title) + '</b><small>' + t('common.days', { n: (r.data.days || []).length }) + ' · ' + new Date(r.updated_at).toLocaleDateString() + '</small></button><button class="mini danger" data-rm="' + r.id + '">✕</button></div>').join('') : '<p class="empty">' + t('plan.noSaved') + '</p>';
    box.querySelectorAll('[data-load]').forEach(b => b.onclick = () => {
      const r = data.find(x => x.id === b.dataset.load);
      if (trip.dirty && trip.days.some(d => d.length) && trip.id !== r.id && !confirm(t('plan.confirmNew'))) return;
      trip = { id: r.id, title: r.title, days: (r.data.days && r.data.days.length) ? r.data.days : [[]], dirty: false };
      curDay = 0; saveDraft(); viewPlanner();
    });
    box.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
      if (!confirm(t('plan.deleteTrip'))) return;
      await db.from('trips').delete().eq('id', b.dataset.rm);
      if (trip.id === b.dataset.rm) { trip.id = null; trip.dirty = true; saveDraft(); }
      renderSaved();
    });
  }

  // ================= 管理后台 =================
  async function viewAdmin() {
    if (!isAdmin) return go('home', null, false);
    $('adminForm').classList.add('hidden'); $('adminList').classList.remove('hidden');
    const { data, error } = await db.from('tours').select('*').order('sort', { ascending: true });
    if (error) { hint($('adminMsg'), t('admin.noDb') + ' (' + error.message + ')', 'err'); $('adminList').innerHTML = ''; return; }
    adminTours = data;
    $('adminList').innerHTML = data.map(r => '<div class="adminRow"><span>' + esc(r.data.emoji || '📍') + '</span><div><b>' + esc(L(r.data.title)) + '</b><small>' + esc(r.id) + ' · ' + tourMeta(r.data) + ' · ' + (r.published ? t('admin.published') : t('admin.draft')) + '</small></div>' +
      '<button class="mini" data-edit="' + esc(r.id) + '">' + t('admin.edit') + '</button><button class="mini danger" data-delt="' + esc(r.id) + '">✕</button></div>').join('') || '<p class="empty">—</p>';
    $('adminList').querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { const r = adminTours.find(x => x.id === b.dataset.edit); openEditor(r.data, r.published, true); });
    $('adminList').querySelectorAll('[data-delt]').forEach(b => b.onclick = async () => {
      if (!confirm(t('admin.confirmDel'))) return;
      const { error } = await db.from('tours').delete().eq('id', b.dataset.delt);
      if (error) return hint($('adminMsg'), '❌ ' + error.message, 'err');
      await loadTours(); viewAdmin();
    });
  }
  $('adminImport').onclick = () => busy($('adminImport'), t('common.loading'), async () => {
    const rows = window.SAMPLE_TOURS.map((tr, i) => ({ id: tr.id, data: tr, published: true, sort: i * 10 }));
    const { error } = await db.from('tours').upsert(rows);
    if (error) return hint($('adminMsg'), '❌ ' + error.message, 'err');
    hint($('adminMsg'), t('admin.imported', { n: rows.length }), 'ok');
    await loadTours(); viewAdmin();
  });
  $('adminNew').onclick = () => openEditor({ id: '', region: 'kanto', days: 1, emoji: '📍', title: {}, summary: {}, stops: [], tips: {} }, false, false);

  function openEditor(tr, published, existing) {
    editing = JSON.parse(JSON.stringify(tr));
    $('adminList').classList.add('hidden');
    const f = $('adminForm'); f.classList.remove('hidden');
    const v = (o, k) => esc((o || {})[k] || '');
    const tips = editing.tips || {};
    f.innerHTML =
      '<div class="grid2"><label>' + t('admin.f.id') + '<input name="id" value="' + esc(editing.id) + '"' + (existing ? ' readonly' : '') + ' pattern="[a-z0-9-]+" required></label>' +
      '<label>' + t('admin.f.emoji') + '<input name="emoji" value="' + esc(editing.emoji || '') + '" maxlength="4"></label></div>' +
      '<div class="grid2"><label>' + t('admin.f.region') + '<select name="region">' + REGIONS.map(r => '<option value="' + r.id + '"' + (r.id === editing.region ? ' selected' : '') + '>' + esc(L(r.name)) + '</option>').join('') + '</select></label>' +
      '<label>' + t('admin.f.days') + '<input name="days" type="number" min="1" max="14" value="' + (editing.days || 1) + '"></label></div>' +
      '<label>' + t('admin.f.titleZh') + '<input name="title_zh" value="' + v(editing.title, 'zh') + '"></label>' +
      '<label>' + t('admin.f.titleJa') + '<input name="title_ja" value="' + v(editing.title, 'ja') + '"></label>' +
      '<label>' + t('admin.f.sumZh') + '<textarea name="sum_zh" rows="2">' + v(editing.summary, 'zh') + '</textarea></label>' +
      '<label>' + t('admin.f.sumJa') + '<textarea name="sum_ja" rows="2">' + v(editing.summary, 'ja') + '</textarea></label>' +
      '<h3 class="secTitle">' + t('admin.f.stops') + '</h3><div id="stopRows"></div>' +
      '<button type="button" class="ghostBtn small" id="addStopRow">' + t('admin.f.addStop') + '</button>' +
      '<h3 class="secTitle">' + t('tour.tips') + '</h3>' +
      [['food', 'food'], ['stay', 'stay'], ['transport', 'tr']].map(([k, s]) => '<div class="grid2"><label>' + t('admin.f.' + s + 'Zh') + '<textarea name="' + k + '_zh" rows="2">' + v(tips[k], 'zh') + '</textarea></label><label>' + t('admin.f.' + s + 'Ja') + '<textarea name="' + k + '_ja" rows="2">' + v(tips[k], 'ja') + '</textarea></label></div>').join('') +
      '<label class="check"><input type="checkbox" name="published"' + (published ? ' checked' : '') + '> ' + t('admin.f.publish') + '</label>' +
      '<div class="btnRow"><button type="button" class="primaryBtn" id="adminSave">' + t('common.save') + '</button><button type="button" class="ghostBtn" id="adminCancel">' + t('common.cancel') + '</button></div>';
    drawStopRows();
    $('addStopRow').onclick = () => { readStopRows(); editing.stops.push({ day: 1, time: '', type: 'sight', name: {}, note: {}, lat: '', lng: '' }); drawStopRows(); };
    $('adminCancel').onclick = () => viewAdmin();
    $('adminSave').onclick = () => busy($('adminSave'), t('auth.saving'), saveEditor);
    clear('stops'); setRoute([]);
    fitPoints(editing.stops.filter(s => s.lat), 12);
  }
  function drawStopRows() {
    const v = (o, k) => esc((o || {})[k] || '');
    $('stopRows').innerHTML = editing.stops.map((s, i) => '<div class="stopRow" data-stop="' + i + '">' +
      '<div class="grid4"><input name="day" type="number" min="1" value="' + (s.day || 1) + '" title="day"><input name="time" value="' + esc(s.time || '') + '" placeholder="09:00">' +
      '<select name="type">' + ['sight', 'food', 'shop', 'stay'].map(k => '<option value="' + k + '"' + (k === s.type ? ' selected' : '') + '>' + t('type.' + k) + '</option>').join('') + '</select>' +
      '<button type="button" class="mini danger" data-rmstop="' + i + '">✕</button></div>' +
      '<div class="grid2"><input name="name_zh" placeholder="' + t('admin.stopNameZh') + '" value="' + v(s.name, 'zh') + '"><input name="name_ja" placeholder="' + t('admin.stopNameJa') + '" value="' + v(s.name, 'ja') + '"></div>' +
      '<div class="grid2"><input name="note_zh" placeholder="' + t('admin.stopNoteZh') + '" value="' + v(s.note, 'zh') + '"><input name="note_ja" placeholder="' + t('admin.stopNoteJa') + '" value="' + v(s.note, 'ja') + '"></div>' +
      '<div class="grid3"><input name="lat" placeholder="lat" value="' + esc(s.lat) + '"><input name="lng" placeholder="lng" value="' + esc(s.lng) + '"><button type="button" class="mini" data-pickstop="' + i + '">📍 ' + t('admin.f.pick') + '</button></div>' +
      '</div>').join('');
    $('stopRows').querySelectorAll('[data-rmstop]').forEach(b => b.onclick = () => { readStopRows(); editing.stops.splice(+b.dataset.rmstop, 1); drawStopRows(); });
    $('stopRows').querySelectorAll('[data-pickstop]').forEach(b => b.onclick = () => { setPick({ admin: +b.dataset.pickstop }); if (isMobile()) $('panel').classList.add('min'); });
  }
  function readStopRows() {
    editing.stops = [...$('stopRows').querySelectorAll('.stopRow')].map(row => {
      const g = n => row.querySelector('[name=' + n + ']').value.trim();
      return { day: +g('day') || 1, time: g('time'), type: g('type'), name: { zh: g('name_zh'), ja: g('name_ja') }, note: { zh: g('note_zh'), ja: g('note_ja') }, lat: +g('lat'), lng: +g('lng') };
    });
  }
  async function saveEditor() {
    readStopRows();
    const f = $('adminForm'), g = n => (f.querySelector('[name=' + n + ']') || {}).value || '';
    const id = g('id').trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(id)) return hint($('adminMsg'), '❌ ' + t('admin.f.id'), 'err');
    const tr = {
      id, region: g('region'), days: +g('days') || 1, emoji: g('emoji') || '📍',
      title: { zh: g('title_zh'), ja: g('title_ja') }, summary: { zh: g('sum_zh'), ja: g('sum_ja') },
      stops: editing.stops.filter(s => s.lat && s.lng && (s.name.zh || s.name.ja)),
      tips: { food: { zh: g('food_zh'), ja: g('food_ja') }, stay: { zh: g('stay_zh'), ja: g('stay_ja') }, transport: { zh: g('transport_zh'), ja: g('transport_ja') } }
    };
    const old = adminTours.find(x => x.id === id);
    const { error } = await db.from('tours').upsert({ id, data: tr, published: f.querySelector('[name=published]').checked, sort: old ? old.sort : 1000, updated_at: new Date().toISOString() });
    if (error) return hint($('adminMsg'), '❌ ' + error.message, 'err');
    hint($('adminMsg'), t('admin.saved'), 'ok');
    await loadTours(); viewAdmin();
  }

  // ================= 数据加载 / 登录状态 =================
  async function loadTours() {
    try {
      const { data, error } = await db.from('tours').select('id,data').order('sort', { ascending: true });
      if (!error && data && data.length) tours = data.map(r => window.addTourEnglish(Object.assign({}, r.data, { id: r.id })));
      else if (!error) tours = window.SAMPLE_TOURS.slice();
    } catch (e) {}
    refreshSpots();
  }
  Auth.onChange(async u => {
    user = u;
    $('guestBtns').classList.toggle('hidden', !!u);
    $('userBox').classList.toggle('hidden', !u);
    if (u) {
      const nick = (u.user_metadata && u.user_metadata.nickname) || u.email;
      $('userName').textContent = nick; $('avatar').textContent = nick.slice(0, 1).toUpperCase();
      try { const { data } = await db.rpc('is_admin'); isAdmin = data === true; } catch (e) { isAdmin = false; }
    } else isAdmin = false;
    $('navAdmin').classList.toggle('hidden', !isAdmin); $('menuAdmin').classList.toggle('hidden', !isAdmin); $('mNavAdmin').classList.toggle('hidden', !isAdmin);
    if (!$('v-planner').classList.contains('hidden')) renderSaved();
  });
  $('userChip').onclick = e => { e.stopPropagation(); $('userMenu').classList.toggle('hidden'); };
  document.addEventListener('click', () => $('userMenu').classList.add('hidden'));
  $('logoutBtn').onclick = () => { Auth.signOut(); toast('👋'); };

  // 语言切换后重画当前页面
  document.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => Core.setLang(b.dataset.lang));
  Core.onLang(() => { refreshSpots(); const top = stack[stack.length - 1] || { name: 'home' }; go(top.name, top.arg, false); });

  // ================= 启动 =================
  document.querySelectorAll('.brandName').forEach(e => e.textContent = Core.BRAND);
  Core.setLang(Core.lang);      // 这里会触发第一次画面
  importFromHash();
  loadTours().then(() => { const top = stack[stack.length - 1] || { name: 'home' }; if (top.name === 'home' || top.name === 'region') go(top.name, top.arg, false); });
  window.addEventListener('resize', Core.debounce(() => map.resize(), 200));
})();

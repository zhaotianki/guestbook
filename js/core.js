// =====================================================================
// 公共部分：语言切换、数据库连接、小工具
// =====================================================================
(function () {
  const $ = id => document.getElementById(id);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  // ---------- 语言 ----------
  const nav = (navigator.language || '').toLowerCase();
  let lang = store.get('lang') || (nav.startsWith('ja') ? 'ja' : nav.startsWith('zh') ? 'zh' : 'en');
  const langListeners = [];
  function t(key, vars) {
    let s = (I18N[lang] && I18N[lang][key]) || (I18N.zh[key]) || key;
    if (vars) Object.keys(vars).forEach(k => { s = s.split('{' + k + '}').join(vars[k]); });
    return s;
  }
  // 取双语字段：{zh:'..', ja:'..'} → 当前语言
  function L(obj) { if (!obj) return ''; if (typeof obj === 'string') return obj; return obj[lang] || (lang === 'en' ? obj.ja || obj.zh : obj.zh || obj.ja) || ''; }
  function applyI18n(root) {
    (root || document).querySelectorAll('[data-i18n]').forEach(e => { e.textContent = t(e.dataset.i18n); });
    (root || document).querySelectorAll('[data-i18n-html]').forEach(e => { e.innerHTML = t(e.dataset.i18nHtml); });
    (root || document).querySelectorAll('[data-i18n-ph]').forEach(e => { e.placeholder = t(e.dataset.i18nPh); });
  }
  function setLang(l) {
    lang = l; store.set('lang', l);
    document.documentElement.lang = l === 'ja' ? 'ja' : l === 'en' ? 'en' : 'zh';
    document.querySelectorAll('[data-lang]').forEach(b => b.classList.toggle('on', b.dataset.lang === l));
    applyI18n();
    langListeners.forEach(f => f(l));
  }

  // ---------- 小工具 ----------
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function hint(el, text, cls) {
    if (!el) return;
    el.textContent = text;
    el.className = (el.classList.contains('msg') ? 'msg' : 'hint') + (cls ? ' ' + cls : '');
  }
  function mark(input, state) { input.classList.toggle('bad', state === 'bad'); input.classList.toggle('good', state === 'good'); }
  function debounce(fn, ms) { let tm; return (...a) => { clearTimeout(tm); tm = setTimeout(() => fn(...a), ms); }; }
  async function busy(btn, label, fn) {
    const old = btn.textContent; btn.disabled = true; btn.textContent = label;
    try { return await fn(); } finally { btn.textContent = old; btn.disabled = false; }
  }
  let toastTimer;
  function toast(text, onClick) {
    const el = $('toast'); el.textContent = text; el.classList.remove('hidden');
    el.classList.toggle('action', !!onClick);
    el.onclick = onClick ? () => { el.classList.add('hidden'); onClick(); } : null;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), onClick ? 4000 : 2200);
  }
  // 两点间直线距离（公里）
  function km(a, b) {
    const R = 6371, r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function gmapsPlace(p) { return 'https://www.google.com/maps/search/?api=1&query=' + p.lat + ',' + p.lng; }
  function gmapsRoute(points) {
    if (!points.length) return '#';
    if (points.length === 1) return gmapsPlace(points[0]);
    const f = p => p.lat + ',' + p.lng;
    const o = points[0], d = points[points.length - 1], w = points.slice(1, -1).slice(0, 8);
    return 'https://www.google.com/maps/dir/?api=1&origin=' + f(o) + '&destination=' + f(d) + (w.length ? '&waypoints=' + w.map(f).join('|') : '');
  }

  // ---------- 数据库 ----------
  const db = supabase.createClient(window.SUPABASE_URL, window.SUPABASE_KEY);

  window.Core = {
    $, store, t, L, applyI18n, setLang, get lang() { return lang; }, acceptLang: () => lang === 'ja' ? 'ja' : lang === 'en' ? 'en,ja' : 'zh,ja', onLang: f => langListeners.push(f),
    esc, hint, mark, debounce, busy, toast, km, gmapsPlace, gmapsRoute, db,
    PAGE_URL: location.origin + location.pathname,
    BRAND: window.BRAND_NAME || 'TABIJI'
  };
})();

// =====================================================================
// 营业时间：解析 OpenStreetMap 的 opening_hours 写法（常见格式）
// 例：  "Mo-Su 09:00-17:00"   "Tu-Su 09:30-17:00; Mo off"   "24/7"
//       "Mo-Fr 10:00-14:00,17:00-22:00; Sa,Su 10:00-22:00; PH off"
// 解析不了的写法会原样显示，并提示"以官网为准"
// =====================================================================
(function () {
  const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];   // 与 JS 的 getDay() 对应
  const ALL = [0, 1, 2, 3, 4, 5, 6];

  function toMin(s) { const m = /^(\d{1,2}):(\d{2})$/.exec(s); return m ? (+m[1]) * 60 + (+m[2]) : null; }
  function dayList(spec) {
    const out = new Set();
    for (const part of spec.split(',')) {
      const r = part.trim().split('-');
      const a = DAYS.indexOf(r[0]), b = r[1] ? DAYS.indexOf(r[1]) : a;
      if (a < 0 || b < 0) return null;
      for (let d = a; ; d = (d + 1) % 7) { out.add(d); if (d === b) break; }
    }
    return out;
  }

  // 返回 { rules, partial } ；rules 为 null 表示看不懂
  function parse(raw) {
    if (!raw) return null;
    const text = String(raw).trim();
    if (text === '24/7') return { rules: [{ days: new Set(ALL), times: [[0, 1440]] }], partial: false, raw: text };
    const rules = []; let partial = false;
    for (let seg of text.split(';')) {
      seg = seg.trim(); if (!seg) continue;
      // 节假日、月份、周次等特殊规则：只记下"有例外"
      if (/^(PH|SH)\b/.test(seg) || /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/.test(seg) || /\[\d/.test(seg) || /week/.test(seg)) { partial = true; continue; }
      seg = seg.replace(/,\s*PH\b/g, () => { partial = true; return ''; }).replace(/\bPH\s*,\s*/g, () => { partial = true; return ''; });
      let m = /^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*[-,]\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))*)\s*(.*)$/.exec(seg);
      let days, rest;
      if (m) { days = dayList(m[1].replace(/\s+/g, '')); rest = m[2].trim(); }
      else { days = new Set(ALL); rest = seg; }
      if (!days) return { rules: null, partial: true, raw: text };
      if (/^(off|closed)$/i.test(rest)) { rules.push({ days, times: [] }); continue; }
      const times = [];
      for (const r of rest.split(',')) {
        const t = r.trim().replace(/\+$/, '');
        const mm = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(t);
        if (!mm) return { rules: null, partial: true, raw: text };
        let a = toMin(mm[1]), b = toMin(mm[2]); if (b <= a) b += 1440;
        times.push([a, b]);
      }
      if (!times.length) return { rules: null, partial: true, raw: text };
      rules.push({ days, times });
    }
    return rules.length ? { rules, partial, raw: text } : { rules: null, partial: true, raw: text };
  }

  // 某一天（JS 星期几 0-6）的营业时间段；后面的规则覆盖前面的
  function forDay(p, dow) {
    if (!p || !p.rules) return null;
    let res = null;
    for (const r of p.rules) if (r.days.has(dow)) res = r.times;
    return res || [];     // 没写到的日子 = 不营业
  }
  const fmt = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  function fmtTimes(times) { return times.map(([a, b]) => (a === 0 && b === 1440) ? '24h' : fmt(a) + '–' + fmt(b)).join(', '); }
  function openNow(p, date) {
    const times = forDay(p, date.getDay()); if (times == null) return null;
    const m = date.getHours() * 60 + date.getMinutes();
    return times.some(([a, b]) => m >= a && m < b);
  }

  window.Hours = { parse, forDay, fmtTimes, openNow };
})();

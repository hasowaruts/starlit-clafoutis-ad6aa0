// หน้า Capacity Products (#/capacity): Capacity Standard ราย SKU + สรุปราย Product Group
// วิธีเดียวกับตารางหน้าหลัก (Demonstrated Capacity · APICS/ASCM): ยอดผลิตจริงต่อวัน เฉพาะวันที่ SKU นั้นมีการผลิต (ก่อนวันที่ export)
// → ตัดค่าผิดปกติด้วย Tukey IQR (ต้องมีอย่างน้อย 4 วัน) → ค่าเฉลี่ยของวันที่เหลือ · ข้อมูล < 5 วัน = "ข้อมูลน้อย"
(function () {
  const { esc, toast, modal } = MFN.ui;
  const C = MFN.charts;
  const MIN_DAYS = 5, IQR_MIN = 4;
  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const d2 = (s) => { if (!s) return '–'; const d = new Date(s + 'T00:00:00'); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getFullYear() + 543).slice(2)}`; };
  const n0 = (v) => (v == null || isNaN(v) ? '–' : Math.round(v).toLocaleString('th-TH'));
  const pc = (v) => (v == null ? '–' : Math.round(v * 100) + '%');
  // PERCENTILE.INC ของ Excel (v เรียงจากน้อยไปมาก)
  const pctl = (v, p) => { const k = (v.length - 1) * p, lo = Math.floor(k), hi = Math.min(lo + 1, v.length - 1); return v[lo] + (v[hi] - v[lo]) * (k - lo); };

  // สถิติจาก Map วันที่ → { plan, prod } (เฉพาะวันที่มียอดจริง)
  function stats(byDay) {
    const days = [...byDay.entries()].filter(([, o]) => o.prod > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    let planSum = 0, actSum = 0, planDays = 0;
    byDay.forEach((o) => { if (o.plan > 0) { planSum += o.plan; actSum += o.prod; planDays++; } });
    const base = { n: days.length, planAvg: planDays ? planSum / planDays : null, attain: planSum ? actSum / planSum : null, total: days.reduce((s, [, o]) => s + o.prod, 0) };
    if (!days.length) return Object.assign(base, { cap: null });
    const v = days.map(([, o]) => o.prod).sort((a, b) => a - b);
    const q1 = pctl(v, 0.25), q3 = pctl(v, 0.75), iqr = q3 - q1;
    const trim = v.length >= IQR_MIN;
    const lo = trim ? q1 - 1.5 * iqr : -Infinity, hi = trim ? q3 + 1.5 * iqr : Infinity;
    const keep = v.filter((x) => x >= lo && x <= hi), out = v.filter((x) => x < lo || x > hi);
    const sum = keep.reduce((s, x) => s + x, 0);
    const last = days[days.length - 1];
    return Object.assign(base, { cap: sum / keep.length, q1, q3, iqr, lo, hi, trim, keep: keep.length, out, sum, p90: pctl(v, 0.9), mn: v[0], mx: v[v.length - 1],
      from: days[0][0], to: last[0], lastDate: last[0], lastQty: last[1].prod, few: days.length < MIN_DAYS });
  }

  let CACHE = null;   // { key, pd, rows, groups, dates }
  function build(pd) {
    const key = pd.exportedAt + '|' + pd.products.length + '|' + pd.start + '|' + pd.end;
    if (CACHE && CACHE.key === key) return CACHE;
    const allDates = new Set();
    const rows = pd.products.map((p) => {
      const m = new Map();
      p.days.forEach((v, d) => { if (pd.isActualDay(d)) { m.set(d, { plan: v.plan || 0, prod: v.prod || 0 }); if (v.prod > 0) allDates.add(d); } });
      return Object.assign({ code: p.code, name: p.name, group: p.group, byDay: m }, stats(m));
    }).filter((r) => r.n > 0 || r.planAvg);
    const dates = [...allDates].sort();
    const gMap = new Map();
    rows.forEach((r) => {
      const g = gMap.get(r.group) || { group: r.group, byDay: new Map(), skus: 0 };
      g.skus++;
      r.byDay.forEach((o, d) => { const t = g.byDay.get(d) || { plan: 0, prod: 0 }; t.plan += o.plan; t.prod += o.prod; g.byDay.set(d, t); });
      gMap.set(r.group, g);
    });
    const groups = new Map([...gMap.values()].map((g) => [g.group, Object.assign(g, stats(g.byDay))]));
    rows.forEach((r) => { const g = groups.get(r.group); r.mix = g && g.total ? r.total / g.total : null; });
    CACHE = { key, pd, rows, groups, dates };
    return CACHE;
  }

  // ---------- กราฟเล็ก (sparkline) ยอดรายวัน ----------
  function spark(r, dates, cap) {
    const W = 120, H = 28, n = dates.length;
    if (!n || !r.n) return '';
    const vals = dates.map((d) => (r.byDay.get(d) || {}).prod || 0), max = Math.max(1, ...vals, cap || 0);
    const bw = W / n;
    let s = '';
    vals.forEach((v, i) => { if (v > 0) { const h = Math.max(1.5, (v / max) * (H - 2)); s += `<rect x="${(i * bw).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${Math.max(0.8, bw - 0.4).toFixed(1)}" height="${h.toFixed(1)}"/>`; } });
    const cy = cap ? (H - (cap / max) * (H - 2)).toFixed(1) : null;
    return `<svg class="cp-spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${s}${cy ? `<line x1="0" x2="${W}" y1="${cy}" y2="${cy}"/>` : ''}</svg>`;
  }

  // ---------- ตัวเลือกหลายรายการ (Product Group / สินค้า) ----------
  function multi(el, { items, set, all, unit, onChange }) {
    el.innerHTML = `<button type="button" class="cp-ms-btn"></button><div class="cp-ms-pop"><input type="search" placeholder="ค้นหา…">
      <div class="cp-ms-act"><button type="button" data-a="all">เลือกทั้งหมดที่แสดง</button><button type="button" data-a="none">ล้างการเลือก</button></div><div class="cp-ms-list"></div></div>`;
    const btn = el.querySelector('.cp-ms-btn'), pop = el.querySelector('.cp-ms-pop'), q = pop.querySelector('input'), list = pop.querySelector('.cp-ms-list');
    const vis = () => { const t = q.value.trim().toLowerCase(); return items().filter((i) => !t || i.label.toLowerCase().includes(t)); };
    const draw = () => {
      const s = set();
      btn.innerHTML = `<span>${s.size ? (s.size === 1 ? esc([...s][0]) : `เลือก ${s.size} ${unit}`) : esc(all)}</span><i aria-hidden="true">▾</i>`;
      list.innerHTML = vis().map((i) => `<label><input type="checkbox" value="${esc(i.value)}" ${s.has(i.value) ? 'checked' : ''}> <span>${esc(i.label)}</span></label>`).join('') || '<div class="row-sub">ไม่พบ</div>';
    };
    btn.onclick = () => { el.classList.toggle('open'); if (el.classList.contains('open')) { q.value = ''; draw(); q.focus(); } };
    q.oninput = draw;
    list.onchange = (e) => { const s = set(); e.target.checked ? s.add(e.target.value) : s.delete(e.target.value); onChange(); draw(); };
    pop.querySelector('.cp-ms-act').onclick = (e) => { const a = e.target.dataset.a; if (!a) return; const s = set(); if (a === 'none') s.clear(); else vis().forEach((i) => s.add(i.value)); onChange(); draw(); };
    draw();
    return { draw };
  }
  document.addEventListener('click', (e) => { if (!e.target.closest('.cp-ms')) document.querySelectorAll('.cp-ms.open').forEach((m) => m.classList.remove('open')); });

  // ---------- หน้า ----------
  const F = { groups: new Set(), products: new Set(), line: '', q: '', sort: null, dir: -1 };
  MFN.views.capacity = async function (view) {
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    let pd = null, lines = [];
    try { pd = MFN.productionData ? await MFN.productionData() : null; } catch (e) { pd = null; }
    try { lines = MFN.capLines ? await MFN.capLines() : []; } catch (e) { lines = []; }
    if (!live()) return;
    if (!pd) { view.innerHTML = '<div class="card empty">ยังไม่มีข้อมูลแผนผลิต — อัปโหลดไฟล์ Rolling Plan ที่หน้า <a href="#/production">แผนผลิต vs ผลิตจริง</a> ก่อน</div>'; return; }
    const D = build(pd);
    const groupsAll = [...D.groups.keys()].sort((a, b) => a.localeCompare(b, 'th'));
    view.innerHTML = `<div class="cp">
      <div class="page-head"><div><h1>Capacity Products</h1>
        <p class="muted">Capacity Standard ราย SKU และ Product Group · คิดแบบ <b>Demonstrated Capacity</b> (เหมือนตารางหน้าหลัก) · ข้อมูลผลิตจริง ${d2(D.dates[0])} – ${d2(D.dates[D.dates.length - 1])}</p></div>
        <div class="actions"><button type="button" class="btn" id="cpXl">⬇ Excel</button><a class="btn" href="#/production">แผนผลิต vs ผลิตจริง</a></div></div>
      <div class="card cp-filters">
        <label class="cp-f"><span>สายการผลิต</span><select id="cpLine"><option value="">ทุกสาย</option>${lines.map((l) => `<option value="${esc(l.key)}">No.${l.no} ${esc(l.name)} · ${esc(l.group)}</option>`).join('')}</select></label>
        <div class="cp-f"><span>Product Group</span><div class="cp-ms" id="cpG"></div></div>
        <div class="cp-f"><span>สินค้า</span><div class="cp-ms" id="cpP"></div></div>
        <label class="cp-f cp-fq"><span>ค้นหา</span><input type="search" id="cpQ" placeholder="รหัส / ชื่อสินค้า" value="${esc(F.q)}"></label>
        <button type="button" class="btn sm" id="cpClear">ล้างตัวกรอง</button>
      </div>
      <div class="kpis kpis-4" id="cpK"></div>
      <section class="card cp-sec"><div class="card-head"><h2>Top 15 Capacity สูงสุด (ราย SKU)</h2><span class="muted" style="font-size:13px">ชิ้น/วัน · ตามตัวกรอง</span></div>
        <div class="card-pad prj-chart" id="cpTop"></div></section>
      <section class="card cp-sec"><div class="card-head wrap"><h2>Capacity ราย SKU</h2><span class="muted" style="font-size:13px" id="cpCount"></span></div>
        <div class="cp-wrap" id="cpT"></div>
        <div class="card-pad row-sub">กดแถวสินค้าเพื่อดูกราฟยอดรายวันและวิธีคิด · <span class="cp-few">ข้อมูลน้อย</span> = ผลิตน้อยกว่า ${MIN_DAYS} วัน (ค่าอาจไม่แม่น) · ผลิตน้อยกว่า ${IQR_MIN} วันไม่ตัดค่าผิดปกติ
          · แถวสีฟ้า = สรุป Product Group (รวมยอดทุก SKU ในกลุ่มต่อวัน — เท่ากับตารางหน้าหลัก) · กดหัวคอลัมน์เพื่อเรียง</div></section></div>`;
    const $ = (id) => document.getElementById(id);
    const prodItems = () => D.rows.filter((r) => !F.groups.size || F.groups.has(r.group)).sort((a, b) => a.code.localeCompare(b.code)).map((r) => ({ value: r.code, label: r.code + ' · ' + r.name }));
    const gMs = multi($('cpG'), { items: () => groupsAll.map((g) => ({ value: g, label: g })), set: () => F.groups, all: 'ทุก Product Group', unit: 'กลุ่ม',
      onChange: () => { F.line = ''; $('cpLine').value = ''; pMs.draw(); draw(); } });
    const pMs = multi($('cpP'), { items: prodItems, set: () => F.products, all: 'ทุกสินค้า', unit: 'สินค้า', onChange: () => draw() });
    $('cpLine').value = F.line;
    $('cpLine').onchange = (e) => {
      F.line = e.target.value; const l = lines.find((x) => x.key === F.line);
      F.groups = new Set(l && l.group ? [l.group] : []); F.products.clear(); gMs.draw(); pMs.draw(); draw();
    };
    $('cpQ').addEventListener('input', (e) => { F.q = e.target.value; draw(); });
    $('cpClear').onclick = () => { F.groups.clear(); F.products.clear(); F.line = ''; F.q = ''; F.sort = null; $('cpLine').value = ''; $('cpQ').value = ''; gMs.draw(); pMs.draw(); draw(); };
    const shown = () => {
      const q = F.q.trim().toLowerCase();
      return D.rows.filter((r) => (!F.groups.size || F.groups.has(r.group)) && (!F.products.size || F.products.has(r.code)) && (!q || (r.code + ' ' + r.name).toLowerCase().includes(q)));
    };
    const COLS = [['name', 'สินค้า'], ['n', 'วันที่ผลิต'], ['cap', 'Capacity/วัน'], ['q1', 'ช่วงปกติ Q1–Q3'], ['p90', 'P90'], ['planAvg', 'แผนเฉลี่ย/วัน'], ['attain', '% ของแผน'], ['mix', '% Mix'], ['lastDate', 'ผลิตล่าสุด'], ['', 'ยอดรายวัน']];
    const pill = (x) => (x == null ? '<span class="muted">–</span>' : `<span class="pill ${x >= 0.95 ? 'ok' : x >= 0.8 ? 'warn' : 'low'}">${pc(x)}</span>`);
    const skuRow = (r) => `<tr class="cp-r" data-code="${esc(r.code)}" tabindex="0">
      <td data-lbl=""><b class="mono">${esc(r.code)}</b>${r.few ? ' <span class="cp-few">ข้อมูลน้อย</span>' : ''}<div class="row-sub">${esc(r.name)}</div></td>
      <td class="n" data-lbl="วันที่ผลิต">${n0(r.n)}</td>
      <td class="n cp-cap" data-lbl="Capacity/วัน">${r.cap == null ? '<span class="muted">ไม่มียอดผลิต</span>' : `<b>${n0(r.cap)}</b><div class="row-sub">${!r.trim ? 'ไม่ตัดค่าผิดปกติ' : r.out.length ? `ตัด ${r.out.length} วัน` : 'ไม่มีค่าผิดปกติ'}</div>`}</td>
      <td class="n" data-lbl="ช่วงปกติ Q1–Q3">${r.cap == null ? '–' : `${n0(r.q1)} – ${n0(r.q3)}`}</td>
      <td class="n" data-lbl="ทำได้สูงสุด P90">${r.cap == null ? '–' : n0(r.p90)}</td>
      <td class="n" data-lbl="แผนเฉลี่ย/วัน">${n0(r.planAvg)}</td>
      <td class="n" data-lbl="% ของแผน">${pill(r.attain)}</td>
      <td class="n" data-lbl="% Mix ในกลุ่ม">${pc(r.mix)}</td>
      <td class="n" data-lbl="ผลิตล่าสุด">${r.lastDate ? `${d2(r.lastDate)}<div class="row-sub">${n0(r.lastQty)} ชิ้น</div>` : '–'}</td>
      <td data-lbl="ยอดรายวัน">${spark(r, D.dates, r.cap)}</td></tr>`;
    const groupRow = (g, cnt) => `<tr class="cp-g"><td data-lbl=""><b>${esc(g.group)}</b><div class="row-sub">Product Group · ${cnt === g.skus ? g.skus + ' SKU' : `แสดง ${cnt} จาก ${g.skus} SKU`}</div></td>
      <td class="n" data-lbl="วันที่ผลิต">${n0(g.n)}</td><td class="n cp-cap" data-lbl="Capacity/วัน (กลุ่ม)"><b>${n0(g.cap)}</b></td>
      <td class="n" data-lbl="ช่วงปกติ Q1–Q3">${g.cap == null ? '–' : `${n0(g.q1)} – ${n0(g.q3)}`}</td><td class="n" data-lbl="P90">${n0(g.p90)}</td>
      <td class="n" data-lbl="แผนเฉลี่ย/วัน">${n0(g.planAvg)}</td><td class="n" data-lbl="% ของแผน">${pill(g.attain)}</td><td class="n" data-lbl="% Mix">100%</td>
      <td class="n" data-lbl="ผลิตล่าสุด">${g.lastDate ? d2(g.lastDate) : '–'}</td><td data-lbl="ยอดรายวัน">${spark(g, D.dates, g.cap)}</td></tr>`;
    function draw() {
      const rows = shown();
      const gs = [...new Set(rows.map((r) => r.group))];
      const few = rows.filter((r) => r.few).length;
      const capSum = gs.reduce((s, g) => s + ((D.groups.get(g) || {}).cap || 0), 0);
      $('cpK').innerHTML = `
        <div class="card kpi"><div class="label">SKU ตามตัวกรอง</div><div class="value">${rows.length}</div><div class="kpi-sub">จาก ${D.rows.length} SKU</div></div>
        <div class="card kpi"><div class="label">Product Group</div><div class="value">${gs.length}</div><div class="kpi-sub">จาก ${groupsAll.length} กลุ่ม</div></div>
        <div class="card kpi"><div class="label">Capacity รวมของกลุ่มที่แสดง</div><div class="value">${n0(capSum)} <span class="value-of">ชิ้น/วัน</span></div><div class="kpi-sub">ผลรวม Capacity ราย Product Group</div></div>
        <div class="card kpi"><div class="label">ข้อมูลน้อย (&lt; ${MIN_DAYS} วัน)</div><div class="value ${few ? 'alert' : ''}">${few}</div><div class="kpi-sub">ควรใช้ค่ากลุ่มแทน</div></div>`;
      const top = rows.filter((r) => r.cap).sort((a, b) => b.cap - a.cap).slice(0, 15);
      const tb = $('cpTop'), tot = top.reduce((s, r) => s + r.cap, 0) || 1;
      const paint = () => { tb.innerHTML = top.length ? C.hbar(top.map((r) => ({ label: r.code + ' ' + r.name, count: Math.round(r.cap), share: (r.cap / tot) * 100 })), tb.clientWidth - 32,
        { val: (v) => n0(v), what: 'Capacity', tipVal: (v) => n0(v) + ' ชิ้น/วัน', noShare: true }) : '<div class="empty">ไม่มีข้อมูล</div>'; };
      paint(); MFN.ui.onResize = paint;
      $('cpCount').textContent = `${rows.length} SKU · ${gs.length} Product Group`;
      const val = (r, k) => (k === 'name' ? r.code : r[k] == null ? -Infinity : r[k]);
      let body;
      if (F.sort) {
        body = rows.slice().sort((a, b) => { const x = val(a, F.sort), y = val(b, F.sort); return (x < y ? -1 : x > y ? 1 : 0) * F.dir; }).map(skuRow).join('');
      } else {
        body = gs.sort((a, b) => a.localeCompare(b, 'th')).map((g) => {
          const list = rows.filter((r) => r.group === g).sort((a, b) => (b.cap || 0) - (a.cap || 0));
          return groupRow(D.groups.get(g), list.length) + list.map(skuRow).join('');
        }).join('');
      }
      $('cpT').innerHTML = rows.length ? `<table class="cp-table"><thead><tr>${COLS.map(([k, t]) => `<th class="${k && k !== 'name' ? 'n' : ''}${k ? ' cp-sort' : ''}" ${k ? `data-k="${k}"` : ''}>${t}${F.sort === k ? (F.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`
        : '<div class="empty">ไม่พบสินค้าตามตัวกรอง</div>';
    }
    $('cpT').addEventListener('click', (e) => {
      const th = e.target.closest('[data-k]');
      if (th) { const k = th.dataset.k; if (F.sort === k) { if (F.dir === -1) F.dir = 1; else F.sort = null; } else { F.sort = k; F.dir = k === 'name' ? 1 : -1; } draw(); return; }
      const tr = e.target.closest('tr.cp-r'); if (tr) detail(D, D.rows.find((r) => r.code === tr.dataset.code));
    });
    $('cpT').addEventListener('keydown', (e) => { const tr = e.target.closest && e.target.closest('tr.cp-r'); if (tr && e.key === 'Enter') detail(D, D.rows.find((r) => r.code === tr.dataset.code)); });
    $('cpXl').onclick = () => exportXl(D, shown());
    draw();
  };

  // ---------- รายละเอียด SKU: กราฟยอดรายวัน + เส้น Capacity + วิธีคิด ----------
  function dayChart(r, width) {
    const days = [...r.byDay.entries()].filter(([, o]) => o.prod > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const W = Math.max(300, Math.round(width)), H = 230, m = { l: 50, r: 34, t: 14, b: 30 }, pw = W - m.l - m.r, ph = H - m.t - m.b;
    const max = Math.max(1, ...days.map(([, o]) => Math.max(o.prod, o.plan)), r.p90 || 0) * 1.08;
    const y = (v) => m.t + ph - (v / max) * ph, n = days.length, band = pw / Math.max(1, n), bw = Math.max(2, Math.min(24, band * 0.62)), dep = Math.min(6, bw * 0.3);
    let g = '';
    for (let i = 0; i <= 4; i++) { const v = (max / 1.08) * (i / 4); g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="c-grid"/><text x="${m.l - 6}" y="${(y(v) + 4).toFixed(1)}" class="c-tick" text-anchor="end">${n0(v)}</text>`; }
    const band13 = r.trim ? `<rect x="${m.l}" y="${y(r.q3).toFixed(1)}" width="${pw}" height="${(y(r.q1) - y(r.q3)).toFixed(1)}" class="cp-band"/>` : '';
    let bars = '', lbl = '';
    const every = Math.ceil(n / Math.max(3, Math.floor(pw / 60)));
    days.forEach(([d, o], i) => {
      const cx = m.l + band * i + band / 2, out = o.prod < r.lo || o.prod > r.hi, h = m.t + ph - y(o.prod), x0 = cx - bw / 2, t = y(o.prod);
      bars += `<g class="c3d ${out ? 'cp-out' : 's1'}"><rect x="${x0.toFixed(1)}" y="${t.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" class="c-bar ${out ? 'cp-out' : 's1'}"/>
        <polygon points="${x0 + bw},${t} ${x0 + bw + dep},${t - dep} ${x0 + bw + dep},${t + h - dep} ${x0 + bw},${t + h}" class="c-bar ${out ? 'cp-out' : 's1'} c3d-side"/>
        <polygon points="${x0},${t} ${x0 + dep},${t - dep} ${x0 + bw + dep},${t - dep} ${x0 + bw},${t}" class="c-bar ${out ? 'cp-out' : 's1'} c3d-top"/>
        <rect x="${(m.l + band * i).toFixed(1)}" y="${m.t}" width="${band.toFixed(1)}" height="${ph}" class="c-hit" data-tip="${esc(`${d2(d)}\nผลิตจริง ${n0(o.prod)} ชิ้น\nแผน ${n0(o.plan)} ชิ้น${out ? '\n⚠ ค่าผิดปกติ — ไม่นำมาคิด' : ''}`)}"/></g>`;
      if (i === n - 1 || (i % every === 0 && n - 1 - i >= every * 0.6)) lbl += `<text x="${cx.toFixed(1)}" y="${H - 10}" class="c-tick" text-anchor="middle">${d2(d)}</text>`;
    });
    const capY = y(r.cap).toFixed(1), p90Y = y(r.p90).toFixed(1);
    return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="ยอดผลิตรายวัน">${C.DEFS}${g}${band13}${bars}
      <line x1="${m.l}" x2="${W - m.r}" y1="${capY}" y2="${capY}" class="cp-capline"/><text x="${W - m.r}" y="${capY - 5}" class="cp-caplbl" text-anchor="end">Capacity ${n0(r.cap)}</text>
      <line x1="${m.l}" x2="${W - m.r}" y1="${p90Y}" y2="${p90Y}" class="cp-p90"/><text x="${m.l + 4}" y="${p90Y - 5}" class="c-tick">P90 ${n0(r.p90)}</text>${lbl}</svg>`;
  }
  function detail(D, r) {
    if (!r) return;
    const g = D.groups.get(r.group);
    const m = modal(`<div class="card modal cp-modal" role="dialog" aria-modal="true" aria-labelledby="cpmT"><div class="card-pad">
      <div class="cp-mh"><div><div class="muted mono">${esc(r.code)} · ${esc(r.group)}</div><h2 id="cpmT">${esc(r.name)}</h2></div><button type="button" class="btn sm" data-close>ปิด</button></div>
      ${r.cap == null ? '<div class="empty">สินค้านี้ยังไม่มียอดผลิตจริงในข้อมูล</div>' : `
      <div class="kpis kpis-4 cp-mk">
        <div class="card kpi"><div class="label">Capacity Standard</div><div class="value">${n0(r.cap)}</div><div class="kpi-sub">ชิ้น/วัน${r.few ? ' · <span class="cp-few">ข้อมูลน้อย</span>' : ''}</div></div>
        <div class="card kpi"><div class="label">ช่วงปกติ (Q1–Q3)</div><div class="value" style="font-size:20px">${n0(r.q1)} – ${n0(r.q3)}</div></div>
        <div class="card kpi"><div class="label">ทำได้สูงสุด (P90)</div><div class="value">${n0(r.p90)}</div></div>
        <div class="card kpi"><div class="label">% Mix ในกลุ่ม ${esc(r.group)}</div><div class="value">${pc(r.mix)}</div><div class="kpi-sub">Capacity กลุ่ม ${n0(g && g.cap)} ชิ้น/วัน</div></div></div>
      <div class="cp-chart" id="cpmC"></div>
      <div class="row-sub">แท่ง = ยอดผลิตจริงในวันที่ผลิต · <span class="cp-key out"></span> สีเทา = ค่าผิดปกติ (ไม่นำมาคิด) · เส้นเขียว = Capacity · เส้นประ = P90 · แถบจาง = ช่วงปกติ Q1–Q3</div>
      <div class="cap-formula" style="margin-top:12px"><b>วิธีคิด (Demonstrated Capacity)</b>
        <ol><li>ผลิตจริง <b>${n0(r.n)} วัน</b> (${d2(r.from)} – ${d2(r.to)}) · ต่ำสุด ${n0(r.mn)} · สูงสุด ${n0(r.mx)} ชิ้น</li>
          ${r.trim ? `<li>Q1 = ${n0(r.q1)} · Q3 = ${n0(r.q3)} · IQR = ${n0(r.iqr)} → ช่วงที่นับ ${n0(Math.max(0, r.lo))} – ${n0(r.hi)} ชิ้น${r.out.length ? ` · <b>ตัด ${r.out.length} วัน</b> (${r.out.map(n0).join(', ')})` : ' · ไม่มีวันที่ต้องตัด'}</li>`
            : `<li>ข้อมูลน้อยกว่า ${IQR_MIN} วัน — <b>ไม่ตัดค่าผิดปกติ</b> (IQR ไม่น่าเชื่อถือ)</li>`}
          <li>Capacity = ${n0(r.sum)} ÷ ${n0(r.keep)} วัน = <b>${n0(r.cap)} ชิ้น/วัน</b></li>
          <li>แผนเฉลี่ย ${n0(r.planAvg)} ชิ้น/วัน · ผลิตได้ ${pc(r.attain)} ของแผน (ในวันที่มีแผน)</li></ol></div>`}
    </div></div>`);
    const box = m.el.querySelector('#cpmC');
    if (box) box.innerHTML = dayChart(r, box.clientWidth || 640);
  }

  // ---------- Excel ----------
  async function exportXl(D, rows) {
    if (!rows.length) return toast('ไม่มีข้อมูลตามตัวกรอง', 'err');
    const R = (v) => (v == null || !isFinite(v) ? '' : Math.round(v));
    const P = (v) => (v == null ? '' : Math.round(v * 1000) / 10);
    const sku = rows.slice().sort((a, b) => a.group.localeCompare(b.group, 'th') || (b.cap || 0) - (a.cap || 0)).map((r) => ({ 'Product Group': r.group, 'รหัสสินค้า': r.code, 'ชื่อสินค้า': r.name,
      'วันที่ผลิต': r.n, 'Capacity/วัน': R(r.cap), 'ตัดค่าผิดปกติ (วัน)': r.trim ? r.out.length : 'ไม่ตัด', 'Q1': R(r.q1), 'Q3': R(r.q3), 'P90': R(r.p90), 'แผนเฉลี่ย/วัน': R(r.planAvg),
      '% ของแผน': P(r.attain), '% Mix ในกลุ่ม': P(r.mix), 'ผลิตล่าสุด': r.lastDate ? new Date(r.lastDate + 'T00:00:00') : '', 'ยอดล่าสุด': R(r.lastQty), 'ข้อมูลน้อย': r.few ? 'ใช่' : '' }));
    const gs = [...new Set(rows.map((r) => r.group))].sort((a, b) => a.localeCompare(b, 'th'));
    const grp = gs.map((k) => { const g = D.groups.get(k); return { 'Product Group': k, 'SKU': g.skus, 'วันที่ผลิต': g.n, 'Capacity/วัน': R(g.cap), 'ตัดค่าผิดปกติ (วัน)': g.trim ? g.out.length : 'ไม่ตัด',
      'Q1': R(g.q1), 'Q3': R(g.q3), 'P90': R(g.p90), 'แผนเฉลี่ย/วัน': R(g.planAvg), '% ของแผน': P(g.attain) }; });
    const daily = [];
    rows.forEach((r) => [...r.byDay.entries()].filter(([, o]) => o.prod > 0 || o.plan > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1)).forEach(([d, o]) => daily.push({
      'รหัสสินค้า': r.code, 'ชื่อสินค้า': r.name, 'Product Group': r.group, 'วันที่': new Date(d + 'T00:00:00'), 'แผน': o.plan, 'ผลิตจริง': o.prod,
      'ค่าผิดปกติ (ไม่นำมาคิด)': o.prod > 0 && (o.prod < r.lo || o.prod > r.hi) ? 'ใช่' : '' })));
    try {
      await MFN.STOCK.exportXlsx(`Capacity Products ${new Date().toISOString().slice(0, 10)}.xlsx`, [
        { name: 'Capacity ราย SKU', rows: sku, widths: [16, 16, 40, 10, 12, 14, 10, 10, 10, 12, 10, 12, 12, 10, 10] },
        { name: 'สรุป Product Group', rows: grp, widths: [18, 8, 10, 12, 14, 10, 10, 10, 12, 10] },
        { name: 'ยอดรายวัน', rows: daily, widths: [16, 40, 16, 12, 10, 10, 18] }]);
    } catch (e) { toast('ส่งออก Excel ไม่สำเร็จ: ' + esc(e.message), 'err'); }
  }
})();

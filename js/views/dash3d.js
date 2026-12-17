// หน้าภาพรวม: ส่วน "ภาพรวมการผลิต" สไตล์ 3D (โรงงาน Isometric · KPI · กราฟแผน vs ผลิตจริงรายวัน · Top 5 สูงสุด / ต่ำสุด)
// ผู้ดูแผนผลิตได้ = คำนวณสดจากหน้าแผนผลิต vs ผลิตจริง แล้วเผยแพร่ค่าสรุป · คนอื่น = อ่านค่าสรุปที่เผยแพร่ล่าสุด (ไม่มีข้อมูลดิบรายวันของแต่ละ SKU)
(function () {
  const api = MFN.api;
  const { esc } = MFN.ui;
  const RANGES = [['7', '7 วัน'], ['30', '30 วัน'], ['month', 'เดือนนี้'], ['all', 'ทั้งหมด']];
  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => new Date(s + 'T00:00:00');
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
  const dShort = (s) => { const d = parse(s); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
  const dLong = (s) => { const d = parse(s); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getFullYear() + 543).slice(2)}`; };
  const n0 = (v) => Math.round(Number(v) || 0).toLocaleString('th-TH');
  const compact = (v) => { v = Number(v) || 0; return v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : v >= 1e4 ? Math.round(v / 1e3) + 'k' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'k' : String(Math.round(v)); };
  const pct = (a, b) => (b > 0 ? a / b : null);

  // ---------- คำนวณค่าสรุป (ต้องมีสิทธิ์ดูแผนผลิต) ----------
  function summarize(pd) {
    const byDay = new Map();
    pd.products.forEach((p) => p.days.forEach((v, d) => {
      if (!pd.isActualDay(d)) return;
      const o = byDay.get(d) || { plan: 0, prod: 0 }; o.plan += v.plan || 0; o.prod += v.prod || 0; byDay.set(d, o);
    }));
    const prodDays = [...byDay.entries()].filter(([, o]) => o.prod > 0).map(([d]) => d).sort();
    if (!prodDays.length) return null;
    const last = prodDays[prodDays.length - 1];
    const first = [...byDay.keys()].sort()[0];
    const fromOf = { 7: addDays(last, -6), 30: addDays(last, -29), month: last.slice(0, 8) + '01', all: first };
    const ranges = {};
    RANGES.forEach(([k]) => {
      const from = fromOf[k] < first ? first : fromOf[k];
      const series = [];
      for (let d = from; d <= last; d = addDays(d, 1)) { const o = byDay.get(d) || { plan: 0, prod: 0 }; series.push([d, Math.round(o.plan), Math.round(o.prod)]); }
      const sku = [], grp = new Map();
      pd.products.forEach((p) => {
        let plan = 0, prod = 0;
        p.days.forEach((v, d) => { if (d >= from && d <= last && pd.isActualDay(d)) { plan += v.plan || 0; prod += v.prod || 0; } });
        if (!plan && !prod) return;
        sku.push({ k: p.code, n: p.name, g: p.group, prod: Math.round(prod), plan: Math.round(plan) });
        const g = grp.get(p.group) || { k: p.group, n: p.group, c: 0, prod: 0, plan: 0 }; g.c++; g.prod += prod; g.plan += plan; grp.set(p.group, g);
      });
      const groups = [...grp.values()].map((g) => Object.assign(g, { prod: Math.round(g.prod), plan: Math.round(g.plan) }));
      const top = (list) => list.filter((x) => x.prod > 0).sort((a, b) => b.prod - a.prod).slice(0, 5);
      const low = (list) => list.slice().sort((a, b) => a.prod - b.prod || b.plan - a.plan).slice(0, 5);
      const tProd = series.reduce((s, x) => s + x[2], 0), tPlan = series.reduce((s, x) => s + x[1], 0);
      const pDays = series.filter((x) => x[2] > 0).length;
      ranges[k] = { from, to: last, series, prod: tProd, plan: tPlan, days: pDays, skus: sku.filter((x) => x.prod > 0).length, skuAll: sku.length,
        top: { sku: top(sku), grp: top(groups) }, low: { sku: low(sku), grp: low(groups) } };
    });
    const prev = prodDays.length > 1 ? prodDays[prodDays.length - 2] : null;
    const L = byDay.get(last), P = prev ? byDay.get(prev) : null;
    return { v: 1, last, exportedAt: pd.exportedAt || '', lastDay: { d: last, prod: Math.round(L.prod), plan: Math.round(L.plan), prevD: prev, prevProd: P ? Math.round(P.prod) : null }, ranges };
  }

  // ---------- โรงงาน Isometric (SVG) ----------
  const C30 = Math.cos(Math.PI / 6), S30 = 0.5, U = 22;
  const P = (x, y, z) => [(x - y) * C30 * U, (x + y) * S30 * U - z * U];
  const pts = (arr) => arr.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
  // กล่อง: ด้านบน / ด้านหน้าซ้าย (y+d) / ด้านหน้าขวา (x+w)
  function box(x, y, z, w, d, h, c, extra) {
    const t = [P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)];
    const l = [P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x, y + d, z + h)];
    const r = [P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x + w, y, z + h)];
    // ใช้ style (ไม่ใช่แอตทริบิวต์ fill) เพื่อรองรับสีจากตัวแปร CSS เช่น var(--i3-g0) ที่เปลี่ยนตามโหมดกลางวัน/กลางคืน
    return `<g ${extra || ''}><polygon points="${pts(l)}" style="fill:${c[1]}"/><polygon points="${pts(r)}" style="fill:${c[2]}"/><polygon points="${pts(t)}" style="fill:${c[0]}"/></g>`;
  }
  // แผงโซลาร์เซลล์บนหลังคา: แผงเอียงขึ้นทางขวา (zl → zh) พร้อมโครงรับ เส้นแบ่งเซลล์ และแสงสะท้อน
  function solar(x0, y0, w, d, zb, zl, zh) {
    const x1 = x0 + w, y1 = y0 + d;
    const q = (a) => `points="${pts(a)}"`;
    let s = `<polygon ${q([P(x0, y1, zb), P(x1, y1, zb), P(x1, y1, zh), P(x0, y1, zl)])} style="fill:#55657a"/>`;      // โครงด้านหน้า
    s += `<polygon ${q([P(x1, y0, zb), P(x1, y1, zb), P(x1, y1, zh), P(x1, y0, zh)])} style="fill:#7d8ca0"/>`;           // โครงด้านขวา
    s += `<polygon ${q([P(x0, y0, zl), P(x1, y0, zh), P(x1, y1, zh), P(x0, y1, zl)])} style="fill:#1c3f78"/>`;           // หน้าแผง
    for (let t = 1; t < 3; t++) { const x = x0 + (w * t) / 3, z = zl + ((zh - zl) * t) / 3; s += `<line class="i3-cell" x1="${P(x, y0, z)[0].toFixed(1)}" y1="${P(x, y0, z)[1].toFixed(1)}" x2="${P(x, y1, z)[0].toFixed(1)}" y2="${P(x, y1, z)[1].toFixed(1)}"/>`; }
    for (let k = 1; k < 8; k++) { const y = y0 + (d * k) / 8; s += `<line class="i3-cell" x1="${P(x0, y, zl)[0].toFixed(1)}" y1="${P(x0, y, zl)[1].toFixed(1)}" x2="${P(x1, y, zh)[0].toFixed(1)}" y2="${P(x1, y, zh)[1].toFixed(1)}"/>`; }
    s += `<polygon class="i3-shine" ${q([P(x0, y0, zl), P(x1, y0, zh), P(x1, y1, zh), P(x0, y1, zl)])}/>`;
    s += `<polyline ${q([P(x0, y1, zl), P(x0, y0, zl), P(x1, y0, zh)])} style="fill:none;stroke:#b9c7d6;stroke-width:1"/>`;  // ขอบอะลูมิเนียม
    return s;
  }
  // หน้าต่างบนด้านหน้าซ้าย (ระนาบ y = yy)
  function winL(x0, yy, z0, n, gap, w, h) {
    let s = '';
    for (let i = 0; i < n; i++) { const x = x0 + i * gap; s += `<polygon class="i3-win" points="${pts([P(x, yy, z0), P(x + w, yy, z0), P(x + w, yy, z0 + h), P(x, yy, z0 + h)])}"/>`; }
    return s;
  }
  function winR(xx, y0, z0, n, gap, w, h) {
    let s = '';
    for (let i = 0; i < n; i++) { const y = y0 + i * gap; s += `<polygon class="i3-win r" points="${pts([P(xx, y, z0), P(xx, y + w, z0), P(xx, y + w, z0 + h), P(xx, y, z0 + h)])}"/>`; }
    return s;
  }
  function factorySvg() {
    const B = ['#2c5f8f', '#163a5f', '#1d4a74'], W = ['#d9e6f2', '#9fb6cc', '#bcd0e3'], T = ['#38c3b5', '#1d7f78', '#25a096'];
    const D = ['#e2454b', '#a3171f', '#c4222a'], A = ['#f2b33d', '#b77d12', '#d6981f'], G = ['#3fbf7f', '#1d7a4c', '#2a9c62'];
    let s = '';
    // พื้นโรงงาน + เส้นถนน
    s += box(-1, -1, -0.35, 15, 12, 0.35, ['var(--i3-g0)', 'var(--i3-g1)', 'var(--i3-g2)']);
    s += `<polygon class="i3-road" points="${pts([P(-1, 9.2, 0.01), P(14, 9.2, 0.01), P(14, 10.6, 0.01), P(-1, 10.6, 0.01)])}"/>`;
    for (let x = 0; x < 14; x += 1.6) s += `<polygon class="i3-lane" points="${pts([P(x, 9.85, 0.02), P(x + 0.8, 9.85, 0.02), P(x + 0.8, 9.95, 0.02), P(x, 9.95, 0.02)])}"/>`;
    const tree = (x, y) => { const [tx, ty] = P(x, y, 0.9);
      return box(x - 0.08, y - 0.08, 0, 0.16, 0.16, 0.6, ['#7a5a3a', '#4f3a25', '#644a30']) + `<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="11" fill="${G[0]}"/><circle cx="${(tx + 3).toFixed(1)}" cy="${(ty + 3).toFixed(1)}" r="7" fill="${G[2]}" opacity=".6"/>`; };
    s += tree(-0.5, 2.5);   // อยู่หลังอาคาร → วาดก่อน
    // ไซโล 2 ต้น (ด้านหลัง)
    s += box(9.6, 0.2, 0, 1.3, 1.3, 5.2, T) + box(11.3, 0.2, 0, 1.3, 1.3, 4.4, T);
    s += box(9.75, 0.35, 5.2, 1, 1, 0.25, ['#7de3d8', '#2a8f87', '#3bb0a6']) + box(11.45, 0.35, 4.4, 1, 1, 0.25, ['#7de3d8', '#2a8f87', '#3bb0a6']);
    // อาคารผลิตหลัก + หลังคาแผงโซลาร์เซลล์ 4 แถว
    s += box(0.5, 0.5, 0, 8, 5, 3, W);
    s += winL(1, 5.5, 1.1, 7, 1.05, 0.7, 1.1) + winR(8.5, 1, 1.1, 4, 1.1, 0.75, 1.1);
    s += box(0.5, 0.5, 3, 8, 5, 0.12, ['#eef3f8', '#a9b8c8', '#c6d3e0']);
    for (let i = 0; i < 4; i++) s += solar(0.85 + i * 1.95, 0.85, 1.6, 4.3, 3.12, 3.28, 3.82);
    // ป้ายชื่อบนอาคาร (สีแดง Alfredo)
    const [lx, ly] = P(1.0, 5.5, 2.45);
    s += `<g transform="matrix(${C30},${S30},0,1,${lx.toFixed(1)},${ly.toFixed(1)})"><rect width="${(6 * U).toFixed(0)}" height="15" rx="3" fill="#c8102e"/><text x="${(3 * U).toFixed(0)}" y="11.2" text-anchor="middle" class="i3-sign">ALFREDO ENTERPRISES</text></g>`;
    // ประตูรับส่งของ
    s += `<polygon fill="#0f2742" points="${pts([P(5.6, 5.5, 0), P(7.6, 5.5, 0), P(7.6, 5.5, 0.95), P(5.6, 5.5, 0.95)])}"/>`;
    // คลังสินค้า
    s += box(9.3, 3.2, 0, 3.6, 3.2, 2, D) + winL(9.7, 6.4, 0.8, 3, 1.1, 0.7, 0.6) + box(9.3, 3.2, 2, 3.6, 3.2, 0.25, ['#f06a6f', '#b3262d', '#d0383f']);
    s += `<polygon style="fill:#ffffff;opacity:.9" points="${pts([P(9.3, 6.4, 1.62), P(12.9, 6.4, 1.62), P(12.9, 6.4, 1.74), P(9.3, 6.4, 1.74)])}"/>`;   // แถบขาวบนอาคารแดง
    // สายพานลำเลียง + กล่องสินค้าเคลื่อนที่
    s += box(2.8, 6.6, 0.55, 8.6, 0.8, 0.18, ['#7d8da3', '#3c4859', '#55657a']);
    for (let x = 3; x < 11.2; x += 1.4) s += box(x, 6.55, 0, 0.12, 0.12, 0.55, ['#566477', '#2a3341', '#3b4757']);
    const [mx, my] = P(1, 0, 0), [ox, oy] = P(0, 0, 0);
    const dx = ((mx - ox) * 7.4).toFixed(1), dy = ((my - oy) * 7.4).toFixed(1);
    for (let i = 0; i < 4; i++) s += `<g class="i3-move" style="--dx:${dx}px;--dy:${dy}px;animation-delay:${-i * 1.6}s">${box(2.9, 6.75, 0.73, 0.55, 0.5, 0.45, A)}</g>`;
    // รถขนส่ง
    s += box(11.8, 8.1, 0, 2, 0.95, 1.05, ['#e8eef5', '#a9b6c4', '#c7d2de']) + box(13.8, 8.15, 0, 0.75, 0.85, 0.75, ['#4fb3ff', '#1f6fb2', '#3392dd']);
    // ต้นไม้ด้านหน้า (ต้นที่อยู่หลังอาคารวาดไว้ก่อนอาคารแล้ว)
    [[-0.4, 7.4], [0.6, 8.2], [13.3, 6.6], [13.3, 2.7]].forEach(([x, y]) => { s += tree(x, y); });
    // ไฟสัญญาณบนไซโล
    const [bx, by] = P(10.25, 0.85, 5.7);
    s += `<circle class="i3-beacon" cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="4"/>`;
    return `<svg class="i3" viewBox="-255 -70 570 360" role="img" aria-label="ภาพโรงงาน 3 มิติ">
      <defs><radialGradient id="i3glow" cx="50%" cy="60%" r="55%"><stop offset="0" class="i3-glow-stop"/><stop offset="1" stop-color="#2fb7ff" stop-opacity="0"/></radialGradient>
        <linearGradient id="i3sun" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".55"/><stop offset=".45" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#9fdcff" stop-opacity=".25"/></linearGradient></defs>
      <ellipse cx="30" cy="150" rx="280" ry="120" fill="url(#i3glow)"/>${s}</svg>`;
  }

  // ---------- กราฟแท่ง 3D: ผลิตจริงรายวัน (แท่ง) + แผน (เส้น) ----------
  function chartSvg(series, width) {
    const W = Math.max(300, Math.round(width)), H = 250, m = { l: 46, r: 12, t: 16, b: 34 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b, n = series.length;
    const max = Math.max(1, ...series.map((x) => Math.max(x[1], x[2]))) * 1.08;
    const y = (v) => m.t + ph - (v / max) * ph, band = pw / n, bw = Math.max(2, Math.min(28, band * 0.62)), dep = Math.min(6, bw * 0.35);
    let g = '';
    for (let i = 0; i <= 4; i++) { const v = (max / 1.08) * (i / 4), yy = y(v).toFixed(1); g += `<line x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}" class="c3-grid"/><text x="${m.l - 6}" y="${(+yy + 4).toFixed(1)}" text-anchor="end" class="c3-tick">${compact(v)}</text>`; }
    let bars = '', line = '', dots = '', lbl = '';
    const every = Math.ceil(n / Math.max(4, Math.floor(pw / 56)));
    series.forEach(([d, plan, prod], i) => {
      const cx = m.l + band * i + band / 2, x0 = cx - bw / 2, yt = y(prod), h = m.t + ph - yt;
      const ok = plan > 0 ? prod / plan : null, cls = ok == null ? '' : ok >= 0.95 ? ' ok' : ok >= 0.8 ? ' mid' : ' low';
      if (prod > 0) bars += `<g class="c3-bar${cls}"><rect x="${x0.toFixed(1)}" y="${yt.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" class="f"/>
        <polygon class="s" points="${pts([[x0 + bw, yt], [x0 + bw + dep, yt - dep], [x0 + bw + dep, yt + h - dep], [x0 + bw, yt + h]])}"/>
        <polygon class="t" points="${pts([[x0, yt], [x0 + dep, yt - dep], [x0 + bw + dep, yt - dep], [x0 + bw, yt]])}"/></g>`;
      if (plan > 0) { line += (line ? 'L' : 'M') + cx.toFixed(1) + ',' + y(plan).toFixed(1); if (n <= 45) dots += `<circle cx="${cx.toFixed(1)}" cy="${y(plan).toFixed(1)}" r="2.6" class="c3-dot"/>`; }
      // ป้ายวันที่: ทุก ๆ every วัน + วันสุดท้าย (ข้ามป้ายที่ชิดวันสุดท้ายเกินไป)
      if (i === n - 1 || (i % every === 0 && n - 1 - i >= every * 0.6)) lbl += `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" class="c3-tick">${dShort(d)}</text>`;
      bars += `<rect x="${(m.l + band * i).toFixed(1)}" y="${m.t}" width="${band.toFixed(1)}" height="${ph}" class="c3-hit"><title>${dLong(d)}\nผลิตจริง ${n0(prod)} ชิ้น\nแผน ${n0(plan)} ชิ้น${ok != null ? `\nทำได้ ${Math.round(ok * 100)}% ของแผน` : ''}</title></rect>`;
    });
    return `<svg class="c3" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="กราฟยอดผลิตจริงเทียบแผนรายวัน">
      ${g}<line x1="${m.l}" x2="${W - m.r}" y1="${m.t + ph}" y2="${m.t + ph}" class="c3-axis"/>${bars}
      ${line ? `<path d="${line}" class="c3-plan"/>` : ''}${dots}${lbl}</svg>`;
  }

  // ---------- อันดับ ----------
  function rankList(list, kind, best, linkable) {
    if (!list.length) return '<div class="r3-empty">ไม่มีข้อมูลในช่วงนี้</div>';
    const max = Math.max(1, ...list.map((x) => Math.max(x.prod, best ? 0 : x.plan)));
    return `<ol class="r3-list">${list.map((x, i) => {
      const a = pct(x.prod, x.plan);
      const href = linkable ? (kind === 'sku' ? `#/production?p=${encodeURIComponent(x.k)}` : `#/production?g=${encodeURIComponent(x.k)}`) : '';
      const tag = href ? 'a' : 'div';
      return `<li><${tag} class="r3-item" ${href ? `href="${href}"` : ''}>
        <span class="r3-no">${i + 1}</span>
        <span class="r3-main"><b>${esc(kind === 'sku' ? x.n || x.k : x.n)}</b><small>${kind === 'sku' ? `${esc(x.k)} · ${esc(x.g)}` : `${x.c} SKU`}</small>
          <span class="r3-bar"><i style="width:${((x.prod / max) * 100).toFixed(1)}%"></i>${!best && x.plan ? `<em style="left:${Math.min(100, (x.plan / max) * 100).toFixed(1)}%" title="แผน"></em>` : ''}</span></span>
        <span class="r3-val"><b>${n0(x.prod)}</b><small>ชิ้น</small>${a != null ? `<span class="r3-pct ${a >= 0.95 ? 'ok' : a >= 0.8 ? 'mid' : 'low'}">${Math.round(a * 100)}%</span>` : '<span class="r3-pct na">ไม่มีแผน</span>'}</span>
      </${tag}></li>`;
    }).join('')}</ol>`;
  }

  // ---------- ส่วนบนหน้าภาพรวม ----------
  const ui = { range: '30', kind: 'sku' };
  try { const s = JSON.parse(localStorage.getItem('mfn.d3') || '{}'); if (s.range) ui.range = s.range; if (s.kind) ui.kind = s.kind; } catch (e) { /* ใช้ค่าเริ่มต้น */ }
  const remember = () => { try { localStorage.setItem('mfn.d3', JSON.stringify(ui)); } catch (e) { /* ไม่บังคับ */ } };

  MFN.views.prodDash3d = async function () {
    const full = MFN.ui.can('production');
    let d = null, at = null;
    if (full && MFN.productionData) {
      try { const pd = await MFN.productionData(); d = pd ? summarize(pd) : null; } catch (e) { d = null; }
      if (d && api.saveProdPublic) api.saveProdPublic(d).catch(() => {});
    }
    if (!d && api.getProdPublic) {
      try { const r = await api.getProdPublic(); if (r && r.data && r.data.ranges) { d = r.data; at = r.updatedAt; } } catch (e) { d = null; }
    }
    const html = `<section class="d3-prod" id="d3Prod">
      <div class="d3-head"><div><div class="d3-eyebrow">PRODUCTION OVERVIEW</div><h1>ภาพรวมการผลิต</h1>
        <p id="d3Sub">${d ? `ยอดผลิตจริงถึง ${dLong(d.last)}${at ? ` · อัปเดต ${esc(MFN.ui.fmt(at))}` : ''}` : full ? 'ยังไม่มีข้อมูลแผนผลิต — อัปโหลดไฟล์ Rolling Plan ที่หน้าแผนผลิต vs ผลิตจริง' : 'ยังไม่มีข้อมูลสรุปการผลิต'}</p></div>
        ${d ? `<div class="d3-seg" role="group" aria-label="ช่วงเวลา">${RANGES.map(([k, t]) => `<button type="button" data-r="${k}" aria-pressed="${k === ui.range}">${t}</button>`).join('')}</div>` : ''}</div>
      <div class="d3-hero"><div class="d3-scene">${factorySvg()}</div><div class="d3-kpis" id="d3Kpis"></div></div>
      ${d ? `<div class="d3-grid">
        <div class="d3-card d3-chart"><div class="d3-ch"><h2>ยอดผลิตจริง vs แผน รายวัน</h2>
          <span class="d3-legend">ผลิตจริงเทียบแผน: <i class="ok"></i>≥95% <i class="mid"></i>80–95% <i class="low"></i>&lt;80% <i class="l"></i>แผน</span></div>
          <div id="d3Chart" class="d3-chart-box"></div>${full ? '<a class="d3-more" href="#/production">เปิดแผนผลิต vs ผลิตจริง →</a>' : ''}</div>
        <div class="d3-card d3-rank top"><div class="d3-ch"><h2>🏆 Top 5 ผลิตสูงสุด</h2>
          <div class="d3-seg sm" role="group" aria-label="จัดอันดับตาม">${[['sku', 'สินค้า'], ['grp', 'Product Group']].map(([k, t]) => `<button type="button" data-k="${k}" aria-pressed="${k === ui.kind}">${t}</button>`).join('')}</div></div>
          <div id="d3Top"></div></div>
        <div class="d3-card d3-rank low"><div class="d3-ch"><h2>⚠️ Top 5 ผลิตต่ำสุด</h2><small class="d3-note">เฉพาะที่มีแผนหรือมีการผลิตในช่วงนี้ · ขีดขาว = แผน</small></div>
          <div id="d3Low"></div></div>
      </div>` : ''}</section>`;
    const bind = () => {
      const root = document.getElementById('d3Prod'); if (!root) return;
      const $ = (id) => document.getElementById(id);
      const draw = () => {
        if (!d) { $('d3Kpis').innerHTML = ''; return; }
        const r = d.ranges[ui.range] || d.ranges['30'], L = d.lastDay, a = pct(r.prod, r.plan), la = pct(L.prod, L.plan);
        const delta = L.prevProd ? (L.prod - L.prevProd) / L.prevProd : null;
        const tile = (ic, label, val, sub, tone) => `<div class="d3-kpi ${tone || ''}"><span class="d3-ic">${ic}</span><div><div class="d3-kl">${label}</div><div class="d3-kv">${val}</div><div class="d3-ks">${sub}</div></div></div>`;
        $('d3Kpis').innerHTML = [
          tile('📦', `ยอดผลิตจริงรวม · ${RANGES.find((x) => x[0] === ui.range)[1]}`, n0(r.prod), `${a != null ? `<b class="${a >= 0.95 ? 'ok' : a >= 0.8 ? 'mid' : 'low'}">${Math.round(a * 100)}%</b> ของแผน ${n0(r.plan)}` : 'ไม่มีแผน'} · ${dShort(r.from)}–${dShort(r.to)}`, 'c1'),
          tile('📈', 'เฉลี่ยต่อวันที่ผลิต', n0(r.days ? r.prod / r.days : 0), `${r.days} วันที่มีการผลิต`, 'c2'),
          tile('🗓️', `วันล่าสุด ${dShort(L.d)}`, n0(L.prod), `${la != null ? `${Math.round(la * 100)}% ของแผน ${n0(L.plan)}` : 'ไม่มีแผน'}${delta != null ? ` · <b class="${delta >= 0 ? 'ok' : 'low'}">${delta >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(delta * 100))}%</b> จากวันก่อน` : ''}`, 'c3'),
          tile('🧾', 'จำนวน SKU ที่ผลิต', n0(r.skus), `จาก ${r.skuAll} SKU ที่มีแผน/ยอดในช่วงนี้`, 'c4')
        ].join('');
        const box = $('d3Chart');
        box.innerHTML = chartSvg(r.series, box.clientWidth || 600);
        if (full) box.onclick = () => { location.hash = '#/production'; };
        $('d3Top').innerHTML = rankList(r.top[ui.kind], ui.kind, true, full);
        $('d3Low').innerHTML = rankList(r.low[ui.kind], ui.kind, false, full);
        root.querySelectorAll('[data-r]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.r === ui.range));
        root.querySelectorAll('[data-k]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === ui.kind));
      };
      root.addEventListener('click', (e) => {
        const r = e.target.closest('[data-r]'), k = e.target.closest('[data-k]');
        if (r) { ui.range = r.dataset.r; remember(); draw(); }
        if (k) { ui.kind = k.dataset.k; remember(); draw(); }
      });
      draw();
      MFN.ui.onResize = () => { const box = document.getElementById('d3Chart'); if (box && d) box.innerHTML = chartSvg((d.ranges[ui.range] || d.ranges['30']).series, box.clientWidth || 600); };
    };
    return { html, bind };
  };
})();

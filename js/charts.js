// กราฟ SVG ที่เขียนเอง (ไม่ต้องใช้ library ภายนอก) แบบ 3 มิติ: Pareto, แท่งแนวนอน, วงแหวน (donut)
// + MFN.chart3d: ปลั๊กอิน Chart.js ให้กราฟแท่ง/วงกลม/เส้นของหน้าแผนผลิตและ Simulation เป็น 3 มิติเหมือนกัน
// สีทั้งหมดมาจาก CSS variables (--series-*) จึงรองรับ dark mode อัตโนมัติ
window.MFN = window.MFN || {};

MFN.charts = (function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (v) => v.toFixed(1) + '%';
  const PARETO_REF = 100; // เส้นประอ้างอิงของ Pareto (%)
  // ความกว้างที่มองเห็น: สระบน/ล่างและวรรณยุกต์ไทยไม่กินที่
  const COMBINING = /[ัิ-ฺ็-๎]/;
  const vlen = (s) => [...s].filter((c) => !COMBINING.test(c)).length;
  function clip(s, max) {
    if (vlen(s) <= max) return s;
    let out = '', n = 0;
    for (const c of s) {
      if (!COMBINING.test(c)) { if (n >= max - 1) break; n++; }
      out += c;
    }
    return out + '…';
  }

  // ---------- ชิ้นส่วน 3D ----------
  const P2 = (a) => a.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
  // แสงเงาบนหน้าแท่ง (ใส่ไว้ในทุก SVG — id ซ้ำกันได้เพราะเหมือนกันทุกอัน)
  const DEFS = `<defs><linearGradient id="c3dShineV" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".45" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#000" stop-opacity=".16"/></linearGradient>
    <linearGradient id="c3dShineH" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset=".5" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#000" stop-opacity=".16"/></linearGradient>
    <linearGradient id="c3dBlue" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4ff0ff"/><stop offset=".5" stop-color="#2aa8ff"/><stop offset="1" stop-color="#2f6bff"/></linearGradient>
    <linearGradient id="c3dBlueSide" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22b8e6"/><stop offset="1" stop-color="#1d48c9"/></linearGradient>
    <linearGradient id="c3dBlueTop" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#c9fdff"/><stop offset="1" stop-color="#86ecff"/></linearGradient>
    <linearGradient id="c3dBlueH" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2f6bff"/><stop offset=".55" stop-color="#2aa8ff"/><stop offset="1" stop-color="#4ff0ff"/></linearGradient>
    <linearGradient id="c3dBlueHTop" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8fb3ff"/><stop offset="1" stop-color="#c9fdff"/></linearGradient></defs>`;
  // แท่งตั้ง 3D: หน้า + ด้านข้างขวา + ด้านบน (ลึก dep px เฉียงขึ้นขวา) — สีด้านข้าง/บนปรับความสว่างด้วย CSS
  function bar3d(x, y, w, h, dep, cls) {
    if (h <= 0 || w <= 0) return '';
    return `<g class="c3d ${cls}"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" class="c-bar ${cls}"/>` +
      `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="url(#c3dShineV)" class="c3d-shine"/>` +
      `<polygon points="${P2([[x + w, y], [x + w + dep, y - dep], [x + w + dep, y + h - dep], [x + w, y + h]])}" class="c-bar ${cls} c3d-side"/>` +
      `<polygon points="${P2([[x, y], [x + dep, y - dep], [x + w + dep, y - dep], [x + w, y]])}" class="c-bar ${cls} c3d-top"/></g>`;
  }
  // แท่งนอน 3D: หน้า + ด้านบน + ปลายขวา
  function hbar3d(x, y, w, h, dep, cls) {
    if (h <= 0 || w <= 0) return '';
    return `<g class="c3d c3d-h ${cls}"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" class="c-bar ${cls}"/>` +
      `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="url(#c3dShineH)" class="c3d-shine"/>` +
      `<polygon points="${P2([[x, y], [x + dep, y - dep], [x + w + dep, y - dep], [x + w, y]])}" class="c-bar ${cls} c3d-top"/>` +
      `<polygon points="${P2([[x + w, y], [x + w + dep, y - dep], [x + w + dep, y + h - dep], [x + w, y + h]])}" class="c-bar ${cls} c3d-side"/></g>`;
  }

  // หน่วยของค่า: ค่าเริ่มต้นนับเป็น "ใบ" — หน้าเวลาเครื่องหยุดส่ง { val: (v) => '3.5 ชม.', what: 'เวลาหยุด' }
  const UNIT = { val: (v) => v + ' ใบ', what: 'จำนวน' };

  // ---------- Pareto ----------
  // rows: [{ label, count }] เรียงจากมากไปน้อยแล้ว — แกนเดียวเป็น % (แท่ง = สัดส่วน, เส้น = สัดส่วนสะสม)
  function pareto(rows, width, unit) {
    const u = unit || UNIT;
    const total = rows.reduce((a, r) => a + r.count, 0);
    let run = 0;
    const pts = rows.map((r) => { run += r.count; return Object.assign({}, r, { share: (r.count / total) * 100, cum: (run / total) * 100 }); });

    const W = Math.max(300, Math.round(width));
    const CH = 7.5; // ความกว้างโดยประมาณต่อ 1 ตัวอักษร (px) ที่ font 12px
    let band = (W - 44 - 12) / pts.length;
    const longest = Math.max(...pts.map((p) => vlen(p.label)));
    // ถ้าชื่อยาวเกินช่อง ให้เอียงชื่อ 35° แทนการตัดทิ้ง
    const tilt = longest * CH > band - 6;
    const maxChars = tilt ? 16 : longest;
    const tiltDrop = tilt ? Math.ceil(Math.min(longest, maxChars) * CH * Math.sin(Math.PI * 35 / 180)) + 8 : 0;
    // ชื่อที่เอียงยื่นไปทางซ้าย — เว้นขอบซ้ายให้ชื่อแท่งแรกไม่ล้นกรอบ
    const tiltReach = tilt ? Math.ceil(vlen(clip(pts[0].label, maxChars)) * CH * Math.cos(Math.PI * 35 / 180)) : 0;
    const left = Math.max(44, tiltReach - band / 2 + 6);
    band = (W - left - 12) / pts.length;
    const m = { t: 20, r: 12, b: tilt ? 34 + tiltDrop : 58, l: left };
    // ค่าใต้แท่งยาวเกินช่อง → ใช้แบบสั้น (เช่น "30.3" แทน "30.3 ชม.")
    const valOf = (v) => (u.short && vlen(u.val(v)) * 6.5 > band - 4 ? u.short(v) : u.val(v));
    const H = 262 + m.b;
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const y = (v) => m.t + ph - (v / 100) * ph;
    const bw = Math.min(56, band * 0.62);

    let grid = '', bars = '', labels = '', hits = '';
    [0, 20, 40, 60, 80, 100].forEach((v) => {
      if (v !== PARETO_REF) grid += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? 'c-axis' : 'c-grid'}"/>`;
      grid += `<text x="${m.l - 8}" y="${y(v) + 4}" class="c-tick" text-anchor="end">${v}%</text>`;
    });
    const ref = `<line x1="${m.l}" x2="${W - m.r}" y1="${y(PARETO_REF)}" y2="${y(PARETO_REF)}" class="c-ref"/>` +
      `<text x="${W - m.r}" y="${y(PARETO_REF) - 6}" class="c-ref-label" text-anchor="end">${PARETO_REF}%</text>`;

    pts.forEach((p, i) => {
      const x0 = m.l + band * i, cx = x0 + band / 2;
      bars += bar3d(cx - bw / 2, y(p.share), bw, (p.share / 100) * ph, Math.min(9, bw * 0.3), 's1');
      if (tilt) {
        labels += `<text x="${cx}" y="${H - m.b + 18}" class="c-tick" text-anchor="middle">${esc(valOf(p.count))}</text>` +
          `<text transform="translate(${cx + 4},${H - m.b + 32}) rotate(-35)" class="c-tick c-strong" text-anchor="end">${esc(clip(p.label, maxChars))}</text>`;
      } else {
        labels += `<text x="${cx}" y="${H - m.b + 18}" class="c-tick c-strong" text-anchor="middle">${esc(p.label)}</text>` +
          `<text x="${cx}" y="${H - m.b + 36}" class="c-tick" text-anchor="middle">${esc(valOf(p.count))}</text>`;
      }
      const tip = `${p.label}\n${u.what} ${u.val(p.count)} (${pct(p.share)})\nสะสม ${pct(p.cum)}`;
      hits += `<rect x="${x0}" y="${m.t}" width="${band}" height="${ph}" class="c-hit" tabindex="0" role="img" aria-label="${esc(tip.replace(/\n/g, ', '))}" data-tip="${esc(tip)}"/>`;
    });

    const line = 'M' + pts.map((p, i) => `${m.l + band * i + band / 2},${y(p.cum)}`).join('L');
    const dots = pts.map((p, i) => `<circle cx="${m.l + band * i + band / 2}" cy="${y(p.cum)}" r="4.5" class="c-dot s2"/>`).join('');

    return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="แผนภูมิ Pareto">
      ${DEFS}${grid}${ref}${bars}<path d="${line}" class="c-line s2"/>${dots}${labels}${hits}</svg>`;
  }

  // ---------- แท่งแนวนอน ----------
  // rows: [{ label, count, share }]
  function hbar(rows, width, unit) {
    const u = unit || { val: (v) => String(v), what: 'จำนวน', tipVal: (v) => v + ' ใบ' };
    const W = Math.max(300, Math.round(width));
    const rowH = 36, barH = 18;
    const longest = Math.max(...rows.map((r) => vlen(r.label)));
    const labelW = Math.min(Math.round(longest * 7.8) + 16, 240, Math.round(W * 0.42));
    const valueW = 104;
    const pw = W - labelW - valueW;
    const max = Math.max(1, ...rows.map((r) => r.count));
    const H = rows.length * rowH + 4;
    const maxChars = Math.floor((labelW - 16) / 7.8);

    const body = rows.map((r, i) => {
      const top = 2 + i * rowH, y0 = top + (rowH - barH) / 2;
      const w = (r.count / max) * pw;
      const tip = `${r.label}\n${u.what} ${(u.tipVal || u.val)(r.count)}${u.noShare ? '' : ` (${pct(r.share)})`}`;
      return `<text x="${labelW - 12}" y="${top + rowH / 2 + 4}" class="c-tick c-strong" text-anchor="end">${esc(clip(r.label, maxChars))}</text>
        ${hbar3d(labelW, y0, w, barH, 6, 's1')}
        <text x="${labelW + w + 14}" y="${top + rowH / 2 + 4}" class="c-val">${esc(u.val(r.count))}${u.noShare ? '' : ` <tspan class="c-tick">· ${pct(r.share)}</tspan>`}</text>
        <rect x="0" y="${top}" width="${W}" height="${rowH}" class="c-hit" tabindex="0" role="img" aria-label="${esc(tip.replace(/\n/g, ', '))}" data-tip="${esc(tip)}"/>`;
    }).join('');
    return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="แผนภูมิแท่ง">
      ${DEFS}<line x1="${labelW}" x2="${labelW}" y1="0" y2="${H}" class="c-axis"/>${body}</svg>`;
  }

  // ---------- วงกลม (donut) หน้าแผนภูมิ — วาดด้วยวงแหวน 3 มิติ + รายการสีด้านข้าง ----------
  // rows: [{ label, count, share, color }] (color = ชื่อ CSS variable เช่น '--series-1')
  function donut(rows, width) {
    const total = rows.reduce((a, r) => a + r.count, 0);
    const svg = donut3d(rows.map((row, i) => ({ key: String(i), label: row.label, value: row.count, color: `var(${row.color})`,
      tip: `${row.label}\nจำนวน ${row.count} ใบ (${pct(row.share)})` })), { width: Math.min(440, Math.max(300, width * 0.5)), maxR: 120, big: String(total), small: 'ใบแจ้งซ่อม' });
    const legend = rows.map((row) => `
      <li><span class="sw" style="background:var(${row.color})"></span><span class="lg-label">${esc(row.label)}</span>
      <span class="lg-num">${row.count}</span><span class="lg-pct">${pct(row.share)}</span></li>`).join('');
    return `<div class="donut-wrap">${svg}<ul class="legend">${legend}</ul></div>`;
  }

  // ---------- วงแหวน 3 มิติ (ใช้ทุกหน้าที่เป็นกราฟวงกลม) ----------
  // rows: [{ key, label, value, color, tip }] — color = สี CSS ใดก็ได้ (เช่น 'var(--series-1)' หรือ '#2fd3b5')
  // opts: { width, maxR, pick (key ที่เลือก — ดันชิ้นออก + ชิ้นอื่นจาง), big, small (ข้อความกลางวง), minLabel (% ต่ำสุดที่แสดงป้าย) }
  // วาดผนังด้านในฝั่งไกล → ผนังด้านนอกฝั่งใกล้ → หน้าบน · ตัวเลข % อยู่นอกวงพร้อมเส้นชี้ จัดไม่ให้ซ้อนกัน
  function donut3d(rows, opts) {
    opts = opts || {};
    const total = rows.reduce((a, r) => a + r.value, 0) || 1;
    const LP = 62;                                                        // ที่ว่างซ้าย/ขวาสำหรับป้าย %
    const R = Math.max(70, Math.min(opts.maxR || 120, ((opts.width || 320) - LP * 2) / 2));
    const T = 0.56, RI = R * 0.58, H = Math.round(Math.min(26, Math.max(12, R * 0.17)));
    const W = Math.round(R * 2 + LP * 2), cx = W / 2, cy = R * T + 24, HT = Math.round(cy + R * T + H + 26);
    const pt = (a, r, z, o) => [cx + r * Math.cos(a) + (o ? o[0] : 0), cy + r * T * Math.sin(a) + (z || 0) + (o ? o[1] : 0)];
    const f = (p) => p[0].toFixed(1) + ',' + p[1].toFixed(1);
    const arcTo = (a0, a1, r, z, o, sweep) => `A${r.toFixed(1)},${(r * T).toFixed(1)} 0 ${Math.abs(a1 - a0) > Math.PI ? 1 : 0} ${sweep} ${f(pt(a1, r, z, o))}`;
    // ผิวด้านบนของชิ้น (วงแหวนตั้งแต่ a0 ถึง a1)
    const top = (a0, a1, o) => `M${f(pt(a0, R, 0, o))}${arcTo(a0, a1, R, 0, o, 1)}L${f(pt(a1, RI, 0, o))}${arcTo(a1, a0, RI, 0, o, 0)}Z`;
    // ผนัง (รัศมี r) ช่วงมุม b0–b1 สูง H
    const wall = (b0, b1, r, o) => `M${f(pt(b0, r, 0, o))}${arcTo(b0, b1, r, 0, o, 1)}L${f(pt(b1, r, H, o))}${arcTo(b1, b0, r, H, o, 0)}Z`;
    const clip = (a0, a1, s, e) => { const b0 = Math.max(a0, s), b1 = Math.min(a1, e); return b1 - b0 > 1e-4 ? [b0, b1] : null; };
    let a = -Math.PI / 2;
    const S = rows.filter((r) => r.value > 0).map((r) => {
      const span = (r.value / total) * Math.PI * 2, a0 = a, a1 = a + span; a = a1;
      const m = (a0 + a1) / 2, on = !opts.pick || opts.pick === r.key, out = opts.pick === r.key ? 10 : 0;
      return Object.assign({}, r, { a0, a1, m, on, o: [Math.cos(m) * out, Math.sin(m) * out * T], share: (r.value / total) * 100 });
    });
    const attrs = (s, focus) => `style="fill:${s.color}" data-key="${esc(s.key)}" data-tip="${esc(s.tip || `${s.label}\n${pct(s.share)}`)}"${focus ? ` tabindex="0" role="img" aria-label="${esc((s.tip || s.label).replace(/\n/g, ', '))}"` : ''}`;
    const cls = (s, c) => `class="c3p-${c}${s.on ? '' : ' c3p-off'}"`;
    let inner = '', outer = '', tops = '';
    S.forEach((s) => {
      // ผนังด้านใน: เห็นเฉพาะครึ่งไกล (บนจอ) = มุม -90°…0° และ 180°…270°
      [[-Math.PI / 2, 0], [Math.PI, Math.PI * 1.5]].forEach(([p, q]) => { const c = clip(s.a0, s.a1, p, q); if (c) inner += `<path d="${wall(c[0], c[1], RI, s.o)}" ${cls(s, 'in')} ${attrs(s)}/>`; });
      // ผนังด้านนอก: เห็นเฉพาะครึ่งใกล้ = มุม 0°…180°
      const c = clip(s.a0, s.a1, 0, Math.PI); if (c) outer += `<path d="${wall(c[0], c[1], R, s.o)}" ${cls(s, 'wall')} ${attrs(s)}/>`;
      const d = s.a1 - s.a0 >= Math.PI * 2 - 1e-6 ? top(s.a0, s.a0 + Math.PI, s.o) + top(s.a0 + Math.PI, s.a1 - 1e-4, s.o) : top(s.a0, s.a1, s.o);
      tops += `<path d="${d}" ${cls(s, 'top')} ${attrs(s, true)}/>`;
    });
    // แสงสะท้อนบนผิวด้านบน (วงแหวนเต็ม)
    const shine = `<path d="M${f(pt(-Math.PI / 2, R))}${arcTo(-Math.PI / 2, Math.PI / 2, R, 0, null, 1)}${arcTo(Math.PI / 2, Math.PI * 1.5 - 1e-4, R, 0, null, 1)}Z M${f(pt(-Math.PI / 2, RI))}${arcTo(-Math.PI / 2, Math.PI / 2, RI, 0, null, 1)}${arcTo(Math.PI / 2, Math.PI * 1.5 - 1e-4, RI, 0, null, 1)}Z" fill="url(#c3pShine)" fill-rule="evenodd" class="c3p-shine"/>`;
    // ป้าย %: แยกซ้าย/ขวา เรียงตามแนวตั้ง แล้วดันให้ห่างกันอย่างน้อย 15px
    const minL = opts.minLabel == null ? 2 : opts.minLabel;
    const L = S.filter((s) => s.share >= minL).map((s) => {
      const front = Math.sin(s.m) > 0, z = front ? H * 0.55 : 0, p0 = pt(s.m, R, z, s.o), p1 = pt(s.m, R + 14, z, s.o);
      return { s, right: Math.cos(s.m) >= 0, p0, x1: p1[0], y: p1[1] };
    });
    [true, false].forEach((side) => {
      const g = L.filter((l) => l.right === side).sort((x, y) => x.y - y.y);
      for (let i = 1; i < g.length; i++) if (g[i].y - g[i - 1].y < 15) g[i].y = g[i - 1].y + 15;
      for (let i = g.length - 1; i >= 0; i--) { const max = i === g.length - 1 ? HT - 8 : g[i + 1].y - 15; if (g[i].y > max) g[i].y = max; }
    });
    const labels = L.map((l) => {
      const xe = l.right ? Math.max(l.x1, cx + R + 6) + 10 : Math.min(l.x1, cx - R - 6) - 10;
      return `<polyline points="${f(l.p0)} ${l.x1.toFixed(1)},${l.y.toFixed(1)} ${xe.toFixed(1)},${l.y.toFixed(1)}" class="c3p-lead${l.s.on ? '' : ' c3p-off'}"/>
        <circle cx="${l.p0[0].toFixed(1)}" cy="${l.p0[1].toFixed(1)}" r="2.2" class="c3p-dot"/>
        <text x="${(xe + (l.right ? 4 : -4)).toFixed(1)}" y="${(l.y + 4).toFixed(1)}" text-anchor="${l.right ? 'start' : 'end'}" class="c3p-pct${l.s.on ? '' : ' c3p-off'}">${l.s.share >= 10 ? Math.round(l.s.share) : l.s.share.toFixed(1)}%</text>`;
    }).join('');
    const center = opts.big != null ? `<text x="${cx}" y="${(cy - 1).toFixed(1)}" text-anchor="middle" class="c3p-big">${esc(opts.big)}</text>
      ${opts.small ? `<text x="${cx}" y="${(cy + 14).toFixed(1)}" text-anchor="middle" class="c3p-small">${esc(opts.small)}</text>` : ''}` : '';
    return `<svg class="chart c3p" width="${W}" height="${HT}" viewBox="0 0 ${W} ${HT}" role="group" aria-label="แผนภูมิวงกลม 3 มิติ">
      <defs><linearGradient id="c3pShine" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".38"/><stop offset=".5" stop-color="#fff" stop-opacity=".04"/><stop offset="1" stop-color="#000" stop-opacity=".1"/></linearGradient></defs>
      <ellipse cx="${cx}" cy="${(cy + H + 6).toFixed(1)}" rx="${(R * 1.02).toFixed(1)}" ry="${(R * T * 0.95).toFixed(1)}" class="c3d-floor"/>
      ${inner}${outer}${tops}${shine}${labels}${center}</svg>`;
  }

  // ---------- Tooltip (ใช้ร่วมกันทุกกราฟ, รองรับทั้งเมาส์และคีย์บอร์ด) ----------
  let tip;
  function ensureTip() {
    if (tip) return tip;
    tip = document.createElement('div');
    tip.className = 'c-tip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
    return tip;
  }
  function place(x, y) {
    const t = ensureTip();
    const w = t.offsetWidth, h = t.offsetHeight;
    let left = x + 14, top = y + 14;
    if (left + w > window.innerWidth - 8) left = x - w - 14;
    if (top + h > window.innerHeight - 8) top = y - h - 14;
    t.style.left = Math.max(8, left) + 'px';
    t.style.top = Math.max(8, top) + 'px';
  }
  function show(el) { const t = ensureTip(); t.textContent = el.getAttribute('data-tip'); t.classList.add('on'); }
  function hide() { if (tip) tip.classList.remove('on'); }
  document.addEventListener('mouseover', (e) => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) show(el); });
  document.addEventListener('mousemove', (e) => { if (tip && tip.classList.contains('on')) place(e.clientX, e.clientY); });
  document.addEventListener('mouseout', (e) => { if (e.target.closest && e.target.closest('[data-tip]')) hide(); });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (!el) return;
    show(el);
    const b = el.getBoundingClientRect();
    place(b.left + b.width / 2, b.top + b.height / 2);
  });
  document.addEventListener('focusout', hide);
  window.addEventListener('scroll', hide, true);

  return { pareto, hbar, donut, donut3d, pct, PARETO_REF, DEFS };
})();

// ---------- ปลั๊กอิน Chart.js แบบ 3 มิติ (หน้าแผนผลิต vs ผลิตจริง และ Simulation) ----------
// แท่ง: วาดด้านข้าง + ด้านบนเฉียง · วงกลม/โดนัท: ชั้นความหนาด้านล่าง · เส้น: เงาเรืองแสง
// เรียก MFN.chart3d.install() หลังโหลด Chart.js (ติดตั้งครั้งเดียว ใช้กับทุกกราฟ)
MFN.chart3d = (function () {
  // แปลงสี (#rrggbb / rgb() / rgba()) → ปรับความสว่าง k (-1 มืด … +1 สว่าง) คงความโปร่งใสเดิม
  function shade(col, k) {
    if (typeof col !== 'string') return col;
    let r, g, b, a = 1, m;
    if ((m = /^#([0-9a-f]{6})$/i.exec(col))) { const n = parseInt(m[1], 16); r = n >> 16; g = (n >> 8) & 255; b = n & 255; }
    else if ((m = /^rgba?\(([^)]+)\)$/i.exec(col))) { const p = m[1].split(',').map((x) => parseFloat(x)); [r, g, b] = p; if (p.length > 3) a = p[3]; }
    else return col;
    const f = (v) => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k);
    return `rgba(${f(r)},${f(g)},${f(b)},${a})`;
  }
  // แท่งโทนน้ำเงิน (สีหลักของระบบ) → เปลี่ยนเป็นฟ้าสดใสไล่สีแบบ 3 มิติ · สีอื่น (แดง/เขียว/เทา) คงความหมายเดิม
  function rgba(col) {
    let m;
    if ((m = /^#([0-9a-f]{6})$/i.exec(col))) { const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255, 1]; }
    if ((m = /^rgba?\(([^)]+)\)$/i.exec(col))) { const p = m[1].split(',').map((x) => parseFloat(x)); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    return null;
  }
  const isBlue = (c) => !!c && c[2] > c[0] + 50 && c[2] >= c[1];
  const isGreen = (c) => !!c && c[1] > c[0] + 40 && c[1] > c[2] + 20;
  const BRIGHT = { top: [79, 240, 255], mid: [42, 168, 255], bot: [47, 107, 255], side0: [34, 184, 230], side1: [29, 72, 201], cap: [201, 253, 255] };
  // เขียวอ่อน (กราฟผลิตจริงหน้าแผนผลิต): ไล่จากเขียวมิ้นต์สว่างด้านบน → เขียวสดด้านล่าง
  const MINT = { top: [200, 247, 214], mid: [134, 224, 163], bot: [76, 196, 122], side0: [92, 190, 128], side1: [47, 157, 92], cap: [227, 251, 233] };
  // เขียวมรกตนุ่ม (กราฟจำนวน SKU ต่อวัน) — เลือกด้วย dataset.palette3d = 'forest'
  const FOREST = { top: [86, 190, 142], mid: [46, 148, 102], bot: [30, 114, 78], side0: [36, 122, 84], side1: [20, 84, 58], cap: [168, 226, 198] };
  // ชมพูม่วง → แมเจนต้า (กราฟจำนวน SKU ต่อวัน): magenta = ผลิตถึงแผน · orchid = ต่ำกว่าแผน
  const MAGENTA = { top: [217, 92, 222], mid: [162, 28, 175], bot: [122, 20, 132], side0: [134, 25, 143], side1: [88, 16, 95], cap: [240, 171, 252] };
  const ORCHID = { top: [250, 222, 255], mid: [240, 171, 252], bot: [216, 132, 232], side0: [215, 127, 227], side1: [178, 92, 194], cap: [252, 236, 255] };
  const PALETTES = { forest: FOREST, mint: MINT, blue: BRIGHT, magenta: MAGENTA, orchid: ORCHID };
  const rc = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const poly = (ctx, pts, fill) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); };
  const plugin = {
    id: 'mfn3d',
    // วงกลม/โดนัท: วาดชั้นความหนา (เลื่อนลงทีละ 1px สีเข้มขึ้น) ก่อนวาดหน้าจริง
    beforeDatasetsDraw(chart) {
      const ctx = chart.ctx;
      chart.data.datasets.forEach((ds, i) => {
        const meta = chart.getDatasetMeta(i);
        if (meta.hidden || meta.type !== 'doughnut' && meta.type !== 'pie') return;
        const depth = 10;
        meta.data.forEach((el) => {
          const p = el.getProps(['x', 'y', 'startAngle', 'endAngle', 'innerRadius', 'outerRadius'], true);
          const off = el.options.offset || 0, mid = (p.startAngle + p.endAngle) / 2;
          const cx = p.x + Math.cos(mid) * off, cy = p.y + Math.sin(mid) * off;
          ctx.save();
          ctx.fillStyle = shade(el.options.backgroundColor, -0.4);
          for (let d = depth; d >= 1; d--) {
            ctx.beginPath();
            ctx.arc(cx, cy + d, p.outerRadius, p.startAngle, p.endAngle);
            ctx.arc(cx, cy + d, p.innerRadius, p.endAngle, p.startAngle, true);
            ctx.closePath(); ctx.fill();
          }
          ctx.restore();
        });
      });
    },
    // เส้น: ขอบเรืองสีขาวรอบเส้น ให้มองเห็นชัดแม้พาดผ่านแท่งสีสด
    beforeDatasetDraw(chart, args) {
      if (args.meta.type !== 'line') return;
      chart.ctx.save();
      chart.ctx.shadowColor = 'rgba(255,255,255,1)';
      chart.ctx.shadowBlur = 3; chart.ctx.shadowOffsetY = 0;
    },
    // วาดหน้า 3 มิติของแท่ง "ทันทีหลังวาดชุดแท่งนั้น" (ไม่ใช่หลังวาดทุกชุด) — เส้นแผนที่วาดทีหลังจึงอยู่ด้านบนเสมอ ไม่ถูกแท่งทับ
    afterDatasetDraw(chart, args) {
      if (args.meta.type === 'line') { chart.ctx.restore(); return; }
      if (args.meta.type === 'bar' && !args.meta.hidden) draw3dBars(chart, args.meta);
    }
  };
  // แท่ง: ด้านข้าง (เข้มกว่า) + ด้านบน (สว่างกว่า) เฉียงขึ้นขวา
  function draw3dBars(chart, meta) {
      const ctx = chart.ctx, area = chart.chartArea;
      ctx.save();
      ctx.beginPath(); ctx.rect(area.left, area.top - 12, area.right - area.left + 12, area.bottom - area.top + 12); ctx.clip();
      {
        const horiz = chart.options.indexAxis === 'y';
        // dataset.palette3d = ชื่อชุดสี (ทั้งชุด) หรือ array ชื่อชุดสีรายแท่ง
        const ds = chart.data.datasets[meta.index] || {};
        // แท่งซ้อน (stacked): วาดฝาด้านบนเฉพาะชิ้นบนสุดของกอง — ชิ้นล่างไม่มีฝา (ไม่ให้เกิดแถบสว่างคั่นกลางแท่ง)
        const others = chart.getSortedVisibleDatasetMetas().filter((mt) => mt !== meta && mt.type === 'bar' && mt.stack != null && mt.stack === meta.stack && meta.stack != null);
        const coversAbove = (i, p, horiz) => others.some((mt) => {
          const e = mt.data[i]; if (!e) return false;
          const q = e.getProps(['x', 'y', 'base'], true);
          if (horiz) return Math.abs(q.x - q.base) >= 1 && Math.max(q.x, q.base) > Math.max(p.x, p.base) + 0.5;
          return Math.abs(q.y - q.base) >= 1 && Math.min(q.y, q.base) < Math.min(p.y, p.base) - 0.5;
        });
        meta.data.forEach((el, i) => {
          const fixed = PALETTES[Array.isArray(ds.palette3d) ? ds.palette3d[i] : ds.palette3d] || null;
          const p = el.getProps(['x', 'y', 'base', 'width', 'height'], true), col = el.options.backgroundColor;
          if (typeof col !== 'string') return;
          const c = rgba(col), blue = !fixed && isBlue(c), green = !!fixed || isGreen(c), a = c ? c[3] : 1;
          if (!horiz) {
            const l = p.x - p.width / 2, r = p.x + p.width / 2, t = Math.min(p.y, p.base), b = Math.max(p.y, p.base);
            if (b - t < 1 || p.width < 1.5) return;
            // แท่งบาง (ช่วงหลายเดือน) ยังเห็นมิติ: ความลึกอย่างน้อย 2.5px
            const dep = Math.max(2.5, Math.min(8, p.width * 0.4));
            const cap = !others.length || !coversAbove(i, p, false);
            if (blue || green) {   // หน้าแท่งไล่สี (บนสว่าง → ล่างเข้ม) + ด้านข้างเข้ม + ด้านบนสว่าง
              const P = fixed || (blue ? BRIGHT : MINT);
              const g = ctx.createLinearGradient(0, t, 0, b);
              g.addColorStop(0, rc(P.top, a)); g.addColorStop(0.5, rc(P.mid, a)); g.addColorStop(1, rc(P.bot, a));
              ctx.fillStyle = g; ctx.fillRect(l, t, r - l, b - t);
              const gs = ctx.createLinearGradient(0, t, 0, b); gs.addColorStop(0, rc(P.side0, a)); gs.addColorStop(1, rc(P.side1, a));
              poly(ctx, [[r, t], [r + dep, t - dep], [r + dep, b - dep], [r, b]], gs);
              if (cap) poly(ctx, [[l, t], [l + dep, t - dep], [r + dep, t - dep], [r, t]], rc(P.cap, a));
            } else {
              poly(ctx, [[r, t], [r + dep, t - dep], [r + dep, b - dep], [r, b]], shade(col, -0.35));
              if (cap) poly(ctx, [[l, t], [l + dep, t - dep], [r + dep, t - dep], [r, t]], shade(col, 0.3));
            }
          } else {
            const t = p.y - p.height / 2, b = p.y + p.height / 2, l = Math.min(p.x, p.base), r = Math.max(p.x, p.base);
            if (r - l < 1 || p.height < 2) return;
            const dep = Math.min(7, p.height * 0.35);
            const end = !others.length || !coversAbove(i, p, true);   // แท่งนอนซ้อน: ด้านปลายเฉพาะชิ้นขวาสุด
            if (blue) {   // แท่งนอน: ไล่สีน้ำเงิน (ฐาน) → ฟ้าอมเขียว (ปลาย)
              const g = ctx.createLinearGradient(l, 0, r, 0);
              g.addColorStop(0, rc(BRIGHT.bot, a)); g.addColorStop(0.55, rc(BRIGHT.mid, a)); g.addColorStop(1, rc(BRIGHT.top, a));
              ctx.fillStyle = g; ctx.fillRect(l, t, r - l, b - t);
              poly(ctx, [[l, t], [l + dep, t - dep], [r + dep, t - dep], [r, t]], rc(BRIGHT.cap, a));
              if (end) poly(ctx, [[r, t], [r + dep, t - dep], [r + dep, b - dep], [r, b]], rc(BRIGHT.side1, a));
            } else {
              poly(ctx, [[l, t], [l + dep, t - dep], [r + dep, t - dep], [r, t]], shade(col, 0.3));
              if (end) poly(ctx, [[r, t], [r + dep, t - dep], [r + dep, b - dep], [r, b]], shade(col, -0.35));
            }
          }
        });
      }
      ctx.restore();
  }
  let done = false;
  function install() {
    if (done || !window.Chart) return;
    window.Chart.register(plugin);
    done = true;
  }
  // ความลึกด้านข้าง 3 มิติของแท่งนอน (ตรงกับที่ปลั๊กอินวาด) — ใช้เลื่อนตัวเลขท้ายแท่งไม่ให้ทับแท่ง
  const depthH = (bar) => Math.min(7, (bar.height || 0) * 0.35);
  // ตัวเลขบนกราฟ: ขอบสีพื้นหลังรอบตัวอักษร (อ่านออกแม้พาดเส้นตาราง/เส้นเป้าหมาย)
  function label(ctx, text, x, y, fill, halo) {
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineWidth = 3.5;
    ctx.strokeStyle = halo || getComputedStyle(document.body).getPropertyValue('--surface').trim() || '#ffffff';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill; ctx.fillText(text, x, y);
    ctx.restore();
  }
  return { install, shade, depthH, label };
})();
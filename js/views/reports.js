// หน้าแผนภูมิ: Pareto แยกตามแผนก + แผนภูมิแท่ง/วงกลม พร้อมจำนวนและเปอร์เซ็นต์
(function () {
  const S = MFN.Status;
  const st = MFN.state;
  const C = MFN.charts;
  const { esc, fmtDate, deptName, assetOf, assetOfReq, loadingHtml } = MFN.ui;

  const RANGES = [['30', '30 วันล่าสุด'], ['90', '90 วันล่าสุด'], ['365', '1 ปีล่าสุด'], ['all', 'ทั้งหมด']];
  const PIE_MAX = 5; // วงกลมแสดงได้สูงสุด 5 กลุ่ม + "อื่นๆ"
  const SLOTS = 6; // จำนวนสีกราฟที่กำหนดไว้ใน css (--series-1 ถึง --series-6)

  // มิติที่ใช้จัดกลุ่ม — keys() คือ "ลำดับมาตรฐาน" ใช้กำหนดสีให้คงที่ต่อหมวด
  const DIMS = {
    status: { th: 'กลุ่มสถานะ', keyOf: (r) => S.groupOf(r.status), keys: () => S.statusGroups.map((g) => g.key),
      label: (k) => (S.statusGroups.find((g) => g.key === k) || {}).th || k, fixedOrder: true },
    department: { th: 'แผนก', keyOf: (r) => r.department || '-', keys: () => st.departments.map((d) => d.code), label: deptName },
    type: { th: 'ประเภทงาน', keyOf: (r) => r.type, keys: () => Object.keys(S.requestTypes), label: (k) => S.requestTypes[k] || k },
    priority: { th: 'ความเร่งด่วน', keyOf: (r) => String(r.priority), keys: () => Object.keys(S.priorities),
      label: (k) => 'P' + k + ' ' + ((S.priorities[k] || {}).th || ''), fixedOrder: true },
    zone: { th: 'โซน', keyOf: (r) => assetOfReq(r).zone, keys: () => [...new Set(st.assets.map((a) => a.zone))], label: (k) => k },
    location: { th: 'ตำแหน่งที่ตั้ง', keyOf: (r) => assetOfReq(r).location, keys: () => [...new Set(st.assets.map((a) => a.location))], label: (k) => k },
    // เครื่อง "อื่นๆ" ใช้ชื่อที่ผู้แจ้งระบุเป็นกลุ่ม
    asset: { th: 'เครื่องจักร', keyOf: (r) => r.assetId || 'อื่นๆ: ' + (r.assetOtherName || '-'), keys: () => st.assets.map((a) => a.id),
      label: (k) => { if (k.startsWith('อื่นๆ: ')) return k; const a = assetOf(k); return a.code + ' ' + a.name; } }
  };
  const BAR_MAX = 12; // แผนภูมิแท่งแสดงไม่เกิน 12 แท่ง ที่เหลือรวมเป็น "อื่นๆ" (ตารางยังแสดงครบ)

  function group(reqs, dim) {
    const d = DIMS[dim];
    const counts = new Map();
    reqs.forEach((r) => { const k = d.keyOf(r); counts.set(k, (counts.get(k) || 0) + 1); });
    const canon = d.keys();
    const extra = [...counts.keys()].filter((k) => !canon.includes(k));
    const order = canon.concat(extra);
    const total = reqs.length;
    return order.filter((k) => counts.get(k)).map((k) => ({
      key: k, label: d.label(k), count: counts.get(k), share: (counts.get(k) / total) * 100, canonIndex: order.indexOf(k)
    }));
  }

  // สีตามหมวด (ไม่ใช่ตามอันดับ) เพื่อให้สีคงที่เมื่อเปลี่ยนช่วงเวลา
  function pieRows(rows) {
    const byCount = rows.slice().sort((a, b) => b.count - a.count);
    const keep = byCount.length > PIE_MAX + 1 ? byCount.slice(0, PIE_MAX) : byCount;
    const rest = byCount.slice(keep.length);
    const used = new Set();
    const kept = keep.sort((a, b) => a.canonIndex - b.canonIndex).map((r) => {
      let slot = r.canonIndex < SLOTS && !used.has(r.canonIndex) ? r.canonIndex : -1;
      if (slot < 0) for (let i = 0; i < SLOTS; i++) if (!used.has(i)) { slot = i; break; }
      used.add(slot);
      return Object.assign({}, r, { color: '--series-' + (slot + 1) });
    });
    if (rest.length) {
      const count = rest.reduce((a, r) => a + r.count, 0);
      const share = rest.reduce((a, r) => a + r.share, 0);
      kept.push({ key: '_other', label: `อื่นๆ (${rest.length} กลุ่ม)`, count, share, color: '--series-other' });
    }
    return kept;
  }

  // ---------- เลือกสีแผนภูมิ (จากชุดสี 6 สีใน css: --series-1 ถึง --series-6) ----------
  const COLOR_NAMES = ['น้ำเงินเข้ม', 'เขียวอมฟ้า', 'เขียวมิ้นต์อ่อน', 'เหลืองอ่อน', 'ชมพูเข้ม', 'ชมพูกุหลาบ'];
  const COLOR_KEY = 'mfn.chartColors2';   // รุ่น 2: ค่าเริ่มต้นสีแท่ง = ฟ้าสดใส 3D (BRIGHT)
  const BRIGHT = -1, BRIGHT_HEX = '#2AA8FF';
  const palette = () => {
    const cs = getComputedStyle(document.documentElement);
    return COLOR_NAMES.map((name, i) => ({ name, hex: cs.getPropertyValue('--series-' + (i + 1)).trim().toUpperCase() }));
  };
  // ความสว่างสัมพัทธ์ (WCAG) — ใช้บอกว่าสีไหนจางบนพื้นขาว
  function contrastWithWhite(hex) {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    return 1.05 / (L + 0.05);
  }
  const colors = (function () {
    const def = { bar: BRIGHT, line: 4 };
    try { return Object.assign(def, JSON.parse(localStorage.getItem(COLOR_KEY)) || {}); } catch (e) { return def; }
  })();
  function saveColors() { try { localStorage.setItem(COLOR_KEY, JSON.stringify(colors)); } catch (e) { /* ignore */ } }
  function colorOptions(cur, withBright) {
    return (withBright ? `<option value="${BRIGHT}" ${cur === BRIGHT ? 'selected' : ''} style="background:${BRIGHT_HEX};color:#fff">ฟ้าสดใส 3D (ไล่สี) — แนะนำ</option>` : '') + palette().map((p, i) => {
      const faint = contrastWithWhite(p.hex) < 2 ? ' — จางบนพื้นขาว' : '';
      const ink = contrastWithWhite(p.hex) >= 4.5 ? '#fff' : '#1b1f24';
      return `<option value="${i}" ${i === cur ? 'selected' : ''} style="background:${p.hex};color:${ink}">${i + 1}. ${esc(p.name)} ${p.hex}${faint}</option>`;
    }).join('');
  }
  // ตั้งสีบนหน้านี้เท่านั้น (กราฟ/คำอธิบายอ่านจาก --chart-bar และ --chart-line)
  function applyColors(root) {
    const p = palette();
    const bright = colors.bar === BRIGHT;
    const bar = bright ? BRIGHT_HEX : (p[colors.bar] || p[0]).hex, line = (p[colors.line] || p[4]).hex;
    root.classList.toggle('c3d-solid', !bright);   // เลือกสีเอง = แท่งสีทึบ · ฟ้าสดใส = ไล่สี
    root.style.setProperty('--chart-bar', bar);
    root.style.setProperty('--chart-line', line);
    const sb = document.getElementById('swBar'), sl = document.getElementById('swLine');
    if (sb) sb.style.background = bar;
    if (sl) sl.style.background = line;
  }

  function barRows(rows) {
    if (rows.length <= BAR_MAX) return rows;
    const top = rows.slice().sort((a, b) => b.count - a.count).slice(0, BAR_MAX - 1);
    const rest = rows.filter((r) => !top.includes(r));
    return top.concat([{ key: '_other', label: `อื่นๆ (${rest.length} รายการ)`,
      count: rest.reduce((a, r) => a + r.count, 0), share: rest.reduce((a, r) => a + r.share, 0) }]);
  }

  MFN.views.reports = async function (view, query) {
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const all = await MFN.api.listRequests();
    if (!live()) return;
    const f = {
      range: RANGES.some((r) => r[0] === query.get('range')) ? query.get('range') : '90',
      dim: DIMS[query.get('dim')] ? query.get('dim') : 'status',
      type: query.get('type') === 'pie' ? 'pie' : 'bar'
    };

    const opt = (pairs, cur) => pairs.map(([v, t]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(t)}</option>`).join('');
    view.innerHTML = `
      <div class="page-head"><div><h1>แผนภูมิภาพรวม</h1><p class="muted" id="rangeLine"></p></div></div>
      <div class="filters card report-filters">
        <label class="flt"><span>ช่วงเวลา</span><select id="fRange">${opt(RANGES, f.range)}</select></label>
        <label class="flt"><span>จัดกลุ่มตาม</span><select id="fDim">${opt(Object.entries(DIMS).map(([k, d]) => [k, d.th]), f.dim)}</select></label>
        <div class="flt"><span>รูปแบบแผนภูมิ</span>
          <div class="seg" role="group" aria-label="รูปแบบแผนภูมิ">
            <button type="button" data-type="bar" aria-pressed="${f.type === 'bar'}">แผนภูมิแท่ง</button>
            <button type="button" data-type="pie" aria-pressed="${f.type === 'pie'}">แผนภูมิวงกลม</button>
          </div></div>
        <label class="flt"><span>สีแท่ง</span>
          <span class="color-pick"><i class="sw" id="swBar"></i><select id="fBarColor">${colorOptions(colors.bar, true)}</select></span></label>
        <label class="flt"><span>สีเส้นสะสม (Pareto)</span>
          <span class="color-pick"><i class="sw" id="swLine"></i><select id="fLineColor">${colorOptions(colors.line)}</select></span></label>
      </div>
      <div id="rep"></div>`;

    const rep = document.getElementById('rep');
    applyColors(view);
    const onColor = (key, el) => el.addEventListener('change', () => {
      colors[key] = Number(el.value);
      saveColors();
      applyColors(view);
      if (colors.bar === colors.line) MFN.ui.toast('สีแท่งและสีเส้นสะสมเป็นสีเดียวกัน อาจแยกกันยาก', 'err');
    });
    onColor('bar', document.getElementById('fBarColor'));
    onColor('line', document.getElementById('fLineColor'));

    function draw() {
      const since = f.range === 'all' ? 0 : Date.now() - Number(f.range) * 864e5;
      const reqs = all.filter((r) => new Date(r.createdAt).getTime() >= since);
      const first = reqs.reduce((m, r) => (r.createdAt < m ? r.createdAt : m), new Date().toISOString());
      document.getElementById('rangeLine').textContent = reqs.length
        ? `ใบแจ้งซ่อมที่แจ้งระหว่าง ${fmtDate(f.range === 'all' ? first : new Date(since).toISOString())} – ${fmtDate(new Date().toISOString())} (ทุกสถานะ)`
        : '';

      if (!reqs.length) { rep.innerHTML = '<div class="card empty">ไม่มีใบแจ้งซ่อมในช่วงเวลานี้</div>'; return; }

      // ---- Pareto แผนก ----
      const depts = group(reqs, 'department').sort((a, b) => b.count - a.count || a.canonIndex - b.canonIndex);
      let run = 0, vital = 0;
      const pRows = depts.map((d) => {
        const before = run; run += d.share;
        if (before < 80) vital++;
        return Object.assign({}, d, { cum: run, vital: before < 80 });
      });
      const top = pRows[0];

      // ---- มิติที่เลือก ----
      const d = DIMS[f.dim];
      let rows = group(reqs, f.dim);
      if (!d.fixedOrder) rows.sort((a, b) => b.count - a.count || a.canonIndex - b.canonIndex);
      const chartRows = f.type === 'pie' ? pieRows(rows) : barRows(rows);

      rep.innerHTML = `
        <div class="kpis kpis-3">
          <div class="card kpi"><div class="label">ใบแจ้งซ่อมในช่วงนี้</div><div class="value">${reqs.length}</div></div>
          <div class="card kpi"><div class="label">แผนกที่แจ้งมากที่สุด</div><div class="value value-sm">${esc(top.label)}</div>
            <div class="kpi-sub">${top.count} ใบ · ${C.pct(top.share)}</div></div>
          <div class="card kpi"><div class="label">แผนกที่รวมกันเกิน 80% ของงาน</div><div class="value">${vital} <span class="value-of">จาก ${pRows.length} แผนก</span></div></div>
        </div>

        <section class="card" style="margin-bottom:16px" aria-labelledby="h-pareto">
          <div class="card-head wrap"><h2 id="h-pareto">Pareto: จำนวนใบแจ้งซ่อมแยกตามแผนก</h2>
            <ul class="legend-inline">
              <li><span class="sw s1"></span>สัดส่วนของแต่ละแผนก</li>
              <li><span class="sw-line"></span>สัดส่วนสะสม</li>
              <li><span class="sw-ref"></span>เส้น ${C.PARETO_REF}%</li>
            </ul></div>
          <div class="chart-box" id="paretoBox"></div>
          <details class="table-view"><summary>ดูตารางข้อมูล</summary>
            <table class="num-table"><thead><tr><th>อันดับ</th><th>แผนก</th><th class="n">จำนวน (ใบ)</th><th class="n">%</th><th class="n">% สะสม</th></tr></thead>
            <tbody>${pRows.map((r, i) => `<tr class="${r.vital ? 'vital' : ''}"><td>${i + 1}</td><td>${esc(r.label)}${r.vital ? ' <span class="badge plain tone-blue">กลุ่มหลัก</span>' : ''}</td>
              <td class="n">${r.count}</td><td class="n">${C.pct(r.share)}</td><td class="n">${C.pct(r.cum)}</td></tr>`).join('')}</tbody>
            <tfoot><tr><td></td><td>รวม</td><td class="n">${reqs.length}</td><td class="n">100.0%</td><td></td></tr></tfoot></table>
          </details>
        </section>

        <section class="card" aria-labelledby="h-dim">
          <div class="card-head"><h2 id="h-dim">จำนวนใบแจ้งซ่อมแยกตาม${esc(d.th)}</h2><span class="muted" style="font-size:13px">รวม ${reqs.length} ใบ</span></div>
          <div class="chart-box" id="dimBox"></div>
          <details class="table-view"><summary>ดูตารางข้อมูล</summary>
            <table class="num-table"><thead><tr><th>${esc(d.th)}</th><th class="n">จำนวน (ใบ)</th><th class="n">เปอร์เซ็นต์</th></tr></thead>
            <tbody>${rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="n">${r.count}</td><td class="n">${C.pct(r.share)}</td></tr>`).join('')}</tbody>
            <tfoot><tr><td>รวม</td><td class="n">${reqs.length}</td><td class="n">100.0%</td></tr></tfoot></table>
          </details>
        </section>`;

      const paint = () => {
        const pb = document.getElementById('paretoBox'), db = document.getElementById('dimBox');
        if (!pb || !db) return;
        pb.innerHTML = C.pareto(pRows, pb.clientWidth - 32);
        db.innerHTML = f.type === 'pie' ? C.donut(chartRows, db.clientWidth - 32) : C.hbar(chartRows, db.clientWidth - 32);
      };
      paint();
      MFN.ui.onResize = paint;
    }

    const syncHash = () => history.replaceState(null, '', `#/reports?range=${f.range}&dim=${f.dim}&type=${f.type}`);
    document.getElementById('fRange').onchange = (e) => { f.range = e.target.value; syncHash(); draw(); };
    document.getElementById('fDim').onchange = (e) => { f.dim = e.target.value; syncHash(); draw(); };
    view.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => {
      f.type = b.dataset.type;
      view.querySelectorAll('[data-type]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      syncHash(); draw();
    }));
    draw();
  };
})();

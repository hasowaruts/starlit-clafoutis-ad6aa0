// หน้ารายงานเวลาเครื่องจักรหยุด (Breakdown / Downtime): KPI, เวลาหายไปกับช่วงไหน, Pareto ชั่วโมงหยุด, รายการทุกครั้ง
(function () {
  const S = MFN.Status;
  const st = MFN.state;
  const C = MFN.charts;
  const DT = MFN.downtime;
  const { esc, fmt, fmtDate, deptName, assetOfReq, typeLabel, visible, statusBadge } = MFN.ui;

  const RANGES = [['30', '30 วันล่าสุด'], ['90', '90 วันล่าสุด'], ['365', '1 ปีล่าสุด'], ['all', 'ทั้งหมด']];
  const DIMS = {
    asset: { th: 'เครื่องจักร', keyOf: (r) => r.assetId || 'อื่นๆ: ' + (r.assetOtherName || '-'),
      label: (r) => { const a = assetOfReq(r); return a.other ? 'อื่นๆ: ' + a.name : a.code + ' ' + a.name; } },
    location: { th: 'ตำแหน่งที่ตั้ง', keyOf: (r) => assetOfReq(r).location, label: (r) => assetOfReq(r).location },
    zone: { th: 'โซน', keyOf: (r) => assetOfReq(r).zone, label: (r) => assetOfReq(r).zone },
    department: { th: 'แผนกที่แจ้ง', keyOf: (r) => r.department, label: (r) => deptName(r.department) },
    type: { th: 'ประเภทงาน', keyOf: (r) => r.type, label: (r) => typeLabel(r) }
  };
  const PARETO_MAX = 10; // Pareto แสดงไม่เกิน 10 แท่ง ที่เหลือรวมเป็น "อื่นๆ"
  const h1 = (t) => Math.round(DT.hours(t) * 10) / 10;
  const HOURS = { val: (v) => v.toFixed(1) + ' ชม.', short: (v) => v.toFixed(1), what: 'เวลาหยุด' };

  MFN.views.downtime = async function (view, query) {
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const all = visible(await MFN.api.listRequests()).filter((r) => r.machineDown && r.downAt);
    if (!live()) return;
    const f = {
      range: RANGES.some((x) => x[0] === query.get('range')) ? query.get('range') : '30',
      dim: DIMS[query.get('dim')] ? query.get('dim') : 'asset'
    };
    const opt = (pairs, cur) => pairs.map(([v, t]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(t)}</option>`).join('');

    view.innerHTML = `
      <div class="page-head"><div><h1>เวลาเครื่องจักรหยุด (Breakdown)</h1><p class="muted" id="dtLine"></p></div>
        <button type="button" class="btn" id="csv">⬇ ดาวน์โหลด CSV (Excel)</button></div>
      <div class="filters card report-filters">
        <label class="flt"><span>ช่วงเวลา (นับจากวันที่เครื่องหยุด)</span><select id="fRange">${opt(RANGES, f.range)}</select></label>
        <label class="flt"><span>จัดกลุ่มตาม</span><select id="fDim">${opt(Object.entries(DIMS).map(([k, d]) => [k, d.th]), f.dim)}</select></label>
      </div>
      <div id="dtRep"></div>`;
    const rep = document.getElementById('dtRep');
    let events = [];

    function draw() {
      const now = Date.now();
      const since = f.range === 'all' ? 0 : now - Number(f.range) * 864e5;
      events = all.filter((r) => new Date(r.downAt).getTime() >= since)
        .map((r) => ({ r, c: DT.compute(r, now) }))
        .sort((a, b) => b.c.start - a.c.start);
      document.getElementById('dtLine').textContent = events.length
        ? `${events.length} ครั้ง · เครื่องหยุดระหว่าง ${fmtDate(new Date(f.range === 'all' ? Math.min(...events.map((e) => e.c.start)) : since).toISOString())} – ${fmtDate(new Date(now).toISOString())}`
        : '';
      if (!events.length) { rep.innerHTML = '<div class="card empty">ไม่มีเครื่องจักรหยุดในช่วงเวลานี้ 🎉</div>'; return; }

      // ---- KPI ----
      const total = events.reduce((a, e) => a + e.c.total, 0);
      const finished = events.filter((e) => !e.c.running);
      const mttr = finished.length ? finished.reduce((a, e) => a + e.c.total, 0) / finished.length : null;
      const resp = events.filter((e) => e.c.response != null);
      const avgResp = resp.length ? resp.reduce((a, e) => a + e.c.response, 0) / resp.length : null;
      const running = events.filter((e) => e.c.running).length;

      // ---- เวลาหายไปกับช่วงไหน (รวมทุกครั้ง) ----
      const sumBy = { report: 0, wait: 0, repair: 0, parts: 0, after: 0 };
      events.forEach((e) => DT.ORDER.forEach((k) => { sumBy[k] += e.c.by[k]; }));
      const sumC = { total, by: sumBy, segs: DT.ORDER.filter((k) => sumBy[k] > 0).map((k) => ({ kind: k, from: 0, to: sumBy[k] })) };

      // ---- กลุ่ม ----
      const d = DIMS[f.dim];
      const groups = new Map();
      events.forEach(({ r, c }) => {
        const k = d.keyOf(r);
        const g = groups.get(k) || { label: d.label(r), n: 0, ms: 0, done: 0, doneMs: 0, repair: 0, wait: 0, parts: 0 };
        g.n++; g.ms += c.total; g.repair += c.by.repair; g.wait += c.by.report + c.by.wait; g.parts += c.by.parts;
        if (!c.running) { g.done++; g.doneMs += c.total; }
        groups.set(k, g);
      });
      const rows = [...groups.values()].sort((a, b) => b.ms - a.ms);
      const top = rows.slice(0, PARETO_MAX).map((g) => ({ label: g.label, count: h1(g.ms) }));
      if (rows.length > PARETO_MAX) {
        top.push({ label: `อื่นๆ (${rows.length - PARETO_MAX})`, count: h1(rows.slice(PARETO_MAX).reduce((a, g) => a + g.ms, 0)) });
      }
      let run = 0;

      rep.innerHTML = `
        <div class="kpis kpis-5">
          <div class="card kpi"><div class="label">จำนวนครั้งที่เครื่องหยุด</div><div class="value">${events.length}</div>
            <div class="kpi-sub">${new Set(events.map((e) => DIMS.asset.keyOf(e.r))).size} เครื่อง</div></div>
          <div class="card kpi"><div class="label">เวลาหยุดรวม</div><div class="value">${h1(total).toFixed(1)} <span class="value-of">ชม.</span></div>
            <div class="kpi-sub">${DT.dur(total)}</div></div>
          <div class="card kpi"><div class="label">เฉลี่ยต่อครั้ง (MTTR)</div><div class="value value-sm">${DT.dur(mttr)}</div>
            <div class="kpi-sub">จาก ${finished.length} ครั้งที่เครื่องกลับมาเดินแล้ว</div></div>
          <div class="card kpi"><div class="label">รอช่างเริ่มซ่อม (เฉลี่ย)</div><div class="value value-sm">${DT.dur(avgResp)}</div>
            <div class="kpi-sub">นับจากแจ้งซ่อม ถึงกด "เริ่มซ่อม"</div></div>
          <a class="card kpi" href="#/requests?down=1"><div class="label">หยุดอยู่ตอนนี้</div><div class="value ${running ? 'alert' : ''}">${running}</div>
            <div class="kpi-sub">ดูรายการ →</div></a>
        </div>

        <section class="card" style="margin-bottom:16px">
          <div class="card-head"><h2>เวลาเครื่องหยุดหายไปกับช่วงไหน</h2><span class="muted" style="font-size:13px">รวม ${events.length} ครั้ง</span></div>
          <div class="card-pad">${DT.barHtml(sumC)}${DT.breakdownHtml(sumC)}
            <div class="row-sub">ช่วง "รอช่าง" และ "รออะไหล่" ที่ยาว = ลดได้ด้วยการจัดคนและสต็อกอะไหล่ ส่วน "ช่างกำลังซ่อม" = เวลาซ่อมจริง</div></div>
        </section>

        <section class="card" style="margin-bottom:16px">
          <div class="card-head wrap"><h2>Pareto: ชั่วโมงเครื่องหยุดแยกตาม${esc(d.th)}</h2>
            <ul class="legend-inline"><li><span class="sw s1"></span>สัดส่วนชั่วโมงหยุด</li><li><span class="sw-line"></span>สัดส่วนสะสม</li></ul></div>
          <div class="chart-box" id="dtPareto"></div>
          <div style="overflow-x:auto"><table class="num-table wide">
            <thead><tr><th>${esc(d.th)}</th><th class="n">ครั้ง</th><th class="n">หยุดรวม (ชม.)</th><th class="n">%</th><th class="n">% สะสม</th>
              <th class="n">เฉลี่ย/ครั้ง</th><th class="n">รอช่าง</th><th class="n">ซ่อม</th><th class="n">รออะไหล่</th></tr></thead>
            <tbody>${rows.map((g) => { run += g.ms; return `<tr><td>${esc(g.label)}</td><td class="n">${g.n}</td>
              <td class="n">${h1(g.ms).toFixed(1)}</td><td class="n">${C.pct((g.ms / total) * 100)}</td><td class="n">${C.pct((run / total) * 100)}</td>
              <td class="n">${g.done ? DT.dur(g.doneMs / g.done) : '—'}</td><td class="n">${DT.dur(g.wait)}</td>
              <td class="n">${DT.dur(g.repair)}</td><td class="n">${g.parts ? DT.dur(g.parts) : '—'}</td></tr>`; }).join('')}</tbody>
            <tfoot><tr><td>รวม</td><td class="n">${events.length}</td><td class="n">${h1(total).toFixed(1)}</td><td class="n">100.0%</td><td></td>
              <td class="n">${DT.dur(mttr)}</td><td class="n">${DT.dur(sumBy.report + sumBy.wait)}</td><td class="n">${DT.dur(sumBy.repair)}</td><td class="n">${DT.dur(sumBy.parts)}</td></tr></tfoot>
          </table></div>
        </section>

        <section class="card">
          <div class="card-head"><h2>รายการเครื่องหยุดทุกครั้ง</h2><span class="muted" style="font-size:13px">ใหม่สุดอยู่บน · กดเพื่อดูใบแจ้งซ่อม</span></div>
          <div style="overflow-x:auto"><table>
            <thead><tr><th>เครื่องจักร / เลขที่</th><th>หยุดเมื่อ</th><th>เวลาหยุด</th><th class="hide-sm">รอช่าง</th><th class="hide-sm">ซ่อม</th><th class="hide-sm">รออะไหล่</th><th>สถานะ</th></tr></thead>
            <tbody>${events.map(({ r, c }) => `
              <tr data-id="${esc(r.id)}">
                <td><div class="row-title">${esc(assetOfReq(r).name)}</div><div class="row-sub"><span class="mono">${esc(r.number)}</span> · ${esc(r.title)}</div></td>
                <td class="row-sub">${fmt(r.downAt)}</td>
                <td>${c.running ? `<span class="down-tag live">⛔ <span data-live-since="${c.start}" data-live="dur">${DT.dur(c.total)}</span></span>` : `<b>${DT.dur(c.total)}</b>`}</td>
                <td class="hide-sm">${DT.dur(c.by.report + c.by.wait)}</td><td class="hide-sm">${DT.dur(c.by.repair)}</td>
                <td class="hide-sm">${c.by.parts ? DT.dur(c.by.parts) : '—'}</td>
                <td>${statusBadge(r.status)}</td></tr>`).join('')}</tbody></table></div>
        </section>`;

      rep.querySelectorAll('tr[data-id]').forEach((tr) =>
        tr.addEventListener('click', () => { location.hash = '#/requests/' + tr.dataset.id; }));
      const paint = () => {
        const pb = document.getElementById('dtPareto');
        if (!pb) return;
        pb.innerHTML = top.some((x) => x.count > 0) ? C.pareto(top, pb.clientWidth - 32, HOURS)
          : '<div class="empty">เวลาหยุดรวมน้อยกว่า 0.1 ชม. — ยังไม่มีข้อมูลพอสำหรับแผนภูมิ</div>';
      };
      paint();
      MFN.ui.onResize = paint;
    }

    // CSV เปิดใน Excel ได้ (ใส่ BOM ให้ภาษาไทยไม่เพี้ยน) — เวลาเป็นชั่วโมงทศนิยม
    document.getElementById('csv').onclick = () => {
      if (!events.length) return MFN.ui.toast('ไม่มีข้อมูลในช่วงเวลานี้', 'err');
      const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const t = (iso) => (iso ? new Date(iso).toLocaleString('th-TH') : '');
      const head = ['เลขที่', 'เรื่อง', 'รหัสเครื่อง', 'เครื่องจักร', 'ตำแหน่ง', 'โซน', 'แผนก', 'ประเภทงาน', 'สถานะ',
        'เครื่องหยุดเมื่อ', 'แจ้งซ่อมเมื่อ', 'เครื่องกลับมาเดินเมื่อ', 'หยุดรวม (ชม.)', 'ก่อนแจ้ง (ชม.)', 'รอช่าง (ชม.)', 'ซ่อม (ชม.)', 'รออะไหล่ (ชม.)', 'หลังซ่อมเสร็จ (ชม.)'];
      const hh = (v) => DT.hours(v).toFixed(2);
      const lines = events.map(({ r, c }) => {
        const a = assetOfReq(r);
        return [r.number, r.title, a.other ? '' : a.code, a.name, a.location, a.zone, deptName(r.department), typeLabel(r), S.defs[r.status].th,
          t(r.downAt), t(r.createdAt), c.running ? 'ยังหยุดอยู่' : t(r.upAt), hh(c.total),
          hh(c.by.report), hh(c.by.wait), hh(c.by.repair), hh(c.by.parts), hh(c.by.after)].map(q).join(',');
      });
      const blob = new Blob(['﻿' + [head.map(q).join(',')].concat(lines).join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `downtime-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };

    const syncHash = () => history.replaceState(null, '', `#/downtime?range=${f.range}&dim=${f.dim}`);
    document.getElementById('fRange').onchange = (e) => { f.range = e.target.value; syncHash(); draw(); };
    document.getElementById('fDim').onchange = (e) => { f.dim = e.target.value; syncHash(); draw(); };
    draw();
  };
})();

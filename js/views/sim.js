// หน้า Simulation ไลน์ผลิต (#/sim): ค่า Standard (จากไฟล์ Simulation Cycle Time.xlsm แท็บ No.1–No.5) เทียบค่า Simulation ที่กรอกเอง
// กราฟเปรียบเทียบ Cycle Time · กำลังผลิตรายขั้นตอน (คอขวด) · Output เมื่อแก้คอขวดทีละขั้น · คำแนะนำ · คน/เครื่องที่ต้องใช้ตามเป้า · บันทึก Scenario
(function () {
  const V = (MFN.views = MFN.views || {});
  const api = MFN.api;
  const { esc, toast } = MFN.ui;
  const SIM = MFN.SIM;
  const { fx, fmt0, num } = SIM;
  const CHART_JS = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js';
  let chartLib = null;
  const loadChart = () => chartLib || (chartLib = new Promise((res, rej) => {
    if (window.Chart) return res();
    const s = document.createElement('script'); s.src = CHART_JS; s.onload = res; s.onerror = () => { chartLib = null; rej(new Error('โหลดไลบรารีกราฟไม่สำเร็จ')); };
    document.head.appendChild(s);
  }).then(() => MFN.chart3d.install()));   // กราฟแท่ง/เส้นแบบ 3 มิติ
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  let LINES = null;                        // ค่า Standard ทุกสายการผลิต
  const state = {};                        // ต่อสายการผลิต: { ovs, setOv, scenario, dirty, planTarget }
  const charts = {};
  const KIND = { man: 'คน', mc: 'เครื่อง', wait: 'รอ/พัก' };

  const lineState = (key) => state[key] || (state[key] = { ovs: {}, setOv: {}, scenario: null, dirty: false, planTarget: '' });

  V.sim = async function (view, query) {
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    try { if (!LINES) LINES = (await api.listSimStandards()).map((l) => Object.assign({ key: l.key, name: l.name }, l.data)); }
    catch (e) { if (!live()) return; view.innerHTML = `<div class="card empty">โหลดข้อมูล Standard ไม่สำเร็จ: ${esc(e.message)}</div>`; return; }
    if (!live()) return;
    if (!LINES.length) { view.innerHTML = '<div class="card empty">ยังไม่มีข้อมูล Standard ของสายการผลิต</div>'; return; }
    const key = LINES.some((l) => l.key === query.get('line')) ? query.get('line') : LINES[0].key;
    const line = LINES.find((l) => l.key === key);
    const ls = lineState(key);
    let scenarios = [];
    try { scenarios = await api.listSimScenarios(key); } catch (e) { scenarios = []; }
    if (!live()) return;
    try { await loadChart(); } catch (e) { /* ไม่มีกราฟ แต่ตารางยังใช้ได้ */ }
    if (!live()) return;

    view.innerHTML = `<div class="sim">
      <div class="page-head"><div><h1>Simulation ไลน์ผลิต</h1>
        <p class="muted">เปรียบเทียบค่า Standard (จากการจับเวลา) กับค่า Simulation ที่กรอกเอง · Cycle Time = วินาที/ชิ้น ของทั้งสถานี (หารจำนวนคนแล้ว)</p></div>
        <div class="actions"><button type="button" class="btn" id="smXls">⬇ Export Excel</button></div></div>
      <div class="sim-lines seg" role="tablist">${LINES.map((l, i) => `<button type="button" data-line="${esc(l.key)}" aria-pressed="${l.key === key}">No.${i + 1} ${esc(l.name)}</button>`).join('')}</div>
      <div class="card sim-scen">
        <label class="sf"><span>Scenario</span><select id="smScen"><option value="">— ค่า Standard / ยังไม่บันทึก —</option>
          ${scenarios.map((s) => `<option value="${esc(s.id)}" ${ls.scenario && ls.scenario.id === s.id ? 'selected' : ''}>${esc(s.name)} · ${esc(s.by || '')} · ${new Date(s.updatedAt).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}</option>`).join('')}</select></label>
        <div class="sim-scen-btns">
          <button type="button" class="btn sm primary" id="smSave">💾 บันทึก</button>
          <button type="button" class="btn sm" id="smSaveAs">บันทึกเป็นชุดใหม่</button>
          <button type="button" class="btn sm" id="smReset">↺ กลับเป็นค่า Standard</button>
          <button type="button" class="btn sm danger" id="smDel" ${ls.scenario ? '' : 'hidden'}>ลบ Scenario</button>
          <span class="row-sub" id="smDirty"></span></div>
      </div>

      <div class="card card-pad sim-set">
        <h2>ตั้งค่าไลน์ <span class="muted">${esc(line.product || '')} · ${esc(line.sheet || '')}</span></h2>
        <div class="sim-set-grid">
          ${[['hours', 'ชั่วโมงทำงาน/วัน', line.hours, 0.5], ['breakMin', 'เวลาพัก/วัน (นาที)', line.breakMin || 0, 5], ['eff', '% ประสิทธิภาพ', line.eff || 85, 1], ['target', 'เป้าหมาย (ชิ้น/วัน)', line.target, 100]].map(([k, l, d, step]) => `
            <label class="sf"><span>${l}</span><input type="number" inputmode="decimal" min="0" step="${step}" data-set="${k}" value="${esc(ls.setOv[k] != null ? ls.setOv[k] : '')}" placeholder="${esc(d)}">
              <small class="muted">Standard ${esc(fmt0(d) === '–' ? d : (k === 'hours' ? d : fmt0(d)))}</small></label>`).join('')}
        </div>
        <div class="row-sub">เว้นว่าง = ใช้ค่า Standard · Takt Time = เวลาทำงาน ÷ เป้าหมาย (สูตรเดียวกับไฟล์: ${esc(line.hours)} ชม. × 3,600 ÷ ${fmt0(line.target)} = ${fx((line.hours * 3600) / line.target)} วิ/ชิ้น)</div>
      </div>

      <section class="kpis sim-kpis" id="smKpi"></section>

      <div class="card">
        <div class="card-head"><h2>ขั้นตอนการผลิต: Standard vs Simulation</h2><span class="row-sub">Standard = ค่าตามไฟล์ ${esc(line.sheet || '')} (Process · Time · Man · TaktTime) · ช่องสีเหลือง = กรอกค่า Simulation (เว้นว่าง = ใช้ Standard)</span></div>
        <div class="sim-table-wrap"><table class="sim-table num-table">
          <thead><tr><th>#</th><th>Process</th><th class="sim-std-h">Time</th><th class="sim-std-h">Man</th><th class="sim-std-h">TaktTime</th>
            <th class="sim-in-h">Simulation (กรอกค่า)</th><th>CT ที่ได้ (วิ)</th><th>กำลังผลิต<br>(ชิ้น/วัน)</th><th>สถานะ</th></tr></thead>
          <tbody>${line.steps.map((st, i) => rowHtml(st, i, ls.ovs[i] || {})).join('')}</tbody></table></div>
      </div>

      <div class="sim-charts">
        <div class="card card-pad"><h2>1. เปรียบเทียบ Cycle Time ก่อน (Standard) – หลัง (Simulation)</h2>
          <div class="row-sub">แท่งเทา = Standard · แท่งน้ำเงิน = Simulation (สีแดง = เกินเป้า) · เส้นประแดง = CT เป้าหมาย (Takt × % ประสิทธิภาพ) · ตัวเลขท้ายแท่ง = วินาที/ชิ้น</div>
          <div class="sim-chart tall" id="smC1box"><canvas id="smC1"></canvas></div></div>
        <div class="card card-pad"><h2>2. กำลังผลิตรายขั้นตอน (Simulation) — หาคอขวด</h2>
          <div class="row-sub">แท่งที่สั้นที่สุด = คอขวด (สีแดง) กำหนด Output ของทั้งไลน์ · สีส้ม = คอขวดถัดไป · เส้นประแดง = เป้าหมาย · ตัวเลขท้ายแท่ง = ชิ้น/วัน</div>
          <div class="sim-chart tall" id="smC2box"><canvas id="smC2"></canvas></div></div>
      </div>
      <div class="card card-pad"><h2>3. ผลกระทบเมื่อแก้คอขวดทีละขั้น (Simulation)</h2>
        <div class="row-sub">แก้คอขวดอันดับ 1 แล้ว คอขวดจะย้ายไปขั้นตอนถัดไป — แท่ง = Output สูงสุดที่ได้หลังแก้คอขวดก่อนหน้าทั้งหมด</div>
        <div class="sim-chart short"><canvas id="smC3"></canvas></div></div>

      <div class="card card-pad"><h2>คำแนะนำ: Cycle Time ที่เหมาะสม และการเพิ่ม Productivity</h2><div id="smAdv" class="sim-adv"></div></div>

      <div class="card card-pad">
        <h2>ต้องเพิ่มคน / เครื่องจักรเท่าไร จึงจะได้ Output ที่กำหนด</h2>
        <div class="sim-plan-in"><label class="sf"><span>Output ที่ต้องการ (ชิ้น/วัน)</span>
          <input type="number" inputmode="numeric" min="1" step="100" id="smPlanT" value="${esc(ls.planTarget)}" placeholder="เช่น 45000"></label>
          <div class="row-sub">คิดจากค่า Simulation ปัจจุบัน · เวลาทำงานและ % ประสิทธิภาพตามที่ตั้งไว้ด้านบน</div></div>
        <div id="smPlan"></div>
      </div>
    </div>`;

    const root = view.querySelector('.sim');
    const $ = (id) => root.querySelector('#' + id);
    root.querySelectorAll('[data-line]').forEach((b) => b.addEventListener('click', () => { location.hash = '#/sim?line=' + b.dataset.line; }));

    const markDirty = () => { ls.dirty = true; $('smDirty').textContent = '● มีการแก้ไขที่ยังไม่บันทึก'; };
    root.querySelector('.sim-set').addEventListener('input', (e) => {
      const k = e.target.dataset.set; if (!k) return;
      if (e.target.value === '') delete ls.setOv[k]; else ls.setOv[k] = Number(e.target.value);
      markDirty(); refresh();
    });
    root.querySelector('.sim-table tbody').addEventListener('input', (e) => {
      const el = e.target, i = Number(el.closest('tr').dataset.i), f = el.dataset.f; if (!f) return;
      const ov = ls.ovs[i] || (ls.ovs[i] = {});
      if (f === 'off') ov.off = el.checked;
      else if (f.startsWith('b.')) { ov.batch = ov.batch || {}; const k = f.slice(2); if (el.value === '') delete ov.batch[k]; else ov.batch[k] = Number(el.value); if (!Object.keys(ov.batch).length) delete ov.batch; }
      else if (el.value === '') delete ov[f]; else ov[f] = Number(el.value);
      if (!Object.keys(ov).length || (Object.keys(ov).length === 1 && ov.off === false)) delete ls.ovs[i];
      markDirty(); refresh();
    });
    root.querySelector('.sim-table tbody').addEventListener('change', (e) => { if (e.target.dataset.f === 'off') e.target.dispatchEvent(new Event('input', { bubbles: true })); });
    $('smPlanT').addEventListener('input', (e) => { ls.planTarget = e.target.value; drawPlan(); });

    // ---- Scenario ----
    const payload = () => ({ settings: Object.assign({}, ls.setOv), steps: JSON.parse(JSON.stringify(ls.ovs)), planTarget: ls.planTarget });
    const load = (s) => { ls.setOv = Object.assign({}, (s && s.data.settings) || {}); ls.ovs = JSON.parse(JSON.stringify((s && s.data.steps) || {})); ls.planTarget = (s && s.data.planTarget) || ''; ls.scenario = s || null; ls.dirty = false; };
    $('smScen').addEventListener('change', (e) => {
      if (ls.dirty && !confirm('มีการแก้ไขที่ยังไม่บันทึก ต้องการเปลี่ยน Scenario หรือไม่?')) { e.target.value = ls.scenario ? ls.scenario.id : ''; return; }
      load(scenarios.find((s) => s.id === e.target.value)); V.sim(view, query);
    });
    const save = async (asNew) => {
      let name = ls.scenario && !asNew ? ls.scenario.name : '';
      if (!name) { name = (prompt('ตั้งชื่อ Scenario', `${line.name} ${new Date().toLocaleDateString('th-TH')}`) || '').trim(); if (!name) return; }
      try {
        const s = await api.saveSimScenario({ id: asNew ? null : ls.scenario && ls.scenario.id, lineKey: key, name, data: payload() });
        ls.scenario = s; ls.dirty = false; toast(`บันทึก Scenario <b>${esc(s.name)}</b> แล้ว`); V.sim(view, query);
      } catch (err) { toast('บันทึกไม่สำเร็จ: ' + esc(err.message), 'err'); }
    };
    $('smSave').onclick = () => save(false);
    $('smSaveAs').onclick = () => save(true);
    $('smReset').onclick = () => { if (!confirm('ล้างค่า Simulation ทั้งหมดของไลน์นี้ กลับเป็นค่า Standard?')) return; ls.ovs = {}; ls.setOv = {}; ls.planTarget = ''; ls.scenario = null; ls.dirty = false; V.sim(view, query); };
    $('smDel').onclick = async () => {
      if (!ls.scenario || !confirm(`ลบ Scenario "${ls.scenario.name}"?`)) return;
      try { await api.deleteSimScenario(ls.scenario.id); toast('ลบ Scenario แล้ว'); load(null); V.sim(view, query); } catch (err) { toast('ลบไม่สำเร็จ: ' + esc(err.message), 'err'); }
    };
    $('smXls').onclick = () => exportXlsx(line, ls);
    if (ls.dirty) $('smDirty').textContent = '● มีการแก้ไขที่ยังไม่บันทึก';

    // ---- คำนวณและวาด ----
    let evStd, evSim;
    function refresh() {
      evStd = SIM.evaluate(line, {}, {});
      evSim = SIM.evaluate(line, ls.ovs, ls.setOv);
      drawKpi(); drawRows(); drawCharts(); drawAdvice(); drawPlan();
    }
    function drawKpi() {
      const a = evStd, b = evSim;
      const pct = (x, y) => (x && y ? ((y / x - 1) * 100) : null);
      const delta = (x, y, inv) => { const p = pct(x, y); if (p == null || Math.abs(p) < 0.05) return ''; const good = inv ? p < 0 : p > 0; return `<span class="${good ? 'pos' : 'neg'}">${p > 0 ? '+' : ''}${p.toFixed(1)}%</span>`; };
      const card = (label, sv, mv, note) => `<div class="card kpi"><div class="label">${label}</div><div class="value">${mv}</div><div class="note">Standard ${sv}${note ? ' · ' + note : ''}</div></div>`;
      $('smKpi').innerHTML = [
        card('Takt Time (วิ/ชิ้น)', fx(a.S.takt), fx(b.S.takt), `CT เป้าหมาย ${fx(b.S.targetCt)} วิ`),
        card('คอขวด', `${esc(a.bn ? a.bn.name : '–')} (${fx(a.ctB)})`, `<span class="sim-bn">${esc(b.bn ? b.bn.name : '–')}</span> <small>${fx(b.ctB)} วิ</small>`),
        card('Output / วัน (ชิ้น)', fmt0(a.perDay), `${fmt0(b.perDay)} ${delta(a.perDay, b.perDay)}`, `เป้า ${fmt0(b.S.target)} · ${b.S.target ? fmt0((b.perDay / b.S.target) * 100) : '–'}% ของเป้า`),
        card('Output / ชั่วโมง', fmt0(a.perHour), `${fmt0(b.perHour)} ${delta(a.perHour, b.perHour)}`),
        card('จำนวนคน', fmt0(a.people), `${fmt0(b.people)} ${delta(a.people, b.people, true)}`),
        card('Productivity (ชิ้น/คน/ชม.)', fx(a.productivity, 1), `${fx(b.productivity, 1)} ${delta(a.productivity, b.productivity)}`),
        card('Line Balance', a.balance == null ? '–' : fmt0(a.balance * 100) + '%', `${b.balance == null ? '–' : fmt0(b.balance * 100) + '%'}`, 'ยิ่งใกล้ 100% ยิ่งสมดุล'),
      ].join('');
    }
    function drawRows() {
      const byI = {}; evSim.sts.forEach((s) => s.members.forEach((m) => { byI[m.i] = { s, m }; }));
      const stdByI = {}; evStd.sts.forEach((s) => s.members.forEach((m) => { stdByI[m.i] = m; }));
      root.querySelectorAll('.sim-table tbody tr').forEach((tr) => {
        const i = Number(tr.dataset.i), x = byI[i], sm = stdByI[i];
        if (!x) return;
        const { s, m } = x;
        const d = m.ct != null && sm && sm.ct != null ? m.ct - sm.ct : null;
        const dTxt = d == null || Math.abs(d) < 0.005 ? '' : ` <span class="${d < 0 ? 'pos' : 'neg'}">(${d > 0 ? '+' : ''}${fx(d)})</span>`;
        tr.querySelector('[data-o="ct"]').innerHTML = m.ct == null ? '<span class="muted">ไม่มีข้อมูล</span>' : `<b>${fx(m.ct)}</b>${dTxt}${s.members.length > 1 ? `<div class="row-sub">กลุ่มขนาน ${fx(s.ct)}</div>` : ''}`;
        tr.querySelector('[data-o="ct"]').title = s.how || m.how || '';
        tr.querySelector('[data-o="cap"]').textContent = s.capDay == null ? '–' : fmt0(s.capDay);
        const stTxt = m.st.info ? '<span class="muted">ข้อมูลประกอบ</span>' : !s.counted ? '<span class="muted">ไม่นับ</span>'
          : s.isBn ? '<span class="pill bad">🔴 คอขวด</span>' : s.overTarget ? '<span class="pill warn">เกินเป้า</span>' : '<span class="pill ok">ทันเป้า</span>';
        tr.querySelector('[data-o="st"]').innerHTML = stTxt;
        tr.classList.toggle('is-bn', !!s.isBn); tr.classList.toggle('is-over', !!s.overTarget && !s.isBn);
      });
    }
    function drawCharts() {
      if (!window.Chart) return;
      const C = { std: cssVar('--series-other') || '#a9a8a2', sim: cssVar('--series-1') || '#055A81', red: cssVar('--red') || '#c62828', amber: cssVar('--amber') || '#a86200', ink: cssVar('--text'), muted: cssVar('--muted'), grid: cssVar('--chart-grid') || cssVar('--border') };
      const names = evSim.sts.filter((s) => s.counted || evStd.sts.find((t) => t.key === s.key && t.counted)).map((s) => s.key);
      const label = (k) => (evSim.sts.find((s) => s.key === k) || evStd.sts.find((s) => s.key === k)).name;
      const ctOf = (ev, k) => { const s = ev.sts.find((x) => x.key === k); return s && s.counted ? Math.round(s.ct * 100) / 100 : null; };
      const tgt = evSim.S.targetCt;
      const short = (t) => (t.length > 18 ? t.slice(0, 17) + '…' : t);
      const mobile = window.matchMedia('(max-width: 640px)').matches;
      const long = (t) => (mobile && t.length > 22 ? t.slice(0, 21) + '…' : t.length > 34 ? t.slice(0, 33) + '…' : t);
      const fs = mobile ? 11 : 13;
      const base = { responsive: true, maintainAspectRatio: false, animation: { duration: 200 }, layout: { padding: { right: 56 } },
        plugins: { legend: { position: 'top', labels: { color: C.ink, boxWidth: 14, font: { size: fs } } }, tooltip: { titleFont: { size: 13 }, bodyFont: { size: 13 } } } };
      // ตัวเลขท้ายแท่ง (กราฟแนวนอน) — dataset ที่มี valueFmt
      const barValues = { id: 'barValues', afterDatasetsDraw(c) {
        const ctx = c.ctx; ctx.save(); ctx.font = `600 ${fs - 1}px 'IBM Plex Sans Thai', sans-serif`; ctx.textBaseline = 'middle';
        c.data.datasets.forEach((ds, di) => {
          if (!ds.valueFmt || !c.isDatasetVisible(di)) return;
          // ตัวเลขถัดจากด้านข้าง 3 มิติของแท่ง · แท่งที่ยาวถึงขอบ → วางตัวเลขในแท่ง (ชิดขวา)
          c.getDatasetMeta(di).data.forEach((bar, i) => {
            const v = ds.data[i]; if (v == null) return;
            const t = ds.valueFmt(v), w = ctx.measureText(t).width, x = bar.x + MFN.chart3d.depthH(bar) + 5;
            if (x + w <= c.chartArea.right + 52) MFN.chart3d.label(ctx, t, x, bar.y, C.ink);
            else { ctx.textAlign = 'right'; MFN.chart3d.label(ctx, t, Math.min(bar.x, c.chartArea.right) - 6, bar.y, '#ffffff', 'rgba(0,0,0,.45)'); ctx.textAlign = 'left'; }
          });
        });
        ctx.restore();
      } };
      const hAxes = (title, cb, max) => ({
        x: { beginAtZero: true, suggestedMax: max, position: 'top', ticks: { color: C.muted, font: { size: fs }, callback: cb }, grid: { color: C.grid }, title: { display: true, text: title, color: C.muted, font: { size: fs } } },
        y: { ticks: { color: C.ink, autoSkip: false, font: { size: fs } }, grid: { display: false } } });
      const c1Max = Math.max(tgt || 0, ...names.map((k) => Math.max(ctOf(evStd, k) || 0, ctOf(evSim, k) || 0))) * 1.15;
      draw('smC1', {
        type: 'bar',
        data: { labels: names.map((k) => long(label(k))), datasets: [
          { type: 'bar', label: 'Standard', data: names.map((k) => ctOf(evStd, k)), backgroundColor: C.std, borderRadius: 3, barPercentage: 0.9, categoryPercentage: 0.8, valueFmt: (v) => fx(v) },
          { type: 'bar', label: 'Simulation', data: names.map((k) => ctOf(evSim, k)), backgroundColor: names.map((k) => (ctOf(evSim, k) > tgt ? C.red : C.sim)), borderRadius: 3, barPercentage: 0.9, categoryPercentage: 0.8, valueFmt: (v) => fx(v) },
          { type: 'line', label: `CT เป้าหมาย ${fx(tgt)} วิ`, data: names.map(() => tgt), borderColor: C.red, borderDash: [6, 4], pointRadius: 0, borderWidth: 2 },
        ] },
        options: Object.assign({}, base, { indexAxis: 'y', scales: hAxes('วินาที/ชิ้น', (v) => v, c1Max),
          plugins: Object.assign({}, base.plugins, { tooltip: Object.assign({}, base.plugins.tooltip, { callbacks: { title: (it) => label(names[it[0].dataIndex]), label: (it) => ` ${it.dataset.label}: ${fx(it.raw)} วิ/ชิ้น` } }) }) }),
        plugins: [barValues],
      });
      const cap = evSim.sts.filter((s) => s.counted);
      const nextBn = evSim.ranked[1];
      const c2Max = Math.max(evSim.S.target || 0, ...cap.map((s) => Math.min(s.capDay, (evSim.S.target || s.capDay) * 3))) * 1.12;
      draw('smC2', {
        type: 'bar',
        data: { labels: cap.map((s) => long(s.name)), datasets: [
          { label: 'กำลังผลิต (ชิ้น/วัน)', data: cap.map((s) => Math.round(s.capDay)), borderRadius: 3, barPercentage: 0.85,
            backgroundColor: cap.map((s) => (s.isBn ? C.red : nextBn && s.key === nextBn.key ? C.amber : C.sim)), valueFmt: (v) => fmt0(v) },
          { type: 'line', label: `เป้าหมาย ${fmt0(evSim.S.target)} ชิ้น/วัน`, data: cap.map(() => evSim.S.target), borderColor: C.red, borderDash: [6, 4], pointRadius: 0, borderWidth: 2 },
        ] },
        options: Object.assign({}, base, { indexAxis: 'y', scales: hAxes('ชิ้น/วัน (แท่งที่ยาวเกิน 3 เท่าของเป้าถูกตัดที่ขอบ)', (v) => fmt0(v), c2Max),
          plugins: Object.assign({}, base.plugins, { tooltip: Object.assign({}, base.plugins.tooltip, { callbacks: { title: (it) => cap[it[0].dataIndex].name, label: (it) => ` ${fmt0(it.raw)} ชิ้น/วัน` + (it.datasetIndex === 0 && cap[it.dataIndex].isBn ? ' (คอขวด)' : '') } }) }) }),
        plugins: [barValues],
      });
      // ความสูงตามจำนวนขั้นตอน (แนวนอน อ่านชื่อขั้นตอนได้ครบ)
      const rowH = mobile ? 30 : 34;
      $('smC1box').style.height = (names.length * rowH + 110) + 'px';
      $('smC2box').style.height = (cap.length * (rowH - 6) + 110) + 'px';
      const cs = evSim.cascade;
      draw('smC3', {
        type: 'bar',
        data: { labels: cs.map((c, k) => (k === 0 ? 'ตอนนี้: ' : `แก้ ${k} ขั้น → `) + short(c.name)), datasets: [
          { label: 'Output สูงสุด (ชิ้น/วัน)', data: cs.map((c) => Math.round(c.outputIfFixedBefore)), backgroundColor: cs.map((c, k) => (k === 0 ? C.red : C.sim)), borderRadius: 4, valueFmt: (v) => fmt0(v) },
          { type: 'line', label: `เป้าหมาย ${fmt0(evSim.S.target)}`, data: cs.map(() => evSim.S.target), borderColor: C.red, borderDash: [6, 4], pointRadius: 0, borderWidth: 2 },
        ] },
        options: Object.assign({}, base, { indexAxis: 'y', scales: { x: { beginAtZero: true, ticks: { color: C.muted, font: { size: fs }, callback: (v) => fmt0(v) }, grid: { color: C.grid } }, y: { ticks: { color: C.ink, font: { size: fs } }, grid: { display: false } } },
          plugins: Object.assign({}, base.plugins, { tooltip: { callbacks: { label: (it) => ` ${fmt0(it.raw)} ชิ้น/วัน` + (it.datasetIndex === 0 ? ` · คอขวด: ${cs[it.dataIndex].name} (${fx(cs[it.dataIndex].ct)} วิ)` : '') } } }) }),
        plugins: [barValues],
      });
    }
    function draw(id, cfg) {
      const el = $(id); if (!el) return;
      if (charts[id] && charts[id].canvas === el) { charts[id].data = cfg.data; charts[id].options = cfg.options; charts[id].update(); return; }
      if (charts[id]) charts[id].destroy();
      charts[id] = new Chart(el, cfg);
    }
    function drawAdvice() {
      $('smAdv').innerHTML = SIM.advise(evSim).map((a) => `<div class="sim-tip t-${a.tone}">${a.title ? `<b>${a.title}</b><br>` : ''}${a.text}</div>`).join('');
    }
    function drawPlan() {
      const t = num(ls.planTarget);
      if (!t) { $('smPlan').innerHTML = '<div class="row-sub">กรอก Output ที่ต้องการ เพื่อคำนวณจำนวนคน / เครื่องจักร / ตู้ ที่ต้องเพิ่มในแต่ละขั้นตอน</div>'; return; }
      const p = SIM.plan(evSim, t);
      const rows = p.rows.filter(({ n }) => n && (n.add > 0 || n.addUnits > 0 || (n.type === 'wait' && p.waitOver.some((w) => w.n === n))));
      const txt = (n) => n.type === 'man' ? `คน ${n.have} → <b>${n.need}</b> (+${n.add})`
        : n.type === 'mc' ? `เครื่อง ${n.have} → <b>${n.need}</b> (+${n.add})${n.peopleAdd ? ` · คนคุมเครื่อง +${n.peopleAdd}` : ''}`
        : n.type === 'group' ? `เพิ่ม ${esc(n.machine)} <b>+${n.add}</b> เครื่อง${n.peopleAdd ? ` · คน +${n.peopleAdd}` : ''}`
        : n.type === 'batch' ? `ตู้/คัน ${n.units} → <b>${n.needUnits}</b> (+${n.addUnits}) · หรือ ${fmt0(n.needQty)} ชิ้น/รอบ · หรือ ≤ ${fx(n.maxMin, 1)} นาที/รอบ`
        : 'ขั้นตอนรอ/พัก: ต้องลดเวลารอ หรือเพิ่มพื้นที่/รถเข็น (กรอกข้อมูล Batch เพื่อคำนวณ)';
      $('smPlan').innerHTML = `
        <div class="sim-plan-sum">
          <div><span class="muted">CT ที่ต้องการ</span><b>${fx(p.ctNeed)} วิ/ชิ้น</b></div>
          <div><span class="muted">เพิ่มคนรวม</span><b>+${fmt0(p.addPeople)} คน</b><small>${fmt0(evSim.people)} → ${fmt0(evSim.people + p.addPeople)}</small></div>
          <div><span class="muted">เพิ่มเครื่องจักร</span><b>+${fmt0(p.addMc)} เครื่อง</b></div>
          <div><span class="muted">เพิ่มตู้/คัน (Batch)</span><b>+${fmt0(p.addUnits)}</b></div>
          <div><span class="muted">หรือ เพิ่มเวลาทำงาน</span><b>${fx(p.needHours, 1)} ชม./วัน</b><small>${p.needHours > 24 ? '⚠ เกิน 24 ชม. — ทำด้วยการเพิ่มเวลาอย่างเดียวไม่ได้' : 'ด้วยคน/เครื่องเท่าเดิม'}</small></div>
        </div>
        ${rows.length ? `<div class="sim-table-wrap"><table class="sim-plan-t num-table"><thead><tr><th>ขั้นตอน</th><th>CT ตอนนี้</th><th>ต้องทำ</th><th>CT หลังเพิ่ม</th></tr></thead><tbody>
          ${rows.map(({ s, n }) => `<tr><td data-lbl="ขั้นตอน">${esc(s.name)}</td><td data-lbl="CT ตอนนี้">${fx(s.ct)}</td><td data-lbl="ต้องทำ">${txt(n)}</td><td data-lbl="CT หลังเพิ่ม">${n.ctAfter != null ? fx(n.ctAfter) : '–'}</td></tr>`).join('')}</tbody></table></div>`
          : `<div class="sim-tip t-ok">ทำได้ตามเป้า ${fmt0(t)} ชิ้น/วัน ด้วยคนและเครื่องจักรเท่าเดิม</div>`}
        <div class="row-sub">วิธีคิด: คน/เครื่องที่ต้องใช้ = (CT × จำนวนเดิม) ÷ CT ที่ต้องการ ปัดขึ้น · Batch: จำนวนตู้ = นาที/รอบ × 60 ÷ (ชิ้น/รอบ × CT ที่ต้องการ) ปัดขึ้น · ตัวเลขเป็นค่าประมาณจากเวลาจับจริง ควรทดลองจริงก่อนลงทุน</div>`;
    }
    refresh();
  };

  // ---------- การ์ดหน้าภาพรวม: Capacity Standard ของทุก Product (ใช้เป็นตัวแทนการรับงานจากลูกค้า) ----------
  // วิธี Demonstrated Capacity (APICS/ASCM): ค่าเฉลี่ยยอดผลิตจริงต่อวันในอดีต จากหน้า "แผนผลิต vs ผลิตจริง"
  // · รวมยอดทุก SKU ใน Product Group ของสายการผลิตเป็นยอดต่อวัน · นับเฉพาะวันที่มีการผลิต (ก่อนวันที่ export)
  // · ตัดค่าผิดปกติด้วย Tukey IQR (นอกช่วง Q1 − 1.5×IQR ถึง Q3 + 1.5×IQR) แล้วหาค่าเฉลี่ย
  const CAP_GROUP = { neo: 'Pizza', sandwich: 'Sandwich', wrap: 'Wrap', roti: 'ROTI', garlic: 'Bread' };
  // ให้หน้า Capacity Products ใช้: สายการผลิต (No.1–No.5) → Product Group
  MFN.capLines = async function () {
    const ls = await api.listSimStandards();
    return ls.map((l, i) => ({ key: l.key, no: i + 1, name: l.name, group: (l.data && l.data.prodGroup) || CAP_GROUP[l.key] || '' }));
  };
  // PERCENTILE.INC ของ Excel (v เรียงจากน้อยไปมากแล้ว)
  const pctl = (v, p) => { const k = (v.length - 1) * p, lo = Math.floor(k), hi = Math.min(lo + 1, v.length - 1); return v[lo] + (v[hi] - v[lo]) * (k - lo); };
  function demonstrated(pd, group) {
    const prods = pd.products.filter((p) => p.group === group);
    if (!prods.length) return null;
    const byDay = new Map();
    prods.forEach((p) => p.days.forEach((x, d) => {
      if (!pd.isActualDay(d)) return;
      const o = byDay.get(d) || { plan: 0, prod: 0 }; o.plan += x.plan || 0; o.prod += x.prod || 0; byDay.set(d, o);
    }));
    const days = [...byDay.entries()].filter(([, o]) => o.prod > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (!days.length) return null;
    const v = days.map(([, o]) => o.prod).sort((a, b) => a - b);
    const q1 = pctl(v, 0.25), med = pctl(v, 0.5), q3 = pctl(v, 0.75), iqr = q3 - q1, lo = q1 - 1.5 * iqr, hi = q3 + 1.5 * iqr;
    const keep = v.filter((x) => x >= lo && x <= hi), out = v.filter((x) => x < lo || x > hi);
    const sum = keep.reduce((s, x) => s + x, 0), cap = sum / keep.length;
    let planSum = 0, actSum = 0; byDay.forEach((o) => { if (o.plan > 0) { planSum += o.plan; actSum += o.prod; } });
    const planDays = [...byDay.values()].filter((o) => o.plan > 0).length;
    return { group, skus: prods.length, n: v.length, from: days[0][0], to: days[days.length - 1][0], q1, med, q3, iqr, lo, hi, keep: keep.length, out, sum, cap,
      p90: pctl(v, 0.9), mn: v[0], mx: v[v.length - 1], planAvg: planDays ? planSum / planDays : null, attain: planSum ? actSum / planSum : null };
  }
  const thDate = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });

  // คำนวณค่าสรุป (ต้องมีสิทธิ์ดูแผนผลิต) → ข้อมูลล้วน ไม่มีข้อมูลดิบรายวัน ใช้แสดงผลและเผยแพร่ให้ผู้ใช้ทุกคน
  async function computeCap() {
    if (!LINES) LINES = (await api.listSimStandards()).map((l) => Object.assign({ key: l.key, name: l.name }, l.data));
    if (!LINES || !LINES.length) return null;
    let pd = null;
    try { pd = MFN.productionData ? await MFN.productionData() : null; } catch (e) { pd = null; }
    const brief = (dm) => dm && { skus: dm.skus, n: dm.n, from: dm.from, to: dm.to, cap: dm.cap, outN: dm.out.length, q1: dm.q1, q3: dm.q3, p90: dm.p90, planAvg: dm.planAvg, attain: dm.attain };
    const rows = LINES.map((line, i) => {
      const ev = SIM.evaluate(line, {}, {}), dm = pd ? demonstrated(pd, line.prodGroup || CAP_GROUP[line.key]) : null;
      return { key: line.key, no: i + 1, name: line.name, product: line.product || '', group: line.prodGroup || CAP_GROUP[line.key] || '–',
        sim: ev.perDay, bn: ev.bn ? ev.bn.name : '–', dm: brief(dm) };
    });
    // No.6 เป็นต้นไป: Product Group อื่นในแผนผลิต (ลำดับเดียวกับตัวเลือก Product Group) — ไม่มีสายการผลิตใน Simulation
    if (pd) {
      const used = new Set(rows.map((r) => r.group));
      [...new Set(pd.products.map((p) => p.group))].filter((g) => g && !used.has(g)).sort((a, b) => a.localeCompare(b, 'th')).forEach((g) => {
        const dm = demonstrated(pd, g);
        if (dm) rows.push({ key: '', no: rows.length + 1, name: g, product: 'Product Group', group: g, sim: null, bn: '', dm: brief(dm) });
      });
    }
    const e = rows.findIndex((r) => r.dm);
    let ex = null;
    if (e >= 0) {
      const dm = demonstrated(pd, rows[e].group);
      ex = { no: rows[e].no, name: rows[e].name, group: dm.group, n: dm.n, q1: dm.q1, q3: dm.q3, iqr: dm.iqr, lo: dm.lo, hi: dm.hi, out: dm.out, sum: dm.sum, keep: dm.keep, cap: dm.cap };
    }
    return { rows, ex, hasData: !!pd && e >= 0 };
  }

  // ทุกคนเห็นตารางนี้: ผู้ที่ดูแผนผลิตได้ = คำนวณสด แล้วเผยแพร่ค่าสรุป · คนอื่น = อ่านค่าสรุปที่เผยแพร่ล่าสุด
  V.simCapacitySummary = async function () {
    const full = MFN.ui.can('production');   // ผู้ดูแผนผลิตได้ = คำนวณสด (ตารางนี้ไม่เปลี่ยน)
    const simOk = MFN.ui.can('sim');          // ลิงก์เข้าหน้า Simulation: เฉพาะ Admin + วิศวกร
    let d = null, at = null;
    if (full) {
      d = await computeCap();
      if (d && d.hasData && api.saveCapacityPublic) api.saveCapacityPublic(d).catch(() => {});
    } else if (api.getCapacityPublic) {
      const r = await api.getCapacityPublic();
      if (r && r.data) { d = r.data; at = r.updatedAt; }
    }
    if (!d || !d.rows || !d.rows.length) return '';
    const rows = d.rows, ex = d.ex, ex0 = rows.find((r) => r.dm);
    const pill = (x) => (x == null ? '<span class="muted">–</span>' : `<span class="pill ${x >= 0.95 ? 'ok' : x >= 0.8 ? 'warn' : 'low'}">${fmt0(x * 100)}%</span>`);
    return `<div class="card cap-card" style="margin-bottom:16px">
      <div class="card-head"><h2>📦 Capacity Standard ของแต่ละ Product</h2>${full ? '<span class="cap-links"><a href="#/capacity">ดู Capacity ราย SKU →</a> · <a href="#/production">แผนผลิต vs ผลิตจริง</a></span>' : ''}</div>
      <div class="row-sub cap-sub">ใช้เป็นตัวแทนกำลังผลิตในการรับงานจากลูกค้า · คิดแบบ <b>Demonstrated Capacity</b> (มาตรฐาน APICS/ASCM) = ค่าเฉลี่ยยอดผลิตได้จริงต่อวัน จากหน้าแผนผลิต vs ผลิตจริง${ex0 ? ` · ข้อมูล ${thDate(ex0.dm.from)} – ${thDate(ex0.dm.to)}` : ''}${at ? ` · อัปเดต ${esc(MFN.ui.fmt(at))}` : ''}</div>
      ${full && !d.hasData ? '<div class="row-sub cap-sub">⚠️ ยังไม่มีข้อมูลแผนผลิต vs ผลิตจริง — อัปโหลดไฟล์ Rolling Plan ที่หน้าแผนผลิต vs ผลิตจริงก่อน</div>' : ''}
      <div class="cap-wrap"><table class="cap-table num-table"><thead><tr>
        <th>Product</th><th class="num">วันที่ผลิต<br><small>วัน</small></th>
        <th class="num cap-main">Capacity Standard<br><small>ชิ้น/วัน (ค่าเฉลี่ย)</small></th>
        <th class="num">ช่วงปกติ<br><small>Q1 – Q3</small></th><th class="num">ทำได้สูงสุด<br><small>P90 ชิ้น/วัน</small></th>
        <th class="num">แผนเฉลี่ย<br><small>ชิ้น/วัน</small></th><th class="num">ผลิตได้<br><small>% ของแผน</small></th>
        <th class="num">Simulation<br><small>ทฤษฎี ชิ้น/วัน</small></th></tr></thead>
        <tbody>${rows.map(({ key, no, name, product, group, sim, bn, dm }) => `<tr ${simOk && key ? `data-href="#/sim?line=${esc(key)}" tabindex="0"` : ''}>
            <td data-lbl=""><b>No.${no} ${esc(name)}</b><div class="row-sub">${key ? `${esc(product)} · กลุ่ม ${esc(group)}` : 'Product Group'}${dm ? ` (${dm.skus} SKU)` : ''}</div></td>
            <td class="num" data-lbl="วันที่ผลิต">${dm ? fmt0(dm.n) : '–'}</td>
            <td class="num cap-main" data-lbl="Capacity Standard/วัน">${dm ? `<b>${fmt0(dm.cap)}</b><div class="row-sub">${dm.outN ? `ตัดค่าผิดปกติ ${dm.outN} วัน` : 'ไม่มีค่าผิดปกติ'}</div>` : '<span class="muted">ไม่มีข้อมูล</span>'}</td>
            <td class="num" data-lbl="ช่วงปกติ (Q1–Q3)">${dm ? `${fmt0(dm.q1)} – ${fmt0(dm.q3)}` : '–'}</td>
            <td class="num" data-lbl="ทำได้สูงสุด (P90)">${dm ? fmt0(dm.p90) : '–'}</td>
            <td class="num" data-lbl="แผนเฉลี่ย/วัน">${dm && dm.planAvg != null ? fmt0(dm.planAvg) : '–'}</td>
            <td class="num" data-lbl="ผลิตได้ % ของแผน">${pill(dm ? dm.attain : null)}</td>
            <td class="num" data-lbl="Simulation (ทฤษฎี)">${sim == null ? '<span class="muted">–</span>' : `${fmt0(sim)}<div class="row-sub">คอขวด ${esc(bn)}</div>`}</td></tr>`).join('')}</tbody></table></div>
      <div class="cap-formula">
        <b>วิธีคิด Capacity Standard (Demonstrated Capacity)</b>
        <ol>
          <li><b>รวมยอดผลิตจริงต่อวัน</b> ของทุก SKU ใน Product Group ของสายการผลิตนั้น (เช่น No.1 Neo = กลุ่ม Pizza · No.6 เป็นต้นไป = Product Group อื่นในแผนผลิต ซึ่งยังไม่มีข้อมูล Simulation) จากหน้าแผนผลิต vs ผลิตจริง — นับเฉพาะ<u>วันที่มีการผลิต</u> และเฉพาะวันก่อนวันที่ export (หลังจากนั้นเป็นยอดคาดการณ์)</li>
          <li><b>ตัดค่าผิดปกติ (Tukey IQR)</b>: เรียงยอดต่อวันจากน้อยไปมาก หา Q1 (25%) และ Q3 (75%) · IQR = Q3 − Q1 · วันที่ยอด <u>ต่ำกว่า Q1 − 1.5×IQR</u> (เช่น ผลิตทดลอง/ผลิตไม่เต็มวัน) หรือ <u>สูงกว่า Q3 + 1.5×IQR</u> (เช่น บันทึกยอดหลายวันรวมกัน) ไม่นำมาคิด</li>
          <li><b>Capacity Standard/วัน</b> = ผลรวมยอดผลิตของวันที่เหลือ ÷ จำนวนวันที่เหลือ — <u>ใช้ค่านี้ในการรับงานจากลูกค้า</u></li>
          <li><b>ช่วงปกติ (Q1 – Q3)</b> = ครึ่งหนึ่งของวันผลิตอยู่ในช่วงนี้ · <b>ทำได้สูงสุด (P90)</b> = 90% ของวันผลิตได้ไม่เกินค่านี้ (ใช้เป็นเพดานเมื่อต้องเร่งงาน ไม่ควรใช้รับงานปกติ)</li>
          <li><b>ผลิตได้ % ของแผน</b> (Plan Attainment) = ยอดผลิตจริงรวม ÷ ยอดแผนรวม ในวันที่มีแผน · <b>Simulation</b> = กำลังผลิตทางทฤษฎีจากการจับเวลาคอขวด (ไว้เปรียบเทียบ)</li>
        </ol>
        ${ex ? `<div class="cap-ex">ตัวอย่าง No.${ex.no} ${esc(ex.name)} (กลุ่ม ${esc(ex.group)}): ผลิต ${fmt0(ex.n)} วัน · Q1 = ${fmt0(ex.q1)} · Q3 = ${fmt0(ex.q3)} · IQR = ${fmt0(ex.iqr)}
          → ช่วงที่นับ ${fmt0(Math.max(0, ex.lo))} – ${fmt0(ex.hi)} ชิ้น${ex.out.length ? ` (ตัด ${ex.out.length} วัน: ${ex.out.map(fmt0).join(', ')})` : ' (ไม่มีวันที่ต้องตัด)'}
          · ${fmt0(ex.sum)} ÷ ${fmt0(ex.keep)} วัน = <b>${fmt0(ex.cap)} ชิ้น/วัน</b></div>` : ''}
        <div class="row-sub">ค่านี้สะท้อนกำลังผลิตจริงที่ผ่านมา (รวมการหยุดเครื่อง เปลี่ยนรุ่น จำนวนคนจริงแล้ว) · ถ้าไลน์มีการปรับปรุง ให้อัปโหลดข้อมูล Rolling Plan ล่าสุด ค่าจะคำนวณใหม่อัตโนมัติ</div>
      </div></div>`;
  };

  // แถวตาราง (ช่องกรอกค่า Simulation)
  function rowHtml(st, i, ov) {
    const isB = !!st.batch;
    // ข้อความ Standard ตามที่แสดงในไฟล์ Excel (t / m / tk) — ข้อมูลเก่าที่ไม่มีให้ใช้ค่าตัวเลขแทน
    const txt = (v, alt) => { const s = v != null ? String(v) : alt; return s === '' || s == null ? '<span class="muted">–</span>' : esc(s); };
    const tTxt = txt(st.t, st.time == null ? '' : fx(st.time));
    const mTxt = txt(st.m, st.kind === 'man' ? String(st.man) : st.kind === 'mc' ? (st.op ? `MC+${st.op}` : 'MC') : '');
    const inp = (f, val, ph, step, cls) => `<input type="number" inputmode="decimal" min="0" step="${step}" data-f="${f}" value="${val == null ? '' : esc(val)}" placeholder="${esc(ph == null ? '' : ph)}" class="${cls || ''}">`;
    const fld = (label, html, cls) => `<label class="sim-fld ${cls || ''}"><span>${label}</span>${html}</label>`;
    const b = st.batch || {}, ob = ov.batch || {};
    const ins = [
      isB ? fld('CT (วิ)', '<span class="row-sub">คิดจาก Batch</span>') : fld('CT (วิ)', inp('time', ov.time, st.time == null ? 'กรอก' : fx(st.time), 0.01, 'w-m')),
      st.kind === 'man' ? fld('คน', inp('man', ov.man, st.man, 1, 'w-s')) : st.kind === 'mc' && !isB ? fld('เครื่อง', inp('mc', ov.mc, st.mc || 1, 1, 'w-s')) : '',
      isB || st.kind !== 'man' ? fld('Batch: นาที/รอบ · ชิ้น/รอบ · ตู้', `<div class="sim-b">${inp('b.min', ob.min, b.min, 1, 'w-s')}${inp('b.qty', ob.qty, b.qty, 1, 'w-m')}${inp('b.units', ob.units, b.units || 1, 1, 'w-s')}</div>`, 'sim-fld-b') : '',
    ].join('');
    return `<tr data-i="${i}" class="${st.info ? 'is-info' : ''}">
      <td class="mono sim-no">${i + 1}</td>
      <td class="sim-name"><div><span class="sim-no-m">${i + 1}. </span><b>${esc(st.name)}</b></div>
        <span class="row-sub">${KIND[st.kind]}${isB ? ` · Batch ${b.min} นาที / ${fmt0(b.qty)} ชิ้น` : ''}${st.group ? ' · ⫴ ขนานกับเครื่องในกลุ่ม' : ''}${st.info ? ' · ค่ารวม (ไม่นำมาคิดซ้ำ)' : ''}</span></td>
      <td class="num sim-std" data-lbl="Time">${tTxt}</td>
      <td class="num sim-std" data-lbl="Man">${mTxt}</td>
      <td class="num sim-std" data-lbl="TaktTime">${txt(st.tk, '')}</td>
      <td class="sim-in"><div class="sim-ins">${ins}
        <label class="sim-off"><input type="checkbox" data-f="off" ${ov.off ? 'checked' : ''}> ไม่นับขั้นตอนนี้</label></div></td>
      <td class="num" data-lbl="CT ที่ได้ (วิ)" data-o="ct"></td><td class="num" data-lbl="กำลังผลิต/วัน" data-o="cap"></td><td data-lbl="สถานะ" data-o="st"></td></tr>`;
  }

  // Export Excel: ตั้งค่า + ตารางขั้นตอน Standard/Simulation + คำแนะนำ
  async function exportXlsx(line, ls) {
    const a = SIM.evaluate(line, {}, {}), b = SIM.evaluate(line, ls.ovs, ls.setOv);
    const byStd = {}; a.sts.forEach((s) => s.members.forEach((m) => { byStd[m.i] = m; }));
    const rows = [];
    b.sts.forEach((s) => s.members.forEach((m) => {
      const st = m.st, sd = byStd[m.i];
      rows.push({ 'ลำดับ': m.i + 1, 'Process': st.name, 'Time': st.t != null ? st.t : '', 'Man': st.m != null ? st.m : '', 'TaktTime': st.tk != null ? st.tk : '', 'ประเภท': KIND[st.kind] + (st.batch ? ' (Batch)' : ''), 'Standard CT (วิ)': sd && sd.ct != null ? SIM.round(sd.ct, 3) : '',
        'Standard คน': st.kind === 'man' ? st.man : st.op || '', 'Simulation CT (วิ)': m.ct != null ? SIM.round(m.ct, 3) : '', 'Simulation คน': m.st.kind === 'man' ? m.man : '',
        'Simulation เครื่อง': m.st.kind === 'mc' ? m.mc : '', 'วิธีคิด CT': s.how || m.how || '', 'กำลังผลิต (ชิ้น/วัน)': s.capDay != null ? Math.round(s.capDay) : '',
        'สถานะ': st.info ? 'ข้อมูลประกอบ' : !s.counted ? 'ไม่นับ' : s.isBn ? 'คอขวด' : s.overTarget ? 'เกินเป้า' : 'ทันเป้า' });
    }));
    const sum = [
      { 'หัวข้อ': 'สายการผลิต', 'Standard': line.name, 'Simulation': line.name },
      { 'หัวข้อ': 'ชั่วโมงทำงาน/วัน', 'Standard': a.S.hours, 'Simulation': b.S.hours },
      { 'หัวข้อ': 'เวลาพัก (นาที)', 'Standard': a.S.breakMin, 'Simulation': b.S.breakMin },
      { 'หัวข้อ': '% ประสิทธิภาพ', 'Standard': a.S.effPct, 'Simulation': b.S.effPct },
      { 'หัวข้อ': 'เป้าหมาย (ชิ้น/วัน)', 'Standard': a.S.target, 'Simulation': b.S.target },
      { 'หัวข้อ': 'Takt Time (วิ)', 'Standard': SIM.round(a.S.takt, 3), 'Simulation': SIM.round(b.S.takt, 3) },
      { 'หัวข้อ': 'คอขวด', 'Standard': a.bn ? a.bn.name : '', 'Simulation': b.bn ? b.bn.name : '' },
      { 'หัวข้อ': 'CT คอขวด (วิ)', 'Standard': SIM.round(a.ctB, 3), 'Simulation': SIM.round(b.ctB, 3) },
      { 'หัวข้อ': 'Output/วัน (ชิ้น)', 'Standard': Math.round(a.perDay), 'Simulation': Math.round(b.perDay) },
      { 'หัวข้อ': 'จำนวนคน', 'Standard': a.people, 'Simulation': b.people },
      { 'หัวข้อ': 'Productivity (ชิ้น/คน/ชม.)', 'Standard': SIM.round(a.productivity, 1), 'Simulation': SIM.round(b.productivity, 1) },
      { 'หัวข้อ': 'Line Balance (%)', 'Standard': a.balance != null ? Math.round(a.balance * 100) : '', 'Simulation': b.balance != null ? Math.round(b.balance * 100) : '' },
    ];
    const tips = SIM.advise(b).map((t) => ({ 'คำแนะนำ': ((t.title ? t.title + ': ' : '') + t.text).replace(/<[^>]+>/g, '') }));
    try {
      await MFN.STOCK.exportXlsx(`Simulation_${line.name}_${new Date().toISOString().slice(0, 10)}.xlsx`, [
        { name: 'สรุป', rows: sum, widths: [28, 22, 22] },
        { name: 'ขั้นตอน', rows, widths: [6, 30, 8, 8, 10, 14, 14, 10, 15, 12, 12, 40, 16, 12] },
        { name: 'คำแนะนำ', rows: tips, widths: [140] },
      ]);
    } catch (e) { toast('Export ไม่สำเร็จ: ' + esc(e.message), 'err'); }
  }
})();

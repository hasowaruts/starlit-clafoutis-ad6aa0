// หน้าการจัดการพลังงาน (#/energy): Dashboard รายปี · ค่าพลังงานรายเดือน (ไฟฟ้า kWh/บาท + LPG kg/บาท → MJ, SEC MJ/ชิ้น)
// กิจกรรมประหยัดพลังงาน (เป้า/ผลประหยัด kWh + kg LPG → MJ, งบลงทุน, คืนทุน, รูปก่อน/หลัง, เอกสาร) · Timeline แผน vs จริง · ตั้งค่า (ค่าแปลงหน่วย, เป้าหมายรายปี)
(function () {
  const api = MFN.api;
  const st = MFN.state;
  const R = MFN.PRJ;
  const { esc, fmt, toast, modal, can } = MFN.ui;
  const user = () => st.user;
  const canEdit = () => can('energyEdit');
  const isAdmin = () => !!st.user && st.user.role === 'admin';

  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const MAX_PHOTOS = 4;      // ต่อฝั่ง (ก่อน / หลัง)
  const MAX_DOC_MB = 10;
  const STATUS = {
    PLANNED: { th: 'วางแผน', tone: 'gray' }, ACTIVE: { th: 'กำลังดำเนินการ', tone: 'blue' }, DONE: { th: 'เสร็จแล้ว', tone: 'green' },
    ON_HOLD: { th: 'พักไว้', tone: 'amber' }, CANCELLED: { th: 'ยกเลิก', tone: 'gray' }
  };
  const badge = (o) => (o ? `<span class="badge tone-${o.tone}">${esc(o.th)}</span>` : '');
  const num = (v) => { if (v === null || v === undefined || v === '') return null; const x = parseFloat(String(v).replace(/,/g, '')); return isFinite(x) ? x : null; };
  const nf = (v, d) => (v === null || v === undefined || !isFinite(v) ? '–' : Number(v).toLocaleString('th-TH', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }));
  const n0 = (v) => nf(v, 0);
  const n2 = (v) => nf(v, 2);
  const ymTh = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${String(Number(ym.slice(0, 4)) + 543).slice(2)}`;
  const d2 = (s) => { if (!s) return '–'; const d = R.parse(s); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getFullYear() + 543).slice(2)}`; };
  const ymNow = () => R.today().slice(0, 7);
  const payTxt = (y) => (y === null ? '–' : y < 1 ? `${Math.max(1, Math.round(y * 12))} เดือน` : `${nf(y, 1)} ปี (${Math.round(y * 12)} เดือน)`);

  // หน่วยที่แสดงผล: MJ · kWh (เทียบเท่า) · toe (ตันเทียบเท่าน้ำมันดิบ) — จำไว้ในเครื่อง
  const MJ_PER_TOE = 42244;   // 1 toe = 42.244 GJ (ค่าที่ พพ. ใช้)
  const UNITS = ['mj', 'kwh', 'toe'];
  let UNIT = 'mj';
  try { const u = localStorage.getItem('mfn.energy.unit'); if (UNITS.includes(u)) UNIT = u; } catch (e) { /* ใช้ค่าเริ่มต้น */ }
  const unitSeg = () => `<div class="seg en-unit" role="group" aria-label="หน่วยพลังงาน">${[['mj', 'MJ'], ['kwh', 'kWh'], ['toe', 'toe']].map(([k, t]) =>
    `<button type="button" data-unit="${k}" aria-pressed="${UNIT === k}" title="${k === 'toe' ? 'ตันเทียบเท่าน้ำมันดิบ (1 toe = 42,244 MJ)' : k === 'kwh' ? 'kWh เทียบเท่า (MJ ÷ 3.6)' : 'เมกะจูล'}">${t}</button>`).join('')}</div>`;
  const hoursOf = (ym) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate() * 24;
  const setUnit = (u) => { UNIT = u; try { localStorage.setItem('mfn.energy.unit', u); } catch (e) { /* ไม่เป็นไร */ } };

  // ---------- การคำนวณ ----------
  // C = ตัวช่วยคำนวณจากข้อมูลทั้งหมด (ค่าแปลงหน่วย, ราคาเฉลี่ย, พลังงานรายเดือน/รายปี)
  function calc(D) {
    const s = D.settings, K = s.mjPerKwh, L = s.mjPerKgLpg;
    const mOf = (r) => {
      const e = (r.kwh || 0) * K, l = (r.lpgKg || 0) * L, t = e + l;
      return { e, l, t, sec: r.prodPcs > 0 ? t / r.prodPcs : null, has: r.kwh != null || r.lpgKg != null };
    };
    const rowsOf = (y) => D.monthly.filter((r) => r.ym.startsWith(y + '-'));
    // ราคาเฉลี่ยต่อหน่วยของปี (ถ้าปีนั้นไม่มีข้อมูล ใช้ข้อมูลทั้งหมด)
    const price = (y) => {
      const pr = (rows) => {
        const a = rows.filter((r) => r.kwh > 0 && r.elecBaht > 0), b = rows.filter((r) => r.lpgKg > 0 && r.lpgBaht > 0);
        const sum = (l, k) => l.reduce((x, r) => x + r[k], 0);
        return { kwh: a.length ? sum(a, 'elecBaht') / sum(a, 'kwh') : null, lpg: b.length ? sum(b, 'lpgBaht') / sum(b, 'lpgKg') : null };
      };
      const p = pr(rowsOf(y)), all = pr(D.monthly);
      return { kwh: p.kwh || all.kwh || 0, lpg: p.lpg || all.lpg || 0 };
    };
    // สรุปทั้งปี (เฉพาะเดือนที่มีข้อมูล) — months = จำกัดเฉพาะเดือนที่ระบุ (ใช้เทียบกับปีฐานเดือนต่อเดือน)
    const year = (y, months) => {
      const rows = rowsOf(y).filter((r) => (!months || months.has(r.ym.slice(5))) && mOf(r).has);
      const o = { n: rows.length, kwh: 0, elecBaht: 0, lpgKg: 0, lpgBaht: 0, pcs: 0, e: 0, l: 0, t: 0, tPcs: 0, months: new Set(rows.map((r) => r.ym.slice(5))) };
      rows.forEach((r) => {
        const m = mOf(r);
        o.kwh += r.kwh || 0; o.elecBaht += r.elecBaht || 0; o.lpgKg += r.lpgKg || 0; o.lpgBaht += r.lpgBaht || 0;
        o.e += m.e; o.l += m.l; o.t += m.t;
        if (r.prodPcs > 0) { o.pcs += r.prodPcs; o.tPcs += m.t; }
      });
      o.sec = o.pcs > 0 ? o.tPcs / o.pcs : null;
      o.baht = o.elecBaht + o.lpgBaht;
      return o;
    };
    // แสดงพลังงาน: MJ · kWh เทียบเท่า · toe   (SEC: MJ/ชิ้น หรือ kWh/ชิ้น — หน่วย toe ใช้ SEC เป็น MJ/ชิ้น เพราะค่าต่อชิ้นเล็กมาก)
    const fac = UNIT === 'kwh' ? K : UNIT === 'toe' ? MJ_PER_TOE : 1;
    const cv = (mj) => mj / fac;
    const ed = UNIT === 'toe' ? 2 : 0;
    const E = (mj, short) => `${nf(cv(mj), ed)}${short ? '' : ' ' + unitName()}`;
    const unitName = () => (UNIT === 'mj' ? 'MJ' : UNIT === 'kwh' ? 'kWh' : 'toe');
    const scv = (mj) => (UNIT === 'kwh' ? mj / K : mj);
    const sd = UNIT === 'kwh' ? 4 : 3;
    const secUnit = UNIT === 'kwh' ? 'kWh' : 'MJ';
    const secTxt = (v) => (v === null ? '–' : nf(scv(v), sd) + ` ${secUnit}/ชิ้น`);
    return { s, K, L, mOf, rowsOf, price, year, E, unitName, secTxt, cv, ed, scv, sd, secUnit };
  }

  // ผลของกิจกรรม: เป้า / ผลจริง / เงินที่ประหยัด / คืนทุน
  function actCalc(a, C) {
    const res = (a.results || []).filter((r) => r && r.ym);
    const rk = res.reduce((x, r) => x + (num(r.kwh) || 0), 0), rl = res.reduce((x, r) => x + (num(r.lpg) || 0), 0);
    const tk = num(a.targetKwh) || 0, tl = num(a.targetLpgKg) || 0;
    const pr = C.price(a.year);
    const tMJ = tk * C.K + tl * C.L, rMJ = rk * C.K + rl * C.L;
    const tBaht = tk * pr.kwh + tl * pr.lpg, rBaht = rk * pr.kwh + rl * pr.lpg;
    // ประหยัดเงินต่อปี: ถ้ามีผลจริงแล้ว ใช้ค่าเฉลี่ยต่อเดือน × 12 · ยังไม่มีผล ใช้ตามเป้า
    const yearBaht = res.length ? (rBaht / res.length) * 12 : tBaht;
    const inv = num(a.investBaht) || 0;
    const payback = inv > 0 && yearBaht > 0 ? inv / yearBaht : null;
    const achieve = tMJ > 0 && res.length ? ((rMJ / res.length) * 12 / tMJ) * 100 : null;
    const late = a.status !== 'DONE' && a.status !== 'CANCELLED' && a.planEnd && a.planEnd < R.today() && !a.actEnd;
    return { res, rk, rl, tk, tl, tMJ, rMJ, tBaht, rBaht, yearBaht, inv, payback, achieve, late, price: pr };
  }
  const toneOf = (a, ac) => (ac.late ? 'red' : STATUS[a.status].tone);

  // ---------- กราฟ (Chart.js + ปลั๊กอิน 3 มิติ) ----------
  const CHART_JS = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js';
  let chartLib = null;
  const loadChart = () => chartLib || (chartLib = new Promise((res, rej) => {
    if (window.Chart) return res();
    const s = document.createElement('script'); s.src = CHART_JS; s.onload = res; s.onerror = () => { chartLib = null; rej(new Error('โหลดไลบรารีกราฟไม่สำเร็จ')); };
    document.head.appendChild(s);
  }).then(() => MFN.chart3d.install()));
  const charts = {};
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function draw(id, cfg) {
    const el = document.getElementById(id);
    if (charts[id]) { charts[id].destroy(); delete charts[id]; }
    if (el && window.Chart) charts[id] = new Chart(el, cfg);
  }

  // ---------- ข้อมูล ----------
  let PEOPLE = null;
  async function people() {
    if (!PEOPLE) { try { PEOPLE = await api.listProjectPeople(); } catch (e) { PEOPLE = []; } }
    return PEOPLE;
  }

  const TABS = [['dash', 'Dashboard'], ['month', 'ค่าพลังงานรายเดือน'], ['act', 'กิจกรรมประหยัดพลังงาน'], ['timeline', 'Timeline'], ['set', 'ตั้งค่า / เป้าหมาย']];

  MFN.views.energy = async function (view, parts, query) {
    if (parts[1]) return detailPage(view, parts[1]);
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const D = await api.energyLoad();
    if (!live()) return;
    const C = calc(D);
    const thisYear = new Date().getFullYear();
    const years = [...new Set(D.monthly.map((r) => Number(r.ym.slice(0, 4))).concat(D.activities.map((a) => a.year), D.targets.map((t) => t.year), [thisYear]))].sort((a, b) => b - a);
    const y = Number(query.get('y')) || thisYear;
    if (!years.includes(y)) years.push(y), years.sort((a, b) => b - a);
    const tab = TABS.some((t) => t[0] === query.get('tab')) ? query.get('tab') : 'dash';
    view.innerHTML = `<div class="en">
      <div class="page-head"><div><h1>การจัดการพลังงาน</h1>
        <p class="muted">ไฟฟ้า + LPG ของโรงงาน → พลังงานรวม (MJ) · SEC ต่อชิ้นผลิต · กิจกรรมประหยัดพลังงาน</p></div>
        <div class="prj-head-tools">
          <label class="flt"><span>ปี</span><select id="enYear">${years.map((v) => `<option value="${v}" ${v === y ? 'selected' : ''}>ปี ${v + 543} (${v})</option>`).join('')}</select></label>
          ${unitSeg()}
          <button type="button" class="btn" id="enXl" title="ส่งออกข้อมูลพลังงานของปีที่เลือก">⬇ Excel</button>
          ${canEdit() ? '<button type="button" class="btn" id="enImp" title="อ่านค่าไฟฟ้า / LPG จากไฟล์ Excel และ PDF (บิลค่าไฟ กฟภ., Solar, LPG)">📥 นำเข้า Excel / PDF</button><button type="button" class="btn primary" id="enNew">+ เพิ่มกิจกรรม</button>' : ''}</div></div>
      <div class="pm-tabs seg" role="tablist" aria-label="ส่วนของการจัดการพลังงาน">${TABS.map(([k, t]) =>
        `<button type="button" role="tab" data-tab="${k}" aria-pressed="${k === tab}" aria-selected="${k === tab}">${t}</button>`).join('')}</div>
      <div id="enBox"></div></div>`;
    const go = (t, yy) => { location.hash = `#/energy?tab=${t}&y=${yy}`; };
    view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab, y)));
    view.querySelectorAll('[data-unit]').forEach((b) => b.addEventListener('click', () => { setUnit(b.dataset.unit); MFN.app.route ? MFN.app.route() : location.reload(); }));
    document.getElementById('enYear').onchange = (e) => go(tab, e.target.value);
    document.getElementById('enXl').onclick = () => exportYear(D, C, y).catch((ex) => toast('ส่งออกไม่สำเร็จ: ' + esc(ex.message), 'err'));
    const nb = document.getElementById('enNew');
    if (nb) nb.onclick = () => editModal(null, y, view);
    const ib = document.getElementById('enImp');
    if (ib) ib.onclick = () => importModal(D, C);
    const box = document.getElementById('enBox');
    if (tab === 'month') return tabMonth(box, D, C, y, view);
    if (tab === 'act') return tabActs(box, D, C, y);
    if (tab === 'timeline') return tabTimeline(box, D, C, y);
    if (tab === 'set') return tabSettings(box, D, C, y, view);
    return tabDash(box, D, C, y);
  };
  const reload = () => (MFN.app.route ? MFN.app.route() : location.reload());

  // ยอดผลิตจริงรายเดือน (ชิ้น) จากหน้าแผนผลิต vs ผลิตจริง — รวมทุกสินค้า นับเฉพาะวันที่ผลิตแล้ว · ไม่มีสิทธิ์/ไม่มีข้อมูล = null
  async function prodMonthly() {
    if (!can('production') || !MFN.productionData) return null;
    let pd = null;
    try { pd = await MFN.productionData(); } catch (e) { pd = null; }
    if (!pd || !pd.products) return null;
    const actual = (d) => d <= R.today() && (typeof pd.isActualDay === 'function' ? pd.isActualDay(d) : true);
    const sums = new Map();
    pd.products.forEach((p) => p.days.forEach((v, date) => { if (v && v.prod > 0 && actual(date)) sums.set(date.slice(0, 7), (sums.get(date.slice(0, 7)) || 0) + v.prod); }));
    sums.forEach((v, k) => sums.set(k, Math.round(v)));
    return sums;
  }
  // เดือนที่ยังไม่ได้บันทึกจำนวนผลิต → ใช้ยอดจากแผนผลิต (ทำเครื่องหมาย pcsLive) เพื่อคำนวณ SEC บน Dashboard
  async function withLiveProd(D) {
    const live = await prodMonthly();
    if (!live) return { D, live: null };
    const monthly = D.monthly.map((r) => (r.prodPcs > 0 || !live.get(r.ym) ? r : Object.assign({}, r, { prodPcs: live.get(r.ym), pcsLive: true })));
    return { D: Object.assign({}, D, { monthly }), live };
  }

  // ============ Dashboard ============
  async function tabDash(box, D0, C0, y) {
    const { D } = await withLiveProd(D0);
    const C = calc(D);
    const cur = C.year(y);
    const tg = D.targets.find((t) => t.year === y);
    // เทียบกับปีฐาน: ใช้เฉพาะเดือนเดียวกันที่มีข้อมูลทั้งสองปี (ยุติธรรมเมื่อปีนี้ยังไม่ครบ 12 เดือน)
    let cmp = null;
    if (tg) {
      const base = C.year(tg.baselineYear, cur.months), now = C.year(y, base.months);
      const useSec = base.sec !== null && now.sec !== null;
      const b = useSec ? base.sec : base.n ? base.t / base.n : null, c = useSec ? now.sec : now.n ? now.t / now.n : null;
      const red = b && c !== null ? ((b - c) / b) * 100 : null;
      cmp = { base, now, useSec, b, c, red, goal: b ? b * (1 - tg.reducePct / 100) : null, ok: red !== null && red >= tg.reducePct };
    }
    const acts = D.activities.filter((a) => a.year === y);
    const AC = acts.map((a) => ({ a, ac: actCalc(a, C) }));
    const sv = AC.reduce((o, x) => { o.tMJ += x.ac.tMJ; o.rMJ += x.ac.rMJ; o.rBaht += x.ac.rBaht; o.inv += x.ac.inv; return o; }, { tMJ: 0, rMJ: 0, rBaht: 0, inv: 0 });
    const cnt = (k) => acts.filter((a) => a.status === k).length;
    const late = AC.filter((x) => x.ac.late).length;
    const share = cur.t ? (cur.e / cur.t) * 100 : 0;
    box.innerHTML = `
      <div class="kpis kpis-4 en-kpis">
        <div class="card kpi"><div class="label">พลังงานรวม ปี ${y + 543}${cur.n < 12 ? ` (${cur.n} เดือน)` : ''}</div><div class="value value-sm">${C.E(cur.t)}</div>
          <div class="kpi-sub">ไฟฟ้า ${nf(share, 1)}% (รวม Solar) · LPG ${nf(cur.t ? 100 - share : 0, 1)}%</div></div>
        <div class="card kpi"><div class="label">ไฟฟ้า</div><div class="value value-sm">${n0(cur.kwh)} <span class="value-of">kWh</span></div>
          <div class="kpi-sub">${n0(cur.elecBaht)} บาท · เฉลี่ย ${cur.kwh ? n2(cur.elecBaht / cur.kwh) : '–'} ฿/kWh</div></div>
        <div class="card kpi"><div class="label">ก๊าซ LPG</div><div class="value value-sm">${n0(cur.lpgKg)} <span class="value-of">kg</span></div>
          <div class="kpi-sub">${n0(cur.lpgBaht)} บาท · เฉลี่ย ${cur.lpgKg ? n2(cur.lpgBaht / cur.lpgKg) : '–'} ฿/kg</div></div>
        <div class="card kpi"><div class="label">SEC (พลังงานต่อชิ้น)</div><div class="value value-sm">${C.secTxt(cur.sec)}</div>
          <div class="kpi-sub">ผลิต ${n0(cur.pcs)} ชิ้น · ค่าพลังงาน ${n0(cur.baht)} บาท</div></div>
      </div>
      <div class="grid grid-2 en-g2">
        <div class="card card-pad en-target">${targetHtml(tg, cmp, C, y)}</div>
        <div class="card card-pad"><div class="prj-sec-head"><h2>กิจกรรมประหยัดพลังงาน ปี ${y + 543}</h2><a class="btn sm" href="#/energy?tab=timeline&y=${y}">Timeline →</a></div>
          <div class="en-acts-sum">
            <div><small>ทั้งหมด</small><b>${acts.length}</b><span class="row-sub">เสร็จ ${cnt('DONE')} · ทำอยู่ ${cnt('ACTIVE')} · วางแผน ${cnt('PLANNED')}</span></div>
            <div><small>ช้ากว่าแผน</small><b class="${late ? 'bad' : ''}">${late}</b><span class="row-sub">เลยวันเสร็จตามแผน</span></div>
            <div><small>เป้าประหยัด / ปี</small><b>${C.E(sv.tMJ)}</b></div>
            <div><small>ประหยัดได้จริง (สะสม)</small><b class="good">${C.E(sv.rMJ)}</b><span class="row-sub">≈ ${n0(sv.rBaht)} บาท</span></div>
            <div><small>เงินลงทุนรวม</small><b>${n0(sv.inv)} ฿</b></div>
          </div>
          <div class="en-mini">${AC.length ? AC.slice(0, 6).map(({ a, ac }) => `<a class="en-mini-row" href="#/energy/${esc(a.id)}">
            <span><b>${esc(a.title)}</b><small>${esc(a.code || '')} · ${badge(ac.late ? { th: 'ช้ากว่าแผน', tone: 'red' } : STATUS[a.status])}</small></span>
            <span class="en-mini-bar" title="ความคืบหน้า ${a.progress}%"><i class="tone-${toneOf(a, ac)}" style="width:${a.progress}%"></i></span><b class="en-mini-pct">${a.progress}%</b></a>`).join('')
            : `<p class="muted">ยังไม่มีกิจกรรมในปีนี้${canEdit() ? ' — กด "+ เพิ่มกิจกรรม"' : ''}</p>`}</div></div>
      </div>
      <div class="card card-pad"><div class="prj-sec-head"><h2>พลังงานรายเดือน ปี ${y + 543} (${C.unitName()}) และ SEC</h2>
        <span class="row-sub">${cur.n ? '' : 'ยังไม่มีข้อมูล — บันทึกที่แท็บ "ค่าพลังงานรายเดือน"'}</span></div>
        <div class="en-chart"><canvas id="enMonthChart" aria-label="กราฟพลังงานรายเดือน"></canvas></div></div>
      ${secCardHtml(D, C, y, tg)}
      <div class="grid grid-2 en-g2">
        <div class="card card-pad"><h2 style="margin:0 0 6px">สัดส่วนพลังงาน ปี ${y + 543}</h2><div id="enDonut" class="en-donut"></div></div>
        <div class="card card-pad"><h2 style="margin:0 0 6px">ค่าใช้จ่ายพลังงานรายเดือน (บาท)</h2><div class="en-chart sm"><canvas id="enCostChart" aria-label="กราฟค่าใช้จ่ายพลังงาน"></canvas></div></div>
      </div>
      ${reportHtml(D, C, y)}
      ${billDetailHtml(D, y)}`;
    const rx = document.getElementById('enRpXl');
    if (rx) rx.onclick = () => exportReport(D, C, y).catch((ex) => toast('ส่งออกไม่สำเร็จ: ' + esc(ex.message), 'err'));
    // วงแหวน 3 มิติ: ไฟฟ้า vs LPG
    const dn = document.getElementById('enDonut');
    // ไฟฟ้า กฟภ. / Solar / LPG (Solar รวมอยู่ในไฟฟ้า → แยกออกมาแสดง)
    const solKwh = C.rowsOf(y).filter((r) => C.mOf(r).has).reduce((s, r) => s + Math.min(r.solarKwh || 0, r.kwh || 0), 0);
    const parts = [
      { key: 'g', label: 'ไฟฟ้า กฟภ.', value: cur.e - solKwh * C.K, color: '#3b9cff', sub: `${n0(cur.kwh - solKwh)} kWh` },
      { key: 's', label: 'Solar', value: solKwh * C.K, color: '#f5b800', sub: `${n0(solKwh)} kWh` },
      { key: 'l', label: 'LPG', value: cur.l, color: '#ff9f43', sub: `${n0(cur.lpgKg)} kg` }].filter((p) => p.value > 0);
    const paintDonut = () => {
      if (!dn.isConnected) return;
      dn.innerHTML = cur.t ? `<div class="donut-wrap">${MFN.charts.donut3d(parts.map((p) => ({ key: p.key, label: p.label, value: p.value, color: p.color,
        tip: `${p.label}\n${C.E(p.value)} (${p.sub}) · ${nf((p.value / cur.t) * 100, 1)}%` })),
        { width: Math.min(420, Math.max(300, dn.clientWidth * 0.6)), maxR: 110, big: C.E(cur.t, true), small: C.unitName() })}
        <ul class="legend">${parts.map((p) => `<li><span class="sw" style="background:${p.color}"></span><span class="lg-label">${p.label}</span><span class="lg-num">${C.E(p.value)}</span>
          <span class="lg-pct">${nf((p.value / cur.t) * 100, 1)}%</span></li>`).join('')}</ul></div>` : '<p class="muted">ยังไม่มีข้อมูล</p>';
    };
    paintDonut();
    MFN.ui.onResize = paintDonut;
    try { await loadChart(); } catch (e) { return; }
    if (!box.isConnected) return;
    const labels = MONTHS.map((m) => m);
    const rowsY = MONTHS.map((_, i) => D.monthly.find((r) => r.ym === `${y}-${String(i + 1).padStart(2, '0')}`) || null);
    const conv = C.cv;
    const muted = cssVar('--muted') || '#6b7785', grid = cssVar('--border') || '#e3e8ee';
    const secS = rowsY.map((r) => (r && C.mOf(r).sec !== null ? C.scv(C.mOf(r).sec) : null));
    const hasSec = secS.some((v) => v != null);
    // แท่ง 3 มิติซ้อนเป็นแท่งเดียว: ไฟฟ้า กฟภ. (ล่าง) · Solar (กลาง) · LPG (บน) — ไฟฟ้าใน kwh รวม Solar แล้ว จึงหัก Solar ออกจากส่วน กฟภ.
    const solarK = (r) => Math.min(r.solarKwh || 0, r.kwh || 0);
    const COL = { grid: '#3b9cff', solar: '#f5b800', lpg: '#ff9f43' };
    const bar = (label, data, color, stack) => ({ type: 'bar', label, data, backgroundColor: color, stack, order: 3, yAxisID: 'y', barPercentage: 0.62, categoryPercentage: 0.8 });
    const nz = (v) => (v ? v : null);
    const ds = [
      bar('ไฟฟ้า กฟภ.', rowsY.map((r) => (r ? nz(conv(((r.kwh || 0) - solarK(r)) * C.K)) : null)), COL.grid, 'e'),
      bar('Solar', rowsY.map((r) => (r ? nz(conv(solarK(r) * C.K)) : null)), COL.solar, 'e'),
      bar('LPG', rowsY.map((r) => (r ? nz(conv(C.mOf(r).l)) : null)), COL.lpg, 'e')
    ];
    if (hasSec) ds.push({ type: 'line', label: `SEC (${C.secUnit}/ชิ้น)`, data: secS, borderColor: '#16a34a', backgroundColor: '#16a34a', borderWidth: 2, pointRadius: 3, tension: 0.2, yAxisID: 'y1', order: 1, spanGaps: true });
    if (hasSec && cmp && cmp.useSec && cmp.goal) ds.push({ type: 'line', label: 'เป้า SEC', data: labels.map(() => C.scv(cmp.goal)), borderColor: '#dc2626', borderDash: [6, 4], borderWidth: 1.4, pointRadius: 0, yAxisID: 'y1', order: 0 });
    // ชี้เมาส์ = ค่าของแต่ละแหล่ง + รวมทั้งเดือน
    const sumFooter = (unit) => (items) => {
      const t = items.filter((c) => c.dataset.type === 'bar').reduce((s, c) => s + (c.parsed.y || 0), 0);
      return t ? `รวม ${nf(t, unit === '฿' ? 0 : C.ed)} ${unit}` : '';
    };
    const tick = (v) => nf(v, Number.isInteger(v) ? 0 : 1);
    const legend = { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } };
    draw('enMonthChart', {
      data: { labels, datasets: ds },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend, tooltip: { filter: (c) => c.parsed.y != null, callbacks: {
          label: (c) => ` ${c.dataset.label}: ${c.dataset.yAxisID === 'y1' ? nf(c.parsed.y, C.sd) : nf(c.parsed.y, C.ed) + ' ' + C.unitName()}`,
          footer: sumFooter(C.unitName()) } } },
        scales: { x: { stacked: true, grid: { display: false }, ticks: { color: muted } },
          y: { stacked: true, beginAtZero: true, grid: { color: grid }, ticks: { color: muted, callback: tick }, title: { display: true, text: C.unitName(), color: muted } },
          y1: { display: hasSec, position: 'right', beginAtZero: true, grid: { display: false }, ticks: { color: '#16a34a' }, title: { display: true, text: `${C.secUnit}/ชิ้น`, color: '#16a34a' } } } }
    });
    const solarB = (r) => Math.min(r.solarBaht || 0, r.elecBaht || 0);
    draw('enCostChart', {
      data: { labels, datasets: [
        bar('ค่าไฟ กฟภ.', rowsY.map((r) => (r ? nz((r.elecBaht || 0) - solarB(r)) : null)), COL.grid, 'b'),
        bar('ค่า Solar', rowsY.map((r) => (r ? nz(solarB(r)) : null)), COL.solar, 'b'),
        bar('ค่า LPG', rowsY.map((r) => (r ? nz(r.lpgBaht) : null)), COL.lpg, 'b')] },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend, tooltip: { filter: (c) => c.parsed.y != null, callbacks: { label: (c) => ` ${c.dataset.label}: ${n0(c.parsed.y)} ฿`, footer: sumFooter('฿') } } },
        scales: { x: { stacked: true, grid: { display: false }, ticks: { color: muted } }, y: { stacked: true, beginAtZero: true, grid: { color: grid }, ticks: { color: muted, callback: (v) => n0(v) } } } }
    });
    drawSecChart(D, C, y, tg);
  }

  // ---------- SEC (Specific Energy Consumption) = พลังงานรวม ÷ จำนวนชิ้นที่ผลิต ----------
  // ปีฐาน: SEC เดือนเดียวกันของปีฐาน (จากเป้าหมาย) · เป้า = SEC ปีฐานทั้งปี × (1 − % ลด)
  function secRows(D, C, y) {
    return MONTHS.map((_, i) => {
      const ym = `${y}-${String(i + 1).padStart(2, '0')}`, r = D.monthly.find((x) => x.ym === ym);
      if (!r) return { ym, r: null };
      const m = C.mOf(r);
      return { ym, r, mj: m.has ? m.t : null, pcs: r.prodPcs > 0 ? r.prodPcs : null, sec: m.has && r.prodPcs > 0 ? m.t / r.prodPcs : null, live: !!r.pcsLive };
    });
  }
  function secCardHtml(D, C, y, tg) {
    const rows = secRows(D, C, y), base = tg ? secRows(D, C, tg.baselineYear) : null;
    const withData = rows.filter((x) => x.mj != null);
    if (!withData.length) return '';
    const unitTxt = C.secUnit, cv = C.scv, d = C.sd;
    const has = rows.some((x) => x.sec != null), live = rows.some((x) => x.live && x.sec != null);
    const tot = withData.filter((x) => x.sec != null).reduce((o, x) => { o.mj += x.mj; o.pcs += x.pcs; return o; }, { mj: 0, pcs: 0 });
    const baseYear = base ? base.filter((x) => x.sec != null).reduce((o, x) => { o.mj += x.mj; o.pcs += x.pcs; return o; }, { mj: 0, pcs: 0 }) : null;
    const baseSec = baseYear && baseYear.pcs ? baseYear.mj / baseYear.pcs : null;
    const goal = baseSec != null ? baseSec * (1 - tg.reducePct / 100) : null;
    const pct = (a, b) => (a != null && b ? ((a - b) / b) * 100 : null);
    const body = !has
      ? `<p class="muted" style="margin:0">ยังคำนวณ SEC ไม่ได้ — ต้องมี<b>จำนวนชิ้นที่ผลิต</b>ของแต่ละเดือน: ${can('production') ? 'อัปโหลดข้อมูลที่หน้า <a href="#/production">แผนผลิต vs ผลิตจริง</a> หรือ' : ''} กรอกในแท็บ <a href="#/energy?tab=month&y=${y}">ค่าพลังงานรายเดือน</a> ช่อง "ผลิต (ชิ้น)"</p>`
      : `<div class="en-tg en-sec-k">
          <div><small>SEC ปี ${y + 543} (เฉลี่ย)</small><b>${nf(cv(tot.mj / tot.pcs), d)} <span class="value-of">${unitTxt}/ชิ้น</span></b></div>
          <div><small>ปีฐาน ${tg ? tg.baselineYear + 543 : '–'}</small><b>${baseSec != null ? nf(cv(baseSec), d) : '–'}</b></div>
          <div><small>เป้าหมาย${tg ? ` (ลด ${nf(tg.reducePct, 1)}%)` : ''}</small><b>${goal != null ? nf(cv(goal), d) : '–'}</b></div>
          <div><small>เทียบปีฐาน</small><b class="${baseSec == null ? '' : tot.mj / tot.pcs <= goal ? 'good' : 'bad'}">${baseSec == null ? '–' : (pct(tot.mj / tot.pcs, baseSec) > 0 ? '+' : '') + nf(pct(tot.mj / tot.pcs, baseSec), 1) + '%'}</b></div>
        </div>
        <div class="en-chart sm"><canvas id="enSecChart" aria-label="กราฟ SEC รายเดือน"></canvas></div>
        <details class="en-sec-calc"><summary>ดูการคำนวณ SEC รายเดือน</summary>
          <div class="formula" style="margin:8px 0"><b>สูตร:</b> SEC = พลังงานรวม (ไฟฟ้า kWh × ${nf(C.K, 2)} + LPG kg × ${nf(C.L, 2)}) ÷ จำนวนชิ้นที่ผลิต${UNIT === 'kwh' ? ` · แสดงเป็น kWh เทียบเท่า (÷ ${nf(C.K, 2)})` : ''}${UNIT === 'toe' ? ' · หน่วย toe: SEC แสดงเป็น MJ/ชิ้น (ค่าต่อชิ้นเป็น toe เล็กมาก)' : ''}</div>
          <div class="table-wrap"><table class="table en-bill-t"><thead><tr><th>เดือน</th><th class="num">พลังงานรวม (${unitTxt})</th><th class="num">÷ ผลิต (ชิ้น)</th><th class="num">= SEC (${unitTxt}/ชิ้น)</th>
            <th class="num">ปีฐาน ${tg ? tg.baselineYear + 543 : ''}</th><th class="num">เทียบปีฐาน</th></tr></thead>
            <tbody>${withData.map((x) => { const b = base ? base.find((q) => q.ym.slice(5) === x.ym.slice(5)) : null, bs = b && b.sec != null ? b.sec : null, p = pct(x.sec, bs);
              return `<tr><th scope="row">${ymTh(x.ym)}</th><td class="num">${n0(cv(x.mj))}</td><td class="num">${x.pcs ? n0(x.pcs) + (x.live ? ' <span title="จากหน้าแผนผลิต (ยังไม่ได้บันทึก)">*</span>' : '') : '<span class="muted">ไม่มี</span>'}</td>
                <td class="num"><b>${x.sec != null ? nf(cv(x.sec), d) : '–'}</b></td><td class="num">${bs != null ? nf(cv(bs), d) : '–'}</td>
                <td class="num ${p == null ? '' : p <= -(tg ? tg.reducePct : 0) ? 'good' : p > 0 ? 'bad' : ''}">${p == null ? '–' : (p > 0 ? '+' : '') + nf(p, 1) + '%'}</td></tr>`; }).join('')}</tbody>
            <tfoot><tr><th>รวม</th><td class="num">${n0(cv(tot.mj))}</td><td class="num">${n0(tot.pcs)}</td><td class="num"><b>${nf(cv(tot.mj / tot.pcs), d)}</b></td><td class="num">${baseSec != null ? nf(cv(baseSec), d) : '–'}</td><td></td></tr></tfoot></table></div>
          ${live ? `<p class="row-sub" style="margin:6px 0 0">* จำนวนผลิตจากหน้าแผนผลิต vs ผลิตจริง (ยังไม่ได้บันทึกในข้อมูลพลังงาน)${canEdit() ? ' <button type="button" class="btn sm" id="enSavePcs">บันทึกจำนวนผลิตเหล่านี้</button>' : ''}</p>` : ''}
        </details>`;
    return `<div class="card card-pad en-sec"><div class="prj-sec-head"><h2>SEC — พลังงานต่อชิ้นผลิต ปี ${y + 543} (${unitTxt}/ชิ้น)</h2><span class="row-sub">ยิ่งต่ำยิ่งดี${goal != null ? ' · แท่งเขียว = ถึงเป้า · ส้ม = สูงกว่าเป้า' : ''}</span></div>${body}</div>`;
  }
  function drawSecChart(D, C, y, tg) {
    if (!document.getElementById('enSecChart')) return;
    const rows = secRows(D, C, y), base = tg ? secRows(D, C, tg.baselineYear) : null;
    const cv = C.scv, d = C.sd;
    const bt = base ? base.filter((x) => x.sec != null).reduce((o, x) => { o.mj += x.mj; o.pcs += x.pcs; return o; }, { mj: 0, pcs: 0 }) : null;
    const goal = bt && bt.pcs ? (bt.mj / bt.pcs) * (1 - tg.reducePct / 100) : null;
    const muted = cssVar('--muted') || '#6b7785', grid = cssVar('--border') || '#e3e8ee';
    const ds = [{ type: 'bar', label: `SEC ปี ${y + 543}`, data: rows.map((x) => (x.sec != null ? cv(x.sec) : null)), backgroundColor: rows.map((x) => (goal != null && x.sec > goal ? '#f59e0b' : '#3fbf73')),
      order: 3, barPercentage: 0.6, categoryPercentage: 0.8 }];
    if (base && base.some((x) => x.sec != null)) ds.push({ type: 'line', label: `ปีฐาน ${tg.baselineYear + 543}`, data: base.map((x) => (x.sec != null ? cv(x.sec) : null)), borderColor: '#64748b', backgroundColor: '#64748b',
      borderWidth: 1.6, borderDash: [3, 3], pointRadius: 2.5, tension: 0.2, spanGaps: true, order: 1 });
    if (goal != null) ds.push({ type: 'line', label: `เป้า ${nf(cv(goal), d)}`, data: MONTHS.map(() => cv(goal)), borderColor: '#dc2626', borderDash: [6, 4], borderWidth: 1.4, pointRadius: 0, order: 0 });
    draw('enSecChart', { data: { labels: MONTHS.slice(), datasets: ds },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } },
          tooltip: { filter: (c) => c.parsed.y != null, callbacks: { label: (c) => ` ${c.dataset.label}: ${nf(c.parsed.y, d)} ${C.secUnit}/ชิ้น`,
            afterBody: (it) => { const x = rows[it[0].dataIndex]; return x && x.sec != null ? `= ${n0(cv(x.mj))} ÷ ${n0(x.pcs)} ชิ้น${x.live ? ' (ยอดผลิตจากแผนผลิต)' : ''}` : ''; } } } },
        scales: { x: { grid: { display: false }, ticks: { color: muted } }, y: { beginAtZero: true, grid: { color: grid }, ticks: { color: muted, callback: (v) => nf(v, UNIT === 'kwh' ? 3 : 2) } } } } });
    const sb = document.getElementById('enSavePcs');
    if (sb) sb.onclick = async () => {
      const save = D.monthly.filter((r) => r.pcsLive && r.ym.startsWith(y + '-')).map((r) => ({ ym: r.ym, kwh: r.kwh, elecBaht: r.elecBaht, lpgKg: r.lpgKg, lpgBaht: r.lpgBaht, prodPcs: r.prodPcs, note: r.note || '' }));
      if (!save.length) return;
      sb.disabled = true;
      try { await api.energySaveMonths(save); toast(`บันทึกจำนวนผลิต ${save.length} เดือนแล้ว`); reload(); }
      catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); sb.disabled = false; }
    };
  }

  // รายละเอียดจากบิลค่าไฟ (นำเข้าจาก PDF/Excel): TOU, Solar, kW Demand, Power Factor, Ft
  const pfOf = (kw, kvar) => (kw > 0 && kvar != null ? kw / Math.sqrt(kw * kw + kvar * kvar) : null);
  function billDetailHtml(D, y) {
    const rows = D.monthly.filter((r) => r.ym.startsWith(y + '-') && [r.kwhOn, r.kwhOff, r.kwhHol, r.kwDemand, r.ftBaht, r.solarKwh, r.kvar].some((v) => v != null));
    if (!rows.length) {
      return canEdit() ? `<div class="card card-pad en-bill-empty"><b>รายละเอียดบิลค่าไฟ (On/Off-Peak, kW Demand, Ft, Power Factor, Solar)</b>
        <p class="row-sub" style="margin:4px 0 0">ยังไม่มีข้อมูล — กด <b>📥 นำเข้า Excel / PDF</b> ด้านบน แล้วเลือกไฟล์บิลค่าไฟ กฟภ. / Solar / LPG ระบบจะอ่านค่าให้</p></div>` : '';
    }
    const L = rows[rows.length - 1], pf = pfOf(L.kwDemand, L.kvar), ratio = L.kwDemand > 0 && L.kvar != null ? (L.kvar / L.kwDemand) * 100 : null;
    const share = (r) => (r.kwh > 0 && r.solarKwh != null ? (r.solarKwh / r.kwh) * 100 : null);
    const tou = (r) => { const t = (r.kwhOn || 0) + (r.kwhOff || 0) + (r.kwhHol || 0); return t ? `${nf(((r.kwhOn || 0) / t) * 100, 0)} / ${nf(((r.kwhOff || 0) / t) * 100, 0)} / ${nf(((r.kwhHol || 0) / t) * 100, 0)}` : '–'; };
    return `<div class="card card-pad en-bill"><div class="prj-sec-head"><h2>รายละเอียดบิลค่าไฟ ปี ${y + 543}</h2><span class="row-sub">ล่าสุด: ${ymTh(L.ym)}${(L.sources || []).length ? ' · จาก ' + L.sources.length + ' ไฟล์' : ''}</span></div>
      <div class="en-tg en-bill-k">
        <div><small>kW Demand (On-Peak)</small><b>${L.kwDemand != null ? n0(L.kwDemand) + ' kW' : '–'}</b></div>
        <div><small>Power Factor</small><b class="${pf == null ? '' : ratio > 61.97 ? 'bad' : 'good'}">${pf == null ? '–' : nf(pf, 2)}</b>
          <span class="row-sub">${ratio == null ? 'ไม่มีค่ากิโลวาร์' : `kVAR = ${nf(ratio, 0)}% ของ kW (เกณฑ์ กฟภ. ≤ 61.97%)`}</span></div>
        <div><small>Solar / ไฟฟ้ารวม</small><b>${share(L) == null ? '–' : nf(share(L), 1) + '%'}</b><span class="row-sub">${L.solarKwh != null ? n0(L.solarKwh) + ' kWh' : ''}</span></div>
        <div><small>ค่า Ft</small><b>${L.ftBaht != null ? n0(L.ftBaht) + ' ฿' : '–'}</b><span class="row-sub">${L.pfBaht ? 'ค่าเพาเวอร์แฟคเตอร์ ' + n2(L.pfBaht) + ' ฿' : 'ไม่มีค่าปรับเพาเวอร์แฟคเตอร์'}</span></div>
      </div>
      <div class="table-wrap"><table class="table en-bill-t"><thead><tr><th>เดือน</th><th class="num">On-Peak</th><th class="num">Off-Peak</th><th class="num">Holiday</th><th class="num">Solar</th><th class="num">On/Off/Hol %</th>
        <th class="num">kW Demand</th><th class="num">kVAR</th><th class="num">PF</th><th class="num">ค่า Ft (฿)</th><th class="num">ค่า PF (฿)</th><th class="num">VAT (฿)</th></tr></thead>
        <tbody>${rows.map((r) => { const p = pfOf(r.kwDemand, r.kvar); return `<tr><th scope="row">${ymTh(r.ym)}</th><td class="num">${n0(r.kwhOn)}</td><td class="num">${n0(r.kwhOff)}</td><td class="num">${n0(r.kwhHol)}</td>
          <td class="num">${n0(r.solarKwh)}</td><td class="num">${tou(r)}</td><td class="num">${n0(r.kwDemand)}</td><td class="num">${n0(r.kvar)}</td><td class="num">${p == null ? '–' : nf(p, 2)}</td>
          <td class="num">${n2(r.ftBaht)}</td><td class="num">${n2(r.pfBaht)}</td><td class="num">${n2(r.vatBaht)}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="row-sub" style="margin:6px 0 0">หน่วย kWh · ไฟฟ้ารวม = กฟภ. + Solar · ค่าไฟในตาราง/กราฟใช้ยอดก่อน VAT</p></div>`;
  }

  // ---------- รายงานพลังงานรวม (สำหรับรายงาน พพ.): kWh · MJ · toe · kW ----------
  // kW เฉลี่ย = kWh ÷ ชั่วโมงทั้งเดือน (วัน × 24) · kW Demand = ค่าสูงสุดจากบิล กฟภ.
  function reportRows(D, C, y) {
    const rows = C.rowsOf(y).filter((r) => C.mOf(r).has).sort((a, b) => a.ym.localeCompare(b.ym)).map((r) => {
      const m = C.mOf(r), h = hoursOf(r.ym), sol = Math.min(r.solarKwh || 0, r.kwh || 0);
      return { ym: r.ym, h, grid: (r.kwh || 0) - sol, solar: sol, kwh: r.kwh || 0, kwAvg: (r.kwh || 0) / h, kwDemand: r.kwDemand != null ? r.kwDemand : null,
        lpg: r.lpgKg || 0, mjE: m.e, mjL: m.l, mj: m.t, kwhEq: m.t / C.K, toe: m.t / MJ_PER_TOE, kwEq: m.t / C.K / h,
        pcs: r.prodPcs > 0 ? r.prodPcs : null, live: !!r.pcsLive, sec: m.sec, baht: (r.elecBaht || 0) + (r.lpgBaht || 0) };
    });
    const sum = (k) => rows.reduce((s, x) => s + (x[k] || 0), 0), H = sum('h');
    const pcs = rows.filter((x) => x.pcs), dm = rows.filter((x) => x.kwDemand != null).map((x) => x.kwDemand);
    const tot = { grid: sum('grid'), solar: sum('solar'), kwh: sum('kwh'), lpg: sum('lpg'), mjE: sum('mjE'), mjL: sum('mjL'), mj: sum('mj'), kwhEq: sum('kwhEq'), toe: sum('toe'), baht: sum('baht'),
      pcs: sum('pcs'), kwDemand: dm.length ? Math.max(...dm) : null };
    tot.kwAvg = H ? tot.kwh / H : null; tot.kwEq = H ? tot.kwhEq / H : null;
    const pm = pcs.reduce((s, x) => s + x.mj, 0);
    tot.sec = tot.pcs ? pm / tot.pcs : null;
    return { rows, tot };
  }
  function reportHtml(D, C, y) {
    const { rows, tot } = reportRows(D, C, y);
    if (!rows.length) return '';
    const cells = (x) => `<td class="num">${n0(x.grid)}</td><td class="num">${n0(x.solar)}</td><td class="num">${n0(x.kwh)}</td><td class="num">${nf(x.kwAvg, 1)}</td><td class="num">${x.kwDemand != null ? n0(x.kwDemand) : '–'}</td>
      <td class="num">${n0(x.lpg)}</td><td class="num">${n0(x.mjE)}</td><td class="num">${n0(x.mjL)}</td>
      <td class="num en-rp-hi">${n0(x.mj)}</td><td class="num en-rp-hi">${n0(x.kwhEq)}</td><td class="num en-rp-hi">${nf(x.toe, 3)}</td><td class="num en-rp-hi">${nf(x.kwEq, 1)}</td>
      <td class="num">${x.pcs ? n0(x.pcs) + (x.live ? '*' : '') : '–'}</td><td class="num">${x.sec != null ? nf(x.sec, 3) : '–'}</td><td class="num">${n0(x.baht)}</td>`;
    return `<div class="card card-pad en-rp"><div class="prj-sec-head"><h2>รายงานพลังงานรวม ปี ${y + 543} — kWh · MJ · toe · kW</h2>
        <button type="button" class="btn sm" id="enRpXl" title="ส่งออกตารางนี้เป็น Excel สำหรับกรอกรายงานการจัดการพลังงาน">⬇ Excel รายงาน</button></div>
      <p class="row-sub" style="margin:0 0 8px">ใช้กรอกรายงานส่งกรมพัฒนาพลังงานทดแทนและอนุรักษ์พลังงาน (พพ.) · 1 kWh = ${nf(C.K, 2)} MJ · LPG 1 kg = ${nf(C.L, 2)} MJ · 1 toe = ${n0(MJ_PER_TOE)} MJ · kW เฉลี่ย = kWh ÷ ชั่วโมงของเดือน</p>
      <div class="table-wrap"><table class="table en-bill-t en-rp-t">
        <thead><tr><th rowspan="2">เดือน</th><th colspan="5" class="grp">ไฟฟ้า</th><th class="grp">LPG</th><th colspan="2" class="grp">แปลงเป็น MJ</th><th colspan="4" class="grp en-rp-hi">พลังงานรวม (ไฟฟ้า + LPG)</th><th colspan="2" class="grp">การผลิต</th><th rowspan="2" class="num">ค่าพลังงาน (฿)</th></tr>
          <tr><th class="num">กฟภ. (kWh)</th><th class="num">Solar (kWh)</th><th class="num">รวม (kWh)</th><th class="num">kW เฉลี่ย</th><th class="num">kW Demand</th><th class="num">(kg)</th>
            <th class="num">ไฟฟ้า (MJ)</th><th class="num">LPG (MJ)</th><th class="num en-rp-hi">MJ</th><th class="num en-rp-hi">kWh เทียบเท่า</th><th class="num en-rp-hi">toe</th><th class="num en-rp-hi">kW เฉลี่ย</th>
            <th class="num">ผลิต (ชิ้น)</th><th class="num">SEC (MJ/ชิ้น)</th></tr></thead>
        <tbody>${rows.map((x) => `<tr><th scope="row">${ymTh(x.ym)}</th>${cells(x)}</tr>`).join('')}</tbody>
        <tfoot><tr><th>รวม ${rows.length} เดือน</th>${cells(tot)}</tr></tfoot></table></div>
      <p class="row-sub" style="margin:6px 0 0">แถวรวม: kW เฉลี่ย = เฉลี่ยทั้งช่วง · kW Demand = ค่าสูงสุดของปี${rows.some((x) => x.live) ? ' · * จำนวนผลิตจากหน้าแผนผลิต (ยังไม่ได้บันทึก)' : ''}</p></div>`;
  }
  async function exportReport(D, C, y) {
    const { rows, tot } = reportRows(D, C, y);
    const xn = (v, d) => (v === null || v === undefined || !isFinite(v) ? '' : Math.round(v * Math.pow(10, d || 0)) / Math.pow(10, d || 0));
    const row = (label, x) => ({ 'เดือน': label, 'ไฟฟ้า กฟภ. (kWh)': xn(x.grid), 'Solar (kWh)': xn(x.solar), 'ไฟฟ้ารวม (kWh)': xn(x.kwh), 'ไฟฟ้า kW เฉลี่ย': xn(x.kwAvg, 1), 'kW Demand สูงสุด': xn(x.kwDemand),
      'LPG (kg)': xn(x.lpg), 'ไฟฟ้า (MJ)': xn(x.mjE), 'LPG (MJ)': xn(x.mjL), 'พลังงานรวม (MJ)': xn(x.mj), 'พลังงานรวม (kWh เทียบเท่า)': xn(x.kwhEq), 'พลังงานรวม (toe)': xn(x.toe, 3),
      'พลังงานรวม kW เฉลี่ย': xn(x.kwEq, 1), 'ผลิต (ชิ้น)': xn(x.pcs), 'SEC (MJ/ชิ้น)': xn(x.sec, 4), 'ค่าพลังงาน (บาท)': xn(x.baht, 2) });
    return MFN.STOCK.exportXlsx(`รายงานพลังงาน-${y + 543}.xlsx`, [
      { name: `รายงานพลังงาน ${y + 543}`, widths: [12, 16, 13, 15, 13, 14, 12, 15, 14, 16, 18, 14, 16, 13, 13, 16], rows: rows.map((x) => row(ymTh(x.ym), x)).concat([row('รวม', tot)]) },
      { name: 'ค่าแปลงหน่วย', widths: [40, 16], rows: [['MJ ต่อ 1 kWh', C.K], ['MJ ต่อ 1 kg LPG', C.L], ['MJ ต่อ 1 toe', MJ_PER_TOE], ['kW เฉลี่ย', 'kWh ÷ (จำนวนวันของเดือน × 24 ชม.)'], ['kW Demand', 'ค่าสูงสุดจากบิล กฟภ. (แถวรวม = สูงสุดของปี)']]
        .map(([k, v]) => ({ 'รายการ': k, 'ค่า': v })) }]);
  }

  function targetHtml(tg, cmp, C, y) {
    if (!tg) {
      return `<h2 style="margin:0 0 6px">เป้าหมายลดพลังงาน ปี ${y + 543}</h2><p class="muted">ยังไม่ได้ตั้งเป้าหมายของปีนี้${canEdit() ? ` — ตั้งได้ที่แท็บ <a href="#/energy?tab=set&y=${y}">ตั้งค่า / เป้าหมาย</a>` : ''}</p>`;
    }
    const what = cmp.useSec ? 'SEC (พลังงานต่อชิ้น)' : 'พลังงานเฉลี่ยต่อเดือน';
    const show = (v) => (v === null ? '–' : cmp.useSec ? C.secTxt(v) : C.E(v));
    const pct = cmp.red === null ? 0 : Math.max(0, Math.min(100, (cmp.red / (tg.reducePct || 1)) * 100));
    return `<div class="prj-sec-head"><h2>เป้าหมาย: ลด ${nf(tg.reducePct, 1)}% จากปี ${tg.baselineYear + 543}</h2>${cmp.red === null ? '' : badge(cmp.ok ? { th: 'ถึงเป้า', tone: 'green' } : { th: 'ยังไม่ถึงเป้า', tone: 'amber' })}</div>
      <p class="row-sub" style="margin:0 0 10px">เทียบ ${esc(what)} เฉพาะเดือนที่มีข้อมูลทั้งสองปี (${cmp.now.n} เดือน)</p>
      <div class="en-tg">
        <div><small>ปีฐาน ${tg.baselineYear + 543}</small><b>${show(cmp.b)}</b></div>
        <div><small>เป้าหมาย</small><b>${show(cmp.goal)}</b></div>
        <div><small>ปี ${y + 543}</small><b class="${cmp.red === null ? '' : cmp.ok ? 'good' : 'bad'}">${show(cmp.c)}</b></div>
        <div><small>ลดได้จริง</small><b class="${cmp.red === null ? '' : cmp.ok ? 'good' : 'bad'}">${cmp.red === null ? '–' : (cmp.red >= 0 ? '' : '+') + nf(Math.abs(cmp.red), 1) + '%'}</b><span class="row-sub">${cmp.red !== null && cmp.red < 0 ? 'ใช้มากขึ้น' : ''}</span></div>
      </div>
      <div class="en-tg-bar" title="ทำได้ ${nf(pct, 0)}% ของเป้า"><i class="${cmp.ok ? 'ok' : ''}" style="width:${pct}%"></i></div>
      <div class="row-sub">ทำได้ ${nf(pct, 0)}% ของเป้าหมาย${tg.note ? ' · ' + esc(tg.note) : ''}</div>`;
  }

  // ============ ค่าพลังงานรายเดือน (กรอกทีละเดือน) ============
  async function tabMonth(box, D, C, y, view) {
    const edit = canEdit();
    const yms = MONTHS.map((_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
    const byYm = new Map(D.monthly.map((r) => [r.ym, r]));
    const fields = [['kwh', 'ไฟฟ้า (kWh)'], ['elecBaht', 'ค่าไฟ (บาท)'], ['lpgKg', 'LPG (kg)'], ['lpgBaht', 'ค่า LPG (บาท)'], ['prodPcs', 'ผลิต (ชิ้น)']];
    const inp = (ym, k, v) => `<input class="en-in" inputmode="decimal" data-ym="${ym}" data-k="${k}" value="${v === null || v === undefined ? '' : esc(String(v))}" ${edit ? '' : 'readonly'} aria-label="${esc(ymTh(ym) + ' ' + fields.find((f) => f[0] === k)[1])}">`;
    box.innerHTML = `<div class="card card-pad">
      <div class="prj-sec-head"><h2>ค่าพลังงานรายเดือน ปี ${y + 543}</h2>
        <div class="en-tools">${edit && can('production') ? '<button type="button" class="btn sm" id="enFill" title="รวมยอดผลิตจริงทุกสินค้าในแต่ละเดือน จากข้อมูลหน้าแผนผลิต">↻ เติมจำนวนผลิตจากแผนผลิต</button>' : ''}
        ${edit ? '<button type="button" class="btn primary" id="enSave">บันทึก</button>' : ''}</div></div>
      <p class="row-sub" style="margin:0 0 10px">แปลงหน่วย: 1 kWh = ${n2(C.K)} MJ · LPG 1 kg = ${n2(C.L)} MJ · SEC = พลังงานรวม ÷ จำนวนชิ้นที่ผลิต${edit ? ' · ลบค่าทั้งแถวแล้วกดบันทึก = ลบเดือนนั้น' : ''}</p>
      <div class="table-wrap en-tw"><table class="table en-grid">
        <thead><tr><th>เดือน</th>${fields.map((f) => `<th>${f[1]}</th>`).join('')}<th>MJ ไฟฟ้า</th><th>MJ LPG</th><th>รวม (${C.unitName()})</th><th>SEC</th><th>฿/kWh</th><th>฿/kg</th><th>หมายเหตุ</th></tr></thead>
        <tbody>${yms.map((ym) => { const r = byYm.get(ym) || {}; return `<tr data-row="${ym}" class="${ym > ymNow() ? 'en-future' : ''}"><th scope="row">${ymTh(ym)}${(r.sources || []).length
          ? ` <span class="en-src-ic" title="${esc('นำเข้าจาก: ' + r.sources.map((s) => s.file).join(', '))}">📄</span>` : ''}</th>
          ${fields.map((f) => `<td>${inp(ym, f[0], r[f[0]])}</td>`).join('')}
          <td class="num" data-o="e"></td><td class="num" data-o="l"></td><td class="num" data-o="t"></td><td class="num" data-o="sec"></td><td class="num" data-o="pk"></td><td class="num" data-o="pl"></td>
          <td><input class="en-in en-note" data-ym="${ym}" data-k="note" value="${esc(r.note || '')}" maxlength="200" ${edit ? '' : 'readonly'} aria-label="หมายเหตุ ${ymTh(ym)}"></td></tr>`; }).join('')}</tbody>
        <tfoot><tr><th>รวม</th>${fields.map((f) => `<td class="num" data-sum="${f[0]}"></td>`).join('')}<td class="num" data-sum="e"></td><td class="num" data-sum="l"></td><td class="num" data-sum="t"></td><td class="num" data-sum="sec"></td><td class="num" data-sum="pk"></td><td class="num" data-sum="pl"></td><td></td></tr></tfoot>
      </table></div>
      <p class="row-sub" id="enAutoNote" hidden style="margin:8px 0 0">ช่องสีเขียว = ระบบเติมจำนวนผลิตจากข้อมูลแผนผลิตให้ — ตรวจแล้วกด <b>บันทึก</b></p></div>`;
    const read = (ym) => {
      const o = { ym };
      box.querySelectorAll(`[data-ym="${ym}"]`).forEach((el) => { o[el.dataset.k] = el.dataset.k === 'note' ? el.value.trim() : num(el.value); });
      return o;
    };
    const recalc = () => {
      const tot = { kwh: 0, elecBaht: 0, lpgKg: 0, lpgBaht: 0, prodPcs: 0, e: 0, l: 0, t: 0, tPcs: 0 };
      yms.forEach((ym) => {
        const r = read(ym), m = C.mOf(r), tr = box.querySelector(`[data-row="${ym}"]`);
        const set = (k, v) => { tr.querySelector(`[data-o="${k}"]`).textContent = v; };
        set('e', m.has ? n0(m.e) : ''); set('l', m.has ? n0(m.l) : ''); set('t', m.has ? C.E(m.t, true) : '');
        set('sec', m.sec !== null && m.has ? nf(C.scv(m.sec), C.sd) : '');
        set('pk', r.kwh > 0 && r.elecBaht > 0 ? n2(r.elecBaht / r.kwh) : ''); set('pl', r.lpgKg > 0 && r.lpgBaht > 0 ? n2(r.lpgBaht / r.lpgKg) : '');
        ['kwh', 'elecBaht', 'lpgKg', 'lpgBaht', 'prodPcs'].forEach((k) => { tot[k] += r[k] || 0; });
        tot.e += m.e; tot.l += m.l; tot.t += m.t; if (r.prodPcs > 0) tot.tPcs += m.t;
      });
      const s = (k, v) => { box.querySelector(`[data-sum="${k}"]`).textContent = v; };
      ['kwh', 'elecBaht', 'lpgKg', 'lpgBaht', 'prodPcs'].forEach((k) => s(k, n0(tot[k])));
      s('e', n0(tot.e)); s('l', n0(tot.l)); s('t', C.E(tot.t, true));
      s('sec', tot.prodPcs ? nf(C.scv(tot.tPcs / tot.prodPcs), C.sd) : '');
      s('pk', tot.kwh ? n2(tot.elecBaht / tot.kwh) : ''); s('pl', tot.lpgKg ? n2(tot.lpgBaht / tot.lpgKg) : '');
    };
    recalc();
    box.querySelectorAll('.en-in').forEach((el) => el.addEventListener('input', () => { el.classList.remove('en-auto'); recalc(); }));
    if (!edit) return;
    // เติมจำนวนผลิตจริงจากข้อมูลแผนผลิต (รวมทุกสินค้า ในเดือนนั้น) — auto: เติมเฉพาะช่องที่ว่าง
    const fill = async (auto) => {
      const sums = await prodMonthly();
      if (!sums) { if (!auto) toast('ยังไม่มีข้อมูลแผนผลิต — อัปโหลดไฟล์ที่หน้า "แผนผลิต vs ผลิตจริง" ก่อน', 'err'); return; }
      let n = 0;
      sums.forEach((v, ym) => {
        if (!ym.startsWith(y + '-')) return;
        const el = box.querySelector(`[data-ym="${ym}"][data-k="prodPcs"]`);
        if (!el || (auto && el.value.trim())) return;
        if (num(el.value) !== Math.round(v)) { el.value = Math.round(v); el.classList.add('en-auto'); n++; }
      });
      if (n) { document.getElementById('enAutoNote').hidden = false; recalc(); }
      if (!auto) toast(n ? `เติมจำนวนผลิต ${n} เดือน — ตรวจแล้วกดบันทึก` : 'จำนวนผลิตตรงกับข้อมูลแผนผลิตแล้ว');
    };
    const fb = document.getElementById('enFill');
    if (fb) { fb.onclick = () => fill(false); fill(true); }
    document.getElementById('enSave').onclick = async (e) => {
      const save = [], del = [];
      for (const ym of yms) {
        const r = read(ym), empty = ['kwh', 'elecBaht', 'lpgKg', 'lpgBaht', 'prodPcs'].every((k) => r[k] === null) && !r.note;
        const bad = ['kwh', 'elecBaht', 'lpgKg', 'lpgBaht', 'prodPcs'].find((k) => r[k] !== null && r[k] < 0);
        if (bad) return toast(`${ymTh(ym)}: ค่าต้องไม่ติดลบ`, 'err');
        const old = byYm.get(ym);
        if (empty) { if (old) del.push(ym); continue; }
        const same = old && ['kwh', 'elecBaht', 'lpgKg', 'lpgBaht', 'prodPcs'].every((k) => (old[k] === null ? null : +old[k]) === r[k]) && (old.note || '') === r.note;
        if (!same) save.push(r);
      }
      if (!save.length && !del.length) return toast('ไม่มีข้อมูลที่เปลี่ยนแปลง');
      if (del.length && !confirm(`ลบข้อมูลเดือน ${del.map(ymTh).join(', ')} ?`)) return;
      e.target.disabled = true;
      try {
        await api.energySaveMonths(save);
        for (const ym of del) await api.energyDeleteMonth(ym);
        toast(`บันทึกแล้ว ${save.length} เดือน${del.length ? ` · ลบ ${del.length} เดือน` : ''}`);
        reload();
      } catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); e.target.disabled = false; }
    };
  }

  // ============ รายการกิจกรรม ============
  function tabActs(box, D, C, y) {
    const acts = D.activities.filter((a) => a.year === y);
    if (!acts.length) {
      box.innerHTML = `<div class="card empty">ยังไม่มีกิจกรรมประหยัดพลังงานในปี ${y + 543}${canEdit() ? ' — กด "+ เพิ่มกิจกรรม"' : ''}</div>`;
      return;
    }
    const tgt = (ac) => (UNIT !== 'kwh' ? C.E(ac.tMJ) : [ac.tk ? n0(ac.tk) + ' kWh' : '', ac.tl ? n0(ac.tl) + ' kg LPG' : ''].filter(Boolean).join(' + ') || '–');
    const got = (ac) => (!ac.res.length ? '<span class="muted">ยังไม่มีผล</span>' : UNIT !== 'kwh' ? C.E(ac.rMJ)
      : [ac.rk ? n0(ac.rk) + ' kWh' : '', ac.rl ? n0(ac.rl) + ' kg LPG' : ''].filter(Boolean).join(' + ') || '0');
    box.innerHTML = `<div class="card"><div class="table-wrap"><table class="table en-acts">
      <thead><tr><th>กิจกรรม</th><th>ผู้รับผิดชอบ</th><th>สถานะ</th><th>ความคืบหน้า</th><th>เป้าประหยัด / ปี</th><th>ผลประหยัดสะสม</th><th class="num">ลงทุน (฿)</th><th class="num">ประหยัด ฿/ปี</th><th>คืนทุน</th></tr></thead>
      <tbody>${acts.map((a) => { const ac = actCalc(a, C); return `<tr class="click" data-go="${esc(a.id)}">
        <td><a href="#/energy/${esc(a.id)}"><b>${esc(a.title)}</b></a><div class="row-sub">${esc(a.code || '')}${a.area ? ' · ' + esc(a.area) : ''}${a.machine ? ' · ' + esc(a.machine) : ''}</div></td>
        <td>${esc(a.ownerName || '–')}</td>
        <td>${badge(STATUS[a.status])}${ac.late ? ' ' + badge({ th: 'ช้ากว่าแผน', tone: 'red' }) : ''}</td>
        <td><span class="en-mini-bar" title="${a.progress}%"><i class="tone-${toneOf(a, ac)}" style="width:${a.progress}%"></i></span> <b>${a.progress}%</b></td>
        <td>${tgt(ac)}</td><td>${got(ac)}${ac.achieve !== null ? `<div class="row-sub">${nf(ac.achieve, 0)}% ของเป้า (เฉลี่ยต่อปี)</div>` : ''}</td>
        <td class="num">${ac.inv ? n0(ac.inv) : '–'}</td><td class="num">${ac.yearBaht ? n0(ac.yearBaht) : '–'}${ac.res.length ? '' : '<div class="row-sub">ตามเป้า</div>'}</td>
        <td>${payTxt(ac.payback)}</td></tr>`; }).join('')}</tbody></table></div></div>
      <p class="row-sub">เงินที่ประหยัด = หน่วยที่ประหยัด × ราคาเฉลี่ยต่อหน่วยของปี (จากค่าพลังงานรายเดือน) · คืนทุน = เงินลงทุน ÷ เงินที่ประหยัดต่อปี</p>`;
    box.querySelectorAll('[data-go]').forEach((tr) => tr.addEventListener('click', (e) => { if (!e.target.closest('a')) location.hash = '#/energy/' + tr.dataset.go; }));
  }

  // ============ Timeline (แผน vs จริง) ============
  function tabTimeline(box, D, C, y) {
    const acts = D.activities.filter((a) => a.year === y && (a.planStart || a.actStart))
      .sort((a, b) => (a.planStart || a.actStart).localeCompare(b.planStart || b.actStart));
    if (!acts.length) {
      box.innerHTML = `<div class="card empty">ยังไม่มีกิจกรรมที่ใส่วันที่ในปี ${y + 543}</div>`;
      return;
    }
    const rows = acts.map((a) => { const ac = actCalc(a, C); return {
      label: a.title, sub: `${a.code || ''} · ${a.ownerName || '-'} · ${ac.late ? 'ช้ากว่าแผน' : STATUS[a.status].th} · ${a.progress}%`,
      href: '#/energy/' + a.id, plan: [a.planStart, a.planEnd], act: [a.actStart, a.actEnd],
      open: (a.status === 'ACTIVE' || a.status === 'ON_HOLD') && !a.actEnd, tone: toneOf(a, ac) }; });
    // ขยายช่วงถ้ากิจกรรมคร่อมปี
    const ds = acts.flatMap((a) => [a.planStart, a.planEnd, a.actStart, a.actEnd]).filter(Boolean).sort();
    const from = ds[0] < `${y}-01-01` ? ds[0].slice(0, 8) + '01' : `${y}-01-01`;
    const last = ds[ds.length - 1] > `${y}-12-31` ? R.parse(ds[ds.length - 1]) : null;
    const to = last ? R.ymd(new Date(last.getFullYear(), last.getMonth() + 1, 0)) : `${y}-12-31`;
    box.innerHTML = `<div class="card card-pad"><div class="prj-sec-head"><h2>Timeline กิจกรรมประหยัดพลังงาน ปี ${y + 543}</h2>
      <span class="row-sub">แท่งเทา = แผน · แท่งสี = ทำจริง (เขียว เสร็จ · ฟ้า กำลังทำ · แดง ช้ากว่าแผน · ส้ม พักไว้)</span></div>
      ${MFN.gantt(rows, from, to, 'กิจกรรม')}</div>`;
  }

  // ============ ตั้งค่า: ค่าแปลงหน่วย + เป้าหมายรายปี ============
  function tabSettings(box, D, C, y, view) {
    const s = D.settings, edit = canEdit(), admin = isAdmin();
    const thisYear = new Date().getFullYear();
    box.innerHTML = `<div class="grid grid-2 en-g2">
      <form class="card card-pad form en-form" id="enSetF" novalidate>
        <h2 class="full-row" style="margin:0">ค่าแปลงหน่วยพลังงาน</h2>
        <div class="field"><label for="sK">ไฟฟ้า: MJ ต่อ 1 kWh</label><input id="sK" inputmode="decimal" value="${esc(String(s.mjPerKwh))}" ${admin ? '' : 'readonly'}></div>
        <div class="field"><label for="sL">LPG: MJ ต่อ 1 kg</label><input id="sL" inputmode="decimal" value="${esc(String(s.mjPerKgLpg))}" ${admin ? '' : 'readonly'}></div>
        <p class="row-sub full-row" style="margin:0">ค่ามาตรฐาน: ไฟฟ้า 3.6 MJ/kWh · LPG 50.22 MJ/kg (กรมพัฒนาพลังงานทดแทนและอนุรักษ์พลังงาน)${s.updatedBy ? ` · แก้ไขล่าสุดโดย ${esc(s.updatedBy)} ${fmt(s.updatedAt)}` : ''}${admin ? '' : ' · แก้ไขได้เฉพาะ Admin'}</p>
        ${admin ? '<div class="full-row"><button type="submit" class="btn primary">บันทึกค่าแปลงหน่วย</button> <button type="button" class="btn" id="sDef">ใช้ค่ามาตรฐาน</button></div>' : ''}
      </form>
      <div class="card card-pad"><h2 style="margin:0 0 8px">เป้าหมายลดพลังงานรายปี</h2>
        <div class="table-wrap"><table class="table"><thead><tr><th>ปี</th><th>ปีฐาน</th><th class="num">ลด (%)</th><th>หมายเหตุ</th>${edit ? '<th></th>' : ''}</tr></thead>
        <tbody>${D.targets.length ? [...D.targets].sort((a, b) => b.year - a.year).map((t) => `<tr><td>${t.year + 543}</td><td>${t.baselineYear + 543}</td><td class="num">${nf(t.reducePct, 1)}</td><td>${esc(t.note || '')}</td>
          ${edit ? `<td class="nowrap"><button type="button" class="btn sm" data-tedit="${t.year}">แก้ไข</button> <button type="button" class="icon-btn sm" data-tdel="${t.year}" aria-label="ลบเป้าหมายปี ${t.year + 543}">✕</button></td>` : ''}</tr>`).join('')
          : `<tr><td colspan="5" class="muted">ยังไม่ได้ตั้งเป้าหมาย</td></tr>`}</tbody></table></div>
        ${edit ? `<form class="form en-form en-tform" id="enTF" novalidate>
          <div class="field"><label for="tY">ปี (ค.ศ.)</label><input id="tY" type="number" min="2000" max="2100" value="${y}"></div>
          <div class="field"><label for="tB">ปีฐาน (ค.ศ.)</label><input id="tB" type="number" min="2000" max="2100" value="${y - 1}"></div>
          <div class="field"><label for="tP">ลดลง (%)</label><input id="tP" inputmode="decimal" placeholder="เช่น 5"></div>
          <div class="field"><label for="tN">หมายเหตุ</label><input id="tN" maxlength="200"></div>
          <div class="full-row"><button type="submit" class="btn primary">บันทึกเป้าหมาย</button></div>
          <p class="row-sub full-row" style="margin:0">ระบบเทียบ SEC (MJ/ชิ้น) ของปีนั้นกับปีฐาน เฉพาะเดือนที่มีข้อมูลทั้งสองปี — ถ้าไม่มีจำนวนผลิต จะเทียบพลังงานเฉลี่ยต่อเดือนแทน</p></form>` : ''}
      </div></div>`;
    const $ = (id) => document.getElementById(id);
    if (admin) {
      $('sDef').onclick = () => { $('sK').value = '3.6'; $('sL').value = '50.22'; };
      $('enSetF').onsubmit = async (e) => {
        e.preventDefault();
        const k = num($('sK').value), l = num($('sL').value);
        if (!(k > 0) || !(l > 0)) return toast('ค่าแปลงหน่วยต้องมากกว่า 0', 'err');
        try { await api.energySaveSettings({ mjPerKwh: k, mjPerKgLpg: l }); toast('บันทึกค่าแปลงหน่วยแล้ว'); reload(); }
        catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); }
      };
    }
    if (!edit) return;
    box.querySelectorAll('[data-tedit]').forEach((b) => b.addEventListener('click', () => {
      const t = D.targets.find((x) => x.year === Number(b.dataset.tedit));
      $('tY').value = t.year; $('tB').value = t.baselineYear; $('tP').value = t.reducePct; $('tN').value = t.note || ''; $('tP').focus();
    }));
    box.querySelectorAll('[data-tdel]').forEach((b) => b.addEventListener('click', async () => {
      const yy = Number(b.dataset.tdel);
      if (!confirm(`ลบเป้าหมายปี ${yy + 543}?`)) return;
      try { await api.energyDeleteTarget(yy); toast('ลบแล้ว'); reload(); } catch (ex) { toast('ลบไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    }));
    $('enTF').onsubmit = async (e) => {
      e.preventDefault();
      const yy = Number($('tY').value), b = Number($('tB').value), p = num($('tP').value);
      if (!(yy >= 2000 && yy <= 2100) || !(b >= 2000 && b <= 2100)) return toast('ปีไม่ถูกต้อง', 'err');
      if (b >= yy) return toast('ปีฐานต้องเป็นปีก่อนหน้าปีเป้าหมาย', 'err');
      if (p === null || p < 0 || p > 100) return toast('% ที่ต้องการลด ต้องอยู่ระหว่าง 0–100', 'err');
      try { await api.energySaveTarget({ year: yy, baselineYear: b, reducePct: p, note: $('tN').value.trim() }); toast(`บันทึกเป้าหมายปี ${yy + 543} แล้ว`); reload(); }
      catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    };
    void thisYear; void view;
  }

  // ============ เพิ่ม / แก้ไขกิจกรรม ============
  async function editModal(a, year, view) {
    const ppl = await people();
    const v = a || { year, status: 'PLANNED', progress: 0 };
    const opt = (o, sel) => `<option value="${esc(o.id)}" ${o.id === sel ? 'selected' : ''}>${esc(o.name)}</option>`;
    const meId = (ppl.find((p) => p.userId === user().userId) || {}).id || '';
    const ownerSel = a ? (v.ownerId || '') : meId;
    const m = modal(`<form class="card modal modal-wide" id="eaf" role="dialog" aria-modal="true" aria-labelledby="eat" novalidate><div class="card-pad form">
      <h2 id="eat" class="full-row" style="margin:0">${a ? 'แก้ไขกิจกรรม <span class="muted mono" style="font-size:14px;font-weight:400">' + esc(a.code || '') + '</span>' : 'เพิ่มกิจกรรมประหยัดพลังงาน'}</h2>
      <div class="field full"><label for="aT">ชื่อกิจกรรม <span class="req">*</span></label><input id="aT" maxlength="200" value="${esc(v.title || '')}" placeholder="เช่น เปลี่ยนหลอดไฟเป็น LED อาคารผลิต 1"></div>
      <div class="field"><label for="aY">ปีของกิจกรรม (ค.ศ.)</label><input id="aY" type="number" min="2000" max="2100" value="${v.year}"></div>
      <div class="field"><label for="aS">สถานะ</label><select id="aS">${Object.entries(STATUS).map(([k, o]) => `<option value="${k}" ${k === v.status ? 'selected' : ''}>${esc(o.th)}</option>`).join('')}</select></div>
      <div class="field"><label for="aO">ผู้รับผิดชอบ</label><select id="aO"><option value="">— เลือก —</option>${ppl.map((p) => opt(p, ownerSel)).join('')}
        ${a && !a.ownerId && a.ownerName ? `<option value="__keep" selected>${esc(a.ownerName)}</option>` : ''}</select></div>
      <div class="field"><label for="aP">ความคืบหน้า (%)</label><input id="aP" type="number" min="0" max="100" step="5" value="${v.progress || 0}"></div>
      <div class="field"><label for="aA">พื้นที่</label><input id="aA" maxlength="120" value="${esc(v.area || '')}" placeholder="เช่น อาคารผลิต 1"></div>
      <div class="field"><label for="aM">เครื่องจักร</label><input id="aM" maxlength="120" value="${esc(v.machine || '')}" placeholder="เช่น Air Compressor #2"></div>
      <div class="field"><label for="aPs">เริ่ม (แผน)</label><input id="aPs" type="date" value="${esc(v.planStart || '')}"></div>
      <div class="field"><label for="aPe">เสร็จ (แผน)</label><input id="aPe" type="date" value="${esc(v.planEnd || '')}"></div>
      <div class="field"><label for="aAs">เริ่ม (จริง)</label><input id="aAs" type="date" value="${esc(v.actStart || '')}"></div>
      <div class="field"><label for="aAe">เสร็จ (จริง)</label><input id="aAe" type="date" value="${esc(v.actEnd || '')}"></div>
      <div class="field"><label for="aK">เป้าประหยัดไฟฟ้า (kWh / ปี)</label><input id="aK" inputmode="decimal" value="${v.targetKwh ?? ''}"></div>
      <div class="field"><label for="aL">เป้าประหยัด LPG (kg / ปี)</label><input id="aL" inputmode="decimal" value="${v.targetLpgKg ?? ''}"></div>
      <div class="field"><label for="aI">เงินลงทุน (บาท)</label><input id="aI" inputmode="decimal" value="${v.investBaht ?? ''}"></div>
      <div class="field"><label>เป้าเทียบเป็น MJ / ปี</label><div class="en-calc" id="aMJ">–</div></div>
      <div class="field full"><label for="aD">รายละเอียด / วิธีการ</label><textarea id="aD" maxlength="4000" style="min-height:80px">${esc(v.detail || '')}</textarea></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="aOk">${a ? 'บันทึก' : 'เพิ่มกิจกรรม'}</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    let S = null;
    try { S = (await api.energyLoad()).settings; } catch (e) { S = { mjPerKwh: 3.6, mjPerKgLpg: 50.22 }; }
    const showMJ = () => { const k = num($('aK').value) || 0, l = num($('aL').value) || 0; $('aMJ').textContent = k || l ? `${n0(k * S.mjPerKwh + l * S.mjPerKgLpg)} MJ` : '–'; };
    ['aK', 'aL'].forEach((id) => $(id).addEventListener('input', showMJ)); showMJ();
    $('aS').addEventListener('change', () => { if ($('aS').value === 'DONE') { $('aP').value = 100; if (!$('aAe').value) $('aAe').value = R.today(); } });
    $('eaf').onsubmit = async (e) => {
      e.preventDefault();
      const title = $('aT').value.trim();
      if (title.length < 3) { $('aT').focus(); return toast('กรุณาใส่ชื่อกิจกรรม', 'err'); }
      const ps = $('aPs').value, pe = $('aPe').value, as = $('aAs').value, ae = $('aAe').value;
      if (ps && pe && pe < ps) return toast('วันเสร็จตามแผนต้องไม่ก่อนวันเริ่ม', 'err');
      if (as && ae && ae < as) return toast('วันเสร็จจริงต้องไม่ก่อนวันเริ่มจริง', 'err');
      const nums = { targetKwh: num($('aK').value), targetLpgKg: num($('aL').value), investBaht: num($('aI').value) };
      if (Object.values(nums).some((x) => x !== null && x < 0)) return toast('ตัวเลขต้องไม่ติดลบ', 'err');
      const prog = Math.max(0, Math.min(100, Math.round(num($('aP').value) || 0)));
      const ov = $('aO').value, owner = ppl.find((p) => p.id === ov);
      const rec = Object.assign({}, a || { results: [], photos: [], docs: [] }, nums, {
        title, year: Number($('aY').value) || year, status: $('aS').value, progress: prog,
        ownerId: ov === '__keep' ? null : owner ? owner.id : null, ownerName: ov === '__keep' ? a.ownerName : owner ? owner.name : '',
        area: $('aA').value.trim(), machine: $('aM').value.trim(), planStart: ps || null, planEnd: pe || null, actStart: as || null, actEnd: ae || null,
        detail: $('aD').value.trim() });
      const btn = $('aOk'); btn.disabled = true;
      try {
        const saved = await api.energySaveActivity(rec);
        m.close();
        toast(a ? 'บันทึกกิจกรรมแล้ว' : `เพิ่มกิจกรรม <b>${esc(saved.code || '')}</b> แล้ว`);
        if (a) reload(); else location.hash = '#/energy/' + saved.id;
      } catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); btn.disabled = false; }
    };
    void view;
  }

  // ============ หน้ารายละเอียดกิจกรรม ============
  async function detailPage(view, id) {
    const live = MFN.app.current();
    if (!view.querySelector('[data-en="' + id + '"]')) MFN.ui.showLoading(view);
    const D = await api.energyLoad();
    if (!live()) return;
    const a = D.activities.find((x) => x.id === id);
    if (!a) { view.innerHTML = '<div class="card empty">ไม่พบกิจกรรม หรือคุณไม่มีสิทธิ์เข้าถึง — <a href="#/energy?tab=act">กลับไปรายการ</a></div>'; return; }
    const C = calc(D), ac = actCalc(a, C), edit = canEdit();
    const photos = a.photos || [], before = photos.filter((p) => p.kind !== 'after'), after = photos.filter((p) => p.kind === 'after');
    const docs = a.docs || [];
    const info = (k, v) => `<div><dt>${esc(k)}</dt><dd>${v || '<span class="muted">–</span>'}</dd></div>`;
    const dual = (k, l) => [k ? n0(k) + ' kWh' : '', l ? n0(l) + ' kg LPG' : ''].filter(Boolean).join(' + ') || '0';
    view.innerHTML = `<div class="en" data-en="${esc(a.id)}">
      <div class="back-row"><a class="back" href="#/energy?tab=act&y=${a.year}">← กลับไปรายการกิจกรรม</a><a class="btn sm" href="#/energy?tab=timeline&y=${a.year}">Timeline ปี ${a.year + 543}</a></div>
      <div class="page-head"><div><div class="muted mono">${esc(a.code || '')} · ปี ${a.year + 543}</div>
        <div class="detail-title"><h1>${esc(a.title)}</h1>${badge(STATUS[a.status])}${ac.late ? ' ' + badge({ th: 'ช้ากว่าแผน', tone: 'red' }) : ''}</div>
        <p class="muted">ผู้รับผิดชอบ: ${esc(a.ownerName || '–')}${a.area ? ' · พื้นที่: ' + esc(a.area) : ''}${a.machine ? ' · เครื่องจักร: ' + esc(a.machine) : ''}</p></div>
        <div class="prj-head-tools">
          ${unitSeg()}
          ${edit ? '<button type="button" class="btn" id="aEdit">✎ แก้ไขกิจกรรม</button><button type="button" class="btn danger" id="aDel">ลบ</button>' : ''}</div></div>
      <div class="card prj-sum en-sum">
        <div class="prj-sum-prog"><div class="prj-prog big"><div class="prj-bar"><i class="act tone-${toneOf(a, ac)}" style="width:${a.progress}%"></i></div>
          <div class="prj-prog-txt"><span>ความคืบหน้า <b>${a.progress}%</b></span></div></div></div>
        <div><small>ตามแผน</small><b>${d2(a.planStart)} – ${d2(a.planEnd)}</b></div>
        <div><small>ทำจริง</small><b>${a.actStart ? d2(a.actStart) + ' – ' + (a.actEnd ? d2(a.actEnd) : 'ยังไม่เสร็จ') : 'ยังไม่เริ่ม'}</b></div>
      </div>
      <div class="kpis kpis-5 en-kpis">
        <div class="card kpi"><div class="label">เป้าประหยัด / ปี</div><div class="value value-sm">${C.E(ac.tMJ)}</div><div class="kpi-sub">${dual(ac.tk, ac.tl)}</div></div>
        <div class="card kpi"><div class="label">ประหยัดได้จริง (สะสม ${ac.res.length} เดือน)</div><div class="value value-sm good">${C.E(ac.rMJ)}</div><div class="kpi-sub">${dual(ac.rk, ac.rl)}${ac.achieve !== null ? ` · ${nf(ac.achieve, 0)}% ของเป้า` : ''}</div></div>
        <div class="card kpi"><div class="label">เงินลงทุน</div><div class="value value-sm">${ac.inv ? n0(ac.inv) + ' ฿' : '–'}</div></div>
        <div class="card kpi"><div class="label">ประหยัดเงิน / ปี</div><div class="value value-sm">${ac.yearBaht ? n0(ac.yearBaht) + ' ฿' : '–'}</div>
          <div class="kpi-sub">${ac.res.length ? 'จากผลจริงเฉลี่ย × 12' : 'ประมาณจากเป้า'} · สะสมแล้ว ${n0(ac.rBaht)} ฿</div></div>
        <div class="card kpi"><div class="label">ระยะคืนทุน</div><div class="value value-sm">${payTxt(ac.payback)}</div>
          <div class="kpi-sub">ราคาเฉลี่ย ${n2(ac.price.kwh)} ฿/kWh · ${n2(ac.price.lpg)} ฿/kg</div></div>
      </div>
      <div class="grid grid-2 en-g2">
        <div class="stack">
          <div class="card card-pad"><div class="prj-sec-head"><h2>ผลประหยัดรายเดือน</h2><span class="row-sub">บันทึกหลังทำกิจกรรมเสร็จ</span></div>
            <div class="en-chart sm"><canvas id="enResChart" aria-label="กราฟผลประหยัดรายเดือน"></canvas></div>
            <div class="table-wrap"><table class="table"><thead><tr><th>เดือน</th><th class="num">ไฟฟ้า (kWh)</th><th class="num">LPG (kg)</th><th class="num">${C.unitName()}</th><th class="num">บาท</th><th>หมายเหตุ</th>${edit ? '<th></th>' : ''}</tr></thead>
              <tbody>${ac.res.length ? [...ac.res].sort((x, y2) => x.ym.localeCompare(y2.ym)).map((r) => {
                const mj = (num(r.kwh) || 0) * C.K + (num(r.lpg) || 0) * C.L, bt = (num(r.kwh) || 0) * ac.price.kwh + (num(r.lpg) || 0) * ac.price.lpg;
                return `<tr><td>${ymTh(r.ym)}</td><td class="num">${n0(num(r.kwh) || 0)}</td><td class="num">${n0(num(r.lpg) || 0)}</td><td class="num">${C.E(mj, true)}</td><td class="num">${n0(bt)}</td><td>${esc(r.note || '')}</td>
                  ${edit ? `<td><button type="button" class="icon-btn sm" data-rdel="${esc(r.ym)}" aria-label="ลบผลเดือน ${ymTh(r.ym)}">✕</button></td>` : ''}</tr>`; }).join('')
                : `<tr><td colspan="7" class="muted">ยังไม่มีผลประหยัด</td></tr>`}</tbody></table></div>
            ${edit ? `<form class="en-rform" id="rF" novalidate>
              <label><span>เดือน</span><input id="rM" type="month" value="${ymNow()}" required></label>
              <label><span>ไฟฟ้า (kWh)</span><input id="rK" inputmode="decimal" placeholder="0"></label>
              <label><span>LPG (kg)</span><input id="rL" inputmode="decimal" placeholder="0"></label>
              <label class="wide"><span>หมายเหตุ</span><input id="rN" maxlength="200" placeholder="เช่น วัดจากมิเตอร์ย่อย"></label>
              <button type="submit" class="btn primary">+ บันทึกผล</button></form>
              <p class="row-sub" style="margin:6px 0 0">บันทึกเดือนเดิมซ้ำ = แก้ไขค่าของเดือนนั้น</p>` : ''}</div>
          <div class="card card-pad"><h2 style="margin:0 0 6px">รายละเอียด / วิธีการ</h2><p class="desc">${esc(a.detail) || '<span class="muted">–</span>'}</p>
            <dl class="info pm-info" style="margin:10px 0 0">${info('ผู้สร้าง', esc(a.createdByName || ''))}${info('แก้ไขล่าสุด', fmt(a.updatedAt))}</dl></div>
        </div>
        <div class="stack">
          ${['before', 'after'].map((k) => `<div class="card card-pad"><h2 style="margin:0 0 4px">รูป${k === 'before' ? 'ก่อน' : 'หลัง'}ทำกิจกรรม <span class="muted" style="font-weight:400;font-size:13px">(ไม่เกิน ${MAX_PHOTOS} รูป)</span></h2>
            ${edit ? `<div class="dropzone" id="ph_${k}_drop" tabindex="0" role="button">แตะเพื่อถ่าย/เลือกรูป</div><input type="file" id="ph_${k}_in" accept="image/*" multiple hidden>` : ''}
            <div class="thumbs prj-thumbs" id="ph_${k}">${edit ? '' : MFN.ui.thumbsHtml(k === 'before' ? before : after) || '<span class="muted">ยังไม่มีรูป</span>'}</div></div>`).join('')}
          ${edit ? '<button type="button" class="btn primary" id="phSave">บันทึกรูปภาพ</button>' : ''}
          <div class="card card-pad"><h2 style="margin:0 0 8px">เอกสาร (PDF)</h2>
            ${docs.length ? `<ul class="prj-docs">${docs.map((d, i) => `<li><button type="button" class="prj-doc" data-open="${i}"><span class="prj-pdf" aria-hidden="true">PDF</span><span><b>${esc(d.name)}</b>
              <small>${d.size ? (d.size >= 1048576 ? (d.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(d.size / 1024)) + ' KB') + ' · ' : ''}${esc(d.by || '')}${d.at ? ' · ' + fmt(d.at) : ''}</small></span></button>
              ${edit ? `<button type="button" class="icon-btn sm" data-rmdoc="${i}" aria-label="ลบเอกสาร">✕</button>` : ''}</li>`).join('')}</ul>` : '<p class="muted">ยังไม่มีเอกสาร</p>'}
            ${edit ? `<div class="prj-up"><button type="button" class="btn" id="dPick">📎 แนบไฟล์ PDF (ไม่เกิน ${MAX_DOC_MB} MB)</button><input type="file" id="dFile" accept="application/pdf,.pdf" hidden></div>` : ''}</div>
        </div>
      </div></div>`;
    const $ = (x) => document.getElementById(x);
    const save = async (patch, msg) => { await api.energySaveActivity(Object.assign({}, a, patch)); toast(msg); reload(); };
    view.querySelectorAll('[data-unit]').forEach((b) => b.addEventListener('click', () => { setUnit(b.dataset.unit); reload(); }));
    view.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', async () => {
      const w = window.open('', '_blank');
      try { const url = await api.projectDocUrl(docs[Number(b.dataset.open)]); if (w) w.location = url; else location.href = url; }
      catch (ex) { if (w) w.close(); toast('เปิดเอกสารไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    }));
    // กราฟผลประหยัดรายเดือน vs เป้าต่อเดือน (เป้าต่อปี ÷ 12)
    (async () => {
      try { await loadChart(); } catch (e) { return; }
      if (!view.isConnected || !$('enResChart')) return;
      const rs = [...ac.res].sort((x, y2) => x.ym.localeCompare(y2.ym));
      const conv = C.cv;
      const muted = cssVar('--muted') || '#6b7785';
      draw('enResChart', {
        data: { labels: rs.length ? rs.map((r) => ymTh(r.ym)) : ['–'], datasets: [
          { type: 'bar', label: `ประหยัดจริง (${C.unitName()})`, data: rs.map((r) => conv((num(r.kwh) || 0) * C.K + (num(r.lpg) || 0) * C.L)), backgroundColor: '#86e0a3', order: 2 },
          { type: 'line', label: 'เป้าต่อเดือน', data: (rs.length ? rs : [0]).map(() => conv(ac.tMJ / 12)), borderColor: '#dc2626', borderDash: [6, 4], borderWidth: 1.4, pointRadius: 0, order: 1 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } },
          tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${nf(c.parsed.y, C.ed)}` } } },
          scales: { x: { grid: { display: false }, ticks: { color: muted } }, y: { beginAtZero: true, ticks: { color: muted, callback: (v) => nf(v, Number.isInteger(v) ? 0 : 2) } } } }
      });
    })();
    if (!edit) {
      MFN.ui.fillThumbs($('ph_before'), before); MFN.ui.fillThumbs($('ph_after'), after);
      return;
    }
    $('aEdit').onclick = () => editModal(a, a.year, view);
    $('aDel').onclick = async () => {
      if (!confirm(`ลบกิจกรรม "${a.title}" ? (ลบแล้วกู้คืนไม่ได้)`)) return;
      try { await api.energyDeleteActivity(a.id); toast('ลบกิจกรรมแล้ว'); location.hash = `#/energy?tab=act&y=${a.year}`; }
      catch (ex) { toast('ลบไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    };
    // ผลประหยัดรายเดือน
    $('rF').onsubmit = async (e) => {
      e.preventDefault();
      const ym = $('rM').value, k = num($('rK').value), l = num($('rL').value);
      if (!/^\d{4}-\d{2}$/.test(ym)) return toast('กรุณาเลือกเดือน', 'err');
      if (k === null && l === null) return toast('กรุณาใส่ผลประหยัด kWh หรือ kg LPG', 'err');
      if ((k || 0) < 0 || (l || 0) < 0) return toast('ตัวเลขต้องไม่ติดลบ', 'err');
      const results = ac.res.filter((r) => r.ym !== ym).concat([{ ym, kwh: k || 0, lpg: l || 0, note: $('rN').value.trim() }]).sort((x, y2) => x.ym.localeCompare(y2.ym));
      try { await save({ results }, `บันทึกผลเดือน ${ymTh(ym)} แล้ว`); } catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    };
    view.querySelectorAll('[data-rdel]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm(`ลบผลประหยัดเดือน ${ymTh(b.dataset.rdel)}?`)) return;
      try { await save({ results: ac.res.filter((r) => r.ym !== b.dataset.rdel) }, 'ลบแล้ว'); } catch (ex) { toast('ลบไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    }));
    // รูปก่อน / หลัง
    const pick = {};
    ['before', 'after'].forEach((k) => {
      pick[k] = MFN.ui.photoPicker({ drop: $(`ph_${k}_drop`), input: $(`ph_${k}_in`), thumbs: $(`ph_${k}`), list: k === 'before' ? before : after, max: MAX_PHOTOS, side: 1280 });
    });
    $('phSave').onclick = async (e) => {
      if (pick.before.busy() || pick.after.busy()) return toast('รอรูปอัปโหลดให้เสร็จก่อน', 'err');
      e.target.disabled = true;
      const list = pick.before.list().map((p) => Object.assign({}, p, { kind: 'before' })).concat(pick.after.list().map((p) => Object.assign({}, p, { kind: 'after' })));
      try { await save({ photos: list }, 'บันทึกรูปภาพแล้ว'); } catch (ex) { toast('บันทึกรูปไม่สำเร็จ: ' + esc(ex.message), 'err'); e.target.disabled = false; }
    };
    // เอกสาร PDF
    view.querySelectorAll('[data-rmdoc]').forEach((b) => b.addEventListener('click', async () => {
      const d = docs[Number(b.dataset.rmdoc)];
      if (!confirm(`ลบเอกสาร "${d.name}"?`)) return;
      try { await save({ docs: docs.filter((x) => x !== d) }, 'ลบเอกสารแล้ว'); } catch (ex) { toast('ลบไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    }));
    const pk = $('dPick'), fi = $('dFile');
    pk.onclick = () => fi.click();
    fi.onchange = async () => {
      const f = fi.files[0]; fi.value = '';
      if (!f) return;
      if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) return toast('แนบได้เฉพาะไฟล์ PDF', 'err');
      if (f.size > MAX_DOC_MB * 1048576) return toast(`ไฟล์ใหญ่เกิน ${MAX_DOC_MB} MB`, 'err');
      if (docs.length >= 20) return toast('แนบเอกสารได้ไม่เกิน 20 ไฟล์', 'err');
      pk.disabled = true; pk.textContent = 'กำลังอัปโหลด…';
      try {
        const d = await api.uploadProjectDoc(f);
        await save({ docs: docs.concat(Object.assign(d, { at: new Date().toISOString(), by: user().name })) }, 'แนบเอกสารแล้ว');
      } catch (ex) { toast('แนบไฟล์ไม่สำเร็จ: ' + esc(ex.message), 'err'); pk.disabled = false; pk.textContent = `📎 แนบไฟล์ PDF (ไม่เกิน ${MAX_DOC_MB} MB)`; }
    };
  }

  // ============ นำเข้า Excel / PDF → ตรวจ/แก้ → Convert → เทียบค่าเดิม → บันทึก → Dashboard ============
  // อ่านไฟล์ใน browser เท่านั้น (ไม่อัปโหลด ไม่เก็บไฟล์) · บิลสแกน/ถ่ายรูปใช้ OCR — ต้องตรวจตัวเลขกับภาพก่อนบันทึก
  const IMP_F = [
    // [key, label, กลุ่ม: e = ไฟฟ้า, l = LPG, p = ผลิต]
    ['kwh', 'ไฟฟ้ารวม (kWh)', 'e'], ['elecBaht', 'ค่าไฟ ก่อน VAT (บาท)', 'e'], ['kwhOn', 'On-Peak (kWh)', 'e'], ['kwhOff', 'Off-Peak (kWh)', 'e'],
    ['kwhHol', 'Holiday (kWh)', 'e'], ['solarKwh', 'Solar (kWh)', 'e'], ['solarBaht', 'ค่า Solar (บาท, รวมในค่าไฟแล้ว)', 'e'], ['kwDemand', 'kW Demand', 'e'], ['ftBaht', 'ค่า Ft (บาท)', 'e'],
    ['kvar', 'กิโลวาร์ (kVAR)', 'e'], ['pfBaht', 'ค่าเพาเวอร์แฟคเตอร์ (บาท)', 'e'], ['vatBaht', 'VAT (บาท)', 'e'],
    ['lpgKg', 'LPG (kg)', 'l'], ['lpgBaht', 'ค่า LPG (บาท)', 'l'], ['prodPcs', 'ผลิต (ชิ้น)', 'p']
  ];
  const IMP_GROUP = { pea: 'e', solar: 'e', solarTech: 'e', lpg: 'l', lpgLog: 'l' };
  function importModal(D, C) {
    let opt = { cylKg: 48, density: 0.54 };
    try { opt = Object.assign(opt, JSON.parse(localStorage.getItem('mfn.energy.impOpt') || '{}')); } catch (e) { /* ค่าเริ่มต้น */ }
    const m = modal(`<div class="card modal modal-xwide en-imp" role="dialog" aria-modal="true" aria-labelledby="eit"><div class="card-pad">
      <div class="prj-sec-head"><h2 id="eit" style="margin:0">นำเข้าค่าพลังงานจาก Excel / PDF</h2><button type="button" class="icon-btn" data-close aria-label="ปิด">✕</button></div>
      <ol class="en-steps"><li class="on" data-step="1">1. เลือกไฟล์</li><li data-step="2">2. ตรวจ/แก้ค่าที่อ่านได้</li><li data-step="3">3. เทียบค่าเดิม แล้วบันทึก</li></ol>
      <div id="eiBody"></div></div></div>`);
    const body = () => document.getElementById('eiBody');
    const step = (n) => document.querySelectorAll('.en-steps li').forEach((li) => li.classList.toggle('on', +li.dataset.step <= n));
    let sources = [];

    // ---------- 1. เลือกไฟล์ ----------
    const stepFiles = () => {
      step(1);
      body().innerHTML = `
        <label class="dropzone en-drop" id="eiDrop" tabindex="0">📎 ลากไฟล์มาวาง หรือแตะเพื่อเลือก (เลือกได้หลายไฟล์)
          <small>Excel (.xlsx) · PDF บิลค่าไฟ กฟภ. (ไฟล์จากระบบ หรือสแกน/ถ่ายรูป) · ใบแจ้งหนี้/รายงาน Solar · ใบแจ้งหนี้ LPG</small>
          <input type="file" id="eiFile" accept=".xlsx,.xls,.xlsm,.pdf,application/pdf" multiple hidden></label>
        <ul class="en-files" id="eiList"></ul>
        <div class="en-opts"><label>LPG 1 ถัง = <input id="eiCyl" inputmode="decimal" value="${esc(String(opt.cylKg))}"> kg</label>
          <label>LPG 1 ลิตร = <input id="eiDen" inputmode="decimal" value="${esc(String(opt.density))}"> kg</label>
          <span class="row-sub">ใช้แปลงบิลที่เป็น "ถัง" หรือ "ลิตร" เป็นกิโลกรัม</span></div>
        <p class="row-sub" style="margin:8px 0 0">🔒 ไฟล์ถูกอ่านในเครื่องนี้เท่านั้น ไม่อัปโหลดและไม่เก็บไว้ในระบบ · บิลที่เป็นภาพสแกนจะอ่านด้วย OCR (ครั้งแรกใช้เวลาโหลดประมาณ 10–30 วินาที)</p>
        <div class="form-foot"><span class="row-sub" id="eiMsg"></span><button type="button" class="btn" data-close>ยกเลิก</button><button type="button" class="btn primary" id="eiRead" disabled>อ่านไฟล์</button></div>`;
      let files = [];
      const inp = document.getElementById('eiFile'), drop = document.getElementById('eiDrop');
      const show = () => {
        document.getElementById('eiList').innerHTML = files.map((f, i) => `<li><span>${/\.pdf$/i.test(f.name) ? '📄' : '📊'} ${esc(f.name)}</span><small>${Math.max(1, Math.round(f.size / 1024))} KB</small>
          <button type="button" class="icon-btn sm" data-rm="${i}" aria-label="เอาไฟล์ออก">✕</button></li>`).join('');
        document.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); files.splice(+b.dataset.rm, 1); show(); }));
        document.getElementById('eiRead').disabled = !files.length;
      };
      const add = (list) => {
        [...list].forEach((f) => {
          if (!/\.(xlsx|xls|xlsm|pdf)$/i.test(f.name)) return toast(`ข้าม ${esc(f.name)} — รองรับเฉพาะ Excel และ PDF`, 'err');
          if (f.size > 20 * 1048576) return toast(`${esc(f.name)} ใหญ่เกิน 20 MB`, 'err');
          if (!files.some((x) => x.name === f.name && x.size === f.size)) files.push(f);
        });
        show();
      };
      inp.onchange = () => { add(inp.files); inp.value = ''; };
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); add(e.dataTransfer.files); });
      drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
      document.getElementById('eiRead').onclick = async (e) => {
        const cyl = num(document.getElementById('eiCyl').value), den = num(document.getElementById('eiDen').value);
        if (!(cyl > 0) || !(den > 0)) return toast('ค่าแปลงหน่วย LPG ต้องมากกว่า 0', 'err');
        opt = { cylKg: cyl, density: den };
        try { localStorage.setItem('mfn.energy.impOpt', JSON.stringify(opt)); } catch (ex) { /* ไม่เป็นไร */ }
        e.target.disabled = true;
        const msg = document.getElementById('eiMsg');
        try {
          sources = await MFN.ENIMP.readFiles(files, opt, (s) => { msg.textContent = s; });
          if (!document.getElementById('eiBody')) return;   // ปิดหน้าต่างไปแล้ว
          stepReview();
        } catch (ex) { toast('อ่านไฟล์ไม่สำเร็จ: ' + esc(ex.message), 'err'); e.target.disabled = false; msg.textContent = ''; }
      };
    };

    // ---------- 2. ตรวจ/แก้ค่าที่อ่านได้ ----------
    const stepReview = () => {
      step(2);
      const K = MFN.ENIMP.KINDS;
      const fieldsOf = (s) => {
        const g = IMP_GROUP[s.kind];
        return IMP_F.filter(([k, , fg]) => (g ? fg === g : s.kind === 'table' ? s[k] != null : fg !== 'p'));
      };
      body().innerHTML = `<p class="row-sub" style="margin:0 0 8px">ตรวจตัวเลขที่อ่านได้ แก้ได้ทุกช่อง · เลือกเดือนที่จะบันทึก · ติ๊กออกรายการที่ไม่ต้องการ · ค่าไฟใช้ยอด <b>ก่อน VAT</b></p>
        <div class="en-srcs">${sources.map((s, i) => `<div class="en-src ${s.use ? '' : 'off'}" data-i="${i}">
          <div class="en-src-head">
            <label class="en-use"><input type="checkbox" data-use ${s.use ? 'checked' : ''} ${['water', 'unknown'].includes(s.kind) && !fieldsOf(s).length ? 'disabled' : ''}> ใช้</label>
            <span class="badge tone-${s.kind === 'pea' ? 'blue' : s.kind.startsWith('solar') ? 'amber' : s.kind.startsWith('lpg') ? 'green' : s.kind === 'table' ? 'gray' : 'red'}">${esc(K[s.kind] || s.kind)}</span>
            <b class="en-fn" title="${esc(s.file)}">${esc(s.file)}</b>
            <label class="en-ym">เดือน <input type="month" data-ym value="${esc(s.ym || '')}"></label>
            ${(s.thumbs || []).length ? '<button type="button" class="btn sm" data-img>🖼 ดูภาพบิล</button>' : ''}
          </div>
          ${s.info ? `<div class="row-sub">${esc(s.info)}</div>` : ''}
          ${(s.warn || []).length ? `<div class="en-warn">⚠️ ${s.warn.map(esc).join(' · ')}</div>` : ''}
          ${['water'].includes(s.kind) ? '' : `<div class="en-src-grid">${(fieldsOf(s).length ? fieldsOf(s) : IMP_F.filter((f) => f[2] !== 'p')).map(([k, label]) =>
            `<label><span>${esc(label)}</span><input inputmode="decimal" data-k="${k}" value="${s[k] == null ? '' : esc(String(s[k]))}"></label>`).join('')}</div>`}
          <div class="en-img" hidden>${(s.thumbs || []).map((u) => `<img src="${u}" alt="ภาพบิล ${esc(s.file)}">`).join('')}</div>
        </div>`).join('') || '<p class="muted">ไม่มีข้อมูลที่อ่านได้</p>'}</div>
        <div class="form-foot"><button type="button" class="btn" id="eiBack">← เลือกไฟล์ใหม่</button><button type="button" class="btn primary" id="eiConv">Convert →</button></div>`;
      body().querySelectorAll('.en-src').forEach((el) => {
        const s = sources[+el.dataset.i];
        const u = el.querySelector('[data-use]');
        if (u) u.onchange = () => { s.use = u.checked; el.classList.toggle('off', !s.use); };
        el.querySelector('[data-ym]').onchange = (e) => { s.ym = e.target.value || null; };
        el.querySelectorAll('[data-k]').forEach((x) => x.addEventListener('input', () => { s[x.dataset.k] = x.value.trim() === '' ? null : num(x.value); }));
        const ib = el.querySelector('[data-img]');
        if (ib) ib.onclick = () => { const box = el.querySelector('.en-img'); box.hidden = !box.hidden; ib.textContent = box.hidden ? '🖼 ดูภาพบิล' : '🖼 ซ่อนภาพ'; };
      });
      document.getElementById('eiBack').onclick = stepFiles;
      document.getElementById('eiConv').onclick = () => {
        const used = sources.filter((s) => s.use);
        if (!used.length) return toast('ยังไม่ได้เลือกรายการที่จะใช้', 'err');
        const noYm = used.find((s) => !s.ym);
        if (noYm) return toast(`โปรดเลือกเดือนของ ${esc(noYm.file)}`, 'err');
        const bad = used.find((s) => IMP_F.some(([k]) => s[k] != null && (!isFinite(s[k]) || (k !== 'ftBaht' && s[k] < 0))));
        if (bad) return toast(`ตัวเลขไม่ถูกต้องใน ${esc(bad.file)}`, 'err');
        stepCompare(MFN.ENIMP.aggregate(sources));
      };
    };

    // ---------- 3. เทียบค่าเดิม vs ค่าใหม่ → เลือก ทับ / บวกเพิ่ม / ข้าม → บันทึก ----------
    const stepCompare = (agg) => {
      step(3);
      const byYm = new Map(D.monthly.map((r) => [r.ym, r]));
      const mj = (r) => (r ? (r.kwh || 0) * C.K + (r.lpgKg || 0) * C.L : 0);
      const cell = (o, nw, k, d) => {
        const a = o ? o[k] : null, b = nw[k];
        const show = (v) => (v == null ? '–' : nf(v, d || 0));
        return `<td class="num">${show(a)}</td><td class="num ${b != null && a != null && Math.abs(a - b) > 0.005 ? 'en-chg' : ''}">${b == null ? '<span class="muted">–</span>' : show(b)}</td>`;
      };
      body().innerHTML = `<p class="row-sub" style="margin:0 0 8px">เดือนที่มีข้อมูลอยู่แล้ว ให้เลือกว่าจะ <b>ทับ</b> (ใช้ค่าใหม่), <b>บวกเพิ่ม</b> (เช่น บิลอีกมิเตอร์ / Solar ของเดือนเดียวกัน) หรือ <b>ข้าม</b> · ทับเฉพาะกลุ่มที่มีในไฟล์ (นำเข้าเฉพาะ LPG จะไม่ลบค่าไฟเดิม)</p>
        <div class="table-wrap"><table class="table en-cmp"><thead>
          <tr><th rowspan="2">เดือน</th><th colspan="2">ไฟฟ้า (kWh)</th><th colspan="2">ค่าไฟ ก่อน VAT</th><th colspan="2">LPG (kg)</th><th colspan="2">ค่า LPG</th><th colspan="2">รวม (MJ)</th><th rowspan="2">ทำอย่างไร</th></tr>
          <tr><th>เดิม</th><th>ใหม่</th><th>เดิม</th><th>ใหม่</th><th>เดิม</th><th>ใหม่</th><th>เดิม</th><th>ใหม่</th><th>เดิม</th><th>ใหม่</th></tr></thead>
          <tbody>${agg.map((a) => { const o = byYm.get(a.ym); return `<tr data-ym="${a.ym}"><th scope="row">${ymTh(a.ym)}<div class="row-sub">${a.files.length} ไฟล์</div></th>
            ${cell(o, a, 'kwh')}${cell(o, a, 'elecBaht', 2)}${cell(o, a, 'lpgKg')}${cell(o, a, 'lpgBaht', 2)}
            <td class="num">${o ? n0(mj(o)) : '–'}</td><td class="num">${n0(mj(Object.assign({}, o && !a.hasElec ? { kwh: o.kwh } : {}, o && !a.hasLpg ? { lpgKg: o.lpgKg } : {}, a)))}</td>
            <td>${o ? `<select data-act aria-label="การบันทึกเดือน ${ymTh(a.ym)}"><option value="">— เลือก —</option><option value="replace">ทับด้วยค่าใหม่</option><option value="add">บวกเพิ่มกับค่าเดิม</option><option value="skip">ข้าม (ไม่บันทึก)</option></select>`
              : '<span class="badge tone-green">เพิ่มใหม่</span>'}</td></tr>`; }).join('')}</tbody></table></div>
        <div class="form-foot"><button type="button" class="btn" id="eiBack2">← กลับไปแก้ค่า</button><button type="button" class="btn primary" id="eiSave">บันทึก และดู Dashboard</button></div>`;
      document.getElementById('eiBack2').onclick = stepReview;
      document.getElementById('eiSave').onclick = async (e) => {
        const plan = [];
        for (const a of agg) {
          const tr = body().querySelector(`tr[data-ym="${a.ym}"]`), sel = tr.querySelector('[data-act]');
          const act = sel ? sel.value : 'replace';
          if (!act) { sel.focus(); return toast(`เลือกวิธีบันทึกของเดือน ${ymTh(a.ym)}`, 'err'); }
          if (act !== 'skip') plan.push(mergeMonth(byYm.get(a.ym), a, act));
        }
        if (!plan.length) return toast('ไม่มีเดือนที่จะบันทึก', 'err');
        e.target.disabled = true;
        try {
          await api.energySaveMonths(plan);
          m.close();
          toast(`นำเข้าแล้ว ${plan.length} เดือน`);
          const last = plan.map((r) => r.ym).sort().pop();
          location.hash = `#/energy?tab=dash&y=${last.slice(0, 4)}`;
          if (location.hash === `#/energy?tab=dash&y=${last.slice(0, 4)}`) reload();
        } catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); e.target.disabled = false; }
      };
    };
    stepFiles();
    void m;
  }
  // รวมค่าที่นำเข้ากับค่าเดิมของเดือน: replace = ใช้ค่าใหม่ (เฉพาะกลุ่มที่มีในไฟล์) · add = บวกกับค่าเดิม (kW Demand ใช้ค่าสูงสุด)
  function mergeMonth(old, a, act) {
    const r = { ym: a.ym };
    ['kwh', 'elecBaht', 'lpgKg', 'lpgBaht', 'prodPcs', 'note'].concat(MFN.ENIMP.ELEC, ['kwDemand']).forEach((k) => { r[k] = old && old[k] != null ? old[k] : null; });
    r.note = (old && old.note) || '';
    const kindsE = ['pea', 'solar', 'solarTech', 'table'], kindsL = ['lpg', 'lpgLog', 'table'];
    let srcs = (old && old.sources) || [];
    const put = (keys, has) => {
      if (!has) return;
      keys.forEach((k) => {
        if (act === 'add') r[k] = a[k] == null ? r[k] : k === 'kwDemand' ? Math.max(r[k] || 0, a[k]) : Math.round(((r[k] || 0) + a[k]) * 100) / 100;
        else r[k] = a[k] == null ? null : a[k];
      });
    };
    if (act === 'replace') {
      if (a.hasElec) srcs = srcs.filter((s) => !kindsE.includes(s.kind) || s.kind === 'table' && s.lpgKg != null);
      if (a.hasLpg) srcs = srcs.filter((s) => !kindsL.includes(s.kind) || s.kind === 'table' && s.kwh != null);
    }
    put(MFN.ENIMP.ELEC.concat(['kwDemand']), a.hasElec);
    put(MFN.ENIMP.LPG, a.hasLpg);
    put(['prodPcs'], a.hasProd);
    r.sources = srcs.filter((s) => !a.files.some((f) => f.file === s.file)).concat(a.files).slice(-30);
    return r;
  }

  // ============ Export Excel ============
  async function exportYear(D, C, y) {
    const xn = (v, d) => (v === null || v === undefined || !isFinite(v) ? '' : Math.round(v * Math.pow(10, d || 0)) / Math.pow(10, d || 0));
    const months = D.monthly.filter((r) => r.ym.startsWith(y + '-'));
    const acts = D.activities.filter((a) => a.year === y);
    const sheets = [
      { name: `พลังงานรายเดือน ${y + 543}`, widths: [10, 14, 14, 12, 14, 14, 14, 14, 16, 12, 10, 10, 30], rows: months.map((r) => { const m = C.mOf(r); return {
        'เดือน': ymTh(r.ym), 'ไฟฟ้า (kWh)': xn(r.kwh), 'ค่าไฟ (บาท)': xn(r.elecBaht, 2), 'LPG (kg)': xn(r.lpgKg), 'ค่า LPG (บาท)': xn(r.lpgBaht, 2), 'ผลิต (ชิ้น)': xn(r.prodPcs),
        'MJ ไฟฟ้า': xn(m.e), 'MJ LPG': xn(m.l), 'MJ รวม': xn(m.t), 'toe รวม': xn(m.t / MJ_PER_TOE, 3), 'kW เฉลี่ย (ไฟฟ้า)': xn((r.kwh || 0) / hoursOf(r.ym), 1), 'SEC (MJ/ชิ้น)': xn(m.sec, 4), '฿/kWh': r.kwh > 0 ? xn(r.elecBaht / r.kwh, 2) : '', '฿/kg': r.lpgKg > 0 ? xn(r.lpgBaht / r.lpgKg, 2) : '',
        'On-Peak (kWh)': xn(r.kwhOn), 'Off-Peak (kWh)': xn(r.kwhOff), 'Holiday (kWh)': xn(r.kwhHol), 'Solar (kWh)': xn(r.solarKwh), 'kW Demand': xn(r.kwDemand), 'kVAR': xn(r.kvar),
        'Power Factor': xn(pfOf(r.kwDemand, r.kvar), 3), 'ค่า Ft (บาท)': xn(r.ftBaht, 2), 'ค่าเพาเวอร์แฟคเตอร์ (บาท)': xn(r.pfBaht, 2), 'VAT ค่าไฟ (บาท)': xn(r.vatBaht, 2),
        'นำเข้าจากไฟล์': (r.sources || []).map((s) => s.file).join(', '), 'หมายเหตุ': r.note || '' }; }) },
      { name: 'กิจกรรม', widths: [13, 40, 18, 18, 18, 14, 10, 12, 12, 12, 12, 14, 14, 14, 14, 14, 14, 14, 16, 50], rows: acts.map((a) => { const ac = actCalc(a, C); return {
        'เลขที่': a.code || '', 'กิจกรรม': a.title, 'พื้นที่': a.area, 'เครื่องจักร': a.machine, 'ผู้รับผิดชอบ': a.ownerName, 'สถานะ': (ac.late ? 'ช้ากว่าแผน / ' : '') + STATUS[a.status].th,
        'ความคืบหน้า (%)': a.progress, 'เริ่ม (แผน)': a.planStart ? R.parse(a.planStart) : '', 'เสร็จ (แผน)': a.planEnd ? R.parse(a.planEnd) : '',
        'เริ่ม (จริง)': a.actStart ? R.parse(a.actStart) : '', 'เสร็จ (จริง)': a.actEnd ? R.parse(a.actEnd) : '',
        'เป้า kWh/ปี': xn(ac.tk), 'เป้า kg LPG/ปี': xn(ac.tl), 'เป้า MJ/ปี': xn(ac.tMJ), 'ผลจริง kWh': xn(ac.rk), 'ผลจริง kg LPG': xn(ac.rl), 'ผลจริง MJ': xn(ac.rMJ),
        'เงินลงทุน (บาท)': xn(ac.inv, 2), 'ประหยัด บาท/ปี': xn(ac.yearBaht, 2), 'คืนทุน (ปี)': xn(ac.payback, 2), 'รายละเอียด': a.detail }; }) },
      { name: 'ผลประหยัดรายเดือน', widths: [13, 40, 10, 12, 12, 14, 30], rows: acts.flatMap((a) => (a.results || []).map((r) => ({
        'เลขที่': a.code || '', 'กิจกรรม': a.title, 'เดือน': ymTh(r.ym), 'ไฟฟ้า (kWh)': xn(num(r.kwh)), 'LPG (kg)': xn(num(r.lpg)),
        'MJ': xn((num(r.kwh) || 0) * C.K + (num(r.lpg) || 0) * C.L), 'หมายเหตุ': r.note || '' }))) },
      { name: 'เป้าหมาย & ค่าแปลงหน่วย', widths: [30, 18], rows: [['MJ ต่อ 1 kWh', C.K], ['MJ ต่อ 1 kg LPG', C.L], ['MJ ต่อ 1 toe', MJ_PER_TOE]].concat(D.targets.map((t) => [`เป้าปี ${t.year + 543}: ลด % จากปี ${t.baselineYear + 543}`, t.reducePct]))
        .map(([k, v]) => ({ 'รายการ': k, 'ค่า': v })) }
    ];
    await MFN.STOCK.exportXlsx(`พลังงาน-${y + 543}.xlsx`, sheets);
  }
})();

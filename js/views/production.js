// หน้าแผนผลิต vs ผลิตจริง (#/production): ข้อมูลจาก Rolling Plan ของ Factory Entertainment
// ข้อมูลตั้งต้นมาจาก js/data/production.js (MFN.PRODUCTION_DATA) หรือจากการนำเข้าไฟล์ Excel บนหน้านี้
(function () {
  const V = (MFN.views = MFN.views || {});
  const { esc } = MFN.ui;

  const DAY = 86400000;
  const CHART_JS = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js';
  const XLSX_JS = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
  const SHIFTS = [['480', '1 กะ', 480], ['660', '1 กะ + OT 3 ชม.', 660], ['960', '2 กะ', 960], ['1140', '2 กะ + OT 3 ชม.', 1140]];

  const serialToISO = (s) => new Date(Date.UTC(1899, 11, 30) + Math.round(s) * DAY).toISOString().slice(0, 10);
  const prevDay = (iso) => new Date(Date.parse(iso + 'T00:00:00Z') - DAY).toISOString().slice(0, 10);
  const fmt = (n) => Math.round(n).toLocaleString('th-TH');
  const fmtDate = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
  const fmtDateLong = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  const scripts = {};
  function loadScript(src) {
    if (!scripts[src]) scripts[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('โหลดไลบรารีไม่สำเร็จ: ' + src));
      document.head.appendChild(s);
    });
    return scripts[src];
  }

  // ---------- ข้อมูล ----------
  // products: [{code, group, name, days: Map(iso -> {plan, prod})}]
  let DATA = null;
  let saved = null; // { uploadedAt, uploadedBy } เมื่อข้อมูลมาจากฐานข้อมูลของระบบ
  function loadFromRolling(src) {
    DATA = {
      start: serialToISO(src.meta.start),
      end: serialToISO(src.meta.end),
      exportedAt: src.meta.exportedAt ? serialToISO(src.meta.exportedAt) : '',
      products: src.products.map((p) => ({
        code: p.c, group: p.g, name: p.n,
        days: new Map(p.d.map(([s, plan, prod]) => [serialToISO(s), { plan, prod }])),
      })),
    };
  }

  // อ่านชีต "FG Rolling" จากไฟล์ Excel ที่ export จาก Rolling Plan
  function parseWorkbook(buf) {
    const wb = XLSX.read(buf, { type: 'array', sheets: ['FG Rolling'] });
    const ws = wb.Sheets['FG Rolling'];
    if (!ws) throw new Error('ไม่พบชีต "FG Rolling" ในไฟล์');
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    const meta = {};
    for (const r of rows.slice(0, 6)) if (r && r[0]) meta[r[0]] = r[1];
    const hi = rows.findIndex((r) => r && r[0] === 'Product Group' && r[1] === 'FG Item Code');
    if (hi < 0) throw new Error('ไม่พบหัวตาราง Product Group / FG Item Code');
    const h = rows[hi];
    const ix = (k) => h.indexOf(k);
    const iG = ix('Product Group'), iC = ix('FG Item Code'), iN = ix('FG Product Name'), iD = ix('Date'), iP = ix('Plan'), iA = ix('Production');
    const map = new Map();
    for (const r of rows.slice(hi + 1)) {
      if (!r || !r[iC] || typeof r[iD] !== 'number') continue;
      let p = map.get(r[iC]);
      if (!p) map.set(r[iC], (p = { c: r[iC], g: r[iG], n: r[iN], d: [] }));
      const plan = +r[iP] || 0, prod = +r[iA] || 0;
      if (plan || prod) p.d.push([r[iD], plan, prod]);
    }
    if (!map.size) throw new Error('ไม่พบข้อมูลสินค้าในไฟล์');
    const dates = rows.slice(hi + 1).map((r) => r && r[iD]).filter((v) => typeof v === 'number');
    return {
      meta: {
        start: typeof meta['Start Date'] === 'number' ? meta['Start Date'] : Math.min(...dates),
        end: typeof meta['End Date'] === 'number' ? meta['End Date'] : Math.max(...dates),
        exportedAt: typeof meta['Exported At'] === 'number' ? meta['Exported At'] : null,
      },
      products: [...map.values()],
    };
  }

  // ---------- สถานะหน้า (คงไว้เมื่อสลับไปหน้าอื่นแล้วกลับมา) ----------
  // groups / products: ค่าที่เลือก; Set ว่าง = ทั้งหมด
  // pie = กราฟวงกลมของรายการผลิตรายวัน: mode แบ่งตาม status/group · pick = ชิ้นที่เลือกดู (null = ทั้งหมด) · pickDay = วันที่ของ pick
  const state = { groups: new Set(), products: new Set(), from: '', to: '', mode: 'daily', sort: 'plan', skuDay: '', pie: { mode: 'status', pick: null, pickDay: '' } };
  const X = {}; // ข้อมูลที่แสดงอยู่ล่าสุดของแต่ละกราฟ/ตาราง (ใช้ตอน Export Excel)
  let root = null;
  const charts = {};
  const $ = (id) => root.querySelector('#pd-' + id);

  const groups = () => [...new Set(DATA.products.map((p) => p.group))].sort((a, b) => a.localeCompare(b, 'th'));
  const productsInGroup = () => DATA.products.filter((p) => !state.groups.size || state.groups.has(p.group));
  const selectedProducts = () => { const l = productsInGroup(); return state.products.size ? l.filter((p) => state.products.has(p.code)) : l; };
  const isSingle = () => state.products.size === 1;
  // ตั้งแต่วันที่ export เป็นต้นไป ระบบ Rolling Plan ใส่ "Production" = แผน (ค่าคาดการณ์) จึงนับยอดจริงเฉพาะก่อนวันที่ export
  const isActualDay = (d) => !DATA.exportedAt || d < DATA.exportedAt;
  function dateList(from, to) {
    const out = [];
    for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += DAY) out.push(new Date(t).toISOString().slice(0, 10));
    return out;
  }
  // ---------- Capacity ----------
  // 1) สินค้าที่มีข้อมูลในไฟล์ "Cap เครื่องแพ็ค.xlsx" (ชีต SAสินค้าใหม่23_Mvg7_Desc): ใช้ Capacity ของเครื่องแพ็ค
  //    เก็บเป็น Capacity ต่อ 8 ชม. แล้วคิดตามเวลาทำงานที่เลือก (ชิ้น/นาที × นาทีทำงาน)
  // 2) สินค้าอื่น (เช่น Crust AFD / Pan / Cheese ที่ไม่เข้าเครื่องแพ็ค): P90 ของยอดผลิตในวันที่มีการผลิต
  // ผลิตเฉลี่ยไม่นับวันที่ยอดเกิน 3 เท่าของ Capacity (วันที่บันทึกยอดก้อนเดียว) · ผลิตน้อยกว่า 5 วัน = ข้อมูลน้อย
  const PACK_CAP_8H = {
    'FPS358-AF100C': ['Auto Top Seal / Sami Auto', 38400], 'FPS479-AF100A': ['Auto Top Seal / Sami Auto', 38400], 'FPS371-AF090C': ['Auto Top Seal / Sami Auto', 38400],
    'FWR315-AF080C': ['Pinlo # 7', 24960], 'FWR325-AF078C': ['Pinlo # 7', 24960], 'FWR486-AF078A': ['Pinlo # 7', 24960], 'FPZ482-AF115A': ['Pinlo # 7', 24480],
    'FPW472-AD110A': ['Pinlo # 4', 28800], 'FPM483-AF085A': ['Pinlo # 7', 24960], 'FPB492-AD095A': ['', 38400], 'FBD487-AF070A': ['Pinlo # 3', 24960],
    'FCH392-AF012A': ['', 24960], 'FRT338-AF116B': ['Pinlo # 6', 24960], 'FRT394-AF110B': ['Pinlo # 6', 24960], 'FSW427-AF110A': ['Pinlo # 6', 24480],
    'FSW438-AF110A': ['Pinlo # 6', 28800], 'FRT435-AF090A': ['Pinlo # 5', 24960], 'FRT434-AF090A': ['Pinlo # 5', 24960], 'FRT436-AF095A': ['Pinlo # 5', 24960],
    'FRT437-AF075A': ['Pinlo # 5', 38400], 'FRT470-AF100A': ['Pinlo # 5', 24960], 'FRT484-AF085A': ['Pinlo # 5', 24960],
  };
  const CAP_MIN_DAYS = 5;
  function capacityOf(values) {
    const v = values.filter((x) => x > 0).sort((a, b) => a - b);
    if (!v.length) return null;
    const k = (v.length - 1) * 0.9, lo = Math.floor(k), a = v[lo], b = v[Math.min(lo + 1, v.length - 1)];
    const cap = Math.round(a + (b - a) * (k - lo)); // = PERCENTILE.INC ของ Excel
    return Object.assign(avgPart(v, cap), { src: 'p90', cap, k, lo, a, b, frac: k - lo });
  }
  // ผลิตเฉลี่ยในวันที่ผลิต (ไม่นับวันที่เกิน 3 × Capacity) และ % Utilization
  function avgPart(v, cap) {
    const norm = v.filter((x) => x <= 3 * cap);
    const sum = norm.reduce((s, x) => s + x, 0), avg = norm.length ? sum / norm.length : 0;
    return { avg, sum, nNorm: norm.length, days: v.length, util: cap ? avg / cap : 0, few: v.length < CAP_MIN_DAYS, excluded: v.filter((x) => x > 3 * cap) };
  }
  // Capacity ของสินค้า 1 ตัว: เครื่องแพ็ค (ถ้ามีข้อมูล) ไม่งั้น P90 · workMin = นาทีทำงานต่อวันที่เลือก
  function productCapacity(code, values, workMin, workLabel) {
    const pk = PACK_CAP_8H[code];
    const p90 = capacityOf(values);
    if (!pk) return p90;
    const v = values.filter((x) => x > 0).sort((a, b) => a - b);
    const perMin = pk[1] / 480, cap = Math.round(perMin * workMin);
    return Object.assign(avgPart(v, cap), { src: 'machine', cap, machine: pk[0] || 'เครื่องแพ็ค (ไฟล์ไม่ระบุชื่อเครื่อง)', cap8: pk[1], perMin, workMin, workLabel,
      p90: p90 ? p90.cap : null, few: false });
  }
  const capSource = (c) => (!c ? '' : c.src === 'machine' ? 'เครื่องแพ็ค ' + c.machine : 'ผลิตได้จริง (P90)');
  // คำอธิบายสูตร Capacity / Utilization พร้อมตัวเลขจริง (ใช้ในการ์ด KPI และ tooltip ของตาราง)
  function capFormula(c, html) {
    const B = html ? (s) => '<strong>' + s + '</strong>' : (s) => s, BR = html ? '<br>' : '\n';
    let head;
    if (c.src === 'machine') {
      head = [
        B('1) Capacity/วัน = Capacity ของเครื่องแพ็ค') + ' (ไฟล์ Cap เครื่องแพ็ค.xlsx)',
        '• ' + c.machine + ': ' + fmt(c.cap8) + ' ชิ้น / 8 ชม. (480 นาที) = ' + (Math.round(c.perMin * 100) / 100) + ' ชิ้น/นาที',
        '• เวลาทำงาน ' + c.workLabel + ' = ' + fmt(c.workMin) + ' นาที → ' + (Math.round(c.perMin * 100) / 100) + ' × ' + fmt(c.workMin) + ' = ' + B(fmt(c.cap) + ' ชิ้น/วัน'),
        c.p90 != null ? '• เทียบ: ยอดที่ไลน์ทำได้จริง (P90) = ' + fmt(c.p90) + ' ชิ้น/วัน' : '',
      ];
    } else {
      const r1 = c.lo + 1, r2 = Math.min(c.lo + 2, c.days);
      head = [
        B('1) Capacity/วัน = P90 ของยอดผลิตในวันที่มีการผลิต') + ' (ไม่มีข้อมูลเครื่องแพ็คของสินค้านี้)',
        '• มีการผลิต ' + c.days + ' วัน → เรียงยอดผลิตจากน้อยไปมาก',
        '• ตำแหน่ง P90 = (' + c.days + ' − 1) × 0.9 = ' + c.k.toFixed(1) + ' → อยู่ระหว่างวันลำดับที่ ' + r1 + ' (' + fmt(c.a) + ')' +
          (r2 !== r1 ? ' กับลำดับที่ ' + r2 + ' (' + fmt(c.b) + ')' : ''),
        '• Capacity = ' + fmt(c.a) + (r2 !== r1 && c.frac ? ' + (' + fmt(c.b) + ' − ' + fmt(c.a) + ') × ' + c.frac.toFixed(1) : '') + ' = ' + B(fmt(c.cap) + ' ชิ้น/วัน'),
      ];
    }
    const lines = head.concat([
      B('2) ผลิตเฉลี่ย/วันที่ผลิต') + ' = ' + fmt(c.sum) + ' ÷ ' + c.nNorm + ' วัน = ' + B(fmt(c.avg) + ' ชิ้น'),
      c.excluded.length ? '• ไม่นับ ' + c.excluded.length + ' วันที่ยอดเกิน 3 × Capacity (' + fmt(3 * c.cap) + '): ' + c.excluded.map(fmt).join(', ') + ' (บันทึกยอดก้อนเดียว)' : '• ไม่มีวันที่ยอดผิดปกติ (เกิน 3 × Capacity)',
      B('3) % Utilization') + ' = ' + fmt(c.avg) + ' ÷ ' + fmt(c.cap) + ' = ' + B((c.util * 100).toFixed(1) + '%') +
        (c.few ? ' (ผลิตน้อยกว่า ' + CAP_MIN_DAYS + ' วัน ตัวเลขยังไม่น่าเชื่อถือ)' : ''),
    ]);
    return lines.filter(Boolean).join(BR);
  }
  const utilPill = (c) => (!c ? '<span class="muted">–</span>' : c.few ? '<span class="muted" title="ผลิตน้อยกว่า ' + CAP_MIN_DAYS + ' วัน">ข้อมูลน้อย</span>'
    : '<span class="pill ' + (c.util >= 0.9 ? 'low' : 'ok') + '">' + (c.util * 100).toFixed(0) + '%</span>');

  const TEMPLATE = `
  <div class="prod">
    <div class="prod-head">
      <div>
        <h1>แผนผลิต vs ผลิตจริง</h1>
        <div class="prod-source" id="pd-source"></div>
      </div>
      <div>
        <button type="button" class="btn primary" id="pd-exportAll">Export Excel ทั้งหมด</button>
        <button type="button" class="btn" id="pd-importBtn">อัปเดตจากไฟล์ Excel</button>
        <input type="file" id="pd-fileInput" accept=".xlsx" hidden>
      </div>
    </div>

    <div class="card prod-filters">
      <div class="field"><span class="lbl">Product Group</span><div class="ms" id="pd-groupMs"></div></div>
      <div class="field"><span class="lbl">สินค้า</span><div class="ms" id="pd-productMs"></div></div>
      <div class="field"><label for="pd-fromDate">ตั้งแต่วันที่</label><input type="date" id="pd-fromDate"></div>
      <div class="field"><label for="pd-toDate">ถึงวันที่</label><input type="date" id="pd-toDate"></div>
    </div>

    <div class="section-tools"><button type="button" class="btn sm" data-export="kpi">Excel ตัวเลขสรุป</button></div>
    <section class="kpis">
      <div class="card kpi"><div class="label">แผนผลิตรวม</div><div class="value" id="pd-kPlan">–</div><div class="note" id="pd-kDays"></div></div>
      <div class="card kpi"><div class="label">ผลิตจริงรวม</div><div class="value" id="pd-kActual">–</div><div class="note">ช่วงวันที่ที่เลือก</div></div>
      <div class="card kpi"><div class="label">% ผลิตได้ตามแผน</div><div class="value" id="pd-kPct">–</div><div class="note">ผลิตจริง ÷ แผนผลิต</div></div>
      <div class="card kpi"><div class="label">ส่วนต่าง (ผลิต − แผน)</div><div class="value" id="pd-kVar">–</div><div class="note" id="pd-kMiss"></div></div>
    </section>

    <section class="kpis">
      <div class="card kpi"><div class="label">ค่าเฉลี่ยแผนผลิตต่อวัน</div><div class="value" id="pd-kAvgPlan">–</div><div class="note" id="pd-kAvgPlanNote"></div></div>
      <div class="card kpi"><div class="label">ค่าเฉลี่ยยอดผลิตได้ต่อวัน</div><div class="value" id="pd-kAvgProd">–</div><div class="note" id="pd-kAvgProdNote"></div></div>
      <div class="card kpi">
        <div class="label">Takt time ต่อชิ้น</div><div class="value" id="pd-kTakt">–</div>
        <div class="note" id="pd-kTaktNote"></div>
        <div class="note takt-input"><label for="pd-shifts">เวลาทำงาน</label>
          <select id="pd-shifts">${SHIFTS.map(([v, l, m]) => `<option value="${v}">${l} (${fmt(m)} นาที)</option>`).join('')}</select></div>
      </div>
      <div class="card kpi"><div class="label">ยอดที่ควรผลิตได้ตาม Takt time</div><div class="value" id="pd-kTaktOut">–</div><div class="note" id="pd-kTaktOutNote"></div></div>
    </section>

    <section class="kpis">
      <div class="card kpi"><div class="label">Capacity ต่อวัน (กำลังผลิตที่ทำได้จริง)</div><div class="value" id="pd-kCap">–</div><div class="note" id="pd-kCapNote"></div></div>
      <div class="card kpi"><div class="label">% Utilization (ผลิตเฉลี่ย ÷ Capacity)</div><div class="value" id="pd-kUtil">–</div><div class="note" id="pd-kUtilNote"></div></div>
    </section>

    <section class="card" id="pd-daySection">
      <div class="chart-head">
        <div><h2 id="pd-dayTitle">รายการผลิต</h2><div class="sub" id="pd-daySub">เลือกวันที่ หรือคลิกแท่งในกราฟ "จำนวน SKU ต่อวัน" ด้านล่าง เพื่อดูว่าวันนั้นผลิตสินค้าอะไรบ้าง</div></div>
        <div class="tools">
          <div class="field"><label for="pd-skuDay">วันที่</label><input type="date" id="pd-skuDay"></div>
          <button type="button" class="btn sm" data-export="day">Excel</button>
        </div>
      </div>
      <div class="day-pie" id="pd-dayPieWrap">
        <div class="day-pie-head"><div class="seg" id="pd-pieMode" role="group" aria-label="แบ่งกราฟวงกลมตาม">
          <button type="button" data-pie="status">ตามสถานะ</button><button type="button" data-pie="group">ตาม Group</button></div>
          <span class="sub">คลิกชิ้นในกราฟ (หรือรายการด้านข้าง) เพื่อดูทีละกลุ่ม · คลิกซ้ำเพื่อดูทั้งหมด</span></div>
        <div class="day-pie-body"><div class="day-pie-box" id="pd-dayPie" aria-label="กราฟวงกลมรายการผลิตของวันที่เลือก"></div>
          <ul class="day-pie-legend" id="pd-pieLegend"></ul></div>
      </div>
      <div class="day-kpis" id="pd-dayKpis"></div>
      <div class="day-filter" id="pd-dayFilter" hidden></div>
      <div class="table-scroll day-scroll"><table class="day-table">
        <thead><tr><th>สินค้า</th><th>Group</th><th>แผนผลิต</th><th>ผลิตจริง</th><th>ส่วนต่าง</th><th>สถานะ</th>
          <th class="src" title="ประมาณจากวันที่มีแผนของสินค้านี้ที่ใกล้ที่สุด (±60 วัน)">นำแผนวันที่มาผลิต*</th></tr></thead>
        <tbody id="pd-dayBody"></tbody>
      </table></div>
      <div class="sub foot">* ระบบ Rolling Plan ไม่ได้บันทึกว่านำแผนวันไหนมาผลิต จึงประมาณจากวันที่มีแผนของสินค้านั้นที่ใกล้ที่สุด (ภายใน ±60 วัน) ถ้าไม่มีแผนในช่วงนั้นจะขึ้น "ไม่มีข้อมูล"</div>
    </section>

    <section class="card mt">
      <div class="chart-head">
        <div><h2 id="pd-chartTitle">แผนผลิต vs ผลิตจริง</h2><div class="sub" id="pd-chartSub"></div></div>
        <div class="tools">
          <div class="seg" role="group" aria-label="มุมมองกราฟ">
            <button type="button" class="on" data-mode="daily">รายวัน</button><button type="button" data-mode="cumulative">สะสม</button>
          </div>
          <button type="button" class="btn sm" data-export="daily">Excel</button>
        </div>
      </div>
      <div class="month-days" id="pd-monthDays"></div>
      <div class="chart-box"><canvas id="pd-chart" aria-label="กราฟแผนผลิตเทียบผลิตจริง"></canvas></div>
    </section>

    <section class="card mt">
      <div class="chart-head"><div><h2>จำนวน SKU ต่อวัน: แผนผลิต vs ผลิตจริง</h2><div class="sub" id="pd-skuSub"></div></div>
        <button type="button" class="btn sm" data-export="sku">Excel</button></div>
      <div class="chart-box"><canvas id="pd-skuChart" aria-label="กราฟจำนวน SKU ต่อวัน"></canvas></div>
    </section>

    <section class="card mt">
      <div class="chart-head"><div><h2>Yield ตาม Product Group</h2>
        <div class="sub">ผลิตจริง ÷ แผนผลิต ในช่วงวันที่ที่เลือก · เส้นประ = 100% · คลิกแท่งเพื่อเลือก/ยกเลิกกลุ่ม</div></div>
        <button type="button" class="btn sm" data-export="yield">Excel</button></div>
      <div class="chart-box" id="pd-yieldBox"><canvas id="pd-yieldChart" aria-label="กราฟ Yield ตาม Product Group"></canvas></div>
    </section>

    <section class="card mt">
      <div class="chart-head">
        <h2 id="pd-tableTitle">สรุปรายสินค้า</h2>
        <div class="tools">
          <div class="seg" id="pd-sortSeg" role="group" aria-label="เรียงลำดับ">
            <button type="button" class="on" data-sort="plan">เรียงตามแผนผลิต</button><button type="button" data-sort="yield">เรียงตาม Yield มาก → น้อย</button>
          </div>
          <button type="button" class="btn sm" data-export="table">Excel</button>
        </div>
      </div>
      <div class="table-scroll"><table><thead id="pd-thead"></thead><tbody id="pd-tbody"></tbody></table></div>
    </section>
  </div>`;

  // ---------- dropdown เลือกหลายรายการ (ติ๊ก + ค้นหา) ----------
  function multiSelect(el, { items, set, allLabel, unit, onChange }) {
    el.innerHTML = '<button type="button" class="ms-btn"></button><div class="ms-panel">' +
      '<input type="search" placeholder="ค้นหา…"><div class="ms-actions"><button type="button" data-a="all">เลือกทั้งหมดที่แสดง</button>' +
      '<button type="button" data-a="none">ล้างการเลือก</button></div><div class="ms-list"></div></div>';
    const btn = el.querySelector('.ms-btn'), search = el.querySelector('input'), list = el.querySelector('.ms-list');
    const visible = () => { const q = search.value.trim().toLowerCase(); return items().filter((i) => !q || i.label.toLowerCase().includes(q)); };
    let keepList = false; // ติ๊กแล้วไม่สร้างรายการใหม่ (ตำแหน่งเลื่อนไม่หาย)
    const refresh = () => {
      const all = items(), s = set();
      btn.textContent = !s.size ? allLabel + ' (' + all.length + ')'
        : s.size === 1 ? (all.find((i) => i.value === [...s][0]) || { label: [...s][0] }).label
        : 'เลือก ' + s.size + ' ' + unit;
      btn.title = btn.textContent;
      if (keepList) return;
      list.innerHTML = visible().map((i) => '<label><input type="checkbox" value="' + esc(i.value) + '"' + (s.has(i.value) ? ' checked' : '') + '><span>' + esc(i.label) + '</span></label>').join('') ||
        '<div class="muted" style="padding:6px">ไม่พบรายการ</div>';
    };
    btn.onclick = () => {
      root.querySelectorAll('.ms.open').forEach((m) => m !== el && m.classList.remove('open'));
      el.classList.toggle('open');
      if (el.classList.contains('open')) search.focus();
    };
    search.oninput = refresh;
    list.onchange = (e) => {
      const s = set(); e.target.checked ? s.add(e.target.value) : s.delete(e.target.value);
      keepList = true; try { onChange(); } finally { keepList = false; }
    };
    el.querySelector('.ms-actions').onclick = (e) => {
      const a = e.target.dataset.a; if (!a) return;
      const s = set();
      if (a === 'none') s.clear(); else visible().forEach((i) => s.add(i.value));
      onChange();
    };
    return { refresh };
  }
  document.addEventListener('click', (e) => {
    if (root && !e.target.closest('.prod .ms')) root.querySelectorAll('.ms.open').forEach((m) => m.classList.remove('open'));
  });
  // เปลี่ยนธีมสว่าง/มืด → วาดกราฟใหม่ด้วยสีของธีม (เฉพาะตอนที่หน้านี้เปิดอยู่)
  new MutationObserver(() => { if (root && root.isConnected && DATA && groupMs) render(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  let groupMs, productMs;
  function fillProducts() {
    const inGroups = new Set(productsInGroup().map((p) => p.code));
    for (const c of [...state.products]) if (!inGroups.has(c)) state.products.delete(c);
    groupMs.refresh(); productMs.refresh();
  }
  function resetDates() {
    state.from = DATA.start;
    state.to = DATA.exportedAt && DATA.exportedAt <= DATA.end ? prevDay(DATA.exportedAt) : DATA.end;
  }
  function drawSource() {
    for (const id of ['fromDate', 'toDate']) { $(id).min = DATA.start; $(id).max = DATA.end; }
    $('fromDate').value = state.from; $('toDate').value = state.to;
    $('source').textContent = 'ข้อมูลจาก Rolling Plan export · แผนช่วง ' + fmtDateLong(DATA.start) + ' – ' + fmtDateLong(DATA.end) +
      (DATA.exportedAt ? ' · ดึงข้อมูลเมื่อ ' + fmtDateLong(DATA.exportedAt) + ' (ยอดผลิตจริงถึง ' + fmtDateLong(prevDay(DATA.exportedAt)) + ')' : '') +
      ' · ' + DATA.products.length + ' สินค้า' +
      (saved ? ' · อัปโหลดเข้าระบบโดย ' + saved.uploadedBy + ' เมื่อ ' + new Date(saved.uploadedAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '');
  }

  // นำเข้า Excel: อ่านไฟล์ → บันทึกเข้าฐานข้อมูล (ทุกคนที่มีสิทธิ์เห็นข้อมูลชุดนี้) → แสดงผล
  async function importExcel(file) {
    await loadScript(XLSX_JS);
    const parsed = parseWorkbook(await file.arrayBuffer());
    loadFromRolling(parsed);
    state.groups.clear(); state.products.clear(); resetDates();
    try {
      saved = await MFN.api.saveProductionData(parsed);
      MFN.ui.toast('บันทึกข้อมูลแผนผลิตเข้าระบบแล้ว — ทุกคนที่มีสิทธิ์จะเห็นข้อมูลชุดนี้');
    } catch (err) {
      saved = null;
      MFN.ui.toast('แสดงข้อมูลจากไฟล์แล้ว แต่บันทึกเข้าระบบไม่สำเร็จ: ' + esc(err.message), 'err');
    }
  }

  // ข้อมูลล่าสุดในฐานข้อมูล ใช้แทนไฟล์ในเครื่องเมื่อใหม่กว่าหรือเท่ากัน
  async function loadSaved() {
    if (!MFN.api.getProductionData) return;
    let rec = null;
    try { rec = await MFN.api.getProductionData(); } catch (e) { return; } // ยังไม่ได้สร้างตาราง / ไม่มีสิทธิ์ → ใช้ไฟล์ในเครื่อง
    if (!rec || !rec.data || !rec.data.products) return;
    const local = MFN.PRODUCTION_DATA && MFN.PRODUCTION_DATA.meta;
    if (!local || !(local.exportedAt > (rec.data.meta.exportedAt || 0))) {
      loadFromRolling(rec.data);
      saved = { uploadedAt: rec.uploadedAt, uploadedBy: rec.uploadedBy };
      resetDates();
    }
  }

  // ---------- วาดหน้า ----------
  function render() {
    const C = { plan: cssVar('--text'), act: cssVar('--series-1'), muted: cssVar('--muted'), grid: cssVar('--chart-grid') || cssVar('--border'),
      good: cssVar('--series-1'), low: cssVar('--series-other'), cap: cssVar('--green') || '#1E8449' };
    // สีโปร่งแสงจากสี hex ของธีม (canvas ไม่รองรับ color-mix ในทุก browser)
    const soft = (c, a) => {
      const m = /^#?([0-9a-f]{6})$/i.exec(c);
      if (!m) return c;
      const n = parseInt(m[1], 16);
      return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
    };
    const prods = selectedProducts();
    const dates = state.from && state.to && state.from <= state.to ? dateList(state.from, state.to) : [];
    const plan = dates.map((d) => prods.reduce((s, p) => s + ((p.days.get(d) || {}).plan || 0), 0));
    const actual = dates.map((d) => (isActualDay(d) ? prods.reduce((s, p) => s + ((p.days.get(d) || {}).prod || 0), 0) : null));
    X.daily = { dates, plan, actual };

    // KPI เทียบแผนกับยอดจริงเฉพาะวันที่มียอดผลิตจริงแล้ว
    const idx = dates.map((d, i) => i).filter((i) => actual[i] !== null);
    const tp = idx.reduce((s, i) => s + plan[i], 0), ta = idx.reduce((s, i) => s + actual[i], 0);
    const futurePlan = dates.reduce((s, d, i) => s + (actual[i] === null ? plan[i] : 0), 0);
    const variance = ta - tp, pct = tp ? (ta / tp) * 100 : null;
    const planDays = idx.filter((i) => plan[i] > 0);
    const missDays = planDays.filter((i) => actual[i] < plan[i]).length;
    $('kPlan').textContent = fmt(tp);
    $('kActual').textContent = fmt(ta);
    $('kPct').textContent = pct === null ? '–' : pct.toFixed(1) + '%';
    $('kPct').className = 'value ' + (pct === null ? '' : pct >= 100 ? 'pos' : 'neg');
    $('kVar').textContent = (variance > 0 ? '+' : '') + fmt(variance);
    $('kVar').className = 'value ' + (variance >= 0 ? 'pos' : 'neg');
    $('kDays').textContent = 'มีแผนผลิต ' + planDays.length + ' วัน' + (futurePlan ? ' · แผนล่วงหน้าอีก ' + fmt(futurePlan) : '');
    $('kMiss').textContent = planDays.length ? 'ผลิตต่ำกว่าแผน ' + missDays + ' จาก ' + planDays.length + ' วันที่มีแผน' : '';

    // ค่าเฉลี่ยต่อวัน: นับเฉพาะวันที่มีแผน / มีการผลิต
    const prodDays = idx.filter((i) => actual[i] > 0);
    const avgPlan = planDays.length ? tp / planDays.length : null;
    const avgProd = prodDays.length ? ta / prodDays.length : null;
    const scope = isSingle() ? '' : ' (รวม ' + prods.length + ' สินค้า)';
    $('kAvgPlan').textContent = avgPlan === null ? '–' : fmt(avgPlan);
    $('kAvgPlanNote').textContent = 'ชิ้น/วัน · เฉลี่ยจาก ' + planDays.length + ' วันที่มีแผน' + scope;
    $('kAvgProd').textContent = avgProd === null ? '–' : fmt(avgProd);
    $('kAvgProdNote').textContent = 'ชิ้น/วัน · เฉลี่ยจาก ' + prodDays.length + ' วันที่มีการผลิต' + scope;

    // Takt time = เวลาทำงานต่อวัน ÷ แผนผลิตเฉลี่ยต่อวัน
    const shift = SHIFTS.find(([v]) => v === $('shifts').value) || SHIFTS[0];
    const workMin = shift[2], shiftLabel = shift[1];
    const takt = avgPlan && workMin ? (workMin * 60) / avgPlan : null;
    const taktRounded = takt === null ? null : Math.round(takt * 100) / 100;
    const taktMin = taktRounded === null ? 0 : Math.floor(taktRounded / 60);
    const taktText = taktMin + ' นาที ' + (taktRounded === null ? 0 : taktRounded - taktMin * 60).toFixed(2) + ' วินาที';
    $('kTakt').textContent = takt === null ? '–' : taktText;
    $('kTaktNote').innerHTML = takt === null ? '' :
      '<div class="formula"><strong>สูตร:</strong> Takt time = เวลาทำงานต่อวัน ÷ แผนผลิตเฉลี่ยต่อวัน<br>' +
      '= (' + esc(shiftLabel) + ' = ' + fmt(workMin) + ' นาที × 60 วินาที) ÷ ' + fmt(avgPlan) + ' ชิ้น<br>' +
      '= ' + fmt(workMin * 60) + ' วินาที ÷ ' + fmt(avgPlan) + ' ชิ้น = ' + takt.toFixed(2) + ' วินาที/ชิ้น<br>' +
      '= <strong>' + taktText + ' ต่อชิ้น</strong>' + esc(scope) + '</div>';
    // ยอดที่ควรผลิตได้เมื่อเดินตาม Takt time (ใช้ takt ที่ปัด 2 ตำแหน่งตามที่แสดง เพื่อให้กดเครื่องคิดเลขตามได้)
    if (takt === null) { $('kTaktOut').textContent = '–'; $('kTaktOutNote').innerHTML = ''; }
    else {
      const t = taktRounded || takt, perHour = 3600 / t, perDay = (workMin * 60) / t;
      const reach = avgProd !== null ? (avgProd / perDay) * 100 : null;
      $('kTaktOut').textContent = fmt(perDay) + ' ชิ้น/วัน';
      $('kTaktOutNote').innerHTML = '<div class="formula">' +
        '<strong>ต่อชั่วโมง:</strong> 3,600 วินาที ÷ ' + takt.toFixed(2) + ' วินาที = <strong>' + fmt(perHour) + ' ชิ้น/ชม.</strong><br>' +
        '<strong>ต่อวัน:</strong> ' + fmt(workMin * 60) + ' วินาที ÷ ' + takt.toFixed(2) + ' วินาที = <strong>' + fmt(perDay) + ' ชิ้น</strong> (' + esc(shiftLabel) + ')<br>' +
        (reach === null ? '' : 'ผลิตจริงเฉลี่ย ' + fmt(avgProd) + ' ชิ้น/วัน = <strong class="' + (reach >= 100 ? 'pos' : 'neg') + '">' + reach.toFixed(1) + '%</strong> ของยอดที่ควรได้') +
        '</div>';
    }

    // Capacity: เลือก 1 สินค้า = เครื่องแพ็ค (ถ้ามีข้อมูล) ไม่งั้น P90 · หลายสินค้า = P90 ของยอดผลิตรวมต่อวัน
    // (หลายสินค้าอาจใช้เครื่องเดียวกัน จึงไม่นำ Capacity เครื่องมาบวกกัน — ดู Capacity รายสินค้าในตารางด้านล่าง)
    const cap = isSingle() ? productCapacity(prods[0].code, idx.map((i) => actual[i]), workMin, shiftLabel) : capacityOf(idx.map((i) => actual[i]));
    $('kCap').textContent = cap ? fmt(cap.cap) + ' ชิ้น/วัน' : '–';
    const capWhy = !cap ? '' : cap.src === 'machine'
      ? 'Capacity เครื่องแพ็ค ' + cap.machine + ' ตามเวลาทำงาน ' + shiftLabel + ' (เปลี่ยนเวลาทำงานได้ที่การ์ด Takt time)'
      : 'P90 ของยอดผลิตในวันที่มีการผลิต ' + cap.days + ' วัน (90% ของวันผลิตได้ไม่เกินค่านี้)' + scope +
        (isSingle() ? ' · สินค้านี้ไม่มีข้อมูลเครื่องแพ็ค จึงใช้ยอดที่ไลน์ทำได้จริง' : ' · เลือกสินค้า 1 ตัวเพื่อดู Capacity เครื่องแพ็ค (ถ้ามี)');
    $('kCapNote').innerHTML = cap
      ? esc(capWhy) + '<div class="formula"><strong>สูตรการคิด' + (isSingle() ? ' (' + esc(prods[0].code) + ')' : ' (ยอดผลิตรวมของสินค้าที่เลือก)') + '</strong><br>' + capFormula(cap, true) + '</div>'
      : 'ยังไม่มียอดผลิตในช่วงที่เลือก';
    $('kUtil').textContent = !cap ? '–' : cap.few ? 'ข้อมูลน้อย' : (cap.util * 100).toFixed(0) + '%';
    $('kUtil').className = 'value ' + (!cap || cap.few ? '' : cap.util >= 0.9 ? 'neg' : 'pos');
    $('kUtilNote').textContent = !cap ? '' : cap.few ? 'ผลิตเพียง ' + cap.days + ' วัน (น้อยกว่า ' + CAP_MIN_DAYS + ' วัน) ตัวเลขยังไม่น่าเชื่อถือ'
      : 'ผลิตเฉลี่ย ' + fmt(cap.avg) + ' ชิ้น/วันที่ผลิต ÷ ' + fmt(cap.cap) + ' · ' + (cap.util >= 0.9 ? 'ใช้กำลังเกือบเต็ม' : cap.util >= 0.6 ? 'ปานกลาง' : 'ยังมีกำลังผลิตเหลือ') +
        ' (ไม่นับวันที่ยอดเกิน 3 เท่าของ Capacity เช่น วันที่บันทึกยอดก้อนเดียว)';

    const single = isSingle() && prods[0];
    const groupText = !state.groups.size ? 'ทุก Product Group' : state.groups.size <= 3 ? [...state.groups].join(', ') : state.groups.size + ' Product Group';
    $('chartTitle').textContent = single ? single.code + ' · ' + single.name : (state.products.size ? 'สินค้าที่เลือก' : groupText) + ' (รวม ' + prods.length + ' สินค้า)';
    $('chartSub').textContent = single ? 'Product Group: ' + single.group
      : state.products.size ? 'Product Group: ' + [...new Set(prods.map((p) => p.group))].join(', ') : 'เลือกสินค้าด้านบนเพื่อดูรายตัว';

    // จำนวนวันที่มีแผนผลิตในแต่ละเดือน
    const months = new Map();
    dates.forEach((d, i) => { const k = d.slice(0, 7); const m = months.get(k) || { plan: 0, total: 0 }; m.total++; if (plan[i] > 0) m.plan++; months.set(k, m); });
    $('monthDays').innerHTML = months.size ? '<span>วันที่มีแผนผลิตในแต่ละเดือน:</span>' + [...months].map(([k, m]) =>
      '<span class="chip" title="จากวันในช่วงที่เลือก ' + m.total + ' วัน">' +
      new Date(k + '-01T00:00:00').toLocaleDateString('th-TH', { month: 'short', year: '2-digit' }) + ' ' + m.plan + ' วัน</span>').join('') : '';

    // กราฟหลัก
    const cum = (arr) => { let s = 0; return arr.map((v) => (v === null ? null : (s += v))); };
    const cumulative = state.mode === 'cumulative';
    const planS = cumulative ? cum(plan) : plan, actS = cumulative ? cum(actual) : actual;
    const many = dates.length > 62;
    const axes = (yExtra) => ({
      x: { grid: { display: false }, ticks: { color: C.muted, maxRotation: 0, autoSkip: true, maxTicksLimit: 16 } },
      y: Object.assign({ beginAtZero: true, grid: { color: C.grid }, ticks: { color: C.muted, callback: (v) => fmt(v) } }, yExtra),
    });
    const legend = { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8, color: C.plan } };
    // ผลิตจริง = แท่ง 3 มิติสีเขียวอ่อน (ปลั๊กอิน MFN.chart3d ไล่สีให้) · วันที่ผลิตไม่ถึงแผน = สีจางลง
    const MINT = '#86e0a3';
    draw('chart', {
      data: {
        labels: dates.map(fmtDate),
        datasets: [
          { type: cumulative ? 'line' : 'bar', label: 'ผลิตจริง', data: actS,
            backgroundColor: cumulative ? soft(MINT, 0.25) : actS.map((v, i) => (v >= planS[i] ? MINT : soft(MINT, 0.55))),
            borderColor: cumulative ? '#3fbf73' : MINT, borderWidth: cumulative ? 2.5 : 0, borderRadius: 0, fill: cumulative, pointRadius: 0, tension: 0.15, order: 2,
            barPercentage: 0.9, categoryPercentage: 0.86 },
          // แผนผลิต: เส้นประบาง สีเข้ม + ขอบเรืองสีขาว (ปลั๊กอิน) ให้มองเห็นชัดแม้พาดผ่านแท่ง
          { type: 'line', label: 'แผนผลิต', data: planS, borderColor: C.plan, backgroundColor: C.plan, borderWidth: 1.4, borderDash: [5, 3],
            pointRadius: cumulative || many ? 0 : 2, pointHoverRadius: 4, pointBorderWidth: 0, tension: 0, order: 1 },
        ].concat(cumulative || !cap ? [] : [
          { type: 'line', label: 'Capacity/วัน', data: dates.map(() => cap.cap), borderColor: C.cap, backgroundColor: C.cap, borderWidth: 2, borderDash: [2, 3],
            pointRadius: 0, pointHoverRadius: 0, tension: 0, order: 0 },
        ]),
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 250 }, interaction: { mode: 'index', intersect: false },
        plugins: { legend, tooltip: { callbacks: {
          title: (items) => fmtDateLong(dates[items[0].dataIndex]),
          label: (ctx) => ' ' + ctx.dataset.label + ': ' + fmt(ctx.parsed.y),
          afterBody: (items) => {
            const i = items[0].dataIndex, p = planS[i], a = actS[i], d = a - p;
            if (a === null) return 'ยังไม่มียอดผลิตจริง (แผนล่วงหน้า)';
            return 'ส่วนต่าง: ' + (d > 0 ? '+' : '') + fmt(d) + (p ? ' (' + ((a / p) * 100).toFixed(1) + '%)' : '');
          } } } },
        scales: axes(),
      },
    });

    renderTable(prods, dates, plan, actual);
    renderSkuChart(prods, dates, C, soft, legend, axes);
    renderYieldChart(dates, C, soft);
  }

  function draw(id, config) {
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart($(id), config);
  }

  // จำนวน SKU ต่อวัน: มีแผนผลิตกี่ตัว vs ผลิตจริงกี่ตัว
  const SKU_OK = '#a21caf', SKU_LOW = '#f0abfc', PLAN_SKU = '#1b1f23';   // แมเจนต้า = ถึงแผน · ชมพูม่วงอ่อน = ต่ำกว่าแผน · เส้นประแผนสีดำ
  function renderSkuChart(prods, dates, C, soft, legend, axes) {
    const planned = dates.map((d) => prods.filter((p) => ((p.days.get(d) || {}).plan || 0) > 0).length);
    const produced = dates.map((d) => (isActualDay(d) ? prods.filter((p) => ((p.days.get(d) || {}).prod || 0) > 0).length : null));
    X.sku = { dates, planned, produced };
    const actIdx = dates.map((d, i) => i).filter((i) => produced[i] !== null);
    const pDays = actIdx.filter((i) => planned[i] > 0), aDays = actIdx.filter((i) => produced[i] > 0);
    const avg = (ix, arr) => (ix.length ? (ix.reduce((s, i) => s + arr[i], 0) / ix.length).toFixed(1) : '–');
    $('skuSub').textContent = 'เฉลี่ยแผนผลิต ' + avg(pDays, planned) + ' SKU/วัน · ผลิตจริงเฉลี่ย ' + avg(aDays, produced) + ' SKU/วัน (จากสินค้าที่เลือก ' + prods.length + ' SKU)';
    draw('skuChart', {
      data: {
        labels: dates.map(fmtDate),
        datasets: [
          // ผลิตจริง = แท่ง 3 มิติ (ปลั๊กอิน MFN.chart3d): ผลิตถึงแผน = แมเจนต้า · ต่ำกว่าแผน = ชมพูม่วงอ่อน
          { type: 'bar', label: 'SKU ที่ผลิตจริง', data: produced, palette3d: produced.map((v, i) => (v >= planned[i] ? 'magenta' : 'orchid')),
            backgroundColor: produced.map((v, i) => (v >= planned[i] ? SKU_OK : SKU_LOW)),
            borderWidth: 0, borderRadius: 0, order: 2, barPercentage: 0.9, categoryPercentage: 0.86 },
          // แผนผลิต: เส้นประสีดำ + ขอบเรืองสีขาวจากปลั๊กอิน → มองเห็นชัดทั้งบนแท่งเขียวและพื้นหลัง
          { type: 'line', label: 'SKU ตามแผนผลิต', data: planned, borderColor: PLAN_SKU, backgroundColor: PLAN_SKU, borderWidth: 2.2, borderDash: [6, 4],
            pointRadius: dates.length > 62 ? 0 : 2.5, pointHoverRadius: 4, pointBorderWidth: 0, tension: 0, order: 1 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 250 }, interaction: { mode: 'index', intersect: false },
        plugins: { legend, tooltip: { callbacks: {
          title: (items) => fmtDateLong(dates[items[0].dataIndex]),
          label: (ctx) => ' ' + ctx.dataset.label + ': ' + ctx.parsed.y + ' SKU',
          afterBody: (items) => (produced[items[0].dataIndex] === null ? 'ยังไม่มียอดผลิตจริง (แผนล่วงหน้า)' : ''),
        } } },
        scales: axes({ ticks: { color: C.muted, precision: 0 }, title: { display: true, text: 'SKU', color: C.muted } }),
        // คลิกแท่ง = ดูรายการสินค้าของวันนั้น
        onClick: (e, els) => {
          if (!els.length) return;
          state.skuDay = dates[els[0].index]; renderDayList(prods, dates);
          // รายการผลิตของวันอยู่ด้านบนกราฟ → เลื่อนขึ้นไปให้เห็น
          const sec = $('daySection'); if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
        onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
      },
    });
    renderDayList(prods, dates);
  }

  // รายการสินค้าที่มีแผนหรือมีการผลิตในวันที่เลือก
  function renderDayList(prods, dates) {
    const input = $('skuDay');
    input.min = dates[0] || ''; input.max = dates[dates.length - 1] || '';
    // ค่าเริ่มต้น: วันล่าสุดในช่วงที่มียอดผลิตจริง
    if (!dates.includes(state.skuDay)) {
      const withProd = dates.filter((d) => isActualDay(d) && prods.some((p) => ((p.days.get(d) || {}).prod || 0) > 0));
      state.skuDay = withProd[withProd.length - 1] || dates[dates.length - 1] || '';
    }
    const day = state.skuDay;
    input.value = day;
    if (!day) {
      $('dayTitle').textContent = 'รายการผลิต'; $('dayBody').innerHTML = ''; $('dayKpis').innerHTML = ''; X.day = null;
      dayCtx = null; $('dayPieWrap').hidden = true; $('dayFilter').hidden = true; return;
    }
    const actualDay = isActualDay(day);
    // สถานะของแต่ละรายการ: ok = ครบตามแผน, short = ผลิตไม่ครบ, none = ยังไม่ได้ผลิต, extra = ผลิตนอกแผน, future = แผนล่วงหน้า
    const stOf = (r) => (!actualDay ? 'future' : !r.plan ? 'extra' : !r.prod ? 'none' : r.prod >= r.plan ? 'ok' : 'short');
    const ST = {
      ok: ['ครบตามแผน', 'ok'], short: ['ผลิตไม่ครบ', 'low'], none: ['ยังไม่ได้ผลิต', 'low'], extra: ['ผลิตนอกแผน', 'warn'], future: ['แผนล่วงหน้า', ''],
      // กลุ่มย่อยของผลิตนอกแผน (กรองด้วย key "extra:<sub>")
      'extra:ahead': ['ผลิตล่วงหน้าแผน', 'warn'], 'extra:late': ['ผลิตย้อนหลัง', 'warn'], 'extra:nosrc': ['ไม่พบแผน ±60 วัน', 'warn'],
    };
    const rows = prods.map((p) => { const v = p.days.get(day) || {}; return { p, plan: v.plan || 0, prod: v.prod || 0 }; })
      .filter((r) => r.plan || r.prod)
      .map((r) => Object.assign(r, { st: stOf(r) }))
      .sort((a, b) => b.prod - a.prod || b.plan - a.plan);
    // ผลิตนอกแผน: ระบบต้นทางไม่ได้บันทึกว่าดึงแผนวันไหนมาผลิต จึงประมาณจากวันที่มีแผนของสินค้านี้ที่ใกล้ที่สุด (±60 วัน)
    const SRC_RANGE = 60;
    for (const r of rows) {
      if (r.st !== 'extra') continue;
      let best = null;
      for (const [d, v] of r.p.days) {
        if (!(v.plan > 0) || d === day) continue;
        const diff = Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(day + 'T00:00:00Z')) / DAY);
        if (Math.abs(diff) > SRC_RANGE) continue;
        if (!best || Math.abs(diff) < Math.abs(best.diff) || (Math.abs(diff) === Math.abs(best.diff) && diff > 0)) best = { d, diff, plan: v.plan };
      }
      r.src = best;
      r.sub = best ? (best.diff > 0 ? 'ahead' : 'late') : 'nosrc';   // ผลิตล่วงหน้าแผน / ผลิตย้อนหลัง (ตามแผนที่ค้าง) / ไม่พบแผน
      r.srcText = best
        ? fmtDateLong(best.d) + ' (แผน ' + fmt(best.plan) + ' · ' + (best.diff > 0 ? 'ผลิตล่วงหน้า ' + best.diff + ' วัน' : 'ผลิตตามหลัง ' + -best.diff + ' วัน') + ')'
        : 'ไม่มีข้อมูล';
    }
    const status = (r) => (r.st === 'future' ? '<span class="muted">แผนล่วงหน้า</span>' : '<span class="pill ' + ST[r.st][1] + '">' + ST[r.st][0] + '</span>');
    // ตัวเลขสรุปของวันนั้น
    const cnt = (k) => rows.filter((r) => r.st === k).length;
    const cntSub = (s) => rows.filter((r) => r.st === 'extra' && r.sub === s).length;
    const dayKpis = actualDay ? [
      ['ok', 'ครบตามแผน', cnt('ok')], ['short', 'ผลิตไม่ครบ', cnt('short')], ['none', 'ยังไม่ได้ผลิต', cnt('none')], ['extra', 'ผลิตนอกแผน', cnt('extra')],
    ] : [['future', 'แผนล่วงหน้า', rows.length]];
    // แยกผลิตนอกแผน: ล่วงหน้า / ย้อนหลัง (ใช้ใน Excel)
    const extraKpis = actualDay && cnt('extra') ? [['extra:ahead', '  ผลิตล่วงหน้าแผน', cntSub('ahead')], ['extra:late', '  ผลิตย้อนหลัง', cntSub('late')]]
      .concat(cntSub('nosrc') ? [['extra:nosrc', '  ไม่พบแผน ±60 วัน', cntSub('nosrc')]] : []) : [];
    $('dayKpis').innerHTML = dayKpis.map(([k, label, n]) =>
      '<div class="day-kpi ' + k + '"><div class="n">' + n + '</div><div class="l">' + label + '</div><div class="u">รายการ</div>' +
      (k === 'extra' && n ? '<div class="x">⏩ ล่วงหน้า ' + cntSub('ahead') + ' · ⏪ ย้อนหลัง ' + cntSub('late') + '</div>' : '') + '</div>').join('');
    X.day = { day, actualDay, rows, label: (r) => ST[r.st][0], kpis: dayKpis.concat(extraKpis) };
    const nPlan = rows.filter((r) => r.plan).length, nProd = rows.filter((r) => r.prod).length;
    $('dayTitle').textContent = 'รายการผลิตวันที่ ' + fmtDateLong(day);
    $('daySub').textContent = actualDay
      ? 'มีแผน ' + nPlan + ' SKU · ผลิตจริง ' + nProd + ' SKU · คลิกแถวเพื่อดูกราฟรายสินค้า'
      : 'วันนี้ยังไม่มียอดผลิตจริง แสดงเฉพาะแผน ' + nPlan + ' SKU';
    // เปลี่ยนวัน → กลับไปดูทั้งหมด
    if (state.pie.pickDay !== day) { state.pie.pick = null; state.pie.pickDay = day; }
    dayCtx = { rows, actualDay, status, ST };
    // คลิกกล่องสรุป (ครบตามแผน / ผลิตไม่ครบ …) = เลือกดูสถานะนั้น เหมือนคลิกกราฟวงกลม
    $('dayKpis').querySelectorAll('.day-kpi').forEach((el) => {
      const k = el.classList[1];
      if (k === 'future') return;
      el.setAttribute('role', 'button'); el.tabIndex = 0; el.title = 'คลิกเพื่อดูเฉพาะรายการ "' + ST[k][0] + '"';
      const go = () => { state.pie.mode = 'status'; pickPie(k); };
      el.onclick = go; el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    });
    drawDayPie();
    drawDayTable();
  }

  // ---------- กราฟวงกลมของรายการผลิตรายวัน (คลิกชิ้น = กรองตารางด้านล่างทีละกลุ่ม) ----------
  let dayCtx = null;
  // สีตามชุดสี Office (Excel/PowerPoint): ครบตามแผน = เขียว · ผลิตไม่ครบ = กรมท่า · ยังไม่ได้ผลิต = เทา · ผลิตนอกแผน = ฟ้า
  const PIE_ST_HEX = { ok: '#70AD47', short: '#1F4E79', none: '#A5A5A5', extra: '#4472C4', future: '#5B9BD5' };
  const PIE_GROUP_COLOR = ['--series-1', '--series-2', '--series-5', '--series-3', '--series-6', '--cyan', '--indigo', '--violet', '--orange', '--amber', '--series-4', '--gray'];
  // ชิ้นของกราฟตามโหมด: สถานะ = จำนวน SKU · Group = ยอดผลิตจริง (วันที่ยังไม่มียอดจริง ใช้ยอดแผน)
  function pieSlices() {
    const { rows, actualDay, ST } = dayCtx;
    if (state.pie.mode === 'group') {
      const qty = (r) => (actualDay ? r.prod : r.plan);
      const m = new Map();
      rows.forEach((r) => { const g = m.get(r.p.group) || { key: r.p.group, label: r.p.group, value: 0, n: 0 }; g.value += qty(r); g.n++; m.set(r.p.group, g); });
      return [...m.values()].filter((g) => g.value > 0).sort((a, b) => b.value - a.value)
        .map((g, i) => Object.assign(g, { color: cssVar(PIE_GROUP_COLOR[i % PIE_GROUP_COLOR.length]), unit: 'ชิ้น', sub: g.n + ' SKU' }));
    }
    return (actualDay ? ['ok', 'short', 'none', 'extra'] : ['future']).map((k) => {
      const g = rows.filter((r) => r.st === k);
      const qty = (list) => fmt(list.reduce((s, r) => s + (actualDay ? r.prod : r.plan), 0)) + ' ชิ้น';
      // ผลิตนอกแผน แยกย่อย: ผลิตล่วงหน้าแผน / ผลิตย้อนหลัง / ไม่พบแผน
      const subs = k !== 'extra' ? null : [['ahead', '⏩'], ['late', '⏪'], ['nosrc', '❔']].map(([s, ic]) => {
        const l = g.filter((r) => r.sub === s);
        return { key: 'extra:' + s, ic, label: ST['extra:' + s][0], n: l.length, sub: qty(l) };
      }).filter((s) => s.n || s.key !== 'extra:nosrc');
      return { key: k, label: ST[k][0], value: g.length, n: g.length, color: PIE_ST_HEX[k], unit: 'SKU', sub: qty(g), subs };
    }).filter((s) => s.value > 0);
  }
  const pieMatch = (r) => { const p = state.pie.pick; if (!p) return true; if (state.pie.mode === 'group') return r.p.group === p;
    return p.startsWith('extra:') ? r.st === 'extra' && 'extra:' + r.sub === p : r.st === p; };
  function pickPie(key) {
    state.pie.pick = state.pie.pick === key ? null : key;
    drawDayPie(); drawDayTable();
  }
  function drawDayPie() {
    const wrap = $('dayPieWrap');
    if (!dayCtx || !dayCtx.rows.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const slices = pieSlices();
    const subOf = (k) => { for (const s of slices) for (const x of s.subs || []) if (x.key === k) return x; return null; };
    if (state.pie.pick && !slices.some((s) => s.key === state.pie.pick) && !subOf(state.pie.pick)) state.pie.pick = null;
    const total = slices.reduce((s, x) => s + x.value, 0);
    const pick = state.pie.pick;
    const pickTop = pick ? pick.split(':')[0] : null;   // เลือกกลุ่มย่อย = ไฮไลต์ชิ้น "ผลิตนอกแผน"
    $('pieMode').querySelectorAll('[data-pie]').forEach((b) => { b.classList.toggle('on', b.dataset.pie === state.pie.mode); b.setAttribute('aria-pressed', b.dataset.pie === state.pie.mode); });
    const pct = (v) => (total ? Math.round((v / total) * 1000) / 10 : 0);
    $('pieLegend').innerHTML = slices.map((s) => '<li><button type="button" data-pick="' + esc(s.key) + '" class="' + (pick === s.key ? 'on' : pick && pickTop !== s.key ? 'off' : '') + '" aria-pressed="' + (pick === s.key) + '">' +
      '<i style="background:' + s.color + '"></i><span class="l">' + esc(s.label) + '<small>' + esc(s.sub) + '</small></span>' +
      '<span class="v">' + fmt(s.value) + ' <small>' + s.unit + '</small><small>' + pct(s.value) + '%</small></span></button>' +
      (s.subs ? '<div class="pie-subs">' + s.subs.map((x) => '<button type="button" data-pick="' + esc(x.key) + '" class="' + (pick === x.key ? 'on' : pick ? 'off' : '') + '" aria-pressed="' + (pick === x.key) + '"' +
        (x.key === 'extra:nosrc' ? ' title="ไม่พบวันที่มีแผนของสินค้านี้ภายใน ±60 วัน"' : '') + '>' +
        '<span class="ic" aria-hidden="true">' + x.ic + '</span><span class="l">' + esc(x.label) + '<small>' + esc(x.sub) + '</small></span>' +
        '<span class="v">' + fmt(x.n) + ' <small>SKU</small></span></button>').join('') + '</div>' : '') + '</li>').join('');
    $('pieLegend').querySelectorAll('[data-pick]').forEach((b) => { b.onclick = () => pickPie(b.dataset.pick); });
    const unit = state.pie.mode === 'group' ? 'ชิ้น' : 'SKU';
    const selSub = pick ? subOf(pick) : null;
    const sel = selSub ? { label: selSub.label, value: selSub.n } : pick ? slices.find((s) => s.key === pick) : null;
    // วงแหวน 3 มิติ (SVG): ชิ้นที่เลือกดันออก ชิ้นอื่นจาง · ตัวเลข % อยู่นอกวง · กลางวง = ทั้งหมด หรือชิ้นที่เลือก
    const box = $('dayPie');
    const paint = () => {
      box.innerHTML = MFN.charts.donut3d(slices.map((s) => ({ key: s.key, label: s.label, value: s.value, color: s.color,
        tip: s.label + '\n' + fmt(s.value) + ' ' + unit + ' (' + pct(s.value) + '%)' })), {
        width: box.clientWidth || 320, maxR: 110, pick: pickTop,
        big: fmt(sel ? sel.value : total), small: sel ? (sel.label.length > 14 ? sel.label.slice(0, 14) + '…' : sel.label) + ' · ' + pct(sel.value) + '%' : 'รวม ' + unit });
      box.querySelectorAll('[data-key]').forEach((el) => { el.addEventListener('click', () => pickPie(el.dataset.key)); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') pickPie(el.dataset.key); }); });
    };
    paint();
    dayPiePaint = paint;
  }
  let dayPiePaint = null;
  function drawDayTable() {
    const { rows, actualDay, status, ST } = dayCtx;
    const shown = rows.filter(pieMatch);
    const f = $('dayFilter');
    if (state.pie.pick) {
      const name = state.pie.mode === 'group' ? 'Group ' + state.pie.pick : ST[state.pie.pick][0];
      f.hidden = false;
      f.innerHTML = 'กำลังแสดงเฉพาะ <b>' + esc(name) + '</b> · ' + shown.length + ' จาก ' + rows.length + ' รายการ <button type="button" class="btn sm" id="pd-dayAll">✕ ดูทั้งหมด</button>';
      $('dayAll').onclick = () => pickPie(state.pie.pick);
    } else f.hidden = true;
    $('dayKpis').querySelectorAll('.day-kpi').forEach((el) => el.classList.toggle('picked', state.pie.mode === 'status' && el.classList[1] === state.pie.pick));
    $('dayBody').innerHTML = shown.length ? shown.map((r) =>
      // ชื่อสินค้าแสดงเต็ม ขึ้นบรรทัดใหม่ได้ (ไม่ต้องเลื่อนตารางไปด้านข้าง) · data-lbl = หัวข้อเมื่อแสดงเป็นการ์ดบนมือถือ
      '<tr data-code="' + esc(r.p.code) + '"><td class="pname" title="' + esc(r.p.name) + '"><strong>' + esc(r.p.code) + '</strong><div class="muted pn">' +
      esc(r.p.name) + '</div></td><td data-lbl="Group">' + esc(r.p.group) + '</td><td data-lbl="แผนผลิต">' + fmt(r.plan) + '</td><td data-lbl="ผลิตจริง">' +
      (actualDay ? fmt(r.prod) : '–') + '</td>' + (actualDay ? diffCell(r.prod - r.plan).replace('<td', '<td data-lbl="ส่วนต่าง"') : '<td data-lbl="ส่วนต่าง"></td>') +
      '<td data-lbl="สถานะ">' + status(r) + '</td><td class="src" data-lbl="นำแผนวันที่มาผลิต*">' +
      (r.st !== 'extra' ? '<span class="muted">–</span>' : r.src ? esc(r.srcText) : '<span class="muted">ไม่มีข้อมูล</span>') + '</td></tr>').join('')
      : '<tr><td colspan="7" class="muted" style="text-align:center">วันนี้ไม่มีแผนและไม่มีการผลิตสำหรับสินค้าที่เลือก</td></tr>';
  }

  // Yield ตาม Product Group (เฉพาะวันที่มียอดจริง) เรียงมากไปน้อย
  function renderYieldChart(dates, C, soft) {
    const set = new Set(dates.filter(isActualDay));
    const byGroup = new Map();
    for (const p of DATA.products) {
      const t = byGroup.get(p.group) || { tp: 0, ta: 0 };
      for (const [d, v] of p.days) if (set.has(d)) { t.tp += v.plan; t.ta += v.prod; }
      byGroup.set(p.group, t);
    }
    const rows = [...byGroup].filter(([, t]) => t.tp > 0).map(([g, t]) => ({ g, tp: t.tp, ta: t.ta, y: (t.ta / t.tp) * 100 })).sort((a, b) => b.y - a.y);
    X.yield = rows;
    $('yieldBox').style.height = Math.max(220, rows.length * 26 + 60) + 'px';
    const sel = state.groups;
    const color = (r) => soft(r.y >= 100 ? C.act : C.low, !sel.size || sel.has(r.g) ? 1 : 0.35);
    draw('yieldChart', {
      type: 'bar',
      data: { labels: rows.map((r) => r.g), datasets: [{ label: 'Yield', data: rows.map((r) => r.y), backgroundColor: rows.map(color), borderRadius: 3, barPercentage: 0.8 }] },
      options: {
        indexAxis: 'y', responsive: true, maintainAspectRatio: false, animation: { duration: 250 }, layout: { padding: { right: 60 } },
        onClick: (e, els) => {
          if (!els.length) return;
          const g = rows[els[0].index].g; // คลิก = ติ๊ก/เอาติ๊กออกของกลุ่มนั้น
          state.groups.has(g) ? state.groups.delete(g) : state.groups.add(g);
          fillProducts(); render();
        },
        onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
        plugins: { legend: { display: false }, tooltip: { callbacks: {
          label: (ctx) => { const r = rows[ctx.dataIndex]; return [' Yield: ' + r.y.toFixed(1) + '%', ' แผนผลิต: ' + fmt(r.tp), ' ผลิตจริง: ' + fmt(r.ta)]; },
        } } },
        scales: {
          // จำกัดแกนไม่ให้กลุ่มที่สูงผิดปกติบีบกลุ่มอื่น (ตัวเลขบนแท่งยังเป็นค่าจริง)
          x: { beginAtZero: true, max: Math.ceil(Math.min(160, Math.max(120, ...rows.map((r) => r.y))) / 20) * 20, grid: { color: C.grid }, ticks: { color: C.muted, callback: (v) => v + '%' } },
          y: { grid: { display: false }, ticks: { color: C.plan, autoSkip: false } },
        },
      },
      plugins: [
        { id: 'refLine100', beforeDatasetsDraw(c) {
          const x = c.scales.x.getPixelForValue(100), { top, bottom } = c.chartArea, ctx = c.ctx;
          ctx.save(); ctx.strokeStyle = C.plan; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke(); ctx.restore();
        } },
        { id: 'barLabels', afterDatasetsDraw(c) {
          // ตัวเลขอยู่ถัดจากด้านข้าง 3 มิติของแท่ง (ไม่ทับแท่ง) + ขอบสีพื้นหลังให้อ่านง่ายเมื่อพาดเส้นอ้างอิง
          const ctx = c.ctx; ctx.save(); ctx.font = '600 11px sans-serif'; ctx.textBaseline = 'middle';
          c.getDatasetMeta(0).data.forEach((bar, i) => MFN.chart3d.label(ctx, rows[i].y.toFixed(1) + '%', Math.min(bar.x, c.chartArea.right) + MFN.chart3d.depthH(bar) + 5, bar.y, C.plan));
          ctx.restore();
        } },
      ],
    });
  }

  const pctPill = (a, p) => (!p ? '<span class="muted">–</span>'
    : '<span class="pill ' + ((a / p) * 100 >= 100 ? 'ok' : 'low') + '">' + ((a / p) * 100).toFixed(1) + '%</span>');
  const diffCell = (d) => '<td class="' + (d >= 0 ? 'pos' : 'neg') + '">' + (d > 0 ? '+' : '') + fmt(d) + '</td>';

  // ---------- Export Excel ----------
  // ทุกชีตใช้ข้อมูลชุดเดียวกับที่แสดงบนหน้าจอ (ตามตัวกรองและช่วงวันที่ที่เลือก)
  const scopeRows = () => [
    ['ช่วงวันที่', fmtDateLong(state.from) + ' – ' + fmtDateLong(state.to)],
    ['Product Group', state.groups.size ? [...state.groups].join(', ') : 'ทั้งหมด'],
    ['สินค้า', state.products.size ? [...state.products].join(', ') : 'ทั้งหมด (' + selectedProducts().length + ')'],
    ['ข้อมูล ณ', DATA.exportedAt ? fmtDateLong(DATA.exportedAt) + ' (ยอดผลิตจริงถึง ' + fmtDateLong(prevDay(DATA.exportedAt)) + ')' : '-'],
    [],
  ];
  const SHEETS = {
    kpi: () => ['ตัวเลขสรุป', [['หัวข้อ', 'ค่า', 'หมายเหตุ'],
      ...[...root.querySelectorAll('.kpis .kpi')].map((k) => [
        k.querySelector('.label').textContent, k.querySelector('.value').textContent,
        ((k.querySelector('.note[id]') || k.querySelector('.note') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
      ])]],
    daily: () => ['แผน vs ผลิตจริง รายวัน', [['วันที่', 'แผนผลิต', 'ผลิตจริง', 'ส่วนต่าง', '% ตามแผน', 'แผนสะสม', 'ผลิตสะสม'],
      ...(() => { let cp = 0, ca = 0; return X.daily.dates.map((d, i) => {
        const p = X.daily.plan[i], a = X.daily.actual[i]; cp += p; if (a !== null) ca += a;
        return [d, p, a === null ? 'แผนล่วงหน้า' : a, a === null ? '' : a - p, a === null || !p ? '' : Math.round((a / p) * 1000) / 10, cp, a === null ? '' : ca];
      }); })()]],
    sku: () => ['จำนวน SKU ต่อวัน', [['วันที่', 'SKU ตามแผนผลิต', 'SKU ที่ผลิตจริง'],
      ...X.sku.dates.map((d, i) => [d, X.sku.planned[i], X.sku.produced[i] === null ? 'แผนล่วงหน้า' : X.sku.produced[i]])]],
    day: () => X.day && ['รายการผลิต ' + X.day.day, [
      ['สรุปวันที่ ' + fmtDateLong(X.day.day)], ...X.day.kpis.map(([, l, n]) => [l, n]), [],
      ['รหัสสินค้า', 'ชื่อสินค้า', 'Group', 'แผนผลิต', 'ผลิตจริง', 'ส่วนต่าง', 'สถานะ', 'นำแผนวันที่มาผลิต (ประมาณ)'],
      ...X.day.rows.map((r) => [r.p.code, r.p.name, r.p.group, r.plan, X.day.actualDay ? r.prod : '', X.day.actualDay ? r.prod - r.plan : '', X.day.label(r),
        r.st === 'extra' ? r.srcText : ''])]],
    yield: () => ['Yield ตาม Product Group', [['Product Group', 'แผนผลิต', 'ผลิตจริง', 'Yield (%)'],
      ...X.yield.map((r) => [r.g, r.tp, r.ta, Math.round(r.y * 10) / 10])]],
    table: () => (X.table.single
      ? ['รายวัน ' + X.table.single.code, [['วันที่', 'แผนผลิต', 'ผลิตจริง', 'ส่วนต่าง', '% ตามแผน'],
        ...X.table.rows.map((r) => [r.d, r.p, r.a === null ? 'แผนล่วงหน้า' : r.a, r.a === null ? '' : r.a - r.p, r.a === null || !r.p ? '' : Math.round((r.a / r.p) * 1000) / 10])]]
      : ['สรุปรายสินค้า', [['รหัสสินค้า', 'ชื่อสินค้า', 'Group', 'แผนผลิต', 'ผลิตจริง', 'ส่วนต่าง', 'Yield (%)', 'Capacity/วัน (P90)', 'ผลิตเฉลี่ย/วันที่ผลิต', 'วันที่ผลิต', 'Utilization (%)', 'ที่มา Capacity', 'สูตรการคิด Capacity'],
        ...X.table.rows.map((r) => [r.p.code, r.p.name, r.p.group, r.tp, r.ta, r.ta - r.tp, r.y === null ? '' : Math.round(r.y * 1000) / 10,
          r.c ? r.c.cap : '', r.c ? Math.round(r.c.avg) : '', r.c ? r.c.days : 0, !r.c ? '' : r.c.few ? 'ข้อมูลน้อย' : Math.round(r.c.util * 1000) / 10,
          capSource(r.c), r.c ? capFormula(r.c, false).replace(/\n/g, ' | ') : ''])]]),
  };
  async function exportExcel(keys) {
    await loadScript(XLSX_JS);
    const wb = XLSX.utils.book_new();
    for (const k of keys) {
      const s = SHEETS[k](); if (!s) continue;
      const ws = XLSX.utils.aoa_to_sheet([...scopeRows(), ...s[1]]);
      const header = s[1].find((r) => r.length > 2) || [];
      ws['!cols'] = Array.from({ length: Math.max(header.length, 2) }, (x, i) => ({ wch: header[i] === 'ชื่อสินค้า' ? 44 : i === 0 ? 22 : 14 }));
      XLSX.utils.book_append_sheet(wb, ws, s[0].replace(/[\\/?*[\]:]/g, '-').slice(0, 31));
    }
    const name = 'แผนผลิต_vs_ผลิตจริง_' + state.from + '_' + state.to + (keys.length === 1 ? '_' + keys[0] : '') + '.xlsx';
    XLSX.writeFile(wb, name);
  }

  function renderTable(prods, dates, plan, actual) {
    $('sortSeg').style.display = isSingle() ? 'none' : '';
    if (isSingle()) {
      $('tableTitle').textContent = 'รายละเอียดรายวัน';
      $('thead').innerHTML = '<tr><th>วันที่</th><th>แผนผลิต</th><th>ผลิตจริง</th><th>ส่วนต่าง</th><th>% ตามแผน</th></tr>';
      const rows = dates.map((d, i) => ({ d, p: plan[i], a: actual[i] })).filter((r) => r.p || r.a).reverse();
      X.table = { single: prods[0], rows };
      $('tbody').innerHTML = rows.length ? rows.map((r) => (r.a === null
        ? '<tr><td>' + fmtDateLong(r.d) + '</td><td>' + fmt(r.p) + '</td><td class="muted">แผนล่วงหน้า</td><td></td><td></td></tr>'
        : '<tr><td>' + fmtDateLong(r.d) + '</td><td>' + fmt(r.p) + '</td><td>' + fmt(r.a) + '</td>' + diffCell(r.a - r.p) + '<td>' + pctPill(r.a, r.p) + '</td></tr>')).join('')
        : '<tr><td colspan="5" class="muted" style="text-align:center">ไม่มีแผนหรือยอดผลิตในช่วงที่เลือก</td></tr>';
      return;
    }
    $('tableTitle').textContent = 'สรุปรายสินค้า (คลิกเพื่อดูกราฟรายตัว)';
    $('thead').innerHTML = '<tr><th>สินค้า</th><th>Group</th><th>แผนผลิต</th><th>ผลิตจริง</th><th>ส่วนต่าง</th><th>Yield (ผลิต ÷ แผน)</th>' +
      '<th title="เครื่องแพ็ค (ถ้ามีข้อมูล) หรือ P90 ของยอดผลิตในวันที่มีการผลิต">Capacity/วัน</th><th>ผลิตเฉลี่ย/วันที่ผลิต</th><th title="ผลิตเฉลี่ย ÷ Capacity">Utilization</th></tr>';
    const set = new Set(dates.filter(isActualDay));
    const shift = SHIFTS.find(([v]) => v === $('shifts').value) || SHIFTS[0];
    const rows = prods.map((p) => {
      let tp = 0, ta = 0; const prodVals = [];
      for (const [d, v] of p.days) if (set.has(d)) { tp += v.plan; ta += v.prod; prodVals.push(v.prod); }
      return { p, tp, ta, y: tp ? ta / tp : null, c: productCapacity(p.code, prodVals, shift[2], shift[1]) };
    }).filter((r) => r.tp || r.ta);
    // เรียงตาม Yield: มากไปน้อย สินค้าที่ไม่มีแผน (คิด Yield ไม่ได้) อยู่ท้าย
    rows.sort(state.sort === 'yield'
      ? (a, b) => (a.y === null) - (b.y === null) || (b.y || 0) - (a.y || 0) || b.tp - a.tp
      : (a, b) => b.tp - a.tp || b.ta - a.ta);
    X.table = { single: null, rows };
    $('tbody').innerHTML = rows.length ? rows.map((r) =>
      '<tr data-code="' + esc(r.p.code) + '"><td title="' + esc(r.p.name) + '"><strong>' + esc(r.p.code) + '</strong> <span class="muted">' +
      esc(r.p.name.length > 42 ? r.p.name.slice(0, 42) + '…' : r.p.name) + '</span></td><td>' + esc(r.p.group) +
      '</td><td>' + fmt(r.tp) + '</td><td>' + fmt(r.ta) + '</td>' + diffCell(r.ta - r.tp) + '<td>' + pctPill(r.ta, r.tp) + '</td>' +
      '<td' + (r.c ? ' class="has-formula" title="' + esc(r.p.code + ' — สูตรการคิด\n' + capFormula(r.c, false)) + '"' : '') + '>' + (r.c ? fmt(r.c.cap) + ' <span class="muted">ⓘ</span><div class="row-sub">' + esc(r.c.src === 'machine' ? r.c.machine : 'P90') + '</div>' : '–') +
      '</td><td>' + (r.c ? fmt(r.c.avg) : '–') + '</td><td>' + utilPill(r.c) + '</td></tr>').join('')
      : '<tr><td colspan="9" class="muted" style="text-align:center">ไม่มีแผนหรือยอดผลิตในช่วงที่เลือก</td></tr>';
  }

  function bind() {
    groupMs = multiSelect($('groupMs'), {
      items: () => groups().map((g) => ({ value: g, label: g })),
      set: () => state.groups, allLabel: 'ทุก Product Group', unit: 'กลุ่ม',
      onChange: () => { fillProducts(); render(); },
    });
    productMs = multiSelect($('productMs'), {
      items: () => productsInGroup().slice().sort((a, b) => a.code.localeCompare(b.code)).map((p) => ({ value: p.code, label: p.code + ' · ' + p.name })),
      set: () => state.products, allLabel: 'ทุกสินค้าในกลุ่ม', unit: 'สินค้า',
      onChange: () => { fillProducts(); render(); },
    });
    const pickRow = (e) => {
      const tr = e.target.closest('tr[data-code]'); if (!tr) return;
      const p = DATA.products.find((x) => x.code === tr.dataset.code);
      if (state.groups.size && !state.groups.has(p.group)) state.groups.add(p.group);
      state.products = new Set([p.code]);
      fillProducts(); render();
      root.scrollIntoView({ behavior: 'smooth' });
    };
    $('tbody').onclick = pickRow;
    const runExport = async (keys) => {
      try { await exportExcel(keys); } catch (err) { MFN.ui.toast('Export ไม่สำเร็จ: ' + esc(err.message), 'err'); }
    };
    root.querySelectorAll('[data-export]').forEach((b) => { b.onclick = () => runExport([b.dataset.export]); });
    $('exportAll').onclick = () => runExport(['kpi', 'daily', 'sku', 'day', 'yield', 'table']);
    $('dayBody').onclick = pickRow;
    $('pieMode').querySelectorAll('[data-pie]').forEach((b) => {
      b.onclick = () => { if (state.pie.mode === b.dataset.pie || !dayCtx) return; state.pie.mode = b.dataset.pie; state.pie.pick = null; drawDayPie(); drawDayTable(); };
    });
    $('skuDay').onchange = (e) => { state.skuDay = e.target.value; renderDayList(selectedProducts(), state.from && state.to ? dateList(state.from, state.to) : []); };
    try { const v = localStorage.getItem('mfn.prod.workTime'); if (v && SHIFTS.some(([s]) => s === v)) $('shifts').value = v; } catch (e) { /* ไม่บังคับ */ }
    $('shifts').oninput = (e) => { try { localStorage.setItem('mfn.prod.workTime', e.target.value); } catch (err) { /* ไม่บังคับ */ } render(); };
    $('fromDate').onchange = (e) => { state.from = e.target.value; render(); };
    $('toDate').onchange = (e) => { state.to = e.target.value; render(); };
    const seg = (attr, key) => root.querySelectorAll('[' + attr + ']').forEach((b) => {
      b.classList.toggle('on', b.getAttribute(attr) === state[key]);
      b.onclick = () => { state[key] = b.getAttribute(attr); root.querySelectorAll('[' + attr + ']').forEach((x) => x.classList.toggle('on', x === b)); render(); };
    });
    seg('data-mode', 'mode'); seg('data-sort', 'sort');
    $('importBtn').onclick = () => $('fileInput').click();
    $('fileInput').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const btn = $('importBtn'); btn.disabled = true; btn.textContent = 'กำลังอ่านไฟล์…';
      try {
        await importExcel(f);
        fillProducts(); drawSource(); render();
      } catch (err) { MFN.ui.toast('อ่านไฟล์ไม่สำเร็จ: ' + esc(err.message), 'err'); }
      btn.disabled = false; btn.textContent = 'อัปเดตจากไฟล์ Excel';
      e.target.value = '';
    };
  }

  // ให้หน้าอื่นใช้ข้อมูลชุดเดียวกับหน้านี้ (การ์ด Capacity Standard บนหน้าภาพรวม)
  // คืน { products, start, end, exportedAt, isActualDay } หรือ null ถ้ายังไม่มีข้อมูล
  MFN.productionData = async function () {
    if (!DATA) {
      if (MFN.PRODUCTION_DATA && MFN.PRODUCTION_DATA.products && MFN.PRODUCTION_DATA.products.length) { loadFromRolling(MFN.PRODUCTION_DATA); resetDates(); }
      await loadSaved();
    }
    return DATA && { products: DATA.products, start: DATA.start, end: DATA.end, exportedAt: DATA.exportedAt, isActualDay };
  };

  V.production = async function (view, query) {
    const live = MFN.app.current();
    view.innerHTML = MFN.ui.loadingHtml || '<div class="card empty">กำลังโหลด…</div>';
    await loadScript(CHART_JS);
    MFN.chart3d.install();   // กราฟแท่ง/วงกลม/เส้นแบบ 3 มิติ
    if (!DATA) {
      if (MFN.PRODUCTION_DATA && MFN.PRODUCTION_DATA.products && MFN.PRODUCTION_DATA.products.length) {
        loadFromRolling(MFN.PRODUCTION_DATA);
        resetDates();
      }
      await loadSaved();
    }
    if (!live()) return;
    view.innerHTML = TEMPLATE;
    root = view.querySelector('.prod');
    Object.keys(charts).forEach((k) => { charts[k].destroy(); delete charts[k]; });
    // วิศวกรดูได้อย่างเดียว — ปุ่มอัปโหลดเฉพาะ admin, manager, supervisor
    const canUpload = MFN.ui.can('productionUpload');
    $('importBtn').hidden = !canUpload;
    if (!DATA) {
      // ยังไม่มีข้อมูล (เช่นบนเว็บจริงที่ไม่ได้แนบไฟล์ข้อมูล) — ให้นำเข้า Excel ก่อน
      root.querySelectorAll('section, .prod-filters, .section-tools').forEach((s) => { s.hidden = true; });
      $('exportAll').hidden = true;
      $('source').innerHTML = canUpload
        ? 'ยังไม่มีข้อมูลแผนผลิต — กด <b>อัปเดตจากไฟล์ Excel</b> แล้วเลือกไฟล์ที่ export จาก Rolling Plan (นำออกทุก Product)'
        : 'ยังไม่มีข้อมูลแผนผลิต — รอ Admin / ผู้จัดการ / หัวหน้างาน อัปโหลดข้อมูลก่อน';
      $('importBtn').onclick = () => $('fileInput').click();
      $('fileInput').onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        try { await importExcel(f); V.production(view); }
        catch (err) { MFN.ui.toast('อ่านไฟล์ไม่สำเร็จ: ' + esc(err.message), 'err'); }
      };
      return;
    }
    // เปิดจากอันดับบนหน้าภาพรวม: ?g=Product Group หรือ ?p=รหัสสินค้า → กรองให้ทันที (ช่วงวันที่เดิม)
    const qg = query && query.get('g'), qp = query && query.get('p');
    if (qg || qp) {
      const prod = qp && DATA.products.find((p) => p.code === qp);
      state.groups = new Set(prod ? [prod.group] : qg && DATA.products.some((p) => p.group === qg) ? [qg] : []);
      state.products = new Set(prod ? [prod.code] : []);
      history.replaceState(null, '', '#/production');
    }
    bind();
    fillProducts();
    drawSource();
    render();
    MFN.ui.onResize = () => { if (dayPiePaint && document.getElementById('pd-dayPie')) dayPiePaint(); };   // วงแหวน 3 มิติ (SVG) วาดใหม่ตามความกว้าง
  };
})();

// หน้าประวัติการซ่อมเครื่องจักร: Dashboard · ประวัติทั้งหมด · รออนุมัติ · กำหนดเปลี่ยนอะไหล่ · รายเครื่องจักร · ฟอร์มบันทึก · หน้ารายการ
// ช่างบันทึกอะไหล่ที่เปลี่ยน/ซ่อม (รูปก่อน+หลัง) → หัวหน้างาน → ผู้จัดการแผนก → ผู้จัดการฝ่าย อนุมัติ → ตัดสต็อก + กำหนดเปลี่ยนครั้งถัดไป
(function () {
  const RH = MFN.RH;
  const st = MFN.state;
  const api = MFN.api;
  const C = MFN.charts;
  const { esc, fmt, toast, modal, assetOf, thumbsHtml, fillThumbs, photoPicker } = MFN.ui;
  const user = () => st.user;
  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const d2 = (s) => { if (!s) return '–'; const d = RH.parse(String(s).slice(0, 10)); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getFullYear() + 543).slice(2)}`; };
  const badge = (def, plain) => `<span class="badge ${plain ? 'plain ' : ''}tone-${def.tone}">${esc(def.th)}</span>`;
  const stBadge = (s) => badge(RH.status[s]);
  const dueBadge = (k) => badge(RH.DUE[k], true);
  const assetName = (id) => assetOf(id).name;
  const lead = () => RH.can('cost', null, user());
  const TABS = [['dash', 'Dashboard'], ['list', 'ประวัติทั้งหมด'], ['pending', 'รออนุมัติ'], ['due', 'กำหนดเปลี่ยนอะไหล่'], ['assets', 'รายเครื่องจักร']];

  async function loadAll() {
    const [recs, scheds, items] = await Promise.all([api.listRepairs(), api.listPartSchedules(), api.listStockItems().catch(() => [])]);
    return { recs, scheds, items, itemById: new Map(items.map((i) => [i.id, i])) };
  }
  const mine = (recs) => recs.filter((r) => RH.can('approve', r, user()));
  const myReturned = (recs) => recs.filter((r) => r.status === 'RETURNED' && r.createdById === user().userId);

  MFN.views.repair = async function (view, parts, query) {
    if (parts[1] === 'new') return formPage(view, null, query);
    if (parts[1] === 'asset' && parts[2]) return assetPage(view, decodeURIComponent(parts[2]));
    if (parts[1] && parts[2] === 'edit') return formPage(view, parts[1], query);
    if (parts[1]) return detailPage(view, parts[1]);
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const data = await loadAll();
    if (!live()) return;
    const tab = TABS.some((t) => t[0] === query.get('tab')) ? query.get('tab') : 'dash';
    const nMine = mine(data.recs).length + myReturned(data.recs).length;
    const t = RH.today();
    const nDue = data.scheds.filter((s) => s.status === 'ACTIVE' && ['over', 'today', 'd7'].includes(RH.dueState(s, t))).length;
    view.innerHTML = `
      <div class="page-head"><div><h1>ประวัติการซ่อมเครื่องจักร</h1>
        <p class="muted">บันทึกอะไหล่ที่เปลี่ยน / ซ่อม · อนุมัติ 3 ขั้น · กำหนดเปลี่ยนครั้งถัดไปอัตโนมัติ · ตรวจสต็อกคลังซ่อมบำรุง</p></div>
        <div class="prj-head-tools"><button type="button" class="btn" id="rhXl">⬇ Excel</button>
          <a class="btn primary" href="#/repair/new">+ บันทึกการซ่อม / เปลี่ยนอะไหล่</a></div></div>
      <div class="pm-tabs seg" role="tablist" aria-label="มุมมองประวัติการซ่อม">${TABS.map(([k, n]) => {
        const c = k === 'pending' ? nMine : k === 'due' ? nDue : 0;
        return `<button type="button" role="tab" data-tab="${k}" aria-pressed="${k === tab}" aria-selected="${k === tab}">${n}${c ? ` <span class="rh-tab-n">${c}</span>` : ''}</button>`;
      }).join('')}</div>
      <div id="rhBox"></div>`;
    view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { location.hash = '#/repair?tab=' + b.dataset.tab; }));
    document.getElementById('rhXl').onclick = () => exportAll(data);
    const box = document.getElementById('rhBox');
    ({ dash: tabDash, list: tabList, pending: tabPending, due: tabDue, assets: tabAssets })[tab](box, data, query);
  };

  // ---------- แถวรายการ (ใช้หลายหน้า) ----------
  function recRow(r) {
    const a = assetOf(r.assetId);
    const np = r.parts.length, rep = r.parts.filter((x) => x.action === 'REPLACE').length;
    return `<a class="rh-item" href="#/repair/${esc(r.id)}">
      <div class="rh-item-main"><div class="row-sub mono">${esc(r.number)} · ${d2(r.workDate)}</div>
        <div class="row-title">${esc(r.title)}</div>
        <div class="row-sub">${esc(a.name)} <span class="mono">${esc(a.code)}</span> · ${esc(a.location)}</div></div>
      <div class="rh-item-parts"><small>อะไหล่</small><b>${np} รายการ</b><small>เปลี่ยน ${rep} · ซ่อม ${np - rep}</small></div>
      <div class="rh-item-st">${stBadge(r.status)}<div class="row-sub">${esc(r.createdByName)}</div>
        ${r.cost && RH.costTotal(r.cost) ? `<div class="row-sub">${RH.baht(RH.costTotal(r.cost))} ฿</div>` : ''}</div></a>`;
  }
  const recList = (rows, empty) => (rows.length ? `<div class="rh-list">${rows.map(recRow).join('')}</div>` : `<div class="empty">${empty}</div>`);

  // ---------- Dashboard ----------
  function tabDash(box, data, query) {
    const t = RH.today(), thisY = Number(t.slice(0, 4));
    const years = [...new Set(data.recs.map((r) => Number(r.workDate.slice(0, 4))).concat(thisY))].sort((a, b) => b - a);
    const y = Number(query.get('y')) || thisY;
    const recs = data.recs.filter((r) => r.workDate.startsWith(String(y)));
    const ok = recs.filter((r) => r.status === 'APPROVED');
    const pend = data.recs.filter((r) => RH.PENDING.includes(r.status));
    const lines = ok.flatMap((r) => r.parts);
    const act = data.scheds.filter((s) => s.status === 'ACTIVE');
    const in30 = act.filter((s) => RH.dueState(s, t) !== 'later');
    const over = act.filter((s) => RH.dueState(s, t) === 'over');
    const short = in30.filter((s) => !['ok'].includes(RH.stockState(data.itemById.get(s.stockItemId), s.qty).k));
    const money = lead();
    const cost = ok.reduce((a, r) => a + RH.costTotal(r.cost), 0);
    // เครื่องจักรที่ซ่อมบ่อย (รายการที่อนุมัติแล้วในปี)
    const byAsset = new Map();
    ok.forEach((r) => { const g = byAsset.get(r.assetId) || { id: r.assetId, label: assetName(r.assetId), count: 0, cost: 0 }; g.count++; g.cost += RH.costTotal(r.cost); byAsset.set(r.assetId, g); });
    const top = [...byAsset.values()].sort((a, b) => b.count - a.count || b.cost - a.cost).slice(0, 10);
    const topCost = [...byAsset.values()].filter((g) => g.cost > 0).sort((a, b) => b.cost - a.cost).slice(0, 10);
    // อะไหล่ที่เปลี่ยนบ่อย
    const byPart = new Map();
    lines.filter((x) => x.action === 'REPLACE').forEach((x) => { const k = x.stockItemId || x.partName.toLowerCase(); const g = byPart.get(k) || { label: x.partName, count: 0 }; g.count += x.qty; byPart.set(k, g); });
    const topPart = [...byPart.values()].sort((a, b) => b.count - a.count).slice(0, 10);
    const share = (arr) => { const n = arr.reduce((a, g) => a + g.count, 0) || 1; return arr.map((g) => Object.assign({}, g, { share: (g.count / n) * 100 })); };
    box.innerHTML = `
      <div class="rh-year"><label class="flt"><span>ปี</span><select id="rhYear">${years.map((v) => `<option value="${v}" ${v === y ? 'selected' : ''}>ปี ${v + 543} (${v})</option>`).join('')}</select></label></div>
      <div class="kpis kpis-5">
        <a class="card kpi" href="#/repair?tab=list"><div class="label">บันทึกการซ่อม (ปี ${y + 543})</div><div class="value">${recs.length}</div><div class="kpi-sub">อนุมัติแล้ว ${ok.length}</div></a>
        <div class="card kpi"><div class="label">อะไหล่ที่เปลี่ยน / ซ่อม</div><div class="value">${lines.length}</div>
          <div class="kpi-sub">เปลี่ยน ${lines.filter((x) => x.action === 'REPLACE').length} · ซ่อม ${lines.filter((x) => x.action === 'REPAIR').length} รายการ</div></div>
        <a class="card kpi" href="#/repair?tab=pending"><div class="label">รออนุมัติ</div><div class="value ${mine(data.recs).length ? 'alert' : ''}">${pend.length}</div>
          <div class="kpi-sub">${mine(data.recs).length ? `<span class="bad">รอคุณอนุมัติ ${mine(data.recs).length}</span>` : 'ไม่มีรายการรอคุณ'}</div></a>
        <a class="card kpi" href="#/repair?tab=due"><div class="label">ถึงกำหนดเปลี่ยน (30 วัน)</div><div class="value ${over.length ? 'alert' : ''}">${in30.length}</div>
          <div class="kpi-sub">${over.length ? `<span class="bad">เลยกำหนด ${over.length}</span>` : 'ไม่มีที่เลยกำหนด'}</div></a>
        <a class="card kpi" href="#/repair?tab=due&s=short"><div class="label">อะไหล่ไม่พอ (ที่ถึงกำหนด 30 วัน)</div><div class="value ${short.length ? 'alert' : ''}">${short.length}</div>
          <div class="kpi-sub">${short.length ? '<span class="bad">ต้องสั่งซื้อ / ตรวจสอบ</span>' : 'มีของในคลังพอ'}</div></a>
      </div>
      ${money ? `<div class="kpis kpis-4 prj-money-kpis">
        <div class="card kpi"><div class="label">ค่าใช้จ่ายซ่อมรวม (ปี ${y + 543})</div><div class="value">${RH.baht(cost)} <span class="value-of">฿</span></div><div class="kpi-sub">${ok.filter((r) => r.cost).length} รายการที่บันทึกค่าใช้จ่าย</div></div>
        <div class="card kpi"><div class="label">ค่าอะไหล่</div><div class="value">${RH.baht(ok.reduce((a, r) => a + (r.cost ? r.cost.partsCost : 0), 0))} <span class="value-of">฿</span></div></div>
        <div class="card kpi"><div class="label">ค่าแรง</div><div class="value">${RH.baht(ok.reduce((a, r) => a + (r.cost ? r.cost.laborCost : 0), 0))} <span class="value-of">฿</span></div></div>
        <div class="card kpi"><div class="label">ค่าซ่อมภายนอก</div><div class="value">${RH.baht(ok.reduce((a, r) => a + (r.cost ? r.cost.outsideCost : 0), 0))} <span class="value-of">฿</span></div></div>
      </div>` : ''}
      <div class="grid prj-grid-2" style="margin-bottom:16px">
        <section class="card"><div class="card-head"><h2>เครื่องจักรที่ซ่อมบ่อย</h2><span class="muted" style="font-size:13px">ครั้ง (อนุมัติแล้ว)</span></div>
          <div class="card-pad prj-chart" id="rhTop">${top.length ? '' : '<div class="empty">ยังไม่มีข้อมูล</div>'}</div></section>
        <section class="card"><div class="card-head"><h2>อะไหล่ที่เปลี่ยนบ่อย</h2><span class="muted" style="font-size:13px">จำนวนที่เปลี่ยน</span></div>
          <div class="card-pad prj-chart" id="rhPart">${topPart.length ? '' : '<div class="empty">ยังไม่มีข้อมูล</div>'}</div></section>
      </div>
      ${money && topCost.length ? `<section class="card" style="margin-bottom:16px"><div class="card-head"><h2>ค่าใช้จ่ายสูงสุดรายเครื่อง</h2></div>
        <div style="overflow-x:auto"><table class="num-table wide"><thead><tr><th>เครื่องจักร</th><th class="n">ครั้ง</th><th class="n">ค่าใช้จ่าย (฿)</th></tr></thead>
          <tbody>${topCost.map((g) => `<tr data-href="#/repair/asset/${encodeURIComponent(g.id)}"><td>${esc(g.label)}</td><td class="n">${g.count}</td><td class="n">${RH.baht(g.cost)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
      <div class="grid prj-grid-2">
        <section class="card"><div class="card-head"><h2>ถึงกำหนดเปลี่ยนเร็ว ๆ นี้</h2><a class="btn sm" href="#/repair?tab=due">ดูทั้งหมด</a></div>
          <div class="card-pad">${in30.length ? dueTable(in30.slice(0, 10), data, true) : '<div class="empty">ไม่มีอะไหล่ที่ถึงกำหนดภายใน 30 วัน</div>'}</div></section>
        <section class="card"><div class="card-head"><h2>บันทึกล่าสุด</h2><a class="btn sm" href="#/repair?tab=list">ดูทั้งหมด</a></div>
          ${recList(data.recs.slice(0, 8), 'ยังไม่มีการบันทึก — กด "+ บันทึกการซ่อม / เปลี่ยนอะไหล่"')}</section>
      </div>`;
    document.getElementById('rhYear').onchange = (e) => { location.hash = '#/repair?tab=dash&y=' + e.target.value; };
    box.querySelectorAll('tr[data-href]').forEach((tr) => tr.addEventListener('click', () => { location.hash = tr.dataset.href; }));
    const paint = () => {
      const a = document.getElementById('rhTop'), b = document.getElementById('rhPart');
      if (a && top.length) a.innerHTML = C.hbar(share(top), a.clientWidth - 32, { val: (v) => v + ' ครั้ง', what: 'ซ่อม', tipVal: (v) => v + ' ครั้ง' });
      if (b && topPart.length) b.innerHTML = C.hbar(share(topPart), b.clientWidth - 32, { val: (v) => RH.fmtQ(v), what: 'เปลี่ยน', tipVal: (v) => RH.fmtQ(v) + ' ชิ้น' });
    };
    paint();
    MFN.ui.onResize = paint;
  }

  // ---------- ประวัติทั้งหมด ----------
  const F = { q: '', status: '', zone: '' };
  function tabList(box, data) {
    const zones = [...new Set(data.recs.map((r) => assetOf(r.assetId).zone).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    box.innerHTML = `<div class="card">
      <div class="filters"><input type="search" id="rq" placeholder="ค้นหา เลขที่ / หัวข้อ / เครื่องจักร / อะไหล่ / ผู้บันทึก" value="${esc(F.q)}">
        <select id="rs" aria-label="สถานะ"><option value="">ทุกสถานะ</option>${Object.entries(RH.status).map(([k, v]) => `<option value="${k}" ${F.status === k ? 'selected' : ''}>${esc(v.th)}</option>`).join('')}</select>
        <select id="rz" aria-label="โซน"><option value="">ทุกโซน</option>${zones.map((z) => `<option ${F.zone === z ? 'selected' : ''}>${esc(z)}</option>`).join('')}</select></div>
      <div class="row-sub rh-count" id="rc"></div><div id="rl"></div></div>`;
    const draw = () => {
      const q = F.q.trim().toLowerCase();
      const rows = data.recs.filter((r) => (!F.status || r.status === F.status) && (!F.zone || assetOf(r.assetId).zone === F.zone)
        && (!q || [r.number, r.title, r.detail, r.createdByName, assetName(r.assetId), assetOf(r.assetId).code].concat(r.parts.map((x) => x.partName + ' ' + x.partModel)).join(' ').toLowerCase().includes(q)));
      document.getElementById('rc').textContent = `${rows.length} รายการ`;
      document.getElementById('rl').innerHTML = recList(rows, 'ไม่มีรายการตามเงื่อนไข');
    };
    document.getElementById('rq').addEventListener('input', (e) => { F.q = e.target.value; draw(); });
    document.getElementById('rs').onchange = (e) => { F.status = e.target.value; draw(); };
    document.getElementById('rz').onchange = (e) => { F.zone = e.target.value; draw(); };
    draw();
  }

  // ---------- รออนุมัติ ----------
  function tabPending(box, data) {
    const m = mine(data.recs), ret = myReturned(data.recs);
    const others = data.recs.filter((r) => RH.PENDING.includes(r.status) && !m.includes(r));
    box.innerHTML = `
      ${ret.length ? `<section class="card rh-sec"><div class="card-head"><h2>↩ ถูกส่งกลับให้คุณแก้ไข</h2><span class="badge tone-orange">${ret.length}</span></div>${recList(ret, '')}</section>` : ''}
      <section class="card rh-sec"><div class="card-head"><h2>รอคุณอนุมัติ</h2>${m.length ? `<span class="badge tone-red">${m.length}</span>` : ''}</div>
        ${recList(m, RH.roles.lead.includes(user().role) ? 'ไม่มีรายการรอคุณอนุมัติ' : 'การอนุมัติทำโดยหัวหน้างาน → ผู้จัดการแผนก → ผู้จัดการฝ่าย')}</section>
      <section class="card rh-sec"><div class="card-head"><h2>อยู่ระหว่างอนุมัติ (ขั้นอื่น)</h2><span class="muted" style="font-size:13px">${others.length} รายการ</span></div>
        ${recList(others, 'ไม่มี')}</section>`;
  }

  // ---------- กำหนดเปลี่ยนอะไหล่ ----------
  function dueTable(rows, data, compact) {
    const t = RH.today();
    return `<div style="overflow-x:auto"><table class="ot-table rh-due-t"><thead><tr><th>กำหนดเปลี่ยน</th><th>เครื่องจักร / อะไหล่</th>${compact ? '' : '<th>รอบ</th>'}<th>สต็อกคลังซ่อมบำรุง</th>${compact ? '' : '<th></th>'}</tr></thead>
      <tbody>${rows.map((s) => {
        const k = RH.dueState(s, t), it = data.itemById.get(s.stockItemId), ss = RH.stockState(it, s.qty), n = RH.daysBetween(t, s.dueDate);
        return `<tr><td data-lbl="กำหนดเปลี่ยน"><b>${d2(s.dueDate)}</b><div>${dueBadge(k)}</div>
            ${s.status === 'ACTIVE' ? `<div class="row-sub">${n < 0 ? 'เลยมา ' + -n + ' วัน' : n === 0 ? 'วันนี้' : 'อีก ' + n + ' วัน'}</div>` : ''}</td>
          <td data-lbl="เครื่องจักร / อะไหล่"><a href="#/repair/asset/${encodeURIComponent(s.assetId)}"><b>${esc(assetName(s.assetId))}</b></a>
            <div>${esc(s.partName)} ×${RH.fmtQ(s.qty)} ${esc(s.unit)}</div>${s.partModel ? `<div class="row-sub">${esc(s.partModel)}</div>` : ''}</td>
          ${compact ? '' : `<td data-lbl="รอบ">${esc(RH.intervalLabel(s.intervalMonths))}<div class="row-sub">เปลี่ยนล่าสุด ${d2(s.lastDate)}</div></td>`}
          <td data-lbl="สต็อก">${s.status === 'ACTIVE' ? badge(ss, true) + (ss.k !== 'ok' && ss.k !== 'none' ? '<div class="row-sub bad">ต้องสั่งซื้อ / ตรวจนับ</div>' : ss.k === 'none' ? '<div class="row-sub">ซื้อภายนอก</div>' : '') : '–'}</td>
          ${compact ? '' : `<td class="rh-due-act">${s.status === 'ACTIVE' ? `<a class="btn sm primary" href="#/repair/new?a=${encodeURIComponent(s.assetId)}&sch=${esc(s.id)}">บันทึกการเปลี่ยน</a>
            ${RH.can('schedule', null, user()) ? `<button type="button" class="btn sm" data-resch="${esc(s.id)}">เลื่อน</button><button type="button" class="btn sm danger" data-schcancel="${esc(s.id)}">ยกเลิก</button>` : ''}`
            : s.doneRecordId ? `<a class="btn sm" href="#/repair/${esc(s.doneRecordId)}">ดูรายการที่เปลี่ยน</a>` : ''}</td>`}</tr>`;
      }).join('')}</tbody></table></div>`;
  }
  function tabDue(box, data, query) {
    const t = RH.today();
    const f = { s: query.get('s') || '', q: '' };
    const KEYS = [['', 'ทั้งหมดที่ยังไม่เปลี่ยน'], ['soon', 'ภายใน 30 วัน (รวมเลยกำหนด)'], ['over', 'เลยกำหนด'], ['short', 'อะไหล่ไม่พอ / ไม่มีในสต็อก'], ['done', 'เปลี่ยนแล้ว / ยกเลิก']];
    box.innerHTML = `<div class="card">
      <div class="filters"><select id="ds" aria-label="สถานะ">${KEYS.map(([k, n]) => `<option value="${k}" ${f.s === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <input type="search" id="dq" placeholder="ค้นหาเครื่องจักร / อะไหล่"></div>
      <div class="card-pad"><div class="row-sub" id="dc"></div><div id="dl"></div>
        <p class="row-sub" style="margin-top:10px">ระบบสร้างกำหนดเปลี่ยนเมื่อ<b>อนุมัติขั้นสุดท้าย</b> (ตามรอบที่ช่างตั้งไว้) · เตือนเข้ากลุ่ม Telegram 08:00 น. ล่วงหน้า 30 วัน · 7 วัน · วันครบกำหนด · เลยกำหนด (ซ้ำทุกวันจันทร์) พร้อมเช็คสต็อก
          · บันทึกการเปลี่ยนชิ้นเดิมแล้วอนุมัติครบ = ปิดกำหนดเดิมอัตโนมัติ</p></div></div>`;
    const draw = () => {
      const q = f.q.trim().toLowerCase();
      const rows = data.scheds.filter((s) => {
        const k = RH.dueState(s, t);
        if (f.s === 'done') { if (s.status === 'ACTIVE') return false; } else if (s.status !== 'ACTIVE') return false;
        if (f.s === 'soon' && k === 'later') return false;
        if (f.s === 'over' && k !== 'over') return false;
        if (f.s === 'short' && RH.stockState(data.itemById.get(s.stockItemId), s.qty).k === 'ok') return false;
        return !q || [assetName(s.assetId), s.partName, s.partModel].join(' ').toLowerCase().includes(q);
      });
      if (f.s === 'done') rows.reverse();
      document.getElementById('dc').textContent = `${rows.length} รายการ`;
      document.getElementById('dl').innerHTML = rows.length ? dueTable(rows, data) : '<div class="empty">ไม่มีกำหนดเปลี่ยนตามเงื่อนไข</div>';
    };
    document.getElementById('ds').onchange = (e) => { f.s = e.target.value; history.replaceState(null, '', '#/repair?tab=due' + (f.s ? '&s=' + f.s : '')); draw(); };
    document.getElementById('dq').addEventListener('input', (e) => { f.q = e.target.value; draw(); });
    box.addEventListener('click', (e) => {
      const r = e.target.closest('[data-resch]'), c = e.target.closest('[data-schcancel]');
      if (r) scheduleModal(data.scheds.find((s) => s.id === r.dataset.resch), 'reschedule');
      if (c) scheduleModal(data.scheds.find((s) => s.id === c.dataset.schcancel), 'cancel');
    });
    draw();
  }
  function scheduleModal(s, action) {
    const resch = action === 'reschedule';
    const m = modal(`<form class="card modal" role="dialog" aria-modal="true" aria-labelledby="smT" id="smF"><div class="card-pad">
      <h2 id="smT">${resch ? 'เลื่อนกำหนดเปลี่ยน' : 'ยกเลิกกำหนดเปลี่ยน'}</h2>
      <p class="row-sub">${esc(assetName(s.assetId))} — ${esc(s.partName)} · กำหนดเดิม ${d2(s.dueDate)}</p>
      <div class="form" style="padding:0">
        ${resch ? `<div class="field full"><label for="smD">วันที่ใหม่</label><input type="date" id="smD" min="${RH.today()}" value="${s.dueDate < RH.today() ? RH.addDays(RH.today(), 7) : s.dueDate}" required></div>` : ''}
        <div class="field full"><label for="smN">เหตุผล <span class="req">*</span></label><textarea id="smN" maxlength="300" required placeholder="${resch ? 'เช่น รออะไหล่ / รอหยุดไลน์' : 'เช่น ถอดเครื่องออกแล้ว / เปลี่ยนรุ่นอะไหล่'}"></textarea></div></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button><button type="submit" class="btn ${resch ? 'primary' : 'danger'}">${resch ? 'บันทึกวันใหม่' : 'ยกเลิกกำหนดนี้'}</button></div></form>`);
    m.el.querySelector('#smF').onsubmit = async (e) => {
      e.preventDefault();
      const b = m.el.querySelector('[type=submit]'); b.disabled = true;
      try { await api.partScheduleAction(s.id, action, resch ? m.el.querySelector('#smD').value : null, m.el.querySelector('#smN').value); m.close(); toast(resch ? 'เลื่อนกำหนดแล้ว' : 'ยกเลิกกำหนดแล้ว'); MFN.app.route(); }
      catch (err) { toast(esc(err.message), 'err'); b.disabled = false; }
    };
  }

  // ---------- รายเครื่องจักร ----------
  function tabAssets(box, data) {
    const t = RH.today();
    const m = new Map();
    const get = (id) => m.get(id) || m.set(id, { id, n: 0, ok: 0, last: '', next: null, over: 0, cost: 0 }).get(id);
    data.recs.forEach((r) => { const g = get(r.assetId); g.n++; if (r.status === 'APPROVED') { g.ok++; g.cost += RH.costTotal(r.cost); } if (r.workDate > g.last) g.last = r.workDate; });
    data.scheds.filter((s) => s.status === 'ACTIVE').forEach((s) => { const g = get(s.assetId); if (!g.next || s.dueDate < g.next) g.next = s.dueDate; if (RH.dueState(s, t) === 'over') g.over++; });
    const rows = [...m.values()].sort((a, b) => (a.next || '9').localeCompare(b.next || '9') || b.n - a.n);
    const money = lead();
    box.innerHTML = `<div class="card"><div class="filters"><input type="search" id="aq" placeholder="ค้นหาเครื่องจักร / รหัส / ตำแหน่ง"></div>
      <div class="card-pad"><p class="row-sub" style="margin:0 0 8px">เครื่องจักรที่มีประวัติการซ่อมหรือกำหนดเปลี่ยนอะไหล่ · ค้นหาเครื่องอื่นได้ในช่องด้านบน แล้วกดเพื่อดูประวัติ</p><div id="al"></div></div></div>`;
    const draw = () => {
      const q = document.getElementById('aq').value.trim().toLowerCase();
      const pick = q ? st.assets.filter((a) => [a.name, a.code, a.location, a.zone].join(' ').toLowerCase().includes(q)).slice(0, 80).map((a) => m.get(a.id) || { id: a.id, n: 0, ok: 0, last: '', next: null, over: 0, cost: 0 }) : rows;
      document.getElementById('al').innerHTML = pick.length ? `<div style="overflow-x:auto"><table class="ot-table"><thead><tr><th>เครื่องจักร</th><th class="n">บันทึก</th><th>ซ่อมล่าสุด</th><th>เปลี่ยนอะไหล่ครั้งถัดไป</th>${money ? '<th class="n">ค่าใช้จ่าย (฿)</th>' : ''}</tr></thead>
        <tbody>${pick.map((g) => { const a = assetOf(g.id); return `<tr data-href="#/repair/asset/${encodeURIComponent(g.id)}">
          <td data-lbl="เครื่องจักร"><b>${esc(a.name)}</b><div class="row-sub"><span class="mono">${esc(a.code)}</span> · ${esc(a.location)}</div></td>
          <td class="n" data-lbl="บันทึก">${g.n}</td><td data-lbl="ซ่อมล่าสุด">${d2(g.last)}</td>
          <td data-lbl="ครั้งถัดไป">${g.next ? d2(g.next) + ' ' + dueBadge(RH.dueState({ status: 'ACTIVE', dueDate: g.next }, t)) : '–'}${g.over > 1 ? ` <span class="row-sub bad">เลย ${g.over} รายการ</span>` : ''}</td>
          ${money ? `<td class="n" data-lbl="ค่าใช้จ่าย">${g.cost ? RH.baht(g.cost) : '–'}</td>` : ''}</tr>`; }).join('')}</tbody></table></div>`
        : '<div class="empty">ไม่พบเครื่องจักร</div>';
      box.querySelectorAll('tr[data-href]').forEach((tr) => tr.addEventListener('click', () => { location.hash = tr.dataset.href; }));
    };
    document.getElementById('aq').addEventListener('input', draw);
    draw();
  }

  // ---------- หน้าเครื่องจักร: ไทม์ไลน์การซ่อม + กำหนดเปลี่ยน ----------
  async function assetPage(view, id) {
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const [recs, scheds, items] = await Promise.all([api.listRepairs({ assetId: id }), api.listPartSchedules({ assetId: id }), api.listStockItems().catch(() => [])]);
    if (!live()) return;
    const data = { recs, scheds, items, itemById: new Map(items.map((i) => [i.id, i])) };
    const a = assetOf(id), t = RH.today();
    const ok = recs.filter((r) => r.status === 'APPROVED');
    const act = scheds.filter((s) => s.status === 'ACTIVE');
    const next = act[0];
    const money = lead();
    view.innerHTML = `<div id="rhAsset"><a class="back" href="#/repair?tab=assets">← กลับไปรายเครื่องจักร</a>
      <div class="page-head"><div><div class="muted mono">${esc(a.code)}</div><h1>${esc(a.name)}</h1><p class="muted">${esc(a.location)} · ${esc(a.zone)}</p></div>
        <div class="prj-head-tools"><a class="btn primary" href="#/repair/new?a=${encodeURIComponent(id)}">+ บันทึกการซ่อมเครื่องนี้</a></div></div>
      <div class="kpis kpis-4">
        <div class="card kpi"><div class="label">บันทึกการซ่อม</div><div class="value">${recs.length}</div><div class="kpi-sub">อนุมัติแล้ว ${ok.length}</div></div>
        <div class="card kpi"><div class="label">อะไหล่ที่เปลี่ยน (อนุมัติแล้ว)</div><div class="value">${ok.reduce((n, r) => n + r.parts.filter((x) => x.action === 'REPLACE').length, 0)}</div>
          <div class="kpi-sub">ซ่อม ${ok.reduce((n, r) => n + r.parts.filter((x) => x.action === 'REPAIR').length, 0)} รายการ</div></div>
        <div class="card kpi"><div class="label">เปลี่ยนอะไหล่ครั้งถัดไป</div><div class="value" style="font-size:22px">${next ? d2(next.dueDate) : '–'}</div>
          <div class="kpi-sub">${next ? esc(next.partName) + ' ' + dueBadge(RH.dueState(next, t)) : 'ยังไม่มีกำหนด'}</div></div>
        ${money ? `<div class="card kpi"><div class="label">ค่าใช้จ่ายซ่อมรวม</div><div class="value">${RH.baht(ok.reduce((n, r) => n + RH.costTotal(r.cost), 0))} <span class="value-of">฿</span></div></div>`
          : `<div class="card kpi"><div class="label">ซ่อมล่าสุด</div><div class="value" style="font-size:22px">${recs[0] ? d2(recs[0].workDate) : '–'}</div></div>`}
      </div>
      <section class="card rh-sec"><div class="card-head"><h2>กำหนดเปลี่ยนอะไหล่</h2><span class="muted" style="font-size:13px">${act.length} รายการที่ยังไม่เปลี่ยน</span></div>
        <div class="card-pad">${act.length ? dueTable(act, data) : '<div class="empty">ยังไม่มีกำหนดเปลี่ยน — ตั้ง "รอบเปลี่ยนครั้งถัดไป" ตอนบันทึกการเปลี่ยนอะไหล่</div>'}</div></section>
      <section class="card rh-sec"><div class="card-head"><h2>ไทม์ไลน์การซ่อม / เปลี่ยนอะไหล่</h2></div>
        <div class="card-pad">${recs.length ? `<ol class="rh-tl">${recs.map((r) => `<li class="s-${r.status.toLowerCase()}">
          <div class="rh-tl-date">${d2(r.workDate)}</div>
          <a class="rh-tl-body" href="#/repair/${esc(r.id)}"><div><b>${esc(r.title)}</b> ${stBadge(r.status)}</div>
            <ul class="rh-tl-parts">${r.parts.map((x) => `<li><span class="badge plain tone-${x.action === 'REPLACE' ? 'blue' : 'amber'}">${RH.actions[x.action]}</span> ${esc(x.partName)} ×${RH.fmtQ(x.qty)} ${esc(x.unit)}${x.nextMonths ? ` <span class="row-sub">· รอบถัดไป ${esc(RH.intervalLabel(x.nextMonths))}</span>` : ''}</li>`).join('')}</ul>
            <div class="row-sub mono">${esc(r.number)} · ${esc(r.createdByName)}${money && r.cost ? ' · ' + RH.baht(RH.costTotal(r.cost)) + ' ฿' : ''}</div></a></li>`).join('')}</ol>`
          : '<div class="empty">เครื่องนี้ยังไม่มีประวัติการซ่อมในระบบ</div>'}</div></section></div>`;
    document.getElementById('rhAsset').addEventListener('click', (e) => {
      const r = e.target.closest('[data-resch]'), c = e.target.closest('[data-schcancel]');
      if (r) scheduleModal(scheds.find((s) => s.id === r.dataset.resch), 'reschedule');
      if (c) scheduleModal(scheds.find((s) => s.id === c.dataset.schcancel), 'cancel');
    });
  }

  // ---------- หน้ารายการ ----------
  async function detailPage(view, id) {
    const live = MFN.app.current();
    if (!view.querySelector('[data-rh="' + id + '"]')) MFN.ui.showLoading(view);
    const [r, items] = await Promise.all([api.getRepair(id), api.listStockItems().catch(() => [])]);
    if (!live()) return;
    const itemById = new Map(items.map((i) => [i.id, i]));
    const a = assetOf(r.assetId), u = user();
    const stopped = ['RETURNED', 'REJECTED', 'CANCELLED'].includes(r.status);
    // ขั้นตอน: บันทึก → ขั้น 1 → ขั้น 2 → ขั้นสุดท้าย (ขั้นที่ผู้บันทึกข้ามได้ = ✓ อัตโนมัติ)
    const order = ['SUBMITTED', 'SUP_APPROVED', 'MGR_APPROVED', 'APPROVED'];
    const startIdx = order.indexOf(RH.startStatus(r.createdByRole) === 'APPROVED' ? 'APPROVED' : RH.startStatus(r.createdByRole));
    const idx = stopped ? -1 : order.indexOf(r.status);
    const logOf = (re) => r.log.slice().reverse().find((l) => re.test(l.action));
    const steps = [['บันทึก', 'ผู้บันทึก', /บันทึก|แก้ไขแล้ว/], ['ขั้นที่ 1', 'หัวหน้างาน', /ขั้นที่ 1/], ['ขั้นที่ 2', 'ผู้จัดการแผนก', /ขั้นที่ 2/], ['ขั้นสุดท้าย', 'ผู้จัดการฝ่าย', /ขั้นสุดท้าย/]].map(([n, who, re], i) => {
      const skipped = i > 0 && i <= startIdx && !logOf(re);
      const done = i === 0 || (idx >= 0 && i <= idx);
      const cur = !stopped && i === idx + 1;
      const h = logOf(re);
      return `<div class="step ${done ? 'done' : cur ? 'current' : ''}"><div class="dot">${done ? '✓' : i}</div><div class="st-name">${n}</div><div class="st-owner">${who}</div>
        ${cur ? '<div class="when st-wait">รออนุมัติ</div>' : done && h ? `<div class="when">${esc(h.by)}<br>${fmt(h.at)}</div>` : done && skipped ? '<div class="when">ข้าม (ผู้บันทึกเป็น' + who + ')</div>' : ''}</div>`;
    }).join('');
    const acts = [];
    if (RH.can('approve', r, u)) acts.push(['approve', r.status === 'MGR_APPROVED' ? '✓ อนุมัติขั้นสุดท้าย' : '✓ อนุมัติ', 'primary']);
    if (RH.can('return', r, u)) acts.push(['return', '↩ ส่งกลับให้แก้ไข', '']);
    if (RH.can('reject', r, u)) acts.push(['reject', 'ไม่อนุมัติ (ปิดรายการ)', 'danger']);
    if (RH.can('edit', r, u)) acts.push(['edit', '✏️ แก้ไขแล้วส่งใหม่', 'primary']);
    if (RH.can('cancel', r, u)) acts.push(['cancel', 'ยกเลิกรายการ', 'danger']);
    const money = lead();
    const c = r.cost || {};
    view.innerHTML = `<div data-rh="${esc(r.id)}">
      <a class="back" href="#/repair?tab=list">← กลับไปประวัติทั้งหมด</a>
      <div class="page-head"><div><div class="muted mono">${esc(r.number)} · ${d2(r.workDate)}</div>
        <div class="detail-title"><h1>${esc(r.title)}</h1>${stBadge(r.status)}</div></div></div>
      <div class="card" style="margin-bottom:16px">
        <div class="stepper rh-stepper">${steps}</div>
        ${r.status === 'APPROVED' ? `<div class="station-note tone-green">✓ อนุมัติครบแล้ว${r.approvedAt ? ' · ' + fmt(r.approvedAt) : ''} — ตัดสต็อกรายการที่เบิกจากคลัง และสร้างกำหนดเปลี่ยนครั้งถัดไปแล้ว</div>`
          : stopped ? `<div class="stopped tone-${RH.status[r.status].tone}">${esc(RH.status[r.status].th)}${r.returnNote ? ' — ' + esc(r.returnNote) : ''}</div>`
          : `<div class="station-note tone-${RH.status[r.status].tone}">${esc(RH.waitText(r))}</div>`}
      </div>
      <div class="grid grid-2">
        <div class="stack">
          <div class="card card-pad"><dl class="info" style="margin:0">
            <div><dt>เครื่องจักร</dt><dd><a href="#/repair/asset/${encodeURIComponent(r.assetId)}">${esc(a.name)}</a><div class="row-sub mono">${esc(a.code)}</div></dd></div>
            <div><dt>ตำแหน่ง · โซน</dt><dd>${esc(a.location)} · ${esc(a.zone)}</dd></div>
            <div><dt>วันที่ซ่อม / เปลี่ยน</dt><dd>${d2(r.workDate)}</dd></div>
            <div><dt>ผู้บันทึก</dt><dd>${esc(r.createdByName)}<div class="row-sub">${fmt(r.createdAt)}</div></dd></div>
            ${r.requestId ? `<div><dt>ใบแจ้งซ่อม</dt><dd><a href="#/requests/${esc(r.requestId)}">เปิดใบแจ้งซ่อม</a></dd></div>` : ''}
            ${r.pmJobId ? `<div><dt>งาน PM</dt><dd><a href="#/pm/job/${esc(r.pmJobId)}">เปิดงาน PM</a></dd></div>` : ''}
          </dl>${r.detail ? `<h3 class="photo-h" style="margin-top:12px">รายละเอียด / สาเหตุ / วิธีแก้</h3><p class="desc">${esc(r.detail)}</p>` : ''}</div>
          <div class="card"><div class="card-head"><h2>อะไหล่ที่เปลี่ยน / ซ่อม</h2><span class="muted" style="font-size:13px">${r.parts.length} รายการ</span></div>
            <div style="overflow-x:auto"><table class="ot-table rh-parts-t"><thead><tr><th>#</th><th>อะไหล่</th><th class="n">จำนวน</th><th>คลัง</th><th>รอบเปลี่ยนครั้งถัดไป</th></tr></thead>
              <tbody>${r.parts.map((x) => { const it = itemById.get(x.stockItemId), ss = RH.stockState(it, x.qty);
                return `<tr><td data-lbl="#">${x.line}</td>
                  <td data-lbl="อะไหล่"><span class="badge plain tone-${x.action === 'REPLACE' ? 'blue' : 'amber'}">${RH.actions[x.action]}</span> <b>${esc(x.partName)}</b>
                    ${x.partModel ? `<div class="row-sub">${esc(x.partModel)}</div>` : ''}${x.note ? `<div class="row-sub">${esc(x.note)}</div>` : ''}</td>
                  <td class="n" data-lbl="จำนวน">${RH.fmtQ(x.qty)} ${esc(x.unit)}</td>
                  <td data-lbl="คลัง">${x.fromStock ? (x.stockMoveId ? '<span class="badge plain tone-green">ตัดสต็อกแล้ว</span>' : '<span class="badge plain tone-cyan">เบิกจากคลัง (ตัดเมื่ออนุมัติครบ)</span>')
                    : x.stockItemId ? '<span class="badge plain tone-gray">ไม่ตัดสต็อก</span>' : '<span class="badge plain tone-gray">นอกสต็อก</span>'}
                    ${x.stockItemId && r.status !== 'APPROVED' ? `<div class="row-sub">${esc(ss.th)}</div>` : ''}</td>
                  <td data-lbl="รอบถัดไป">${x.nextMonths ? `${esc(RH.intervalLabel(x.nextMonths))}<div class="row-sub">ครบกำหนด ${d2(RH.addMonths(r.workDate, x.nextMonths))}</div>` : '<span class="muted">ไม่กำหนด</span>'}</td></tr>`; }).join('')}</tbody></table></div></div>
          <div class="card card-pad"><div class="photo-sets">
            <div><h3 class="photo-h">รูปก่อนเปลี่ยน / ซ่อม</h3>${r.photoBefore ? `<div class="thumbs" id="rhB">${thumbsHtml([r.photoBefore])}</div>` : '<span class="muted">—</span>'}</div>
            <div><h3 class="photo-h">รูปหลังเปลี่ยน / ซ่อม</h3>${r.photoAfter ? `<div class="thumbs" id="rhA">${thumbsHtml([r.photoAfter])}</div>` : '<span class="muted">—</span>'}</div></div></div>
        </div>
        <div class="stack">
          <div class="card card-pad"><h2 style="margin-bottom:10px">ดำเนินการ</h2>
            ${acts.length ? `<div class="actions">${acts.map(([k, n, cls]) => `<button type="button" class="btn ${cls}" data-act="${k}">${n}</button>`).join('')}</div>`
              : `<p class="muted" style="margin:0">${RH.PENDING.includes(r.status) ? esc(RH.waitText(r)) + (r.createdById === u.userId ? ' (คุณเป็นผู้บันทึก)' : '') : 'ไม่มีการดำเนินการ'}</p>`}
            ${r.status === 'MGR_APPROVED' && RH.can('approve', r, u) && r.parts.some((x) => x.fromStock) ? '<p class="row-sub" style="margin:10px 0 0">อนุมัติขั้นสุดท้าย = ตัดสต็อกรายการ "เบิกจากคลัง" ทันที</p>' : ''}</div>
          ${money ? `<div class="card card-pad"><h2 style="margin-bottom:8px">ค่าใช้จ่าย <span class="muted" style="font-weight:400;font-size:13px">(เห็นเฉพาะหัวหน้างานขึ้นไป)</span></h2>
            <form id="rhCost" class="form rh-cost" style="padding:0">
              <div class="field"><label for="ccP">ค่าอะไหล่ (฿)</label><input id="ccP" type="number" min="0" step="0.01" inputmode="decimal" value="${c.partsCost || ''}"></div>
              <div class="field"><label for="ccL">ค่าแรง (฿)</label><input id="ccL" type="number" min="0" step="0.01" inputmode="decimal" value="${c.laborCost || ''}"></div>
              <div class="field"><label for="ccO">ค่าซ่อมภายนอก (฿)</label><input id="ccO" type="number" min="0" step="0.01" inputmode="decimal" value="${c.outsideCost || ''}"></div>
              <div class="field"><label for="ccV">ผู้รับจ้าง / ร้านค้า</label><input id="ccV" maxlength="150" value="${esc(c.vendor || '')}"></div>
              <div class="field full"><label for="ccN">หมายเหตุ</label><input id="ccN" maxlength="500" value="${esc(c.note || '')}"></div>
              <div class="field full rh-cost-foot"><b id="ccT">รวม ${RH.baht(RH.costTotal(c))} ฿</b>${c.updatedBy ? `<span class="row-sub">แก้ล่าสุด ${esc(c.updatedBy)} · ${fmt(c.updatedAt)}</span>` : ''}
                <button type="submit" class="btn sm primary">บันทึกค่าใช้จ่าย</button></div></form></div>` : ''}
          <div class="card"><div class="card-head"><h2>ประวัติการทำรายการ</h2></div>
            <ul class="timeline">${r.log.slice().reverse().map((l) => `<li><div class="tl-head"><b>${esc(l.action)}</b></div><div class="tl-meta">${esc(l.by)} · ${fmt(l.at)}</div>
              ${l.note ? `<div class="tl-comment">${esc(l.note)}</div>` : ''}</li>`).join('')}</ul></div>
        </div></div></div>`;
    fillThumbs(document.getElementById('rhB'), [r.photoBefore]);
    fillThumbs(document.getElementById('rhA'), [r.photoAfter]);
    view.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.act;
      if (k === 'edit') { location.hash = `#/repair/${r.id}/edit`; return; }
      actionModal(r, k);
    }));
    const cf = document.getElementById('rhCost');
    if (cf) {
      const $ = (i) => document.getElementById(i);
      const val = () => ({ partsCost: $('ccP').value, laborCost: $('ccL').value, outsideCost: $('ccO').value, vendor: $('ccV').value, note: $('ccN').value });
      cf.addEventListener('input', () => { $('ccT').textContent = 'รวม ' + RH.baht(RH.costTotal({ partsCost: +$('ccP').value || 0, laborCost: +$('ccL').value || 0, outsideCost: +$('ccO').value || 0 })) + ' ฿'; });
      cf.onsubmit = async (e) => {
        e.preventDefault();
        const b = cf.querySelector('[type=submit]'); b.disabled = true;
        try { await api.saveRepairCost(r.id, val()); toast('บันทึกค่าใช้จ่ายแล้ว'); MFN.app.route(); } catch (err) { toast(esc(err.message), 'err'); b.disabled = false; }
      };
    }
  }
  function actionModal(r, k) {
    const T = { approve: ['อนุมัติรายการนี้', 'หมายเหตุ (ไม่บังคับ)', 'primary', 'อนุมัติ'], return: ['ส่งกลับให้ช่างแก้ไข', 'สิ่งที่ต้องแก้ *', '', 'ส่งกลับ'],
      reject: ['ไม่อนุมัติ (ปิดรายการ)', 'เหตุผล *', 'danger', 'ไม่อนุมัติ'], cancel: ['ยกเลิกรายการ', 'เหตุผล (ไม่บังคับ)', 'danger', 'ยกเลิกรายการ'] }[k];
    const final = k === 'approve' && r.status === 'MGR_APPROVED';
    const m = modal(`<form class="card modal" role="dialog" aria-modal="true" aria-labelledby="amT" id="amF"><div class="card-pad">
      <h2 id="amT">${final ? 'อนุมัติขั้นสุดท้าย' : T[0]}</h2><p class="row-sub">${esc(r.number)} · ${esc(r.title)}</p>
      ${final ? `<div class="note-box">เมื่ออนุมัติ: ${r.parts.some((x) => x.fromStock) ? '<b>ตัดสต็อก</b> ' + r.parts.filter((x) => x.fromStock).map((x) => esc(x.partName) + ' ×' + RH.fmtQ(x.qty)).join(', ') + ' · ' : ''}
        ${r.parts.some((x) => x.nextMonths) ? 'สร้าง<b>กำหนดเปลี่ยนครั้งถัดไป</b> ' + r.parts.filter((x) => x.nextMonths).length + ' รายการ' : 'ไม่มีกำหนดเปลี่ยนครั้งถัดไป'}</div>` : ''}
      <div class="form" style="padding:0"><div class="field full"><label for="amN">${T[1]}</label><textarea id="amN" maxlength="500"></textarea></div></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button><button type="submit" class="btn ${T[2]}">${T[3]}</button></div></form>`);
    m.el.querySelector('#amF').onsubmit = async (e) => {
      e.preventDefault();
      const note = m.el.querySelector('#amN').value.trim();
      if ((k === 'return' || k === 'reject') && note.length < 3) { toast('กรุณาระบุเหตุผล', 'err'); return; }
      const b = m.el.querySelector('[type=submit]'); b.disabled = true;
      try {
        const s = await api.repairAction(r.id, k, note);
        m.close(); toast(s === 'APPROVED' ? 'อนุมัติขั้นสุดท้ายแล้ว — ตัดสต็อกและสร้างกำหนดเปลี่ยนครั้งถัดไปแล้ว' : RH.status[s] ? RH.status[s].th : 'บันทึกแล้ว');
        MFN.app.refreshBadges && MFN.app.refreshBadges();
        MFN.app.route();
      } catch (err) { toast(esc(err.message), 'err'); b.disabled = false; }
    };
  }

  // ---------- ฟอร์มบันทึก / แก้ไข ----------
  async function formPage(view, id, query) {
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const [r, items, scheds, reqs] = await Promise.all([id ? api.getRepair(id) : null, api.listStockItems().catch(() => []), api.listPartSchedules({ active: true }).catch(() => []),
      api.listRequests ? api.listRequests().catch(() => []) : []]);
    if (!live()) return;
    if (r && !RH.can('edit', r, user())) { view.innerHTML = '<div class="card empty">แก้ไขได้เฉพาะผู้บันทึก และเฉพาะรายการที่ถูกส่งกลับให้แก้</div>'; return; }
    const itemById = new Map(items.map((i) => [i.id, i]));
    const sch = !r && query.get('sch') ? scheds.find((s) => s.id === query.get('sch')) : null;
    const f = r ? { assetId: r.assetId, workDate: r.workDate, title: r.title, detail: r.detail, requestId: r.requestId || '', pmJobId: r.pmJobId || '' }
      : { assetId: query.get('a') || (sch && sch.assetId) || '', workDate: RH.today(), title: sch ? 'เปลี่ยน' + sch.partName + ' ตามรอบ' : '', detail: '', requestId: query.get('req') || '', pmJobId: query.get('pm') || '' };
    if (!r && f.requestId && !f.assetId) { const q = reqs.find((x) => x.id === f.requestId); if (q && q.assetId) f.assetId = q.assetId; }
    let lines = r ? r.parts.map((x) => Object.assign({}, x)) : sch ? [{ action: 'REPLACE', stockItemId: sch.stockItemId, partName: sch.partName, partModel: sch.partModel, unit: sch.unit,
      qty: sch.qty, fromStock: !!(sch.stockItemId && (itemById.get(sch.stockItemId) || {}).counted), nextMonths: sch.intervalMonths, note: '' }] : [blank()];
    function blank() { return { action: 'REPLACE', stockItemId: null, partName: '', partModel: '', unit: 'ชิ้น', qty: 1, fromStock: false, nextMonths: null, note: '' }; }
    const optA = (sel) => {
      const byZone = new Map();
      st.assets.forEach((a) => { const z = a.zone || '-'; if (!byZone.has(z)) byZone.set(z, []); byZone.get(z).push(a); });
      return '<option value="">— เลือกเครื่องจักร —</option>' + [...byZone].sort((a, b) => a[0].localeCompare(b[0], 'th')).map(([z, list]) => `<optgroup label="${esc(z)}">${list.sort((a, b) => a.name.localeCompare(b.name, 'th'))
        .map((a) => `<option value="${esc(a.id)}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)} · ${esc(a.code)} · ${esc(a.location)}</option>`).join('')}</optgroup>`).join('');
    };
    view.innerHTML = `<a class="back" href="${r ? '#/repair/' + esc(r.id) : '#/repair'}">← กลับ</a>
      <div class="page-head"><div><h1>${r ? 'แก้ไขแล้วส่งอนุมัติใหม่' : 'บันทึกการซ่อม / เปลี่ยนอะไหล่'}</h1>
        <p class="muted">${r ? `${esc(r.number)} · ส่งกลับเพราะ: <b>${esc(r.returnNote || '-')}</b>` : 'ส่งแล้วรอ หัวหน้างาน → ผู้จัดการแผนก → ผู้จัดการฝ่าย อนุมัติ · สต็อกตัดเมื่ออนุมัติครบ'}</p></div></div>
      <form id="rhF" class="rh-form" novalidate>
        <section class="card card-pad"><h2 class="qk-h">1. เครื่องจักรและงาน</h2>
          <div class="form" style="padding:0">
            <div class="field full"><label for="fA">เครื่องจักร <span class="req">*</span></label>
              <input type="search" id="fAq" class="rh-aq" placeholder="พิมพ์ค้นหาชื่อ / รหัส / ห้อง เพื่อกรองรายการ" autocomplete="off">
              <select id="fA" required>${optA(f.assetId)}</select></div>
            <div class="field"><label for="fD">วันที่ซ่อม / เปลี่ยน <span class="req">*</span></label><input type="date" id="fD" max="${RH.today()}" value="${esc(f.workDate)}" required>
              <div class="hint" id="fDh"></div></div>
            <div class="field"><label for="fR">อ้างอิงใบแจ้งซ่อม (ถ้ามี)</label><select id="fR"></select></div>
            <div class="field full"><label for="fT">หัวข้องาน <span class="req">*</span></label><input id="fT" maxlength="150" value="${esc(f.title)}" placeholder="เช่น เปลี่ยนแบริ่งมอเตอร์ขับสายพาน" required></div>
            <div class="field full"><label for="fX">รายละเอียด / สาเหตุ / วิธีแก้</label><textarea id="fX" maxlength="2000" placeholder="เช่น แบริ่งมีเสียงดัง ร้อน — เปลี่ยนใหม่ อัดจาระบี ทดสอบเดินเครื่อง 30 นาที ปกติ">${esc(f.detail)}</textarea></div>
          </div></section>
        <section class="card card-pad"><h2 class="qk-h">2. อะไหล่ที่เปลี่ยน / ซ่อม <span class="req">*</span></h2>
          <p class="row-sub" style="margin:0 0 8px">ค้นหาจาก<b>สต็อกคลังซ่อมบำรุง</b> (เห็นจำนวนคงเหลือ) หรือพิมพ์ชื่อเองถ้าซื้อภายนอก · ตั้ง<b>รอบเปลี่ยนครั้งถัดไป</b> ระบบลงตารางและเตือน Telegram ให้</p>
          <div id="fP"></div>
          <button type="button" class="btn sm" id="fAdd">+ เพิ่มอะไหล่อีกรายการ</button></section>
        <section class="card card-pad"><h2 class="qk-h">3. รูปภาพ <span class="req">*</span> <span class="muted" style="font-weight:400">(ก่อน 1 รูป + หลัง 1 รูป)</span></h2>
          <div class="rh-photos">
            <div><h3 class="photo-h">ก่อนเปลี่ยน / ซ่อม</h3><div class="dropzone" id="pbD" tabindex="0" role="button">📷 ถ่าย / เลือกรูป</div><input type="file" id="pbI" accept="image/*" hidden><div class="thumbs" id="pbT"></div></div>
            <div><h3 class="photo-h">หลังเปลี่ยน / ซ่อม</h3><div class="dropzone" id="paD" tabindex="0" role="button">📷 ถ่าย / เลือกรูป</div><input type="file" id="paI" accept="image/*" hidden><div class="thumbs" id="paT"></div></div>
          </div></section>
        <div class="qk-foot"><div class="row-sub">บันทึกโดย ${esc(user().name)} · ${esc(MFN.Status.roles[user().role])}${RH.startStatus(user().role) === 'APPROVED' ? ' — <b>ผู้จัดการฝ่ายบันทึกเอง = อนุมัติทันที</b>' : ''}</div>
          <button type="submit" class="btn primary qk-send" id="fS">${r ? 'ส่งอนุมัติใหม่' : 'บันทึกและส่งอนุมัติ'}</button></div>
      </form>`;
    const $ = (i) => document.getElementById(i);
    const pb = photoPicker({ drop: $('pbD'), input: $('pbI'), thumbs: $('pbT'), list: r && r.photoBefore ? [r.photoBefore] : [], max: 1, side: 1024 });
    const pa = photoPicker({ drop: $('paD'), input: $('paI'), thumbs: $('paT'), list: r && r.photoAfter ? [r.photoAfter] : [], max: 1, side: 1024 });
    // กรองรายการเครื่องจักรตามคำค้น
    $('fAq').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase(), cur = $('fA').value;
      const list = st.assets.filter((a) => !q || [a.name, a.code, a.location, a.zone].join(' ').toLowerCase().includes(q));
      $('fA').innerHTML = (q ? `<option value="">— พบ ${list.length} เครื่อง —</option>` : '<option value="">— เลือกเครื่องจักร —</option>') +
        list.slice(0, 200).map((a) => `<option value="${esc(a.id)}" ${a.id === cur ? 'selected' : ''}>${esc(a.name)} · ${esc(a.code)} · ${esc(a.location)}</option>`).join('');
      if (q && list.length === 1) { $('fA').value = list[0].id; drawReq(); }
    });
    // ใบแจ้งซ่อมของเครื่องที่เลือก (180 วันล่าสุด)
    const drawReq = () => {
      const aId = $('fA').value, since = RH.addDays(RH.today(), -180);
      const list = reqs.filter((q) => q.assetId === aId && (q.createdAt || '').slice(0, 10) >= since || q.id === f.requestId);
      $('fR').innerHTML = '<option value="">— ไม่อ้างอิง —</option>' + list.map((q) => `<option value="${esc(q.id)}" ${q.id === ($('fR').value || f.requestId) ? 'selected' : ''}>${esc(q.number)} · ${esc(String(q.title).slice(0, 60))}</option>`).join('');
    };
    $('fA').addEventListener('change', drawReq);
    drawReq();
    const drawDateHint = () => { const v = $('fD').value; $('fDh').textContent = v && v < RH.addDays(RH.today(), -3) ? 'บันทึกย้อนหลัง — ถ้าเบิกอะไหล่ไปแล้วในระบบสต็อก ให้ "ไม่ติ๊ก" เบิกจากคลัง' : ''; };
    $('fD').addEventListener('change', () => { drawDateHint(); drawParts(); });
    drawDateHint();

    // ---------- แถวอะไหล่ ----------
    const ivOpts = (v) => `<option value="">ไม่กำหนด</option>${RH.INTERVALS.map(([m, n]) => `<option value="${m}" ${Number(v) === m ? 'selected' : ''}>${n}</option>`).join('')}
      <option value="custom" ${v && !RH.INTERVALS.some(([m]) => m === Number(v)) ? 'selected' : ''}>กำหนดเอง (เดือน)…</option>`;
    function drawParts() {
      const wd = $('fD').value || RH.today();
      $('fP').innerHTML = lines.map((x, i) => {
        const it = x.stockItemId ? itemById.get(x.stockItemId) : null, ss = RH.stockState(it, x.qty);
        const custom = x.nextMonths && !RH.INTERVALS.some(([m]) => m === Number(x.nextMonths));
        return `<div class="rh-line" data-i="${i}">
          <div class="rh-line-head"><b>รายการที่ ${i + 1}</b>
            <div class="seg rh-act">${Object.entries(RH.actions).map(([k, n]) => `<button type="button" data-act="${k}" aria-pressed="${x.action === k}">${k === 'REPLACE' ? '🔁' : '🔧'} ${n}</button>`).join('')}</div>
            ${lines.length > 1 ? `<button type="button" class="btn sm danger" data-rm="${i}" aria-label="ลบรายการที่ ${i + 1}">ลบ</button>` : ''}</div>
          ${it ? `<div class="rh-picked"><div><b>${esc(it.name)}</b><div class="row-sub mono">${esc(it.code)}${it.model ? ' · ' + esc(it.model) : ''}${it.location ? ' · ' + esc(it.location) : ''}</div></div>
              ${badge(ss, true)}<button type="button" class="btn sm" data-unpick="${i}">เปลี่ยน</button></div>`
            : `<div class="rh-src"><input type="search" class="rh-sq" data-sq="${i}" placeholder="🔍 ค้นหาในสต็อก: รหัส / ชื่อ / รุ่น" autocomplete="off"><div class="rh-sr" data-sr="${i}"></div>
              <div class="rh-own"><input data-k="partName" value="${esc(x.partName)}" maxlength="200" placeholder="หรือพิมพ์ชื่ออะไหล่ (นอกสต็อก / ซื้อภายนอก)">
                <input data-k="partModel" value="${esc(x.partModel)}" maxlength="200" placeholder="รุ่น / สเปก (ถ้ามี)"></div></div>`}
          <div class="rh-line-grid">
            <label><span>จำนวน</span><input type="number" data-k="qty" min="0.01" step="any" inputmode="decimal" value="${x.qty}"></label>
            <label><span>หน่วย</span><input data-k="unit" maxlength="20" value="${esc(it ? it.unit : x.unit)}" ${it ? 'disabled' : ''}></label>
            <label><span>รอบเปลี่ยนครั้งถัดไป</span><select data-k="iv">${ivOpts(x.nextMonths)}</select></label>
            ${custom || x.ivCustom ? `<label><span>จำนวนเดือน</span><input type="number" data-k="months" min="1" max="240" value="${x.nextMonths || ''}"></label>` : ''}
          </div>
          ${x.nextMonths ? `<div class="rh-next">📅 ครบกำหนดเปลี่ยนครั้งถัดไป <b>${d2(RH.addMonths(wd, x.nextMonths))}</b> — ลงตารางเมื่ออนุมัติครบ</div>` : ''}
          ${it ? `<label class="check rh-fs"><input type="checkbox" data-k="fromStock" ${x.fromStock ? 'checked' : ''} ${!it.counted ? 'disabled' : ''}> เบิกจากคลังซ่อมบำรุง (ตัดสต็อก ${RH.fmtQ(x.qty)} ${esc(it.unit)} เมื่ออนุมัติครบ)
              ${!it.counted ? '<span class="row-sub">— ยังไม่ได้ตรวจนับ เบิกไม่ได้</span>' : ''}</label>
            ${x.fromStock && ss.k !== 'ok' ? `<div class="rh-warn">⚠ ${esc(ss.th)} — แก้จำนวน หรือยกเลิกติ๊ก "เบิกจากคลัง"</div>` : ''}` : ''}
          <input class="rh-note" data-k="note" maxlength="300" value="${esc(x.note)}" placeholder="หมายเหตุ (ไม่บังคับ) เช่น ตำแหน่งที่ติดตั้ง ฝั่งซ้าย">
        </div>`;
      }).join('');
    }
    function searchStock(i, q) {
      const box = $('fP').querySelector(`[data-sr="${i}"]`);
      q = q.trim().toLowerCase();
      if (q.length < 2) { box.innerHTML = ''; return; }
      const hits = items.filter((it) => it.active !== false && [it.code, it.name, it.model, it.brand].join(' ').toLowerCase().includes(q)).slice(0, 8);
      box.innerHTML = hits.length ? hits.map((it) => { const ss = RH.stockState(it, 1);
        return `<button type="button" class="rh-hit" data-pick="${esc(it.id)}" data-li="${i}"><span><b>${esc(it.name)}</b><small class="mono">${esc(it.code)}${it.model ? ' · ' + esc(it.model) : ''}</small></span>${badge(ss, true)}</button>`; }).join('')
        : '<div class="row-sub">ไม่พบในสต็อก — พิมพ์ชื่ออะไหล่เองในช่องด้านล่าง</div>';
    }
    const P = $('fP');
    P.addEventListener('input', (e) => {
      const row = e.target.closest('[data-i]'); if (!row) return;
      const i = Number(row.dataset.i), x = lines[i], k = e.target.dataset.k;
      if (e.target.dataset.sq != null) return searchStock(i, e.target.value);
      if (k === 'qty') { x.qty = e.target.value; const it = itemById.get(x.stockItemId); if (it && x.fromStock) { const ss = RH.stockState(it, x.qty); const w = row.querySelector('.rh-warn'); if ((ss.k !== 'ok') !== !!w) drawParts(); } }
      else if (k === 'months') { const v = Number(e.target.value); x.nextMonths = v >= 1 && v <= 240 ? v : null; const n = row.querySelector('.rh-next'); if (n && x.nextMonths) n.querySelector('b').textContent = d2(RH.addMonths($('fD').value || RH.today(), x.nextMonths)); }
      else if (k && k !== 'iv' && k !== 'fromStock') x[k] = e.target.value;
    });
    P.addEventListener('change', (e) => {
      const row = e.target.closest('[data-i]'); if (!row) return;
      const i = Number(row.dataset.i), x = lines[i], k = e.target.dataset.k;
      if (k === 'iv') { x.ivCustom = e.target.value === 'custom'; x.nextMonths = x.ivCustom ? x.nextMonths || null : e.target.value ? Number(e.target.value) : null; drawParts(); if (x.ivCustom) { const m = P.querySelector(`[data-i="${i}"] [data-k="months"]`); if (m) m.focus(); } }
      if (k === 'fromStock') { x.fromStock = e.target.checked; drawParts(); }
      if (k === 'months') drawParts();
    });
    P.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]'), rm = e.target.closest('[data-rm]'), pk = e.target.closest('[data-pick]'), up = e.target.closest('[data-unpick]');
      if (a) { const i = Number(a.closest('[data-i]').dataset.i); lines[i].action = a.dataset.act; drawParts(); }
      if (rm) { lines.splice(Number(rm.dataset.rm), 1); drawParts(); }
      if (pk) { const x = lines[Number(pk.dataset.li)], it = itemById.get(pk.dataset.pick); Object.assign(x, { stockItemId: it.id, partName: it.name, unit: it.unit, fromStock: !!it.counted && Number(it.qty) >= Number(x.qty || 1) }); drawParts(); }
      if (up) { Object.assign(lines[Number(up.dataset.unpick)], { stockItemId: null, partName: '', fromStock: false }); drawParts(); }
    });
    $('fAdd').onclick = () => { if (lines.length >= RH.MAX_PARTS) return toast(`ใส่ได้ไม่เกิน ${RH.MAX_PARTS} รายการ`, 'err'); lines.push(blank()); drawParts(); const s = P.querySelector(`[data-sq="${lines.length - 1}"]`); if (s) s.focus(); };
    drawParts();

    $('rhF').onsubmit = async (e) => {
      e.preventDefault();
      const d = { id: r ? r.id : null, assetId: $('fA').value, workDate: $('fD').value, title: $('fT').value.trim(), detail: $('fX').value.trim(), requestId: $('fR').value || null,
        pmJobId: f.pmJobId || null, photoBefore: pb.list()[0] || null, photoAfter: pa.list()[0] || null, parts: lines };
      const bad = (!d.assetId && ['กรุณาเลือกเครื่องจักร', $('fA')]) || (!d.workDate && ['กรุณาระบุวันที่', $('fD')]) || (d.title.length < 3 && ['กรุณาระบุหัวข้องาน', $('fT')])
        || (lines.findIndex((x) => !x.stockItemId && String(x.partName || '').trim().length < 2) >= 0 && ['กรุณาเลือกอะไหล่จากสต็อก หรือพิมพ์ชื่ออะไหล่ให้ครบทุกรายการ', P])
        || (lines.some((x) => !(Number(x.qty) > 0)) && ['จำนวนอะไหล่ต้องมากกว่า 0', P])
        || (lines.some((x) => x.ivCustom && !x.nextMonths) && ['ใส่จำนวนเดือนของรอบเปลี่ยน (1–240) หรือเลือก "ไม่กำหนด"', P])
        || ((pb.busy() || pa.busy()) && ['กำลังอัปโหลดรูป — รอสักครู่', $('pbD')])
        || ((!d.photoBefore || !d.photoAfter) && ['ต้องแนบรูปก่อน 1 รูป และหลัง 1 รูป', $('pbD')]);
      if (bad) { bad[1].scrollIntoView({ block: 'center' }); toast(bad[0], 'err'); return; }
      const b = $('fS'); b.disabled = true; b.textContent = 'กำลังบันทึก…';
      try {
        const newId = await api.saveRepair(d);
        toast(RH.startStatus(user().role) === 'APPROVED' ? 'บันทึกและอนุมัติแล้ว — ตัดสต็อกและลงกำหนดเปลี่ยนแล้ว' : 'บันทึกแล้ว — ส่งให้' + RH.waitText({ status: RH.startStatus(user().role) }).replace(/^รอ/, ''));
        MFN.app.refreshBadges && MFN.app.refreshBadges();
        location.hash = '#/repair/' + newId;
      } catch (err) { toast(esc(err.message), 'err'); b.disabled = false; b.textContent = r ? 'ส่งอนุมัติใหม่' : 'บันทึกและส่งอนุมัติ'; }
    };
  }

  // ---------- Excel ----------
  async function exportAll(data) {
    const recById = new Map(data.recs.map((r) => [r.id, r]));
    const money = lead();
    const D = (s) => (s ? RH.parse(String(s).slice(0, 10)) : '');
    const recRows = data.recs.map((r) => { const a = assetOf(r.assetId); return Object.assign({ 'เลขที่': r.number, 'วันที่ซ่อม': D(r.workDate), 'รหัสเครื่อง': a.code, 'เครื่องจักร': a.name,
      'ตำแหน่ง': a.location, 'โซน': a.zone, 'หัวข้อ': r.title, 'รายละเอียด': r.detail, 'จำนวนอะไหล่': r.parts.length, 'สถานะ': RH.status[r.status].th, 'ผู้บันทึก': r.createdByName,
      'อนุมัติครบเมื่อ': r.approvedAt ? D(r.approvedAt) : '' }, money ? { 'ค่าอะไหล่': r.cost ? r.cost.partsCost : '', 'ค่าแรง': r.cost ? r.cost.laborCost : '', 'ค่าซ่อมภายนอก': r.cost ? r.cost.outsideCost : '',
      'รวม (฿)': r.cost ? RH.costTotal(r.cost) : '', 'ผู้รับจ้าง': r.cost ? r.cost.vendor : '' } : {}); });
    const partRows = data.recs.flatMap((r) => r.parts.map((x) => ({ 'เลขที่': r.number, 'วันที่ซ่อม': D(r.workDate), 'เครื่องจักร': assetName(r.assetId), 'ประเภท': RH.actions[x.action],
      'อะไหล่': x.partName, 'รหัส / รุ่น': x.partModel, 'จำนวน': x.qty, 'หน่วย': x.unit, 'เบิกจากคลัง': x.fromStock ? 'ใช่' : '', 'รอบเปลี่ยนถัดไป': x.nextMonths ? RH.intervalLabel(x.nextMonths) : '',
      'ครบกำหนดถัดไป': x.nextMonths ? D(RH.addMonths(r.workDate, x.nextMonths)) : '', 'สถานะรายการ': RH.status[r.status].th, 'หมายเหตุ': x.note })));
    const t = RH.today();
    const schRows = data.scheds.map((s) => { const it = data.itemById.get(s.stockItemId), a = assetOf(s.assetId), ss = RH.stockState(it, s.qty);
      return { 'ครบกำหนด': D(s.dueDate), 'สถานะ': RH.DUE[RH.dueState(s, t)].th, 'รหัสเครื่อง': a.code, 'เครื่องจักร': a.name, 'อะไหล่': s.partName, 'จำนวน': s.qty, 'หน่วย': s.unit,
        'รอบ': RH.intervalLabel(s.intervalMonths), 'เปลี่ยนล่าสุด': D(s.lastDate), 'สต็อกคงเหลือ': it ? it.qty : '', 'สต็อก': s.status === 'ACTIVE' ? ss.th : '',
        'จากรายการ': (recById.get(s.sourceRecordId) || {}).number || '', 'หมายเหตุ': s.note }; });
    try {
      await MFN.STOCK.exportXlsx(`ประวัติการซ่อม ${t}.xlsx`, [
        { name: 'ประวัติการซ่อม', rows: recRows, widths: [14, 11, 11, 26, 18, 14, 32, 40, 10, 20, 18, 12, 10, 10, 10, 10, 18] },
        { name: 'อะไหล่ที่เปลี่ยน-ซ่อม', rows: partRows, widths: [14, 11, 26, 10, 30, 22, 8, 8, 10, 12, 12, 18, 24] },
        { name: 'กำหนดเปลี่ยนอะไหล่', rows: schRows, widths: [11, 14, 11, 26, 30, 8, 8, 10, 11, 10, 22, 14, 30] }]);
    } catch (e) { toast('ส่งออก Excel ไม่สำเร็จ: ' + esc(e.message), 'err'); }
  }
})();

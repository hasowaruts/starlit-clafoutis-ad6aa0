// หน้าระบบโอที (Overtime): ปฏิทินลงโอที, รายการ/อนุมัติ, Dashboard, หน้ารายละเอียด และฟอร์มต่างๆ
(function () {
  const OT = MFN.OT;
  const P = MFN.PM;
  const st = MFN.state;
  const api = MFN.api;
  const C = MFN.charts;
  const { esc, fmt, toast, modal } = MFN.ui;
  const user = () => st.user;
  const role = () => st.user.role;
  const isLead = () => OT.roles.lead.includes(role());
  const isEmp = () => OT.roles.employee.includes(role());
  const isPreview = () => role() === 'admin'; // ผู้จัดการฝ่าย: ดูตัวอย่างฟอร์มได้ แต่ส่งขอโอทีไม่ได้
  // ขั้นตอนการขอโอที (เปิดค้างไว้สำหรับผู้จัดการฝ่าย / พับไว้สำหรับคนอื่น)
  function guideHtml() {
    const steps = [
      ['1', 'ลงโอที', 'พนักงาน', 'กดวันในปฏิทิน หรือปุ่ม "+ ลงโอที" → เลือกเวลา หมวดงาน ใส่รายละเอียด → ส่ง'],
      ['2', 'อนุมัติขั้นที่ 1', 'หัวหน้างานซ่อมบำรุง', 'อนุมัติ หรือไม่อนุมัติ (ใส่เหตุผล)'],
      ['3', 'อนุมัติขั้นที่ 2', 'ผู้จัดการแผนก', 'อนุมัติ หรือไม่อนุมัติ'],
      ['4', 'อนุมัติขั้นที่ 3', 'ผู้จัดการฝ่าย', 'อนุมัติ หรือไม่อนุมัติ'],
      ['5', 'ยืนยันการมาทำ', 'หัวหน้างาน', '"มาทำจริง" (แก้เวลาจริงได้) หรือ "ไม่มาทำ" ภายใน 3 วัน · ผู้ใช้ admin กด "Approve ทั้งวัน" ยืนยันทุกคนในวันนั้นพร้อมกันได้']
    ];
    const me = (n) => isPreview() && n === '4';
    return `<details class="card ot-guide" ${isPreview() ? 'open' : ''}><summary><b>ขั้นตอนการขอโอที</b>
        <span class="muted">${isPreview() ? ` — คุณ (${esc(roleName(role()))}) ดูตัวอย่างฟอร์มได้ แต่ส่งขอโอทีไม่ได้` : ' — กดเพื่อดู'}</span></summary>
      <ol class="ot-steps">${steps.map(([n, t, who, d]) => `<li class="${me(n) ? 'me' : ''}"><span class="ot-step-n">${n}</span>
        <div><div class="row-title">${esc(t)}</div><div class="ot-step-who">${esc(who)}${me(n) ? ' (คุณ)' : ''}</div><div class="row-sub">${esc(d)}</div></div></li>`).join('')}</ol>
      <div class="row-sub ot-guide-foot">หัวหน้างานลงเอง → ข้ามขั้นที่ 1 · ผู้จัดการแผนกลงเอง → ข้ามขั้นที่ 1–2 · อนุมัติของตัวเองไม่ได้<br>
        <b>ยกเลิก / แก้ไข:</b> ทำเองได้ก่อนหัวหน้างานอนุมัติ และก่อน ${OT.CUTOFF} น. ของวันทำโอที · อนุมัติแล้ว → แจ้งหัวหน้างานให้กดยกเลิกให้ (ก่อน ${OT.CUTOFF} น. เช่นกัน)
        ${isPreview() ? '<button type="button" class="btn sm" id="otGuidePreview">👁 ลองเปิดฟอร์มลงโอที (ดูตัวอย่าง)</button>' : ''}</div>
    </details>`;
  }

  const TABS = [['calendar', 'ปฏิทิน'], ['list', 'รายการ / อนุมัติ'], ['dash', 'Dashboard']];
  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const DOW = ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'];
  const DOW_FULL = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  const d2 = (s) => { const d = P.parse(s); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getFullYear() + 543).slice(2)}`; };
  const dLong = (s) => { const d = P.parse(s); return `${DOW_FULL[d.getDay()]} ${d.getDate()} ${MONTHS_FULL[d.getMonth()]} ${d.getFullYear() + 543}`; };
  // เวลาสุดท้ายที่ยกเลิก/แก้ไขได้ เช่น "15:00 น. 21 ต.ค. 69"
  const cutTxt = (o) => { const c = OT.cutoffAt(o); return `${String(c.getHours()).padStart(2, '0')}:${String(c.getMinutes()).padStart(2, '0')} น. ${d2(o.otDate)}`; };
  const badge = (s) => `<span class="badge tone-${OT.status[s].tone}">${esc(OT.status[s].th)}</span>`;
  const roleName = (r) => (MFN.Status.roles[r] || r);
  const HOURS = { val: (v) => OT.fmtH(v) + ' ชม.', short: (v) => OT.fmtH(v), what: 'ชั่วโมง' };
  const minDate = () => P.addDays(OT.today(), -7);
  const maxDate = () => P.addDays(OT.today(), 60);
  // งานที่ "รอฉัน": ขั้นอนุมัติของฉัน หรือรอยืนยันการมาทำ (ไม่รวมของตัวเอง)
  const forMe = (o) => OT.can('approve', o, user()) || OT.can('confirm', o, user());

  // ลำดับรายการสำหรับปุ่ม ‹ ก่อนหน้า / ถัดไป › ในหน้ารายละเอียด (จำจากหน้ารายการ/ปฏิทินที่เปิดมา)
  const NAV_KEY = 'mfn.otnav';
  let navSeq = null; // { label, items: [{ id, n: ชื่อพนักงาน, d: วันที่ }] }
  const navItem = (o) => ({ id: o.id, n: o.employeeName, d: o.otDate });
  function setNav(label, list) {
    navSeq = { label, items: list.map(navItem) };
    try { sessionStorage.setItem(NAV_KEY, JSON.stringify(navSeq)); } catch (e) { /* ใช้ในหน่วยความจำต่อได้ */ }
  }
  function getNav() {
    if (!navSeq) { try { navSeq = JSON.parse(sessionStorage.getItem(NAV_KEY) || 'null'); } catch (e) { navSeq = null; } }
    return navSeq;
  }
  function navBar(seq, id, where) {
    const i = seq.items.findIndex((x) => x.id === id);
    if (i < 0 || seq.items.length < 2) return '';
    const btn = (x, dir) => x
      ? `<a class="btn pm-nav-btn ${dir}" href="#/ot/${esc(x.id)}" data-otnav><span class="pm-nav-arrow" aria-hidden="true">${dir === 'prev' ? '‹' : '›'}</span>
          <span class="pm-nav-txt"><small>${dir === 'prev' ? 'ก่อนหน้า' : 'ถัดไป'} · ${esc(d2(x.d))}</small><b>${esc(x.n || '')}</b></span></a>`
      : `<span class="btn pm-nav-btn ${dir}" aria-disabled="true"><span class="pm-nav-arrow" aria-hidden="true">${dir === 'prev' ? '‹' : '›'}</span>
          <span class="pm-nav-txt"><small>${dir === 'prev' ? 'ก่อนหน้า' : 'ถัดไป'}</small><b>${dir === 'prev' ? 'รายการแรก' : 'รายการสุดท้าย'}</b></span></span>`;
    return `<nav class="pm-nav pm-nav-${where}" aria-label="เลื่อนไปโอทีก่อนหน้า / ถัดไป">${btn(seq.items[i - 1], 'prev')}
      <div class="pm-nav-pos"><b>${i + 1} / ${seq.items.length}</b><span>${esc(seq.label)}</span></div>${btn(seq.items[i + 1], 'next')}</nav>`;
  }
  const nextOf = (seq, id) => { if (!seq) return null; const i = seq.items.findIndex((x) => x.id === id); return i >= 0 ? seq.items[i + 1] || null : null; };

  MFN.views.ot = async function (view, parts, query) {
    if (parts[1]) return detailPage(view, parts[1]);
    const tab = TABS.some((t) => t[0] === query.get('tab')) ? query.get('tab') : 'calendar';
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const list = await api.listOt();
    if (!live()) return;
    const mine = list.filter(forMe);
    view.innerHTML = `
      <div class="page-head"><div><h1>โอที (Overtime)</h1>
        <p class="muted">ลงโอทีล่วงหน้า → อนุมัติ 3 ขั้น (หัวหน้างาน → ผู้จัดการแผนก → ผู้จัดการฝ่าย) → หัวหน้างานยืนยันการมาทำ</p></div>
        ${isEmp() ? '<button type="button" class="btn primary" id="otNew">+ ลงโอที</button>'
          : isPreview() ? '<button type="button" class="btn" id="otNew">👁 ดูตัวอย่างฟอร์มลงโอที</button>' : ''}</div>
      ${guideHtml()}
      ${mine.length ? `<a class="card ot-alert" href="#/ot?tab=list&f=action"><b>${mine.length}</b> รายการรอคุณดำเนินการ
        <span class="muted">(${mine.filter((o) => OT.can('approve', o, user())).length} รออนุมัติ · ${mine.filter((o) => OT.can('confirm', o, user())).length} รอยืนยันการมาทำ)</span> →</a>` : ''}
      <div class="pm-tabs seg" role="tablist" aria-label="มุมมองโอที">${TABS.map(([k, t]) =>
        `<button type="button" role="tab" data-tab="${k}" aria-pressed="${k === tab}" aria-selected="${k === tab}">${t}</button>`).join('')}</div>
      <div id="otBox"></div>`;
    view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { location.hash = '#/ot?tab=' + b.dataset.tab; }));
    const nb = document.getElementById('otNew');
    if (nb) nb.onclick = () => openForm(null, view);
    const gp = document.getElementById('otGuidePreview');
    if (gp) gp.onclick = () => openForm(null, view);
    const box = document.getElementById('otBox');
    if (tab === 'list') tabList(box, list, query, view);
    else if (tab === 'dash') tabDash(box, list, query);
    else tabCalendar(box, list, query, view);
  };

  // ---------- แท็บ: ปฏิทิน (กดวันที่เพื่อลงโอที) ----------
  function tabCalendar(box, list, query, view) {
    const ym = /^\d{4}-\d{2}$/.test(query.get('m') || '') ? query.get('m') : OT.today().slice(0, 7);
    const [y, mo] = ym.split('-').map(Number);
    const first = `${ym}-01`, last = P.ymd(new Date(y, mo, 0));
    const prev = P.ymd(new Date(y, mo - 2, 1)).slice(0, 7), next = P.ymd(new Date(y, mo, 1)).slice(0, 7);
    const shown = list.filter((o) => o.otDate >= first && o.otDate <= last && o.status !== 'CANCELLED');
    const lo = minDate(), hi = maxDate();
    const canAdd = (ds) => (isEmp() || isPreview()) && ds >= lo && ds <= hi;
    const chip = (o) => `<a class="cal-chip ot-chip tone-${OT.status[o.status].tone}" href="#/ot/${esc(o.id)}" title="${esc(`${o.employeeName} · ${OT.timeRange(o.startTime, o.endTime)} · ${OT.status[o.status].th}`)}">${esc(isLead() ? o.employeeName.replace(/^(ช่าง|วิศวกร|หัวหน้า|ผู้จัดการ)\s*/, '') : OT.timeRange(o.startTime, o.endTime))} · ${OT.fmtH(OT.countedHours(o))}</a>`;
    const dayHours = (items) => items.filter((o) => !['REJECTED', 'NO_SHOW'].includes(o.status)).reduce((a, o) => a + OT.countedHours(o), 0);
    let cells = '';
    const startPad = (P.parse(first).getDay() + 6) % 7;
    for (let i = 0; i < startPad; i++) cells += '<div class="cal-day out"></div>';
    for (let d = 1; d <= Number(last.slice(8)); d++) {
      const ds = `${ym}-${String(d).padStart(2, '0')}`;
      const items = shown.filter((o) => o.otDate === ds).sort((a, b) => a.startTime.localeCompare(b.startTime));
      const hrs = dayHours(items);
      const sun = P.parse(ds).getDay() === 0;
      cells += `<div class="cal-day ${ds === OT.today() ? 'today' : ''} ${canAdd(ds) ? 'ot-add' : ''} ${sun ? 'sun' : ''}" data-day="${ds}" ${canAdd(ds) ? `tabindex="0" role="button" aria-label="ลงโอทีวันที่ ${esc(dLong(ds))}"` : ''}>
        <div class="cal-n"><span>${d}</span>${hrs ? `<span class="cal-pct now">${OT.fmtH(hrs)} ชม.</span>` : canAdd(ds) ? '<span class="ot-plus" aria-hidden="true">+</span>' : ''}</div>
        ${items.map(chip).join('')}
        ${items.length ? `<div class="ot-dots" aria-hidden="true">${items.slice(0, 3).map((o) => `<i class="tone-${OT.status[o.status].tone}"></i>`).join('')}${items.length > 3 ? `<b>+${items.length - 3}</b>` : ''}</div>` : ''}</div>`;
    }
    const days = [...new Set(shown.map((o) => o.otDate))].sort();
    setNav(`โอที ${MONTHS_FULL[mo - 1]} ${y + 543}`, shown.slice().sort((a, b) => a.otDate.localeCompare(b.otDate) || a.startTime.localeCompare(b.startTime)));
    box.innerHTML = `<div class="card">
      <div class="card-head wrap"><div class="cal-nav">
        <a class="btn sm" href="#/ot?tab=calendar&m=${prev}" aria-label="เดือนก่อน">‹</a>
        <h2>${MONTHS_FULL[mo - 1]} ${y + 543}</h2>
        <a class="btn sm" href="#/ot?tab=calendar&m=${next}" aria-label="เดือนถัดไป">›</a></div>
        <span class="muted" style="font-size:13px">${isEmp() ? 'กดที่วันในปฏิทินเพื่อลงโอที · ' : isPreview() ? 'กดที่วันเพื่อดูตัวอย่างฟอร์ม (ส่งไม่ได้) · ' : ''}${isLead() ? 'แสดงโอทีของทุกคน' : 'แสดงโอทีของคุณ'}</span>
        <a class="btn sm" href="#/ot?tab=calendar">เดือนนี้</a></div>
      <div class="card-pad">
        <div class="cal-grid ot-cal">${DOW.map((x) => `<div class="cal-dow">${x}</div>`).join('')}${cells}</div>
        <div class="cal-agenda ot-agenda">${isEmp() ? '<button type="button" class="btn primary" style="width:100%;margin-bottom:10px" data-add-today>+ ลงโอที</button>'
          : isPreview() ? '<button type="button" class="btn" style="width:100%;margin-bottom:10px" data-add-today>👁 ดูตัวอย่างฟอร์มลงโอที</button>' : ''}
          ${days.length ? days.map((ds) => `<div class="ag-day" data-agday="${ds}"><div class="ag-date ${ds === OT.today() ? 'today' : ''}"><span>${d2(ds)}</span>
              ${bulkBtn(list, ds)}
              ${canAdd(ds) ? `<button type="button" class="btn sm" data-add-day="${ds}">${isEmp() ? '+ ลงวันนี้' : '👁 ดูตัวอย่าง'}</button>` : ''}</div>
            ${shown.filter((o) => o.otDate === ds).map((o) => `<a class="ag-item" href="#/ot/${esc(o.id)}"><span class="badge tone-${OT.status[o.status].tone}">${esc(OT.status[o.status].short)}</span>
              <span><b>${esc(o.employeeName)}</b><span class="row-sub"> · ${esc(OT.timeRange(o.startTime, o.endTime))} · ${OT.fmtH(OT.countedHours(o))} ชม.</span></span></a>`).join('')}</div>`).join('')
          : '<div class="empty">ยังไม่มีโอทีในเดือนนี้</div>'}</div>
        <ul class="pm-legend">${['SUBMITTED', 'SUP_APPROVED', 'MGR_APPROVED', 'APPROVED', 'WORKED', 'NO_SHOW', 'REJECTED'].map((k) =>
          `<li><span class="badge tone-${OT.status[k].tone}">${esc(OT.status[k].short)}</span></li>`).join('')}</ul>
      </div></div>`;
    const open = (ds) => openForm(ds, view);
    box.querySelectorAll('.cal-day.ot-add').forEach((c) => {
      c.addEventListener('click', (e) => { if (!e.target.closest('a')) open(c.dataset.day); });
      c.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === c) { e.preventDefault(); open(c.dataset.day); } });
    });
    // วันที่มีรายการ: บนมือถือ (ปฏิทินย่อ ไม่มีชิป) หรือผู้ที่ลงโอทีไม่ได้ → กดแล้วเลื่อนไปดูรายการของวันนั้นด้านล่าง
    const mobile = () => matchMedia('(max-width: 680px)').matches;
    box.querySelectorAll('.cal-day[data-day]').forEach((c) => {
      const ag = box.querySelector(`[data-agday="${c.dataset.day}"]`);
      if (!ag) return;
      c.classList.add('ot-has');
      c.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        if (c.classList.contains('ot-add') && !mobile()) return; // คอมพิวเตอร์: กดพื้นที่ว่างในวัน = ลงโอที
        e.stopImmediatePropagation();
        ag.scrollIntoView({ behavior: 'smooth', block: 'center' });
        ag.classList.remove('ot-flash'); void ag.offsetWidth; ag.classList.add('ot-flash');
      }, true);
    });
    box.querySelectorAll('[data-add-day]').forEach((b) => b.addEventListener('click', () => open(b.dataset.addDay)));
    bindBulk(box, list);
    const at = box.querySelector('[data-add-today]');
    if (at) at.onclick = () => open(OT.today());
  }

  // ---------- Approve รวดเดียวทั้งวัน: ยืนยัน "มาทำจริง" ทุกคนในวันนั้น (ผู้ใช้ admin เท่านั้น) ----------
  function bulkBtn(list, ds) {
    if (!OT.canConfirmDay(user())) return '';
    const n = OT.dayConfirmable(list, ds, user()).length;
    return n ? `<button type="button" class="btn sm primary ot-bulk-btn" data-bulk-day="${ds}" title="ยืนยันมาทำจริงทุกคนในวันที่ ${esc(d2(ds))}">✓ Approve ทั้งวัน (${n})</button>` : '';
  }
  function bindBulk(box, list) {
    box.querySelectorAll('[data-bulk-day]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); bulkDayModal(b.dataset.bulkDay, list); }));
  }
  function bulkDayModal(ds, list) {
    const items = OT.dayConfirmable(list, ds, user()).sort((a, b) => a.startTime.localeCompare(b.startTime) || a.employeeName.localeCompare(b.employeeName, 'th'));
    if (!items.length) { toast('วันนี้ไม่มีโอทีที่รอยืนยันการมาทำ', 'err'); return; }
    // รายการของวันเดียวกันที่ยังยืนยันไม่ได้ (บอกให้รู้ว่าไม่รวม)
    const notYet = list.filter((o) => o.otDate === ds && (OT.PENDING.includes(o.status) || (o.status === 'APPROVED' && !OT.started(o))));
    const total = items.reduce((s, o) => s + Number(o.planHours || 0), 0);
    const m = modal(`<form class="card modal modal-wide" id="obf" role="dialog" aria-modal="true" aria-labelledby="obt" novalidate><div class="card-pad form">
      <h2 id="obt" class="full-row" style="margin:0">✓ Approve รวดเดียว — ${esc(dLong(ds))}</h2>
      <div class="full-row ot-rule-note">ยืนยัน <b>"มาทำจริง"</b> ให้ทุกคนด้านล่างพร้อมกัน โดยใช้<b>เวลาตามที่ลงไว้</b> · ถ้าใครทำเวลาไม่ตรง หรือไม่ได้มาทำ ให้กดเข้าไปบันทึกทีละรายการแทน (ไม่ต้องรวมในครั้งนี้)</div>
      <div class="full-row" style="overflow-x:auto"><table class="ot-table ot-bulk-table"><thead><tr><th>พนักงาน</th><th>เวลา</th><th class="n">ชม.</th><th class="hide-sm">งาน</th></tr></thead>
        <tbody>${items.map((o) => `<tr><td><b>${esc(o.employeeName)}</b><div class="row-sub mono">${esc(o.number)}</div></td><td>${esc(OT.timeRange(o.startTime, o.endTime))}</td>
          <td class="n">${OT.fmtH(o.planHours)}</td><td class="hide-sm"><div class="row-sub ot-cat">${esc(OT.catLabel(o))}</div><div class="ot-detail">${esc(o.detail)}</div></td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="2">รวม ${items.length} คน</td><td class="n">${OT.fmtH(total)}</td><td class="hide-sm"></td></tr></tfoot></table></div>
      ${notYet.length ? `<div class="full-row row-sub">ไม่รวม ${notYet.length} รายการของวันนี้ที่ยังยืนยันไม่ได้ (ยังอนุมัติไม่ครบ 3 ขั้น หรือยังไม่ถึงเวลาเริ่ม): ${notYet.map((o) => esc(o.employeeName)).join(', ')}</div>` : ''}
      <div class="field full"><label for="obN">หมายเหตุ (ถ้ามี)</label><textarea id="obN" maxlength="300" style="min-height:60px"></textarea></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button>
        <button type="submit" class="btn primary" id="obOk">✓ ยืนยันมาทำจริงทั้งหมด ${items.length} คน</button></div></form>`);
    document.getElementById('obf').onsubmit = async (e) => {
      e.preventDefault();
      const btn = document.getElementById('obOk'); btn.disabled = true; btn.textContent = 'กำลังบันทึก…';
      try {
        const done = await api.otConfirmDay(ds, document.getElementById('obN').value.trim());
        m.close();
        toast(`ยืนยันมาทำจริงแล้ว <b>${done.length}</b> คน · ${esc(d2(ds))} · รวม ${OT.fmtH(done.reduce((s, o) => s + Number(o.actualHours || 0), 0))} ชม.`);
        MFN.app.route();
      } catch (ex) { toast('Approve ไม่สำเร็จ: ' + esc(ex.message), 'err'); btn.disabled = false; btn.textContent = `✓ ยืนยันมาทำจริงทั้งหมด ${items.length} คน`; }
    };
  }

  // ---------- ฟอร์มลงโอที ----------
  // ed = รายการเดิม (โหมดแก้ไข) — แก้ได้เฉพาะของตัวเอง ก่อนมีผู้อนุมัติ และก่อน 15:00 น. ของวันทำโอที
  function openForm(date, view, ed) {
    const preview = !ed && !isEmp(); // ผู้จัดการฝ่าย: ดูตัวอย่างอย่างเดียว
    const ds = ed ? ed.otDate : date || OT.today();
    const pre = ed ? { start: ed.startTime.slice(0, 5), end: ed.endTime.slice(0, 5), brk: ed.breakMin } : OT.presets[0];
    const m = modal(`<form class="card modal modal-wide" id="otForm" role="dialog" aria-modal="true" aria-labelledby="otT" novalidate><div class="card-pad form">
      <h2 id="otT" class="full-row" style="margin:0">${ed ? `แก้ไขโอที <span class="muted mono" style="font-size:14px;font-weight:400">${esc(ed.number)}</span>` : 'ลงโอที'}${preview ? ' <span class="badge plain tone-indigo">ดูตัวอย่าง</span>' : ''}</h2>
      ${ed ? `<div class="full-row ot-rule-note">แก้ไขได้ถึง <b>${esc(cutTxt(ed))}</b> และเฉพาะก่อน${esc(OT.cancellerOf(ed))}อนุมัติ — หลังอนุมัติแล้วต้องแจ้ง${esc(OT.cancellerOf(ed))}ให้กดยกเลิกเท่านั้น</div>` : ''}
      ${preview ? '<div class="full-row ot-preview-note">โหมดดูตัวอย่างสำหรับผู้จัดการฝ่าย — ลองเลือกวัน เวลา และกรอกข้อมูลได้ แต่ <b>ส่งขอโอทีไม่ได้</b> (หน้าที่ของคุณคืออนุมัติขั้นที่ 3)</div>' : ''}
      <div class="field"><label for="oDate">วันที่ทำโอที <span class="req">*</span></label>
        <input id="oDate" type="date" value="${esc(ds)}" min="${minDate()}" max="${maxDate()}">
        <div class="hint" id="oDateTxt">${esc(dLong(ds))}</div><div class="hint sh-hint" id="oShift" hidden></div></div>
      <div class="field"><label for="oDay">ประเภทวัน <span class="req">*</span></label>
        <select id="oDay">${Object.entries(OT.dayTypes).map(([k, v]) => `<option value="${k}" ${k === (ed ? ed.dayType : OT.defaultDayType(ds)) ? 'selected' : ''}>${esc(v.th)} (OT ${v.rate} เท่า)</option>`).join('')}</select></div>
      <div class="field full"><label>ช่วงเวลาที่ใช้บ่อย</label>
        <div class="ot-presets">${OT.presets.map((p, i) => `<button type="button" class="btn sm" data-pre="${i}">${esc(p.label)}</button>`).join('')}</div></div>
      <div class="field"><label for="oStart">เวลาเริ่ม <span class="req">*</span></label><input id="oStart" type="time" value="${pre.start}" step="900"></div>
      <div class="field"><label for="oEnd">เวลาเลิก <span class="req">*</span></label><input id="oEnd" type="time" value="${pre.end}" step="900"></div>
      <div class="field"><label for="oBreak">พัก (นาที)</label><input id="oBreak" type="number" min="0" max="240" step="15" value="${pre.brk}"></div>
      <div class="field"><label>รวมชั่วโมงโอที</label><div class="ot-total" id="oTotal" aria-live="polite"></div></div>
      <div class="field"><label for="oCat">หมวดงาน <span class="req">*</span></label>
        <select id="oCat"><option value="">— เลือกหมวดงาน —</option>${Object.entries(OT.categories).map(([k, v]) => `<option value="${k}" ${ed && ed.category === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
      <div class="field" id="oOtherBox" ${ed && ed.category === 'OTHER' ? '' : 'hidden'}><label for="oOther">ระบุหมวดงานอื่นๆ <span class="req">*</span></label><input id="oOther" maxlength="80" placeholder="เช่น ช่วยงานคลังอะไหล่" value="${esc(ed ? ed.categoryOther || '' : '')}"></div>
      <div class="field full"><label for="oDetail">รายละเอียดงานที่จะทำ <span class="req">*</span></label>
        <textarea id="oDetail" maxlength="1000" style="min-height:90px" placeholder="เช่น ซ่อมปั๊มน้ำหล่อเย็นไลน์ 2 / เปลี่ยนสายพานเครื่องบรรจุ">${esc(ed ? ed.detail : '')}</textarea></div>
      ${!ed && !preview ? `<div class="full-row ot-rule-note">ยกเลิกหรือแก้ไขเองได้ <b>ก่อนหัวหน้างานอนุมัติ</b> และ <b>ก่อน ${OT.CUTOFF} น. ของวันทำโอที</b> — ถ้าอนุมัติแล้ว ต้องแจ้งหัวหน้างานให้กดยกเลิกให้เท่านั้น</div>` : ''}
      <p class="row-sub full-row" style="margin:0">${ed ? 'บันทึกแล้วยังรออนุมัติขั้นเดิม' : preview ? 'หลังพนักงานกดส่ง: หัวหน้างาน → ผู้จัดการแผนก → ผู้จัดการฝ่าย (คุณ) อนุมัติตามลำดับ → หัวหน้างานยืนยันการมาทำ' : role() === 'supervisor' ? 'คุณเป็นหัวหน้างาน — ข้ามขั้นที่ 1 ไปรอผู้จัดการแผนกอนุมัติ' : role() === 'manager' ? 'คุณเป็นผู้จัดการแผนก — ไปรอผู้จัดการฝ่ายอนุมัติโดยตรง' : 'หลังส่ง: หัวหน้างาน → ผู้จัดการแผนก → ผู้จัดการฝ่าย อนุมัติตามลำดับ'}</p>
      </div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button>${preview ? '<button type="submit" class="btn primary" id="oSave" disabled title="ผู้จัดการฝ่ายส่งขอโอทีไม่ได้">ส่งขออนุมัติโอที (ดูตัวอย่าง)</button>'
        : `<button type="submit" class="btn primary" id="oSave">${ed ? 'บันทึกการแก้ไข' : 'ส่งขออนุมัติโอที'}</button>`}</div></form>`);
    const $ = (id) => document.getElementById(id);
    const calc = () => {
      const h = OT.hours($('oStart').value, $('oEnd').value, $('oBreak').value);
      const night = OT.overnight($('oStart').value, $('oEnd').value);
      const bad = !(h >= 0.5 && h <= 16);
      $('oTotal').innerHTML = `<b class="${bad ? 'bad' : ''}">${OT.fmtH(h)} ชม.</b>${night ? ' <span class="muted">(ข้ามเที่ยงคืน เลิกวันถัดไป)</span>' : ''}${bad ? ' <span class="bad">ต้องอยู่ระหว่าง 0.5–16 ชม.</span>' : ''}`;
      return h;
    };
    ['oStart', 'oEnd', 'oBreak'].forEach((id) => $(id).addEventListener('input', calc));
    // กะของฉันในวันที่เลือก (จากตารางกะ) — เตือนเมื่อเป็นวันหยุด / วันลา
    const shiftHint = async (v) => {
      const box = $('oShift'); if (!box || !MFN.SHIFT_UI || !v) return;
      const r = await MFN.SHIFT_UI.myShift(v);
      if (!r || $('oDate').value !== v) { box.hidden = true; return; }
      const s = MFN.SHIFT.state(r);
      box.hidden = false;
      box.className = 'hint sh-hint ' + (s === 'L' || s === 'O' ? 'warn' : '');
      box.innerHTML = s === 'L' ? `⚠️ ตามตารางกะ: วันนี้คุณ<b>${esc(MFN.SHIFT_UI.leaveTh(r))}</b> — ตรวจสอบก่อนลงโอที`
        : s === 'O' ? '⚠️ ตามตารางกะ: วันนี้เป็น<b>วันหยุด</b>ของคุณ — ถ้าทำโอทีวันหยุด เลือกประเภทวันให้ถูกต้อง'
        : `ตามตารางกะ: วันนี้คุณเข้า<b>${esc(MFN.SHIFT.codes[r.shift].th)}</b> ${esc(MFN.SHIFT.codes[r.shift].time)} น.`;
    };
    shiftHint(ds);
    $('oDate').addEventListener('change', () => {
      const v = $('oDate').value;
      if (v) { $('oDateTxt').textContent = dLong(v); $('oDay').value = OT.defaultDayType(v); shiftHint(v); }
    });
    document.querySelectorAll('[data-pre]').forEach((b) => b.addEventListener('click', () => {
      const p = OT.presets[Number(b.dataset.pre)];
      $('oStart').value = p.start; $('oEnd').value = p.end; $('oBreak').value = p.brk; calc();
    }));
    $('oCat').addEventListener('change', () => { $('oOtherBox').hidden = $('oCat').value !== 'OTHER'; });
    calc();
    $('otForm').onsubmit = async (e) => {
      e.preventDefault();
      if (preview) { toast('โหมดดูตัวอย่าง — ผู้จัดการฝ่ายส่งขอโอทีไม่ได้', 'err'); return; }
      const d = {
        otDate: $('oDate').value, startTime: $('oStart').value, endTime: $('oEnd').value, breakMin: Number($('oBreak').value) || 0,
        dayType: $('oDay').value, category: $('oCat').value, categoryOther: $('oOther').value.trim(), detail: $('oDetail').value.trim()
      };
      const err = !d.otDate ? ['oDate', 'กรุณาเลือกวันที่'] : (d.otDate < minDate() || d.otDate > maxDate()) ? ['oDate', 'ลงได้ย้อนหลังไม่เกิน 7 วัน และล่วงหน้าไม่เกิน 60 วัน']
        : !d.startTime || !d.endTime ? ['oStart', 'กรุณาใส่เวลาเริ่มและเวลาเลิก'] : !(calc() >= 0.5 && calc() <= 16) ? ['oEnd', 'ชั่วโมงโอทีต้องอยู่ระหว่าง 0.5–16 ชั่วโมง']
        : !d.category ? ['oCat', 'กรุณาเลือกหมวดงาน'] : d.category === 'OTHER' && !d.categoryOther ? ['oOther', 'กรุณาระบุหมวดงานอื่นๆ']
        : d.detail.length < 3 ? ['oDetail', 'กรุณาใส่รายละเอียดงานที่จะทำ'] : null;
      if (err) { $(err[0]).focus(); toast(err[1], 'err'); return; }
      const btn = $('oSave'); btn.disabled = true; btn.textContent = 'กำลังส่ง…';
      if (ed) {
        try {
          const o = await api.otUpdate(ed.id, d);
          m.close();
          toast(`แก้ไข <b>${esc(o.number)}</b> แล้ว — ${esc(OT.waitText(o))}`);
          await detailPage(view, o.id);
        } catch (ex) { toast('แก้ไขไม่สำเร็จ: ' + esc(ex.message), 'err'); btn.disabled = false; btn.textContent = 'บันทึกการแก้ไข'; }
        return;
      }
      try {
        const o = await api.otCreate(d);
        m.close();
        toast(`ลงโอที <b>${esc(o.number)}</b> แล้ว — ${esc(OT.waitText(o))}`);
        if (location.hash.startsWith('#/ot?') || location.hash === '#/ot') MFN.app.route(); else location.hash = '#/ot';
      } catch (ex) { toast('ลงโอทีไม่สำเร็จ: ' + esc(ex.message), 'err'); btn.disabled = false; btn.textContent = 'ส่งขออนุมัติโอที'; }
    };
  }

  // ---------- แท็บ: รายการ / อนุมัติ ----------
  const FILTERS = [['action', 'รอฉันดำเนินการ'], ['pending', 'รออนุมัติ (ทุกขั้น)'], ['confirm', 'รอยืนยันการมาทำ'], ['approved', 'อนุมัติแล้ว รอวันทำ'],
    ['worked', 'มาทำจริง'], ['noshow', 'ลงแต่ไม่มาทำ'], ['closed', 'ไม่อนุมัติ / ยกเลิก'], ['all', 'ทั้งหมด']];
  const listFilter = { f: '', q: '' };
  function tabList(box, list, query, view) {
    const F = listFilter;
    if (query.get('f')) F.f = query.get('f');
    if (!F.f) F.f = isLead() && list.some(forMe) ? 'action' : 'all';
    const match = (o) => {
      const ok = {
        action: forMe(o), pending: OT.PENDING.includes(o.status), confirm: OT.needsConfirm(o), approved: o.status === 'APPROVED' && !OT.started(o),
        worked: o.status === 'WORKED', noshow: o.status === 'NO_SHOW', closed: ['REJECTED', 'CANCELLED'].includes(o.status), all: true
      }[F.f];
      if (!ok) return false;
      if (F.q) { const q = F.q.toLowerCase(); if (![o.number, o.employeeName, o.detail, OT.catLabel(o)].join(' ').toLowerCase().includes(q)) return false; }
      return true;
    };
    box.innerHTML = `<div class="card">
      <div class="filters"><input type="search" id="oq" placeholder="ค้นหา เลขที่ / ชื่อ / รายละเอียดงาน" value="${esc(F.q)}" style="flex:1;min-width:180px">
        <select id="of" aria-label="กรองสถานะ">${FILTERS.filter(([k]) => k !== 'action' || isLead()).map(([k, t]) => `<option value="${k}" ${k === F.f ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div id="otBulk"></div>
      <div id="otList"></div></div>`;
    // ผู้ใช้ admin: ปุ่ม Approve รวดเดียวของแต่ละวันที่มีโอทีรอยืนยันการมาทำ
    const drawBulk = () => {
      const el = document.getElementById('otBulk');
      const days = OT.canConfirmDay(user()) ? [...new Set(list.filter((o) => OT.needsConfirm(o) && o.employeeUserId !== user().userId).map((o) => o.otDate))].sort() : [];
      el.innerHTML = days.length ? `<div class="ot-bulk-bar"><b>Approve รวดเดียว (ยืนยันมาทำจริงทั้งวัน):</b>
        ${days.map((ds) => bulkBtn(list, ds).replace('✓ Approve ทั้งวัน', '✓ ' + esc(d2(ds)))).join('')}</div>` : '';
      bindBulk(el, list);
    };
    drawBulk();
    const draw = () => {
      const rows = list.filter(match).sort((a, b) => (F.f === 'action' || F.f === 'pending' || F.f === 'approved' ? a.otDate.localeCompare(b.otDate) : b.otDate.localeCompare(a.otDate)) || a.startTime.localeCompare(b.startTime));
      setNav(FILTERS.find(([k]) => k === F.f)[1] + (F.q ? ` · ค้นหา "${F.q}"` : ''), rows);
      document.getElementById('otList').innerHTML = rows.length ? `<div style="overflow-x:auto"><table class="ot-table">
        <thead><tr><th>วันที่ / เวลา</th>${isLead() ? '<th>พนักงาน</th>' : ''}<th class="n">ชม.</th><th class="hide-sm">งาน</th><th>สถานะ</th><th></th></tr></thead>
        <tbody>${rows.map((o) => `<tr data-ot="${esc(o.id)}">
          <td><div class="row-title">${d2(o.otDate)}</div><div class="row-sub">${esc(OT.timeRange(o.startTime, o.endTime))} · <span class="mono">${esc(o.number)}</span></div></td>
          ${isLead() ? `<td><div>${esc(o.employeeName)}</div><div class="row-sub">${esc(roleName(o.employeeRole))}</div></td>` : ''}
          <td class="n"><b>${OT.fmtH(OT.countedHours(o))}</b>${o.status === 'WORKED' && Number(o.actualHours) !== Number(o.planHours) ? `<div class="row-sub">ลงไว้ ${OT.fmtH(o.planHours)}</div>` : ''}</td>
          <td class="hide-sm"><div class="row-sub ot-cat">${esc(OT.catLabel(o))}</div><div class="ot-detail">${esc(o.detail)}</div></td>
          <td>${badge(o.status)}${OT.confirmOverdue(o) ? ' <span class="badge plain tone-red">เกิน 3 วัน</span>' : ''}</td>
          <td class="nowrap">${OT.can('approve', o, user()) ? `<button type="button" class="btn sm primary" data-approve="${esc(o.id)}">✓ อนุมัติ</button>`
            : OT.can('confirm', o, user()) ? `<a class="btn sm" href="#/ot/${esc(o.id)}">ยืนยันการมาทำ</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">ไม่มีรายการตามเงื่อนไข</div>';
    };
    const sync = () => history.replaceState(null, '', `#/ot?tab=list&f=${F.f}`);
    document.getElementById('oq').addEventListener('input', (e) => { F.q = e.target.value.trim(); draw(); });
    document.getElementById('of').addEventListener('change', (e) => { F.f = e.target.value; sync(); draw(); });
    document.getElementById('otList').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-approve]');
      if (b) {
        b.disabled = true;
        try {
          const o = await api.otAction(b.dataset.approve, 'approve', {});
          toast(`<b>${esc(o.number)}</b> อนุมัติแล้ว — ${esc(OT.waitText(o))}`);
          const i = list.findIndex((x) => x.id === o.id); if (i >= 0) list[i] = o;
          draw(); drawBulk();
        } catch (ex) { toast('อนุมัติไม่สำเร็จ: ' + esc(ex.message), 'err'); b.disabled = false; }
        return;
      }
      if (e.target.closest('a, button')) return;
      const tr = e.target.closest('tr[data-ot]');
      if (tr) location.hash = '#/ot/' + tr.dataset.ot;
    });
    draw();
  }

  // ---------- แท็บ: Dashboard ----------
  const dashFilter = { m: '', who: '' };
  function tabDash(box, list, query) {
    const F = dashFilter;
    if (/^(\d{4}-\d{2}|all)$/.test(query.get('m') || '')) F.m = query.get('m');
    if (!F.m) F.m = OT.today().slice(0, 7);
    const people = [...new Map(list.map((o) => [o.employeeUserId, o.employeeName])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'th'));
    const months = [...new Set(list.map((o) => o.otDate.slice(0, 7)).concat(OT.today().slice(0, 7)))].sort().reverse();
    const mLabel = (ym) => (ym === 'all' ? 'ทุกเดือน' : `${MONTHS_FULL[Number(ym.slice(5)) - 1]} ${Number(ym.slice(0, 4)) + 543}`);
    box.innerHTML = `
      <div class="filters card report-filters">
        <label class="flt"><span>เดือน</span><select id="dm">${['all'].concat(months).map((m) => `<option value="${m}" ${m === F.m ? 'selected' : ''}>${esc(mLabel(m))}</option>`).join('')}</select></label>
        ${isLead() ? `<label class="flt"><span>พนักงาน</span><select id="dw"><option value="">ทุกคน</option>${people.map(([id, n]) => `<option value="${esc(id)}" ${id === F.who ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
        <button type="button" class="btn" id="dcsv" style="margin-left:auto;align-self:flex-end">⬇ ดาวน์โหลด CSV (Excel)</button>
      </div>
      <div id="dashBox"></div>`;
    let rows = [];
    const draw = () => {
      rows = list.filter((o) => (F.m === 'all' || o.otDate.startsWith(F.m)) && (!F.who || o.employeeUserId === F.who));
      const worked = rows.filter((o) => o.status === 'WORKED');
      const noshow = rows.filter((o) => o.status === 'NO_SHOW');
      const pending = rows.filter((o) => OT.PENDING.includes(o.status));
      const toConfirm = rows.filter((o) => OT.needsConfirm(o));
      const overdue = toConfirm.filter((o) => OT.confirmOverdue(o));
      const sum = (a, f) => a.reduce((s, o) => s + Number(f(o) || 0), 0);
      const wh = sum(worked, (o) => o.actualHours);
      const eq = sum(worked, (o) => o.actualHours * OT.dayTypes[o.dayType].rate);
      const nsh = sum(noshow, (o) => o.planHours);
      const closedN = worked.length + noshow.length;
      // หมวดงาน
      const byCat = Object.keys(OT.categories).map((k) => {
        const g = worked.filter((o) => o.category === k);
        return { k, label: OT.categories[k], n: g.length, h: sum(g, (o) => o.actualHours), others: [...new Set(g.filter((o) => k === 'OTHER').map((o) => o.categoryOther))] };
      }).filter((g) => g.n).sort((a, b) => b.h - a.h);
      // พนักงาน
      const byWho = [...new Map(rows.map((o) => [o.employeeUserId, o.employeeName])).entries()].map(([id, name]) => {
        const g = rows.filter((o) => o.employeeUserId === id);
        const w = g.filter((o) => o.status === 'WORKED'), n = g.filter((o) => o.status === 'NO_SHOW');
        return { name, role: g[0].employeeRole, total: g.filter((o) => o.status !== 'CANCELLED').length, w: w.length, wh: sum(w, (o) => o.actualHours),
          n: n.length, nh: sum(n, (o) => o.planHours), pend: g.filter((o) => OT.PENDING.includes(o.status) || o.status === 'APPROVED').length };
      }).sort((a, b) => b.wh - a.wh);
      const byDay = Object.entries(OT.dayTypes).map(([k, v]) => { const g = worked.filter((o) => o.dayType === k); return { th: v.th, rate: v.rate, n: g.length, h: sum(g, (o) => o.actualHours) }; });
      const pctTxt = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');

      document.getElementById('dashBox').innerHTML = `
        <div class="kpis kpis-5">
          <div class="card kpi"><div class="label">ชั่วโมงโอทีที่ทำจริง</div><div class="value">${OT.fmtH(wh)} <span class="value-of">ชม.</span></div>
            <div class="kpi-sub">${worked.length} ครั้ง · ${byWho.filter((p) => p.w).length} คน</div></div>
          <div class="card kpi"><div class="label">ชั่วโมงเทียบเท่า (ถ่วงอัตรา OT)</div><div class="value">${OT.fmtH(eq)} <span class="value-of">ชม.</span></div>
            <div class="kpi-sub">วันทำงาน ×1.5 · วันหยุด ×1 / ×3</div></div>
          <a class="card kpi" href="#/ot?tab=list&f=pending"><div class="label">รออนุมัติ</div><div class="value">${pending.length}</div>
            <div class="kpi-sub">${OT.fmtH(sum(pending, (o) => o.planHours))} ชม. ที่ลงไว้</div></a>
          <a class="card kpi" href="#/ot?tab=list&f=confirm"><div class="label">รอยืนยันการมาทำ</div><div class="value ${overdue.length ? 'alert' : ''}">${toConfirm.length}</div>
            <div class="kpi-sub">${overdue.length ? `<span class="bad">${overdue.length} รายการเกิน ${OT.CONFIRM_DAYS} วัน</span>` : 'ยืนยันภายใน 3 วันหลังทำ'}</div></a>
          <a class="card kpi" href="#ot-noshow"><div class="label">ลงโอทีแต่ไม่มาทำ</div><div class="value ${noshow.length ? 'alert' : ''}">${noshow.length} <span class="value-of">ครั้ง</span></div>
            <div class="kpi-sub">${OT.fmtH(nsh)} ชม. · ${pctTxt(noshow.length, closedN)} ของที่ถึงวันทำแล้ว</div></a>
        </div>

        <div class="grid grid-2" style="margin-bottom:16px">
          <section class="card"><div class="card-head"><h2>ชั่วโมงทำจริง แยกตามหมวดงาน</h2></div>
            ${byCat.length ? `<div class="chart-box" id="otCat"></div>
            <div style="overflow-x:auto"><table class="num-table wide"><thead><tr><th>หมวดงาน</th><th class="n">ครั้ง</th><th class="n">ชม.</th><th class="n">%</th></tr></thead>
              <tbody>${byCat.map((g) => `<tr><td>${esc(g.label)}${g.others.length ? `<div class="row-sub">${esc(g.others.join(', '))}</div>` : ''}</td><td class="n">${g.n}</td><td class="n">${OT.fmtH(g.h)}</td><td class="n">${pctTxt(g.h, wh)}</td></tr>`).join('')}</tbody>
              <tfoot><tr><td>รวม</td><td class="n">${worked.length}</td><td class="n">${OT.fmtH(wh)}</td><td class="n">100%</td></tr></tfoot></table></div>`
            : '<div class="empty">ยังไม่มีโอทีที่ทำจริงในช่วงนี้</div>'}</section>
          <section class="card"><div class="card-head"><h2>แยกตามประเภทวัน</h2></div>
            <div style="overflow-x:auto"><table class="num-table wide"><thead><tr><th>ประเภทวัน</th><th class="n">อัตรา</th><th class="n">ครั้ง</th><th class="n">ชม.จริง</th><th class="n">ชม.เทียบเท่า</th></tr></thead>
              <tbody>${byDay.map((g) => `<tr><td>${esc(g.th)}</td><td class="n">×${g.rate}</td><td class="n">${g.n}</td><td class="n">${OT.fmtH(g.h)}</td><td class="n">${OT.fmtH(g.h * g.rate)}</td></tr>`).join('')}</tbody>
              <tfoot><tr><td>รวม</td><td></td><td class="n">${worked.length}</td><td class="n">${OT.fmtH(wh)}</td><td class="n">${OT.fmtH(eq)}</td></tr></tfoot></table></div>
            <div class="card-pad row-sub">ระบบสรุปชั่วโมงตามอัตรา OT เพื่อส่งต่อฝ่ายบุคคล — ไม่ได้คำนวณเป็นเงิน</div></section>
        </div>

        ${byWho.length && (isLead() || byWho.length > 1) ? `<section class="card" style="margin-bottom:16px"><div class="card-head"><h2>สรุปรายบุคคล</h2><span class="muted" style="font-size:13px">เรียงตามชั่วโมงทำจริง</span></div>
          <div style="overflow-x:auto"><table class="num-table wide ot-people"><thead><tr><th>พนักงาน</th><th class="n">ลงโอที (ครั้ง)</th><th class="n">มาทำจริง (ครั้ง)</th><th class="n">ชม.ทำจริง</th>
            <th class="n">ไม่มาทำ (ครั้ง)</th><th class="n">ชม.ที่ลงแต่ไม่มา</th><th class="n">อัตรามาทำ</th><th class="n">ค้างอยู่</th></tr></thead>
            <tbody>${byWho.map((p) => `<tr><td class="who">${esc(p.name)}<div class="row-sub">${esc(roleName(p.role))}</div></td><td class="n" data-label="ลงโอที">${p.total}</td><td class="n" data-label="มาทำจริง">${p.w}</td><td class="n" data-label="ชม.ทำจริง"><b>${OT.fmtH(p.wh)}</b></td>
              <td class="n ${p.n ? 'bad' : ''}" data-label="ไม่มาทำ">${p.n}</td><td class="n ${p.n ? 'bad' : ''}" data-label="ชม.ไม่มา">${OT.fmtH(p.nh)}</td><td class="n" data-label="อัตรามาทำ">${pctTxt(p.w, p.w + p.n)}</td><td class="n" data-label="ค้างอยู่">${p.pend}</td></tr>`).join('')}</tbody></table></div></section>` : ''}

        <section class="card" style="margin-bottom:16px" id="ot-noshow"><div class="card-head wrap"><h2>ลงโอทีแต่ไม่มาทำ</h2>
          <span class="${noshow.length ? 'bad' : 'muted'}" style="font-size:13.5px">รวม ${noshow.length} ครั้ง · ${OT.fmtH(nsh)} ชม.</span></div>
          ${noshow.length ? `<div style="overflow-x:auto"><table class="ot-table"><thead><tr><th>วันที่ / เวลา</th><th>พนักงาน</th><th class="n">ชม.ที่ลง</th><th class="hide-sm">งานที่ลงไว้</th><th>เหตุผล</th><th class="hide-sm">บันทึกโดย</th></tr></thead>
            <tbody>${noshow.sort((a, b) => b.otDate.localeCompare(a.otDate)).map((o) => `<tr data-ot="${esc(o.id)}"><td><div class="row-title">${d2(o.otDate)}</div><div class="row-sub">${esc(OT.timeRange(o.startTime, o.endTime))}</div></td>
              <td>${esc(o.employeeName)}</td><td class="n">${OT.fmtH(o.planHours)}</td><td class="hide-sm"><div class="row-sub ot-cat">${esc(OT.catLabel(o))}</div><div class="ot-detail">${esc(o.detail)}</div></td>
              <td>${esc(o.noShowReason)}</td><td class="hide-sm row-sub">${esc(o.confirmedBy)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">ไม่มีรายการลงโอทีแต่ไม่มาทำในช่วงนี้ 👍</div>'}</section>

        <section class="card"><div class="card-head"><h2>รายละเอียดงานที่ทำ (มาทำจริง)</h2><span class="muted" style="font-size:13px">${worked.length} รายการ</span></div>
          ${worked.length ? `<div style="overflow-x:auto"><table class="ot-table"><thead><tr><th>วันที่ / เวลาจริง</th><th>พนักงาน</th><th>หมวดงาน / รายละเอียด</th><th class="n">ชม.จริง</th></tr></thead>
            <tbody>${worked.sort((a, b) => b.otDate.localeCompare(a.otDate)).map((o) => `<tr data-ot="${esc(o.id)}"><td><div class="row-title">${d2(o.otDate)}</div><div class="row-sub">${esc(OT.timeRange(o.actualStart, o.actualEnd))}</div></td>
              <td>${esc(o.employeeName)}</td><td><div class="row-sub ot-cat">${esc(OT.catLabel(o))}</div><div class="ot-detail">${esc(o.detail)}</div></td>
              <td class="n"><b>${OT.fmtH(o.actualHours)}</b>${Number(o.actualHours) !== Number(o.planHours) ? `<div class="row-sub">ลงไว้ ${OT.fmtH(o.planHours)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">—</div>'}</section>`;
      document.querySelectorAll('#dashBox tr[data-ot]').forEach((tr) => tr.addEventListener('click', () => { location.hash = '#/ot/' + tr.dataset.ot; }));
      const nsLink = document.querySelector('a[href="#ot-noshow"]');
      if (nsLink) nsLink.onclick = (e) => { e.preventDefault(); document.getElementById('ot-noshow').scrollIntoView({ behavior: 'smooth' }); };
      const paint = () => {
        const cb = document.getElementById('otCat');
        if (cb) cb.innerHTML = C.hbar(byCat.map((g) => ({ label: g.label, count: Math.round(g.h * 100) / 100, share: wh ? (g.h / wh) * 100 : 0 })), cb.clientWidth - 32, HOURS);
      };
      paint();
      MFN.ui.onResize = paint;
    };
    document.getElementById('dm').onchange = (e) => { F.m = e.target.value; history.replaceState(null, '', `#/ot?tab=dash&m=${F.m}`); draw(); };
    const dw = document.getElementById('dw');
    if (dw) dw.onchange = (e) => { F.who = e.target.value; draw(); };
    document.getElementById('dcsv').onclick = () => {
      if (!rows.length) return toast('ไม่มีข้อมูลในช่วงนี้', 'err');
      const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const head = ['เลขที่', 'พนักงาน', 'รหัสผู้ใช้', 'ตำแหน่ง', 'วันที่', 'ประเภทวัน', 'อัตรา', 'เวลาที่ลง', 'พัก (นาที)', 'ชม.ที่ลง', 'หมวดงาน', 'รายละเอียดงาน',
        'สถานะ', 'เวลาจริง', 'ชม.จริง', 'ชม.เทียบเท่า', 'เหตุผลไม่มาทำ', 'ยืนยันโดย'];
      const lines = rows.slice().sort((a, b) => a.otDate.localeCompare(b.otDate)).map((o) => [o.number, o.employeeName, o.employeeUserId, roleName(o.employeeRole), o.otDate,
        OT.dayTypes[o.dayType].th, OT.dayTypes[o.dayType].rate, OT.timeRange(o.startTime, o.endTime), o.breakMin, o.planHours, OT.catLabel(o), o.detail,
        OT.status[o.status].th, o.status === 'WORKED' ? OT.timeRange(o.actualStart, o.actualEnd) : '', o.status === 'WORKED' ? o.actualHours : '',
        o.status === 'WORKED' ? Math.round(o.actualHours * OT.dayTypes[o.dayType].rate * 100) / 100 : '', o.noShowReason, o.confirmedBy].map(q).join(','));
      const blob = new Blob(['﻿' + [head.map(q).join(',')].concat(lines).join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `overtime-${F.m}.csv`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    draw();
  }

  // ---------- หน้ารายละเอียดโอที ----------
  async function detailPage(view, id) {
    const live = MFN.app.current();
    if (!view.querySelector('[data-otpage="' + id + '"]')) MFN.ui.showLoading(view);
    const o = await api.getOt(id);
    if (!live()) return;
    // ลำดับสำหรับปุ่มก่อนหน้า/ถัดไป: จากหน้าที่เปิดมา · ถ้าเปิดลิงก์ตรง → รายการที่รอฉันอนุมัติ หรือโอทีวันเดียวกัน
    let seq = getNav();
    if (!seq || !seq.items.some((x) => x.id === o.id)) {
      try {
        const all = await api.listOt();
        const byTime = (a, b) => a.otDate.localeCompare(b.otDate) || a.startTime.localeCompare(b.startTime);
        const mine = all.filter(forMe).sort(byTime);
        if (mine.some((x) => x.id === o.id)) setNav('รอฉันดำเนินการ', mine);
        else setNav(`โอที ${d2(o.otDate)}`, all.filter((x) => x.otDate === o.otDate && x.status !== 'CANCELLED').sort(byTime));
        seq = getNav();
        if (!seq.items.some((x) => x.id === o.id)) seq = null;
      } catch (e) { seq = null; }
      if (!live()) return;
    }
    const next = nextOf(seq, o.id);
    const logAt = (re) => [...(o.log || [])].reverse().find((l) => re.test(l.action));
    const skip1 = o.employeeRole === 'supervisor' || o.employeeRole === 'manager';
    const skip2 = o.employeeRole === 'manager';
    const order = ['SUBMITTED', 'SUP_APPROVED', 'MGR_APPROVED', 'APPROVED', 'DONE'];
    const idx = ['WORKED', 'NO_SHOW'].includes(o.status) ? 4 : order.indexOf(o.status);
    const stopped = ['REJECTED', 'CANCELLED'].includes(o.status);
    const steps = [
      { t: 'ลงโอที', who: 'พนักงาน', h: logAt(/^ลงโอที/) },
      { t: 'อนุมัติขั้นที่ 1', who: 'หัวหน้างาน', h: logAt(/ขั้นที่ 1/), skip: skip1 },
      { t: 'อนุมัติขั้นที่ 2', who: 'ผู้จัดการแผนก', h: logAt(/ขั้นที่ 2/), skip: skip2 },
      { t: 'อนุมัติขั้นที่ 3', who: 'ผู้จัดการฝ่าย', h: logAt(/ขั้นที่ 3/) },
      { t: o.status === 'NO_SHOW' ? 'ไม่มาทำ' : 'ยืนยันการมาทำ', who: 'หัวหน้างาน', h: logAt(/^(ยืนยัน|บันทึก)/) }
    ].map((s, i) => {
      let cls = '';
      if (s.skip) cls = 'done';
      else if (stopped) cls = s.h ? 'done' : '';
      else if (i <= idx) cls = 'done';
      else if (i === idx + 1) cls = OT.confirmOverdue(o) ? 'warn' : 'current';
      if (i === 4 && o.status === 'NO_SHOW') cls = 'warn';
      return `<div class="step ${cls}"><div class="dot">${cls === 'done' ? '✓' : cls === 'warn' ? '!' : i + 1}</div>
        <div class="st-name">${esc(s.t)}</div><div class="st-owner">${esc(s.who)}</div>
        ${s.skip ? '<div class="when">ข้าม (ผู้ลงเป็นผู้อนุมัติขั้นนี้)</div>' : s.h ? `<div class="when">${esc(s.h.by)}<br>${fmt(s.h.at)}</div>` : cls === 'current' ? '<div class="when st-wait">รอดำเนินการ</div>' : ''}</div>`;
    }).join('');
    const acts = [];
    if (OT.can('approve', o, user())) {
      acts.push('<button class="btn primary" data-a="approve">✓ อนุมัติ</button>');
      if (next) acts.push(`<button class="btn primary" data-a="approveNext" title="อนุมัติแล้วเปิดรายการถัดไป: ${esc(next.n)}">✓ อนุมัติ แล้วไปคนถัดไป ›</button>`);
      acts.push('<button class="btn danger" data-a="reject">ไม่อนุมัติ</button>');
    }
    if (OT.can('confirm', o, user())) acts.push('<button class="btn primary" data-a="confirm">✓ มาทำจริง</button>', '<button class="btn danger" data-a="noshow">ไม่มาทำ</button>');
    const own = o.employeeUserId === user().userId;
    if (OT.can('edit', o, user())) acts.push('<button class="btn" data-a="edit">✎ แก้ไขโอที</button>');
    if (OT.can('cancel', o, user())) acts.push(`<button class="btn danger" data-a="cancel">${own ? 'ยกเลิกโอทีนี้' : 'ยกเลิกโอที (แทนพนักงาน)'}</button>`);
    // แจ้งทุกคนที่ยกเลิกไม่ได้ ว่าเพราะอะไร / ต้องทำอย่างไร
    const block = OT.cancelBlock(o, user());
    const cutNote = OT.can('cancel', o, user()) ? `<div class="ot-rule-note">ยกเลิก${OT.can('edit', o, user()) ? '/แก้ไข' : ''}ได้ถึง <b>${esc(cutTxt(o))}</b>${own ? ` — หลัง${esc(OT.cancellerOf(o))}อนุมัติแล้ว คุณจะแก้ไขหรือยกเลิกเองไม่ได้` : ''}</div>` : '';
    const dt = OT.dayTypes[o.dayType];
    view.innerHTML = `<div data-otpage="${esc(o.id)}">
      <div class="back-row"><a class="back" href="#/ot?tab=list">← กลับไปรายการโอที</a><a class="btn sm" href="#/ot?tab=calendar&m=${o.otDate.slice(0, 7)}">📅 กลับไปหน้าปฏิทิน</a></div>
      ${seq ? navBar(seq, o.id, 'top') : ''}
      <div class="page-head"><div><div class="muted mono">${esc(o.number)}</div>
        <div class="detail-title"><h1>โอที ${esc(dLong(o.otDate))}</h1>${badge(o.status)}${OT.confirmOverdue(o) ? ' <span class="badge plain tone-red">ยืนยันเกิน 3 วัน</span>' : ''}</div>
        <p class="muted">${esc(o.employeeName)} · ${esc(roleName(o.employeeRole))}</p></div></div>
      <div class="card" style="margin-bottom:16px"><div class="stepper">${steps}</div>
        ${stopped ? `<div class="stopped tone-gray">${esc(OT.status[o.status].th)} — ${esc((logAt(/^(ไม่อนุมัติ|ยกเลิก)/) || {}).note || '')}</div>` : ''}</div>
      <div class="grid grid-2">
        <div class="stack">
          <div class="card card-pad"><dl class="info pm-info" style="margin:0">
            <div><dt>วันที่</dt><dd>${esc(dLong(o.otDate))}</dd></div>
            <div><dt>เวลาที่ลงไว้</dt><dd>${esc(OT.timeRange(o.startTime, o.endTime))}<div class="row-sub">พัก ${o.breakMin} นาที</div></dd></div>
            <div><dt>ชั่วโมงที่ลง</dt><dd><b>${OT.fmtH(o.planHours)} ชม.</b></dd></div>
            <div><dt>ประเภทวัน</dt><dd>${esc(dt.th)}<div class="row-sub">OT ${dt.rate} เท่า</div></dd></div>
            <div><dt>หมวดงาน</dt><dd>${esc(OT.catLabel(o))}</dd></div>
            ${o.status === 'WORKED' ? `<div><dt>เวลาที่ทำจริง</dt><dd>${esc(OT.timeRange(o.actualStart, o.actualEnd))}<div class="row-sub">พัก ${o.actualBreak} นาที</div></dd></div>
              <div><dt>ชั่วโมงที่ทำจริง</dt><dd><b class="good">${OT.fmtH(o.actualHours)} ชม.</b><div class="row-sub">เทียบเท่า ${OT.fmtH(o.actualHours * dt.rate)} ชม.</div></dd></div>` : ''}
            ${o.status === 'NO_SHOW' ? `<div><dt>เหตุผลที่ไม่มาทำ</dt><dd class="bad">${esc(o.noShowReason)}</dd></div>` : ''}
            ${o.confirmedBy ? `<div><dt>ยืนยันโดย</dt><dd>${esc(o.confirmedBy)}<div class="row-sub">${fmt(o.confirmedAt)}</div></dd></div>` : ''}
          </dl>
          <h3 style="margin:16px 0 6px;font-size:14px" class="muted">รายละเอียดงาน</h3><p class="desc" style="margin:0">${esc(o.detail)}</p></div>
        </div>
        <div class="stack">
          <div class="card card-pad"><h2 style="margin-bottom:10px">ดำเนินการ <span class="muted" style="font-weight:400;font-size:13px">(${esc(roleName(role()))})</span></h2>
            ${block ? `<div class="ot-block" role="alert"><span aria-hidden="true">🔒</span><div><b>ยกเลิกโอทีนี้ไม่ได้</b><div>${esc(block)}</div></div></div>` : ''}
            ${acts.length ? `<div class="actions">${acts.join('')}</div>` : ''}${cutNote}<p class="muted" style="margin:${acts.length || block ? '10px' : '0'} 0 0">${esc(OT.waitText(o))}</p></div>
          <div class="card"><div class="card-head"><h2>ประวัติ</h2></div>
            <ul class="timeline">${[...(o.log || [])].reverse().map((l) => `<li><div class="tl-head"><b>${esc(l.action)}</b></div>
              <div class="tl-meta">${esc(l.by)} · ${fmt(l.at)}</div>${l.note ? `<div class="tl-comment">${esc(l.note)}</div>` : ''}</li>`).join('')}</ul></div>
        </div>
      </div>
      ${seq ? navBar(seq, o.id, 'bottom') : ''}</div>`;
    view.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => (b.dataset.a === 'edit' ? openForm(null, view, o) : actionModal(view, o, b.dataset.a, b, next))));
    // ปุ่มลูกศร ← → บนคีย์บอร์ด = ก่อนหน้า / ถัดไป
    const page = view.querySelector('[data-otpage]');
    const onKey = (e) => {
      if (!document.body.contains(page)) { document.removeEventListener('keydown', onKey); return; }
      const t = e.target;
      if (e.altKey || e.ctrlKey || e.metaKey || MFN.ui.modalOpen() || (t && t.closest && t.closest('input, textarea, select, [contenteditable]'))) return;
      const a = view.querySelector(`.pm-nav-top .pm-nav-btn.${e.key === 'ArrowLeft' ? 'prev' : e.key === 'ArrowRight' ? 'next' : 'x'}[data-otnav]`);
      if (a) { e.preventDefault(); a.click(); }
    };
    document.addEventListener('keydown', onKey);
  }

  // ---------- หน้าต่างดำเนินการ ----------
  // next = รายการถัดไป → ทำเสร็จแล้วเปิดรายการนั้นต่อทันที (อนุมัติต่อเนื่อง)
  async function run(view, o, action, data, done, btn, next) {
    try {
      const r = await api.otAction(o.id, action, data);
      if (done) done();
      toast(`<b>${esc(r.number)}</b> ${esc(r.employeeName)} — ${esc(OT.status[r.status].th)}${next ? ` · ไปคนถัดไป: ${esc(next.n)}` : ''}`);
      if (next) location.hash = '#/ot/' + next.id;
      else await detailPage(view, o.id);
    } catch (ex) { toast('ทำรายการไม่สำเร็จ: ' + esc(ex.message), 'err'); if (btn) btn.disabled = false; }
  }
  function actionModal(view, o, a, btn, next) {
    if (a === 'approve') { btn.disabled = true; return run(view, o, 'approve', {}, null, btn); }
    if (a === 'approveNext') { btn.disabled = true; return run(view, o, 'approve', {}, null, btn, next); }
    const T = {
      reject: ['ไม่อนุมัติโอที', 'เหตุผลที่ไม่อนุมัติ', true, 'ไม่อนุมัติ', 'danger'],
      noshow: ['บันทึก: ลงโอทีแต่ไม่มาทำ', 'เหตุผล / หมายเหตุ (เช่น ลาป่วย, งานเสร็จก่อน)', true, 'บันทึกไม่มาทำ', 'danger'],
      cancel: o.employeeUserId === user().userId ? ['ยกเลิกโอที', 'หมายเหตุ (ถ้ามี)', false, 'ยกเลิกโอที', 'danger']
        : ['ยกเลิกโอที (แทนพนักงาน)', 'เหตุผลที่ยกเลิก (เช่น พนักงานแจ้งไม่สะดวก, งานเลื่อน)', true, 'ยกเลิกโอที', 'danger'],
      confirm: ['ยืนยัน: มาทำโอทีจริง', 'หมายเหตุ (ถ้ามี)', false, 'ยืนยันมาทำจริง', 'primary']
    }[a];
    const m = modal(`<form class="card modal" id="oaf" role="dialog" aria-modal="true" aria-labelledby="oat" novalidate><div class="card-pad form">
      <h2 id="oat" class="full-row" style="margin:0">${esc(T[0])}</h2>
      <div class="muted full-row" style="font-size:14px">${esc(o.employeeName)} · ${esc(d2(o.otDate))} ${esc(OT.timeRange(o.startTime, o.endTime))} · ${OT.fmtH(o.planHours)} ชม.</div>
      ${a === 'cancel' ? '<div class="full-row ot-rule-note">ยกเลิกแล้วกู้คืนไม่ได้ — ถ้าต้องการทำโอทีอีก ต้องลงใหม่และขออนุมัติใหม่</div>' : ''}
      ${a === 'confirm' ? `<div class="field"><label for="aS">เวลาเริ่มจริง</label><input id="aS" type="time" value="${esc(o.startTime)}" step="300"></div>
        <div class="field"><label for="aE">เวลาเลิกจริง</label><input id="aE" type="time" value="${esc(o.endTime)}" step="300"></div>
        <div class="field"><label for="aB">พัก (นาที)</label><input id="aB" type="number" min="0" max="240" step="15" value="${o.breakMin}"></div>
        <div class="field"><label>ชั่วโมงที่ทำจริง</label><div class="ot-total" id="aT"></div></div>` : ''}
      <div class="field full"><label for="aN">${esc(T[1])}${T[2] ? ' <span class="req">*</span>' : ''}</label><textarea id="aN" maxlength="300" style="min-height:70px"></textarea></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button><button type="submit" class="btn ${T[4]}" id="aOk">${esc(T[3])}</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    const calc = () => { const h = OT.hours($('aS').value, $('aE').value, $('aB').value); $('aT').innerHTML = `<b>${OT.fmtH(h)} ชม.</b>${OT.overnight($('aS').value, $('aE').value) ? ' <span class="muted">(ข้ามเที่ยงคืน)</span>' : ''}`; return h; };
    if (a === 'confirm') { ['aS', 'aE', 'aB'].forEach((id) => $(id).addEventListener('input', calc)); calc(); }
    $('oaf').onsubmit = (e) => {
      e.preventDefault();
      const note = $('aN').value.trim();
      if (T[2] && !note) { $('aN').focus(); toast('กรุณาระบุ' + T[1].replace(/ \(.*/, ''), 'err'); return; }
      const data = { note };
      if (a === 'confirm') {
        const h = calc();
        if (!(h > 0 && h <= 16)) { $('aE').focus(); toast('ชั่วโมงที่ทำจริงต้องมากกว่า 0 และไม่เกิน 16 ชั่วโมง', 'err'); return; }
        Object.assign(data, { actualStart: $('aS').value, actualEnd: $('aE').value, actualBreak: Number($('aB').value) || 0 });
      }
      $('aOk').disabled = true;
      run(view, o, a, data, () => m.close(), $('aOk'));
    };
  }

  // ---------- สรุปโอทีบนหน้าภาพรวม (ใช้ใน views/requests.js) ----------
  MFN.views.otSummary = async function () {
    if (!api.listOt || !OT.roles.view.includes(role())) return '';
    const ym = OT.today().slice(0, 7);
    const list = await api.listOt({ from: P.addDays(OT.today(), -60) });
    const mineAct = list.filter(forMe).length;
    const month = list.filter((o) => o.otDate.startsWith(ym) && o.status === 'WORKED').reduce((a, o) => a + Number(o.actualHours || 0), 0);
    const ns = list.filter((o) => o.otDate.startsWith(ym) && o.status === 'NO_SHOW').length;
    const waiting = list.filter((o) => OT.PENDING.includes(o.status)).length;
    return `<div class="card pm-sum" style="margin-bottom:16px"><div class="card-head"><h2>โอที</h2><a href="#/ot">ไปหน้าโอที</a></div>
      <div class="pm-sum-row">
        ${isLead() ? `<a href="#/ot?tab=list&f=action" class="${mineAct ? 'bad' : ''}"><b>${mineAct}</b><span>รอคุณอนุมัติ / ยืนยัน</span></a>`
          : `<a href="#/ot?tab=list&f=pending"><b>${waiting}</b><span>โอทีของฉันที่รออนุมัติ</span></a>`}
        <a href="#/ot?tab=dash"><b>${OT.fmtH(month)}</b><span>ชม. ทำจริงเดือนนี้</span></a>
        <a href="#/ot?tab=dash" class="${ns ? 'bad' : ''}"><b>${ns}</b><span>ลงแต่ไม่มาทำ (เดือนนี้)</span></a></div></div>`;
  };
})();

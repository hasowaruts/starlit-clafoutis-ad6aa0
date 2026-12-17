// หน้าระบบลางาน (#/leave): ปฏิทินวันลา, รายการ/อนุมัติ 3 ขั้น, วันลาคงเหลือ + Export Excel ให้ HR, ตั้งค่าวันหยุด (Admin), หน้ารายละเอียด
(function () {
  const LV = MFN.LEAVE;
  const OT = MFN.OT;
  const st = MFN.state;
  const api = MFN.api;
  const { esc, fmt, toast, modal } = MFN.ui;
  const user = () => st.user;
  const role = () => st.user.role;
  const isLead = () => LV.roles.lead.includes(role());
  const isEmp = () => LV.roles.employee.includes(role());
  const isAdmin = () => role() === 'admin';

  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const DOW = ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'];
  const DOW_FULL = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  const d2 = (s) => { const d = LV.parse(s); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getFullYear() + 543).slice(2)}`; };
  const dLong = (s) => { const d = LV.parse(s); return `${DOW_FULL[d.getDay()]} ${d.getDate()} ${MONTHS_FULL[d.getMonth()]} ${d.getFullYear() + 543}`; };
  const roleName = (r) => (MFN.Status.roles[r] || r);
  const badge = (s) => `<span class="badge tone-${LV.status[s].tone}">${esc(LV.status[s].th)}</span>`;
  const typeBadge = (l) => `<span class="badge plain tone-${(LV.types[l.leaveType] || LV.types.OTHER).tone}">${esc(LV.typeLabel(l))}</span>`;
  const when = (l) => (l.startDate === l.endDate ? d2(l.startDate) + (l.part !== 'FULL' ? ' · ' + LV.parts[l.part] : '') : `${d2(l.startDate)} – ${d2(l.endDate)}`);
  const shortName = (n) => n.replace(/^(ช่าง|วิศวกร|หัวหน้า|ผู้จัดการ|ธุรการ)\s*/, '');
  const forMe = (l) => LV.can('approve', l, user());
  const otBusy = (o) => !['REJECTED', 'CANCELLED', 'NO_SHOW'].includes(o.status);

  // วันหยุดบริษัท 2 ชุด (ส่วนสำนักงาน / ส่วนโรงงาน) — HOL = ชุดของฉันตามบทบาท (โหลดครั้งเดียว — Admin แก้แล้วโหลดใหม่)
  let HOLS = null, HOL = null;
  async function loadHolidays(force) {
    if (!HOLS || force) HOLS = await api.listHolidays();
    const cal = LV.calOf(role());
    HOL = new Map(HOLS.filter((h) => (h.kind || 'office') === cal).map((h) => [h.date, h.name]));
    return HOL;
  }
  const holSet = () => new Set(HOL ? HOL.keys() : []);
  // วันทำงานของฉัน (ช่าง/หัวหน้างาน/ธุรการในตารางกะ = วันเข้ากะ · คนอื่นตามปฏิทินวันหยุด) — โหลดใหม่ทุกครั้งที่เปิดหน้าลางาน
  let WORK = null;
  async function loadWork() {
    if (WORK || !isEmp() || !api.leaveMyWorkdays) return WORK;
    try { WORK = new Set(await api.leaveMyWorkdays(LV.addDays(LV.today(), -10), LV.addDays(LV.today(), LV.MAX_AHEAD + LV.MAX_SPAN))); } catch (e) { WORK = null; }
    return WORK;
  }
  const isWork = (ds) => (WORK ? WORK.has(ds) : LV.isCalWorkday(ds, LV.calOf(role()), holSet()));

  const tabs = () => [['calendar', 'ปฏิทิน'], ['list', 'รายการ / อนุมัติ'], ['balance', 'วันลาคงเหลือ / Export']].concat(isAdmin() ? [['settings', 'ตั้งค่าวันหยุด (สำนักงาน / โรงงาน)']] : []);

  function guideHtml() {
    const steps = [['1', 'ยื่นใบลา', 'พนักงาน', 'กดวันในปฏิทิน หรือปุ่ม "+ ยื่นใบลา" → เลือกประเภท วันที่ เหตุผล → ส่ง'],
      ['2', 'อนุมัติขั้นที่ 1', 'หัวหน้างานซ่อมบำรุง', 'อนุมัติ หรือไม่อนุมัติ (ใส่เหตุผล)'],
      ['3', 'อนุมัติขั้นที่ 2', 'ผู้จัดการแผนก', 'อนุมัติ หรือไม่อนุมัติ'],
      ['4', 'อนุมัติขั้นที่ 3', 'ผู้จัดการฝ่าย', 'อนุมัติครบ = ลาได้']];
    const q = LV.QUOTA_TYPES.map((k) => `${LV.types[k].th} ${LV.types[k].quota}`).join(' · ');
    return `<details class="card ot-guide"><summary><b>ขั้นตอนและกติกาการลา</b><span class="muted"> — กดเพื่อดู</span></summary>
      <ol class="ot-steps lv-steps">${steps.map(([n, t, who, d]) => `<li><span class="ot-step-n">${n}</span>
        <div><div class="row-title">${esc(t)}</div><div class="ot-step-who">${esc(who)}</div><div class="row-sub">${esc(d)}</div></div></li>`).join('')}</ol>
      <ul class="lv-rules">
        <li>นับเฉพาะ<b>วันทำงานของแต่ละคน</b> — ช่าง / หัวหน้างาน / ผู้จัดการแผนก / ธุรการ ที่อยู่ใน<b>ตารางกะ</b> นับเฉพาะวันเข้ากะ (เช้า/ดึก) ·
          ไม่อยู่ในตารางกะ: <b>${esc(LV.CAL.factory)}</b> (หยุดวันอาทิตย์) · วิศวกร / ผู้จัดการฝ่าย: <b>${esc(LV.CAL.office)}</b> (หยุด ส–อา) · ลาครึ่งวัน (เช้า/บ่าย) ได้เมื่อลา 1 วัน = 0.5 วัน</li>
        <li>โควตาต่อปี (ปีของวันเริ่มลา): <b>${esc(q)} วัน</b> — ใช้เกินไม่ได้ (นับรวมใบลาที่รออนุมัติ)</li>
        <li><b>ลาป่วย</b> ยื่นย้อนหลังได้ไม่เกิน 3 วัน · ตั้งแต่ ${LV.CERT_DAYS} วันขึ้นไปต้องแนบใบรับรองแพทย์ · <b>ลากิจ</b> ล่วงหน้า 1 วัน · <b>ลาพักร้อน</b> ล่วงหน้า 3 วัน · ลาอื่นๆ ล่วงหน้า 1 วัน</li>
        <li>หัวหน้างานลาเอง → ข้ามขั้นที่ 1 · ผู้จัดการแผนกลาเอง → ข้ามขั้นที่ 1–2 · อนุมัติใบลาของตัวเองไม่ได้ · ยกเลิกได้ก่อนถึงวันลา (คืนโควตาทันที)</li>
      </ul></details>`;
  }

  MFN.views.leave = async function (view, parts, query) {
    if (parts[1]) return detailPage(view, parts[1]);
    const T = tabs();
    const tab = T.some((t) => t[0] === query.get('tab')) ? query.get('tab') : 'calendar';
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const y = new Date().getFullYear();
    WORK = null;
    const [list] = await Promise.all([api.listLeave({ from: `${y - 1}-01-01` }), loadHolidays(), loadWork()]);
    if (!live()) return;
    const mine = list.filter(forMe);
    view.innerHTML = `
      <div class="page-head"><div><h1>ลางาน</h1>
        <p class="muted">ยื่นใบลา → อนุมัติ 3 ขั้น (หัวหน้างาน → ผู้จัดการแผนก → ผู้จัดการฝ่าย) · นับวันลาคงเหลืออัตโนมัติ</p></div>
        ${isEmp() ? '<button type="button" class="btn primary" id="lvNew">+ ยื่นใบลา</button>' : ''}</div>
      ${guideHtml()}
      ${mine.length ? `<a class="card ot-alert" href="#/leave?tab=list&f=action"><b>${mine.length}</b> ใบลารอคุณอนุมัติ →</a>` : ''}
      <div class="pm-tabs seg" role="tablist" aria-label="มุมมองลางาน">${T.map(([k, t]) =>
        `<button type="button" role="tab" data-tab="${k}" aria-pressed="${k === tab}" aria-selected="${k === tab}">${t}</button>`).join('')}</div>
      <div id="lvBox"></div>`;
    view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { location.hash = '#/leave?tab=' + b.dataset.tab; }));
    const nb = document.getElementById('lvNew');
    if (nb) nb.onclick = () => openForm(null);
    const box = document.getElementById('lvBox');
    if (tab === 'list') tabList(box, list, query);
    else if (tab === 'balance') await tabBalance(box, list, query);
    else if (tab === 'settings') tabSettings(box, query, view);
    else await tabCalendar(box, list, query);
  };

  // ---------- แท็บ: ปฏิทิน ----------
  async function tabCalendar(box, list, query) {
    const ym = /^\d{4}-\d{2}$/.test(query.get('m') || '') ? query.get('m') : LV.today().slice(0, 7);
    const [y, mo] = ym.split('-').map(Number);
    const first = `${ym}-01`, last = OT.ymd(new Date(y, mo, 0));
    const prev = OT.ymd(new Date(y, mo - 2, 1)).slice(0, 7), next = OT.ymd(new Date(y, mo, 1)).slice(0, 7);
    const shown = list.filter((l) => LV.ACTIVE.includes(l.status) && LV.overlaps(l, first, last));
    // วันลาจริงของแต่ละใบ (เฉพาะวันทำงานของผู้ลา ตามตารางกะ / ปฏิทินวันหยุด)
    let dmap = null;
    if (shown.length && api.leaveDates) { try { dmap = await api.leaveDates(first, last); } catch (e) { dmap = null; } }
    const daySet = new Map(shown.map((l) => [l.id, new Set(dmap && dmap.get(l.id) ? dmap.get(l.id) : LV.dates(l.startDate, l.endDate).filter(isWork))]));
    const lo = LV.addDays(LV.today(), -3), hi = LV.addDays(LV.today(), LV.MAX_AHEAD);
    const canAdd = (ds) => isEmp() && ds >= lo && ds <= hi && isWork(ds);
    const on = (ds) => shown.filter((l) => daySet.get(l.id).has(ds));
    const chip = (l) => `<a class="cal-chip ot-chip tone-${LV.types[l.leaveType].tone} ${LV.PENDING.includes(l.status) ? 'lv-pend' : ''}" href="#/leave/${esc(l.id)}"
      title="${esc(`${l.employeeName} · ${LV.typeLabel(l)} · ${LV.status[l.status].th}`)}">${esc(isLead() ? shortName(l.employeeName) : LV.types[l.leaveType].th)}${l.part !== 'FULL' ? ' ½' : ''}</a>`;
    let cells = '';
    const startPad = (LV.parse(first).getDay() + 6) % 7;
    for (let i = 0; i < startPad; i++) cells += '<div class="cal-day out"></div>';
    for (let d = 1; d <= Number(last.slice(8)); d++) {
      const ds = `${ym}-${String(d).padStart(2, '0')}`;
      const items = on(ds);
      const sun = LV.parse(ds).getDay() === 0, h = HOL.get(ds);
      cells += `<div class="cal-day ${ds === LV.today() ? 'today' : ''} ${canAdd(ds) ? 'ot-add' : ''} ${sun ? 'sun' : ''} ${h ? 'lv-holday' : ''}" data-day="${ds}"
        ${canAdd(ds) ? `tabindex="0" role="button" aria-label="ยื่นลาวันที่ ${esc(dLong(ds))}"` : ''}>
        <div class="cal-n"><span>${d}</span>${items.length && isLead() ? `<span class="cal-pct now">${items.length} คน</span>` : canAdd(ds) ? '<span class="ot-plus" aria-hidden="true">+</span>' : ''}</div>
        ${h ? `<div class="lv-hol" title="${esc(h)}">${esc(h)}</div>` : ''}
        ${items.map(chip).join('')}
        ${items.length ? `<div class="ot-dots" aria-hidden="true">${items.slice(0, 3).map((l) => `<i class="tone-${LV.types[l.leaveType].tone}"></i>`).join('')}${items.length > 3 ? `<b>+${items.length - 3}</b>` : ''}</div>` : h ? '<div class="ot-dots" aria-hidden="true"><i class="lv-hdot"></i></div>' : ''}</div>`;
    }
    const days = LV.dates(first, last).filter((ds) => on(ds).length || HOL.has(ds));
    box.innerHTML = `<div class="card">
      <div class="card-head wrap"><div class="cal-nav">
        <a class="btn sm" href="#/leave?tab=calendar&m=${prev}" aria-label="เดือนก่อน">‹</a>
        <h2>${MONTHS_FULL[mo - 1]} ${y + 543}</h2>
        <a class="btn sm" href="#/leave?tab=calendar&m=${next}" aria-label="เดือนถัดไป">›</a></div>
        <span class="muted" style="font-size:13px">${isEmp() ? 'กดที่วันในปฏิทินเพื่อยื่นลา · ' : ''}${isLead() ? 'แสดงวันลาของทุกคน' : 'แสดงวันลาของคุณ'}</span>
        <a class="btn sm" href="#/leave?tab=calendar">เดือนนี้</a></div>
      <div class="card-pad">
        <div class="cal-grid ot-cal">${DOW.map((x) => `<div class="cal-dow">${x}</div>`).join('')}${cells}</div>
        <div class="cal-agenda ot-agenda">${isEmp() ? '<button type="button" class="btn primary" style="width:100%;margin-bottom:10px" data-add-today>+ ยื่นใบลา</button>' : ''}
          ${days.length ? days.map((ds) => `<div class="ag-day" data-agday="${ds}"><div class="ag-date ${ds === LV.today() ? 'today' : ''}"><span>${d2(ds)}${HOL.get(ds) ? ` <span class="lv-hol-in">🎌 ${esc(HOL.get(ds))}</span>` : ''}</span>
              ${canAdd(ds) ? `<button type="button" class="btn sm" data-add-day="${ds}">+ ลาวันนี้</button>` : ''}</div>
            ${on(ds).map((l) => `<a class="ag-item" href="#/leave/${esc(l.id)}"><span class="badge tone-${LV.status[l.status].tone}">${esc(LV.status[l.status].short)}</span>
              <span><b>${esc(l.employeeName)}</b><span class="row-sub"> · ${esc(LV.typeLabel(l))}${l.part !== 'FULL' ? ' · ' + LV.parts[l.part] : ''}</span></span></a>`).join('')}</div>`).join('')
          : '<div class="empty">ไม่มีวันลาในเดือนนี้</div>'}</div>
        <ul class="pm-legend lv-legend">${['SICK', 'PERSONAL', 'VACATION', 'OTHER'].map((k) => `<li><span class="cal-chip ot-chip tone-${LV.types[k].tone}">${k === 'OTHER' ? 'ลาประเภทอื่น' : esc(LV.types[k].th)}</span></li>`).join('')}
          <li><span class="cal-chip ot-chip tone-gray lv-pend">เส้นประ = รออนุมัติ</span></li><li><span class="lv-hol">${esc(LV.CAL[LV.calOf(role())])}</span></li></ul>
      </div></div>`;
    box.querySelectorAll('.cal-day.ot-add').forEach((c) => {
      c.addEventListener('click', (e) => { if (!e.target.closest('a')) openForm(c.dataset.day); });
      c.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === c) { e.preventDefault(); openForm(c.dataset.day); } });
    });
    const mobile = () => matchMedia('(max-width: 680px)').matches;
    box.querySelectorAll('.cal-day[data-day]').forEach((c) => {
      const ag = box.querySelector(`[data-agday="${c.dataset.day}"]`);
      if (!ag) return;
      c.classList.add('ot-has');
      c.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        if (c.classList.contains('ot-add') && !mobile()) return;
        e.stopImmediatePropagation();
        ag.scrollIntoView({ behavior: 'smooth', block: 'center' });
        ag.classList.remove('ot-flash'); void ag.offsetWidth; ag.classList.add('ot-flash');
      }, true);
    });
    box.querySelectorAll('[data-add-day]').forEach((b) => b.addEventListener('click', () => openForm(b.dataset.addDay)));
    const at = box.querySelector('[data-add-today]');
    if (at) at.onclick = () => openForm(null);
  }

  // ---------- ฟอร์มยื่นใบลา ----------
  async function openForm(date) {
    if (!isEmp()) return;
    await Promise.all([loadHolidays(), loadWork()]);
    let ds = date && date >= LV.addDays(LV.today(), -3) ? date : LV.addDays(LV.today(), 1);
    if (!date) { for (let i = 0; i < 14 && !isWork(ds); i++) ds = LV.addDays(ds, 1); }   // ค่าเริ่มต้น = วันทำงานถัดไปของฉัน
    const m = modal(`<form class="card modal modal-wide" id="lvForm" role="dialog" aria-modal="true" aria-labelledby="lvT" novalidate><div class="card-pad form">
      <h2 id="lvT" class="full-row" style="margin:0">ยื่นใบลา</h2>
      <div class="field"><label for="lType">ประเภทการลา <span class="req">*</span></label>
        <select id="lType">${Object.entries(LV.types).map(([k, v]) => `<option value="${k}" ${k === (ds < LV.today() ? 'SICK' : 'PERSONAL') ? 'selected' : ''}>${esc(v.th)}${v.quota ? ` (${v.quota} วัน/ปี)` : ''}</option>`).join('')}</select>
        <div class="hint" id="lRule"></div></div>
      <div class="field" id="lOtherBox" hidden><label for="lOther">ระบุประเภทการลา <span class="req">*</span></label><input id="lOther" maxlength="80" placeholder="เช่น ลาไปงานศพญาติ"></div>
      <div class="field"><label for="lStart">วันเริ่มลา <span class="req">*</span></label><input id="lStart" type="date" value="${esc(ds)}">
        <div class="hint" id="lStartTxt"></div></div>
      <div class="field"><label for="lEnd">ถึงวันที่ <span class="req">*</span></label><input id="lEnd" type="date" value="${esc(ds)}">
        <div class="hint" id="lEndTxt"></div></div>
      <div class="field full" id="lPartBox"><label>ช่วงเวลา</label>
        <div class="seg lv-part" role="radiogroup">${Object.entries(LV.parts).map(([k, v]) => `<label><input type="radio" name="lPart" value="${k}" ${k === 'FULL' ? 'checked' : ''}> ${esc(v)}</label>`).join('')}</div></div>
      <div class="field full"><label>จำนวนวันลา</label><div class="ot-total lv-total" id="lTotal" aria-live="polite"></div></div>
      <div class="field full" id="lWarn" hidden></div>
      <div class="field full"><label for="lReason">เหตุผลการลา <span class="req">*</span></label>
        <textarea id="lReason" maxlength="500" style="min-height:80px" placeholder="เช่น ไข้หวัด ไปพบแพทย์ / ไปติดต่อราชการ / พาครอบครัวไปต่างจังหวัด"></textarea></div>
      <div class="field full"><label>เอกสารแนบ <span id="lCertReq"></span></label>
        <div class="dropzone" id="lDrop" tabindex="0" role="button">แตะเพื่อถ่าย/เลือกรูปเอกสาร เช่น ใบรับรองแพทย์ (สูงสุด ${LV.MAX_FILES} รูป)</div>
        <input type="file" id="lFiles" accept="image/*" multiple hidden>
        <div class="thumbs" id="lThumbs"></div></div>
      <p class="row-sub full-row" style="margin:0">${role() === 'supervisor' ? 'คุณเป็นหัวหน้างาน — ข้ามขั้นที่ 1 ไปรอผู้จัดการแผนกอนุมัติ' : role() === 'manager' ? 'คุณเป็นผู้จัดการแผนก — ไปรอผู้จัดการฝ่ายอนุมัติโดยตรง' : 'หลังส่ง: หัวหน้างาน → ผู้จัดการแผนก → ผู้จัดการฝ่าย อนุมัติตามลำดับ'}</p>
      </div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="lSave">ส่งใบลา</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    const photos = MFN.ui.photoPicker({ drop: $('lDrop'), input: $('lFiles'), thumbs: $('lThumbs'), max: LV.MAX_FILES });
    const workIn = (s, e) => (s && e >= s ? LV.dates(s, e).filter(isWork) : []);
    // ข้อมูลประกอบ: วันลาคงเหลือของฉัน + โอทีของฉัน (เตือนเมื่อชนกัน)
    const bal = {}; let myOt = [];
    const extras = Promise.all([
      api.leaveBalances(new Date().getFullYear()).then((rows) => rows.filter((r) => r.userId === user().userId).forEach((r) => { bal[r.leaveType] = r; })).catch(() => {}),
      MFN.ui.can('ot') && api.listOt ? api.listOt({ from: LV.addDays(LV.today(), -3) }).then((l) => { myOt = l.filter((o) => o.employeeUserId === user().userId && otBusy(o)); }).catch(() => {}) : null
    ]);
    const val = () => {
      const type = $('lType').value, s = $('lStart').value, e = $('lEnd').value || s;
      const single = s && s === e;
      const part = single ? (document.querySelector('[name=lPart]:checked') || {}).value || 'FULL' : 'FULL';
      return { type, s, e, part, n: workIn(s, e).length * (part === 'FULL' ? 1 : 0.5) };
    };
    const calc = () => {
      const v = val(), T = LV.types[v.type];
      $('lOtherBox').hidden = v.type !== 'OTHER';
      $('lStart').min = LV.earliest(v.type); $('lStart').max = LV.addDays(LV.today(), LV.MAX_AHEAD);
      $('lEnd').min = v.s || LV.earliest(v.type);
      $('lRule').textContent = T.ahead < 0 ? 'ยื่นย้อนหลังได้ไม่เกิน 3 วัน' + (v.type === 'SICK' ? ` · ตั้งแต่ ${LV.CERT_DAYS} วันต้องแนบใบรับรองแพทย์` : '') : `ต้องยื่นล่วงหน้าอย่างน้อย ${T.ahead} วัน (ลาได้ตั้งแต่ ${d2(LV.earliest(v.type))})`;
      $('lStartTxt').textContent = v.s ? dLong(v.s) : '';
      $('lEndTxt').textContent = v.e ? dLong(v.e) : '';
      $('lPartBox').hidden = !(v.s && v.s === v.e);
      const b = bal[v.type];
      const left = b ? b.quota - b.approved - b.pending : null;
      const bad = v.n <= 0 || (left != null && v.n > left);
      const skipped = v.s && v.e >= v.s ? LV.dates(v.s, v.e).length - workIn(v.s, v.e).length : 0;
      $('lTotal').innerHTML = !v.s || v.e < v.s ? '<span class="bad">เลือกวันที่ให้ถูกต้อง</span>'
        : `<b class="${bad ? 'bad' : ''}">${LV.fmtD(v.n)} วัน</b>${skipped ? ` <span class="muted">(ไม่นับวันหยุดของคุณ ${skipped} วัน — ตามตารางกะ / ${esc(LV.CAL[LV.calOf(role())])})</span>` : ''}${v.n <= 0 ? ' <span class="bad">ช่วงที่เลือกเป็นวันหยุดทั้งหมด</span>' : ''}
          ${b ? `<span class="lv-left ${left - v.n < 0 ? 'bad' : ''}">${esc(T.th)}คงเหลือ <b>${LV.fmtD(left)}</b> จาก ${LV.fmtD(b.quota)} วัน → หลังลาเหลือ <b>${LV.fmtD(left - v.n)}</b> วัน${b.pending ? ` (รออนุมัติ ${LV.fmtD(b.pending)} วัน)` : ''}</span>` : ''}`;
      $('lCertReq').innerHTML = LV.needsCert(v.type, v.n) ? '<span class="req">* ใบรับรองแพทย์ (ลาป่วยตั้งแต่ 3 วัน)</span>' : '<span class="muted">(ถ้ามี)</span>';
      const ots = v.s && v.e >= v.s ? myOt.filter((o) => o.otDate >= v.s && o.otDate <= v.e) : [];
      $('lWarn').hidden = !ots.length;
      $('lWarn').innerHTML = ots.length ? `<div class="lv-warn">⚠️ คุณมีโอทีในช่วงนี้ ${ots.length} รายการ: ${ots.map((o) => `${esc(d2(o.otDate))} ${esc(OT.timeRange(o.startTime, o.endTime))} (${esc(OT.status[o.status].short)})`).join(', ')} — ถ้าลาแล้วอย่าลืมยกเลิกโอที</div>` : '';
      return v;
    };
    ['lType', 'lStart', 'lEnd'].forEach((id) => $(id).addEventListener('input', () => {
      if (id === 'lStart' && $('lEnd').value < $('lStart').value) $('lEnd').value = $('lStart').value;
      calc();
    }));
    document.querySelectorAll('[name=lPart]').forEach((r) => r.addEventListener('change', calc));
    calc();
    extras.then(calc);
    $('lvForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const v = calc();
      const d = { leaveType: v.type, typeOther: $('lOther').value.trim(), startDate: v.s, endDate: v.e, part: v.part, reason: $('lReason').value.trim(), attachments: photos.list() };
      const b = bal[v.type], left = b ? b.quota - b.approved - b.pending : null;
      const err = !v.s ? ['lStart', 'กรุณาเลือกวันเริ่มลา'] : v.e < v.s ? ['lEnd', 'วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา']
        : v.s < LV.earliest(v.type) ? ['lStart', $('lRule').textContent] : v.n <= 0 ? ['lStart', 'ช่วงที่เลือกเป็นวันหยุดทั้งหมด']
        : left != null && v.n > left ? ['lEnd', `${LV.types[v.type].th}คงเหลือ ${LV.fmtD(left)} วัน — ลา ${LV.fmtD(v.n)} วันไม่ได้`]
        : v.type === 'OTHER' && !d.typeOther ? ['lOther', 'กรุณาระบุประเภทการลา'] : d.reason.length < 3 ? ['lReason', 'กรุณาระบุเหตุผลการลา']
        : photos.busy() ? ['lDrop', 'รอรูปอัปโหลดให้เสร็จก่อน'] : LV.needsCert(v.type, v.n) && !d.attachments.length ? ['lDrop', 'ลาป่วยตั้งแต่ 3 วันขึ้นไป ต้องแนบใบรับรองแพทย์'] : null;
      if (err) { $(err[0]).focus(); toast(err[1], 'err'); return; }
      const btn = $('lSave'); btn.disabled = true; btn.textContent = 'กำลังส่ง…';
      try {
        const l = await api.leaveCreate(d);
        m.close();
        toast(`ยื่นใบลา <b>${esc(l.number)}</b> แล้ว (${LV.fmtD(l.days)} วัน) — ${esc(LV.waitText(l))}`);
        MFN.app.refreshBadges && MFN.app.refreshBadges();
        if (location.hash.startsWith('#/leave?') || location.hash === '#/leave') MFN.app.route(); else location.hash = '#/leave';
      } catch (ex) { toast('ยื่นใบลาไม่สำเร็จ: ' + esc(ex.message), 'err'); btn.disabled = false; btn.textContent = 'ส่งใบลา'; }
    };
  }

  // ---------- แท็บ: รายการ / อนุมัติ ----------
  const FILTERS = [['action', 'รอฉันอนุมัติ'], ['pending', 'รออนุมัติ (ทุกขั้น)'], ['upcoming', 'อนุมัติแล้ว รอวันลา'], ['approved', 'อนุมัติแล้ว (ทั้งหมด)'],
    ['closed', 'ไม่อนุมัติ / ยกเลิก'], ['all', 'ทั้งหมด']];
  const listFilter = { f: '', q: '', t: '' };
  // คนอื่นที่ลาในช่วงเดียวกัน (เฉพาะใบลาที่ยังมีผล)
  const clash = (l, list) => list.filter((x) => x.id !== l.id && x.employeeUserId !== l.employeeUserId && LV.ACTIVE.includes(x.status) && LV.overlaps(x, l.startDate, l.endDate));
  function tabList(box, list, query) {
    const F = listFilter;
    if (query.get('f')) F.f = query.get('f');
    if (!F.f || (F.f === 'action' && !isLead())) F.f = isLead() && list.some(forMe) ? 'action' : 'all';
    const match = (l) => {
      const ok = { action: forMe(l), pending: LV.PENDING.includes(l.status), upcoming: l.status === 'APPROVED' && !LV.started(l), approved: l.status === 'APPROVED',
        closed: ['REJECTED', 'CANCELLED'].includes(l.status), all: true }[F.f];
      if (!ok || (F.t && l.leaveType !== F.t)) return false;
      if (F.q) { const q = F.q.toLowerCase(); if (![l.number, l.employeeName, l.reason, LV.typeLabel(l)].join(' ').toLowerCase().includes(q)) return false; }
      return true;
    };
    box.innerHTML = `<div class="card">
      <div class="filters"><input type="search" id="lq" placeholder="ค้นหา เลขที่ / ชื่อ / เหตุผล" value="${esc(F.q)}" style="flex:1;min-width:180px">
        <select id="lt" aria-label="ประเภทการลา"><option value="">ทุกประเภท</option>${Object.entries(LV.types).map(([k, v]) => `<option value="${k}" ${k === F.t ? 'selected' : ''}>${esc(v.th)}</option>`).join('')}</select>
        <select id="lf" aria-label="กรองสถานะ">${FILTERS.filter(([k]) => k !== 'action' || isLead()).map(([k, t]) => `<option value="${k}" ${k === F.f ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div id="lvList"></div></div>`;
    const draw = () => {
      const asc = ['action', 'pending', 'upcoming'].includes(F.f);
      const rows = list.filter(match).sort((a, b) => (asc ? a.startDate.localeCompare(b.startDate) : b.startDate.localeCompare(a.startDate)));
      document.getElementById('lvList').innerHTML = rows.length ? `<div style="overflow-x:auto"><table class="ot-table lv-table">
        <thead><tr><th>วันที่ลา</th>${isLead() ? '<th>พนักงาน</th>' : ''}<th>ประเภท</th><th class="n">วัน</th><th>สถานะ</th><th></th></tr></thead>
        <tbody>${rows.map((l) => { const c = isLead() && LV.ACTIVE.includes(l.status) ? clash(l, list) : []; return `<tr data-lv="${esc(l.id)}">
          <td><div class="row-title">${esc(when(l))}</div><div class="row-sub"><span class="mono">${esc(l.number)}</span>${l.attachments.length ? ' · 📎' : ''}</div></td>
          ${isLead() ? `<td><div>${esc(l.employeeName)}</div><div class="row-sub">${esc(roleName(l.employeeRole))}</div></td>` : ''}
          <td>${typeBadge(l)}<div class="ot-detail row-sub">${esc(l.reason)}</div></td>
          <td class="n"><b>${LV.fmtD(l.days)}</b></td>
          <td>${badge(l.status)}${c.length ? ` <span class="badge plain tone-red" title="${esc(c.map((x) => x.employeeName).join(', '))}">ลาชน ${c.length} คน</span>` : ''}</td>
          <td class="nowrap">${forMe(l) ? `<button type="button" class="btn sm primary" data-approve="${esc(l.id)}">✓ อนุมัติ</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`
        : '<div class="empty">ไม่มีใบลาตามเงื่อนไข</div>';
    };
    document.getElementById('lq').addEventListener('input', (e) => { F.q = e.target.value.trim(); draw(); });
    document.getElementById('lt').addEventListener('change', (e) => { F.t = e.target.value; draw(); });
    document.getElementById('lf').addEventListener('change', (e) => { F.f = e.target.value; history.replaceState(null, '', `#/leave?tab=list&f=${F.f}`); draw(); });
    document.getElementById('lvList').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-approve]');
      if (b) {
        b.disabled = true;
        try {
          const l = await api.leaveAction(b.dataset.approve, 'approve', {});
          toast(`<b>${esc(l.number)}</b> อนุมัติแล้ว — ${esc(LV.waitText(l))}`);
          const i = list.findIndex((x) => x.id === l.id); if (i >= 0) list[i] = l;
          MFN.app.refreshBadges && MFN.app.refreshBadges();
          draw();
        } catch (ex) { toast('อนุมัติไม่สำเร็จ: ' + esc(ex.message), 'err'); b.disabled = false; }
        return;
      }
      if (e.target.closest('a, button')) return;
      const tr = e.target.closest('tr[data-lv]');
      if (tr) location.hash = '#/leave/' + tr.dataset.lv;
    });
    draw();
  }

  // ---------- แท็บ: วันลาคงเหลือ + Export Excel ให้ HR ----------
  const balFilter = { y: 0, m: 'all' };
  // วันลาแยกตามเดือน (ใบลาข้ามเดือน → แบ่งตามวันทำงานของผู้ลาในแต่ละเดือน: ตารางกะ / ปฏิทินวันหยุด)
  function daysByMonth(l, dmap) {
    const out = {};
    const list = dmap && dmap.get(l.id) ? dmap.get(l.id) : LV.dates(l.startDate, l.endDate).filter((d) => LV.isCalWorkday(d, LV.calOf(l.employeeRole), holSet()));
    list.forEach((d) => { const k = d.slice(0, 7); out[k] = (out[k] || 0) + (l.part !== 'FULL' ? 0.5 : 1); });
    return out;
  }
  async function tabBalance(box, list, query) {
    const F = balFilter;
    const yNow = new Date().getFullYear();
    F.y = Number(query.get('y')) || F.y || yNow;
    box.innerHTML = MFN.ui.loadingHtml;
    const [rows, dmap] = await Promise.all([api.leaveBalances(F.y),
      api.leaveDates ? api.leaveDates(`${F.y}-01-01`, `${F.y}-12-31`).catch(() => null) : null]);
    const hol = dmap;
    const people = [...new Map(rows.map((r) => [r.userId, { userId: r.userId, name: r.name, role: r.role }])).values()];
    const cell = (uid, t) => rows.find((r) => r.userId === uid && r.leaveType === t) || { quota: LV.types[t].quota, approved: 0, pending: 0 };
    const yearList = list.filter((l) => Number(l.startDate.slice(0, 4)) === F.y);
    const otherDays = (uid) => yearList.filter((l) => l.employeeUserId === uid && l.status === 'APPROVED' && !LV.QUOTA_TYPES.includes(l.leaveType)).reduce((a, l) => a + Number(l.days), 0);
    const cellHtml = (p, t) => {
      const c = cell(p.userId, t), left = c.quota - c.approved - c.pending;
      return `<td class="n lv-bal-c" data-label="${esc(LV.types[t].th)}"><b class="${left <= 0 ? 'bad' : ''}">${LV.fmtD(left)}</b><span class="muted"> / ${LV.fmtD(c.quota)}</span>
        <div class="row-sub">ใช้ ${LV.fmtD(c.approved)}${c.pending ? ` · รอ ${LV.fmtD(c.pending)}` : ''}</div>
        ${isAdmin() ? `<button type="button" class="btn sm lv-q" data-q="${esc(p.userId)}|${t}" title="แก้โควตา">✎ โควตา</button>` : ''}</td>`;
    };
    const months = ['all'].concat(Array.from({ length: 12 }, (_, i) => `${F.y}-${String(i + 1).padStart(2, '0')}`));
    box.innerHTML = `
      <div class="filters card report-filters">
        <label class="flt"><span>ปี</span><select id="by">${[yNow + 1, yNow, yNow - 1].map((y) => `<option value="${y}" ${y === F.y ? 'selected' : ''}>${y + 543}</option>`).join('')}</select></label>
        <label class="flt"><span>เดือน (สำหรับ Export)</span><select id="bm">${months.map((m) => `<option value="${m}" ${m === F.m ? 'selected' : ''}>${m === 'all' ? 'ทั้งปี' : MONTHS_FULL[Number(m.slice(5)) - 1]}</option>`).join('')}</select></label>
        <button type="button" class="btn primary" id="bx" style="margin-left:auto;align-self:flex-end">⬇ Export Excel ให้ HR</button>
      </div>
      <section class="card"><div class="card-head"><h2>วันลาคงเหลือ ปี ${F.y + 543}</h2><span class="muted" style="font-size:13px">ตัวใหญ่ = คงเหลือ / โควตา · ใช้ = อนุมัติแล้ว · รอ = รออนุมัติ</span></div>
        ${people.length ? `<div style="overflow-x:auto"><table class="num-table wide ot-people lv-bal"><thead><tr><th>พนักงาน</th>${LV.QUOTA_TYPES.map((t) => `<th class="n">${esc(LV.types[t].th)}</th>`).join('')}<th class="n">ลาอื่นๆ (อนุมัติ)</th></tr></thead>
          <tbody>${people.map((p) => `<tr><td class="who">${esc(p.name)}<div class="row-sub">${esc(roleName(p.role))}</div></td>${LV.QUOTA_TYPES.map((t) => cellHtml(p, t)).join('')}
            <td class="n" data-label="ลาอื่นๆ">${LV.fmtD(otherDays(p.userId))} วัน</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">ไม่มีข้อมูล</div>'}
        <div class="card-pad row-sub">โควตาค่าเริ่มต้น: ${LV.QUOTA_TYPES.map((t) => `${LV.types[t].th} ${LV.types[t].quota} วัน`).join(' · ')} ต่อปี${isAdmin() ? ' — Admin กด ✎ เพื่อแก้โควตารายคน (เว้นว่าง = กลับไปใช้ค่าเริ่มต้น)' : ''}</div></section>`;
    document.getElementById('by').onchange = (e) => { F.y = Number(e.target.value); location.hash = `#/leave?tab=balance&y=${F.y}`; };
    document.getElementById('bm').onchange = (e) => { F.m = e.target.value; };
    box.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', async () => {
      const [uid, t] = b.dataset.q.split('|');
      const p = people.find((x) => x.userId === uid), c = cell(uid, t);
      const v = prompt(`โควตา${LV.types[t].th} ปี ${F.y + 543} ของ ${p.name} (วัน)\nเว้นว่าง = ใช้ค่าเริ่มต้น ${LV.types[t].quota} วัน`, String(c.quota));
      if (v === null) return;
      const days = v.trim() === '' ? null : Number(v);
      if (days != null && !(days >= 0 && days <= 365)) return toast('โควตาต้องเป็นตัวเลข 0–365 วัน', 'err');
      try { await api.leaveSetQuota(uid, F.y, t, days); toast('บันทึกโควตาแล้ว'); tabBalance(box, list, query); } catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    }));
    document.getElementById('bx').onclick = async () => {
      const inM = (l) => F.m === 'all' || daysByMonth(l, hol)[F.m];
      const det = yearList.filter((l) => inM(l)).sort((a, b) => a.startDate.localeCompare(b.startDate));
      const lastBy = (l) => { const x = [...l.log].reverse().find((g) => /อนุมัติ|ไม่อนุมัติ/.test(g.action)); return x ? `${x.by} (${x.action})` : ''; };
      const sum = people.map((p) => {
        const o = { 'รหัสผู้ใช้': p.userId, 'พนักงาน': p.name, 'ตำแหน่ง': roleName(p.role) };
        LV.QUOTA_TYPES.forEach((t) => { const c = cell(p.userId, t); const th = LV.types[t].th;
          Object.assign(o, { [`${th} โควตา`]: c.quota, [`${th} อนุมัติแล้ว`]: c.approved, [`${th} รออนุมัติ`]: c.pending, [`${th} คงเหลือ`]: c.quota - c.approved - c.pending }); });
        o['ลาอื่นๆ อนุมัติแล้ว'] = otherDays(p.userId);
        return o;
      });
      const monthly = [];
      people.forEach((p) => {
        const byM = {};
        yearList.filter((l) => l.employeeUserId === p.userId && l.status === 'APPROVED').forEach((l) => Object.entries(daysByMonth(l, hol)).forEach(([mk, n]) => {
          if (F.m !== 'all' && mk !== F.m) return;
          const k = mk + '|' + LV.typeLabel(l); byM[k] = (byM[k] || 0) + n;
        }));
        Object.entries(byM).sort().forEach(([k, n]) => { const [mk, t] = k.split('|'); monthly.push({ 'เดือน': `${MONTHS_FULL[Number(mk.slice(5)) - 1]} ${Number(mk.slice(0, 4)) + 543}`, 'รหัสผู้ใช้': p.userId, 'พนักงาน': p.name, 'ประเภทการลา': t, 'จำนวนวัน (อนุมัติแล้ว)': n }); });
      });
      const detail = det.map((l) => ({ 'เลขที่': l.number, 'รหัสผู้ใช้': l.employeeUserId, 'พนักงาน': l.employeeName, 'ตำแหน่ง': roleName(l.employeeRole), 'ประเภทการลา': LV.typeLabel(l),
        'วันเริ่ม': l.startDate, 'ถึงวันที่': l.endDate, 'ช่วงเวลา': LV.parts[l.part], 'จำนวนวัน': Number(l.days), 'เหตุผล': l.reason, 'เอกสารแนบ': l.attachments.length ? l.attachments.length + ' รูป' : '',
        'สถานะ': LV.status[l.status].th, 'อนุมัติ/ไม่อนุมัติล่าสุดโดย': lastBy(l), 'ยื่นเมื่อ': fmt(l.createdAt) }));
      const tag = F.m === 'all' ? String(F.y) : F.m;
      try {
        await MFN.STOCK.exportXlsx(`leave-${tag}.xlsx`, [
          { name: 'สรุปวันลาคงเหลือ', rows: sum, widths: [12, 24, 14].concat(Array(LV.QUOTA_TYPES.length * 4).fill(11), [14]) },
          { name: 'สรุปรายเดือน', rows: monthly, widths: [16, 12, 24, 22, 16] },
          { name: 'รายการใบลา', rows: detail, widths: [14, 12, 24, 14, 20, 12, 12, 12, 9, 40, 10, 22, 36, 18] }
        ]);
      } catch (ex) { toast('Export ไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    };
  }

  // ---------- แท็บ: ตั้งค่าวันหยุดบริษัท (Admin) ----------
  function tabSettings(box, query, view) {
    const y = Number(query.get('y')) || new Date().getFullYear();
    const kind = query.get('k') === 'office' ? 'office' : 'factory';
    const items = (HOLS || []).filter((h) => (h.kind || 'office') === kind && h.date.startsWith(String(y))).map((h) => [h.date, h.name]).sort();
    const other = kind === 'office' ? 'factory' : 'office';
    box.innerHTML = `<section class="card"><div class="card-head wrap"><h2>${esc(LV.CAL[kind])} ปี ${y + 543}</h2>
        <div class="seg" role="group" aria-label="ชุดวันหยุด">${['factory', 'office'].map((k) => `<a class="btn sm ${k === kind ? 'primary' : ''}" href="#/leave?tab=settings&y=${y}&k=${k}" aria-pressed="${k === kind}">${esc(LV.CAL[k])}</a>`).join('')}</div>
        <div class="cal-nav"><a class="btn sm" href="#/leave?tab=settings&y=${y - 1}&k=${kind}">‹ ${y + 542}</a><a class="btn sm" href="#/leave?tab=settings&y=${y + 1}&k=${kind}">${y + 544} ›</a></div></div>
      <div class="card-pad row-sub" style="padding-bottom:0">${kind === 'factory'
        ? 'ใช้กับ ช่าง / หัวหน้างาน / ผู้จัดการแผนก / ธุรการ / ช่างฝึกงาน (หยุดวันอาทิตย์) · ในตารางกะ: <b>ทีมกะเช้าหยุดวันเหล่านี้อัตโนมัติ</b> (ถ้าไฟล์ตารางกะ/หัวหน้างานไม่ได้กำหนดเป็นอย่างอื่น) — ทีมสลับกะทำงานตามรอบ'
        : 'ใช้กับ วิศวกร และผู้จัดการฝ่าย (หยุดวันเสาร์–อาทิตย์)'} · อีกชุด: <a href="#/leave?tab=settings&y=${y}&k=${other}">${esc(LV.CAL[other])}</a></div>
      <form class="card-pad lv-hol-form" id="hf"><label class="flt"><span>วันที่</span><input type="date" id="hd" required min="${y}-01-01" max="${y}-12-31"></label>
        <label class="flt" style="flex:1"><span>ชื่อวันหยุด</span><input id="hn" maxlength="80" required placeholder="เช่น วันสงกรานต์"></label>
        <button type="submit" class="btn primary">+ เพิ่มวันหยุด</button></form>
      ${items.length ? `<div style="overflow-x:auto"><table class="ot-table"><thead><tr><th>วันที่</th><th>ชื่อวันหยุด</th><th></th></tr></thead>
        <tbody>${items.map(([d, n]) => `<tr><td>${esc(dLong(d))}</td><td>${esc(n)}</td><td class="nowrap"><button type="button" class="btn sm danger" data-del="${d}">ลบ</button></td></tr>`).join('')}</tbody></table></div>`
        : `<div class="empty">ยังไม่มี${esc(LV.CAL[kind])}ในปีนี้</div>`}
      <div class="card-pad row-sub">วันหยุดไม่นับเป็นวันลา · การแก้วันหยุดมีผลกับใบลาที่ยื่น<b>หลังจากนี้</b> (ใบลาเดิมคงจำนวนวันตามที่อนุมัติไว้)</div></section>`;
    const reload = async () => { await loadHolidays(true); tabSettings(box, query, view); };
    document.getElementById('hf').onsubmit = async (e) => {
      e.preventDefault();
      const d = document.getElementById('hd').value, n = document.getElementById('hn').value.trim();
      if (!d || !n) return toast('กรุณาระบุวันที่และชื่อวันหยุด', 'err');
      try { await api.saveHoliday(d, n, kind); toast(`เพิ่ม${esc(LV.CAL[kind])}แล้ว`); reload(); } catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    };
    box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm(`ลบ${LV.CAL[kind]} ${dLong(b.dataset.del)}?`)) return;
      try { await api.deleteHoliday(b.dataset.del, kind); toast('ลบวันหยุดแล้ว'); reload(); } catch (ex) { toast('ลบไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    }));
  }

  // ---------- หน้ารายละเอียดใบลา ----------
  async function detailPage(view, id) {
    const live = MFN.app.current();
    if (!view.querySelector('[data-lvpage="' + id + '"]')) MFN.ui.showLoading(view);
    const l = await api.getLeave(id);
    await loadHolidays();
    // ผู้อนุมัติ: ดูคนที่ลาชนกัน + โอทีของผู้ลาในช่วงนั้น + วันลาคงเหลือ
    let others = [], ots = [], bal = null;
    if (isLead()) {
      const y = Number(l.startDate.slice(0, 4));
      const [ll, oo, bb] = await Promise.all([
        api.listLeave({ from: l.startDate, to: l.endDate }).catch(() => []),
        api.listOt ? api.listOt({ from: l.startDate, to: l.endDate }).catch(() => []) : [],
        LV.QUOTA_TYPES.includes(l.leaveType) ? api.leaveBalances(y).catch(() => []) : []
      ]);
      others = clash(l, ll);
      ots = oo.filter((o) => o.employeeUserId === l.employeeUserId && otBusy(o) && o.otDate >= l.startDate && o.otDate <= l.endDate);
      bal = bb.find((r) => r.userId === l.employeeUserId && r.leaveType === l.leaveType) || null;
    }
    if (!live()) return;
    const logAt = (re) => [...(l.log || [])].reverse().find((g) => re.test(g.action));
    const skip1 = l.employeeRole === 'supervisor' || l.employeeRole === 'manager', skip2 = l.employeeRole === 'manager';
    const order = ['SUBMITTED', 'SUP_APPROVED', 'MGR_APPROVED', 'APPROVED'];
    const idx = order.indexOf(l.status);
    const stopped = ['REJECTED', 'CANCELLED'].includes(l.status);
    const steps = [
      { t: 'ยื่นใบลา', who: 'พนักงาน', h: logAt(/^ยื่นใบลา/) },
      { t: 'อนุมัติขั้นที่ 1', who: 'หัวหน้างาน', h: logAt(/ขั้นที่ 1/), skip: skip1 },
      { t: 'อนุมัติขั้นที่ 2', who: 'ผู้จัดการแผนก', h: logAt(/ขั้นที่ 2/), skip: skip2 },
      { t: 'อนุมัติขั้นที่ 3', who: 'ผู้จัดการฝ่าย', h: logAt(/ขั้นที่ 3/) }
    ].map((s, i) => {
      const cls = s.skip ? 'done' : stopped ? (s.h ? 'done' : '') : i <= idx ? 'done' : i === idx + 1 ? 'current' : '';
      return `<div class="step ${cls}"><div class="dot">${cls === 'done' ? '✓' : i + 1}</div>
        <div class="st-name">${esc(s.t)}</div><div class="st-owner">${esc(s.who)}</div>
        ${s.skip ? '<div class="when">ข้าม (ผู้ลาเป็นผู้อนุมัติขั้นนี้)</div>' : s.h ? `<div class="when">${esc(s.h.by)}<br>${fmt(s.h.at)}</div>` : cls === 'current' ? '<div class="when st-wait">รอดำเนินการ</div>' : ''}</div>`;
    }).join('');
    const acts = [];
    if (LV.can('approve', l, user())) acts.push('<button class="btn primary" data-a="approve">✓ อนุมัติ</button>', '<button class="btn danger" data-a="reject">ไม่อนุมัติ</button>');
    if (LV.can('cancel', l, user())) acts.push('<button class="btn" data-a="cancel">ยกเลิกใบลานี้</button>');
    const left = bal ? bal.quota - bal.approved - bal.pending : null;
    view.innerHTML = `<div data-lvpage="${esc(l.id)}">
      <div class="back-row"><a class="back" href="#/leave?tab=list">← กลับไปรายการใบลา</a><a class="btn sm" href="#/leave?tab=calendar&m=${l.startDate.slice(0, 7)}">📅 กลับไปหน้าปฏิทิน</a></div>
      <div class="page-head"><div><div class="muted mono">${esc(l.number)}</div>
        <div class="detail-title"><h1>${esc(LV.typeLabel(l))} ${LV.fmtD(l.days)} วัน</h1>${badge(l.status)}</div>
        <p class="muted">${esc(l.employeeName)} · ${esc(roleName(l.employeeRole))}</p></div></div>
      <div class="card" style="margin-bottom:16px"><div class="stepper">${steps}</div>
        ${stopped ? `<div class="stopped tone-gray">${esc(LV.status[l.status].th)} — ${esc((logAt(/^(ไม่อนุมัติ|ยกเลิก)/) || {}).note || '')}</div>` : ''}</div>
      ${isLead() && LV.ACTIVE.includes(l.status) && (others.length || ots.length) ? `<div class="card card-pad lv-warn-box" style="margin-bottom:16px"><h2 style="margin:0 0 6px;font-size:15px">⚠️ ข้อควรพิจารณาก่อนอนุมัติ</h2>
        ${others.length ? `<div><b>มีคนลาในช่วงเดียวกัน ${others.length} คน:</b> ${others.map((x) => `<a href="#/leave/${esc(x.id)}">${esc(x.employeeName)}</a> <span class="row-sub">(${esc(LV.typeLabel(x))} ${esc(when(x))} · ${esc(LV.status[x.status].short)})</span>`).join(', ')}</div>` : ''}
        ${ots.length ? `<div style="margin-top:4px"><b>ผู้ลามีโอทีในช่วงนี้ ${ots.length} รายการ:</b> ${ots.map((o) => `<a href="#/ot/${esc(o.id)}">${esc(d2(o.otDate))} ${esc(OT.timeRange(o.startTime, o.endTime))}</a> <span class="row-sub">(${esc(OT.status[o.status].short)})</span>`).join(', ')}</div>` : ''}</div>` : ''}
      <div class="grid grid-2">
        <div class="stack">
          <div class="card card-pad"><dl class="info pm-info" style="margin:0">
            <div><dt>ประเภทการลา</dt><dd>${typeBadge(l)}</dd></div>
            <div><dt>วันที่ลา</dt><dd>${esc(dLong(l.startDate))}${l.endDate !== l.startDate ? `<div class="row-sub">ถึง ${esc(dLong(l.endDate))}</div>` : ''}</dd></div>
            <div><dt>ช่วงเวลา</dt><dd>${esc(LV.parts[l.part])}</dd></div>
            <div><dt>จำนวนวันลา</dt><dd><b>${LV.fmtD(l.days)} วัน</b><div class="row-sub">นับเฉพาะวันทำงาน</div></dd></div>
            ${bal ? `<div><dt>${esc(LV.types[l.leaveType].th)}คงเหลือ (ปี ${Number(l.startDate.slice(0, 4)) + 543})</dt><dd><b class="${left < 0 ? 'bad' : ''}">${LV.fmtD(left)}</b> / ${LV.fmtD(bal.quota)} วัน
              <div class="row-sub">อนุมัติแล้ว ${LV.fmtD(bal.approved)} · รออนุมัติ ${LV.fmtD(bal.pending)} (รวมใบนี้)</div></dd></div>` : ''}
          </dl>
          <h3 style="margin:16px 0 6px;font-size:14px" class="muted">เหตุผลการลา</h3><p class="desc" style="margin:0">${esc(l.reason)}</p>
          ${l.attachments.length ? `<h3 style="margin:16px 0 6px;font-size:14px" class="muted">เอกสารแนบ</h3><div class="thumbs" id="lvAtt">${MFN.ui.thumbsHtml(l.attachments)}</div>` : ''}</div>
        </div>
        <div class="stack">
          <div class="card card-pad"><h2 style="margin-bottom:10px">ดำเนินการ <span class="muted" style="font-weight:400;font-size:13px">(${esc(roleName(role()))})</span></h2>
            ${acts.length ? `<div class="actions">${acts.join('')}</div>` : ''}<p class="muted" style="margin:${acts.length ? '10px' : '0'} 0 0">${esc(LV.waitText(l))}</p></div>
          <div class="card"><div class="card-head"><h2>ประวัติ</h2></div>
            <ul class="timeline">${[...(l.log || [])].reverse().map((g) => `<li><div class="tl-head"><b>${esc(g.action)}</b></div>
              <div class="tl-meta">${esc(g.by)} · ${fmt(g.at)}</div>${g.note ? `<div class="tl-comment">${esc(g.note)}</div>` : ''}</li>`).join('')}</ul></div>
        </div>
      </div></div>`;
    MFN.ui.fillThumbs(document.getElementById('lvAtt'), l.attachments);
    view.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => actionModal(view, l, b.dataset.a, b)));
  }

  async function run(view, l, action, data, done, btn) {
    try {
      const r = await api.leaveAction(l.id, action, data);
      if (done) done();
      toast(`<b>${esc(r.number)}</b> — ${esc(LV.status[r.status].th)}`);
      MFN.app.refreshBadges && MFN.app.refreshBadges();
      await detailPage(view, l.id);
    } catch (ex) { toast('ทำรายการไม่สำเร็จ: ' + esc(ex.message), 'err'); if (btn) btn.disabled = false; }
  }
  function actionModal(view, l, a, btn) {
    if (a === 'approve') { btn.disabled = true; return run(view, l, 'approve', {}, null, btn); }
    const T = { reject: ['ไม่อนุมัติใบลา', 'เหตุผลที่ไม่อนุมัติ', true, 'ไม่อนุมัติ'], cancel: ['ยกเลิกใบลา', 'หมายเหตุ (ถ้ามี)', false, 'ยกเลิกใบลา'] }[a];
    const m = modal(`<form class="card modal" id="laf" role="dialog" aria-modal="true" aria-labelledby="lat" novalidate><div class="card-pad form">
      <h2 id="lat" class="full-row" style="margin:0">${esc(T[0])}</h2>
      <div class="muted full-row" style="font-size:14px">${esc(l.employeeName)} · ${esc(LV.typeLabel(l))} · ${esc(when(l))} · ${LV.fmtD(l.days)} วัน</div>
      <div class="field full"><label for="laN">${esc(T[1])}${T[2] ? ' <span class="req">*</span>' : ''}</label><textarea id="laN" maxlength="300" style="min-height:70px"></textarea></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button><button type="submit" class="btn danger" id="laOk">${esc(T[3])}</button></div></form>`);
    document.getElementById('laf').onsubmit = (e) => {
      e.preventDefault();
      const note = document.getElementById('laN').value.trim();
      if (T[2] && !note) { document.getElementById('laN').focus(); toast('กรุณาระบุ' + T[1], 'err'); return; }
      document.getElementById('laOk').disabled = true;
      run(view, l, a, { note }, () => m.close(), document.getElementById('laOk'));
    };
  }
})();

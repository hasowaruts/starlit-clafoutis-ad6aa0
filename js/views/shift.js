// หน้าตารางกะช่างซ่อมบำรุง (#/shift): รายวัน (ใครเข้ากะไหน) · รายเดือน (ตารางทั้งเดือน แก้รายวันได้) · รายชื่อ/รูปแบบกะ (หัวหน้างานขึ้นไป)
// กะจากไฟล์/ที่แก้ทับ ไม่งั้นหมุนตามรูปแบบรอบอัตโนมัติ · แสดงวันลาที่อนุมัติแล้ว และวันหยุดบริษัท
(function () {
  const SH = MFN.SHIFT;
  const LV = MFN.LEAVE;
  const st = MFN.state;
  const api = MFN.api;
  const { esc, toast, modal } = MFN.ui;
  const role = () => st.user.role;
  const canEdit = () => SH.can('edit', role());
  const me = () => st.user.userId;

  const MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const DOW = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
  const DOW_FULL = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  const parse = (s) => new Date(s + 'T00:00:00');
  const dLong = (s) => { const d = parse(s); return `${DOW_FULL[d.getDay()]} ${d.getDate()} ${MONTHS_FULL[d.getMonth()]} ${d.getFullYear() + 543}`; };
  const today = () => LV.today();
  const leaveTh = (r) => (r.leave === 'LEAVE' || !LV.types[r.leave] ? 'ลา' : LV.types[r.leave].th) + (r.leavePart && r.leavePart !== 'FULL' ? ' (½)' : '');
  const stateTh = (r) => (r.leave ? leaveTh(r) : SH.codes[r.shift].th);

  let HOL = null;
  async function holidays() {
    // ตารางกะใช้วันหยุดส่วนโรงงาน (ทีมกะเช้าหยุดอัตโนมัติ ถ้าไฟล์/หัวหน้างานไม่ได้กำหนดเป็นอย่างอื่น)
    if (!HOL) { try { HOL = new Map((await api.listHolidays()).filter((h) => (h.kind || 'office') === 'factory').map((h) => [h.date, h.name])); } catch (e) { HOL = new Map(); } }
    return HOL;
  }
  // จัดกลุ่มแถวจาก shift_roster ต่อคน (คงลำดับ)
  function byPerson(rows) {
    const m = new Map();
    rows.forEach((r) => { if (!m.has(r.code)) m.set(r.code, { code: r.code, nickname: r.nickname, fullName: r.fullName, position: r.position, team: r.team, userId: r.userId, technicianId: r.technicianId, days: {} }); m.get(r.code).days[r.day] = r; });
    return [...m.values()];
  }

  const tabs = () => [['day', 'รายวัน'], ['month', 'รายเดือน']].concat(canEdit() ? [['staff', 'รายชื่อ / รูปแบบกะ']] : []);

  MFN.views.shift = async function (view, parts, query) {
    const T = tabs();
    const mobile = matchMedia('(max-width: 680px)').matches;
    const tab = T.some((t) => t[0] === query.get('tab')) ? query.get('tab') : (mobile ? 'day' : 'month');
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    await holidays();
    if (!live()) return;
    view.innerHTML = `
      <div class="page-head"><div><h1>ตารางกะช่างซ่อมบำรุง</h1>
        <p class="muted">${Object.values(SH.codes).filter((c) => c.time).map((c) => `${c.th} ${c.time} น.`).join(' · ')} · ระบบหมุนกะต่อให้อัตโนมัติทุกเดือน${canEdit() ? ' · กดที่ช่องเพื่อแก้กะ / สลับกะ' : ''}</p></div></div>
      <div class="pm-tabs seg" role="tablist" aria-label="มุมมองตารางกะ">${T.map(([k, t]) =>
        `<button type="button" role="tab" data-tab="${k}" aria-pressed="${k === tab}" aria-selected="${k === tab}">${t}</button>`).join('')}</div>
      <div id="shBox"></div>`;
    view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { location.hash = '#/shift?tab=' + b.dataset.tab; }));
    const box = document.getElementById('shBox');
    if (tab === 'staff') await tabStaff(box, live);
    else if (tab === 'day') await tabDay(box, query, live);
    else await tabMonth(box, query, live);
  };

  // ---------- รายวัน ----------
  async function tabDay(box, query, live) {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(query.get('d') || '') ? query.get('d') : today();
    box.innerHTML = MFN.ui.loadingHtml;
    const rows = await api.shiftRoster(d, d);
    if (!live()) return;
    const groups = [['D', 'กะเช้า', SH.codes.D.time], ['N', 'กะดึก', SH.codes.N.time], ['O', 'หยุด', ''], ['L', 'ลา', '']];
    const card = (r) => `<button type="button" class="sh-person s-${SH.state(r)} ${r.userId && r.userId === me() ? 'me' : ''}" data-edit="${esc(r.code)}|${r.day}" ${canEdit() ? '' : 'disabled'}>
        <b>${esc(r.nickname)}${r.userId && r.userId === me() ? ' (ฉัน)' : ''}</b><span>${esc(r.fullName)}</span><small>${esc(r.position)}${r.leave ? ' · ' + esc(leaveTh(r)) : ''}${r.source === 'edit' ? ' · แก้ไขแล้ว' : ''}${r.note ? ' · ' + esc(r.note) : ''}</small></button>`;
    const hol = HOL.get(d);
    box.innerHTML = `<div class="card card-pad">
        <div class="sh-daynav"><a class="btn sm" href="#/shift?tab=day&d=${LV.addDays(d, -1)}" aria-label="วันก่อน">‹</a>
          <label class="sh-datepick"><b>${esc(dLong(d))}</b><input type="date" id="shD" value="${d}" aria-label="เลือกวันที่"></label>
          <a class="btn sm" href="#/shift?tab=day&d=${LV.addDays(d, 1)}" aria-label="วันถัดไป">›</a>
          ${d !== today() ? '<a class="btn sm" href="#/shift?tab=day">วันนี้</a>' : '<span class="badge plain tone-blue">วันนี้</span>'}</div>
        ${hol ? `<div class="sh-holbar">🎌 วันหยุดส่วนโรงงาน: ${esc(hol)} — ทีมกะเช้าหยุด (ถ้าไม่ได้กำหนดเป็นอย่างอื่น) · ทีมสลับกะทำงานตามรอบ</div>` : ''}
      </div>
      <div class="sh-groups">${groups.map(([k, th, time]) => { const list = rows.filter((r) => SH.state(r) === k); return `
        <section class="card sh-group s-${k}"><div class="card-head"><h2>${th} <span class="muted">${time ? time + ' น. · ' : ''}${list.length} คน</span></h2></div>
          <div class="sh-people">${list.length ? list.map(card).join('') : '<div class="empty">—</div>'}</div></section>`; }).join('')}</div>`;
    document.getElementById('shD').onchange = (e) => { if (e.target.value) location.hash = '#/shift?tab=day&d=' + e.target.value; };
    bindEdit(box, rows);
  }

  // ---------- รายเดือน ----------
  async function tabMonth(box, query, live) {
    const ym = /^\d{4}-\d{2}$/.test(query.get('m') || '') ? query.get('m') : today().slice(0, 7);
    const [y, mo] = ym.split('-').map(Number);
    const first = `${ym}-01`, last = `${ym}-${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`;
    const prev = LV.addDays(first, -1).slice(0, 7), next = LV.addDays(last, 1).slice(0, 7);
    box.innerHTML = MFN.ui.loadingHtml;
    const rows = await api.shiftRoster(first, last);
    if (!live()) return;
    const people = byPerson(rows);
    const days = LV.dates(first, last);
    const head = (d) => { const dt = parse(d); return `<th class="sh-d ${dt.getDay() === 0 ? 'sun' : ''} ${HOL.has(d) ? 'hol' : ''} ${d === today() ? 'today' : ''}" title="${esc(HOL.get(d) || '')}">${dt.getDate()}<small>${DOW[dt.getDay()]}</small></th>`; };
    const cell = (r) => { const s = SH.state(r); return `<td class="sh-c s-${s} ${HOL.has(r.day) ? 'hol' : ''} ${r.day === today() ? 'today' : ''} ${r.source === 'edit' ? 'edited' : ''}"
      data-edit="${esc(r.code)}|${r.day}" title="${esc(`${r.nickname} · ${dLong(r.day)} · ${stateTh(r)}${r.note ? ' · ' + r.note : ''}${r.source === 'edit' ? ' (แก้ไขแล้ว)' : r.source === 'hol' ? ' (หยุดตามวันหยุดส่วนโรงงาน)' : r.source === 'auto' ? ' (หมุนอัตโนมัติ)' : ''}`)}">${s === 'L' ? 'ลา' : SH.codes[s].mark}</td>`; };
    const teamRows = (team, title) => { const list = people.filter((p) => p.team === team); return list.length ? `<tr class="sh-team"><th colspan="${days.length + 1}">${title}</th></tr>` +
      list.map((p) => `<tr class="${p.userId && p.userId === me() ? 'me' : ''}"><th class="sh-name"><b>${esc(p.nickname)}</b><small>${esc(p.position)}</small></th>${days.map((d) => cell(p.days[d])).join('')}</tr>`).join('') : ''; };
    const count = (k) => days.map((d) => people.filter((p) => SH.state(p.days[d]) === k).length);
    box.innerHTML = `<div class="card">
      <div class="card-head wrap"><div class="cal-nav">
        <a class="btn sm" href="#/shift?tab=month&m=${prev}" aria-label="เดือนก่อน">‹</a><h2>${MONTHS_FULL[mo - 1]} ${y + 543}</h2>
        <a class="btn sm" href="#/shift?tab=month&m=${next}" aria-label="เดือนถัดไป">›</a></div>
        <a class="btn sm" href="#/shift?tab=month">เดือนนี้</a>
        <button type="button" class="btn sm" id="shX">⬇ Export Excel</button></div>
      <div class="sh-wrap ${canEdit() ? 'can-edit' : ''}"><table class="sh-grid num-table">
        <thead><tr><th class="sh-name">ชื่อ</th>${days.map(head).join('')}</tr></thead>
        <tbody>${teamRows('rotate', 'ทีมสลับกะ (เช้า / ดึก)')}${teamRows('day', 'ทีมกะเช้า')}</tbody>
        <tfoot><tr><th class="sh-name">เข้ากะเช้า</th>${count('D').map((n) => `<td>${n}</td>`).join('')}</tr>
          <tr><th class="sh-name">เข้ากะดึก</th>${count('N').map((n) => `<td>${n}</td>`).join('')}</tr></tfoot></table></div>
      <div class="card-pad sh-legend"><span class="sh-c s-D">ช</span> กะเช้า ${SH.codes.D.time} <span class="sh-c s-N">ด</span> กะดึก ${SH.codes.N.time}
        <span class="sh-c s-O">ห</span> หยุด <span class="sh-c s-L">ลา</span> ลา (อนุมัติแล้ว) <span class="sh-c hol">&nbsp;</span> วันหยุดส่วนโรงงาน <span class="sh-c s-D edited">ช</span> แก้ไขแล้ว
        <div class="row-sub">เดือนที่ไม่มีในไฟล์ ระบบหมุนกะต่อตามรูปแบบรอบของแต่ละคน · วันหยุดส่วนโรงงาน: ทีมกะเช้าหยุดอัตโนมัติ · <b>วันลานับตามวันเข้ากะในตารางนี้</b> (วัน "ห" ไม่นับเป็นวันลา)${canEdit() ? ' · กดที่ช่องเพื่อแก้กะ / สลับกะรายวัน' : ''}</div></div></div>`;
    bindEdit(box, rows);
    // วางตำแหน่งให้เห็นวันนี้
    const t = box.querySelector('th.sh-d.today'); const w = box.querySelector('.sh-wrap');
    if (t && w) w.scrollLeft = Math.max(0, t.offsetLeft - 160);
    document.getElementById('shX').onclick = () => {
      const data = people.map((p) => { const o = { 'ชื่อเล่น': p.nickname, 'ชื่อ-นามสกุล': p.fullName, 'ตำแหน่ง': p.position };
        days.forEach((d) => { const r = p.days[d]; o[String(parse(d).getDate())] = r.leave ? 'ลา' : SH.codes[r.shift].short; }); return o; });
      MFN.STOCK.exportXlsx(`shift-${ym}.xlsx`, [{ name: `ตารางกะ ${MONTHS_FULL[mo - 1]} ${y + 543}`, rows: data, widths: [10, 24, 20].concat(days.map(() => 5)) }])
        .catch((e) => toast('Export ไม่สำเร็จ: ' + esc(e.message), 'err'));
    };
  }

  // ---------- แก้กะรายวัน ----------
  function bindEdit(box, rows) {
    if (!canEdit()) return;
    box.addEventListener('click', (e) => {
      const el = e.target.closest('[data-edit]'); if (!el) return;
      const [code, day] = el.dataset.edit.split('|');
      const r = rows.find((x) => x.code === code && x.day === day); if (r) editModal(r);
    });
  }
  function editModal(r) {
    const m = modal(`<form class="card modal" id="shF" role="dialog" aria-modal="true" aria-labelledby="shT" novalidate><div class="card-pad form">
      <h2 id="shT" class="full-row" style="margin:0">แก้กะ: ${esc(r.nickname)}</h2>
      <div class="full-row muted">${esc(dLong(r.day))} · ตอนนี้: <b>${esc(SH.codes[r.shift].th)}</b>${r.source === 'auto' ? ' (หมุนอัตโนมัติ)' : r.source === 'edit' ? ' (แก้ไขแล้ว)' : ' (ตามไฟล์)'}${r.leave ? ` · <b>${esc(leaveTh(r))}</b>` : ''}</div>
      <div class="field full"><label>กะ</label><div class="sh-pick">${Object.entries(SH.codes).map(([k, c]) =>
        `<label class="s-${k}"><input type="radio" name="shS" value="${k}" ${k === r.shift ? 'checked' : ''}><span><b>${c.th}</b>${c.time ? `<small>${c.time}</small>` : ''}</span></label>`).join('')}</div></div>
      <div class="field full"><label for="shN">หมายเหตุ (ถ้ามี)</label><input id="shN" maxlength="200" value="${esc(r.note)}" placeholder="เช่น สลับกะกับ …"></div>
      ${r.leave ? '<div class="full-row lv-warn">วันนี้มีใบลาที่อนุมัติแล้ว — ตารางกะจะแสดง "ลา" แทนกะ</div>' : ''}</div>
      <div class="form-foot">${r.source !== 'auto' ? '<button type="button" class="btn" id="shR">คืนค่าตามตาราง</button>' : ''}<button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="shOk">บันทึก</button></div></form>`);
    const done = (msg) => { m.close(); toast(msg); MFN.app.route(); };
    document.getElementById('shF').onsubmit = async (e) => {
      e.preventDefault();
      const s = (document.querySelector('[name=shS]:checked') || {}).value;
      document.getElementById('shOk').disabled = true;
      try { await api.shiftSet(r.code, r.day, s, document.getElementById('shN').value.trim()); done(`บันทึกกะ ${esc(r.nickname)} · ${esc(SH.codes[s].th)} แล้ว`); }
      catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); document.getElementById('shOk').disabled = false; }
    };
    const rv = document.getElementById('shR');
    if (rv) rv.onclick = async () => { try { await api.shiftSet(r.code, r.day, null); done('คืนค่าตามตารางแล้ว'); } catch (ex) { toast(esc(ex.message), 'err'); } };
  }

  // ---------- รายชื่อ / รูปแบบกะ (หัวหน้างานขึ้นไป) ----------
  const cycleHtml = (c) => `<span class="sh-cyc">${SH.cycleText(c).split('').map((k) => `<i class="s-${k}">${SH.codes[k] ? SH.codes[k].mark : k}</i>`).join('')}</span>`;
  async function tabStaff(box, live) {
    box.innerHTML = MFN.ui.loadingHtml;
    const list = await api.listShiftStaff();
    if (!live()) return;
    box.innerHTML = `<div class="card">
      <div class="card-head"><h2>รายชื่อและรูปแบบกะ <span class="muted">${list.filter((s) => s.active).length} คน</span></h2><button type="button" class="btn sm primary" id="shAdd">+ เพิ่มพนักงาน</button></div>
      <div style="overflow-x:auto"><table class="ot-table sh-staff"><thead><tr><th>พนักงาน</th><th>รูปแบบรอบ</th><th class="hide-sm">บัญชีในระบบ</th><th></th></tr></thead>
        <tbody>${list.map((s) => `<tr class="${s.active ? '' : 'muted'}"><td><b>${esc(s.nickname)}</b> <span class="row-sub">${esc(s.fullName)}</span>
            <div class="row-sub"><span class="mono">${esc(s.code)}</span> · ${esc(s.position)} · ${s.team === 'rotate' ? 'ทีมสลับกะ' : 'ทีมกะเช้า'}${s.active ? '' : ' · <b>ไม่ใช้งาน</b>'}</div></td>
          <td>${cycleHtml(s.cycle)}<div class="row-sub">${SH.cycleText(s.cycle).length} วัน/รอบ · เริ่มนับ ${esc(dLong(s.anchor))}</div></td>
          <td class="hide-sm">${s.userId ? `<span class="mono">${esc(s.userId)}</span><div class="row-sub">${esc(s.userName || '')}</div>` : '<span class="bad">ยังไม่เชื่อม</span>'}</td>
          <td class="nowrap"><button type="button" class="btn sm" data-st="${esc(s.code)}">แก้ไข</button></td></tr>`).join('')}</tbody></table></div>
      <div class="card-pad row-sub">รูปแบบรอบ: <b>D</b> = กะเช้า · <b>N</b> = กะดึก · <b>O</b> = หยุด — เช่น ทีมสลับกะ <span class="mono">NNNNNNODDDDDDO</span> (14 วัน) · ทีมกะเช้าหยุดวันอาทิตย์ <span class="mono">ODDDDDD</span> เริ่มนับวันอาทิตย์
        · "บัญชีในระบบ" ใช้แสดงวันลา และเตือนตอนลงโอที/มอบหมายงาน PM</div></div>`;
    document.getElementById('shAdd').onclick = () => staffModal(null, list);
    box.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', () => staffModal(list.find((s) => s.code === b.dataset.st), list)));
  }
  function staffModal(s, list) {
    const isNew = !s; s = s || { code: '', nickname: '', fullName: '', position: 'ช่างซ่อมบำรุง', userId: '', technicianId: '', cycle: 'ODDDDDD'.split(''), anchor: today(), active: true, sort: '' };
    const techs = (st.technicians || []);
    const m = modal(`<form class="card modal modal-wide" id="ssF" role="dialog" aria-modal="true" aria-labelledby="ssT" novalidate><div class="card-pad form">
      <h2 id="ssT" class="full-row" style="margin:0">${isNew ? 'เพิ่มพนักงานในตารางกะ' : 'แก้ไข ' + esc(s.nickname)}</h2>
      <div class="field"><label for="ssC">รหัสพนักงาน <span class="req">*</span></label><input id="ssC" maxlength="30" value="${esc(s.code)}"></div>
      <div class="field"><label for="ssK">ชื่อเล่น <span class="req">*</span></label><input id="ssK" maxlength="40" value="${esc(s.nickname)}"></div>
      <div class="field"><label for="ssN">ชื่อ-นามสกุล</label><input id="ssN" maxlength="80" value="${esc(s.fullName)}"></div>
      <div class="field"><label for="ssP">ตำแหน่ง</label><input id="ssP" maxlength="60" value="${esc(s.position)}"></div>
      <div class="field"><label for="ssU">User ID ในระบบ (เชื่อมวันลา)</label><input id="ssU" maxlength="30" value="${esc(s.userId)}" placeholder="เช่น MT008"></div>
      <div class="field"><label for="ssTe">ช่างในระบบ (มอบหมาย PM)</label><select id="ssTe"><option value="">— ไม่มี —</option>${techs.map((t) => `<option value="${esc(t.id)}" ${t.id === s.technicianId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
      <div class="field full"><label for="ssY">รูปแบบรอบ <span class="req">*</span> <span class="muted" style="font-weight:400">(D = เช้า · N = ดึก · O = หยุด)</span></label>
        <input id="ssY" class="mono" maxlength="56" value="${esc(SH.cycleText(s.cycle))}">
        <div class="sh-presets">${[['ODDDDDD', 'กะเช้า หยุดอาทิตย์*'], ['DDDDDDO', 'กะเช้า หยุดเสาร์*'], ['NNNNNNODDDDDDO', 'สลับกะ 14 วัน']].map(([v, t]) => `<button type="button" class="btn sm" data-cy="${v}">${t}</button>`).join('')}</div></div>
      <div class="field"><label for="ssA">เริ่มนับรอบตั้งแต่วันที่ <span class="req">*</span></label><input id="ssA" type="date" value="${esc(s.anchor)}"><div class="hint">วันที่ตรงกับตัวอักษรตัวแรกของรูปแบบรอบ</div></div>
      <div class="field"><label for="ssO">ลำดับในตาราง</label><input id="ssO" type="number" min="0" step="1" value="${esc(s.sort)}"></div>
      <div class="field full"><label>ตัวอย่าง 14 วันจากวันนี้</label><div id="ssPv" class="sh-preview"></div></div>
      ${isNew ? '' : `<label class="check full-row"><input type="checkbox" id="ssAc" ${s.active ? 'checked' : ''}> ใช้งาน (เอาออก = ไม่แสดงในตารางกะ)</label>`}
      <p class="row-sub full-row" style="margin:0">* ปุ่มลัด "หยุดอาทิตย์/เสาร์" ให้ตั้งวันที่เริ่มนับเป็นวันอาทิตย์ · วันที่มีในไฟล์หรือแก้ไขรายวันไว้ จะไม่ถูกเปลี่ยนตามรูปแบบรอบ</p></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="ssOk">บันทึก</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    const preview = () => {
      const c = $('ssY').value.toUpperCase().replace(/[^DNO]/g, '').split(''); const a = $('ssA').value || today();
      $('ssPv').innerHTML = c.length ? LV.dates(today(), LV.addDays(today(), 13)).map((d) => { const k = SH.gen(c, a, d); return `<span class="sh-c s-${k}" title="${esc(dLong(d))}">${SH.codes[k].mark}<small>${parse(d).getDate()}</small></span>`; }).join('') : '<span class="bad">ใส่รูปแบบรอบ</span>';
    };
    ['ssY', 'ssA'].forEach((id) => $(id).addEventListener('input', preview));
    document.querySelectorAll('[data-cy]').forEach((b) => b.addEventListener('click', () => { $('ssY').value = b.dataset.cy; preview(); }));
    preview();
    $('ssF').onsubmit = async (e) => {
      e.preventDefault();
      const p = { oldCode: isNew ? '' : s.code, code: $('ssC').value.trim(), nickname: $('ssK').value.trim(), fullName: $('ssN').value.trim(), position: $('ssP').value.trim(),
        userId: $('ssU').value.trim(), technicianId: $('ssTe').value, cycle: $('ssY').value, anchor: $('ssA').value, sort: $('ssO').value === '' ? null : Number($('ssO').value),
        active: isNew ? true : $('ssAc').checked };
      if (!p.code || !p.nickname) { toast('กรุณาระบุรหัสพนักงานและชื่อเล่น', 'err'); return; }
      if (!isNew && p.code !== s.code && list.some((x) => x.code === p.code)) { toast('รหัสนี้มีอยู่แล้ว', 'err'); return; }
      $('ssOk').disabled = true;
      try { await api.shiftStaffSave(p); m.close(); toast('บันทึกแล้ว'); MFN.app.route(); }
      catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); $('ssOk').disabled = false; }
    };
  }

  // ---------- ใช้ร่วมกับหน้าอื่น ----------
  // กะของคนในวันที่ (จำผลไว้ต่อวันที่) — ใช้เตือนตอนลงโอที / มอบหมายงาน PM
  const cache = new Map();
  async function rosterOn(day) {
    if (!SH.can('view', role()) || !api.shiftRoster) return [];
    if (!cache.has(day)) cache.set(day, api.shiftRoster(day, day).catch(() => []));
    const rows = await cache.get(day);
    setTimeout(() => cache.delete(day), 60000);
    return rows;
  }
  MFN.SHIFT_UI = {
    rosterOn,
    // ข้อความกะของฉันในวันที่ (null = ไม่อยู่ในตารางกะ)
    async myShift(day) { const r = (await rosterOn(day)).find((x) => x.userId && x.userId === me()); return r || null; },
    stateTh,
    leaveTh
  };

  // การ์ดหน้าภาพรวม: วันนี้ใครอยู่กะไหน
  MFN.views.shiftToday = async function () {
    if (!SH.can('view', role()) || !api.shiftRoster) return '';
    const rows = await api.shiftRoster(today(), today());
    if (!rows.length) return '';
    await holidays();
    const names = (k) => rows.filter((r) => SH.state(r) === k).map((r) => `<span class="${r.userId && r.userId === me() ? 'me' : ''}">${esc(r.nickname)}</span>`).join('') || '<span class="muted">—</span>';
    const n = (k) => rows.filter((r) => SH.state(r) === k).length;
    return `<div class="card sh-today" style="margin-bottom:16px"><div class="card-head"><h2>ตารางกะวันนี้ <span class="muted">${esc(dLong(today()))}${HOL.get(today()) ? ' · 🎌 ' + esc(HOL.get(today())) : ''}</span></h2><a href="#/shift?tab=day">ดูตารางกะ</a></div>
      <div class="sh-today-grid">
        <div class="s-D"><b>กะเช้า ${n('D')} คน</b><small>${SH.codes.D.time}</small><div>${names('D')}</div></div>
        <div class="s-N"><b>กะดึก ${n('N')} คน</b><small>${SH.codes.N.time}</small><div>${names('N')}</div></div>
        <div class="s-O"><b>หยุด / ลา ${n('O') + n('L')} คน</b><small>&nbsp;</small><div>${names('O')}${n('L') ? names('L').replace(/<span class="/g, '<span class="lv ') : ''}</div></div>
      </div></div>`;
  };
})();

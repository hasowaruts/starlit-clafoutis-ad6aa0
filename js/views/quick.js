// แจ้งซ่อมด่วนด้วย QR Code: หน้าแจ้งซ่อมด่วน (#/q/<รหัสเครื่องจักร>), QR ตามห้อง/โซน (#/qa?z=โซน&r=ห้อง) และหน้าปริ๊น QR (#/qr)
// QR เครื่องจักร = 1 เครื่อง · QR ห้อง/โซน = เลือกเครื่องในห้อง หรือแจ้งปัญหาอื่น (ไฟ น้ำรั่ว ประตู แอร์ …)
// ต้อง Login (ถ้ายังไม่ได้ Login ระบบพากลับมาหน้านี้หลัง Login) · รูปก่อนซ่อมครบ 2 รูป
(function () {
  const S = MFN.Status;
  const st = MFN.state;
  const api = MFN.api;
  const { esc, fmt, rel, statusBadge, toast, deptName, can, forbiddenHtml } = MFN.ui;
  const V = MFN.views;

  // ลิงก์ใน QR = หน้าแจ้งซ่อมด่วนของเครื่อง (สแกนด้วยกล้องมือถือทั่วไปก็เปิดได้)
  const baseUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '');
  const quickUrl = (assetId) => `${baseUrl()}#/q/${encodeURIComponent(assetId)}`;
  const areaHash = (zone, room, other) => '#/qa?' + new URLSearchParams(Object.assign({ z: zone || '' }, room ? { r: room } : {}, other ? { o: '1' } : {})).toString();
  const areaUrl = (zone, room) => baseUrl() + areaHash(zone, room);
  const byTh = (x, y) => x.localeCompare(y, 'th');
  // อาการสำหรับสิ่งที่ไม่ใช่เครื่องจักร (แจ้งจาก QR ห้อง/โซน)
  const AREA_SYMPTOMS = [
    { k: 'LIGHT', ic: '💡', th: 'ไฟดับ / ไฟส่องสว่าง' }, { k: 'ELEC', ic: '⚡', th: 'ไฟฟ้า / ปลั๊ก / สวิตช์' },
    { k: 'AIR', ic: '❄️', th: 'แอร์ / อุณหภูมิห้อง' }, { k: 'LEAK', ic: '💧', th: 'รั่ว (น้ำ / ลม / ท่อ)' },
    { k: 'DOOR', ic: '🚪', th: 'ประตู / ม่านอากาศ' }, { k: 'BUILD', ic: '🏗', th: 'พื้น / ผนัง / หลังคา' }, { k: 'OTHER', ic: '✏️', th: 'อื่นๆ' }
  ];

  // ---------- หน้า QR ห้อง/โซน: เลือกเครื่องในห้อง หรือแจ้งปัญหาอื่น ----------
  V.quickArea = async function (view, query) {
    const zone = query.get('z') || '', room = query.get('r') || '';
    const inZone = st.assets.filter((a) => a.zone === zone);
    if (!zone || !inZone.length) {
      view.innerHTML = `<div class="card card-pad qk-missing"><h1>ไม่พบห้อง / โซนนี้</h1>
        <p class="muted">${esc(room || zone || '-')} ไม่มีในรายการเครื่องจักร (อาจเปลี่ยนชื่อ หรือ QR เก่า)</p><a class="btn primary" href="#/new">แจ้งซ่อมด้วยฟอร์มปกติ</a></div>`;
      return;
    }
    if (query.get('o')) return quickForm(view, { area: { zone, room } });
    const inRoom = room ? inZone.filter((a) => a.location === room) : [];
    const rooms = [...new Map(inZone.map((a) => [a.location, inZone.filter((x) => x.location === a.location).length])).entries()].sort((a, b) => byTh(a[0], b[0]));
    view.innerHTML = `<div class="qk"><div class="card qk-head"><div class="qk-badge">🚨 แจ้งซ่อมด่วน</div>
        <h1>${esc(room || zone)}</h1><div class="qk-sub">${room ? `${esc(zone)} · ${inRoom.length} เครื่อง` : `${rooms.length} ห้อง / ตำแหน่ง · ${inZone.length} เครื่อง`}</div></div>
      <div class="card card-pad"><h2 class="qk-h">${room ? 'เลือกเครื่องจักรที่มีปัญหา' : 'เลือกห้อง หรือค้นหาเครื่องจักร'}</h2>
        <input type="search" id="qaQ" class="qa-q" placeholder="ค้นหาชื่อ / รหัสเครื่อง…" autocomplete="off">
        <div class="qa-list" id="qaList"></div></div>
      <a class="card card-pad qa-other" href="${esc(areaHash(zone, room, true))}"><span class="qk-ic">🛠</span>
        <span><b>แจ้งปัญหาอื่นใน${room ? 'ห้อง' : 'โซน'}นี้</b><small>ไม่ใช่เครื่องจักรในรายการ — เช่น ไฟดับ น้ำรั่ว ประตู แอร์ พื้น/ผนัง</small></span><span aria-hidden="true">›</span></a>
      ${room ? `<a class="back qa-up" href="${esc(areaHash(zone))}">← ดูห้องอื่นใน${esc(zone)}</a>` : ''}</div>`;
    const list = document.getElementById('qaList');
    const machine = (a) => `<a class="qa-item" href="#/q/${encodeURIComponent(a.id)}"><span><b>${esc(a.name)}</b><small class="mono">${esc(a.code)}${room ? '' : ' · ' + esc(a.location)}</small></span><span aria-hidden="true">›</span></a>`;
    const draw = () => {
      const q = document.getElementById('qaQ').value.trim().toLowerCase();
      const hit = (a) => !q || [a.name, a.code, a.location].join(' ').toLowerCase().includes(q);
      if (room) {
        const ms = inRoom.filter(hit).sort((a, b) => byTh(a.name, b.name));
        list.innerHTML = ms.length ? ms.map(machine).join('') : '<div class="empty">ไม่พบเครื่องจักร — กด "แจ้งปัญหาอื่นในห้องนี้" ด้านล่าง</div>';
      } else if (q) {
        const ms = inZone.filter(hit).sort((a, b) => byTh(a.name, b.name)).slice(0, 60);
        list.innerHTML = ms.length ? ms.map(machine).join('') : '<div class="empty">ไม่พบเครื่องจักร</div>';
      } else {
        list.innerHTML = rooms.map(([r, n]) => `<a class="qa-item" href="${esc(areaHash(zone, r))}"><span><b>${esc(r)}</b><small>${n} เครื่อง</small></span><span aria-hidden="true">›</span></a>`).join('');
      }
    };
    document.getElementById('qaQ').addEventListener('input', draw);
    draw();
  };
  const isLocal = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === 'file:';

  // ---------- หน้าแจ้งซ่อมด่วน (หลังสแกน QR) ----------
  V.quick = async function (view, assetId) {
    const a = st.assets.find((x) => x.id === assetId);
    if (!a) {
      view.innerHTML = `<div class="card card-pad qk-missing"><h1>ไม่พบเครื่องจักร</h1>
        <p class="muted">รหัส <span class="mono">${esc(assetId || '-')}</span> ไม่มีในรายการเครื่องจักร (อาจถูกปิดใช้งาน หรือ QR เก่า)</p>
        <a class="btn primary" href="#/new">แจ้งซ่อมด้วยฟอร์มปกติ</a></div>`;
      return;
    }
    return quickForm(view, { asset: a });
  };

  // ฟอร์มแจ้งซ่อมด่วน: t.asset = เครื่องจักร · t.area = { zone, room } (สิ่งที่ไม่ใช่เครื่องจักรในห้อง/โซน)
  async function quickForm(view, t) {
    const live = MFN.app.current();
    const a = t.asset, area = t.area;
    MFN.ui.showLoading(view);
    let open = [];
    if (a) { try { open = api.openRequestsForAsset ? await api.openRequestsForAsset(a.id) : []; } catch (e) { open = []; } }
    if (!live()) return;
    const zoneRooms = area && !area.room ? [...new Set(st.assets.filter((x) => x.zone === area.zone).map((x) => x.location).filter(Boolean))].sort(byTh) : [];
    const head = a ? `<div class="card qk-head"><div class="qk-badge">🚨 แจ้งซ่อมด่วน</div>
      <h1>${esc(a.name)}</h1><div class="qk-sub"><span class="mono">${esc(a.code)}</span> · ${esc(a.location)} · ${esc(a.zone)}</div></div>`
      : `<div class="card qk-head"><div class="qk-badge">🚨 แจ้งซ่อมด่วน</div>
      <h1>ปัญหาอื่นใน${esc(area.room ? area.room : area.zone)}</h1><div class="qk-sub">${area.room ? esc(area.zone) + ' · ' : ''}ไม่ใช่เครื่องจักรในรายการ</div></div>`;
    const syms = a ? S.symptoms : AREA_SYMPTOMS;
    view.innerHTML = `<div class="qk">${head}
      ${open.length ? `<div class="card card-pad qk-open" id="qkOpen"><h2>⚠ เครื่องนี้มีใบแจ้งซ่อมที่ยังเปิดอยู่ ${open.length} ใบ</h2>
        <p class="muted">ถ้าเป็นปัญหาเดียวกัน ไม่ต้องแจ้งซ้ำ — กดดูใบเดิมเพื่อติดตามสถานะ</p>
        <ul class="qk-list">${open.map((r) => `<li><a href="#/requests/${esc(r.id)}"><div class="row-title">${esc(r.title)}</div>
          <div class="row-sub"><span class="mono">${esc(r.number)}</span> · ${statusBadge(r.status)} · แจ้งเมื่อ ${rel(r.createdAt)}</div></a></li>`).join('')}</ul>
        <button type="button" class="btn qk-new" id="qkNew">แจ้งปัญหาใหม่ (ไม่ใช่ปัญหาเดิม)</button></div>` : ''}
      <form class="qk-form" id="qkForm" novalidate ${open.length ? 'hidden' : ''}>
        ${area ? `<div class="card card-pad"><h2 class="qk-h">สิ่งที่เสีย / จุดที่พบ <span class="req">*</span></h2>
          <input id="qkItem" class="qk-other" maxlength="80" placeholder="เช่น หลอดไฟเหนือไลน์ 2, ท่อน้ำใต้ซิงค์, ประตูม่านอากาศ">
          ${area.room ? '' : `<label class="qk-room"><span>ห้อง / ตำแหน่ง</span><select id="qkRoom"><option value="">— ไม่ระบุห้อง (ทั้ง${esc(area.zone)}) —</option>
            ${zoneRooms.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join('')}</select></label>`}</div>` : ''}
        <div class="card card-pad"><h2 class="qk-h">1. อาการที่พบ <span class="req">*</span></h2>
          <div class="qk-sym" role="radiogroup" aria-label="อาการที่พบ">${syms.map((s) => `<button type="button" class="qk-opt" data-sym="${s.k}" role="radio" aria-checked="false">
            <span class="qk-ic">${s.ic}</span><span>${esc(s.th)}</span></button>`).join('')}</div>
          <input id="qkOther" class="qk-other" maxlength="80" placeholder="โปรดระบุอาการ" hidden></div>
        <div class="card card-pad"><h2 class="qk-h">2. ${a ? 'เครื่องจักรหยุดหรือไม่' : 'กระทบการผลิตหรือไม่'} <span class="req">*</span></h2>
          <div class="qk-down" role="radiogroup" aria-label="${a ? 'สถานะเครื่องจักร' : 'ผลกระทบต่อการผลิต'}">
            <button type="button" class="qk-opt stop" data-down="1" role="radio" aria-checked="false"><span class="qk-ic">⛔</span><span>${a ? 'เครื่องหยุด' : 'กระทบการผลิต / อันตราย'}</span></button>
            <button type="button" class="qk-opt run" data-down="0" role="radio" aria-checked="false"><span class="qk-ic">✅</span><span>${a ? 'ยังเดินได้' : 'ไม่กระทบการผลิต'}</span></button></div>
          <div class="row-sub" id="qkDownHint" hidden>${a ? 'ระบบเริ่มนับเวลาเครื่องหยุดตั้งแต่ตอนกดส่ง' : 'ส่งเป็นงานด่วนที่สุด (P1)'}</div></div>
        <div class="card card-pad"><h2 class="qk-h">3. รูปก่อนซ่อม <span class="req">*</span> <span class="muted" style="font-weight:400">(ต้องครบ ${S.PHOTOS_BEFORE} รูป)</span></h2>
          <div class="dropzone qk-drop" id="qkDrop" tabindex="0" role="button">📷 แตะเพื่อถ่ายรูป / เลือกรูป</div>
          <input type="file" id="qkFiles" accept="image/*" multiple hidden>
          <div class="thumbs" id="qkThumbs"></div></div>
        <div class="card card-pad"><h2 class="qk-h">4. รายละเอียดเพิ่มเติม <span class="muted" style="font-weight:400">(ไม่บังคับ)</span></h2>
          <textarea id="qkDesc" maxlength="1000" placeholder="เช่น มี alarm code อะไร เกิดตอนไหน"></textarea></div>
        <div class="qk-foot"><div class="row-sub">แจ้งโดย ${esc(st.user.name)} · ${esc(deptName(st.user.departmentCode))}</div>
          <button type="submit" class="btn primary qk-send" id="qkSend">🚨 ส่งแจ้งซ่อมด่วน</button></div>
      </form></div>`;

    const form = document.getElementById('qkForm');
    const nb = document.getElementById('qkNew');
    if (nb) nb.onclick = () => { form.hidden = false; nb.hidden = true; form.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    const pick = { sym: '', down: '' };
    const choose = (attr, key) => form.querySelectorAll(`[${attr}]`).forEach((b) => b.addEventListener('click', () => {
      pick[key] = b.getAttribute(attr);
      form.querySelectorAll(`[${attr}]`).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
      if (key === 'sym') { const o = document.getElementById('qkOther'); o.hidden = pick.sym !== 'OTHER'; if (!o.hidden) o.focus(); }
      if (key === 'down') document.getElementById('qkDownHint').hidden = pick.down !== '1';
    }));
    choose('data-sym', 'sym'); choose('data-down', 'down');
    const photos = MFN.ui.photoPicker({ drop: document.getElementById('qkDrop'), input: document.getElementById('qkFiles'), thumbs: document.getElementById('qkThumbs'), max: S.PHOTOS_BEFORE });

    form.onsubmit = async (e) => {
      e.preventDefault();
      const other = document.getElementById('qkOther').value.trim();
      const item = area ? document.getElementById('qkItem').value.trim() : '';
      const problem = (area && item.length < 2 && ['กรุณาระบุสิ่งที่เสีย / จุดที่พบ', document.getElementById('qkItem')]) ||
        (!pick.sym && ['กรุณาเลือกอาการที่พบ', form.querySelector('[data-sym]')]) ||
        (pick.sym === 'OTHER' && !other && ['กรุณาระบุอาการ', document.getElementById('qkOther')]) ||
        (!pick.down && [a ? 'กรุณาเลือกว่าเครื่องจักรหยุดหรือไม่' : 'กรุณาเลือกว่ากระทบการผลิตหรือไม่', form.querySelector('[data-down]')]) ||
        (photos.busy() && ['กำลังอัปโหลดรูป — รอสักครู่', document.getElementById('qkDrop')]) ||
        (photos.list().length < S.PHOTOS_BEFORE && [`กรุณาถ่ายรูปก่อนซ่อมให้ครบ ${S.PHOTOS_BEFORE} รูป (ตอนนี้มี ${photos.list().length} รูป)`, document.getElementById('qkDrop')]);
      if (problem) { problem[1].scrollIntoView({ block: 'center' }); problem[1].focus(); toast(problem[0], 'err'); return; }
      const sym = syms.find((s) => s.k === pick.sym);
      const symText = pick.sym === 'OTHER' ? other : sym.th;
      const isDown = pick.down === '1';
      const desc = document.getElementById('qkDesc').value.trim();
      const room = area ? area.room || (document.getElementById('qkRoom') || {}).value || '' : '';
      const where = area ? (room ? `${room} · ${area.zone}` : area.zone) : '';
      const btn = document.getElementById('qkSend'); btn.disabled = true; btn.textContent = 'กำลังส่ง…';
      try {
        const r = await api.createRequest(a ? {
          title: `[แจ้งด่วน] ${symText} — ${a.name}`.slice(0, 120),
          description: [`อาการ: ${symText}`, isDown ? 'เครื่องจักรหยุด' : 'เครื่องจักรยังเดินได้', desc].filter(Boolean).join('\n'),
          type: isDown ? 'BREAKDOWN' : 'CORRECTIVE', priority: isDown ? 1 : 2,       // หยุด = P1 วิกฤต · ยังเดินได้ = P2 สูง (หัวหน้างานแก้ได้)
          department: st.user.departmentCode, assetId: a.id,
          contactName: st.user.name, contactDepartment: deptName(st.user.departmentCode), contact: '',
          attachments: photos.list(), machineDown: isDown, downAt: isDown ? new Date().toISOString() : null,
          channel: 'qr', symptom: pick.sym
        } : {
          // สิ่งที่ไม่ใช่เครื่องจักร (QR ห้อง/โซน): ไม่นับเวลาเครื่องหยุด · กระทบการผลิต = P1
          title: `[แจ้งด่วน] ${symText} — ${item} (${room || area.zone})`.slice(0, 120),
          description: [`อาการ: ${symText}`, `สิ่งที่เสีย / จุดที่พบ: ${item}`, `ตำแหน่ง: ${where}`, isDown ? 'กระทบการผลิต / อันตราย' : 'ไม่กระทบการผลิต', desc].filter(Boolean).join('\n'),
          type: 'CORRECTIVE', priority: isDown ? 1 : 2,
          department: st.user.departmentCode, assetId: null, assetOtherName: item, assetOtherLocation: room || area.zone, assetOtherZone: area.zone,
          contactName: st.user.name, contactDepartment: deptName(st.user.departmentCode), contact: '',
          attachments: photos.list(), machineDown: false, downAt: null, channel: 'qr', symptom: pick.sym
        });
        setTimeout(MFN.app.runSync, 1500);
        if (!live()) return;
        view.innerHTML = `<div class="qk">${head}<div class="card card-pad qk-done">
          <div class="qk-check">✓</div><h2>ส่งแจ้งซ่อมด่วนแล้ว</h2>
          <p>เลขที่ <b class="mono">${esc(r.number)}</b> · ${esc(symText)}${area ? ' · ' + esc(item) : ''}${isDown ? (a ? ' · ⛔ เครื่องหยุด' : ' · ⛔ กระทบการผลิต') : ''}</p>
          <p class="muted">ระบบแจ้งเตือนหัวหน้างานซ่อมบำรุงแล้ว ติดตามสถานะได้ที่ใบแจ้งซ่อม</p>
          <div class="qk-acts"><a class="btn primary" href="#/requests/${esc(r.id)}">ดูใบแจ้งซ่อม</a><a class="btn" href="#/dashboard">กลับหน้าหลัก</a></div></div></div>`;
      } catch (err) {
        toast('ส่งไม่สำเร็จ: ' + esc(err.message), 'err');
        btn.disabled = false; btn.textContent = '🚨 ส่งแจ้งซ่อมด่วน';
      }
    };
  }

  // ---------- หน้าปริ๊น QR ติดเครื่องจักร (Admin / ผู้จัดการ / หัวหน้างาน) ----------
  const LAYOUTS = { 4: { cols: 2, rows: 2, th: '4 ดวง/แผ่น (ใหญ่)' }, 6: { cols: 2, rows: 3, th: '6 ดวง/แผ่น (แนะนำ)' }, 8: { cols: 2, rows: 4, th: '8 ดวง/แผ่น (เล็ก)' } };
  const pf = { mode: 'machine', zone: '', loc: '', q: '', per: '6' };
  const MODES = [['machine', 'ตามเครื่องจักร'], ['room', 'ตามห้อง'], ['zone', 'ตามโซน']];
  V.qrPrint = function (view) {
    if (!can('qrPrint')) { view.innerHTML = forbiddenHtml; return; }
    const sel = new Set();
    const zones = [...new Set(st.assets.map((a) => a.zone).filter(Boolean))].sort(byTh);
    const opt = (v, t, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`;
    view.innerHTML = `<div class="qz">
      <a class="back" href="#/requests">← กลับไปใบแจ้งซ่อม</a>
      <div class="page-head"><div><h1>ปริ๊น QR แจ้งซ่อมด่วน</h1>
        <p class="muted" id="qzDesc"></p></div></div>
      ${isLocal() ? '<div class="card card-pad qk-warn">⚠ ตอนนี้เปิดจากเครื่องทดสอบ (localhost) — QR จะลิงก์มาที่เครื่องนี้ <b>ให้ปริ๊นจากเว็บจริงเท่านั้น</b></div>' : ''}
      ${st.user.role === 'admin' && api.notifyGet ? '<div class="card qz-notify" id="qzNotify"><div class="card-pad muted">กำลังโหลดการตั้งค่าแจ้งเตือน…</div></div>' : ''}
      <div class="pm-tabs seg" role="tablist" aria-label="ชนิด QR">${MODES.map(([k, t]) => `<button type="button" role="tab" data-qm="${k}">${t}</button>`).join('')}</div>
      <div class="card">
        <div class="filters qr-filters">
          <select id="qzZone" aria-label="โซน">${opt('', 'ทุกโซน', pf.zone)}${zones.map((z) => opt(z, z, pf.zone)).join('')}</select>
          <select id="qzLoc" aria-label="ตำแหน่ง"></select>
          <input id="qzQ" type="search" value="${esc(pf.q)}">
          <select id="qzPer" aria-label="จำนวนต่อแผ่น">${Object.entries(LAYOUTS).map(([k, l]) => opt(k, l.th, pf.per)).join('')}</select>
        </div>
        <div class="sk-bulk" id="qzBulk"></div>
        <div id="qzList"></div></div></div>`;
    const root = view.querySelector('.qz');   // ผูก event กับกล่องของหน้านี้ (ไม่ใช่ #view ที่ใช้ร่วมทุกหน้า)
    let rows = [];
    const $ = (id) => document.getElementById(id);
    // รายการตามชนิด: เครื่องจักร / ห้อง (โซน + ตำแหน่ง) / โซน → { id, name, code, sub, url, kind }
    const unit = () => ({ machine: 'เครื่อง', room: 'ห้อง', zone: 'โซน' }[pf.mode]);
    const source = () => {
      if (pf.mode === 'machine') return st.assets.map((a) => ({ id: a.id, name: a.name, code: a.code, sub: `${a.location} · ${a.zone}`, zone: a.zone, loc: a.location, url: quickUrl(a.id), kind: 'machine' }));
      if (pf.mode === 'room') {
        const m = new Map();
        st.assets.forEach((a) => { if (!a.location) return; const k = a.zone + '|' + a.location; m.set(k, (m.get(k) || 0) + 1); });
        return [...m].map(([k, n]) => { const [z, l] = k.split('|'); return { id: k, name: l, code: `${z} · ${n} เครื่อง`, sub: z, zone: z, loc: l, n, url: areaUrl(z, l), kind: 'room' }; })
          .sort((x, y) => byTh(x.zone, y.zone) || byTh(x.name, y.name));
      }
      return zones.map((z) => { const ms = st.assets.filter((a) => a.zone === z); const rs = new Set(ms.map((a) => a.location)).size;
        return { id: z, name: z, code: `${rs} ห้อง · ${ms.length} เครื่อง`, sub: '', zone: z, loc: '', url: areaUrl(z), kind: 'zone' }; });
    };
    const drawMode = () => {
      root.querySelectorAll('[data-qm]').forEach((b) => { b.setAttribute('aria-pressed', b.dataset.qm === pf.mode); b.setAttribute('aria-selected', b.dataset.qm === pf.mode); });
      $('qzDesc').innerHTML = { machine: '1 QR ต่อ 1 เครื่องจักร · ติดที่ตัวเครื่อง',
        room: '1 QR ต่อ 1 ห้อง / ตำแหน่ง · ติดที่ประตูหรือผนังห้อง — สแกนแล้ว<b>เลือกเครื่องในห้อง</b> หรือแจ้งปัญหาอื่น (ไฟ น้ำรั่ว ประตู แอร์)',
        zone: '1 QR ต่อ 1 โซน · ติดทางเข้าโซน — สแกนแล้วเลือกห้อง → เลือกเครื่อง หรือแจ้งปัญหาอื่นในโซน' }[pf.mode] +
        ' · ปริ๊นกระดาษ A4 แล้วตัดตามเส้นประ (แนะนำให้เคลือบพลาสติก) · <a href="manual-qr.html" target="_blank" rel="noopener">📖 คู่มือแจ้งซ่อมด่วน QR</a>';
      $('qzLoc').hidden = pf.mode === 'zone';
      $('qzZone').hidden = false;
      $('qzQ').placeholder = pf.mode === 'machine' ? 'ค้นหาชื่อ / รหัสเครื่อง…' : pf.mode === 'room' ? 'ค้นหาชื่อห้อง…' : 'ค้นหาโซน…';
    };
    const drawLoc = () => {
      const locs = [...new Set(st.assets.filter((a) => !pf.zone || a.zone === pf.zone).map((a) => a.location).filter(Boolean))].sort(byTh);
      if (pf.loc && !locs.includes(pf.loc)) pf.loc = '';
      $('qzLoc').innerHTML = opt('', 'ทุกตำแหน่ง', pf.loc) + locs.map((l) => opt(l, l, pf.loc)).join('');
    };
    const bulk = () => {
      const per = Number(pf.per);
      $('qzBulk').innerHTML = `<label class="check"><input type="checkbox" id="qzAll" ${rows.length && rows.every((a) => sel.has(a.id)) ? 'checked' : ''}> เลือกทั้งหมดที่แสดง (${rows.length})</label>
        <button type="button" class="btn sm primary" id="qzPrint" ${sel.size ? '' : 'disabled'}>🖨 ปริ๊น QR (${sel.size} ${unit()} · ${Math.ceil(sel.size / per) || 0} แผ่น A4)</button>
        ${sel.size ? '<button type="button" class="btn sm" id="qzClear">ล้างที่เลือก</button>' : ''}`;
    };
    const draw = () => {
      const q = pf.q.trim().toLowerCase();
      rows = source().filter((a) => (!pf.zone || a.zone === pf.zone) && (pf.mode === 'zone' || !pf.loc || a.loc === pf.loc) &&
        (!q || [a.name, a.code, a.sub].join(' ').toLowerCase().includes(q)));
      const head = { machine: ['เครื่องจักร', 'ตำแหน่ง · โซน'], room: ['ห้อง / ตำแหน่ง', 'โซน · จำนวนเครื่อง'], zone: ['โซน', 'จำนวนห้อง · เครื่อง'] }[pf.mode];
      $('qzList').innerHTML = rows.length ? `<div style="overflow-x:auto"><table class="sk-table">
        <thead><tr><th class="ck"></th><th>${head[0]}</th><th class="hide-sm">${head[1]}</th></tr></thead>
        <tbody>${rows.map((a) => `<tr><td class="ck"><input type="checkbox" data-qa="${esc(a.id)}" ${sel.has(a.id) ? 'checked' : ''} aria-label="เลือก ${esc(a.name)}"></td>
          <td><div class="row-title">${esc(a.name)}</div>${a.kind === 'zone' ? '' : `<div class="row-sub ${a.kind === 'machine' ? 'mono' : ''}">${esc(a.kind === 'machine' ? a.code : a.zone)}</div>`}</td>
          <td class="hide-sm row-sub">${esc(a.kind === 'machine' ? a.sub : a.code)}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">ไม่พบรายการตามเงื่อนไข</div>';
      bulk();
    };
    root.querySelectorAll('[data-qm]').forEach((b) => b.addEventListener('click', () => { if (pf.mode === b.dataset.qm) return; pf.mode = b.dataset.qm; sel.clear(); drawMode(); draw(); }));
    drawMode();
    if ($('qzNotify')) notifyCard($('qzNotify'));
    root.addEventListener('change', (e) => {
      const c = e.target.closest('[data-qa]');
      if (c) { if (c.checked) sel.add(c.dataset.qa); else sel.delete(c.dataset.qa); bulk(); return; }
      if (e.target.id === 'qzAll') { rows.forEach((a) => (e.target.checked ? sel.add(a.id) : sel.delete(a.id))); draw(); return; }
      if (e.target.id === 'qzZone') { pf.zone = e.target.value; drawLoc(); draw(); }
      if (e.target.id === 'qzLoc') { pf.loc = e.target.value; draw(); }
      if (e.target.id === 'qzPer') { pf.per = e.target.value; bulk(); }
    });
    $('qzQ').addEventListener('input', (e) => { pf.q = e.target.value; draw(); });
    root.addEventListener('click', (e) => {
      if (e.target.closest('#qzClear')) { sel.clear(); draw(); return; }
      if (e.target.closest('#qzPrint')) printQr(source().filter((a) => sel.has(a.id)), pf.per);
    });
    drawLoc(); draw();
  };

  // ---------- แจ้งเตือนเข้า Microsoft Teams (Admin) ----------
  // ใบแจ้งซ่อมด่วนจาก QR ใหม่ → ฐานข้อมูลส่งการ์ดเข้าช่อง Teams ผ่าน Workflow URL (ตั้งค่าที่นี่)
  // แปลข้อความผิดพลาดจาก Telegram (detail = เนื้อหาที่ Telegram ตอบกลับ) ให้อ่านง่าย
  function tgErr(t) {
    let m = String(t || '');
    try { m = JSON.parse(m).description || m; } catch (e) { /* ไม่ใช่ JSON */ }
    if (/kicked|not a member|bot is not a member/i.test(m)) return 'บอทไม่ได้อยู่ในกลุ่มแล้ว — เพิ่มบอทเข้ากลุ่มใหม่';
    if (/chat not found/i.test(m)) return 'ไม่พบกลุ่ม — กด "ค้นหากลุ่ม" แล้วเลือกใหม่';
    if (/upgraded to a supergroup/i.test(m)) return 'กลุ่มถูกอัปเกรดเป็น supergroup — กด "ค้นหากลุ่ม" แล้วเลือกใหม่';
    if (/webhook is active/i.test(m)) return 'บอทนี้ตั้ง webhook ไว้ ใช้ค้นหากลุ่มไม่ได้ — สร้างบอทใหม่สำหรับ iNEO';
    if (/unauthorized|401/i.test(m)) return 'Bot token ไม่ถูกต้อง';
    return m;
  }

  async function notifyCard(box) {
    let s;
    try { s = await api.notifyGet(); } catch (e) { box.innerHTML = `<div class="card-pad bad">โหลดการตั้งค่าแจ้งเตือนไม่สำเร็จ: ${esc(e.message)}</div>`; return; }
    if (!document.body.contains(box)) return;
    const chName = (l) => (l.channel === 'telegram' ? 'Telegram' : 'Teams');
    const st8 = (l) => (l.note && /^ERROR/.test(l.note) ? ['bad', '❌ ' + l.note] : l.error_msg ? ['bad', '❌ ' + l.error_msg] : l.timed_out ? ['bad', '❌ หมดเวลา']
      : l.status_code >= 200 && l.status_code < 300 ? ['good', '✓ ส่งถึง ' + chName(l) + ' (' + l.status_code + ')']
      : l.status_code ? ['bad', '❌ HTTP ' + l.status_code + (l.detail ? ' · ' + tgErr(l.detail) : '')] : ['muted', l.note || 'กำลังส่ง / ไม่มีผลตอบกลับ']);
    const tgOk = s.tgHasToken && s.tgChatId;
    box.innerHTML = `<div class="card-head wrap"><h2>🔔 แจ้งเตือนเข้า Microsoft Teams</h2>
        <span class="badge ${s.enabled && s.hasUrl ? 'tone-green' : 'tone-gray'}">${s.enabled && s.hasUrl ? 'เปิดอยู่' : s.hasUrl ? 'ปิดอยู่' : 'ยังไม่ได้ตั้งค่า'}</span></div>
      <div class="card-pad">
        <p class="row-sub" style="margin:0 0 10px">เมื่อมี<b>ใบแจ้งซ่อมด่วนจาก QR</b> (เครื่องจักร / ห้อง / โซน) ระบบส่งการ์ดเข้าช่อง Teams ทันที พร้อมปุ่ม "เปิดใบแจ้งซ่อม" · วิธีสร้าง Workflow URL ดูด้านล่าง</p>
        <div class="form" style="padding:0">
          <div class="field full"><label for="ntUrl">Workflow URL ${s.hasUrl ? `<span class="muted" style="font-weight:400">(ตอนนี้: ${esc(s.urlHint)})</span>` : ''}</label>
            <input id="ntUrl" type="url" autocomplete="off" spellcheck="false" placeholder="${s.hasUrl ? 'เว้นว่าง = ใช้ URL เดิม · วาง URL ใหม่เพื่อเปลี่ยน' : 'https://….logic.azure.com/… หรือ https://….powerplatform.com/…'}">
            <div class="hint">URL นี้เหมือนกุญแจ — ใครมี URL ส่งข้อความเข้าช่องได้ ระบบเก็บไว้ในฐานข้อมูลและแสดงแค่บางส่วน · ไม่ต้องส่ง URL ให้ใครทางแชท</div></div>
          <label class="check full-row"><input type="checkbox" id="ntOn" ${s.enabled ? 'checked' : ''}> เปิดการแจ้งเตือนใบแจ้งซ่อมด่วน (QR)</label></div>
        <div class="actions" style="margin-top:10px"><button type="button" class="btn primary" id="ntSave">บันทึก</button>
          <button type="button" class="btn" id="ntTest" ${s.hasUrl ? '' : 'disabled'}>📨 ส่งข้อความทดสอบ</button>
          ${s.hasUrl ? '<button type="button" class="btn danger" id="ntClear">ลบ URL</button>' : ''}</div>
        <details class="nt-help"><summary><b>วิธีสร้าง Workflow URL ใน Teams (ทำครั้งเดียว ~3 นาที)</b></summary>
          <ol>
            <li>สร้างช่อง (Channel) เช่น <b>"แจ้งซ่อมด่วน"</b> ในทีมของฝ่ายซ่อมบำรุง แล้วเพิ่มสมาชิกที่ต้องรับงานด่วน</li>
            <li>ที่ช่องนั้น กด <b>⋯ (ตัวเลือกเพิ่มเติม) → Workflows</b></li>
            <li>เลือกเทมเพลต <b>"Post to a channel when a webhook request is received"</b> (ส่งไปยังช่องเมื่อได้รับคำขอ webhook)</li>
            <li>ตั้งชื่อ เช่น "iNEO แจ้งซ่อมด่วน" → <b>ถัดไป</b> → ตรวจทีมและช่อง → <b>เพิ่ม Workflow</b></li>
            <li>คัดลอก <b>URL</b> ที่ได้ มาวางในช่องด้านบน → ติ๊ก "เปิดการแจ้งเตือน" → <b>บันทึก</b> → กด <b>ส่งข้อความทดสอบ</b></li>
            <li>ช่างเปิด<b>การแจ้งเตือนของช่อง</b>ในแอป Teams บนมือถือ: ที่ช่อง → ⋯ → การแจ้งเตือนของช่อง → ทุกโพสต์ใหม่</li>
          </ol></details>
      </div>
      <div class="card-head wrap nt-sec"><h2>✈️ แจ้งเตือนเข้ากลุ่ม Telegram</h2>
        <span class="badge ${s.tgEnabled && tgOk ? 'tone-green' : 'tone-gray'}">${s.tgEnabled && tgOk ? 'เปิดอยู่' : tgOk ? 'ปิดอยู่' : 'ยังไม่ได้ตั้งค่า'}</span></div>
      <div class="card-pad">
        <p class="row-sub" style="margin:0 0 10px">ส่งใบแจ้งซ่อมด่วนจาก QR เข้า<b>กลุ่ม Telegram</b> พร้อมปุ่ม "เปิดใบแจ้งซ่อม" — ใช้คู่กับ Teams ได้ (เปิดทั้งสองช่องทางพร้อมกันได้) · วิธีตั้งค่าดูด้านล่าง</p>
        <div class="form" style="padding:0">
          <div class="field full"><label for="tgTok">Bot token ${s.tgHasToken ? `<span class="muted" style="font-weight:400">(ตอนนี้: ${esc(s.tgTokenHint)})</span>` : ''}</label>
            <input id="tgTok" type="password" autocomplete="off" spellcheck="false" placeholder="${s.tgHasToken ? 'เว้นว่าง = ใช้ token เดิม · วาง token ใหม่เพื่อเปลี่ยน' : '123456789:AA…  (ได้จาก @BotFather)'}">
            <div class="hint">Token คือกุญแจของบอท — ห้ามส่งในแชทหรือให้ใคร · ระบบเก็บในฐานข้อมูลและแสดงแค่บางส่วน</div></div>
          <div class="field full"><label>กลุ่มที่จะส่ง</label>
            <div class="tg-pick"><span id="tgCur" class="${s.tgChatId ? '' : 'muted'}">${s.tgChatId ? `<b>${esc(s.tgChatTitle || 'กลุ่ม')}</b> <span class="muted">(${esc(s.tgChatId)})</span>` : 'ยังไม่ได้เลือกกลุ่ม'}</span>
              <button type="button" class="btn sm" id="tgFind">🔍 ค้นหากลุ่ม</button></div>
            <div id="tgChats"></div>
            <div class="hint">เพิ่มบอทเข้ากลุ่มก่อน แล้วพิมพ์ข้อความอะไรก็ได้ในกลุ่ม 1 ครั้ง จากนั้นกด "ค้นหากลุ่ม"</div></div>
          <label class="check full-row"><input type="checkbox" id="tgOn" ${s.tgEnabled ? 'checked' : ''}> เปิดการแจ้งเตือนเข้ากลุ่ม Telegram</label></div>
        <div class="actions" style="margin-top:10px"><button type="button" class="btn primary" id="tgSave">บันทึก Telegram</button>
          <button type="button" class="btn" id="tgTest" ${tgOk ? '' : 'disabled'}>📨 ส่งข้อความทดสอบ</button>
          ${s.tgHasToken || s.tgChatId ? '<button type="button" class="btn danger" id="tgClear">ลบการตั้งค่า Telegram</button>' : ''}</div>
        ${api.repairNotifySet ? `<div class="note-box rh-daily-box"><label class="check"><input type="checkbox" id="rhDaily" ${s.rhDaily !== false ? 'checked' : ''}>
            <span><b>🔧 สรุปกำหนดเปลี่ยนอะไหล่ ทุกวัน 08:00 น.</b> (ประวัติการซ่อม) — ล่วงหน้า 30 / 7 วัน · ครบกำหนด · เลยกำหนด พร้อมเช็คสต็อก + จำนวนรายการรออนุมัติ</span></label>
          <button type="button" class="btn sm" id="rhNow" ${tgOk && s.tgEnabled ? '' : 'disabled'}>📨 ส่งสรุปตอนนี้</button></div>` : ''}
        <details class="nt-help"><summary><b>วิธีตั้งค่า Telegram (ทำครั้งเดียว ~5 นาที)</b></summary>
          <ol>
            <li>ในแอป Telegram ค้นหา <b>@BotFather</b> (มีเครื่องหมายถูกสีฟ้า) → กด <b>Start</b></li>
            <li>พิมพ์ <b>/newbot</b> → ตั้งชื่อบอท เช่น "iNEO แจ้งซ่อม" → ตั้ง username ที่ลงท้ายด้วย <b>bot</b> เช่น ineo_repair_bot</li>
            <li>BotFather จะส่ง <b>token</b> มาให้ (หน้าตา 123456789:AA…) → คัดลอกมาวางในช่อง Bot token ด้านบนเอง</li>
            <li>เปิดกลุ่ม เช่น <b>"แจ้งซ่อมด่วน"</b> → ชื่อกลุ่ม → <b>เพิ่มสมาชิก</b> → ค้นหา username ของบอท → เพิ่ม</li>
            <li>พิมพ์ข้อความอะไรก็ได้ในกลุ่ม 1 ครั้ง → กลับมากด <b>🔍 ค้นหากลุ่ม</b> → เลือกกลุ่ม</li>
            <li>ติ๊ก "เปิดการแจ้งเตือน" → <b>บันทึก Telegram</b> → กด <b>ส่งข้อความทดสอบ</b></li>
            <li>ช่างตั้งให้กลุ่ม<b>ไม่ปิดเสียง</b>บนมือถือ (กดชื่อกลุ่ม → การแจ้งเตือน → เปิด)</li>
          </ol>
          <div class="row-sub">ค้นหาไม่เจอ? ลองพิมพ์ <b>/start@ชื่อบอท</b> ในกลุ่มแล้วค้นหาอีกครั้ง (Telegram เก็บข้อความให้บอทอ่านได้ภายใน 24 ชม.)</div></details>
      </div>
      ${s.log.length ? `<div class="card-pad nt-sec"><h3 class="prj-h3" style="margin-top:0">ประวัติการส่งล่าสุด</h3><ul class="nt-log">${s.log.slice(0, 10).map((l) => { const [c, t] = st8(l);
          return `<li><span>${fmt(l.at)}</span><span>${chName(l)} · ${l.kind === 'test' ? 'ทดสอบ' : l.kind === 'repair_daily' ? 'สรุปอะไหล่' : esc(l.request_number || '-')}</span><span class="${c}">${esc(t)}</span></li>`; }).join('')}</ul>
        <div class="row-sub">✓ = ปลายทางรับข้อความแล้ว · Teams ขึ้น ✓ แต่ไม่เห็นในช่อง ให้เปิด Workflow ดู "ประวัติการเรียกใช้ (Run history)"</div></div>` : ''}`;
    const $ = (id) => document.getElementById(id);
    let pick = null;
    $('tgFind').onclick = async () => {
      const b = $('tgFind'), out = $('tgChats');
      b.disabled = true; out.innerHTML = '<div class="muted" style="margin-top:6px">กำลังถาม Telegram…</div>';
      try {
        const chats = await api.notifyTgDetect($('tgTok').value.trim());
        out.innerHTML = chats.length ? `<div class="tg-list">${chats.map((c, i) => `<label class="check"><input type="radio" name="tgc" value="${i}"> <b>${esc(c.title || '(ไม่มีชื่อ)')}</b> <span class="muted">${esc(c.id)}</span></label>`).join('')}</div>`
          : '<div class="bad" style="margin-top:6px">ไม่พบกลุ่ม — เพิ่มบอทเข้ากลุ่มแล้วพิมพ์ข้อความในกลุ่ม 1 ครั้ง จากนั้นค้นหาอีกครั้ง</div>';
        out.querySelectorAll('input[name=tgc]').forEach((r) => { r.onchange = () => { pick = chats[+r.value]; $('tgCur').innerHTML = `<b>${esc(pick.title || 'กลุ่ม')}</b> <span class="muted">(${esc(pick.id)})</span> <span class="warn">· ยังไม่บันทึก</span>`; }; });
        if (chats.length === 1) out.querySelector('input').click();
      } catch (e) { out.innerHTML = `<div class="bad" style="margin-top:6px">${esc(tgErr(e.message))}</div>`; }
      b.disabled = false;
    };
    $('tgSave').onclick = async () => {
      const d = { tgToken: $('tgTok').value.trim(), tgEnabled: $('tgOn').checked };
      if (pick) Object.assign(d, { tgChatId: String(pick.id), tgChatTitle: pick.title || '' });
      if (d.tgEnabled && !(s.tgHasToken || d.tgToken)) return toast('กรุณาใส่ Bot token ก่อน', 'err');
      if (d.tgEnabled && !(s.tgChatId || pick)) return toast('กรุณากด "ค้นหากลุ่ม" แล้วเลือกกลุ่มก่อน', 'err');
      $('tgSave').disabled = true;
      try { await api.notifySave(d); toast('บันทึกการตั้งค่า Telegram แล้ว'); notifyCard(box); }
      catch (e) { toast('บันทึกไม่สำเร็จ: ' + esc(e.message), 'err'); $('tgSave').disabled = false; }
    };
    $('tgTest').onclick = async () => {
      $('tgTest').disabled = true;
      try { await api.notifyTest('telegram'); toast('ส่งข้อความทดสอบแล้ว — ดูที่กลุ่ม Telegram (ผลการส่งจะขึ้นด้านล่างภายในไม่กี่วินาที)'); setTimeout(() => notifyCard(box), 4000); }
      catch (e) { toast('ส่งไม่สำเร็จ: ' + esc(e.message), 'err'); $('tgTest').disabled = false; }
    };
    if ($('rhDaily')) $('rhDaily').onchange = async (e) => {
      try { await api.repairNotifySet(e.target.checked); toast(e.target.checked ? 'เปิดสรุปกำหนดเปลี่ยนอะไหล่ทุกวัน 08:00 น.' : 'ปิดสรุปรายวันแล้ว'); }
      catch (err) { toast(esc(err.message), 'err'); e.target.checked = !e.target.checked; }
    };
    if ($('rhNow')) $('rhNow').onclick = async () => {
      $('rhNow').disabled = true;
      try { const x = await api.repairDailyNotify(); toast(`ส่งสรุปเข้า Telegram แล้ว — กำหนดเปลี่ยน ${x.items || 0} รายการ · รออนุมัติ ${x.pending || 0}`); setTimeout(() => notifyCard(box), 4000); }
      catch (err) { toast('ส่งไม่สำเร็จ: ' + esc(err.message), 'err'); $('rhNow').disabled = false; }
    };
    const tc = $('tgClear');
    if (tc) tc.onclick = async () => {
      if (!confirm('ลบ Bot token และกลุ่ม Telegram? การแจ้งเตือนเข้า Telegram จะหยุดทันที')) return;
      try { await api.notifySave({ clearTg: true }); toast('ลบการตั้งค่า Telegram แล้ว'); notifyCard(box); } catch (e) { toast(esc(e.message), 'err'); }
    };
    $('ntSave').onclick = async () => {
      $('ntSave').disabled = true;
      try { await api.notifySave({ teamsUrl: $('ntUrl').value.trim(), enabled: $('ntOn').checked }); toast('บันทึกการตั้งค่าแจ้งเตือนแล้ว'); notifyCard(box); }
      catch (e) { toast('บันทึกไม่สำเร็จ: ' + esc(e.message), 'err'); $('ntSave').disabled = false; }
    };
    $('ntTest').onclick = async () => {
      $('ntTest').disabled = true;
      try { await api.notifyTest(); toast('ส่งข้อความทดสอบแล้ว — ดูที่ช่อง Teams (ผลการส่งจะขึ้นด้านล่างภายในไม่กี่วินาที)'); setTimeout(() => notifyCard(box), 4000); }
      catch (e) { toast('ส่งไม่สำเร็จ: ' + esc(e.message), 'err'); $('ntTest').disabled = false; }
    };
    const cl = $('ntClear');
    if (cl) cl.onclick = async () => {
      if (!confirm('ลบ Workflow URL? การแจ้งเตือนเข้า Teams จะหยุดทันที')) return;
      try { await api.notifySave({ clearUrl: true, enabled: false }); toast('ลบ URL แล้ว'); notifyCard(box); } catch (e) { toast(esc(e.message), 'err'); }
    };
  }

  async function printQr(list, per) {
    if (!list.length) return;
    if (isLocal() && !confirm('กำลังปริ๊นจากเครื่องทดสอบ (localhost) — QR จะใช้กับเว็บจริงไม่ได้ ต้องการปริ๊นต่อหรือไม่?')) return;
    toast(`กำลังสร้าง QR ${list.length} ดวง…`);
    let svgs;
    // QR ห้อง/โซน ใช้ลิงก์ยาวกว่า (ชื่อภาษาไทย) → จุด QR เล็กลงเล็กน้อยให้พอดีกรอบ
    try { svgs = await Promise.all(list.map((a) => MFN.STOCK.qrSvg(a.url, a.kind === 'machine' ? 4 : 3))); } catch (e) { return toast(esc(e.message), 'err'); }
    let area = document.getElementById('qrPrint');
    if (!area) { area = document.createElement('div'); area.id = 'qrPrint'; document.body.appendChild(area); }
    area.className = 'qr-print per-' + per;
    const steps = (a) => (a.kind === 'machine' ? '<li>สแกนด้วยกล้องมือถือ</li><li>เข้าสู่ระบบ (ถ้ายังไม่ได้เข้า)</li><li>เลือกอาการ · ถ่ายรูป 2 รูป · กดส่ง</li>'
      : `<li>สแกนด้วยกล้องมือถือ แล้วเข้าสู่ระบบ</li><li>${a.kind === 'zone' ? 'เลือกห้อง → ' : ''}เลือกเครื่องจักร หรือ "แจ้งปัญหาอื่น" (ไฟ น้ำรั่ว ประตู แอร์)</li><li>เลือกอาการ · ถ่ายรูป 2 รูป · กดส่ง</li>`);
    area.innerHTML = list.map((a, i) => `<div class="qr-label ${a.kind !== 'machine' ? 'qr-area' : ''}">
      <div class="qr-lhead">🚨 สแกนเพื่อแจ้งซ่อมด่วน${a.kind === 'room' ? ' · ห้องนี้' : a.kind === 'zone' ? ' · โซนนี้' : ''}</div>
      <div class="qr-lbody"><div class="qr-code">${svgs[i]}</div>
        <div class="qr-ltxt"><div class="qr-lname">${esc(a.name)}</div><div class="qr-lcode">${esc(a.code)}</div>
          ${a.kind === 'machine' ? `<div class="qr-lsub">${esc(a.sub)}</div>` : ''}
          <ol class="qr-steps">${steps(a)}</ol></div></div>
      <div class="qr-lfoot">ฝ่ายซ่อมบำรุง · iNEO</div></div>`).join('');
    document.body.classList.add('printing-qr');
    const done = () => { document.body.classList.remove('printing-qr'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 200);
  }
})();

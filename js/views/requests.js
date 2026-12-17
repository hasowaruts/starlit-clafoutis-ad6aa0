// หน้าจอใบแจ้งซ่อม: ภาพรวม, รายการ, แจ้งซ่อมใหม่, รายละเอียด + การเปลี่ยนสถานะ
(function () {
  const S = MFN.Status;
  const st = MFN.state;
  const api = MFN.api;
  const cfg = APP_CONFIG;
  const { esc, fmt, rel, statusBadge, prioBadge, syncTag, assetOfReq, typeLabel, techOf, deptName, can, visible, toast, modal, loadingHtml, forbiddenHtml } = MFN.ui;

  // ป้ายแจ้งซ่อมด่วน (สแกน QR ที่เครื่อง) · ใบด่วนที่ยังรออนุมัติขึ้นบนสุดของรายการ
  const qrTag = (r) => (r.channel === 'qr' ? '<span class="qr-tag" title="แจ้งซ่อมด่วนจากการสแกน QR ที่เครื่องจักร">🚨 ด่วน (QR)</span> ' : '');
  const qrWaiting = (r) => (r.channel === 'qr' && ['SUBMITTED', 'SUP_APPROVED'].includes(r.status) ? 1 : 0);
  function requestTable(rows) {
    return `<div style="overflow-x:auto"><table>
      <thead><tr><th>เลขที่ / เรื่อง</th><th class="hide-sm">เครื่องจักร / แผนก</th><th>ความเร่งด่วน</th><th>สถานะ</th><th class="hide-sm">อัพเดท</th></tr></thead>
      <tbody>${rows.map((r) => `
        <tr data-id="${esc(r.id)}" class="${st.recentlyChanged.has(r.id) ? 'highlight' : ''}${qrWaiting(r) ? ' qr-row' : ''}">
          <td><div class="row-title">${qrTag(r)}${esc(r.title)}</div>
            <div class="row-sub"><span class="mono">${esc(r.number)}</span>${r.d365WorkOrderId ? ` · <span class="mono">${esc(r.d365WorkOrderId)}</span>` : ''}</div></td>
          <td class="hide-sm"><div>${esc(assetOfReq(r).name)}</div><div class="row-sub">${esc(assetOfReq(r).location)} · ${esc(deptName(r.department))}</div></td>
          <td>${prioBadge(r.priority)}</td>
          <td>${statusBadge(r.status)}${downTag(r)}<div class="row-sub">${syncTag(r)}</div></td>
          <td class="hide-sm row-sub">${rel(r.updatedAt)}</td>
        </tr>`).join('')}</tbody></table></div>`;
  }
  // ป้ายเครื่องหยุด: กำลังหยุด = นับเวลาสด, หยุดแล้ว = เวลารวม
  const isDownNow = (r) => r.machineDown && r.downAt && !r.upAt;
  function downTag(r) {
    if (!r.machineDown || !r.downAt) return '';
    if (!r.upAt) return ` <span class="down-tag live">⛔ หยุด <span data-live-since="${new Date(r.downAt).getTime()}" data-live="dur">${MFN.downtime.dur(Date.now() - new Date(r.downAt).getTime())}</span></span>`;
    return ` <span class="down-tag">⏱ หยุด ${MFN.downtime.dur(new Date(r.upAt) - new Date(r.downAt))}</span>`;
  }
  function bindRows(view) {
    view.querySelectorAll('tr[data-id]').forEach((tr) =>
      tr.addEventListener('click', () => { location.hash = '#/requests/' + tr.dataset.id; }));
  }

  // ---------- ภาพรวม ----------
  MFN.views.dashboard = async function (view) {
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const reqs = visible(await api.listRequests());
    if (!live()) return;
    const open = reqs.filter((r) => S.isOpen(r.status));
    const count = (s) => reqs.filter((r) => r.status === s).length;
    const critical = open.filter((r) => r.priority === 1).length;

    // บทบาทที่มีขั้นตอนต้องทำ (อนุมัติ/ซ่อม/ปิดงาน) เห็น "รอคุณดำเนินการ" แทน "รออะไหล่"
    const role = st.user.role;
    const mine = open.filter((r) => S.waitsFor(r.status, role));
    const actor = ['admin', 'manager', 'supervisor', 'technician'].includes(role);
    // [ชื่อ, ค่า, ลิงก์, เน้นสีแดง, ไอคอน, สีไอคอน]
    const kpis = [
      ['งานที่เปิดอยู่', open.length, '#/requests?status=OPEN', false, 'inbox', 'blue'],
      actor ? ['รอคุณดำเนินการ', mine.length, '#/requests?status=MINE', mine.length > 0, 'bell', 'violet']
        : ['รออะไหล่', count('WAITING_PARTS'), '#/requests?status=WAITING_PARTS', false, 'box', 'orange'],
      ['รออนุมัติ (ขั้น 1 + 2)', count('SUBMITTED') + count('SUP_APPROVED'), '#/requests?status=APPROVAL', false, 'check', 'cyan'],
      ['กำลังซ่อม', count('IN_PROGRESS'), '#/requests?status=IN_PROGRESS', false, 'wrench', 'amber'],
      ['งานวิกฤต (P1) ค้าง', critical, '#/requests?status=OPEN&priority=1', critical > 0, 'alert', 'red'],
      ['เครื่องจักรหยุดอยู่', reqs.filter(isDownNow).length, '#/requests?down=1', reqs.some(isDownNow), 'power', 'red']
    ];
    // สรุปงาน PM (เฉพาะบทบาทฝ่ายซ่อมบำรุง)
    let pmCard = '';
    // วันนี้ใครอยู่กะไหน (ฝ่ายซ่อมบำรุง)
    if (can('shift') && MFN.views.shiftToday) { try { pmCard += await MFN.views.shiftToday(); } catch (e) { /* ไม่ขัดหน้าภาพรวม */ } }
    if (can('pm') && MFN.views.pmSummary) { try { pmCard += await MFN.views.pmSummary(); } catch (e) { /* ไม่ขัดหน้าภาพรวม */ } }
    if (can('ot') && MFN.views.otSummary) { try { pmCard += await MFN.views.otSummary(); } catch (e) { /* ไม่ขัดหน้าภาพรวม */ } }
    if (can('stock') && MFN.views.stockSummary) { try { pmCard += await MFN.views.stockSummary(); } catch (e) { /* ไม่ขัดหน้าภาพรวม */ } }
    // Capacity Standard ของทุก Product — ผู้ใช้ทุกคนเห็น (คนที่ไม่มีสิทธิ์แผนผลิตเห็นค่าสรุปที่เผยแพร่ล่าสุด)
    let capCard = '';
    if (MFN.views.simCapacitySummary) { try { capCard = await MFN.views.simCapacitySummary(); } catch (e) { capCard = ''; } }
    // ภาพรวมการผลิตสไตล์ 3D (กราฟรายวัน + Top 5) — ทุกคนเห็นค่าสรุป
    let prod3d = null;
    if (MFN.views.prodDash3d) { try { prod3d = await MFN.views.prodDash3d(); } catch (e) { prod3d = null; } }
    if (!live()) return;
    // เครื่องที่หยุดอยู่ตอนนี้ เรียงจากหยุดนานที่สุด
    const downNow = reqs.filter(isDownNow).sort((a, b) => new Date(a.downAt) - new Date(b.downAt));
    const downCard = downNow.length ? `
      <div class="card down-now" style="margin-bottom:16px">
        <div class="card-head"><h2>⛔ เครื่องจักรที่หยุดอยู่ตอนนี้ (${downNow.length})</h2><a href="#/requests?down=1">ดูทั้งหมด</a></div>
        <ul class="down-list">${downNow.slice(0, 6).map((r) => `
          <li data-href="#/requests/${esc(r.id)}" tabindex="0">
            <div class="dl-main"><div class="row-title">${esc(assetOfReq(r).name)}</div>
              <div class="row-sub"><span class="mono">${esc(r.number)}</span> · ${esc(r.title)}</div></div>
            <div class="dl-side">${statusBadge(r.status)}
              <div class="down-clock-sm mono" data-live-since="${new Date(r.downAt).getTime()}">${MFN.downtime.clock(Date.now() - new Date(r.downAt).getTime())}</div></div>
          </li>`).join('')}</ul></div>` : '';

    const openCount = (s) => open.filter((r) => r.status === s).length + (s === 'IN_PROGRESS' ? open.filter((r) => r.status === 'WAITING_PARTS').length : 0);
    const flowOpen = S.flow.filter((s) => s !== 'CLOSED');
    const pipeMax = Math.max(1, ...flowOpen.map(openCount));
    const pipeline = flowOpen.map((s) => {
      const n = openCount(s);
      return `<a class="pipe" href="#/requests?status=${s}">
        <div class="n">${n}</div><div class="t">${esc(S.defs[s].th)}</div>
        <div class="bar"><i class="fill-${S.defs[s].tone}" style="width:${(n / pipeMax) * 100}%"></i></div></a>`;
    }).join('');

    const events = [];
    reqs.forEach((r) => r.history.forEach((h) => events.push({ r, h })));
    events.sort((a, b) => b.h.at.localeCompare(a.h.at));
    const recent = events.slice(0, 8).map(({ r, h }) => `
      <li><div class="body">
        <div class="tl-head">${statusBadge(h.status)}<span class="src ${h.source === 'D365' ? 'd365' : 'portal'}">${h.source === 'D365' ? 'D365' : 'Portal'}</span></div>
        <div class="ttl"><a href="#/requests/${esc(r.id)}">${esc(r.number)}</a> · ${esc(r.title)}</div>
        <div class="tl-meta">${esc(h.by)} · ${rel(h.at)}</div>
      </div></li>`).join('');

    const urgent = open.filter((r) => r.priority <= 2)
      .sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt)).slice(0, 5);
    const scope = can('allDepts') ? 'ทุกแผนก' : deptName(st.user.departmentCode);

    // ส่วนหัวมีภาพออฟฟิศบริษัทเป็นฉากหลังแบบจาง (img/office-hero.jpg)
    view.innerHTML = `${prod3d ? prod3d.html : ''}
      <section class="dash-hero">
      <div class="page-head"><div><h1>ภาพรวมงานซ่อมบำรุง</h1>
        <p class="muted">${esc(scope)} · สถานะอัพเดทอัตโนมัติจาก D365 ทุก ${Math.round(cfg.pollIntervalMs / 1000)} วินาที</p></div>
        <div class="actions">${can('reports') ? '<a class="btn" href="#/reports">ดูแผนภูมิ</a>' : ''}<a class="btn primary" href="#/new">+ แจ้งซ่อมใหม่</a></div></div>
      <div class="kpis kpis-6">${kpis.map(([l, v, href, alert, ic, tone]) =>
        `<a class="card kpi" href="${href}"><span class="kpi-ic tone-${tone}">${MFN.ui.icon(ic)}</span>
          <div class="label">${l}</div><div class="value ${alert ? 'alert' : ''}">${v}</div></a>`).join('')}</div>
      </section>
      ${downCard}
      ${capCard}
      ${pmCard}
      <div class="card" style="margin-bottom:16px">
        <div class="card-head"><h2>งานที่เปิดอยู่ตามขั้นตอน</h2><span class="muted" style="font-size:13px">รวม "รออะไหล่" ในขั้นกำลังซ่อม</span></div>
        <div class="pipeline">${pipeline}</div>
      </div>
      <div class="grid grid-2">
        <div class="card"><div class="card-head"><h2>งานเร่งด่วนที่ยังเปิดอยู่</h2><a href="#/requests?status=OPEN">ดูทั้งหมด</a></div>
          ${urgent.length ? requestTable(urgent) : '<div class="empty">ไม่มีงานเร่งด่วน</div>'}</div>
        <div class="card"><div class="card-head"><h2>ความเคลื่อนไหวล่าสุด</h2></div>
          ${recent ? `<ul class="recent">${recent}</ul>` : '<div class="empty">ยังไม่มีข้อมูล</div>'}</div>
      </div>`;
    bindRows(view);
    if (prod3d) prod3d.bind();
    view.querySelectorAll('.down-list [data-href], .cap-table tr[data-href]').forEach((li) => {
      const go = () => { location.hash = li.dataset.href; };
      li.addEventListener('click', go);
      li.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
  };

  // ---------- รายการ ----------
  MFN.views.list = async function (view, query) {
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const reqs = visible(await api.listRequests());
    if (!live()) return;
    const f = { status: query.get('status') || '', priority: query.get('priority') || '', dept: query.get('dept') || '', down: query.get('down') || '', q: query.get('q') || '' };
    const opt = (pairs, cur) => pairs.map(([v, t]) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(t)}</option>`).join('');

    const statusOpts = opt([['', 'ทุกสถานะ'], ['OPEN', 'งานที่เปิดอยู่ทั้งหมด'], ['MINE', '★ รอฉันดำเนินการ'], ['APPROVAL', 'รออนุมัติ (ขั้น 1 + 2)'], ['QR', '🚨 แจ้งด่วน (QR) ที่ยังเปิดอยู่']].concat(Object.keys(S.defs).map((k) => [k, S.defs[k].th])), f.status);
    const prioOpts = opt([['', 'ทุกความเร่งด่วน']].concat(Object.keys(S.priorities).map((k) => [k, 'P' + k + ' ' + S.priorities[k].th])), f.priority);
    const deptOpts = opt([['', 'ทุกแผนก']].concat(st.departments.map((d) => [d.code, d.name])), f.dept);

    view.innerHTML = `
      <div class="page-head"><div><h1>ใบแจ้งซ่อม</h1><p class="muted" id="countLine"></p></div>
        <div class="actions">${can('qrPrint') ? '<a class="btn" href="#/qr">🖨 ปริ๊น QR แจ้งซ่อมด่วน</a>' : ''}<a class="btn primary" href="#/new">+ แจ้งซ่อมใหม่</a></div></div>
      <div class="card">
        <div class="filters">
          <input id="fq" type="search" placeholder="ค้นหาเลขที่, เรื่อง, เครื่องจักร, WO…" value="${esc(f.q)}">
          <select id="fs" aria-label="สถานะ">${statusOpts}</select>
          <select id="fp" aria-label="ความเร่งด่วน">${prioOpts}</select>
          <select id="fdown" aria-label="สถานะเครื่องจักร">${opt([['', 'เครื่องจักร: ทุกใบ'], ['1', '⛔ เครื่องหยุดอยู่ตอนนี้'], ['all', 'เครื่องเคยหยุด (Breakdown)']], f.down)}</select>
          ${can('allDepts') ? `<select id="fd" aria-label="แผนก">${deptOpts}</select>` : ''}
        </div>
        <div id="tbl"></div>
      </div>`;

    const draw = () => {
      const q = f.q.trim().toLowerCase();
      const rows = reqs.filter((r) => {
        if (f.status === 'OPEN' && !S.isOpen(r.status)) return false;
        if (f.status === 'MINE' && !S.waitsFor(r.status, st.user.role)) return false;
        if (f.status === 'APPROVAL' && !['SUBMITTED', 'SUP_APPROVED'].includes(r.status)) return false;
        if (f.status === 'QR' && !(r.channel === 'qr' && S.isOpen(r.status))) return false;
        if (f.status && !['OPEN', 'MINE', 'APPROVAL', 'QR'].includes(f.status) && r.status !== f.status) return false;
        if (f.priority && String(r.priority) !== f.priority) return false;
        if (f.dept && r.department !== f.dept) return false;
        if (f.down === '1' && !isDownNow(r)) return false;
        if (f.down === 'all' && !r.machineDown) return false;
        if (q) {
          const am = assetOfReq(r);
          const hay = [r.number, r.title, am.code, am.name, am.location, am.zone, r.d365RequestId, r.d365WorkOrderId, r.reporter, r.contactName, deptName(r.department)].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }).sort((a, b) => qrWaiting(b) - qrWaiting(a) || b.updatedAt.localeCompare(a.updatedAt));
      document.getElementById('countLine').textContent = `แสดง ${rows.length} จาก ${reqs.length} รายการ`;
      document.getElementById('tbl').innerHTML = rows.length ? requestTable(rows) : '<div class="empty">ไม่พบใบแจ้งซ่อมตามเงื่อนไข</div>';
      bindRows(view);
    };
    const syncHash = () => {
      const p = new URLSearchParams();
      Object.entries(f).forEach(([k, v]) => v && p.set(k, v));
      history.replaceState(null, '', '#/requests' + (p.toString() ? '?' + p : ''));
    };
    const on = (id, ev, key) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, (e) => { f[key] = e.target.value; syncHash(); draw(); }); };
    on('fq', 'input', 'q'); on('fs', 'change', 'status'); on('fp', 'change', 'priority'); on('fd', 'change', 'dept'); on('fdown', 'change', 'down');
    draw();
  };

  // ---------- แจ้งซ่อมใหม่ ----------
  MFN.views.newRequest = function (view) {
    const u = st.user;
    const typeOpts = Object.entries(S.requestTypes)
      .map(([k, v]) => `<option value="${k}">${esc(k === 'OTHER' ? MFN.ui.OTHER_LABEL : v)}</option>`).join('');
    const deptOpts = st.departments.map((d) => `<option value="${esc(d.code)}" ${d.code === u.departmentCode ? 'selected' : ''}>${esc(d.name)}</option>`).join('');
    const prios = Object.entries(S.priorities).map(([k, p]) => `
      <label class="tone-${p.tone}" style="background:none"><input type="radio" name="priority" value="${k}" ${k === '3' ? 'checked' : ''}>
      <span>P${k} ${esc(p.th)}</span></label>`).join('');

    view.innerHTML = `
      <a class="back" href="#/requests">← กลับไปรายการ</a>
      <div class="page-head"><div><h1>แจ้งซ่อมใหม่</h1>
        <p class="muted">ระบบจะสร้าง Maintenance request ใน D365 ให้อัตโนมัติหลังส่ง</p></div></div>
      <form class="card" id="newForm" novalidate>
        <div class="card-pad form">
          <div class="field full"><label for="title">เรื่องที่แจ้ง <span class="req">*</span></label>
            <input id="title" name="title" maxlength="120" required placeholder="เช่น ปั๊มลมมีเสียงดังผิดปกติ"></div>
          ${machineFieldset('เครื่องจักรที่ต้องการแจ้งซ่อม')}
          <div class="field"><label for="type">ประเภทงาน <span class="req">*</span></label>
            <select id="type" name="type" required>${typeOpts}</select>
            <input id="typeOther" class="other-input" maxlength="100" placeholder="โปรดระบุประเภทงาน" aria-label="ระบุประเภทงาน (อื่นๆ)" hidden></div>
          <div class="field full"><label>ความเร่งด่วน <span class="req">*</span></label><div class="prio-group">${prios}</div>
            <div class="hint">P1 = เครื่องหยุด กระทบการผลิต/ความปลอดภัย</div></div>
          <fieldset class="field full machine-pick">
            <legend>สถานะเครื่องจักรตอนนี้ <span class="req">*</span></legend>
            <div class="down-choice" role="radiogroup" aria-label="สถานะเครื่องจักรตอนนี้">
              <label class="dc-stop"><input type="radio" name="machineDown" value="1"><span>⛔ เครื่องหยุด (Breakdown)</span></label>
              <label class="dc-run"><input type="radio" name="machineDown" value="0"><span>✅ ยังทำงานได้</span></label>
            </div>
            <div class="field" id="downAtField" hidden style="margin-top:12px"><label for="downAt">เครื่องหยุดตั้งแต่</label>
              <input type="datetime-local" id="downAt">
              <div class="hint">ใส่เวลาปัจจุบันไว้ให้แล้ว — ถ้าเครื่องหยุดก่อนหน้านี้ ให้แก้เป็นเวลาที่หยุดจริง ระบบจะเริ่มนับเวลาเครื่องหยุดจากเวลานี้</div></div>
          </fieldset>
          <div class="field full"><label for="description">รายละเอียดอาการ <span class="req">*</span></label>
            <textarea id="description" name="description" required placeholder="อาการที่พบ เกิดขึ้นเมื่อไร มี alarm/code อะไร ได้ทำอะไรไปแล้วบ้าง"></textarea></div>
          <fieldset class="field full machine-pick">
            <legend>ผู้แจ้ง / ผู้ติดต่อ <span class="req">*</span></legend>
            <div class="pick2">
              <div class="field"><label for="pDept">กรองตามฝ่าย</label><select id="pDept"></select>
                <input id="pDeptOther" class="other-input" maxlength="80" placeholder="โปรดระบุฝ่าย" aria-label="ระบุฝ่าย (อื่นๆ)" hidden></div>
              <div class="field"><label for="pName">ชื่อผู้แจ้ง</label>
                <div class="combo">
                  <input id="pName" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="pList"
                    autocomplete="off" spellcheck="false" placeholder="พิมพ์ชื่อ ชื่อเล่น หรือเบอร์ภายใน เพื่อค้นหา…">
                  <button type="button" class="combo-toggle" tabindex="-1" aria-label="แสดงรายชื่อทั้งหมด">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg></button>
                  <ul class="combo-list card" id="pList" role="listbox" hidden></ul>
                </div>
                <input id="pNameOther" class="other-input" maxlength="80" placeholder="โปรดระบุชื่อผู้แจ้ง" aria-label="ระบุชื่อผู้แจ้ง (อื่นๆ)" hidden></div>
            </div>
            <div class="asset-info" id="personInfo"></div>
          </fieldset>
          <div class="field"><label for="contact">เบอร์ติดต่อ</label>
            <input id="contact" name="contact" inputmode="tel" placeholder="เช่น 127 หรือ 08x-xxx-xxxx">
            <div class="hint">เติมเบอร์ภายในให้อัตโนมัติเมื่อเลือกชื่อ แก้ไขได้</div></div>
          <div class="field"><label for="department">แผนกที่แจ้ง</label>
            ${can('chooseDept') ? `<select id="department" name="department">${deptOpts}</select>` : `<div class="readonly">${esc(deptName(u.departmentCode))}</div>`}</div>
          <div class="field"><label>บันทึกโดย (บัญชีที่ login)</label><div class="readonly">${esc(u.name)} <span class="mono muted">(${esc(u.userId)})</span></div></div>
          <div class="field full"><label>รูปก่อนซ่อม <span class="req">*</span> <span class="muted" style="font-weight:400">(ต้องแนบให้ครบ ${S.PHOTOS_BEFORE} รูป)</span></label>
            <div class="dropzone" id="drop" tabindex="0" role="button">แตะเพื่อถ่าย/เลือกรูป หรือลากรูปมาวาง (ต้องแนบ ${S.PHOTOS_BEFORE} รูป)</div>
            <input type="file" id="files" accept="image/*" multiple hidden>
            <div class="thumbs" id="thumbs"></div></div>
        </div>
        <div class="form-foot">
          <a class="btn" href="#/requests">ยกเลิก</a>
          <button class="btn primary" type="submit" id="submitBtn">ส่งใบแจ้งซ่อม</button>
        </div>
      </form>`;

    const form = document.getElementById('newForm');
    const machine = machinePicker(form);
    const person = personPicker(form);

    // ประเภทงาน: เลือก "อื่นๆ โปรดระบุ" → แสดงช่องให้พิมพ์
    const typeOther = form.querySelector('#typeOther');
    form.type.addEventListener('change', () => {
      typeOther.hidden = form.type.value !== 'OTHER';
      if (!typeOther.hidden) typeOther.focus();
      if (form.type.value === 'BREAKDOWN' && !form.machineDown.value) setDown(true);
    });

    // สถานะเครื่องจักร: เลือก "เครื่องหยุด" → ระบุเวลาที่หยุด (ค่าเริ่มต้น = ตอนนี้)
    const downAtField = document.getElementById('downAt').closest('.field');
    const downAt = document.getElementById('downAt');
    function setDown(on) {
      form.querySelector(`input[name=machineDown][value="${on ? 1 : 0}"]`).checked = true;
      syncDown();
    }
    function syncDown() {
      const on = form.machineDown.value === '1';
      downAtField.hidden = !on;
      downAt.max = DT.toLocalInput(Date.now());
      downAt.min = DT.toLocalInput(Date.now() - 30 * 864e5);
      if (on && !downAt.value) downAt.value = DT.toLocalInput(Date.now());
    }
    form.querySelectorAll('input[name=machineDown]').forEach((x) => x.addEventListener('change', syncDown));

    // รูปภาพ: ย่อแล้วอัปโหลดไป Storage ทันทีที่เลือก
    const photos = MFN.ui.photoPicker({ drop: document.getElementById('drop'), input: document.getElementById('files'), thumbs: document.getElementById('thumbs'), max: S.PHOTOS_BEFORE });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const mv = machine.value(), pv = person.value();
      const isOtherType = form.type.value === 'OTHER';
      const isDown = form.machineDown.value === '1';
      const downIso = isDown ? DT.fromLocalInput(downAt.value) : null;
      // ตรวจตามลำดับบนหน้าจอ แล้วพาไปช่องแรกที่ยังไม่ครบ
      const problem =
        (!form.title.value.trim() && ['กรุณาระบุเรื่องที่แจ้ง', form.title]) ||
        mv.problem ||
        (isOtherType && !typeOther.value.trim() && ['กรุณาระบุประเภทงาน', typeOther]) ||
        (!form.machineDown.value && ['กรุณาเลือกสถานะเครื่องจักร: เครื่องหยุด หรือ ยังทำงานได้', form.querySelector('input[name=machineDown]')]) ||
        (isDown && !downIso && ['กรุณาระบุเวลาที่เครื่องหยุด', downAt]) ||
        (isDown && new Date(downIso).getTime() > Date.now() + 60000 && ['เวลาเครื่องหยุดต้องไม่อยู่ในอนาคต', downAt]) ||
        (isDown && new Date(downIso).getTime() < Date.now() - 30 * 864e5 && ['เวลาเครื่องหยุดย้อนหลังได้ไม่เกิน 30 วัน', downAt]) ||
        (!form.description.value.trim() && ['กรุณาระบุรายละเอียดอาการ', form.description]) ||
        pv.problem;
      if (problem) {
        problem[1].focus();
        toast(problem[0], 'err');
        return;
      }
      if (photos.busy()) { toast('กำลังอัปโหลดรูป — รอสักครู่แล้วกดส่งอีกครั้ง', 'err'); return; }
      if (photos.list().length < S.PHOTOS_BEFORE) {
        document.getElementById('drop').scrollIntoView({ block: 'center' });
        toast(`กรุณาแนบรูปก่อนซ่อมให้ครบ ${S.PHOTOS_BEFORE} รูป (ตอนนี้มี ${photos.list().length} รูป)`, 'err'); return;
      }
      const btn = document.getElementById('submitBtn');
      btn.disabled = true; btn.textContent = 'กำลังส่ง…';
      try {
        const r = await api.createRequest({
          title: form.title.value.trim(), type: form.type.value, typeOther: isOtherType ? typeOther.value.trim() : '',
          assetId: mv.assetId, assetOtherName: mv.otherName, assetOtherLocation: mv.otherLocation, assetOtherZone: mv.otherZone,
          priority: form.priority.value, description: form.description.value.trim(),
          department: form.department ? form.department.value : u.departmentCode,
          contact: form.contact.value.trim(), attachments: photos.list(),
          contactName: pv.name, contactDepartment: pv.department,
          machineDown: isDown, downAt: downIso
        });
        toast(`ส่งใบแจ้งซ่อม <b>${esc(r.number)}</b> แล้ว กำลังส่งเข้า D365…`);
        location.hash = '#/requests/' + r.id;
        setTimeout(MFN.app.runSync, 1500);
      } catch (err) {
        toast('ส่งไม่สำเร็จ: ' + esc(err.message), 'err');
        btn.disabled = false; btn.textContent = 'ส่งใบแจ้งซ่อม';
      }
    });
  };

  // ---------- เลือกเครื่องจักร 3 ช่อง: ชื่อเครื่องจักร (พิมพ์ค้นหาได้) / ตำแหน่ง / โซน (เชื่อมกัน) ----------
  // เลือกเครื่อง → เติมตำแหน่งและโซนให้อัตโนมัติ, เลือกโซน/ตำแหน่งก่อน → ค้นหาเฉพาะเครื่องในโซน/ตำแหน่งนั้น
  const byThai = (a, b) => a.localeCompare(b, 'th');
  const machineLabel = (m) => `${m.code}${m.id !== m.code ? ` (ลำดับ ${m.seq})` : ''} · ${m.name}`;
  const SHOW_MAX = 60; // จำนวนรายการสูงสุดที่แสดงในรายการค้นหา

  // ทำให้ข้อความเทียบกันได้แม้พิมพ์ไม่ตรงเป๊ะ: ไม่สนตัวพิมพ์เล็กใหญ่, วรรณยุกต์/ไม้ไต่คู้/การันต์,
  // ช่องว่างและขีด, "เเ" = "แ", เลขศูนย์นำหน้า (01 = 1)
  const TONES = /[็-์]/g;
  const norm = (s) => String(s || '').toLowerCase().replace(/เเ/g, 'แ').replace(TONES, '')
    .replace(/[\s\-_.,()/#]+/g, '').replace(/(^|\D)0+(?=\d)/g, '$1');

  // ตัวอักษรของคำค้นเรียงอยู่ในชื่อตามลำดับหรือไม่ (ใช้หารายการ "ใกล้เคียง" เมื่อพิมพ์ผิด/ตกหล่น)
  function subsequence(q, s) {
    let i = 0, start = -1, end = -1;
    for (let j = 0; j < s.length && i < q.length; j++) {
      if (s[j] === q[i]) { if (start < 0) start = j; end = j; i++; }
    }
    if (i < q.length) return 0;
    const span = end - start + 1;
    return span <= q.length * 2.5 ? q.length / span : 0; // 0–1 ยิ่งติดกันยิ่งใกล้เคียง
  }

  function scoreMachine(m, q, tokens, digits) {
    if (m._n.startsWith(q)) return 100;
    if (m._n.includes(q)) return 85;
    if (digits && m._num === Number(q)) return 90;       // พิมพ์เลขรหัส เช่น 45 → MCMT-045
    if (m._c.includes(q)) return 75;
    if (tokens.length > 1 && tokens.every((t) => m._all.includes(t))) return 65; // หลายคำ ครบทุกคำ
    if (m._l.includes(q)) return 45;                      // ตรงกับชื่อตำแหน่ง
    if (q.length >= 3) { const sub = subsequence(q, m._n); if (sub) return 20 + sub * 20; }
    return 0;
  }

  function highlight(name, raw) {
    const q = raw.trim().toLowerCase();
    const i = q ? name.toLowerCase().indexOf(q) : -1;
    if (i < 0) return esc(name);
    return esc(name.slice(0, i)) + '<mark>' + esc(name.slice(i, i + q.length)) + '</mark>' + esc(name.slice(i + q.length));
  }

  // ---------- ส่วนที่ใช้ร่วม: "อื่นๆ โปรดระบุ" ----------
  const { OTHER, OTHER_LABEL } = MFN.ui;
  const showOther = (el, on) => { el.hidden = !on; };
  function otherItemHtml(i, active, text, what) {
    return `<li role="option" id="${what}${i}" data-i="${i}" class="combo-opt custom${i === active ? ' active' : ''}">
      <div class="co-name">${text ? `${OTHER_LABEL}: “${esc(text)}”` : OTHER_LABEL}</div>
      <div class="co-sub">ไม่มีในรายการ — พิมพ์ระบุเอง</div></li>`;
  }

  // ช่องเลือกเครื่องจักร 3 ช่อง (ใช้ร่วมกับหน้าแผน PM)
  function machineFieldset(legend) {
    return `<fieldset class="field full machine-pick">
            <legend>${esc(legend)} <span class="req">*</span></legend>
            <div class="pick3">
              <div class="field"><label for="mName">ชื่อเครื่องจักร</label>
                <div class="combo">
                  <input id="mName" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="mList"
                    autocomplete="off" spellcheck="false" placeholder="พิมพ์ชื่อหรือรหัสเครื่อง เพื่อค้นหา…">
                  <button type="button" class="combo-toggle" tabindex="-1" aria-label="แสดงรายการเครื่องจักรทั้งหมด">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg></button>
                  <ul class="combo-list card" id="mList" role="listbox" hidden></ul>
                  <input type="hidden" name="assetId" id="assetId">
                </div>
                <input id="mNameOther" class="other-input" maxlength="100" placeholder="โปรดระบุชื่อเครื่องจักร" aria-label="ระบุชื่อเครื่องจักร (อื่นๆ)" hidden></div>
              <div class="field"><label for="mLoc">ตำแหน่งที่ตั้งของเครื่องจักร</label><select id="mLoc"></select>
                <input id="mLocOther" class="other-input" maxlength="100" placeholder="โปรดระบุตำแหน่ง" aria-label="ระบุตำแหน่ง (อื่นๆ)" hidden></div>
              <div class="field"><label for="mZone">โซน</label><select id="mZone"></select>
                <input id="mZoneOther" class="other-input" maxlength="60" placeholder="โปรดระบุโซน" aria-label="ระบุโซน (อื่นๆ)" hidden></div>
            </div>
            <div class="asset-info" id="assetInfo"></div>
          </fieldset>`;
  }
  MFN.ui.machineFieldset = machineFieldset;
  MFN.ui.machinePicker = (form) => machinePicker(form);

  function machinePicker(form) {
    const M = st.assets.map((m) => Object.assign({}, m, {
      _n: norm(m.name), _c: norm(m.code), _l: norm(m.location),
      _all: norm(m.name + ' ' + m.code + ' ' + m.location + ' ' + m.zone),
      _num: Number((m.code.match(/(\d+)\s*$/) || [])[1])
    }));
    const input = form.querySelector('#mName'), list = form.querySelector('#mList'), hidden = form.querySelector('#assetId');
    const toggle = input.parentElement.querySelector('.combo-toggle');
    const selLoc = form.querySelector('#mLoc'), selZone = form.querySelector('#mZone');
    const nameOther = form.querySelector('#mNameOther'), locOther = form.querySelector('#mLocOther'), zoneOther = form.querySelector('#mZoneOther');
    const info = form.querySelector('#assetInfo');
    const zones = [...new Set(M.map((m) => m.zone))];
    // other = ชื่อเครื่อง "อื่นๆ", locOther/zoneOther = ตำแหน่ง/โซน "อื่นๆ"
    const sel = { zone: '', loc: '', id: '', other: false, locOther: false, zoneOther: false, autoFilled: false };
    const src = MFN.MACHINES || {};
    const OTHER_TEXT = `${OTHER_LABEL} (ระบุด้านล่าง)`;
    let open = false, active = -1, shown = [];

    const opt = (value, text, selected) => `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(text)}</option>`;
    const countBy = (arr, key) => arr.reduce((acc, m) => { acc[m[key]] = (acc[m[key]] || 0) + 1; return acc; }, {});
    // ถ้าเลือกตำแหน่ง/โซน "อื่นๆ" จะไม่มีเครื่องในรายการที่ตรง → เหลือแต่ตัวเลือก "อื่นๆ"
    const pool = () => (sel.locOther || sel.zoneOther ? [] :
      M.filter((m) => (!sel.zone || m.zone === sel.zone) && (!sel.loc || m.location === sel.loc)));
    const current = () => M.find((m) => m.id === sel.id);

    function search(raw) {
      const q = norm(raw);
      const base = pool();
      if (!q) return { items: base.slice().sort((a, b) => byThai(a.location, b.location) || a._num - b._num), grouped: true, total: base.length };
      const tokens = raw.trim().split(/\s+/).map(norm).filter(Boolean);
      const digits = /^\d+$/.test(q);
      const hits = base.map((m) => ({ m, s: scoreMachine(m, q, tokens, digits) })).filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s || a.m._num - b.m._num);
      return { items: hits.map((x) => x.m), near: hits.length && hits[0].s < 45, total: hits.length };
    }

    function renderList() {
      const raw = input.value === OTHER_TEXT || (current() && input.value === machineLabel(current())) ? '' : input.value.trim();
      const r = search(raw);
      shown = r.items.slice(0, SHOW_MAX);
      shown.push({ other: true, text: raw });          // "อื่นๆ โปรดระบุ" อยู่ท้ายรายการเสมอ
      if (active >= shown.length) active = shown.length - 1;
      let html = '', lastLoc = null;
      if (sel.locOther || sel.zoneOther) {
        html += '<li class="combo-note" role="presentation">เลือกตำแหน่ง/โซนเป็น "อื่นๆ" — โปรดระบุชื่อเครื่องด้วย</li>';
      } else if (!r.items.length) {
        const elsewhere = raw && (sel.zone || sel.loc) && M.some((m) => scoreMachine(m, norm(raw), [norm(raw)], /^\d+$/.test(norm(raw))) > 0);
        html += `<li class="combo-note" role="presentation">ไม่พบเครื่องจักรที่ตรงกับ “${esc(raw)}”` +
          (elsewhere ? ` — <button type="button" class="linkish" data-clear-filter>ค้นหาในทุกโซน/ทุกตำแหน่ง</button>` : '') + '</li>';
      } else if (r.near) html += '<li class="combo-note" role="presentation">ไม่พบชื่อที่ตรงทั้งหมด — รายการที่ใกล้เคียง:</li>';
      shown.forEach((m, i) => {
        if (m.other) { html += otherItemHtml(i, active, m.text, 'mOpt'); return; }
        if (r.grouped && m.location !== lastLoc) { lastLoc = m.location; html += `<li class="combo-group" role="presentation">${esc(m.location)} · ${esc(m.zone)}</li>`; }
        html += `<li role="option" id="mOpt${i}" data-i="${i}" class="combo-opt${i === active ? ' active' : ''}" aria-selected="${m.id === sel.id}">
          <div class="co-name">${highlight(m.name, raw)}</div>
          <div class="co-sub"><span class="mono">${esc(m.code)}</span>${m.id !== m.code ? ` (ลำดับ ${esc(m.seq)})` : ''} · ${esc(m.location)} · ${esc(m.zone)}</div></li>`;
      });
      if (r.total > SHOW_MAX) html += `<li class="combo-note" role="presentation">แสดง ${SHOW_MAX} จาก ${r.total} รายการ — พิมพ์เพิ่มเพื่อค้นหาให้แคบลง</li>`;
      list.innerHTML = html;
      input.setAttribute('aria-activedescendant', active >= 0 ? 'mOpt' + active : '');
      const a = list.querySelector('.combo-opt.active');
      if (a) a.scrollIntoView({ block: 'nearest' });
      if (raw) info.textContent = r.total ? `พบ ${r.total} เครื่อง${r.near ? ' (ใกล้เคียง)' : ''}${sel.zone || sel.loc ? ' ในโซน/ตำแหน่งที่เลือก' : ''}` : `ไม่พบเครื่องจักร — เลือก "${OTHER_LABEL}" เพื่อพิมพ์เอง`;
    }
    function openList() { if (open) return renderList(); open = true; list.hidden = false; input.setAttribute('aria-expanded', 'true'); renderList(); }
    function closeList() { open = false; active = -1; list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }

    function choose(m) {
      if (m.other) {
        sel.id = ''; sel.other = true; sel.autoFilled = false;
        if (m.text) nameOther.value = m.text;
        closeList(); render();
        nameOther.focus();
        return;
      }
      sel.id = m.id; sel.other = false; sel.locOther = false; sel.zoneOther = false;
      sel.loc = m.location; sel.zone = m.zone;
      sel.autoFilled = true; // ตำแหน่ง/โซนมาจากการเลือกเครื่อง (ไม่ใช่ผู้ใช้กรองเอง)
      closeList(); render();
    }

    function render() {
      const inZone = sel.zone && !sel.zoneOther ? M.filter((m) => m.zone === sel.zone) : M;
      const zc = countBy(M, 'zone');
      selZone.innerHTML = opt('', `— ทุกโซน (${zones.length}) —`, !sel.zone && !sel.zoneOther) +
        zones.map((z) => opt(z, `${z} (${zc[z]})`, !sel.zoneOther && z === sel.zone)).join('') + opt(OTHER, OTHER_LABEL, sel.zoneOther);
      const lc = countBy(inZone, 'location');
      const locs = Object.keys(lc).sort(byThai);
      selLoc.innerHTML = opt('', `— ทุกตำแหน่ง (${locs.length}) —`, !sel.loc && !sel.locOther) +
        locs.map((l) => opt(l, `${l} (${lc[l]})`, !sel.locOther && l === sel.loc)).join('') + opt(OTHER, OTHER_LABEL, sel.locOther);
      showOther(nameOther, sel.other); showOther(locOther, sel.locOther); showOther(zoneOther, sel.zoneOther);

      const m = current();
      hidden.value = m ? m.id : '';
      input.value = m ? machineLabel(m) : sel.other ? OTHER_TEXT : (document.activeElement === input ? input.value : '');
      input.placeholder = `พิมพ์ชื่อหรือรหัสเครื่อง เพื่อค้นหา… (${pool().length} เครื่อง)`;
      if (m) {
        info.innerHTML = `รหัสเครื่อง <b class="mono">${esc(m.code)}</b> · ${esc(m.location)} · ${esc(m.zone)}` +
          (m.id !== m.code ? `<div class="warn-text">⚠ รหัส ${esc(m.code)} ซ้ำกับเครื่องอื่นในไฟล์ Excel (เครื่องนี้คือลำดับ ${esc(m.seq)}) — แจ้งผู้ดูแลให้แก้ไขในไฟล์ต้นฉบับ</div>` : '');
      } else if (sel.other) {
        info.innerHTML = '<span class="warn-text">เครื่องที่ไม่มีในรายการ — โปรดระบุชื่อเครื่อง และเลือก/ระบุตำแหน่งกับโซน</span>';
      } else {
        info.textContent = M.length
          ? `รายการจาก ${src.source || 'Excel'} · ${M.length} เครื่อง` + (src.importedAt ? ` · นำเข้าเมื่อ ${MFN.ui.fmt(src.importedAt)}` : '')
          : `ยังไม่มีรายการเครื่องจักร — เลือก "${OTHER_LABEL}" เพื่อพิมพ์เอง`;
      }
      if (open) renderList();
    }

    // ---- ช่องค้นหาชื่อเครื่อง ----
    input.addEventListener('focus', () => { input.select(); openList(); });
    input.addEventListener('input', () => {
      if (sel.id || sel.other) {
        sel.id = ''; sel.other = false; hidden.value = '';
        // เริ่มพิมพ์หาเครื่องใหม่ → ล้างตำแหน่ง/โซนที่เติมอัตโนมัติจากเครื่องเดิม
        if (sel.autoFilled) { sel.loc = ''; sel.zone = ''; sel.autoFilled = false; }
        render();
      }
      active = input.value.trim() ? 0 : -1;
      openList();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!open) return openList();
        const n = shown.length;
        if (!n) return;
        active = e.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1);
        renderList();
      } else if (e.key === 'Enter') {
        if (open && shown[active]) { e.preventDefault(); choose(shown[active]); }
        else if (open) e.preventDefault(); // ไม่ส่งฟอร์มระหว่างค้นหา
      } else if (e.key === 'Escape' && open) {
        e.preventDefault(); e.stopPropagation(); closeList(); render();
      } else if (e.key === 'Tab') closeList();
    });
    input.addEventListener('blur', () => setTimeout(() => {
      if (list.contains(document.activeElement)) return;
      closeList();
      const raw = input.value.trim();
      if (!sel.id && !sel.other && raw) {
        // พิมพ์ตรงกับเครื่องเดียวพอดี → เลือกให้เลย, ไม่ตรงเลย → ใช้เป็น "อื่นๆ" พร้อมชื่อที่พิมพ์
        const q = norm(raw);
        const exact = pool().filter((m) => m._n === q || m._c === q);
        if (exact.length === 1) return choose(exact[0]);
        if (!search(raw).total && raw.length >= 2) { sel.other = true; nameOther.value = raw; }
      }
      render();
    }, 120));
    list.addEventListener('mousedown', (e) => {
      e.preventDefault(); // ไม่ให้ช่องค้นหาเสีย focus
      const li = e.target.closest('.combo-opt');
      if (li) return choose(shown[Number(li.dataset.i)]);
      if (e.target.closest('[data-clear-filter]')) { sel.zone = ''; sel.loc = ''; active = 0; render(); openList(); }
    });
    list.addEventListener('mousemove', (e) => {
      const li = e.target.closest('.combo-opt');
      if (li && Number(li.dataset.i) !== active) { active = Number(li.dataset.i); list.querySelectorAll('.combo-opt').forEach((x) => x.classList.toggle('active', x === li)); }
    });
    toggle.addEventListener('mousedown', (e) => { e.preventDefault(); if (open) closeList(); else input.focus(); });

    // ---- ตำแหน่ง/โซน ----
    selZone.addEventListener('change', () => {
      sel.autoFilled = false;
      if (selZone.value === OTHER) {
        sel.zoneOther = true; sel.zone = '';
        if (sel.id) { sel.id = ''; sel.loc = ''; }
        sel.other = true;                     // โซนใหม่ = เครื่องที่ไม่มีในรายการ
        render(); zoneOther.focus(); return;
      }
      sel.zoneOther = false; sel.zone = selZone.value;
      if (sel.zone && sel.loc && !M.some((m) => m.zone === sel.zone && m.location === sel.loc)) sel.loc = '';
      const cur = current();
      if (cur && ((sel.zone && cur.zone !== sel.zone) || (sel.loc && cur.location !== sel.loc))) { sel.id = ''; input.value = ''; }
      render();
    });
    selLoc.addEventListener('change', () => {
      sel.autoFilled = false;
      if (selLoc.value === OTHER) {
        sel.locOther = true; sel.loc = '';
        sel.id = '';
        sel.other = true;                     // ตำแหน่งใหม่ = เครื่องที่ไม่มีในรายการ
        render(); locOther.focus(); return;
      }
      sel.locOther = false; sel.loc = selLoc.value;
      if (sel.loc) {
        const zs = [...new Set(M.filter((m) => m.location === sel.loc).map((m) => m.zone))];
        if (zs.length === 1 && !sel.zoneOther) sel.zone = zs[0];
      }
      const cur = current();
      if (cur && sel.loc && cur.location !== sel.loc) { sel.id = ''; input.value = ''; }
      render();
    });
    render();

    return {
      // ตั้งค่าเริ่มต้น (เช่น แก้ไขแผน PM เดิม): { assetId } หรือ { otherName, otherLocation, otherZone }
      set(v) {
        const m = v && v.assetId && M.find((x) => x.id === v.assetId);
        if (m) { sel.id = m.id; sel.loc = m.location; sel.zone = m.zone; sel.autoFilled = true; sel.other = false; }
        else if (v && v.otherName) {
          sel.id = ''; sel.other = true; nameOther.value = v.otherName;
          const knownLoc = M.some((x) => x.location === v.otherLocation), knownZone = zones.includes(v.otherZone);
          sel.loc = knownLoc ? v.otherLocation : ''; sel.locOther = !knownLoc && !!v.otherLocation; locOther.value = sel.locOther ? v.otherLocation : '';
          sel.zone = knownZone ? v.otherZone : ''; sel.zoneOther = !knownZone && !!v.otherZone; zoneOther.value = sel.zoneOther ? v.otherZone : '';
        }
        render();
      },
      value() {
        const m = current();
        const problem =
          (!m && !sel.other && ['กรุณาเลือกเครื่องจักร หรือเลือก "' + OTHER_LABEL + '"', input]) ||
          (sel.other && !nameOther.value.trim() && ['กรุณาระบุชื่อเครื่องจักร', nameOther]) ||
          (sel.locOther && !locOther.value.trim() && ['กรุณาระบุตำแหน่งที่ตั้ง', locOther]) ||
          (sel.zoneOther && !zoneOther.value.trim() && ['กรุณาระบุโซน', zoneOther]) || null;
        return {
          problem,
          assetId: m ? m.id : null,
          otherName: !m && sel.other ? nameOther.value.trim() : '',
          otherLocation: !m && sel.other ? (sel.locOther ? locOther.value.trim() : sel.loc) : '',
          otherZone: !m && sel.other ? (sel.zoneOther ? zoneOther.value.trim() : sel.zone) : ''
        };
      }
    };
  }

  // ---------- เลือกผู้แจ้ง/ผู้ติดต่อ: กรองตามฝ่าย + พิมพ์ค้นหาชื่อ / ชื่อเล่น / เบอร์ภายใน ----------
  // เลือกชื่อแล้วเติมเบอร์ภายในให้อัตโนมัติ; ไม่อยู่ในรายชื่อ → "อื่นๆ โปรดระบุ"
  function personPicker(form) {
    const P = st.people.map((p) => Object.assign({}, p, {
      _n: norm(p.firstName), _k: norm(p.nickname), _all: norm([p.name, p.department, p.ext].join(' '))
    }));
    const depts = [...new Set(P.map((p) => p.department))];
    const input = form.querySelector('#pName'), list = form.querySelector('#pList');
    const toggle = input.parentElement.querySelector('.combo-toggle');
    const selDept = form.querySelector('#pDept'), info = form.querySelector('#personInfo');
    const deptOther = form.querySelector('#pDeptOther'), nameOther = form.querySelector('#pNameOther');
    const contact = form.querySelector('#contact');
    const sel = { dept: '', deptOther: false, id: '', other: false, autoDept: false };
    const OTHER_TEXT = `${OTHER_LABEL} (ระบุด้านล่าง)`;
    let open = false, active = -1, shown = [], autoContact = '';

    const current = () => P.find((p) => p.id === sel.id);
    const pool = () => (sel.deptOther ? [] : sel.dept ? P.filter((p) => p.department === sel.dept) : P);
    // ไม่สนคำนำหน้า "K." ที่ผู้ใช้อาจพิมพ์มา
    const cleanQuery = (raw) => norm(String(raw).replace(/^\s*k\s*\.?\s*/i, ''));

    function score(p, q) {
      if (p._n.startsWith(q) || (p._k && p._k.startsWith(q))) return 100;
      if (p._n.includes(q) || (p._k && p._k.includes(q))) return 85;
      if (/^\d+$/.test(q) && p.ext.startsWith(q)) return 80;   // พิมพ์เบอร์ภายใน
      if (p._all.includes(q)) return 50;                         // ตรงกับชื่อฝ่าย
      if (q.length >= 3) { const s = Math.max(subsequence(q, p._n), p._k ? subsequence(q, p._k) : 0); if (s) return 20 + s * 20; }
      return 0;
    }

    function renderList() {
      const raw = input.value === OTHER_TEXT || (current() && input.value === current().name) ? '' : input.value.trim();
      const q = cleanQuery(raw);
      let items, near = false;
      if (!q) {
        items = depts.flatMap((d) => pool().filter((p) => p.department === d));
      } else {
        const hits = pool().map((p) => ({ p, s: score(p, q) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
        items = hits.map((x) => x.p);
        near = hits.length && hits[0].s < 50;
      }
      shown = items.slice(0, SHOW_MAX);
      shown.push({ other: true, text: raw });          // "อื่นๆ โปรดระบุ" อยู่ท้ายรายการเสมอ
      if (active >= shown.length) active = shown.length - 1;

      let html = '', lastDept = null;
      if (sel.deptOther) html += '<li class="combo-note" role="presentation">เลือกฝ่ายเป็น "อื่นๆ" — โปรดระบุชื่อผู้แจ้งด้วย</li>';
      else if (q && !items.length) {
        const elsewhere = sel.dept && P.some((p) => score(p, q) > 0);
        html += `<li class="combo-note" role="presentation">ไม่พบ “${esc(raw)}” ในรายชื่อ${sel.dept ? 'ของฝ่ายนี้' : ''}` +
          (elsewhere ? ` — <button type="button" class="linkish" data-all-dept>ค้นหาทุกฝ่าย</button>` : '') + '</li>';
      } else if (near) html += '<li class="combo-note" role="presentation">ไม่พบชื่อที่ตรงทั้งหมด — รายชื่อที่ใกล้เคียง:</li>';
      shown.forEach((p, i) => {
        if (p.other) { html += otherItemHtml(i, active, p.text, 'pOpt'); return; }
        if (!q && p.department !== lastDept) { lastDept = p.department; html += `<li class="combo-group" role="presentation">${esc(p.department)}</li>`; }
        html += `<li role="option" id="pOpt${i}" data-i="${i}" class="combo-opt${i === active ? ' active' : ''}" aria-selected="${p.id === sel.id}">
          <div class="co-name">${highlight(p.name, raw.replace(/^\s*k\s*\.?\s*/i, ''))}</div>
          <div class="co-sub">${esc(p.department)}${p.ext ? ` · โทร <span class="mono">${esc(p.ext)}</span>` : ''}</div></li>`;
      });
      if (items.length > SHOW_MAX) html += `<li class="combo-note" role="presentation">แสดง ${SHOW_MAX} จาก ${items.length} คน — พิมพ์เพิ่มเพื่อค้นหาให้แคบลง</li>`;
      list.innerHTML = html;
      input.setAttribute('aria-activedescendant', active >= 0 ? 'pOpt' + active : '');
      const a = list.querySelector('.combo-opt.active');
      if (a) a.scrollIntoView({ block: 'nearest' });
    }
    function openList() { if (open) return renderList(); open = true; list.hidden = false; input.setAttribute('aria-expanded', 'true'); renderList(); }
    function closeList() { open = false; active = -1; list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }

    function setContact(ext) {
      // เติมเบอร์ให้เฉพาะเมื่อช่องว่าง หรือยังเป็นเบอร์ที่ระบบเติมไว้ก่อนหน้า (ไม่ทับเบอร์ที่ผู้ใช้พิมพ์เอง)
      if (!contact.value.trim() || contact.value.trim() === autoContact) { contact.value = ext || ''; autoContact = ext || ''; }
    }
    function choose(p) {
      if (p.other) {
        sel.id = ''; sel.other = true;
        if (p.text) nameOther.value = p.text;
        closeList(); render();
        nameOther.focus();
        return;
      }
      sel.id = p.id; sel.other = false; sel.deptOther = false;
      if (sel.dept !== p.department) { sel.dept = p.department; sel.autoDept = true; }
      setContact(p.ext);
      closeList(); render();
    }

    function render() {
      const dc = P.reduce((acc, p) => { acc[p.department] = (acc[p.department] || 0) + 1; return acc; }, {});
      selDept.innerHTML = `<option value=""${!sel.dept && !sel.deptOther ? ' selected' : ''}>— ทุกฝ่าย (${depts.length}) —</option>` +
        depts.map((d) => `<option value="${esc(d)}"${!sel.deptOther && d === sel.dept ? ' selected' : ''}>${esc(d)} (${dc[d]})</option>`).join('') +
        `<option value="${OTHER}"${sel.deptOther ? ' selected' : ''}>${OTHER_LABEL}</option>`;
      showOther(deptOther, sel.deptOther); showOther(nameOther, sel.other);
      const p = current();
      input.value = p ? p.name : sel.other ? OTHER_TEXT : (document.activeElement === input ? input.value : '');
      input.placeholder = `พิมพ์ชื่อ ชื่อเล่น หรือเบอร์ภายใน… (${pool().length} คน)`;
      if (p) info.innerHTML = `${esc(p.department)}${p.ext ? ` · เบอร์ภายใน <b class="mono">${esc(p.ext)}</b>` : ''}`;
      else if (sel.other) info.innerHTML = '<span class="warn-text">ผู้แจ้งที่ไม่อยู่ในรายชื่อองค์กร — โปรดระบุชื่อ</span>';
      else info.textContent = P.length ? `รายชื่อในองค์กร ${P.length} คน · ${depts.length} ฝ่าย` : `ยังไม่มีรายชื่อในระบบ — เลือก "${OTHER_LABEL}" เพื่อพิมพ์ชื่อ`;
      if (open) renderList();
    }

    input.addEventListener('focus', () => { input.select(); openList(); });
    input.addEventListener('input', () => {
      if (sel.id || sel.other) {
        sel.id = ''; sel.other = false;
        if (sel.autoDept) { sel.dept = ''; sel.autoDept = false; }
        render();
      }
      active = input.value.trim() ? 0 : -1;
      openList();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!open) return openList();
        const n = shown.length;
        if (!n) return;
        active = e.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1);
        renderList();
      } else if (e.key === 'Enter') {
        if (open && shown[active]) { e.preventDefault(); choose(shown[active]); }
        else if (open) e.preventDefault();
      } else if (e.key === 'Escape' && open) {
        e.preventDefault(); e.stopPropagation(); closeList(); render();
      } else if (e.key === 'Tab') closeList();
    });
    input.addEventListener('blur', () => setTimeout(() => {
      if (list.contains(document.activeElement)) return;
      closeList();
      const raw = input.value.trim();
      if (!sel.id && !sel.other && raw) {
        // พิมพ์ตรงกับคนเดียวพอดี → เลือกให้เลย, ไม่ตรงใคร → "อื่นๆ" พร้อมชื่อที่พิมพ์
        const q = cleanQuery(raw);
        const exact = pool().filter((p) => p._n === q || p._k === q || norm(p.name) === norm(raw));
        if (exact.length === 1) return choose(exact[0]);
        if (raw.length >= 2) { sel.other = true; nameOther.value = raw; }
      }
      render();
    }, 120));
    list.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const li = e.target.closest('.combo-opt');
      if (li) return choose(shown[Number(li.dataset.i)]);
      if (e.target.closest('[data-all-dept]')) { sel.dept = ''; sel.autoDept = false; active = 0; render(); openList(); }
    });
    list.addEventListener('mousemove', (e) => {
      const li = e.target.closest('.combo-opt');
      if (li && Number(li.dataset.i) !== active) { active = Number(li.dataset.i); list.querySelectorAll('.combo-opt').forEach((x) => x.classList.toggle('active', x === li)); }
    });
    toggle.addEventListener('mousedown', (e) => { e.preventDefault(); if (open) closeList(); else input.focus(); });
    selDept.addEventListener('change', () => {
      sel.autoDept = false;
      if (selDept.value === OTHER) {
        sel.deptOther = true; sel.dept = ''; sel.id = '';
        sel.other = true;                     // ฝ่ายที่ไม่มีในรายการ = คนที่ไม่อยู่ในรายชื่อ
        render(); deptOther.focus(); return;
      }
      sel.deptOther = false; sel.dept = selDept.value;
      const p = current();
      if (p && sel.dept && p.department !== sel.dept) { sel.id = ''; input.value = ''; }
      render();
    });
    contact.addEventListener('input', () => { autoContact = ''; });
    render();

    return {
      value() {
        const p = current();
        const problem =
          (!p && !sel.other && ['กรุณาเลือกผู้แจ้ง หรือเลือก "' + OTHER_LABEL + '"', input]) ||
          (sel.deptOther && !deptOther.value.trim() && ['กรุณาระบุฝ่าย', deptOther]) ||
          (sel.other && !nameOther.value.trim() && ['กรุณาระบุชื่อผู้แจ้ง', nameOther]) || null;
        return {
          problem,
          name: p ? p.name : sel.other ? nameOther.value.trim() : '',
          department: p ? p.department : sel.deptOther ? deptOther.value.trim() : sel.dept
        };
      }
    };
  }

  // ---------- รายละเอียด ----------
  MFN.views.detail = async function (view, id) {
    const live = MFN.app.current();
    if (!view.querySelector('[data-detail="' + id + '"]')) MFN.ui.showLoading(view);
    const r = await api.getRequest(id);
    if (!live()) return;
    if (!visible([r]).length) { view.innerHTML = forbiddenHtml; return; }
    const a = assetOfReq(r);
    const tech = techOf(r.technicianId);
    const idx = S.flowIndex(r.status);
    const stopped = ['REJECTED', 'CANCELLED'].includes(r.status);
    // ครั้งล่าสุดที่ถึงแต่ละ Station (ใคร / เมื่อไร)
    const reached = {};
    r.history.forEach((h) => { reached[h.status] = h; });

    // Station: ✓ = ผ่านแล้ว (ใคร/เมื่อไร), วงสีน้ำเงิน = Station ที่รอดำเนินการ, รออะไหล่ = วงสีส้มที่ "กำลังซ่อม"
    const parts = r.status === 'WAITING_PARTS';
    const steps = S.flow.map((s, i) => {
      let cls = '';
      if (!stopped) {
        if (parts && i === idx) cls = 'current warn';
        else if (i <= idx) cls = 'done';
        else if (i === idx + 1 && !parts) cls = 'current';
      } else if (reached[s]) cls = 'done';
      const label = parts && i === idx ? S.defs.WAITING_PARTS.th : S.defs[s].th;
      const h = parts && i === idx ? reached.WAITING_PARTS : reached[s];
      const info = cls === 'current' ? '<div class="when st-wait">รอดำเนินการ</div>'
        : h && cls ? `<div class="when">${esc(h.by)}<br>${fmt(h.at)}</div>` : '';
      return `<div class="step ${cls}"><div class="dot">${cls === 'done' ? '✓' : i + 1}</div>
        <div class="st-name">${esc(label)}</div>
        <div class="st-owner">${esc(S.ownerOf(s))}</div>${info}</div>`;
    }).join('');
    // ข้อความสรุป: สถานะล่าสุด → Station ถัดไป รอใคร
    const nextRoles = [...new Set((S.transitions[r.status] || []).filter((t) => !t.danger).map((t) => S.roles[t.role]))];
    const nextName = parts ? 'ได้รับอะไหล่ / ซ่อมต่อ' : (S.defs[S.flow[idx + 1]] || {}).th;
    const stationNote = stopped ? '' : r.status === 'CLOSED'
      ? '<div class="station-note tone-gray">✓ ปิดงานเรียบร้อย ครบทุก Station</div>'
      : `<div class="station-note tone-${S.defs[r.status].tone}">ล่าสุด: <b>${esc(S.defs[r.status].th)}</b>` +
        (nextName ? ` → Station ถัดไป <b>${esc(nextName)}</b>${nextRoles.length ? ` รอ <b>${esc(nextRoles.join(' / '))}</b> ดำเนินการ` : ''}` : '') + '</div>';

    const all = S.transitions[r.status] || [];
    const acts = all.filter((t) => S.canDo(t, st.user.role));
    const otherRoles = [...new Set(all.filter((t) => !S.canDo(t, st.user.role)).map((t) => S.roles[t.role]))];
    const actionsHtml = acts.length
      ? `<div class="actions">${acts.map((t, i) => `<button class="btn ${t.danger ? 'danger' : 'primary'}" data-act="${i}">${esc(t.label)}</button>`).join('')}</div>`
      : `<p class="muted" style="margin:0">${S.isOpen(r.status)
          ? (otherRoles.length ? 'ขั้นตอนนี้รอดำเนินการโดย: ' + esc(otherRoles.join(', ')) : 'ไม่มีการดำเนินการ')
          : 'ใบแจ้งซ่อมนี้สิ้นสุดแล้ว'}</p>`;

    const timeline = r.history.slice().reverse().map((h) => `
      <li class="${h.source === 'D365' ? 'src-d365' : ''}">
        <div class="tl-head">${statusBadge(h.status)}<span class="src ${h.source === 'D365' ? 'd365' : 'portal'}">${h.source === 'D365' ? 'จาก D365' : 'Portal'}</span></div>
        <div class="tl-meta">${esc(h.by)} · ${fmt(h.at)}</div>
        ${h.comment ? `<div class="tl-comment">${esc(h.comment)}</div>` : ''}
      </li>`).join('');

    view.innerHTML = `<div data-detail="${esc(r.id)}">
      <a class="back" href="#/requests">← กลับไปรายการ</a>
      <div class="page-head">
        <div><div class="muted mono">${esc(r.number)}</div>
          <div class="detail-title"><h1>${esc(r.title)}</h1>${qrTag(r)}${statusBadge(r.status)}${prioBadge(r.priority)}</div></div>
        <div>${syncTag(r)}</div>
      </div>

      <div class="card" style="margin-bottom:16px">
        <div class="stepper">${steps}</div>
        ${stationNote}
        ${stopped ? `<div class="stopped tone-red">ใบแจ้งซ่อมถูก${esc(S.defs[r.status].th)} — ${esc((r.history[r.history.length - 1] || {}).comment || '')}</div>` : ''}
      </div>
      ${downtimeCard(r)}

      <div class="grid grid-2">
        <div class="stack">
          <div class="card card-pad">
            <dl class="info" style="margin:0">
              <div><dt>เครื่องจักร</dt><dd>${esc(a.name)}<div class="row-sub ${a.other ? '' : 'mono'}">${a.other ? 'อื่นๆ (ไม่มีในรายการเครื่องจักร)' : esc(a.code)}</div></dd></div>
              <div><dt>ตำแหน่งที่ตั้ง</dt><dd>${esc(a.location)}</dd></div>
              <div><dt>โซน</dt><dd>${esc(a.zone)}</dd></div>
              <div><dt>ประเภทงาน</dt><dd>${esc(typeLabel(r))}</dd></div>
              <div><dt>ผู้แจ้ง / ผู้ติดต่อ</dt><dd>${esc(r.contactName || r.reporter)}
                ${r.contactDepartment || r.contact ? `<div class="row-sub">${esc([r.contactDepartment, r.contact ? 'โทร ' + r.contact : ''].filter(Boolean).join(' · '))}</div>` : ''}</dd></div>
              <div><dt>บันทึกโดย</dt><dd>${esc(r.reporter)}</dd></div>
              <div><dt>แผนก</dt><dd>${esc(deptName(r.department))}</dd></div>
              <div><dt>วันที่แจ้ง</dt><dd>${fmt(r.createdAt)}</dd></div>
              <div><dt>ช่างผู้รับผิดชอบ</dt><dd>${tech ? esc(tech.name) + ` <span class="row-sub">(${esc(tech.skill)})</span>` : '<span class="muted">ยังไม่มอบหมาย</span>'}</dd></div>
            </dl>
          </div>
          <div class="card card-pad"><h2 style="margin-bottom:8px">รายละเอียดอาการ</h2><p class="desc">${esc(r.description)}</p>
            <div class="photo-sets">
              <div><h3 class="photo-h">รูปก่อนซ่อม <span class="muted">(${(r.attachments || []).length}/${S.PHOTOS_BEFORE})</span></h3>
                ${r.attachments && r.attachments.length ? `<div class="thumbs" id="reqThumbs">${MFN.ui.thumbsHtml(r.attachments)}</div>` : '<span class="muted">—</span>'}</div>
              <div><h3 class="photo-h">รูปหลังซ่อม <span class="muted">(${(r.afterAttachments || []).length}/${S.PHOTOS_AFTER})</span></h3>
                ${r.afterAttachments && r.afterAttachments.length ? `<div class="thumbs" id="reqThumbsAfter">${MFN.ui.thumbsHtml(r.afterAttachments)}</div>`
                  : `<span class="muted">${['COMPLETED', 'CLOSED'].includes(r.status) ? '— (ปิดงานจาก D365 หรือก่อนมีระบบรูปหลังซ่อม)' : 'ช่างแนบตอนกด “ซ่อมเสร็จ”'}</span>`}</div>
            </div>
          </div>
          <div class="card"><div class="card-head"><h2>ประวัติสถานะ</h2><span class="muted" style="font-size:13px">${r.history.length} รายการ</span></div>
            <ul class="timeline">${timeline}</ul></div>
        </div>

        <div class="stack">
          <div class="card card-pad">
            <h2 style="margin-bottom:10px">ดำเนินการ <span class="muted" style="font-weight:400;font-size:13px">(${esc(S.roles[st.user.role])})</span></h2>
            ${actionsHtml}
          </div>
          ${can('repair') && api.listRepairs ? `<div class="card card-pad" id="reqRepair"><h2 style="margin-bottom:8px">ประวัติการซ่อม / อะไหล่ที่เปลี่ยน</h2>
            <div id="reqRepairList" class="row-sub">กำลังโหลด…</div>
            ${r.assetId ? `<a class="btn sm primary" style="margin-top:10px" href="#/repair/new?a=${encodeURIComponent(r.assetId)}&req=${esc(r.id)}">🔧 บันทึกอะไหล่ที่เปลี่ยน / ซ่อม</a>` : '<div class="row-sub" style="margin-top:6px">บันทึกได้เฉพาะเครื่องจักรที่อยู่ในรายการ</div>'}</div>` : ''}
          <div class="card card-pad d365-box">
            <h2 style="margin-bottom:6px">ข้อมูลใน D365</h2>
            <div class="row"><span class="muted">Maintenance request</span><span class="mono">${r.d365RequestId ? esc(r.d365RequestId) : '<span class="sync-tag pending">กำลังสร้าง…</span>'}</span></div>
            <div class="row"><span class="muted">Work order</span><span class="mono">${r.d365WorkOrderId ? esc(r.d365WorkOrderId) : '—'}</span></div>
            <div class="row"><span class="muted">Lifecycle state</span><span>${esc(S.defs[r.status].d365)}</span></div>
            <div class="row"><span class="muted">Company</span><span class="mono">${esc(cfg.dataAreaId)}</span></div>
            <div class="row"><span class="muted">สถานะการซิงค์</span>${syncTag(r)}</div>
          </div>
        </div>
      </div></div>`;

    view.querySelectorAll('[data-act]').forEach((b) =>
      b.addEventListener('click', () => openAction(view, r, acts[Number(b.dataset.act)])));
    MFN.ui.fillThumbs(document.getElementById('reqThumbs'), r.attachments);
    MFN.ui.fillThumbs(document.getElementById('reqThumbsAfter'), r.afterAttachments);
    const ed = document.getElementById('editDown');
    if (ed) ed.addEventListener('click', () => openDowntimeEdit(view, r));
    const rl = document.getElementById('reqRepairList');
    if (rl) api.listRepairs({ requestId: r.id }).then((list) => {
      if (!document.body.contains(rl)) return;
      rl.innerHTML = list.length ? `<ul class="rh-req-list">${list.map((x) => `<li><a href="#/repair/${esc(x.id)}"><b>${esc(x.number)}</b> · ${esc(x.title)}</a>
        <span class="badge tone-${MFN.RH.status[x.status].tone}">${esc(MFN.RH.status[x.status].th)}</span>
        <div class="row-sub">${x.parts.map((p) => esc(p.partName) + ' ×' + MFN.RH.fmtQ(p.qty)).join(', ')}</div></li>`).join('')}</ul>`
        : 'ยังไม่มีการบันทึกอะไหล่ของใบแจ้งซ่อมนี้';
    }).catch(() => { rl.textContent = 'โหลดไม่สำเร็จ'; });
  };

  // ---------- เวลาเครื่องหยุด (Breakdown) ----------
  const DT = MFN.downtime;
  const canEditDowntime = () => can('editDowntime');

  function downtimeCard(r) {
    const c = DT.compute(r);
    const edit = canEditDowntime() ? '<button type="button" class="btn sm" id="editDown">แก้ไขเวลา</button>' : '';
    if (!c) {
      return `<div class="card down-card down-none" style="margin-bottom:16px"><div class="card-pad down-row">
        <span>✅ แจ้งว่าเครื่องจักร<b>ยังทำงานได้</b> — ไม่นับเวลาเครื่องหยุด</span>${edit}</div></div>`;
    }
    const edited = r.downtimeEditedBy ? `<div class="row-sub" style="margin-top:8px">แก้ไขเวลาล่าสุดโดย ${esc(r.downtimeEditedBy)} · ${fmt(r.downtimeEditedAt)}</div>` : '';
    return `<div class="card down-card ${c.running ? 'is-running' : 'is-done'}" style="margin-bottom:16px">
      <div class="card-head"><h2>${c.running ? '⛔ เครื่องจักรหยุดอยู่' : '⏱ เวลาเครื่องจักรหยุด'}</h2>${edit}</div>
      <div class="card-pad">
        <div class="down-top">
          <div><div class="label">${c.running ? 'หยุดมาแล้ว' : 'หยุดรวม'}</div>
            <div class="down-clock mono" ${c.running ? `data-live-since="${c.start}"` : ''}>${DT.clock(c.total)}</div>
            <div class="row-sub">${DT.dur(c.total)}</div></div>
          <dl class="down-times">
            <div><dt>เครื่องหยุดเมื่อ</dt><dd>${fmt(r.downAt)}</dd></div>
            <div><dt>ช่างเริ่มซ่อม</dt><dd>${c.response != null ? `หลังแจ้ง ${DT.dur(c.response)}` : '<span class="muted">ยังไม่เริ่ม</span>'}</dd></div>
            <div><dt>เครื่องกลับมาเดิน</dt><dd>${r.upAt ? fmt(r.upAt) : '<span class="muted">ยังไม่กลับมาเดิน</span>'}</dd></div>
          </dl>
        </div>
        ${DT.barHtml(c)}
        ${DT.breakdownHtml(c)}
        ${c.running ? '<div class="row-sub">แถบสีคำนวณ ณ ตอนเปิดหน้านี้ — ตัวนับด้านบนเดินต่อเนื่อง</div>' : ''}
        ${edited}
      </div></div>`;
  }

  function openDowntimeEdit(view, r) {
    const done = !S.isOpen(r.status) || r.status === 'COMPLETED';
    const m = modal(`
      <form class="card modal" id="df" role="dialog" aria-modal="true" aria-labelledby="dt">
        <div class="card-pad">
          <h2 id="dt">แก้ไขเวลาเครื่องจักรหยุด</h2>
          <div class="muted" style="font-size:14px"><span class="mono">${esc(r.number)}</span> · ${esc(r.title)}</div>
          <div class="field"><label>สถานะเครื่องจักร</label>
            <div class="down-choice">
              <label class="dc-stop"><input type="radio" name="md" value="1" ${r.machineDown ? 'checked' : ''}><span>⛔ เครื่องหยุด</span></label>
              <label class="dc-run"><input type="radio" name="md" value="0" ${r.machineDown ? '' : 'checked'}><span>✅ ไม่ได้หยุด</span></label>
            </div></div>
          <div id="dtTimes">
            <div class="field"><label for="dDown">เครื่องหยุดเมื่อ <span class="req">*</span></label>
              <input type="datetime-local" id="dDown" value="${DT.toLocalInput(r.downAt || r.createdAt)}"></div>
            <div class="field"><label for="dUp">เครื่องกลับมาเดินเมื่อ ${done ? '<span class="req">*</span>' : '(ถ้ากลับมาเดินแล้ว)'}</label>
              <input type="datetime-local" id="dUp" value="${r.upAt ? DT.toLocalInput(r.upAt) : ''}">
              <div class="hint">${done ? 'งานนี้ซ่อมเสร็จ/จบแล้ว ต้องระบุเวลา' : 'เว้นว่างไว้ = เครื่องยังหยุดอยู่ ระบบจะนับเวลาต่อ'}</div></div>
          </div>
        </div>
        <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button>
          <button type="submit" class="btn primary" id="dok">บันทึก</button></div>
      </form>`);
    const f = document.getElementById('df');
    const times = document.getElementById('dtTimes');
    const sync = () => { times.hidden = f.md.value !== '1'; };
    f.querySelectorAll('input[name=md]').forEach((x) => x.addEventListener('change', sync));
    sync();
    f.dDown.max = f.dUp.max = DT.toLocalInput(Date.now());
    f.onsubmit = async (e) => {
      e.preventDefault();
      const on = f.md.value === '1';
      const downIso = DT.fromLocalInput(f.dDown.value), upIso = DT.fromLocalInput(f.dUp.value);
      const problem = on && ((!downIso && ['กรุณาระบุเวลาเครื่องหยุด', f.dDown]) ||
        (done && !upIso && ['งานนี้จบแล้ว กรุณาระบุเวลาเครื่องกลับมาเดิน', f.dUp]) ||
        (upIso && upIso < downIso && ['เวลาเครื่องกลับมาเดินต้องอยู่หลังเวลาเครื่องหยุด', f.dUp]));
      if (problem) { problem[1].focus(); toast(problem[0], 'err'); return; }
      const ok = document.getElementById('dok');
      ok.disabled = true; ok.textContent = 'กำลังบันทึก…';
      try {
        await api.setDowntime(r.id, { machineDown: on, downAt: downIso, upAt: upIso });
        m.close();
        toast(`บันทึกเวลาเครื่องหยุดของ <b>${esc(r.number)}</b> แล้ว`);
        await MFN.views.detail(view, r.id);
      } catch (err) {
        toast('บันทึกไม่สำเร็จ: ' + esc(err.message), 'err');
        ok.disabled = false; ok.textContent = 'บันทึก';
      }
    };
  }

  // ---------- Modal เปลี่ยนสถานะ ----------
  function openAction(view, r, t) {
    const askUp = t.to === 'COMPLETED' && r.machineDown;
    const askAfter = t.to === 'COMPLETED';   // ซ่อมเสร็จ: ต้องแนบรูปหลังซ่อมครบ
    const techOpts = st.technicians.map((x) => `<option value="${esc(x.id)}" ${x.id === r.technicianId ? 'selected' : ''}>${esc(x.name)} — ${esc(x.skill)}</option>`).join('');
    const m = modal(`
      <form class="card modal" id="mf" role="dialog" aria-modal="true" aria-labelledby="mt">
        <div class="card-pad">
          <h2 id="mt">${esc(t.label)}</h2>
          <div class="muted" style="font-size:14px"><span class="mono">${esc(r.number)}</span> · ${statusBadge(r.status)} → ${statusBadge(t.to)}</div>
          ${t.needTechnician ? `<div class="field"><label for="mtech">ช่างผู้รับผิดชอบ <span class="req">*</span></label><select id="mtech" required>${techOpts}</select></div>` : ''}
          ${askUp ? `<div class="field"><label for="mup">เครื่องจักรกลับมาเดินได้เมื่อ <span class="req">*</span></label>
            <input type="datetime-local" id="mup" value="${DT.toLocalInput(Date.now())}" max="${DT.toLocalInput(Date.now())}">
            <div class="hint">ใช้หยุดนับเวลาเครื่องหยุด (หยุดตั้งแต่ ${fmt(r.downAt)}) — ถ้าเดินเครื่องได้ก่อนหน้านี้ ให้แก้เป็นเวลาจริง</div></div>` : ''}
          ${askAfter ? `<div class="field"><label>รูปหลังซ่อม <span class="req">*</span> <span class="muted" style="font-weight:400">(ต้องแนบให้ครบ ${S.PHOTOS_AFTER} รูป)</span></label>
            <div class="dropzone" id="adrop" tabindex="0" role="button">แตะเพื่อถ่าย/เลือกรูปหลังซ่อม (ต้องแนบ ${S.PHOTOS_AFTER} รูป)</div>
            <input type="file" id="afiles" accept="image/*" multiple hidden>
            <div class="thumbs" id="athumbs"></div></div>` : ''}
          <div class="field"><label for="mc">หมายเหตุ ${t.requireComment ? '<span class="req">*</span>' : '(ถ้ามี)'}</label>
            <textarea id="mc" style="min-height:90px" placeholder="${t.to === 'WAITING_PARTS' ? 'ระบุรหัสอะไหล่ / เลข PO' : ''}"></textarea></div>
          <div class="muted" style="font-size:12.5px">การเปลี่ยนแปลงจะถูกส่งไปอัพเดท ${esc(S.defs[t.to].d365)} ใน D365</div>
        </div>
        <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button>
          <button type="submit" class="btn ${t.danger ? 'danger' : 'primary'}" id="mok">ยืนยัน</button></div>
      </form>`);
    // ซ่อมใหม่หลัง "แจ้งว่ายังไม่หาย" → เริ่มจากรูปหลังซ่อมชุดเดิม (เปลี่ยน/ลบได้)
    const after = askAfter ? MFN.ui.photoPicker({ drop: document.getElementById('adrop'), input: document.getElementById('afiles'),
      thumbs: document.getElementById('athumbs'), list: r.afterAttachments, max: S.PHOTOS_AFTER }) : null;

    document.getElementById('mf').onsubmit = async (e) => {
      e.preventDefault();
      const comment = document.getElementById('mc').value.trim();
      if (after) {
        if (after.busy()) { toast('กำลังอัปโหลดรูป — รอสักครู่', 'err'); return; }
        if (after.list().length < S.PHOTOS_AFTER) {
          document.getElementById('adrop').focus();
          toast(`กรุณาแนบรูปหลังซ่อมให้ครบ ${S.PHOTOS_AFTER} รูป (ตอนนี้มี ${after.list().length} รูป)`, 'err'); return;
        }
      }
      if (t.requireComment && !comment) { document.getElementById('mc').focus(); toast('กรุณาระบุหมายเหตุ', 'err'); return; }
      // ช่องเวลาละเอียดถึงนาที — ถ้ายังเป็น "ตอนนี้" ใช้เวลาจริงถึงวินาที
      const upVal = askUp ? document.getElementById('mup').value : '';
      const upIso = !askUp ? null : upVal === DT.toLocalInput(Date.now()) ? new Date().toISOString() : DT.fromLocalInput(upVal);
      if (askUp) {
        const problem = (!upIso && 'กรุณาระบุเวลาเครื่องกลับมาเดิน') ||
          (new Date(upIso) < new Date(r.downAt) && 'เวลาเครื่องกลับมาเดินต้องอยู่หลังเวลาเครื่องหยุด') ||
          (new Date(upIso).getTime() > Date.now() + 60000 && 'เวลาเครื่องกลับมาเดินต้องไม่อยู่ในอนาคต');
        if (problem) { document.getElementById('mup').focus(); toast(problem, 'err'); return; }
      }
      const ok = document.getElementById('mok');
      ok.disabled = true; ok.textContent = 'กำลังบันทึก…';
      try {
        const payload = { comment };
        if (t.needTechnician) payload.technicianId = document.getElementById('mtech').value;
        if (askUp) payload.upAt = upIso;
        if (after) payload.afterAttachments = after.list();
        await api.transition(r.id, t.to, payload);
        m.close();
        toast(`<b>${esc(r.number)}</b> → ${esc(S.defs[t.to].th)} (รอซิงค์ D365)`);
        await MFN.views.detail(view, r.id);
        setTimeout(MFN.app.runSync, 1500);
      } catch (err) {
        toast('บันทึกไม่สำเร็จ: ' + esc(err.message), 'err');
        ok.disabled = false; ok.textContent = 'ยืนยัน';
      }
    };
  }
})();

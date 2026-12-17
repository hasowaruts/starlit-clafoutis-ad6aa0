// หน้าผู้ใช้งาน (เฉพาะ Administrator): สร้าง User ID ให้แผนก, แก้ไขสิทธิ์, รีเซ็ตรหัสผ่าน, จัดการแผนก
(function () {
  const S = MFN.Status;
  const st = MFN.state;
  const api = MFN.api;
  const { esc, fmt, roleBadge, deptName, toast, modal, loadingHtml } = MFN.ui;

  const roleOpts = (cur) => Object.entries(S.roles).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
  // อีเมลที่ใช้ร่วมกันได้หลายบัญชี (ต้องตรงกับตาราง shared_emails ในฐานข้อมูล) — บัญชีเหล่านี้เข้าระบบด้วย User ID
  const sharedMax = (email) => (APP_CONFIG.sharedEmails || {})[String(email || '').trim().toLowerCase()] || 0;
  let sharedUsed = {};
  const sharedTag = (email) => (sharedMax(email) ? ` <span class="badge plain tone-indigo" title="อีเมลร่วม — เข้าระบบด้วย User ID">อีเมลร่วม ${sharedUsed[email.toLowerCase()] || 0}/${sharedMax(email)}</span>` : '');
  const deptOpts = (cur) => st.departments.map((d) => `<option value="${esc(d.code)}" ${d.code === cur ? 'selected' : ''}>${esc(d.code)} — ${esc(d.name)}</option>`).join('');

  MFN.views.users = async function (view, query) {
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const [users, depts, signups] = await Promise.all([api.listUsers(), api.listDepartments(), api.listSignupRequests ? api.listSignupRequests() : []]);
    if (!live()) return;
    st.departments = depts;
    sharedUsed = {};
    users.concat(signups).forEach((u) => { const e = String(u.email || '').toLowerCase(); if (sharedMax(e)) sharedUsed[e] = (sharedUsed[e] || 0) + 1; });
    const f = { q: query.get('q') || '', dept: query.get('dept') || '', role: query.get('role') || '' };

    view.innerHTML = `
      <div class="page-head"><div><h1>ผู้ใช้งานระบบ</h1><p class="muted">ผู้ใช้ทั้งหมด ${users.length} คน · ${users.filter((u) => u.active).length} คนใช้งานอยู่</p></div>
        <button class="btn primary" id="btnCreate">+ สร้าง User ให้แผนก</button></div>
      ${MFN.backup ? '<div class="card bk-card" id="bkCard"><div class="card-pad muted">กำลังโหลดข้อมูล Backup…</div></div>' : ''}
      ${signupCard(signups)}

      <div class="card" style="margin-bottom:16px">
        <div class="filters">
          <input id="fq" type="search" placeholder="ค้นหา User ID ชื่อ หรืออีเมล…" value="${esc(f.q)}">
          <select id="fd" aria-label="แผนก"><option value="">ทุกแผนก</option>${deptOpts(f.dept)}</select>
          <select id="fr" aria-label="บทบาท"><option value="">ทุกบทบาท</option>${roleOpts(f.role)}</select>
        </div>
        <div id="utbl"></div>
      </div>

      <div class="card">
        <div class="card-head"><h2>แผนก</h2><span class="muted" style="font-size:13px">รหัสแผนกใช้เป็นตัวนำหน้า User ID เช่น PRD001</span></div>
        <div style="overflow-x:auto"><table>
          <thead><tr><th>รหัส</th><th>ชื่อแผนก</th><th class="n">ผู้ใช้</th><th class="n">User ID ถัดไป</th></tr></thead>
          <tbody>${depts.map((d) => {
            const n = users.filter((u) => u.departmentCode === d.code).length;
            return `<tr class="static"><td class="mono">${esc(d.code)}</td><td>${esc(d.name)}</td><td class="n">${n}</td><td class="n mono muted">${esc(nextId(users, d.code))}</td></tr>`;
          }).join('')}</tbody></table></div>
        <form class="inline-form" id="deptForm" novalidate>
          <input id="dCode" placeholder="รหัส เช่น ENG" maxlength="5" style="width:130px;text-transform:uppercase" aria-label="รหัสแผนก">
          <input id="dName" placeholder="ชื่อแผนก เช่น วิศวกรรม" aria-label="ชื่อแผนก" style="flex:1 1 200px">
          <button class="btn" type="submit">+ เพิ่มแผนก</button>
        </form>
      </div>`;
    const bk = document.getElementById('bkCard');
    if (bk) MFN.backup.card(bk);   // แสดงเฉพาะผู้ดูแลระบบ (คนอื่นการ์ดถูกลบออก)

    const draw = () => {
      const q = f.q.trim().toLowerCase();
      const rows = users.filter((u) =>
        (!f.dept || u.departmentCode === f.dept) && (!f.role || u.role === f.role) &&
        (!q || (u.userId + ' ' + u.name + ' ' + (u.email || '')).toLowerCase().includes(q)))
        .sort((a, b) => a.userId.localeCompare(b.userId));
      document.getElementById('utbl').innerHTML = rows.length ? `<div style="overflow-x:auto"><table>
        <thead><tr><th>User ID / ชื่อ</th><th>แผนก</th><th>บทบาท</th><th class="hide-sm">สถานะ</th><th class="hide-sm">เข้าใช้ล่าสุด</th><th></th></tr></thead>
        <tbody>${rows.map((u) => `<tr class="static">
          <td><div class="row-title mono">${esc(u.userId)}${u.userId === st.user.userId ? ' <span class="badge plain tone-blue">คุณ</span>' : ''}</div><div class="row-sub">${esc(u.name)}</div>${u.email ? `<div class="row-sub">${esc(u.email)}${sharedTag(u.email)}</div>` : ''}</td>
          <td>${esc(deptName(u.departmentCode))}</td>
          <td>${roleBadge(u.role)}${u.canViewProduction ? '<div class="row-sub">+ ดูแผนผลิตได้</div>' : ''}${u.canViewSim ? '<div class="row-sub">+ ดู Simulation ได้</div>' : ''}</td>
          <td class="hide-sm">${!u.active ? '<span class="badge tone-red">ปิดใช้งาน</span>'
            : u.mustChangePassword ? '<span class="badge tone-amber">รอตั้งรหัสผ่านใหม่</span>' : '<span class="badge tone-green">ใช้งาน</span>'}</td>
          <td class="hide-sm row-sub">${u.lastLoginAt ? fmt(u.lastLoginAt) : 'ยังไม่เคยเข้า'}</td>
          <td class="n"><div class="actions nowrap"><button class="btn sm" data-edit="${esc(u.userId)}">แก้ไข</button>
            <button class="btn sm" data-reset="${esc(u.userId)}">รีเซ็ตรหัสผ่าน</button></div></td>
        </tr>`).join('')}</tbody></table></div>` : '<div class="empty">ไม่พบผู้ใช้ตามเงื่อนไข</div>';
      view.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => editUser(view, query, users.find((u) => u.userId === b.dataset.edit)));
      view.querySelectorAll('[data-reset]').forEach((b) => b.onclick = () => resetPw(users.find((u) => u.userId === b.dataset.reset)));
    };
    const syncHash = () => {
      const p = new URLSearchParams();
      Object.entries(f).forEach(([k, v]) => v && p.set(k, v));
      history.replaceState(null, '', '#/users' + (p.toString() ? '?' + p : ''));
    };
    document.getElementById('fq').oninput = (e) => { f.q = e.target.value; syncHash(); draw(); };
    document.getElementById('fd').onchange = (e) => { f.dept = e.target.value; syncHash(); draw(); };
    document.getElementById('fr').onchange = (e) => { f.role = e.target.value; syncHash(); draw(); };
    document.getElementById('btnCreate').onclick = () => createUsers(view, query, users);
    bindSignups(view, query, signups);
    document.getElementById('deptForm').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const d = await api.createDepartment({ code: document.getElementById('dCode').value, name: document.getElementById('dName').value });
        toast(`เพิ่มแผนก <b>${esc(d.code)}</b> ${esc(d.name)} แล้ว`);
        MFN.views.users(view, query);
      } catch (err) { toast(esc(err.message), 'err'); }
    };
    draw();
  };

  // ---------- คำขอสร้างบัญชีที่รออนุมัติ ----------
  function signupCard(signups) {
    if (!signups.length) return '';
    return `<div class="card card-attn" style="margin-bottom:16px" id="signupCard">
      <div class="card-head"><h2>คำขอสร้างบัญชีรออนุมัติ <span class="badge tone-amber">${signups.length}</span></h2>
        <span class="muted" style="font-size:13px">ผู้ขอตั้งรหัสผ่านไว้แล้ว — อนุมัติแล้วระบบจะกำหนด User ID ให้</span></div>
      <ul class="signup-list">${signups.map((s) => `
        <li data-sid="${esc(s.id)}">
          <div class="who"><div class="row-title">${esc(s.name)}</div>
            <div class="row-sub">${esc(s.email)} · ขอแผนก ${esc(deptName(s.departmentCode))} · ${fmt(s.createdAt)}</div>
            ${s.note ? `<div class="row-sub">หมายเหตุ: ${esc(s.note)}</div>` : ''}</div>
          <select data-role aria-label="บทบาท">${roleOpts('requester')}</select>
          <select data-dept aria-label="แผนก">${deptOpts(s.departmentCode)}</select>
          <div class="actions nowrap"><button class="btn sm primary" data-approve>อนุมัติ</button><button class="btn sm danger" data-reject>ไม่อนุมัติ</button></div>
        </li>`).join('')}</ul></div>`;
  }
  function bindSignups(view, query, signups) {
    view.querySelectorAll('[data-sid]').forEach((li) => {
      const s = signups.find((x) => x.id === li.dataset.sid);
      li.querySelector('[data-approve]').onclick = async (e) => {
        e.target.disabled = true;
        try {
          const u = await api.approveSignup(s.id, { role: li.querySelector('[data-role]').value, departmentCode: li.querySelector('[data-dept]').value });
          toast(sharedMax(s.email)
            ? `อนุมัติแล้ว: <b>${esc(u.name)}</b> ได้ User ID <b class="mono">${esc(u.userId)}</b> — ${esc(s.email)} เป็นอีเมลร่วม จึงต้องเข้าระบบด้วย User ID นี้`
            : `อนุมัติแล้ว: <b>${esc(u.name)}</b> ได้ User ID <b class="mono">${esc(u.userId)}</b> — เข้าระบบด้วยอีเมล ${esc(s.email)} หรือ User ID นี้`);
          MFN.views.users(view, query);
          MFN.app.checkSignups();
        } catch (err) { toast(esc(err.message), 'err'); e.target.disabled = false; }
      };
      li.querySelector('[data-reject]').onclick = () => {
        const m = modal(`
          <div class="card modal" role="dialog" aria-modal="true" aria-labelledby="rjt">
            <div class="card-pad"><h2 id="rjt">ไม่อนุมัติคำขอ</h2>
              <p style="margin:0">ไม่อนุมัติคำขอของ <b>${esc(s.name)}</b> (${esc(s.email)})? บัญชีที่ขอไว้จะถูกลบ และอีเมลนี้ขอใหม่ได้</p></div>
            <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="button" class="btn danger" id="rjOk">ไม่อนุมัติ</button></div>
          </div>`);
        document.getElementById('rjOk').onclick = async () => {
          try { await api.rejectSignup(s.id); m.close(); toast('ไม่อนุมัติคำขอแล้ว'); MFN.views.users(view, query); MFN.app.checkSignups(); }
          catch (err) { toast(esc(err.message), 'err'); }
        };
      };
    });
  }

  function nextId(users, code) {
    const re = new RegExp('^' + code + '(\\d+)$', 'i');
    const max = users.reduce((m, u) => { const x = u.userId.match(re); return x ? Math.max(m, Number(x[1])) : m; }, 0);
    return code + String(max + 1).padStart(3, '0');
  }

  // ---------- สร้าง User ให้แผนก ----------
  function createUsers(view, query, users) {
    const m = modal(`
      <form class="card modal modal-wide" id="cf" role="dialog" aria-modal="true" aria-labelledby="ct" novalidate>
        <div class="card-pad">
          <h2 id="ct">สร้าง User ID ให้แผนก</h2>
          <p class="muted" style="font-size:14px;margin:0">ระบบจะสร้าง User ID ตามรหัสแผนก และรหัสผ่านชั่วคราวให้อัตโนมัติ ผู้ใช้ต้องเปลี่ยนรหัสผ่านเมื่อเข้าครั้งแรก</p>
          <div class="form">
            <div class="field"><label for="cDept">แผนก <span class="req">*</span></label><select id="cDept">${deptOpts(st.departments[0] && st.departments[0].code)}</select></div>
            <div class="field"><label for="cRole">บทบาท <span class="req">*</span></label><select id="cRole">${roleOpts('requester')}</select></div>
            <div class="field full"><label for="cNames">รายชื่อผู้ใช้ (1 ชื่อต่อ 1 บรรทัด) <span class="req">*</span></label>
              <textarea id="cNames" placeholder="สมศรี ใจงาม&#10;สมศักดิ์ รักงาน"></textarea>
              <div class="hint" id="cPreview"></div></div>
          </div>
        </div>
        <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="cOk">สร้าง User</button></div>
      </form>`);
    const names = () => document.getElementById('cNames').value.split('\n').map((s) => s.trim()).filter(Boolean);
    const preview = () => {
      const code = document.getElementById('cDept').value;
      const n = names().length;
      const first = nextId(users, code);
      const last = code + String(Number(first.slice(code.length)) + Math.max(n, 1) - 1).padStart(3, '0');
      document.getElementById('cPreview').textContent = n
        ? `จะสร้าง ${n} บัญชี: ${first}${n > 1 ? ' ถึง ' + last : ''} · บทบาท ${S.roles[document.getElementById('cRole').value]}`
        : `User ID ถัดไปของแผนกนี้: ${first}`;
    };
    ['cDept', 'cRole', 'cNames'].forEach((id) => document.getElementById(id).addEventListener('input', preview));
    preview();
    document.getElementById('cf').onsubmit = async (e) => {
      e.preventDefault();
      if (!names().length) { toast('กรุณาใส่รายชื่ออย่างน้อย 1 คน', 'err'); return; }
      const ok = document.getElementById('cOk');
      ok.disabled = true; ok.textContent = 'กำลังสร้าง…';
      try {
        const results = await api.createUsers({ departmentCode: document.getElementById('cDept').value, role: document.getElementById('cRole').value, names: names() });
        m.close();
        showCredentials('สร้าง User เรียบร้อย ' + results.length + ' บัญชี', results.map((r) => ({ user: r.user, pw: r.tempPassword })), () => MFN.views.users(view, query));
      } catch (err) { toast(esc(err.message), 'err'); ok.disabled = false; ok.textContent = 'สร้าง User'; }
    };
  }

  // แสดงรหัสผ่านชั่วคราว (แสดงครั้งเดียว) พร้อมปุ่มคัดลอก/พิมพ์
  function showCredentials(title, list, onClose) {
    const text = ['User ID\tชื่อ\tแผนก\tรหัสผ่านชั่วคราว']
      .concat(list.map((x) => [x.user.userId, x.user.name, deptName(x.user.departmentCode), x.pw].join('\t'))).join('\n');
    const m = modal(`
      <div class="card modal modal-wide printable" role="dialog" aria-modal="true" aria-labelledby="rt">
        <div class="card-pad">
          <h2 id="rt">${esc(title)}</h2>
          <div class="notice tone-amber no-print">รหัสผ่านชั่วคราวจะแสดง <b>ครั้งเดียว</b> — คัดลอกหรือพิมพ์เก็บไว้ แล้วส่งให้ผู้ใช้แต่ละคน ผู้ใช้ต้องตั้งรหัสผ่านใหม่เมื่อเข้าครั้งแรก</div>
          <div style="overflow-x:auto"><table class="num-table">
            <thead><tr><th>User ID</th><th>ชื่อ</th><th>แผนก</th><th>รหัสผ่านชั่วคราว</th></tr></thead>
            <tbody>${list.map((x) => `<tr><td class="mono">${esc(x.user.userId)}</td><td>${esc(x.user.name)}</td><td>${esc(deptName(x.user.departmentCode))}</td><td class="mono pw">${esc(x.pw)}</td></tr>`).join('')}</tbody>
          </table></div>
        </div>
        <div class="form-foot no-print"><button type="button" class="btn" id="rCopy">คัดลอกทั้งหมด</button><button type="button" class="btn" id="rPrint">พิมพ์</button>
          <button type="button" class="btn primary" id="rDone">เสร็จสิ้น</button></div>
      </div>`);
    document.getElementById('rCopy').onclick = async () => {
      try { await navigator.clipboard.writeText(text); toast('คัดลอกแล้ว วางใน Excel ได้เลย'); }
      catch (e) { toast('คัดลอกไม่สำเร็จ กรุณาเลือกข้อความในตารางแล้วกด Ctrl+C', 'err'); }
    };
    document.getElementById('rPrint').onclick = () => window.print();
    document.getElementById('rDone').onclick = () => { m.close(); if (onClose) onClose(); };
  }

  // ---------- แก้ไขผู้ใช้ ----------
  function editUser(view, query, u) {
    const self = u.userId === st.user.userId;
    const m = modal(`
      <form class="card modal" id="ef" role="dialog" aria-modal="true" aria-labelledby="et" novalidate>
        <div class="card-pad">
          <h2 id="et">แก้ไขผู้ใช้ <span class="mono">${esc(u.userId)}</span></h2>
          <div class="field"><label for="eName">ชื่อ</label><input id="eName" value="${esc(u.name)}"></div>
          <div class="field"><label for="eEmail">อีเมล</label>
            <input id="eEmail" type="email" spellcheck="false" value="${esc(u.email || '')}" placeholder="name@${esc(u.role === 'admin' ? 'gmail.com' : (APP_CONFIG.companyEmailDomain || 'company.com'))}">
            <div class="hint hint-strong">${u.role === 'admin'
              ? 'บัญชีผู้ดูแลระบบใช้อีเมลบริษัทหรือ Gmail ได้ — ใช้เข้าสู่ระบบและรับลิงก์รีเซ็ตรหัสผ่าน'
              : `โปรดระบุอีเมลบริษัทอัลเฟรโด เอ็นเตอร์ไพรส์ จำกัด${APP_CONFIG.companyEmailDomain ? ` (ลงท้ายด้วย @${esc(APP_CONFIG.companyEmailDomain)})` : ''} — ใช้เข้าสู่ระบบและรับลิงก์รีเซ็ตรหัสผ่าน`}</div>
            ${Object.keys(APP_CONFIG.sharedEmails || {}).length ? `<div class="hint">อีเมลร่วม (ใช้ได้หลายบัญชี): ${Object.entries(APP_CONFIG.sharedEmails).map(([e, n]) =>
              `${esc(e)} สูงสุด ${n} บัญชี (ใช้แล้ว ${sharedUsed[e] || 0})`).join(', ')} — บัญชีที่ใช้อีเมลร่วมเข้าระบบด้วย User ID และรีเซ็ตรหัสด้วยรหัสชั่วคราว</div>` : ''}</div>
          <div class="field"><label for="eDept">แผนก</label><select id="eDept">${deptOpts(u.departmentCode)}</select></div>
          <div class="field"><label for="eRole">บทบาท</label><select id="eRole">${roleOpts(u.role)}</select></div>
          <label class="check"><input type="checkbox" id="eViewProd" ${u.canViewProduction ? 'checked' : ''}> สามารถดูแผนผลิตได้</label>
          <div class="hint">เปิดให้เห็นเมนู "แผนผลิต vs ผลิตจริง" (ดูอย่างเดียว) — Admin, ผู้จัดการ, หัวหน้างาน และวิศวกร เห็นอยู่แล้วโดยไม่ต้องติ๊ก</div>
          <label class="check"><input type="checkbox" id="eViewSim" ${u.canViewSim ? 'checked' : ''}> สามารถดู Simulation ไลน์ผลิตได้</label>
          <div class="hint">เปิดให้เห็นเมนู "Simulation ไลน์ผลิต" (จำลอง/บันทึกสถานการณ์ได้) — Admin และวิศวกร เห็นอยู่แล้วโดยไม่ต้องติ๊ก · หน้านี้ใช้ข้อมูลแผนผลิต จึงเปิดสิทธิ์ดูแผนผลิตให้ด้วย</div>
          <label class="check"><input type="checkbox" id="eActive" ${u.active ? 'checked' : ''} ${self ? 'disabled' : ''}> เปิดใช้งานบัญชีนี้</label>
          ${self ? '<div class="hint">ไม่สามารถปิดการใช้งานบัญชีของตัวเองได้</div>' : ''}
        </div>
        <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary">บันทึก</button></div>
      </form>`);
    // ติ๊ก Simulation = ต้องดูแผนผลิตได้ด้วย (หน้า Simulation ใช้ข้อมูลแผนผลิต)
    const vSim = document.getElementById('eViewSim'), vProd = document.getElementById('eViewProd');
    const syncSim = () => { if (vSim.checked) vProd.checked = true; vProd.disabled = vSim.checked; };
    vSim.addEventListener('change', syncSim); syncSim();
    document.getElementById('ef').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const updated = await api.updateUser(u.userId, {
          name: document.getElementById('eName').value, departmentCode: document.getElementById('eDept').value,
          role: document.getElementById('eRole').value, active: document.getElementById('eActive').checked,
          canViewProduction: document.getElementById('eViewProd').checked || document.getElementById('eViewSim').checked,
          canViewSim: document.getElementById('eViewSim').checked,
          email: document.getElementById('eEmail').value.trim()
        });
        if (self) { st.user = updated; MFN.app.drawChrome(); }
        m.close();
        toast(`บันทึกข้อมูล <b>${esc(u.userId)}</b> แล้ว`);
        if (self && updated.role !== 'admin') location.hash = '#/dashboard';
        else MFN.views.users(view, query);
      } catch (err) { toast(esc(err.message), 'err'); }
    };
  }

  // ---------- รีเซ็ตรหัสผ่าน: ส่งลิงก์ทางอีเมล หรือสร้างรหัสชั่วคราว ----------
  function resetPw(u) {
    const canEmail = !!u.email && !!api.sendPasswordReset;
    const m = modal(`
      <div class="card modal" role="dialog" aria-modal="true" aria-labelledby="pt">
        <div class="card-pad"><h2 id="pt">รีเซ็ตรหัสผ่าน · <span class="mono">${esc(u.userId)}</span></h2>
          <p style="margin:0">${esc(u.name)}${u.email ? ` · ${esc(u.email)}` : ''}</p>
          <div class="reset-opt">
            <div><b>ส่งลิงก์รีเซ็ตไปที่อีเมล</b> <span class="badge plain tone-green">แนะนำ</span>
              <div class="row-sub">ผู้ใช้กดลิงก์ในอีเมลแล้วตั้งรหัสผ่านใหม่เอง — Admin ไม่เห็นรหัสผ่าน</div>
              ${canEmail ? (sharedMax(u.email) ? '<div class="warn-text">อีเมลร่วมหลายบัญชี — ถ้าส่งลิงก์ไม่ได้ ให้ใช้ "สร้างรหัสผ่านชั่วคราว"</div>' : '')
                : '<div class="warn-text">ผู้ใช้นี้ยังไม่มีอีเมล — กด "แก้ไข" เพื่อเพิ่มอีเมลก่อน</div>'}</div>
            <button type="button" class="btn primary" id="pMail" ${canEmail ? '' : 'disabled'}>ส่งลิงก์</button>
          </div>
          <div class="reset-opt">
            <div><b>สร้างรหัสผ่านชั่วคราว</b>
              <div class="row-sub">Admin แจ้งรหัสให้ผู้ใช้เอง รหัสเดิมใช้ไม่ได้ทันที</div></div>
            <button type="button" class="btn" id="pOk">สร้างรหัส</button>
          </div>
        </div>
        <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button></div>
      </div>`);
    document.getElementById('pMail').onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = 'กำลังส่ง…';
      try {
        const r = await api.sendPasswordReset(u.userId);
        m.close();
        toast(r.simulated ? `(โหมดจำลอง) จะส่งลิงก์ไปที่ ${esc(r.email)} — ไม่ได้ส่งอีเมลจริง`
          : `ส่งลิงก์รีเซ็ตรหัสผ่านไปที่ <b>${esc(r.email)}</b> แล้ว`);
      } catch (err) { toast(esc(err.message), 'err'); e.target.disabled = false; e.target.textContent = 'ส่งลิงก์'; }
    };
    document.getElementById('pOk').onclick = async () => {
      try {
        const r = await api.resetPassword(u.userId);
        m.close();
        showCredentials('รีเซ็ตรหัสผ่านเรียบร้อย', [{ user: u, pw: r.tempPassword }]);
      } catch (err) { toast(esc(err.message), 'err'); }
    };
  }
})();

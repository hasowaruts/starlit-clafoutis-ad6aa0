// หน้าจอ: ตั้งค่าผู้ดูแลระบบครั้งแรก, เข้าสู่ระบบ, ขอสร้างบัญชี, เปลี่ยน/ตั้งรหัสผ่านใหม่
(function () {
  const { esc, toast, passwordProblem } = MFN.ui;
  const st = MFN.state;
  const api = MFN.api;
  const COMPANY = 'อัลเฟรโด เอ็นเตอร์ไพรส์ จำกัด';
  const DOMAIN = (APP_CONFIG.companyEmailDomain || '').toLowerCase();
  const isCompanyEmail = (e) => !DOMAIN || e.toLowerCase().endsWith('@' + DOMAIN);

  function shell(title, sub, body) {
    return `<div class="auth-wrap"><div class="card auth-card">
      <div class="auth-brand"><span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg>
      </span><div style="flex:1"><div class="brand-name">iNEO</div><div class="brand-sub">Maintenance Request · Alfredo Enterprises</div></div>
      ${MFN.ui.themeButton()}</div>
      <h1>${title}</h1>${sub ? `<p class="muted" style="margin:4px 0 0">${sub}</p>` : ''}
      ${body}</div></div>`;
  }
  const pwHint = '<div class="hint">อย่างน้อย 8 ตัว มีทั้งตัวอักษรภาษาอังกฤษและตัวเลข</div>';
  const showErr = (form, msg) => { const el = form.querySelector('.form-err'); el.textContent = msg; el.hidden = !msg; };

  // ---------- ตั้งค่าครั้งแรก: สร้าง Administrator ----------
  MFN.views.setup = async function (view, onDone) {
    const live = MFN.app.current();
    const depts = await api.listDepartments();
    if (!live()) return;
    const deptOpts = depts.map((d) => `<option value="${esc(d.code)}" ${d.code === 'MT' ? 'selected' : ''}>${esc(d.code)} — ${esc(d.name)}</option>`).join('');
    view.innerHTML = shell('ตั้งค่าครั้งแรก', 'สร้างบัญชี <b>ผู้ดูแลระบบ (Administrator)</b> สำหรับคุณ ใช้จัดการผู้ใช้และแผนกทั้งหมด', `
      <form class="auth-form" id="f" novalidate>
        <div class="field"><label for="name">ชื่อ-นามสกุล <span class="req">*</span></label><input id="name" autocomplete="name" required></div>
        <div class="field"><label for="uid">User ID สำหรับเข้าระบบ <span class="req">*</span></label>
          <input id="uid" value="admin" autocomplete="username" required><div class="hint">ภาษาอังกฤษหรือตัวเลข 3–20 ตัว</div></div>
        <div class="field"><label for="dept">แผนก</label><select id="dept">${deptOpts}</select></div>
        <div class="field"><label for="pw">รหัสผ่าน <span class="req">*</span></label><input id="pw" type="password" autocomplete="new-password" required>${pwHint}</div>
        <div class="field"><label for="pw2">ยืนยันรหัสผ่าน <span class="req">*</span></label><input id="pw2" type="password" autocomplete="new-password" required></div>
        <div class="form-err" role="alert" hidden></div>
        <button class="btn primary block" type="submit">สร้างบัญชี Administrator</button>
      </form>`);
    const f = document.getElementById('f');
    f.name.focus();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const pw = f.pw.value;
      if (!f.name.value.trim()) return showErr(f, 'กรุณาระบุชื่อ-นามสกุล');
      const p = passwordProblem(pw);
      if (p) return showErr(f, p);
      if (pw !== f.pw2.value) return showErr(f, 'รหัสผ่านทั้งสองช่องไม่ตรงกัน');
      const btn = f.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        st.user = await api.setupAdmin({ userId: f.uid.value.trim(), name: f.name.value, departmentCode: f.dept.value, password: pw });
        toast(`สร้างบัญชีผู้ดูแลระบบ <b>${esc(st.user.userId)}</b> เรียบร้อย`);
        onDone();
      } catch (err) { showErr(f, err.message); btn.disabled = false; }
    };
  };

  // ---------- เข้าสู่ระบบ ----------
  MFN.views.login = function (view, onDone) {
    view.innerHTML = shell('เข้าสู่ระบบ', '', `
      <form class="auth-form" id="f" novalidate>
        <div class="field"><label for="uid">User ID หรืออีเมล</label>
          <input id="uid" autocomplete="username" autocapitalize="none" spellcheck="false" required placeholder="เช่น PRD001 หรือ name@${esc(DOMAIN || 'company.com')}"></div>
        <div class="field"><label for="pw">รหัสผ่าน</label><input id="pw" type="password" autocomplete="current-password" required></div>
        <div class="form-err" role="alert" hidden></div>
        <button class="btn primary block" type="submit">เข้าสู่ระบบ</button>
        <div class="auth-sep"><span>ยังไม่มีบัญชี?</span></div>
        <a class="btn block" href="#/register">ขอสร้าง User ID และรหัสผ่าน</a>
        <p class="muted" style="font-size:13px;margin:0;text-align:center">ลืมรหัสผ่าน — ติดต่อผู้ดูแลระบบเพื่อส่งลิงก์รีเซ็ตไปที่อีเมลของคุณ</p>
        <p style="margin:0;text-align:center"><a href="manual.html" target="_blank" rel="noopener">📖 คู่มือการใช้งาน</a></p>
      </form>`);
    const f = document.getElementById('f');
    f.uid.focus();
    // ระบบเพิ่งล้างข้อมูลการเข้าสู่ระบบที่ค้างและโหลดหน้าใหม่ให้ (ดู resetStuckAuth ใน supabaseApi.js)
    // ชื่อ key ต้องตรงกับ RESET_FLAG ใน supabaseApi.js
    let wasReset = false;
    try { wasReset = sessionStorage.getItem('mfn.authReset') === '1'; sessionStorage.removeItem('mfn.authReset'); } catch (e) { /* ไม่บังคับ */ }
    if (wasReset) showErr(f, 'การเข้าสู่ระบบใช้เวลานานผิดปกติ ระบบล้างข้อมูลที่ค้างและโหลดหน้าใหม่ให้แล้ว — กรุณาเข้าสู่ระบบอีกครั้ง');
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (!f.uid.value.trim() || !f.pw.value) return showErr(f, 'กรุณากรอก User ID (หรืออีเมล) และรหัสผ่าน');
      const btn = f.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'กำลังตรวจสอบ…';
      try {
        st.user = await api.login(f.uid.value.trim(), f.pw.value);
        onDone();
      } catch (err) {
        showErr(f, err.message);
        f.pw.value = ''; f.pw.focus();
        btn.disabled = false; btn.textContent = 'เข้าสู่ระบบ';
      }
    };
  };

  // ---------- ขอสร้าง User ID และรหัสผ่าน (รอ Admin อนุมัติ) ----------
  MFN.views.register = async function (view) {
    const live = MFN.app.current();
    const depts = await api.listDepartments();
    if (!live()) return;
    const deptOpts = '<option value="">— เลือกแผนก —</option>' +
      depts.map((d) => `<option value="${esc(d.code)}">${esc(d.name)}</option>`).join('');
    view.innerHTML = shell('ขอสร้าง User ID', 'กรอกข้อมูลแล้วตั้งรหัสผ่านของคุณเอง ผู้ดูแลระบบจะตรวจสอบและอนุมัติก่อนเริ่มใช้งาน', `
      <form class="auth-form" id="f" novalidate>
        <div class="field"><label for="name">ชื่อ-นามสกุล <span class="req">*</span></label><input id="name" autocomplete="name" maxlength="80" required></div>
        <div class="field"><label for="email">อีเมล <span class="req">*</span></label>
          <input id="email" type="email" autocomplete="email" spellcheck="false" maxlength="120" required placeholder="${DOMAIN ? 'name@' + esc(DOMAIN) : 'name@company.com'}">
          <div class="hint hint-strong">โปรดระบุอีเมลบริษัท${esc(COMPANY)}${DOMAIN ? ` (ลงท้ายด้วย <b>@${esc(DOMAIN)}</b>)` : ''} — ใช้เข้าสู่ระบบและรับลิงก์รีเซ็ตรหัสผ่าน</div></div>
        <div class="field"><label for="dept">แผนก <span class="req">*</span></label><select id="dept" required>${deptOpts}</select></div>
        <div class="field"><label for="pw">ตั้งรหัสผ่าน <span class="req">*</span></label><input id="pw" type="password" autocomplete="new-password" required>${pwHint}</div>
        <div class="field"><label for="pw2">ยืนยันรหัสผ่าน <span class="req">*</span></label><input id="pw2" type="password" autocomplete="new-password" required></div>
        <div class="field"><label for="note">หมายเหตุถึงผู้ดูแลระบบ</label><input id="note" maxlength="300" placeholder="เช่น ตำแหน่ง หรือเหตุผลที่ขอใช้งาน (ไม่บังคับ)"></div>
        <div class="form-err" role="alert" hidden></div>
        <button class="btn primary block" type="submit">ส่งคำขอ</button>
        <a class="btn block" href="#/login">กลับไปหน้าเข้าสู่ระบบ</a>
      </form>`);
    const f = document.getElementById('f');
    f.name.focus();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const email = f.email.value.trim();
      if (f.name.value.trim().length < 2) return showErr(f, 'กรุณาระบุชื่อ-นามสกุล');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showErr(f, `กรุณาระบุอีเมลบริษัท${COMPANY} ให้ถูกต้อง`);
      if (!isCompanyEmail(email)) return showErr(f, `กรุณาใช้อีเมลบริษัท${COMPANY} ที่ลงท้ายด้วย @${DOMAIN}`);
      if (!f.dept.value) return showErr(f, 'กรุณาเลือกแผนก');
      const p = passwordProblem(f.pw.value);
      if (p) return showErr(f, p);
      if (f.pw.value !== f.pw2.value) return showErr(f, 'รหัสผ่านทั้งสองช่องไม่ตรงกัน');
      const btn = f.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'กำลังส่ง…';
      try {
        await api.registerRequest({ name: f.name.value.trim(), email, departmentCode: f.dept.value, password: f.pw.value, note: f.note.value });
        view.innerHTML = shell('ส่งคำขอเรียบร้อย', '', `
          <div class="notice tone-green" style="margin-top:16px">ผู้ดูแลระบบได้รับแจ้งเตือนคำขอของคุณแล้ว</div>
          <ol class="steps-list">
            <li>รอผู้ดูแลระบบตรวจสอบและอนุมัติ</li>
            <li>เมื่ออนุมัติแล้ว เข้าสู่ระบบด้วยอีเมล <b>${esc(email)}</b> และรหัสผ่านที่คุณตั้งไว้</li>
            <li>ระบบจะกำหนด User ID ให้ (ดูได้ที่เมนูมุมขวาบนหลังเข้าสู่ระบบ)</li>
          </ol>
          <a class="btn primary block" href="#/login">กลับไปหน้าเข้าสู่ระบบ</a>`);
      } catch (err) { showErr(f, err.message); btn.disabled = false; btn.textContent = 'ส่งคำขอ'; }
    };
  };

  // ---------- เปลี่ยนรหัสผ่าน ----------
  // mode: false = เปลี่ยนเอง, 'forced' = บังคับเปลี่ยนรหัสชั่วคราว, 'recovery' = มาจากลิงก์รีเซ็ตในอีเมล (ไม่ต้องใช้รหัสเดิม)
  MFN.views.password = function (view, mode, onDone) {
    const recovery = mode === 'recovery';
    const forced = !!mode;
    const body = `
      <form class="auth-form" id="f" novalidate>
        ${recovery ? '' : `<div class="field"><label for="old">${mode === 'forced' ? 'รหัสผ่านชั่วคราว (ที่ได้รับจากผู้ดูแลระบบ)' : 'รหัสผ่านปัจจุบัน'}</label>
          <input id="old" type="password" autocomplete="current-password" required></div>`}
        <div class="field"><label for="pw">รหัสผ่านใหม่</label><input id="pw" type="password" autocomplete="new-password" required>${pwHint}</div>
        <div class="field"><label for="pw2">ยืนยันรหัสผ่านใหม่</label><input id="pw2" type="password" autocomplete="new-password" required></div>
        <div class="form-err" role="alert" hidden></div>
        <button class="btn primary block" type="submit">บันทึกรหัสผ่านใหม่</button>
        ${forced ? '<button class="btn block" type="button" id="logout">ออกจากระบบ</button>' : '<a class="btn block" href="#/dashboard">ยกเลิก</a>'}
      </form>`;
    view.innerHTML = recovery
      ? shell('ตั้งรหัสผ่านใหม่', `สวัสดี ${esc(st.user.name)} — ตั้งรหัสผ่านใหม่สำหรับบัญชี <b class="mono">${esc(st.user.userId)}</b>`, body)
      : forced
        ? shell('ตั้งรหัสผ่านใหม่', `สวัสดี ${esc(st.user.name)} — กรุณาเปลี่ยนรหัสผ่านชั่วคราวก่อนเริ่มใช้งาน`, body)
        : `<div class="auth-inline card card-pad"><h1>เปลี่ยนรหัสผ่าน</h1>${body}</div>`;
    const f = document.getElementById('f');
    (f.old || f.pw).focus();
    const lo = document.getElementById('logout');
    if (lo) lo.onclick = () => MFN.app.logout();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const p = passwordProblem(f.pw.value);
      if (p) return showErr(f, p);
      if (f.pw.value !== f.pw2.value) return showErr(f, 'รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
      const btn = f.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        st.user = recovery ? await api.setNewPassword(f.pw.value) : await api.changePassword(f.old.value, f.pw.value);
        st.recovery = false;
        toast('ตั้งรหัสผ่านใหม่เรียบร้อย');
        onDone();
      } catch (err) { showErr(f, err.message); btn.disabled = false; }
    };
  };
})();

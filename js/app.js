// ตัวหลักของแอป: ตรวจการเข้าสู่ระบบ, routing, แถบเมนู, การซิงค์สถานะกับ D365
(function () {
  const S = MFN.Status;
  const st = MFN.state;
  const api = MFN.api;
  const cfg = APP_CONFIG;
  const V = MFN.views;
  const { esc, toast, parseHash, can, roleBadge, deptName, modalOpen, forbiddenHtml } = MFN.ui;

  const view = document.getElementById('view');
  let syncTimer = null;

  // ---------- router ----------
  // ลำดับการเปิดหน้า: ถ้าผู้ใช้เปลี่ยนหน้าระหว่างที่หน้าเดิมยังโหลดไม่เสร็จ
  // หน้าเดิม (ที่โหลดช้ากว่า) ต้องไม่วาดทับหน้าใหม่ — ดู current()
  let routeSeq = 0;
  // ให้หน้าจอเรียกตอนเริ่ม แล้วเรียกฟังก์ชันที่ได้หลัง await ทุกครั้ง: false = มีการเปิดหน้าใหม่แล้ว ให้หยุดวาด
  function current() { const seq = routeSeq; return () => seq === routeSeq; }

  async function route() {
    const seq = ++routeSeq;
    MFN.ui.onResize = null;
    const { parts, query } = parseHash();
    try {
      if (!st.user) {
        document.body.classList.add('guest');
        document.body.classList.remove('d3');
        const { needsSetup } = await api.setupState();
        if (seq !== routeSeq) return;
        if (needsSetup) return V.setup(view, afterLogin);
        if (parts[0] === 'register') return await V.register(view);
        return V.login(view, afterLogin);
      }
      document.body.classList.remove('guest');
      // เปิดจากลิงก์รีเซ็ตรหัสผ่านในอีเมล หรือถูกบังคับเปลี่ยนรหัสชั่วคราว
      if (st.recovery || st.user.mustChangePassword) {
        document.body.classList.add('guest');
        return V.password(view, st.recovery ? 'recovery' : 'forced', () => {
          document.body.classList.remove('guest');
          history.replaceState(null, '', '#/dashboard');
          afterLogin();
        });
      }
      drawChrome(parts[0] || 'dashboard');
      // หน้าภาพรวม = ธีม 3D โทนเข้มเสมอ (หน้าอื่นใช้ธีมปกติ)
      document.body.classList.toggle('d3', !parts[0] || parts[0] === 'dashboard');
      checkOt();
      checkLeave();
      checkStock();
      checkRepair();

      switch (parts[0]) {
        case 'requests': return parts[1] ? await V.detail(view, parts[1]) : await V.list(view, query);
        case 'new': return V.newRequest(view);
        case 'q': return await V.quick(view, decodeURIComponent(parts[1] || ''));   // แจ้งซ่อมด่วน (สแกน QR ที่เครื่องจักร)
        case 'qa': return await V.quickArea(view, query);                           // แจ้งซ่อมด่วน (สแกน QR ห้อง / โซน)
        case 'qr': return V.qrPrint(view);                                          // ปริ๊น QR ติดเครื่องจักร
        case 'reports': return can('reports') ? await V.reports(view, query) : (view.innerHTML = forbiddenHtml);
        case 'production': return can('production') ? await V.production(view, query) : (view.innerHTML = forbiddenHtml);
        case 'capacity': return can('production') ? await V.capacity(view) : (view.innerHTML = forbiddenHtml);   // Capacity Products ราย SKU
        case 'sim': return can('sim') ? await V.sim(view, query) : (view.innerHTML = forbiddenHtml);   // Simulation ไลน์ผลิต
        case 'pm': return can('pm') ? await V.pm(view, parts, query) : (view.innerHTML = forbiddenHtml);
        case 'stock': return can('stock') ? await V.stock(view, parts, query) : (view.innerHTML = forbiddenHtml);
        case 'ot': return can('ot') ? await V.ot(view, parts, query) : (view.innerHTML = forbiddenHtml);
        case 'leave': return can('leave') ? await V.leave(view, parts, query) : (view.innerHTML = forbiddenHtml);
        case 'shift': return can('shift') ? await V.shift(view, parts, query) : (view.innerHTML = forbiddenHtml);
        case 'project': return can('project') ? await V.project(view, parts, query) : (view.innerHTML = forbiddenHtml);
        case 'repair': return can('repair') ? await V.repair(view, parts, query) : (view.innerHTML = forbiddenHtml);   // ประวัติการซ่อมเครื่องจักร
        case 'energy': return can('energy') ? await V.energy(view, parts, query) : (view.innerHTML = forbiddenHtml);   // การจัดการพลังงาน
        case 'downtime': return can('downtime') ? await V.downtime(view, query) : (view.innerHTML = forbiddenHtml);
        case 'users': return can('users') ? await V.users(view, query) : (view.innerHTML = forbiddenHtml);
        case 'password': return V.password(view, false, () => { location.hash = '#/dashboard'; });
        default: return await V.dashboard(view);
      }
    } catch (e) {
      if (seq !== routeSeq) return; // หน้านี้ถูกแทนที่แล้ว ไม่ต้องแสดงข้อผิดพลาดทับหน้าใหม่
      if (/เข้าสู่ระบบ/.test(e.message)) return logout();
      view.innerHTML = `<div class="card empty">เกิดข้อผิดพลาด: ${esc(e.message)}</div>`;
    }
  }

  // ---------- แถบเมนูด้านบน ----------
  function drawChrome(active) {
    if (active === undefined) active = parseHash().parts[0] || 'dashboard';
    document.querySelectorAll('[data-nav]').forEach((a) => {
      a.classList.toggle('active', a.dataset.nav === active);
      if (a.dataset.nav === active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      a.hidden = !!a.dataset.perm && !can(a.dataset.perm);
    });
    // ลิงก์คู่มือในแผงซ้าย (คู่มือโอทีแสดงเฉพาะผู้ที่ใช้ระบบโอทีได้)
    document.querySelectorAll('.side-link[data-perm]').forEach((a) => { a.hidden = !can(a.dataset.perm); });
    // มือถือ: แถบเมนูล่างเลื่อนซ้าย-ขวาได้ → เลื่อนให้เห็นเมนูของหน้าปัจจุบัน (เลื่อนเฉพาะแถบเมนู ไม่เลื่อนหน้า)
    const navEl = document.getElementById('nav'), on = navEl && navEl.querySelector('a.active');
    if (on && navEl.scrollWidth > navEl.clientWidth) {
      const l = on.offsetLeft - navEl.offsetLeft, r = l + on.offsetWidth;
      if (l < navEl.scrollLeft || r > navEl.scrollLeft + navEl.clientWidth) navEl.scrollLeft = Math.max(0, l - (navEl.clientWidth - on.offsetWidth) / 2);
    }
    // ชื่อหน้าบนแถบด้านบน
    const cur = document.querySelector(`[data-nav="${active}"] span`);
    document.getElementById('pageTitle').textContent = active === 'password' ? 'เปลี่ยนรหัสผ่าน'
      : active === 'new' ? 'แจ้งซ่อมใหม่' : active === 'q' || active === 'qa' ? 'แจ้งซ่อมด่วน' : active === 'qr' ? 'ปริ๊น QR แจ้งซ่อมด่วน' : cur ? cur.textContent : 'ภาพรวม';
    const u = st.user;
    const initials = u.name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('');
    document.getElementById('userMenu').innerHTML = `
      <details class="user-menu">
        <summary><span class="avatar" aria-hidden="true">${esc(initials)}</span>
          <span class="um-text"><span class="um-name">${esc(u.name)}</span><span class="um-sub">${esc(S.roles[u.role])}</span></span></summary>
        <div class="um-pop card">
          <div class="um-head"><div class="row-title">${esc(u.name)}</div>
            <div class="row-sub mono">${esc(u.userId)}</div>
            ${u.email ? `<div class="row-sub">${esc(u.email)}</div>` : ''}
            <div style="margin-top:6px">${roleBadge(u.role)}</div>
            <div class="row-sub" style="margin-top:4px">แผนก: ${esc(deptName(u.departmentCode))}</div></div>
          <a href="#/password">เปลี่ยนรหัสผ่าน</a>
          <a href="manual.html" target="_blank" rel="noopener">คู่มือการใช้งาน</a>
          <a href="manual-qr.html" target="_blank" rel="noopener">คู่มือแจ้งซ่อมด่วน QR</a>
          ${can('ot') ? '<a href="manual-ot.html" target="_blank" rel="noopener">คู่มือการลงโอที</a>' : ''}
          ${can('leave') ? '<a href="manual-leave.html" target="_blank" rel="noopener">คู่มือการลางาน</a>' : ''}
          ${can('stock') ? '<a href="manual-stock.html" target="_blank" rel="noopener">คู่มือสต็อกอะไหล่</a>' : ''}
          ${can('project') ? '<a href="manual-project.html" target="_blank" rel="noopener">คู่มือระบบโครงการ</a>' : ''}
          ${can('sim') ? '<a href="manual-sim.html" target="_blank" rel="noopener">คู่มือ Simulation ไลน์ผลิต</a>' : ''}
          <a href="manual-app.html" target="_blank" rel="noopener">คู่มือการติดตั้งแอป</a>
          ${isStandalone() ? '' : '<button type="button" id="btnInstall">📲 ติดตั้งแอปบนมือถือ</button>'}
          <button type="button" id="btnLogout">ออกจากระบบ</button>
        </div>
      </details>`;
    const dm = document.querySelector('.user-menu');
    dm.querySelectorAll('a, button').forEach((el) => el.addEventListener('click', () => dm.removeAttribute('open')));
    document.getElementById('btnLogout').onclick = logout;
    const bi = document.getElementById('btnInstall');
    if (bi) bi.onclick = openInstall;
    drawSignupBadge();
  }

  // ---------- ติดตั้งเป็นแอป (PWA) ----------
  // Android/Chrome/Edge: ใช้หน้าต่างติดตั้งของเบราว์เซอร์ · iPhone/iPad: Safari → แชร์ → เพิ่มไปยังหน้าจอโฮม
  let installPrompt = null;
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });
  window.addEventListener('appinstalled', () => { installPrompt = null; toast('ติดตั้งแอปแล้ว — เปิดได้จากไอคอนบนหน้าจอ'); });
  function openInstall() {
    const ios = isIos();
    const m = MFN.ui.modal(`<div class="card modal install-modal" role="dialog" aria-modal="true" aria-labelledby="inT"><div class="card-pad">
      <div class="install-head"><img src="icons/icon-192.png" alt="" width="64" height="64"><div><h2 id="inT">ติดตั้งแอปแจ้งซ่อม</h2>
        <div class="row-sub">มีไอคอนบนหน้าจอ เปิดเต็มจอเหมือนแอป ไม่ต้องดาวน์โหลดจาก Store</div></div></div>
      ${installPrompt ? '<button type="button" class="btn primary install-go" id="inGo">📲 ติดตั้งเลย</button>' : ''}
      ${ios ? `<ol class="install-steps"><li>เปิดหน้านี้ด้วย <b>Safari</b> (ถ้าเปิดจาก LINE / Chrome ให้กด “เปิดใน Safari” ก่อน)</li>
        <li>แตะปุ่ม <b>แชร์</b> <span aria-hidden="true">(สี่เหลี่ยมมีลูกศรชี้ขึ้น ⬆)</span> ที่แถบด้านล่าง</li>
        <li>เลื่อนลงแล้วแตะ <b>“เพิ่มไปยังหน้าจอโฮม”</b> → แตะ <b>“เพิ่ม”</b></li></ol>`
      : installPrompt ? '' : `<ol class="install-steps"><li>เปิดหน้านี้ด้วย <b>Chrome</b> (Android) หรือ Chrome / Edge (คอมพิวเตอร์)</li>
        <li>แตะเมนู <b>⋮</b> มุมขวาบน → <b>“ติดตั้งแอป”</b> หรือ <b>“เพิ่มลงในหน้าจอหลัก”</b></li>
        <li>แตะ <b>“ติดตั้ง”</b> — ไอคอน Alfredo จะอยู่บนหน้าจอ</li></ol>`}
      <div class="row-sub">หลังติดตั้งแล้ว ระบบอัปเดตเองทุกครั้งที่มีการปรับปรุง ไม่ต้องติดตั้งใหม่ · <a href="manual-app.html" target="_blank" rel="noopener">ดูคู่มือการติดตั้งแบบมีภาพ</a></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button></div></div>`);
    const go = document.getElementById('inGo');
    if (go) go.onclick = async () => {
      const p = installPrompt; if (!p) return;
      p.prompt();
      try { const r = await p.userChoice; if (r.outcome === 'accepted') m.close(); } catch (e) { /* ยกเลิก */ }
      installPrompt = null;
    };
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { /* ใช้งานต่อได้ตามปกติ */ }); });
  }

  // ---------- แจ้งเตือน Admin: คำขอสร้างบัญชีที่รออนุมัติ ----------
  let signupCount = null;
  function drawSignupBadge() {
    const b = document.getElementById('signupBadge');
    b.textContent = signupCount || '';
    b.hidden = !signupCount || !can('users');
  }
  async function checkSignups(notify) {
    if (!st.user || !can('users') || !api.listSignupRequests) return;
    try {
      const list = await api.listSignupRequests();
      const prev = signupCount;
      signupCount = list.length;
      drawSignupBadge();
      const fresh = prev === null ? list.length : list.length - prev;
      if (notify && fresh > 0) {
        const latest = list[list.length - 1];
        toast(prev === null
          ? `มีคำขอสร้างบัญชีรออนุมัติ <b>${list.length}</b> รายการ`
          : `คำขอสร้างบัญชีใหม่: <b>${esc(latest.name)}</b> (${esc(latest.email)})`, 'd365', () => { location.hash = '#/users'; });
      }
      if (prev !== null && prev !== signupCount && parseHash().parts[0] === 'users' && !modalOpen()) MFN.ui.softly(route);
    } catch (e) { /* ไม่ขัดการใช้งานหลัก */ }
  }
  // ---------- ตัวเลขบนเมนูโอที: รายการที่รอฉันอนุมัติ / ยืนยันการมาทำ ----------
  let otCount = 0;
  function drawOtBadge() {
    const b = document.getElementById('otBadge');
    if (!b) return;
    b.textContent = otCount || '';
    b.hidden = !otCount || !can('ot');
  }
  async function checkOt() {
    if (!st.user || !can('ot') || !api.listOt || !MFN.OT.roles.lead.includes(st.user.role)) { otCount = 0; drawOtBadge(); return; }
    try {
      const list = await api.listOt({ from: MFN.PM.addDays(MFN.OT.today(), -60) });
      otCount = list.filter((o) => MFN.OT.can('approve', o, st.user) || MFN.OT.can('confirm', o, st.user)).length;
      drawOtBadge();
    } catch (e) { /* ไม่ขัดการใช้งานหลัก */ }
  }
  // ---------- ตัวเลขบนเมนูลางาน: ใบลาที่รอฉันอนุมัติ ----------
  let leaveCount = 0;
  function drawLeaveBadge() {
    const b = document.getElementById('leaveBadge');
    if (!b) return;
    b.textContent = leaveCount || '';
    b.hidden = !leaveCount || !can('leave');
  }
  async function checkLeave() {
    const LV = MFN.LEAVE;
    if (!st.user || !can('leave') || !api.listLeave || !LV.roles.lead.includes(st.user.role)) { leaveCount = 0; drawLeaveBadge(); return; }
    try {
      const list = await api.listLeave({ from: MFN.PM.addDays(LV.today(), -60) });
      leaveCount = list.filter((l) => LV.can('approve', l, st.user)).length;
      drawLeaveBadge();
    } catch (e) { /* ไม่ขัดการใช้งานหลัก */ }
  }
  // ---------- ตัวเลขบนเมนูประวัติการซ่อม: รอฉันอนุมัติ + ถูกส่งกลับให้ฉันแก้ ----------
  let repairCount = 0, repairAt = 0;
  function drawRepairBadge() {
    const b = document.getElementById('repairBadge');
    if (!b) return;
    b.textContent = repairCount || '';
    b.hidden = !repairCount || !can('repair');
  }
  async function checkRepair() {
    const u = st.user;
    if (!u || !can('repair') || !api.repairPending) { repairCount = 0; drawRepairBadge(); return; }
    if (Date.now() - repairAt < 5000) { drawRepairBadge(); return; }
    repairAt = Date.now();
    try {
      const list = await api.repairPending();
      repairCount = list.filter((r) => MFN.RH.can('approve', r, u) || (r.status === 'RETURNED' && r.createdById === u.userId)).length;
      drawRepairBadge();
    } catch (e) { /* ไม่ขัดการใช้งานหลัก */ }
  }
  // ---------- แจ้งเตือนสต็อกอะไหล่: ต่ำกว่า Min (ธุรการ หัวหน้างาน ผู้จัดการ) + เบิกรอรับทราบ (หัวหน้างานขึ้นไป) ----------
  let stockCount = 0, stockAt = 0;
  function drawStockBadge() {
    const b = document.getElementById('stockBadge');
    if (!b) return;
    b.textContent = stockCount || '';
    b.hidden = !stockCount || !can('stock');
  }
  async function checkStock(force) {
    const u = st.user, SK = MFN.STOCK;
    if (!u || !can('stock') || !api.stockAlertCounts) { stockCount = 0; drawStockBadge(); return; }
    if (!force && Date.now() - stockAt < 60000) { drawStockBadge(); return; } // ไม่ต้องถามทุกครั้งที่เปลี่ยนหน้า
    stockAt = Date.now();
    try {
      const c = await api.stockAlertCounts();
      const need = SK.can('alert', u.role) ? (c.needOrder || 0) : 0;
      const pend = SK.can('ack', u.role) ? (c.pending || 0) : 0;
      stockCount = need + pend;
      drawStockBadge();
      // ข้อความเด้งเมื่อมีอะไหล่ต่ำกว่า Min เพิ่มขึ้นจากที่เคยเห็น
      const key = 'mfn.stockNeed.' + u.userId;
      let seen = null; try { seen = localStorage.getItem(key); } catch (e) { seen = null; }
      if (need && (seen === null || need > Number(seen))) {
        toast(`อะไหล่ต่ำกว่า Minimum <b>${need}</b> รายการ — ต้องสั่งซื้อ`, 'd365', () => { location.hash = '#/stock?tab=reorder'; });
      }
      try { localStorage.setItem(key, String(need)); } catch (e) { /* ไม่บังคับ */ }
    } catch (e) { /* ไม่ขัดการใช้งานหลัก */ }
  }
  document.addEventListener('click', (e) => {
    const dm = document.querySelector('.user-menu[open]');
    if (dm && !dm.contains(e.target)) dm.removeAttribute('open');
  });

  // ---------- เข้า/ออกจากระบบ ----------
  async function loadMasterData() {
    try {
      [st.assets, st.technicians, st.departments, st.people] = await Promise.all([
        api.listAssets(), api.listTechnicians(), api.listDepartments(), api.listPeople ? api.listPeople() : []]);
    } catch (e) { toast('โหลดข้อมูลหลักจาก D365 ไม่สำเร็จ: ' + esc(e.message), 'err'); }
  }
  async function afterLogin() {
    await loadMasterData();
    const h = parseHash().parts[0];
    if (!h || ['password', 'login', 'register'].includes(h)) history.replaceState(null, '', '#/dashboard');
    await route();
    if (MFN.backup) MFN.backup.check();   // เตือนผู้ดูแลระบบเมื่อไม่ได้ Backup เกิน 7 วัน
    if (!syncTimer) {
      runSync();
      syncTimer = setInterval(runSync, cfg.pollIntervalMs);
      if (api.subscribe) api.subscribe(runSync); // Realtime (Supabase): อัพเดททันทีเมื่อมีการเปลี่ยนแปลง
      if (can('users')) {
        checkSignups(true);
        if (api.subscribeSignups) api.subscribeSignups(() => checkSignups(true));
      }
    }
  }
  async function logout() {
    await api.logout();
    st.user = null;
    signupCount = null;
    drawSignupBadge();
    otCount = 0;
    drawOtBadge();
    stockCount = 0; stockAt = 0;
    drawStockBadge();
    clearInterval(syncTimer); syncTimer = null;
    document.getElementById('modalRoot').innerHTML = '';
    history.replaceState(null, '', '#/dashboard');
    route();
  }

  // ---------- Sync with D365 ----------
  function drawSync() {
    const dot = document.getElementById('syncDot');
    dot.className = 'sync-dot ' + (st.syncing ? 'busy' : st.syncError ? 'err' : st.lastSync ? 'ok' : '');
    document.getElementById('syncBtn').classList.toggle('spin', st.syncing);
    document.getElementById('syncMode').textContent =
      { mock: 'D365 (โหมดจำลอง)', supabase: 'Supabase · Realtime', api: 'D365 เชื่อมต่อแล้ว' }[api.mode] || api.mode;
    document.getElementById('syncTime').textContent = st.syncing ? 'กำลังซิงค์…'
      : st.syncError ? 'ซิงค์ไม่สำเร็จ' : st.lastSync ? 'ซิงค์ล่าสุด ' + new Date(st.lastSync).toLocaleTimeString('th-TH') : 'ยังไม่ได้ซิงค์';
  }

  async function runSync() {
    if (st.syncing || !st.user) return;
    st.syncing = true; drawSync();
    try {
      const res = await api.sync(st.lastSync);
      st.lastSync = res.at; st.syncError = false;
      // แจ้งเตือนเฉพาะใบแจ้งซ่อมที่ผู้ใช้มีสิทธิ์เห็น
      const mine = res.changes.filter((c) => can('allDepts') || c.department === st.user.departmentCode);
      mine.forEach((c) => {
        st.recentlyChanged.add(c.id);
        setTimeout(() => st.recentlyChanged.delete(c.id), 4000);
      });
      mine.filter((c) => c.kind !== 'pushed').forEach((c) => toast(
        `<b>${esc(c.number)}</b> ${esc(c.title || '')}<br>เปลี่ยนเป็น <b>${esc(S.defs[c.to].th)}</b> <span class="muted">(จาก D365)</span>`,
        'd365', () => { location.hash = '#/requests/' + c.id; }));
      urgentAlert(mine);
      if (mine.length) refreshView(mine);
    } catch (e) {
      st.syncError = true;
      console.error(e);
    } finally {
      st.syncing = false; drawSync();
      checkSignups(true);   // สำรองกรณี Realtime หลุด / โหมดที่ไม่มี Realtime
    }
  }

  // ---------- แจ้งซ่อมด่วน (QR): แถบแจ้งเตือนสีแดง (ค้างจนกว่าจะแตะ) + เสียง/สั่น ----------
  // แจ้งหัวหน้างาน ผู้จัดการ ช่าง และ Admin ที่เปิดระบบอยู่ · ไม่แจ้งผู้ที่เป็นคนแจ้งเอง · แจ้งใบละครั้ง
  const alerted = new Set();
  let audioCtx = null;
  const audio = () => { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); return audioCtx; };
  // เบราว์เซอร์อนุญาตให้เล่นเสียงหลังผู้ใช้แตะหน้าจอแล้วเท่านั้น → เตรียมเสียงไว้ตั้งแต่แตะครั้งแรก
  document.addEventListener('pointerdown', () => { try { audio(); } catch (e) { /* ไม่มีเสียง */ } }, { once: true });
  function beep() {
    try {
      const ctx = audio();
      [0, 0.32, 0.64].forEach((t) => {
        const o = ctx.createOscillator(), g = ctx.createGain(), at = ctx.currentTime + t;
        o.type = 'square'; o.frequency.value = 880; g.gain.value = 0.07;
        o.connect(g); g.connect(ctx.destination); o.start(at); o.stop(at + 0.2);
      });
    } catch (e) { /* ไม่มีเสียง */ }
    if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
  }
  function urgentAlert(changes) {
    if (!can('urgentAlert')) return;
    const fresh = changes.filter((c) => c.channel === 'qr' && c.to === 'SUBMITTED' && c.reporter !== st.user.name && !alerted.has(c.id));
    fresh.forEach((c) => {
      alerted.add(c.id);
      toast(`🚨 <b>แจ้งซ่อมด่วน ${esc(c.number)}</b>${c.machineDown ? ' · ⛔ เครื่องหยุด' : ''}<br>${esc(c.title || '')}<br><span class="muted">แตะเพื่อเปิดใบแจ้งซ่อม</span>`,
        'urgent', () => { location.hash = '#/requests/' + c.id; });
    });
    if (fresh.length) beep();
  }

  // รีเฟรชหน้าจอปัจจุบันเมื่อมีข้อมูลเปลี่ยน (ไม่รบกวนขณะกรอกฟอร์ม/เปิด modal)
  function refreshView(changes) {
    if (modalOpen()) return;
    const active = document.activeElement;
    if (active && view.contains(active) && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName)) return; // กำลังพิมพ์/เลือกอยู่
    const { parts } = parseHash();
    // ฟอร์มแจ้งซ่อม / แจ้งซ่อมด่วน (QR): ไม่วาดใหม่ — ไม่งั้นหน้า "ส่งแล้ว" ถูกวาดทับเป็นฟอร์มว่าง
    if (['new', 'q', 'qa', 'users', 'password'].includes(parts[0])) return;
    if (parts[0] === 'requests' && parts[1]) {
      if (changes.some((c) => c.id === parts[1])) V.detail(view, parts[1]).catch(() => {});
      return;
    }
    MFN.ui.softly(route);
  }

  // ---------- init ----------
  // ---------- เปิด/ปิดแถบเมนูด้านซ้าย (ย่อเหลือไอคอน) — จำสถานะไว้ในเครื่อง ----------
  function initSideToggle() {
    const btn = document.getElementById('sideToggle');
    if (!btn) return;
    // ชื่อเมนูเป็น tooltip เมื่อย่อแถบ (ชี้เมาส์ที่ไอคอนแล้วเห็นชื่อ)
    document.querySelectorAll('.nav a, .side-link').forEach((a) => {
      const s = a.querySelector('span:not(.nav-badge)');
      if (s && !a.title) a.title = s.textContent.trim();
    });
    const paint = () => {
      const mini = document.body.classList.contains('side-mini');
      const label = mini ? 'แสดงแถบเมนูด้านซ้าย' : 'ซ่อนแถบเมนูด้านซ้าย';
      btn.title = label; btn.setAttribute('aria-label', label); btn.setAttribute('aria-expanded', String(!mini));
    };
    btn.onclick = () => {
      const mini = document.body.classList.toggle('side-mini');
      try { localStorage.setItem('mfn.sideMini', mini ? '1' : '0'); } catch (e) { /* ไม่มี storage */ }
      paint();
      // กราฟปรับขนาดตามพื้นที่ใหม่ หลังแถบเลื่อนเสร็จ
      setTimeout(() => { window.dispatchEvent(new Event('resize')); }, 230);
    };
    paint();
  }

  async function init() {
    initSideToggle();
    document.getElementById('syncBtn').onclick = runSync;
    MFN.ui.paintThemeButtons();
    drawSync();
    let resizeT;
    window.addEventListener('resize', () => {
      clearTimeout(resizeT);
      resizeT = setTimeout(() => { if (MFN.ui.onResize) MFN.ui.onResize(); }, 150);
    });
    window.addEventListener('hashchange', route);
    setInterval(drawSync, 30000);

    try { st.user = await api.me(); } catch (e) { st.user = null; }
    if (st.user) await afterLogin();
    else await route();
  }

  MFN.app = { runSync, logout, drawChrome, route, current, checkSignups: () => checkSignups(false), checkStock: () => checkStock(true), refreshBadges: () => { checkLeave(); repairAt = 0; checkRepair(); } };
  init();
})();

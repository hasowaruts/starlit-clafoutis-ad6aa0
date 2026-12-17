// ตัวช่วยที่ใช้ร่วมกันทุกหน้าจอ: state กลาง, การจัดรูปแบบ, badge, toast, modal, สิทธิ์
window.MFN = window.MFN || {};
MFN.views = MFN.views || {};

MFN.state = {
  user: null,
  lastSync: null, syncing: false, syncError: false,
  assets: [], technicians: [], departments: [], people: [],
  recentlyChanged: new Set()
};

MFN.ui = (function () {
  const S = MFN.Status;
  const st = MFN.state;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (iso) => new Date(iso).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const fmtDate = (iso) => new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
  function rel(iso) {
    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 1) return 'เมื่อสักครู่';
    if (m < 60) return m + ' นาทีที่แล้ว';
    const h = Math.round(m / 60);
    if (h < 24) return h + ' ชม.ที่แล้ว';
    return Math.round(h / 24) + ' วันที่แล้ว';
  }

  const statusBadge = (s) => `<span class="badge tone-${S.defs[s].tone}">${esc(S.defs[s].th)}</span>`;
  const prioBadge = (p) => `<span class="badge plain tone-${S.priorities[p].tone}">P${p} ${esc(S.priorities[p].th)}</span>`;
  const roleBadge = (r) => `<span class="badge plain tone-${S.roleTones[r] || 'gray'}">${esc(S.roles[r] || r)}</span>`;
  const syncTag = (r) => r.syncState === 'pending'
    ? '<span class="sync-tag pending" title="รอส่งข้อมูลไป D365">● รอซิงค์ D365</span>'
    : '<span class="sync-tag synced" title="ข้อมูลตรงกับ D365">✓ ซิงค์แล้ว</span>';
  const assetOf = (id) => st.assets.find((a) => a.id === id) || { id, code: id, name: id, location: '-', zone: '-' };
  // เครื่องจักรของใบแจ้งซ่อม — รองรับ "อื่นๆ โปรดระบุ" (เครื่องที่ไม่มีในรายการ)
  const assetOfReq = (r) => (r.assetId ? assetOf(r.assetId) : {
    id: '', code: 'อื่นๆ', name: r.assetOtherName || '-', location: r.assetOtherLocation || '-', zone: r.assetOtherZone || '-', other: true
  });
  const typeLabel = (r) => (r.type === 'OTHER' ? 'อื่นๆ: ' + (r.typeOther || '-') : S.requestTypes[r.type] || r.type);
  const OTHER = '__other';                 // ค่าใน drop down สำหรับ "อื่นๆ โปรดระบุ"
  const OTHER_LABEL = 'อื่นๆ โปรดระบุ';
  const techOf = (id) => st.technicians.find((t) => t.id === id);
  const deptName = (code) => (st.departments.find((d) => d.code === code) || {}).name || code || 'ไม่ระบุ';

  // ---------- สิทธิ์ตามบทบาท ----------
  const perms = {
    // ทุกบทบาทดูได้ (อ่านอย่างเดียว) — ผู้แจ้งซ่อมเห็นข้อมูลใบแจ้งซ่อมเฉพาะแผนกตัวเอง
    reports: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee', 'requester'],
    production: ['admin', 'manager', 'supervisor', 'engineer'],                                              // แผนผลิต vs ผลิตจริง (#/production) — ดู
    productionUpload: ['admin', 'manager', 'supervisor'],                                                    // อัปโหลดข้อมูลแผนผลิตจาก Excel
    downtime: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee', 'requester'],  // รายงานเวลาเครื่องจักรหยุด
    editDowntime: ['admin', 'manager', 'supervisor', 'technician'],                                          // แก้ไขเวลาเครื่องหยุด
    pm: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee', 'requester'],       // แผน PM (ดู) — สิทธิ์อื่นดู MFN.PM.roles
    ot: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee'],                    // โอที (ลง/อนุมัติ — ดู MFN.OT.roles)
    leave: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee'],                 // ลางาน (ยื่น/อนุมัติ — ดู MFN.LEAVE.roles)
    shift: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee'],                 // ตารางกะ (ดู · แก้ได้ดู MFN.SHIFT.roles)
    project: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee'],               // โครงการ (ดู · สร้าง/แก้/งบ ดู MFN.PRJ)
    repair: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee'],                // ประวัติการซ่อมเครื่องจักร (ดู/บันทึก — อนุมัติดู MFN.RH)
    energy: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee'],                // การจัดการพลังงาน (ดู)
    energyEdit: ['admin', 'manager', 'supervisor', 'engineer'],                                              // บันทึก/แก้ไขข้อมูลพลังงาน + กิจกรรม
    stock: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee'],                 // สต็อกอะไหล่ (ดู/เบิก — สิทธิ์อื่นดู MFN.STOCK.roles)
    sim: ['admin', 'engineer'],                                                                              // Simulation ไลน์ผลิต — เฉพาะ Admin + วิศวกร
    users: ['admin'],
    // เห็นใบแจ้งซ่อมทุกแผนก = ทุกบทบาทของฝ่ายซ่อมบำรุง (ผู้แจ้งซ่อมเห็นเฉพาะแผนกตัวเอง)
    allDepts: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee'],
    chooseDept: ['admin', 'manager', 'supervisor', 'clerk'],                                    // แจ้งซ่อมแทนแผนกอื่นได้
    qrPrint: ['admin', 'manager', 'supervisor'],                                               // ปริ๊น QR แจ้งซ่อมด่วน (#/qr)
    urgentAlert: ['admin', 'manager', 'supervisor', 'technician']                              // เสียง/แถบแจ้งเตือนเมื่อมีแจ้งซ่อมด่วน (QR)
  };
  // production: บทบาทในรายการ หรือผู้ใช้ที่ Admin เปิดสิทธิ์ "สามารถดูแผนผลิตได้" เป็นรายคน
  // sim (Simulation ไลน์ผลิต): เฉพาะ Admin และวิศวกร (ตรงกับ sim_viewer ในฐานข้อมูล)
  const can = (perm) => !!st.user && ((perms[perm] || []).includes(st.user.role) || (perm === 'production' && !!st.user.canViewProduction) || (perm === 'sim' && !!st.user.canViewSim));
  const visible = (reqs) => can('allDepts') ? reqs : reqs.filter((r) => r.department === st.user.departmentCode);

  function parseHash() {
    const raw = location.hash.slice(1) || '/dashboard';
    const [path, qs] = raw.split('?');
    return { parts: path.split('/').filter(Boolean), query: new URLSearchParams(qs || '') };
  }

  function toast(html, kind, onClick) {
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.innerHTML = html;
    el.onclick = () => { el.remove(); if (onClick) onClick(); };
    document.getElementById('toasts').appendChild(el);
    if (kind !== 'urgent') setTimeout(() => el.remove(), 6000);   // แจ้งซ่อมด่วน: ค้างไว้จนกว่าจะแตะ
  }

  // เปิด modal: inner คือ HTML ของกล่อง (มักเป็น <form class="card modal">)
  function modal(inner) {
    const root = document.getElementById('modalRoot');
    root.innerHTML = `<div class="modal-back">${inner}</div>`;
    const back = root.firstElementChild;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    function close() { root.innerHTML = ''; document.removeEventListener('keydown', onKey); }
    document.addEventListener('keydown', onKey);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    back.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    const first = back.querySelector('input:not([type=hidden]), select, textarea, button[type=submit]');
    if (first) first.focus();
    return { el: back, close };
  }
  const modalOpen = () => !!document.getElementById('modalRoot').innerHTML;

  // ---------- ธีม: โหมดกลางวัน / กลางคืน (จำค่าไว้ในเครื่อง) ----------
  const THEME_KEY = 'mfn.theme';
  const SUN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const MOON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  const currentTheme = () => document.documentElement.dataset.theme ||
    (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  function paintThemeButtons() {
    const dark = currentTheme() === 'dark';
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
      b.innerHTML = dark ? SUN : MOON;   // แสดงไอคอนของโหมดที่จะเปลี่ยนไป
      const label = dark ? 'เปลี่ยนเป็นโหมดกลางวัน' : 'เปลี่ยนเป็นโหมดกลางคืน';
      b.title = label; b.setAttribute('aria-label', label);
    });
  }
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* ignore */ }
    paintThemeButtons();
  }
  const themeButton = () => `<button type="button" class="icon-btn theme-btn" data-theme-toggle>${currentTheme() === 'dark' ? SUN : MOON}</button>`;
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('[data-theme-toggle]')) setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
  });
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintThemeButtons);

  // ไอคอนเส้น (stroke) ขนาด 24 — ใช้กับการ์ดตัวเลขและปุ่ม
  const ICONS = {
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    check: '<circle cx="12" cy="12" r="9.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
    power: '<path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><path d="M12 2v10"/>',
    box: '<path d="M21 8 12 3 3 8l9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8M12 13v8"/>'
  };
  const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  // ---------- รูปภาพแนบ ----------
  // ย่อรูปในเครื่องก่อนส่ง (ด้านยาวสุด 640 px, JPEG) — รูป 3 MB เหลือราว 60–120 KB
  // side = ด้านยาวสุด (px) — รูปโครงการใช้ 1280 เพื่อให้เห็นรายละเอียด (ยังไม่เกิน 1 MB ของ bucket)
  function shrinkImage(file, side) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, (side || 640) / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('ย่อรูปไม่สำเร็จ'))), 'image/jpeg', 0.75);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('เปิดไฟล์รูปไม่ได้')); };
      img.src = url;
    });
  }
  // แสดงรูปที่บันทึกแล้ว: วาดกรอบก่อน แล้วเติมลิงก์ชั่วคราวจาก Storage
  const thumbsHtml = (list) => (list || []).map((x, i) =>
    `<a class="thumb" data-att="${i}" target="_blank" rel="noopener"><img alt="${esc(x.name || 'รูปภาพ')}"${x.dataUrl ? ` src="${x.dataUrl}"` : ''}></a>`).join('');
  async function fillThumbs(root, list) {
    if (!root || !(list || []).some((x) => x.path)) return;
    try {
      const urls = await MFN.api.attachmentUrls(list);
      root.querySelectorAll('[data-att]').forEach((a) => {
        const u = urls[Number(a.dataset.att)];
        if (u) { a.querySelector('img').src = u; if (!u.startsWith('data:')) a.href = u; }
      });
    } catch (e) { /* แสดงหน้าได้ต่อแม้โหลดรูปไม่ได้ */ }
  }
  // ช่องแนบรูป: ย่อ → อัปโหลดทันที → แสดงตัวอย่าง (ลบได้) · busy() = ยังอัปโหลดไม่เสร็จ
  function photoPicker({ drop, input, thumbs, list, max = 4, side = 640 }) {
    const items = (list || []).slice();
    const local = new Map();                 // path → URL ตัวอย่างในเครื่อง (ไม่ต้องขอลิงก์จาก server)
    let pending = 0;
    const draw = () => {
      thumbs.innerHTML = items.map((x, i) => `<span class="thumb"><img alt="${esc(x.name || 'รูปภาพ')}" data-i="${i}"
          src="${esc(x.dataUrl || local.get(x.path) || '')}"><button type="button" class="thumb-x" data-rm="${i}" aria-label="ลบรูป">✕</button></span>`).join('') +
        (pending ? `<span class="thumb thumb-wait">กำลังอัปโหลด ${pending} รูป…</span>` : '');
      const missing = items.filter((x) => x.path && !local.has(x.path));
      if (missing.length) {
        MFN.api.attachmentUrls(items).then((urls) => thumbs.querySelectorAll('img[data-i]').forEach((img) => {
          if (!img.getAttribute('src')) img.src = urls[Number(img.dataset.i)] || '';
        })).catch(() => {});
      }
    };
    async function add(files) {
      const images = [...files].filter((f) => f.type.startsWith('image/'));
      const pick = images.slice(0, Math.max(0, max - items.length - pending));
      if (images.length > pick.length) toast(`แนบรูปได้สูงสุด ${max} รูป${pick.length ? ` — ใช้ ${pick.length} รูปแรก` : ''}`, 'err');
      for (const file of pick) {
        pending++; draw();
        try {
          const blob = await shrinkImage(file, side);
          const att = await MFN.api.uploadAttachment(blob, file.name);
          if (att.path) local.set(att.path, URL.createObjectURL(blob));
          items.push(att);
        } catch (e) { toast('อัปโหลดรูปไม่สำเร็จ: ' + esc(e.message), 'err'); }
        pending--; draw();
      }
    }
    drop.onclick = () => input.click();
    drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } };
    input.onchange = () => { add(input.files); input.value = ''; };
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('drag'); };
    drop.ondragleave = () => drop.classList.remove('drag');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('drag'); add(e.dataTransfer.files); };
    thumbs.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rm]'); if (!b) return;
      items.splice(Number(b.dataset.rm), 1); draw();
    });
    draw();
    return { list: () => items.slice(), busy: () => pending > 0 };
  }

  const loadingHtml = '<div class="empty">กำลังโหลด…</div>';
  // ตอนรีเฟรชอัตโนมัติ (soft) ให้คงหน้าเดิมไว้ ไม่กระพริบเป็น "กำลังโหลด"
  let soft = false;
  const showLoading = (view) => { if (!soft) view.innerHTML = loadingHtml; };
  async function softly(fn) { soft = true; try { await fn(); } finally { soft = false; } }
  const forbiddenHtml = '<div class="card empty">คุณไม่มีสิทธิ์เข้าถึงหน้านี้</div>';

  // กฎรหัสผ่าน (ตรวจซ้ำฝั่ง server เสมอ)
  function passwordProblem(pw) {
    if (pw.length < 8) return 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร';
    if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'รหัสผ่านต้องมีทั้งตัวอักษรภาษาอังกฤษและตัวเลข';
    return '';
  }

  return {
    esc, fmt, fmtDate, rel, statusBadge, prioBadge, roleBadge, syncTag, assetOf, assetOfReq, typeLabel, OTHER, OTHER_LABEL, techOf, deptName,
    can, visible, parseHash, toast, modal, modalOpen, loadingHtml, showLoading, softly, forbiddenHtml, passwordProblem,
    themeButton, paintThemeButtons, setTheme, currentTheme, icon, shrinkImage, thumbsHtml, fillThumbs, photoPicker,
    onResize: null // หน้าจอที่มีกราฟตั้งค่านี้เพื่อวาดใหม่เมื่อขนาดจอเปลี่ยน
  };
})();

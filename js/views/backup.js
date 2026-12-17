// Backup ไฟล์ระบบ (เฉพาะผู้ดูแลระบบ): รวมทุกอย่างเป็น ZIP ไฟล์เดียว ดาวน์โหลดลงเครื่อง Admin
//   data/<ตาราง>.json + data/iNEO-data.xlsx  ข้อมูลทุกตาราง (JSON ไว้กู้คืน · Excel ไว้เปิดอ่าน)
//   files/<bucket>/...                         รูปภาพ / เอกสารแนบจาก Storage
//   site/...                                   ไฟล์โปรแกรมหน้าเว็บที่ใช้อยู่ (ตาม backup-manifest.json ที่ tools/build-deploy.ps1 สร้าง)
//   schema/schema-live.sql                     โครงสร้างฐานข้อมูลปัจจุบัน (สร้างจากระบบจริง)
// ไม่มีรหัสผ่านผู้ใช้ (เข้ารหัสอยู่ที่ Supabase Auth) · มีข้อมูลลับ (Bot token Telegram / URL Teams) ตามที่ Admin เลือก
(function () {
  const api = MFN.api;
  const { esc, toast, fmt } = MFN.ui;
  const JSZIP = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
  const REMIND_DAYS = 7;
  const mb = (b) => (b / 1048576).toFixed(b >= 10485760 ? 0 : 1) + ' MB';
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  const daysAgo = (iso) => Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  const isAdmin = () => MFN.state.user && MFN.state.user.role === 'admin';

  // ทำงานพร้อมกันทีละ n รายการ
  async function pool(items, n, fn) {
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
  }

  // ---------- การ์ดในหน้า "ผู้ใช้งาน" ----------
  async function card(box) {
    if (!isAdmin() || !api.backupExport) { box.remove(); return; }
    let st = { log: [] };
    try { st = await api.backupStatus(); } catch (e) { /* แสดงการ์ดได้แม้โหลดประวัติไม่ได้ */ }
    const last = st.log[0];
    const late = !last || daysAgo(last.at) >= REMIND_DAYS;
    box.innerHTML = `<div class="card-head wrap"><h2>💾 Backup ข้อมูลระบบ</h2>
        <span class="badge ${late ? 'tone-orange' : 'tone-green'}">${last ? `Backup ล่าสุด ${daysAgo(last.at) === 0 ? 'วันนี้' : daysAgo(last.at) + ' วันที่แล้ว'}` : 'ยังไม่เคย Backup'}</span></div>
      <div class="card-pad">
        ${late ? `<div class="bk-warn">⚠ ${last ? `ไม่ได้ Backup มา ${daysAgo(last.at)} วันแล้ว` : 'ยังไม่เคย Backup'} — ควร Backup อย่างน้อยสัปดาห์ละครั้ง</div>` : ''}
        <p class="row-sub" style="margin:0 0 10px">ได้ไฟล์ <b>ZIP</b> ไฟล์เดียว ลงเครื่องนี้: ข้อมูลทุกตาราง (JSON + Excel) · รูปภาพ/เอกสารแนบ · ไฟล์โปรแกรมหน้าเว็บ · โครงสร้างฐานข้อมูล
          — <b>ในไฟล์มีข้อมูลลับ</b> (Bot token Telegram, URL Teams, ข้อมูลพนักงาน) เก็บไว้ในที่ปลอดภัย อย่าส่งต่อทางแชท</p>
        <button type="button" class="btn primary bk-go" id="bkGo">💾 Backup ไฟล์ระบบ</button>
        <div class="bk-prog" id="bkProg" hidden><div class="bk-step" id="bkStep"></div><div class="bk-bar"><i id="bkBar"></i></div><div class="row-sub" id="bkSub"></div></div>
        ${st.log.length ? `<h3 class="prj-h3">ประวัติการ Backup</h3><ul class="bk-log">${st.log.map((l) => `<li><span>${fmt(l.at)}</span><span>${esc(l.by_name || '-')}</span>
          <span class="row-sub">${l.tables || 0} ตาราง · ${Number(l.rows_count || 0).toLocaleString('th-TH')} แถว · ${l.files || 0} ไฟล์ · ${mb(Number(l.bytes || 0))}${l.note ? ' · ⚠ ' + esc(l.note) : ''}</span></li>`).join('')}</ul>` : ''}
        <details class="nt-help"><summary><b>ในไฟล์ Backup มีอะไร / กู้คืนอย่างไร</b></summary>
          <ul><li><b>data/</b> — ข้อมูลแต่ละตารางเป็นไฟล์ .json (ใช้กู้คืน) และ <b>iNEO-data.xlsx</b> 1 ชีตต่อ 1 ตาราง (เปิดอ่านด้วย Excel)</li>
            <li><b>files/</b> — รูปก่อน/หลังซ่อม รูป PM รูปประวัติซ่อม เอกสาร PDF โครงการ (แยกโฟลเดอร์ตามที่เก็บ)</li>
            <li><b>site/</b> — ไฟล์โปรแกรมหน้าเว็บที่ใช้อยู่ (ลากโฟลเดอร์นี้ขึ้น Netlify ได้เหมือนโฟลเดอร์ deploy)</li>
            <li><b>schema/schema-live.sql</b> — โครงสร้างฐานข้อมูล ฟังก์ชัน สิทธิ์ งานตั้งเวลา ณ วันที่ Backup</li>
            <li>รหัสผ่านผู้ใช้<b>ไม่อยู่</b>ในไฟล์ (เข้ารหัสไว้ที่ Supabase) — ถ้าย้ายเซิร์ฟเวอร์ใหม่ ผู้ใช้ต้องตั้งรหัสผ่านใหม่</li>
            <li>การกู้คืนข้อมูลกลับเข้าระบบควรทำโดยผู้ดูแลที่เข้าใจระบบ (ตรวจไฟล์ก่อน เพื่อไม่ให้ข้อมูลปัจจุบันถูกเขียนทับ)</li></ul></details>
      </div>`;
    document.getElementById('bkGo').onclick = () => run(box);
  }

  // ---------- ทำ Backup ----------
  async function run(box) {
    const btn = document.getElementById('bkGo'), prog = document.getElementById('bkProg');
    const $s = (t) => { document.getElementById('bkStep').textContent = t; };
    const $p = (p, sub) => { document.getElementById('bkBar').style.width = Math.max(0, Math.min(100, p)) + '%'; if (sub != null) document.getElementById('bkSub').textContent = sub; };
    btn.disabled = true; prog.hidden = false;
    const warn = [];
    const leave = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', leave);
    try {
      $s('1/6 เตรียมเครื่องมือสร้างไฟล์ ZIP…'); $p(2, '');
      await MFN.STOCK.loadScript(JSZIP);
      const XLSX = await MFN.STOCK.libs.xlsx();
      const zip = new window.JSZip();
      const now = new Date();

      $s('2/6 ดึงข้อมูลทุกตารางจากฐานข้อมูล…'); $p(6);
      const exp = await api.backupExport();
      const names = Object.keys(exp.tables).sort();
      let rows = 0;
      names.forEach((n) => { rows += exp.tables[n].length; zip.file(`data/${n}.json`, JSON.stringify(exp.tables[n], null, 1)); });
      zip.file('data/_meta.json', JSON.stringify(exp.meta, null, 2));
      zip.file('data/_buckets.json', JSON.stringify(exp.buckets || [], null, 2));
      $p(14, `${names.length} ตาราง · ${rows.toLocaleString('th-TH')} แถว`);

      $s('3/6 สร้างไฟล์ Excel (1 ชีตต่อ 1 ตาราง)…');
      const wb = XLSX.utils.book_new(), used = new Set();
      names.forEach((n) => {
        const list = exp.tables[n].map((r) => { const o = {}; Object.keys(r || {}).forEach((k) => { const v = r[k]; o[k] = v != null && typeof v === 'object' ? JSON.stringify(v).slice(0, 32000) : typeof v === 'string' ? v.slice(0, 32000) : v; }); return o; });
        let sn = n.slice(0, 31); for (let i = 2; used.has(sn); i++) sn = n.slice(0, 28) + '~' + i; used.add(sn);
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(list.length ? list : [{ '(ว่าง)': '' }]), sn);
      });
      zip.file('data/iNEO-data.xlsx', XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true }), { binary: true });
      zip.file('schema/schema-live.sql', await api.backupSchema());
      $p(20);

      $s('4/6 ดาวน์โหลดรูปภาพ / เอกสารแนบ…');
      const files = exp.files || [];
      let fdone = 0, fbytes = 0, ffail = 0;
      await pool(files, 4, async (f) => {
        try { const b = await api.backupFile(f.bucket, f.name); fbytes += b.size; zip.file(`files/${f.bucket}/${f.name}`, b, { binary: true, compression: 'STORE' }); }
        catch (e) { ffail++; }
        fdone++; $p(20 + (fdone / Math.max(1, files.length)) * 40, `ไฟล์ ${fdone} / ${files.length}${ffail ? ` (ไม่สำเร็จ ${ffail})` : ''}`);
      });
      if (ffail) warn.push(`ไฟล์แนบดาวน์โหลดไม่สำเร็จ ${ffail} ไฟล์`);

      $s('5/6 รวบรวมไฟล์โปรแกรมหน้าเว็บ…'); $p(60, '');
      let site = [];
      try { const r = await fetch('backup-manifest.json', { cache: 'no-store' }); if (r.ok) site = (await r.json()).files || []; } catch (e) { site = []; }
      if (!site.length) warn.push('ไม่พบรายการไฟล์โปรแกรม (backup-manifest.json) — ข้ามส่วน site/');
      let sdone = 0, sfail = 0, sbytes = 0;
      await pool(site, 6, async (path) => {
        try {
          const r = await fetch(encodeURI(path), { cache: 'no-store' }); if (!r.ok) throw new Error(r.status);
          const b = await r.blob(); sbytes += b.size;
          zip.file('site/' + path, b, { binary: true, compression: /\.(jpe?g|png|webp|gif|ico)$/i.test(path) ? 'STORE' : 'DEFLATE' });
        } catch (e) { sfail++; }
        sdone++; $p(60 + (sdone / Math.max(1, site.length)) * 20, `ไฟล์โปรแกรม ${sdone} / ${site.length}${sfail ? ` (ไม่สำเร็จ ${sfail})` : ''}`);
      });
      if (sfail) warn.push(`ไฟล์โปรแกรมดาวน์โหลดไม่สำเร็จ ${sfail} ไฟล์`);

      zip.file('README.txt', [
        'iNEO — ไฟล์ Backup ระบบ', `วันที่ Backup: ${now.toLocaleString('th-TH')}`, `โดย: ${exp.meta.by || '-'}`, '',
        `data/    ข้อมูล ${names.length} ตาราง ${rows.toLocaleString('th-TH')} แถว (.json ไว้กู้คืน · iNEO-data.xlsx ไว้เปิดอ่าน)`,
        `files/   รูปภาพ/เอกสารแนบ ${files.length - ffail} ไฟล์`,
        `site/    ไฟล์โปรแกรมหน้าเว็บ ${site.length - sfail} ไฟล์ (อัปโหลดขึ้น Netlify ได้ทั้งโฟลเดอร์)`,
        'schema/  schema-live.sql โครงสร้างฐานข้อมูล ฟังก์ชัน สิทธิ์ ณ วันที่ Backup', '',
        '⚠ ไฟล์นี้มีข้อมูลลับ (Bot token Telegram, URL Teams, ข้อมูลพนักงาน) — เก็บในที่ปลอดภัย ห้ามส่งต่อทางแชท',
        'รหัสผ่านผู้ใช้ไม่อยู่ในไฟล์ (เข้ารหัสอยู่ที่ Supabase Auth)',
        warn.length ? '\nหมายเหตุ: ' + warn.join(' · ') : ''].join('\r\n'));

      $s('6/6 บีบอัดเป็นไฟล์ ZIP…'); $p(80, '');
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
        (m) => $p(80 + m.percent * 0.18, `บีบอัด ${Math.round(m.percent)}%`));
      const name = `iNEO-backup-${stamp(now)}.zip`;
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      $p(100, `${name} · ${mb(blob.size)}`);
      $s('✓ Backup เสร็จ — ไฟล์ถูกบันทึกในโฟลเดอร์ดาวน์โหลดของเครื่องนี้');
      try { await api.backupDone({ tables: names.length, rows, files: files.length - ffail, bytes: blob.size, note: warn.join(' · ') }); } catch (e) { /* ไฟล์ได้แล้ว */ }
      try { sessionStorage.removeItem('mfn.bkWarned'); } catch (e) { /* ไม่บังคับ */ }
      toast(`Backup เสร็จ — ${name} (${mb(blob.size)})${warn.length ? ' · มีหมายเหตุ ดูในประวัติ' : ''}`);
      setTimeout(() => card(box), 1500);
    } catch (e) {
      $s('❌ Backup ไม่สำเร็จ'); document.getElementById('bkSub').textContent = e.message;
      toast('Backup ไม่สำเร็จ: ' + esc(e.message), 'err');
      btn.disabled = false;
    } finally {
      window.removeEventListener('beforeunload', leave);
    }
  }

  // ---------- เตือน Admin เมื่อไม่ได้ Backup เกิน 7 วัน (ครั้งเดียวต่อการเปิดเว็บ) ----------
  async function check() {
    if (!isAdmin() || !api.backupStatus) return;
    try { if (sessionStorage.getItem('mfn.bkWarned')) return; } catch (e) { /* ไม่บังคับ */ }
    try {
      const st = await api.backupStatus(), last = st.log[0];
      if (last && daysAgo(last.at) < REMIND_DAYS) return;
      try { sessionStorage.setItem('mfn.bkWarned', '1'); } catch (e) { /* ไม่บังคับ */ }
      toast(last ? `💾 ไม่ได้ Backup ข้อมูลระบบมา <b>${daysAgo(last.at)} วัน</b> — กดเพื่อ Backup` : '💾 ยังไม่เคย Backup ข้อมูลระบบ — กดเพื่อ Backup', 'd365', () => { location.hash = '#/users'; });
    } catch (e) { /* ไม่ขัดการใช้งานหลัก */ }
  }

  MFN.backup = { card, check };
})();

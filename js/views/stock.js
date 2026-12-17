// หน้าระบบ Stock อะไหล่คงคลัง: รายการ, ต้องสั่งซื้อ, ประวัติเบิก/รับ (รับทราบ), ตรวจนับ/Min, พิมพ์ QR, หน้าอะไหล่ และสแกน QR เบิก
(function () {
  const SK = MFN.STOCK;
  const st = MFN.state;
  const api = MFN.api;
  const { esc, fmt, toast, modal } = MFN.ui;
  const role = () => st.user.role;
  const can = (what) => SK.can(what, role());
  const TABS = [['list', 'รายการอะไหล่'], ['reorder', 'ต้องสั่งซื้อ'], ['moves', 'ประวัติเบิก/รับ'], ['count', 'ตรวจนับ / Min'], ['qr', 'พิมพ์ QR']];
  const badge = (s) => `<span class="badge tone-${SK.status[s].tone}">${esc(SK.status[s].th)}</span>`;
  const D365 = 'D365';   // ประเภทพิเศษในตัวกรอง: อะไหล่ item D365 (รายการอ้างอิงจาก Excel — แยกจากอะไหล่ในระบบ)
  const catOpts = (cur, all, d365) => (all ? `<option value="">ทุกประเภท</option>` : '') + Object.entries(SK.categories).map(([k, c]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(c.short)}</option>`).join('')
    + (d365 ? `<option value="${D365}" ${cur === D365 ? 'selected' : ''}>อะไหล่ item D365</option>` : '');
  const PAGE = 60;
  const imgCache = {};

  // ---------- รูป ----------
  function imgTag(it, cls) {
    const p = it.imagePath;
    if (!p) return `<div class="sk-img ${cls || ''} none" aria-hidden="true">${MFN.ui.icon ? MFN.ui.icon('box') : '📦'}</div>`;
    if (SK.isStaticImg(p)) return `<img class="sk-img ${cls || ''}" src="${esc(p)}" alt="" loading="lazy">`;
    return `<img class="sk-img ${cls || ''}" data-store="${esc(p)}" alt="" loading="lazy">`;
  }
  // รูปที่อัปโหลดเก็บใน Storage → ขอลิงก์ชั่วคราว
  async function fillStoreImgs(root) {
    const els = [...root.querySelectorAll('img[data-store]')];
    if (!els.length || !api.attachmentUrls) return;
    const need = [...new Set(els.map((e) => e.dataset.store).filter((p) => !imgCache[p]))];
    if (need.length) {
      try { const urls = await api.attachmentUrls(need.map((path) => ({ path }))); need.forEach((p, i) => { imgCache[p] = (urls[i] && (urls[i].url || urls[i])) || ''; }); } catch (e) { /* แสดงต่อได้แม้ไม่มีรูป */ }
    }
    els.forEach((e) => { if (imgCache[e.dataset.store]) e.src = imgCache[e.dataset.store]; });
  }

  MFN.views.stock = async function (view, parts, query) {
    if (parts[1] === 'i' && parts[2]) return itemPage(view, decodeURIComponent(parts[2]), query);
    const tab = TABS.some((t) => t[0] === query.get('tab')) ? query.get('tab') : 'list';
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const items = await api.listStockItems();
    if (!live()) return;
    const act = items.filter((i) => i.active !== false);
    const c = {
      total: act.length, need: act.filter(SK.needOrder).length, ordered: act.filter((i) => i.orderStatus === 'ORDERED').length,
      out: act.filter((i) => i.counted && i.qty <= 0).length, uncounted: act.filter((i) => !i.counted).length
    };
    const pending = can('ack') ? await api.stockPendingCount() : 0;
    if (!live()) return;
    view.innerHTML = `
      <div class="page-head"><div><h1>สต็อกอะไหล่คงคลัง</h1><p class="muted">${c.total} รายการ · 5 ประเภท · สแกน QR ที่กล่อง/ชั้นวางเพื่อเบิก</p></div>
        <div class="actions">${can('manage') ? '<button type="button" class="btn" id="skNew">+ เพิ่มอะไหล่</button>' : ''}
          <button type="button" class="btn primary sk-scan-btn" id="skScan">📷 สแกน QR เบิกอะไหล่</button></div></div>
      ${can('alert') && c.need ? `<a class="card ot-alert sk-alert" href="#/stock?tab=reorder"><b>${c.need}</b> รายการต่ำกว่า Minimum — ต้องสั่งซื้อ →</a>` : ''}
      ${pending ? `<a class="card ot-alert" href="#/stock?tab=moves&f=pending"><b>${pending}</b> รายการเบิก รอหัวหน้างานรับทราบ →</a>` : ''}
      <div class="kpis kpis-5">
        <a class="card kpi" href="#/stock?tab=list"><div class="label">อะไหล่ทั้งหมด</div><div class="value">${c.total}</div><div class="kpi-sub">รายการ</div></a>
        <a class="card kpi" href="#/stock?tab=reorder"><div class="label">ต่ำกว่า Min (ต้องสั่ง)</div><div class="value ${c.need ? 'alert' : ''}">${c.need}</div><div class="kpi-sub">ยังไม่ได้สั่งซื้อ</div></a>
        <a class="card kpi" href="#/stock?tab=reorder&f=ordered"><div class="label">สั่งซื้อแล้ว รอรับ</div><div class="value">${c.ordered}</div><div class="kpi-sub">รายการ</div></a>
        <a class="card kpi" href="#/stock?tab=list&f=OUT"><div class="label">ของหมด</div><div class="value ${c.out ? 'alert' : ''}">${c.out}</div><div class="kpi-sub">คงเหลือ 0</div></a>
        <a class="card kpi" href="#/stock?tab=count"><div class="label">ยังไม่ตรวจนับ</div><div class="value">${c.uncounted}</div><div class="kpi-sub">ยังไม่แจ้งเตือน Min</div></a>
      </div>
      <div class="pm-tabs seg" role="tablist" aria-label="มุมมองสต็อก">${TABS.filter(([k]) => k !== 'count' || can('manage')).map(([k, t]) =>
        `<button type="button" role="tab" data-tab="${k}" aria-pressed="${k === tab}" aria-selected="${k === tab}">${t}${k === 'reorder' && c.need ? ` <span class="nav-badge">${c.need}</span>` : ''}</button>`).join('')}</div>
      <div id="skBox"></div>`;
    view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { location.hash = '#/stock?tab=' + b.dataset.tab; }));
    document.getElementById('skScan').onclick = () => scanModal();
    const nb = document.getElementById('skNew'); if (nb) nb.onclick = () => editModal(null, view);
    const box = document.getElementById('skBox');
    ({ list: tabList, reorder: tabReorder, moves: tabMoves, count: tabCount, qr: tabQr })[tab](box, items, query, view);
  };

  // ---------- ค้นหาร่วม ----------
  const hay = (it) => [it.code, it.name, it.model, it.brand, it.location, it.d365Item, SK.categories[it.category].short].join(' ').toLowerCase();
  const filterBar = (F, extra, d365) => `<div class="filters">
      <input type="search" data-f="q" placeholder="ค้นหา รหัส / ชื่อ / รุ่น / ยี่ห้อ / ตำแหน่ง" value="${esc(F.q || '')}" style="flex:1;min-width:200px">
      <select data-f="cat" aria-label="ประเภท">${catOpts(F.cat, true, d365)}</select>${extra || ''}</div>`;
  function bindFilters(box, F, draw) {
    box.querySelectorAll('.filters [data-f]').forEach((el) => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', () => {
      // "อะไหล่ item D365" แสดงในแท็บรายการอะไหล่ → เลือกจากแท็บอื่นให้ไปแท็บนั้น
      if (el.dataset.f === 'cat' && el.value === D365 && F !== listF) { listF.cat = D365; listF.q = F.q || ''; listF.page = 1; location.hash = '#/stock?tab=list'; return; }
      F[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; F.page = 1; draw();
    }));
  }
  const more = (shown, total) => (total > shown ? `<div class="sk-more"><button type="button" class="btn" data-more>แสดงเพิ่ม (${shown} จาก ${total})</button></div>` : '');
  const itemCell = (it) => `<div class="sk-item">${imgTag(it, 'sm')}<div><div class="row-title">${esc(it.name)}</div>
    <div class="row-sub"><span class="mono">${esc(it.code)}</span>${it.model ? ' · ' + esc(it.model) : ''}${it.brand ? ' · ' + esc(it.brand) : ''}</div></div></div>`;
  const qtyCell = (it) => (it.counted ? `<b class="${SK.isLow(it) ? 'bad' : ''}">${SK.fmtQ(it.qty)}</b> <span class="row-sub">${esc(it.unit)}</span><div class="row-sub">Min ${SK.fmtQ(it.minQty)}</div>` : '<span class="muted">—</span>');

  // ---------- แท็บ: รายการอะไหล่ ----------
  const listF = { q: '', cat: '', f: '', page: 1 };
  function tabList(box, items, query) {
    const F = listF; F.f = query.get('f') || '';
    box.innerHTML = `<div class="card">${filterBar(F, `<select data-f="f" aria-label="สถานะ"><option value="">ทุกสถานะ</option>${Object.entries(SK.status).map(([k, s]) => `<option value="${k}" ${k === F.f ? 'selected' : ''}>${esc(s.th)}</option>`).join('')}</select>
        <button type="button" class="btn" id="skXls">⬇ Export Excel</button>`, true)}
      <div id="skList"></div></div>`;
    let rows = [];
    const draw = () => {
      const isD = F.cat === D365;
      box.querySelector('[data-f="f"]').hidden = isD; document.getElementById('skXls').hidden = isD;
      if (isD) { d365Panel(document.getElementById('skList'), F); return; }
      const q = F.q.trim().toLowerCase();
      rows = items.filter((it) => (!F.cat || it.category === F.cat) && (!F.f || SK.stateOf(it) === F.f) && (!q || hay(it).includes(q)));
      const show = rows.slice(0, F.page * PAGE);
      document.getElementById('skList').innerHTML = rows.length ? `<div style="overflow-x:auto"><table class="sk-table">
        <thead><tr><th>อะไหล่</th><th class="hide-sm">ประเภท / ตำแหน่ง</th><th class="n">คงเหลือ</th><th>สถานะ</th></tr></thead>
        <tbody>${show.map((it) => `<tr data-code="${esc(it.code)}"><td>${itemCell(it)}</td>
          <td class="hide-sm"><div>${esc(SK.categories[it.category].short)}</div><div class="row-sub">${esc(it.location || '—')}</div></td>
          <td class="n">${qtyCell(it)}</td><td>${badge(SK.stateOf(it))}${it.active === false ? ' <span class="badge plain tone-gray">ปิดใช้งาน</span>' : ''}</td></tr>`).join('')}</tbody></table></div>
        ${more(show.length, rows.length)}` : '<div class="empty">ไม่พบอะไหล่ตามเงื่อนไข</div>';
      fillStoreImgs(box);
    };
    box.addEventListener('click', (e) => {
      if (F.cat === D365) return;   // ตาราง D365 จัดการคลิกเอง
      if (e.target.closest('[data-more]')) { F.page++; draw(); return; }
      const tr = e.target.closest('tr[data-code]'); if (tr) location.hash = '#/stock/i/' + encodeURIComponent(tr.dataset.code);
    });
    bindFilters(box, F, draw);
    document.getElementById('skXls').onclick = () => exportItems(rows, 'รายการอะไหล่');
    draw();
  }

  // ---------- อะไหล่ item D365 (รายการอ้างอิงจาก Excel "Inventory aging" ของ D365) ----------
  // แสดง Item number · Product name · Inventory unit · On-hand quantity (รวมทุกคลัง) · Export · ลาก Excel เพื่ออัปเดต
  let D365_LIST = null;
  async function loadD365(force) { if (!D365_LIST || force) D365_LIST = await api.listD365Items(); return D365_LIST; }
  const fmtN = (v) => Number(v || 0).toLocaleString('th-TH', { maximumFractionDigits: 3 });
  const locTxt = (l) => Object.entries(l || {}).map(([k, v]) => `${k} ${fmtN(v)}`).join(' · ');
  async function d365Panel(el, F) {
    el.innerHTML = MFN.ui.loadingHtml;
    let list;
    try { list = await loadD365(); } catch (ex) { el.innerHTML = `<div class="empty">โหลดรายการ D365 ไม่สำเร็จ: ${esc(ex.message)}</div>`; return; }
    if (F.cat !== D365) return;
    const q = (F.q || '').trim().toLowerCase();
    const rows = list.filter((r) => !q || [r.itemNumber, r.productName, r.unit, Object.keys(r.locations || {}).join(' ')].join(' ').toLowerCase().includes(q));
    const last = list.reduce((a, r) => (!a || r.importedAt > a.importedAt ? r : a), null);
    const edit = can('manage');
    const show = rows.slice(0, F.page * PAGE);
    el.innerHTML = `<div class="sk-d365">
      <div class="sk-d365-head">
        <div><b>อะไหล่ item D365</b> <span class="muted">· ${list.length} รายการ${q ? ` (ตรงกับค้นหา ${rows.length})` : ''} · รายการอ้างอิงจาก D365 (แยกจากอะไหล่ในระบบ)</span>
          <div class="row-sub">${last ? `อัปเดตล่าสุด ${esc(MFN.ui.fmt(last.importedAt))}${last.sourceFile ? ` จากไฟล์ ${esc(last.sourceFile)}` : ''}${last.importedBy ? ` โดย ${esc(last.importedBy)}` : ''}` : 'ยังไม่มีข้อมูล — ลากไฟล์ Excel "Inventory aging" จาก D365 มาวางเพื่อนำเข้า'}</div></div>
        <div class="sk-d365-tools"><button type="button" class="btn" id="dxXls" ${rows.length ? '' : 'disabled'}>⬇ Export Excel${q ? ` (${rows.length})` : ' (ทั้งหมด)'}</button></div></div>
      ${edit ? `<div class="dropzone sk-d365-drop" id="dxDrop" tabindex="0" role="button">📥 ลากไฟล์ Excel "Inventory aging" มาวางที่นี่ หรือแตะเพื่อเลือกไฟล์ — เพื่ออัปเดตรายการ Item number
        <small>จำนวนคงเหลือจะถูกแทนด้วยค่าใน D365 · Item ที่ไม่มีในไฟล์ใหม่จะเป็น 0 (รายการยังอยู่) · ตรวจผลก่อนบันทึกได้</small></div>
        <input type="file" id="dxFile" accept=".xlsx,.xls" hidden>` : ''}
      ${rows.length ? `<div style="overflow-x:auto"><table class="sk-table sk-d365-t">
        <thead><tr><th>Item number</th><th>Product name</th><th>Inventory unit</th><th class="n">On-hand quantity</th></tr></thead>
        <tbody>${show.map((r) => `<tr class="${r.inFile ? '' : 'muted'}"><td class="mono"><b>${esc(r.itemNumber)}</b></td>
          <td>${esc(r.productName || '—')}${r.inFile ? '' : ' <span class="badge plain tone-gray">ไม่มีในไฟล์ล่าสุด</span>'}</td>
          <td>${esc(r.unit || '—')}</td>
          <td class="n"><b class="${r.onhand > 0 ? '' : 'bad'}">${fmtN(r.onhand)}</b>${Object.keys(r.locations || {}).length > 1 ? `<div class="row-sub">${esc(locTxt(r.locations))}</div>` : Object.keys(r.locations || {}).length ? `<div class="row-sub">${esc(Object.keys(r.locations)[0])}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>
        ${more(show.length, rows.length)}` : `<div class="empty">${list.length ? 'ไม่พบรายการตามคำค้นหา' : 'ยังไม่มีรายการ D365'}</div>`}</div>`;
    el.querySelector('[data-more]') && (el.querySelector('[data-more]').onclick = () => { F.page++; d365Panel(el, F); });
    document.getElementById('dxXls').onclick = () => exportD365(rows);
    if (!edit) return;
    const drop = document.getElementById('dxDrop'), inp = document.getElementById('dxFile');
    const pick = (f) => { if (f) importD365(f, list, () => { D365_LIST = null; d365Panel(el, F); }); };
    drop.onclick = () => inp.click();
    drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } };
    inp.onchange = () => { pick(inp.files[0]); inp.value = ''; };
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]); });
  }
  function exportD365(rows) {
    const d = new Date();
    const tag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    SK.exportXlsx(`D365-items-${tag}.xlsx`, [{ name: 'อะไหล่ item D365', widths: [14, 48, 12, 14, 22, 14, 20], rows: rows.map((r) => ({
      'Item number': r.itemNumber, 'Product name': r.productName, 'Inventory unit': r.unit, 'On-hand quantity': r.onhand,
      'คลัง (Location)': locTxt(r.locations), 'อยู่ในไฟล์ล่าสุด': r.inFile ? 'ใช่' : 'ไม่มี (จำนวน 0)', 'อัปเดตล่าสุด': r.updatedAt ? MFN.ui.fmt(r.updatedAt) : '' })) }])
      .catch((e) => toast('Export ไม่สำเร็จ: ' + esc(e.message), 'err'));
  }
  // อ่าน Excel: หาแถวหัวตารางที่มี "Item number" แล้วรวมจำนวนทุกคลังต่อ Item (ข้ามแถว Totals / สรุป)
  async function readD365File(file) {
    const XLSX = await SK.libs.xlsx();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    for (const sn of wb.SheetNames) {
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '', raw: true });
      const hi = aoa.findIndex((row) => row.some((c) => /^item\s*number$/i.test(String(c).trim())));
      if (hi < 0) continue;
      const H = aoa[hi].map((c) => String(c).trim().toLowerCase());
      const col = (re) => H.findIndex((h) => re.test(h));
      const ci = { item: col(/^item\s*number$/), name: col(/^product\s*name$/), unit: col(/^inventory\s*unit$/), loc: col(/^location$/), qty: col(/^on-?hand\s*quantity$/), grp: col(/^item\s*group$/) };
      if (ci.qty < 0) throw new Error('ไม่พบคอลัมน์ "On-hand quantity" ในไฟล์');
      const m = new Map();
      aoa.slice(hi + 1).forEach((row) => {
        const item = String(row[ci.item] == null ? '' : row[ci.item]).trim().toUpperCase();
        if (!item || /totals?$/i.test(item)) return;
        const qty = Number(String(row[ci.qty]).replace(/,/g, '')) || 0, loc = ci.loc >= 0 ? String(row[ci.loc] || '').trim() : '';
        if (!m.has(item)) m.set(item, { item, name: '', unit: '', qty: 0, locations: {}, group: '' });
        const g = m.get(item);
        g.qty = Math.round((g.qty + qty) * 1000) / 1000;
        if (loc) g.locations[loc] = Math.round(((g.locations[loc] || 0) + qty) * 1000) / 1000;
        if (!g.name && ci.name >= 0) g.name = String(row[ci.name] || '').trim();
        if (!g.unit && ci.unit >= 0) g.unit = String(row[ci.unit] || '').trim();
        if (!g.group && ci.grp >= 0) g.group = String(row[ci.grp] || '').trim();
      });
      return { sheet: sn, rows: [...m.values()] };
    }
    throw new Error('ไม่พบคอลัมน์ "Item number" ในไฟล์ — ต้องเป็นรายงาน Inventory aging จาก D365');
  }
  async function importD365(file, cur, onDone) {
    let r;
    try { r = await readD365File(file); } catch (ex) { return toast('อ่านไฟล์ไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    if (!r.rows.length) return toast('ไม่พบรายการในไฟล์', 'err');
    const by = new Map(cur.map((x) => [x.itemNumber, x])), inNew = new Set(r.rows.map((x) => x.item));
    const added = r.rows.filter((x) => !by.has(x.item));
    const changed = r.rows.filter((x) => { const o = by.get(x.item); return o && (o.onhand !== x.qty || o.productName !== x.name || o.unit !== x.unit || !o.inFile); });
    const zeroed = cur.filter((x) => x.inFile && !inNew.has(x.itemNumber));
    const line = (a, b, c, d) => `<tr><td class="mono">${a}</td><td>${b}</td><td class="n">${c}</td><td class="n">${d}</td></tr>`;
    const m = modal(`<div class="card modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="dxT"><div class="card-pad">
      <h2 id="dxT" style="margin:0">ตรวจผลก่อนอัปเดตรายการ D365</h2>
      <p class="row-sub" style="margin:4px 0 10px">ไฟล์ <b>${esc(file.name)}</b> (แผ่นงาน ${esc(r.sheet)}) · ${r.rows.length} Item (รวมทุกคลังแล้ว)</p>
      <div class="sk-d365-sum"><span class="badge tone-blue">ใหม่ ${added.length}</span><span class="badge tone-amber">เปลี่ยน ${changed.length}</span>
        <span class="badge tone-gray">ไม่มีในไฟล์ → 0 : ${zeroed.length}</span><span class="badge plain tone-green">เท่าเดิม ${r.rows.length - added.length - changed.length}</span></div>
      ${added.length + changed.length + zeroed.length ? `<div style="overflow:auto;max-height:50vh;margin-top:10px"><table class="sk-table"><thead><tr><th>Item number</th><th>Product name</th><th class="n">เดิม</th><th class="n">ใหม่</th></tr></thead><tbody>
        ${added.slice(0, 300).map((x) => line(esc(x.item), esc(x.name) + ' <span class="badge plain tone-blue">ใหม่</span>', '—', fmtN(x.qty) + ' ' + esc(x.unit))).join('')}
        ${changed.slice(0, 300).map((x) => { const o = by.get(x.item); return line(esc(x.item), esc(x.name), fmtN(o.onhand) + ' ' + esc(o.unit), `<b>${fmtN(x.qty)}</b> ${esc(x.unit)}`); }).join('')}
        ${zeroed.slice(0, 300).map((x) => line(esc(x.itemNumber), esc(x.productName) + ' <span class="badge plain tone-gray">ไม่มีในไฟล์</span>', fmtN(x.onhand), '<b class="bad">0</b>')).join('')}
      </tbody></table></div>` : '<p class="muted" style="margin-top:10px">ข้อมูลตรงกับในระบบทั้งหมด</p>'}</div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="button" class="btn primary" id="dxGo">บันทึกการอัปเดต</button></div></div>`);
    document.getElementById('dxGo').onclick = async (e) => {
      e.target.disabled = true;
      try {
        const res = await api.importD365Items(r.rows, file.name);
        m.close();
        toast(`อัปเดตรายการ D365 แล้ว: ใหม่ ${res.added} · เปลี่ยน ${res.updated} · เป็น 0 ${res.zeroed} · เท่าเดิม ${res.unchanged}`);
        onDone();
      } catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); e.target.disabled = false; }
    };
  }

  // ---------- แท็บ: ต้องสั่งซื้อ (รองรับหลายร้อยรายการ: กรอง เลือกทั้งหมด ทำทีละหลายรายการ) ----------
  const roF = { q: '', cat: '', f: 'need', page: 1 };
  function tabReorder(box, items, query, view) {
    const F = roF; F.f = query.get('f') || 'need';
    const sel = new Set(); const qty = {};
    const low = items.filter((it) => SK.isLow(it) || it.orderStatus === 'ORDERED');
    box.innerHTML = `<div class="card">${filterBar(F, `<select data-f="f" aria-label="สถานะสั่งซื้อ">
        <option value="need" ${F.f === 'need' ? 'selected' : ''}>ต้องสั่งซื้อ (ยังไม่สั่ง)</option>
        <option value="ordered" ${F.f === 'ordered' ? 'selected' : ''}>สั่งซื้อแล้ว รอรับ</option>
        <option value="all" ${F.f === 'all' ? 'selected' : ''}>ทั้งหมด</option></select>`, true)}
      <div class="sk-bulk" id="skBulk"></div>
      <div id="skRo"></div></div>`;
    let rows = [];
    const bulk = () => {
      const n = sel.size;
      document.getElementById('skBulk').innerHTML = `<label class="check"><input type="checkbox" id="skAll" ${n && n === rows.length ? 'checked' : ''}> เลือกทั้งหมดที่แสดง (${rows.length})</label>
        <span class="muted">เลือก ${n} รายการ</span>
        ${can('manage') ? `<button type="button" class="btn sm primary" data-b="order" ${n ? '' : 'disabled'}>✓ บันทึกว่าสั่งซื้อแล้ว</button>
          <button type="button" class="btn sm" data-b="unorder" ${n ? '' : 'disabled'}>ยกเลิกสถานะสั่งซื้อ</button>` : ''}
        <button type="button" class="btn sm" data-b="xls">⬇ Export Excel ${n ? `(${n})` : '(ทั้งหมด)'}</button>`;
    };
    const draw = () => {
      const q = F.q.trim().toLowerCase();
      rows = low.filter((it) => (F.f === 'all' || (F.f === 'need' ? it.orderStatus !== 'ORDERED' : it.orderStatus === 'ORDERED'))
        && (!F.cat || it.category === F.cat) && (!q || hay(it).includes(q)))
        .sort((a, b) => (a.qty / Math.max(a.minQty, 1)) - (b.qty / Math.max(b.minQty, 1)) || a.code.localeCompare(b.code));
      [...sel].forEach((id) => { if (!rows.some((r) => r.id === id)) sel.delete(id); });
      const show = rows.slice(0, F.page * 100);
      document.getElementById('skRo').innerHTML = rows.length ? `<div style="overflow-x:auto"><table class="sk-table sk-ro">
        <thead><tr><th class="ck"></th><th>อะไหล่</th><th class="hide-sm">ตำแหน่ง</th><th class="n">คงเหลือ / Min</th><th class="n">จำนวนสั่ง</th><th>สถานะ</th>${can('manage') ? '<th></th>' : ''}</tr></thead>
        <tbody>${show.map((it) => `<tr data-id="${esc(it.id)}">
          <td class="ck"><input type="checkbox" data-sel="${esc(it.id)}" ${sel.has(it.id) ? 'checked' : ''} aria-label="เลือก ${esc(it.code)}"></td>
          <td><a href="#/stock/i/${esc(encodeURIComponent(it.code))}" class="sk-link">${itemCell(it)}</a></td>
          <td class="hide-sm row-sub">${esc(it.location || '—')}</td>
          <td class="n" data-lbl="คงเหลือ / Min"><b class="bad">${SK.fmtQ(it.qty)}</b> / ${SK.fmtQ(it.minQty)} <span class="row-sub">${esc(it.unit)}</span></td>
          <td class="n" data-lbl="จำนวนสั่ง">${it.orderStatus === 'ORDERED' ? `<b>${SK.fmtQ(it.orderQty || SK.suggest(it))}</b>`
            : `<input type="number" class="sk-num" min="1" step="1" data-q="${esc(it.id)}" value="${esc(qty[it.id] || SK.suggest(it))}" aria-label="จำนวนสั่ง ${esc(it.code)}">`}</td>
          <td>${it.orderStatus === 'ORDERED' ? `${badge('ORDERED')}<div class="row-sub">${esc(it.orderRef ? 'PR/PO ' + it.orderRef : '')}${it.orderedAt ? ' · ' + fmt(it.orderedAt) : ''}</div>` : badge(it.qty <= 0 ? 'OUT' : 'LOW')}</td>
          ${can('manage') ? `<td class="nowrap">${it.orderStatus === 'ORDERED' ? `<button type="button" class="btn sm" data-recv="${esc(it.id)}">รับเข้า</button>` : ''}</td>` : ''}</tr>`).join('')}</tbody></table></div>
        ${more(show.length, rows.length)}` : `<div class="empty">${F.f === 'need' ? 'ไม่มีอะไหล่ที่ต้องสั่งซื้อ 👍' : 'ไม่มีรายการ'}</div>`;
      bulk(); fillStoreImgs(box);
    };
    box.addEventListener('input', (e) => { const i = e.target.closest('[data-q]'); if (i) qty[i.dataset.q] = i.value; });
    box.addEventListener('change', (e) => {
      const c = e.target.closest('[data-sel]');
      if (c) { if (c.checked) sel.add(c.dataset.sel); else sel.delete(c.dataset.sel); bulk(); return; }
      if (e.target.id === 'skAll') { if (e.target.checked) rows.forEach((r) => sel.add(r.id)); else sel.clear(); draw(); }
    });
    box.addEventListener('click', async (e) => {
      if (e.target.closest('[data-more]')) { F.page++; draw(); return; }
      const rv = e.target.closest('[data-recv]');
      if (rv) { const it = items.find((i) => i.id === rv.dataset.recv); return receiveModal(it, () => { MFN.app.checkStock(); MFN.app.route(); }); }
      const b = e.target.closest('[data-b]'); if (!b) return;
      const picked = sel.size ? rows.filter((r) => sel.has(r.id)) : rows;
      if (b.dataset.b === 'xls') return exportReorder(picked);
      if (b.dataset.b === 'order') return orderModal(rows.filter((r) => sel.has(r.id)), qty);
      if (b.dataset.b === 'unorder') {
        b.disabled = true;
        try { const n = await api.stockSetOrder([...sel], 'NONE'); toast(`ยกเลิกสถานะสั่งซื้อ ${n} รายการ`); MFN.app.checkStock(); MFN.app.route(); } catch (ex) { toast(esc(ex.message), 'err'); b.disabled = false; }
      }
    });
    bindFilters(box, F, draw);
    draw();
  }
  function orderModal(picked, qty) {
    const m = modal(`<form class="card modal" id="skOf" role="dialog" aria-modal="true" aria-labelledby="skOt" novalidate><div class="card-pad form">
      <h2 id="skOt" class="full-row" style="margin:0">บันทึกว่าสั่งซื้อแล้ว (${picked.length} รายการ)</h2>
      <div class="field full"><label for="skRef">เลขที่ PR / PO (ถ้ามี)</label><input id="skRef" maxlength="60" placeholder="เช่น PR-2610-0012"></div>
      <p class="row-sub full-row" style="margin:0">รายการจะย้ายไปที่ "สั่งซื้อแล้ว รอรับ" — เมื่อของมาถึงให้กด "รับเข้า" สต็อกจะเพิ่มอัตโนมัติ</p></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="skOok">บันทึก</button></div></form>`);
    document.getElementById('skOf').onsubmit = async (e) => {
      e.preventDefault();
      const btn = document.getElementById('skOok'); btn.disabled = true;
      const map = {}; picked.forEach((it) => { map[it.id] = Number(qty[it.id] || SK.suggest(it)); });
      try { const n = await api.stockSetOrder(picked.map((i) => i.id), 'ORDERED', document.getElementById('skRef').value.trim(), map); m.close(); toast(`บันทึกสั่งซื้อแล้ว ${n} รายการ`); MFN.app.checkStock(); MFN.app.route(); }
      catch (ex) { toast(esc(ex.message), 'err'); btn.disabled = false; }
    };
  }

  // ---------- แท็บ: ประวัติเบิก/รับ + หัวหน้างานรับทราบ ----------
  const mvF = { q: '', kind: '', range: '30', f: '', page: 1 };
  async function tabMoves(box, items, query) {
    const F = mvF; F.f = query.get('f') || '';
    box.innerHTML = `<div class="card"><div class="filters">
        <input type="search" data-f="q" placeholder="ค้นหา รหัส / ชื่ออะไหล่ / ผู้เบิก / งาน" value="${esc(F.q)}" style="flex:1;min-width:200px">
        <select data-f="kind" aria-label="ประเภท"><option value="">ทุกประเภท</option>${Object.entries(SK.kinds).map(([k, v]) => `<option value="${k}" ${k === F.kind ? 'selected' : ''}>${esc(v.th)}</option>`).join('')}</select>
        <select data-f="range" aria-label="ช่วงเวลา">${[['7', '7 วัน'], ['30', '30 วัน'], ['90', '90 วัน'], ['365', '1 ปี'], ['all', 'ทั้งหมด']].map(([k, t]) => `<option value="${k}" ${k === F.range ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <select data-f="f" aria-label="การรับทราบ"><option value="">ทั้งหมด</option><option value="pending" ${F.f === 'pending' ? 'selected' : ''}>รอหัวหน้างานรับทราบ</option></select>
        <button type="button" class="btn" id="skMx">⬇ Export Excel</button></div>
      <div class="sk-bulk" id="skAb"></div><div id="skMv">${MFN.ui.loadingHtml || ''}</div></div>`;
    const sel = new Set(); let all = [], rows = [];
    const load = async () => {
      const since = F.range === 'all' ? null : new Date(Date.now() - Number(F.range) * 864e5).toISOString();
      all = await api.listStockMoves({ since, limit: 5000 });
    };
    const bulk = () => {
      const pend = rows.filter((r) => r.ackStatus === 'PENDING');
      box.querySelector('#skAb').innerHTML = can('ack') && pend.length ? `<label class="check"><input type="checkbox" id="skAa" ${sel.size && sel.size === pend.length ? 'checked' : ''}> เลือกรายการรอรับทราบทั้งหมด (${pend.length})</label>
        <button type="button" class="btn sm primary" data-ack ${sel.size ? '' : 'disabled'}>✓ รับทราบที่เลือก (${sel.size})</button>` : '';
    };
    const draw = () => {
      const q = F.q.trim().toLowerCase();
      rows = all.filter((m) => (!F.kind || m.kind === F.kind) && (!F.f || m.ackStatus === 'PENDING')
        && (!q || [m.itemCode, m.itemName, m.byName, m.refLabel, m.note].join(' ').toLowerCase().includes(q)));
      const show = rows.slice(0, F.page * 100);
      box.querySelector('#skMv').innerHTML = rows.length ? `<div style="overflow-x:auto"><table class="sk-table">
        <thead><tr>${can('ack') ? '<th class="ck"></th>' : ''}<th>วันที่ / ประเภท</th><th>อะไหล่</th><th class="n">จำนวน</th><th class="hide-sm">ใช้กับ / หมายเหตุ</th><th>ผู้ทำรายการ</th><th>รับทราบ</th></tr></thead>
        <tbody>${show.map((m) => `<tr>
          ${can('ack') ? `<td class="ck">${m.ackStatus === 'PENDING' ? `<input type="checkbox" data-ms="${esc(m.id)}" ${sel.has(m.id) ? 'checked' : ''} aria-label="เลือกรายการ">` : ''}</td>` : ''}
          <td><div class="row-title">${fmt(m.at)}</div><span class="badge plain tone-${SK.kinds[m.kind].tone}">${esc(SK.kinds[m.kind].th)}</span></td>
          <td><a href="#/stock/i/${esc(encodeURIComponent(m.itemCode))}">${esc(m.itemName)}</a><div class="row-sub mono">${esc(m.itemCode)}</div></td>
          <td class="n"><b class="${m.qtyChange < 0 ? 'bad' : 'good'}">${m.qtyChange > 0 ? '+' : ''}${SK.fmtQ(m.qtyChange)}</b><div class="row-sub">เหลือ ${SK.fmtQ(m.qtyAfter)} ${esc(m.unit)}</div></td>
          <td class="hide-sm">${m.refLabel ? `<div>${esc(m.refType ? SK.refTypes[m.refType] + ': ' : '')}${esc(m.refLabel)}</div>` : ''}${m.note ? `<div class="row-sub">${esc(m.note)}</div>` : ''}</td>
          <td>${esc(m.byName)}</td>
          <td>${m.ackStatus === 'PENDING' ? '<span class="badge tone-amber">รอรับทราบ</span>' : m.ackStatus === 'ACK' ? `<span class="row-sub">✓ ${esc(m.ackBy)}</span>` : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table></div>
        ${more(show.length, rows.length)}` : '<div class="empty">ไม่มีรายการในช่วงนี้</div>';
      bulk();
    };
    box.addEventListener('change', (e) => {
      const c = e.target.closest('[data-ms]');
      if (c) { if (c.checked) sel.add(c.dataset.ms); else sel.delete(c.dataset.ms); bulk(); return; }
      if (e.target.id === 'skAa') { rows.filter((r) => r.ackStatus === 'PENDING').forEach((r) => (e.target.checked ? sel.add(r.id) : sel.delete(r.id))); draw(); }
    });
    box.addEventListener('click', async (e) => {
      if (e.target.closest('[data-more]')) { F.page++; draw(); return; }
      const a = e.target.closest('[data-ack]'); if (!a) return;
      a.disabled = true;
      try { const n = await api.stockAck([...sel]); toast(`รับทราบการเบิก ${n} รายการ`); sel.clear(); await load(); draw(); MFN.app.checkStock(); }
      catch (ex) { toast(esc(ex.message), 'err'); a.disabled = false; }
    });
    box.querySelectorAll('.filters [data-f]').forEach((el) => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', async () => {
      F[el.dataset.f] = el.value; F.page = 1; sel.clear();
      if (el.dataset.f === 'range') await load();
      draw();
    }));
    document.getElementById('skMx').onclick = () => exportMoves(rows);
    const live = MFN.app.current();
    await load();
    if (live()) draw();
  }

  // ---------- แท็บ: ตรวจนับ / ตั้ง Min (กรอกทีละหลายรายการ) ----------
  const ctF = { q: '', cat: '', f: 'uncounted', page: 1 };
  function tabCount(box, items) {
    const F = ctF; const edits = {};
    box.innerHTML = `<div class="card">${filterBar(F, `<select data-f="f" aria-label="กรอง">
        <option value="uncounted" ${F.f === 'uncounted' ? 'selected' : ''}>ยังไม่ตรวจนับ</option><option value="low" ${F.f === 'low' ? 'selected' : ''}>ต่ำกว่า Min</option>
        <option value="all" ${F.f === 'all' ? 'selected' : ''}>ทั้งหมด</option></select>`)}
      <div class="sk-bulk"><span class="muted" id="skCe">ยังไม่มีการแก้ไข</span><button type="button" class="btn sm primary" id="skCs" disabled>💾 บันทึกที่กรอก</button>
        <span class="row-sub">กรอกจำนวนที่นับได้จริง / Min / จำนวนสั่งต่อครั้ง แล้วกดบันทึกครั้งเดียว · ช่องว่าง = ไม่เปลี่ยน</span></div>
      <div id="skCt"></div></div>`;
    let rows = [];
    const count = () => {
      const n = Object.values(edits).filter((e) => e.qty !== undefined || e.min !== undefined || e.reorder !== undefined).length;
      document.getElementById('skCe').textContent = n ? `แก้ไข ${n} รายการ (ยังไม่บันทึก)` : 'ยังไม่มีการแก้ไข';
      document.getElementById('skCs').disabled = !n;
    };
    const val = (id, k, def) => (edits[id] && edits[id][k] !== undefined ? edits[id][k] : def);
    const draw = () => {
      const q = F.q.trim().toLowerCase();
      rows = items.filter((it) => it.active !== false && (F.f === 'all' || (F.f === 'uncounted' ? !it.counted : SK.isLow(it)))
        && (!F.cat || it.category === F.cat) && (!q || hay(it).includes(q)));
      const show = rows.slice(0, F.page * PAGE);
      document.getElementById('skCt').innerHTML = rows.length ? `<div style="overflow-x:auto"><table class="sk-table sk-count">
        <thead><tr><th>อะไหล่</th><th class="n">คงเหลือในระบบ</th><th class="n">นับได้จริง</th><th class="n">Min</th><th class="n">สั่งต่อครั้ง</th></tr></thead>
        <tbody>${show.map((it) => `<tr><td>${itemCell(it)}<div class="row-sub">${esc(it.location || '')}</div></td>
          <td class="n" data-lbl="คงเหลือในระบบ">${it.counted ? `${SK.fmtQ(it.qty)} <span class="row-sub">${esc(it.unit)}</span>` : '<span class="badge plain tone-gray">ยังไม่นับ</span>'}</td>
          <td class="n" data-lbl="นับได้จริง"><input type="number" class="sk-num" min="0" step="1" data-e="qty" data-id="${esc(it.id)}" value="${esc(val(it.id, 'qty', ''))}" placeholder="${it.counted ? SK.fmtQ(it.qty) : 'จำนวน'}" aria-label="จำนวนที่นับได้ ${esc(it.code)}"></td>
          <td class="n" data-lbl="Min (ต่ำกว่านี้ = แจ้งสั่งซื้อ)"><input type="number" class="sk-num sm" min="0" step="1" data-e="min" data-id="${esc(it.id)}" value="${esc(val(it.id, 'min', it.minQty))}" aria-label="Min ${esc(it.code)}"></td>
          <td class="n" data-lbl="สั่งต่อครั้ง"><input type="number" class="sk-num sm" min="0" step="1" data-e="reorder" data-id="${esc(it.id)}" value="${esc(val(it.id, 'reorder', it.reorderQty || ''))}" placeholder="อัตโนมัติ" aria-label="จำนวนสั่งต่อครั้ง ${esc(it.code)}"></td></tr>`).join('')}</tbody></table></div>
        ${more(show.length, rows.length)}` : '<div class="empty">ไม่มีรายการตามเงื่อนไข</div>';
      fillStoreImgs(box);
    };
    box.addEventListener('input', (e) => {
      const i = e.target.closest('[data-e]'); if (!i) return;
      const it = items.find((x) => x.id === i.dataset.id); const k = i.dataset.e;
      edits[it.id] = edits[it.id] || {};
      const base = k === 'qty' ? '' : String(k === 'min' ? it.minQty : (it.reorderQty || ''));
      if (i.value === '' && k === 'qty') delete edits[it.id].qty;
      else if (k !== 'qty' && i.value === base) delete edits[it.id][k];
      else edits[it.id][k] = i.value;
      count();
    });
    box.addEventListener('click', (e) => { if (e.target.closest('[data-more]')) { F.page++; draw(); } });
    document.getElementById('skCs').onclick = async (e) => {
      const b = e.target; b.disabled = true;
      const qtyRows = [], minRows = [];
      Object.entries(edits).forEach(([id, ed]) => {
        if (ed.qty !== undefined && ed.qty !== '') qtyRows.push({ id, qty: Number(ed.qty) });
        if (ed.min !== undefined || ed.reorder !== undefined) {
          const it = items.find((x) => x.id === id);
          minRows.push({ id, min: Number(ed.min !== undefined ? ed.min : it.minQty), reorder: ed.reorder !== undefined ? ed.reorder : (it.reorderQty || '') });
        }
      });
      if (qtyRows.some((r) => !(r.qty >= 0)) || minRows.some((r) => !(r.min >= 0))) { toast('จำนวนต้องไม่ติดลบ', 'err'); b.disabled = false; return; }
      try {
        const a = qtyRows.length ? await api.stockCount(qtyRows) : 0;
        const c = minRows.length ? await api.stockSetMin(minRows) : 0;
        toast(`บันทึกแล้ว: ตรวจนับ ${a} รายการ · ตั้ง Min ${c} รายการ`);
        MFN.app.checkStock(); MFN.app.route();
      } catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); b.disabled = false; }
    };
    bindFilters(box, F, draw);
    draw();
  }

  // ---------- แท็บ: พิมพ์ QR ----------
  // กระดาษ 3 แบบ: A4 ธรรมดา (ขนาดป้าย 2–5 คอลัมน์) · สติ๊กเกอร์ A4 แบบตัดช่อง (แบบสำเร็จ / กำหนดเอง) · สติ๊กเกอร์ม้วน (1 ดวง = 1 หน้า)
  // เลือกรายการ + จำนวนป้ายต่อรายการ · เริ่มที่ช่องที่ N (ใช้แผ่นที่เหลือ) · เลื่อนตำแหน่งพิมพ์ (มม.) · ดูตัวอย่างก่อนพิมพ์
  const A4 = { w: 210, h: 297 };
  const PLAIN = { l: ['ใหญ่ (2 คอลัมน์)', 2, 55], m: ['กลาง (3 คอลัมน์)', 3, 34], s: ['เล็ก (4 คอลัมน์)', 4, 28], xs: ['จิ๋ว (5 คอลัมน์ — QR + รหัส)', 5, 22] };
  // [ชื่อ, คอลัมน์, แถว, กว้าง, สูง, ขอบบน, ขอบซ้าย, ช่องห่างแนวนอน, ช่องห่างแนวตั้ง] (มม.)
  const SHEETS = {
    s21: ['21 ดวง (3×7) 70×42.3 มม.', 3, 7, 70, 42.3, 0.15, 0, 0, 0],
    s24: ['24 ดวง (3×8) 70×37 มม.', 3, 8, 70, 37, 0.5, 0, 0, 0],
    s40: ['40 ดวง (4×10) 48.5×25.4 มม.', 4, 10, 48.5, 25.4, 21.5, 8, 0, 0],
    s65: ['65 ดวง (5×13) 38.1×21.2 มม.', 5, 13, 38.1, 21.2, 10.7, 4.75, 2.5, 0],
    custom: ['กำหนดเอง', 3, 8, 70, 37, 0.5, 0, 0, 0]
  };
  const ROLLS = { r5030: ['50×30 มม.', 50, 30], r4030: ['40×30 มม.', 40, 30], r6040: ['60×40 มม.', 60, 40], r10050: ['100×50 มม.', 100, 50], custom: ['กำหนดเอง', 50, 30] };
  const qrF = { q: '', cat: '', page: 1 };
  const QP_KEY = 'mfn.stock.qrPaper';
  const qpDefault = () => ({ kind: 'plain', plain: 'm', sheet: 's24', roll: 'r5030', custom: SHEETS.custom.slice(1), rollW: 50, rollH: 30, start: 1, dx: 0, dy: 0 });
  let QP = (() => { try { return Object.assign(qpDefault(), JSON.parse(localStorage.getItem(QP_KEY) || '{}')); } catch (e) { return qpDefault(); } })();
  const qpSave = () => { try { localStorage.setItem(QP_KEY, JSON.stringify(QP)); } catch (e) { /* ไม่เป็นไร */ } };
  const n0 = (v, d) => { const x = Number(v); return isFinite(x) ? x : d; };
  // ผังกระดาษจากการตั้งค่า → { pw, ph, cols, rows, w, h, top, left, gx, gy, per }
  function paperLayout(p) {
    if (p.kind === 'roll') {
      const r = p.roll === 'custom' ? [0, n0(p.rollW, 50), n0(p.rollH, 30)] : ROLLS[p.roll] || ROLLS.r5030;
      const w = Math.min(200, Math.max(15, r[1])), h = Math.min(200, Math.max(10, r[2]));
      return { pw: w, ph: h, cols: 1, rows: 1, w, h, top: 0, left: 0, gx: 0, gy: 0, per: 1, roll: true };
    }
    if (p.kind === 'sheet') {
      const s = p.sheet === 'custom' ? [0].concat(p.custom.map((v, i) => n0(v, SHEETS.custom[i + 1]))) : SHEETS[p.sheet] || SHEETS.s24;
      const cols = Math.max(1, Math.min(10, Math.round(s[1]))), rows = Math.max(1, Math.min(30, Math.round(s[2])));
      return { pw: A4.w, ph: A4.h, cols, rows, w: Math.max(10, s[3]), h: Math.max(8, s[4]), top: s[5], left: s[6], gx: s[7], gy: s[8], per: cols * rows };
    }
    const [, cols, h] = PLAIN[p.plain] || PLAIN.m, m = 8, gap = 3;
    const w = (A4.w - 2 * m - (cols - 1) * gap) / cols, rows = Math.floor((A4.h - 2 * m + gap) / (h + gap));
    return { pw: A4.w, ph: A4.h, cols, rows, w, h, top: m, left: m, gx: gap, gy: gap, per: cols * rows, plain: true };
  }
  // ป้าย 1 ดวง: ขนาดตัวอักษร/QR ปรับตามขนาดป้าย · ป้ายแคบ = QR บน ข้อความล่าง · ป้ายเตี้ยมาก = QR + รหัสอย่างเดียว
  function labelHtml(it, svg, L) {
    const pad = Math.min(3, L.h * 0.08), col = L.w < L.h * 1.35, tiny = L.h < 24 || L.w < 34;
    const qr = col ? Math.min(L.w - 2 * pad, L.h * (tiny ? 0.72 : 0.62)) : Math.min(L.h - 2 * pad, L.w * 0.48);
    const fs = Math.max(6, Math.min(16, (col ? L.w * 0.16 : L.h * 0.3)));
    const sub = !tiny && L.h >= 30 && L.w >= 45;
    return `<div class="sk-label ${col ? 'col' : ''}" style="width:${L.w}mm;height:${L.h}mm;padding:${pad}mm">
      <div class="sk-qr" style="width:${qr}mm;height:${qr}mm">${svg}</div><div class="sk-ltxt">
      <div class="sk-lcode" style="font-size:${fs.toFixed(1)}pt">${esc(it.code)}</div>
      ${tiny ? '' : `<div class="sk-lname" style="font-size:${(fs * 0.78).toFixed(1)}pt">${esc(it.name)}</div>`}
      ${sub ? `<div class="sk-lsub" style="font-size:${Math.max(6, fs * 0.62).toFixed(1)}pt">${esc([it.model, it.brand].filter(Boolean).join(' · '))}</div>
        <div class="sk-lsub" style="font-size:${Math.max(6, fs * 0.62).toFixed(1)}pt">${esc(it.location || '')}</div>` : ''}</div></div>`;
  }
  // หน้ากระดาษ: วางป้ายตามตำแหน่งจริง (มม.) — เริ่มที่ช่อง start ของหน้าแรก
  function pagesHtml(seq, svgOf, L, start, dx, dy) {
    const pages = []; let slot = L.roll ? 0 : Math.max(0, Math.min(L.per - 1, start - 1)), cur = [];
    seq.forEach((it) => {
      if (slot >= L.per) { pages.push(cur); cur = []; slot = 0; }
      const c = slot % L.cols, r = Math.floor(slot / L.cols);
      cur.push(`<div class="sk-slot" style="left:${(L.left + dx + c * (L.w + L.gx)).toFixed(2)}mm;top:${(L.top + dy + r * (L.h + L.gy)).toFixed(2)}mm">${labelHtml(it, svgOf(it), L)}</div>`);
      slot++;
    });
    if (cur.length) pages.push(cur);
    return pages.map((p) => `<div class="sk-page ${L.plain ? 'plain' : ''}" style="width:${L.pw}mm;height:${L.ph}mm">${p.join('')}</div>`);
  }

  function tabQr(box, items) {
    const F = qrF; const qty = new Map();   // id → จำนวนป้าย (มี = เลือกแล้ว)
    const optList = (obj, cur) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(v[0])}</option>`).join('');
    box.innerHTML = `<div class="card">${filterBar(F)}
      <div class="sk-paper" id="skQpp"></div>
      <div class="sk-bulk" id="skQb"></div><div id="skQl"></div></div>`;
    let rows = [];
    const L = () => paperLayout(QP);
    const paper = () => {
      const l = L(), cu = QP.custom;
      const num = (id, v, lbl, step) => `<label class="flt sk-n"><span>${lbl}</span><input type="number" id="${id}" value="${esc(String(v))}" step="${step || 0.1}"></label>`;
      document.getElementById('skQpp').innerHTML = `
        <label class="flt"><span>กระดาษ</span><select id="qpKind">
          <option value="plain" ${QP.kind === 'plain' ? 'selected' : ''}>A4 ธรรมดา (ตัดเอง)</option>
          <option value="sheet" ${QP.kind === 'sheet' ? 'selected' : ''}>สติ๊กเกอร์ A4 แบบตัดช่อง</option>
          <option value="roll" ${QP.kind === 'roll' ? 'selected' : ''}>สติ๊กเกอร์ม้วน (เครื่องพิมพ์ฉลาก)</option></select></label>
        ${QP.kind === 'plain' ? `<label class="flt"><span>ขนาดป้าย</span><select id="qpPlain">${optList(PLAIN, QP.plain)}</select></label>` : ''}
        ${QP.kind === 'sheet' ? `<label class="flt"><span>แบบสติ๊กเกอร์</span><select id="qpSheet">${optList(SHEETS, QP.sheet)}</select></label>` : ''}
        ${QP.kind === 'roll' ? `<label class="flt"><span>ขนาดดวง</span><select id="qpRoll">${optList(ROLLS, QP.roll)}</select></label>` : ''}
        ${QP.kind === 'roll' && QP.roll === 'custom' ? num('qpRw', QP.rollW, 'กว้าง (มม.)', 1) + num('qpRh', QP.rollH, 'สูง (มม.)', 1) : ''}
        ${QP.kind === 'sheet' && QP.sheet === 'custom' ? `<div class="sk-custom">${num('qpC0', cu[0], 'คอลัมน์', 1)}${num('qpC1', cu[1], 'แถว', 1)}${num('qpC2', cu[2], 'กว้างดวง')}${num('qpC3', cu[3], 'สูงดวง')}
          ${num('qpC4', cu[4], 'ขอบบน')}${num('qpC5', cu[5], 'ขอบซ้าย')}${num('qpC6', cu[6], 'ห่างแนวนอน')}${num('qpC7', cu[7], 'ห่างแนวตั้ง')}</div>` : ''}
        ${l.roll ? '' : `<label class="flt sk-n"><span>เริ่มที่ช่องที่</span><input type="number" id="qpStart" min="1" max="${l.per}" value="${Math.min(QP.start, l.per)}" step="1"></label>`}
        ${QP.kind === 'plain' ? '' : num('qpDx', QP.dx, 'เลื่อนขวา (มม.)') + num('qpDy', QP.dy, 'เลื่อนลง (มม.)')}
        <div class="row-sub sk-paper-info">${l.roll ? `1 ดวง = 1 หน้า · ${l.w}×${l.h} มม.` : `1 หน้า = <b>${l.per}</b> ป้าย (${l.cols}×${l.rows}) · ดวง ${l.w.toFixed(1)}×${l.h.toFixed(1)} มม.${QP.start > 1 ? ` · หน้าแรกเริ่มช่องที่ ${Math.min(QP.start, l.per)}` : ''}`}
          ${QP.kind === 'plain' ? '' : ' · "เลื่อน" ใช้ปรับเมื่อพิมพ์แล้วไม่ตรงช่อง (ค่าลบ = ซ้าย/ขึ้น)'}</div>`;
    };
    const total = () => [...qty.values()].reduce((a, b) => a + b, 0);
    const pages = () => { const l = L(), n = total(); if (!n) return 0; if (l.roll) return n; const first = l.per - (Math.min(QP.start, l.per) - 1); return n <= first ? 1 : 1 + Math.ceil((n - first) / l.per); };
    const bulk = () => {
      const l = L();
      document.getElementById('skQb').innerHTML = `<label class="check"><input type="checkbox" id="skQa" ${rows.length && rows.every((r) => qty.has(r.id)) ? 'checked' : ''}> เลือกทั้งหมดที่แสดง (${rows.length})</label>
        <span class="sk-allq">จำนวนทุกรายการที่เลือก <input type="number" id="skQn" min="1" max="999" value="1" aria-label="จำนวนป้ายต่อรายการ"> <button type="button" class="btn sm" id="skQset" ${qty.size ? '' : 'disabled'}>ใช้</button>
          ${l.roll ? '' : `<button type="button" class="btn sm" id="skQfill" ${qty.size ? '' : 'disabled'} title="แต่ละรายการพิมพ์เต็ม 1 หน้า (${l.per} ป้าย)">เต็มหน้า (${l.per})</button>`}</span>
        <span class="sk-sum">${qty.size} รายการ · <b>${total()}</b> ป้าย · ${pages()} ${l.roll ? 'ดวง' : 'หน้า'}</span>
        <button type="button" class="btn sm" id="skQclr" ${qty.size ? '' : 'disabled'}>ล้างที่เลือก</button>
        <button type="button" class="btn primary" id="skQp" ${qty.size ? '' : 'disabled'}>👁 ดูตัวอย่าง &amp; พิมพ์</button>`;
    };
    const draw = () => {
      const q = F.q.trim().toLowerCase();
      rows = items.filter((it) => it.active !== false && (!F.cat || it.category === F.cat) && (!q || hay(it).includes(q)));
      // รายการที่เลือกแล้วขึ้นก่อน
      rows.sort((a, b) => (qty.has(b.id) ? 1 : 0) - (qty.has(a.id) ? 1 : 0));
      const show = rows.slice(0, F.page * 100), l = L();
      document.getElementById('skQl').innerHTML = rows.length ? `<div style="overflow-x:auto"><table class="sk-table sk-qrt">
        <thead><tr><th class="ck"></th><th>อะไหล่</th><th class="hide-sm">ตำแหน่ง</th><th class="sk-qn">จำนวนป้าย</th></tr></thead>
        <tbody>${show.map((it) => { const on = qty.has(it.id); return `<tr class="${on ? 'on' : ''}"><td class="ck"><input type="checkbox" data-qs="${esc(it.id)}" ${on ? 'checked' : ''} aria-label="เลือก ${esc(it.code)}"></td>
          <td>${itemCell(it)}</td><td class="hide-sm row-sub">${esc(it.location || '—')}</td>
          <td class="sk-qn"><div class="sk-qtyc"><button type="button" class="btn sm" data-qd="${esc(it.id)}" aria-label="ลดจำนวน">−</button>
            <input type="number" min="0" max="999" data-qn="${esc(it.id)}" value="${on ? qty.get(it.id) : 0}" aria-label="จำนวนป้าย ${esc(it.code)}">
            <button type="button" class="btn sm" data-qu="${esc(it.id)}" aria-label="เพิ่มจำนวน">+</button>
            ${l.roll ? '' : `<button type="button" class="btn sm" data-qf="${esc(it.id)}" title="เต็ม 1 หน้า (${l.per} ป้าย)">เต็มหน้า</button>`}</div></td></tr>`; }).join('')}</tbody></table></div>
        ${more(show.length, rows.length)}` : '<div class="empty">ไม่พบอะไหล่</div>';
      bulk(); fillStoreImgs(box);
    };
    const setQ = (id, n) => { n = Math.max(0, Math.min(999, Math.round(n || 0))); if (n) qty.set(id, n); else qty.delete(id); };
    const redraw = () => { paper(); draw(); };
    box.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.qs) { setQ(t.dataset.qs, t.checked ? Math.max(1, qty.get(t.dataset.qs) || 1) : 0); draw(); return; }
      if (t.dataset.qn) { setQ(t.dataset.qn, Number(t.value)); draw(); return; }
      if (t.id === 'skQa') { rows.forEach((r) => setQ(r.id, t.checked ? Math.max(1, qty.get(r.id) || 1) : 0)); draw(); return; }
      const map = { qpKind: 'kind', qpPlain: 'plain', qpSheet: 'sheet', qpRoll: 'roll' };
      if (map[t.id]) { QP[map[t.id]] = t.value; QP.start = 1; qpSave(); redraw(); return; }
      const nums = { qpRw: 'rollW', qpRh: 'rollH', qpStart: 'start', qpDx: 'dx', qpDy: 'dy' };
      if (nums[t.id]) { QP[nums[t.id]] = t.id === 'qpStart' ? Math.max(1, Math.round(n0(t.value, 1))) : n0(t.value, 0); qpSave(); redraw(); return; }
      if (/^qpC\d$/.test(t.id)) { QP.custom[Number(t.id.slice(3))] = n0(t.value, 0); qpSave(); redraw(); }
    });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-more')) { F.page++; draw(); return; }
      const l = L();
      if (b.dataset.qd) { setQ(b.dataset.qd, (qty.get(b.dataset.qd) || 0) - 1); draw(); return; }
      if (b.dataset.qu) { setQ(b.dataset.qu, (qty.get(b.dataset.qu) || 0) + 1); draw(); return; }
      if (b.dataset.qf) { setQ(b.dataset.qf, l.per); draw(); return; }
      if (b.id === 'skQset') { const n = Math.max(1, n0(document.getElementById('skQn').value, 1)); [...qty.keys()].forEach((id) => setQ(id, n)); draw(); return; }
      if (b.id === 'skQfill') { [...qty.keys()].forEach((id) => setQ(id, l.per)); draw(); return; }
      if (b.id === 'skQclr') { qty.clear(); draw(); return; }
      if (b.id === 'skQp') previewLabels(items.filter((i) => qty.has(i.id)).map((it) => [it, qty.get(it.id)]));
    });
    bindFilters(box, F, draw);
    paper(); draw();
  }

  // ตัวอย่างก่อนพิมพ์: แสดงหน้ากระดาษจริง (ย่อให้พอดีจอ) แล้วกดพิมพ์
  async function previewLabels(list) {
    if (!list.length) return;
    const L = paperLayout(QP), seq = list.flatMap(([it, n]) => Array(n).fill(it));
    if (seq.length > 2000) return toast('พิมพ์ได้ครั้งละไม่เกิน 2,000 ป้าย', 'err');
    toast(`กำลังสร้าง QR ${list.length} รายการ…`);
    const svg = new Map();
    try { await Promise.all(list.map(async ([it]) => { svg.set(it.id, await SK.qrSvg(SK.qrText(it.code))); })); } catch (e) { return toast(esc(e.message), 'err'); }
    const pages = pagesHtml(seq, (it) => svg.get(it.id), L, QP.start, L.plain ? 0 : n0(QP.dx, 0), L.plain ? 0 : n0(QP.dy, 0));
    const scale = Math.min(1, (Math.min(window.innerWidth, 900) - 80) / (L.pw * 3.7795));
    const m = modal(`<div class="card modal modal-wide sk-prev" role="dialog" aria-modal="true" aria-labelledby="skPvT"><div class="card-pad">
      <h2 id="skPvT" style="margin:0">ตัวอย่างก่อนพิมพ์</h2>
      <p class="row-sub" style="margin:4px 0 10px">${seq.length} ป้าย · ${pages.length} ${L.roll ? 'ดวง' : 'หน้า'} · ${L.pw}×${L.ph} มม.
        — ในหน้าต่างพิมพ์ให้ตั้ง <b>ขนาดกระดาษ ${L.roll ? `${L.pw}×${L.ph} มม. (ตามม้วนสติ๊กเกอร์)` : 'A4'}</b> · <b>Scale 100%</b> (ไม่ย่อ/ขยาย) · <b>Margins: None</b> · เอาเครื่องหมายถูก <b>Headers and footers</b> ออก</p>
      <div class="sk-prev-pages">${pages.map((p, i) => `<div class="sk-prev-wrap" style="width:${L.pw * 3.7795 * scale}px;height:${L.ph * 3.7795 * scale}px"><div style="transform:scale(${scale});transform-origin:0 0">${p}</div>
        <span class="sk-prev-n">${L.roll ? 'ดวง' : 'หน้า'} ${i + 1}/${pages.length}</span></div>`).join('')}</div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button><button type="button" class="btn primary" id="skPvGo">🖨 พิมพ์</button></div></div>`);
    document.getElementById('skPvGo').onclick = () => {
      let area = document.getElementById('skPrint');
      if (!area) { area = document.createElement('div'); area.id = 'skPrint'; document.body.appendChild(area); }
      area.innerHTML = pages.join('');
      let ps = document.getElementById('skPageCss');
      if (!ps) { ps = document.createElement('style'); ps.id = 'skPageCss'; document.head.appendChild(ps); }
      ps.textContent = `@media print { @page { size: ${L.pw}mm ${L.ph}mm; margin: 0; } }`;
      m.close();
      document.body.classList.add('printing-labels');
      const done = () => { document.body.classList.remove('printing-labels'); ps.textContent = ''; area.innerHTML = ''; window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      setTimeout(() => window.print(), 150);
    };
  }

  // ---------- หน้าอะไหล่ (เปิดจาก QR) ----------
  async function itemPage(view, code, query) {
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const it = await api.getStockItem(code);
    const moves = await api.listStockMoves({ itemId: it.id, limit: 200 });
    if (!live()) return;
    const s = SK.stateOf(it);
    view.innerHTML = `
      <div class="back-row"><a class="back" href="#/stock">← กลับไปสต็อกอะไหล่</a><button type="button" class="btn sm" id="skScan2">📷 สแกนชิ้นถัดไป</button></div>
      <div class="sk-detail card">
        <div class="sk-photo">${imgTag(it, 'lg')}</div>
        <div class="sk-info">
          <div class="muted mono">${esc(it.code)}${it.d365Item ? ' · D365 ' + esc(it.d365Item) : ''}</div>
          <h1 style="margin:2px 0 6px">${esc(it.name)}</h1>
          <div class="sk-tags">${badge(s)}<span class="badge plain tone-gray">${esc(SK.categories[it.category].short)}</span>${it.active === false ? '<span class="badge plain tone-red">ปิดใช้งาน</span>' : ''}</div>
          <dl class="info sk-dl">
            <div><dt>รุ่น / โมเดล</dt><dd>${esc(it.model || '—')}</dd></div>
            <div><dt>ยี่ห้อ</dt><dd>${esc(it.brand || '—')}</dd></div>
            <div><dt>ตำแหน่งจัดเก็บ</dt><dd>${esc(it.location || '—')}</dd></div>
            <div><dt>Min (Safety stock)</dt><dd>${SK.fmtQ(it.minQty)} ${esc(it.unit)}${it.reorderQty ? `<div class="row-sub">สั่งครั้งละ ${SK.fmtQ(it.reorderQty)}</div>` : ''}</dd></div>
            ${it.orderStatus === 'ORDERED' ? `<div><dt>สถานะสั่งซื้อ</dt><dd>สั่งแล้ว ${it.orderQty ? SK.fmtQ(it.orderQty) + ' ' + esc(it.unit) : ''}<div class="row-sub">${esc(it.orderRef ? 'PR/PO ' + it.orderRef + ' · ' : '')}${esc(it.orderedBy)} ${it.orderedAt ? fmt(it.orderedAt) : ''}</div></dd></div>` : ''}
            ${it.note ? `<div><dt>หมายเหตุ</dt><dd>${esc(it.note)}</dd></div>` : ''}
          </dl>
        </div>
        <div class="sk-qty"><div class="muted">คงเหลือ</div>
          <div class="sk-big ${SK.isLow(it) ? 'bad' : ''}">${it.counted ? SK.fmtQ(it.qty) : '—'}</div><div class="muted">${esc(it.unit)}</div>
          <button type="button" class="btn primary sk-issue" id="skIssue" ${it.counted && it.qty > 0 && it.active !== false ? '' : 'disabled'}>เบิกอะไหล่</button>
          ${!it.counted ? '<div class="row-sub">ยังไม่ตรวจนับ — เบิกไม่ได้</div>' : it.qty <= 0 ? '<div class="row-sub bad">ของหมด</div>' : ''}
          ${can('manage') ? `<div class="sk-mgr"><button type="button" class="btn sm" id="skRecv">+ รับเข้า</button><button type="button" class="btn sm" id="skCnt">ตรวจนับ / ปรับยอด</button>
            <button type="button" class="btn sm" id="skEdit">แก้ไข</button><button type="button" class="btn sm" id="skQr1">🖨 พิมพ์ QR</button></div>` : ''}
        </div>
      </div>
      <div class="card" style="margin-top:16px"><div class="card-head"><h2>ประวัติเบิก / รับ / ตรวจนับ</h2><span class="muted" style="font-size:13px">${moves.length} รายการล่าสุด</span></div>
        ${moves.length ? `<div style="overflow-x:auto"><table class="sk-table"><thead><tr><th>วันที่</th><th>ประเภท</th><th class="n">จำนวน</th><th class="hide-sm">ใช้กับ / หมายเหตุ</th><th>ผู้ทำรายการ</th><th>รับทราบ</th></tr></thead>
          <tbody>${moves.map((m) => `<tr><td class="row-sub">${fmt(m.at)}</td><td><span class="badge plain tone-${SK.kinds[m.kind].tone}">${esc(SK.kinds[m.kind].th)}</span></td>
            <td class="n"><b class="${m.qtyChange < 0 ? 'bad' : 'good'}">${m.qtyChange > 0 ? '+' : ''}${SK.fmtQ(m.qtyChange)}</b><div class="row-sub">เหลือ ${SK.fmtQ(m.qtyAfter)}</div></td>
            <td class="hide-sm">${m.refLabel ? esc((m.refType ? SK.refTypes[m.refType] + ': ' : '') + m.refLabel) : ''}${m.note ? `<div class="row-sub">${esc(m.note)}</div>` : ''}</td>
            <td>${esc(m.byName)}</td><td>${m.ackStatus === 'PENDING' ? '<span class="badge tone-amber">รอรับทราบ</span>' : m.ackStatus === 'ACK' ? `<span class="row-sub">✓ ${esc(m.ackBy)}</span>` : '—'}</td></tr>`).join('')}</tbody></table></div>`
          : '<div class="empty">ยังไม่มีการเคลื่อนไหว</div>'}</div>`;
    fillStoreImgs(view);
    const reload = () => { MFN.app.checkStock(); return itemPage(view, it.code, new URLSearchParams()); };
    document.getElementById('skScan2').onclick = () => scanModal();
    document.getElementById('skIssue').onclick = () => issueModal(it, reload);
    const $ = (id) => document.getElementById(id);
    if ($('skRecv')) $('skRecv').onclick = () => receiveModal(it, reload);
    if ($('skCnt')) $('skCnt').onclick = () => countModal(it, reload);
    if ($('skEdit')) $('skEdit').onclick = () => editModal(it, view);
    if ($('skQr1')) $('skQr1').onclick = () => printLabels([it], 'm');
    if (query && query.get('issue') === '1' && it.counted && it.qty > 0) issueModal(it, reload);
  }

  // ---------- เบิกอะไหล่ ----------
  async function issueModal(it, done) {
    const m = modal(`<form class="card modal modal-wide" id="skIf" role="dialog" aria-modal="true" aria-labelledby="skIt" novalidate><div class="card-pad form">
      <h2 id="skIt" class="full-row" style="margin:0">เบิกอะไหล่</h2>
      <div class="full-row sk-item">${imgTag(it, 'sm')}<div><div class="row-title">${esc(it.name)}</div><div class="row-sub"><span class="mono">${esc(it.code)}</span>${it.model ? ' · ' + esc(it.model) : ''} · คงเหลือ <b>${SK.fmtQ(it.qty)} ${esc(it.unit)}</b></div></div></div>
      <div class="field full"><label for="skQ">จำนวนที่เบิก (${esc(it.unit)}) <span class="req">*</span></label>
        <div class="sk-step"><button type="button" class="btn" data-st="-1" aria-label="ลด">−</button><input id="skQ" type="number" inputmode="decimal" min="1" step="1" max="${it.qty}" value="1"><button type="button" class="btn" data-st="1" aria-label="เพิ่ม">+</button></div>
        <div class="hint" id="skQh"></div></div>
      <div class="field full"><label>เบิกไปใช้กับ <span class="req">*</span></label>
        <div class="sk-seg" role="radiogroup">${[['REQUEST', 'ใบแจ้งซ่อม'], ['PM', 'งาน PM'], ['ASSET', 'เครื่องจักร'], ['OTHER', 'อื่นๆ']].map(([k, t], i) =>
          `<label><input type="radio" name="skRt" value="${k}" ${i === 0 ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
      <div class="field full" id="skRefBox"></div>
      <div class="field full"><label for="skN">หมายเหตุ (ถ้ามี)</label><input id="skN" maxlength="200" placeholder="เช่น เปลี่ยนแทนตัวเดิมที่ชำรุด"></div>
      <p class="row-sub full-row" style="margin:0">ตัดสต็อกทันทีเมื่อกดยืนยัน · ${SK.can('ack', role()) ? 'คุณเป็นหัวหน้างาน — รับทราบอัตโนมัติ' : 'หัวหน้างานจะได้รับรายการนี้เพื่อรับทราบ'}</p></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="skIok">ยืนยันเบิก</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    const hint = () => {
      const q = Number($('skQ').value) || 0; const left = it.qty - q;
      $('skQh').innerHTML = q > it.qty ? '<span class="bad">เกินจำนวนคงเหลือ</span>' : `หลังเบิกเหลือ <b>${SK.fmtQ(left)}</b> ${esc(it.unit)}${left <= it.minQty && it.minQty > 0 ? ' <span class="bad">— ต่ำกว่า Min ระบบจะแจ้งให้สั่งซื้อ</span>' : ''}`;
    };
    document.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', () => { $('skQ').value = Math.max(1, Math.min(it.qty, (Number($('skQ').value) || 0) + Number(b.dataset.st))); hint(); }));
    $('skQ').addEventListener('input', hint); hint();
    // ตัวเลือก "ใช้กับ"
    let reqs = null, jobs = null;
    const refBox = async () => {
      const t = document.querySelector('[name=skRt]:checked').value; const box = $('skRefBox');
      if (t === 'OTHER') { box.innerHTML = '<label for="skRv">ระบุงาน <span class="req">*</span></label><input id="skRv" maxlength="120" placeholder="เช่น ซ่อมบำรุงทั่วไป ห้องเตาอบ">'; return; }
      if (t === 'ASSET') {
        const opts = (st.assets || []).map((a) => `<option value="${esc((a.code ? a.code + ' ' : '') + a.name)}"></option>`).join('');
        box.innerHTML = `<label for="skRv">เครื่องจักร <span class="req">*</span></label><input id="skRv" list="skAl" placeholder="พิมพ์ชื่อหรือรหัสเครื่อง"><datalist id="skAl">${opts}</datalist>`; return;
      }
      box.innerHTML = '<label>กำลังโหลด…</label>';
      try {
        if (t === 'REQUEST') {
          reqs = reqs || (await api.listRequests()).filter((r) => MFN.Status.isOpen(r.status));
          box.innerHTML = `<label for="skRv">ใบแจ้งซ่อม (ที่ยังเปิดอยู่) <span class="req">*</span></label><select id="skRv"><option value="">— เลือกใบแจ้งซ่อม —</option>${reqs.map((r) =>
            `<option value="${esc(r.id)}" data-label="${esc(r.number + ' ' + r.title)}">${esc(r.number)} · ${esc(r.title)}</option>`).join('')}</select>`;
        } else {
          jobs = jobs || (await api.listPmJobs()).filter((j) => MFN.PM.isOpen(j.status));
          box.innerHTML = `<label for="skRv">งาน PM (ที่ยังเปิดอยู่) <span class="req">*</span></label><select id="skRv"><option value="">— เลือกงาน PM —</option>${jobs.map((j) =>
            `<option value="${esc(j.id)}" data-label="${esc(j.number)}">${esc(j.number)} · ${esc(j.dueDate)}</option>`).join('')}</select>`;
        }
      } catch (e) { box.innerHTML = `<label for="skRv">ระบุงาน <span class="req">*</span></label><input id="skRv" maxlength="120">`; }
    };
    document.querySelectorAll('[name=skRt]').forEach((r) => r.addEventListener('change', refBox));
    refBox();
    $('skIf').onsubmit = async (e) => {
      e.preventDefault();
      const q = Number($('skQ').value); const t = document.querySelector('[name=skRt]:checked').value; const rv = $('skRv');
      if (!(q > 0) || q > it.qty) { $('skQ').focus(); toast(q > it.qty ? 'เกินจำนวนคงเหลือ' : 'กรุณาระบุจำนวนที่เบิก', 'err'); return; }
      if (!rv || !rv.value.trim()) { if (rv) rv.focus(); toast('กรุณาระบุว่าเบิกไปใช้กับงานอะไร', 'err'); return; }
      const ref = rv.tagName === 'SELECT' ? { type: t, id: rv.value, label: rv.selectedOptions[0].dataset.label || rv.selectedOptions[0].textContent } : { type: t, label: rv.value.trim() };
      ref.note = $('skN').value.trim();
      const b = $('skIok'); b.disabled = true; b.textContent = 'กำลังบันทึก…';
      try {
        const mv = await api.stockIssue(it.id, q, ref);
        m.close();
        toast(`เบิก <b>${esc(it.name)}</b> ${SK.fmtQ(q)} ${esc(it.unit)} แล้ว — คงเหลือ ${SK.fmtQ(mv.qtyAfter)}${mv.qtyAfter <= it.minQty && it.minQty > 0 ? ' · <b>ต่ำกว่า Min แจ้งให้สั่งซื้อแล้ว</b>' : ''}`);
        done(); MFN.app.checkStock();
      } catch (ex) { toast('เบิกไม่สำเร็จ: ' + esc(ex.message), 'err'); b.disabled = false; b.textContent = 'ยืนยันเบิก'; }
    };
  }

  // ---------- รับเข้า / ตรวจนับ / แก้ไข ----------
  function receiveModal(it, done) {
    const m = modal(`<form class="card modal" id="skRf" role="dialog" aria-modal="true" aria-labelledby="skRt2" novalidate><div class="card-pad form">
      <h2 id="skRt2" class="full-row" style="margin:0">รับอะไหล่เข้าสต็อก</h2>
      <div class="full-row muted">${esc(it.code)} · ${esc(it.name)} · คงเหลือ ${SK.fmtQ(it.qty)} ${esc(it.unit)}</div>
      <div class="field"><label for="skRq">จำนวนที่รับเข้า (${esc(it.unit)}) <span class="req">*</span></label><input id="skRq" type="number" min="1" step="1" value="${esc(it.orderQty || SK.suggest(it))}"></div>
      <div class="field"><label for="skRr">เลขที่ PR / PO</label><input id="skRr" maxlength="60" value="${esc(it.orderRef || '')}"></div>
      <div class="field full"><label for="skRn">หมายเหตุ</label><input id="skRn" maxlength="200"></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="skRok">รับเข้า</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    $('skRf').onsubmit = async (e) => {
      e.preventDefault();
      const q = Number($('skRq').value); if (!(q > 0)) { toast('จำนวนต้องมากกว่า 0', 'err'); return; }
      $('skRok').disabled = true;
      try { const mv = await api.stockReceive(it.id, q, $('skRn').value.trim(), $('skRr').value.trim()); m.close(); toast(`รับเข้า ${SK.fmtQ(q)} ${esc(it.unit)} — คงเหลือ ${SK.fmtQ(mv.qtyAfter)}`); done(); }
      catch (ex) { toast(esc(ex.message), 'err'); $('skRok').disabled = false; }
    };
  }
  function countModal(it, done) {
    const m = modal(`<form class="card modal" id="skCf" role="dialog" aria-modal="true" aria-labelledby="skCt2" novalidate><div class="card-pad form">
      <h2 id="skCt2" class="full-row" style="margin:0">ตรวจนับ / ปรับยอด</h2>
      <div class="full-row muted">${esc(it.code)} · ${esc(it.name)} · ในระบบ ${it.counted ? SK.fmtQ(it.qty) + ' ' + esc(it.unit) : 'ยังไม่ตรวจนับ'}</div>
      <div class="field"><label for="skCq">จำนวนที่นับได้จริง (${esc(it.unit)}) <span class="req">*</span></label><input id="skCq" type="number" min="0" step="1" value="${it.counted ? esc(it.qty) : ''}"></div>
      <div class="field"><label for="skCn">เหตุผล <span class="req">*</span></label><input id="skCn" maxlength="200" value="${it.counted ? '' : 'ตรวจนับครั้งแรก'}" placeholder="เช่น ตรวจนับประจำเดือน / พบของชำรุด"></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="skCok">บันทึก</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    $('skCf').onsubmit = async (e) => {
      e.preventDefault();
      const v = $('skCq').value; if (v === '' || Number(v) < 0) { toast('กรุณาใส่จำนวน (ไม่ติดลบ)', 'err'); return; }
      if (!$('skCn').value.trim()) { $('skCn').focus(); toast('กรุณาระบุเหตุผล', 'err'); return; }
      $('skCok').disabled = true;
      try { await api.stockCount([{ id: it.id, qty: Number(v) }], $('skCn').value.trim()); m.close(); toast('บันทึกจำนวนแล้ว'); done(); }
      catch (ex) { toast(esc(ex.message), 'err'); $('skCok').disabled = false; }
    };
  }
  function editModal(it, view) {
    const isNew = !it; it = it || { category: 'CON', unit: 'ชิ้น', minQty: 1 };
    const m = modal(`<form class="card modal modal-wide" id="skEf" role="dialog" aria-modal="true" aria-labelledby="skEt" novalidate><div class="card-pad form">
      <h2 id="skEt" class="full-row" style="margin:0">${isNew ? 'เพิ่มอะไหล่ใหม่' : 'แก้ไขอะไหล่ ' + esc(it.code)}</h2>
      <div class="field full"><label for="eNm">ชื่ออะไหล่ <span class="req">*</span></label><input id="eNm" maxlength="150" value="${esc(it.name || '')}"></div>
      <div class="field"><label for="eMd">รุ่น / โมเดล</label><input id="eMd" maxlength="120" value="${esc(it.model || '')}"></div>
      <div class="field"><label for="eBr">ยี่ห้อ</label><input id="eBr" maxlength="80" value="${esc(it.brand || '')}"></div>
      <div class="field"><label for="eCt">ประเภท ${isNew ? '<span class="req">*</span>' : ''}</label><select id="eCt" ${isNew ? '' : 'disabled'}>${catOpts(it.category)}</select></div>
      <div class="field"><label for="eUn">หน่วย</label><input id="eUn" maxlength="20" value="${esc(it.unit || 'ชิ้น')}" list="eUl"><datalist id="eUl">${['ชิ้น', 'ตัว', 'อัน', 'ชุด', 'กล่อง', 'แพ็ค', 'ม้วน', 'เส้น', 'เมตร', 'ดอก', 'ลูก', 'ขวด', 'คู่'].map((u) => `<option value="${u}">`).join('')}</datalist></div>
      <div class="field"><label for="eMn">Min (Safety stock)</label><input id="eMn" type="number" min="0" step="1" value="${esc(it.minQty)}"></div>
      <div class="field"><label for="eRq">จำนวนสั่งต่อครั้ง</label><input id="eRq" type="number" min="0" step="1" value="${esc(it.reorderQty || '')}" placeholder="อัตโนมัติ (2 เท่าของ Min)"></div>
      ${isNew ? '<div class="field"><label for="eQt">จำนวนเริ่มต้น (ถ้านับแล้ว)</label><input id="eQt" type="number" min="0" step="1" placeholder="เว้นว่าง = ยังไม่ตรวจนับ"></div>' : ''}
      <div class="field"><label for="eLc">ตำแหน่งจัดเก็บ</label><input id="eLc" maxlength="120" value="${esc(it.location || '')}" placeholder="เช่น ห้องอะไหล่ (ล่าง) · Shelf ใหญ่ 1 ชั้น 2"></div>
      <div class="field"><label for="eDx">Item number (D365)</label><input id="eDx" maxlength="40" value="${esc(it.d365Item || '')}"></div>
      <div class="field full"><label for="eNt">หมายเหตุ</label><input id="eNt" maxlength="200" value="${esc(it.note || '')}"></div>
      <div class="field full"><label>รูปภาพ</label><div class="sk-imgedit">${imgTag(it, 'md')}<input type="file" id="eIm" accept="image/*"><span class="row-sub" id="eImh"></span></div></div>
      ${isNew ? '' : `<label class="check full-row"><input type="checkbox" id="eAc" ${it.active !== false ? 'checked' : ''}> ใช้งานรายการนี้ (เอาออก = ซ่อนจากรายการ/การแจ้งเตือน)</label>`}</div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="eOk">บันทึก</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    fillStoreImgs($('skEf'));
    let imagePath;
    $('eIm').onchange = async () => {
      const f = $('eIm').files[0]; if (!f) return;
      $('eImh').textContent = 'กำลังอัปโหลด…'; $('eOk').disabled = true;
      try {
        const blob = await MFN.ui.shrinkImage(f);
        const up = await api.uploadAttachment(blob, (it.code || 'new') + '.jpg');
        imagePath = up.path || up.dataUrl || up.url;
        $('eImh').textContent = 'อัปโหลดแล้ว ✓';
      } catch (e) { $('eImh').textContent = 'อัปโหลดไม่สำเร็จ: ' + e.message; }
      $('eOk').disabled = false;
    };
    $('skEf').onsubmit = async (e) => {
      e.preventDefault();
      if (!$('eNm').value.trim()) { $('eNm').focus(); toast('กรุณาระบุชื่ออะไหล่', 'err'); return; }
      const p = { id: isNew ? '' : it.id, category: $('eCt').value, name: $('eNm').value, model: $('eMd').value, brand: $('eBr').value, unit: $('eUn').value,
        minQty: Number($('eMn').value) || 0, reorderQty: $('eRq').value, location: $('eLc').value, d365Item: $('eDx').value, note: $('eNt').value };
      if (isNew && $('eQt').value !== '') p.qty = Number($('eQt').value);
      if (!isNew) p.active = $('eAc').checked;
      if (imagePath !== undefined) p.imagePath = imagePath;
      $('eOk').disabled = true;
      try { const r = await api.stockSaveItem(p); m.close(); toast(`บันทึก <b>${esc(r.code)}</b> แล้ว`); location.hash = '#/stock/i/' + encodeURIComponent(r.code); if (!isNew) MFN.app.checkStock(); MFN.app.route(); }
      catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); $('eOk').disabled = false; }
    };
  }

  // ---------- สแกน QR (กล้อง) ----------
  function scanModal() {
    const m = modal(`<div class="card modal" role="dialog" aria-modal="true" aria-labelledby="skSt"><div class="card-pad">
      <h2 id="skSt" style="margin:0 0 10px">สแกน QR เบิกอะไหล่</h2>
      <div class="sk-cam"><video id="skV" playsinline muted></video><div class="sk-aim" aria-hidden="true"></div><div class="sk-camtxt" id="skCm">กำลังเปิดกล้อง…</div></div>
      <div class="sk-manual"><input id="skCode" placeholder="หรือพิมพ์รหัส เช่น CON-0001" autocomplete="off" style="text-transform:uppercase"><button type="button" class="btn primary" id="skGo">ไป</button></div>
      <label class="btn sm sk-photoqr">📸 ถ่ายรูป QR (ถ้ากล้องสดใช้ไม่ได้)<input type="file" accept="image/*" capture="environment" id="skPh" hidden></label></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button></div></div>`);
    const $ = (id) => document.getElementById(id);
    let stream = null, timer = null, stopped = false;
    const stop = () => { stopped = true; clearTimeout(timer); if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; };
    const origClose = m.close; m.close = () => { stop(); origClose(); };
    document.querySelectorAll('#modalRoot [data-close]').forEach((b) => b.addEventListener('click', stop));
    const root = document.getElementById('modalRoot');
    const obs = new MutationObserver(() => { if (!document.getElementById('skV')) { stop(); obs.disconnect(); } });
    obs.observe(root, { childList: true });
    const found = (text) => {
      const code = SK.parseScan(text);
      if (!code) { $('skCm').textContent = 'QR นี้ไม่ใช่ป้ายอะไหล่ของระบบ — ลองใหม่'; return false; }
      stop(); m.close();
      if (navigator.vibrate) navigator.vibrate(80);
      location.hash = '#/stock/i/' + encodeURIComponent(code) + '?issue=1';
      return true;
    };
    $('skGo').onclick = () => { if (!found($('skCode').value)) toast('รหัสไม่ถูกต้อง เช่น CON-0001', 'err'); };
    $('skCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('skGo').click(); });
    $('skPh').onchange = async () => {
      const f = $('skPh').files[0]; if (!f) return;
      try {
        const jsQR = await SK.libs.jsqr();
        const bmp = await createImageBitmap(f);
        const c = document.createElement('canvas'); const s = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
        c.width = bmp.width * s; c.height = bmp.height * s; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, c.width, c.height);
        const r = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
        if (!r || !found(r.data)) toast('อ่าน QR จากรูปไม่ได้ — ถ่ายให้ชัดและใกล้ขึ้น', 'err');
      } catch (e) { toast(esc(e.message), 'err'); }
    };
    (async () => {
      if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $('skCm').textContent = 'เบราว์เซอร์นี้เปิดกล้องไม่ได้ — พิมพ์รหัสหรือถ่ายรูป QR แทน'; return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
        if (stopped) { stop(); return; }
        const v = $('skV'); v.srcObject = stream; await v.play();
        $('skCm').textContent = 'เล็ง QR ที่ป้ายอะไหล่ให้อยู่ในกรอบ';
        let detector = null;
        if ('BarcodeDetector' in window) { try { const f = await window.BarcodeDetector.getSupportedFormats(); if (f.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { detector = null; } }
        const jsQR = detector ? null : await SK.libs.jsqr();
        const c = document.createElement('canvas'); const g = c.getContext('2d', { willReadFrequently: true });
        const tick = async () => {
          if (stopped) return;
          try {
            if (v.readyState >= 2) {
              if (detector) { const r = await detector.detect(v); if (r[0] && found(r[0].rawValue)) return; }
              else {
                const s = Math.min(1, 640 / v.videoWidth); c.width = v.videoWidth * s; c.height = v.videoHeight * s;
                g.drawImage(v, 0, 0, c.width, c.height);
                const r = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' });
                if (r && found(r.data)) return;
              }
            }
          } catch (e) { /* อ่านเฟรมถัดไป */ }
          timer = setTimeout(tick, 180);
        };
        tick();
      } catch (e) { $('skCm').textContent = 'เปิดกล้องไม่ได้ (' + (e.name === 'NotAllowedError' ? 'ไม่ได้อนุญาตกล้อง' : e.message) + ') — พิมพ์รหัสหรือถ่ายรูป QR แทน'; }
    })();
  }

  // ---------- Export Excel ----------
  const dt = (iso) => (iso ? new Date(iso).toLocaleString('th-TH') : '');
  function exportItems(rows, title) {
    if (!rows.length) return toast('ไม่มีข้อมูล', 'err');
    return SK.exportXlsx(`stock-items-${MFN.OT.today()}.xlsx`, [{ name: title, widths: [12, 20, 40, 28, 18, 12, 10, 10, 10, 14, 32, 14, 16, 30], rows: rows.map((it) => ({
      'รหัส': it.code, 'ประเภท': SK.categories[it.category].short, 'ชื่ออะไหล่': it.name, 'รุ่น/โมเดล': it.model, 'ยี่ห้อ': it.brand,
      'คงเหลือ': it.counted ? it.qty : '', 'หน่วย': it.unit, 'Min': it.minQty, 'สั่งต่อครั้ง': it.reorderQty || SK.suggest(it), 'สถานะ': SK.status[SK.stateOf(it)].th,
      'ตำแหน่งจัดเก็บ': it.location, 'Item number (D365)': it.d365Item, 'PR/PO': it.orderStatus === 'ORDERED' ? it.orderRef : '', 'หมายเหตุ': it.note
    })) }]).catch((e) => toast(esc(e.message), 'err'));
  }
  function exportReorder(rows) {
    if (!rows.length) return toast('ไม่มีข้อมูล', 'err');
    return SK.exportXlsx(`stock-reorder-${MFN.OT.today()}.xlsx`, [{ name: 'ต้องสั่งซื้อ', widths: [5, 12, 40, 28, 18, 10, 10, 10, 12, 14, 16, 32], rows: rows.map((it, i) => ({
      'ลำดับ': i + 1, 'รหัส': it.code, 'ชื่ออะไหล่': it.name, 'รุ่น/โมเดล': it.model, 'ยี่ห้อ': it.brand, 'คงเหลือ': it.qty, 'Min': it.minQty, 'หน่วย': it.unit,
      'จำนวนที่ควรสั่ง': it.orderStatus === 'ORDERED' && it.orderQty ? it.orderQty : SK.suggest(it), 'สถานะ': it.orderStatus === 'ORDERED' ? 'สั่งซื้อแล้ว' : 'ต้องสั่งซื้อ',
      'PR/PO': it.orderRef, 'ตำแหน่งจัดเก็บ': it.location
    })) }]).catch((e) => toast(esc(e.message), 'err'));
  }
  function exportMoves(rows) {
    if (!rows.length) return toast('ไม่มีข้อมูล', 'err');
    return SK.exportXlsx(`stock-moves-${MFN.OT.today()}.xlsx`, [{ name: 'ประวัติเบิก-รับ', widths: [20, 14, 12, 36, 10, 10, 8, 14, 32, 28, 20, 14, 20], rows: rows.map((m) => ({
      'วันที่เวลา': dt(m.at), 'ประเภท': SK.kinds[m.kind].th, 'รหัส': m.itemCode, 'ชื่ออะไหล่': m.itemName, 'จำนวน': m.qtyChange, 'คงเหลือหลังทำรายการ': m.qtyAfter, 'หน่วย': m.unit,
      'ใช้กับ': m.refType ? SK.refTypes[m.refType] : '', 'รายละเอียดงาน': m.refLabel, 'หมายเหตุ': m.note, 'ผู้ทำรายการ': m.byName,
      'รับทราบ': m.ackStatus === 'PENDING' ? 'รอรับทราบ' : m.ackStatus === 'ACK' ? 'รับทราบแล้ว' : '', 'ผู้รับทราบ': m.ackBy
    })) }]).catch((e) => toast(esc(e.message), 'err'));
  }

  // ---------- สรุปบนหน้าภาพรวม ----------
  MFN.views.stockSummary = async function () {
    if (!api.stockAlertCounts || !SK.can('view', role())) return '';
    const c = await api.stockAlertCounts();
    return `<div class="card pm-sum" style="margin-bottom:16px"><div class="card-head"><h2>สต็อกอะไหล่</h2><a href="#/stock">ไปหน้าสต็อก</a></div>
      <div class="pm-sum-row">
        <a href="#/stock?tab=reorder" class="${c.needOrder ? 'bad' : ''}"><b>${c.needOrder || 0}</b><span>ต่ำกว่า Min ต้องสั่งซื้อ</span></a>
        <a href="#/stock?tab=reorder&f=ordered"><b>${c.ordered || 0}</b><span>สั่งซื้อแล้ว รอรับ</span></a>
        <a href="#/stock?tab=moves&f=pending"><b>${c.pending || 0}</b><span>เบิก รอหัวหน้ารับทราบ</span></a></div></div>`;
  };
})();

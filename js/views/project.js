// หน้าระบบ Project Management (#/project): Dashboard รายปี, รายการโครงการ, หน้ารายละเอียด (ขั้นตอน/Tracking, Spec./TOR/MOU, งบประมาณ/งวดจ่าย, รูป, บันทึกความคืบหน้า)
(function () {
  const R = MFN.PRJ;
  const api = MFN.api;
  const st = MFN.state;
  const C = MFN.charts;
  const { esc, fmt, toast, modal } = MFN.ui;
  const user = () => st.user;
  const roleName = (r) => (MFN.Status.roles[r] || r);

  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const d2 = (s) => { if (!s) return '–'; const d = R.parse(s); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getFullYear() + 543).slice(2)}`; };
  const baht = (n) => Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 0 });
  const pct1 = (n) => (Math.round(Number(n || 0) * 10) / 10).toLocaleString('th-TH', { maximumFractionDigits: 1 }) + '%';
  const badge = (o, plain) => (o ? `<span class="badge ${plain ? 'plain ' : ''}tone-${o.tone}">${esc(o.th)}</span>` : '');
  const healthBadge = (p, sm) => (p.status === 'ACTIVE' ? badge(R.health[sm.health]) : badge(R.status[p.status]));

  // รายชื่อผู้ใช้ฝ่ายซ่อมบำรุง (id → { userId, name, role }) สำหรับผู้รับผิดชอบ/ทีมงาน และตรวจสิทธิ์
  let PEOPLE = null;
  async function people() {
    if (!PEOPLE) { try { PEOPLE = new Map((await api.listProjectPeople()).map((x) => [x.id, x])); } catch (e) { PEOPLE = new Map(); } }
    return PEOPLE;
  }
  const canEdit = (p) => R.canEdit(p, user(), PEOPLE);
  const canEditMoney = (p) => R.canEditMoney(p, user(), PEOPLE);
  const seeMoney = () => R.canSeeMoney(user());

  // แถบความคืบหน้า แผน vs จริง
  const progress = (sm, big) => `<div class="prj-prog ${big ? 'big' : ''}" title="ตามแผน ${pct1(sm.plan)} · ทำได้จริง ${pct1(sm.actual)}">
      <div class="prj-bar"><i class="plan" style="width:${Math.min(100, sm.plan)}%"></i><i class="act ${sm.actual + 10 < sm.plan ? 'behind' : ''}" style="width:${Math.min(100, sm.actual)}%"></i></div>
      <div class="prj-prog-txt"><span>จริง <b>${pct1(sm.actual)}</b></span><span class="muted">แผน ${pct1(sm.plan)}</span></div></div>`;

  // ---------- กราฟ Gantt (HTML) ----------
  // rows: [{ label, sub, href, plan: [s, e], act: [s, e], open: true = ยังไม่เสร็จ (แท่งจริงยาวถึงวันนี้), tone }]
  function gantt(rows, from, to, labelHead) {
    const total = R.days(from, to) + 1;
    const pos = (d) => Math.max(0, Math.min(100, (R.days(from, d) / total) * 100));
    const bar = (s, e, cls, title) => {
      if (!s || !e || e < from || s > to) return '';
      const l = pos(s < from ? from : s), r = pos(R.ymd(new Date(R.parse(e > to ? to : e).getTime() + 864e5)));
      return `<span class="${cls}" style="left:${l}%;width:${Math.max(0.6, r - l)}%" title="${esc(title)}"></span>`;
    };
    // หัวตาราง: เดือน
    const months = [], lines = [];
    for (let d = R.parse(from.slice(0, 8) + '01'); R.ymd(d) <= to; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      const s = R.ymd(d) < from ? from : R.ymd(d), e = R.ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
      const l = pos(s), r = pos(R.ymd(new Date(R.parse(e > to ? to : e).getTime() + 864e5)));
      months.push(`<span style="left:${l}%;width:${r - l}%" title="${MONTHS[d.getMonth()]} ${d.getFullYear() + 543}"><b class="g-mf">${MONTHS[d.getMonth()]}</b><b class="g-mn">${d.getMonth() + 1}</b>${d.getMonth() === 0 || months.length === 0 ? `<small class="g-y"> ${String(d.getFullYear() + 543).slice(2)}</small>` : ''}</span>`);
      if (l > 0) lines.push(`<i class="g-mline" style="left:${l}%"></i>`);
    }
    const grid = lines.join('');
    const t = R.today();
    const todayLine = t >= from && t <= to ? `<i class="g-today" style="left:${pos(t)}%" title="วันนี้ ${d2(t)}"></i>` : '';
    return `<div class="gantt" role="table" aria-label="กราฟ Gantt แผน vs จริง">
      <div class="g-row g-head" role="row"><div class="g-label" role="columnheader">${esc(labelHead || '')}</div><div class="g-track" role="columnheader">${months.join('')}</div></div>
      ${rows.map((r) => `<${r.href ? `a href="${esc(r.href)}"` : 'div'} class="g-row" role="row">
        <div class="g-label" role="cell"><b>${esc(r.label)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</div>
        <div class="g-track" role="cell">${grid}
          ${bar(r.plan[0], r.plan[1], 'g-plan', `แผน ${d2(r.plan[0])} – ${d2(r.plan[1])}`)}
          ${bar(r.act[0], r.act[1] || (r.open && r.act[0] ? (t < r.act[0] ? r.act[0] : t) : ''), 'g-act tone-' + (r.tone || 'blue') + (r.open ? ' open' : ''),
            `จริง ${d2(r.act[0])} – ${r.act[1] ? d2(r.act[1]) : 'ยังไม่เสร็จ'}`)}
          ${todayLine}</div></${r.href ? 'a' : 'div'}>`).join('')}
      <div class="g-legend"><span><i class="g-plan"></i>แผน</span><span><i class="g-act tone-blue"></i>ทำจริง</span><span><i class="g-today-key"></i>วันนี้</span></div>
    </div>`;
  }
  MFN.gantt = gantt;   // ใช้ร่วมกับหน้าการจัดการพลังงาน (Timeline กิจกรรม)

  // ============ Export Excel ============
  // ใช้ตัวส่งออกเดียวกับระบบสต็อก (SheetJS) · วันที่ส่งเป็น Date → Excel กรอง/เรียงตามวันได้
  const xd = (s) => (s ? R.parse(s) : '');
  const xdt = (s) => (s ? new Date(s) : '');
  const xn = (v) => Math.round(R.num(v) * 100) / 100;
  const fileSafe = (s) => String(s).replace(/[\\/:*?"<>|]/g, '-').slice(0, 80);
  const statusTh = (p, sm) => (p.status === 'ACTIVE' && sm.health ? R.health[sm.health].th : R.status[p.status].th);
  // แต่ละส่วนของโครงการ → แผ่นงาน (sheet) · keys: info, stages, spec, money, log
  function projectSheets(p, keys) {
    const sm = R.summary(p), t = R.today(), out = [];
    const want = (k) => keys.includes(k);
    if (want('info')) {
      const c = p.contractor || {};
      const kv = [['เลขที่โครงการ', p.code], ['ชื่อโครงการ', p.name], ['ปี (ค.ศ.)', p.year], ['ประเภท', R.types[p.type] || p.type], ['สถานะ', R.status[p.status].th],
        ['สุขภาพกำหนดการ', p.status === 'ACTIVE' && sm.health ? R.health[sm.health].th : '-'], ['ความสำคัญ', R.priorities[p.priority].th], ['ผู้รับผิดชอบ', p.ownerName],
        ['ทีมงาน', (p.team || []).map((x) => x.name).join(', ')], ['สถานที่ / พื้นที่', p.location], ['เครื่องจักร / ไลน์', p.machine], ['วัตถุประสงค์', p.objective],
        ['รายละเอียดการทำโครงการ', p.description], ['ผู้รับเหมา', c.company || ''], ['ผู้ติดต่อ', c.contact || ''], ['โทร', c.phone || ''], ['อีเมล', c.email || ''],
        ['ความคืบหน้าจริง (%)', sm.actual], ['ตามแผน ณ วันที่ Export (%)', sm.plan], ['ขั้นตอนตอนนี้', p.status === 'DONE' ? 'ปิดโครงการแล้ว' : sm.current ? sm.current.name : 'ทุกขั้นตอนเสร็จแล้ว'],
        ['เริ่ม (แผน)', xd(sm.span.planStart)], ['เสร็จ (แผน)', xd(sm.span.planEnd)], ['เริ่ม (จริง)', xd(sm.span.actStart)], ['เสร็จ (จริง)', xd(sm.span.actEnd)],
        ['ช้ากว่าแผน (วัน)', sm.endDelay > 0 ? sm.endDelay : 0], ['ผู้สร้าง', p.createdByName], ['วันที่สร้าง', xdt(p.createdAt)], ['Export เมื่อ', new Date()]];
      out.push({ name: 'ข้อมูลโครงการ', rows: kv.map(([k, v]) => ({ 'หัวข้อ': k, 'ข้อมูล': v == null ? '' : v })), widths: [28, 80] });
    }
    if (want('stages')) {
      out.push({ name: 'ขั้นตอน Plan vs Actual', widths: [7, 32, 11, 13, 13, 13, 13, 14, 22, 15, 36], rows: (p.stages || []).map((s, i) => ({
        'ลำดับ': i + 1, 'ขั้นตอน': s.name, 'น้ำหนัก (%)': xn(s.weight), 'เริ่ม (แผน)': xd(s.planStart), 'เสร็จ (แผน)': xd(s.planEnd), 'เริ่ม (จริง)': xd(s.actStart), 'เสร็จ (จริง)': xd(s.actEnd),
        'ความคืบหน้า (%)': R.stagePct(s), 'สถานะ': R.stageStates[R.stageState(s, t)].th, 'ช้ากว่าแผน (วัน)': R.stageDelay(s, t) > 0 ? R.stageDelay(s, t) : 0, 'หมายเหตุ': s.note || '' })) });
    }
    if (want('spec')) {
      const lines = (k, label) => String(p[k] || '').split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim())
        .map((l) => ({ 'ส่วน': label, 'ระดับ': Math.floor((l.match(/^ */)[0].length) / 3) + 1, 'หัวข้อ / รายละเอียด': l.trim() }));
      out.push({ name: 'Spec. & เงื่อนไข', widths: [26, 7, 100], rows: lines('specText', 'Spec. เครื่องจักร / ข้อกำหนด').concat(lines('termsText', 'เงื่อนไข MOU / TOR')) });
      out.push({ name: 'เอกสารแนบ', widths: [20, 50, 10, 22, 18], rows: (p.docs || []).map((d) => ({
        'ประเภท': R.docKinds[d.kind || 'OTHER'], 'ชื่อไฟล์': d.name, 'ขนาด (KB)': d.size ? Math.round(d.size / 1024) : '', 'แนบโดย': d.by || '', 'วันที่แนบ': xdt(d.at) })) });
    }
    if (want('money') && p.finance) {
      const f = p.finance, mm = R.money(f);
      out.push({ name: 'งบประมาณ', widths: [34, 18], rows: [['งบประมาณที่อนุมัติ', mm.budget], ['มูลค่าสัญญาผู้รับเหมา', mm.contract], ['ค่าใช้จ่ายอื่น (แผน)', mm.otherPlan],
        ['แผนค่าใช้จ่ายรวม', mm.planCost], ['จ่ายตามงวดแล้ว', mm.paid], ['ค่าใช้จ่ายอื่น (จริง)', mm.otherAct], ['ใช้จริงรวม', mm.actual], ['งบคงเหลือ', mm.remain],
        ['% ใช้ไปแล้ว', mm.budget ? Math.round((mm.actual / mm.budget) * 1000) / 10 : '']].map(([k, v]) => ({ 'รายการ': k, 'จำนวนเงิน (บาท)': v })) });
      out.push({ name: 'งวดการจ่ายเงิน', widths: [6, 34, 8, 16, 13, 16, 13, 16, 16], rows: (f.payments || []).map((x) => ({
        'งวด': x.no, 'เงื่อนไขการจ่าย': x.term || '', '%': xn(x.pct), 'จำนวนเงิน (บาท)': xn(x.amount), 'กำหนดจ่าย': xd(x.planDate), 'สถานะ': R.payStatus[R.payState(x, t)].th,
        'วันที่จ่ายจริง': xd(x.paidDate), 'เลข PO': x.poNo || '', 'เลขใบแจ้งหนี้': x.invoiceNo || '' })) });
      out.push({ name: 'ค่าใช้จ่ายอื่น', widths: [40, 16, 16, 16], rows: (f.costs || []).map((x) => ({
        'รายการ': x.name, 'แผน (บาท)': xn(x.plan), 'จริง (บาท)': xn(x.actual), 'ส่วนต่าง (บาท)': xn(R.num(x.actual) - R.num(x.plan)) })) });
    }
    if (want('log')) {
      out.push({ name: 'บันทึกความคืบหน้า', widths: [18, 22, 50, 70], rows: [...(p.updates || [])].reverse().map((u) => ({
        'วันเวลา': xdt(u.at), 'โดย': u.by, 'หัวข้อ': u.text.split('\n')[0], 'รายละเอียด': u.text.split('\n').slice(1).join('\n') })) });
    }
    return out;
  }
  const TAB_KEYS = { overview: ['info'], stages: ['stages'], spec: ['spec'], money: ['money'], log: ['log'] };
  async function exportProject(p, keys, label) {
    try { await MFN.STOCK.exportXlsx(fileSafe(`${p.code} ${label}`) + '.xlsx', projectSheets(p, keys)); }
    catch (ex) { toast('Export ไม่สำเร็จ: ' + esc(ex.message), 'err'); }
  }
  // ทุกโครงการในปี: สรุป 1 แถวต่อโครงการ + ขั้นตอนทุกโครงการ (+ งวดจ่าย สำหรับหัวหน้างานขึ้นไป)
  async function exportYear(rows, y) {
    const t = R.today(), money = seeMoney();
    const sum = rows.map((p) => {
      const sm = R.summary(p, t), mm = R.money(p.finance);
      const r = { 'เลขที่': p.code, 'ชื่อโครงการ': p.name, 'ปี': p.year, 'ประเภท': R.types[p.type] || p.type, 'สถานะ': statusTh(p, sm), 'ความสำคัญ': R.priorities[p.priority].th,
        'ผู้รับผิดชอบ': p.ownerName, 'ทีมงาน': (p.team || []).map((x) => x.name).join(', '), 'ขั้นตอนตอนนี้': p.status === 'DONE' ? 'ปิดโครงการแล้ว' : sm.current ? sm.current.name : 'ทุกขั้นตอนเสร็จแล้ว',
        'ความคืบหน้าจริง (%)': sm.actual, 'ตามแผน (%)': sm.plan, 'เริ่ม (แผน)': xd(sm.span.planStart), 'เสร็จ (แผน)': xd(sm.span.planEnd), 'เริ่ม (จริง)': xd(sm.span.actStart),
        'เสร็จ (จริง)': xd(sm.span.actEnd), 'ช้ากว่าแผน (วัน)': sm.endDelay > 0 ? sm.endDelay : 0, 'ผู้รับเหมา': (p.contractor || {}).company || '' };
      if (money) Object.assign(r, { 'งบประมาณ (บาท)': mm ? mm.budget : '', 'แผนค่าใช้จ่าย (บาท)': mm ? mm.planCost : '', 'ใช้จริง (บาท)': mm ? mm.actual : '', 'งบคงเหลือ (บาท)': mm ? mm.remain : '' });
      return r;
    });
    const stages = rows.flatMap((p) => (p.stages || []).map((s, i) => ({ 'เลขที่': p.code, 'โครงการ': p.name, 'ลำดับ': i + 1, 'ขั้นตอน': s.name, 'น้ำหนัก (%)': xn(s.weight),
      'เริ่ม (แผน)': xd(s.planStart), 'เสร็จ (แผน)': xd(s.planEnd), 'เริ่ม (จริง)': xd(s.actStart), 'เสร็จ (จริง)': xd(s.actEnd), 'ความคืบหน้า (%)': R.stagePct(s),
      'สถานะ': R.stageStates[R.stageState(s, t)].th, 'ช้ากว่าแผน (วัน)': R.stageDelay(s, t) > 0 ? R.stageDelay(s, t) : 0 })));
    const sheets = [{ name: 'สรุปโครงการ', rows: sum, widths: [15, 40, 7, 24, 16, 10, 20, 28, 26, 12, 11, 12, 12, 12, 12, 11, 28, 15, 15, 15, 15] },
      { name: 'ขั้นตอนทุกโครงการ', rows: stages, widths: [15, 36, 7, 30, 10, 12, 12, 12, 12, 12, 20, 12] }];
    if (money) {
      sheets.push({ name: 'งวดจ่ายทุกโครงการ', widths: [15, 36, 6, 32, 16, 13, 16, 13, 16], rows: rows.flatMap((p) => (p.finance ? p.finance.payments : []).map((x) => ({
        'เลขที่': p.code, 'โครงการ': p.name, 'งวด': x.no, 'เงื่อนไขการจ่าย': x.term || '', 'จำนวนเงิน (บาท)': xn(x.amount), 'กำหนดจ่าย': xd(x.planDate),
        'สถานะ': R.payStatus[R.payState(x, t)].th, 'วันที่จ่ายจริง': xd(x.paidDate), 'เลข PO': x.poNo || '' }))) });
    }
    try { await MFN.STOCK.exportXlsx(`โครงการ ${y === 'all' ? 'ทุกปี' : 'ปี ' + (y + 543)}.xlsx`, sheets); }
    catch (ex) { toast('Export ไม่สำเร็จ: ' + esc(ex.message), 'err'); }
  }

  // ============ หน้าหลัก: Dashboard / รายการ ============
  const TABS = [['dash', 'Dashboard'], ['list', 'รายการโครงการ']];
  const listFilter = { q: '', status: '', type: '', owner: '' };
  MFN.views.project = async function (view, parts, query) {
    if (parts[1]) return detailPage(view, parts[1], query);
    const tab = TABS.some((t) => t[0] === query.get('tab')) ? query.get('tab') : 'dash';
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const [list] = await Promise.all([api.listProjects(), people()]);
    if (!live()) return;
    const thisYear = new Date().getFullYear();
    const years = [...new Set(list.map((p) => p.year).concat(thisYear))].sort((a, b) => b - a);
    const y = query.get('y') === 'all' ? 'all' : Number(query.get('y')) || thisYear;
    const rows = list.filter((p) => y === 'all' || p.year === y);
    view.innerHTML = `
      <div class="page-head"><div><h1>โครงการ (Project Management)</h1>
        <p class="muted">ติดตามโครงการของฝ่ายซ่อมบำรุง: ขั้นตอน แผน vs จริง${seeMoney() ? ' งบประมาณ งวดจ่าย' : ''} Spec. / TOR / MOU</p></div>
        <div class="prj-head-tools"><label class="flt"><span>ปี</span><select id="pjYear">${['all'].concat(years).map((v) =>
          `<option value="${v}" ${String(v) === String(y) ? 'selected' : ''}>${v === 'all' ? 'ทุกปี' : 'ปี ' + (v + 543) + ' (' + v + ')'}</option>`).join('')}</select></label>
        <button type="button" class="btn" id="pjXl" title="ส่งออกโครงการทั้งหมดในปีที่เลือก">⬇ Excel</button>
        ${R.canCreate(user()) ? '<button type="button" class="btn primary" id="pjNew">+ สร้างโครงการ</button>' : ''}</div></div>
      ${(() => { // Admin: คำขอลบโครงการที่รออนุมัติ (ทุกปี)
        const req = R.canDelete(user()) ? list.filter((p) => p.deleteRequest) : [];
        return req.length ? `<div class="card prj-del-req"><b>🗑 คำขอลบโครงการรอคุณอนุมัติ ${req.length} รายการ</b>
          <ul class="prj-del-list">${req.map((p) => `<li><a href="#/project/${esc(p.id)}">${esc(p.code)} · ${esc(p.name)}</a>
            <span class="row-sub">— ${esc(p.deleteRequest.byName || '-')}: ${esc(p.deleteRequest.reason || '')}</span></li>`).join('')}</ul></div>` : '';
      })()}
      <div class="pm-tabs seg" role="tablist" aria-label="มุมมองโครงการ">${TABS.map(([k, t]) =>
        `<button type="button" role="tab" data-tab="${k}" aria-pressed="${k === tab}" aria-selected="${k === tab}">${t}</button>`).join('')}</div>
      <div id="pjBox"></div>`;
    const go = (t, yy) => { location.hash = `#/project?tab=${t}&y=${yy}`; };
    view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab, y)));
    document.getElementById('pjYear').onchange = (e) => go(tab, e.target.value);
    const nb = document.getElementById('pjNew');
    if (nb) nb.onclick = () => createModal(y === 'all' ? thisYear : y);
    document.getElementById('pjXl').onclick = () => (rows.length ? exportYear(rows, y) : toast('ไม่มีโครงการในปีนี้', 'err'));
    const box = document.getElementById('pjBox');
    if (tab === 'list') tabList(box, rows);
    else tabDash(box, rows, y);
  };

  // ---------- Dashboard รายปี ----------
  function tabDash(box, rows, y) {
    if (!rows.length) {
      box.innerHTML = `<div class="card empty">ยังไม่มีโครงการ${y === 'all' ? '' : 'ในปี ' + (y + 543)}${R.canCreate(user()) ? ' — กด "+ สร้างโครงการ" เพื่อเริ่ม' : ''}</div>`;
      return;
    }
    const t = R.today();
    const S = rows.map((p) => ({ p, sm: R.summary(p, t), m: R.money(p.finance) }));
    const active = S.filter((x) => x.p.status === 'ACTIVE');
    const cnt = (h) => active.filter((x) => x.sm.health === h).length;
    const avg = (f) => (active.length ? active.reduce((a, x) => a + f(x), 0) / active.length : 0);
    const money = seeMoney();
    const M = S.filter((x) => x.m);
    const sum = (f) => M.reduce((a, x) => a + f(x.m), 0);
    // งวดจ่ายที่ถึงกำหนดภายใน 30 วัน / เลยกำหนด
    const dues = money ? S.flatMap((x) => (x.p.finance ? x.p.finance.payments : []).map((pay) => ({ p: x.p, pay, s: R.payState(pay, t) })))
      .filter((d) => ['DUE', 'OVERDUE', 'INVOICED'].includes(d.s)).sort((a, b) => (a.pay.planDate || '9').localeCompare(b.pay.planDate || '9')) : [];
    // ขอบเขต Gantt: ทั้งปี (หรือช่วงของทุกโครงการเมื่อเลือกทุกปี)
    let from = y === 'all' ? '' : `${y}-01-01`, to = y === 'all' ? '' : `${y}-12-31`;
    if (y === 'all') {
      const ds = S.flatMap((x) => [x.sm.span.planStart, x.sm.span.planEnd, x.sm.span.actStart, x.sm.span.actEnd]).filter(Boolean).sort();
      from = ds.length ? ds[0].slice(0, 8) + '01' : `${new Date().getFullYear()}-01-01`;
      const last = ds.length ? R.parse(ds[ds.length - 1]) : new Date(new Date().getFullYear(), 11, 31);
      to = R.ymd(new Date(last.getFullYear(), last.getMonth() + 1, 0));
    }
    const gRows = S.filter((x) => x.sm.span.planStart || x.sm.span.actStart).sort((a, b) => (a.sm.span.planStart || a.sm.span.actStart).localeCompare(b.sm.span.planStart || b.sm.span.actStart))
      .map((x) => ({ label: x.p.name, sub: `${x.p.code} · ${x.p.ownerName || '-'} · ${x.p.status === 'ACTIVE' ? R.health[x.sm.health].th : R.status[x.p.status].th} · จริง ${pct1(x.sm.actual)}`,
        href: '#/project/' + x.p.id, plan: [x.sm.span.planStart, x.sm.span.planEnd], act: [x.sm.span.actStart, x.sm.span.actEnd],
        open: x.p.status === 'ACTIVE' && !x.sm.span.actEnd, tone: x.p.status === 'ACTIVE' ? R.health[x.sm.health].tone : R.status[x.p.status].tone }));
    // อยู่ขั้นไหน (เฉพาะที่กำลังดำเนินการ)
    const stageCount = new Map();
    active.forEach((x) => { const k = x.sm.current ? x.sm.current.name : 'ทุกขั้นตอนเสร็จแล้ว'; stageCount.set(k, (stageCount.get(k) || 0) + 1); });
    const byStage = [...stageCount].map(([label, count]) => ({ label, count, share: (count / active.length) * 100 }));
    const groupBy = (keyOf, labelOf) => {
      const m = new Map();
      S.forEach((x) => { const k = keyOf(x.p); const g = m.get(k) || { label: labelOf(x.p), count: 0, budget: 0, act: 0, n: 0 }; g.count++; g.budget += x.m ? x.m.budget : 0; g.act += x.sm.actual; g.n++; m.set(k, g); });
      return [...m.values()].sort((a, b) => b.count - a.count || b.budget - a.budget);
    };
    const byType = groupBy((p) => p.type, (p) => R.types[p.type] || p.type);
    const byOwner = groupBy((p) => p.ownerId || p.ownerName || '-', (p) => p.ownerName || 'ยังไม่ระบุ');
    const share = (a, n) => a.map((g) => Object.assign({}, g, { share: (g.count / n) * 100 }));
    const UNIT = { val: (v) => v + ' โครงการ', what: 'จำนวน', tipVal: (v) => v + ' โครงการ' };

    box.innerHTML = `
      <div class="kpis kpis-5">
        <a class="card kpi" href="#/project?tab=list&y=${y}"><div class="label">โครงการทั้งหมด</div><div class="value">${S.length}</div><div class="kpi-sub">${y === 'all' ? 'ทุกปี' : 'ปี ' + (y + 543)}</div></a>
        <div class="card kpi"><div class="label">กำลังดำเนินการ</div><div class="value">${active.length}</div>
          <div class="kpi-sub"><span class="good">ตามแผน ${cnt('ON_TRACK')}</span> · <span class="warn-t">เสี่ยง ${cnt('AT_RISK')}</span> · <span class="bad">ล่าช้า ${cnt('LATE')}</span></div></div>
        <div class="card kpi"><div class="label">ความคืบหน้าเฉลี่ย (ที่กำลังทำ)</div><div class="value">${pct1(avg((x) => x.sm.actual))}</div><div class="kpi-sub">ตามแผนควรได้ ${pct1(avg((x) => x.sm.plan))}</div></div>
        <div class="card kpi"><div class="label">เสร็จสิ้น</div><div class="value">${S.filter((x) => x.p.status === 'DONE').length}</div>
          <div class="kpi-sub">${S.filter((x) => x.p.status === 'DONE' && (x.sm.endDelay || 0) <= 0).length} โครงการเสร็จตามกำหนด</div></div>
        <div class="card kpi"><div class="label">ระงับ / ยกเลิก</div><div class="value">${S.filter((x) => ['ON_HOLD', 'CANCELLED'].includes(x.p.status)).length}</div>
          <div class="kpi-sub">ระงับ ${S.filter((x) => x.p.status === 'ON_HOLD').length} · ยกเลิก ${S.filter((x) => x.p.status === 'CANCELLED').length}</div></div>
      </div>
      ${money ? `<div class="kpis kpis-4 prj-money-kpis">
        <div class="card kpi"><div class="label">งบประมาณรวม</div><div class="value">${baht(sum((m) => m.budget))} <span class="value-of">฿</span></div><div class="kpi-sub">${M.length} โครงการที่ใส่งบแล้ว</div></div>
        <div class="card kpi"><div class="label">ใช้จริงแล้ว</div><div class="value">${baht(sum((m) => m.actual))} <span class="value-of">฿</span></div>
          <div class="kpi-sub">${sum((m) => m.budget) ? pct1((sum((m) => m.actual) / sum((m) => m.budget)) * 100) + ' ของงบ' : '–'}</div></div>
        <div class="card kpi"><div class="label">งบคงเหลือ</div><div class="value ${sum((m) => m.remain) < 0 ? 'alert' : ''}">${baht(sum((m) => m.remain))} <span class="value-of">฿</span></div>
          <div class="kpi-sub">${M.filter((x) => x.m.overBudget).length ? `<span class="bad">${M.filter((x) => x.m.overBudget).length} โครงการแผนค่าใช้จ่ายเกินงบ</span>` : 'ไม่มีโครงการเกินงบ'}</div></div>
        <div class="card kpi"><div class="label">งวดจ่ายที่ถึงกำหนด (30 วัน)</div><div class="value ${dues.some((d) => d.s === 'OVERDUE') ? 'alert' : ''}">${dues.length} <span class="value-of">งวด</span></div>
          <div class="kpi-sub">${baht(dues.reduce((a, d) => a + R.num(d.pay.amount), 0))} ฿ · เลยกำหนด ${dues.filter((d) => d.s === 'OVERDUE').length}</div></div>
      </div>` : ''}

      <section class="card" style="margin-bottom:16px"><div class="card-head wrap"><h2>Timeline ${y === 'all' ? 'ทุกโครงการ' : 'ปี ' + (y + 543)}</h2>
        <span class="muted" style="font-size:13px">แท่งจาง = แผน · แท่งสี = ทำจริง (สีตามสถานะ) · เส้นแดง = วันนี้ · คลิกเพื่อเปิดโครงการ</span></div>
        <div class="card-pad">${gRows.length ? gantt(gRows, from, to, 'โครงการ') : '<div class="empty">ยังไม่มีโครงการที่ใส่วันที่ตามแผน</div>'}</div></section>

      <div class="grid prj-grid-2" style="margin-bottom:16px">
        <section class="card"><div class="card-head"><h2>โครงการที่กำลังทำ อยู่ขั้นไหน</h2></div><div class="card-pad prj-chart" id="pjStage">${byStage.length ? '' : '<div class="empty">ไม่มีโครงการที่กำลังดำเนินการ</div>'}</div></section>
        <section class="card"><div class="card-head"><h2>แยกตามประเภท</h2></div><div class="card-pad prj-chart" id="pjType"></div>
          ${money ? `<div style="overflow-x:auto"><table class="num-table"><thead><tr><th>ประเภท</th><th class="n">โครงการ</th><th class="n">งบประมาณ (฿)</th></tr></thead>
            <tbody>${byType.map((g) => `<tr><td>${esc(g.label)}</td><td class="n">${g.count}</td><td class="n">${baht(g.budget)}</td></tr>`).join('')}</tbody></table></div>` : ''}</section>
      </div>
      <section class="card" style="margin-bottom:16px"><div class="card-head"><h2>แยกตามผู้รับผิดชอบ</h2></div>
        <div style="overflow-x:auto"><table class="num-table wide prj-owner-t"><thead><tr><th>ผู้รับผิดชอบ</th><th class="n">โครงการ</th><th class="n">ความคืบหน้าเฉลี่ย</th>${money ? '<th class="n">งบประมาณ (฿)</th>' : ''}</tr></thead>
          <tbody>${byOwner.map((g) => `<tr><td>${esc(g.label)}</td><td class="n">${g.count}</td><td class="n">${pct1(g.act / g.n)}</td>${money ? `<td class="n">${baht(g.budget)}</td>` : ''}</tr>`).join('')}</tbody></table></div></section>
      ${money && dues.length ? `<section class="card" style="margin-bottom:16px"><div class="card-head"><h2>งวดจ่ายที่ต้องติดตาม</h2><span class="muted" style="font-size:13px">ถึงกำหนดใน 30 วัน / วางบิลแล้ว / เลยกำหนด</span></div>
        <div style="overflow-x:auto"><table class="ot-table"><thead><tr><th>กำหนดจ่าย</th><th>โครงการ</th><th>งวด</th><th class="n">จำนวนเงิน (฿)</th><th>สถานะ</th></tr></thead>
          <tbody>${dues.map((d) => `<tr data-href="#/project/${esc(d.p.id)}?t=money"><td>${d2(d.pay.planDate)}</td><td><b>${esc(d.p.name)}</b><div class="row-sub mono">${esc(d.p.code)}</div></td>
            <td>งวดที่ ${esc(d.pay.no)} · ${esc(d.pay.term || '')}</td><td class="n">${baht(d.pay.amount)}</td><td>${badge(R.payStatus[d.s])}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
    box.querySelectorAll('tr[data-href]').forEach((tr) => tr.addEventListener('click', () => { location.hash = tr.dataset.href; }));
    const paint = () => {
      const a = document.getElementById('pjStage'), b = document.getElementById('pjType');
      if (a && byStage.length) a.innerHTML = C.hbar(byStage, a.clientWidth - 32, UNIT);
      if (b) b.innerHTML = C.hbar(share(byType, S.length), b.clientWidth - 32, UNIT);
    };
    paint();
    MFN.ui.onResize = paint;
  }

  // ---------- รายการโครงการ ----------
  function tabList(box, rows) {
    const F = listFilter;
    const owners = [...new Map(rows.map((p) => [p.ownerId || p.ownerName, p.ownerName || 'ยังไม่ระบุ'])).entries()];
    box.innerHTML = `<div class="card">
      <div class="filters"><input type="search" id="pq" placeholder="ค้นหา เลขที่ / ชื่อโครงการ / เครื่องจักร / ผู้รับเหมา" value="${esc(F.q)}">
        <select id="pst" aria-label="สถานะ"><option value="">ทุกสถานะ</option>${Object.entries(R.status).map(([k, v]) => `<option value="${k}" ${F.status === k ? 'selected' : ''}>${esc(v.th)}</option>`).join('')}
          <option value="LATE" ${F.status === 'LATE' ? 'selected' : ''}>— ล่าช้า / เสี่ยงล่าช้า</option></select>
        <select id="pty" aria-label="ประเภท"><option value="">ทุกประเภท</option>${Object.entries(R.types).map(([k, v]) => `<option value="${k}" ${F.type === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
        <select id="pow" aria-label="ผู้รับผิดชอบ"><option value="">ผู้รับผิดชอบทุกคน</option>${owners.map(([k, n]) => `<option value="${esc(k || '')}" ${F.owner === (k || '') ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      <div id="pjList"></div></div>`;
    const t = R.today();
    const draw = () => {
      const q = F.q.toLowerCase();
      const shown = rows.map((p) => ({ p, sm: R.summary(p, t) })).filter(({ p, sm }) =>
        (!F.status || (F.status === 'LATE' ? p.status === 'ACTIVE' && ['LATE', 'AT_RISK'].includes(sm.health) : p.status === F.status))
        && (!F.type || p.type === F.type) && (!F.owner || (p.ownerId || p.ownerName) === F.owner)
        && (!q || [p.code, p.name, p.machine, p.location, (p.contractor || {}).company, p.ownerName].join(' ').toLowerCase().includes(q)));
      document.getElementById('pjList').innerHTML = shown.length ? `<div class="prj-list">${shown.map(({ p, sm }) => `
        <a class="prj-item" href="#/project/${esc(p.id)}">
          <div class="prj-item-main"><div class="row-sub mono">${esc(p.code)} · ${esc(R.types[p.type] || p.type)}</div>
            <div class="row-title">${esc(p.name)}</div>
            <div class="row-sub">ผู้รับผิดชอบ: ${esc(p.ownerName || '–')}${p.machine ? ' · ' + esc(p.machine) : ''}</div></div>
          <div class="prj-item-stage"><small>ขั้นตอนตอนนี้</small><b>${esc(p.status === 'DONE' ? 'ปิดโครงการแล้ว' : sm.current ? sm.current.name : 'ทุกขั้นตอนเสร็จแล้ว')}</b>
            <small>กำหนดเสร็จ ${d2(sm.span.planEnd)}${sm.endDelay > 0 ? ` <span class="bad">(ช้า ${sm.endDelay} วัน)</span>` : ''}</small></div>
          <div class="prj-item-prog">${progress(sm)}</div>
          <div class="prj-item-st">${healthBadge(p, sm)}${p.priority === 'HIGH' ? ' ' + badge(R.priorities.HIGH, true) : ''}${p.deleteRequest ? ' <span class="badge plain tone-red">รอลบ</span>' : ''}
            ${p.finance ? `<div class="row-sub">งบ ${baht(p.finance.budget)} ฿</div>` : ''}</div></a>`).join('')}</div>`
        : '<div class="empty">ไม่มีโครงการตามเงื่อนไข</div>';
    };
    document.getElementById('pq').addEventListener('input', (e) => { F.q = e.target.value.trim(); draw(); });
    [['pst', 'status'], ['pty', 'type'], ['pow', 'owner']].forEach(([id, k]) => document.getElementById(id).addEventListener('change', (e) => { F[k] = e.target.value; draw(); }));
    draw();
  }

  // ---------- สร้างโครงการ ----------
  function peopleOptions(sel) {
    return [...PEOPLE.values()].map((x) => `<option value="${esc(x.id)}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)} (${esc(roleName(x.role))})</option>`).join('');
  }
  function createModal(year) {
    const me = [...PEOPLE.values()].find((x) => x.userId === user().userId);
    const m = modal(`<form class="card modal modal-wide" id="pjf" role="dialog" aria-modal="true" aria-labelledby="pjt" novalidate><div class="card-pad form">
      <h2 id="pjt" class="full-row" style="margin:0">สร้างโครงการใหม่</h2>
      <div class="field full"><label for="nName">ชื่อโครงการ <span class="req">*</span></label><input id="nName" maxlength="200" placeholder="เช่น สร้างเครื่องห่อแซนด์วิชอัตโนมัติ ไลน์ 2"></div>
      <div class="field"><label for="nType">ประเภท</label><select id="nType">${Object.entries(R.types).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>
      <div class="field"><label for="nYear">ปีของโครงการ (ค.ศ.)</label><input id="nYear" type="number" min="2020" max="2100" value="${year}"></div>
      <div class="field"><label for="nOwner">ผู้รับผิดชอบโครงการ</label><select id="nOwner"><option value="">— เลือก —</option>${peopleOptions(me ? me.id : '')}</select></div>
      <div class="field"><label for="nPri">ความสำคัญ</label><select id="nPri">${Object.entries(R.priorities).map(([k, v]) => `<option value="${k}" ${k === 'NORMAL' ? 'selected' : ''}>${esc(v.th)}</option>`).join('')}</select></div>
      <div class="field"><label for="nStart">วันเริ่มโครงการ (ตามแผน)</label><input id="nStart" type="date"></div>
      <div class="field"><label for="nEnd">วันเสร็จโครงการ (ตามแผน)</label><input id="nEnd" type="date"></div>
      <div class="field full"><label for="nDesc">รายละเอียดโครงการ</label><textarea id="nDesc" maxlength="4000" style="min-height:80px"></textarea></div>
      <p class="row-sub full-row" style="margin:0">ระบบจะใส่ขั้นตอนมาตรฐาน 8 ขั้นให้ (แก้ไข/เพิ่ม/ลบได้ภายหลัง) — ถ้าใส่วันเริ่ม–เสร็จ ระบบจะกระจายวันตามแผนให้แต่ละขั้นตามน้ำหนักงานโดยอัตโนมัติ</p></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="nOk">สร้างโครงการ</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    $('pjf').onsubmit = async (e) => {
      e.preventDefault();
      const name = $('nName').value.trim();
      if (name.length < 3) { $('nName').focus(); return toast('กรุณาใส่ชื่อโครงการ', 'err'); }
      const s = $('nStart').value, en = $('nEnd').value;
      if (s && en && en < s) { $('nEnd').focus(); return toast('วันเสร็จต้องไม่ก่อนวันเริ่ม', 'err'); }
      const owner = PEOPLE.get($('nOwner').value);
      const stages = R.newStages();
      if (s && en) spreadPlan(stages, s, en);
      const btn = $('nOk'); btn.disabled = true;
      try {
        const p = await api.saveProject({ name, type: $('nType').value, year: Number($('nYear').value) || year, priority: $('nPri').value, status: 'ACTIVE',
          ownerId: owner ? owner.id : null, ownerName: owner ? owner.name : '', description: $('nDesc').value.trim(), stages, startDate: s || null, endDate: en || null,
          updates: [{ at: new Date().toISOString(), by: user().name, text: 'สร้างโครงการ' }] });
        m.close();
        toast(`สร้างโครงการ <b>${esc(p.code)}</b> แล้ว — ใส่รายละเอียดและวันที่ของแต่ละขั้นตอนต่อได้เลย`);
        location.hash = '#/project/' + p.id + '?t=stages';
      } catch (ex) { toast('สร้างโครงการไม่สำเร็จ: ' + esc(ex.message), 'err'); btn.disabled = false; }
    };
  }
  // กระจายวันตามแผนให้ขั้นตอนตามน้ำหนัก (ต่อกันเป็นลำดับ)
  function spreadPlan(stages, s, e) {
    const total = R.days(s, e) + 1, W = stages.reduce((a, x) => a + Math.max(0, R.num(x.weight)), 0) || 1;
    let cur = s, acc = 0;
    stages.forEach((x, i) => {
      acc += Math.max(0, R.num(x.weight));
      const endOff = i === stages.length - 1 ? total - 1 : Math.max(R.days(s, cur), Math.round((acc / W) * total) - 1);
      x.planStart = cur; x.planEnd = R.ymd(new Date(R.parse(s).getTime() + endOff * 864e5));
      cur = R.ymd(new Date(R.parse(x.planEnd).getTime() + 864e5));
      if (cur > e) cur = e;
    });
  }

  // ============ หน้ารายละเอียดโครงการ ============
  const DTABS = [['overview', 'ภาพรวม'], ['stages', 'ขั้นตอน & Tracking'], ['spec', 'Spec. / TOR / MOU'], ['money', 'งบประมาณ & งวดจ่าย'], ['log', 'บันทึกความคืบหน้า']];
  async function detailPage(view, id, query) {
    const live = MFN.app.current();
    if (!view.querySelector('[data-prj="' + id + '"]')) MFN.ui.showLoading(view);
    const [p] = await Promise.all([api.getProject(id), people()]);
    if (!live()) return;
    const tabs = DTABS.filter(([k]) => k !== 'money' || seeMoney());
    let tab = tabs.some((x) => x[0] === query.get('t')) ? query.get('t') : 'overview';
    const sm = R.summary(p);
    const edit = canEdit(p);
    view.innerHTML = `<div data-prj="${esc(p.id)}">
      <div class="back-row"><a class="back" href="#/project?tab=list&y=${p.year}">← กลับไปรายการโครงการ</a><a class="btn sm" href="#/project?tab=dash&y=${p.year}">📊 Dashboard ปี ${p.year + 543}</a></div>
      <div class="page-head"><div><div class="muted mono">${esc(p.code)} · ${esc(R.types[p.type] || p.type)} · ปี ${p.year + 543}</div>
        <div class="detail-title"><h1>${esc(p.name)}</h1>${badge(R.status[p.status])}${p.status === 'ACTIVE' ? ' ' + badge(R.health[sm.health]) : ''}${p.priority !== 'NORMAL' ? ' ' + badge(R.priorities[p.priority], true) : ''}</div>
        <p class="muted">ผู้รับผิดชอบ: ${esc(p.ownerName || '–')}${(p.team || []).length ? ' · ทีม: ' + esc(p.team.map((x) => x.name).join(', ')) : ''}</p></div>
        <div class="prj-head-tools"><button type="button" class="btn" id="pjXlAll" title="ทุกส่วนของโครงการ ในไฟล์เดียว (แยกแผ่นงาน)">⬇ Excel ทั้งโครงการ</button>
          ${edit ? '<button type="button" class="btn" id="pjEdit">✎ แก้ไขข้อมูลโครงการ</button>' : ''}
          ${R.canDelete(user()) ? '<button type="button" class="btn danger" id="pjDel">ลบโครงการ</button>'
            : R.canRequestDelete(p, user(), PEOPLE) && !p.deleteRequest ? '<button type="button" class="btn danger" id="pjDelReq">ขอลบโครงการ</button>' : ''}</div></div>
      ${deleteBanner(p)}
      <div class="card prj-sum">
        <div class="prj-sum-prog">${progress(sm, true)}</div>
        <div><small>ขั้นตอนตอนนี้</small><b>${esc(p.status === 'DONE' ? 'ปิดโครงการแล้ว' : sm.current ? sm.current.name : 'ทุกขั้นตอนเสร็จแล้ว')}</b></div>
        <div><small>ตามแผน</small><b>${d2(sm.span.planStart)} – ${d2(sm.span.planEnd)}</b></div>
        <div><small>ทำจริง</small><b>${sm.span.actStart ? d2(sm.span.actStart) + ' – ' + (sm.span.actEnd ? d2(sm.span.actEnd) : 'ยังไม่เสร็จ') : 'ยังไม่เริ่ม'}</b>
          ${sm.endDelay > 0 ? `<span class="bad">ช้ากว่าแผน ${sm.endDelay} วัน</span>` : sm.endDelay != null && sm.span.actEnd ? '<span class="good">เสร็จตามกำหนด</span>' : ''}</div>
        ${p.finance ? (() => { const mm = R.money(p.finance); return `<div><small>งบประมาณ / ใช้จริง</small><b>${baht(mm.budget)} / ${baht(mm.actual)} ฿</b></div>`; })() : ''}
      </div>
      <div class="pm-tabs seg" role="tablist" aria-label="ส่วนของโครงการ">${tabs.map(([k, t]) =>
        `<button type="button" role="tab" data-dt="${k}" aria-pressed="${k === tab}" aria-selected="${k === tab}">${t}</button>`).join('')}</div>
      <div class="prj-xl-bar"><button type="button" class="btn sm" id="pjXlTab">⬇ Excel</button></div>
      <div id="pjDetail"></div></div>`;
    const box = document.getElementById('pjDetail');
    const show = (k) => {
      tab = k;
      view.querySelectorAll('[data-dt]').forEach((b) => { b.setAttribute('aria-pressed', b.dataset.dt === k); b.setAttribute('aria-selected', b.dataset.dt === k); });
      history.replaceState(null, '', `#/project/${p.id}?t=${k}`);
      MFN.ui.onResize = null;
      ({ overview: secOverview, stages: secStages, spec: secSpec, money: secMoney, log: secLog })[k](box, p, view);
      const label = DTABS.find((x) => x[0] === k)[1];
      const xb = document.getElementById('pjXlTab');
      xb.textContent = `⬇ Excel: ${label}`;
      xb.onclick = () => exportProject(p, TAB_KEYS[k], label.replace(/&/g, 'และ'));
    };
    document.getElementById('pjXlAll').onclick = () => exportProject(p, ['info', 'stages', 'spec', 'money', 'log'], 'ทั้งโครงการ');
    view.querySelectorAll('[data-dt]').forEach((b) => b.addEventListener('click', () => show(b.dataset.dt)));
    const eb = document.getElementById('pjEdit');
    if (eb) eb.onclick = () => editInfoModal(p, view);
    // ลบโครงการ: Admin ลบได้เลย (หรืออนุมัติคำขอ) · คนอื่นส่งคำขอลบ
    const del = async () => {
      if (!confirm(`ลบโครงการ ${p.code} "${p.name}" ?\nข้อมูลทั้งหมด (ขั้นตอน งบประมาณ งวดจ่าย บันทึก) จะถูกลบถาวร`)) return;
      try { await api.deleteProject(p.id); toast(`ลบโครงการ ${esc(p.code)} แล้ว`); location.hash = '#/project?tab=list&y=' + p.year; }
      catch (ex) { toast('ลบไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    };
    const on = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = fn; };
    on('pjDel', del);
    on('pjDelOk', del);
    on('pjDelReq', () => deleteRequestModal(p, view));
    on('pjDelNo', () => deleteRejectModal(p, view));
    on('pjDelCancel', async () => {
      if (!confirm('ยกเลิกคำขอลบโครงการนี้?')) return;
      try { await saveAndReload(p, view, { deleteRequest: null, updates: (p.updates || []).concat(logEntry('ยกเลิกคำขอลบโครงการ')) }, 'ยกเลิกคำขอลบแล้ว'); }
      catch (ex) { toast('ทำรายการไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    });
    show(tab);
  }
  // บันทึกทั้งโครงการ แล้ววาดหน้าใหม่ (คงแท็บเดิม)
  async function saveAndReload(p, view, patch, msg, tab) {
    const r = await api.saveProject(Object.assign({}, p, patch));
    toast(msg || `บันทึก <b>${esc(r.code)}</b> แล้ว`);
    await detailPage(view, p.id, new URLSearchParams('t=' + (tab || '')));
    return r;
  }
  const logEntry = (text) => ({ at: new Date().toISOString(), by: user().name, text });

  // ---------- คำขอลบโครงการ (ลบได้เฉพาะผู้จัดการฝ่าย / Admin) ----------
  function deleteBanner(p) {
    const q = p.deleteRequest;
    if (!q) return '';
    const head = `<b>🗑 มีคำขอลบโครงการนี้</b> — จาก ${esc(q.byName || '-')} · ${fmt(q.at)}<div>เหตุผล: ${esc(q.reason || '-')}</div>`;
    if (R.canDelete(user())) {
      return `<div class="card prj-del-req">${head}<div class="prj-del-act"><button type="button" class="btn danger" id="pjDelOk">✓ อนุมัติ — ลบโครงการ</button>
        <button type="button" class="btn" id="pjDelNo">ไม่อนุมัติ</button></div></div>`;
    }
    return `<div class="card prj-del-req">${head}<div class="row-sub">รอผู้จัดการฝ่าย (Admin) พิจารณา — ระหว่างนี้โครงการยังใช้งานได้ตามปกติ</div>
      ${canEdit(p) ? '<div class="prj-del-act"><button type="button" class="btn sm" id="pjDelCancel">ยกเลิกคำขอ</button></div>' : ''}</div>`;
  }
  function deleteRequestModal(p, view) {
    const m = modal(`<form class="card modal" id="drf" role="dialog" aria-modal="true" aria-labelledby="drt" novalidate><div class="card-pad form">
      <h2 id="drt" class="full-row" style="margin:0">ขอลบโครงการ</h2>
      <div class="full-row muted" style="font-size:14px">${esc(p.code)} · ${esc(p.name)}</div>
      <div class="full-row ot-rule-note">ลบโครงการได้เฉพาะ<b>ผู้จัดการฝ่าย (Admin)</b> — ระบบจะส่งคำขอนี้ให้ Admin อนุมัติ · ถ้าโครงการถูกยกเลิกจริง แนะนำเปลี่ยนสถานะเป็น "ยกเลิก" แทนการลบ เพื่อเก็บประวัติไว้</div>
      <div class="field full"><label for="drR">เหตุผลที่ขอลบ <span class="req">*</span></label>
        <textarea id="drR" maxlength="500" style="min-height:80px" placeholder="เช่น สร้างซ้ำกับ PRJ-2026-003 / สร้างผิดโครงการ"></textarea></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button><button type="submit" class="btn danger" id="drOk">ส่งคำขอลบ</button></div></form>`);
    document.getElementById('drf').onsubmit = async (e) => {
      e.preventDefault();
      const reason = document.getElementById('drR').value.trim();
      if (reason.length < 3) { document.getElementById('drR').focus(); return toast('กรุณาระบุเหตุผลที่ขอลบ', 'err'); }
      document.getElementById('drOk').disabled = true;
      try {
        await saveAndReload(p, view, { deleteRequest: { byUserId: user().userId, byName: user().name, at: new Date().toISOString(), reason },
          updates: (p.updates || []).concat(logEntry('ส่งคำขอลบโครงการ\n' + reason)) }, 'ส่งคำขอลบให้ผู้จัดการฝ่ายแล้ว');
        m.close();
      } catch (ex) { toast('ส่งคำขอไม่สำเร็จ: ' + esc(ex.message), 'err'); document.getElementById('drOk').disabled = false; }
    };
  }
  function deleteRejectModal(p, view) {
    const m = modal(`<form class="card modal" id="dnf" role="dialog" aria-modal="true" aria-labelledby="dnt" novalidate><div class="card-pad form">
      <h2 id="dnt" class="full-row" style="margin:0">ไม่อนุมัติคำขอลบ</h2>
      <div class="full-row muted" style="font-size:14px">${esc(p.code)} · ${esc(p.name)} · ขอโดย ${esc(p.deleteRequest.byName || '-')}</div>
      <div class="field full"><label for="dnR">เหตุผล (ถ้ามี)</label><textarea id="dnR" maxlength="500" style="min-height:70px"></textarea></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button><button type="submit" class="btn primary" id="dnOk">ไม่อนุมัติ — เก็บโครงการไว้</button></div></form>`);
    document.getElementById('dnf').onsubmit = async (e) => {
      e.preventDefault();
      const note = document.getElementById('dnR').value.trim();
      document.getElementById('dnOk').disabled = true;
      try {
        await saveAndReload(p, view, { deleteRequest: null, updates: (p.updates || []).concat(logEntry('ไม่อนุมัติคำขอลบโครงการ' + (note ? '\n' + note : ''))) }, 'ไม่อนุมัติคำขอลบแล้ว');
        m.close();
      } catch (ex) { toast('ทำรายการไม่สำเร็จ: ' + esc(ex.message), 'err'); document.getElementById('dnOk').disabled = false; }
    };
  }

  // ---------- แท็บ: ภาพรวม ----------
  function secOverview(box, p, view) {
    const edit = canEdit(p);
    const c = p.contractor || {};
    const info = (k, v) => `<div><dt>${esc(k)}</dt><dd>${v || '<span class="muted">–</span>'}</dd></div>`;
    box.innerHTML = `<div class="grid grid-2">
      <div class="stack">
        <div class="card card-pad"><dl class="info pm-info" style="margin:0">
          ${info('ประเภท', esc(R.types[p.type] || p.type))}${info('สถานะ', badge(R.status[p.status]))}${info('ความสำคัญ', esc(R.priorities[p.priority].th))}
          ${info('ผู้รับผิดชอบ', esc(p.ownerName))}${info('ทีมงาน', esc((p.team || []).map((x) => x.name).join(', ')))}${info('ผู้สร้าง', esc(p.createdByName) + `<div class="row-sub">${fmt(p.createdAt)}</div>`)}
          ${info('สถานที่ / พื้นที่', esc(p.location))}${info('เครื่องจักร / ไลน์', esc(p.machine))}${info('แก้ไขล่าสุด', fmt(p.updatedAt))}
        </dl>
        <h3 class="prj-h3">วัตถุประสงค์ / เป้าหมาย</h3><p class="desc">${esc(p.objective) || '<span class="muted">–</span>'}</p>
        <h3 class="prj-h3">รายละเอียดการทำโครงการ</h3><p class="desc">${esc(p.description) || '<span class="muted">–</span>'}</p></div>
        <div class="card card-pad"><h2 style="margin:0 0 10px">ผู้รับเหมา / ผู้ขาย</h2><dl class="info pm-info" style="margin:0">
          ${info('บริษัท', esc(c.company))}${info('ผู้ติดต่อ', esc(c.contact))}${info('โทร', c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : '')}${info('อีเมล', esc(c.email))}</dl></div>
      </div>
      <div class="stack">
        <div class="card card-pad"><h2 style="margin:0 0 4px">รูปภาพโครงการ <span class="muted" style="font-weight:400;font-size:13px">(ไม่เกิน ${R.MAX_PHOTOS} รูป)</span></h2>
          ${edit ? `<div class="dropzone" id="pjDrop" tabindex="0" role="button">แตะเพื่อถ่าย/เลือกรูป (ไม่เกิน ${R.MAX_PHOTOS} รูป)</div><input type="file" id="pjFiles" accept="image/*" multiple hidden>` : ''}
          <div class="thumbs prj-thumbs" id="pjThumbs">${edit ? '' : MFN.ui.thumbsHtml(p.photos) || '<span class="muted">ยังไม่มีรูป</span>'}</div>
          ${edit ? '<button type="button" class="btn primary" id="pjPhotoSave" style="margin-top:10px">บันทึกรูปภาพ</button>' : ''}</div>
        <div class="card"><div class="card-head"><h2>ความคืบหน้าล่าสุด</h2><a href="#/project/${esc(p.id)}?t=log" data-go="log">ดูทั้งหมด</a></div>
          <ul class="timeline">${[...(p.updates || [])].reverse().slice(0, 4).map(updItem).join('') || '<li class="muted">ยังไม่มีบันทึก</li>'}</ul></div>
      </div></div>`;
    const go = box.querySelector('[data-go]');
    if (go) go.onclick = (e) => { e.preventDefault(); view.querySelector('[data-dt="log"]').click(); };
    if (!edit) { MFN.ui.fillThumbs(document.getElementById('pjThumbs'), p.photos); return; }
    const pick = MFN.ui.photoPicker({ drop: document.getElementById('pjDrop'), input: document.getElementById('pjFiles'), thumbs: document.getElementById('pjThumbs'),
      list: p.photos, max: R.MAX_PHOTOS, side: 1280 });
    document.getElementById('pjPhotoSave').onclick = async (e) => {
      if (pick.busy()) return toast('รอรูปอัปโหลดให้เสร็จก่อน', 'err');
      e.target.disabled = true;
      try { await saveAndReload(p, view, { photos: pick.list() }, 'บันทึกรูปภาพแล้ว', 'overview'); }
      catch (ex) { toast('บันทึกรูปไม่สำเร็จ: ' + esc(ex.message), 'err'); e.target.disabled = false; }
    };
  }
  const updItem = (u) => `<li><div class="tl-head"><b>${esc(u.text.split('\n')[0])}</b></div><div class="tl-meta">${esc(u.by)} · ${fmt(u.at)}</div>
    ${u.text.includes('\n') ? `<div class="tl-comment">${esc(u.text.split('\n').slice(1).join('\n'))}</div>` : ''}</li>`;

  // แก้ไขข้อมูลทั่วไป (ชื่อ สถานะ ผู้รับผิดชอบ ทีม ผู้รับเหมา …)
  function editInfoModal(p, view) {
    const c = p.contractor || {};
    const team = new Set((p.team || []).map((x) => x.id));
    const m = modal(`<form class="card modal modal-wide" id="pef" role="dialog" aria-modal="true" aria-labelledby="pet" novalidate><div class="card-pad form">
      <h2 id="pet" class="full-row" style="margin:0">แก้ไขข้อมูลโครงการ <span class="muted mono" style="font-size:14px;font-weight:400">${esc(p.code)}</span></h2>
      <div class="field full"><label for="eName">ชื่อโครงการ <span class="req">*</span></label><input id="eName" maxlength="200" value="${esc(p.name)}"></div>
      <div class="field"><label for="eType">ประเภท</label><select id="eType">${Object.entries(R.types).map(([k, v]) => `<option value="${k}" ${k === p.type ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
      <div class="field"><label for="eStatus">สถานะโครงการ</label><select id="eStatus">${Object.entries(R.status).map(([k, v]) => `<option value="${k}" ${k === p.status ? 'selected' : ''}>${esc(v.th)}</option>`).join('')}</select></div>
      <div class="field"><label for="ePri">ความสำคัญ</label><select id="ePri">${Object.entries(R.priorities).map(([k, v]) => `<option value="${k}" ${k === p.priority ? 'selected' : ''}>${esc(v.th)}</option>`).join('')}</select></div>
      <div class="field"><label for="eYear">ปีของโครงการ (ค.ศ.)</label><input id="eYear" type="number" min="2020" max="2100" value="${p.year}"></div>
      <div class="field"><label for="eOwner">ผู้รับผิดชอบโครงการ</label><select id="eOwner"><option value="">— เลือก —</option>${peopleOptions(p.ownerId)}</select></div>
      <div class="field"><label for="eLoc">สถานที่ / พื้นที่</label><input id="eLoc" maxlength="120" value="${esc(p.location)}"></div>
      <div class="field full"><label for="eMc">เครื่องจักร / ไลน์ที่เกี่ยวข้อง</label><input id="eMc" maxlength="200" value="${esc(p.machine)}"></div>
      <div class="field full"><label>ทีมงาน</label><div class="prj-team-pick">${[...PEOPLE.values()].map((x) =>
        `<label><input type="checkbox" value="${esc(x.id)}" ${team.has(x.id) ? 'checked' : ''}> ${esc(x.name)} <small class="muted">${esc(roleName(x.role))}</small></label>`).join('')}</div></div>
      <div class="field full"><label for="eObj">วัตถุประสงค์ / เป้าหมาย</label><textarea id="eObj" maxlength="2000" style="min-height:60px">${esc(p.objective)}</textarea></div>
      <div class="field full"><label for="eDesc">รายละเอียดการทำโครงการ</label><textarea id="eDesc" maxlength="8000" style="min-height:110px">${esc(p.description)}</textarea></div>
      <h3 class="full-row prj-h3" style="margin:4px 0 0">ผู้รับเหมา / ผู้ขาย</h3>
      <div class="field"><label for="cCo">บริษัท</label><input id="cCo" maxlength="120" value="${esc(c.company || '')}"></div>
      <div class="field"><label for="cCt">ผู้ติดต่อ</label><input id="cCt" maxlength="80" value="${esc(c.contact || '')}"></div>
      <div class="field"><label for="cPh">โทร</label><input id="cPh" maxlength="40" value="${esc(c.phone || '')}"></div>
      <div class="field"><label for="cEm">อีเมล</label><input id="cEm" type="email" maxlength="120" value="${esc(c.email || '')}"></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="eOk">บันทึก</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    $('pef').onsubmit = async (e) => {
      e.preventDefault();
      const name = $('eName').value.trim();
      if (name.length < 3) { $('eName').focus(); return toast('กรุณาใส่ชื่อโครงการ', 'err'); }
      const owner = PEOPLE.get($('eOwner').value);
      const teamList = [...m.el.querySelectorAll('.prj-team-pick input:checked')].map((x) => PEOPLE.get(x.value)).filter(Boolean).map((x) => ({ id: x.id, name: x.name }));
      const patch = { name, type: $('eType').value, status: $('eStatus').value, priority: $('ePri').value, year: Number($('eYear').value) || p.year,
        ownerId: owner ? owner.id : null, ownerName: owner ? owner.name : '', location: $('eLoc').value.trim(), machine: $('eMc').value.trim(), team: teamList,
        objective: $('eObj').value.trim(), description: $('eDesc').value.trim(),
        contractor: { company: $('cCo').value.trim(), contact: $('cCt').value.trim(), phone: $('cPh').value.trim(), email: $('cEm').value.trim() } };
      const notes = [];
      if (patch.status !== p.status) notes.push(`เปลี่ยนสถานะ: ${R.status[p.status].th} → ${R.status[patch.status].th}`);
      if ((patch.ownerId || '') !== (p.ownerId || '')) notes.push(`เปลี่ยนผู้รับผิดชอบ: ${p.ownerName || '–'} → ${patch.ownerName || '–'}`);
      if (notes.length) patch.updates = (p.updates || []).concat(logEntry(notes.join('\n')));
      $('eOk').disabled = true;
      try { await saveAndReload(p, view, patch, 'บันทึกข้อมูลโครงการแล้ว', 'overview'); m.close(); }
      catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); $('eOk').disabled = false; }
    };
  }

  // ---------- แท็บ: ขั้นตอน & Tracking ----------
  function secStages(box, p, view) {
    const edit = canEdit(p);
    const stg = p.stages || [];
    const t = R.today();
    const sp = R.span(stg);
    const all = stg.flatMap((s) => [s.planStart, s.planEnd, s.actStart, s.actEnd]).filter(Boolean).concat(stg.some((s) => s.actStart && !s.actEnd) ? [t] : []).sort();
    let gFrom = all[0], gTo = all[all.length - 1];
    if (gFrom) { // ขยายให้เต็มเดือน
      gFrom = gFrom.slice(0, 8) + '01';
      const e = R.parse(gTo); gTo = R.ymd(new Date(e.getFullYear(), e.getMonth() + 1, 0));
    }
    const W = stg.reduce((a, s) => a + Math.max(0, R.num(s.weight)), 0);
    box.innerHTML = `
      <section class="card" style="margin-bottom:16px"><div class="card-head wrap"><h2>Tracking: แต่ละขั้นตอนถึงไหนแล้ว</h2>
        ${edit ? '<button type="button" class="btn sm" id="stEdit">✎ แก้ไขขั้นตอน / วันที่ตามแผน</button>' : ''}</div>
        ${stg.length ? `<ol class="prj-track">${stg.map((s, i) => {
          const ss = R.stageState(s, t), dl = R.stageDelay(s, t), pc = R.stagePct(s);
          return `<li class="st-${ss.toLowerCase()}"><span class="prj-dot">${pc >= 100 ? '✓' : ss === 'LATE' ? '!' : i + 1}</span>
            <div class="prj-track-body"><div class="prj-track-top"><b>${esc(s.name)}</b> ${badge(R.stageStates[ss])}<span class="muted prj-w">น้ำหนัก ${R.num(s.weight)}%</span>
              ${edit ? `<button type="button" class="btn sm" data-upd="${i}">อัปเดต</button>` : ''}</div>
              <div class="prj-track-dates"><span>แผน: ${s.planStart ? d2(s.planStart) + ' – ' + d2(s.planEnd) : '<span class="muted">ยังไม่ระบุ</span>'}</span>
                <span>จริง: ${s.actStart ? d2(s.actStart) + ' – ' + (s.actEnd ? d2(s.actEnd) : 'กำลังทำ') : '<span class="muted">ยังไม่เริ่ม</span>'}</span>
                ${dl > 0 ? `<span class="bad">${s.actEnd ? 'เสร็จช้ากว่าแผน' : 'เลยกำหนด'} ${dl} วัน</span>` : dl != null && dl < 0 && s.actEnd ? `<span class="good">เสร็จก่อนแผน ${-dl} วัน</span>` : ''}</div>
              <div class="prj-bar sm"><i class="act" style="width:${pc}%"></i></div><div class="row-sub">${pc}%${s.note ? ' · ' + esc(s.note) : ''}</div></div></li>`;
        }).join('')}</ol>` : '<div class="empty">ยังไม่มีขั้นตอน</div>'}
        ${W !== 100 && stg.length ? `<div class="card-pad row-sub warn-t">⚠️ น้ำหนักรวมของทุกขั้นตอน = ${W}% (ควรรวมเป็น 100%) — ระบบคิด % ตามสัดส่วนให้อยู่แล้ว</div>` : ''}</section>
      <section class="card"><div class="card-head wrap"><h2>Plan vs Actual ของแต่ละขั้นตอน</h2>
        <span class="muted" style="font-size:13px">ตามแผน ${d2(sp.planStart)} – ${d2(sp.planEnd)} · ณ วันนี้ควรได้ ${pct1(R.planPctAt(stg, t))} · ทำได้จริง ${pct1(R.actualPct(stg))}</span></div>
        <div class="card-pad">${gFrom ? gantt(stg.map((s) => ({ label: s.name, sub: `${R.stagePct(s)}% · ${R.stageStates[R.stageState(s, t)].th}`, plan: [s.planStart, s.planEnd],
          act: [s.actStart, s.actEnd], open: !s.actEnd, tone: R.stageStates[R.stageState(s, t)].tone })), gFrom, gTo, 'ขั้นตอน') : '<div class="empty">ใส่วันที่ตามแผนของแต่ละขั้นตอนก่อน เพื่อแสดงกราฟ</div>'}</div></section>`;
    const eb = document.getElementById('stEdit');
    if (eb) eb.onclick = () => stagesEditor(p, view);
    box.querySelectorAll('[data-upd]').forEach((b) => b.addEventListener('click', () => stageUpdateModal(p, Number(b.dataset.upd), view)));
  }
  // อัปเดตความคืบหน้าทีละขั้นตอน (ใช้บ่อยที่สุด)
  function stageUpdateModal(p, i, view) {
    const s = p.stages[i];
    const m = modal(`<form class="card modal" id="suf" role="dialog" aria-modal="true" aria-labelledby="sut" novalidate><div class="card-pad form">
      <h2 id="sut" class="full-row" style="margin:0">อัปเดตขั้นตอน: ${esc(s.name)}</h2>
      <div class="muted full-row" style="font-size:13.5px">แผน: ${s.planStart ? d2(s.planStart) + ' – ' + d2(s.planEnd) : 'ยังไม่ระบุ'}</div>
      <div class="field"><label for="uS">วันเริ่มจริง</label><input id="uS" type="date" value="${esc(s.actStart || '')}"></div>
      <div class="field"><label for="uE">วันเสร็จจริง</label><input id="uE" type="date" value="${esc(s.actEnd || '')}"><div class="hint">ใส่วันเสร็จ = ขั้นตอนนี้ 100%</div></div>
      <div class="field full"><label for="uP">ความคืบหน้าของขั้นตอนนี้: <b id="uPv">${R.stagePct(s)}%</b></label><input id="uP" type="range" min="0" max="100" step="5" value="${R.stagePct(s)}"></div>
      <div class="field full"><label for="uN">หมายเหตุของขั้นตอน</label><input id="uN" maxlength="200" value="${esc(s.note || '')}"></div>
      <div class="field full"><label for="uL">บันทึกความคืบหน้า (ถ้ามี — จะแสดงในประวัติ)</label><textarea id="uL" maxlength="1000" style="min-height:60px" placeholder="เช่น ผู้รับเหมาส่งแบบ Drawing ครบแล้ว รอตรวจ"></textarea></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button><button type="submit" class="btn primary" id="uOk">บันทึก</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    $('uP').oninput = () => { $('uPv').textContent = $('uP').value + '%'; };
    $('uE').onchange = () => { if ($('uE').value) { $('uP').value = 100; $('uPv').textContent = '100%'; if (!$('uS').value) $('uS').value = $('uE').value; } };
    $('suf').onsubmit = async (e) => {
      e.preventDefault();
      const ns = Object.assign({}, s, { actStart: $('uS').value, actEnd: $('uE').value, pct: $('uE').value ? 100 : Number($('uP').value), note: $('uN').value.trim() });
      if (ns.actEnd && ns.actStart && ns.actEnd < ns.actStart) { $('uE').focus(); return toast('วันเสร็จจริงต้องไม่ก่อนวันเริ่มจริง', 'err'); }
      if (ns.pct > 0 && !ns.actStart) ns.actStart = R.today();
      const stages = p.stages.map((x, k) => (k === i ? ns : x));
      const line = `${s.name}: ${R.stagePct(s)}% → ${R.stagePct(ns)}%${ns.actEnd && !s.actEnd ? ' (เสร็จ ' + d2(ns.actEnd) + ')' : ''}`;
      const note = $('uL').value.trim();
      const patch = { stages, updates: (p.updates || []).concat(logEntry(line + (note ? '\n' + note : ''))) };
      const sp = R.span(stages);
      patch.startDate = sp.planStart || p.startDate; patch.endDate = sp.planEnd || p.endDate;
      $('uOk').disabled = true;
      try { await saveAndReload(p, view, patch, `อัปเดต "${esc(s.name)}" แล้ว`, 'stages'); m.close(); }
      catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); $('uOk').disabled = false; }
    };
  }
  // แก้ไขรายการขั้นตอนทั้งหมด (เพิ่ม/ลบ/เรียง/วันที่ตามแผน/น้ำหนัก)
  function stagesEditor(p, view) {
    let items = JSON.parse(JSON.stringify(p.stages || []));
    const m = modal(`<form class="card modal modal-xwide" id="sef" role="dialog" aria-modal="true" aria-labelledby="set" novalidate><div class="card-pad">
      <h2 id="set" style="margin:0 0 6px">แก้ไขขั้นตอนโครงการ</h2>
      <div class="row-sub" style="margin-bottom:10px">ใส่ชื่อขั้นตอน น้ำหนักงาน (% รวมควรเป็น 100) และวันที่ตามแผน · วันที่ทำจริงใส่ได้ที่นี่หรือปุ่ม "อัปเดต" ของแต่ละขั้นตอน</div>
      <div class="prj-spread"><label>กระจายวันตามแผนอัตโนมัติ: <input type="date" id="spS" value="${esc(R.span(items).planStart || '')}"> ถึง <input type="date" id="spE" value="${esc(R.span(items).planEnd || '')}"></label>
        <button type="button" class="btn sm" id="spGo">กระจายตามน้ำหนัก</button></div>
      <div style="overflow-x:auto"><table class="prj-edit-t"><thead><tr><th></th><th>ขั้นตอน</th><th>น้ำหนัก %</th><th>เริ่ม (แผน)</th><th>เสร็จ (แผน)</th><th>เริ่ม (จริง)</th><th>เสร็จ (จริง)</th><th>%</th><th></th></tr></thead>
        <tbody id="seBody"></tbody><tfoot><tr><td></td><td><button type="button" class="btn sm" id="seAdd">+ เพิ่มขั้นตอน</button></td><td id="seW"></td><td colspan="6"></td></tr></tfoot></table></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="seOk">บันทึกขั้นตอน</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    const read = () => {
      $('seBody').querySelectorAll('tr').forEach((tr, i) => {
        const v = (k) => tr.querySelector(`[data-k="${k}"]`).value;
        Object.assign(items[i], { name: v('name').trim(), weight: Number(v('weight')) || 0, planStart: v('planStart'), planEnd: v('planEnd'), actStart: v('actStart'), actEnd: v('actEnd'),
          pct: v('actEnd') ? 100 : Math.max(0, Math.min(100, Number(v('pct')) || 0)) });
      });
    };
    const draw = () => {
      $('seBody').innerHTML = items.map((s, i) => `<tr>
        <td class="nowrap"><button type="button" class="icon-btn sm" data-mv="${i}:-1" aria-label="เลื่อนขึ้น" ${i ? '' : 'disabled'}>↑</button><button type="button" class="icon-btn sm" data-mv="${i}:1" aria-label="เลื่อนลง" ${i < items.length - 1 ? '' : 'disabled'}>↓</button></td>
        <td><input data-k="name" maxlength="80" value="${esc(s.name)}" aria-label="ชื่อขั้นตอน ${i + 1}"></td>
        <td><input data-k="weight" type="number" min="0" max="100" value="${R.num(s.weight)}" aria-label="น้ำหนัก" class="w-num"></td>
        <td><input data-k="planStart" type="date" value="${esc(s.planStart || '')}" aria-label="เริ่มตามแผน"></td>
        <td><input data-k="planEnd" type="date" value="${esc(s.planEnd || '')}" aria-label="เสร็จตามแผน"></td>
        <td><input data-k="actStart" type="date" value="${esc(s.actStart || '')}" aria-label="เริ่มจริง"></td>
        <td><input data-k="actEnd" type="date" value="${esc(s.actEnd || '')}" aria-label="เสร็จจริง"></td>
        <td><input data-k="pct" type="number" min="0" max="100" step="5" value="${R.stagePct(s)}" aria-label="% ความคืบหน้า" class="w-num"></td>
        <td><button type="button" class="icon-btn sm" data-rm="${i}" aria-label="ลบขั้นตอน">✕</button></td></tr>`).join('');
      const W = items.reduce((a, s) => a + Math.max(0, R.num(s.weight)), 0);
      $('seW').innerHTML = `<b class="${W === 100 ? 'good' : 'warn-t'}">รวม ${W}%</b>`;
    };
    $('seBody').addEventListener('input', (e) => { if (e.target.dataset.k === 'weight') { read(); const W = items.reduce((a, s) => a + Math.max(0, R.num(s.weight)), 0); $('seW').innerHTML = `<b class="${W === 100 ? 'good' : 'warn-t'}">รวม ${W}%</b>`; } });
    $('seBody').addEventListener('click', (e) => {
      const mv = e.target.closest('[data-mv]'), rm = e.target.closest('[data-rm]');
      if (!mv && !rm) return;
      read();
      if (mv) { const [i, d] = mv.dataset.mv.split(':').map(Number); [items[i], items[i + d]] = [items[i + d], items[i]]; }
      if (rm) { const i = Number(rm.dataset.rm); if (items[i].actStart && !confirm(`ขั้นตอน "${items[i].name}" เริ่มทำแล้ว — ลบหรือไม่?`)) return; items.splice(i, 1); }
      draw();
    });
    $('seAdd').onclick = () => { read(); items.push({ id: R.uid(), name: 'ขั้นตอนใหม่', weight: 0, planStart: '', planEnd: '', actStart: '', actEnd: '', pct: 0, note: '' }); draw(); };
    $('spGo').onclick = () => {
      read();
      const s = $('spS').value, e = $('spE').value;
      if (!s || !e || e < s) return toast('เลือกวันเริ่มและวันเสร็จของโครงการให้ถูกต้องก่อน', 'err');
      spreadPlan(items, s, e); draw(); toast('กระจายวันตามแผนให้แล้ว — ตรวจสอบแล้วกดบันทึก');
    };
    draw();
    $('sef').onsubmit = async (e) => {
      e.preventDefault();
      read();
      if (!items.length) return toast('ต้องมีอย่างน้อย 1 ขั้นตอน', 'err');
      const bad = items.findIndex((s) => !s.name || (s.planStart && s.planEnd && s.planEnd < s.planStart) || (s.actStart && s.actEnd && s.actEnd < s.actStart));
      if (bad >= 0) return toast(`ขั้นตอนที่ ${bad + 1}: ชื่อว่าง หรือวันเสร็จก่อนวันเริ่ม`, 'err');
      const sp = R.span(items);
      $('seOk').disabled = true;
      try {
        await saveAndReload(p, view, { stages: items, startDate: sp.planStart || null, endDate: sp.planEnd || null,
          updates: (p.updates || []).concat(logEntry('แก้ไขขั้นตอน / วันที่ตามแผน')) }, 'บันทึกขั้นตอนแล้ว', 'stages');
        m.close();
      } catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); $('seOk').disabled = false; }
    };
  }

  // ---------- แท็บ: Spec. / TOR / MOU ----------
  function secSpec(box, p, view) {
    const edit = canEdit(p);
    const docs = p.docs || [];
    const groups = Object.keys(R.docKinds).map((k) => [k, docs.map((d, i) => Object.assign({ i }, d)).filter((d) => (d.kind || 'OTHER') === k)]).filter(([, l]) => l.length);
    box.innerHTML = `<div class="grid grid-2">
      <div class="stack">
        <div class="card card-pad"><div class="prj-sec-head"><h2>Spec. เครื่องจักร / ข้อกำหนดต่างๆ</h2>${edit ? '<button type="button" class="btn sm" data-txt="specText">✎ แก้ไข</button>' : ''}</div>
          <p class="desc">${esc(p.specText) || '<span class="muted">ยังไม่ได้ใส่ข้อมูล</span>'}</p></div>
        <div class="card card-pad"><div class="prj-sec-head"><h2>เงื่อนไข MOU / TOR ในการสร้างเครื่องจักร</h2>${edit ? '<button type="button" class="btn sm" data-txt="termsText">✎ แก้ไข</button>' : ''}</div>
          <p class="desc">${esc(p.termsText) || '<span class="muted">ยังไม่ได้ใส่ข้อมูล</span>'}</p></div>
      </div>
      <div class="stack"><div class="card card-pad"><h2 style="margin:0 0 8px">เอกสารแนบ (PDF)</h2>
        ${groups.length ? groups.map(([k, l]) => `<h3 class="prj-h3">${esc(R.docKinds[k])}</h3><ul class="prj-docs">${l.map((d) => `<li>
          <button type="button" class="prj-doc" data-open="${d.i}"><span class="prj-pdf" aria-hidden="true">PDF</span><span><b>${esc(d.name)}</b>
            <small>${d.size ? (d.size >= 1048576 ? (d.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(d.size / 1024)) + ' KB') + ' · ' : ''}${esc(d.by || '')}${d.at ? ' · ' + fmt(d.at) : ''}</small></span></button>
          ${edit ? `<button type="button" class="btn sm" data-parse="${d.i}" title="อ่าน PDF แล้วแยกเป็นข้อๆ ลงใน Spec. / เงื่อนไข">📑 แยกหัวข้อ</button>
            <button type="button" class="icon-btn sm" data-rmdoc="${d.i}" aria-label="ลบเอกสาร">✕</button>` : ''}</li>`).join('')}</ul>`).join('') : '<p class="muted">ยังไม่มีเอกสารแนบ</p>'}
        ${edit ? '<p class="row-sub" style="margin:8px 0 0">แนบ PDF แล้วระบบจะอ่านข้อความและ<b>แยกหัวข้อเป็นข้อๆ</b>ให้ตรวจก่อนบันทึกลงช่อง Spec. หรือเงื่อนไข MOU / TOR</p>' : ''}
        ${edit ? `<div class="prj-up"><select id="dKind" aria-label="ประเภทเอกสาร">${Object.entries(R.docKinds).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
          <button type="button" class="btn" id="dPick">📎 แนบไฟล์ PDF (ไม่เกิน ${R.MAX_DOC_MB} MB)</button><input type="file" id="dFile" accept="application/pdf,.pdf" hidden></div>` : ''}
      </div></div></div>`;
    box.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', async () => {
      const w = window.open('', '_blank');
      try { const url = await api.projectDocUrl(docs[Number(b.dataset.open)]); if (w) w.location = url; else location.href = url; }
      catch (ex) { if (w) w.close(); toast('เปิดเอกสารไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    }));
    box.querySelectorAll('[data-txt]').forEach((b) => b.addEventListener('click', () => textModal(p, b.dataset.txt, view)));
    box.querySelectorAll('[data-parse]').forEach((b) => b.addEventListener('click', () => parseDocModal(p, docs[Number(b.dataset.parse)], view)));
    box.querySelectorAll('[data-rmdoc]').forEach((b) => b.addEventListener('click', async () => {
      const d = docs[Number(b.dataset.rmdoc)];
      if (!confirm(`ลบเอกสาร "${d.name}" ออกจากโครงการ?`)) return;
      try { await saveAndReload(p, view, { docs: docs.filter((x) => x !== d), updates: (p.updates || []).concat(logEntry('ลบเอกสาร: ' + d.name)) }, 'ลบเอกสารแล้ว', 'spec'); }
      catch (ex) { toast('ลบไม่สำเร็จ: ' + esc(ex.message), 'err'); }
    }));
    const pk = document.getElementById('dPick');
    if (pk) {
      const inp = document.getElementById('dFile');
      pk.onclick = () => inp.click();
      inp.onchange = async () => {
        const f = inp.files[0]; inp.value = '';
        if (!f) return;
        if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) return toast('แนบได้เฉพาะไฟล์ PDF', 'err');
        if (f.size > R.MAX_DOC_MB * 1048576) return toast(`ไฟล์ใหญ่เกิน ${R.MAX_DOC_MB} MB`, 'err');
        if (docs.length >= 20) return toast('แนบเอกสารได้ไม่เกิน 20 ไฟล์ต่อโครงการ', 'err');
        pk.disabled = true; pk.textContent = 'กำลังอัปโหลด…';
        try {
          const d = await api.uploadProjectDoc(f);
          const kind = document.getElementById('dKind').value;
          const doc = Object.assign(d, { kind, at: new Date().toISOString(), by: user().name });
          const saved = await saveAndReload(p, view, { docs: docs.concat(doc), updates: (p.updates || []).concat(logEntry(`แนบเอกสาร ${R.docKinds[kind]}: ${d.name}`)) }, 'แนบเอกสารแล้ว', 'spec');
          // อ่านไฟล์ที่เพิ่งแนบ แล้วเสนอให้แยกหัวข้อลงในโปรแกรม (ใช้ไฟล์ในเครื่อง ไม่ต้องดาวน์โหลดซ้ำ)
          parseDocModal(saved, doc, view, f);
        } catch (ex) { toast('แนบไฟล์ไม่สำเร็จ: ' + esc(ex.message), 'err'); pk.disabled = false; pk.textContent = `📎 แนบไฟล์ PDF (ไม่เกิน ${R.MAX_DOC_MB} MB)`; }
      };
    }
  }
  function textModal(p, key, view) {
    const T = { specText: ['Spec. เครื่องจักร / ข้อกำหนดต่างๆ', 'เช่น\n• กำลังการผลิต: 60 ชิ้น/นาที\n• ไฟฟ้า: 380V 3 เฟส 50Hz\n• วัสดุส่วนสัมผัสอาหาร: SUS304\n• ขนาดเครื่อง (กว้าง×ยาว×สูง): …'],
      termsText: ['เงื่อนไข MOU / TOR ในการสร้างเครื่องจักร', 'เช่น\n• ระยะเวลาส่งมอบ: 120 วันหลังลงนาม\n• รับประกัน: 1 ปี หลัง SAT\n• ค่าปรับล่าช้า: 0.1% ต่อวัน\n• เกณฑ์ตรวจรับ (SAT): เดินเครื่องต่อเนื่อง 8 ชม. ของเสีย < 1%'] }[key];
    const m = modal(`<form class="card modal modal-wide" id="tf" role="dialog" aria-modal="true" aria-labelledby="tt" novalidate><div class="card-pad form">
      <h2 id="tt" class="full-row" style="margin:0">${esc(T[0])}</h2>
      <div class="field full"><textarea id="tTxt" maxlength="20000" style="min-height:300px" placeholder="${esc(T[1])}">${esc(p[key] || '')}</textarea></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="tOk">บันทึก</button></div></form>`);
    document.getElementById('tf').onsubmit = async (e) => {
      e.preventDefault();
      document.getElementById('tOk').disabled = true;
      try { await saveAndReload(p, view, { [key]: document.getElementById('tTxt').value.trim(), updates: (p.updates || []).concat(logEntry('แก้ไข ' + T[0])) }, 'บันทึกแล้ว', 'spec'); m.close(); }
      catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); document.getElementById('tOk').disabled = false; }
    };
  }

  // อ่าน PDF → แยกหัวข้อเป็นข้อๆ → ให้ตรวจ/แก้ก่อนบันทึกลงช่อง Spec. หรือเงื่อนไข MOU / TOR
  // file = ไฟล์ในเครื่อง (ตอนเพิ่งแนบ) · ไม่มี = ดาวน์โหลดจาก Storage
  async function parseDocModal(p, doc, view, file) {
    const m = modal(`<div class="card modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="pdt"><div class="card-pad">
      <h2 id="pdt" style="margin:0 0 6px">📑 แยกหัวข้อจาก PDF</h2><div class="row-sub">${esc(doc.name)}</div>
      <div class="empty" id="pdBody">กำลังอ่านไฟล์…</div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ปิด</button></div></div>`);
    const body = document.getElementById('pdBody');
    let lines;
    try {
      const data = file ? await file.arrayBuffer() : await (await fetch(await api.projectDocUrl(doc))).arrayBuffer();
      lines = await R.pdfLines(new Uint8Array(data));
    } catch (ex) { body.innerHTML = `<span class="bad">อ่าน PDF ไม่สำเร็จ: ${esc(ex.message)}</span>`; return; }
    if (!document.body.contains(body)) return;
    if (!lines.length) {
      body.innerHTML = '<b>ไม่พบข้อความในไฟล์นี้</b><br>PDF น่าจะเป็น<b>ภาพสแกน</b> (ถ่ายรูป/สแกนกระดาษ) ระบบอ่านตัวอักษรจากภาพไม่ได้ — ใช้ PDF ที่ Export จาก Word / Excel หรือพิมพ์ข้อมูลเองที่ปุ่ม ✎ แก้ไข';
      return;
    }
    const o = R.outline(lines);
    const target = ['TOR', 'MOU'].includes(doc.kind) ? 'termsText' : 'specText';
    const n = o.items.filter((x) => !x.intro).length;
    m.el.innerHTML = `<form class="card modal modal-wide" id="pdf" role="dialog" aria-modal="true" aria-labelledby="pdt2" novalidate><div class="card-pad form">
      <h2 id="pdt2" class="full-row" style="margin:0">📑 แยกหัวข้อจาก PDF</h2>
      <div class="full-row row-sub">${esc(doc.name)} · อ่านได้ ${lines.length} บรรทัด → <b>${n} ข้อ</b>${o.byLine ? ' (ไม่พบเลขข้อ/สัญลักษณ์หัวข้อ — แยกตามบรรทัด)' : ''}</div>
      <div class="field"><label for="pdT">บันทึกลงช่อง</label><select id="pdT">
        <option value="specText" ${target === 'specText' ? 'selected' : ''}>Spec. เครื่องจักร / ข้อกำหนดต่างๆ</option>
        <option value="termsText" ${target === 'termsText' ? 'selected' : ''}>เงื่อนไข MOU / TOR</option></select></div>
      <div class="field"><label for="pdM">ข้อมูลเดิมในช่องนั้น</label><select id="pdM"><option value="append">ต่อท้ายข้อมูลเดิม</option><option value="replace">แทนที่ข้อมูลเดิม</option></select></div>
      <div class="field full"><label for="pdX">ผลการแยกหัวข้อ (แก้ไข / ลบบรรทัดที่ไม่ต้องการได้ก่อนบันทึก)</label>
        <textarea id="pdX" maxlength="20000" style="min-height:320px;font-size:14px;line-height:1.6">${esc(R.outlineText(o.items))}</textarea>
        <div class="hint">หัวข้อย่อยย่อหน้าตามระดับ (1. → 1.1 → •) · ตัวอักษรไทยบางแบบจาก PDF อาจเพี้ยน ตรวจก่อนบันทึก</div></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ไม่บันทึก</button><button type="submit" class="btn primary" id="pdOk">บันทึกลงโปรแกรม</button></div></form>`;
    m.el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', m.close));
    const $ = (id) => document.getElementById(id);
    $('pdf').onsubmit = async (e) => {
      e.preventDefault();
      const key = $('pdT').value, txt = $('pdX').value.trim();
      if (!txt) return toast('ไม่มีข้อความให้บันทึก', 'err');
      const old = (p[key] || '').trim();
      const val = $('pdM').value === 'replace' || !old ? txt : `${old}\n\n— จากไฟล์ ${doc.name} —\n${txt}`;
      $('pdOk').disabled = true;
      try {
        await saveAndReload(p, view, { [key]: val, updates: (p.updates || []).concat(logEntry(`แยกหัวข้อจาก PDF: ${doc.name} → ${key === 'specText' ? 'Spec.' : 'เงื่อนไข MOU / TOR'} (${n} ข้อ)`)) },
          `บันทึก ${n} ข้อจาก PDF แล้ว`, 'spec');
        m.close();
      } catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); $('pdOk').disabled = false; }
    };
  }

  // ---------- แท็บ: งบประมาณ & งวดจ่าย (หัวหน้างานขึ้นไป) ----------
  function secMoney(box, p, view) {
    const f = p.finance || { budget: 0, contractValue: 0, costs: [], payments: [] };
    const mm = R.money(f);
    const edit = canEditMoney(p);
    const bar = (v, max, cls) => `<i class="${cls}" style="width:${max ? Math.min(100, (v / max) * 100) : 0}%"></i>`;
    const maxV = Math.max(mm.budget, mm.planCost, mm.actual, 1);
    box.innerHTML = `
      <div class="kpis kpis-4">
        <div class="card kpi"><div class="label">งบประมาณที่อนุมัติ</div><div class="value">${baht(mm.budget)} <span class="value-of">฿</span></div></div>
        <div class="card kpi"><div class="label">แผนค่าใช้จ่าย (สัญญา + อื่นๆ)</div><div class="value ${mm.overBudget ? 'alert' : ''}">${baht(mm.planCost)} <span class="value-of">฿</span></div>
          <div class="kpi-sub">${mm.overBudget ? '<span class="bad">เกินงบ ' + baht(mm.planCost - mm.budget) + ' ฿</span>' : mm.budget ? pct1((mm.planCost / mm.budget) * 100) + ' ของงบ' : '–'}</div></div>
        <div class="card kpi"><div class="label">ใช้จริงแล้ว</div><div class="value">${baht(mm.actual)} <span class="value-of">฿</span></div>
          <div class="kpi-sub">จ่ายตามงวด ${baht(mm.paid)} · อื่นๆ ${baht(mm.otherAct)}</div></div>
        <div class="card kpi"><div class="label">งบคงเหลือ</div><div class="value ${mm.remain < 0 ? 'alert' : ''}">${baht(mm.remain)} <span class="value-of">฿</span></div>
          <div class="kpi-sub">${mm.budget ? pct1((mm.actual / mm.budget) * 100) + ' ใช้ไปแล้ว' : 'ยังไม่ได้ใส่งบ'}</div></div>
      </div>
      <section class="card" style="margin-bottom:16px"><div class="card-head wrap"><h2>Budget: Plan vs Actual</h2>
        ${edit ? '<button type="button" class="btn sm primary" id="fEdit">✎ แก้ไขงบประมาณ / งวดจ่าย</button>' : '<span class="muted" style="font-size:13px">แก้ไขได้เฉพาะผู้จัดการ หรือหัวหน้างานที่รับผิดชอบโครงการ</span>'}</div>
        <div class="card-pad prj-budget">
          <div><span>งบประมาณ</span><div class="prj-bbar">${bar(mm.budget, maxV, 'b')}</div><b>${baht(mm.budget)}</b></div>
          <div><span>แผนค่าใช้จ่าย</span><div class="prj-bbar">${bar(mm.planCost, maxV, mm.overBudget ? 'p over' : 'p')}</div><b>${baht(mm.planCost)}</b></div>
          <div><span>ใช้จริง</span><div class="prj-bbar">${bar(mm.actual, maxV, 'a')}</div><b>${baht(mm.actual)}</b></div>
        </div>
        ${f.updatedAt ? `<div class="card-pad row-sub" style="padding-top:0">แก้ไขล่าสุด ${esc(f.updatedByName || '')} · ${fmt(f.updatedAt)}</div>` : ''}</section>
      <section class="card" style="margin-bottom:16px"><div class="card-head wrap"><h2>งวดการจ่ายเงินตามสัญญา</h2>
        <span class="muted" style="font-size:13px">มูลค่าสัญญา ${baht(mm.contract)} ฿ · รวมงวด ${baht(mm.payPlan)} ฿${Math.abs(mm.payGap) >= 1 ? ` · <span class="bad">ต่างจากมูลค่าสัญญา ${baht(mm.payGap)} ฿</span>` : ''}</span></div>
        ${(f.payments || []).length ? `<div style="overflow-x:auto"><table class="ot-table prj-pay-t"><thead><tr><th>งวด</th><th>เงื่อนไขการจ่าย</th><th class="n">%</th><th class="n">จำนวนเงิน (฿)</th><th>กำหนดจ่าย</th><th>จ่ายจริง</th><th>PO / ใบแจ้งหนี้</th><th>สถานะ</th></tr></thead>
          <tbody>${f.payments.map((x) => `<tr><td data-lbl="งวด"><b>${esc(x.no)}</b></td><td data-lbl="เงื่อนไข">${esc(x.term || '')}</td><td class="n" data-lbl="%">${x.pct ? pct1(x.pct) : '–'}</td>
            <td class="n" data-lbl="จำนวนเงิน"><b>${baht(x.amount)}</b></td><td data-lbl="กำหนดจ่าย">${d2(x.planDate)}</td><td data-lbl="จ่ายจริง">${d2(x.paidDate)}</td>
            <td data-lbl="PO / ใบแจ้งหนี้" class="row-sub">${esc([x.poNo, x.invoiceNo].filter(Boolean).join(' / ')) || '–'}</td><td data-lbl="สถานะ">${badge(R.payStatus[R.payState(x)])}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="3">รวม</td><td class="n">${baht(mm.payPlan)}</td><td colspan="4">จ่ายแล้ว ${baht(mm.paid)} ฿ · คงค้าง ${baht(mm.payPlan - mm.paid)} ฿</td></tr></tfoot></table></div>`
          : '<div class="empty">ยังไม่ได้ใส่งวดการจ่ายเงิน</div>'}</section>
      <section class="card"><div class="card-head"><h2>ค่าใช้จ่ายอื่น (นอกสัญญา)</h2></div>
        ${(f.costs || []).length ? `<div style="overflow-x:auto"><table class="num-table wide"><thead><tr><th>รายการ</th><th class="n">แผน (฿)</th><th class="n">จริง (฿)</th><th class="n">ส่วนต่าง</th></tr></thead>
          <tbody>${f.costs.map((x) => `<tr><td>${esc(x.name)}</td><td class="n">${baht(x.plan)}</td><td class="n">${baht(x.actual)}</td><td class="n ${R.num(x.actual) > R.num(x.plan) ? 'bad' : ''}">${baht(R.num(x.actual) - R.num(x.plan))}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td>รวม</td><td class="n">${baht(mm.otherPlan)}</td><td class="n">${baht(mm.otherAct)}</td><td class="n">${baht(mm.otherAct - mm.otherPlan)}</td></tr></tfoot></table></div>`
          : '<div class="empty">ไม่มีค่าใช้จ่ายอื่น (เช่น ค่าอะไหล่ ค่าติดตั้งไฟฟ้า ค่าวัสดุสิ้นเปลือง)</div>'}</section>`;
    const eb = document.getElementById('fEdit');
    if (eb) eb.onclick = () => financeEditor(p, view);
  }
  function financeEditor(p, view) {
    const f = JSON.parse(JSON.stringify(p.finance || { budget: 0, contractValue: 0, costs: [], payments: [] }));
    const m = modal(`<form class="card modal modal-xwide" id="ff" role="dialog" aria-modal="true" aria-labelledby="ft" novalidate><div class="card-pad">
      <h2 id="ft" style="margin:0 0 10px">งบประมาณ & งวดจ่าย — ${esc(p.code)}</h2>
      <div class="form" style="padding:0"><div class="field"><label for="fB">งบประมาณที่อนุมัติ (บาท)</label><input id="fB" type="number" min="0" step="0.01" value="${R.num(f.budget) || ''}"></div>
        <div class="field"><label for="fC">มูลค่าสัญญาผู้รับเหมา (บาท)</label><input id="fC" type="number" min="0" step="0.01" value="${R.num(f.contractValue) || ''}"><div class="hint">ใส่ % ของงวด ระบบคำนวณจำนวนเงินจากมูลค่าสัญญาให้</div></div></div>
      <h3 class="prj-h3">งวดการจ่ายเงิน</h3>
      <div style="overflow-x:auto"><table class="prj-edit-t"><thead><tr><th>งวด</th><th>เงื่อนไขการจ่าย</th><th>%</th><th>จำนวนเงิน (฿)</th><th>กำหนดจ่าย</th><th>สถานะ</th><th>จ่ายจริง</th><th>เลข PO</th><th>เลขใบแจ้งหนี้</th><th></th></tr></thead>
        <tbody id="fpBody"></tbody><tfoot><tr><td colspan="3"><button type="button" class="btn sm" id="fpAdd">+ เพิ่มงวด</button></td><td id="fpSum"></td><td colspan="6"></td></tr></tfoot></table></div>
      <h3 class="prj-h3">ค่าใช้จ่ายอื่น (นอกสัญญา)</h3>
      <div style="overflow-x:auto"><table class="prj-edit-t"><thead><tr><th>รายการ</th><th>แผน (฿)</th><th>จริง (฿)</th><th></th></tr></thead>
        <tbody id="fcBody"></tbody><tfoot><tr><td><button type="button" class="btn sm" id="fcAdd">+ เพิ่มรายการ</button></td><td colspan="3"></td></tr></tfoot></table></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="fOk">บันทึก</button></div></form>`);
    const $ = (id) => document.getElementById(id);
    const readPay = () => $('fpBody').querySelectorAll('tr').forEach((tr, i) => {
      const v = (k) => tr.querySelector(`[data-k="${k}"]`).value;
      Object.assign(f.payments[i], { no: i + 1, term: v('term').trim(), pct: Number(v('pct')) || 0, amount: Number(v('amount')) || 0, planDate: v('planDate'), status: v('status'),
        paidDate: v('paidDate'), poNo: v('poNo').trim(), invoiceNo: v('invoiceNo').trim() });
      if (f.payments[i].paidDate) f.payments[i].status = 'PAID';
    });
    const readCost = () => $('fcBody').querySelectorAll('tr').forEach((tr, i) => {
      const v = (k) => tr.querySelector(`[data-k="${k}"]`).value;
      Object.assign(f.costs[i], { name: v('name').trim(), plan: Number(v('plan')) || 0, actual: Number(v('actual')) || 0 });
    });
    const sumPay = () => { const s = f.payments.reduce((a, x) => a + R.num(x.amount), 0), cv = Number($('fC').value) || 0;
      $('fpSum').innerHTML = `<b class="${cv && Math.abs(s - cv) >= 1 ? 'warn-t' : ''}">${baht(s)}</b>${cv ? `<div class="row-sub">สัญญา ${baht(cv)}</div>` : ''}`; };
    const drawPay = () => {
      $('fpBody').innerHTML = f.payments.map((x, i) => `<tr><td><b>${i + 1}</b></td>
        <td><input data-k="term" maxlength="120" value="${esc(x.term || '')}" placeholder="เช่น มัดจำหลังลงนาม" aria-label="เงื่อนไขงวด ${i + 1}"></td>
        <td><input data-k="pct" type="number" min="0" max="100" step="0.01" value="${x.pct || ''}" class="w-num" aria-label="%"></td>
        <td><input data-k="amount" type="number" min="0" step="0.01" value="${x.amount || ''}" aria-label="จำนวนเงิน"></td>
        <td><input data-k="planDate" type="date" value="${esc(x.planDate || '')}" aria-label="กำหนดจ่าย"></td>
        <td><select data-k="status" aria-label="สถานะ">${['PLANNED', 'INVOICED', 'PAID'].map((k) => `<option value="${k}" ${(x.status || 'PLANNED') === k ? 'selected' : ''}>${esc(R.payStatus[k].th)}</option>`).join('')}</select></td>
        <td><input data-k="paidDate" type="date" value="${esc(x.paidDate || '')}" aria-label="วันที่จ่ายจริง"></td>
        <td><input data-k="poNo" maxlength="40" value="${esc(x.poNo || '')}" aria-label="เลข PO"></td>
        <td><input data-k="invoiceNo" maxlength="40" value="${esc(x.invoiceNo || '')}" aria-label="เลขใบแจ้งหนี้"></td>
        <td><button type="button" class="icon-btn sm" data-rmp="${i}" aria-label="ลบงวด">✕</button></td></tr>`).join('');
      sumPay();
    };
    const drawCost = () => {
      $('fcBody').innerHTML = f.costs.map((x, i) => `<tr><td><input data-k="name" maxlength="120" value="${esc(x.name || '')}" placeholder="เช่น ค่าเดินสายไฟ" aria-label="รายการ ${i + 1}"></td>
        <td><input data-k="plan" type="number" min="0" step="0.01" value="${x.plan || ''}" aria-label="แผน"></td><td><input data-k="actual" type="number" min="0" step="0.01" value="${x.actual || ''}" aria-label="จริง"></td>
        <td><button type="button" class="icon-btn sm" data-rmc="${i}" aria-label="ลบรายการ">✕</button></td></tr>`).join('');
    };
    // ใส่ % → คำนวณจำนวนเงินจากมูลค่าสัญญา · ใส่วันจ่ายจริง → สถานะ "จ่ายแล้ว"
    $('fpBody').addEventListener('input', (e) => {
      const tr = e.target.closest('tr'), k = e.target.dataset.k, cv = Number($('fC').value) || 0;
      if (k === 'pct' && cv) tr.querySelector('[data-k="amount"]').value = Math.round(cv * (Number(e.target.value) || 0)) / 100;
      if (k === 'paidDate' && e.target.value) tr.querySelector('[data-k="status"]').value = 'PAID';
      readPay(); sumPay();
    });
    $('fC').addEventListener('input', sumPay);
    $('fpBody').addEventListener('click', (e) => { const b = e.target.closest('[data-rmp]'); if (!b) return; readPay(); f.payments.splice(Number(b.dataset.rmp), 1); drawPay(); });
    $('fcBody').addEventListener('click', (e) => { const b = e.target.closest('[data-rmc]'); if (!b) return; readCost(); f.costs.splice(Number(b.dataset.rmc), 1); drawCost(); });
    $('fpAdd').onclick = () => { readPay(); f.payments.push({ id: R.uid(), no: f.payments.length + 1, term: '', pct: 0, amount: 0, planDate: '', status: 'PLANNED', paidDate: '', poNo: '', invoiceNo: '' }); drawPay(); };
    $('fcAdd').onclick = () => { readCost(); f.costs.push({ name: '', plan: 0, actual: 0 }); drawCost(); };
    if (!f.payments.length) { // เริ่มต้นด้วยงวดตัวอย่างที่ใช้บ่อย
      [['มัดจำหลังลงนามสัญญา', 30], ['ส่งมอบเครื่อง / ติดตั้งเสร็จ', 40], ['ผ่านการตรวจรับ (SAT)', 30]].forEach(([term, pct], i) =>
        f.payments.push({ id: R.uid(), no: i + 1, term, pct, amount: Math.round(R.num(f.contractValue) * pct) / 100, planDate: '', status: 'PLANNED', paidDate: '', poNo: '', invoiceNo: '' }));
    }
    drawPay(); drawCost();
    $('ff').onsubmit = async (e) => {
      e.preventDefault();
      readPay(); readCost();
      f.costs = f.costs.filter((x) => x.name || x.plan || x.actual);
      if (f.costs.some((x) => !x.name)) return toast('กรุณาใส่ชื่อรายการค่าใช้จ่าย', 'err');
      f.payments = f.payments.filter((x) => x.term || x.amount || x.planDate);
      const data = { budget: Number($('fB').value) || 0, contractValue: Number($('fC').value) || 0, costs: f.costs, payments: f.payments.map((x, i) => Object.assign(x, { no: i + 1 })) };
      $('fOk').disabled = true;
      try {
        await api.saveProjectFinance(p.id, data);
        m.close();
        toast('บันทึกงบประมาณ / งวดจ่ายแล้ว');
        await detailPage(view, p.id, new URLSearchParams('t=money'));
      } catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); $('fOk').disabled = false; }
    };
  }

  // ---------- แท็บ: บันทึกความคืบหน้า ----------
  function secLog(box, p, view) {
    const edit = canEdit(p);
    box.innerHTML = `<div class="card"><div class="card-head wrap"><h2>บันทึกความคืบหน้า</h2>${edit ? '<button type="button" class="btn sm primary" id="lgAdd">+ เพิ่มบันทึก</button>' : ''}</div>
      <ul class="timeline">${[...(p.updates || [])].reverse().map(updItem).join('') || '<li class="muted">ยังไม่มีบันทึก</li>'}</ul></div>`;
    const b = document.getElementById('lgAdd');
    if (!b) return;
    b.onclick = () => {
      const m = modal(`<form class="card modal" id="lf" role="dialog" aria-modal="true" aria-labelledby="lt" novalidate><div class="card-pad form">
        <h2 id="lt" class="full-row" style="margin:0">เพิ่มบันทึกความคืบหน้า</h2>
        <div class="field full"><label for="lH">หัวข้อ <span class="req">*</span></label><input id="lH" maxlength="120" placeholder="เช่น ประชุมติดตามงานกับผู้รับเหมา ครั้งที่ 3"></div>
        <div class="field full"><label for="lB">รายละเอียด</label><textarea id="lB" maxlength="3000" style="min-height:110px"></textarea></div></div>
        <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="lOk">บันทึก</button></div></form>`);
      document.getElementById('lf').onsubmit = async (e) => {
        e.preventDefault();
        const h = document.getElementById('lH').value.trim(), body = document.getElementById('lB').value.trim();
        if (!h) { document.getElementById('lH').focus(); return toast('กรุณาใส่หัวข้อ', 'err'); }
        document.getElementById('lOk').disabled = true;
        try { await saveAndReload(p, view, { updates: (p.updates || []).concat(logEntry(h + (body ? '\n' + body : ''))) }, 'เพิ่มบันทึกแล้ว', 'log'); m.close(); }
        catch (ex) { toast('บันทึกไม่สำเร็จ: ' + esc(ex.message), 'err'); document.getElementById('lOk').disabled = false; }
      };
    };
  }
})();

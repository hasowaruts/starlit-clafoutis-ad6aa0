// หน้าแผนบำรุงรักษาเชิงป้องกัน (PM): งาน PM, ปฏิทิน, แผนทั้งปี (52 สัปดาห์), รายการแผน, KPI, หน้างาน และฟอร์มแผน
(function () {
  const P = MFN.PM;
  const st = MFN.state;
  const api = MFN.api;
  const { esc, fmt, fmtDate, assetOf, techOf, toast, modal, can, icon } = MFN.ui;
  const role = () => st.user.role;
  const allow = (what) => P.can(what, role());

  const TABS = [['jobs', 'งาน PM'], ['calendar', 'ปฏิทิน'], ['year', 'แผนทั้งปี'], ['plans', 'แผน PM'], ['kpi', 'KPI']];
  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const DOW = ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'];
  const d2 = (s) => { const d = P.parse(s); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getFullYear() + 543).slice(2)}`; };

  // ---------- ข้อมูลที่ใช้ร่วม ----------
  const assetOfPlan = (p) => (p && p.assetId ? assetOf(p.assetId) : {
    id: '', code: 'อื่นๆ', name: (p && p.assetOtherName) || '-', location: (p && p.assetOtherLocation) || '-', zone: (p && p.assetOtherZone) || '-', other: true
  });
  const techName = (id) => { const t = techOf(id); return t ? t.name : ''; };
  // พื้นที่ของเครื่องจักร (ใช้กรองในปฏิทิน): "สถานที่ · โซน"
  const zoneOf = (p) => { const a = assetOfPlan(p); return [a.location, a.zone].filter((x) => x && x !== '-').join(' · '); };
  const badge = (s) => `<span class="badge tone-${P.status[s].tone}">${esc(P.status[s].th)}</span>`;
  function overdueTag(j) {
    if (!P.isOverdue(j)) return '';
    return ` <span class="badge plain tone-red">เกินกำหนด ${P.daysBetween(j.dueDate, P.today())} วัน</span>`;
  }
  // สถานะสำหรับแสดงสี: overdue / review / done / late / skipped / open / planned
  function cellState(j) {
    if (!j) return 'planned';
    if (j.status === 'SKIPPED') return 'skipped';
    if (j.status === 'VERIFIED') return P.onTime(j) ? 'done' : 'late';
    if (j.status === 'DONE') return 'review';
    return P.isOverdue(j) ? 'overdue' : 'open';
  }
  const STATE = {
    done: ['✓', 'ทำตามแผน'], late: ['✓', `ทำช้ากว่ากำหนด (เกิน ${P.GRACE} วัน)`], review: ['◐', 'รอตรวจรับ'],
    open: ['●', 'รอทำ / กำลังทำ'], overdue: ['!', 'เกินกำหนด'], skipped: ['–', 'ข้ามรอบ'], planned: ['○', 'วางแผนไว้'],
    part: ['⚙', 'กำหนดเปลี่ยนอะไหล่ (จากประวัติการซ่อม)']
  };
  const legend = (keys) => `<ul class="pm-legend">${keys.map((k) => `<li><span class="pm-cell s-${k}">${STATE[k][0]}</span>${STATE[k][1]}</li>`).join('')}</ul>`;

  async function loadAll() {
    if (api.pmGenerate) { try { await api.pmGenerate(); } catch (e) { /* ไม่ขัดการแสดงผล */ } }
    // กำหนดเปลี่ยนอะไหล่ (ประวัติการซ่อม) แสดงในปฏิทินด้วย — เฉพาะฝ่ายซ่อมบำรุง
    const parts = can('repair') && api.listPartSchedules ? api.listPartSchedules({ active: true }).catch(() => []) : [];
    const [plans, jobs, partDue] = await Promise.all([api.listPmPlans(), api.listPmJobs(), parts]);
    return { plans, jobs, partDue, planById: new Map(plans.map((p) => [p.id, p])) };
  }

  // ---------- หน้าแผน PM (แท็บ) ----------
  MFN.views.pm = async function (view, parts, query) {
    if (parts[1] === 'job' && parts[2]) return jobPage(view, parts[2]);
    if (parts[1] === 'plan' && parts[2]) return planPage(view, parts[2]);
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const data = await loadAll();
    if (!live()) return;
    const tab = TABS.some((t) => t[0] === query.get('tab')) ? query.get('tab') : 'jobs';
    const { jobs } = data;
    const t = P.today(), in7 = P.addDays(t, 7);
    const open = jobs.filter((j) => P.isOpen(j.status));
    const overdue = open.filter(P.isOverdue).length;
    const due7 = open.filter((j) => ['PLANNED', 'IN_PROGRESS'].includes(j.status) && j.dueDate >= t && j.dueDate <= in7).length;
    const review = open.filter((j) => j.status === 'DONE').length;
    const working = open.filter((j) => j.status === 'IN_PROGRESS').length;
    const m = monthStats(jobs, t.slice(0, 7) + '-01', t);
    const kpis = [
      ['เกินกำหนด', overdue, 'jobs&f=overdue', overdue > 0, 'alert', 'red'],
      ['ถึงกำหนดใน 7 วัน', due7, 'jobs&f=week', false, 'bell', 'blue'],
      ['กำลังทำ', working, 'jobs&f=working', false, 'wrench', 'amber'],
      ['รอตรวจรับ', review, 'jobs&f=review', false, 'check', 'violet'],
      ['PM Compliance เดือนนี้', m.due ? Math.round((m.onTime / m.due) * 100) + '%' : '—', 'kpi', false, 'inbox', 'green']
    ];
    view.innerHTML = `
      <div class="page-head"><div><h1>แผนบำรุงรักษาเชิงป้องกัน (PM)</h1>
        <p class="muted">${data.plans.filter((p) => p.active).length} แผน · ระบบสร้างงาน PM ให้อัตโนมัติก่อนครบกำหนด 7 วัน</p></div>
        ${allow('plan') ? '<a class="btn primary" href="#/pm/plan/new">+ สร้างแผน PM</a>' : ''}</div>
      <div class="kpis kpis-5">${kpis.map(([l, v, href, alert, ic, tone]) => `
        <a class="card kpi" href="#/pm?tab=${href}"><span class="kpi-ic tone-${tone}">${icon(ic)}</span>
          <div class="label">${l}</div><div class="value ${alert ? 'alert' : ''}">${v}</div></a>`).join('')}</div>
      <div class="pm-tabs seg" role="tablist">${TABS.map(([k, th]) =>
        `<button type="button" role="tab" data-tab="${k}" aria-pressed="${k === tab}" aria-selected="${k === tab}">${th}</button>`).join('')}</div>
      <div id="pmTab"></div>`;
    view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { location.hash = '#/pm?tab=' + b.dataset.tab; }));
    const box = document.getElementById('pmTab');
    ({ jobs: tabJobs, calendar: tabCalendar, year: tabYear, plans: tabPlans, kpi: tabKpi })[tab](box, data, query);
  };

  // ---------- แท็บ: งาน PM ----------
  function tabJobs(box, data, query) {
    const f = { f: query.get('f') || 'open', q: query.get('q') || '' };
    const filters = [['open', 'งานที่ยังไม่ปิดทั้งหมด'], ['overdue', 'เกินกำหนด'], ['week', 'ถึงกำหนดใน 7 วัน'], ['working', 'กำลังทำ'],
      ['review', 'รอตรวจรับ'], ['closed', 'ปิดแล้ว (90 วันล่าสุด)']];
    box.innerHTML = `<div class="card">
      <div class="filters">
        <input id="pq" type="search" placeholder="ค้นหาเลขที่ งาน PM เครื่องจักร ช่าง…" value="${esc(f.q)}">
        <select id="pf" aria-label="ตัวกรอง">${filters.map(([v, t]) => `<option value="${v}" ${v === f.f ? 'selected' : ''}>${t}</option>`).join('')}</select>
      </div><div id="pmList"></div></div>`;
    const t = P.today(), in7 = P.addDays(t, 7), from90 = P.addDays(t, -90);
    const draw = () => {
      const q = f.q.trim().toLowerCase();
      const rows = data.jobs.filter((j) => {
        const open = P.isOpen(j.status);
        if (f.f === 'open' && !open) return false;
        if (f.f === 'overdue' && !P.isOverdue(j)) return false;
        if (f.f === 'week' && !(['PLANNED', 'IN_PROGRESS'].includes(j.status) && j.dueDate >= t && j.dueDate <= in7)) return false;
        if (f.f === 'working' && j.status !== 'IN_PROGRESS') return false;
        if (f.f === 'review' && j.status !== 'DONE') return false;
        if (f.f === 'closed' && (open || j.dueDate < from90)) return false;
        if (q) {
          const p = data.planById.get(j.planId) || {}; const a = assetOfPlan(p);
          if (![j.number, p.title, a.name, a.code, a.location, a.zone, techName(j.technicianId)].join(' ').toLowerCase().includes(q)) return false;
        }
        return true;
      }).sort((a, b) => (f.f === 'closed' ? b.dueDate.localeCompare(a.dueDate) : a.dueDate.localeCompare(b.dueDate)));
      setNav(filters.find(([v]) => v === f.f)[1] + (f.q.trim() ? ` · ค้นหา "${f.q.trim()}"` : ''),
        rows.map((j) => ({ id: j.id, n: assetOfPlan(data.planById.get(j.planId) || {}).name })));
      document.getElementById('pmList').innerHTML = rows.length ? jobTable(rows, data) : '<div class="empty">ไม่มีงาน PM ตามเงื่อนไข</div>';
      document.querySelectorAll('#pmList tr[data-job]').forEach((tr) => tr.addEventListener('click', () => { location.hash = '#/pm/job/' + tr.dataset.job; }));
    };
    const sync = () => history.replaceState(null, '', `#/pm?tab=jobs&f=${f.f}${f.q ? '&q=' + encodeURIComponent(f.q) : ''}`);
    document.getElementById('pq').addEventListener('input', (e) => { f.q = e.target.value; sync(); draw(); });
    document.getElementById('pf').addEventListener('change', (e) => { f.f = e.target.value; sync(); draw(); });
    draw();
  }
  function jobTable(rows, data) {
    return `<div style="overflow-x:auto"><table class="pm-jobs">
      <thead><tr><th>งาน PM</th><th class="hide-sm">เครื่องจักร</th><th>กำหนด</th><th>สถานะ</th><th class="hide-sm">ช่าง</th></tr></thead>
      <tbody>${rows.map((j) => {
        const p = data.planById.get(j.planId) || {}; const a = assetOfPlan(p);
        return `<tr data-job="${esc(j.id)}">
          <td><div class="row-title">${esc(p.title || '-')}</div><div class="row-sub"><span class="mono">${esc(j.number)}</span> · ${esc(a.name)}</div></td>
          <td class="hide-sm"><div>${esc(a.name)}</div><div class="row-sub">${esc(a.location)} · ${esc(a.zone)}</div></td>
          <td><div>${d2(j.dueDate)}</div><div class="row-sub">${esc(P.reasons[j.dueReason])}</div></td>
          <td>${badge(j.status)}${overdueTag(j)}</td>
          <td class="hide-sm row-sub">${esc(techName(j.technicianId) || '—')}</td></tr>`;
      }).join('')}</tbody></table></div>`;
  }

  // ---------- ลำดับงานสำหรับปุ่ม ‹ ก่อนหน้า / ถัดไป › ในหน้างาน PM ----------
  // จำรายการที่เปิดดูล่าสุด (ปฏิทินตามตัวกรอง / แท็บงาน PM) → ไล่ตรวจเครื่องถัดไปได้โดยไม่ต้องกลับหน้าเดิม
  // ไม่มีรายการที่จำไว้ (เช่น เปิดจากลิงก์) → ใช้งาน PM ที่ครบกำหนดวันเดียวกัน เรียงตามชื่อเครื่อง
  const NAV_KEY = 'mfn.pmNav';
  let navSeq = null;                                        // { label, items: [{ id, n: ชื่อเครื่อง }] }
  function setNav(label, items) {
    navSeq = { label, items };
    try { sessionStorage.setItem(NAV_KEY, JSON.stringify(navSeq)); } catch (e) { /* ใช้ในหน่วยความจำต่อได้ */ }
  }
  function getNav() {
    if (!navSeq) { try { navSeq = JSON.parse(sessionStorage.getItem(NAV_KEY) || 'null'); } catch (e) { navSeq = null; } }
    return navSeq;
  }
  function navBar(seq, id, where) {
    const i = seq.items.findIndex((x) => x.id === id);
    if (i < 0 || seq.items.length < 2) return '';
    const btn = (x, dir) => x
      ? `<a class="btn pm-nav-btn ${dir}" href="#/pm/job/${esc(x.id)}" data-pmnav><span class="pm-nav-arrow" aria-hidden="true">${dir === 'prev' ? '‹' : '›'}</span>
          <span class="pm-nav-txt"><small>${dir === 'prev' ? 'ก่อนหน้า' : 'ถัดไป'}</small><b>${esc(x.n || '')}</b></span></a>`
      : `<span class="btn pm-nav-btn ${dir}" aria-disabled="true"><span class="pm-nav-arrow" aria-hidden="true">${dir === 'prev' ? '‹' : '›'}</span>
          <span class="pm-nav-txt"><small>${dir === 'prev' ? 'ก่อนหน้า' : 'ถัดไป'}</small><b>${dir === 'prev' ? 'งานแรก' : 'งานสุดท้าย'}</b></span></span>`;
    return `<nav class="pm-nav pm-nav-${where}" aria-label="เลื่อนไปงาน PM ก่อนหน้า / ถัดไป">${btn(seq.items[i - 1], 'prev')}
      <div class="pm-nav-pos"><b>${i + 1} / ${seq.items.length}</b><span>${esc(seq.label)}</span></div>${btn(seq.items[i + 1], 'next')}</nav>`;
  }

  // ปุ่มกลับไปหน้าปฏิทิน: เดือนที่เปิดดูล่าสุด (ถ้ามี) ไม่งั้นเดือนของวันที่ที่ส่งมา — คงตัวกรองที่เลือกไว้
  let lastCalMonth = null, lastCalFilter = '';
  function calBack(date) {
    const m = lastCalMonth || (date ? String(date).slice(0, 7) : '');
    return `<a class="btn sm back-cal" href="#/pm?tab=calendar${m ? '&m=' + m : ''}${m === lastCalMonth ? lastCalFilter : ''}">📅 กลับไปหน้าปฏิทิน</a>`;
  }

  // ---------- แท็บ: ปฏิทินรายเดือน ----------
  function tabCalendar(box, data, query) {
    const ym = /^\d{4}-\d{2}$/.test(query.get('m') || '') ? query.get('m') : P.today().slice(0, 7);
    lastCalMonth = ym;
    const [y, mo] = ym.split('-').map(Number);
    const first = `${ym}-01`, last = P.ymd(new Date(y, mo, 0));
    const items = monthItems(data, first, last);
    const prev = P.ymd(new Date(y, mo - 2, 1)).slice(0, 7), next = P.ymd(new Date(y, mo, 1)).slice(0, 7);
    // % สำเร็จรายวัน = ตรวจรับแล้ว (ตรงเวลา/ล่าช้า) ÷ งานทั้งหมดของวัน (ไม่นับงานที่ข้ามรอบ)
    const dayPct = (ds, list) => {
      const all = list.filter((x) => x.state !== 'skipped' && x.state !== 'part');
      if (!all.length) return '';
      const ok = all.filter((x) => x.state === 'done' || x.state === 'late').length;
      const pct = Math.round((ok / all.length) * 100);
      const tone = pct === 100 ? 'ok' : ds < P.today() ? 'bad' : ds === P.today() ? 'now' : 'future';
      return `<span class="cal-pct ${tone}" title="สำเร็จ ${ok} จาก ${all.length} งาน">${pct}% <small>(${ok}/${all.length})</small></span>`;
    };
    const startPad = (P.parse(first).getDay() + 6) % 7;
    const days = Number(last.slice(8));
    // ตัวกรอง (ใช้ได้ทั้งมือถือและจอใหญ่) — เก็บไว้ใน URL: d=วันที่ s=สถานะ a=เครื่องจักร z=พื้นที่ q=ค้นหา
    const f = { d: query.get('d') || '', s: query.get('s') || '', a: query.get('a') || '', z: query.get('z') || '', q: query.get('q') || '' };
    if (f.d && f.d.slice(0, 7) !== ym) f.d = '';
    const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    const dayList = uniq(items.map((x) => x.date)).sort();
    const opt = (v, t, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`;
    const stateKeys = ['planned', 'open', 'overdue', 'review', 'done', 'late', 'skipped', 'part'].filter((k) => items.some((x) => x.state === k));
    const filterQs = () => ['d', 's', 'a', 'z', 'q'].filter((k) => f[k]).map((k) => `&${k}=${encodeURIComponent(f[k])}`).join('');
    const match = (x, skip) => (skip === 'd' || !f.d || x.date === f.d) && (skip === 's' || !f.s || x.state === f.s) &&
      (skip === 'a' || !f.a || x.label === f.a) && (skip === 'z' || !f.z || x.zoneText === f.z) &&
      (!f.q || [x.label, x.title, x.number, x.tech, x.zoneText].join(' ').toLowerCase().includes(f.q.trim().toLowerCase()));
    const count = (k, v) => items.filter((x) => match(x, k) && (k === 'd' ? x.date === v : k === 's' ? x.state === v : k === 'a' ? x.label === v : x.zoneText === v)).length;
    box.innerHTML = `<div class="card">
      <div class="card-head"><div class="cal-nav">
        <a class="btn sm" href="#/pm?tab=calendar&m=${prev}" aria-label="เดือนก่อน">‹</a>
        <h2>${MONTHS_FULL[mo - 1]} ${y + 543}</h2>
        <a class="btn sm" href="#/pm?tab=calendar&m=${next}" aria-label="เดือนถัดไป">›</a></div>
        <a class="btn sm" href="#/pm?tab=calendar">เดือนนี้</a></div>
      <div class="filters cal-filters">
        <label class="cf"><span>วันที่</span><select id="cfD"></select></label>
        <label class="cf"><span>สถานะ</span><select id="cfS"></select></label>
        <label class="cf"><span>เครื่องจักร</span><select id="cfA"></select></label>
        <label class="cf"><span>พื้นที่</span><select id="cfZ"></select></label>
        <label class="cf cf-q"><span>ค้นหา</span><input id="cfQ" type="search" placeholder="งาน PM, เลขที่งาน, ช่าง…" value="${esc(f.q)}"></label>
        <div class="cf-act">${ym === P.today().slice(0, 7) ? '<button type="button" class="btn sm" id="cfToday">วันนี้</button>' : ''}
          <button type="button" class="btn sm" id="cfClear">ล้างตัวกรอง</button></div>
      </div>
      <div class="card-pad">
        <div class="row-sub cal-count" id="cfCount"></div>
        <div class="cal-grid" id="calGrid"></div>
        <div class="cal-agenda" id="calAgenda"></div>
        ${legend(['planned', 'open', 'overdue', 'review', 'done', 'late', 'skipped'].concat(items.some((x) => x.state === 'part') ? ['part'] : []))}
      </div></div>`;
    const el = (id) => document.getElementById(id);
    const draw = () => {
      lastCalFilter = filterQs();
      history.replaceState(null, '', `#/pm?tab=calendar&m=${ym}${lastCalFilter}`);
      // ตัวเลือกแต่ละช่องแสดงจำนวนงานตามตัวกรองช่องอื่น
      el('cfD').innerHTML = opt('', `ทุกวัน (${dayList.length} วันที่มีงาน)`, f.d) +
        dayList.map((ds) => opt(ds, `${d2(ds)}${ds === P.today() ? ' (วันนี้)' : ''} · ${count('d', ds)} งาน`, f.d)).join('');
      el('cfS').innerHTML = opt('', 'ทุกสถานะ', f.s) + stateKeys.map((k) => opt(k, `${STATE[k][0]} ${STATE[k][1]} (${count('s', k)})`, f.s)).join('');
      el('cfA').innerHTML = opt('', 'ทุกเครื่องจักร', f.a) + uniq(items.map((x) => x.label)).map((v) => opt(v, `${v} (${count('a', v)})`, f.a)).join('');
      el('cfZ').innerHTML = opt('', 'ทุกพื้นที่', f.z) + uniq(items.map((x) => x.zoneText)).map((v) => opt(v, `${v} (${count('z', v)})`, f.z)).join('');
      const shown = items.filter((x) => match(x));
      const active = ['d', 's', 'a', 'z', 'q'].filter((k) => f[k]).length;
      setNav((f.d ? `งาน PM ${d2(f.d)}` : `งาน PM ${MONTHS_FULL[mo - 1]} ${y + 543}`) + (active > (f.d ? 1 : 0) ? ' (ตามตัวกรอง)' : ''),
        shown.filter((x) => x.href.startsWith('#/pm/job/')).map((x) => ({ id: x.href.slice(9), n: x.label })));
      el('cfCount').textContent = active ? `แสดง ${shown.length} จาก ${items.length} งานในเดือนนี้ (ใช้ตัวกรอง ${active} ช่อง)` : `${items.length} งานในเดือนนี้`;
      el('cfClear').hidden = !active;
      let cells = '';
      for (let i = 0; i < startPad; i++) cells += '<div class="cal-day out"></div>';
      for (let d = 1; d <= days; d++) {
        const ds = `${ym}-${String(d).padStart(2, '0')}`;
        const list = shown.filter((x) => x.date === ds);
        const dim = f.d && f.d !== ds ? ' dim' : '';
        // % สำเร็จของวัน คิดจากงานทั้งหมดของวันนั้น (ไม่ขึ้นกับตัวกรอง)
        cells += `<div class="cal-day ${ds === P.today() ? 'today' : ''}${dim}"><div class="cal-n"><button type="button" class="cal-pick" data-pick="${ds}" title="กรองเฉพาะวันนี้">${d}</button>${dayPct(ds, items.filter((x) => x.date === ds))}</div>
          ${list.map((x) => `<a class="cal-chip s-${x.state}" href="${x.href}" title="${esc(x.title + ' · ' + STATE[x.state][1])}">${esc(x.label)}</a>`).join('')}</div>`;
      }
      el('calGrid').innerHTML = DOW.map((x) => `<div class="cal-dow">${x}</div>`).join('') + cells;
      const byDay = uniq(shown.map((x) => x.date)).sort();
      el('calAgenda').innerHTML = byDay.length ? byDay.map((ds) => `
          <div class="ag-day"><div class="ag-date ${ds === P.today() ? 'today' : ''}">${d2(ds)} ${dayPct(ds, items.filter((x) => x.date === ds))}</div>
            ${shown.filter((x) => x.date === ds).map((x) => `<a class="ag-item" href="${x.href}"><span class="pm-cell s-${x.state}">${STATE[x.state][0]}</span>
              <span><b>${esc(x.label)}</b><span class="row-sub"> · ${esc(x.title)}${x.zoneText ? ' · ' + esc(x.zoneText) : ''}${x.tech ? ' · ช่าง ' + esc(x.tech) : ''}</span></span></a>`).join('')}</div>`).join('')
        : `<div class="empty">${items.length ? 'ไม่มีงาน PM ตามตัวกรองที่เลือก' : 'ไม่มีงาน PM ในเดือนนี้'}</div>`;
    };
    [['cfD', 'd'], ['cfS', 's'], ['cfA', 'a'], ['cfZ', 'z']].forEach(([id, k]) => el(id).addEventListener('change', (e) => { f[k] = e.target.value; draw(); }));
    el('cfQ').addEventListener('input', (e) => { f.q = e.target.value; draw(); });
    el('cfClear').addEventListener('click', () => { Object.keys(f).forEach((k) => { f[k] = ''; }); el('cfQ').value = ''; draw(); });
    if (el('cfToday')) el('cfToday').addEventListener('click', () => { f.d = P.today(); draw(); });
    // จอใหญ่: คลิกเลขวันที่ในปฏิทิน = กรองวันนั้น (คลิกซ้ำ = ยกเลิก)
    el('calGrid').addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]'); if (!b) return;
      f.d = f.d === b.dataset.pick ? '' : b.dataset.pick; draw();
    });
    draw();
  }
  // งานจริง + วันที่วางแผนไว้ (ยังไม่มีงาน) ในช่วงวันที่
  function monthItems(data, from, to) {
    const out = [];
    const jobDates = new Map();
    data.jobs.forEach((j) => {
      if (!jobDates.has(j.planId)) jobDates.set(j.planId, new Set());
      jobDates.get(j.planId).add(j.dueDate);
      if (j.dueDate < from || j.dueDate > to) return;
      const p = data.planById.get(j.planId) || {};
      out.push({ date: j.dueDate, state: cellState(j), label: assetOfPlan(p).name, title: p.title || '', href: '#/pm/job/' + j.id,
        number: j.number || '', tech: techName(j.technicianId), zoneText: zoneOf(p) });
    });
    data.plans.forEach((p) => P.projection(p, from, to, jobDates.get(p.id)).forEach((d) => {
      out.push({ date: d, state: 'planned', label: assetOfPlan(p).name, title: p.title, href: '#/pm/plan/' + p.id, number: '', tech: '', zoneText: zoneOf(p) });
    }));
    (data.partDue || []).forEach((s) => {
      if (s.dueDate < from || s.dueDate > to) return;
      const p = { assetId: s.assetId };
      out.push({ date: s.dueDate, state: 'part', label: assetOfPlan(p).name, title: 'เปลี่ยน ' + s.partName + (s.qty ? ' ×' + s.qty : ''),
        href: '#/repair/asset/' + encodeURIComponent(s.assetId), number: '', tech: '', zoneText: zoneOf(p) });
    });
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label, 'th'));
  }

  // ---------- แท็บ: แผนทั้งปี 52 สัปดาห์ (Plan vs Actual) ----------
  function tabYear(box, data, query) {
    const y = Number(query.get('y')) || Number(P.today().slice(0, 4));
    const nW = P.weeksInYear(y);
    const plans = data.plans.filter((p) => p.active || data.jobs.some((j) => j.planId === p.id && j.dueDate.startsWith(String(y))))
      .sort((a, b) => assetOfPlan(a).name.localeCompare(assetOfPlan(b).name, 'th') || a.title.localeCompare(b.title, 'th'));
    const wk = (ds) => { const w = P.isoWeek(ds); return w.year === y ? w.week : null; };
    const curW = P.isoWeek(P.today());
    // แถวละแผน: สัปดาห์ → สถานะ
    const grid = plans.map((p) => {
      const cells = {};
      const jobDates = new Set();
      data.jobs.filter((j) => j.planId === p.id).forEach((j) => {
        jobDates.add(j.dueDate);
        const w = wk(j.dueDate); if (w == null) return;
        cells[w] = { state: cellState(j), href: '#/pm/job/' + j.id, title: `${j.number} · ${d2(j.dueDate)} · ${P.status[j.status].th}` };
      });
      P.projection(p, `${y - 1}-12-25`, `${y + 1}-01-07`, jobDates).forEach((d) => {
        const w = wk(d); if (w != null && !cells[w]) cells[w] = { state: 'planned', href: '#/pm/plan/' + p.id, title: 'วางแผนไว้ ' + d2(d) };
      });
      return { p, cells };
    });
    // แถวหัวตาราง: เดือน (นับจากวันจันทร์ของแต่ละสัปดาห์)
    const monday = (w) => { const jan4 = P.parse(`${y}-01-04`); const d = new Date(jan4); d.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7) + (w - 1) * 7); return d; };
    const monthSpans = [];
    for (let w = 1; w <= nW; w++) {
      const m = monday(w).getMonth(); const lastSpan = monthSpans[monthSpans.length - 1];
      if (lastSpan && lastSpan.m === m) lastSpan.n++; else monthSpans.push({ m, n: 1 });
    }
    const totalPlan = grid.reduce((a, r) => a + Object.keys(r.cells).length, 0);
    // สัปดาห์แรกของแต่ละเดือน (ใช้กับปุ่มกระโดดไปเดือน)
    const monthStarts = []; let wAt = 1;
    monthSpans.forEach((s) => {
      // สัปดาห์ต้นปีที่เริ่มในเดือน ธ.ค. ปีก่อน / ท้ายปีที่เป็น ม.ค. ปีหน้า ไม่นับเป็นปุ่มเดือน
      const spill = (s.m === 11 && wAt < 5) || (s.m === 0 && wAt > 40);
      if (!spill && !monthStarts.some((x) => x.m === s.m)) monthStarts.push({ m: s.m, w: wAt });
      wAt += s.n;
    });
    box.innerHTML = `<div class="card">
      <div class="card-head wrap"><div class="cal-nav">
        <a class="btn sm" href="#/pm?tab=year&y=${y - 1}" aria-label="ปีก่อน">‹</a><h2>แผน PM ประจำปี ${y + 543} (${y})</h2>
        <a class="btn sm" href="#/pm?tab=year&y=${y + 1}" aria-label="ปีถัดไป">›</a></div>
        <button type="button" class="btn sm" id="yearCsv">⬇ ดาวน์โหลด CSV (Excel)</button></div>
      ${plans.length ? `<div class="yr-nav" role="toolbar" aria-label="เลื่อนตารางแผนทั้งปี">
        <button type="button" class="btn sm" data-yr="prev" aria-label="เลื่อนไปเดือนก่อน">◀</button>
        <div class="yr-months">${monthStarts.map((s) => `<button type="button" class="btn sm" data-yr-w="${s.w}" data-yr-m="${s.m}">${MONTHS[s.m]}</button>`).join('')}</div>
        <button type="button" class="btn sm" data-yr="next" aria-label="เลื่อนไปเดือนถัดไป">▶</button>
        ${curW.year === y ? '<button type="button" class="btn sm primary" data-yr="now">สัปดาห์นี้</button>' : ''}
        <span class="row-sub yr-hint">กดค้างแล้วลากตารางเพื่อเลื่อนได้</span></div>
      <div class="year-wrap" id="yearWrap" tabindex="0" aria-label="ตารางแผน PM ทั้งปี (ใช้ปุ่มลูกศรเลื่อนได้)"><table class="year-table">
        <thead><tr><th class="yr-plan" rowspan="2">เครื่องจักร / งาน PM</th>${monthSpans.map((s) => `<th colspan="${s.n}" class="yr-m">${MONTHS[s.m]}</th>`).join('')}</tr>
          <tr>${Array.from({ length: nW }, (_, i) => `<th class="yr-w ${curW.year === y && curW.week === i + 1 ? 'cur' : ''}" data-w="${i + 1}">${i + 1}</th>`).join('')}</tr></thead>
        <tbody>${grid.map(({ p, cells }) => `<tr>
          <th class="yr-plan"><a href="#/pm/plan/${esc(p.id)}">${esc(assetOfPlan(p).name)}</a><div class="row-sub">${esc(p.title)} · ${esc(P.freqLabel(p))}</div></th>
          ${Array.from({ length: nW }, (_, i) => {
            const c = cells[i + 1]; const cur = curW.year === y && curW.week === i + 1 ? ' cur' : '';
            return c ? `<td class="yr-c${cur}"><a class="pm-cell s-${c.state}" href="${c.href}" title="${esc(c.title)}">${STATE[c.state][0]}</a></td>` : `<td class="yr-c${cur}"></td>`;
          }).join('')}</tr>`).join('')}</tbody></table></div>
        <div class="card-pad">${legend(['planned', 'open', 'overdue', 'review', 'done', 'late', 'skipped'])}
          <div class="row-sub">${plans.length} แผน · ${totalPlan} รอบในปีนี้ · แผนตามชั่วโมงเดินเครื่องแสดงเฉพาะรอบที่สร้างงานแล้ว · คอลัมน์สีฟ้า = สัปดาห์นี้</div></div>`
      : '<div class="empty">ยังไม่มีแผน PM</div>'}</div>`;
    yearScroller(box, curW.year === y ? curW.week : 0);
    const btn = document.getElementById('yearCsv');
    if (btn) btn.onclick = () => {
      const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const code = { done: '✓', late: '✓ช้า', review: 'รอตรวจรับ', open: 'รอทำ', overdue: 'เกินกำหนด', skipped: 'ข้าม', planned: 'P' };
      const head = ['รหัสเครื่อง', 'เครื่องจักร', 'ตำแหน่ง', 'โซน', 'งาน PM', 'รอบ'].concat(Array.from({ length: nW }, (_, i) => 'W' + (i + 1)));
      const lines = grid.map(({ p, cells }) => { const a = assetOfPlan(p);
        return [a.other ? '' : a.code, a.name, a.location, a.zone, p.title, P.freqLabel(p)]
          .concat(Array.from({ length: nW }, (_, i) => (cells[i + 1] ? code[cells[i + 1].state] : ''))).map(q).join(','); });
      download(`pm-plan-${y}.csv`, [head.map(q).join(',')].concat(lines).join('\r\n'));
    };
  }
  // ตารางแผนทั้งปี: ปุ่มกระโดดไปเดือน/สัปดาห์นี้, ลากเพื่อเลื่อน, ไฮไลต์เดือนที่กำลังดู
  function yearScroller(box, curWeek) {
    const wrap = box.querySelector('#yearWrap');
    if (!wrap) return;
    // วัดตำแหน่งจากแถวแรกของตาราง (หัวตารางเป็น sticky ค่า offsetLeft จะเพี้ยนตามการเลื่อน)
    const row = wrap.querySelector('tbody tr');
    const stickyW = () => (row && row.children[0] ? row.children[0].offsetWidth : 0);
    const weekX = (w) => { const c = row && row.children[w]; return c ? c.offsetLeft - stickyW() : 0; };
    const go = (x, smooth = true) => wrap.scrollTo({ left: Math.max(0, x), behavior: smooth ? 'smooth' : 'auto' });
    const months = [...box.querySelectorAll('[data-yr-w]')];
    // เดือนที่อยู่ซ้ายสุดของพื้นที่ที่มองเห็น
    const curMonth = () => { let i = 0; months.forEach((b, k) => { if (weekX(Number(b.dataset.yrW)) <= wrap.scrollLeft + 4) i = k; }); return i; };
    // ไฮไลต์ทุกเดือนที่มองเห็นอยู่ในตาราง
    const mark = () => {
      const L = wrap.scrollLeft, R = L + wrap.clientWidth - stickyW();
      months.forEach((b, k) => {
        const a = weekX(Number(b.dataset.yrW)), z = months[k + 1] ? weekX(Number(months[k + 1].dataset.yrW)) : wrap.scrollWidth;
        b.classList.toggle('on', Math.min(z, R) - Math.max(a, L) > 13);
      });
    };
    months.forEach((b) => b.addEventListener('click', () => go(weekX(Number(b.dataset.yrW)))));
    box.querySelectorAll('[data-yr]').forEach((b) => b.addEventListener('click', () => {
      const a = b.dataset.yr;
      if (a === 'now') return go(weekX(Math.max(1, curWeek - 2)));
      const i = curMonth() + (a === 'next' ? 1 : -1);
      if (months[i]) go(weekX(Number(months[i].dataset.yrW)));
      else go(a === 'next' ? wrap.scrollWidth : 0);
    }));
    let raf = 0;
    wrap.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(mark); }, { passive: true });
    // ลากด้วยเมาส์เพื่อเลื่อน (มือถือ/ทัชแพดเลื่อนได้อยู่แล้ว)
    let drag = null;
    wrap.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, l: wrap.scrollLeft, t: wrap.scrollTop, moved: false };
    });
    wrap.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
      if (!drag.moved) { drag.moved = true; wrap.classList.add('dragging'); wrap.setPointerCapture(e.pointerId); }
      wrap.scrollLeft = drag.l - dx; wrap.scrollTop = drag.t - dy;
    });
    const endDrag = () => { if (drag && drag.moved) setTimeout(() => wrap.classList.remove('dragging'), 0); drag = null; };
    wrap.addEventListener('pointerup', endDrag);
    wrap.addEventListener('pointercancel', endDrag);
    // ลากแล้วปล่อยบนลิงก์ ไม่ให้เปิดลิงก์
    wrap.addEventListener('click', (e) => { if (wrap.classList.contains('dragging')) { e.preventDefault(); e.stopPropagation(); } }, true);
    // คีย์บอร์ด: ลูกศรซ้าย/ขวา = ทีละ 4 สัปดาห์
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); go(wrap.scrollLeft + (e.key === 'ArrowRight' ? 1 : -1) * 4 * 26); }
    });
    if (curWeek) go(weekX(Math.max(1, curWeek - 2)), false);
    mark();
  }
  function download(name, text) {
    const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- แท็บ: รายการแผน PM ----------
  // ตัวกรองตาราง (จำค่าไว้ระหว่างเปลี่ยนหน้า)
  const planFilter = { q: '', freq: '', due: '', last: '', tech: '' };
  function tabPlans(box, data, query) {
    const showOff = query.get('off') === '1';
    const open = new Map(); data.jobs.filter((j) => P.isOpen(j.status)).forEach((j) => open.set(j.planId, j));
    // ตัวกรอง "แผนที่ปิดใช้งาน" ต้องเห็นแผนที่เอาเครื่องหมายถูกออกด้วย
    const allPlans = data.plans.slice().sort((a, b) => assetOfPlan(a).name.localeCompare(assetOfPlan(b).name, 'th'));
    const all = allPlans.filter((p) => showOff || p.active);
    const t = P.today();
    const isDue = (p) => (p.useCalendar && p.nextDueDate < t) || (p.useMeter && P.meterLeft(p) <= 0);
    const dueWithin = (p, n) => p.useCalendar && p.nextDueDate >= t && p.nextDueDate <= P.addDays(t, n);
    const F = planFilter;
    const match = (p) => {
      if (F.q) {
        const a = assetOfPlan(p);
        if (![a.name, a.code, a.location, a.zone, p.title].join(' ').toLowerCase().includes(F.q.toLowerCase())) return false;
      }
      if (F.freq && P.freqLabel(p) !== F.freq) return false;
      if (F.due === 'over' && !isDue(p)) return false;
      if (F.due === 'd7' && !dueWithin(p, 7)) return false;
      if (F.due === 'd30' && !dueWithin(p, 30)) return false;
      if (F.due === 'open' && !open.has(p.id)) return false;
      if (F.due === 'closed' && (open.has(p.id) || !p.active)) return false;
      if (F.due === 'off' && p.active) return false;
      if (F.due === 'meter' && !p.useMeter) return false;
      if (F.last === 'never' && p.lastDoneDate) return false;
      if (F.last === 'd7' && !(p.lastDoneDate && p.lastDoneDate >= P.addDays(t, -7))) return false;
      if (F.last === 'd30' && !(p.lastDoneDate && p.lastDoneDate >= P.addDays(t, -30))) return false;
      if (F.last === 'old' && !(p.lastDoneDate && p.lastDoneDate < P.addDays(t, -30))) return false;
      if (F.tech === '-' && p.technicianId) return false;
      if (F.tech && F.tech !== '-' && p.technicianId !== F.tech) return false;
      return true;
    };
    const opts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const freqs = [...new Set(allPlans.map((p) => P.freqLabel(p)))].sort((a, b) => a.localeCompare(b, 'th'));
    const techs = [...new Set(allPlans.map((p) => p.technicianId).filter(Boolean))].map((id) => [id, techName(id) || id]).sort((a, b) => a[1].localeCompare(b[1], 'th'));
    const filterRow = `<tr class="filter-row">
      <th><input type="search" data-f="q" placeholder="🔍 ค้นหาเครื่อง / งาน PM" value="${esc(F.q)}" aria-label="ค้นหาเครื่องจักรหรืองาน PM"></th>
      <th><select data-f="freq" aria-label="กรองรอบ">${opts([['', 'ทุกรอบ']].concat(freqs.map((x) => [x, x])), F.freq)}</select></th>
      <th><select data-f="due" aria-label="กรองครบกำหนดถัดไป">${opts([['', 'ทั้งหมด'], ['over', 'เลยกำหนด / ถึงรอบแล้ว'], ['d7', 'ภายใน 7 วัน'], ['d30', 'ภายใน 30 วัน'], ['open', 'มีงานเปิดอยู่'], ['closed', 'งานปิดแล้ว (ไม่มีงานเปิดอยู่)'], ['off', 'แผนที่ปิดใช้งาน (เอาเครื่องหมายถูกออก)'], ['meter', 'ใช้ชั่วโมงเดินเครื่อง']], F.due)}</select></th>
      <th class="hide-sm"><select data-f="last" aria-label="กรองทำล่าสุด">${opts([['', 'ทั้งหมด'], ['never', 'ยังไม่เคยทำ'], ['d7', 'ภายใน 7 วัน'], ['d30', 'ภายใน 30 วัน'], ['old', 'นานกว่า 30 วัน']], F.last)}</select></th>
      <th class="hide-sm"><select data-f="tech" aria-label="กรองช่างประจำ">${opts([['', 'ทุกคน'], ['-', 'ยังไม่กำหนด']].concat(techs), F.tech)}</select></th>
      <th><button type="button" class="btn sm" id="fclear">ล้าง</button></th></tr>`;
    const nextTxt = (p) => {
      const a = [];
      if (p.useCalendar) a.push(`${d2(p.nextDueDate)}${p.nextDueDate < P.today() ? ' <span class="badge plain tone-red">เลยกำหนด</span>' : ''}`);
      if (p.useMeter) { const left = P.meterLeft(p); a.push(`${left <= 0 ? '<span class="badge plain tone-red">ถึงรอบแล้ว</span>' : 'อีก ' + P.fmtNum(left) + ' ชม.'} <span class="row-sub">(ตอนนี้ ${P.fmtNum(p.meterCurrent)} ชม.)</span>`); }
      return a.join('<br>');
    };
    const rowsHtml = (rows) => rows.map((p) => { const a = assetOfPlan(p); const j = open.get(p.id);
          return `<tr data-plan="${esc(p.id)}" class="${p.active ? '' : 'muted'}">
            <td><div class="row-title">${esc(a.name)}</div><div class="row-sub">${esc(p.title)} · ${(p.checklist || []).length} รายการตรวจ${p.active ? '' : ' · ปิดใช้งาน'}</div></td>
            <td>${esc(P.freqLabel(p))}</td>
            <td>${nextTxt(p)}${j ? `<div class="row-sub">งานเปิดอยู่: <a href="#/pm/job/${esc(j.id)}" data-stop>${esc(j.number)}</a></div>` : ''}</td>
            <td class="hide-sm">${p.lastDoneDate ? d2(p.lastDoneDate) : '<span class="muted">—</span>'}</td>
            <td class="hide-sm row-sub">${esc(techName(p.technicianId) || '—')}</td>
            <td class="nowrap">${p.useMeter && allow('meter') && p.active ? `<button type="button" class="btn sm" data-meter="${esc(p.id)}">บันทึกชั่วโมง</button>` : ''}
              ${allow('plan') && p.active && !j ? `<button type="button" class="btn sm" data-now="${esc(p.id)}">สร้างงานตอนนี้</button>` : ''}</td></tr>`; }).join('');
    box.innerHTML = `<div class="card">
      <div class="card-head wrap"><h2>แผน PM ทั้งหมด (<span id="pcount">${all.length}</span>)</h2>
        <label class="check"><input type="checkbox" id="showOff" ${showOff ? 'checked' : ''}> แสดงแผนที่ปิดใช้งาน</label>
        ${role() === 'admin' ? '<button type="button" class="btn sm" id="pmImp" title="อัปโหลดไฟล์ ตาราง PM ประจำเดือน แล้วปรับแผนในระบบให้ตรงกับไฟล์">📥 นำเข้าตาราง PM (Excel)</button>' : ''}</div>
      ${allPlans.length ? `<div style="overflow-x:auto"><table class="pm-plans">
        <thead><tr><th>เครื่องจักร / งาน PM</th><th>รอบ</th><th>ครบกำหนดถัดไป</th><th class="hide-sm">ทำล่าสุด</th><th class="hide-sm">ช่างประจำ</th><th></th></tr>${filterRow}</thead>
        <tbody id="ptbody"></tbody></table></div>`
      : `<div class="empty">ยังไม่มีแผน PM${allow('plan') ? ' — กด “+ สร้างแผน PM” เพื่อเริ่มต้น' : ''}</div>`}</div>`;
    document.getElementById('showOff').onchange = (e) => { location.hash = '#/pm?tab=plans' + (e.target.checked ? '&off=1' : ''); };
    const ib = document.getElementById('pmImp');
    if (ib) ib.onclick = () => importTableModal(data);
    const tbody = document.getElementById('ptbody');
    if (!tbody) return;
    const draw = () => {
      const rows = (F.due === 'off' ? allPlans : all).filter(match);
      const on = Object.values(F).some(Boolean);
      document.getElementById('pcount').textContent = on ? `${rows.length} จาก ${F.due === 'off' ? allPlans.length : all.length}` : all.length;
      tbody.innerHTML = rows.length ? rowsHtml(rows) : '<tr><td colspan="6"><div class="empty">ไม่มีแผน PM ตามตัวกรอง</div></td></tr>';
      box.querySelectorAll('.filter-row [data-f]').forEach((el) => el.classList.toggle('on', !!F[el.dataset.f]));
    };
    box.querySelectorAll('.filter-row [data-f]').forEach((el) => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', () => { F[el.dataset.f] = el.value.trim(); draw(); }));
    document.getElementById('fclear').onclick = () => {
      Object.keys(F).forEach((k) => { F[k] = ''; });
      box.querySelectorAll('.filter-row [data-f]').forEach((el) => { el.value = ''; });
      draw();
    };
    // คลิกแถว / ปุ่มในแถว (ผูกที่ tbody ครั้งเดียว เพราะแถววาดใหม่ทุกครั้งที่กรอง)
    tbody.addEventListener('click', async (e) => {
      const m = e.target.closest('[data-meter]');
      if (m) { meterModal(data.planById.get(m.dataset.meter)); return; }
      const b = e.target.closest('[data-now]');
      if (b) {
        b.disabled = true;
        try { const j = await api.pmCreateJob(b.dataset.now); toast(`สร้างงาน <b>${esc(j.number)}</b> แล้ว`); location.hash = '#/pm/job/' + j.id; }
        catch (err) { toast('สร้างงานไม่สำเร็จ: ' + esc(err.message), 'err'); b.disabled = false; }
        return;
      }
      if (e.target.closest('button, [data-stop]')) return;
      const tr = e.target.closest('tr[data-plan]');
      if (tr) location.hash = '#/pm/plan/' + tr.dataset.plan;
    });
    draw();
  }
  function meterModal(p) {
    const m = modal(`<form class="card modal" id="mf" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="card-pad">
      <h2 id="mt">บันทึกชั่วโมงเดินเครื่อง</h2>
      <div class="muted" style="font-size:14px">${esc(assetOfPlan(p).name)} · ${esc(p.title)}</div>
      <div class="field"><label for="mh">ชั่วโมงเดินเครื่องปัจจุบัน (ชม.) <span class="req">*</span></label>
        <input id="mh" type="number" inputmode="decimal" min="0" step="0.1" value="${esc(p.meterCurrent)}">
        <div class="hint">ทำ PM ครั้งล่าสุดที่ ${P.fmtNum(p.meterAtLast)} ชม. · ถึงรอบที่ ${P.fmtNum(p.meterAtLast + p.meterInterval)} ชม.
          — ระบบจะสร้างงาน PM เมื่อถึง 90% ของรอบ</div></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="mok">บันทึก</button></div></form>`);
    document.getElementById('mf').onsubmit = async (e) => {
      e.preventDefault();
      const v = document.getElementById('mh').value;
      if (v === '' || Number(v) < 0) { toast('กรุณาระบุชั่วโมงเดินเครื่อง', 'err'); return; }
      try { await api.pmSetMeter(p.id, v); m.close(); toast('บันทึกชั่วโมงเดินเครื่องแล้ว'); MFN.app.route(); }
      catch (err) { toast('บันทึกไม่สำเร็จ: ' + esc(err.message), 'err'); }
    };
  }

  // ---------- นำเข้า "ตาราง PM ประจำเดือน" (Excel) → ปรับแผนในระบบให้ตรงกับไฟล์ (เฉพาะ Admin) ----------
  // ไฟล์: แผ่นงาน "ตารางPM NEW" — แถว "วันที่" ตามด้วยรายชื่อเครื่องของแต่ละวัน (ชื่อ + จำนวนเครื่อง) และห้องท้ายคอลัมน์
  // วันในเดือน 2 วัน (ห่างกัน ≥ 10 วัน) = ทุก 2 สัปดาห์ · 1 วัน = เดือนละครั้ง
  // ผลเทียบ: ปรับวัน · เพิ่มแผนใหม่ · ลบแผน (รวมงานทุกเดือน) ที่ไม่มีในไฟล์ · ตรงกันแล้ว
  const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().replace(/เเ/g, 'แ');
  // เทียบชื่อเครื่องแบบยืดหยุ่น (กฎเดียวกับ tools/import-pm.ps1)
  function normName(s) {
    s = clean(s).toLowerCase();
    s = s.replace(/เครื่อง/g, '').replace(/เคริ่อง/g, '').replace(/หม้อ/g, '').replace(/ด้วย/g, '').replace(/ตัวใหญ่/g, 'ใหญ่').replace(/แบบ/g, '').trim();
    s = s.replace(/วินชั่น/g, 'วินซิ่งค์').replace(/สายพานสีน้ำตาลเตาอิตาลี่/g, 'สายพานเตาอิตาลี่').replace(/^ตัดบาร์$/, 'ตัดพิชซ่าบาร์');
    s = s.replace(/เทสรอยรั่ว/g, 'เทสรั่ว').replace(/หนึ่ง/g, 'นึ่ง').replace(/พีระมิด/g, 'ปิระมิด').replace(/ออมเลท/g, 'ออมเล็ต').replace(/เตาอบ/g, 'เตา').replace(/ร์/g, '');
    s = s.replace(/lac/g, 'rack').replace(/ing ?jet/g, 'ink jet').replace(/ฟิมส์/g, 'ฟิล์ม').replace(/cazone/g, 'คาโซเน่').replace(/พิช/g, 'พิซ').replace(/ซีล/g, 'ซิล');
    s = s.replace(/[็-๎]/g, '').replace(/ู/g, 'ุ').replace(/ี/g, 'ิ').replace(/ื/g, 'ึ');
    return s.replace(/[\s,.\-()/\\]+/g, '');
  }
  function zoneOfRoom(room) {
    if (/สุก/.test(room) && !/ดิบ/.test(room)) return 'โซนสุก';
    if (/ดิบ/.test(room) && !/สุก/.test(room)) return 'โซนดิบ';
    if (/รอบนอก/.test(room) && !/สุก|ดิบ/.test(room)) return 'รอบนอก';
    if (/สโตร์/.test(room)) return 'สโตร์';
    return '';
  }
  async function readPmTable(file) {
    const XLSX = await MFN.STOCK.libs.xlsx();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const sheet = wb.SheetNames.find((n) => /ตาราง\s*PM/i.test(n)) || wb.SheetNames[0];
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '', raw: false });
    const cell = (r, c) => clean((rows[r] || [])[c]);
    const map = new Map();
    for (let r = 0; r < rows.length; r++) {
      if (cell(r, 0) !== 'วันที่') continue;
      for (let c = 1; c <= 8; c++) {
        const day = cell(r, c); if (!/^\d{1,2}$/.test(day)) continue;
        const entries = []; let room = '';
        for (let k = r + 1; k <= r + 30 && k < rows.length; k++) {
          if (['วันที่', 'หมายเหตุ'].includes(cell(k, 0))) break;
          const v = cell(k, c); if (!v || /^\d+\s*(รายการ|เครื่อง)$/.test(v)) continue;
          if (/^\d+\s*รายการ$/.test(cell(k + 1, c))) { room = v; break; }
          entries.push(v);
        }
        entries.forEach((e) => {
          const m = e.match(/^(.*?)\s+([1-9]\d?)$/);
          const name = m ? m[1].trim() : e, count = m ? Number(m[2]) : 0, nk = normName(name);
          if (!nk) return;
          const key = nk + '|' + normName(room);
          if (!map.has(key)) map.set(key, { key, nk, name, count: 0, room, days: [] });
          const g = map.get(key);
          if (!g.days.includes(Number(day))) g.days.push(Number(day));
          g.count = Math.max(g.count, count);
        });
      }
    }
    const list = [...map.values()];
    list.forEach((g) => {
      g.days.sort((a, b) => a - b);
      const two = g.days.length >= 2 && g.days[g.days.length - 1] - g.days[0] >= 10;
      g.iv = two ? 2 : 1; g.unit = two ? 'week' : 'month';
    });
    return { sheet, list };
  }
  // วันครบกำหนดถัดไป (ตั้งแต่วันนี้) ที่ตรงกับวันที่ในเดือน — วันที่เกินจำนวนวันของเดือน = วันสุดท้ายของเดือน
  function nextByDays(days) {
    let s = P.today();
    for (let i = 0; i < 70; i++, s = P.addDays(s, 1)) {
      const d = P.parse(s), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      if (days.some((x) => x === d.getDate() || (x > last && d.getDate() === last))) return s;
    }
    return P.today();
  }
  // จับคู่แผนในระบบ ↔ รายการในไฟล์ → รายการที่ต้องทำ
  function diffPmTable(list, data) {
    const open = new Map(); data.jobs.filter((j) => P.isOpen(j.status)).forEach((j) => open.set(j.planId, j));
    const info = (p) => {
      const nm = assetOfPlan(p).name, cnt = Number((nm.match(/\((\d+)\s*เครื่อง\)/) || [])[1] || 0);
      const keys = [normName(nm.replace(/\(\s*\d+\s*เครื่อง\s*\)/, ''))];
      const t = clean(p.title).replace(/\(.*?\)/g, '').trim();
      if (t && !/^(pm\b|ตรวจเช็คทั่วไป$|เปลี่ยนใหม่)/i.test(t)) keys.push(normName(t));
      return { p, name: nm, cnt, keys: keys.filter(Boolean) };
    };
    const pick = (cands, x) => cands.find((e) => x.cnt && e.count === x.cnt) || cands[0];
    const act = data.plans.filter((p) => p.active && p.useCalendar).map(info);
    const claimed = new Set(), match = new Map();
    act.forEach((x) => { const c = list.filter((e) => x.keys.includes(e.nk)); if (c.length) { const e = pick(c, x); match.set(x.p.id, e); claimed.add(e); } });
    act.filter((x) => !match.has(x.p.id)).forEach((x) => {
      const c = list.filter((e) => x.keys.some((k) => k.length >= 4 && e.nk.length >= 4 && (e.nk.includes(k) || k.includes(e.nk))));
      if (!c.length) return;
      const free = c.filter((e) => !claimed.has(e));
      const e = pick(free.length ? free : c, x); match.set(x.p.id, e); claimed.add(e);
    });
    // รายการในไฟล์ที่ไม่มีแผนใช้งานอยู่ → ถ้ามีแผนที่ปิดใช้งานชื่อตรงกัน ให้เปิดใช้งานใหม่ ไม่งั้นสร้างแผนใหม่
    const off = data.plans.filter((p) => !p.active).map(info);
    const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const out = { update: [], create: [], remove: [], ok: [] };
    act.forEach((x) => {
      const e = match.get(x.p.id);
      if (!e) { out.remove.push({ x, jobs: data.jobs.filter((j) => j.planId === x.p.id).length }); return; }
      const cur = (x.p.monthDays || []).map(Number).sort((a, b) => a - b);
      if (same(cur, e.days) && x.p.intervalUnit === e.unit && Number(x.p.intervalValue) === e.iv) out.ok.push({ x, e });
      else out.update.push({ x, e, cur, job: open.get(x.p.id) });
    });
    list.filter((e) => !claimed.has(e)).forEach((e) => {
      const y = off.find((o) => o.keys.includes(e.nk));
      out.create.push({ e, reuse: y ? y.p : null });
    });
    return out;
  }
  function importTableModal(data) {
    const daysTxt = (a) => (a && a.length ? 'วันที่ ' + a.join(', ') : '—');
    const freqTxt = (e) => (e.unit === 'week' ? 'ทุก 2 สัปดาห์' : 'เดือนละครั้ง');
    const m = modal(`<div class="card modal pm-imp" role="dialog" aria-modal="true" aria-labelledby="pit"><div class="card-pad">
      <h2 id="pit">นำเข้าตาราง PM ประจำเดือน (Excel)</h2>
      <p class="muted" style="margin:0 0 10px;font-size:14px">เลือกไฟล์ <b>ตาราง PM ประจำเดือน</b> (แผ่นงาน "ตารางPM NEW") ระบบจะเทียบกับแผน PM ที่ใช้งานอยู่ แล้วแสดงสิ่งที่จะเปลี่ยนให้ตรวจก่อนบันทึก · ไฟล์ใช้อ่านค่าอย่างเดียว ไม่ถูกเก็บ</p>
      <label class="btn" style="display:inline-flex"><input type="file" id="pif" accept=".xlsx,.xls" hidden>📂 เลือกไฟล์ Excel</label> <span id="pifn" class="muted"></span>
      <div id="pires" style="margin-top:12px"></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="button" class="btn primary" id="pigo" disabled>ปรับแผนตามไฟล์</button></div></div>`);
    let D = null;
    const res = document.getElementById('pires'), go = document.getElementById('pigo');
    const sec = (k, title, tone, rows, head, note) => (rows.length ? `<details class="pm-imp-sec" ${k === 'ok' ? '' : 'open'}><summary><span class="badge tone-${tone}">${rows.length}</span> ${title}</summary>
      ${note ? `<p class="row-sub" style="margin:4px 0">${note}</p>` : ''}
      <div style="overflow-x:auto"><table class="pm-imp-t"><thead><tr>${k === 'ok' ? '' : '<th></th>'}${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div></details>` : '');
    const ck = (k, i) => `<td><input type="checkbox" data-k="${k}" data-i="${i}" checked aria-label="เลือกรายการนี้"></td>`;
    document.getElementById('pif').onchange = async (ev) => {
      const f = ev.target.files[0]; if (!f) return;
      document.getElementById('pifn').textContent = f.name;
      res.innerHTML = '<p class="muted">กำลังอ่านไฟล์…</p>'; go.disabled = true;
      try {
        const t = await readPmTable(f);
        if (!t.list.length) throw new Error('ไม่พบรายการเครื่องจักรในไฟล์ (ต้องมีแถว "วันที่" ตามด้วยรายชื่อเครื่อง)');
        D = diffPmTable(t.list, data);
        const n = D.update.length + D.create.length + D.remove.length;
        res.innerHTML = `<p style="margin:0 0 8px">อ่านแผ่นงาน <b>${esc(t.sheet)}</b>: ${t.list.length} รายการเครื่องจักร · ${n ? `ต้องเปลี่ยน <b>${n}</b> รายการ` : '<b class="good">แผนในระบบตรงกับไฟล์แล้ว</b>'}</p>
          ${sec('update', 'ปรับวันที่ทำ PM', 'amber', D.update.map((u, i) => `<tr>${ck('update', i)}<td>${esc(u.x.name)}</td><td>${daysTxt(u.cur)}</td><td>→ <b>${daysTxt(u.e.days)}</b> (${freqTxt(u.e)})</td><td class="row-sub">${u.job && u.job.status === 'PLANNED' && !u.e.days.includes(P.parse(u.job.dueDate).getDate()) ? 'ยกเลิกงานที่ยังไม่เริ่ม ' + esc(u.job.number) : ''}</td></tr>`),
            '<th>เครื่องจักร</th><th>เดิม</th><th>ตามไฟล์</th><th></th>')}
          ${sec('create', 'เพิ่มแผนใหม่ (มีในไฟล์ แต่ยังไม่มีในระบบ)', 'blue', D.create.map((c, i) => `<tr>${ck('create', i)}<td>${esc(c.e.name)}${c.e.count > 1 ? ` (${c.e.count} เครื่อง)` : ''}</td><td>${daysTxt(c.e.days)} · ${freqTxt(c.e)}</td><td class="row-sub">${esc(c.e.room)}${c.reuse ? ' · เปิดใช้แผนเดิมที่ปิดไว้' : ''}</td></tr>`),
            '<th>เครื่องจักร</th><th>วันที่ทำ PM</th><th>ห้อง</th>')}
          ${sec('remove', 'ลบแผน (ไม่มีในไฟล์) — ลบงานทุกเดือนด้วย กู้คืนไม่ได้', 'red', D.remove.map((r, i) => `<tr>${ck('remove', i)}<td>${esc(r.x.name)}</td><td class="row-sub">${esc(r.x.p.title)} · ${esc(P.freqLabel(r.x.p))}</td><td>${r.jobs} งาน</td></tr>`),
            '<th>เครื่องจักร</th><th>แผน</th><th>งานที่จะลบ</th>', 'เอาเครื่องหมายถูกออก = ไม่ลบรายการนั้น')}
          ${sec('ok', 'ตรงกับไฟล์แล้ว', 'green', D.ok.map((o) => `<tr><td>${esc(o.x.name)}</td><td>${daysTxt(o.e.days)}</td><td class="row-sub">${esc(o.e.name)}</td></tr>`),
            '<th>เครื่องจักร</th><th>วันที่ทำ PM</th><th>ชื่อในไฟล์</th>')}`;
        go.disabled = !n;
      } catch (ex) { res.innerHTML = `<p class="bad">อ่านไฟล์ไม่สำเร็จ: ${esc(ex.message)}</p>`; }
    };
    go.onclick = async () => {
      const sel = (k) => [...res.querySelectorAll(`input[data-k="${k}"]:checked`)].map((el) => D[k][Number(el.dataset.i)]);
      const U = sel('update'), C = sel('create'), X = sel('remove');
      if (!U.length && !C.length && !X.length) { toast('ยังไม่ได้เลือกรายการ', 'err'); return; }
      const jobsDel = X.reduce((s, r) => s + r.jobs, 0);
      if (X.length && !confirm(`ยืนยันลบแผน PM ${X.length} แผน และงานทั้งหมด ${jobsDel} งาน (รวมเดือนที่ผ่านมา)?\nลบแล้วกู้คืนไม่ได้`)) return;
      go.disabled = true;
      let done = 0, fail = [];
      const step = () => { go.textContent = `กำลังบันทึก… ${++done}/${U.length + C.length + X.length}`; };
      for (const u of U) {
        try {
          if (u.job && u.job.status === 'PLANNED' && !u.e.days.includes(P.parse(u.job.dueDate).getDate())) await api.pmAdminDelete(u.x.p.id, true);
          await api.savePmPlan(Object.assign({}, u.x.p, { useCalendar: true, intervalValue: u.e.iv, intervalUnit: u.e.unit, monthDays: u.e.days, nextDueDate: nextByDays(u.e.days) }));
        } catch (ex) { fail.push(u.x.name + ': ' + ex.message); }
        step();
      }
      for (const c of C) {
        const e = c.e, name = e.count > 1 ? `${e.name} (${e.count} เครื่อง)` : e.name;
        const base = c.reuse ? Object.assign({}, c.reuse, { active: true }) : {
          title: 'PM ตามตารางประจำเดือน', assetId: null, assetOtherName: name, assetOtherLocation: e.room, assetOtherZone: zoneOfRoom(e.room),
          useMeter: false, technicianId: '', estMinutes: 60, checklist: P.TEMPLATE.slice(0, 5).map((x) => Object.assign({}, x)),
          notes: `นำเข้าจากตาราง PM ประจำเดือน · วันที่ ${e.days.join(', ')}${e.count ? ` · ${e.count} เครื่อง` : ''}`, active: true };
        try { await api.savePmPlan(Object.assign(base, { useCalendar: true, intervalValue: e.iv, intervalUnit: e.unit, monthDays: e.days, nextDueDate: nextByDays(e.days) })); }
        catch (ex) { fail.push(name + ': ' + ex.message); }
        step();
      }
      for (const r of X) {
        try { await api.pmAdminDelete(r.x.p.id, false); } catch (ex) { fail.push(r.x.name + ': ' + ex.message); }
        step();
      }
      m.close();
      if (fail.length) toast(`บันทึกไม่สำเร็จ ${fail.length} รายการ: ${esc(fail.slice(0, 3).join(' · '))}`, 'err');
      else toast(`ปรับแผนตามไฟล์แล้ว: ปรับวัน ${U.length} · เพิ่ม ${C.length} · ลบ ${X.length}`);
      MFN.app.route();
    };
  }

  // ---------- แท็บ: KPI ----------
  // งานที่ถึงกำหนดในช่วง → ทำแล้ว / ทำตามแผน / ค้าง
  // ไม่นับงานที่ยังอยู่ในระยะผ่อนผัน (ครบกำหนดไม่เกิน GRACE วัน และยังไม่ส่งผล) เพราะยังไม่ถือว่าช้า
  function monthStats(jobs, from, to) {
    const end = to < P.today() ? to : P.today();
    const graceEnd = P.addDays(P.today(), -P.GRACE);
    const due = jobs.filter((j) => j.dueDate >= from && j.dueDate <= end && (!['PLANNED', 'IN_PROGRESS'].includes(j.status) || j.dueDate < graceEnd));
    const done = due.filter((j) => ['DONE', 'VERIFIED'].includes(j.status));
    return { due: due.length, done: done.length, onTime: due.filter(P.onTime).length, skipped: due.filter((j) => j.status === 'SKIPPED').length,
      overdue: due.filter(P.isOverdue).length, list: due };
  }
  function tabKpi(box, data, query) {
    const t = P.today(), y = Number(t.slice(0, 4)), mo = Number(t.slice(5, 7));
    const ranges = {
      month: ['เดือนนี้', t.slice(0, 7) + '-01', t],
      last: ['เดือนที่แล้ว', P.ymd(new Date(y, mo - 2, 1)), P.ymd(new Date(y, mo - 1, 0))],
      q3: ['3 เดือนล่าสุด', P.ymd(new Date(y, mo - 3, 1)), t],
      year: [`ปีนี้ (${y + 543})`, `${y}-01-01`, t]
    };
    const r = ranges[query.get('r')] ? query.get('r') : 'year';
    const [, from, to] = ranges[r];
    const s = monthStats(data.jobs, from, to);
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
    const bar = (label, a, b, extra) => { const v = pct(a, b);
      return `<div class="kbar"><div class="kb-l">${esc(label)}</div><div class="kb-track"><i class="${v == null ? '' : v >= 90 ? 'good' : v >= 75 ? 'mid' : 'bad'}" style="width:${v || 0}%"></i></div>
        <div class="kb-v"><b>${v == null ? '—' : v + '%'}</b> <span class="row-sub">${a}/${b}${extra || ''}</span></div></div>`; };
    // รายเดือนของปีนี้
    const months = Array.from({ length: mo }, (_, i) => { const f = P.ymd(new Date(y, i, 1)), l = P.ymd(new Date(y, i + 1, 0)); return { i, ...monthStats(data.jobs, f, l) }; });
    // แยกตามโซน / ช่าง
    const groupBy = (keyOf) => { const g = new Map();
      s.list.forEach((j) => { const k = keyOf(j) || 'ไม่ระบุ'; const v = g.get(k) || { due: 0, onTime: 0, done: 0 }; v.due++; if (P.onTime(j)) v.onTime++; if (['DONE', 'VERIFIED'].includes(j.status)) v.done++; g.set(k, v); });
      return [...g.entries()].sort((a, b) => b[1].due - a[1].due); };
    const byZone = groupBy((j) => assetOfPlan(data.planById.get(j.planId)).zone);
    const byTech = groupBy((j) => techName(j.technicianId));
    box.innerHTML = `
      <div class="filters card report-filters"><label class="flt"><span>ช่วงเวลา</span><select id="kr">${Object.entries(ranges).map(([k, v]) =>
        `<option value="${k}" ${k === r ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>
        <div class="row-sub" style="align-self:center">นับงานที่ครบกำหนด ${d2(from)} – ${d2(to < t ? to : t)} · “ทำตามแผน” = ส่งผลภายใน ${P.GRACE} วันหลังครบกำหนด</div></div>
      <div class="kpis kpis-5">
        <div class="card kpi"><div class="label">PM Compliance (ทำตามแผน)</div><div class="value">${pct(s.onTime, s.due) == null ? '—' : pct(s.onTime, s.due) + '%'}</div><div class="kpi-sub">${s.onTime} จาก ${s.due} งาน</div></div>
        <div class="card kpi"><div class="label">ทำเสร็จทั้งหมด</div><div class="value">${pct(s.done, s.due) == null ? '—' : pct(s.done, s.due) + '%'}</div><div class="kpi-sub">${s.done} งาน (รวมที่ทำช้า)</div></div>
        <div class="card kpi"><div class="label">งานที่ถึงกำหนด</div><div class="value">${s.due}</div><div class="kpi-sub">ในช่วงที่เลือก</div></div>
        <div class="card kpi"><div class="label">ค้าง / เกินกำหนด</div><div class="value ${s.overdue ? 'alert' : ''}">${s.overdue}</div><div class="kpi-sub">ยังไม่ส่งผล</div></div>
        <div class="card kpi"><div class="label">ข้ามรอบ</div><div class="value">${s.skipped}</div><div class="kpi-sub">ไม่นับเป็นทำตามแผน</div></div>
      </div>
      <div class="grid grid-2">
        <section class="card"><div class="card-head"><h2>PM Compliance รายเดือน ปี ${y + 543}</h2></div>
          <div class="card-pad">${months.map((m) => bar(MONTHS_FULL[m.i], m.onTime, m.due)).join('')}
            <div class="row-sub" style="margin-top:8px">สีเขียว ≥ 90% · สีเหลือง 75–89% · สีแดง &lt; 75%</div></div></section>
        <div class="stack">
          <section class="card"><div class="card-head"><h2>แยกตามโซน</h2></div><div class="card-pad">${byZone.length ? byZone.map(([k, v]) => bar(k, v.onTime, v.due)).join('') : '<div class="empty">ไม่มีข้อมูล</div>'}</div></section>
          <section class="card"><div class="card-head"><h2>แยกตามช่าง</h2></div><div class="card-pad">${byTech.length ? byTech.map(([k, v]) => bar(k, v.onTime, v.due)).join('') : '<div class="empty">ไม่มีข้อมูล</div>'}</div></section>
        </div></div>`;
    document.getElementById('kr').onchange = (e) => { location.hash = '#/pm?tab=kpi&r=' + e.target.value; };
  }

  // ---------- หน้างาน PM ----------
  async function jobPage(view, id) {
    const live = MFN.app.current();
    if (!view.querySelector('[data-pmjob="' + id + '"]')) MFN.ui.showLoading(view);
    const [j, plans] = await Promise.all([api.getPmJob(id), api.listPmPlans()]);
    if (!live()) return;
    // ลำดับงานสำหรับปุ่มก่อนหน้า/ถัดไป
    let seq = getNav();
    if (!seq || !seq.items.some((x) => x.id === j.id)) {
      try {
        const nameOf = (pid) => assetOfPlan(plans.find((x) => x.id === pid) || {}).name;
        const same = (await api.listPmJobs()).filter((x) => x.dueDate === j.dueDate && x.status !== 'SKIPPED')
          .map((x) => ({ id: x.id, n: nameOf(x.planId) })).sort((a, b) => a.n.localeCompare(b.n, 'th'));
        if (!same.some((x) => x.id === j.id)) same.push({ id: j.id, n: nameOf(j.planId) });
        seq = { label: `งาน PM ${d2(j.dueDate)}`, items: same };
      } catch (e) { seq = null; }
      if (!live()) return;
    }
    const p = plans.find((x) => x.id === j.planId) || {};
    const a = assetOfPlan(p);
    const stopped = j.status === 'SKIPPED';
    const idx = P.flow.indexOf(j.status);
    const logAt = (labels) => [...(j.log || [])].reverse().find((l) => labels.includes(l.action));
    const quick = logAt(['Approve รวดเดียว (Admin)']);
    const at = { PLANNED: logAt(['สร้างงาน PM', 'สร้างงาน PM นอกรอบ']), IN_PROGRESS: logAt(['เริ่มทำ PM']) || quick, DONE: logAt(['บันทึกผล ส่งตรวจรับ']) || quick, VERIFIED: logAt(['ตรวจรับ ปิดงาน']) || quick };
    const steps = P.flow.map((s, i) => {
      let cls = '';
      if (!stopped) { if (i <= idx) cls = 'done'; else if (i === idx + 1) cls = 'current'; }
      else if (at[s]) cls = 'done';
      const h = at[s];
      return `<div class="step ${cls}"><div class="dot">${cls === 'done' ? '✓' : i + 1}</div>
        <div class="st-name">${esc({ PLANNED: 'สร้างงาน', IN_PROGRESS: 'เริ่มทำ PM', DONE: 'ส่งผล', VERIFIED: 'ตรวจรับ' }[s])}</div>
        <div class="st-owner">${esc(P.flowOwner[s])}</div>
        ${cls === 'current' ? '<div class="when st-wait">รอดำเนินการ</div>' : h && cls ? `<div class="when">${esc(h.by)}<br>${fmt(h.at)}</div>` : ''}</div>`;
    }).join('');
    const canWork = allow('work') && j.status === 'IN_PROGRESS';
    // แก้ไขรูปได้ตลอดจนกว่าหัวหน้างานจะตรวจรับ: ระหว่างทำ (พร้อมบันทึกผล) หรือรอตรวจรับ (ปุ่มบันทึกรูปแยก)
    const canPhoto = allow('work') && ['IN_PROGRESS', 'DONE'].includes(j.status);
    const photoOnly = canPhoto && !canWork;
    const canQuick = role() === 'admin' && ['PLANNED', 'IN_PROGRESS', 'DONE'].includes(j.status);
    const fails = (j.results || []).map((r, i) => ({ r, c: j.checklist[i] })).filter((x) => x.r && x.r.ok === false);
    const acts = [];
    if (j.status === 'PLANNED' && allow('work')) acts.push('<button class="btn primary" data-a="start">เริ่มทำ PM</button>');
    if (j.status === 'DONE' && allow('verify')) acts.push('<button class="btn primary" data-a="verify">ตรวจรับ ปิดงาน</button>', '<button class="btn danger" data-a="reject">ส่งกลับแก้ไข</button>');
    if (['PLANNED', 'IN_PROGRESS'].includes(j.status) && allow('plan')) acts.push('<button class="btn" data-a="assign">มอบหมายช่าง</button>', '<button class="btn danger" data-a="skip">ข้ามรอบนี้</button>');
    const waitTxt = { PLANNED: 'รอช่างซ่อมบำรุงกด “เริ่มทำ PM”', IN_PROGRESS: 'รอช่างบันทึกผลตาม Checklist', DONE: 'รอหัวหน้างานซ่อมบำรุงตรวจรับ', VERIFIED: 'งาน PM นี้ปิดแล้ว', SKIPPED: 'ข้ามรอบนี้แล้ว' }[j.status];

    view.innerHTML = `<div data-pmjob="${esc(j.id)}">
      <div class="back-row"><a class="back" href="#/pm">← กลับไปแผน PM</a>${calBack(j.dueDate)}</div>
      ${seq ? navBar(seq, j.id, 'top') : ''}
      <div class="page-head"><div><div class="muted mono">${esc(j.number)}</div>
        <div class="detail-title"><h1>${esc(p.title || 'งาน PM')}</h1>${badge(j.status)}${overdueTag(j)}</div>
        <p class="muted">${esc(a.name)} · ครบกำหนด ${d2(j.dueDate)} (${esc(P.reasons[j.dueReason])})</p></div></div>
      <div class="card" style="margin-bottom:16px"><div class="stepper">${steps}</div>
        ${stopped ? `<div class="stopped tone-gray">ข้ามรอบนี้ — ${esc((logAt(['ข้ามรอบนี้']) || {}).note || '')}</div>` : ''}</div>
      <div class="grid grid-2">
        <div class="stack">
          <form class="card" id="clForm" novalidate>
            <div class="card-head"><h2>Checklist (${j.checklist.length} รายการ)</h2>${canQuick ? '<button type="button" class="btn primary approve-all" id="approveAll" title="ข้อที่ยังไม่ได้ตรวจ = ผ่าน แล้วตรวจรับ ปิดงานทันที (เฉพาะ Admin)">✓ Approve รวดเดียว</button>' : canWork ? '<span class="muted" style="font-size:13px">ตรวจให้ครบทุกข้อ</span>' : ''}</div>
            <ol class="checklist">${j.checklist.map((c, i) => checkItem(c, (j.results || [])[i] || {}, i, canWork)).join('')}</ol>
            <div class="card-pad form" style="border-top:1px solid var(--border)">
              ${p.useMeter ? `<div class="field"><label for="meter">ชั่วโมงเดินเครื่อง ณ วันที่ทำ PM ${canWork ? '<span class="req">*</span>' : ''}</label>
                ${canWork ? `<input id="meter" type="number" inputmode="decimal" min="0" step="0.1" value="${esc(j.meterAtDone != null ? j.meterAtDone : p.meterCurrent)}">` : `<div class="readonly">${j.meterAtDone != null ? P.fmtNum(j.meterAtDone) + ' ชม.' : '—'}</div>`}</div>` : ''}
              <div class="field full"><label for="jnote">หมายเหตุ / สิ่งที่พบ</label>
                ${canWork ? `<textarea id="jnote" style="min-height:80px" placeholder="เช่น เปลี่ยนสายพาน 1 เส้น, พบรอยรั่วเล็กน้อย">${esc(j.note)}</textarea>` : `<p class="desc">${esc(j.note || '—')}</p>`}</div>
              <div class="field full"><label>รูปภาพ ${canWork ? '<span class="req">*</span> ' : ''}<span class="muted" style="font-weight:400">(อย่างน้อย ${P.MIN_PHOTOS} รูป ก่อนส่งตรวจรับ · สูงสุด ${P.MAX_PHOTOS} รูป)</span></label>
                ${canPhoto ? `<div class="dropzone" id="pdrop" tabindex="0" role="button">แตะเพื่อถ่าย/เลือกรูป (${P.MIN_PHOTOS}–${P.MAX_PHOTOS} รูป)</div><input type="file" id="pfiles" accept="image/*" multiple hidden>` : ''}
                <div class="thumbs" id="pthumbs">${canPhoto ? '' : MFN.ui.thumbsHtml(j.attachments) || '<span class="muted">—</span>'}</div>
                ${photoOnly ? `<div class="photo-edit"><span class="row-sub">แก้ไข/เพิ่ม/ลบรูปได้จนกว่าหัวหน้างานจะกดตรวจรับ</span>
                  <button type="button" class="btn sm primary" id="savePhotos">บันทึกรูปภาพ</button></div>` : ''}</div>
            </div>
            ${canWork ? `<div class="form-foot"><button type="button" class="btn" id="saveDraft">บันทึกร่าง</button>
              <button type="submit" class="btn primary" id="doneBtn">บันทึกผล ส่งตรวจรับ</button></div>` : ''}
          </form>
          ${fails.length ? `<div class="card card-pad pm-fail"><h2 style="margin-bottom:6px">⚠ พบข้อที่ไม่ผ่าน ${fails.length} ข้อ</h2>
            <ul>${fails.map((x) => `<li>${esc(x.c.text)}${x.r.value != null && x.r.value !== '' ? ` = ${esc(x.r.value)} ${esc(x.c.unit || '')}` : ''}${x.r.note ? ` — ${esc(x.r.note)}` : ''}</li>`).join('')}</ul>
            ${j.requestId ? `<a class="btn" href="#/requests/${esc(j.requestId)}">ดูใบแจ้งซ่อมที่สร้างแล้ว →</a>`
              : allow('meter') || allow('verify') ? '<button type="button" class="btn primary" id="mkReq">สร้างใบแจ้งซ่อมจากข้อที่ไม่ผ่าน</button>' : ''}</div>` : ''}
          <div class="card"><div class="card-head"><h2>ประวัติงาน PM</h2></div>
            <ul class="timeline">${[...(j.log || [])].reverse().map((l) => `<li><div class="tl-head"><b>${esc(l.action)}</b></div>
              <div class="tl-meta">${esc(l.by)} · ${fmt(l.at)}</div>${l.note ? `<div class="tl-comment">${esc(l.note)}</div>` : ''}</li>`).join('')}</ul></div>
        </div>
        <div class="stack">
          <div class="card card-pad"><h2 style="margin-bottom:10px">ดำเนินการ <span class="muted" style="font-weight:400;font-size:13px">(${esc(MFN.Status.roles[role()])})</span></h2>
            ${acts.length ? `<div class="actions">${acts.join('')}</div>` : ''}<p class="muted" style="margin:${acts.length ? '10px' : '0'} 0 0">${esc(waitTxt)}</p></div>
          <div class="card card-pad"><dl class="info pm-info" style="margin:0">
            <div><dt>เครื่องจักร</dt><dd>${esc(a.name)}<div class="row-sub ${a.other ? '' : 'mono'}">${a.other ? 'อื่นๆ (ไม่มีในรายการเครื่องจักร)' : esc(a.code)}</div></dd></div>
            <div><dt>ตำแหน่ง / โซน</dt><dd>${esc(a.location)} · ${esc(a.zone)}</dd></div>
            <div><dt>รอบ PM</dt><dd>${esc(P.freqLabel(p))}</dd></div>
            <div><dt>ครบกำหนด</dt><dd>${d2(j.dueDate)}</dd></div>
            <div><dt>ช่างผู้รับผิดชอบ</dt><dd>${esc(techName(j.technicianId) || 'ยังไม่มอบหมาย')}</dd></div>
            <div><dt>เวลาที่ใช้โดยประมาณ</dt><dd>${p.estMinutes ? p.estMinutes + ' นาที' : '—'}</dd></div>
            ${j.doneAt ? `<div><dt>ส่งผลโดย</dt><dd>${esc(j.doneBy)}<div class="row-sub">${fmt(j.doneAt)}</div></dd></div>` : ''}
            ${j.verifiedAt ? `<div><dt>ตรวจรับโดย</dt><dd>${esc(j.verifiedBy)}<div class="row-sub">${fmt(j.verifiedAt)}</div></dd></div>` : ''}
          </dl><a class="btn sm" style="margin-top:12px" href="#/pm/plan/${esc(p.id)}">ดูแผน PM ของเครื่องนี้</a></div>
        </div>
      </div>
      ${seq ? navBar(seq, j.id, 'bottom') : ''}</div>`;

    // ---- Checklist (ตอนกำลังทำ) ----
    const form = document.getElementById('clForm');
    // ปุ่มก่อนหน้า/ถัดไป: ถ้ากรอก Checklist/รูปแล้วยังไม่บันทึก ให้ยืนยันก่อนออก · ปุ่มลูกศร ← → บนคีย์บอร์ดใช้ได้
    let dirty = false;
    const markDirty = () => { dirty = true; };
    form.addEventListener('input', markDirty);
    form.addEventListener('click', (e) => { if (e.target.closest('[data-ok]')) markDirty(); });
    if (document.getElementById('pfiles')) document.getElementById('pfiles').addEventListener('change', markDirty);
    view.querySelectorAll('[data-pmnav]').forEach((a) => a.addEventListener('click', (e) => {
      if (dirty && !confirm('มีข้อมูล Checklist / รูปภาพที่ยังไม่บันทึก — ต้องการไปงานอื่นโดยไม่บันทึกหรือไม่?')) e.preventDefault();
    }));
    const onKey = (e) => {
      if (!document.body.contains(form)) { document.removeEventListener('keydown', onKey); return; }
      const t = e.target;
      if (e.altKey || e.ctrlKey || e.metaKey || MFN.ui.modalOpen() || (t && t.closest && t.closest('input, textarea, select, [contenteditable]'))) return;
      const a = view.querySelector(`.pm-nav-top .pm-nav-btn.${e.key === 'ArrowLeft' ? 'prev' : e.key === 'ArrowRight' ? 'next' : 'x'}[data-pmnav]`);
      if (a) { e.preventDefault(); a.click(); }
    };
    document.addEventListener('keydown', onKey);
    if (!canPhoto) MFN.ui.fillThumbs(document.getElementById('pthumbs'), j.attachments);
    const photos = canPhoto ? MFN.ui.photoPicker({ drop: document.getElementById('pdrop'), input: document.getElementById('pfiles'), thumbs: document.getElementById('pthumbs'),
      list: j.attachments, max: P.MAX_PHOTOS }) : null;
    // รอตรวจรับ: บันทึกเฉพาะรูป (ระบบลงประวัติให้หัวหน้างานเห็น)
    const sp = document.getElementById('savePhotos');
    if (sp) sp.onclick = async () => {
      if (photos.busy()) { toast('กำลังอัปโหลดรูป — รอสักครู่', 'err'); return; }
      sp.disabled = true; sp.textContent = 'กำลังบันทึก…';
      try { await api.pmJobAction(j.id, 'photos', { attachments: photos.list() }); toast('บันทึกรูปภาพแล้ว'); await jobPage(view, j.id); }
      catch (err) { toast('บันทึกรูปไม่สำเร็จ: ' + esc(err.message), 'err'); sp.disabled = false; sp.textContent = 'บันทึกรูปภาพ'; }
    };
    if (canWork) {
      form.querySelectorAll('[data-ok]').forEach((b) => b.addEventListener('click', () => {
        const li = b.closest('li'); li.dataset.ok = b.dataset.ok; syncItem(li);
      }));
      form.querySelectorAll('input[data-val]').forEach((inp) => inp.addEventListener('input', () => syncItem(inp.closest('li'), true)));
      const collect = () => ({
        results: [...form.querySelectorAll('.checklist > li')].map((li) => {
          const v = li.querySelector('input[data-val]'); const n = li.querySelector('input[data-note]');
          return { ok: li.dataset.ok === 'true' ? true : li.dataset.ok === 'false' ? false : null, value: v ? (v.value === '' ? null : Number(v.value)) : undefined, note: n ? n.value.trim() : '' };
        }),
        note: document.getElementById('jnote').value, attachments: photos.list(), meter: document.getElementById('meter') ? document.getElementById('meter').value : undefined
      });
      document.getElementById('saveDraft').onclick = async () => {
        if (photos.busy()) { toast('กำลังอัปโหลดรูป — รอสักครู่', 'err'); return; }
        try { await api.pmJobAction(j.id, 'save', collect()); dirty = false; toast('บันทึกร่างแล้ว'); } catch (err) { toast('บันทึกไม่สำเร็จ: ' + esc(err.message), 'err'); }
      };
      form.onsubmit = async (e) => {
        e.preventDefault();
        if (photos.busy()) { toast('กำลังอัปโหลดรูป — รอสักครู่', 'err'); return; }
        const d = collect();
        const miss = d.results.findIndex((r) => r.ok === null);
        if (miss >= 0) { const li = form.querySelectorAll('.checklist > li')[miss]; li.scrollIntoView({ block: 'center' }); li.classList.add('need'); toast(`กรุณาตรวจข้อ ${miss + 1} ให้ครบ`, 'err'); return; }
        if (p.useMeter && (d.meter === '' || d.meter == null)) { document.getElementById('meter').focus(); toast('กรุณาระบุชั่วโมงเดินเครื่อง', 'err'); return; }
        if (d.attachments.length < P.MIN_PHOTOS) { const dz = document.getElementById('pdrop'); dz.scrollIntoView({ block: 'center' }); dz.focus(); toast(`กรุณาแนบรูปอย่างน้อย ${P.MIN_PHOTOS} รูปก่อนส่งตรวจรับ`, 'err'); return; }
        const btn = document.getElementById('doneBtn'); btn.disabled = true; btn.textContent = 'กำลังบันทึก…';
        try { await api.pmJobAction(j.id, 'complete', d); toast(`<b>${esc(j.number)}</b> ส่งตรวจรับแล้ว`); await jobPage(view, j.id); }
        catch (err) { toast('บันทึกไม่สำเร็จ: ' + esc(err.message), 'err'); btn.disabled = false; btn.textContent = 'บันทึกผล ส่งตรวจรับ'; }
      };
    }
    // ---- Approve รวดเดียว (Admin) ----
    const qb = document.getElementById('approveAll');
    if (qb) qb.onclick = async () => {
      qb.disabled = true; qb.textContent = 'กำลัง Approve…';
      try { await api.pmApproveAll(j.id); toast(`<b>${esc(j.number)}</b> — Approve และปิดงานแล้ว`); await jobPage(view, j.id); }
      catch (err) { toast('Approve ไม่สำเร็จ: ' + esc(err.message), 'err'); qb.disabled = false; qb.textContent = '✓ Approve รวดเดียว'; }
    };
    // ---- ปุ่มดำเนินการ ----
    view.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => actionModal(view, j, b.dataset.a)));
    const mk = document.getElementById('mkReq');
    if (mk) mk.onclick = () => requestModal(view, j, p, a, fails);
  }

  function checkItem(c, r, i, editable) {
    const range = c.type === 'value' ? [c.min != null && c.min !== '' ? `ต่ำสุด ${c.min}` : '', c.max != null && c.max !== '' ? `สูงสุด ${c.max}` : ''].filter(Boolean).join(' · ') : '';
    const ok = r.ok === true ? 'true' : r.ok === false ? 'false' : '';
    if (!editable) {
      return `<li class="ro" data-ok="${ok}"><span class="ci-mark">${r.ok === true ? '✓' : r.ok === false ? '✗' : '–'}</span>
        <div class="ci-body"><div>${esc(c.text)}</div>${c.type === 'value' ? `<div class="row-sub">ค่าที่วัด: <b>${r.value != null && r.value !== '' ? esc(r.value) : '—'}</b> ${esc(c.unit || '')}${range ? ` (${range})` : ''}</div>` : ''}
        ${r.note ? `<div class="row-sub">หมายเหตุ: ${esc(r.note)}</div>` : ''}</div></li>`;
    }
    return `<li data-ok="${ok}" data-min="${c.min ?? ''}" data-max="${c.max ?? ''}"><div class="ci-body">
      <div class="ci-text"><span class="ci-no">${i + 1}.</span> ${esc(c.text)}</div>
      ${c.type === 'value' ? `<div class="ci-val"><input data-val type="number" inputmode="decimal" step="any" value="${r.value != null ? esc(r.value) : ''}" aria-label="ค่าที่วัด ${esc(c.text)}" placeholder="ค่าที่วัด">
        <span>${esc(c.unit || '')}</span>${range ? `<span class="row-sub">${range}</span>` : ''}</div>` : ''}
      <div class="ci-btns"><button type="button" class="pf ok" data-ok="true">✓ ผ่าน</button><button type="button" class="pf ng" data-ok="false">✗ ไม่ผ่าน</button></div>
      <input data-note class="ci-note" placeholder="ระบุสิ่งที่พบ (ถ้ามี)" value="${esc(r.note || '')}" ${ok === 'false' ? '' : 'hidden'}></div></li>`;
  }
  // ค่าที่วัดอยู่นอกช่วง → ไม่ผ่านอัตโนมัติ
  function syncItem(li, fromValue) {
    const v = li.querySelector('input[data-val]');
    if (fromValue && v && v.value !== '') {
      const x = Number(v.value), mn = li.dataset.min, mx = li.dataset.max;
      if (mn !== '' || mx !== '') li.dataset.ok = String(!((mn !== '' && x < Number(mn)) || (mx !== '' && x > Number(mx))));
    }
    li.classList.remove('need');
    const n = li.querySelector('input[data-note]'); if (n) n.hidden = li.dataset.ok !== 'false';
  }
  function actionModal(view, j, a) {
    const T = {
      start: ['เริ่มทำ PM', 'primary', false], verify: ['ตรวจรับ ปิดงาน', 'primary', false], reject: ['ส่งกลับแก้ไข', 'danger', true],
      skip: ['ข้ามรอบนี้', 'danger', true], assign: ['มอบหมายช่าง', 'primary', false]
    }[a];
    const techOpts = st.technicians.map((x) => `<option value="${esc(x.id)}" ${x.id === j.technicianId ? 'selected' : ''}>${esc(x.name)} — ${esc(x.skill)}</option>`).join('');
    const m = modal(`<form class="card modal" id="af" role="dialog" aria-modal="true" aria-labelledby="at"><div class="card-pad">
      <h2 id="at">${T[0]}</h2><div class="muted" style="font-size:14px"><span class="mono">${esc(j.number)}</span></div>
      ${a === 'assign' || a === 'start' ? `<div class="field"><label for="atech">ช่างผู้รับผิดชอบ</label><select id="atech">${a === 'start' ? '<option value="">— ไม่เปลี่ยน —</option>' : ''}${techOpts}</select>
        <div class="hint sh-hint" id="atechShift" hidden></div></div>` : ''}
      ${a === 'verify' ? '<p style="margin:0">ตรวจดูผล Checklist และรูปแล้ว — ยืนยันปิดงาน PM รอบนี้ ระบบจะกำหนดวันครบกำหนดรอบถัดไปให้อัตโนมัติ</p>' : ''}
      <div class="field"><label for="anote">${a === 'reject' ? 'สิ่งที่ต้องแก้ไข' : a === 'skip' ? 'เหตุผลที่ข้ามรอบ' : 'หมายเหตุ'} ${T[2] ? '<span class="req">*</span>' : '(ถ้ามี)'}</label>
        <textarea id="anote" style="min-height:80px"></textarea></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn ${T[1]}" id="aok">ยืนยัน</button></div></form>`);
    // ตารางกะของช่างในวันครบกำหนด: ใส่กะไว้ท้ายชื่อ + เตือนเมื่อช่างที่เลือกหยุด/ลา
    const sel = document.getElementById('atech');
    if (sel && MFN.SHIFT_UI) {
      MFN.SHIFT_UI.rosterOn(j.dueDate).then((rows) => {
        if (!document.body.contains(sel) || !rows.length) return;
        const byTech = new Map(rows.filter((r) => r.technicianId).map((r) => [r.technicianId, r]));
        [...sel.options].forEach((o) => { const r = byTech.get(o.value); if (r) o.textContent += ` · ${MFN.SHIFT_UI.stateTh(r)}`; });
        const hint = () => {
          const r = byTech.get(sel.value), box = document.getElementById('atechShift');
          if (!r) { box.hidden = true; return; }
          const s = MFN.SHIFT.state(r);
          box.hidden = false; box.className = 'hint sh-hint ' + (s === 'O' || s === 'L' ? 'warn' : '');
          box.innerHTML = `${s === 'O' || s === 'L' ? '⚠️ ' : ''}ตามตารางกะ ${esc(d2(j.dueDate))}: ${esc(r.nickname)} <b>${esc(MFN.SHIFT_UI.stateTh(r))}</b>${s === 'O' || s === 'L' ? ' — ควรมอบหมายช่างคนอื่น' : ' ' + esc(MFN.SHIFT.codes[r.shift].time) + ' น.'}`;
        };
        sel.addEventListener('change', hint); hint();
      });
    }
    document.getElementById('af').onsubmit = async (e) => {
      e.preventDefault();
      const note = document.getElementById('anote').value.trim();
      if (T[2] && !note) { document.getElementById('anote').focus(); toast('กรุณาระบุ' + (a === 'skip' ? 'เหตุผล' : 'สิ่งที่ต้องแก้ไข'), 'err'); return; }
      const data = { note };
      const t = document.getElementById('atech'); if (t && t.value) data.technicianId = t.value;
      const ok = document.getElementById('aok'); ok.disabled = true;
      try { await api.pmJobAction(j.id, a, data); m.close(); toast(`<b>${esc(j.number)}</b> — ${T[0]} แล้ว`); await jobPage(view, j.id); }
      catch (err) { toast('ไม่สำเร็จ: ' + esc(err.message), 'err'); ok.disabled = false; }
    };
  }

  // สร้างใบแจ้งซ่อมจากข้อที่ไม่ผ่าน
  function requestModal(view, j, p, a, fails) {
    const desc = `พบจากงาน ${j.number} (${p.title}) วันที่ ${d2(P.today())}\n` + fails.map((x, i) =>
      `${i + 1}. ${x.c.text}${x.r.value != null && x.r.value !== '' ? ` = ${x.r.value} ${x.c.unit || ''}` : ''}${x.r.note ? ` — ${x.r.note}` : ''}`).join('\n');
    const prios = Object.entries(MFN.Status.priorities).map(([k, v]) => `<option value="${k}" ${k === '3' ? 'selected' : ''}>P${k} ${esc(v.th)}</option>`).join('');
    const m = modal(`<form class="card modal" id="rf" role="dialog" aria-modal="true" aria-labelledby="rt"><div class="card-pad">
      <h2 id="rt">สร้างใบแจ้งซ่อมจากผล PM</h2><div class="muted" style="font-size:14px">${esc(a.name)} · ${esc(a.location)}</div>
      <div class="field"><label for="rtitle">เรื่องที่แจ้ง</label><input id="rtitle" value="${esc('PM พบปัญหา: ' + fails[0].c.text)}" maxlength="120"></div>
      <div class="field"><label for="rprio">ความเร่งด่วน</label><select id="rprio">${prios}</select></div>
      <div class="field"><label>สถานะเครื่องจักรตอนนี้ <span class="req">*</span></label><div class="down-choice">
        <label class="dc-stop"><input type="radio" name="rdown" value="1"><span>⛔ เครื่องหยุด</span></label>
        <label class="dc-run"><input type="radio" name="rdown" value="0"><span>✅ ยังทำงานได้</span></label></div></div>
      <div class="field"><label for="rdesc">รายละเอียด</label><textarea id="rdesc" style="min-height:120px">${esc(desc)}</textarea></div>
      <div class="field"><label>รูปก่อนซ่อม <span class="req">*</span> <span class="muted" style="font-weight:400">(ต้องครบ ${MFN.Status.PHOTOS_BEFORE} รูป · ดึงรูปจากงาน PM มาให้แล้ว)</span></label>
        <div class="dropzone" id="rdrop" tabindex="0" role="button">แตะเพื่อถ่าย/เลือกรูปเพิ่ม</div><input type="file" id="rfiles" accept="image/*" multiple hidden>
        <div class="thumbs" id="rthumbs"></div></div></div>
      <div class="form-foot"><button type="button" class="btn" data-close>ยกเลิก</button><button type="submit" class="btn primary" id="rok">สร้างใบแจ้งซ่อม</button></div></form>`);
    const f = document.getElementById('rf');
    const need = MFN.Status.PHOTOS_BEFORE;
    const rphotos = MFN.ui.photoPicker({ drop: document.getElementById('rdrop'), input: document.getElementById('rfiles'), thumbs: document.getElementById('rthumbs'),
      list: (j.attachments || []).slice(0, need), max: need });
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (!f.rdown.value) { toast('กรุณาเลือกสถานะเครื่องจักร', 'err'); return; }
      if (rphotos.busy()) { toast('กำลังอัปโหลดรูป — รอสักครู่', 'err'); return; }
      if (rphotos.list().length < need) { document.getElementById('rdrop').focus(); toast(`กรุณาแนบรูปก่อนซ่อมให้ครบ ${need} รูป (ตอนนี้มี ${rphotos.list().length} รูป)`, 'err'); return; }
      const ok = document.getElementById('rok'); ok.disabled = true;
      try {
        const r = await api.createRequest({
          title: document.getElementById('rtitle').value.trim() || 'PM พบปัญหา', description: document.getElementById('rdesc').value.trim(),
          type: 'CORRECTIVE', priority: document.getElementById('rprio').value, department: st.user.departmentCode,
          assetId: p.assetId || null, assetOtherName: p.assetId ? '' : a.name, assetOtherLocation: p.assetId ? '' : a.location, assetOtherZone: p.assetId ? '' : a.zone,
          contactName: st.user.name, contactDepartment: 'ซ่อมบำรุง', contact: '', attachments: rphotos.list(),   // รูปก่อนซ่อม (ต้องครบ 2 รูป)
          machineDown: f.rdown.value === '1', downAt: f.rdown.value === '1' ? new Date().toISOString() : null
        });
        await api.pmJobAction(j.id, 'link', { requestId: r.id });
        m.close(); toast(`สร้างใบแจ้งซ่อม <b>${esc(r.number)}</b> แล้ว`);
        setTimeout(MFN.app.runSync, 1500);
        await jobPage(view, j.id);
      } catch (err) { toast('สร้างไม่สำเร็จ: ' + esc(err.message), 'err'); ok.disabled = false; }
    };
  }

  // ---------- ฟอร์มแผน PM ----------
  async function planPage(view, id) {
    const live = MFN.app.current();
    MFN.ui.showLoading(view);
    const isNew = id === 'new';
    const [plans, jobs] = await Promise.all([api.listPmPlans(), isNew ? [] : api.listPmJobs()]);
    if (!live()) return;
    const p = isNew ? { title: '', useCalendar: true, intervalValue: 1, intervalUnit: 'month', nextDueDate: P.addDays(P.today(), 7), useMeter: false,
      meterInterval: '', meterCurrent: 0, meterAtLast: 0, technicianId: '', estMinutes: 60, checklist: P.TEMPLATE.slice(0, 5).map((x) => Object.assign({}, x)), notes: '', active: true }
      : plans.find((x) => x.id === id);
    if (!p) { view.innerHTML = '<div class="card empty">ไม่พบแผน PM</div>'; return; }
    const edit = allow('plan');
    const dis = edit ? '' : 'disabled';
    const unitOpts = Object.entries(P.units).map(([k, v]) => `<option value="${k}" ${k === p.intervalUnit ? 'selected' : ''}>${v}</option>`).join('');
    const techOpts = '<option value="">— ไม่ระบุ —</option>' + st.technicians.map((x) => `<option value="${esc(x.id)}" ${x.id === p.technicianId ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
    const history = jobs.filter((j) => j.planId === p.id).sort((a, b) => b.dueDate.localeCompare(a.dueDate)).slice(0, 12);
    view.innerHTML = `
      <div class="back-row"><a class="back" href="#/pm?tab=plans">← กลับไปรายการแผน PM</a>${calBack(p.nextDueDate)}</div>
      <div class="page-head"><div><h1>${isNew ? 'สร้างแผน PM' : esc(p.title)}</h1>
        <p class="muted">${isNew ? 'กำหนดเครื่องจักร รอบการทำ PM และรายการตรวจเช็ค' : esc(assetOfPlan(p).name) + ' · ' + esc(P.freqLabel(p)) + (p.createdBy ? ' · สร้างโดย ' + esc(p.createdBy) : '')}</p></div></div>
      <form class="card" id="planForm" novalidate>
        <div class="card-pad form">
          <div class="field full"><label for="ptitle">ชื่องาน PM <span class="req">*</span></label>
            <input id="ptitle" maxlength="120" value="${esc(p.title)}" placeholder="เช่น PM ประจำเดือน, เปลี่ยนน้ำมันเกียร์" ${dis}></div>
          ${MFN.ui.machineFieldset('เครื่องจักร / อุปกรณ์')}
          <fieldset class="field full machine-pick"><legend>รอบการทำ PM <span class="req">*</span></legend>
            <label class="check"><input type="checkbox" id="useCal" ${p.useCalendar ? 'checked' : ''} ${dis}> ตามปฏิทิน</label>
            <div class="pick3 pm-sub" id="calBox">
              <div class="field"><label for="ival">ทุก ๆ</label><input id="ival" type="number" min="1" max="520" value="${esc(p.intervalValue || 1)}" ${dis}></div>
              <div class="field"><label for="iunit">หน่วย</label><select id="iunit" ${dis}>${unitOpts}</select></div>
              <div class="field"><label for="ndue">ครบกำหนดครั้งถัดไป</label><input id="ndue" type="date" value="${esc(p.nextDueDate || '')}" ${dis}></div>
              <div class="field full"><label for="mdays">วันที่ประจำเดือน (ตามตาราง PM ประจำเดือน)</label>
                <input id="mdays" inputmode="numeric" maxlength="60" placeholder="เช่น 5, 19  (เว้นว่าง = ใช้รอบ ทุก ๆ … ด้านบน)" value="${esc((p.monthDays || []).join(', '))}" ${dis}>
                <div class="hint">ใส่วันที่ = ทำ PM <b>ทุกเดือนตามวันที่นี้</b> (ไม่เลื่อนตามรอบ) · เดือนที่ไม่มีวันที่ 29–31 ใช้วันสุดท้ายของเดือน</div></div>
            </div>
            <label class="check" style="margin-top:12px"><input type="checkbox" id="useMeter" ${p.useMeter ? 'checked' : ''} ${dis}> ตามชั่วโมงเดินเครื่อง</label>
            <div class="pick3 pm-sub" id="meterBox">
              <div class="field"><label for="mint">ทุก ๆ (ชั่วโมง)</label><input id="mint" type="number" min="1" step="1" value="${esc(p.meterInterval || '')}" placeholder="เช่น 500" ${dis}></div>
              <div class="field"><label for="mcur">ชั่วโมงเดินเครื่องปัจจุบัน</label><input id="mcur" type="number" min="0" step="0.1" value="${esc(p.meterCurrent || 0)}" ${dis}></div>
              <div class="field"><label for="mlast">ทำ PM ครั้งล่าสุดที่ (ชั่วโมง)</label><input id="mlast" type="number" min="0" step="0.1" value="${esc(p.meterAtLast || 0)}" ${dis}></div>
            </div>
            <div class="hint" id="freqHint" style="margin-top:8px"></div>
          </fieldset>
          <div class="field"><label for="ptech">ช่างประจำ</label><select id="ptech" ${dis}>${techOpts}</select></div>
          <div class="field"><label for="pmin">เวลาที่ใช้โดยประมาณ (นาที)</label><input id="pmin" type="number" min="1" value="${esc(p.estMinutes || '')}" ${dis}></div>
          <div class="field full"><label>Checklist รายการตรวจเช็ค <span class="req">*</span></label>
            <div id="clEdit" class="cl-edit"></div>
            ${edit ? `<div class="actions" style="margin-top:8px"><button type="button" class="btn sm" id="addItem">+ เพิ่มรายการ</button>
              <button type="button" class="btn sm" id="addTpl">+ เพิ่มรายการพื้นฐาน</button></div>` : ''}
            <div class="hint">“ตรวจ” = ช่างเลือก ผ่าน/ไม่ผ่าน · “วัดค่า” = ช่างกรอกตัวเลข ถ้าอยู่นอกช่วงต่ำสุด–สูงสุด ระบบจะตั้งเป็น “ไม่ผ่าน” ให้อัตโนมัติ</div></div>
          <div class="field full"><label for="pnotes">หมายเหตุ / วิธีการทำ</label><textarea id="pnotes" style="min-height:70px" ${dis}>${esc(p.notes || '')}</textarea></div>
          ${!isNew ? `<label class="check full-row"><input type="checkbox" id="pactive" ${p.active ? 'checked' : ''} ${dis}> ใช้งานแผนนี้ (เอาออก = หยุดสร้างงาน PM ของแผนนี้)</label>` : ''}
        </div>
        ${edit ? `<div class="form-foot"><a class="btn" href="#/pm?tab=plans">ยกเลิก</a><button type="submit" class="btn primary" id="psave">บันทึกแผน</button></div>` : ''}
      </form>
      ${!isNew ? `<div class="card" style="margin-top:16px"><div class="card-head"><h2>งาน PM ล่าสุดของแผนนี้</h2></div>
        ${history.length ? jobTable(history, { planById: new Map([[p.id, p]]) }) : '<div class="empty">ยังไม่มีงาน PM</div>'}</div>` : ''}`;

    const form = document.getElementById('planForm');
    const picker = MFN.ui.machinePicker(form);
    if (!isNew) picker.set({ assetId: p.assetId, otherName: p.assetOtherName, otherLocation: p.assetOtherLocation, otherZone: p.assetOtherZone });
    if (!edit) form.querySelectorAll('#mName, #mLoc, #mZone, .combo-toggle').forEach((x) => { x.disabled = true; });
    view.querySelectorAll('#pmList tr[data-job], tr[data-job]').forEach((tr) => tr.addEventListener('click', () => { location.hash = '#/pm/job/' + tr.dataset.job; }));

    // ---- รอบ PM ----
    const $ = (s) => document.getElementById(s);
    const syncFreq = () => {
      $('calBox').hidden = !$('useCal').checked; $('meterBox').hidden = !$('useMeter').checked;
      const tmp = { useCalendar: $('useCal').checked, intervalValue: Number($('ival').value) || 1, intervalUnit: $('iunit').value, nextDueDate: $('ndue').value, active: true,
        monthDays: P.parseDays($('mdays').value) || [], useMeter: $('useMeter').checked, meterInterval: Number($('mint').value) };
      // มีวันที่ประจำเดือน: ช่อง "ทุก ๆ" ไม่ใช้ · ตัวอย่างวันที่เริ่มจากวันในรายการ (ตรงกับตอนบันทึก)
      $('ival').disabled = $('iunit').disabled = !edit || tmp.monthDays.length > 0;
      if (tmp.monthDays.length && tmp.nextDueDate) tmp.nextDueDate = P.nextByDays(P.addDays(tmp.nextDueDate, -1), tmp.monthDays);
      const next = tmp.useCalendar && tmp.nextDueDate ? P.projection(tmp, tmp.nextDueDate, '9999-12-31').slice(0, 4).map(d2).join(', ') : '';
      $('freqHint').innerHTML = (tmp.useCalendar && tmp.useMeter ? 'ทำ PM เมื่อ<b>ถึงอย่างใดอย่างหนึ่งก่อน</b> · ' : '') +
        (next ? `รอบตามปฏิทินถัดไป: ${next} …` : '') +
        (tmp.useMeter && tmp.meterInterval ? ` · รอบชั่วโมงถัดไปที่ ${P.fmtNum(Number($('mlast').value) + tmp.meterInterval)} ชม.` : '');
    };
    ['useCal', 'useMeter', 'ival', 'iunit', 'ndue', 'mdays', 'mint', 'mlast'].forEach((k) => $(k).addEventListener('input', syncFreq));
    syncFreq();

    // ---- Checklist editor ----
    let items = (p.checklist || []).map((x) => Object.assign({}, x));
    const drawItems = () => {
      $('clEdit').innerHTML = items.length ? items.map((c, i) => `<div class="cl-row" data-i="${i}">
        <span class="ci-no">${i + 1}.</span>
        <input data-k="text" value="${esc(c.text)}" placeholder="รายการตรวจ เช่น ตรวจรอยรั่วน้ำมัน" maxlength="200" ${dis}>
        <select data-k="type" ${dis}><option value="check" ${c.type !== 'value' ? 'selected' : ''}>ตรวจ</option><option value="value" ${c.type === 'value' ? 'selected' : ''}>วัดค่า</option></select>
        ${c.type === 'value' ? `<input data-k="unit" value="${esc(c.unit || '')}" placeholder="หน่วย" class="cl-s" ${dis}>
          <input data-k="min" type="number" step="any" value="${c.min ?? ''}" placeholder="ต่ำสุด" class="cl-s" ${dis}>
          <input data-k="max" type="number" step="any" value="${c.max ?? ''}" placeholder="สูงสุด" class="cl-s" ${dis}>` : ''}
        ${edit ? `<button type="button" class="icon-btn" data-up aria-label="เลื่อนขึ้น" ${i ? '' : 'disabled'}>↑</button>
          <button type="button" class="icon-btn" data-del aria-label="ลบรายการ">✕</button>` : ''}</div>`).join('')
        : '<div class="empty" style="padding:16px">ยังไม่มีรายการตรวจ — กด “+ เพิ่มรายการ”</div>';
    };
    drawItems();
    $('clEdit').addEventListener('input', (e) => {
      const row = e.target.closest('.cl-row'); if (!row) return;
      const it = items[Number(row.dataset.i)], k = e.target.dataset.k;
      if (k === 'min' || k === 'max') it[k] = e.target.value === '' ? null : Number(e.target.value); else it[k] = e.target.value;
      if (k === 'type') drawItems();
    });
    $('clEdit').addEventListener('click', (e) => {
      const row = e.target.closest('.cl-row'); if (!row) return; const i = Number(row.dataset.i);
      if (e.target.closest('[data-del]')) { items.splice(i, 1); drawItems(); }
      if (e.target.closest('[data-up]') && i > 0) { [items[i - 1], items[i]] = [items[i], items[i - 1]]; drawItems(); }
    });
    if (edit) {
      $('addItem').onclick = () => { items.push({ text: '', type: 'check' }); drawItems(); const r = $('clEdit').querySelectorAll('.cl-row'); r[r.length - 1].querySelector('input').focus(); };
      $('addTpl').onclick = () => { const have = new Set(items.map((x) => x.text)); P.TEMPLATE.forEach((x) => { if (!have.has(x.text)) items.push(Object.assign({}, x)); }); drawItems(); };
      form.onsubmit = async (e) => {
        e.preventDefault();
        const mv = picker.value();
        const clean = items.map((x) => ({ text: String(x.text || '').trim(), type: x.type === 'value' ? 'value' : 'check',
          ...(x.type === 'value' ? { unit: String(x.unit || '').trim(), min: x.min ?? null, max: x.max ?? null } : {}) })).filter((x) => x.text);
        const plan = {
          id: isNew ? undefined : p.id, title: $('ptitle').value.trim(), assetId: mv.assetId, assetOtherName: mv.otherName,
          assetOtherLocation: mv.otherLocation, assetOtherZone: mv.otherZone,
          useCalendar: $('useCal').checked, intervalValue: Number($('ival').value), intervalUnit: $('iunit').value, nextDueDate: $('ndue').value,
          monthDays: P.parseDays($('mdays').value) || [], useMeter: $('useMeter').checked, meterInterval: Number($('mint').value), meterCurrent: Number($('mcur').value || 0), meterAtLast: Number($('mlast').value || 0),
          technicianId: $('ptech').value, estMinutes: Number($('pmin').value) || null, checklist: clean, notes: $('pnotes').value.trim(),
          active: $('pactive') ? $('pactive').checked : true
        };
        const problem = (!plan.title && ['กรุณาระบุชื่องาน PM', $('ptitle')]) || mv.problem ||
          (!plan.useCalendar && !plan.useMeter && ['กรุณาเลือกรอบ PM อย่างน้อย 1 แบบ', $('useCal')]) ||
          (plan.useCalendar && !(plan.intervalValue >= 1) && ['กรุณาระบุรอบตามปฏิทิน', $('ival')]) ||
          (plan.useCalendar && !plan.nextDueDate && ['กรุณาระบุวันครบกำหนดครั้งถัดไป', $('ndue')]) ||
          (plan.useCalendar && P.parseDays($('mdays').value) === null && ['วันที่ประจำเดือนต้องเป็นตัวเลข 1–31 คั่นด้วยจุลภาค เช่น 5, 19', $('mdays')]) ||
          (plan.useMeter && !(plan.meterInterval > 0) && ['กรุณาระบุรอบชั่วโมงเดินเครื่อง', $('mint')]) ||
          (!clean.length && ['กรุณาเพิ่มรายการตรวจอย่างน้อย 1 รายการ', $('addItem')]) ||
          (clean.some((x) => x.type === 'value' && x.min != null && x.max != null && x.min > x.max) && ['ค่าต่ำสุดต้องไม่มากกว่าค่าสูงสุด', $('addItem')]);
        if (problem) { problem[1].focus(); toast(problem[0], 'err'); return; }
        // วันครบกำหนดไม่ตรงกับวันที่ประจำเดือน → เลื่อนไปวันในรายการถัดไป
        if (plan.useCalendar && plan.monthDays.length) plan.nextDueDate = P.nextByDays(P.addDays(plan.nextDueDate, -1), plan.monthDays);
        const btn = $('psave'); btn.disabled = true; btn.textContent = 'กำลังบันทึก…';
        try {
          const saved = await api.savePmPlan(plan);
          if (api.pmGenerate) { try { await api.pmGenerate(); } catch (err) { /* ignore */ } }
          toast(`บันทึกแผน PM <b>${esc(saved.title)}</b> แล้ว`);
          location.hash = '#/pm?tab=plans';
        } catch (err) { toast('บันทึกไม่สำเร็จ: ' + esc(err.message), 'err'); btn.disabled = false; btn.textContent = 'บันทึกแผน'; }
      };
    }
  }

  // สรุปงาน PM สำหรับหน้าภาพรวม (ใช้ใน views/requests.js)
  MFN.views.pmSummary = async function () {
    if (!api.listPmJobs) return '';
    const jobs = await api.listPmJobs();
    const t = P.today(), in7 = P.addDays(t, 7);
    const overdue = jobs.filter(P.isOverdue).length;
    const due7 = jobs.filter((j) => ['PLANNED', 'IN_PROGRESS'].includes(j.status) && j.dueDate >= t && j.dueDate <= in7).length;
    const review = jobs.filter((j) => j.status === 'DONE').length;
    return `<div class="card pm-sum" style="margin-bottom:16px"><div class="card-head"><h2>งาน PM</h2><a href="#/pm">ดูแผน PM</a></div>
      <div class="pm-sum-row">
        <a href="#/pm?tab=jobs&f=overdue" class="${overdue ? 'bad' : ''}"><b>${overdue}</b><span>เกินกำหนด</span></a>
        <a href="#/pm?tab=jobs&f=week"><b>${due7}</b><span>ถึงกำหนดใน 7 วัน</span></a>
        <a href="#/pm?tab=jobs&f=review"><b>${review}</b><span>รอตรวจรับ</span></a></div></div>`;
  };
})();

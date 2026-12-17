// API จำลอง — เก็บข้อมูลใน localStorage และจำลองการตอบกลับ/อัพเดทจาก D365
// ทำหน้าที่แทน "server": ตรวจรหัสผ่าน, ตรวจสิทธิ์, สร้าง User ID
// ⚠ ใช้สำหรับทดลองเท่านั้น — ระบบจริงต้องเก็บผู้ใช้/รหัสผ่านไว้ที่ server (ดู README)
window.MFN = window.MFN || {};

MFN.MockApi = function (cfg) {
  const S = MFN.Status;
  const KEY = 'mfn.mock.v2';
  const SESSION_KEY = 'mfn.session';
  const SESSION_HOURS = 12;
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  const now = () => new Date().toISOString();
  const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ไม่มี storage */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };

  // รายการเครื่องจักรจาก Excel FM-EN-013 (js/data/machines.js สร้างโดย tools/import-machines.ps1)
  const assets = ((MFN.MACHINES && MFN.MACHINES.items) || []).map((m) => ({
    id: m.id, code: m.code, seq: m.seq, name: m.name, location: m.location, zone: m.zone
  }));
  const technicians = [
    { id: 'T001', name: 'สมชาย ใจดี', skill: 'ไฟฟ้า' },
    { id: 'T002', name: 'วิชัย แข็งแรง', skill: 'เครื่องกล' },
    { id: 'T003', name: 'ประเสริฐ ช่างเก่ง', skill: 'ไฮดรอลิก/นิวแมติก' },
    { id: 'T004', name: 'อนุชา มั่นคง', skill: 'PLC/Automation' }
  ];
  const seedDepartments = [
    { code: 'PRD', name: 'ฝ่ายผลิต' },
    { code: 'PCK', name: 'แผนกแพ็คกิ้ง' },
    { code: 'UTL', name: 'แผนกสาธารณูปโภค' },
    { code: 'WH', name: 'คลังสินค้า' },
    { code: 'QA', name: 'ประกันคุณภาพ (QA), สุขศาสตร์ (SN)' },
    { code: 'ADM', name: 'ธุรการ' },
    { code: 'MT', name: 'ซ่อมบำรุง' },
    // ตามไฟล์ "รายชื่อแผนก อัพเดทเบอร์ใหม่ 1-10-69"
    { code: 'CEO', name: 'ประธานเจ้าหน้าที่บริหาร' }, { code: 'ACC', name: 'บัญชีและการเงิน' }, { code: 'PUR', name: 'จัดซื้อ' },
    { code: 'IT', name: 'IT' }, { code: 'HR', name: 'HR&SAFETY' }, { code: 'MKT', name: 'ขายในประเทศ, การตลาด, กราฟฟิก' },
    { code: 'NPD', name: 'พัฒนาผลิตภัณฑ์ใหม่ (NPD)' }, { code: 'EXP', name: 'ขายต่างประเทศ' }, { code: 'RD', name: 'RD&PI' },
    { code: 'PN', name: 'Planning (PN)' }, { code: 'QC', name: 'ควบคุมคุณภาพ (QC)' }, { code: 'FG', name: 'คลังสินค้า FG' },
    { code: 'IE', name: 'วิศวกรรมโรงงาน (IE)' }, { code: 'LOG', name: 'ขนส่ง' }, { code: 'RM', name: 'คลังสินค้า RM' }
  ];
  // เวอร์ชันของข้อมูลตัวอย่าง — เปลี่ยนเมื่อโครงสร้างใบแจ้งซ่อมตัวอย่างเปลี่ยน (ผู้ใช้/แผนกยังอยู่)
  const DATA_VERSION = 5;

  function h(status, at, by, comment, source) {
    return { status, at, by, comment: comment || '', source: source || 'Portal' };
  }

  // อนุมัติ 2 ขั้น: ขั้นที่ 1 หัวหน้างาน → ขั้นที่ 2 ผู้จัดการแผนก (ชื่อสมมติ)
  const SUP = 'หัวหน้า ธนา', MGR = 'ผู้จัดการ ปรีชา';
  function twoStep(hist) {
    const out = [];
    hist.forEach((x, i) => {
      if (x.status === 'APPROVED') {
        const prev = new Date(hist[i - 1].at).getTime();
        const t1 = new Date((prev + new Date(x.at).getTime()) / 2).toISOString();
        out.push(h('SUP_APPROVED', t1, SUP), h('APPROVED', x.at, MGR, x.comment, x.source));
      } else out.push(x);
    });
    return out;
  }

  // ---------- ข้อมูลตัวอย่าง (อ้างอิงเครื่องจักรจริงจาก Excel) ----------
  function seedCurrent() {
    const mk = (n, dept, asset, type, prio, title, desc, reporter, hist, extra) => {
      hist = twoStep(hist);
      const last = hist[hist.length - 1];
      return Object.assign({
        id: 'r' + n, number: 'REQ-2609-' + String(n).padStart(4, '0'),
        title, description: desc, assetId: asset, type, priority: prio, reporter, reporterId: null, department: dept,
        createdAt: hist[0].at, updatedAt: last.at, status: last.status,
        d365RequestId: 'MR-' + String(1200 + n).padStart(6, '0'),
        d365WorkOrderId: S.flowIndex(last.status) >= 2 ? 'WO-' + String(800 + n).padStart(6, '0') : null,
        technicianId: null, syncState: 'synced', attachments: [], history: hist, machineDown: false, downAt: null, upAt: null
      }, extra || {});
    };
    // เครื่องหยุดก่อนแจ้งซ่อม `before` ชม., กลับมาเดินตอนซ่อมเสร็จ (ถ้ามี)
    const down = (hist, before) => {
      const done = hist.find((x) => x.status === 'COMPLETED');
      return { machineDown: true, downAt: new Date(new Date(hist[0].at).getTime() - before * 3600e3).toISOString(), upAt: done ? done.at : null };
    };
    const list = [
      mk(1, 'PRD', 'MCMT-003', 'BREAKDOWN', 1, 'หม้อตีแป้งมีเสียงดังผิดปกติและสั่น', 'ขณะตีแป้งความเร็วสูงมีเสียงดังและสั่นมาก หยุดเครื่องไว้แล้ว', 'กมล (Production)',
        [h('SUBMITTED', ago(30), 'กมล (Production)'), h('APPROVED', ago(29), 'หัวหน้า ธนา'), h('WO_CREATED', ago(29), 'D365 System', '', 'D365'),
         h('SCHEDULED', ago(28), 'หัวหน้า ธนา', 'มอบหมาย: วิชัย แข็งแรง'), h('IN_PROGRESS', ago(26), 'วิชัย แข็งแรง', '', 'D365'),
         h('WAITING_PARTS', ago(20), 'วิชัย แข็งแรง', 'ตลับลูกปืนเพลาตีแป้งเสีย รอสั่ง Bearing 6208 (PO-5521)')], { technicianId: 'T002' }),
      mk(2, 'UTL', 'MCMT-197', 'CORRECTIVE', 2, 'แรงดันลมตกต่ำกว่า 6 bar', 'แรงดันลมในระบบตกช่วงบ่าย คาดว่ามีรอยรั่วหรือวาล์วเสีย', 'สุดา (Utility)',
        [h('SUBMITTED', ago(6), 'สุดา (Utility)'), h('APPROVED', ago(5), 'หัวหน้า ธนา'), h('WO_CREATED', ago(5), 'D365 System', '', 'D365'),
         h('SCHEDULED', ago(4), 'หัวหน้า ธนา', 'มอบหมาย: ประเสริฐ ช่างเก่ง'), h('IN_PROGRESS', ago(1), 'ประเสริฐ ช่างเก่ง', '', 'D365')], { technicianId: 'T003' }),
      mk(3, 'PCK', 'MCMT-057', 'CORRECTIVE', 3, 'สายพานเลื้อยออกด้านข้าง', 'สายพานเลื้อยไปทางขวา ต้องปรับตั้ง tracking', 'นิพนธ์ (Packing)',
        [h('SUBMITTED', ago(3), 'นิพนธ์ (Packing)'), h('APPROVED', ago(2), 'หัวหน้า ธนา'), h('WO_CREATED', ago(2), 'D365 System', '', 'D365')]),
      mk(4, 'QA', 'MCMT-157', 'INSPECTION', 2, 'เครื่องตรวจจับโลหะแจ้งเตือนผิดพลาดบ่อย', 'ชิ้นงานปกติถูกคัดออกบ่อย ขอให้ตรวจสอบและปรับตั้งความไว', 'รัตนา (QA)',
        [h('SUBMITTED', ago(1.5), 'รัตนา (QA)')]),
      mk(5, 'PRD', 'MCMT-038', 'BREAKDOWN', 1, 'เตาอบพรีเบค Heater โซน 3 ไม่ร้อน', 'อุณหภูมิโซน 3 ขึ้นไม่ถึง setpoint ขนมปังสุกไม่ทั่ว', 'กมล (Production)',
        [h('SUBMITTED', ago(0.5), 'กมล (Production)'), h('APPROVED', ago(0.4), 'หัวหน้า ธนา')]),
      mk(6, 'WH', 'MCMT-144', 'CORRECTIVE', 3, 'Ink jet พิมพ์วันที่ไม่ชัด', 'ตัวอักษรวันที่ขาดเป็นช่วงๆ', 'มานพ (Warehouse)',
        [h('SUBMITTED', ago(50), 'มานพ (Warehouse)'), h('APPROVED', ago(49), 'หัวหน้า ธนา'), h('WO_CREATED', ago(49), 'D365 System', '', 'D365'),
         h('SCHEDULED', ago(48), 'หัวหน้า ธนา', 'มอบหมาย: อนุชา มั่นคง'), h('IN_PROGRESS', ago(47), 'อนุชา มั่นคง', '', 'D365'),
         h('COMPLETED', ago(44), 'อนุชา มั่นคง', 'ล้างหัวพิมพ์และเปลี่ยนตลับหมึก ทดสอบผ่าน', 'D365')], { technicianId: 'T004' }),
      mk(7, 'PRD', 'MCMT-015', 'CORRECTIVE', 2, 'ลิฟท์ยกแป้งกระตุกและมีเสียงดัง', 'ลิฟท์ยกแป้งกระตุกตอนยกขึ้น มี alarm overload', 'กมล (Production)',
        [h('SUBMITTED', ago(80), 'กมล (Production)'), h('APPROVED', ago(79), 'หัวหน้า ธนา'), h('WO_CREATED', ago(79), 'D365 System', '', 'D365'),
         h('SCHEDULED', ago(78), 'หัวหน้า ธนา', 'มอบหมาย: สมชาย ใจดี'), h('IN_PROGRESS', ago(77), 'สมชาย ใจดี', '', 'D365'),
         h('COMPLETED', ago(74), 'สมชาย ใจดี', 'ปรับตั้งโซ่และเปลี่ยน overload relay', 'D365'), h('CLOSED', ago(70), 'หัวหน้า ธนา', 'ตรวจรับแล้ว')], { technicianId: 'T001' }),
      mk(8, 'PCK', 'MCMT-180', 'IMPROVEMENT', 4, 'ขอติดตั้ง sensor นับชิ้นงาน', 'ต้องการเพิ่ม sensor นับจำนวนถาดปลายเครื่องท็อปซิล', 'นิพนธ์ (Packing)',
        [h('SUBMITTED', ago(100), 'นิพนธ์ (Packing)'), h('REJECTED', ago(96), 'หัวหน้า ธนา', 'เป็นงานโครงการ ให้ส่งผ่าน Engineering Change')])
    ];
    // ใบที่เครื่องหยุด: หม้อตีแป้ง (ยังรออะไหล่), เตาอบ (เพิ่งแจ้ง), ลิฟท์ยกแป้ง (ซ่อมเสร็จแล้ว)
    [[0, 0.3], [4, 0.2], [6, 0.15]].forEach(([i, before]) => Object.assign(list[i], down(list[i].history, before)));
    // ถ้า Excel เปลี่ยนจนไม่มีรหัสเครื่องตัวอย่าง ให้ใช้เครื่องแรกแทน
    return list.map((r) => (assets.some((a) => a.id === r.assetId) || !assets.length ? r : Object.assign(r, { assetId: assets[0].id })));
  }

  // ใบแจ้งซ่อมย้อนหลัง ~6 เดือน (ปิดงานแล้ว) เพื่อให้รายงาน/แผนภูมิมีข้อมูล
  function seedPast() {
    if (!assets.length) return [];
    let s = 20260925;
    const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    const weights = [['PRD', 16], ['PCK', 9], ['UTL', 7], ['WH', 5], ['QA', 3], ['ADM', 2], ['MT', 1]];
    const totalW = weights.reduce((a, w) => a + w[1], 0);
    // แต่ละแผนกแจ้งเครื่องในโซนที่ตัวเองทำงาน
    const zoneBy = { PRD: 'โซนดิบ', PCK: 'โซนสุก', UTL: 'รอบนอก', WH: 'สโตร์', QA: 'โซนสุก', ADM: 'รอบนอก', MT: null };
    const poolOf = (dept) => { const z = assets.filter((a) => a.zone === zoneBy[dept]); return z.length ? z : assets; };
    const reporters = { PRD: 'กมล (Production)', PCK: 'นิพนธ์ (Packing)', UTL: 'สุดา (Utility)', WH: 'มานพ (Warehouse)', QA: 'รัตนา (QA)', ADM: 'ปิยะ (Admin)', MT: 'ธนา (Maintenance)' };
    const problems = ['มีเสียงดังผิดปกติ', 'หยุดทำงานกะทันหัน', 'มีน้ำมันรั่ว', 'อุณหภูมิสูงผิดปกติ', 'Alarm ขึ้นบ่อย', 'สั่นผิดปกติ', 'ไฟไม่เข้า', 'ชิ้นส่วนหลวม'];
    const types = Object.keys(S.requestTypes).filter((k) => k !== 'OTHER');
    const out = [];
    for (let i = 0; i < 43; i++) {
      let w = rnd() * totalW, dept = 'PRD';
      for (const [d, n] of weights) { if ((w -= n) < 0) { dept = d; break; } }
      const asset = pick(poolOf(dept));
      const hoursAgo = 24 * (4 + rnd() * 175);
      const created = new Date(Date.now() - hoursAgo * 3600e3);
      const yymm = String(created.getFullYear()).slice(2) + String(created.getMonth() + 1).padStart(2, '0');
      const tech = pick(technicians);
      const rejected = rnd() < 0.1;
      const steps = rejected ? ['SUBMITTED', 'REJECTED'] : S.flow;
      let t = hoursAgo;
      const hist = steps.map((st, k) => {
        if (k) t -= 1 + rnd() * 6;
        const fromD365 = ['WO_CREATED', 'IN_PROGRESS', 'COMPLETED'].includes(st);
        const by = k === 0 ? reporters[dept] : fromD365 && st !== 'WO_CREATED' ? tech.name : fromD365 ? 'D365 System' : st === 'APPROVED' ? MGR : SUP;
        const note = st === 'REJECTED' ? 'ไม่ใช่งานซ่อมบำรุง' : st === 'SCHEDULED' ? 'มอบหมาย: ' + tech.name : '';
        return h(st, ago(Math.max(t, 0.1)), by, note, fromD365 ? 'D365' : 'Portal');
      });
      const type = pick(types), priority = 1 + Math.floor(rnd() * 4);
      // เครื่องหยุด: งาน Breakdown ทุกใบ และงาน P1 บางส่วน — หยุดก่อนแจ้ง 5–60 นาที, กลับมาเดินตอนซ่อมเสร็จ/ไม่อนุมัติ
      const isDown = type === 'BREAKDOWN' || (priority === 1 && rnd() < 0.5);
      const endH = hist.find((x) => ['COMPLETED', 'REJECTED'].includes(x.status));
      out.push({
        id: 'p' + i, number: `REQ-${yymm}-${String(100 + i).padStart(4, '0')}`,
        title: asset.name + ' ' + pick(problems), description: 'ข้อมูลตัวอย่างย้อนหลัง', assetId: asset.id, type,
        machineDown: isDown, downAt: isDown ? new Date(created.getTime() - (5 + rnd() * 55) * 60000).toISOString() : null,
        upAt: isDown && endH ? endH.at : null,
        priority, reporter: reporters[dept], reporterId: null, department: dept,
        createdAt: hist[0].at, updatedAt: hist[hist.length - 1].at, status: hist[hist.length - 1].status,
        d365RequestId: 'MR-' + String(500 + i).padStart(6, '0'), d365WorkOrderId: rejected ? null : 'WO-' + String(400 + i).padStart(6, '0'),
        technicianId: rejected ? null : tech.id, syncState: 'synced', attachments: [], history: hist
      });
    }
    return out;
  }

  // ---------- แผน PM ตัวอย่าง (เครื่องจักรจาก Excel) + ประวัติย้อนหลังตั้งแต่ต้นปี ----------
  const P = MFN.PM;
  function seedPm() {
    const pm = { plans: [], jobs: [], seq: 1 };
    if (!assets.length) return pm;
    const base = P.TEMPLATE.slice(0, 5).map((x) => Object.assign({}, x));
    const val = (text, unit, min, max) => ({ text, type: 'value', unit, min, max });
    const defs = [
      { title: 'PM ประจำเดือน', i: 0, cal: [1, 'month'], cl: base.concat([val('วัดกระแสมอเตอร์', 'A', 2, 8)]), tech: 'T002' },
      { title: 'ตรวจเช็คประจำสัปดาห์', i: 1, cal: [1, 'week'], cl: base.slice(0, 3), tech: 'T001' },
      { title: 'PM ประจำ 3 เดือน', i: 2, cal: [3, 'month'], cl: base.concat([val('วัดอุณหภูมิลูกปืน', '°C', null, 80)]), tech: 'T003' },
      { title: 'PM ประจำเดือน', i: 3, cal: [1, 'month'], cl: base, tech: 'T004' },
      { title: 'เปลี่ยนน้ำมันเกียร์ทุก 500 ชม.', i: 4, meter: 500, cur: 468, last: 0, cl: [{ text: 'ถ่ายและเติมน้ำมันเกียร์', type: 'check' }, { text: 'ตรวจระดับน้ำมันหลังเติม', type: 'check' }], tech: 'T002' },
      { title: 'PM ประจำเดือน หรือทุก 250 ชม.', i: 5, cal: [1, 'month'], meter: 250, cur: 120, last: 0, cl: base, tech: 'T001' },
      { title: 'PM ประจำ 6 เดือน', i: 6, cal: [6, 'month'], cl: base.concat([val('วัดแรงดันลม', 'bar', 6, 8)]), tech: 'T003' }
    ];
    const yearStart = P.today().slice(0, 4) + '-01-05';
    let s = 7;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    defs.forEach((d, k) => {
      const a = assets[d.i % assets.length];
      const plan = {
        id: 'pl' + (k + 1), title: d.title, assetId: a.id, assetOtherName: '', assetOtherLocation: '', assetOtherZone: '',
        useCalendar: !!d.cal, intervalValue: d.cal ? d.cal[0] : null, intervalUnit: d.cal ? d.cal[1] : null, nextDueDate: null,
        useMeter: !!d.meter, meterInterval: d.meter || null, meterCurrent: d.cur || 0, meterAtLast: d.last || 0, meterReadAt: d.meter ? now() : null,
        technicianId: d.tech, estMinutes: 60, checklist: d.cl, notes: '', active: true, lastDoneDate: null,
        createdBy: 'หัวหน้า ธนา', createdAt: yearStart + 'T08:00:00.000Z', updatedAt: now()
      };
      if (plan.useCalendar) {
        // ย้อนหลัง: ทำตรงเวลาเป็นส่วนใหญ่ บางครั้งช้า บางครั้งข้ามรอบ
        let due = P.addDays(yearStart, k);
        while (due < P.addDays(P.today(), -6)) {
          const r = rnd();
          const late = r < 0.12 ? 5 + Math.floor(rnd() * 8) : Math.floor(rnd() * 2);
          const skipped = r > 0.96;
          const doneDay = P.addDays(due, late);
          const at = (dd, h) => new Date(P.parse(dd).getTime() + h * 3600e3).toISOString();
          pm.jobs.push({
            id: 'pj' + pm.seq, number: 'PM-' + due.slice(2, 4) + due.slice(5, 7) + '-' + String(pm.seq).padStart(4, '0'), planId: plan.id,
            dueDate: due, dueReason: 'calendar', status: skipped ? 'SKIPPED' : 'VERIFIED', technicianId: plan.technicianId,
            checklist: plan.checklist, results: skipped ? [] : plan.checklist.map((c) => (c.type === 'value' ? { ok: true, value: c.max ? c.max - 10 : 5 } : { ok: true })),
            note: skipped ? 'เครื่องเดินผลิตต่อเนื่อง เลื่อนไปรอบถัดไป' : '', attachments: [], meterAtDone: null, requestId: null,
            startedAt: skipped ? null : at(doneDay, 9), doneAt: skipped ? null : at(doneDay, 11), doneBy: skipped ? '' : techName(plan.technicianId),
            verifiedAt: skipped ? null : at(doneDay, 15), verifiedBy: skipped ? '' : 'หัวหน้า ธนา',
            log: [{ at: at(due, 7), by: 'ระบบ', action: 'สร้างงาน PM', note: 'ถึงรอบตามปฏิทิน' }], createdAt: at(due, 7), updatedAt: at(doneDay, 15)
          });
          pm.seq++;
          if (!skipped) plan.lastDoneDate = doneDay;
          due = P.step(due, plan.intervalValue, plan.intervalUnit);
        }
        plan.nextDueDate = due;
      }
      pm.plans.push(plan);
    });
    // ให้มีงานเกินกำหนด 1 งาน (ตรวจเช็คประจำสัปดาห์)
    const weekly = pm.plans[1];
    if (weekly) weekly.nextDueDate = P.addDays(P.today(), -3);
    return pm;
  }
  function pmDb() { const db = load(); if (!db.pm) { db.pm = seedPm(); save(); } return db.pm; }

  // ---------- โอที (ข้อมูลตัวอย่าง: ชื่อสมมติ) ----------
  const OT = MFN.OT;
  function otNew(db, f, by, note) {
    const n = db.seq++;
    const d = new Date();
    const o = Object.assign({
      id: 'ot' + n + '-' + Date.now().toString(36), number: `OT-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}-${String(n).padStart(4, '0')}`,
      actualStart: null, actualEnd: null, actualBreak: null, actualHours: null, noShowReason: '', confirmedBy: '', confirmedAt: null,
      createdAt: now(), updatedAt: now(), log: [{ at: now(), by, action: 'ลงโอที', note: note || '' }]
    }, f);
    db.list.push(o);
    return o;
  }
  function seedOt() {
    const db = { list: [], seq: 1 };
    const people = [['DEMO-T01', 'ช่าง สมชาย', 'technician'], ['DEMO-T02', 'ช่าง วิชัย', 'technician'], ['DEMO-T03', 'ช่าง อนุชา', 'technician'],
      ['DEMO-E01', 'วิศวกร ปิติ', 'engineer'], ['DEMO-S01', 'หัวหน้า ธนา', 'supervisor']];
    const jobs = [['REPAIR', 'ซ่อมปั๊มน้ำหล่อเย็นไลน์ 2 ที่รั่ว'], ['PM', 'PM ประจำเดือนเครื่องผสมแป้ง'], ['BUILD', 'ติดตั้งรางสายไฟห้องบรรจุใหม่'],
      ['IMPROVE', 'ดัดแปลงการ์ดกันมือเครื่องตัด'], ['SUPPORT', 'สแตนด์บายช่วงผลิตเร่งด่วน'], ['PROJECT', 'เดินท่อลมโครงการ Blast Freezer'], ['OTHER', 'ย้ายอะไหล่เข้าห้องเก็บใหม่']];
    const slots = [['17:00', '20:00', 0], ['17:00', '22:00', 30], ['08:00', '17:00', 60], ['08:00', '12:00', 0]];
    const base = new Date(); base.setHours(0, 0, 0, 0);
    for (let i = 0; i < 34; i++) {
      const p = people[i % people.length]; const jb = jobs[(i * 3) % jobs.length]; const sl = slots[(i * 5) % slots.length];
      const dt = new Date(base); dt.setDate(dt.getDate() - 40 + Math.floor(i * 1.35));
      const date = OT.ymd(dt);
      const dayType = dt.getDay() === 0 ? (sl[0] === '08:00' ? 'HOLIDAY' : 'HOLIDAY_OT') : 'WORKDAY';
      const o = otNew(db, { employeeUserId: p[0], employeeName: p[1], employeeRole: p[2], otDate: date, startTime: sl[0], endTime: sl[1], breakMin: sl[2],
        planHours: OT.hours(sl[0], sl[1], sl[2]), dayType, category: jb[0], categoryOther: jb[0] === 'OTHER' ? 'ช่วยงานคลังอะไหล่' : '', detail: jb[1],
        status: p[2] === 'supervisor' ? 'SUP_APPROVED' : 'SUBMITTED' }, p[1]);
      const at = new Date(dt.getTime() - 2 * 864e5).toISOString();
      o.createdAt = at; o.log[0].at = at;
      const past = OT.endAt(o) < new Date();
      const step = (label, by) => o.log.push({ at, by, action: label, note: '' });
      // อดีต: อนุมัติครบ แล้วมาทำ/ไม่มาทำ · อนาคต/ล่าสุด: ค้างอยู่ระหว่างขั้น
      const fate = past ? (i % 9 === 4 ? 'NO_SHOW' : i % 11 === 7 ? 'REJECTED' : i >= 26 ? 'APPROVED' : 'WORKED') : ['SUBMITTED', 'SUP_APPROVED', 'MGR_APPROVED', 'APPROVED'][i % 4];
      if (fate === 'REJECTED') { o.status = 'REJECTED'; o.log.push({ at, by: 'หัวหน้า ธนา', action: 'ไม่อนุมัติ', note: 'งานเลื่อนไปสัปดาห์หน้า' }); continue; }
      const order = ['SUBMITTED', 'SUP_APPROVED', 'MGR_APPROVED', 'APPROVED'];
      const target = ['WORKED', 'NO_SHOW'].includes(fate) ? 'APPROVED' : fate;
      while (order.indexOf(o.status) < order.indexOf(target)) {
        step({ SUBMITTED: 'อนุมัติขั้นที่ 1 (หัวหน้างาน)', SUP_APPROVED: 'อนุมัติขั้นที่ 2 (ผู้จัดการแผนก)', MGR_APPROVED: 'อนุมัติขั้นที่ 3 (ผู้จัดการฝ่าย)' }[o.status],
          { SUBMITTED: 'หัวหน้า ธนา', SUP_APPROVED: 'ผู้จัดการ ปรีชา', MGR_APPROVED: 'ผู้จัดการฝ่าย' }[o.status]);
        o.status = order[order.indexOf(o.status) + 1];
      }
      if (fate === 'WORKED') {
        const extra = i % 4 === 1 ? 30 : 0; // บางครั้งทำเกินเวลาที่ลง
        const e = new Date(OT.endAt(o).getTime() + extra * 60000);
        const ae = String(e.getHours()).padStart(2, '0') + ':' + String(e.getMinutes()).padStart(2, '0');
        Object.assign(o, { status: 'WORKED', actualStart: o.startTime, actualEnd: ae, actualBreak: o.breakMin, actualHours: OT.hours(o.startTime, ae, o.breakMin),
          confirmedBy: o.employeeRole === 'supervisor' ? 'ผู้จัดการ ปรีชา' : 'หัวหน้า ธนา', confirmedAt: e.toISOString() });
        o.log.push({ at: e.toISOString(), by: o.confirmedBy, action: 'ยืนยัน: มาทำจริง ' + o.actualHours + ' ชม.', note: '' });
      } else if (fate === 'NO_SHOW') {
        const reason = ['ลาป่วยกะทันหัน', 'ติดธุระด่วนทางบ้าน', 'งานเสร็จก่อน ไม่ต้องเข้า'][i % 3];
        Object.assign(o, { status: 'NO_SHOW', noShowReason: reason, confirmedBy: 'หัวหน้า ธนา', confirmedAt: OT.endAt(o).toISOString() });
        o.log.push({ at: o.confirmedAt, by: 'หัวหน้า ธนา', action: 'บันทึก: ลงแต่ไม่มาทำ', note: reason });
      }
    }
    return db;
  }
  // ---------- Stock อะไหล่ (ข้อมูลจาก js/data/stock-items.js) ----------
  const SK = MFN.STOCK;
  function stockDb() {
    const db = load();
    if (!db.stock) {
      const items = (MFN.STOCK_SEED || []).map((s) => ({
        id: s.code, code: s.code, d365Item: '', category: s.category, seq: s.seq, name: s.name, model: s.model || '', brand: s.brand || '',
        unit: s.unit, qty: Number(s.qty) || 0, counted: !!s.counted, minQty: 1, reorderQty: 0, location: s.location || '', imagePath: s.image || '',
        note: '', active: true, orderStatus: 'NONE', orderRef: '', orderQty: 0, orderedAt: null, orderedBy: '', updatedAt: now()
      }));
      const moves = [];
      // ตัวอย่างการเบิกที่รอหัวหน้างานรับทราบ (ชื่อสมมติ)
      items.filter((i) => i.counted && i.qty >= 3).slice(0, 4).forEach((it, k) => {
        it.qty -= 1;
        moves.push({ id: 'mv' + k, itemId: it.id, kind: 'ISSUE', qtyChange: -1, qtyAfter: it.qty, refType: 'OTHER', refId: '', refLabel: 'ซ่อมสายพานลำเลียง 01',
          note: '', byName: 'ช่าง สมชาย', byRole: 'technician', at: new Date(Date.now() - (k + 1) * 3600e3).toISOString(), ackStatus: 'PENDING', ackBy: '', ackAt: null });
      });
      db.stock = { items, moves, seq: 100 };
      save();
    }
    return db.stock;
  }
  const stockMove = (st0, it, m) => {
    const mv = Object.assign({ id: 'mv' + (st0.seq++) + '-' + Date.now().toString(36), itemId: it.id, at: now(), refType: '', refId: '', refLabel: '', note: '', ackStatus: '', ackBy: '', ackAt: null }, m);
    st0.moves.unshift(mv);
    return mv;
  };
  const withItem = (st0, m) => { const it = st0.items.find((i) => i.id === m.itemId) || {}; return Object.assign({}, m, { itemCode: it.code, itemName: it.name, unit: it.unit }); };
  function stockUser(what) {
    const u = requireUser();
    if (!SK.can(what, u.role)) throw new Error('ไม่มีสิทธิ์ทำรายการนี้');
    return u;
  }
  function otDb() { const db = load(); if (!db.ot) { db.ot = seedOt(); save(); } return db.ot; }
  function prjDb() { const db = load(); if (!db.projects) { db.projects = { list: [], finance: {} }; save(); } return db.projects; }
  // ---------- ประวัติการซ่อมเครื่องจักร ----------
  const RH = MFN.RH;
  function rhDb() { const db = load(); if (!db.repair) { db.repair = { records: [], costs: {}, schedules: [], seq: 1 }; save(); } return db.repair; }
  function rhUser() { const u = requireUser(); if (!RH.roles.view.includes(u.role)) throw new Error('ประวัติการซ่อมใช้ได้เฉพาะฝ่ายซ่อมบำรุง'); return u; }
  const rhLog = (u, action, note) => ({ at: now(), by: u.name, action, note: note || '' });
  // อนุมัติขั้นสุดท้าย: ตัดสต็อก "เบิกจากคลัง" + ปิดกำหนดเปลี่ยนเดิม + สร้างกำหนดเปลี่ยนครั้งถัดไป (ตรวจสต็อกทุกบรรทัดก่อนตัด)
  function rhFinalize(db, s0, r, u) {
    const use = r.parts.filter((x) => x.fromStock && x.stockItemId && !x.stockMoveId);
    const need = new Map(); use.forEach((x) => need.set(x.stockItemId, (need.get(x.stockItemId) || 0) + x.qty));
    need.forEach((q, id) => {
      const it = s0.items.find((k) => k.id === id);
      if (!it || !it.active) throw new Error('อะไหล่ในรายการไม่มีในสต็อกแล้ว — ส่งกลับให้ช่างแก้รายการ');
      if (!it.counted) throw new Error(`อะไหล่ "${it.name}" ยังไม่ได้ตรวจนับในสต็อก — ตรวจนับก่อนอนุมัติ`);
      if (it.qty < q) throw new Error(`สต็อก "${it.name}" คงเหลือ ${it.qty} ${it.unit} ไม่พอตัด ${q} — รับของเข้าสต็อกก่อน หรือส่งกลับให้ช่างแก้`);
    });
    const a = assets.find((x) => x.id === r.assetId) || {};
    use.forEach((x) => {
      const it = s0.items.find((k) => k.id === x.stockItemId);
      it.qty = Math.round((it.qty - x.qty) * 100) / 100; it.updatedAt = now();
      const m = stockMove(s0, it, { kind: 'ISSUE', qtyChange: -x.qty, qtyAfter: it.qty, refType: 'ASSET', refId: r.number, refLabel: `ประวัติซ่อม ${r.number} · ${a.name || r.assetId}`,
        note: (x.action === 'REPLACE' ? 'เปลี่ยน' : 'ซ่อม') + ' (อนุมัติประวัติการซ่อม)', byName: u.name, byRole: u.role, ackStatus: 'ACK', ackBy: u.name, ackAt: now() });
      x.stockMoveId = m.id;
    });
    r.parts.forEach((x) => {
      const same = (s) => s.status === 'ACTIVE' && s.assetId === r.assetId && (x.stockItemId ? s.stockItemId === x.stockItemId : !s.stockItemId && s.partName.toLowerCase() === x.partName.toLowerCase());
      if (x.action === 'REPLACE' || x.nextMonths) db.schedules.filter(same).forEach((s) => { s.status = 'DONE'; s.doneRecordId = r.id; s.updatedAt = now(); });
      if (x.nextMonths) db.schedules.push({ id: 'ps' + (db.seq++) + '-' + Date.now().toString(36), assetId: r.assetId, stockItemId: x.stockItemId, partName: x.partName,
        partModel: x.partModel, qty: x.qty, unit: x.unit, intervalMonths: x.nextMonths, lastDate: r.workDate, dueDate: RH.addMonths(r.workDate, x.nextMonths),
        status: 'ACTIVE', sourceRecordId: r.id, doneRecordId: null, note: '', updatedAt: now() });
    });
    r.approvedAt = now();
  }
  // ตรวจข้อมูลโอที (ใช้ทั้งลงใหม่และแก้ไข) → คืนชั่วโมงโอที
  function otCheck(d, u, exceptId) {
    if (!d.otDate || !d.startTime || !d.endTime) throw new Error('กรุณาเลือกวันและเวลาโอที');
    const t = OT.today();
    if (d.otDate < P.addDays(t, -7)) throw new Error('ลงโอทีย้อนหลังได้ไม่เกิน 7 วัน');
    if (d.otDate > P.addDays(t, 60)) throw new Error('ลงโอทีล่วงหน้าได้ไม่เกิน 60 วัน');
    const brk = Number(d.breakMin) || 0;
    if (brk < 0 || brk > 240) throw new Error('เวลาพักต้องอยู่ระหว่าง 0–240 นาที');
    const h = OT.hours(d.startTime, d.endTime, brk);
    if (h < 0.5 || h > 16) throw new Error('ชั่วโมงโอทีต้องอยู่ระหว่าง 0.5–16 ชั่วโมง');
    if (!d.category) throw new Error('กรุณาเลือกหมวดงาน');
    if (d.category === 'OTHER' && !String(d.categoryOther || '').trim()) throw new Error('กรุณาระบุหมวดงาน "อื่นๆ"');
    if (String(d.detail || '').trim().length < 3) throw new Error('กรุณาใส่รายละเอียดงานที่ทำ');
    const o = { otDate: d.otDate, startTime: d.startTime, endTime: d.endTime };
    const s = OT.startAt(o), e = OT.endAt(o);
    if (otDb().list.some((x) => x.id !== exceptId && x.employeeUserId === u.userId && !['REJECTED', 'CANCELLED', 'NO_SHOW'].includes(x.status) && OT.startAt(x) < e && OT.endAt(x) > s)) {
      throw new Error('ช่วงเวลานี้ซ้อนกับโอทีที่ลงไว้แล้ว');
    }
    return h;
  }

  // ---------- ลางาน (ข้อมูลตัวอย่าง: ชื่อสมมติ · กฎเดียวกับ leave_create / leave_action ในฐานข้อมูล) ----------
  const LV = MFN.LEAVE;
  const LV_PEOPLE = [['DEMO-T01', 'ช่าง สมชาย', 'technician'], ['DEMO-T02', 'ช่าง วิชัย', 'technician'], ['DEMO-T03', 'ช่าง อนุชา', 'technician'],
    ['DEMO-E01', 'วิศวกร ปิติ', 'engineer'], ['DEMO-S01', 'หัวหน้า ธนา', 'supervisor']];
  function leaveNew(db, f, by, note) {
    const n = db.seq++;
    const d = new Date();
    const l = Object.assign({
      id: 'lv' + n + '-' + Date.now().toString(36), number: `LV-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}-${String(n).padStart(4, '0')}`,
      typeOther: '', part: 'FULL', attachments: [], createdAt: now(), updatedAt: now(), log: [{ at: now(), by, action: 'ยื่นใบลา', note: note || '' }]
    }, f);
    db.list.push(l);
    return l;
  }
  function seedLeave() {
    const y = new Date().getFullYear();
    const db = { list: [], seq: 1, quotas: [], holidays: [
      { date: `${y}-01-01`, name: 'วันขึ้นปีใหม่' }, { date: `${y}-04-13`, name: 'วันสงกรานต์' }, { date: `${y}-04-14`, name: 'วันสงกรานต์' },
      { date: `${y}-04-15`, name: 'วันสงกรานต์' }, { date: `${y}-05-01`, name: 'วันแรงงาน' }, { date: `${y}-10-23`, name: 'วันปิยมหาราช' },
      { date: `${y}-12-05`, name: 'วันพ่อแห่งชาติ' }, { date: `${y}-12-31`, name: 'วันสิ้นปี' }] };
    const hol = new Set(db.holidays.map((h) => h.date));
    const t = LV.today();
    const plan = [[0, 'SICK', -20, 1, 'FULL', 'APPROVED', 'ไข้หวัด'], [1, 'PERSONAL', -12, 1, 'AM', 'APPROVED', 'ไปติดต่อธนาคาร'],
      [2, 'VACATION', -6, 2, 'FULL', 'REJECTED', 'พาครอบครัวเที่ยว'], [3, 'SICK', -2, 1, 'FULL', 'SUBMITTED', 'ปวดท้อง ไปหาหมอ'],
      [0, 'VACATION', 5, 3, 'FULL', 'SUBMITTED', 'กลับบ้านต่างจังหวัด'], [1, 'VACATION', 6, 1, 'FULL', 'SUP_APPROVED', 'ธุระครอบครัว'],
      [4, 'PERSONAL', 9, 1, 'FULL', 'MGR_APPROVED', 'ไปรับเอกสารราชการ'], [2, 'SICK', 12, 1, 'PM', 'APPROVED', 'นัดหมอฟัน']];
    plan.forEach(([pi, type, off, len, part, fate, reason]) => {
      const p = LV_PEOPLE[pi];
      let s = LV.addDays(t, off); while (!LV.isWorkday(s, hol)) s = LV.addDays(s, 1);
      let e = s; for (let k = 1; k < len; k++) { e = LV.addDays(e, 1); while (!LV.isWorkday(e, hol)) e = LV.addDays(e, 1); }
      const st0 = p[2] === 'supervisor' ? 'SUP_APPROVED' : 'SUBMITTED';
      const l = leaveNew(db, { employeeUserId: p[0], employeeName: p[1], employeeRole: p[2], leaveType: type, startDate: s, endDate: e, part,
        days: LV.days(s, e, part, hol), reason, status: st0 }, p[1]);
      const order = ['SUBMITTED', 'SUP_APPROVED', 'MGR_APPROVED', 'APPROVED'];
      if (fate === 'REJECTED') { l.status = 'REJECTED'; l.log.push({ at: now(), by: 'หัวหน้า ธนา', action: 'ไม่อนุมัติ', note: 'ช่วงนั้นมีงาน PM ใหญ่ ขอเลื่อน' }); return; }
      while (order.indexOf(l.status) < order.indexOf(fate)) {
        l.log.push({ at: now(), by: { SUBMITTED: 'หัวหน้า ธนา', SUP_APPROVED: 'ผู้จัดการ ปรีชา', MGR_APPROVED: 'ผู้จัดการฝ่าย' }[l.status],
          action: { SUBMITTED: 'อนุมัติขั้นที่ 1 (หัวหน้างาน)', SUP_APPROVED: 'อนุมัติขั้นที่ 2 (ผู้จัดการแผนก)', MGR_APPROVED: 'อนุมัติขั้นที่ 3 (ผู้จัดการฝ่าย)' }[l.status], note: '' });
        l.status = order[order.indexOf(l.status) + 1];
      }
    });
    return db;
  }
  function leaveDb() {
    const db = load(); if (!db.leave) { db.leave = seedLeave(); save(); }
    // วันหยุด 2 ชุด (สำนักงาน / โรงงาน) — ข้อมูลเดิมไม่มี kind → ใช้เป็นทั้งสองชุด
    if (db.leave.holidays.some((h) => !h.kind)) {
      const old = db.leave.holidays.filter((h) => !h.kind);
      db.leave.holidays = db.leave.holidays.filter((h) => h.kind).concat(old.map((h) => Object.assign({}, h, { kind: 'office' })), old.map((h) => Object.assign({}, h, { kind: 'factory' })));
      save();
    }
    return db.leave;
  }
  const leaveHol = (kind) => new Set(leaveDb().holidays.filter((h) => !kind || h.kind === kind).map((h) => h.date));
  // กะของพนักงานในตารางกะ (ตรงกับ shift_of): ค่าจากไฟล์/ที่แก้ > ทีมกะเช้าหยุดวันหยุดโรงงาน > รูปแบบรอบ
  const shiftOf = (s, d, fh) => { const x = shiftDb().days[s.code + '|' + d]; return x ? x.shift : s.team === 'day' && fh.has(d) ? 'O' : MFN.SHIFT.gen(s.cycle, s.anchor, d); };
  // วันทำงานของพนักงาน (ตรงกับ leave_workdays): อยู่ในตารางกะ = วันเข้ากะ · ไม่งั้นตามปฏิทินวันหยุดของบทบาท
  function workdays(userId, role, from, to) {
    const fh = leaveHol('factory');
    const s = shiftDb().staff.find((x) => x.active && x.userId === userId);
    if (s) return LV.dates(from, to).filter((d) => ['D', 'N'].includes(shiftOf(s, d, fh)));
    const cal = LV.calOf(role), hol = leaveHol(cal);
    return LV.dates(from, to).filter((d) => LV.isCalWorkday(d, cal, hol));
  }

  // ---------- ตารางกะ (ข้อมูลตัวอย่าง: ชื่อสมมติ · กฎเดียวกับ shift_roster / shift_set ในฐานข้อมูล) ----------
  const SH = MFN.SHIFT;
  function shiftDb() {
    const db = load();
    if (!db.shift) {
      const anchor = LV.addDays(LV.today(), -((new Date().getDate()) - 1));    // วันที่ 1 ของเดือนนี้
      const rot = ['NNNNNNODDDDDDO', 'NNNNNODDDDDDON', 'NNNNODDDDDDONN', 'DDDDDDONNNNNNO', 'DDDDDONNNNNNOD', 'DDDDONNNNNNODD'];
      const st = [['T01', 'สมชาย', 'ช่าง สมชาย', 'ช่างซ่อมบำรุง', 'DEMO-T01'], ['T02', 'วิชัย', 'ช่าง วิชัย', 'ช่างซ่อมบำรุง', 'DEMO-T02'],
        ['T03', 'อนุชา', 'ช่าง อนุชา', 'ช่างซ่อมบำรุง', 'DEMO-T03'], ['T04', 'มานะ', 'ช่าง มานะ', 'ช่างซ่อมบำรุง', ''], ['T05', 'ชูใจ', 'ช่าง ชูใจ', 'ช่างซ่อมบำรุง', ''],
        ['S01', 'ธนา', 'หัวหน้า ธนา', 'หัวหน้าช่างซ่อมบำรุง', 'DEMO-S01']]
        .map((s, i) => ({ code: 'DEMO-' + s[0], nickname: s[1], fullName: s[2], position: s[3], userId: s[4], technicianId: '', team: 'rotate', sort: i + 1, active: true, cycle: rot[i].split(''), anchor }));
      [['E01', 'ปิติ', 'วิศวกร ปิติ', 'วิศวกร', 'DEMO-E01', 'ODDDDDD'], ['T06', 'ใจดี', 'ธุรการ ใจดี', 'เจ้าหน้าที่ธุรการ', '', 'ODDDDDD'],
        ['T07', 'สุดา', 'ช่าง สุดา', 'ช่างซ่อมบำรุง', '', 'DDDDDDO'], ['T08', 'กล้า', 'ช่าง กล้า', 'ช่างซ่อมบำรุง', '', 'DDDDDDO']]
        .forEach((s, i) => st.push({ code: 'DEMO-' + s[0], nickname: s[1], fullName: s[2], position: s[3], userId: s[4], technicianId: '', team: 'day', sort: 10 + i, active: true, cycle: s[5].split(''), anchor }));
      db.shift = { staff: st, days: {} };
      save();
    }
    return db.shift;
  }
  const leaveQuota = (uid, year, type) => { const q = leaveDb().quotas.find((x) => x.userId === uid && x.year === year && x.type === type); return q ? q.days : LV.types[type].quota; };
  const leaveUsed = (uid, year, type, f) => leaveDb().list.filter((l) => l.employeeUserId === uid && l.leaveType === type && Number(l.startDate.slice(0, 4)) === year
    && (f || LV.ACTIVE).includes(l.status)).reduce((a, l) => a + Number(l.days), 0);
  function pmNewJob(pm, plan, due, reason, by, note) {
    const n = pm.seq++;
    const j = {
      id: 'pj' + n + '-' + Date.now().toString(36), number: 'PM-' + P.today().slice(2, 4) + P.today().slice(5, 7) + '-' + String(n).padStart(4, '0'),
      planId: plan.id, dueDate: due, dueReason: reason, status: 'PLANNED', technicianId: plan.technicianId, checklist: clone(plan.checklist),
      results: [], note: '', attachments: [], meterAtDone: null, requestId: null, startedAt: null, doneAt: null, doneBy: '',
      verifiedAt: null, verifiedBy: '', log: [{ at: now(), by, action: reason === 'manual' ? 'สร้างงาน PM นอกรอบ' : 'สร้างงาน PM', note }],
      createdAt: now(), updatedAt: now()
    };
    pm.jobs.push(j);
    return j;
  }
  const pmHasOpen = (pm, planId) => pm.jobs.some((j) => j.planId === planId && P.isOpen(j.status));
  function pmRole(list, msg) { const u = requireUser(); if (!list.includes(u.role)) throw new Error(msg); return u; }

  let mem = null;
  function load() {
    if (mem) return mem;
    try { mem = JSON.parse(store.get(KEY)); } catch (e) { mem = null; }
    if (!mem || !Array.isArray(mem.requests)) {
      mem = { departments: seedDepartments.slice(), users: [] };
    }
    // ข้อมูลตัวอย่างรุ่นเก่า (เครื่องจักรสมมติ) → สร้างใบแจ้งซ่อมตัวอย่างใหม่ แต่คงผู้ใช้และแผนกไว้
    if (mem.dataVersion !== DATA_VERSION) {
      Object.assign(mem, { requests: seedCurrent().concat(seedPast()), seq: 9, d365Seq: 1300, woSeq: 900, dataVersion: DATA_VERSION });
      save();
    }
    return mem;
  }
  function save() { store.set(KEY, JSON.stringify(mem)); }
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const findReq = (id) => load().requests.find((r) => r.id === id);
  const techName = (id) => (technicians.find((t) => t.id === id) || {}).name || 'ช่าง';

  function applyStatus(r, to, by, comment, source) {
    const from = r.status;
    r.status = to;
    r.updatedAt = now();
    // กฎเดียวกับ trigger requests_downtime ในฐานข้อมูล
    if (r.machineDown) {
      if (['COMPLETED', 'REJECTED', 'CANCELLED'].includes(to) && !r.upAt) r.upAt = r.updatedAt;
      else if (['IN_PROGRESS', 'WAITING_PARTS'].includes(to) && from === 'COMPLETED') r.upAt = null;
    }
    r.history.push(h(to, r.updatedAt, by, comment, source));
    return { id: r.id, number: r.number, title: r.title, from, to, source };
  }

  // ---------- รหัสผ่านและ session ----------
  async function hashPw(salt, pw) {
    const data = new TextEncoder().encode(salt + ':' + pw);
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', data);
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // สำรองเมื่อเปิดผ่าน http ที่ไม่ใช่ localhost (browser ไม่ให้ใช้ crypto.subtle) — ใช้ทดลองเท่านั้น
    let x = 0x811c9dc5;
    for (const b of data) { x ^= b; x = Math.imul(x, 0x01000193) >>> 0; }
    return 'fnv:' + x.toString(16);
  }
  function randomString(n, alphabet) {
    const a = new Uint32Array(n);
    crypto.getRandomValues(a);
    return [...a].map((v) => alphabet[v % alphabet.length]).join('');
  }
  // ตัดตัวที่สับสนง่ายออก (0/O, 1/l/I)
  const tempPassword = () => randomString(4, 'ABCDEFGHJKLMNPQRSTUVWXYZ') + randomString(4, '23456789');

  const findUser = (userId) => load().users.find((u) => u.userId.toLowerCase() === String(userId || '').trim().toLowerCase());
  const publicUser = (u) => ({
    userId: u.userId, name: u.name, departmentCode: u.departmentCode, role: u.role, active: u.active, email: u.email || '',
    mustChangePassword: u.mustChangePassword, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt,
    canViewProduction: !!u.canViewProduction, canViewSim: !!u.canViewSim
  });

  function setSession(userId) { store.set(SESSION_KEY, JSON.stringify({ userId, exp: Date.now() + SESSION_HOURS * 3600e3 })); }
  function sessionUser() {
    let s = null;
    try { s = JSON.parse(store.get(SESSION_KEY)); } catch (e) { s = null; }
    if (!s || s.exp < Date.now()) return null;
    const u = findUser(s.userId);
    return u && u.active ? u : null;
  }
  // อีเมลร่วม (APP_CONFIG.sharedEmails) ใช้ได้หลายบัญชีตามจำนวนที่กำหนด — อีเมลอื่น 1 บัญชี (รวมคำขอที่รออนุมัติ)
  const sharedMax = (email) => ((window.APP_CONFIG || {}).sharedEmails || {})[String(email || '').toLowerCase()] || 0;
  function checkEmailFree(email, self, msgTaken) {
    const db = load();
    const used = db.users.filter((x) => x !== self && (x.email || '').toLowerCase() === email).length
      + (db.signups || []).filter((s) => s.status === 'pending' && s.email === email).length;
    const max = sharedMax(email);
    if (max ? used >= max : used > 0) throw new Error(max ? `อีเมล ${email} ใช้ได้สูงสุด ${max} บัญชี — ใช้ครบแล้ว (รวมคำขอที่รออนุมัติ)` : msgTaken);
  }
  function requireUser() { const u = sessionUser(); if (!u) throw new Error('กรุณาเข้าสู่ระบบใหม่'); return u; }

  // การจัดการพลังงาน (โหมดจำลอง) — เก็บแยกใน localStorage พร้อมข้อมูลตัวอย่างสมมติ
  function enEdit() { const u = requireUser(); if (!MFN.ui.can('energyEdit')) throw new Error('บันทึก/แก้ไขได้เฉพาะวิศวกร หัวหน้างาน ผู้จัดการ และ Admin'); return u; }
  function enSave(db) { store.set('mfn.mock.energy', JSON.stringify(db)); }
  function enDb() {
    try { const d = JSON.parse(store.get('mfn.mock.energy') || 'null'); if (d) return d; } catch (e) { /* สร้างใหม่ */ }
    const monthly = [], y0 = new Date().getFullYear() - 1, curM = new Date().getMonth();
    for (let y = y0; y <= y0 + 1; y++) {
      for (let m = 1; m <= 12; m++) {
        if (y > y0 && m > curM) break;   // ปีนี้ถึงเดือนที่แล้ว
        const k = 1 + 0.08 * Math.sin(m / 2) - (y > y0 ? 0.05 + m * 0.004 : 0), pcs = Math.round(410000 * (1 + 0.06 * Math.cos(m)));
        const sol = Math.round(52000 + 9000 * Math.sin(m / 1.8));   // Solar ตัวอย่าง (รวมอยู่ใน kwh)
        monthly.push({ ym: `${y}-${String(m).padStart(2, '0')}`, kwh: Math.round(520000 * k), elecBaht: Math.round(520000 * k * 4.35),
          lpgKg: Math.round(38000 * k * (y > y0 ? 0.97 : 1)), lpgBaht: Math.round(38000 * k * 26.5), prodPcs: pcs, note: '', updatedBy: 'ผู้ใช้ตัวอย่าง', updatedAt: now(),
          solarKwh: sol, solarBaht: Math.round(sol * 2.35) });
      }
    }
    const y = y0 + 1, d = (mm, dd) => `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    const db = {
      settings: { mjPerKwh: 3.6, mjPerKgLpg: 50.22, updatedBy: '', updatedAt: '' },
      monthly,
      targets: [{ year: y, baselineYear: y0, reducePct: 5, note: 'เป้าหมายตัวอย่าง', updatedBy: 'ผู้ใช้ตัวอย่าง' }],
      activities: [
        { id: 'en-demo1', code: `EN-${y}-001`, year: y, title: 'เปลี่ยนหลอดไฟโรงงานเป็น LED', detail: 'เปลี่ยนหลอด Metal Halide 400W เป็น LED High Bay 150W จำนวน 120 ชุด', area: 'อาคารผลิต 1', machine: '',
          ownerId: null, ownerName: 'วิศวกร ตัวอย่าง', status: 'DONE', planStart: d(1, 15), planEnd: d(3, 31), actStart: d(1, 20), actEnd: d(3, 25), progress: 100,
          targetKwh: 120000, targetLpgKg: 0, investBaht: 540000, results: [{ ym: `${y}-04`, kwh: 9800, lpg: 0, note: '' }, { ym: `${y}-05`, kwh: 10400, lpg: 0, note: '' }, { ym: `${y}-06`, kwh: 10150, lpg: 0, note: '' }],
          photos: [], docs: [], createdByName: 'ผู้ใช้ตัวอย่าง', createdAt: now(), updatedAt: now() },
        { id: 'en-demo2', code: `EN-${y}-002`, year: y, title: 'หุ้มฉนวนท่อไอร้อนเตาอบ', detail: 'ลดการสูญเสียความร้อนจากท่อและผนังเตาอบ ลดการใช้ LPG', area: 'ไลน์อบ', machine: 'เตาอบตัวอย่าง OV-01',
          ownerId: null, ownerName: 'หัวหน้างาน ตัวอย่าง', status: 'ACTIVE', planStart: d(4, 1), planEnd: d(8, 31), actStart: d(4, 10), actEnd: null, progress: 60,
          targetKwh: 0, targetLpgKg: 18000, investBaht: 250000, results: [], photos: [], docs: [], createdByName: 'ผู้ใช้ตัวอย่าง', createdAt: now(), updatedAt: now() },
        { id: 'en-demo3', code: `EN-${y}-003`, year: y, title: 'ติดตั้ง Inverter ปั๊มน้ำหล่อเย็น', detail: 'ควบคุมรอบมอเตอร์ตามความต้องการจริง', area: 'ห้องปั๊ม', machine: 'ปั๊มตัวอย่าง P-02',
          ownerId: null, ownerName: 'วิศวกร ตัวอย่าง', status: 'PLANNED', planStart: d(9, 1), planEnd: d(11, 30), actStart: null, actEnd: null, progress: 0,
          targetKwh: 65000, targetLpgKg: 0, investBaht: 180000, results: [], photos: [], docs: [], createdByName: 'ผู้ใช้ตัวอย่าง', createdAt: now(), updatedAt: now() }
      ]
    };
    enSave(db); return db;
  }
  function requireAdmin() { const u = requireUser(); if (u.role !== 'admin') throw new Error('เฉพาะผู้ดูแลระบบเท่านั้น'); return u; }
  function checkPassword(pw) { const p = MFN.ui.passwordProblem(pw); if (p) throw new Error(p); }

  async function makeUser({ userId, name, departmentCode, role, password, mustChangePassword }) {
    const salt = randomString(16, 'abcdefghijklmnopqrstuvwxyz0123456789');
    return {
      userId, name, departmentCode, role, active: true, salt, passwordHash: await hashPw(salt, password),
      mustChangePassword: !!mustChangePassword, createdAt: now(), lastLoginAt: null
    };
  }

  // User ID อัตโนมัติ = รหัสแผนก + เลขลำดับ 3 หลัก เช่น PRD001
  function nextUserId(code) {
    const re = new RegExp('^' + code + '(\\d+)$', 'i');
    const max = load().users.reduce((m, u) => { const x = u.userId.match(re); return x ? Math.max(m, Number(x[1])) : m; }, 0);
    return code + String(max + 1).padStart(3, '0');
  }

  const deptExists = (code) => load().departments.some((d) => d.code === code);

  return {
    mode: 'mock',

    // ---------- การเข้าสู่ระบบ ----------
    async setupState() { return { needsSetup: !load().users.some((u) => u.role === 'admin') }; },
    async setupAdmin({ userId, name, departmentCode, password }) {
      await delay(200);
      const db = load();
      if (db.users.some((u) => u.role === 'admin')) throw new Error('ตั้งค่าผู้ดูแลระบบไปแล้ว');
      if (!/^[A-Za-z0-9._-]{3,20}$/.test(userId || '')) throw new Error('User ID ใช้ได้เฉพาะ A-Z, 0-9, . _ - ความยาว 3–20 ตัว');
      if (!name || !name.trim()) throw new Error('กรุณาระบุชื่อ');
      checkPassword(password);
      const u = await makeUser({ userId, name: name.trim(), departmentCode, role: 'admin', password });
      db.users.push(u);
      save();
      setSession(u.userId);
      return publicUser(u);
    },
    async login(identifier, password) {
      await delay(250);
      const id = String(identifier || '').trim().toLowerCase();
      if (sharedMax(id)) throw new Error(`${id} เป็นอีเมลที่ใช้ร่วมกันหลายบัญชี — กรุณาเข้าสู่ระบบด้วย User ID ของคุณ`);
      const u = id.includes('@') ? load().users.find((x) => (x.email || '').toLowerCase() === id) : findUser(id);
      if (!u && id.includes('@') && (load().signups || []).some((s) => s.email === id && s.status === 'pending')) {
        throw new Error('บัญชียังรอการอนุมัติ หรือถูกปิดการใช้งาน — ติดต่อผู้ดูแลระบบ');
      }
      if (!u || !u.active || (await hashPw(u.salt, password)) !== u.passwordHash) throw new Error('User ID/อีเมล หรือรหัสผ่านไม่ถูกต้อง');
      u.lastLoginAt = now();
      save();
      setSession(u.userId);
      return publicUser(u);
    },
    async me() { const u = sessionUser(); return u ? publicUser(u) : null; },
    async logout() { store.del(SESSION_KEY); },
    async changePassword(oldPassword, newPassword) {
      await delay(200);
      const u = requireUser();
      if ((await hashPw(u.salt, oldPassword)) !== u.passwordHash) throw new Error('รหัสผ่านปัจจุบันไม่ถูกต้อง');
      checkPassword(newPassword);
      if (oldPassword === newPassword) throw new Error('รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม');
      u.passwordHash = await hashPw(u.salt, newPassword);
      u.mustChangePassword = false;
      save();
      return publicUser(u);
    },

    // ---------- ผู้ใช้งานและแผนก (เฉพาะ Admin) ----------
    async listUsers() { await delay(80); requireAdmin(); return load().users.map(publicUser); },
    async createUsers({ departmentCode, role, names }) {
      await delay(250);
      requireAdmin();
      if (!deptExists(departmentCode)) throw new Error('ไม่พบแผนก');
      if (!S.roles[role]) throw new Error('บทบาทไม่ถูกต้อง');
      const list = (names || []).map((n) => n.trim()).filter(Boolean);
      if (!list.length) throw new Error('กรุณาระบุรายชื่ออย่างน้อย 1 คน');
      if (list.length > 50) throw new Error('สร้างได้ครั้งละไม่เกิน 50 คน');
      const results = [];
      for (const name of list) {
        const pw = tempPassword();
        const u = await makeUser({ userId: nextUserId(departmentCode), name, departmentCode, role, password: pw, mustChangePassword: true });
        load().users.push(u);
        results.push({ user: publicUser(u), tempPassword: pw });
      }
      save();
      return results;
    },
    async updateUser(userId, patch) {
      await delay(150);
      const me = requireAdmin();
      const u = findUser(userId);
      if (!u) throw new Error('ไม่พบผู้ใช้');
      const admins = load().users.filter((x) => x.role === 'admin' && x.active);
      const losingAdmin = u.role === 'admin' && ((patch.role && patch.role !== 'admin') || patch.active === false);
      if (losingAdmin && admins.length <= 1) throw new Error('ต้องมีผู้ดูแลระบบที่ใช้งานอยู่อย่างน้อย 1 คน');
      if (u.userId === me.userId && patch.active === false) throw new Error('ไม่สามารถปิดการใช้งานบัญชีของตัวเองได้');
      if (patch.name !== undefined) { if (!patch.name.trim()) throw new Error('กรุณาระบุชื่อ'); u.name = patch.name.trim(); }
      if (patch.departmentCode !== undefined) { if (!deptExists(patch.departmentCode)) throw new Error('ไม่พบแผนก'); u.departmentCode = patch.departmentCode; }
      if (patch.role !== undefined) { if (!S.roles[patch.role]) throw new Error('บทบาทไม่ถูกต้อง'); u.role = patch.role; }
      if (patch.active !== undefined) u.active = !!patch.active;
      if (patch.canViewProduction !== undefined) u.canViewProduction = !!patch.canViewProduction;
      if (patch.canViewSim !== undefined) u.canViewSim = !!patch.canViewSim;
      if (patch.email !== undefined) {
        const email = String(patch.email).trim().toLowerCase();
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('รูปแบบอีเมลไม่ถูกต้อง');
        if (email && email !== (u.email || '').toLowerCase()) checkEmailFree(email, u, 'อีเมลนี้ถูกใช้กับบัญชีอื่นแล้ว');
        u.email = email || null;
      }
      save();
      return publicUser(u);
    },
    async setUserEmail(userId, email) { return this.updateUser(userId, { email }); },
    // โหมดจำลองส่งอีเมลจริงไม่ได้ — แจ้งให้รู้ว่าทำงานถูกต้อง
    async sendPasswordReset(userId) {
      await delay(300);
      requireAdmin();
      const u = findUser(userId);
      if (!u) throw new Error('ไม่พบผู้ใช้');
      if (!u.email) throw new Error('ผู้ใช้นี้ยังไม่มีอีเมล — เพิ่มอีเมลในหน้า "แก้ไข" ก่อน');
      return { email: u.email, simulated: true };
    },
    async setNewPassword() { throw new Error('โหมดจำลองไม่รองรับลิงก์รีเซ็ตทางอีเมล'); },

    // ---------- ขอสร้างบัญชี / อนุมัติ ----------
    async registerRequest({ name, email, departmentCode, password, note }) {
      await delay(300);
      const db = load();
      db.signups = db.signups || [];
      email = String(email || '').trim().toLowerCase();
      if (!name || name.trim().length < 2) throw new Error('กรุณาระบุชื่อ-นามสกุล');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('รูปแบบอีเมลไม่ถูกต้อง');
      if (!deptExists(departmentCode)) throw new Error('กรุณาเลือกแผนก');
      checkPassword(password);
      checkEmailFree(email, null, 'อีเมลนี้มีบัญชีหรือคำขอที่รออนุมัติอยู่แล้ว');
      const salt = randomString(16, 'abcdefghijklmnopqrstuvwxyz0123456789');
      db.signups.push({ id: 's' + Date.now().toString(36), name: name.trim(), email, departmentCode, note: (note || '').trim(),
        status: 'pending', createdAt: now(), salt, passwordHash: await hashPw(salt, password) });
      save();
      return { ok: true };
    },
    async listSignupRequests() {
      await delay(80); requireAdmin();
      return (load().signups || []).filter((s) => s.status === 'pending')
        .map((s) => ({ id: s.id, name: s.name, email: s.email, departmentCode: s.departmentCode, note: s.note, status: s.status, createdAt: s.createdAt }));
    },
    async approveSignup(id, { role, departmentCode }) {
      await delay(200); requireAdmin();
      const db = load();
      const s = (db.signups || []).find((x) => x.id === id && x.status === 'pending');
      if (!s) throw new Error('ไม่พบคำขอ หรือคำขอถูกดำเนินการไปแล้ว');
      const code = departmentCode || s.departmentCode;
      const u = { userId: nextUserId(code), name: s.name, departmentCode: code, role: S.roles[role] ? role : 'requester', active: true,
        email: s.email, salt: s.salt, passwordHash: s.passwordHash, mustChangePassword: false, createdAt: now(), lastLoginAt: null };
      db.users.push(u);
      s.status = 'approved';
      save();
      return publicUser(u);
    },
    async rejectSignup(id) {
      await delay(150); requireAdmin();
      const s = (load().signups || []).find((x) => x.id === id && x.status === 'pending');
      if (!s) throw new Error('ไม่พบคำขอ หรือคำขอถูกดำเนินการไปแล้ว');
      s.status = 'rejected';
      save();
      return { ok: true };
    },
    async resetPassword(userId) {
      await delay(150);
      requireAdmin();
      const u = findUser(userId);
      if (!u) throw new Error('ไม่พบผู้ใช้');
      const pw = tempPassword();
      u.passwordHash = await hashPw(u.salt, pw);
      u.mustChangePassword = true;
      save();
      return { tempPassword: pw };
    },
    async listDepartments() { await delay(50); return clone(load().departments); },
    async createDepartment({ code, name }) {
      await delay(150);
      requireAdmin();
      code = String(code || '').trim().toUpperCase();
      if (!/^[A-Z]{2,5}$/.test(code)) throw new Error('รหัสแผนกต้องเป็นตัวอักษรภาษาอังกฤษ 2–5 ตัว');
      if (deptExists(code)) throw new Error('รหัสแผนกนี้มีอยู่แล้ว');
      if (!name || !name.trim()) throw new Error('กรุณาระบุชื่อแผนก');
      const d = { code, name: name.trim() };
      load().departments.push(d);
      save();
      return d;
    },

    // ---------- ใบแจ้งซ่อม ----------
    async listRequests() { await delay(150); requireUser(); return clone(load().requests); },
    async getRequest(id) {
      await delay(100);
      requireUser();
      const r = findReq(id);
      if (!r) throw new Error('ไม่พบใบแจ้งซ่อม');
      return clone(r);
    },
    async createRequest(data) {
      await delay(400);
      const u = requireUser();
      if ((data.attachments || []).length > 2) throw new Error('แนบรูปได้ไม่เกิน 2 รูป');
      if ((data.attachments || []).length < S.PHOTOS_BEFORE) throw new Error(`กรุณาแนบรูปก่อนซ่อมให้ครบ ${S.PHOTOS_BEFORE} รูป`);
      const db = load();
      const dept = ['admin', 'manager', 'supervisor', 'clerk'].includes(u.role) && data.department ? data.department : u.departmentCode;
      const n = db.seq++;
      const r = {
        id: 'r' + n + '-' + Date.now().toString(36),
        number: 'REQ-2609-' + String(n).padStart(4, '0'),
        title: data.title, description: data.description, assetId: data.assetId || null,
        type: data.type, priority: Number(data.priority), reporter: u.name, reporterId: u.userId, department: dept,
        createdAt: now(), updatedAt: now(), status: 'SUBMITTED',
        d365RequestId: null, d365WorkOrderId: null, technicianId: null,
        syncState: 'pending', attachments: data.attachments || [], afterAttachments: [],
        channel: data.channel === 'qr' ? 'qr' : 'form', symptom: data.symptom || '',
        contactName: data.contactName || '', contactDepartment: data.contactDepartment || '', contact: data.contact || '',
        assetOtherName: data.assetOtherName || '', assetOtherLocation: data.assetOtherLocation || '', assetOtherZone: data.assetOtherZone || '',
        typeOther: data.typeOther || '',
        machineDown: !!data.machineDown,
        downAt: data.machineDown ? new Date(Math.min(Date.now(), new Date(data.downAt || Date.now()).getTime())).toISOString() : null,
        upAt: null,
        history: [h('SUBMITTED', now(), u.name, [
          data.contactName ? 'ผู้แจ้ง: ' + data.contactName + (data.contactDepartment ? ' (' + data.contactDepartment + ')' : '') : '',
          data.contact ? 'ติดต่อ: ' + data.contact : ''
        ].filter(Boolean).join(' · '))]
      };
      db.requests.unshift(r);
      save();
      return clone(r);
    },
    async openRequestsForAsset(assetId) {
      await delay(100);
      return clone(load().requests.filter((r) => r.assetId === assetId && !['CLOSED', 'REJECTED', 'CANCELLED'].includes(r.status)));
    },
    async transition(id, to, payload) {
      await delay(300);
      const u = requireUser();
      const r = findReq(id);
      if (!r) throw new Error('ไม่พบใบแจ้งซ่อม');
      const t = (S.transitions[r.status] || []).find((x) => x.to === to);
      if (!t) throw new Error('ไม่สามารถเปลี่ยนสถานะจาก ' + S.defs[r.status].th + ' เป็น ' + S.defs[to].th);
      if (!S.canDo(t, u.role)) throw new Error('บทบาทของคุณไม่มีสิทธิ์ทำขั้นตอนนี้');
      if (to === 'COMPLETED' && (payload.afterAttachments || []).length !== S.PHOTOS_AFTER) throw new Error(`กรุณาแนบรูปหลังซ่อมให้ครบ ${S.PHOTOS_AFTER} รูป`);
      let comment = payload.comment || '';
      if (to === 'COMPLETED') r.afterAttachments = payload.afterAttachments;
      if (payload.technicianId) {
        r.technicianId = payload.technicianId;
        comment = 'มอบหมาย: ' + techName(payload.technicianId) + (comment ? ' — ' + comment : '');
      }
      if (to === 'COMPLETED' && r.machineDown && payload.upAt) {
        if (new Date(payload.upAt) < new Date(r.downAt)) throw new Error('เวลาเครื่องกลับมาเดินต้องอยู่หลังเวลาเครื่องหยุด');
        if (new Date(payload.upAt).getTime() > Date.now() + 300000) throw new Error('เวลาเครื่องกลับมาเดินต้องไม่อยู่ในอนาคต');
        r.upAt = payload.upAt;
      }
      applyStatus(r, to, u.name, comment, 'Portal');
      r.syncState = 'pending';
      save();
      return clone(r);
    },
    async setDowntime(id, { machineDown, downAt, upAt }) {
      await delay(200);
      const u = requireUser();
      if (!['admin', 'manager', 'supervisor', 'technician'].includes(u.role)) throw new Error('แก้ไขเวลาเครื่องหยุดได้เฉพาะช่าง หัวหน้างาน ผู้จัดการ หรือผู้ดูแลระบบ');
      const r = findReq(id);
      if (!r) throw new Error('ไม่พบใบแจ้งซ่อม');
      if (machineDown) {
        const d = new Date(downAt || NaN).getTime();
        if (!d) throw new Error('กรุณาระบุเวลาเครื่องหยุด');
        if (d > Date.now() + 300000) throw new Error('เวลาเครื่องหยุดต้องไม่อยู่ในอนาคต');
        if (d < new Date(r.createdAt).getTime() - 30 * 864e5) throw new Error('เวลาเครื่องหยุดต้องไม่เกิน 30 วันก่อนวันแจ้งซ่อม');
        if (!upAt && ['COMPLETED', 'CLOSED', 'REJECTED', 'CANCELLED'].includes(r.status)) throw new Error('งานนี้จบแล้ว กรุณาระบุเวลาเครื่องกลับมาเดิน');
        if (upAt && new Date(upAt).getTime() > Date.now() + 300000) throw new Error('เวลาเครื่องกลับมาเดินต้องไม่อยู่ในอนาคต');
        if (upAt && new Date(upAt).getTime() < d) throw new Error('เวลาเครื่องกลับมาเดินต้องอยู่หลังเวลาเครื่องหยุด');
      }
      Object.assign(r, { machineDown: !!machineDown, downAt: machineDown ? downAt : null, upAt: machineDown ? upAt || null : null,
        downtimeEditedBy: u.name, downtimeEditedAt: now(), updatedAt: now() });
      save();
      return clone(r);
    },
    async listAssets() { await delay(50); return clone(assets); },
    async listTechnicians() { await delay(50); return clone(technicians); },
    async listPeople() { await delay(50); return clone((MFN.PEOPLE && MFN.PEOPLE.items) || []); },

    // ---------- รูปภาพ: โหมดจำลองเก็บเป็น dataUrl ใน browser ----------
    async uploadAttachment(blob, name) {
      await delay(150);
      const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
      return { name: String(name || 'รูปภาพ').slice(0, 80), dataUrl };
    },
    async attachmentUrls(list) { return (list || []).map((x) => x.dataUrl || ''); },

    // ---------- แผน PM (กฎเดียวกับฟังก์ชันในฐานข้อมูล) ----------
    async listPmPlans() { await delay(60); pmRole(P.roles.view, 'ไม่มีสิทธิ์เข้าถึงแผน PM'); return clone(pmDb().plans); },
    async savePmPlan(p) {
      await delay(200);
      const u = pmRole(P.roles.plan, 'แก้ไขแผน PM ได้เฉพาะหัวหน้างาน ผู้จัดการ หรือผู้ดูแลระบบ');
      if (!String(p.title || '').trim()) throw new Error('กรุณาระบุชื่องาน PM');
      if (!p.assetId && !String(p.assetOtherName || '').trim()) throw new Error('กรุณาเลือกเครื่องจักร');
      if (!p.useCalendar && !p.useMeter) throw new Error('กรุณาเลือกรอบ PM อย่างน้อย 1 แบบ');
      if (p.useCalendar && (!(p.intervalValue >= 1) || !p.intervalUnit || !p.nextDueDate)) throw new Error('กรุณาระบุรอบตามปฏิทินและวันครบกำหนดครั้งแรก');
      if (p.useMeter && !(p.meterInterval > 0)) throw new Error('กรุณาระบุรอบชั่วโมงเดินเครื่อง');
      const pm = pmDb();
      const fields = {
        title: String(p.title).trim(), assetId: p.assetId || null, assetOtherName: p.assetOtherName || '', assetOtherLocation: p.assetOtherLocation || '',
        assetOtherZone: p.assetOtherZone || '', useCalendar: !!p.useCalendar, intervalValue: p.useCalendar ? Number(p.intervalValue) : null,
        intervalUnit: p.useCalendar ? p.intervalUnit : null, nextDueDate: p.useCalendar ? p.nextDueDate : null,
        monthDays: p.useCalendar && p.monthDays && p.monthDays.length ? p.monthDays.slice() : [], useMeter: !!p.useMeter,
        meterInterval: p.useMeter ? Number(p.meterInterval) : null, meterCurrent: p.useMeter ? Number(p.meterCurrent || 0) : 0,
        meterAtLast: p.useMeter ? Number(p.meterAtLast || 0) : 0, technicianId: p.technicianId || null, estMinutes: p.estMinutes ? Number(p.estMinutes) : null,
        checklist: p.checklist || [], notes: p.notes || '', active: p.active !== false, updatedAt: now()
      };
      let plan = p.id && pm.plans.find((x) => x.id === p.id);
      if (plan) Object.assign(plan, fields);
      else { plan = Object.assign({ id: 'pl' + Date.now().toString(36), lastDoneDate: null, meterReadAt: null, createdBy: u.name, createdAt: now() }, fields); pm.plans.push(plan); }
      save();
      return clone(plan);
    },
    async listPmJobs() { await delay(80); pmRole(P.roles.view, 'ไม่มีสิทธิ์เข้าถึงแผน PM'); return clone(pmDb().jobs).sort((a, b) => b.dueDate.localeCompare(a.dueDate)); },
    async getPmJob(id) {
      await delay(60); pmRole(P.roles.view, 'ไม่มีสิทธิ์เข้าถึงแผน PM');
      const j = pmDb().jobs.find((x) => x.id === id);
      if (!j) throw new Error('ไม่พบงาน PM');
      return clone(j);
    },
    async pmGenerate() {
      pmRole(P.roles.view, 'ไม่มีสิทธิ์เข้าถึงแผน PM');
      const pm = pmDb(); let n = 0;
      const limit = P.addDays(P.today(), 7);
      pm.plans.filter((p) => p.active && !pmHasOpen(pm, p.id)).forEach((p) => {
        if (p.useCalendar && p.nextDueDate <= limit) { pmNewJob(pm, p, p.nextDueDate, 'calendar', 'ระบบ', 'ถึงรอบตามปฏิทิน'); n++; }
        else if (p.useMeter && p.meterCurrent >= p.meterAtLast + p.meterInterval * 0.9) { pmNewJob(pm, p, P.today(), 'meter', 'ระบบ', 'ถึงรอบตามชั่วโมงเดินเครื่อง'); n++; }
      });
      if (n) save();
      return n;
    },
    async pmAdminDelete(planId, jobsOnly) {
      await delay(80);
      if (requireUser().role !== 'admin') throw new Error('ลบแผน PM ได้เฉพาะผู้ดูแลระบบ');
      const pm = pmDb();
      if (jobsOnly) { const before = pm.jobs.length; pm.jobs = pm.jobs.filter((j) => !(j.planId === planId && j.status === 'PLANNED')); save(); return before - pm.jobs.length; }
      if (!pm.plans.some((p) => p.id === planId)) throw new Error('ไม่พบแผน PM');
      const n = pm.jobs.filter((j) => j.planId === planId).length;
      pm.plans = pm.plans.filter((p) => p.id !== planId); pm.jobs = pm.jobs.filter((j) => j.planId !== planId); save();
      return n;
    },
    async pmCreateJob(planId) {
      await delay(150);
      const u = pmRole(P.roles.plan, 'สร้างงาน PM ได้เฉพาะหัวหน้างาน ผู้จัดการ หรือผู้ดูแลระบบ');
      const pm = pmDb(); const p = pm.plans.find((x) => x.id === planId && x.active);
      if (!p) throw new Error('ไม่พบแผน PM');
      if (pmHasOpen(pm, p.id)) throw new Error('แผนนี้มีงาน PM ที่ยังไม่ปิดอยู่แล้ว');
      const j = pmNewJob(pm, p, P.today(), 'manual', u.name, ''); save();
      return clone(j);
    },
    async pmSetMeter(planId, hours) {
      await delay(120);
      pmRole(P.roles.meter, 'ไม่มีสิทธิ์บันทึกชั่วโมงเดินเครื่อง');
      if (!(Number(hours) >= 0)) throw new Error('ชั่วโมงเดินเครื่องไม่ถูกต้อง');
      const p = pmDb().plans.find((x) => x.id === planId && x.useMeter);
      if (!p) throw new Error('ไม่พบแผน PM ที่ใช้ชั่วโมงเดินเครื่อง');
      p.meterCurrent = Number(hours); p.meterReadAt = now(); save();
      return clone(p);
    },
    async pmJobAction(id, action, data) {
      await delay(200);
      const u = requireUser(); data = data || {};
      const pm = pmDb(); const j = pm.jobs.find((x) => x.id === id);
      if (!j) throw new Error('ไม่พบงาน PM');
      const p = pm.plans.find((x) => x.id === j.planId);
      const note = String(data.note || '').trim();
      const need = (list, msg) => { if (!list.includes(u.role)) throw new Error(msg); };
      let label = null;
      if (data.attachments && data.attachments.length > P.MAX_PHOTOS) throw new Error(`แนบรูปได้ไม่เกิน ${P.MAX_PHOTOS} รูป`);
      if (action === 'photos') {
        // แก้ไขรูปได้ตลอดจนกว่าหัวหน้างานจะตรวจรับ
        need(P.roles.work, 'แก้ไขรูปได้เฉพาะช่าง หัวหน้างาน หรือผู้ดูแลระบบ');
        if (!['IN_PROGRESS', 'DONE'].includes(j.status)) throw new Error('แก้ไขรูปได้เฉพาะงานที่กำลังทำหรือรอตรวจรับ (ยังไม่ตรวจรับ)');
        j.attachments = data.attachments || [];
        if (j.status === 'DONE') label = `แก้ไขรูปภาพ (${j.attachments.length} รูป)`;
      } else if (action === 'start') {
        need(P.roles.work, 'เริ่มงาน PM ได้เฉพาะช่าง หัวหน้างาน หรือผู้ดูแลระบบ');
        if (j.status !== 'PLANNED') throw new Error('งานนี้เริ่มไปแล้ว');
        Object.assign(j, { status: 'IN_PROGRESS', startedAt: now(), technicianId: data.technicianId || j.technicianId }); label = 'เริ่มทำ PM';
      } else if (action === 'save' || action === 'complete') {
        need(P.roles.work, 'บันทึกผล PM ได้เฉพาะช่าง หัวหน้างาน หรือผู้ดูแลระบบ');
        if (j.status !== 'IN_PROGRESS') throw new Error('ต้องกด "เริ่มทำ PM" ก่อนบันทึกผล');
        const meter = data.meter === '' || data.meter == null ? null : Number(data.meter);
        if (action === 'complete') {
          const r = data.results || [];
          if (r.length !== j.checklist.length || r.some((x) => typeof x.ok !== 'boolean')) throw new Error('กรุณาตรวจให้ครบทุกข้อใน Checklist');
          if (p.useMeter && meter == null) throw new Error('กรุณาระบุชั่วโมงเดินเครื่อง ณ วันที่ทำ PM');
          if ((data.attachments || j.attachments || []).length < 1) throw new Error('กรุณาแนบรูปอย่างน้อย 1 รูปก่อนส่งตรวจรับ');
        }
        if (data.results) j.results = data.results;
        if (data.note !== undefined) j.note = note;
        if (data.attachments) j.attachments = data.attachments;
        if (meter != null) { j.meterAtDone = meter; if (p.useMeter && meter > p.meterCurrent) { p.meterCurrent = meter; p.meterReadAt = now(); } }
        if (action === 'complete') { Object.assign(j, { status: 'DONE', doneAt: now(), doneBy: u.name }); label = 'บันทึกผล ส่งตรวจรับ'; }
      } else if (action === 'verify') {
        need(P.roles.verify, 'ตรวจรับงาน PM ได้เฉพาะหัวหน้างาน ผู้จัดการ หรือผู้ดูแลระบบ');
        if (j.status !== 'DONE') throw new Error('งานนี้ยังไม่ได้ส่งตรวจรับ');
        Object.assign(j, { status: 'VERIFIED', verifiedAt: now(), verifiedBy: u.name });
        const done = P.doneDate(j);
        p.lastDoneDate = done;
        if (p.useCalendar) p.nextDueDate = P.nextDue(p, j.dueReason === 'calendar' ? j.dueDate : done);
        if (p.useMeter) p.meterAtLast = j.meterAtDone != null ? j.meterAtDone : p.meterCurrent;
        label = 'ตรวจรับ ปิดงาน';
      } else if (action === 'reject') {
        need(P.roles.verify, 'ส่งกลับแก้ไขได้เฉพาะหัวหน้างาน ผู้จัดการ หรือผู้ดูแลระบบ');
        if (j.status !== 'DONE') throw new Error('งานนี้ยังไม่ได้ส่งตรวจรับ');
        if (!note) throw new Error('กรุณาระบุสิ่งที่ต้องแก้ไข');
        j.status = 'IN_PROGRESS'; label = 'ส่งกลับแก้ไข';
      } else if (action === 'skip') {
        need(P.roles.plan, 'ข้ามรอบได้เฉพาะหัวหน้างาน ผู้จัดการ หรือผู้ดูแลระบบ');
        if (!['PLANNED', 'IN_PROGRESS'].includes(j.status)) throw new Error('ข้ามรอบได้เฉพาะงานที่ยังไม่ส่งตรวจรับ');
        if (!note) throw new Error('กรุณาระบุเหตุผลที่ข้ามรอบ');
        j.status = 'SKIPPED';
        if (p.useCalendar && j.dueReason === 'calendar') p.nextDueDate = P.nextDue(p, j.dueDate);
        if (p.useMeter && j.dueReason === 'meter') p.meterAtLast = p.meterCurrent;
        label = 'ข้ามรอบนี้';
      } else if (action === 'assign') {
        need(P.roles.plan, 'มอบหมายช่างได้เฉพาะหัวหน้างาน ผู้จัดการ หรือผู้ดูแลระบบ');
        if (!['PLANNED', 'IN_PROGRESS'].includes(j.status)) throw new Error('มอบหมายช่างได้เฉพาะงานที่ยังไม่เสร็จ');
        if (!technicians.some((t) => t.id === data.technicianId)) throw new Error('กรุณาเลือกช่าง');
        j.technicianId = data.technicianId; label = 'มอบหมาย: ' + techName(data.technicianId);
      } else if (action === 'link') {
        const r = findReq(data.requestId);
        if (!r) throw new Error('ไม่พบใบแจ้งซ่อม');
        j.requestId = r.id; label = 'สร้างใบแจ้งซ่อม ' + r.number;
      } else throw new Error('คำสั่งไม่ถูกต้อง');
      j.updatedAt = now();
      if (label) j.log.push({ at: now(), by: u.name, action: label, note });
      save();
      return clone(j);
    },
    // Approve รวดเดียว (Admin เท่านั้น): ข้อที่ยังไม่ได้ตรวจ = ผ่าน → ส่งผล → ตรวจรับ → เลื่อนรอบถัดไป
    async pmApproveAll(id) {
      await delay(200);
      const u = requireUser();
      if (u.role !== 'admin') throw new Error('Approve รวดเดียวได้เฉพาะผู้ดูแลระบบ (Admin)');
      const pm = pmDb(); const j = pm.jobs.find((x) => x.id === id);
      if (!j) throw new Error('ไม่พบงาน PM');
      if (!['PLANNED', 'IN_PROGRESS', 'DONE'].includes(j.status)) throw new Error('งาน PM นี้ปิดแล้ว');
      const p = pm.plans.find((x) => x.id === j.planId);
      let filled = 0;
      if (j.status !== 'DONE') {
        j.results = j.checklist.map((c, i) => {
          const r = (j.results || [])[i] || {};
          if (typeof r.ok === 'boolean') return r;
          filled++; return Object.assign({}, r, { ok: true });
        });
        if (p.useMeter && j.meterAtDone == null) j.meterAtDone = p.meterCurrent;
        Object.assign(j, { status: 'DONE', startedAt: j.startedAt || now(), doneAt: now(), doneBy: u.name });
      }
      Object.assign(j, { status: 'VERIFIED', verifiedAt: now(), verifiedBy: u.name, updatedAt: now() });
      const done = P.doneDate(j);
      p.lastDoneDate = done;
      if (p.useCalendar) p.nextDueDate = P.nextDue(p, j.dueReason === 'calendar' ? j.dueDate : done);
      if (p.useMeter) p.meterAtLast = j.meterAtDone != null ? j.meterAtDone : p.meterCurrent;
      j.log.push({ at: now(), by: u.name, action: 'Approve รวดเดียว (Admin)', note: filled ? `ตั้งข้อที่ยังไม่ได้ตรวจเป็น "ผ่าน" ${filled} ข้อ` : '' });
      save();
      return clone(j);
    },

    // ---------- Stock อะไหล่ (กฎเดียวกับ stock_* ในฐานข้อมูล) ----------
    async listStockItems() { await delay(80); stockUser('view'); return clone(stockDb().items); },
    // อะไหล่ item D365 (กฎเดียวกับ stock_d365_import ในฐานข้อมูล)
    async listD365Items() { await delay(60); stockUser('view'); const db = load(); return clone(db.d365 || []).sort((a, b) => a.itemNumber.localeCompare(b.itemNumber)); },
    async importD365Items(rows, file) {
      await delay(200);
      const u = stockUser('manage');
      if (!Array.isArray(rows) || !rows.length) throw new Error('ไม่พบรายการในไฟล์');
      const db = load(); db.d365 = db.d365 || [];
      const by = new Map(db.d365.map((x) => [x.itemNumber, x])), seen = new Set(), res = { added: 0, updated: 0, unchanged: 0, zeroed: 0 };
      rows.forEach((r) => {
        const k = String(r.item || '').trim().toUpperCase(); if (!k) return; seen.add(k);
        const v = { itemNumber: k, productName: String(r.name || '').trim(), unit: String(r.unit || '').trim(), onhand: Math.max(0, Number(r.qty) || 0), locations: r.locations || {}, group: r.group || '' };
        const o = by.get(k);
        if (!o) { res.added++; db.d365.push(Object.assign(v, { inFile: true, sourceFile: file || '', importedBy: u.name, importedAt: now(), updatedAt: now() })); return; }
        const changed = o.productName !== v.productName || o.unit !== v.unit || o.onhand !== v.onhand || JSON.stringify(o.locations) !== JSON.stringify(v.locations) || !o.inFile;
        res[changed ? 'updated' : 'unchanged']++;
        Object.assign(o, v, { inFile: true, sourceFile: file || '', importedBy: u.name, importedAt: now() }, changed ? { updatedAt: now() } : {});
      });
      db.d365.filter((x) => x.inFile && !seen.has(x.itemNumber)).forEach((x) => { res.zeroed++; Object.assign(x, { onhand: 0, locations: {}, inFile: false, sourceFile: file || '', importedBy: u.name, importedAt: now(), updatedAt: now() }); });
      save();
      return res;
    },
    async getStockItem(code) {
      await delay(40); stockUser('view');
      const it = stockDb().items.find((i) => i.code === String(code).toUpperCase());
      if (!it) throw new Error('ไม่พบอะไหล่รหัส ' + code);
      return clone(it);
    },
    async listStockMoves(f) {
      await delay(60); stockUser('view'); f = f || {};
      const s0 = stockDb();
      return clone(s0.moves.filter((m) => (!f.itemId || m.itemId === f.itemId) && (!f.since || m.at >= f.since) && (!f.pending || m.ackStatus === 'PENDING'))
        .slice(0, f.limit || 2000).map((m) => withItem(s0, m)));
    },
    async stockAlertCounts() {
      stockUser('view'); const s0 = stockDb(); const act = s0.items.filter((i) => i.active);
      return { needOrder: act.filter(SK.needOrder).length, ordered: act.filter((i) => i.orderStatus === 'ORDERED').length,
        out: act.filter((i) => i.counted && i.qty <= 0).length, uncounted: act.filter((i) => !i.counted).length,
        pending: s0.moves.filter((m) => m.ackStatus === 'PENDING').length, total: act.length };
    },
    async stockPendingCount() { stockUser('view'); return stockDb().moves.filter((m) => m.ackStatus === 'PENDING').length; },

    // ---------- แผนผลิต vs ผลิตจริง (จำลอง: เก็บใน localStorage) ----------
    // ---------- Simulation ไลน์ผลิต (โหมดจำลอง: Scenario เก็บใน browser) ----------
    // ---------- Project Management (กฎเดียวกับ RLS ของ projects / project_finance) ----------
    async listProjects() {
      await delay(80);
      const u = requireUser();
      if (!MFN.PRJ.roles.view.includes(u.role)) throw new Error('ไม่มีสิทธิ์เข้าถึงระบบโครงการ');
      const db = prjDb(), money = MFN.PRJ.canSeeMoney(u);
      return clone(db.list.map((p) => Object.assign({}, p, { finance: money ? db.finance[p.id] || null : null })))
        .sort((a, b) => b.year - a.year || a.code.localeCompare(b.code));
    },
    async getProject(id) {
      await delay(60);
      const u = requireUser();
      const db = prjDb(), p = db.list.find((x) => x.id === id);
      if (!p || !MFN.PRJ.roles.view.includes(u.role)) throw new Error('ไม่พบโครงการ หรือคุณไม่มีสิทธิ์เข้าถึง');
      return clone(Object.assign({}, p, { finance: MFN.PRJ.canSeeMoney(u) ? db.finance[p.id] || null : null }));
    },
    async saveProject(d) {
      await delay(150);
      const u = requireUser();
      const db = prjDb();
      if (String(d.name || '').trim().length < 3) throw new Error('กรุณาใส่ชื่อโครงการ');
      if ((d.photos || []).length > MFN.PRJ.MAX_PHOTOS) throw new Error(`ใส่รูปได้ไม่เกิน ${MFN.PRJ.MAX_PHOTOS} รูป`);
      const fields = ['year', 'name', 'type', 'status', 'priority', 'description', 'objective', 'location', 'machine', 'ownerId', 'ownerName', 'team', 'contractor',
        'specText', 'termsText', 'docs', 'photos', 'stages', 'updates', 'deleteRequest', 'startDate', 'endDate'];
      const pick = (x) => fields.reduce((o, k) => { if (x[k] !== undefined) o[k] = clone(x[k]); return o; }, {});
      let p;
      if (d.id) {
        p = db.list.find((x) => x.id === d.id);
        if (!p) throw new Error('ไม่พบโครงการ');
        if (!MFN.PRJ.canEdit(p, u)) throw new Error('บันทึกไม่สำเร็จ — คุณไม่มีสิทธิ์แก้ไขโครงการนี้');
        Object.assign(p, pick(d), { updatedAt: now() });
      } else {
        if (!MFN.PRJ.canCreate(u)) throw new Error('สร้างโครงการได้เฉพาะวิศวกรขึ้นไป');
        const year = Number(d.year) || new Date().getFullYear();
        // ลำดับจากเลขที่ PRJ-ปี- (ปีของโครงการแก้ภายหลังได้ แต่เลขที่ไม่เปลี่ยน)
        const n = db.list.filter((x) => x.code.startsWith(`PRJ-${year}-`)).reduce((m, x) => Math.max(m, Number(x.code.slice(-3)) || 0), 0) + 1;
        p = Object.assign({ status: 'ACTIVE', priority: 'NORMAL', type: 'NEW_MACHINE', team: [], contractor: {}, docs: [], photos: [], stages: [], updates: [] }, pick(d),
          { id: 'prj' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), code: `PRJ-${year}-${String(n).padStart(3, '0')}`, year,
            createdBy: u.userId, createdByName: u.name, createdAt: now(), updatedAt: now() });
        db.list.push(p);
      }
      save();
      return clone(p);
    },
    async saveProjectFinance(projectId, f) {
      await delay(120);
      const u = requireUser();
      const db = prjDb(), p = db.list.find((x) => x.id === projectId);
      if (!p || !MFN.PRJ.canEditMoney(p, u)) throw new Error('บันทึกไม่สำเร็จ — คุณไม่มีสิทธิ์แก้ไขงบประมาณโครงการนี้');
      db.finance[projectId] = { budget: Number(f.budget) || 0, contractValue: Number(f.contractValue) || 0, costs: clone(f.costs || []), payments: clone(f.payments || []),
        updatedAt: now(), updatedByName: u.name };
      save();
      return clone(db.finance[projectId]);
    },
    async deleteProject(id) {
      const u = requireUser();
      if (!MFN.PRJ.canDelete(u)) throw new Error('ลบโครงการได้เฉพาะผู้จัดการฝ่าย (Admin) — กรุณาส่งคำขอลบ');
      const db = prjDb();
      db.list = db.list.filter((x) => x.id !== id); delete db.finance[id];
      save();
    },
    async listProjectPeople() {
      requireUser();
      return load().users.filter((x) => x.active !== false && MFN.PRJ.roles.view.includes(x.role)).map((x) => ({ id: x.userId, userId: x.userId, name: x.name, role: x.role }));
    },
    // โหมดจำลอง: เก็บ PDF เป็น dataUrl ในเครื่อง (จำกัด 2 MB เพื่อไม่ให้พื้นที่ browser เต็ม)
    async uploadProjectDoc(file) {
      if (file.size > 2 * 1024 * 1024) throw new Error('โหมดจำลองแนบ PDF ได้ไม่เกิน 2 MB (บนเว็บจริงได้ถึง 10 MB)');
      const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('อ่านไฟล์ไม่ได้')); r.readAsDataURL(file); });
      return { name: String(file.name || 'เอกสาร.pdf').slice(0, 120), dataUrl, size: file.size };
    },
    async projectDocUrl(doc) { return doc.dataUrl || ''; },

    // แจ้งเตือน Teams (โหมดจำลอง: ไม่ส่งจริง — บันทึกประวัติว่า "จำลอง")
    async notifyGet() {
      const u = requireUser(); if (u.role !== 'admin') throw new Error('ตั้งค่าการแจ้งเตือนได้เฉพาะผู้ดูแลระบบ');
      const s = JSON.parse(store.get('mfn.mock.notify') || '{"enabled":false,"url":"","log":[]}');
      return { enabled: s.enabled, hasUrl: !!s.url, urlHint: s.url ? s.url.replace(/^https:\/\/([^/:]+).*$/, '$1') + ' … ' + s.url.slice(-6) : '', appUrl: location.origin + '/', log: s.log,
        tgEnabled: !!s.tgEnabled, tgHasToken: !!s.tgToken, tgTokenHint: s.tgToken ? s.tgToken.split(':')[0] + ':…' + s.tgToken.slice(-4) : '', tgChatId: s.tgChatId || null, tgChatTitle: s.tgChatTitle || null, rhDaily: s.rhDaily !== false };
    },
    async notifyTgDetect(token) {
      const s = JSON.parse(store.get('mfn.mock.notify') || '{}');
      if (!token && !s.tgToken) throw new Error('กรุณาใส่ Bot token ก่อน');
      await delay(600);
      return [{ id: '-1009876543210', title: 'แจ้งซ่อมด่วน (จำลอง)', type: 'supergroup' }];
    },
    async notifySave(d) {
      const u = requireUser(); if (u.role !== 'admin') throw new Error('ตั้งค่าการแจ้งเตือนได้เฉพาะผู้ดูแลระบบ');
      const s = JSON.parse(store.get('mfn.mock.notify') || '{"enabled":false,"url":"","log":[]}');
      if (d.teamsUrl && !/^https:\/\/[a-z0-9.-]+\.(logic\.azure\.com|powerplatform\.com|powerautomate\.com|azure-apihub\.net)(:443)?\//i.test(d.teamsUrl)) throw new Error('URL ไม่ใช่ลิงก์ Workflow ของ Microsoft Teams / Power Automate');
      if (d.tgToken && !/^[0-9]{5,15}:[A-Za-z0-9_-]{30,60}$/.test(d.tgToken)) throw new Error('Bot token ไม่ถูกต้อง — ต้องเป็นรูปแบบ ตัวเลข:ตัวอักษร (ได้จาก @BotFather)');
      if (d.tgChatId && !/^-?[0-9]{5,20}$/.test(d.tgChatId)) throw new Error('Chat ID ต้องเป็นตัวเลข (กลุ่มมักขึ้นต้นด้วย -)');
      if (d.clearUrl) s.url = ''; else if (d.teamsUrl) s.url = d.teamsUrl;
      if (d.enabled != null) s.enabled = !!d.enabled;
      if (d.clearTg) Object.assign(s, { tgToken: '', tgChatId: '', tgChatTitle: '', tgEnabled: false });
      else {
        if (d.tgToken) s.tgToken = d.tgToken;
        if ('tgChatId' in d) s.tgChatId = d.tgChatId || '';
        if ('tgChatTitle' in d) s.tgChatTitle = d.tgChatTitle || '';
        if (d.tgEnabled != null) s.tgEnabled = !!d.tgEnabled;
      }
      store.set('mfn.mock.notify', JSON.stringify(s));
      return this.notifyGet();
    },
    async notifyTest(target) {
      const s = JSON.parse(store.get('mfn.mock.notify') || '{"enabled":false,"url":"","log":[]}');
      if (target === 'telegram' ? !(s.tgToken && s.tgChatId) : !s.url) throw new Error(target === 'telegram' ? 'ยังไม่ได้ใส่ Bot token และเลือกกลุ่ม Telegram' : 'ยังไม่ได้ใส่ URL ของ Workflow');
      s.log.unshift({ id: Date.now(), at: now(), kind: 'test', channel: target === 'telegram' ? 'telegram' : 'teams', status_code: target === 'telegram' ? 200 : 202, note: 'โหมดจำลอง — ไม่ได้ส่งจริง' });
      store.set('mfn.mock.notify', JSON.stringify(s));
      return { netId: 0 };
    },
    // ---------- Backup ระบบ (โหมดจำลอง: ข้อมูลใน browser นี้ · รูปแนบเก็บเป็น dataUrl ในข้อมูลอยู่แล้ว) ----------
    async backupExport() {
      const u = requireUser(); if (u.role !== 'admin') throw new Error('Backup ได้เฉพาะผู้ดูแลระบบ');
      const db = clone(load()); const tables = {};
      Object.keys(db).forEach((k) => { tables[k] = Array.isArray(db[k]) ? db[k] : [db[k]]; });
      tables.users = (tables.users || []).map((x) => { const y = Object.assign({}, x); delete y.passwordHash; delete y.salt; return y; });
      const counts = {}; Object.keys(tables).forEach((k) => { counts[k] = tables[k].length; });
      return { meta: { exportedAt: now(), by: u.name, database: 'mock (browser)', counts }, tables, files: [], buckets: [] };
    },
    async backupSchema() { return '-- โหมดจำลอง: ไม่มีฐานข้อมูลจริง (ข้อมูลเก็บใน browser)\n'; },
    async backupFile() { throw new Error('โหมดจำลองไม่มีไฟล์ใน Storage'); },
    async backupDone(p) {
      const u = requireUser(); const s = JSON.parse(store.get('mfn.mock.backup') || '[]');
      s.unshift(Object.assign({ id: Date.now(), at: now(), by_name: u.name }, { tables: p.tables, rows_count: p.rows, files: p.files, bytes: p.bytes, note: p.note || null }));
      store.set('mfn.mock.backup', JSON.stringify(s.slice(0, 10)));
    },
    async backupStatus() {
      const u = requireUser(); if (u.role !== 'admin') throw new Error('Backup ได้เฉพาะผู้ดูแลระบบ');
      return { log: JSON.parse(store.get('mfn.mock.backup') || '[]') };
    },
    async repairNotifySet(on) {
      const u = requireUser(); if (u.role !== 'admin') throw new Error('ตั้งค่าได้เฉพาะผู้ดูแลระบบ');
      const s = JSON.parse(store.get('mfn.mock.notify') || '{"enabled":false,"url":"","log":[]}'); s.rhDaily = !!on; store.set('mfn.mock.notify', JSON.stringify(s));
    },
    async repairDailyNotify() {
      const u = requireUser(); if (u.role !== 'admin') throw new Error('ส่งสรุปได้เฉพาะผู้ดูแลระบบ');
      const s = JSON.parse(store.get('mfn.mock.notify') || '{"enabled":false,"url":"","log":[]}');
      if (!(s.tgToken && s.tgChatId && s.tgEnabled)) throw new Error('ยังไม่ได้ตั้งค่า / ยังไม่ได้เปิดการแจ้งเตือน Telegram');
      const t = RH.today(), items = rhDb().schedules.filter((x) => x.status === 'ACTIVE' && x.dueDate <= RH.addDays(t, 30)).length;
      s.log.unshift({ id: Date.now(), at: now(), kind: 'repair_daily', channel: 'telegram', status_code: 200, note: 'โหมดจำลอง — ไม่ได้ส่งจริง' });
      store.set('mfn.mock.notify', JSON.stringify(s));
      return { sent: true, items, pending: rhDb().records.filter((r) => RH.PENDING.includes(r.status)).length };
    },

    // ---------- ประวัติการซ่อมเครื่องจักร (กฎเดียวกับ repair_save / repair_action / rh_finalize) ----------
    async listRepairs(f) {
      await delay(80); f = f || {}; rhUser();
      const lead = RH.roles.lead.includes(requireUser().role), db = rhDb();
      return clone(db.records.filter((r) => (!f.assetId || r.assetId === f.assetId) && (!f.requestId || r.requestId === f.requestId))
        .map((r) => Object.assign({}, r, { cost: lead ? db.costs[r.id] || null : null }))
        .sort((a, b) => b.workDate.localeCompare(a.workDate) || b.createdAt.localeCompare(a.createdAt)));
    },
    async getRepair(id) {
      await delay(50); rhUser();
      const db = rhDb(), r = db.records.find((x) => x.id === id);
      if (!r) throw new Error('ไม่พบรายการ หรือคุณไม่มีสิทธิ์เข้าถึง');
      return clone(Object.assign({}, r, { cost: RH.roles.lead.includes(requireUser().role) ? db.costs[r.id] || null : null }));
    },
    async repairPending() {
      rhUser();
      return rhDb().records.filter((r) => RH.PENDING.concat('RETURNED').includes(r.status)).map((r) => ({ id: r.id, status: r.status, createdById: r.createdById }));
    },
    async saveRepair(d) {
      await delay(200);
      const u = rhUser(), db = rhDb(), s0 = stockDb(), t = RH.today();
      if (!d.assetId || !assets.some((a) => a.id === d.assetId)) throw new Error('กรุณาเลือกเครื่องจักร');
      if (!d.workDate) throw new Error('กรุณาระบุวันที่ซ่อม / เปลี่ยน');
      if (d.workDate > t) throw new Error('วันที่ซ่อมต้องไม่เกินวันนี้');
      if (String(d.title || '').trim().length < 3) throw new Error('กรุณาระบุหัวข้องาน (อย่างน้อย 3 ตัวอักษร)');
      const hasPhoto = (p) => p && (p.path || p.dataUrl);
      if (!hasPhoto(d.photoBefore) || !hasPhoto(d.photoAfter)) throw new Error('ต้องแนบรูปก่อนเปลี่ยน/ซ่อม 1 รูป และหลังเปลี่ยน/ซ่อม 1 รูป');
      const parts = d.parts || [];
      if (!parts.length) throw new Error('กรุณาเพิ่มอะไหล่ที่เปลี่ยน / ซ่อม อย่างน้อย 1 รายการ');
      if (parts.length > RH.MAX_PARTS) throw new Error(`ใส่อะไหล่ได้ไม่เกิน ${RH.MAX_PARTS} รายการต่อครั้ง`);
      const need = new Map();
      const lines = parts.map((x, i) => {
        const qty = Number(x.qty), next = x.nextMonths ? Number(x.nextMonths) : null;
        if (!(qty > 0) || qty > 9999) throw new Error(`จำนวนของอะไหล่รายการที่ ${i + 1} ต้องมากกว่า 0`);
        if (next != null && (next < 1 || next > 240)) throw new Error(`รอบเปลี่ยนครั้งถัดไป (รายการที่ ${i + 1}) ต้องอยู่ระหว่าง 1–240 เดือน`);
        const base = { id: 'rp' + (db.seq++), line: i + 1, action: x.action === 'REPAIR' ? 'REPAIR' : 'REPLACE', qty, nextMonths: next, note: String(x.note || '').trim(), stockMoveId: null };
        if (x.stockItemId) {
          const it = s0.items.find((k) => k.id === x.stockItemId);
          if (!it || !it.active) throw new Error(`ไม่พบอะไหล่รายการที่ ${i + 1} ในสต็อก`);
          if (x.fromStock && !it.counted) throw new Error(`"${it.name}" ยังไม่ได้ตรวจนับในสต็อก — ยกเลิกติ๊ก "เบิกจากคลัง" หรือให้ธุรการตรวจนับก่อน`);
          if (x.fromStock) need.set(it.id, (need.get(it.id) || 0) + qty);
          return Object.assign(base, { stockItemId: it.id, partName: it.name, partModel: [it.code, it.model].filter(Boolean).join(' · '), unit: it.unit, fromStock: !!x.fromStock });
        }
        const name = String(x.partName || '').trim();
        if (name.length < 2) throw new Error(`กรุณาระบุชื่ออะไหล่รายการที่ ${i + 1}`);
        return Object.assign(base, { stockItemId: null, partName: name, partModel: String(x.partModel || '').trim(), unit: String(x.unit || '').trim() || 'ชิ้น', fromStock: false });
      });
      need.forEach((q, id) => { const it = s0.items.find((k) => k.id === id); if (it.qty < q) throw new Error(`สต็อก "${it.name}" คงเหลือ ${it.qty} ${it.unit} ไม่พอ (ต้องใช้ ${q}) — แก้จำนวน หรือยกเลิกติ๊ก "เบิกจากคลัง"`); });
      const start = RH.startStatus(u.role);
      const fields = { assetId: d.assetId, workDate: d.workDate, title: String(d.title).trim().slice(0, 150), detail: String(d.detail || '').trim(), requestId: d.requestId || null,
        pmJobId: d.pmJobId || null, photoBefore: d.photoBefore, photoAfter: d.photoAfter, parts: lines, status: start === 'APPROVED' ? 'MGR_APPROVED' : start, returnNote: '', updatedAt: now() };
      let r;
      if (d.id) {
        r = db.records.find((x) => x.id === d.id);
        if (!r) throw new Error('ไม่พบรายการ');
        if (r.createdById !== u.userId) throw new Error('แก้ไขได้เฉพาะผู้บันทึก');
        if (r.status !== 'RETURNED') throw new Error('แก้ไขได้เฉพาะรายการที่ถูกส่งกลับให้แก้');
        Object.assign(r, fields); r.log.push(rhLog(u, 'แก้ไขแล้วส่งอนุมัติใหม่'));
      } else {
        const ym = t.slice(2, 4) + t.slice(5, 7), pre = `RH-${ym}-`;
        const n = db.records.filter((x) => x.number.startsWith(pre)).reduce((m, x) => Math.max(m, Number(x.number.slice(8))), 0) + 1;
        r = Object.assign({ id: 'rh' + (db.seq++) + '-' + Date.now().toString(36), number: pre + String(n).padStart(4, '0'), createdById: u.userId, createdByName: u.name,
          createdByRole: u.role, approvedAt: null, createdAt: now(), log: [rhLog(u, 'บันทึกประวัติการซ่อม')] }, fields);
        db.records.push(r);
      }
      if (start === 'APPROVED') { r.status = 'APPROVED'; r.log.push(rhLog(u, 'อนุมัติขั้นสุดท้าย (ผู้จัดการฝ่ายบันทึกเอง)')); rhFinalize(db, s0, r, u); }
      save();
      return r.id;
    },
    async repairAction(id, action, note) {
      await delay(150);
      const u = rhUser(), db = rhDb(), r = db.records.find((x) => x.id === id);
      note = String(note || '').trim();
      if (!r) throw new Error('ไม่พบรายการ');
      if (action === 'cancel') {
        if (r.createdById !== u.userId) throw new Error('ยกเลิกได้เฉพาะผู้บันทึก');
        if (!RH.PENDING.concat('RETURNED').includes(r.status)) throw new Error('รายการนี้ยกเลิกไม่ได้แล้ว');
        r.status = 'CANCELLED'; r.log.push(rhLog(u, 'ยกเลิก', note)); save(); return r.status;
      }
      const need = RH.stepRole[r.status];
      if (!need) throw new Error('รายการนี้ไม่ได้อยู่ระหว่างรออนุมัติ');
      if (need !== u.role) throw new Error(`ขั้นนี้ต้องให้${RH.stepName[need]}เป็นผู้อนุมัติ`);
      if (r.createdById === u.userId) throw new Error('อนุมัติรายการที่ตัวเองบันทึกไม่ได้');
      if (action === 'approve') {
        const label = { SUBMITTED: 'อนุมัติขั้นที่ 1 (หัวหน้างาน)', SUP_APPROVED: 'อนุมัติขั้นที่ 2 (ผู้จัดการแผนก)', MGR_APPROVED: 'อนุมัติขั้นสุดท้าย (ผู้จัดการฝ่าย)' }[r.status];
        const next = RH.nextStatus[r.status];
        if (next === 'APPROVED') rhFinalize(db, stockDb(), r, u);      // ตรวจสต็อกก่อน — ไม่พอ = ไม่เปลี่ยนสถานะ
        r.status = next; r.log.push(rhLog(u, label, note)); save(); return next;
      }
      if (note.length < 3) throw new Error('กรุณาระบุเหตุผล');
      if (action === 'return') { r.status = 'RETURNED'; r.returnNote = note; r.log.push(rhLog(u, 'ส่งกลับให้แก้ไข', note)); save(); return r.status; }
      if (action === 'reject') { r.status = 'REJECTED'; r.returnNote = note; r.log.push(rhLog(u, 'ไม่อนุมัติ (ปิดรายการ)', note)); save(); return r.status; }
      throw new Error('คำสั่งไม่ถูกต้อง');
    },
    async saveRepairCost(id, c) {
      await delay(120);
      const u = rhUser(); if (!RH.roles.lead.includes(u.role)) throw new Error('บันทึกค่าใช้จ่ายได้เฉพาะหัวหน้างานขึ้นไป');
      const db = rhDb(); if (!db.records.some((r) => r.id === id)) throw new Error('ไม่พบรายการ');
      const v = (k) => Math.max(0, Number(c[k]) || 0);
      if (['partsCost', 'laborCost', 'outsideCost'].some((k) => Number(c[k]) < 0)) throw new Error('จำนวนเงินไม่ถูกต้อง');
      db.costs[id] = { partsCost: v('partsCost'), laborCost: v('laborCost'), outsideCost: v('outsideCost'), vendor: String(c.vendor || '').trim(), note: String(c.note || '').trim(), updatedBy: u.name, updatedAt: now() };
      save();
    },
    async listPartSchedules(f) {
      await delay(60); f = f || {}; rhUser();
      return clone(rhDb().schedules.filter((s) => (!f.assetId || s.assetId === f.assetId) && (!f.active || s.status === 'ACTIVE')).sort((a, b) => a.dueDate.localeCompare(b.dueDate)));
    },
    async partScheduleAction(id, action, date, note) {
      await delay(120);
      const u = rhUser(); if (!RH.roles.lead.includes(u.role)) throw new Error('เลื่อน/ยกเลิกกำหนดเปลี่ยนได้เฉพาะหัวหน้างานขึ้นไป');
      const s = rhDb().schedules.find((x) => x.id === id);
      if (!s || s.status !== 'ACTIVE') throw new Error('ไม่พบกำหนดการที่ยังเปิดอยู่');
      note = String(note || '').trim(); if (note.length < 3) throw new Error('กรุณาระบุเหตุผล');
      const stamp = `${RH.today()} ${u.name}: `;
      if (action === 'reschedule') {
        if (!date || date < RH.today()) throw new Error('วันที่ใหม่ต้องไม่ย้อนหลัง');
        s.dueDate = date; s.note = [s.note, stamp + 'เลื่อนเป็น ' + date + ' — ' + note].filter(Boolean).join('\n');
      } else if (action === 'cancel') { s.status = 'CANCELLED'; s.note = [s.note, stamp + 'ยกเลิก — ' + note].filter(Boolean).join('\n'); } else throw new Error('คำสั่งไม่ถูกต้อง');
      s.updatedAt = now(); save();
    },
    // ---------- การจัดการพลังงาน (โหมดจำลอง: ข้อมูลตัวอย่างสมมติ) ----------
    async energyLoad() {
      requireUser(); await delay(80);
      return clone(enDb());
    },
    async energySaveMonths(rows) {
      enEdit(); const db = enDb(), u = requireUser();
      rows.forEach((r) => {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.ym)) throw new Error('เดือนไม่ถูกต้อง');
        // รวมกับค่าเดิม: บันทึกจากตารางกรอกเองไม่ลบรายละเอียดบิลที่นำเข้าไว้
        const i = db.monthly.findIndex((x) => x.ym === r.ym), v = Object.assign({}, i >= 0 ? db.monthly[i] : {}, r, { updatedBy: u.name, updatedAt: now() });
        if (i >= 0) db.monthly[i] = v; else db.monthly.push(v);
      });
      db.monthly.sort((a, b) => a.ym.localeCompare(b.ym)); enSave(db);
    },
    async energyDeleteMonth(ym) { enEdit(); const db = enDb(); db.monthly = db.monthly.filter((x) => x.ym !== ym); enSave(db); },
    async energySaveTarget(t) {
      enEdit(); const db = enDb();
      db.targets = db.targets.filter((x) => x.year !== t.year).concat([Object.assign({}, t, { updatedBy: requireUser().name })]).sort((a, b) => a.year - b.year);
      enSave(db);
    },
    async energyDeleteTarget(year) { enEdit(); const db = enDb(); db.targets = db.targets.filter((x) => x.year !== year); enSave(db); },
    async energySaveSettings(s) {
      const u = requireUser(); if (u.role !== 'admin') throw new Error('บันทึกไม่สำเร็จ — เฉพาะ Admin เท่านั้นที่แก้ค่าแปลงหน่วยได้');
      const db = enDb(); db.settings = { mjPerKwh: +s.mjPerKwh, mjPerKgLpg: +s.mjPerKgLpg, updatedBy: u.name, updatedAt: now() }; enSave(db);
    },
    async energySaveActivity(a) {
      enEdit(); const db = enDb(), u = requireUser();
      if (String(a.title || '').trim().length < 3) throw new Error('กรุณาระบุชื่อกิจกรรม');
      if (a.planStart && a.planEnd && a.planEnd < a.planStart) throw new Error('วันสิ้นสุดตามแผนต้องไม่ก่อนวันเริ่ม');
      if (a.actStart && a.actEnd && a.actEnd < a.actStart) throw new Error('วันเสร็จจริงต้องไม่ก่อนวันเริ่มจริง');
      let r;
      if (a.id) {
        const i = db.activities.findIndex((x) => x.id === a.id); if (i < 0) throw new Error('ไม่พบกิจกรรม');
        r = db.activities[i] = Object.assign({}, db.activities[i], clone(a), { updatedAt: now() });
      } else {
        const pre = 'EN-' + a.year + '-', n = db.activities.filter((x) => (x.code || '').startsWith(pre)).length + 1;
        r = Object.assign(clone(a), { id: 'en' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), code: pre + String(n).padStart(3, '0'),
          createdByName: u.name, createdAt: now(), updatedAt: now() });
        db.activities.push(r);
      }
      enSave(db); return clone(r);
    },
    async energyDeleteActivity(id) { enEdit(); const db = enDb(); db.activities = db.activities.filter((x) => x.id !== id); enSave(db); },
    async getCapacityPublic() {
      requireUser();
      try { return JSON.parse(store.get('mfn.mock.capacity') || 'null'); } catch (e) { return null; }
    },
    async saveCapacityPublic(d) {
      requireUser();
      if (!MFN.ui.can('production')) throw new Error('ไม่มีสิทธิ์อัปเดตตาราง Capacity Standard');
      store.set('mfn.mock.capacity', JSON.stringify({ data: d, updatedAt: now() }));
    },
    async getProdPublic() {
      requireUser();
      try { return JSON.parse(store.get('mfn.mock.prodpublic') || 'null'); } catch (e) { return null; }
    },
    async saveProdPublic(d) {
      requireUser();
      if (!MFN.ui.can('production')) throw new Error('ไม่มีสิทธิ์อัปเดตสรุปการผลิต');
      store.set('mfn.mock.prodpublic', JSON.stringify({ data: d, updatedAt: now() }));
    },
    async listSimStandards() { requireUser(); return clone(MFN.SIM_STANDARD || []); },
    async listSimScenarios(lineKey) {
      requireUser();
      let all = []; try { all = JSON.parse(store.get('mfn.mock.sim') || '[]'); } catch (e) { all = []; }
      return all.filter((s) => s.lineKey === lineKey).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async saveSimScenario({ id, lineKey, name, data }) {
      const u = requireUser();
      if (!String(name || '').trim()) throw new Error('กรุณาตั้งชื่อ Scenario');
      let all = []; try { all = JSON.parse(store.get('mfn.mock.sim') || '[]'); } catch (e) { all = []; }
      let s = id && all.find((x) => x.id === id);
      if (s) Object.assign(s, { name: name.trim(), data, updatedAt: now() });
      else { s = { id: 'sim-' + Date.now().toString(36), lineKey, name: name.trim(), data, by: u.name, updatedAt: now() }; all.push(s); }
      store.set('mfn.mock.sim', JSON.stringify(all));
      return clone(s);
    },
    async deleteSimScenario(id) {
      requireUser();
      let all = []; try { all = JSON.parse(store.get('mfn.mock.sim') || '[]'); } catch (e) { all = []; }
      store.set('mfn.mock.sim', JSON.stringify(all.filter((x) => x.id !== id)));
    },
    async getProductionData() {
      requireUser();
      try { return JSON.parse(store.get('mfn.mock.production')); } catch (e) { return null; }
    },
    async saveProductionData(data) {
      const u = requireUser();
      if (!['admin', 'manager', 'supervisor'].includes(u.role)) throw new Error('ไม่มีสิทธิ์ทำรายการนี้');
      const rec = { data, uploadedAt: now(), uploadedBy: u.name };
      store.set('mfn.mock.production', JSON.stringify(rec));
      return { uploadedAt: rec.uploadedAt, uploadedBy: rec.uploadedBy };
    },
    async stockIssue(itemId, qty, ref) {
      await delay(150);
      const u = stockUser('view'); ref = ref || {}; qty = Number(qty);
      if (!(qty > 0)) throw new Error('จำนวนที่เบิกต้องมากกว่า 0');
      if (!String(ref.label || '').trim()) throw new Error('กรุณาระบุว่าเบิกไปใช้กับงานอะไร');
      const s0 = stockDb(); const it = s0.items.find((i) => i.id === itemId);
      if (!it || !it.active) throw new Error('ไม่พบอะไหล่รายการนี้');
      if (!it.counted) throw new Error('อะไหล่รายการนี้ยังไม่ได้ตรวจนับ — ให้ธุรการ/หัวหน้างานตรวจนับจำนวนก่อน');
      if (it.qty < qty) throw new Error(`จำนวนคงเหลือไม่พอ (คงเหลือ ${it.qty} ${it.unit})`);
      it.qty = Math.round((it.qty - qty) * 100) / 100; it.updatedAt = now();
      const self = SK.can('ack', u.role);
      const m = stockMove(s0, it, { kind: 'ISSUE', qtyChange: -qty, qtyAfter: it.qty, refType: ref.type || 'OTHER', refId: ref.id || '', refLabel: String(ref.label).trim(),
        note: String(ref.note || '').trim(), byName: u.name, byRole: u.role, ackStatus: self ? 'ACK' : 'PENDING', ackBy: self ? u.name : '', ackAt: self ? now() : null });
      save();
      return clone(withItem(s0, m));
    },
    async stockAck(ids) {
      await delay(120);
      const u = stockUser('ack'); let n = 0;
      stockDb().moves.forEach((m) => { if (ids.includes(m.id) && m.ackStatus === 'PENDING') { Object.assign(m, { ackStatus: 'ACK', ackBy: u.name, ackAt: now() }); n++; } });
      save();
      return n;
    },
    async stockReceive(itemId, qty, note, ref) {
      await delay(150);
      const u = stockUser('manage'); qty = Number(qty);
      if (!(qty > 0)) throw new Error('จำนวนที่รับเข้าต้องมากกว่า 0');
      const s0 = stockDb(); const it = s0.items.find((i) => i.id === itemId);
      if (!it) throw new Error('ไม่พบอะไหล่รายการนี้');
      Object.assign(it, { qty: Math.round((it.qty + qty) * 100) / 100, counted: true, orderStatus: 'NONE', orderRef: '', orderQty: 0, orderedAt: null, orderedBy: '', updatedAt: now() });
      const m = stockMove(s0, it, { kind: 'RECEIVE', qtyChange: qty, qtyAfter: it.qty, refType: ref ? 'PO' : '', refLabel: ref || '', note: note || '', byName: u.name, byRole: u.role });
      save();
      return clone(withItem(s0, m));
    },
    async stockCount(rows, note) {
      await delay(200);
      const u = stockUser('manage'); const s0 = stockDb(); let n = 0;
      (rows || []).forEach((r) => {
        const v = Number(r.qty);
        if (!(v >= 0)) throw new Error('จำนวนต้องไม่ติดลบ');
        const it = s0.items.find((i) => i.id === r.id); if (!it) return;
        if (it.counted && it.qty === v) return;
        stockMove(s0, it, { kind: 'COUNT', qtyChange: v - it.qty, qtyAfter: v, note: note || (it.counted ? 'ปรับยอด' : 'ตรวจนับครั้งแรก'), byName: u.name, byRole: u.role });
        Object.assign(it, { qty: v, counted: true, updatedAt: now() }); n++;
      });
      save();
      return n;
    },
    async stockSetOrder(ids, status, ref, qtyMap) {
      await delay(150);
      const u = stockUser('manage'); let n = 0;
      stockDb().items.forEach((it) => {
        if (!ids.includes(it.id)) return;
        Object.assign(it, status === 'ORDERED'
          ? { orderStatus: 'ORDERED', orderRef: ref || '', orderQty: Number((qtyMap || {})[it.id]) || 0, orderedAt: now(), orderedBy: u.name }
          : { orderStatus: 'NONE', orderRef: '', orderQty: 0, orderedAt: null, orderedBy: '' });
        it.updatedAt = now(); n++;
      });
      save();
      return n;
    },
    async stockSaveItem(p) {
      await delay(150);
      const u = stockUser('manage'); const s0 = stockDb();
      if (!String(p.name || '').trim()) throw new Error('กรุณาระบุชื่ออะไหล่');
      let it = p.id && s0.items.find((i) => i.id === p.id);
      const f = { name: p.name.trim(), model: (p.model || '').trim(), brand: (p.brand || '').trim(), unit: (p.unit || '').trim() || 'ชิ้น',
        minQty: p.minQty == null ? 1 : Number(p.minQty), reorderQty: Number(p.reorderQty) || 0, location: (p.location || '').trim(),
        d365Item: (p.d365Item || '').trim(), note: (p.note || '').trim(), updatedAt: now() };
      if (p.imagePath !== undefined) f.imagePath = p.imagePath || '';
      if (p.active !== undefined) f.active = !!p.active;
      if (it) Object.assign(it, f);
      else {
        if (!SK.categories[p.category]) throw new Error('กรุณาเลือกประเภทอะไหล่');
        const seq = Math.max(0, ...s0.items.filter((i) => i.category === p.category).map((i) => i.seq || 0)) + 1;
        const code = `${p.category}-${String(seq).padStart(4, '0')}`;
        it = Object.assign({ id: code, code, category: p.category, seq, qty: Number(p.qty) || 0, counted: p.qty != null && p.qty !== '', active: true,
          orderStatus: 'NONE', orderRef: '', orderQty: 0, orderedAt: null, orderedBy: '', imagePath: '' }, f);
        s0.items.push(it);
        if (it.counted) stockMove(s0, it, { kind: 'COUNT', qtyChange: it.qty, qtyAfter: it.qty, note: 'เพิ่มรายการใหม่', byName: u.name, byRole: u.role });
      }
      save();
      return clone(it);
    },
    async stockSetMin(rows) {
      await delay(120);
      stockUser('manage'); const s0 = stockDb(); let n = 0;
      (rows || []).forEach((r) => {
        const it = s0.items.find((i) => i.id === r.id); if (!it) return;
        if (Number(r.min) < 0) throw new Error('Min ต้องไม่ติดลบ');
        it.minQty = Number(r.min); if (r.reorder !== undefined) it.reorderQty = Number(r.reorder) || 0; it.updatedAt = now(); n++;
      });
      save();
      return n;
    },

    // ---------- โอที (กฎเดียวกับ ot_create / ot_action ในฐานข้อมูล) ----------
    async listOt(range) {
      await delay(80);
      const u = requireUser();
      if (!OT.roles.view.includes(u.role)) throw new Error('ไม่มีสิทธิ์เข้าถึงระบบโอที');
      return clone(otDb().list.filter((o) => (OT.roles.lead.includes(u.role) || o.employeeUserId === u.userId)
        && (!range || ((!range.from || o.otDate >= range.from) && (!range.to || o.otDate <= range.to)))))
        .sort((a, b) => b.otDate.localeCompare(a.otDate) || b.startTime.localeCompare(a.startTime));
    },
    async getOt(id) {
      await delay(60);
      const u = requireUser();
      const o = otDb().list.find((x) => x.id === id);
      if (!o || !(OT.roles.lead.includes(u.role) || o.employeeUserId === u.userId)) throw new Error('ไม่พบรายการโอที');
      return clone(o);
    },
    async otConfirmDay(date, note) {
      await delay(200);
      const u = requireUser();
      if (!OT.canConfirmDay(u)) throw new Error('Approve รวดเดียวทั้งวัน ทำได้เฉพาะผู้ใช้ admin เท่านั้น');
      if (!date) throw new Error('กรุณาเลือกวันที่');
      const done = otDb().list.filter((o) => o.otDate === date && o.status === 'APPROVED' && OT.started(o) && o.employeeUserId !== u.userId);
      done.forEach((o) => {
        Object.assign(o, { status: 'WORKED', actualStart: o.startTime, actualEnd: o.endTime, actualBreak: o.breakMin, actualHours: o.planHours, confirmedBy: u.name, confirmedAt: now(), updatedAt: now() });
        o.log.push({ at: now(), by: u.name, action: 'ยืนยัน: มาทำจริง ' + o.planHours + ' ชม. (Approve รวดเดียวทั้งวัน)', note: String(note || '').trim() });
      });
      save();
      return clone(done);
    },
    async otUpdate(id, d) {
      await delay(200);
      const u = requireUser();
      const o = otDb().list.find((x) => x.id === id);
      if (!o) throw new Error('ไม่พบรายการโอที');
      if (o.employeeUserId !== u.userId) throw new Error('แก้ไขได้เฉพาะโอทีของตัวเอง');
      const who = OT.cancellerOf(o);
      if (!OT.untouched(o)) throw new Error(`${who}อนุมัติแล้ว (หรือรายการปิดแล้ว) — แก้ไขไม่ได้ กรุณาแจ้ง${who}ให้กดยกเลิก แล้วลงโอทีใหม่`);
      if (!OT.beforeCutoff(o)) throw new Error('เลยเวลาแก้ไขแล้ว — แก้ไขได้ก่อน 15:00 น. ของวันทำโอที (หรือก่อนเวลาเริ่ม)');
      const h = otCheck(d, u, o.id);
      const was = `${o.otDate} ${OT.timeRange(o.startTime, o.endTime)}`;
      Object.assign(o, { otDate: d.otDate, startTime: d.startTime, endTime: d.endTime, breakMin: Number(d.breakMin) || 0, planHours: h,
        dayType: d.dayType || o.dayType, category: d.category, categoryOther: String(d.categoryOther || '').trim(), detail: String(d.detail).trim(), updatedAt: now() });
      o.log.push({ at: now(), by: u.name, action: 'แก้ไขโอที', note: `${was} → ${o.otDate} ${OT.timeRange(o.startTime, o.endTime)}` });
      save();
      return clone(o);
    },
    async otCreate(d) {
      await delay(200);
      const u = requireUser();
      if (!OT.roles.employee.includes(u.role)) throw new Error('ลงโอทีได้เฉพาะพนักงานฝ่ายซ่อมบำรุง (ยกเว้นผู้จัดการฝ่าย)');
      const h = otCheck(d, u, null);
      const brk = Number(d.breakMin) || 0;
      const db = otDb();
      const st0 = OT.startStatus(u.role);
      const r = otNew(db, {
        employeeUserId: u.userId, employeeName: u.name, employeeRole: u.role, otDate: d.otDate, startTime: d.startTime, endTime: d.endTime,
        breakMin: brk, planHours: h, dayType: d.dayType || 'WORKDAY', category: d.category, categoryOther: String(d.categoryOther || '').trim(),
        detail: String(d.detail).trim(), status: st0
      }, u.name, st0 === 'SUP_APPROVED' ? 'หัวหน้างานลงเอง — ข้ามขั้นที่ 1' : st0 === 'MGR_APPROVED' ? 'ผู้จัดการแผนกลงเอง — ข้ามขั้นที่ 1–2' : '');
      save();
      return clone(r);
    },
    async otAction(id, action, data) {
      await delay(200);
      const u = requireUser(); data = data || {};
      const o = otDb().list.find((x) => x.id === id);
      if (!o) throw new Error('ไม่พบรายการโอที');
      const note = String(data.note || '').trim();
      const own = o.employeeUserId === u.userId;
      let label;
      if (action === 'approve' || action === 'reject') {
        const need = OT.stepRole[o.status];
        if (!need) throw new Error('รายการนี้ไม่ได้รออนุมัติ');
        if (u.role !== need) throw new Error('ขั้นนี้ต้องอนุมัติโดย' + OT.stepName[need]);
        if (own) throw new Error('อนุมัติโอทีของตัวเองไม่ได้');
        if (action === 'reject') {
          if (!note) throw new Error('กรุณาระบุเหตุผลที่ไม่อนุมัติ');
          o.status = 'REJECTED'; label = 'ไม่อนุมัติ';
        } else {
          label = { SUBMITTED: 'อนุมัติขั้นที่ 1 (หัวหน้างาน)', SUP_APPROVED: 'อนุมัติขั้นที่ 2 (ผู้จัดการแผนก)', MGR_APPROVED: 'อนุมัติขั้นที่ 3 (ผู้จัดการฝ่าย)' }[o.status];
          o.status = { SUBMITTED: 'SUP_APPROVED', SUP_APPROVED: 'MGR_APPROVED', MGR_APPROVED: 'APPROVED' }[o.status];
        }
      } else if (action === 'cancel') {
        if (!OT.PENDING.concat('APPROVED').includes(o.status)) throw new Error('รายการนี้ยกเลิกไม่ได้แล้ว');
        if (!OT.beforeCutoff(o)) throw new Error('เลยเวลายกเลิกแล้ว — ยกเลิกได้ก่อน 15:00 น. ของวันทำโอที (หรือก่อนเวลาเริ่ม ถ้าเริ่มก่อน 15:00)');
        const who = OT.cancellerOf(o);
        if (own) {
          if (!OT.untouched(o)) throw new Error(`${who}อนุมัติแล้ว — แก้ไขหรือยกเลิกเองไม่ได้ กรุณาแจ้ง${who}ให้กดยกเลิกให้`);
          label = 'ยกเลิกโอที';
        } else {
          if (OT.rank(u.role) <= OT.rank(o.employeeRole)) throw new Error(`ยกเลิกโอทีของผู้อื่นได้เฉพาะ${who}ขึ้นไป`);
          if (!note) throw new Error('กรุณาระบุเหตุผลที่ยกเลิก');
          label = 'ยกเลิกโอที (แทนพนักงาน)';
        }
        o.status = 'CANCELLED';
      } else if (action === 'confirm' || action === 'noshow') {
        if (!OT.roles.lead.includes(u.role)) throw new Error('ยืนยันการมาทำโอทีได้เฉพาะหัวหน้างาน ผู้จัดการแผนก หรือผู้จัดการฝ่าย');
        if (own) throw new Error('ยืนยันโอทีของตัวเองไม่ได้');
        if (o.status !== 'APPROVED') throw new Error('ยืนยันได้เฉพาะโอทีที่อนุมัติครบ 3 ขั้นแล้ว');
        if (!OT.started(o)) throw new Error('ยังไม่ถึงเวลาเริ่มโอที');
        if (action === 'noshow') {
          if (!note) throw new Error('กรุณาระบุเหตุผล/หมายเหตุที่ไม่มาทำ');
          Object.assign(o, { status: 'NO_SHOW', noShowReason: note, confirmedBy: u.name, confirmedAt: now() }); label = 'บันทึก: ลงแต่ไม่มาทำ';
        } else {
          const s = data.actualStart || o.startTime, e = data.actualEnd || o.endTime;
          const b = data.actualBreak == null || data.actualBreak === '' ? o.breakMin : Number(data.actualBreak);
          if (b < 0 || b > 240) throw new Error('เวลาพักต้องอยู่ระหว่าง 0–240 นาที');
          const h = OT.hours(s, e, b);
          if (h <= 0 || h > 16) throw new Error('ชั่วโมงที่ทำจริงต้องมากกว่า 0 และไม่เกิน 16 ชั่วโมง');
          Object.assign(o, { status: 'WORKED', actualStart: s, actualEnd: e, actualBreak: b, actualHours: h, confirmedBy: u.name, confirmedAt: now() });
          label = 'ยืนยัน: มาทำจริง ' + h + ' ชม.';
        }
      } else throw new Error('คำสั่งไม่ถูกต้อง');
      o.updatedAt = now();
      o.log.push({ at: now(), by: u.name, action: label, note });
      save();
      return clone(o);
    },

    // ---------- ลางาน ----------
    async listLeave(range) {
      await delay(80);
      const u = requireUser();
      if (!LV.roles.view.includes(u.role)) throw new Error('ไม่มีสิทธิ์เข้าถึงระบบลางาน');
      return clone(leaveDb().list.filter((l) => (LV.roles.lead.includes(u.role) || l.employeeUserId === u.userId)
        && (!range || ((!range.from || l.endDate >= range.from) && (!range.to || l.startDate <= range.to)))))
        .sort((a, b) => b.startDate.localeCompare(a.startDate));
    },
    async getLeave(id) {
      await delay(60);
      const u = requireUser();
      const l = leaveDb().list.find((x) => x.id === id);
      if (!l || !(LV.roles.lead.includes(u.role) || l.employeeUserId === u.userId)) throw new Error('ไม่พบใบลา');
      return clone(l);
    },
    async leaveCreate(d) {
      await delay(200);
      const u = requireUser();
      if (!LV.roles.employee.includes(u.role)) throw new Error('ยื่นลาได้เฉพาะพนักงานฝ่ายซ่อมบำรุง (ยกเว้นผู้จัดการฝ่าย)');
      const T = LV.types[d.leaveType];
      if (!T) throw new Error('กรุณาเลือกประเภทการลา');
      const s = d.startDate, e = d.endDate || d.startDate, part = d.part || 'FULL', t = LV.today();
      if (!s) throw new Error('กรุณาเลือกวันที่ลา');
      if (e < s) throw new Error('วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา');
      if (part !== 'FULL' && e !== s) throw new Error('ลาครึ่งวันได้เฉพาะการลา 1 วัน');
      if (LV.dates(s, e).length > LV.MAX_SPAN) throw new Error('ลาได้ครั้งละไม่เกิน 120 วัน');
      if (s > LV.addDays(t, LV.MAX_AHEAD)) throw new Error('ยื่นลาล่วงหน้าได้ไม่เกิน 180 วัน');
      if (s < LV.earliest(d.leaveType)) throw new Error(T.ahead < 0 ? 'ลาป่วยยื่นย้อนหลังได้ไม่เกิน 3 วัน' : `${LV.QUOTA_TYPES.includes(d.leaveType) ? T.th : 'การลาประเภทนี้'}ต้องยื่นล่วงหน้าอย่างน้อย ${T.ahead} วัน`);
      if (d.leaveType === 'OTHER' && !String(d.typeOther || '').trim()) throw new Error('กรุณาระบุประเภทการลา "อื่นๆ"');
      if (String(d.reason || '').trim().length < 3) throw new Error('กรุณาระบุเหตุผลการลา');
      const att = d.attachments || [];
      if (att.length > LV.MAX_FILES) throw new Error('แนบเอกสารได้ไม่เกิน 3 รูป');
      const n = workdays(u.userId, u.role, s, e).length * (part === 'FULL' ? 1 : 0.5);
      if (n <= 0) throw new Error('ช่วงที่เลือกเป็นวันหยุดทั้งหมด (วันหยุดตามตารางกะ / วันหยุดบริษัท)');
      if (LV.needsCert(d.leaveType, n) && !att.length) throw new Error('ลาป่วยตั้งแต่ 3 วันขึ้นไป ต้องแนบใบรับรองแพทย์');
      const db = leaveDb();
      if (db.list.some((l) => l.employeeUserId === u.userId && LV.ACTIVE.includes(l.status) && LV.overlaps(l, s, e) && (l.part === 'FULL' || part === 'FULL' || l.part === part))) {
        throw new Error('ช่วงวันที่นี้ซ้อนกับใบลาที่ยื่นไว้แล้ว');
      }
      if (LV.QUOTA_TYPES.includes(d.leaveType)) {
        const y = Number(s.slice(0, 4)), q = leaveQuota(u.userId, y, d.leaveType), used = leaveUsed(u.userId, y, d.leaveType);
        if (used + n > q) throw new Error(`${T.th}คงเหลือ ${LV.fmtD(q - used)} วัน (ปี ${y + 543} ใช้ไป/รออนุมัติ ${LV.fmtD(used)} จาก ${LV.fmtD(q)} วัน) — ลา ${LV.fmtD(n)} วันไม่ได้`);
      }
      const st0 = u.role === 'supervisor' ? 'SUP_APPROVED' : u.role === 'manager' ? 'MGR_APPROVED' : 'SUBMITTED';
      const l = leaveNew(db, { employeeUserId: u.userId, employeeName: u.name, employeeRole: u.role, leaveType: d.leaveType,
        typeOther: String(d.typeOther || '').trim(), startDate: s, endDate: e, part, days: n, reason: String(d.reason).trim(), attachments: att, status: st0 },
      u.name, st0 === 'SUP_APPROVED' ? 'หัวหน้างานยื่นเอง — ข้ามขั้นที่ 1' : st0 === 'MGR_APPROVED' ? 'ผู้จัดการแผนกยื่นเอง — ข้ามขั้นที่ 1–2' : '');
      save();
      return clone(l);
    },
    async leaveAction(id, action, data) {
      await delay(200);
      const u = requireUser(); data = data || {};
      const l = leaveDb().list.find((x) => x.id === id);
      if (!l) throw new Error('ไม่พบใบลา');
      const note = String(data.note || '').trim();
      const own = l.employeeUserId === u.userId;
      let label;
      if (action === 'approve' || action === 'reject') {
        const need = LV.stepRole[l.status];
        if (!need) throw new Error('ใบลานี้ไม่ได้รออนุมัติ');
        if (u.role !== need) throw new Error('ขั้นนี้ต้องอนุมัติโดย' + LV.stepName[need]);
        if (own) throw new Error('อนุมัติใบลาของตัวเองไม่ได้');
        if (action === 'reject') {
          if (!note) throw new Error('กรุณาระบุเหตุผลที่ไม่อนุมัติ');
          l.status = 'REJECTED'; label = 'ไม่อนุมัติ';
        } else {
          label = { SUBMITTED: 'อนุมัติขั้นที่ 1 (หัวหน้างาน)', SUP_APPROVED: 'อนุมัติขั้นที่ 2 (ผู้จัดการแผนก)', MGR_APPROVED: 'อนุมัติขั้นที่ 3 (ผู้จัดการฝ่าย)' }[l.status];
          l.status = { SUBMITTED: 'SUP_APPROVED', SUP_APPROVED: 'MGR_APPROVED', MGR_APPROVED: 'APPROVED' }[l.status];
        }
      } else if (action === 'cancel') {
        if (!own) throw new Error('ยกเลิกได้เฉพาะใบลาของตัวเอง');
        if (!LV.ACTIVE.includes(l.status)) throw new Error('ใบลานี้ยกเลิกไม่ได้แล้ว');
        if (LV.started(l)) throw new Error('ถึงวันลาแล้ว ยกเลิกไม่ได้ — ติดต่อหัวหน้างาน');
        l.status = 'CANCELLED'; label = 'ยกเลิกใบลา';
      } else throw new Error('คำสั่งไม่ถูกต้อง');
      l.updatedAt = now();
      l.log.push({ at: now(), by: u.name, action: label, note });
      save();
      return clone(l);
    },
    async leaveBalances(year) {
      await delay(60);
      const u = requireUser();
      const lead = LV.roles.lead.includes(u.role);
      const people = new Map(LV_PEOPLE.map((p) => [p[0], { userId: p[0], name: p[1], role: p[2] }]));
      load().users.filter((x) => x.active !== false && LV.roles.employee.includes(x.role)).forEach((x) => people.set(x.userId, { userId: x.userId, name: x.name, role: x.role }));
      return [...people.values()].filter((p) => lead || p.userId === u.userId).sort((a, b) => a.name.localeCompare(b.name, 'th'))
        .flatMap((p) => LV.QUOTA_TYPES.map((t) => Object.assign({}, p, { leaveType: t, quota: leaveQuota(p.userId, year, t),
          approved: leaveUsed(p.userId, year, t, ['APPROVED']), pending: leaveUsed(p.userId, year, t, LV.PENDING) })));
    },
    async leaveSetQuota(userId, year, type, days) {
      await delay(80);
      requireAdmin();
      if (!LV.QUOTA_TYPES.includes(type)) throw new Error('ประเภทการลานี้ไม่มีโควตา');
      const db = leaveDb();
      db.quotas = db.quotas.filter((q) => !(q.userId === userId && q.year === year && q.type === type));
      if (days != null) {
        if (days < 0 || days > 365) throw new Error('โควตาต้องอยู่ระหว่าง 0–365 วัน');
        db.quotas.push({ userId, year, type, days: Number(days) });
      }
      save();
    },
    async listHolidays() { await delay(40); requireUser(); return clone(leaveDb().holidays).sort((a, b) => a.date.localeCompare(b.date)); },
    async saveHoliday(date, name, kind) {
      await delay(60); requireAdmin();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !String(name || '').trim()) throw new Error('กรุณาระบุวันที่และชื่อวันหยุด');
      const k = kind === 'factory' ? 'factory' : 'office', db = leaveDb();
      db.holidays = db.holidays.filter((h) => !(h.date === date && h.kind === k)).concat({ date, name: String(name).trim().slice(0, 80), kind: k });
      save();
    },
    async deleteHoliday(date, kind) { await delay(60); requireAdmin(); const k = kind === 'factory' ? 'factory' : 'office', db = leaveDb(); db.holidays = db.holidays.filter((h) => !(h.date === date && h.kind === k)); save(); },
    async leaveMyWorkdays(from, to) { await delay(40); const u = requireUser(); return workdays(u.userId, u.role, from, to); },
    async leaveDates(from, to) {
      await delay(60);
      const u = requireUser(), lead = LV.roles.lead.includes(u.role), m = new Map();
      leaveDb().list.filter((l) => (lead || l.employeeUserId === u.userId) && l.startDate <= to && l.endDate >= from).forEach((l) => {
        const p = LV_PEOPLE.find((x) => x[0] === l.employeeUserId);
        m.set(l.id, workdays(l.employeeUserId, l.employeeRole || (p && p[2]), l.startDate < from ? from : l.startDate, l.endDate > to ? to : l.endDate));
      });
      return m;
    },

    // ---------- ตารางกะ ----------
    async shiftRoster(from, to) {
      await delay(80);
      const u = requireUser();
      if (!SH.can('view', u.role)) throw new Error('ไม่มีสิทธิ์ดูตารางกะ');
      if (!from || !to || to < from || LV.dates(from, to).length > 94) throw new Error('ช่วงวันที่ไม่ถูกต้อง (ไม่เกิน 93 วัน)');
      const lead = SH.can('edit', u.role);
      const s0 = shiftDb(); const leaves = leaveDb().list.filter((l) => l.status === 'APPROVED');
      const fh = leaveHol('factory');
      const out = [];
      s0.staff.filter((s) => s.active).sort((a, b) => a.sort - b.sort || a.code.localeCompare(b.code)).forEach((s) => LV.dates(from, to).forEach((d) => {
        const x = s0.days[s.code + '|' + d];
        const lv = s.userId && leaves.find((l) => l.employeeUserId === s.userId && d >= l.startDate && d <= l.endDate);
        out.push({ code: s.code, nickname: s.nickname, fullName: s.fullName, position: s.position, team: s.team, sort: s.sort, userId: s.userId, technicianId: s.technicianId,
          day: d, shift: shiftOf(s, d, fh), source: x ? x.source : s.team === 'day' && fh.has(d) ? 'hol' : 'auto', note: x ? x.note || '' : '',
          leave: lv ? (lead ? lv.leaveType : 'LEAVE') : '', leavePart: lv ? lv.part : '' });
      }));
      return out;
    },
    async shiftSet(code, day, shift, note) {
      await delay(80);
      const u = requireUser();
      if (!SH.can('edit', u.role)) throw new Error('แก้ตารางกะได้เฉพาะหัวหน้างาน ผู้จัดการแผนก หรือผู้จัดการฝ่าย');
      const s0 = shiftDb(); if (!s0.staff.some((s) => s.code === code)) throw new Error('ไม่พบพนักงาน');
      const k = code + '|' + day, x = s0.days[k];
      if (!shift) { if (x && x.orig) Object.assign(x, { shift: x.orig, source: 'file', note: '' }); else delete s0.days[k]; save(); return; }
      if (!SH.codes[shift]) throw new Error('กะไม่ถูกต้อง');
      s0.days[k] = { shift, orig: x ? x.orig : null, source: 'edit', note: String(note || '').trim(), updatedBy: u.name };
      save();
    },
    async listShiftStaff() {
      await delay(60); requireUser();
      const names = new Map(load().users.map((x) => [x.userId, x.name]));
      return clone(shiftDb().staff).sort((a, b) => a.sort - b.sort).map((s) => Object.assign(s, { userName: names.get(s.userId) || (s.userId ? s.fullName : '') }));
    },
    async shiftStaffSave(p) {
      await delay(100);
      const u = requireUser();
      if (!SH.can('edit', u.role)) throw new Error('แก้รายชื่อในตารางกะได้เฉพาะหัวหน้างาน ผู้จัดการแผนก หรือผู้จัดการฝ่าย');
      const code = String(p.code || '').trim(), cyc = String(p.cycle || '').toUpperCase().replace(/[^DNO]/g, '');
      if (!code) throw new Error('กรุณาระบุรหัสพนักงาน');
      if (!String(p.nickname || '').trim()) throw new Error('กรุณาระบุชื่อเล่น');
      if (cyc.length < 1 || cyc.length > 56) throw new Error('รูปแบบรอบต้องมี 1–56 วัน (D = เช้า, N = ดึก, O = หยุด)');
      const s0 = shiftDb();
      let s = s0.staff.find((x) => x.code === (p.oldCode || code));
      if (!s) { s = { code, sort: Math.max(0, ...s0.staff.map((x) => x.sort)) + 1 }; s0.staff.push(s); }
      if (p.oldCode && p.oldCode !== code) Object.keys(s0.days).filter((k) => k.startsWith(p.oldCode + '|')).forEach((k) => { s0.days[code + k.slice(p.oldCode.length)] = s0.days[k]; delete s0.days[k]; });
      Object.assign(s, { code, nickname: String(p.nickname).trim(), fullName: String(p.fullName || p.nickname).trim(), position: String(p.position || '').trim(),
        userId: String(p.userId || '').trim(), technicianId: String(p.technicianId || '').trim(), team: cyc.length >= 14 ? 'rotate' : 'day',
        sort: p.sort != null && p.sort !== '' ? Number(p.sort) : s.sort, active: p.active !== false, cycle: cyc.split(''), anchor: p.anchor || LV.today() });
      save();
    },

    // จำลองการ sync: ส่งรายการค้างไป D365 และรับการเปลี่ยนแปลงจาก D365 กลับมา
    async sync() {
      await delay(500);
      const db = load();
      const changes = [];
      db.requests.forEach((r) => {
        if (r.syncState !== 'pending') return;
        r.syncState = 'synced';
        if (!r.d365RequestId) r.d365RequestId = 'MR-' + String(db.d365Seq++).padStart(6, '0');
        if (r.status === 'WO_CREATED' && !r.d365WorkOrderId) r.d365WorkOrderId = 'WO-' + String(db.woSeq++).padStart(6, '0');
        changes.push({ id: r.id, number: r.number, title: r.title, kind: 'pushed', to: r.status, department: r.department,
          channel: r.channel || 'form', reporter: r.reporter, machineDown: !!r.machineDown });
      });

      if (cfg.simulateD365Updates && Math.random() < 0.6) {
        const candidates = db.requests.filter((r) => r.syncState === 'synced' && S.d365Driven[r.status] &&
          Date.now() - new Date(r.updatedAt).getTime() > 20000);
        const r = candidates[Math.floor(Math.random() * candidates.length)];
        if (r) {
          const to = S.d365Driven[r.status];
          let by = 'D365 System', comment = '';
          if (to === 'WO_CREATED') { r.d365WorkOrderId = 'WO-' + String(db.woSeq++).padStart(6, '0'); comment = 'สร้าง ' + r.d365WorkOrderId; }
          if (to === 'SCHEDULED') { r.technicianId = r.technicianId || technicians[Math.floor(Math.random() * technicians.length)].id; comment = 'มอบหมาย: ' + techName(r.technicianId); }
          if (to === 'IN_PROGRESS' || to === 'COMPLETED') by = techName(r.technicianId);
          if (to === 'COMPLETED') comment = 'บันทึกผลการซ่อมใน D365 Work order journal';
          changes.push(Object.assign(applyStatus(r, to, by, comment, 'D365'), { kind: 'pulled', department: r.department }));
        }
      }
      save();
      return { at: now(), changes };
    },

    // ล้างข้อมูลจำลองทั้งหมด (รวมผู้ใช้) — เรียกจาก console: MFN.api.reset()
    reset() { store.del(KEY); store.del(SESSION_KEY); mem = null; }
  };
};

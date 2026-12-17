// ประวัติการซ่อมเครื่องจักร: สถานะ ขั้นอนุมัติ สิทธิ์ รอบเปลี่ยนอะไหล่ — ใช้ร่วมกันทั้งหน้าจอและ mockApi
// กฎต้องตรงกับ repair_save / repair_action / rh_finalize ในฐานข้อมูล (supabase/schema.sql หัวข้อ "ประวัติการซ่อมเครื่องจักร")
MFN.RH = (function () {
  const OT = MFN.OT;
  const status = {
    SUBMITTED:    { th: 'รอหัวหน้างานอนุมัติ', short: 'รอขั้น 1', tone: 'amber' },
    SUP_APPROVED: { th: 'รอผู้จัดการแผนกอนุมัติ', short: 'รอขั้น 2', tone: 'cyan' },
    MGR_APPROVED: { th: 'รอผู้จัดการฝ่ายอนุมัติ', short: 'รอขั้นสุดท้าย', tone: 'indigo' },
    APPROVED:     { th: 'อนุมัติแล้ว', short: 'อนุมัติแล้ว', tone: 'green' },
    RETURNED:     { th: 'ส่งกลับให้แก้ไข', short: 'ส่งกลับแก้', tone: 'orange' },
    REJECTED:     { th: 'ไม่อนุมัติ', short: 'ไม่อนุมัติ', tone: 'red' },
    CANCELLED:    { th: 'ยกเลิก', short: 'ยกเลิก', tone: 'gray' }
  };
  const PENDING = ['SUBMITTED', 'SUP_APPROVED', 'MGR_APPROVED'];
  const actions = { REPLACE: 'เปลี่ยนใหม่', REPAIR: 'ซ่อม' };
  // ขั้นอนุมัติ = ชุดเดียวกับโอที: หัวหน้างาน → ผู้จัดการแผนก → ผู้จัดการฝ่าย
  const stepRole = OT.stepRole, stepName = OT.stepName;
  const roles = {
    view: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee'],   // ทุกคนในฝ่ายซ่อมบำรุง: ดู + บันทึก
    lead: ['supervisor', 'manager', 'admin'],                                                  // ค่าใช้จ่าย · เลื่อน/ยกเลิกกำหนดเปลี่ยน
  };
  // สถานะแรกตามตำแหน่งผู้บันทึก (ข้ามขั้นของตัวเอง) — ผู้จัดการฝ่ายบันทึกเอง = อนุมัติทันที
  const startStatus = (r) => (r === 'supervisor' ? 'SUP_APPROVED' : r === 'manager' ? 'MGR_APPROVED' : r === 'admin' ? 'APPROVED' : 'SUBMITTED');
  const nextStatus = { SUBMITTED: 'SUP_APPROVED', SUP_APPROVED: 'MGR_APPROVED', MGR_APPROVED: 'APPROVED' };
  // รอบเปลี่ยนครั้งถัดไป (เดือน)
  const INTERVALS = [[3, '3 เดือน'], [6, '6 เดือน'], [12, '1 ปี'], [24, '2 ปี'], [36, '3 ปี'], [60, '5 ปี']];
  const MAX_PARTS = 30;
  const intervalLabel = (m) => { m = Number(m); if (!m) return 'ไม่กำหนด'; return m % 12 === 0 ? (m / 12) + ' ปี' : m > 12 ? `${Math.floor(m / 12)} ปี ${m % 12} เดือน` : m + ' เดือน'; };

  const today = OT.today, ymd = OT.ymd;
  const parse = (s) => new Date(s + 'T00:00:00');
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
  // + n เดือน (31 ม.ค. + 1 เดือน = 28/29 ก.พ. เหมือน PostgreSQL)
  function addMonths(s, n) {
    const d = parse(s), day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + Number(n));
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return ymd(d);
  }
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  // สถานะกำหนดเปลี่ยน: over (เลยกำหนด) · today · d7 · d30 · later · done · cancelled
  function dueState(s, t) {
    if (s.status === 'DONE') return 'done';
    if (s.status === 'CANCELLED') return 'cancelled';
    t = t || today();
    const n = daysBetween(t, s.dueDate);
    return n < 0 ? 'over' : n === 0 ? 'today' : n <= 7 ? 'd7' : n <= 30 ? 'd30' : 'later';
  }
  const DUE = {
    over: { th: 'เลยกำหนด', tone: 'red' }, today: { th: 'ครบกำหนดวันนี้', tone: 'orange' }, d7: { th: 'ภายใน 7 วัน', tone: 'amber' },
    d30: { th: 'ภายใน 30 วัน', tone: 'cyan' }, later: { th: 'ตามแผน', tone: 'gray' }, done: { th: 'เปลี่ยนแล้ว', tone: 'green' }, cancelled: { th: 'ยกเลิก', tone: 'gray' }
  };
  // สต็อกพอไหมสำหรับกำหนดเปลี่ยน / รายการอะไหล่ (it = รายการสต็อก)
  function stockState(it, need) {
    if (!it) return { k: 'none', th: 'ไม่มีในรายการสต็อก', tone: 'gray' };
    if (it.active === false) return { k: 'off', th: 'ปิดใช้งานในสต็อก', tone: 'gray' };
    if (!it.counted) return { k: 'uncounted', th: 'ยังไม่ได้ตรวจนับ', tone: 'amber' };
    const q = Number(it.qty) || 0;
    if (q <= 0) return { k: 'out', th: 'หมดสต็อก', tone: 'red' };
    if (q < (Number(need) || 0)) return { k: 'short', th: `คงเหลือ ${q} ${it.unit || ''} ไม่พอ`, tone: 'red' };
    return { k: 'ok', th: `คงเหลือ ${q} ${it.unit || ''}`, tone: 'green' };
  }

  function can(action, r, user) {
    if (!user) return false;
    const own = r && r.createdById === user.userId;
    switch (action) {
      case 'view': case 'create': return roles.view.includes(user.role);
      case 'approve': case 'return': case 'reject': return !!r && !own && stepRole[r.status] === user.role;
      case 'edit': return !!r && own && r.status === 'RETURNED';
      case 'cancel': return !!r && own && PENDING.concat('RETURNED').includes(r.status);
      case 'cost': case 'schedule': return roles.lead.includes(user.role);
      default: return false;
    }
  }
  function waitText(r) {
    if (stepRole[r.status]) return 'รอ' + stepName[stepRole[r.status]] + 'อนุมัติ';
    return status[r.status].th;
  }
  const fmtQ = (n) => (Math.round(Number(n || 0) * 100) / 100).toLocaleString('th-TH', { maximumFractionDigits: 2 });
  const baht = (n) => Math.round(Number(n || 0)).toLocaleString('th-TH');
  const costTotal = (c) => (c ? (Number(c.partsCost) || 0) + (Number(c.laborCost) || 0) + (Number(c.outsideCost) || 0) : 0);

  return { status, PENDING, actions, stepRole, stepName, roles, startStatus, nextStatus, INTERVALS, MAX_PARTS, intervalLabel,
    today, ymd, parse, addDays, addMonths, daysBetween, dueState, DUE, stockState, can, waitText, fmtQ, baht, costTotal };
})();

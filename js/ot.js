// ระบบโอที (Overtime): สถานะ หมวดงาน ประเภทวัน สิทธิ์ และการคำนวณชั่วโมง — ใช้ร่วมกันทั้งหน้าจอและ mockApi
// กฎต้องตรงกับ ot_create / ot_action ในฐานข้อมูล (supabase/schema.sql หัวข้อ 18)
MFN.OT = (function () {
  const status = {
    SUBMITTED:    { th: 'รอหัวหน้างานอนุมัติ', short: 'รอขั้น 1', tone: 'amber' },
    SUP_APPROVED: { th: 'รอผู้จัดการแผนกอนุมัติ', short: 'รอขั้น 2', tone: 'cyan' },
    MGR_APPROVED: { th: 'รอผู้จัดการฝ่ายอนุมัติ', short: 'รอขั้น 3', tone: 'indigo' },
    APPROVED:     { th: 'อนุมัติแล้ว', short: 'อนุมัติแล้ว', tone: 'blue' },
    WORKED:       { th: 'มาทำจริง', short: 'มาทำจริง', tone: 'green' },
    NO_SHOW:      { th: 'ลงแต่ไม่มาทำ', short: 'ไม่มาทำ', tone: 'red' },
    REJECTED:     { th: 'ไม่อนุมัติ', short: 'ไม่อนุมัติ', tone: 'orange' },
    CANCELLED:    { th: 'ยกเลิก', short: 'ยกเลิก', tone: 'gray' }
  };
  const PENDING = ['SUBMITTED', 'SUP_APPROVED', 'MGR_APPROVED'];
  const categories = {
    REPAIR: 'งานซ่อมแก้ไข (Breakdown)', PM: 'งาน PM / บำรุงรักษา', BUILD: 'งานสร้าง / ติดตั้งใหม่',
    IMPROVE: 'งานปรับปรุง / ดัดแปลง', PROJECT: 'งานโครงการ', SUPPORT: 'งานสนับสนุนการผลิต', OTHER: 'อื่นๆ (โปรดระบุ)'
  };
  const dayTypes = {
    WORKDAY: { th: 'วันทำงานปกติ', rate: 1.5 },
    HOLIDAY: { th: 'วันหยุด (ในเวลางานปกติ)', rate: 1.0 },
    HOLIDAY_OT: { th: 'วันหยุด (นอกเวลางานปกติ)', rate: 3.0 }
  };
  // ช่วงเวลาที่ใช้บ่อย (ปุ่มลัด)
  const presets = [
    { label: 'หลังเลิกงาน 17:00–19:00', start: '17:00', end: '19:00', brk: 0 },
    { label: 'หลังเลิกงาน 17:00–20:00', start: '17:00', end: '20:00', brk: 0 },
    { label: 'ต่อกะ 17:00–22:00', start: '17:00', end: '22:00', brk: 30 },
    { label: 'วันหยุดครึ่งวัน 08:00–12:00', start: '08:00', end: '12:00', brk: 0 },
    { label: 'วันหยุดเต็มวัน 08:00–17:00', start: '08:00', end: '17:00', brk: 60 },
    { label: 'กะดึก 20:00–05:00', start: '20:00', end: '05:00', brk: 60 },
    { label: 'กะกลางคืน 05:00–07:00', start: '05:00', end: '07:00', brk: 0 },
    { label: 'กะกลางคืน 05:00–08:00', start: '05:00', end: '08:00', brk: 0 },
    { label: 'ก่อนเข้างาน 06:00–08:00', start: '06:00', end: '08:00', brk: 0 },
    { label: 'พักเที่ยง 12:00–13:00', start: '12:00', end: '13:00', brk: 0 }
  ];
  const roles = {
    employee: ['supervisor', 'manager', 'engineer', 'technician', 'clerk', 'trainee'], // ลงโอทีได้ (ผู้จัดการฝ่ายไม่ลง)
    lead: ['supervisor', 'manager', 'admin'],                                         // เห็นทุกคน + ยืนยันการมาทำ
    view: ['admin', 'supervisor', 'manager', 'engineer', 'technician', 'clerk', 'trainee']
  };
  // ขั้นอนุมัติ: สถานะปัจจุบัน → บทบาทที่ต้องอนุมัติ
  const stepRole = { SUBMITTED: 'supervisor', SUP_APPROVED: 'manager', MGR_APPROVED: 'admin' };
  const stepName = { supervisor: 'หัวหน้างานซ่อมบำรุง', manager: 'ผู้จัดการแผนกซ่อมบำรุง', admin: 'ผู้จัดการฝ่าย' };
  const CONFIRM_DAYS = 3; // หัวหน้างานต้องยืนยันการมาทำภายใน 3 วันหลังเลิกโอที

  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => ymd(new Date());
  const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  // ชั่วโมง = เลิก − เริ่ม (ข้ามเที่ยงคืนได้) − พัก (นาที)
  function hours(start, end, brk) {
    if (!start || !end) return 0;
    let m = toMin(end) - toMin(start);
    if (m <= 0) m += 1440;
    return Math.round(((m - (Number(brk) || 0)) / 60) * 100) / 100;
  }
  const overnight = (start, end) => !!start && !!end && toMin(end) <= toMin(start);
  // เวลาเริ่ม/เลิกจริง (Date) ตามเวลาเครื่อง
  function startAt(o) { return new Date(`${o.otDate}T${o.startTime.slice(0, 5)}:00`); }
  function endAt(o) { const d = new Date(`${o.otDate}T${o.endTime.slice(0, 5)}:00`); if (overnight(o.startTime, o.endTime)) d.setDate(d.getDate() + 1); return d; }
  const started = (o, now) => (now || new Date()) >= startAt(o);
  // อนุมัติครบแล้ว เลยเวลาเริ่ม แต่ยังไม่ยืนยัน
  const needsConfirm = (o, now) => o.status === 'APPROVED' && started(o, now);
  const confirmOverdue = (o, now) => o.status === 'APPROVED' && (now || new Date()) > new Date(endAt(o).getTime() + CONFIRM_DAYS * 864e5);
  const catLabel = (o) => (o.category === 'OTHER' ? 'อื่นๆ: ' + (o.categoryOther || '-') : categories[o.category] || o.category);
  const fmtH = (h) => (Math.round(Number(h || 0) * 100) / 100).toLocaleString('th-TH', { maximumFractionDigits: 2 });
  const timeRange = (s, e) => `${String(s).slice(0, 5)}–${String(e).slice(0, 5)}${overnight(s, e) ? ' (+1 วัน)' : ''}`;

  // ยกเลิก/แก้ไข: ได้ถึง 15:00 น. ของวันทำโอที (หรือถึงเวลาเริ่ม ถ้าเริ่มก่อน 15:00)
  const CUTOFF = '15:00';
  function cutoffAt(o) { const c = new Date(`${o.otDate}T${CUTOFF}:00`), s = startAt(o); return s < c ? s : c; }
  const beforeCutoff = (o, now) => (now || new Date()) < cutoffAt(o);
  // สถานะแรกตอนลงโอที (หัวหน้างาน/ผู้จัดการแผนกลงเอง → ข้ามขั้น) — ยังอยู่สถานะนี้ = ยังไม่มีใครอนุมัติ
  const startStatus = (r) => (r === 'supervisor' ? 'SUP_APPROVED' : r === 'manager' ? 'MGR_APPROVED' : 'SUBMITTED');
  const untouched = (o) => o.status === startStatus(o.employeeRole);
  // ลำดับตำแหน่ง: ยกเลิกโอทีของคนอื่นได้เมื่อตำแหน่งสูงกว่าผู้ลง
  const rank = (r) => ({ supervisor: 1, manager: 2, admin: 3 }[r] || 0);
  // ผู้ที่ต้องแจ้งให้ยกเลิกแทน (ผู้บังคับบัญชาขั้นถัดไปของผู้ลง)
  const cancellerOf = (o) => (o.employeeRole === 'manager' ? 'ผู้จัดการฝ่าย' : o.employeeRole === 'supervisor' ? 'ผู้จัดการแผนก' : 'หัวหน้างาน');
  const open = (o) => PENDING.concat('APPROVED').includes(o.status);

  // สิทธิ์ทำรายการ (หน้าจอใช้ซ่อน/แสดงปุ่ม — ฐานข้อมูลตรวจซ้ำเสมอ)
  function can(action, o, user) {
    if (!user) return false;
    const own = o.employeeUserId === user.userId;
    switch (action) {
      case 'approve': case 'reject': return !own && stepRole[o.status] === user.role;
      case 'edit': return own && untouched(o) && beforeCutoff(o);
      case 'cancel': return open(o) && beforeCutoff(o) && (own ? untouched(o) : rank(user.role) > rank(o.employeeRole));
      case 'confirm': case 'noshow': return !own && roles.lead.includes(user.role) && needsConfirm(o);
      default: return false;
    }
  }
  // Approve รวดเดียวทั้งวัน (ยืนยันมาทำจริงทุกคนในวันนั้น): ผู้ใช้ admin คนเดียวเท่านั้น (ตรงกับ ot_confirm_day ในฐานข้อมูล)
  const canConfirmDay = (user) => !!user && user.role === 'admin' && String(user.userId || '').toLowerCase() === 'admin';
  // รายการของวันนั้นที่ยืนยันรวดเดียวได้: อนุมัติครบแล้ว + ถึงเวลาเริ่มแล้ว + ไม่ใช่ของตัวเอง
  const dayConfirmable = (list, date, user) => list.filter((o) => o.otDate === date && needsConfirm(o) && o.employeeUserId !== (user && user.userId));
  // เหตุผลที่ผู้ใช้คนนี้ยกเลิกโอทีนี้ไม่ได้ ('' = ยกเลิกได้ หรือรายการปิดไปแล้ว)
  function cancelBlock(o, user) {
    if (!user || !open(o) || can('cancel', o, user)) return '';
    const own = o.employeeUserId === user.userId;
    if (!beforeCutoff(o)) {
      const byStart = cutoffAt(o).getTime() === startAt(o).getTime() && startAt(o) < new Date(`${o.otDate}T${CUTOFF}:00`);
      return (byStart ? 'เลยเวลาเริ่มโอทีแล้ว' : `เลย ${CUTOFF} น. ของวันทำโอทีแล้ว`) + ' — ยกเลิกหรือแก้ไขโอทีนี้ไม่ได้'
        + (o.status === 'APPROVED' ? ' ถ้าไม่ได้มาทำ หัวหน้างานจะบันทึก "ไม่มาทำ" แทน' : '');
    }
    if (own) return `${cancellerOf(o)}อนุมัติแล้ว — คุณแก้ไขหรือยกเลิกเองไม่ได้ กรุณาแจ้ง${cancellerOf(o)}ให้กด "ยกเลิกโอที" ให้ ก่อน ${CUTOFF} น. ของวันทำโอที`;
    return `ยกเลิกได้เฉพาะเจ้าของโอที (ก่อนได้รับอนุมัติ) หรือ${cancellerOf(o)}ขึ้นไป ก่อน ${CUTOFF} น. ของวันทำโอที`;
  }
  // ขั้นต่อไปที่รอ (ข้อความ)
  function waitText(o) {
    if (stepRole[o.status]) return 'รอ' + stepName[stepRole[o.status]] + 'อนุมัติ';
    if (o.status === 'APPROVED') return started(o) ? 'รอหัวหน้างานยืนยันการมาทำ' + (confirmOverdue(o) ? ` (เกิน ${CONFIRM_DAYS} วันแล้ว)` : '') : 'อนุมัติครบแล้ว — รอวันทำโอที';
    return status[o.status].th;
  }
  // ชั่วโมงที่นับ: มาทำจริงใช้ชั่วโมงจริง นอกนั้นใช้ชั่วโมงที่ลงไว้
  const countedHours = (o) => (o.status === 'WORKED' ? Number(o.actualHours || 0) : Number(o.planHours || 0));
  // วันอาทิตย์ → วันหยุด (ผู้ใช้เปลี่ยนเองได้)
  const defaultDayType = (date) => (new Date(date + 'T00:00:00').getDay() === 0 ? 'HOLIDAY' : 'WORKDAY');

  return { status, PENDING, categories, dayTypes, presets, roles, stepRole, stepName, CONFIRM_DAYS, ymd, today, hours, overnight,
    startAt, endAt, started, needsConfirm, confirmOverdue, catLabel, fmtH, timeRange, can, waitText, countedHours, defaultDayType,
    CUTOFF, cutoffAt, beforeCutoff, startStatus, untouched, rank, cancellerOf, cancelBlock, canConfirmDay, dayConfirmable };
})();

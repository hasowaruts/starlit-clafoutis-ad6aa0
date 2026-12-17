// ระบบลางาน: ประเภทการลา โควตา สถานะ สิทธิ์ และการนับวันลา — ใช้ร่วมกันทั้งหน้าจอและ mockApi
// กฎต้องตรงกับ leave_create / leave_action / leave_days ในฐานข้อมูล (supabase/schema.sql หัวข้อ 28)
MFN.LEAVE = (function () {
  const OT = MFN.OT;
  // quota = วันต่อปี (ค่าเริ่มต้น — Admin แก้รายคนได้) · null = ไม่จำกัด (บันทึกและอนุมัติอย่างเดียว)
  // ahead = ต้องยื่นล่วงหน้ากี่วัน (ติดลบ = ยื่นย้อนหลังได้)
  const types = {
    SICK:       { th: 'ลาป่วย', quota: 30, ahead: -3, tone: 'red' },
    PERSONAL:   { th: 'ลากิจ', quota: 3, ahead: 1, tone: 'amber' },
    VACATION:   { th: 'ลาพักร้อน', quota: 6, ahead: 3, tone: 'green' },
    MATERNITY:  { th: 'ลาคลอด', quota: null, ahead: 1, tone: 'cyan' },
    ORDINATION: { th: 'ลาบวช', quota: null, ahead: 1, tone: 'indigo' },
    MILITARY:   { th: 'ลารับราชการทหาร', quota: null, ahead: 1, tone: 'indigo' },
    STERILIZE:  { th: 'ลาทำหมัน', quota: null, ahead: 1, tone: 'cyan' },
    UNPAID:     { th: 'ลาไม่รับค่าจ้าง', quota: null, ahead: 1, tone: 'gray' },
    OTHER:      { th: 'ลาอื่นๆ (โปรดระบุ)', quota: null, ahead: 1, tone: 'gray' }
  };
  const QUOTA_TYPES = ['SICK', 'PERSONAL', 'VACATION'];
  const parts = { FULL: 'เต็มวัน', AM: 'ครึ่งวันเช้า', PM: 'ครึ่งวันบ่าย' };
  const status = {
    SUBMITTED:    { th: 'รอหัวหน้างานอนุมัติ', short: 'รอขั้น 1', tone: 'amber' },
    SUP_APPROVED: { th: 'รอผู้จัดการแผนกอนุมัติ', short: 'รอขั้น 2', tone: 'cyan' },
    MGR_APPROVED: { th: 'รอผู้จัดการฝ่ายอนุมัติ', short: 'รอขั้น 3', tone: 'indigo' },
    APPROVED:     { th: 'อนุมัติแล้ว', short: 'อนุมัติแล้ว', tone: 'green' },
    REJECTED:     { th: 'ไม่อนุมัติ', short: 'ไม่อนุมัติ', tone: 'orange' },
    CANCELLED:    { th: 'ยกเลิก', short: 'ยกเลิก', tone: 'gray' }
  };
  const PENDING = ['SUBMITTED', 'SUP_APPROVED', 'MGR_APPROVED'];
  const ACTIVE = PENDING.concat('APPROVED');            // นับเป็นวันลาที่ใช้ไป (รวมที่รออนุมัติ)
  const roles = OT.roles;                               // ใช้ชุดเดียวกับโอที: employee ยื่นลาได้ · lead เห็นทุกคน
  const stepRole = OT.stepRole, stepName = OT.stepName;
  const CERT_DAYS = 3;                                  // ลาป่วยตั้งแต่ 3 วันทำงาน ต้องแนบใบรับรองแพทย์
  const MAX_FILES = 3, MAX_AHEAD = 180, MAX_SPAN = 120;

  const today = OT.today, ymd = OT.ymd;
  const parse = (s) => new Date(s + 'T00:00:00');
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
  const dates = (s, e) => { const out = []; for (let d = s; d <= e; d = addDays(d, 1)) out.push(d); return out; };
  // วันทำงาน = ไม่ใช่วันอาทิตย์ และไม่ใช่วันหยุดบริษัท (กฎเดิม — ใช้กับข้อมูลตัวอย่าง)
  const isWorkday = (d, holidays) => parse(d).getDay() !== 0 && !(holidays && holidays.has(d));
  // ปฏิทินวันหยุดตามบทบาท (ตรงกับ leave_cal_of ในฐานข้อมูล): วิศวกร / ผู้จัดการฝ่าย = สำนักงาน (หยุด ส–อา) · อื่นๆ = โรงงาน (หยุด อา)
  const CAL = { office: 'วันหยุดส่วนสำนักงาน', factory: 'วันหยุดส่วนโรงงาน' };
  const calOf = (role) => (['admin', 'engineer'].includes(role) ? 'office' : 'factory');
  // วันทำงานตามปฏิทิน (ผู้ที่ไม่อยู่ในตารางกะ) — ผู้อยู่ในตารางกะใช้วันเข้ากะ (เช้า/ดึก) แทน
  const isCalWorkday = (d, cal, holidays) => { const w = parse(d).getDay(); return (cal === 'office' ? w >= 1 && w <= 5 : w !== 0) && !(holidays && holidays.has(d)); };
  function days(start, end, part, holidays) {
    if (!start || !end || end < start) return 0;
    const n = dates(start, end).filter((d) => isWorkday(d, holidays)).length;
    return part && part !== 'FULL' ? n * 0.5 : n;
  }
  const fmtD = (n) => (Math.round(Number(n || 0) * 10) / 10).toLocaleString('th-TH', { maximumFractionDigits: 1 });
  const typeLabel = (l) => (l.leaveType === 'OTHER' ? 'อื่นๆ: ' + (l.typeOther || '-') : (types[l.leaveType] || {}).th || l.leaveType);
  const earliest = (type) => addDays(today(), (types[type] || types.OTHER).ahead);
  const needsCert = (type, n) => type === 'SICK' && n >= CERT_DAYS;
  const overlaps = (a, s, e) => a.startDate <= e && a.endDate >= s;
  const started = (l) => today() >= l.startDate;

  function can(action, l, user) {
    if (!user) return false;
    const own = l.employeeUserId === user.userId;
    switch (action) {
      case 'approve': case 'reject': return !own && stepRole[l.status] === user.role;
      case 'cancel': return own && ACTIVE.includes(l.status) && !started(l);
      default: return false;
    }
  }
  function waitText(l) {
    if (stepRole[l.status]) return 'รอ' + stepName[stepRole[l.status]] + 'อนุมัติ';
    if (l.status === 'APPROVED') return started(l) ? 'อนุมัติแล้ว' : 'อนุมัติครบแล้ว — รอวันลา';
    return status[l.status].th;
  }
  return { types, QUOTA_TYPES, parts, status, PENDING, ACTIVE, roles, stepRole, stepName, CERT_DAYS, MAX_FILES, MAX_AHEAD, MAX_SPAN,
    today, parse, addDays, dates, isWorkday, CAL, calOf, isCalWorkday, days, fmtD, typeLabel, earliest, needsCert, overlaps, started, can, waitText };
})();

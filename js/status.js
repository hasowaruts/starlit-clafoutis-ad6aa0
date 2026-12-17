// นิยามสถานะของใบแจ้งซ่อม และการจับคู่กับสถานะ (Lifecycle state) ใน D365
// d365: ชื่อ entity / lifecycle state ฝั่ง D365 — ปรับให้ตรงกับการตั้งค่า Lifecycle model ของบริษัท
window.MFN = window.MFN || {};

MFN.Status = (function () {
  const defs = {
    SUBMITTED:     { th: 'แจ้งซ่อม',          en: 'Submitted',     tone: 'blue',   d365: 'Maintenance request · Created' },
    SUP_APPROVED:  { th: 'อนุมัติขั้นที่ 1',    en: 'Approved (L1)', tone: 'cyan',   d365: 'Maintenance request · In review' },
    APPROVED:      { th: 'อนุมัติขั้นที่ 2',    en: 'Approved (L2)', tone: 'teal',   d365: 'Maintenance request · Approved' },
    WO_CREATED:    { th: 'สร้างใบสั่งงาน',     en: 'WO created',    tone: 'indigo', d365: 'Work order · Created' },
    SCHEDULED:     { th: 'มอบหมายช่างแล้ว',    en: 'Scheduled',     tone: 'violet', d365: 'Work order · Scheduled' },
    IN_PROGRESS:   { th: 'กำลังซ่อม',          en: 'In progress',   tone: 'amber',  d365: 'Work order · In progress' },
    WAITING_PARTS: { th: 'รออะไหล่',           en: 'Waiting parts', tone: 'orange', d365: 'Work order · Waiting for parts' },
    COMPLETED:     { th: 'ซ่อมเสร็จ',          en: 'Completed',     tone: 'green',  d365: 'Work order · Ended' },
    CLOSED:        { th: 'ปิดงาน',             en: 'Closed',        tone: 'gray',   d365: 'Work order · Closed' },
    REJECTED:      { th: 'ไม่อนุมัติ',          en: 'Rejected',      tone: 'red',    d365: 'Maintenance request · Rejected' },
    CANCELLED:     { th: 'ยกเลิก',             en: 'Cancelled',     tone: 'red',    d365: 'Maintenance request · Cancelled' }
  };

  // ขั้นตอนหลัก (Station) ที่แสดงใน stepper
  const flow = ['SUBMITTED', 'SUP_APPROVED', 'APPROVED', 'WO_CREATED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED'];

  // การเปลี่ยนสถานะที่อนุญาต แยกตามบทบาท (ตรงกับตาราง status_transitions ในฐานข้อมูล)
  // อนุมัติ 2 ขั้น: ขั้นที่ 1 หัวหน้างานซ่อมบำรุง → ขั้นที่ 2 ผู้จัดการแผนก
  const transitions = {
    SUBMITTED:     [{ to: 'SUP_APPROVED', role: 'supervisor', label: 'อนุมัติขั้นที่ 1' },
                    { to: 'REJECTED', role: 'supervisor', label: 'ไม่อนุมัติ', danger: true, requireComment: true },
                    { to: 'CANCELLED', role: 'requester', label: 'ยกเลิกใบแจ้งซ่อม', danger: true, requireComment: true }],
    SUP_APPROVED:  [{ to: 'APPROVED', role: 'manager', label: 'อนุมัติขั้นที่ 2' },
                    { to: 'REJECTED', role: 'manager', label: 'ไม่อนุมัติ', danger: true, requireComment: true },
                    { to: 'CANCELLED', role: 'requester', label: 'ยกเลิกใบแจ้งซ่อม', danger: true, requireComment: true }],
    APPROVED:      [{ to: 'WO_CREATED', role: 'supervisor', label: 'สร้างใบสั่งงานใน D365' }],
    WO_CREATED:    [{ to: 'SCHEDULED', role: 'supervisor', label: 'มอบหมายช่าง', needTechnician: true }],
    SCHEDULED:     [{ to: 'IN_PROGRESS', role: 'technician', label: 'เริ่มซ่อม' }],
    IN_PROGRESS:   [{ to: 'WAITING_PARTS', role: 'technician', label: 'รออะไหล่', requireComment: true },
                    { to: 'COMPLETED', role: 'technician', label: 'ซ่อมเสร็จ', requireComment: true }],
    WAITING_PARTS: [{ to: 'IN_PROGRESS', role: 'technician', label: 'ได้รับอะไหล่ / ซ่อมต่อ' }],
    COMPLETED:     [{ to: 'CLOSED', role: 'supervisor', label: 'ตรวจรับและปิดงาน' },
                    { to: 'IN_PROGRESS', role: 'requester', label: 'แจ้งว่ายังไม่หาย', danger: true, requireComment: true }],
    CLOSED: [], REJECTED: [], CANCELLED: []
  };

  // ขั้นที่ D365 เป็นผู้เปลี่ยน (ใช้ในโหมดจำลอง)
  const d365Driven = {
    APPROVED: 'WO_CREATED', WO_CREATED: 'SCHEDULED', SCHEDULED: 'IN_PROGRESS',
    IN_PROGRESS: 'COMPLETED', WAITING_PARTS: 'IN_PROGRESS'
  };

  const priorities = {
    1: { th: 'วิกฤต', tone: 'red' },
    2: { th: 'สูง', tone: 'orange' },
    3: { th: 'ปานกลาง', tone: 'amber' },
    4: { th: 'ต่ำ', tone: 'gray' }
  };

  const requestTypes = {
    BREAKDOWN: 'เครื่องหยุด / Breakdown',
    CORRECTIVE: 'ซ่อมแก้ไข / Corrective',
    INSPECTION: 'ขอตรวจสอบ / Inspection',
    IMPROVEMENT: 'ปรับปรุง / Improvement',
    OTHER: 'อื่นๆ'   // ผู้แจ้งระบุเอง (เก็บใน typeOther)
  };

  // บทบาทตามไฟล์ "รายชื่อพนักงานฝ่ายซ่อมบำรุง" (+ ผู้แจ้งซ่อม สำหรับพนักงานแผนกอื่น)
  const roles = {
    admin: 'ผู้จัดการฝ่าย (Administrator)',
    manager: 'ผู้จัดการแผนก',
    supervisor: 'หัวหน้างานซ่อมบำรุง',
    engineer: 'วิศวกรเพิ่มผลผลิต',
    technician: 'ช่างซ่อมบำรุง',
    clerk: 'เจ้าหน้าที่ธุรการ',
    trainee: 'นักศึกษาฝึกงาน (ทวิภาคี)',
    requester: 'ผู้แจ้งซ่อม'
  };
  const roleTones = { admin: 'violet', manager: 'indigo', supervisor: 'blue', engineer: 'cyan', technician: 'amber', clerk: 'teal', trainee: 'orange', requester: 'gray' };

  // ผู้รับผิดชอบแต่ละ Station = บทบาทที่กดเปลี่ยนสถานะเข้าสู่ Station นั้น (ไม่นับการย้อนกลับของผู้แจ้ง)
  const stationOwner = {};
  Object.entries(transitions).forEach(([from, list]) => list.forEach((t) => {
    if (flow.indexOf(t.to) > flow.indexOf(from) && !stationOwner[t.to]) stationOwner[t.to] = t.role;
  }));
  stationOwner.SUBMITTED = 'requester';
  const ownerOf = (s) => roles[stationOwner[s === 'WAITING_PARTS' ? 'IN_PROGRESS' : s]] || '';

  // กลุ่มสถานะสำหรับรายงาน (ไม่เกิน 5 กลุ่ม เพื่อให้แผนภูมิวงกลมอ่านง่าย)
  const statusGroups = [
    { key: 'WAIT_APPROVE', th: 'รออนุมัติ', statuses: ['SUBMITTED', 'SUP_APPROVED'] },
    { key: 'WAIT_WORK', th: 'รอดำเนินการ', statuses: ['APPROVED', 'WO_CREATED', 'SCHEDULED'] },
    { key: 'WORKING', th: 'กำลังซ่อม / รออะไหล่', statuses: ['IN_PROGRESS', 'WAITING_PARTS'] },
    { key: 'DONE', th: 'ซ่อมเสร็จ / ปิดงาน', statuses: ['COMPLETED', 'CLOSED'] },
    { key: 'STOPPED', th: 'ไม่อนุมัติ / ยกเลิก', statuses: ['REJECTED', 'CANCELLED'] }
  ];
  const groupOf = (s) => (statusGroups.find((g) => g.statuses.includes(s)) || statusGroups[0]).key;

  // ผู้ดูแลระบบทำได้ทุกขั้นตอน
  const canDo = (t, role) => role === 'admin' || t.role === role;

  function isOpen(s) { return !['CLOSED', 'REJECTED', 'CANCELLED'].includes(s); }

  // ตำแหน่งใน flow (WAITING_PARTS นับเป็นขั้น IN_PROGRESS)
  function flowIndex(s) {
    if (s === 'WAITING_PARTS') return flow.indexOf('IN_PROGRESS');
    return flow.indexOf(s);
  }

  // งานที่ "รอฉันดำเนินการ" (Admin ทำแทนได้ทุกขั้น ยกเว้นขั้นของผู้แจ้ง)
  const waitsFor = (status, role) => (transitions[status] || []).some((t) => t.role === role || (role === 'admin' && t.role !== 'requester'));

  // อาการสำหรับแจ้งซ่อมด่วนด้วย QR (แตะเลือก 1 ปุ่ม) — key เก็บในคอลัมน์ symptom
  const symptoms = [
    { k: 'STOP', ic: '⛔', th: 'เครื่องไม่ทำงาน / หยุด' },
    { k: 'NOISE', ic: '🔊', th: 'เสียงดังผิดปกติ' },
    { k: 'LEAK', ic: '💧', th: 'รั่ว (น้ำ / ลม / น้ำมัน)' },
    { k: 'HOT', ic: '🔥', th: 'ร้อนผิดปกติ' },
    { k: 'ELEC', ic: '⚡', th: 'ไฟฟ้า / เซนเซอร์' },
    { k: 'QUALITY', ic: '📦', th: 'ชิ้นงานเสีย / คุณภาพ' },
    { k: 'OTHER', ic: '✏️', th: 'อื่นๆ' }
  ];
  const symptomOf = (k) => symptoms.find((s) => s.k === k);

  // รูปบังคับของใบแจ้งซ่อม (ต้องตรงกับ requests_before_insert / transition_request ฝั่งฐานข้อมูล)
  const PHOTOS_BEFORE = 2;   // ผู้แจ้งแนบตอนแจ้งซ่อม
  const PHOTOS_AFTER = 2;    // ช่างแนบตอนกด "ซ่อมเสร็จ"

  return { defs, flow, transitions, d365Driven, priorities, requestTypes, roles, roleTones, statusGroups, groupOf, canDo, isOpen, flowIndex, ownerOf, waitsFor,
    PHOTOS_BEFORE, PHOTOS_AFTER, symptoms, symptomOf };
})();

// ข้อมูลกลางของระบบแผน PM (Preventive Maintenance): สถานะ, สิทธิ์, คำนวณวันครบกำหนด/สัปดาห์
// ใช้ร่วมกันโดย mockApi (จำลอง server) และหน้าจอ views/pm.js
window.MFN = window.MFN || {};

MFN.PM = (function () {
  // สถานะงาน PM แต่ละรอบ (Station)
  const status = {
    PLANNED:     { th: 'รอทำ',          tone: 'blue' },
    IN_PROGRESS: { th: 'กำลังทำ',        tone: 'amber' },
    DONE:        { th: 'รอตรวจรับ',      tone: 'violet' },
    VERIFIED:    { th: 'ตรวจรับแล้ว',    tone: 'green' },
    SKIPPED:     { th: 'ข้ามรอบ',        tone: 'gray' }
  };
  const flow = ['PLANNED', 'IN_PROGRESS', 'DONE', 'VERIFIED'];
  const flowOwner = { PLANNED: 'ระบบสร้างงาน', IN_PROGRESS: 'ช่างซ่อมบำรุง', DONE: 'ช่างซ่อมบำรุง', VERIFIED: 'หัวหน้างานซ่อมบำรุง' };
  const isOpen = (s) => ['PLANNED', 'IN_PROGRESS', 'DONE'].includes(s);
  const units = { day: 'วัน', week: 'สัปดาห์', month: 'เดือน', year: 'ปี' };
  const reasons = { calendar: 'ตามปฏิทิน', meter: 'ตามชั่วโมงเดินเครื่อง', manual: 'นอกรอบ' };

  // สิทธิ์ (ตรงกับฟังก์ชันในฐานข้อมูล pm_job_action / RLS)
  const roles = {
    view: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee', 'requester'],
    plan: ['admin', 'manager', 'supervisor'],
    work: ['admin', 'supervisor', 'technician'],
    verify: ['admin', 'manager', 'supervisor'],
    meter: ['admin', 'manager', 'supervisor', 'technician']
  };
  const can = (what, role) => (roles[what] || []).includes(role);

  // ---------- วันที่แบบ 'YYYY-MM-DD' (เวลาท้องถิ่น) ----------
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => ymd(new Date());
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  // เลื่อนวันตามรอบ (เดือน/ปี: วันที่ 31 → วันสุดท้ายของเดือน แบบเดียวกับ PostgreSQL)
  function step(s, n, unit) {
    if (unit === 'day') return addDays(s, n);
    if (unit === 'week') return addDays(s, 7 * n);
    const d = parse(s);
    const months = unit === 'month' ? n : 12 * n;
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    return ymd(d);
  }
  // วันถัดไป (หลัง s) ที่ตรงกับวันที่ประจำเดือนในรายการ — เดือนที่ไม่มีวันนั้น (เช่น 31) ใช้วันสุดท้ายของเดือน (ตรงกับ pm_next_by_days)
  function nextByDays(s, days) {
    const d0 = parse(s);
    for (let i = 0; i <= 24; i++) {
      const y = d0.getFullYear(), m = d0.getMonth() + i, last = new Date(y, m + 1, 0).getDate();
      const c = [...new Set(days.map((x) => Math.min(x, last)))].sort((a, b) => a - b).map((x) => ymd(new Date(y, m, x))).find((x) => x > s);
      if (c) return c;
    }
    return null;
  }
  const hasDays = (p) => Array.isArray(p.monthDays) && p.monthDays.length > 0;
  // วันครบกำหนดถัดไป: มีวันที่ประจำเดือน → วันถัดไปในรายการ · ไม่มี → เลื่อนตามรอบ (ตรงกับ pm_next_due)
  const nextDue = (p, s) => (hasDays(p) ? nextByDays(s, p.monthDays) : step(s, p.intervalValue, p.intervalUnit));
  // "5, 19" → [5, 19] (ไม่ถูกต้อง → null)
  function parseDays(txt) {
    const a = String(txt || '').split(/[\s,]+/).filter(Boolean).map(Number);
    if (!a.length) return [];
    if (a.some((x) => !Number.isInteger(x) || x < 1 || x > 31)) return null;
    return [...new Set(a)].sort((x, y) => x - y);
  }
  // สัปดาห์ ISO (สัปดาห์เริ่มวันจันทร์) → { year, week }
  function isoWeek(s) {
    const d = parse(s);
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3 - ((d.getDay() + 6) % 7));
    const w1 = new Date(t.getFullYear(), 0, 4);
    return { year: t.getFullYear(), week: 1 + Math.round(((t - w1) / 864e5 - 3 + ((w1.getDay() + 6) % 7)) / 7) };
  }
  const weeksInYear = (y) => isoWeek(`${y}-12-28`).week;

  // ข้อความรอบ เช่น "ทุก 1 เดือน · ทุก 500 ชม."
  function freqLabel(p) {
    const a = [];
    if (p.useCalendar) a.push(hasDays(p) ? `ทุกเดือน วันที่ ${p.monthDays.join(', ')}` : `ทุก ${p.intervalValue} ${units[p.intervalUnit]}`);
    if (p.useMeter) a.push(`ทุก ${fmtNum(p.meterInterval)} ชม.`);
    return a.join(' หรือ ');
  }
  const fmtNum = (v) => Number(v || 0).toLocaleString('th-TH', { maximumFractionDigits: 1 });

  // วันที่วางแผนไว้ (ยังไม่มีงาน) ระหว่าง from–to: เริ่มจากวันครบกำหนดถัดไปของแผน แล้วเลื่อนตามรอบ
  function projection(p, from, to, skipDates) {
    if (!p.active || !p.useCalendar || !p.nextDueDate) return [];
    const out = [];
    let d = p.nextDueDate, guard = 0;
    while (d <= to && guard++ < 600) {
      if (d >= from && !(skipDates && skipDates.has(d))) out.push(d);
      d = nextDue(p, d);
      if (!d) break;
    }
    return out;
  }
  // งานเกินกำหนด = ยังไม่ส่งตรวจรับ และเลยวันครบกำหนดแล้ว
  const isOverdue = (j) => ['PLANNED', 'IN_PROGRESS'].includes(j.status) && j.dueDate < today();
  // ทำตามแผน = ส่งผลภายใน GRACE วันหลังวันครบกำหนด
  const GRACE = 3;
  const doneDate = (j) => (j.doneAt ? ymd(new Date(j.doneAt)) : null);
  const onTime = (j) => ['DONE', 'VERIFIED'].includes(j.status) && doneDate(j) && daysBetween(j.dueDate, doneDate(j)) <= GRACE;
  // รูปแนบต่องาน PM (ต้องตรงกับ pm_job_action ฝั่งฐานข้อมูล): ส่งตรวจรับต้องมีอย่างน้อย MIN_PHOTOS รูป
  const MAX_PHOTOS = 2, MIN_PHOTOS = 1;

  // ชั่วโมงเดินเครื่องคงเหลือก่อนถึงรอบ
  const meterLeft = (p) => (p.useMeter ? p.meterAtLast + p.meterInterval - p.meterCurrent : null);

  // รายการ Checklist พื้นฐานสำหรับเริ่มต้น
  const TEMPLATE = [
    { text: 'ทำความสะอาดเครื่องจักรและบริเวณรอบเครื่อง', type: 'check' },
    { text: 'ตรวจเสียงและการสั่นสะเทือนผิดปกติ', type: 'check' },
    { text: 'ตรวจรอยรั่วของน้ำมัน / ลม / น้ำ', type: 'check' },
    { text: 'หล่อลื่นจุดหมุนและลูกปืนตามจุดที่กำหนด', type: 'check' },
    { text: 'ตรวจขันน็อตและสกรูยึดให้แน่น', type: 'check' },
    { text: 'ตรวจสายไฟ ขั้วต่อ และอุปกรณ์ความปลอดภัย', type: 'check' },
    { text: 'วัดกระแสมอเตอร์', type: 'value', unit: 'A', min: null, max: null },
    { text: 'วัดอุณหภูมิมอเตอร์/ลูกปืน', type: 'value', unit: '°C', min: null, max: 80 }
  ];

  return { status, flow, flowOwner, isOpen, units, reasons, roles, can, ymd, parse, today, addDays, daysBetween, step, nextByDays, hasDays, nextDue, parseDays,
    isoWeek, weeksInYear, freqLabel, fmtNum, projection, isOverdue, GRACE, MAX_PHOTOS, MIN_PHOTOS, doneDate, onTime, meterLeft, TEMPLATE };
})();

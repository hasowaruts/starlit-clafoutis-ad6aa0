// ตารางกะช่างซ่อมบำรุง: รหัสกะ เวลา สิทธิ์ และการหมุนกะตามรูปแบบรอบ — ใช้ร่วมกันทั้งหน้าจอและ mockApi
// กฎต้องตรงกับ shift_roster / shift_set / shift_staff_save ในฐานข้อมูล (supabase/schema.sql หัวข้อ 29)
MFN.SHIFT = (function () {
  const codes = {
    D: { th: 'กะเช้า', short: 'เช้า', mark: 'ช', time: '08:00–17:00', tone: 'day' },
    N: { th: 'กะดึก', short: 'ดึก', mark: 'ด', time: '20:00–05:00', tone: 'night' },
    O: { th: 'หยุด', short: 'หยุด', mark: 'ห', time: '', tone: 'off' }
  };
  const roles = {
    view: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee'],
    edit: ['supervisor', 'manager', 'admin']
  };
  const can = (what, role) => (roles[what] || []).includes(role);
  const parse = (s) => new Date(s + 'T00:00:00');
  const dayDiff = (a, b) => Math.round((parse(a) - parse(b)) / 864e5);
  // กะจากรูปแบบรอบ: cycle[(วัน − anchor) mod ความยาวรอบ]
  function gen(cycle, anchor, day) {
    const n = cycle.length; if (!n) return 'D';
    return cycle[((dayDiff(day, anchor) % n) + n) % n];
  }
  // กะที่ใช้จริงของแถวจาก shift_roster: ลา > กะ (หยุดบริษัทแสดงแยกในหน้าจอ)
  const state = (r) => (r.leave ? 'L' : r.shift);
  const cycleText = (c) => (Array.isArray(c) ? c.join('') : String(c || ''));
  return { codes, roles, can, gen, state, cycleText, dayDiff };
})();

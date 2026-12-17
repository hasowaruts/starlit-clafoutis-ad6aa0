// ระบบ Project Management: ประเภท สถานะ ขั้นตอนมาตรฐาน สิทธิ์ และการคำนวณ (% ความคืบหน้า แผน vs จริง, งบประมาณ)
// สิทธิ์ต้องตรงกับ RLS ของตาราง projects / project_finance (supabase/schema.sql หัวข้อ "ระบบ Project Management")
MFN.PRJ = (function () {
  const types = {
    NEW_MACHINE: 'สร้างเครื่องจักรใหม่', IMPROVE: 'ปรับปรุง / ดัดแปลงเครื่องจักร', INSTALL: 'ติดตั้ง / ย้ายเครื่องจักร',
    OVERHAUL: 'Overhaul / ซ่อมใหญ่', UTILITY: 'ระบบสาธารณูปโภค (Utility)', SAFETY: 'ความปลอดภัย / สิ่งแวดล้อม', OTHER: 'อื่นๆ'
  };
  const status = {
    ACTIVE: { th: 'กำลังดำเนินการ', tone: 'blue' }, ON_HOLD: { th: 'ระงับชั่วคราว', tone: 'amber' },
    DONE: { th: 'เสร็จสิ้น', tone: 'green' }, CANCELLED: { th: 'ยกเลิก', tone: 'gray' }
  };
  // สุขภาพของกำหนดการ (คำนวณจากขั้นตอน) — ใช้กับโครงการที่กำลังดำเนินการ
  const health = {
    ON_TRACK: { th: 'ตามแผน', tone: 'green' }, AT_RISK: { th: 'เสี่ยงล่าช้า', tone: 'amber' }, LATE: { th: 'ล่าช้า', tone: 'red' },
    NOT_STARTED: { th: 'ยังไม่ถึงกำหนดเริ่ม', tone: 'gray' }, NO_PLAN: { th: 'ยังไม่ได้วางแผน', tone: 'gray' }
  };
  const priorities = { HIGH: { th: 'สูง', tone: 'red' }, NORMAL: { th: 'ปกติ', tone: 'blue' }, LOW: { th: 'ต่ำ', tone: 'gray' } };
  // ขั้นตอนมาตรฐาน [ชื่อ, น้ำหนัก %] — แต่ละโครงการเพิ่ม/ลบ/แก้ชื่อ/แก้น้ำหนักได้
  const DEFAULT_STAGES = [
    ['เสนอโครงการ', 5], ['อนุมัติโครงการ', 5], ['ออกแบบ / จัดทำ Spec. & TOR', 15], ['จัดซื้อ / ว่าจ้างผู้รับเหมา', 10],
    ['สร้าง / ติดตั้ง', 40], ['ทดสอบ (FAT / SAT)', 15], ['ส่งมอบ / ฝึกอบรม', 5], ['ปิดโครงการ', 5]
  ];
  const payStatus = {
    PLANNED: { th: 'รอถึงกำหนด', tone: 'gray' }, DUE: { th: 'ถึงกำหนดจ่าย', tone: 'amber' }, OVERDUE: { th: 'เลยกำหนดจ่าย', tone: 'red' },
    INVOICED: { th: 'วางบิลแล้ว', tone: 'cyan' }, PAID: { th: 'จ่ายแล้ว', tone: 'green' }
  };
  const docKinds = { SPEC: 'Spec. เครื่องจักร', TOR: 'TOR', MOU: 'MOU / สัญญา', DRAWING: 'แบบ / Drawing', REPORT: 'รายงาน / ผลทดสอบ', OTHER: 'อื่นๆ' };
  const roles = {
    view: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee'],
    create: ['admin', 'manager', 'supervisor', 'engineer'],
    finance: ['admin', 'manager', 'supervisor']
  };
  const MAX_PHOTOS = 3;
  const MAX_DOC_MB = 10;

  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => ymd(new Date());
  const parse = (s) => new Date(s + 'T00:00:00');
  const days = (a, b) => Math.round((parse(b) - parse(a)) / 864e5); // b − a (วัน)
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

  const newStages = () => DEFAULT_STAGES.map(([name, weight]) => ({ id: uid(), name, weight, planStart: '', planEnd: '', actStart: '', actEnd: '', pct: 0, note: '' }));
  // % ที่ทำได้ของขั้นตอน (ใส่วันเสร็จจริงแล้ว = 100%)
  const stagePct = (s) => (s.actEnd ? 100 : Math.max(0, Math.min(100, num(s.pct))));
  const weightSum = (st) => st.reduce((a, s) => a + Math.max(0, num(s.weight)), 0);
  // % ตามแผน ณ วันที่ — ขั้นตอนเดินเป็นเส้นตรงระหว่างวันเริ่ม–วันเสร็จตามแผน
  function planPctAt(stages, date) {
    const W = weightSum(stages); if (!W) return 0;
    let done = 0;
    for (const s of stages) {
      if (!s.planStart || !s.planEnd) continue;
      const len = days(s.planStart, s.planEnd) + 1;
      const f = date < s.planStart ? 0 : date >= s.planEnd ? 1 : (days(s.planStart, date) + 1) / len;
      done += Math.max(0, num(s.weight)) * f;
    }
    return Math.round((done / W) * 1000) / 10;
  }
  function actualPct(stages) {
    const W = weightSum(stages); if (!W) return 0;
    return Math.round((stages.reduce((a, s) => a + Math.max(0, num(s.weight)) * stagePct(s), 0) / W) * 10) / 10;
  }
  // ช่วงเวลาทั้งโครงการ (ตามแผน / จริง)
  function span(stages) {
    const ps = stages.map((s) => s.planStart).filter(Boolean).sort(), pe = stages.map((s) => s.planEnd).filter(Boolean).sort();
    const as = stages.map((s) => s.actStart).filter(Boolean).sort(), ae = stages.map((s) => s.actEnd).filter(Boolean).sort();
    const allDone = stages.length && stages.every((s) => s.actEnd);
    return { planStart: ps[0] || '', planEnd: pe[pe.length - 1] || '', actStart: as[0] || '', actEnd: allDone ? ae[ae.length - 1] : '' };
  }
  // ขั้นตอนปัจจุบัน = ขั้นแรกที่ยังไม่เสร็จ
  const currentStage = (stages) => stages.find((s) => stagePct(s) < 100) || null;
  // ล่าช้ากี่วัน: เสร็จแล้ว = วันเสร็จจริง − วันเสร็จตามแผน · ยังไม่เสร็จและเลยกำหนด = วันนี้ − วันเสร็จตามแผน
  function stageDelay(s, t) {
    if (!s.planEnd) return null;
    if (s.actEnd) return days(s.planEnd, s.actEnd);
    const d = days(s.planEnd, t || today());
    return d > 0 ? d : null;
  }
  const stageState = (s, t) => {
    t = t || today();
    if (stagePct(s) >= 100) return (stageDelay(s, t) || 0) > 0 ? 'DONE_LATE' : 'DONE';
    if (s.planEnd && t > s.planEnd) return 'LATE';
    if (s.actStart || num(s.pct) > 0) return 'DOING';
    if (s.planStart && t >= s.planStart) return 'SHOULD_START';
    return 'WAIT';
  };
  const stageStates = {
    DONE: { th: 'เสร็จแล้ว', tone: 'green' }, DONE_LATE: { th: 'เสร็จแล้ว (ช้ากว่าแผน)', tone: 'amber' }, LATE: { th: 'เลยกำหนด', tone: 'red' },
    DOING: { th: 'กำลังทำ', tone: 'blue' }, SHOULD_START: { th: 'ถึงกำหนดเริ่มแล้ว', tone: 'amber' }, WAIT: { th: 'รอดำเนินการ', tone: 'gray' }
  };
  // สุขภาพของโครงการ: มีขั้นตอนเลยกำหนด = ล่าช้า · ทำได้น้อยกว่าแผนเกิน 10% = เสี่ยง
  function healthOf(p, t) {
    t = t || today();
    const st = p.stages || [];
    if (!st.some((s) => s.planStart && s.planEnd)) return 'NO_PLAN';
    if (st.some((s) => stageState(s, t) === 'LATE')) return 'LATE';
    const sp = span(st);
    if (sp.planStart && t < sp.planStart && !sp.actStart) return 'NOT_STARTED';
    return actualPct(st) + 10 < planPctAt(st, t) ? 'AT_RISK' : 'ON_TRACK';
  }
  // สรุปของโครงการ (ใช้ทั้งรายการและ Dashboard)
  function summary(p, t) {
    t = t || today();
    const st = p.stages || [];
    const sp = span(st);
    return {
      plan: planPctAt(st, t), actual: actualPct(st), span: sp, current: currentStage(st),
      health: ['ACTIVE'].includes(p.status) ? healthOf(p, t) : null,
      endDelay: sp.planEnd ? (sp.actEnd ? days(sp.planEnd, sp.actEnd) : t > sp.planEnd ? days(sp.planEnd, t) : null) : null
    };
  }

  // ---------- งบประมาณ ----------
  // ถึงกำหนดจ่าย: ยังไม่จ่าย และวันที่ตามแผน ≤ วันนี้ + 30 วัน (เลยวันนี้แล้ว = เลยกำหนด)
  function payState(x, t) {
    t = t || today();
    if (x.status === 'PAID' || x.paidDate) return 'PAID';
    if (x.status === 'INVOICED') return x.planDate && x.planDate < t ? 'OVERDUE' : 'INVOICED';
    if (x.planDate && x.planDate < t) return 'OVERDUE';
    if (x.planDate && days(t, x.planDate) <= 30) return 'DUE';
    return 'PLANNED';
  }
  function money(f) {
    if (!f) return null;
    const pays = f.payments || [], costs = f.costs || [];
    const paid = pays.filter((x) => payState(x) === 'PAID').reduce((a, x) => a + num(x.amount), 0);
    const payPlan = pays.reduce((a, x) => a + num(x.amount), 0);
    const otherPlan = costs.reduce((a, x) => a + num(x.plan), 0), otherAct = costs.reduce((a, x) => a + num(x.actual), 0);
    const planCost = num(f.contractValue) + otherPlan, actual = paid + otherAct;
    return { budget: num(f.budget), contract: num(f.contractValue), payPlan, paid, otherPlan, otherAct, planCost, actual,
      remain: num(f.budget) - actual, overBudget: planCost > num(f.budget) && num(f.budget) > 0, payGap: num(f.contractValue) - payPlan };
  }

  // ---------- อ่าน PDF → แยกหัวข้อเป็นข้อๆ อัตโนมัติ ----------
  // ใช้ pdf.js อ่านข้อความในเครื่อง (ไม่ส่งไฟล์ไปที่อื่น) — PDF ที่เป็นภาพสแกนจะไม่มีข้อความให้อ่าน
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  async function pdfLines(data) {
    await MFN.STOCK.loadScript(PDFJS + 'pdf.min.js');
    const lib = window.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
    const doc = await lib.getDocument({ data }).promise;
    const pages = [];
    for (let n = 1; n <= Math.min(doc.numPages, 60); n++) {
      const items = (await (await doc.getPage(n)).getTextContent()).items.filter((it) => it.str && it.str.trim());
      // รวมข้อความที่อยู่แนวเดียวกัน (y ใกล้กัน) เป็น 1 บรรทัด เรียงจากบนลงล่าง ซ้ายไปขวา
      const rows = [];
      items.forEach((it) => {
        const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || 10;
        let r = rows.find((q) => Math.abs(q.y - y) <= Math.max(2, h * 0.35));
        if (!r) { r = { y, h, parts: [] }; rows.push(r); }
        r.parts.push({ x, w: it.width || 0, s: it.str });
      });
      rows.sort((a, b) => b.y - a.y);
      pages.push(rows.map((r) => {
        r.parts.sort((a, b) => a.x - b.x);
        let out = '', end = null;
        r.parts.forEach((p) => { out += (end != null && p.x - end > r.h * 0.25 ? ' ' : '') + p.s; end = p.x + p.w; });
        return fixThai(out.replace(/\s+/g, ' ').trim());
      }).filter(Boolean));
    }
    // ตัดหัว/ท้ายกระดาษที่ซ้ำทุกหน้า และเลขหน้า
    const seen = new Map();
    pages.forEach((ls) => new Set(ls).forEach((l) => seen.set(l, (seen.get(l) || 0) + 1)));
    const repeated = (l) => pages.length >= 3 && seen.get(l) >= Math.ceil(pages.length * 0.6);
    return pages.flat().filter((l) => !repeated(l) && !/^(หน้า|page)?\s*\d+\s*(\/|of|จาก)?\s*\d*$/i.test(l));
  }
  // ซ่อมภาษาไทยที่ pdf.js อ่านเพี้ยน: "ํา" → "ำ" · วรรณยุกต์ที่ซ้อนบนสระบน (อ่านได้เป็น \u0000) → เดาว่าเป็น ่ ้ ๊ ๋
  // เดาจากคำที่พบบ่อยก่อน แล้วจึงใช้ตัวตัดคำภาษาไทยของ browser (เลือกตัวที่ได้คำในพจนานุกรมมากที่สุด)
  const TONE = ['่', '้', '๊', '๋'];
  const KNOWN = ('ที่ เครื่อง ทั่ว เนื่อง ชั่ว เมื่อ เพื่อ ซึ่ง ชื่อ ยื่น ลื่น มั่น ถี่ ดื่ม สี่ อื่น คลื่น รั่ว ตื่น พี่ บื่อ ปั่น หมั่น สั่ง ยั่ง ทั่ง ฝั่ง นั่ง ตั่ง ชิ่ง วิ่ง จี่ ลี่ ขี่ มี่ หนี่ ชี่ ปี่ ผื่น หื่น ทื่อ ซื่อ ครั่ง ' +
    'ชิ้น ทั้ง ตั้ง นั้น นี้ ขึ้น พื้น สิ้น เนื้อ ปิ้ง กั้น สั้น ครั้ง อื้อ ลิ้น ทิ้ง ปั้ม ปั้น หั้น จึ้ง ยิ้ม ลิ้ม จิ้ม ดิ้น ปลื้ม ซื้อ ยื้อ รื้อ ดื้อ ลื้อ คั้น ดั้ง ยั้ง ฟื้น บึ้ง ถึ้ง กั๊ก จิ๊ก ตั๊ก เจี๊ยบ ติ๊ก').split(' ').filter(Boolean);
  let SEG = null;
  const segScore = (s) => {
    try { SEG = SEG || new Intl.Segmenter('th', { granularity: 'word' }); } catch (e) { return 0; }
    let n = 0; for (const x of SEG.segment(s)) if (x.isWordLike) n += x.segment.length === 1 ? 3 : 1;
    return n;
  };
  function fixThai(line) {
    let s = line.replace(/ํ([่-๋]?)า/g, '$1ำ'); // ํ + (วรรณยุกต์) + า → (วรรณยุกต์) + ำ
    let i;
    while ((i = s.search(/[\u0000�]/)) >= 0) {
      const at = (c) => s.slice(0, i) + c + s.slice(i + 1);
      const win = (t) => t.slice(Math.max(0, i - 10), i + 11).replace(/[\u0000�]/g, TONE[0]);
      const hits = TONE.filter((c) => KNOWN.some((w) => { const t = at(c), k = t.indexOf(w, Math.max(0, i - w.length)); return k >= 0 && k <= i && k + w.length > i; }));
      let best = hits.length === 1 ? hits[0] : null;
      if (!best) {
        let bs = Infinity;
        (hits.length ? hits : TONE).forEach((c, n) => { const sc = segScore(win(at(c))) + n * 0.2; if (sc < bs) { bs = sc; best = c; } });
      }
      s = at(best);
    }
    return s;
  }
  // เลขข้อ/สัญลักษณ์หัวข้อ → ระดับ (1 = หัวข้อใหญ่)
  const MARKS = [
    [/^(\d{1,2}(?:\.\d{1,2})+\.?)\s+(.+)$/, (m) => Math.min(4, m.split('.').filter(Boolean).length)],       // 1.1 / 1.1.1
    [/^(\d{1,2}[.)])\s*(\D.*)$/, () => 1],                                                        // 1. / 1)
    [/^(\(\d{1,2}\))\s*(.+)$/, () => 2],                                                          // (1)
    [/^([ก-ฮ][.)])\s+(.+)$/, () => 2],                                                            // ก.
    [/^([a-zA-Z][.)])\s+(.+)$/, () => 2],                                                         // a)
    [/^((?:ข้อ|ข้อที่)\s*\d+[.:]?)\s*(.+)$/, () => 1],                                            // ข้อ 1
    [/^([•●○▪■□◆◇►➢➤✓✔\-–*])\s*(.+)$/, null]                                                       // • -
  ];
  function outline(lines) {
    const items = [];
    let level = 1;
    lines.forEach((raw) => {
      const l = raw.trim();
      if (!l) return;
      for (const [re, lv] of MARKS) {
        const m = l.match(re);
        if (!m) continue;
        const isBullet = !lv;
        const lev = isBullet ? Math.min(4, (items.length ? level : 0) + 1) : lv(m[1]);
        if (!isBullet) level = lev;
        items.push({ level: lev, mark: isBullet ? '•' : m[1], text: m[2].trim() });
        return;
      }
      // หัวข้อ: ข้อความ "ชื่อ : ค่า" ก็นับเป็น 1 ข้อ
      const kv = l.match(/^([^:：]{2,40}?)\s*[:：]\s*(.+)$/);
      if (kv && !/^https?$/i.test(kv[1])) { items.push({ level: Math.min(4, level + (items.length ? 1 : 0)), mark: '•', text: kv[1].trim() + ': ' + kv[2].trim() }); return; }
      // บรรทัดต่อเนื่องของข้อก่อนหน้า (ข้อความยาวที่ขึ้นบรรทัดใหม่)
      if (items.length) items[items.length - 1].text += (/[ก-๙]$/.test(items[items.length - 1].text) && /^[ก-๙]/.test(l) ? '' : ' ') + l;
      else items.push({ level: 1, mark: '', text: l, intro: true });
    });
    const real = items.filter((x) => !x.intro);
    // ไม่พบเลขข้อเลย → แยกตามบรรทัด
    if (real.length < 3) return { items: lines.filter((l) => l.trim()).map((t) => ({ level: 1, mark: '•', text: t.trim() })), byLine: true };
    return { items, byLine: false };
  }
  // แปลงเป็นข้อความ (ย่อหน้าตามระดับ) สำหรับช่อง Spec. / เงื่อนไข
  const outlineText = (items) => items.map((x) => '   '.repeat(Math.max(0, x.level - 1)) + (x.intro ? '' : (x.mark || '•') + ' ') + x.text).join('\n');

  // ---------- สิทธิ์ (หน้าจอใช้ซ่อน/แสดงปุ่ม — ฐานข้อมูลตรวจซ้ำเสมอ) ----------
  // people: Map ของ id → { userId } (โหมด Supabase id = uuid ของ profile, โหมดจำลอง id = userId)
  const isMe = (id, user, people) => !!id && !!user && (id === user.userId || (people && people.get(id) || {}).userId === user.userId);
  const canCreate = (user) => !!user && roles.create.includes(user.role);
  const canEdit = (p, user, people) => !!user && (['admin', 'manager'].includes(user.role)
    || (['engineer', 'supervisor'].includes(user.role) && (isMe(p.ownerId, user, people) || isMe(p.createdBy, user, people))));
  const canSeeMoney = (user) => !!user && roles.finance.includes(user.role);
  const canEditMoney = (p, user, people) => !!user && (['admin', 'manager'].includes(user.role)
    || (user.role === 'supervisor' && (isMe(p.ownerId, user, people) || isMe(p.createdBy, user, people))));
  // ลบโครงการ: ผู้จัดการฝ่าย (admin) เท่านั้น · คนอื่นที่แก้ไขโครงการได้ → ส่งคำขอลบให้ admin อนุมัติ
  const canDelete = (user) => !!user && user.role === 'admin';
  const canRequestDelete = (p, user, people) => !!user && user.role !== 'admin' && canEdit(p, user, people);

  return { types, status, health, priorities, DEFAULT_STAGES, payStatus, docKinds, roles, MAX_PHOTOS, MAX_DOC_MB, ymd, today, parse, days, uid, num,
    newStages, stagePct, planPctAt, actualPct, span, currentStage, stageDelay, stageState, stageStates, healthOf, summary, payState, money, pdfLines, outline, outlineText,
    canCreate, canEdit, canSeeMoney, canEditMoney, canDelete, canRequestDelete };
})();

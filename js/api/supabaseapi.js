// เชื่อมต่อ Supabase (ฐานข้อมูลจริง) — ใช้เมื่อ APP_CONFIG.mode = 'supabase'
// ใช้ interface เดียวกับ mockApi.js / apiClient.js หน้าจอจึงไม่ต้องแก้
// ความปลอดภัยอยู่ที่ Row Level Security ในฐานข้อมูล (supabase/schema.sql) — anon key เปิดเผยได้
window.MFN = window.MFN || {};

MFN.SupabaseApi = function (cfg) {
  if (!window.supabase || !window.supabase.createClient) {
    throw new Error('โหลด Supabase client ไม่สำเร็จ — ตรวจสอบการเชื่อมต่ออินเทอร์เน็ต');
  }
  // เปิดจากลิงก์รีเซ็ตรหัสผ่านในอีเมล (#access_token=...&type=recovery) → ต้องให้ตั้งรหัสผ่านใหม่
  if (/type=recovery/.test(location.hash)) MFN.state.recovery = true;

  // ---------- กันปุ่มเข้าสู่ระบบค้าง (ล้างข้อมูลที่ค้างเองอัตโนมัติ) ----------
  // เคยเจอ (Firefox 29/10/2026): ข้อมูล session เก่าที่ค้างในเบราว์เซอร์ทำให้กดเข้าสู่ระบบแล้วไม่มีคำขอส่งออกไปเลย
  // แก้ด้วยมือได้โดยล้างข้อมูลไซต์ — โค้ดส่วนนี้ทำแทนให้อัตโนมัติ
  const AUTH_KEY = 'mfn.supabase.auth';
  const RESET_FLAG = 'mfn.authReset';
  const AUTH_WATCHDOG_MS = 25000;   // เข้าสู่ระบบนานเกินนี้ = ค้าง → ล้างข้อมูลแล้วโหลดหน้าใหม่
  // ลบ session ที่เก็บไว้ในเบราว์เซอร์ (เฉพาะของระบบนี้ ไม่แตะบัญชีบน server)
  function clearStoredAuth() {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.indexOf(AUTH_KEY) === 0 || /^sb-.+-auth-token/.test(k))) keys.push(k);
      }
      keys.forEach((k) => localStorage.removeItem(k));
    } catch (e) { /* ไม่มี storage */ }
  }
  function withTimeout(promise, ms) {
    let t;
    const timeout = new Promise((_, reject) => {
      t = setTimeout(() => { const e = new Error('AUTH_TIMEOUT'); e.code = 'AUTH_TIMEOUT'; reject(e); }, ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
  }
  // ทางสุดท้าย: ล้างข้อมูลที่ค้าง แล้วโหลดหน้าใหม่ (หน้าเข้าสู่ระบบจะแจ้งผู้ใช้ให้เข้าอีกครั้ง)
  function resetStuckAuth() {
    clearStoredAuth();
    try { sessionStorage.setItem(RESET_FLAG, '1'); } catch (e) { /* ไม่บังคับ */ }
    location.reload();
    return new Promise(() => {});   // รอหน้าโหลดใหม่ ไม่ต้องทำอะไรต่อ
  }

  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: AUTH_KEY }
  });
  sb.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') { MFN.state.recovery = true; if (MFN.app) setTimeout(MFN.app.route, 0); }
  });
  const REQ_SELECT = '*, request_history(status, at, by, comment, source)';
  // หน้ารายการ/ภาพรวม/รายงาน ไม่ต้องใช้รูป — ไม่ดึงคอลัมน์ attachments เพื่อลดข้อมูลที่ส่ง
  const REQ_LIST_SELECT = 'id, number, title, description, asset_id, type, priority, reporter, reporter_id, department, contact, status, ' +
    'd365_request_id, d365_work_order_id, technician_id, sync_state, last_change_source, created_at, updated_at, contact_name, ' +
    'contact_department, asset_other_name, asset_other_location, asset_other_zone, type_other, machine_down, down_at, up_at, ' +
    'downtime_edited_by, downtime_edited_at, channel, symptom, request_history(status, at, by, comment, source)';
  const PM_JOB_LIST_SELECT = 'id, number, plan_id, due_date, due_reason, status, technician_id, checklist, results, note, meter_at_done, ' +
    'request_id, started_at, done_at, done_by, verified_at, verified_by, log, created_at, updated_at';
  const BUCKET = 'attachments';
  let channel = null, adminChannel = null;

  // ---------- แปลงข้อมูลระหว่างฐานข้อมูล (snake_case) กับหน้าจอ (camelCase) ----------
  const fromProfile = (p) => p && ({
    userId: p.user_id, name: p.name, departmentCode: p.department_code, role: p.role, active: p.active, email: p.email || '',
    mustChangePassword: p.must_change_password, createdAt: p.created_at, lastLoginAt: p.last_login_at,
    canViewProduction: !!p.can_view_production, canViewSim: !!p.can_view_sim
  });
  const fromSignup = (r) => ({
    id: r.id, name: r.name, email: r.email, departmentCode: r.department_code, note: r.note || '',
    status: r.status, createdAt: r.created_at
  });
  const fromReq = (r) => ({
    id: r.id, number: r.number, title: r.title, description: r.description, assetId: r.asset_id,
    type: r.type, priority: r.priority, reporter: r.reporter, reporterId: r.reporter_id, department: r.department,
    createdAt: r.created_at, updatedAt: r.updated_at, status: r.status,
    d365RequestId: r.d365_request_id, d365WorkOrderId: r.d365_work_order_id, technicianId: r.technician_id,
    syncState: r.sync_state, attachments: r.attachments || [], afterAttachments: r.after_attachments || [],
    contactName: r.contact_name || '', contactDepartment: r.contact_department || '', contact: r.contact || '',
    assetOtherName: r.asset_other_name || '', assetOtherLocation: r.asset_other_location || '', assetOtherZone: r.asset_other_zone || '',
    typeOther: r.type_other || '',
    machineDown: !!r.machine_down, downAt: r.down_at || null, upAt: r.up_at || null,
    downtimeEditedBy: r.downtime_edited_by || '', downtimeEditedAt: r.downtime_edited_at || null,
    channel: r.channel || 'form', symptom: r.symptom || '',
    history: (r.request_history || []).slice().sort((a, b) => a.at.localeCompare(b.at))
      .map((h) => ({ status: h.status, at: h.at, by: h.by, comment: h.comment || '', source: h.source }))
  });

  // ---------- แผน PM ----------
  const num = (v) => (v == null ? null : Number(v));
  const fromPlan = (r) => ({
    id: r.id, title: r.title, assetId: r.asset_id, assetOtherName: r.asset_other_name || '',
    assetOtherLocation: r.asset_other_location || '', assetOtherZone: r.asset_other_zone || '',
    useCalendar: r.use_calendar, intervalValue: r.interval_value, intervalUnit: r.interval_unit, nextDueDate: r.next_due_date,
    monthDays: r.month_days || [], useMeter: r.use_meter, meterInterval: num(r.meter_interval), meterCurrent: num(r.meter_current) || 0,
    meterAtLast: num(r.meter_at_last) || 0, meterReadAt: r.meter_read_at, technicianId: r.technician_id,
    estMinutes: r.est_minutes, checklist: r.checklist || [], notes: r.notes || '', active: r.active,
    lastDoneDate: r.last_done_date, createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at
  });
  const toPlan = (p) => ({
    title: String(p.title || '').trim(), asset_id: p.assetId || null, asset_other_name: p.assetOtherName || null,
    asset_other_location: p.assetOtherLocation || null, asset_other_zone: p.assetOtherZone || null,
    use_calendar: !!p.useCalendar, interval_value: p.useCalendar ? Number(p.intervalValue) : null,
    interval_unit: p.useCalendar ? p.intervalUnit : null, next_due_date: p.useCalendar ? p.nextDueDate : null,
    month_days: p.useCalendar && p.monthDays && p.monthDays.length ? p.monthDays : null,
    use_meter: !!p.useMeter, meter_interval: p.useMeter ? Number(p.meterInterval) : null,
    meter_current: p.useMeter ? Number(p.meterCurrent || 0) : 0, meter_at_last: p.useMeter ? Number(p.meterAtLast || 0) : 0,
    technician_id: p.technicianId || null, est_minutes: p.estMinutes ? Number(p.estMinutes) : null,
    checklist: p.checklist || [], notes: p.notes || null, active: p.active !== false
  });
  const hm = (t) => (t ? String(t).slice(0, 5) : null);
  // โครงการ (projects) ↔ หน้าจอ
  const fromProject = (r) => ({
    id: r.id, code: r.code, year: r.year, name: r.name, type: r.type, status: r.status, priority: r.priority,
    description: r.description || '', objective: r.objective || '', location: r.location || '', machine: r.machine || '',
    ownerId: r.owner_id, ownerName: r.owner_name || '', team: r.team || [], contractor: r.contractor || {},
    specText: r.spec_text || '', termsText: r.terms_text || '', docs: r.docs || [], photos: r.photos || [], stages: r.stages || [], updates: r.updates || [],
    deleteRequest: r.delete_request || null, startDate: r.start_date, endDate: r.end_date, createdBy: r.created_by, createdByName: r.created_by_name || '', createdAt: r.created_at, updatedAt: r.updated_at
  });
  const toProject = (p) => ({
    year: p.year, name: p.name, type: p.type, status: p.status, priority: p.priority, description: p.description || '', objective: p.objective || '',
    location: p.location || '', machine: p.machine || '', owner_id: p.ownerId || null, owner_name: p.ownerName || '', team: p.team || [], contractor: p.contractor || {},
    spec_text: p.specText || '', terms_text: p.termsText || '', docs: p.docs || [], photos: p.photos || [], stages: p.stages || [], updates: p.updates || [],
    delete_request: p.deleteRequest || null, start_date: p.startDate || null, end_date: p.endDate || null
  });
  const fromFinance = (f) => ({ budget: num(f.budget), contractValue: num(f.contract_value), costs: f.costs || [], payments: f.payments || [],
    updatedAt: f.updated_at, updatedByName: f.updated_by_name || '' });
  const fromOt = (r) => ({
    id: r.id, number: r.number, employeeUserId: r.employee_user_id, employeeName: r.employee_name, employeeRole: r.employee_role,
    otDate: r.ot_date, startTime: hm(r.start_time), endTime: hm(r.end_time), breakMin: r.break_min, planHours: num(r.plan_hours),
    dayType: r.day_type, category: r.category, categoryOther: r.category_other || '', detail: r.detail, status: r.status,
    actualStart: hm(r.actual_start), actualEnd: hm(r.actual_end), actualBreak: r.actual_break, actualHours: num(r.actual_hours),
    noShowReason: r.no_show_reason || '', confirmedBy: r.confirmed_by || '', confirmedAt: r.confirmed_at,
    log: r.log || [], createdAt: r.created_at, updatedAt: r.updated_at
  });
  const fromRepair = (r) => ({
    id: r.id, number: r.number, assetId: r.asset_id, workDate: r.work_date, title: r.title, detail: r.detail || '',
    requestId: r.request_id, pmJobId: r.pm_job_id, status: r.status, photoBefore: r.photo_before, photoAfter: r.photo_after,
    createdById: r.created_by_user_id, createdByName: r.created_by_name || '', createdByRole: r.created_by_role, returnNote: r.return_note || '',
    approvedAt: r.approved_at, log: r.log || [], createdAt: r.created_at, updatedAt: r.updated_at,
    parts: (r.repair_parts || []).sort((a, b) => a.line - b.line).map((x) => ({ id: x.id, line: x.line, action: x.action, stockItemId: x.stock_item_id,
      partName: x.part_name, partModel: x.part_model || '', qty: num(x.qty), unit: x.unit || '', fromStock: x.from_stock, nextMonths: x.next_months,
      note: x.note || '', stockMoveId: x.stock_move_id }))
  });
  const fromRepairCost = (c) => ({ partsCost: num(c.parts_cost), laborCost: num(c.labor_cost), outsideCost: num(c.outside_cost), vendor: c.vendor || '',
    note: c.note || '', updatedBy: c.updated_by || '', updatedAt: c.updated_at });
  const fromPartSchedule = (s) => ({ id: s.id, assetId: s.asset_id, stockItemId: s.stock_item_id, partName: s.part_name, partModel: s.part_model || '',
    qty: num(s.qty), unit: s.unit || '', intervalMonths: s.interval_months, lastDate: s.last_date, dueDate: s.due_date, status: s.status,
    sourceRecordId: s.source_record_id, doneRecordId: s.done_record_id, note: s.note || '', updatedAt: s.updated_at });
  const fromLeave = (r) => ({
    id: r.id, number: r.number, employeeUserId: r.employee_user_id, employeeName: r.employee_name, employeeRole: r.employee_role,
    leaveType: r.leave_type, typeOther: r.type_other || '', startDate: r.start_date, endDate: r.end_date, part: r.part, days: num(r.days),
    reason: r.reason, attachments: r.attachments || [], status: r.status, log: r.log || [], createdAt: r.created_at, updatedAt: r.updated_at
  });
  const fromStock = (r) => ({
    id: r.id, code: r.code, d365Item: r.d365_item || '', category: r.category, seq: r.src_seq, name: r.name, model: r.model || '', brand: r.brand || '',
    unit: r.unit, qty: num(r.qty), counted: r.counted, minQty: num(r.min_qty), reorderQty: num(r.reorder_qty), location: r.location || '',
    imagePath: r.image_path || '', note: r.note || '', active: r.active, orderStatus: r.order_status, orderRef: r.order_ref || '',
    orderQty: num(r.order_qty), orderedAt: r.ordered_at, orderedBy: r.ordered_by || '', updatedAt: r.updated_at
  });
  const fromMove = (r) => ({
    id: r.id, itemId: r.item_id, kind: r.kind, qtyChange: num(r.qty_change), qtyAfter: num(r.qty_after), refType: r.ref_type || '', refId: r.ref_id || '',
    refLabel: r.ref_label || '', note: r.note || '', byName: r.by_name, byRole: r.by_role || '', at: r.at,
    ackStatus: r.ack_status || '', ackBy: r.ack_by || '', ackAt: r.ack_at,
    itemCode: r.stock_items ? r.stock_items.code : '', itemName: r.stock_items ? r.stock_items.name : '', unit: r.stock_items ? r.stock_items.unit : ''
  });
  const fromJob = (r) => ({
    id: r.id, number: r.number, planId: r.plan_id, dueDate: r.due_date, dueReason: r.due_reason, status: r.status,
    technicianId: r.technician_id, checklist: r.checklist || [], results: r.results || [], note: r.note || '',
    attachments: r.attachments || [], meterAtDone: num(r.meter_at_done), requestId: r.request_id,
    startedAt: r.started_at, doneAt: r.done_at, doneBy: r.done_by || '', verifiedAt: r.verified_at, verifiedBy: r.verified_by || '',
    log: r.log || [], createdAt: r.created_at, updatedAt: r.updated_at
  });

  // แปลงข้อผิดพลาดของ Supabase เป็นข้อความภาษาไทยที่อ่านเข้าใจ
  function fail(error) {
    const msg = (error && (error.message || error.error_description)) || String(error);
    if (/Invalid login credentials/i.test(msg)) throw new Error('User ID/อีเมล หรือรหัสผ่านไม่ถูกต้อง');
    if (/banned/i.test(msg)) throw new Error('บัญชียังรอการอนุมัติ หรือถูกปิดการใช้งาน — ติดต่อผู้ดูแลระบบ');
    if (/JWT|not authenticated|session/i.test(msg)) throw new Error('กรุณาเข้าสู่ระบบใหม่');
    if (/Failed to fetch|NetworkError/i.test(msg)) throw new Error('เชื่อมต่อฐานข้อมูลไม่ได้ — ตรวจสอบอินเทอร์เน็ต');
    throw new Error(msg);
  }
  const must = ({ data, error }) => { if (error) fail(error); return data; };

  // ---------- การจัดการพลังงาน: แปลงแถวฐานข้อมูล ↔ object ----------
  const numOrNull = (v) => (v === null || v === undefined || v === '' ? null : +v);
  const fromEnMonth = (r) => ({ ym: r.ym, kwh: numOrNull(r.kwh), elecBaht: numOrNull(r.elec_baht), lpgKg: numOrNull(r.lpg_kg),
    lpgBaht: numOrNull(r.lpg_baht), prodPcs: numOrNull(r.prod_pcs), note: r.note || '', updatedBy: r.updated_by || '', updatedAt: r.updated_at,
    kwhOn: numOrNull(r.kwh_on), kwhOff: numOrNull(r.kwh_off), kwhHol: numOrNull(r.kwh_hol), kwDemand: numOrNull(r.kw_demand), ftBaht: numOrNull(r.ft_baht),
    kvar: numOrNull(r.kvar), pfBaht: numOrNull(r.pf_baht), solarKwh: numOrNull(r.solar_kwh), solarBaht: numOrNull(r.solar_baht), vatBaht: numOrNull(r.vat_baht), sources: r.sources || [] });
  // รายละเอียดจากบิล: ส่งเฉพาะค่าที่มีใน object (บันทึกจากตารางกรอกเองจะไม่ลบรายละเอียดที่นำเข้าไว้)
  const EN_DETAIL = { kwhOn: 'kwh_on', kwhOff: 'kwh_off', kwhHol: 'kwh_hol', kwDemand: 'kw_demand', ftBaht: 'ft_baht', kvar: 'kvar', pfBaht: 'pf_baht', solarKwh: 'solar_kwh', solarBaht: 'solar_baht', vatBaht: 'vat_baht', sources: 'sources' };
  const fromEnTarget = (r) => ({ year: r.year, baselineYear: r.baseline_year, reducePct: +r.reduce_pct, note: r.note || '', updatedBy: r.updated_by || '' });
  const fromEnAct = (r) => ({ id: r.id, code: r.code, year: r.year, title: r.title, detail: r.detail || '', area: r.area || '', machine: r.machine || '',
    ownerId: r.owner_id, ownerName: r.owner_name || '', status: r.status, planStart: r.plan_start, planEnd: r.plan_end, actStart: r.act_start,
    actEnd: r.act_end, progress: r.progress || 0, targetKwh: numOrNull(r.target_kwh), targetLpgKg: numOrNull(r.target_lpg_kg),
    investBaht: numOrNull(r.invest_baht), results: r.results || [], photos: r.photos || [], docs: r.docs || [],
    createdByName: r.created_by_name || '', createdAt: r.created_at, updatedAt: r.updated_at });
  const toEnAct = (a) => ({ year: a.year, title: a.title, detail: a.detail || null, area: a.area || null, machine: a.machine || null,
    owner_id: a.ownerId || null, owner_name: a.ownerName || null, status: a.status, plan_start: a.planStart || null, plan_end: a.planEnd || null,
    act_start: a.actStart || null, act_end: a.actEnd || null, progress: a.progress || 0, target_kwh: numOrNull(a.targetKwh),
    target_lpg_kg: numOrNull(a.targetLpgKg), invest_baht: numOrNull(a.investBaht), results: a.results || [], photos: a.photos || [], docs: a.docs || [] });

  // เรียก Edge Function admin-users และดึงข้อความ error ที่ server ส่งกลับมา
  async function adminFn(payload) {
    const { data, error } = await sb.functions.invoke('admin-users', { body: payload });
    if (error) {
      let msg = error.message;
      try { const b = await error.context.json(); if (b && b.message) msg = b.message; } catch (e) { /* ignore */ }
      if (/Failed to send a request|not found/i.test(msg)) msg = 'เรียก Edge Function "admin-users" ไม่ได้ — ตรวจว่า deploy แล้ว (ดู supabase/SETUP.md)';
      throw new Error(msg);
    }
    return data;
  }

  async function myProfile() {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const p = must(await sb.from('profiles').select('*').eq('id', user.id).maybeSingle());
    return p;
  }
  // เข้าระบบ: เริ่มจากสถานะสะอาดทุกครั้ง (ลบ session เก่าที่ค้างในเบราว์เซอร์) และมีตัวจับเวลากันค้าง
  async function signIn(identifier, password) {
    try { await withTimeout(sb.auth.signOut({ scope: 'local' }), 4000); } catch (e) { /* ไม่มี session เดิมก็ไม่เป็นไร */ }
    clearStoredAuth();
    try {
      return await withTimeout(doSignIn(identifier, password), AUTH_WATCHDOG_MS);
    } catch (e) {
      if (e && e.code === 'AUTH_TIMEOUT') return resetStuckAuth();
      throw e;
    }
  }
  // เข้าระบบด้วยอีเมล (ตรงกับ Supabase Auth) หรือ User ID (ให้ server ค้นอีเมลให้ ไม่เปิดเผยอีเมลต่อสาธารณะ)
  async function doSignIn(identifier, password) {
    const id = String(identifier || '').trim();
    if (id.includes('@')) {
      const res = await sb.auth.signInWithPassword({ email: id.toLowerCase(), password });
      // อีเมลร่วมหลายบัญชี (เช่น maintenance@) → แต่ละคนต้องเข้าด้วย User ID ของตัวเอง
      if (res.error && (cfg.sharedEmails || {})[id.toLowerCase()]) throw new Error(`${id} เป็นอีเมลที่ใช้ร่วมกันหลายบัญชี — กรุณาเข้าสู่ระบบด้วย User ID ของคุณ`);
      must(res);
    } else {
      const t = await adminFn({ action: 'login', userId: id, password });
      must(await sb.auth.setSession({ access_token: t.access_token, refresh_token: t.refresh_token }));
    }
    const p = await myProfile();
    if (!p || !p.active) { await sb.auth.signOut(); throw new Error(p ? 'บัญชีนี้ถูกปิดการใช้งาน — ติดต่อผู้ดูแลระบบ' : 'ไม่พบข้อมูลผู้ใช้ — ติดต่อผู้ดูแลระบบ'); }
    await sb.rpc('touch_login');
    return fromProfile(p);
  }

  return {
    mode: 'supabase',

    // ---------- การเข้าสู่ระบบ ----------
    async setupState() { return { needsSetup: must(await sb.rpc('needs_setup')) === true }; },
    async setupAdmin({ userId, name, departmentCode, password }) {
      await adminFn({ action: 'setup', userId, name, departmentCode, password });
      return signIn(userId, password);
    },
    login: signIn,
    async me() {
      // ตอนเปิดหน้า: ถ้าตรวจ session นานผิดปกติ (ข้อมูลเก่าค้าง) → ล้างทิ้งแล้วแสดงหน้าเข้าสู่ระบบแทนการค้าง
      try {
        return await withTimeout((async () => {
          const { data: { session } } = await sb.auth.getSession();
          if (!session) return null;
          const p = await myProfile().catch(() => null);
          if (!p || !p.active) { await sb.auth.signOut(); return null; }
          return fromProfile(p);
        })(), 20000);
      } catch (e) {
        if (e && e.code === 'AUTH_TIMEOUT') { clearStoredAuth(); return null; }
        throw e;
      }
    },
    async logout() {
      if (channel) { await sb.removeChannel(channel); channel = null; }
      if (adminChannel) { await sb.removeChannel(adminChannel); adminChannel = null; }
      MFN.state.recovery = false;
      // ออกจากระบบต้องไม่ค้าง: ถ้า server ไม่ตอบ ให้ลบ session ในเบราว์เซอร์ทิ้งเอง
      try { await withTimeout(sb.auth.signOut(), 8000); } catch (e) { clearStoredAuth(); }
    },
    async changePassword(oldPassword, newPassword) {
      const p = MFN.ui.passwordProblem(newPassword);
      if (p) throw new Error(p);
      if (oldPassword === newPassword) throw new Error('รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม');
      const { data: { user } } = await sb.auth.getUser();
      if (!user) throw new Error('กรุณาเข้าสู่ระบบใหม่');
      // ยืนยันรหัสผ่านเดิมก่อนเปลี่ยน
      const check = await sb.auth.signInWithPassword({ email: user.email, password: oldPassword });
      if (check.error) throw new Error('รหัสผ่านปัจจุบันไม่ถูกต้อง');
      must(await sb.auth.updateUser({ password: newPassword }));
      must(await sb.rpc('mark_password_changed'));
      return fromProfile(await myProfile());
    },
    // ตั้งรหัสผ่านใหม่หลังเปิดลิงก์รีเซ็ตจากอีเมล (ไม่ต้องใช้รหัสเดิม)
    async setNewPassword(newPassword) {
      const p = MFN.ui.passwordProblem(newPassword);
      if (p) throw new Error(p);
      must(await sb.auth.updateUser({ password: newPassword }));
      must(await sb.rpc('mark_password_changed'));
      MFN.state.recovery = false;
      return fromProfile(await myProfile());
    },

    // ---------- ขอสร้างบัญชี (ผู้ใช้ทั่วไป) / อนุมัติ (Admin) ----------
    async registerRequest({ name, email, departmentCode, password, note }) {
      return adminFn({ action: 'register', name, email, departmentCode, password, note });
    },
    async listSignupRequests() {
      return must(await sb.from('signup_requests').select('*').eq('status', 'pending').order('created_at')).map(fromSignup);
    },
    async approveSignup(id, { role, departmentCode }) { return (await adminFn({ action: 'approve_signup', id, role, departmentCode })).user; },
    async rejectSignup(id) { return adminFn({ action: 'reject_signup', id }); },
    // ส่งลิงก์รีเซ็ตรหัสผ่านไปที่อีเมลของผู้ใช้ (ลิงก์จะพากลับมาที่หน้าเว็บนี้)
    async sendPasswordReset(userId) {
      return adminFn({ action: 'send_reset', userId, redirectTo: location.origin + location.pathname });
    },
    async setUserEmail(userId, email) { return (await adminFn({ action: 'set_email', userId, email })).user; },
    // Admin: แจ้งเตือนทันทีเมื่อมีคำขอสร้างบัญชีใหม่
    subscribeSignups(onChange) {
      if (adminChannel) return;
      adminChannel = sb.channel('mfn-signups')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'signup_requests' }, (p) => onChange(p.eventType, p.new && fromSignup(p.new)))
        .subscribe();
    },

    // ---------- ผู้ใช้งานและแผนก ----------
    async listUsers() { return must(await sb.from('profiles').select('*').order('user_id')).map(fromProfile); },
    async createUsers({ departmentCode, role, names }) { return adminFn({ action: 'create_users', departmentCode, role, names }); },
    async updateUser(userId, patch) {
      let last = null;
      const fields = {};
      if (patch.name !== undefined) fields.name = String(patch.name).trim();
      if (patch.departmentCode !== undefined) fields.department_code = patch.departmentCode;
      if (patch.role !== undefined) fields.role = patch.role;
      if (patch.canViewProduction !== undefined) fields.can_view_production = !!patch.canViewProduction;
      if (patch.canViewSim !== undefined) fields.can_view_sim = !!patch.canViewSim;
      if (Object.keys(fields).length) {
        if (fields.name === '') throw new Error('กรุณาระบุชื่อ');
        last = must(await sb.from('profiles').update(fields).eq('user_id', userId).select('*').single());
      }
      // อีเมลและการเปิด/ปิดบัญชีต้องแก้ใน Auth ด้วย จึงทำผ่าน Edge Function
      const cur = must(await sb.from('profiles').select('email, active').eq('user_id', userId).single());
      if (patch.email !== undefined && (cur.email || '') !== String(patch.email).trim().toLowerCase()) {
        await adminFn({ action: 'set_email', userId, email: patch.email });
        last = null;
      }
      if (patch.active !== undefined && cur.active !== !!patch.active) {
        return (await adminFn({ action: 'set_active', userId, active: !!patch.active })).user;
      }
      return fromProfile(last || must(await sb.from('profiles').select('*').eq('user_id', userId).single()));
    },
    async resetPassword(userId) { return adminFn({ action: 'reset_password', userId }); },
    async listDepartments() { return must(await sb.from('departments').select('code, name').order('created_at')); },
    async createDepartment({ code, name }) {
      code = String(code || '').trim().toUpperCase();
      if (!/^[A-Z]{2,5}$/.test(code)) throw new Error('รหัสแผนกต้องเป็นตัวอักษรภาษาอังกฤษ 2–5 ตัว');
      if (!name || !name.trim()) throw new Error('กรุณาระบุชื่อแผนก');
      const { data, error } = await sb.from('departments').insert({ code, name: name.trim() }).select('code, name').single();
      if (error) { if (error.code === '23505') throw new Error('รหัสแผนกนี้มีอยู่แล้ว'); fail(error); }
      return data;
    },

    // ---------- ใบแจ้งซ่อม ----------
    async listRequests() {
      return must(await sb.from('requests').select(REQ_LIST_SELECT).order('updated_at', { ascending: false }).limit(5000)).map(fromReq);
    },
    async getRequest(id) {
      const r = must(await sb.from('requests').select(REQ_SELECT).eq('id', id).maybeSingle());
      if (!r) throw new Error('ไม่พบใบแจ้งซ่อม หรือคุณไม่มีสิทธิ์เข้าถึง');
      return fromReq(r);
    },
    async createRequest(data) {
      const { data: { user } } = await sb.auth.getUser();
      if (!user) throw new Error('กรุณาเข้าสู่ระบบใหม่');
      // ผู้แจ้ง/สถานะ/เลขที่ ถูกกำหนดโดยฐานข้อมูล (trigger) ไม่ใช่จากหน้าเว็บ
      const row = must(await sb.from('requests').insert({
        title: data.title, description: data.description, asset_id: data.assetId, type: data.type,
        priority: Number(data.priority), department: data.department, contact: data.contact || null,
        contact_name: data.contactName || null, contact_department: data.contactDepartment || null,
        asset_other_name: data.assetOtherName || null, asset_other_location: data.assetOtherLocation || null,
        asset_other_zone: data.assetOtherZone || null, type_other: data.typeOther || null,
        machine_down: !!data.machineDown, down_at: data.machineDown ? data.downAt || null : null,
        attachments: data.attachments || [], reporter_id: user.id,
        channel: data.channel === 'qr' ? 'qr' : 'form', symptom: data.symptom || null
      }).select(REQ_SELECT).single());
      return fromReq(row);
    },
    // ใบแจ้งซ่อมที่ยังเปิดอยู่ของเครื่องจักร (หน้าแจ้งซ่อมด่วน: เตือนก่อนแจ้งซ้ำ)
    async openRequestsForAsset(assetId) {
      return must(await sb.from('requests').select(REQ_LIST_SELECT).eq('asset_id', assetId)
        .not('status', 'in', '(CLOSED,REJECTED,CANCELLED)').order('created_at', { ascending: false }).limit(20)).map(fromReq);
    },
    async transition(id, to, payload) {
      must(await sb.rpc('transition_request', {
        p_request: id, p_to: to, p_comment: payload.comment || '', p_technician: payload.technicianId || null,
        p_up_at: payload.upAt || null, p_after: payload.afterAttachments || null
      }));
      return this.getRequest(id);
    },
    // แก้ไขเวลาเครื่องหยุด/กลับมาเดิน (ช่าง หัวหน้างาน ผู้ดูแลระบบ)
    async setDowntime(id, { machineDown, downAt, upAt }) {
      must(await sb.rpc('set_downtime', {
        p_request: id, p_machine_down: !!machineDown, p_down_at: machineDown ? downAt : null, p_up_at: machineDown ? upAt || null : null
      }));
      return this.getRequest(id);
    },
    async listAssets() {
      return must(await sb.from('machines').select('id, code, seq, name, location, zone').eq('active', true).order('source_row'));
    },
    async listTechnicians() { return must(await sb.from('technicians').select('id, name, skill').eq('active', true).order('id')); },
    // รายชื่อคนในองค์กร (จาก รายชื่อ.xlsx) — อ่านได้เฉพาะผู้ที่ login แล้ว
    async listPeople() {
      return must(await sb.from('people').select('id, name, first_name, nickname, department, ext').eq('active', true).order('sort_order'))
        .map((p) => ({ id: p.id, name: p.name, firstName: p.first_name, nickname: p.nickname || '', department: p.department || '', ext: p.ext || '' }));
    },

    // ---------- รูปภาพ (Supabase Storage) ----------
    // อัปโหลดรูปที่ย่อแล้ว → คืน { name, path } สำหรับเก็บในใบแจ้งซ่อม/งาน PM
    async uploadAttachment(blob, name) {
      const d = new Date();
      const id = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
      const path = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${id}.jpg`;
      const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: false });
      if (error) fail(error);
      return { name: String(name || 'รูปภาพ').slice(0, 80), path };
    },
    // ลิงก์ชั่วคราว (1 ชม.) สำหรับแสดงรูป — รูปแบบเก่า (dataUrl) ใช้ได้ตามเดิม
    async attachmentUrls(list) {
      const paths = (list || []).filter((x) => x.path).map((x) => x.path);
      const signed = new Map();
      if (paths.length) {
        const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
        if (error) fail(error);
        (data || []).forEach((x) => { if (x.signedUrl) signed.set(x.path, x.signedUrl); });
      }
      return (list || []).map((x) => x.dataUrl || signed.get(x.path) || '');
    },

    // ---------- Project Management ----------
    // งบประมาณอยู่ตาราง project_finance (RLS: หัวหน้างานขึ้นไป) — คนอื่นได้ finance = null
    async listProjects() {
      const rows = must(await sb.from('projects').select('*').order('year', { ascending: false }).order('code'));
      const fin = await sb.from('project_finance').select('*');
      const fm = new Map((fin.error ? [] : fin.data || []).map((f) => [f.project_id, fromFinance(f)]));
      return rows.map((r) => Object.assign(fromProject(r), { finance: fm.get(r.id) || null }));
    },
    async getProject(id) {
      const r = must(await sb.from('projects').select('*').eq('id', id).maybeSingle());
      if (!r) throw new Error('ไม่พบโครงการ หรือคุณไม่มีสิทธิ์เข้าถึง');
      const fin = await sb.from('project_finance').select('*').eq('project_id', id).maybeSingle();
      return Object.assign(fromProject(r), { finance: !fin.error && fin.data ? fromFinance(fin.data) : null });
    },
    async saveProject(p) {
      const row = toProject(p);
      const q = p.id ? sb.from('projects').update(row).eq('id', p.id) : sb.from('projects').insert(row);
      const r = must(await q.select('*').maybeSingle());
      if (!r) throw new Error('บันทึกไม่สำเร็จ — คุณไม่มีสิทธิ์แก้ไขโครงการนี้');
      return fromProject(r);
    },
    async saveProjectFinance(projectId, f) {
      const r = must(await sb.from('project_finance').upsert({ project_id: projectId, budget: f.budget || 0, contract_value: f.contractValue || 0,
        costs: f.costs || [], payments: f.payments || [] }).select('*').maybeSingle());
      if (!r) throw new Error('บันทึกไม่สำเร็จ — คุณไม่มีสิทธิ์แก้ไขงบประมาณโครงการนี้');
      return fromFinance(r);
    },
    async deleteProject(id) { must(await sb.from('projects').delete().eq('id', id)); },
    async listProjectPeople() {
      return (must(await sb.rpc('project_people')) || []).map((p) => ({ id: p.id, userId: p.user_id, name: p.name, role: p.role }));
    },
    // ไฟล์ PDF (Spec. / MOU / TOR) → bucket project-docs
    async uploadProjectDoc(file) {
      const d = new Date();
      const id = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
      const path = `${d.getFullYear()}/${id}.pdf`;
      const { error } = await sb.storage.from('project-docs').upload(path, file, { contentType: 'application/pdf', upsert: false });
      if (error) fail(error);
      return { name: String(file.name || 'เอกสาร.pdf').slice(0, 120), path, size: file.size };
    },
    async projectDocUrl(doc) {
      if (doc.dataUrl) return doc.dataUrl;
      const { data, error } = await sb.storage.from('project-docs').createSignedUrl(doc.path, 3600);
      if (error) fail(error);
      return data.signedUrl;
    },

    // ---------- การจัดการพลังงาน ----------
    async energyLoad() {
      const [s, m, t, a] = await Promise.all([
        sb.from('energy_settings').select('*').eq('id', 1).maybeSingle(),
        sb.from('energy_monthly').select('*').order('ym'),
        sb.from('energy_targets').select('*').order('year'),
        sb.from('energy_activities').select('*').order('year', { ascending: false }).order('code')
      ]);
      const set = must(s) || {};
      return {
        settings: { mjPerKwh: +set.mj_per_kwh || 3.6, mjPerKgLpg: +set.mj_per_kg_lpg || 50.22, updatedBy: set.updated_by || '', updatedAt: set.updated_at || '' },
        monthly: must(m).map(fromEnMonth), targets: must(t).map(fromEnTarget), activities: must(a).map(fromEnAct)
      };
    },
    async energySaveMonths(rows) {
      if (!rows.length) return;
      must(await sb.from('energy_monthly').upsert(rows.map((r) => {
        const o = { ym: r.ym, kwh: r.kwh, elec_baht: r.elecBaht, lpg_kg: r.lpgKg, lpg_baht: r.lpgBaht, prod_pcs: r.prodPcs, note: r.note || null };
        Object.entries(EN_DETAIL).forEach(([k, c]) => { if (k in r) o[c] = k === 'sources' ? (r[k] || []) : numOrNull(r[k]); });
        return o;
      })));
    },
    async energyDeleteMonth(ym) { must(await sb.from('energy_monthly').delete().eq('ym', ym)); },
    async energySaveTarget(t) {
      must(await sb.from('energy_targets').upsert({ year: t.year, baseline_year: t.baselineYear, reduce_pct: t.reducePct, note: t.note || null }));
    },
    async energyDeleteTarget(year) { must(await sb.from('energy_targets').delete().eq('year', year)); },
    async energySaveSettings(s) {
      const r = must(await sb.from('energy_settings').update({ mj_per_kwh: s.mjPerKwh, mj_per_kg_lpg: s.mjPerKgLpg }).eq('id', 1).select('id').maybeSingle());
      if (!r) throw new Error('บันทึกไม่สำเร็จ — เฉพาะ Admin เท่านั้นที่แก้ค่าแปลงหน่วยได้');
    },
    async energySaveActivity(a) {
      const row = toEnAct(a);
      const q = a.id ? sb.from('energy_activities').update(row).eq('id', a.id) : sb.from('energy_activities').insert(row);
      const r = must(await q.select('*').maybeSingle());
      if (!r) throw new Error('บันทึกไม่สำเร็จ — คุณไม่มีสิทธิ์แก้ไขกิจกรรมนี้');
      return fromEnAct(r);
    },
    async energyDeleteActivity(id) { must(await sb.from('energy_activities').delete().eq('id', id)); },

    // ---------- แผน PM ----------
    async listPmPlans() { return must(await sb.from('pm_plans').select('*').order('created_at')).map(fromPlan); },
    async savePmPlan(p) {
      const row = toPlan(p);
      const q = p.id ? sb.from('pm_plans').update(row).eq('id', p.id) : sb.from('pm_plans').insert(row);
      return fromPlan(must(await q.select('*').single()));
    },
    async listPmJobs() { return must(await sb.from('pm_jobs').select(PM_JOB_LIST_SELECT).order('due_date', { ascending: false }).limit(5000)).map(fromJob); },
    async getPmJob(id) {
      const r = must(await sb.from('pm_jobs').select('*').eq('id', id).maybeSingle());
      if (!r) throw new Error('ไม่พบงาน PM หรือคุณไม่มีสิทธิ์เข้าถึง');
      return fromJob(r);
    },
    async pmGenerate() { return must(await sb.rpc('pm_generate', { p_lead: 7 })); },
    async pmAdminDelete(planId, jobsOnly) { return must(await sb.rpc('pm_admin_delete', { p_plan: planId, p_jobs_only: !!jobsOnly })); },
    async pmCreateJob(planId) { return fromJob(must(await sb.rpc('pm_create_job', { p_plan: planId }))); },
    async pmSetMeter(planId, hours) { return fromPlan(must(await sb.rpc('pm_set_meter', { p_plan: planId, p_hours: Number(hours) }))); },
    async pmJobAction(id, action, data) {
      const d = Object.assign({}, data || {});
      if (d.technicianId !== undefined) { d.technician_id = d.technicianId; delete d.technicianId; }
      if (d.requestId !== undefined) { d.request_id = d.requestId; delete d.requestId; }
      return fromJob(must(await sb.rpc('pm_job_action', { p_job: id, p_action: action, p_data: d })));
    },
    async pmApproveAll(id) { return fromJob(must(await sb.rpc('pm_approve_all', { p_job: id }))); },

    // ---------- Stock อะไหล่ ----------
    // อะไหล่ item D365 (รายการอ้างอิง จาก Excel Inventory aging)
    async listD365Items() {
      return must(await sb.from('stock_d365_items').select('*').order('item_number')).map((r) => ({
        itemNumber: r.item_number, productName: r.product_name, unit: r.unit, onhand: Number(r.onhand) || 0, locations: r.locations || {},
        group: r.item_group || '', inFile: r.in_file, sourceFile: r.source_file || '', importedBy: r.imported_by || '', importedAt: r.imported_at, updatedAt: r.updated_at }));
    },
    async importD365Items(rows, file) { return must(await sb.rpc('stock_d365_import', { p_rows: rows, p_file: file || null })); },
    async listStockItems() {
      // ดึงทีละ 1,000 แถว (ค่าสูงสุดของ Supabase ต่อครั้ง) จนครบ
      let all = [], from = 0;
      for (;;) {
        const rows = must(await sb.from('stock_items').select('*').order('category').order('src_seq').range(from, from + 999));
        all = all.concat(rows); if (rows.length < 1000) break; from += 1000;
      }
      return all.map(fromStock);
    },
    async getStockItem(code) {
      const r = must(await sb.from('stock_items').select('*').eq('code', String(code).toUpperCase()).maybeSingle());
      if (!r) throw new Error('ไม่พบอะไหล่รหัส ' + code);
      return fromStock(r);
    },
    async listStockMoves(f) {
      f = f || {};
      let q = sb.from('stock_moves').select('*, stock_items(code, name, unit)').order('at', { ascending: false }).limit(f.limit || 2000);
      if (f.itemId) q = q.eq('item_id', f.itemId);
      if (f.since) q = q.gte('at', f.since);
      if (f.pending) q = q.eq('ack_status', 'PENDING');
      return must(await q).map(fromMove);
    },
    async stockAlertCounts() { return must(await sb.rpc('stock_alert_counts')) || {}; },
    async stockPendingCount() {
      const { count, error } = await sb.from('stock_moves').select('id', { count: 'exact', head: true }).eq('ack_status', 'PENDING');
      if (error) throw new Error(error.message);
      return count || 0;
    },
    async stockIssue(itemId, qty, ref) { return fromMove(must(await sb.rpc('stock_issue', { p_item: itemId, p_qty: Number(qty), p_ref: ref || {} }))); },
    async stockAck(ids) { return must(await sb.rpc('stock_ack', { p_ids: ids })); },
    async stockReceive(itemId, qty, note, ref) { return fromMove(must(await sb.rpc('stock_receive', { p_item: itemId, p_qty: Number(qty), p_note: note || null, p_ref: ref || null }))); },
    async stockCount(rows, note) { return must(await sb.rpc('stock_count', { p_rows: rows, p_note: note || null })); },
    async stockSetOrder(ids, status, ref, qtyMap) { return must(await sb.rpc('stock_set_order', { p_ids: ids, p_status: status, p_ref: ref || null, p_qty: qtyMap || {} })); },
    async stockSaveItem(p) { return fromStock(must(await sb.rpc('stock_save_item', { p }))); },
    async stockSetMin(rows) { return must(await sb.rpc('stock_set_min', { p_rows: rows })); },

    // ---------- Simulation ไลน์ผลิต (sim_standards / sim_scenarios) ----------
    // แจ้งเตือนเข้า Microsoft Teams (Admin) — URL ของ Workflow เก็บในฐานข้อมูล ไม่ส่งกลับมาที่หน้าเว็บ (เห็นแค่บางส่วน)
    async notifyGet() { return must(await sb.rpc('notify_get')); },
    async notifySave(d) { return must(await sb.rpc('notify_save', { p: d })); },
    async notifyTest(target) { return must(await sb.rpc('notify_test', { p_target: target || 'teams' })); },
    // หา Chat ID ของกลุ่ม Telegram: ฐานข้อมูลเรียก getUpdates ของบอท แล้วรออ่านผล (ไม่กี่วินาที)
    async notifyTgDetect(token) {
      const id = must(await sb.rpc('notify_tg_detect_start', { p_token: token || null }));
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const r = must(await sb.rpc('notify_tg_detect_result', { p_id: id }));
        if (!r.pending) { if (r.error) throw new Error(r.error); return r.chats || []; }
      }
      throw new Error('Telegram ไม่ตอบกลับ — ลองใหม่อีกครั้ง');
    },
    // ---------- Backup ระบบ (เฉพาะ admin) ----------
    async backupExport() { return must(await sb.rpc('backup_export')); },
    async backupSchema() { return must(await sb.rpc('backup_schema')); },
    async backupFile(bucket, name) { const { data, error } = await sb.storage.from(bucket).download(name); if (error) fail(error); return data; },
    async backupDone(p) { must(await sb.rpc('backup_done', { p })); },
    async backupStatus() { return must(await sb.rpc('backup_status')); },
    async repairNotifySet(on) { must(await sb.rpc('repair_notify_set', { p_on: !!on })); },
    async repairDailyNotify() { return must(await sb.rpc('repair_daily_notify', { p_manual: true })); },

    // ---------- ประวัติการซ่อมเครื่องจักร (repair_records / repair_parts / repair_costs / part_schedules) ----------
    // บันทึก/อนุมัติผ่านฟังก์ชันในฐานข้อมูลเท่านั้น · ค่าใช้จ่ายอ่านได้เฉพาะหัวหน้างานขึ้นไป (RLS)
    async listRepairs(f) {
      f = f || {};
      let q = sb.from('repair_records').select('*, repair_parts(*)').order('work_date', { ascending: false }).order('created_at', { ascending: false }).limit(f.limit || 3000);
      if (f.assetId) q = q.eq('asset_id', f.assetId);
      if (f.requestId) q = q.eq('request_id', f.requestId);
      const rows = must(await q).map(fromRepair);
      const c = await sb.from('repair_costs').select('*');
      const cm = new Map((c.error ? [] : c.data || []).map((x) => [x.record_id, fromRepairCost(x)]));
      rows.forEach((r) => { r.cost = cm.get(r.id) || null; });
      return rows;
    },
    async getRepair(id) {
      const r = must(await sb.from('repair_records').select('*, repair_parts(*)').eq('id', id).maybeSingle());
      if (!r) throw new Error('ไม่พบรายการ หรือคุณไม่มีสิทธิ์เข้าถึง');
      const c = await sb.from('repair_costs').select('*').eq('record_id', id).maybeSingle();
      return Object.assign(fromRepair(r), { cost: !c.error && c.data ? fromRepairCost(c.data) : null });
    },
    async repairPending() {
      return must(await sb.from('repair_records').select('id, status, created_by_user_id').in('status', ['SUBMITTED', 'SUP_APPROVED', 'MGR_APPROVED', 'RETURNED']))
        .map((r) => ({ id: r.id, status: r.status, createdById: r.created_by_user_id }));
    },
    async saveRepair(d) {
      return must(await sb.rpc('repair_save', { p: {
        id: d.id || null, assetId: d.assetId, workDate: d.workDate, title: d.title, detail: d.detail || '', requestId: d.requestId || null, pmJobId: d.pmJobId || null,
        photoBefore: d.photoBefore || null, photoAfter: d.photoAfter || null,
        parts: (d.parts || []).map((x) => ({ stockItemId: x.stockItemId || null, partName: x.partName || '', partModel: x.partModel || '', unit: x.unit || '',
          action: x.action, qty: Number(x.qty), fromStock: !!x.fromStock, nextMonths: x.nextMonths ? Number(x.nextMonths) : null, note: x.note || '' }))
      } }));
    },
    async repairAction(id, action, note) { return must(await sb.rpc('repair_action', { p_id: id, p_action: action, p_note: note || null })); },
    async saveRepairCost(id, c) { must(await sb.rpc('repair_cost_save', { p_id: id, p: c })); },
    async listPartSchedules(f) {
      f = f || {};
      let q = sb.from('part_schedules').select('*').order('due_date').limit(5000);
      if (f.assetId) q = q.eq('asset_id', f.assetId);
      if (f.active) q = q.eq('status', 'ACTIVE');
      return must(await q).map(fromPartSchedule);
    },
    async partScheduleAction(id, action, date, note) { must(await sb.rpc('part_schedule_action', { p_id: id, p_action: action, p_date: date || null, p_note: note || null })); },

    // ตาราง Capacity Standard (ค่าสรุป) — ทุกคนอ่านได้ · ผู้ที่ดูแผนผลิตได้เป็นผู้เผยแพร่
    async getCapacityPublic() { return must(await sb.rpc('capacity_public_get')); },
    async saveCapacityPublic(d) { must(await sb.rpc('capacity_public_save', { p: d })); },
    // สรุปการผลิตบนหน้าภาพรวม (กราฟรายวัน + Top 5) — ทุกคนอ่านได้ · ผู้ดูแผนผลิตได้เป็นผู้เผยแพร่
    async getProdPublic() { return must(await sb.rpc('prod_public_get')); },
    async saveProdPublic(d) { must(await sb.rpc('prod_public_save', { p: d })); },
    async listSimStandards() {
      return must(await sb.from('sim_standards').select('line_key, name, sort, data').order('sort'))
        .map((r) => ({ key: r.line_key, name: r.name, sort: r.sort, data: r.data }));
    },
    async listSimScenarios(lineKey) {
      return must(await sb.from('sim_scenarios').select('id, line_key, name, data, created_by_name, updated_at')
        .eq('line_key', lineKey).order('updated_at', { ascending: false }).limit(100))
        .map((r) => ({ id: r.id, lineKey: r.line_key, name: r.name, data: r.data, by: r.created_by_name, updatedAt: r.updated_at }));
    },
    async saveSimScenario({ id, lineKey, name, data }) {
      const q = id ? sb.from('sim_scenarios').update({ name, data }).eq('id', id) : sb.from('sim_scenarios').insert({ line_key: lineKey, name, data });
      const r = must(await q.select('id, line_key, name, data, created_by_name, updated_at').single());
      return { id: r.id, lineKey: r.line_key, name: r.name, data: r.data, by: r.created_by_name, updatedAt: r.updated_at };
    },
    async deleteSimScenario(id) { must(await sb.from('sim_scenarios').delete().eq('id', id)); },

    // ---------- แผนผลิต vs ผลิตจริง (supabase/production.sql) ----------
    async getProductionData() {
      const r = must(await sb.from('production_snapshots').select('data, uploaded_at, uploaded_by_name')
        .order('uploaded_at', { ascending: false }).limit(1).maybeSingle());
      return r ? { data: r.data, uploadedAt: r.uploaded_at, uploadedBy: r.uploaded_by_name } : null;
    },
    async saveProductionData(data) {
      const r = must(await sb.rpc('production_save', { p_data: data }));
      return { uploadedAt: r.uploaded_at, uploadedBy: r.uploaded_by_name };
    },

    // ---------- โอที ----------
    async listOt(range) {
      let q = sb.from('ot_requests').select('*').order('ot_date', { ascending: false }).order('start_time', { ascending: false });
      if (range && range.from) q = q.gte('ot_date', range.from);
      if (range && range.to) q = q.lte('ot_date', range.to);
      return must(await q).map(fromOt);
    },
    async getOt(id) { return fromOt(must(await sb.from('ot_requests').select('*').eq('id', id).single())); },
    async otCreate(d) { return fromOt(must(await sb.rpc('ot_create', { p: d }))); },
    async otConfirmDay(date, note) { return (must(await sb.rpc('ot_confirm_day', { p_date: date, p_note: note || '' })) || []).map(fromOt); },
    async otUpdate(id, d) { return fromOt(must(await sb.rpc('ot_update', { p_id: id, p: d }))); },
    async otAction(id, action, data) { return fromOt(must(await sb.rpc('ot_action', { p_id: id, p_action: action, p_data: data || {} }))); },

    // ---------- ลางาน ----------
    async listLeave(range) {
      let q = sb.from('leave_requests').select('*').order('start_date', { ascending: false });
      if (range && range.from) q = q.gte('end_date', range.from);
      if (range && range.to) q = q.lte('start_date', range.to);
      return must(await q).map(fromLeave);
    },
    async getLeave(id) { return fromLeave(must(await sb.from('leave_requests').select('*').eq('id', id).single())); },
    async leaveCreate(d) { return fromLeave(must(await sb.rpc('leave_create', { p: d }))); },
    async leaveAction(id, action, data) { return fromLeave(must(await sb.rpc('leave_action', { p_id: id, p_action: action, p_data: data || {} }))); },
    async leaveBalances(year) {
      return must(await sb.rpc('leave_balances', { p_year: year })).map((r) => ({ userId: r.user_id, name: r.name, role: r.role,
        leaveType: r.leave_type, quota: num(r.quota), approved: num(r.approved), pending: num(r.pending) }));
    },
    async leaveSetQuota(userId, year, type, days) { must(await sb.rpc('leave_set_quota', { p_user_id: userId, p_year: year, p_type: type, p_days: days })); },
    // วันหยุด 2 ชุด: kind = 'office' (ส่วนสำนักงาน) / 'factory' (ส่วนโรงงาน)
    async listHolidays() { return must(await sb.from('leave_holidays').select('holiday_date, name, kind').order('holiday_date')).map((h) => ({ date: h.holiday_date, name: h.name, kind: h.kind || 'office' })); },
    async saveHoliday(date, name, kind) { must(await sb.from('leave_holidays').upsert({ holiday_date: date, kind: kind === 'factory' ? 'factory' : 'office', name: String(name || '').trim() }, { onConflict: 'holiday_date,kind' })); },
    async deleteHoliday(date, kind) { must(await sb.from('leave_holidays').delete().eq('holiday_date', date).eq('kind', kind === 'factory' ? 'factory' : 'office')); },
    // วันทำงานของฉัน (ตามตารางกะ หรือปฏิทินวันหยุดตามบทบาท) — ใช้นับวันลาในฟอร์ม
    async leaveMyWorkdays(from, to) { return (must(await sb.rpc('leave_my_workdays', { p_s: from, p_e: to })) || []).map((d) => (typeof d === 'string' ? d : d.leave_my_workdays)); },
    // วันลาจริงรายวันของแต่ละใบลา (วันทำงานของผู้ลา) → Map(leaveId → [วันที่])
    async leaveDates(from, to) {
      const m = new Map();
      (must(await sb.rpc('leave_dates', { p_from: from, p_to: to })) || []).forEach((r) => { if (!m.has(r.leave_id)) m.set(r.leave_id, []); m.get(r.leave_id).push(r.day); });
      return m;
    },

    // ---------- ตารางกะ ----------
    async shiftRoster(from, to) {
      return must(await sb.rpc('shift_roster', { p_from: from, p_to: to })).map((r) => ({
        code: r.code, nickname: r.nickname, fullName: r.full_name, position: r.position || '', team: r.team, sort: r.sort,
        userId: r.user_id || '', technicianId: r.technician_id || '', day: r.day, shift: r.shift, source: r.source, note: r.note || '',
        leave: r.leave || '', leavePart: r.leave_part || ''
      }));
    },
    async shiftSet(code, day, shift, note) { must(await sb.rpc('shift_set', { p_code: code, p_day: day, p_shift: shift || null, p_note: note || null })); },
    async listShiftStaff() {
      return must(await sb.rpc('shift_staff_list'))
        .map((s) => ({ code: s.code, nickname: s.nickname, fullName: s.full_name, position: s.position || '', team: s.team, technicianId: s.technician_id || '',
          sort: s.sort, active: s.active, cycle: s.cycle, anchor: s.anchor, userId: s.user_id || '', userName: s.user_name || '' }));
    },
    async shiftStaffSave(p) { must(await sb.rpc('shift_staff_save', { p })); },

    // คืนใบแจ้งซ่อมที่เปลี่ยนตั้งแต่ `since` (kind 'pulled' = เปลี่ยนจาก D365 → แสดงแจ้งเตือน)
    async sync(since) {
      if (!since) {
        const last = must(await sb.from('requests').select('updated_at').order('updated_at', { ascending: false }).limit(1));
        return { at: last.length ? last[0].updated_at : new Date(0).toISOString(), changes: [] };
      }
      const rows = must(await sb.from('requests').select('id, number, title, status, department, last_change_source, updated_at, channel, reporter, machine_down')
        .gt('updated_at', since).order('updated_at'));
      return {
        at: rows.length ? rows[rows.length - 1].updated_at : since,
        changes: rows.map((r) => ({ id: r.id, number: r.number, title: r.title, to: r.status, department: r.department,
          kind: r.last_change_source === 'D365' ? 'pulled' : 'pushed', channel: r.channel || 'form', reporter: r.reporter || '', machineDown: !!r.machine_down }))
      };
    },

    // Realtime: เรียก onChange ทันทีเมื่อมีใบแจ้งซ่อมเปลี่ยน (ไม่ต้องรอรอบ polling)
    subscribe(onChange) {
      if (channel) return;
      channel = sb.channel('mfn-requests')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'requests' }, () => onChange())
        .subscribe();
    }
  };
};

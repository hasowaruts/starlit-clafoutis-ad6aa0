// Client สำหรับเรียก Backend (BFF) ที่เชื่อมกับ D365
// Contract ของ API ดูได้ใน README.md หัวข้อ "API Contract"
window.MFN = window.MFN || {};

MFN.ApiClient = function (cfg) {
  const TOKEN_KEY = 'mfn.token';
  const token = {
    get() { try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; } },
    set(v) { try { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ } }
  };

  async function request(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    const t = typeof cfg.getAccessToken === 'function' ? await cfg.getAccessToken() : token.get();
    if (t) headers.Authorization = 'Bearer ' + t;
    const res = await fetch(cfg.apiBaseUrl + path, {
      method, headers, body: body ? JSON.stringify(body) : undefined
    });
    if (res.status === 401) token.set(null);
    if (!res.ok) {
      let msg = '';
      try { msg = (await res.json()).message; } catch (e) { msg = ''; }
      const err = new Error(msg || `API ${method} ${path} ล้มเหลว (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return res.status === 204 ? null : res.json();
  }
  const withToken = (p) => p.then((r) => { token.set(r.token); return r.user; });
  const id = (v) => encodeURIComponent(v);

  return {
    mode: 'api',
    // การเข้าสู่ระบบ
    setupState: () => request('GET', '/setup'),
    setupAdmin: (data) => withToken(request('POST', '/setup/admin', data)),
    login: (userId, password) => withToken(request('POST', '/auth/login', { userId, password })),
    me: () => (token.get() || cfg.getAccessToken ? request('GET', '/auth/me').catch((e) => { if (e.status === 401) return null; throw e; }) : Promise.resolve(null)),
    logout: () => request('POST', '/auth/logout').catch(() => null).then(() => token.set(null)),
    changePassword: (oldPassword, newPassword) => request('POST', '/auth/change-password', { oldPassword, newPassword }),
    // ผู้ใช้งานและแผนก
    listUsers: () => request('GET', '/users'),
    createUsers: (data) => request('POST', '/users/bulk', data),
    updateUser: (userId, patch) => request('PATCH', '/users/' + id(userId), patch),
    resetPassword: (userId) => request('POST', '/users/' + id(userId) + '/reset-password'),
    sendPasswordReset: (userId) => request('POST', '/users/' + id(userId) + '/send-reset-email'),
    setUserEmail: (userId, email) => request('PATCH', '/users/' + id(userId), { email }),
    registerRequest: (data) => request('POST', '/signup-requests', data),
    listSignupRequests: () => request('GET', '/signup-requests?status=pending'),
    approveSignup: (sid, data) => request('POST', '/signup-requests/' + id(sid) + '/approve', data),
    rejectSignup: (sid) => request('POST', '/signup-requests/' + id(sid) + '/reject'),
    listDepartments: () => request('GET', '/departments'),
    createDepartment: (data) => request('POST', '/departments', data),
    // ใบแจ้งซ่อม
    listRequests: () => request('GET', '/requests'),
    getRequest: (rid) => request('GET', '/requests/' + id(rid)),
    createRequest: (data) => request('POST', '/requests', data),
    openRequestsForAsset: (assetId) => request('GET', '/requests?open=1&assetId=' + id(assetId)),
    listProjects: () => request('GET', '/projects'),
    getProject: (pid) => request('GET', '/projects/' + id(pid)),
    saveProject: (p) => request(p.id ? 'PUT' : 'POST', '/projects' + (p.id ? '/' + id(p.id) : ''), p),
    saveProjectFinance: (pid, f) => request('PUT', '/projects/' + id(pid) + '/finance', f),
    deleteProject: (pid) => request('DELETE', '/projects/' + id(pid)),
    listProjectPeople: () => request('GET', '/projects/people'),
    uploadProjectDoc: () => Promise.reject(new Error('โหมด API ยังไม่รองรับการแนบไฟล์ PDF')),
    projectDocUrl: (doc) => Promise.resolve(doc.url || ''),
    getCapacityPublic: () => request('GET', '/sim/capacity'),
    saveCapacityPublic: (d) => request('PUT', '/sim/capacity', d),
    listSimStandards: () => request('GET', '/sim/standards'),
    listSimScenarios: (lineKey) => request('GET', '/sim/scenarios?line=' + id(lineKey)),
    saveSimScenario: (s) => request(s.id ? 'PUT' : 'POST', '/sim/scenarios' + (s.id ? '/' + id(s.id) : ''), s),
    deleteSimScenario: (sid) => request('DELETE', '/sim/scenarios/' + id(sid)),
    transition: (rid, to, payload) => request('POST', '/requests/' + id(rid) + '/transitions', Object.assign({ to }, payload)),
    setDowntime: (rid, data) => request('PUT', '/requests/' + id(rid) + '/downtime', data),
    uploadAttachment: async (blob, name) => { throw new Error('ยังไม่รองรับการอัปโหลดรูปในโหมด API — ต้องเพิ่ม endpoint /attachments'); },
    attachmentUrls: async (list) => (list || []).map((x) => x.url || x.dataUrl || ''),
    listPmPlans: () => request('GET', '/pm/plans'),
    savePmPlan: (p) => (p.id ? request('PUT', '/pm/plans/' + id(p.id), p) : request('POST', '/pm/plans', p)),
    listPmJobs: () => request('GET', '/pm/jobs'),
    getPmJob: (jid) => request('GET', '/pm/jobs/' + id(jid)),
    pmGenerate: () => request('POST', '/pm/generate', {}),
    pmCreateJob: (pid) => request('POST', '/pm/plans/' + id(pid) + '/jobs', {}),
    pmSetMeter: (pid, hours) => request('PUT', '/pm/plans/' + id(pid) + '/meter', { hours }),
    pmJobAction: (jid, action, data) => request('POST', '/pm/jobs/' + id(jid) + '/actions', Object.assign({ action }, data)),
    pmApproveAll: (jid) => request('POST', '/pm/jobs/' + id(jid) + '/approve-all'),
    listStockItems: () => request('GET', '/stock/items'),
    getStockItem: (code) => request('GET', '/stock/items/' + id(code)),
    listStockMoves: (f) => request('GET', '/stock/moves?' + new URLSearchParams(f || {}).toString()),
    stockAlertCounts: () => request('GET', '/stock/alerts'),
    stockPendingCount: () => request('GET', '/stock/moves/pending-count'),
    stockIssue: (itemId, qty, ref) => request('POST', '/stock/items/' + id(itemId) + '/issue', { qty, ref }),
    stockAck: (ids) => request('POST', '/stock/moves/ack', { ids }),
    stockReceive: (itemId, qty, note, ref) => request('POST', '/stock/items/' + id(itemId) + '/receive', { qty, note, ref }),
    stockCount: (rows, note) => request('POST', '/stock/count', { rows, note }),
    stockSetOrder: (ids, status, ref, qtyMap) => request('POST', '/stock/order', { ids, status, ref, qty: qtyMap }),
    stockSaveItem: (p) => request('POST', '/stock/items', p),
    stockSetMin: (rows) => request('POST', '/stock/min', { rows }),
    listOt: (range) => request('GET', '/ot' + (range && (range.from || range.to) ? `?from=${range.from || ''}&to=${range.to || ''}` : '')),
    getOt: (oid) => request('GET', '/ot/' + id(oid)),
    otCreate: (d) => request('POST', '/ot', d),
    otConfirmDay: (date, note) => request('POST', '/ot/confirm-day', { date, note }),
    otUpdate: (oid, d) => request('PUT', '/ot/' + id(oid), d),
    otAction: (oid, action, data) => request('POST', '/ot/' + id(oid) + '/actions', Object.assign({ action }, data)),
    listLeave: (range) => request('GET', '/leave' + (range && (range.from || range.to) ? `?from=${range.from || ''}&to=${range.to || ''}` : '')),
    getLeave: (lid) => request('GET', '/leave/' + id(lid)),
    leaveCreate: (d) => request('POST', '/leave', d),
    leaveAction: (lid, action, data) => request('POST', '/leave/' + id(lid) + '/actions', Object.assign({ action }, data)),
    leaveBalances: (year) => request('GET', '/leave/balances?year=' + Number(year)),
    leaveSetQuota: (userId, year, type, days) => request('PUT', '/leave/quotas', { userId, year, type, days }),
    listHolidays: () => request('GET', '/leave/holidays'),
    saveHoliday: (date, name) => request('PUT', '/leave/holidays/' + id(date), { name }),
    deleteHoliday: (date) => request('DELETE', '/leave/holidays/' + id(date)),
    shiftRoster: (from, to) => request('GET', `/shift/roster?from=${id(from)}&to=${id(to)}`),
    shiftSet: (code, day, shift, note) => request('PUT', '/shift/days/' + id(code) + '/' + id(day), { shift, note }),
    listShiftStaff: () => request('GET', '/shift/staff'),
    shiftStaffSave: (p) => request('PUT', '/shift/staff', p),
    listAssets: () => request('GET', '/assets'),
    listTechnicians: () => request('GET', '/technicians'),
    listPeople: () => request('GET', '/people'),
    // คืน { at, changes: [{ id, number, title, to, kind }] } ของสิ่งที่เปลี่ยนตั้งแต่ `since`
    sync: (since) => request('GET', '/sync?since=' + id(since || ''))
  };
};

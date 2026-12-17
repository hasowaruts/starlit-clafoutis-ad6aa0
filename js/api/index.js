// เลือกแหล่งข้อมูลตาม APP_CONFIG.mode: 'mock' (จำลองใน browser), 'supabase' (ฐานข้อมูลจริง), 'api' (Backend ของตัวเอง)
window.MFN = window.MFN || {};
MFN.api = (function (cfg) {
  if (cfg.mode === 'supabase') {
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || /YOUR-/.test(cfg.supabaseUrl + cfg.supabaseAnonKey)) {
      alert('ยังไม่ได้ตั้งค่า Supabase ใน js/config.js (supabaseUrl / supabaseAnonKey) — ใช้โหมดจำลองแทน');
      return MFN.MockApi(cfg);
    }
    try { return MFN.SupabaseApi(cfg); } catch (e) {
      alert(e.message + ' — ใช้โหมดจำลองแทน');
      return MFN.MockApi(cfg);
    }
  }
  if (cfg.mode === 'api') return MFN.ApiClient(cfg);
  return MFN.MockApi(cfg);
})(APP_CONFIG);

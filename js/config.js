// ค่าตั้งค่าระบบ
window.APP_CONFIG = {
  // แหล่งข้อมูล:
  //   'mock'     = ข้อมูลจำลองใน browser เครื่องนี้ (ทดลองใช้)
  //   'supabase' = ฐานข้อมูลจริงบน Supabase (ใช้ร่วมกันทุกเครื่อง) — ตั้งค่า 3 บรรทัดด้านล่างก่อน
  //   'api'      = Backend ของตัวเอง (ดู README หัวข้อ API Contract)
  mode: 'supabase',

  // ---- Supabase: โปรเจกต์ "Maintenance Fix Notice System" (Project Settings → API) ----
  supabaseUrl: 'https://nsesbywcpoyssrkfgwpr.supabase.co',
  // anon key เปิดเผยได้ (ความปลอดภัยอยู่ที่ Row Level Security) — ห้ามใส่ service_role / secret key ที่นี่เด็ดขาด
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5zZXNieXdjcG95c3Nya2Znd3ByIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA2NjQ3MDEsImV4cCI6MjEwNjI0MDcwMX0.PTvYtwzlcvORhd5QoUXNTW19uDg5s4wSviOgaTtl_-Y',
  loginEmailDomain: 'mfn.local',      // ต้องตรงกับ LOGIN_EMAIL_DOMAIN ของ Edge Function admin-users
  companyEmailDomain: 'alfredo.co.th', // รับเฉพาะอีเมลบริษัท (ต้องตรงกับ ALLOWED_EMAIL_DOMAINS ของ Edge Function)
  // อีเมลที่ใช้ร่วมกันได้หลายบัญชี: { อีเมล: จำนวนบัญชีสูงสุด } — ต้องตรงกับตาราง shared_emails ในฐานข้อมูล (ฐานข้อมูลเป็นตัวตัดสิน)
  sharedEmails: { 'maintenance@alfredo.co.th': 50 },

  // URL ของ Backend-for-Frontend (ใช้เมื่อ mode = 'api')
  apiBaseUrl: '/api',

  // ความถี่ในการดึงสถานะล่าสุด (มิลลิวินาที) — โหมด supabase มี Realtime แจ้งทันทีอยู่แล้ว
  pollIntervalMs: 15000,

  // โหมด mock: จำลองการเปลี่ยนสถานะที่เกิดขึ้นฝั่ง D365
  simulateD365Updates: true,

  // ฟังก์ชันคืน Promise<string> ของ access token (โหมด api เท่านั้น)
  getAccessToken: null,

  // บริษัท (DataAreaId) ใน D365
  dataAreaId: 'USMF'
};

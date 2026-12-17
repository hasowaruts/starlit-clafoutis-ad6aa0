// Service worker: ทำให้ติดตั้งเป็นแอปบนมือถือได้ (PWA) และเปิดได้เร็วขึ้น
// หลักการ: ดึงจากเว็บก่อนเสมอ (ได้ไฟล์ล่าสุดทันทีหลัง deploy) — ถ้าออฟไลน์จึงใช้ไฟล์ที่เก็บไว้ / หน้าแจ้งออฟไลน์
// ไม่เก็บข้อมูลจากฐานข้อมูล (Supabase) หรือไฟล์จากโดเมนอื่น
const CACHE = 'mfn-shell-v2';
const PRECACHE = ['./offline.html', './icons/icon-192.png', './icons/icon-512.png', './icons/favicon-32.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mfn-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;            // Supabase / CDN: ให้เบราว์เซอร์จัดการเอง
  e.respondWith((async () => {
    try {
      const res = await fetch(req);   // Netlify ตอบ max-age=0 + must-revalidate อยู่แล้ว → ได้ไฟล์ล่าสุดเสมอ
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('./offline.html');
      throw err;
    }
  })());
});

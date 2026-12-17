// ระบบ Stock อะไหล่คงคลัง: ประเภท สถานะ สิทธิ์ QR และตัวช่วยร่วม — ใช้ทั้งหน้าจอและ mockApi
// กฎต้องตรงกับ stock_* ในฐานข้อมูล (supabase/schema.sql หัวข้อ 20)
MFN.STOCK = (function () {
  const categories = {
    CON: { th: 'อุปกรณ์สิ้นเปลืองและอุปกรณ์ป้องกัน', short: 'สิ้นเปลือง/PPE', en: 'Consumables & PPE/Safety' },
    PNE: { th: 'อุปกรณ์ระบบนิวเมติกส์และไฮดรอลิกส์', short: 'นิวเมติกส์/ไฮดรอลิกส์', en: 'Pneumatic & Hydraulic' },
    FLU: { th: 'อุปกรณ์ส่งถ่ายของเหลวและก๊าซ', short: 'ของเหลว/ก๊าซ', en: 'Fluid Handling' },
    ELE: { th: 'อุปกรณ์ไฟฟ้าและควบคุม', short: 'ไฟฟ้า/ควบคุม', en: 'Electrical & Automation' },
    PWR: { th: 'อุปกรณ์ส่งกำลัง', short: 'ส่งกำลัง', en: 'Power Transmission' }
  };
  const status = {
    UNCOUNTED: { th: 'ยังไม่ตรวจนับ', tone: 'gray' },
    OUT: { th: 'หมด', tone: 'red' },
    LOW: { th: 'ต่ำกว่า Min', tone: 'orange' },
    ORDERED: { th: 'สั่งซื้อแล้ว', tone: 'blue' },
    OK: { th: 'ปกติ', tone: 'green' }
  };
  const kinds = { ISSUE: { th: 'เบิก', tone: 'orange' }, RECEIVE: { th: 'รับเข้า', tone: 'green' }, COUNT: { th: 'ตรวจนับ/ปรับยอด', tone: 'gray' } };
  const refTypes = { REQUEST: 'ใบแจ้งซ่อม', PM: 'งาน PM', ASSET: 'เครื่องจักร', OTHER: 'อื่นๆ', PO: 'PR/PO' };
  const roles = {
    view: ['admin', 'manager', 'supervisor', 'engineer', 'technician', 'clerk', 'trainee'], // ดู + เบิก
    manage: ['admin', 'manager', 'supervisor', 'clerk'],                                   // รับเข้า ตรวจนับ ตั้ง Min สั่งซื้อ แก้ไขรายการ
    ack: ['admin', 'manager', 'supervisor'],                                               // รับทราบการเบิก
    alert: ['admin', 'manager', 'supervisor', 'clerk']                                     // ได้รับแจ้งเตือนอะไหล่ถึง Min
  };
  const can = (what, role) => (roles[what] || []).includes(role);

  const num = (v) => Number(v || 0);
  const fmtQ = (v) => (Math.round(num(v) * 100) / 100).toLocaleString('th-TH', { maximumFractionDigits: 2 });
  // ต่ำกว่า Min = ตรวจนับแล้ว และคงเหลือ ≤ Min (Min = 0 คือไม่ติดตาม)
  const isLow = (it) => it.active !== false && it.counted && num(it.minQty) > 0 && num(it.qty) <= num(it.minQty);
  const needOrder = (it) => isLow(it) && it.orderStatus !== 'ORDERED';
  function stateOf(it) {
    if (!it.counted) return 'UNCOUNTED';
    if (isLow(it) && it.orderStatus === 'ORDERED') return 'ORDERED';
    if (num(it.qty) <= 0) return 'OUT';
    if (isLow(it)) return 'LOW';
    return 'OK';
  }
  // จำนวนสั่งซื้อแนะนำ: ใช้ค่าที่ตั้งไว้ ไม่งั้นเติมให้ถึง 2 เท่าของ Min
  const suggest = (it) => (num(it.reorderQty) > 0 ? num(it.reorderQty) : Math.max(1, Math.ceil(num(it.minQty) * 2 - num(it.qty))));

  // QR: เป็นลิงก์ของหน้าอะไหล่ → สแกนด้วยกล้องมือถือทั่วไปก็เปิดหน้าเบิกได้ทันที
  const baseUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '');
  const qrText = (code) => `${baseUrl()}#/stock/i/${encodeURIComponent(code)}`;
  // อ่านค่าจาก QR / ที่พิมพ์: รับทั้งลิงก์ และรหัสอย่างเดียว (เช่น CON-0001)
  function parseScan(text) {
    const s = String(text || '').trim();
    const m = s.match(/#\/stock\/i\/([^?#\s]+)/) || s.match(/\b([A-Z]{3}-\d{4})\b/i);
    return m ? decodeURIComponent(m[1]).toUpperCase() : '';
  }
  // รูปที่นำเข้าเป็นไฟล์บนเว็บ (stock-img/...) · รูปที่อัปโหลดภายหลังอยู่ใน Storage (ต้องขอลิงก์ชั่วคราว)
  const isStaticImg = (p) => !!p && (/^stock-img\//.test(p) || /^data:/.test(p) || /^https?:/.test(p));

  // โหลดไลบรารีจาก CDN เมื่อจำเป็นเท่านั้น
  const loaded = {};
  function loadScript(url) {
    if (!loaded[url]) {
      loaded[url] = new Promise((res, rej) => {
        const s = document.createElement('script'); s.src = url; s.async = true;
        s.onload = res; s.onerror = () => { delete loaded[url]; rej(new Error('โหลดไลบรารีไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ต')); };
        document.head.appendChild(s);
      });
    }
    return loaded[url];
  }
  const libs = {
    qr: () => loadScript('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js').then(() => window.qrcode),
    jsqr: () => loadScript('https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js').then(() => window.jsQR),
    xlsx: () => loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js').then(() => window.XLSX)
  };
  // QR เป็น SVG (คมชัดตอนพิมพ์)
  async function qrSvg(text, cell) {
    const qrcode = await libs.qr();
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: cell || 3, margin: 2, scalable: true });
  }
  // ส่งออก Excel (.xlsx): rows = array of objects (key = หัวคอลัมน์), widths = ความกว้างแต่ละคอลัมน์ (ตัวอักษร)
  async function exportXlsx(fileName, sheets) {
    const XLSX = await libs.xlsx();
    const wb = XLSX.utils.book_new();
    sheets.forEach(({ name, rows, widths }) => {
      // ค่า Date ในแถว → เซลล์วันที่ของ Excel (กรอง/เรียงได้)
      const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{}], { cellDates: true, dateNF: 'dd/mm/yyyy' });
      if (widths) ws['!cols'] = widths.map((w) => ({ wch: w }));
      if (rows.length) ws['!autofilter'] = { ref: ws['!ref'] };
      ws['!freeze'] = { xSplit: 0, ySplit: 1 };
      XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
    });
    XLSX.writeFile(wb, fileName);
  }

  return { categories, status, kinds, refTypes, roles, can, num, fmtQ, isLow, needOrder, stateOf, suggest, qrText, parseScan, isStaticImg, libs, loadScript, qrSvg, exportXlsx };
})();

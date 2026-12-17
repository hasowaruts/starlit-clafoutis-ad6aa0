// การจัดการพลังงาน — อ่านค่าการใช้ไฟฟ้า / LPG จากไฟล์ Excel และ PDF (ทำงานใน browser ทั้งหมด ไม่ส่งไฟล์ออกไปที่ใด และไม่เก็บไฟล์)
// รองรับ: บิลค่าไฟ กฟภ. (PDF จากระบบ + สแกน/ถ่ายรูป ผ่าน OCR) · ใบแจ้งหนี้ / รายงาน Solar (Green Yellow) · ใบแจ้งหนี้ LPG (PDF)
//         Excel บันทึกรับ LPG (ถัง) · Excel ตารางสรุปรายเดือน (1 แถว = 1 เดือน)
// ผลลัพธ์ = รายการ "แหล่งข้อมูล" (source) ต่อเดือน ให้ผู้ใช้ตรวจ/แก้ก่อนบันทึก
window.MFN = window.MFN || {};
MFN.ENIMP = (function () {
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  const KINDS = {
    pea: 'บิลค่าไฟ กฟภ.', solar: 'Solar (ใบแจ้งหนี้)', solarTech: 'Solar (รายงานผลิต)', lpg: 'LPG', lpgLog: 'LPG (บันทึกรับถัง)',
    table: 'ตารางสรุปรายเดือน', water: 'บิลค่าน้ำ (ไม่ใช่พลังงาน)', unknown: 'อ่านรูปแบบไม่ได้'
  };
  const TH_M = [['ม.ค', 'มกรา', 'jan'], ['ก.พ', 'กุมภา', 'feb'], ['มี.ค', 'มีนา', 'mar'], ['เม.ย', 'เมษา', 'apr'], ['พ.ค', 'พฤษภา', 'may'], ['มิ.ย', 'มิถุนา', 'jun'],
    ['ก.ค', 'กรกฎา', 'jul', 'กรกฏา'], ['ส.ค', 'สิงหา', 'aug'], ['ก.ย', 'กันยา', 'sep'], ['ต.ค', 'ตุลา', 'oct'], ['พ.ย', 'พฤศจิกา', 'nov'], ['ธ.ค', 'ธันวา', 'dec']];
  const pad = (n) => String(n).padStart(2, '0');
  const ce = (y) => (y > 2400 ? y - 543 : y < 100 ? 2000 + y : y);            // ปี พ.ศ. / 2 หลัก → ค.ศ.
  const ymOf = (y, m) => `${ce(+y)}-${pad(+m)}`;
  const num = (s) => { if (s == null || s === '') return null; const x = parseFloat(String(s).replace(/[,\s]/g, '')); return isFinite(x) ? x : null; };
  const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);
  const near = (a, b, tol) => a != null && b != null && Math.abs(a - b) <= (tol == null ? 0.05 : tol);
  const monthIdx = (s) => {
    const t = String(s || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!t) return 0;
    const i = TH_M.findIndex((ks) => ks.some((k) => t.startsWith(k.replace(/\./g, '')) || t.startsWith(k)));
    return i + 1;
  };

  // ---------- โหลดไลบรารี ----------
  const load = (src) => (MFN.STOCK && MFN.STOCK.loadScript ? MFN.STOCK.loadScript(src) : Promise.reject(new Error('โหลดไลบรารีไม่ได้')));
  async function pdfDoc(data) {
    await load(PDFJS + 'pdf.min.js');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
    return window.pdfjsLib.getDocument({ data }).promise;
  }
  // ข้อความในหน้า PDF → บรรทัด (รวมชิ้นที่อยู่แนวเดียวกัน เรียงบน→ล่าง ซ้าย→ขวา)
  async function pdfText(doc, maxPages) {
    const out = [];
    for (let n = 1; n <= Math.min(doc.numPages, maxPages || 4); n++) {
      const items = (await (await doc.getPage(n)).getTextContent()).items.filter((it) => it.str && it.str.trim());
      const rows = [];
      items.forEach((it) => {
        const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || 10;
        let r = rows.find((q) => Math.abs(q.y - y) <= Math.max(2, h * 0.35));
        if (!r) { r = { y, h, parts: [] }; rows.push(r); }
        r.parts.push({ x, w: it.width || 0, s: it.str });
      });
      rows.sort((a, b) => b.y - a.y);
      rows.forEach((r) => {
        r.parts.sort((a, b) => a.x - b.x);
        let s = '', end = null;
        r.parts.forEach((p) => { s += (end != null && p.x - end > r.h * 0.25 ? ' ' : '') + p.s; end = p.x + p.w; });
        out.push(s);
      });
    }
    return out;
  }
  // PDF ที่เป็นภาพสแกน: วาดหน้าเป็นภาพแล้วอ่านตัวอักษร (OCR) — ตัวเลข/อักษรอังกฤษ ใช้ตำแหน่งในตารางของบิลแทนคำภาษาไทย
  let tessWorker = null;
  async function ocrPdf(doc, onStep) {
    await load(TESS);
    if (!tessWorker) {
      if (onStep) onStep('กำลังโหลดตัวอ่านภาพ (OCR) ครั้งแรก…');
      tessWorker = await window.Tesseract.createWorker('eng');
      await tessWorker.setParameters({ preserve_interword_spaces: '1' });
    }
    const lines = [], thumbs = [];
    for (let n = 1; n <= Math.min(doc.numPages, 2); n++) {
      if (onStep) onStep(`กำลังอ่านภาพหน้า ${n}/${Math.min(doc.numPages, 2)} (OCR)…`);
      const page = await doc.getPage(n);
      const v1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(3, 2200 / v1.width) });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      const { data } = await tessWorker.recognize(c);
      String(data.text || '').split('\n').forEach((l) => { if (l.trim()) lines.push(l.replace(/\s+/g, ' ').trim()); });
      // ภาพย่อไว้ให้ผู้ใช้เทียบตอนตรวจค่า
      const t = document.createElement('canvas'); t.width = 900; t.height = Math.round(vp.height * (900 / vp.width));
      t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
      thumbs.push(t.toDataURL('image/jpeg', 0.75));
    }
    return { lines, thumbs };
  }
  // ตัวอย่างหน้าแรกของ PDF (ทั้งแบบข้อความ) สำหรับเทียบค่า
  async function pdfThumb(doc) {
    const page = await doc.getPage(1);
    const v1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: 900 / v1.width });
    const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    return c.toDataURL('image/jpeg', 0.75);
  }

  // บิล กฟภ. แบบ PDF จากระบบ: ฟอนต์ฝังรหัสตัวเลขไว้เป็นอักษรอื่น (Ř–š = 0–9) → แปลงกลับ
  const decodePea = (s) => String(s).replace(/[Ř-š]/g, (c) => String(c.charCodeAt(0) - 0x158)).replace(/\u0011/g, '.').replace(/\u0012/g, '/').replace(/[\u0000-\u0010\u0013-\u001f]/g, ' ');
  const moneyAll = (text) => (text.match(/-?\d{1,3}(?:,\d{3})+\.\d{2}(?!\d)|-?\d+\.\d{2}(?!\d)/g) || []).map(num);

  // ---------- บิลค่าไฟ กฟภ. (อัตรา TOU: P = On-Peak, OP = Off-Peak, H = Holiday) ----------
  function parsePea(rawLines) {
    // ทำความสะอาด (รองรับข้อความจาก OCR): ตัด | · ตัวเลขที่ติด , ) ] ท้าย · "Pp"/"op" → P/OP
    const L = rawLines.map(decodePea).map((l) => l.replace(/[|]/g, ' ').replace(/(\d)[,)\]}](?=\s|$)/g, '$1').replace(/[([{](?=\d)/g, ' ')
      .replace(/(^|[^A-Za-z])(?:Pp|pP|pp)(?=\s+\d)/g, '$1P').replace(/(^|[^A-Za-z])(?:op|Op|oP|0P)(?=\s+\d)/g, '$1OP').replace(/\s+/g, ' '));
    const text = L.join('\n');
    // ตัวคูณมิเตอร์ + วันที่อ่านหน่วย (เช่น "22-33 KV 3000 31/10/2569")
    let mult = null, read = null;
    const mk = text.match(/KV\s+(\d{2,5})\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
    if (mk) { mult = +mk[1]; read = { d: +mk[2], m: +mk[3], y: ce(+mk[4]) }; }
    // แถวมิเตอร์: <P|OP|H> เลขอ่านครั้งหลัง เลขอ่านครั้งก่อน ค่า [จำนวนเงิน]
    const rows = [];
    L.forEach((l, li) => {
      const re = /(?:^|[^A-Za-z])(OP|P|H)\s+([\d,]+\.\d+)\s+([\d,]+\.\d+)\s+([\d,]+\.\d+)(?:\s+([\d,]+\.\d{2})(?!\d))?/g;
      let m;
      while ((m = re.exec(l))) rows.push({ li, t: m[1], r1: num(m[2]), r2: num(m[3]), v: num(m[4]), baht: m[5] ? num(m[5]) : null });
    });
    if (!mult) {   // เดาตัวคูณจากแถวมิเตอร์
      const ms = rows.map((r) => (r.r1 - r.r2 > 0 ? Math.round(r.v / (r.r1 - r.r2)) : 0)).filter((x) => x > 0);
      mult = ms.sort((a, b) => ms.filter((x) => x === b).length - ms.filter((x) => x === a).length)[0] || null;
    }
    const demand = {}, energy = {};
    rows.forEach((r) => {
      const isEnergy = r.v > 20000 || Object.keys(demand).length >= 3 || (demand[r.t] && !energy[r.t]);
      if (isEnergy) { if (!energy[r.t]) energy[r.t] = r; } else if (!demand[r.t]) demand[r.t] = r;
    });
    const eRows = Object.values(energy);
    if (!eRows.length) return null;
    const kwh = eRows.reduce((s, r) => s + r.v, 0);
    // กิโลวาร์: เลขอ่าน 2 ค่า + ค่า (ตรงกับตัวคูณ) ที่อยู่หลังแถวพลังงาน และไม่ใช่แถว P/OP/H
    const lastE = Math.max(...eRows.map((r) => r.li));
    let kvar = null;
    for (let i = lastE; i < L.length && kvar == null; i++) {
      const l = L[i].replace(/(?:^|[^A-Za-z])(OP|P|H)\s+[\d,]+\.\d+\s+[\d,]+\.\d+\s+[\d,]+\.\d+/g, ' ');
      const m = l.match(/([\d,]+\.\d{3})\s+([\d,]+\.\d{3})\s+([\d,]+\.\d{2})(?!\d)/);
      if (m && (!mult || near((num(m[1]) - num(m[2])) * mult, num(m[3]), 2))) kvar = num(m[3]);
    }
    // ยอดเงิน: รวมทั้งสิ้น = ค่ามากสุด · ก่อน VAT + VAT 7% = รวม · Ft = หน่วย × อัตรา Ft
    const money = moneyAll(text).filter((x) => x != null);
    let total = money.length ? Math.max(...money) : null;
    let sub = null, vat = null;
    // ก่อน VAT (a) + VAT 7% (b): เลือกคู่ที่ a มากที่สุด (OCR อาจอ่านบรรทัดยอดรวมไม่ได้ → คำนวณยอดรวมจากคู่นี้)
    [...new Set(money)].sort((x, y) => y - x).some((a) => {
      const b = money.find((x) => x > 0 && near(x, a * 0.07, 0.03));
      if (b == null || a < 1000) return false;
      sub = a; vat = b; if (!near(total, a + b, 0.03) && total < a + b + 1) total = r2(a + b);
      return true;
    });
    const rates = [...new Set((text.match(/-?\b0\.\d{4}\b/g) || []).map(num))].filter((x) => x);
    let ft = null;
    for (const rt of rates) { const f = money.find((x) => near(x, kwh * rt, 1.5)); if (f != null) { ft = rt < 0 ? -Math.abs(f) : f; break; } }
    if (ft == null && rates.length === 0 && money.some((x) => x === 0)) ft = 0;
    // ค่าไฟฟ้าฐาน + ค่าเพาเวอร์แฟคเตอร์: ฐาน = ค่าพลังไฟฟ้า + ค่าพลังงาน + ค่าบริการ · PF = ก่อน VAT − ฐาน − Ft
    const rowBaht = Object.values(demand).concat(eRows).reduce((s, r) => s + (r.baht || 0), 0);
    let pf = null;
    if (sub != null && ft != null) {
      const cands = money.filter((b) => b >= rowBaht - 0.05 && b - rowBaht < 3000 && b <= sub).map((b) => r2(sub - ft - b)).filter((p) => p >= -0.05);
      if (cands.length) pf = Math.max(0, Math.min(...cands));
    }
    const sumOk = money.some((x) => near(x, kwh, 0.5)) || text.includes(kwh.toLocaleString('en-US', { minimumFractionDigits: 2 }));
    let ym = null;
    if (read) ym = read.d <= 5 ? ymOf(read.m === 1 ? read.y - 1 : read.y, read.m === 1 ? 12 : read.m - 1) : ymOf(read.y, read.m);
    else { const pm = rawLines.join('\n').match(/\((\d{1,2})\/(25\d\d|20\d\d)\)/) || text.match(/(?:^|\s)(\d{1,2})\/(25\d\d)(?=\s|$)/m); if (pm && +pm[1] >= 1 && +pm[1] <= 12) ym = ymOf(pm[2], pm[1]); }   // "ประจำเดือน… (02/2569)"
    const warn = [];
    if (sub == null) warn.push('หา "ยอดก่อน VAT" ไม่พบ');
    if (kvar == null) warn.push('หาค่ากิโลวาร์ไม่พบ');
    if (!ym) warn.push('ไม่พบเดือนของบิล — โปรดเลือกเดือน');
    if (ft == null) warn.push('หาค่า Ft ไม่พบ');
    if (!sumOk) warn.push('ตรวจยอดหน่วยรวมไม่ได้');
    if (Object.keys(energy).length < 2) warn.push('อ่านแถวพลังงานได้ไม่ครบ');
    return {
      kind: 'pea', ym, kwh: r2(kwh), kwhOn: energy.P ? energy.P.v : null, kwhOff: energy.OP ? energy.OP.v : null, kwhHol: energy.H ? energy.H.v : null,
      kwDemand: demand.P ? demand.P.v : Object.values(demand).reduce((m, r) => Math.max(m, r.v), 0) || null,
      ftBaht: ft, kvar, pfBaht: pf, elecBaht: sub != null ? sub : total != null ? r2(total / 1.07) : null, vatBaht: vat != null ? vat : total != null ? r2(total - total / 1.07) : null,
      info: (read ? `อ่านหน่วย ${pad(read.d)}/${pad(read.m)}/${read.y + 543}` : '') + (mult ? ` · ตัวคูณ ${mult}` : '') + (total ? ` · รวม VAT ${total.toLocaleString('th-TH', { minimumFractionDigits: 2 })}` : ''),
      warn
    };
  }

  // ---------- Solar: ใบแจ้งหนี้ (Green Yellow) / รายงานผลิต ----------
  function parseSolarInvoice(lines) {
    const t = lines.join('\n');
    const per = t.match(/Period\s*:?\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
    const on = t.match(/On-?Peak.*?\s([\d,]+\.\d{3})\s+([\d.]+)\s+([\d,]+\.\d{2})(?!\d)/i);
    const off = t.match(/Off-?Peak.*?\s([\d,]+\.\d{3})\s+([\d.]+)\s+([\d,]+\.\d{2})(?!\d)/i);
    if (!on && !off) return null;
    const ft = t.match(/Ft\s*Cost\s+([\d,]+\.\d+)\s+(-?[\d.]+)\s+(-?[\d,]+\.\d{2})/i);
    const sub = t.match(/Sub\s*total\s*([\d,]+\.\d{2})/i), vat = t.match(/VAT\s*7\s*%\s*([\d,]+\.\d{2})/i);
    const kOn = on ? num(on[1]) : 0, kOff = off ? num(off[1]) : 0;
    const warn = [];
    if (!per) warn.push('ไม่พบรอบเดือน (Period)');
    if (!sub) warn.push('ไม่พบยอด Subtotal');
    return { kind: 'solar', ym: per ? ymOf(per[3], per[2]) : null, kwh: r2(kOn + kOff), kwhOn: kOn || null, kwhOff: kOff || null, solarKwh: r2(kOn + kOff),
      ftBaht: ft ? num(ft[3]) : null, elecBaht: sub ? num(sub[1]) : null, solarBaht: sub ? num(sub[1]) : null, vatBaht: vat ? num(vat[1]) : null,
      info: per ? `รอบ ${per[1]}/${per[2]}/${per[3]} – ${per[4]}/${per[5]}/${per[6]}` : '', warn };
  }
  function parseSolarTech(lines) {
    const t = lines.join('\n').replace(/\s+/g, ' ');
    const m = t.match(/TotalProduction\s*\(kWh\)\s*([\d,]+\.\d+)\s*On-?PeakProduction\s*\(kWh\)\s*([\d,]+\.\d+)\s*Off-?PeakProduction\s*\(kWh\)\s*([\d,]+\.\d+)/i);
    if (!m) return null;
    const mo = t.match(/DailyProduction\s*-\s*([A-Za-z]+)\s*(\d{4})/i) || t.match(/Dateofreport\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
    let ym = null;
    if (mo && mo.length === 3) ym = monthIdx(mo[1]) ? ymOf(mo[2], monthIdx(mo[1])) : null;
    else if (mo) ym = ymOf(mo[3], mo[2]);
    return { kind: 'solarTech', ym, kwh: num(m[1]), kwhOn: num(m[2]), kwhOff: num(m[3]), solarKwh: num(m[1]), elecBaht: null,
      info: 'รายงานผลิตไฟฟ้า (ไม่มีจำนวนเงิน)', warn: [] };
  }

  // ---------- LPG ใบแจ้งหนี้ (PDF) ----------
  function parseLpgPdf(lines, opt) {
    const t = lines.join('\n');
    if (!/LPG|ก๊าซ|แก๊ส|แก๊ซ|PROPANE|BUTANE|\bGAS\b/i.test(t)) return null;
    let kg = null, unit = '';
    const q = [...t.matchAll(/([\d,]+(?:\.\d+)?)\s*(กิโลกรัม|กก\.?|KGS?\b|Kg\b|kg\b|ลิตร|LTRS?\b|LITRES?\b|LITERS?\b|L\b|ถัง)/gi)]
      .map((m) => ({ v: num(m[1]), u: m[2].toLowerCase() })).filter((x) => x.v > 0);
    const pick = (re) => q.filter((x) => re.test(x.u)).sort((a, b) => b.v - a.v)[0];
    const kgQ = pick(/กิโลกรัม|กก|kg/), lQ = pick(/ลิตร|ltr|litre|liter|^l$/), cyl = pick(/ถัง/);
    if (kgQ) { kg = kgQ.v; unit = 'kg'; }
    else if (lQ) { kg = r2(lQ.v * opt.density); unit = `${lQ.v.toLocaleString('th-TH')} ลิตร × ${opt.density} kg/ลิตร`; }
    else if (cyl) { kg = cyl.v * opt.cylKg; unit = `${cyl.v} ถัง × ${opt.cylKg} kg`; }
    const money = moneyAll(t).filter((x) => x != null), total = money.length ? Math.max(...money) : null;
    let sub = null;
    for (const a of money) if (money.some((x) => near(x, a * 0.07, 0.03) && near(a + x, total, 0.03))) { sub = a; break; }
    const d = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    return { kind: 'lpg', ym: d ? ymOf(d[3], d[2]) : null, lpgKg: kg, lpgBaht: sub != null ? sub : total,
      info: unit ? `ปริมาณ: ${unit}` : '', warn: ['ใบแจ้งหนี้ LPG ยังไม่เคยเห็นรูปแบบนี้ — โปรดตรวจตัวเลข'].concat(kg == null ? ['หาปริมาณ (kg/ลิตร/ถัง) ไม่พบ'] : []) };
  }

  // ---------- อ่าน PDF ----------
  async function readPdf(file, opt, onStep) {
    const doc = await pdfDoc(new Uint8Array(await file.arrayBuffer()));
    let lines = await pdfText(doc, 4), thumbs = [], ocr = false;
    if (lines.join('').replace(/\s/g, '').length < 40) {   // ไม่มีข้อความ = ภาพสแกน
      const o = await ocrPdf(doc, onStep); lines = o.lines; thumbs = o.thumbs; ocr = true;
    } else {
      try { thumbs = [await pdfThumb(doc)]; } catch (e) { thumbs = []; }
    }
    const t = lines.join('\n');
    let s = null;
    if (/Green\s*Yellow|INV-S\d/i.test(t) && /Peak/i.test(t)) s = parseSolarInvoice(lines);
    if (!s && /Performance\s*Report|TotalProduction/i.test(t.replace(/\s/g, ''))) s = parseSolarTech(lines);
    if (!s && /ค่าน้ำ|WATER|\bM3\b|ROJANA/i.test(t) && !/KV/i.test(t)) s = { kind: 'water', warn: [], info: 'ไม่นำเข้า (ไม่ใช่ไฟฟ้า/LPG)' };
    if (!s) s = parsePea(lines);
    if (!s) s = parseLpgPdf(lines, opt);
    if (!s) s = { kind: 'unknown', warn: ['อ่านรูปแบบไฟล์นี้ไม่ได้ — กรอกค่าเองได้'], info: '' };
    if (ocr && s.warn) s.warn.unshift('อ่านจากภาพสแกน (OCR) — โปรดเทียบตัวเลขกับภาพ');
    return [Object.assign(s, { file: file.name, thumbs, ocr })];
  }

  // ---------- อ่าน Excel ----------
  async function readExcel(file, opt) {
    const XLSX = await MFN.STOCK.libs.xlsx();
    const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
    const out = [];
    wb.SheetNames.forEach((name) => {
      const a = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, blankrows: true, defval: null });
      const log = lpgLog(a, name, opt);
      if (log.length) { out.push(...log); return; }
      out.push(...monthTable(a, name, opt));
    });
    // บันทึก LPG หลายชีตเป็นข้อมูลชุดเดียวกัน (รับเข้า / ใช้งาน) → ใช้ชีต "ยอดเฉลี่ยรายวัน" เท่านั้น (ถ้าไม่มี ใช้ชีตแรก) กันนับซ้ำ
    const logSheets = [...new Set(out.filter((s) => s.kind === 'lpgLog').map((s) => s.sheet))];
    const keep = logSheets.find((n) => /ยอดเฉลี่ยรายวัน/.test(n)) || logSheets.find((n) => /เฉลี่ย/.test(n)) || logSheets[0];
    return out.filter((s) => s.kind !== 'lpgLog' || s.sheet === keep).map((s) => Object.assign(s, { file: file.name }));
  }
  const cellDate = (v) => {
    if (v instanceof Date && !isNaN(v)) return new Date(v.getTime() + 12 * 3600e3);   // กันเวลาโซนเลื่อนวัน
    const m = String(v || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    return m ? new Date(ce(+m[3]), +m[1] - 1, +m[2]) : null;   // ข้อความวันที่จาก Excel (รูปแบบ ว/ด/ป แบบ Excel อังกฤษ)
  };
  // บันทึกรับ LPG: หัวตาราง "วันที่ | จำนวน (ถัง) | … | ราคา (บาท)" (อาจวางหลายตารางในแนวนอน) · ราคาเป็นยอดสะสม
  function lpgLog(a, sheet, opt) {
    const blocks = [];
    a.forEach((row, ri) => (row || []).forEach((c, ci) => {
      if (typeof c === 'string' && /^\s*วันที่\s*$/.test(c)) {
        const hdr = row.slice(ci, ci + 6).map((x) => String(x || ''));
        const qi = hdr.findIndex((h) => /ถัง/.test(h) && /จำนว/.test(h)), pi = hdr.findIndex((h) => /ราคา|บาท/.test(h));
        if (qi > 0) blocks.push({ ri, ci, qc: ci + qi, pc: pi > 0 ? ci + pi : null });
      }
    }));
    if (!blocks.length) return [];
    const kgPer = (() => { for (const row of a.slice(0, 8)) for (const c of row || []) { const m = String(c || '').match(/(\d{2,3})\s*KG/i); if (m) return +m[1]; } return opt.cylKg; })();
    const byYm = new Map();
    blocks.forEach((b) => {
      let prev = null;
      for (let r = b.ri + 1; r < a.length; r++) {
        const row = a[r] || [], d = cellDate(row[b.ci]), q = num(row[b.qc]);
        if (typeof row[b.ci] === 'string' && /วันที่|ประจำเดือน|รายการรับ/.test(row[b.ci])) break;
        if (!d || q == null) { if (/tot|รวม/i.test(String(row[b.ci] || ''))) prev = null; continue; }
        const cum = b.pc != null ? num(row[b.pc]) : null;
        const baht = cum == null ? null : prev != null && cum >= prev ? r2(cum - prev) : cum;
        prev = cum;
        const ym = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
        const g = byYm.get(ym) || { cyl: 0, baht: 0, n: 0 };
        g.cyl += q; g.baht += baht || 0; g.n++; byYm.set(ym, g);
      }
    });
    return [...byYm.entries()].sort().map(([ym, g]) => ({ kind: 'lpgLog', sheet, ym, lpgKg: g.cyl * kgPer, lpgBaht: r2(g.baht),
      info: `ชีต "${sheet}" · ${g.n} ครั้ง · ${g.cyl} ถัง × ${kgPer} kg`, warn: [] }));
  }
  // ตารางสรุปรายเดือน: แถวหัวตารางมีคำว่า "เดือน" · คอลัมน์แยกตามหน่วย (kWh / บาท / kg / ลิตร) และปี (เช่น "ปี 2568")
  function monthTable(a, sheet, opt) {
    const out = [];
    const top = a.slice(0, 4).map((r) => (r || []).join(' ')).join(' ') + ' ' + sheet;
    const sheetLpg = /LPG|ก๊าซ|แก๊ส|เชื้อเพลิง/i.test(top);
    for (let ri = 0; ri < a.length; ri++) {
      const row = (a[ri] || []).map((x) => String(x == null ? '' : x));
      const mc = row.findIndex((h) => /^\s*(เดือน|month)\s*$/i.test(h));
      if (mc < 0) continue;
      const cols = row.map((h, ci) => {
        if (ci === mc || !h.trim()) return null;
        const t = h.toLowerCase();
        if (/%|เปลี่ยนแปลง|เมกะจูล|mj|ร้อยละ/.test(t)) return null;
        const ym = (t.match(/(25\d\d|20\d\d)/) || [])[1];
        const lpg = sheetLpg || /lpg|ก๊าซ|แก๊ส/.test(t);
        let f = null;
        if (/kwh|หน่วย|กิโลวัตต์/.test(t) && !/บาท/.test(t)) f = /solar/.test(t) ? 'solarKwh' : 'kwh';
        else if (/กิโลกรัม|กก|\bkg\b/.test(t)) f = 'lpgKg';
        else if (/ลิตร|liter|litre/.test(t)) f = 'lpgL';
        else if (/บาท|baht|ค่า|cost/.test(t)) f = lpg ? 'lpgBaht' : 'elecBaht';
        else if (/ชิ้น|pcs|ผลิต/.test(t)) f = 'prodPcs';
        return f ? { ci, f, year: ym ? ce(+ym) : null } : null;
      }).filter(Boolean);
      if (!cols.length) continue;
      const titleYear = (top.match(/ปี\s*(25\d\d|20\d\d)/) || [])[1];
      for (let r = ri + 1; r < a.length; r++) {
        const rr = a[r] || [], label = String(rr[mc] == null ? '' : rr[mc]);
        if (/รวม|total/i.test(label) || (!label.trim() && !rr.some((x) => x != null))) break;
        let m = monthIdx(label), y0 = null;
        const dd = cellDate(rr[mc]);
        if (!m && dd) { m = dd.getMonth() + 1; y0 = dd.getFullYear(); }
        if (!m && /^\d{1,2}$/.test(label.trim())) m = +label;
        if (!m) continue;
        const byYear = new Map();
        cols.forEach((c) => {
          const v = num(rr[c.ci]); if (v == null) return;
          const y = c.year || y0 || (titleYear ? ce(+titleYear) : new Date().getFullYear());
          const o = byYear.get(y) || {}; o[c.f] = (o[c.f] || 0) + v; byYear.set(y, o);
        });
        byYear.forEach((o, y) => {
          if (o.lpgL != null) { o.lpgKg = r2((o.lpgKg || 0) + o.lpgL * opt.density); }
          const s = { kind: 'table', sheet, ym: ymOf(y, m), info: `ชีต "${sheet}"` + (o.lpgL != null ? ` · ${o.lpgL} ลิตร × ${opt.density}` : ''), warn: [] };
          ['kwh', 'elecBaht', 'lpgKg', 'lpgBaht', 'prodPcs', 'solarKwh'].forEach((k) => { if (o[k] != null) s[k] = r2(o[k]); });
          if (s.solarKwh && s.kwh != null) s.kwh = r2(s.kwh + s.solarKwh);
          out.push(s);
        });
      }
    }
    return out;
  }

  // ---------- อ่านหลายไฟล์ ----------
  async function readFiles(files, opt, onStep) {
    const all = [];
    for (const f of files) {
      if (onStep) onStep(`กำลังอ่าน ${f.name}…`);
      try {
        const list = /\.(xlsx|xlsm|xls|csv)$/i.test(f.name) ? await readExcel(f, opt)
          : /\.pdf$/i.test(f.name) ? await readPdf(f, opt, onStep)
            : [{ kind: 'unknown', file: f.name, warn: ['รองรับเฉพาะไฟล์ Excel (.xlsx) และ PDF'] }];
        if (!list.length) list.push({ kind: 'unknown', file: f.name, warn: ['ไม่พบตารางที่อ่านได้ในไฟล์นี้'] });
        all.push(...list);
      } catch (e) { all.push({ kind: 'unknown', file: f.name, warn: ['อ่านไฟล์ไม่สำเร็จ: ' + e.message] }); }
    }
    // รายงาน Solar ซ้ำกับใบแจ้งหนี้เดือนเดียวกัน → ไม่ใช้ (ใช้ใบแจ้งหนี้ที่มีจำนวนเงิน)
    all.forEach((s) => {
      if (s.use == null) s.use = !['water', 'unknown'].includes(s.kind);
      if (s.kind === 'solarTech' && all.some((x) => x.kind === 'solar' && x.ym === s.ym)) { s.use = false; s.warn = (s.warn || []).concat(['ซ้ำกับใบแจ้งหนี้ Solar เดือนเดียวกัน']); }
    });
    return all;
  }

  // รวมแหล่งข้อมูลที่เลือกเป็นค่ารายเดือน
  const ELEC = ['kwh', 'elecBaht', 'kwhOn', 'kwhOff', 'kwhHol', 'ftBaht', 'kvar', 'pfBaht', 'solarKwh', 'solarBaht', 'vatBaht'];
  const LPG = ['lpgKg', 'lpgBaht'];
  function aggregate(sources) {
    const m = new Map();
    sources.filter((s) => s.use && s.ym).forEach((s) => {
      const o = m.get(s.ym) || { ym: s.ym, hasElec: false, hasLpg: false, hasProd: false, files: [] };
      ELEC.forEach((k) => { if (s[k] != null && s[k] !== '') { o[k] = r2((o[k] || 0) + +s[k]); o.hasElec = true; } });
      if (s.kwDemand != null && s.kwDemand !== '') { o.kwDemand = Math.max(o.kwDemand || 0, +s.kwDemand); o.hasElec = true; }
      LPG.forEach((k) => { if (s[k] != null && s[k] !== '') { o[k] = r2((o[k] || 0) + +s[k]); o.hasLpg = true; } });
      if (s.prodPcs != null && s.prodPcs !== '') { o.prodPcs = (o.prodPcs || 0) + +s.prodPcs; o.hasProd = true; }
      o.files.push({ file: s.file, kind: s.kind, kwh: s.kwh != null ? +s.kwh : undefined, lpgKg: s.lpgKg != null ? +s.lpgKg : undefined, at: new Date().toISOString() });
      m.set(s.ym, o);
    });
    return [...m.values()].sort((a, b) => a.ym.localeCompare(b.ym));
  }

  return { KINDS, readFiles, aggregate, ELEC, LPG, parsePea, parseSolarInvoice, parseSolarTech, decodePea };
})();

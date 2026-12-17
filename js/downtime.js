// เวลาเครื่องจักรหยุด (Breakdown / Downtime)
// เครื่องหยุด (downAt) → แจ้งซ่อม → ช่างเริ่มซ่อม → (รออะไหล่) → ซ่อมเสร็จ → เครื่องกลับมาเดิน (upAt)
// แต่ละช่วงคำนวณจากเวลาในประวัติสถานะ จึงไม่ต้องให้ช่างจดเวลาเพิ่ม
window.MFN = window.MFN || {};

MFN.downtime = (function () {
  const KINDS = {
    report: { th: 'ก่อนแจ้งซ่อม', color: 'var(--gray)' },
    wait:   { th: 'รอช่างเริ่มซ่อม', color: 'var(--blue)' },
    repair: { th: 'ช่างกำลังซ่อม', color: 'var(--amber)' },
    parts:  { th: 'รออะไหล่', color: 'var(--orange)' },
    after:  { th: 'ซ่อมเสร็จ รอเดินเครื่อง', color: 'var(--teal)' }
  };
  const ORDER = ['report', 'wait', 'repair', 'parts', 'after'];
  const ms = (iso) => new Date(iso).getTime();

  // คืน null ถ้าใบแจ้งซ่อมนี้ไม่ได้ทำให้เครื่องหยุด
  function compute(r, nowMs) {
    if (!r.machineDown || !r.downAt) return null;
    const start = ms(r.downAt);
    const running = !r.upAt;
    const end = Math.max(start, running ? (nowMs || Date.now()) : ms(r.upAt));

    // จุดเปลี่ยนช่วงเวลา: เริ่มนับช่างหลังกด "เริ่มซ่อม" ครั้งแรก
    const marks = [{ at: start, kind: 'report' }, { at: ms(r.createdAt), kind: 'wait' }];
    let started = false;
    (r.history || []).forEach((h) => {
      if (h.status === 'IN_PROGRESS') { started = true; marks.push({ at: ms(h.at), kind: 'repair' }); }
      else if (!started) return;
      else if (h.status === 'WAITING_PARTS') marks.push({ at: ms(h.at), kind: 'parts' });
      else if (h.status === 'COMPLETED') marks.push({ at: ms(h.at), kind: 'after' });
    });
    marks.sort((a, b) => a.at - b.at);

    const by = { report: 0, wait: 0, repair: 0, parts: 0, after: 0 };
    const segs = [];
    marks.forEach((m, i) => {
      const from = Math.max(m.at, start);
      const to = Math.min(i + 1 < marks.length ? marks[i + 1].at : end, end);
      if (to > from) { segs.push({ kind: m.kind, from, to }); by[m.kind] += to - from; }
    });
    const firstRepair = (r.history || []).find((h) => h.status === 'IN_PROGRESS');
    return {
      start, end, running, total: end - start, segs, by,
      response: firstRepair ? Math.max(0, ms(firstRepair.at) - Math.max(start, ms(r.createdAt))) : null
    };
  }

  // ---------- รูปแบบการแสดงผล ----------
  // "45 นาที", "3 ชม. 20 นาที", "2 วัน 4 ชม."
  function dur(t) {
    if (t == null) return '—';
    const min = Math.floor(t / 60000);
    if (min < 1) return 'ไม่ถึง 1 นาที';
    const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
    if (d) return `${d} วัน${h ? ` ${h} ชม.` : ''}`;
    if (h) return `${h} ชม.${m ? ` ${m} นาที` : ''}`;
    return `${m} นาที`;
  }
  // นาฬิกานับเวลา เช่น 27:05:09 (ชั่วโมงเกิน 24 ได้)
  function clock(t) {
    const s = Math.max(0, Math.floor(t / 1000));
    const p = (n) => String(n).padStart(2, '0');
    return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
  }
  const hours = (t) => t / 3600e3;

  // ค่าในช่อง <input type="datetime-local"> (เวลาท้องถิ่น)
  function toLocalInput(v) {
    const d = new Date(v);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

  // แถบสีแสดงสัดส่วนแต่ละช่วงของเวลาเครื่องหยุด
  function barHtml(c) {
    if (!c || !c.total) return '';
    const parts = c.segs.map((s) => {
      const w = ((s.to - s.from) / c.total) * 100;
      return `<i style="width:${w}%;background:${KINDS[s.kind].color}" title="${KINDS[s.kind].th}: ${dur(s.to - s.from)}"></i>`;
    }).join('');
    return `<div class="down-bar" role="img" aria-label="สัดส่วนเวลาเครื่องหยุดแต่ละช่วง">${parts}</div>`;
  }
  function breakdownHtml(c) {
    return `<ul class="down-legend">${ORDER.filter((k) => c.by[k] > 0).map((k) => `
      <li><span class="sw" style="background:${KINDS[k].color}"></span><span>${KINDS[k].th}</span>
        <b>${dur(c.by[k])}</b><span class="muted">${c.total ? Math.round((c.by[k] / c.total) * 100) : 0}%</span></li>`).join('')}</ul>`;
  }

  // ตัวนับเวลาสด: <span data-live-since="เวลาเริ่ม(ms)" data-live="clock|dur">
  setInterval(() => {
    const now = Date.now();
    document.querySelectorAll('[data-live-since]').forEach((el) => {
      const t = now - Number(el.dataset.liveSince);
      el.textContent = el.dataset.live === 'dur' ? dur(t) : clock(t);
    });
  }, 1000);

  return { KINDS, ORDER, compute, dur, clock, hours, toLocalInput, fromLocalInput, barHtml, breakdownHtml };
})();

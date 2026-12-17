// Simulation ไลน์ผลิต: สูตรคำนวณ (ไม่มีหน้าจอ) — ใช้ร่วมกับ js/views/sim.js
// หน่วยเวลา: วินาทีต่อชิ้น (Cycle Time ของทั้งสถานี หารจำนวนคนแล้ว ตามตารางในไฟล์ Simulation Cycle Time.xlsm)
// ชนิดขั้นตอน: man = ใช้คน · mc = เครื่องจักร (op = คนคุมเครื่อง) · wait = รอ/พัก (ไม่มีคน)
// batch = ทำทีละรอบ: CT = นาทีต่อรอบ × 60 ÷ (ชิ้นต่อรอบ × จำนวนตู้/คัน) · group = เครื่องที่ทำงานขนานกัน (รวมกำลัง)
window.MFN = window.MFN || {};
MFN.SIM = (function () {
  const num = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
  const round = (v, d) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

  // เวลาทำงานต่อวัน (วินาที) · Takt = เวลาทำงาน ÷ เป้าหมาย · CT เป้าหมาย = Takt × % ประสิทธิภาพ (ต้องทำให้ได้จริง)
  function settingsOf(std, ov) {
    const s = Object.assign({ hours: std.hours, breakMin: std.breakMin || 0, eff: std.eff || 85, target: std.target }, ov || {});
    const avail = Math.max(0, (num(s.hours) * 60 - (num(s.breakMin) || 0)) * 60);
    const eff = Math.min(100, Math.max(1, num(s.eff) || 100)) / 100;
    const target = num(s.target) || 0;
    const takt = target ? avail / target : null;
    return { hours: num(s.hours), breakMin: num(s.breakMin) || 0, effPct: eff * 100, eff, target, avail, takt, targetCt: takt == null ? null : takt * eff };
  }

  // Cycle Time ของขั้นตอน (Standard หรือ Simulation)
  // ov: { time, man, mc, batch:{min,qty,units}, off } — ค่าว่าง = ใช้ Standard
  function stepCt(st, ov) {
    ov = ov || {};
    const b = st.batch || ov.batch ? Object.assign({}, st.batch || {}, ov.batch || {}) : null;
    const man = st.kind === 'man' ? (num(ov.man) || st.man || 1) : null;
    const mc = st.kind === 'mc' && !b ? (num(ov.mc) || st.mc || 1) : (st.kind === 'mc' ? st.mc || 1 : null);
    let ct = null, how = '';
    if (b && num(b.min) && num(b.qty)) {
      const units = num(b.units) || 1;
      ct = (num(b.min) * 60) / (num(b.qty) * units);
      how = `${num(b.min)} นาที × 60 ÷ (${num(b.qty)} ชิ้น × ${units})`;
    } else {
      const t = num(ov.time) != null ? num(ov.time) : num(st.time);
      if (t != null) {
        ct = t; how = num(ov.time) != null ? 'กรอกเอง' : 'Standard';
        if (st.kind === 'man' && st.man && man !== st.man) { ct = (t * st.man) / man; how += ` × ${st.man} คน ÷ ${man} คน`; }
        if (st.kind === 'mc' && mc !== (st.mc || 1)) { ct = (t * (st.mc || 1)) / mc; how += ` × ${st.mc || 1} ÷ ${mc} เครื่อง`; }
      }
    }
    const counted = !st.info && !ov.off && ct != null && ct > 0;
    const people = st.kind === 'man' ? man : st.kind === 'mc' ? (st.op || 0) * (b ? 1 : mc) : 0;
    return { ct, how, counted, man, mc, batch: b, people };
  }

  // สถานี = ขั้นตอนเดี่ยว หรือ กลุ่มเครื่องขนาน (รวมกำลัง: 1 ÷ Σ(1/CT))
  function stations(line, ovs) {
    const out = []; const groups = {};
    line.steps.forEach((st, i) => {
      const r = stepCt(st, (ovs || {})[i]);
      const row = { i, st, ...r };
      if (st.group && r.counted) {
        let g = groups[st.group];
        if (!g) { g = groups[st.group] = { key: 'g:' + st.group, name: '', members: [], counted: true, people: 0 }; out.push(g); }
        g.members.push(row); g.people += r.people;
        g.name = g.members.map((m) => m.st.name.trim()).join(' + ');
        g.ct = 1 / g.members.reduce((s, m) => s + 1 / m.ct, 0);
        g.how = 'เครื่องทำงานขนาน: 1 ÷ (' + g.members.map((m) => '1/' + round(m.ct, 2)).join(' + ') + ')';
      } else out.push({ key: 's:' + i, name: st.name.trim(), members: [row], counted: r.counted, ct: r.ct, how: r.how, people: r.people, row });
    });
    return out;
  }

  // ผลรวมของไลน์
  function evaluate(line, ovs, setOv) {
    const S = settingsOf(line, setOv);
    const sts = stations(line, ovs);
    const live = sts.filter((s) => s.counted);
    const bn = live.reduce((a, s) => (!a || s.ct > a.ct ? s : a), null);
    const ctB = bn ? bn.ct : null;
    const perDay100 = ctB ? S.avail / ctB : 0;
    const perDay = perDay100 * S.eff;
    const people = sts.reduce((s, x) => s + (x.people || 0), 0);
    const balance = live.length && ctB ? live.reduce((s, x) => s + x.ct, 0) / (live.length * ctB) : null;
    const workHours = S.avail / 3600;
    sts.forEach((s) => {
      s.capDay = s.counted ? (S.avail * S.eff) / s.ct : null;
      s.vsTakt = s.counted && S.takt ? s.ct / S.takt : null;
      s.overTarget = s.counted && S.targetCt != null && s.ct > S.targetCt + 1e-9;
      s.isBn = bn && s.key === bn.key;
    });
    // ลำดับคอขวด: ถ้าแก้คอขวดอันดับ 1 แล้ว คอขวดถัดไปคือใคร และได้ Output เท่าไร
    const ranked = live.slice().sort((a, b) => b.ct - a.ct);
    const cascade = ranked.slice(0, 6).map((s, k) => ({ name: s.name, ct: s.ct, outputIfFixedBefore: (S.avail * S.eff) / s.ct, rank: k + 1 }));
    return { S, sts, live, bn, ctB, perDay, perDay100, perHour: workHours ? perDay / workHours : 0, people, balance,
      productivity: people && workHours ? perDay / (people * workHours) : null, ranked, cascade,
      noData: sts.filter((s) => !s.counted && !s.members.every((m) => m.st.info)).map((s) => s.name) };
  }

  // ทรัพยากรที่ต้องใช้ให้ทุกสถานีมี CT ≤ ctNeed (เพื่อให้ได้ Output ตามเป้า)
  function needFor(s, ctNeed) {
    if (!s.counted || ctNeed == null || ctNeed <= 0) return null;
    if (s.members.length > 1) {   // กลุ่มเครื่องขนาน: เพิ่มเครื่องที่เร็วที่สุดกี่เครื่อง
      const rate = s.members.reduce((a, m) => a + 1 / m.ct, 0), best = s.members.reduce((a, m) => (m.ct < a.ct ? m : a));
      const add = Math.max(0, Math.ceil((1 / ctNeed - rate) * best.ct - 1e-9));
      return { type: 'group', add, machine: best.st.name.trim(), ctAfter: 1 / (rate + add / best.ct), peopleAdd: add * (best.st.op || 0) };
    }
    const r = s.members[0], st = r.st;
    if (r.batch && num(r.batch.min) && num(r.batch.qty)) {
      const units = num(r.batch.units) || 1;
      const needUnits = Math.ceil((num(r.batch.min) * 60) / (num(r.batch.qty) * ctNeed) - 1e-9);
      const maxMin = (ctNeed * num(r.batch.qty) * units) / 60;
      const needQty = Math.ceil((num(r.batch.min) * 60) / (units * ctNeed) - 1e-9);
      return { type: 'batch', units, needUnits, addUnits: Math.max(0, needUnits - units), maxMin, needQty, qty: num(r.batch.qty), min: num(r.batch.min) };
    }
    if (st.kind === 'man') {
      const work = r.ct * r.man;   // วินาทีงานต่อชิ้น (ถ้าทำคนเดียว)
      const need = Math.max(1, Math.ceil(work / ctNeed - 1e-9));
      return { type: 'man', have: r.man, need, add: need - r.man, ctAfter: work / need };
    }
    if (st.kind === 'mc') {
      const work = r.ct * r.mc, need = Math.max(1, Math.ceil(work / ctNeed - 1e-9));
      return { type: 'mc', have: r.mc, need, add: need - r.mc, ctAfter: work / need, peopleAdd: Math.max(0, need - r.mc) * (st.op || 0) };
    }
    return { type: 'wait', ctNow: r.ct };
  }

  // คำแนะนำ (ข้อความ) จากผล evaluate
  function advise(ev) {
    const S = ev.S, out = [];
    if (!ev.bn) return [{ tone: 'warn', text: 'ยังไม่มีข้อมูล Cycle Time เพียงพอ' }];
    const tgt = S.targetCt;
    out.push({ tone: 'info', title: 'Cycle Time ที่เหมาะสม', text: `ให้ได้ ${fmt0(S.target)} ชิ้น/วัน ที่ประสิทธิภาพ ${fmt0(S.effPct)}% ทุกขั้นตอนต้องมี Cycle Time ไม่เกิน <b>${fx(tgt)} วินาที/ชิ้น</b> (Takt ${fx(S.takt)} × ${fmt0(S.effPct)}%)` });
    const over = ev.ranked.filter((s) => s.overTarget);
    if (!over.length) out.push({ tone: 'ok', title: 'ไลน์ทำได้ตามเป้า', text: `ทุกขั้นตอนเร็วกว่า ${fx(tgt)} วิ/ชิ้น · คอขวดคือ <b>${esc(ev.bn.name)}</b> (${fx(ev.bn.ct)} วิ) ได้ประมาณ ${fmt0(ev.perDay)} ชิ้น/วัน` });
    over.slice(0, 8).forEach((s, k) => {
      const n = needFor(s, tgt); let fix = '';
      if (n) {
        if (n.type === 'man') fix = `เพิ่มคน ${n.have} → <b>${n.need} คน</b> (+${n.add}) จะได้ ${fx(n.ctAfter)} วิ/ชิ้น`;
        else if (n.type === 'mc') fix = `เพิ่มเครื่อง ${n.have} → <b>${n.need} เครื่อง</b> (+${n.add})${n.peopleAdd ? ` และคนคุมเครื่อง +${n.peopleAdd}` : ''}`;
        else if (n.type === 'group') fix = `เพิ่มเครื่อง <b>${esc(n.machine)}</b> อีก ${n.add} เครื่อง จะได้ ${fx(n.ctAfter)} วิ/ชิ้น`;
        else if (n.type === 'batch') fix = `เพิ่มตู้/คันเป็น <b>${n.needUnits}</b> (+${n.addUnits}) · หรือเพิ่มชิ้นต่อรอบเป็น ${fmt0(n.needQty)} · หรือลดเวลาต่อรอบเหลือ ≤ ${fx(n.maxMin, 1)} นาที`;
        else fix = 'เป็นขั้นตอนรอ/พัก — ลดเวลารอ หรือกรอกข้อมูลแบบ Batch (นาทีต่อรอบ/ชิ้นต่อรอบ) เพื่อคำนวณจำนวนรถเข็น/พื้นที่ที่ต้องเพิ่ม';
      }
      out.push({ tone: k === 0 ? 'bad' : 'warn', title: `${k === 0 ? 'คอขวดหลัก' : 'คอขวดอันดับ ' + (k + 1)}: ${esc(s.name)}`, text: `CT ${fx(s.ct)} วิ เกิน ${fx(tgt)} วิ อยู่ ${fx(s.ct - tgt)} วิ (${fmt0((s.ct / tgt - 1) * 100)}%) · ${fix}` });
    });
    if (over.length > 1) {
      const nxt = ev.ranked[1];
      out.push({ tone: 'info', title: 'ผลกระทบต่อขั้นตอนถัดไป', text: `ถ้าแก้ <b>${esc(ev.ranked[0].name)}</b> อย่างเดียว คอขวดจะย้ายไปที่ <b>${esc(nxt.name)}</b> (${fx(nxt.ct)} วิ) Output เพิ่มได้สูงสุด ${fmt0((S.avail * S.eff) / nxt.ct)} ชิ้น/วัน — ต้องแก้ทุกขั้นตอนที่เกิน ${fx(tgt)} วิ พร้อมกันจึงจะได้ตามเป้า` });
    }
    // คนเกิน: ขั้นตอนที่เร็วกว่าเป้ามาก ลดคนไปช่วยคอขวดได้
    const spare = ev.live.filter((s) => s.members.length === 1 && s.members[0].st.kind === 'man' && s.members[0].man > 1)
      .map((s) => ({ s, n: needFor(s, tgt) })).filter((x) => x.n && x.n.need < x.s.members[0].man);
    if (spare.length) out.push({ tone: 'ok', title: 'ย้ายคนไปช่วยคอขวดได้', text: spare.map((x) => `${esc(x.s.name)} ใช้ ${x.n.need} คนก็พอ (มี ${x.s.members[0].man})`).join(' · ') });
    if (ev.balance != null) out.push({ tone: ev.balance >= 0.85 ? 'ok' : 'info', title: 'ความสมดุลของไลน์ (Line Balance)', text: `${fmt0(ev.balance * 100)}% — ${ev.balance >= 0.85 ? 'สมดุลดี' : 'ยังไม่สมดุล: บางขั้นตอนรองานคอขวดนาน ควรกระจายงาน/คนให้ CT ใกล้เคียงกัน'}` });
    if (ev.noData.length) out.push({ tone: 'warn', title: 'ขั้นตอนที่ยังไม่มีข้อมูล Cycle Time', text: ev.noData.map(esc).join(' · ') + ' — ไม่ได้นำมาคิดคอขวด กรอกค่าในช่อง Simulation ได้' });
    return out;
  }

  // ทรัพยากรที่ต้องใช้สำหรับ Output เป้าหมาย (ข้อ 6)
  function plan(ev, targetOut) {
    const S = ev.S; const ctNeed = targetOut ? (S.avail * S.eff) / targetOut : null;
    const rows = ev.live.map((s) => ({ s, n: needFor(s, ctNeed) }));
    let addPeople = 0, addMc = 0, addUnits = 0;
    rows.forEach(({ n }) => {
      if (!n) return;
      if (n.type === 'man') addPeople += Math.max(0, n.add);
      if (n.type === 'mc') { addMc += Math.max(0, n.add); addPeople += n.peopleAdd || 0; }
      if (n.type === 'group') { addMc += n.add; addPeople += n.peopleAdd || 0; }
      if (n.type === 'batch') addUnits += n.addUnits;
    });
    const needHours = ev.ctB && targetOut ? (targetOut * ev.ctB) / (3600 * S.eff) + S.breakMin / 60 : null;
    return { ctNeed, rows, addPeople, addMc, addUnits, needHours, waitOver: rows.filter(({ s, n }) => n && n.type === 'wait' && s.ct > ctNeed) };
  }

  const fmt0 = (v) => (v == null || !isFinite(v) ? '–' : Math.round(v).toLocaleString('th-TH'));
  const fx = (v, d) => (v == null || !isFinite(v) ? '–' : Number(v).toFixed(d == null ? 2 : d));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  return { num, round, settingsOf, stepCt, stations, evaluate, needFor, advise, plan, fmt0, fx };
})();

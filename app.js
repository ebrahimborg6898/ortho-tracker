import {
  parseAmount, normalizePhone, addDays, todayISO, summarize, bucketize,
  waLink, validateBackup, formatMoney, formatDate, daysBetween,
} from './logic.js';
import { load, save, requestPersistence } from './store.js';

const PLACES = { clinic: 'العيادة', fellowship: 'مركز الزمالة' };
const NEXT_GAP_DAYS = 28;
const BACKUP_EVERY_DAYS = 7;
const APP_VERSION = '4';

let data = load();
const ui = { place: 'clinic', query: '' };
const $app = document.getElementById('app');

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl = (s) => esc(s).replace(/\n/g, '<br>');
const find = (id) => data.patients.find((p) => p.id === id);

function persist() {
  if (!save(data)) toast('⚠️ مقدرتش أحفظ — المساحة مليانة؟ خد نسخة احتياطية');
}

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

function relDay(iso, today) {
  if (!iso) return '';
  const n = daysBetween(today, iso);
  if (n === 0) return 'النهارده';
  if (n === 1) return 'بكرة';
  if (n === -1) return 'كان امبارح';
  if (n < 0) return `متأخر ${-n} يوم`;
  return `بعد ${n} يوم`;
}

function moneyChip(p) {
  const { remaining } = summarize(p);
  if (!p.totalCost && remaining === 0) return '';
  if (remaining > 0) return `<span class="chip red">باقي ${formatMoney(remaining)} ج</span>`;
  if (remaining < 0) return `<span class="chip gold">زيادة ${formatMoney(remaining)} ج</span>`;
  return '<span class="chip green">خالص ✓</span>';
}

// ---------- routing (hash so Android back button works) ----------
function route() {
  const m = location.hash.match(/^#p=(.+)$/);
  const p = m && find(decodeURIComponent(m[1]));
  closeSheet();
  if (p) renderPatient(p); else renderHome();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
const openPatient = (id) => { location.hash = 'p=' + encodeURIComponent(id); };
const goHome = () => { if (location.hash) history.back(); else route(); };

// ---------- home ----------
function renderHome() {
  const today = todayISO();
  const inPlace = (pl) => data.patients.filter((p) => p.place === pl);
  const count = (pl) => { const b = bucketize(inPlace(pl), today); return b.today.length + b.overdue.length; };
  const b = bucketize(inPlace(ui.place), today);
  const q = ui.query.trim();

  const needBackup = data.patients.length > 0 &&
    (!data.lastBackup || daysBetween(data.lastBackup, today) >= BACKUP_EVERY_DAYS);

  const card = (p) => {
    const s = summarize(p);
    const late = p.nextVisit && p.nextVisit < today;
    return `<button class="card" data-open="${esc(p.id)}">
      <div class="row"><span class="name">${esc(p.name)}</span><span class="spacer"></span>${moneyChip(p)}</div>
      <div class="row sub" style="margin-top:2px">
        ${p.nextVisit ? `<span class="chip ${late ? 'red' : ''}">📅 ${formatDate(p.nextVisit)} · ${relDay(p.nextVisit, today)}</span>` : '<span class="chip">مفيش معاد جاي</span>'}
      </div>
      ${p.nextPlan ? `<div class="plan"><b>هعمل:</b> ${esc(p.nextPlan)}</div>` : ''}
      ${s.lastVisit?.done ? `<div class="sub">آخر مرة (${formatDate(s.lastVisit.date)}): ${esc(s.lastVisit.done)}</div>` : ''}
    </button>`;
  };

  const section = (title, list, cls = '') => list.length
    ? `<div class="sec ${cls}">${title} <span class="n">(${list.length})</span></div>${list.map(card).join('')}` : '';

  let body;
  if (q) {
    const hits = data.patients.filter((p) => p.name.includes(q) || (p.phone || '').includes(q));
    body = `<div class="sec">نتايج البحث <span class="n">(${hits.length}) — في المكانين</span></div>` +
      (hits.length ? hits.map(card).join('') : '<div class="empty">مفيش مريض بالاسم ده</div>');
  } else if (!b.all.length) {
    body = `<div class="empty">مفيش مرضى في ${PLACES[ui.place]} لسه.<br>دوس <b>+ مريض جديد</b> تحت.</div>`;
  } else {
    const rest = b.all.filter((p) => !b.overdue.includes(p) && !b.today.includes(p) && !b.tomorrow.includes(p) && !b.week.includes(p));
    body = section('⚠️ متأخرين', b.overdue, 'red') +
      section('جايين النهارده', b.today, 'gold') +
      section('جايين بكرة', b.tomorrow) +
      section('الأسبوع ده', b.week) +
      section('باقي المرضى', rest) +
      (b.overdue.length + b.today.length + b.tomorrow.length + b.week.length === 0
        ? '<div class="empty" style="padding:8px">مفيش حد جاي الأسبوع ده</div>' : '');
  }

  $app.innerHTML = `
  <header class="top">
    <div class="brand">
      <div class="logo">${toothSvg(26)}</div>
      <div><h1>د. أحمد خالد</h1><div class="en">Dr. Ahmed Borg</div></div>
      <div class="act"><button class="iconbtn" id="menu" aria-label="نسخة احتياطية">${icon('save')}</button></div>
    </div>
    <div class="today-line">النهارده ${formatDate(today)} · متابعة التقويم <span style="opacity:.6;font-size:12px">· إصدار ${APP_VERSION}</span></div>
    <div class="tabs" role="tablist">
      ${Object.entries(PLACES).map(([k, v]) => `<button class="tab" role="tab" data-place="${k}" aria-selected="${ui.place === k}">${v}${count(k) ? `<span class="pill">${count(k)}</span>` : ''}</button>`).join('')}
    </div>
  </header>
  <main>
    ${needBackup ? `<div class="banner">💾 <div>${data.lastBackup ? `آخر نسخة احتياطية من ${daysBetween(data.lastBackup, today)} يوم` : 'لسه مخدتش نسخة احتياطية'}</div><button class="btn sm" id="bk">خد نسخة</button></div>` : ''}
    <input class="search" type="search" id="q" placeholder="🔍 دوّر باسم المريض أو رقمه" value="${esc(ui.query)}">
    <div id="list">${body}</div>
  </main>
  <button class="fab" id="add">＋ مريض جديد</button>`;

  $app.querySelectorAll('[data-place]').forEach((el) => el.onclick = () => { ui.place = el.dataset.place; renderHome(); });
  $app.querySelectorAll('[data-open]').forEach((el) => el.onclick = () => openPatient(el.dataset.open));
  const qi = $app.querySelector('#q');
  qi.oninput = () => { ui.query = qi.value; const pos = qi.selectionStart; renderHome(); const n = $app.querySelector('#q'); n.focus(); n.setSelectionRange(pos, pos); };
  $app.querySelector('#add').onclick = () => patientForm(null);
  $app.querySelector('#menu').onclick = backupSheet;
  const bk = $app.querySelector('#bk'); if (bk) bk.onclick = exportBackup;
}

// ---------- patient page ----------
function renderPatient(p) {
  const today = todayISO();
  const s = summarize(p);
  const phone = normalizePhone(p.phone);
  const remLabel = s.remaining < 0 ? 'زيادة' : 'الباقي';
  const msg = `أهلاً ${p.name} 🌷\nبنفكّرك بمعاد متابعة التقويم${p.nextVisit ? ` يوم ${formatDate(p.nextVisit)}` : ''} في ${PLACES[p.place]}.\nد. أحمد خالد`;
  const visits = [...p.visits].sort((a, b) => b.date.localeCompare(a.date));

  $app.innerHTML = `
  <header class="top">
    <button class="back" id="back">→ رجوع</button>
    <div class="row"><h1 style="margin:0;font-size:22px">${esc(p.name)}</h1><span class="spacer"></span><span class="chip" style="background:rgba(255,255,255,.25);color:#fff">${PLACES[p.place]}</span></div>
    ${p.phone ? `<div class="sub" style="color:#fff;opacity:.9;direction:ltr;text-align:right">${esc(p.phone)}</div>` : ''}
  </header>
  <main>
    <div class="stats">
      <div class="stat"><div class="l">إجمالي العلاج</div><div class="v">${formatMoney(p.totalCost)}</div></div>
      <div class="stat"><div class="l">دفع</div><div class="v" style="color:var(--green)">${formatMoney(s.paid)}</div></div>
      <div class="stat"><div class="l">${remLabel}</div><div class="v" style="color:${s.remaining > 0 ? 'var(--red)' : 'var(--gold-d)'}">${formatMoney(s.remaining)}</div></div>
    </div>

    <div class="box" style="border-color:var(--gold-l)">
      <h3>📅 المرة الجاية</h3>
      <div class="big">${p.nextVisit ? `${formatDate(p.nextVisit)} <span class="chip ${p.nextVisit < today ? 'red' : 'gold'}">${relDay(p.nextVisit, today)}</span>` : 'مفيش معاد محدد'}</div>
      ${p.nextPlan ? `<div class="plan"><b>هعمل:</b> ${nl(p.nextPlan)}</div>` : ''}
    </div>

    <div class="box">
      <h3>🦷 آخر مرة</h3>
      ${s.lastVisit ? `<div class="big">${formatDate(s.lastVisit.date)}</div><div class="plan">${nl(s.lastVisit.done) || '<span class="sub">مفيش تفاصيل</span>'}</div>` : '<div class="sub">لسه مفيش زيارات متسجلة</div>'}
    </div>

    <div class="actions">
      <button class="btn" id="visit">＋ سجّل زيارة / دفعة</button>
    </div>
    <div class="actions">
      <a class="btn wa" ${phone ? `href="${waLink(phone, msg)}" target="_blank" rel="noopener"` : 'disabled'}>${icon('wa')} واتساب</a>
      <button class="btn ghost" id="edit">✏️ تعديل البيانات</button>
    </div>
    ${!phone && p.phone ? '<div class="err">رقم الموبايل مش مظبوط، فزرار الواتساب مقفول</div>' : ''}

    ${p.notes ? `<div class="box"><h3>📝 ملاحظات</h3>${nl(p.notes)}</div>` : ''}

    <div class="box">
      <h3>سجل الزيارات (${visits.length})</h3>
      ${visits.length ? visits.map((v) => `
        <div class="visit">
          <div class="row"><span class="d">${formatDate(v.date)}</span><span class="spacer"></span>${v.paid ? `<span class="chip green">دفع ${formatMoney(v.paid)} ج</span>` : ''}
            <button class="btn ghost sm" data-ev="${esc(v.id)}">تعديل</button></div>
          ${v.done ? `<div class="plan">${nl(v.done)}</div>` : ''}
        </div>`).join('') : '<div class="sub">مفيش</div>'}
    </div>

    <button class="btn danger" id="del" style="width:100%;margin-top:8px">🗑 مسح المريض</button>
  </main>`;

  $app.querySelector('#back').onclick = goHome;
  $app.querySelector('#visit').onclick = () => visitForm(p, null);
  $app.querySelector('#edit').onclick = () => patientForm(p);
  $app.querySelectorAll('[data-ev]').forEach((el) => el.onclick = () => visitForm(p, p.visits.find((v) => v.id === el.dataset.ev)));
  $app.querySelector('#del').onclick = () => {
    if (confirm(`متأكد إنك عاوز تمسح ${p.name} وكل زياراته وحساباته؟ مش هينفع ترجّعها إلا من نسخة احتياطية.`)) {
      data.patients = data.patients.filter((x) => x.id !== p.id);
      persist(); toast('اتمسح'); goHome();
    }
  };
}

// ---------- sheets ----------
let sheetEl = null;
function openSheet(html, onMount) {
  closeSheet();
  sheetEl = document.createElement('div');
  sheetEl.className = 'overlay';
  sheetEl.innerHTML = `<div class="sheet">${html}</div>`;
  sheetEl.onclick = (e) => { if (e.target === sheetEl) closeSheet(); };
  document.body.appendChild(sheetEl);
  onMount(sheetEl);
}
function closeSheet() { sheetEl?.remove(); sheetEl = null; }

function patientForm(p) {
  const isNew = !p;
  const v = p || { name: '', phone: '', place: ui.place, totalCost: 0, notes: '', nextVisit: null, nextPlan: '' };
  openSheet(`
    <h2>${isNew ? 'مريض جديد' : 'تعديل بيانات ' + esc(v.name)}</h2>
    <form id="f">
      <label class="f">الاسم *<input name="name" required value="${esc(v.name)}" autocomplete="off"></label>
      <label class="f">الموبايل<input name="phone" type="tel" inputmode="tel" value="${esc(v.phone)}" placeholder="01xxxxxxxxx" style="direction:ltr;text-align:right"></label>
      <div class="f" style="font-weight:700;font-size:14px;margin-bottom:12px">المكان
        <div class="seg">${Object.entries(PLACES).map(([k, t]) => `<label><input type="radio" name="place" value="${k}" ${v.place === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
      </div>
      <label class="f">إجمالي تكلفة العلاج (جنيه)<input name="totalCost" inputmode="decimal" value="${v.totalCost || ''}" placeholder="0"></label>
      ${isNew ? `
      <div class="two">
        <label class="f">أول معاد جاي<input name="nextVisit" type="date" value=""></label>
        <label class="f">دفع مقدّم<input name="paid" inputmode="decimal" placeholder="0"></label>
      </div>
      <label class="f">هعمل إيه أول مرة<textarea name="nextPlan" placeholder="مثلاً: تركيب التقويم الفك العلوي"></textarea></label>` : `
      <div class="two">
        <label class="f">المعاد الجاي<input name="nextVisit" type="date" value="${v.nextVisit || ''}"></label>
        <div></div>
      </div>
      <label class="f">هعمل إيه المرة الجاية<textarea name="nextPlan">${esc(v.nextPlan)}</textarea></label>`}
      <label class="f">ملاحظات<textarea name="notes" placeholder="أي حاجة عاوز تفتكرها عن الحالة">${esc(v.notes)}</textarea></label>
      <div class="actions"><button class="btn" type="submit">حفظ</button><button class="btn ghost" type="button" id="cancel">إلغاء</button></div>
    </form>`, (el) => {
    el.querySelector('#cancel').onclick = closeSheet;
    if (isNew) el.querySelector('[name=name]').focus();
    el.querySelector('#f').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const name = String(fd.get('name')).trim();
      if (!name) return;
      const fields = {
        name,
        phone: String(fd.get('phone') || '').trim(),
        place: fd.get('place') === 'fellowship' ? 'fellowship' : 'clinic',
        totalCost: parseAmount(fd.get('totalCost')),
        notes: String(fd.get('notes') || '').trim(),
        nextVisit: fd.get('nextVisit') || null,
        nextPlan: String(fd.get('nextPlan') || '').trim(),
      };
      if (isNew) {
        const np = { id: uid(), ...fields, visits: [] };
        const paid = parseAmount(fd.get('paid'));
        if (paid) np.visits.push({ id: uid(), date: todayISO(), done: 'دفعة مقدّمة', paid });
        data.patients.push(np);
        ui.place = np.place;
        persist(); closeSheet(); toast('اتضاف ✓'); openPatient(np.id);
      } else {
        Object.assign(p, fields);
        persist(); closeSheet(); toast('اتحفظ ✓'); route();
      }
    };
  });
}

function visitForm(p, visit) {
  const isNew = !visit;
  const today = todayISO();
  const v = visit || { date: today, done: '', paid: 0 };
  openSheet(`
    <h2>${isNew ? 'زيارة جديدة — ' : 'تعديل زيارة — '}${esc(p.name)}</h2>
    ${isNew && p.nextPlan ? `<div class="banner" style="margin-bottom:12px">📌 <div>المتفق عليه: <b>${esc(p.nextPlan)}</b></div></div>` : ''}
    <form id="f">
      <div class="two">
        <label class="f">تاريخ الزيارة<input name="date" type="date" required value="${v.date}"></label>
        <label class="f">دفع (جنيه)<input name="paid" inputmode="decimal" value="${v.paid || ''}" placeholder="0"></label>
      </div>
      <label class="f">عملت إيه المرة دي<textarea name="done" placeholder="مثلاً: غيّرت السلك لـ 16 نايتنول">${esc(v.done)}</textarea></label>
      ${isNew ? `
      <label class="f">هعمل إيه المرة الجاية<textarea name="nextPlan" placeholder="مثلاً: تغيير السلك + أستك"></textarea></label>
      <label class="f">المعاد الجاي <span class="hint">(بعد 4 أسابيع — تقدر تغيّره)</span><input name="nextVisit" type="date" value="${addDays(v.date, NEXT_GAP_DAYS)}"></label>` : ''}
      <div class="actions"><button class="btn" type="submit">حفظ</button><button class="btn ghost" type="button" id="cancel">إلغاء</button></div>
      ${isNew ? '' : '<button class="btn danger" type="button" id="delv" style="width:100%">مسح الزيارة دي</button>'}
    </form>`, (el) => {
    el.querySelector('#cancel').onclick = closeSheet;
    const dateIn = el.querySelector('[name=date]');
    const nextIn = el.querySelector('[name=nextVisit]');
    if (nextIn) {
      let touched = false;
      nextIn.oninput = () => { touched = true; };
      dateIn.oninput = () => { if (!touched && dateIn.value) nextIn.value = addDays(dateIn.value, NEXT_GAP_DAYS); };
    }
    const delv = el.querySelector('#delv');
    if (delv) delv.onclick = () => {
      if (confirm('تمسح الزيارة دي؟')) {
        p.visits = p.visits.filter((x) => x.id !== visit.id);
        persist(); closeSheet(); route();
      }
    };
    el.querySelector('#f').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const rec = { date: fd.get('date') || today, done: String(fd.get('done') || '').trim(), paid: parseAmount(fd.get('paid')) };
      if (isNew) {
        p.visits.push({ id: uid(), ...rec });
        p.nextPlan = String(fd.get('nextPlan') || '').trim();
        p.nextVisit = fd.get('nextVisit') || null;
      } else {
        Object.assign(visit, rec);
      }
      persist(); closeSheet(); toast('اتسجّل ✓'); route();
    };
  });
}

// ---------- backup ----------
function backupSheet() {
  openSheet(`
    <h2>💾 النسخة الاحتياطية</h2>
    <p class="sub" style="font-size:14.5px">البيانات محفوظة على الموبايل ده بس. خد نسخة كل أسبوع وابعتها لنفسك على الواتساب أو احفظها في الدرايف — لو الموبايل ضاع أو اتمسح تقدر ترجّع كل حاجة منها.</p>
    <p class="sub">آخر نسخة: ${data.lastBackup ? formatDate(data.lastBackup) : 'لسه'} · عدد المرضى: ${data.patients.length}</p>
    <div class="actions"><button class="btn" id="ex">📤 خد نسخة دلوقتي</button></div>
    <div class="actions"><label class="btn ghost" style="flex:1">📥 رجّع من نسخة<input type="file" id="im" accept=".json,application/json,text/plain" style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden"></label></div>
    <div id="msg"></div>
    <div class="actions"><button class="btn ghost" id="cancel">قفل</button></div>`, (el) => {
    el.querySelector('#cancel').onclick = closeSheet;
    el.querySelector('#ex').onclick = exportBackup;
    el.querySelector('#im').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const msg = el.querySelector('#msg');
      let parsed;
      try { parsed = JSON.parse(await file.text()); } catch { msg.innerHTML = '<div class="err">الملف ده مش نسخة احتياطية سليمة. بياناتك زي ما هي.</div>'; return; }
      const r = validateBackup(parsed);
      if (!r.ok) { msg.innerHTML = `<div class="err">${esc(r.error)}. بياناتك زي ما هي.</div>`; return; }
      if (confirm(`النسخة دي فيها ${r.data.patients.length} مريض. هتحل محل البيانات الحالية (${data.patients.length} مريض). أكمّل؟`)) {
        data = r.data; persist(); closeSheet(); toast('اترجّعت ✓'); route();
      }
    };
  });
}

async function exportBackup() {
  const today = todayISO();
  const out = { ...data, lastBackup: today, exportedAt: new Date().toISOString() };
  const name = `نسخة-التقويم-${today}.json`;
  const blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
  let done = false;
  try {
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      done = true;
    }
  } catch (e) {
    if (e?.name === 'AbortError') return; // user cancelled share
  }
  if (!done) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  data.lastBackup = today; persist(); closeSheet(); toast('اتاخدت نسخة ✓'); route();
}

// ---------- icons ----------
function toothSvg(s) {
  return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3c-2.5 0-4 2-4 4.5 0 2 1 3.5 1.6 5.4.6 2 .9 4 1.4 6 .4 1.6 1 2.1 1.7 2.1 1 0 1.3-1.2 1.6-2.8.3-1.6.6-3.2 2.7-3.2s2.4 1.6 2.7 3.2c.3 1.6.6 2.8 1.6 2.8.7 0 1.3-.5 1.7-2.1.5-2 .8-4 1.4-6 .6-1.9 1.6-3.4 1.6-5.4C21 5 19.5 3 17 3c-2 0-3 1-5 1S9 3 7 3z"/></svg>`;
}
function icon(n) {
  if (n === 'save') return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>';
  if (n === 'wa') return '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2c0 1.3.9 2.5 1.1 2.7.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>';
  return '';
}

// ---------- install gate (iPhone) ----------
// On iPhone, pages opened inside WhatsApp (or a plain Safari tab) don't keep data reliably:
// WhatsApp's in-app browser wipes storage when closed. Only the Home Screen app keeps it.
function isIOS() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function isStandalone() {
  return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
}
function needsInstall() {
  if (!isIOS() || isStandalone()) return false;
  try { if (sessionStorage.getItem('skip-install') === '1') return false; } catch { /* ignore */ }
  return true;
}

function renderInstallGate() {
  const url = location.origin + location.pathname;
  const step = (n, html) => `<div class="box" style="display:flex;gap:12px;align-items:flex-start"><div style="flex:none;width:34px;height:34px;border-radius:50%;background:var(--gold);color:#fff;display:grid;place-items:center;font-weight:800">${n}</div><div style="font-size:16px">${html}</div></div>`;
  $app.innerHTML = `
  <header class="top">
    <div class="brand">
      <div class="logo">${toothSvg(26)}</div>
      <div><h1>د. أحمد خالد</h1><div class="en">Dr. Ahmed Borg</div></div>
    </div>
    <div class="today-line">متابعة التقويم</div>
  </header>
  <main>
    <div class="banner" style="background:var(--red-bg);border-color:#E9B8AA;font-size:15px">⚠️ <div><b>ثبّت البرنامج الأول عشان بياناتك متتمسحش.</b><br>لو فتحته من الواتساب أو من Safari على طول، كل حاجة بتتمسح لما تقفله.</div></div>
    ${step(1, `لو فاتح من <b>الواتساب</b>: دوس على أيقونة <b>Safari 🧭</b> تحت على اليمين (أو ⋯ ← <b>Open in Safari</b>).<div style="margin-top:8px"><button class="btn sm ghost" id="copy">📋 انسخ اللينك</button></div>`)}
    ${step(2, `في Safari دوس على زرار المشاركة <b>⬆️</b> اللي تحت في النص.`)}
    ${step(3, `انزل واختار <b>Add to Home Screen</b> / <b>إضافة إلى الشاشة الرئيسية</b>، وبعدها <b>Add</b>.`)}
    ${step(4, `افتح البرنامج من أيقونة <b>التقويم</b> الذهبي اللي على الشاشة — ودايمًا افتحه منها بعد كده. بياناتك هتفضل محفوظة.`)}
    <p class="sub" style="text-align:center;margin-top:18px">عندك نسخة احتياطية قديمة؟ رجّعها مرة واحدة من جوه الأيقونة (⬇️ ← رجّع من نسخة).</p>
    <p style="text-align:center"><button class="btn ghost sm" id="skip">كمّل من غير تثبيت (للتجربة بس — البيانات ممكن تتمسح)</button></p>
  </main>`;
  $app.querySelector('#copy').onclick = async () => {
    try { await navigator.clipboard.writeText(url); toast('اتنسخ ✓ — الصقه في Safari'); }
    catch { prompt('انسخ اللينك ده وافتحه في Safari:', url); }
  };
  $app.querySelector('#skip').onclick = () => {
    try { sessionStorage.setItem('skip-install', '1'); } catch { /* ignore */ }
    route();
  };
}

// ---------- no zoom (iOS ignores user-scalable=no, so block pinch + double-tap) ----------
['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) =>
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
// double-tap zoom is stopped by `touch-action: manipulation` in CSS

// When the keyboard closes, iPhone can leave the page zoomed/shifted. Re-apply the viewport
// (forces scale back to 1) and nudge the scroll so the layout snaps back.
const VIEWPORT = 'width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no, viewport-fit=cover';
function resetZoom() {
  const m = document.querySelector('meta[name=viewport]');
  if (!m) return;
  m.setAttribute('content', VIEWPORT.replace('maximum-scale=1', 'maximum-scale=1.0'));
  requestAnimationFrame(() => {
    m.setAttribute('content', VIEWPORT);
    window.scrollTo(0, window.scrollY);
  });
}
const isField = (el) => el && el.matches && el.matches('input,textarea,select');
document.addEventListener('focusout', () => {
  setTimeout(() => { if (!isField(document.activeElement)) resetZoom(); }, 120);
});
window.visualViewport?.addEventListener('resize', () => {
  if (!isField(document.activeElement) && window.visualViewport.scale !== 1) resetZoom();
});

// ---------- boot ----------
requestPersistence();
if (needsInstall()) renderInstallGate(); else route();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').then((r) => r.update()).catch(() => {});
}

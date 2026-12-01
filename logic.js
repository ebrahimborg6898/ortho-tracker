// Pure logic — no DOM, no storage. Unit-tested with `node --test`.

const AR = '٠١٢٣٤٥٦٧٨٩';
const FA = '۰۱۲۳۴۵۶۷۸۹';

export function toWesternDigits(s) {
  return String(s ?? '').replace(/[٠-٩۰-۹]/g, (d) => {
    const i = AR.indexOf(d);
    return String(i >= 0 ? i : FA.indexOf(d));
  });
}

export function parseAmount(s) {
  if (typeof s === 'number') return Number.isFinite(s) && s > 0 ? s : 0;
  const clean = toWesternDigits(s).replace(/[,٬\s]/g, '').replace('٫', '.');
  const n = parseFloat(clean);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function normalizePhone(s) {
  let d = toWesternDigits(s).replace(/\D/g, '');
  if (d.startsWith('0020')) d = d.slice(4);
  else if (d.startsWith('20') && d.length === 12) d = d.slice(2);
  if (d.length === 11 && d.startsWith('01')) d = d.slice(1);
  return d.length === 10 && d.startsWith('1') ? '20' + d : '';
}

export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export function todayISO(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function summarize(p) {
  const visits = p.visits || [];
  const paid = visits.reduce((s, v) => s + (Number(v.paid) || 0), 0);
  let lastVisit = null;
  for (const v of visits) if (!lastVisit || v.date >= lastVisit.date) lastVisit = v;
  return { paid, remaining: (Number(p.totalCost) || 0) - paid, lastVisit };
}

export function bucketize(patients, today) {
  const tomorrow = addDays(today, 1);
  const weekEnd = addDays(today, 7);
  const byDate = (a, b) => (a.nextVisit || '9999').localeCompare(b.nextVisit || '9999') || a.name.localeCompare(b.name, 'ar');
  const sorted = [...patients].sort(byDate);
  const out = { overdue: [], today: [], tomorrow: [], week: [], all: sorted };
  for (const p of sorted) {
    const n = p.nextVisit;
    if (!n) continue;
    if (n < today) out.overdue.push(p);
    else if (n === today) out.today.push(p);
    else if (n === tomorrow) out.tomorrow.push(p);
    else if (n <= weekEnd) out.week.push(p);
  }
  return out;
}

export function waLink(phone, text) {
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

const isStr = (v) => typeof v === 'string';

export function validateBackup(obj) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.patients)) {
    return { ok: false, error: 'الملف ده مش نسخة احتياطية من البرنامج' };
  }
  const patients = [];
  for (const p of obj.patients) {
    if (!p || !isStr(p.name) || !isStr(p.id) || !Array.isArray(p.visits)) {
      return { ok: false, error: 'الملف فيه بيانات مريض ناقصة أو بايظة' };
    }
    patients.push({
      id: p.id,
      name: p.name,
      phone: isStr(p.phone) ? p.phone : '',
      place: p.place === 'fellowship' ? 'fellowship' : 'clinic',
      totalCost: parseAmount(p.totalCost),
      notes: isStr(p.notes) ? p.notes : '',
      nextVisit: isStr(p.nextVisit) && /^\d{4}-\d{2}-\d{2}$/.test(p.nextVisit) ? p.nextVisit : null,
      nextPlan: isStr(p.nextPlan) ? p.nextPlan : '',
      visits: p.visits.filter((v) => v && isStr(v.date)).map((v) => ({
        id: isStr(v.id) ? v.id : Math.random().toString(36).slice(2),
        date: v.date,
        done: isStr(v.done) ? v.done : '',
        paid: parseAmount(v.paid),
      })),
    });
  }
  return { ok: true, data: { version: 1, patients, lastBackup: isStr(obj.lastBackup) ? obj.lastBackup : null } };
}

export function formatMoney(n) {
  return Math.round(Math.abs(n)).toLocaleString('en-US');
}

export function formatDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  const days = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
  const wd = days[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd} ${d}/${m}/${y}`;
}

export function daysBetween(a, b) {
  const t = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

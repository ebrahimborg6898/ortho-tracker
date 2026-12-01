// localStorage persistence. Every access wrapped: storage can throw or be empty.
import { validateBackup } from './logic.js';

const KEY = 'ortho-tracker-v1';
const empty = () => ({ version: 1, patients: [], lastBackup: null });

export function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch { return empty(); }
  if (!raw) return empty();
  try {
    const r = validateBackup(JSON.parse(raw));
    if (r.ok) return r.data;
  } catch { /* fall through */ }
  try { localStorage.setItem(KEY + '-corrupt-' + Date.now(), raw); } catch { /* ignore */ }
  return empty();
}

export function save(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function requestPersistence() {
  try { navigator.storage?.persist?.(); } catch { /* ignore */ }
}

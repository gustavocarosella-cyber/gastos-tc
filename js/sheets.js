// Acceso a Google: login con Google Identity Services y lectura/escritura con la API de Sheets.
import { MOV_COLS, CARD_COLS, RES_COLS, REC_COLS, COT_COLS, CAT_COLS } from './model.js';

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const API = 'https://sheets.googleapis.com/v4/spreadsheets';
const TOKEN_KEY = 'gtc.token';

export const SHEETS = {
  movs: { title: 'Movimientos', cols: MOV_COLS, last: 'Q', key: (r) => String(r[0]) },
  cards: { title: 'Tarjetas', cols: CARD_COLS, last: 'L', key: (r) => String(r[0]) },
  resumenes: { title: 'Resúmenes', cols: RES_COLS, last: 'H', key: (r) => `${r[0]}|${normKeyYM(r[1])}` },
  reclamos: { title: 'Reclamos', cols: REC_COLS, last: 'K', key: (r) => String(r[0]) },
  cots: { title: 'Cotizaciones', cols: COT_COLS, last: 'E', key: (r) => String(r[1]) },
  cats: { title: 'Categorías', cols: CAT_COLS, last: 'C', key: (r) => String(r[0]) },
};
function normKeyYM(v) {
  if (typeof v === 'number') {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return d.toISOString().slice(0, 7);
  }
  const m = String(v).match(/^(\d{4})-(\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}` : String(v);
}
const q = (t) => `'${t.replace(/'/g, "''")}'`;

let tokenClient = null;
let token = null;
let waiters = [];

function loadStoredToken() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY));
    if (t && t.exp > Date.now() + 60000) token = t;
  } catch { /* nada */ }
}
loadStoredToken();

export const isSignedIn = () => !!token && token.exp > Date.now() + 30000;

function gisReady() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    let tries = 0;
    const t = setInterval(() => {
      if (window.google?.accounts?.oauth2) { clearInterval(t); resolve(); }
      else if (++tries > 100) { clearInterval(t); reject(new Error('No se pudo cargar el login de Google (¿sin conexión?)')); }
    }, 100);
  });
}

export async function initAuth(clientId) {
  await gisReady();
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: SCOPE,
    callback: (resp) => {
      const w = waiters; waiters = [];
      if (resp.error) { w.forEach((x) => x.reject(new Error(resp.error_description || resp.error))); return; }
      token = { access: resp.access_token, exp: Date.now() + (Number(resp.expires_in) || 3600) * 1000 };
      localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
      w.forEach((x) => x.resolve(token));
    },
    error_callback: (err) => {
      const w = waiters; waiters = [];
      w.forEach((x) => x.reject(new Error(err?.message || err?.type || 'Login cancelado')));
    },
  });
}

// interactive=true abre la ventana de Google; false intenta sin preguntar (si ya diste permiso).
export function signIn(interactive = true) {
  if (!tokenClient) return Promise.reject(new Error('Falta configurar el Client ID de Google'));
  return new Promise((resolve, reject) => {
    waiters.push({ resolve, reject });
    tokenClient.requestAccessToken({ prompt: interactive ? '' : 'none' });
  });
}

export function signOut() {
  if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token.access, () => {});
  token = null;
  localStorage.removeItem(TOKEN_KEY);
}

export class AuthError extends Error {}

async function api(path, opts = {}) {
  if (!isSignedIn()) throw new AuthError('Sesión de Google vencida');
  const res = await fetch(path, {
    ...opts,
    headers: { Authorization: `Bearer ${token.access}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  if (res.status === 401) { token = null; localStorage.removeItem(TOKEN_KEY); throw new AuthError('Sesión de Google vencida'); }
  if (!res.ok) {
    let msg = `Error ${res.status}`;
    try { const j = await res.json(); msg = j.error?.message || msg; } catch { /* */ }
    throw new Error(msg);
  }
  return res.json();
}

let sheetIds = null;
async function getSheetIds(ssId) {
  if (sheetIds) return sheetIds;
  const j = await api(`${API}/${ssId}?fields=sheets.properties(sheetId,title)`);
  sheetIds = Object.fromEntries(j.sheets.map((s) => [s.properties.title, s.properties.sheetId]));
  return sheetIds;
}

// Lee todas las hojas que usa la app.
export async function pullAll(ssId) {
  const keys = Object.keys(SHEETS);
  const ranges = keys.map((k) => `ranges=${encodeURIComponent(`${q(SHEETS[k].title)}!A2:${SHEETS[k].last}`)}`).join('&');
  const j = await api(`${API}/${ssId}/values:batchGet?${ranges}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
  const out = {};
  keys.forEach((k, i) => {
    // Guardamos la posición original de cada fila para poder completar IDs faltantes.
    out[k] = (j.valueRanges[i].values || []).map((r, idx) => Object.assign(r, { _i: idx }))
      .filter((r) => r.some((v) => v !== '' && v != null));
  });
  return out;
}

// Aplica una operación pendiente. op = {sheet, type:'upsert'|'delete', key, row}
export async function applyOp(ssId, op) {
  const def = SHEETS[op.sheet];
  const title = q(def.title);
  // Releer la hoja justo antes de escribir: alguien pudo agregar o borrar filas desde la planilla.
  const j = await api(`${API}/${ssId}/values/${encodeURIComponent(`${title}!A2:${def.last}`)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
  const rows = j.values || [];
  if (op.type === 'fillId') {
    // Fila cargada a mano en la planilla sin ID: se lo ponemos, si la fila sigue siendo la misma.
    const r = rows[op.index];
    if (!r || (r[0] !== '' && r[0] != null) || JSON.stringify(r.slice(1, 6)) !== JSON.stringify(op.sig)) return;
    await api(`${API}/${ssId}/values/${encodeURIComponent(`${title}!A${op.index + 2}`)}?valueInputOption=RAW`, {
      method: 'PUT', body: JSON.stringify({ values: [[op.key]] }),
    });
    if (op.primer && (r[11] === '' || r[11] == null)) {
      await api(`${API}/${ssId}/values/${encodeURIComponent(`${title}!L${op.index + 2}`)}?valueInputOption=RAW`, {
        method: 'PUT', body: JSON.stringify({ values: [[op.primer]] }),
      });
    }
    return;
  }
  const idx = rows.findIndex((r) => r.length && def.key(r) === op.key);
  if (op.type === 'delete') {
    if (idx < 0) return;
    const ids = await getSheetIds(ssId);
    await api(`${API}/${ssId}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ requests: [{ deleteDimension: { range: { sheetId: ids[def.title], dimension: 'ROWS', startIndex: idx + 1, endIndex: idx + 2 } } }] }),
    });
    return;
  }
  if (idx >= 0) {
    const r = idx + 2;
    await api(`${API}/${ssId}/values/${encodeURIComponent(`${title}!A${r}:${def.last}${r}`)}?valueInputOption=RAW`, {
      method: 'PUT', body: JSON.stringify({ values: [op.row] }),
    });
  } else {
    // Primera fila vacía después de la última con datos (no usamos append para no chocar con columnas calculadas).
    let last = rows.length;
    while (last > 0 && !rows[last - 1].some((v) => v !== '' && v != null)) last--;
    const r = last + 2;
    await api(`${API}/${ssId}/values/${encodeURIComponent(`${title}!A${r}:${def.last}${r}`)}?valueInputOption=RAW`, {
      method: 'PUT', body: JSON.stringify({ values: [op.row] }),
    });
  }
}

// Cotizaciones en vivo (dolarapi.com, gratuita y sin clave).
export async function fetchDolares() {
  const res = await fetch('https://dolarapi.com/v1/dolares');
  if (!res.ok) throw new Error('No se pudo consultar la cotización');
  return res.json();
}

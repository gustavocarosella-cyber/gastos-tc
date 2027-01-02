// Acceso a Google: login con Google Identity Services y lectura/escritura con la API de Sheets.
import { MOV_COLS, CARD_COLS, RES_COLS, REC_COLS, COT_COLS, CAT_COLS, ADIC_COLS, ATAJO_COLS, SUB_COLS, LEIDO_COLS, CONS_COLS, CONC_COLS, BACKUP_COLS } from './model.js';

// Sheets para leer y escribir la planilla; Drive solo lectura para ver los resúmenes en PDF.
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.readonly';
const API = 'https://sheets.googleapis.com/v4/spreadsheets';
const TOKEN_KEY = 'gtc.token';

export const SHEETS = {
  movs: { title: 'Movimientos', cols: MOV_COLS, last: 'R', key: (r) => String(r[0]) },
  cards: { title: 'Tarjetas', cols: CARD_COLS, last: 'L', key: (r) => String(r[0]) },
  resumenes: { title: 'Resúmenes', cols: RES_COLS, last: 'H', key: (r) => `${r[0]}|${normKeyYM(r[1])}` },
  reclamos: { title: 'Reclamos', cols: REC_COLS, last: 'K', key: (r) => String(r[0]) },
  cots: { title: 'Cotizaciones', cols: COT_COLS, last: 'E', key: (r) => String(r[1]) },
  cats: { title: 'Categorías', cols: CAT_COLS, last: 'C', key: (r) => String(r[0]) },
  adics: { title: 'Adicionales', cols: ADIC_COLS, last: 'B', key: (r) => String(r[0]), optional: true },
  // Chips de comercio: Fijo = agregado a mano, Oculto = eliminado por el usuario.
  subs: { title: 'Suscripciones', cols: SUB_COLS, last: 'U', key: (r) => String(r[0]), optional: true },
  atajos: { title: 'Atajos', cols: ATAJO_COLS, last: 'B', key: (r) => String(r[0] || '').trim().toUpperCase(), optional: true },
  // Resúmenes leídos por Claude, para comparar con lo cargado.
  leidos: { title: 'Resúmenes leídos', cols: LEIDO_COLS, last: 'K', key: (r) => `${r[0]}|${normKeyYM(r[1])}`, optional: true },
  consumos: { title: 'Consumos leídos', cols: CONS_COLS, last: 'O', key: (r) => String(r[0]), optional: true },
  // Tildes de conciliado, una por gasto y mes.
  concs: { title: 'Conciliaciones', cols: CONC_COLS, last: 'F', key: (r) => String(r[0]), optional: true },
  // Resultado del backup diario (apps-script/backup.gs). Solo lectura.
  backup: { title: 'Backup', cols: BACKUP_COLS, last: 'E', key: () => 'backup', optional: true },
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

export const tokenLeft = () => (token ? token.exp - Date.now() : 0);
export const authReady = () => !!tokenClient;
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
      token = { access: resp.access_token, exp: Date.now() + (Number(resp.expires_in) || 3600) * 1000, scope: resp.scope || '' };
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
// chooseAccount=true muestra siempre la lista de cuentas de Google para elegir.
export function signIn(interactive = true, chooseAccount = false) {
  if (!tokenClient) return Promise.reject(new Error('Falta configurar el Client ID de Google'));
  return new Promise((resolve, reject) => {
    waiters.push({ resolve, reject });
    tokenClient.requestAccessToken({ prompt: chooseAccount ? 'select_account' : interactive ? '' : 'none' });
  }).then((t) => { localStorage.removeItem(ACCOUNT_KEY); return t; });
}

// Cuenta de Google con la que se entró (vía Drive "about", cubierto por drive.readonly).
const ACCOUNT_KEY = 'gtc.account';
export const savedAccount = () => localStorage.getItem(ACCOUNT_KEY) || '';
export async function fetchAccount() {
  if (!hasDriveScope()) return savedAccount();
  try {
    const j = await api('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
    const email = j.user?.emailAddress || '';
    if (email) localStorage.setItem(ACCOUNT_KEY, email);
    return email;
  } catch { return savedAccount(); }
}

export function signOut() {
  if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token.access, () => {});
  token = null;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(ACCOUNT_KEY);
}

export class AuthError extends Error {}
export const hasDriveScope = () => isSignedIn() && /drive/.test(token.scope || '');

// Lista archivos de Drive (todas las páginas). q usa la sintaxis de búsqueda de Drive.
export async function driveList(qs, fields = 'id,name,mimeType,parents,webViewLink,modifiedTime,size') {
  const out = [];
  let pageToken = '';
  do {
    const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(qs)}&pageSize=1000&fields=${encodeURIComponent(`nextPageToken,files(${fields})`)}&orderBy=name${pageToken ? `&pageToken=${pageToken}` : ''}`;
    const j = await api(url);
    out.push(...(j.files || []));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return out;
}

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
    const err = new Error(msg); err.status = res.status;
    throw err;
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

// Una fila cuenta como cargada solo si tiene algún dato real. Las casillas sin tildar
// (FALSE) que la validación pone en filas vacías no cuentan.
export const hasData = (r) => r.some((v) => v !== '' && v != null && v !== false);

// Lee todas las hojas que usa la app.
export async function pullAll(ssId) {
  const out = await pullKeys(ssId, Object.keys(SHEETS).filter((k) => !SHEETS[k].optional));
  // Hojas opcionales: si no existen (error 400), quedan vacías. Otro error corta la lectura, para no mostrar datos incompletos.
  for (const k of Object.keys(SHEETS).filter((x) => SHEETS[x].optional)) {
    try { Object.assign(out, await pullKeys(ssId, [k])); } catch (e) { if (e.status !== 400) throw e; out[k] = []; }
  }
  return out;
}
async function pullKeys(ssId, keys) {
  const ranges = keys.map((k) => `ranges=${encodeURIComponent(`${q(SHEETS[k].title)}!A2:${SHEETS[k].last}`)}`).join('&');
  const j = await api(`${API}/${ssId}/values:batchGet?${ranges}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
  const out = {};
  keys.forEach((k, i) => {
    // Guardamos la posición original de cada fila para poder completar IDs faltantes.
    out[k] = (j.valueRanges[i].values || []).map((r, idx) => Object.assign(r, { _i: idx }))
      .filter(hasData);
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
  const idx = rows.findIndex((r) => r.length && def.key(r) === op.key);
  if (op.type === 'add') {
    // Varias filas nuevas en una sola escritura. Las que ya están no se repiten.
    const hay = new Set(rows.filter((r) => r.length).map(def.key));
    const nuevas = op.rows.filter((r) => !hay.has(def.key(r)));
    if (!nuevas.length) return;
    let last = rows.length;
    while (last > 0 && !hasData(rows[last - 1])) last--;
    await api(`${API}/${ssId}/values/${encodeURIComponent(`${title}!A${last + 2}:${def.last}${last + 1 + nuevas.length}`)}?valueInputOption=RAW`, {
      method: 'PUT', body: JSON.stringify({ values: nuevas }),
    });
    return;
  }
  if (op.type === 'patch') {
    // Varias filas, solo las columnas indicadas. Ya no se genera: queda por si había uno pendiente de una versión anterior.
    const data = [];
    rows.forEach((r, i) => {
      if (!r.length || !op.ids.includes(def.key(r))) return;
      for (const [col, v] of Object.entries(op.set)) data.push({ range: `${title}!${String.fromCharCode(65 + def.cols.indexOf(col))}${i + 2}`, values: [[v]] });
    });
    if (data.length) await api(`${API}/${ssId}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }) });
    return;
  }
  if (op.type === 'recat') {
    // Renombrar o borrar una categoría: cambia solo la columna Categoría de los gastos que la usan.
    const ci = def.cols.indexOf('categoria'), data = [];
    rows.forEach((r, i) => { if (r.length && r[ci] === op.from) data.push({ range: `${title}!${String.fromCharCode(65 + ci)}${i + 2}`, values: [[op.to]] }); });
    if (data.length) await api(`${API}/${ssId}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }) });
    return;
  }
  if (op.type === 'rename') {
    // Si el nombre nuevo ya está (se reintenta, u otro dispositivo lo hizo), solo sobra la fila vieja.
    const nueva = def.key(op.row), ya = rows.some((r) => r.length && def.key(r) === nueva);
    const de = rows.some((r) => r.length && def.key(r) === op.from);
    if (ya) return de ? applyOp(ssId, { sheet: op.sheet, type: 'delete', key: op.from }) : undefined;
    return applyOp(ssId, { sheet: op.sheet, type: 'upsert', key: de ? op.from : nueva, row: op.row });
  }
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
    // Si la fila de la planilla es más nueva (otro dispositivo la cambió después), no se pisa.
    const ai = def.cols.indexOf('actualizado');
    const enHoja = ai >= 0 ? String(rows[idx][ai] ?? '') : '', mio = ai >= 0 ? String(op.row[ai] ?? '') : '';
    if (/^\d{4}-\d\d-\d\dT/.test(enHoja) && /^\d{4}-\d\d-\d\dT/.test(mio) && enHoja > mio) return 'skip';
    const r = idx + 2;
    await api(`${API}/${ssId}/values/${encodeURIComponent(`${title}!A${r}:${def.last}${r}`)}?valueInputOption=RAW`, {
      method: 'PUT', body: JSON.stringify({ values: [op.row] }),
    });
  } else {
    // Primera fila vacía después de la última con datos (no usamos append para no chocar con columnas calculadas).
    let last = rows.length;
    while (last > 0 && !hasData(rows[last - 1])) last--;
    const r = last + 2;
    await api(`${API}/${ssId}/values/${encodeURIComponent(`${title}!A${r}:${def.last}${r}`)}?valueInputOption=RAW`, {
      method: 'PUT', body: JSON.stringify({ values: [op.row] }),
    });
  }
}

// Completa IDs (y primer resumen) de filas cargadas a mano, todo en una sola escritura.
// fixes = [{index, key, sig, primer}]. Solo toca filas que siguen igual y siguen sin ID.
export async function fillIds(ssId, sheet, fixes) {
  if (!fixes.length) return 0;
  const def = SHEETS[sheet];
  const title = q(def.title);
  const j = await api(`${API}/${ssId}/values/${encodeURIComponent(`${title}!A2:${def.last}`)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
  const rows = j.values || [];
  const data = [];
  for (const f of fixes) {
    const r = rows[f.index];
    if (!r || (r[0] !== '' && r[0] != null) || JSON.stringify(r.slice(1, 6)) !== JSON.stringify(f.sig)) continue;
    data.push({ range: `${title}!A${f.index + 2}`, values: [[f.key]] });
    if (f.primer && (r[11] === '' || r[11] == null)) data.push({ range: `${title}!L${f.index + 2}`, values: [[f.primer]] });
  }
  if (!data.length) return 0;
  await api(`${API}/${ssId}/values:batchUpdate`, {
    method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }),
  });
  return data.length;
}

// Cotizaciones en vivo (dolarapi.com, gratuita y sin clave).
export async function fetchDolares() {
  const res = await fetch('https://dolarapi.com/v1/dolares');
  if (!res.ok) throw new Error('No se pudo consultar la cotización');
  return res.json();
}

// Colores de los adicionales en "Vista TC": reglas de formato condicional según la columna oculta L (ADIC).
// Se borran las reglas de adicionales anteriores y se crean las actuales, al principio de la lista.
export async function syncAdicFormats(ssId, adics) {
  const j = await api(`${API}/${ssId}?fields=${encodeURIComponent('sheets(properties(sheetId,title),conditionalFormats)')}`);
  const sh = (j.sheets || []).find((x) => x.properties.title === 'Vista TC');
  if (!sh) return;
  const sid = sh.properties.sheetId;
  const reqs = [];
  (sh.conditionalFormats || []).forEach((r, i) => {
    const f = r.booleanRule?.condition?.values?.[0]?.userEnteredValue || '';
    if (f.includes('$L5=')) reqs.push({ i });
  });
  const out = reqs.sort((a, b) => b.i - a.i).map(({ i }) => ({ deleteConditionalFormatRule: { sheetId: sid, index: i } }));
  const rgb = (hex) => { const h = String(hex || '#C2185B').replace('#', ''); const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16) || 0; return { red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 }; };
  const range = [{ sheetId: sid, startRowIndex: 4, endRowIndex: 1000, startColumnIndex: 0, endColumnIndex: 11 }];
  adics.forEach((a) => {
    const name = String(a.nombre).replace(/"/g, '""');
    const base = `$L5="${name}";OR(COLUMN()>1;LEFT($A5;3)<>"DA ")`;
    const fg = { foregroundColorStyle: { rgbColor: rgb(a.color) } };
    out.push({ addConditionalFormatRule: { index: 0, rule: { ranges: range, booleanRule: { condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: `=AND(${base})` }] }, format: { textFormat: fg } } } } });
    out.push({ addConditionalFormatRule: { index: 0, rule: { ranges: range, booleanRule: { condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: `=AND(${base};ISODD(ROW()))` }] }, format: { textFormat: fg, backgroundColorStyle: { rgbColor: { red: 0.9686, green: 0.9804, blue: 0.9843 } } } } } } });
  });
  if (out.length) await api(`${API}/${ssId}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: out }) });
}

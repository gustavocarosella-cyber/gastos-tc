// Estado local, caché sin conexión y cola de cambios pendientes de subir a la planilla.
import * as M from './model.js';
import * as S from './sheets.js';
import { demoData } from './demo.js';

const CACHE_KEY = 'gtc.cache.v1';
const QUEUE_KEY = 'gtc.queue.v1';
const CFG_KEY = 'gtc.config.v1';

const listeners = new Set();
export const state = {
  movs: [], cards: [], resumenes: [], reclamos: [], cots: [], cats: [], adics: [], atajos: [], subs: [], leidos: [], consumos: [], concs: [], backup: null,
  lastSync: null, syncing: false, error: null, demo: false, needsLogin: false,
};
let queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');

export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn(state));
export const pendingCount = () => queue.length;

export function getConfig() {
  const saved = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
  const base = window.GTC_CONFIG || {};
  return { clientId: saved.clientId || base.clientId || '', sheetId: cleanSheetId(saved.sheetId || base.sheetId || ''), driveFolder: saved.driveFolder || base.driveFolder || '', demo: !!saved.demo };
}
export function setConfig(patch) {
  const cfg = { ...JSON.parse(localStorage.getItem(CFG_KEY) || '{}'), ...patch };
  localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
}
// Acepta el link completo o el ID, y descarta espacios o restos pegados.
const cleanSheetId = (v) => { const t = String(v).trim(); const m = t.match(/\/d\/([\w-]{20,})/) || t.match(/^([\w-]{20,})/); return m ? m[1] : t; };
export const isConfigured = () => { const c = getConfig(); return !!(c.clientId && c.sheetId) || c.demo; };

// ---------- carga ----------
function ingest(raw) {
  // Primero las fechas reales de cierre: se usan para calcular el primer resumen de las filas que no lo tienen.
  M.setFechasReales((raw.leidos || []).map((r) => M.normLeido(M.rowToObj(M.LEIDO_COLS, r))).filter((l) => l.tarjeta && l.mes));
  state.cards = raw.cards.map((r) => M.normCard(M.rowToObj(M.CARD_COLS, r))).filter((c) => c.nombre);
  state.movs = raw.movs.map((r) => M.normMov(M.rowToObj(M.MOV_COLS, r))).filter((m) => m.id && (m.comercio || m.detalle || m.tarjeta)).map((m) => {
    if (!m.primerResumen) m.primerResumen = m.fecha ? M.primerResumenPara(m.fecha, state.cards.find((c) => c.nombre === m.tarjeta)) : M.currentResumen();
    return m;
  });
  state.resumenes = raw.resumenes.map((r) => M.normRes(M.rowToObj(M.RES_COLS, r))).filter((r) => r.tarjeta);
  state.reclamos = raw.reclamos.map((r) => M.normRec(M.rowToObj(M.REC_COLS, r))).filter((r) => r.id);
  state.cots = raw.cots.map((r) => M.rowToObj(M.COT_COLS, r)).filter((c) => c.nombre);
  state.cats = raw.cats.map((r) => M.rowToObj(M.CAT_COLS, r)).filter((c) => c.nombre);
  state.adics = (raw.adics || []).map((r) => M.rowToObj(M.ADIC_COLS, r)).filter((a) => a.nombre);
  state.subs = (raw.subs || []).map((r) => M.rowToObj(M.SUB_COLS, r)).filter((s) => s.id);
  state.atajos = (raw.atajos || []).map((r) => M.rowToObj(M.ATAJO_COLS, r)).filter((a) => a.comercio);
  state.leidos = (raw.leidos || []).map((r) => M.normLeido(M.rowToObj(M.LEIDO_COLS, r))).filter((l) => l.tarjeta && l.mes);
  state.consumos = (raw.consumos || []).map((r) => M.normCons(M.rowToObj(M.CONS_COLS, r))).filter((c) => c.id && c.tarjeta);
  // Copia local de una versión anterior (sin esta hoja): hasta sincronizar, vale la tilde vieja, que era de diciembre 2026.
  state.concs = (raw.concs || state.movs.filter((m) => m.conciliado && M.seCobraEn(m, '2026-12')).map((m) => M.concToRow(m, '2026-12')))
    .map((r) => M.normConc(M.rowToObj(M.CONC_COLS, r))).filter((c) => c.movimientoId && c.mes);
  state.backup = raw.backup?.[0] ? M.rowToObj(M.BACKUP_COLS, raw.backup[0]) : null;
  // Los cambios todavía no subidos se aplican encima de lo que vino de la planilla.
  for (const op of queue) applyLocal(op);
  linkHasta();
  M.setFechasReales(state.leidos);
}
const ymDe = (v) => {
  if (typeof v === 'number') return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 7);
  const x = String(v).match(/^(\d{4})-(\d{1,2})/); return x ? `${x[1]}-${x[2].padStart(2, '0')}` : '';
};
// Suscripción cancelada → su débito deja de cobrar después del "último resumen".
function linkHasta() {
  const h = new Map(state.subs.filter((s) => s.estado === 'Cancelada' && s.movimientoId && s.ultimoResumen).map((s) => [s.movimientoId, ymDe(s.ultimoResumen)]));
  for (const m of state.movs) m.hasta = h.get(m.id) || '';
}

function applyLocal(op) {
  const def = S.SHEETS[op.sheet];
  const list = state[op.sheet];
  const norm = { movs: M.normMov, cards: M.normCard, resumenes: M.normRes, reclamos: M.normRec, leidos: M.normLeido, consumos: M.normCons, concs: M.normConc }[op.sheet] || ((x) => x);
  const keyOf = (o) => def.key(def.cols.map((c) => o[c]));
  if (op.type === 'patch') { for (const o of list) if (op.ids.includes(keyOf(o))) Object.assign(o, op.set); return; }
  if (op.type === 'add') { for (const r of op.rows) applyLocal({ sheet: op.sheet, type: 'upsert', key: def.key(r), row: r }); return; }
  if (op.type === 'recat') { for (const o of list) if (o.categoria === op.from) o.categoria = op.to; return; }
  if (op.type === 'rename') {
    const de = list.findIndex((o) => keyOf(o) === op.from), ya = list.some((o) => keyOf(o) === def.key(op.row));
    if (ya) { if (de >= 0) list.splice(de, 1); return; }
    const obj = norm(M.rowToObj(def.cols, op.row));
    if (de >= 0) list[de] = obj; else list.push(obj);
    return;
  }
  const i = list.findIndex((o) => keyOf(o) === op.key);
  if (op.type === 'delete') { if (i >= 0) list.splice(i, 1); if (op.sheet === 'subs') linkHasta(); return; }
  const obj = norm(M.rowToObj(def.cols, op.row));
  if (i >= 0) list[i] = obj; else list.push(obj);
  if (op.sheet === 'subs' || op.sheet === 'movs') linkHasta();
  if (op.sheet === 'leidos') M.setFechasReales(state.leidos);
}

export function loadCache() {
  const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
  if (c) { ingest(c.raw); state.lastSync = c.at; }
  return !!c;
}

export function startDemo() {
  state.demo = true;
  ingest(demoData());
  state.lastSync = new Date().toISOString();
  emit();
}

let syncTimer = null;
export async function sync({ interactive = false } = {}) {
  const cfg = getConfig();
  if (cfg.demo) { if (!state.demo) startDemo(); return; }
  if (!cfg.clientId || !cfg.sheetId) return;
  if (state.syncing) return;
  state.syncing = true; state.error = null; state.errorKind = ''; emit();
  try {
    if (!S.isSignedIn()) {
      // Sin un clic del usuario el navegador bloquea la ventana de Google: pedimos que toque "Conectar".
      if (!interactive) { state.needsLogin = true; return; }
      await S.signIn(true);
    }
    state.needsLogin = false;
    await flush(cfg.sheetId);
    const raw = await S.pullAll(cfg.sheetId);
    // Mostrar lo leído enseguida, aunque después falle algún paso.
    ingest(raw); emit();
    // Filas de Movimientos o Reclamos agregadas a mano sin ID: se les asigna uno (máx. 50 por vez, en una sola escritura).
    // Solo filas con datos de verdad: fecha, comercio o monto.
    let fixed = false;
    for (const [sheet, prefix, cols] of [['movs', 'p', [1, 3, 9]], ['reclamos', 'r', [1, 3, 6]]]) {
      const fixes = [];
      for (const r of raw[sheet]) {
        if (fixes.length >= 50) break;
        if (!(r[0] === '' || r[0] == null)) continue;
        if (!cols.some((c) => r[c] !== '' && r[c] != null)) continue;
        let primer = '';
        if (sheet === 'movs') {
          const fecha = M.serialToISO(r[1]);
          const card = raw.cards.map((c) => M.normCard(M.rowToObj(M.CARD_COLS, c))).find((c) => c.nombre === r[2]);
          primer = fecha ? M.primerResumenPara(fecha, card) : M.currentResumen();
        }
        fixes.push({ index: r._i, key: M.newId(prefix), sig: r.slice(1, 6), primer });
      }
      if (await S.fillIds(cfg.sheetId, sheet, fixes)) fixed = true;
    }
    const finalRaw = fixed ? await S.pullAll(cfg.sheetId) : raw;
    localStorage.setItem(CACHE_KEY, JSON.stringify({ raw: finalRaw, at: new Date().toISOString() }));
    ingest(finalRaw);
    state.lastSync = new Date().toISOString();
    if (!S.savedAccount()) S.fetchAccount().then(emit);
  } catch (e) {
    if (e instanceof S.AuthError) state.needsLogin = true;
    else if (!navigator.onLine) state.error = 'Sin conexión: los cambios se guardan y se suben después';
    else if (e.status === 404 || e.status === 403) {
      const cuenta = await S.fetchAccount();
      state.errorKind = 'access';
      state.error = `No se encontró la planilla${cuenta ? ` con la cuenta ${cuenta}` : ' con esta cuenta de Google'}. Seguramente entraste con otra cuenta: tocá "Cambiar cuenta" y elegí la tuya. Si la cuenta es la correcta, revisá el ID de la planilla en Más.`;
    } else state.error = e.message;
  } finally {
    state.syncing = false; emit();
  }
}

async function flush(ssId) {
  while (queue.length) {
    if (await S.applyOp(ssId, queue[0]) === 'skip') state.pisados = (state.pisados || 0) + 1;
    queue.shift();
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  }
}

function enqueue(op) {
  applyLocal(op);
  if (state.demo) { emit(); return; }
  // Si ya había un cambio pendiente para la misma fila, el nuevo lo reemplaza.
  // En Categorías no: renombrar y volver a crear con el mismo nombre depende del orden.
  if (op.sheet !== 'cats') queue = queue.filter((o) => !(o.sheet === op.sheet && o.key === op.key));
  queue.push(op);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  emit();
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync(), 400);
}

// ---------- operaciones ----------
export function saveMov(m) {
  const mov = { ...m, actualizado: new Date().toISOString() };
  if (!mov.id) { mov.id = M.newId('m'); mov.origen = mov.origen || 'App'; }
  enqueue({ sheet: 'movs', type: 'upsert', key: mov.id, row: M.movToRow(mov) });
  localStorage.setItem('gtc.lastCard', mov.tarjeta);
  return mov;
}
// Conciliado: cada gasto tiene una tilde por mes.
export const estaConciliado = (m, mes) => state.concs.some((c) => c.id === M.concId(m.id, mes));
export function conciliar(movs, mes, si = true) {
  if (!si) { movs.forEach((m) => enqueue({ sheet: 'concs', type: 'delete', key: M.concId(m.id, mes) })); return; }
  const rows = movs.filter((m) => !estaConciliado(m, mes)).map((m) => M.concToRow(m, mes));
  if (rows.length === 1) enqueue({ sheet: 'concs', type: 'upsert', key: rows[0][0], row: rows[0] });
  else if (rows.length) enqueue({ sheet: 'concs', type: 'add', key: `add:${M.newId('')}`, rows });
}
// Decisión sobre un consumo leído del resumen (vincular, ignorar, dejar así).
export function saveConsumo(c, patch) {
  const cons = { ...c, ...patch, actualizado: new Date().toISOString() };
  enqueue({ sheet: 'consumos', type: 'upsert', key: cons.id, row: M.consToRow(cons) });
}
export const deleteConsumo = (id) => enqueue({ sheet: 'consumos', type: 'delete', key: id });
export function saveLeido(l) {
  enqueue({ sheet: 'leidos', type: 'upsert', key: `${l.tarjeta}|${l.mes}`, row: M.leidoToRow(l) });
}
export const deleteMov = (id) => enqueue({ sheet: 'movs', type: 'delete', key: id });

export function saveCard(c) {
  const card = { ...c };
  if (!card.id) card.id = `T${String(state.cards.length + 1).padStart(2, '0')}`;
  enqueue({ sheet: 'cards', type: 'upsert', key: card.id, row: M.cardToRow(card) });
}

export function saveResumen(tarjeta, mes, patch) {
  const prev = state.resumenes.find((r) => r.tarjeta === tarjeta && r.mes === mes) || { tarjeta, mes };
  const r = { ...prev, ...patch, tarjeta, mes, actualizado: new Date().toISOString() };
  enqueue({ sheet: 'resumenes', type: 'upsert', key: `${tarjeta}|${mes}`, row: M.resToRow(r) });
}

export function saveReclamo(r) {
  const rec = { ...r };
  if (!rec.id) rec.id = M.newId('r');
  enqueue({ sheet: 'reclamos', type: 'upsert', key: rec.id, row: M.recToRow(rec) });
}

export function saveAdic(a) {
  enqueue({ sheet: 'adics', type: 'upsert', key: a.nombre, row: [a.nombre, a.color || '#C2185B'] });
}
export const deleteAdic = (nombre) => enqueue({ sheet: 'adics', type: 'delete', key: nombre });
// Suscripciones (datos extra; los importes de las pagadas con tarjeta salen del débito en Movimientos).
export function saveSub(s) {
  const sub = { ...s, actualizado: new Date().toISOString() };
  if (!sub.id) sub.id = M.newId('s');
  enqueue({ sheet: 'subs', type: 'upsert', key: sub.id, row: M.SUB_COLS.map((k) => sub[k] ?? '') });
  return sub;
}
export const deleteSub = (id) => enqueue({ sheet: 'subs', type: 'delete', key: id });
// Atajos (chips de comercio). tipo: 'Fijo' | 'Oculto'. Nunca tocan los gastos.
export function saveAtajo(comercio, tipo) {
  const c = String(comercio || '').trim().toUpperCase(); if (!c) return;
  enqueue({ sheet: 'atajos', type: 'upsert', key: c, row: [c, tipo] });
}
export const deleteAtajo = (comercio) => enqueue({ sheet: 'atajos', type: 'delete', key: String(comercio || '').trim().toUpperCase() });
export function saveCat(c) {
  enqueue({ sheet: 'cats', type: 'upsert', key: c.nombre, row: [c.nombre, c.icono || '•', c.color || '#9e9e9e'] });
}
// Pasa todos los gastos de una categoría a otra ('' = sin categoría). Se busca por nombre, así incluye los cargados en otro dispositivo.
const recat = (from, to) => enqueue({ sheet: 'movs', type: 'recat', key: `recat:${M.newId('')}`, from, to });
// Cambia nombre, ícono o color. Al renombrar, sus gastos pasan al nombre nuevo.
export function updateCat(anterior, c) {
  if (c.nombre === anterior) { saveCat(c); return; }
  recat(anterior, c.nombre);
  enqueue({ sheet: 'cats', type: 'rename', key: `rename:${M.newId('')}`, from: anterior, row: [c.nombre, c.icono || '•', c.color || '#9e9e9e'] });
}
export function deleteCat(nombre, destino = '') {
  if (state.movs.some((m) => m.categoria === nombre)) recat(nombre, destino);
  enqueue({ sheet: 'cats', type: 'delete', key: nombre });
}

export async function refreshCotizaciones() {
  const data = await S.fetchDolares();
  const nombres = { oficial: 'Oficial', blue: 'Blue', bolsa: 'Bolsa', contadoconliqui: 'Contado con liquidación',
    mayorista: 'Mayorista', cripto: 'Cripto', tarjeta: 'Tarjeta' };
  for (const d of data) {
    const nombre = nombres[d.casa] || d.nombre;
    enqueue({ sheet: 'cots', type: 'upsert', key: nombre, row: ['USD', nombre, d.compra, d.venta, d.fechaActualizacion] });
  }
}

export function resetLocal() {
  localStorage.removeItem(CACHE_KEY);
  localStorage.removeItem(QUEUE_KEY);
  queue = [];
}

// Sugerencias para la carga rápida: comercios usados, con su última categoría, tarjeta y detalle.
export function comercioSugerencias() {
  const map = new Map();
  const sorted = [...state.movs].sort((a, b) => (a.actualizado || '').localeCompare(b.actualizado || ''));
  for (const m of sorted) {
    if (!m.comercio) continue;
    const k = m.comercio.trim().toUpperCase();
    const prev = map.get(k) || { comercio: m.comercio.trim(), n: 0 };
    map.set(k, { ...prev, n: prev.n + 1, categoria: m.categoria, tarjeta: m.tarjeta, cuotas: m.cuotas, moneda: m.moneda });
  }
  const ocultos = new Set();
  const fijos = [];
  for (const a of state.atajos) {
    const k = a.comercio.trim().toUpperCase();
    if (a.tipo === 'Oculto') ocultos.add(k);
    else if (a.tipo === 'Fijo') fijos.push(k);
  }
  for (const k of ocultos) map.delete(k);
  // Los agregados a mano van primero.
  for (const k of fijos) map.set(k, { ...(map.get(k) || { comercio: k, n: 0 }), fijo: true });
  return [...map.values()].sort((a, b) => (b.fijo ? 1 : 0) - (a.fijo ? 1 : 0) || b.n - a.n);
}
export const atajosOcultos = () => state.atajos.filter((a) => a.tipo === 'Oculto').map((a) => a.comercio.trim().toUpperCase());

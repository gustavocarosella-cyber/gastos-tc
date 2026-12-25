// Resúmenes de tarjeta guardados en Google Drive.
// Estructura esperada: una carpeta raíz con subcarpetas "RT AAAAMM" (mes de vencimiento) y adentro
// archivos "VISA GALICIA 20261204 RESUMEN.pdf". Se listan los nombres; los PDF se abren en Drive, sin descargarlos.
import * as S from './sheets.js';

const CACHE = 'gtc.drive.v1';
export const folderUrl = (id) => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;

export function parseFolderId(s) {
  s = String(s || '').trim();
  const m = s.match(/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/);
  return m ? m[1] : /^[\w-]+$/.test(s) ? s : '';
}

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const STOP = new Set(['TARJETA', 'BANCO', 'DE', 'LA', 'EL', 'CREDITO']);
const REDES = ['VISA', 'MASTER', 'AMEX', 'CABAL'];

// Busca la tarjeta de la app que mejor coincide con el comienzo del nombre del archivo.
export function matchCard(label, cards) {
  const toks = norm(label).split(/\s+/).filter((t) => t && !STOP.has(t));
  const red = toks.find((t) => REDES.includes(t));
  let best = null, bestScore = 0;
  for (const c of cards) {
    const ct = norm(`${c.red || ''} ${c.nombre} ${c.banco || ''}`).split(/[\s\-·]+/);
    const cardRed = REDES.find((r) => ct.includes(r));
    if (red && cardRed && red !== cardRed) continue;
    let score = toks.filter((t) => !REDES.includes(t) && ct.includes(t)).length;
    if (!score) continue;
    if (red && cardRed === red) score += 0.5;
    if (!red && !norm(c.nombre).match(/^(VISA|MASTER|AMEX|CABAL)\b/)) score += 0.25;
    if (score > bestScore) { best = c; bestScore = score; }
  }
  return best;
}

export function parseFile(f, ym) {
  const base = f.name.replace(/\.[^.]+$/, '');
  const ext = (f.name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
  const m = base.match(/^(.*?)\s+(\d{6,8})\s*(.*)$/);
  let label = '', fecha = '', tipo = '';
  if (m) {
    label = m[1]; tipo = m[3];
    const d = m[2];
    if (d.length === 8) fecha = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  }
  const t = norm(tipo);
  const kind = /PAGO/.test(t) ? 'pago' : /RESUMEN|ESTADO DE CUENTA/.test(t) ? 'resumen' : 'otro';
  return { id: f.id, name: f.name, url: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`, ext, label, fecha, tipo: tipo || base, kind, ym, size: Number(f.size) || 0 };
}

export function loadCache() {
  try { return JSON.parse(localStorage.getItem(CACHE)) || null; } catch { return null; }
}

// Lee todas las subcarpetas "RT AAAAMM" y sus archivos.
export async function fetchAll(folderId) {
  const subs = await S.driveList(`'${folderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`, 'id,name');
  const ymOf = {};
  for (const f of subs) {
    const m = f.name.match(/(\d{4})[-_ ]?(\d{2})/);
    ymOf[f.id] = m ? `${m[1]}-${m[2]}` : '';
  }
  ymOf[folderId] = '';
  const parents = [folderId, ...subs.map((f) => f.id)];
  const files = [];
  for (let i = 0; i < parents.length; i += 40) {
    const chunk = parents.slice(i, i + 40);
    const qs = `(${chunk.map((id) => `'${id}' in parents`).join(' or ')}) and mimeType != 'application/vnd.google-apps.folder' and trashed = false`;
    files.push(...await S.driveList(qs));
  }
  const items = files.map((f) => {
    const ym = ymOf[(f.parents || []).find((p) => p in ymOf)] || '';
    const it = parseFile(f, ym);
    it.parent = (f.parents || [])[0] || folderId;
    if (!it.ym && it.fecha) it.ym = it.fecha.slice(0, 7);
    return it;
  });
  const data = { folderId, at: new Date().toISOString(), items };
  localStorage.setItem(CACHE, JSON.stringify(data));
  return data;
}

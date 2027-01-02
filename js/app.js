import * as M from './model.js';
import * as store from './store.js';
import * as S from './sheets.js';
import * as R from './resumenes.js';
import * as C from './conciliar.js';
import * as V from './version.js';

const { state } = store;
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// La app se usa desde Dic 2026: no se puede ir a meses anteriores (para eso está el Excel viejo).
const MES_MIN = '2026-12';
const irMes = (k) => {
  const n = M.ymAdd(ui.ym, k);
  if (M.ymIndex(n) < M.ymIndex(MES_MIN)) { toast('No se puede ir antes de Dic 2026: la app se empezó a usar en ese mes. Para meses anteriores, usá el Excel viejo.', null, 5000); return; }
  ui.ym = n;
};
// Día desde el cual la app abre en el resumen del mes siguiente (por defecto 20, se cambia en Más).
const corteDia = () => Math.min(28, Math.max(1, Number(localStorage.getItem('gtc.corteDia')) || 20));
function mesInicial(hoy = new Date()) {
  const base = hoy.getFullYear() * 12 + hoy.getMonth() + (hoy.getDate() >= corteDia() ? 1 : 0);
  return `${Math.floor(base / 12)}-${String(base % 12 + 1).padStart(2, '0')}`;
}
const ui = {
  ym: mesInicial(),
  upd: { checking: false, remote: null, error: false, at: 0 },
  movFilter: { q: '', tarjeta: '', categoria: '', vista: 'vigentes', quien: '', detalle: '', conc: '', orden: 'desc' },
  concMode: localStorage.getItem('gtc.concMode') === '1',
  showTable: {},
  cmpAbierto: {},
  res: { q: '', card: '', kind: 'resumen', loading: false, error: '', data: R.loadCache() },
};

// ---------- formato ----------
// Todos los importes con 2 decimales y separador de miles (pedido de Gustavo).
const fARS0 = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fARS2 = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fUSD = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Importe para un campo editable: 45.779,10
const fIn = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const montoIn = (v) => (v === '' || v == null || isNaN(Number(v))) ? '' : fIn.format(Number(v));
const money = (v, cur = 'ARS', dec = false) => (cur === 'USD' ? fUSD : dec ? fARS2 : fARS0).format(v || 0).replace('US$', 'USD ');
const compact = (v) => {
  const a = Math.abs(v);
  if (a >= 1e6) return `$${(v / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`;
  if (a >= 1e3) return `$${(v / 1e3).toLocaleString('es-AR', { maximumFractionDigits: 0 })} mil`;
  return `$${Math.round(v)}`;
};
const fecha = (iso) => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: '2-digit' }) : '';
const parseMonto = (s) => {
  s = String(s).trim().replace(/\s|\$/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  else if (/^\d{1,3}\.\d{3}$/.test(s)) s = s.replace('.', '');
  return Number(s);
};
const catOf = (name) => state.cats.find((c) => c.nombre === (name || 'Otros')) || { nombre: name || 'Otros', icono: '•', color: '#9e9e9e' };
const cardOf = (name) => state.cards.find((c) => c.nombre === name);
const shortCard = (name) => { const c = cardOf(name); return c ? `${c.banco} ·${c.last4}` : name; };

// ---------- íconos ----------
const I = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  card: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="M2.5 10h19M6.5 15h4"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
  cuotas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4M7.5 14h3M13.5 14h3M7.5 17.5h3"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  sheet: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 9v12"/></svg>',
  sun: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  sync: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12a9 9 0 0 1-15.5 6.2M3 12A9 9 0 0 1 18.5 5.8M18.5 2v4h-4M5.5 22v-4h4"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
  subs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v4h-4"/><path d="M12 8v4l2.5 2"/></svg>',
  recl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16v12H8l-4 4z"/><path d="M12 7.5v4M12 14h.01"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M15 18l-6-6 6-6"/></svg>',
};

// ---------- estructura ----------
const ROUTES = [
  ['#/', 'Inicio', I.home], ['#/tarjetas', 'Tarjetas', I.card], ['#/movimientos', 'Movimientos', I.list],
  ['#/cuotas', 'Cuotas', I.cuotas], ['#/resumenes', 'Resúmenes', I.doc], ['#/suscripciones', 'Suscripciones', I.subs], ['#/reclamos', 'Reclamos', I.recl], ['#/mas', 'Más', I.more],
];

function renderChrome() {
  requestAnimationFrame(() => { const tb = $('#topbar'); if (tb) document.documentElement.style.setProperty('--tb-h', `${tb.offsetHeight}px`); });
  const route = location.hash || '#/';
  $('#nav').innerHTML = ROUTES.map(([h, t, ic]) => {
    const active = h === '#/' ? route === '#/' : route.startsWith(h) || (h === '#/tarjetas' && route.startsWith('#/tarjeta/')) || (h === '#/resumenes' && route.startsWith('#/comparar/'));
    return `<a href="${h}" class="${active ? 'active' : ''}">${ic}<span>${t}</span></a>`;
  }).join('');
  navScroll();
  const pend = store.pendingCount();
  const dot = state.syncing ? 'busy' : state.error ? 'error' : (pend || state.needsLogin) ? 'pending' : '';
  const syncTitle = state.demo ? 'Datos de ejemplo' : state.syncing ? 'Sincronizando…' : state.error ? state.error
    : pend ? `${pend} cambio(s) sin subir` : state.lastSync ? `Sincronizado ${new Date(state.lastSync).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}` : '';
  const isDesk = matchMedia('(min-width: 900px)').matches;
  $('#brandSide').classList.toggle('hidden', !isDesk);
  const sid = store.getConfig().sheetId;
  const sheetUrl = sid && !state.demo ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sid)}/edit` : '';
  $('#topbar').innerHTML = `
    ${isDesk ? '' : '<div class="brand"><div class="brand-logo">💳</div></div>'}
    <div class="month-switch" title="Mes de vencimiento del resumen">
      <button data-act="ym" data-k="-1" aria-label="Mes anterior" class="${M.ymIndex(ui.ym) <= M.ymIndex(MES_MIN) ? 'tope' : ''}">‹</button>
      <div class="label">${M.ymLabel(ui.ym)}</div>
      <button data-act="ym" data-k="1" aria-label="Mes siguiente">›</button>
    </div>
    ${sheetUrl ? `<a class="sheet-btn" href="${esc(sheetUrl)}" target="_blank" rel="noopener" title="Abrir la planilla en Google Sheets" aria-label="Abrir la planilla en Google Sheets">${I.sheet}<span class="${isDesk ? '' : 'hidden'}">Planilla</span></a>` : ''}
    <div class="spacer"></div>
    <span class="tiny muted ${isDesk ? '' : 'hidden'}">${esc(syncTitle)}</span>
    <button class="icon-btn" data-act="sync" title="${esc(syncTitle)}" aria-label="Sincronizar"><span class="sync-dot ${dot}"></span></button>
    <button class="icon-btn" data-act="theme" aria-label="Cambiar tema">${document.documentElement.dataset.theme === 'dark' ? I.sun : I.moon}</button>`;
  $('#fab').classList.toggle('hidden', !store.isConfigured());
}

function render() {
  renderChrome();
  syncGate();
  if (state.pisados) { const n = state.pisados; state.pisados = 0; setTimeout(() => toast(`${n} cambio${n === 1 ? '' : 's'} viejo${n === 1 ? '' : 's'} de este dispositivo no se subi${n === 1 ? 'ó' : 'eron'}: en la planilla había una versión más nueva.`, null, 7000), 0); }
  const view = $('#view');
  if (!store.isConfigured()) { view.innerHTML = viewWelcome(); return; }
  const r = location.hash || '#/';
  let html;
  if (r.startsWith('#/tarjeta/')) html = viewTarjeta(decodeURIComponent(r.slice(10)));
  else if (r.startsWith('#/tarjetas')) html = viewTarjetas();
  else if (r.startsWith('#/movimientos')) html = viewMovimientos();
  else if (r.startsWith('#/cuotas')) html = viewCuotas();
  else if (r.startsWith('#/comparar/')) html = viewComparar(decodeURIComponent(r.slice(11)));
  else if (r.startsWith('#/resumenes')) html = viewResumenes();
  else if (r.startsWith('#/suscripciones')) html = viewSuscripciones();
  else if (r.startsWith('#/reclamos')) html = viewReclamos();
  else if (r.startsWith('#/mas')) html = viewMas();
  else html = viewInicio();
  const y = window.scrollY;
  view.innerHTML = statusBanners() + html;
  window.scrollTo(0, y);
  afterRender();
}

function statusBanners() {
  const out = [];
  if (state.needsLogin && !state.demo) {
    const pend = store.pendingCount();
    // Con cambios sin subir: cartel naranja que queda fijo arriba aunque bajes por la lista.
    out.push(pend
      ? `<div class="alert warn pend-sticky"><span class="ico">⬆️</span><div><b>${pend} cambio${pend === 1 ? '' : 's'} sin subir a la planilla</b><span class="small muted">Están guardados en este dispositivo. Tocá Conectar para subirlos.</span></div><button class="btn primary act" data-act="login">Conectar</button></div>`
      : `<div class="alert info"><span class="ico">🔐</span><div><b>Conectá tu cuenta de Google</b><span class="small muted">Hasta conectar, lo que ves puede estar desactualizado y lo que cargues no se sube a la planilla.</span></div><button class="btn primary act" data-act="login">Conectar</button></div>`);
  }
  if (state.error) out.push(`<div class="alert crit"><span class="ico">⚠️</span><div><b>No se pudo sincronizar</b><span class="small muted">${esc(state.error)}</span></div>${state.errorKind === 'access' ? '<button class="btn primary act" data-act="switchAccount">Cambiar cuenta</button>' : '<button class="btn ghost act" data-act="sync">Reintentar</button>'}</div>`);
  if (state.demo) out.push(`<div class="alert info"><span class="ico">🧪</span><div><b>Estás viendo datos de ejemplo</b><span class="small muted">Nada de esto se guarda. Para usar tu planilla, entrá en Más › Cuenta y planilla.</span></div></div>`);
  return out.join('');
}

// ---------- vistas ----------
function viewWelcome() {
  const cfg = store.getConfig();
  return `<div class="welcome">
    <div class="brand"><div class="brand-logo" style="width:48px;height:48px;font-size:24px;border-radius:14px">💳</div></div>
    <h1>Tus tarjetas, en orden.</h1>
    <p class="muted">La app guarda todo en tu planilla de Google Sheets. Podés seguir editándola a mano y los cambios aparecen acá, y al revés.</p>
    <div class="panel" style="margin-top:18px">
      <div class="field"><label>Client ID de Google (OAuth)</label><input class="input" id="cfgClient" value="${esc(cfg.clientId)}" placeholder="xxxxxxxx.apps.googleusercontent.com"></div>
      <div class="field"><label>Planilla (link o ID)</label><input class="input" id="cfgSheet" value="${esc(cfg.sheetId)}" placeholder="https://docs.google.com/spreadsheets/d/…"></div>
      <button class="btn primary block" data-act="saveConfig">Conectar con Google</button>
      <button class="btn ghost block" style="margin-top:10px" data-act="demo">Probar con datos de ejemplo</button>
    </div>
  </div>`;
}

// De dónde sale el total a pagar: resúmenes leídos, gastos cargados o una mezcla.
function fuenteTotal(g) {
  const t = (n) => `${n} tarjeta${n === 1 ? '' : 's'}`;
  if (!g.leidas) return 'Cálculo estimado con los consumos cargados';
  return `✓ Total real del resumen en ${t(g.leidas)}${g.calculadas ? ` · calculado en ${t(g.calculadas)}` : ''}`;
}
const usdTxt = (v) => (v < 0 ? `${money(-v, 'USD')} a favor` : money(v, 'USD'));

function heroBlock(g) {
  const oficial = M.cotizacion(state.cots, 'Oficial');
  return `<section class="hero">
    <div class="glow"></div>
    <div class="eyebrow">A PAGAR · VENCIMIENTOS ${M.ymLabel(ui.ym, true).toUpperCase()}</div>
    <div class="big num">${money(g.pesos)}</div>
    <div class="fuente">${fuenteTotal(g)}</div>
    <div class="row">
      <div class="kv"><span>En pesos</span><b class="num">${money(g.ars)}</b></div>
      <div class="kv"><span>En dólares</span><b class="num">${money(g.usd, 'USD')}</b></div>
      <div class="kv"><span>Dólar oficial</span><b class="num">${money(oficial, 'ARS', true)}</b></div>
      <div class="kv"><span>Deuda en cuotas futuras</span><b class="num">${money(g.deudaArs + g.deudaUsd * oficial)}</b></div>
      ${g.sobrecosto > 0 ? `<div class="kv"><span>Sobrecosto por pesificar</span><b class="num">${money(g.sobrecosto)}</b></div>` : ''}
    </div>
  </section>`;
}

// Logos de la red de la tarjeta, dibujados en SVG (funcionan sin conexión).
function netLogo(red, where) {
  const r = String(red || '').toLowerCase();
  const chip = where === 'inchip';
  if (r.startsWith('master')) {
    // En los chips van solo los círculos: la palabra no se leería a ese tamaño.
    const circles = '<circle cx="22" cy="17" r="14" fill="#EB001B"/><circle cx="38" cy="17" r="14" fill="#F79E1B"/><path d="M30 5.51A14 14 0 0 1 30 28.49A14 14 0 0 1 30 5.51z" fill="#FF5F00"/>';
    return chip
      ? `<svg class="netlogo mc ${where}" viewBox="8 3 44 28" role="img" aria-label="Mastercard">${circles}</svg>`
      : `<svg class="netlogo mc ${where}" viewBox="0 0 60 45" role="img" aria-label="Mastercard">${circles}<text x="30" y="43" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="500" font-size="10" letter-spacing=".2" fill="currentColor">mastercard</text></svg>`;
  }
  if (r.startsWith('visa')) return `<svg class="netlogo visa ${where}" viewBox="0 0 60 38" role="img" aria-label="Visa"><rect x=".75" y=".75" width="58.5" height="36.5" rx="4" fill="#fff" stroke="#d5dae3" stroke-width="1.5"/><rect x="4" y="4" width="52" height="7" fill="#1A4E9C"/><rect x="4" y="27" width="52" height="7" fill="#F2AE2E"/><text x="30" y="25" text-anchor="middle" font-family="Arial Black, Arial, Helvetica, sans-serif" font-weight="900" font-style="italic" font-size="16" letter-spacing="-.3" fill="#1A4E9C">VISA</text></svg>`;
  if (r.startsWith('naranja')) return `<svg class="netlogo nx ${where}" viewBox="0 0 96 30" role="img" aria-label="Naranja X"><rect x=".75" y=".75" width="94.5" height="28.5" rx="7" fill="#fff" stroke="#d5dae3" stroke-width="1.5"/><text x="48" y="21.5" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="800" font-size="19" letter-spacing="-.4"><tspan fill="#FE5000">Naranja</tspan><tspan fill="#5B2C8E">X</tspan></text></svg>`;
  return red ? `<b class="${chip ? 'chip-red' : 'nettext'}">${esc(String(red).toUpperCase())}</b>` : '';
}

function ccard(card, r, opts = {}) {
  const net = (card.red || '').toUpperCase();
  const conc = r?.res?.conciliado;
  return `<a class="ccard ${opts.big ? 'big' : ''} ${card.activa ? '' : 'dim'}" href="#/tarjeta/${encodeURIComponent(card.id)}" style="--c:${esc(card.color || '#1565c0')}">
    <div class="bank">${esc(card.banco || card.nombre)}</div>
    <div class="net">${netLogo(card.red, 'card') || esc(net)}</div>
    <div class="chipimg"></div>
    ${conc ? '<span class="flag badge good" style="background:rgba(255,255,255,.18);color:#fff">✓ Conciliado</span>' : ''}
    <div class="amt">
      ${r ? `<small>${r.leido ? '✓ Según el resumen' : 'Calculado'}</small><b class="num">${money(r.ars)}</b><span class="num">${r.usd ? usdTxt(r.usd) + (r.res?.pesificado ? ' · pesificado' : '') : 'Sin USD'}</span>` : ''}
    </div>
    <div class="digits">•••• ${esc(card.last4)}</div>
  </a>`;
}

function viewInicio() {
  const g = M.resumenGeneral(state, ui.ym);
  const alerts = M.alertasUsd(state, ui.ym).filter((a) => a.dias >= -3 && a.dias <= 12);
  const cats = M.porCategoria(state, ui.ym);
  const proj = M.proyeccion(state, ui.ym, 12);
  const terminan = state.movs.filter((m) => M.isActive(m) && m.frecuencia === 'Única' && m.cuotas > 1 && M.ultimoResumen(m) === ui.ym);
  const conMov = g.porTarjeta.filter((r) => r.lines.length || r.ars || r.usd).sort((a, b) => b.totalPesos - a.totalPesos);
  const recientes = [...state.movs].sort((a, b) => (b.actualizado || '').localeCompare(a.actualizado || '')).slice(0, 6);
  return `
    ${alerts.map((a) => `<div class="alert warn"><span class="ico">💵</span><div><b>Tenés ${money(a.usd, 'USD')} en la ${esc(a.card.nombre)}</b>
      <span class="small muted">Vence ${a.estimado ? 'aprox. ' : ''}el ${a.vto.toLocaleDateString('es-AR', { day: 'numeric', month: 'long' })}${a.dias >= 0 ? ` (en ${a.dias} día${a.dias === 1 ? '' : 's'})` : ' (vencido)'}. Pagalo en dólares para que no se pesifique.</span></div></div>`).join('')}
    ${subAvisos().map(subAvisoHtml).join('')}
    ${backupAviso()}
    ${heroBlock(g)}
    <div class="section"><h2>Tarjetas</h2><button class="link" onclick="location.hash='#/tarjetas'">Ver todas</button></div>
    <div class="cards-strip">${conMov.length ? conMov.map((r) => ccard(r.card, r)).join('') : '<div class="empty">No hay consumos para este resumen.</div>'}</div>
    <div class="grid-2">
      <div class="panel"><div class="section" style="margin-top:0"><h2>En qué se va</h2>${g.leidas ? '<span class="tiny muted">Solo gastos cargados</span>' : ''}</div>${catBars(cats)}</div>
      <div class="panel"><div class="section" style="margin-top:0"><h2>Próximos 12 meses</h2><span class="tiny muted">USD al oficial${proj[0].leidas ? ` · ${M.ymLabel(ui.ym).slice(0, 3)} según resúmenes` : ''}</span></div>${colChart(proj)}</div>
    </div>
    ${terminan.length ? `<div class="section"><h2>Terminan este mes</h2><span class="tiny muted">${terminan.length} compras pagan su última cuota</span></div>
      <div class="list">${terminan.slice(0, ui.showTable.term ? 999 : 5).map((m) => movItem(m)).join('')}</div>
      ${terminan.length > 5 ? `<button class="table-toggle" data-act="table" data-id="term">${ui.showTable.term ? 'Mostrar menos' : `Ver las ${terminan.length}`}</button>` : ''}` : ''}
    <div class="section"><h2>Últimos cargados</h2><button class="link" onclick="location.hash='#/movimientos'">Ver todos</button></div>
    <div class="list">${recientes.map((m) => movItem(m)).join('') || '<div class="empty">Todavía no hay movimientos.</div>'}</div>`;
}

function catBars(cats) {
  if (!cats.length) return '<div class="empty">Sin gastos en este resumen.</div>';
  let top = cats.slice(0, 8);
  if (cats.length > 8) top = [...top, { nombre: 'Resto', total: cats.slice(8).reduce((a, c) => a + c.total, 0) }];
  const max = Math.max(...top.map((c) => c.total), 1);
  const total = cats.reduce((a, c) => a + c.total, 0);
  const id = 'cat';
  return `<div class="bars">${top.map((c) => `<div class="bar-row ${c.nombre === 'Resto' ? 'rest' : ''}" title="${esc(c.nombre)}: ${money(c.total)} (${Math.round(c.total / total * 100)}%)">
      <span class="lbl">${esc(catOf(c.nombre).icono || '')} ${esc(c.nombre)}</span>
      <span class="track"><span class="fill" style="width:${Math.max(0, c.total) / max * 100}%"></span></span>
      <span class="val">${compact(c.total)}</span></div>`).join('')}</div>
    <button class="table-toggle" data-act="table" data-id="${id}">${ui.showTable[id] ? 'Ocultar tabla' : 'Ver como tabla'}</button>
    ${ui.showTable[id] ? `<table class="data"><tr><th>Categoría</th><th>Importe</th><th>%</th></tr>${cats.map((c) => `<tr><td>${esc(c.nombre)}</td><td class="num">${money(c.total)}</td><td>${Math.round(c.total / total * 100)}%</td></tr>`).join('')}</table>` : ''}`;
}

function colChart(proj) {
  const W = 600, H = 210, padL = 8, padB = 24, padT = 10;
  const max = Math.max(...proj.map((p) => p.pesos), 1);
  const nice = niceMax(max);
  const bw = (W - padL) / proj.length;
  const y = (v) => H - padB - (v / nice) * (H - padB - padT);
  const grid = [0.5, 1].map((f) => `<line class="grid" x1="0" x2="${W}" y1="${y(nice * f)}" y2="${y(nice * f)}"/><text x="${W}" y="${y(nice * f) - 4}" text-anchor="end">${compact(nice * f)}</text>`).join('');
  const cols = proj.map((p, i) => {
    const x = padL + i * bw + 3, w = bw - 6, top = y(Math.max(p.pesos, 0)), h = Math.max(H - padB - top, p.pesos > 0 ? 2 : 0);
    const r = Math.min(4, w / 2, h);
    const d = h > 0 ? `M${x},${H - padB} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${H - padB} Z` : '';
    const [yy, mm] = p.ym.split('-');
    return `<rect class="hit" x="${padL + i * bw}" y="0" width="${bw}" height="${H}" data-tip="${esc(M.ymLabel(p.ym))}|${esc(money(p.pesos))}|${esc(money(p.ars))} + ${esc(money(p.usd, 'USD'))}"/>
      <path class="col ${i ? 'dimmed' : ''}" d="${d}"/>
      <text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${M.ymLabel(p.ym).slice(0, 3)}${mm === '01' ? ` ${yy.slice(2)}` : ''}</text>`;
  }).join('');
  const id = 'proj';
  return `<div class="colchart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Total comprometido por mes">${grid}${cols}</svg></div>
    <button class="table-toggle" data-act="table" data-id="${id}">${ui.showTable[id] ? 'Ocultar tabla' : 'Ver como tabla'}</button>
    ${ui.showTable[id] ? `<table class="data"><tr><th>Mes</th><th>Pesos</th><th>Dólares</th><th>Total</th></tr>${proj.map((p) => `<tr><td>${M.ymLabel(p.ym)}</td><td class="num">${money(p.ars)}</td><td class="num">${money(p.usd, 'USD')}</td><td class="num">${money(p.pesos)}</td></tr>`).join('')}</table>` : ''}`;
}
function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}

function movItem(m, ym = ui.ym, opts = {}) {
  const cat = catOf(m.categoria);
  const cuota = M.cuotaDelMes(m, ym);
  const n = M.cuotaN(m, ym);
  let sub;
  if (m.frecuencia === 'Mensual' || m.frecuencia === 'Anual') {
    const p = M.proximoDebito(m);
    const base = m.frecuencia === 'Mensual' ? 'Débito mensual' : 'Débito anual';
    if (p?.fecha) sub = `${base} · próximo ${fechaVer(p.fecha)}${p.dias === 1 ? ' (mañana)' : p.dias <= 7 ? ` (en ${p.dias} días)` : ''}`;
    else if (p?.ym) sub = `${base} · próximo en resumen de ${M.ymLabel(p.ym)}`;
    else sub = base;
  }
  else if (m.cuotas > 1) sub = (n >= 1 && n <= m.cuotas ? `Cuota ${n} de ${m.cuotas}` : n < 1 ? `Empieza ${M.ymLabel(m.primerResumen)}` : `Terminó ${M.ymLabel(M.ultimoResumen(m))}`);
  else sub = '';
  // Compras: fecha y cuota van en el renglón del comercio ("18/12/2026 - Cuota 1 de 6").
  let fCompra = '';
  if (m.frecuencia === 'Única') {
    const partes = [m.fecha ? fechaVer(m.fecha) : '', m.cuotas > 1 ? sub : n < 1 ? `Resumen de ${M.ymLabel(m.primerResumen)}` : ''].filter(Boolean);
    if (m.cuotas > 1) sub = '';
    if (partes.length) fCompra = ` <span class="t1-fecha">${esc(partes.join(' - '))}</span>`;
  }
  const right = opts.total
    ? (m.cuotas > 1
      // En cuotas: arriba la cuota ("6 x $ 5.207,33"), abajo el total ("TOTAL $ 31.244,00").
      ? `<b class="num ${m.monto < 0 ? 'neg' : ''}"><span class="cuo-n">${m.cuotas} x</span> ${money(m.monto / m.cuotas, m.moneda, true)}</b><span class="tiny muted">TOTAL ${money(m.monto, m.moneda, true)}</span>`
      : `<b class="num ${m.monto < 0 ? 'neg' : ''}">${money(m.monto, m.moneda, true)}</b><span class="tiny muted">${esc(m.frecuencia === 'Única' ? '' : m.frecuencia)}</span>`)
    : `<b class="num ${cuota < 0 ? 'neg' : ''}">${money(cuota || (m.frecuencia === 'Única' ? 0 : m.monto), m.moneda, true)}</b><span class="tiny muted">${opts.noCard ? esc(m.tipo !== 'Compra' ? m.tipo : '') : esc(shortCard(m.tarjeta))}</span>`;
  // Modo conciliar (Movimientos): una tilde por mes, sin abrir el gasto. Si ese mes no se cobra, no hay nada que tildar.
  const conc = store.estaConciliado(m, ym);
  const chk = !ui.concMode || !(location.hash || '').startsWith('#/movimientos') ? ''
    : !conc && !M.seCobraEn(m, ym) ? '<span class="conc-chk no" aria-hidden="true"></span>'
      : `<span class="conc-chk ${conc ? 'on' : ''}" data-act="concMov" data-id="${esc(m.id)}" role="checkbox" aria-checked="${conc}" title="Conciliado en el resumen de ${M.ymLabel(ym)}">${conc ? '✓' : ''}</span>`;
  return `<button class="item ${M.isActive(m) ? '' : 'inactive'}${adicAttr(m)}" data-act="edit" data-id="${esc(m.id)}">
    ${chk}<span class="ic" style="background:color-mix(in srgb, ${esc(cat.color || '#999')} 18%, transparent)">${esc(cat.icono || '•')}</span>
    <span class="main"><span class="t1">${esc(m.comercio || m.detalle || '(sin comercio)')}${fCompra}${conc ? ' <span class="badge good">✓</span>' : ''}${!M.isActive(m) ? ` <span class="badge">${esc(m.estado)}</span>` : ''}</span>
      ${(() => { const t2 = [m.detalle && m.detalle !== '?' ? m.detalle : '', sub].filter(Boolean).join(' · '); return t2 ? `<span class="t2">${esc(t2)}</span>` : ''; })()}</span>
    <span class="right">${right}</span>
  </button>`;
}

function viewTarjetas() {
  const g = M.resumenGeneral(state, ui.ym);
  const inactivas = state.cards.filter((c) => !c.activa);
  return `<div class="page-title"><h1>Tarjetas</h1><span class="spacer"></span><button class="btn ghost" data-act="newCard">+ Tarjeta</button></div>
    <div class="cards-grid">${g.porTarjeta.map((r) => ccard(r.card, r)).join('')}</div>
    ${inactivas.length ? `<div class="section"><h2>Inactivas</h2></div><div class="cards-grid">${inactivas.map((c) => ccard(c, null)).join('')}</div>` : ''}`;
}

// Con el resumen leído, la lista de abajo puede no sumar lo mismo que el total: se muestra cuánto y por qué.
function difCargado(r) {
  if (!r.leido) return '';
  const dA = r.ars - r.cargadoArs, dU = r.usd - r.cargadoUsd;
  if (Math.abs(dA) <= 1 && Math.abs(dU) <= 0.02) return '';
  const par = (a, u) => [Math.abs(a) > 0.004 || !u ? money(a, 'ARS', true) : '', Math.abs(u) > 0.004 ? money(u, 'USD') : ''].filter(Boolean).join('<br>');
  return `<dt>Gastos cargados abajo</dt><dd class="num">${par(r.cargadoArs, r.cargadoUsd)}</dd>
          <dt>Diferencia</dt><dd class="num">${par(dA, dU)}</dd>
          <dd class="kv-nota">El total es el del resumen del banco. La diferencia suele ser por compras sin cargar, impuestos, intereses o importes que cambiaron.</dd>`;
}

function viewTarjeta(id) {
  const card = state.cards.find((c) => c.id === id);
  if (!card) return '<div class="empty">No encontré esa tarjeta.</div>';
  const r = M.resumenTarjeta(state, card.nombre, ui.ym);
  const oficial = M.cotizacion(state.cots, 'Oficial');
  const compras = r.lines.filter((l) => l.m.frecuencia === 'Única');
  const debitos = r.lines.filter((l) => l.m.frecuencia !== 'Única');
  const vto = M.fechaVto(card, ui.ym);
  const totalDeb = debitos.reduce((a, l) => a + (l.m.moneda === 'USD' ? l.cuota * oficial : l.cuota), 0);
  return `<div class="page-title"><button class="back" onclick="history.back()" aria-label="Volver">${I.back}</button><h1>${esc(card.nombre)}</h1>
      <span class="spacer"></span><button class="btn ghost" data-act="editCard" data-id="${esc(card.id)}">Editar</button></div>
    <div class="grid-2">
      <div>${ccard(card, r, { big: true })}</div>
      <div class="panel">
        <dl class="kv-list">
          <dt>Resumen</dt><dd>${M.ymLabel(ui.ym, true)} <span class="badge ${r.leido ? 'good' : ''}">${r.leido ? '✓ Leído' : 'Calculado'}</span></dd>
          <dt>Cierre</dt><dd>${M.fechaCierre(card, ui.ym).toLocaleDateString('es-AR', { day: 'numeric', month: 'long' })}${fechaNota(card, 'cierre', card.diaCierre)}</dd>
          <dt>Vencimiento</dt><dd>${vto.toLocaleDateString('es-AR', { day: 'numeric', month: 'long' })}${fechaNota(card, 'vencimiento', card.diaVencimiento)}</dd>
          <dt>En pesos</dt><dd class="num">${money(r.ars, 'ARS', true)}</dd>
          <dt>En dólares</dt><dd class="num">${usdTxt(r.usd)}${r.res?.pesificado ? ' <span class="badge warn">Pesificado</span>' : ''}</dd>
          ${r.res?.pesificado ? `<dt>Pagado en pesos</dt><dd class="num">${money(r.usdEnPesos, 'ARS', true)}</dd><dt>Sobrecosto vs. oficial</dt><dd class="num" style="color:var(--critical)">${money(r.sobrecosto, 'ARS', true)}</dd>` : ''}
          <dt>Total en pesos</dt><dd class="num">${money(r.totalPesos, 'ARS', true)}</dd>
          ${difCargado(r)}
          <dt>Deuda futura</dt><dd class="num">${money(r.deudaArs)}${r.deudaUsd ? ' + ' + money(r.deudaUsd, 'USD') : ''}</dd>
        </dl>
        <label class="switch"><span><b>Resumen conciliado</b><br><span class="small muted">Lo controlaste contra el resumen del banco</span></span>
          <input type="checkbox" data-act="concRes" data-card="${esc(card.nombre)}" ${r.res?.conciliado ? 'checked' : ''}></label>
        ${r.usd > 0 || r.res?.pesificado ? `<button class="btn ${r.res?.pesificado ? 'ghost' : 'danger'} block" data-act="pesificar" data-card="${esc(card.nombre)}">${r.res?.pesificado ? 'Editar pesificación' : 'El banco lo pesificó'}</button>` : ''}
        ${botonComparar(card)}
        ${resumenesDeTarjeta(card, ui.ym)}
        ${card.notas ? `<p class="small muted">${esc(card.notas)}</p>` : ''}
      </div>
    </div>
    <div class="section"><h2>Compras y cuotas</h2><span class="tiny muted">${compras.length}</span></div>
    <div class="list">${compras.map((l) => movItem(l.m, ui.ym, { noCard: true })).join('') || '<div class="empty">Sin compras en este resumen.</div>'}</div>
    <div class="section"><h2>Débitos automáticos</h2><span class="tiny muted">${money(totalDeb)} este mes</span></div>
    <div class="list">${debitos.map((l) => movItem(l.m, ui.ym, { noCard: true })).join('') || '<div class="empty">Sin débitos automáticos.</div>'}</div>`;
}

function filteredMovs(vista = ui.movFilter.vista) {
  const f = ui.movFilter;
  const qq = f.q.trim().toLowerCase();
  return state.movs.filter((m) => {
    if (f.tarjeta && m.tarjeta !== f.tarjeta) return false;
    if (f.categoria && m.categoria !== f.categoria) return false;
    // Titular / adicionales: sin dato cuenta como Titular.
    if (f.quien === 'Titular' && M.isAdicional(m)) return false;
    if (f.quien === '*' && !M.isAdicional(m)) return false;
    if (f.quien && f.quien !== 'Titular' && f.quien !== '*' && String(m.adicional || '').toLowerCase() !== f.quien.toLowerCase()) return false;
    if (f.conc === 'no' && (store.estaConciliado(m, ui.ym) || !M.seCobraEn(m, ui.ym))) return false;
    if (f.conc === 'si' && !store.estaConciliado(m, ui.ym)) return false;
    if (f.detalle === 'vacio' && String(m.detalle || '').trim() && m.detalle.trim() !== '?') return false;
    if (vista === 'vigentes' && !M.visibleEn(m, ui.ym, mesInicial())) return false;
    if (vista === 'mes' && !M.cuotaDelMes(m, ui.ym)) return false;
    if (vista === 'revisar' && !(m.notas || '').toLowerCase().includes('revisar') && m.detalle !== '?') return false;
    if (qq && !`${m.comercio} ${m.detalle} ${m.notas} ${m.tarjeta}`.toLowerCase().includes(qq)) return false;
    return true;
  });
}

// Encabezado de sección: cantidad y total. Suma el valor completo de cada consumo (no la cuota), sin los dados de baja o en pausa.
function grupoTotal(ms) {
  const suma = (cur) => ms.reduce((a, m) => (M.isActive(m) && (m.moneda === 'USD' ? 'USD' : 'ARS') === cur ? a + m.monto : a), 0);
  const ars = suma('ARS'), usd = suma('USD');
  return [Math.abs(ars) > 0.004 || Math.abs(usd) <= 0.004 ? money(ars) : '', Math.abs(usd) > 0.004 ? money(usd, 'USD') : ''].filter(Boolean)
    .map((t) => `<span class="num">${t}</span>`).join('<span class="mas">+</span>');
}
const grupoCab = (tit, cant, ms, fuera = 0) => `<span class="g-tit">${tit} <small>${cant}${fuera ? ` · suma ${fuera} más que no se ve${fuera === 1 ? '' : 'n'} acá` : ''}</small></span><span class="g-tot">${grupoTotal(ms)}</span>`;

function viewMovimientos() {
  const f = ui.movFilter;
  const list = filteredMovs();
  // Débitos que no se cobran en el mes que se mira (los anuales, casi siempre): van aparte, plegados salvo al buscar.
  const cobra = (m) => M.seCobraEn(m, ui.ym) || store.estaConciliado(m, ui.ym);
  const debitos = list.filter((m) => m.frecuencia !== 'Única');
  const recur = debitos.filter(cobra), sinCobro = debitos.filter((m) => !cobra(m));
  const verSinCobro = !!ui.showTable.sinCobro || !!f.q.trim();
  const asc = f.orden === 'asc';
  const compras = list.filter((m) => m.frecuencia === 'Única').sort((a, b) => asc ? (a.fecha || '').localeCompare(b.fecha || '') : (b.fecha || '').localeCompare(a.fecha || ''));
  const groups = new Map();
  for (const m of compras) {
    const k = m.fecha ? m.fecha.slice(0, 7) : 'sin';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  }
  // El total de cada mes es todo lo consumido ese mes: incluye lo que ya se terminó de pagar aunque la vista no lo muestre.
  const delMes = new Map();
  for (const m of f.vista === 'vigentes' || f.vista === 'mes' ? filteredMovs('todos') : list) {
    if (m.frecuencia !== 'Única') continue;
    const k = m.fecha ? m.fecha.slice(0, 7) : 'sin';
    if (!delMes.has(k)) delMes.set(k, []);
    delMes.get(k).push(m);
  }
  const opt = (v, t, sel) => `<option value="${esc(v)}" ${sel === v ? 'selected' : ''}>${esc(t)}</option>`;
  // Adicionales: los configurados y los que aparecen en gastos.
  const quienes = [...new Set([...state.adics.map((a) => a.nombre), ...state.movs.filter(M.isAdicional).map((m) => m.adicional)])];
  return `<div class="page-title"><h1>Movimientos</h1><span class="spacer"></span><span class="muted small">${list.length}</span></div>
    <div class="search">${I.search}<input class="input" id="movQ" placeholder="Buscar comercio, detalle o nota" value="${esc(f.q)}"><button type="button" class="search-clear" data-act="clearQ" data-for="movQ" aria-label="Borrar búsqueda" ${f.q ? '' : 'hidden'}>×</button></div>
    <div class="filters">
      <select class="input" data-filter="vista">${opt('vigentes', 'Vigentes en el mes', f.vista)}${opt('mes', 'Con cuota este mes', f.vista)}${opt('todos', 'Todos', f.vista)}${opt('revisar', 'Para revisar', f.vista)}</select>
      <select class="input" data-filter="tarjeta">${opt('', 'Todas las tarjetas', f.tarjeta)}${M.activeCards(state).map((c) => opt(c.nombre, c.nombre, f.tarjeta)).join('')}</select>
      <select class="input" data-filter="categoria">${opt('', 'Todas las categorías', f.categoria)}${state.cats.map((c) => opt(c.nombre, c.nombre, f.categoria)).join('')}</select>
      ${quienes.length ? `<select class="input" data-filter="quien">${opt('', 'Titular y adicionales', f.quien)}${opt('Titular', 'Solo titular', f.quien)}${quienes.length > 1 ? opt('*', 'Todos los adicionales', f.quien) : ''}${quienes.map((n) => opt(n, `Solo ${n}`, f.quien)).join('')}</select>` : ''}
      <select class="input" data-filter="detalle">${opt('', 'Con y sin detalle', f.detalle)}${opt('vacio', 'Sin detalle', f.detalle)}</select>
      <select class="input" data-filter="orden">${opt('desc', 'Más recientes primero', f.orden)}${opt('asc', 'Más antiguos primero', f.orden)}</select>
      <select class="input" data-filter="conc">${opt('', 'Conciliados y sin conciliar', f.conc)}${opt('no', 'Falta conciliar', f.conc)}${opt('si', 'Conciliados', f.conc)}</select>
      <label class="conc-toggle"><input type="checkbox" data-act="concMode" ${ui.concMode ? 'checked' : ''}><span>Conciliar</span></label>
    </div>
    <div class="list">
      ${recur.length ? `<button type="button" class="group-h group-toggle" data-act="toggleDeb" aria-expanded="${!debCerrado()}">${grupoCab(`<i class="caret">${debCerrado() ? '▸' : '▾'}</i>Débitos automáticos`, recur.length, recur)}</button>${debCerrado() ? '' : recur.map((m) => movItem(m, ui.ym, { total: true })).join('')}` : ''}
      ${sinCobro.length ? `<button type="button" class="group-h group-toggle" data-act="table" data-id="sinCobro" aria-expanded="${verSinCobro}">${grupoCab(`<i class="caret">${verSinCobro ? '▾' : '▸'}</i>Débitos que no se cobran en ${M.ymLabel(ui.ym)}`, sinCobro.length, sinCobro)}</button>${verSinCobro ? sinCobro.map((m) => movItem(m, ui.ym, { total: true })).join('') : ''}` : ''}
      ${[...groups.entries()].map(([k, ms]) => `<div class="group-h">${grupoCab(k === 'sin' ? 'Sin fecha' : M.ymLabel(k, true), ms.length, delMes.get(k), delMes.get(k).filter((m) => M.isActive(m) && !ms.includes(m)).length)}</div>${ms.map((m) => movItem(m, ui.ym, { total: true })).join('')}`).join('')}
      ${list.length ? '' : '<div class="empty"><span class="e-ico">🔍</span>No hay movimientos con estos filtros.</div>'}
    </div>`;
}

function viewCuotas() {
  const oficial = M.cotizacion(state.cots, 'Oficial');
  const items = state.movs.filter((m) => M.isActive(m) && m.frecuencia === 'Única' && m.cuotas > 1 && M.cuotasRestantes(m, ui.ym) > 0)
    .map((m) => ({ m, rest: M.cuotasRestantes(m, ui.ym), saldo: M.saldoRestante(m, ui.ym), fin: M.ultimoResumen(m) }))
    .sort((a, b) => a.fin.localeCompare(b.fin));
  const totArs = items.filter((x) => x.m.moneda === 'ARS').reduce((a, x) => a + x.saldo, 0);
  const totUsd = items.filter((x) => x.m.moneda === 'USD').reduce((a, x) => a + x.saldo, 0);
  const proj = M.proyeccion(state, M.ymAdd(ui.ym, 1), 6);
  const libera = items.filter((x) => x.fin === ui.ym || M.ymIndex(x.fin) === M.ymIndex(ui.ym) + 1);
  return `<div class="page-title"><h1>Cuotas pendientes</h1></div>
    <div class="totals">
      <div class="stat"><span>Deuda en cuotas (después de ${M.ymLabel(ui.ym)})</span><b class="num">${money(totArs + totUsd * oficial)}</b></div>
      <div class="stat"><span>Compras en curso</span><b class="num">${items.length}</b></div>
      <div class="stat"><span>Terminan en los próximos 2 meses</span><b class="num">${libera.length}</b></div>
    </div>
    <div class="panel" style="margin-top:16px"><div class="section" style="margin-top:0"><h2>Lo que ya está comprometido</h2><span class="tiny muted">Próximos 6 resúmenes</span></div>${colChart(proj)}</div>
    <div class="section"><h2>Por fecha de fin</h2></div>
    <div class="list">${items.map(({ m, rest, saldo, fin }) => {
      const n = Math.max(0, M.cuotaN(m, ui.ym));
      const pct = Math.min(100, (n / m.cuotas) * 100);
      const cat = catOf(m.categoria);
      return `<button class="item${adicAttr(m)}" data-act="edit" data-id="${esc(m.id)}">
        <span class="ic" style="background:color-mix(in srgb, ${esc(cat.color)} 18%, transparent)">${esc(cat.icono || '•')}</span>
        <span class="main"><span class="t1">${esc(m.comercio)}</span>
          ${m.detalle && m.detalle !== '?' ? `<span class="t2">${esc(m.detalle)}</span>` : ''}
          <span class="t2">${esc(shortCard(m.tarjeta))} · cuota ${n} de ${m.cuotas} · termina ${M.ymLabel(fin)}</span>
          <span class="progress"><i style="width:${pct}%"></i></span></span>
        <span class="right"><b class="num">${money(saldo, m.moneda)}</b><span class="tiny muted">${rest} restante${rest === 1 ? '' : 's'}</span></span>
      </button>`;
    }).join('') || '<div class="empty"><span class="e-ico">🎉</span>No quedan cuotas pendientes.</div>'}</div>`;
}

// ---------- resúmenes (PDF en Google Drive) ----------
const DRIVE_API_URL = 'https://console.cloud.google.com/apis/library/drive.googleapis.com';
async function loadResumenes() {
  const folder = store.getConfig().driveFolder;
  if (!folder || ui.res.loading) return;
  ui.res.loading = true; ui.res.error = ''; render();
  try {
    if (!S.isSignedIn()) throw new S.AuthError('Conectate con Google');
    ui.res.data = await R.fetchAll(folder);
  } catch (e) {
    ui.res.error = e instanceof S.AuthError ? 'login' : /insufficient|scope/i.test(e.message) ? 'scope'
      : /has not been used|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(e.message) ? 'api' : e.message;
  } finally { ui.res.loading = false; render(); }
}
function resItems() {
  const d = ui.res.data;
  if (!d) return [];
  const cards = state.cards;
  return d.items.map((it) => ({ ...it, card: it.label ? R.matchCard(it.label, cards) : null }));
}
function resList() {
  const { q, card, kind } = ui.res;
  const nq = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/\s+/).filter(Boolean);
  const items = resItems().filter((it) => {
    if (kind === 'resumen' && it.kind !== 'resumen') return false;
    if (card && it.card?.id !== card) return false;
    if (nq.length) {
      const hay = `${it.name} ${it.card?.nombre || ''} ${it.ym}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      if (!nq.every((w) => hay.includes(w))) return false;
    }
    return true;
  }).sort((a, b) => (b.ym || '').localeCompare(a.ym || '') || (a.card?.nombre || a.name).localeCompare(b.card?.nombre || b.name));
  if (!items.length) return '<div class="empty">No encontré resúmenes con ese filtro.</div>';
  const groups = [];
  for (const it of items) {
    const k = it.ym || '';
    if (!groups.length || groups[groups.length - 1].k !== k) groups.push({ k, list: [] });
    groups[groups.length - 1].list.push(it);
  }
  const shown = groups.slice(0, ui.res.more ? groups.length : 12);
  return shown.map((g) => `<div class="group-h"><span>${g.k ? `Vencimiento ${esc(M.ymLabel(g.k, true))}` : 'Sin mes'}</span><span>${g.list.length}</span></div>
    ${g.list.map((it) => `<div class="item">
      <span class="ic" style="background:${it.card ? `color-mix(in srgb, ${esc(it.card.color || '#1565c0')} 22%, transparent)` : 'var(--surface-2)'}">${it.kind === 'pago' ? '🧾' : it.ext === 'pdf' ? '📄' : '📝'}</span>
      <span class="main"><span class="t1">${esc(it.card ? it.card.nombre : it.label || it.name)}</span>
        <span class="t2">${[it.kind === 'resumen' ? '' : esc(it.tipo.toLowerCase().replace(/^./, (c) => c.toUpperCase())), it.fecha ? `Vto. ${esc(fechaVer(it.fecha))}` : '', it.ext && it.ext !== 'pdf' ? `.${esc(it.ext)}` : ''].filter(Boolean).join(' · ') || 'Resumen'}</span></span>
      <span class="right res-links"><a href="${esc(it.url)}" target="_blank" rel="noopener">${it.kind === 'resumen' ? 'Abrir resumen' : 'Abrir archivo'} ↗</a><a href="${esc(R.folderUrl(it.parent || ui.res.data.folderId))}" target="_blank" rel="noopener">Abrir ubicación ↗</a></span></div>`).join('')}`).join('')
    + (groups.length > shown.length ? `<button class="table-toggle" data-act="resMore">Ver los ${groups.length - shown.length} meses anteriores</button>` : '');
}
function resumenesDeTarjeta(card, ym) {
  if (!ui.res.data) return '';
  const its = resItems().filter((it) => it.card?.id === card.id && it.ym === ym);
  if (!its.length) return `<p class="small muted">No hay resumen de ${esc(M.ymLabel(ym, true))} en Drive todavía. <a href="#/resumenes">Ver resúmenes</a></p>`;
  return its.map((it) => `<a class="btn ghost block" href="${esc(it.url)}" target="_blank" rel="noopener" style="margin-top:8px">${it.kind === 'pago' ? '🧾' : '📄'} ${esc(it.tipo.toLowerCase().replace(/^./, (c) => c.toUpperCase()))} ↗</a>`).join('');
}
function viewResumenes() {
  const cfg = store.getConfig();
  const folder = cfg.driveFolder;
  const head = `<div class="page-title"><h1>Resúmenes</h1><span class="spacer"></span>
    ${folder ? `<div class="res-actions"><button class="btn ghost" data-act="resReload" ${ui.res.loading ? 'disabled' : ''}>${ui.res.loading ? 'Actualizando…' : 'Actualizar'}</button>
    <a class="btn ghost" href="${esc(R.folderUrl(folder))}" target="_blank" rel="noopener">Carpeta en Drive ↗</a></div>` : ''}</div>`;
  if (state.demo) return `${head}<div class="empty">En el modo de ejemplo no hay resúmenes. Conectá tu cuenta de Google para verlos.</div>`;
  const setup = `<div class="panel"><p class="small muted">Pegá el link de la carpeta de Google Drive donde guardás los resúmenes (la que tiene las subcarpetas "RT AAAAMM").</p>
    <div class="field"><label>Carpeta de resúmenes (link o ID)</label><input class="input" id="cfgDrive" value="${esc(folder || '')}" placeholder="https://drive.google.com/drive/folders/…"></div>
    <button class="btn primary" data-act="saveDrive">Guardar</button></div>`;
  if (!folder) return head + setup;
  const err = ui.res.error;
  let banner = '';
  if (err === 'login') banner = `<div class="alert info"><span class="ico">🔐</span><div><b>Conectate con Google</b><span class="small muted">Hace falta para leer la carpeta de Drive.</span></div><button class="btn primary act" data-act="resGrant">Conectar</button></div>`;
  else if (err === 'scope') banner = `<div class="alert info"><span class="ico">🔐</span><div><b>Falta permiso para ver Drive</b><span class="small muted">La app solo lee la lista de archivos y los abre en Drive. No modifica nada.</span></div><button class="btn primary act" data-act="resGrant">Dar acceso</button></div>`;
  else if (err === 'api') banner = `<div class="alert info"><span class="ico">🔐</span><div><b>Falta habilitar la API de Google Drive</b><span class="small muted">En tu proyecto de Google Cloud "Gastos TC", abrí <a href="${DRIVE_API_URL}" target="_blank" rel="noopener">Google Drive API</a> y tocá Habilitar. Después tocá Reintentar.</span></div><button class="btn primary act" data-act="resReload">Reintentar</button></div>`;
  else if (err) banner = `<div class="alert info"><span class="ico">🔐</span><div><b>No pude leer la carpeta</b><span class="small muted">${esc(err)}</span></div><button class="btn primary act" data-act="resReload">Reintentar</button></div>`;
  const d = ui.res.data;
  if (!d && !ui.res.loading && !err) setTimeout(loadResumenes, 0);
  if (d && (d.folderId !== folder || (d.items[0] && !('parent' in d.items[0]))) && !ui.res.loading && !err) setTimeout(loadResumenes, 0);
  const cardsWith = state.cards.filter((c) => c.activa !== false);
  const filters = `<div class="search">${I.search}<input class="input" id="resQ" placeholder="Buscar: banco, año, pago, dólares…" value="${esc(ui.res.q)}" autocomplete="off"><button type="button" class="search-clear" data-act="clearQ" data-for="resQ" aria-label="Borrar búsqueda" ${ui.res.q ? '' : 'hidden'}>×</button></div>
    <div class="filters">
      <select class="input" id="resCard"><option value="">Todas las tarjetas</option>${cardsWith.map((c) => `<option value="${esc(c.id)}" ${ui.res.card === c.id ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select>
      <div class="seg">${[['resumen', 'Resúmenes'], ['todos', 'Todo']].map(([k, t]) => `<button type="button" data-act="resKind" data-v="${k}" class="${ui.res.kind === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    </div>`;
  const cmp = compararList();
  const body = d && d.folderId === folder ? `<div id="resList" class="list">${resList()}</div><p class="tiny muted" style="margin-top:12px">${d.items.length} archivos · actualizado ${new Date(d.at).toLocaleString('es-AR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} · <a href="#/resumenes" data-act="resConfig">Cambiar carpeta</a></p>`
    : ui.res.loading ? '<div class="empty">Leyendo la carpeta de Drive…</div>' : '';
  return head + banner + (ui.res.showConfig ? setup : '') + cmp + filters + body;
}

// ---------- comparar el resumen con lo cargado ----------
// Las fechas del resumen son exactas; sin resumen leído, salen de los días habituales de la tarjeta.
function fechaNota(card, campo, dia) {
  if (M.fechasDe(card, ui.ym)?.[campo]) return ' <span class="tiny muted">(según el resumen)</span>';
  return dia ? '' : ' <span class="tiny muted">(estimado)</span>';
}
const compararCard = (tarjeta, mes) => C.comparar({ movs: state.movs, consumos: state.consumos, tarjeta, mes, leido: leidoDe(tarjeta, mes), conciliado: (m) => store.estaConciliado(m, mes) });
const leidoDe = (tarjeta, mes) => state.leidos.find((l) => l.tarjeta === tarjeta && l.mes === mes);
const pesificadoEn = (tarjeta, mes) => !!state.resumenes.find((x) => x.tarjeta === tarjeta && x.mes === mes)?.pesificado;
const devolucionDe = (tarjeta, mes) => {
  const antes = M.ymAdd(mes, -1);
  return C.controlDevolucion({ consumos: state.consumos, tarjeta, mes, leidoAntes: !!leidoDe(tarjeta, antes), pesificadoAntes: pesificadoEn(tarjeta, antes) });
};
// Resultado de la devolución de la percepción en dólares: aviso si no vino o no da igual, línea simple si está bien.
function devolucionAviso(d) {
  if (!d?.aviso) return '';
  const mes = M.ymLabel(d.antes);
  const [tit, txt] = d.estado === 'falta'
    ? ['No vino la devolución de la percepción en dólares', `En el resumen de ${mes} te cobraron ${money(d.esperada)}. Si pagaste los dólares con dólares, reclamala al banco.`]
    : ['La devolución de la percepción en dólares no da igual', `En el resumen de ${mes} te cobraron ${money(d.esperada)} y te devolvieron ${money(d.devuelta)}.`];
  return `<div class="alert warn"><span class="ico">⚠️</span><div><b>${tit}</b><span class="small muted">${txt}</span></div></div>`;
}
function cargoTxt(l, d) {
  if (!C.esPercepcionUsd(l)) return '';
  if (l.importe > 0) {
    return pesificadoEn(l.tarjeta, l.mes) ? 'Saldo en dólares pesificado: no corresponde devolución'
      : `Si pagás los dólares con dólares, la devuelven en el resumen de ${M.ymLabel(M.ymAdd(l.mes, 1))}`;
  }
  const mes = M.ymLabel(d.antes);
  return { igual: `✓ Devuelve la percepción de ${mes}`, distinta: `<span class="cmp-dif">No da igual: la percepción de ${mes} fue ${money(d.esperada)}</span>`,
    sinDato: `Devuelve la percepción de ${mes} (ese resumen no se leyó)` }[d.estado] || '';
}
const pendTxt = (n, d) => [n ? `${n} para revisar` : '', d?.aviso ? 'revisar devolución' : ''].filter(Boolean).join(' · ') || 'Todo coincide';
function botonComparar(card) {
  if (!leidoDe(card.nombre, ui.ym)) return '';
  const r = compararCard(card.nombre, ui.ym), d = devolucionDe(card.nombre, ui.ym);
  return `<a class="btn ${r.pendientes || d?.aviso ? 'primary' : 'ghost'} block" href="#/comparar/${encodeURIComponent(card.id)}" style="margin-top:8px">Comparar con el resumen · ${pendTxt(r.pendientes, d)}</a>`;
}
function compararList() {
  const ls = state.leidos.filter((l) => l.mes === ui.ym && cardOf(l.tarjeta));
  if (!ls.length) return '';
  return `<div class="section"><h2>Comparar con lo cargado</h2><span class="tiny muted">${M.ymLabel(ui.ym)}</span></div>
    <div class="list" style="margin-bottom:18px">${ls.map((l) => {
    const c = cardOf(l.tarjeta), r = compararCard(l.tarjeta, l.mes), d = devolucionDe(l.tarjeta, l.mes), rev = r.pendientes || d?.aviso;
    const conc = state.resumenes.find((x) => x.tarjeta === l.tarjeta && x.mes === l.mes)?.conciliado;
    return `<a class="item cmp-item" href="#/comparar/${encodeURIComponent(c.id)}"><span class="ic" style="background:color-mix(in srgb, ${esc(c.color || '#1565c0')} 22%, transparent)">${rev ? '🔎' : '✅'}</span>
      <span class="main"><span class="t1">${esc(l.tarjeta)}</span><span class="t2">${r.ok.length} coinciden</span></span>
      <span class="right cmp-badges"><span class="badge ${rev ? 'warn' : 'good'}">${pendTxt(r.pendientes, d)}</span>${conc ? '<span class="badge solid">✓ Resumen conciliado</span>' : '<span class="badge outline">Falta conciliar</span>'}</span></a>`;
  }).join('')}</div>`;
}
const DIF_TXT = {
  importe: (d, m) => `${m.frecuencia === 'Única' && m.cuotas > 1 ? 'Cuota' : 'Importe'}: ${money(d.app, m.moneda)} → ${money(d.resumen, m.moneda)}`,
  cuotas: (d) => `Cuotas: ${d.app} → ${d.resumen}`,
  primer: (d) => `1ª cuota en el resumen de ${M.ymLabel(d.app) || 'sin dato'} → ${M.ymLabel(d.resumen)}`,
  fecha: (d) => `Fecha: ${d.app ? fechaVer(d.app) : 'sin dato'} → ${fechaVer(d.resumen)}`,
  titular: (d) => `A nombre de: ${d.app} → ${d.resumen}`,
  estado: (d) => `Está como «${d.app}» en la app, pero lo cobraron`,
  cancelada: () => 'La suscripción figura cancelada, pero la cobraron',
};
const lineaTit = (l) => `${esc(l.comercio)} <span class="t1-fecha">${esc([l.fecha ? fechaVer(l.fecha) : '', l.cuotas > 1 ? `Cuota ${l.cuota} de ${l.cuotas}` : ''].filter(Boolean).join(' - '))}</span>`;
const cmpRow = (tit, sub, importe, moneda, botones, adic) => `<div class="cmp-row"${adic ? ` style="border-left:3px solid ${esc(adicColor(adic))}"` : ''}>
    <div class="cmp-top"><div class="cmp-main"><div class="cmp-t1">${tit}${adic ? ` <span class="cmp-adic" style="color:${esc(adicColor(adic))}">${esc(adic)}</span>` : ''}</div>${sub ? `<div class="cmp-t2">${sub}</div>` : ''}</div><b class="num">${money(importe, moneda)}</b></div>
    ${botones ? `<div class="cmp-btns">${botones}</div>` : ''}</div>`;
const adicDe = (t) => (t && t !== 'Titular' ? t : '');
const movTxt = (m) => esc([m.comercio, m.detalle && m.detalle !== '?' ? m.detalle : ''].filter(Boolean).join(' · '));
const btnC = (act, id, txt, cls = 'ghost') => `<button class="btn ${cls}" data-act="${act}" data-id="${esc(id)}">${txt}</button>`;

function viewComparar(id) {
  const card = state.cards.find((c) => c.id === id);
  if (!card) return '<div class="empty">No encontré esa tarjeta.</div>';
  const head = `<div class="page-title"><button class="back" onclick="history.back()" aria-label="Volver">${I.back}</button><h1>${esc(card.nombre)}</h1></div>`;
  const le = leidoDe(card.nombre, ui.ym);
  if (!le) return `${head}<div class="empty">Todavía no se leyó el resumen de ${esc(M.ymLabel(ui.ym, true))} de esta tarjeta.</div>`;
  const r = compararCard(card.nombre, ui.ym);
  const dev = devolucionDe(card.nombre, ui.ym);
  const res = state.resumenes.find((x) => x.tarjeta === card.nombre && x.mes === ui.ym);
  const corregibles = r.revisar.filter((x) => Object.keys(x.cambio).length);
  const f = (iso) => (iso ? fechaVer(iso) : 'sin dato');
  const sec = (tit, n, html, extra = '') => (n ? `<div class="section"><h2>${tit}</h2><span class="tiny muted">${n}</span>${extra}</div><div class="list">${html}</div>` : '');
  const plegada = (tit, n, html) => (n ? `<details class="cmp-det"><summary>${tit} (${n})</summary><div class="list">${html}</div></details>` : '');
  const pares = r.noVino.length > 0;
  return `${head}
    <div class="panel">
      <p style="margin:0 0 8px"><b>Resumen de ${esc(M.ymLabel(ui.ym, true))}:</b> ${r.ok.length} coinciden, ${r.pendientes ? `${r.pendientes} para revisar` : 'no queda nada para revisar'}.</p>
      ${/^ok/i.test(le.control) ? '' : `<div class="alert warn"><span class="ico">⚠️</span><div><b>La lectura puede estar incompleta</b><span class="small muted">${esc(le.control || 'No se pudo verificar que los consumos sumen el total del resumen.')}</span></div></div>`}
      ${devolucionAviso(dev)}
      <dl class="kv-list">
        <dt>Cierre</dt><dd>${f(le.cierre)}</dd><dt>Vencimiento</dt><dd>${f(le.vencimiento)}</dd>
        <dt>Próximo cierre</dt><dd>${f(le.proxCierre)}</dd><dt>Próximo vencimiento</dt><dd>${f(le.proxVencimiento)}</dd>
        <dt>Total del resumen</dt><dd class="num">${money(le.totalArs)}${le.totalUsd ? ` + ${money(le.totalUsd, 'USD')}` : ''}</dd>
        ${dev?.estado === 'igual' ? `<dt>Percepción de ${esc(M.ymLabel(dev.antes))} devuelta</dt><dd class="num">✓ ${money(dev.devuelta)}</dd>` : ''}
      </dl>
      <div class="cmp-btns">
        <button class="btn ghost" data-act="cmpFechas" data-id="${esc(card.id)}">Corregir fechas</button>
        ${r.sinTildar.length ? `<button class="btn primary" data-act="cmpTildar" data-id="${esc(card.id)}">Tildar los ${r.sinTildar.length} que coinciden</button>` : ''}
        ${!r.pendientes && !res?.conciliado ? `<button class="btn primary" data-act="cmpCerrar" data-id="${esc(card.id)}">Marcar resumen conciliado</button>` : ''}
        ${res?.conciliado ? '<span class="badge good">✓ Resumen conciliado</span>' : ''}
      </div>
    </div>
    ${sec('No da igual', r.revisar.length, r.revisar.map((x) => cmpRow(lineaTit(x.l), `${movTxt(x.m)}<br>${x.difs.map((d) => `<span class="cmp-dif">${esc(DIF_TXT[d.campo](d, x.m))}</span>`).join('<br>')}`, x.l.importe, x.l.moneda,
    `${Object.keys(x.cambio).length ? btnC('cmpFix', x.l.id, 'Corregir', 'primary') : ''}${x.difs.some((d) => d.campo === 'estado') ? btnC('cmpActivar', x.l.id, 'Activar') : ''}${btnC('edit', x.m.id, 'Ver gasto')}${btnC('cmpDejar', x.l.id, 'Dejar así')}`, adicDe(x.l.titular))).join(''),
    corregibles.length > 1 ? `<button class="link" data-act="cmpFixAll" data-id="${esc(card.id)}">Corregir las ${corregibles.length}</button>` : '')}
    ${sec('Falta cargar', r.falta.length, r.falta.map(({ l, otra, iguales }) => cmpRow(lineaTit(l), otra ? `Está cargado en ${esc(otra.tarjeta)}: ${movTxt(otra)}` : iguales > 1 ? `<span class="cmp-dif">Hay ${iguales} cobros iguales el mismo día: fijate si está repetido</span>` : '', l.importe, l.moneda,
    `${otra ? btnC('cmpMover', l.id, 'Pasar a esta tarjeta', 'primary') : btnC('cmpAdd', l.id, 'Agregar', 'primary')}${pares ? btnC('cmpVincular', l.id, 'Ya está cargado') : ''}${btnC('cmpIgnorar', l.id, 'Ignorar')}`, adicDe(l.titular))).join(''))}
    ${sec('Cargado, pero no vino', r.noVino.length, r.noVino.map(({ m, otra, cambio }) => cmpRow(`${esc(m.comercio)} <span class="t1-fecha">${m.fecha ? fechaVer(m.fecha) : ''}</span>`,
    `${esc(m.detalle && m.detalle !== '?' ? m.detalle : '')}${otra ? `<br><span class="cmp-dif">También está cargado en ${esc(otra.tarjeta)}</span>` : ''}${cambio ? `<br><span class="cmp-dif">Es del día del cierre o posterior: la 1ª cuota va en el resumen de ${M.ymLabel(cambio.primerResumen)}</span>` : ''}`, m.frecuencia === 'Única' ? m.monto / m.cuotas : m.monto, m.moneda,
    `${otra ? btnC('cmpQuitar', m.id, 'Quitar de esta tarjeta', 'danger') : ''}${cambio ? btnC('cmpPosterior', m.id, 'Corregir', 'primary') : ''}${btnC('edit', m.id, 'Ver gasto')}${btnC('cmpNoVinoOk', m.id, 'Está bien así')}`, adicDe(C.titularDe(m)))).join(''))}
    ${r.pendientes ? '' : '<div class="empty">Todo lo del resumen está cargado y coincide.</div>'}
    ${plegada('Coinciden', r.ok.length, r.ok.map(({ m }) => movItem(m, ui.ym, { noCard: true })).join(''))}
    ${plegada('Terminaron en diciembre y quedaron en el Excel viejo', r.terminadas.length, r.terminadas.map(({ l }) => cmpRow(lineaTit(l), '', l.importe, l.moneda, '', adicDe(l.titular))).join(''))}
    ${plegada('Impuestos y cargos', r.cargos.length, r.cargos.map((l) => cmpRow(lineaTit(l), cargoTxt(l, dev), l.importe, l.moneda, '')).join(''))}
    ${plegada('Ignorados', r.ignoradas.length, r.ignoradas.map(({ l }) => cmpRow(lineaTit(l), '', l.importe, l.moneda, btnC('cmpRestaurar', l.id, 'Volver a revisar'), adicDe(l.titular))).join(''))}`;
}
// Busca un consumo en la comparación del mes que se está viendo.
function consumoDe(id) {
  const l = state.consumos.find((c) => c.id === id);
  if (!l) return {};
  const r = compararCard(l.tarjeta, l.mes);
  return { l, r, x: r.revisar.find((y) => y.l.id === id) || r.falta.find((y) => y.l.id === id) };
}
function accionComparar(act, id) {
  const card = state.cards.find((c) => c.id === id);
  if (act === 'cmpTildar') {
    const r = compararCard(card.nombre, ui.ym);
    store.conciliar(r.sinTildar.map((x) => x.m), ui.ym); toast(`${r.sinTildar.length} gastos conciliados en ${M.ymLabel(ui.ym)}`);
  } else if (act === 'cmpCerrar') { store.saveResumen(card.nombre, ui.ym, { conciliado: true }); toast('Resumen marcado como conciliado'); }
  else if (act === 'cmpFechas') openFechasForm(leidoDe(card.nombre, ui.ym));
  else if (act === 'cmpFixAll') {
    const xs = compararCard(card.nombre, ui.ym).revisar.filter((x) => Object.keys(x.cambio).length);
    const prev = xs.map((x) => ({ ...x.m }));
    if (!confirm(`¿Corregir ${xs.length} gastos con los datos del resumen?`)) return;
    xs.forEach((x) => store.saveMov({ ...x.m, ...x.cambio }));
    toast(`${xs.length} gastos corregidos`, { label: 'Deshacer', fn: () => prev.forEach((m) => store.saveMov(m)) }, 9000);
  } else if (act === 'cmpQuitar') {
    const m = state.movs.find((y) => y.id === id); if (!m) return;
    const prev = { ...m }; store.deleteMov(id);
    toast('Quitado de esta tarjeta', { label: 'Deshacer', fn: () => store.saveMov(prev) }, 9000);
  } else if (act === 'cmpPosterior') {
    const x = compararCard(state.movs.find((y) => y.id === id)?.tarjeta, ui.ym).noVino.find((y) => y.m.id === id); if (!x?.cambio) return;
    const prev = { ...x.m }; store.saveMov({ ...x.m, ...x.cambio });
    toast('Gasto corregido', { label: 'Deshacer', fn: () => store.saveMov(prev) }, 6000);
  } else if (act === 'cmpNoVinoOk') {
    const m = state.movs.find((y) => y.id === id); if (!m) return;
    const cid = `nv-${m.id}-${ui.ym}`;
    store.saveConsumo({ id: cid, tarjeta: m.tarjeta, mes: ui.ym, comercio: m.comercio, moneda: m.moneda, clase: 'Sin cobro', movimientoId: m.id }, { decision: 'Aceptado' });
    toast('Listo, no lo marco más en este resumen', { label: 'Deshacer', fn: () => store.deleteConsumo(cid) });
  } else {
    const { l, r, x } = consumoDe(id); if (!l) return;
    if (act === 'cmpRestaurar') { store.saveConsumo(l, { decision: '' }); return; }
    if (!x) return;
    if (act === 'cmpFix' || act === 'cmpActivar') {
      const prev = { ...x.m };
      store.saveMov({ ...x.m, ...(act === 'cmpFix' ? x.cambio : { estado: 'Activo' }) });
      toast('Gasto corregido', { label: 'Deshacer', fn: () => store.saveMov(prev) }, 6000);
    } else if (act === 'cmpDejar') { store.saveConsumo(l, { decision: 'Aceptado', movimientoId: x.m.id }); toast('Queda como está', { label: 'Deshacer', fn: () => store.saveConsumo(l, {}) }); }
    else if (act === 'cmpIgnorar') { store.saveConsumo(l, { decision: 'Ignorado' }); toast('Ignorado', { label: 'Deshacer', fn: () => store.saveConsumo(l, {}) }); }
    else if (act === 'cmpAdd') openMovForm(null, C.movDesde(l));
    else if (act === 'cmpMover') { const prev = { ...x.otra }; store.saveMov({ ...x.otra, tarjeta: l.tarjeta }); toast('Pasado a esta tarjeta', { label: 'Deshacer', fn: () => store.saveMov(prev) }, 6000); }
    else if (act === 'cmpVincular') openVincular(l, r.noVino.map((y) => y.m));
  }
}
function openVincular(l, movs) {
  const cands = movs.filter((m) => m.moneda === l.moneda);
  openSheet(`<h3>¿Cuál es?</h3><p class="small muted">${esc(l.comercio)} · ${money(l.importe, l.moneda)}. Elegí el gasto cargado que corresponde.</p>
    <div class="list">${cands.map((m) => `<button class="item" data-vinc="${esc(m.id)}"><span class="main"><span class="t1">${esc(m.comercio)}</span><span class="t2">${esc(m.detalle)}</span></span><span class="right"><b class="num">${money(m.frecuencia === 'Única' ? m.monto / m.cuotas : m.monto, m.moneda)}</b></span></button>`).join('') || '<div class="empty">No hay gastos sin usar en esta tarjeta y moneda.</div>'}</div>
    <div class="actions"><button class="btn ghost" id="vCancel">Cancelar</button></div>`, (sh) => {
    $('#vCancel', sh).addEventListener('click', () => closeSheet());
    $$('[data-vinc]', sh).forEach((b) => b.addEventListener('click', () => { store.saveConsumo(l, { movimientoId: b.dataset.vinc, decision: '' }); closeSheet(); toast('Vinculado'); }));
  });
}
function openFechasForm(le) {
  if (!le) return;
  const campo = (id, t, v) => `<div class="field"><label>${t}</label><input class="input" type="date" id="${id}" value="${esc(v)}"></div>`;
  openSheet(`<h3>Fechas del resumen</h3>
    <div class="row2">${campo('lC', 'Cierre', le.cierre)}${campo('lV', 'Vencimiento', le.vencimiento)}</div>
    <div class="row2">${campo('lPC', 'Próximo cierre', le.proxCierre)}${campo('lPV', 'Próximo vencimiento', le.proxVencimiento)}</div>
    <p class="tiny muted">Las compras nuevas usan el próximo cierre para saber en qué resumen entran. Las ya cargadas no cambian.</p>
    <div class="actions"><button class="btn ghost" id="lNo">Cancelar</button><button class="btn primary" id="lOk">Guardar</button></div>`, (sh) => {
    $('#lNo', sh).addEventListener('click', () => closeSheet());
    $('#lOk', sh).addEventListener('click', () => {
      const v = (x) => $(x, sh).value;
      store.saveLeido({ ...le, cierre: v('#lC'), vencimiento: v('#lV'), proxCierre: v('#lPC'), proxVencimiento: v('#lPV') });
      closeSheet(); toast('Fechas guardadas');
    });
  });
}

function viewReclamos() {
  const abiertos = state.reclamos.filter((r) => r.estado !== 'Cerrado').sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  const cerrados = state.reclamos.filter((r) => r.estado === 'Cerrado').sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  const pend = { ARS: 0, USD: 0 };
  for (const r of abiertos) pend[r.moneda === 'USD' ? 'USD' : 'ARS'] += (Number(r.monto) || 0) - (Number(r.reintegrado) || 0);
  const item = (r) => `<button class="item" data-act="editRec" data-id="${esc(r.id)}"><span class="ic">${r.estado === 'Cerrado' ? '✅' : '⏳'}</span><span class="main"><span class="t1">${esc(r.producto)}</span><span class="t2">${esc([fecha(r.fecha), shortCard(r.tarjeta), r.motivo].filter(Boolean).join(' · '))}</span></span><span class="right"><b class="num">${money(r.estado === 'Cerrado' ? r.monto : r.monto - r.reintegrado, r.moneda)}</b><span class="tiny muted">${r.estado === 'Cerrado' ? (Number(r.reintegrado) ? `reintegrado ${money(r.reintegrado, r.moneda)}` : 'cerrado') : 'pendiente'}</span></span></button>`;
  return `<div class="page-title"><h1>Reclamos y reintegros</h1><span class="spacer"></span><button class="btn ghost" data-act="newRec">+ Nuevo</button></div>
    ${abiertos.length ? `<div class="alert info"><span class="ico">⏳</span><div><b>${abiertos.length} reclamo${abiertos.length === 1 ? '' : 's'} abierto${abiertos.length === 1 ? '' : 's'}</b><span class="small muted">Pendiente de reintegro: ${[pend.ARS ? money(pend.ARS) : '', pend.USD ? money(pend.USD, 'USD') : ''].filter(Boolean).join(' + ') || money(0)}</span></div></div>` : ''}
    <div class="section"><h2>Abiertos</h2></div>
    <div class="list">${abiertos.map(item).join('') || '<div class="empty">No hay reclamos abiertos.</div>'}</div>
    ${cerrados.length ? `<button type="button" class="group-h group-toggle" data-act="table" data-id="recs" aria-expanded="${!!ui.showTable.recs}" style="margin-top:14px"><span><i class="caret">${ui.showTable.recs ? '▾' : '▸'}</i>Cerrados</span><span>${cerrados.length}</span></button>
      ${ui.showTable.recs ? `<div class="list">${cerrados.map(item).join('')}</div>` : ''}` : ''}`;
}

function viewMas() {
  const cfg = store.getConfig();
  const cots = ['Oficial', 'Tarjeta', 'Blue', 'Bolsa', 'Contado con liquidación'].map((n) => state.cots.find((c) => c.nombre === n)).filter(Boolean);
  const fechaCot = state.cots.find((c) => c.nombre === 'Oficial')?.fecha;
  return `<div class="page-title"><h1>Más</h1></div>
    <div class="grid-2">
      <div class="panel panel-usd">
        <div class="section" style="margin-top:0"><h2>Dólar</h2><button class="link" data-act="refreshCot">Actualizar</button></div>
        <dl class="kv-list">${cots.map((c) => `<dt>${esc(c.nombre)}</dt><dd class="num">${money(Number(c.venta), 'ARS', true)}</dd>`).join('')}</dl>
        <p class="tiny muted">${fechaCot ? `Actualizado: ${esc(new Date(fechaCot).toLocaleString('es-AR'))}` : ''} · Fuente: dolarapi.com</p>
      </div>
      <div class="panel">
        <div class="section" style="margin-top:0"><h2>Cuenta y planilla</h2></div>
        <p class="small muted">${state.demo ? 'Modo de ejemplo activo.' : S.isSignedIn() ? (S.savedAccount() ? `Conectado con Google como <b>${esc(S.savedAccount())}</b>.` : 'Conectado con Google.') : 'Sin sesión de Google.'} ${store.pendingCount() ? `${store.pendingCount()} cambio(s) esperando para subir.` : ''}</p>
        ${cfg.sheetId ? `<p><a href="https://docs.google.com/spreadsheets/d/${esc(cfg.sheetId)}/edit" target="_blank" rel="noopener">Abrir la planilla en Google Sheets ↗</a></p>` : ''}
        <div class="field"><label>Client ID de Google</label><input class="input" id="cfgClient" value="${esc(cfg.clientId)}"></div>
        <div class="field"><label>Planilla (link o ID)</label><input class="input" id="cfgSheet" value="${esc(cfg.sheetId)}"></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn primary" data-act="saveConfig">Guardar y conectar</button>
          ${S.isSignedIn() ? '<button class="btn ghost" data-act="logout">Cerrar sesión</button>' : ''}
          ${state.demo ? '<button class="btn ghost" data-act="exitDemo">Salir del ejemplo</button>' : '<button class="btn ghost" data-act="demo">Ver ejemplo</button>'}
        </div>
      </div>
      ${viewBackup()}
      ${viewGestor()}
      ${viewAdicionales()}
      <div class="panel">
        <div class="section" style="margin-top:0"><h2>Categorías</h2></div>
        <p class="small muted" style="margin-top:0">Agregá categorías, cambiales el ícono o el nombre, o borralas.</p>
        <button class="btn ghost" data-act="editCats">Editar categorías</button>
      </div>
      <div class="panel">
        <div class="section" style="margin-top:0"><h2>Tema</h2></div>
        <div class="seg full">${[['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Oscuro']].map(([k, t]) => `<button type="button" data-act="setTheme" data-v="${k}" class="${themePref() === k ? 'on' : ''}">${t}</button>`).join('')}</div>
        <p class="small muted" style="margin-top:8px">Automático sigue el modo claro u oscuro de Windows o Android.</p>
        <div class="section"><h2>Mes que se abre</h2></div>
        <div class="corte-row"><span class="small">A partir del día</span>
          <input class="input" type="number" min="1" max="28" id="corteDia" value="${corteDia()}" inputmode="numeric">
          <span class="small">la app abre en el resumen del mes siguiente.</span></div>
        <p class="tiny muted">Ponelo después del último vencimiento del mes (hoy: ${M.ymLabel(mesInicial())}).</p>
        <div class="section"><h2>Avisos</h2></div>
        <p class="small muted">La app te avisa al abrirla si tenés saldo en dólares cerca del vencimiento. Cargá el día de vencimiento de cada tarjeta para que la fecha sea exacta.</p>
        <button class="btn ghost" data-act="notif">${'Notification' in window && Notification.permission === 'granted' ? 'Notificaciones activadas ✓' : 'Activar notificaciones'}</button>
        <div class="section"><h2>Atajos</h2></div>
        <p class="small muted">En Windows: <b>N</b> carga un gasto, <b>←</b> y <b>→</b> cambian de mes.</p>
        <p class="small muted">En Android: mantené apretado el ícono de la app y arrastrá <b>+ Gasto TC</b> a la pantalla de inicio para tener un botón que abre directo el formulario.</p>
      </div>
      ${viewAcerca(cfg)}
    </div>`;
}

// ---------- backup de la planilla (lo hace apps-script/backup.gs en la cuenta de Google) ----------
const BACKUP_DIAS = 3;
// Se compara con la última sincronización, no con hoy: sin conexión la app no puede saber si hubo backups nuevos.
function backupEstado() {
  const b = state.backup, t = b ? Date.parse(b.ultimo) : NaN;
  if (!b || (!t && !b.error)) return null;
  const dias = t ? Math.floor((Date.parse(state.lastSync || '') - t) / 86400000) || 0 : 0;
  return { ...b, t, dias, atrasado: !t || dias >= BACKUP_DIAS };
}
function backupAviso() {
  const b = backupEstado();
  if (!b?.atrasado) return '';
  return `<div class="alert warn"><span class="ico">💾</span><div><b>${b.t ? `Hace ${b.dias} días que no se hace el backup` : 'El backup de la planilla no se pudo hacer'}</b>
    <span class="small muted">${b.error ? `Error de Google: ${esc(b.error)}. ` : ''}Para arreglarlo, en la planilla: Extensiones › Apps Script › Backup, y ejecutá «activarBackup».</span></div></div>`;
}
function viewBackup() {
  const b = backupEstado();
  const url = /^https:\/\/drive\.google\.com\//.test(b?.carpeta || '') ? b.carpeta : '';
  return `<div class="panel" id="backup">
    <div class="section" style="margin-top:0"><h2>Backup de la planilla</h2></div>
    ${!b ? '<p class="small muted" style="margin-top:0">Todavía no está activado. Cuando lo actives en la planilla, acá vas a ver la fecha de la última copia.</p>'
    : `${backupAviso()}<dl class="kv-list"><dt>Último backup</dt><dd>${b.t ? esc(new Date(b.t).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })) : 'Ninguno'}</dd>
      ${Number(b.cantidad) ? `<dt>Copias guardadas</dt><dd>${Number(b.cantidad)}</dd>` : ''}</dl>
      <p class="small muted">Se hace solo todos los días, aunque no abras la app. Quedan los últimos 30 días y una copia por mes.</p>
      ${url ? `<p><a href="${esc(url)}" target="_blank" rel="noopener">Abrir la carpeta de backups ↗</a></p>` : ''}`}
  </div>`;
}

// ---------- acerca de y actualizaciones ----------
const fechaVer = (f) => f.split('-').reverse().join('/');
const instalada = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function viewAcerca(cfg) {
  const u = ui.upd;
  const estado = u.checking ? 'Buscando…'
    : u.remote && verMayor(u.remote.VERSION, V.VERSION) ? `Hay una versión nueva: <b>${esc(u.remote.VERSION)}</b>`
    : u.error ? 'No se pudo consultar. Revisá la conexión.'
    : u.remote ? 'Tenés la última versión ✓' : '';
  const hayNueva = u.remote && verMayor(u.remote.VERSION, V.VERSION);
  return `<div class="panel" id="acerca">
    <div class="section" style="margin-top:0"><h2>Acerca de</h2></div>
    <div class="about-head"><img src="icons/icon-192.png" alt="" width="44" height="44"><div><b>Gastos TC</b><span class="small muted">Versión ${esc(V.VERSION)} · ${esc(fechaVer(V.FECHA))}</span></div></div>
    <div class="about-upd">
      ${hayNueva ? '<button class="btn primary" data-act="updNow">Actualizar ahora</button>' : `<button class="btn ghost" data-act="updCheck" ${u.checking ? 'disabled' : ''}>Buscar actualizaciones</button>`}
      <span class="small muted" aria-live="polite">${estado}</span>
    </div>
    ${hayNueva && u.remote.NOVEDADES?.length ? `<p class="tiny muted" style="margin:8px 0 0">Qué trae: ${u.remote.NOVEDADES.map(esc).join(' · ')}</p>` : ''}
    <div class="section"><h2>Novedades de esta versión</h2></div>
    <ul class="about-list small">${V.NOVEDADES.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
    <div class="section"><h2>Diagnóstico</h2></div>
    <dl class="kv-list small">
      <dt>Planilla</dt><dd>${state.demo ? 'Modo ejemplo' : cfg.sheetId ? 'Conectada' : 'Sin configurar'}</dd>
      <dt>Última sincronización</dt><dd>${state.lastSync ? esc(new Date(state.lastSync).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })) : '—'}</dd>
      <dt>Cuenta de Google</dt><dd>${state.demo ? '—' : esc(S.savedAccount() || (S.isSignedIn() ? 'Conectada' : 'Sin sesión'))}</dd>
      <dt>Modo</dt><dd>${instalada() ? 'App instalada' : 'Navegador'}</dd>
    </dl>
  </div>`;
}
const verMayor = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0; }
  return false;
};
// Trae version.js recién publicado (sin caché) y lo compara con el que está corriendo.
async function buscarActualizacion(manual) {
  if (location.protocol === 'file:' || ui.upd.checking) return;
  ui.upd.checking = true; ui.upd.error = false; if (manual) render();
  try {
    const r = await fetch(`js/version.js?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const txt = await r.text();
    const remote = {
      VERSION: txt.match(/VERSION\s*=\s*'([^']+)'/)?.[1],
      NOVEDADES: [...(txt.match(/NOVEDADES\s*=\s*\[([\s\S]*?)\];/)?.[1] || '').matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1].replace(/\\'/g, "'")),
    };
    if (!remote.VERSION) throw new Error('sin versión');
    ui.upd.remote = remote; ui.upd.at = Date.now();
    if (verMayor(remote.VERSION, V.VERSION)) mostrarAvisoUpd(remote.VERSION);
  } catch { ui.upd.error = true; }
  ui.upd.checking = false;
  if (manual || location.hash === '#/mas') render();
}
function mostrarAvisoUpd(v) {
  const bar = $('#updbar'); if (!bar || bar.dataset.v === v) return;
  bar.dataset.v = v;
  bar.innerHTML = `<span>Versión nueva ${esc(v)}</span><button data-act="updNow">Actualizar</button><button class="x" data-act="updHide" aria-label="Cerrar">×</button>`;
  bar.classList.add('show');
}
async function actualizarAhora() {
  if ($('#layer')?.innerHTML && !confirm('Tenés un formulario abierto. ¿Actualizar igual? Lo que no guardaste se pierde.')) return;
  try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); } catch {}
  // Volver a la misma pantalla, sin parámetros de atajos (?nuevo=1).
  sessionStorage.setItem('gtc.afterUpd', location.hash === '#/mas' ? 'acerca' : '1');
  if (location.search) history.replaceState(history.state, '', location.pathname + location.hash);
  location.reload();
}

// ---------- Más › Adicionales ----------
function viewAdicionales() {
  const cards = M.activeCards(state);
  return `<div class="panel">
    <div class="section" style="margin-top:0"><h2>Adicionales</h2></div>
    <p class="small muted" style="margin-top:0">Marcá en qué tarjetas tiene extensión cada adicional. Al cargar un gasto en esas tarjetas vas a poder elegir Titular o el adicional, y sus gastos se ven con su color en la app y en Vista TC.</p>
    ${state.adics.map((a) => `<div class="adic-row" style="--adic:${esc(a.color)}">
      <div class="adic-head"><input type="color" class="adic-color" data-n="${esc(a.nombre)}" value="${esc(a.color || '#C2185B')}" aria-label="Color de ${esc(a.nombre)}"><b>${esc(a.nombre)}</b>
        <button class="link danger" data-act="adicDel" data-n="${esc(a.nombre)}">Quitar</button></div>
      <div class="chip-row wrap">${cards.map((c) => `<button type="button" class="chip ${M.cardAdicNames(c).includes(a.nombre) ? 'on' : ''}" data-act="adicCard" data-n="${esc(a.nombre)}" data-card="${esc(c.id)}">${redChip(c)}${esc(c.banco)} ${esc(c.last4)}</button>`).join('')}</div>
    </div>`).join('') || '<p class="small muted">Todavía no cargaste adicionales.</p>'}
    <div class="newcat-row" style="margin-top:12px"><input class="input" id="adicNew" placeholder="Nombre (ej.: Flor)" maxlength="30"><button class="btn primary" data-act="adicAdd">+ Agregar</button></div>
  </div>`;
}

// ---------- tema: auto (del sistema), claro u oscuro ----------
const themePref = () => { const t = localStorage.getItem('gtc.theme'); return t === 'light' || t === 'dark' ? t : 'auto'; };
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const pref = themePref();
  const t = pref === 'auto' ? (darkMQ.matches ? 'dark' : 'light') : pref;
  document.documentElement.dataset.theme = t;
  const meta = $('meta[name=theme-color]'); if (meta) meta.content = t === 'dark' ? '#0b0f17' : '#f3f5f9';
}
function setTheme(pref) { localStorage.setItem('gtc.theme', pref); applyTheme(); render(); }
darkMQ.addEventListener('change', () => { if (themePref() === 'auto') { applyTheme(); render(); } });
applyTheme();

// Desvanecido a la derecha solo mientras queda texto por ver: al llegar al final, el último carácter se ve nítido.
function marcarFade(el) { el.classList.toggle('fade', el.scrollLeft + el.clientWidth < el.scrollWidth - 2); }
document.addEventListener('scroll', (e) => { const el = e.target; if (el.classList && (el.classList.contains('t1') || el.classList.contains('t2'))) marcarFade(el); }, true);

// ---------- tooltips del gráfico ----------
function afterRender() {
  $$('.item .t1, .item .t2').forEach(marcarFade);
  // Las secciones plegadas de la comparación siguen abiertas al volver a dibujar.
  $$('.cmp-det').forEach((d) => { const k = $('summary', d).textContent.replace(/ \(\d+\)$/, ''); d.open = !!ui.cmpAbierto[k]; d.addEventListener('toggle', () => { ui.cmpAbierto[k] = d.open; }); });
  $$('.colchart').forEach((box) => {
    let tip = null;
    box.addEventListener('mousemove', (e) => {
      const t = e.target.closest('.hit');
      if (!t) { tip?.remove(); tip = null; return; }
      const [a, b, c] = t.dataset.tip.split('|');
      if (!tip) { tip = document.createElement('div'); tip.className = 'tooltip'; box.appendChild(tip); }
      tip.innerHTML = `<b>${a}</b>${b}<br><span class="muted">${c}</span>`;
      const r = box.getBoundingClientRect();
      tip.style.left = `${Math.min(Math.max(e.clientX - r.left, 80), r.width - 80)}px`;
      tip.style.top = `${e.clientY - r.top}px`;
    });
    box.addEventListener('mouseleave', () => { tip?.remove(); tip = null; });
  });
  const rq = $('#resQ');
  if (rq) rq.addEventListener('input', () => { ui.res.q = rq.value; rq.nextElementSibling.hidden = !rq.value; const l = $('#resList'); if (l) l.innerHTML = resList(); });
  const rc = $('#resCard');
  if (rc) rc.addEventListener('change', () => { ui.res.card = rc.value; const l = $('#resList'); if (l) l.innerHTML = resList(); });
  const q = $('#movQ');
  if (q) q.addEventListener('input', () => { ui.movFilter.q = q.value; const pos = q.selectionStart; render(); const n = $('#movQ'); n.focus(); n.setSelectionRange(pos, pos); });
}

// ---------- hojas modales ----------
function openSheet(html, onMount) {
  const layer = $('#layer');
  layer.innerHTML = `<div class="backdrop"></div><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  const bd = $('.backdrop', layer), sh = $('.sheet', layer);
  document.documentElement.classList.add('sheet-open');
  requestAnimationFrame(() => { bd.classList.add('show'); sh.classList.add('show'); });
  bd.addEventListener('click', closeSheet);
  onMount?.(sh);
  history.pushState({ sheet: true }, '');
}
function closeSheet(fromPop) {
  const layer = $('#layer');
  if (!layer.innerHTML) return;
  $('.backdrop', layer)?.classList.remove('show');
  $('.sheet', layer)?.classList.remove('show');
  document.documentElement.classList.remove('sheet-open');
  syncGate();
  setTimeout(() => { if (!$('.sheet.show', layer)) layer.innerHTML = ''; }, 220);
  if (fromPop !== true && history.state?.sheet) history.back();
}
window.addEventListener('popstate', () => { if ($('#layer').innerHTML) closeSheet(true); });

// ---------- aviso central: falta conectar Google ----------
// Tapa la app hasta tocar Conectar. "Solo mirar" lo cierra, pero vuelve ante cualquier intento de cargar o cambiar algo.
// Sin internet no aparece: ahí no se puede conectar y los cambios quedan en cola.
// pedido: lo que se quiso hacer. alConectar corre al conectar; igual corre si se insiste en cargar sin conectar.
const gate = { visto: false, pedido: null, confirmar: false, conectando: false, renovando: false, error: '', html: '' };
function faltaConectar() {
  const c = store.getConfig();
  return !state.demo && !c.demo && !!(c.clientId && c.sheetId) && navigator.onLine && (state.needsLogin || !S.isSignedIn());
}
function conGoogle(alConectar, igual = alConectar) {
  if (!faltaConectar()) { alConectar(); return; }
  Object.assign(gate, { pedido: { alConectar, igual }, confirmar: false, error: '' });
  syncGate();
}
function syncGate() {
  const box = $('#gate');
  const falta = faltaConectar();
  // Con un formulario abierto no se interrumpe: el aviso sale al cerrarlo.
  const ver = falta && !gate.renovando && !$('#layer .sheet.show') && (!gate.visto || !!gate.pedido);
  if (!falta) {
    const p = gate.pedido;
    Object.assign(gate, { visto: false, pedido: null, confirmar: false, error: '' });
    if (p) setTimeout(p.alConectar, 0);
  }
  for (const id of ['#app', '#fab', '#layer']) $(id).inert = ver;
  document.documentElement.classList.toggle('gate-open', ver);
  const html = ver ? gateHtml() : '';
  if (html === gate.html) return;
  const nuevo = !gate.html;
  gate.html = html; box.innerHTML = html;
  if (nuevo && html) $('[data-gate="conectar"]', box).focus();
}
function gateHtml() {
  const pend = store.pendingCount();
  const salida = !gate.pedido ? ['mirar', 'Ahora no, solo quiero mirar']
    : gate.confirmar ? ['igual', 'Sí, seguir sin subirlo a la planilla'] : ['confirmar', 'Seguir sin conectar'];
  return `<div class="gate-bg"></div><div class="gate-box" role="alertdialog" aria-modal="true" aria-labelledby="gateT" aria-describedby="gateD">
    <div class="gate-ico">🔐</div>
    <h2 id="gateT">Falta conectar con Google</h2>
    <p id="gateD">${gate.pedido ? 'Conectá antes de cargar o cambiar algo, así queda registrado en la planilla.' : 'Sin conectar, lo que cargues no se registra en la planilla ni se ve en tus otros dispositivos.'}</p>
    ${pend ? `<p class="gate-pend">⬆️ Hay ${pend} cambio${pend === 1 ? '' : 's'} sin subir en este dispositivo.</p>` : ''}
    ${gate.error ? `<p class="gate-err" role="alert">${esc(gate.error)}</p>` : ''}
    <button class="btn primary block" data-gate="conectar">${gate.conectando ? 'Conectando…' : 'Conectar'}</button>
    ${gate.confirmar ? '<p class="small muted gate-conf">¿Seguro? Va a quedar solo en este dispositivo hasta que conectes.</p>' : ''}
    <button class="gate-skip" data-gate="${salida[0]}">${salida[1]}</button>
    ${gate.pedido ? '<button class="gate-skip" data-gate="mirar">Cancelar</button>' : ''}
  </div>`;
}
$('#gate').addEventListener('click', async (e) => {
  const g = e.target.closest('[data-gate]')?.dataset.gate;
  if (g === 'conectar') { gate.error = ''; gate.confirmar = false; await connect(); }
  else if (g === 'mirar') { Object.assign(gate, { visto: true, pedido: null, confirmar: false, error: '' }); syncGate(); }
  else if (g === 'confirmar') { gate.confirmar = true; syncGate(); }
  else if (g === 'igual') {
    const p = gate.pedido;
    Object.assign(gate, { visto: true, pedido: null, confirmar: false, error: '' }); syncGate(); p?.igual();
  }
});
// Todo lo que carga o cambia datos pasa antes por el aviso (los botones de adentro de un formulario ya abierto, no).
const ESCRIBE = ['edit', 'editSub', 'newSub', 'addSubDeb', 'pesificar', 'editCard', 'newCard', 'newRec', 'editRec', 'concMov', 'concRes', 'adicAdd', 'adicDel', 'adicCard', 'refreshCot', 'editCats'];
const ESCRIBE_SEL = `#fab, .adic-color, [data-act^="cmp"], ${ESCRIBE.map((a) => `[data-act="${a}"]`).join(', ')}`;
let pasar = false;
document.addEventListener('click', (e) => {
  if (pasar) return;
  // El [data-act] más cercano manda: una fila que se edita puede tener adentro un botón que no escribe.
  const el = e.target.closest?.('#fab, .adic-color, [data-act]');
  if (!el || !el.matches(ESCRIBE_SEL) || !faltaConectar()) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const nuevo = el.id === 'fab';
  conGoogle(() => { if (nuevo) openMovForm(); else toast('Conectado. Ya podés seguir.'); }, () => {
    // La lista pudo redibujarse mientras tanto: se busca el mismo botón de nuevo.
    const igual = el.isConnected ? el : $$(`[data-act="${el.dataset.act}"]`).find((x) => ['id', 'card', 'n', 'key'].every((k) => x.dataset[k] === el.dataset[k]));
    pasar = true;
    try { igual?.click(); } finally { pasar = false; }
  });
}, true);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { gate.visto = false; syncGate(); } });
window.addEventListener('online', () => syncGate());
window.addEventListener('offline', () => syncGate());

let toastTimer;
function toast(msg, action, ms = 3500) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) $('button', t).onclick = () => { action.fn(); t.classList.remove('show'); };
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// Movimientos: sección Débitos automáticos colapsable (se recuerda en el dispositivo).
const debCerrado = () => localStorage.getItem('gtc.debCerrado') === '1';
// ---------- adicionales ----------
const adicColor = (n) => state.adics.find((a) => a.nombre === n)?.color || '#C2185B';
const adicAttr = (m) => M.isAdicional(m) ? ` adic" style="--adic:${esc(adicColor(m.adicional))}` : '';
const quitarPrefijo = (t) => { let v = String(t || ''); for (const a of state.adics) { const re = new RegExp(`^\\s*${a.nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*`, 'i'); v = v.replace(re, ''); } return v; };
async function syncAdicSheet() {
  if (state.demo || !S.isSignedIn()) return;
  try { await S.syncAdicFormats(store.getConfig().sheetId, state.adics); } catch (err) { toast(`No se pudieron actualizar los colores en la planilla: ${err.message}`); }
}

// ---------- carga rápida / edición ----------
// Íconos para elegir, por tema. Solo emojis que Windows y Android muestran igual de bien (sin banderas, que Windows no dibuja).
const CAT_ICONS = [
  ['General', '🏷️ 📌 ⭐ ❤️ 💡 📦 🧾 🎯 🔑 🔔 📅 ♻️'],
  ['Turismo y viajes', '🏖️ ✈️ 🧳 🗺️ 🧭 🏨 🏝️ 🏔️ ⛺ 🎿 🚢 ⛵ 🚆 🚌 🎢 🏛️ 🗽 📸 🌎 🌅 🛂 🎫'],
  ['Comida y bebida', '🍽️ 🍔 🍕 🥩 🍣 🥗 🥐 🍰 🍦 ☕ 🧉 🍺 🍷 🛒 🍎 🥦 🥖 🧀'],
  ['Compras y ropa', '🛍️ 👕 👗 👖 👟 👠 👜 🧢 👓 💍 ⌚ 💄 🎁'],
  ['Hogar y servicios', '🏠 🛋️ 🛏️ 🚿 🧹 🧺 🔌 🔥 💧 🌱 🔧 🔨 🎨 🏗️ 🔒'],
  ['Transporte', '🚗 ⛽ 🅿️ 🚙 🚕 🚲 🛵 🏍️ 🚇 🛣️'],
  ['Salud y cuidado', '🩺 💊 🏥 🦷 🩻 🧠 👁️ 💉 🧴 💇 💆 🧘'],
  ['Familia y mascotas', '👪 👶 🧸 👵 🐾 🐶 🐱 💐 💒'],
  ['Deportes y salidas', '🏋️ ⚽ 🎾 🏊 🏃 🎣 ⛳ 🎮 🎬 🎭 🎵 🎸 🎟️ 🎉 🎲'],
  ['Tecnología y estudio', '💻 📱 📡 🖥️ 🖨️ 🎧 📷 ☁️ 🤖 📚 🎓 ✏️ 📰'],
  ['Trabajo y dinero', '💼 🏢 🏦 💳 💰 💵 📈 🛡️ ⚖️ 📊 🤝 🙏'],
].map(([t, s]) => [t, s.split(' ')]);
const CAT_COLORS = ['#5C6BC0', '#26A69A', '#EF5350', '#AB47BC', '#FFA726', '#66BB6A', '#29B6F6', '#EC407A', '#8D6E63', '#78909C'];
// La app las busca por nombre: se les cambia el ícono, pero no se renombran ni se borran.
const CAT_FIJAS = {
  'Suscripciones digitales': 'La app usa este nombre para armar la pestaña Suscripciones. Solo se le puede cambiar el ícono.',
  Otros: 'Acá van los gastos sin categoría. Solo se le puede cambiar el ícono.',
};
// Chips de categorías con alta y edición. En el formulario se elige una; con soloEditar (Más) tocar una la edita.
// onElegir(nombre, tocada) y onCambio(anterior, nuevo) avisan al formulario.
function catEditor(host, { elegida = '', soloEditar = false, onElegir, onCambio } = {}) {
  let sel = elegida, editando = soloEditar, panel = null; // panel: { cat: categoría o null si es nueva, ico, borrar }
  host.innerHTML = '<div class="chip-row wrap"></div><div class="newcat" hidden></div>';
  const [chips, box] = host.children;
  const usos = (n) => state.movs.filter((m) => m.categoria === n).length;
  const drawChips = () => {
    const marcada = editando ? panel?.cat?.nombre : sel;
    chips.innerHTML = state.cats.map((c) => `<button type="button" class="chip ${c.nombre === marcada ? 'on' : ''}" data-v="${esc(c.nombre)}">${esc(c.icono)} ${esc(c.nombre)}${editando ? ' <span class="chip-pen" aria-hidden="true">✎</span>' : ''}</button>`).join('')
      + '<button type="button" class="chip chip-add" data-new="1">+ Nueva</button>'
      + (soloEditar ? '' : `<button type="button" class="chip chip-add" data-modo="1">${editando ? '✓ Listo' : '✎ Editar'}</button>`);
  };
  const cerrar = () => { panel = null; box.hidden = true; box.innerHTML = ''; drawChips(); };
  const abrir = (cat) => {
    const grupos = CAT_ICONS.some(([, l]) => l.includes(cat?.icono)) || !cat ? CAT_ICONS : [['Actual', [cat.icono || '•']], ...CAT_ICONS];
    panel = { cat, ico: cat ? cat.icono || '•' : grupos[0][1][0] };
    const fija = cat && CAT_FIJAS[cat.nombre];
    box.innerHTML = `<div class="newcat-row"><span class="newcat-prev" aria-hidden="true"></span><input class="input" data-c="nom" placeholder="Nombre de la categoría" aria-label="Nombre de la categoría" maxlength="40" value="${esc(cat?.nombre || '')}" ${fija ? 'readonly' : ''}></div>
      ${fija ? `<p class="tiny muted">${esc(fija)}</p>` : ''}
      <div class="newcat-ico">${grupos.map(([t, l]) => `<div class="newcat-g">${t}</div><div class="newcat-grid">${l.map((ic) => `<button type="button" data-ico="${esc(ic)}" aria-label="Ícono ${esc(ic)}">${esc(ic)}</button>`).join('')}</div>`).join('')}</div>
      <div class="newcat-del" hidden></div>
      <div class="newcat-row newcat-btns"><button type="button" class="btn primary" data-c="ok">${cat ? 'Guardar categoría' : 'Agregar'}</button><button type="button" class="btn ghost" data-c="no">Cancelar</button>${cat && !fija ? '<button type="button" class="btn danger" data-c="del">Borrar</button>' : ''}</div>`;
    box.hidden = false;
    marcarIco(); drawChips();
    // El ícono actual queda a la vista aunque esté más abajo en la lista.
    const lista = $('.newcat-ico', box), on = $('.newcat-ico .on', box);
    if (on) lista.scrollTop = on.offsetTop - lista.offsetTop - 60;
    if (!cat) $('[data-c="nom"]', box).focus({ preventScroll: true });
    box.scrollIntoView({ block: 'nearest' });
  };
  const marcarIco = (b) => {
    const on = b || $$('[data-ico]', box).find((x) => x.dataset.ico === panel.ico);
    $$('[data-ico]', box).forEach((x) => { x.classList.toggle('on', x === on); x.setAttribute('aria-pressed', x === on); });
    $('.newcat-prev', box).textContent = panel.ico;
  };
  const cambio = (antes, ahora) => {
    if (sel === antes) sel = ahora;
    if (ui.movFilter.categoria === antes) ui.movFilter.categoria = ahora;
    onCambio?.(antes, ahora);
  };
  const guardar = () => {
    const inp = $('[data-c="nom"]', box), { cat, ico } = panel;
    const t = inp.value.trim().replace(/\s+/g, ' ');
    if (!t) { inp.focus(); return; }
    const nom = cat && t === cat.nombre ? t : t.charAt(0).toLocaleUpperCase('es') + t.slice(1);
    const ya = state.cats.find((c) => c.nombre !== cat?.nombre && c.nombre.toLocaleLowerCase('es') === nom.toLocaleLowerCase('es'));
    if (cat) {
      if (ya) { toast(`Ya existe "${ya.nombre}". Para juntarlas, borrá esta y pasá sus gastos a la otra.`, null, 6000); inp.focus(); return; }
      const antes = cat.nombre, n = usos(antes);
      if (nom !== antes || ico !== cat.icono) store.updateCat(antes, { ...cat, nombre: nom, icono: ico });
      if (nom !== antes) cambio(antes, nom);
      cerrar();
      toast(nom !== antes ? `Ahora se llama "${nom}"${n ? ` (${n} gasto${n === 1 ? '' : 's'} actualizado${n === 1 ? '' : 's'})` : ''}` : 'Categoría guardada');
      return;
    }
    if (!ya) store.saveCat({ nombre: nom, icono: ico, color: CAT_COLORS[state.cats.length % CAT_COLORS.length] });
    if (!soloEditar) { sel = ya ? ya.nombre : nom; editando = false; onElegir?.(sel); }
    cerrar();
    toast(ya ? `Ya existía "${ya.nombre}"${soloEditar ? '' : ': quedó elegida'}` : `Categoría "${nom}" agregada`);
  };
  const pedirBorrar = () => {
    const nom = panel.cat.nombre, n = usos(nom), del = $('.newcat-del', box);
    const otras = state.cats.filter((c) => c.nombre !== nom);
    del.innerHTML = `<b>¿Borrar "${esc(nom)}"?</b>
      ${n ? `<label class="small">La usa${n === 1 ? '' : 'n'} ${n} gasto${n === 1 ? '' : 's'}, que no se borra${n === 1 ? '' : 'n'}. Pasar a:<select class="input" data-c="dest"><option value="">Sin categoría</option>${otras.map((c) => `<option value="${esc(c.nombre)}" ${c.nombre === 'Otros' ? 'selected' : ''}>${esc(c.icono)} ${esc(c.nombre)}</option>`).join('')}</select></label>` : '<span class="small muted">Ningún gasto la usa.</span>'}
      <div class="newcat-row"><button type="button" class="btn danger" data-c="delOk">Sí, borrar</button><button type="button" class="btn ghost" data-c="delNo">No</button></div>`;
    del.hidden = false; $('.newcat-btns', box).hidden = true;
    del.scrollIntoView({ block: 'nearest' });
  };
  const borrar = () => {
    const nom = panel.cat.nombre, dest = $('[data-c="dest"]', box)?.value || '';
    store.deleteCat(nom, dest);
    cambio(nom, dest);
    cerrar();
    toast(`Categoría "${nom}" borrada`);
  };
  chips.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.new) { abrir(null); return; }
    if (b.dataset.modo) { editando = !editando; cerrar(); return; }
    if (editando) { const c = state.cats.find((x) => x.nombre === b.dataset.v); if (c) abrir(c); else drawChips(); return; }
    // Tocar la elegida la deselecciona (queda sin categoría).
    sel = sel === b.dataset.v ? '' : b.dataset.v;
    drawChips(); onElegir?.(sel);
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.ico) { panel.ico = b.dataset.ico; marcarIco(b); return; }
    ({ ok: guardar, no: cerrar, del: pedirBorrar, delOk: borrar, delNo: () => { $('.newcat-del', box).hidden = true; $('.newcat-btns', box).hidden = false; } })[b.dataset.c]?.();
  });
  // Enter guarda la categoría, no el gasto.
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.c === 'nom') { e.preventDefault(); e.stopPropagation(); guardar(); } });
  drawChips();
}
function openCats() {
  openSheet(`<h3>Categorías</h3><p class="small muted" style="margin-top:0">Tocá una categoría para cambiarle el ícono o el nombre, o para borrarla.</p><div id="catsEd"></div>
    <div class="actions"><button class="btn primary" id="catsOk">Listo</button></div>`, (sh) => {
    catEditor($('#catsEd', sh), { soloEditar: true });
    $('#catsOk', sh).addEventListener('click', () => closeSheet());
    sh.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
  });
}
// Red de la tarjeta (VISA, MASTER…) en el chip, salvo que ya esté en el nombre del banco (Naranja X).
const redChip = (c) => (c.red ? netLogo(c.red, 'inchip') : '');
const TIPO_OPTS = [
  ['compra', 'Compra', { tipo: 'Compra', frecuencia: 'Única' }],
  ['mensual', 'Débito mensual', { tipo: 'Débito automático', frecuencia: 'Mensual' }],
  ['anual', 'Débito anual', { tipo: 'Débito automático', frecuencia: 'Anual' }],
  ['reintegro', 'Reintegro', { tipo: 'Reintegro', frecuencia: 'Única' }],
];
const tipoKey = (m) => m.frecuencia === 'Mensual' ? 'mensual' : m.frecuencia === 'Anual' ? 'anual' : (m.tipo === 'Reintegro' || m.tipo === 'Contracargo' || m.tipo === 'Saldo a favor') ? 'reintegro' : 'compra';

// base: datos iniciales de un gasto nuevo (por ejemplo, un consumo que falta y viene del resumen).
function openMovForm(existing, base) {
  const cards = M.activeCards(state);
  const lastCard = localStorage.getItem('gtc.lastCard');
  const isNew = !existing;
  const f = existing || base ? { ...(existing || base) } : {
    fecha: M.todayISO(), tarjeta: cards.find((c) => c.nombre === lastCard)?.nombre || cards[0]?.nombre || '',
    comercio: '', detalle: '', categoria: '', tipo: 'Compra', frecuencia: 'Única', moneda: 'ARS', monto: '', cuotas: 1,
    primerResumen: '', conciliado: false, estado: 'Activo', notas: '', adicional: '',
  };
  if (f.adicional === 'Titular') f.adicional = '';
  // La tilde es del resumen que se está mirando. Un gasto agregado desde la comparación nace tildado.
  const mesConc = ui.ym, tildado = existing ? store.estaConciliado(existing, mesConc) : !!base?.conciliado;
  let manualPrimer = !isNew || !!base;
  let sug = store.comercioSugerencias();
  let editSug = false;
  const montoStr = existing || base ? montoIn(Math.abs((existing || base).monto)) : '';
  const cuotaOpts = [1, 3, 6, 9, 12, 18, 24];

  openSheet(`
    <h3>${isNew ? 'Nuevo gasto' : 'Editar movimiento'}</h3>
    <div class="field">
      <div class="amount-box"><span class="cur" id="fCurSym">${f.moneda === 'USD' ? 'US$' : '$'}</span>
        <input id="fMonto" data-monto inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(montoStr)}" aria-label="Monto total">
        <div class="seg" id="fMoneda"><button type="button" data-v="ARS" class="${f.moneda === 'ARS' ? 'on' : ''}">ARS</button><button type="button" data-v="USD" class="${f.moneda === 'USD' ? 'on' : ''}">USD</button></div>
      </div>
      <div class="hint" id="fHint"></div>
    </div>
    <div class="field"><label>Comercio</label><input class="input upper" id="fComercio" autocomplete="off" autocapitalize="characters" value="${esc(f.comercio)}" placeholder="Ej.: MERCADOPAGO, CARREFOUR…"><div class="suggest" id="fSug"></div></div>
    <div class="field"><label>Detalle</label><div class="input-btn"><input class="input" id="fDetalle" value="${esc(f.detalle === '?' ? '' : f.detalle)}" placeholder="Qué compraste"><button type="button" class="case-btn" id="fCase" tabindex="-1" title="Cambiar mayúsculas / minúsculas" aria-label="Cambiar mayúsculas y minúsculas">Aa</button></div></div>
    <div class="field"><label>Tarjeta</label><div class="chip-row" id="fTarjeta">${cards.map((c) => `<button type="button" class="chip ${c.nombre === f.tarjeta ? 'on' : ''}" data-v="${esc(c.nombre)}">${redChip(c)}${esc(c.banco)} ${esc(c.last4)}</button>`).join('')}</div>
      <div class="seg adic-seg" id="fAdic" hidden></div></div>
    <div class="field"><label>Tipo</label><div class="seg full" id="fTipo">${TIPO_OPTS.map(([k, t]) => `<button type="button" data-v="${k}" class="${tipoKey(f) === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    <div class="field" id="fCuotasWrap"><label>Cuotas</label><div class="chip-row" id="fCuotas">${cuotaOpts.map((n) => `<button type="button" class="chip ${Number(f.cuotas) === n ? 'on' : ''}" data-v="${n}">${n === 1 ? '1 pago' : n}</button>`).join('')}
      <input class="input" id="fCuotasOtro" inputmode="numeric" placeholder="Otra" style="width:80px;padding:7px 10px" value="${cuotaOpts.includes(Number(f.cuotas)) ? '' : esc(f.cuotas)}"></div></div>
    <div class="row2">
      <div class="field"><label id="fFechaLbl">Fecha</label><input class="input" type="date" id="fFecha" value="${esc(f.fecha)}">
        ${!isNew && existing?.origen === 'Migración' ? '<span class="tiny muted inicio-prev" id="fInicioPrev" hidden>Inicio previo a Dic 2026</span>' : ''}</div>
      <div class="field"><label id="fPrimerLbl">Resumen de la 1ª cuota</label><input class="input" type="month" id="fPrimer" value="${esc(f.primerResumen)}">
        ${!isNew && existing?.origen === 'Migración' ? '<span class="tiny muted inicio-prev" id="fPrimerPrev" hidden>Previo a Dic 2026</span>' : ''}</div>
    </div>
    <details class="more" ${isNew ? '' : 'open'}><summary>Más datos</summary>
      <div class="field"><label>Categoría</label><div id="fCat"></div></div>
      <div class="row2">
        <div class="field"><label>Estado</label><select class="input" id="fEstado">${M.ESTADOS.map((e) => `<option ${e === f.estado ? 'selected' : ''}>${e}</option>`).join('')}</select></div>
        <div class="field"><label>Tipo contable</label><select class="input" id="fTipoExt">${M.TIPOS.map((e) => `<option ${e === f.tipo ? 'selected' : ''}>${e}</option>`).join('')}</select></div>
      </div>
      <label class="switch" id="fConcRow"><span>Conciliado en el resumen de ${M.ymLabel(mesConc)}</span><input type="checkbox" id="fConc" ${tildado ? 'checked' : ''}></label>
      <div class="field"><label>Notas</label><textarea class="input" id="fNotas" rows="2">${esc(f.notas)}</textarea></div>
    </details>
    <div class="actions">
      <button class="btn ghost" id="fCancel">Cancelar</button>
      ${isNew ? '<button class="btn ghost" id="fSaveOther">Guardar y otro</button>' : '<button class="btn danger" id="fDelete">Eliminar</button>'}
      <button class="btn primary" id="fSave">Guardar</button>
    </div>`, (sh) => {
    const monto = $('#fMonto', sh);
    if (isNew) setTimeout(() => monto.focus(), 250);

    const refresh = () => {
      const tk = $('#fTipo .on', sh)?.dataset.v || 'compra';
      $('#fCuotasWrap', sh).classList.toggle('hidden', tk === 'mensual' || tk === 'anual');
      $('#fPrimerLbl', sh).textContent = tk === 'compra' || tk === 'reintegro' ? 'Resumen de la 1ª cuota' : 'Primer débito (resumen)';
      // Débitos: la fecha es la de inicio (primer cobro). En los que vinieron del Excel no se sabe: leyenda.
      const deb = tk === 'mensual' || tk === 'anual', viejo = !!$('#fInicioPrev', sh);
      $('#fFechaLbl', sh).textContent = deb ? 'Fecha de inicio (primer cobro)' : 'Fecha';
      if (viejo) { $('#fInicioPrev', sh).hidden = !deb; $('#fPrimerPrev', sh).hidden = !deb; }
      const card = cardOf(f.tarjeta);
      if (!manualPrimer && f.fecha) $('#fPrimer', sh).value = M.primerResumenPara(f.fecha, card);
      const v = parseMonto(monto.value), n = Number(f.cuotas) || 1;
      const cur = f.moneda;
      const primer = $('#fPrimer', sh).value;
      let h = '';
      if (!isNaN(v) && v > 0) {
        if (tk === 'compra' && n > 1) h = `${n} cuotas de <b>${money(v / n, cur, true)}</b> · `;
        if (tk === 'mensual') h = 'Se repite todos los meses · ';
        if (tk === 'anual') h = 'Se repite una vez por año · ';
      }
      if (primer) h += `${tk === 'compra' && n > 1 ? 'Primera cuota' : 'Entra'} en el resumen de <b>${M.ymLabel(primer, true)}</b>`;
      $('#fHint', sh).innerHTML = h;
      const cobra = M.seCobraEn({ ...f, monto: v || 1, frecuencia: tk === 'mensual' ? 'Mensual' : tk === 'anual' ? 'Anual' : 'Única', cuotas: n, primerResumen: primer, estado: $('#fEstado', sh).value }, mesConc);
      $('#fConcRow', sh).classList.toggle('hidden', !cobra && !tildado);
    };

    $('#fMoneda', sh).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      f.moneda = b.dataset.v;
      $$('#fMoneda button', sh).forEach((x) => x.classList.toggle('on', x === b));
      $('#fCurSym', sh).textContent = f.moneda === 'USD' ? 'US$' : '$';
      refresh();
    });
    const pick = (sel, key, cast = (x) => x) => $(sel, sh).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      f[key] = cast(b.dataset.v);
      $$(`${sel} button`, sh).forEach((x) => x.classList.toggle('on', x === b));
      if (key === 'cuotas') $('#fCuotasOtro', sh).value = '';
      refresh();
    });
    pick('#fTarjeta', 'tarjeta');
    // Titular / adicionales de la tarjeta elegida. Al elegir un adicional, Detalle empieza con "NOMBRE: ".
    const renderAdic = () => {
      const card = state.cards.find((c) => c.nombre === f.tarjeta);
      const names = M.cardAdicNames(card);
      const seg = $('#fAdic', sh);
      if (f.adicional && !names.includes(f.adicional)) setAdic('');
      // Si el detalle ya empieza con "NOMBRE:", se elige ese adicional.
      f.adicional = M.adicDeDetalle($('#fDetalle', sh).value, names) || f.adicional;
      seg.hidden = !names.length;
      seg.innerHTML = ['', ...names].map((n) => `<button type="button" data-v="${esc(n)}" class="${n === (f.adicional || '') ? 'on' : ''}" ${n ? `style="--adic:${esc(adicColor(n))}"` : ''}>${n ? esc(n) : 'Titular'}</button>`).join('');
    };
    const setAdic = (n) => {
      f.adicional = n;
      const d = $('#fDetalle', sh);
      const base = quitarPrefijo(d.value);
      d.value = n ? `${n.toUpperCase()}: ${base}` : base;
    };
    $('#fTarjeta', sh).addEventListener('click', (e) => { if (e.target.closest('button')) renderAdic(); });
    $('#fAdic', sh).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; adicEscrito = false; setAdic(b.dataset.v); renderAdic(); });
    // Al escribir "FLOR:" en Detalle se elige Flor; si se borra lo recién escrito, vuelve a Titular.
    let adicEscrito = false;
    $('#fDetalle', sh).addEventListener('input', () => {
      const n = M.adicDeDetalle($('#fDetalle', sh).value, M.cardAdicNames(cardOf(f.tarjeta)));
      if (n ? n === f.adicional : !adicEscrito) return;
      f.adicional = n; adicEscrito = !!n;
      renderAdic();
    });
    renderAdic();
    pick('#fCuotas', 'cuotas', Number);
    catEditor($('#fCat', sh), {
      elegida: f.categoria,
      onElegir: (n) => { f.categoria = n; refresh(); },
      onCambio: (antes, ahora) => {
        if (f.categoria === antes) f.categoria = ahora;
        if (existing?.categoria === antes) existing.categoria = ahora;
        sug = store.comercioSugerencias();
      },
    });
    $('#fTipo', sh).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      $$('#fTipo button', sh).forEach((x) => x.classList.toggle('on', x === b));
      const opt = TIPO_OPTS.find((o) => o[0] === b.dataset.v)[2];
      Object.assign(f, opt);
      $('#fTipoExt', sh).value = f.tipo;
      if (f.frecuencia !== 'Única') f.cuotas = 1;
      refresh();
    });
    $('#fCuotasOtro', sh).addEventListener('input', (e) => {
      const n = parseInt(e.target.value, 10);
      if (n > 0) { f.cuotas = n; $$('#fCuotas button', sh).forEach((x) => x.classList.remove('on')); }
      refresh();
    });
    monto.addEventListener('input', refresh);
    $('#fFecha', sh).addEventListener('change', (e) => { f.fecha = e.target.value; refresh(); });
    $('#fPrimer', sh).addEventListener('change', () => { manualPrimer = true; refresh(); });

    const com = $('#fComercio', sh);
    // Comercio siempre en mayúsculas, sin mover el cursor.
    com.addEventListener('input', () => { const p0 = com.selectionStart, p1 = com.selectionEnd; const up = com.value.toUpperCase(); if (up !== com.value) { com.value = up; com.setSelectionRange(p0, p1); } });
    // Detalle: el botón alterna TODO MAYÚSCULAS → Cada Palabra → todo minúsculas.
    // Que el botón no le saque el foco al campo: si no, se cierra el teclado y la pantalla salta.
    $('#fCase', sh).addEventListener('mousedown', (e) => e.preventDefault());
    $('#fCase', sh).addEventListener('click', () => {
      const d = $('#fDetalle', sh); const v = d.value; if (!v) return;
      const up = v.toLocaleUpperCase('es'), low = v.toLocaleLowerCase('es');
      const title = low.replace(/(^|[\s\-\/(.,"'])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase('es'));
      d.value = v === up ? title : v === title && title !== low ? low : up;
      $('#fCase', sh).textContent = d.value === up ? 'AA' : d.value === low ? 'aa' : 'Aa';
    });
    const showSug = () => {
      const v = com.value.trim().toUpperCase();
      const box = $('#fSug', sh);
      if (editSug) {
        // Modo edición: tocar un chip lo oculta (los gastos no cambian); los ocultos se pueden recuperar.
        const list = (v ? sug.filter((s) => s.comercio.toUpperCase().includes(v)) : sug).slice(0, 30);
        const ya = sug.some((s) => s.comercio.toUpperCase() === v);
        const ocu = store.atajosOcultos().filter((o) => !v || o.includes(v));
        box.innerHTML = `<div class="sug-help">Tocá un atajo para eliminarlo. Para agregar uno, escribilo en Comercio y tocá «+ Agregar».</div>`
          + list.map((s) => `<button type="button" class="chip sug-del" data-del="${esc(s.comercio)}">${esc(s.comercio)} <span aria-hidden="true">×</span></button>`).join('')
          + (v && !ya ? `<button type="button" class="chip sug-add" data-add="${esc(v)}">+ Agregar «${esc(v)}»</button>` : '')
          + (ocu.length ? `<div class="sug-help">Eliminados (tocá para recuperar):</div>` + ocu.map((o) => `<button type="button" class="chip sug-off" data-res="${esc(o)}">↺ ${esc(o)}</button>`).join('') : '')
          + `<button type="button" class="link sug-edit" data-done="1">Listo</button>`;
        return;
      }
      // Todos los atajos en una fila que se desliza en horizontal (dedo, rueda del mouse o arrastre).
      const list = (v ? sug.filter((s) => s.comercio.toUpperCase().includes(v) && s.comercio.toUpperCase() !== v) : sug).slice(0, 80);
      box.innerHTML = `<div class="chip-row sug-row">${list.map((s) => `<button type="button" class="chip" data-v="${esc(s.comercio)}">${esc(s.comercio)}</button>`).join('')}</div>`
        + `<button type="button" class="link sug-edit" data-edit="1">✎ Editar atajos</button>`;
      box.querySelector('.sug-row').scrollLeft = 0;
    };
    const applySug = (name) => {
      const s = sug.find((x) => x.comercio.toUpperCase() === name.toUpperCase());
      // La categoría ya no se elige sola por el comercio: queda la que toque el usuario.
      void s;
    };
    com.addEventListener('input', showSug);
    com.addEventListener('change', () => applySug(com.value));
    $('#fSug', sh).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const d = b.dataset;
      if (d.edit) { editSug = true; showSug(); return; }
      if (d.done) { editSug = false; showSug(); return; }
      if (d.del) { store.saveAtajo(d.del, 'Oculto'); sug = store.comercioSugerencias(); showSug(); toast(`Atajo «${d.del}» eliminado (tus gastos no cambian)`); return; }
      if (d.add) { store.saveAtajo(d.add, 'Fijo'); sug = store.comercioSugerencias(); showSug(); toast(`Atajo «${d.add}» agregado`); return; }
      if (d.res) { store.deleteAtajo(d.res); sug = store.comercioSugerencias(); showSug(); return; }
      if (d.v == null) return;
      com.value = d.v; applySug(d.v); showSug();
    });
    showSug();
    refresh();

    const collect = () => {
      let v = parseMonto(monto.value);
      if (isNaN(v) || v === 0) { monto.focus(); toast('Ingresá el monto'); return null; }
      if (!f.tarjeta) { toast('Elegí una tarjeta'); return null; }
      const tkS = $('#fTipo .on', sh)?.dataset.v;
      if (isNew && (tkS === 'mensual' || tkS === 'anual') && !$('#fFecha', sh).value) { $('#fFecha', sh).focus(); toast('Poné la fecha de inicio del débito (el primer cobro)'); return null; }
      const tipo = $('#fTipoExt', sh).value;
      if ((tipo === 'Reintegro' || tipo === 'Contracargo' || tipo === 'Saldo a favor') && v > 0) v = -v;
      if (!(tipo === 'Reintegro' || tipo === 'Contracargo' || tipo === 'Saldo a favor')) v = Math.abs(v);
      return {
        ...f, monto: Math.round(v * 100) / 100, tipo,
        comercio: com.value.trim().toUpperCase(), detalle: $('#fDetalle', sh).value.trim(),
        fecha: $('#fFecha', sh).value, primerResumen: $('#fPrimer', sh).value || M.primerResumenPara(f.fecha || M.todayISO(), cardOf(f.tarjeta)),
        estado: $('#fEstado', sh).value, conciliado: !!existing?.conciliado, notas: $('#fNotas', sh).value.trim(),
        categoria: f.categoria || '', adicional: f.adicional || 'Titular', cuotas: f.frecuencia === 'Única' ? (Number(f.cuotas) || 1) : 1,
      };
    };
    const avisoCanc = () => {
      const v = subCanceladaPara({ id: existing?.id, comercio: com.value, detalle: $('#fDetalle', sh).value, fecha: $('#fFecha', sh).value });
      let box = $('#fCancWarn', sh);
      if (!v) { box?.remove(); return null; }
      if (!box) { box = document.createElement('div'); box.id = 'fCancWarn'; box.className = 'alert crit'; com.closest('.field').after(box); }
      box.innerHTML = `<span class="ico">⚠️</span><div><b>${esc(v.nombre)} figura cancelada desde el ${fechaVer(v.s.fechaCancelacion)}</b><span class="small muted">Si te la cobraron igual, reclamala. Al guardar te ofrezco crear el reclamo.</span></div>`;
      return v;
    };
    com.addEventListener('change', avisoCanc); com.addEventListener('blur', avisoCanc);
    $('#fDetalle', sh).addEventListener('change', avisoCanc); $('#fFecha', sh).addEventListener('change', avisoCanc);
    if (!isNew) avisoCanc();
    const save = (again) => {
      const m = collect(); if (!m) return;
      const canc = subCanceladaPara(m);
      const saved = store.saveMov(m);
      const conc = $('#fConc', sh).checked;
      if (conc !== (existing ? tildado : false) && (!conc || M.seCobraEn(saved, mesConc))) store.conciliar([saved], mesConc, conc);
      if (canc && !again) {
        closeSheet();
        toast(`Ojo: ${canc.nombre} está cancelada y figura este cobro`, { label: 'Reclamar', fn: () => openRecForm({ fecha: saved.fecha || M.todayISO(), tarjeta: saved.tarjeta, producto: saved.comercio, motivo: `Cobro de suscripción cancelada el ${fechaVer(canc.s.fechaCancelacion)}`, moneda: saved.moneda, monto: saved.monto, reintegrado: 0, estado: 'Abierto', notas: '', movimientoId: saved.id }) }, 9000);
        return;
      }
      if (again) {
        closeSheet();
        setTimeout(() => conGoogle(() => openMovForm()), 260);
        toast('Guardado');
      } else {
        closeSheet();
        if (!state.demo && (state.needsLogin || !navigator.onLine)) toast('Guardado en este dispositivo. Falta subirlo a la planilla', state.needsLogin ? { label: 'Conectar', fn: () => connect() } : null);
        else toast(isNew ? 'Gasto guardado' : 'Cambios guardados');
      }
    };
    $('#fSave', sh).addEventListener('click', () => save(false));
    $('#fSaveOther', sh)?.addEventListener('click', () => save(true));
    $('#fCancel', sh).addEventListener('click', () => closeSheet());
    $('#fDelete', sh)?.addEventListener('click', () => {
      const backup = { ...existing };
      store.deleteMov(existing.id);
      closeSheet();
      toast('Movimiento eliminado', { label: 'Deshacer', fn: () => store.saveMov(backup) });
    });
    // Enter: en la PC guarda (salvo justo después de pegar). En el celular nunca guarda:
    // el teclado de Android puede mandar Enter al pegar un texto, y eso guardaba y cerraba el formulario.
    let lastPaste = 0;
    sh.addEventListener('paste', () => { lastPaste = Date.now(); }, true);
    sh.addEventListener('beforeinput', (e) => { if (e.inputType === 'insertFromPaste') lastPaste = Date.now(); }, true);
    const tactil = matchMedia('(pointer: coarse)').matches;
    sh.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.isComposing) {
        e.preventDefault();
        if (tactil || Date.now() - lastPaste < 1000) { e.target.blur(); return; }
        save(false);
      }
      if (e.key === 'Escape') closeSheet();
    });
  });
}

function openPesificar(cardName) {
  const r = M.resumenTarjeta(state, cardName, ui.ym);
  const oficial = M.cotizacion(state.cots, 'Oficial');
  const tarjeta = M.cotizacion(state.cots, 'Tarjeta');
  const usd = r.usd;
  openSheet(`<h3>Saldo en dólares pesificado</h3>
    <p class="muted small">${esc(cardName)} · resumen ${M.ymLabel(ui.ym, true)} · <b>${money(usd, 'USD')}</b></p>
    <div class="row2">
      <div class="field"><label>Cotización aplicada</label><input class="input" id="pCot" data-monto inputmode="decimal" value="${montoIn(r.res?.cotizacion || tarjeta)}"></div>
      <div class="field"><label>O monto real cobrado (ARS)</label><input class="input" id="pReal" data-monto inputmode="decimal" value="${r.res?.montoReal ? montoIn(r.res.montoReal) : ''}" placeholder="Opcional"></div>
    </div>
    <div class="panel" style="padding:14px"><dl class="kv-list">
      <dt>Te hubiera costado (oficial)</dt><dd class="num" id="pOf">${money(usd * oficial, 'ARS', true)}</dd>
      <dt>Te cuesta pesificado</dt><dd class="num" id="pPes"></dd>
      <dt>Sobrecosto</dt><dd class="num" id="pSob" style="color:var(--critical)"></dd></dl></div>
    <div class="actions">${r.res?.pesificado ? '<button class="btn ghost" id="pUndo">Quitar pesificación</button>' : ''}<button class="btn primary" id="pSave">Guardar</button></div>`, (sh) => {
    const calc = () => {
      const cot = parseMonto($('#pCot', sh).value) || 0, real = parseMonto($('#pReal', sh).value);
      const pes = !isNaN(real) && real > 0 ? real : usd * cot;
      $('#pPes', sh).textContent = money(pes, 'ARS', true);
      $('#pSob', sh).textContent = money(pes - usd * oficial, 'ARS', true);
    };
    sh.addEventListener('input', calc); calc();
    $('#pSave', sh).addEventListener('click', () => {
      const real = parseMonto($('#pReal', sh).value);
      store.saveResumen(cardName, ui.ym, { pesificado: true, cotizacion: parseMonto($('#pCot', sh).value) || tarjeta, montoReal: !isNaN(real) && real > 0 ? real : '' });
      closeSheet(); toast('Pesificación registrada');
    });
    $('#pUndo', sh)?.addEventListener('click', () => { store.saveResumen(cardName, ui.ym, { pesificado: false, montoReal: '', cotizacion: '' }); closeSheet(); });
  });
}

function openCardForm(card) {
  const c = card ? { ...card } : { nombre: '', red: 'Visa', banco: '', last4: '', adicionales: '', diaCierre: '', diaVencimiento: '', color: '#1565C0', notas: '', activa: true, orden: state.cards.length + 1 };
  openSheet(`<h3>${card ? 'Editar tarjeta' : 'Nueva tarjeta'}</h3>
    <div class="row2"><div class="field"><label>Banco</label><input class="input" id="cBanco" value="${esc(c.banco)}"></div>
      <div class="field"><label>Red</label><select class="input" id="cRed">${['Visa', 'Master', 'Amex', 'Naranja', 'Cabal'].map((r) => `<option ${r === c.red ? 'selected' : ''}>${r}</option>`).join('')}</select></div></div>
    <div class="row2"><div class="field"><label>Últimos 4</label><input class="input" id="cLast4" inputmode="numeric" maxlength="4" value="${esc(c.last4)}"></div>
      <div class="field"><label>Color</label><input class="input" type="color" id="cColor" value="${esc(c.color || '#1565c0')}" style="height:46px;padding:4px"></div></div>
    <div class="row2"><div class="field"><label>Día de cierre</label><input class="input" id="cCierre" inputmode="numeric" placeholder="${M.DEFAULT_CIERRE}" value="${esc(c.diaCierre)}"></div>
      <div class="field"><label>Día de vencimiento</label><input class="input" id="cVto" inputmode="numeric" placeholder="${M.DEFAULT_VTO}" value="${esc(c.diaVencimiento)}"></div></div>
    <div class="field"><label>Adicionales</label><input class="input" id="cAdic" value="${esc(c.adicionales)}" placeholder="Ej.: Flor 9569"></div>
    <div class="field"><label>Notas</label><textarea class="input" id="cNotas" rows="2">${esc(c.notas)}</textarea></div>
    <label class="switch"><span>Activa</span><input type="checkbox" id="cActiva" ${c.activa ? 'checked' : ''}></label>
    ${card ? '<p class="tiny muted">El nombre de la tarjeta no se cambia desde la app porque los movimientos lo usan para vincularse. Si querés renombrarla, hacelo en la planilla con Buscar y reemplazar.</p>' : ''}
    <div class="actions"><button class="btn primary" id="cSave">Guardar</button></div>`, (sh) => {
    $('#cSave', sh).addEventListener('click', () => {
      const v = (id) => $(id, sh).value.trim();
      Object.assign(c, { banco: v('#cBanco'), red: v('#cRed'), last4: v('#cLast4'), color: v('#cColor'), diaCierre: Number(v('#cCierre')) || '',
        diaVencimiento: Number(v('#cVto')) || '', adicionales: v('#cAdic'), notas: v('#cNotas'), activa: $('#cActiva', sh).checked });
      if (!card) c.nombre = `${c.red === 'Naranja' ? '' : c.red + ' '}${c.banco} ${c.last4}`.trim();
      if (!c.banco || !c.last4) { toast('Completá banco y últimos 4'); return; }
      store.saveCard(c); closeSheet(); toast('Tarjeta guardada');
    });
  });
}

function openRecForm(rec) {
  const r = rec ? { ...rec } : { fecha: M.todayISO(), tarjeta: M.activeCards(state)[0]?.nombre || '', producto: '', motivo: '', moneda: 'ARS', monto: '', reintegrado: 0, estado: 'Abierto', notas: '', movimientoId: '' };
  openSheet(`<h3>${rec ? 'Reclamo' : 'Nuevo reclamo'}</h3>
    <div class="field"><label>Comercio o producto</label><input class="input" id="rProd" value="${esc(r.producto)}"></div>
    <div class="row2"><div class="field"><label>Tarjeta</label><select class="input" id="rTar">${[...new Set([r.tarjeta, ...state.cards.map((c) => c.nombre)])].filter(Boolean).map((n) => `<option ${n === r.tarjeta ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      <div class="field"><label>Fecha</label><input class="input" type="date" id="rFecha" value="${esc(r.fecha)}"></div></div>
    <div class="field"><label>Motivo</label><input class="input" id="rMot" value="${esc(r.motivo)}" placeholder="Fraude, compra cancelada, cobro duplicado…"></div>
    <div class="row2"><div class="field"><label>Monto reclamado</label><input class="input" id="rMonto" data-monto inputmode="decimal" value="${esc(montoIn(r.monto))}"></div>
      <div class="field"><label>Reintegrado</label><input class="input" id="rReint" data-monto inputmode="decimal" value="${esc(montoIn(r.reintegrado))}"></div></div>
    <div class="row2"><div class="field"><label>Moneda</label><select class="input" id="rMon"><option ${r.moneda === 'ARS' ? 'selected' : ''}>ARS</option><option ${r.moneda === 'USD' ? 'selected' : ''}>USD</option></select></div>
      <div class="field"><label>Estado</label><select class="input" id="rEst"><option ${r.estado !== 'Cerrado' ? 'selected' : ''}>Abierto</option><option ${r.estado === 'Cerrado' ? 'selected' : ''}>Cerrado</option></select></div></div>
    <div class="field"><label>Notas</label><textarea class="input" id="rNotas" rows="3">${esc(r.notas)}</textarea></div>
    <div class="actions"><button class="btn primary" id="rSave">Guardar</button></div>`, (sh) => {
    $('#rSave', sh).addEventListener('click', () => {
      const v = (id) => $(id, sh).value.trim();
      Object.assign(r, { producto: v('#rProd'), tarjeta: v('#rTar'), fecha: v('#rFecha'), motivo: v('#rMot'), monto: parseMonto(v('#rMonto')) || 0,
        reintegrado: parseMonto(v('#rReint')) || 0, moneda: v('#rMon'), estado: v('#rEst'), notas: v('#rNotas') });
      store.saveReclamo(r); closeSheet(); toast('Reclamo guardado');
    });
  });
}

// ---------- Suscripciones ----------
const SUB_ESTADOS = ['Activa', 'En prueba', 'A cancelar', 'Cancelada'];
const SUB_VIAS = ['Directa', 'Google Play', 'Mercado Libre', 'App Store', 'Microsoft Store', 'Amazon'];
const SUB_PAGOS = ['Mercado Pago (dinero en cuenta)', 'Débito en cuenta', 'Transferencia', 'Efectivo'];
const SUB_ACCESOS = ['Con Google', 'Usuario y contraseña', 'Con Microsoft', 'Con Apple', 'Código por mail'];
const VIA_CANCELAR = { 'Google Play': 'https://play.google.com/store/account/subscriptions', 'App Store': 'https://apps.apple.com/account/subscriptions', 'Microsoft Store': 'https://account.microsoft.com/services', 'Amazon': 'https://www.amazon.com/yourmembershipsandsubscriptions' };
// Entran solas: los débitos automáticos de la categoría "Suscripciones digitales" (menos las líneas de impuestos).
const subCandidato = (m) => (m.frecuencia === 'Mensual' || m.frecuencia === 'Anual') && m.estado !== 'Baja'
  && m.categoria === 'Suscripciones digitales' && !/^\s*(IMPUESTO|IVA)\b/i.test(m.detalle || '');
const subActiva = (v) => v.s.estado !== 'Cancelada';

function subView(s, m) {
  const frecuencia = m ? m.frecuencia : (s.frecuencia || 'Mensual');
  const moneda = m ? m.moneda : (s.moneda || 'ARS');
  const monto = m ? Number(m.monto) || 0 : Number(s.monto) || 0;
  const prox = s.estado === 'Cancelada' ? null
    : M.proximoDebito(m ? { ...m, estado: 'Activo' } : { frecuencia, fecha: s.fecha, detalle: s.notas, estado: 'Activo' });
  return { s, m, key: s.id || `mov:${m.id}`, nombre: s.nombre || m?.comercio || '(sin nombre)', frecuencia, moneda, monto,
    pago: m ? m.tarjeta : (s.formaPago || ''), prox, mensual: frecuencia === 'Anual' ? monto / 12 : monto };
}
function subsAll() {
  const movById = new Map(state.movs.map((m) => [m.id, m]));
  const ligadas = new Set(state.subs.map((x) => x.movimientoId).filter(Boolean));
  const out = state.subs.filter((x) => x.estado !== 'Excluida').map((x) => subView(x, movById.get(x.movimientoId)));
  for (const m of state.movs) if (subCandidato(m) && !ligadas.has(m.id)) out.push(subView({ id: '', movimientoId: m.id, estado: 'Activa' }, m));
  const orden = (v) => v.prox?.fecha || (v.prox?.ym ? `${v.prox.ym}-28` : '9999');
  return out.sort((a, b) => orden(a).localeCompare(orden(b)) || a.nombre.localeCompare(b.nombre));
}
function subAvisos() {
  return subsAll().filter((v) => subActiva(v) && v.prox?.fecha && ((v.frecuencia === 'Anual' && v.prox.dias <= 7) || (v.s.estado === 'En prueba' && v.prox.dias <= 3)));
}
const subAvisoHtml = (v) => `<div class="alert warn"><span class="ico">🔔</span><div><b>${v.s.estado === 'En prueba' ? 'Termina la prueba de' : 'Se renueva'} ${esc(v.nombre)} ${v.prox.dias === 0 ? 'hoy' : v.prox.dias === 1 ? 'mañana' : `en ${v.prox.dias} días`}</b>
  <span class="small muted">${fechaVer(v.prox.fecha)} · ${money(v.monto, v.moneda, true)}${v.frecuencia === 'Anual' ? ' por año' : ''}. Si no la querés, cancelala antes.</span></div><button class="btn ghost act" data-act="editSub" data-key="${esc(v.key)}">Ver</button></div>`;

const subHue = (t) => { let h = 0; for (const c of String(t)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const webDomain = (w) => { const t = String(w || '').trim(); if (!t) return ''; try { return new URL(/^https?:/i.test(t) ? t : `https://${t}`).hostname; } catch { return ''; } };
function subIcon(v, big) {
  const cls = `subic${big ? ' big' : ''}`;
  if (String(v.s.icono || '').startsWith('data:')) return `<span class="${cls}"><img src="${esc(v.s.icono)}" alt=""></span>`;
  const d = webDomain(v.s.web);
  const ini = esc((v.nombre.replace(/^(GOOGLE PLAY|MERCADOPAGO)\s*[-–]?\s*/i, '').match(/[A-Za-zÁÉÍÓÚÑ0-9]/g) || ['?']).slice(0, 2).join('').toUpperCase());
  const letras = `<span class="ini" style="background:hsl(${subHue(v.nombre)} 55% 45%)">${ini}</span>`;
  if (d) return `<span class="${cls}">${letras}<img src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(d)}&sz=128" alt="" onerror="this.remove()"></span>`;
  return `<span class="${cls}">${letras}</span>`;
}
function subItem(v) {
  const est = v.s.estado && v.s.estado !== 'Activa' ? ` <span class="badge ${v.s.estado === 'Cancelada' ? '' : v.s.estado === 'A cancelar' ? 'crit' : 'warn'}">${esc(v.s.estado)}</span>` : '';
  const prox = v.s.estado === 'Cancelada'
    ? `Cancelada${v.s.fechaCancelacion ? ` el ${fechaVer(v.s.fechaCancelacion)}` : ''}${v.s.vigenteHasta ? ` · vigente hasta ${fechaVer(v.s.vigenteHasta)}` : ''}`
    : v.prox?.fecha ? `próximo ${fechaVer(v.prox.fecha)}${v.prox.dias <= 7 ? ` (${v.prox.dias === 0 ? 'hoy' : v.prox.dias === 1 ? 'mañana' : `en ${v.prox.dias} días`})` : ''}`
    : v.prox?.ym ? `próximo en resumen de ${M.ymLabel(v.prox.ym)}` : 'sin fecha de cobro';
  const partes = [v.frecuencia === 'Anual' ? 'Anual' : 'Mensual', prox, v.m ? shortCard(v.pago) : v.pago, v.s.via && v.s.via !== 'Directa' ? `vía ${v.s.via}` : ''].filter(Boolean);
  const antes = Number(v.s.precioAnterior) ? `<span class="tiny muted">antes ${money(Number(v.s.precioAnterior), v.moneda, true)}</span>` : `<span class="tiny muted">${v.frecuencia === 'Anual' ? 'por año' : 'por mes'}</span>`;
  return `<button class="item${v.m ? adicAttr(v.m) : ''}" data-act="editSub" data-key="${esc(v.key)}">
    ${subIcon(v)}
    <span class="main"><span class="t1">${esc(v.nombre)}${est}</span><span class="t2">${esc(partes.join(' · '))}</span></span>
    <span class="right"><b class="num">${money(v.monto, v.moneda, true)}</b>${antes}</span></button>`;
}
function viewSuscripciones() {
  const all = subsAll();
  const act = all.filter(subActiva);
  const canc = all.filter((v) => !subActiva(v));
  const oficial = M.cotizacion(state.cots, 'Oficial');
  const tot = { ARS: 0, USD: 0 };
  for (const v of act) tot[v.moneda === 'USD' ? 'USD' : 'ARS'] += v.mensual;
  const pesos = tot.ARS + tot.USD * oficial;
  return `<div class="page-title"><h1>Suscripciones</h1><span class="spacer"></span><button class="btn ghost" data-act="newSub">+ Nueva</button></div>
    ${subAvisos().map(subAvisoHtml).join('')}
    ${cobrosCancelados().map((x) => `<div class="alert crit"><span class="ico">⚠️</span><div><b>Te cobraron ${esc(x.v.nombre)}, que está cancelada</b><span class="small muted">${esc(x.m.comercio)} · ${fechaVer(x.m.fecha)} · ${money(x.m.monto, x.m.moneda, true)} en ${esc(shortCard(x.m.tarjeta))}.</span></div><button class="btn ghost act" data-act="edit" data-id="${esc(x.m.id)}">Ver</button></div>`).join('')}
    <section class="hero subs-hero"><div class="glow"></div>
      <div class="eyebrow">POR MES · ${act.length} ACTIVA${act.length === 1 ? '' : 'S'} (LAS ANUALES REPARTIDAS EN 12)</div>
      <div class="big num">${money(pesos)}</div>
      <div class="row">
        <div class="kv"><span>En pesos</span><b class="num">${money(tot.ARS)}</b></div>
        <div class="kv"><span>En dólares</span><b class="num">${money(tot.USD, 'USD')}</b></div>
        <div class="kv"><span>Por año (aprox.)</span><b class="num">${money(pesos * 12)}</b></div>
      </div>
    </section>
    <div class="section"><h2>Próximos cobros</h2></div>
    <div class="list">${act.map(subItem).join('') || '<div class="empty">No hay suscripciones activas.</div>'}</div>
    <p class="tiny muted" style="margin:10px 2px">Aparecen solas las de la categoría «Suscripciones digitales». <a href="#/suscripciones" data-act="addSubDeb">Agregar otro débito automático</a></p>
    ${canc.length ? `<button type="button" class="group-h group-toggle" data-act="table" data-id="subsCanc" aria-expanded="${!!ui.showTable.subsCanc}" style="margin-top:14px"><span><i class="caret">${ui.showTable.subsCanc ? '▾' : '▸'}</i>Canceladas</span><span>${canc.length}</span></button>
      ${ui.showTable.subsCanc ? `<div class="list">${canc.map(subItem).join('')}</div>` : ''}` : ''}`;
}
// ¿Este gasto parece un cobro de una suscripción cancelada? (por nombre o comercio, con fecha posterior a la cancelación)
const normTxt = (t) => String(t || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
function subCanceladaPara(mov) {
  const com = normTxt(`${mov.comercio} ${mov.detalle}`);
  if (com.length < 3) return null;
  const f = mov.fecha || M.todayISO();
  for (const v of subsAll()) {
    if (v.s.estado !== 'Cancelada' || !v.s.fechaCancelacion || (v.m && v.m.id === mov.id)) continue;
    if (f <= v.s.fechaCancelacion) continue;
    const nombres = [v.nombre, v.m?.comercio].map(normTxt).filter((n) => n.length >= 4);
    if (nombres.some((n) => com.includes(n))) return v;
  }
  return null;
}
function cobrosCancelados() {
  const out = [];
  for (const m of state.movs) { if (m.frecuencia !== 'Única' || !m.fecha) continue; const v = subCanceladaPara(m); if (v) out.push({ v, m }); }
  return out;
}
function findSub(key) { return subsAll().find((v) => v.key === key); }

// Gestor de contraseñas (la app no guarda contraseñas: solo abre el gestor y copia el usuario).
const PWM = {
  ewallet: { nombre: 'eWallet', android: 'com.iliumsoft.android.ewallet.rw' },
  bitwarden: { nombre: 'Bitwarden', android: 'com.x8bit.bitwarden', web: 'https://vault.bitwarden.com' },
  protonpass: { nombre: 'Proton Pass', android: 'proton.android.pass', web: 'https://pass.proton.me' },
  '1password': { nombre: '1Password', android: 'com.onepassword.android', web: 'https://my.1password.com' },
  otro: { nombre: 'Otro' },
};
const getPwm = () => JSON.parse(localStorage.getItem('gtc.pwm') || '{"tipo":"ewallet","url":""}');
function viewGestor() {
  const p = getPwm();
  return `<div class="panel">
    <div class="section" style="margin-top:0"><h2>Gestor de contraseñas</h2></div>
    <p class="small muted">Las contraseñas no se guardan en la app. Desde cada suscripción, un botón copia el usuario y abre tu gestor.</p>
    <div class="field"><label>Gestor</label><select class="input" id="pwmTipo">${Object.entries(PWM).map(([k, v]) => `<option value="${k}" ${p.tipo === k ? 'selected' : ''}>${v.nombre}</option>`).join('')}<option value="" ${!p.tipo ? 'selected' : ''}>Ninguno</option></select></div>
    <div class="field" ${p.tipo === 'otro' ? '' : 'hidden'} id="pwmUrlF"><label>Link para abrirlo</label><input class="input" id="pwmUrl" value="${esc(p.url || '')}" placeholder="https://…"></div>
    <p class="tiny muted">${p.tipo === 'ewallet' ? 'En Android se abre eWallet en Google Play, donde tocás «Abrir» (Android no deja abrirla directo desde una página). En Windows se copia el usuario para que lo busques.' : 'Se guarda en este dispositivo.'}</p>
  </div>`;
}
// El botón del gestor es un link de verdad (no una navegación por código): en Android es lo más confiable.
// En Android: intent a Google Play (página del gestor, con su botón "Abrir"); si falla, la página web de Play.
// En la PC: la web del gestor, o nada si no tiene (eWallet): entonces solo copia el usuario.
function pwmLink() {
  const p = getPwm();
  const g = PWM[p.tipo];
  if (!g) return '';
  if (p.tipo === 'otro') return p.url || '';
  if (/Android/i.test(navigator.userAgent) && g.android) {
    const play = `https://play.google.com/store/apps/details?id=${g.android}`;
    return `intent://details?id=${g.android}#Intent;scheme=market;package=com.android.vending;S.browser_fallback_url=${encodeURIComponent(play)};end`;
  }
  return g.web || '';
}
function abrirGestor(v, e) {
  const p = getPwm();
  const g = PWM[p.tipo];
  const cuenta = v.s.cuenta || '';
  if (cuenta) navigator.clipboard?.writeText(cuenta).catch(() => {});
  const pre = cuenta ? `Copié «${cuenta}». ` : 'La suscripción no tiene cuenta cargada. ';
  const link = pwmLink();
  if (!g) { e?.preventDefault(); toast(`${pre}Elegí tu gestor de contraseñas en Más.`, null, 6000); return; }
  if (!link) { e?.preventDefault(); toast(`${pre}Abrí ${g.nombre} y buscá «${v.nombre}».`, null, 6000); return; }
  toast(link.startsWith('intent:') ? `${pre}Abriendo Google Play: tocá «Abrir» para entrar a ${g.nombre}.` : `${pre}Buscá «${v.nombre}» en ${g.nombre}.`, null, 6000);
}

function openSubForm(v) {
  const isNew = !v;
  const s = v ? { ...v.s } : { id: '', estado: 'Activa', frecuencia: 'Mensual', moneda: 'USD', via: 'Directa', formaPago: M.activeCards(state)[0]?.nombre || '' };
  const m = v?.m;
  const nombre = v ? v.nombre : '';
  let icono = s.icono || '';
  const cards = M.activeCards(state).map((c) => c.nombre);
  const dl = (id, arr) => `<datalist id="${id}">${arr.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`;
  const cancelUrl = () => $('#sUrlC', document)?.value.trim() || VIA_CANCELAR[$('#sVia', document)?.value.trim()] || (webDomain($('#sWeb', document)?.value) ? `https://${webDomain($('#sWeb', document).value)}` : '');
  openSheet(`<h3>${isNew ? 'Nueva suscripción' : 'Suscripción'}</h3>
    <div class="sub-head"><span id="sIcoPrev">${subIcon({ s: { ...s, icono }, nombre: nombre || '?' }, true)}</span>
      <div class="sub-ico-btns"><label class="btn ghost small-btn">Subir ícono<input type="file" accept="image/*" id="sIcoFile" hidden></label>
      <button type="button" class="btn ghost small-btn" id="sIcoWeb">Usar el de la web</button></div></div>
    <div class="field"><label>Nombre</label><input class="input" id="sNom" value="${esc(nombre)}" placeholder="Ej.: Tick Tick"></div>
    <div class="field"><label>Web del servicio</label><input class="input" id="sWeb" value="${esc(s.web || '')}" placeholder="ticktick.com" inputmode="url" autocomplete="off"></div>
    ${m ? `<div class="sub-linked"><div><b class="num">${money(v.monto, v.moneda, true)}</b> ${v.frecuencia === 'Anual' ? 'por año' : 'por mes'} · ${esc(m.tarjeta)}</div>
        <span class="tiny muted">El importe, la tarjeta y la fecha salen del débito automático. Se cambian en el gasto.</span>
        <button type="button" class="link" id="sOpenMov">Abrir el gasto</button></div>`
      : `<div class="row2"><div class="field"><label>Importe</label><input class="input" id="sMonto" data-monto inputmode="decimal" value="${esc(s.monto ? montoIn(s.monto) : '')}"></div>
        <div class="field"><label>Moneda</label><select class="input" id="sMon"><option ${s.moneda !== 'USD' ? 'selected' : ''}>ARS</option><option ${s.moneda === 'USD' ? 'selected' : ''}>USD</option></select></div></div>
      <div class="row2"><div class="field"><label>Frecuencia</label><select class="input" id="sFrec"><option ${s.frecuencia !== 'Anual' ? 'selected' : ''}>Mensual</option><option ${s.frecuencia === 'Anual' ? 'selected' : ''}>Anual</option></select></div>
        <div class="field"><label>Fecha de un cobro</label><input class="input" type="date" id="sFecha" value="${esc(s.fecha || '')}"></div></div>
      <div class="field"><label>Forma de pago</label><input class="input" id="sPago" list="dlPago" value="${esc(s.formaPago || '')}" autocomplete="off">${dl('dlPago', [...cards, ...SUB_PAGOS])}
        <span class="tiny muted" id="sPagoHint">${isNew ? 'Si elegís una tarjeta, se crea también el débito automático en Movimientos.' : ''}</span></div>`}
    <div class="row2"><div class="field"><label>Estado</label><select class="input" id="sEst">${SUB_ESTADOS.map((e) => `<option ${e === (s.estado || 'Activa') ? 'selected' : ''}>${e}</option>`).join('')}</select></div>
      <div class="field"><label>Contratada a través de</label><input class="input" id="sVia" list="dlVia" value="${esc(s.via || 'Directa')}" autocomplete="off">${dl('dlVia', SUB_VIAS)}</div></div>
    <div class="row2" id="sCancF" ${s.estado === 'Cancelada' ? '' : 'hidden'}><div class="field"><label>Fecha de cancelación</label><input class="input" type="date" id="sFCanc" value="${esc(s.fechaCancelacion || '')}"></div>
      <div class="field"><label>Vigente hasta</label><input class="input" type="date" id="sVig" value="${esc(s.vigenteHasta || '')}"></div></div>
    ${m ? `<div class="field" id="sUltF" ${s.estado === 'Cancelada' ? '' : 'hidden'}><label>Último resumen con cobro</label><input class="input" type="month" id="sUlt" value="${esc(String(s.ultimoResumen || '').slice(0, 7))}">
      <span class="tiny muted">Desde el resumen siguiente el débito deja de sumar, en la app y en la planilla. Los resúmenes anteriores no cambian.</span></div>` : ''}
    <div class="row2"><div class="field"><label>Cuenta (usuario o mail)</label><input class="input" id="sCta" value="${esc(s.cuenta || '')}" autocomplete="off"></div>
      <div class="field"><label>Cómo entrás</label><input class="input" id="sAcc" list="dlAcc" value="${esc(s.acceso || '')}" autocomplete="off">${dl('dlAcc', SUB_ACCESOS)}</div></div>
    <div class="row2"><div class="field"><label>Precio anterior</label><input class="input" id="sAntes" data-monto inputmode="decimal" value="${esc(s.precioAnterior ? montoIn(s.precioAnterior) : '')}" placeholder="Para ver aumentos"></div>
      <div class="field"><label>Link para cancelar</label><input class="input" id="sUrlC" value="${esc(s.urlCancelar || '')}" placeholder="Opcional" inputmode="url"></div></div>
    <div class="field"><label>Notas</label><textarea class="input" id="sNotas" rows="2">${esc(s.notas || '')}</textarea></div>
    <div class="sub-tools">
      <a class="btn ghost" id="sPwm" href="${esc(pwmLink() || '#')}" ${/^https?:/.test(pwmLink()) ? 'target="_blank" rel="noopener"' : ''}>🔑 ${esc(PWM[getPwm().tipo]?.nombre || 'Gestor')}</a>
      <button type="button" class="btn ghost" id="sCancel">Ir a cancelar ↗</button>
      ${isNew ? '' : `<button type="button" class="btn ghost danger-txt" id="sDel">${s.id && !m ? 'Eliminar' : 'Quitar de la lista'}</button>`}
    </div>
    <div class="actions"><button class="btn primary" id="sSave">Guardar</button></div>`, (sh) => {
    const prev = () => { $('#sIcoPrev', sh).innerHTML = subIcon({ s: { ...s, icono, web: $('#sWeb', sh).value }, nombre: $('#sNom', sh).value || '?' }, true); };
    $('#sNom', sh).addEventListener('input', prev);
    $('#sWeb', sh).addEventListener('change', prev);
    const sugUlt = () => { if (!m || !$('#sUlt', sh) || $('#sUlt', sh).value) return; const f = $('#sFCanc', sh).value || M.todayISO(); $('#sUlt', sh).value = M.primerResumenPara(f, cardOf(m.tarjeta)); };
    $('#sEst', sh).addEventListener('change', (e) => {
      const c = e.target.value === 'Cancelada';
      $('#sCancF', sh).hidden = !c; if ($('#sUltF', sh)) $('#sUltF', sh).hidden = !c;
      if (c && !$('#sFCanc', sh).value) $('#sFCanc', sh).value = M.todayISO();
      if (c) sugUlt();
    });
    $('#sFCanc', sh).addEventListener('change', () => { if ($('#sUlt', sh)) { $('#sUlt', sh).value = ''; sugUlt(); } });
    $('#sIcoWeb', sh).addEventListener('click', () => { if (!webDomain($('#sWeb', sh).value)) { toast('Poné primero la web del servicio'); $('#sWeb', sh).focus(); return; } icono = ''; prev(); });
    $('#sIcoFile', sh).addEventListener('change', (e) => { const f = e.target.files[0]; if (f) openCrop(sh, f, (url) => { icono = url; prev(); }); e.target.value = ''; });
    $('#sOpenMov', sh)?.addEventListener('click', () => { closeSheet(); setTimeout(() => openMovForm(m), 260); });
    $('#sPwm', sh).addEventListener('click', (e) => abrirGestor({ s: { ...s, cuenta: $('#sCta', sh).value.trim() }, nombre: $('#sNom', sh).value.trim() || nombre }, e));
    $('#sCancel', sh).addEventListener('click', () => { const u = cancelUrl(); if (u) window.open(u, '_blank', 'noopener'); else toast('Poné la web o el link para cancelar'); });
    let delArmed = false;
    $('#sDel', sh)?.addEventListener('click', (e) => {
      if (!delArmed) { delArmed = true; e.target.textContent = '¿Seguro? Tocá de nuevo'; return; }
      if (s.id && !m) store.deleteSub(s.id); else store.saveSub({ ...s, movimientoId: m?.id || s.movimientoId, estado: 'Excluida' });
      closeSheet(); toast(m ? 'Quitada de Suscripciones (el gasto no cambia)' : 'Suscripción eliminada');
    });
    $('#sSave', sh).addEventListener('click', () => {
      const val = (id) => ($(id, sh)?.value || '').trim();
      const nom = val('#sNom');
      if (!nom) { $('#sNom', sh).focus(); toast('Poné el nombre'); return; }
      const out = { ...s, nombre: nom, web: val('#sWeb'), estado: val('#sEst'), via: val('#sVia'), cuenta: val('#sCta'), acceso: val('#sAcc'),
        precioAnterior: parseMonto(val('#sAntes')) || '', urlCancelar: val('#sUrlC'), notas: val('#sNotas'), icono,
        fechaCancelacion: val('#sEst') === 'Cancelada' ? val('#sFCanc') : '', vigenteHasta: val('#sEst') === 'Cancelada' ? val('#sVig') : '',
        ultimoResumen: val('#sEst') === 'Cancelada' && m ? val('#sUlt') : '' };
      if (m) { out.movimientoId = m.id; if (nom === m.comercio && !s.nombre) out.nombre = ''; }
      else {
        const monto = parseMonto(val('#sMonto'));
        if (isNaN(monto) || !monto) { $('#sMonto', sh).focus(); toast('Poné el importe'); return; }
        Object.assign(out, { monto, moneda: val('#sMon'), frecuencia: val('#sFrec'), fecha: val('#sFecha'), formaPago: val('#sPago') });
        const card = state.cards.find((c) => c.nombre === out.formaPago);
        if (card && !out.movimientoId) {
          // Pagada con tarjeta: se crea el débito automático y la suscripción queda ligada a él (sin cargar dos veces).
          const f = out.fecha || M.todayISO();
          const mov = store.saveMov({ fecha: out.fecha, tarjeta: card.nombre, comercio: nom.toUpperCase(), detalle: '', categoria: 'Suscripciones digitales',
            tipo: 'Débito automático', frecuencia: out.frecuencia, moneda: out.moneda, monto, cuotas: 1, primerResumen: M.primerResumenPara(f, card),
            conciliado: false, estado: 'Activo', notas: '', adicional: 'Titular' });
          Object.assign(out, { movimientoId: mov.id, monto: '', moneda: '', frecuencia: '', fecha: '', formaPago: '' });
          if (nom.toUpperCase() === mov.comercio) out.nombre = nom;
        }
      }
      store.saveSub(out); closeSheet(); toast('Suscripción guardada');
    });
  });
}

// Recorte del ícono: arrastrar para mover, deslizar para acercar. Sale un PNG chico (96 px) que se guarda en la planilla.
function openCrop(sh, file, done) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const box = document.createElement('div');
    box.className = 'crop-layer';
    box.innerHTML = `<div class="crop-card"><b>Ajustá el ícono</b><canvas width="240" height="240" class="crop-cv"></canvas>
      <input type="range" min="1" max="4" step="0.01" value="1" class="crop-zoom" aria-label="Acercar">
      <div class="crop-btns"><button type="button" class="btn ghost" data-c="no">Cancelar</button><button type="button" class="btn primary" data-c="ok">Usar</button></div></div>`;
    sh.appendChild(box);
    const cv = box.querySelector('canvas'), ctx = cv.getContext('2d');
    const base = 240 / Math.min(img.width, img.height);
    let z = 1, ox = 0, oy = 0;
    const draw = (c, size) => {
      const k = size / 240, sc = base * z * k;
      c.clearRect(0, 0, size, size);
      c.drawImage(img, size / 2 - (img.width * sc) / 2 + ox * k, size / 2 - (img.height * sc) / 2 + oy * k, img.width * sc, img.height * sc);
    };
    const clamp = () => { const w = img.width * base * z, h = img.height * base * z; ox = Math.max(-(w - 240) / 2, Math.min((w - 240) / 2, ox)); oy = Math.max(-(h - 240) / 2, Math.min((h - 240) / 2, oy)); };
    draw(ctx, 240);
    box.querySelector('.crop-zoom').addEventListener('input', (e) => { z = Number(e.target.value); clamp(); draw(ctx, 240); });
    let p = null;
    cv.addEventListener('pointerdown', (e) => { p = { x: e.clientX, y: e.clientY, ox, oy }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', (e) => { if (!p) return; const r = 240 / cv.getBoundingClientRect().width; ox = p.ox + (e.clientX - p.x) * r; oy = p.oy + (e.clientY - p.y) * r; clamp(); draw(ctx, 240); });
    cv.addEventListener('pointerup', () => { p = null; });
    box.addEventListener('click', (e) => {
      const c = e.target.dataset.c; if (!c) return;
      if (c === 'ok') {
        const out = document.createElement('canvas'); out.width = out.height = 96;
        draw(out.getContext('2d'), 96);
        let data = out.toDataURL('image/png');
        if (data.length > 40000) data = out.toDataURL('image/jpeg', 0.85);
        done(data);
      }
      box.remove(); URL.revokeObjectURL(url);
    });
  };
  img.onerror = () => { toast('No se pudo leer la imagen'); URL.revokeObjectURL(url); };
  img.src = url;
}
function openAddSubDeb() {
  const ligadas = new Set(subsAll().map((v) => v.m?.id).filter(Boolean));
  const excl = new Set(state.subs.filter((x) => x.estado === 'Excluida').map((x) => x.movimientoId));
  const debs = state.movs.filter((m) => (m.frecuencia === 'Mensual' || m.frecuencia === 'Anual') && m.estado !== 'Baja' && !ligadas.has(m.id))
    .sort((a, b) => (a.comercio || '').localeCompare(b.comercio || ''));
  openSheet(`<h3>Agregar un débito automático</h3><p class="small muted">Tocá el que quieras sumar a Suscripciones.</p>
    <div class="list">${debs.map((m) => `<button class="item" data-pick="${esc(m.id)}"><span class="main"><span class="t1">${esc(m.comercio || m.detalle)}${excl.has(m.id) ? ' <span class="badge">quitada</span>' : ''}</span><span class="t2">${esc(m.detalle && m.detalle !== '?' ? m.detalle + ' · ' : '')}${esc(m.frecuencia)} · ${esc(shortCard(m.tarjeta))}</span></span><span class="right"><b class="num">${money(m.monto, m.moneda, true)}</b></span></button>`).join('') || '<div class="empty">No hay otros débitos automáticos.</div>'}</div>`, (sh) => {
    sh.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]'); if (!b) return;
      const prevRow = state.subs.find((x) => x.movimientoId === b.dataset.pick);
      store.saveSub(prevRow ? { ...prevRow, estado: 'Activa' } : { movimientoId: b.dataset.pick, estado: 'Activa' });
      closeSheet(); toast('Agregada a Suscripciones');
    });
  });
}

// Barra inferior del celular: se desliza; la pestaña activa queda a la vista.
function navScroll() {
  const nav = $('#nav');
  if (matchMedia('(min-width: 900px)').matches) return;
  const a = nav.querySelector('a.active');
  if (a && (a.offsetLeft < nav.scrollLeft || a.offsetLeft + a.offsetWidth > nav.scrollLeft + nav.clientWidth)) nav.scrollLeft = a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2;
  if (navScroll.last != null && !a) nav.scrollLeft = navScroll.last;
  navFade();
}
function navFade() {
  const nav = $('#nav');
  nav.classList.toggle('more-right', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4);
  nav.classList.toggle('more-left', nav.scrollLeft > 4);
}
$('#nav').addEventListener('scroll', navFade, { passive: true });
window.addEventListener('resize', () => navFade());

// ---------- eventos ----------
function parseSheetId(s) {
  const m = String(s).match(/\/d\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : String(s).trim();
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  if (act === 'concMode') { ui.concMode = el.checked; localStorage.setItem('gtc.concMode', el.checked ? '1' : '0'); render(); return; }
  if (act === 'concMov') {
    e.preventDefault(); e.stopPropagation();
    const m = state.movs.find((x) => x.id === el.dataset.id);
    if (m) store.conciliar([m], ui.ym, !store.estaConciliado(m, ui.ym));
    return;
  }
  if (act.startsWith('cmp')) { accionComparar(act, el.dataset.id); return; }
  if (act === 'ym') { irMes(Number(el.dataset.k)); render(); }
  else if (act === 'theme') {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  } else if (act === 'setTheme') { setTheme(el.dataset.v); }
  else if (act === 'editCats') openCats();
  else if (act === 'adicAdd') {
    const n = $('#adicNew').value.trim().replace(/\s+/g, ' ');
    if (!n) { $('#adicNew').focus(); return; }
    const nom = n.charAt(0).toLocaleUpperCase('es') + n.slice(1);
    if (state.adics.some((a) => a.nombre.toLowerCase() === nom.toLowerCase())) { toast(`"${nom}" ya está`); return; }
    const colores = ['#C2185B', '#6A1B9A', '#00838F', '#2E7D32', '#EF6C00'];
    store.saveAdic({ nombre: nom, color: colores[state.adics.length % colores.length] });
    toast(`Adicional "${nom}" agregado. Ahora marcá sus tarjetas.`);
    setTimeout(syncAdicSheet, 2500);
  } else if (act === 'adicDel') {
    const n = el.dataset.n;
    if (!confirm(`¿Quitar a ${n} como adicional? Sus gastos ya cargados no se borran.`)) return;
    for (const c of state.cards) if (M.cardAdicNames(c).includes(n)) store.saveCard({ ...c, adicionales: String(c.adicionales).split(/[,;\n]/).map((t) => t.trim()).filter((t) => t && t.replace(/\s*\d{3,}$/, '').trim() !== n).join(', ') });
    store.deleteAdic(n);
    setTimeout(syncAdicSheet, 2500);
  } else if (act === 'adicCard') {
    const c = state.cards.find((x) => x.id === el.dataset.card); const n = el.dataset.n; if (!c) return;
    const tokens = String(c.adicionales || '').split(/[,;\n]/).map((t) => t.trim()).filter(Boolean);
    const tiene = tokens.some((t) => t.replace(/\s*\d{3,}$/, '').trim() === n);
    const nuevos = tiene ? tokens.filter((t) => t.replace(/\s*\d{3,}$/, '').trim() !== n) : [...tokens, n];
    store.saveCard({ ...c, adicionales: nuevos.join(', ') });
  }
  else if (act === 'clearQ') {
    const id = el.dataset.for;
    if (id === 'movQ') { ui.movFilter.q = ''; render(); } else { ui.res.q = ''; const i = $('#resQ'); if (i) i.value = ''; el.hidden = true; const l = $('#resList'); if (l) l.innerHTML = resList(); }
    $('#' + id)?.focus();
  }
  else if (act === 'toggleDeb') { localStorage.setItem('gtc.debCerrado', debCerrado() ? '0' : '1'); render(); }
  else if (act === 'updCheck') { buscarActualizacion(true); }
  else if (act === 'updNow') { actualizarAhora(); }
  else if (act === 'updHide') { $('#updbar').classList.remove('show'); }
  else if (act === 'saveDrive') {
    const id = R.parseFolderId($('#cfgDrive').value);
    if (!id) { toast('Pegá el link de la carpeta'); return; }
    store.setConfig({ driveFolder: id }); ui.res.showConfig = false; ui.res.error = ''; ui.res.data = null; render(); loadResumenes();
  } else if (act === 'resReload') { ui.res.error = ''; loadResumenes(); }
  else if (act === 'resGrant') { try { await S.signIn(true); ui.res.error = ''; loadResumenes(); } catch (e) { toast(e.message); } }
  else if (act === 'resKind') { ui.res.kind = el.dataset.v; render(); }
  else if (act === 'resMore') { ui.res.more = true; render(); }
  else if (act === 'resConfig') { ui.res.showConfig = !ui.res.showConfig; render(); }
  else if (act === 'sync') { await store.sync({ interactive: state.needsLogin }); }
  else if (act === 'login') { await connect(); }
  else if (act === 'switchAccount') { await connect(true); }
  else if (act === 'logout') { S.signOut(); state.needsLogin = true; render(); }
  else if (act === 'editSub') { const v = findSub(el.dataset.key); if (v) openSubForm(v); }
  else if (act === 'newSub') { openSubForm(null); }
  else if (act === 'addSubDeb') { e.preventDefault(); openAddSubDeb(); }
  else if (act === 'edit') { const m = state.movs.find((x) => x.id === el.dataset.id); if (m) openMovForm(m); }
  else if (act === 'table') { ui.showTable[el.dataset.id] = !ui.showTable[el.dataset.id]; render(); }
  else if (act === 'pesificar') openPesificar(el.dataset.card);
  else if (act === 'editCard') openCardForm(state.cards.find((c) => c.id === el.dataset.id));
  else if (act === 'newCard') openCardForm(null);
  else if (act === 'newRec') openRecForm(null);
  else if (act === 'editRec') openRecForm(state.reclamos.find((r) => r.id === el.dataset.id));
  else if (act === 'refreshCot') {
    try { await store.refreshCotizaciones(); toast('Cotizaciones actualizadas'); } catch (err) { toast(err.message); }
  } else if (act === 'demo') { store.setConfig({ demo: true }); store.startDemo(); location.hash = '#/'; render(); }
  else if (act === 'exitDemo') { store.setConfig({ demo: false }); location.reload(); }
  else if (act === 'saveConfig') {
    const clientId = $('#cfgClient').value.trim(), sheetId = parseSheetId($('#cfgSheet').value);
    if (!clientId || !sheetId) { toast('Completá el Client ID y la planilla'); return; }
    store.setConfig({ clientId, sheetId, demo: false });
    if (state.demo) { location.reload(); return; }
    await connect();
  } else if (act === 'notif') {
    if (!('Notification' in window)) { toast('Este navegador no permite notificaciones'); return; }
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? 'Listo, te aviso de los vencimientos en dólares' : 'No se activaron las notificaciones');
    render();
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.filter) { ui.movFilter[el.dataset.filter] = el.value; render(); }
  if (el.classList.contains('adic-color')) { store.saveAdic({ nombre: el.dataset.n, color: el.value }); toast('Color guardado'); setTimeout(syncAdicSheet, 2500); }
  if (el.id === 'pwmTipo') { const p = getPwm(); p.tipo = el.value; localStorage.setItem('gtc.pwm', JSON.stringify(p)); render(); toast('Gestor guardado'); }
  if (el.id === 'pwmUrl') { const p = getPwm(); p.url = el.value.trim(); localStorage.setItem('gtc.pwm', JSON.stringify(p)); toast('Link guardado'); }
  if (el.dataset.act === 'concRes') { store.saveResumen(el.dataset.card, ui.ym, { conciliado: el.checked }); toast(el.checked ? 'Resumen marcado como conciliado' : 'Conciliación quitada'); }
});

$('#fab').addEventListener('click', () => openMovForm());
document.addEventListener('keydown', (e) => {
  if (gate.html || $('#layer').innerHTML || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (e.key === 'n' || e.key === 'N' || e.key === '+') { e.preventDefault(); if (store.isConfigured()) conGoogle(() => openMovForm()); }
  if (e.key === 'ArrowLeft') { irMes(-1); render(); }
  if (e.key === 'ArrowRight') { irMes(1); render(); }
});
window.addEventListener('hashchange', render);
// Cerrar la app (o la pestaña) con cambios sin subir: el navegador pregunta antes. En Android no siempre se puede.
window.addEventListener('beforeunload', (e) => {
  if (state.demo || !store.pendingCount()) return;
  e.preventDefault(); e.returnValue = '';
});
document.addEventListener('change', (e) => {
  if (e.target.id !== 'corteDia') return;
  const n = Math.round(Number(e.target.value));
  if (!(n >= 1 && n <= 28)) { toast('Poné un día entre 1 y 28'); e.target.value = corteDia(); return; }
  localStorage.setItem('gtc.corteDia', String(n));
  ui.ym = mesInicial(); render();
  toast(`Listo: desde el día ${n} abre en el mes siguiente`);
});
// Al salir de un campo de importe, se muestra con miles y 2 decimales (45.779,10).
document.addEventListener('focusout', (e) => {
  const el = e.target;
  if (!el.matches?.('input[data-monto]') || !el.value.trim()) return;
  const v = parseMonto(el.value);
  if (!isNaN(v)) el.value = montoIn(v);
});
window.addEventListener('resize', () => renderChrome());

async function connect(chooseAccount = false) {
  const cfg = store.getConfig();
  gate.conectando = true; syncGate();
  try {
    await S.initAuth(cfg.clientId);
    await S.signIn(true, chooseAccount);
    gate.conectando = false; state.needsLogin = false; syncGate();
    S.fetchAccount().then(render);
    await store.sync();
    render();
  } catch (err) {
    gate.conectando = false;
    if (gate.html) { gate.error = /closed/i.test(err.message) ? 'Se cerró la ventana de Google sin conectar. Probá de nuevo.' : /open/i.test(err.message) ? 'El navegador bloqueó la ventana de Google. Tocá Conectar otra vez.' : `No se pudo conectar: ${err.message}`; syncGate(); } else toast(err.message);
  }
}

// Aviso del sistema (una vez por día) si hay saldo en USD cerca del vencimiento.
function notifyUsd() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const key = `gtc.notif.${M.todayISO()}`;
  if (localStorage.getItem(key)) return;
  const al = M.alertasUsd(state, mesInicial()).filter((a) => a.dias >= 0 && a.dias <= 5);
  if (!al.length) return;
  const body = al.map((a) => `${money(a.usd, 'USD')} en ${a.card.nombre}, vence el ${a.vto.toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' })}`).join('\n');
  navigator.serviceWorker?.ready.then((reg) => reg.showNotification('Saldo en dólares por vencer', { body, icon: 'icons/icon-192.png', tag: 'usd' }))
    .catch(() => new Notification('Saldo en dólares por vencer', { body }));
  localStorage.setItem(key, '1');
}

// ---------- arranque ----------
async function boot() {
  // Link de configuración: ?client=...&sheet=... guarda los datos en este dispositivo y limpia la URL.
  const qs = new URLSearchParams(location.search);
  if (qs.get('client') || qs.get('sheet') || qs.get('drive')) {
    store.setConfig({ ...(qs.get('client') ? { clientId: qs.get('client') } : {}), ...(qs.get('sheet') ? { sheetId: parseSheetId(qs.get('sheet')) } : {}), ...(qs.get('drive') ? { driveFolder: R.parseFolderId(qs.get('drive')) } : {}), demo: false });
    history.replaceState(null, '', location.pathname + location.hash);
  }
  store.subscribe(() => { render(); notifyUsd(); });
  // Después de "Actualizar ahora": confirmar la versión y volver a Acerca de.
  const au = sessionStorage.getItem('gtc.afterUpd');
  if (au) {
    sessionStorage.removeItem('gtc.afterUpd');
    setTimeout(() => { if (au === 'acerca') $('#acerca')?.scrollIntoView({ block: 'start' }); toast(`Actualizada a la versión ${V.VERSION}`); }, 700);
  }
  const cfg = store.getConfig();
  if (new URLSearchParams(location.search).has('nuevo')) {
    // Se saca ?nuevo=1 de la dirección para que recargar (o actualizar) no vuelva a abrir el formulario.
    const u = new URL(location.href); u.searchParams.delete('nuevo'); history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    if (store.isConfigured()) setTimeout(() => conGoogle(() => openMovForm()), 300);
  }
  if (cfg.demo) { store.startDemo(); return; }
  store.loadCache();
  render();
  if (cfg.clientId && cfg.sheetId) {
    try { await S.initAuth(cfg.clientId); } catch (err) { state.error = err.message; }
    if (!S.isSignedIn()) state.needsLogin = true;
    await store.sync();
    setInterval(() => { if (document.visibilityState === 'visible' && !state.needsLogin) store.sync(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !state.needsLogin) store.sync(); });
    window.addEventListener('online', () => store.sync());
  }
}
boot();

// La sesión de Google dura 1 hora. Antes de que venza (o si ya venció), se renueva sola
// aprovechando un toque del usuario: sin un toque, el navegador bloquea la ventana de Google.
// Esa ventana se ve un instante, así que solo se usa en toques donde no molesta: cambiar de pestaña,
// Guardar o Sincronizar (nunca al abrir un gasto). Si falla, espera 10 minutos antes de reintentar.
let lastRenew = 0, renewFails = 0;
document.addEventListener('click', (e) => {
  const cfg = store.getConfig();
  if (cfg.demo || !cfg.clientId || !cfg.sheetId || !S.authReady() || !navigator.onLine) return;
  if (!e.target.closest?.('#nav a, .actions .btn, [data-act="sync"], [data-act="ym"]')) return;
  if (S.tokenLeft() > 8 * 60000) return;
  const esGuardar = !!e.target.closest('.actions .btn') && store.pendingCount() > 0;
  if (!esGuardar && Date.now() - lastRenew < (renewFails ? 10 * 60000 : 60000)) return;
  if (esGuardar && Date.now() - lastRenew < 5000) return;
  lastRenew = Date.now();
  // Mientras se renueva sola no se muestra el aviso central; si falla (o tarda más de 8 segundos), aparece.
  const fin = () => { clearTimeout(t); gate.renovando = false; syncGate(); };
  const t = setTimeout(fin, 8000);
  gate.renovando = true;
  S.signIn(false).then(() => { renewFails = 0; state.needsLogin = false; fin(); store.sync(); }).catch(() => { renewFails++; fin(); });
}, true);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
// Busca versión nueva al abrir y al volver a la app (como mucho cada 30 min).
setTimeout(() => buscarActualizacion(false), 4000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - ui.upd.at > 30 * 60000) buscarActualizacion(false); });

// Con mouse, arrastrar una fila de chips también la desplaza (sin elegir el chip al soltar).
let drag = null;
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  const row = e.target.closest?.('.sug-row');
  if (row && row.scrollWidth > row.clientWidth) drag = { row, x: e.clientX, left: row.scrollLeft, moved: false };
});
document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  if (Math.abs(dx) > 5) drag.moved = true;
  if (drag.moved) drag.row.scrollLeft = drag.left - dx;
});
document.addEventListener('pointerup', () => { if (drag?.moved) { const r = drag.row; r.addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true }); setTimeout(() => { drag = null; }, 0); } else drag = null; });
// Con mouse, la rueda desplaza en horizontal las filas de chips y la tira de tarjetas.
document.addEventListener('wheel', (e) => {
  if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  const row = e.target.closest?.('.chip-row, .cards-strip, .nav');
  if (!row || row.scrollWidth <= row.clientWidth) return;
  const max = row.scrollWidth - row.clientWidth;
  if ((e.deltaY < 0 && row.scrollLeft <= 0) || (e.deltaY > 0 && row.scrollLeft >= max - 1)) return;
  e.preventDefault();
  row.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 32 : 1);
}, { passive: false });

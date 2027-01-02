// Modelo de datos y cálculos. Replica la lógica de la hoja "Vista TC".
// Un resumen se identifica por el mes de VENCIMIENTO, en formato "AAAA-MM".

export const MOV_COLS = ['id', 'fecha', 'tarjeta', 'comercio', 'detalle', 'categoria', 'tipo', 'frecuencia',
  'moneda', 'monto', 'cuotas', 'primerResumen', 'conciliado', 'origen', 'estado', 'notas', 'actualizado', 'adicional'];
export const CARD_COLS = ['id', 'nombre', 'red', 'banco', 'last4', 'adicionales', 'diaCierre', 'diaVencimiento',
  'color', 'notas', 'activa', 'orden'];
export const RES_COLS = ['tarjeta', 'mes', 'conciliado', 'pesificado', 'montoReal', 'cotizacion', 'notas', 'actualizado'];
export const REC_COLS = ['id', 'fecha', 'tarjeta', 'producto', 'motivo', 'moneda', 'monto', 'reintegrado', 'estado',
  'notas', 'movimientoId'];
export const COT_COLS = ['moneda', 'nombre', 'compra', 'venta', 'fecha'];
export const CAT_COLS = ['nombre', 'icono', 'color'];
export const ADIC_COLS = ['nombre', 'color'];
export const ATAJO_COLS = ['comercio', 'tipo'];
// Suscripciones: datos extra. Si tiene movimientoId, importe, moneda, frecuencia y tarjeta salen de ese débito.
export const SUB_COLS = ['id', 'nombre', 'movimientoId', 'estado', 'frecuencia', 'moneda', 'monto', 'fecha', 'formaPago', 'via',
  'web', 'urlCancelar', 'cuenta', 'acceso', 'icono', 'precioAnterior', 'fechaCancelacion', 'vigenteHasta', 'notas', 'actualizado', 'ultimoResumen'];

// Resúmenes leídos por Claude: uno por tarjeta y mes, y sus consumos. Claude escribe las filas; la app guarda las decisiones.
export const LEIDO_COLS = ['tarjeta', 'mes', 'cierre', 'vencimiento', 'proxCierre', 'proxVencimiento', 'totalArs', 'totalUsd', 'archivo', 'control', 'leido'];
export const CONS_COLS = ['id', 'tarjeta', 'mes', 'fecha', 'comercio', 'cuota', 'cuotas', 'moneda', 'importe', 'titular', 'comprobante',
  'clase', 'movimientoId', 'decision', 'actualizado'];
// Conciliaciones: una fila por gasto y mes controlado contra el resumen (que exista la fila es la tilde).
// La columna Conciliado de Movimientos (una sola tilde por gasto) quedó de versiones anteriores: se conserva, pero no se usa.
// Hoja oculta que escribe apps-script/backup.gs; la app solo la lee.
export const BACKUP_COLS = ['ultimo', 'cantidad', 'carpeta', 'intento', 'error'];
export const CONC_COLS = ['id', 'movimientoId', 'mes', 'tarjeta', 'comercio', 'actualizado'];
export const concId = (movId, ym) => `${movId}|${ym}`;

// Adicionales de una tarjeta, desde la columna Adicionales de Tarjetas ("Flor 9569, Nico" → ["Flor", "Nico"]).
export const cardAdicNames = (card) => String(card?.adicionales || '').split(/[,;\n]/)
  .map((t) => t.trim().replace(/\s*\d{3,}$/, '').trim()).filter(Boolean);
// Adicional que nombra el principio del detalle ("FLOR: crema" → "Flor"), entre los de la tarjeta. '' si no nombra a ninguno.
export const adicDeDetalle = (detalle, names) => {
  const m = String(detalle || '').match(/^\s*([^:]+?)\s*:/);
  return (m && names.find((n) => n.toLowerCase() === m[1].toLowerCase())) || '';
};
export const isAdicional = (m) => !!m.adicional && m.adicional !== 'Titular';

export const TIPOS = ['Compra', 'Débito automático', 'Reintegro', 'Contracargo', 'Cargo banco', 'Saldo a favor'];
export const FRECUENCIAS = ['Única', 'Mensual', 'Anual'];
export const ESTADOS = ['Activo', 'Pausado', 'En revisión', 'Baja'];
export const DEFAULT_CIERRE = 24;
export const DEFAULT_VTO = 5;

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre',
  'octubre', 'noviembre', 'diciembre'];

// ---------- meses ----------
export const ymIndex = (ym) => {
  if (!ym) return NaN;
  const [y, m] = String(ym).split('-').map(Number);
  return y * 12 + (m - 1);
};
export const ymFromIndex = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
export const ymAdd = (ym, k) => ymFromIndex(ymIndex(ym) + k);
export const ymLabel = (ym, long = false) => {
  const i = ymIndex(ym);
  if (isNaN(i)) return '';
  const m = i % 12, y = Math.floor(i / 12);
  return long ? `${MESES_LARGOS[m]} ${y}` : `${MESES[m]} ${y}`;
};
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Resumen "a pagar" por defecto: si ya pasó el día 10, el del mes que viene.
export function currentResumen(today = new Date()) {
  const base = today.getFullYear() * 12 + today.getMonth();
  return ymFromIndex(today.getDate() > 10 ? base + 1 : base);
}

// Fechas reales de cierre y vencimiento (AAAA-MM-DD) que trae cada resumen leído, propias y del próximo.
let fechasReales = new Map(); // tarjeta → { 'AAAA-MM': { cierre, vencimiento } }
export function setFechasReales(leidos) {
  fechasReales = new Map();
  const put = (tarjeta, ym, cierre, vencimiento, propio) => {
    if (!ym || (!cierre && !vencimiento)) return;
    if (!fechasReales.has(tarjeta)) fechasReales.set(tarjeta, {});
    const t = fechasReales.get(tarjeta);
    // Lo que dice el resumen del propio mes vale más que lo anunciado en el anterior.
    if (t[ym]?.propio && !propio) return;
    t[ym] = { cierre, vencimiento, propio };
  };
  for (const l of leidos) {
    put(l.tarjeta, l.mes, l.cierre, l.vencimiento, true);
    put(l.tarjeta, l.proxVencimiento.slice(0, 7), l.proxCierre, l.proxVencimiento, false);
  }
}
export const fechasDe = (card, ym) => fechasReales.get(card?.nombre)?.[ym] || null;

// Mes de vencimiento del primer resumen donde aparece una compra hecha en `fechaISO`.
// Lo comprado el mismo día del cierre va al resumen siguiente.
export function primerResumenPara(fechaISO, card) {
  const est = primerResumenEstimado(fechaISO, card);
  // Si se conocen los cierres reales, mandan sobre los días habituales.
  const conocidos = Object.entries(fechasReales.get(card?.nombre) || {}).filter(([, f]) => f.cierre).sort(([a], [b]) => a.localeCompare(b));
  if (!conocidos.length) return est;
  const i = conocidos.findIndex(([, f]) => fechaISO < f.cierre);
  if (i < 0) { const sig = ymAdd(conocidos[conocidos.length - 1][0], 1); return ymIndex(est) < ymIndex(sig) ? sig : est; }
  const ym = conocidos[i][0];
  if (i > 0 && conocidos[i - 1][0] === ymAdd(ym, -1)) return ym;
  return ymIndex(est) > ymIndex(ym) ? ym : est;
}
function primerResumenEstimado(fechaISO, card) {
  const [y, m, d] = fechaISO.split('-').map(Number);
  const cierre = Number(card?.diaCierre) || DEFAULT_CIERRE;
  let base = y * 12 + (m - 1);
  // En los meses más cortos que el día de cierre, cierra el último día (igual que en fechaCierre).
  if (d >= Math.min(cierre, new Date(y, m, 0).getDate())) base += 1; // cerró: pasa al resumen siguiente
  // Si el día de vencimiento es posterior al de cierre, vence en el mismo mes que cierra (Supervielle: 8 y 18);
  // si no, en el mes siguiente (Nación: 23 y 5).
  const vto = Number(card?.diaVencimiento) || DEFAULT_VTO;
  return ymFromIndex(vto > cierre ? base : base + 1);
}

// ---------- fechas seriales de Sheets ----------
const EPOCH = Date.UTC(1899, 11, 30);
export const serialToISO = (n) => {
  if (n === '' || n == null) return '';
  if (typeof n === 'string') {
    const m = n.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(n)) return n;
    if (isNaN(Number(n))) return '';
    n = Number(n);
  }
  return new Date(EPOCH + Math.round(n) * 86400000).toISOString().slice(0, 10);
};
export const isoToSerial = (iso) => iso ? Math.round((Date.parse(iso + 'T00:00:00Z') - EPOCH) / 86400000) : '';
export const normYM = (v) => {
  if (v === '' || v == null) return '';
  if (typeof v === 'number') return serialToISO(v).slice(0, 7);
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[2]}-${m[1].padStart(2, '0')}`;
  return s;
};

// ---------- normalización de filas ----------
const bool = (v) => v === true || v === 'TRUE' || v === 'VERDADERO' || v === 1;
const num = (v) => {
  if (typeof v === 'number') return v;
  if (v === '' || v == null) return 0;
  const n = Number(String(v).replace(/\./g, '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
};
export function rowToObj(cols, row) {
  const o = {};
  cols.forEach((c, i) => { o[c] = row[i] ?? ''; });
  return o;
}
export function normMov(o) {
  return {
    ...o,
    id: String(o.id),
    fecha: serialToISO(o.fecha),
    monto: num(o.monto),
    cuotas: Math.max(1, num(o.cuotas) || 1),
    primerResumen: normYM(o.primerResumen),
    conciliado: bool(o.conciliado),
    moneda: o.moneda === 'USD' ? 'USD' : 'ARS',
    frecuencia: o.frecuencia || 'Única',
    tipo: o.tipo || 'Compra',
    estado: o.estado || 'Activo',
  };
}
export function movToRow(m) {
  return MOV_COLS.map((c) => {
    if (c === 'fecha') return m.fecha ? isoToSerial(m.fecha) : '';
    if (c === 'conciliado') return !!m.conciliado;
    if (c === 'monto') return Number(m.monto) || 0;
    if (c === 'cuotas') return Number(m.cuotas) || 1;
    return m[c] ?? '';
  });
}
export function normCard(o) {
  return { ...o, id: String(o.id), last4: String(o.last4 || '').padStart(4, '0'), activa: o.activa === '' ? true : bool(o.activa),
    diaCierre: num(o.diaCierre) || '', diaVencimiento: num(o.diaVencimiento) || '', orden: num(o.orden) };
}
export const cardToRow = (c) => CARD_COLS.map((k) => k === 'activa' ? !!c.activa : (c[k] ?? ''));
export function normRes(o) {
  return { ...o, mes: normYM(o.mes), conciliado: bool(o.conciliado), pesificado: bool(o.pesificado),
    montoReal: num(o.montoReal), cotizacion: num(o.cotizacion) };
}
export const resToRow = (r) => RES_COLS.map((k) => (k === 'conciliado' || k === 'pesificado') ? !!r[k] : (r[k] ?? ''));
export function normRec(o) {
  return { ...o, id: String(o.id), fecha: serialToISO(o.fecha), monto: num(o.monto), reintegrado: num(o.reintegrado) };
}
export function normLeido(o) {
  return { ...o, mes: normYM(o.mes), cierre: serialToISO(o.cierre), vencimiento: serialToISO(o.vencimiento), proxCierre: serialToISO(o.proxCierre),
    proxVencimiento: serialToISO(o.proxVencimiento), totalArs: num(o.totalArs), totalUsd: num(o.totalUsd) };
}
export const leidoToRow = (l) => LEIDO_COLS.map((k) => l[k] ?? '');
export function normCons(o) {
  return { ...o, id: String(o.id), mes: normYM(o.mes), fecha: serialToISO(o.fecha), comercio: String(o.comercio), cuota: num(o.cuota) || 1, cuotas: num(o.cuotas) || 1,
    moneda: o.moneda === 'USD' ? 'USD' : 'ARS', importe: num(o.importe), titular: o.titular || 'Titular', clase: o.clase || 'Consumo', movimientoId: String(o.movimientoId || '') };
}
export const normConc = (o) => ({ ...o, id: String(o.id), movimientoId: String(o.movimientoId), mes: normYM(o.mes) });
export const concToRow = (m, ym) => [concId(m.id, ym), m.id, ym, m.tarjeta, m.comercio, new Date().toISOString()];
export const consToRow = (c) => CONS_COLS.map((k) => c[k] ?? '');
export const recToRow = (r) => REC_COLS.map((k) => k === 'fecha' ? (r.fecha ? isoToSerial(r.fecha) : '') : (r[k] ?? ''));

// ---------- cálculo de cuotas ----------
export const isActive = (m) => !m.estado || m.estado === 'Activo';

// Número de cuota que cae en el resumen `ym` (1 = primera).
export const cuotaN = (m, ym) => ymIndex(ym) - ymIndex(m.primerResumen) + 1;

// Importe que cae en el resumen `ym` (en la moneda del movimiento).
export function cuotaDelMes(m, ym) {
  if (!isActive(m) || !m.primerResumen) return 0;
  // Débito de una suscripción cancelada: no cobra después de su último resumen.
  if (m.hasta && m.frecuencia !== 'Única' && ymIndex(ym) > ymIndex(m.hasta)) return 0;
  const n = cuotaN(m, ym);
  if (m.frecuencia === 'Mensual') return n >= 1 ? m.monto : 0;
  if (m.frecuencia === 'Anual') return n >= 1 && (n - 1) % 12 === 0 ? m.monto : 0;
  return n >= 1 && n <= m.cuotas ? m.monto / m.cuotas : 0;
}
// ¿El banco lo cobra en el resumen `ym`? Es lo que se puede conciliar ese mes.
// Los débitos mensuales que vinieron del Excel tienen como primer resumen el de la migración, pero ya se cobraban antes.
export function seCobraEn(m, ym) {
  if (cuotaDelMes(m, ym)) return true;
  return !!m.monto && isActive(m) && m.frecuencia === 'Mensual' && m.origen === 'Migración' && !(m.hasta && ymIndex(ym) > ymIndex(m.hasta));
}
// Importe que suma en el resumen `ym`. Los débitos mensuales que vinieron del Excel también cuentan antes de su primer resumen.
export const importeMes = (m, ym) => cuotaDelMes(m, ym) || (seCobraEn(m, ym) ? m.monto : 0);
export function cuotasRestantes(m, ym) {
  if (m.frecuencia !== 'Única') return null;
  const n = cuotaN(m, ym);
  if (n < 1) return m.cuotas;
  return Math.max(0, m.cuotas - n);
}
export function saldoRestante(m, ym) {
  if (m.frecuencia !== 'Única' || !isActive(m)) return 0;
  return (cuotasRestantes(m, ym) * m.monto) / m.cuotas;
}
// actual (opcional) = mes que la app considera actual. Al mirar un mes ANTERIOR, no se muestran
// los gastos que empiezan después (todavía no existían). En el actual y los futuros sí, para que
// una compra recién cargada que empieza el mes que viene no desaparezca de la lista.
export function visibleEn(m, ym, actual) {
  if (m.estado === 'Baja') return false;
  // Solo compras: en los débitos automáticos el "primer resumen" de la planilla es el de la migración
  // (o el próximo cobro anual), no cuándo empezaron.
  // Los débitos cargados desde la app (con fecha de inicio obligatoria) también se filtran.
  if (actual && (m.frecuencia === 'Única' || (m.origen === 'App' && m.fecha)) && ymIndex(ym) < ymIndex(actual) && m.primerResumen && ymIndex(ym) < ymIndex(m.primerResumen)) return false;
  if (m.hasta && m.frecuencia !== 'Única' && ymIndex(ym) > ymIndex(m.hasta)) return false;
  if (m.frecuencia === 'Única') return cuotaN(m, ym) <= m.cuotas;
  return true;
}
// ---------- próximo débito automático ----------
// Fecha de referencia (un día en que se cobró o se cobrará): la fecha del gasto o, si no tiene,
// una fecha escrita en el detalle ("renueva el 27-12-26", "PXMO CARGO 4/2/27", "el 3 de cada mes").
const pad2 = (n) => String(n).padStart(2, '0');
function fechaDeTexto(t) {
  const re = /(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/g;
  const hallados = [];
  let x;
  while ((x = re.exec(t))) {
    const d = +x[1], mo = +x[2]; let y = +x[3]; if (y < 100) y += 2000;
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && y >= 2000 && y <= 2100) {
      const antes = t.slice(Math.max(0, x.index - 30), x.index).toLowerCase();
      hallados.push({ d, mo, y, clave: /(renueva|pr[oó]x|pxmo|vto|venc|cargo|cobro|pago)/.test(antes) && !/desde|primer/.test(antes.slice(-12)) });
    }
  }
  return hallados.find((h) => h.clave) || hallados[0] || null;
}
const diasDelMes = (y, mo) => new Date(y, mo, 0).getDate();
export function proximoDebito(m, hoy = new Date()) {
  if (m.frecuencia !== 'Mensual' && m.frecuencia !== 'Anual') return null;
  if (!isActive(m)) return null;
  if (m.hasta && ymIndex(currentResumen(hoy)) > ymIndex(m.hasta)) return null;
  const t = `${m.detalle || ''} ${m.comercio || ''}`;
  let ref = null;
  if (m.fecha) { const [y, mo, d] = m.fecha.split('-').map(Number); ref = { d, mo, y }; }
  else ref = fechaDeTexto(t);
  if (!ref && m.frecuencia === 'Mensual') {
    const cm = t.match(/(?:el|d[ií]a)\s+(\d{1,2})\s+de\s+cada\s+mes/i);
    if (cm) ref = { d: +cm[1], mo: hoy.getMonth() + 1, y: hoy.getFullYear() };
  }
  const h = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  if (ref) {
    let y = ref.y, mo = ref.mo;
    const mk = () => new Date(y, mo - 1, Math.min(ref.d, diasDelMes(y, mo)));
    let f = mk();
    const paso = () => { if (m.frecuencia === 'Mensual') { mo += 1; if (mo > 12) { mo = 1; y += 1; } } else y += 1; f = mk(); };
    let guard = 0;
    while (f <= h && guard++ < 1000) paso();
    // Si la referencia quedó muy adelante (p. ej. una fecha futura escrita a mano), se respeta tal cual.
    return { fecha: `${f.getFullYear()}-${pad2(f.getMonth() + 1)}-${pad2(f.getDate())}`, dias: Math.round((f - h) / 86400000) };
  }
  // Sin fecha: al menos el resumen en que cae el próximo cobro anual.
  if (m.frecuencia === 'Anual' && m.primerResumen) {
    let ym = m.primerResumen; const cur = currentResumen(hoy); let g = 0;
    while (ymIndex(ym) < ymIndex(cur) && g++ < 200) ym = ymAdd(ym, 12);
    return { ym };
  }
  return null;
}

// Mes del último resumen con cuota (sólo compras en cuotas).
export const ultimoResumen = (m) => m.frecuencia === 'Única' ? ymAdd(m.primerResumen, m.cuotas - 1) : null;

// ---------- cotizaciones ----------
export function cotizacion(cots, nombre) {
  const c = cots.find((x) => String(x.nombre).toLowerCase() === nombre.toLowerCase());
  return c ? num(c.venta) : 0;
}

// ---------- resumen de una tarjeta en un mes ----------
// Resumen ya leído y verificado: sus totales son los reales y valen más que la suma de lo cargado.
export const leidoOk = (state, cardName, ym) => (state.leidos || []).find((l) => l.tarjeta === cardName && l.mes === ym && /^ok/i.test(l.control)) || null;

// ars y usd son los del resumen si ya se leyó (pueden ser negativos: saldo a favor); si no, la suma de lo cargado (cargadoArs y cargadoUsd).
export function resumenTarjeta(state, cardName, ym) {
  const items = state.movs.filter((m) => m.tarjeta === cardName && visibleEn(m, ym));
  let cargadoArs = 0, cargadoUsd = 0, deudaArs = 0, deudaUsd = 0;
  const lines = items.map((m) => {
    const cuota = importeMes(m, ym);
    const rest = saldoRestante(m, ym);
    if (m.moneda === 'USD') { cargadoUsd += cuota; deudaUsd += rest; } else { cargadoArs += cuota; deudaArs += rest; }
    return { m, cuota, n: cuotaN(m, ym), restantes: cuotasRestantes(m, ym), rest };
  }).sort((a, b) => {
    const ua = a.m.frecuencia === 'Única', ub = b.m.frecuencia === 'Única';
    if (ua !== ub) return ua ? -1 : 1;
    return (a.m.fecha || '').localeCompare(b.m.fecha || '');
  });
  const res = state.resumenes.find((r) => r.tarjeta === cardName && r.mes === ym) || null;
  const leido = leidoOk(state, cardName, ym);
  const ars = leido ? leido.totalArs : cargadoArs, usd = leido ? leido.totalUsd : cargadoUsd;
  // Un saldo a favor del resumen no baja lo que hay que pagar en las otras tarjetas.
  const pagarArs = leido ? Math.max(0, ars) : ars, pagarUsd = leido ? Math.max(0, usd) : usd;
  const oficial = cotizacion(state.cots, 'Oficial');
  let usdEnPesos = pagarUsd * oficial, sobrecosto = 0;
  if (res?.pesificado && usd > 0) {
    const real = res.montoReal || usd * (res.cotizacion || cotizacion(state.cots, 'Tarjeta'));
    sobrecosto = real - usd * oficial;
    usdEnPesos = real;
  }
  return { lines, leido, ars, usd, cargadoArs, cargadoUsd, pagarArs, pagarUsd, deudaArs, deudaUsd, res, usdEnPesos, sobrecosto,
    totalPesos: pagarArs + usdEnPesos, pendientesUsd: res?.pesificado ? 0 : pagarUsd };
}

export function resumenGeneral(state, ym) {
  const cards = activeCards(state);
  const porTarjeta = cards.map((c) => ({ card: c, ...resumenTarjeta(state, c.nombre, ym) }));
  const tot = porTarjeta.reduce((a, r) => ({
    ars: a.ars + r.pagarArs, usd: a.usd + r.pendientesUsd, pesos: a.pesos + r.totalPesos,
    deudaArs: a.deudaArs + r.deudaArs, deudaUsd: a.deudaUsd + r.deudaUsd, sobrecosto: a.sobrecosto + r.sobrecosto,
  }), { ars: 0, usd: 0, pesos: 0, deudaArs: 0, deudaUsd: 0, sobrecosto: 0 });
  // De dónde sale el total: tarjetas con el resumen leído y tarjetas con gastos que todavía son un cálculo.
  return { porTarjeta, ...tot, leidas: porTarjeta.filter((r) => r.leido).length, calculadas: porTarjeta.filter((r) => !r.leido && (r.ars || r.usd)).length };
}

export const activeCards = (state) => state.cards.filter((c) => c.activa).sort((a, b) => a.orden - b.orden);

// Total por mes (en pesos, USD al oficial) para los próximos n meses: el real de los resúmenes leídos y, en lo demás, lo comprometido.
export function proyeccion(state, desde, n = 12) {
  const oficial = cotizacion(state.cots, 'Oficial');
  const out = [];
  for (let k = 0; k < n; k++) {
    const ym = ymAdd(desde, k);
    let ars = 0, usd = 0, extra = 0, cuotas = 0;
    const leidas = new Set();
    for (const c of activeCards(state)) {
      if (!leidoOk(state, c.nombre, ym)) continue;
      const r = resumenTarjeta(state, c.nombre, ym);
      leidas.add(c.nombre); ars += r.pagarArs; usd += r.pagarUsd; extra += r.sobrecosto;
    }
    for (const m of state.movs) {
      const q = leidas.has(m.tarjeta) ? 0 : importeMes(m, ym);
      if (!q) continue;
      if (m.moneda === 'USD') usd += q; else ars += q;
      if (m.frecuencia === 'Única') cuotas += m.moneda === 'USD' ? q * oficial : q;
    }
    out.push({ ym, ars, usd, pesos: ars + usd * oficial + extra, cuotas, leidas: leidas.size });
  }
  return out;
}

export function porCategoria(state, ym) {
  const oficial = cotizacion(state.cots, 'Oficial');
  const map = new Map();
  for (const m of state.movs) {
    const q = importeMes(m, ym);
    if (!q) continue;
    const v = m.moneda === 'USD' ? q * oficial : q;
    const k = m.categoria || 'Otros';
    map.set(k, (map.get(k) || 0) + v);
  }
  return [...map.entries()].map(([nombre, total]) => ({ nombre, total })).sort((a, b) => b.total - a.total);
}

// Fecha de vencimiento estimada de un resumen.
export function fechaVto(card, ym) {
  const real = fechasDe(card, ym)?.vencimiento;
  if (real) { const [a, b, c] = real.split('-').map(Number); return new Date(a, b - 1, c); }
  const d = Number(card.diaVencimiento) || DEFAULT_VTO;
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, d);
}
// Fecha de cierre de un resumen: la real si se conoce; si no, la del día habitual.
// Cierra en el mismo mes del vencimiento si el día de vencimiento es posterior al de cierre (Supervielle); si no, el mes anterior (Nación).
export function fechaCierre(card, ym) {
  const real = fechasDe(card, ym)?.cierre;
  if (real) { const [a, b, c] = real.split('-').map(Number); return new Date(a, b - 1, c); }
  const dc = Number(card.diaCierre) || DEFAULT_CIERRE, dv = Number(card.diaVencimiento) || DEFAULT_VTO;
  const [y, m] = ym.split('-').map(Number);
  const f = new Date(y, m - 1 - (dv > dc ? 0 : 1), 1);
  f.setDate(Math.min(dc, new Date(f.getFullYear(), f.getMonth() + 1, 0).getDate()));
  return f;
}

export function alertasUsd(state, ym, today = new Date()) {
  const out = [];
  for (const card of activeCards(state)) {
    const r = resumenTarjeta(state, card.nombre, ym);
    if (r.pendientesUsd <= 0.004) continue;
    const vto = fechaVto(card, ym);
    const dias = Math.ceil((vto - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
    out.push({ card, usd: r.pendientesUsd, vto, dias, estimado: !card.diaVencimiento && !fechasDe(card, ym)?.vencimiento });
  }
  return out.sort((a, b) => a.dias - b.dias);
}

export function newId(prefix = 'm') {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

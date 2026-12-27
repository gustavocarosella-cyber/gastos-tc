// Compara un resumen leído (hojas "Resúmenes leídos" y "Consumos leídos") con los movimientos cargados.
// Solo calcula: no guarda nada. Los cambios los confirma el usuario desde la app.
import { ymIndex, ymAdd, cuotaN, cuotaDelMes, isActive, isAdicional } from './model.js';

const TOL = 0.021;        // mismo importe
const TOL_CUOTA = 1;      // redondeo de cuotas: se acepta como igual
const MAX_PUNTAJE = 5;
const cent = (v) => Math.round(v * 100) / 100;
const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
export const titularDe = (m) => (isAdicional(m) ? m.adicional : 'Titular');

const GENERICAS = new Set(['GOOGLE', 'PLAY', 'MERCADOPAGO', 'MERCADO', 'PAGO', 'MERPAGO', 'MICROSOFT', 'SUSCRIPCION', 'MENSUAL', 'ANUAL', 'PARA', 'ARGENTINA', 'STORE']);
const limpio = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
// ¿El comercio del resumen se reconoce en el comercio o el detalle cargado? ("LUZAZUL" y "LUZ AZUL")
export function mismoComercio(linea, m) {
  const a = limpio(linea.comercio).replace(/^(MERPAGO|DLO|MODOQRI|PAYU)\s*\*/, '');
  const b = limpio(`${m.comercio} ${m.detalle}`);
  const bj = b.replace(/[^A-Z0-9]/g, '');
  const pal = a.split(/[^A-Z0-9]+/).filter((w) => w.length >= 4 && !GENERICAS.has(w));
  if (pal.some((w) => bj.includes(w))) return true;
  const aj = a.replace(/[^A-Z0-9]/g, '');
  return b.split(/[^A-Z0-9]+/).some((w) => w.length >= 5 && !GENERICAS.has(w) && aj.includes(w));
}

// Importe que la app espera en cada resumen para este movimiento (sin mirar el mes).
const cuotaDe = (m) => (m.frecuencia === 'Única' ? m.monto / m.cuotas : m.monto);

// Qué tan distinto es un consumo del resumen de un movimiento (0 = igual). null = no puede ser el mismo.
function puntaje(l, m, ym) {
  if (l.moneda !== m.moneda || Math.sign(l.importe) !== Math.sign(m.monto)) return null;
  const dif = Math.abs(l.importe - cuotaDe(m));
  const comercio = mismoComercio(l, m);
  let p = dif;
  if (m.frecuencia !== 'Única') {
    if (l.cuotas > 1) return null;
    if (m.estado === 'Baja' && !comercio) return null;
    // Anual: tiene que tocar en este mes, o tener el mismo importe y comercio.
    if (m.frecuencia === 'Anual' && !cuotaDelMes(m, ym) && !(dif <= TOL && comercio)) return null;
    if (dif > TOL) {
      if (!comercio || dif > Math.abs(m.monto) * 0.4) return null;
      p = 2 + dif / Math.abs(m.monto);
    }
    return p + (comercio ? 0 : 0.5);
  }
  const mismaFecha = !!(l.fecha && m.fecha) && dias(l.fecha, m.fecha) <= 1;
  if (dif > TOL_CUOTA) {
    // Importe distinto: solo si todo lo demás coincide y la diferencia es chica.
    if (!mismaFecha || !comercio || m.cuotas !== l.cuotas || dif > Math.abs(l.importe) * 0.25) return null;
    p = 3;
  } else if (dif > TOL) {
    if (!mismaFecha) return null;
    p = 0.5;
  }
  if (m.fecha !== l.fecha) p += !m.fecha || !l.fecha ? 1 : dias(l.fecha, m.fecha) <= 5 ? 0.5 : 2;
  if (m.cuotas !== l.cuotas) p += 2;
  if (cuotaN(m, ym) !== l.cuota) p += 1;
  if (titularDe(m) !== l.titular) p += 1.5;
  if (!comercio) p += 0.1;
  return p;
}

// Diferencias entre el consumo y lo cargado, con el cambio que las corrige.
function diferencias(l, m, ym) {
  const out = [];
  const add = (campo, app, resumen, cambio, manual = false) => out.push({ campo, app, resumen, cambio, manual });
  if (m.frecuencia === 'Única') {
    const primer = ymAdd(ym, -(l.cuota - 1));
    const cuotasMal = m.cuotas !== l.cuotas;
    const importeMal = Math.abs(l.importe - cuotaDe(m)) > TOL_CUOTA;
    const total = cent(l.importe * l.cuotas);
    if (importeMal) add('importe', cuotaDe(m), l.importe, { monto: total });
    if (cuotasMal) add('cuotas', m.cuotas, l.cuotas, { cuotas: l.cuotas, monto: total });
    if (m.primerResumen !== primer) add('primer', m.primerResumen, primer, { primerResumen: primer });
    if (l.fecha && m.fecha !== l.fecha) add('fecha', m.fecha, l.fecha, { fecha: l.fecha });
  } else {
    if (Math.abs(l.importe - m.monto) > TOL) add('importe', m.monto, l.importe, { monto: l.importe });
    if (m.hasta && ymIndex(ym) > ymIndex(m.hasta)) add('cancelada', '', '', null, true);
  }
  if (titularDe(m) !== l.titular) add('titular', titularDe(m), l.titular, { adicional: l.titular });
  // El estado no se corrige junto con lo demás: puede estar en pausa a propósito.
  if (!isActive(m)) add('estado', m.estado, 'Activo', { estado: 'Activo' }, true);
  return out;
}

// Movimiento idéntico cargado en otra tarjeta (misma compra cargada dos veces, o en la tarjeta equivocada).
function enOtraTarjeta(movs, tarjeta, { fecha, moneda, cuota, cuotas }) {
  if (!fecha) return null;
  return movs.find((o) => o.tarjeta !== tarjeta && o.frecuencia === 'Única' && o.moneda === moneda && o.cuotas === cuotas
    && o.fecha && dias(o.fecha, fecha) <= 1 && Math.abs(cuotaDe(o) - cuota) <= TOL) || null;
}

// ultimoSinHistoria: hasta ese mes, lo que ya terminó no se cargó a propósito (quedó en el Excel viejo).
export function comparar({ movs, consumos, tarjeta, mes, leido = null, ultimoSinHistoria = '2026-12' }) {
  const todas = consumos.filter((c) => c.tarjeta === tarjeta && c.mes === mes);
  const lineas = todas.filter((c) => c.clase === 'Consumo');
  const cargos = todas.filter((c) => c.clase === 'Cargo');
  const sinCobroOk = new Set(todas.filter((c) => c.clase === 'Sin cobro' && c.decision === 'Aceptado').map((c) => c.movimientoId));
  const propios = movs.filter((m) => m.tarjeta === tarjeta);
  const par = new Map(), usados = new Set();
  // Primero lo que el usuario vinculó a mano.
  for (const l of lineas) {
    const m = l.movimientoId && propios.find((x) => x.id === l.movimientoId);
    if (m && !usados.has(m.id)) { par.set(l.id, m); usados.add(m.id); }
  }
  const cand = [];
  for (const l of lineas) {
    if (par.has(l.id) || l.decision === 'Ignorado') continue;
    for (const m of propios) {
      if (usados.has(m.id)) continue;
      const p = puntaje(l, m, mes);
      if (p != null && p < MAX_PUNTAJE) cand.push({ p, l, m });
    }
  }
  cand.sort((a, b) => a.p - b.p);
  for (const { l, m } of cand) {
    if (par.has(l.id) || usados.has(m.id)) continue;
    par.set(l.id, m); usados.add(m.id);
  }
  const r = { ok: [], revisar: [], falta: [], terminadas: [], ignoradas: [], noVino: [], cargos };
  for (const l of lineas) {
    const m = par.get(l.id);
    if (m) {
      const difs = diferencias(l, m, mes);
      if (!difs.length || l.decision === 'Aceptado') r.ok.push({ l, m });
      else r.revisar.push({ l, m, difs, cambio: Object.assign({}, ...difs.filter((d) => !d.manual).map((d) => d.cambio)) });
    } else if (l.decision === 'Ignorado') r.ignoradas.push({ l });
    else if (l.cuota >= l.cuotas && ymIndex(mes) <= ymIndex(ultimoSinHistoria)) r.terminadas.push({ l });
    else r.falta.push({ l, otra: enOtraTarjeta(movs, tarjeta, { fecha: l.fecha, moneda: l.moneda, cuota: l.importe, cuotas: l.cuotas }),
      // Mismo comercio, día e importe más de una vez: puede ser un cobro repetido.
      iguales: l.cuotas === 1 ? lineas.filter((o) => o.cuotas === 1 && o.comercio === l.comercio && o.fecha === l.fecha && o.importe === l.importe && o.moneda === l.moneda).length : 1 });
  }
  for (const m of propios) {
    if (usados.has(m.id) || sinCobroOk.has(m.id) || !isActive(m)) continue;
    // Los débitos que vinieron del Excel tienen como primer resumen el de la migración: se comparan igual.
    const viejo = m.frecuencia === 'Mensual' && m.origen === 'Migración' && !(m.hasta && ymIndex(mes) > ymIndex(m.hasta));
    if (!cuotaDelMes(m, mes) && !viejo) continue;
    // Comprado después del cierre de este resumen: la primera cuota va en el siguiente.
    const tarde = m.frecuencia === 'Única' && leido?.cierre && m.fecha > leido.cierre && (!leido.proxCierre || m.fecha <= leido.proxCierre);
    r.noVino.push({ m, cambio: tarde ? { primerResumen: ymAdd(mes, 1) } : null, otra: m.frecuencia === 'Única' ? enOtraTarjeta(movs, tarjeta, { fecha: m.fecha, moneda: m.moneda, cuota: cuotaDe(m), cuotas: m.cuotas }) : null });
  }
  r.pendientes = r.revisar.length + r.falta.length + r.noVino.length;
  r.sinTildar = r.ok.filter((x) => !x.m.conciliado);
  return r;
}

// Percepción de Ganancias sobre los consumos en dólares. Si el saldo en dólares se paga con dólares, el banco la devuelve
// en el resumen siguiente. Se reconoce por el número de resolución: importe positivo = percepción, negativo = devolución.
export const esPercepcionUsd = (l) => l.clase === 'Cargo' && l.moneda === 'ARS' && /\bRG\W*(4815|5463|5617)\b/i.test(l.comercio);

// Compara la devolución de este resumen con la percepción del anterior. null = no hay nada que controlar.
// estado: igual, distinta, falta, pesificado (no corresponde devolución) o sinDato (no se leyó el resumen anterior).
export function controlDevolucion({ consumos, tarjeta, mes, leidoAntes = false, pesificadoAntes = false }) {
  const antes = ymAdd(mes, -1);
  const ls = consumos.filter((l) => l.tarjeta === tarjeta && esPercepcionUsd(l));
  const suma = (ym, signo) => cent(ls.reduce((t, l) => (l.mes === ym && Math.sign(l.importe) === signo ? t + Math.abs(l.importe) : t), 0));
  const esperada = suma(antes, 1), devuelta = suma(mes, -1);
  if (!esperada && !devuelta) return null;
  let estado = 'igual';
  if (!esperada && !leidoAntes) estado = 'sinDato';
  else if (!devuelta) estado = pesificadoAntes ? 'pesificado' : 'falta';
  else if (Math.abs(esperada - devuelta) > TOL_CUOTA) estado = 'distinta';
  return { estado, antes, esperada, devuelta, aviso: estado === 'falta' || estado === 'distinta' };
}

// Gasto nuevo a partir de un consumo del resumen.
export function movDesde(l) {
  const mp = /^MERPAGO\s*\*/i.test(l.comercio);
  const nombre = l.comercio.replace(/^MERPAGO\s*\*\s*/i, '').trim().toUpperCase();
  return {
    fecha: l.fecha, tarjeta: l.tarjeta, comercio: mp ? `MERCADOPAGO ${nombre}` : nombre,
    detalle: l.titular !== 'Titular' ? `${l.titular.toUpperCase()}: ` : '', categoria: '',
    tipo: l.importe < 0 ? 'Reintegro' : 'Compra', frecuencia: 'Única', moneda: l.moneda, monto: cent(l.importe * l.cuotas), cuotas: l.cuotas,
    primerResumen: ymAdd(l.mes, -(l.cuota - 1)), conciliado: true, estado: 'Activo', notas: '', adicional: l.titular,
  };
}

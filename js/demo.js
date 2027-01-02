// Datos de ejemplo inventados, para probar la app sin conectar Google.
import { isoToSerial, ymAdd, currentResumen } from './model.js';

export function demoData() {
  const cur = currentResumen();
  const cards = [
    ['T01', 'Visa Banco Uno 1111', 'Visa', 'Banco Uno', '1111', '', 24, 5, '#1565C0', '', true, 1],
    ['T02', 'Master Banco Uno 2222', 'Master', 'Banco Uno', '2222', '', 24, 5, '#E65100', '', true, 2],
    ['T03', 'Visa Banco Dos 3333', 'Visa', 'Banco Dos', '3333', 'Flor 4444', 20, 2, '#6A1B9A', '', true, 3],
    ['T04', 'Master Banco Tres 5555', 'Master', 'Banco Tres', '5555', '', 27, 8, '#00838F', '', true, 4],
  ];
  const n = (k) => cards[k][1];
  let id = 0;
  const mov = (fecha, card, comercio, detalle, cat, monto, cuotas, offset, extra = {}) => [
    `D${String(++id).padStart(3, '0')}`, fecha ? isoToSerial(fecha) : '', n(card), comercio, detalle, cat,
    extra.tipo || 'Compra', extra.frec || 'Única', extra.moneda || 'ARS', monto, cuotas, ymAdd(cur, offset),
    !!extra.conc, 'Ejemplo', extra.estado || 'Activo', '', new Date().toISOString(), extra.adic || 'Titular',
  ];
  const movs = [
    mov('2026-07-12', 0, 'TIENDA ELECTRO', 'Heladera', 'Hogar', 1800000, 12, -5),
    mov('2026-10-03', 0, 'MERCADOPAGO', 'Auriculares', 'Tecnología', 240000, 6, -2),
    mov('2026-11-20', 0, 'SUPERMERCADO CENTRAL', 'Compra mensual', 'Supermercado y alimentos', 185000, 3, 0),
    mov('2026-12-02', 0, 'RESTAURANTE PUERTO', 'Cena', 'Salidas y comida', 62000, 1, 0),
    mov('', 0, 'STREAMING PLUS', 'Suscripción mensual', 'Suscripciones digitales', 9.99, 1, 0, { tipo: 'Débito automático', frec: 'Mensual', moneda: 'USD' }),
    mov('', 0, 'TELEFONÍA', 'Plan familiar', 'Celular e internet', 98000, 1, 0, { tipo: 'Débito automático', frec: 'Mensual' }),
    mov('2026-09-15', 1, 'NEUMÁTICOS SUR', '4 cubiertas', 'Auto', 920000, 6, -3),
    mov('2026-11-28', 1, 'FARMACIA NORTE', 'Medicamentos', 'Salud', 45000, 1, 0, { conc: true }),
    mov('2026-12-05', 1, 'LIBRERÍA', 'Útiles', 'Educación', 38000, 3, 0),
    mov('', 1, 'NUBE 2TB', 'Almacenamiento anual', 'Suscripciones digitales', 99.99, 1, 2, { tipo: 'Débito automático', frec: 'Anual', moneda: 'USD' }),
    mov('', 1, 'SEGUROS DEL SUR', 'Seguro auto', 'Seguros', 135000, 1, 0, { tipo: 'Débito automático', frec: 'Mensual' }),
    mov('2026-06-10', 2, 'MUEBLERÍA', 'Escritorio', 'Hogar', 650000, 12, -6),
    mov('2026-12-01', 2, 'AEROLÍNEA', 'Pasajes', 'Viajes', 420, 1, 0, { moneda: 'USD' }),
    mov('2026-11-10', 2, 'TIENDA ONLINE', 'Devolución zapatillas', 'Ropa', -60000, 1, 0, { tipo: 'Reintegro' }),
    mov('', 2, 'CLUB SOCIAL', 'Cuota', 'Clubes y deportes', 52000, 1, 0, { tipo: 'Débito automático', frec: 'Mensual' }),
    mov('2026-12-04', 2, 'PERFUMERÍA', 'FLOR: Crema', 'Salud', 48000, 3, 0, { adic: 'Flor' }),
    mov('2026-12-10', 3, 'JUGUETERÍA', 'Regalo de Navidad', 'Regalos', 156000, 6, 0),
    mov('2026-10-22', 3, 'GIMNASIO', 'Bicicleta fija', 'Clubes y deportes', 1200000, 9, -2),
  ];
  const cots = [
    ['USD', 'Oficial', 1600, 1650, ''], ['USD', 'Blue', 1685, 1705, ''], ['USD', 'Tarjeta', 2080, 2145, ''],
    ['USD', 'Bolsa', 1649, 1672, ''], ['USD', 'Contado con liquidación', 1756, 1760, ''],
  ];
  const cats = [['Supermercado y alimentos', '🛒', '#43A047'], ['Salidas y comida', '🍔', '#FB8C00'], ['Hogar', '🏠', '#8D6E63'],
    ['Tecnología', '💻', '#1E88E5'], ['Celular e internet', '📡', '#00ACC1'], ['Auto', '🚗', '#546E7A'], ['Salud', '🩺', '#E53935'],
    ['Seguros', '🛡️', '#5E35B1'], ['Suscripciones digitales', '🎬', '#D81B60'], ['Clubes y deportes', '🏋️', '#7CB342'],
    ['Regalos', '🎁', '#F4511E'], ['Ropa', '👕', '#AB47BC'], ['Educación', '📚', '#3949AB'], ['Viajes', '✈️', '#039BE5'],
    ['Cargos bancarios', '🏦', '#757575'], ['Otros', '•', '#9E9E9E']];
  // Resumen de ejemplo para la comparación: uno coincide, uno no da, uno falta y uno no vino.
  const t = n(0);
  const leidos = [[t, cur, `${ymAdd(cur, -1)}-24`, `${cur}-05`, `${cur}-24`, `${ymAdd(cur, 1)}-05`, 345000, 9.99, '', 'OK', '']];
  const cons = (k, fecha, comercio, cuota, cuotas, moneda, importe, clase = 'Consumo', mes = cur) => [`c${k}`, t, mes, fecha, comercio, cuota, cuotas, moneda, importe, 'Titular', '', clase, '', '', ''];
  const consumos = [
    cons(1, '2026-07-12', 'TIENDA ELECTRO', 6, 12, 'ARS', 150000), cons(2, '2026-10-03', 'MERPAGO*AURICULARES', 3, 6, 'ARS', 40000),
    cons(3, '2026-11-20', 'SUPERMERCADO CENTRAL', 1, 6, 'ARS', 61666.67), cons(4, '2026-12-01', 'MERPAGO*PINTURERIA', 1, 3, 'ARS', 21000),
    cons(5, '2026-12-02', 'STREAMING PLUS', 1, 1, 'USD', 9.99),
    // Percepción en dólares: la del mes anterior vuelve en este resumen; la de este, en el siguiente.
    cons(6, `${ymAdd(cur, -2)}-24`, 'PERCEP.AFIP RG 4815 30%', 1, 1, 'ARS', 4200, 'Cargo', ymAdd(cur, -1)),
    cons(7, `${ymAdd(cur, -1)}-04`, 'DEV PER RG 4815 30%', 1, 1, 'ARS', -4200, 'Cargo'),
    cons(8, `${ymAdd(cur, -1)}-24`, 'PERCEP.AFIP RG 4815 30%', 1, 1, 'ARS', 4600, 'Cargo'),
  ];
  // Las tildes de ejemplo son del mes en curso.
  const concs = movs.filter((m) => m[12]).map((m) => [`${m[0]}|${cur}`, m[0], cur, m[2], m[3], '']);
  return { concs, leidos, consumos, movs, cards, resumenes: [], reclamos: [], cots, cats, adics: [['Flor', '#C2185B']], atajos: [], subs: [],
    backup: [[new Date(Date.now() - 6 * 3600000).toISOString(), '12', 'https://drive.google.com/drive/my-drive', '', '']] };
}

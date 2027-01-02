/**
 * Gastos TC: backup automático de la planilla.
 *
 * Cada día, entre las 4 y las 5, guarda una copia completa en la carpeta "Backups Gastos TC" de tu Drive.
 * Conserva las copias de los últimos 30 días con backup y, de antes, una por mes.
 *
 * Va en un archivo aparte del proyecto de Apps Script de la planilla: no reemplaza nada de lo que ya haya.
 * Para activarlo se ejecuta una sola vez la función activarBackup.
 */
const BACKUP_CFG = {
  carpeta: 'Backups Gastos TC',
  prefijo: 'Backup Gastos TC ',
  hoja: 'Backup',
  hora: 4,
  dias: 30,
};

/** Ejecutar una vez: programa el backup diario y hace la primera copia. Repetirlo no duplica nada. */
function activarBackup() {
  backupNoEsCopia_();
  backupBorrarActivadores_();
  ScriptApp.newTrigger('backupDiario').timeBased().everyDays(1).atHour(BACKUP_CFG.hora)
    .inTimezone(SpreadsheetApp.getActive().getSpreadsheetTimeZone()).create();
  backupDiario();
}

/** Para dejar de hacer backups. No borra las copias que ya están. */
function desactivarBackup() {
  backupBorrarActivadores_();
}

/** La ejecuta Google todos los días. También se puede ejecutar a mano para tener una copia en el momento. */
function backupDiario() {
  backupNoEsCopia_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Ya hay un backup en curso.');
  try {
    const ss = SpreadsheetApp.getActive();
    const ahora = new Date();
    let carpeta;
    try {
      SpreadsheetApp.flush();
      carpeta = backupCarpeta_();
      const nombre = BACKUP_CFG.prefijo + Utilities.formatDate(ahora, ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd HH.mm');
      const copia = DriveApp.getFileById(ss.getId()).makeCopy(nombre, carpeta);
      // La marca identifica las copias hechas por este script: la limpieza solo toca esas.
      copia.setDescription(backupMarca_(ss.getId()));
      const hojas = SpreadsheetApp.openById(copia.getId()).getSheets().length;
      if (hojas !== ss.getSheets().length) throw new Error('La copia quedó incompleta.');
    } catch (e) {
      backupAnotar_({ intento: ahora, error: String((e && e.message) || e) });
      throw e; // así Google también registra la falla
    }
    // Primero se anota que la copia está hecha; si falla la limpieza, el backup igual vale.
    backupAnotar_({ ultimo: ahora, intento: ahora, carpeta: carpeta.getUrl(), error: '' });
    backupAnotar_({ cantidad: backupLimpiar_(carpeta, ss.getId()) });
    console.log('Backup hecho en la carpeta "' + BACKUP_CFG.carpeta + '": ' + carpeta.getUrl());
  } finally {
    lock.releaseLock();
  }
}

// ---------- internas ----------
function backupMarca_(id) { return 'Backup automático de Gastos TC [' + id + ']'; }

// Fecha "AAAA-MM-DD" si el nombre es exactamente el que pone este script; si no, ''.
function backupFecha_(nombre) {
  const n = String(nombre);
  if (n.indexOf(BACKUP_CFG.prefijo) !== 0) return '';
  const m = n.slice(BACKUP_CFG.prefijo.length).match(/^(\d{4}-\d{2}-\d{2}) \d{2}\.\d{2}$/);
  return m ? m[1] : '';
}

// Las copias llevan este mismo script adentro: en una copia no se hace nada.
function backupNoEsCopia_() {
  if (backupFecha_(SpreadsheetApp.getActive().getName())) {
    throw new Error('Esta planilla es una copia de backup. El backup se activa solo en la planilla original.');
  }
}

function backupBorrarActivadores_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'backupDiario') ScriptApp.deleteTrigger(t);
  });
}

// La carpeta se recuerda por su ID: se puede mover o renombrar. Si se borró, se crea otra.
function backupCarpeta_() {
  const props = PropertiesService.getDocumentProperties();
  const id = props.getProperty('backupCarpetaId');
  if (id) {
    try {
      const c = DriveApp.getFolderById(id);
      if (!c.isTrashed()) return c;
    } catch (e) { /* ya no existe */ }
  }
  const nueva = DriveApp.createFolder(BACKUP_CFG.carpeta);
  props.setProperty('backupCarpetaId', nueva.getId());
  return nueva;
}

// Qué copias sobran. lista = [{id, fecha: 'AAAA-MM-DD', nombre}]. Quedan todas las de los últimos
// 30 días con backup y, de antes, la primera de cada mes.
function backupSobrantes_(lista) {
  const dias = Array.from(new Set(lista.map(function (x) { return x.fecha; }))).sort().reverse();
  const recientes = new Set(dias.slice(0, BACKUP_CFG.dias));
  const meses = new Set();
  return lista.slice().sort(function (a, b) { return a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0; }).filter(function (x) {
    const mes = x.fecha.slice(0, 7);
    const primera = !meses.has(mes);
    meses.add(mes);
    return !primera && !recientes.has(x.fecha);
  });
}

// Manda a la papelera las copias que sobran y devuelve cuántas quedan. Solo mira esta carpeta, y de ahí solo
// las que tienen el nombre y la marca de este script. Una copia renombrada no se borra nunca.
function backupLimpiar_(carpeta, idOriginal) {
  const lista = [];
  const it = carpeta.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    const fecha = backupFecha_(f.getName());
    if (!fecha || f.isTrashed() || f.getId() === idOriginal || f.getDescription() !== backupMarca_(idOriginal)) continue;
    lista.push({ id: f.getId(), fecha: fecha, nombre: f.getName(), archivo: f });
  }
  const sobran = backupSobrantes_(lista);
  sobran.forEach(function (x) { x.archivo.setTrashed(true); });
  return lista.length - sobran.length;
}

// Anota el resultado en la hoja oculta "Backup", que la app lee para mostrar la fecha y avisar.
function backupAnotar_(d) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(BACKUP_CFG.hoja);
  if (!sh) {
    const activa = ss.getActiveSheet();
    sh = ss.insertSheet(BACKUP_CFG.hoja, ss.getSheets().length);
    sh.getRange('A1:E1').setValues([['Último backup', 'Copias guardadas', 'Carpeta', 'Último intento', 'Error']]);
    sh.getRange('A2:E2').setNumberFormat('@'); // texto, para que la fecha quede igual
    if (activa) ss.setActiveSheet(activa);
    sh.hideSheet();
  }
  const col = { ultimo: 1, cantidad: 2, carpeta: 3, intento: 4, error: 5 };
  Object.keys(d).forEach(function (k) {
    const v = d[k];
    sh.getRange(2, col[k]).setValue(v instanceof Date ? v.toISOString() : String(v));
  });
  SpreadsheetApp.flush();
}

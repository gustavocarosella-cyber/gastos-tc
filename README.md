# Gastos TC

App instalable (PWA) para llevar los gastos de tarjetas de crédito. Funciona en Windows y Android desde el navegador
y guarda todo en una planilla de Google Sheets, que se puede seguir editando a mano.

## Cómo funciona

- **Planilla = base de datos.** La app lee y escribe las hojas `Movimientos`, `Tarjetas`, `Resúmenes`, `Reclamos`,
  `Cotizaciones` y `Categorías`. La hoja `Vista TC` arma la vista por bloques con fórmulas.
- **Sincronización.** Al abrir, al volver a la app y cada 60 segundos se relee la planilla. Los cambios hechos en la app
  se suben enseguida; sin conexión quedan en cola y se suben después.
- **Filas cargadas a mano.** Si agregás una fila en `Movimientos` sin ID, la app le asigna uno y completa el primer resumen.
- **Resúmenes** se identifican por el mes de vencimiento (`AAAA-MM`). Una compra de `N` cuotas cae en los resúmenes
  `Primer resumen` … `Primer resumen + N - 1`.
- **Comparar resúmenes.** Las hojas `Resúmenes leídos` y `Consumos leídos` guardan lo que dice cada resumen del banco. La app los
  compara con lo cargado (`js/conciliar.js`), y cada corrección se confirma a mano. Las fechas de cierre y vencimiento de esas
  hojas mandan sobre los días habituales de la tarjeta.
  También controla que la percepción en dólares (RG 4815) de un resumen vuelva en el siguiente, como fila de clase `Cargo` con
  importe negativo, y avisa si no vino o no da igual. No cambia los totales de gastos.
- **Conciliado.** La hoja `Conciliaciones` tiene una fila por gasto y mes controlado (`Clave` = `ID|AAAA-MM`): si la fila está, ese mes está
  tildado. Un gasto se puede tildar solo en los meses en que se cobra. La columna `Conciliado` de `Movimientos` es de versiones anteriores y no se usa.
- **Dólares.** Los consumos en USD se guardan en USD. El total en pesos usa el dólar oficial, salvo que marques el resumen
  como pesificado (se usa la cotización tarjeta o el monto real, y se muestra el sobrecosto).

## Backup automático

`apps-script/backup.gs` se agrega como archivo aparte en Extensiones › Apps Script de la planilla y se activa ejecutando una vez
`activarBackup`. Cada día copia la planilla completa a la carpeta "Backups Gastos TC" de Drive, conserva los últimos 30 días y una
copia por mes, y anota el resultado en la hoja oculta `Backup`. La app lee esa hoja para mostrar la fecha y avisar si se atrasa.

## Publicación

Son archivos estáticos: cualquier hosting HTTPS sirve (GitHub Pages, Netlify, Cloudflare Pages).

## Credenciales de Google

1. En https://console.cloud.google.com crear un proyecto y habilitar **Google Sheets API**.
2. **Pantalla de consentimiento de OAuth**: tipo Externo, en modo de prueba, y agregar tu cuenta como usuario de prueba.
3. **Credenciales › Crear ID de cliente de OAuth › Aplicación web**, con el origen JavaScript autorizado igual a la URL
   donde se publica la app (por ejemplo `https://usuario.github.io`).
4. Abrir la app con `?client=<CLIENT_ID>&sheet=<ID_DE_LA_PLANILLA>` una vez en cada dispositivo, o pegarlos en la pantalla inicial.

## Desarrollo

No necesita compilación: `python3 -m http.server` y abrir `http://localhost:8000`.

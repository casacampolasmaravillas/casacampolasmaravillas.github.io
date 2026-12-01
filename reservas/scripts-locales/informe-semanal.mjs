// Informe semanal de reservas directas (solo LECTURA y solo TOTALES: nunca nombres, teléfonos, correos ni DNI).
// Uso (desde reservas/):  node scripts-locales/informe-semanal.mjs [días]   (por defecto, los últimos 7 días)
// Visitas y origen de las visitas: Cloudflare → Web Analytics. Cotizaciones: Workers → reservas-casacampo → Logs (ruta /api/cotizar).
import { execSync } from 'node:child_process';
const dias = Number(process.argv[2] || 7);
const desde = new Date(Date.now() - dias * 864e5).toISOString();
const hoy = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
// La consulta va en una sola línea y entre comillas dobles (solo usa comillas simples adentro).
const consulta = sql => JSON.parse(execSync(`npx.cmd wrangler d1 execute reservas --remote --json --command "${sql.replace(/\s+/g, ' ')}"`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;
const q = `SELECT
  (SELECT COUNT(*) FROM reservas WHERE origen = 'web' AND creada >= '${desde}') solicitudes,
  (SELECT COUNT(*) FROM reservas WHERE origen = 'web' AND creada >= '${desde}' AND medio_pago = 'transferencia') por_transferencia,
  (SELECT COUNT(*) FROM reservas WHERE origen = 'web' AND comprobante_en >= '${desde}') comprobantes,
  (SELECT COUNT(*) FROM reservas WHERE origen = 'web' AND confirmada_en >= '${desde}') confirmadas,
  (SELECT COUNT(*) FROM reservas WHERE origen = 'web' AND creada >= '${desde}' AND estado = 'vencida' AND comprobante_en IS NULL) vencidas_sin_comprobante,
  (SELECT COUNT(*) FROM reservas WHERE origen = 'web' AND creada >= '${desde}' AND estado = 'cancelada') canceladas_o_rechazadas,
  (SELECT COUNT(*) FROM reservas WHERE origen = 'web' AND estado = 'pago_en_proceso' AND medio_pago = 'transferencia') transferencias_por_verificar,
  (SELECT COALESCE(SUM(noches), 0) FROM reservas WHERE origen = 'web' AND confirmada_en >= '${desde}') noches_vendidas,
  (SELECT COALESCE(SUM(total), 0) FROM reservas WHERE origen = 'web' AND confirmada_en >= '${desde}') facturacion_confirmada,
  (SELECT COALESCE(SUM(pagado), 0) FROM reservas WHERE origen = 'web' AND confirmada_en >= '${desde}') senas_cobradas,
  (SELECT COUNT(*) FROM reservas WHERE origen = 'web' AND estado = 'confirmada' AND ingreso >= '${hoy}') proximas_llegadas`;
const r = consulta(q)[0];
const $ = n => '$' + Number(n).toLocaleString('es-AR');
const conv = (a, b) => b ? Math.round(100 * a / b) + ' %' : '—';
console.log(`\nInforme de reservas directas · últimos ${dias} días (hasta ${hoy})\n`);
console.log(`Solicitudes iniciadas en la web ........ ${r.solicitudes} (por transferencia: ${r.por_transferencia})`);
console.log(`Comprobantes recibidos ................. ${r.comprobantes}  (${conv(r.comprobantes, r.solicitudes)} de las solicitudes)`);
console.log(`Reservas confirmadas ................... ${r.confirmadas}  (${conv(r.confirmadas, r.solicitudes)} de las solicitudes)`);
console.log(`Vencidas sin comprobante ............... ${r.vencidas_sin_comprobante}`);
console.log(`Canceladas o rechazadas ................ ${r.canceladas_o_rechazadas}`);
console.log(`Transferencias por verificar (ahora) ... ${r.transferencias_por_verificar}`);
console.log(`Noches vendidas ........................ ${r.noches_vendidas}`);
console.log(`Total de estadías confirmadas .......... ${$(r.facturacion_confirmada)} (señas cobradas: ${$(r.senas_cobradas)})`);
console.log(`Próximas llegadas confirmadas .......... ${r.proximas_llegadas}`);
console.log('\nCompletar a mano: visitas y sitios de origen (Cloudflare Web Analytics), búsquedas y clics (Search Console),');
console.log('cotizaciones (Workers → reservas-casacampo → Logs, ruta /api/cotizar) y cómo nos conoció cada huésped confirmado (preguntarlo por WhatsApp).');

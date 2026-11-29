// Pruebas DETERMINISTAS del flujo de transferencias, con RELOJ CONTROLADO y sin red.
// - Base de datos: SQLite en memoria (node:sqlite) con TODAS las migraciones reales, detrás de un adaptador con la interfaz de D1.
// - Reloj: Date reemplazado; el tiempo solo avanza cuando la prueba lo indica (60 min, 12 h, días).
// - Red simulada en el mismo proceso: casa.json, copia de Booking/Airbnb, iCal en vivo, Turnstile y Telegram. Nada sale a Internet.
// - Se ejercita el código real del Worker (fetch, scheduled y las acciones del panel). Reservas "web" (no de prueba), como en producción.
// - Tarifas: las de EJEMPLO del código (TARIFAS_INICIALES), no las de producción. Los precios reales se verifican contra producción.
// Uso (desde reservas/):  node pruebas/pruebas-reloj.mjs
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url)), RAIZ = path.join(AQUI, '..');
let fallas = 0, oks = 0;
const ok = (c, m) => { console.log((c ? '  OK  ' : '  MAL ') + m); c ? oks++ : fallas++; };

/* ---------- Reloj controlado ---------- */
const RealDate = Date;
let AHORA = RealDate.parse('2026-12-10T15:00:00.000Z');
class RelojDate extends RealDate { constructor(...a) { if (a.length === 0) super(AHORA); else super(...a); } static now() { return AHORA; } }
globalThis.Date = RelojDate;
const avanzar = ms => { AHORA += ms; };
const MIN = 60e3, HORA = 3600e3, DIA = 864e5;

/* ---------- D1 sobre SQLite en memoria ---------- */
const sqlite = new DatabaseSync(':memory:');
for (const f of fs.readdirSync(path.join(RAIZ, 'migrations')).filter(x => x.endsWith('.sql')).sort()) sqlite.exec(fs.readFileSync(path.join(RAIZ, 'migrations', f), 'utf8'));
const conv = p => p.map(x => x === undefined ? null : typeof x === 'boolean' ? (x ? 1 : 0) : x instanceof ArrayBuffer ? new Uint8Array(x) : x);
const plano = o => o ? { ...o } : null;
class Stmt {
  constructor(sql, params = []) { this.sql = sql; this.params = params; }
  bind(...p) { return new Stmt(this.sql, p); }
  async first() { return plano(sqlite.prepare(this.sql).get(...conv(this.params))); }
  async all() { return { results: sqlite.prepare(this.sql).all(...conv(this.params)).map(plano) }; }
  async run() { return this._run(); }
  _run() { const i = sqlite.prepare(this.sql).run(...conv(this.params)); return { meta: { changes: Number(i.changes) } }; }
  _batch() { return /^\s*select/i.test(this.sql) ? { results: sqlite.prepare(this.sql).all(...conv(this.params)).map(plano) } : this._run(); }
}
const DB = {
  prepare: sql => new Stmt(sql),
  async batch(stmts) { sqlite.exec('BEGIN'); try { const r = stmts.map(s => s._batch()); sqlite.exec('COMMIT'); return r; } catch (e) { sqlite.exec('ROLLBACK'); throw e; } }
};
const q = (sql, ...p) => plano(sqlite.prepare(sql).get(...p));

/* ---------- Red simulada ---------- */
const SITE = 'https://sitio.test', telegram = [];
const casa = JSON.parse(fs.readFileSync(path.join(RAIZ, '..', 'data', 'casa.json'), 'utf8'));
casa.ocupadas = [];
let ical = { booking: [], airbnb: [], fallar: [] };
const vcal = evs => ['BEGIN:VCALENDAR', ...evs.flatMap(e => ['BEGIN:VEVENT', `UID:${e.uid || Math.random()}@plataforma`, `DTSTART;VALUE=DATE:${e.desde.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${e.hasta.replace(/-/g, '')}`, `SUMMARY:${e.summary || 'Reserved'}`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
globalThis.fetch = async (url, o = {}) => {
  const u = String(url);
  if (u === SITE + '/data/casa.json') return new Response(JSON.stringify(casa));
  if (u === SITE + '/data/ocupadas-sync.json') return new Response(JSON.stringify({ actualizado: new Date().toISOString(), fuentes: { booking: { ok: true }, airbnb: { ok: true } }, ocupadas: [] }));
  if (u.startsWith('https://ical.test/')) { const n = u.split('/').pop(); return ical.fallar.includes(n) ? new Response('error', { status: 500 }) : new Response(vcal(ical[n])); }
  if (u.includes('/turnstile/v0/siteverify')) return new Response(JSON.stringify({ success: true, hostname: 'sitio.test' }));
  if (u.includes('api.telegram.org')) { telegram.push(JSON.parse(o.body).text); return new Response('{"ok":true}'); }
  throw new Error('Red no permitida en las pruebas: ' + u);
};

/* ---------- Worker real ---------- */
const worker = (await import('../src/index.js')).default;
const { apiAdminReservas } = await import('../src/automatico.js');
const { apiAdmin } = await import('../src/index.js');
const env = {
  DB, SITE_URL: SITE, ORIGENES_PERMITIDOS: SITE, ACCESO_SECRETO: 'secreto-de-acceso-para-pruebas-0123456789abcdef',
  MODO_RESERVA: 'instantanea', PAGOS_HABILITADOS: 'false', MP_MODO: 'prueba', CONFIRMACION_AUTOMATICA: 'false',
  TARIFAS_DINAMICAS: 'true', PROVEEDOR_DISPONIBILIDAD: 'ical', MODELO_CALENDARIO: 'manual', ANTICIPACION_MINIMA_HORAS: '24',
  RETENCION_TRANSFERENCIA_MINUTOS: '60', ICAL_URLS: 'booking https://ical.test/booking', AIRBNB_ICAL_URL: 'https://ical.test/airbnb',
  TELEGRAM_BOT_TOKEN: 'token-telegram', TELEGRAM_CHAT_ID: '1', TURNSTILE_SECRET: 'secreto-turnstile', TURNSTILE_HOSTNAMES: 'sitio.test', PANEL_URL: 'https://panel.test'
};
const tarifas = JSON.stringify((await import('../src/tarifas.js')).TARIFAS_INICIALES);
sqlite.prepare('INSERT INTO config (clave, valor, actualizada, por) VALUES (?, ?, ?, ?)').run('tarifas', tarifas, new Date().toISOString(), 'copia de producción');

const pendientes = [];
const ctx = { waitUntil: p => pendientes.push(p), passThroughOnException() { } };
const terminar = async () => { while (pendientes.length) await pendientes.shift(); };
const llamar = async (ruta, { metodo = 'GET', body, headers = {} } = {}) => {
  const r = await worker.fetch(new Request(SITE.replace('sitio', 'api') + ruta, { method: metodo, headers: { origin: SITE, ...headers }, body }), env, ctx);
  await terminar();
  const texto = await r.text(); let d = {}; try { d = JSON.parse(texto); } catch { }
  return { status: r.status, texto, ...d };
};
const cron = async () => { await worker.scheduled({ cron: '* * * * *' }, env, ctx); await terminar(); };
const admin = async (ruta, body) => {
  const r = await apiAdminReservas(new Request('https://panel.test' + ruta, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}), env, new URL('https://panel.test' + ruta), 'duenos@example.com')
    .catch(e => new Response(JSON.stringify({ error: e.codigo, mensaje: e.message }), { status: e.status || 500, headers: { 'content-type': 'application/json' } }));
  await terminar();
  const ct = r.headers.get('content-type') || '';
  return ct.includes('json') ? { status: r.status, ...(await r.json()) } : { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()), headers: r.headers };
};
let n = 0;
const reservar = (ingreso, salida, extra = {}) => llamar('/api/reservas', { metodo: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'clave-' + (++n).toString().padStart(16, '0') },
  body: JSON.stringify({ ingreso, salida, adultos: 8, menores: 2, nombre: 'Titular Prueba', telefono: '2664 1' + String(n).padStart(5, '0'), email: 't@example.com', acepto: true,
    mayor_edad: true, dni: String(30000000 + n * 7), medio_pago: 'transferencia', turnstile: 'ok', ...extra }) });
const png = (tam = 4000) => { const b = new Uint8Array(tam); for (let i = 0; i < tam; i++) b[i] = (i * 31 + n) & 255; b.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]); n++; return b; };
const subir = (acceso, buf = png(), tipo = 'image/png') => llamar('/api/mi-reserva/comprobante', { metodo: 'POST', headers: { 'x-acceso': acceso, 'content-type': tipo }, body: buf });
const mi = acceso => llamar('/api/mi-reserva', { headers: { 'x-acceso': acceso } });
const fila = numero => q('SELECT * FROM reservas WHERE numero = ?', numero);
const noches = numero => q('SELECT COUNT(*) n FROM noches n JOIN reservas r ON r.id = n.reserva_id WHERE r.numero = ?', numero).n;
const tgDesde = i => telegram.slice(i);

/* ===================== PRUEBAS ===================== */
console.log('\nR0) Cálculo de precios con las tarifas de ejemplo (cada noche por separado, mismo precio con transferencia)');
let r = await reservar('2027-01-12', '2027-01-14');
ok(r.status === 201 && r.total === 588000 && r.sena === 294000, `enero, 10 personas, 2 noches entre semana: ${r.total} (esperado $588.000: neto 282.143 / (1 − 0,5 × 6,6 % × 1,21), redondeado a $294.000 por noche)`);
let r2 = await reservar('2026-12-15', '2026-12-17');
ok(r2.status === 201 && r2.total === 424000, `diciembre, 10 personas, 2 noches: ${r2.total} (esperado $424.000; $212.000 por noche)`);

console.log('\nR1) Plazo inicial de 60 minutos para el comprobante');
const r1 = await reservar('2027-01-19', '2027-01-21');
ok(Date.parse(r1.vence_en) - Date.now() === 60 * MIN, 'vence exactamente 60 minutos después de la solicitud');
avanzar(59 * MIN); await cron();
ok(fila(r1.numero).estado === 'bloqueo' && noches(r1.numero) === 2, 'a los 59 min: sigue retenida');
avanzar(2 * MIN); await cron();
ok(fila(r1.numero).estado === 'vencida' && noches(r1.numero) === 0, 'a los 61 min sin comprobante: vence y libera las fechas');
let v = await mi(r1.acceso);
ok(v.subir_comprobante === 'tardio' && !v.contacto_anfitrion && !v.transferencia, 'después del plazo ya no se muestran el alias ni la subida normal (solo el envío tardío a revisión)');

console.log('\nR1b) Comprobante en el último minuto y justo después del plazo (lo decide el servidor)');
const rB = await reservar('2027-01-26', '2027-01-28');
avanzar(59 * MIN + 59e3); let a = await subir(rB.acceso);
ok(a.status === 200 && a.estado === 'pago_en_proceso', 'a los 59:59: comprobante aceptado dentro del plazo');
const rC = await reservar('2027-02-02', '2027-02-04');
avanzar(60 * MIN + 1000); a = await subir(rC.acceso);
ok(a.status === 200 && a.estado === 'vencida' && a.etapa === 'comprobante_tardio' && noches(rC.numero) === 0, 'a los 60:01 (sin pasar la tarea automática): vence primero; queda como pago tardío sin retener fechas');

console.log('\nR2) Comprobante recibido: 12 horas de protección y después, hasta la decisión del administrador');
const rP = await reservar('2027-02-23', '2027-02-25');
avanzar(30 * MIN); let t0 = telegram.length;
a = await subir(rP.acceso);
const recibido = Date.now();
ok(a.estado === 'pago_en_proceso' && a.etapa === 'comprobante_recibido' && !a.vence_en, 'comprobante recibido: «pendiente de verificación», sin vencimiento');
ok(Date.parse(fila(rP.numero).revision_limite) - recibido === 12 * HORA, 'protección registrada: exactamente 12 h desde el comprobante');
ok(tgDesde(t0).some(t => /COMPROBANTE DE TRANSFERENCIA RECIBIDO/.test(t)), 'aviso inmediato por Telegram');
avanzar(11 * HORA + 59 * MIN); t0 = telegram.length; await cron();
ok(fila(rP.numero).estado === 'pago_en_proceso' && noches(rP.numero) === 2 && !fila(rP.numero).alerta_revision_en && !tgDesde(t0).some(t => /12 H/.test(t) && t.includes(rP.numero)), 'a las 11:59 h: protegida y sin alerta');
avanzar(2 * MIN); t0 = telegram.length; await cron();
let f = fila(rP.numero);
ok(f.estado === 'pago_en_proceso' && noches(rP.numero) === 2 && f.excepcion === 'revision_demorada' && tgDesde(t0).filter(t => /PASARON 12 H/.test(t) && t.includes(rP.numero)).length === 1, 'a las 12:01 h: NO se libera; una alerta administrativa');
avanzar(3 * HORA); t0 = telegram.length; await cron();
ok(!tgDesde(t0).some(t => /12 H|SIGUE PENDIENTE/.test(t) && t.includes(rP.numero)), '3 h después: sin alertas repetidas');
avanzar(3 * HORA + MIN); t0 = telegram.length; await cron();
ok(tgDesde(t0).filter(t => /SIGUE PENDIENTE/.test(t) && t.includes(rP.numero)).length === 1, 'a las 6 h de la primera alerta: un recordatorio');
avanzar(30 * DIA); await cron();
v = await mi(rP.acceso);
ok(fila(rP.numero).estado === 'pago_en_proceso' && noches(rP.numero) === 2 && v.etapa === 'comprobante_recibido' && v.en_revision, '30 días después sin decisión: sigue protegida y el huésped la ve «en revisión»');
let otro = await reservar('2027-02-23', '2027-02-25');
ok(otro.status === 409, 'nadie más puede reservar esas fechas mientras tanto');

console.log('\nR3) Nunca se confirma solo por recibir una imagen');
f = fila(rP.numero);
const evs = sqlite.prepare('SELECT tipo FROM eventos WHERE reserva_id = ?').all(f.id).map(x => x.tipo);
ok(f.estado !== 'confirmada' && f.pagado === 0 && !f.acreditada_en && !evs.includes('reserva_confirmada') && q('SELECT COUNT(*) n FROM pagos WHERE reserva_id = ?', f.id).n === 0, 'con comprobante (y 30 días después): sin confirmación, sin pago registrado');
a = await subir(rP.acceso); a = await subir(rP.acceso);
ok(fila(rP.numero).estado === 'pago_en_proceso', 'varios comprobantes tampoco confirman');
a = await subir(rP.acceso); ok(a.status === 409 && a.error === 'demasiados_archivos', 'máximo 3 comprobantes por solicitud');
env.CONFIRMACION_AUTOMATICA = 'true'; a = await subir((await reservar('2027-03-02', '2027-03-04')).acceso); env.CONFIRMACION_AUTOMATICA = 'false';
ok(a.estado === 'pago_en_proceso', 'ni siquiera con la confirmación automática de Mercado Pago activada');
a = await admin(`/api/admin/reservas/${f.id}/confirmar`, {});
ok(a.status === 409 && fila(rP.numero).estado === 'pago_en_proceso', 'el botón genérico «Confirmar» tampoco la confirma sin verificar el importe');

console.log('\nR4) Verificación manual del administrador');
a = await admin(`/api/admin/reservas/${f.id}/verificar-transferencia`, { monto: f.sena });
f = fila(rP.numero);
ok(a.resultado === 'confirmada' && f.estado === 'confirmada' && f.confirmada_por === 'duenos@example.com' && f.monto_recibido === f.sena && f.saldo === f.total - f.sena, 'confirmada solo al indicar el importe visto en Naranja X (registra quién y cuánto)');
const [x1, x2] = await Promise.all([admin(`/api/admin/reservas/${f.id}/verificar-transferencia`, { monto: f.sena }), admin(`/api/admin/reservas/${f.id}/verificar-transferencia`, { monto: f.sena })]);
ok(x1.resultado === 'ya_confirmada' && x2.resultado === 'ya_confirmada' && q('SELECT COUNT(*) n FROM pagos WHERE reserva_id = ?', f.id).n === 1, 'confirmaciones repetidas: no duplican pagos ni avisos');
const rS = await reservar('2027-03-09', '2027-03-11'); await subir(rS.acceso); const fs1 = fila(rS.numero);
const dobles = await Promise.all([admin(`/api/admin/reservas/${fs1.id}/verificar-transferencia`, { monto: fs1.sena }), admin(`/api/admin/reservas/${fs1.id}/verificar-transferencia`, { monto: fs1.sena })]);
ok(dobles.filter(x => x.resultado === 'confirmada').length === 1 && q('SELECT COUNT(*) n FROM pagos WHERE reserva_id = ?', fs1.id).n === 1, 'dos confirmaciones simultáneas: una sola confirmación y un solo pago');
const acred = id => q("SELECT COUNT(*) n FROM eventos WHERE reserva_id = ? AND tipo = 'transferencia_acreditada'", id).n;
ok(acred(fs1.id) === 1, 'dos confirmaciones simultáneas: una única acreditación en el historial');
for (let k = 0; k < 5; k++) { // repetición con distintas combinaciones de importe: siempre una sola acreditación
  const rk = await reservar('2027-03-13', '2027-03-15'); // mismas fechas: cada repetición las libera al terminar if (rk.status !== 201) { ok(false, 'preparación de la repetición ' + k + ': ' + rk.status); continue; }
  await subir(rk.acceso); const fk = fila(rk.numero);
  const tres = await Promise.all([1, 2, 3].map(() => admin(`/api/admin/reservas/${fk.id}/verificar-transferencia`, { monto: fk.sena })));
  ok(tres.filter(x => x.resultado === 'confirmada').length === 1 && acred(fk.id) === 1 && q('SELECT COUNT(*) n FROM pagos WHERE reserva_id = ?', fk.id).n === 1, `tres confirmaciones simultáneas (repetición ${k + 1}): una confirmación, una acreditación, un pago`);
  sqlite.prepare("UPDATE reservas SET estado = 'cancelada' WHERE id = ?").run(fk.id); sqlite.prepare('DELETE FROM noches WHERE reserva_id = ?').run(fk.id); // libera las fechas para la siguiente repetición (solo en la base de prueba en memoria)
}

console.log('\nR5) Conflictos con Booking y Airbnb');
const conf = async (desde, hasta, ev, fallar = []) => {
  const rr = await reservar(desde, hasta); if (rr.status !== 201) console.log('  (reserva no creada', desde, rr.status, rr.mensaje, ')'); await subir(rr.acceso);
  ical = { booking: [], airbnb: [], fallar, ...ev };
  const res = await admin(`/api/admin/reservas/${fila(rr.numero).id}/verificar-transferencia`, { monto: fila(rr.numero).sena });
  ical = { booking: [], airbnb: [], fallar: [] };
  return { res, f: fila(rr.numero), rr };
};
let c = await conf('2027-03-16', '2027-03-18', { booking: [{ desde: '2027-03-17', hasta: '2027-03-19', summary: 'Reserved' }] });
ok(c.res.resultado === 'conflicto' && c.f.estado === 'pago_en_proceso' && c.f.excepcion === 'conflicto_otra_plataforma', 'reserva de Booking superpuesta: NO confirma, revisión manual');
c = await conf('2027-03-29', '2027-03-31', { airbnb: [{ desde: '2027-03-30', hasta: '2027-03-31', summary: 'Reserved' }] });
ok(c.res.resultado === 'conflicto' && c.f.estado === 'pago_en_proceso', 'reserva de Airbnb superpuesta: NO confirma');
c = await conf('2027-03-12', '2027-03-14', { booking: [{ desde: '2027-03-12', hasta: '2027-03-14', summary: 'CLOSED - Not available' }] });
ok(c.res.resultado === 'conflicto' && c.f.estado === 'pago_en_proceso', 'cierre ambiguo de Booking («CLOSED - Not available»): NO confirma');
c = await conf('2027-03-19', '2027-03-21', {}, ['booking']);
ok(c.res.resultado === 'disponibilidad_no_verificada' && c.f.estado === 'pago_en_proceso', 'Booking sin respuesta: NO confirma sin revisión manual');
a = await admin(`/api/admin/reservas/${c.f.id}/verificar-transferencia`, { monto: c.f.sena, forzar_disponibilidad: true });
ok(a.resultado === 'confirmada', 'con «ya revisé Booking y Airbnb» del administrador: confirma');
c = await conf('2027-02-09', '2027-02-11', { airbnb: [{ desde: '2027-02-09', hasta: '2027-02-11', summary: 'Airbnb (Not available)' }] });
ok(c.res.resultado === 'confirmada', 'Airbnb muestra nuestro propio bloqueo exportado (reflejo): no es conflicto');
// Conflicto que aparece DURANTE la retención: la tarea automática lo detecta sin esperar a la confirmación.
const rV = await reservar('2027-02-16', '2027-02-18'); await subir(rV.acceso);
ical.booking = [{ desde: '2027-02-16', hasta: '2027-02-17', summary: 'Reserved' }]; t0 = telegram.length;
avanzar(31 * MIN); await cron();
ok(fila(rV.numero).excepcion === 'conflicto_otra_plataforma' && fila(rV.numero).estado === 'pago_en_proceso' && tgDesde(t0).some(t => /pendiente/.test(t) && /booking/i.test(t)), 'reserva externa durante la retención: alerta inmediata, sin confirmar ni liberar');
ical.booking = [];
// La propia exportación iCal incluye la retención (para que Booking/Airbnb la lean con su demora habitual).
const icsTxt = (await llamar('/calendario-booking.ics')).texto;
ok(icsTxt.includes('DTSTART;VALUE=DATE:20270216'), 'la retención por transferencia se exporta en nuestro calendario iCal');

console.log('\nR6) Comprobantes y DNI nunca públicos');
const rD = await reservar('2027-03-26', '2027-03-28', { dni: '28.765.432' }); t0 = telegram.length;
a = await subir(rD.acceso); const fD = fila(rD.numero);
ok(fD.dni === '28765432', 'el DNI se guarda normalizado en la base privada');
const publicos = [JSON.stringify(rD), JSON.stringify(a), JSON.stringify(await mi(rD.acceso)), icsTxt, (await llamar('/api/ocupadas')).texto, (await llamar('/api/tarifas')).texto, ...tgDesde(t0), a.contacto_anfitrion.texto];
ok(publicos.every(s => !s.includes('28765432') && !s.includes('28.765.432')), 'el DNI no aparece en respuestas públicas, calendario, Telegram ni el mensaje de WhatsApp');
ok(!('dni' in a) && !('telefono' in a) && !('email' in a), 'la vista del huésped no devuelve DNI, teléfono ni correo');
const cid = q('SELECT id FROM comprobantes WHERE reserva_id = ?', fD.id).id;
for (const ruta of [`/api/admin/reservas/${fD.id}/comprobantes/${cid}`, `/api/comprobantes/${cid}`, `/api/mi-reserva/comprobante`]) {
  const x = await llamar(ruta); ok(x.status === 404 && !x.texto.includes('PNG'), `servidor público ${ruta}: no entrega la imagen (${x.status})`);
}
const x = await llamar('/api/mi-reserva/comprobante', { headers: { 'x-acceso': rD.acceso } }); ok(x.status === 404, 'ni siquiera con el enlace privado del huésped se puede descargar el comprobante');
const sinAccess = await apiAdmin(new Request(`https://panel.test/api/admin/reservas/${fD.id}/comprobantes/${cid}`), env, ctx, new URL(`https://panel.test/api/admin/reservas/${fD.id}/comprobantes/${cid}`));
ok(sinAccess.status === 401, 'panel sin identidad de Cloudflare Access: 401');
const img = await admin(`/api/admin/reservas/${fD.id}/comprobantes/${cid}`);
ok(img.status === 200 && img.bytes[0] === 0x89 && img.headers.get('cache-control').includes('no-store') && img.headers.get('content-security-policy').includes('sandbox'), 'solo el panel (con Access) muestra la imagen: sin caché y aislada');
const det = await admin(`/api/admin/reservas/${fD.id}`);
ok(det.reserva.dni === '28765432' && det.comprobantes.length === 1 && !('datos' in det.comprobantes[0]), 'el panel ve el DNI y la lista de comprobantes (la imagen se pide aparte)');

console.log('\nR7) Archivos inválidos');
const rI = await reservar('2027-03-23', '2027-03-25');
ok((await subir(rI.acceso, new TextEncoder().encode('<html>'.repeat(500)), 'image/png')).status === 415, 'HTML disfrazado de PNG: rechazado');
ok((await subir(rI.acceso, png(), 'image/svg+xml')).status === 415, 'SVG (podría contener código): rechazado');
ok((await subir(rI.acceso, png(1600000))).status === 413, 'más de 1,5 MB: rechazado');
ok((await subir(rI.acceso, png(100))).status === 415, 'archivo casi vacío: rechazado');
ok(fila(rI.numero).estado === 'bloqueo' && q('SELECT COUNT(*) n FROM comprobantes WHERE reserva_id = ?', fila(rI.numero).id).n === 0, 'nada se guarda si el archivo es inválido');

console.log('\nR9) «Dejar pendiente de revisión» (intervención administrativa)');
const mant = (id, body = { nota: 'me avisó que transfirió' }) => admin(`/api/admin/reservas/${id}/mantener-transferencia`, body);
const rech = (id, body) => admin(`/api/admin/reservas/${id}/rechazar-transferencia`, body);
const evDe = id => sqlite.prepare('SELECT tipo, detalle FROM eventos WHERE reserva_id = ? ORDER BY id').all(id).map(plano);
const m1 = await reservar('2027-01-19', '2027-01-21'); let fm = fila(m1.numero);
ok(m1.status === 201 && fm.estado === 'bloqueo', 'preparación: solicitud sin comprobante');
avanzar(20 * MIN); a = await mant(fm.id); const tMant = Date.now(); fm = fila(m1.numero);
ok(a.resultado === 'en_revision' && fm.estado === 'pago_en_proceso' && fm.vence_en === null && noches(m1.numero) === 2, 'dentro de los 60 min: pasa a revisión y las fechas quedan protegidas sin vencimiento');
ok(Date.parse(fm.revision_limite) - tMant === 12 * HORA && fm.alerta_revision_en === null, 'queda con el aviso de revisión a las 12 h');
const evM = evDe(fm.id).find(e => e.tipo === 'retenida_por_administrador');
ok(evM && JSON.parse(evM.detalle).por === 'duenos@example.com' && fm.pagado === 0 && fm.estado !== 'confirmada', 'registra quién lo hizo; no confirma ni registra pago');
avanzar(2 * HORA); await cron();
ok(fila(m1.numero).estado === 'pago_en_proceso' && noches(m1.numero) === 2, 'pasado el plazo original de 60 min: NO se libera');
avanzar(10 * HORA + MIN); t0 = telegram.length; await cron();
ok(fila(m1.numero).estado === 'pago_en_proceso' && noches(m1.numero) === 2 && tgDesde(t0).some(t => /PASARON 12 H/.test(t) && t.includes(m1.numero)), 'a las 12 h: alerta y sigue protegida');
a = await mant(fm.id); fm = fila(m1.numero);
ok(a.resultado === 'en_revision' && Date.parse(fm.revision_limite) - Date.now() === 12 * HORA && fm.alerta_revision_en === null, 'sobre una solicitud ya en revisión: renueva las 12 h y reinicia la alerta');
const m2 = await reservar('2027-02-02', '2027-02-04'); const fm2 = fila(m2.numero);
avanzar(61 * MIN); a = await mant(fm2.id);
ok(a.status === 409 && a.error === 'vencida' && fila(m2.numero).estado === 'bloqueo', 'con los 60 min vencidos: no la revive (409)');
await cron(); ok(fila(m2.numero).estado === 'vencida' && noches(m2.numero) === 0, 'y la tarea automática la libera como corresponde');
a = await mant(fila(rP.numero).id); ok(a.status === 409 && fila(rP.numero).estado === 'confirmada', 'sobre una reserva confirmada: rechazado (409), sin cambios');
a = await mant(fila(m2.numero).id); ok(a.status === 409, 'sobre una solicitud vencida: rechazado (409)');

console.log('\nR10) «Rechazar» por pago no acreditado');
const q1 = await reservar('2027-02-25', '2027-02-27'); let fq = fila(q1.numero);
ok(q1.status === 201 && fq.estado === 'bloqueo', 'preparación: solicitud sin comprobante');
a = await rech(fq.id, {}); ok(a.status === 400 && a.error === 'motivo' && fila(q1.numero).estado === 'bloqueo' && noches(q1.numero) === 2, 'sin motivo: 400 y la solicitud no cambia');
a = await rech(fq.id, { motivo: 'cualquiera' }); ok(a.status === 400 && fila(q1.numero).estado === 'bloqueo', 'motivo inválido: 400 y no cambia');
a = await rech(fq.id, { motivo: 'no_acreditada', nota: 'no ingresó' }); fq = fila(q1.numero);
ok(a.resultado === 'rechazada' && fq.estado === 'cancelada' && noches(q1.numero) === 0 && q('SELECT COUNT(*) n FROM devoluciones WHERE reserva_id = ?', fq.id).n === 0, 'no acreditada: cancelada, fechas liberadas, nada para devolver');
const evR = evDe(fq.id).filter(e => e.tipo === 'transferencia_rechazada');
ok(evR.length === 1 && JSON.parse(evR[0].detalle).motivo === 'no_acreditada' && JSON.parse(evR[0].detalle).por === 'duenos@example.com', 'registra motivo y quién rechazó');
v = await mi(q1.acceso); ok(v.estado === 'cancelada' && /No pudimos verificar tu transferencia/.test(v.estado_texto) && !v.subir_comprobante, 'el huésped ve el resultado y ya no puede subir comprobantes');
a = await rech(fq.id, { motivo: 'no_acreditada' }); ok(a.status === 409 && evDe(fq.id).filter(e => e.tipo === 'transferencia_rechazada').length === 1, 'rechazo repetido: 409, sin eventos duplicados');
otro = await reservar('2027-02-25', '2027-02-27'); ok(otro.status === 201, 'las fechas liberadas se pueden volver a reservar');
// Rechazo de una solicitud con comprobante y ya en alerta de 12 h
const q2 = await reservar('2027-03-05', '2027-03-07'); await subir(q2.acceso); avanzar(12 * HORA + MIN); await cron();
ok(fila(q2.numero).excepcion === 'revision_demorada', 'preparación: comprobante recibido y alerta de 12 h');
a = await rech(fila(q2.numero).id, { motivo: 'no_acreditada' });
ok(a.resultado === 'rechazada' && fila(q2.numero).estado === 'cancelada' && noches(q2.numero) === 0, 'con comprobante y en alerta: se rechaza y libera solo por decisión del administrador');
// Pago parcial verificado y luego rechazado: queda la devolución del importe recibido
const q3 = await reservar('2027-01-29', '2027-01-31'); await subir(q3.acceso); const fq3 = fila(q3.numero);
await admin(`/api/admin/reservas/${fq3.id}/verificar-transferencia`, { monto: 1000 });
a = await rech(fq3.id, { motivo: 'no_acreditada' });
ok(a.resultado === 'rechazada' && q('SELECT monto FROM devoluciones WHERE reserva_id = ?', fq3.id).monto === 1000, 'si se había verificado un pago parcial, queda la devolución de ese importe');
a = await rech(fila(rP.numero).id, { motivo: 'no_acreditada' }); ok(a.status === 409 && fila(rP.numero).estado === 'confirmada' && noches(rP.numero) === 2, 'una reserva confirmada no se puede rechazar por esta vía');
// Dos rechazos simultáneos
const q4 = await reservar('2027-01-14', '2027-01-16'); const fq4 = fila(q4.numero);
const dosR = await Promise.all([rech(fq4.id, { motivo: 'no_acreditada' }), rech(fq4.id, { motivo: 'no_acreditada' })]);
ok(dosR.filter(x => x.resultado === 'rechazada').length === 1 && evDe(fq4.id).filter(e => e.tipo === 'transferencia_rechazada').length === 1, 'dos rechazos simultáneos: uno solo se aplica');
// «Dejar pendiente» y «Rechazar» a la vez: el resultado final es coherente (nunca protegida y cancelada a la vez)
const q5 = await reservar('2027-03-07', '2027-03-09'); const fq5 = fila(q5.numero);
await Promise.all([mant(fq5.id), rech(fq5.id, { motivo: 'no_acreditada' })]); const f5 = fila(q5.numero);
ok((f5.estado === 'cancelada' && noches(q5.numero) === 0) || (f5.estado === 'pago_en_proceso' && noches(q5.numero) === 2), `mantener y rechazar simultáneos: estado coherente (${f5.estado}, ${noches(q5.numero)} noches)`);

// Confirmar y rechazar a la vez (dos pestañas del panel): si gana la confirmación, sus noches NO se borran.
const q6 = await reservar('2027-02-11', '2027-02-13'); await subir(q6.acceso); const fq6 = fila(q6.numero);
const [cf6, rj6] = await Promise.all([admin(`/api/admin/reservas/${fq6.id}/verificar-transferencia`, { monto: fq6.sena }), rech(fq6.id, { motivo: 'no_acreditada' })]);
const f6 = fila(q6.numero);
ok((f6.estado === 'confirmada' && noches(q6.numero) === 2 && rj6.status === 409) || (f6.estado === 'cancelada' && noches(q6.numero) === 0 && cf6.resultado !== 'confirmada'), `confirmar y rechazar simultáneos: nunca una reserva confirmada sin noches (${f6.estado}, ${noches(q6.numero)} noches, rechazo ${rj6.status || rj6.resultado})`);

console.log('\nR8) Reservas y bloqueos existentes intactos');
const antes = JSON.stringify(sqlite.prepare("SELECT id, estado, total, sena, saldo, pagado FROM reservas WHERE estado = 'confirmada' ORDER BY id").all());
avanzar(2 * DIA); await cron(); await cron();
ok(JSON.stringify(sqlite.prepare("SELECT id, estado, total, sena, saldo, pagado FROM reservas WHERE estado = 'confirmada' ORDER BY id").all()) === antes, 'la tarea automática no modifica reservas confirmadas ni sus importes');

console.log(`\n${oks} OK, ${fallas} fallas`);
globalThis.Date = RealDate;
process.exit(fallas ? 1 : 0);

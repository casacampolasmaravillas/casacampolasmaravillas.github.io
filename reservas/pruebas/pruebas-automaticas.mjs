// Pruebas de la RESERVA AUTOMÁTICA (Fase 1) contra servicios SIMULADOS: Mercado Pago, Turnstile, Telegram, iCal,
// Cloudflare Access y un gestor de canales con la API de Smoobu. Se corre en varios ESCENARIOS (ver correr-todo.mjs):
//   produccion          configuración real de producción (todo apagado)
//   ical                sin gestor de canales: jamás confirma solo, aunque esté autorizado
//   smoobu              gestor verificado: recorrido automático completo, fallas y conflictos
//   smoobu_sin_verificar gestor conectado pero sin comprobar que cierra Booking/Airbnb: no confirma solo
//   aislamiento         las reservas de prueba nunca tocan el gestor real ni los calendarios
import crypto from 'node:crypto';
const BASE = process.env.BASE || 'http://127.0.0.1:8787', PANEL = process.env.PANEL || 'http://127.0.0.1:8788', MP = 'http://127.0.0.1:8790';
const CLAVE = process.env.CLAVE, SECRETO = process.env.SECRETO, ESC = process.env.ESCENARIO || 'smoobu';
const WEBHOOK_TOKEN = 'token-webhook-gestor-simulado-0123456789abcdef';
let fallas = 0;
const ok = (c, m) => { console.log((c ? '  OK  ' : '  MAL ') + m); if (!c) fallas++; };
const esperar = ms => new Promise(r => setTimeout(r, ms));
const j = r => r.json();
const fecha = d => new Date(Date.parse('2027-04-01') + d * 864e5).toISOString().slice(0, 10);
// CURSOR_INICIAL fija el desfase para reproducir una corrida exacta (por defecto, al azar entre 0 y 39).
let cursor = process.env.CURSOR_INICIAL ? Number(process.env.CURSOR_INICIAL) : Math.floor(Math.random() * 40);
console.log('cursor inicial de fechas: ' + cursor);
const fechas = (n = 2) => { const a = fecha(cursor), b = fecha(cursor + n); cursor += n + 1; return [a, b]; };
const contacto = { nombre: 'Lucía Prueba', telefono: '2664 333444', email: 'lucia@example.com', acepto: true, mayor_edad: true };
// Cada reserva con un titular distinto (DNI y teléfono), salvo que la prueba indique otro: así no choca el límite de una transferencia en curso por titular.
const titularAzar = () => ({ dni: String(20000000 + crypto.randomInt(0, 29999999)), telefono: '2664 ' + crypto.randomInt(100000, 999999) });

// --- Access simulado para el panel ---
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
await fetch(MP + '/__control/jwks', { method: 'POST', body: JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }) });
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const ahoraS = Math.floor(Date.now() / 1000);
const h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' }), p = b64({ iss: 'https://equipo-prueba.cloudflareaccess.com', aud: ['aud-de-prueba'], email: 'duenos@example.com', iat: ahoraS, nbf: ahoraS, exp: ahoraS + 7200 });
const TOKEN = `${h}.${p}.${crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url')}`;
const admin = (ruta, body) => fetch(PANEL + ruta, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': TOKEN }, body: body ? JSON.stringify(body) : undefined }).then(async r => ({ status: r.status, ...(await j(r)) }));

// --- helpers ---
const reservar = async ([ingreso, salida], { medio = 'mercadopago', venceSeg, turnstile = 'ok', conClave = true, clave = crypto.randomUUID(), extra = {} } = {}) => {
  const r = await fetch(BASE + '/api/reservas', { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': clave, ...(conClave ? { 'x-clave-pruebas': CLAVE } : {}) },
    body: JSON.stringify({ ingreso, salida, adultos: 2, menores: 1, ...contacto, ...titularAzar(), medio_pago: medio, turnstile, ...(venceSeg ? { vence_en_segundos: venceSeg } : {}), ...extra }) });
  return { status: r.status, ...(await j(r)) };
};
const mi = async acceso => { const r = await fetch(BASE + '/api/mi-reserva', { headers: { 'x-acceso': acceso } }); return { status: r.status, ...(await j(r)) }; };
const det = numero => fetch(`${BASE}/api/pruebas/reservas/${numero}`, { headers: { 'x-clave-pruebas': CLAVE } }).then(j);
const mpEstado = (order_id, c) => fetch(MP + '/__control/estado', { method: 'POST', body: JSON.stringify({ order_id, ...c }) }).then(j);
const mpResumen = () => fetch(MP + '/__control/resumen').then(j);
const cron = async () => { const r = await fetch(BASE + '/__scheduled?cron=*/5+*+*+*+*'); await r.text(); }; // devuelve cuando la tarea programada terminó
// Espera la SEÑAL de fin del procesamiento en segundo plano de los avisos de Mercado Pago (no un tiempo fijo); falla si no termina en 30 s.
const avisosListos = async () => { for (let i = 0; i < 300; i++) { const p = await fetch(BASE + '/api/pruebas/avisos-pendientes', { headers: { 'x-clave-pruebas': CLAVE } }).then(r => r.json()); if (p.n === 0) return; await esperar(100); } throw new Error('un aviso de Mercado Pago no terminó de procesarse en 30 s'); };
const webhook = async orderId => {
  const reqId = crypto.randomUUID(), ts = Math.floor(Date.now() / 1000);
  const firma = crypto.createHmac('sha256', SECRETO).update(`id:${orderId};request-id:${reqId};ts:${ts};`).digest('hex');
  await fetch(`${BASE}/api/webhooks/mercadopago?data.id=${orderId}&type=order`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-request-id': reqId, 'x-signature': `ts=${ts},v1=${firma}` }, body: JSON.stringify({ type: 'order', data: { id: orderId } }) });
  // Mercado Pago recibe 200 al instante y el servidor procesa el aviso en segundo plano: se espera la SEÑAL de fin
  // (el aviso quedó procesado), no un tiempo fijo. Si no termina en 30 s, la prueba falla en voz alta.
  await avisosListos();
};
const APROBADO = { status: 'processed', status_detail: 'accredited', pago: { status: 'processed', status_detail: 'accredited' } };
const RECHAZADO = { status: 'action_required', status_detail: 'waiting_retry', pago: { status: 'failed', status_detail: 'rejected_by_issuer', paid_amount: '0.00' } };
const PENDIENTE = { status: 'processing', status_detail: 'in_process', pago: { status: 'processing', status_detail: 'in_process' } };
const pagar = async (numero, estado) => { const d = await det(numero); await mpEstado(d.mp_order_id, estado); await webhook(d.mp_order_id); return det(numero); };
const sm = c => fetch(MP + '/__control/smoobu', { method: 'POST', body: JSON.stringify(c || {}) }).then(j);
const smDe = async numero => (await sm()).reservas.filter(b => String(b.notice || '').includes(numero));
const telegram = async () => (await (await fetch(MP + '/__control/telegram')).json()).mensajes.map(m => m.text);
const nuevosTg = async desde => (await telegram()).slice(desde);
const icalCtl = c => fetch(MP + '/__control/ical', { method: 'POST', body: JSON.stringify({ booking: [], airbnb: [], fallar: [], ...c }) });
const cotizar = ([ingreso, salida], conClave) => fetch(BASE + '/api/cotizar', { method: 'POST', headers: { 'content-type': 'application/json', ...(conClave ? { 'x-clave-pruebas': CLAVE } : {}) }, body: JSON.stringify({ ingreso, salida, adultos: 2 }) }).then(j);
const ics = async () => (await fetch(`${BASE}/calendario-booking.ics`)).text();
const enIcs = (t, [a]) => t.includes(`DTSTART;VALUE=DATE:${a.replace(/-/g, '')}`);
// Modelo manual: los dueños marcan los dos bloqueos y confirman en forma definitiva desde el panel.
const confirmarFinal = numero => det(numero); // la confirmación es automática

await icalCtl({}); await sm({ reset: true });
console.log(`Escenario: ${ESC}`);

/* ---------------- comunes a todos los escenarios ---------------- */
console.log('\n0) Entrada, seguridad y enlace privado');
let F = fechas(3);
let r = await reservar(F, { turnstile: 'malo' }); ok(r.status === 403 && r.error === 'verificacion_fallida', 'Turnstile inválido: 403');
r = await reservar(F, { extra: { email: '' } }); ok(r.status === 400 && r.error === 'email_invalido', 'sin correo (para el comprobante): 400');
r = await reservar(F, { extra: { acepto: false } }); ok(r.status === 400, 'sin aceptar condiciones: 400');
let s = await fetch(BASE + '/api/reservas', { method: 'POST', headers: { 'content-type': 'application/json', 'x-clave-pruebas': CLAVE }, body: '{}' }); ok(s.status === 400, 'sin Idempotency-Key: 400');
r = await mi('x'.repeat(43)); ok(r.status === 404, 'enlace privado inventado: 404');
r = await mi('corto'); ok(r.status === 404, 'enlace mal formado: 404');

if (ESC === 'produccion') {
  console.log('\n1) Configuración de producción: reservas en línea SOLO por transferencia; cobros con tarjeta y confirmación automática apagados');
  const salud = await j(await fetch(BASE + '/api/salud'));
  ok(salud.modo_reserva === 'instantanea' && salud.pagos_habilitados === false && salud.confirmacion_automatica === false && salud.modo_mercado_pago === 'prueba', 'reservas en línea; cobros con tarjeta, Mercado Pago productivo y confirmación automática apagados');
  const saludP = await j(await fetch(BASE + '/api/salud', { headers: { 'x-clave-pruebas': CLAVE } }));
  ok(saludP.modo_reserva === 'instantanea', 'con la clave de pruebas, la web privada usa el recorrido automático');
  r = await reservar(F, { conClave: false }); ok(r.status === 403 && r.error === 'no_habilitado' && /Mercado Pago/.test(r.mensaje), 'reserva pública con tarjeta: rechazada (403, Mercado Pago no habilitado)');
  const T0 = fechas(3); let rt = await reservar(T0, { conClave: false, medio: 'transferencia' });
  ok(rt.status === 201 && !rt.prueba && rt.etapa === 'transferencia_pendiente' && rt.transferencia && rt.transferencia.alias === 'gonzalobiassi1' && !rt.pago, 'reserva pública por transferencia: habilitada (solicitud pendiente, alias de Naranja X, sin Mercado Pago)');
  let dt = await det(rt.numero); ok(dt.origen === 'web' && dt.noches_retenidas === 3 && dt.estado === 'bloqueo', 'la solicitud real retiene las fechas mientras se espera el comprobante');
  r = await reservar(F); ok(r.status === 201, 'preparación: reserva de prueba con tarjeta');
  ok(r.status === 201 && /^CC-\d{6}-[A-Z0-9]{4}$/.test(r.numero) && r.acceso && r.pago && r.pago.checkout_url, `reserva de prueba: número ${r.numero}, enlace privado y botón de pago`);
  // Configuración autorizada: confirmación automática SOLO para reservas de prueba (proveedor simulado); para huéspedes reales, apagada.
  const tg0 = (await telegram()).length;
  let d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'confirmada' && d.confirmada_por === 'automatica' && d.noches_retenidas === d.noches, 'reserva de PRUEBA: seña verificada → CONFIRMADA automáticamente');
  ok((await nuevosTg(tg0)).some(t => /NUEVA RESERVA CONFIRMADA/.test(t) && /PRUEBA/.test(t) && t.includes(r.numero) && /Lucía Prueba/.test(t) && /ACCIÓN NECESARIA/.test(t)), 'Telegram: NUEVA RESERVA CONFIRMADA (marcada como PRUEBA) con la acción de bloquear');
  ok((await reservar(F)).status === 409, 'una reserva confirmada no se puede volver a tomar desde la web');
  const v = await mi(r.acceso); ok(v.estado === 'confirmada' && v.confirmacion && v.prueba === true && v.contacto_anfitrion, 'el huésped ve la confirmación, el comprobante y recién ahí el WhatsApp');
  ok(salud.confirmacion_automatica === false, 'para huéspedes reales la confirmación automática sigue apagada');
  const clave = crypto.randomUUID(), G = fechas(3);
  const tres = await Promise.all([1, 2, 3].map(() => reservar(G, { clave })));
  ok(tres.every(x => x.status === 200 || x.status === 201) && new Set(tres.map(x => x.numero)).size === 1, `misma reserva enviada 3 veces a la vez: una sola reserva (${tres.map(x => x.status).join(', ')})`);
  const otras = await Promise.all([1, 2, 3].map(() => reservar(G)));
  ok(otras.every(x => x.status === 409), '3 personas distintas por las mismas fechas ya retenidas: todas 409');

  console.log('\n2) Pruebas obligatorias: liberación de fechas y reintentos');
  // a) Vuelta desde Mercado Pago con el enlace privado (aunque se pague en otro navegador o en incógnito)
  F = fechas(3); r = await reservar(F);
  const idOrdenR = (await det(r.numero)).mp_order_id;
  const ordenR = (await mpResumen()).ordenes.find(o => o.id === idOrdenR);
  const aVuelta = new URL(ordenR.success_url).searchParams.get('a');
  ok(aVuelta === r.acceso && /reserva\.html\?n=CC-/.test(ordenR.success_url), 'la vuelta desde Mercado Pago lleva el número y el enlace privado (sirve en otra ventana o navegador)');
  ok((await mi(aVuelta)).numero === r.numero, 'con ese enlace, reserva.html recupera la reserva');
  // b) Pago rechazado → retención acortada → fechas disponibles otra vez
  d = await pagar(r.numero, RECHAZADO);
  const restan = (Date.parse(d.vence_en) - Date.now()) / 1000;
  ok(d.estado === 'pendiente_pago' && restan <= 5, `rechazado: la retención se acorta a ${Math.max(0, Math.round(restan))} s (en producción, 5 min para reintentar con otra tarjeta)`);
  await esperar(5500); await cron(); d = await det(r.numero);
  ok(d.estado === 'vencida' && d.noches_retenidas === 0, 'si no reintenta: orden cancelada en Mercado Pago y noches liberadas');
  ok((await cotizar(F, true)).disponible === true, 'las fechas quedan disponibles nuevamente');
  let r2 = await reservar(F); ok(r2.status === 201 && r2.numero !== r.numero, 'segundo intento sobre las fechas liberadas: reserva nueva sin problema');
  d = await pagar(r2.numero, APROBADO); d = await confirmarFinal(r2.numero);
  ok(d.estado === 'confirmada' && (await mi(r2.acceso)).confirmacion, 'y con APRO + bloqueos se confirma, con comprobante');
  // c) Pago pendiente → respeta la retención y la libera al vencer
  F = fechas(3); r = await reservar(F, { venceSeg: 8 });
  const venceIni = (await det(r.numero)).vence_en;
  d = await pagar(r.numero, PENDIENTE);
  ok(d.estado === 'pago_en_proceso' && d.vence_en === venceIni && d.noches_retenidas === d.noches, 'pendiente: retención temporal sin extensiones');
  ok((await reservar(F)).status === 409, 'mientras está pendiente, nadie más puede tomar esas fechas');
  await esperar(8500); await cron(); d = await det(r.numero);
  ok(d.estado === 'vencida' && d.noches_retenidas === 0 && !(await mi(r.acceso)).confirmacion, 'al vencer con el pago pendiente: fechas liberadas y NUNCA «confirmada» sin pago aprobado');
  ok((await cotizar(F, true)).disponible === true, 'las fechas vuelven a estar disponibles');
  // d) Error técnico: falla la creación de la orden en Mercado Pago → no queda un bloqueo permanente
  await fetch(MP + '/__control/config', { method: 'POST', body: JSON.stringify({ fallarOrdenes: 1 }) });
  F = fechas(3); r = await reservar(F, { venceSeg: 6 });
  ok(r.status === 201 && r.pago && r.pago.generar === true, 'sin orden de pago por un error técnico: el huésped ve «Pagar» para reintentar');
  await esperar(6500); await cron(); d = await det(r.numero);
  ok(d.estado === 'vencida' && d.noches_retenidas === 0, 'error técnico: la retención vence sola, sin bloqueo permanente');
  // e) El huésped libera sus fechas desde el enlace privado
  F = fechas(3); r = await reservar(F);
  let lib = await fetch(BASE + '/api/mi-reserva/cancelar', { method: 'POST', headers: { 'x-acceso': r.acceso } }); let lv = await lib.json();
  d = await det(r.numero);
  ok(lib.status === 200 && lv.estado === 'cancelada' && d.noches_retenidas === 0, '«Liberar las fechas»: reserva sin efecto y noches libres al instante');
  ok((await mpResumen()).ordenes.find(o => o.id === d.mp_order_id).status === 'canceled', 'la orden de Mercado Pago quedó cancelada (no se puede pagar después)');
  ok((await reservar(F)).status === 201, 'las fechas liberadas se pueden reservar de nuevo');
  r = await reservar(fechas(3)); await pagar(r.numero, APROBADO);
  lib = await fetch(BASE + '/api/mi-reserva/cancelar', { method: 'POST', headers: { 'x-acceso': r.acceso } });
  ok(lib.status === 409, 'una reserva con seña acreditada no se puede liberar desde el enlace');
  console.log('\n3) WhatsApp del anfitrión solo con la reserva pagada y confirmada; ayuda sin exponerlo');
  F = fechas(3); r = await reservar(F);
  let vv = await mi(r.acceso);
  ok(vv.contacto_anfitrion === null && !JSON.stringify(vv).includes('5492664546558'), 'antes de pagar: el servidor NO entrega el WhatsApp del anfitrión');
  await pagar(r.numero, PENDIENTE); vv = await mi(r.acceso);
  ok(vv.contacto_anfitrion === null, 'con el pago pendiente: tampoco');
  await pagar(r.numero, APROBADO); vv = await mi(r.acceso);
  await confirmarFinal(r.numero); vv = await mi(r.acceso);
  ok(vv.estado === 'confirmada' && vv.contacto_anfitrion && /^\d{10,15}$/.test(vv.contacto_anfitrion.whatsapp), 'confirmada con la seña acreditada: recién ahí se entrega el contacto del anfitrión');
  ok(vv.confirmacion.sena_acreditada === vv.sena && vv.horarios && vv.horarios.ingreso && vv.confirmacion.zona && vv.confirmacion.mapa && !vv.confirmacion.direccion && vv.confirmacion.coordenadas, 'comprobante: seña acreditada, horarios, zona, mapa y ubicación confirmada (sin calle no verificada)');
  const ayuda = (body, h = {}) => fetch(BASE + '/api/ayuda', { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify({ turnstile: 'ok', ...body }) }).then(async x => ({ status: x.status, ...(await x.json()) }));
  let t0 = (await telegram()).length;
  let ay = await ayuda({ nombre: 'Ana', contacto: 'ana@example.com', mensaje: 'Consulta' });
  ok(ay.status === 200, 'ayuda pública abierta con el sitio en modo en línea (canal del huésped antes de pagar)');
  ay = await ayuda({ nombre: 'Ana', contacto: 'ana@example.com', mensaje: 'No puedo completar el pago' }, { 'x-clave-pruebas': CLAVE });
  ok(ay.status === 200 && (await nuevosTg(t0)).some(t => /🆘/.test(t) && /No puedo completar el pago/.test(t) && /ana@example.com/.test(t)), '«Necesito ayuda»: la consulta llega a los dueños por Telegram con el contacto del visitante');
  t0 = (await telegram()).length;
  ay = await ayuda({ nombre: 'Lucía', contacto: '2664 333444', mensaje: 'Duda sobre mi reserva', numero: 'CC-999999-ZZZZ' }, { 'x-acceso': r.acceso });
  ok(ay.status === 200 && (await nuevosTg(t0)).some(t => t.includes(r.numero) && !t.includes('CC-999999-ZZZZ')), 'con el enlace privado se puede pedir ayuda; el número de reserva lo pone el servidor (no el navegador)');
  ay = await ayuda({ nombre: 'A', contacto: 'x', mensaje: '' }, { 'x-clave-pruebas': CLAVE }); ok(ay.status === 400, 'ayuda con datos incompletos: 400');
  ay = await ayuda({ nombre: 'Ana', contacto: 'ana@example.com', mensaje: 'Hola hola', turnstile: 'malo' }, { 'x-clave-pruebas': CLAVE }); ok(ay.status === 403, 'ayuda sin Turnstile válido: 403');

  console.log('\n4) Botón de arrepentimiento y credenciales separadas');
  const arr = (body, hh = {}) => fetch(BASE + '/api/arrepentimiento', { method: 'POST', headers: { 'content-type': 'application/json', 'x-clave-pruebas': CLAVE, ...hh }, body: JSON.stringify({ turnstile: 'ok', ...body }) }).then(async x => ({ status: x.status, ...(await x.json()) }));
  const consulta = (gestion, email) => fetch(BASE + '/api/arrepentimiento/consulta', { method: 'POST', headers: { 'content-type': 'application/json', 'x-clave-pruebas': CLAVE }, body: JSON.stringify({ gestion, email }) }).then(async x => ({ status: x.status, ...(await x.json()) }));
  let FA = fechas(3), rA = await reservar(FA); await pagar(rA.numero, APROBADO);
  let tgA = (await telegram()).length;
  let A = await arr({ nombre: 'Lucía Prueba', email: 'LUCIA@example.com', numero: rA.numero });
  ok(A.status === 201 && /^ARR-\d{6}-[A-Z0-9]{5}$/.test(A.gestion) && A.identificada && A.constancia.includes(A.gestion) && A.recibida, 'sin cuenta: número de gestión, fecha y hora y constancia al instante (reserva identificada por número + correo)');
  ok((await nuevosTg(tgA)).some(t => /BOTÓN DE ARREPENTIMIENTO/.test(t) && t.includes(A.gestion) && /corresponde aceptar/.test(t)), 'Telegram a los dueños con la evaluación orientativa (en plazo)');
  let B = await arr({ nombre: 'Otra Persona', email: 'otra@example.com', numero: rA.numero });
  ok(B.status === 201 && !B.identificada, 'datos que no coinciden con la reserva: se registra igual, como NO identificada (no se revoca nada)');
  ok((await arr({ nombre: 'X', email: 'mal' })).status === 400, 'correo inválido: 400');
  ok((await arr({ nombre: 'Ana', email: 'a@b.com', turnstile: 'malo' })).status === 403, 'sin Turnstile válido: 403');
  let lista = await admin('/api/admin/arrepentimientos');
  const itA = lista.arrepentimientos.find(x => x.gestion === A.gestion), itB = lista.arrepentimientos.find(x => x.gestion === B.gestion);
  ok(itA && itA.sugerencia === 'procedente' && itA.verificada === 1 && itB.sugerencia === 'sin_identificar', 'panel: trámites con evaluación «procedente» / «sin identificar»');
  let C = await consulta(A.gestion, 'lucia@example.com'); ok(C.status === 200 && C.estado === 'recibida' && !C.devolucion, 'el huésped consulta su gestión: en evaluación');
  ok((await consulta(A.gestion, 'otro@example.com')).status === 404, 'consulta con otro correo: no muestra nada');
  await fetch(MP + '/__control/config', { method: 'POST', body: JSON.stringify({ fallarReembolsos: 1 }) });
  let ac = await admin(`/api/admin/arrepentimientos/${itA.id}/aceptar`, {});
  let dA = await det(rA.numero);
  ok(ac.status === 200 && /^pendiente/.test(ac.devolucion) && dA.estado === 'cancelada' && dA.noches_retenidas === 0, 'aceptado: reserva revocada y fechas liberadas; Mercado Pago falló → devolución PENDIENTE');
  C = await consulta(A.gestion, 'lucia@example.com'); ok(C.estado === 'aceptada' && C.devolucion && C.devolucion.estado === 'en_curso' && C.respuesta, 'el huésped ve «aceptada» y la devolución EN CURSO (no realizada)');
  const dvA = (await admin('/api/admin/resumen')).devoluciones.find(x => x.numero === rA.numero);
  let ej = await admin(`/api/admin/devoluciones/${dvA.id}/ejecutar`, {}); ok(ej.status === 200, 'reintento seguro desde el panel: Mercado Pago confirma la devolución');
  C = await consulta(A.gestion, 'lucia@example.com'); ok(C.devolucion.estado === 'realizada', 'recién ahora figura «realizada»');
  let vA = await mi(rA.acceso); ok(vA.estado === 'cancelada' && vA.devolucion && vA.devolucion.estado === 'realizada' && !vA.contacto_anfitrion && /arrepentimiento/.test(vA.estado_texto), 'en su enlace privado: reserva revocada por arrepentimiento y devolución realizada');
  ok((await admin(`/api/admin/arrepentimientos/${itA.id}/aceptar`, {})).status === 409 && (await admin(`/api/admin/devoluciones/${dvA.id}/ejecutar`, {})).status === 409, 'aceptar o devolver dos veces: no se repite (sin devolución duplicada)');
  ok((await mpResumen()).ordenes.filter(o => o.id === dA.mp_order_id).length === 1, 'una sola orden en Mercado Pago para esa reserva');
  ok((await admin(`/api/admin/arrepentimientos/${itB.id}/rechazar`, { respuesta: 'No pudimos identificar una reserva a tu nombre con esos datos.' })).status === 200 && (await consulta(B.gestion, 'otra@example.com')).estado === 'rechazada', '«No procede» con respuesta visible para el solicitante');
  ok((await reservar(FA)).status === 201, 'las fechas revocadas vuelven a estar disponibles');
  for (const ruta of ['/api/pruebas/mp-produccion', '/api/pruebas/huella-clave', '/api/pruebas/turnstile']) ok((await fetch(BASE + ruta)).status === 404, `diagnóstico ${ruta} sin autorización: no accesible`);
  const dgp = await admin('/api/admin/diagnostico', {});
  ok(dgp.status === 200 && dgp.mercado_pago && 'token_cargado' in dgp.mercado_pago && dgp.turnstile && 'configurado' in dgp.turnstile, 'el diagnóstico sigue disponible para administradores desde el panel');
  const rE = await reservar(fechas(3)); const dE = await det(rE.numero);
  const en = await admin(`/api/admin/reservas/${dE.id}/enlace`, {});
  const tok = decodeURIComponent((en.enlace || '').split('#t=')[1] || '');
  ok(en.status === 200 && tok.length >= 40 && (await mi(tok)).numero === rE.numero && tok === rE.acceso, 'recuperación: el panel entrega el mismo enlace privado del huésped (para reenviarlo tras verificar identidad)');
  ok((await det(rE.numero)).eventos.includes('enlace_privado_entregado'), 'la entrega del enlace queda registrada en el historial');
  ok((await mi(rE.acceso.slice(0, -2) + 'AA')).status === 404 && (await fetch(BASE + '/api/mi-reserva?n=' + rE.numero)).status === 404, 'nadie accede a un comprobante con el número de reserva o un enlace alterado');
  const dp = await (await fetch(BASE + '/api/pruebas/mp-produccion', { headers: { 'x-clave-pruebas': CLAVE } })).json();
  ok((await admin('/api/admin/prueba-productiva', {})).status === 403, 'producción real: la prueba productiva está apagada (no se puede crear un cobro real)');
  ok(dp.token_cargado === false && dp.mp_modo === 'prueba' && dp.pagos_habilitados === false && !/APP_USR|TEST-/.test(JSON.stringify(dp)), 'producción: sin credenciales reales cargadas, cobros apagados y el diagnóstico no expone secretos');
  // f) Nada de esto toca los calendarios reales
  ok(!enIcs(await ics(), F), 'ninguna reserva de prueba aparece en los calendarios que importan Booking y Airbnb');
  ok((await cotizar(F, false)).disponible === true, 'para el público, las fechas de prueba nunca figuran ocupadas');
}

if (ESC === 'ical') {
  console.log('\n1) Sin gestor de canales (iCal en vivo)');
  F = fechas(3);
  r = await reservar(F); ok(r.status === 201, 'reserva iniciada con consulta en vivo a Booking y Airbnb');
  let d = await det(r.numero); ok(d.cm_proveedor === 'ical' && d.cm_estado === 'no_aplica', 'iCal no puede retener fechas en las plataformas (no_aplica)');
  const G = fechas(3); await icalCtl({ booking: [{ desde: G[0], hasta: G[1] }] });
  let r2 = await reservar(G); ok(r2.status === 409 && r2.error === 'no_disponible', 'fechas ocupadas en Booking (en vivo): 409, no se cobra');
  await icalCtl({ fallar: ['airbnb'] });
  r2 = await reservar(fechas(3)); ok(r2.status === 503 && r2.error === 'disponibilidad_no_verificada', 'Airbnb sin respuesta: 503 "no pudimos verificar", no se cobra');
  await icalCtl({});
  const tg0 = (await telegram()).length;
  d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'confirmada' && d.confirmada_por === 'automatica' && /^libre/.test(d.verificacion_vivo || '') && d.acreditada_en, 'seña verificada en Mercado Pago + calendarios revisados en vivo → CONFIRMADA automáticamente');
  const avisos = (await nuevosTg(tg0)).filter(t => /NUEVA RESERVA CONFIRMADA — CASA CAMPO LAS MARAVILLAS/.test(t) && t.includes(r.numero));
  ok(avisos.length === 1 && /ACCIÓN NECESARIA: bloquear inmediatamente estas fechas en Booking y Airbnb/.test(avisos[0]) && /Saldo al ingresar/.test(avisos[0]) && /No es necesario verificar el pago/.test(avisos[0]), 'Telegram inmediato: NUEVA RESERVA CONFIRMADA con datos, saldo y acción de bloqueo');
  ok(d.aviso_bloqueo_en, 'el aviso queda registrado como entregado');
  await webhook(d.mp_order_id); await cron();
  ok((await nuevosTg(tg0)).filter(t => /NUEVA RESERVA CONFIRMADA/.test(t) && t.includes(r.numero)).length === 1, 'webhook repetido y tarea automática: no se duplica el aviso ni la confirmación');
  let vm = await mi(r.acceso);
  ok(vm.estado === 'confirmada' && vm.confirmacion && vm.contacto_anfitrion && vm.confirmacion.saldo_al_ingresar === vm.saldo, 'el huésped ve «confirmada», comprobante definitivo y WhatsApp');
  const id = d.id;
  let a = await admin('/api/admin/resumen');
  ok(a.tareas_bloqueo.some(x => x.id === id && x.estado === 'confirmada'), 'panel: aparece como confirmada y en la tarea «Pendiente de bloquear fechas en Booking y Airbnb»');
  a = await admin(`/api/admin/reservas/${id}/bloqueo`, { canal: 'booking', hecho: true }); ok(a.status === 200 && a.booking && !a.airbnb, 'casilla de seguimiento «Ya bloqueé en Booking»');
  ok((await det(r.numero)).estado === 'confirmada', 'las casillas no cambian la confirmación');
  await admin(`/api/admin/reservas/${id}/bloqueo`, { canal: 'airbnb', hecho: true });
  a = await admin('/api/admin/resumen'); ok(!a.tareas_bloqueo.some(x => x.id === id), 'con las dos casillas, la tarea desaparece del resumen');
  console.log('\n2) Transferencia (sin gestor)');
  r = await reservar(fechas(3), { medio: 'transferencia' });
  a = await admin(`/api/admin/reservas/${(await det(r.numero)).id}/acreditar-transferencia`, { monto: r.sena });
  ok(a.status === 200 && a.resultado === 'confirmada', 'transferencia verificada por los dueños (con el importe) → confirmada');
  console.log('\n2b) Reflejo de nuestra propia exportación: no es conflicto');
  F = fechas(3); r = await reservar(F); await icalCtl({ airbnb: [{ desde: F[0], hasta: F[1], summary: 'Airbnb (Not available)' }] });
  let tg1 = (await telegram()).length; d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'confirmada' && /propio bloqueo/.test(d.verificacion_vivo || ''), 'Airbnb muestra como «no disponible» nuestras propias noches: se reconoce como reflejo y se confirma');
  ok((await nuevosTg(tg1)).some(t => /NUEVA RESERVA CONFIRMADA/.test(t) && /bloqueo importado desde nuestra web/.test(t)), 'el aviso lo aclara');
  await icalCtl({});
  console.log('\n2c) Conflicto real detectado justo antes de confirmar');
  F = fechas(3); r = await reservar(F); await icalCtl({ booking: [{ desde: F[0], hasta: F[1] }] });
  tg1 = (await telegram()).length; d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'conflicto' && d.noches_retenidas === 0 && d.devoluciones.length === 1, 'otra plataforma tomó las fechas: NO se confirma, se liberan las noches y queda la devolución del 100 %');
  ok((await nuevosTg(tg1)).some(t => /🚨/.test(t) && /CONFLICTO/.test(t)) && !(await nuevosTg(tg1)).some(t => /NUEVA RESERVA CONFIRMADA/.test(t) && t.includes(r.numero)), 'alerta urgente de conflicto (y ningún aviso de confirmación)');
  let vc = await mi(r.acceso); ok(vc.estado === 'conflicto' && vc.devolucion && vc.devolucion.estado === 'en_curso' && !!vc.contacto_anfitrion && !vc.confirmacion, 'el huésped ve que la devolución está EN CURSO (no realizada) y tiene WhatsApp (pago aprobado)');
  await fetch(MP + '/__control/config', { method: 'POST', body: JSON.stringify({ fallarReembolsos: 1 }) });
  a = await admin(`/api/admin/devoluciones/${d.devoluciones[0].id}/ejecutar`, {});
  ok(a.status === 502 && (await mi(r.acceso)).devolucion.estado === 'en_curso', 'Mercado Pago falla al devolver: NO se marca como realizada');
  a = await admin(`/api/admin/devoluciones/${d.devoluciones[0].id}/ejecutar`, {});
  ok(a.status === 200 && (await mi(r.acceso)).devolucion.estado === 'realizada', 'reintento: devolución ejecutada y verificada en Mercado Pago');
  await icalCtl({});
  console.log('\n2d) Conflicto reportado por los dueños después de confirmar');
  F = fechas(3); r = await reservar(F); d = await pagar(r.numero, APROBADO);
  a = await admin(`/api/admin/reservas/${d.id}/reportar-conflicto`, { nota: 'Booking ya tenía una reserva' });
  d = await det(r.numero);
  ok(a.status === 200 && d.estado === 'conflicto' && d.noches_retenidas === 0 && d.devoluciones.length === 1, '«Hay conflicto» sobre una confirmada: pasa a conflicto con devolución pendiente');
  console.log('\n2e) Calendario sin respuesta');
  F = fechas(3); r = await reservar(F); await icalCtl({ fallar: ['airbnb'] });
  tg1 = (await telegram()).length; d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'pago_verificado' && d.excepcion === 'disponibilidad_no_verificada' && d.noches_retenidas === d.noches, 'calendario caído durante la confirmación: NO se confirma, el pago queda en revisión y las fechas siguen retenidas');
  ok((await nuevosTg(tg1)).some(t => /URGENTE/.test(t) && /no se pudo verificar la disponibilidad/.test(t)) && !(await nuevosTg(tg1)).some(t => /NUEVA RESERVA CONFIRMADA/.test(t) && t.includes(r.numero)), 'alerta URGENTE por Telegram (y ningún aviso de confirmación)');
  let vr = await mi(r.acceso); ok(vr.estado === 'pago_verificado' && !vr.confirmacion && !!vr.contacto_anfitrion, 'el huésped ve «verificación final en curso», sin comprobante definitivo; WhatsApp habilitado por el pago aprobado');
  await icalCtl({});
  a = await admin(`/api/admin/reservas/${d.id}/confirmar`, {}); ok(a.status === 200 && a.resultado === 'confirmada', 'después de revisar, los dueños la confirman desde el panel');
  await icalCtl({ fallar: ['airbnb'] });
  tg1 = (await telegram()).length;
  a = await reservar(fechas(3)); const b2 = await reservar(fechas(3));
  const alertas = (await nuevosTg(tg1)).filter(t => /No se pudieron consultar los calendarios/.test(t));
  ok(a.status === 503 && b2.status === 503 && alertas.length <= 1, 'reservas nuevas detenidas mientras falla (503) y aviso a los dueños sin repetir');
  await icalCtl({});
  console.log('\n2e2) Ocupación ambigua de Booking: revisión, sin devolución');
  F = fechas(3); r = await reservar(F); await icalCtl({ booking: [{ desde: F[0], hasta: F[1], summary: 'CLOSED - Not available' }] });
  tg1 = (await telegram()).length; d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'pago_verificado' && d.excepcion === 'ocupacion_ambigua' && d.devoluciones.length === 0 && d.noches_retenidas === d.noches, 'cierre de Booking sin datos: no se confirma, NO se crea devolución y las fechas siguen retenidas');
  ok((await nuevosTg(tg1)).some(t => /URGENTE/.test(t) && /sin indicar si es una reserva/.test(t)), 'alerta urgente para revisar');
  await icalCtl({});
  console.log('\n2h) Bloqueos manuales desde el panel');
  const B1 = fechas(3), B2 = fechas(2), B3 = fechas(4);
  let bq = await admin('/api/admin/bloqueos', { desde: B1[0], hasta: B1[1], origen: 'booking', nota: 'Reserva Booking 123' });
  ok(bq.status === 200 && bq.bloqueo && bq.bloqueo.origen === 'booking', 'bloqueo manual por Booking');
  ok((await cotizar(B1, false)).disponible === false && (await cotizar(B1, true)).disponible === false, 'las fechas quedan ocupadas al instante: presupuesto público y de prueba');
  ok((await reservar(B1)).status === 409, 'no se pueden reservar por la web');
  const ocup = await (await fetch(BASE + '/api/ocupadas')).json();
  ok(ocup.ocupadas.some(b => b.desde <= B1[0] && b.hasta >= B1[1]) && !JSON.stringify(ocup).includes('123'), 'el calendario de la web las recibe (solo fechas, sin datos)');
  const rep2 = await admin('/api/admin/bloqueos', { desde: B1[0], hasta: B1[1], origen: 'booking' });
  ok(rep2.status === 200 && rep2.repetido && rep2.bloqueo.id === bq.bloqueo.id, 'doble toque: no se duplica');
  const sup = await admin('/api/admin/bloqueos', { desde: B1[0], hasta: B1[1], origen: 'airbnb' });
  ok(sup.status === 409 && sup.error === 'ya_bloqueado', 'otro bloqueo sobre las mismas noches: rechazado');
  const dobles = await Promise.all([1, 2, 3].map(i => admin('/api/admin/bloqueos', { desde: B3[0], hasta: B3[1], origen: i === 1 ? 'airbnb' : 'personal' })));
  ok(dobles.filter(x => x.status === 200 && !x.repetido).length === 1, 'tres bloqueos simultáneos sobre las mismas fechas: queda uno solo');
  let bp = await admin('/api/admin/bloqueos', { desde: B2[0], hasta: B2[1], origen: 'personal' });
  ok(bp.status === 200 && (await cotizar(B2, false)).disponible === false, 'bloqueo personal');
  let ex = await ics();
  ok(enIcs(await (await fetch(BASE + '/calendario-airbnb.ics')).text(), B1) && !enIcs(await (await fetch(BASE + '/calendario-booking.ics')).text(), B1), 'el bloqueo de Booking se exporta a Airbnb, no de vuelta a Booking');
  // reserva confirmada de la web en esas fechas: advertencia clara
  F = fechas(3); r = await reservar(F); await pagar(r.numero, APROBADO);
  let w = await admin('/api/admin/bloqueos', { desde: F[0], hasta: F[1], origen: 'airbnb' });
  ok(w.status === 409 && w.error === 'reserva_existente' && w.mensaje.includes(r.numero), 'fechas con una reserva directa confirmada: advertencia clara con el número');
  w = await admin('/api/admin/bloqueos', { desde: F[0], hasta: F[1], origen: 'airbnb', forzar: true });
  ok(w.status === 200 && w.advertencia, 'solo se bloquea si se confirma la advertencia (queda registrado)');
  // la reserva externa aparece después por iCal
  await icalCtl({ booking: [{ desde: B1[0], hasta: B1[1], summary: 'CLOSED - Not available' }] });
  await cron(); await cron();
  let lst = await admin('/api/admin/bloqueos');
  ok(lst.activos.some(b => b.id === bq.bloqueo.id) && (await cotizar(B1, true)).disponible === false && (await reservar(B1)).status === 409, 'iCal importa la misma reserva: sin conflictos falsos y el bloqueo sigue');
  await icalCtl({});
  await cron();
  ok((await admin('/api/admin/bloqueos')).activos.some(b => b.id === bq.bloqueo.id), 'si iCal deja de mostrarla, el bloqueo manual NO se borra solo');
  // editar
  const nuevoDesde = fecha(Math.round((Date.parse(B2[0]) - Date.parse('2027-04-01')) / 864e5) - 1);
  let ed = await admin(`/api/admin/bloqueos/${bp.bloqueo.id}`, { desde: nuevoDesde, hasta: B2[1] });
  ok(ed.status === 200 && ed.bloqueo.desde === nuevoDesde, 'editar fechas de un bloqueo');
  ed = await admin(`/api/admin/bloqueos/${bp.bloqueo.id}`, { desde: B1[0], hasta: B1[1] });
  ok(ed.status === 409 && (await admin('/api/admin/bloqueos')).activos.find(b => b.id === bp.bloqueo.id).desde === nuevoDesde, 'editar sobre otro bloqueo: rechazado sin cambiar nada');
  // liberar
  await icalCtl({ booking: [{ desde: B1[0], hasta: B1[1] }] });
  let lb = await admin(`/api/admin/bloqueos/${bq.bloqueo.id}/liberar`, {});
  ok(lb.status === 200 && lb.vista_previa && lb.siguen_ocupadas_por.some(s => /booking/i.test(s)), 'liberar: primero muestra qué más ocupa esas fechas (Booking en vivo)');
  ok((await admin('/api/admin/bloqueos')).activos.some(b => b.id === bq.bloqueo.id), 'sin confirmar, no se libera');
  lb = await admin(`/api/admin/bloqueos/${bq.bloqueo.id}/liberar`, { confirmado: true, motivo: 'cancelada en Booking' });
  ok(lb.status === 200 && lb.liberado, 'liberado con confirmación');
  ok((await reservar(B1)).status === 409, 'si la plataforma todavía la muestra, la web sigue sin aceptar esas fechas');
  await icalCtl({});
  r = await reservar(B1); ok(r.status === 201, 'con todo libre, las fechas se pueden reservar de nuevo');
  lst = await admin('/api/admin/bloqueos');
  ok(['crear', 'editar', 'liberar'].every(x => lst.auditoria.some(y => y.accion === x && y.por === 'duenos@example.com')), 'auditoría: quién creó, editó y liberó');
  lb = await admin(`/api/admin/bloqueos/${bq.bloqueo.id}/liberar`, { confirmado: true }); ok(lb.status === 404, 'liberar dos veces: no hace nada');
  console.log('\n2f) Falla de Telegram: el aviso se reintenta');
  F = fechas(3); r = await reservar(F);
  await fetch(MP + '/__control/telegram', { method: 'POST', body: JSON.stringify({ fallar: 1 }) });
  d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'confirmada' && !d.aviso_bloqueo_en, 'Telegram falló: la reserva se confirma igual (el huésped no espera) y el aviso queda pendiente');
  tg1 = (await telegram()).length; await cron(); d = await det(r.numero);
  ok(d.aviso_bloqueo_en && (await nuevosTg(tg1)).some(t => /NUEVA RESERVA CONFIRMADA/.test(t) && t.includes(r.numero)), 'la tarea automática reenvía el aviso y lo registra');
  console.log('\n2g) Pausa de emergencia y último momento');
  F = fechas(3); r = await reservar(F);
  await admin('/api/admin/pausa', { pausar: true });
  ok((await reservar(fechas(3))).status === 503, 'pausa: no se inician reservas nuevas');
  d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'pago_verificado' && d.excepcion === 'pausa_de_emergencia', 'pausa: una seña que llega no se confirma sola (queda para revisar)');
  await admin('/api/admin/pausa', { pausar: false });
  a = await admin(`/api/admin/reservas/${d.id}/confirmar`, {}); ok(a.status === 200 && a.resultado === 'confirmada', 'los dueños la confirman desde el panel');
  const manana = new Date(Date.now() + 864e5).toISOString().slice(0, 10), pasado = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  a = await reservar([manana, pasado]); ok(a.status === 409 && a.error === 'ultimo_momento', 'ingreso en menos de 72 h (configurable): no se toma por la web (sugiere «Necesito ayuda»)');
  console.log('\n2i) Prueba productiva controlada (cobro real mínimo, aislado)');
  const SECRETO_PROD = 'secreto-webhook-produccion-simulado-0123456789';
  await fetch(MP + '/__control/config', { method: 'POST', body: JSON.stringify({ cuentaPrueba: false }) });
  let pp = await admin('/api/admin/prueba-productiva', {});
  ok(pp.status === 200 && pp.monto === 100 && pp.checkout_url, 'cobro real de prueba creado desde el panel con el importe mínimo configurado');
  ok((await admin('/api/admin/prueba-productiva', {})).status === 409, 'una sola prueba productiva a la vez');
  await fetch(MP + '/__control/config', { method: 'POST', body: JSON.stringify({ cuentaPrueba: true }) });
  let dp2 = await det(pp.numero);
  ok(dp2.mp_entorno === 'produccion' && dp2.sena === 100 && dp2.ingreso >= '2035-01-01' && dp2.origen === 'prueba', 'aislada: credencial productiva, importe mínimo y fechas lejanas marcadas como prueba');
  ok(!enIcs(await ics(), [dp2.ingreso]) && !(await (await fetch(BASE + '/api/ocupadas')).json()).ocupadas.some(b => b.desde <= dp2.ingreso && b.hasta > dp2.ingreso), 'no aparece en los calendarios exportados ni ocupa fechas públicas');
  await mpEstado(dp2.mp_order_id, APROBADO);
  const reqId = crypto.randomUUID(), tsW = Math.floor(Date.now() / 1000);
  const firmaP = crypto.createHmac('sha256', SECRETO_PROD).update(`id:${dp2.mp_order_id};request-id:${reqId};ts:${tsW};`).digest('hex');
  let tgP = (await telegram()).length;
  const wr = await fetch(`${BASE}/api/webhooks/mercadopago?data.id=${dp2.mp_order_id}&type=order`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-request-id': reqId, 'x-signature': `ts=${tsW},v1=${firmaP}` }, body: JSON.stringify({ type: 'order', data: { id: dp2.mp_order_id } }) });
  await avisosListos();
  dp2 = await det(pp.numero);
  ok(wr.status === 200 && dp2.estado === 'pago_verificado' && dp2.excepcion === 'prueba_productiva' && dp2.noches_retenidas === 0 && dp2.devoluciones.length === 1, 'webhook firmado con el secreto PRODUCTIVO → pago verificado; NO se confirma ninguna estadía y queda lista la devolución completa');
  const tgsP = await nuevosTg(tgP);
  ok(tgsP.some(t => /PRUEBA PRODUCTIVA/.test(t) && /No es una estadía/.test(t)) && !tgsP.some(t => /NUEVA RESERVA CONFIRMADA/.test(t)), 'Telegram de prueba productiva, sin aviso de reserva confirmada');
  ok((await (await fetch(BASE + '/api/pruebas/mp-produccion', { headers: { 'x-clave-pruebas': CLAVE } })).json()).ultimo_webhook_productivo_valido, 'el diagnóstico registra que llegó un webhook productivo con firma válida');
  const falsa = await fetch(`${BASE}/api/webhooks/mercadopago?data.id=${dp2.mp_order_id}&type=order`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-request-id': reqId, 'x-signature': `ts=${tsW},v1=${'0'.repeat(64)}` }, body: '{}' });
  ok(falsa.status === 401, 'webhook con firma falsa: rechazado');
  // Simulación del panel de Mercado Pago: ID ficticio 123456, firma productiva y ts en milisegundos
  const reqS = crypto.randomUUID(), tsMs = String(Date.now());
  const firmaS = crypto.createHmac('sha256', SECRETO_PROD).update(`id:123456;request-id:${reqS};ts:${tsMs};`).digest('hex');
  const sim = await fetch(`${BASE}/api/webhooks/mercadopago?data.id=123456&type=order`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-request-id': reqS, 'x-signature': `ts=${tsMs},v1=${firmaS}` }, body: JSON.stringify({ action: 'order.processed', type: 'order', data: { id: '123456' } }) });
  await avisosListos();
  const dg = await (await fetch(BASE + '/api/pruebas/mp-produccion', { headers: { 'x-clave-pruebas': CLAVE } })).json();
  ok(sim.status === 200 && dg.ultimo_webhook_intento.resultado === 'firma_valida' && dg.ultimo_webhook_intento.entorno === 'produccion' && dg.ultimo_webhook_intento.ts_digitos === 13, 'simulación con ID ficticio y marca de tiempo en milisegundos: 200, firma productiva válida');
  ok(dg.ultimo_webhook_procesado && dg.ultimo_webhook_procesado.resultado === 'orden_inexistente', 'el ID ficticio se consulta a Mercado Pago y NO se trata como pago (orden inexistente)');
  const mala = await fetch(`${BASE}/api/webhooks/mercadopago?data.id=123456&type=order`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-request-id': reqS, 'x-signature': `ts=${tsMs},v1=${'a'.repeat(64)}` }, body: '{}' });
  const dg2 = await (await fetch(BASE + '/api/pruebas/mp-produccion', { headers: { 'x-clave-pruebas': CLAVE } })).json();
  ok(mala.status === 401 && dg2.ultimo_webhook_intento.resultado === 'rechazado_401' && dg2.ultimo_webhook_intento.por_secreto.produccion === 'firma_no_coincide' && !JSON.stringify(dg2).includes('secreto-webhook'), 'firma incorrecta: 401 y el diagnóstico dice por qué, sin mostrar secretos');
  const devP = (await admin('/api/admin/resumen')).devoluciones.find(x => x.numero === pp.numero);
  ok((await admin(`/api/admin/devoluciones/${devP.id}/ejecutar`, {})).status === 200 && (await det(pp.numero)).devoluciones[0].estado === 'realizada', 'devolución completa ejecutada y verificada en Mercado Pago');
  ok((await admin(`/api/admin/devoluciones/${devP.id}/ejecutar`, {})).status === 409, 'no se puede devolver dos veces');
  console.log('\n3) Cancelar desde el panel una retención sin pago');
  F = fechas(3); r = await reservar(F);
  a = await admin(`/api/admin/reservas/${(await det(r.numero)).id}/cancelar`, { motivo: 'prueba' });
  ok(a.status === 200 && (await det(r.numero)).noches_retenidas === 0 && (await cotizar(F, true)).disponible === true, 'cancelada: noches liberadas y orden de Mercado Pago cancelada');
}

if (ESC === 'ical') {
  // Las transferencias usan el MISMO generador de fechas que el resto de la batería (un solo cursor: nunca se superponen).
  await icalCtl({});
  // ===== Transferencias a Naranja X: 60 min con comprobante obligatorio, 12 h protegidas, sin liberación automática después =====
  const png = (n = 3000) => { const b = Buffer.alloc(n); crypto.randomFillSync(b); Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]).copy(b); return b; };
  const jpg = (n = 3000) => { const b = Buffer.alloc(n); crypto.randomFillSync(b); Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]).copy(b); return b; };
  const subir = (acceso, buf, tipo = 'image/png') => fetch(BASE + '/api/mi-reserva/comprobante', { method: 'POST', headers: { 'x-acceso': acceso, 'content-type': tipo, 'x-clave-pruebas': CLAVE }, body: buf }).then(async r => ({ status: r.status, ...(await j(r)) }));
  const verificar = (id, body) => admin(`/api/admin/reservas/${id}/verificar-transferencia`, body);
  let r, d, v, a, t0, F;

  console.log('\nT1) Titular: mayor de edad y DNI solo del titular');
  r = await reservar(fechas(3), { extra: { dni: '' } }); ok(r.status === 400 && r.error === 'dni_invalido', 'sin DNI del titular: 400');
  r = await reservar(fechas(3), { extra: { dni: '11111111' } }); ok(r.status === 400 && r.error === 'dni_invalido', 'DNI inválido (11111111): 400');
  r = await reservar(fechas(3), { extra: { mayor_edad: false } }); ok(r.status === 400 && r.error === 'mayor_edad', 'sin declarar 18 años o más: 400');
  r = await reservar(fechas(3), { extra: { dni: '30.123.456' } }); ok(r.status === 201 && (await det(r.numero)).tiene_dni === 1, 'DNI con puntos: se normaliza y se guarda (solo del titular)');

  console.log('\nT2) Solicitud nueva por transferencia: plazo de 60 minutos');
  t0 = (await telegram()).length; F = fechas(3);
  r = await reservar(F, { medio: 'transferencia', extra: { dni: '27333444', telefono: '2664 909090' } });
  const min = (Date.parse(r.vence_en) - Date.now()) / 60e3;
  ok(r.status === 201 && min > 59 && min <= 60, `retención de ${min.toFixed(1)} min (60)`);
  ok(r.etapa === 'transferencia_pendiente' && /todavía no es una reserva/.test(r.estado_texto) && !r.confirmacion, 'etapa «solicitud pendiente de transferencia», nunca presentada como confirmada');
  ok(r.transferencia && r.transferencia.entidad === 'Naranja X' && r.transferencia.alias === 'gonzalobiassi1' && r.transferencia.titular === 'Gonzalo Amir Biassi' && r.transferencia.monto === r.sena && r.transferencia.total === r.total, 'muestra Naranja X, alias, titular, total y monto exacto de la seña (50 %)');
  ok(r.sena === Math.round(r.total / 2) && r.subir_comprobante === 'obligatorio' && !r.contacto_anfitrion, 'seña 50 %, comprobante obligatorio y SIN WhatsApp todavía');
  d = await det(r.numero); ok(d.costo_procesamiento === 0 && d.noches_retenidas === 3, 'transferencia: costo de procesamiento interno 0 y noches protegidas');
  const tgs = await nuevosTg(t0); ok(tgs.some(t => /Nueva solicitud por TRANSFERENCIA/.test(t)) && !tgs.some(t => /27333444/.test(t)), 'aviso por Telegram sin DNI');
  let r2 = await reservar(fechas(3), { medio: 'transferencia', extra: { dni: '27333444' } }); ok(r2.status === 409 && r2.error === 'solicitud_en_curso', 'mismo titular con otra transferencia en curso: rechazada (anti-retención abusiva)');
  r2 = await reservar(F, { medio: 'transferencia' }); ok(r2.status === 409, 'mismas fechas para otra persona: no disponibles (sin reservas simultáneas)');

  console.log('\nT3) Archivos inválidos');
  a = await subir(r.acceso, Buffer.from('hola, esto no es una imagen'.repeat(200)), 'image/png'); ok(a.status === 415 && a.error === 'archivo_invalido', 'texto disfrazado de PNG: rechazado por contenido');
  a = await subir(r.acceso, png(), 'application/pdf'); ok(a.status === 415, 'PDF u otro tipo: rechazado');
  a = await subir(r.acceso, jpg(), 'image/png'); ok(a.status === 415, 'JPG declarado como PNG: rechazado');
  a = await subir(r.acceso, png(1600000)); ok(a.status === 413, 'más de 1,5 MB: rechazado');
  a = await subir('x'.repeat(43), png()); ok(a.status === 404, 'enlace privado inválido: 404');
  ok((await det(r.numero)).estado === 'bloqueo', 'los archivos inválidos no cambian el estado');

  console.log('\nT4) Comprobante recibido: pendiente de verificación, 12 h protegidas, WhatsApp habilitado');
  t0 = (await telegram()).length;
  a = await subir(r.acceso, png());
  ok(a.status === 200 && a.comprobante_ok && a.estado === 'pago_en_proceso' && a.etapa === 'comprobante_recibido', 'comprobante aceptado → «Pendiente de verificación»');
  ok(a.comprobante_recibido && a.comprobante_recibido.mensaje === 'Recibimos correctamente tu comprobante. Estamos verificando la transferencia. Tus fechas permanecen protegidas mientras revisamos el pago. Tu reserva todavía no está confirmada.', 'mensaje exacto al huésped');
  ok(a.comprobante_recibido.recibido_en && !a.vence_en && !a.confirmacion && a.en_revision, 'registra fecha y hora; sin vencimiento visible; no confirmada');
  ok(a.contacto_anfitrion && a.contacto_anfitrion.whatsapp === '5492664546558' && a.contacto_anfitrion.texto.includes(r.numero) && a.contacto_anfitrion.texto.includes('Huéspedes: 3') && !/27333444/.test(a.contacto_anfitrion.texto) && !/\$/.test(a.contacto_anfitrion.texto), 'WhatsApp habilitado con mensaje (titular, número, fechas, huéspedes, estado) sin DNI ni importes');
  ok((await nuevosTg(t0)).some(t => /COMPROBANTE DE TRANSFERENCIA RECIBIDO/.test(t) && t.includes(r.numero) && !/27333444/.test(t)), 'aviso inmediato por Telegram (sin DNI)');
  d = await det(r.numero); ok(d.comprobante_en && d.revision_limite && d.noches_retenidas === 3, 'fechas protegidas con límite de revisión registrado');
  a = await subir(r.acceso, png()); ok(a.status === 200 && a.comprobante_recibido.archivos === 2, 'se admite un comprobante adicional');
  const id1 = d.id;
  a = await admin('/api/admin/resumen'); const fila1 = a.transferencias.find(x => x.id === id1);
  ok(fila1 && fila1.sena === r.sena && fila1.revision_limite && fila1.comprobantes === 2, 'panel: monto esperado, estado, fecha límite y comprobantes');
  let img = await fetch(`${PANEL}/api/admin/reservas/${id1}/comprobantes/1`, { headers: { 'cf-access-jwt-assertion': TOKEN } });
  const cid = (await admin(`/api/admin/reservas/${id1}`)).comprobantes[0].id;
  img = await fetch(`${PANEL}/api/admin/reservas/${id1}/comprobantes/${cid}`, { headers: { 'cf-access-jwt-assertion': TOKEN } });
  const bytes = Buffer.from(await img.arrayBuffer());
  ok(img.status === 200 && img.headers.get('content-type') === 'image/png' && bytes[0] === 0x89 && /no-store/.test(img.headers.get('cache-control')) && img.headers.get('x-content-type-options') === 'nosniff', 'el panel muestra la imagen (privada, sin caché)');
  ok((await fetch(`${PANEL}/api/admin/reservas/${id1}/comprobantes/${cid}`)).status >= 401 && (await fetch(`${BASE}/api/admin/reservas/${id1}/comprobantes/${cid}`)).status === 404, 'sin Access no se ve; el servidor público no lo expone');

  console.log('\nT5) Pasadas las 12 h: sigue protegida, alerta administrativa, solo el administrador resuelve');
  await esperar(8000); t0 = (await telegram()).length; await cron();
  d = await det(r.numero); v = await mi(r.acceso);
  ok(d.estado === 'pago_en_proceso' && d.noches_retenidas === 3 && d.excepcion === 'revision_demorada' && d.alerta_revision_en, 'NO se liberan las fechas: alerta y marca de revisión');
  ok((await nuevosTg(t0)).some(t => /PASARON 12 H/.test(t) && t.includes(r.numero)), 'alerta por Telegram');
  ok(v.etapa === 'comprobante_recibido' && v.en_revision, 'el huésped sigue viendo «en revisión»');
  t0 = (await telegram()).length; await cron(); ok(!(await nuevosTg(t0)).some(t => /12 H|SIGUE PENDIENTE/.test(t)), 'no repite la alerta enseguida (recordatorio cada 6 h)');

  console.log('\nT6) Verificación manual: pago parcial, confirmación, confirmación repetida');
  a = await verificar(id1, {}); ok(a.status === 400, 'sin importe: no confirma');
  a = await verificar(id1, { monto: r.sena - 1000 }); d = await det(r.numero);
  ok(a.resultado === 'pago_parcial' && d.estado === 'pago_en_proceso' && d.noches_retenidas === 3 && d.excepcion === 'pago_parcial', 'pago parcial: NO se confirma, revisión manual, fechas protegidas');
  a = await verificar(id1, { monto: r.sena + 5000 }); ok(a.resultado === 'importe_mayor' && (await det(r.numero)).estado === 'pago_en_proceso', 'importe mayor: revisión manual (no confirma sin aceptar la diferencia)');
  t0 = (await telegram()).length;
  a = await verificar(id1, { monto: r.sena, nota: 'visto en Naranja X' }); d = await det(r.numero);
  ok(a.resultado === 'confirmada' && d.estado === 'confirmada' && d.confirmada_por === 'duenos@example.com' && d.monto_recibido === r.sena && d.pagado === r.sena && d.saldo === r.total - r.sena, 'confirmada: registra quién, cuándo e importe; saldo = total − seña');
  ok(d.pagos.length === 1 && d.eventos.includes('transferencia_acreditada') && d.noches_retenidas === 3, 'pago registrado una vez; fechas siguen bloqueadas');
  ok((await nuevosTg(t0)).some(t => /NUEVA RESERVA CONFIRMADA/.test(t) && /Escribile al huésped por WhatsApp/.test(t)), 'Telegram de confirmación (y recordatorio de escribirle por WhatsApp)');
  v = await mi(r.acceso);
  ok(v.estado === 'confirmada' && v.confirmacion.total === r.total && v.confirmacion.sena_acreditada === r.sena && v.confirmacion.saldo_al_ingresar === r.total - r.sena && v.confirmacion.formas_pago_saldo.join(' ').includes('Naranja X') && /check-in/.test(v.confirmacion.saldo_cuando), 'comprobante definitivo: total, seña, saldo, ingreso y formas de pago del saldo');
  a = await verificar(id1, { monto: r.sena }); ok(a.resultado === 'ya_confirmada' && (await det(r.numero)).pagos.length === 1, 'confirmación repetida: no duplica nada');

  console.log('\nT7) Confirmaciones simultáneas');
  r = await reservar(fechas(3), { medio: 'transferencia' }); await subir(r.acceso, png()); d = await det(r.numero);
  const dobles = await Promise.all([verificar(d.id, { monto: r.sena }), verificar(d.id, { monto: r.sena })]);
  d = await det(r.numero);
  ok(dobles.filter(x => x.resultado === 'confirmada').length === 1 && d.pagos.length === 1 && d.estado === 'confirmada', 'dos clics a la vez: una sola confirmación y un solo pago');

  console.log('\nT8) Sin comprobante en 60 min: vence y libera; comprobante tardío y pago tardío');
  F = fechas(3); r = await reservar(F, { medio: 'transferencia', venceSeg: 5 });
  await esperar(6500); await cron(); d = await det(r.numero);
  ok(d.estado === 'vencida' && d.noches_retenidas === 0, 'vencida sin comprobante: fechas liberadas');
  v = await mi(r.acceso); ok(v.subir_comprobante === 'tardio' && !v.contacto_anfitrion, 'el huésped puede enviar el comprobante igual (revisión manual)');
  t0 = (await telegram()).length; a = await subir(r.acceso, png());
  ok(a.status === 200 && a.etapa === 'comprobante_tardio' && a.estado === 'vencida' && a.contacto_anfitrion, 'comprobante tardío: «fuera de plazo · en revisión», sin retener fechas; WhatsApp habilitado');
  ok((await nuevosTg(t0)).some(t => /FUERA DE PLAZO/.test(t)), 'alerta de pago tardío por Telegram');
  a = await admin('/api/admin/resumen'); ok(a.transferencias.some(x => x.numero === r.numero && x.estado === 'vencida'), 'aparece en el panel como pago tardío');
  a = await verificar((await det(r.numero)).id, { monto: r.sena }); d = await det(r.numero);
  ok(a.resultado === 'confirmada' && d.estado === 'confirmada' && d.noches_retenidas === 3, 'pago tardío con fechas libres: se vuelven a retener y se confirma');
  F = fechas(3); r = await reservar(F, { medio: 'transferencia', venceSeg: 5 }); await esperar(6500); await cron();
  const otra = await reservar(F, { medio: 'transferencia' }); ok(otra.status === 201, 'otra persona toma las fechas liberadas');
  await subir(r.acceso, png()); a = await verificar((await det(r.numero)).id, { monto: r.sena }); d = await det(r.numero);
  ok(a.resultado === 'sin_fechas' && d.estado === 'vencida' && d.excepcion === 'pago_tardio_sin_fechas' && d.devoluciones.length === 1, 'pago tardío con fechas tomadas: NO confirma, queda la devolución pendiente');

  console.log('\nT9) Conflicto con Booking o Airbnb durante la retención');
  F = fechas(3); r = await reservar(F, { medio: 'transferencia' }); await subir(r.acceso, png());
  await icalCtl({ booking: [{ desde: F[0], hasta: F[1], summary: 'Reserved' }] }); t0 = (await telegram()).length;
  await cron(); d = await det(r.numero);
  ok(d.excepcion === 'conflicto_otra_plataforma' && d.estado === 'pago_en_proceso' && (await nuevosTg(t0)).some(t => /pendiente/.test(t) && /reserva en booking/.test(t)), 'la tarea automática detecta la reserva externa y alerta');
  a = await verificar(d.id, { monto: r.sena }); d = await det(r.numero);
  ok(a.resultado === 'conflicto' && d.estado === 'pago_en_proceso', 'con conflicto, la confirmación NO avanza');
  await icalCtl({ fallar: ['booking'] });
  a = await verificar(d.id, { monto: r.sena }); ok(a.resultado === 'disponibilidad_no_verificada' && (await det(r.numero)).estado === 'pago_en_proceso', 'Booking sin respuesta: no confirma sin la revisión manual');
  await icalCtl({});
  a = await admin(`/api/admin/reservas/${d.id}/rechazar-transferencia`, { motivo: 'conflicto_disponibilidad' }); d = await det(r.numero);
  ok(a.resultado === 'rechazada' && d.estado === 'cancelada' && d.noches_retenidas === 0 && d.devoluciones.length === 1, 'rechazo: libera fechas y deja la devolución pendiente (importe ya verificado)');
  v = await mi(r.acceso); ok(/No pudimos verificar tu transferencia/.test(v.estado_texto), 'el huésped ve el resultado');

  console.log('\nT10) Pago no acreditado y «dejar pendiente de revisión»');
  // Registro de diagnóstico (sin datos personales: solo códigos, estados y mensajes del servidor).
  const reg = (paso, x) => console.log('  [T10] ' + paso + ' ' + JSON.stringify({ status: x.status, error: x.error, mensaje: x.mensaje, resultado: x.resultado, estado: x.estado, etapa: x.etapa, vence_en: x.vence_en, noches: x.noches_retenidas, excepcion: x.excepcion }));
  const F10 = fechas(3);
  r = await reservar(F10, { medio: 'transferencia' }); reg('crear', r);
  ok(r.status === 201 && r.estado === 'bloqueo', 'T10 preparación: solicitud por transferencia creada');
  if (r.status !== 201) console.log('  NO EJECUTADAS: las 3 comprobaciones de T10 dependen de la solicitud, que no se creó');
  else {
    d = await det(r.numero); reg('estado inicial', d);
    a = await admin(`/api/admin/reservas/${d.id}/mantener-transferencia`, { nota: 'me avisó que transfirió' }); reg('mantener', a); d = await det(r.numero); reg('después de mantener', d);
    ok(a.resultado === 'en_revision' && d.estado === 'pago_en_proceso' && !d.vence_en && d.noches_retenidas === 3, 'intervención administrativa: protege las fechas sin vencimiento');
    a = await admin(`/api/admin/reservas/${d.id}/rechazar-transferencia`, {}); reg('rechazar sin motivo', a); ok(a.status === 400, 'rechazo sin motivo: 400');
    a = await admin(`/api/admin/reservas/${d.id}/rechazar-transferencia`, { motivo: 'no_acreditada' }); reg('rechazar no acreditada', a); d = await det(r.numero); reg('después de rechazar', d);
    ok(d.estado === 'cancelada' && d.noches_retenidas === 0 && d.devoluciones.length === 0, 'no acreditada: rechazada, fechas liberadas, nada para devolver');
  }

  console.log('\nT11) Mercado Pago: WhatsApp recién con el pago aprobado; costo interno');
  r = await reservar(fechas(3)); v = await mi(r.acceso); ok(!v.contacto_anfitrion && !v.subir_comprobante, 'antes del pago: sin WhatsApp (solo «Necesito ayuda»)');
  d = await pagar(r.numero, PENDIENTE); v = await mi(r.acceso); ok(d.estado !== 'confirmada' && !v.contacto_anfitrion, 'pago pendiente: no confirma ni habilita WhatsApp');
  d = await pagar(r.numero, APROBADO); v = await mi(r.acceso); ok(d.estado === 'confirmada' && v.contacto_anfitrion && v.contacto_anfitrion.texto.includes(r.numero), 'pago aprobado: confirmada y WhatsApp con mensaje');

  console.log('\nT12) Cambios después de confirmar (con intervención del administrador)');
  F = fechas(3); r = await reservar(F, { medio: 'transferencia' }); await subir(r.acceso, png()); d = await det(r.numero);
  a = await verificar(d.id, { monto: r.sena });
  a = await admin(`/api/admin/reservas/${d.id}/modificar`, { adultos: 12, menores: 0 }); ok(a.status === 400, 'más de 11 personas: no se permite');
  a = await admin(`/api/admin/reservas/${d.id}/modificar`, { adultos: 5, menores: 1 });
  ok(a.resultado === 'simulacion' && a.disponible && a.nuevo.huespedes === 6 && (await det(r.numero)).huespedes === 3, 'simulación: calcula el nuevo precio sin cambiar nada');
  a = await admin(`/api/admin/reservas/${d.id}/modificar`, { adultos: 5, menores: 1, aplicar: true }); ok(a.status === 400 && a.error === 'sin_acuerdo', 'sin la aceptación del huésped: no se aplica');
  a = await admin(`/api/admin/reservas/${d.id}/modificar`, { adultos: 5, menores: 1, aplicar: true, acepto_huesped: true }); const d2 = await det(r.numero);
  ok(a.resultado === 'modificada' && d2.huespedes === 6 && d2.total === r.total + a.diferencia && d2.saldo === d2.total - r.sena && d2.pagado === r.sena && d2.eventos.includes('reserva_modificada'), 'huéspedes agregados: la diferencia va al saldo; seña e historial se conservan');
  const ocup = fechas(3); const bloq = await reservar(ocup, { medio: 'transferencia' });
  a = await admin(`/api/admin/reservas/${d.id}/modificar`, { ingreso: ocup[0], salida: ocup[1] }); ok(a.disponible === false, 'cambio a fechas ocupadas: no disponible');
  a = await admin(`/api/admin/reservas/${d.id}/saldo`, { medio: 'efectivo', monto: d2.saldo }); ok(a.resultado === 'saldo_cobrado' && (await det(r.numero)).saldo_cobrado_en, 'saldo cobrado al ingresar (efectivo) registrado');
  a = await admin(`/api/admin/reservas/${d.id}/saldo`, { medio: 'efectivo', monto: 1 }); ok(a.status === 409, 'no se registra dos veces');
  a = await admin(`/api/admin/reservas/${d.id}/cargo-extra`, { motivo: 'danos', monto: 10000, nota: 'corto' }); ok(a.status === 400, 'cargo extraordinario sin respaldo: no se registra');
}

if (ESC === 'smoobu') {
  console.log('\n1) Recorrido feliz: retener → pagar → confirmar solo');
  F = fechas(3);
  const clave = crypto.randomUUID();
  r = await reservar(F, { clave });
  ok(r.status === 201 && r.estado === 'pendiente_pago' && r.pago && r.pago.checkout_url, `reserva ${r.numero} retenida con link de pago`);
  const rep = await reservar(F, { clave }); ok(rep.status === 200 && rep.numero === r.numero && rep.acceso === r.acceso, 'misma solicitud repetida: misma reserva y mismo enlace (idempotencia)');
  let d = await det(r.numero);
  ok(d.cm_estado === 'retenida' && d.cm_ref, `retención provisional en el gestor (ref ${d.cm_ref})`);
  let b = await smDe(r.numero); ok(b.length === 1 && b[0].type === 'reservation' && /PROVISIONAL/.test(b[0].notice), 'el gestor tiene UNA reserva provisional con el número');
  const orden = (await mpResumen()).ordenes.find(o => o.id === d.mp_order_id);
  const min = Number((orden.expiration_time.match(/PT(\d+)M/) || [])[1]);
  ok(min >= 20 && min < 30, `la orden de Mercado Pago vence antes que la retención (${orden.expiration_time} < 30 min)`);
  let v = await mi(r.acceso); ok(v.estado_texto.includes('falta pagar') && v.vence_en && !v.confirmacion && !('telefono' in v), 'enlace privado: estado, vencimiento real, sin datos de contacto expuestos');
  const tg0 = (await telegram()).length;
  d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'confirmada' && d.confirmada_por === 'automatica' && d.cm_estado === 'confirmada', 'seña acreditada y verificada → CONFIRMADA AUTOMÁTICAMENTE');
  b = await smDe(r.numero); ok(b[0]['prepayment-paid'] === 'Yes' && /CONFIRMADA/.test(b[0].notice), 'el gestor pasó la reserva a confirmada (seña pagada)');
  v = await mi(r.acceso); ok(v.estado === 'confirmada' && v.confirmacion && v.confirmacion.zona && v.confirmacion.mapa && v.pagado === v.sena, 'el huésped ve la confirmación con zona, mapa, horarios y saldo (comprobante)');
  ok((await nuevosTg(tg0)).some(t => /CONFIRMADA automáticamente/.test(t) && /No hace falta hacer nada/.test(t)), 'Telegram informativo: "no hace falta hacer nada"');

  console.log('\n2) Pago rechazado y reintento');
  r = await reservar(fechas(3));
  d = await pagar(r.numero, RECHAZADO);
  v = await mi(r.acceso); ok(d.estado === 'pendiente_pago' && v.pago && v.pago.rechazado && v.pago.checkout_url, 'rechazado: sigue retenida y el huésped puede reintentar');
  d = await pagar(r.numero, APROBADO); ok(d.estado === 'confirmada', 'reintento aprobado → confirmada sola');

  console.log('\n3) Pago pendiente (en proceso)');
  r = await reservar(fechas(3));
  d = await pagar(r.numero, PENDIENTE); v = await mi(r.acceso);
  ok(d.estado === 'pago_en_proceso' && /procesando/.test(v.estado_texto), 'pendiente: retención extendida mientras Mercado Pago procesa');
  d = await pagar(r.numero, APROBADO); ok(d.estado === 'confirmada', 'acreditado después → confirmada sola');

  console.log('\n4) Vence sin pago');
  F = fechas(3); r = await reservar(F, { venceSeg: 6 });
  await esperar(7500); await cron();
  d = await det(r.numero); b = await smDe(r.numero);
  ok(d.estado === 'vencida' && d.noches_retenidas === 0 && d.cm_estado === 'liberada' && b[0].type === 'cancellation', 'vencida: noches liberadas, orden cancelada y retención del gestor cancelada');
  ok((await cotizar(F, true)).disponible === true && (await mi(r.acceso)).pago === null, 'las fechas vuelven a estar disponibles y ya no se puede pagar');

  console.log('\n5) Pago fuera de plazo con fechas libres');
  r = await reservar(fechas(3), { venceSeg: 6 });
  const ord = (await det(r.numero)).mp_order_id;
  await esperar(7500); await cron();
  ok((await det(r.numero)).estado === 'vencida', 'primero vence y se libera todo');
  await mpEstado(ord, APROBADO); await webhook(ord);
  d = await det(r.numero); b = (await smDe(r.numero)).filter(x => x.type !== 'cancellation');
  ok(d.estado === 'confirmada' && d.cm_estado === 'confirmada' && b.length === 1, 'pago tardío: vuelve a retener en el gestor, verifica y confirma');

  console.log('\n6) Pago fuera de plazo con fechas tomadas por otra reserva');
  F = fechas(3); r = await reservar(F, { venceSeg: 6 });
  const ordA = (await det(r.numero)).mp_order_id;
  await esperar(7500); await cron();
  const otra = await reservar(F); ok(otra.status === 201, 'otra persona reserva las fechas liberadas');
  let t0 = (await telegram()).length;
  await mpEstado(ordA, APROBADO); await webhook(ordA);
  d = await det(r.numero);
  ok(d.estado === 'conflicto' && d.devoluciones.length === 1 && d.devoluciones[0].estado === 'pendiente_revision', `conflicto: no se confirma y queda la devolución del 100 % registrada (${d.estado}, ${JSON.stringify(d.devoluciones)})`);
  ok((await nuevosTg(t0)).some(t => /PROBLEMA/.test(t)), 'aviso urgente por Telegram');

  console.log('\n7) Conflicto detectado por el gestor al confirmar (reserva de Airbnb en la ventana de sincronización)');
  F = fechas(3); r = await reservar(F);
  await sm({ externa: { arrival: F[0], departure: F[1], canal: 'Airbnb' } });
  t0 = (await telegram()).length;
  d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'conflicto' && d.devoluciones.length === 1 && d.noches_retenidas === 0, `el gestor informa otra reserva → conflicto + devolución, no se confirma (${d.estado}, ${JSON.stringify(d.devoluciones)}, noches ${d.noches_retenidas})`);
  ok(d.cm_estado === 'liberada' && (await smDe(r.numero))[0].type === 'cancellation', 'la retención provisional se cancela en el gestor');
  ok((await nuevosTg(t0)).some(t => /CONFLICTO/.test(t)), 'aviso urgente por Telegram');
  ok(/problema de disponibilidad/.test((await mi(r.acceso)).estado_texto), 'el huésped ve que hubo un problema (sin confirmación)');

  console.log('\n8) Gestor caído al iniciar: no se cobra');
  await sm({ caido: true });
  F = fechas(3); r = await reservar(F);
  ok(r.status === 503 && r.error === 'disponibilidad_no_verificada' && !r.acceso, 'gestor sin respuesta → 503, sin reserva ni pago');
  await sm({ caido: false });
  ok((await cotizar(F, true)).disponible === true && (await mpResumen()).ordenes.every(o => o.external_reference), 'las fechas no quedaron retenidas');

  console.log('\n9) Falla al crear la retención en el gestor');
  await sm({ fallarPost: 2 });
  F = fechas(3); r = await reservar(F);
  ok(r.status === 503 && r.error === 'gestor_no_disponible', 'no se pudo retener (2 intentos) → 503, no se cobra');
  ok((await cotizar(F, true)).disponible === true && (await sm()).reservas.filter(x => x.arrival === F[0] && x.type !== 'cancellation').length === 0, 'nada retenido en D1 ni en el gestor');
  await sm({ perderRespuesta: 1 });
  r = await reservar(fechas(3));
  b = (await smDe(r.numero)).filter(x => x.type !== 'cancellation');
  ok(r.status === 201 && b.length === 1 && (await det(r.numero)).cm_estado === 'retenida', 'respuesta perdida: limpia la retención huérfana y reintenta (queda UNA sola)');

  console.log('\n10) Gestor caído al confirmar: duda → no confirma y avisa');
  r = await reservar(fechas(3));
  await sm({ caido: true }); t0 = (await telegram()).length;
  d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'pago_verificado' && d.excepcion === 'disponibilidad_dudosa', 'no se pudo verificar → NO se confirma, queda como excepción');
  ok((await nuevosTg(t0)).some(t => /no se pudo verificar la disponibilidad/.test(t)) && (await mi(r.acceso)).en_revision === true, 'aviso por Telegram; el huésped ve "en revisión"');
  await sm({ caido: false });
  let a = await admin(`/api/admin/reservas/${d.id}/confirmar`, {});
  ok(a.resultado === 'confirmada' && (await smDe(r.numero))[0]['prepayment-paid'] === 'Yes', 'los dueños revisan y confirman desde el panel (también en el gestor)');

  console.log('\n11) Liberación con el gestor caído: reintentos y aviso');
  r = await reservar(fechas(3), { medio: 'transferencia', venceSeg: 6 });
  await esperar(7500); await sm({ caido: true }); t0 = (await telegram()).length;
  await cron(); await cron(); await cron();
  d = await det(r.numero);
  ok(d.estado === 'vencida' && d.cm_estado === 'liberacion_pendiente' && d.cm_intentos === 3, 'vencida; la liberación en el gestor queda pendiente y se reintenta');
  ok((await nuevosTg(t0)).some(t => /No pudimos liberar/.test(t)), 'al tercer intento fallido, aviso por Telegram');
  await sm({ caido: false }); await cron();
  ok((await det(r.numero)).cm_estado === 'liberada' && (await smDe(r.numero))[0].type === 'cancellation', 'cuando el gestor vuelve, se libera');

  console.log('\n12) Transferencia: 60 min, verificación de los dueños y confirmación');
  t0 = (await telegram()).length;
  r = await reservar(fechas(3), { medio: 'transferencia' });
  const horas = (Date.parse(r.vence_en) - Date.now()) / 36e5;
  ok(r.status === 201 && horas > 0.98 && horas <= 1 && r.transferencia && r.transferencia.alias && !r.pago, `retención de ${(horas * 60).toFixed(1)} min con los datos de la transferencia, sin link de Mercado Pago`);
  ok((await nuevosTg(t0)).some(t => /TRANSFERENCIA/.test(t)), 'aviso por Telegram de la nueva solicitud');
  a = await admin(`/api/admin/reservas/${(await det(r.numero)).id}/acreditar-transferencia`, { monto: r.sena });
  ok(a.resultado === 'confirmada' && (await smDe(r.numero))[0]['prepayment-paid'] === 'Yes', 'un clic en "seña acreditada" → confirmación automática');

  console.log('\n13) Avisos del gestor (webhook)');
  s = await fetch(`${BASE}/api/webhooks/gestor/token-equivocado-${'x'.repeat(30)}`, { method: 'POST', body: '{}' }); ok(s.status === 404, 'token equivocado: 404');
  F = fechas(3); r = await reservar(F); d = await pagar(r.numero, APROBADO);
  t0 = (await telegram()).length;
  s = await fetch(`${BASE}/api/webhooks/gestor/${WEBHOOK_TOKEN}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'newReservation', user: 1, data: { id: 777001, type: 'reservation', arrival: F[0], departure: F[1], apartment: { id: 501 }, channel: { id: 74, name: 'Airbnb' } } }) });
  d = await det(r.numero);
  ok(s.status === 200 && d.excepcion === 'superposicion_otro_canal' && (await nuevosTg(t0)).some(t => /se superpone/.test(t)), 'reserva de Airbnb superpuesta con una confirmada → excepción y aviso inmediato');
  r = await reservar(fechas(3)); d = await det(r.numero);
  await fetch(`${BASE}/api/webhooks/gestor/${WEBHOOK_TOKEN}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'cancelReservation', data: { id: Number(d.cm_ref), type: 'cancellation', apartment: { id: 501 } } }) });
  ok((await det(r.numero)).excepcion === 'gestor_cancelo', 'alguien canceló en el gestor una retención activa → excepción');

  console.log('\n14) Panel de supervisión');
  const res = await admin('/api/admin/resumen');
  ok(res.status === 200 && res.sistema.proveedor === 'smoobu' && Array.isArray(res.excepciones) && res.excepciones.length >= 2 && res.devoluciones.length >= 2, `resumen: ${res.excepciones.length} excepciones, ${res.devoluciones.length} devoluciones, ${res.proximas.length} próximas llegadas`);
  const cal = await admin(`/api/admin/calendario?desde=2027-04-01&meses=3`);
  ok(cal.status === 200 && Object.values(cal.dias).flat().some(x => x.tipo === 'prueba'), 'calendario de ocupación con las reservas de prueba identificadas');
  const lista = await admin('/api/admin/reservas?vista=confirmadas');
  ok(lista.reservas.length >= 5 && lista.reservas.every(x => x.estado === 'confirmada'), `reservas confirmadas: ${lista.reservas.length}`);
  const dd = await admin(`/api/admin/reservas/${lista.reservas[0].id}`);
  ok(dd.eventos.some(e => e.tipo === 'reserva_confirmada') && dd.pagos.length >= 1, 'detalle con historial de eventos y pagos');
  const dev = res.devoluciones[0];
  a = await admin(`/api/admin/devoluciones/${dev.id}/realizada`, {}); ok(a.ok === true, 'devolución marcada como realizada');
  a = await admin(`/api/admin/reservas/${res.excepciones[0].id}/resolver`, { nota: 'revisado' }); ok(a.ok === true, 'excepción marcada como resuelta');

  console.log('\n15) Devolución EJECUTADA en Mercado Pago (no solo registrada)');
  F = fechas(3); r = await reservar(F); await sm({ externa: { arrival: F[0], departure: F[1] } });
  d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'conflicto' && d.devoluciones[0].estado === 'pendiente_revision', 'conflicto: la devolución queda PENDIENTE (todavía no se devolvió el dinero)');
  v = await mi(r.acceso); ok(v.devolucion && v.devolucion.estado === 'en_curso', 'al huésped se le informa «devolución en curso», nunca «realizada» antes de tiempo');
  const dv = (await admin('/api/admin/resumen')).devoluciones.find(x => x.numero === r.numero);
  await fetch(MP + '/__control/config', { method: 'POST', body: JSON.stringify({ fallarReembolsos: 1 }) });
  let ex = await admin(`/api/admin/devoluciones/${dv.id}/ejecutar`, {});
  d = await det(r.numero);
  ok(ex.status === 502 && d.devoluciones[0].estado === 'pendiente_revision', 'si Mercado Pago falla: sigue pendiente, con el error registrado y alerta');
  ex = await admin(`/api/admin/devoluciones/${dv.id}/ejecutar`, {});
  const omr = (await mpResumen()).ordenes.find(o => o.id === d.mp_order_id);
  ok(ex.status === 200 && ex.estado === 'realizada' && omr.status === 'refunded', 'reintento: Mercado Pago reintegró la orden y recién entonces queda «realizada»');
  v = await mi(r.acceso); ok(v.devolucion.estado === 'realizada' && v.devolucion.ejecutada_en, 'el huésped ve la devolución realizada, con fecha');
  ex = await admin(`/api/admin/devoluciones/${dv.id}/ejecutar`, {}); ok(ex.status === 409, 'no se puede devolver dos veces');

  console.log('\n16) Interruptor de emergencia (sin redeploy)');
  const previa = await reservar(fechas(3));
  let pz = await admin('/api/admin/pausa', { pausar: true }); ok(pz.status === 200 && pz.pausa === true, 'pausa activada desde el panel');
  let rp = await reservar(fechas(3)); ok(rp.status === 503 && rp.error === 'pausado', 'en pausa: no se inicia ninguna reserva nueva');
  d = await pagar(previa.numero, APROBADO);
  ok(d.estado === 'pago_verificado' && d.excepcion === 'pausa_de_emergencia', 'una seña que llega en pausa NO se confirma sola: queda para revisión');
  ok((await admin('/api/admin/resumen')).sistema.pausa === true, 'el panel muestra la pausa');
  pz = await admin('/api/admin/pausa', { pausar: false }); rp = await reservar(fechas(3));
  ok(pz.pausa === false && rp.status === 201, 'al reanudar, todo vuelve a funcionar');

  console.log('\n17) Conciliación periódica con el gestor (si se pierde un webhook)');
  F = fechas(3); r = await reservar(F); d = await pagar(r.numero, APROBADO); ok(d.estado === 'confirmada', 'reserva confirmada');
  await sm({ externa: { arrival: F[0], departure: F[1], canal: 'Booking.com' } }); // entra sin webhook
  await cron(); d = await det(r.numero);
  ok(d.excepcion === 'superposicion_otro_canal', 'la conciliación detecta la reserva superpuesta aunque no haya llegado el aviso');
  r = await reservar(fechas(3)); d = await pagar(r.numero, APROBADO);
  await sm({ cancelarRef: d.cm_ref }); await cron(); d = await det(r.numero);
  ok(d.excepcion === 'gestor_cancelo' && d.cm_estado === 'liberada', 'detecta que nuestra reserva fue cancelada en el gestor (fechas posiblemente abiertas)');
}

if (ESC === 'smoobu_sin_verificar') {
  console.log('\n1) Gestor conectado pero sin comprobar que cierra Booking y Airbnb');
  r = await reservar(fechas(3));
  let d = await det(r.numero); ok(d.cm_estado === 'retenida', 'retiene en el gestor');
  d = await pagar(r.numero, APROBADO);
  ok(d.estado === 'pago_verificado' && d.excepcion === 'sin_gestor_verificado', 'NO confirma solo hasta que se verifique el bloqueo real (SMOOBU_BLOQUEO_VERIFICADO)');
}

if (ESC === 'aislamiento') {
  console.log('\n1) Las reservas de prueba nunca tocan el gestor real');
  F = fechas(3);
  r = await reservar(F);
  let d = await det(r.numero); ok(d.cm_proveedor === 'simulado' && d.cm_estado === 'retenida', 'reserva de prueba con proveedor simulado');
  d = await pagar(r.numero, APROBADO); ok(d.estado === 'confirmada', 'recorrido completo hasta "confirmada"');
  ok((await sm()).llamadas === 0, 'el gestor de canales (Smoobu) no recibió NINGUNA llamada');
  ok((await cotizar(F, false)).disponible === true, 'la cotización pública sigue viendo esas fechas libres');
  ok(!enIcs(await ics(), F), 'los calendarios exportados a Booking/Airbnb no incluyen la prueba');
}

console.log(fallas ? `\n${fallas} pruebas fallaron` : '\nTodas las pruebas pasaron');
process.exit(fallas ? 1 : 0);

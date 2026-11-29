/*
  RESERVA AUTOMÁTICA (Fase 1) · Casa Campo Las Maravillas

  Recorrido: fechas → cotización → datos → retención provisional → pago de la seña → verificación → confirmación.

  1. POST /api/reservas: valida Turnstile, precio y disponibilidad (base propia + proveedor externo). Retiene las noches
     en D1 en UNA transacción (imposible que dos personas retengan la misma noche) y, si hay gestor de canales,
     crea la reserva provisional ahí. Si el gestor no responde o hay dudas, NO se cobra: se informa y se ofrece el canal de ayuda.
       · Mercado Pago: retención RETENCION_MP_MINUTOS (30); la orden vence antes (margen ORDEN_MARGEN_MIN).
       · Transferencia (Naranja X): 60 min para transferir y subir el comprobante; después, verificación manual (ver transferencias.js).
  2. El huésped sigue todo en su enlace privado (reserva.html#t=…): pagar, estado, comprobante.
  3. Seña acreditada (Mercado Pago verificado o transferencia marcada) → intentarConfirmacion():
       confirma SOLO si: la confirmación automática está autorizada, el proveedor cierra los canales de verdad
       (nunca con iCal), la retención en el gestor existe y una consulta final sale "libre". Si algo falla o hay
       dudas: queda como EXCEPCIÓN, con aviso por Telegram, y no se confirma.
  4. Si el pago falla o vence: se liberan las noches y la retención del gestor (con reintentos y aviso si no se puede).
*/
import {
  json, ErrorUsuario, leerJson, ahora, datosCasa, calendarioPublicado, validarEstadia, validarContacto, calcularPrecio,
  revisarDisponibilidad, claveDePruebaValida, verificarTurnstile, limitar, listaNoches, addDays, evento, generarOrden,
  exigirModoPrueba, esProd, esPruebaProductiva, diagnosticoProduccion, diagnosticoTurnstile, enviarTelegram, notificarHuesped, fmtFecha, fmtPesos, numeroSolicitud, claveNoche, mpFetch, fechaValida, esperarIdempotencia
} from './index.js';
import { proveedorPara } from './disponibilidad.js';
import { apiBloqueos, bloquesManuales } from './bloqueos.js';
import { apiArrepentimientos } from './arrepentimiento.js';
import { apiTarifas } from './tarifas.js';
import { reservasPausadas, cambiarPausa, ejecutarDevolucion, devolverSiCorresponde, leerConfig, escribirConfig } from './operacion.js';
import {
  validarTitular, controlarAbuso, retencionTransferenciaMs, esTransferencia, MENSAJE_COMPROBANTE, textoWhatsApp,
  verificarTransferencia, rechazarTransferencia, mantenerTransferencia, verComprobante, modificarReserva, registrarOperacion
} from './transferencias.js';

const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha256 = async t => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
const ACTIVAS = ['bloqueo', 'pendiente_pago', 'pago_en_proceso', 'pago_verificado', 'confirmada'];

// El enlace del huésped se DERIVA del id con un secreto (ACCESO_SECRETO): así una solicitud repetida puede devolver
// el mismo enlace sin guardarlo. En la base solo queda su SHA-256.
async function tokenAcceso(env, id) {
  const s = (env.ACCESO_SECRETO || '').trim();
  if (s.length < 32) throw new ErrorUsuario('sin_configurar', 'El sistema de reservas no está configurado.', 503);
  const k = await crypto.subtle.importKey('raw', enc.encode(s), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', k, enc.encode('acceso:' + id)));
}

export function modoReserva(env, esPrueba) {
  return esPrueba ? 'instantanea' : (env.MODO_RESERVA || 'whatsapp');
}

export async function avisarDuenos(env, texto) {
  try { return await enviarTelegram(env, texto); } catch (e) { console.warn('Telegram falló', e && e.message); return { ok: false }; }
}
const etiqueta = r => (r.origen === 'prueba' ? '🧪 PRUEBA · ' : '') + (r.numero || r.id.slice(0, 8));
const panelUrl = env => (env.PANEL_URL || '').trim();

/* ---------- 1) Iniciar reserva ---------- */

export async function iniciarReserva(req, env, ctx, cors) {
  const esPrueba = await claveDePruebaValida(req, env);
  if (!esPrueba) await limitar(env.LIMITE_BLOQUEOS, req);
  const clave = (req.headers.get('idempotency-key') || '').trim();
  if (!/^[A-Za-z0-9-]{16,64}$/.test(clave)) throw new ErrorUsuario('idempotencia', 'Falta el encabezado Idempotency-Key.');
  const body = await leerJson(req);
  const medio = body.medio_pago === 'transferencia' ? 'transferencia' : 'mercadopago';
  console.log('reserva: pedido recibido', JSON.stringify({ prueba: esPrueba, medio, ingreso: body.ingreso, salida: body.salida }));
  if (!esPrueba) {
    if (env.MODO_RESERVA !== 'instantanea') throw new ErrorUsuario('no_habilitado', 'Por ahora las reservas se reciben por WhatsApp.', 403);
    if (medio === 'mercadopago' && env.PAGOS_HABILITADOS !== 'true') throw new ErrorUsuario('no_habilitado', 'El pago con Mercado Pago todavía no está habilitado.', 403);
  }
  // Interruptor de emergencia (panel, sin redeploy): no se inicia ninguna reserva automática nueva.
  if (await reservasPausadas(env)) throw new ErrorUsuario('pausado', 'Las reservas en línea están pausadas en este momento. Probá más tarde o usá «Necesito ayuda».', 503);
  // Repetición de la misma solicitud (corte de conexión, doble clic): misma reserva y mismo enlace.
  const previa = await env.DB.prepare('SELECT reserva_id FROM idempotencia WHERE clave = ?').bind(clave).first();
  if (previa) return await respuestaInicio(env, previa.reserva_id, cors, 200);

  const ts = await verificarTurnstile(env, body.turnstile, req.headers.get('cf-connecting-ip'));
  // Un secreto mal configurado NO es culpa del visitante: se informa distinto (y queda en el registro con el código de Cloudflare).
  if (!ts.ok && /invalid-input-secret|missing-input-secret|turnstile_sin_configurar/.test(ts.motivo)) {
    throw new ErrorUsuario('verificacion_no_disponible', 'No pudimos completar la verificación por un problema técnico de nuestro lado. Probá en unos minutos o usá «Necesito ayuda».', 503);
  }
  if (!ts.ok) throw new ErrorUsuario('verificacion_fallida', 'No pudimos verificar que no seas un robot. Tocá «Reintentar verificación» y probá de nuevo.', 403);
  const casa = await datosCasa(env);
  const e = validarEstadia(body, casa);
  const c = validarContacto(body);
  if (!c.email) throw new ErrorUsuario('email_invalido', 'Completá tu correo electrónico.');
  const titular = validarTitular(body); // mayor de edad y DNI, solo de la persona titular
  // Restricción de último momento: los dueños necesitan tiempo para bloquear Booking y Airbnb a mano.
  const antic = Number(env.ANTICIPACION_MINIMA_HORAS || 0);
  if (antic > 0 && Date.parse(`${e.ingreso}T14:00:00-03:00`) - Date.now() < antic * 3600e3) {
    throw new ErrorUsuario('ultimo_momento', `Para ingresar en menos de ${antic} horas, escribinos con «Necesito ayuda» y lo coordinamos.`, 409);
  }
  const precio = calcularPrecio(casa, e);
  const origen = esPrueba ? 'prueba' : 'web';
  if (medio === 'transferencia') await controlarAbuso(env, origen, titular.dni, c.telefono);
  // Contabilidad interna: el precio público es el MISMO para los dos medios; solo Mercado Pago tiene costo de procesamiento.
  const cm = casa._tarifas && casa._tarifas.comision;
  const costo = medio === 'mercadopago' && cm ? Math.round(precio.sena * (cm.pct / 100) * (1 + cm.iva / 100)) : 0;

  // a) Base propia + copia de Booking/Airbnb publicada.
  const disp = await revisarDisponibilidad(env, casa, e, { incluirPruebas: esPrueba });
  if (!disp.disponible) {
    const misma = await esperarIdempotencia(env, clave); // doble envío simultáneo: misma reserva, no "ocupado"
    if (misma) return await respuestaInicio(env, misma, cors, 200);
    throw new ErrorUsuario('no_disponible', 'Esas fechas ya no están disponibles. Elegí otras fechas.', 409);
  }
  // b) Proveedor externo EN VIVO (iCal o gestor de canales). Ante la duda, no se cobra.
  const prov = proveedorPara(env, { origen });
  const vivo = await prov.consultar({ ingreso: e.ingreso, salida: e.salida });
  if (vivo.estado === 'ocupado' || vivo.estado === 'ambiguo') throw new ErrorUsuario('no_disponible', 'Esas fechas acaban de ocuparse en otra plataforma. Elegí otras fechas.', 409);
  if (vivo.estado !== 'libre') {
    const ult = await leerConfig(env, 'aviso_calendarios_falla');
    if (!ult || Date.now() - Date.parse(ult) > 3600e3) {
      await escribirConfig(env, 'aviso_calendarios_falla', ahora(), 'sistema');
      await avisarDuenos(env, [`⚠️ ${esPrueba ? '🧪 PRUEBA · ' : ''}No se pudieron consultar los calendarios de Booking/Airbnb (${vivo.detalle}).`,
        'Mientras falle, la web NO acepta reservas automáticas nuevas (el huésped ve «no pudimos verificar la disponibilidad»). Si persiste, revisá los enlaces iCal o usá el interruptor de emergencia.', panelUrl(env)].filter(Boolean).join('\n'));
    }
    throw new ErrorUsuario('disponibilidad_no_verificada', 'No pudimos verificar la disponibilidad en este momento. Probá en unos minutos o usá «Necesito ayuda».', 503);
  }

  const id = crypto.randomUUID(), t = ahora();
  const segPrueba = esPrueba ? Number.parseInt(body.vence_en_segundos, 10) : NaN;
  const ms = Number.isInteger(segPrueba) && segPrueba >= 5 && segPrueba <= 600 ? segPrueba * 1000
    : medio === 'mercadopago' ? Number(env.RETENCION_MP_MINUTOS || 30) * 60e3 : retencionTransferenciaMs(env);
  const vence = new Date(Date.now() + ms).toISOString();
  const acceso = await tokenAcceso(env, id);
  let numero = null;
  for (let i = 0; i < 4 && !numero; i++) {
    const n = numeroSolicitud(e.ingreso);
    try {
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO reservas (id, creada, actualizada, estado, ingreso, salida, noches, adultos, menores, huespedes, precio_noche, total, sena, saldo,
          moneda, nombre, telefono, email, observaciones, vence_en, origen, numero, acceso_hash, modo, medio_pago, cm_proveedor, cm_estado, dni, mayor_edad, costo_procesamiento)
          VALUES (?, ?, ?, 'bloqueo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'instantanea', ?, ?, 'pendiente', ?, ?, ?)`)
          .bind(id, t, t, e.ingreso, e.salida, e.noches, e.adultos, e.menores, e.huespedes, precio.precio_noche, precio.total, precio.sena, precio.saldo,
            precio.moneda, c.nombre, c.telefono, c.email, c.observaciones, vence, origen, n, await sha256(acceso), medio, prov.nombre, titular.dni, titular.mayor_edad, costo),
        ...listaNoches(e.ingreso, e.salida).map(f => env.DB.prepare('INSERT INTO noches (fecha, reserva_id) VALUES (?, ?)').bind(claveNoche(f, origen), id)),
        env.DB.prepare('INSERT INTO idempotencia (clave, reserva_id, creada) VALUES (?, ?, ?)').bind(clave, id, t),
        evento(env, id, 'reserva_iniciada', { medio, vence, proveedor: prov.nombre, verificacion: vivo.detalle })
      ]);
      numero = n;
    } catch (err) {
      const msg = String(err && err.message || err);
      if (/reservas\.numero|idx_reservas_numero/i.test(msg)) continue; // número repetido: se genera otro
      if (/UNIQUE|PRIMARY KEY|constraint/i.test(msg)) {
        const otra = await env.DB.prepare('SELECT reserva_id FROM idempotencia WHERE clave = ?').bind(clave).first();
        if (otra) return await respuestaInicio(env, otra.reserva_id, cors, 200);
        throw new ErrorUsuario('no_disponible', 'Otra persona acaba de reservar alguna de esas noches. Elegí otras fechas.', 409);
      }
      throw err;
    }
  }
  if (!numero) throw new Error('No se pudo generar un número de reserva único');
  console.log('reserva: noches retenidas', numero, origen, medio);

  // c) Retención provisional en el gestor de canales (si lo hay). Si no responde, se cancela todo: no se cobra.
  let r = await fila(env, id);
  const ret = await retenerEnGestor(env, r, prov);
  if (ret.estado === 'ocupado') {
    await cancelarInterna(env, id, 'ocupado_en_gestor');
    throw new ErrorUsuario('no_disponible', 'Esas fechas acaban de ocuparse en otra plataforma. Elegí otras fechas.', 409);
  }
  if (ret.estado === 'error') {
    await cancelarInterna(env, id, 'gestor_sin_respuesta');
    throw new ErrorUsuario('gestor_no_disponible', 'No pudimos reservar las fechas en este momento. Probá en unos minutos o usá «Necesito ayuda».', 503);
  }

  // d) Pago. Mercado Pago sigue en modo prueba (doble traba). Si falla, la retención sigue y el huésped reintenta.
  r = await fila(env, id);
  if (medio === 'mercadopago') {
    try { await generarOrden(env, id, acceso); console.log('reserva: orden de Mercado Pago creada', numero, origen); }
    catch (err) {
      console.warn('reserva: orden de Mercado Pago NO generada', numero, err && err.codigo || '', String(err && err.message || err).slice(0, 160));
      await evento(env, id, 'orden_no_generada', { error: String(err && err.message || err).slice(0, 200) }).run();
    }
  } else {
    ctx.waitUntil(avisarDuenos(env, [`🏦 ${etiqueta(r)} · Nueva solicitud por TRANSFERENCIA (Naranja X)`,
      `${fmtFecha(r.ingreso)} → ${fmtFecha(r.salida)} · ${r.noches} noches · ${r.huespedes} huéspedes`,
      `Seña esperada: ${fmtPesos(r.sena)} (total ${fmtPesos(r.total)})`,
      `Tiene hasta las ${new Date(r.vence_en).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' })} para subir el comprobante; si no, las fechas se liberan solas.`,
      `${r.nombre} · ${r.telefono}`, 'Todavía no hace falta hacer nada: te aviso cuando suba el comprobante.', panelUrl(env)].filter(Boolean).join('\n')));
  }
  ctx.waitUntil(notificarHuesped(env, medio === 'transferencia' ? 'transferencia_pendiente' : 'reserva_iniciada', { numero, telefono: r.telefono, email: r.email }));
  return await respuestaInicio(env, id, cors, 201);
}

async function respuestaInicio(env, id, cors, status) {
  const r = await fila(env, id);
  if (!r || !r.numero) return json({ error: 'no_encontrado' }, 404, cors);
  const v = await vistaHuesped(env, r);
  return json({ ...v, acceso: await tokenAcceso(env, id) }, status, cors);
}

export const fila = (env, id) => env.DB.prepare('SELECT * FROM reservas WHERE id = ?').bind(id).first();

async function retenerEnGestor(env, r, prov) {
  let res = await prov.retener(r);
  if (res.estado === 'error') {
    // Un reintento ante cortes momentáneos. Antes se borra una posible retención creada cuya respuesta se perdió
    // (si no, el reintento la vería como "ocupado" y quedaría una retención huérfana cerrando los canales).
    const limpio = await prov.limpiar(r);
    res = limpio.ok ? await prov.retener(r) : { estado: 'error', detalle: 'no se pudo verificar una retención anterior: ' + limpio.detalle };
  }
  const cm = { retenida: 'retenida', no_aplica: 'no_aplica', ocupado: 'no_aplica', error: 'error_retencion' }[res.estado] || 'error_retencion';
  await env.DB.batch([
    env.DB.prepare('UPDATE reservas SET cm_estado = ?, cm_ref = COALESCE(?, cm_ref), actualizada = ? WHERE id = ?').bind(cm, res.ref || null, ahora(), r.id),
    evento(env, r.id, 'gestor_retencion', { proveedor: prov.nombre, estado: res.estado, ref: res.ref || null, detalle: res.detalle || null })
  ]);
  return res;
}

// Cancela una reserva que todavía no tiene seña acreditada: libera noches y deja pendiente la liberación en el gestor.
async function cancelarInterna(env, id, motivo, estado = 'cancelada') {
  const t = ahora();
  await env.DB.batch([
    env.DB.prepare(`UPDATE reservas SET estado = ?, vence_en = NULL, actualizada = ?,
      cm_estado = CASE cm_estado WHEN 'retenida' THEN 'liberacion_pendiente' ELSE cm_estado END WHERE id = ?`).bind(estado, t, id),
    env.DB.prepare('DELETE FROM noches WHERE reserva_id = ?').bind(id),
    evento(env, id, 'reserva_cancelada', { motivo })
  ]);
  await procesarGestor(env, id);
}

/* ---------- 2) Enlace privado del huésped ---------- */

export async function reservaPorAcceso(req, env) {
  const t = (req.headers.get('x-acceso') || '').trim();
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(t)) return null;
  return env.DB.prepare('SELECT * FROM reservas WHERE acceso_hash = ?').bind(await sha256(t)).first();
}

export async function miReserva(req, env, cors) {
  const r = await reservaPorAcceso(req, env);
  if (!r) return json({ error: 'no_encontrado', mensaje: 'No encontramos esa reserva. Revisá el enlace.' }, 404, cors);
  return json(await vistaHuesped(env, r), 200, cors);
}

export async function pagarMiReserva(req, env, cors) {
  const r = await reservaPorAcceso(req, env);
  if (!r) return json({ error: 'no_encontrado' }, 404, cors);
  if (r.medio_pago !== 'mercadopago' || !['bloqueo', 'pendiente_pago'].includes(r.estado)) throw new ErrorUsuario('estado_invalido', 'Esta reserva no admite un pago ahora.', 409);
  if (!(Date.parse(r.vence_en) > Date.now())) throw new ErrorUsuario('vencida', 'El plazo para pagar venció. Volvé a elegir las fechas.', 409);
  if (r.estado === 'bloqueo') await generarOrden(env, r.id, await tokenAcceso(env, r.id));
  return json(await vistaHuesped(env, await fila(env, r.id)), 200, cors);
}

// El huésped puede liberar SUS fechas si todavía no pagó (por ejemplo, tras un rechazo o si cambió de planes).
// Nunca con un pago acreditado o en proceso: antes se consulta el estado real de la orden en Mercado Pago.
export async function cancelarMiReserva(req, env, cors) {
  const r = await reservaPorAcceso(req, env);
  if (!r) return json({ error: 'no_encontrado' }, 404, cors);
  if (!['bloqueo', 'pendiente_pago'].includes(r.estado)) throw new ErrorUsuario('estado_invalido', 'Esta reserva ya no se puede liberar desde acá.', 409);
  if (r.mp_order_id && r.mp_order_id !== 'creando') {
    const o = await mpFetch(env, `/v1/orders/${encodeURIComponent(r.mp_order_id)}`, { prod: esProd(r) });
    const st = o.data && o.data.status, pagos = (o.data && o.data.transactions && o.data.transactions.payments) || [];
    if (!o.ok || st === 'processed' || st === 'processing' || pagos.some(p => p.status === 'processing' || p.status === 'processed')) {
      throw new ErrorUsuario('pago_en_curso', 'Hay un pago en curso o acreditado: no se pueden liberar las fechas. Esperá unos minutos.', 409);
    }
    const c = await mpFetch(env, `/v1/orders/${encodeURIComponent(r.mp_order_id)}/cancel`, { method: 'POST', idempotencia: `cancelar-${r.mp_order_id}`, prod: esProd(r) });
    if (!c.ok && c.status !== 409) throw new ErrorUsuario('mp_error', 'No pudimos cancelar el pago pendiente. Probá de nuevo en un momento.', 502);
  }
  await cancelarInterna(env, r.id, 'liberada_por_huesped');
  return json(await vistaHuesped(env, await fila(env, r.id)), 200, cors);
}

const TEXTO_ESTADO = {
  bloqueo: 'Fechas retenidas · falta pagar la seña',
  pendiente_pago: 'Fechas retenidas · falta pagar la seña',
  pago_en_proceso: 'Mercado Pago está procesando tu pago',
  pago_verificado: 'Recibimos tu seña · verificación final de disponibilidad en curso',
  confirmada: 'Reserva confirmada',
  vencida: 'El plazo para pagar venció y las fechas se liberaron',
  cancelada: 'Reserva cancelada',
  conflicto: 'Recibimos tu pago, pero hubo un problema de disponibilidad'
};

export async function vistaHuesped(env, r) {
  const casa = await datosCasa(env);
  const vigente = r.vence_en && Date.parse(r.vence_en) > Date.now();
  const rechazado = r.estado === 'pendiente_pago' && (r.mp_estado === 'action_required' || r.mp_estado === 'failed');
  const trf = esTransferencia(r);
  let texto = TEXTO_ESTADO[r.estado] || r.estado;
  // Etapas distintas para el huésped: una solicitud pendiente NUNCA se presenta como reserva confirmada.
  let etapa = { bloqueo: 'pendiente_pago', pendiente_pago: 'pendiente_pago', pago_en_proceso: 'pago_en_proceso', pago_verificado: 'pago_verificado',
    confirmada: 'confirmada', vencida: 'vencida', cancelada: 'cancelada', conflicto: 'conflicto' }[r.estado] || r.estado;
  if (trf && r.estado === 'bloqueo') { texto = 'Solicitud pendiente de transferencia · todavía no es una reserva'; etapa = 'transferencia_pendiente'; }
  if (trf && r.estado === 'pago_en_proceso') { texto = 'Comprobante recibido · pendiente de verificación'; etapa = 'comprobante_recibido'; }
  if (trf && r.estado === 'vencida') {
    texto = r.excepcion === 'pago_tardio' ? 'Comprobante recibido fuera de plazo · lo estamos revisando' : 'El plazo de 60 minutos venció sin comprobante y las fechas se liberaron';
    if (r.excepcion === 'pago_tardio') etapa = 'comprobante_tardio';
  }
  if (rechazado) texto = 'Tu pago no se aprobó: podés intentar con otra tarjeta o medio';
  if (r.estado === 'cancelada') texto = r.excepcion === 'arrepentimiento' ? 'Reserva revocada por tu solicitud de arrepentimiento'
    : /^transferencia_rechazada/.test(r.excepcion || '') ? 'No pudimos verificar tu transferencia: la solicitud quedó sin efecto. Si transferiste, escribinos por WhatsApp.'
    : 'Liberaste las fechas: la reserva quedó sin efecto';
  // WhatsApp del anfitrión: lo decide el servidor según el estado real en la base (nunca el navegador).
  //  · Transferencia: apenas el comprobante quedó registrado.  · Mercado Pago: cuando el servidor verificó el pago aprobado.
  const conWhatsApp = casa.contacto && (trf
    ? !!r.comprobante_en && (['pago_en_proceso', 'pago_verificado', 'confirmada', 'conflicto'].includes(r.estado) || (r.estado === 'vencida' && r.excepcion === 'pago_tardio'))
    : ['pago_verificado', 'confirmada', 'conflicto'].includes(r.estado) && r.pagado > 0);
  const nComp = trf ? (await env.DB.prepare('SELECT COUNT(*) n FROM comprobantes WHERE reserva_id = ?').bind(r.id).first()).n : 0;
  const v = {
    numero: r.numero, estado: r.estado, etapa, estado_texto: texto, prueba: r.origen === 'prueba',
    ingreso: r.ingreso, salida: r.salida, noches: r.noches, adultos: r.adultos, menores: r.menores, huespedes: r.huespedes,
    precio_noche: r.precio_noche, total: r.total, sena: r.sena, saldo: r.saldo, pagado: r.pagado, moneda: r.moneda,
    medio_pago: r.medio_pago, vence_en: (['bloqueo', 'pendiente_pago'].includes(r.estado) || (r.estado === 'pago_en_proceso' && !trf)) ? r.vence_en : null,
    nombre: r.nombre, horarios: casa.horarios,
    contacto_anfitrion: conWhatsApp ? { whatsapp: casa.contacto.whatsapp, visible: casa.contacto.whatsapp_visible || null, nombre: casa.contacto.gestor || null, texto: textoWhatsApp(r, texto) } : null,
    en_revision: (r.estado === 'pago_verificado' && !!r.excepcion) || (trf && r.estado === 'pago_en_proceso'),
    puede_liberar: ['bloqueo', 'pendiente_pago'].includes(r.estado) && vigente,
    // Subida del comprobante: obligatoria dentro de los 60 minutos; se admite uno adicional en revisión y, si venció, uno tardío (revisión manual).
    subir_comprobante: !trf || nComp >= 3 ? null
      : r.estado === 'bloqueo' && vigente ? 'obligatorio'
      : r.estado === 'pago_en_proceso' ? 'adicional'
      : r.estado === 'vencida' && !r.comprobante_en && Date.now() - Date.parse(r.creada) < 72 * 3600e3 ? 'tardio' : null,
    comprobante_recibido: trf && r.comprobante_en ? { recibido_en: r.comprobante_en, archivos: nComp, mensaje: r.estado === 'pago_en_proceso' ? MENSAJE_COMPROBANTE : null } : null,
    pago: null, transferencia: null, confirmacion: null, pago_acreditado: null
  };
  if (r.estado === 'pago_verificado' && r.pagado > 0) {
    // Comprobante del PAGO (no de la estadía): la reserva todavía no está confirmada.
    v.pago_acreditado = { monto: r.pagado, acreditada_en: r.acreditada_en || null, medio: r.medio_pago, referencia: r.mp_order_id && r.mp_order_id !== 'creando' ? r.mp_order_id : null };
  }
  if (r.medio_pago === 'mercadopago' && ['bloqueo', 'pendiente_pago'].includes(r.estado) && vigente) {
    v.pago = { checkout_url: r.mp_checkout_url || null, rechazado, generar: !r.mp_checkout_url };
  }
  if (r.medio_pago === 'transferencia' && r.estado === 'bloqueo' && vigente && casa.reserva && casa.reserva.pago) {
    v.transferencia = { entidad: casa.reserva.pago.entidad || 'Naranja X', alias: casa.reserva.pago.alias, titular: casa.reserva.pago.titular, monto: r.sena, total: r.total, vence_en: r.vence_en };
  }
  if (r.estado === 'confirmada') {
    const pago = (casa.reserva && casa.reserva.pago) || {};
    v.confirmacion = { confirmada_en: r.confirmada_en, direccion: casa.ubicacion && casa.ubicacion.direccion, mapa: casa.ubicacion && casa.ubicacion.mapa,
      coordenadas: casa.ubicacion && casa.ubicacion.coordenadas, zona: casa.ubicacion && casa.ubicacion.zona, saldo_al_ingresar: r.saldo, sena_acreditada: r.pagado,
      total: r.total, formas_pago_saldo: ['Efectivo', `Transferencia a ${pago.entidad || 'Naranja X'}${pago.alias ? ` (alias ${pago.alias})` : ''}`],
      saldo_cuando: 'Al momento del ingreso (check-in)' };
  }
  if (r.estado === 'conflicto' || (r.estado === 'cancelada' && r.excepcion === 'arrepentimiento')) {
    // Al huésped se le informa la devolución tal como está: "en curso" hasta que Mercado Pago la confirme.
    const dv = await env.DB.prepare("SELECT estado, monto, ejecutada_en FROM devoluciones WHERE reserva_id = ? AND estado <> 'descartada' ORDER BY id DESC LIMIT 1").bind(r.id).first();
    v.devolucion = dv ? { estado: dv.estado === 'realizada' ? 'realizada' : 'en_curso', monto: dv.monto, ejecutada_en: dv.ejecutada_en } : null;
  }
  return v;
}

/* ---------- 2 bis) «Necesito ayuda»: soporte antes del pago, sin exponer el WhatsApp del anfitrión ----------
   El mensaje llega a los dueños por Telegram con los datos de contacto que deja el visitante. Turnstile y límite por persona. */
export async function enviarAyuda(req, env, cors) {
  const esPrueba = await claveDePruebaValida(req, env);
  if (!esPrueba) await limitar(env.LIMITE_BLOQUEOS, req);
  // Quien tiene una reserva (enlace privado válido) siempre puede pedir ayuda; el número se toma de la base, no del navegador.
  const propia = req.headers.get('x-acceso') ? await reservaPorAcceso(req, env) : null;
  if (!esPrueba && !propia && env.MODO_RESERVA !== 'instantanea') throw new ErrorUsuario('no_habilitado', 'Este canal todavía no está habilitado.', 403);
  const body = await leerJson(req);
  if (propia) body.numero = propia.numero;
  const ts = await verificarTurnstile(env, body.turnstile, req.headers.get('cf-connecting-ip'));
  if (!ts.ok) throw new ErrorUsuario('verificacion_fallida', 'No pudimos verificar que no seas un robot. Completá la verificación y probá de nuevo.', 403);
  const limpiar = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  const nombre = limpiar(body.nombre, 100), contacto = limpiar(body.contacto, 120), mensaje = limpiar(body.mensaje, 1000), numero = limpiar(body.numero, 20).toUpperCase();
  if (nombre.length < 2) throw new ErrorUsuario('nombre_invalido', 'Completá tu nombre.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contacto) && contacto.replace(/\D/g, '').length < 8) throw new ErrorUsuario('contacto_invalido', 'Dejanos un correo o un teléfono para responderte.');
  if (mensaje.length < 5) throw new ErrorUsuario('mensaje_invalido', 'Contanos en qué te podemos ayudar.');
  const r = await avisarDuenos(env, [`🆘 ${esPrueba || (propia && propia.origen === 'prueba') ? '🧪 PRUEBA · ' : ''}Consulta desde la web${propia ? ` (reserva ${({ bloqueo: 'retenida, sin pagar', pendiente_pago: 'esperando el pago', pago_en_proceso: 'pago en revisión', pago_verificado: 'seña acreditada', confirmada: 'confirmada', vencida: 'vencida', cancelada: 'liberada', conflicto: 'en conflicto' })[propia.estado] || propia.estado})` : ' (antes de reservar)'}`,
    `${nombre} · ${contacto}`, /^CC-\d{6}-[A-Z0-9]{4}$/.test(numero) ? `Reserva ${numero}` : null, `«${mensaje}»`,
    'Respondé por el medio que dejó.'].filter(Boolean).join('\n'));
  if (!r || !r.ok) throw new ErrorUsuario('ayuda_no_enviada', 'No pudimos enviar tu consulta en este momento. Probá de nuevo en unos minutos.', 503);
  console.log('ayuda: consulta enviada a los dueños', esPrueba ? '(prueba)' : '');
  return json({ ok: true, mensaje: 'Recibimos tu consulta. Te respondemos a la brevedad por el medio que nos dejaste.' }, 200, cors);
}

/* ---------- 3) Confirmación automática segura ---------- */

export async function marcarExcepcion(env, r, motivo, explicacion) {
  const nueva = r.excepcion !== motivo;
  await env.DB.batch([
    env.DB.prepare('UPDATE reservas SET revision_manual = 1, excepcion = ?, excepcion_avisada = 1, actualizada = ? WHERE id = ?').bind(motivo, ahora(), r.id),
    evento(env, r.id, 'excepcion', { motivo, explicacion })
  ]);
  if (nueva || !r.excepcion_avisada) {
    await avisarDuenos(env, [`⚠️ ${etiqueta(r)} · Requiere su revisión`, explicacion,
      `${fmtFecha(r.ingreso)} → ${fmtFecha(r.salida)} · seña ${fmtPesos(r.sena)} · ${r.nombre} · ${r.telefono}`, panelUrl(env)].filter(Boolean).join('\n'));
  }
  return 'excepcion:' + motivo;
}

export async function intentarConfirmacion(env, id) {
  let r = await fila(env, id);
  if (!r || r.estado !== 'pago_verificado') return 'sin_cambios';
  if (esPruebaProductiva(r)) return pruebaProductivaPagada(env, r);
  // MODELO SIN GESTOR (por defecto): con la seña verificada en Mercado Pago, se revalida y se CONFIRMA sola. Después los
  // dueños bloquean Booking y Airbnb a mano (aviso por Telegram); ese bloqueo no condiciona la confirmación.
  if ((env.MODELO_CALENDARIO || 'manual') !== 'gestor') return confirmarSinGestor(env, r);
  const autorizada = r.origen === 'prueba' ? env.CONFIRMACION_AUTOMATICA_PRUEBAS === 'true' : env.CONFIRMACION_AUTOMATICA === 'true';
  if (!autorizada) return marcarExcepcion(env, r, 'confirmacion_manual', `💰 Seña acreditada. La confirmación automática está apagada: confirmala desde el panel.`);
  if (await reservasPausadas(env)) return marcarExcepcion(env, r, 'pausa_de_emergencia', '💰 Seña acreditada, pero las reservas automáticas están en PAUSA de emergencia. Revisá y confirmá desde el panel.');
  const prov = proveedorPara(env, r);
  if (!prov.bloqueaCanales) {
    return marcarExcepcion(env, r, 'sin_gestor_verificado', 'Seña acreditada, pero la disponibilidad depende de calendarios iCal (sin gestor de canales verificado). Revisá Booking y Airbnb, cerrá las fechas y confirmá desde el panel.');
  }
  if (r.cm_estado !== 'retenida' && r.cm_estado !== 'confirmada') {
    // Pago tardío o retención perdida: se intenta volver a retener en el gestor antes de confirmar.
    const ret = await retenerEnGestor(env, r, prov);
    if (ret.estado === 'ocupado') return conflictoPostPago(env, r, 'ocupado_en_gestor');
    if (ret.estado !== 'retenida') return marcarExcepcion(env, r, 'gestor_no_retuvo', `Seña acreditada, pero el gestor de canales no pudo retener las fechas (${ret.detalle || ret.estado}). No se confirmó.`);
    r = await fila(env, id);
  }
  const c = await prov.consultar({ ingreso: r.ingreso, salida: r.salida, excluirRef: r.cm_ref });
  if (c.estado === 'ocupado') return conflictoPostPago(env, r, 'ocupado_en_gestor');
  if (c.estado !== 'libre') return marcarExcepcion(env, r, 'disponibilidad_dudosa', `Seña acreditada, pero no se pudo verificar la disponibilidad (${c.detalle}). No se confirmó automáticamente.`);
  const conf = await prov.confirmar(r);
  if (!conf.ok) return marcarExcepcion(env, r, 'gestor_no_confirmo', `Seña acreditada, pero el gestor de canales no registró la confirmación (${conf.detalle}). Las fechas siguen retenidas como provisionales.`);
  return confirmar(env, r, 'automatica');
}

/* ---------- Prueba productiva controlada ----------
   Un cobro REAL de importe mínimo para comprobar Mercado Pago productivo (orden, pago, webhook firmado, devolución).
   Aislada: noches de prueba "P:" en fechas lejanas (no bloquean ni se exportan), nunca se confirma como estadía y la
   devolución completa queda lista en el panel. Solo se puede crear con PRUEBA_REAL_HABILITADA = "true". */
async function crearPruebaProductiva(env, quien) {
  if (env.PRUEBA_REAL_HABILITADA !== 'true') throw new ErrorUsuario('prueba_real_no_autorizada', 'La prueba productiva no está autorizada (PRUEBA_REAL_HABILITADA está apagado).', 403);
  const monto = Number(env.PRUEBA_REAL_MONTO || 0);
  if (!(monto >= 10 && monto <= 2000)) throw new ErrorUsuario('monto_prueba', 'Configurá PRUEBA_REAL_MONTO entre 10 y 2000.', 403);
  const activa = await env.DB.prepare("SELECT numero FROM reservas WHERE origen = 'prueba' AND mp_entorno = 'produccion' AND estado IN ('bloqueo','pendiente_pago','pago_en_proceso','pago_verificado') AND NOT EXISTS (SELECT 1 FROM devoluciones d WHERE d.reserva_id = reservas.id AND d.estado = 'realizada')").first();
  if (activa) throw new ErrorUsuario('prueba_en_curso', `Ya hay una prueba productiva en curso (${activa.numero}). Terminala o dejala vencer antes de crear otra.`, 409);
  const n = (await env.DB.prepare("SELECT COUNT(*) n FROM reservas WHERE mp_entorno = 'produccion' AND origen = 'prueba'").first()).n;
  const ingreso = addDays('2035-01-05', n * 3), salida = addDays(ingreso, 2);
  const id = crypto.randomUUID(), t = ahora(), vence = new Date(Date.now() + 30 * 60e3).toISOString(), acceso = await tokenAcceso(env, id);
  let numero = null;
  for (let i = 0; i < 4 && !numero; i++) {
    const nn = numeroSolicitud(ingreso);
    try {
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO reservas (id, creada, actualizada, estado, ingreso, salida, noches, adultos, menores, huespedes, precio_noche, total, sena, saldo,
          moneda, nombre, telefono, email, observaciones, vence_en, origen, numero, acceso_hash, modo, medio_pago, cm_proveedor, cm_estado, mp_entorno)
          VALUES (?, ?, ?, 'bloqueo', ?, ?, 2, 1, 0, 1, ?, ?, ?, ?, 'ARS', 'PRUEBA PRODUCTIVA (dueños)', '-', '', ?, ?, 'prueba', ?, ?, 'instantanea', 'mercadopago', 'simulado', 'no_aplica', 'produccion')`)
          .bind(id, t, t, ingreso, salida, monto, monto * 2, monto, monto, 'Cobro real de prueba creado por ' + quien, vence, nn, await sha256(acceso)),
        ...listaNoches(ingreso, salida).map(f => env.DB.prepare('INSERT INTO noches (fecha, reserva_id) VALUES (?, ?)').bind(claveNoche(f, 'prueba'), id)),
        evento(env, id, 'prueba_productiva_creada', { por: quien, monto })
      ]);
      numero = nn;
    } catch (e) { if (!/numero/i.test(String(e && e.message))) throw e; }
  }
  const o = await generarOrden(env, id, acceso);
  const r = await fila(env, id);
  await avisarDuenos(env, `🧪💵 PRUEBA PRODUCTIVA creada por ${quien}: cobro REAL de ${fmtPesos(monto)} (${numero}). Pagala desde una cuenta compradora DISTINTA de la vendedora. No es una estadía.`);
  return { numero, monto, checkout_url: r.mp_checkout_url, enlace: `${env.SITE_URL.replace(/\/$/, '')}/reserva.html?n=${encodeURIComponent(numero)}&a=${encodeURIComponent(acceso)}`, vence };
}

async function pruebaProductivaPagada(env, r) {
  const t = ahora();
  await env.DB.batch([
    env.DB.prepare("UPDATE reservas SET revision_manual = 1, excepcion = 'prueba_productiva', excepcion_avisada = 1, actualizada = ? WHERE id = ?").bind(t, r.id),
    env.DB.prepare('DELETE FROM noches WHERE reserva_id = ?').bind(r.id),
    env.DB.prepare(`INSERT INTO devoluciones (reserva_id, mp_order_id, mp_pago_id, monto, motivo, creada) VALUES (?, ?, NULL, ?, 'prueba_productiva', ?)
      ON CONFLICT (mp_order_id, motivo) DO NOTHING`).bind(r.id, r.mp_order_id, r.pagado, t),
    evento(env, r.id, 'prueba_productiva_pagada', { monto: r.pagado })
  ]);
  await avisarDuenos(env, [`🧪💵 PRUEBA PRODUCTIVA · pago REAL verificado en Mercado Pago: ${fmtPesos(r.pagado)} (${r.numero}, orden ${r.mp_order_id}).`,
    'No es una estadía: no se confirmó ninguna reserva ni se bloqueó ninguna fecha.',
    'Ahora devolvela: panel → Resumen → Devoluciones pendientes → «Devolver con Mercado Pago».', panelUrl(env)].filter(Boolean).join('\n'));
  return 'prueba_productiva';
}

/* ---------- 3 bis) Sin gestor de canales: confirmación automática y bloqueo manual POSTERIOR ----------
   Se confirma solo si: la confirmación automática está autorizada, no hay pausa de emergencia, la seña verificada en
   Mercado Pago cubre la seña, las noches siguen retenidas en D1 para esta reserva y los calendarios importados de Booking
   y Airbnb (consultados en vivo, sin contar el reflejo de nuestra propia exportación) no muestran otra reserva.
   iCal NO es instantáneo: hasta que los dueños bloquean a mano existe riesgo de superposición. */
async function confirmarSinGestor(env, r) {
  const autorizada = r.origen === 'prueba' ? env.CONFIRMACION_AUTOMATICA_PRUEBAS === 'true' : env.CONFIRMACION_AUTOMATICA === 'true';
  if (!autorizada) return marcarExcepcion(env, r, 'confirmacion_manual', '💰 Seña acreditada. La confirmación automática está apagada: confirmala desde el panel.');
  if (await reservasPausadas(env)) return marcarExcepcion(env, r, 'pausa_de_emergencia', '💰 Seña acreditada, pero las reservas automáticas están en PAUSA de emergencia. Revisá y confirmá desde el panel.');
  if (!(Number(r.pagado) >= Number(r.sena))) return marcarExcepcion(env, r, 'sena_incompleta', `Pago recibido por ${fmtPesos(r.pagado)}, menor que la seña (${fmtPesos(r.sena)}). No se confirmó.`);
  const n = (await env.DB.prepare('SELECT COUNT(*) n FROM noches WHERE reserva_id = ?').bind(r.id).first()).n;
  if (n !== r.noches) return marcarExcepcion(env, r, 'sin_retencion', 'Seña acreditada, pero las noches ya no figuran retenidas para esta reserva. No se confirmó: revisá el detalle.');
  // Revisión inmediatamente antes de confirmar (la información más reciente disponible de cada plataforma).
  let vivo;
  try { vivo = await proveedorPara(env, r).consultar({ ingreso: r.ingreso, salida: r.salida, propia: true }); } catch (e) { vivo = { estado: 'duda', detalle: String(e && e.message || e).slice(0, 80) }; }
  await env.DB.prepare('UPDATE reservas SET verificacion_vivo = ? WHERE id = ?').bind(`${vivo.estado}: ${vivo.detalle || ''}`.slice(0, 200), r.id).run();
  if (vivo.estado === 'ocupado') return conflictoPostPago(env, r, 'ocupado_en_calendario_importado');
  // Ocupación ambigua (p. ej. un cierre de Booking sin datos): no se confirma ni se devuelve nada solo; revisión urgente.
  if (vivo.estado === 'ambiguo') return marcarExcepcion(env, r, 'ocupacion_ambigua', `🚨 URGENTE: seña acreditada, pero un calendario muestra esas fechas cerradas sin indicar si es una reserva (${vivo.detalle}). NO se confirmó ni se devolvió nada: revisá Booking/Airbnb y, desde el panel, confirmala o tocá «Hay conflicto».`);
  // Calendario sin respuesta: no se confirma una estadía cuya disponibilidad no se pudo verificar. Revisión urgente.
  if (vivo.estado !== 'libre') return marcarExcepcion(env, r, 'disponibilidad_no_verificada', `🚨 URGENTE: seña acreditada, pero no se pudo verificar la disponibilidad externa (${vivo.detalle}). NO se confirmó: revisá Booking y Airbnb y confirmala desde el panel (o «Hay conflicto»).`);
  return confirmar(env, r, 'automatica', vivo);
}

// Aviso PRIORITARIO de reserva confirmada (modelo sin gestor). Si Telegram falla no se marca como enviado y la tarea
// automática lo reintenta cada minuto hasta que salga.
export async function avisoConfirmada(env, r, vivo) {
  const v = vivo || {};
  const texto = [
    '✅ NUEVA RESERVA CONFIRMADA — CASA CAMPO LAS MARAVILLAS',
    r.origen === 'prueba' ? '🧪 PRUEBA: no es una reserva real.' : null,
    `Número de reserva: ${r.numero}`,
    `Huésped: ${r.nombre} · ${r.telefono}`,
    `Ingreso: ${fmtFecha(r.ingreso)}`,
    `Salida: ${fmtFecha(r.salida)}`,
    `Cantidad de huéspedes: ${r.huespedes} (${r.noches} noches)`,
    `Total: ${fmtPesos(r.total)}`,
    `Seña acreditada: ${fmtPesos(r.pagado || r.sena)} (${r.medio_pago === 'transferencia' ? 'transferencia' : 'Mercado Pago'})`,
    `Saldo al ingresar: ${fmtPesos(r.saldo)}`,
    '',
    '⚠️ ACCIÓN NECESARIA: bloquear inmediatamente estas fechas en Booking y Airbnb.',
    r.medio_pago === 'transferencia' ? `Confirmada por ${r.confirmada_por || 'el panel'}. Escribile al huésped por WhatsApp para avisarle (también lo ve en su enlace privado).`
      : 'El huésped ya recibió su confirmación. No es necesario verificar el pago ni confirmar nuevamente la reserva.',
    v.reflejo ? 'ℹ️ Una plataforma ya mostraba estas fechas como bloqueo importado desde nuestra web (no es otra reserva).' : null,
    env.ENLACE_CALENDARIO_BOOKING ? `Booking: ${env.ENLACE_CALENDARIO_BOOKING}` : null,
    env.ENLACE_CALENDARIO_AIRBNB ? `Airbnb: ${env.ENLACE_CALENDARIO_AIRBNB}` : null
  ].filter(x => x !== null).join('\n');
  const res = await avisarDuenos(env, texto);
  if (res && res.ok) await env.DB.prepare('UPDATE reservas SET aviso_bloqueo_en = ? WHERE id = ?').bind(ahora(), r.id).run();
  return res;
}

// Tarea automática: reenvía los avisos de reserva confirmada que Telegram no entregó (hasta 7 días).
export async function recordarBloqueos(env) {
  if ((env.MODELO_CALENDARIO || 'manual') === 'gestor') return;
  const desde = new Date(Date.now() - 7 * 864e5).toISOString();
  const { results } = await env.DB.prepare(`SELECT * FROM reservas WHERE estado = 'confirmada' AND acreditada_en IS NOT NULL AND aviso_bloqueo_en IS NULL
    AND confirmada_en > ? ORDER BY confirmada_en LIMIT 20`).bind(desde).all();
  for (const r of results) await avisoConfirmada(env, r);
}

export async function confirmar(env, r, por, vivo) {
  const t = ahora();
  const res = await env.DB.prepare(`UPDATE reservas SET estado = 'confirmada', confirmada_en = ?, confirmada_por = ?, revision_manual = 0, excepcion = NULL,
    acreditada_en = COALESCE(acreditada_en, ?), cm_estado = CASE WHEN cm_estado = 'retenida' THEN 'confirmada' ELSE cm_estado END, actualizada = ?
    WHERE id = ? AND estado = 'pago_verificado'`).bind(t, por, t, t, r.id).run();
  if (!res.meta.changes) return 'sin_cambios'; // otra ejecución ya la confirmó (webhook repetido): no se repiten avisos
  await evento(env, r.id, 'reserva_confirmada', { por }).run();
  await notificarHuesped(env, 'reserva_confirmada', { numero: r.numero, telefono: r.telefono, email: r.email });
  if ((env.MODELO_CALENDARIO || 'manual') !== 'gestor') {
    await avisoConfirmada(env, await fila(env, r.id), vivo);
  } else {
    await avisarDuenos(env, [`✅ ${etiqueta(r)} · Reserva CONFIRMADA ${por === 'automatica' ? 'automáticamente' : 'por ' + por}`,
      `${fmtFecha(r.ingreso)} → ${fmtFecha(r.salida)} · ${r.noches} noches · ${r.huespedes} huéspedes`,
      `Seña ${fmtPesos(r.sena)} (${r.medio_pago === 'transferencia' ? 'transferencia' : 'Mercado Pago'}) · saldo ${fmtPesos(r.saldo)} al ingresar`,
      `${r.nombre} · ${r.telefono}`, 'No hace falta hacer nada.'].join('\n'));
  }
  return 'confirmada';
}

async function conflictoPostPago(env, r, motivo) {
  const t = ahora();
  await env.DB.batch([
    env.DB.prepare(`UPDATE reservas SET estado = 'conflicto', revision_manual = 1, excepcion = ?, vence_en = NULL, actualizada = ?,
      cm_estado = CASE cm_estado WHEN 'retenida' THEN 'liberacion_pendiente' ELSE cm_estado END WHERE id = ?`).bind(motivo, t, r.id),
    env.DB.prepare('DELETE FROM noches WHERE reserva_id = ?').bind(r.id),
    env.DB.prepare(`INSERT INTO devoluciones (reserva_id, mp_order_id, mp_pago_id, monto, motivo, creada) VALUES (?, ?, NULL, ?, ?, ?)
      ON CONFLICT (mp_order_id, motivo) DO NOTHING`).bind(r.id, r.mp_order_id || ('TRANSFERENCIA-' + r.id.slice(0, 8)), r.pagado || r.sena, motivo, t),
    evento(env, r.id, 'conflicto_requiere_devolucion', { motivo })
  ]);
  await procesarGestor(env, r.id);
  await avisarDuenos(env, [`🚨 ${etiqueta(r)} · CONFLICTO de disponibilidad con seña pagada`,
    `${fmtFecha(r.ingreso)} → ${fmtFecha(r.salida)}: las fechas se ocuparon en otro canal.`,
    env.DEVOLUCION_AUTOMATICA === 'true' ? `Se intenta devolver el 100 % (${fmtPesos(r.pagado || r.sena)}) en Mercado Pago; te aviso cuando lo confirme.`
      : `Corresponde devolver el 100 % (${fmtPesos(r.pagado || r.sena)}): tocá «Devolver con Mercado Pago» en el panel y avisá a ${r.nombre} · ${r.telefono}.`, panelUrl(env)].filter(Boolean).join('\n'));
  await devolverSiCorresponde(env, r.id, motivo);
  return 'conflicto';
}

// Conflictos detectados al procesar el pago (index.js: importe incorrecto, pago tardío con fechas tomadas, etc.).
export async function avisarConflictoPago(env, id, motivo) {
  const r = await fila(env, id); if (!r) return;
  await env.DB.prepare('UPDATE reservas SET excepcion = ?, excepcion_avisada = 1 WHERE id = ?').bind(motivo, id).run();
  await avisarDuenos(env, [`🚨 ${etiqueta(r)} · Pago recibido con PROBLEMA (${motivo})`,
    `${fmtFecha(r.ingreso)} → ${fmtFecha(r.salida)} · ${r.nombre} · ${r.telefono}`,
    'No se confirmó. La devolución queda pendiente en el panel hasta que Mercado Pago la confirme.', panelUrl(env)].filter(Boolean).join('\n'));
  await devolverSiCorresponde(env, id, motivo);
}

/* ---------- 4) Liberaciones en el gestor (con reintentos) ---------- */

export async function procesarGestor(env, soloId) {
  const q = soloId
    ? env.DB.prepare("SELECT * FROM reservas WHERE id = ? AND cm_estado IN ('liberacion_pendiente', 'error_retencion')").bind(soloId)
    : env.DB.prepare("SELECT * FROM reservas WHERE cm_estado IN ('liberacion_pendiente', 'error_retencion') AND cm_intentos < 12 ORDER BY actualizada LIMIT 20");
  const { results } = await q.all();
  for (const r of results) {
    const prov = proveedorPara(env, r);
    const res = r.cm_estado === 'error_retencion' ? await prov.limpiar(r) : await prov.liberar(r);
    if (res.ok) {
      await env.DB.batch([env.DB.prepare("UPDATE reservas SET cm_estado = 'liberada' WHERE id = ?").bind(r.id), evento(env, r.id, 'gestor_liberado', { detalle: res.detalle })]);
    } else {
      await env.DB.batch([env.DB.prepare('UPDATE reservas SET cm_intentos = cm_intentos + 1 WHERE id = ?').bind(r.id), evento(env, r.id, 'gestor_liberacion_fallo', { detalle: res.detalle })]);
      if (r.cm_intentos + 1 === 3) {
        await avisarDuenos(env, [`⚠️ ${etiqueta(r)} · No pudimos liberar la retención en el gestor de canales`,
          `${fmtFecha(r.ingreso)} → ${fmtFecha(r.salida)} pueden seguir cerradas en Booking y Airbnb. Se sigue reintentando.`, panelUrl(env)].filter(Boolean).join('\n'));
      }
    }
  }
}

/* ---------- 5) Avisos del gestor de canales (webhook de Smoobu) ---------- */
// URL: /api/webhooks/gestor/<SMOOBU_WEBHOOK_TOKEN>. Smoobu no documenta firma: el token secreto en la URL autentica.
export async function webhookGestor(req, env, token) {
  const esperado = (env.SMOOBU_WEBHOOK_TOKEN || '').trim();
  const a = enc.encode(token || ''), b = enc.encode(esperado);
  if (esperado.length < 32 || a.length !== b.length || !crypto.subtle.timingSafeEqual(a, b)) return new Response(null, { status: 404 });
  let body = {}; try { body = JSON.parse((await req.text()).slice(0, 50000) || '{}'); } catch { return new Response(null, { status: 400 }); }
  const d = body.data || {}, accion = String(body.action || '');
  const apt = Number(env.SMOOBU_APARTAMENTO_ID);
  if (!['newReservation', 'updateReservation', 'cancelReservation', 'deleteReservation'].includes(accion) || (d.apartment && Number(d.apartment.id) !== apt)) return new Response(null, { status: 200 });
  const ref = d.id != null ? String(d.id) : '';
  const nuestra = ref ? await env.DB.prepare('SELECT * FROM reservas WHERE cm_ref = ?').bind(ref).first() : null;
  if (nuestra) {
    // Alguien canceló en el gestor una retención o reserva nuestra todavía activa.
    if ((accion === 'cancelReservation' || accion === 'deleteReservation' || d.type === 'cancellation') && ACTIVAS.includes(nuestra.estado) && nuestra.cm_estado !== 'liberacion_pendiente' && nuestra.cm_estado !== 'liberada') {
      await env.DB.prepare("UPDATE reservas SET cm_estado = 'liberada' WHERE id = ?").bind(nuestra.id).run();
      await marcarExcepcion(env, nuestra, 'gestor_cancelo', 'La retención o reserva fue cancelada en el gestor de canales mientras seguía activa aquí. Revisá si las fechas siguen cerradas.');
    }
    return new Response(null, { status: 200 });
  }
  if (d.type === 'cancellation' || accion === 'cancelReservation' || accion === 'deleteReservation') return new Response(null, { status: 200 });
  if (!fechaValida(d.arrival) || !fechaValida(d.departure)) return new Response(null, { status: 200 });
  // Reserva nueva de otro canal: ¿se superpone con alguna nuestra activa? (no debería, salvo en la ventana de sincronización)
  const { results } = await env.DB.prepare(`SELECT * FROM reservas WHERE estado IN ('bloqueo','pendiente_pago','pago_en_proceso','pago_verificado','confirmada')
    AND (origen <> 'prueba' OR ? = 1) AND ingreso < ? AND salida > ?`).bind(env.PRUEBAS_USAN_PROVEEDOR === 'true' ? 1 : 0, d.departure, d.arrival).all();
  for (const r of results) {
    await evento(env, r.id, 'superposicion_en_gestor', { ref, canal: d.channel && d.channel.name }).run();
    await marcarExcepcion(env, r, 'superposicion_otro_canal', `Entró una reserva de ${(d.channel && d.channel.name) || 'otro canal'} (${d.arrival} → ${d.departure}) que se superpone con esta. Revisá de inmediato.`);
  }
  return new Response(null, { status: 200 });
}

/* ---------- 6) Panel: supervisión de reservas, pagos, calendario y excepciones ---------- */

// Acciones del panel que mueven dinero o tocan órdenes de Mercado Pago. El Worker del panel NO tiene la credencial de
// Mercado Pago: las delega al Worker público por un enlace interno entre Workers (service binding) con un secreto propio.
const RUTA_CON_MP = /^\/api\/admin\/(devoluciones\/\d+\/ejecutar|reservas\/[0-9a-f-]{36}\/(cancelar|enlace)|arrepentimientos\/\d+\/aceptar|prueba-productiva|diagnostico)$/;
export const esRutaInternaMP = p => RUTA_CON_MP.test(p);

export async function apiAdminReservas(req, env, url, quien) {
  let m;
  const p = url.pathname, sinCache = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
  if (RUTA_CON_MP.test(p) && req.method === 'POST' && !env.MP_ACCESS_TOKEN && env.PUBLICO && env.INTERNO_SECRETO) {
    const r = await env.PUBLICO.fetch('https://interno' + p, { method: 'POST', body: await req.text(),
      headers: { 'content-type': 'application/json', 'x-interno': env.INTERNO_SECRETO, 'x-interno-quien': quien } });
    return new Response(await r.text(), { status: r.status, headers: { 'content-type': 'application/json; charset=utf-8', ...sinCache } });
  }
  if (p === '/api/admin/diagnostico' && req.method === 'POST') {
    // Diagnóstico de Mercado Pago y Turnstile solo para administradores. Lo calcula el Worker que tiene las credenciales
    // (en producción el panel lo delega al Worker público por el enlace interno, como las devoluciones).
    return json({ mercado_pago: await diagnosticoProduccion(env), turnstile: await diagnosticoTurnstile(env) }, 200, sinCache);
  }
  m = p.match(/^\/api\/admin\/reservas\/([0-9a-f-]{36})\/enlace$/);
  if (m && req.method === 'POST') {
    // Recuperación del comprobante: los dueños verifican la identidad y reenvían el enlace privado (queda registrado).
    const r = await fila(env, m[1]);
    if (!r || !r.numero) throw new ErrorUsuario('no_encontrado', 'Reserva inexistente.', 404);
    await evento(env, r.id, 'enlace_privado_entregado', { por: quien }).run();
    return json({ numero: r.numero, nombre: r.nombre, enlace: `${env.SITE_URL.replace(/\/$/, '')}/reserva.html#t=${encodeURIComponent(await tokenAcceso(env, r.id))}` }, 200, sinCache);
  }
  if (p === '/api/admin/prueba-productiva' && req.method === 'POST') return json(await crearPruebaProductiva(env, quien), 200, sinCache);
  if (p.startsWith('/api/admin/tarifas')) { const rt = await apiTarifas(req, env, url, quien); if (rt) return rt; }
  if (p.startsWith('/api/admin/arrepentimientos')) { const ra = await apiArrepentimientos(req, env, url, quien); if (ra) return ra; }
  if (p.startsWith('/api/admin/bloqueos')) { const rb = await apiBloqueos(req, env, url, quien); if (rb) return rb; }
  if (p === '/api/admin/resumen' && req.method === 'GET') return json(await resumen(env), 200, sinCache);
  if (p === '/api/admin/reservas' && req.method === 'GET') return json(await listarReservas(env, url.searchParams.get('vista') || 'activas'), 200, sinCache);
  m = p.match(/^\/api\/admin\/reservas\/([0-9a-f-]{36})$/);
  if (m && req.method === 'GET') return json(await detalleReserva(env, m[1]), 200, sinCache);
  m = p.match(/^\/api\/admin\/reservas\/([0-9a-f-]{36})\/comprobantes\/(\d+)$/);
  if (m && req.method === 'GET') return verComprobante(env, m[1], m[2]);
  m = p.match(/^\/api\/admin\/reservas\/([0-9a-f-]{36})\/(acreditar-transferencia|verificar-transferencia|rechazar-transferencia|mantener-transferencia|modificar|saldo|no-show|cargo-extra|confirmar|cancelar|resolver|bloqueo|reportar-conflicto)$/);
  if (m && req.method === 'POST') {
    const body = await leerJson(req).catch(() => ({}));
    const op = tipo => (e, id, q, b) => registrarOperacion(e, id, q, b, tipo);
    const acciones = { 'acreditar-transferencia': verificarTransferencia, 'verificar-transferencia': verificarTransferencia, 'rechazar-transferencia': rechazarTransferencia,
      'mantener-transferencia': mantenerTransferencia, modificar: modificarReserva, saldo: op('saldo'), 'no-show': op('no-show'), 'cargo-extra': op('cargo-extra'),
      confirmar: confirmarManual, cancelar: cancelarPorDueno, resolver: resolverExcepcion, bloqueo: marcarBloqueo, 'reportar-conflicto': reportarConflicto };
    return json(await acciones[m[2]](env, m[1], quien, body), 200, sinCache);
  }
  if (p === '/api/admin/pausa' && req.method === 'POST') { const b = await leerJson(req).catch(() => ({})); return json(await cambiarPausa(env, b.pausar === true, quien), 200, sinCache); }
  m = p.match(/^\/api\/admin\/devoluciones\/(\d+)\/ejecutar$/);
  if (m && req.method === 'POST') return json(await ejecutarDevolucion(env, Number(m[1]), quien), 200, sinCache);
  m = p.match(/^\/api\/admin\/devoluciones\/(\d+)\/(realizada|descartada)$/);
  if (m && req.method === 'POST') {
    const r = await env.DB.prepare("UPDATE devoluciones SET estado = ? WHERE id = ? AND estado = 'pendiente_revision' RETURNING reserva_id").bind(m[2], Number(m[1])).first();
    if (!r) throw new ErrorUsuario('no_encontrado', 'Devolución inexistente o ya resuelta.', 404);
    await evento(env, r.reserva_id, 'devolucion_' + m[2], { por: quien }).run();
    return json({ ok: true }, 200, sinCache);
  }
  if (p === '/api/admin/calendario' && req.method === 'GET') return json(await calendario(env, url.searchParams.get('desde'), Number(url.searchParams.get('meses') || 2)), 200, sinCache);
  return null;
}

const COLUMNAS = `id, numero, estado, origen, modo, medio_pago, ingreso, salida, noches, huespedes, total, sena, saldo, pagado, nombre, telefono, email,
  vence_en, creada, mp_estado, cm_proveedor, cm_estado, excepcion, revision_manual, confirmada_en, confirmada_por,
  bloqueado_booking_en, bloqueado_booking_por, bloqueado_airbnb_en, bloqueado_airbnb_por, acreditada_en, aviso_bloqueo_en, verificacion_vivo,
  comprobante_en, revision_limite, monto_recibido, costo_procesamiento, saldo_cobrado_en, no_show_en`;

async function resumen(env) {
  const hoy = new Date().toISOString().slice(0, 10);
  const [tareas, exc, pend, prox, devs, trf] = await Promise.all([
    env.DB.prepare(`SELECT ${COLUMNAS} FROM reservas WHERE estado = 'confirmada' AND acreditada_en IS NOT NULL AND salida >= ?
      AND (bloqueado_booking_en IS NULL OR bloqueado_airbnb_en IS NULL) ORDER BY ingreso LIMIT 50`).bind(hoy).all(),
    env.DB.prepare(`SELECT ${COLUMNAS} FROM reservas WHERE (revision_manual = 1 OR estado = 'conflicto') AND estado NOT IN ('vencida','cancelada')
      AND NOT (estado = 'pago_verificado' AND excepcion = 'bloqueo_manual_pendiente') ORDER BY actualizada DESC LIMIT 50`).all(),
    env.DB.prepare(`SELECT ${COLUMNAS} FROM reservas WHERE estado IN ('bloqueo','pendiente_pago','pago_en_proceso') AND COALESCE(medio_pago, '') <> 'transferencia' ORDER BY vence_en LIMIT 50`).all(),
    env.DB.prepare(`SELECT ${COLUMNAS} FROM reservas WHERE estado = 'confirmada' AND salida >= ? ORDER BY ingreso LIMIT 20`).bind(hoy).all(),
    env.DB.prepare(`SELECT d.id, d.reserva_id, d.monto, d.motivo, d.estado, d.creada, d.mp_order_id, d.intentos, d.ultimo_error, r.numero, r.nombre, r.telefono, r.origen FROM devoluciones d
      JOIN reservas r ON r.id = d.reserva_id WHERE d.estado = 'pendiente_revision' ORDER BY d.creada DESC LIMIT 50`).all(),
    // Transferencias: pendientes de comprobante, comprobantes por verificar y pagos tardíos (con la cantidad de archivos recibidos).
    env.DB.prepare(`SELECT ${COLUMNAS}, (SELECT COUNT(*) FROM comprobantes c WHERE c.reserva_id = reservas.id) comprobantes FROM reservas
      WHERE medio_pago = 'transferencia' AND (estado IN ('bloqueo','pago_en_proceso') OR (estado = 'vencida' AND excepcion = 'pago_tardio' AND revision_manual = 1))
      ORDER BY CASE estado WHEN 'pago_en_proceso' THEN 0 WHEN 'vencida' THEN 1 ELSE 2 END, COALESCE(revision_limite, vence_en) LIMIT 50`).all()
  ]);
  return {
    sistema: {
      pausa: await reservasPausadas(env), devolucion_automatica: env.DEVOLUCION_AUTOMATICA === 'true',
      modo_reserva: env.MODO_RESERVA || 'whatsapp', proveedor: env.PROVEEDOR_DISPONIBILIDAD || 'ical',
      gestor_bloqueo_verificado: env.SMOOBU_BLOQUEO_VERIFICADO === 'true', pagos_habilitados: env.PAGOS_HABILITADOS === 'true',
      mp_modo: env.MP_MODO || 'prueba', confirmacion_automatica: env.CONFIRMACION_AUTOMATICA === 'true',
      confirmacion_automatica_pruebas: env.CONFIRMACION_AUTOMATICA_PRUEBAS === 'true',
      retencion_mp_min: Number(env.RETENCION_MP_MINUTOS || 30), retencion_transferencia_min: Number(env.RETENCION_TRANSFERENCIA_MINUTOS || 60),
      telegram: !!(String(env.TELEGRAM_BOT_TOKEN || '').trim() && String(env.TELEGRAM_CHAT_ID || '').trim()),
      prueba_real_habilitada: env.PRUEBA_REAL_HABILITADA === 'true', prueba_real_monto: Number(env.PRUEBA_REAL_MONTO || 0),
      modelo_calendario: env.MODELO_CALENDARIO || 'manual', anticipacion_minima_h: Number(env.ANTICIPACION_MINIMA_HORAS || 0),
      enlace_booking: (env.ENLACE_CALENDARIO_BOOKING || '').trim() || null, enlace_airbnb: (env.ENLACE_CALENDARIO_AIRBNB || '').trim() || null
    },
    tareas_bloqueo: tareas.results, excepciones: exc.results, pendientes: pend.results, proximas: prox.results, devoluciones: devs.results,
    transferencias: trf.results
  };
}

async function listarReservas(env, vista) {
  const filtros = {
    activas: "estado IN ('bloqueo','pendiente_pago','pago_en_proceso','pago_verificado','confirmada','conflicto')",
    confirmadas: "estado = 'confirmada'", excepciones: "(revision_manual = 1 OR estado = 'conflicto') AND estado NOT IN ('vencida','cancelada')",
    terminadas: "estado IN ('vencida','cancelada')", todas: '1 = 1'
  };
  const { results } = await env.DB.prepare(`SELECT ${COLUMNAS} FROM reservas WHERE ${filtros[vista] || filtros.activas} ORDER BY creada DESC LIMIT 200`).all();
  return { vista, reservas: results };
}

async function detalleReserva(env, id) {
  const r = await env.DB.prepare(`SELECT ${COLUMNAS}, adultos, menores, precio_noche, observaciones, cm_ref, mp_order_id, mp_estado_detalle, dni, mayor_edad FROM reservas WHERE id = ?`).bind(id).first();
  if (!r) throw new ErrorUsuario('no_encontrado', 'Reserva inexistente.', 404);
  const [ev, pagos, devs, comps] = await Promise.all([
    env.DB.prepare('SELECT fecha, tipo, detalle FROM eventos WHERE reserva_id = ? ORDER BY id').bind(id).all(),
    env.DB.prepare('SELECT id, monto, estado, estado_detalle, medio, modo_prueba, recibido FROM pagos WHERE reserva_id = ?').bind(id).all(),
    env.DB.prepare('SELECT id, monto, motivo, estado, creada FROM devoluciones WHERE reserva_id = ?').bind(id).all(),
    env.DB.prepare('SELECT id, creado, tipo, tamano FROM comprobantes WHERE reserva_id = ? ORDER BY id').bind(id).all()
  ]);
  return { reserva: r, eventos: ev.results, pagos: pagos.results, devoluciones: devs.results, comprobantes: comps.results };
}

// Casillas «Bloqueado en Booking» / «Bloqueado en Airbnb» (quién y cuándo queda registrado).
async function marcarBloqueo(env, id, quien, body) {
  const r = await fila(env, id);
  if (!r) throw new ErrorUsuario('no_encontrado', 'Reserva inexistente.', 404);
  if (!['pago_verificado', 'confirmada'].includes(r.estado)) throw new ErrorUsuario('estado_invalido', `Solo se registran bloqueos de reservas pagadas o confirmadas (está "${r.estado}").`, 409);
  const canal = body.canal === 'booking' ? 'booking' : body.canal === 'airbnb' ? 'airbnb' : null;
  if (!canal) throw new ErrorUsuario('canal_invalido', 'Canal inválido.');
  const hecho = body.hecho !== false, t = ahora();
  await env.DB.batch([
    env.DB.prepare(`UPDATE reservas SET bloqueado_${canal}_en = ?, bloqueado_${canal}_por = ?, actualizada = ? WHERE id = ? AND estado IN ('pago_verificado', 'confirmada')`)
      .bind(hecho ? t : null, hecho ? quien : null, t, id),
    evento(env, id, hecho ? `bloqueado_en_${canal}` : `bloqueo_${canal}_desmarcado`, { por: quien })
  ]);
  const x = await fila(env, id);
  return { numero: r.numero, booking: !!x.bloqueado_booking_en, airbnb: !!x.bloqueado_airbnb_en };
}

// «Hay conflicto»: los dueños vieron las fechas ocupadas en otra plataforma. No se confirma, se liberan las noches y
// queda la devolución completa lista en el panel («Devolver con Mercado Pago», verificada contra Mercado Pago).
async function reportarConflicto(env, id, quien, body) {
  const r = await fila(env, id);
  if (!r) throw new ErrorUsuario('no_encontrado', 'Reserva inexistente.', 404);
  if (!['pago_verificado', 'confirmada'].includes(r.estado)) throw new ErrorUsuario('estado_invalido', `Solo se reporta un conflicto en reservas pagadas (está "${r.estado}").`, 409);
  await evento(env, id, 'conflicto_reportado_por_duenos', { por: quien, nota: String(body.nota || '').slice(0, 300) || null }).run();
  return { numero: r.numero, resultado: await conflictoPostPago(env, r, 'conflicto_reportado_por_duenos') };
}

async function confirmarManual(env, id, quien) {
  const r = await fila(env, id);
  if (!r) throw new ErrorUsuario('no_encontrado', 'Reserva inexistente.', 404);
  if (r.estado !== 'pago_verificado') throw new ErrorUsuario('estado_invalido', `Solo se confirman reservas con la seña acreditada (está "${r.estado}").`, 409);
  if ((env.MODELO_CALENDARIO || 'manual') !== 'gestor') {
    // Confirmación manual (solo para excepciones): revalida que la seña siga acreditada y las noches sigan retenidas.
    if (!(r.pagado >= r.sena)) throw new ErrorUsuario('sin_sena', 'La seña no figura acreditada por completo. No se confirmó.', 409);
    const n = (await env.DB.prepare('SELECT COUNT(*) n FROM noches WHERE reserva_id = ?').bind(id).first()).n;
    if (n !== r.noches) throw new ErrorUsuario('sin_retencion', 'Las noches ya no están retenidas para esta reserva. No se confirmó: revisá el detalle.', 409);
    await evento(env, id, 'confirmacion_manual', { por: quien }).run();
    return { numero: r.numero, resultado: await confirmar(env, r, quien) };
  }
  if (r.cm_estado === 'retenida') { const conf = await proveedorPara(env, r).confirmar(r); await evento(env, id, 'gestor_confirmacion_manual', conf).run(); }
  return { numero: r.numero, resultado: await confirmar(env, r, quien) };
}

async function cancelarPorDueno(env, id, quien, body) {
  const r = await fila(env, id);
  if (!r) throw new ErrorUsuario('no_encontrado', 'Reserva inexistente.', 404);
  if (!['bloqueo', 'pendiente_pago'].includes(r.estado)) throw new ErrorUsuario('estado_invalido', `Solo se cancelan reservas sin seña acreditada (está "${r.estado}").`, 409);
  if (r.mp_order_id && r.mp_order_id !== 'creando') {
    const c = await mpFetch(env, `/v1/orders/${encodeURIComponent(r.mp_order_id)}/cancel`, { method: 'POST', idempotencia: `cancelar-${r.mp_order_id}`, prod: esProd(r) });
    if (!c.ok && c.status !== 409) throw new ErrorUsuario('mp_error', 'No se pudo cancelar la orden en Mercado Pago. Probá de nuevo.', 502);
  }
  await cancelarInterna(env, id, 'cancelada_por_duenos:' + quien + (body.motivo ? ' · ' + String(body.motivo).slice(0, 200) : ''));
  return { numero: r.numero, estado: 'cancelada' };
}

async function resolverExcepcion(env, id, quien, body) {
  const r = await fila(env, id);
  if (!r) throw new ErrorUsuario('no_encontrado', 'Reserva inexistente.', 404);
  await env.DB.batch([
    env.DB.prepare('UPDATE reservas SET revision_manual = 0, excepcion = NULL, actualizada = ? WHERE id = ?').bind(ahora(), id),
    evento(env, id, 'excepcion_resuelta', { por: quien, nota: String(body.nota || '').slice(0, 300) || null, era: r.excepcion })
  ]);
  return { numero: r.numero, ok: true };
}

async function calendario(env, desde, meses) {
  const ini = fechaValida(desde || '') ? desde : new Date().toISOString().slice(0, 8) + '01';
  const fin = addDays(ini, Math.min(Math.max(meses || 2, 1), 6) * 31);
  const [{ results }, casa, sync] = await Promise.all([
    env.DB.prepare(`SELECT n.fecha, r.numero, r.estado, r.origen, r.nombre FROM noches n JOIN reservas r ON r.id = n.reserva_id`).all(),
    datosCasa(env), calendarioPublicado(env)
  ]);
  const dias = {};
  const poner = (f, item) => { if (f >= ini && f < fin) (dias[f] = dias[f] || []).push(item); };
  for (const x of results) {
    const prueba = x.fecha.startsWith('P:'), f = prueba ? x.fecha.slice(2) : x.fecha;
    poner(f, { tipo: prueba ? 'prueba' : (x.estado === 'confirmada' ? 'confirmada' : 'retenida'), numero: x.numero, estado: x.estado, nombre: x.nombre });
  }
  for (const b of casa.ocupadas || []) if (b && fechaValida(b.desde) && fechaValida(b.hasta)) for (const f of listaNoches(b.desde, b.hasta)) poner(f, { tipo: 'directa_manual' });
  for (const b of await bloquesManuales(env)) for (const f of listaNoches(b.desde, b.hasta)) poner(f, { tipo: 'manual', fuente: b.origen, bloqueo: b.id });
  for (const b of (sync && sync.ocupadas) || []) if (fechaValida(b.desde) && fechaValida(b.hasta)) for (const f of listaNoches(b.desde, b.hasta)) poner(f, { tipo: 'externa', fuente: b.fuente || 'plataforma' });
  return { desde: ini, hasta: fin, dias, sincronizado: sync && sync.actualizado };
}

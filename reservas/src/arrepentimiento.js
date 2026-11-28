/* Botón de arrepentimiento (Ley 24.240 art. 34; CCyC arts. 1110-1116; Disp. 954/2025 art. 1, 2 c), 3 y 5; Disp. 3/2026).
   - Sin cuenta ni registración: nombre, correo y (opcional) número de reserva / teléfono para identificar la contratación.
   - Se registra fecha y hora y se entrega AL INSTANTE un número de gestión y una constancia (la norma exige 24 h).
   - Los dueños reciben Telegram, ven el trámite en el panel y deciden la procedencia. La evaluación automática es solo
     orientativa: 10 días corridos desde la contratación y, por ser alojamiento con fecha determinada, al menos 24 h
     antes del ingreso.
   - Si procede, se revoca la reserva y se devuelve el total abonado con el procedimiento verificado de Mercado Pago:
     nunca se informa «devuelta» antes de que Mercado Pago lo confirme. No se confunde con una cancelación voluntaria. */
import { json, ErrorUsuario, leerJson, ahora, verificarTurnstile, limitar, claveDePruebaValida, evento, fmtFecha, fmtPesos, enviarTelegram } from './index.js';
import { ejecutarDevolucion } from './operacion.js';

const DIA = 864e5;
const limpiar = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const sha = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
const avisar = async (env, texto) => { try { return await enviarTelegram(env, texto); } catch { return { ok: false }; } };
const fechaHoraAR = iso => new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'long', timeStyle: 'short' });
const hora = iso => iso && new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });

// Evaluación orientativa del plazo legal (la decisión final es de los dueños; ver informe: requiere aprobación jurídica).
function evaluar(r, cuando) {
  const t = Date.parse(cuando);
  const contrato = r.confirmada_en || r.acreditada_en || r.creada; // celebración del contrato: cuando quedó confirmada
  const dentro = t <= Date.parse(contrato) + 10 * DIA;
  const ingreso = Date.parse(`${r.ingreso}T15:00:00-03:00`);
  const antel = ingreso - t >= DIA;
  const pagada = ['pago_verificado', 'confirmada'].includes(r.estado) && r.pagado > 0;
  let sugerencia;
  if (!pagada) sugerencia = ['bloqueo', 'pendiente_pago', 'pago_en_proceso'].includes(r.estado) ? 'sin_pago_acreditado' : 'reserva_no_vigente';
  else if (dentro && antel) sugerencia = 'procedente';
  else sugerencia = !dentro ? 'fuera_de_plazo_10_dias' : 'menos_de_24_horas';
  return { dentro, antel, sugerencia, contrato };
}

const TEXTO_SUGERENCIA = {
  procedente: 'En plazo (10 días corridos y más de 24 h antes del ingreso): corresponde aceptar y devolver el total abonado.',
  fuera_de_plazo_10_dias: 'Pasaron más de 10 días corridos desde la contratación: en principio no procede (revisar).',
  menos_de_24_horas: 'Faltan menos de 24 h para el ingreso: en principio no procede (revisar).',
  sin_pago_acreditado: 'La reserva no tiene seña acreditada: no hay dinero que devolver; se puede dejar sin efecto.',
  reserva_no_vigente: 'La reserva ya no está vigente (vencida, cancelada o en conflicto): revisar.',
  sin_identificar: 'No se pudo identificar la reserva con los datos enviados: contactar al solicitante para verificar.'
};

async function nuevoNumero(env) {
  const d = new Date(Date.now() - 3 * 3600e3).toISOString().slice(2, 10).replace(/-/g, '');
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = crypto.getRandomValues(new Uint8Array(5));
  return `ARR-${d}-${[...r].map(x => abc[x % abc.length]).join('')}`;
}

export async function solicitarArrepentimiento(req, env, cors) {
  const esPrueba = await claveDePruebaValida(req, env);
  if (!esPrueba) await limitar(env.LIMITE_BLOQUEOS, req);
  const b = await leerJson(req);
  const ts = await verificarTurnstile(env, b.turnstile, req.headers.get('cf-connecting-ip'));
  if (!ts.ok) throw new ErrorUsuario('verificacion_fallida', 'No pudimos verificar que no seas un robot. Completá la verificación y probá de nuevo.', 403);
  const nombre = limpiar(b.nombre, 100), email = limpiar(b.email, 120).toLowerCase(), telefono = limpiar(b.telefono, 40);
  const numero = limpiar(b.numero, 20).toUpperCase(), mensaje = limpiar(b.mensaje, 1000);
  if (nombre.length < 2) throw new ErrorUsuario('nombre_invalido', 'Completá tu nombre y apellido.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ErrorUsuario('email_invalido', 'Completá un correo válido: ahí te respondemos.');
  const t = ahora();
  // Identificación razonable (Disp. 3/2026): número de reserva + el correo o el teléfono usados al reservar.
  let r = null;
  if (/^CC-\d{6}-[A-Z0-9]{4}$/.test(numero)) {
    const c = await env.DB.prepare('SELECT * FROM reservas WHERE numero = ?').bind(numero).first();
    const tel = s => String(s || '').replace(/\D/g, '').slice(-8);
    if (c && ((c.email && c.email.toLowerCase() === email) || (telefono && tel(telefono).length === 8 && tel(c.telefono) === tel(telefono)))) r = c;
  }
  const ev = r ? evaluar(r, t) : { dentro: null, antel: null, sugerencia: 'sin_identificar' };
  let gestion = null;
  for (let i = 0; i < 4 && !gestion; i++) {
    const g = await nuevoNumero(env);
    try {
      await env.DB.prepare(`INSERT INTO arrepentimientos (gestion, creada, nombre, email, telefono, numero_reserva, mensaje, reserva_id, verificada, dentro_plazo, antelacion_ok, sugerencia, ip_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(g, t, nombre, email, telefono || null, numero || null, mensaje || null, r ? r.id : null, r ? 1 : 0,
        ev.dentro == null ? null : (ev.dentro ? 1 : 0), ev.antel == null ? null : (ev.antel ? 1 : 0), ev.sugerencia,
        (await sha('ip:' + (req.headers.get('cf-connecting-ip') || ''))).slice(0, 16)).run();
      gestion = g;
    } catch (e) { if (!/UNIQUE/i.test(String(e && e.message))) throw e; }
  }
  if (r) await evento(env, r.id, 'arrepentimiento_solicitado', { gestion }).run();
  const prueba = esPrueba || (r && r.origen === 'prueba');
  await avisar(env, [`🔙 ${prueba ? '🧪 PRUEBA · ' : ''}BOTÓN DE ARREPENTIMIENTO · gestión ${gestion}`,
    `${nombre} · ${email}${telefono ? ' · ' + telefono : ''}`,
    r ? `Reserva ${r.numero}: ${fmtFecha(r.ingreso)} → ${fmtFecha(r.salida)} · pagado ${fmtPesos(r.pagado)} · estado ${r.estado}` : `Reserva: ${numero || 'sin número'} (NO identificada con esos datos)`,
    `Evaluación orientativa: ${TEXTO_SUGERENCIA[ev.sugerencia]}`,
    mensaje ? `«${mensaje}»` : null,
    '⚠️ Respondé desde el panel (Resumen → Arrepentimientos). No es una cancelación voluntaria común.', (env.PANEL_URL || '').trim()].filter(Boolean).join('\n'));
  return json({
    ok: true, gestion, recibida: t, recibida_texto: fechaHoraAR(t), identificada: !!r,
    constancia: `Recibimos tu solicitud de arrepentimiento el ${fechaHoraAR(t)} (hora de Argentina). Número de gestión: ${gestion}. ` +
      (r ? `Corresponde a la reserva ${r.numero}. ` : 'No pudimos identificar la reserva con los datos enviados: te contactaremos por correo para verificarla. ') +
      'Evaluamos la solicitud y te respondemos por correo. También podés consultar el estado con tu número de gestión y tu correo en esta misma página.'
  }, 201, cors);
}

export async function consultarArrepentimiento(req, env, cors) {
  if (!(await claveDePruebaValida(req, env))) await limitar(env.LIMITE_BLOQUEOS, req);
  const b = await leerJson(req);
  const a = await env.DB.prepare('SELECT * FROM arrepentimientos WHERE gestion = ? AND email = ?').bind(limpiar(b.gestion, 30).toUpperCase(), limpiar(b.email, 120).toLowerCase()).first();
  if (!a) return json({ error: 'no_encontrado', mensaje: 'No encontramos una gestión con ese número y correo.' }, 404, cors);
  const dv = a.devolucion_id ? await env.DB.prepare('SELECT estado, monto, ejecutada_en FROM devoluciones WHERE id = ?').bind(a.devolucion_id).first() : null;
  return json({
    gestion: a.gestion, recibida: a.creada, recibida_texto: fechaHoraAR(a.creada), numero_reserva: a.numero_reserva,
    estado: a.estado, estado_texto: { recibida: 'Recibida · en evaluación', aceptada: 'Aceptada · reserva revocada', rechazada: 'No procede' }[a.estado],
    respuesta: a.respuesta || null,
    devolucion: dv ? { estado: dv.estado === 'realizada' ? 'realizada' : 'en_curso', monto: dv.monto, realizada_en: dv.estado === 'realizada' ? dv.ejecutada_en : null } : null
  }, 200, cors);
}

/* ---------- Panel ---------- */
async function aceptar(env, a, quien, body) {
  if (a.estado !== 'recibida') throw new ErrorUsuario('estado_invalido', 'Esta solicitud ya fue evaluada.', 409);
  if (!a.reserva_id) throw new ErrorUsuario('sin_reserva', 'La solicitud no está asociada a una reserva identificada. Verificá los datos con el solicitante.', 409);
  const r = await env.DB.prepare('SELECT * FROM reservas WHERE id = ?').bind(a.reserva_id).first();
  const t = ahora();
  const respuesta = limpiar(body.respuesta, 1000) || 'Aceptamos tu solicitud de arrepentimiento. La reserva quedó revocada' + (r && r.pagado > 0 ? ` y te devolvemos el total abonado (${fmtPesos(r.pagado)}) por el mismo medio de pago.` : '.');
  const pagada = r && ['pago_verificado', 'confirmada'].includes(r.estado) && r.pagado > 0;
  const stmts = [
    env.DB.prepare("UPDATE arrepentimientos SET estado = 'aceptada', respuesta = ?, evaluada_en = ?, evaluada_por = ? WHERE id = ? AND estado = 'recibida'").bind(respuesta, t, quien, a.id)
  ];
  if (r && ['bloqueo', 'pendiente_pago', 'pago_en_proceso', 'pago_verificado', 'confirmada'].includes(r.estado)) {
    stmts.push(env.DB.prepare("UPDATE reservas SET estado = 'cancelada', excepcion = 'arrepentimiento', revision_manual = 0, vence_en = NULL, actualizada = ? WHERE id = ?").bind(t, r.id));
    stmts.push(env.DB.prepare('DELETE FROM noches WHERE reserva_id = ?').bind(r.id));
    stmts.push(evento(env, r.id, 'revocada_por_arrepentimiento', { gestion: a.gestion, por: quien }));
  }
  if (pagada) {
    // Una sola devolución por orden y motivo (índice único): nunca se duplica.
    stmts.push(env.DB.prepare(`INSERT INTO devoluciones (reserva_id, mp_order_id, mp_pago_id, monto, motivo, creada) VALUES (?, ?, NULL, ?, 'arrepentimiento', ?)
      ON CONFLICT (mp_order_id, motivo) DO NOTHING`).bind(r.id, r.mp_order_id || ('TRANSFERENCIA-' + r.id.slice(0, 8)), r.pagado, t));
  }
  const res = await env.DB.batch(stmts);
  if (!res[0].meta.changes) throw new ErrorUsuario('estado_invalido', 'Esta solicitud ya fue evaluada.', 409);
  let devolucion = null;
  if (pagada) {
    const dv = await env.DB.prepare("SELECT * FROM devoluciones WHERE reserva_id = ? AND motivo = 'arrepentimiento'").bind(r.id).first();
    await env.DB.prepare('UPDATE arrepentimientos SET devolucion_id = ? WHERE id = ?').bind(dv.id, a.id).run();
    if (/^ORD/i.test(dv.mp_order_id || '') && dv.estado === 'pendiente_revision') {
      try { await ejecutarDevolucion(env, dv.id, quien); devolucion = 'realizada'; }
      catch (e) { devolucion = 'pendiente: ' + (e && e.message || e); }
    } else devolucion = dv.estado === 'realizada' ? 'realizada' : 'pendiente (transferencia: devolvela y marcala como realizada)';
  }
  return { ok: true, gestion: a.gestion, devolucion };
}

async function rechazar(env, a, quien, body) {
  const respuesta = limpiar(body.respuesta, 1000);
  if (respuesta.length < 10) throw new ErrorUsuario('falta_respuesta', 'Escribí la respuesta para el huésped explicando por qué no procede.');
  const res = await env.DB.prepare("UPDATE arrepentimientos SET estado = 'rechazada', respuesta = ?, evaluada_en = ?, evaluada_por = ? WHERE id = ? AND estado = 'recibida'").bind(respuesta, ahora(), quien, a.id).run();
  if (!res.meta.changes) throw new ErrorUsuario('estado_invalido', 'Esta solicitud ya fue evaluada.', 409);
  return { ok: true, gestion: a.gestion };
}

export async function apiArrepentimientos(req, env, url, quien) {
  const p = url.pathname, h = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
  if (p === '/api/admin/arrepentimientos' && req.method === 'GET') {
    const { results } = await env.DB.prepare(`SELECT a.*, r.numero, r.estado reserva_estado, r.ingreso, r.salida, r.pagado, r.origen, d.estado devolucion_estado, d.ultimo_error
      FROM arrepentimientos a LEFT JOIN reservas r ON r.id = a.reserva_id LEFT JOIN devoluciones d ON d.id = a.devolucion_id
      ORDER BY CASE a.estado WHEN 'recibida' THEN 0 ELSE 1 END, a.creada DESC LIMIT 100`).all();
    return json({ arrepentimientos: results.map(x => ({ ...x, sugerencia_texto: TEXTO_SUGERENCIA[x.sugerencia] || x.sugerencia })) }, 200, h);
  }
  const m = p.match(/^\/api\/admin\/arrepentimientos\/(\d+)\/(aceptar|rechazar)$/);
  if (m && req.method === 'POST') {
    const a = await env.DB.prepare('SELECT * FROM arrepentimientos WHERE id = ?').bind(Number(m[1])).first();
    if (!a) throw new ErrorUsuario('no_encontrado', 'Solicitud inexistente.', 404);
    const body = await leerJson(req).catch(() => ({}));
    return json(await (m[2] === 'aceptar' ? aceptar : rechazar)(env, a, quien, body), 200, h);
  }
  return null;
}

// Tarea automática: si una solicitud sigue sin respuesta a las 12 h, recordatorio urgente (hay que responder en 24 h).
export async function recordarArrepentimientos(env) {
  const limite = new Date(Date.now() - 12 * 3600e3).toISOString();
  const { results } = await env.DB.prepare("SELECT * FROM arrepentimientos WHERE estado = 'recibida' AND recordada_en IS NULL AND creada < ? LIMIT 10").bind(limite).all();
  for (const a of results) {
    const r = await avisar(env, `🚨 Arrepentimiento ${a.gestion} SIN RESPONDER hace más de 12 h (${a.nombre} · ${a.email}). La respuesta debe darse dentro de las 24 h. Panel → Resumen → Arrepentimientos.`);
    if (r && r.ok) await env.DB.prepare('UPDATE arrepentimientos SET recordada_en = ? WHERE id = ?').bind(ahora(), a.id).run();
  }
}
export { hora as _hora };

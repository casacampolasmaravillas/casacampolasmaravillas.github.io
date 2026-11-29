/*
  TRANSFERENCIAS A NARANJA X · Casa Campo Las Maravillas

  Recorrido (decidido por los dueños; se respeta exactamente):
  1. El huésped elige transferencia → solicitud pendiente, noches protegidas RETENCION_TRANSFERENCIA_MINUTOS (60).
     Ve el precio total, la seña, el alias y el titular. Debe transferir y SUBIR LA IMAGEN del comprobante en ese plazo.
     Sin comprobante a tiempo, la solicitud vence y las fechas se liberan (vencerBloqueos, index.js).
  2. Comprobante subido (JPG/PNG, validado, guardado en D1 privada) → estado "pago_en_proceso" (pendiente de verificación),
     sin vencimiento. Se avisa por Telegram y el huésped puede escribir por WhatsApp. Las fechas quedan protegidas 12 h.
  3. Pasadas las 12 h sin revisión: la solicitud SIGUE pendiente, las fechas NO se liberan, se genera una alerta.
     Solo un administrador la resuelve (confirmar, rechazar o dejar en revisión).
  4. El administrador verifica en Naranja X y confirma desde el panel indicando el importe: se revalida la disponibilidad
     (D1 + Booking/Airbnb en vivo), se registra quién, cuándo y cuánto, y la reserva queda confirmada.
     Importe distinto, pago tardío o conflicto con otra plataforma → revisión manual, nunca confirmación automática.
  Un comprobante NUNCA es prueba de acreditación: solo el administrador confirma.
*/
import {
  json, ErrorUsuario, ahora, datosCasa, validarEstadia, calcularPrecio, listaNoches, evento, fmtFecha, fmtPesos,
  claveDePruebaValida, limitar, calendarioPublicado, fechaValida, claveNoche
} from './index.js';
import { fila, reservaPorAcceso, vistaHuesped, confirmar, marcarExcepcion, avisarDuenos } from './automatico.js';
import { proveedorPara } from './disponibilidad.js';


const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const horaAR = iso => new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const etiqueta = r => (r.origen === 'prueba' ? '🧪 PRUEBA · ' : '') + (r.numero || r.id.slice(0, 8));
const panelUrl = env => (env.PANEL_URL || '').trim();
export const REVISION_HORAS = 12;
// Protección de 12 h tras el comprobante (REVISION_TRANSFERENCIA_HORAS permite acortarla SOLO en las pruebas locales).
const revisionMs = env => Number(env.REVISION_TRANSFERENCIA_HORAS || REVISION_HORAS) * 3600e3;
const MAX_COMPROBANTES = 3;
const MAX_BYTES = 1500000, MIN_BYTES = 2000;
const TARDIO_HORAS = 72;
export const MENSAJE_COMPROBANTE = 'Recibimos correctamente tu comprobante. Estamos verificando la transferencia. Tus fechas permanecen protegidas mientras revisamos el pago. Tu reserva todavía no está confirmada.';
export const esTransferencia = r => r && r.medio_pago === 'transferencia';
export const retencionTransferenciaMs = env => Number(env.RETENCION_TRANSFERENCIA_MINUTOS || 60) * 60e3;

/* ---------- Titular de la reserva: mayor de edad y DNI (solo del titular) ---------- */
export function validarTitular(body) {
  const dni = String(body.dni ?? '').replace(/[.\s-]/g, '');
  if (!/^\d{7,8}$/.test(dni) || /^(\d)\1+$/.test(dni) || Number(dni) < 1000000) throw new ErrorUsuario('dni_invalido', 'Completá el DNI del titular (7 u 8 números, sin puntos).');
  if (body.mayor_edad !== true) throw new ErrorUsuario('mayor_edad', 'La persona titular de la reserva debe tener 18 años o más.');
  return { dni, mayor_edad: 1 };
}

// Límites contra retenciones abusivas: una sola solicitud por transferencia en curso por titular y pocas vencidas seguidas.
export async function controlarAbuso(env, origen, dni, telefono) {
  const digitos = String(telefono || '').replace(/\D/g, '');
  const activa = await env.DB.prepare(`SELECT numero FROM reservas WHERE medio_pago = 'transferencia' AND origen = ?
    AND estado IN ('bloqueo', 'pago_en_proceso') AND (dni = ? OR replace(replace(replace(replace(telefono, ' ', ''), '-', ''), '+', ''), '(', '') LIKE ?) LIMIT 1`)
    .bind(origen, dni, '%' + digitos.slice(-8)).first();
  if (activa) throw new ErrorUsuario('solicitud_en_curso', 'Ya tenés una solicitud por transferencia en curso. Revisá tu enlace privado o usá «Necesito ayuda».', 409);
  const desde = new Date(Date.now() - 24 * 3600e3).toISOString();
  const { n } = await env.DB.prepare(`SELECT COUNT(*) n FROM reservas WHERE medio_pago = 'transferencia' AND origen = ? AND dni = ?
    AND estado = 'vencida' AND comprobante_en IS NULL AND creada > ?`).bind(origen, dni, desde).first();
  if (n >= 2) throw new ErrorUsuario('demasiados_intentos', 'Tenés varias solicitudes vencidas sin comprobante. Escribinos con «Necesito ayuda» y lo resolvemos.', 429);
}

/* ---------- Subida del comprobante (enlace privado del huésped) ---------- */
function tipoReal(b) {
  if (b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47 && b[4] === 0x0D && b[5] === 0x0A && b[6] === 0x1A && b[7] === 0x0A
    && String.fromCharCode(b[12], b[13], b[14], b[15]) === 'IHDR') return 'image/png';
  return null;
}

export async function subirComprobante(req, env, cors) {
  const esPrueba = await claveDePruebaValida(req, env);
  if (!esPrueba) await limitar(env.LIMITE_BLOQUEOS, req);
  let r = await reservaPorAcceso(req, env);
  if (!r) return json({ error: 'no_encontrado', mensaje: 'No encontramos esa solicitud. Revisá el enlace.' }, 404, cors);
  if (!esTransferencia(r)) throw new ErrorUsuario('estado_invalido', 'Esta reserva no se paga por transferencia.', 409);
  // Validación del archivo ANTES de tocar la base: tipo declarado, tamaño y contenido real (firma del archivo).
  const declarado = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!['image/jpeg', 'image/png'].includes(declarado)) throw new ErrorUsuario('archivo_invalido', 'Subí una imagen JPG o PNG del comprobante.', 415);
  const largo = Number(req.headers.get('content-length') || 0);
  if (largo > MAX_BYTES) throw new ErrorUsuario('archivo_grande', 'La imagen es demasiado grande (máximo 1,5 MB). Probá con una captura de pantalla.', 413);
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new ErrorUsuario('archivo_grande', 'La imagen es demasiado grande (máximo 1,5 MB). Probá con una captura de pantalla.', 413);
  if (buf.length < MIN_BYTES) throw new ErrorUsuario('archivo_invalido', 'El archivo está vacío o no es una imagen válida.', 415);
  const tipo = tipoReal(buf);
  if (!tipo || tipo !== declarado) throw new ErrorUsuario('archivo_invalido', 'El archivo no es una imagen JPG o PNG válida.', 415);

  // Si el plazo de 60 minutos ya pasó pero la tarea programada todavía no lo procesó, se vence primero (el plazo lo decide el servidor).
  const t = ahora();
  if (r.estado === 'bloqueo' && !(Date.parse(r.vence_en) > Date.now())) {
    await env.DB.batch([
      env.DB.prepare(`UPDATE reservas SET estado = 'vencida', actualizada = ? WHERE id = ? AND estado = 'bloqueo' AND vence_en < ?`).bind(t, r.id, t),
      env.DB.prepare(`DELETE FROM noches WHERE reserva_id = ? AND EXISTS (SELECT 1 FROM reservas WHERE id = ? AND estado = 'vencida')`).bind(r.id, r.id),
      evento(env, r.id, 'bloqueo_vencido', { motivo: 'sin comprobante en plazo' })
    ]);
    r = await fila(env, r.id);
  }
  const tardio = r.estado === 'vencida' && Date.now() - Date.parse(r.creada) < TARDIO_HORAS * 3600e3;
  if (!['bloqueo', 'pago_en_proceso'].includes(r.estado) && !tardio) throw new ErrorUsuario('estado_invalido', 'Esta solicitud ya no admite comprobantes. Si transferiste, escribinos con «Necesito ayuda».', 409);
  const { n } = await env.DB.prepare('SELECT COUNT(*) n FROM comprobantes WHERE reserva_id = ?').bind(r.id).first();
  if (n >= MAX_COMPROBANTES) throw new ErrorUsuario('demasiados_archivos', 'Ya recibimos varios comprobantes de esta solicitud. Si necesitás enviar otro, escribinos por WhatsApp.', 409);
  const sha = hex(await crypto.subtle.digest('SHA-256', buf));
  const guardar = env.DB.prepare(`INSERT INTO comprobantes (reserva_id, creado, tipo, tamano, sha256, datos) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (reserva_id, sha256) DO NOTHING`).bind(r.id, t, tipo, buf.length, sha, buf);

  if (r.estado === 'bloqueo') {
    const limite = new Date(Date.now() + revisionMs(env)).toISOString();
    const res = await env.DB.batch([
      guardar,
      env.DB.prepare(`UPDATE reservas SET estado = 'pago_en_proceso', vence_en = NULL, comprobante_en = ?, revision_limite = ?, actualizada = ?
        WHERE id = ? AND estado = 'bloqueo' AND vence_en > ?`).bind(t, limite, t, r.id, t),
      evento(env, r.id, 'comprobante_recibido', { tipo, tamano: buf.length, sha256: sha.slice(0, 16), protegida_hasta: limite })
    ]);
    if (!res[1].meta.changes) throw new ErrorUsuario('reintentar', 'No pudimos registrar el comprobante. Probá de nuevo.', 409);
    const x = await fila(env, r.id);
    await avisarDuenos(env, [`🧾 ${etiqueta(x)} · COMPROBANTE DE TRANSFERENCIA RECIBIDO`,
      `Verificá en Naranja X que ingresó la seña de ${fmtPesos(x.sena)} (total ${fmtPesos(x.total)}).`,
      `${fmtFecha(x.ingreso)} → ${fmtFecha(x.salida)} · ${x.noches} noches · ${x.huespedes} huéspedes`,
      `${x.nombre} · ${x.telefono}`,
      `Fechas protegidas 12 h (hasta ${horaAR(limite)}). Después siguen protegidas hasta que lo resuelvas: nunca se liberan solas.`,
      'Panel → Transferencias → ver comprobante → Confirmar / Rechazar.', panelUrl(env)].filter(Boolean).join('\n'));
  } else if (r.estado === 'pago_en_proceso') {
    await env.DB.batch([guardar, evento(env, r.id, 'comprobante_adicional', { tipo, tamano: buf.length, sha256: sha.slice(0, 16) })]);
    await avisarDuenos(env, `🧾 ${etiqueta(r)} · el huésped envió otro comprobante. Revisalo en el panel. ${panelUrl(env)}`);
  } else {
    // Comprobante TARDÍO: las fechas ya se liberaron. No se retiene nada: revisión manual del pago y de la disponibilidad.
    await env.DB.batch([
      guardar,
      env.DB.prepare(`UPDATE reservas SET comprobante_en = COALESCE(comprobante_en, ?), revision_manual = 1, excepcion = 'pago_tardio', excepcion_avisada = 1, actualizada = ? WHERE id = ?`).bind(t, t, r.id),
      evento(env, r.id, 'comprobante_tardio', { tipo, tamano: buf.length, sha256: sha.slice(0, 16) })
    ]);
    await avisarDuenos(env, [`🚨 ${etiqueta(r)} · COMPROBANTE FUERA DE PLAZO (pago tardío)`,
      `El plazo de 60 minutos venció y las fechas ${fmtFecha(r.ingreso)} → ${fmtFecha(r.salida)} se habían liberado.`,
      `Seña esperada: ${fmtPesos(r.sena)} · ${r.nombre} · ${r.telefono}`,
      'Verificá el pago en Naranja X. Si confirmás, el sistema intenta volver a retener las fechas; si ya no están libres, queda para devolver.', panelUrl(env)].filter(Boolean).join('\n'));
  }
  return json({ ...(await vistaHuesped(env, await fila(env, r.id))), comprobante_ok: true }, 200, cors);
}

/* ---------- Tarea programada: alertas de revisión demorada y conflictos durante la retención ---------- */
export async function vigilarTransferencias(env) {
  const t = ahora(), hace6h = new Date(Date.now() - 6 * 3600e3).toISOString();
  // a) Más de 12 h sin revisión: alerta (y recordatorio cada 6 h). Las fechas siguen protegidas.
  const { results: demoradas } = await env.DB.prepare(`SELECT * FROM reservas WHERE medio_pago = 'transferencia' AND estado = 'pago_en_proceso'
    AND revision_limite < ? AND (alerta_revision_en IS NULL OR alerta_revision_en < ?) LIMIT 20`).bind(t, hace6h).all();
  for (const r of demoradas) {
    const primera = !r.alerta_revision_en;
    await env.DB.batch([
      env.DB.prepare(`UPDATE reservas SET alerta_revision_en = ?, revision_manual = 1, excepcion = COALESCE(excepcion, 'revision_demorada') WHERE id = ?`).bind(t, r.id),
      ...(primera ? [evento(env, r.id, 'revision_demorada', { comprobante_en: r.comprobante_en })] : [])
    ]);
    await avisarDuenos(env, [`⏰ ${etiqueta(r)} · ${primera ? 'PASARON 12 H' : 'SIGUE PENDIENTE'} sin verificar la transferencia`,
      `Comprobante recibido el ${horaAR(r.comprobante_en)} · seña ${fmtPesos(r.sena)} · ${r.nombre} · ${r.telefono}`,
      `${fmtFecha(r.ingreso)} → ${fmtFecha(r.salida)}: las fechas siguen protegidas hasta que la resuelvas (confirmar o rechazar).`, panelUrl(env)].filter(Boolean).join('\n'));
  }
  // b) Booking/Airbnb durante la retención (cada 30 min por solicitud): si aparece otra reserva, alerta y no se confirma sola.
  const hace30 = new Date(Date.now() - 30 * 60e3).toISOString();
  const { results: retenidas } = await env.DB.prepare(`SELECT * FROM reservas WHERE medio_pago = 'transferencia' AND estado IN ('bloqueo', 'pago_en_proceso')
    AND (vivo_revisado_en IS NULL OR vivo_revisado_en < ?) ORDER BY vivo_revisado_en LIMIT 5`).bind(hace30).all();
  for (const r of retenidas) {
    let v; try { v = await proveedorPara(env, r).consultar({ ingreso: r.ingreso, salida: r.salida, propia: true, excluirRef: r.cm_ref }); } catch (e) { v = { estado: 'duda', detalle: String(e && e.message || e).slice(0, 80) }; }
    await env.DB.prepare('UPDATE reservas SET vivo_revisado_en = ?, verificacion_vivo = ? WHERE id = ?').bind(t, `${v.estado}: ${v.detalle || ''}`.slice(0, 200), r.id).run();
    if (v.estado === 'ocupado' || v.estado === 'ambiguo') {
      await marcarExcepcion(env, r, 'conflicto_otra_plataforma', `🚨 Mientras esta transferencia está pendiente, ${v.detalle}. NO confirmes sin revisar Booking y Airbnb. Si hay otra reserva, rechazá la solicitud (y devolvé lo recibido).`);
    }
  }
}

/* ---------- Panel: verificación manual y operación ---------- */
const ESTADOS_TRF = ['bloqueo', 'pago_en_proceso'];

async function nochesRetenidas(env, id) {
  return (await env.DB.prepare('SELECT COUNT(*) n FROM noches WHERE reserva_id = ?').bind(id).first()).n;
}

// Confirmar: el administrador vio el dinero en Naranja X e indica el importe. Idempotente y a prueba de doble clic.
export async function verificarTransferencia(env, id, quien, body) {
  let r = await fila(env, id);
  if (!r) throw new ErrorUsuario('no_encontrado', 'Reserva inexistente.', 404);
  if (!esTransferencia(r)) throw new ErrorUsuario('estado_invalido', 'Esta reserva no es por transferencia.', 409);
  if (r.estado === 'confirmada') return { numero: r.numero, resultado: 'ya_confirmada', mensaje: 'Esta reserva ya estaba confirmada. No se hizo nada.' };
  if (![...ESTADOS_TRF, 'vencida'].includes(r.estado)) throw new ErrorUsuario('estado_invalido', `No corresponde: la solicitud está "${r.estado}".`, 409);
  const monto = Number.parseInt(body.monto, 10);
  if (!(monto > 0 && monto < 100000000)) throw new ErrorUsuario('monto_invalido', 'Indicá el importe que viste acreditado en Naranja X.');
  const t = ahora();
  await env.DB.batch([
    env.DB.prepare('UPDATE reservas SET monto_recibido = ?, actualizada = ? WHERE id = ?').bind(monto, t, id),
    evento(env, id, 'transferencia_importe_verificado', { por: quien, monto, esperado: r.sena, nota: String(body.nota || '').slice(0, 300) || null })
  ]);
  // Importe distinto de la seña: revisión manual. Un pago mayor solo se acepta si el administrador lo indica.
  if (monto < r.sena || (monto > r.sena && body.aceptar_diferencia !== true)) {
    const motivo = monto < r.sena ? 'pago_parcial' : 'importe_mayor';
    await env.DB.batch([
      env.DB.prepare(`UPDATE reservas SET estado = CASE WHEN estado = 'bloqueo' THEN 'pago_en_proceso' ELSE estado END, vence_en = CASE WHEN estado = 'bloqueo' THEN NULL ELSE vence_en END,
        revision_limite = COALESCE(revision_limite, ?), revision_manual = 1, excepcion = ?, excepcion_avisada = 1, actualizada = ? WHERE id = ?`)
        .bind(new Date(Date.now() + revisionMs(env)).toISOString(), motivo, t, id),
      evento(env, id, motivo, { por: quien, monto, esperado: r.sena })
    ]);
    return { numero: r.numero, resultado: motivo, mensaje: monto < r.sena
      ? `No se confirmó: recibiste ${fmtPesos(monto)} y la seña es ${fmtPesos(r.sena)} (faltan ${fmtPesos(r.sena - monto)}). Las fechas siguen protegidas.`
      : `No se confirmó: recibiste ${fmtPesos(monto)}, más que la seña (${fmtPesos(r.sena)}). Si es correcto, confirmá de nuevo marcando «aceptar la diferencia».` };
  }
  // Pago tardío: las noches se habían liberado. Se intenta volver a retenerlas en UNA transacción (falla si otra reserva o un bloqueo las tomó).
  if (r.estado === 'vencida' || (await nochesRetenidas(env, id)) !== r.noches) {
    // Cada sentencia exige que la solicitud siga activa: si otra acción la rechazó o canceló mientras tanto, no se
    // insertan noches (nunca queda una solicitud cancelada reteniendo fechas).
    const activa = `(SELECT estado FROM reservas WHERE id = ?) IN ('vencida', 'bloqueo', 'pago_en_proceso')`;
    let rh;
    try {
      rh = await env.DB.batch([
        env.DB.prepare(`DELETE FROM noches WHERE reserva_id = ? AND ${activa}`).bind(id, id),
        ...listaNoches(r.ingreso, r.salida).map(f => env.DB.prepare(`INSERT INTO noches (fecha, reserva_id) SELECT ?, ? WHERE ${activa}`).bind(claveNoche(f, r.origen), id, id)),
        env.DB.prepare(`UPDATE reservas SET estado = 'pago_en_proceso', vence_en = NULL, actualizada = ? WHERE id = ? AND estado IN ('vencida', 'bloqueo', 'pago_en_proceso')`).bind(t, id),
        env.DB.prepare('INSERT INTO eventos (reserva_id, fecha, tipo, detalle) SELECT ?, ?, ?, ? WHERE changes() > 0').bind(id, t, 'fechas_retenidas_nuevamente', JSON.stringify({ por: quien }))
      ]);
    } catch (e) {
      await env.DB.batch([
        env.DB.prepare(`UPDATE reservas SET revision_manual = 1, excepcion = 'pago_tardio_sin_fechas', excepcion_avisada = 1, actualizada = ? WHERE id = ?`).bind(t, id),
        env.DB.prepare(`INSERT INTO devoluciones (reserva_id, mp_order_id, mp_pago_id, monto, motivo, creada) VALUES (?, ?, NULL, ?, 'pago_tardio_sin_fechas', ?)
          ON CONFLICT (mp_order_id, motivo) DO NOTHING`).bind(id, 'TRANSFERENCIA-' + id.slice(0, 8), monto, t),
        evento(env, id, 'pago_tardio_sin_fechas', { por: quien, monto })
      ]);
      return { numero: r.numero, resultado: 'sin_fechas', mensaje: `Las fechas ya no están libres: NO se confirmó. Corresponde devolver ${fmtPesos(monto)} por transferencia (quedó en Devoluciones pendientes) y avisarle al huésped.` };
    }
    if (!rh[rh.length - 2].meta.changes) return { numero: r.numero, resultado: 'sin_cambios', mensaje: 'La solicitud cambió mientras tanto (por ejemplo, fue rechazada). No se confirmó. Actualizá el panel.' };
    r = await fila(env, id);
  }
  // Revisión de Booking y Airbnb en vivo inmediatamente antes de confirmar.
  let vivo;
  try { vivo = await proveedorPara(env, r).consultar({ ingreso: r.ingreso, salida: r.salida, propia: true, excluirRef: r.cm_ref }); } catch (e) { vivo = { estado: 'duda', detalle: String(e && e.message || e).slice(0, 80) }; }
  await env.DB.prepare('UPDATE reservas SET verificacion_vivo = ?, vivo_revisado_en = ? WHERE id = ?').bind(`${vivo.estado}: ${vivo.detalle || ''}`.slice(0, 200), t, id).run();
  if (vivo.estado === 'ocupado' || vivo.estado === 'ambiguo') {
    await marcarExcepcion(env, r, 'conflicto_otra_plataforma', `🚨 Transferencia verificada, pero ${vivo.detalle}. NO se confirmó. Revisá Booking/Airbnb: si hay otra reserva, rechazá la solicitud y devolvé ${fmtPesos(monto)}.`);
    return { numero: r.numero, resultado: 'conflicto', mensaje: `No se confirmó: ${vivo.detalle}. Revisá Booking y Airbnb.` };
  }
  if (vivo.estado !== 'libre' && body.forzar_disponibilidad !== true) {
    await env.DB.prepare(`UPDATE reservas SET revision_manual = 1, excepcion = 'disponibilidad_no_verificada', actualizada = ? WHERE id = ?`).bind(t, id).run();
    return { numero: r.numero, resultado: 'disponibilidad_no_verificada', mensaje: `No se pudo consultar Booking/Airbnb (${vivo.detalle}). Revisalos a mano y, si están libres, confirmá con «ya revisé Booking y Airbnb».` };
  }
  // Transición atómica: si dos personas confirman a la vez, solo una cambia el estado. La acreditación (historial) y el
  // pago se registran SOLO si esa transición ocurrió en esta misma transacción: una única acreditación.
  const pagado = Math.max(monto, r.sena);
  const res = await env.DB.batch([
    env.DB.prepare(`UPDATE reservas SET estado = 'pago_verificado', pagado = ?, saldo = total - ?, vence_en = NULL, acreditada_en = ?, actualizada = ?
      WHERE id = ? AND estado IN ('bloqueo', 'pago_en_proceso')`).bind(pagado, pagado, t, t, id),
    env.DB.prepare('INSERT INTO eventos (reserva_id, fecha, tipo, detalle) SELECT ?, ?, ?, ? WHERE changes() > 0')
      .bind(id, t, 'transferencia_acreditada', JSON.stringify({ por: quien, monto, forzada: body.forzar_disponibilidad === true || undefined })),
    env.DB.prepare(`INSERT OR IGNORE INTO pagos (id, reserva_id, monto, estado, estado_detalle, medio, modo_prueba, recibido)
      SELECT ?, ?, ?, 'processed', ?, 'transferencia', ?, ? WHERE changes() > 0`).bind('TRF-' + id, id, monto, 'verificada_en_naranja_x_por:' + quien, r.origen === 'prueba' ? 1 : 0, t)
  ]);
  if (!res[0].meta.changes) return { numero: r.numero, resultado: 'sin_cambios', mensaje: 'Otra persona ya la estaba confirmando. Actualizá el panel.' };
  if ((env.MODELO_CALENDARIO || 'manual') === 'gestor' && r.cm_estado === 'retenida') { const conf = await proveedorPara(env, r).confirmar(r); await evento(env, id, 'gestor_confirmacion_manual', conf).run(); }
  const resultado = await confirmar(env, await fila(env, id), quien, vivo);
  return { numero: r.numero, resultado, mensaje: resultado === 'confirmada' ? 'Reserva CONFIRMADA. Avisale al huésped por WhatsApp y bloqueá las fechas en Booking y Airbnb.' : 'Revisá el detalle.' };
}

export async function rechazarTransferencia(env, id, quien, body) {
  const r = await fila(env, id);
  if (!r) throw new ErrorUsuario('no_encontrado', 'Reserva inexistente.', 404);
  if (!esTransferencia(r) || ![...ESTADOS_TRF, 'vencida'].includes(r.estado)) throw new ErrorUsuario('estado_invalido', `No corresponde: la solicitud está "${r.estado}".`, 409);
  const motivo = ['no_acreditada', 'comprobante_invalido', 'conflicto_disponibilidad', 'pedido_del_huesped', 'otro'].includes(body.motivo) ? body.motivo : null;
  if (!motivo) throw new ErrorUsuario('motivo', 'Elegí el motivo del rechazo.');
  const t = ahora(), devolver = Number(r.monto_recibido) > 0;
  // Todo depende de que la transición de estado ocurra en ESTA transacción: si otra acción la cambió antes (por ejemplo,
  // una confirmación en otra pestaña), no se borran noches, no se registra nada y se responde 409.
  const res = await env.DB.batch([
    env.DB.prepare(`UPDATE reservas SET estado = 'cancelada', vence_en = NULL, revision_manual = 0, excepcion = ?, actualizada = ? WHERE id = ? AND estado IN ('bloqueo', 'pago_en_proceso', 'vencida')`)
      .bind('transferencia_rechazada:' + motivo, t, id),
    env.DB.prepare('INSERT INTO eventos (reserva_id, fecha, tipo, detalle) SELECT ?, ?, ?, ? WHERE changes() > 0')
      .bind(id, t, 'transferencia_rechazada', JSON.stringify({ por: quien, motivo, nota: String(body.nota || '').slice(0, 300) || null, devolucion: devolver ? r.monto_recibido : null })),
    env.DB.prepare(`DELETE FROM noches WHERE reserva_id = ? AND (SELECT estado FROM reservas WHERE id = ?) = 'cancelada'`).bind(id, id),
    ...(devolver ? [env.DB.prepare(`INSERT INTO devoluciones (reserva_id, mp_order_id, mp_pago_id, monto, motivo, creada)
      SELECT ?, ?, NULL, ?, 'transferencia_rechazada', ? WHERE (SELECT estado FROM reservas WHERE id = ?) = 'cancelada'
      ON CONFLICT (mp_order_id, motivo) DO NOTHING`).bind(id, 'TRANSFERENCIA-' + id.slice(0, 8), r.monto_recibido, t, id)] : [])
  ]);
  if (!res[0].meta.changes) throw new ErrorUsuario('estado_cambio', 'La solicitud cambió mientras tanto (por ejemplo, ya fue confirmada o rechazada). Actualizá el panel.', 409);
  return { numero: r.numero, resultado: 'rechazada', mensaje: `Solicitud rechazada y fechas liberadas.${devolver ? ` Quedó pendiente devolver ${fmtPesos(r.monto_recibido)} por transferencia.` : ''}` };
}

// «Dejar pendiente de revisión»: intervención administrativa que protege las fechas sin vencimiento.
export async function mantenerTransferencia(env, id, quien, body) {
  const r = await fila(env, id);
  if (!r) throw new ErrorUsuario('no_encontrado', 'Reserva inexistente.', 404);
  if (!esTransferencia(r) || !ESTADOS_TRF.includes(r.estado)) throw new ErrorUsuario('estado_invalido', `No corresponde: la solicitud está "${r.estado}".`, 409);
  const t = ahora(), limite = new Date(Date.now() + revisionMs(env)).toISOString();
  const res = await env.DB.batch([
    env.DB.prepare(`UPDATE reservas SET estado = 'pago_en_proceso', vence_en = NULL, revision_limite = ?, alerta_revision_en = NULL, actualizada = ?
      WHERE id = ? AND estado IN ('bloqueo', 'pago_en_proceso') AND (estado = 'pago_en_proceso' OR vence_en > ?)`).bind(limite, t, id, t),
    env.DB.prepare('INSERT INTO eventos (reserva_id, fecha, tipo, detalle) SELECT ?, ?, ?, ? WHERE changes() > 0')
      .bind(id, t, 'retenida_por_administrador', JSON.stringify({ por: quien, nota: String(body.nota || '').slice(0, 300) || null, hasta: limite }))
  ]);
  if (!res[0].meta.changes) {
    const x = await fila(env, id);
    if (x && x.estado === 'bloqueo') throw new ErrorUsuario('vencida', 'El plazo de 60 minutos ya había vencido: no se puede retener. La solicitud se libera sola.', 409);
    throw new ErrorUsuario('estado_cambio', `La solicitud cambió mientras tanto (está "${x ? x.estado : '?'}"). Actualizá el panel.`, 409);
  }
  return { numero: r.numero, resultado: 'en_revision', mensaje: `Queda pendiente de revisión. Las fechas siguen protegidas (próximo aviso: ${horaAR(limite)}).` };
}

export async function verComprobante(env, id, cid) {
  const c = await env.DB.prepare('SELECT tipo, datos, creado FROM comprobantes WHERE id = ? AND reserva_id = ?').bind(Number(cid), id).first();
  if (!c) return new Response('No encontrado', { status: 404, headers: { 'x-robots-tag': 'noindex' } });
  const bytes = c.datos instanceof ArrayBuffer ? new Uint8Array(c.datos) : Uint8Array.from(c.datos);
  return new Response(bytes, { headers: { 'content-type': c.tipo, 'content-disposition': 'inline', 'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' } });
}

/* ---------- Cambios de fechas o huéspedes (siempre con intervención del administrador) ----------
   Diferencia = precio actual de la estadía nueva − precio actual de la estadía original. El importe original se respeta
   (no se recalcula lo ya pactado) y la diferencia se suma al saldo a pagar al ingresar, salvo acuerdo distinto. */
export async function modificarReserva(env, id, quien, body) {
  const r = await fila(env, id);
  if (!r) throw new ErrorUsuario('no_encontrado', 'Reserva inexistente.', 404);
  if (r.estado !== 'confirmada') throw new ErrorUsuario('estado_invalido', 'Solo se modifican reservas confirmadas.', 409);
  const casa = await datosCasa(env);
  const e = validarEstadia({ ingreso: body.ingreso || r.ingreso, salida: body.salida || r.salida, adultos: body.adultos ?? r.adultos, menores: body.menores ?? r.menores }, casa);
  const nuevo = calcularPrecio(casa, e).total;
  let original;
  try { original = calcularPrecio(casa, { ingreso: r.ingreso, salida: r.salida, noches: r.noches, adultos: r.adultos, menores: r.menores, huespedes: r.huespedes }).total; }
  catch { original = r.total; }
  const diferencia = nuevo - original, total = r.total + diferencia, saldo = total - r.pagado;
  const propias = new Set(listaNoches(r.ingreso, r.salida)), nuevas = listaNoches(e.ingreso, e.salida).filter(f => !propias.has(f));
  const choques = [];
  if (nuevas.length) {
    const ph = nuevas.map(() => '?').join(',');
    const a = await env.DB.prepare(`SELECT fecha FROM noches WHERE fecha IN (${ph})`).bind(...nuevas.map(f => claveNoche(f, r.origen))).all();
    const b = await env.DB.prepare(`SELECT fecha FROM noches_manuales WHERE fecha IN (${ph})`).bind(...nuevas).all();
    choques.push(...a.results.map(x => x.fecha.replace(/^P:/, '')), ...b.results.map(x => x.fecha));
    const sync = await calendarioPublicado(env);
    for (const bl of [...(casa.ocupadas || []), ...((sync && sync.ocupadas) || [])]) if (bl && fechaValida(bl.desde) && fechaValida(bl.hasta)) for (const f of listaNoches(bl.desde, bl.hasta)) if (nuevas.includes(f)) choques.push(f);
  }
  let vivo = { estado: 'libre', detalle: 'mismas fechas' };
  if (nuevas.length && !choques.length) { try { vivo = await proveedorPara(env, r).consultar({ ingreso: e.ingreso, salida: e.salida, propia: true, excluirRef: r.cm_ref }); } catch (x) { vivo = { estado: 'duda', detalle: String(x && x.message || x).slice(0, 80) }; } }
  const disponible = !choques.length && vivo.estado === 'libre';
  const propuesta = { numero: r.numero, actual: { ingreso: r.ingreso, salida: r.salida, huespedes: r.huespedes, total: r.total, saldo: r.saldo },
    nuevo: { ingreso: e.ingreso, salida: e.salida, adultos: e.adultos, menores: e.menores, huespedes: e.huespedes, total, saldo }, diferencia, disponible,
    detalle_disponibilidad: choques.length ? `ocupadas: ${[...new Set(choques)].join(', ')}` : vivo.detalle };
  if (body.aplicar !== true) return { ...propuesta, resultado: 'simulacion' };
  if (!disponible && !(vivo.estado === 'duda' && !choques.length && body.forzar_disponibilidad === true)) throw new ErrorUsuario('no_disponible', `No se modificó: ${propuesta.detalle_disponibilidad}.`, 409);
  if (body.acepto_huesped !== true) throw new ErrorUsuario('sin_acuerdo', 'Confirmá que el huésped aceptó el nuevo precio antes de aplicar el cambio.');
  const t = ahora(), cambianFechas = e.ingreso !== r.ingreso || e.salida !== r.salida;
  try {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM noches WHERE reserva_id = ?').bind(id),
      ...listaNoches(e.ingreso, e.salida).map(f => env.DB.prepare('INSERT INTO noches (fecha, reserva_id) VALUES (?, ?)').bind(claveNoche(f, r.origen), id)),
      env.DB.prepare(`UPDATE reservas SET ingreso = ?, salida = ?, noches = ?, adultos = ?, menores = ?, huespedes = ?, total = ?, saldo = ?, precio_noche = ?, actualizada = ?
        ${cambianFechas ? ', bloqueado_booking_en = NULL, bloqueado_booking_por = NULL, bloqueado_airbnb_en = NULL, bloqueado_airbnb_por = NULL, aviso_bloqueo_en = NULL' : ''}
        WHERE id = ? AND estado = 'confirmada'`).bind(e.ingreso, e.salida, e.noches, e.adultos, e.menores, e.huespedes, total, saldo, Math.round(total / e.noches), t, id),
      evento(env, id, 'reserva_modificada', { por: quien, antes: propuesta.actual, despues: propuesta.nuevo, diferencia, nota: String(body.nota || '').slice(0, 300) || null })
    ]);
  } catch (x) {
    throw new ErrorUsuario('no_disponible', 'No se modificó: otra reserva o un bloqueo tomó alguna de esas noches.', 409);
  }
  await avisarDuenos(env, [`✏️ ${etiqueta(r)} · Reserva modificada por ${quien}`,
    `Antes: ${fmtFecha(r.ingreso)} → ${fmtFecha(r.salida)} · ${r.huespedes} huéspedes · total ${fmtPesos(r.total)}`,
    `Ahora: ${fmtFecha(e.ingreso)} → ${fmtFecha(e.salida)} · ${e.huespedes} huéspedes · total ${fmtPesos(total)} · saldo al ingresar ${fmtPesos(saldo)}`,
    cambianFechas ? '⚠️ Actualizá los bloqueos en Booking y Airbnb (liberá las fechas viejas y bloqueá las nuevas).' : null].filter(Boolean).join('\n'));
  return { ...propuesta, resultado: 'modificada' };
}

// Saldo cobrado al ingresar (efectivo o transferencia a Naranja X), ausencia (no-show) y cargos extraordinarios documentados.
export async function registrarOperacion(env, id, quien, body, tipo) {
  const r = await fila(env, id);
  if (!r) throw new ErrorUsuario('no_encontrado', 'Reserva inexistente.', 404);
  if (r.estado !== 'confirmada') throw new ErrorUsuario('estado_invalido', 'Solo para reservas confirmadas.', 409);
  const t = ahora(), nota = String(body.nota || '').slice(0, 500) || null;
  if (tipo === 'saldo') {
    const medio = ['efectivo', 'transferencia'].includes(body.medio) ? body.medio : null;
    const monto = Number.parseInt(body.monto, 10);
    if (!medio) throw new ErrorUsuario('medio', 'El saldo se cobra en efectivo o por transferencia a Naranja X.');
    if (!(monto > 0)) throw new ErrorUsuario('monto_invalido', 'Indicá el importe cobrado.');
    const res = await env.DB.prepare('UPDATE reservas SET saldo_cobrado_en = ?, actualizada = ? WHERE id = ? AND saldo_cobrado_en IS NULL').bind(t, t, id).run();
    if (!res.meta.changes) throw new ErrorUsuario('ya_registrado', 'El saldo ya figura cobrado.', 409);
    await evento(env, id, 'saldo_cobrado', { por: quien, medio, monto, esperado: r.saldo, nota }).run();
    return { numero: r.numero, resultado: 'saldo_cobrado', mensaje: monto === r.saldo ? 'Saldo registrado.' : `Registrado ${fmtPesos(monto)} (el saldo era ${fmtPesos(r.saldo)}).` };
  }
  if (tipo === 'no-show') {
    if (r.ingreso > new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10)) throw new ErrorUsuario('antes_de_tiempo', 'La ausencia se registra desde el día de ingreso.', 409);
    const res = await env.DB.prepare('UPDATE reservas SET no_show_en = ?, actualizada = ? WHERE id = ? AND no_show_en IS NULL').bind(t, t, id).run();
    if (!res.meta.changes) throw new ErrorUsuario('ya_registrado', 'La ausencia ya estaba registrada.', 409);
    await evento(env, id, 'no_show', { por: quien, nota }).run();
    return { numero: r.numero, resultado: 'no_show', mensaje: 'Ausencia registrada. Las fechas siguen bloqueadas hasta la salida contratada.' };
  }
  if (tipo === 'cargo-extra') {
    const motivo = ['danos', 'limpieza_extraordinaria', 'rotura', 'servicio_acordado', 'otro'].includes(body.motivo) ? body.motivo : null;
    const monto = Number.parseInt(body.monto, 10);
    if (!motivo || !(monto > 0) || !nota || nota.length < 10) throw new ErrorUsuario('cargo_invalido', 'Indicá motivo, importe y la documentación de respaldo (descripción, fotos o presupuesto).');
    await evento(env, id, 'cargo_extraordinario', { por: quien, motivo, monto, respaldo: nota }).run();
    return { numero: r.numero, resultado: 'cargo_registrado', mensaje: `Cargo de ${fmtPesos(monto)} registrado (no se cobra automáticamente).` };
  }
  throw new ErrorUsuario('accion_invalida', 'Acción inválida.');
}

/* ---------- Mensaje de WhatsApp para el huésped (sin DNI ni datos financieros) ---------- */
export function textoWhatsApp(r, estadoTexto) {
  return [`Hola, soy ${r.nombre}.`, `${r.estado === 'confirmada' ? 'Reserva' : 'Solicitud'} ${r.numero} · Casa Campo Las Maravillas`,
    `Ingreso: ${fmtFecha(r.ingreso)} · Salida: ${fmtFecha(r.salida)}`, `Huéspedes: ${r.huespedes}`, `Estado: ${estadoTexto}`].join('\n');
}


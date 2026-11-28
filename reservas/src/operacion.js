/*
  OPERACIÓN PARA PRODUCCIÓN · Casa Campo Las Maravillas

  1) Interruptor de emergencia (tabla config, clave 'pausa_reservas'): se activa desde el panel, sin redeploy.
     En pausa: no se inician reservas automáticas nuevas y ninguna seña se confirma sola (queda como excepción).
  2) Devoluciones: se EJECUTAN en Mercado Pago (Orders API: POST /v1/orders/{id}/refund) y solo se marcan "realizada"
     cuando Mercado Pago lo CONFIRMA al volver a consultar la orden. Si falla, queda pendiente con el error y alerta.
     Por defecto las ejecuta un dueño con un clic; con DEVOLUCION_AUTOMATICA = "true" se ejecutan solas en los
     conflictos de disponibilidad. Recordatorio por Telegram mientras haya devoluciones pendientes.
  3) Conciliación periódica con el gestor de canales: aunque se pierda un webhook, cada GESTOR_RECONCILIAR_CADA_MIN
     minutos se revisa que nuestras retenciones sigan existiendo en el gestor y que no haya reservas superpuestas.
*/
import { ErrorUsuario, ahora, evento, mpFetch, exigirModoPrueba, esProd, fmtFecha, fmtPesos } from './index.js';
import { proveedorPara } from './disponibilidad.js';
import { marcarExcepcion, avisarDuenos } from './automatico.js';

const panel = env => (env.PANEL_URL || '').trim();

/* ---------- 1) Configuración en caliente e interruptor de emergencia ---------- */
export async function leerConfig(env, clave) {
  try { const r = await env.DB.prepare('SELECT valor FROM config WHERE clave = ?').bind(clave).first(); return r ? r.valor : null; } catch { return null; }
}
export async function escribirConfig(env, clave, valor, por) {
  await env.DB.prepare(`INSERT INTO config (clave, valor, actualizada, por) VALUES (?, ?, ?, ?)
    ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizada = excluded.actualizada, por = excluded.por`).bind(clave, String(valor), ahora(), por || null).run();
}
export const reservasPausadas = async env => (await leerConfig(env, 'pausa_reservas')) === '1';

export async function cambiarPausa(env, pausar, quien) {
  await escribirConfig(env, 'pausa_reservas', pausar ? '1' : '0', quien);
  await evento(env, null, pausar ? 'pausa_emergencia_activada' : 'pausa_emergencia_desactivada', { por: quien }).run();
  await avisarDuenos(env, pausar
    ? `⛔ Reservas automáticas en PAUSA de emergencia (por ${quien}). No se inician reservas nuevas y ninguna seña se confirma sola.`
    : `▶️ Reservas automáticas REANUDADAS (por ${quien}).`);
  return { pausa: pausar };
}

/* ---------- 2) Devoluciones ejecutadas en Mercado Pago ---------- */
export async function ejecutarDevolucion(env, devId, quien) {
  const d = await env.DB.prepare(`SELECT d.*, r.origen, r.mp_entorno, r.numero, r.nombre, r.telefono FROM devoluciones d JOIN reservas r ON r.id = d.reserva_id WHERE d.id = ?`).bind(devId).first();
  if (!d) throw new ErrorUsuario('no_encontrado', 'Devolución inexistente.', 404);
  if (d.estado !== 'pendiente_revision') throw new ErrorUsuario('estado_invalido', 'Esta devolución ya está resuelta.', 409);
  if (!/^ORD/i.test(d.mp_order_id || '')) throw new ErrorUsuario('no_mercado_pago', 'Esta seña no se cobró con Mercado Pago: devolvela por transferencia y marcala como realizada.', 409);
  const prod = esProd({ origen: d.origen, mp_entorno: d.mp_entorno });
  if (!prod) await exigirModoPrueba(env);
  else if (!/^APP_USR-/.test(String(env.MP_ACCESS_TOKEN_PROD || '').trim())) throw new ErrorUsuario('mp_sin_configurar', 'Mercado Pago (producción) no está configurado.', 503);
  // Nunca dos devoluciones del mismo dinero: si ya hay otra devolución REALIZADA de esta orden, no se repite.
  const otra = await env.DB.prepare("SELECT id FROM devoluciones WHERE mp_order_id = ? AND estado = 'realizada' AND id <> ?").bind(d.mp_order_id, d.id).first();
  if (otra) throw new ErrorUsuario('ya_devuelta', 'Esta seña ya fue devuelta por otra gestión. No se repite.', 409);
  const id = encodeURIComponent(d.mp_order_id);
  const res = await mpFetch(env, `/v1/orders/${id}/refund`, { method: 'POST', idempotencia: `devolucion-${d.mp_order_id}`, prod });
  // Nunca se confía en la respuesta del pedido: se vuelve a consultar el estado REAL de la orden.
  const o = await mpFetch(env, `/v1/orders/${id}`, { prod });
  const st = o.data && o.data.status, reintegros = (o.data && o.data.transactions && o.data.transactions.refunds) || [];
  const confirmado = st === 'refunded' || reintegros.some(x => ['processed', 'approved', 'refunded'].includes(x.status));
  const t = ahora();
  if (confirmado) {
    await env.DB.batch([
      env.DB.prepare("UPDATE devoluciones SET estado = 'realizada', ejecutada_en = ?, intentos = intentos + 1, ultimo_error = NULL WHERE id = ? AND estado = 'pendiente_revision'").bind(t, d.id),
      evento(env, d.reserva_id, 'devolucion_ejecutada_mp', { por: quien, monto: d.monto, order: d.mp_order_id })
    ]);
    await avisarDuenos(env, `💸 ${d.origen === 'prueba' ? '🧪 PRUEBA · ' : ''}${d.numero} · Devolución de ${fmtPesos(d.monto)} CONFIRMADA por Mercado Pago (${quien}).`);
    return { ok: true, estado: 'realizada', ejecutada_en: t };
  }
  const detalle = `HTTP ${res.status}${res.data && (res.data.message || res.data.error) ? ' · ' + String(res.data.message || res.data.error).slice(0, 120) : ''} · orden ${st || 'sin estado'}`;
  await env.DB.batch([
    env.DB.prepare('UPDATE devoluciones SET intentos = intentos + 1, ultimo_error = ? WHERE id = ?').bind(detalle, d.id),
    evento(env, d.reserva_id, 'devolucion_fallo', { por: quien, detalle })
  ]);
  await avisarDuenos(env, [`⚠️ ${d.origen === 'prueba' ? '🧪 PRUEBA · ' : ''}${d.numero} · Mercado Pago NO confirmó la devolución de ${fmtPesos(d.monto)}`, detalle, 'Sigue pendiente: reintentá desde el panel o hacela desde la cuenta de Mercado Pago.', panel(env)].filter(Boolean).join('\n'));
  throw new ErrorUsuario('devolucion_no_confirmada', 'Mercado Pago no confirmó la devolución. Sigue pendiente: ' + detalle, 502);
}

// Conflictos de disponibilidad con seña cobrada: si DEVOLUCION_AUTOMATICA = "true", se devuelve sola (con verificación).
export async function devolverSiCorresponde(env, reservaId, motivo) {
  if (env.DEVOLUCION_AUTOMATICA !== 'true' || !/ocupad|tomadas|superpos/.test(motivo || '')) return;
  const { results } = await env.DB.prepare("SELECT id FROM devoluciones WHERE reserva_id = ? AND estado = 'pendiente_revision'").bind(reservaId).all();
  for (const { id } of results) { try { await ejecutarDevolucion(env, id, 'automatica'); } catch (e) { console.warn('Devolución automática no confirmada', id, e && e.message); } }
}

// Mientras haya devoluciones pendientes, recordatorio por Telegram (la primera a la hora, después una vez por día).
export async function recordarDevoluciones(env) {
  const hace1h = new Date(Date.now() - 3600e3).toISOString(), hace24h = new Date(Date.now() - 864e5).toISOString();
  const { results } = await env.DB.prepare(`SELECT d.id, d.monto, d.creada, d.ultimo_error, r.numero, r.origen FROM devoluciones d JOIN reservas r ON r.id = d.reserva_id
    WHERE d.estado = 'pendiente_revision' AND ((d.avisada_en IS NULL AND d.creada < ?) OR d.avisada_en < ?) LIMIT 20`).bind(hace1h, hace24h).all();
  if (!results.length) return;
  await avisarDuenos(env, ['⏰ Devoluciones PENDIENTES (todavía no se devolvió el dinero):',
    ...results.map(x => `• ${x.origen === 'prueba' ? '🧪 ' : ''}${x.numero} · ${fmtPesos(x.monto)}${x.ultimo_error ? ' · último error: ' + x.ultimo_error : ''}`), panel(env)].filter(Boolean).join('\n'));
  const t = ahora();
  await env.DB.batch(results.map(x => env.DB.prepare('UPDATE devoluciones SET avisada_en = ? WHERE id = ?').bind(t, x.id)));
}

/* ---------- 3) Conciliación periódica con el gestor de canales ---------- */
export async function reconciliarGestor(env, forzar = false) {
  const cada = Math.max(1, Number(env.GESTOR_RECONCILIAR_CADA_MIN || 10));
  if (!forzar && new Date().getUTCMinutes() % cada !== 0) return;
  const hoy = new Date().toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(`SELECT * FROM reservas WHERE cm_proveedor = 'smoobu' AND cm_ref IS NOT NULL AND cm_estado IN ('retenida', 'confirmada')
    AND estado IN ('bloqueo','pendiente_pago','pago_en_proceso','pago_verificado','confirmada') AND salida >= ? ORDER BY ingreso LIMIT 100`).bind(hoy).all();
  // Una sola casa con reservas a 18 meses: 100 por pasada las cubre todas (≈ 2 llamadas c/u, muy por debajo del límite de 700/min).
  let dudas = 0;
  for (const r of results) {
    const prov = proveedorPara(env, r);
    if (!prov.verificarRetencion) continue;
    const ret = await prov.verificarRetencion(r);
    if (ret.estado === 'cancelada') {
      await env.DB.prepare("UPDATE reservas SET cm_estado = 'liberada' WHERE id = ?").bind(r.id).run();
      await marcarExcepcion(env, r, 'gestor_cancelo', 'La conciliación periódica detectó que la retención o reserva ya no existe en el gestor de canales. Las fechas podrían estar abiertas en Booking o Airbnb.');
      continue;
    }
    const c = await prov.consultar({ ingreso: r.ingreso, salida: r.salida, excluirRef: r.cm_ref });
    if (ret.estado === 'duda' || c.estado === 'duda') { dudas++; continue; }
    if (c.estado === 'ocupado') await marcarExcepcion(env, r, 'superposicion_otro_canal', `La conciliación periódica detectó otra reserva superpuesta en el gestor (${c.detalle}). Revisá de inmediato.`);
  }
  // Salud del gestor: si no responde para ninguna reserva, un aviso cada 6 horas como máximo.
  if (results.length && dudas === results.length) {
    const ultimo = Number(await leerConfig(env, 'gestor_alerta_ms') || 0);
    if (Date.now() - ultimo > 6 * 3600e3) {
      await escribirConfig(env, 'gestor_alerta_ms', Date.now(), 'sistema');
      await avisarDuenos(env, '⚠️ El gestor de canales no responde a la conciliación periódica. Mientras tanto, ninguna seña se confirma sola si no se puede verificar la disponibilidad.');
    }
  }
  return { revisadas: results.length, dudas };
}

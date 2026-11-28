/* Bloqueos MANUALES del calendario desde el panel (reservas de Booking o Airbnb, o uso personal).
   - Se guardan en D1 (bloqueos_manuales + noches_manuales) y ocupan las fechas AL INSTANTE en la web.
   - noches_manuales.fecha es clave primaria: dos bloqueos no pueden pisarse, ni con dos toques simultáneos.
   - Un disparador impide que una reserva de la web tome una noche bloqueada (ver migración 0007).
   - Nunca se liberan solos: iCal puede tardar o no mostrar la reserva, y eso no cambia el bloqueo. */
import { json, ErrorUsuario, leerJson, ahora, fechaValida, listaNoches, calendarioPublicado, datosCasa, revisarEnVivo } from './index.js';

const ORIGENES = { booking: 'Booking', airbnb: 'Airbnb', personal: 'Bloqueo personal' };
const hoyAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const auditar = (env, id, accion, por, detalle) => env.DB.prepare('INSERT INTO auditoria_bloqueos (bloqueo_id, fecha, accion, por, detalle) VALUES (?, ?, ?, ?, ?)')
  .bind(id, ahora(), accion, por || null, detalle ? JSON.stringify(detalle).slice(0, 1000) : null);

function validar(body) {
  const desde = String(body.desde || ''), hasta = String(body.hasta || ''), origen = String(body.origen || '');
  if (!fechaValida(desde) || !fechaValida(hasta)) throw new ErrorUsuario('fechas_invalidas', 'Elegí la fecha de ingreso y la de salida.');
  if (hasta <= desde) throw new ErrorUsuario('fechas_invalidas', 'La salida tiene que ser posterior al ingreso.');
  if (hasta <= hoyAR()) throw new ErrorUsuario('fechas_invalidas', 'Esas fechas ya pasaron.');
  const noches = listaNoches(desde, hasta);
  if (noches.length > 120) throw new ErrorUsuario('fechas_invalidas', 'Como máximo 120 noches por bloqueo.');
  if (!ORIGENES[origen]) throw new ErrorUsuario('origen_invalido', 'Indicá el origen: Booking, Airbnb o bloqueo personal.');
  return { desde, hasta, origen, noches, nota: String(body.nota || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200) || null };
}

// Reservas de nuestra web que ya ocupan alguna de esas noches (retenidas, pagadas o confirmadas).
async function reservasEnFechas(env, noches) {
  const claves = [...noches, ...noches.map(f => 'P:' + f)], ph = claves.map(() => '?').join(',');
  const { results } = await env.DB.prepare(`SELECT DISTINCT r.id, r.numero, r.estado, r.origen, r.nombre, r.ingreso, r.salida FROM noches n JOIN reservas r ON r.id = n.reserva_id
    WHERE n.fecha IN (${ph})`).bind(...claves).all();
  return results;
}
const describir = rs => rs.map(r => `${r.numero || r.id.slice(0, 8)} (${r.estado}${r.origen === 'prueba' ? ', prueba' : ''}) ${r.ingreso} → ${r.salida}`).join('; ');

async function crear(env, quien, body) {
  const v = validar(body);
  const choque = await reservasEnFechas(env, v.noches);
  if (choque.length && body.forzar !== true) {
    throw new ErrorUsuario('reserva_existente', `ATENCIÓN: esas fechas ya tienen una reserva de nuestra web: ${describir(choque)}. Si de verdad entró también por ${ORIGENES[v.origen]}, hay una SUPERPOSICIÓN: revisala antes. Para bloquear igual, confirmá la advertencia.`, 409);
  }
  const t = ahora();
  try {
    const res = await env.DB.batch([
      env.DB.prepare('INSERT INTO bloqueos_manuales (desde, hasta, origen, nota, estado, creado, creado_por, actualizado) VALUES (?, ?, ?, ?, \'activo\', ?, ?, ?)')
        .bind(v.desde, v.hasta, v.origen, v.nota, t, quien, t),
      ...v.noches.map(f => env.DB.prepare('INSERT INTO noches_manuales (fecha, bloqueo_id) VALUES (?, (SELECT MAX(id) FROM bloqueos_manuales))').bind(f)),
      env.DB.prepare('INSERT INTO auditoria_bloqueos (bloqueo_id, fecha, accion, por, detalle) VALUES ((SELECT MAX(id) FROM bloqueos_manuales), ?, ?, ?, ?)')
        .bind(t, 'crear', quien, JSON.stringify({ desde: v.desde, hasta: v.hasta, origen: v.origen, nota: v.nota, forzado: choque.length ? describir(choque) : null }))
    ]);
    const id = res[0].meta.last_row_id;
    return { ok: true, bloqueo: await env.DB.prepare('SELECT * FROM bloqueos_manuales WHERE id = ?').bind(id).first(), advertencia: choque.length ? describir(choque) : null };
  } catch (e) {
    if (!/UNIQUE|PRIMARY KEY|constraint/i.test(String(e && e.message || e))) throw e;
    // Doble toque o bloqueo ya cargado: si es exactamente el mismo, se devuelve el existente (sin duplicar).
    const igual = await env.DB.prepare("SELECT * FROM bloqueos_manuales WHERE estado = 'activo' AND desde = ? AND hasta = ? AND origen = ?").bind(v.desde, v.hasta, v.origen).first();
    if (igual) return { ok: true, bloqueo: igual, repetido: true };
    const ph = v.noches.map(() => '?').join(',');
    const otros = (await env.DB.prepare(`SELECT DISTINCT b.id, b.desde, b.hasta, b.origen FROM noches_manuales n JOIN bloqueos_manuales b ON b.id = n.bloqueo_id WHERE n.fecha IN (${ph})`).bind(...v.noches).all()).results;
    throw new ErrorUsuario('ya_bloqueado', `Alguna de esas noches ya tiene un bloqueo manual: ${otros.map(b => `${ORIGENES[b.origen]} ${b.desde} → ${b.hasta}`).join('; ') || 'otro bloqueo'}. Editalo o liberalo primero.`, 409);
  }
}

async function editar(env, id, quien, body) {
  const b = await env.DB.prepare("SELECT * FROM bloqueos_manuales WHERE id = ? AND estado = 'activo'").bind(id).first();
  if (!b) throw new ErrorUsuario('no_encontrado', 'Bloqueo inexistente o ya liberado.', 404);
  const v = validar({ desde: body.desde ?? b.desde, hasta: body.hasta ?? b.hasta, origen: body.origen ?? b.origen, nota: body.nota ?? b.nota });
  const nuevas = v.noches.filter(f => !listaNoches(b.desde, b.hasta).includes(f));
  const choque = nuevas.length ? await reservasEnFechas(env, nuevas) : [];
  if (choque.length && body.forzar !== true) throw new ErrorUsuario('reserva_existente', `ATENCIÓN: las fechas nuevas ya tienen una reserva de nuestra web: ${describir(choque)}. Para continuar igual, confirmá la advertencia.`, 409);
  const t = ahora();
  try {
    // Todo o nada: si alguna noche nueva choca con otro bloqueo, no cambia nada.
    await env.DB.batch([
      env.DB.prepare('DELETE FROM noches_manuales WHERE bloqueo_id = ?').bind(id),
      ...v.noches.map(f => env.DB.prepare('INSERT INTO noches_manuales (fecha, bloqueo_id) VALUES (?, ?)').bind(f, id)),
      env.DB.prepare("UPDATE bloqueos_manuales SET desde = ?, hasta = ?, origen = ?, nota = ?, actualizado = ? WHERE id = ? AND estado = 'activo'").bind(v.desde, v.hasta, v.origen, v.nota, t, id),
      auditar(env, id, 'editar', quien, { antes: { desde: b.desde, hasta: b.hasta, origen: b.origen, nota: b.nota }, despues: { desde: v.desde, hasta: v.hasta, origen: v.origen, nota: v.nota } })
    ]);
  } catch (e) {
    if (/UNIQUE|PRIMARY KEY|constraint/i.test(String(e && e.message || e))) throw new ErrorUsuario('ya_bloqueado', 'Las fechas nuevas se superponen con otro bloqueo manual. No se cambió nada.', 409);
    throw e;
  }
  return { ok: true, bloqueo: await env.DB.prepare('SELECT * FROM bloqueos_manuales WHERE id = ?').bind(id).first() };
}

// Liberar: primero se muestra qué más ocupa esas fechas (reservas de la web, calendarios de Booking/Airbnb);
// recién con confirmado = true se libera. Solo se quita ESTE bloqueo: lo demás sigue ocupando las fechas.
async function liberar(env, id, quien, body) {
  const b = await env.DB.prepare("SELECT * FROM bloqueos_manuales WHERE id = ? AND estado = 'activo'").bind(id).first();
  if (!b) throw new ErrorUsuario('no_encontrado', 'Bloqueo inexistente o ya liberado.', 404);
  const noches = listaNoches(b.desde, b.hasta);
  const [reservas, sync, vivo] = await Promise.all([reservasEnFechas(env, noches), calendarioPublicado(env), revisarEnVivo(env, b.desde, b.hasta).catch(() => null)]);
  const casa = await datosCasa(env);
  const externas = [...(casa.ocupadas || []).map(x => ({ ...x, fuente: 'directa (casa.json)' })), ...((sync && sync.ocupadas) || [])]
    .filter(x => x && fechaValida(x.desde) && fechaValida(x.hasta) && listaNoches(x.desde, x.hasta).some(d => noches.includes(d)));
  const siguen = [
    ...reservas.map(r => `reserva web ${r.numero} (${r.estado})`),
    ...externas.map(x => `${x.fuente || 'plataforma'} ${x.desde} → ${x.hasta} (copia sincronizada)`),
    ...((vivo && vivo.ocupadas_en) || []).map(f => `${f} lo muestra ocupado ahora (iCal en vivo)`)
  ];
  const revision = { bloqueo: b, siguen_ocupadas_por: siguen, calendarios_sin_respuesta: (vivo && vivo.fallaron) || [] };
  if (body.confirmado !== true) return { ok: true, vista_previa: true, ...revision };
  const t = ahora();
  const res = await env.DB.batch([
    env.DB.prepare("UPDATE bloqueos_manuales SET estado = 'liberado', liberado = ?, liberado_por = ?, actualizado = ? WHERE id = ? AND estado = 'activo'").bind(t, quien, t, id),
    env.DB.prepare('DELETE FROM noches_manuales WHERE bloqueo_id = ?').bind(id),
    auditar(env, id, 'liberar', quien, { desde: b.desde, hasta: b.hasta, origen: b.origen, siguen_ocupadas_por: siguen, motivo: String(body.motivo || '').slice(0, 200) || null })
  ]);
  if (!res[0].meta.changes) throw new ErrorUsuario('no_encontrado', 'El bloqueo ya había sido liberado.', 409);
  return { ok: true, liberado: true, ...revision };
}

async function listar(env) {
  const [act, lib, aud] = await Promise.all([
    env.DB.prepare("SELECT * FROM bloqueos_manuales WHERE estado = 'activo' ORDER BY desde").all(),
    env.DB.prepare("SELECT * FROM bloqueos_manuales WHERE estado = 'liberado' ORDER BY liberado DESC LIMIT 20").all(),
    env.DB.prepare('SELECT * FROM auditoria_bloqueos ORDER BY id DESC LIMIT 50').all()
  ]);
  return { activos: act.results, liberados: lib.results, auditoria: aud.results, origenes: ORIGENES };
}

export async function apiBloqueos(req, env, url, quien) {
  const p = url.pathname, h = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
  if (p === '/api/admin/bloqueos' && req.method === 'GET') return json(await listar(env), 200, h);
  if (p === '/api/admin/bloqueos' && req.method === 'POST') return json(await crear(env, quien, await leerJson(req)), 200, h);
  let m = p.match(/^\/api\/admin\/bloqueos\/(\d+)$/);
  if (m && req.method === 'POST') return json(await editar(env, Number(m[1]), quien, await leerJson(req)), 200, h);
  m = p.match(/^\/api\/admin\/bloqueos\/(\d+)\/liberar$/);
  if (m && req.method === 'POST') return json(await liberar(env, Number(m[1]), quien, await leerJson(req).catch(() => ({}))), 200, h);
  return null;
}

// Noches bloqueadas a mano (para disponibilidad, calendario del panel y exportación).
export async function bloquesManuales(env) {
  try { return (await env.DB.prepare("SELECT id, desde, hasta, origen FROM bloqueos_manuales WHERE estado = 'activo'").all()).results; } catch { return []; }
}

/* Tarifas dinámicas (temporada dic-2026 a mar-2027), administradas desde el panel y guardadas en D1 (config "tarifas").
   - Los importes de cada temporada son el INGRESO NETO objetivo por noche (mínimo: hasta 4 huéspedes; máximo: 11).
   - De 5 a 10 huéspedes se interpola en forma lineal. Una tarifa "fija" vale igual para cualquier grupo.
   - Precio público = neto / (1 − seña % × comisión % × (1 + IVA %)), redondeado HACIA ARRIBA a $1.000: cubre el costo
     estimado de Mercado Pago sobre la seña sin bajar el neto. No se agregan recargos después de mostrar el precio.
   - Prioridad por noche: noche manual > fecha especial > fin de semana (viernes y sábado) > tarifa base.
     La disponibilidad (reservas, bloqueos, iCal) se revisa aparte y siempre manda.
   - Descuento directo (opcional): solo con una referencia de Booking/Airbnb cargada y verificada; nunca en fechas
     especiales; el precio nunca baja del público mínimo (neto + comisión). Se calcula una sola vez.
   - Las reservas guardan su importe al crearse: cambiar tarifas nunca modifica reservas existentes. */
import { leerConfig, escribirConfig } from './operacion.js';
import { json, ErrorUsuario, leerJson, ahora, fechaValida, listaNoches, fmtPesos } from './index.js';

const T = (desde, hasta, nombre, min, max, extra = {}) => ({ nombre, desde, hasta, min, max, ...extra });
export const TARIFAS_INICIALES = {
  version: 1,
  venta: { desde: '2026-12-01', hasta: '2027-04-01' }, // hasta = última salida posible (última noche: 31/03/2027)
  comision: { pct: 6.6, iva: 21, sena_pct: 50 },
  redondeo: 1000,
  min_noches: 2,
  temporadas: [
    T('2026-12-01', '2026-12-04', 'Diciembre inicio', 160000, 210000),
    T('2026-12-05', '2026-12-08', 'Fin de semana largo 8 de diciembre', 200000, 260000, { especial: true }),
    T('2026-12-09', '2026-12-17', 'Diciembre', 160000, 210000, { finde: { min: 175000, max: 230000 } }),
    T('2026-12-18', '2026-12-23', 'Previa de Navidad', 185000, 245000),
    T('2026-12-24', '2026-12-25', 'Navidad', null, null, { fija: 350000, especial: true }),
    T('2026-12-26', '2026-12-31', 'Fin de año (temporada alta)', 205000, 295000, { especial: true }),
    T('2027-01-01', '2027-01-31', 'Enero', 205000, 295000, { finde: { min: 215000, max: 305000 } }),
    T('2027-02-01', '2027-02-04', 'Febrero inicio', 195000, 285000),
    T('2027-02-05', '2027-02-09', 'Carnaval y festival', 265000, 365000, { especial: true }),
    T('2027-02-10', '2027-02-20', 'Febrero', 205000, 295000),
    T('2027-02-21', '2027-02-28', 'Febrero fin', 180000, 270000, { finde: null }),
    T('2027-03-01', '2027-03-19', 'Marzo', 180000, 270000, { finde: { min: 195000, max: 285000 } }),
    T('2027-03-20', '2027-03-23', 'Fin de semana largo 24 de marzo', 205000, 300000, { especial: true }),
    T('2027-03-24', '2027-03-27', 'Semana Santa', 260000, 360000, { especial: true }),
    T('2027-03-28', '2027-03-28', 'Domingo de Pascua', 220000, 310000, { especial: true }),
    T('2027-03-29', '2027-03-31', 'Marzo fin', 180000, 270000)
  ],
  noches: {},             // { "AAAA-MM-DD": { min, max } | { fija } } tarifa manual de una noche
  descuento_directo: { activo: false, pct: 15, referencias: [] } // referencias: [{ desde, hasta, plataforma, precio_4, precio_11, verificada }]
};

export async function cargarTarifas(env) {
  if (env.TARIFAS_DINAMICAS !== 'true') return null;
  const v = await leerConfig(env, 'tarifas');
  try { return v ? JSON.parse(v) : TARIFAS_INICIALES; } catch { return TARIFAS_INICIALES; }
}

const factorComision = t => (t.comision.sena_pct / 100) * (t.comision.pct / 100) * (1 + t.comision.iva / 100);
const arriba = (v, r) => Math.ceil(v / r - 1e-9) * r;
const interpolar = (min, max, h) => min + (max - min) * (Math.min(Math.max(h, 4), 11) - 4) / 7;
const diaSemana = f => new Date(f + 'T12:00:00Z').getUTCDay(); // 5 viernes, 6 sábado

function regla(t, f) {
  const n = t.noches && t.noches[f];
  if (n) return { ...n, nombre: n.nombre || 'Tarifa manual de la noche', regla: 'noche_manual', especial: n.especial !== false };
  const cands = (t.temporadas || []).filter(s => f >= s.desde && f <= s.hasta);
  if (!cands.length) return null;
  const largo = s => Date.parse(s.hasta) - Date.parse(s.desde);
  cands.sort((a, b) => (b.especial ? 1 : 0) - (a.especial ? 1 : 0) || largo(a) - largo(b));
  const s = cands[0], finde = [5, 6].includes(diaSemana(f));
  if (s.fija) return { ...s, regla: 'fecha_especial' };
  if (finde && s.finde && s.finde.min) return { ...s, min: s.finde.min, max: s.finde.max, regla: s.especial ? 'fecha_especial' : 'fin_de_semana' };
  return { ...s, regla: s.especial ? 'fecha_especial' : 'base' };
}

export function precioNoche(t, f, huespedes) {
  const r = regla(t, f);
  if (!r) return null;
  const neto = r.fija ? Number(r.fija) : interpolar(Number(r.min), Number(r.max), huespedes);
  const minimo = arriba(neto / (1 - factorComision(t)), t.redondeo || 1000); // precio público mínimo (cubre la comisión)
  let publico = minimo, descuento = null;
  const dd = t.descuento_directo || {};
  if (dd.activo && !r.especial) {
    const ref = (dd.referencias || []).find(x => f >= x.desde && f <= x.hasta && x.verificada && x.precio_4 && x.precio_11);
    if (ref) {
      const pRef = interpolar(Number(ref.precio_4), Number(ref.precio_11), huespedes);
      publico = Math.max(minimo, arriba(pRef * (1 - Number(dd.pct || 15) / 100), t.redondeo || 1000));
      if (publico < pRef) descuento = { plataforma: ref.plataforma, referencia: Math.round(pRef), verificada: ref.verificada };
    }
  }
  return { fecha: f, neto: Math.round(neto), publico, minimo, regla: r.regla, temporada: r.nombre, especial: !!r.especial, descuento };
}

export function validarVenta(t, e) {
  if (e.ingreso < t.venta.desde || e.salida > t.venta.hasta) {
    throw new ErrorUsuario('fuera_de_temporada', `Por ahora tomamos reservas para noches del ${fmtF(t.venta.desde)} al ${fmtF(prevDay(t.venta.hasta))} (salida hasta el ${fmtF(t.venta.hasta)}).`);
  }
  const noches = listaNoches(e.ingreso, e.salida);
  const minimo = Math.max(Number(t.min_noches || 2), ...noches.map(f => { const r = regla(t, f); return Number((r && r.min_noches) || 0); }));
  if (noches.length < minimo) throw new ErrorUsuario('estadia_minima', `Para esas fechas la estadía mínima es de ${minimo} noches.`);
}
const prevDay = f => new Date(Date.parse(f + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
const fmtF = f => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;

export function cotizarDinamico(t, e) {
  const detalle = listaNoches(e.ingreso, e.salida).map(f => precioNoche(t, f, e.huespedes));
  if (detalle.some(x => !x)) throw new ErrorUsuario('sin_tarifa', 'Todavía no hay tarifa cargada para alguna de esas noches. Consultanos por WhatsApp.');
  const total = detalle.reduce((a, x) => a + x.publico, 0);
  const sena = Math.round(total * t.comision.sena_pct / 100);
  const comision = Math.round(sena * (t.comision.pct / 100) * (1 + t.comision.iva / 100));
  const conDesc = detalle.filter(x => x.descuento);
  let descuento = null;
  if (conDesc.length === detalle.length) {
    const ref = conDesc.reduce((a, x) => a + x.descuento.referencia, 0);
    const pct = Math.floor((1 - total / ref) * 100);
    if (pct >= 1) descuento = { pct, plataforma: conDesc[0].descuento.plataforma, total_referencia: ref };
  }
  return {
    precio_noche: Math.round(total / detalle.length), total, sena, saldo: total - sena, moneda: 'ARS', tarifa_dinamica: true,
    noches_detalle: detalle.map(x => ({ fecha: x.fecha, precio: x.publico, temporada: x.temporada, especial: x.especial })),
    descuento_directo: descuento,
    _interno: { neto_total: detalle.reduce((a, x) => a + x.neto, 0), comision_estimada: comision, detalle }
  };
}

// Resumen público para el calendario de la web: ventana de venta y precio "desde" por cantidad de huéspedes.
export function resumenPublico(t) {
  const noches = listaNoches(t.venta.desde > hoy() ? t.venta.desde : hoy(), t.venta.hasta);
  const desde = {};
  for (let h = 1; h <= 11; h++) desde[h] = noches.length ? Math.min(...noches.map(f => (precioNoche(t, f, h) || { publico: Infinity }).publico)) : null;
  return { venta: t.venta, min_noches: t.min_noches, desde };
}
const hoy = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);

/* ---------- Validación de lo que se guarda desde el panel ---------- */
function validarTarifas(t) {
  const err = m => { throw new ErrorUsuario('tarifas_invalidas', m); };
  if (!t || typeof t !== 'object') err('Configuración inválida.');
  if (!fechaValida(t.venta?.desde) || !fechaValida(t.venta?.hasta) || t.venta.hasta <= t.venta.desde) err('Revisá las fechas de venta.');
  const c = t.comision || {};
  if (!(c.pct >= 0 && c.pct < 30 && c.iva >= 0 && c.iva <= 30 && c.sena_pct > 0 && c.sena_pct <= 100)) err('Revisá la comisión, el IVA y el porcentaje de seña.');
  if (![1, 10, 100, 500, 1000, 5000].includes(Number(t.redondeo))) err('Redondeo inválido.');
  if (!(t.min_noches >= 1 && t.min_noches <= 14)) err('Estadía mínima inválida.');
  const okPar = (min, max) => Number(min) >= 10000 && Number(max) >= Number(min) && Number(max) <= 5000000;
  for (const s of t.temporadas || []) {
    if (!fechaValida(s.desde) || !fechaValida(s.hasta) || s.hasta < s.desde) err(`Fechas inválidas en «${s.nombre || '?'}».`);
    if (s.fija ? !(Number(s.fija) >= 10000 && Number(s.fija) <= 5000000) : !okPar(s.min, s.max)) err(`Importes inválidos en «${s.nombre || s.desde}» (mínimo ≤ máximo).`);
    if (s.finde && (s.finde.min || s.finde.max) && !okPar(s.finde.min, s.finde.max)) err(`Fin de semana inválido en «${s.nombre || s.desde}».`);
  }
  for (const [f, n] of Object.entries(t.noches || {})) {
    if (!fechaValida(f)) err(`Fecha inválida: ${f}.`);
    if (n.fija ? !(Number(n.fija) >= 10000) : !okPar(n.min, n.max)) err(`Importes inválidos para la noche ${f}.`);
  }
  const dd = t.descuento_directo || {};
  if (dd.activo && !(dd.pct > 0 && dd.pct <= 15)) err('El descuento directo debe estar entre 1 y 15 %.');
  for (const r of dd.referencias || []) if (!fechaValida(r.desde) || !fechaValida(r.hasta) || !okPar(r.precio_4, r.precio_11) || !r.plataforma || !fechaValida(r.verificada || '')) err('Cada referencia necesita fechas, plataforma, precios para 4 y 11 huéspedes y fecha de verificación.');
  return t;
}

export async function apiTarifas(req, env, url, quien) {
  const p = url.pathname, h = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
  if (p === '/api/admin/tarifas' && req.method === 'GET') {
    const v = await leerConfig(env, 'tarifas');
    const { results } = await env.DB.prepare('SELECT id, fecha, por, nota FROM tarifas_historial ORDER BY id DESC LIMIT 30').all();
    return json({ tarifas: v ? JSON.parse(v) : TARIFAS_INICIALES, guardadas: !!v, activas_en_web: env.TARIFAS_DINAMICAS === 'true', historial: results }, 200, h);
  }
  if (p === '/api/admin/tarifas' && req.method === 'POST') {
    const b = await leerJson(req);
    const t = validarTarifas(b.tarifas);
    t.version = (Number(t.version) || 1);
    const texto = JSON.stringify(t);
    await escribirConfig(env, 'tarifas', texto, quien);
    await env.DB.prepare('INSERT INTO tarifas_historial (fecha, por, nota, tarifas) VALUES (?, ?, ?, ?)').bind(ahora(), quien, String(b.nota || '').slice(0, 200) || null, texto).run();
    return json({ ok: true, mensaje: 'Tarifas guardadas. Las reservas existentes conservan su importe.' }, 200, h);
  }
  if (p === '/api/admin/tarifas/simular' && req.method === 'POST') {
    const b = await leerJson(req);
    const t = b.tarifas ? validarTarifas(b.tarifas) : (JSON.parse(await leerConfig(env, 'tarifas') || 'null') || TARIFAS_INICIALES);
    const e = { ingreso: String(b.ingreso || ''), salida: String(b.salida || ''), huespedes: Math.min(Math.max(Number(b.huespedes) || 4, 1), 11) };
    if (!fechaValida(e.ingreso) || !fechaValida(e.salida) || e.salida <= e.ingreso) throw new ErrorUsuario('fechas_invalidas', 'Elegí ingreso y salida.');
    let aviso = null; try { validarVenta(t, e); } catch (x) { aviso = x.message; }
    const c = cotizarDinamico(t, e);
    return json({ ...c, neto_total: c._interno.neto_total, comision_estimada: c._interno.comision_estimada, detalle: c._interno.detalle, aviso, _interno: undefined }, 200, h);
  }
  const m = p.match(/^\/api\/admin\/tarifas\/historial\/(\d+)$/);
  if (m && req.method === 'GET') {
    const r = await env.DB.prepare('SELECT * FROM tarifas_historial WHERE id = ?').bind(Number(m[1])).first();
    if (!r) throw new ErrorUsuario('no_encontrado', 'Versión inexistente.', 404);
    return json({ ...r, tarifas: JSON.parse(r.tarifas) }, 200, h);
  }
  return null;
}
export { fmtPesos as _fmt };

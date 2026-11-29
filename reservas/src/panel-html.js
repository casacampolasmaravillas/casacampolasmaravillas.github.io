// Panel privado (HTML + JS sin dependencias). Centro de SUPERVISIÓN: el sistema reserva, cobra y confirma solo;
// los dueños miran el estado, atienden las excepciones y, si el modo lo requiere, aprueban solicitudes.
// Ojo: es String.raw y el JS del navegador no usa template literals (no hay comillas invertidas adentro).
export const PANEL_HTML = String.raw`<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Panel · Casa Campo Las Maravillas</title>
<style>
:root{--bg:#f7f2e9;--card:#fff;--ink:#2a2822;--mut:#6b665a;--sage:#5b6b4a;--terra:#964d2c;--line:#e5dccb}
*{box-sizing:border-box}body{font:15px/1.5 system-ui,sans-serif;margin:0;background:var(--bg);color:var(--ink)}
header{background:var(--sage);color:#fff;padding:10px 16px;display:flex;flex-wrap:wrap;gap:4px 16px;align-items:center;justify-content:space-between}
header small{opacity:.85}nav{display:flex;gap:4px;flex-wrap:wrap;padding:8px 16px;background:#fff;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:5}
nav button{border:0;background:none;padding:8px 12px;border-radius:8px;font:inherit;cursor:pointer;color:var(--mut)}nav button.on{background:#e3e8da;color:var(--ink);font-weight:700}
nav .n{display:inline-block;min-width:1.4em;padding:0 .35em;border-radius:99px;background:var(--terra);color:#fff;font-size:12px;margin-left:4px}
main{max-width:1100px;margin:0 auto;padding:16px}h2{font-size:1.1rem;margin:22px 0 8px}h2:first-child{margin-top:4px}
.s{background:var(--card);border-radius:10px;padding:12px 14px;margin:8px 0;box-shadow:0 1px 3px #0001}
.e{display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;font-weight:700;background:#eee;margin-right:4px}
.confirmada,.ok{background:#e3e8da}.bloqueo,.pendiente_pago,.pago_en_proceso,.nueva{background:#fbeedd}.pago_verificado{background:#dfe8f3}
.conflicto,.mal{background:#f6dcd0;color:var(--terra)}.vencida,.cancelada,.rechazada{background:#eee;color:#777}.prueba{background:#964d2c;color:#fff}
button{font:inherit;padding:6px 12px;border-radius:8px;border:1px solid #ccc;background:#fff;cursor:pointer;margin:6px 6px 0 0}
.pri{background:var(--sage);color:#fff;border-color:var(--sage)}.no{color:var(--terra)}.m{color:var(--mut);font-size:13px}.msg{color:var(--terra);margin:6px 0 0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px}.kv{background:var(--card);border-radius:10px;padding:10px 12px;box-shadow:0 1px 3px #0001}
.kv small{display:block;color:var(--mut);font-size:12px;text-transform:uppercase;letter-spacing:.05em}.kv b.si{color:var(--sage)}.kv b.nn{color:var(--terra)}
table{width:100%;border-collapse:collapse;background:var(--card);border-radius:10px;overflow:hidden;box-shadow:0 1px 3px #0001;font-size:14px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}tr.fila{cursor:pointer}tr.fila:hover{background:#faf6ee}
.vacio{color:var(--mut);padding:8px 0}select,input{font:inherit;padding:6px 8px;border:1px solid #ccc;border-radius:8px}
.cal{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}.mes{background:var(--card);border-radius:10px;padding:10px;box-shadow:0 1px 3px #0001}
.mes h3{margin:0 0 6px;font-size:1rem}.dias{display:grid;grid-template-columns:repeat(7,1fr);gap:3px}
.dia{min-height:42px;border-radius:6px;padding:2px 4px;font-size:12px;background:#f3efe6}.dia b{display:block}.dia span{font-size:10px;display:block;line-height:1.15;overflow:hidden}
.t-confirmada{background:#c9d6b8}.t-retenida{background:#f4d9b3}.t-externa{background:#d9d4e8}.t-directa_manual{background:#cfe0ea}.t-manual{background:#e7b8a6}.blq{background:#fff;border:1px solid #ddd;border-radius:12px;padding:12px;margin:0 0 14px}.blq label{display:block;margin:6px 0 2px;font-size:.9em}.blq input,.blq select{width:100%;box-sizing:border-box;font-size:16px;padding:10px}.blq .fila2{display:grid;grid-template-columns:1fr 1fr;gap:8px}.blq button.grande{width:100%;padding:12px;font-size:16px;margin-top:10px}.bm{border:1px solid #e3cfc5;border-radius:10px;padding:10px;margin:8px 0;background:#fffaf7}.bm button{margin:6px 6px 0 0}.t-prueba{background:repeating-linear-gradient(45deg,#f3efe6,#f3efe6 4px,#e8c9b9 4px,#e8c9b9 8px)}
.ley{display:flex;flex-wrap:wrap;gap:10px;margin:8px 0}.ley i{display:inline-block;width:14px;height:14px;border-radius:3px;vertical-align:-2px;margin-right:4px}
dialog{border:0;border-radius:12px;max-width:760px;width:94vw;padding:18px;box-shadow:0 10px 40px #0004}dialog::backdrop{background:#0005}
.ev{font-size:13px;border-left:3px solid var(--line);padding:2px 0 2px 10px;margin:4px 0}.ev b{font-weight:600}
#login{max-width:420px}#login input{width:100%}
</style></head><body>
<header><b>Casa Campo Las Maravillas · Panel</b><small id="info">Cargando…</small></header>
<nav id="tabs"><button data-t="resumen" class="on">Resumen</button><button data-t="reservas">Reservas</button><button data-t="calendario">Calendario</button><button data-t="tarifas">Tarifas</button><button data-t="solicitudes">Solicitudes</button><button data-t="sistema">Sistema</button></nav>
<main>
<div id="login" hidden><p>Clave de administración (solo pruebas locales; en producción se entra con Cloudflare Access):</p><input id="clave" type="password" autocomplete="off"><button class="pri" id="entrar">Entrar</button></div>
<section id="v-resumen"></section><section id="v-reservas" hidden></section><section id="v-calendario" hidden></section><section id="v-tarifas" hidden></section><section id="v-solicitudes" hidden></section><section id="v-sistema" hidden></section>
</main>
<dialog id="dlg"><div id="dlg-c"></div><button id="dlg-x">Cerrar</button></dialog>
<script>
document.addEventListener('click', async function (e) {
  var b = e.target.closest('button[data-trf]'); if (!b) return;
  var a = b.dataset.trf, id = b.dataset.id, u = '/api/admin/reservas/' + id + '/', r;
  try {
    if (a === 'ver-comp') {
      var cid = b.dataset.c; if (!cid) { var dd = await api(u.slice(0, -1)); if (!dd.comprobantes.length) return alert('Sin comprobantes.'); cid = dd.comprobantes[dd.comprobantes.length - 1].id; }
      var w = window.open('', '_blank'); var rr = await fetch(u + 'comprobantes/' + cid, { headers: H() }); if (!rr.ok) { if (w) w.close(); return alert('No se pudo abrir el comprobante.'); }
      var url = URL.createObjectURL(await rr.blob()); if (w) w.location = url; else location.href = url; return;
    }
    if (a === 'confirmar') {
      var m = prompt('Importe que VISTE ACREDITADO en Naranja X (seña esperada: ' + p(b.dataset.sena) + '). Solo números:', b.dataset.sena); if (m === null) return;
      var body = { monto: Number(String(m).replace(/[^0-9]/g, '')) };
      r = await post(u + 'verificar-transferencia', body);
      if (r.resultado === 'importe_mayor' && confirm(r.mensaje + '\n\n¿Aceptar la diferencia y confirmar?')) { body.aceptar_diferencia = true; r = await post(u + 'verificar-transferencia', body); }
      if (r.resultado === 'disponibilidad_no_verificada' && confirm(r.mensaje + '\n\n¿Ya revisaste Booking y Airbnb y están libres? Aceptar confirma la reserva.')) { body.forzar_disponibilidad = true; r = await post(u + 'verificar-transferencia', body); }
    }
    if (a === 'mantener') { var n = prompt('Dejar pendiente de revisión (las fechas quedan protegidas). Nota opcional:'); if (n === null) return; r = await post(u + 'mantener-transferencia', { nota: n }); }
    if (a === 'rechazar') {
      var mo = prompt('Motivo del rechazo:\n1 = la transferencia no se acreditó\n2 = comprobante inválido o falso\n3 = conflicto de disponibilidad\n4 = lo pidió el huésped\n5 = otro', '1'); if (mo === null) return;
      var mot = { 1: 'no_acreditada', 2: 'comprobante_invalido', 3: 'conflicto_disponibilidad', 4: 'pedido_del_huesped', 5: 'otro' }[mo.trim()]; if (!mot) return alert('Elegí un número del 1 al 5.');
      var nt = prompt('Nota (opcional):') || ''; if (!confirm('¿Rechazar la solicitud y liberar las fechas?')) return; r = await post(u + 'rechazar-transferencia', { motivo: mot, nota: nt });
    }
    if (a === 'modificar') {
      var ing = prompt('Nueva fecha de ingreso (AAAA-MM-DD):', b.dataset.ing); if (ing === null) return; var sal = prompt('Nueva fecha de salida (AAAA-MM-DD):', b.dataset.sal); if (sal === null) return;
      var ad = prompt('Adultos:', b.dataset.ad); if (ad === null) return; var me = prompt('Menores:', b.dataset.me); if (me === null) return;
      var cb = { ingreso: ing.trim(), salida: sal.trim(), adultos: Number(ad), menores: Number(me) }, sim = await post(u + 'modificar', cb);
      if (!sim.disponible) return alert('No disponible: ' + sim.detalle_disponibilidad);
      if (!confirm('Nuevo total: ' + p(sim.nuevo.total) + ' (diferencia ' + p(sim.diferencia) + ').\nNuevo saldo a pagar al ingresar: ' + p(sim.nuevo.saldo) + '.\n\n¿El huésped ACEPTÓ este nuevo precio? Aceptar aplica el cambio.')) return;
      cb.aplicar = true; cb.acepto_huesped = true; cb.nota = prompt('Nota del cambio (opcional):') || ''; r = await post(u + 'modificar', cb); r.mensaje = 'Reserva modificada. Nuevo saldo al ingresar: ' + p(r.nuevo.saldo) + '.';
    }
    if (a === 'saldo') { var md = prompt('Medio del saldo: 1 = efectivo · 2 = transferencia a Naranja X', '1'); if (md === null) return; var im = prompt('Importe cobrado:', b.dataset.saldo); if (im === null) return; r = await post(u + 'saldo', { medio: md.trim() === '2' ? 'transferencia' : 'efectivo', monto: Number(String(im).replace(/[^0-9]/g, '')) }); }
    if (a === 'no-show') { if (!confirm('¿Registrar que el huésped no se presentó? Las fechas siguen bloqueadas hasta la salida contratada.')) return; r = await post(u + 'no-show', { nota: prompt('Nota (opcional):') || '' }); }
    if (a === 'cargo') {
      var cm = prompt('Motivo: 1 = daños · 2 = limpieza extraordinaria · 3 = rotura · 4 = servicio acordado · 5 = otro', '1'); if (cm === null) return; var ci = prompt('Importe:'); if (ci === null) return; var cr = prompt('Respaldo (descripción, fotos, presupuesto):'); if (cr === null) return;
      r = await post(u + 'cargo-extra', { motivo: { 1: 'danos', 2: 'limpieza_extraordinaria', 3: 'rotura', 4: 'servicio_acordado', 5: 'otro' }[cm.trim()], monto: Number(String(ci).replace(/[^0-9]/g, '')), nota: cr });
    }
    if (r) { alert(r.mensaje || 'Listo.'); var dl = document.getElementById('dlg'); if (dl && dl.open) dl.close(); mostrar(actual); }
  } catch (err) { alert(err.message); }
});
var H = function () { var c = sessionStorage.getItem('clave'); return c ? { 'x-admin-clave': c } : {}; };
var api = async function (u, o) { o = o || {}; var h = Object.assign({ 'content-type': 'application/json' }, H(), o.headers || {}); var r = await fetch(u, Object.assign({}, o, { headers: h })); var d = await r.json().catch(function () { return {}; }); if (r.status === 401) { document.getElementById('login').hidden = false; throw new Error('no autorizado'); } if (!r.ok) { var er = new Error(d.mensaje || d.error || r.status); er.codigo = d.error; throw er; } return d; };
var post = function (u, b) { return api(u, { method: 'POST', body: JSON.stringify(b || {}) }); };
var $ = function (s) { return document.querySelector(s); };
var f = function (s) { return s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : ''; };
var fh = function (s) { return s ? new Date(s).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''; };
var p = function (n) { return '$' + Number(n || 0).toLocaleString('es-AR'); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
var ESTADOS = { bloqueo: 'retenida', pendiente_pago: 'esperando pago', pago_en_proceso: 'pago en proceso', pago_verificado: 'seña acreditada', confirmada: 'confirmada', vencida: 'vencida', cancelada: 'cancelada', conflicto: 'conflicto' };
var MOTIVOS = {
  confirmacion_manual: 'Seña acreditada. La confirmación automática está apagada: confirmala si todo está bien.',
  sin_gestor_verificado: 'Seña acreditada, pero sin gestor de canales verificado (iCal). Revisá Booking y Airbnb, cerrá las fechas y confirmá.',
  disponibilidad_dudosa: 'Seña acreditada, pero no se pudo verificar la disponibilidad. Revisá las plataformas antes de confirmar.',
  gestor_no_retuvo: 'Seña acreditada, pero el gestor de canales no pudo retener las fechas.',
  gestor_no_confirmo: 'Seña acreditada, pero el gestor no registró la confirmación (las fechas siguen como provisionales).',
  gestor_cancelo: 'La retención fue cancelada en el gestor de canales mientras seguía activa aquí.',
  superposicion_otro_canal: 'Entró una reserva de otro canal que se superpone con esta. Revisá de inmediato.',
  ocupado_en_gestor: 'Las fechas se ocuparon en otro canal antes de confirmar: devolver el 100 % de la seña.',
  pago_tardio_fechas_tomadas: 'El pago llegó después de vencer la retención y las fechas ya estaban tomadas: devolver la seña.',
  error_confirmacion: 'Error técnico al intentar confirmar. Revisá el detalle.',
  prueba_productiva: 'PRUEBA PRODUCTIVA: pago real verificado. Devolvelo desde «Devoluciones pendientes».',
  bloqueo_manual_pendiente: 'Seña acreditada: falta confirmar.',
  sena_incompleta: 'El pago recibido es menor que la seña: no se confirmó.',
  sin_retencion: 'Seña acreditada, pero las noches ya no estaban retenidas: no se confirmó.',
  pausa_de_emergencia: 'Seña acreditada durante la pausa de emergencia: revisá y confirmá.',
  conflicto_reportado_por_duenos: 'Conflicto reportado por ustedes: corresponde devolver el 100 % de la seña.',
  ocupado_en_calendario_importado: 'Las fechas figuraban ocupadas en Booking o Airbnb: devolver el 100 % de la seña.',
  pago_parcial: 'Transferencia por un importe MENOR que la seña: no se confirmó. Las fechas siguen protegidas.',
  importe_mayor: 'Transferencia por un importe MAYOR que la seña: confirmá marcando «aceptar la diferencia» si es correcto.',
  pago_tardio: 'Comprobante enviado DESPUÉS del plazo de 60 min: las fechas se habían liberado. Verificá el pago; al confirmar se intenta retenerlas de nuevo.',
  pago_tardio_sin_fechas: 'Pago tardío y las fechas ya no están libres: devolver por transferencia.',
  conflicto_otra_plataforma: 'Booking o Airbnb muestran esas fechas ocupadas: NO confirmar sin revisar. Si hay otra reserva, rechazar y devolver.',
  disponibilidad_no_verificada: 'No se pudo consultar Booking/Airbnb: revisalos a mano antes de confirmar.',
  revision_demorada: 'Pasaron más de 12 h desde el comprobante sin verificar. Las fechas siguen protegidas hasta que lo resuelvas.'
};
var motivo = function (r) { return MOTIVOS[r.excepcion] || (r.estado === 'conflicto' ? 'Conflicto con el pago (' + esc(r.excepcion || 'revisar') + '): corresponde devolver la seña.' : esc(r.excepcion || '')); };
var etiq = function (r) { return '<span class="e ' + r.estado + '">' + (ESTADOS[r.estado] || r.estado) + '</span>' + (r.origen === 'prueba' ? '<span class="e prueba">prueba</span>' : ''); };
var medio = function (r) { return r.medio_pago === 'transferencia' ? 'transferencia' : r.medio_pago === 'mercadopago' ? 'Mercado Pago' : (r.modo === 'solicitud' ? 'solicitud' : '—'); };
var linea = function (r) { return '<b>' + esc(r.numero || r.id.slice(0, 8)) + '</b> · ' + f(r.ingreso) + ' → ' + f(r.salida) + ' · ' + r.noches + ' noches · ' + r.huespedes + ' huéspedes · seña ' + p(r.sena) + ' · ' + medio(r) + '<div class="m">' + esc(r.nombre) + ' · <a href="https://wa.me/' + esc(String(r.telefono).replace(/[^0-9]/g, '')) + '" target="_blank" rel="noopener">' + esc(r.telefono) + '</a>' + (r.email ? ' · ' + esc(r.email) : '') + '</div>'; };
var boton = function (txt, accion, id, cls) { return '<button class="' + (cls || '') + '" data-acc="' + accion + '" data-id="' + id + '">' + txt + '</button>'; };

async function verResumen() {
  var d = await api('/api/admin/resumen'), s = d.sistema, el = $('#v-resumen'), h = '';
  var tb = d.tareas_bloqueo || [], nAt = d.excepciones.length + tb.length + d.devoluciones.length + (d.transferencias || []).filter(function (x) { return x.estado !== 'bloqueo'; }).length;
  $('#tabs [data-t=resumen]').innerHTML = 'Resumen' + (nAt ? '<span class="n">' + nAt + '</span>' : '');
  if (s.pausa) h += '<div class="s" style="border:2px solid #964d2c"><b>⛔ Reservas automáticas en PAUSA de emergencia.</b> No se inician reservas nuevas y ninguna seña se confirma sola.' + boton('Reanudar reservas automáticas', 'pausa-off', 0, 'pri') + '</div>';
  if (tb.length) {
    var enl = (s.enlace_booking ? '<a href="' + esc(s.enlace_booking) + '" target="_blank" rel="noopener">Abrir calendario de Booking</a> ' : '') + (s.enlace_airbnb ? '<a href="' + esc(s.enlace_airbnb) + '" target="_blank" rel="noopener">Abrir calendario de Airbnb</a>' : '');
    h += '<h2>Pendiente de bloquear fechas en Booking y Airbnb (' + tb.length + ')</h2><p class="m">Estas reservas YA están confirmadas y el huésped tiene su comprobante. Las casillas son solo para su seguimiento: no cambian nada para el huésped.</p>';
    h += tb.map(function (r) {
      var cas = function (canal, nom) { var en = r['bloqueado_' + canal + '_en']; return '<label class="cas"><input type="checkbox" data-bloq="' + canal + '" data-id="' + r.id + '"' + (en ? ' checked' : '') + '> Ya bloqueé en ' + nom + (en ? ' <span class="m">(' + esc(r['bloqueado_' + canal + '_por'] || '') + ' · ' + fh(en) + ')</span>' : '') + '</label>'; };
      return '<div class="s" style="border:2px solid #c98a1b">' + etiq(r) + linea(r) +
        '<p class="msg">Bloquear: <b>' + f(r.ingreso) + ' → ' + f(r.salida) + '</b> (el día de salida queda libre). Confirmada el ' + fh(r.confirmada_en) + ' · seña ' + p(r.pagado) + ' · saldo ' + p(r.saldo) + '.</p>' +
        '<p class="m">Aviso por Telegram: ' + (r.aviso_bloqueo_en ? 'enviado ' + fh(r.aviso_bloqueo_en) : '<b>todavía no entregado</b> (se reintenta cada minuto)') + '</p>' +
        (enl ? '<p>' + enl + '</p>' : '') +
        '<p>' + cas('booking', 'Booking') + '<br>' + cas('airbnb', 'Airbnb') + '</p>' +
        boton('Ver detalle', 'ver', r.id) + boton('Hay conflicto (fechas ya ocupadas)', 'conflicto', r.id, 'no') + '</div>';
    }).join('');
  }
  var tr = d.transferencias || [];
  h += '<h2>Transferencias a Naranja X (' + tr.length + ')</h2><p class="m">Un comprobante NO prueba que el dinero ingresó: confirmá solo después de verlo acreditado en Naranja X. Con comprobante, las fechas nunca se liberan solas.</p>';
  h += tr.length ? tr.map(function (r) {
    var limite = r.estado === 'bloqueo' ? 'Debe subir el comprobante antes de: <b>' + fh(r.vence_en) + '</b> (si no, se libera sola)'
      : r.estado === 'vencida' ? '<b>Pago tardío</b>: comprobante del ' + fh(r.comprobante_en) + '. Las fechas se habían liberado.'
      : 'Comprobante recibido ' + fh(r.comprobante_en) + ' · revisar antes de: <b>' + fh(r.revision_limite) + '</b>' + (r.revision_limite && new Date(r.revision_limite) < new Date() ? ' <b class="msg">(VENCIDO: sigue protegida hasta que la resuelvas)</b>' : '');
    var est = r.estado === 'bloqueo' ? 'esperando comprobante' : r.estado === 'vencida' ? 'pago tardío' : 'pendiente de verificación';
    return '<div class="s"' + (r.estado !== 'bloqueo' ? ' style="border:2px solid #c98a1b"' : '') + '><span class="e ' + r.estado + '">' + est + '</span>' + (r.origen === 'prueba' ? '<span class="e prueba">prueba</span>' : '') + linea(r) +
      '<p class="msg" style="color:inherit">Monto esperado (seña 50 %): <b>' + p(r.sena) + '</b> · total ' + p(r.total) + (r.monto_recibido ? ' · verificado: <b>' + p(r.monto_recibido) + '</b>' : '') + '</p>' +
      '<div class="m">' + limite + ' · comprobantes: ' + (r.comprobantes || 0) + '</div>' + (r.excepcion ? '<p class="msg">' + motivo(r) + '</p>' : '') +
      (r.comprobantes ? '<button data-trf="ver-comp" data-id="' + r.id + '">Ver comprobante</button>' : '') +
      '<button class="pri" data-trf="confirmar" data-id="' + r.id + '" data-sena="' + r.sena + '">Confirmar (ya lo vi en Naranja X)</button>' +
      (r.estado === 'vencida' ? '' : '<button data-trf="mantener" data-id="' + r.id + '">Dejar pendiente de revisión</button>') +
      '<button class="no" data-trf="rechazar" data-id="' + r.id + '">Rechazar</button>' + boton('Ver detalle', 'ver', r.id) + '</div>';
  }).join('') : '<p class="vacio">No hay transferencias pendientes.</p>';
  h += '<h2>Requieren su atención (' + d.excepciones.length + ')</h2>';
  h += d.excepciones.length ? d.excepciones.map(function (r) { return '<div class="s">' + etiq(r) + linea(r) + '<p class="msg">' + motivo(r) + '</p>' + boton('Ver detalle', 'ver', r.id) + (r.estado === 'pago_verificado' ? boton('Confirmar reserva', 'confirmar', r.id, 'pri') : '') + boton('Marcar como resuelto', 'resolver', r.id) + '</div>'; }).join('') : '<p class="vacio">Nada pendiente. El sistema está funcionando solo. ✓</p>';
  if (d.devoluciones.length) h += '<h2>Devoluciones pendientes (' + d.devoluciones.length + ')</h2>' + d.devoluciones.map(function (x) { return '<div class="s">' + (x.origen === 'prueba' ? '<span class="e prueba">prueba</span>' : '') + '<b>' + esc(x.numero) + '</b> · devolver <b>' + p(x.monto) + '</b> · ' + esc(x.nombre) + ' · ' + esc(x.telefono) + '<div class="m">' + esc(MOTIVOS[x.motivo] || x.motivo) + ' · ' + fh(x.creada) + (x.intentos ? ' · intentos: ' + x.intentos : '') + '</div>' + (x.ultimo_error ? '<p class="msg">Último error de Mercado Pago: ' + esc(x.ultimo_error) + '</p>' : '') + '<p class="m">El dinero todavía NO se devolvió.</p>' + (/^ORD/i.test(x.mp_order_id || '') ? boton('Devolver con Mercado Pago', 'dev-ejecutar', x.id, 'pri') : '') + boton('Ya la devolví por otro medio', 'dev-realizada', x.id) + boton('Descartar', 'dev-descartada', x.id) + '</div>'; }).join('');
  h += '<h2>En curso: esperando pago (' + d.pendientes.length + ')</h2>';
  h += d.pendientes.length ? d.pendientes.map(function (r) { return '<div class="s">' + etiq(r) + linea(r) + '<div class="m">Retenida hasta ' + fh(r.vence_en) + '</div>' + boton('Ver detalle', 'ver', r.id) + (['bloqueo', 'pendiente_pago'].includes(r.estado) ? boton('Cancelar y liberar fechas', 'cancelar', r.id, 'no') : '') + '</div>'; }).join('') : '<p class="vacio">No hay pagos en curso.</p>';
  h += '<h2>Próximas llegadas confirmadas (' + d.proximas.length + ')</h2>';
  h += d.proximas.length ? d.proximas.map(function (r) { return '<div class="s">' + etiq(r) + linea(r) + '<div class="m">Saldo a cobrar al ingresar (efectivo o transferencia a Naranja X): <b>' + p(r.saldo) + '</b>' + (r.saldo_cobrado_en ? ' ✓ cobrado ' + fh(r.saldo_cobrado_en) : '') + (r.no_show_en ? ' · <b>no se presentó</b>' : '') + ' · confirmada ' + (r.confirmada_por === 'automatica' ? 'automáticamente' : 'por ' + esc(r.confirmada_por)) + ' el ' + fh(r.confirmada_en) + '</div>' + boton('Ver detalle', 'ver', r.id) + '</div>'; }).join('') : '<p class="vacio">No hay llegadas confirmadas.</p>';
  var ar = (await api('/api/admin/arrepentimientos')).arrepentimientos, arP = ar.filter(function (x) { return x.estado === 'recibida'; });
  if (arP.length) $('#tabs [data-t=resumen]').innerHTML = 'Resumen<span class="n">' + (nAt + arP.length) + '</span>';
  var arH = '<h2>Arrepentimientos (' + arP.length + ' sin responder)</h2><p class="m">Botón de arrepentimiento: hay que responder dentro de las 24 h. No es una cancelación voluntaria común.</p>';
  arH += ar.length ? ar.slice(0, 20).map(function (x) {
    return '<div class="s"' + (x.estado === 'recibida' ? ' style="border:2px solid #b3261e"' : '') + '><b>' + esc(x.gestion) + '</b> · ' + esc(x.estado) + (x.origen === 'prueba' ? '<span class="e prueba">prueba</span>' : '') + ' · recibida ' + fh(x.creada) +
      '<div class="m">' + esc(x.nombre) + ' · ' + esc(x.email) + (x.telefono ? ' · ' + esc(x.telefono) : '') + '</div>' +
      '<div class="m">Reserva: ' + (x.numero ? esc(x.numero) + ' (' + esc(x.reserva_estado) + ') ' + f(x.ingreso) + ' → ' + f(x.salida) + ' · pagado ' + p(x.pagado) : esc(x.numero_reserva || 'sin número') + ' — NO identificada') + '</div>' +
      (x.mensaje ? '<div class="m">«' + esc(x.mensaje) + '»</div>' : '') +
      '<p class="msg">' + esc(x.sugerencia_texto) + '</p>' +
      (x.respuesta ? '<div class="m">Respuesta: ' + esc(x.respuesta) + '</div>' : '') +
      (x.devolucion_estado ? '<div class="m">Devolución: <b>' + (x.devolucion_estado === 'realizada' ? 'realizada (confirmada por Mercado Pago)' : 'pendiente') + '</b>' + (x.ultimo_error ? ' · ' + esc(x.ultimo_error) : '') + '</div>' : '') +
      (x.estado === 'recibida' ? '<button class="pri" data-arr="aceptar" data-id="' + x.id + '">Aceptar: revocar y devolver</button><button class="no" data-arr="rechazar" data-id="' + x.id + '">No procede (responder)</button>' : '') + '</div>';
  }).join('') : '<p class="vacio">No hay solicitudes.</p>';
  h += arH;
  el.innerHTML = h; pintarSistema(s);
}
function pintarSistema(s) {
  var si = function (b, t, n) { return '<b class="' + (b ? 'si' : 'nn') + '">' + (b ? t : n) + '</b>'; };
  $('#v-sistema').innerHTML = '<h2>Estado del sistema</h2><div class="grid">' +
    '<div class="kv"><small>Modo de reserva en la web</small><b>' + ({ whatsapp: 'WhatsApp (actual)', solicitud: 'Solicitud con aprobación', instantanea: 'Reserva automática' }[s.modo_reserva] || s.modo_reserva) + '</b></div>' +
    '<div class="kv"><small>Modelo de calendarios</small><b>' + (s.modelo_calendario === 'gestor' ? 'Gestor de canales' : 'Confirmación automática + bloqueo manual posterior en Booking y Airbnb') + '</b><div class="m">Reservas web con al menos ' + s.anticipacion_minima_h + ' h de anticipación. iCal no es instantáneo: bloqueen apenas llegue el aviso.</div></div>' +
    '<div class="kv"><small>Enlaces a calendarios</small><b>' + (s.enlace_booking ? 'Booking ✓' : 'Booking: sin cargar') + ' · ' + (s.enlace_airbnb ? 'Airbnb ✓' : 'Airbnb: sin cargar') + '</b></div>' +
    '<div class="kv"><small>Disponibilidad externa</small><b>' + (s.proveedor === 'smoobu' ? 'Smoobu (gestor de canales)' : 'iCal de Booking y Airbnb') + '</b></div>' +
    '<div class="kv"><small>Gestor cierra Booking/Airbnb</small>' + si(s.gestor_bloqueo_verificado, 'Verificado', 'No verificado') + '</div>' +
    '<div class="kv"><small>Confirmación automática</small>' + si(s.confirmacion_automatica, 'Activada', 'Apagada') + '</div>' +
    '<div class="kv"><small>Cobros con Mercado Pago</small>' + si(s.pagos_habilitados, 'Activados', 'Apagados') + ' <span class="m">(' + esc(s.mp_modo) + ')</span></div>' +
    '<div class="kv"><small>Retención para pagar</small><b>' + s.retencion_mp_min + ' min (Mercado Pago) · ' + s.retencion_transferencia_min + ' min para subir el comprobante (transferencia); con comprobante, sin vencimiento</b></div>' +
    '<div class="kv"><small>Interruptor de emergencia</small>' + (s.pausa ? '<b class="nn">EN PAUSA</b><br>' + boton('Reanudar', 'pausa-off', 0, 'pri') : '<b class="si">Funcionando</b><br>' + boton('Pausar reservas automáticas', 'pausa-on', 0, 'no')) + '</div>' +
    '<div class="kv"><small>Devoluciones por conflicto</small><b>' + (s.devolucion_automatica ? 'Automáticas (verificadas en Mercado Pago)' : 'Con un clic desde el panel') + '</b></div>' +
    '<div class="kv"><small>Avisos por Telegram</small>' + si(s.telegram, 'Configurados', 'Sin configurar') + '<br><button id="tg-probar">Enviar aviso de prueba</button> <span id="tg-msg" class="m"></span></div></div>' +
    '<p class="m">Los interruptores se cambian en la configuración del servidor (no desde el panel), con autorización.</p>' +
    '<h2>Prueba productiva controlada</h2><p class="m">Cobro REAL de ' + p(s.prueba_real_monto) + ' para comprobar Mercado Pago. No usa fechas reales y no se confirma como estadía. Después se devuelve desde «Devoluciones pendientes».</p>' +
    '<h2>Diagnóstico técnico</h2><button id="dg-ver">Ver diagnóstico de Mercado Pago y Turnstile</button><pre id="dg-res" class="m" style="white-space:pre-wrap"></pre>' +
    (s.prueba_real_habilitada ? '<button class="pri" id="pp-crear">Crear cobro real de prueba</button> <span id="pp-msg" class="m"></span>' : '<p class="m">Apagada (PRUEBA_REAL_HABILITADA). Se habilita solo con autorización.</p>');
  $('#dg-ver').onclick = async function () { $('#dg-res').textContent = 'Consultando…'; try { $('#dg-res').textContent = JSON.stringify(await post('/api/admin/diagnostico'), null, 2); } catch (e) { $('#dg-res').textContent = '✗ ' + e.message; } };
  var pp = $('#pp-crear'); if (pp) pp.onclick = async function () { if (!confirm('¿Crear un cobro REAL de ' + p(s.prueba_real_monto) + '? Pagalo desde una cuenta compradora distinta de la vendedora.')) return; var m = $('#pp-msg'); m.textContent = 'Creando…'; try { var r = await post('/api/admin/prueba-productiva'); m.innerHTML = 'Reserva ' + esc(r.numero) + ' · <a href="' + esc(r.checkout_url) + '" target="_blank" rel="noopener">Abrir el pago en Mercado Pago</a> · <a href="' + esc(r.enlace) + '" target="_blank" rel="noopener">ver comprobante</a> · vence ' + fh(r.vence); } catch (e) { m.textContent = '✗ ' + e.message; } };
  $('#tg-probar').onclick = async function () { var m = $('#tg-msg'); m.textContent = 'Enviando…'; try { var r = await post('/api/admin/telegram/prueba'); m.textContent = r.ok ? '✓ Enviado: revisá Telegram.' : '✗ ' + r.motivo; } catch (e) { m.textContent = '✗ ' + e.message; } };
}
async function verReservas() {
  var vista = (document.getElementById('vista') || {}).value || 'activas';
  var d = await api('/api/admin/reservas?vista=' + vista);
  $('#v-reservas').innerHTML = '<h2>Reservas</h2><p><select id="vista"><option value="activas">Activas</option><option value="confirmadas">Confirmadas</option><option value="excepciones">Con excepción</option><option value="terminadas">Vencidas y canceladas</option><option value="todas">Todas</option></select></p>' +
    (d.reservas.length ? '<table><tr><th>Reserva</th><th>Estado</th><th>Fechas</th><th>Huésped</th><th>Seña / pagado</th><th>Saldo</th><th>Medio</th></tr>' + d.reservas.map(function (r) { return '<tr class="fila" data-id="' + r.id + '"><td><b>' + esc(r.numero || r.id.slice(0, 8)) + '</b></td><td>' + etiq(r) + (r.excepcion ? '<div class="m">⚠ ' + esc(r.excepcion) + '</div>' : '') + '</td><td>' + f(r.ingreso) + ' → ' + f(r.salida) + '<div class="m">' + r.noches + ' noches · ' + r.huespedes + ' h.</div></td><td>' + esc(r.nombre) + '<div class="m">' + esc(r.telefono) + '</div></td><td>' + p(r.sena) + '<div class="m">pagado ' + p(r.pagado) + '</div></td><td>' + p(r.saldo) + '</td><td>' + medio(r) + '</td></tr>'; }).join('') + '</table>' : '<p class="vacio">No hay reservas en esta vista.</p>');
  $('#vista').value = vista; $('#vista').onchange = verReservas;
}
async function verDetalle(id) {
  var d = await api('/api/admin/reservas/' + id), r = d.reserva;
  $('#dlg-c').innerHTML = '<h2>' + etiq(r) + ' Reserva ' + esc(r.numero || r.id.slice(0, 8)) + '</h2>' + linea(r) +
    (r.excepcion ? '<p class="msg">' + motivo(r) + '</p>' : '') +
    '<p class="m">Total ' + p(r.total) + ' · seña ' + p(r.sena) + ' · pagado ' + p(r.pagado) + ' · saldo ' + p(r.saldo) + ' · ' + r.adultos + ' adultos, ' + r.menores + ' menores' + '<br>Titular: DNI ' + esc(r.dni || '—') + (r.mayor_edad ? ' · declaró ser mayor de 18' : '') + ' · costo de procesamiento interno: ' + p(r.costo_procesamiento) + (r.monto_recibido ? ' · transferencia verificada: ' + p(r.monto_recibido) : '') + (r.observaciones ? '<br>Nota: ' + esc(r.observaciones) : '') + '<br>Gestor: ' + esc(r.cm_proveedor || '—') + ' (' + esc(r.cm_estado || '—') + (r.cm_ref ? ', ref ' + esc(r.cm_ref) : '') + ') · Mercado Pago: ' + esc(r.mp_estado || '—') + '</p>' +
    '<h3>Pagos</h3>' + (d.pagos.length ? d.pagos.map(function (x) { return '<div class="ev">' + p(x.monto) + ' · ' + esc(x.estado) + ' ' + esc(x.estado_detalle || '') + ' · ' + esc(x.medio || '') + (x.modo_prueba ? ' · prueba' : '') + ' · ' + fh(x.recibido) + '</div>'; }).join('') : '<p class="m">Sin pagos.</p>') +
    (d.devoluciones.length ? '<h3>Devoluciones</h3>' + d.devoluciones.map(function (x) { return '<div class="ev">' + p(x.monto) + ' · ' + esc(x.estado) + ' · ' + esc(x.motivo) + '</div>'; }).join('') : '') +
    (d.comprobantes && d.comprobantes.length ? '<h3>Comprobantes de transferencia</h3>' + d.comprobantes.map(function (c) { return '<div class="ev">' + fh(c.creado) + ' · ' + esc(c.tipo) + ' · ' + Math.round(c.tamano / 1024) + ' KB <button data-trf="ver-comp" data-id="' + r.id + '" data-c="' + c.id + '">Ver</button></div>'; }).join('') : '') +
    (r.estado === 'confirmada' ? '<h3>Operación</h3><button data-trf="modificar" data-id="' + r.id + '" data-ing="' + r.ingreso + '" data-sal="' + r.salida + '" data-ad="' + r.adultos + '" data-me="' + r.menores + '">Cambiar fechas o huéspedes</button>' +
      (r.saldo_cobrado_en ? '' : '<button data-trf="saldo" data-id="' + r.id + '" data-saldo="' + r.saldo + '">Registrar saldo cobrado</button>') +
      (r.no_show_en ? '' : '<button data-trf="no-show" data-id="' + r.id + '">Registrar que no se presentó</button>') +
      '<button data-trf="cargo" data-id="' + r.id + '">Registrar cargo extraordinario</button>' : '') +
    '<p><button id="dl-enlace" data-id="' + r.id + '">Obtener enlace privado del huésped (para reenviárselo)</button> <span id="dl-res" class="m"></span></p>' +
    '<h3>Historial</h3>' + d.eventos.map(function (e) { return '<div class="ev"><b>' + esc(e.tipo.replace(/_/g, ' ')) + '</b> · ' + fh(e.fecha) + '</div>'; }).join('');
  var de = $('#dl-enlace'); if (de) de.onclick = async function () { if (!confirm('Antes de reenviar el enlace, verificá la identidad del huésped: nombre, teléfono y correo deben coincidir con los de la reserva. El enlace da acceso a su comprobante. ¿Continuar?')) return; try { var x = await post('/api/admin/reservas/' + de.dataset.id + '/enlace'); $('#dl-res').innerHTML = '<input readonly style="width:100%" value="' + esc(x.enlace) + '"> Copialo y enviáselo por WhatsApp. Quedó registrado en el historial.'; } catch (e) { alert(e.message); } };
  $('#dlg').showModal();
}
var calOff = 0;
var NOMBRE_ORIGEN = { booking: 'Booking', airbnb: 'Airbnb', personal: 'Bloqueo personal' };
function formBloqueo(bl) {
  var h = '<div class="blq"><h2>Bloquear fechas</h2><p class="m">Para reservas que entraron por Booking o Airbnb, o para uso personal. Las fechas quedan ocupadas en la web al instante.</p>' +
    '<div class="fila2"><div><label for="b-desde">Ingreso</label><input type="date" id="b-desde"></div><div><label for="b-hasta">Salida</label><input type="date" id="b-hasta"></div></div>' +
    '<label for="b-origen">Origen</label><select id="b-origen"><option value="">Elegí…</option><option value="booking">Booking</option><option value="airbnb">Airbnb</option><option value="personal">Bloqueo personal</option></select>' +
    '<label for="b-nota">Nota (opcional: nombre o número de la reserva)</label><input id="b-nota" maxlength="200">' +
    '<button class="pri grande" id="b-crear">Bloquear fechas</button><p class="msg" id="b-msg"></p></div>';
  h += '<h2>Bloqueos manuales activos (' + bl.activos.length + ')</h2>';
  h += bl.activos.length ? bl.activos.map(function (b) {
    return '<div class="bm"><b>' + esc(NOMBRE_ORIGEN[b.origen] || b.origen) + '</b> · ' + f(b.desde) + ' → ' + f(b.hasta) + ' (salida)' + (b.nota ? '<div class="m">' + esc(b.nota) + '</div>' : '') +
      '<div class="m">Cargado por ' + esc(b.creado_por || '') + ' el ' + fh(b.creado) + (b.actualizado && b.actualizado !== b.creado ? ' · editado ' + fh(b.actualizado) : '') + '</div>' +
      '<button data-bm="editar" data-id="' + b.id + '" data-desde="' + b.desde + '" data-hasta="' + b.hasta + '">Editar fechas</button><button class="no" data-bm="liberar" data-id="' + b.id + '">Liberar</button></div>';
  }).join('') : '<p class="vacio">No hay bloqueos manuales.</p>';
  if (bl.auditoria.length) h += '<details><summary>Historial de bloqueos</summary>' + bl.auditoria.map(function (x) { var dt = {}; try { dt = JSON.parse(x.detalle || '{}'); } catch (e) { } return '<div class="ev"><b>' + esc(x.accion) + '</b> #' + esc(x.bloqueo_id) + ' · ' + esc(x.por || '') + ' · ' + fh(x.fecha) + (dt.desde ? ' · ' + f(dt.desde) + ' → ' + f(dt.hasta) : dt.despues ? ' · ' + f(dt.despues.desde) + ' → ' + f(dt.despues.hasta) : '') + '</div>'; }).join('') + '</details>';
  return h;
}
async function enviarBloqueo(url, body) {
  try { return await post(url, body); }
  catch (e) {
    if (e.codigo === 'reserva_existente' && confirm(e.message + '\n\n¿Bloquear igual?')) { body.forzar = true; return await post(url, body); }
    throw e;
  }
}
async function verCalendario() {
  var base = new Date(), hoy = new Date(base.getFullYear(), base.getMonth() + calOff, 1), desde = hoy.getFullYear() + '-' + String(hoy.getMonth() + 1).padStart(2, '0') + '-01';
  var d = await api('/api/admin/calendario?desde=' + desde + '&meses=4'), bl = await api('/api/admin/bloqueos'), html = formBloqueo(bl) + '<h2>Calendario de ocupación</h2><p><button id="cal-ant"' + (calOff <= 0 ? ' disabled' : '') + '>‹ Meses anteriores</button><button id="cal-sig">Meses siguientes ›</button></p><div class="ley"><span><i class="t-confirmada"></i>Confirmada (web)</span><span><i class="t-retenida"></i>Retenida / pago en curso</span><span><i class="t-externa"></i>Booking / Airbnb</span><span><i class="t-manual"></i>Bloqueo manual (panel)</span><span><i class="t-directa_manual"></i>Directa cargada a mano</span><span><i class="t-prueba"></i>Prueba (no bloquea)</span></div><div class="cal">';
  for (var k = 0; k < 4; k++) {
    var m0 = new Date(hoy.getFullYear(), hoy.getMonth() + k, 1), dias = new Date(m0.getFullYear(), m0.getMonth() + 1, 0).getDate(), lead = (m0.getDay() + 6) % 7;
    var tm = m0.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
    html += '<div class="mes"><h3>' + tm.charAt(0).toUpperCase() + tm.slice(1) + '</h3><div class="dias">' + 'lu ma mi ju vi sá do'.split(' ').map(function (x) { return '<div class="m">' + x + '</div>'; }).join('') + '<div></div>'.repeat(lead);
    for (var i = 1; i <= dias; i++) {
      var fe = m0.getFullYear() + '-' + String(m0.getMonth() + 1).padStart(2, '0') + '-' + String(i).padStart(2, '0'), it = d.dias[fe] || [];
      var real = it.filter(function (x) { return x.tipo !== 'prueba'; }), t = real[0] ? real[0].tipo : (it[0] ? 'prueba' : '');
      html += '<div class="dia ' + (t ? 't-' + t : '') + '" title="' + esc(it.map(function (x) { return x.tipo + (x.numero ? ' ' + x.numero : '') + (x.fuente ? ' ' + x.fuente : ''); }).join(', ')) + '"><b>' + i + '</b>' + (real[0] && real[0].numero ? '<span>' + esc(real[0].numero.slice(-4)) + '</span>' : real[0] && real[0].fuente ? '<span>' + esc(real[0].fuente) + '</span>' : '') + '</div>';
    }
    html += '</div></div>';
  }
  $('#v-calendario').innerHTML = html + '</div><p class="m">Sincronización con Booking/Airbnb: ' + (d.sincronizado ? fh(d.sincronizado) : 'sin datos') + '. Los bloqueos manuales nunca se liberan solos.</p>';
  $('#cal-ant').onclick = function () { calOff = Math.max(0, calOff - 4); verCalendario(); };
  $('#cal-sig').onclick = function () { calOff = Math.min(16, calOff + 4); verCalendario(); };
}
async function verSolicitudes() {
  var d = await api('/api/admin/solicitudes');
  $('#v-solicitudes').innerHTML = '<h2>Solicitudes (modo con aprobación manual)</h2><p class="m">Se usan solo si la web está en modo "solicitud", o como alternativa ante excepciones.</p>' + (d.solicitudes.map(function (s) { return '<div class="s" data-sid="' + s.id + '"><span class="e ' + s.estado + '">' + s.estado + '</span>' + (s.origen === 'prueba' ? '<span class="e prueba">prueba</span>' : '') + '<b>' + esc(s.numero) + '</b> · ' + f(s.ingreso) + ' → ' + f(s.salida) + ' · ' + s.noches + ' noches · ' + s.huespedes + ' huéspedes · total ' + p(s.total) + ' · seña ' + p(s.sena) +
    '<div class="m">' + esc(s.nombre) + ' · ' + esc(s.telefono) + (s.email ? ' · ' + esc(s.email) : '') + (s.retencion_vence ? ' · retenida hasta ' + fh(s.retencion_vence) : '') + '</div>' + (s.observaciones ? '<div class="m">Nota: ' + esc(s.observaciones) + '</div>' : '') +
    (['nueva', 'vencida'].includes(s.estado) ? '<button data-sa="revisar">Revisar disponibilidad</button><button class="pri" data-sa="aprobar">Aprobar y retener fechas</button>' : '') + (['nueva', 'aprobada', 'vencida'].includes(s.estado) ? '<button class="no" data-sa="rechazar">Rechazar</button>' : '') + '<p class="msg"></p></div>'; }).join('') || '<p class="vacio">No hay solicitudes.</p>');
}
var TF = null;
function setRuta(o, ruta, v) { var k = ruta.split('.'); for (var i = 0; i < k.length - 1; i++) { if (o[k[i]] == null || typeof o[k[i]] !== 'object') o[k[i]] = {}; o = o[k[i]]; } o[k[k.length - 1]] = v; }
function getRuta(o, ruta) { return ruta.split('.').reduce(function (a, k) { return a == null ? a : a[k]; }, o); }
function inp(ruta, tipo, ancho) { var v = getRuta(TF, ruta); if (tipo === 'checkbox') return '<input type="checkbox" data-tf="' + ruta + '"' + (v ? ' checked' : '') + '>'; return '<input type="' + (tipo || 'text') + '" data-tf="' + ruta + '" data-num="' + (tipo === 'number' ? 1 : 0) + '" value="' + esc(v == null ? '' : v) + '" style="width:' + (ancho || 110) + 'px">'; }
async function verTarifas() {
  var d = await api('/api/admin/tarifas'); TF = d.tarifas; pintarTarifas(d);
}
function pintarTarifas(d) {
  var h = '<h2>Tarifas</h2><p class="m">Los importes son el <b>ingreso neto objetivo por noche</b> (mínimo = hasta 4 huéspedes; máximo = 11; de 5 a 10 se calcula en proporción). El precio que ve el huésped suma el costo estimado de Mercado Pago sobre la seña y se redondea hacia arriba. Prioridad: noche manual &gt; fecha especial &gt; fin de semana (vie y sáb) &gt; base. Guardar nunca cambia reservas existentes.' + (d && !d.activas_en_web ? ' <b>Atención: las tarifas dinámicas están apagadas en la web.</b>' : '') + '</p>';
  h += '<div class="blq"><h3>General</h3><div class="fila2"><div><label>Venta desde (primera noche)</label>' + inp('venta.desde', 'date', 150) + '</div><div><label>Última salida posible</label>' + inp('venta.hasta', 'date', 150) + '</div></div>' +
    '<div class="fila2"><div><label>Estadía mínima (noches)</label>' + inp('min_noches', 'number', 80) + '</div><div><label>Redondeo ($)</label>' + inp('redondeo', 'number', 90) + '</div></div>' +
    '<div class="fila2"><div><label>Comisión Mercado Pago (%)</label>' + inp('comision.pct', 'number', 80) + '</div><div><label>IVA sobre la comisión (%)</label>' + inp('comision.iva', 'number', 80) + '</div></div>' +
    '<label>Seña (%)</label>' + inp('comision.sena_pct', 'number', 80) + '</div>';
  h += '<h3>Temporadas y fechas especiales</h3><div style="overflow-x:auto"><table><tr><th>Nombre</th><th>Desde (noche)</th><th>Hasta (noche)</th><th>Mín. (≤4)</th><th>Máx. (11)</th><th>Vie/sáb mín.</th><th>Vie/sáb máx.</th><th>Fija (toda la casa)</th><th>Especial</th><th>Estadía mín.</th><th></th></tr>' +
    (TF.temporadas || []).map(function (s, i) { var b = 'temporadas.' + i + '.'; return '<tr><td>' + inp(b + 'nombre', 'text', 170) + '</td><td>' + inp(b + 'desde', 'date', 140) + '</td><td>' + inp(b + 'hasta', 'date', 140) + '</td><td>' + inp(b + 'min', 'number') + '</td><td>' + inp(b + 'max', 'number') + '</td><td>' + inp(b + 'finde.min', 'number') + '</td><td>' + inp(b + 'finde.max', 'number') + '</td><td>' + inp(b + 'fija', 'number') + '</td><td>' + inp(b + 'especial', 'checkbox') + '</td><td>' + inp(b + 'min_noches', 'number', 60) + '</td><td><button data-tfa="quitar-temp" data-i="' + i + '">Quitar</button></td></tr>'; }).join('') +
    '</table></div><button data-tfa="agregar-temp">Agregar temporada</button>';
  var noches = Object.keys(TF.noches || {}).sort();
  h += '<h3>Precio de noches específicas (manda sobre todo lo demás)</h3>' + (noches.length ? '<table><tr><th>Noche</th><th>Mín. (≤4)</th><th>Máx. (11)</th><th>Fija</th><th></th></tr>' + noches.map(function (f) { var b = 'noches.' + f + '.'; return '<tr><td>' + f + '</td><td>' + inp(b + 'min', 'number') + '</td><td>' + inp(b + 'max', 'number') + '</td><td>' + inp(b + 'fija', 'number') + '</td><td><button data-tfa="quitar-noche" data-f="' + f + '">Quitar</button></td></tr>'; }).join('') + '</table>' : '<p class="vacio">Ninguna.</p>') +
    '<p><input type="date" id="tf-nueva-noche"> <button data-tfa="agregar-noche">Agregar noche</button></p>';
  var dd = TF.descuento_directo || (TF.descuento_directo = { activo: false, pct: 15, referencias: [] });
  h += '<h3>Precio directo frente a Booking/Airbnb (opcional)</h3><p class="m">Solo con una tarifa de referencia REAL y verificada. Nunca en fechas especiales y nunca por debajo del mínimo neto + comisión. Sin referencia, la web muestra el precio directo sin anunciar descuentos.</p>' +
    '<p><label>' + inp('descuento_directo.activo', 'checkbox') + ' Activado</label> · hasta ' + inp('descuento_directo.pct', 'number', 60) + ' % menos que la referencia</p>' +
    ((dd.referencias || []).length ? '<table><tr><th>Desde</th><th>Hasta</th><th>Plataforma</th><th>Precio 4 h.</th><th>Precio 11 h.</th><th>Verificada el</th><th></th></tr>' + dd.referencias.map(function (r, i) { var b = 'descuento_directo.referencias.' + i + '.'; return '<tr><td>' + inp(b + 'desde', 'date', 140) + '</td><td>' + inp(b + 'hasta', 'date', 140) + '</td><td>' + inp(b + 'plataforma', 'text', 90) + '</td><td>' + inp(b + 'precio_4', 'number') + '</td><td>' + inp(b + 'precio_11', 'number') + '</td><td>' + inp(b + 'verificada', 'date', 140) + '</td><td><button data-tfa="quitar-ref" data-i="' + i + '">Quitar</button></td></tr>'; }).join('') + '</table>' : '') +
    '<button data-tfa="agregar-ref">Agregar referencia</button>';
  h += '<div class="blq"><h3>Simular presupuesto</h3><div class="fila2"><div><label>Ingreso</label><input type="date" id="sim-in"></div><div><label>Salida</label><input type="date" id="sim-out"></div></div><label>Huéspedes</label><select id="sim-h">' + [1,2,3,4,5,6,7,8,9,10,11].map(function (n) { return '<option' + (n === 4 ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select><button class="grande" data-tfa="simular">Simular con los valores de esta pantalla</button><div id="sim-res"></div></div>';
  h += '<button class="pri grande" data-tfa="guardar">Guardar tarifas</button> <span class="m" id="tf-msg"></span>';
  if (d && d.historial) h += '<h3>Historial de cambios</h3>' + (d.historial.length ? d.historial.map(function (x) { return '<div class="ev">#' + x.id + ' · ' + fh(x.fecha) + ' · ' + esc(x.por || '') + (x.nota ? ' · ' + esc(x.nota) : '') + '</div>'; }).join('') : '<p class="vacio">Todavía no se guardaron cambios (se usan las tarifas iniciales de la temporada).</p>');
  $('#v-tarifas').innerHTML = h; TF._hist = d && d.historial; TF._activas = d && d.activas_en_web;
}
document.addEventListener('change', function (e) {
  var x = e.target.closest('[data-tf]'); if (!x || !TF) return;
  var v = x.type === 'checkbox' ? x.checked : x.value.trim();
  if (x.dataset.num === '1') v = v === '' ? null : Number(v);
  if (v === '') v = null;
  setRuta(TF, x.dataset.tf, v);
});
function limpioTF() {
  var t = JSON.parse(JSON.stringify(TF)); delete t._hist; delete t._activas;
  (t.temporadas || []).forEach(function (s) { if (s.finde && !s.finde.min && !s.finde.max) s.finde = null; if (s.fija) { s.min = null; s.max = null; } });
  Object.keys(t.noches || {}).forEach(function (f) { var n = t.noches[f]; if (n.fija) { delete n.min; delete n.max; } });
  return t;
}
document.addEventListener('click', async function (e) {
  var b = e.target.closest('button[data-tfa]'); if (!b || !TF) return;
  var a = b.dataset.tfa, ctx = { activas_en_web: TF._activas, historial: TF._hist };
  try {
    if (a === 'agregar-temp') { TF.temporadas.push({ nombre: 'Nueva temporada', desde: TF.venta.desde, hasta: TF.venta.desde, min: 150000, max: 200000 }); return pintarTarifas(ctx); }
    if (a === 'quitar-temp') { if (!confirm('¿Quitar esta temporada?')) return; TF.temporadas.splice(Number(b.dataset.i), 1); return pintarTarifas(ctx); }
    if (a === 'agregar-noche') { var f = $('#tf-nueva-noche').value; if (!f) return alert('Elegí la noche.'); TF.noches = TF.noches || {}; TF.noches[f] = { min: 150000, max: 200000 }; return pintarTarifas(ctx); }
    if (a === 'quitar-noche') { delete TF.noches[b.dataset.f]; return pintarTarifas(ctx); }
    if (a === 'agregar-ref') { TF.descuento_directo.referencias.push({ desde: TF.venta.desde, hasta: TF.venta.desde, plataforma: 'Booking', precio_4: null, precio_11: null, verificada: null }); return pintarTarifas(ctx); }
    if (a === 'quitar-ref') { TF.descuento_directo.referencias.splice(Number(b.dataset.i), 1); return pintarTarifas(ctx); }
    if (a === 'simular') {
      var r = await post('/api/admin/tarifas/simular', { tarifas: limpioTF(), ingreso: $('#sim-in').value, salida: $('#sim-out').value, huespedes: Number($('#sim-h').value) });
      $('#sim-res').innerHTML = (r.aviso ? '<p class="msg">' + esc(r.aviso) + '</p>' : '') + '<table><tr><th>Noche</th><th>Regla</th><th>Neto</th><th>Precio público</th></tr>' + r.detalle.map(function (x) { return '<tr><td>' + f2(x.fecha) + '</td><td>' + esc(x.temporada) + ' · ' + esc(x.regla.replace(/_/g, ' ')) + (x.descuento ? ' · ref. ' + esc(x.descuento.plataforma) : '') + '</td><td>' + p(x.neto) + '</td><td>' + p(x.publico) + '</td></tr>'; }).join('') + '</table>' +
        '<p><b>Total para el huésped: ' + p(r.total) + '</b> · seña ' + p(r.sena) + ' · saldo al ingresar ' + p(r.saldo) + '</p><p class="m">Neto objetivo ' + p(r.neto_total) + ' · comisión estimada de Mercado Pago sobre la seña ' + p(r.comision_estimada) + ' (pueden existir retenciones adicionales)' + (r.descuento_directo ? ' · precio directo ' + r.descuento_directo.pct + ' % menos que ' + esc(r.descuento_directo.plataforma) : '') + '</p>';
      return;
    }
    if (a === 'guardar') {
      var nota = prompt('Nota del cambio (opcional, queda en el historial):'); if (nota === null) return;
      var g = await post('/api/admin/tarifas', { tarifas: limpioTF(), nota: nota }); $('#tf-msg').textContent = '✓ ' + g.mensaje; return verTarifas();
    }
  } catch (err) { alert(err.message); }
});
var f2 = function (s) { return s ? s.slice(8, 10) + '/' + s.slice(5, 7) : ''; };

var VISTAS = { resumen: verResumen, reservas: verReservas, calendario: verCalendario, tarifas: verTarifas, solicitudes: verSolicitudes, sistema: verResumen };
var actual = 'resumen';
function mostrar(t) { actual = t; document.querySelectorAll('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.t === t); }); Object.keys(VISTAS).forEach(function (k) { $('#v-' + k).hidden = k !== t; }); return VISTAS[t]().catch(function (e) { $('#v-' + t).innerHTML = '<p class="msg">' + esc(e.message) + '</p>'; }); }
$('#tabs').onclick = function (e) { var b = e.target.closest('button[data-t]'); if (b) mostrar(b.dataset.t); };
$('#dlg-x').onclick = function () { $('#dlg').close(); };
document.addEventListener('click', async function (e) {
  var bc = e.target.closest('#b-crear'), bm = e.target.closest('button[data-bm]');
  if (!bc && !bm) return;
  try {
    if (bc) {
      var body = { desde: $('#b-desde').value, hasta: $('#b-hasta').value, origen: $('#b-origen').value, nota: $('#b-nota').value };
      if (!body.desde || !body.hasta || !body.origen) { $('#b-msg').textContent = 'Completá ingreso, salida y origen.'; return; }
      bc.disabled = true; bc.textContent = 'Bloqueando…';
      var r = await enviarBloqueo('/api/admin/bloqueos', body);
      alert(r.repetido ? 'Ese bloqueo ya estaba cargado.' : '✓ Fechas bloqueadas: ' + f(r.bloqueo.desde) + ' → ' + f(r.bloqueo.hasta) + '. Ya no se pueden reservar por la web.');
      return mostrar('calendario');
    }
    var id = bm.dataset.id;
    if (bm.dataset.bm === 'editar') {
      var nd = prompt('Nueva fecha de INGRESO (AAAA-MM-DD):', bm.dataset.desde); if (!nd) return;
      var nh = prompt('Nueva fecha de SALIDA (AAAA-MM-DD):', bm.dataset.hasta); if (!nh) return;
      await enviarBloqueo('/api/admin/bloqueos/' + id, { desde: nd.trim(), hasta: nh.trim() });
      alert('✓ Bloqueo actualizado.'); return mostrar('calendario');
    }
    var pv = await post('/api/admin/bloqueos/' + id + '/liberar', {});
    var txt = '¿Liberar el bloqueo ' + (NOMBRE_ORIGEN[pv.bloqueo.origen] || '') + ' ' + f(pv.bloqueo.desde) + ' → ' + f(pv.bloqueo.hasta) + '?\n\n' +
      (pv.siguen_ocupadas_por.length ? '⚠️ Esas fechas SEGUIRÁN ocupadas por: ' + pv.siguen_ocupadas_por.join('; ') + '.' : 'No encontramos otra reserva ni retención en esas fechas: quedarán disponibles en la web.') +
      (pv.calendarios_sin_respuesta.length ? '\n⚠️ No respondieron: ' + pv.calendarios_sin_respuesta.join(', ') + ' (no se pudo comprobar en vivo).' : '');
    if (!confirm(txt)) return;
    await post('/api/admin/bloqueos/' + id + '/liberar', { confirmado: true, motivo: prompt('Motivo (opcional, p. ej. «cancelada en Booking»):') || '' });
    alert('✓ Bloqueo liberado.'); return mostrar('calendario');
  } catch (err) { alert(err.message); if (bc) { bc.disabled = false; bc.textContent = 'Bloquear fechas'; } }
});
document.addEventListener('click', async function (e) {
  var b = e.target.closest('button[data-arr]'); if (!b) return;
  try {
    if (b.dataset.arr === 'aceptar') {
      if (!confirm('¿Aceptar el arrepentimiento? La reserva queda revocada, las fechas se liberan y se devuelve el total abonado con Mercado Pago (se informa como realizada solo si Mercado Pago lo confirma).')) return;
      var r = await post('/api/admin/arrepentimientos/' + b.dataset.id + '/aceptar', { respuesta: prompt('Respuesta para el huésped (opcional; si la dejás vacía se usa un texto estándar):') || '' });
      alert('Aceptado. Devolución: ' + (r.devolucion || 'no correspondía (sin pago)') + '. Avisale también por correo al huésped.');
    } else {
      var t = prompt('Explicá al huésped por qué no procede (se le muestra al consultar su gestión):'); if (!t) return;
      await post('/api/admin/arrepentimientos/' + b.dataset.id + '/rechazar', { respuesta: t });
      alert('Registrado. Enviale también la respuesta por correo.');
    }
    mostrar(actual);
  } catch (err) { alert(err.message); }
});
document.addEventListener('change', async function (e) {
  var c = e.target.closest('input[data-bloq]'); if (!c) return;
  c.disabled = true;
  try { await post('/api/admin/reservas/' + c.dataset.id + '/bloqueo', { canal: c.dataset.bloq, hecho: c.checked }); } catch (err) { alert(err.message); }
  mostrar(actual);
});
document.addEventListener('click', async function (e) {
  var fila = e.target.closest('tr.fila'); if (fila) return verDetalle(fila.dataset.id);
  var b = e.target.closest('button[data-acc]');
  if (b) {
    var id = b.dataset.id, a = b.dataset.acc;
    try {
      if (a === 'ver') return verDetalle(id);
      if (a === 'confirmar' && !confirm('¿Confirmás esta reserva en forma definitiva? Se revalida que la seña siga acreditada y las fechas retenidas, y el huésped recibe la confirmación.')) return;
      if (a === 'conflicto') { var nota = prompt('Hay conflicto: la reserva pasa a CONFLICTO, se liberan las fechas y queda la devolución del 100 % lista en el panel. Contá brevemente qué pasó (opcional) y aceptá para continuar:'); if (nota === null) return; await post('/api/admin/reservas/' + id + '/reportar-conflicto', { nota: nota }); alert('Conflicto registrado. Tocá «Devolver con Mercado Pago» en Devoluciones pendientes y avisá al huésped.'); mostrar(actual); return; }
      if (a === 'acreditar' && !confirm('¿Verificaste en tu cuenta que la transferencia de la seña está acreditada?')) return;
      if (a === 'cancelar' && !confirm('¿Cancelar la reserva y liberar las fechas?')) return;
      if (a === 'dev-realizada' && !confirm('¿Ya devolviste el dinero al huésped por otro medio?')) return;
      if (a === 'dev-ejecutar' && !confirm('¿Devolver el 100 % de la seña con Mercado Pago? Solo se marca como realizada si Mercado Pago lo confirma.')) return;
      if (a === 'pausa-on' && !confirm('¿Pausar las reservas automáticas? No se iniciarán reservas nuevas y ninguna seña se confirmará sola hasta reanudar.')) return;
      if (a === 'pausa-on' || a === 'pausa-off') { await post('/api/admin/pausa', { pausar: a === 'pausa-on' }); mostrar(actual); return; }
      if (a === 'dev-ejecutar') { await post('/api/admin/devoluciones/' + id + '/ejecutar'); alert('Mercado Pago confirmó la devolución.'); mostrar(actual); return; }
      var r = a === 'confirmar' ? await post('/api/admin/reservas/' + id + '/confirmar') : a === 'acreditar' ? await post('/api/admin/reservas/' + id + '/acreditar-transferencia')
        : a === 'cancelar' ? await post('/api/admin/reservas/' + id + '/cancelar', { motivo: prompt('Motivo (opcional):') || '' }) : a === 'resolver' ? await post('/api/admin/reservas/' + id + '/resolver', { nota: prompt('Nota (opcional):') || '' })
        : a === 'dev-realizada' ? await post('/api/admin/devoluciones/' + id + '/realizada') : a === 'dev-descartada' ? await post('/api/admin/devoluciones/' + id + '/descartada') : null;
      if (r && r.resultado) alert(r.resultado === 'confirmada' ? 'Reserva confirmada. El huésped ya lo ve en su enlace.' : 'Resultado: ' + r.resultado);
      mostrar(actual);
    } catch (err) { alert(err.message); }
    return;
  }
  var sb = e.target.closest('button[data-sa]'); if (!sb) return;
  var card = sb.closest('[data-sid]'), msg = card.querySelector('.msg'), sid = card.dataset.sid, sa = sb.dataset.sa, body = {};
  if (sa === 'aprobar') { var hh = prompt('¿Cuántas horas retener las fechas? (1 a 72)', '48'); if (hh === null) return; body.horas = Number(hh); if (!confirm('¿Confirmás que revisaste Booking y Airbnb y las fechas están libres?')) return; }
  if (sa === 'rechazar') { var mm = prompt('Motivo (opcional, no se envía al huésped):', 'Fechas no disponibles'); if (mm === null) return; body.motivo = mm; }
  var enviar = function () { return post('/api/admin/solicitudes/' + sid + '/' + sa, body); };
  try {
    var r;
    try { r = await enviar(); } catch (err) { if (err.codigo !== 'verificacion_en_vivo' || !confirm(err.message + '\n\n¿Lo revisaste a mano y está libre?')) throw err; body.forzar = true; r = await enviar(); }
    if (sa === 'revisar') { var v = r.en_vivo || {}; msg.textContent = (r.disponible ? '✓ Libre. ' : '✗ No disponible. ') + 'En vivo: ' + ((v.consultadas || []).join(', ') || 'ninguna') + (v.ocupadas_en && v.ocupadas_en.length ? ' · OCUPADO en ' + v.ocupadas_en.join(', ') : '') + (v.fallaron && v.fallaron.length ? ' · sin respuesta: ' + v.fallaron.join(', ') : '') + '. ' + (r.advertencias || []).join(' · '); return; }
    if (sa === 'aprobar' && r.siguiente_paso) alert('Aprobada. ' + r.siguiente_paso);
    verSolicitudes();
  } catch (err) { msg.textContent = err.message; }
});
async function iniciar() { var yo = await api('/api/admin/yo'); document.getElementById('login').hidden = true; $('#info').textContent = 'Ingresaste como ' + yo.usuario; mostrar(actual); }
$('#entrar').onclick = function () { sessionStorage.setItem('clave', $('#clave').value); iniciar().catch(function () {}); };
iniciar().catch(function () {});
</script></body></html>`;

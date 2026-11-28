/* Casa Campo Las Maravillas · enlace privado de la reserva (pasos 3 y 4 del recorrido)
   Muestra el estado REAL que informa el servidor: pago de la seña, verificación y, al confirmarse, el comprobante.
   Nunca muestra «confirmada» sin que el servidor lo diga. El WhatsApp del anfitrión solo aparece si el servidor lo entrega
   (reserva confirmada con la seña acreditada). El enlace (#t=…) no viaja a ningún servidor salvo al nuestro, en un encabezado. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const money = n => '$' + Math.round(n).toLocaleString('es-AR');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fecha = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); };
  const hora = iso => new Date(iso).toLocaleString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const caja = $('#res');
  const params = new URLSearchParams(location.search);

  function leerAcceso() {
    const h = new URLSearchParams(location.hash.slice(1)).get('t');
    if (h) return h;
    const a = params.get('a'); // vuelta desde Mercado Pago
    if (a) return a;
    const n = params.get('n');
    try { const m = JSON.parse(localStorage.getItem('cc_reservas') || '{}'); if (n && m[n]) return m[n]; } catch { }
    return null;
  }
  const acceso = leerAcceso();
  if (acceso) { params.delete('a'); history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : '') + '#t=' + encodeURIComponent(acceso)); }

  let API = null, SITEKEY = null, sondeos = 0, ultima = null;
  const clavePrueba = () => { try { return String(sessionStorage.getItem('cc_clave_pruebas') || '').replace(/[^\x21-\x7E]/g, ''); } catch { return ''; } };
  const llamar = (ruta, metodo = 'GET') => fetch(API + ruta, { method: metodo, headers: { 'x-acceso': acceso, ...(metodo === 'POST' ? { 'content-type': 'application/json' } : {}) }, body: metodo === 'POST' ? '{}' : undefined })
    .then(async r => ({ status: r.status, d: await r.json().catch(() => ({})) }));
  const ayudar = numero => window.CCAyuda && window.CCAyuda.abrir({ api: API, sitekey: SITEKEY, numero, acceso, clave: clavePrueba(), nombre: ultima && ultima.nombre });
  const botonAyuda = txt => `<button type="button" class="btn btn--sm btn-ayuda" data-ayuda>${txt || '¿Necesitás ayuda?'}</button>`;

  function error(msg) {
    caja.innerHTML = `<h1 class="res__t">No encontramos tu reserva</h1><p>${esc(msg)}</p>
      <p>Si perdiste el enlace de tu reserva, pedilo con «Necesito ayuda» indicando tu número de reserva, nombre y teléfono: te lo reenviamos después de verificar tu identidad.</p>
      <p class="res__acc"><a class="btn" href="./#reservar">Ver disponibilidad</a> ${API ? botonAyuda() : ''}</p>`;
  }

  const PASOS = ['Fechas y huéspedes', 'Tus datos', 'Pago de la seña', 'Confirmación'];
  function pasos(e) {
    const actual = { bloqueo: 3, pendiente_pago: 3, pago_en_proceso: 3, pago_verificado: 4, confirmada: 5 }[e];
    if (!actual) return '';
    return `<ol class="pasos res__pasos4">${PASOS.map((t, i) => `<li class="${i + 1 < actual ? 'hecho' : i + 1 === actual ? 'actual' : ''}">${t}</li>`).join('')}</ol>`;
  }
  const huespedes = v => `${v.huespedes} ${v.huespedes === 1 ? 'huésped' : 'huéspedes'}${v.menores ? ` (${v.adultos} ${v.adultos === 1 ? 'adulto' : 'adultos'} y ${v.menores} ${v.menores === 1 ? 'menor' : 'menores'})` : ''}`;
  const horIn = v => (v.horarios && v.horarios.ingreso) || '15:00 a 18:00';
  const horOut = v => (v.horarios && v.horarios.salida) || 'hasta las 11:00';

  function reintentar(v) {
    try { sessionStorage.setItem('cc_reintento', JSON.stringify({ in: v.ingreso, out: v.salida, adultos: v.adultos, menores: v.menores })); } catch { }
    location.href = v.prueba ? './#prueba' : './#reservar';
  }

  function render(v) {
    ultima = v;
    const clase = { confirmada: 'ok', conflicto: 'mal', vencida: 'gris', cancelada: 'gris' }[v.estado] || 'pend';
    const titulo = {
      confirmada: '¡Tu reserva está confirmada!', conflicto: 'Hubo un problema con tu reserva', pago_en_proceso: 'Estamos esperando la aprobación del pago',
      pago_verificado: 'Seña acreditada', vencida: 'El plazo para pagar venció', cancelada: 'Reserva sin efecto'
    }[v.estado] || (v.medio_pago === 'transferencia' ? 'Transferí la seña para completar tu reserva' : (v.pago && v.pago.rechazado ? 'El pago no se aprobó' : 'Pagá la seña para completar tu reserva'));
    let acciones = '';
    if (v.pago) {
      if (v.pago.rechazado) acciones += '<p class="res__aviso">Mercado Pago no aprobó el pago. Podés intentarlo otra vez con otra tarjeta o medio de pago. Si no lo hacés en los próximos minutos, las fechas se liberan.</p>';
      const txt = v.pago.rechazado ? 'Volver a intentar el pago' : `Pagar la seña de ${money(v.sena)} con Mercado Pago`;
      acciones += v.pago.checkout_url
        ? `<a class="btn btn--block res__pagar" href="${esc(v.pago.checkout_url)}" rel="noopener noreferrer">${txt}</a>`
        : `<button type="button" class="btn btn--block" id="generar">${txt}</button>`;
    }
    if (v.estado === 'pago_en_proceso') acciones += `<p class="res__aviso">Mercado Pago está revisando tu pago (puede tardar unos minutos). <b>Tu reserva todavía no está confirmada.</b> Esta página se actualiza sola${v.vence_en ? `; tus fechas quedan retenidas hasta el <b>${hora(v.vence_en)}</b>. Si el pago se aprueba después de ese momento, verificamos que las fechas sigan libres antes de confirmar` : ''}.</p>`;
    else if (v.vence_en) acciones += `<p class="res__vence">Tus fechas están retenidas hasta el <b>${hora(v.vence_en)}</b>; si la seña no se acredita en ese plazo, se liberan.</p>`;
    if (v.puede_liberar) acciones += '<button type="button" class="link" id="liberar">No voy a pagar ahora: liberar las fechas</button>';
    if (v.transferencia) {
      acciones += `<div class="pay"><h4>Transferí la seña de ${money(v.transferencia.monto)}</h4>
        <div class="pay__alias"><div><small>Alias</small><b id="alias">${esc(v.transferencia.alias)}</b><small>Titular: ${esc(v.transferencia.titular)}</small></div>
        <button type="button" class="btn btn--sm" id="copiar-alias">Copiar alias</button></div>
        <p>Cuando verifiquemos la acreditación, tu reserva se confirma y lo vas a ver en esta misma página.</p>${botonAyuda('Avisar que ya transferí')}</div>`;
    }
    if (v.estado === 'pago_verificado') acciones += '<p class="res__aviso">Recibimos tu seña y estamos haciendo una verificación final de disponibilidad. <b>Tu reserva todavía no está confirmada:</b> esta página se actualiza sola. Si por algún motivo no pudiéramos confirmarla, te devolvemos el 100 % de la seña.</p>';
    if (v.estado === 'cancelada' && v.devolucion) acciones += v.devolucion.estado === 'realizada'
      ? `<p class="res__aviso">Aceptamos tu arrepentimiento. <b>Te devolvimos ${money(v.devolucion.monto)}</b> en Mercado Pago${v.devolucion.ejecutada_en ? ` el ${hora(v.devolucion.ejecutada_en)}` : ''}. Puede tardar unos días en verse en tu resumen.</p>`
      : `<p class="res__aviso">Aceptamos tu arrepentimiento. <b>La devolución de ${money(v.devolucion.monto)} está en curso</b>: te avisamos cuando Mercado Pago la confirme.</p>`;
    else if (v.estado === 'vencida' || v.estado === 'cancelada') acciones += `<p>${v.estado === 'vencida' ? 'No se acreditó la seña dentro del plazo y las fechas se liberaron.' : 'La reserva quedó sin efecto y las fechas se liberaron.'} Si las fechas siguen libres, podés reservarlas de nuevo con tus datos ya cargados.</p>
      <button type="button" class="btn" id="reintentar">Volver a intentar</button>`;
    if (v.estado === 'conflicto') acciones += (v.devolucion && v.devolucion.estado === 'realizada'
      ? `<p class="res__aviso">Recibimos tu pago, pero las fechas se ocuparon en otra plataforma antes de confirmarlas. <b>Te devolvimos el 100 % de la seña (${money(v.devolucion.monto)})</b> en Mercado Pago${v.devolucion.ejecutada_en ? ` el ${hora(v.devolucion.ejecutada_en)}` : ''}. Puede tardar unos días en verse en tu resumen.</p>`
      : `<p class="res__aviso">Recibimos tu pago, pero las fechas se ocuparon en otra plataforma antes de confirmarlas. <b>La devolución del 100 % de la seña está en curso</b> y te avisamos cuando se acredite. También te contactamos para ofrecerte alternativas.</p>`) + botonAyuda('Escribinos');

    let comprobante = '';
    if (v.pago_acreditado) {
      const pa = v.pago_acreditado;
      comprobante = `<section class="comp" aria-label="Comprobante de pago">
        <header class="comp__cab"><div><small>Comprobante de pago</small><b>Reserva N° ${esc(v.numero)}</b></div><span class="comp__sello">✓ Seña acreditada</span></header>
        <dl class="comp__datos">
          <div><dt>Importe acreditado</dt><dd>${money(pa.monto)} <small>${pa.medio === 'transferencia' ? 'por transferencia' : 'con Mercado Pago'}</small></dd></div>
          ${pa.acreditada_en ? `<div><dt>Acreditado</dt><dd>${hora(pa.acreditada_en)}</dd></div>` : ''}
          <div><dt>Titular</dt><dd>${esc(v.nombre)}</dd></div>
          <div><dt>Fechas solicitadas</dt><dd>${fecha(v.ingreso)} al ${fecha(v.salida)}<small>${v.noches} noches · ${huespedes(v)}</small></dd></div>
          ${pa.referencia ? `<div class="comp__ancho"><dt>Referencia de Mercado Pago</dt><dd>${esc(pa.referencia)}</dd></div>` : ''}
          <div class="comp__ancho"><dt>Estado</dt><dd>Seña acreditada — pendiente de confirmación final de disponibilidad</dd></div>
        </dl>
        <p class="comp__acc"><button type="button" class="btn btn--sm btn--ghost-dark" id="imprimir">Imprimir o guardar el comprobante de pago</button></p>
      </section>`;
    }
    if (v.confirmacion) {
      const c = v.confirmacion, co = c.coordenadas;
      const wa = v.contacto_anfitrion && v.contacto_anfitrion.whatsapp
        ? `<a class="btn btn--wa" href="https://wa.me/${esc(String(v.contacto_anfitrion.whatsapp).replace(/\D/g, ''))}?text=${encodeURIComponent('Hola! Tengo la reserva confirmada N° ' + v.numero + ' en Casa Campo Las Maravillas.')}" target="_blank" rel="noopener">Contactar al anfitrión por WhatsApp</a>` : '';
      comprobante = `<section class="comp" aria-label="Comprobante de reserva">
        <header class="comp__cab"><div><small>Comprobante de reserva</small><b>N° ${esc(v.numero)}</b></div><span class="comp__sello">✓ Seña acreditada</span></header>
        <dl class="comp__datos">
          <div><dt>Huésped</dt><dd>${esc(v.nombre)}</dd></div>
          <div><dt>Huéspedes</dt><dd>${huespedes(v)}</dd></div>
          <div><dt>Ingreso</dt><dd>${fecha(v.ingreso)}<small>de ${esc(horIn(v))}</small></dd></div>
          <div><dt>Salida</dt><dd>${fecha(v.salida)}<small>${esc(horOut(v))}</small></dd></div>
          <div><dt>Estadía</dt><dd>${v.noches} noches · casa completa</dd></div>
          <div><dt>Precio total</dt><dd>${money(v.total)}</dd></div>
          <div><dt>Seña acreditada (50 %)</dt><dd>${money(c.sena_acreditada || v.pagado)} <small>${v.medio_pago === 'transferencia' ? 'por transferencia' : 'con Mercado Pago'}</small></dd></div>
          <div class="comp__saldo"><dt>Saldo a pagar al ingresar</dt><dd>${money(c.saldo_al_ingresar)}</dd></div>
          <div class="comp__ancho"><dt>Dirección</dt><dd>${esc(c.direccion || '')}${c.zona ? `<small>${esc(c.zona)}</small>` : ''}</dd></div>
          ${c.confirmada_en ? `<div class="comp__ancho"><dt>Confirmada</dt><dd>${hora(c.confirmada_en)}</dd></div>` : ''}
        </dl>
        <p class="comp__acc">
          ${c.mapa ? `<a class="btn btn--sm" href="${esc(c.mapa)}" target="_blank" rel="noopener">Ver en Google Maps</a>` : ''}
          ${co ? `<a class="btn btn--sm btn--ghost-dark" href="https://www.google.com/maps/dir/?api=1&amp;destination=${encodeURIComponent(co.lat + ',' + co.lng)}" target="_blank" rel="noopener">Cómo llegar</a>` : ''}
          <button type="button" class="btn btn--sm btn--ghost-dark" id="imprimir">Descargar PDF o imprimir</button>
        </p>
        ${wa ? `<p class="comp__wa">${wa}</p>` : ''}
        <p class="comp__pol"><small>Saldo al ingresar. Cancelación voluntaria o no presentación: la seña no se reintegra, salvo los casos legales. Derecho de arrepentimiento: 10 días corridos desde la contratación y al menos 24 h antes del ingreso, con el <a href="arrepentimiento.html">Botón de arrepentimiento</a>.</small></p>
      </section>`;
    }

    caja.innerHTML = `
      ${v.prueba ? '<p class="res__prueba">🧪 Reserva de PRUEBA: no es una reserva real.</p>' : ''}
      ${pasos(v.estado)}
      ${v.confirmacion ? '' : `<p class="res__num">Reserva N° ${esc(v.numero)}</p>`}
      <h1 class="res__t">${titulo}</h1>
      ${v.confirmacion ? '<p class="res__sub">Te esperamos. Guardá este comprobante: tiene todo lo que necesitás para tu llegada.</p>' : `<p class="res__estado res__estado--${clase}">${esc(v.estado_texto)}</p>`}
      ${comprobante}
      ${v.confirmacion ? '' : `<div class="res__resumen">
        <div><small>Ingreso</small><b>${fecha(v.ingreso)}</b><em>de ${esc(horIn(v))}</em></div>
        <div><small>Salida</small><b>${fecha(v.salida)}</b><em>${esc(horOut(v))}</em></div>
        <div><small>Huéspedes</small><b>${huespedes(v)}</b><em>${v.noches} noches</em></div>
        <div><small>Total</small><b>${money(v.total)}</b></div>
        <div><small>Seña (50 %)</small><b>${money(v.sena)}</b></div>
        <div><small>Saldo al ingresar</small><b>${money(v.saldo)}</b></div>
      </div>`}
      <div class="res__acciones">${acciones}</div>
      ${['vencida', 'cancelada'].includes(v.estado) ? '' : `<div class="res__guardar"><p><b>Guardá este enlace:</b> es tu acceso privado para ver el estado de la reserva y el comprobante.</p>
        <button type="button" class="link" id="copiar-enlace">Copiar enlace</button> · <a class="link" id="compartir-wa" href="https://wa.me/?text=${encodeURIComponent('Mi reserva en Casa Campo Las Maravillas (N° ' + v.numero + '): ' + location.href)}" target="_blank" rel="noopener">Compartir por WhatsApp</a>
        <small>Es un enlace privado: compartilo solo con personas de tu confianza.</small></div>`}
      ${v.contacto_anfitrion ? '' : `<p class="res__ayuda">¿Algo no salió bien? ${botonAyuda()}</p>`}`;

    const g = $('#generar');
    if (g) g.onclick = async () => { g.disabled = true; g.textContent = 'Preparando el pago…'; const r = await llamar('/api/mi-reserva/pagar', 'POST'); if (r.status === 200 && r.d.pago && r.d.pago.checkout_url) location.href = r.d.pago.checkout_url; else { render(r.status === 200 ? r.d : v); caja.insertAdjacentHTML('afterbegin', `<p class="res__aviso">${esc(r.d.mensaje || 'No pudimos preparar el pago. Probá de nuevo en un momento.')}</p>`); } };
    const copiar = async (texto, b, ok) => { try { await navigator.clipboard.writeText(texto); } catch { } b.textContent = ok; setTimeout(() => render(v), 2000); };
    const ca = $('#copiar-alias'); if (ca) ca.onclick = () => copiar(v.transferencia.alias, ca, '¡Copiado!');
    const ce = $('#copiar-enlace'); if (ce) ce.onclick = () => copiar(location.href, ce, '¡Enlace copiado!');
    const im = $('#imprimir'); if (im) im.onclick = () => window.print();
    const rt = $('#reintentar'); if (rt) rt.onclick = () => reintentar(v);
    const lb = $('#liberar');
    if (lb) lb.onclick = async () => {
      if (!confirm('¿Liberar las fechas? La reserva queda sin efecto y otra persona podrá reservarlas.')) return;
      lb.disabled = true; lb.textContent = 'Liberando…';
      const r = await llamar('/api/mi-reserva/cancelar', 'POST');
      if (r.status === 200) render(r.d); else { lb.disabled = false; lb.textContent = 'No voy a pagar ahora: liberar las fechas'; alert(r.d.mensaje || 'No se pudo liberar. Probá de nuevo.'); }
    };
    if (v.estado === 'confirmada') { try { localStorage.removeItem('cc_borrador'); } catch { } }

    // Se actualiza sola mientras hay algo en curso (vuelta desde Mercado Pago, pago en revisión o verificación final).
    const enCurso = v.estado === 'pago_en_proceso' || (params.get('pago') && ['bloqueo', 'pendiente_pago'].includes(v.estado));
    if (enCurso && sondeos < 60) { sondeos++; setTimeout(cargar, sondeos < 15 ? 4000 : 15000); }
    // Seña acreditada esperando la confirmación final de los dueños: se revisa cada minuto (sin límite mientras la página esté abierta).
    else if (v.estado === 'pago_verificado') { sondeos++; setTimeout(cargar, sondeos < 20 ? 5000 : 60000); }
  }
  document.addEventListener('click', e => { if (e.target.closest('[data-ayuda]')) { e.preventDefault(); ayudar(ultima && ultima.numero); } });

  async function cargar() {
    try {
      const r = await llamar('/api/mi-reserva');
      if (r.status !== 200) return error(r.d.mensaje || 'El enlace no es válido o la reserva no existe.');
      try { const m = JSON.parse(localStorage.getItem('cc_reservas') || '{}'); m[r.d.numero] = acceso; localStorage.setItem('cc_reservas', JSON.stringify(m)); } catch { }
      render(r.d);
    } catch { caja.innerHTML = '<p>No pudimos conectarnos. Revisá tu conexión y recargá la página.</p>'; }
  }

  fetch('data/casa.json', { cache: 'no-cache' }).then(r => r.json()).then(casa => {
    API = String(casa.api_reservas || '').replace(/\/$/, '');
    SITEKEY = casa.turnstile_site_key || null;
    if (!acceso) return error('Abrí el enlace privado que recibiste al reservar.');
    cargar();
  }).catch(() => error('No pudimos cargar la información. Recargá la página.'));
})();

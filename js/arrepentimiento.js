/* Botón de arrepentimiento: formulario sin cuenta, constancia inmediata con número de gestión y consulta de estado. */
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = n => '$' + Number(n || 0).toLocaleString('es-AR');
  let API = '', SITEKEY = '', token = '', widget = null;
  const clave = () => { try { return (sessionStorage.getItem('cc_clave_pruebas') || '').replace(/[^\x21-\x7e]/g, ''); } catch { return ''; } };
  const llamar = (ruta, body) => fetch(API + ruta, { method: 'POST', headers: { 'content-type': 'application/json', ...(clave() ? { 'x-clave-pruebas': clave() } : {}) }, body: JSON.stringify(body) })
    .then(async r => ({ status: r.status, d: await r.json().catch(() => ({})) }));
  const err = t => { $('#a-msg-err').textContent = t || ''; };

  fetch('data/casa.json', { cache: 'no-cache' }).then(r => r.json()).then(c => {
    API = String(c.api_reservas || '').replace(/\/$/, ''); SITEKEY = c.turnstile_site_key || '';
    if (!SITEKEY) return;
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
    s.onload = () => { widget = window.turnstile.render('#a-ts', { sitekey: SITEKEY, language: 'es', callback: t => { token = t; }, 'expired-callback': () => { token = ''; } }); };
    document.head.appendChild(s);
  }).catch(() => err('No pudimos cargar el formulario. Escribinos por WhatsApp o por correo y lo registramos igual.'));

  $('#f-arr').addEventListener('submit', async e => {
    e.preventDefault(); err('');
    const f = e.target, b = $('#a-enviar');
    if (f.nombre.value.trim().length < 2) return err('Completá tu nombre y apellido.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.value.trim())) return err('Completá un correo válido.');
    if (SITEKEY && !token) return err('Completá la verificación de seguridad.');
    b.disabled = true; b.textContent = 'Enviando…';
    try {
      const r = await llamar('/api/arrepentimiento', { nombre: f.nombre.value, email: f.email.value, numero: f.numero.value, telefono: f.telefono.value, mensaje: f.mensaje.value, turnstile: token });
      if (r.status !== 201) throw new Error(r.d.mensaje || 'No pudimos registrar la solicitud. Probá de nuevo.');
      f.hidden = true;
      const ok = $('#a-ok'); ok.hidden = false;
      ok.innerHTML = `<h3>Solicitud recibida</h3><p><b>Número de gestión: ${esc(r.d.gestion)}</b></p><p>Fecha y hora: ${esc(r.d.recibida_texto)} (Argentina)</p><p>${esc(r.d.constancia)}</p>
        <p><button type="button" class="btn btn--sm btn--ghost-dark" onclick="window.print()">Descargar constancia (PDF) o imprimir</button></p>`;
      $('#c-gestion').value = r.d.gestion; $('#c-email').value = f.email.value;
    } catch (x) {
      err(x.message === 'Failed to fetch' ? 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo.' : x.message);
      b.disabled = false; b.textContent = 'Enviar solicitud de arrepentimiento';
      if (window.turnstile && widget != null) { window.turnstile.reset(widget); token = ''; }
    }
  });

  $('#f-cons').addEventListener('submit', async e => {
    e.preventDefault();
    const out = $('#c-res'); out.textContent = 'Consultando…';
    const r = await llamar('/api/arrepentimiento/consulta', { gestion: $('#c-gestion').value, email: $('#c-email').value }).catch(() => ({ status: 0, d: {} }));
    if (r.status !== 200) { out.innerHTML = `<p class="msg">${esc(r.d.mensaje || 'No pudimos consultar. Probá de nuevo.')}</p>`; return; }
    const d = r.d, dv = d.devolucion;
    out.innerHTML = `<div class="ok"><p><b>${esc(d.gestion)}</b> · recibida el ${esc(d.recibida_texto)}</p><p>Estado: <b>${esc(d.estado_texto)}</b></p>
      ${d.respuesta ? `<p>Respuesta: ${esc(d.respuesta)}</p>` : '<p>La estamos evaluando: te respondemos por correo.</p>'}
      ${dv ? `<p>Devolución de ${money(dv.monto)}: <b>${dv.estado === 'realizada' ? 'realizada (confirmada por Mercado Pago)' : 'en curso'}</b></p>` : ''}
      <p><button type="button" class="btn btn--sm btn--ghost-dark" onclick="window.print()">Descargar constancia (PDF) o imprimir</button></p></div>`;
  });
})();

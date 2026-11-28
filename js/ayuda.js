/* Casa Campo Las Maravillas · «Necesito ayuda»
   Canal de soporte ANTES del pago, sin exponer el WhatsApp del anfitrión: el mensaje llega a los dueños (Telegram)
   con los datos de contacto que deja el visitante. Protegido con Turnstile.
   Uso: CCAyuda.abrir({ api, sitekey, numero, clave }) */
(function () {
  'use strict';
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let widget = null, token = null;
  function cargarTurnstile() {
    if (window.turnstile) return Promise.resolve();
    return new Promise((ok, mal) => {
      const previo = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]');
      if (previo) { const t = setInterval(() => { if (window.turnstile) { clearInterval(t); ok(); } }, 200); setTimeout(() => { clearInterval(t); mal(); }, 15000); return; }
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
      s.onload = () => ok(); s.onerror = () => mal(); document.head.appendChild(s);
    });
  }
  function cerrar() { const d = document.getElementById('cc-ayuda'); if (d) d.remove(); document.body.style.overflow = ''; widget = null; token = null; }
  async function abrir(op) {
    cerrar();
    const d = document.createElement('div'); d.id = 'cc-ayuda'; d.className = 'ayuda'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'cc-ayuda-t');
    d.innerHTML = `<form class="ayuda__caja" novalidate>
      <button type="button" class="ayuda__x" aria-label="Cerrar">×</button>
      <h3 id="cc-ayuda-t">¿Necesitás ayuda?</h3>
      <p class="ayuda__txt">Contanos qué pasó y te respondemos a la brevedad por el medio que nos dejes.</p>
      <label>Nombre<input name="nombre" required autocomplete="name" value="${esc(op.nombre || '')}"></label>
      <label>Correo o teléfono<input name="contacto" required autocomplete="email" value="${esc(op.contacto || '')}"></label>
      ${op.numero ? `<p class="ayuda__num">Reserva N° <b>${esc(op.numero)}</b></p>` : ''}
      <label>Mensaje<textarea name="mensaje" rows="4" required placeholder="Ej.: el pago no se completó, quiero cambiar la cantidad de huéspedes…"></textarea></label>
      <div class="ayuda__ts"></div>
      <p class="ayuda__err" role="alert"></p>
      <button type="submit" class="btn btn--block" disabled>Enviar consulta</button>
    </form>`;
    document.body.appendChild(d); document.body.style.overflow = 'hidden';
    const f = d.querySelector('form'), err = d.querySelector('.ayuda__err'), boton = f.querySelector('button[type=submit]');
    d.addEventListener('click', e => { if (e.target === d || e.target.closest('.ayuda__x')) cerrar(); });
    document.addEventListener('keydown', function esc2(e) { if (e.key === 'Escape') { cerrar(); document.removeEventListener('keydown', esc2); } });
    f.nombre.focus();
    try {
      await cargarTurnstile();
      widget = window.turnstile.render(d.querySelector('.ayuda__ts'), {
        sitekey: op.sitekey, language: 'es', retry: 'auto', 'refresh-expired': 'auto',
        callback: t => { token = t; boton.disabled = false; err.textContent = ''; },
        'expired-callback': () => { token = null; boton.disabled = true; },
        'error-callback': () => { token = null; boton.disabled = true; err.textContent = 'No se pudo completar la verificación. Cerrá y volvé a abrir esta ventana.'; return true; }
      });
    } catch { err.textContent = 'No se pudo cargar la verificación de seguridad. Revisá tu conexión.'; }
    f.addEventListener('submit', async e => {
      e.preventDefault();
      if (!token) { err.textContent = 'Completá la verificación de seguridad.'; return; }
      boton.disabled = true; boton.textContent = 'Enviando…'; err.textContent = '';
      let r, dd = {};
      try {
        r = await fetch(op.api.replace(/\/$/, '') + '/api/ayuda', { method: 'POST', headers: { 'content-type': 'application/json', ...(op.clave ? { 'x-clave-pruebas': op.clave } : {}), ...(op.acceso ? { 'x-acceso': op.acceso } : {}) },
          body: JSON.stringify({ nombre: f.nombre.value, contacto: f.contacto.value, mensaje: f.mensaje.value, numero: op.numero || '', turnstile: token }) });
        dd = await r.json().catch(() => ({}));
      } catch { r = null; }
      if (r && r.ok) { f.innerHTML = `<button type="button" class="ayuda__x" aria-label="Cerrar">×</button><h3>¡Listo!</h3><p class="ayuda__txt">${esc(dd.mensaje || 'Recibimos tu consulta.')}</p><button type="button" class="btn btn--block ayuda__ok">Cerrar</button>`; f.querySelector('.ayuda__ok').onclick = cerrar; return; }
      token = null; if (window.turnstile && widget) window.turnstile.reset(widget);
      boton.textContent = 'Enviar consulta';
      err.textContent = (dd && dd.mensaje) || 'No pudimos enviar tu consulta. Revisá tu conexión y probá de nuevo.';
    });
  }
  window.CCAyuda = { abrir, cerrar };
})();

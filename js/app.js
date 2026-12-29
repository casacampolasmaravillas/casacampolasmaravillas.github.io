/* Casa Campo Las Maravillas · web de reservas directas
   Los datos editables (precios, capacidad, fechas ocupadas) están en data/casa.json */
(function () {
  'use strict';
  // Versión exacta de este archivo (la completa el armado del sitio al publicar).
  const VERSION_WEB = '__VERSION_WEB__';
  // Diagnóstico TEMPORAL, solo en modo prueba: registra errores de JavaScript y solicitudes fallidas (sin datos sensibles).
  const DIAG = { errores: [], fallidas: [] };
  const ENPRUEBA = (() => { try { return location.hash.startsWith('#prueba') || !!sessionStorage.getItem('cc_clave_pruebas'); } catch { return false; } })();
  if (ENPRUEBA) {
    const corta = u => { try { const x = new URL(String(u && u.url || u), location.href); return x.host === location.host ? x.pathname : x.host + x.pathname; } catch { return String(u).slice(0, 60); } };
    window.addEventListener('error', e => DIAG.errores.push(e.message === 'Script error.' && !e.filename
      ? 'aviso dentro de un script externo (Turnstile o Google Maps; el navegador oculta el detalle; no afecta la reserva)'
      : String(e.message || e.type).slice(0, 160) + (e.filename ? ` (${corta(e.filename)}:${e.lineno})` : '')));
    window.addEventListener('unhandledrejection', e => DIAG.errores.push('promesa: ' + String(e.reason && e.reason.message || e.reason).slice(0, 160)));
    const original = window.fetch.bind(window);
    window.fetch = async (...a) => {
      try { const r = await original(...a); if (!r.ok) DIAG.fallidas.push(`${r.status} ${corta(a[0])}`); return r; }
      catch (err) { DIAG.fallidas.push(`sin conexión: ${corta(a[0])}`); throw err; }
    };
  }
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const money = n => '$' + Math.round(n).toLocaleString('es-AR');

  /* ---------- FOTOS ---------- */
  const CATS = [
    ['todas', 'Todas'], ['exterior', 'Exterior'], ['pileta', 'Pileta'], ['parque', 'Parque y asador'],
    ['interior', 'Living y cocina'], ['dormitorios', 'Dormitorios'], ['bano', 'Baño'], ['vistas', 'Vistas']
  ];
  // [número de foto, categoría, descripción] en el orden en que se muestran
  const FOTOS = [
    [7, 'pileta', 'Pileta exclusiva de la casa, rodeada de parque'], [21, 'exterior', 'Frente de la casa de campo'],
    [43, 'vistas', 'Vista a las Sierras de los Comechingones desde la terraza'],
    [3, 'parque', 'Mesas largas en el parque'], [12, 'interior', 'Living comedor con sofá cama esquinero'],
    [6, 'pileta', 'Pileta y parque'], [31, 'dormitorios', 'Dormitorio con cama matrimonial e individual'],
    [20, 'vistas', 'Vista a las sierras'], [14, 'interior', 'Cocina equipada'], [5, 'parque', 'Asador y mesas'],
    [27, 'parque', 'Mesa de exterior con vista a las sierras'], [15, 'interior', 'Living'], [23, 'exterior', 'Frente y cochera'],
    [32, 'dormitorios', 'Dormitorio'], [4, 'pileta', 'Parque junto a la pileta'], [29, 'interior', 'Comedor, cocina y living'],
    [18, 'bano', 'Baño'], [30, 'vistas', 'Vista desde el living'],
    [1, 'exterior', 'Frente de la casa'], [28, 'pileta', 'Sombrilla junto a la pileta'], [13, 'interior', 'Comedor'],
    [26, 'parque', 'Mesa bajo los árboles'], [19, 'vistas', 'Vista al parque y la pileta'], [16, 'interior', 'Living'],
    [8, 'parque', 'Hamaca paraguaya'], [10, 'exterior', 'Balcón de ingreso'], [11, 'interior', 'Comedor y cocina'],
    [9, 'parque', 'Asador para el grupo'], [17, 'interior', 'Living'], [38, 'exterior', 'Ingreso y escalera a la terraza'],
    [2, 'parque', 'Parque con árboles'], [22, 'parque', 'Parque con árboles y sombra'], [24, 'exterior', 'Tranquera de ingreso'],
    [25, 'exterior', 'Ingreso a la propiedad'], [33, 'dormitorios', 'Placard'], [34, 'dormitorios', 'Vestidor'],
    [35, 'dormitorios', 'Vestidor'], [36, 'bano', 'Ducha'], [37, 'bano', 'Baño'],
    [40, 'exterior', 'La casa rodeada de monte nativo'], [42, 'vistas', 'Las sierras desde la casa en un día nublado'],
    [46, 'vistas', 'Arcoíris sobre el campo'], [39, 'exterior', 'Frente de la casa con flores'],
    [44, 'vistas', 'Sierras y monte nativo'], [41, 'exterior', 'La casa entre los árboles'],
    [47, 'vistas', 'Arcoíris sobre el camino de ingreso'], [45, 'vistas', 'Panorámica de las sierras']
  ];
  const src = (n, sm) => `img/fotos/foto-${String(n).padStart(2, '0')}${sm ? '-sm' : ''}.jpg`;
  let cat = 'todas', expanded = false, lbList = [], lbIdx = 0;

  function renderFilters() {
    $('#filtros').innerHTML = CATS.map(([k, l]) =>
      `<button type="button" role="tab" data-cat="${k}" aria-selected="${k === cat}">${l}</button>`).join('');
  }
  function renderGrid() {
    const list = FOTOS.filter(f => cat === 'todas' || f[1] === cat);
    const limit = cat === 'todas' && !expanded ? 11 : list.length;
    lbList = list;
    $('#grid').innerHTML = list.slice(0, limit).map((f, i) =>
      `<button type="button" data-i="${i}" class="${i === 0 ? 'big' : ''}" aria-label="Ampliar: ${f[2]}">
         <img src="${src(f[0], i !== 0)}" alt="${f[2]}" loading="lazy"></button>`).join('') +
      (limit < list.length ? `<button type="button" class="btn btn--ghost-dark grid__more" id="ver-mas">Ver las ${list.length} fotos</button>` : '');
  }
  $('#filtros').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    cat = b.dataset.cat; expanded = false; renderFilters(); renderGrid();
  });
  $('#grid').addEventListener('click', e => {
    if (e.target.closest('#ver-mas')) { expanded = true; renderGrid(); return; }
    const b = e.target.closest('button[data-i]'); if (b) openLb(+b.dataset.i);
  });
  function openLb(i) {
    lbIdx = (i + lbList.length) % lbList.length;
    const f = lbList[lbIdx];
    $('#lb-img').src = src(f[0]); $('#lb-img').alt = f[2];
    $('#lb-cap').textContent = `${f[2]} · ${lbIdx + 1} de ${lbList.length}`;
    if ($('#lb').hidden) { lastFocus = document.activeElement; $('#lb').hidden = false; document.body.style.overflow = 'hidden'; $('#lb-x').focus(); }
    [1, -1].forEach(k => { const g = lbList[(lbIdx + k + lbList.length) % lbList.length]; new Image().src = src(g[0]); });
  }
  let lastFocus = null;
  function closeLb() { $('#lb').hidden = true; document.body.style.overflow = ''; if (lastFocus) lastFocus.focus(); }
  $('#lb-x').onclick = closeLb;
  $('#lb-prev').onclick = () => openLb(lbIdx - 1);
  $('#lb-next').onclick = () => openLb(lbIdx + 1);
  $('#lb').addEventListener('click', e => { if (e.target.id === 'lb') closeLb(); });
  document.addEventListener('keydown', e => {
    if ($('#lb').hidden) return;
    if (e.key === 'Escape') closeLb();
    if (e.key === 'ArrowLeft') openLb(lbIdx - 1);
    if (e.key === 'ArrowRight') openLb(lbIdx + 1);
  });
  let tx = null;
  $('#lb').addEventListener('touchstart', e => { tx = e.touches[0].clientX; }, { passive: true });
  $('#lb').addEventListener('touchend', e => {
    if (tx === null) return; const dx = e.changedTouches[0].clientX - tx; tx = null;
    if (Math.abs(dx) > 50) openLb(lbIdx + (dx < 0 ? 1 : -1));
  });
  renderFilters(); renderGrid();

  /* ---------- NAV / BARRA MÓVIL ---------- */
  const nav = $('#nav'), mbar = $('#mbar');
  function onScroll() {
    const y = window.scrollY, h = window.innerHeight;
    nav.classList.toggle('is-solid', y > 60);
    const r = $('#reservar').getBoundingClientRect();
    const inBook = r.top < h && r.bottom > 0;
    mbar.classList.toggle('show', y > h * .7 && !inBook);
    $('.fab').classList.toggle('hide', inBook);
  }
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  /* ---------- RESERVAS ---------- */
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const nightsBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  const fmtDate = s => parse(s).toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

  const today = iso(new Date());
  let maxDate = (() => { const d = new Date(); d.setMonth(d.getMonth() + 18); return iso(d); })();
  let minVenta = '', TAR = null;
  const dinamico = () => !!(TAR || (CASA && CASA.tarifas_dinamicas)); // precios por fecha: los calcula el servidor // tarifas dinámicas del servidor (ventana de venta y precio «desde»)
  const st = { in: null, out: null, adultos: 2, menores: 0, view: new Date(new Date().getFullYear(), new Date().getMonth(), 1) };
  let CASA = null, busy = new Set(), MAX = 11, MIN_N = 2, SENA = 50;

  function pricePerNight(g) {
    if (dinamico()) return null; // con tarifas dinámicas el precio depende de cada noche: lo calcula el servidor
    const t = CASA.tarifas.por_huespedes;
    for (const k of Object.keys(t)) {
      const [a, b] = k.split('-').map(Number);
      if (g >= a && g <= (b || a)) return t[k];
    }
    return null; // sin tarifa: se consulta
  }
  const guests = () => st.adultos + st.menores;
  const firstBusyAfter = s => { let d = addDays(s, 1); while (d <= maxDate) { if (busy.has(d)) return d; d = addDays(d, 1); } return null; };
  const rangeFree = (a, b) => { for (let d = a; d < b; d = addDays(d, 1)) if (busy.has(d)) return false; return true; };

  function setMsg(t) { let m = $('#cal-msg'); if (!m) { m = document.createElement('p'); m.id = 'cal-msg'; m.className = 'cal__msg'; m.setAttribute('role', 'status'); $('#cal').appendChild(m); } m.textContent = t || ''; }

  function renderCal() {
    const wrap = $('#cal-months'); wrap.innerHTML = '';
    const limitOut = st.in && !st.out ? firstBusyAfter(st.in) : null;
    for (let k = 0; k < 2; k++) {
      const first = new Date(st.view.getFullYear(), st.view.getMonth() + k, 1);
      const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      const lead = (first.getDay() + 6) % 7; // lunes primero
      let html = `<div class="month"><p class="month__t">${(m => m[0].toUpperCase() + m.slice(1))(first.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' }))}</p>
        <div class="dow">${['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'].map(d => `<span>${d}</span>`).join('')}</div><div class="days">`;
      html += '<span></span>'.repeat(lead);
      for (let d = 1; d <= days; d++) {
        const s = iso(new Date(first.getFullYear(), first.getMonth(), d));
        const isBusy = busy.has(s), prevBusy = busy.has(addDays(s, -1));
        const cambioEntra = isBusy && !prevBusy;   // empieza otra reserva: mañana libre, noche ocupada
        const cambioSale = !isBusy && prevBusy;    // termina otra reserva: mañana ocupada, noche libre
        const cls = ['day']; let dis = s < today || s > maxDate || (minVenta && s < minVenta);
        if (isBusy && !cambioEntra) cls.push('busy');
        if (cambioEntra) cls.push('half-in');
        if (cambioSale) cls.push('half-out');
        if (s === today) cls.push('today');
        if (st.in && !st.out) {
          // eligiendo salida: se puede salir el día que empieza otra reserva
          if (s > st.in && limitOut && s > limitOut) dis = true;
          if (isBusy && s === limitOut) { cls.push('co'); } else if (isBusy) dis = true;
        } else if (isBusy && !cambioEntra) dis = true;
        if (s === st.in) cls.push('start');
        if (s === st.out) cls.push('end');
        if (st.in && st.out && s > st.in && s < st.out) cls.push('in');
        html += `<button type="button" class="${cls.join(' ')}" data-d="${s}" ${dis ? 'disabled' : ''} aria-label="${fmtDate(s)}${cambioEntra ? ', ocupado desde la noche: se puede elegir como día de salida' : isBusy ? ', ocupado' : cambioSale ? ', libre desde la tarde: se puede elegir como día de ingreso' : ''}"><span class="day__n">${d}</span></button>`;
      }
      wrap.insertAdjacentHTML('beforeend', html + '</div></div>');
    }
    const now = new Date(); $('#cal-prev').disabled = st.view <= new Date(now.getFullYear(), now.getMonth(), 1);
    $('#cal-hint').textContent = !st.in ? 'Elegí la fecha de ingreso' : !st.out ? 'Ahora elegí la fecha de salida' : `${nightsBetween(st.in, st.out)} noches seleccionadas`;
  }

  function pick(s) {
    setMsg('');
    if (!st.in || st.out || s <= st.in) {
      if (busy.has(s)) { if (!busy.has(addDays(s, -1))) setMsg(`El ${fmtDate(s)} está ocupado desde la noche: podés elegirlo como día de salida. Primero elegí el día de ingreso.`); return; }
      st.in = s; st.out = null;
    } else {
      const n = nightsBetween(st.in, s);
      if (!rangeFree(st.in, s)) { setMsg('Hay noches ocupadas en ese rango. Elegí otras fechas.'); return; }
      if (n < MIN_N) { setMsg(`La estadía mínima es de ${MIN_N} noches.`); return; }
      st.out = s;
    }
    renderCal(); renderQuote();
  }

  function renderQuote() {
    const q = $('#quote'), btn = $('#btn-seguir');
    $('#btn-limpiar').hidden = !st.in;
    btn.textContent = textoCta();
    if (!st.in || !st.out) {
      const t = CASA ? CASA.tarifas.por_huespedes : {};
      const inK = k => { const [a, b] = k.split('-').map(Number); return guests() >= a && guests() <= (b || a); };
      const tabla = Object.keys(t).sort((a, b) => parseInt(a) - parseInt(b)).map(k => `<li${inK(k) ? ' class="on"' : ''}><span>${k.includes('-') ? 'Hasta ' + k.split('-')[1] : k} huéspedes</span><b>${money(t[k])}</b></li>`).join('');
      const p = CASA ? pricePerNight(guests()) : null;
      const desdeTxt = TAR && TAR.desde && TAR.desde[guests()] ? `<p class="quote__grupo">Para ${guests()} ${guests() === 1 ? 'huésped' : 'huéspedes'}: desde <b>${money(TAR.desde[guests()])}</b> por noche · casa completa. El precio varía según la fecha; elegí tus fechas para ver el total final.</p>` : '';
      const vacio = `<p class="quote__empty">${st.in ? `Ingreso: <b>${fmtDate(st.in)}</b>. Elegí la fecha de salida.` : 'Elegí la fecha de ingreso y de salida para ver el precio de tu estadía.'}</p>`;
      // Modo actual (WhatsApp): exactamente como hoy. Modos nuevos: la tarifa del grupo elegido destacada y las demás en un desplegable.
      q.innerHTML = dinamico() ? vacio + desdeTxt : modoWeb() === 'whatsapp'
        ? vacio + (tabla ? `<p class="rates__t">Precio por noche · casa completa</p><ul class="rates">${tabla}</ul>` : '')
        : vacio + (p != null ? `<p class="quote__grupo">Para ${guests()} ${guests() === 1 ? 'huésped' : 'huéspedes'}: <b>${money(p)}</b> por noche · casa completa</p>` : '')
          + (tabla ? `<details class="rates__det"><summary>Ver tarifas según cantidad de huéspedes</summary><ul class="rates">${tabla}</ul></details>` : '');
      btn.disabled = true; return;
    }
    const n = nightsBetween(st.in, st.out), g = guests(), p = pricePerNight(g);
    const dates = `<div class="quote__dates"><div><small>Ingreso</small><b>${fmtDate(st.in)}</b></div><div><small>Salida</small><b>${fmtDate(st.out)}</b></div></div>`;
    if (p == null && dinamico()) {
      q.innerHTML = dates + `<div id="quote-filas"><p class="quote__empty">Calculando el precio final…</p></div><p class="quote__srv" id="quote-srv" role="status"></p>`;
    } else if (p == null) {
      q.innerHTML = dates + '<p class="quote__empty">Consultá el precio para esta cantidad de huéspedes.</p>';
    } else {
      const total = p * n, sena = total * SENA / 100;
      q.innerHTML = dates + `<div id="quote-filas">${filas(p, n, total, sena, total - sena)}</div>
         ${VERIFICADO || modoWeb() === 'instantanea' ? '' : `<p class="quote__warn">Disponibilidad a confirmar ${modoWeb() === 'solicitud' ? '' : 'por WhatsApp '}antes de pagar la seña.</p>`}
         <p class="quote__srv" id="quote-srv" role="status"></p>`;
    }
    btn.disabled = false;
    verificarServidor();
  }
  function filas(p, n, total, sena, saldo, desc) {
    const g = guests();
    return `<div class="qrow"><span>${dinamico() ? `${n} noches (tarifa según la fecha)` : `${money(p)} × ${n} noches`}</span><span>${money(total)}</span></div>
      ${desc ? `<div class="qrow"><span>Precio directo: ${desc.pct} % menos que en ${desc.plataforma}</span><span></span></div>` : ''}
      <div class="qrow"><span>${g} ${g === 1 ? 'huésped' : 'huéspedes'}</span><span>casa completa</span></div>
      <div class="qrow qrow--total"><span>Total</span><span>${money(total)}</span></div>
      <div class="qrow qrow--sena"><span>Seña ${SENA} % para reservar</span><span>${money(sena)}</span></div>
      <div class="qrow qrow--saldo"><span>Saldo al ingresar</span><span>${money(saldo)}</span></div>`;
  }

  /* ---------- VERIFICACIÓN CON EL SERVIDOR DE RESERVAS (solo cotización) ----------
     El servidor recalcula el precio y revisa disponibilidad (incluye reservas directas y bloqueos).
     No crea reservas ni bloqueos. Si no responde, la web sigue funcionando con WhatsApp. */
  let SRV = null, srvSeq = 0, srvTimer = null;
  const claveSrv = () => `${st.in}|${st.out}|${st.adultos}|${st.menores}`;
  function verificarServidor() {
    const el = $('#quote-srv'); if (!el) return;
    const api = CASA && CASA.cotizacion_en_linea && CASA.api_reservas;
    if (!api) { el.remove(); return; }
    const key = claveSrv();
    if (SRV && SRV.key === key) return mostrarSrv(SRV);
    el.className = 'quote__srv'; el.textContent = 'Verificando precio y disponibilidad…';
    const seq = ++srvSeq;
    clearTimeout(srvTimer);
    srvTimer = setTimeout(async () => {
      const res = { key, data: null, error: null };
      try {
        const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 7000);
        const r = await fetch(api.replace(/\/$/, '') + '/api/cotizar', {
          method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal,
          body: JSON.stringify({ ingreso: st.in, salida: st.out, adultos: st.adultos, menores: st.menores })
        });
        clearTimeout(to);
        res.data = await r.json().catch(() => null);
        if (!r.ok) res.error = r.status === 429 ? 'limite' : (res.data && res.data.mensaje) || 'error';
      } catch { res.error = 'red'; }
      if (seq !== srvSeq || key !== claveSrv()) return; // llegó una respuesta vieja
      SRV = res; mostrarSrv(res);
    }, 350);
  }
  function mostrarSrv({ data, error }) {
    const el = $('#quote-srv'), btn = $('#btn-seguir'); if (!el) return;
    if ((error || !data) && modoWeb() === 'instantanea') {
      // Reserva automática: sin menciones a WhatsApp ni mensajes técnicos. El servidor vuelve a verificar al reservar.
      el.className = 'quote__srv quote__srv--neutral';
      el.textContent = error === 'limite' ? 'Hiciste muchas consultas seguidas: esperá un minuto y volvé a intentarlo.'
        : 'No pudimos verificar la disponibilidad en este momento. Podés continuar: la verificamos de nuevo antes de cobrar.';
      return;
    }
    if ((error || !data) && dinamico() && $('#quote-filas')) $('#quote-filas').innerHTML = `<p class="quote__empty">${error && error !== 'red' && error !== 'error' && error !== 'limite' ? error : 'No pudimos calcular el precio en este momento. Consultanos por WhatsApp.'}</p>`;
    if (error || !data) {
      el.className = 'quote__srv quote__srv--neutral';
      el.textContent = 'Disponibilidad pendiente de confirmación. ' + (error === 'limite'
        ? 'Hiciste muchas consultas seguidas: esperá un minuto o enviá la solicitud y te confirmamos por WhatsApp.'
        : (error && error !== 'red' && error !== 'error' ? error + ' ' : '') + 'No pudimos verificar en este momento: podés enviar la solicitud igual y te confirmamos precio y disponibilidad por WhatsApp.');
      return;
    }
    if (!data.disponible) {
      el.className = 'quote__srv quote__srv--no';
      el.textContent = modoWeb() === 'instantanea' ? 'Esas fechas no están disponibles. Elegí otras fechas.' : 'Esas fechas no están disponibles. Elegí otras fechas o consultanos por WhatsApp.';
      btn.disabled = true;
      if (modoWeb() === 'instantanea') {
        const clave = claveSrv();
        reservaEnCurso().then(enc => {
          if (!enc || clave !== claveSrv() || !$('#quote-srv')) return;
          const e2 = $('#quote-srv'); e2.className = 'quote__srv';
          e2.innerHTML = `Ya tenés una reserva sin pagar para estas fechas (N° ${enc.numero}). <a href="reserva.html#t=${encodeURIComponent(enc.acceso)}">Continuar con el pago o liberarla</a>.`;
        });
      }
      return;
    }
    const n = nightsBetween(st.in, st.out), p = pricePerNight(guests());
    if (p == null || data.total !== p * n) $('#quote-filas') && ($('#quote-filas').innerHTML = filas(data.precio_noche, n, data.total, data.sena, data.saldo, data.descuento_directo));
    el.className = 'quote__srv quote__srv--ok';
    el.textContent = modoWeb() === 'instantanea' ? 'Precio y disponibilidad verificados por el sistema.'
      : modoWeb() === 'solicitud' ? 'Precio verificado por el sistema. Te confirmamos la disponibilidad antes de pagar la seña.'
      : 'Precio verificado por el sistema. Te confirmamos la disponibilidad por WhatsApp antes de pagar la seña.';
    actualizarFormulario();
  }

  function renderGuests() {
    $$('.step').forEach(el => {
      const k = el.dataset.k, [minus, plus] = $$('button', el);
      $('output', el).textContent = st[k];
      minus.disabled = st[k] <= (k === 'adultos' ? 1 : 0);
      plus.disabled = guests() >= MAX;
    });
    renderQuote();
  }
  $$('.step').forEach(el => el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const k = el.dataset.k, isPlus = b === $$('button', el)[1];
    st[k] += isPlus ? 1 : -1; renderGuests();
  }));

  $('#cal-months').addEventListener('click', e => { const b = e.target.closest('.day'); if (b && !b.disabled) pick(b.dataset.d); });
  // Vista previa del rango al pasar el mouse mientras se elige la salida
  $('#cal-months').addEventListener('mouseover', e => {
    const b = e.target.closest('.day'); if (!st.in || st.out) return;
    const h = b && !b.disabled && b.dataset.d > st.in ? b.dataset.d : null;
    $$('.day', $('#cal-months')).forEach(d => d.classList.toggle('hov', !!h && d.dataset.d > st.in && d.dataset.d <= h));
  });
  $('#cal-months').addEventListener('mouseleave', () => $$('.day.hov').forEach(d => d.classList.remove('hov')));
  $('#cal-prev').onclick = () => { st.view = new Date(st.view.getFullYear(), st.view.getMonth() - 1, 1); renderCal(); };
  $('#cal-next').onclick = () => { st.view = new Date(st.view.getFullYear(), st.view.getMonth() + 1, 1); renderCal(); };
  $('#btn-limpiar').onclick = () => { st.in = st.out = null; setMsg(''); $('#form').hidden = true; $('#done').hidden = true; renderCal(); renderQuote(); };
  $('#btn-seguir').onclick = () => { $('#form').hidden = false; $('#done').hidden = true; configurarFormulario(); prepararTurnstile(); $('#form').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('#form [name=nombre]').focus({ preventScroll: true }); };

  /* Preguntas frecuentes de los modos WhatsApp y solicitud. No van en el HTML para que los buscadores solo lean
     las condiciones vigentes (reserva en línea por transferencia). Si uno de esos modos se activa, se agregan
     antes de la pregunta equivalente del modo actual. */
  const PREGUNTAS_OTROS_MODOS = [
    "<details data-solo-modo=\"whatsapp solicitud\"><summary>¿Cómo reservo?</summary><p>Elegí fechas y cantidad de huéspedes en el calendario, completá tus datos y envianos la solicitud por WhatsApp. No hace falta crear ninguna cuenta.</p></details>",
    "<details data-solo-modo=\"whatsapp solicitud\"><summary>¿Cómo se confirma la reserva?</summary><p>Con una seña del 50 % por transferencia. La reserva queda confirmada cuando la seña está acreditada y te lo confirmamos.</p></details>",
    "<details data-solo-modo=\"whatsapp solicitud\"><summary>¿Cuánto tiempo me guardan las fechas?</summary><p>Si todavía no abonaste la seña, tus fechas quedan con preferencia por 48 horas. Después se liberan.</p></details>"
  ];
  function insertarPreguntasOtrosModos() {
    const actuales = [...document.querySelectorAll('details[data-solo-modo="instantanea"]')];
    PREGUNTAS_OTROS_MODOS.forEach(h => {
      const tit = (h.match(/<summary>(.*?)<\/summary>/) || [])[1];
      const par = actuales.find(d => d.querySelector('summary').textContent === tit);
      if (par) par.insertAdjacentHTML('beforebegin', h);
    });
  }

  /* ---------- MODO DE RESERVA ----------
     whatsapp    (actual): el formulario arma un mensaje de WhatsApp.
     solicitud   : la solicitud se registra en el servidor y los dueños aprueban.
     instantanea : el huésped reserva y paga la seña sin intervención (o en el modo prueba privado).
     Con el servidor caído o sin JavaScript, siempre queda WhatsApp. */
  function modoWeb() {
    if (!CASA || !CASA.api_reservas || !CASA.turnstile_site_key) return 'whatsapp';
    if (clavePrueba() || CASA.modo_reserva === 'instantanea') return 'instantanea';
    return CASA.solicitudes_en_linea ? 'solicitud' : 'whatsapp';
  }
  const textoCta = () => ({ instantanea: 'Reservar estas fechas', solicitud: 'Solicitar estas fechas' })[modoWeb()] || 'Solicitar reserva';
  const montosActuales = () => {
    const srvOk = SRV && SRV.key === claveSrv() && SRV.data && !SRV.error && SRV.data.disponible;
    if (srvOk) return SRV.data;
    const n = nightsBetween(st.in, st.out), p = pricePerNight(guests());
    if (p == null) return null;
    const total = p * n; return { total, sena: total * SENA / 100, saldo: total - total * SENA / 100 };
  };
  // Tarjeta (Mercado Pago) solo si está habilitada en casa.json; en el modo prueba privado se ofrece para probarla.
  const conTarjeta = () => !!(CASA && CASA.pago_tarjeta_en_linea) || !!clavePrueba();
  const medioElegido = () => ($('#form input[name=medio]:checked') || {}).value || (conTarjeta() ? 'mercadopago' : 'transferencia');
  const TEXTOS_TERMINOS = {
    instantanea: [
      'La <strong>seña es el 50 %</strong> del total. El <strong>50 % restante se paga al ingresar</strong>.',
      'La seña se paga con <strong>tarjeta mediante Mercado Pago</strong> (tus fechas quedan retenidas 30 minutos) o por <strong>transferencia a Naranja X</strong> (tenés <strong>60 minutos</strong> para transferir y subir la imagen del comprobante). El precio es el mismo con los dos medios.',
      'Con tarjeta, la reserva se confirma cuando Mercado Pago aprueba el pago y se verifica la disponibilidad. Con transferencia, se confirma <strong>cuando verificamos que el dinero ingresó</strong>: enviar el comprobante todavía no confirma la reserva. Lo ves en tu enlace privado.',
      'El 50 % restante se paga <strong>al ingresar</strong>, en efectivo o por transferencia a Naranja X. No se cobra depósito de garantía.',
      'La persona titular debe ser <strong>mayor de 18 años</strong>, presentar su DNI al ingresar y es responsable del grupo y de sus visitas durante la estadía. Se respetan las <a href="#normas">normas de la casa</a>.',
      'Los intereses o costos de financiación del medio de pago que elijas quedan a tu cargo.',
      'Cancelación voluntaria o no presentación: la seña no se reintegra, salvo en los casos que la ley establece (por ejemplo, el <a href="arrepentimiento.html">derecho de arrepentimiento</a>). Si no podemos cumplir tu reserva o hubo un cobro indebido, te devolvemos lo que corresponda. Si por un problema de disponibilidad no podemos confirmar tus fechas, te devolvemos el <strong>100 % de la seña</strong>.',
      'Ingreso desde las 15:00 (si llegás más tarde, avisanos para coordinar la recepción) · Salida hasta las 10:00.'
    ],
    instantanea_transferencia: [
      'La <strong>seña es el 50 %</strong> del total y se paga por <strong>transferencia a Naranja X</strong>. Tenés <strong>60 minutos</strong> para transferir y subir la imagen del comprobante; si no, las fechas se liberan.',
      'Con el comprobante enviado, tus fechas quedan protegidas mientras verificamos el pago: la revisión inicial es dentro de las <strong>12 horas</strong> y, si necesitamos más tiempo, siguen protegidas hasta que te respondamos.',
      'La reserva se confirma <strong>recién cuando verificamos que la transferencia está acreditada</strong>: enviar el comprobante todavía no la confirma. Ves el estado en tu enlace privado.',
      'El 50 % restante se paga <strong>al ingresar</strong>, en efectivo o por transferencia a Naranja X. No se cobra depósito de garantía.',
      'La persona titular debe ser <strong>mayor de 18 años</strong>, presentar su DNI al ingresar y es responsable del grupo y de sus visitas durante la estadía. Se respetan las <a href="#normas">normas de la casa</a>.',
      'Cancelación voluntaria o no presentación: la seña no se reintegra, salvo en los casos que la ley establece (por ejemplo, el <a href="arrepentimiento.html">derecho de arrepentimiento</a>). Si no podemos cumplir tu reserva o hubo un cobro indebido, te devolvemos lo que corresponda.',
      'Ingreso desde las 15:00 (si llegás más tarde, avisanos para coordinar la recepción) · Salida hasta las 10:00.'
    ],
    whatsapp: [
      'Para reservar se abona una <strong>seña del 50 %</strong> por transferencia. El <strong>50 % restante se paga al ingresar</strong>.',
      'La reserva queda <strong>confirmada cuando la seña está acreditada</strong> y te lo confirmamos. Enviar la solicitud o el comprobante todavía no la confirma.',
      'Si no se abona la seña, tus fechas quedan con <strong>preferencia por 48 horas</strong>. Después se liberan.',
      'Cancelación voluntaria o no presentación: la seña no se reintegra, salvo en los casos que la ley establece (por ejemplo, el <a href="arrepentimiento.html">derecho de arrepentimiento</a>). Si no podemos cumplir tu reserva o hubo un cobro indebido, te devolvemos lo que corresponda.',
      'Ingreso desde las 15:00 (si llegás más tarde, avisanos) · Salida hasta las 10:00. Ver las <a href="#normas">normas de la casa</a>.'
    ],
    solicitud: [
      'Enviar la solicitud <strong>no reserva las fechas ni tiene costo</strong>. Revisamos la disponibilidad y te respondemos.',
      'Si aprobamos tu solicitud, te guardamos las fechas <strong>48 horas</strong> para que pagues la <strong>seña del 50 %</strong>. Si no se acredita en ese plazo, las fechas se liberan.',
      'La reserva queda <strong>confirmada cuando la seña está acreditada</strong> y te lo confirmamos. El <strong>50 % restante se paga al ingresar</strong>.',
      'Cancelación voluntaria o no presentación: la seña no se reintegra, salvo en los casos que la ley establece (por ejemplo, el <a href="arrepentimiento.html">derecho de arrepentimiento</a>). Si no podemos cumplir tu reserva o hubo un cobro indebido, te devolvemos lo que corresponda. Si por un problema de disponibilidad no podemos confirmar tus fechas, te devolvemos el <strong>100 % de la seña</strong>.',
      'Ingreso desde las 15:00 (si llegás más tarde, avisanos para coordinar la recepción) · Salida hasta las 10:00.'
    ]
  };
  let terminosOriginales = null;
  function configurarFormulario() {
    const f = $('#form'), modo = modoWeb(), ul = $('.terms ul', f);
    if (terminosOriginales === null) terminosOriginales = ul.innerHTML;
    // Horarios tomados de la configuración real (casa.json), no escritos a mano.
    
    const claveTerm = modo === 'instantanea' && !conTarjeta() ? 'instantanea_transferencia' : modo;
    ul.innerHTML = TEXTOS_TERMINOS[claveTerm] ? TEXTOS_TERMINOS[claveTerm].map(t => `<li>${t}</li>`).join('') : terminosOriginales;
    if (modo === 'instantanea') { marcarPaso(2); restaurarBorrador(); }
    // Resumen fijo de la estadía, con la opción de volver a cambiar fechas o huéspedes sin perder los datos cargados.
    let res = $('#form-res');
    if (res) res.hidden = modo === 'whatsapp';
    if (!res && modo !== 'whatsapp') {
      res = document.createElement('div'); res.id = 'form-res'; res.className = 'form__res';
      $('h3', f).after(res);
      res.addEventListener('click', e => { if (e.target.closest('button')) { f.hidden = true; marcarPaso(1); $('#reservar').scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
    }
    // Correo obligatorio y elección del medio de pago solo en la reserva instantánea.
    const email = f.email, lab = email.closest('label');
    email.required = modo === 'instantanea';
    lab.firstChild.textContent = 'Correo electrónico ';
    const small = $('small', lab); if (small) small.hidden = modo === 'instantanea';
    // Recorrido autónomo: la seña se paga con Mercado Pago. La transferencia (que requiere verificar a mano) queda
    // disponible en el sistema, pero solo se ofrece si se habilita en casa.json (transferencia_en_linea: true).
    let medios = $('#medios');
    const conTransferencia = !!(CASA && CASA.transferencia_en_linea);
    if (modo === 'instantanea' && !medios && conTransferencia) {
      medios = document.createElement('fieldset'); medios.id = 'medios'; medios.className = 'medios';
      medios.innerHTML = `<legend>¿Cómo querés pagar la seña?</legend>
        ${conTarjeta() ? '<label class="medio"><input type="radio" name="medio" value="mercadopago" checked><span><b>Tarjeta de crédito o débito (Mercado Pago)</b><small>Se confirma al aprobarse el pago</small></span></label>' : ''}
        <label class="medio"><input type="radio" name="medio" value="transferencia"${conTarjeta() ? '' : ' checked'}><span><b>Transferencia a Naranja X</b><small>Mismo precio. Tenés 60 minutos para transferir y subir la imagen del comprobante; confirmamos cuando verificamos que el dinero ingresó</small></span></label>`;
      f.insertBefore(medios, $('.terms', f));
      medios.addEventListener('change', actualizarFormulario);
    }
    if (medios) medios.hidden = modo !== 'instantanea' || !conTransferencia;
    let tit = $('#titular');
    if (modo === 'instantanea' && !tit) {
      tit = document.createElement('div'); tit.id = 'titular'; tit.className = 'form__grid';
      tit.innerHTML = `<label>DNI de la persona titular <small>(solo del titular, sin puntos)</small><input name="dni" inputmode="numeric" autocomplete="off" maxlength="10" required></label>
        <label class="check form__full"><input type="checkbox" name="mayor_edad"> Soy la persona titular de la reserva, tengo 18 años o más y me hago responsable del grupo y de mis visitas durante la estadía.</label>`;
      $('.form__grid', f).after(tit);
    }
    if (tit) tit.hidden = modo !== 'instantanea';
    actualizarFormulario();
  }

  /* ---------- RECORRIDO AUTOMÁTICO: pasos, sin WhatsApp antes del pago, ayuda, borrador y reintento ---------- */
  const PASOS = ['Fechas y huéspedes', 'Tus datos', 'Pago de la seña', 'Confirmación'];
  function marcarPaso(n) {
    const ol = $('#pasos'); if (!ol) return;
    $$('li', ol).forEach((li, i) => { li.className = i + 1 < n ? 'hecho' : i + 1 === n ? 'actual' : ''; });
  }
  function abrirAyuda() {
    const f = $('#form');
    if (window.CCAyuda) window.CCAyuda.abrir({ api: CASA.api_reservas, sitekey: CASA.turnstile_site_key, clave: clavePrueba(),
      nombre: f && f.nombre.value, contacto: f && (f.email.value || f.telefono.value) });
  }
  document.addEventListener('click', e => { if (e.target.closest('[data-ayuda]')) { e.preventDefault(); abrirAyuda(); } });
  const BORRADOR = 'cc_borrador';
  function guardarBorrador() {
    const f = $('#form'); if (!f || modoWeb() !== 'instantanea') return;
    try { localStorage.setItem(BORRADOR, JSON.stringify({ nombre: f.nombre.value, telefono: f.telefono.value, email: f.email.value, obs: f.obs.value })); } catch { }
  }
  function restaurarBorrador() {
    const f = $('#form'); let b = null; try { b = JSON.parse(localStorage.getItem(BORRADOR) || 'null'); } catch { }
    if (!b) return;
    for (const k of ['nombre', 'telefono', 'email', 'obs']) if (b[k] && !f[k].value) f[k].value = b[k];
  }
  function prepararModoAutomatico() {
    if (modoWeb() !== 'instantanea' || $('#pasos')) return;
    // 1) WhatsApp visible para consultas (botón flotante y contacto), por decisión de los dueños (5/12/2026).
    //    La reserva sigue siendo por el calendario; el botón flotante se oculta mientras se está reservando.
    //    Junto al WhatsApp del contacto se agrega «Necesito ayuda».
    const wa = $('#contacto .btn--wa');
    if (wa && !$('#contacto [data-ayuda]')) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.dataset.ayuda = '1'; b.textContent = 'Necesito ayuda';
      wa.after(b);
    }
    const faq = [...$$('#faq details')].find(d => /Cómo reservo/.test(d.querySelector('summary').textContent));
    if (faq) faq.querySelector('p').textContent = conTarjeta()
      ? 'Elegí fechas y huéspedes, completá tus datos y pagá la seña del 50 % con tarjeta (Mercado Pago) o por transferencia a Naranja X. No hace falta crear una cuenta.'
      : 'Elegí fechas y huéspedes, completá tus datos y transferí la seña del 50 % a Naranja X. Tenés 60 minutos para subir la imagen del comprobante; confirmamos la reserva cuando verificamos que el dinero ingresó. No hace falta crear una cuenta.';
    // 2) Los cuatro pasos del recorrido.
    const ol = document.createElement('ol'); ol.id = 'pasos'; ol.className = 'pasos'; ol.setAttribute('aria-label', 'Pasos de la reserva');
    ol.innerHTML = PASOS.map(t => `<li>${t}</li>`).join('');
    $('#reservar .book').before(ol); marcarPaso(1);
    // 3) Los datos del huésped se conservan si vuelve a intentar (en este dispositivo).
    $('#form').addEventListener('input', guardarBorrador);
    // 4) Reintento desde la página de la reserva: se recuperan fechas y huéspedes.
    let rt = null; try { rt = JSON.parse(sessionStorage.getItem('cc_reintento') || 'null'); sessionStorage.removeItem('cc_reintento'); } catch { }
    if (rt && rt.in && rt.out && rt.in >= today) {
      st.in = rt.in; st.out = rt.out; st.adultos = rt.adultos || 2; st.menores = rt.menores || 0;
      st.view = new Date(parse(rt.in).getFullYear(), parse(rt.in).getMonth(), 1);
      setTimeout(() => $('#reservar').scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    }
  }
  function actualizarFormulario() {
    // El texto del botón se ajusta SIEMPRE al modo (aunque el formulario esté cerrado), para que nunca quede el de WhatsApp en modo automático.
    const f = $('#form'); if (!f) return;
    const hay = !!(st.in && st.out), m = hay ? montosActuales() : null, modo = modoWeb();
    const res = $('#form-res');
    if (res && hay) { const n = nightsBetween(st.in, st.out), g = guests(); res.innerHTML = `<div><b>${fmtDate(st.in)} → ${fmtDate(st.out)}</b><span>${n} noches · ${g} ${g === 1 ? 'huésped' : 'huéspedes'}${m ? ` · Total ${money(m.total)} · Seña ${money(m.sena)}` : ''}</span></div>
      <button type="button" class="link">Cambiar fechas o huéspedes</button>`; }
    const boton = f.querySelector('button[type=submit]');
    if (boton.dataset.enviando) return;
    boton.textContent = modo === 'instantanea'
      ? (medioElegido() === 'transferencia' ? `Reservar y pagar por transferencia${m ? ` (seña ${money(m.sena)})` : ''}` : `Pagar la seña${m ? ` de ${money(m.sena)}` : ''} con Mercado Pago`)
      : modo === 'solicitud' ? 'Enviar solicitud (sin pagar)' : 'Preparar mensaje de WhatsApp';
  }

  /* ---------- RESERVA INSTANTÁNEA ----------
     Retiene las fechas en el servidor y lleva al huésped a su enlace privado (reserva.html), donde paga la seña,
     sigue el estado y, al confirmarse, ve el comprobante. */
  // ¿Este navegador ya tiene una reserva SIN PAGAR para estas mismas fechas? (p. ej. un pago que falló hace un rato)
  // En ese caso se ofrece continuarla, en lugar de chocar contra la propia retención.
  async function reservaEnCurso() {
    if (!st.in || !st.out || !CASA || !CASA.api_reservas) return null;
    let m = {}; try { m = JSON.parse(localStorage.getItem('cc_reservas') || '{}'); } catch { }
    const pref = 'CC-' + st.in.slice(2, 4) + st.in.slice(5, 7) + st.in.slice(8, 10) + '-';
    for (const [numero, acceso] of Object.entries(m)) {
      if (!numero.startsWith(pref)) continue;
      try {
        const r = await fetch(CASA.api_reservas.replace(/\/$/, '') + '/api/mi-reserva', { headers: { 'x-acceso': acceso }, cache: 'no-store' });
        if (!r.ok) continue;
        const v = await r.json();
        if (v.salida === st.out && ['bloqueo', 'pendiente_pago', 'pago_en_proceso'].includes(v.estado)) return { numero, acceso, estado: v.estado };
      } catch { }
    }
    return null;
  }
  const guardarReserva = (numero, acceso) => { try { const m = JSON.parse(localStorage.getItem('cc_reservas') || '{}'); m[numero] = acceso; localStorage.setItem('cc_reservas', JSON.stringify(m)); } catch { } };
  let idemClave = null, idemDatos = null;
  async function reservarAhora(f, datos) {
    const err = $('#form-err'), boton = f.querySelector('button[type=submit]');
    if (!tsToken) { err.textContent = 'Completá la verificación de seguridad (el recuadro de arriba).'; return; }
    const cuerpo = { ingreso: st.in, salida: st.out, adultos: st.adultos, menores: st.menores, ...datos, medio_pago: medioElegido(), acepto: true };
    if (clavePrueba()) { try { const v = Number(sessionStorage.getItem('cc_vence_prueba')); if (v) cuerpo.vence_en_segundos = v; } catch { } }
    const huella = JSON.stringify({ ...cuerpo });
    if (huella !== idemDatos) { idemDatos = huella; idemClave = crypto.randomUUID(); } // reintento tras un corte: misma clave, misma reserva
    boton.disabled = true; boton.dataset.enviando = '1'; boton.textContent = 'Reservando tus fechas…'; err.textContent = '';
    let d = null, status = 0, falla = '';
    try {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 30000);
      const r = await fetch(CASA.api_reservas.replace(/\/$/, '') + '/api/reservas', {
        method: 'POST', signal: ctl.signal,
        headers: { 'content-type': 'application/json', 'idempotency-key': idemClave, ...(clavePrueba() ? { 'x-clave-pruebas': clavePrueba() } : {}) },
        body: JSON.stringify({ ...cuerpo, turnstile: tsToken })
      });
      clearTimeout(to); status = r.status; d = await r.json().catch(() => ({}));
    } catch (e) {
      // Se distingue la causa real: tiempo agotado, solicitud que el navegador no pudo armar, o red/bloqueo.
      status = 0;
      falla = e && e.name === 'AbortError' ? 'tiempo' : /ISO-8859-1|headers|Invalid/i.test(String(e && e.message)) ? 'armado' : 'red';
      DIAG.fallidas.push(`reserva no enviada (${falla}): ${String(e && e.message || e).slice(0, 140)}`);
    }
    if ((status === 200 || status === 201) && d && d.acceso) {
      guardarReserva(d.numero, d.acceso);
      location.href = 'reserva.html#t=' + encodeURIComponent(d.acceso);
      return;
    }
    // El token de Turnstile es de un solo uso: se renueva el desafío y el botón espera la nueva verificación. Los datos quedan.
    delete boton.dataset.enviando; reintentarTurnstile(); actualizarFormulario();
    if (status !== 0) idemDatos = null; // respuesta definitiva: el próximo intento es una reserva nueva
    const ayuda = ' <button type="button" class="link" data-ayuda>¿Necesitás ayuda?</button>';
    if (status === 409) {
      SRV = null; err.textContent = (d && d.mensaje) || 'Esas fechas ya no están disponibles. Elegí otras fechas.';
      const enc = await reservaEnCurso();
      if (enc) err.innerHTML = `Ya tenés una reserva sin pagar para estas fechas (N° ${enc.numero}). <a href="reserva.html#t=${encodeURIComponent(enc.acceso)}">Continuar con el pago o liberarla</a>.`;
      return;
    }
    if (status === 403 && d && d.error === 'verificacion_fallida') { err.textContent = 'Completá de nuevo la verificación de seguridad y volvé a tocar el botón.'; return; }
    err.innerHTML = (status === 0
      ? (falla === 'tiempo' ? 'El servidor tardó demasiado en responder. Probá de nuevo en un momento: si la reserva se había creado, no se duplica.'
        : falla === 'armado' ? 'Tu navegador no pudo enviar la reserva (dato con caracteres inválidos). Recargá la página e intentá de nuevo.'
        : 'No pudimos conectarnos con el servidor. Revisá tu conexión (o un bloqueador de anuncios) y probá de nuevo: si la reserva se había creado, no se duplica.')
      : String((d && d.mensaje) || 'No pudimos completar la reserva. Probá de nuevo en unos minutos.').replace(/[<>&]/g, '')) + ayuda;
  }

  /* ---------- SOLICITUD EN LÍNEA (etapa 1) ----------
     Si está habilitada en casa.json, la solicitud se registra en el servidor (con Turnstile) y el huésped recibe
     un número. NO retiene fechas: los dueños aprueban la disponibilidad. WhatsApp sigue como alternativa. */
  // MODO PRUEBA PRIVADO (solo dueños): abrir la web con #prueba y pegar la clave de pruebas. Las solicitudes quedan
  // marcadas como PRUEBA y no bloquean calendarios. Sin la clave, el servidor las rechaza. Los visitantes no ven nada.
  const CLAVE_SS = 'cc_clave_pruebas';
  // La clave viaja en un encabezado HTTP: solo admite caracteres visibles ASCII. Un carácter invisible pegado sin querer
  // (BOM, espacio de ancho cero, salto) hace que el navegador NO envíe la solicitud ("No pudimos conectarnos"). Se limpia siempre.
  const limpiarClave = s => String(s || '').replace(/[^\x21-\x7E]/g, '');
  const ssGet = () => { try { return limpiarClave(sessionStorage.getItem(CLAVE_SS)); } catch { return ''; } };
  const clavePrueba = () => (CASA && CASA.api_reservas && CASA.turnstile_site_key ? ssGet() : '');
  function activarModoPrueba() { // se llama después de cargar casa.json
    // Solo modo prueba: "#prueba&vence=120" acorta la retención (5 a 600 s) para probar vencimientos. El servidor lo ignora sin la clave.
    const v = Number((location.hash.match(/[#&]vence=(\d+)/) || [])[1]);
    try { if (v >= 5 && v <= 600) sessionStorage.setItem('cc_vence_prueba', String(v)); else if (location.hash.startsWith('#prueba')) sessionStorage.removeItem('cc_vence_prueba'); } catch { }
    if (location.hash.startsWith('#prueba') && clavePrueba() === '' && CASA && CASA.api_reservas && CASA.turnstile_site_key) {
      const k = limpiarClave(window.prompt('Modo prueba (solo dueños). Pegá la clave de pruebas:'));
      if (k.length >= 32) { try { sessionStorage.setItem(CLAVE_SS, k); } catch { } }
      else if (k) window.alert('Esa clave es demasiado corta: el modo prueba no se activó.');
    }
    if (!clavePrueba()) return;
    const b = document.createElement('div');
    b.id = 'prueba-franja';
    b.textContent = '🧪 Modo prueba: las reservas se registran como PRUEBA y no bloquean fechas reales. ';
    const dg = document.createElement('button'); dg.type = 'button'; dg.textContent = 'Diagnóstico'; dg.style.marginRight = '6px';
    dg.onclick = () => { const p = document.getElementById('prueba-diag'); if (p) { p.remove(); return; } mostrarDiagnostico(); };
    const x = document.createElement('button'); x.type = 'button'; x.textContent = 'Salir';
    x.onclick = () => { try { sessionStorage.removeItem(CLAVE_SS); sessionStorage.removeItem('cc_vence_prueba'); } catch { } location.href = location.pathname; };
    b.append(dg, x);
    b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;background:#964d2c;color:#fff;padding:8px 12px;font:14px system-ui,sans-serif;text-align:center';
    document.body.appendChild(b);
    actualizarFormulario(); // el formulario ya nace con el botón del recorrido automático
  }

  /* ---------- PANEL DE DIAGNÓSTICO (temporal, solo modo prueba; nunca muestra la clave ni datos personales) ---------- */
  async function mostrarDiagnostico() {
    const p = document.createElement('div'); p.id = 'prueba-diag';
    p.style.cssText = 'position:fixed;left:8px;right:8px;bottom:52px;max-height:70vh;overflow:auto;z-index:9999;background:#fff;color:#222;border:2px solid #964d2c;border-radius:12px;padding:12px 14px;font:13px/1.45 system-ui,sans-serif;box-shadow:0 8px 30px #0004';
    p.textContent = 'Revisando…'; document.body.appendChild(p);
    const filas = [], si = (c, a, b) => (c ? '✅ ' + a : '❌ ' + b);
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const fila = (t, v) => filas.push(`<tr><th style="text-align:left;vertical-align:top;padding:3px 8px 3px 0;white-space:nowrap">${esc(t)}</th><td style="padding:3px 0">${v}</td></tr>`);
    // 1) Versión que está ejecutando ESTE navegador y versión publicada ahora
    const tag = document.querySelector('script[src*="js/app.js"]'), src = tag ? tag.getAttribute('src') : '(no encontrado)';
    let publicada = null;
    try { const html = await (await fetch('./?diag=' + Date.now(), { cache: 'no-store' })).text(); publicada = (html.match(/js\/app\.js(\?v=[0-9a-f]+)?/) || [])[0]; } catch { }
    const entrada = tag && performance.getEntriesByName(tag.src)[0];
    fila('Versión de app.js', `${esc(VERSION_WEB)} · cargado como <code>${esc(src)}</code>${entrada ? (entrada.transferSize === 0 ? ' · desde la caché del navegador' : ' · descargado ahora') : ''}`);
    fila('Versión publicada', publicada ? si(publicada === src, `al día (<code>${esc(publicada)}</code>)`, `HAY UNA VERSIÓN MÁS NUEVA: <code>${esc(publicada)}</code>`) : '⚠️ no se pudo consultar');
    // 2) Modo prueba en el navegador
    const clave = ssGet();
    fila('Franja «Modo prueba»', '✅ visible');
    fila('Clave en esta pestaña', clave ? `✅ guardada (${clave.length} caracteres; no se muestra)` : '❌ no hay clave');
    let cruda = ''; try { cruda = sessionStorage.getItem(CLAVE_SS) || ''; } catch { }
    if (cruda && cruda !== clave) fila('Caracteres invisibles', `⚠️ la clave guardada tenía ${cruda.length - clave.length} carácter(es) invisible(s) pegados sin querer; se limpian automáticamente antes de enviar`);
    // 3) ¿El servidor reconoce la clave?
    let servidor = '⚠️ no se pudo consultar';
    try {
      const r = await fetch(CASA.api_reservas.replace(/\/$/, '') + '/api/salud', { headers: { 'x-clave-pruebas': clave }, cache: 'no-store' });
      const s = await r.json();
      servidor = s.modo_reserva === 'instantanea' ? '✅ el servidor RECONOCE la clave (reservas de prueba autorizadas)' : `❌ el servidor NO reconoce la clave (responde modo «${esc(s.modo_reserva)}»): no coincide con CLAVE_PRUEBAS`;
      fila('Servidor (producción)', `pagos reales ${s.pagos_habilitados ? '❗ activados' : 'apagados'} · Mercado Pago «${esc(s.modo_mercado_pago)}» · confirmación automática real ${s.confirmacion_automatica ? '❗ activada' : 'apagada'}`);
    } catch { }
    fila('Clave de pruebas', servidor);
    // 4 y 5) Modo efectivo y condiciones que lo deciden
    const modo = modoWeb();
    fila('Modo de reserva en esta página', { instantanea: '✅ RESERVA AUTOMÁTICA (recorrido nuevo)', solicitud: '⚠️ solicitudes con aprobación', whatsapp: '❌ WhatsApp (formulario anterior)' }[modo]);
    fila('Condiciones', [
      si(!!(CASA && CASA.api_reservas), 'servidor configurado (api_reservas)', 'falta api_reservas en casa.json'),
      si(!!(CASA && CASA.turnstile_site_key), 'clave pública de Turnstile', 'falta turnstile_site_key en casa.json'),
      si(!!clavePrueba(), 'clave de pruebas activa', 'sin clave de pruebas'),
      `casa.json: modo_reserva = ${esc(CASA && CASA.modo_reserva || '(no definido)')}, solicitudes_en_linea = ${esc(CASA && CASA.solicitudes_en_linea)}`,
      'Regla: con api_reservas + Turnstile + clave de pruebas → reserva automática; si falta cualquiera → WhatsApp.'
    ].join('<br>'));
    const bt = $('#form button[type=submit]');
    fila('Lo que se ve ahora', `botón de fechas: «${esc($('#btn-seguir').textContent)}» · botón del formulario: «${esc(bt ? bt.textContent : '')}» · ${$('#form').hidden ? 'formulario cerrado' : 'formulario abierto'}`);
    // Turnstile: estado del widget en esta página y validez del secreto en el servidor (sin mostrar tokens ni claves)
    fila('Turnstile (esta página)', tsWidget === null ? 'sin cargar todavía (se carga al abrir el formulario)' : `${tsToken ? '✅ verificación completa' : '⏳ esperando verificación'}${tsEstado && tsEstado !== 'ok' ? ' · último evento: ' + esc(tsEstado) : ''}`);
    try {
      const t = await (await fetch(CASA.api_reservas.replace(/\/$/, '') + '/api/pruebas/turnstile', { cache: 'no-store', headers: clavePrueba() ? { 'x-clave-pruebas': clavePrueba() } : {} })).json();
      fila('Turnstile (servidor)', !t.configurado ? '❌ TURNSTILE_SECRET no está cargado' : t.secreto_valido ? `✅ Cloudflare acepta el secreto (${t.largo} caracteres)` : `❌ Cloudflare RECHAZA el secreto: ${esc((t.cloudflare || []).join(', '))} (${t.largo} caracteres${t.empieza_con_0x ? '' : ', no empieza con 0x'}${t.espacios_o_saltos ? ', con espacios o saltos' : ''})`);
    } catch { }
    // 6) Errores y solicitudes fallidas
    fila('Errores de JavaScript', DIAG.errores.length ? '❌ ' + DIAG.errores.map(esc).join('<br>') : '✅ ninguno');
    fila('Solicitudes fallidas', DIAG.fallidas.length ? '⚠️ ' + DIAG.fallidas.map(esc).join('<br>') : '✅ ninguna');
    // 7) Almacenamiento y estado anterior
    let ss = [], ls = [], mis = 0;
    try { ss = Object.keys(sessionStorage); ls = Object.keys(localStorage); mis = Object.keys(JSON.parse(localStorage.getItem('cc_reservas') || '{}')).length; } catch { }
    fila('Almacenamiento', `sesión: ${esc(ss.join(', ') || '(vacío)')} · local: ${esc(ls.join(', ') || '(vacío)')}${mis ? ` · ${mis} reserva(s) guardada(s)` : ''}`);
    fila('Navegador', esc(navigator.userAgent.replace(/\s*\(KHTML, like Gecko\)/, '').slice(0, 160)));
    fila('Dirección', esc(location.origin + location.pathname + location.search) + ' · ' + esc(location.hash.split('&')[0]));
    const actualizar = publicada && publicada !== src;
    p.innerHTML = `<b>Diagnóstico del modo prueba</b> <span style="color:#666">(no muestra claves ni datos personales)</span>
      <table style="width:100%;border-collapse:collapse;margin-top:6px">${filas.join('')}</table>
      <p style="margin:8px 0 0">${actualizar ? '<button type="button" id="diag-nueva">Cargar la versión nueva</button> ' : ''}<button type="button" id="diag-copiar">Copiar diagnóstico</button> <button type="button" id="diag-cerrar">Cerrar</button></p>`;
    if (actualizar) $('#diag-nueva').onclick = () => location.replace(location.pathname + '?v=' + Date.now() + '#prueba');
    $('#diag-copiar').onclick = async () => { try { await navigator.clipboard.writeText(p.innerText); $('#diag-copiar').textContent = '¡Copiado!'; } catch { } };
    $('#diag-cerrar').onclick = () => p.remove();
  }
  const enLinea = () => modoWeb() !== 'whatsapp';
  let tsToken = null, tsWidget = null;
  // Turnstile: éxito, error, expiración y tiempo agotado. Mientras no haya un token válido, el botón de pago no avanza.
  // Si algo falla, "Reintentar verificación" renueva el desafío SIN borrar los datos cargados.
  let tsEstado = '';
  const tsMsg = t => { let m = $('#ts-msg'); if (!m) { m = document.createElement('p'); m.id = 'ts-msg'; m.className = 'form__err'; m.setAttribute('role', 'status'); $('#ts').after(m); } m.innerHTML = t || ''; };
  function reintentarTurnstile() { tsToken = null; tsMsg(''); if (window.turnstile && typeof tsWidget === 'string' && tsWidget !== 'cargando') window.turnstile.reset(tsWidget); bloquearPago(); }
  function bloquearPago() {
    const b = $('#form button[type=submit]'); if (!b || !enLinea() || tsWidget === null) return;
    b.disabled = !tsToken; b.style.opacity = tsToken ? '' : '.55';
    if (!tsToken) b.title = 'Completá la verificación de seguridad'; else b.removeAttribute('title');
  }
  document.addEventListener('click', e => { if (e.target && e.target.id === 'ts-reintentar') reintentarTurnstile(); });
  function prepararTurnstile() {
    if (!enLinea() || tsWidget !== null) return;
    const cont = $('#ts'); cont.hidden = false;
    const conReintento = t => tsMsg(t + ' <button type="button" class="link" id="ts-reintentar">Reintentar verificación</button>');
    const render = () => {
      tsWidget = window.turnstile.render(cont, {
        sitekey: CASA.turnstile_site_key, language: 'es', retry: 'auto', 'refresh-expired': 'auto',
        callback: t => { tsToken = t; tsEstado = 'ok'; tsMsg(''); bloquearPago(); },
        'expired-callback': () => { tsToken = null; tsEstado = 'expirado'; bloquearPago(); conReintento('La verificación venció.'); },
        'timeout-callback': () => { tsToken = null; tsEstado = 'tiempo'; bloquearPago(); conReintento('La verificación tardó demasiado.'); },
        'error-callback': codigo => { tsToken = null; tsEstado = 'error ' + codigo; bloquearPago(); DIAG.errores.push('Turnstile error-callback: ' + codigo); conReintento('No se pudo completar la verificación de seguridad.'); return true; }
      });
      bloquearPago();
    };
    if (window.turnstile) return render();
    tsWidget = 'cargando';
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
    s.onload = render; s.onerror = () => { tsWidget = null; cont.hidden = true; tsMsg('No se pudo cargar la verificación de seguridad. Revisá tu conexión o escribinos por WhatsApp.'); };
    document.head.appendChild(s);
  }
  async function enviarSolicitud(datos) {
    if (!enLinea() || !tsToken) return { error: 'sin_verificacion' };
    try {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch(CASA.api_reservas.replace(/\/$/, '') + '/api/solicitudes', {
        method: 'POST', headers: { 'content-type': 'application/json', ...(clavePrueba() ? { 'x-clave-pruebas': clavePrueba() } : {}) }, signal: ctl.signal,
        body: JSON.stringify({ ingreso: st.in, salida: st.out, adultos: st.adultos, menores: st.menores, ...datos, acepto: true, turnstile: tsToken })
      });
      clearTimeout(to);
      const d = await r.json().catch(() => ({}));
      return r.ok ? d : { error: d.mensaje || 'error' };
    } catch { return { error: 'sin_conexion' }; }
    finally { tsToken = null; if (window.turnstile && typeof tsWidget === 'string' && tsWidget !== 'cargando') window.turnstile.reset(tsWidget); }
  }

  /* ---------- FORMULARIO → (SOLICITUD EN LÍNEA) + WHATSAPP ---------- */
  $('#form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, err = $('#form-err');
    const nombre = f.nombre.value.trim(), tel = f.telefono.value.trim(), email = f.email.value.trim(), obs = f.obs.value.trim();
    f.nombre.setAttribute('aria-invalid', !nombre); f.telefono.setAttribute('aria-invalid', tel.replace(/\D/g, '').length < 8);
    if (!nombre) return err.textContent = 'Completá tu nombre y apellido.';
    if (tel.replace(/\D/g, '').length < 8) return err.textContent = 'Completá un teléfono válido.';
    if (!f.acepto.checked) return err.textContent = 'Para continuar tenés que aceptar las condiciones de la reserva.';
    if (modoWeb() === 'instantanea') {
      f.email.setAttribute('aria-invalid', !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email));
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err.textContent = 'Completá un correo electrónico válido.';
      const dni = String(f.dni.value).replace(/[.\s-]/g, '');
      f.dni.setAttribute('aria-invalid', !/^\d{7,8}$/.test(dni));
      if (!/^\d{7,8}$/.test(dni)) return err.textContent = 'Completá el DNI de la persona titular (7 u 8 números, sin puntos).';
      if (!f.mayor_edad.checked) return err.textContent = 'La persona titular debe tener 18 años o más.';
      return reservarAhora(f, { nombre, telefono: tel, email, observaciones: obs, dni, mayor_edad: true });
    }
    if (enLinea() && tsWidget !== null && !tsToken) return err.textContent = 'Completá la verificación de seguridad (el recuadro de arriba).';
    err.textContent = '';
    let sol = null;
    if (enLinea() && tsWidget !== null) {
      const boton = f.querySelector('button[type=submit]'), txt = boton.textContent;
      boton.disabled = true; boton.textContent = 'Enviando solicitud…';
      sol = await enviarSolicitud({ nombre, telefono: tel, email, observaciones: obs });
      boton.disabled = false; boton.textContent = txt;
    }
    const num = $('#sol-num'), enviada = !!(sol && sol.numero);
    // Solicitud registrada: WhatsApp pasa a ser opcional y los datos de pago aparecen recién cuando se aprueba.
    $('#done h3').textContent = enviada ? 'Solicitud enviada' : 'Revisá tu mensaje y envialo';
    $('#done .pay').hidden = enviada;
    $('#wa-msg').hidden = enviada; $('#wa-msg').previousElementSibling.hidden = enviada;
    $('#wa-link').textContent = enviada ? 'Escribinos por WhatsApp (opcional)' : 'Enviar solicitud por WhatsApp';
    $('#wa-link').classList.toggle('btn--ghost-dark', enviada); $('#wa-link').classList.toggle('btn--wa', !enviada);
    if (enviada) {
      num.hidden = false; num.className = 'done__num';
      num.innerHTML = `Tu número de solicitud es <b>${sol.numero}</b>. <strong>Todavía no está reservada:</strong> revisamos la disponibilidad y te respondemos. No tenés que hacer nada más.`;
    } else if (sol && sol.error) {
      num.hidden = false; num.className = 'done__num done__num--aviso';
      num.textContent = 'No pudimos registrar la solicitud en línea. Enviala por WhatsApp con el botón de abajo.';
    } else num.hidden = true;
    const n = nightsBetween(st.in, st.out), g = guests();
    // Si el servidor verificó estas mismas fechas y huéspedes, se usan sus montos.
    const srvOk = SRV && SRV.key === claveSrv() && SRV.data && !SRV.error && SRV.data.disponible;
    const p = srvOk ? SRV.data.precio_noche : pricePerNight(g);
    const lines = [
      'Hola! Quiero solicitar una reserva en Casa Campo Las Maravillas.' + (sol && sol.numero ? ` (Solicitud N° ${sol.numero})` : ''), '',
      `• Ingreso: ${fmtDate(st.in)} (de 15 a 18 h)`,
      `• Salida: ${fmtDate(st.out)} (hasta las 11 h)`,
      `• Noches: ${n}`,
      `• Huéspedes: ${g} (${st.adultos} ${st.adultos === 1 ? 'adulto' : 'adultos'}${st.menores ? ` y ${st.menores} ${st.menores === 1 ? 'menor' : 'menores'}` : ''})`
    ];
    if (p != null) {
      const total = srvOk ? SRV.data.total : p * n, sena = srvOk ? SRV.data.sena : total * SENA / 100;
      lines.push(`• Total: ${money(total)} (${dinamico() ? 'tarifa según la fecha' : money(p) + ' por noche'})`, `• Seña ${SENA} %: ${money(sena)}`);
      $('#pay-amount').textContent = money(sena);
    } else { lines.push('• Precio: a consultar'); $('#pay-amount').textContent = 'el 50 % del total'; }
    lines.push('', `Nombre: ${nombre}`, `Teléfono: ${tel}`);
    if (email) lines.push(`Correo: ${email}`);
    if (obs) lines.push(`Comentario: ${obs}`);
    lines.push('', 'Leí y acepto las condiciones de la reserva.');
    $('#wa-msg').value = lines.join('\n'); updateWa();
    f.hidden = true; $('#done').hidden = false;
    $('#done').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  function updateWa() { $('#wa-link').href = `https://wa.me/${CASA ? CASA.contacto.whatsapp : '5492664546558'}?text=${encodeURIComponent($('#wa-msg').value)}`; }
  $('#wa-msg').addEventListener('input', updateWa);
  $('#btn-volver').onclick = () => { $('#done').hidden = true; $('#form').hidden = false; $('#form').scrollIntoView({ behavior: 'smooth' }); };
  $('#copy-alias').onclick = async () => {
    const t = $('#alias').textContent, b = $('#copy-alias');
    try { await navigator.clipboard.writeText(t); } catch {
      const r = document.createRange(); r.selectNodeContents($('#alias')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand('copy');
    }
    b.textContent = '¡Copiado!'; setTimeout(() => { b.textContent = 'Copiar alias'; }, 2000);
  };

  /* ---------- VERIFICACIÓN DE LA SINCRONIZACIÓN ----------
     Un calendario vacío NO significa que no haya reservas: solo se considera
     verificado si todas las fuentes esperadas respondieron bien y hace poco. */
  let VERIFICADO = false;
  const nombreFuente = n => ({ booking: 'Booking', airbnb: 'Airbnb', vrbo: 'Vrbo' })[n] || n;
  function estadoSync(data, sync) {
    const p = [], esperadas = data.fuentes_esperadas || [], maxH = data.sync_max_horas || 26;
    if (!sync || !sync.actualizado) p.push('no pudimos comprobar la sincronización con las plataformas');
    else {
      const fuentes = sync.fuentes || {};
      if (!Object.keys(fuentes).length) p.push('no hay calendarios de plataformas conectados');
      else esperadas.forEach(n => { if (!fuentes[n]) p.push(`el calendario de ${nombreFuente(n)} no está conectado`); });
      Object.entries(fuentes).forEach(([n, f]) => { if (!f.ok) p.push(`no pudimos actualizar el calendario de ${nombreFuente(n)}`); });
      const horas = (Date.now() - new Date(sync.actualizado)) / 36e5;
      if (!(horas <= maxH)) p.push(`la última sincronización fue hace más de ${maxH} horas`);
    }
    if (!data.calendario_actualizado) p.push('las reservas directas todavía no están todas cargadas');
    if (![...busy].some(d => d >= today)) p.push('el calendario no muestra ninguna fecha ocupada');
    return p;
  }

  /* ---------- CARGA DE DATOS ---------- */
  const getJson = u => fetch(u, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  Promise.all([getJson('data/casa.json'), getJson('data/ocupadas-sync.json').catch(() => null)]).then(([data, sync]) => {
    CASA = data;
    MAX = data.capacidad_maxima || 11;
    MIN_N = data.tarifas.estadia_minima_noches || 2;
    SENA = data.reserva.sena_porcentaje || 50;
    busy = new Set();
    const bloques = [...(data.ocupadas || []), ...((sync && sync.ocupadas) || [])];
    const valido = b => b && /^\d{4}-\d{2}-\d{2}$/.test(b.desde) && /^\d{4}-\d{2}-\d{2}$/.test(b.hasta) && b.hasta > b.desde;
    bloques.filter(valido).forEach(b => { for (let d = b.desde; d < b.hasta; d = addDays(d, 1)) busy.add(d); });
    const problemas = estadoSync(data, sync);
    VERIFICADO = !problemas.length;
    if (VERIFICADO) {
      $('#aviso-cal').hidden = true;
      const mins = Math.max(1, Math.round((Date.now() - new Date(sync.actualizado)) / 6e4));
      const hace = mins < 60 ? `hace ${mins} min` : mins < 1440 ? `hace ${Math.round(mins / 60)} h` : (d => `hace ${d} ${d === 1 ? 'día' : 'días'}`)(Math.round(mins / 1440));
      const p = document.createElement('p'); p.className = 'cal__sync';
      p.textContent = `Sincronizado con ${Object.keys(sync.fuentes).map(nombreFuente).join(', ')} · actualizado ${hace}`;
      $('#cal').appendChild(p);
    } else {
      const t = problemas.join('; ');
      $('#aviso-cal').textContent = modoWeb() === 'instantanea'
        ? 'El calendario puede tener unos minutos de demora: antes de cobrar la seña verificamos la disponibilidad en el momento.'
        : `Disponibilidad a confirmar: ${t}. Antes de reservar te confirmamos las fechas${modoWeb() === 'solicitud' ? '' : ' por WhatsApp'}.`;
      $('#aviso-cal').hidden = false;
    }
    $('#alias').textContent = data.reserva.pago.alias;
    if (data.contacto.tiktok_url) $('#tiktok').href = data.contacto.tiktok_url;
    if (!data.tarifas_dinamicas) $('#mbar-price').textContent = 'Desde ' + money(Math.min(...Object.values(data.tarifas.por_huespedes)));
    // El modo prueba se activa ANTES de dibujar: así el botón y la cotización ya nacen en el modo correcto
    // (antes, la primera vez que se ingresaba la clave, se dibujaban en modo WhatsApp).
    activarModoPrueba();
    prepararModoAutomatico();
    // Textos que dependen del modo vigente (WhatsApp hoy; reserva automática cuando se active)
    if (modoWeb() !== 'instantanea') insertarPreguntasOtrosModos();
    document.querySelectorAll('[data-solo-modo]').forEach(el => { el.hidden = !el.dataset.soloModo.split(' ').includes(modoWeb()); });
    renderCal(); renderGuests();
    if (data.api_reservas && data.cotizacion_en_linea) {
      fetch(data.api_reservas.replace(/\/$/, '') + '/api/tarifas', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(t => {
        if (!t || !t.dinamicas) return;
        TAR = t; minVenta = t.venta.desde; maxDate = addDays(t.venta.hasta, -1);
        const vals = Object.values(t.desde || {}).filter(Boolean); if (vals.length) $('#mbar-price').textContent = 'Desde ' + money(Math.min(...vals));
        renderCal(); renderQuote();
      }).catch(() => { });
    }
    // Fechas ocupadas al instante en el servidor (bloqueos manuales del panel y reservas web). Solo fechas.
    if (data.api_reservas && data.cotizacion_en_linea) {
      fetch(data.api_reservas.replace(/\/$/, '') + '/api/ocupadas', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(d => {
        const extra = ((d && d.ocupadas) || []).filter(valido);
        if (!extra.length) return;
        extra.forEach(b => { for (let x = b.desde; x < b.hasta; x = addDays(x, 1)) busy.add(x); });
        renderCal();
      }).catch(() => { });
    }
  }).catch(() => {
    $('#cal-months').innerHTML = '<p>No pudimos cargar el calendario. Recargá la página en unos minutos; si sigue sin cargar, usá «Necesito ayuda», al final de la página.</p>';
  });
})();
